import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock3,
  Home,
  Loader2,
  MapPin,
  PackageCheck,
  ShieldCheck,
  Store,
  Truck,
} from 'lucide-react';
import { formatFCFA } from '../../data/demoData';
import { useApp } from '../../context/AppContext';
import { supabase } from '../../lib/supabase';
import type { RemoteDeliveryRequest } from '../../lib/supabaseOrderOperations';
import {
  chooseCounterPickupRemote,
  listDeliveryRequests,
  requestOrderDeliveryRemote,
} from '../../lib/supabaseOrderOperations';
import type { RemoteOrder } from '../../lib/supabaseOrders';

const TIME_SLOTS = [
  '08:00-10:00',
  '10:00-12:00',
  '14:00-16:00',
  '16:00-18:00',
  '18:00-20:00',
] as const;

const DELIVERY_STATUS_LABELS: Record<RemoteDeliveryRequest['status'], string> = {
  requested: 'Demande enregistrée',
  scheduled: 'Livraison programmée',
  en_route: 'Coursier en route',
  delivered: 'Livrée',
  failed: 'Livraison signalée en échec',
  cancelled: 'Annulée',
};

const inputClassName =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-[12.5px] text-zinc-900 shadow-2xs focus:outline-none focus:ring-2 focus:ring-blue-600 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100';

/**
 * Espace client : après « Prête », le client choisit le retrait au comptoir ou
 * demande une livraison. Le serveur seul crée la mission et notifie le pressing ;
 * aucune confirmation n'est affichée avant retour de la RPC.
 */
