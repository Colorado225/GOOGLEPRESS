import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  GitMerge,
  HardDrive,
  Loader2,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  estimateStorageUsage,
  formatBytesFr,
  STORAGE_WRITE_ERROR_EVENT,
  type StorageWriteErrorDetail,
} from '../../lib/localPersistence';
import {
  WORKSPACE_SECTION_LABELS,
  type WorkspaceSyncLogEntry,
  type WorkspaceSyncLogEventKind,
} from '../../lib/workspaceSync';

const formatTimeShort = (iso?: string | null): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
};

const formatDateTimeShort = (iso?: string | null): string => {
  if (!iso) return 'Jamais';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Jamais';
  const isToday = date.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat('fr-FR', isToday
    ? { hour: '2-digit', minute: '2-digit', second: '2-digit' }
    : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
  ).format(date);
};

const LOG_EVENT_META: Record<
  WorkspaceSyncLogEventKind,
  { icon: React.ComponentType<{ className?: string }>; tone: string }
> = {
  queued: { icon: Clock, tone: 'text-amber-600 dark:text-amber-400' },
  synced: { icon: CheckCircle2, tone: 'text-emerald-600 dark:text-emerald-400' },
  offline: { icon: WifiOff, tone: 'text-amber-600 dark:text-amber-400' },
  online: { icon: Wifi, tone: 'text-emerald-600 dark:text-emerald-400' },
  conflict_merged: { icon: GitMerge, tone: 'text-blue-600 dark:text-blue-400' },
  retry_scheduled: { icon: RefreshCw, tone: 'text-amber-600 dark:text-amber-400' },
  error: { icon: AlertTriangle, tone: 'text-rose-600 dark:text-rose-400' },
  storage_error: { icon: HardDrive, tone: 'text-rose-600 dark:text-rose-400' },
};

/**
 * Indicateur de synchronisation en temps réel et journal des files d'attente
 * hors-ligne intégré à la barre supérieure.
 */
