-- Remise physique au pressing : réception et comptage du linge collecté.
--
-- Distincte de la collecte (courier_complete_pickup) : la collecte dit « linge
-- pris chez le client », la réception dit « linge compté au pressing ».
-- Pas de nouveau statut de mission : la mission reste « completed ». La réception
-- est une ligne séparée, unique par mission, jamais modifiée après coup.
--
-- Autorisation : propriétaire, gérant, caissier, atelier de la boutique.
-- Le coursier ne réceptionne pas le linge qu'il a lui-même remis.
-- Un écart entre sacs collectés et sacs comptés exige une note d'anomalie.
-- Appliquée en production le 2027-01-02 (version 20270102052941), après validation explicite.

create table if not exists public.pickup_intakes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  shop_id uuid not null,
  task_id uuid not null references public.logistics_tasks(id) on delete restrict,
  collected_bags integer,
  counted_bags integer not null check (counted_bags between 0 and 999),
  anomaly_note text check (anomaly_note is null or length(anomaly_note) <= 1000),
  received_by uuid not null,
  received_at timestamptz not null default now(),
  constraint pickup_intakes_task_uq unique (task_id),
  foreign key (organization_id, shop_id) references public.shops(organization_id, id) on delete restrict
);

alter table public.pickup_intakes enable row level security;
alter table public.pickup_intakes force row level security;
revoke all on public.pickup_intakes from anon, authenticated;
grant select on public.pickup_intakes to authenticated;

drop policy if exists pickup_intakes_select on public.pickup_intakes;
create policy pickup_intakes_select on public.pickup_intakes
for select to authenticated
using (private.has_shop_access(shop_id, array['organization_owner', 'shop_manager', 'cashier', 'workshop']));

create or replace function public.record_pickup_intake(
  p_task_id uuid,
  p_counted_bags integer,
  p_anomaly_note text default null
)
returns public.pickup_intakes
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_task public.logistics_tasks%rowtype;
  v_existing public.pickup_intakes%rowtype;
  v_note text := nullif(btrim(coalesce(p_anomaly_note, '')), '');
  v_row public.pickup_intakes%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  select * into v_task from public.logistics_tasks where id = p_task_id for update;
  if not found
     or v_task.kind <> 'pickup'
     or not private.has_shop_access(v_task.shop_id, array['organization_owner', 'shop_manager', 'cashier', 'workshop']) then
    raise exception 'Tournée introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_task.status <> 'completed' then
    raise exception 'Seule une collecte terminée peut être réceptionnée au pressing' using errcode = '23514';
  end if;
  if p_counted_bags is null or p_counted_bags < 0 or p_counted_bags > 999 then
    raise exception 'Nombre de sacs comptés invalide' using errcode = '22023';
  end if;
  if length(coalesce(v_note, '')) > 1000 then
    raise exception 'La note d’anomalie dépasse 1000 caractères' using errcode = '22023';
  end if;

  select * into v_existing from public.pickup_intakes where task_id = v_task.id;
  if found then
    if v_existing.counted_bags = p_counted_bags then
      return v_existing;
    end if;
    raise exception 'Réception déjà enregistrée avec un autre comptage' using errcode = '23505';
  end if;

  if v_task.collected_bags is not null and p_counted_bags <> v_task.collected_bags and v_note is null then
    raise exception 'Écart entre sacs collectés et comptés : précisez l’anomalie' using errcode = '22023';
  end if;

  insert into public.pickup_intakes (
    organization_id, shop_id, task_id, collected_bags, counted_bags, anomaly_note, received_by
  ) values (
    v_task.organization_id, v_task.shop_id, v_task.id, v_task.collected_bags, p_counted_bags,
    case when v_task.collected_bags is not null and p_counted_bags <> v_task.collected_bags then v_note else null end,
    v_actor
  )
  returning * into v_row;

  insert into public.audit_log (organization_id, shop_id, actor_user_id, actor_type, action, resource_type, resource_id, metadata)
  values (v_task.organization_id, v_task.shop_id, v_actor, 'staff', 'pickup.intake_recorded', 'logistics_task', v_task.id,
          jsonb_build_object('collected_bags', v_task.collected_bags, 'counted_bags', p_counted_bags));
  return v_row;
end;
$$;

revoke all on function public.record_pickup_intake(uuid, integer, text) from public, anon;
grant execute on function public.record_pickup_intake(uuid, integer, text) to authenticated;