export const OrderFulfillmentPanel: React.FC<{
  orders: RemoteOrder[];
  onUpdated: () => Promise<void>;
}> = ({ orders, onUpdated }) => {
  const { showToast } = useApp();
  const [requests, setRequests] = useState<RemoteDeliveryRequest[]>([]);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [openFormOrderId, setOpenFormOrderId] = useState<string | null>(null);
  const [address, setAddress] = useState('');
  const [addressDetails, setAddressDetails] = useState('');
  const [date, setDate] = useState('');
  const [timeSlot, setTimeSlot] = useState<string>(TIME_SLOTS[2]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    try {
      setRequests(await listDeliveryRequests());
    } catch {
      // Un échec de lecture ne bloque pas les commandes : on réessaie au prochain
      // rechargement et la RPC reste l'autorité sur les doublons.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, orders]);

  const requestsByOrder = useMemo(() => {
    const map = new Map<string, RemoteDeliveryRequest>();
    for (const req of requests) map.set(req.order_id, req);
    return map;
  }, [requests]);

  const readyOrders = orders.filter(
    (order) => order.status === 'ready' && !requestsByOrder.has(order.id)
  );
  const deliveryOrders = orders.filter((order) => requestsByOrder.has(order.id));
  if (readyOrders.length === 0 && deliveryOrders.length === 0) return null;

  const openDeliveryForm = (order: RemoteOrder) => {
    setOpenFormOrderId(order.id);
    setAddress(order.delivery_address_snapshot ?? '');
    setAddressDetails(order.delivery_address_details_snapshot ?? '');
    setDate(new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10));
    setTimeSlot(TIME_SLOTS[2]);
    setNote('');
    setError(null);
  };

  const handleCounterPickup = async (order: RemoteOrder) => {
    setBusyOrderId(order.id);
    setError(null);
    try {
      await chooseCounterPickupRemote(order.id);
      showToast('Retrait au comptoir enregistré : le pressing est prévenu.');
      await Promise.all([load(), onUpdated()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Choix non enregistré.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRequestDelivery = async (order: RemoteOrder) => {
    setBusyOrderId(order.id);
    setError(null);
    try {
      await requestOrderDeliveryRemote({
        orderId: order.id,
        address,
        addressDetails,
        date,
        timeSlot,
        note,
      });
      setOpenFormOrderId(null);
      showToast('Demande de livraison confirmée : une mission a été créée pour votre commande.');
      await Promise.all([load(), onUpdated()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demande non enregistrée.');
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div className="space-y-3">
      {readyOrders.map((order) => (
        <section
          key={order.id}
          className="rounded-3xl border border-violet-200 bg-violet-50/70 p-5 dark:border-violet-900 dark:bg-violet-950/30"
        >
          <h2 className="flex items-center gap-2 text-[15px] font-black text-violet-950 dark:text-violet-100">
            <PackageCheck className="h-5 w-5 text-violet-700 dark:text-violet-300" aria-hidden="true" />
            Vos vêtements sont prêts — {order.ticket_label ?? `#TK-${order.ticket_number}`}
          </h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-violet-900/80 dark:text-violet-200/80">
            Choisissez de retirer votre commande au comptoir ou de la faire livrer à domicile.
            {(order.remaining_balance_xof ?? Math.max(0, order.total_xof - order.deposit_paid_xof)) > 0
              ? ` Solde restant : ${formatFCFA(
                  order.remaining_balance_xof ?? Math.max(0, order.total_xof - order.deposit_paid_xof)
                )} à régler lors de la remise.`
              : ' Commande déjà soldée.'}
          </p>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyOrderId !== null}
              onClick={() => void handleCounterPickup(order)}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-700 px-3.5 py-2 text-[12.5px] font-bold text-white transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busyOrderId === order.id ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Store className="h-4 w-4" aria-hidden="true" />
              )}
              Retirer au comptoir
            </button>
            <button
              type="button"
              disabled={busyOrderId !== null}
              onClick={() => openDeliveryForm(order)}
              className="inline-flex items-center gap-2 rounded-xl border border-violet-300 bg-white px-3.5 py-2 text-[12.5px] font-bold text-violet-900 transition hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-violet-700 dark:bg-zinc-900 dark:text-violet-100 dark:hover:bg-zinc-800"
            >
              <Truck className="h-4 w-4" aria-hidden="true" />
              Demander une livraison
            </button>
          </div>

          {openFormOrderId === order.id && (
            <form
              className="mt-4 space-y-3 rounded-2xl border border-violet-200 bg-white p-4 dark:border-violet-800 dark:bg-zinc-900"
              onSubmit={(event) => {
                event.preventDefault();
                void handleRequestDelivery(order);
              }}
            >
              <h3 className="flex items-center gap-1.5 text-[13px] font-black">
                <MapPin className="h-4 w-4 text-violet-600" aria-hidden="true" />
                Adresse de livraison
              </h3>
              <div>
                <label className="mb-1 block text-[11.5px] font-bold uppercase text-zinc-600 dark:text-zinc-400">
                  Adresse *
                </label>
                <input
                  required
                  maxLength={500}
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  className={inputClassName}
                  placeholder="Quartier, rue, repère…"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-bold uppercase text-zinc-600 dark:text-zinc-400">
                  Précisions
                </label>
                <input
                  maxLength={500}
                  value={addressDetails}
                  onChange={(event) => setAddressDetails(event.target.value)}
                  className={inputClassName}
                  placeholder="Portail, étage, téléphone…"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold uppercase text-zinc-600 dark:text-zinc-400">
                    Date *
                  </label>
                  <input
                    required
                    type="date"
                    min={new Date().toISOString().slice(0, 10)}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    className={inputClassName}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold uppercase text-zinc-600 dark:text-zinc-400">
                    Créneau *
                  </label>
                  <select
                    value={timeSlot}
                    onChange={(event) => setTimeSlot(event.target.value)}
                    className={inputClassName}
                  >
                    {TIME_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-bold uppercase text-zinc-600 dark:text-zinc-400">
                  Note pour le coursier
                </label>
                <input
                  maxLength={1000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  className={inputClassName}
                  placeholder="Instructions éventuelles"
                />
              </div>
              {error && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOpenFormOrderId(null);
                    setError(null);
                  }}
                  className="rounded-xl border border-zinc-300 px-3.5 py-2 text-[12.5px] font-bold text-zinc-700 dark:border-zinc-600 dark:text-zinc-200"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busyOrderId !== null}
                  className="inline-flex items-center gap-2 rounded-xl bg-violet-700 px-3.5 py-2 text-[12.5px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busyOrderId === order.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Truck className="h-4 w-4" aria-hidden="true" />
                  )}
                  Confirmer la demande
                </button>
              </div>
            </form>
          )}
          {error && openFormOrderId !== order.id && (
            <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
              {error}
            </p>
          )}
        </section>
      ))}

      {deliveryOrders.map((order) => {
        const req = requestsByOrder.get(order.id)!;
        return (
          <section
            key={order.id}
            className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[14px] font-black">
                <Home className="h-4.5 w-4.5 text-blue-600" aria-hidden="true" />
                Livraison · {order.ticket_label ?? `#TK-${order.ticket_number}`}
              </h2>
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11.5px] font-bold text-blue-800 dark:bg-blue-950 dark:text-blue-200">
                {DELIVERY_STATUS_LABELS[req.status]}
              </span>
            </div>
            <p className="mt-2 text-[12.5px] text-zinc-600 dark:text-zinc-300">
              <MapPin className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
              {req.requested_address}
              {req.requested_address_details ? ` — ${req.requested_address_details}` : ''}
            </p>
            <p className="mt-1 text-[12.5px] text-zinc-600 dark:text-zinc-300">
              <Clock3 className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
              {req.requested_date} · {req.requested_time_slot}
            </p>
            {req.status === 'delivered' && req.proof_recorded_at && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Remise confirmée{req.proof_recipient_name ? ` à ${req.proof_recipient_name}` : ''}
                  {req.proof_code ? ` · code de remise ${req.proof_code}` : ''}.
                </span>
              </div>
            )}
            {(req.status === 'en_route' || req.status === 'scheduled') && (
              <p className="mt-3 flex items-center gap-1.5 text-[12px] font-semibold text-zinc-500 dark:text-zinc-400">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Le pressing et le coursier disposent de votre demande. Aucune nouvelle demande
                n’est nécessaire.
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
};
