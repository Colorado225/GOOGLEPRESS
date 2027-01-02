do $$ begin create role anon nologin; exception when duplicate_object then null; end $$; do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$; do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
drop schema if exists auth cascade; drop schema if exists private cascade; create schema auth; create schema private; drop schema if exists extensions cascade; create schema extensions;
create table auth.users(id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::json->>'sub','')::uuid $$;
create table public.organizations(id uuid primary key default gen_random_uuid(), status text default 'active');
create table public.shops(id uuid primary key default gen_random_uuid(), organization_id uuid references public.organizations(id), status text default 'active', unique (organization_id, id));
create table public.customers(id uuid primary key default gen_random_uuid(), organization_id uuid references public.organizations(id), unique (organization_id, id));
create table public.memberships(id uuid primary key default gen_random_uuid(), user_id uuid, organization_id uuid, shop_id uuid, role text, status text default 'active');
create table public.audit_log(id uuid primary key default gen_random_uuid(), organization_id uuid, shop_id uuid, actor_user_id uuid, actor_type text, action text, resource_type text, resource_id uuid, metadata jsonb, created_at timestamptz default now());
create table public.logistics_tasks(
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, shop_id uuid not null,
  kind text not null check (kind in ('pickup','delivery')), status text not null default 'scheduled' check (status in ('scheduled','en_route','completed','failed','cancelled')),
  customer_id uuid not null, customer_name_snapshot text not null, customer_phone_snapshot text not null,
  address text not null, address_details text, scheduled_date date not null, time_slot text not null,
  fee_xof bigint not null default 0, estimated_bags integer, instructions text, created_by uuid, created_at timestamptz default now(), updated_at timestamptz default now(),
  unique (organization_id, shop_id, customer_id, id),
  foreign key (organization_id, customer_id) references public.customers(organization_id, id));
create table public.pickup_requests(
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, shop_id uuid not null, customer_id uuid,
  requester_user_id uuid, contact_name text, contact_phone_display text, address text not null, address_details text,
  requested_date date, requested_time_slot text, estimated_bags integer, instructions text, status text not null default 'pending',
  staff_notes text, converted_task_id uuid, source text, idempotency_key text, created_at timestamptz default now(), updated_at timestamptz default now(),
  constraint pickup_requests_status_check check (status = any (array['pending'::text,'confirmed'::text,'converted'::text,'cancelled'::text,'rejected'::text])),
  foreign key (organization_id, shop_id, customer_id, converted_task_id) references public.logistics_tasks(organization_id, shop_id, customer_id, id) on delete set null (converted_task_id),
  foreign key (organization_id, shop_id) references public.shops(organization_id, id));
-- trigger de notification existant : simulé, doit se déclencher sur confirmed
create table public.notif_probe(request_id uuid, status text);
create function private.notify_stub() returns trigger language plpgsql as $$ begin
  if old.status is distinct from new.status then insert into public.notif_probe values (new.id, new.status); end if; return new; end $$;
create trigger pickup_requests_notify_status after update of status on public.pickup_requests for each row execute function private.notify_stub();
create function private.has_shop_access(target_shop_id uuid, allowed_roles text[] default null) returns boolean language sql stable security definer set search_path = private, pg_catalog as $$
  select exists (select 1 from public.shops s join public.organizations o on o.id=s.organization_id and o.status='active'
    join public.memberships m on m.organization_id=s.organization_id and (m.shop_id is null or m.shop_id=s.id)
    where s.id=target_shop_id and s.status='active' and m.user_id=auth.uid() and m.status='active' and (allowed_roles is null or m.role=any(allowed_roles))) $$;
grant usage on schema public, private, auth to authenticated, anon;
grant all on all tables in schema public to authenticated;
grant execute on all functions in schema private to authenticated;
