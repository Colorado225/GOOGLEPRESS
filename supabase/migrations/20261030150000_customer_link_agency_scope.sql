-- PressingPro CI — Périmètre agence pour les liaisons actives (gérants)
--
-- Audit du 2027-01-01 (Partie 9 de Client.md) : les demandes de rattachement
-- sont déjà limitées par agence (`has_shop_access` sur `shop_id`), mais
-- `list_active_customer_links` et `revoke_customer_link` autorisaient un
-- `shop_manager` sur toute son organisation via `has_organization_access`.
-- Un gérant d'agence A1 pouvait ainsi lister ou révoquer une liaison créée
-- depuis l'agence A2 de la même organisation.
--
-- Règle corrigée :
--   - propriétaire (`organization_owner`) : périmètre organisation complet ;
--   - gérant (`shop_manager`) : uniquement les liaisons dont la demande
--     approuvée correspondante (`customer_link_requests.shop_id`) relève de
--     son agence effective ;
--   - liaison héritée sans demande approuvée retrouvée : propriétaire seul
--     (aucun gérant ne peut la révoquer par défaut) ;
--   - tout autre rôle (caissier, atelier, coursier, client) : refusé.
--
-- Migration additive : seuls les corps de ces deux RPC sont remplacés, à
-- signatures identiques. Ne pas déployer en production sans validation explicite.

-- ---------------------------------------------------------------------------
-- 1. Liste des liaisons actives, filtrée par agence pour les gérants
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
    and l.status = 'active'
    and (
      -- Propriétaire : toute l'organisation.
      private.has_organization_access(
        l.organization_id, array['organization_owner']
      )
      -- Gérant : uniquement les liaisons créées depuis son agence, prouvées
      -- par la demande approuvée correspondante (jamais par une simple
      -- appartenance à l'organisation).
      or exists (
        select 1
          from public.customer_link_requests r
         where r.status = 'approved'
           and r.organization_id = l.organization_id
           and r.matched_customer_id = l.customer_id
           and r.user_id = l.user_id
           and private.has_shop_access(
             r.shop_id, array['organization_owner', 'shop_manager']
           )
      )
    );

  return v_result;
end;
$$;

revoke all on function public.list_active_customer_links(uuid) from public, anon;
grant execute on function public.list_active_customer_links(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Révocation limitée à l'agence d'origine pour les gérants
-- ---------------------------------------------------------------------------

create or replace function public.revoke_customer_link(p_link_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_link public.customer_account_links%rowtype;
  v_origin_shop_id uuid;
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

  if not found then
    raise exception 'Liaison introuvable ou inaccessible'
      using errcode = '42501';
  end if;

  -- Agence d'origine prouvée par la demande approuvée la plus récente.
  select r.shop_id
    into v_origin_shop_id
    from public.customer_link_requests r
   where r.status = 'approved'
     and r.organization_id = v_link.organization_id
     and r.matched_customer_id = v_link.customer_id
     and r.user_id = v_link.user_id
   order by r.created_at desc
   limit 1;

  if not (
    private.has_organization_access(
      v_link.organization_id, array['organization_owner']
    )
    or (
      v_origin_shop_id is not null
      and private.has_shop_access(
        v_origin_shop_id, array['organization_owner', 'shop_manager']
      )
    )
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
