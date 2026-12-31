import type {
  AttendanceRecord,
  CashRegisterData,
  Customer,
  Employee,
  Expense,
  ExpenseCategory,
  InventoryProduct,
  LaundryOrder,
  LogisticsTask,
  OrderPayment,
  OrderStatus,
  StockMovement,
} from '../types';
import type { StaffRole } from './staffAccess';
import type { Json } from './database.types';
import { getSupabaseClient } from './supabase';

/**
 * Sections métier sauvegardées par agence. Le brouillon POS, le panier et les
 * positions GPS éphémères restent volontairement locaux. Les paramètres et les
 * emplacements ont déjà leur synchronisation normalisée dédiée.
 */
export const WORKSPACE_SECTIONS = [
  'customers',
  'orders',
  'cashRegister',
  'nextTicketNumber',
  'logisticsTasks',
  'employees',
  'attendanceRecords',
  'products',
  'stockMovements',
  'expenses',
  'expenseCategories',
] as const;

export type WorkspaceSection = (typeof WORKSPACE_SECTIONS)[number];

export interface WorkspaceSnapshotData {
  customers: Customer[];
  orders: LaundryOrder[];
  cashRegister: CashRegisterData;
  nextTicketNumber: number;
  logisticsTasks: LogisticsTask[];
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  products: InventoryProduct[];
  stockMovements: StockMovement[];
  expenses: Expense[];
  expenseCategories: ExpenseCategory[];
}

export type WorkspaceSnapshotPatch = Partial<WorkspaceSnapshotData>;

export interface WorkspaceSectionPermission {
  read: boolean;
  write: boolean;
}

export type WorkspacePermissions = Record<WorkspaceSection, WorkspaceSectionPermission>;

export interface WorkspaceSnapshotResponse {
  data: WorkspaceSnapshotPatch;
  permissions: WorkspacePermissions;
  version: number;
  updatedAt: string | null;
}

export interface WorkspaceSaveResponse {
  version: number;
  savedAt: string;
  sections: string[];
}

export type WorkspaceSyncStatus = 'idle' | 'loading' | 'saving' | 'saved' | 'error';

export const WORKSPACE_SECTION_LABELS: Record<WorkspaceSection, string> = {
  customers: 'Clients',
  orders: 'Commandes',
  cashRegister: 'Caisse',
  nextTicketNumber: 'Numérotation tickets',
  logisticsTasks: 'Tournées',
  employees: 'Personnel',
  attendanceRecords: 'Présences',
  products: 'Produits',
  stockMovements: 'Mouvements stock',
  expenses: 'Dépenses',
  expenseCategories: 'Catégories dépenses',
};

export type WorkspaceSyncLogEventKind =
  | 'queued'
  | 'synced'
  | 'offline'
  | 'online'
  | 'conflict_merged'
  | 'retry_scheduled'
  | 'error'
  | 'storage_error';

export interface WorkspaceSyncLogEntry {
  id: string;
  kind: WorkspaceSyncLogEventKind;
  message: string;
  sections?: WorkspaceSection[];
  at: string;
}

export const MAX_SYNC_LOG_ENTRIES = 25;

const SYNC_LOG_KINDS: ReadonlySet<string> = new Set<WorkspaceSyncLogEventKind>([
  'queued',
  'synced',
  'offline',
  'online',
  'conflict_merged',
  'retry_scheduled',
  'error',
  'storage_error',
]);

/** Valide et borne les entrées du journal de synchronisation lues depuis localStorage. */
export const sanitizeSyncLogEntries = (value: unknown): WorkspaceSyncLogEntry[] => {
  if (!Array.isArray(value)) return [];
  const valid: WorkspaceSyncLogEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    if (
      typeof candidate.id !== 'string' ||
      typeof candidate.kind !== 'string' ||
      !SYNC_LOG_KINDS.has(candidate.kind) ||
      typeof candidate.message !== 'string' ||
      typeof candidate.at !== 'string'
    ) {
      continue;
    }
    const sections = Array.isArray(candidate.sections)
      ? candidate.sections.filter((section): section is WorkspaceSection =>
          WORKSPACE_SECTIONS.includes(section as WorkspaceSection)
        )
      : undefined;
    valid.push({
      id: candidate.id,
      kind: candidate.kind as WorkspaceSyncLogEventKind,
      message: candidate.message,
      ...(sections && sections.length > 0 ? { sections } : {}),
      at: candidate.at,
    });
    if (valid.length >= MAX_SYNC_LOG_ENTRIES) break;
  }
  return valid;
};

