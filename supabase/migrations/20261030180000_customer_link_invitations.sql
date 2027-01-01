-- PressingPro CI — Liens de rattachement uniques générés par le pressing
--
-- Jusqu'ici, le seul parcours client était générique : QR/affiche du comptoir
-- (`?pressing=<slug>`), création de compte, demande de rattachement, puis
-- vérification manuelle par le personnel. Le pressing demande désormais un
-- lien nominatif qu'il peut envoyer directement à SON client (WhatsApp,
-- remise en main propre…) : en ouvrant ce lien et en créant/ouvrant son
-- compte, le client est rattaché à la fiche préparée par le pressing, sans
-- demande ni vérification supplémentaires.
--
-- Modèle de sécurité (le lien vaut preuve de remise au client) :
--   * jeton aléatoire de 256 bits généré côté navigateur du pressing ;
--     seul son SHA-256 est stocké en base — le jeton en clair n'existe que
--     dans le lien transmis au client ;
--   * émis uniquement par un propriétaire/gérant, pour une fiche CRM précise
--     de son agence, avec un numéro E.164 (celui qui sera enregistré comme
--     `verified_phone_e164`, exactement comme pour une approbation manuelle) ;
--   * validité 72 heures, usage unique, révocable, supplanté par toute
--     nouvelle émission pour la même fiche ;
--   * l'activation (« acceptation ») exige une session authentifiée et est
--     refusée si l'émetteur tente de l'activer avec son propre compte staff
--     (miroir de l'interdiction d'auto-approbation des demandes classiques) ;
--   * toute activation est tracée (audit + notification in-app au client).
-- Le lien doit donc être transmis uniquement par un canal de confiance vers
-- le client concerné (numéro de la fiche, remise en main propre) : quiconque
-- le détient dans les 72 heures peut activer le rattachement.
--
-- Règle « 2 pressings maximum » : un compte client ne peut être relié
-- activement qu'à deux organisations (pressings) distinctes. Le compteur est
-- centralisé dans `private.customer_link_pressing_limit(uuid)` — un futur
-- mécanisme d'abonnement client pourra l'élever par utilisateur sans toucher
-- aux RPC ni au déclencheur, qui l'appellent tous. Le déclencheur protège
-- aussi le parcours classique (approbation manuelle) contre tout contournement.
--
-- Aucune migration déjà appliquée n'est modifiée. Aucun droit d'écriture
-- direct : table en RLS forcée sans politique d'écriture, tout passe par les RPC.

-- ---------------------------------------------------------------------------
-- 0. Limite de pressings reliés (point d'extension abonnement futur)
-- ---------------------------------------------------------------------------

create or replace function private.customer_link_pressing_limit(p_user_id uuid)
returns integer
language sql
stable
set search_path = private, pg_catalog
as $$
  -- Aujourd'hui : 2 pressings pour tous. Un futur droit d'abonnement client
  -- pourra lire ici une table d'entitlement (profiles/charges) par p_user_id.
  select 2;
$$;

revoke all on function private.customer_link_pressing_limit(uuid)
  from public, anon, authenticated;
grant execute on function private.customer_link_pressing_limit(uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- 1. Garde-fou « 2 pressings maximum » sur toutes les activations de liaison
-- ---------------------------------------------------------------------------

create or replace function private.enforce_customer_account_link_limit()
returns trigger
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_limit integer := private.customer_link_pressing_limit(new.user_id);
  v_org_count integer;
begin
  if new.status <> 'active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    return new;
  end if;

  -- Déjà relié activement dans cette organisation : la contrainte unique
  -- (user_id, organization_id) tranchera en cas de doublon exact.
  if exists (
    select 1
      from public.customer_account_links l
     where l.user_id = new.user_id
       and l.organization_id = new.organization_id
       and l.status = 'active'
       and l.id is distinct from new.id
  ) then
    return new;
  end if;

  select count(distinct l.organization_id)
    into v_org_count
    from public.customer_account_links l
   where l.user_id = new.user_id
     and l.status = 'active';

  if v_org_count >= v_limit then
    raise exception 'Limite de % pressings reliés atteinte pour ce compte client : révoquez une liaison existante pour en ajouter une autre',
      v_limit
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_customer_account_link_limit()
  from public, anon, authenticated;
grant execute on function private.enforce_customer_account_link_limit()
  to service_role;

drop trigger if exists customer_account_links_pressing_limit
  on public.customer_account_links;

create trigger customer_account_links_pressing_limit
before insert or update of status, user_id, organization_id
  on public.customer_account_links
for each row
execute function private.enforce_customer_account_link_limit();

-- ---------------------------------------------------------------------------
-- 2. Table des liens uniques (empreinte SHA-256 du jeton uniquement)
-- ---------------------------------------------------------------------------

create table public.customer_link_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  shop_id uuid not null,
  customer_id uuid not null,
  invited_phone_e164 text,
  token_hash text not null
    check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_user_id uuid,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, customer_id)
    references public.customers(organization_id, id) on delete restrict,
  foreign key (shop_id)
    references public.shops(id) on delete restrict,
  check (expires_at > created_at),
  check (accepted_at is null or revoked_at is null)
);

