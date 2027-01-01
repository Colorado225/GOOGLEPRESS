-- PressingPro CI — Demandes explicites de rattachement client → fiche CRM
--
-- Objectif : séparer strictement :
--   1. `public.profiles` : identité déclarée à l'inscription (aucun droit d'accès métier)
--   2. `public.customer_link_requests` : demande explicite adressée à une agence
--      identifiée par son `shops.public_slug`
--   3. `public.customer_account_links` : liaison CRM effectivement approuvée
--      après vérification humaine et égalité E.164 exacte côté serveur.
--
-- Sécurité :
--   - RLS activée et forcée sur `public.customer_link_requests`.
--   - Aucun privilège INSERT/UPDATE/DELETE accordé à `anon` ou `authenticated`.
--   - Toutes les mutations passent par des RPC SECURITY DEFINER avec
--     `search_path` restreint, verrouillage de ligne, contrôles de rôle/agence
--     et journalisation `audit_log` + `notification_outbox` atomiques.
--   - Ne jamais déployer en production sans validation explicite.

-- ---------------------------------------------------------------------------
-- 1. Table `public.customer_link_requests`
-- ---------------------------------------------------------------------------

create table public.customer_link_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  shop_id uuid not null,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  submitted_name text not null check (length(btrim(submitted_name)) between 1 and 160),
  submitted_email text not null check (
    length(btrim(submitted_email)) between 3 and 320
    and submitted_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  submitted_phone_e164 text not null check (
    submitted_phone_e164 ~ '^\+[1-9][0-9]{6,14}$'
  ),
  matched_customer_id uuid,
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'rejected', 'cancelled')
  ),
  verification_method text check (
    verification_method is null or verification_method in ('in_person', 'phone_call')
  ),
  verified_phone_e164 text check (
    verified_phone_e164 is null or verified_phone_e164 ~ '^\+[1-9][0-9]{6,14}$'
  ),
  reviewed_by uuid references public.profiles(user_id) on delete set null,
  reviewed_at timestamptz,
  rejection_reason_code text check (
    rejection_reason_code is null
    or rejection_reason_code in (
      'no_matching_customer',
      'phone_mismatch',
      'identity_not_confirmed',
      'duplicate_request',
      'other'
    )
  ),
  rejection_message text check (
    rejection_message is null or length(rejection_message) <= 1000
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_link_requests_org_shop_fk
    foreign key (organization_id, shop_id)
    references public.shops(organization_id, id) on delete restrict,
  constraint customer_link_requests_org_customer_fk
    foreign key (organization_id, matched_customer_id)
    references public.customers(organization_id, id) on delete restrict,
  constraint customer_link_requests_pending_consistency_chk check (
    status <> 'pending'
    or (
      matched_customer_id is null
      and verification_method is null
      and verified_phone_e164 is null
      and reviewed_by is null
      and reviewed_at is null
      and rejection_reason_code is null
      and rejection_message is null
    )
  ),
  constraint customer_link_requests_approved_consistency_chk check (
    status <> 'approved'
    or (
      matched_customer_id is not null
      and verification_method is not null
      and verified_phone_e164 is not null
      and reviewed_by is not null
      and reviewed_at is not null
      and rejection_reason_code is null
      and rejection_message is null
    )
  ),
  constraint customer_link_requests_rejected_consistency_chk check (
    status <> 'rejected'
    or (
      rejection_reason_code is not null
      and reviewed_by is not null
      and reviewed_at is not null
      and verified_phone_e164 is null
      and verification_method is null
    )
  ),
  constraint customer_link_requests_cancelled_consistency_chk check (
    status <> 'cancelled'
    or (
      reviewed_at is not null
      and verified_phone_e164 is null
      and verification_method is null
      and rejection_reason_code is null
    )
  )
);

-- Un compte ne peut avoir qu'une seule demande en attente par organisation.
-- L'historique des demandes refusées/annulées/approuvées reste conservé et
-- n'empêche pas une nouvelle soumission ultérieure après un refus.
create unique index customer_link_requests_org_user_pending_uq
  on public.customer_link_requests (organization_id, user_id)
  where status = 'pending';

create index customer_link_requests_org_status_created_idx
  on public.customer_link_requests (organization_id, status, created_at desc);

create index customer_link_requests_shop_status_created_idx
  on public.customer_link_requests (shop_id, status, created_at desc);

