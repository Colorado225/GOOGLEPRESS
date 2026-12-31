import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StaffRole } from '../../lib/staffAccess';
import { cashRegisterNeedsRepair, normalizeCashRegister } from '../../lib/cashRegister';
import { createLocalId, STORAGE_WRITE_ERROR_EVENT, type StorageWriteErrorDetail } from '../../lib/localPersistence';
import {
  appendSyncLogEntry,
  computeBackoffDelayMs,
  getWorkspacePermissions,
  getWorkspaceSyncErrorMessage,
  isLikelyNetworkError,
  isWorkspaceVersionConflict,
  loadWorkspaceSnapshot,
  mergeWorkspaceSectionData,
  sanitizeSyncLogEntries,
  saveWorkspaceSnapshot,
  WORKSPACE_SECTION_LABELS,
  WORKSPACE_SECTIONS,
  type WorkspaceSection,
  type WorkspacePermissions,
  type WorkspaceSnapshotData,
  type WorkspaceSnapshotPatch,
  type WorkspaceSnapshotResponse,
  type WorkspaceSyncLogEntry,
  type WorkspaceSyncLogEventKind,
  type WorkspaceSyncState,
} from '../../lib/workspaceSync';

export interface WorkspaceSyncSetters {
  customers: (value: WorkspaceSnapshotData['customers']) => void;
  orders: (value: WorkspaceSnapshotData['orders']) => void;
  cashRegister: (value: WorkspaceSnapshotData['cashRegister']) => void;
  nextTicketNumber: (value: WorkspaceSnapshotData['nextTicketNumber']) => void;
  logisticsTasks: (value: WorkspaceSnapshotData['logisticsTasks']) => void;
  employees: (value: WorkspaceSnapshotData['employees']) => void;
  attendanceRecords: (value: WorkspaceSnapshotData['attendanceRecords']) => void;
  products: (value: WorkspaceSnapshotData['products']) => void;
  stockMovements: (value: WorkspaceSnapshotData['stockMovements']) => void;
  expenses: (value: WorkspaceSnapshotData['expenses']) => void;
  expenseCategories: (value: WorkspaceSnapshotData['expenseCategories']) => void;
}

export interface WorkspaceSyncDeps {
  enabled: boolean;
  shopId: string | null;
  role: StaffRole | null;
  storageKey: (name: string) => string;
  data: WorkspaceSnapshotData;
  setters: WorkspaceSyncSetters;
}

interface WorkspaceSyncMeta {
  version: number;
  dirtySections: WorkspaceSection[];
  lastLocalChangeAt?: string | null;
  activityLog?: WorkspaceSyncLogEntry[];
}

const EMPTY_META: WorkspaceSyncMeta = {
  version: 0,
  dirtySections: [],
  lastLocalChangeAt: null,
  activityLog: [],
};
const MAX_AUTO_RETRY_ATTEMPTS = 6;
const DEBOUNCE_FLUSH_MS = 450;

const getBrowserOnline = (): boolean =>
  typeof navigator === 'undefined' ? true : navigator.onLine !== false;

const formatSectionNames = (sections: WorkspaceSection[]): string =>
  sections.map((section) => WORKSPACE_SECTION_LABELS[section]).join(', ');

const readMeta = (key: string): WorkspaceSyncMeta => {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return EMPTY_META;
    const value = JSON.parse(raw) as Partial<WorkspaceSyncMeta>;
    return {
      version:
        typeof value.version === 'number' && Number.isInteger(value.version) && value.version >= 0
          ? value.version
          : 0,
      dirtySections: Array.isArray(value.dirtySections)
        ? value.dirtySections.filter((section): section is WorkspaceSection =>
            WORKSPACE_SECTIONS.includes(section as WorkspaceSection)
          )
        : [],
      lastLocalChangeAt: typeof value.lastLocalChangeAt === 'string' ? value.lastLocalChangeAt : null,
      activityLog: sanitizeSyncLogEntries(value.activityLog),
    };
  } catch {
    return EMPTY_META;
  }
};

