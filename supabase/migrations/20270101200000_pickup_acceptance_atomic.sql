-- Phase 2 : acceptation atomique d'une demande de ramassage.
--
-- Une confirmation crée, dans la même transaction, la mission logistics_tasks
-- liée à la demande. Une demande confirmée sans mission ne peut plus exister
-- via review_pickup_request (la confirmation passe par accept_pickup_request).
--
-- NON APPLIQUÉE EN PRODUCTION : exige la validation explicite de l'exploitant.

-- 1. Statut « informations demandées » (le client est sollicité, la demande reste ouverte).
alter table public.pickup_requests drop constraint pickup_requests_status_check;
alter table public.pickup_requests
  add constraint pickup_requests_status_check
  check (status = any (array[
    'pending'::text, 'needs_info'::text, 'confirmed'::text,
    'converted'::text, 'cancelled'::text, 'rejected'::text
  ]));

-- 2. Capacité par créneau (règle V1, une seule valeur centralisée).
create or replace function private.pickup_slot_capacity()
returns integer
language sql
immutable
set search_path = private, pg_catalog
as $$
  select 8;
$$;

-- 3. Décisions non confirmatoires : refus et demande d'information uniquement.
create or replace function public.review_pickup_request(
  p_request_id uuid,
  p_target_status text,
  p_staff_notes text default null
)
returns public.pickup_requests
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.pickup_requests%rowtype;
  v_notes text := nullif(btrim(coalesce(p_staff_notes, '')), '');
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  if p_target_status = 'confirmed' then
    raise exception 'Une confirmation passe par accept_pickup_request (mission créée dans la même opération)'
      using errcode = '22023';
  end if;
  if coalesce(p_target_status, '') not in ('needs_info', 'rejected', 'cancelled') then
    raise exception 'Décision de ramassage invalide' using errcode = '22023';
  end if;
  if p_target_status = 'needs_info' and v_notes is null then
    raise exception 'Indiquez l’information demandée au client' using errcode = '22023';
  end if;
  if length(coalesce(v_notes, '')) > 1000 then
    raise exception 'Les notes internes dépassent 1000 caractères' using errcode = '22023';
  end if;

  select * into v_request
  from public.pickup_requests
  where id = p_request_id
  for update;

  if not found
     or not private.has_shop_access(
       v_request.shop_id,
       array['organization_owner', 'shop_manager', 'cashier']
     ) then
    raise exception 'Demande introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_request.status not in ('pending', 'needs_info') then
    raise exception 'Cette demande a déjà été traitée' using errcode = '23514';
  end if;

  update public.pickup_requests
     set status = p_target_status,
         staff_notes = v_notes,
         updated_at = now()
   where id = v_request.id
   returning * into v_request;

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_request.organization_id, v_request.shop_id, v_actor, 'staff',
    'pickup_request.' || p_target_status, 'pickup_request', v_request.id,
    jsonb_build_object('status', p_target_status)
  );
  return v_request;
end;
$$;

-- 4. Acceptation atomique : demande + mission + trace, ou rien.
create or replace function public.accept_pickup_request(
  p_request_id uuid,
  p_staff_notes text default null
)
returns public.pickup_requests
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.pickup_requests%rowtype;
  v_task public.logistics_tasks%rowtype;
  v_notes text := nullif(btrim(coalesce(p_staff_notes, '')), '');
  v_today date := (now() at time zone 'Africa/Abidjan')::date;
  v_taken integer;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  if length(coalesce(v_notes, '')) > 1000 then
    raise exception 'Les notes internes dépassent 1000 caractères' using errcode = '22023';
  end if;

  -- 1. Verrouiller la demande.
  select * into v_request
  from public.pickup_requests
  where id = p_request_id
  for update;

  if not found
     or not private.has_shop_access(
       v_request.shop_id,
       array['organization_owner', 'shop_manager', 'cashier']
     ) then
    raise exception 'Demande introuvable ou inaccessible' using errcode = '42501';
  end if;

  -- 2. Idempotence : une demande déjà confirmée renvoie son état, sans second insert.
  if v_request.status = 'confirmed' and v_request.converted_task_id is not null then
    return v_request;
  end if;
  if v_request.status not in ('pending', 'needs_info') then
    raise exception 'Cette demande a déjà été traitée' using errcode = '23514';
  end if;

  -- 3. Contrôles : fiche client, date, créneau.
  if v_request.customer_id is null then
    raise exception 'Fiche client introuvable : rattachez le client avant de confirmer'
      using errcode = '23514';
  end if;
  if v_request.requested_date is null or v_request.requested_date < v_today then
    raise exception 'La date demandée est passée : proposez une autre date'
      using errcode = '22023';
  end if;

  -- 4. Capacité du créneau, sérialisée par shop/date/créneau.
  perform pg_catalog.pg_advisory_xact_lock(
    hashtextextended(
      v_request.shop_id::text || ':' || v_request.requested_date::text || ':' || v_request.requested_time_slot,
      0
    )
  );
  select count(*) into v_taken
  from public.logistics_tasks t
  where t.shop_id = v_request.shop_id
    and t.kind = 'pickup'
    and t.scheduled_date = v_request.requested_date
    and t.time_slot = v_request.requested_time_slot
    and t.status not in ('cancelled', 'failed');
  if v_taken >= private.pickup_slot_capacity() then
    raise exception 'Ce créneau est complet : proposez-en un autre'
      using errcode = '23514';
  end if;

  -- 5. Créer la mission de ramassage, liée à la demande.
  insert into public.logistics_tasks (
    organization_id, shop_id, kind, status, customer_id,
    customer_name_snapshot, customer_phone_snapshot,
    address, address_details, scheduled_date, time_slot,
    estimated_bags, instructions, created_by
  ) values (
    v_request.organization_id, v_request.shop_id, 'pickup', 'scheduled', v_request.customer_id,
    coalesce(nullif(btrim(v_request.contact_name), ''), 'Client'),
    coalesce(v_request.contact_phone_display, ''),
    v_request.address, v_request.address_details,
    v_request.requested_date, v_request.requested_time_slot,
    v_request.estimated_bags, v_request.instructions, v_actor
  )
  returning * into v_task;

  -- 6. Confirmer la demande et la relier à la mission.
  -- Le trigger pickup_requests_notify_status enfile la notification client.
  update public.pickup_requests
     set status = 'confirmed',
         converted_task_id = v_task.id,
         staff_notes = coalesce(v_notes, staff_notes),
         updated_at = now()
   where id = v_request.id
   returning * into v_request;

  -- 7. Trace.
  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_request.organization_id, v_request.shop_id, v_actor, 'staff',
    'pickup_request.confirmed', 'pickup_request', v_request.id,
    jsonb_build_object('task_id', v_task.id, 'scheduled_date', v_task.scheduled_date, 'time_slot', v_task.time_slot)
  );

  return v_request;
end;
$$;

revoke all on function public.accept_pickup_request(uuid, text) from public, anon;
grant execute on function public.accept_pickup_request(uuid, text) to authenticated;
