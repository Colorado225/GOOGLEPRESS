-- Comptes coursiers par invitation e-mail.
--
-- Flux :
--  1. Propriétaire/gérant : create_staff_invitation(shop, employee, email, token_hash)
--     crée une invitation de rôle 'courier' liée à la fiche employé.
--  2. Le coursier ouvre le lien, se connecte avec le même e-mail, puis
--     accept_staff_invitation(token_hash) crée (ou met à jour) son membership
--     avec employee_id = la fiche, et marque l'invitation acceptée. Atomique.
--
-- Le jeton n'est jamais stocké : le client envoie son empreinte sha256 (même
-- modèle que les invitations client). APPLIQUÉE EN PRODUCTION le 2027-01-02 :
-- registre 20270102045359 courier_invitation_accept.

alter table public.invitations add column if not exists employee_id uuid;

alter table public.invitations
  drop constraint if exists invitations_employee_fk;
alter table public.invitations
  add constraint invitations_employee_fk
  foreign key (organization_id, shop_id, employee_id)
  references public.employees (organization_id, shop_id, id)
  on delete restrict;

alter table public.invitations
  drop constraint if exists invitations_courier_employee_chk;
alter table public.invitations
  add constraint invitations_courier_employee_chk
  check (
    (role = 'courier' and employee_id is not null)
    or (role <> 'courier' and employee_id is null)
  );

-- Une seule invitation en attente par fiche.
create unique index if not exists invitations_pending_employee_uq
  on public.invitations (employee_id)
  where employee_id is not null and accepted_at is null and revoked_at is null;

-- Une fiche employé ne peut être liée qu'à un seul compte actif par boutique.
create unique index if not exists memberships_shop_employee_uq
  on public.memberships (shop_id, employee_id)
  where employee_id is not null and status <> 'disabled';

create or replace function public.create_staff_invitation(
  p_shop_id uuid,
  p_employee_id uuid,
  p_email text,
  p_token_hash text
)
returns uuid
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_shop public.shops%rowtype;
  v_employee public.employees%rowtype;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id uuid;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  if not private.has_shop_access(p_shop_id, array['organization_owner', 'shop_manager']) then
    raise exception 'Accès refusé : réservé au propriétaire ou au gérant' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Adresse e-mail invalide' using errcode = '22023';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Empreinte de jeton invalide' using errcode = '22023';
  end if;

  select * into v_shop from public.shops where id = p_shop_id;
  if not found then
    raise exception 'Boutique introuvable' using errcode = '42501';
  end if;

  select * into v_employee from public.employees
   where id = p_employee_id and shop_id = p_shop_id;
  if not found then
    raise exception 'Fiche employé introuvable dans cette boutique' using errcode = '22023';
  end if;
  if v_employee.status <> 'active' then
    raise exception 'Seule une fiche active peut recevoir une invitation' using errcode = '23514';
  end if;

  -- Renvoyer une invitation remplace les précédentes encore en attente pour la fiche.
  update public.invitations
     set revoked_at = now()
   where employee_id = p_employee_id and accepted_at is null and revoked_at is null;

  insert into public.invitations (
    organization_id, shop_id, email, role, token_hash, invited_by, expires_at, employee_id
  ) values (
    v_shop.organization_id, p_shop_id, v_email, 'courier', p_token_hash, v_actor,
    now() + interval '72 hours', p_employee_id
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.accept_staff_invitation(
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_inv public.invitations%rowtype;
  v_email text;
  v_employee public.employees%rowtype;
  v_member public.memberships%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invitation introuvable' using errcode = '22023';
  end if;

  select * into v_inv from public.invitations
   where token_hash = p_token_hash for update;
  if not found or v_inv.role <> 'courier' then
    raise exception 'Invitation introuvable' using errcode = '22023';
  end if;
  if v_inv.revoked_at is not null then
    raise exception 'Invitation révoquée' using errcode = '22023';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'Invitation déjà utilisée' using errcode = '22023';
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'Invitation expirée' using errcode = '22023';
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = v_actor;
  if v_email is null or v_email <> lower(coalesce(v_inv.email, '')) then
    raise exception 'Cette invitation est destinée à une autre adresse e-mail' using errcode = '42501';
  end if;

  select * into v_employee from public.employees
   where id = v_inv.employee_id and shop_id = v_inv.shop_id and organization_id = v_inv.organization_id;
  if not found or v_employee.status <> 'active' then
    raise exception 'La fiche du coursier n’est plus active' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.memberships m
     where m.shop_id = v_inv.shop_id and m.employee_id = v_inv.employee_id
       and m.status <> 'disabled' and m.user_id <> v_actor
  ) then
    raise exception 'Cette fiche est déjà reliée à un autre compte' using errcode = '23505';
  end if;

  select * into v_member from public.memberships
   where user_id = v_actor and organization_id = v_inv.organization_id
     and shop_id is not distinct from v_inv.shop_id;

  if found then
    if v_member.role <> 'courier' then
      raise exception 'Vous avez déjà un autre rôle dans cette boutique' using errcode = '23505';
    end if;
    update public.memberships
       set employee_id = v_inv.employee_id, status = 'active', updated_at = now()
     where id = v_member.id;
  else
    insert into public.memberships (
      organization_id, shop_id, user_id, employee_id, role, status
    ) values (
      v_inv.organization_id, v_inv.shop_id, v_actor, v_inv.employee_id, 'courier', 'active'
    );
  end if;

  update public.invitations set accepted_at = now() where id = v_inv.id;

  return jsonb_build_object(
    'shop_id', v_inv.shop_id,
    'employee_id', v_inv.employee_id,
    'role', 'courier'
  );
end;
$$;

revoke all on function public.create_staff_invitation(uuid, uuid, text, text) from public, anon;
grant execute on function public.create_staff_invitation(uuid, uuid, text, text) to authenticated;
revoke all on function public.accept_staff_invitation(text) from public, anon;
grant execute on function public.accept_staff_invitation(text) to authenticated;
