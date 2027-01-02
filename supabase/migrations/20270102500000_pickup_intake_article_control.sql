-- Jonction du workflow de ramassage : réception article par article, devis
-- corrigé, commande définitive et ticket officiel en une seule transaction.
--
-- Ce que cette migration ajoute à 20270102400000_pickup_intake (comptage des
-- sacs uniquement) :
--
--   1. Estimation serveur figée sur `pickup_requests.declared_estimate` :
--      calculée depuis `service_catalog_items` au moment de la déclaration,
--      jamais depuis un montant du navigateur. Une prestation au kilo est
--      marquée « à peser au pressing » (prix non certain) et non chiffrée.
--   2. `pickup_intake_lines` : une ligne par vêtement réellement contrôlé au
--      comptoir, comparée à la déclaration (quantité, traitement, écart).
--      Le comptage des sacs reste conservé mais ne remplace plus le contrôle
--      des pièces.
--   3. `record_pickup_intake_lines` : exige une ligne pour chaque article
--      déclaré (quantité reçue 0 = article manquant signalé), calcule les prix
--      depuis le catalogue et décide si un devis corrigé est nécessaire.
--   4. `approve_pickup_quote` : le client lié accepte ou refuse le devis
--      corrigé depuis son espace. Aucune commande ne peut être créée avant
--      acceptation quand un écart change le montant.
--   5. `create_order_from_pickup_intake` : conversion atomique et idempotente
--      en commande `orders` via `private.create_order_internal`, liaison de la
--      demande, de la mission et de la réception, émission du document de
--      ticket officiel (`order_ticket_documents`) et notification client.
--      Une contrainte unique interdit deux commandes pour une réception.
--      Un écart qui change le montant impose l'acceptation du devis corrigé
--      par le client avant l'émission du ticket.
--
-- Aucune migration déjà appliquée n'est modifiée dans son corps ; seules les
-- fonctions de notification et les colonnes additives sont mises à jour.
-- Appliquée en production sur waalxvtncxcpbyozhhhp avant le déploiement du
-- frontend correspondant, après validation explicite de l'exploitant et sauvegarde.

-- ---------------------------------------------------------------------------
-- 1. Estimation serveur figée à la déclaration
-- ---------------------------------------------------------------------------

alter table public.pickup_requests
  add column if not exists declared_estimate jsonb,
  add column if not exists converted_order_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'pickup_requests_converted_order_fk'
  ) then
    alter table public.pickup_requests
      add constraint pickup_requests_converted_order_fk
      foreign key (organization_id, shop_id, customer_id, converted_order_id)
      references public.orders (organization_id, shop_id, customer_id, id)
      on delete restrict;
  end if;
end;
$$;

create or replace function private.compute_pickup_declaration_estimate(
  p_shop_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
stable
security definer
set search_path = private, pg_catalog
as $$
declare
  v_item jsonb;
  v_catalog public.service_catalog_items%rowtype;
  v_quantity integer;
  v_lines jsonb := '[]'::jsonb;
  v_known_total bigint := 0;
  v_has_to_weigh boolean := false;
begin
  if p_items is null then
    return null;
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Déclaration de linge invalide' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Ligne déclarée invalide' using errcode = '22023';
    end if;
    begin
      select * into v_catalog
      from public.service_catalog_items
      where id = (v_item ->> 'catalog_item_id')::uuid
        and shop_id = p_shop_id
        and is_active;
    exception when invalid_text_representation then
      raise exception 'Référence catalogue invalide dans la déclaration' using errcode = '22023';
    end;
    if not found then
      raise exception 'Une prestation déclarée n’est plus disponible dans ce catalogue'
        using errcode = '23503';
    end if;

    v_quantity := coalesce((v_item ->> 'quantity')::integer, 0);
    if v_quantity not between 1 and 99 then
      raise exception 'Quantité déclarée invalide' using errcode = '22023';
    end if;

    if v_catalog.pricing_type = 'kilo' then
      v_has_to_weigh := true;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'catalog_item_id', v_catalog.id,
        'name', v_catalog.name,
        'service_label', coalesce(v_catalog.description, 'Prestation'),
        'service_category', v_catalog.service_category,
        'quantity', v_quantity,
        'pricing_type', 'kilo',
        'unit_price_xof', null,
        'subtotal_xof', null,
        'price_certain', false,
        'note', 'À peser au pressing'
      ));
    else
      v_known_total := v_known_total + v_catalog.unit_price_xof * v_quantity;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'catalog_item_id', v_catalog.id,
        'name', v_catalog.name,
        'service_label', coalesce(v_catalog.description, 'Prestation'),
        'service_category', v_catalog.service_category,
        'quantity', v_quantity,
        'pricing_type', 'unit',
        'unit_price_xof', v_catalog.unit_price_xof,
        'subtotal_xof', v_catalog.unit_price_xof * v_quantity,
        'price_certain', true,
        'note', null
      ));
    end if;
  end loop;

  return jsonb_build_object(
    'lines', v_lines,
    'known_total_xof', v_known_total,
    'has_to_weigh', v_has_to_weigh,
    'currency', 'XOF'
  );
end;
$$;

