import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileDown, Loader2, ReceiptText, XCircle } from 'lucide-react';
import { formatFCFA } from '../../data/demoData';
import { useApp } from '../../context/AppContext';
import { supabase } from '../../lib/supabase';
import { listRemoteOrders } from '../../lib/supabaseOrders';
import {
  approvePickupQuoteRemote,
  listMyOrderTicketDocumentsRemote,
} from '../../lib/supabasePickupIntake';
import { DISCREPANCY_LABELS, type PickupIntakeDetail } from '../../lib/pickupIntake';
import { downloadRemoteOrderTicketPDF } from '../../lib/orderTicketPdf';
import type { Tables } from '../../lib/database.types';

/**
 * Espace client : décision sur un devis corrigé après contrôle physique et
 * accès au ticket officiel (même modèle `ReceiptTicket` / `generateTicketPDF`).
 * Les lignes sont lues par RLS : aucun client ne voit les données d'un autre.
 */
export const PickupQuoteAndReceiptPanel: React.FC = () => {
  const { shopSettings, showToast } = useApp();
  const [quotes, setQuotes] = useState<PickupIntakeDetail[]>([]);
  const [documents, setDocuments] = useState<Tables<'order_ticket_documents'>[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    try {
      const [intakeRows, docs] = await Promise.all([
        supabase
          .from('pickup_intakes')
          .select('*')
          .in('status', ['quote_pending', 'verified', 'converted', 'cancelled'])
          .order('updated_at', { ascending: false })
          .limit(30),
        listMyOrderTicketDocumentsRemote(),
      ]);
      if (intakeRows.error) throw new Error(intakeRows.error.message);
      const intakeIds = (intakeRows.data ?? []).map((row) => row.id);
      let lines: Tables<'pickup_intake_lines'>[] = [];
      if (intakeIds.length > 0) {
        const linesResult = await supabase
          .from('pickup_intake_lines')
          .select('*')
          .in('intake_id', intakeIds)
          .order('line_index', { ascending: true });
        if (linesResult.error) throw new Error(linesResult.error.message);
        lines = linesResult.data ?? [];
      }
      setQuotes(
        (intakeRows.data ?? []).map((row) => ({
          id: row.id,
          taskId: row.task_id,
          collectedBags: row.collected_bags,
          countedBags: row.counted_bags,
          anomalyNote: row.anomaly_note,
          status: row.status as PickupIntakeDetail['status'],
          quoteTotalXof: row.quote_total_xof,
          quoteApprovedAt: row.quote_approved_at,
          orderId: row.order_id,
          receivedAt: row.received_at,
          lines: lines
            .filter((line) => line.intake_id === row.id)
            .map((line) => ({
              id: line.id,
              intake_id: line.intake_id,
              line_index: line.line_index,
              declared_catalog_item_id: line.declared_catalog_item_id,
              catalog_item_id: line.catalog_item_id,
              declared_name: line.declared_name,
              name: line.name,
              declared_service_label: line.declared_service_label,
              service_label: line.service_label,
              declared_quantity: line.declared_quantity,
              received_quantity: Number(line.received_quantity),
              unit_price_xof: line.unit_price_xof,
              subtotal_xof: line.subtotal_xof,
              price_certain: line.price_certain,
              discrepancy_type: (['none', 'quantity_diff', 'item_missing', 'item_added', 'treatment_changed']
                .includes(line.discrepancy_type)
                ? line.discrepancy_type
                : 'none') as PickupIntakeDetail['lines'][number]['discrepancy_type'],
              note: line.note,
            })),
        }))
      );
      setDocuments(docs);
    } catch {
      // Un échec de lecture ne doit jamais masquer les commandes : on réessaie
      // au prochain changement ou rechargement.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDecision = async (intakeId: string, accept: boolean) => {
    setBusyId(intakeId);
    try {
      await approvePickupQuoteRemote(intakeId, accept);
      showToast(
        accept
          ? 'Devis corrigé accepté : le pressing peut émettre votre reçu officiel.'
          : 'Devis corrigé refusé : aucune commande ne sera émise.'
      );
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Décision impossible.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownload = async (orderId: string, label: string) => {
    setBusyId(orderId);
    try {
      const orders = await listRemoteOrders({ limit: 200 });
      const match = orders.find((candidate) => candidate.id === orderId);
      if (!match) throw new Error('Commande introuvable pour générer le reçu.');
      await downloadRemoteOrderTicketPDF(match, shopSettings);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Téléchargement du PDF impossible.');
    } finally {
      setBusyId(null);
    }
  };

  const pendingQuotes = quotes.filter((quote) => quote.status === 'quote_pending');
  if (pendingQuotes.length === 0 && documents.length === 0) return null;

  return (
    <div className="space-y-3">
      {pendingQuotes.map((quote) => (
        <section
          key={quote.id}
          className="rounded-3xl border border-amber-200 bg-amber-50/70 p-5 dark:border-amber-900 dark:bg-amber-950/30"
        >
          <h2 className="flex items-center gap-2 text-[15px] font-black text-amber-950 dark:text-amber-100">
            <AlertTriangle className="h-5 w-5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
            Devis corrigé à valider
          </h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-amber-900 dark:text-amber-200">
            Le contrôle des vêtements à la réception a relevé un écart avec votre déclaration. Votre
            accord est nécessaire avant l’émission de la commande et du reçu officiel.
          </p>
          <p className="mt-2 text-[15px] font-black tabular-nums text-amber-950 dark:text-amber-50">
            Montant corrigé : {quote.quoteTotalXof !== null ? formatFCFA(quote.quoteTotalXof) : '—'}
          </p>
          <ul className="mt-2.5 space-y-1 text-[12.5px] text-amber-900 dark:text-amber-100">
            {quote.lines.map((line) => (
              <li key={line.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {line.name} · {line.service_label} · reçu : {line.received_quantity}
                  {line.declared_quantity !== null ? ` (déclaré : ${line.declared_quantity})` : ''}
                </span>
                {line.discrepancy_type !== 'none' && (
                  <span className="rounded-md bg-amber-200 px-1.5 py-0.5 text-[11px] font-bold text-amber-950 dark:bg-amber-900 dark:text-amber-50">
                    {DISCREPANCY_LABELS[line.discrepancy_type]}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleDecision(quote.id, true)}
              disabled={busyId === quote.id}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-[13px] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
            >
              {busyId === quote.id ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              )}
              Accepter le devis corrigé
            </button>
            <button
              type="button"
              onClick={() => void handleDecision(quote.id, false)}
              disabled={busyId === quote.id}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-red-300 bg-white px-4 text-[13px] font-bold text-red-700 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:bg-zinc-900 dark:text-red-300"
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              Refuser
            </button>
          </div>
        </section>
      ))}

      {documents.length > 0 && (
        <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="flex items-center gap-2 text-[15px] font-black">
            <ReceiptText className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
            Vos reçus officiels
          </h2>
          <ul className="mt-3 space-y-2">
            {documents.map((doc) => (
              <li
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 dark:border-zinc-700 dark:bg-zinc-800"
              >
                <div>
                  <p className="text-[13px] font-bold text-zinc-950 dark:text-zinc-50">
                    {doc.ticket_label} · {formatFCFA(doc.total_xof)}
                  </p>
                  <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400">
                    Émis le {new Date(doc.issued_at).toLocaleDateString('fr-FR')} · {doc.lines_count} ligne(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDownload(doc.order_id, doc.ticket_label)}
                  disabled={busyId === doc.order_id}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-[12.5px] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busyId === doc.order_id ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <FileDown className="h-4 w-4" aria-hidden="true" />
                  )}
                  Télécharger le PDF
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