create index customer_link_requests_user_created_idx
  on public.customer_link_requests (user_id, created_at desc);

create index customer_link_requests_org_pending_idx
  on public.customer_link_requests (organization_id, created_at desc)
  where status = 'pending';

create trigger set_updated_at_customer_link_requests
before update on public.customer_link_requests
for each row execute function private.set_updated_at();

alter table public.customer_link_requests replica identity full;

-- ---------------------------------------------------------------------------
-- 2. RLS et privilèges API
-- ---------------------------------------------------------------------------

alter table public.customer_link_requests enable row level security;
alter table public.customer_link_requests force row level security;

revoke all on public.customer_link_requests from public, anon, authenticated;
grant select on public.customer_link_requests to authenticated;
grant select, insert, update, delete on public.customer_link_requests to service_role;

-- Lecture strictement limitée :
--   - client demandeur (ses propres demandes uniquement) ;
--   - propriétaire de l'organisation (toutes ses agences via has_shop_access) ;
--   - gérant rattaché à L'AGENCE concernée uniquement ;
--   - administrateur plateforme (lecture seule, aucune approbation implicite).
-- Caissier, atelier, coursier et autres organisations : aucun accès.
create policy customer_link_requests_select on public.customer_link_requests
for select to authenticated
using (
  user_id = auth.uid()
  or private.is_platform_admin()
  or private.has_shop_access(shop_id, array['organization_owner', 'shop_manager'])
);

-- ---------------------------------------------------------------------------
-- 3. Helper privé de libellés des motifs de refus
-- ---------------------------------------------------------------------------

create or replace function private.customer_link_rejection_label(p_reason_code text)
returns text
language sql
immutable
set search_path = private, pg_catalog
as $$
  select case p_reason_code
    when 'no_matching_customer' then 'Aucune fiche client correspondante trouvée'
    when 'phone_mismatch' then 'Numéro de téléphone différent de la fiche client'
    when 'identity_not_confirmed' then 'Identité du titulaire non confirmée'
    when 'duplicate_request' then 'Demande en doublon ou déjà traitée'
    when 'other' then 'Autre motif communiqué par le pressing'
    else 'Motif non précisé'
  end;
$$;

revoke all on function private.customer_link_rejection_label(text)
  from public, anon, authenticated;
