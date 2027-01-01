-- PressingPro CI — Consommateur & centre de notifications in-app
-- pour les demandes de rattachement client → fiche CRM.
--
-- Objectifs :
--   1. Réutiliser strictement `public.notification_outbox` et
--      `public.notification_deliveries` (aucune table parallèle).
--   2. Créer de manière idempotente la distribution réelle `in_app` lors de
--      l'insertion d'un événement `customer_link_request` dans l'outbox.
--   3. Rester strictement honnête sur les canaux externes (`push`, `email`,
--      `sms`, `whatsapp`) : aucun faux statut "envoyé" sans worker externe.
--   4. Exposer des RPC sécurisées pour la lecture et le marquage "lue" côté
--      client, sans accorder de droit direct sur `notification_outbox` ou
--      `notification_deliveries`.
--
-- Ne jamais modifier les migrations déjà appliquées.
-- Ne pas déployer en production sans validation explicite.

-- ---------------------------------------------------------------------------
-- 1. Dispatch interne idempotent du canal `in_app`
-- ---------------------------------------------------------------------------

create or replace function private.dispatch_customer_link_in_app_notification(
  p_outbox_id uuid
)
returns void
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_outbox public.notification_outbox%rowtype;
  v_now timestamptz := now();
  v_has_external_channel boolean := false;
  v_has_push boolean := false;
begin
  select *
    into v_outbox
  from public.notification_outbox
  where id = p_outbox_id
  for update;

  if not found then
    return;
  end if;

  if v_outbox.aggregate_type is distinct from 'customer_link_request' then
    return;
  end if;

  if v_outbox.recipient_user_id is null then
    return;
  end if;

  -- Distribution in-app réelle (idempotente grâce à la contrainte unique
  -- (outbox_id, channel, attempt_number)).
  if v_outbox.requested_channels ? 'in_app' then
    insert into public.notification_deliveries (
      outbox_id,
      channel,
      provider,
      status,
      attempt_number,
      sent_at,
      delivered_at
    ) values (
      v_outbox.id,
      'in_app',
      'pressingpro_in_app',
      'delivered',
      1,
      v_now,
      v_now
    )
    on conflict (outbox_id, channel, attempt_number) do nothing;
  end if;

  v_has_push := v_outbox.requested_channels ? 'push';

  -- Pour les canaux externes (push), enregistrer honnêtement l'état `pending`
  -- tant qu'aucun worker externe n'est configuré sur l'infrastructure.
  if v_has_push then
    insert into public.notification_deliveries (
      outbox_id,
      channel,
      provider,
      status,
      attempt_number,
      error_code,
      error_message
    ) values (
      v_outbox.id,
      'push',
      'web_push',
      'pending',
      1,
      'external_worker_not_configured',
      'En attente d’un service de distribution Web Push configuré.'
    )
    on conflict (outbox_id, channel, attempt_number) do nothing;
  end if;

  select exists (
    select 1
    from jsonb_array_elements_text(v_outbox.requested_channels) as ch(name)
    where ch.name in ('push', 'whatsapp', 'sms', 'email')
  ) into v_has_external_channel;

  update public.notification_outbox
  set attempts = greatest(attempts, 1),
      status = case
        when v_has_external_channel then 'pending'
        else 'completed'
      end,
      last_error = case
        when v_has_external_channel then 'Canal externe en attente d’un worker configuré.'
        else null
      end
  where id = v_outbox.id;
end;
$$;

revoke all on function private.dispatch_customer_link_in_app_notification(uuid)
  from public, anon, authenticated;
grant execute on function private.dispatch_customer_link_in_app_notification(uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- 2. Trigger limité strictement à `aggregate_type = 'customer_link_request'`
-- ---------------------------------------------------------------------------

create or replace function private.trigger_dispatch_customer_link_notification()
returns trigger
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
begin
  perform private.dispatch_customer_link_in_app_notification(new.id);
  return new;
end;
$$;

revoke all on function private.trigger_dispatch_customer_link_notification()
  from public, anon, authenticated;
grant execute on function private.trigger_dispatch_customer_link_notification()
  to service_role;

drop trigger if exists notification_outbox_dispatch_customer_link_in_app
  on public.notification_outbox;

create trigger notification_outbox_dispatch_customer_link_in_app
after insert on public.notification_outbox
for each row
when (new.aggregate_type = 'customer_link_request')
execute function private.trigger_dispatch_customer_link_notification();

-- Rattrapage idempotent si des événements existent déjà avant la migration.
do $$
declare
  v_row record;
begin
  for v_row in
    select id
    from public.notification_outbox
    where aggregate_type = 'customer_link_request'
      and status = 'pending'
  loop
    perform private.dispatch_customer_link_in_app_notification(v_row.id);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Mise à jour de `list_my_customer_link_requests()` avec le statut in_app
-- ---------------------------------------------------------------------------

create or replace function public.list_my_customer_link_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'shop_name', s.name,
        'shop_city', s.city,
        'shop_public_slug', s.public_slug,
        'organization_name', o.name,
        'submitted_name', r.submitted_name,
        'submitted_email', r.submitted_email,
        'submitted_phone_e164', r.submitted_phone_e164,
        'status', r.status,
        'verification_method', r.verification_method,
        'verified_phone_e164', r.verified_phone_e164,
        'rejection_reason_code', r.rejection_reason_code,
        'rejection_reason_label',
          case
            when r.rejection_reason_code is not null
              then private.customer_link_rejection_label(r.rejection_reason_code)
            else null
          end,
        'rejection_message', r.rejection_message,
        'created_at', r.created_at,
        'reviewed_at', r.reviewed_at,
        'notification_status', coalesce(d_inapp.status, n.status),
        'notification_event_key', n.event_key
      )
      order by r.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.customer_link_requests r
  join public.shops s on s.id = r.shop_id and s.organization_id = r.organization_id
  join public.organizations o on o.id = r.organization_id
  left join public.notification_outbox n
    on n.aggregate_type = 'customer_link_request'
   and n.aggregate_id = r.id
   and n.recipient_user_id = v_actor
  left join public.notification_deliveries d_inapp
    on d_inapp.outbox_id = n.id
   and d_inapp.channel = 'in_app'
   and d_inapp.attempt_number = 1
  where r.user_id = v_actor;

  return v_result;
