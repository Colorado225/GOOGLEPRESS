-- Synchronisation du personnel : chaque fiche enregistrée dans l'application
-- est envoyée au serveur (table employees), identifiée par son identifiant
-- local stable (employees.legacy_id, unique par boutique).
--
-- Autorisation : propriétaire ou gérant de la boutique uniquement.
-- Idempotente : rejouer le même identifiant local met à jour la même fiche.
--
-- APPLIQUÉE EN PRODUCTION le 2027-01-02 : registre 20270102045346 staff_roster_sync.

create or replace function public.sync_employee_roster(
  p_shop_id uuid,
  p_local_id text,
  p_full_name text,
  p_phone text default null,
  p_position text default null,
  p_status text default 'active',
  p_hired_on date default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_org uuid;
  v_id uuid;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_position text := btrim(coalesce(p_position, ''));
  v_local text := btrim(coalesce(p_local_id, ''));
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  if not private.has_shop_access(p_shop_id, array['organization_owner', 'shop_manager']) then
    raise exception 'Accès refusé : réservé au propriétaire ou au gérant' using errcode = '42501';
  end if;
  if v_local = '' or length(v_local) > 120 then
    raise exception 'Identifiant local invalide' using errcode = '22023';
  end if;
  if length(v_name) < 1 or length(v_name) > 160 then
    raise exception 'Le nom doit comporter de 1 à 160 caractères' using errcode = '22023';
  end if;
  if length(v_position) < 1 or length(v_position) > 120 then
    raise exception 'Le poste doit comporter de 1 à 120 caractères' using errcode = '22023';
  end if;
  if p_status not in ('active', 'inactive', 'leave') then
    raise exception 'Statut d’employé invalide' using errcode = '22023';
  end if;

  select organization_id into v_org from public.shops where id = p_shop_id;
  if v_org is null then
    raise exception 'Boutique introuvable' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(hashtextextended(p_shop_id::text || ':' || v_local, 0));

  select id into v_id
  from public.employees
  where shop_id = p_shop_id and legacy_id = v_local;

  if v_id is null then
    insert into public.employees (
      organization_id, shop_id, legacy_id, full_name, phone_display, position, status, hired_on, notes
    ) values (
      v_org, p_shop_id, v_local, v_name, nullif(btrim(coalesce(p_phone, '')), ''),
      v_position, p_status, p_hired_on, nullif(btrim(coalesce(p_notes, '')), '')
    )
    returning id into v_id;
  else
    update public.employees
       set full_name = v_name,
           phone_display = nullif(btrim(coalesce(p_phone, '')), ''),
           position = v_position,
           status = p_status,
           hired_on = p_hired_on,
           notes = nullif(btrim(coalesce(p_notes, '')), ''),
           updated_at = now()
     where id = v_id;
  end if;

  return v_id;
end;
$$;

revoke all on function public.sync_employee_roster(uuid, text, text, text, text, text, date, text) from public, anon;
grant execute on function public.sync_employee_roster(uuid, text, text, text, text, text, date, text) to authenticated;
