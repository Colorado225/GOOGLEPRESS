import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  Loader2,
  Plus,
  ShoppingBag,
} from 'lucide-react';
import type { Tables } from '../../lib/database.types';
import { ModalShell } from '../common/ModalShell';
import { formatFCFA } from '../../data/demoData';
import { useApp } from '../../context/AppContext';
import type { LogisticsTask } from '../../types';
import type { RemoteCatalogItem } from '../../lib/supabaseCatalog';
import { readPickupDeclaredItems } from '../../lib/supabaseCustomerServices';
import { recordPickupIntakeRemote } from '../../lib/supabaseLogisticsActions';
import {
  createOrderFromPickupIntakeRemote,
  fetchPickupIntakeDetailRemote,
  recordPickupIntakeLinesRemote,
} from '../../lib/supabasePickupIntake';
import {
  addIntakeComparisonRow,
  buildIntakeComparisonRows,
  compileIntakeLineInputs,
  countIntakeDiscrepancies,
  DISCREPANCY_LABELS,
  INTAKE_STATUS_LABELS,
  pickupEstimateHasToWeigh,
  pickupEstimateKnownTotal,
  type IntakeComparisonRow,
  type PickupIntakeDetail,
} from '../../lib/pickupIntake';
import { downloadRemoteOrderTicketPDF } from '../../lib/orderTicketPdf';

interface PickupIntakeModalProps {
  task: LogisticsTask;
  request: Tables<'pickup_requests'> | null;
  catalog: RemoteCatalogItem[];
  initialIntake: PickupIntakeDetail | null;
  onClose: () => void;
  onDone: () => void;
}

const buttonBase =
  'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600/30';
const primaryButton = `${buttonBase} bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50`;
const successButton = `${buttonBase} bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50`;
const secondaryButton = `${buttonBase} border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50`;

/**
 * Réception physique article par article : la colonne de gauche figée est la
 * déclaration du client, la colonne de droite le contrôle réel du comptoir.
 * Les montants sont toujours recalculés par le serveur depuis le catalogue.
 */