/** Ajoute une entrée en tête du journal de file d'attente en bornant sa taille. */
export const appendSyncLogEntry = (
  entries: WorkspaceSyncLogEntry[],
  entry: WorkspaceSyncLogEntry,
  maxEntries = MAX_SYNC_LOG_ENTRIES
): WorkspaceSyncLogEntry[] => [entry, ...entries].slice(0, Math.max(1, maxEntries));

export interface WorkspaceSyncState {
  /** La première lecture (ou son repli local après erreur) est terminée. */
  initialized: boolean;
  status: WorkspaceSyncStatus;
  error: string | null;
  savedAt: string | null;
  version: number;
  /** Au moins une section peut être écrite par ce rôle. */
  writable: boolean;
  /** Connectivité réseau détectée par le navigateur. */
  isOnline?: boolean;
  /** Sections modifiées localement en attente d'envoi serveur. */
  pendingSections?: WorkspaceSection[];
  /** Horodatage ISO de la dernière modification locale mise en file. */
  lastLocalChangeAt?: string | null;
  /** Horodatage ISO de la dernière fusion automatique après conflit de version. */
  lastConflictMergedAt?: string | null;
  /** Horodatage ISO de la prochaine tentative automatique planifiée. */
  nextRetryAt?: string | null;
  /** Journal des événements de file d'attente hors-ligne et de synchronisation. */
  activityLog?: WorkspaceSyncLogEntry[];
}

const OWNER_MANAGER: StaffRole[] = ['organization_owner', 'shop_manager'];
const CASH_DESK: StaffRole[] = [...OWNER_MANAGER, 'cashier'];
const OPERATIONS: StaffRole[] = [...CASH_DESK, 'workshop'];
const STOCK_WRITERS: StaffRole[] = [...OWNER_MANAGER, 'workshop'];

const ROLE_RULES: Record<WorkspaceSection, { read: StaffRole[]; write: StaffRole[] }> = {
  customers: { read: CASH_DESK, write: CASH_DESK },
  orders: { read: OPERATIONS, write: OPERATIONS },
  cashRegister: { read: CASH_DESK, write: CASH_DESK },
  nextTicketNumber: { read: CASH_DESK, write: CASH_DESK },
  logisticsTasks: { read: OPERATIONS, write: OPERATIONS },
  employees: { read: OPERATIONS, write: OWNER_MANAGER },
  attendanceRecords: { read: OWNER_MANAGER, write: OWNER_MANAGER },
  products: { read: OPERATIONS, write: OWNER_MANAGER },
  stockMovements: { read: OPERATIONS, write: STOCK_WRITERS },
  expenses: { read: OWNER_MANAGER, write: OWNER_MANAGER },
  expenseCategories: { read: OWNER_MANAGER, write: OWNER_MANAGER },
};

/**
 * Repli local utilisé uniquement pour savoir quelles modifications marquer en
 * attente. La base reste l'autorité : elle revérifie chaque section à l'écriture.
 */
