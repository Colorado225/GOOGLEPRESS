alter table public.logistics_tasks
  add column assigned_employee_id uuid,
  add column assigned_employee_name_snapshot text,
  add column started_at timestamptz, add column completed_at timestamptz,
  add column collected_bags integer, add column issue_reason text, add column issue_notes text,
  add column estimated_bags_dummy integer;
alter table public.logistics_tasks drop column estimated_bags_dummy;
create table public.employees(id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), shop_id uuid not null references public.shops(id), full_name text not null, status text not null default 'active', unique (organization_id, shop_id, id));
alter table public.logistics_tasks add constraint logistics_tasks_assignee_fk foreign key (organization_id, shop_id, assigned_employee_id) references public.employees(organization_id, shop_id, id) on delete set null (assigned_employee_id);
alter table public.memberships add column employee_id uuid;
create function private.is_assigned_employee(target_employee_id uuid) returns boolean language sql stable security definer set search_path = private, pg_catalog as $$
  select exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.employee_id = target_employee_id and m.status = 'active') $$;
