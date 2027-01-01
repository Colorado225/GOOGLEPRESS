-- PressingPro CI — Position GPS structurée des demandes de ramassage client
--
-- Jusqu'ici, la position exacte du téléphone du client (bouton « Utiliser ma
-- position exacte » de l'espace client) n'était transmise qu'en texte libre,
-- collée à la fin de `pickup_requests.address` (« Position GPS : … »). Le
-- pressing recevait donc une chaîne d'adresse où les coordonnées se perdaient :
-- ni itinéraire fiable, ni point de destination exploitable pour la tournée.
--
-- Cette migration additive stocke la position dans des champs dédiés
-- (`location_latitude`, `location_longitude`, `location_accuracy_m`,
-- `location_source`, `location_recorded_at`), nullables pour préserver les
-- demandes historiques et les demandes sans GPS. L'adresse textuelle reste
-- indépendante (rue, quartier, repère saisis par le client).
--
-- `create_my_pickup_request` gagne une surcharge à 14 paramètres incluant les
-- coordonnées validées côté serveur (bornes, couple complet, rejet du 0,0,
-- source tracée, horodatage plausible, cohérence en reprise idempotente).
-- L'ancienne signature à 9 paramètres est conservée et délègue à la nouvelle
-- avec des coordonnées nulles : aucun client existant n'est cassé, et le
-- frontend peut basculer sur la signature étendue indépendamment du moment
-- où cette migration est appliquée.
--
-- Aucune migration déjà appliquée n'est modifiée.
--
-- APPLICATION EN PRODUCTION : à réaliser avec validation explicite de
-- l'exploitant (cf. docs/CLIENT-LINK-DEPLOYMENT.md). Le frontend déployé
-- avant l'application retombe proprement sur l'ancien format texte.

alter table public.pickup_requests
  add column location_latitude double precision,
  add column location_longitude double precision,
  add column location_accuracy_m double precision,
  add column location_source text
    check (location_source is null or location_source in ('device', 'manual')),
  add column location_recorded_at timestamptz;

alter table public.pickup_requests
  -- Latitude et longitude toujours ensemble (ou toutes les deux absentes).
  add constraint pickup_requests_location_pair_chk
    check ((location_latitude is null) = (location_longitude is null)),
  -- Bornes géographiques et rejet du couple 0,0 (donnée manquante déguisée).
  add constraint pickup_requests_location_bounds_chk
    check (
      location_latitude is null
      or (
        location_latitude <> 'NaN'::double precision
        and location_longitude <> 'NaN'::double precision
        and location_latitude between -90 and 90
        and location_longitude between -180 and 180
        and not (location_latitude = 0 and location_longitude = 0)
      )
    ),
  -- Précision exploitable uniquement.
  add constraint pickup_requests_location_accuracy_chk
    check (
      location_accuracy_m is null
      or (
        location_accuracy_m <> 'NaN'::double precision
        and location_accuracy_m >= 0
        and location_accuracy_m < 'Infinity'::double precision
      )
    ),
  -- Quand un point existe, sa provenance et son horodatage sont obligatoires ;
  -- sans point, ces champs restent absents eux aussi.
  add constraint pickup_requests_location_coherence_chk
    check (
      (location_latitude is null
        and location_source is null
        and location_recorded_at is null)
      or (location_latitude is not null
        and location_source is not null
        and location_recorded_at is not null)
    );

-- ---------------------------------------------------------------------------
-- Création d'une demande de ramassage avec position GPS structurée
-- (session, rattachement actif, formule portail, idempotence : inchangés)
-- ---------------------------------------------------------------------------