export const PickupIntakeModal: React.FC<PickupIntakeModalProps> = ({
  task,
  request,
  catalog,
  initialIntake,
  onClose,
  onDone,
}) => {
  const { shopSettings, showToast } = useApp();
  const [intake, setIntake] = useState<PickupIntakeDetail | null>(initialIntake);
  const [bags, setBags] = useState(String(initialIntake?.countedBags ?? task.collectedBags ?? ''));
  const [anomalyNote, setAnomalyNote] = useState(initialIntake?.anomalyNote ?? '');
  const [rows, setRows] = useState<IntakeComparisonRow[]>(() => {
    const declared = readPickupDeclaredItems(request ?? {});
    if (declared.length > 0) return buildIntakeComparisonRows(declared);
    return (initialIntake?.lines ?? []).map((line) => ({
      key: `existing-${line.line_index}`,
      declaredCatalogItemId: line.declared_catalog_item_id,
      catalogItemId: line.catalog_item_id,
      declaredName: line.declared_name ?? 'Non déclaré',
      declaredServiceLabel: line.declared_service_label ?? '—',
      declaredQuantity: line.declared_quantity,
      receivedQuantity: String(line.received_quantity),
      note: line.note ?? '',
      isAdded: line.declared_catalog_item_id === null,
    }));
  });
  const [addedId, setAddedId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedOrder, setIssuedOrder] = useState<Tables<'orders'> | null>(null);

  const catalogById = useMemo(
    () => new Map(catalog.map((item) => [item.id, item])),
    [catalog]
  );
  const estimateTotal = pickupEstimateKnownTotal(request?.declared_estimate);
  const estimateToWeigh = pickupEstimateHasToWeigh(request?.declared_estimate);
  const collectedBags = task.collectedBags ?? null;
  const bagsMismatch = bags.trim() !== '' && collectedBags !== null && Number(bags) !== collectedBags;
  const canEditLines =
    intake !== null &&
    (intake.status === 'received' || intake.status === 'verifying' || intake.status === 'quote_pending') &&
    intake.orderId === null &&
    intake.quoteApprovedAt === null;

  useEffect(() => {
    if (!task.id) return;
    let cancelled = false;
    // Relecture au cas où une réception a été enregistrée entre l'ouverture
    // de la fiche et le chargement : on ne propose jamais un double comptage.
    fetchPickupIntakeDetailRemote(task.id)
      .then((detail) => {
        if (!cancelled && detail && !intake) setIntake(detail);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id]);

  const handleRecordBags = async () => {
    const counted = Number(bags);
    if (bags.trim() === '' || !Number.isInteger(counted) || counted < 0 || counted > 999) {
      setError('Indiquez un nombre de sacs comptés valide (0 à 999).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await recordPickupIntakeRemote(task.id, counted, anomalyNote);
      const detail = await fetchPickupIntakeDetailRemote(task.id);
      setIntake(detail);
      showToast(`Réception enregistrée : ${counted} sac(s). Contrôlez maintenant les vêtements.`);
    } catch (recordError) {
      setError(recordError instanceof Error ? recordError.message : 'Réception impossible.');
    } finally {
      setBusy(false);
    }
  };

  const updateRow = (key: string, patch: Partial<IntakeComparisonRow>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const handleAddArticle = () => {
    const item = catalogById.get(addedId);
    if (!item) return;
    setRows((current) => addIntakeComparisonRow(current, item));
    setAddedId('');
  };

  const handleSubmitLines = async () => {
    if (!intake) return;
    const compiled = compileIntakeLineInputs(rows);
    if (compiled.error) {
      setError(compiled.error);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const detail = await recordPickupIntakeLinesRemote(intake.id, compiled.lines);
      setIntake(detail);
      if (detail?.status === 'quote_pending') {
        showToast('Écart enregistré : le client doit accepter le devis corrigé.');
      } else {
        showToast('Articles vérifiés : la commande officielle peut être émise.');
      }
      onDone();
    } catch (lineError) {
      // Les données saisies restent affichées pour une reprise sans ressaisie.
      setError(lineError instanceof Error ? lineError.message : 'Contrôle impossible.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateOrder = async () => {
    if (!intake) return;
    setBusy(true);
    setError(null);
    try {
      const order = await createOrderFromPickupIntakeRemote(intake.id);
      setIssuedOrder(order);
      setIntake((current) =>
        current ? { ...current, status: 'converted', orderId: order.id } : current
      );
      showToast(`Commande officielle ${order.ticket_label} créée, reçu disponible dans l’espace client.`);
      onDone();
    } catch (orderError) {
      setError(orderError instanceof Error ? orderError.message : 'Création de la commande impossible.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadTicket = async () => {
    if (!issuedOrder) return;
    setBusy(true);
    try {
      await downloadRemoteOrderTicketPDF(issuedOrder, shopSettings);
    } catch (pdfError) {
      showToast(pdfError instanceof Error ? pdfError.message : 'PDF indisponible.');
    } finally {
      setBusy(false);
    }
  };

  const availableAdditions = catalog.filter(
    (item) => !rows.some((row) => row.catalogItemId === item.id)
  );
  const discrepancyCount = intake ? countIntakeDiscrepancies(intake.lines) : 0;

  return (
    <ModalShell
      title="Réception au pressing — contrôle des vêtements"
      subtitle={`${task.customerName} · mission ${task.scheduledDate} (${task.timeSlot})`}
      icon={<ClipboardCheck className="h-5 w-5" aria-hidden="true" />}
      onClose={onClose}
      maxWidthClass="max-w-3xl"
      isDirty={busy}
    >
      <div className="space-y-4 p-5 text-[13px]">
        {/* Estimation serveur figée : jamais un montant calculé dans le navigateur */}
        {request && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 dark:border-blue-900 dark:bg-blue-950/40">
            <p className="font-bold text-blue-900 dark:text-blue-100">
              Estimation serveur de la déclaration :{' '}
              {estimateTotal !== null ? formatFCFA(estimateTotal) : '—'}
              {estimateToWeigh && (
                <span className="ml-1.5 font-semibold text-amber-800 dark:text-amber-200">
                  · à peser au pressing
                </span>
              )}
            </p>
            <p className="mt-0.5 text-[11.5px] text-blue-800/80 dark:text-blue-200/80">
              Montant estimatif figé à l’envoi, calculé depuis le catalogue de l’agence. Le montant
              définitif est recalculé sur les articles réellement réceptionnés.
            </p>
          </div>
        )}

        {/* Étape 1 : comptage des sacs, distinct de la collecte du coursier */}
        {!intake && (
          <div className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-700 dark:bg-zinc-800/50">
            <p className="font-bold text-zinc-900 dark:text-zinc-100">
              1. Comptage des sacs remis par le livreur
            </p>
            <label className="block text-[12px] font-semibold text-zinc-700 dark:text-zinc-300">
              Sacs comptés au pressing
              {collectedBags !== null ? ` (collectés : ${collectedBags})` : ''}
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={999}
                value={bags}
                onChange={(event) => setBags(event.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-[12.5px] text-zinc-900 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </label>
            {bagsMismatch && (
              <label className="block text-[12px] font-semibold text-zinc-700 dark:text-zinc-300">
                Anomalie de comptage (obligatoire en cas d’écart)
                <input
                  type="text"
                  maxLength={1000}
                  value={anomalyNote}
                  onChange={(event) => setAnomalyNote(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-[12.5px] text-zinc-900 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </label>
            )}
            <button type="button" onClick={handleRecordBags} disabled={busy} className={primaryButton}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ShoppingBag className="h-4 w-4" aria-hidden="true" />}
              Enregistrer le comptage et contrôler les articles
            </button>
          </div>
        )}

        {/* Étape 2 : comparaison déclaration / contrôle */}
        {intake && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 dark:border-emerald-900 dark:bg-emerald-950/30">
              <p className="font-bold text-emerald-900 dark:text-emerald-100">
                {intake.countedBags} sac(s) comptés · {INTAKE_STATUS_LABELS[intake.status]}
              </p>
              {intake.anomalyNote && (
                <p className="text-[11.5px] text-emerald-800 dark:text-emerald-200">
                  Anomalie : {intake.anomalyNote}
                </p>
              )}
            </div>

            <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-700">
              <table className="w-full min-w-[620px] text-left text-[12px]">
                <thead className="bg-zinc-50 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                  <tr>
                    <th className="px-3 py-2 font-bold">Déclaration du client</th>
                    <th className="px-3 py-2 font-bold" colSpan={3}>
                      Contrôle du pressing
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {rows.map((row) => {
                    const saved = intake.lines.find(
                      (line) =>
                        line.catalog_item_id === row.catalogItemId &&
                        line.declared_catalog_item_id === row.declaredCatalogItemId
                    );
                    return (
                      <tr key={row.key} className="align-top">
                        <td className="px-3 py-2.5">
                          <p className="font-bold text-zinc-900 dark:text-zinc-100">
                            {row.declaredName}
                            <span className="font-normal text-zinc-500 dark:text-zinc-400">
                              {' '}
                              · {row.declaredServiceLabel}
                            </span>
                          </p>
                          <p className="mt-0.5 text-zinc-500 dark:text-zinc-400">
                            {row.declaredQuantity !== null
                              ? `Déclaré : × ${row.declaredQuantity}`
                              : 'Article ajouté au comptoir'}
                          </p>
                          {saved && saved.discrepancy_type !== 'none' && (
                            <p className="mt-1 inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              {DISCREPANCY_LABELS[saved.discrepancy_type]}
                            </p>
                          )}
                        </td>
                        <td className="px-2 py-2.5">
                          <label className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                            Quantité reçue
                            <input
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min={0}
                              max={999}
                              disabled={!canEditLines}
                              value={row.receivedQuantity}
                              onChange={(event) =>
                                updateRow(row.key, { receivedQuantity: event.target.value })
                              }
                              className="mt-1 w-20 rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-[12.5px] font-bold text-zinc-900 disabled:opacity-60 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                            />
                          </label>
                        </td>
                        <td className="px-2 py-2.5">
                          <label className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                            Traitement réel
                            <select
                              disabled={!canEditLines}
                              value={row.catalogItemId}
                              onChange={(event) =>
                                updateRow(row.key, { catalogItemId: event.target.value })
                              }
                              className="mt-1 w-full min-w-[150px] rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-[12px] text-zinc-900 disabled:opacity-60 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                            >
                              {catalog.map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.name} · {item.description ?? 'Prestation'}
                                </option>
                              ))}
                            </select>
                          </label>
                        </td>
                        <td className="px-2 py-2.5">
                          <label className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                            Note d’écart
                            <input
                              type="text"
                              maxLength={500}
                              disabled={!canEditLines}
                              value={row.note}
                              onChange={(event) => updateRow(row.key, { note: event.target.value })}
                              placeholder="Facultatif"
                              className="mt-1 w-full min-w-[130px] rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-[12px] text-zinc-900 disabled:opacity-60 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                            />
                          </label>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {canEditLines && (
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-[200px] flex-1 text-[11.5px] font-semibold text-zinc-600 dark:text-zinc-300">
                  Ajouter un article réellement remis
                  <select
                    value={addedId}
                    onChange={(event) => setAddedId(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-[12.5px] text-zinc-900 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    <option value="">Choisir une prestation…</option>
                    {availableAdditions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {item.description ?? 'Prestation'}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={handleAddArticle}
                  disabled={!addedId}
                  className={secondaryButton}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Ajouter
                </button>
              </div>
            )}

            {discrepancyCount > 0 && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
                {discrepancyCount} écart(s) enregistré(s). Le client doit valider le devis corrigé
                avant l’émission de la commande et du ticket officiel.
              </p>
            )}

            {intake.status === 'quote_pending' && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-[12px] text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
                <p className="font-bold">
                  Devis corrigé : {intake.quoteTotalXof !== null ? formatFCFA(intake.quoteTotalXof) : '—'}
                </p>
                <p className="mt-0.5">
                  En attente de la décision du client dans son espace. Aucune commande ne sera créée
                  avant son acceptation.
                </p>
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
              >
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
              {canEditLines && (
                <button
                  type="button"
                  onClick={handleSubmitLines}
                  disabled={busy}
                  className={primaryButton}
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                  )}
                  Valider le contrôle article par article
                </button>
              )}
              {intake.status === 'verified' && !issuedOrder && (
                <button
                  type="button"
                  onClick={handleCreateOrder}
                  disabled={busy}
                  className={successButton}
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  )}
                  Créer la commande & le ticket officiel
                </button>
              )}
              {(intake.status === 'converted' || issuedOrder) && (
                <>
                  <span className="text-[12.5px] font-bold text-emerald-700 dark:text-emerald-300">
                    Commande {issuedOrder?.ticket_label ?? 'émise'} · reçu disponible dans l’espace client
                  </span>
                  {issuedOrder && (
                    <button
                      type="button"
                      onClick={handleDownloadTicket}
                      disabled={busy}
                      className={secondaryButton}
                    >
                      <FileDown className="h-4 w-4" aria-hidden="true" />
                      Télécharger le PDF
                    </button>
                  )}
                </>
              )}
              {intake.status === 'cancelled' && (
                <span className="text-[12.5px] font-bold text-red-700 dark:text-red-300">
                  Devis corrigé refusé par le client : aucune commande émise.
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};
