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

/**
 * Colonnes que le rôle « authenticated » peut modifier sur push_subscriptions
 * (migration 20261028090300_phase0_rls.sql). Toute autre colonne est refusée.
 */
export const PUSH_SUBSCRIPTION_UPDATABLE_COLUMNS = [
  'subscription_keys',
  'user_agent',
  'device_label',
  'is_revoked',
  'last_seen_at',
] as const;

export const buildPushSubscriptionUpdate = (input: {
  keys: { p256dh: string; auth: string };
  userAgent: string;
  now: string;
}) => ({
  subscription_keys: input.keys,
  user_agent: input.userAgent,
  is_revoked: false,
  last_seen_at: input.now,
});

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
  const keysJson = { p256dh: keys.p256dh, auth: keys.auth };
  const userAgent = navigator.userAgent.slice(0, 300);

  // Le rôle « authenticated » ne peut modifier que certaines colonnes de
  // push_subscriptions (pas user_id ni updated_at) : on ne fait donc pas
  // d'upsert. Abonnement existant -> mise à jour limitée ; sinon insertion.
  const { data: existing, error: lookupError } = await supabase
    .from('push_subscriptions')
    .select('id')
    .eq('endpoint', subscription.endpoint)
    .maybeSingle();
  if (lookupError) throw new Error(lookupError.message);

  if (existing) {
    const { error } = await supabase
      .from('push_subscriptions')
      .update(buildPushSubscriptionUpdate({ keys: keysJson, userAgent, now }))
      .eq('id', existing.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from('push_subscriptions').insert({
      user_id: userId,
      endpoint: subscription.endpoint,
      subscription_keys: keysJson,
      user_agent: userAgent,
      is_revoked: false,
      last_seen_at: now,
      updated_at: now,
    });
    if (error) {
      throw new Error(
        error.code === '23505'
          ? 'Cet appareil est déjà lié à un autre compte. Déconnectez-le puis réessayez.'
          : error.message
      );
    }
  }
  return 'subscribed';
};
