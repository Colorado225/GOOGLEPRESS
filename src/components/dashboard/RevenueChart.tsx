import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import { parseStoredDateTime, toISODate } from '../../lib/dates';

interface RevenueBucket {
  key: string;
  label: string;
  tooltip: string;
  value: number;
  ordersCount: number;
  isToday?: boolean;
}

const startOfDay = (date: Date): Date => {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  return d;
};

const addDays = (date: Date, days: number): Date => {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
};

const formatCompactXof = (value: number): string => {
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
};

export const RevenueChart: React.FC = () => {
  const { orders } = useApp();
  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const totalsByDay = useMemo(() => {
    const map = new Map<string, { value: number; ordersCount: number }>();
    for (const order of orders) {
      const received = parseStoredDateTime(order.receivedAt);
      if (!received) continue;
      const key = toISODate(received);
      const current = map.get(key) ?? { value: 0, ordersCount: 0 };
      current.value += order.total;
      current.ordersCount += 1;
      map.set(key, current);
    }
    return map;
  }, [orders]);

  const buckets = useMemo<RevenueBucket[]>(() => {
    const today = startOfDay(new Date());
    const todayKey = toISODate(today);

    if (viewMode === 'week') {
      return Array.from({ length: 7 }, (_, index) => {
        const date = addDays(today, index - 6);
        const key = toISODate(date);
        const total = totalsByDay.get(key) ?? { value: 0, ordersCount: 0 };
        return {
          key,
          label: new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(date).replace('.', ''),
          tooltip: new Intl.DateTimeFormat('fr-FR', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          }).format(date),
          value: total.value,
          ordersCount: total.ordersCount,
          isToday: key === todayKey,
        };
      });
    }

    const year = today.getFullYear();
    const month = today.getMonth();
    const lastDay = new Date(year, month + 1, 0).getDate();
    const monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(today);

    return [1, 8, 15, 22, 29]
      .filter((start) => start <= Math.min(today.getDate(), lastDay))
      .map((start) => {
        const end = Math.min(start + 6, lastDay, today.getDate());
        let value = 0;
        let ordersCount = 0;
        for (let day = start; day <= end; day += 1) {
          const key = toISODate(new Date(year, month, day, 12));
          const total = totalsByDay.get(key);
          if (total) {
            value += total.value;
            ordersCount += total.ordersCount;
          }
        }
        return {
          key: `month-${start}-${end}`,
          label: `${start}–${end}`,
          tooltip: `Du ${start} au ${end} ${monthLabel}`,
          value,
          ordersCount,
        };
      });
  }, [totalsByDay, viewMode]);

  const maxValue = Math.max(0, ...buckets.map((bucket) => bucket.value));
  const periodTotal = buckets.reduce((sum, bucket) => sum + bucket.value, 0);
  const periodOrdersCount = buckets.reduce((sum, bucket) => sum + bucket.ordersCount, 0);
  const selectedBucket = buckets.find((b) => b.key === activeKey) ?? null;

  return (
    <section className="card-3d w-full rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-[17px] font-bold text-zinc-950 dark:text-zinc-50 tracking-tight">
            Chiffre d’affaires
          </h2>
          <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400">
            {viewMode === 'week' ? '7 derniers jours' : 'Mois en cours'} · en FCFA
          </p>
        </div>

        <div className="inline-flex self-start sm:self-auto p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/80">
          <button
            type="button"
            onClick={() => {
              setViewMode('week');
              setActiveKey(null);
            }}
            className={`px-3.5 py-1.5 min-h-[34px] rounded-lg text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
              viewMode === 'week'
                ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-2xs'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            Semaine
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('month');
              setActiveKey(null);
            }}
            className={`px-3.5 py-1.5 min-h-[34px] rounded-lg text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
              viewMode === 'month'
                ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-2xs'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            Mois
          </button>
        </div>
      </div>

      {/* Zone du graphique à barres tactile */}
      <div className="flex items-end gap-2 sm:gap-3 h-[176px] pt-2 pb-1">
        {buckets.map((item, idx) => {
          const isSelected = activeKey === item.key;
          const isPeak = maxValue > 0 && item.value === maxValue;
          const height = maxValue > 0 ? 12 + (item.value / maxValue) * 116 : 10;

          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActiveKey(isSelected ? null : item.key)}
              onMouseEnter={() => setActiveKey(item.key)}
              onMouseLeave={() => setActiveKey(null)}
              aria-label={`${item.tooltip} : ${formatFCFA(item.value)}`}
              className="flex-1 flex flex-col items-center justify-end gap-2 h-full group focus:outline-none"
            >
              <span
                className={`font-mono text-[10.5px] sm:text-[11px] tabular-nums transition-colors ${
                  isSelected || isPeak
                    ? 'font-semibold text-blue-600 dark:text-blue-400'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {formatCompactXof(item.value)}
              </span>

              <div
                style={{
                  height: `${height}px`,
                  animationDelay: `${idx * 35}ms`,
                }}
                className={`animate-bar-grow w-full max-w-[44px] rounded-t-xl transition-colors duration-150 ${
                  isSelected
                    ? 'bg-blue-700 dark:bg-blue-300'
                    : isPeak
                      ? 'bg-blue-600 dark:bg-blue-400'
                      : item.isToday
                        ? 'bg-blue-200 dark:bg-blue-900 border border-dashed border-blue-500 dark:border-blue-400'
                        : 'bg-zinc-200 dark:bg-zinc-800 group-hover:bg-zinc-300 dark:group-hover:bg-zinc-700'
                }`}
              />

              <span
                className={`text-[11px] capitalize transition-colors whitespace-nowrap ${
                  isSelected || item.isToday
                    ? 'font-bold text-zinc-950 dark:text-zinc-50'
                    : 'font-medium text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Résumé contextuel au survol/toucher (jamais caché sur mobile) */}
      <div className="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3.5 border-t border-zinc-100 dark:border-zinc-800 text-[12.5px]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-zinc-600 dark:text-zinc-400">
          <span>
            {selectedBucket ? selectedBucket.tooltip : 'Total période'} :{' '}
            <strong className="font-mono font-semibold text-zinc-950 dark:text-zinc-50 tabular-nums">
              {formatFCFA(selectedBucket ? selectedBucket.value : periodTotal)}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {selectedBucket ? selectedBucket.ordersCount : periodOrdersCount} commande
            {(selectedBucket ? selectedBucket.ordersCount : periodOrdersCount) > 1 ? 's' : ''}
          </span>
        </div>
      </div>
    </section>
  );
};
