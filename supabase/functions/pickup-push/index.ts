// Fonction Edge « pickup-push » : envoie une notification Web Push au
// propriétaire et aux gérants de la boutique quand une demande de ramassage
// en ligne arrive. Appelée par le trigger SQL notify_pickup_request_push.
//
// Secrets requis (Supabase > Edge Functions > Secrets) :
//   PICKUP_PUSH_SECRET  secret partagé, identique au Vault « pickup_push_secret »
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (ex. mailto:contact@exemple.fr)
// SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis par la plateforme.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const MANAGER_ROLES = ['organization_owner', 'shop_manager'];

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const expectedSecret = Deno.env.get('PICKUP_PUSH_SECRET');
  if (!expectedSecret || req.headers.get('x-push-secret') !== expectedSecret) {
    return json(401, { error: 'unauthorized' });
  }

  const body = await req.json().catch(() => null);
  const requestId = typeof body?.request_id === 'string' ? body.request_id : null;
  const shopId = typeof body?.shop_id === 'string' ? body.shop_id : null;
  if (!requestId || !shopId) return json(400, { error: 'bad_request' });

  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } },
  );

  const { data: pickup } = await admin
    .from('pickup_requests')
    .select('id, status, shop_id')
    .eq('id', requestId)
    .eq('shop_id', shopId)
    .maybeSingle();
  if (!pickup || pickup.status !== 'pending') {
    return json(200, { sent: 0, reason: 'not_pending' });
  }

  const { data: members } = await admin
    .from('memberships')
    .select('user_id')
    .eq('shop_id', shopId)
    .in('role', MANAGER_ROLES);
  const userIds = [...new Set((members ?? []).map((member) => member.user_id))];
  if (userIds.length === 0) return json(200, { sent: 0, reason: 'no_managers' });

  const { data: subscriptions } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, subscription_keys')
    .in('user_id', userIds)
    .eq('is_revoked', false);
  if (!subscriptions || subscriptions.length === 0) {
    return json(200, { sent: 0, reason: 'no_devices' });
  }

  webpush.setVapidDetails(
    Deno.env.get('VAPID_SUBJECT') ?? 'mailto:contact@pressingpro.invalid',
    Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
    Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
  );

  // Texte volontairement générique : l'écran verrouillé ne montre ni nom ni
  // adresse du client. Le détail se lit dans l'application.
  const payload = JSON.stringify({
    title: 'PressingPro — ramassage en ligne',
    body: 'Nouvelle demande à traiter. Ouvrez PressingPro.',
    tag: 'pickup-requests',
    url: '/',
  });

  let sent = 0;
  const expired: string[] = [];
  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: subscription.subscription_keys as unknown as { p256dh: string; auth: string },
          },
          payload,
          { TTL: 3600 },
        );
        sent += 1;
      } catch (error) {
        const statusCode = (error as { statusCode?: number }).statusCode;
        // 404/410 : abonnement expiré ou désinstallé, on le révoque.
        if (statusCode === 404 || statusCode === 410) expired.push(subscription.id);
      }
    }),
  );

  if (expired.length > 0) {
    await admin.from('push_subscriptions').update({ is_revoked: true }).in('id', expired);
  }
  return json(200, { sent, revoked: expired.length });
});