-- Surcharge à 14 paramètres, tous requis (sans valeurs par défaut) : le
-- frontend fournit toujours les 14 valeurs (coordonnées nulles sans GPS),
-- ce qui rend la résolution PostgREST non ambiguë avec l'ancienne signature.
create or replace function public.create_my_pickup_request(
  p_shop_id uuid,
  p_customer_id uuid,
  p_address text,
  p_address_details text,
  p_requested_date date,
  p_requested_time_slot text,
  p_estimated_bags integer,
  p_instructions text,
  p_idempotency_key text,
  p_location_latitude double precision,
  p_location_longitude double precision,
  p_location_accuracy_m double precision,
  p_location_source text,
  p_location_recorded_at timestamptz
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

  -- Coordonnées GPS facultatives, mais toujours cohérentes quand elles sont
  -- fournies : couple complet, bornes géographiques, pas le couple 0,0,
  -- source tracée, horodatage du relevé plausible. Aucune coordonnée
  -- n'est déduite ou fabriquée côté serveur.
  if (p_location_latitude is null) <> (p_location_longitude is null) then
    raise exception 'Coordonnées GPS incomplètes : latitude et longitude doivent être fournies ensemble'
      using errcode = '22023';
  end if;

  if p_location_latitude is not null then
    if p_location_latitude = 'NaN'::double precision
       or p_location_longitude = 'NaN'::double precision
       or p_location_latitude not between -90 and 90
       or p_location_longitude not between -180 and 180
       or (p_location_latitude = 0 and p_location_longitude = 0) then
      raise exception 'Coordonnées GPS hors limites ou inexploitables'
        using errcode = '22023';
    end if;

    if p_location_accuracy_m is not null
       and (p_location_accuracy_m = 'NaN'::double precision
            or p_location_accuracy_m < 0
            or p_location_accuracy_m >= 'Infinity'::double precision) then
      raise exception 'Précision GPS invalide'
        using errcode = '22023';
    end if;

    if p_location_source is null or p_location_source not in ('device', 'manual') then
      raise exception 'Source de la position GPS invalide'
        using errcode = '22023';
    end if;

    if p_location_recorded_at is null
       or p_location_recorded_at > now() + interval '5 minutes'
       or p_location_recorded_at < now() - interval '30 days' then
      raise exception 'Horodatage de la position GPS incohérent'
        using errcode = '22023';
    end if;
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
         or v_existing.instructions is distinct from nullif(btrim(coalesce(p_instructions, '')), '')
       or v_existing.location_latitude is distinct from p_location_latitude
       or v_existing.location_longitude is distinct from p_location_longitude
       or v_existing.location_accuracy_m is distinct from p_location_accuracy_m
       or v_existing.location_source is distinct from p_location_source
       or v_existing.location_recorded_at is distinct from p_location_recorded_at then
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
    estimated_bags, instructions, status, source, idempotency_key,
    location_latitude, location_longitude, location_accuracy_m,
    location_source, location_recorded_at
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
    v_key,
    p_location_latitude,
    p_location_longitude,
    p_location_accuracy_m,
    p_location_source,
    p_location_recorded_at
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
  uuid, uuid, text, text, date, text, integer, text, text,
  double precision, double precision, double precision, text, timestamptz
) from public, anon;
grant execute on function public.create_my_pickup_request(
  uuid, uuid, text, text, date, text, integer, text, text,
  double precision, double precision, double precision, text, timestamptz
) to authenticated;


-- ---------------------------------------------------------------------------
-- Ancienne signature (9 paramètres) : conservée pour compatibilité. Elle
-- délègue à la version étendue avec des coordonnées nulles, de sorte que les
-- clients déjà déployés continuent de fonctionner après cette migration.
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
begin
  return public.create_my_pickup_request(
    p_shop_id,
    p_customer_id,
    p_address,
    p_address_details,
    p_requested_date,
    p_requested_time_slot,
    p_estimated_bags,
    p_instructions,
    p_idempotency_key,
    null::double precision,
    null::double precision,
    null::double precision,
    null::text,
    null::timestamptz
  );
end;
$$;

revoke all on function public.create_my_pickup_request(
  uuid, uuid, text, text, date, text, integer, text, text
) from public, anon;
grant execute on function public.create_my_pickup_request(
  uuid, uuid, text, text, date, text, integer, text, text
) to authenticated;
