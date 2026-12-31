import React from 'react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import { isCashRegisterFromPreviousDay } from '../../lib/cashRegister';
import { formatISODateFr } from '../../lib/dates';
import { getUserDisplayName, getWorkspaceLabel } from '../../lib/workspaceScope';
import { Printer, Lock, CheckCircle2, AlertTriangle } from 'lucide-react';

export const DailyClosingCard: React.FC = () => {
  const { cashRegister, closedZReports, setClosingZModalOpen, showToast, workspace } = useApp();

  const fromPreviousDay = isCashRegisterFromPreviousDay(cashRegister);
  const lastReport = closedZReports[0] ?? null;
  const hasMonthlyGoal = cashRegister.targetGoal > 0;
  const monthlyPercent = hasMonthlyGoal
    ? Math.min(100, Math.round((cashRegister.monthAchieved / cashRegister.targetGoal) * 100))
    : 0;

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col justify-between">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display font-bold text-[15px] text-zinc-950 dark:text-zinc-50 tracking-tight truncate">
              Caisse — clôture du jour
            </h2>
            <p className="text-[12px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
              {getWorkspaceLabel(workspace)} • {getUserDisplayName(workspace)} •{' '}
              {formatISODateFr(cashRegister.date)}
            </p>
          </div>

          {fromPreviousDay ? (
            <span className="shrink-0 text-[10.5px] font-semibold px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" /> À clôturer
            </span>
          ) : lastReport ? (
            <span
              className={`shrink-0 text-[10.5px] font-semibold px-2 py-0.5 rounded-md border flex items-center gap-1 ${
                lastReport.variance === 0
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                  : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
              }`}
            >
              {lastReport.variance === 0 ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : (
                <AlertTriangle className="w-3 h-3" />
              )}
              {lastReport.variance === 0
                ? 'Équilibrée'
                : `Écart ${formatFCFA(lastReport.variance)}`}
            </span>
          ) : (
            <span className="shrink-0 text-[10.5px] font-semibold px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700">
              Ouverte
            </span>
          )}
        </div>

        {fromPreviousDay && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[12px] text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <p className="leading-snug">
              Caisse ouverte depuis le <span className="font-semibold">{formatISODateFr(cashRegister.date)}</span> : clôturez avant de poursuivre la journée.
            </p>
          </div>
        )}

        {/* 3 Payment modes breakdown */}
        <div className="grid grid-cols-3 gap-2 mt-3 text-center">
          <div className="bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl p-2.5">
            <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 uppercase tracking-wide font-medium">
              ESPÈCES
            </p>
            <p className="font-mono font-bold text-[14px] text-zinc-950 dark:text-zinc-100 tabular-nums mt-0.5">
              {new Intl.NumberFormat('fr-FR').format(cashRegister.cashAmount)}
            </p>
          </div>
          <div className="bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl p-2.5">
            <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 uppercase tracking-wide font-medium">
              WAVE
            </p>
            <p className="font-mono font-bold text-[14px] text-zinc-950 dark:text-zinc-100 tabular-nums mt-0.5">
              {new Intl.NumberFormat('fr-FR').format(cashRegister.waveAmount)}
            </p>
          </div>
          <div className="bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl p-2.5">
            <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 uppercase tracking-wide font-medium">
              MTN / OM
            </p>
            <p className="font-mono font-bold text-[14px] text-zinc-950 dark:text-zinc-100 tabular-nums mt-0.5">
              {new Intl.NumberFormat('fr-FR').format(cashRegister.momoAmount)}
            </p>
          </div>
        </div>

        {/* Total encaissé */}
        <div className="flex justify-between items-baseline mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <span className="text-[13px] text-zinc-600 dark:text-zinc-400 font-medium">
            Total encaissé
          </span>
          <span className="font-mono font-bold text-[18px] text-zinc-950 dark:text-zinc-50 tracking-tight tabular-nums">
            {formatFCFA(cashRegister.totalAmount)}
          </span>
        </div>

        {/* Real monthly goal progress */}
        <div className="mt-2.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            <span>
              Mois : <strong className="font-mono text-zinc-700 dark:text-zinc-200">{formatFCFA(cashRegister.monthAchieved)}</strong>
            </span>
            <span className="font-mono">
              {hasMonthlyGoal
                ? `${monthlyPercent}% de ${formatFCFA(cashRegister.targetGoal)}`
                : 'Objectif non défini'}
            </span>
          </div>
          <div className="h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-1.5 bg-blue-600 dark:bg-blue-400 rounded-full transition-all duration-500"
              style={{ width: `${monthlyPercent}%` }}
            />
          </div>
        </div>

        <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 mt-2.5 tabular-nums flex items-center justify-between gap-2">
          <span>Fond : {formatFCFA(cashRegister.floatAmount)}</span>
          <span className="truncate text-right">
            {lastReport
              ? `Dernier Z (${formatISODateFr(lastReport.date)}) : ${formatFCFA(lastReport.totalAmount)}`
              : 'Aucune clôture Z archivée'}
          </span>
        </p>
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-2.5 mt-4 pt-2">
        <button
          type="button"
          onClick={() =>
            showToast('Impression du ticket récapitulatif & reçu de caisse en cours...')
          }
          className="min-h-[42px] border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800/70 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-100 rounded-xl text-[13px] font-semibold transition-colors flex items-center justify-center gap-1.5"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>Ticket + Reçu</span>
        </button>
        <button
          type="button"
          onClick={() => setClosingZModalOpen(true)}
          className="min-h-[42px] bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[13px] font-semibold transition-colors flex items-center justify-center gap-1.5"
        >
          <Lock className="w-3.5 h-3.5" />
          <span>Clôture Z</span>
        </button>
      </div>
    </div>
  );
};