revoke all on function private.compute_pickup_declaration_estimate(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function private.compute_pickup_declaration_estimate(uuid, jsonb)
  to service_role;

create or replace function private.freeze_pickup_declaration_estimate()
returns trigger
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
begin
  new.declared_estimate := private.compute_pickup_declaration_estimate(new.shop_id, new.declared_items);
  return new;
end;
$$;

revoke all on function private.freeze_pickup_declaration_estimate()
  from public, anon, authenticated;
grant execute on function private.freeze_pickup_declaration_estimate() to service_role;

drop trigger if exists pickup_requests_freeze_estimate on public.pickup_requests;
create trigger pickup_requests_freeze_estimate
before insert or update of declared_items on public.pickup_requests
for each row
execute function private.freeze_pickup_declaration_estimate();

-- ---------------------------------------------------------------------------
-- 2. Réception physique : cycle, lignes détaillées, devis corrigé, document
-- ---------------------------------------------------------------------------

alter table public.pickup_intakes
  add column if not exists status text not null default 'received'
    check (status in ('received', 'verifying', 'verified', 'quote_pending', 'converted', 'cancelled')),
  add column if not exists declared_items_snapshot jsonb,
  add column if not exists quote_lines jsonb,
  add column if not exists quote_total_xof bigint check (quote_total_xof is null or quote_total_xof >= 0),
  add column if not exists quote_approved_by uuid references public.profiles(user_id) on delete set null,
  add column if not exists quote_approved_at timestamptz,
  add column if not exists order_id uuid,
  add column if not exists converted_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pickup_intakes_order_uq') then
    alter table public.pickup_intakes add constraint pickup_intakes_order_uq unique (order_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'pickup_intakes_order_fk') then
    alter table public.pickup_intakes
      add constraint pickup_intakes_order_fk
      foreign key (organization_id, shop_id, order_id)
      references public.orders (organization_id, shop_id, id)
      on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'pickup_intakes_converted_chk') then
    alter table public.pickup_intakes
      add constraint pickup_intakes_converted_chk
      check (status <> 'converted' or order_id is not null);
  end if;
end;
$$;

create table if not exists public.pickup_intake_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  shop_id uuid not null,
  intake_id uuid not null references public.pickup_intakes(id) on delete restrict,
  line_index integer not null check (line_index between 0 and 99),
  declared_catalog_item_id uuid,
  catalog_item_id uuid not null references public.service_catalog_items(id) on delete restrict,
  declared_name text,
  name text not null,
  declared_service_label text,
  service_label text not null,
  declared_quantity integer check (
    declared_quantity is null or declared_quantity between 0 and 99
  ),
  received_quantity numeric(8,2) not null check (received_quantity >= 0 and received_quantity <= 999),
  unit_price_xof bigint,
  subtotal_xof bigint,
  price_certain boolean not null default true,
  discrepancy_type text not null default 'none' check (
    discrepancy_type in ('none', 'quantity_diff', 'item_missing', 'item_added', 'treatment_changed')
  ),
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (intake_id, line_index),
  foreign key (organization_id, shop_id)
    references public.shops(organization_id, id) on delete restrict
);

create index if not exists pickup_intake_lines_intake_idx
  on public.pickup_intake_lines (intake_id, line_index);

-- Document de ticket officiel : le PDF est généré par le composant
-- `ReceiptTicket` / `generateTicketPDF`, mais son existence et son émission
-- sont enregistrées côté serveur et consultables uniquement par le personnel
-- de la boutique et le client lié.
create table if not exists public.order_ticket_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  shop_id uuid not null,
  customer_id uuid not null,
  order_id uuid not null,
  ticket_label text not null,
  total_xof bigint not null check (total_xof >= 0),
  lines_count integer not null check (lines_count > 0),
  issued_at timestamptz not null default now(),
  constraint order_ticket_documents_order_uq unique (order_id),
  foreign key (organization_id, shop_id)
    references public.shops(organization_id, id) on delete restrict,
  foreign key (organization_id, shop_id, customer_id, order_id)
    references public.orders (organization_id, shop_id, customer_id, id) on delete restrict
);

create index if not exists order_ticket_documents_customer_idx
  on public.order_ticket_documents (customer_id, issued_at desc);

alter table public.pickup_intakes enable row level security;
alter table public.pickup_intakes force row level security;

alter table public.pickup_intake_lines enable row level security;
alter table public.pickup_intake_lines force row level security;
alter table public.order_ticket_documents enable row level security;
alter table public.order_ticket_documents force row level security;

revoke all on public.pickup_intakes, public.pickup_intake_lines,
  public.order_ticket_documents from anon, authenticated;
grant select on public.pickup_intakes, public.pickup_intake_lines,
  public.order_ticket_documents to authenticated;

-- Un client lié peut lire la réception de ses propres demandes (devis corrigé,
-- état de conversion) et son document de ticket ; il ne peut jamais écrire.
drop policy if exists pickup_intakes_select on public.pickup_intakes;
create policy pickup_intakes_select on public.pickup_intakes
for select to authenticated
using (
  private.has_shop_access(shop_id, array['organization_owner', 'shop_manager', 'cashier', 'workshop'])
  or exists (
    select 1
    from public.logistics_tasks lt
    join public.pickup_requests pr on pr.converted_task_id = lt.id
    where lt.id = pickup_intakes.task_id
      and pr.customer_id is not null
      and private.is_customer_linked(pr.customer_id)
  )
);