end;
$$;

revoke all on function public.list_my_customer_link_requests() from public, anon;
grant execute on function public.list_my_customer_link_requests() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Boîte de réception client sécurisée (canal `in_app` uniquement)
-- ---------------------------------------------------------------------------

create or replace function public.list_my_customer_notifications(
  p_limit integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'delivery_id', row_data.delivery_id,
        'outbox_id', row_data.outbox_id,
        'event_key', row_data.event_key,
        'event_type', row_data.event_type,
        'aggregate_type', row_data.aggregate_type,
        'aggregate_id', row_data.aggregate_id,
        'title', row_data.title,
        'body', row_data.body,
        'organization_name', row_data.organization_name,
        'shop_name', row_data.shop_name,
        'reason_code', row_data.reason_code,
        'reason_label', row_data.reason_label,
        'status', row_data.status,
        'external_push_pending', row_data.external_push_pending,
        'delivered_at', row_data.delivered_at,
        'read_at', row_data.read_at,
        'created_at', row_data.created_at
      )
      order by row_data.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from (
    select
      d.id as delivery_id,
      o.id as outbox_id,
      o.event_key,
      o.payload ->> 'event_type' as event_type,
      o.aggregate_type,
      o.aggregate_id,
      coalesce(o.payload ->> 'title', 'Notification PressingPro CI') as title,
      coalesce(o.payload ->> 'body', '') as body,
      o.payload ->> 'organization_name' as organization_name,
      o.payload ->> 'shop_name' as shop_name,
      o.payload ->> 'reason_code' as reason_code,
      o.payload ->> 'reason_label' as reason_label,
      d.status,
      exists (
        select 1
        from public.notification_deliveries dp
        where dp.outbox_id = o.id
          and dp.channel = 'push'
          and dp.status = 'pending'
      ) as external_push_pending,
      d.delivered_at,
      d.read_at,
      d.created_at
    from public.notification_deliveries d
    join public.notification_outbox o on o.id = d.outbox_id
    where o.recipient_user_id = v_actor
      and d.channel = 'in_app'
    order by d.created_at desc
    limit v_limit
  ) row_data;

  return v_result;
end;
$$;

revoke all on function public.list_my_customer_notifications(integer) from public, anon;
grant execute on function public.list_my_customer_notifications(integer) to authenticated;

create or replace function public.mark_customer_notification_read(
  p_delivery_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_delivery record;
  v_now timestamptz := now();
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  select d.id, d.status, d.read_at, o.recipient_user_id
    into v_delivery
  from public.notification_deliveries d
  join public.notification_outbox o on o.id = d.outbox_id
  where d.id = p_delivery_id
    and d.channel = 'in_app'
  for update of d;

  if not found or v_delivery.recipient_user_id <> v_actor then
    raise exception 'Notification introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  update public.notification_deliveries
  set status = 'read',
      read_at = coalesce(read_at, v_now)
  where id = v_delivery.id;

  return jsonb_build_object(
    'delivery_id', v_delivery.id,
    'status', 'read',
    'read_at', coalesce(v_delivery.read_at, v_now)
  );
end;
$$;

revoke all on function public.mark_customer_notification_read(uuid) from public, anon;
grant execute on function public.mark_customer_notification_read(uuid) to authenticated;

create or replace function public.mark_all_customer_notifications_read()
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_now timestamptz := now();
  v_updated integer := 0;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  update public.notification_deliveries d
  set status = 'read',
      read_at = coalesce(d.read_at, v_now)
  from public.notification_outbox o
  where o.id = d.outbox_id
    and o.recipient_user_id = v_actor
    and d.channel = 'in_app'
    and d.status <> 'read';

  get diagnostics v_updated = row_count;

  return jsonb_build_object(
    'updated_count', v_updated,
    'read_at', v_now
  );
end;
$$;

revoke all on function public.mark_all_customer_notifications_read() from public, anon;
grant execute on function public.mark_all_customer_notifications_read() to authenticated;
