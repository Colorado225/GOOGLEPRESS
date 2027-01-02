-- Phases 3-4 : transitions de ramassage côté serveur (logistics_tasks).
--
-- Le serveur devient la source de vérité des missions de ramassage :
-- affectation, départ, arrivée, collecte, incident. Chaque transition est
-- verrouillée, vérifiée et tracée (audit_log), dans une seule transaction.
--
-- Autorisation : le personnel (propriétaire, gérant, caissier) peut agir sur
-- toute mission de sa boutique ; un coursier seulement sur les missions qui
-- lui sont assignées (memberships.employee_id, via private.is_assigned_employee).
--
-- APPLIQUÉE EN PRODUCTION le 2027-01-02 : registre 20270102045415 courier_pickup_transitions.

-- 1. Heure d'arrivée chez le client (jalon distinct du départ et de la collecte).
alter table public.logistics_tasks add column if not exists arrived_at timestamptz;

-- 2. Autorisation commune.
create or replace function private.can_act_on_pickup(p_shop_id uuid, p_assigned_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, pg_catalog
as $$
  select private.has_shop_access(p_shop_id, array['organization_owner', 'shop_manager', 'cashier'])
      or (
        private.has_shop_access(p_shop_id, array['courier'])
        and private.is_assigned_employee(p_assigned_employee_id)
      );
$$;

-- 3. Affectation (personnel uniquement, mission programmée).
create or replace function public.assign_pickup_task(p_task_id uuid, p_employee_id uuid)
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
     or v_task.kind <> 'pickup'
     or not private.has_shop_access(v_task.shop_id, array['organization_owner', 'shop_manager', 'cashier']) then
    raise exception 'Tournée introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_task.status <> 'scheduled' then
    raise exception 'Seule une tournée programmée peut être affectée' using errcode = '23514';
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

  insert into public.audit_log (organization_id, shop_id, actor_user_id, actor_type, action, resource_type, resource_id, metadata)
  values (v_task.organization_id, v_task.shop_id, v_actor, 'staff', 'pickup.courier_assigned', 'logistics_task', v_task.id,
          jsonb_build_object('employee_id', p_employee_id));
  return v_task;
end;
$$;

-- 4. Départ : programmée → en route. Idempotent si déjà en route.
create or replace function public.courier_start_pickup(p_task_id uuid)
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
  if not found or v_task.kind <> 'pickup' or not private.can_act_on_pickup(v_task.shop_id, v_task.assigned_employee_id) then
    raise exception 'Tournée introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_task.status = 'en_route' then
    return v_task;
  end if;
  if v_task.status <> 'scheduled' then
    raise exception 'Seule une tournée programmée peut démarrer' using errcode = '23514';
  end if;
  if v_task.assigned_employee_id is null then
    raise exception 'Assignez un coursier avant le départ' using errcode = '23514';
  end if;

  update public.logistics_tasks
     set status = 'en_route', started_at = now(), updated_at = now()
   where id = v_task.id
   returning * into v_task;

  insert into public.audit_log (organization_id, shop_id, actor_user_id, actor_type, action, resource_type, resource_id, metadata)
  values (v_task.organization_id, v_task.shop_id, v_actor, 'staff', 'pickup.en_route', 'logistics_task', v_task.id, '{}'::jsonb);
  return v_task;
end;
$$;

-- 5. Arrivée sur place. Ne change pas le statut.
create or replace function public.courier_mark_pickup_arrived(p_task_id uuid)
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
  if not found or v_task.kind <> 'pickup' or not private.can_act_on_pickup(v_task.shop_id, v_task.assigned_employee_id) then
    raise exception 'Tournée introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_task.arrived_at is not null then
    return v_task;
  end if;
  if v_task.status <> 'en_route' then
    raise exception 'Démarrez d’abord la tournée avant de signaler l’arrivée' using errcode = '23514';
  end if;

  update public.logistics_tasks
     set arrived_at = now(), updated_at = now()
   where id = v_task.id
   returning * into v_task;

  insert into public.audit_log (organization_id, shop_id, actor_user_id, actor_type, action, resource_type, resource_id, metadata)
  values (v_task.organization_id, v_task.shop_id, v_actor, 'staff', 'pickup.arrived', 'logistics_task', v_task.id, '{}'::jsonb);
  return v_task;
end;
$$;

-- 6. Collecte : en route → terminée, avec le nombre réel de sacs.
create or replace function public.courier_complete_pickup(p_task_id uuid, p_collected_bags integer default null)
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
  if p_collected_bags is not null and (p_collected_bags < 0 or p_collected_bags > 999) then
    raise exception 'Nombre de sacs invalide' using errcode = '22023';
  end if;
  select * into v_task from public.logistics_tasks where id = p_task_id for update;
  if not found or v_task.kind <> 'pickup' or not private.can_act_on_pickup(v_task.shop_id, v_task.assigned_employee_id) then
    raise exception 'Tournée introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_task.status = 'completed' then
    return v_task;
  end if;
  if v_task.status <> 'en_route' then
    raise exception 'Démarrez d’abord la tournée avant de confirmer la collecte' using errcode = '23514';
  end if;

  update public.logistics_tasks
     set status = 'completed', collected_bags = p_collected_bags,
         completed_at = now(), updated_at = now()
   where id = v_task.id
   returning * into v_task;

  insert into public.audit_log (organization_id, shop_id, actor_user_id, actor_type, action, resource_type, resource_id, metadata)
  values (v_task.organization_id, v_task.shop_id, v_actor, 'staff', 'pickup.collected', 'logistics_task', v_task.id,
          jsonb_build_object('collected_bags', p_collected_bags));
  return v_task;
end;
$$;

-- 7. Incident : client absent, injoignable, etc. Depuis programmée ou en route.
create or replace function public.courier_fail_pickup(p_task_id uuid, p_reason text, p_notes text default null)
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
  if coalesce(p_reason, '') not in ('customer_absent', 'customer_unreachable', 'address_issue', 'payment_unavailable', 'customer_request', 'other') then
    raise exception 'Motif d’incident invalide' using errcode = '22023';
  end if;
  if length(coalesce(v_notes, '')) > 1000 then
    raise exception 'Les précisions dépassent 1000 caractères' using errcode = '22023';
  end if;
  select * into v_task from public.logistics_tasks where id = p_task_id for update;
  if not found or v_task.kind <> 'pickup' or not private.can_act_on_pickup(v_task.shop_id, v_task.assigned_employee_id) then
    raise exception 'Tournée introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_task.status not in ('scheduled', 'en_route') then
    raise exception 'Cette tournée ne peut plus être signalée' using errcode = '23514';
  end if;

  update public.logistics_tasks
     set status = 'failed', issue_reason = p_reason, issue_notes = v_notes, updated_at = now()
   where id = v_task.id
   returning * into v_task;

  insert into public.audit_log (organization_id, shop_id, actor_user_id, actor_type, action, resource_type, resource_id, metadata)
  values (v_task.organization_id, v_task.shop_id, v_actor, 'staff', 'pickup.failed', 'logistics_task', v_task.id,
          jsonb_build_object('reason', p_reason));
  return v_task;
end;
$$;

revoke all on function public.assign_pickup_task(uuid, uuid) from public, anon;
revoke all on function public.courier_start_pickup(uuid) from public, anon;
revoke all on function public.courier_mark_pickup_arrived(uuid) from public, anon;
revoke all on function public.courier_complete_pickup(uuid, integer) from public, anon;
revoke all on function public.courier_fail_pickup(uuid, text, text) from public, anon;
grant execute on function public.assign_pickup_task(uuid, uuid) to authenticated;
grant execute on function public.courier_start_pickup(uuid) to authenticated;
grant execute on function public.courier_mark_pickup_arrived(uuid) to authenticated;
grant execute on function public.courier_complete_pickup(uuid, integer) to authenticated;
grant execute on function public.courier_fail_pickup(uuid, text, text) to authenticated;
