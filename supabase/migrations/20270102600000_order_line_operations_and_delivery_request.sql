-- Étapes 6 et 7 du workflow de ramassage : suivi de production par ligne de
-- commande et demande de livraison déclenchée par le client après « Prête ».
--
--   1. `service_catalog_items.operations` : circuit configurable par
--      prestation du catalogue (lavage, nettoyage à sec, repassage, finition,
--      contrôle qualité). Un défaut est dérivé de la prestation si rien n'est
--      configuré : aucune étape n'est imposée à un repassage seul.
--   2. `order_line_operations` : une ligne par opération requise sur chaque
--      article de la commande, initialisée automatiquement à la création.
--      `complete_order_line_operation` valide une opération dans l'ordre et
--      dérive le statut global : « Prête » uniquement quand toutes les lignes
--      ont terminé leurs opérations et leur contrôle qualité.
--   3. `delivery_requests` + `request_order_delivery` : une fois la commande
--      « Prête », le client choisit le retrait au comptoir ou demande une
--      livraison. La demande crée atomiquement la mission `logistics_tasks`
--      de livraison et notifie le pressing. Une contrainte unique empêche
--      deux demandes pour une même commande.
--   4. Cycle de la mission de livraison (`start_order_delivery`,
--      `fail_order_delivery`, `complete_order_delivery`) : la remise réutilise
--      `record_order_payment` et `mark_order_delivered`, avec preuve de remise
--      enregistrée, sans doubler les encaissements.
--
-- Appliquée en production sur waalxvtncxcpbyozhhhp avant le déploiement du
-- frontend correspondant, après sauvegarde et validation explicite.

-- ---------------------------------------------------------------------------
-- 1. Circuit configurable par prestation du catalogue
-- ---------------------------------------------------------------------------

create or replace function private.valid_treatment_operations(p_operations jsonb)
returns boolean
language sql
immutable
set search_path = private, pg_catalog
as $$
  select p_operations is null
      or (
        jsonb_typeof(p_operations) = 'array'
        and jsonb_array_length(p_operations) between 1 and 8
        and not exists (
          select 1 from jsonb_array_elements_text(p_operations) as op(value)
          where value not in ('washing', 'dry_cleaning', 'ironing', 'finishing', 'quality_control')
        )
        and (
          select count(distinct value)
          from jsonb_array_elements_text(p_operations)
        ) = jsonb_array_length(p_operations)
      );
$$;

revoke all on function private.valid_treatment_operations(jsonb)
  from public, anon, authenticated;
grant execute on function private.valid_treatment_operations(jsonb) to service_role;

alter table public.service_catalog_items
  add column if not exists operations jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'service_catalog_operations_chk') then
    alter table public.service_catalog_items
      add constraint service_catalog_operations_chk
      check (private.valid_treatment_operations(operations));
  end if;
end;
$$;

create or replace function private.default_treatment_operations(
  p_pricing_type text,
  p_service_label text
)
returns jsonb
language sql
immutable
set search_path = private, pg_catalog
as $$
  select case
    when p_pricing_type = 'kilo' then
      '["washing","finishing","quality_control"]'::jsonb
    when coalesce(lower(p_service_label), '') like '%nettoyage à sec%'
      or coalesce(lower(p_service_label), '') like '%à sec%' then
      '["dry_cleaning","finishing","quality_control"]'::jsonb
    when coalesce(lower(p_service_label), '') like '%repassage%'
     and coalesce(lower(p_service_label), '') not like '%lavage%' then
      '["ironing","quality_control"]'::jsonb
    else
      '["washing","ironing","quality_control"]'::jsonb
  end;
$$;

revoke all on function private.default_treatment_operations(text, text)
  from public, anon, authenticated;
grant execute on function private.default_treatment_operations(text, text) to service_role;

/** Configure le circuit d'une prestation du catalogue (propriétaire / gérant). */
create or replace function public.configure_catalog_operations(
  p_catalog_item_id uuid,
  p_operations jsonb
)
returns public.service_catalog_items
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_item public.service_catalog_items%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  select * into v_item from public.service_catalog_items where id = p_catalog_item_id for update;
  if not found or not private.has_shop_access(
    v_item.shop_id, array['organization_owner', 'shop_manager']
  ) then
    raise exception 'Prestation introuvable ou inaccessible' using errcode = '42501';
  end if;
  if not private.valid_treatment_operations(p_operations) then
    raise exception 'Circuit de traitement invalide' using errcode = '22023';
  end if;

  update public.service_catalog_items
     set operations = p_operations,
         updated_at = now()
   where id = v_item.id
   returning * into v_item;
  return v_item;
end;
$$;

revoke all on function public.configure_catalog_operations(uuid, jsonb) from public, anon;
grant execute on function public.configure_catalog_operations(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Suivi de production par ligne de commande
-- ---------------------------------------------------------------------------

create table if not exists public.order_line_operations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  shop_id uuid not null,
  order_id uuid not null references public.orders(id) on delete restrict,
  line_index integer not null check (line_index between 0 and 199),
  operation text not null check (
    operation in ('washing', 'dry_cleaning', 'ironing', 'finishing', 'quality_control')
  ),
  step_order integer not null check (step_order between 1 and 8),
  status text not null default 'pending' check (status in ('pending', 'done', 'skipped')),
  completed_by uuid references public.profiles(user_id) on delete set null,
  completed_at timestamptz,
  constraint order_line_operations_step_uq unique (order_id, line_index, step_order),
  constraint order_line_operations_operation_uq unique (order_id, line_index, operation),
  foreign key (organization_id, shop_id)
    references public.shops(organization_id, id) on delete restrict,
  foreign key (organization_id, shop_id, order_id)
    references public.orders(organization_id, shop_id, id) on delete restrict
);

