import React, { useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { KpiCard } from '../common/ModuleCommon';
import { Frame, FramePanel, Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../common/DataTable';
import { formatFCFA } from '../../data/demoData';
import { DateRange, isISOInRange } from '../../lib/periods';
import { parseStoredDateTime, toISODate } from '../../lib/dates';
import { ORDER_STATUS_LABELS, orderReceivedISO } from '../../lib/reports';
import { downloadCsv } from '../../lib/csv';
import { buildDailySeries, HorizontalBars, ReportCard, VerticalBars } from './reportWidgets';
import { Download, Info } from 'lucide-react';

const ORDER_PAYMENT_LABELS: Record<string, string> = {
  especes: 'Espèces',
  wave: 'Wave',
  momo: 'MTN MoMo',
  om: 'Orange Money',
};

const getPaymentISO = (value: string): string | null => {
  const parsed = parseStoredDateTime(value);
  return parsed ? toISODate(parsed) : null;
};

/**
 * Rapport financier — mesures strictement distinguées :
 * - Ventes enregistrées : total des commandes, rattaché à leur date de réception.
 * - Encaissements datés : calculés à partir du journal `payments[]` de chaque
 *   commande (acompte, solde comptoir, livraison). Les commandes historiques
 *   sans journal `payments[]` sont signalées à part sans inventer de date.
 * - « Ventes − dépenses enregistrées » : indicateur simplifié, PAS un résultat comptable.
 */
export const FinancialReport: React.FC<{ range: DateRange }> = ({ range }) => {
  const { orders, expenses, expenseCategories, cashRegister, setPreviewTicket, showToast } = useApp();

  const periodOrders = useMemo(
    () =>
      orders.filter((o) => {
        const iso = orderReceivedISO(o);
        return iso !== null && iso >= range.startISO && iso <= range.endISO;
      }),
    [orders, range.startISO, range.endISO]
  );

  const periodExpenses = useMemo(
    () => expenses.filter((e) => e.status === 'recorded' && isISOInRange(e.date, range)),
    [expenses, range.startISO, range.endISO] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const salesTotal = periodOrders.reduce((s, o) => s + o.total, 0);
  const dueOrders = useMemo(
    () => periodOrders.filter((o) => o.remainingBalance > 0),
    [periodOrders]
  );
  const dueTotal = dueOrders.reduce((s, o) => s + o.remainingBalance, 0);
  const expensesTotal = periodExpenses.reduce((s, e) => s + e.amountXof, 0);
  const simplifiedBalance = salesTotal - expensesTotal;

  // Encaissements réellement datés sur la période (toutes commandes confondues).
  const { collectedInPeriod, collectionsByMethod, legacyMarkedPaidCount, legacyMarkedPaidTotal } =
    useMemo(() => {
      let total = 0;
      const byMethod = new Map<string, number>();
      let legacyCount = 0;
      let legacyTotal = 0;

      for (const order of orders) {
        if (Array.isArray(order.payments)) {
          for (const payment of order.payments) {
            if (!Number.isFinite(payment.amount) || payment.amount <= 0) continue;
            const iso = getPaymentISO(payment.recordedAt);
            if (!iso || iso < range.startISO || iso > range.endISO) continue;
            total += payment.amount;
            byMethod.set(payment.method, (byMethod.get(payment.method) ?? 0) + payment.amount);
          }
        } else if (order.depositPaid > 0) {
          const iso = orderReceivedISO(order);
          if (iso !== null && iso >= range.startISO && iso <= range.endISO) {
            legacyCount += 1;
            legacyTotal += order.depositPaid;
          }
        }
      }

      return {
        collectedInPeriod: total,
        collectionsByMethod: byMethod,
        legacyMarkedPaidCount: legacyCount,
        legacyMarkedPaidTotal: legacyTotal,
      };
    }, [orders, range.startISO, range.endISO]);

  const salesByDay = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of periodOrders) {
      const iso = orderReceivedISO(o);
      if (iso) map.set(iso, (map.get(iso) ?? 0) + o.total);
    }
    return map;
  }, [periodOrders]);
  const salesSeries = buildDailySeries(range, salesByDay);

  const expensesByCategory = useMemo(() => {
    const totals = new Map<string, number>();
    for (const e of periodExpenses) totals.set(e.categoryId, (totals.get(e.categoryId) ?? 0) + e.amountXof);
    return Array.from(totals.entries())
      .map(([id, total]) => ({
        label: expenseCategories.find((c) => c.id === id)?.label ?? 'Catégorie introuvable',
        value: total,
        display: formatFCFA(total),
      }))
      .sort((a, b) => b.value - a.value);
  }, [periodExpenses, expenseCategories]);

  const paymentMethodBars = useMemo(() => {
    if (collectionsByMethod.size > 0) {
      return Array.from(collectionsByMethod.entries())
        .map(([method, total]) => ({
          label: ORDER_PAYMENT_LABELS[method] ?? method,
          value: total,
          display: formatFCFA(total),
        }))
        .sort((a, b) => b.value - a.value);
    }
    return [];
  }, [collectionsByMethod]);

  const exportCsv = () => {
    downloadCsv(
      `pressingpro-rapport-financier-${range.startISO}-${range.endISO}.csv`,
      ['Ticket', 'Date de commande (stockée)', 'Client', 'Statut', 'Mode de paiement déclaré', 'Vente totale FCFA', 'Marqué payé FCFA', 'Solde dû FCFA'],
      periodOrders.map((o) => [
        o.ticketNumber,
        o.receivedAt,
        o.customerName,
        ORDER_STATUS_LABELS[o.status],
        ORDER_PAYMENT_LABELS[o.paymentMethod] ?? o.paymentMethod,
        o.total,
        o.depositPaid,
        o.remainingBalance,
      ])
    );
    showToast(`✓ Rapport financier exporté (${periodOrders.length} commande(s)) — données locales`);
  };

  return (
    <div className="space-y-3">
      <p className="flex items-start gap-2 text-[11.5px] text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          <strong>Définitions :</strong> les ventes sont rattachées à la <strong>date de commande</strong> ;
          les encaissements datés proviennent du <strong>journal de paiements</strong> horodaté (acompte, solde comptoir et livraison).
          « Ventes − dépenses enregistrées » est un indicateur simplifié, <strong>pas un bénéfice comptable</strong>.
        </span>
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Ventes enregistrées" value={formatFCFA(salesTotal)} hint={`${periodOrders.length} commande(s) de la période`} tone="success" />
        <KpiCard label="Encaissements datés" value={formatFCFA(collectedInPeriod)} hint={legacyMarkedPaidCount > 0 ? `+ ${formatFCFA(legacyMarkedPaidTotal)} historiques non datés` : 'journal de paiements de la période'} />
        <KpiCard label="Soldes dus (période)" value={formatFCFA(dueTotal)} hint={`${dueOrders.length} commande(s) non soldée(s)`} tone={dueTotal > 0 ? 'warning' : 'default'} />
        <KpiCard
          label="Ventes − dépenses enregistrées"
          value={formatFCFA(simplifiedBalance)}
          hint={`dépenses : ${formatFCFA(expensesTotal)} (hors annulées)`}
          tone={simplifiedBalance < 0 ? 'danger' : 'default'}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <ReportCard title="Évolution des ventes" subtitle="Total des commandes par jour de réception" className="lg:col-span-2">
          <VerticalBars
            data={salesSeries}
            ariaLabel="Évolution quotidienne des ventes"
            formatFullValue={(v) => formatFCFA(v)}
            emptyMessage="Aucune vente enregistrée sur cette période."
          />
        </ReportCard>

        <ReportCard title="Caisse du jour et journal" subtitle="Encaissements suivis en temps réel">
          <div className="space-y-2 text-[12.5px]">
            <p className="text-zinc-600 dark:text-zinc-400">
              Caisse ouverte du <strong>{cashRegister.date}</strong> :{' '}
              <strong className="font-mono tabular-nums">{formatFCFA(cashRegister.totalAmount)}</strong>
            </p>
            <ul className="space-y-1 font-mono tabular-nums">
              <li className="flex justify-between"><span className="font-sans text-zinc-500 dark:text-zinc-400">Espèces</span><span className="font-semibold">{formatFCFA(cashRegister.cashAmount)}</span></li>
              <li className="flex justify-between"><span className="font-sans text-zinc-500 dark:text-zinc-400">Wave</span><span className="font-semibold">{formatFCFA(cashRegister.waveAmount)}</span></li>
              <li className="flex justify-between"><span className="font-sans text-zinc-500 dark:text-zinc-400">MTN / Orange</span><span className="font-semibold">{formatFCFA(cashRegister.momoAmount)}</span></li>
            </ul>
            <p className="border-t border-zinc-100 dark:border-zinc-800 pt-2 text-zinc-600 dark:text-zinc-400">
              Encaissé sur la période (journal daté) :{' '}
              <strong className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">{formatFCFA(collectedInPeriod)}</strong>
            </p>
            {legacyMarkedPaidCount > 0 && (
              <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
                {legacyMarkedPaidCount} ancienne(s) commande(s) sans journal ({formatFCFA(legacyMarkedPaidTotal)}) exclue(s) de la série datée.
              </p>
            )}
          </div>
        </ReportCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <ReportCard title="Dépenses par catégorie" subtitle="Enregistrées, hors annulées">
          <HorizontalBars data={expensesByCategory} emptyMessage="Aucune dépense enregistrée sur la période." />
        </ReportCard>
        <ReportCard title="Encaissements par moyen de paiement" subtitle="Selon le journal des paiements datés de la période">
          <HorizontalBars data={paymentMethodBars} emptyMessage="Aucun paiement daté enregistré sur la période." />
        </ReportCard>
      </div>

      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-700/90 rounded-xl shadow-2xs overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3.5 pb-2">
          <h3 className="font-bold text-[14px] text-zinc-900 dark:text-zinc-100">Soldes dus des commandes de la période ({dueOrders.length})</h3>
          <button
            type="button"
            onClick={exportCsv}
            disabled={periodOrders.length === 0}
            className="ml-auto inline-flex items-center gap-1.5 border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-zinc-800 dark:text-zinc-200 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition-colors print:hidden focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV (commandes)
          </button>
        </div>
        {dueOrders.length === 0 ? (
          <p className="px-4 pb-4 text-[12.5px] text-zinc-500 dark:text-zinc-400">Aucun solde dû : toutes les commandes de la période sont soldées.</p>
        ) : (
          <Frame className="m-3 mt-1">
            <FramePanel className="p-0">
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">Ticket</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Téléphone</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Marqué payé</TableHead>
                  <TableHead className="text-right">Solde dû</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {dueOrders.map((o) => (
                  <TableRow key={o.id} onClick={() => setPreviewTicket(o)} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/70 cursor-pointer transition-colors">
                    <TableCell className="px-4 font-bold text-zinc-900 dark:text-zinc-100">{o.ticketNumber}</TableCell>
                    <TableCell className="text-zinc-700 dark:text-zinc-300">{o.customerName}</TableCell>
                    <TableCell className="tabular-nums text-zinc-600 dark:text-zinc-400">{o.customerPhone}</TableCell>
                    <TableCell className="text-zinc-600 dark:text-zinc-400">{ORDER_STATUS_LABELS[o.status]}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatFCFA(o.total)}</TableCell>
                    <TableCell className="text-right tabular-nums text-zinc-600 dark:text-zinc-400">{formatFCFA(o.depositPaid)}</TableCell>
                    <TableCell className="text-right font-bold tabular-nums text-amber-700 dark:text-amber-300">{formatFCFA(o.remainingBalance)}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="border-t border-zinc-200 dark:border-zinc-700 font-bold">
                  <TableCell className="px-4" colSpan={6}>Total des soldes dus</TableCell>
                  <TableCell className="text-right tabular-nums">{formatFCFA(dueTotal)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
            </FramePanel>
          </Frame>
        )}
      </div>
    </div>
  );
};