drop policy if exists pickup_intake_lines_select on public.pickup_intake_lines;
create policy pickup_intake_lines_select on public.pickup_intake_lines
for select to authenticated
using (
  private.has_shop_access(shop_id, array['organization_owner', 'shop_manager', 'cashier', 'workshop'])
  or exists (
    select 1
    from public.pickup_intakes pi
    join public.logistics_tasks lt on lt.id = pi.task_id
    join public.pickup_requests pr on pr.converted_task_id = lt.id
    where pi.id = pickup_intake_lines.intake_id
      and pr.customer_id is not null
      and private.is_customer_linked(pr.customer_id)
  )
);

drop policy if exists order_ticket_documents_select on public.order_ticket_documents;
create policy order_ticket_documents_select on public.order_ticket_documents
for select to authenticated
using (
  private.has_shop_access(shop_id, array['organization_owner', 'shop_manager', 'cashier', 'workshop'])
  or private.is_customer_linked(customer_id)
);

-- ---------------------------------------------------------------------------
-- 3. Notifications idempotentes (devis, reçu disponible)
-- ---------------------------------------------------------------------------

create or replace function private.enqueue_pickup_customer_notification(
  p_request_id uuid,
  p_suffix text
)
returns void
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_request public.pickup_requests%rowtype;
  v_recipient uuid;
  v_has_push boolean := false;
  v_channels jsonb;
  v_title text;
  v_body text;
begin
  select * into v_request from public.pickup_requests where id = p_request_id;
  if not found then
    return;
  end if;

  v_recipient := v_request.requester_user_id;
  if v_recipient is null and v_request.customer_id is not null then
    select l.user_id
      into v_recipient
    from public.customer_account_links l
    where l.customer_id = v_request.customer_id
      and l.status = 'active'
    order by l.created_at
    limit 1;
  end if;
  if v_recipient is null then
    return;
  end if;

  if v_request.customer_id is not null and exists (
    select 1
    from public.communication_preferences cp
    where cp.customer_id = v_request.customer_id
      and not cp.transactional_in_app
  ) then
    return;
  end if;

  select exists (
    select 1 from public.push_subscriptions ps
    where ps.user_id = v_recipient and not ps.is_revoked
  ) into v_has_push;
  v_channels := case
    when v_has_push then '["in_app","push"]'::jsonb
    else '["in_app"]'::jsonb
  end;

  case v_request.status
    when 'confirmed' then
      v_title := 'Ramassage confirmé';
      v_body := format(
        'Votre ramassage du %s (%s) est confirmé. Préparez vos articles : notre équipe passera à l’adresse indiquée.',
        v_request.requested_date, v_request.requested_time_slot
      );
    when 'needs_info' then
      v_title := 'Précision demandée sur votre ramassage';
      v_body := coalesce(
        nullif(btrim(v_request.staff_notes), ''),
        'Le pressing a besoin d’une précision sur votre demande de ramassage.'
      );
    when 'rejected' then
      v_title := 'Ramassage non confirmé';
      v_body := format(
        'Votre demande de ramassage du %s n’a pas pu être confirmée. Contactez le pressing pour convenir d’un autre moment.%s',
        v_request.requested_date,
        case when v_request.staff_notes is null then ''
             else ' Motif : ' || v_request.staff_notes end
      );
    when 'cancelled' then
      v_title := 'Ramassage annulé';
      v_body := format(
        'Votre demande de ramassage du %s a été annulée.',
        v_request.requested_date
      );
    when 'converted' then
      v_title := 'Commande enregistrée';
      v_body := 'Vos vêtements ont été contrôlés au pressing. Votre commande officielle et son reçu sont disponibles dans votre espace.';
    else
      v_title := 'Demande de ramassage reçue';
      v_body := format(
        'Votre demande de ramassage du %s (%s) est bien reçue. Le pressing vous confirmera avant la tournée.',
        v_request.requested_date, v_request.requested_time_slot
      );
  end case;

  insert into public.notification_outbox (
    organization_id, shop_id, customer_id, recipient_user_id,
    event_key, aggregate_type, aggregate_id, requested_channels, payload
  ) values (
    v_request.organization_id,
    v_request.shop_id,
    v_request.customer_id,
    v_recipient,
    'pickup-request:' || v_request.id::text || ':' || p_suffix,
    'pickup_request',
    v_request.id,
    v_channels,
    jsonb_build_object(
      'event_type', case
        when p_suffix = 'created' then 'pickup_request.created'
        else 'pickup_request.' || v_request.status
      end,
      'pickup_request_id', v_request.id,
      'status', v_request.status,
      'requested_date', v_request.requested_date,
      'requested_time_slot', v_request.requested_time_slot,
      'title', v_title,
      'body', v_body
    )
  )
  on conflict (event_key) do nothing;
end;
$$;

revoke all on function private.enqueue_pickup_customer_notification(uuid, text)
  from public, anon, authenticated;
grant execute on function private.enqueue_pickup_customer_notification(uuid, text)
  to service_role;

create or replace function private.enqueue_pickup_quote_notification(
  p_intake_id uuid,
  p_event text
)
returns void
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_intake public.pickup_intakes%rowtype;
  v_request public.pickup_requests%rowtype;
  v_recipient uuid;
  v_title text;
  v_body text;