const applySection = (
  setters: WorkspaceSyncSetters,
  section: WorkspaceSection,
  value: WorkspaceSnapshotData[WorkspaceSection],
  fallback?: WorkspaceSnapshotData[WorkspaceSection]
) => {
  switch (section) {
    case 'customers':
      setters.customers(value as WorkspaceSnapshotData['customers']);
      break;
    case 'orders':
      setters.orders(value as WorkspaceSnapshotData['orders']);
      break;
    case 'cashRegister':
      setters.cashRegister(normalizeCashRegister(value, fallback));
      break;
    case 'nextTicketNumber':
      setters.nextTicketNumber(value as WorkspaceSnapshotData['nextTicketNumber']);
      break;
    case 'logisticsTasks':
      setters.logisticsTasks(value as WorkspaceSnapshotData['logisticsTasks']);
      break;
    case 'employees':
      setters.employees(value as WorkspaceSnapshotData['employees']);
      break;
    case 'attendanceRecords':
      setters.attendanceRecords(value as WorkspaceSnapshotData['attendanceRecords']);
      break;
    case 'products':
      setters.products(value as WorkspaceSnapshotData['products']);
      break;
    case 'stockMovements':
      setters.stockMovements(value as WorkspaceSnapshotData['stockMovements']);
      break;
    case 'expenses':
      setters.expenses(value as WorkspaceSnapshotData['expenses']);
      break;
    case 'expenseCategories':
      setters.expenseCategories(value as WorkspaceSnapshotData['expenseCategories']);
      break;
  }
};

/**
 * Restaure puis sauvegarde les sections métier d'une agence réelle.
 *
 * La copie locale reste toujours écrite par les magasins existants. Un marqueur
 * de sections « dirty » survit à une fermeture hors ligne ; à la reconnexion,
 * les modifications locales et distantes sont fusionnées automatiquement pour
 * ne perdre aucune commande créée sur un autre appareil.
 */