export const getWorkspacePermissions = (role: StaffRole | null | undefined): WorkspacePermissions =>
  Object.fromEntries(
    WORKSPACE_SECTIONS.map((section) => [
      section,
      {
        read: Boolean(role && ROLE_RULES[section].read.includes(role)),
        write: Boolean(role && ROLE_RULES[section].write.includes(role)),
      },
    ])
  ) as WorkspacePermissions;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const parseWorkspaceSnapshot = (value: unknown): WorkspaceSnapshotResponse => {
  if (!isObject(value) || !isObject(value.data) || !isObject(value.permissions)) {
    throw new Error('La sauvegarde distante a un format illisible.');
  }
  // La RPC renvoie `null` lorsqu'aucune ligne n'existe encore pour l'agence.
  // C'est l'équivalent fonctionnel de la version 0 attendue à la première
  // écriture. PostgREST peut aussi sérialiser un bigint en texte.
  const version =
    value.version === null
      ? 0
      : typeof value.version === 'number'
        ? value.version
        : typeof value.version === 'string' && value.version.trim()
          ? Number(value.version)
          : Number.NaN;
  if (!Number.isInteger(version) || version < 0) {
    throw new Error('La version de la sauvegarde distante est invalide.');
  }
  const fallback = getWorkspacePermissions(null);
  const permissions = Object.fromEntries(
    WORKSPACE_SECTIONS.map((section) => {
      const candidate = (value.permissions as Record<string, unknown>)[section];
      return [
        section,
        isObject(candidate)
          ? { read: candidate.read === true, write: candidate.write === true }
          : fallback[section],
      ];
    })
  ) as WorkspacePermissions;
  return {
    data: value.data as WorkspaceSnapshotPatch,
    permissions,
    version,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : null,
  };
};

export const parseWorkspaceSaveResponse = (value: unknown): WorkspaceSaveResponse => {
  if (!isObject(value) || typeof value.savedAt !== 'string') {
    throw new Error('La confirmation de sauvegarde est illisible.');
  }
  const version =
    typeof value.version === 'number'
      ? value.version
      : typeof value.version === 'string' && value.version.trim()
        ? Number(value.version)
        : Number.NaN;
  if (!Number.isInteger(version) || version < 1) {
    throw new Error('La confirmation de sauvegarde est illisible.');
  }
  return {
    version,
    savedAt: value.savedAt,
    sections: Array.isArray(value.sections)
      ? value.sections.filter((section): section is string => typeof section === 'string')
      : [],
  };
};

export const loadWorkspaceSnapshot = async (shopId: string): Promise<WorkspaceSnapshotResponse> => {
  const client = getSupabaseClient();
  if (!client) throw new Error('Le service de sauvegarde Supabase est indisponible.');
  const { data, error } = await client.rpc('get_workspace_snapshot', { target_shop_id: shopId });
  if (error) throw error;
  return parseWorkspaceSnapshot(data);
};

export const saveWorkspaceSnapshot = async (
  shopId: string,
  patch: WorkspaceSnapshotPatch,
  expectedVersion: number
): Promise<WorkspaceSaveResponse> => {
  const client = getSupabaseClient();
  if (!client) throw new Error('Le service de sauvegarde Supabase est indisponible.');
  const { data, error } = await client.rpc('save_workspace_snapshot', {
    target_shop_id: shopId,
    patch: patch as unknown as Json,
    expected_version: expectedVersion,
  });
  if (error) throw error;
  return parseWorkspaceSaveResponse(data);
};

const ORDER_STATUS_RANK: Record<OrderStatus, number> = {
  received: 0,
  washing: 1,
  ironing: 2,
  ready: 3,
  delivered: 4,
};

