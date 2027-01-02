create table public.employees(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  shop_id uuid not null references public.shops(id),
  legacy_id text, full_name text not null, phone_display text, position text not null,
  status text not null, hired_on date, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint employees_name_chk check (length(btrim(full_name)) >= 1 and length(btrim(full_name)) <= 160),
  constraint employees_position_chk check (length(btrim("position")) >= 1 and length(btrim("position")) <= 120),
  constraint employees_status_chk check (status = any (array['active','inactive','leave'])),
  unique (organization_id, shop_id, id));
create unique index employees_legacy_id_uq on public.employees (shop_id, legacy_id) where legacy_id is not null;