export const useWorkspaceSyncStore = ({
  enabled,
  shopId,
  role,
  storageKey,
  data,
  setters,
}: WorkspaceSyncDeps) => {
  const metaKey = storageKey('pressingpro_workspace_sync_meta');
  const [syncState, setSyncState] = useState<WorkspaceSyncState>({
    initialized: !enabled,
    status: enabled ? 'loading' : 'idle',
    error: null,
    savedAt: null,
    version: 0,
    writable: false,
    isOnline: getBrowserOnline(),
    pendingSections: [],
    lastLocalChangeAt: null,
    lastConflictMergedAt: null,
    nextRetryAt: null,
    activityLog: [],
  });

  const dataRef = useRef(data);
  dataRef.current = data;
  const settersRef = useRef(setters);
  settersRef.current = setters;

  const serialized = useMemo(
    () =>
      Object.fromEntries(
        WORKSPACE_SECTIONS.map((section) => [section, JSON.stringify(data[section])])
      ) as Record<WorkspaceSection, string>,
    [
      data.customers,
      data.orders,
      data.cashRegister,
      data.nextTicketNumber,
      data.logisticsTasks,
      data.employees,
      data.attendanceRecords,
      data.products,
      data.stockMovements,
      data.expenses,
      data.expenseCategories,
    ]
  );
  const serializedRef = useRef(serialized);
  serializedRef.current = serialized;

  const fallbackPermissions = useMemo(() => getWorkspacePermissions(role), [role]);
  const permissionsRef = useRef<WorkspacePermissions>(fallbackPermissions);
  const acknowledgedRef = useRef<Partial<Record<WorkspaceSection, string>>>({});
  const dirtyRef = useRef<Set<WorkspaceSection>>(new Set());
  const versionRef = useRef(0);
  const lastLocalChangeAtRef = useRef<string | null>(null);
  const activityLogRef = useRef<WorkspaceSyncLogEntry[]>([]);
  const hasRemoteRef = useRef(false);
  const initializedRef = useRef(!enabled);
  const isOnlineRef = useRef(getBrowserOnline());
  const generationRef = useRef(0);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptRef = useRef(0);
  const inFlightRef = useRef<Promise<boolean> | null>(null);
  const flushRef = useRef<(conflictRetryDepth?: number) => Promise<boolean>>(async () => false);
  const loadRemoteRef = useRef<() => Promise<boolean>>(async () => false);

  const getPendingSections = useCallback((): WorkspaceSection[] => {
    const permissions = permissionsRef.current;
    return WORKSPACE_SECTIONS.filter(
      (section) => permissions[section].write && dirtyRef.current.has(section)
    );
  }, []);

  const clearTimers = useCallback(() => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const persistMeta = useCallback(() => {
    try {
      const meta: WorkspaceSyncMeta = {
        version: versionRef.current,
        dirtySections: [...dirtyRef.current],
        lastLocalChangeAt: lastLocalChangeAtRef.current,
        activityLog: activityLogRef.current,
      };
      window.localStorage.setItem(metaKey, JSON.stringify(meta));
    } catch {
      // Les magasins métier restent persistés même si ce seul marqueur ne tient pas.
    }
  }, [metaKey]);

  const recordEvent = useCallback(
    (kind: WorkspaceSyncLogEventKind, message: string, sections?: WorkspaceSection[]) => {
      const entry: WorkspaceSyncLogEntry = {
        id: createLocalId('sync'),
        kind,
        message,
        ...(sections && sections.length > 0 ? { sections } : {}),
        at: new Date().toISOString(),
      };
      const nextLog = appendSyncLogEntry(activityLogRef.current, entry);
      activityLogRef.current = nextLog;
      persistMeta();
      setSyncState((previous) => ({ ...previous, activityLog: nextLog }));
    },
    [persistMeta]
  );

  const scheduleRetry = useCallback(() => {
    if (!enabled || !shopId || !isOnlineRef.current) return;
    if (retryAttemptRef.current >= MAX_AUTO_RETRY_ATTEMPTS) return;
    clearRetryTimer();
    const delayMs = computeBackoffDelayMs(retryAttemptRef.current);
    retryAttemptRef.current += 1;
    const nextRetryAt = new Date(Date.now() + delayMs).toISOString();
    setSyncState((previous) => ({ ...previous, nextRetryAt }));
    recordEvent(
      'retry_scheduled',
      `Nouvelle tentative automatique dans ${Math.round(delayMs / 1000)} s.`,
      getPendingSections()
    );
    const generation = generationRef.current;
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      if (generation !== generationRef.current || !isOnlineRef.current) return;
      if (!hasRemoteRef.current) {
        void (async () => {
          const loaded = await loadRemoteRef.current();
          if (loaded) await flushRef.current(0);
        })();
      } else {
        void flushRef.current(0);
      }
    }, delayMs);
  }, [clearRetryTimer, enabled, getPendingSections, recordEvent, shopId]);

  const scheduleFlush = useCallback(() => {
    if (!isOnlineRef.current) return;
    if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
    flushTimerRef.current = setTimeout(() => {
      flushTimerRef.current = null;
      void flushRef.current(0);
    }, DEBOUNCE_FLUSH_MS);
  }, []);

  const applyRemote = useCallback(
    (snapshot: WorkspaceSnapshotResponse, fromConflict = false) => {
      permissionsRef.current = snapshot.permissions;
      versionRef.current = snapshot.version;
      hasRemoteRef.current = true;
      retryAttemptRef.current = 0;
      clearRetryTimer();

      const currentData = dataRef.current;
      const currentSerialized = serializedRef.current;
      const dirty = dirtyRef.current;
      let needsSave = snapshot.version === 0;
      let didMerge = false;

      if (snapshot.version === 0) {
        // Premier compte réel : les enregistrements locaux existants deviennent
        // la première sauvegarde, sans changer leurs identifiants ni leurs liens.
        for (const section of WORKSPACE_SECTIONS) {
          acknowledgedRef.current[section] = currentSerialized[section];
          if (snapshot.permissions[section].write) {
            dirty.add(section);
            delete acknowledgedRef.current[section];
          }
        }
      } else {
        for (const section of WORKSPACE_SECTIONS) {
          const permission = snapshot.permissions[section];
          const remoteValue = snapshot.data[section];
          if (!permission.read || remoteValue === undefined) {
            acknowledgedRef.current[section] = currentSerialized[section];
            continue;
          }

          if (dirty.has(section) && permission.write) {
            // Fusionne la modification locale hors ligne avec la version distante
            // pour conserver les commandes / clients / tournées des deux appareils.
            const mergedValue = mergeWorkspaceSectionData(
              section,
              currentData[section],
              remoteValue as WorkspaceSnapshotData[typeof section]
            );
            const normalizedMerged =
              section === 'cashRegister'
                ? normalizeCashRegister(mergedValue, currentData.cashRegister)
                : mergedValue;

            const mergedJson = JSON.stringify(normalizedMerged);
            if (mergedJson !== JSON.stringify(remoteValue)) {
              didMerge = true;
            }
            applySection(settersRef.current, section, normalizedMerged, currentData[section]);
            serializedRef.current = {
              ...serializedRef.current,
              [section]: mergedJson,
            };
            dataRef.current = {
              ...dataRef.current,
              [section]: normalizedMerged,
            };
            delete acknowledgedRef.current[section];
            needsSave = true;
          } else {
            const normalizedValue =
              section === 'cashRegister'
                ? normalizeCashRegister(remoteValue, currentData.cashRegister)
                : remoteValue;
            applySection(
              settersRef.current,
              section,
              normalizedValue,
              currentData[section]
            );
            if (
              section === 'cashRegister' &&
              permission.write &&
              cashRegisterNeedsRepair(remoteValue)
            ) {
              // Une ancienne caisse partielle est réparée puis réenregistrée ;
              // les montants déjà valides sont conservés par la normalisation.
              dirty.add(section);
              delete acknowledgedRef.current[section];
              needsSave = true;
            } else {
              acknowledgedRef.current[section] = JSON.stringify(normalizedValue);
            }
          }
        }
      }

      initializedRef.current = true;
      persistMeta();
      const writable = WORKSPACE_SECTIONS.some((section) => snapshot.permissions[section].write);
      const pendingSections = getPendingSections();
      if (fromConflict || didMerge) {
        recordEvent(
          'conflict_merged',
          'Modifications hors ligne fusionnées avec la dernière version serveur.',
          pendingSections
        );
      }
      setSyncState((previous) => ({
        initialized: true,
        status: writable ? (needsSave ? 'saving' : 'saved') : 'idle',
        error: null,
        savedAt: snapshot.updatedAt,
        version: snapshot.version,
        writable,
        isOnline: isOnlineRef.current,
        pendingSections,
        lastLocalChangeAt: lastLocalChangeAtRef.current,
        lastConflictMergedAt:
          fromConflict || didMerge ? new Date().toISOString() : previous.lastConflictMergedAt ?? null,
        nextRetryAt: null,
        activityLog: activityLogRef.current,
      }));
      if (needsSave && writable && !fromConflict) scheduleFlush();
    },
    [clearRetryTimer, getPendingSections, persistMeta, recordEvent, scheduleFlush]
  );

  const loadRemote = useCallback(
    async (fromConflict = false): Promise<boolean> => {
      if (!enabled || !shopId) return true;
      if (!isOnlineRef.current) {
        if (!initializedRef.current) {
          permissionsRef.current = fallbackPermissions;
          acknowledgedRef.current = { ...serializedRef.current };
          initializedRef.current = true;
        }
        setSyncState((previous) => ({
          ...previous,
          initialized: true,
          status: getPendingSections().length > 0 ? 'error' : 'idle',
          error:
            getPendingSections().length > 0
              ? 'Hors ligne : vos modifications restent enregistrées localement et partiront automatiquement au retour du réseau.'
              : null,
          writable: WORKSPACE_SECTIONS.some((section) => permissionsRef.current[section].write),
          isOnline: false,
          pendingSections: getPendingSections(),
          nextRetryAt: null,
        }));
        return false;
      }

      const generation = generationRef.current;
      setSyncState((previous) => ({
        ...previous,
        status: 'loading',
        error: null,
        isOnline: isOnlineRef.current,
        nextRetryAt: null,
      }));
      try {
        const snapshot = await loadWorkspaceSnapshot(shopId);
        if (generation !== generationRef.current) return false;
        applyRemote(snapshot, fromConflict);
        return true;
      } catch (error) {
        if (generation !== generationRef.current) return false;
        if (!initializedRef.current) {
          // Mode hors ligne : ouvrir la copie locale, sans prétendre qu'elle est
          // synchronisée. Les prochaines modifications seront marquées dirty.
          permissionsRef.current = fallbackPermissions;
          acknowledgedRef.current = { ...serializedRef.current };
          initializedRef.current = true;
        }
        const errorMessage = getWorkspaceSyncErrorMessage(error);
        recordEvent('error', errorMessage, getPendingSections());
        setSyncState((previous) => ({
          ...previous,
          initialized: true,
          status: 'error',
          error: errorMessage,
          writable: WORKSPACE_SECTIONS.some((section) => permissionsRef.current[section].write),
          isOnline: isOnlineRef.current,
          pendingSections: getPendingSections(),
        }));
        if (isLikelyNetworkError(error) && isOnlineRef.current) {
          scheduleRetry();
        }
        return false;
      }
    },
    [applyRemote, enabled, fallbackPermissions, getPendingSections, recordEvent, scheduleRetry, shopId]
  );
  loadRemoteRef.current = () => loadRemote(false);

  const flush = useCallback(
    async (conflictRetryDepth = 0): Promise<boolean> => {
      if (!enabled || !shopId || !initializedRef.current) return true;
      if (inFlightRef.current) return inFlightRef.current;

      if (!isOnlineRef.current) {
        persistMeta();
        const pendingSections = getPendingSections();
        setSyncState((previous) => ({
          ...previous,
          initialized: true,
          status: pendingSections.length > 0 ? 'error' : 'idle',
          error:
            pendingSections.length > 0
              ? 'Hors ligne : vos modifications restent enregistrées localement et partiront automatiquement au retour du réseau.'
              : null,
          isOnline: false,
          pendingSections,
          nextRetryAt: null,
        }));
        return false;
      }

      if (!hasRemoteRef.current) {
        const loaded = await loadRemote(false);
        if (!loaded) return false;
      }

      const permissions = permissionsRef.current;
      const patch: WorkspaceSnapshotPatch = {};
      const sent: Partial<Record<WorkspaceSection, string>> = {};
      for (const section of WORKSPACE_SECTIONS) {
        if (!permissions[section].write) continue;
        const current = serializedRef.current[section];
        if (acknowledgedRef.current[section] === current && !dirtyRef.current.has(section)) continue;
        if (acknowledgedRef.current[section] === current && dirtyRef.current.has(section)) {
          dirtyRef.current.delete(section);
          continue;
        }
        Object.assign(patch, { [section]: dataRef.current[section] });
        sent[section] = current;
      }

      if (Object.keys(patch).length === 0) {
        retryAttemptRef.current = 0;
        clearRetryTimer();
        persistMeta();
        const writable = WORKSPACE_SECTIONS.some((section) => permissions[section].write);
        setSyncState((previous) => ({
          ...previous,
          initialized: true,
          status: writable ? 'saved' : 'idle',
          error: null,
          version: versionRef.current,
          writable,
          isOnline: isOnlineRef.current,
          pendingSections: [],
          nextRetryAt: null,
        }));
        return true;
      }

      const generation = generationRef.current;
      const operation = (async () => {
        setSyncState((previous) => ({
          ...previous,
          status: 'saving',
          error: null,
          isOnline: isOnlineRef.current,
          pendingSections: getPendingSections(),
          nextRetryAt: null,
        }));
        try {
          const response = await saveWorkspaceSnapshot(shopId, patch, versionRef.current);
          if (generation !== generationRef.current) return false;
          hasRemoteRef.current = true;
          versionRef.current = response.version;
          retryAttemptRef.current = 0;
          clearRetryTimer();
          const sentSections = Object.keys(sent) as WorkspaceSection[];
          for (const section of sentSections) {
            const sentValue = sent[section];
            if (sentValue === undefined) continue;
            acknowledgedRef.current[section] = sentValue;
            if (serializedRef.current[section] === sentValue) dirtyRef.current.delete(section);
          }
          recordEvent(
            'synced',
            `Synchronisé (v${response.version}) : ${formatSectionNames(sentSections)}.`,
            sentSections
          );
          const pendingSections = getPendingSections();
          const stillPending = pendingSections.length > 0;
          setSyncState((previous) => ({
            ...previous,
            initialized: true,
            status: stillPending ? 'saving' : 'saved',
            error: null,
            savedAt: response.savedAt,
            version: response.version,
            writable: true,
            isOnline: isOnlineRef.current,
            pendingSections,
            lastLocalChangeAt: lastLocalChangeAtRef.current,
            nextRetryAt: null,
            activityLog: activityLogRef.current,
          }));
          if (stillPending) scheduleFlush();
          return true;
        } catch (error) {
          if (generation !== generationRef.current) return false;
          persistMeta();

          // Conflit de version : recharger la dernière version distante, fusionner
          // automatiquement nos modifications hors ligne, puis retenter une fois.
          if (isWorkspaceVersionConflict(error) && conflictRetryDepth < 1 && isOnlineRef.current) {
            const loaded = await loadRemote(true);
            if (loaded && generation === generationRef.current) {
              inFlightRef.current = null;
              return flushRef.current(conflictRetryDepth + 1);
            }
          }

          const errorMessage = getWorkspaceSyncErrorMessage(error);
          recordEvent('error', errorMessage, getPendingSections());
          setSyncState((previous) => ({
            ...previous,
            initialized: true,
            status: 'error',
            error: errorMessage,
            isOnline: isOnlineRef.current,
            pendingSections: getPendingSections(),
          }));

          if (isLikelyNetworkError(error) && isOnlineRef.current) {
            scheduleRetry();
          }
          return false;
        }
      })();
      inFlightRef.current = operation;
      try {
        return await operation;
      } finally {
        if (inFlightRef.current === operation) inFlightRef.current = null;
      }
    },
    [clearRetryTimer, enabled, getPendingSections, loadRemote, persistMeta, recordEvent, scheduleFlush, scheduleRetry, shopId]
  );
  flushRef.current = flush;

  // Réinitialisation complète quand le compte ou l'agence change.
  useEffect(() => {
    generationRef.current += 1;
    clearTimers();
    retryAttemptRef.current = 0;
    inFlightRef.current = null;
    acknowledgedRef.current = {};
    permissionsRef.current = fallbackPermissions;
    hasRemoteRef.current = false;
    isOnlineRef.current = getBrowserOnline();

    const meta = readMeta(metaKey);
    if (!enabled || !shopId) {
      initializedRef.current = true;
      dirtyRef.current = new Set();
      versionRef.current = 0;
      lastLocalChangeAtRef.current = meta.lastLocalChangeAt ?? null;
      activityLogRef.current = meta.activityLog ?? [];
      setSyncState({
        initialized: true,
        status: 'idle',
        error: null,
        savedAt: null,
        version: 0,
        writable: false,
        isOnline: isOnlineRef.current,
        pendingSections: [],
        lastLocalChangeAt: lastLocalChangeAtRef.current,
        lastConflictMergedAt: null,
        nextRetryAt: null,
        activityLog: activityLogRef.current,
      });
      return;
    }

    dirtyRef.current = new Set(meta.dirtySections);
    versionRef.current = meta.version;
    lastLocalChangeAtRef.current = meta.lastLocalChangeAt ?? null;
    activityLogRef.current = meta.activityLog ?? [];
    initializedRef.current = false;
    setSyncState({
      initialized: false,
      status: 'loading',
      error: null,
      savedAt: null,
      version: meta.version,
      writable: WORKSPACE_SECTIONS.some((section) => fallbackPermissions[section].write),
      isOnline: isOnlineRef.current,
      pendingSections: [...meta.dirtySections],
      lastLocalChangeAt: lastLocalChangeAtRef.current,
      lastConflictMergedAt: null,
      nextRetryAt: null,
      activityLog: activityLogRef.current,
    });
    void loadRemote(false);

    return () => {
      generationRef.current += 1;
      clearTimers();
    };
  }, [clearTimers, enabled, fallbackPermissions, loadRemote, metaKey, shopId]);

  // Suivi réseau en temps réel + vidage automatique au retour en ligne ou mise en arrière-plan.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleOnline = () => {
      isOnlineRef.current = true;
      retryAttemptRef.current = 0;
      clearRetryTimer();
      recordEvent(
        'online',
        enabled
          ? 'Connexion rétablie : synchronisation automatique lancée.'
          : 'Connexion réseau rétablie.',
        enabled ? getPendingSections() : undefined
      );
      setSyncState((previous) => ({
        ...previous,
        isOnline: true,
        nextRetryAt: null,
      }));
      if (!enabled || !shopId) return;
      void (async () => {
        const loaded = await loadRemote(false);
        if (loaded && getPendingSections().length > 0) {
          await flushRef.current(0);
        }
      })();
    };

    const handleOffline = () => {
      isOnlineRef.current = false;
      clearTimers();
      const pendingSections = enabled ? getPendingSections() : [];
      recordEvent(
        'offline',
        pendingSections.length > 0
          ? `Mode hors ligne actif — ${pendingSections.length} section(s) en file d’attente.`
          : 'Mode hors ligne actif : les modifications seront enregistrées localement.',
        pendingSections
      );
      setSyncState((previous) => ({
        ...previous,
        isOnline: false,
        pendingSections,
        status: enabled && pendingSections.length > 0 ? 'error' : previous.status,
        error:
          enabled && pendingSections.length > 0
            ? 'Hors ligne : vos modifications restent enregistrées localement et partiront automatiquement au retour du réseau.'
            : previous.error,
        nextRetryAt: null,
      }));
    };

    const handleStorageError = (event: Event) => {
      const detail = (event as CustomEvent<StorageWriteErrorDetail>).detail;
      if (detail) {
        recordEvent('storage_error', detail.message);
      }
    };

    const handleFlushBeforeLeave = () => {
      if (!enabled || !shopId || !isOnlineRef.current) return;
      if (getPendingSections().length === 0) return;
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      void flushRef.current(0);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleFlushBeforeLeave();
      } else if (document.visibilityState === 'visible' && isOnlineRef.current && enabled && shopId) {
        if (getPendingSections().length > 0) {
          void flushRef.current(0);
        }
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('pagehide', handleFlushBeforeLeave);
    window.addEventListener(STORAGE_WRITE_ERROR_EVENT, handleStorageError);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('pagehide', handleFlushBeforeLeave);
      window.removeEventListener(STORAGE_WRITE_ERROR_EVENT, handleStorageError);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [clearRetryTimer, clearTimers, enabled, getPendingSections, loadRemote, recordEvent, shopId]);

  // Marque immédiatement toute évolution locale, même si le réseau est coupé.
  useEffect(() => {
    if (!enabled || !initializedRef.current) return;
    const newlyQueued: WorkspaceSection[] = [];
    for (const section of WORKSPACE_SECTIONS) {
      if (!permissionsRef.current[section].write) continue;
      if (acknowledgedRef.current[section] !== serialized[section]) {
        if (!dirtyRef.current.has(section)) newlyQueued.push(section);
        dirtyRef.current.add(section);
      }
    }
    if (newlyQueued.length > 0) {
      lastLocalChangeAtRef.current = new Date().toISOString();
      const pendingSections = getPendingSections();
      recordEvent(
        'queued',
        isOnlineRef.current
          ? `Mis en file : ${formatSectionNames(newlyQueued)}.`
          : `Enregistré hors ligne : ${formatSectionNames(newlyQueued)}.`,
        newlyQueued
      );
      setSyncState((previous) => ({
        ...previous,
        status: isOnlineRef.current ? 'saving' : 'error',
        error: isOnlineRef.current
          ? null
          : 'Hors ligne : vos modifications restent enregistrées localement et partiront automatiquement au retour du réseau.',
        isOnline: isOnlineRef.current,
        pendingSections,
        lastLocalChangeAt: lastLocalChangeAtRef.current,
      }));
      if (isOnlineRef.current) {
        scheduleFlush();
      }
    }
  }, [enabled, getPendingSections, recordEvent, scheduleFlush, serialized]);

  const retryWorkspaceSync = useCallback(() => {
    retryAttemptRef.current = 0;
    clearRetryTimer();
    void (async () => {
      const loaded = await loadRemote(false);
      if (loaded) await flushRef.current(0);
    })();
  }, [clearRetryTimer, loadRemote]);

  const flushWorkspaceSync = useCallback(async (): Promise<boolean> => {
    if (!enabled) return true;
    return flushRef.current(0);
  }, [enabled]);

  const clearWorkspaceSyncLog = useCallback(() => {
    activityLogRef.current = [];
    persistMeta();
    setSyncState((previous) => ({ ...previous, activityLog: [] }));
  }, [persistMeta]);

  return { workspaceSync: syncState, retryWorkspaceSync, flushWorkspaceSync, clearWorkspaceSyncLog };
};
