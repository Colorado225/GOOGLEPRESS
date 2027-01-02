create table public.invitations(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  shop_id uuid, email text, role text not null, token_hash text not null unique,
  invited_by uuid, expires_at timestamptz not null, accepted_at timestamptz, revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organization_id, shop_id) references public.shops(organization_id, id));
alter table public.memberships add column employee_id uuid;
alter table public.memberships add constraint memberships_emp_fk foreign key (organization_id, shop_id, employee_id)
  references public.employees(organization_id, shop_id, id) on delete set null (employee_id);