export const SyncStatusButton: React.FC = () => {
  const {
    workspace,
    workspaceSync,
    retryWorkspaceSync,
    clearWorkspaceSyncLog,
    setActiveScreen,
    showToast,
  } = useApp();

  const [open, setOpen] = useState(false);
  const [browserOnline, setBrowserOnline] = useState(
    () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)
  );
  const [storageError, setStorageError] = useState<StorageWriteErrorDetail | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOnline = () => setBrowserOnline(true);
    const handleOffline = () => setBrowserOnline(false);
    const handleStorageError = (event: Event) => {
      const detail = (event as CustomEvent<StorageWriteErrorDetail>).detail;
      if (detail) {
        setStorageError(detail);
        showToast(detail.message);
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener(STORAGE_WRITE_ERROR_EVENT, handleStorageError);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener(STORAGE_WRITE_ERROR_EVENT, handleStorageError);
    };
  }, [showToast]);

  // Fermer au clic extérieur ou avec Échap.
  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  // Actualiser le compte à rebours de retry tant que le panneau est ouvert ou qu'une reprise est planifiée.
  useEffect(() => {
    if (!open && !workspaceSync.nextRetryAt) return undefined;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, workspaceSync.nextRetryAt]);

  const isLive = workspace.mode === 'live' && workspaceSync.writable;
  const isOnline =
    workspace.mode === 'live' && typeof workspaceSync.isOnline === 'boolean'
      ? workspaceSync.isOnline
      : browserOnline;
  const pendingSections = workspaceSync.pendingSections ?? [];
  const pendingCount = pendingSections.length;
  const isBusy = workspaceSync.status === 'loading' || workspaceSync.status === 'saving';
  const activityLog: WorkspaceSyncLogEntry[] = workspaceSync.activityLog ?? [];

  const storageUsage = useMemo(() => {
    void open;
    void storageError;
    return estimateStorageUsage();
  }, [open, storageError]);

  const retryCountdownSeconds = useMemo(() => {
    if (!workspaceSync.nextRetryAt) return null;
    const target = Date.parse(workspaceSync.nextRetryAt);
    if (Number.isNaN(target)) return null;
    return Math.max(0, Math.ceil((target - nowMs) / 1000));
  }, [workspaceSync.nextRetryAt, nowMs]);

  const statusTone = useMemo(() => {
    if (storageError) return 'rose';
    if (!isOnline) return 'amber';
    if (isLive && workspaceSync.status === 'error') return 'rose';
    if (isLive && isBusy) return 'teal';
    if (isLive) return 'emerald';
    return 'neutral';
  }, [isBusy, isLive, isOnline, storageError, workspaceSync.status]);

  const shortLabel = storageError
    ? 'Stockage plein'
    : !isOnline
      ? pendingCount > 0
        ? `Hors ligne (${pendingCount})`
        : 'Hors ligne'
      : isLive
        ? workspaceSync.status === 'loading'
          ? 'Restauration…'
          : workspaceSync.status === 'saving'
            ? 'Synchro…'
            : workspaceSync.status === 'error'
              ? pendingCount > 0
                ? `En attente (${pendingCount})`
                : 'À synchroniser'
              : 'Synchronisé'
        : 'Local';

  const statusHeadline = storageError
    ? 'Stockage local saturé'
    : !isOnline
      ? 'Hors ligne — sauvegarde locale active'
      : isLive
        ? workspaceSync.status === 'loading'
          ? 'Restauration des données serveur…'
          : workspaceSync.status === 'saving'
            ? 'Synchronisation en cours…'
            : workspaceSync.status === 'error'
              ? 'Synchronisation en attente'
              : 'En ligne · Synchronisé'
        : 'En ligne · Mode local';

  const buttonColorClasses =
    statusTone === 'rose'
      ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/70 dark:text-rose-200'
      : statusTone === 'amber'
        ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/70 dark:text-amber-200'
        : statusTone === 'teal'
          ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/70 dark:text-blue-200'
          : statusTone === 'emerald'
            ? 'border-zinc-200 bg-white text-emerald-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-emerald-300 dark:hover:bg-zinc-800'
            : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800';

  const dotColorClasses =
    statusTone === 'rose'
      ? 'bg-rose-500'
      : statusTone === 'amber'
        ? 'bg-amber-500'
        : statusTone === 'teal'
          ? 'bg-blue-500 animate-pulse'
          : statusTone === 'emerald'
            ? 'bg-emerald-500'
            : 'bg-zinc-400';

  const badgeCount = pendingCount > 0 ? pendingCount : storageError ? 1 : 0;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`État de synchronisation : ${statusHeadline}`}
        title={workspaceSync.error ?? statusHeadline}
        className={`relative flex h-10 md:h-9 min-w-[40px] md:min-w-0 px-2 md:px-2.5 items-center justify-center gap-1.5 rounded-xl border text-[12px] font-semibold transition-colors ${buttonColorClasses}`}
      >
        <span className="relative flex h-4 w-4 items-center justify-center shrink-0">
          {storageError ? (
            <HardDrive className="h-4 w-4" aria-hidden="true" />
          ) : !isOnline ? (
            <CloudOff className="h-4 w-4" aria-hidden="true" />
          ) : isLive && isBusy ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : isLive && workspaceSync.status === 'error' ? (
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          ) : isLive ? (
            <Cloud className="h-4 w-4" aria-hidden="true" />
          ) : (
            <HardDrive className="h-4 w-4" aria-hidden="true" />
          )}
          <span
            className={`absolute -right-0.5 -bottom-0.5 h-2 w-2 rounded-full ring-2 ring-white dark:ring-zinc-900 ${dotColorClasses}`}
            aria-hidden="true"
          />
        </span>

        <span className="hidden xl:inline whitespace-nowrap">{shortLabel}</span>

        {badgeCount > 0 && (
          <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-600 px-1 font-mono text-[10px] font-bold text-white tabular-nums dark:bg-amber-400 dark:text-zinc-950">
            {badgeCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Synchronisation et journal hors-ligne"
          className="fixed sm:absolute right-3 sm:right-0 top-[56px] sm:top-auto sm:mt-2 w-[min(370px,calc(100vw-24px))] max-h-[calc(100vh-88px)] flex flex-col bg-white dark:bg-zinc-900 rounded-2xl shadow-pop border border-zinc-200 dark:border-zinc-800 z-50 text-left overflow-hidden animate-sheet-up"
        >
          {/* En-tête d'état en temps réel */}
          <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/80">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${dotColorClasses}`} aria-hidden="true" />
                <p className="font-display text-[13.5px] font-bold text-zinc-950 dark:text-zinc-50 truncate">
                  {statusHeadline}
                </p>
              </div>
              <p className="mt-1 text-[11.5px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                {isLive ? (
                  <>
                    v{workspaceSync.version} · Dernière synchro : {formatDateTimeShort(workspaceSync.savedAt)}
                  </>
                ) : (
                  <>Stockage local du navigateur · {storageUsage.keyCount} clé(s)</>
                )}
              </p>
              {retryCountdownSeconds !== null && isOnline && (
                <p className="mt-1 text-[11.5px] font-medium text-amber-700 dark:text-amber-300 font-mono tabular-nums">
                  Nouvelle tentative automatique dans {retryCountdownSeconds} s
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Fermer le panneau de synchronisation"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800">
            {/* Alerte de stockage local (uniquement si problème ou saturation) */}
            {(storageError || storageUsage.percentUsed >= 75) && (
              <div className="px-4 py-3 bg-amber-50/70 dark:bg-amber-950/40">
                <div className="flex items-start gap-2.5 text-[12px] text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {storageError ? 'Écriture locale refusée' : 'Stockage local presque plein'}
                    </p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed opacity-90">
                      {storageError
                        ? storageError.message
                        : `${storageUsage.percentUsed}% utilisé. Exportez une sauvegarde chiffrée avant d’atteindre la limite du navigateur.`}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveScreen('settings');
                        setStorageError(null);
                        setOpen(false);
                      }}
                      className="mt-1.5 text-[11.5px] font-bold underline underline-offset-2"
                    >
                      Ouvrir les sauvegardes →
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* File d'attente hors-ligne */}
            <div className="px-4 py-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  File d’attente hors-ligne
                </p>
                <span className="font-mono text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums">
                  {pendingCount} en attente
                </span>
              </div>

              {pendingCount === 0 ? (
                <p className="rounded-xl border border-emerald-100 bg-emerald-50/70 px-3 py-2 text-[12px] text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                  {isLive
                    ? 'Aucune modification en attente : toutes vos données sont à jour.'
                    : 'Vos données sont conservées localement sur cet appareil.'}
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {pendingSections.map((section) => (
                    <li
                      key={section}
                      className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/60 px-3 py-2 text-[12px] dark:border-amber-900/70 dark:bg-amber-950/40"
                    >
                      <span className="flex items-center gap-2 font-semibold text-amber-950 dark:text-amber-100">
                        <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                        {WORKSPACE_SECTION_LABELS[section]}
                      </span>
                      <span className="font-mono text-[11px] text-amber-800 dark:text-amber-300 tabular-nums">
                        {formatTimeShort(workspaceSync.lastLocalChangeAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex items-center gap-2 pt-0.5">
                {isLive && (
                  <button
                    type="button"
                    onClick={retryWorkspaceSync}
                    disabled={!isOnline || isBusy}
                    className="flex-1 inline-flex h-8 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 text-[12px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-400 dark:text-zinc-950 dark:hover:bg-blue-300"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Synchroniser
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveScreen('settings');
                    setOpen(false);
                  }}
                  className={`${isLive ? '' : 'flex-1'} inline-flex h-8 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 text-[12px] font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700`}
                >
                  <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                  Sauvegardes
                </button>
              </div>
            </div>

            {/* Journal des événements récents */}
            <div className="px-4 py-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Journal récent ({activityLog.length})
                </p>
                {activityLog.length > 0 && (
                  <button
                    type="button"
                    onClick={clearWorkspaceSyncLog}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    Effacer
                  </button>
                )}
              </div>

              {activityLog.length === 0 ? (
                <p className="py-2 text-[12px] text-zinc-500 dark:text-zinc-400">
                  Aucun événement de file d’attente enregistré pour le moment.
                </p>
              ) : (
                <ul className="max-h-[210px] overflow-y-auto space-y-1.5 pr-1">
                  {activityLog.map((entry) => {
                    const meta = LOG_EVENT_META[entry.kind];
                    const Icon = meta.icon;
                    return (
                      <li
                        key={entry.id}
                        className="flex items-start gap-2 rounded-lg bg-zinc-50 px-2.5 py-1.5 text-[11.5px] dark:bg-zinc-800/60"
                      >
                        <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${meta.tone}`} aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="text-zinc-800 dark:text-zinc-200 leading-snug">{entry.message}</p>
                        </div>
                        <span className="shrink-0 font-mono text-[10.5px] text-zinc-400 tabular-nums">
                          {formatTimeShort(entry.at)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Jauge compacte de stockage local */}
          <div className="px-4 py-2.5 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/80">
            <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
              <span>Stockage local</span>
              <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums">
                {formatBytesFr(storageUsage.usedBytes)} / {formatBytesFr(storageUsage.quotaBytes)} ({storageUsage.percentUsed}%)
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div
                className={`h-full rounded-full transition-all ${
                  storageUsage.percentUsed >= 85
                    ? 'bg-rose-500'
                    : storageUsage.percentUsed >= 65
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.max(storageUsage.usedBytes > 0 ? 2 : 0, storageUsage.percentUsed)}%` }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
