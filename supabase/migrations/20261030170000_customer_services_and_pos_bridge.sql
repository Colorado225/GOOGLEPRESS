-- PressingPro CI — Espace client : commandes déclarées, ramassages à domicile,
-- catalogue synchronisé, notifications de suivi et remise comptoir serveur.
--
-- Contexte (audit du 2027-01-01) : le comptoir persistait ses commandes dans
-- l'instantané local (`workspace_snapshots`) sans jamais appeler
-- `public.create_order`, le catalogue normalisé n'était alimenté que par le
-- semis d'onboarding, et l'espace client ne pouvait ni déclarer de commande
-- ni demander un ramassage. Cette migration additive branche les trois
-- parcours sur les tables normalisées existantes :
--
--   1. `private.create_order_internal` : le corps actuel de `create_order`
--      (20261029160000, commandes mixtes Normal/Express), inchangé dans ses
--      calculs, reçoit le type d'acteur en paramètre explicite. `create_order`
--      (comptoir staff) et `create_customer_order` (espace client lié,
--      formule `customer_portal` requise) sont deux wrappers minces.
--   2. `public.sync_service_catalog` : pousse les lignes construites depuis
--      les Paramètres (`pressing:...` / `bf:...`) vers
--      `public.service_catalog_items`, sans toucher les lignes manuelles.
--   3. `public.list_my_service_catalog`, `public.create_my_pickup_request`,
--      `public.cancel_my_pickup_request`, `public.review_pickup_request` :
--      l'espace client déclare et suit ses demandes ; le comptoir les relit.
--   4. Notifications in-app `order` / `pickup_request` : le dispatch existant
--      de `customer_link_request` est généralisé (même outbox, même honnêteté
--      sur le push sans worker externe).
--   5. `public.mark_order_delivered` : la remise finale, jusqu'ici réservée à
--      un encaissement déclaratif navigateur, est une RPC qui exige une
--      commande soldée.
--
-- Aucune migration déjà appliquée n'est modifiée. Aucune nouvelle table.
-- Ne pas déployer en production sans validation explicite.

-- ---------------------------------------------------------------------------
-- 0. Origine `customer_portal` et garde-fou de formule
-- ---------------------------------------------------------------------------

do $$
declare
  v_constraint text;
begin
  select conname
    into v_constraint
  from pg_constraint
  where conrelid = 'public.orders'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%origin%'
    and pg_get_constraintdef(oid) ilike '%home_pickup%';
  if v_constraint is not null then
    execute format('alter table public.orders drop constraint %I', v_constraint);
  end if;
end;
$$;

alter table public.orders
  add constraint orders_origin_portal_check
  check (origin in ('counter', 'home_pickup', 'customer_portal'));

