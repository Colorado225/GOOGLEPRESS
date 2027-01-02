-- Actions du personnel sur un ramassage serveur : reprogrammation et annulation.
--
-- Autorisation : propriétaire, gérant ou caissier de la boutique. Le coursier
-- ne peut pas reprogrammer ni annuler une tournée.
-- Règles reprises de la version locale (updateLogisticsTask / cancelLogisticsTask) :
--  - reprogrammer : refusé si la tournée est en route ou terminée ; la date doit
--    être aujourd'hui ou plus tard ; la tournée repasse « programmée ».
--  - annuler : seulement si la tournée est programmée ou en échec.
-- Chaque action est verrouillée, validée, tracée (audit_log), dans une transaction.
-- Appliquée en production le 2027-01-02 (version 20270102052929), après validation explicite.

create or replace function public.reschedule_pickup_task(
  p_task_id uuid,
  p_address text,
  p_address_details text,
  p_scheduled_date date,
  p_time_slot text,
  p_estimated_bags integer,
  p_instructions text,
  p_employee_id uuid default null
)
returns public.logistics_tasks
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_task public.logistics_tasks%rowtype;
  v_address text := btrim(coalesce(p_address, ''));
  v_details text := nullif(btrim(coalesce(p_address_details, '')), '');
  v_instructions text := nullif(btrim(coalesce(p_instructions, '')), '');
  v_employee_name text;
  v_from_status text;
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
  if v_task.status in ('en_route', 'completed') then
    raise exception 'Une tournée en route ou terminée ne peut plus être modifiée' using errcode = '23514';
  end if;
  if v_address = '' or length(v_address) > 300 then
    raise exception 'L’adresse est obligatoire (300 caractères au plus)' using errcode = '22023';
  end if;
  if p_scheduled_date is null or p_scheduled_date < current_date then
    raise exception 'Choisissez une date valide, aujourd’hui ou plus tard' using errcode = '22023';
  end if;
  if p_time_slot not in ('08:00-10:00', '10:00-12:00', '14:00-16:00', '16:00-18:00', '18:00-20:00') then
    raise exception 'Créneau horaire invalide' using errcode = '22023';
  end if;
  if p_estimated_bags is not null and (p_estimated_bags < 1 or p_estimated_bags > 99) then
    raise exception 'Nombre de sacs invalide' using errcode = '22023';
  end if;
  if length(coalesce(v_details, '')) > 1000 or length(coalesce(v_instructions, '')) > 1000 then
    raise exception 'Les précisions dépassent 1000 caractères' using errcode = '22023';
  end if;

  if p_employee_id is not null then
    select e.full_name into v_employee_name
    from public.employees e
    where e.id = p_employee_id
      and e.organization_id = v_task.organization_id
      and e.shop_id = v_task.shop_id
      and e.status = 'active';
    if v_employee_name is null then
      raise exception 'Coursier introuvable ou inactif pour cette boutique' using errcode = '23514';
    end if;
  end if;

  v_from_status := v_task.status;

  update public.logistics_tasks
     set address = v_address,
         address_details = v_details,
         scheduled_date = p_scheduled_date,
         time_slot = p_time_slot,
         estimated_bags = p_estimated_bags,
         instructions = v_instructions,
         assigned_employee_id = coalesce(p_employee_id, assigned_employee_id),
         assigned_employee_name_snapshot = coalesce(v_employee_name, assigned_employee_name_snapshot),
         status = 'scheduled',
         started_at = null,
         arrived_at = null,
         completed_at = null,
         issue_reason = null,
         issue_notes = null,
         updated_at = now()
   where id = v_task.id
   returning * into v_task;

  insert into public.audit_log (organization_id, shop_id, actor_user_id, actor_type, action, resource_type, resource_id, metadata)
  values (v_task.organization_id, v_task.shop_id, v_actor, 'staff', 'pickup.rescheduled', 'logistics_task', v_task.id,
          jsonb_build_object('from_status', v_from_status, 'scheduled_date', p_scheduled_date, 'time_slot', p_time_slot));
  return v_task;
end;
$$;

create or replace function public.cancel_pickup_task(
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
  if coalesce(p_reason, '') not in ('customer_absent', 'customer_unreachable', 'address_issue', 'payment_unavailable', 'customer_request', 'other') then
    raise exception 'Motif d’incident invalide' using errcode = '22023';
  end if;
  if length(coalesce(v_notes, '')) > 1000 then
    raise exception 'Les précisions dépassent 1000 caractères' using errcode = '22023';
  end if;
  select * into v_task from public.logistics_tasks where id = p_task_id for update;
  if not found
     or v_task.kind <> 'pickup'
     or not private.has_shop_access(v_task.shop_id, array['organization_owner', 'shop_manager', 'cashier']) then
    raise exception 'Tournée introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_task.status not in ('scheduled', 'failed') then
    raise exception 'Seule une tournée programmée ou en échec peut être annulée' using errcode = '23514';
  end if;

  update public.logistics_tasks
     set status = 'cancelled',
         issue_reason = p_reason,
         issue_notes = v_notes,
         completed_at = null,
         updated_at = now()
   where id = v_task.id
   returning * into v_task;

  insert into public.audit_log (organization_id, shop_id, actor_user_id, actor_type, action, resource_type, resource_id, metadata)
  values (v_task.organization_id, v_task.shop_id, v_actor, 'staff', 'pickup.cancelled', 'logistics_task', v_task.id,
          jsonb_build_object('reason', p_reason));
  return v_task;
end;
$$;

revoke all on function public.reschedule_pickup_task(uuid, text, text, date, text, integer, text, uuid) from public, anon;
revoke all on function public.cancel_pickup_task(uuid, text, text) from public, anon;
grant execute on function public.reschedule_pickup_task(uuid, text, text, date, text, integer, text, uuid) to authenticated;
grant execute on function public.cancel_pickup_task(uuid, text, text) to authenticated;
