import React from 'react';
import { useApp } from '../../context/AppContext';
import { X, Keyboard, Sparkles } from 'lucide-react';

export const KeyboardShortcutsModal: React.FC = () => {
  const { shortcutHelpOpen, setShortcutHelpOpen, setActiveScreen, setClosingZModalOpen, toggleSidebar, toggleTheme } = useApp();

  if (!shortcutHelpOpen) return null;

  const categories = [
    {
      title: 'Navigation & recherche rapide',
      shortcuts: [
        { key: '⌘ + K', alt: 'Ctrl + K', label: 'Recherche rapide (ticket, client, vêtement)', action: () => {} },
        { key: 'F1', alt: 'Alt + 1', label: 'Tableau de bord', action: () => setActiveScreen('dashboard') },
        { key: 'F2', alt: 'Alt + 2', label: 'Réception comptoir (POS)', action: () => setActiveScreen('pos') },
        { key: 'F3', alt: 'Alt + 3', label: 'Atelier de production (Kanban)', action: () => setActiveScreen('workshop') },
        { key: 'F4', alt: 'Alt + 4', label: 'Caisse & Clôture journalière (Z)', action: () => setClosingZModalOpen(true) },
        { key: 'Alt + 5', alt: 'Alt + U', label: 'Fichier Clients', action: () => setActiveScreen('clients') },
        { key: 'Alt + 6', alt: 'Alt + O', label: 'Toutes les Commandes', action: () => setActiveScreen('orders') },
        { key: 'Alt + 7', alt: '', label: 'Personnel & présences', action: () => setActiveScreen('employees') },
        { key: 'Alt + 8', alt: '', label: 'Stocks & inventaire', action: () => setActiveScreen('inventory') },
        { key: 'Alt + 9', alt: '', label: 'Dépenses', action: () => setActiveScreen('expenses') },
        { key: 'Alt + 0', alt: '', label: 'Rapports', action: () => setActiveScreen('reports') },
      ],
    },
    {
      title: 'Interface & fenêtres',
      shortcuts: [
        { key: 'Alt + S', alt: 'B', label: 'Coulisser / Replier la barre latérale', action: toggleSidebar },
        { key: 'Alt + T', alt: '', label: 'Basculer le thème clair / sombre', action: toggleTheme },
        { key: 'Echap', alt: 'Esc', label: 'Fermer toute boîte de dialogue / ticket', action: () => setShortcutHelpOpen(false) },
        { key: 'F9', alt: '?', label: 'Afficher ce guide des raccourcis', action: () => {} },
      ],
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Raccourcis clavier"
    >
      <div className="bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-lg max-w-lg w-full overflow-hidden animate-sheet-up flex flex-col max-h-[88vh] pb-safe">
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        </div>
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Keyboard className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-[17px] text-zinc-950 dark:text-zinc-50 leading-tight">
                Raccourcis clavier
              </h3>
              <p className="text-[12px] text-zinc-500 dark:text-zinc-400">
                Optimisé pour la saisie rapide au comptoir
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShortcutHelpOpen(false)}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-5 text-[13px] overflow-y-auto flex-1">
          <p className="text-zinc-600 dark:text-zinc-400 text-[12.5px] bg-blue-50/70 dark:bg-blue-950/40 p-3 rounded-xl flex items-start gap-2">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <span>
              Les touches directes (<strong>D</strong>, <strong>N</strong>, <strong>A</strong>, <strong>B</strong>) fonctionnent hors champ de saisie.
            </span>
          </p>

          {categories.map((cat, i) => (
            <div key={i} className="space-y-2">
              <h4 className="text-[12px] font-semibold text-zinc-500 dark:text-zinc-400">
                {cat.title}
              </h4>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden bg-zinc-50/40 dark:bg-zinc-800/30">
                {cat.shortcuts.map((sc, j) => (
                  <button
                    key={j}
                    type="button"
                    onClick={() => {
                      sc.action();
                      setShortcutHelpOpen(false);
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2 flex items-center justify-between gap-3 text-left hover:bg-zinc-100/80 dark:hover:bg-zinc-800/70 transition-colors"
                  >
                    <span className="font-medium text-zinc-800 dark:text-zinc-200 text-[13px] truncate">
                      {sc.label}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <kbd className="font-mono px-2 py-0.5 text-[11px] font-semibold bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-md tabular-nums">
                        {sc.key}
                      </kbd>
                      {sc.alt && (
                        <span className="text-[10.5px] text-zinc-400">ou</span>
                      )}
                      {sc.alt && (
                        <kbd className="font-mono px-1.5 py-0.5 text-[10.5px] font-medium bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 rounded-md">
                          {sc.alt}
                        </kbd>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="bg-zinc-50 dark:bg-zinc-900 px-5 py-3.5 border-t border-zinc-100 dark:border-zinc-800 flex justify-between items-center text-[12px] text-zinc-500 dark:text-zinc-400 shrink-0">
          <span>
            <kbd className="font-mono font-semibold border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 rounded bg-white dark:bg-zinc-800">
              Echap
            </kbd>{' '}
            pour fermer
          </span>
          <button
            type="button"
            onClick={() => setShortcutHelpOpen(false)}
            className="min-h-[40px] bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 rounded-xl text-[13px] transition-colors"
          >
            Compris
          </button>
        </div>
      </div>
    </div>
  );
};
