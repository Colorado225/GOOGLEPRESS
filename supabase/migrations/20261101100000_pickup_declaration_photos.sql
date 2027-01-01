-- PressingPro CI — Ramassage sans prix : photos du comptoir et déclaration
--
-- ⚠️ Migration NON APPLIQUÉE : la production exige une validation explicite
-- de l'opérateur (voir docs/CLIENT-LINK-DEPLOYMENT.md).
--
-- Objectif : le client déclare son linge sur une grille de photos (comme au
-- comptoir) et choisit le type de prestation, SANS montant. Le pressing reçoit
-- la demande, la vérifie, puis envoie le reçu (texte) via la messagerie interne.
--
--   1. `service_catalog_items.image_url` : miniature (data URL jpeg/png/webp,
--      ≤ ~190 Ko) synchronisée depuis la photo du vêtement au comptoir.
--   2. `public.set_service_catalog_images` : met à jour les miniatures par
--      `legacy_key` (réservé au personnel habilité, comme la synchronisation).
--   3. `public.list_my_service_catalog` renvoie `image_url` (la formule client
--      et les contrôles d'accès restent identiques).
--   4. `pickup_requests.declared_items` : lignes déclarées figées à l'envoi
--      (catalogue, nom, type de prestation, quantité) — AUCUN prix.
--   5. `public.create_my_pickup_declaration` : valide les lignes contre le
--      catalogue actif de l'agence, crée la demande via la fonction GPS
--      existante (mêmes contrôles d'adresse, date, créneau, rattachement,
--      formule) puis enregistre les lignes déclarées. Pas de commande créée.

-- 1. Miniatures ------------------------------------------------------------
alter table public.service_catalog_items
  drop constraint if exists service_catalog_items_image_chk;
alter table public.service_catalog_items
  add constraint service_catalog_items_image_chk check (
    image_url is null
    or (
      char_length(image_url) <= 262144
      and image_url ~ '^data:image/(jpeg|png|webp);base64,'
    )
  );

-- 2. Mise à jour des miniatures -------------------------------------------
create or replace function public.set_service_catalog_images(
  p_shop_id uuid,
  p_images jsonb
)
returns integer
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_item jsonb;
  v_count integer := 0;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  if not private.has_shop_access(
    p_shop_id,
    array['organization_owner', 'shop_manager']
  ) then
    raise exception 'Catalogue non modifiable par votre rôle' using errcode = '42501';
  end if;
  if p_images is null
     or jsonb_typeof(p_images) <> 'array'
     or jsonb_array_length(p_images) > 2000 then
    raise exception 'Lot de photos invalide' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_images) loop
    update public.service_catalog_items
       set image_url = nullif(btrim(coalesce(v_item ->> 'image_url', '')), ''),
           updated_at = now()
     where shop_id = p_shop_id
       and legacy_key = btrim(v_item ->> 'legacy_key');
    if found then
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.set_service_catalog_images(uuid, jsonb) from public, anon;
grant execute on function public.set_service_catalog_images(uuid, jsonb) to authenticated;

-- 3. Catalogue client avec miniatures --------------------------------------
create or replace function public.list_my_service_catalog(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_shop public.shops%rowtype;
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;

  select * into v_shop from public.shops where id = p_shop_id and status = 'active';
  if not found then
    raise exception 'Agence introuvable' using errcode = '42501';
  end if;

  if not private.has_shop_access(p_shop_id) then
    if not exists (
      select 1
      from public.customer_account_links l
      where l.user_id = v_actor
        and l.organization_id = v_shop.organization_id
        and l.status = 'active'
    ) then
      raise exception 'Votre compte n’est pas rattaché à cette agence' using errcode = '42501';
    end if;
    if not private.shop_has_customer_portal(p_shop_id) then
      raise exception 'L’espace client en ligne n’est pas activé pour cette agence (formule supérieure requise)'
        using errcode = '42501';
    end if;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'legacy_key', i.legacy_key,
        'name', i.name,
        'audience_category', i.audience_category,
        'service_category', i.service_category,
        'pricing_type', i.pricing_type,
        'unit_price_xof', i.unit_price_xof,
        'unit_label', i.unit_label,
        'description', i.description,
        'image_url', i.image_url,
        'sort_order', i.sort_order
      )
      order by i.sort_order, i.name
    ),
    '[]'::jsonb
  )
    into v_result
  from public.service_catalog_items i
  where i.shop_id = p_shop_id
    and i.is_active;

  return v_result;