create or replace function private.shop_has_customer_portal(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = private, pg_catalog
as $$
  select coalesce(
    (
      select po.modules @> array['customer_portal']
      from public.platform_plan_offers po
      where po.plan = private.effective_plan(p_shop_id)
    ),
    private.effective_plan(p_shop_id) in ('pro', 'business')
  );
$$;

revoke all on function private.shop_has_customer_portal(uuid)
  from public, anon, authenticated;
grant execute on function private.shop_has_customer_portal(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 1. Cœur de création de commande (repris de 20261029160000) + wrappers
-- ---------------------------------------------------------------------------

create or replace function private.create_order_internal(
  p_shop_id uuid,
  p_customer_id uuid,
  p_lines jsonb,
  p_promised_at timestamptz,
  p_idempotency_key text,
  p_service_category text default 'pressing',
  p_pickup_option text default 'standard',
  p_discount_percent numeric default null,
  p_collection_fee_xof bigint default null,
  p_delivery_fee_xof bigint default null,
  p_notes text default null,
  p_origin text default 'counter',
  p_fulfillment_method text default 'counter_pickup',
  p_collection_address text default null,
  p_collection_address_details text default null,
  p_collection_date date default null,
  p_collection_time_slot text default null,
  p_delivery_address text default null,
  p_delivery_address_details text default null,
  p_delivery_date date default null,
  p_delivery_time_slot text default null,
  p_actor_type text default null,
  p_actor_user_id uuid default null
)
returns public.orders
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := p_actor_user_id;
  v_idempotency_key text := btrim(coalesce(p_idempotency_key, ''));
  v_shop public.shops%rowtype;
  v_organization public.organizations%rowtype;
  v_customer public.customers%rowtype;
  v_settings public.shop_settings%rowtype;
  v_existing public.orders%rowtype;
  v_created public.orders%rowtype;
  v_line jsonb;
  v_catalog public.service_catalog_items%rowtype;
  v_catalog_ref text;
  v_legacy_key text;
  v_quantity numeric;
  v_line_subtotal bigint;
  v_canonical_lines jsonb := '[]'::jsonb;
  v_subtotal_xof bigint := 0;
  v_discount_percent numeric;
  v_discount_xof bigint := 0;
  v_express_fee_xof bigint := 0;
  v_collection_fee_xof bigint := 0;
  v_delivery_fee_xof bigint := 0;
  v_total_xof bigint := 0;
  v_color text;
  v_service_type text;
  v_is_express boolean;
  v_has_express boolean := false;
  v_collection_parts integer := 0;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise pour créer une commande'
      using errcode = '42501';
  end if;

  if length(v_idempotency_key) not between 8 and 120 then
    raise exception 'La clé d’idempotence doit contenir entre 8 et 120 caractères'
      using errcode = '22023';
  end if;

  if p_promised_at is null then
    raise exception 'La date promise est requise'
      using errcode = '22023';
  end if;

  if coalesce(p_service_category, '') not in ('pressing', 'blanchisserie') then
    raise exception 'Catégorie de service invalide'
      using errcode = '22023';
  end if;

  if coalesce(p_pickup_option, '') not in ('standard', 'express', 'delayed') then
    raise exception 'Option de délai invalide'
      using errcode = '22023';
  end if;

  if coalesce(p_origin, '') not in ('counter', 'home_pickup', 'customer_portal') then
    raise exception 'Origine de commande invalide'
      using errcode = '22023';
  end if;

  if coalesce(p_fulfillment_method, '') not in ('counter_pickup', 'home_delivery') then
    raise exception 'Mode de restitution invalide'
      using errcode = '22023';
  end if;

  if length(coalesce(p_notes, '')) > 2000
     or length(coalesce(p_collection_address, '')) > 500
     or length(coalesce(p_collection_address_details, '')) > 500
     or length(coalesce(p_delivery_address, '')) > 500
     or length(coalesce(p_delivery_address_details, '')) > 500 then
    raise exception 'Un champ texte de la commande dépasse la longueur autorisée'
      using errcode = '22023';
  end if;

  -- Commande déclarée depuis l'espace client : soit un dépôt au comptoir
  -- (aucune information de ramassage), soit un ramassage complet à domicile.
  if p_origin = 'customer_portal' then
    if p_actor_type is distinct from 'customer' then
      raise exception 'Cette origine est réservée aux commandes de l’espace client'
        using errcode = '42501';
    end if;
    v_collection_parts :=
      (case when nullif(btrim(coalesce(p_collection_address, '')), '') is not null then 1 else 0 end)
      + (case when p_collection_date is not null then 1 else 0 end)
      + (case when p_collection_time_slot is not null then 1 else 0 end);
    if v_collection_parts not in (0, 3) then
      raise exception 'Un ramassage à domicile doit indiquer adresse, date et créneau complets'
        using errcode = '22023';
    end if;
    if v_collection_parts = 3 and p_collection_date < current_date then
      raise exception 'La date de ramassage doit être aujourd’hui ou plus tard'
        using errcode = '22023';
    end if;
  end if;

  if p_origin = 'home_pickup' and (
    nullif(btrim(coalesce(p_collection_address, '')), '') is null
    or p_collection_date is null
    or p_collection_time_slot is null
  ) then
    raise exception 'Adresse, date et créneau de ramassage sont requis'
      using errcode = '22023';
  end if;

  if p_origin = 'counter' and (
    nullif(btrim(coalesce(p_collection_address, '')), '') is not null
    or nullif(btrim(coalesce(p_collection_address_details, '')), '') is not null
    or p_collection_date is not null
    or p_collection_time_slot is not null
  ) then
    raise exception 'Les informations de ramassage sont incompatibles avec un dépôt au comptoir'
      using errcode = '22023';
  end if;

  if p_fulfillment_method = 'home_delivery' and (
    nullif(btrim(coalesce(p_delivery_address, '')), '') is null
    or p_delivery_date is null
    or p_delivery_time_slot is null
  ) then
    raise exception 'Adresse, date et créneau de livraison sont requis'
      using errcode = '22023';
  end if;

  if p_fulfillment_method = 'counter_pickup' and (
    nullif(btrim(coalesce(p_delivery_address, '')), '') is not null
    or nullif(btrim(coalesce(p_delivery_address_details, '')), '') is not null
    or p_delivery_date is not null
    or p_delivery_time_slot is not null
  ) then
    raise exception 'Les informations de livraison sont incompatibles avec un retrait au comptoir'
      using errcode = '22023';
  end if;

  if p_lines is null
     or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'La commande doit contenir entre 1 et 200 lignes'
      using errcode = '22023';
  end if;

  if p_collection_fee_xof is not null and p_collection_fee_xof < 0 then
    raise exception 'Les frais de ramassage ne peuvent pas être négatifs'
      using errcode = '22023';
  end if;

  if p_delivery_fee_xof is not null and p_delivery_fee_xof < 0 then
    raise exception 'Les frais de livraison ne peuvent pas être négatifs'
      using errcode = '22023';
  end if;

  if p_discount_percent is not null
     and (
       p_discount_percent::text = 'NaN'
       or p_discount_percent < 0
       or p_discount_percent > 100
     ) then
    raise exception 'La remise doit être comprise entre 0 et 100 pour cent'
      using errcode = '22023';
  end if;

  select *
    into v_shop
  from public.shops
  where id = p_shop_id;

  if not found then
    raise exception 'Agence introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  if p_actor_type = 'customer' then
    -- Espace client : la fiche visée doit être activement liée au compte
    -- connecté, dans l'organisation de l'agence, et la formule de l'agence
    -- doit ouvrir le module `customer_portal` (essai Pro inclus).
    if not exists (
      select 1
      from public.customer_account_links l
      where l.user_id = v_actor
        and l.customer_id = p_customer_id
        and l.organization_id = v_shop.organization_id
        and l.status = 'active'
    ) then
      raise exception 'Fiche cliente introuvable ou non rattachée à votre compte'
        using errcode = '42501';
    end if;
    if not private.shop_has_customer_portal(p_shop_id) then
      raise exception 'L’espace client en ligne n’est pas activé pour cette agence (formule supérieure requise)'
        using errcode = '42501';
    end if;
  elsif p_actor_type = 'staff' then
    if not private.has_shop_access(
      p_shop_id,
      array['organization_owner', 'shop_manager', 'cashier']
    ) then
      raise exception 'Agence introuvable ou inaccessible'
        using errcode = '42501';
    end if;
  else
    raise exception 'Type d’acteur de création de commande invalide'
      using errcode = '22023';
  end if;

  select *
    into v_organization
  from public.organizations
  where id = v_shop.organization_id;

  if v_shop.status <> 'active' or v_organization.status <> 'active' then
    raise exception 'Cette agence ne peut pas recevoir de nouvelle commande'
      using errcode = '23514';
  end if;

  -- Sérialise uniquement les tentatives portant la même clé dans cette
  -- agence. La contrainte unique reste la garantie finale en base.
  perform pg_advisory_xact_lock(
    hashtext('pressingpro:create_order:' || p_shop_id::text || ':' || v_idempotency_key)
  );

  select *
    into v_customer
  from public.customers
  where id = p_customer_id
    and organization_id = v_shop.organization_id;

  if not found then
    raise exception 'Cliente introuvable dans cette organisation'
      using errcode = '23503';
  end if;

  select *
    into v_settings
  from public.shop_settings
  where shop_id = p_shop_id;

  for v_line in
    select value from jsonb_array_elements(p_lines) as item(value)
  loop
    if jsonb_typeof(v_line) <> 'object' then
      raise exception 'Chaque ligne de commande doit être un objet'
        using errcode = '22023';
    end if;

    v_catalog_ref := nullif(btrim(coalesce(
      v_line ->> 'catalog_item_id',
      v_line ->> 'catalogItemId',
      ''
    )), '');
    v_legacy_key := nullif(btrim(coalesce(
      v_line ->> 'legacy_key',
      v_line ->> 'legacyKey',
      v_line ->> 'clothingItemId',
      v_line ->> 'itemId',
      ''
    )), '');

    if jsonb_typeof(v_line -> 'quantity') is distinct from 'number' then
      raise exception 'Chaque ligne doit contenir une quantité numérique'
        using errcode = '22023';
    end if;

    v_quantity := (v_line ->> 'quantity')::numeric;
    if v_quantity::text = 'NaN' or v_quantity <= 0 or v_quantity > 10000 then
      raise exception 'Quantité de commande invalide'
        using errcode = '22023';
    end if;

    if v_catalog_ref is not null then
      if v_catalog_ref !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
        raise exception 'Référence catalogue invalide'
          using errcode = '22023';
      end if;

      select *
        into v_catalog
      from public.service_catalog_items
      where shop_id = p_shop_id
        and is_active
        and id = v_catalog_ref::uuid;

      if found
         and v_legacy_key is not null
         and v_catalog.legacy_key is distinct from v_legacy_key then
        raise exception 'Les références catalogue d’une ligne sont incohérentes'
          using errcode = '22023';
      end if;
    elsif v_legacy_key is not null then
      select *
        into v_catalog
      from public.service_catalog_items
      where shop_id = p_shop_id
        and is_active
        and legacy_key = v_legacy_key;
    else
      raise exception 'Chaque ligne doit référencer une prestation du catalogue'
        using errcode = '22023';
    end if;

    if not found then
      raise exception 'Prestation absente ou inactive dans le catalogue de cette agence'
        using errcode = '23503';
    end if;

    if v_catalog.service_category not in (p_service_category, 'both') then
      raise exception 'Une prestation ne correspond pas à la catégorie de la commande'
        using errcode = '22023';
    end if;

    if v_catalog.pricing_type = 'unit' and v_quantity <> trunc(v_quantity) then
      raise exception 'Une prestation à la pièce exige une quantité entière'
        using errcode = '22023';
    end if;

    v_color := nullif(btrim(coalesce(v_line ->> 'color', '')), '');
    v_service_type := nullif(btrim(coalesce(
      v_line ->> 'service_type',
      v_line ->> 'serviceType',
      ''
    )), '');
    if length(coalesce(v_color, '')) > 80 or length(coalesce(v_service_type, '')) > 80 then
      raise exception 'Une précision de ligne dépasse 80 caractères'
        using errcode = '22023';
    end if;

    -- Le drapeau doit être un booléen (ou absent/null pour le comportement
    -- historique). Aucun montant Express n'est accepté depuis le navigateur.
    if coalesce(jsonb_typeof(v_line -> 'isExpress'), 'null') not in ('boolean', 'null') then
      raise exception 'Le délai Express d’une ligne doit être un booléen'
        using errcode = '22023';
    end if;
    v_is_express := case
      when jsonb_typeof(v_line -> 'isExpress') = 'boolean'
        then (v_line ->> 'isExpress')::boolean
      else p_pickup_option = 'express'
    end;
    v_has_express := v_has_express or v_is_express;

    v_line_subtotal := round(v_catalog.unit_price_xof * v_quantity)::bigint;
    v_subtotal_xof := v_subtotal_xof + v_line_subtotal;
    v_express_fee_xof := v_express_fee_xof + case
      when v_is_express then v_line_subtotal
      else 0
    end;
    v_canonical_lines := v_canonical_lines || jsonb_build_array(
      jsonb_build_object(
        'catalogItemId', v_catalog.id,
        'legacyKey', v_catalog.legacy_key,
        'name', v_catalog.name,
        'quantity', v_quantity,
        'unitPrice', v_catalog.unit_price_xof,
        'subtotal', v_line_subtotal,
        'pricingType', v_catalog.pricing_type,
        'color', v_color,
        'serviceType', v_service_type,
        'isExpress', v_is_express
      )
    );
  end loop;

  -- v_express_fee_xof a été accumulé ligne par ligne ci-dessus.
  v_discount_percent := coalesce(p_discount_percent, v_customer.loyalty_discount_percent, 0);
  if v_discount_percent::text = 'NaN'
     or v_discount_percent < 0
     or v_discount_percent > 100 then
    raise exception 'La remise fidélité enregistrée est invalide'
      using errcode = '22023';
  end if;
  v_discount_xof := least(
    v_subtotal_xof,
    round(v_subtotal_xof * v_discount_percent / 100)::bigint
  );

  v_collection_fee_xof := coalesce(
    p_collection_fee_xof,
    case when p_origin = 'home_pickup'
          or (p_origin = 'customer_portal' and p_collection_date is not null)
      then coalesce(v_settings.pickup_fee_xof, 0) else 0 end
  );
  v_delivery_fee_xof := coalesce(
    p_delivery_fee_xof,
    case
      when p_fulfillment_method = 'home_delivery'
        then coalesce(v_settings.delivery_fee_xof, 0)
      else 0
    end
  );
  v_total_xof := greatest(
    0,
    v_subtotal_xof
      + v_express_fee_xof
      + v_collection_fee_xof
      + v_delivery_fee_xof
      - v_discount_xof
  );

  select *
    into v_existing
  from public.orders
  where shop_id = p_shop_id
    and idempotency_key = v_idempotency_key;

  if found then
    if v_existing.customer_id <> p_customer_id
       or v_existing.lines <> v_canonical_lines
       or v_existing.subtotal_xof <> v_subtotal_xof
       or v_existing.service_fees_xof <> v_express_fee_xof
       or v_existing.collection_fee_xof <> v_collection_fee_xof
       or v_existing.delivery_fee_xof <> v_delivery_fee_xof
       or v_existing.discount_xof <> v_discount_xof
       or v_existing.total_xof <> v_total_xof
       or v_existing.promised_at <> p_promised_at
       or v_existing.service_category <> p_service_category
       or v_existing.origin <> p_origin
       or v_existing.fulfillment_method <> p_fulfillment_method
       or v_existing.is_urgent <> v_has_express
       or v_existing.notes is distinct from nullif(btrim(coalesce(p_notes, '')), '')
       or v_existing.collection_address_snapshot is distinct from nullif(btrim(coalesce(p_collection_address, '')), '')
       or v_existing.collection_address_details_snapshot is distinct from nullif(btrim(coalesce(p_collection_address_details, '')), '')
       or v_existing.collection_date is distinct from p_collection_date
       or v_existing.collection_time_slot is distinct from p_collection_time_slot
       or v_existing.delivery_address_snapshot is distinct from nullif(btrim(coalesce(p_delivery_address, '')), '')
       or v_existing.delivery_address_details_snapshot is distinct from nullif(btrim(coalesce(p_delivery_address_details, '')), '')
       or v_existing.delivery_date is distinct from p_delivery_date
       or v_existing.delivery_time_slot is distinct from p_delivery_time_slot then
      raise exception 'Cette clé d’idempotence correspond déjà à une autre commande'
        using errcode = '23505';
    end if;
    return v_existing;
  end if;

  insert into public.orders (
    organization_id,
    shop_id,
    customer_id,
    idempotency_key,
    service_category,
    customer_name_snapshot,
    customer_phone_snapshot,
    customer_address_snapshot,
    lines,
    subtotal_xof,
    service_fees_xof,
    collection_fee_xof,
    delivery_fee_xof,
    discount_xof,
    total_xof,
    deposit_paid_xof,
    payment_method,
    promised_at,
    notes,
    is_urgent,
    origin,
    fulfillment_method,
    collection_address_snapshot,
    collection_address_details_snapshot,
    collection_date,
    collection_time_slot,
    delivery_address_snapshot,
    delivery_address_details_snapshot,
    delivery_date,
    delivery_time_slot,
    created_by
  ) values (
    v_shop.organization_id,
    p_shop_id,
    p_customer_id,
    v_idempotency_key,
    p_service_category,
    v_customer.full_name,
    v_customer.phone_display,
    v_customer.address,
    v_canonical_lines,
    v_subtotal_xof,
    v_express_fee_xof,
    v_collection_fee_xof,
    v_delivery_fee_xof,
    v_discount_xof,
    v_total_xof,
    0,
    null,
    p_promised_at,
    nullif(btrim(coalesce(p_notes, '')), ''),
    v_has_express,
    p_origin,
    p_fulfillment_method,
    nullif(btrim(coalesce(p_collection_address, '')), ''),
    nullif(btrim(coalesce(p_collection_address_details, '')), ''),
    p_collection_date,
    p_collection_time_slot,
    nullif(btrim(coalesce(p_delivery_address, '')), ''),
    nullif(btrim(coalesce(p_delivery_address_details, '')), ''),
    p_delivery_date,
    p_delivery_time_slot,
    v_actor
  )
  returning * into v_created;

  perform private.recalculate_customer_order_aggregates(p_customer_id);

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_created.organization_id,
    v_created.shop_id,
    v_actor,
    p_actor_type,
    'order.created',
    'order',
    v_created.id,
    jsonb_build_object(
      'ticket_label', v_created.ticket_label,
      'total_xof', v_created.total_xof,
      'discount_percent', v_discount_percent,
      'idempotency_key', v_idempotency_key
    )
  );

  return v_created;
end;
$$;

revoke all on function private.create_order_internal(
  uuid, uuid, jsonb, timestamptz, text, text, text, numeric, bigint, bigint,
  text, text, text, text, text, date, text, text, text, date, text, text, uuid
) from public, anon, authenticated;
grant execute on function private.create_order_internal(
  uuid, uuid, jsonb, timestamptz, text, text, text, numeric, bigint, bigint,
  text, text, text, text, text, date, text, text, text, date, text, text, uuid
) to service_role;

-- Wrapper comptoir staff : signature et droits historiques inchangés.
create or replace function public.create_order(
  p_shop_id uuid,
  p_customer_id uuid,
  p_lines jsonb,
  p_promised_at timestamptz,
  p_idempotency_key text,
  p_service_category text default 'pressing',
  p_pickup_option text default 'standard',
  p_discount_percent numeric default null,
  p_collection_fee_xof bigint default null,
  p_delivery_fee_xof bigint default null,
  p_notes text default null,
  p_origin text default 'counter',
  p_fulfillment_method text default 'counter_pickup',
  p_collection_address text default null,
  p_collection_address_details text default null,
  p_collection_date date default null,
  p_collection_time_slot text default null,
  p_delivery_address text default null,
  p_delivery_address_details text default null,
  p_delivery_date date default null,
  p_delivery_time_slot text default null

)
returns public.orders
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
begin
  if auth.uid() is null then
    raise exception 'Session authentifiée requise pour créer une commande'
      using errcode = '42501';
  end if;
  return private.create_order_internal(
    p_shop_id,
    p_customer_id,
    p_lines,
    p_promised_at,
    p_idempotency_key,
    p_service_category,
    p_pickup_option,
    p_discount_percent,
    p_collection_fee_xof,
    p_delivery_fee_xof,
    p_notes,
    p_origin,
    p_fulfillment_method,
    p_collection_address,
    p_collection_address_details,
    p_collection_date,
    p_collection_time_slot,
    p_delivery_address,
    p_delivery_address_details,
    p_delivery_date,
    p_delivery_time_slot,
    'staff',
    auth.uid()
  );
end;
$$;

revoke all on function public.create_order(
  uuid, uuid, jsonb, timestamptz, text, text, text, numeric, bigint, bigint,
  text, text, text, text, text, date, text, text, text, date, text
) from public, anon;
grant execute on function public.create_order(
  uuid, uuid, jsonb, timestamptz, text, text, text, numeric, bigint, bigint,
  text, text, text, text, text, date, text, text, text, date, text
) to authenticated;

-- Déclaration de commande depuis l'espace client : ni remise ni frais ne sont
-- acceptés du navigateur ; la remise fidélité et les frais d'agence sont
-- ceux déjà enregistrés côté serveur.
create or replace function public.create_customer_order(
  p_shop_id uuid,
  p_customer_id uuid,
  p_lines jsonb,
  p_promised_at timestamptz,
  p_idempotency_key text,
  p_service_category text default 'pressing',
  p_pickup_option text default 'standard',
  p_notes text default null,
  p_origin text default 'customer_portal',
  p_fulfillment_method text default 'counter_pickup',
  p_collection_address text default null,
  p_collection_address_details text default null,
  p_collection_date date default null,
  p_collection_time_slot text default null,
  p_delivery_address text default null,
  p_delivery_address_details text default null,
  p_delivery_date date default null,
  p_delivery_time_slot text default null
)
returns public.orders
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
begin
  if auth.uid() is null then
    raise exception 'Session authentifiée requise pour déclarer une commande'
      using errcode = '42501';
  end if;
  if coalesce(p_origin, '') <> 'customer_portal' then
    raise exception 'Une commande déclarée en ligne porte l’origine espace client'
      using errcode = '22023';
  end if;
  return private.create_order_internal(
    p_shop_id,
    p_customer_id,
    p_lines,
    p_promised_at,
    p_idempotency_key,
    p_service_category,
    p_pickup_option,
    null,
    null,
    null,
    p_notes,
    p_origin,
    p_fulfillment_method,
    p_collection_address,
    p_collection_address_details,
    p_collection_date,
    p_collection_time_slot,
    p_delivery_address,
    p_delivery_address_details,
    p_delivery_date,
    p_delivery_time_slot,
    'customer',
    auth.uid()
  );
end;
$$;

revoke all on function public.create_customer_order(
  uuid, uuid, jsonb, timestamptz, text, text, text, text, text, text, text, text,
  date, text, text, text, date, text
) from public, anon;
grant execute on function public.create_customer_order(
  uuid, uuid, jsonb, timestamptz, text, text, text, text, text, text, text, text,
  date, text, text, text, date, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Catalogue normalisé alimenté depuis les Paramètres du pressing
-- ---------------------------------------------------------------------------
--
-- Les constructeurs TypeScript (`buildPressingCatalogEntries`,
-- `buildBlanchisserieCatalogEntries`) produisent des lignes à clé stable
-- (`pressing:<prestation>:<article>`, `bf:<prestation>:<suffixe>`). Cette RPC
-- les upsert dans `service_catalog_items` et désactive uniquement les lignes
-- de ces namespaces (et le semis d'onboarding `c1`…/`b11`) absentes du lot :
-- une ligne créée manuellement en base avec une autre clé n'est jamais
-- touchée, et un prix retiré dans les Paramètres disparaît bien de la vente.

create or replace function public.sync_service_catalog(
  p_shop_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_shop public.shops%rowtype;
  v_organization public.organizations%rowtype;
  v_item jsonb;
  v_synced integer := 0;
  v_deactivated integer := 0;
  v_keys text[];
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise pour synchroniser le catalogue'
      using errcode = '42501';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 2000 then
    raise exception 'Le lot de catalogue doit contenir entre 1 et 2000 lignes'
      using errcode = '22023';
  end if;

  select * into v_shop from public.shops where id = p_shop_id;
  if not found
     or not private.has_shop_access(
       p_shop_id,
       array['organization_owner', 'shop_manager']
     ) then
    raise exception 'Agence introuvable ou catalogue non modifiable par votre rôle'
      using errcode = '42501';
  end if;

  select * into v_organization
  from public.organizations
  where id = v_shop.organization_id;
  if v_shop.status <> 'active' or v_organization.status <> 'active' then
    raise exception 'Cette agence ne peut pas recevoir de catalogue'
      using errcode = '23514';
  end if;

  select array_agg(distinct nullif(btrim(item ->> 'legacy_key'), '')) filter (where item ->> 'legacy_key' is not null)
    into v_keys
  from jsonb_array_elements(p_items) as item;
  if v_keys is null
     or array_length(v_keys, 1) <> jsonb_array_length(p_items)
     or exists (
       select 1
       from jsonb_array_elements(p_items) as item
       where jsonb_typeof(item) <> 'object'
          or nullif(btrim(coalesce(item ->> 'legacy_key', '')), '') is null
          or length(btrim(item ->> 'legacy_key')) > 160
     ) then
    raise exception 'Chaque ligne de catalogue doit porter une clé stable unique'
      using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) as item(value)
  loop
    if coalesce(v_item ->> 'service_category', '') not in ('pressing', 'blanchisserie', 'both')
       or coalesce(v_item ->> 'pricing_type', '') not in ('unit', 'kilo')
       or nullif(btrim(coalesce(v_item ->> 'name', '')), '') is null
       or length(btrim(v_item ->> 'name')) > 160
       or jsonb_typeof(v_item -> 'unit_price_xof') is distinct from 'number'
       or (v_item ->> 'unit_price_xof')::numeric <> trunc((v_item ->> 'unit_price_xof')::numeric)
       or (v_item ->> 'unit_price_xof')::numeric < 0
       or (v_item ->> 'unit_price_xof')::numeric > 100000000
       or coalesce(nullif(btrim(coalesce(v_item ->> 'audience_category', '')), ''), 'all') not in ('all', 'men', 'women', 'home', 'pro')
       or length(coalesce(v_item ->> 'unit_label', '')) > 40
       or length(coalesce(v_item ->> 'description', '')) > 500
       or (v_item -> 'sort_order' is not null
           and jsonb_typeof(v_item -> 'sort_order') is distinct from 'number') then
      raise exception 'Une ligne de catalogue est invalide : %', v_item ->> 'legacy_key'
        using errcode = '22023';
    end if;

    insert into public.service_catalog_items (
      organization_id, shop_id, legacy_key, name, audience_category,
      service_category, pricing_type, unit_price_xof, unit_label,
      description, is_active, sort_order
    ) values (
      v_shop.organization_id,
      p_shop_id,
      btrim(v_item ->> 'legacy_key'),
      btrim(v_item ->> 'name'),
      coalesce(nullif(btrim(coalesce(v_item ->> 'audience_category', '')), ''), 'all'),
      v_item ->> 'service_category',
      v_item ->> 'pricing_type',
      (v_item ->> 'unit_price_xof')::bigint,
      nullif(btrim(coalesce(v_item ->> 'unit_label', '')), ''),
      nullif(btrim(coalesce(v_item ->> 'description', '')), ''),
      true,
      coalesce((v_item ->> 'sort_order')::integer, 0)
    )
    on conflict (shop_id, legacy_key) where legacy_key is not null
    do update set
      name = excluded.name,
      audience_category = excluded.audience_category,
      service_category = excluded.service_category,
      pricing_type = excluded.pricing_type,
      unit_price_xof = excluded.unit_price_xof,
      unit_label = excluded.unit_label,
      description = excluded.description,
      is_active = true,
      sort_order = excluded.sort_order,
      updated_at = now();
    v_synced := v_synced + 1;
  end loop;

  with deactivated as (
    update public.service_catalog_items
       set is_active = false, updated_at = now()
     where shop_id = p_shop_id
       and is_active
       and legacy_key is not null
       and not (legacy_key = any (v_keys))
       and (
         legacy_key like 'pressing:%'
         or legacy_key like 'bf:%'
         or legacy_key ~ '^(c[0-9]{1,2}|b([0-9]|1[01]))$'
       )
    returning id
  )
  select count(*) into v_deactivated from deactivated;

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_shop.organization_id,
    p_shop_id,
    v_actor,
    'staff',
    'catalog.synced',
    'shop',
    p_shop_id,
    jsonb_build_object(
      'synced_count', v_synced,
      'deactivated_count', v_deactivated
    )
  );

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'synced_count', v_synced,
    'deactivated_count', v_deactivated
  );
end;
$$;

revoke all on function public.sync_service_catalog(uuid, jsonb) from public, anon;
grant execute on function public.sync_service_catalog(uuid, jsonb) to authenticated;

-- Catalogue lisible par un client lié à l'organisation de l'agence, sous
-- réserve du module formule. Le personnel passe par la lecture RLS habituelle.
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
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  select * into v_shop from public.shops where id = p_shop_id and status = 'active';
  if not found then
    raise exception 'Agence introuvable'
      using errcode = '42501';
  end if;

  if not private.has_shop_access(p_shop_id) then
    if not exists (
      select 1
      from public.customer_account_links l
      where l.user_id = v_actor
        and l.organization_id = v_shop.organization_id
        and l.status = 'active'
    ) then
      raise exception 'Votre compte n’est pas rattaché à cette agence'
        using errcode = '42501';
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

revoke all on function public.list_my_service_catalog(uuid) from public, anon;
grant execute on function public.list_my_service_catalog(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Ramassages demandés depuis l'espace client
-- ---------------------------------------------------------------------------

create or replace function public.create_my_pickup_request(
  p_shop_id uuid,
  p_customer_id uuid,
  p_address text,
  p_address_details text default null,
  p_requested_date date default null,
  p_requested_time_slot text default null,
  p_estimated_bags integer default null,
  p_instructions text default null,
  p_idempotency_key text default null
)
returns public.pickup_requests
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_shop public.shops%rowtype;
  v_organization public.organizations%rowtype;
  v_customer public.customers%rowtype;
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_existing public.pickup_requests%rowtype;
  v_created public.pickup_requests%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise pour demander un ramassage'
      using errcode = '42501';
  end if;

  if v_key is not null and length(v_key) not between 8 and 120 then
    raise exception 'La clé d’idempotence doit contenir entre 8 et 120 caractères'
      using errcode = '22023';
  end if;

  if nullif(btrim(coalesce(p_address, '')), '') is null
     or length(btrim(p_address)) > 500
     or length(coalesce(p_address_details, '')) > 500
     or length(coalesce(p_instructions, '')) > 1000
     or p_requested_date is null
     or p_requested_date < current_date
     or coalesce(p_requested_time_slot, '') not in ('08:00-10:00', '10:00-12:00', '14:00-16:00', '16:00-18:00', '18:00-20:00')
     or (p_estimated_bags is not null and p_estimated_bags not between 1 and 999) then
    raise exception 'Adresse, date à venir et créneau valide sont requis pour le ramassage'
      using errcode = '22023';
  end if;

  select * into v_shop from public.shops where id = p_shop_id;
  if not found then
    raise exception 'Agence introuvable'
      using errcode = '42501';
  end if;

  select * into v_organization
  from public.organizations
  where id = v_shop.organization_id;
  if v_shop.status <> 'active' or v_organization.status <> 'active' then
    raise exception 'Cette agence ne peut pas recevoir de demande de ramassage'
      using errcode = '23514';
  end if;

  select * into v_customer
  from public.customers
  where id = p_customer_id
    and organization_id = v_shop.organization_id
    and exists (
      select 1
      from public.customer_account_links l
      where l.user_id = v_actor
        and l.customer_id = customers.id
        and l.status = 'active'
    );
  if not found then
    raise exception 'Fiche cliente introuvable ou non rattachée à votre compte'
      using errcode = '42501';
  end if;

  if not private.shop_has_customer_portal(p_shop_id) then
    raise exception 'L’espace client en ligne n’est pas activé pour cette agence (formule supérieure requise)'
      using errcode = '42501';
  end if;

  if v_key is not null then
    perform pg_advisory_xact_lock(
      hashtext('pressingpro:pickup_request:' || p_shop_id::text || ':' || v_key)
    );

    select * into v_existing
    from public.pickup_requests
    where shop_id = p_shop_id
      and idempotency_key = v_key;

    if found then
      if v_existing.customer_id is distinct from p_customer_id
         or v_existing.requester_user_id is distinct from v_actor
         or v_existing.address <> btrim(p_address)
         or v_existing.address_details is distinct from nullif(btrim(coalesce(p_address_details, '')), '')
         or v_existing.requested_date <> p_requested_date
         or v_existing.requested_time_slot <> p_requested_time_slot
         or v_existing.estimated_bags is distinct from p_estimated_bags
         or v_existing.instructions is distinct from nullif(btrim(coalesce(p_instructions, '')), '') then
        raise exception 'Cette clé d’idempotence correspond déjà à une autre demande'
          using errcode = '23505';
      end if;
      return v_existing;
    end if;
  end if;

  insert into public.pickup_requests (
    organization_id, shop_id, customer_id, requester_user_id,
    contact_name, contact_phone_display, contact_phone_e164,
    address, address_details, requested_date, requested_time_slot,
    estimated_bags, instructions, status, source, idempotency_key
  ) values (
    v_shop.organization_id,
    p_shop_id,
    p_customer_id,
    v_actor,
    v_customer.full_name,
    v_customer.phone_display,
    v_customer.phone_e164,
    btrim(p_address),
    nullif(btrim(coalesce(p_address_details, '')), ''),
    p_requested_date,
    p_requested_time_slot,
    p_estimated_bags,
    nullif(btrim(coalesce(p_instructions, '')), ''),
    'pending',
    'customer_portal',
    v_key
  )
  returning * into v_created;

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_shop.organization_id,
    p_shop_id,
    v_actor,
    'customer',
    'pickup_request.created',
    'pickup_request',
    v_created.id,
    jsonb_build_object('requested_date', v_created.requested_date)
  );

  return v_created;
end;
$$;

revoke all on function public.create_my_pickup_request(
  uuid, uuid, text, text, date, text, integer, text, text
) from public, anon;
grant execute on function public.create_my_pickup_request(
  uuid, uuid, text, text, date, text, integer, text, text
) to authenticated;

create or replace function public.cancel_my_pickup_request(p_request_id uuid)
returns public.pickup_requests
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.pickup_requests%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  select * into v_request
  from public.pickup_requests
  where id = p_request_id
  for update;

  if not found
     or (
       coalesce(v_request.requester_user_id, '00000000-0000-0000-0000-000000000000'::uuid) <> v_actor
       and not (
         v_request.customer_id is not null
         and private.is_customer_linked(v_request.customer_id)
       )
     ) then
    raise exception 'Demande introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  if v_request.status = 'cancelled' then
    return v_request;
  end if;
  if v_request.status <> 'pending' then
    raise exception 'Seule une demande en attente peut être annulée par le client'
      using errcode = '23514';
  end if;

  update public.pickup_requests
     set status = 'cancelled', updated_at = now()
   where id = v_request.id
   returning * into v_request;

  return v_request;
end;
$$;

revoke all on function public.cancel_my_pickup_request(uuid) from public, anon;
grant execute on function public.cancel_my_pickup_request(uuid) to authenticated;

-- Relecture comptoir : confirmer ou refuser une demande venue de l'espace
-- client. La conversion en tournée POS reste l'écran Tournées habituel ; ce
-- statut dit simplement au client si le pressing a pris sa demande en compte.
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
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  if coalesce(p_target_status, '') not in ('confirmed', 'rejected', 'cancelled') then
    raise exception 'Décision de ramassage invalide'
      using errcode = '22023';
  end if;
  if length(coalesce(v_notes, '')) > 1000 then
    raise exception 'Les notes internes dépassent 1000 caractères'
      using errcode = '22023';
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
    raise exception 'Demande introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  if v_request.status <> 'pending' then
    raise exception 'Cette demande a déjà été traitée'
      using errcode = '23514';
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
    v_request.organization_id,
    v_request.shop_id,
    v_actor,
    'staff',
    'pickup_request.' || p_target_status,
    'pickup_request',
    v_request.id,
    jsonb_build_object('status', p_target_status)
  );

  return v_request;