create index if not exists order_line_operations_order_idx
  on public.order_line_operations (order_id, line_index, step_order);

alter table public.order_line_operations enable row level security;
alter table public.order_line_operations force row level security;
revoke all on public.order_line_operations from anon, authenticated;
grant select on public.order_line_operations to authenticated;

drop policy if exists order_line_operations_select on public.order_line_operations;
create policy order_line_operations_select on public.order_line_operations
for select to authenticated
using (
  private.has_shop_access(shop_id, array['organization_owner', 'shop_manager', 'cashier', 'workshop'])
  or exists (
    select 1 from public.orders o
    where o.id = order_line_operations.order_id
      and private.is_customer_linked(o.customer_id)
  )
);

/** Initialise les opérations de chaque ligne à partir du catalogue. */
create or replace function private.init_order_line_operations()
returns trigger
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_line jsonb;
  v_index integer := 0;
  v_catalog public.service_catalog_items%rowtype;
  v_ops jsonb;
  v_op text;
  v_step integer;
begin
  for v_line in select value from jsonb_array_elements(new.lines) loop
    v_ops := null;
    begin
      select * into v_catalog
      from public.service_catalog_items
      where id = (v_line ->> 'catalogItemId')::uuid
        and shop_id = new.shop_id;
      if found then
        v_ops := coalesce(
          v_catalog.operations,
          private.default_treatment_operations(v_catalog.pricing_type, v_catalog.description)
        );
      end if;
    exception when invalid_text_representation then
      null;
    end;

    if v_ops is null then
      v_ops := private.default_treatment_operations(
        coalesce(nullif(v_line ->> 'pricingType', ''), 'unit'),
        coalesce(nullif(v_line ->> 'serviceType', ''), '')
      );
    end if;

    v_step := 0;
    for v_op in select value from jsonb_array_elements_text(v_ops) loop
      v_step := v_step + 1;
      insert into public.order_line_operations (
        organization_id, shop_id, order_id, line_index, operation, step_order
      ) values (
        new.organization_id, new.shop_id, new.id, v_index, v_op, v_step
      );
    end loop;
    v_index := v_index + 1;
  end loop;
  return new;
end;
$$;

revoke all on function private.init_order_line_operations() from public, anon, authenticated;
grant execute on function private.init_order_line_operations() to service_role;

drop trigger if exists orders_init_line_operations on public.orders;
create trigger orders_init_line_operations
after insert on public.orders
for each row
execute function private.init_order_line_operations();