end;
$$;

-- 4. Lignes déclarées (sans prix) -----------------------------------------
alter table public.pickup_requests
  add column if not exists declared_items jsonb;

alter table public.pickup_requests
  drop constraint if exists pickup_requests_declared_items_chk;
alter table public.pickup_requests
  add constraint pickup_requests_declared_items_chk check (
    declared_items is null
    or (
      jsonb_typeof(declared_items) = 'array'
      and jsonb_array_length(declared_items) between 1 and 50
    )
  );

-- 5. Déclaration sans prix -------------------------------------------------
create or replace function public.create_my_pickup_declaration(
  p_shop_id uuid,
  p_customer_id uuid,
  p_items jsonb,
  p_address text,
  p_address_details text default null,
  p_requested_date date default null,
  p_requested_time_slot text default null,
  p_estimated_bags integer default null,
  p_instructions text default null,
  p_idempotency_key text default null,
  p_location_latitude double precision default null,
  p_location_longitude double precision default null,
  p_location_accuracy_m double precision default null,
  p_location_source text default null,
  p_location_recorded_at timestamptz default null
)
returns public.pickup_requests
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_item jsonb;
  v_catalog public.service_catalog_items%rowtype;
  v_quantity integer;
  v_lines jsonb := '[]'::jsonb;
  v_pickup public.pickup_requests%rowtype;
begin
  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Sélectionnez entre 1 et 50 lignes de linge' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      select * into v_catalog
      from public.service_catalog_items
      where id = (v_item ->> 'catalog_item_id')::uuid
        and shop_id = p_shop_id
        and is_active;
    exception when invalid_text_representation then
      raise exception 'Une ligne de linge est invalide' using errcode = '22023';
    end;
    if not found then
      raise exception 'Une prestation n’est plus disponible dans ce catalogue' using errcode = '22023';
    end if;

    v_quantity := coalesce((v_item ->> 'quantity')::integer, 0);
    if v_quantity not between 1 and 99 then
      raise exception 'Quantité invalide (1 à 99)' using errcode = '22023';
    end if;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'catalog_item_id', v_catalog.id,
      'name', v_catalog.name,
      'service_label', coalesce(v_catalog.description, 'Prestation'),
      'service_category', v_catalog.service_category,
      'quantity', v_quantity
    ));
  end loop;

  -- Toutes les règles de ramassage (rattachement, formule, adresse, date,
  -- créneau, GPS, idempotence) sont celles de la fonction existante.
  v_pickup := public.create_my_pickup_request(
    p_shop_id,
    p_customer_id,
    p_address,
    p_address_details,
    p_requested_date,
    p_requested_time_slot,
    p_estimated_bags,
    p_instructions,
    p_idempotency_key,
    p_location_latitude,
    p_location_longitude,
    p_location_accuracy_m,
    p_location_source,
    p_location_recorded_at
  );

  update public.pickup_requests
     set declared_items = v_lines,
         updated_at = now()
   where id = v_pickup.id
  returning * into v_pickup;

  return v_pickup;
end;
$$;

revoke all on function public.create_my_pickup_declaration(
  uuid, uuid, jsonb, text, text, date, text, integer, text, text,
  double precision, double precision, double precision, text, timestamptz
) from public, anon;
grant execute on function public.create_my_pickup_declaration(
  uuid, uuid, jsonb, text, text, date, text, integer, text, text,
  double precision, double precision, double precision, text, timestamptz
) to authenticated;
