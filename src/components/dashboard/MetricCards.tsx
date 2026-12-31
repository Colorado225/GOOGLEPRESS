import React from 'react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import { parseStoredDateTime } from '../../lib/dates';
import { getPressingAlerts, getReadyOrdersToMarkNotified } from '../../lib/alerts';
import { isOrderLate } from '../../lib/reports';
import { toFiniteNumber } from '../../lib/numbers';

const isToday = (value: string): boolean => {
  const date = parseStoredDateTime(value);
  if (!date) return false;
  const today = new Date();
  return (
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate()
  );
};

export const MetricCards: React.FC = () => {
  const { cashRegister, orders, products } = useApp();

  const todayOrders = orders.filter((order) => isToday(order.receivedAt));
  const todayOrdersTotal = todayOrders.reduce(
    (sum, order) => sum + toFiniteNumber(order.total),
    0
  );
  const averageTodayTicket =
    todayOrders.length > 0 ? Math.round(todayOrdersTotal / todayOrders.length) : null;

  const activeOrders = orders.filter((order) => order.status !== 'delivered');
  const activeArticles = activeOrders.reduce(
    (sum, order) =>
      sum +
      (Array.isArray(order.lines) ? order.lines : []).reduce(
        (lineSum, line) => lineSum + toFiniteNumber(line.quantity),
        0
      ),
    0
  );
  const lateOrdersCount = activeOrders.filter((order) => isOrderLate(order)).length;

  const readyOrders = orders.filter((order) => order.status === 'ready');
  const readyBalanceToCollect = readyOrders.reduce(
    (sum, order) => sum + toFiniteNumber(order.remainingBalance),
    0
  );
  const readyToNotifyCount = getReadyOrdersToMarkNotified(orders).length;
  const readyMarkedCount = readyOrders.length - readyToNotifyCount;

  const alerts = getPressingAlerts(orders, products);
  const firstAlert = alerts[0];
  const alertToneClass = !firstAlert
    ? 'text-emerald-700 dark:text-emerald-400'
    : firstAlert.severity === 'critical'
      ? 'text-rose-700 dark:text-rose-400'
      : 'text-amber-700 dark:text-amber-400';

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {/* CA du jour */}
      <article className="card-3d hover-lift rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-h-[116px]">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[12px] sm:text-[12.5px] font-medium text-zinc-500 dark:text-zinc-400">
            CA du jour
          </p>
          <span className="hidden sm:inline text-[11.5px] text-zinc-400 dark:text-zinc-500 tabular-nums">
            {todayOrders.length} dépôt{todayOrders.length > 1 ? 's' : ''}
          </span>
        </div>
        <p className="font-mono text-[19px] sm:text-[24px] font-semibold text-zinc-950 dark:text-zinc-50 mt-2 tracking-tight tabular-nums leading-none">
          {formatFCFA(toFiniteNumber(cashRegister.totalAmount))}
        </p>
        <p className="text-[11.5px] sm:text-[12px] text-zinc-500 dark:text-zinc-400 mt-2 truncate">
          {averageTodayTicket === null
            ? 'Aucune réception aujourd’hui'
            : `Panier moy. ${formatFCFA(averageTodayTicket)}`}
        </p>
      </article>

      {/* Commandes en cours */}
      <article className="card-3d hover-lift rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-h-[116px]">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[12px] sm:text-[12.5px] font-medium text-zinc-500 dark:text-zinc-400">
            En cours
          </p>
          <span className="hidden sm:inline text-[11.5px] text-zinc-400 dark:text-zinc-500 tabular-nums">
            {activeOrders.length} active{activeOrders.length > 1 ? 's' : ''}
          </span>
        </div>
        <p className="font-mono text-[19px] sm:text-[24px] font-semibold text-zinc-950 dark:text-zinc-50 mt-2 tracking-tight tabular-nums leading-none">
          {activeArticles}{' '}
          <span className="font-sans text-[12px] sm:text-[13px] font-medium text-zinc-500 dark:text-zinc-400">
            pcs/kg
          </span>
        </p>
        <p className="text-[11.5px] sm:text-[12px] text-zinc-500 dark:text-zinc-400 mt-2 truncate">
          {lateOrdersCount > 0 ? (
            <span className="font-medium text-amber-700 dark:text-amber-400 tabular-nums">
              {lateOrdersCount} en retard à relancer
            </span>
          ) : (
            'Aucun retard signalé'
          )}
        </p>
      </article>

      {/* Prêts à remettre */}
      <article className="card-3d hover-lift rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-h-[116px]">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[12px] sm:text-[12.5px] font-medium text-zinc-500 dark:text-zinc-400">
            À encaisser
          </p>
          <span className="hidden sm:inline text-[11.5px] text-zinc-400 dark:text-zinc-500 tabular-nums">
            {readyOrders.length} prête{readyOrders.length > 1 ? 's' : ''}
          </span>
        </div>
        <p className="font-mono text-[19px] sm:text-[24px] font-semibold text-zinc-950 dark:text-zinc-50 mt-2 tracking-tight tabular-nums leading-none">
          {readyOrders.length > 0 ? formatFCFA(readyBalanceToCollect) : '—'}
        </p>
        <p className="text-[11.5px] sm:text-[12px] text-zinc-500 dark:text-zinc-400 mt-2 truncate">
          {readyOrders.length === 0
            ? 'Aucune commande prête'
            : `${readyMarkedCount}/${readyOrders.length} notifiée(s)`}
        </p>
      </article>

      {/* Alertes */}
      <article className="card-3d hover-lift rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-h-[116px]">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-[12px] sm:text-[12.5px] font-medium text-zinc-500 dark:text-zinc-400">
            Alertes
          </p>
          <span className={`text-[11.5px] font-semibold tabular-nums ${alertToneClass}`}>
            {alerts.length === 0 ? 'OK' : `${alerts.length} active${alerts.length > 1 ? 's' : ''}`}
          </span>
        </div>
        <p className="font-display text-[15px] sm:text-[16px] font-bold text-zinc-950 dark:text-zinc-50 mt-2 leading-snug line-clamp-2">
          {firstAlert ? firstAlert.title : 'Tout est à jour'}
        </p>
        <p className="text-[11.5px] sm:text-[12px] text-zinc-500 dark:text-zinc-400 mt-1.5 truncate">
          {firstAlert ? firstAlert.detail : 'Retards et stocks nominaux'}
        </p>
      </article>
    </div>
  );
};
