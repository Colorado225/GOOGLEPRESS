import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CalendarDays, CheckCircle2, Loader2, MapPin, Navigation, RefreshCw, Truck, XCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  listShopPickupRequests,
  pickupRequestGeoPoint,
  readPickupDeclaredItems,
  acceptShopPickupRequest,
  reviewShopPickupRequest,
  type PickupRequestReviewStatus,
  type RemotePickupRequest,
} from '../../lib/supabaseCustomerServices';
import { openConversation, sendMessage } from '../../lib/supabaseMessaging';
import {
  buildPickupReceiptText,
  parseReceiptAmount,
} from '../../lib/pickupReceipt';
import { buildDeliveryItinerary } from '../../lib/deliveryRoute';
import { formatCoordinates } from '../../lib/geo';
import { supabase } from '../../lib/supabase';
import { listMyServiceCatalog, type RemoteCatalogItem } from '../../lib/supabaseCatalog';
import { computePickupRequestTotal } from '../../lib/pickupRequestTotals';

const STATUS_LABELS: Record<RemotePickupRequest['status'], string> = {
  pending: 'À traiter',
  confirmed: 'Confirmée',
  converted: 'Convertie',
  cancelled: 'Annulée',
  rejected: 'Refusée',
};

const digitsOnly = (value: string | null | undefined): string =>
  (value ?? '').replace(/\D/g, '');

/**
 * Demandes de ramassage déposées depuis l'espace client (`customer_portal`).
 * Le client déclare ses vêtements par photo, sans prix. Le pressing vérifie,
 * confirme (la tournée du coursier est programmée à la date demandée, sans
 * coursier inventé) puis envoie le reçu texte dans la messagerie interne.
 */
