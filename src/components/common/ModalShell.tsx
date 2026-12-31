import React, { useEffect, useState } from 'react';
import { X, AlertTriangle } from 'lucide-react';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  onClose: () => void;
  isDirty?: boolean;
  maxWidthClass?: string;
  children: React.ReactNode;
}

/**
 * Coquille de fenêtre mobile-first :
 * - Sur mobile : feuille inférieure (bottom sheet) avec poignée de glissement et zone de sécurité
 * - Sur bureau : fenêtre centrée à élévation unique
 */
export const ModalShell: React.FC<ModalShellProps> = ({
  title,
  subtitle,
  icon,
  onClose,
  isDirty = false,
  maxWidthClass = 'max-w-md',
  children,
}) => {
  const [confirmAbandonOpen, setConfirmAbandonOpen] = useState(false);

  const requestClose = () => {
    if (isDirty) setConfirmAbandonOpen(true);
    else onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (confirmAbandonOpen) setConfirmAbandonOpen(false);
        else requestClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDirty, confirmAbandonOpen]);

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto animate-in fade-in duration-150">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-zinc-200 dark:border-zinc-700 shadow-pop ${maxWidthClass} w-full max-h-[92vh] sm:max-h-[88vh] flex flex-col overflow-hidden animate-sheet-up sm:animate-in sm:fade-in sm:zoom-in-95 sm:duration-200 pb-safe sm:pb-0`}
      >
        {/* Poignée tactile sur mobile */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <span className="h-1.5 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        </div>

        <div className="px-5 py-3.5 sm:py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {icon && <span className="text-blue-600 dark:text-blue-400 shrink-0">{icon}</span>}
            <div className="min-w-0">
              <h3 className="font-display font-bold text-[17px] text-zinc-950 dark:text-zinc-50 leading-tight truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-[12px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Fermer la fenêtre"
            className="flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-50 dark:hover:bg-zinc-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1">{children}</div>
      </div>

      {confirmAbandonOpen && (
        <ConfirmModal
          title="Abandonner les modifications ?"
          description="Des informations saisies n'ont pas été enregistrées. Fermer sans enregistrer les perdra définitivement."
          confirmLabel="Oui, abandonner"
          cancelLabel="Continuer la saisie"
          danger
          onConfirm={onClose}
          onCancel={() => setConfirmAbandonOpen(false)}
        />
      )}
    </div>
  );
};

interface SlidePanelProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

export const SlidePanel: React.FC<SlidePanelProps> = ({ title, subtitle, onClose, children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/50 backdrop-blur-[2px] flex justify-end animate-in fade-in duration-150">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="bg-white dark:bg-zinc-900 w-full sm:max-w-lg h-full overflow-y-auto border-l border-zinc-200 dark:border-zinc-800 shadow-pop animate-in slide-in-from-right duration-200 flex flex-col pb-safe"
      >
        <div className="bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border-b border-zinc-100 dark:border-zinc-800 px-5 py-4 pt-safe flex items-center justify-between gap-3 sticky top-0 z-10">
          <div className="min-w-0">
            <h3 className="font-display font-bold text-[17px] text-zinc-950 dark:text-zinc-50 leading-tight truncate">
              {title}
            </h3>
            {subtitle && (
              <p className="text-[12px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le détail"
            className="flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-50 dark:hover:bg-zinc-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 space-y-5 flex-1">{children}</div>
      </div>
    </div>
  );
};

interface ConfirmModalProps {
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  title,
  description,
  confirmLabel,
  cancelLabel = 'Annuler',
  danger = false,
  onConfirm,
  onCancel,
  children,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-[60] bg-zinc-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-zinc-200 dark:border-zinc-700 shadow-pop max-w-sm w-full p-6 pb-safe sm:pb-6 space-y-3.5 animate-sheet-up sm:animate-in sm:fade-in sm:zoom-in-95 sm:duration-200"
      >
        <div
          className={`w-11 h-11 rounded-2xl flex items-center justify-center mx-auto ${
            danger
              ? 'bg-rose-50 dark:bg-rose-950 text-rose-600 dark:text-rose-400'
              : 'bg-amber-50 dark:bg-amber-950 text-amber-600 dark:text-amber-400'
          }`}
        >
          <AlertTriangle className="w-5 h-5" />
        </div>
        <h3 className="font-display font-bold text-[17px] text-zinc-950 dark:text-zinc-50 text-center">
          {title}
        </h3>
        <div className="text-[13px] text-zinc-500 dark:text-zinc-400 text-center leading-relaxed">
          {description}
        </div>
        {children}
        <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 h-11 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-semibold rounded-xl text-[13.5px]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 h-11 font-semibold rounded-xl text-[13.5px] ${
              danger
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white dark:bg-blue-400 dark:text-zinc-950'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
