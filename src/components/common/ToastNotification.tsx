import React from 'react';
import { useApp } from '../../context/AppContext';
import { CheckCircle2, X } from 'lucide-react';

export const ToastNotification: React.FC = () => {
  const { notificationToast, showToast } = useApp();

  if (!notificationToast) return null;

  return (
    <div className="fixed bottom-[76px] md:bottom-5 left-4 right-4 md:left-auto md:right-5 z-50 flex justify-center md:justify-end pointer-events-none animate-sheet-up">
      <div
        role="status"
        className="pointer-events-auto bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950 px-4 py-3 rounded-2xl shadow-pop border border-zinc-800 dark:border-zinc-200 flex items-center gap-3 text-[13px] font-medium w-full md:w-auto md:max-w-sm"
      >
        <CheckCircle2 className="w-4 h-4 text-blue-400 dark:text-blue-600 shrink-0" aria-hidden="true" />
        <span className="flex-1 leading-snug">{notificationToast}</span>
        <button
          type="button"
          onClick={() => showToast('')}
          aria-label="Fermer la notification"
          className="text-zinc-400 hover:text-white dark:text-zinc-500 dark:hover:text-zinc-950 transition-colors p-1"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
