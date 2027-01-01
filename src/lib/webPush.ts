import { supabase } from './supabase';

/**
 * Notifications push du personnel (demandes de ramassage en ligne), même
 * application fermée. La clé publique VAPID vient de la configuration de
 * build ; sans elle, la fonctionnalité reste masquée.
 */
export const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim();

export const isWebPushConfigured = (): boolean => VAPID_PUBLIC_KEY.length > 0;

export const isWebPushSupported = (): boolean =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  typeof Notification !== 'undefined';

/** Conversion de la clé VAPID (base64url) au format attendu par le navigateur. */
export const urlBase64ToUint8Array = (base64: string): Uint8Array<ArrayBuffer> => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(normalized);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }
  return output;
};

/** Le téléphone ou le poste est-il déjà abonné aux alertes ? */
export const hasPushSubscription = async (): Promise<boolean> => {
  if (!isWebPushSupported() || !isWebPushConfigured()) return false;
  const registration = await navigator.serviceWorker.ready;
  return (await registration.pushManager.getSubscription()) !== null;
};

/**
 * Demande l'autorisation, abonne l'appareil et enregistre l'abonnement pour
 * l'utilisateur connecté. Renvoie `denied` si l'autorisation est refusée.
 */
export const subscribeStaffDevice = async (): Promise<'subscribed' | 'denied'> => {
  if (!isWebPushSupported() || !isWebPushConfigured()) {
    throw new Error('Les notifications push ne sont pas disponibles sur cet appareil.');
  }
  if (!supabase) throw new Error('Supabase n’est pas configuré dans cet environnement.');

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';

  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) throw new Error('Reconnectez-vous pour activer les alertes.');

  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    }));

  const json = subscription.toJSON();
  const keys = json.keys;
  if (!keys?.p256dh || !keys?.auth) throw new Error('Abonnement push incomplet.');

  const now = new Date().toISOString();
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: subscription.endpoint,
      subscription_keys: { p256dh: keys.p256dh, auth: keys.auth },
      user_agent: navigator.userAgent.slice(0, 300),
      is_revoked: false,
      last_seen_at: now,
      updated_at: now,
    },
    { onConflict: 'endpoint' }
  );
  if (error) throw new Error(error.message);
  return 'subscribed';
};