begin
  select * into v_intake from public.pickup_intakes where id = p_intake_id;
  if not found then return; end if;
  select * into v_request from public.pickup_requests
   where converted_task_id = (select task_id from public.pickup_intakes where id = p_intake_id)
   order by created_at desc limit 1;
  if not found then return; end if;

  v_recipient := v_request.requester_user_id;
  if v_recipient is null and v_request.customer_id is not null then
    select l.user_id into v_recipient
    from public.customer_account_links l
    where l.customer_id = v_request.customer_id and l.status = 'active'
    order by l.created_at limit 1;
  end if;
  if v_recipient is null then return; end if;
  if v_request.customer_id is not null and exists (
    select 1 from public.communication_preferences cp
    where cp.customer_id = v_request.customer_id and not cp.transactional_in_app
  ) then return; end if;

  if p_event = 'quote_pending' then
    v_title := 'Devis corrigé à valider';
    v_body := format(
      'Le contrôle des vêtements à la réception a modifié votre devis : %s FCFA. Consultez-le et acceptez-le dans votre espace avant l’émission du ticket.',
      coalesce(v_intake.quote_total_xof, 0)
    );
  elsif p_event = 'quote_rejected' then
    v_title := 'Devis corrigé refusé';
    v_body := 'Vous avez refusé le devis corrigé : aucune commande ni ticket n’a été émis. Contactez le pressing.';
  else
    v_title := 'Devis corrigé accepté';
    v_body := 'Votre devis corrigé est accepté : le pressing peut émettre votre commande officielle.';
  end if;

  insert into public.notification_outbox (
    organization_id, shop_id, customer_id, recipient_user_id,
    event_key, aggregate_type, aggregate_id, requested_channels, payload
  ) values (
    v_intake.organization_id, v_intake.shop_id, v_request.customer_id, v_recipient,
    'pickup-intake:' || v_intake.id::text || ':' || p_event,
    'pickup_intake', v_intake.id,
    '["in_app"]'::jsonb,
    jsonb_build_object(
      'event_type', 'pickup_intake.' || p_event,
      'pickup_intake_id', v_intake.id,
      'pickup_request_id', v_request.id,
      'quote_total_xof', v_intake.quote_total_xof,
      'title', v_title,
      'body', v_body
    )
  )
  on conflict (event_key) do nothing;
end;
$$;

revoke all on function private.enqueue_pickup_quote_notification(uuid, text)
  from public, anon, authenticated;
grant execute on function private.enqueue_pickup_quote_notification(uuid, text)
  to service_role;