const parseIsoMs = (value?: string): number => {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const mergeOrderPayments = (
  localPayments?: OrderPayment[],
  remotePayments?: OrderPayment[]
): OrderPayment[] | undefined => {
  if (!localPayments?.length && !remotePayments?.length) return undefined;
  const byId = new Map<string, OrderPayment>();
  for (const payment of remotePayments ?? []) {
    byId.set(payment.id, payment);
  }
  for (const payment of localPayments ?? []) {
    byId.set(payment.id, payment);
  }
  return [...byId.values()].sort(
    (a, b) => parseIsoMs(a.recordedAt) - parseIsoMs(b.recordedAt)
  );
};

const pickMoreAdvancedOrder = (local: LaundryOrder, remote: LaundryOrder): LaundryOrder => {
  const localRank = ORDER_STATUS_RANK[local.status] ?? 0;
  const remoteRank = ORDER_STATUS_RANK[remote.status] ?? 0;
  if (localRank !== remoteRank) {
    return localRank > remoteRank ? local : remote;
  }

  const localTs = Math.max(
    parseIsoMs(local.deliveredAt),
    parseIsoMs(local.readyAt),
    parseIsoMs(local.storedAt)
  );
  const remoteTs = Math.max(
    parseIsoMs(remote.deliveredAt),
    parseIsoMs(remote.readyAt),
    parseIsoMs(remote.storedAt)
  );
  if (localTs !== remoteTs) {
    return localTs > remoteTs ? local : remote;
  }

  const localPaymentsCount = local.payments?.length ?? 0;
  const remotePaymentsCount = remote.payments?.length ?? 0;
  if (localPaymentsCount !== remotePaymentsCount) {
    return localPaymentsCount > remotePaymentsCount ? local : remote;
  }

  // À progression égale, la modification locale en attente prime.
  return local;
};

/**
 * Fusionne sans perte les commandes locales (hors ligne) et distantes :
 * - les commandes créées sur un seul appareil sont toutes conservées ;
 * - pour une même commande, le statut le plus avancé et l'union des
 *   encaissements horodatés sont retenus.
 */
export const mergeOrdersForSync = (
  localOrders: LaundryOrder[],
  remoteOrders: LaundryOrder[]
): LaundryOrder[] => {
  const remoteById = new Map(remoteOrders.map((order) => [order.id, order]));
  const seen = new Set<string>();
  const merged: LaundryOrder[] = [];

  for (const localOrder of localOrders) {
    seen.add(localOrder.id);
    const remoteOrder = remoteById.get(localOrder.id);
    if (!remoteOrder) {
      merged.push(localOrder);
      continue;
    }

    const winner = pickMoreAdvancedOrder(localOrder, remoteOrder);
    const other = winner === localOrder ? remoteOrder : localOrder;
    const mergedPayments = mergeOrderPayments(localOrder.payments, remoteOrder.payments);

    let depositPaid = winner.depositPaid;
    let remainingBalance = winner.remainingBalance;
    if (mergedPayments && mergedPayments.length > 0) {
      const recordedTotal = mergedPayments.reduce(
        (sum, payment) => sum + (Number.isFinite(payment.amount) ? payment.amount : 0),
        0
      );
      if (recordedTotal > depositPaid) {
        depositPaid = Math.min(winner.total, recordedTotal);
        remainingBalance = Math.max(0, winner.total - depositPaid);
      }
    }

    merged.push({
      ...winner,
      payments: mergedPayments,
      depositPaid,
      remainingBalance,
      rackLocation: winner.rackLocation ?? other.rackLocation,
      storageLocationId: winner.storageLocationId ?? other.storageLocationId,
      storageLocationCode: winner.storageLocationCode ?? other.storageLocationCode,
      storageLocationLabel: winner.storageLocationLabel ?? other.storageLocationLabel,
      storagePackageCount: winner.storagePackageCount ?? other.storagePackageCount,
      deliveryTaskId: winner.deliveryTaskId ?? other.deliveryTaskId,
      collectionTaskId: winner.collectionTaskId ?? other.collectionTaskId,
      promisedAtISO: winner.promisedAtISO ?? other.promisedAtISO,
      smsSent: Boolean(winner.smsSent || other.smsSent),
    });
  }

  for (const remoteOrder of remoteOrders) {
    if (!seen.has(remoteOrder.id)) {
      merged.push(remoteOrder);
    }
  }

  return merged;
};

/** Fusionne deux listes de clients en conservant les fiches créées sur chaque appareil. */
export const mergeCustomersForSync = (
  localCustomers: Customer[],
  remoteCustomers: Customer[]
): Customer[] => {
  const remoteById = new Map(remoteCustomers.map((customer) => [customer.id, customer]));
  const seen = new Set<string>();
  const merged: Customer[] = [];

  for (const localCustomer of localCustomers) {
    seen.add(localCustomer.id);
    const remoteCustomer = remoteById.get(localCustomer.id);
    if (!remoteCustomer) {
      merged.push(localCustomer);
      continue;
    }
    merged.push({
      ...localCustomer,
      address: localCustomer.address.trim() || remoteCustomer.address,
      depositsCount: Math.max(localCustomer.depositsCount, remoteCustomer.depositsCount),
      isVip: Boolean(localCustomer.isVip || remoteCustomer.isVip),
    });
  }

  for (const remoteCustomer of remoteCustomers) {
    if (!seen.has(remoteCustomer.id)) {
      merged.push(remoteCustomer);
    }
  }

  return merged;
};

/** Fusion générique par identifiant en conservant l'élément ayant le `updatedAt` le plus récent. */
export const mergeByIdUpdatedAt = <T extends { id: string; updatedAt?: string }>(
  localItems: T[],
  remoteItems: T[]
): T[] => {
  const remoteById = new Map(remoteItems.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const merged: T[] = [];

  for (const localItem of localItems) {
    seen.add(localItem.id);
    const remoteItem = remoteById.get(localItem.id);
    if (!remoteItem) {
      merged.push(localItem);
      continue;
    }
    const localTs = parseIsoMs(localItem.updatedAt);
    const remoteTs = parseIsoMs(remoteItem.updatedAt);
    merged.push(remoteTs > localTs ? remoteItem : localItem);
  }

  for (const remoteItem of remoteItems) {
    if (!seen.has(remoteItem.id)) {
      merged.push(remoteItem);
    }
  }

  return merged;
};

/** Fusionne une section modifiée hors ligne avec sa version distante avant réenvoi. */
export const mergeWorkspaceSectionData = <K extends WorkspaceSection>(
  section: K,
  localValue: WorkspaceSnapshotData[K],
  remoteValue: WorkspaceSnapshotData[K] | undefined
): WorkspaceSnapshotData[K] => {
  if (remoteValue === undefined) return localValue;
  switch (section) {
    case 'orders':
      if (Array.isArray(localValue) && Array.isArray(remoteValue)) {
        return mergeOrdersForSync(
          localValue as LaundryOrder[],
          remoteValue as LaundryOrder[]
        ) as WorkspaceSnapshotData[K];
      }
      return localValue;
    case 'customers':
      if (Array.isArray(localValue) && Array.isArray(remoteValue)) {
        return mergeCustomersForSync(
          localValue as Customer[],
          remoteValue as Customer[]
        ) as WorkspaceSnapshotData[K];
      }
      return localValue;
    case 'logisticsTasks':
      if (Array.isArray(localValue) && Array.isArray(remoteValue)) {
        return mergeByIdUpdatedAt(
          localValue as LogisticsTask[],
          remoteValue as LogisticsTask[]
        ) as WorkspaceSnapshotData[K];
      }
      return localValue;
    case 'nextTicketNumber':
      if (typeof localValue === 'number' && typeof remoteValue === 'number') {
        return Math.max(localValue, remoteValue) as WorkspaceSnapshotData[K];
      }
      return localValue;
    default:
      return localValue;
  }
};

/** Détecte une coupure réseau ou une erreur temporaire de transport HTTP. */
export const isLikelyNetworkError = (error: unknown): boolean => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const candidate = error as { name?: unknown; message?: unknown; code?: unknown } | null;
  if (candidate?.name === 'TypeError') return true;
  const message = typeof candidate?.message === 'string' ? candidate.message : '';
  return /failed to fetch|network|timeout|offline|load failed|connection/i.test(message);
};

/** Délai de relance exponentiel borné à 30 secondes. */
export const computeBackoffDelayMs = (attempt: number): number => {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(30_000, 2_000 * 2 ** safeAttempt);
};

export const isWorkspaceVersionConflict = (error: unknown): boolean => {
  const candidate = error as { code?: unknown; message?: unknown } | null;
  return (
    candidate?.code === 'P0002' ||
    (typeof candidate?.message === 'string' && candidate.message.includes('Conflit de version'))
  );
};

export const getWorkspaceSyncErrorMessage = (error: unknown): string => {
  if (isWorkspaceVersionConflict(error)) {
    return 'Une autre session a enregistré des modifications. Fusion automatique en cours ou cliquez sur « Réessayer ».';
  }
  if (isLikelyNetworkError(error)) {
    return 'Connexion perdue. Vos commandes restent enregistrées sur cet appareil et seront envoyées automatiquement au retour du réseau.';
  }
  const candidate = error as { message?: unknown } | null;
  if (typeof candidate?.message === 'string' && candidate.message.trim()) {
    return candidate.message;
  }
  return 'La sauvegarde distante est momentanément indisponible. Vos données restent conservées sur cet appareil.';
};
