-- PressingPro CI — Ramassage client avec vêtements déclarés et montant exact
--
-- Jusqu'ici, une demande de ramassage ne transportait que l'adresse, la date,
-- le créneau et un nombre de sacs estimés : le pressing ne savait ni ce que
-- le client confiait, ni pour quel montant. Le parcours « Nouvelle commande »
-- savait créer une commande chiffrée serveur, mais sans lien avec la demande.
--
-- Cette migration additive lie les deux dans une seule transaction :
--
--   1. `pickup_requests` gagne une référence facultative à la commande
--      déclarée (`declared_order_id`) et ses instantanés figés à l'envoi
--      (ticket, total serveur, nombre de lignes). Les demandes historiques
--      et les demandes sans vêtements restent valides (colonnes nulles).
--   2. `public.create_my_pickup_with_order` valide la session, le
--      rattachement actif, la formule portail, l'adresse, la date, le
--      créneau et la position GPS (mêmes règles que la surcharge à 14
--      paramètres de 20261030190000), crée la commande via le cœur de prix
--      existant (`private.create_order_internal`, origine `customer_portal`,
--      ramassage + livraison à domicile complets, aucun prix accepté du
--      navigateur), puis insère la demande liée. Si une étape échoue, tout
--      s'annule : ni commande orpheline, ni demande sans commande.
--   3. L'idempotence est double mais déterministe : la clé de la demande
--      rejoue la demande existante (cohérence complète vérifiée) ; la clé
--      de la commande est dérivée de celle de la demande, donc une reprise
--      réseau ne crée jamais de doublon d'aucun côté.
--
-- Le montant figé est le total serveur de la commande déclarée (grille du
-- catalogue synchronisé + frais de ramassage/livraison de l'agence − remise
-- fidélité de la fiche). Si le contrôle au ramassage révèle un écart, le
-- pressing corrige la commande : l'instantané de la demande conserve la
-- déclaration initiale du client.
--
-- Aucune migration déjà appliquée n'est modifiée.
--
-- APPLICATION EN PRODUCTION : à réaliser avec validation explicite de
-- l'exploitant (cf. docs/CLIENT-LINK-DEPLOYMENT.md). Déployé avant son
-- application, le frontend affiche un message clair et conserve la
-- sélection du client : aucune demande sans commande n'est envoyée à sa
-- place (pas de repli silencieux).

alter table public.pickup_requests
  add column declared_order_id uuid
    references public.orders(id) on delete set null,
  add column declared_total_xof bigint,
  add column declared_ticket_label text,
  add column declared_lines_count integer;

alter table public.pickup_requests
  add constraint pickup_requests_declared_coherence_chk
    check (
      (declared_order_id is null
        and declared_total_xof is null
        and declared_ticket_label is null
        and declared_lines_count is null)
      or (declared_order_id is not null
        and declared_total_xof is not null
        and declared_total_xof >= 0
        and declared_ticket_label is not null
        and length(btrim(declared_ticket_label)) between 1 and 64
        and declared_lines_count is not null
        and declared_lines_count between 1 and 200)
    );

create index pickup_requests_declared_order_idx
  on public.pickup_requests (declared_order_id)
  where declared_order_id is not null;

-- ---------------------------------------------------------------------------
-- Ramassage avec vêtements déclarés : commande + demande, en une transaction
-- (session, rattachement actif, formule portail, GPS : mêmes règles que
-- `create_my_pickup_request` à 14 paramètres de 20261030190000)
-- ---------------------------------------------------------------------------

create or replace function public.create_my_pickup_with_order(
  p_shop_id uuid,
  p_customer_id uuid,
  p_lines jsonb,
  p_promised_at timestamptz,
  p_delivery_date date,
  p_delivery_time_slot text,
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
  v_order_key text;
  v_existing public.pickup_requests%rowtype;
  v_created public.pickup_requests%rowtype;
  v_order public.orders%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise pour demander un ramassage'
      using errcode = '42501';
  end if;

  if v_key is null or length(v_key) not between 8 and 120 then
    raise exception 'Clé d’idempotence requise (8 à 120 caractères)'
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
  -- fournies (mêmes règles que 20261030190000).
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

  -- La déclaration doit contenir des vêtements, et le retour souhaité ne
  -- peut pas précéder le ramassage demandé.
  if p_lines is null
     or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'Sélectionnez au moins un vêtement pour le ramassage'
      using errcode = '22023';
  end if;

  if p_promised_at is null
     or p_delivery_date is null
     or p_delivery_date < p_requested_date
     or p_promised_at::date < p_requested_date
     or coalesce(p_delivery_time_slot, '') not in ('08:00-10:00', '10:00-12:00', '14:00-16:00', '16:00-18:00', '18:00-20:00') then
    raise exception 'La date de retour souhaitée doit être le jour du ramassage ou plus tard'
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
       or v_existing.location_recorded_at is distinct from p_location_recorded_at
       or v_existing.declared_order_id is null then
      raise exception 'Cette clé d’idempotence correspond déjà à une autre demande'
        using errcode = '23505';
    end if;
    return v_existing;
  end if;

  -- La commande liée reçoit une clé dérivée de façon déterministe : une
  -- reprise du même envoi retrouve la même commande via le cœur de prix,
  -- sans jamais en créer une seconde.
  v_order_key := 'pickup-order-' || substr(
    md5(p_shop_id::text || ':' || v_key), 1, 48
  );

  select * into v_order
  from private.create_order_internal(
    p_shop_id,
    p_customer_id,
    p_lines,
    p_promised_at,
    v_order_key,
    'pressing',
    'standard',
    null,
    null,
    null,
    nullif(btrim(coalesce(p_instructions, '')), ''),
    'customer_portal',
    'home_delivery',
    btrim(p_address),
    nullif(btrim(coalesce(p_address_details, '')), ''),
    p_requested_date,
    p_requested_time_slot,
    btrim(p_address),
    nullif(btrim(coalesce(p_address_details, '')), ''),
    p_delivery_date,
    p_delivery_time_slot,
    'customer',
    v_actor
  );

  insert into public.pickup_requests (
    organization_id, shop_id, customer_id, requester_user_id,
    contact_name, contact_phone_display, contact_phone_e164,
    address, address_details, requested_date, requested_time_slot,
    estimated_bags, instructions, status, source, idempotency_key,
    location_latitude, location_longitude, location_accuracy_m,
    location_source, location_recorded_at,
    declared_order_id, declared_total_xof, declared_ticket_label,
    declared_lines_count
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
    p_location_recorded_at,
    v_order.id,
    v_order.total_xof,
    coalesce(v_order.ticket_label, '#TK-' || v_order.ticket_number::text),
    jsonb_array_length(v_order.lines)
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
    jsonb_build_object(
      'requested_date', v_created.requested_date,
      'declared_order_id', v_created.declared_order_id,
      'declared_total_xof', v_created.declared_total_xof
    )
  );

  return v_created;
end;
$$;

revoke all on function public.create_my_pickup_with_order(
  uuid, uuid, jsonb, timestamptz, date, text, text, text, date, text, integer,
  text, text, double precision, double precision, double precision, text,
  timestamptz
) from public, anon;
grant execute on function public.create_my_pickup_with_order(
  uuid, uuid, jsonb, timestamptz, date, text, text, text, date, text, integer,
  text, text, double precision, double precision, double precision, text,
  timestamptz
) to authenticated;