export const OnlinePickupRequestsPanel: React.FC = () => {
  const { workspace, showToast, customers, createPickupTask } = useApp();
  const shopId = workspace.shopId;
  const [requests, setRequests] = useState<RemotePickupRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [staffNotes, setStaffNotes] = useState<Record<string, string>>({});
  const [receiptAmounts, setReceiptAmounts] = useState<Record<string, string>>({});
  const [receiptBusyId, setReceiptBusyId] = useState<string | null>(null);
  const [receiptSent, setReceiptSent] = useState<Record<string, true>>({});
  const [catalog, setCatalog] = useState<RemoteCatalogItem[]>([]);

  const load = useCallback(async () => {
    if (!supabase || !shopId) return;
    setLoading(true);
    setError(null);
    try {
      const [list, items] = await Promise.all([
        listShopPickupRequests(shopId),
        // Tarifs du pressing : sert à calculer le montant sans prix côté client.
        listMyServiceCatalog(shopId).catch(() => [] as RemoteCatalogItem[]),
      ]);
      setRequests(list);
      setCatalog(items);
    } catch (loadError: unknown) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Impossible de charger les demandes de ramassage en ligne.'
      );
    } finally {
      setLoading(false);
    }
  }, [shopId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const client = supabase;
    if (!client || !shopId) return;
    const channel = client
      .channel(`pickup-requests-${shopId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'pickup_requests',
          filter: `shop_id=eq.${shopId}`,
        },
        () => {
          void load();
        }
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [load, shopId]);

  const handleReview = async (
    request: RemotePickupRequest,
    status: PickupRequestReviewStatus
  ): Promise<boolean> => {
    if (busyId) return false;
    setBusyId(request.id);
    setError(null);
    try {
      await reviewShopPickupRequest({
        requestId: request.id,
        status,
        staffNotes: staffNotes[request.id] ?? null,
      });
      showToast(
        status === 'needs_info'
          ? 'Demande d’information transmise au client.'
          : 'Décision enregistrée et transmise au client.'
      );
      await load();
      return true;
    } catch (reviewError: unknown) {
      setError(
        reviewError instanceof Error
          ? reviewError.message
          : 'La décision n’a pas pu être enregistrée.'
      );
      return false;
    } finally {
      setBusyId(null);
    }
  };

  /**
   * Confirmation : la mission est créée côté serveur dans la même opération
   * (accept_pickup_request). Le miroir local reprend l'identifiant serveur ;
   * si le miroir échoue, la mission serveur existe et on le signale.
   */
  const handleAccept = async (request: RemotePickupRequest): Promise<boolean> => {
    if (busyId) return false;
    setBusyId(request.id);
    setError(null);
    try {
      const accepted = await acceptShopPickupRequest({
        requestId: request.id,
        staffNotes: staffNotes[request.id] ?? null,
      });
      const taskId = accepted.converted_task_id;
      if (!taskId) throw new Error('La mission de ramassage n’a pas été créée.');

      const remoteCustomer = request.customer_id
        ? customers.find((candidate) => candidate.remoteCustomerId === request.customer_id)
        : undefined;
      const phoneCustomer =
        !remoteCustomer &&
        (digitsOnly(request.contact_phone_e164) || digitsOnly(request.contact_phone_display))
          ? customers.find(
              (candidate) =>
                digitsOnly(candidate.phone) === digitsOnly(request.contact_phone_e164) ||
                digitsOnly(candidate.phone) === digitsOnly(request.contact_phone_display)
            )
          : undefined;
      const localCustomer = remoteCustomer ?? phoneCustomer;
      const mirror = {
        id: taskId,
        address: request.address,
        addressDetails: request.address_details ?? undefined,
        scheduledDate: request.requested_date,
        timeSlot: request.requested_time_slot,
        estimatedBags: request.estimated_bags ?? undefined,
        instructions: request.instructions ?? undefined,
        destination: pickupRequestGeoPoint(request),
      };
      const created = localCustomer
        ? createPickupTask({ ...mirror, customerMode: 'existing', customerId: localCustomer.id })
        : createPickupTask({
            ...mirror,
            customerMode: 'new',
            newCustomerName: request.contact_name,
            newCustomerPhone: request.contact_phone_display,
          });
      if (!created.ok) {
        showToast(
          `Mission créée sur le serveur, mais non reprise localement : ${created.error ?? 'erreur inconnue'}`
        );
      } else {
        showToast('Demande confirmée : le client est prévenu dans son espace.');
      }
      await load();
      return true;
    } catch (acceptError: unknown) {
      setError(
        acceptError instanceof Error
          ? acceptError.message
          : 'La demande n’a pas pu être confirmée.'
      );
      return false;
    } finally {
      setBusyId(null);
    }
  };

  /**
   * Reçu texte du pressing dans la messagerie interne (conversation générale
   * de la boutique avec le client). Le montant est facultatif et saisi après
   * contrôle des vêtements ; sans lui, le reçu liste seulement les pièces.
   */
  const handleSendReceipt = async (
    request: RemotePickupRequest,
    lines: ReturnType<typeof readPickupDeclaredItems>,
    amountOverride?: number | null
  ): Promise<boolean> => {
    if (receiptBusyId || !request.customer_id) return false;
    setReceiptBusyId(request.id);
    setError(null);
    try {
      let totalXof: number | null;
      if (amountOverride !== undefined) {
        totalXof = amountOverride;
      } else {
        const rawAmount = (receiptAmounts[request.id] ?? '').trim();
        totalXof = rawAmount ? parseReceiptAmount(rawAmount) : null;
        if (rawAmount && totalXof === null) {
          throw new Error('Montant du reçu invalide : saisissez un nombre de FCFA.');
        }
      }
      const body = buildPickupReceiptText({
        requestedDate: request.requested_date,
        lines: lines.map((line) => ({
          name: line.name,
          serviceLabel: line.service_label,
          quantity: line.quantity,
        })),
        totalXof,
        note: staffNotes[request.id] ?? null,
      });
      const conversation = await openConversation(
        {
          organizationId: request.organization_id,
          shopId: request.shop_id,
          customerId: request.customer_id,
        },
        { type: 'general' }
      );
      await sendMessage({
        conversation,
        side: 'staff',
        body,
        idempotencyKey: `receipt-${request.id}`,
      });
      setReceiptSent((current) => ({ ...current, [request.id]: true }));
      showToast('Reçu envoyé dans la messagerie du client.');
      return true;
    } catch (receiptError: unknown) {
      setError(
        receiptError instanceof Error
          ? receiptError.message
          : 'Le reçu n’a pas pu être envoyé.'
      );
      return false;
    } finally {
      setReceiptBusyId(null);
    }
  };

  /**
   * Traitement complet d'une demande : confirmation (tournée programmée), puis
   * reçu dans la messagerie avec le montant calculé automatiquement. Si la
   * confirmation échoue, rien n'est envoyé au client.
   */
  const handleProcess = async (
    request: RemotePickupRequest,
    lines: ReturnType<typeof readPickupDeclaredItems>,
    totalXof: number | null
  ) => {
    if (busyId || receiptBusyId) return;
    const confirmed = await handleAccept(request);
    if (!confirmed) return;
    if (!request.customer_id) {
      setError('Demande confirmée. Reçu non envoyé : fiche client non rattachée.');
      return;
    }
    await handleSendReceipt(request, lines, totalXof);
  };

  if (!shopId || requests.length === 0) return null;

  const pending = requests.filter((request) => request.status === 'pending');

  return (
    <section className="rounded-2xl border border-blue-200 bg-white p-4 shadow-2xs dark:border-blue-800 dark:bg-zinc-900">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-[14px] font-black text-zinc-950 dark:text-zinc-50">
          <Truck className="h-4 w-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
          Ramassages demandés en ligne
          <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-bold text-white">
            {pending.length} à traiter
          </span>
        </h3>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-[11.5px] font-bold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Actualiser
        </button>
      </div>

      {error && (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-[12.5px] font-semibold text-red-800 dark:bg-red-950/40 dark:text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      <ul className="mt-3 space-y-2.5">
        {requests.map((request) => {
          const destination = pickupRequestGeoPoint(request);
          const itinerary = destination
            ? buildDeliveryItinerary({
                address: request.address,
                addressDetails: request.address_details ?? undefined,
                destination,
              })
            : null;
          const declaredItems = readPickupDeclaredItems(request);
          const computed = computePickupRequestTotal(declaredItems, catalog);
          const autoTotal = computed.totalXof;
          const amountInput = receiptAmounts[request.id];
          const amountInvalid =
            amountInput !== undefined && amountInput.trim() !== '' && parseReceiptAmount(amountInput) === null;
          const amountForTreatment =
            amountInput !== undefined
              ? amountInput.trim()
                ? parseReceiptAmount(amountInput)
                : null
              : autoTotal;
          return (
          <li
            key={request.id}
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 dark:border-zinc-700 dark:bg-zinc-800"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-bold text-zinc-900 dark:text-zinc-100">
                {request.contact_name}
                <span className="ml-2 font-normal text-zinc-500 dark:text-zinc-400">
                  {request.contact_phone_display}
                </span>
              </p>
              <span
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  request.status === 'pending'
                    ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
                    : request.status === 'confirmed'
                      ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
                      : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200'
                }`}
              >
                {STATUS_LABELS[request.status]}
              </span>
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-zinc-600 dark:text-zinc-300">
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                {request.requested_date} · {request.requested_time_slot}
              </span>
              <span>{request.address}</span>
              {request.address_details ? <span>({request.address_details})</span> : null}
              {request.estimated_bags ? <span>· {request.estimated_bags} sac(s)</span> : null}
            </p>
            {destination ? (
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-semibold text-blue-800 dark:text-blue-300">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Position GPS : {formatCoordinates(destination.lat, destination.lng)}
                {destination.accuracyM !== undefined ? ` (± ${destination.accuracyM} m)` : ''}
                <span className="font-normal opacity-80">
                  {destination.source === 'device'
                    ? '· GPS du téléphone du client'
                    : '· point placé manuellement'}
                  {` · relevée le ${new Date(destination.recordedAt).toLocaleDateString('fr-FR')}`}
                </span>
              </p>
            ) : (
              <p className="mt-1 text-[11.5px] text-zinc-400 dark:text-zinc-500">
                Aucune position GPS — adresse texte uniquement
              </p>
            )}
            {itinerary && (
              <p className="mt-1.5">
                <a
                  href={itinerary.googleMaps}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1.5 text-[12px] font-bold text-blue-800 transition hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200 dark:hover:bg-blue-900"
                >
                  <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                  Ouvrir l’itinéraire (Google Maps)
                </a>
              </p>
            )}
            {request.instructions && (
              <p className="mt-1 text-[12px] text-zinc-500 dark:text-zinc-400">
                « {request.instructions} »
              </p>
            )}
            {request.staff_notes && (
              <p className="mt-1 text-[12px] font-semibold text-zinc-600 dark:text-zinc-300">
                Note agence : {request.staff_notes}
              </p>
            )}

            {declaredItems.length > 0 && (
              <div className="mt-2 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2.5 dark:border-blue-800 dark:bg-blue-950/30">
                <p className="text-[12px] font-bold text-zinc-900 dark:text-zinc-100">
                  Vêtements déclarés par photo · {declaredItems.reduce((sum, line) => sum + line.quantity, 0)} pièce(s)
                </p>
                <ul className="mt-1 space-y-0.5 text-[12px] text-zinc-700 dark:text-zinc-200">
                  {declaredItems.map((line, lineIndex) => (
                    <li key={`${line.catalog_item_id}-${lineIndex}`}>
                      {line.name} <span className="text-zinc-500 dark:text-zinc-400">({line.service_label})</span> × {line.quantity}
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-[12.5px] font-bold text-zinc-900 dark:text-zinc-100">
                  {autoTotal !== null ? (
                    <>
                      Montant calculé : {autoTotal.toLocaleString('fr-FR')} FCFA
                      <span className="ml-1.5 font-normal text-zinc-500 dark:text-zinc-400">selon vos tarifs</span>
                    </>
                  ) : (
                    <span className="font-semibold text-amber-800 dark:text-amber-200">
                      Montant à saisir : prestation au kilo ou tarif introuvable
                    </span>
                  )}
                </p>
                {request.status !== 'cancelled' && request.status !== 'rejected' && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-blue-200 pt-2.5 dark:border-blue-800">
                    {receiptSent[request.id] ? (
                      <span className="text-[12px] font-semibold text-emerald-700 dark:text-emerald-300">
                        Reçu envoyé dans la messagerie.
                      </span>
                    ) : (
                      <>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={amountInput ?? (autoTotal !== null ? String(autoTotal) : '')}
                          onChange={(event) =>
                            setReceiptAmounts((current) => ({
                              ...current,
                              [request.id]: event.target.value.slice(0, 12),
                            }))
                          }
                          placeholder="Montant après contrôle (FCFA, option)"
                          aria-label={`Montant du reçu pour ${request.contact_name}`}
                          className="min-w-[200px] flex-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-[12.5px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSendReceipt(request, declaredItems)}
                          disabled={receiptBusyId === request.id || !request.customer_id}
                          title={request.customer_id ? undefined : 'Fiche client non rattachée : reçu impossible'}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-[12px] font-bold text-white transition hover:bg-blue-700 disabled:opacity-50"
                        >
                          {receiptBusyId === request.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : null}
                          Envoyer le reçu au client
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
            {request.status === 'pending' && declaredItems.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-emerald-50/70 px-2.5 py-2 dark:bg-emerald-950/30">
                <button
                  type="button"
                  onClick={() => void handleProcess(request, declaredItems, amountForTreatment)}
                  disabled={
                    busyId === request.id ||
                    receiptBusyId === request.id ||
                    amountInvalid
                  }
                  title={
                    amountInvalid
                      ? 'Montant invalide : corrigez-le avant de traiter'
                      : request.customer_id
                        ? 'Confirme la demande puis envoie le reçu au client'
                        : 'Fiche client non rattachée : seule la confirmation sera faite'
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-[12px] font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50"
                >
                  {busyId === request.id || receiptBusyId === request.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Traiter : confirmer et envoyer le reçu
                </button>
                <span className="text-[11.5px] text-zinc-600 dark:text-zinc-300">
                  {amountForTreatment !== null
                    ? `Reçu : ${amountForTreatment.toLocaleString('fr-FR')} FCFA`
                    : 'Reçu sans montant (à compléter si besoin)'}
                </span>
              </div>
            )}
            {request.status === 'pending' && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={staffNotes[request.id] ?? ''}
                  onChange={(event) =>
                    setStaffNotes((current) => ({
                      ...current,
                      [request.id]: event.target.value.slice(0, 1000),
                    }))
                  }
                  placeholder="Note pour le client (option)"
                  className="min-w-[180px] flex-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-[12.5px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                  aria-label={`Note pour la demande de ${request.contact_name}`}
                />
                <button
                  type="button"
                  onClick={() => void handleAccept(request)}
                  disabled={busyId === request.id}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[12px] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busyId === request.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Confirmer
                </button>
                <button
                  type="button"
                  onClick={() => void handleReview(request, 'rejected')}
                  disabled={busyId === request.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-2 text-[12px] font-bold text-red-700 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:bg-zinc-900 dark:text-red-300 dark:hover:bg-red-950/40"
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Refuser
                </button>
              </div>
            )}
          </li>
          );
        })}
      </ul>
    </section>
  );
};
