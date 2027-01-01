-- PressingPro CI — Miroir CRM normalisé depuis l'instantané d'agence
--
-- Contexte (audit du 2027-01-01) : l'ERP comptoir (POS / Clients) persiste les
-- fiches clients dans `public.workspace_snapshots.data -> 'customers'`
-- (identifiants locaux texte, téléphone affiché). La table normalisée
-- `public.customers` — lue par `list_customer_link_candidates` et référencée
-- par `public.customer_account_links` — n'est alimentée par aucun parcours
-- applicatif : sans pont, la vérification d'une demande de rattachement ne
-- trouverait jamais la fiche du client en production réelle.
--
-- Cette migration additive crée un miroir dérivé, côté serveur uniquement :
--   1. `private.normalize_snapshot_phone_e164(text)` : réplique exacte de
--      `normalizePhoneToE164()` (TypeScript) pour les numéros saisis au
--      comptoir (format ivoirien à 10 chiffres ou international).
--   2. `private.mirror_snapshot_customers(uuid, jsonb)` : projette chaque
--      fiche de l'instantané dans `public.customers` (clé stable
--      `(organization_id, legacy_id)`), en ignorant proprement toute fiche
--      inexploitable. Le numéro vérifié reste calculé à partir de la fiche
--      CRM persistée côté serveur, jamais d'une valeur libre du navigateur
--      au moment de l'approbation.
--   3. Déclencheur `AFTER INSERT/UPDATE` sur `workspace_snapshots`, actif
--      uniquement lorsque la section `customers` change réellement. Le
--      miroir est best-effort : un échec du miroir ne doit jamais bloquer
--      la sauvegarde métier existante (`save_workspace_snapshot`).
--   4. Rattrapage unique des instantanés existants au déploiement.
--
-- Aucune migration déjà appliquée n'est modifiée. Aucun droit nouveau n'est
-- accordé aux rôles `anon`/`authenticated` sur les fonctions privées : elles
-- ne sont exécutées que par le déclencheur (SECURITY DEFINER) et par la
-- présente migration. Ne pas déployer en production sans validation explicite.

-- ---------------------------------------------------------------------------
-- 1. Normalisation téléphonique server-side (miroir de normalizePhoneToE164)
-- ---------------------------------------------------------------------------

create or replace function private.normalize_snapshot_phone_e164(p_raw text)
returns text
language plpgsql
immutable
set search_path = private, pg_catalog
as $$
declare
  v_compact text := regexp_replace(coalesce(p_raw, ''), '[\s().-]', '', 'g');
begin
  if v_compact = '' then
    return null;
  end if;

  if v_compact ~ '^\+[1-9][0-9]{6,14}$' then
    return v_compact;
  elsif v_compact ~ '^00[1-9][0-9]{6,14}$' then
    return '+' || substr(v_compact, 3);
  elsif v_compact ~ '^225[0-9]{10}$' then
    return '+' || v_compact;
  elsif v_compact ~ '^0[0-9]{9}$' then
    return '+225' || v_compact;
  end if;

  return null;
end;
$$;

revoke all on function private.normalize_snapshot_phone_e164(text)
  from public, anon, authenticated;