create or replace function private.enqueue_order_ticket_notification(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_doc public.order_ticket_documents%rowtype;
  v_recipient uuid;
begin
  select * into v_doc from public.order_ticket_documents where order_id = p_order_id;
  if not found then return; end if;

  select l.user_id into v_recipient
  from public.customer_account_links l
  where l.customer_id = v_doc.customer_id and l.status = 'active'
  order by l.created_at limit 1;
  if v_recipient is null then return; end if;
  if exists (
    select 1 from public.communication_preferences cp
    where cp.customer_id = v_doc.customer_id and not cp.transactional_in_app
  ) then return; end if;

  insert into public.notification_outbox (
    organization_id, shop_id, customer_id, recipient_user_id,
    event_key, aggregate_type, aggregate_id, requested_channels, payload
  ) values (
    v_doc.organization_id, v_doc.shop_id, v_doc.customer_id, v_recipient,
    'order-ticket:' || v_doc.order_id::text || ':available',
    'order', v_doc.order_id,
    '["in_app"]'::jsonb,
    jsonb_build_object(
      'event_type', 'order.ticket_available',
      'order_id', v_doc.order_id,
      'ticket_label', v_doc.ticket_label,
      'total_xof', v_doc.total_xof,
      'title', 'Votre reçu est disponible',
      'body', format(
        'Votre reçu officiel %s (%s FCFA) est disponible dans votre espace client.',
        v_doc.ticket_label, v_doc.total_xof
      )
    )
  )
  on conflict (event_key) do nothing;
end;
$$;

revoke all on function private.enqueue_order_ticket_notification(uuid)
  from public, anon, authenticated;
grant execute on function private.enqueue_order_ticket_notification(uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- 4. Contrôle article par article au comptoir
-- ---------------------------------------------------------------------------

create or replace function public.record_pickup_intake_lines(
  p_intake_id uuid,
  p_lines jsonb
)
returns public.pickup_intakes
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_intake public.pickup_intakes%rowtype;
  v_task public.logistics_tasks%rowtype;
  v_request public.pickup_requests%rowtype;
  v_declared jsonb;
  v_declared_line jsonb;
  v_line jsonb;
  v_catalog public.service_catalog_items%rowtype;
  v_declared_catalog public.service_catalog_items%rowtype;
  v_catalog_item_id uuid;
  v_declared_ref uuid;
  v_received_qty numeric;
  v_declared_qty integer;
  v_note text;
  v_discrepancy text;
  v_price_certain boolean;
  v_unit_price bigint;
  v_subtotal bigint;
  v_lines jsonb := '[]'::jsonb;
  v_quote_lines jsonb := '[]'::jsonb;
  v_quote_total bigint := 0;
  v_known_total bigint := 0;
  v_has_to_weigh boolean := false;
  v_uncertain_quote boolean := false;
  v_has_discrepancy boolean := false;
  v_seen uuid[] := array[]::uuid[];
  v_declared_seen uuid[] := array[]::uuid[];
  v_index integer := 0;
  v_status text;
  v_estimate jsonb;
  v_result public.pickup_intakes%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;

  select * into v_intake from public.pickup_intakes where id = p_intake_id for update;
  if not found
     or not private.has_shop_access(
       v_intake.shop_id,
       array['organization_owner', 'shop_manager', 'cashier', 'workshop']
     ) then
    raise exception 'Réception introuvable ou inaccessible' using errcode = '42501';
  end if;
  if v_intake.status = 'converted' or v_intake.order_id is not null then
    raise exception 'Cette réception a déjà été convertie en commande' using errcode = '23514';
  end if;
  if v_intake.status = 'cancelled' then
    raise exception 'Cette réception a été annulée après refus du devis' using errcode = '23514';
  end if;
  if v_intake.quote_approved_at is not null then
    raise exception 'Devis déjà accepté par le client : la réception est verrouillée' using errcode = '23514';
  end if;

  select * into v_task from public.logistics_tasks where id = v_intake.task_id;
  if not found or v_task.kind <> 'pickup' then
    raise exception 'Mission de collecte introuvable' using errcode = '23514';
  end if;
  select * into v_request
  from public.pickup_requests
  where converted_task_id = v_task.id and shop_id = v_task.shop_id
  order by created_at desc
  limit 1
  for update;
  if not found then
    raise exception 'Aucune demande déclarée n’est liée à cette collecte' using errcode = '23514';
  end if;

  v_declared := v_request.declared_items;
  if v_declared is null then
    v_declared := '[]'::jsonb;
  end if;

  if p_lines is null
     or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'Contrôlez entre 1 et 50 lignes de vêtements' using errcode = '22023';
  end if;

  -- Chaque ligne transmise doit référencer une prestation active de la boutique.
  for v_line in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_line) <> 'object' then
      raise exception 'Chaque ligne réceptionnée doit être un objet' using errcode = '22023';
    end if;
    begin
      v_catalog_item_id := (v_line ->> 'catalog_item_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'Référence catalogue invalide dans le contrôle' using errcode = '22023';
    end;
    if v_catalog_item_id is null then
      raise exception 'Référence catalogue manquante dans le contrôle' using errcode = '22023';
    end if;
    if v_catalog_item_id = any(v_seen) then
      raise exception 'Une même prestation ne peut pas être contrôlée deux fois' using errcode = '22023';
    end if;
    v_seen := v_seen || v_catalog_item_id;

    select * into v_catalog
    from public.service_catalog_items
    where id = v_catalog_item_id and shop_id = v_intake.shop_id and is_active;
    if not found then
      raise exception 'Prestation introuvable ou inactive dans le catalogue de cette agence'
        using errcode = '23503';
    end if;

    if jsonb_typeof(v_line -> 'received_quantity') <> 'number' then
      raise exception 'Chaque ligne doit indiquer une quantité reçue numérique' using errcode = '22023';
    end if;
    v_received_qty := (v_line ->> 'received_quantity')::numeric;
    if v_received_qty = 'NaN'::numeric
       or v_received_qty < 0 or v_received_qty > 999
       or (v_catalog.pricing_type = 'unit' and v_received_qty <> trunc(v_received_qty)) then
      raise exception 'Quantité reçue invalide pour cette prestation' using errcode = '22023';
    end if;

    v_note := nullif(btrim(coalesce(v_line ->> 'note', '')), '');
    if length(coalesce(v_note, '')) > 500 then
      raise exception 'La note de la ligne dépasse 500 caractères' using errcode = '22023';
    end if;

    -- Comparaison avec la déclaration originale (figée). Le comptoir peut
    -- préciser `declared_catalog_item_id` quand il modifie le traitement
    -- d'une ligne déclarée ; sans cette précision, la correspondance se fait
    -- sur la prestation elle-même.
    v_declared_qty := null;
    v_declared_line := null;
    begin
      v_declared_ref := (v_line ->> 'declared_catalog_item_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'Référence de la ligne déclarée invalide' using errcode = '22023';
    end;

    if v_declared_ref is not null then
      for v_declared_line in
        select value from jsonb_array_elements(v_declared)
        where (value ->> 'catalog_item_id')::uuid = v_declared_ref
      loop
        v_declared_qty := coalesce((v_declared_line ->> 'quantity')::integer, 0);
        v_declared_seen := v_declared_seen || v_declared_ref;
      end loop;
      if v_declared_qty is null then
        raise exception 'La ligne déclarée référencée n’existe pas dans la demande'
          using errcode = '22023';
      end if;
      if v_declared_ref = any(v_declared_seen[1:array_length(v_declared_seen, 1) - 1]) then
        raise exception 'Une ligne déclarée ne peut pas être contrôlée deux fois'
          using errcode = '22023';
      end if;
      if v_declared_ref <> v_catalog_item_id then
        v_discrepancy := 'treatment_changed';
      elsif v_declared_qty > 0 and v_received_qty = 0 then
        v_discrepancy := 'item_missing';
      elsif v_declared_qty <> v_received_qty then
        v_discrepancy := 'quantity_diff';
      else
        v_discrepancy := 'none';
      end if;
    else
      for v_declared_line in
        select value from jsonb_array_elements(v_declared)
        where (value ->> 'catalog_item_id')::uuid = v_catalog_item_id
      loop
        v_declared_qty := coalesce((v_declared_line ->> 'quantity')::integer, 0);
        v_declared_seen := v_declared_seen || v_catalog_item_id;
      end loop;

      if v_declared_qty is null then
        v_discrepancy := 'item_added';
      elsif v_declared_qty > 0 and v_received_qty = 0 then
        v_discrepancy := 'item_missing';
      elsif v_declared_qty <> v_received_qty then
        v_discrepancy := 'quantity_diff';
      else
        v_discrepancy := 'none';
      end if;
    end if;

    -- Prix recalculé depuis le catalogue : jamais accepté du navigateur.
    -- Le poids étant relevé au comptoir, la ligne réceptionnée est chiffrée,
    -- mais l'estimation initiale était incertaine : le client doit approuver
    -- le devis corrigé avant l'émission du ticket.
    v_price_certain := true;
    v_unit_price := v_catalog.unit_price_xof;
    v_subtotal := round(v_unit_price * v_received_qty)::bigint;
    v_quote_total := v_quote_total + v_subtotal;
    v_known_total := v_known_total + v_subtotal;
    if v_catalog.pricing_type = 'kilo' then
      v_has_to_weigh := true;
      v_uncertain_quote := true;
    end if;

    if v_discrepancy <> 'none' or v_note is not null then
      v_has_discrepancy := true;
    end if;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'line_index', v_index,
      'declared_catalog_item_id', case
        when v_declared_qty is null then null
        else coalesce(v_declared_ref, v_catalog_item_id)
      end,
      'catalog_item_id', v_catalog.id,
      'declared_name', v_declared_line ->> 'name',
      'name', v_catalog.name,
      'declared_service_label', v_declared_line ->> 'service_label',
      'service_label', coalesce(v_catalog.description, 'Prestation'),
      'declared_quantity', v_declared_qty,
      'received_quantity', v_received_qty,
      'unit_price_xof', v_unit_price,
      'subtotal_xof', v_subtotal,
      'price_certain', v_price_certain,
      'discrepancy_type', v_discrepancy,
      'note', v_note
    ));
    v_quote_lines := v_quote_lines || jsonb_build_array(jsonb_build_object(
      'catalog_item_id', v_catalog.id,
      'name', v_catalog.name,
      'service_label', coalesce(v_catalog.description, 'Prestation'),
      'quantity', v_received_qty,
      'unit_price_xof', v_unit_price,
      'subtotal_xof', v_subtotal,
      'price_certain', v_price_certain,
      'discrepancy_type', v_discrepancy
    ));
    v_index := v_index + 1;
  end loop;

  -- Tout article déclaré doit être contrôlé, même pour signaler 0 pièce reçue.
  if jsonb_array_length(v_declared) > 0 then
    for v_declared_line in select value from jsonb_array_elements(v_declared) loop
      if not coalesce((v_declared_line ->> 'catalog_item_id')::uuid = any(v_declared_seen), false) then
        raise exception
          'Chaque vêtement déclaré doit être contrôlé : il manque une ligne pour %',
          coalesce(v_declared_line ->> 'name', 'un article déclaré')
          using errcode = '22023';
      end if;
    end loop;
  else
    -- Demandes historiques sans déclaration : les lignes sont enregistrées
    -- telles quelles, sans comparaison possible avec une déclaration absente.
    v_quote_lines := '[]'::jsonb;
    for v_line in select value from jsonb_array_elements(v_lines) loop
      v_quote_lines := v_quote_lines || jsonb_build_array(jsonb_build_object(
        'catalog_item_id', v_line ->> 'catalog_item_id',
        'name', v_line ->> 'name',
        'service_label', v_line ->> 'service_label',
        'quantity', v_line ->> 'received_quantity',
        'unit_price_xof', v_line ->> 'unit_price_xof',
        'subtotal_xof', v_line ->> 'subtotal_xof',
        'price_certain', v_line ->> 'price_certain',
        'discrepancy_type', 'none'
      ));
    end loop;
    v_has_discrepancy := false;
  end if;

  -- Un écart ou une estimation initialement incertaine (kilo / tarif modifié)
  -- impose un devis corrigé accepté par le client avant le ticket définitif.
  v_estimate := v_request.declared_estimate;
  if v_estimate is null then
    v_estimate := private.compute_pickup_declaration_estimate(v_request.shop_id, v_declared);
  end if;
  if v_has_to_weigh
     or coalesce((v_estimate ->> 'has_to_weigh')::boolean, false)
     or v_known_total <> coalesce((v_estimate ->> 'known_total_xof')::bigint, v_known_total) then
    v_uncertain_quote := true;
  end if;

  v_status := case
    when v_has_discrepancy or v_uncertain_quote then 'quote_pending'
    else 'verified'
  end;

  delete from public.pickup_intake_lines where intake_id = v_intake.id;
  insert into public.pickup_intake_lines (
    organization_id, shop_id, intake_id, line_index,
    declared_catalog_item_id, catalog_item_id,
    declared_name, name, declared_service_label, service_label,
    declared_quantity, received_quantity,
    unit_price_xof, subtotal_xof, price_certain, discrepancy_type, note
  )
  select
    v_intake.organization_id, v_intake.shop_id, v_intake.id,
    (item ->> 'line_index')::integer,
    (item ->> 'declared_catalog_item_id')::uuid,
    (item ->> 'catalog_item_id')::uuid,
    item ->> 'declared_name', item ->> 'name',
    item ->> 'declared_service_label', item ->> 'service_label',
    (item ->> 'declared_quantity')::integer,
    (item ->> 'received_quantity')::numeric,
    (item ->> 'unit_price_xof')::bigint,
    (item ->> 'subtotal_xof')::bigint,
    (item ->> 'price_certain')::boolean,
    item ->> 'discrepancy_type', item ->> 'note'
  from jsonb_array_elements(v_lines) as item;

  update public.pickup_intakes
     set status = v_status,
         declared_items_snapshot = v_declared,
         quote_lines = v_quote_lines,
         quote_total_xof = v_quote_total,
         quote_approved_by = null,
         quote_approved_at = null,
         updated_at = now()
   where id = v_intake.id
   returning * into v_result;

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_intake.organization_id, v_intake.shop_id, v_actor, 'staff',
    'pickup.intake_lines_recorded', 'pickup_intake', v_intake.id,
    jsonb_build_object(
      'status', v_status,
      'lines_count', jsonb_array_length(v_lines),
      'has_discrepancy', v_has_discrepancy,
      'quote_total_xof', v_quote_total
    )
  );

  if v_status = 'quote_pending' then
    perform private.enqueue_pickup_quote_notification(v_intake.id, 'quote_pending');
  end if;

  return v_result;
