import React from 'react';
import { useApp } from '../../context/AppContext';
import { AppHeader } from '../layout/AppHeader';
import { MetricCards } from './MetricCards';
import { RevenueChart } from './RevenueChart';
import { QuickActionsAndAlerts } from './QuickActionsAndAlerts';
import { RecentOrdersTable } from './RecentOrdersTable';
import { Plus, ShoppingBag } from 'lucide-react';
import { capitalize, formatLongDate } from '../../lib/dates';
import { getWorkspaceLabel, isLiveWorkspace } from '../../lib/workspaceScope';
import { Reveal } from '../common/Reveal';

export const DashboardPage: React.FC = () => {
  const { setActiveScreen, workspace, orders, customers } = useApp();
  const workspaceLabel = getWorkspaceLabel(workspace);
  const isEmptyWorkspace = isLiveWorkspace(workspace) && orders.length === 0;

  return (
    <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-5">
      <AppHeader
        title="Tableau de bord"
        subtitle={`${capitalize(formatLongDate(new Date()))} · ${workspaceLabel}`}
        primaryAction={{
          label: 'Nouvelle réception',
          onClick: () => setActiveScreen('pos'),
        }}
      />

      {isEmptyWorkspace && (
        <Reveal>
          <section className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5">
            <div className="flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-300">
                <ShoppingBag className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-[16px] font-bold text-zinc-950 dark:text-zinc-50">
                  Votre espace démarre vide
                </h2>
                <p className="mt-1 text-[13.5px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {customers.length === 0
                    ? 'Aucune donnée de démonstration n’a été reprise : pas de client, pas de commande, pas d’employé. Les indicateurs ci-dessous resteront à zéro jusqu’à votre première réception.'
                    : 'Aucune réception enregistrée pour le moment. Les indicateurs se rempliront dès la première commande.'}
                </p>
                <div className="mt-4 flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveScreen('pos')}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-[13.5px] font-semibold text-white hover:bg-blue-700 dark:bg-blue-400 dark:text-zinc-950"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Enregistrer une réception
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveScreen('clients')}
                    className="inline-flex h-11 items-center justify-center rounded-xl border border-zinc-200 bg-white px-5 text-[13.5px] font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    Ouvrir les clients
                  </button>
                </div>
              </div>
            </div>
          </section>
        </Reveal>
      )}

      <Reveal>
        <MetricCards />
      </Reveal>

      <Reveal delay={60}>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
          <div className="lg:col-span-2 flex">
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
