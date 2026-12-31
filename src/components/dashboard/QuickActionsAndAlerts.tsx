import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { getAlertProducts, getStockStatus } from '../../lib/inventory';
import { getPeriodRange, isISOInRange } from '../../lib/periods';
import { todayISO } from '../../lib/dates';
import { formatFCFA } from '../../data/demoData';
import { getPressingAlerts, getReadyOrdersToMarkNotified, type PressingAlert } from '../../lib/alerts';
import { Tabs } from '../common/Tabs';
import {
  Zap,
  Bell,
  Activity,
  ShoppingBag,
  Wallet,
  CheckCheck,
  BarChart3,
  ChevronRight,
} from 'lucide-react';

export const QuickActionsAndAlerts: React.FC = () => {
  const {
    setActiveScreen,
    setClosingZModalOpen,
    markReadyOrdersAsNotifiedLocally,
    setPreviewTicket,
    orders,
    products,
    attendanceRecords,
    employees,
    expenses,
  } = useApp();

  const stockAlerts = getAlertProducts(products);
  const stockOutCount = stockAlerts.filter(
    (p) => getStockStatus(p.currentQuantity, p.alertThreshold) === 'out'
  ).length;
  const today = todayISO();
  const presentTodayCount = attendanceRecords.filter(
    (r) => r.date === today && (r.status === 'present' || r.status === 'late')
  ).length;
  const monthRange = getPeriodRange('month');
  const monthExpensesTotal = expenses
    .filter((e) => e.status === 'recorded' && isISOInRange(e.date, monthRange))
    .reduce((sum, e) => sum + e.amountXof, 0);
  const alerts = getPressingAlerts(orders, products);
  const readyToNotifyCount = getReadyOrdersToMarkNotified(orders).length;

  const [panel, setPanel] = useState<'actions' | 'alertes' | 'signaux'>('actions');

  const handleAlertClick = (alert: PressingAlert) => {
    if (alert.orderId) {
      const found = orders.find((o) => o.id === alert.orderId);
      if (found) {
        setPreviewTicket(found);
        return;
      }
    }
    setActiveScreen(alert.screen);
  };

  return (
    <section className="card-3d w-full rounded-2xl p-4 sm:p-5 flex flex-col">
      <Tabs
        ariaLabel="Raccourcis du tableau de bord"
        size="sm"
        className="mb-4"
        activeId={panel}
        onChange={setPanel}
        tabs={[
          { id: 'actions', label: 'Actions', icon: <Zap className="w-3.5 h-3.5" aria-hidden="true" /> },
          {
            id: 'alertes',
            label: 'Alertes',
            icon: <Bell className="w-3.5 h-3.5" aria-hidden="true" />,
            badge: alerts.length > 0 ? alerts.length : undefined,
          },
          {
            id: 'signaux',
            label: 'Signaux',
            icon: <Activity className="w-3.5 h-3.5" aria-hidden="true" />,
            badge: stockAlerts.length > 0 ? stockAlerts.length : undefined,
          },
        ]}
      />

      {panel === 'actions' && (
        <div className="grid grid-cols-2 gap-2.5 flex-1">
          <button
            type="button"
            onClick={() => setActiveScreen('pos')}
            className="min-h-[82px] flex flex-col items-start justify-between p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/60 dark:bg-zinc-800/40 hover:border-blue-600/40 dark:hover:border-blue-400/40 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors text-left"
          >
            <ShoppingBag className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
              Réception
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveScreen('workshop')}
            className="min-h-[82px] flex flex-col items-start justify-between p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/60 dark:bg-zinc-800/40 hover:border-blue-600/40 dark:hover:border-blue-400/40 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors text-left"
          >
            <Wallet className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
              Encaisser
            </span>
          </button>

          <button
            type="button"
            onClick={markReadyOrdersAsNotifiedLocally}
            disabled={readyToNotifyCount === 0}
            title="Marque les commandes prêtes comme notifiées localement."
            className="min-h-[82px] flex flex-col items-start justify-between p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/60 dark:bg-zinc-800/40 hover:border-blue-600/40 dark:hover:border-blue-400/40 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors text-left disabled:cursor-not-allowed disabled:opacity-45"
          >
            <CheckCheck className="w-4 h-4 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
            <span className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              Notifier ({readyToNotifyCount})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setClosingZModalOpen(true)}
            className="min-h-[82px] flex flex-col items-start justify-between p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/60 dark:bg-zinc-800/40 hover:border-blue-600/40 dark:hover:border-blue-400/40 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors text-left"
          >
            <BarChart3 className="w-4 h-4 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
            <span className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
              Clôture Z
            </span>
          </button>
        </div>
      )}

      {panel === 'alertes' && (
        <div className="divide-y divide-zinc-100 dark:divide-zinc-800 flex-1">
          {alerts.length === 0 ? (
            <div className="py-6 text-center">
              <p className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                Aucune alerte active
              </p>
              <p className="mt-1 text-[12.5px] text-zinc-500 dark:text-zinc-400">
                Retards, stocks et notifications sont à jour.
              </p>
            </div>
          ) : (
            alerts.map((alert) => (
              <button
                key={alert.id}
                type="button"
                onClick={() => handleAlertClick(alert)}
                className="w-full min-h-[56px] flex justify-between items-center gap-3 py-3 hover:bg-zinc-50/80 dark:hover:bg-zinc-800/50 rounded-lg px-2 transition-colors text-left"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {alert.title}
                  </p>
                  <p className="text-[12px] text-zinc-500 dark:text-zinc-400 truncate">
                    {alert.detail}
                  </p>
                </div>
                <span
                  className={`text-[11.5px] font-semibold whitespace-nowrap shrink-0 ${
                    alert.severity === 'critical'
                      ? 'text-rose-700 dark:text-rose-400'
                      : alert.severity === 'warning'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-blue-600 dark:text-blue-400'
                  }`}
                >
                  {alert.severity === 'critical' ? 'Critique' : alert.severity === 'warning' ? 'À suivre' : 'Info'}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {panel === 'signaux' && (
        <div className="divide-y divide-zinc-100 dark:divide-zinc-800 flex-1">
          <button
            type="button"
            onClick={() => setActiveScreen('inventory')}
            className="w-full min-h-[56px] flex justify-between items-center gap-3 py-3 px-2 rounded-lg hover:bg-zinc-50/80 dark:hover:bg-zinc-800/50 text-left transition-colors"
          >
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                Alertes de stock
              </p>
              <p className="text-[12px] text-zinc-500 dark:text-zinc-400">
                {stockAlerts.length === 0
                  ? 'Aucun produit sous le seuil'
                  : `${stockAlerts.length} à surveiller · ${stockOutCount} rupture`}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span
                className={`font-mono text-[13px] font-semibold tabular-nums ${
                  stockOutCount > 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : stockAlerts.length > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {stockAlerts.length}
              </span>
              <ChevronRight className="w-4 h-4 text-zinc-400" aria-hidden="true" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveScreen('employees')}
            className="w-full min-h-[56px] flex justify-between items-center gap-3 py-3 px-2 rounded-lg hover:bg-zinc-50/80 dark:hover:bg-zinc-800/50 text-left transition-colors"
          >
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                Présences du jour
              </p>
              <p className="text-[12px] text-zinc-500 dark:text-zinc-400">
                {employees.filter((e) => e.status === 'active').length} employés actifs
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className="font-mono text-[13px] font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                {presentTodayCount}
              </span>
              <ChevronRight className="w-4 h-4 text-zinc-400" aria-hidden="true" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveScreen('expenses')}
            className="w-full min-h-[56px] flex justify-between items-center gap-3 py-3 px-2 rounded-lg hover:bg-zinc-50/80 dark:hover:bg-zinc-800/50 text-left transition-colors"
          >
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                Dépenses du mois
              </p>
              <p className="text-[12px] text-zinc-500 dark:text-zinc-400">
                Enregistrées hors annulées
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className="font-mono text-[13px] font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatFCFA(monthExpensesTotal)}
              </span>
              <ChevronRight className="w-4 h-4 text-zinc-400" aria-hidden="true" />
            </div>
          </button>
        </div>
      )}
    </section>
  );
};