create unique index customer_link_invitations_token_hash_uq
  on public.customer_link_invitations (token_hash);

create index customer_link_invitations_customer_idx
  on public.customer_link_invitations (customer_id, created_at desc);

create index customer_link_invitations_shop_idx
  on public.customer_link_invitations (shop_id, created_at desc);

alter table public.customer_link_invitations enable row level security;
alter table public.customer_link_invitations force row level security;

grant select on public.customer_link_invitations to authenticated;

-- Lecture directe réservée aux propriétaires/gérants de l'agence émettrice.
-- Aucune écriture directe : création, révocation et acceptation passent par
-- les RPC SECURITY DEFINER ci-dessous.
create policy customer_link_invitations_select
on public.customer_link_invitations
for select
to authenticated
using (
  private.has_shop_access(
    shop_id,
    array['organization_owner', 'shop_manager']
  )
);

-- ---------------------------------------------------------------------------
-- 3. Émission d'un lien unique (propriétaire/gérant de l'agence)
-- ---------------------------------------------------------------------------

create or replace function public.create_customer_link_invitation(
  p_shop_id uuid,
  p_customer_id uuid,
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_shop public.shops%rowtype;
  v_customer public.customers%rowtype;
  v_expires_at timestamptz := now() + interval '72 hours';
  v_invitation_id uuid;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Empreinte du lien invalide'
      using errcode = '22023';
  end if;

  select * into v_shop from public.shops where id = p_shop_id;
  if not found or not private.has_shop_access(
    p_shop_id,
    array['organization_owner', 'shop_manager']
  ) then
    raise exception 'Agence introuvable ou lien non émissible par votre rôle'
      using errcode = '42501';
  end if;

  if v_shop.status <> 'active' then
    raise exception 'Cette agence est inactive'
      using errcode = '23514';
  end if;

  select * into v_customer
  from public.customers
  where id = p_customer_id
    and organization_id = v_shop.organization_id
  for update;

  if not found then
    raise exception 'Fiche client introuvable dans cette organisation'
      using errcode = '23503';
  end if;

  if v_customer.phone_e164 is null
     or v_customer.phone_e164 !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'La fiche client n’a pas de numéro de téléphone normalisé : corrigez le numéro de la fiche avant de générer un lien unique'
      using errcode = '22023';
  end if;

  if exists (
    select 1
      from public.customer_account_links l
     where l.customer_id = v_customer.id
       and l.status = 'active'
  ) then
    raise exception 'Cette fiche est déjà rattachée à un compte client actif : aucun lien unique n’est nécessaire'
      using errcode = '23505';
  end if;

  -- Un nouveau lien supplante les liens encore en attente pour cette fiche.
  update public.customer_link_invitations
     set revoked_at = now(),
         updated_at = now()
   where customer_id = v_customer.id
     and accepted_at is null
     and revoked_at is null
     and expires_at > now();

  insert into public.customer_link_invitations (
    organization_id,
    shop_id,
    customer_id,
    invited_phone_e164,
    token_hash,
    created_by,
    expires_at
  ) values (
    v_shop.organization_id,
    p_shop_id,
    v_customer.id,
    v_customer.phone_e164,
    p_token_hash,
    v_actor,
    v_expires_at
  )
  returning id into v_invitation_id;

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_shop.organization_id,
    p_shop_id,
    v_actor,
    'staff',
    'customer_link_invitation.created',
    'customer_link_invitation',
    v_invitation_id,
    jsonb_build_object('customer_id', v_customer.id)
  );

  return jsonb_build_object(
    'id', v_invitation_id,
    'customer_id', v_customer.id,
    'shop_id', p_shop_id,
    'expires_at', v_expires_at
  );
end;
$$;

revoke all on function public.create_customer_link_invitation(uuid, uuid, text)
  from public, anon;