end;
$$;

revoke all on function public.record_pickup_intake_lines(uuid, jsonb) from public, anon;
grant execute on function public.record_pickup_intake_lines(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Décision du client sur le devis corrigé
-- ---------------------------------------------------------------------------

create or replace function public.approve_pickup_quote(
  p_intake_id uuid,
  p_accept boolean
)
returns public.pickup_intakes
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_intake public.pickup_intakes%rowtype;
  v_request public.pickup_requests%rowtype;
  v_result public.pickup_intakes%rowtype;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;
  if p_accept is null then
    raise exception 'Indiquez si vous acceptez ou refusez le devis corrigé' using errcode = '22023';
  end if;

  select * into v_intake from public.pickup_intakes where id = p_intake_id for update;
  if not found then
    raise exception 'Devis introuvable' using errcode = '42501';
  end if;

  select * into v_request
  from public.pickup_requests
  where converted_task_id = (select task_id from public.pickup_intakes where id = p_intake_id)
    and shop_id = v_intake.shop_id
  order by created_at desc limit 1;
  if not found
     or not (
       v_request.requester_user_id = v_actor
       or (v_request.customer_id is not null and private.is_customer_linked(v_request.customer_id))
     ) then
    raise exception 'Ce devis ne concerne pas votre compte' using errcode = '42501';
  end if;

  if v_intake.status = 'verified' and v_intake.quote_approved_at is not null and p_accept then
    return v_intake;
  end if;
  if v_intake.status = 'cancelled' and not p_accept then
    return v_intake;
  end if;
  if v_intake.status <> 'quote_pending' then
    raise exception 'Aucun devis corrigé n’attend votre décision' using errcode = '23514';
  end if;

  update public.pickup_intakes
     set status = case when p_accept then 'verified' else 'cancelled' end,
         quote_approved_by = case when p_accept then v_actor else null end,
         quote_approved_at = case when p_accept then now() else null end,
         updated_at = now()
   where id = v_intake.id
   returning * into v_result;

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_intake.organization_id, v_intake.shop_id, v_actor, 'customer',
    case when p_accept then 'pickup.quote_approved' else 'pickup.quote_rejected' end,
    'pickup_intake', v_intake.id,
    jsonb_build_object('quote_total_xof', v_intake.quote_total_xof)
  );

  perform private.enqueue_pickup_quote_notification(
    v_intake.id,
    case when p_accept then 'quote_approved' else 'quote_rejected' end
  );

  return v_result;
