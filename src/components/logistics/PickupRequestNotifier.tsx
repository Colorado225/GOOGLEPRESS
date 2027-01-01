import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, Truck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { listShopPickupRequests, type RemotePickupRequest } from '../../lib/supabaseCustomerServices';
import { countPendingPickups, diffNewPendingPickups } from '../../lib/pickupRequestAlerts';
import { supabase } from '../../lib/supabase';
import {
  hasPushSubscription,
  isWebPushConfigured,
  isWebPushSupported,
  subscribeStaffDevice,
} from '../../lib/webPush';

const BASE_TITLE_KEY = 'pickup-alerts-base-title';

/** Bip court généré sans fichier audio. Silencieux si le navigateur refuse. */
const playAlertTone = () => {
  try {
    const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    const context = new AudioCtor();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 880;
    gain.gain.value = 0.08;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.25);
    oscillator.onended = () => void context.close();
  } catch {
    /* Son bloqué par le navigateur : l'alerte visuelle reste affichée. */
  }
};

/**
 * Alerte permanente du gérant : dès qu'une demande de ramassage en ligne
 * arrive, bannière cliquable (ouvre l'onglet livraison), message, son, titre
 * d'onglet et notification système si l'autorisation a été accordée.
 * Montée au niveau de l'application, donc active sur toutes les pages.
 */
export const PickupRequestNotifier: React.FC = () => {
  const { workspace, showToast, setActiveScreen, requestWorkshopTab } = useApp();
  const shopId = workspace.shopId;
  const [pendingCount, setPendingCount] = useState(0);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  );
  // null = pas encore vérifié ; true/false = abonnement push présent ou non.
  const [pushOn, setPushOn] = useState<boolean | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const pushAvailable = isWebPushSupported() && isWebPushConfigured();
  const seenIds = useRef<Set<string>>(new Set());
  const initialised = useRef(false);

  const notifyNew = useCallback(
    (fresh: RemotePickupRequest[]) => {
      const first = fresh[0];
      const label =
        fresh.length === 1
          ? `Nouvelle demande de ramassage : ${first.contact_name}`
          : `${fresh.length} nouvelles demandes de ramassage`;
      showToast(`${label} — à traiter dans Logistique`);
      playAlertTone();
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification('PressingPro — ramassage en ligne', {
            body: label,
            tag: 'pickup-requests',
          });
        } catch {
          /* Notification système indisponible (mobile, contexte non sécurisé). */
        }
      }
    },
    [showToast]
  );

  const refresh = useCallback(async () => {
    if (!supabase || !shopId) return;
    try {
      const requests = await listShopPickupRequests(shopId);
      const fresh = diffNewPendingPickups(requests, seenIds.current, initialised.current);
      for (const request of requests) seenIds.current.add(request.id);
      initialised.current = true;
      setPendingCount(countPendingPickups(requests));
      if (fresh.length > 0) notifyNew(fresh);
    } catch {
      /* Le panneau logistique affiche l'erreur détaillée ; ici on reste discret. */
    }
  }, [shopId, notifyNew]);

  useEffect(() => {
    seenIds.current = new Set();
    initialised.current = false;
    void refresh();
    const client = supabase;
    if (!client || !shopId) return;
    const channel = client
      .channel(`pickup-alerts-${shopId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'pickup_requests', filter: `shop_id=eq.${shopId}` },
        () => void refresh()
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'pickup_requests', filter: `shop_id=eq.${shopId}` },
        () => void refresh()
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [refresh, shopId]);

  useEffect(() => {
    if (!pushAvailable || !shopId) return;
    let cancelled = false;
    hasPushSubscription()
      .then((value) => {
        if (!cancelled) setPushOn(value);
      })
      .catch(() => {
        if (!cancelled) setPushOn(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pushAvailable, shopId]);

  const activatePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      const result = await subscribeStaffDevice();
      if (result === 'subscribed') {
        setPushOn(true);
        showToast('Alertes activées sur cet appareil, même application fermée.');
      } else {
        showToast('Autorisation refusée : les alertes ne sont pas activées sur cet appareil.');
      }
    } catch (error: unknown) {
      showToast(error instanceof Error ? error.message : 'Alertes non activées.');
    } finally {
      setPushBusy(false);
    }
  };

  // Titre d'onglet : « (n) PressingPro » tant qu'une demande attend.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const dataset = document.documentElement.dataset;
    if (!dataset[BASE_TITLE_KEY]) dataset[BASE_TITLE_KEY] = document.title;
    const base = dataset[BASE_TITLE_KEY] ?? document.title;
    document.title = pendingCount > 0 ? `(${pendingCount}) ${base}` : base;
  }, [pendingCount]);

  const showPushCta = pushAvailable && pushOn === false;
  if (!shopId || (pendingCount === 0 && !showPushCta)) return null;

  const openLogistics = () => {
    setActiveScreen('workshop');
    requestWorkshopTab('logistics');
  };

  const requestPermission = () => {
    if (typeof Notification === 'undefined') return;
    void Notification.requestPermission().then(setPermission);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 bg-blue-600 px-3 py-2 text-white shadow-sm"
    >
      {pendingCount > 0 ? (
        <button
          type="button"
          onClick={openLogistics}
          className="inline-flex min-w-0 items-center gap-2 text-left text-[12.5px] font-bold hover:underline"
        >
          <BellRing className="h-4 w-4 shrink-0 animate-pulse" aria-hidden="true" />
          <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {pendingCount} demande{pendingCount > 1 ? 's' : ''} de ramassage en ligne à traiter
          </span>
        </button>
      ) : (
        <span className="inline-flex items-center gap-2 text-[12.5px] font-bold">
          <BellRing className="h-4 w-4 shrink-0" aria-hidden="true" />
          Alertes de ramassage désactivées sur cet appareil
        </span>
      )}
      {showPushCta ? (
        <button
          type="button"
          onClick={() => void activatePush()}
          disabled={pushBusy}
          className="rounded-lg bg-white px-2.5 py-1 text-[11.5px] font-bold text-blue-700 hover:bg-blue-50 disabled:opacity-60"
        >
          {pushBusy ? 'Activation…' : 'Recevoir les alertes, même appli fermée'}
        </button>
      ) : permission === 'default' && !pushAvailable ? (
        <button
          type="button"
          onClick={requestPermission}
          className="rounded-lg bg-white/15 px-2.5 py-1 text-[11.5px] font-bold hover:bg-white/25"
        >
          Activer les alertes système
        </button>
      ) : null}
    </div>
  );
};