/** Notification idempotente « Prêt » avec les deux modes de restitution. */
create or replace function private.enqueue_order_ready_notification(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_order public.orders%rowtype;
  v_recipient uuid;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or v_order.status <> 'ready' then return; end if;

  select l.user_id into v_recipient
  from public.customer_account_links l
  where l.customer_id = v_order.customer_id and l.status = 'active'
  order by l.created_at limit 1;
  if v_recipient is null then return; end if;
  if exists (
    select 1 from public.communication_preferences cp
    where cp.customer_id = v_order.customer_id and not cp.transactional_in_app
  ) then return; end if;

  insert into public.notification_outbox (
    organization_id, shop_id, customer_id, recipient_user_id,
    event_key, aggregate_type, aggregate_id, requested_channels, payload
  ) values (
    v_order.organization_id, v_order.shop_id, v_order.customer_id, v_recipient,
    'order-ready:' || v_order.id::text,
    'order', v_order.id,
    '["in_app"]'::jsonb,
    jsonb_build_object(
      'event_type', 'order.ready',
      'order_id', v_order.id,
      'ticket_label', v_order.ticket_label,
      'title', 'Vos vêtements sont prêts',
      'body', format(
        'Vos vêtements %s sont prêts. Vous pouvez venir les retirer au comptoir ou demander une livraison à domicile.',
        v_order.ticket_label
      )
    )
  )
  on conflict (event_key) do nothing;
end;
$$;

revoke all on function private.enqueue_order_ready_notification(uuid)
  from public, anon, authenticated;
grant execute on function private.enqueue_order_ready_notification(uuid) to service_role;

/** Dérive le statut global de la commande depuis l'avancement des lignes. */
create or replace function private.sync_order_status_from_lines(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_order public.orders%rowtype;
  v_total integer;
  v_done integer;
  v_washing_done integer;
  v_finishing_done integer;
  v_storage_required boolean := false;
  v_target text;
  v_current_rank integer;
  v_target_rank integer;
  v_updated public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then return null; end if;
  if v_order.status in ('delivered', 'ready') then return v_order; end if;

  select count(*),
         count(*) filter (where status = 'done'),
         count(*) filter (where status = 'done' and operation in ('washing', 'dry_cleaning')),
         count(*) filter (where status = 'done' and operation in ('ironing', 'finishing'))
    into v_total, v_done, v_washing_done, v_finishing_done
  from public.order_line_operations
  where order_id = p_order_id;

  if v_total = 0 then
    return v_order;
  end if;

  if v_done = v_total then
    select coalesce(storage_assignment_required, false) into v_storage_required
    from public.shop_settings where shop_id = v_order.shop_id;
    if v_storage_required and v_order.storage_location_id is null then
      raise exception 'Un emplacement de rangement est requis avant de marquer cette commande prête'
        using errcode = '23514';
    end if;
    v_target := 'ready';
  elsif v_finishing_done > 0 then
    v_target := 'ironing';
  elsif v_washing_done > 0 then
    v_target := 'washing';
  else
    return v_order;
  end if;

  -- Ne jamais régresser un statut global déjà plus avancé.
  v_current_rank := case v_order.status
    when 'received' then 1
    when 'washing' then 2
    when 'ironing' then 3
    else 4
  end;
  v_target_rank := case v_target
    when 'received' then 1
    when 'washing' then 2
    when 'ironing' then 3
    else 4
  end;
  if v_current_rank >= v_target_rank then
    return v_order;
  end if;

  perform set_config('pressingpro.order_transition_source', 'line_operations', true);
  perform set_config('pressingpro.order_transition_visibility', 'customer', true);

  update public.orders
     set status = v_target,
         ready_at = case when v_target = 'ready' then now() else ready_at end
   where id = v_order.id
   returning * into v_updated;

  if v_target = 'ready' then
    perform private.enqueue_order_ready_notification(v_updated.id);
  end if;
  return v_updated;
end;
$$;

revoke all on function private.sync_order_status_from_lines(uuid)
  from public, anon, authenticated;
grant execute on function private.sync_order_status_from_lines(uuid) to service_role;

/** Valide l'opération suivante d'une ligne, dans l'ordre du circuit. */
create or replace function public.complete_order_line_operation(
  p_order_id uuid,
  p_line_index integer,
  p_operation text
)
returns public.order_line_operations
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_op public.order_line_operations%rowtype;
  v_result public.order_line_operations%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  if coalesce(p_operation, '') not in (
    'washing', 'dry_cleaning', 'ironing', 'finishing', 'quality_control'
  ) then
    raise exception 'Opération de production inconnue' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or not private.has_shop_access(
    v_order.shop_id, array['organization_owner', 'shop_manager', 'cashier', 'workshop']
  ) then
    raise exception 'Commande introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_order.status = 'delivered' then
    raise exception 'Cette commande a déjà été remise' using errcode = '23514';
  end if;

  select * into v_op
  from public.order_line_operations
  where order_id = p_order_id and line_index = p_line_index and operation = p_operation;
  if not found then
    raise exception 'Cette opération n’est pas prévue pour cette ligne' using errcode = '22023';
  end if;
  if v_op.status = 'done' then
    return v_op;
  end if;
  if exists (
    select 1 from public.order_line_operations
    where order_id = p_order_id
      and line_index = p_line_index
      and step_order < v_op.step_order
      and status <> 'done'
  ) then
    raise exception 'Terminez les étapes précédentes de cette ligne avant celle-ci'
      using errcode = '23514';
  end if;

  update public.order_line_operations
     set status = 'done', completed_by = v_actor, completed_at = now()
   where id = v_op.id
   returning * into v_result;

  insert into public.order_events (
    organization_id, shop_id, order_id, event_type,
    visibility, actor_type, actor_user_id, payload
  ) values (
    v_order.organization_id, v_order.shop_id, v_order.id,
    'order.line_operation_completed', 'internal', 'staff', v_actor,
    jsonb_build_object(
      'line_index', p_line_index,
      'operation', p_operation,
      'ticket_label', v_order.ticket_label
    )
  );

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_order.organization_id, v_order.shop_id, v_actor, 'staff',
    'order.line_operation_completed', 'order', v_order.id,
    jsonb_build_object('line_index', p_line_index, 'operation', p_operation)
  );

  perform private.sync_order_status_from_lines(v_order.id);
  return v_result;
end;
$$;

revoke all on function public.complete_order_line_operation(uuid, integer, text)
  from public, anon;
grant execute on function public.complete_order_line_operation(uuid, integer, text)
  to authenticated;

-- Transition globale : compatible avec l'ancien écran atelier, mais ne peut
-- jamais court-circuiter le contrôle qualité dès lors que le suivi par ligne
-- a commencé.
create or replace function public.transition_order_status(
  p_order_id uuid,
  p_target_status text,
  p_expected_status text default null,
  p_note text default null,
  p_visibility text default 'customer'
)
returns public.orders
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_updated public.orders%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_total_ops integer;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise pour changer un statut'
      using errcode = '42501';
  end if;
  if p_target_status is null or p_target_status not in (
    'received', 'washing', 'ironing', 'ready', 'delivered'
  ) then
    raise exception 'Statut de commande invalide' using errcode = '22023';
  end if;
  if p_expected_status is not null and p_expected_status not in (
    'received', 'washing', 'ironing', 'ready', 'delivered'
  ) then
    raise exception 'Statut actuel attendu invalide' using errcode = '22023';
  end if;
  if coalesce(p_visibility, 'customer') not in ('customer', 'internal') then
    raise exception 'Visibilité d’événement invalide' using errcode = '22023';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'La note de suivi ne peut pas dépasser 500 caractères'
      using errcode = '23514';
  end if;
  if p_target_status = 'delivered' then
    raise exception 'La remise finale doit passer par l’encaissement comptoir ou la confirmation de livraison'
      using errcode = '23514';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or not private.has_shop_access(
    v_order.shop_id, array['organization_owner', 'shop_manager', 'cashier', 'workshop']
  ) then
    raise exception 'Commande introuvable ou inaccessible' using errcode = '42501';
  end if;
  if p_expected_status is not null and v_order.status <> p_expected_status then
    raise exception 'Le statut a déjà changé sur un autre poste ; rechargez la commande avant de réessayer'
      using errcode = '40001';
  end if;
  if v_order.status = p_target_status then
    return v_order;
  end if;
  if v_order.status = 'delivered' then
    raise exception 'Une commande déjà remise ne peut plus retourner en production'
      using errcode = '23514';
  end if;

  if exists (
    select 1 from public.logistics_tasks lt
    where lt.order_id = v_order.id and lt.kind = 'delivery' and lt.status = 'en_route'
  ) then
    raise exception 'Cette commande est déjà en livraison ; terminez ou signalez la tournée avant tout retour en production'
      using errcode = '23514';
  end if;

  select count(*)
    into v_total_ops
  from public.order_line_operations
  where order_id = v_order.id;

  -- Dès que le suivi par ligne existe (toute commande créée depuis cette
  -- migration), aucune transition globale ne peut court-circuiter l'ordre des
  -- étapes ni le contrôle qualité : seul `complete_order_line_operation`
  -- fait avancer la commande, et dérive « Prête » quand toutes les lignes
  -- ont terminé leur circuit.
  if v_total_ops > 0 then
    raise exception
      'Le suivi par article est actif : validez chaque opération et le contrôle qualité ligne par ligne'
      using errcode = '23514';
  end if;

  if p_target_status = 'ready' then
    if exists (
      select 1 from public.shop_settings ss
      where ss.shop_id = v_order.shop_id
        and coalesce(ss.storage_assignment_required, false)
        and v_order.storage_location_id is null
    ) then
      raise exception 'Un emplacement de rangement est requis avant de marquer cette commande prête'
        using errcode = '23514';
    end if;
  end if;

  perform set_config('pressingpro.order_transition_note', coalesce(v_note, ''), true);
  perform set_config('pressingpro.order_transition_source', 'production_rpc', true);
  perform set_config(
    'pressingpro.order_transition_visibility', coalesce(p_visibility, 'customer'), true
  );

  update public.orders
  set
    status = p_target_status,
    ready_at = case
      when p_target_status = 'ready' then now()
      when v_order.status = 'ready' then null
      else ready_at
    end,
    legacy_sms_sent = case when p_target_status = 'ready' then false else legacy_sms_sent end,
    rack_location_snapshot = case
      when v_order.status = 'ready' or p_target_status = 'ready' then null else rack_location_snapshot end,
    storage_location_id = case
      when v_order.status = 'ready' or p_target_status = 'ready' then null else storage_location_id end,
    storage_location_code_snapshot = case
      when v_order.status = 'ready' or p_target_status = 'ready' then null else storage_location_code_snapshot end,
    storage_location_label_snapshot = case
      when v_order.status = 'ready' or p_target_status = 'ready' then null else storage_location_label_snapshot end,
    storage_package_count = case
      when v_order.status = 'ready' or p_target_status = 'ready' then null else storage_package_count end,
    storage_notes = case
      when v_order.status = 'ready' or p_target_status = 'ready' then null else storage_notes end,
    stored_at = case
      when v_order.status = 'ready' or p_target_status = 'ready' then null else stored_at end
  where id = v_order.id
  returning * into v_updated;

  if p_target_status = 'ready' then
    perform private.enqueue_order_ready_notification(v_updated.id);
  end if;
  return v_updated;
end;
$$;

revoke all on function public.transition_order_status(uuid, text, text, text, text)
  from public, anon;
grant execute on function public.transition_order_status(uuid, text, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Demande de livraison après « Prête »
-- ---------------------------------------------------------------------------

create table if not exists public.delivery_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  shop_id uuid not null,
  customer_id uuid not null,
  order_id uuid not null,
  task_id uuid,
  requested_address text not null,
  requested_address_details text,
  requested_date date not null,
  requested_time_slot text not null check (
    requested_time_slot in ('08:00-10:00', '10:00-12:00', '14:00-16:00', '16:00-18:00', '18:00-20:00')
  ),
  status text not null default 'requested' check (
    status in ('requested', 'scheduled', 'en_route', 'delivered', 'failed', 'cancelled')
  ),
  note text,
  proof_recipient_name text,
  proof_code text,
  proof_notes text,
  proof_recorded_at timestamptz,
  created_by uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint delivery_requests_order_uq unique (order_id),
  foreign key (organization_id, shop_id)
    references public.shops(organization_id, id) on delete restrict,
  foreign key (organization_id, shop_id, customer_id, order_id)
    references public.orders(organization_id, shop_id, customer_id, id) on delete restrict,
  foreign key (organization_id, shop_id, customer_id, task_id)
    references public.logistics_tasks(organization_id, shop_id, customer_id, id) on delete restrict
);

create index if not exists delivery_requests_shop_status_idx
  on public.delivery_requests (shop_id, status, requested_date);

alter table public.delivery_requests enable row level security;
alter table public.delivery_requests force row level security;
revoke all on public.delivery_requests from anon, authenticated;
grant select on public.delivery_requests to authenticated;

drop policy if exists delivery_requests_select on public.delivery_requests;
create policy delivery_requests_select on public.delivery_requests
for select to authenticated
using (
  private.has_shop_access(shop_id, array['organization_owner', 'shop_manager', 'cashier', 'workshop'])
  or private.is_customer_linked(customer_id)
);

/** Notification idempotente au pressing lors d'une demande de livraison. */
create or replace function private.enqueue_delivery_request_notification(
  p_request_id uuid,
  p_event text
)
returns void
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_req public.delivery_requests%rowtype;
  v_order public.orders%rowtype;
  v_recipient uuid;
  v_title text;
  v_body text;
  v_aggregate_type text := 'delivery_request';
  v_aggregate_id uuid;
  v_event_key text;
begin
  select * into v_req from public.delivery_requests where id = p_request_id;
  if p_event = 'counter_pickup' then
    -- Le retrait au comptoir n'a pas forcément de demande de livraison préalable :
    -- dans ce cas l'identifiant transmis est celui de la commande.
    if not found then
      select * into v_order from public.orders where id = p_request_id;
      if not found then return; end if;
      v_aggregate_type := 'order';
      v_aggregate_id := v_order.id;
      v_event_key := 'delivery-request:' || v_order.id::text || ':counter_pickup';
    else
      select * into v_order from public.orders where id = v_req.order_id;
      if not found then return; end if;
      v_aggregate_type := 'delivery_request';
      v_aggregate_id := v_req.id;
      v_event_key := 'delivery-request:' || v_req.id::text || ':counter_pickup';
    end if;
  else
    if not found then return; end if;
    select * into v_order from public.orders where id = v_req.order_id;
    if not found then return; end if;
    v_aggregate_id := v_req.id;
    v_event_key := 'delivery-request:' || v_req.id::text || ':' || p_event;
  end if;

  select m.user_id into v_recipient
  from public.memberships m
  where m.organization_id = v_order.organization_id
    and (m.shop_id = v_order.shop_id or m.shop_id is null)
    and m.role in ('organization_owner', 'shop_manager', 'cashier')
    and m.status = 'active'
  order by case when m.shop_id = v_order.shop_id then 0 else 1 end, m.created_at
  limit 1;

  if p_event = 'created' then
    v_title := 'Demande de livraison à domicile';
    v_body := format(
      'Le client %s demande la livraison de %s le %s (%s) à %s. Affectez un coursier depuis les tournées.',
      v_order.customer_name_snapshot, v_order.ticket_label,
      v_req.requested_date, v_req.requested_time_slot, v_req.requested_address
    );
  elsif p_event = 'counter_pickup' then
    v_title := 'Retrait au comptoir choisi';
    v_body := format('%s retirera sa commande %s au comptoir.', v_order.customer_name_snapshot, v_order.ticket_label);
  else
    return;
  end if;

  if v_recipient is null then return; end if;
  insert into public.notification_outbox (
    organization_id, shop_id, customer_id, recipient_user_id,
    event_key, aggregate_type, aggregate_id, requested_channels, payload
  ) values (
    v_order.organization_id, v_order.shop_id, v_order.customer_id, v_recipient,
    v_event_key,
    v_aggregate_type, v_aggregate_id,
    '["in_app"]'::jsonb,
    jsonb_build_object(
      'event_type', 'delivery_request.' || p_event,
      'delivery_request_id', case when v_aggregate_type = 'delivery_request' then v_aggregate_id else null end,
      'order_id', v_order.id,
      'title', v_title,
      'body', v_body
    )
  )
  on conflict (event_key) do nothing;
end;
$$;

revoke all on function private.enqueue_delivery_request_notification(uuid, text)
  from public, anon, authenticated;
grant execute on function private.enqueue_delivery_request_notification(uuid, text) to service_role;

/**
 * Le client choisit le retrait au comptoir (commande prête, non livrée).
 */
create or replace function public.choose_counter_pickup(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or not private.is_customer_linked(v_order.customer_id) then
    raise exception 'Commande introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_order.status <> 'ready' then
    raise exception 'Seule une commande prête peut être retirée au comptoir' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.delivery_requests dr
    where dr.order_id = v_order.id and dr.task_id is not null
  ) then
    raise exception 'Une livraison est déjà programmée pour cette commande' using errcode = '23514';
  end if;

  update public.orders
     set fulfillment_method = 'counter_pickup',
         delivery_address_snapshot = null,
         delivery_address_details_snapshot = null,
         delivery_date = null,
         delivery_time_slot = null,
         updated_at = now()
   where id = v_order.id
   returning * into v_order;

  insert into public.order_events (
    organization_id, shop_id, order_id, event_type,
    visibility, actor_type, actor_user_id, payload
  ) values (
    v_order.organization_id, v_order.shop_id, v_order.id,
    'order.counter_pickup_chosen', 'customer', 'customer', v_actor,
    jsonb_build_object('ticket_label', v_order.ticket_label)
  );

  perform private.enqueue_delivery_request_notification(
    coalesce((select id from public.delivery_requests where order_id = v_order.id), v_order.id),
    'counter_pickup'
  );
  return v_order;
end;
$$;

revoke all on function public.choose_counter_pickup(uuid) from public, anon;
grant execute on function public.choose_counter_pickup(uuid) to authenticated;

/**
 * Le client demande la livraison d'une commande prête : vérifie l'appartenance
 * et l'état, enregistre la demande et crée la mission de livraison liée.
 */
create or replace function public.request_order_delivery(
  p_order_id uuid,
  p_address text,
  p_address_details text default null,
  p_date date default null,
  p_time_slot text default null,
  p_note text default null
)
returns public.delivery_requests
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_existing public.delivery_requests%rowtype;
  v_settings public.shop_settings%rowtype;
  v_address text := btrim(coalesce(p_address, ''));
  v_details text := nullif(btrim(coalesce(p_address_details, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_task public.logistics_tasks%rowtype;
  v_result public.delivery_requests%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise pour demander une livraison'
      using errcode = '42501';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or not private.is_customer_linked(v_order.customer_id) then
    raise exception 'Commande introuvable ou inaccessible' using errcode = '42501';
  end if;

  if v_order.status = 'delivered' then
    raise exception 'Cette commande a déjà été remise' using errcode = '23514';
  end if;
  if v_order.status <> 'ready' then
    raise exception 'Vos vêtements ne sont pas encore prêts : la livraison ne peut pas être demandée'
      using errcode = '23514';
  end if;
  if v_address = '' or length(v_address) > 500 or length(coalesce(v_details, '')) > 500
     or length(coalesce(v_note, '')) > 1000 then
    raise exception 'Adresse ou précisions invalides' using errcode = '22023';
  end if;
  if p_date is null or p_date < current_date then
    raise exception 'Choisissez une date de livraison à venir' using errcode = '22023';
  end if;
  if coalesce(p_time_slot, '') not in (
    '08:00-10:00', '10:00-12:00', '14:00-16:00', '16:00-18:00', '18:00-20:00'
  ) then
    raise exception 'Créneau horaire invalide' using errcode = '22023';
  end if;

  select * into v_existing from public.delivery_requests where order_id = v_order.id for update;
  if found then
    if v_existing.task_id is not null then
      return v_existing;
    end if;
    raise exception 'Une demande de livraison existe déjà pour cette commande' using errcode = '23505';
  end if;

  select * into v_settings from public.shop_settings where shop_id = v_order.shop_id;

  insert into public.logistics_tasks (
    organization_id, shop_id, kind, status, customer_id,
    customer_name_snapshot, customer_phone_snapshot,
    address, address_details, scheduled_date, time_slot,
    fee_xof, instructions, order_id, order_ticket_label_snapshot, created_by
  ) values (
    v_order.organization_id, v_order.shop_id, 'delivery', 'scheduled', v_order.customer_id,
    v_order.customer_name_snapshot, v_order.customer_phone_snapshot,
    v_address, v_details, p_date, p_time_slot,
    coalesce(v_settings.delivery_fee_xof, 0), v_note, v_order.id, v_order.ticket_label, v_actor
  )
  returning * into v_task;

  insert into public.delivery_requests (
    organization_id, shop_id, customer_id, order_id, task_id,
    requested_address, requested_address_details, requested_date, requested_time_slot,
    note, created_by
  ) values (
    v_order.organization_id, v_order.shop_id, v_order.customer_id, v_order.id, v_task.id,
    v_address, v_details, p_date, p_time_slot, v_note, v_actor
  )
  returning * into v_result;

  update public.orders
     set fulfillment_method = 'home_delivery',
         delivery_address_snapshot = v_address,
         delivery_address_details_snapshot = v_details,
         delivery_date = p_date,
         delivery_time_slot = p_time_slot,
         updated_at = now()
   where id = v_order.id;

  insert into public.order_events (
    organization_id, shop_id, order_id, event_type,
    visibility, actor_type, actor_user_id, payload
  ) values (
    v_order.organization_id, v_order.shop_id, v_order.id,
    'order.delivery_requested', 'customer', 'customer', v_actor,
    jsonb_build_object(
      'ticket_label', v_order.ticket_label,
      'delivery_request_id', v_result.id,
      'task_id', v_task.id,
      'requested_date', p_date,
      'requested_time_slot', p_time_slot
    )
  );

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_order.organization_id, v_order.shop_id, v_actor, 'customer',
    'order.delivery_requested', 'order', v_order.id,
    jsonb_build_object('delivery_request_id', v_result.id, 'task_id', v_task.id)
  );

  perform private.enqueue_delivery_request_notification(v_result.id, 'created');
  return v_result;
end;
$$;

revoke all on function public.request_order_delivery(uuid, text, text, date, text, text)
  from public, anon;
grant execute on function public.request_order_delivery(uuid, text, text, date, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Cycle de la mission de livraison et preuve de remise
-- ---------------------------------------------------------------------------

/** Affecte un coursier de la boutique à une mission de livraison programmée. */
create or replace function public.assign_delivery_task(
  p_task_id uuid,
  p_employee_id uuid
)
returns public.logistics_tasks
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_task public.logistics_tasks%rowtype;
  v_employee_name text;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  select * into v_task from public.logistics_tasks where id = p_task_id for update;
  if not found
     or v_task.kind <> 'delivery'
     or not private.has_shop_access(
       v_task.shop_id, array['organization_owner', 'shop_manager', 'cashier']
     ) then
    raise exception 'Mission de livraison introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_task.status <> 'scheduled' then
    raise exception 'Seule une livraison programmée peut être affectée' using errcode = '23514';
  end if;
  select e.full_name into v_employee_name
  from public.employees e
  where e.id = p_employee_id
    and e.organization_id = v_task.organization_id
    and e.shop_id = v_task.shop_id
    and e.status = 'active';
  if v_employee_name is null then
    raise exception 'Coursier introuvable ou inactif pour cette boutique' using errcode = '23514';
  end if;

  update public.logistics_tasks
     set assigned_employee_id = p_employee_id,
         assigned_employee_name_snapshot = v_employee_name,
         updated_at = now()
   where id = v_task.id
   returning * into v_task;

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_task.organization_id, v_task.shop_id, v_actor, 'staff',
    'delivery.courier_assigned', 'logistics_task', v_task.id,
    jsonb_build_object('employee_id', p_employee_id)
  );
  return v_task;
end;
$$;

revoke all on function public.assign_delivery_task(uuid, uuid) from public, anon;
grant execute on function public.assign_delivery_task(uuid, uuid) to authenticated;

create or replace function public.start_order_delivery(p_task_id uuid)
returns public.logistics_tasks
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_task public.logistics_tasks%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  select * into v_task from public.logistics_tasks where id = p_task_id for update;
  if not found
     or v_task.kind <> 'delivery'
     or not (
       private.has_shop_access(v_task.shop_id, array['organization_owner', 'shop_manager', 'cashier'])
       or (v_task.assigned_employee_id is not null
           and private.is_assigned_employee(v_task.assigned_employee_id))
     ) then
    raise exception 'Mission de livraison introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_task.status <> 'scheduled' then
    raise exception 'Seule une livraison programmée peut démarrer' using errcode = '23514';
  end if;

  update public.logistics_tasks
     set status = 'en_route', started_at = now(), updated_at = now()
   where id = v_task.id
   returning * into v_task;

  update public.delivery_requests
     set status = 'en_route', updated_at = now()
   where task_id = v_task.id;

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_task.organization_id, v_task.shop_id, v_actor, 'staff',
    'delivery.started', 'logistics_task', v_task.id,
    jsonb_build_object('order_id', v_task.order_id)
  );
  return v_task;
end;
$$;

create or replace function public.fail_order_delivery(
  p_task_id uuid,
  p_reason text,
  p_notes text default null
)
returns public.logistics_tasks
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_task public.logistics_tasks%rowtype;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  if coalesce(p_reason, '') not in (
    'customer_absent', 'customer_unreachable', 'address_issue',
    'payment_unavailable', 'customer_request', 'other'
  ) then
    raise exception 'Motif d’incident invalide' using errcode = '22023';
  end if;
  if length(coalesce(v_notes, '')) > 1000 then
    raise exception 'Les précisions dépassent 1000 caractères' using errcode = '22023';
  end if;

  select * into v_task from public.logistics_tasks where id = p_task_id for update;
  if not found
     or v_task.kind <> 'delivery'
     or not (
       private.has_shop_access(v_task.shop_id, array['organization_owner', 'shop_manager', 'cashier'])
       or (v_task.assigned_employee_id is not null
           and private.is_assigned_employee(v_task.assigned_employee_id))
     ) then
    raise exception 'Mission de livraison introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_task.status not in ('scheduled', 'en_route') then
    raise exception 'Seule une livraison programmée ou en route peut échouer' using errcode = '23514';
  end if;

  update public.logistics_tasks
     set status = 'failed', issue_reason = p_reason, issue_notes = v_notes, updated_at = now()
   where id = v_task.id
   returning * into v_task;

  update public.delivery_requests
     set status = 'failed', note = coalesce(v_notes, note), updated_at = now()
   where task_id = v_task.id;

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_task.organization_id, v_task.shop_id, v_actor, 'staff',
    'delivery.failed', 'logistics_task', v_task.id,
    jsonb_build_object('reason', p_reason, 'order_id', v_task.order_id)
  );
  return v_task;
end;
$$;

/**
 * Remise à domicile : exige une preuve (nom du destinataire + code de remise),
 * encaisse le solde via `record_order_payment` (idempotent) puis appelle
 * `mark_order_delivered` : aucun double encaissement possible.
 */
create or replace function public.complete_order_delivery(
  p_task_id uuid,
  p_payment_method text,
  p_external_reference text default null,
  p_recipient_name text default null,
  p_delivery_code text default null,
  p_proof_notes text default null
)
returns public.logistics_tasks
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_task public.logistics_tasks%rowtype;
  v_order public.orders%rowtype;
  v_req public.delivery_requests%rowtype;
  v_method text;
  v_provider text;
  v_balance bigint;
  v_payment_key text;
  v_recipient text := btrim(coalesce(p_recipient_name, ''));
  v_code text := btrim(coalesce(p_delivery_code, ''));
  v_notes text := nullif(btrim(coalesce(p_proof_notes, '')), '');
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  if length(v_recipient) < 2 or length(v_recipient) > 120 then
    raise exception 'Indiquez le nom de la personne ayant reçu les vêtements'
      using errcode = '22023';
  end if;
  if length(v_code) < 4 or length(v_code) > 40 then
    raise exception 'Indiquez le code de remise communiqué au client' using errcode = '22023';
  end if;
  if length(coalesce(v_notes, '')) > 1000 then
    raise exception 'Les précisions de remise dépassent 1000 caractères' using errcode = '22023';
  end if;

  case coalesce(p_payment_method, '')
    when 'especes' then v_method := 'cash'; v_provider := 'cash';
    when 'wave' then v_method := 'mobile_money'; v_provider := 'wave';
    when 'momo' then v_method := 'mobile_money'; v_provider := 'mtn_momo';
    when 'om' then v_method := 'mobile_money'; v_provider := 'orange_money';
    else
      raise exception 'Mode de paiement invalide' using errcode = '22023';
  end case;
  if v_method <> 'cash' and nullif(btrim(coalesce(p_external_reference, '')), '') is null then
    raise exception 'Une référence fournisseur est requise pour un paiement non espèces'
      using errcode = '22023';
  end if;

  select * into v_task from public.logistics_tasks where id = p_task_id for update;
  if not found
     or v_task.kind <> 'delivery'
     or not (
       private.has_shop_access(v_task.shop_id, array['organization_owner', 'shop_manager', 'cashier'])
       or (v_task.assigned_employee_id is not null
           and private.is_assigned_employee(v_task.assigned_employee_id))
     ) then
    raise exception 'Mission de livraison introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_task.status = 'completed' then
    return v_task;
  end if;
  if v_task.status <> 'en_route' then
    raise exception 'Seule une livraison en route peut être confirmée' using errcode = '23514';
  end if;

  select * into v_order from public.orders where id = v_task.order_id for update;
  if not found or v_order.status <> 'ready' then
    raise exception 'Seule une commande prête peut être livrée' using errcode = '23514';
  end if;

  select * into v_req from public.delivery_requests where order_id = v_order.id for update;
  if not found or v_req.task_id <> v_task.id then
    raise exception 'Demande de livraison introuvable pour cette mission' using errcode = '23514';
  end if;

  v_balance := v_order.remaining_balance_xof;
  if v_balance > 0 then
    if not private.has_shop_access(
      v_order.shop_id, array['organization_owner', 'shop_manager', 'cashier']
    ) then
      raise exception 'Le solde de cette commande doit être encaissé par le comptoir avant la remise'
        using errcode = '42501';
    end if;
    v_payment_key := 'order-delivery:' || v_order.id::text;
    perform public.record_order_payment(
      v_order.id, v_balance, v_method, v_provider, v_payment_key,
      nullif(btrim(coalesce(p_external_reference, '')), ''),
      jsonb_build_object('note', 'Livraison mission ' || v_task.id::text)
    );
  end if;

  perform public.mark_order_delivered(v_order.id);

  update public.delivery_requests
     set status = 'delivered',
         proof_recipient_name = v_recipient,
         proof_code = v_code,
         proof_notes = v_notes,
         proof_recorded_at = now(),
         updated_at = now()
   where id = v_req.id;

  update public.logistics_tasks
     set status = 'completed',
         completed_at = now(),
         collected_amount_xof = v_balance,
         collected_payment_method = p_payment_method,
         updated_at = now()
   where id = v_task.id
   returning * into v_task;

  insert into public.order_events (
    organization_id, shop_id, order_id, event_type,
    visibility, actor_type, actor_user_id, payload
  ) values (
    v_order.organization_id, v_order.shop_id, v_order.id,
    'order.delivered_at_home', 'customer', 'staff', v_actor,
    jsonb_build_object(
      'ticket_label', v_order.ticket_label,
      'task_id', v_task.id,
      'recipient', v_recipient
    )
  );

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_task.organization_id, v_task.shop_id, v_actor, 'staff',
    'delivery.completed', 'logistics_task', v_task.id,
    jsonb_build_object(
      'order_id', v_order.id,
      'collected_amount_xof', v_balance,
      'recipient', v_recipient
    )
  );
  return v_task;
end;
$$;

revoke all on function public.start_order_delivery(uuid) from public, anon;
revoke all on function public.fail_order_delivery(uuid, text, text) from public, anon;
revoke all on function public.complete_order_delivery(uuid, text, text, text, text, text)
  from public, anon;
grant execute on function public.start_order_delivery(uuid) to authenticated;
grant execute on function public.fail_order_delivery(uuid, text, text) to authenticated;
grant execute on function public.complete_order_delivery(uuid, text, text, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Temps réel
-- ---------------------------------------------------------------------------

do $$
declare
  v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array[
      'order_line_operations', 'delivery_requests'
    ] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end;
$$;