grant execute on function private.normalize_snapshot_phone_e164(text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 2. Miroir d'une section `customers` d'instantané vers `public.customers`
-- ---------------------------------------------------------------------------

create or replace function private.mirror_snapshot_customers(
  p_organization_id uuid,
  p_customers jsonb
)
returns void
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
declare
  v_item jsonb;
  v_legacy_id text;
  v_full_name text;
  v_phone_display text;
  v_phone_e164 text;
  v_address text;
  v_deposits_count integer;
  v_balance_xof bigint;
  v_loyalty numeric;
  v_is_vip boolean;
  v_existing_id uuid;
begin
  if p_organization_id is null
     or p_customers is null
     or jsonb_typeof(p_customers) <> 'array' then
    return;
  end if;

  for v_item in select value from jsonb_array_elements(p_customers)
  loop
    -- Une fiche inexploitable ne doit jamais interrompre les suivantes ni,
    -- a fortiori, la sauvegarde de l'instantané qui a déclenché le miroir.
    begin
      if jsonb_typeof(v_item) <> 'object' then
        continue;
      end if;

      v_legacy_id := nullif(btrim(coalesce(v_item ->> 'id', '')), '');
      v_full_name := nullif(btrim(coalesce(v_item ->> 'name', '')), '');
      v_phone_display := nullif(btrim(coalesce(v_item ->> 'phone', '')), '');

      if v_legacy_id is null
         or length(v_legacy_id) > 160
         or v_full_name is null
         or length(v_full_name) > 160
         or v_phone_display is null
         or length(v_phone_display) < 3 then
        continue;
      end if;

      v_phone_e164 := private.normalize_snapshot_phone_e164(v_phone_display);
      v_address := nullif(btrim(coalesce(v_item ->> 'address', '')), '');
      v_deposits_count := greatest(
        0,
        coalesce(nullif(v_item ->> 'depositsCount', '')::numeric, 0)::integer
      );
      v_balance_xof := round(
        coalesce(nullif(v_item ->> 'balance', '')::numeric, 0)
      )::bigint;

      v_loyalty := coalesce(nullif(v_item ->> 'loyaltyDiscountPercent', '')::numeric, 0);
      if v_loyalty < 0 or v_loyalty > 100 then
        continue;
      end if;

      v_is_vip := coalesce(nullif(v_item ->> 'isVip', '')::boolean, false);

      select c.id
        into v_existing_id
        from public.customers c
       where c.organization_id = p_organization_id
         and c.legacy_id = v_legacy_id
       for update;

      if found then
        update public.customers
           set full_name = v_full_name,
               phone_display = v_phone_display,
               phone_e164 = v_phone_e164,
               address = v_address,
               deposits_count = v_deposits_count,
               balance_xof = v_balance_xof,
               loyalty_discount_percent = v_loyalty,
               is_vip = v_is_vip,
               updated_at = now()
         where id = v_existing_id;
        continue;
      end if;

      -- Le numéro normalisé est unique par organisation : si une autre
      -- fiche normalisée porte déjà ce numéro exact (même personne saisie
      -- dans une autre agence), elle représente déjà le candidat ; ne pas
      -- créer de doublon et ne pas échouer.
      if v_phone_e164 is not null and exists (
        select 1
          from public.customers c
         where c.organization_id = p_organization_id
           and c.phone_e164 = v_phone_e164
      ) then
        continue;
      end if;

      insert into public.customers (
        organization_id,
        legacy_id,
        full_name,
        phone_display,
        phone_e164,
        address,
        deposits_count,
        balance_xof,
        loyalty_discount_percent,
        is_vip
      ) values (
        p_organization_id,
        v_legacy_id,
        v_full_name,
        v_phone_display,
        v_phone_e164,
        v_address,
        v_deposits_count,
        v_balance_xof,
        v_loyalty,
        v_is_vip
      );
    exception when others then
      -- Best-effort par fiche : la fiche suivante (et la sauvegarde) continue.
      continue;
    end;
  end loop;
end;
$$;

revoke all on function private.mirror_snapshot_customers(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function private.mirror_snapshot_customers(uuid, jsonb)
  to service_role;

-- ---------------------------------------------------------------------------
-- 3. Déclencheur sur l'instantané (section `customers` uniquement)
-- ---------------------------------------------------------------------------

create or replace function private.trigger_mirror_snapshot_customers()
returns trigger
language plpgsql
security definer
set search_path = private, pg_catalog
as $$
begin
  if tg_op = 'UPDATE'
     and (new.data -> 'customers') is not distinct from (old.data -> 'customers') then
    return new;
  end if;

  if jsonb_typeof(new.data -> 'customers') = 'array' then
    begin
      perform private.mirror_snapshot_customers(
        new.organization_id,
        new.data -> 'customers'
      );
    exception when others then
      -- Le miroir est dérivé : il ne doit jamais bloquer la sauvegarde métier.
      raise warning 'mirror_snapshot_customers ignoré pour l''agence % : %',
        new.shop_id, sqlerrm;
    end;
  end if;

  return new;
end;
$$;

revoke all on function private.trigger_mirror_snapshot_customers()
  from public, anon, authenticated;
grant execute on function private.trigger_mirror_snapshot_customers()
  to service_role;

drop trigger if exists workspace_snapshots_mirror_customers
  on public.workspace_snapshots;

create trigger workspace_snapshots_mirror_customers
after insert or update on public.workspace_snapshots
for each row
execute function private.trigger_mirror_snapshot_customers();

-- ---------------------------------------------------------------------------
-- 4. Rattrapage des instantanés existants au déploiement
-- ---------------------------------------------------------------------------

do $$
declare
  v_snapshot record;
begin
  for v_snapshot in
    select shop_id, organization_id, data
      from public.workspace_snapshots
     where jsonb_typeof(data -> 'customers') = 'array'
  loop
    perform private.mirror_snapshot_customers(
      v_snapshot.organization_id,
      v_snapshot.data -> 'customers'
    );
  end loop;
end;
$$;
