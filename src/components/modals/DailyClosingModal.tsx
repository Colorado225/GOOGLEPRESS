import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import { isCashRegisterFromPreviousDay } from '../../lib/cashRegister';
import { formatISODateFr, formatLongDateTime, parseStoredDateTime } from '../../lib/dates';
import type { DailyClosingReport } from '../../types';
import { X, Lock, CheckCircle2, AlertTriangle, History } from 'lucide-react';

export const DailyClosingModal: React.FC = () => {
  const {
    closingZModalOpen,
    setClosingZModalOpen,
    cashRegister,
    closedZReports,
    closeCashRegisterZ,
    showToast,
  } = useApp();

  const [countedCash, setCountedCash] = useState(
    String(Math.round(cashRegister.cashAmount + cashRegister.floatAmount))
  );
  const [note, setNote] = useState('');
  const [archivedReport, setArchivedReport] = useState<DailyClosingReport | null>(null);

  useEffect(() => {
    if (closingZModalOpen) {
      setCountedCash(String(Math.round(cashRegister.cashAmount + cashRegister.floatAmount)));
      setNote('');
      setArchivedReport(null);
    }
  }, [closingZModalOpen]);

  if (!closingZModalOpen) return null;

  const totalTheoriqueEspeces = cashRegister.cashAmount + cashRegister.floatAmount;
  const countedNum = parseInt(countedCash.replace(/\D/g, ''), 10) || 0;
  const variance = countedNum - totalTheoriqueEspeces;
  const fromPreviousDay = isCashRegisterFromPreviousDay(cashRegister);
  const recentReports = closedZReports.slice(0, 3);

  const handleValidateZ = () => {
    const report = closeCashRegisterZ(countedNum, note);
    setArchivedReport(report);
    showToast(
      `Clôture Z du ${formatISODateFr(report.date)} archivée (écart : ${formatFCFA(report.variance)}).`
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Clôture de caisse journalière"
    >
      <div className="bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-lg max-w-md w-full max-h-[92vh] flex flex-col overflow-hidden animate-sheet-up pb-safe">
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        </div>
        <div className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400">
              <Lock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-[17px] text-zinc-950 dark:text-zinc-50 truncate">
                Clôture journalière (Z)
              </h3>
              <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 truncate">
                Journée ouverte : {formatISODateFr(archivedReport ? archivedReport.date : cashRegister.date)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setClosingZModalOpen(false)}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-[13.5px] overflow-y-auto">
          {!archivedReport && fromPreviousDay && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-[12.5px] text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <p className="leading-snug">
                Caisse ouverte depuis le <span className="font-semibold">{formatISODateFr(cashRegister.date)}</span> : clôturez avant de poursuivre la journée.
              </p>
            </div>
          )}

          {archivedReport ? (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/35 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-display font-bold text-[14.5px]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Rapport Z archivé</span>
              </div>
              <div className="divide-y divide-emerald-200/60 dark:divide-emerald-800/50 text-[12.5px]">
                <div className="flex justify-between py-1.5 text-zinc-700 dark:text-zinc-300">
                  <span>Date comptable</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatISODateFr(archivedReport.date)}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 text-zinc-700 dark:text-zinc-300">
                  <span>Total encaissé</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatFCFA(archivedReport.totalAmount)}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 text-zinc-700 dark:text-zinc-300">
                  <span>Espèces théoriques</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatFCFA(archivedReport.theoreticalCash)}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 text-zinc-700 dark:text-zinc-300">
                  <span>Espèces comptées</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatFCFA(archivedReport.countedCash)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 font-bold">
                  <span className="text-zinc-900 dark:text-zinc-100">Écart enregistré</span>
                  <span
                    className={`font-mono tabular-nums ${
                      archivedReport.variance === 0
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : archivedReport.variance > 0
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatFCFA(archivedReport.variance)}
                  </span>
                </div>
              </div>
              {archivedReport.note && (
                <p className="text-[12px] text-zinc-600 dark:text-zinc-300 pt-1 italic">
                  Note : {archivedReport.note}
                </p>
              )}
              <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 pt-1">
                La caisse du jour a été remise à zéro. Le fond de roulement ({formatFCFA(cashRegister.floatAmount)}) est conservé.
              </p>
            </div>
          ) : (
            <>
              <div className="bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 rounded-xl p-4 space-y-2.5">
                <p className="font-display font-bold text-zinc-900 dark:text-zinc-100 text-[14px]">
                  Récapitulatif des encaissements
                </p>
                <div className="divide-y divide-zinc-200/70 dark:divide-zinc-700/70 text-[13px]">
                  <div className="flex justify-between py-2 text-zinc-600 dark:text-zinc-400">
                    <span>Espèces encaissées</span>
                    <span className="font-mono font-semibold text-zinc-950 dark:text-zinc-100 tabular-nums">
                      {formatFCFA(cashRegister.cashAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between py-2 text-zinc-600 dark:text-zinc-400">
                    <span>Wave Money</span>
                    <span className="font-mono font-semibold text-zinc-950 dark:text-zinc-100 tabular-nums">
                      {formatFCFA(cashRegister.waveAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between py-2 text-zinc-600 dark:text-zinc-400">
                    <span>MTN MoMo / Orange Money</span>
                    <span className="font-mono font-semibold text-zinc-950 dark:text-zinc-100 tabular-nums">
                      {formatFCFA(cashRegister.momoAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2.5 text-zinc-950 dark:text-zinc-50 font-bold">
                    <span>Total chiffre d’affaires</span>
                    <span className="font-mono text-[15px] tabular-nums">
                      {formatFCFA(cashRegister.totalAmount)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Physical Cash Count */}
              <div className="space-y-2">
                <label className="block text-[12px] font-semibold text-zinc-600 dark:text-zinc-400">
                  Comptage physique espèces (fond inclus : {formatFCFA(cashRegister.floatAmount)})
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    value={countedCash}
                    onChange={(e) => setCountedCash(e.target.value)}
                    className="pos-field pr-16 font-mono text-[16px] font-bold tabular-nums"
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-400 font-mono font-semibold text-xs">
                    FCFA
                  </span>
                </div>
                <div className="flex justify-between text-[12.5px] px-0.5">
                  <span className="text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                    Théorique : {formatFCFA(totalTheoriqueEspeces)}
                  </span>
                  <span
                    className={`font-mono font-semibold tabular-nums inline-flex items-center gap-1 ${
                      variance === 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : variance > 0
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {variance === 0 && <CheckCircle2 className="w-3.5 h-3.5" />}
                    Écart : {formatFCFA(variance)}
                  </span>
                </div>
              </div>

              {/* Optional variance note */}
              <div className="space-y-1.5">
                <label className="block text-[12px] font-semibold text-zinc-600 dark:text-zinc-400">
                  Note de clôture (optionnel)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Justification d’écart, remarque de passation…"
                  className="pos-field text-[13px]"
                />
              </div>

              <p className="text-[12px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                La clôture Z archive définitivement la journée du {formatISODateFr(cashRegister.date)} et remet les compteurs du jour à zéro tout en conservant le fond de caisse.
              </p>
            </>
          )}

          {recentReports.length > 0 && (
            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
              <p className="text-[11.5px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                Dernières clôtures archivées
              </p>
              <div className="space-y-1.5">
                {recentReports.map((rep) => {
                  const closedDate = parseStoredDateTime(rep.closedAt);
                  return (
                    <div
                      key={rep.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-800 px-3 py-2 text-[12px]"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-zinc-800 dark:text-zinc-100 truncate">
                          {formatISODateFr(rep.date)}
                        </p>
                        {closedDate && (
                          <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 truncate">
                            {formatLongDateTime(closedDate)}
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {formatFCFA(rep.totalAmount)}
                        </p>
                        <p
                          className={`text-[10.5px] ${
                            rep.variance === 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : rep.variance > 0
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          Écart {formatFCFA(rep.variance)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pt-1 flex gap-2.5">
            <button
              type="button"
              onClick={() => setClosingZModalOpen(false)}
              className="flex-1 min-h-[46px] border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 font-semibold rounded-xl transition-colors"
            >
              Fermer
            </button>
            {!archivedReport && (
              <button
                type="button"
                onClick={handleValidateZ}
                className="flex-1 min-h-[46px] bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>Valider le rapport Z</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
