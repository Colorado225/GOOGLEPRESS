import React from 'react';
import { useApp } from '../../context/AppContext';
import { Plus, Search } from 'lucide-react';
import { getWorkspaceLabel } from '../../lib/workspaceScope';

interface AppHeaderProps {
  title: string;
  subtitle: string;
  primaryAction?: {
    label: string;
    onClick: () => void;
    icon?: React.ReactNode;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
    icon?: React.ReactNode;
  };
  onSearch?: (term: string) => void;
}

/**
 * En-tête de section mobile-first :
 * - Typographie Bricolage Grotesque, métadonnées sobres sans pastilles
 * - Bouton d'action pleine largeur sur petit écran (>= 44px de zone tactile)
 */
export const AppHeader: React.FC<AppHeaderProps> = ({
  title,
  subtitle,
  primaryAction,
  secondaryAction,
  onSearch,
}) => {
  const { workspace } = useApp();
  const workspaceLabel = getWorkspaceLabel(workspace);
  const [searchTerm, setSearchTerm] = React.useState('');

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const term = e.target.value;
    setSearchTerm(term);
    if (onSearch) onSearch(term);
  };

  return (
    <div className="mb-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-[26px] sm:text-[30px] font-bold leading-tight tracking-tight text-zinc-950 dark:text-zinc-50">
            {title}
          </h1>
          <p className="mt-1 text-[13px] sm:text-[13.5px] text-zinc-500 dark:text-zinc-400">
            {subtitle}
            {!subtitle.includes(workspaceLabel) && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-medium text-zinc-700 dark:text-zinc-300">{workspaceLabel}</span>
              </>
            )}
          </p>
        </div>

        {(onSearch || secondaryAction || primaryAction) && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
            {onSearch && (
              <div className="relative w-full sm:w-56">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={handleSearchChange}
                  placeholder="Rechercher ticket, client…"
                  className="w-full h-11 sm:h-10 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 text-[13.5px] rounded-xl pl-10 pr-3 focus:outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10"
                />
              </div>
            )}

            <div className="flex items-center gap-2">
              {secondaryAction && (
                <button
                  type="button"
                  onClick={secondaryAction.onClick}
                  className="flex-1 sm:flex-initial h-11 sm:h-10 px-4 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-[13.5px] font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  {secondaryAction.icon}
                  <span>{secondaryAction.label}</span>
                </button>
              )}

              {primaryAction && (
                <button
                  type="button"
                  onClick={primaryAction.onClick}
                  className="flex-1 sm:flex-initial h-11 sm:h-10 px-5 bg-blue-600 hover:bg-blue-700 dark:bg-blue-400 dark:hover:bg-blue-300 text-white dark:text-zinc-950 text-[13.5px] font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  {primaryAction.icon || <Plus className="w-4 h-4 shrink-0" />}
                  <span>{primaryAction.label.replace(/^\+\s*/, '')}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