grant execute on function private.customer_link_rejection_label(text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 4. Recherche publique d'une agence active par `public_slug`
-- ---------------------------------------------------------------------------
-- N'expose ni organization_id ni shop_id ni donnée privée : uniquement le nom
-- public de l'agence et de l'enseigne pour confirmer la destination.

create or replace function public.lookup_pressing_by_public_slug(p_public_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = private, pg_catalog
as $$
declare
  v_slug text := lower(btrim(coalesce(p_public_slug, '')));
  v_row record;
begin
  if v_slug = '' or v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    return null;
  end if;

  select
    s.public_slug,
    s.name as shop_name,
    s.city,
    o.name as organization_name
  into v_row
  from public.shops s
  join public.organizations o on o.id = s.organization_id
  where s.public_slug = v_slug
    and s.status = 'active'
    and o.status = 'active'
  limit 1;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'public_slug', v_row.public_slug,
    'shop_name', v_row.shop_name,
    'organization_name', v_row.organization_name,
    'city', v_row.city
  );
end;
$$;

revoke all on function public.lookup_pressing_by_public_slug(text) from public;
grant execute on function public.lookup_pressing_by_public_slug(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Soumission client (idempotente, résolution serveur par `public_slug`)
-- ---------------------------------------------------------------------------

create or replace function public.submit_customer_link_request(p_public_slug text)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_slug text := lower(btrim(coalesce(p_public_slug, '')));
  v_profile record;
  v_email text;
  v_shop record;
  v_existing public.customer_link_requests%rowtype;
  v_created public.customer_link_requests%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise pour envoyer une demande'
      using errcode = '42501';
  end if;

  if v_slug = '' or v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'Identifiant de pressing invalide (format attendu : slug public)'
      using errcode = '22023';
  end if;

  select p.display_name, p.phone_e164
    into v_profile
  from public.profiles p
  where p.user_id = v_actor;

  if not found then
    raise exception 'Profil client introuvable : reconnectez-vous puis réessayez'
      using errcode = 'P0002';
  end if;

  if nullif(btrim(coalesce(v_profile.display_name, '')), '') is null then
    raise exception 'Renseignez votre nom complet dans vos coordonnées avant d’envoyer une demande'
      using errcode = '22023';
  end if;

  if v_profile.phone_e164 is null or v_profile.phone_e164 !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'Renseignez un numéro de téléphone valide dans vos coordonnées avant d’envoyer une demande'
      using errcode = '22023';
  end if;

  select nullif(lower(btrim(u.email)), '')
    into v_email
  from auth.users u
  where u.id = v_actor;

  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Adresse e-mail de session introuvable ou invalide'
      using errcode = '22023';
  end if;

  select
    s.id as shop_id,
    s.organization_id,
    s.name as shop_name,
    s.public_slug,
    s.status as shop_status,
    o.name as organization_name,
    o.status as organization_status
  into v_shop
  from public.shops s
  join public.organizations o on o.id = s.organization_id
  where s.public_slug = v_slug
  limit 1;

  if not found then
    raise exception 'Aucun pressing actif ne correspond à ce lien'
      using errcode = 'P0002';
  end if;

  if v_shop.shop_status <> 'active' or v_shop.organization_status <> 'active' then
    raise exception 'Ce pressing n’accepte pas de demandes de rattachement actuellement'
      using errcode = '42501';
  end if;

  -- Sérialise les clics multiples / appels concurrents du même compte pour
  -- la même organisation afin de garantir l'idempotence.
  perform pg_advisory_xact_lock(
    hashtext('pressingpro:link-req:' || v_shop.organization_id::text || ':' || v_actor::text)
  );

  if exists (
    select 1
    from public.customer_account_links l
    where l.organization_id = v_shop.organization_id
      and l.user_id = v_actor
      and l.status = 'active'
  ) then
    raise exception 'Votre compte est déjà rattaché à ce pressing'
      using errcode = '23505';
  end if;

  select *
    into v_existing
  from public.customer_link_requests r
  where r.organization_id = v_shop.organization_id
    and r.user_id = v_actor
    and r.status = 'pending'
  limit 1;

  if found then
    return jsonb_build_object(
      'id', v_existing.id,
      'shop_name', v_shop.shop_name,
      'shop_public_slug', v_shop.public_slug,
      'organization_name', v_shop.organization_name,
      'status', v_existing.status,
      'submitted_name', v_existing.submitted_name,
      'submitted_email', v_existing.submitted_email,
      'submitted_phone_e164', v_existing.submitted_phone_e164,
      'created_at', v_existing.created_at,
      'already_pending', true
    );
  end if;

  insert into public.customer_link_requests (
    organization_id,
    shop_id,
    user_id,
    submitted_name,
    submitted_email,
    submitted_phone_e164,
    status
  ) values (
    v_shop.organization_id,
    v_shop.shop_id,
    v_actor,
    btrim(v_profile.display_name),
    v_email,
    v_profile.phone_e164,
    'pending'
  )
  returning * into v_created;

  insert into public.audit_log (
    organization_id,
    shop_id,
    actor_user_id,
    actor_type,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    v_shop.organization_id,
    v_shop.shop_id,
    v_actor,
    'customer',
    'customer_link_request.submitted',
    'customer_link_request',
    v_created.id,
    jsonb_build_object('shop_public_slug', v_shop.public_slug)
  );

  return jsonb_build_object(
    'id', v_created.id,
    'shop_name', v_shop.shop_name,
    'shop_public_slug', v_shop.public_slug,
    'organization_name', v_shop.organization_name,
    'status', v_created.status,
    'submitted_name', v_created.submitted_name,
    'submitted_email', v_created.submitted_email,
    'submitted_phone_e164', v_created.submitted_phone_e164,
    'created_at', v_created.created_at,
    'already_pending', false
  );
end;
$$;

revoke all on function public.submit_customer_link_request(text) from public, anon;
grant execute on function public.submit_customer_link_request(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Annulation par le client demandeur
-- ---------------------------------------------------------------------------

create or replace function public.cancel_customer_link_request(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_req public.customer_link_requests%rowtype;
  v_now timestamptz := now();
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  select *
    into v_req
  from public.customer_link_requests
  where id = p_request_id
  for update;

  if not found or v_req.user_id <> v_actor then
    raise exception 'Demande introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Seule une demande en attente peut être annulée'
      using errcode = '22023';
  end if;

  update public.customer_link_requests
  set status = 'cancelled',
      reviewed_at = v_now
  where id = v_req.id;

  insert into public.audit_log (
    organization_id,
    shop_id,
    actor_user_id,
    actor_type,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    v_req.organization_id,
    v_req.shop_id,
    v_actor,
    'customer',
    'customer_link_request.cancelled',
    'customer_link_request',
    v_req.id,
    '{}'::jsonb
  );

  return jsonb_build_object(
    'id', v_req.id,
    'status', 'cancelled',
    'reviewed_at', v_now
  );
end;
$$;

revoke all on function public.cancel_customer_link_request(uuid) from public, anon;
grant execute on function public.cancel_customer_link_request(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Lecture des demandes du client connecté (enrichies avec le pressing)
-- ---------------------------------------------------------------------------

create or replace function public.list_my_customer_link_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'shop_name', s.name,
        'shop_city', s.city,
        'shop_public_slug', s.public_slug,
        'organization_name', o.name,
        'submitted_name', r.submitted_name,
        'submitted_email', r.submitted_email,
        'submitted_phone_e164', r.submitted_phone_e164,
        'status', r.status,
        'verification_method', r.verification_method,
        'verified_phone_e164', r.verified_phone_e164,
        'rejection_reason_code', r.rejection_reason_code,
        'rejection_reason_label',
          case
            when r.rejection_reason_code is not null
              then private.customer_link_rejection_label(r.rejection_reason_code)
            else null
          end,
        'rejection_message', r.rejection_message,
        'created_at', r.created_at,
        'reviewed_at', r.reviewed_at,
        'notification_status', n.status,
        'notification_event_key', n.event_key
      )
      order by r.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.customer_link_requests r
  join public.shops s on s.id = r.shop_id and s.organization_id = r.organization_id
  join public.organizations o on o.id = r.organization_id
  left join public.notification_outbox n
    on n.aggregate_type = 'customer_link_request'
   and n.aggregate_id = r.id
   and n.recipient_user_id = v_actor
  where r.user_id = v_actor;

  return v_result;
end;
$$;

revoke all on function public.list_my_customer_link_requests() from public, anon;
grant execute on function public.list_my_customer_link_requests() to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Recherche de fiches CRM candidates (égalité E.164 exacte uniquement)
-- ---------------------------------------------------------------------------
-- Aucun score de similarité, aucune comparaison partielle de chiffres :
-- seule l'égalité E.164 exacte est signalée.

create or replace function public.list_customer_link_candidates(
  p_request_id uuid,
  p_search text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_req public.customer_link_requests%rowtype;
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_pattern text;
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  select *
    into v_req
  from public.customer_link_requests
  where id = p_request_id;

  if not found or not private.has_shop_access(
    v_req.shop_id,
    array['organization_owner', 'shop_manager']
  ) then
    raise exception 'Demande introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  if v_search is not null then
    v_pattern := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'full_name', c.full_name,
        'phone_display', c.phone_display,
        'phone_e164', c.phone_e164,
        'deposits_count', c.deposits_count,
        'exact_phone_match', c.exact_phone_match,
        'has_active_link', c.has_active_link
      )
      order by c.exact_phone_match desc, lower(c.full_name) asc
    ),
    '[]'::jsonb
  )
  into v_result
  from (
    select
      cu.id,
      cu.full_name,
      cu.phone_display,
      cu.phone_e164,
      cu.deposits_count,
      (cu.phone_e164 is not null and cu.phone_e164 = v_req.submitted_phone_e164) as exact_phone_match,
      exists (
        select 1
        from public.customer_account_links l
        where l.customer_id = cu.id
          and l.status = 'active'
      ) as has_active_link
    from public.customers cu
    where cu.organization_id = v_req.organization_id
      and (
        v_pattern is null
        or cu.full_name ilike v_pattern escape '\'
        or cu.phone_display ilike v_pattern escape '\'
        or coalesce(cu.phone_e164, '') ilike v_pattern escape '\'
      )
    order by
      (cu.phone_e164 is not null and cu.phone_e164 = v_req.submitted_phone_e164) desc,
      lower(cu.full_name) asc
    limit 50
  ) c;

  return v_result;
end;
$$;

revoke all on function public.list_customer_link_candidates(uuid, text) from public, anon;
grant execute on function public.list_customer_link_candidates(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Approbation atomique d'une demande de rattachement
-- ---------------------------------------------------------------------------

create or replace function public.approve_customer_link_request(
  p_request_id uuid,
  p_customer_id uuid,
  p_verification_method text,
  p_human_verification_confirmed boolean
)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_req public.customer_link_requests%rowtype;
  v_customer public.customers%rowtype;
  v_org_name text;
  v_shop_name text;
  v_link_id uuid;
  v_now timestamptz := now();
  v_event_key text;
  v_has_push boolean := false;
  v_channels jsonb;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  if p_verification_method is null or p_verification_method not in ('in_person', 'phone_call') then
    raise exception 'Méthode de vérification invalide (en présence ou appel sortant requis)'
      using errcode = '22023';
  end if;

  if p_human_verification_confirmed is not true then
    raise exception 'La confirmation explicite de la vérification humaine est obligatoire'
      using errcode = '22023';
  end if;

  select *
    into v_req
  from public.customer_link_requests
  where id = p_request_id
  for update;

  if not found or not private.has_shop_access(
    v_req.shop_id,
    array['organization_owner', 'shop_manager']
  ) then
    raise exception 'Demande introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  if v_req.user_id = v_actor then
    raise exception 'Impossible d’approuver votre propre demande de rattachement'
      using errcode = '42501';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Cette demande a déjà été traitée'
      using errcode = '22023';
  end if;

  -- La fiche CRM doit appartenir exactement à l'organisation de la demande.
  select *
    into v_customer
  from public.customers
  where id = p_customer_id
    and organization_id = v_req.organization_id
  for update;

  if not found then
    raise exception 'Fiche CRM introuvable dans cette organisation'
      using errcode = '23503';
  end if;

  if v_customer.phone_e164 is null or v_customer.phone_e164 !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'La fiche CRM sélectionnée ne possède pas de numéro E.164 vérifiable'
      using errcode = '22023';
  end if;

  -- Comparaison exacte de valeurs E.164 normalisées uniquement.
  if v_customer.phone_e164 <> v_req.submitted_phone_e164 then
    raise exception 'Le numéro déclaré ne correspond pas exactement au numéro de la fiche CRM'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.customer_account_links l
    where l.organization_id = v_req.organization_id
      and l.user_id = v_req.user_id
      and l.status = 'active'
  ) then
    raise exception 'Ce compte client est déjà rattaché à une fiche active dans cette organisation'
      using errcode = '23505';
  end if;

  if exists (
    select 1
    from public.customer_account_links l
    where l.customer_id = v_customer.id
      and l.status = 'active'
  ) then
    raise exception 'Cette fiche CRM est déjà rattachée à un autre compte client actif'
      using errcode = '23505';
  end if;

  select o.name, s.name
    into v_org_name, v_shop_name
  from public.organizations o
  join public.shops s on s.organization_id = o.id and s.id = v_req.shop_id
  where o.id = v_req.organization_id;

  -- `verified_phone_e164` provient exclusivement de la fiche CRM vérifiée.
  insert into public.customer_account_links (
    organization_id,
    customer_id,
    user_id,
    verified_phone_e164,
    status,
    verified_at
  ) values (
    v_req.organization_id,
    v_customer.id,
    v_req.user_id,
    v_customer.phone_e164,
    'active',
    v_now
  )
  returning id into v_link_id;

  update public.customer_link_requests
  set status = 'approved',
      matched_customer_id = v_customer.id,
      verification_method = p_verification_method,
      verified_phone_e164 = v_customer.phone_e164,
      reviewed_by = v_actor,
      reviewed_at = v_now
  where id = v_req.id;

  v_event_key := 'customer-link-approved:' || v_req.id::text;

  select exists (
    select 1
    from public.push_subscriptions ps
    where ps.user_id = v_req.user_id
      and not ps.is_revoked
  ) into v_has_push;

  v_channels := case
    when v_has_push then '["in_app","push"]'::jsonb
    else '["in_app"]'::jsonb
  end;

  insert into public.notification_outbox (
    organization_id,
    shop_id,
    customer_id,
    recipient_user_id,
    event_key,
    aggregate_type,
    aggregate_id,
    requested_channels,
    payload
  ) values (
    v_req.organization_id,
    v_req.shop_id,
    v_customer.id,
    v_req.user_id,
    v_event_key,
    'customer_link_request',
    v_req.id,
    v_channels,
    jsonb_build_object(
      'event_type', 'customer_link_request.approved',
      'request_id', v_req.id,
      'customer_id', v_customer.id,
      'organization_name', v_org_name,
      'shop_name', v_shop_name,
      'verification_method', p_verification_method,
      'title', 'Compte client rattaché',
      'body', format(
        'Bonjour %s, votre compte client a été rattaché avec succès à %s. Vous pouvez maintenant retrouver vos commandes dans votre espace client.',
        v_req.submitted_name,
        coalesce(v_shop_name, v_org_name, 'votre pressing')
      )
    )
  )
  on conflict (event_key) do nothing;

  insert into public.audit_log (
    organization_id,
    shop_id,
    actor_user_id,
    actor_type,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    v_req.organization_id,
    v_req.shop_id,
    v_actor,
    'staff',
    'customer_link_request.approved',
    'customer_link_request',
    v_req.id,
    jsonb_build_object(
      'link_id', v_link_id,
      'customer_id', v_customer.id,
      'verification_method', p_verification_method,
      'notification_event_key', v_event_key
    )
  );

  return jsonb_build_object(
    'request_id', v_req.id,
    'link_id', v_link_id,
    'customer_id', v_customer.id,
    'verified_phone_e164', v_customer.phone_e164,
    'status', 'approved',
    'reviewed_at', v_now,
    'notification_event_key', v_event_key
  );
end;
$$;

revoke all on function public.approve_customer_link_request(uuid, uuid, text, boolean)
  from public, anon;
grant execute on function public.approve_customer_link_request(uuid, uuid, text, boolean)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Refus atomique d'une demande de rattachement
-- ---------------------------------------------------------------------------

create or replace function public.reject_customer_link_request(
  p_request_id uuid,
  p_reason_code text,
  p_rejection_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_req public.customer_link_requests%rowtype;
  v_org_name text;
  v_shop_name text;
  v_now timestamptz := now();
  v_message text := nullif(btrim(coalesce(p_rejection_message, '')), '');
  v_reason_label text;
  v_event_key text;
  v_has_push boolean := false;
  v_channels jsonb;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  if p_reason_code is null or p_reason_code not in (
    'no_matching_customer',
    'phone_mismatch',
    'identity_not_confirmed',
    'duplicate_request',
    'other'
  ) then
    raise exception 'Motif de refus invalide'
      using errcode = '22023';
  end if;

  if v_message is not null and length(v_message) > 1000 then
    raise exception 'Le message de refus ne peut pas dépasser 1000 caractères'
      using errcode = '22023';
  end if;

  select *
    into v_req
  from public.customer_link_requests
  where id = p_request_id
  for update;

  if not found or not private.has_shop_access(
    v_req.shop_id,
    array['organization_owner', 'shop_manager']
  ) then
    raise exception 'Demande introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Cette demande a déjà été traitée'
      using errcode = '22023';
  end if;

  select o.name, s.name
    into v_org_name, v_shop_name
  from public.organizations o
  join public.shops s on s.organization_id = o.id and s.id = v_req.shop_id
  where o.id = v_req.organization_id;

  v_reason_label := private.customer_link_rejection_label(p_reason_code);

  update public.customer_link_requests
  set status = 'rejected',
      rejection_reason_code = p_reason_code,
      rejection_message = v_message,
      reviewed_by = v_actor,
      reviewed_at = v_now
  where id = v_req.id;

  v_event_key := 'customer-link-rejected:' || v_req.id::text;

  select exists (
    select 1
    from public.push_subscriptions ps
    where ps.user_id = v_req.user_id
      and not ps.is_revoked
  ) into v_has_push;

  v_channels := case
    when v_has_push then '["in_app","push"]'::jsonb
    else '["in_app"]'::jsonb
  end;

  insert into public.notification_outbox (
    organization_id,
    shop_id,
    customer_id,
    recipient_user_id,
    event_key,
    aggregate_type,
    aggregate_id,
    requested_channels,
    payload
  ) values (
    v_req.organization_id,
    v_req.shop_id,
    null,
    v_req.user_id,
    v_event_key,
    'customer_link_request',
    v_req.id,
    v_channels,
    jsonb_build_object(
      'event_type', 'customer_link_request.rejected',
      'request_id', v_req.id,
      'organization_name', v_org_name,
      'shop_name', v_shop_name,
      'reason_code', p_reason_code,
      'reason_label', v_reason_label,
      'rejection_message', v_message,
      'title', 'Demande de rattachement refusée',
      'body', format(
        'Bonjour %s, votre demande de rattachement à %s n’a pas pu être validée. Motif : %s. Vous pouvez contacter le pressing pour obtenir des précisions.',
        v_req.submitted_name,
        coalesce(v_shop_name, v_org_name, 'votre pressing'),
        coalesce(v_message, v_reason_label)
      )
    )
  )
  on conflict (event_key) do nothing;

  insert into public.audit_log (
    organization_id,
    shop_id,
    actor_user_id,
    actor_type,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    v_req.organization_id,
    v_req.shop_id,
    v_actor,
    'staff',
    'customer_link_request.rejected',
    'customer_link_request',
    v_req.id,
    jsonb_build_object(
      'reason_code', p_reason_code,
      'notification_event_key', v_event_key
    )
  );

  return jsonb_build_object(
    'request_id', v_req.id,
    'status', 'rejected',
    'rejection_reason_code', p_reason_code,
    'rejection_reason_label', v_reason_label,
    'rejection_message', v_message,
    'reviewed_at', v_now,
    'notification_event_key', v_event_key
  );
end;
$$;

revoke all on function public.reject_customer_link_request(uuid, text, text)
  from public, anon;
grant execute on function public.reject_customer_link_request(uuid, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Consultation et révocation sécurisée des liaisons actives (côté pressing)
-- ---------------------------------------------------------------------------

create or replace function public.list_active_customer_links(
  p_organization_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  if not private.has_organization_access(
    p_organization_id,
    array['organization_owner', 'shop_manager']
  ) then
    raise exception 'Accès refusé aux liaisons de cette organisation'
      using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'organization_id', l.organization_id,
        'customer_id', l.customer_id,
        'user_id', l.user_id,
        'display_name', p.display_name,
        'email', coalesce(u.email, ''),
        'verified_phone_e164', l.verified_phone_e164,
        'verified_at', l.verified_at,
        'customer_name', c.full_name,
        'customer_phone', c.phone_display
      )
      order by l.verified_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.customer_account_links l
  join public.customers c on c.id = l.customer_id and c.organization_id = l.organization_id
  left join public.profiles p on p.user_id = l.user_id
  left join auth.users u on u.id = l.user_id
  where l.organization_id = p_organization_id
    and l.status = 'active';

  return v_result;
end;
$$;

revoke all on function public.list_active_customer_links(uuid) from public, anon;
grant execute on function public.list_active_customer_links(uuid) to authenticated;

create or replace function public.revoke_customer_link(p_link_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_link public.customer_account_links%rowtype;
  v_now timestamptz := now();
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  select *
    into v_link
  from public.customer_account_links
  where id = p_link_id
  for update;

  if not found or not private.has_organization_access(
    v_link.organization_id,
    array['organization_owner', 'shop_manager']
  ) then
    raise exception 'Liaison introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  if v_link.status <> 'active' then
    raise exception 'Cette liaison est déjà révoquée'
      using errcode = '22023';
  end if;

  update public.customer_account_links
  set status = 'revoked',
      revoked_at = v_now
  where id = v_link.id;

  insert into public.audit_log (
    organization_id,
    actor_user_id,
    actor_type,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    v_link.organization_id,
    v_actor,
    'staff',
    'customer_account_link.revoked',
    'customer_account_link',
    v_link.id,
    jsonb_build_object('customer_id', v_link.customer_id, 'user_id', v_link.user_id)
  );

  return jsonb_build_object(
    'id', v_link.id,
    'status', 'revoked',
    'revoked_at', v_now
  );
end;
$$;

revoke all on function public.revoke_customer_link(uuid) from public, anon;
grant execute on function public.revoke_customer_link(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 12. Publication Realtime (sans effet en PGlite local)
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'customer_link_requests'
    ) then
      execute 'alter publication supabase_realtime add table public.customer_link_requests';
    end if;
  end if;
end;
$$;