end;
$$;

revoke all on function public.review_pickup_request(uuid, text, text) from public, anon;
grant execute on function public.review_pickup_request(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Notifications in-app de suivi (commandes et ramassages)
-- ---------------------------------------------------------------------------
--
-- Le dispatcheur de 20261030130000 ne traitait que
-- `aggregate_type = 'customer_link_request'`. Il est généralisé aux commandes
-- et aux ramassages en ligne, sans changer son contrat : distribution
-- `in_app` réelle et idempotente, push laissé `pending` honnête tant qu'aucun
-- worker externe n'est configuré.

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

  if v_outbox.aggregate_type not in (
    'customer_link_request', 'order', 'pickup_request'
  ) then
    return;
  end if;

  if v_outbox.recipient_user_id is null then
    return;
  end if;

  if v_outbox.requested_channels ? 'in_app' then
    insert into public.notification_deliveries (
      outbox_id, channel, provider, status, attempt_number, sent_at, delivered_at
    ) values (
      v_outbox.id, 'in_app', 'pressingpro_in_app', 'delivered', 1, v_now, v_now
    )
    on conflict (outbox_id, channel, attempt_number) do nothing;
  end if;

  v_has_push := v_outbox.requested_channels ? 'push';

  if v_has_push then
    insert into public.notification_deliveries (
      outbox_id, channel, provider, status, attempt_number, error_code, error_message
    ) values (
      v_outbox.id, 'push', 'web_push', 'pending', 1,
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

drop trigger if exists notification_outbox_dispatch_customer_link_in_app
  on public.notification_outbox;

create trigger notification_outbox_dispatch_customer_in_app
after insert on public.notification_outbox
for each row
when (
  new.aggregate_type in ('customer_link_request', 'order', 'pickup_request')
  and auth.uid() is not null
)
execute function private.trigger_dispatch_customer_link_notification();

create or replace function private.enqueue_order_customer_notification(
  p_order_id uuid,
  p_suffix text,
  p_title text,
  p_body text
)
returns void
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_order public.orders%rowtype;
  v_recipient uuid;
  v_has_push boolean := false;
  v_channels jsonb;
  v_shop_name text;
  v_org_name text;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    return;
  end if;

  if not private.shop_has_customer_portal(v_order.shop_id) then
    return;
  end if;

  select l.user_id
    into v_recipient
  from public.customer_account_links l
  where l.customer_id = v_order.customer_id
    and l.status = 'active'
  order by l.created_at
  limit 1;
  if v_recipient is null then
    return;
  end if;

  if exists (
    select 1
    from public.communication_preferences cp
    where cp.customer_id = v_order.customer_id
      and not cp.transactional_in_app
  ) then
    return;
  end if;

  select s.name, o.name
    into v_shop_name, v_org_name
  from public.shops s
  join public.organizations o on o.id = s.organization_id
  where s.id = v_order.shop_id;

  select exists (
    select 1 from public.push_subscriptions ps
    where ps.user_id = v_recipient and not ps.is_revoked
  ) into v_has_push;
  v_channels := case
    when v_has_push then '["in_app","push"]'::jsonb
    else '["in_app"]'::jsonb
  end;

  insert into public.notification_outbox (
    organization_id, shop_id, customer_id, recipient_user_id,
    event_key, aggregate_type, aggregate_id, requested_channels, payload
  ) values (
    v_order.organization_id,
    v_order.shop_id,
    v_order.customer_id,
    v_recipient,
    'order:' || v_order.id::text || ':' || p_suffix,
    'order',
    v_order.id,
    v_channels,
    jsonb_build_object(
      'event_type', case when p_suffix = 'created' then 'order.created' else 'order.status_changed' end,
      'order_id', v_order.id,
      'ticket_label', v_order.ticket_label,
      'status', v_order.status,
      'total_xof', v_order.total_xof,
      'organization_name', v_org_name,
      'shop_name', coalesce(v_shop_name, v_org_name),
      'title', p_title,
      'body', p_body
    )
  )
  on conflict (event_key) do nothing;
end;
$$;

revoke all on function private.enqueue_order_customer_notification(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function private.enqueue_order_customer_notification(uuid, text, text, text)
  to service_role;

create or replace function private.notify_order_created() returns trigger
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
begin
  perform private.enqueue_order_customer_notification(
    new.id,
    'created',
    'Commande enregistrée',
    format(
      'Votre commande %s est enregistrée (total %s FCFA). Suivez son avancement dans votre espace client.',
      new.ticket_label,
      new.total_xof
    )
  );
  return new;
end;
$$;

revoke all on function private.notify_order_created() from public, anon, authenticated;
grant execute on function private.notify_order_created() to service_role;

drop trigger if exists orders_notify_customer_created on public.orders;
create trigger orders_notify_customer_created
after insert on public.orders
for each row
when (auth.uid() is not null)
execute function private.notify_order_created();

create or replace function private.notify_order_status_changed() returns trigger
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_label text := case new.status
    when 'received' then 'reçue par l’atelier'
    when 'washing' then 'en lavage'
    when 'ironing' then 'en repassage'
    when 'ready' then 'prête'
    when 'delivered' then 'remise'
    else new.status
  end;
begin
  perform private.enqueue_order_customer_notification(
    new.id,
    'status-' || new.status,
    format('Commande %s : %s', new.ticket_label, v_label),
    format(
      'Votre commande %s est %s. Merci de votre confiance.',
      new.ticket_label, v_label
    )
  );
  return new;
end;
$$;

revoke all on function private.notify_order_status_changed() from public, anon, authenticated;
grant execute on function private.notify_order_status_changed() to service_role;

drop trigger if exists orders_notify_customer_status on public.orders;
create trigger orders_notify_customer_status
after update of status on public.orders
for each row
when (auth.uid() is not null and old.status is distinct from new.status)
execute function private.notify_order_status_changed();

create or replace function private.enqueue_pickup_customer_notification(
  p_request_id uuid,
  p_suffix text
)
returns void
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_request public.pickup_requests%rowtype;
  v_recipient uuid;
  v_has_push boolean := false;
  v_channels jsonb;
  v_title text;
  v_body text;
begin
  select * into v_request from public.pickup_requests where id = p_request_id;
  if not found then
    return;
  end if;

  v_recipient := v_request.requester_user_id;
  if v_recipient is null and v_request.customer_id is not null then
    select l.user_id
      into v_recipient
    from public.customer_account_links l
    where l.customer_id = v_request.customer_id
      and l.status = 'active'
    order by l.created_at
    limit 1;
  end if;
  if v_recipient is null then
    return;
  end if;

  if v_request.customer_id is not null and exists (
    select 1
    from public.communication_preferences cp
    where cp.customer_id = v_request.customer_id
      and not cp.transactional_in_app
  ) then
    return;
  end if;

  select exists (
    select 1 from public.push_subscriptions ps
    where ps.user_id = v_recipient and not ps.is_revoked
  ) into v_has_push;
  v_channels := case
    when v_has_push then '["in_app","push"]'::jsonb
    else '["in_app"]'::jsonb
  end;

  case v_request.status
    when 'confirmed' then
      v_title := 'Ramassage confirmé';
      v_body := format(
        'Votre ramassage du %s (%s) est confirmé. Préparez vos articles : notre équipe passera à l’adresse indiquée.',
        v_request.requested_date, v_request.requested_time_slot
      );
    when 'rejected' then
      v_title := 'Ramassage non confirmé';
      v_body := format(
        'Votre demande de ramassage du %s n’a pas pu être confirmée. Contactez le pressing pour convenir d’un autre moment.%s',
        v_request.requested_date,
        case when v_request.staff_notes is null then ''
             else ' Motif : ' || v_request.staff_notes end
      );
    when 'cancelled' then
      v_title := 'Ramassage annulé';
      v_body := format(
        'Votre demande de ramassage du %s a été annulée.',
        v_request.requested_date
      );
    when 'converted' then
      v_title := 'Ramassage effectué';
      v_body := 'Votre linge a été collecté. La commande sera comptée au pressing.';
    else
      v_title := 'Demande de ramassage reçue';
      v_body := format(
        'Votre demande de ramassage du %s (%s) est bien reçue. Le pressing vous confirmera avant la tournée.',
        v_request.requested_date, v_request.requested_time_slot
      );
  end case;

  insert into public.notification_outbox (
    organization_id, shop_id, customer_id, recipient_user_id,
    event_key, aggregate_type, aggregate_id, requested_channels, payload
  ) values (
    v_request.organization_id,
    v_request.shop_id,
    v_request.customer_id,
    v_recipient,
    'pickup-request:' || v_request.id::text || ':' || p_suffix,
    'pickup_request',
    v_request.id,
    v_channels,
    jsonb_build_object(
      'event_type', case
        when p_suffix = 'created' then 'pickup_request.created'
        else 'pickup_request.' || v_request.status
      end,
      'pickup_request_id', v_request.id,
      'status', v_request.status,
      'requested_date', v_request.requested_date,
      'requested_time_slot', v_request.requested_time_slot,
      'title', v_title,
      'body', v_body
    )
  )
  on conflict (event_key) do nothing;
end;
$$;

revoke all on function private.enqueue_pickup_customer_notification(uuid, text)
  from public, anon, authenticated;
grant execute on function private.enqueue_pickup_customer_notification(uuid, text)
  to service_role;

create or replace function private.notify_pickup_request_created() returns trigger
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
begin
  perform private.enqueue_pickup_customer_notification(new.id, 'created');
  return new;
end;
$$;

revoke all on function private.notify_pickup_request_created() from public, anon, authenticated;
grant execute on function private.notify_pickup_request_created() to service_role;

drop trigger if exists pickup_requests_notify_created on public.pickup_requests;
create trigger pickup_requests_notify_created
after insert on public.pickup_requests
for each row
when (auth.uid() is not null and new.source = 'customer_portal')
execute function private.notify_pickup_request_created();

create or replace function private.notify_pickup_request_status() returns trigger
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
begin
  perform private.enqueue_pickup_customer_notification(new.id, 'status-' || new.status);
  return new;
end;
$$;

revoke all on function private.notify_pickup_request_status() from public, anon, authenticated;
grant execute on function private.notify_pickup_request_status() to service_role;

drop trigger if exists pickup_requests_notify_status on public.pickup_requests;
create trigger pickup_requests_notify_status
after update of status on public.pickup_requests
for each row
when (auth.uid() is not null and old.status is distinct from new.status)
execute function private.notify_pickup_request_status();

-- ---------------------------------------------------------------------------
-- 5. Remise finale contrôlée et acteur réel des événements de commande
-- ---------------------------------------------------------------------------

-- L'historique distinguait « staff » dès qu'une session existait, y compris
-- pour une commande déclarée par le client lui-même.
create or replace function private.log_order_status_event()
returns trigger
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor_type text := 'staff';
  v_note text := nullif(
    btrim(coalesce(current_setting('pressingpro.order_transition_note', true), '')),
    ''
  );
  v_source text := nullif(
    btrim(coalesce(current_setting('pressingpro.order_transition_source', true), '')),
    ''
  );
  v_visibility text := coalesce(
    nullif(btrim(coalesce(current_setting('pressingpro.order_transition_visibility', true), '')), ''),
    'customer'
  );
  v_payload jsonb := jsonb_build_object('ticket_label', new.ticket_label);
begin
  if v_visibility not in ('customer', 'internal') then
    v_visibility := 'customer';
  end if;

  if v_note is not null then
    v_payload := v_payload || jsonb_build_object('note', left(v_note, 500));
  end if;

  if v_source is not null then
    v_payload := v_payload || jsonb_build_object('source', left(v_source, 80));
  end if;

  if auth.uid() is null then
    v_actor_type := 'system';
  elsif exists (
    select 1
    from public.customer_account_links l
    where l.user_id = auth.uid()
      and l.customer_id = new.customer_id
      and l.status = 'active'
  ) and not private.has_shop_access(
    new.shop_id,
    array['organization_owner', 'shop_manager', 'cashier', 'workshop']
  ) then
    v_actor_type := 'customer';
  end if;

  if tg_op = 'INSERT' or old.status is distinct from new.status then
    insert into public.order_events (
      organization_id, shop_id, order_id, event_type,
      from_status, to_status, visibility, actor_type, actor_user_id, payload
    ) values (
      new.organization_id,
      new.shop_id,
      new.id,
      case
        when tg_op = 'INSERT' then 'order.created'
        else 'order.status_changed'
      end,
      case when tg_op = 'INSERT' then null else old.status end,
      new.status,
      case when tg_op = 'INSERT' then 'customer' else v_visibility end,
      v_actor_type,
      auth.uid(),
      v_payload
    );
  end if;
  return new;
end;
$$;

-- Remise comptoir : seule une commande prête ET soldée peut passer en
-- `delivered`. Le solde éventuel passe d'abord par `record_order_payment`
-- (référence fournisseur pour le non-espèces), jamais par un montant libre.
create or replace function public.mark_order_delivered(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_updated public.orders%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise pour remettre une commande'
      using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found
     or not private.has_shop_access(
       v_order.shop_id,
       array['organization_owner', 'shop_manager', 'cashier']
     ) then
    raise exception 'Commande introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  if v_order.status = 'delivered' then
    return v_order;
  end if;

  if v_order.status <> 'ready' then
    raise exception 'Seule une commande prête peut être remise'
      using errcode = '23514';
  end if;

  if v_order.deposit_paid_xof < v_order.total_xof then
    raise exception 'La commande doit être intégralement soldée avant la remise'
      using errcode = '23514';
  end if;

  update public.orders
     set status = 'delivered',
         delivered_at = now(),
         updated_at = now()
   where id = v_order.id
   returning * into v_updated;

  return v_updated;
end;
$$;

revoke all on function public.mark_order_delivered(uuid) from public, anon;
grant execute on function public.mark_order_delivered(uuid) to authenticated;

-- Les demandes de ramassage en ligne sont elles aussi suivies en temps réel
-- par l'espace client et par l'écran Tournées.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'pickup_requests'
    ) then
      execute 'alter publication supabase_realtime add table public.pickup_requests';
    end if;
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'service_catalog_items'
    ) then
      execute 'alter publication supabase_realtime add table public.service_catalog_items';
    end if;
  end if;
end;
$$;