end;
$$;

revoke all on function public.approve_pickup_quote(uuid, boolean) from public, anon;
grant execute on function public.approve_pickup_quote(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Conversion atomique en commande définitive + ticket officiel
-- ---------------------------------------------------------------------------

create or replace function public.create_order_from_pickup_intake(
  p_intake_id uuid
)
returns public.orders
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_actor uuid := auth.uid();
  v_intake public.pickup_intakes%rowtype;
  v_task public.logistics_tasks%rowtype;
  v_request public.pickup_requests%rowtype;
  v_order public.orders%rowtype;
  v_existing public.orders%rowtype;
  v_lines jsonb := '[]'::jsonb;
  v_line jsonb;
  v_order_key text;
  v_promised_at timestamptz;
  v_ticket_recipient uuid;
begin
  if v_actor is null then
    raise exception 'Session authentifiée requise' using errcode = '42501';
  end if;

  -- 1. Verrouiller la réception : sérialise les clics répétés et les reprises
  --    réseau (le second appel relit l'état converti et renvoie la commande).
  select * into v_intake from public.pickup_intakes where id = p_intake_id for update;
  if not found then
    raise exception 'Réception introuvable' using errcode = '42501';
  end if;
  if not private.has_shop_access(
       v_intake.shop_id,
       array['organization_owner', 'shop_manager', 'cashier']
     ) then
    raise exception
      'Seul le propriétaire, le gérant ou le caissier peut émettre la commande définitive'
      using errcode = '42501';
  end if;

  if v_intake.status = 'converted' and v_intake.order_id is not null then
    select * into v_existing from public.orders where id = v_intake.order_id;
    if found then
      return v_existing;
    end if;
  end if;
  if v_intake.order_id is not null then
    raise exception 'Cette réception possède déjà une commande' using errcode = '23505';
  end if;

  -- 2. Vérifier que la réception est validée (et le devis accepté si requis).
  if v_intake.status = 'quote_pending' then
    raise exception 'Le devis corrigé doit être accepté par le client avant l’émission du ticket'
      using errcode = '23514';
  end if;
  if v_intake.status = 'cancelled' then
    raise exception 'La réception a été annulée : aucune commande ne peut être créée'
      using errcode = '23514';
  end if;
  if v_intake.status <> 'verified' then
    raise exception 'Contrôlez les vêtements reçus avant de créer la commande'
      using errcode = '23514';
  end if;

  select * into v_task from public.logistics_tasks where id = v_intake.task_id for update;
  if not found or v_task.kind <> 'pickup' or v_task.status <> 'completed' then
    raise exception 'Mission de collecte invalide pour cette réception' using errcode = '23514';
  end if;

  select * into v_request
  from public.pickup_requests
  where converted_task_id = v_task.id and shop_id = v_task.shop_id
  order by created_at desc limit 1
  for update;
  if not found or v_request.customer_id is null then
    raise exception 'Demande de ramassage ou fiche client introuvable' using errcode = '23514';
  end if;
  if v_request.status not in ('confirmed', 'converted')
     or v_request.converted_order_id is not null then
    raise exception 'Cette demande a déjà été convertie ou n’est plus active' using errcode = '23514';
  end if;

  -- 3. Construire les lignes à partir du contrôle physique réellement validé.
  for v_line in
    select to_jsonb(l)
    from public.pickup_intake_lines l
    where l.intake_id = v_intake.id
      and l.received_quantity > 0
    order by l.line_index
  loop
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'catalog_item_id', v_line ->> 'catalog_item_id',
      'quantity', v_line -> 'received_quantity'
    ));
  end loop;

  if jsonb_array_length(v_lines) = 0 then
    raise exception 'Aucun vêtement reçu : impossible de créer une commande' using errcode = '23514';
  end if;

  -- 4. Clé d'idempotence déterministe dérivée de la réception : une seule
  --    commande par réception, garantie aussi par `pickup_intakes.order_id uq`.
  v_order_key := 'pickup-intake-' || v_intake.id::text;
  v_promised_at := now() + interval '3 days';

  select * into v_order
  from private.create_order_internal(
    v_intake.shop_id,
    v_request.customer_id,
    v_lines,
    v_promised_at,
    v_order_key,
    'pressing',
    'standard',
    null,
    null,
    null,
    coalesce(v_intake.anomaly_note, v_request.instructions),
    'home_pickup',
    'counter_pickup',
    v_request.address,
    v_request.address_details,
    v_request.requested_date,
    v_request.requested_time_slot,
    null,
    null,
    null,
    null,
    'staff',
    v_actor
  );

  -- 5. Relier les trois objets et verrouiller la conversion.
  update public.pickup_intakes
     set status = 'converted',
         order_id = v_order.id,
         converted_at = now(),
         updated_at = now()
   where id = v_intake.id;

  update public.pickup_requests
     set status = 'converted',
         converted_order_id = v_order.id,
         updated_at = now()
   where id = v_request.id;

  update public.logistics_tasks
     set order_id = v_order.id,
         order_ticket_label_snapshot = v_order.ticket_label,
         updated_at = now()
   where id = v_task.id;

  -- 6. Ticket officiel dans l'espace client (même modèle `ReceiptTicket` /
  --    `generateTicketPDF`), consultable par RLS uniquement par le client lié
  --    et le personnel de la boutique.
  insert into public.order_ticket_documents (
    organization_id, shop_id, customer_id, order_id, ticket_label, total_xof, lines_count
  ) values (
    v_order.organization_id, v_order.shop_id, v_order.customer_id,
    v_order.id, v_order.ticket_label, v_order.total_xof,
    jsonb_array_length(v_order.lines)
  );

  select l.user_id into v_ticket_recipient
  from public.customer_account_links l
  where l.customer_id = v_order.customer_id and l.status = 'active'
  order by l.created_at limit 1;

  insert into public.order_events (
    organization_id, shop_id, order_id, event_type,
    visibility, actor_type, actor_user_id, payload
  ) values (
    v_order.organization_id, v_order.shop_id, v_order.id,
    'order.ticket_issued', 'customer', 'staff', v_actor,
    jsonb_build_object(
      'ticket_label', v_order.ticket_label,
      'pickup_request_id', v_request.id,
      'pickup_intake_id', v_intake.id,
      'task_id', v_task.id
    )
  );

  insert into public.audit_log (
    organization_id, shop_id, actor_user_id, actor_type,
    action, resource_type, resource_id, metadata
  ) values (
    v_order.organization_id, v_order.shop_id, v_actor, 'staff',
    'pickup.order_created', 'order', v_order.id,
    jsonb_build_object(
      'ticket_label', v_order.ticket_label,
      'total_xof', v_order.total_xof,
      'pickup_request_id', v_request.id,
      'pickup_intake_id', v_intake.id,
      'task_id', v_task.id
    )
  );

  perform private.enqueue_order_ticket_notification(v_order.id);

  return v_order;
end;
$$;

revoke all on function public.create_order_from_pickup_intake(uuid) from public, anon;
grant execute on function public.create_order_from_pickup_intake(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Temps réel
-- ---------------------------------------------------------------------------

do $$
declare
  v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array[
      'pickup_intakes', 'pickup_intake_lines', 'order_ticket_documents'
    ] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end;
$$;