grant execute on function public.create_customer_link_invitation(uuid, uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Activation du lien par le client (session authentifiée requise)
-- ---------------------------------------------------------------------------

create or replace function public.accept_customer_link_invitation(
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_inv public.customer_link_invitations%rowtype;
  v_customer public.customers%rowtype;
  v_org_name text;
  v_shop_name text;
  v_limit integer;
  v_org_count integer;
  v_link_id uuid;
  v_now timestamptz := now();
  v_has_push boolean := false;
  v_channels jsonb;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise pour activer ce lien'
      using errcode = '42501';
  end if;

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Lien de rattachement invalide'
      using errcode = '22023';
  end if;

  select * into v_inv
  from public.customer_link_invitations
  where token_hash = p_token_hash
  for update;

  if not found then
    raise exception 'Lien de rattachement invalide'
      using errcode = '22023';
  end if;

  select * into v_customer
  from public.customers
  where id = v_inv.customer_id
    and organization_id = v_inv.organization_id
  for update;

  if not found then
    raise exception 'Fiche client introuvable'
      using errcode = '23503';
  end if;

  select o.name, s.name
    into v_org_name, v_shop_name
  from public.organizations o
  join public.shops s on s.organization_id = o.id and s.id = v_inv.shop_id
  where o.id = v_inv.organization_id;

  if v_inv.accepted_at is not null then
    if v_inv.accepted_user_id is distinct from v_actor then
      raise exception 'Ce lien de rattachement a déjà été utilisé'
        using errcode = '22023';
    end if;
    return jsonb_build_object(
      'link_id', null,
      'already_linked', true,
      'organization_name', v_org_name,
      'shop_name', v_shop_name,
      'customer_name', v_customer.full_name
    );
  end if;

  if v_inv.revoked_at is not null then
    raise exception 'Ce lien de rattachement a été révoqué par le pressing'
      using errcode = '22023';
  end if;

  if v_inv.expires_at <= v_now then
    raise exception 'Ce lien de rattachement a expiré : demandez un nouveau lien à votre pressing'
      using errcode = '22023';
  end if;

  if v_inv.created_by = v_actor then
    raise exception 'Impossible d’activer un lien généré par votre propre compte'
      using errcode = '42501';
  end if;

  if v_customer.phone_e164 is null
     or v_customer.phone_e164 !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'La fiche client ne possède pas de numéro vérifiable : contactez votre pressing'
      using errcode = '22023';
  end if;

  -- Déjà relié à cette fiche précise : activation idempotente.
  if exists (
    select 1
      from public.customer_account_links l
     where l.customer_id = v_customer.id
       and l.user_id = v_actor
       and l.status = 'active'
  ) then
    update public.customer_link_invitations
       set accepted_at = v_now,
           accepted_user_id = v_actor,
           updated_at = v_now
     where id = v_inv.id;

    return jsonb_build_object(
      'link_id', null,
      'already_linked', true,
      'organization_name', v_org_name,
      'shop_name', v_shop_name,
      'customer_name', v_customer.full_name
    );
  end if;

  if exists (
    select 1
      from public.customer_account_links l
     where l.organization_id = v_inv.organization_id
       and l.user_id = v_actor
       and l.status = 'active'
  ) then
    raise exception 'Votre compte est déjà rattaché à une autre fiche de ce pressing'
      using errcode = '23505';
  end if;

  if exists (
    select 1
      from public.customer_account_links l
     where l.customer_id = v_customer.id
       and l.status = 'active'
  ) then
    raise exception 'Cette fiche est déjà rattachée à un autre compte client actif'
      using errcode = '23505';
  end if;

  v_limit := private.customer_link_pressing_limit(v_actor);
  select count(distinct l.organization_id)
    into v_org_count
    from public.customer_account_links l
   where l.user_id = v_actor
     and l.status = 'active';

  if v_org_count >= v_limit then
    raise exception 'Limite de % pressings reliés atteinte pour votre compte : révoquez une liaison existante dans votre espace client pour ajouter ce pressing',
      v_limit
      using errcode = '23514';
  end if;

  -- `verified_phone_e164` provient exclusivement de la fiche CRM préparée
  -- par le pressing, comme pour une approbation manuelle.
  insert into public.customer_account_links (
    organization_id,
    customer_id,
    user_id,
    verified_phone_e164,
    status,
    verified_at
  ) values (
    v_inv.organization_id,
    v_customer.id,
    v_actor,
    v_customer.phone_e164,
    'active',
    v_now
  )
  returning id into v_link_id;

  update public.customer_link_invitations
     set accepted_at = v_now,
         accepted_user_id = v_actor,
         updated_at = v_now
   where id = v_inv.id;

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_inv.organization_id,
    v_inv.shop_id,
    v_actor,
    'customer',
    'customer_link_invitation.accepted',
    'customer_link_invitation',
    v_inv.id,
    jsonb_build_object(
      'customer_id', v_customer.id,
      'link_id', v_link_id
    )
  );

  select exists (
    select 1
      from public.push_subscriptions ps
     where ps.user_id = v_actor
       and not ps.is_revoked
  ) into v_has_push;

  v_channels := case
    when v_has_push then '["in_app","push"]'::jsonb
    else '["in_app"]'::jsonb
  end;

  insert into public.notification_outbox (
    organization_id, shop_id, customer_id, recipient_user_id,
    event_key, aggregate_type, aggregate_id, requested_channels, payload
  ) values (
    v_inv.organization_id,
    v_inv.shop_id,
    v_customer.id,
    v_actor,
    'customer-link-invitation-accepted:' || v_inv.id::text,
    'customer_link_request',
    v_inv.id,
    v_channels,
    jsonb_build_object(
      'event_type', 'customer_link_request.invitation_accepted',
      'invitation_id', v_inv.id,
      'customer_id', v_customer.id,
      'organization_name', v_org_name,
      'shop_name', v_shop_name,
      'title', 'Compte client rattaché',
      'body', format(
        'Bonjour %s, votre compte client a été rattaché avec succès à %s. Vous pouvez maintenant retrouver vos commandes dans votre espace client.',
        v_customer.full_name,
        coalesce(v_shop_name, v_org_name, 'votre pressing')
      )
    )
  )
  on conflict (event_key) do nothing;

  return jsonb_build_object(
    'link_id', v_link_id,
    'already_linked', false,
    'organization_name', v_org_name,
    'shop_name', v_shop_name,
    'customer_name', v_customer.full_name
  );
end;
$$;

revoke all on function public.accept_customer_link_invitation(text)
  from public, anon;
grant execute on function public.accept_customer_link_invitation(text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Révocation et lecture des liens émis (propriétaire/gérant)
-- ---------------------------------------------------------------------------

create or replace function public.revoke_customer_link_invitation(
  p_invitation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_inv public.customer_link_invitations%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  select * into v_inv
  from public.customer_link_invitations
  where id = p_invitation_id
  for update;

  if not found or not private.has_shop_access(
    v_inv.shop_id,
    array['organization_owner', 'shop_manager']
  ) then
    raise exception 'Lien introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  if v_inv.accepted_at is not null then
    raise exception 'Ce lien a déjà été utilisé'
      using errcode = '22023';
  end if;

  if v_inv.revoked_at is null then
    update public.customer_link_invitations
       set revoked_at = now(),
           updated_at = now()
     where id = v_inv.id;

    insert into public.audit_log (
      organization_id, shop_id, actor_user_id, actor_type,
      action, resource_type, resource_id, metadata
    ) values (
      v_inv.organization_id,
      v_inv.shop_id,
      v_actor,
      'staff',
      'customer_link_invitation.revoked',
      'customer_link_invitation',
      v_inv.id,
      jsonb_build_object('customer_id', v_inv.customer_id)
    );
  end if;

  return jsonb_build_object(
    'id', v_inv.id,
    'revoked', true
  );
end;
$$;

revoke all on function public.revoke_customer_link_invitation(uuid)
  from public, anon;
grant execute on function public.revoke_customer_link_invitation(uuid)
  to authenticated;

create or replace function public.list_customer_link_invitations(
  p_customer_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_organization_id uuid;
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise'
      using errcode = '42501';
  end if;

  select c.organization_id
    into v_organization_id
    from public.customers c
   where c.id = p_customer_id;

  if not found or not exists (
    select 1
      from public.shops s
     where s.organization_id = v_organization_id
       and private.has_shop_access(
         s.id,
         array['organization_owner', 'shop_manager']
       )
  ) then
    raise exception 'Fiche introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'customer_id', i.customer_id,
        'shop_id', i.shop_id,
        'status', case
          when i.accepted_at is not null then 'accepted'
          when i.revoked_at is not null then 'revoked'
          when i.expires_at <= now() then 'expired'
          else 'pending'
        end,
        'expires_at', i.expires_at,
        'accepted_at', i.accepted_at,
        'revoked_at', i.revoked_at,
        'created_at', i.created_at
      )
      order by i.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.customer_link_invitations i
  where i.customer_id = p_customer_id;

  return v_result;
end;
$$;

revoke all on function public.list_customer_link_invitations(uuid)
  from public, anon;
grant execute on function public.list_customer_link_invitations(uuid)
  to authenticated;
