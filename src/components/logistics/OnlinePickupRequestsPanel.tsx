import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CalendarDays, CheckCircle2, Loader2, MapPin, Navigation, RefreshCw, Truck, XCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  listShopPickupRequests,
  pickupRequestGeoPoint,
  reviewShopPickupRequest,
  type PickupRequestReviewStatus,
  type RemotePickupRequest,
} from '../../lib/supabaseCustomerServices';
import { buildDeliveryItinerary } from '../../lib/deliveryRoute';
import { formatCoordinates } from '../../lib/geo';
import { supabase } from '../../lib/supabase';

const STATUS_LABELS: Record<RemotePickupRequest['status'], string> = {
  pending: 'À traiter',
  confirmed: 'Confirmée',
  converted: 'Convertie',
  cancelled: 'Annulée',
  rejected: 'Refusée',
};

/**
 * Demandes de ramassage déposées depuis l'espace client (`customer_portal`).
 * La confirmation ne crée pas encore la tournée : elle rend la demande
 * éligible à la programmation Tournées, sans inventer un coursier.
 */
export const OnlinePickupRequestsPanel: React.FC = () => {
  const { workspace, showToast, customers, createPickupTask } = useApp();
  const shopId = workspace.shopId;
  const [requests, setRequests] = useState<RemotePickupRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [staffNotes, setStaffNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!supabase || !shopId) return;
    setLoading(true);
    setError(null);
    try {
      setRequests(await listShopPickupRequests(shopId));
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

  const handleReview = async (request: RemotePickupRequest, status: PickupRequestReviewStatus) => {
    if (busyId) return;
    setBusyId(request.id);
    setError(null);
    try {
      await reviewShopPickupRequest({
        requestId: request.id,
        status,
        staffNotes: staffNotes[request.id] ?? null,
      });
      if (status === 'confirmed') {
        // La confirmation serveur rend la demande éligible ; la tournée
        // locale est créée dans la foulée pour le client CRM correspondant.
        const localCustomer = request.customer_id
          ? customers.find((candidate) => candidate.remoteCustomerId === request.customer_id)
          : undefined;
        if (localCustomer) {
          const created = createPickupTask({
            customerMode: 'existing',
            customerId: localCustomer.id,
            address: request.address,
            addressDetails: request.address_details ?? undefined,
            scheduledDate: request.requested_date,
            timeSlot: request.requested_time_slot,
            estimatedBags: request.estimated_bags ?? undefined,
            instructions: request.instructions ?? undefined,
            // Le point GPS du client devient la destination de la tournée :
          // l'itinéraire du coursier vise ce point, pas le texte libre.
            destination: pickupRequestGeoPoint(request),
          });
          if (!created.ok) {
            showToast(created.error ?? 'Tournée de ramassage non créée.');
          }
        }
      }
      showToast(
        status === 'confirmed'
          ? 'Demande confirmée : le client est prévenu dans son espace.'
          : 'Décision enregistrée et transmise au client.'
      );
      await load();
    } catch (reviewError: unknown) {
      setError(
        reviewError instanceof Error
          ? reviewError.message
          : 'La décision n’a pas pu être enregistrée.'
      );
    } finally {
      setBusyId(null);
    }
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
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-semibold text-teal-800 dark:text-teal-300">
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
                  onClick={() => void handleReview(request, 'confirmed')}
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
