import React from 'react';
import { useApp } from '../../context/AppContext';
import { AppHeader } from '../layout/AppHeader';
import { MetricCards } from './MetricCards';
import { RevenueChart } from './RevenueChart';
import { QuickActionsAndAlerts } from './QuickActionsAndAlerts';
import { RecentOrdersTable } from './RecentOrdersTable';
import { Plus } from 'lucide-react';
import { capitalize, formatLongDate } from '../../lib/dates';
import { getWorkspaceLabel, isLiveWorkspace } from '../../lib/workspaceScope';
import { Reveal } from '../common/Reveal';

export const DashboardPage: React.FC = () => {
  const { setActiveScreen, workspace, orders, canAccessScreen } = useApp();
  const workspaceLabel = getWorkspaceLabel(workspace);
  const isEmptyWorkspace = isLiveWorkspace(workspace) && orders.length === 0;

  return (
    <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-5">
      <AppHeader
        title="Accueil"
        subtitle={`${capitalize(formatLongDate(new Date()))} · ${workspaceLabel}`}
      />

      {isEmptyWorkspace && (
        <Reveal>
          <section className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-display text-[15px] font-bold text-zinc-950 dark:text-zinc-50">
                Aucune commande enregistrée
              </h2>
              <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                Créez votre première commande pour démarrer.
              </p>
            </div>
            {canAccessScreen('pos') && (
            <button
              type="button"
              onClick={() => setActiveScreen('pos')}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-[13px] font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Première commande
            </button>
            )}
          </section>
        </Reveal>
      )}

      <Reveal>
        <MetricCards />
      </Reveal>

      <Reveal delay={60}>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
          {/* Graphique masqué sur téléphone : l’accueil reste court, le détail est sur PC et tablette. */}
          <div className="hidden sm:flex lg:col-span-2">
            <RevenueChart />
          </div>
          <div className="flex">
            <QuickActionsAndAlerts />
          </div>
        </div>
      </Reveal>

      <Reveal delay={110}>
        <RecentOrdersTable />
      </Reveal>
    </div>
  );
};
