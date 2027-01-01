import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..', '..');
const migrationsDir = join(repoRoot, 'supabase', 'migrations');
const fixturesPath = join(here, 'fixtures.sql');

const users = {
  platform: '00000000-0000-4000-8000-000000000001',
  ownerA: '00000000-0000-4000-8000-000000000101',
  cashierA1: '00000000-0000-4000-8000-000000000102',
  workshopA2: '00000000-0000-4000-8000-000000000103',
  courierA1: '00000000-0000-4000-8000-000000000104',
  ownerB: '00000000-0000-4000-8000-000000000201',
  sharedCustomer: '00000000-0000-4000-8000-000000000301',
  otherCustomer: '00000000-0000-4000-8000-000000000302',
  newOwner: '00000000-0000-4000-8000-000000000411',
  newOwnerBis: '00000000-0000-4000-8000-000000000412',
};

let createdOrderId;
let createdPaymentId;

const idsOf = (rows, key = 'id') => rows.map((row) => row[key]).sort();

let passed = 0;
const check = async (label, fn) => {
  await fn();
  passed += 1;
  console.log(`✓ ${label}`);
};

const expectFailure = async (label, fn, pattern) => {
  try {
    await fn();
  } catch (error) {
    if (pattern) assert.match(String(error?.message ?? error), pattern);
    passed += 1;
    console.log(`✓ ${label}`);
    return;
  }
  assert.fail(`${label} : l’opération aurait dû échouer`);
};

const db = new PGlite();
await db.waitReady;

const asRole = async (role, userId, fn) => {
  await db.exec(`
    reset role;
    set role ${role};
    select set_config('test.user_id', '${userId ?? ''}', false);
  `);
  try {
    return await fn();
  } finally {
    await db.exec(`
      reset role;
      select set_config('test.user_id', '', false);
    `);
  }
};

const queryAs = (userId, sql, params = []) =>
  asRole('authenticated', userId, () => db.query(sql, params));

try {
  // Émulation minimale de Supabase Auth pour PostgreSQL local.
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create role supabase_auth_admin nologin;
    create schema auth;
    create table auth.users (
      id uuid primary key,
      email text,
      phone text,
      raw_user_meta_data jsonb not null default '{}'::jsonb
    );
    create table auth.sessions (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      refreshed_at timestamp,
      not_after timestamptz,
      ip inet,
      user_agent text,
      aal text not null default 'aal1'
    );
    create or replace function auth.uid()
    returns uuid
    language sql
    stable
    as $$ select nullif(current_setting('test.user_id', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
  `);

  const migrationFiles = (await readdir(migrationsDir))
    .filter((file) => file.endsWith('.sql'))
    .sort();
  for (const file of migrationFiles) {
    try {
      await db.exec(await readFile(join(migrationsDir, file), 'utf8'));
    } catch (error) {
      throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
  }
  await db.exec(await readFile(fixturesPath, 'utf8'));

  await check('toutes les tables publiques ont RLS activée et forcée', async () => {
    const result = await db.query(`
      select count(*)::int as total,
             count(*) filter (where relrowsecurity and relforcerowsecurity)::int as protected
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
    `);
    assert.equal(result.rows[0].total, 58);
    assert.equal(result.rows[0].protected, 58);
  });

  await check('chaque propriétaire ne voit que ses agences', async () => {
    const a = await queryAs(users.ownerA, 'select id from public.shops order by id');
    const b = await queryAs(users.ownerB, 'select id from public.shops order by id');
    assert.deepEqual(idsOf(a.rows), [
      '20000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000002',
    ]);
    assert.deepEqual(idsOf(b.rows), ['20000000-0000-4000-8000-000000000003']);
  });

  await check('les employés restent limités à leur agence', async () => {
    const cashierOrders = await queryAs(
      users.cashierA1,
      'select id from public.orders order by id'
    );
    const workshopOrders = await queryAs(
      users.workshopA2,
      'select id from public.orders order by id'
    );
    assert.deepEqual(idsOf(cashierOrders.rows), [
      '50000000-0000-4000-8000-000000000001',
    ]);
    assert.deepEqual(idsOf(workshopOrders.rows), [
      '50000000-0000-4000-8000-000000000002',
    ]);
  });

  await check('une même cliente voit ses commandes des deux pressings, sans celles des autres', async () => {
    const shared = await queryAs(
      users.sharedCustomer,
      'select id from public.orders order by id'
    );
    const other = await queryAs(
      users.otherCustomer,
      'select id from public.orders order by id'
    );
    assert.deepEqual(idsOf(shared.rows), [
      '50000000-0000-4000-8000-000000000001',
      '50000000-0000-4000-8000-000000000003',
    ]);
    assert.deepEqual(idsOf(other.rows), [
      '50000000-0000-4000-8000-000000000002',
    ]);
  });

  await check('le super-admin voit les organisations mais pas les commandes métier', async () => {
    const organizations = await queryAs(
      users.platform,
      'select id from public.organizations order by id'
    );
    const orders = await queryAs(users.platform, 'select id from public.orders');
    assert.equal(organizations.rows.length, 2);
    assert.equal(orders.rows.length, 0);
  });

  await check('le coursier ne voit que sa tournée et la commande liée', async () => {
    const tasks = await queryAs(
      users.courierA1,
      'select id from public.logistics_tasks order by id'
    );
    const orders = await queryAs(
      users.courierA1,
      'select id from public.orders order by id'
    );
    const customers = await queryAs(users.courierA1, 'select id from public.customers');
    assert.deepEqual(idsOf(tasks.rows), [
      '70000000-0000-4000-8000-000000000001',
    ]);
    assert.deepEqual(idsOf(orders.rows), [
      '50000000-0000-4000-8000-000000000001',
    ]);
    assert.equal(customers.rows.length, 0);
  });

  await check('les conversations sont cloisonnées et les notes internes invisibles au client', async () => {
    const customerConversations = await queryAs(
      users.sharedCustomer,
      'select id from public.conversations order by id'
    );
    const cashierConversations = await queryAs(
      users.cashierA1,
      'select id from public.conversations order by id'
    );
    const customerNotes = await queryAs(
      users.sharedCustomer,
      'select id from public.conversation_internal_notes'
    );
    const cashierNotes = await queryAs(
      users.cashierA1,
      'select id from public.conversation_internal_notes'
    );
    assert.equal(customerConversations.rows.length, 2);
    assert.deepEqual(idsOf(cashierConversations.rows), [
      '80000000-0000-4000-8000-000000000001',
    ]);
    assert.equal(customerNotes.rows.length, 0);
    assert.equal(cashierNotes.rows.length, 1);
  });

  await check('la cliente peut écrire dans sa conversation', async () => {
    const inserted = await queryAs(
      users.sharedCustomer,
      `
        insert into public.messages (
          organization_id, shop_id, customer_id, conversation_id,
          sender_type, sender_user_id, body, client_idempotency_key
        ) values (
          '10000000-0000-4000-8000-000000000001',
          '20000000-0000-4000-8000-000000000001',
          '40000000-0000-4000-8000-000000000001',
          '80000000-0000-4000-8000-000000000001',
          'customer', $1, 'Je passerai après 17 h.', 'phase0-message-1'
        )
        returning id
      `,
      [users.sharedCustomer]
    );
    assert.equal(inserted.rows.length, 1);
  });

  await expectFailure('une cliente ne peut pas écrire dans la conversation d’un autre tenant', async () => {
    await queryAs(
      users.otherCustomer,
      `
        insert into public.messages (
          organization_id, shop_id, customer_id, conversation_id,
          sender_type, sender_user_id, body
        ) values (
          '10000000-0000-4000-8000-000000000002',
          '20000000-0000-4000-8000-000000000003',
          '40000000-0000-4000-8000-000000000002',
          '80000000-0000-4000-8000-000000000003',
          'customer', $1, 'Message interdit'
        )
      `,
      [users.otherCustomer]
    );
  });

  await expectFailure('une cliente ne peut pas fabriquer un message de statut', async () => {
    await queryAs(
      users.sharedCustomer,
      `
        insert into public.messages (
          organization_id, shop_id, customer_id, conversation_id,
          sender_type, sender_user_id, message_kind, body
        ) values (
          '10000000-0000-4000-8000-000000000001',
          '20000000-0000-4000-8000-000000000001',
          '40000000-0000-4000-8000-000000000001',
          '80000000-0000-4000-8000-000000000001',
          'customer', $1, 'status_event', 'Commande prétendument prête'
        )
      `,
      [users.sharedCustomer]
    );
  }, /réservé au serveur/i);

  await expectFailure('une commande ne peut pas relier une agence A à un client B', async () => {
    await db.query(`
      insert into public.orders (
        organization_id, shop_id, customer_id,
        customer_name_snapshot, customer_phone_snapshot, lines,
        subtotal_xof, total_xof, payment_method, promised_at
      ) values (
        '10000000-0000-4000-8000-000000000001',
        '20000000-0000-4000-8000-000000000001',
        '40000000-0000-4000-8000-000000000002',
        'Cliente Partagée', '07 00 00 03 01',
        '[{"name":"Chemise","quantity":1}]'::jsonb,
        500, 500, 'especes', now() + interval '1 day'
      )
    `);
  });

  await expectFailure('une tournée ne peut pas relier un client à la commande d’un autre client', async () => {
    await db.query(`
      insert into public.logistics_tasks (
        organization_id, shop_id, kind, customer_id,
        customer_name_snapshot, customer_phone_snapshot, address,
        scheduled_date, time_slot, order_id
      ) values (
        '10000000-0000-4000-8000-000000000001',
        '20000000-0000-4000-8000-000000000001',
        'delivery',
        '40000000-0000-4000-8000-000000000003',
        'Autre Cliente', '07 00 00 03 02', 'Autre adresse fictive',
        current_date + 1, '10:00-12:00',
        '50000000-0000-4000-8000-000000000001'
      )
    `);
  });

  await expectFailure('un INSERT PostgREST direct ne peut plus contourner create_order', async () => {
    await queryAs(
      users.cashierA1,
      `
        insert into public.orders (
          organization_id, shop_id, customer_id, ticket_number,
          customer_name_snapshot, customer_phone_snapshot, lines,
          subtotal_xof, total_xof, payment_method, promised_at, created_by
        ) values (
          '10000000-0000-4000-8000-000000000001',
          '20000000-0000-4000-8000-000000000001',
          '40000000-0000-4000-8000-000000000001', 999,
          'Cliente Partagée', '07 00 00 03 01',
          '[{"name":"Chemise","quantity":1,"unitPrice":500,"subtotal":500}]'::jsonb,
          500, 500, 'wave', now() + interval '2 days', $1
        )
      `,
      [users.cashierA1]
    );
  }, /permission denied/i);

  await check('create_order recalcule le catalogue, attribue le ticket et journalise la création', async () => {
    const inserted = await queryAs(
      users.cashierA1,
      `
        select
          id,
          ticket_number::text,
          ticket_label,
          subtotal_xof::int,
          discount_xof::int,
          total_xof::int,
          deposit_paid_xof::int,
          lines -> 0 ->> 'unitPrice' as server_unit_price
        from public.create_order(
          '20000000-0000-4000-8000-000000000001'::uuid,
          '40000000-0000-4000-8000-000000000001'::uuid,
          '[{"legacyKey":"chemise","quantity":2,"unitPrice":1,"subtotal":2}]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-001'
        )
      `
    );
    assert.equal(inserted.rows[0].ticket_number, '2');
    assert.equal(inserted.rows[0].ticket_label, '#TK-2');
    assert.equal(inserted.rows[0].server_unit_price, '500');
    assert.equal(inserted.rows[0].subtotal_xof, 1000);
    assert.equal(inserted.rows[0].discount_xof, 50);
    assert.equal(inserted.rows[0].total_xof, 950);
    assert.equal(inserted.rows[0].deposit_paid_xof, 0);
    createdOrderId = inserted.rows[0].id;
    const events = await db.query(
      'select count(*)::int as count from public.order_events where order_id = $1',
      [inserted.rows[0].id]
    );
    assert.equal(events.rows[0].count, 1);
  });

  await check('create_order facture l’express au double des prestations (×2)', async () => {
    // Cliente ...003 (fidélité 0 %, agrégats lus par aucun autre contrôle) :
    // la commande de contrôle ne fausse ni les soldes ni les compteurs.
    const express = await queryAs(
      users.cashierA1,
      `
        select
          subtotal_xof::int,
          service_fees_xof::int,
          discount_xof::int,
          total_xof::int
        from public.create_order(
          '20000000-0000-4000-8000-000000000001'::uuid,
          '40000000-0000-4000-8000-000000000003'::uuid,
          '[{"legacyKey":"chemise","quantity":2,"unitPrice":1,"subtotal":2}]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-express-001',
          p_pickup_option => 'express'
        )
      `
    );
    assert.equal(express.rows[0].subtotal_xof, 1000);
    assert.equal(express.rows[0].service_fees_xof, 1000);
    assert.equal(express.rows[0].discount_xof, 0);
    assert.equal(express.rows[0].total_xof, 2000);
  });

  await check('create_order facture seulement les lots Express dans une commande mixte', async () => {
    const mixed = await queryAs(
      users.cashierA1,
      `
        select
          subtotal_xof::int,
          service_fees_xof::int,
          total_xof::int,
          is_urgent,
          lines -> 0 ->> 'isExpress' as first_speed,
          lines -> 1 ->> 'isExpress' as second_speed
        from public.create_order(
          '20000000-0000-4000-8000-000000000001'::uuid,
          '40000000-0000-4000-8000-000000000003'::uuid,
          '[
            {"legacyKey":"chemise","quantity":2,"isExpress":false},
            {"legacyKey":"chemise","quantity":1,"isExpress":true}
          ]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-mixed-express-001',
          p_pickup_option => 'standard'
        )
      `
    );
    assert.equal(mixed.rows[0].subtotal_xof, 1500);
    assert.equal(mixed.rows[0].service_fees_xof, 500);
    assert.equal(mixed.rows[0].total_xof, 2000);
    assert.equal(mixed.rows[0].is_urgent, true);
    assert.equal(mixed.rows[0].first_speed, 'false');
    assert.equal(mixed.rows[0].second_speed, 'true');
  });

  await expectFailure('create_order rejette un délai Express de ligne non booléen', async () => {
    await queryAs(
      users.cashierA1,
      `
        select id
        from public.create_order(
          '20000000-0000-4000-8000-000000000001'::uuid,
          '40000000-0000-4000-8000-000000000003'::uuid,
          '[{"legacyKey":"chemise","quantity":1,"isExpress":"oui"}]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-invalid-line-speed'
        )
      `
    );
  }, /délai Express.*booléen/i);

  await check('la RPC déplace une étape et journalise acteur, note et visibilité', async () => {
    const transitioned = await queryAs(
      users.workshopA2,
      `
        select status
        from public.transition_order_status(
          $1::uuid,
          'washing',
          'ironing',
          'Retour fictif pour contrôle',
          'internal'
        )
      `,
      ['50000000-0000-4000-8000-000000000002']
    );
    assert.equal(transitioned.rows[0].status, 'washing');

    const latestEvent = await db.query(`
      select from_status, to_status, visibility, actor_type, actor_user_id,
             payload->>'note' as note, payload->>'source' as source
      from public.order_events
      where order_id = '50000000-0000-4000-8000-000000000002'
      order by created_at desc, id desc
      limit 1
    `);
    assert.deepEqual(latestEvent.rows[0], {
      from_status: 'ironing',
      to_status: 'washing',
      visibility: 'internal',
      actor_type: 'staff',
      actor_user_id: users.workshopA2,
      note: 'Retour fictif pour contrôle',
      source: 'production_rpc',
    });

    const customerEvents = await queryAs(
      users.otherCustomer,
      `
        select visibility
        from public.order_events
        where order_id = '50000000-0000-4000-8000-000000000002'
        order by created_at, id
      `
    );
    assert.ok(customerEvents.rows.length > 0);
    assert.ok(customerEvents.rows.every((row) => row.visibility === 'customer'));
  });

  await expectFailure('la RPC refuse une commande d’une autre agence', async () => {
    await queryAs(
      users.cashierA1,
      `
        select status
        from public.transition_order_status(
          '50000000-0000-4000-8000-000000000002'::uuid,
          'ironing',
          'washing'
        )
      `
    );
  }, /introuvable ou inaccessible/i);

  await expectFailure('la RPC refuse un statut déjà modifié sur un autre poste', async () => {
    await queryAs(
      users.workshopA2,
      `
        select status
        from public.transition_order_status(
          '50000000-0000-4000-8000-000000000002'::uuid,
          'ironing',
          'ironing'
        )
      `
    );
  }, /déjà changé/i);

  await expectFailure('la RPC refuse les sauts d’étape', async () => {
    await queryAs(
      users.cashierA1,
      `
        select status
        from public.transition_order_status(
          '50000000-0000-4000-8000-000000000001'::uuid,
          'ready',
          'washing'
        )
      `
    );
  }, /sans saut/i);

  await expectFailure('la RPC refuse la remise générique sans encaissement', async () => {
    await queryAs(
      users.cashierA1,
      `
        select status
        from public.transition_order_status(
          '50000000-0000-4000-8000-000000000001'::uuid,
          'delivered',
          'washing'
        )
      `
    );
  }, /remise finale/i);

  await expectFailure('un UPDATE générique ne peut plus contourner la RPC de statut', async () => {
    await queryAs(
      users.cashierA1,
      `
        update public.orders
        set status = 'ironing'
        where id = '50000000-0000-4000-8000-000000000001'
      `
    );
  }, /permission denied/i);

  await check('une livraison en route bloque la production puis la RPC reprend après retour à programmée', async () => {
    await db.query(`
      update public.logistics_tasks
      set status = 'en_route'
      where id = '70000000-0000-4000-8000-000000000001'
    `);
    try {
      await assert.rejects(
        queryAs(
          users.cashierA1,
          `
            select status
            from public.transition_order_status(
              '50000000-0000-4000-8000-000000000001'::uuid,
              'ironing',
              'washing'
            )
          `
        ),
        /déjà en livraison/i
      );
    } finally {
      await db.query(`
        update public.logistics_tasks
        set status = 'scheduled'
        where id = '70000000-0000-4000-8000-000000000001'
      `);
    }

    const transitioned = await queryAs(
      users.cashierA1,
      `
        select status
        from public.transition_order_status(
          '50000000-0000-4000-8000-000000000001'::uuid,
          'ironing',
          'washing',
          'Passage fictif au repassage',
          'customer'
        )
      `
    );
    assert.equal(transitioned.rows[0].status, 'ironing');
  });

  await check('le rangement obligatoire bloque le passage générique en prêt', async () => {
    const backToIroning = await queryAs(
      users.workshopA2,
      `
        select status
        from public.transition_order_status(
          '50000000-0000-4000-8000-000000000002'::uuid,
          'ironing',
          'washing'
        )
      `
    );
    assert.equal(backToIroning.rows[0].status, 'ironing');

    await db.query(`
      update public.shop_settings
      set storage_assignment_required = true
      where shop_id = '20000000-0000-4000-8000-000000000002'
    `);
    try {
      await assert.rejects(
        queryAs(
          users.workshopA2,
          `
            select status
            from public.transition_order_status(
              '50000000-0000-4000-8000-000000000002'::uuid,
              'ready',
              'ironing'
            )
          `
        ),
        /emplacement de rangement/i
      );
    } finally {
      await db.query(`
        update public.shop_settings
        set storage_assignment_required = false
        where shop_id = '20000000-0000-4000-8000-000000000002'
      `);
    }
  });

  await expectFailure('anon ne peut pas exécuter la RPC de transition', async () => {
    await asRole('anon', null, () =>
      db.query(`
        select status
        from public.transition_order_status(
          '50000000-0000-4000-8000-000000000001'::uuid,
          'washing',
          'ironing'
        )
      `)
    );
  }, /permission denied/i);

  await check('create_order est idempotent pour une même clé et un même contenu', async () => {
    const repeated = await queryAs(
      users.cashierA1,
      `
        select id
        from public.create_order(
          '20000000-0000-4000-8000-000000000001'::uuid,
          '40000000-0000-4000-8000-000000000001'::uuid,
          '[{"legacyKey":"chemise","quantity":2,"unitPrice":1,"subtotal":2}]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-001'
        )
      `
    );
    const count = await db.query(
      "select count(*)::int as count from public.orders where idempotency_key = 'phase0-create-order-001'"
    );
    assert.equal(repeated.rows[0].id, createdOrderId);
    assert.equal(count.rows[0].count, 1);
  });

  await expectFailure('create_order refuse de réutiliser une clé pour un contenu différent', async () => {
    await queryAs(
      users.cashierA1,
      `
        select id
        from public.create_order(
          '20000000-0000-4000-8000-000000000001'::uuid,
          '40000000-0000-4000-8000-000000000001'::uuid,
          '[{"legacyKey":"chemise","quantity":3}]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-001'
        )
      `
    );
  }, /autre commande/i);

  await expectFailure('create_order rejette une remise explicite supérieure à 100 pour cent', async () => {
    await queryAs(
      users.cashierA1,
      `
        select id
        from public.create_order(
          '20000000-0000-4000-8000-000000000001'::uuid,
          '40000000-0000-4000-8000-000000000001'::uuid,
          '[{"legacyKey":"chemise","quantity":1}]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-invalid-discount',
          'pressing',
          'standard',
          101
        )
      `
    );
  }, /remise doit être comprise/i);

  await expectFailure('create_order exige les informations complètes d’un ramassage à domicile', async () => {
    await queryAs(
      users.cashierA1,
      `
        select id
        from public.create_order(
          '20000000-0000-4000-8000-000000000001'::uuid,
          '40000000-0000-4000-8000-000000000001'::uuid,
          '[{"legacyKey":"chemise","quantity":1}]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-home-pickup-invalid',
          'pressing',
          'standard',
          null,
          null,
          null,
          null,
          'home_pickup'
        )
      `
    );
  }, /ramassage sont requis/i);

  await expectFailure('create_order rejette deux références catalogue incohérentes', async () => {
    const catalog = await db.query(
      "select id from public.service_catalog_items where shop_id = '20000000-0000-4000-8000-000000000001' and legacy_key = 'chemise'"
    );
    await queryAs(
      users.cashierA1,
      `
        select id
        from public.create_order(
          '20000000-0000-4000-8000-000000000001'::uuid,
          '40000000-0000-4000-8000-000000000001'::uuid,
          '[{"catalogItemId":"${catalog.rows[0].id}","legacyKey":"autre-prestation","quantity":1}]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-catalog-mismatch'
        )
      `
    );
  }, /références catalogue.*incohérentes/i);

  await expectFailure('un agent atelier ne peut pas créer une commande au comptoir', async () => {
    await queryAs(
      users.workshopA2,
      `
        select id
        from public.create_order(
          '20000000-0000-4000-8000-000000000002'::uuid,
          '40000000-0000-4000-8000-000000000003'::uuid,
          '[{"legacyKey":"chemise","quantity":1}]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-workshop-denied'
        )
      `
    );
  }, /agence introuvable ou inaccessible/i);

  await expectFailure('create_order refuse une cliente d’une autre organisation', async () => {
    await queryAs(
      users.cashierA1,
      `
        select id
        from public.create_order(
          '20000000-0000-4000-8000-000000000001'::uuid,
          '40000000-0000-4000-8000-000000000002'::uuid,
          '[{"legacyKey":"chemise","quantity":1}]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-wrong-customer'
        )
      `
    );
  }, /cliente introuvable/i);

  await expectFailure('anon ne peut pas exécuter create_order', async () => {
    await asRole('anon', null, () =>
      db.query(`
        select id
        from public.create_order(
          '20000000-0000-4000-8000-000000000001'::uuid,
          '40000000-0000-4000-8000-000000000001'::uuid,
          '[{"legacyKey":"chemise","quantity":1}]'::jsonb,
          '2026-11-01T10:00:00Z'::timestamptz,
          'phase0-create-order-anon-denied'
        )
      `)
    );
  }, /permission denied/i);

  await check('record_order_payment écrit le journal et recalcule commande et cliente', async () => {
    const payment = await queryAs(
      users.cashierA1,
      `
        select id, amount_xof::int, method, provider, status
        from public.record_order_payment(
          $1::uuid,
          400,
          'mobile_money',
          'wave',
          'phase0-payment-001',
          'WAVE-TEST-001'
        )
      `,
      [createdOrderId]
    );
    createdPaymentId = payment.rows[0].id;
    assert.deepEqual(payment.rows[0], {
      id: createdPaymentId,
      amount_xof: 400,
      method: 'mobile_money',
      provider: 'wave',
      status: 'confirmed',
    });

    const order = await db.query(
      'select deposit_paid_xof::int, remaining_balance_xof::int from public.orders where id = $1',
      [createdOrderId]
    );
    assert.deepEqual(order.rows[0], {
      deposit_paid_xof: 400,
      remaining_balance_xof: 550,
    });

    const customer = await db.query(
      "select deposits_count, balance_xof::int from public.customers where id = '40000000-0000-4000-8000-000000000001'"
    );
    assert.deepEqual(customer.rows[0], {
      deposits_count: 2,
      balance_xof: 2050,
    });
  });

  await check('record_order_payment est idempotent et ne double pas l’encaissement', async () => {
    const repeated = await queryAs(
      users.cashierA1,
      `
        select id
        from public.record_order_payment(
          $1::uuid,
          400,
          'mobile_money',
          'wave',
          'phase0-payment-001',
          'WAVE-TEST-001'
        )
      `,
      [createdOrderId]
    );
    const count = await db.query(
      "select count(*)::int as count from public.payments where idempotency_key = 'phase0-payment-001'"
    );
    const order = await db.query(
      'select deposit_paid_xof::int from public.orders where id = $1',
      [createdOrderId]
    );
    assert.equal(repeated.rows[0].id, createdPaymentId);
    assert.equal(count.rows[0].count, 1);
    assert.equal(order.rows[0].deposit_paid_xof, 400);
  });

  await expectFailure('record_order_payment refuse un encaissement supérieur au total', async () => {
    await queryAs(
      users.cashierA1,
      `
        select id
        from public.record_order_payment(
          $1::uuid,
          551,
          'cash',
          'cash',
          'phase0-payment-overpay'
        )
      `,
      [createdOrderId]
    );
  }, /dépasserait le total/i);

  await expectFailure('record_order_payment rejette des métadonnées arbitraires du navigateur', async () => {
    await queryAs(
      users.cashierA1,
      `
        select id
        from public.record_order_payment(
          $1::uuid,
          1,
          'cash',
          'cash',
          'phase0-payment-metadata-denied',
          null,
          '{"secret":"ne-pas-stocker"}'::jsonb
        )
      `,
      [createdOrderId]
    );
  }, /métadonnées de paiement non autorisées/i);

  await expectFailure('un agent atelier ne peut pas enregistrer un paiement', async () => {
    await queryAs(
      users.workshopA2,
      `
        select id
        from public.record_order_payment(
          '50000000-0000-4000-8000-000000000002'::uuid,
          100,
          'cash',
          'cash',
          'phase0-payment-workshop-denied'
        )
      `
    );
  }, /commande introuvable ou inaccessible/i);

  await expectFailure('le journal de paiements refuse un INSERT direct', async () => {
    await queryAs(
      users.cashierA1,
      `
        insert into public.payments (
          organization_id, shop_id, order_id, amount_xof,
          method, provider, idempotency_key, confirmed_at
        ) values (
          '10000000-0000-4000-8000-000000000001',
          '20000000-0000-4000-8000-000000000001',
          $1,
          100,
          'cash',
          'cash',
          'phase0-payment-direct-insert',
          now()
        )
      `,
      [createdOrderId]
    );
  }, /permission denied/i);

  await expectFailure('un UPDATE direct ne peut plus modifier l’acompte d’une commande', async () => {
    await queryAs(
      users.cashierA1,
      'update public.orders set deposit_paid_xof = 950 where id = $1',
      [createdOrderId]
    );
  }, /permission denied/i);

  await check('les clientes ne voient que les paiements de leurs commandes liées', async () => {
    const own = await queryAs(
      users.sharedCustomer,
      'select id from public.payments where id = $1',
      [createdPaymentId]
    );
    const other = await queryAs(
      users.otherCustomer,
      'select id from public.payments where id = $1',
      [createdPaymentId]
    );
    assert.equal(own.rows.length, 1);
    assert.equal(other.rows.length, 0);
  });

  await expectFailure('un caissier ne peut pas rembourser sans rôle de responsable', async () => {
    await queryAs(
      users.cashierA1,
      `
        select id
        from public.refund_order_payment(
          $1::uuid,
          100,
          'phase0-refund-cashier-denied',
          'Remboursement fictif refusé',
          'WAVE-REF-DENIED'
        )
      `,
      [createdPaymentId]
    );
  }, /remboursement non autorisé/i);

  await check('refund_order_payment crée une contre-écriture et recalcule les soldes', async () => {
    const refund = await queryAs(
      users.ownerA,
      `
        select id, amount_xof::int, kind, reverses_payment_id
        from public.refund_order_payment(
          $1::uuid,
          100,
          'phase0-refund-001',
          'Remboursement fictif partiel',
          'WAVE-REF-001'
        )
      `,
      [createdPaymentId]
    );
    assert.equal(refund.rows[0].amount_xof, 100);
    assert.equal(refund.rows[0].kind, 'refund');
    assert.equal(refund.rows[0].reverses_payment_id, createdPaymentId);

    const order = await db.query(
      'select deposit_paid_xof::int, remaining_balance_xof::int from public.orders where id = $1',
      [createdOrderId]
    );
    assert.deepEqual(order.rows[0], {
      deposit_paid_xof: 300,
      remaining_balance_xof: 650,
    });

    const customer = await db.query(
      "select balance_xof::int from public.customers where id = '40000000-0000-4000-8000-000000000001'"
    );
    assert.equal(customer.rows[0].balance_xof, 2150);
  });

  await expectFailure('refund_order_payment refuse un remboursement supérieur au paiement initial', async () => {
    await queryAs(
      users.ownerA,
      `
        select id
        from public.refund_order_payment(
          $1::uuid,
          301,
          'phase0-refund-too-much',
          'Remboursement fictif excessif',
          'WAVE-REF-TOO-MUCH'
        )
      `,
      [createdPaymentId]
    );
  }, /dépasserait le montant du paiement initial/i);

  await check('les totaux de caisse distinguent brut, remboursements et net par fournisseur', async () => {
    const result = await queryAs(
      users.cashierA1,
      `
        select public.get_payment_totals(
          '20000000-0000-4000-8000-000000000001'::uuid,
          (now() at time zone 'Africa/Abidjan')::date
        ) as totals
      `
    );
    const rawTotals = result.rows[0].totals;
    const totals = typeof rawTotals === 'string' ? JSON.parse(rawTotals) : rawTotals;
    const wave = totals.rows.find((row) => row.provider === 'wave');
    assert.equal(totals.gross_xof, 400);
    assert.equal(totals.refunds_xof, 100);
    assert.equal(totals.net_xof, 300);
    assert.deepEqual(wave, {
      method: 'mobile_money',
      provider: 'wave',
      gross_xof: 400,
      refunds_xof: 100,
      net_xof: 300,
    });
  });

  await check('l’inscription e-mail conserve le nom et le téléphone déclaré dans le profil', async () => {
    await db.query(`
      insert into auth.users (id, email, phone, raw_user_meta_data)
      values (
        '00000000-0000-4000-8000-000000000401',
        'nouvelle.cliente@example.invalid',
        null,
        '{"full_name":"Nouvelle Cliente","phone_e164":"+2250700000401","account_type":"customer"}'::jsonb
      )
    `);

    const profile = await db.query(`
      select display_name, phone_e164
      from public.profiles
      where user_id = '00000000-0000-4000-8000-000000000401'
    `);
    assert.deepEqual(profile.rows[0], {
      display_name: 'Nouvelle Cliente',
      phone_e164: '+2250700000401',
    });
  });

  await check('la cliente peut créer une demande d’enlèvement en attente', async () => {
    const inserted = await queryAs(
      users.sharedCustomer,
      `
        insert into public.pickup_requests (
          organization_id, shop_id, customer_id, requester_user_id,
          contact_name, contact_phone_display, contact_phone_e164,
          address, requested_date, requested_time_slot, estimated_bags,
          status, source, idempotency_key
        ) values (
          '10000000-0000-4000-8000-000000000001',
          '20000000-0000-4000-8000-000000000001',
          '40000000-0000-4000-8000-000000000001', $1,
          'Cliente Partagée', '07 00 00 03 01', '+2250700000301',
          'Adresse fictive Alpha', current_date + 1, '10:00-12:00', 2,
          'pending', 'customer_portal', 'phase0-pickup-1'
        )
        returning id, status
      `,
      [users.sharedCustomer]
    );
    assert.equal(inserted.rows[0].status, 'pending');
  });

  await expectFailure('la cliente ne peut pas confirmer elle-même son enlèvement', async () => {
    await queryAs(
      users.sharedCustomer,
      `
        insert into public.pickup_requests (
          organization_id, shop_id, customer_id, requester_user_id,
          contact_name, contact_phone_display, address,
          requested_date, requested_time_slot, status, source
        ) values (
          '10000000-0000-4000-8000-000000000001',
          '20000000-0000-4000-8000-000000000001',
          '40000000-0000-4000-8000-000000000001', $1,
          'Cliente Partagée', '07 00 00 03 01', 'Adresse fictive Alpha',
          current_date + 1, '10:00-12:00', 'confirmed', 'customer_portal'
        )
      `,
      [users.sharedCustomer]
    );
  });

  await check('un mouvement sortant met le stock à jour', async () => {
    await queryAs(
      users.ownerA,
      `
        insert into public.stock_movements (
          organization_id, shop_id, product_id, movement_type,
          quantity_input, business_date, reason, created_by
        ) values (
          '10000000-0000-4000-8000-000000000001',
          '20000000-0000-4000-8000-000000000001',
          'a0000000-0000-4000-8000-000000000001',
          'out', 3, current_date, 'Consommation fictive', $1
        )
      `,
      [users.ownerA]
    );
    const product = await db.query(`
      select current_quantity::text
      from public.products
      where id = 'a0000000-0000-4000-8000-000000000001'
    `);
    assert.equal(product.rows[0].current_quantity, '7.000');
  });

  await expectFailure('le stock ne peut pas devenir négatif', async () => {
    await queryAs(
      users.ownerA,
      `
        insert into public.stock_movements (
          organization_id, shop_id, product_id, movement_type,
          quantity_input, business_date, reason, created_by
        ) values (
          '10000000-0000-4000-8000-000000000001',
          '20000000-0000-4000-8000-000000000001',
          'a0000000-0000-4000-8000-000000000001',
          'out', 99, current_date, 'Sortie impossible', $1
        )
      `,
      [users.ownerA]
    );
  });

  await expectFailure('anon ne peut pas lire les commandes', async () => {
    await asRole('anon', null, () => db.query('select id from public.orders'));
  }, /permission denied/i);

  await expectFailure('authenticated ne peut pas lire l’outbox serveur', async () => {
    await queryAs(users.ownerA, 'select id from public.notification_outbox');
  }, /permission denied/i);

  let onboardedShopId;
  await check('create_my_organization crée organisation, agence, propriétaire, paramètres, compteur et catalogue', async () => {
    const created = await queryAs(
      users.newOwner,
      `
        select
          x.result ->> 'organization_id' as organization_id,
          x.result ->> 'organization_slug' as organization_slug,
          x.result ->> 'shop_id' as shop_id,
          (x.result ->> 'catalog_seeded_items')::int as seeded
        from (
          select public.create_my_organization(
            'Pressing Gamma Fictif',
            'Gamma Treichville',
            'Abidjan',
            'Rue fictive 40',
            '+225 07 00 00 04 01',
            null,
            'Propre et rapide',
            1500,
            2000,
            true
          ) as result
        ) x
      `
    );
    assert.equal(created.rows[0].organization_slug, 'pressing-gamma-fictif');
    assert.equal(created.rows[0].seeded, 32);
    onboardedShopId = created.rows[0].shop_id;

    const membership = await db.query(
      'select role, status, shop_id from public.memberships where user_id = $1',
      [users.newOwner]
    );
    assert.deepEqual(membership.rows, [
      { role: 'organization_owner', status: 'active', shop_id: null },
    ]);

    const settings = await db.query(
      'select pickup_fee_xof::int, delivery_fee_xof::int, tagline from public.shop_settings where shop_id = $1',
      [onboardedShopId]
    );
    assert.deepEqual(settings.rows[0], {
      pickup_fee_xof: 1500,
      delivery_fee_xof: 2000,
      tagline: 'Propre et rapide',
    });

    const counter = await db.query(
      'select next_number::int from public.ticket_counters where shop_id = $1',
      [onboardedShopId]
    );
    assert.equal(counter.rows[0].next_number, 1);

    const catalog = await db.query(
      'select count(*)::int as count from public.service_catalog_items where shop_id = $1',
      [onboardedShopId]
    );
    assert.equal(catalog.rows[0].count, 32);

    const visibleShops = await queryAs(
      users.newOwner,
      'select id from public.shops order by id'
    );
    assert.equal(visibleShops.rows.length, 1);
    assert.equal(visibleShops.rows[0].id, onboardedShopId);
  });

  await expectFailure('create_my_organization refuse un second rattachement du même compte', async () => {
    await queryAs(
      users.newOwner,
      "select public.create_my_organization('Seconde Organisation Fictive', 'Agence Bis')"
    );
  }, /déjà rattaché/i);

  await check('create_my_organization déduplique les slugs et peut démarrer sans catalogue', async () => {
    const created = await queryAs(
      users.newOwnerBis,
      `
        select
          x.result ->> 'organization_slug' as organization_slug,
          x.result ->> 'shop_id' as shop_id,
          (x.result ->> 'catalog_seeded_items')::int as seeded
        from (
          select public.create_my_organization(
            'Pressing Gamma Fictif', 'Gamma Cocody', null, null, null, null, '', 1000, 1000, false
          ) as result
        ) x
      `
    );
    assert.equal(created.rows[0].organization_slug, 'pressing-gamma-fictif-2');
    assert.equal(created.rows[0].seeded, 0);

    const catalog = await db.query(
      'select count(*)::int as count from public.service_catalog_items where shop_id = $1',
      [created.rows[0].shop_id]
    );
    assert.equal(catalog.rows[0].count, 0);
  });

  await expectFailure('un membre actif existant ne peut pas utiliser l’onboarding', async () => {
    await queryAs(
      users.ownerA,
      "select public.create_my_organization('Organisation Concurrente Fictive', 'Agence Concurrente')"
    );
  }, /déjà rattaché/i);

  await expectFailure('create_my_organization valide le nom de l’organisation', async () => {
    await queryAs(
      users.sharedCustomer,
      "select public.create_my_organization('X', 'Agence Fictive')"
    );
  }, /nom de l’organisation/i);

  await expectFailure('anon ne peut pas exécuter create_my_organization', async () => {
    await asRole('anon', null, () =>
      db.query("select public.create_my_organization('Anon Fictif', 'Anon Agence')")
    );
  }, /permission denied/i);

  await check('le propriétaire enregistre l’instantané des paramètres et l’horodatage serveur est posé', async () => {
    const before = await db.query(
      `select settings, settings_updated_at
         from public.shop_settings
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    assert.deepEqual(before.rows[0].settings, {});

    const updated = await queryAs(
      users.ownerA,
      `update public.shop_settings
          set settings = '{"name":"Alpha Cocody","pickupFee":1500}'::jsonb,
              pickup_fee_xof = 1500
        where shop_id = '20000000-0000-4000-8000-000000000001'
        returning settings, pickup_fee_xof::int as pickup_fee, settings_updated_at`
    );
    assert.equal(updated.rows.length, 1);
    assert.equal(updated.rows[0].settings.name, 'Alpha Cocody');
    assert.equal(updated.rows[0].pickup_fee, 1500);
    assert.ok(
      new Date(updated.rows[0].settings_updated_at).getTime() >=
        new Date(before.rows[0].settings_updated_at).getTime()
    );
  });

  await check('un caissier ne peut pas enregistrer les paramètres de l’agence', async () => {
    const attempted = await queryAs(
      users.cashierA1,
      `update public.shop_settings
          set settings = '{"name":"Caisse pirate"}'::jsonb
        where shop_id = '20000000-0000-4000-8000-000000000001'
        returning shop_id`
    );
    assert.equal(attempted.rows.length, 0);

    const unchanged = await db.query(
      `select settings from public.shop_settings
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    assert.equal(unchanged.rows[0].settings.name, 'Alpha Cocody');
  });

  await check('le propriétaire crée un casier, toute l’agence le lit', async () => {
    const inserted = await queryAs(
      users.ownerA,
      `insert into public.storage_locations
         (organization_id, shop_id, legacy_id, code, label, zone, capacity_packages, is_active)
       values
         ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
          'loc-c01', 'C-01', 'Portant C-01', 'hanging', 20, true)
       returning id, code, label`
    );
    assert.equal(inserted.rows.length, 1);
    assert.equal(inserted.rows[0].code, 'C-01');

    const readByCashier = await queryAs(
      users.cashierA1,
      `select code from public.storage_locations
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    // A-01 vient des fixtures : le caissier voit tout le plan de l’agence.
    assert.deepEqual(idsOf(readByCashier.rows, 'code'), ['A-01', 'C-01']);
  });

  await check('un caissier ne peut pas modifier un casier', async () => {
    const attempted = await queryAs(
      users.cashierA1,
      `update public.storage_locations
          set label = 'Caisse pirate'
        where code = 'C-01'
          and shop_id = '20000000-0000-4000-8000-000000000001'
        returning id`
    );
    assert.equal(attempted.rows.length, 0);

    const unchanged = await db.query(
      `select label from public.storage_locations
        where code = 'C-01'
          and shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    assert.equal(unchanged.rows[0].label, 'Portant C-01');
  });

  await expectFailure('les colonnes d’identité des paramètres ne sont pas modifiables', async () => {
    // Ce qui oblige le client à ne pas utiliser `upsert` : PostgREST le traduit
    // en `on conflict do update set` sur toutes les colonnes envoyées.
    await queryAs(
      users.ownerA,
      `update public.shop_settings
          set shop_id = shop_id
        where shop_id = '20000000-0000-4000-8000-000000000001'
        returning shop_id`
    );
  }, /permission denied/i);

  await expectFailure('un caissier ne peut pas créer de casier', async () => {
    await queryAs(
      users.cashierA1,
      `insert into public.storage_locations
         (organization_id, shop_id, code, label, zone, capacity_packages)
       values
         ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
          'B-99', 'Casier pirate', 'other', 5)`
    );
  }, /row-level security|politique/i);

  await check('les casiers d’une autre agence restent invisibles', async () => {
    const otherShop = await queryAs(
      users.ownerB,
      `select id from public.storage_locations
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    assert.equal(otherShop.rows.length, 0);
  });

  await expectFailure('un casier ne peut pas être supprimé, seulement désactivé', async () => {
    await queryAs(
      users.ownerA,
      `delete from public.storage_locations
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
  }, /permission denied|row-level security|politique/i);

  await check('le propriétaire désactive un casier sans perdre l’historique', async () => {
    const deactivated = await queryAs(
      users.ownerA,
      `update public.storage_locations
          set is_active = false
        where code = 'C-01'
          and shop_id = '20000000-0000-4000-8000-000000000001'
        returning is_active`
    );
    assert.equal(deactivated.rows.length, 1);
    assert.equal(deactivated.rows[0].is_active, false);
  });

  await check('chaque agence possède une ligne d’abonnement', async () => {
    // Chaque agence possède une ligne, y compris celles créées après la
    // migration (déclencheur sur public.shops).
    const rows = await db.query(`
      select count(*)::int as shops,
             (select count(*)::int from public.shop_subscriptions) as subscriptions
        from public.shops
    `);
    assert.equal(rows.rows[0].shops, rows.rows[0].subscriptions);

    const alpha = await db.query(
      `select plan, status, trial_started_at from public.shop_subscriptions
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    assert.equal(alpha.rows[0].plan, 'business');
    assert.ok(alpha.rows[0].trial_started_at);
  });

  await check('le propriétaire lit l’état de son abonnement, un étranger est refusé', async () => {
    const state = await queryAs(
      users.ownerA,
      `select public.get_shop_subscription_state('20000000-0000-4000-8000-000000000001') as s`
    );
    assert.equal(state.rows[0].s.effective_plan, 'business');
    assert.equal(state.rows[0].s.limits.users, null);

    await expectFailure('un membre d’une autre organisation ne lit pas l’abonnement', async () => {
      await queryAs(
        users.ownerB,
        `select public.get_shop_subscription_state('20000000-0000-4000-8000-000000000001')`
      );
    }, /Accès refusé/i);
  });

  await check('le propriétaire peut demander une formule mais pas l’appliquer', async () => {
    const requested = await queryAs(
      users.ownerA,
      `update public.shop_subscriptions
          set requested_plan = 'pro', requested_at = now()
        where shop_id = '20000000-0000-4000-8000-000000000001'
        returning requested_plan`
    );
    assert.equal(requested.rows.length, 1);
    assert.equal(requested.rows[0].requested_plan, 'pro');

    await expectFailure('changer soi-même de formule est refusé par les droits', async () => {
      await queryAs(
        users.ownerA,
        `update public.shop_subscriptions
            set plan = 'business'
          where shop_id = '20000000-0000-4000-8000-000000000001'`
      );
    }, /permission denied/i);

    await expectFailure('décaler la date d’essai est refusé', async () => {
      await queryAs(
        users.ownerA,
        `update public.shop_subscriptions
            set trial_started_at = now() + interval '365 days'
          where shop_id = '20000000-0000-4000-8000-000000000001'`
      );
    }, /permission denied/i);

    await db.query(
      `update public.shop_subscriptions
          set requested_plan = null, requested_at = null
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
  });

  await check('un caissier ne peut pas déposer de demande', async () => {
    const attempted = await queryAs(
      users.cashierA1,
      `update public.shop_subscriptions
          set requested_plan = 'pro', requested_at = now()
        where shop_id = '20000000-0000-4000-8000-000000000001'
        returning shop_id`
    );
    assert.equal(attempted.rows.length, 0);
  });

  await check('la demande de formule passe par la RPC et respecte les rôles', async () => {
    const owner = await queryAs(
      users.ownerA,
      `select public.request_subscription_plan('20000000-0000-4000-8000-000000000001', 'pro') as s`
    );
    assert.equal(owner.rows[0].s.requested_plan, 'pro');
    assert.ok(owner.rows[0].s.requested_at);
    // La demande n'applique pas la formule : seul l'éditeur la change.
    assert.notEqual(owner.rows[0].s.plan, 'pro');
    assert.equal(owner.rows[0].s.plan, 'business');

    await expectFailure(
      'un caissier ne peut pas demander une formule par la RPC',
      async () => {
        await queryAs(
          users.cashierA1,
          `select public.request_subscription_plan('20000000-0000-4000-8000-000000000001', 'business')`
        );
      },
      /propriétaire/i
    );

    await expectFailure(
      'une formule inconnue est refusée',
      async () => {
        await queryAs(
          users.ownerA,
          `select public.request_subscription_plan('20000000-0000-4000-8000-000000000001', 'platinum')`
        );
      },
      /Formule inconnue/i
    );

    await db.query(
      `update public.shop_subscriptions
          set requested_plan = null, requested_at = null
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
  });

  await check('l’essai de 14 jours ouvre Pro, puis retombe sur Free', async () => {
    await db.query(
      `update public.shop_subscriptions
          set plan = 'free', status = 'essai',
              trial_started_at = now() - interval '3 days'
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    const during = await queryAs(
      users.ownerA,
      `select public.get_shop_subscription_state('20000000-0000-4000-8000-000000000001') as s`
    );
    assert.equal(during.rows[0].s.effective_plan, 'pro');
    assert.equal(during.rows[0].s.trial_active, true);
    assert.equal(during.rows[0].s.trial_days_left, 11);

    await db.query(
      `update public.shop_subscriptions
          set trial_started_at = now() - interval '15 days'
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    const after = await queryAs(
      users.ownerA,
      `select public.get_shop_subscription_state('20000000-0000-4000-8000-000000000001') as s`
    );
    assert.equal(after.rows[0].s.effective_plan, 'free');
    assert.equal(after.rows[0].s.trial_active, false);
    assert.equal(after.rows[0].s.limits.orders_per_month, 100);
    assert.equal(after.rows[0].s.limits.storage_locations, 10);
  });

  await check('le quota de casiers est appliqué en base', async () => {
    const existing = await db.query(
      `select count(*)::int as total from public.storage_locations where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    const remaining = 10 - existing.rows[0].total;
    for (let index = 0; index < remaining; index += 1) {
      await queryAs(
        users.ownerA,
        `insert into public.storage_locations
           (organization_id, shop_id, code, label, zone, capacity_packages)
         values ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Q-' || lpad('${index + 1}', 2, '0'), 'Quota', 'other', 5)`
      );
    }
    await expectFailure('la 11e place de rangement est refusée', async () => {
      await queryAs(
        users.ownerA,
        `insert into public.storage_locations
           (organization_id, shop_id, code, label, zone, capacity_packages)
         values ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Q-99', 'Trop', 'other', 5)`
      );
    }, /emplacements de rangement au maximum/i);

    await db.query(`delete from public.storage_locations where shop_id = '20000000-0000-4000-8000-000000000001' and code like 'Q-%'`);
  });

  await check('le quota de comptes est appliqué en base', async () => {
    // Le quota d'équipe se compte par organisation : toutes ses agences
    // doivent être en Free pour que le plafond s'applique.
    await db.query(
      `update public.shop_subscriptions
          set plan = 'free', status = 'essai', trial_started_at = now() - interval '15 days'
        where organization_id = '10000000-0000-4000-8000-000000000001'`
    );
    await expectFailure('un 3e compte actif est refusé en Free', async () => {
      await queryAs(
        users.ownerA,
        `insert into public.memberships (organization_id, shop_id, user_id, role, status)
         values ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002',
                 '00000000-0000-4000-8000-000000000301', 'cashier', 'active')`
      );
    }, /comptes au maximum/i);
    await db.query(
      `update public.shop_subscriptions
          set plan = 'business', status = 'actif'
        where organization_id = '10000000-0000-4000-8000-000000000001'`
    );
  });

  await check('le quota de commandes du mois est appliqué en base', async () => {
    // On remplit le mois en Business (illimité), puis on rétrograde en Free :
    // c'est le plafond de 100 commandes du mois qui doit bloquer la suivante.
    // Les commandes créées pour le test sont supprimées à la fin.
    await db.query(
      `with c as (
         select id from public.customers
          where organization_id = '10000000-0000-4000-8000-000000000001'
          limit 1
       )
       insert into public.orders (
         organization_id, shop_id, customer_id, ticket_number,
         customer_name_snapshot, customer_phone_snapshot, lines,
         subtotal_xof, total_xof, payment_method, promised_at
       )
       select '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', c.id,
              900000 + g, 'Client quota', '+2250700000099',
              '[{"name":"Chemise","quantity":1,"unitPrice":1000,"total":1000}]'::jsonb,
              1000, 1000, 'especes', now() + interval '1 day'
         from generate_series(1, 100) as g
         cross join c`
    );
    await db.query(
      `update public.shop_subscriptions
          set plan = 'free', status = 'essai', trial_started_at = now() - interval '15 days'
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    try {
      await expectFailure('la 101e commande du mois est refusée', async () => {
        // Les commandes se créent via public.create_order (insert révoqué) :
        // on teste ici le déclencheur de quota, qui s'applique quel que soit
        // le rôle.
        await db.query(
          `with c as (
             select id from public.customers
              where organization_id = '10000000-0000-4000-8000-000000000001'
              limit 1
           )
           insert into public.orders (
             organization_id, shop_id, customer_id, ticket_number,
             customer_name_snapshot, customer_phone_snapshot, lines,
             subtotal_xof, total_xof, payment_method, promised_at
           )
           select '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', c.id,
                  999999, 'Client quota', '+2250700000099',
                  '[{"name":"Chemise","quantity":1,"unitPrice":1000,"total":1000}]'::jsonb,
                  1000, 1000, 'especes', now() + interval '1 day'
             from c`
        );
      }, /commandes par mois au maximum/i);
    } finally {
      await db.query(
        `update public.shop_subscriptions
            set plan = 'business', status = 'actif'
          where shop_id = '20000000-0000-4000-8000-000000000001'`
      );
      await db.query(
        `delete from public.order_events
          where order_id in (
            select id from public.orders
             where shop_id = '20000000-0000-4000-8000-000000000001'
               and ticket_number between 900001 and 900100
          )`
      );
      await db.query(
        `delete from public.orders
          where shop_id = '20000000-0000-4000-8000-000000000001'
            and ticket_number between 900001 and 900100`
      );
    }
  });

  await check('le super-admin lit les comptes clients sans leurs commandes métier', async () => {
    const result = await queryAs(
      users.platform,
      'select public.get_platform_admin_snapshot() as snapshot'
    );
    const snapshot = result.rows[0].snapshot;
    assert.ok(snapshot.organizations.length >= 2);
    assert.equal(snapshot.config.registrations_open, true);
    assert.ok(snapshot.organizations.every((organization) => !('orders' in organization)));
    assert.ok(snapshot.organizations.every((organization) => Array.isArray(organization.shops)));
  });

  await expectFailure('un propriétaire ne peut pas lire la console super-admin', async () => {
    await queryAs(users.ownerA, 'select public.get_platform_admin_snapshot()');
  }, /réservé au super-admin/i);

  await expectFailure('un second super-admin actif est impossible', async () => {
    await db.query(
      `insert into public.platform_admins (user_id, note)
       values ('00000000-0000-4000-8000-000000000101', 'Second admin interdit')`
    );
  }, /duplicate|unique/i);

  await check('le super-admin valide une demande d’abonnement et journalise l’action', async () => {
    await queryAs(
      users.ownerA,
      `select public.request_subscription_plan('20000000-0000-4000-8000-000000000001', 'pro')`
    );
    await queryAs(
      users.platform,
      `select public.admin_set_shop_subscription(
        '20000000-0000-4000-8000-000000000001', 'pro', 'actif',
        date '2027-01-31', 'Paiement fictif vérifié'
      )`
    );
    const result = await db.query(
      `select plan, status, requested_plan, renews_on
         from public.shop_subscriptions
        where shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    assert.equal(result.rows[0].plan, 'pro');
    assert.equal(result.rows[0].status, 'actif');
    assert.equal(result.rows[0].requested_plan, null);
    assert.ok(result.rows[0].renews_on);
    const audit = await db.query(
      `select actor_type, action from public.audit_log
        where action = 'platform.subscription_updated'
          and shop_id = '20000000-0000-4000-8000-000000000001'`
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].actor_type, 'platform');
  });

  await expectFailure('un propriétaire ne peut pas appliquer lui-même une formule par la RPC admin', async () => {
    await queryAs(
      users.ownerA,
      `select public.admin_set_shop_subscription(
        '20000000-0000-4000-8000-000000000001', 'business', 'actif'
      )`
    );
  }, /réservé au super-admin/i);

  await check('le verrouillage super-admin ferme réellement les accès RLS puis les rouvre', async () => {
    await queryAs(
      users.platform,
      `select public.admin_set_organization_status(
        '10000000-0000-4000-8000-000000000002', 'suspended', 'Support : compte fictif verrouillé'
      )`
    );
    const lockedShops = await queryAs(users.ownerB, 'select id from public.shops');
    const lockedOrders = await queryAs(users.ownerB, 'select id from public.orders');
    assert.equal(lockedShops.rows.length, 0);
    assert.equal(lockedOrders.rows.length, 0);
    await expectFailure('un compte verrouillé ne lit plus son abonnement', async () => {
      await queryAs(
        users.ownerB,
        `select public.get_shop_subscription_state('20000000-0000-4000-8000-000000000003')`
      );
    }, /Accès refusé/i);

    await queryAs(
      users.platform,
      `select public.admin_set_organization_status(
        '10000000-0000-4000-8000-000000000002', 'active', 'Support : compte fictif réactivé'
      )`
    );
    const restored = await queryAs(users.ownerB, 'select id from public.shops');
    assert.equal(restored.rows.length, 1);
  });

  await expectFailure('un propriétaire ne peut pas verrouiller un autre compte', async () => {
    await queryAs(
      users.ownerA,
      `select public.admin_set_organization_status(
        '10000000-0000-4000-8000-000000000002', 'suspended', 'Tentative interdite'
      )`
    );
  }, /réservé au super-admin/i);

  await check('les notes de support restent internes au super-admin', async () => {
    const result = await queryAs(
      users.platform,
      `select public.admin_add_support_note(
        '10000000-0000-4000-8000-000000000002', 'configuration',
        'Réglage fictif vérifié avec le propriétaire',
        '20000000-0000-4000-8000-000000000003'
      ) as snapshot`
    );
    const organization = result.rows[0].snapshot.organizations.find(
      (entry) => entry.id === '10000000-0000-4000-8000-000000000002'
    );
    assert.equal(organization.support_notes.length, 1);
    assert.equal(organization.support_notes[0].category, 'configuration');
    await expectFailure('un propriétaire ne lit pas les notes internes directement', async () => {
      await queryAs(users.ownerB, 'select id from public.platform_support_notes');
    }, /permission denied/i);
  });

  await check('la configuration globale ferme puis rouvre les nouvelles inscriptions', async () => {
    await queryAs(
      users.platform,
      `select public.admin_update_platform_config(false, 'Maintenance technique fictive', 'warning')`
    );
    const publicConfig = await queryAs(
      users.ownerA,
      'select public.get_platform_public_config() as config'
    );
    assert.equal(publicConfig.rows[0].config.registrations_open, false);
    assert.equal(publicConfig.rows[0].config.support_message, 'Maintenance technique fictive');
    await expectFailure('un nouveau pressing ne peut pas être créé pendant la fermeture', async () => {
      await queryAs(
        users.otherCustomer,
        `select public.create_my_organization('Inscription Fermée Fictive', 'Agence Fermée')`
      );
    }, /temporairement fermées/i);

    await queryAs(
      users.platform,
      `select public.admin_update_platform_config(true, '', 'info')`
    );
    const reopened = await queryAs(
      users.ownerA,
      'select public.get_platform_public_config() as config'
    );
    assert.equal(reopened.rows[0].config.registrations_open, true);
  });

  await expectFailure('un propriétaire ne peut pas changer la configuration globale', async () => {
    await queryAs(
      users.ownerA,
      `select public.admin_update_platform_config(false, 'Tentative interdite', 'critical')`
    );
  }, /réservé au super-admin/i);

  await check('le super-admin lit les opérations sans données métier et le tenant est refusé', async () => {
    const result = await queryAs(users.platform, 'select public.get_platform_operations_snapshot() as snapshot');
    const snapshot = result.rows[0].snapshot;
    assert.ok(Array.isArray(snapshot.plan_offers));
    assert.ok(Array.isArray(snapshot.invoices));
    assert.ok(!('orders' in snapshot));
    assert.ok(!('customers' in snapshot));
    assert.ok(!('stock' in snapshot));
    await expectFailure('un propriétaire ne peut pas lire les opérations plateforme', async () => {
      await queryAs(users.ownerA, 'select public.get_platform_operations_snapshot()');
    }, /réservé au super-admin/i);
  });

  await check('la facturation gère paiement partiel, remboursement, avoir et audit avant/après', async () => {
    await queryAs(
      users.platform,
      `select public.admin_platform_command('invoice.create', jsonb_build_object(
        'organization_id', '10000000-0000-4000-8000-000000000001',
        'shop_id', '20000000-0000-4000-8000-000000000001',
        'period_start', current_date - 15, 'period_end', current_date + 15,
        'due_on', current_date + 15, 'subtotal_xof', 10000,
        'discount_xof', 0, 'note', 'Facture de test PGlite'
      ))`
    );
    const created = await db.query(
      `select id, total_xof from public.platform_invoices
        where note = 'Facture de test PGlite' order by created_at desc limit 1`
    );
    const invoiceId = created.rows[0].id;
    assert.equal(created.rows[0].total_xof, 10000);
    await queryAs(users.platform, `select public.admin_platform_command('payment.record', jsonb_build_object(
      'invoice_id', '${invoiceId}', 'amount_xof', 4000,
      'method', 'wave', 'status', 'recorded', 'reference', 'WAVE-PGLITE-1'
    ))`);
    let state = await db.query(`select status from public.platform_invoices where id = '${invoiceId}'`);
    assert.equal(state.rows[0].status, 'issued');
    await queryAs(users.platform, `select public.admin_platform_command('payment.record', jsonb_build_object(
      'invoice_id', '${invoiceId}', 'amount_xof', 6000,
      'method', 'orange_money', 'status', 'recorded', 'reference', 'OM-PGLITE-1'
    ))`);
    state = await db.query(`select status from public.platform_invoices where id = '${invoiceId}'`);
    assert.equal(state.rows[0].status, 'paid');
    await queryAs(users.platform, `select public.admin_platform_command('payment.record', jsonb_build_object(
      'invoice_id', '${invoiceId}', 'amount_xof', 2000,
      'method', 'wave', 'status', 'refunded', 'reference', 'REFUND-PGLITE-1'
    ))`);
    state = await db.query(`select status from public.platform_invoices where id = '${invoiceId}'`);
    assert.equal(state.rows[0].status, 'issued');
    await queryAs(users.platform, `select public.admin_platform_command('credit_note.create', jsonb_build_object(
      'invoice_id', '${invoiceId}', 'amount_xof', 2000, 'reason', 'Avoir de test PGlite'
    ))`);
    state = await db.query(`select status from public.platform_invoices where id = '${invoiceId}'`);
    assert.equal(state.rows[0].status, 'paid');
    const audit = await db.query(
      `select metadata from public.audit_log
        where action like 'platform.platform_%' and resource_id = '${invoiceId}'
        order by created_at desc limit 1`
    );
    assert.ok(audit.rows.length > 0);
    assert.ok('before' in audit.rows[0].metadata);
    assert.ok('after' in audit.rows[0].metadata);
    await expectFailure('un avoir ne peut pas dépasser le solde après encaissements', async () => {
      await queryAs(users.platform, `select public.admin_platform_command('credit_note.create', jsonb_build_object(
        'invoice_id', '${invoiceId}', 'amount_xof', 1, 'reason', 'Avoir excessif interdit'
      ))`);
    }, /solde restant/i);
    await expectFailure('un paiement Mobile Money confirmé exige une référence opérateur', async () => {
      await queryAs(users.platform, `select public.admin_platform_command('invoice.create', jsonb_build_object(
        'organization_id', '10000000-0000-4000-8000-000000000001',
        'shop_id', '20000000-0000-4000-8000-000000000001',
        'period_start', date '2026-11-01', 'period_end', date '2026-12-01',
        'due_on', date '2026-12-01', 'subtotal_xof', 5000,
        'discount_xof', 0, 'note', 'Facture référence obligatoire PGlite'
      ))`);
      const referenceInvoice = await db.query(`select id from public.platform_invoices where note = 'Facture référence obligatoire PGlite'`);
      await queryAs(users.platform, `select public.admin_platform_command('payment.record', jsonb_build_object(
        'invoice_id', '${referenceInvoice.rows[0].id}', 'amount_xof', 100,
        'method', 'wave', 'status', 'recorded', 'reference', ''
      ))`);
    }, /référence opérateur/i);
    await expectFailure('un tenant ne peut pas appeler la commande de facturation admin', async () => {
      await queryAs(users.ownerA, `select public.admin_platform_command('payment.record', '{}'::jsonb)`);
    }, /réservé au super-admin/i);
  });

  await check('le support isole les tenants et masque les notes internes', async () => {
    const adminSnapshot = await queryAs(users.platform, `select public.admin_platform_command('ticket.create', jsonb_build_object(
      'organization_id', '10000000-0000-4000-8000-000000000001',
      'shop_id', '20000000-0000-4000-8000-000000000001',
      'subject', 'Ticket PGlite privé', 'priority', 'high',
      'body', 'Note interne initiale', 'internal', true
    )) as snapshot`);
    const ticket = adminSnapshot.rows[0].snapshot.tickets.find((entry) => entry.subject === 'Ticket PGlite privé');
    assert.ok(ticket);
    await queryAs(users.platform, `select public.admin_platform_command('ticket.reply', jsonb_build_object(
      'ticket_id', '${ticket.id}', 'body', 'Réponse visible du support', 'internal', false
    ))`);
    const ownerA = await queryAs(users.ownerA, 'select public.get_my_support_snapshot() as snapshot');
    const visible = ownerA.rows[0].snapshot.tickets.find((entry) => entry.id === ticket.id);
    assert.ok(visible);
    assert.equal(visible.messages.length, 1);
    assert.equal(visible.messages[0].body, 'Réponse visible du support');
    const ownerB = await queryAs(users.ownerB, 'select public.get_my_support_snapshot() as snapshot');
    assert.ok(!ownerB.rows[0].snapshot.tickets.some((entry) => entry.id === ticket.id));
    await expectFailure('un autre tenant ne peut pas répondre au ticket', async () => {
      await queryAs(users.ownerB, `select public.tenant_support_command('reply', jsonb_build_object(
        'ticket_id', '${ticket.id}', 'body', 'Intrusion interdite'
      ))`);
    }, /introuvable|refusé/i);
  });

  await check('une campagne cible la maintenance et prépare les messages sans les marquer envoyés', async () => {
    await queryAs(users.platform, `select public.admin_platform_command('campaign.save', jsonb_build_object(
      'title', 'Maintenance Alpha PGlite', 'body', 'Intervention ciblée fictive',
      'tone', 'warning', 'audience_type', 'organization',
      'audience_value', '10000000-0000-4000-8000-000000000001',
      'channels', jsonb_build_array('in_app', 'email', 'whatsapp'), 'status', 'published', 'maintenance', true
    ))`);
    const ownerA = await queryAs(users.ownerA, 'select public.get_platform_public_config() as config');
    assert.equal(ownerA.rows[0].config.maintenance_mode, true);
    assert.equal(ownerA.rows[0].config.support_message, 'Intervention ciblée fictive');
    const ownerB = await queryAs(users.ownerB, 'select public.get_platform_public_config() as config');
    assert.equal(ownerB.rows[0].config.maintenance_mode, false);
    const outbound = await db.query(`select channel, recipient, status from public.platform_outbound_messages where subject = 'Maintenance Alpha PGlite'`);
    assert.ok(outbound.rows.length > 0);
    assert.ok(outbound.rows.every((entry) => entry.status === 'queued'));
    assert.equal(outbound.rows.find((entry) => entry.channel === 'email')?.recipient, 'proprietaire-a@example.test');
    assert.equal(outbound.rows.find((entry) => entry.channel === 'whatsapp')?.recipient, '+2250700000101');
    await db.query(`update public.platform_campaigns set status = 'archived' where title = 'Maintenance Alpha PGlite'`);
    const cancelled = await db.query(`select status from public.platform_outbound_messages where subject = 'Maintenance Alpha PGlite' and channel <> 'in_app'`);
    assert.ok(cancelled.rows.length > 0);
    assert.ok(cancelled.rows.every((entry) => entry.status === 'cancelled'));
  });

  await check('le cycle d’automatisation passe une facture échue en retard', async () => {
    await queryAs(users.platform, `select public.admin_platform_command('invoice.create', jsonb_build_object(
      'organization_id', '10000000-0000-4000-8000-000000000001',
      'shop_id', '20000000-0000-4000-8000-000000000001',
      'period_start', date '2020-01-01', 'period_end', date '2020-02-01',
      'due_on', date '2020-02-01', 'subtotal_xof', 5000,
      'discount_xof', 0, 'note', 'Facture échue PGlite'
    ))`);
    await queryAs(users.platform, `select public.admin_platform_command('automation.run', '{}'::jsonb)`);
    const overdue = await db.query(`select status from public.platform_invoices where note = 'Facture échue PGlite'`);
    assert.equal(overdue.rows[0].status, 'overdue');
    const runs = await db.query(`select summary from public.platform_automation_runs order by created_at desc limit 1`);
    assert.ok(Number(runs.rows[0].summary.overdue_invoices) >= 1);
  });

  await check('une offre inactive conserve ses quotas et expose les modules de la formule effective', async () => {
    await db.query(`update public.shop_subscriptions set plan = 'business', status = 'actif', requested_plan = null, requested_at = null where shop_id = '20000000-0000-4000-8000-000000000001'`);
    await db.query(`update public.platform_plan_offers
      set active = false, max_users = 9, modules = array['pos', 'priority_support']
      where plan = 'business'`);
    try {
      const state = await queryAs(users.ownerA, `select public.get_shop_subscription_state('20000000-0000-4000-8000-000000000001') as state`);
      assert.equal(state.rows[0].state.effective_plan, 'business');
      assert.equal(state.rows[0].state.limits.users, 9);
      assert.deepEqual(state.rows[0].state.modules, ['pos', 'priority_support']);
      await expectFailure('une formule inactive ne peut plus être demandée', async () => {
        await queryAs(users.ownerA, `select public.request_subscription_plan('20000000-0000-4000-8000-000000000001', 'business')`);
      }, /plus proposée/i);
    } finally {
      await db.query(`update public.platform_plan_offers
        set active = true, max_users = null,
            modules = array['pos', 'catalog', 'daily_reports', 'manual_backup', 'customer_portal', 'delivery_tracking', 'delivery_proof', 'detailed_reports', 'multi_shop', 'priority_support']
        where plan = 'business'`);
    }
  });

  await check('les sessions du compte admin alimentent historique et alerte inhabituelle', async () => {
    await db.query(`insert into auth.sessions (user_id, ip, user_agent) values
      ('${users.platform}', '127.0.0.1', 'Navigateur initial PGlite')`);
    await db.query(`insert into auth.sessions (user_id, ip, user_agent) values
      ('${users.platform}', '127.0.0.2', 'Nouvel appareil PGlite')`);
    const result = await queryAs(users.platform, 'select public.get_platform_operations_snapshot() as snapshot');
    assert.ok(result.rows[0].snapshot.sessions.length >= 2);
    assert.ok(result.rows[0].snapshot.security_events.length >= 2);
    assert.ok(result.rows[0].snapshot.notifications.some((entry) => entry.kind === 'security'));
  });

  await check('le propriétaire enregistre une sauvegarde métier avec ses identifiants historiques', async () => {
    const result = await queryAs(
      users.ownerA,
      `select public.save_workspace_snapshot($1, $2::jsonb, $3) as save`,
      [
        '20000000-0000-4000-8000-000000000001',
        JSON.stringify({
          customers: [{ id: 'client-local-1', name: 'Cliente Historique', phone: '0700000000' }],
          orders: [{ id: 'order-local-1', ticketNumber: 42, customerId: 'client-local-1', status: 'pending' }],
          employees: [{ id: 'employee-local-1', fullName: 'Employé Historique' }],
          expenses: [{ id: 'expense-local-1', amountXof: 2500 }],
          cashRegister: { status: 'open', currentCashXof: 15000 },
          nextTicketNumber: 43,
        }),
        0,
      ]
    );
    assert.equal(result.rows[0].save.version, 1);
    assert.equal(result.rows[0].save.sections.length, 6);
  });

  await check('la reconnexion restaure la sauvegarde exacte et les permissions du propriétaire', async () => {
    const result = await queryAs(
      users.ownerA,
      `select public.get_workspace_snapshot('20000000-0000-4000-8000-000000000001') as snapshot`
    );
    const snapshot = result.rows[0].snapshot;
    assert.equal(snapshot.version, 1);
    assert.equal(snapshot.data.orders[0].id, 'order-local-1');
    assert.equal(snapshot.data.orders[0].ticketNumber, 42);
    assert.equal(snapshot.data.orders[0].customerId, 'client-local-1');
    assert.equal(snapshot.data.nextTicketNumber, 43);
    assert.equal(snapshot.permissions.expenses.write, true);
  });

  await check('la caisse lit ses sections sans recevoir les dépenses ni les présences', async () => {
    const result = await queryAs(
      users.cashierA1,
      `select public.get_workspace_snapshot('20000000-0000-4000-8000-000000000001') as snapshot`
    );
    const snapshot = result.rows[0].snapshot;
    assert.equal(snapshot.data.customers[0].id, 'client-local-1');
    assert.equal(snapshot.data.cashRegister.currentCashXof, 15000);
    assert.ok(!('expenses' in snapshot.data));
    assert.ok(!('attendanceRecords' in snapshot.data));
    assert.equal(snapshot.permissions.employees.read, true);
    assert.equal(snapshot.permissions.employees.write, false);
  });

  await check('la caisse peut enregistrer ses clients avec contrôle de version', async () => {
    const result = await queryAs(
      users.cashierA1,
      `select public.save_workspace_snapshot($1, $2::jsonb, $3) as save`,
      [
        '20000000-0000-4000-8000-000000000001',
        JSON.stringify({ customers: [{ id: 'client-local-1', name: 'Cliente Mise à Jour' }] }),
        1,
      ]
    );
    assert.equal(result.rows[0].save.version, 2);
  });

  await expectFailure('la caisse ne peut pas écrire le personnel dans la sauvegarde', async () => {
    await queryAs(
      users.cashierA1,
      `select public.save_workspace_snapshot($1, $2::jsonb, $3)`,
      [
        '20000000-0000-4000-8000-000000000001',
        JSON.stringify({ employees: [{ id: 'employee-forbidden' }] }),
        2,
      ]
    );
  }, /rôle ne permet pas/i);

  await check('l’atelier peut synchroniser le stock sans recevoir le CRM ni les dépenses', async () => {
    const before = await queryAs(
      users.workshopA2,
      `select public.get_workspace_snapshot('20000000-0000-4000-8000-000000000002') as snapshot`
    );
    assert.ok(!('customers' in before.rows[0].snapshot.data));
    assert.ok(!('expenses' in before.rows[0].snapshot.data));
    const result = await queryAs(
      users.workshopA2,
      `select public.save_workspace_snapshot($1, $2::jsonb, $3) as save`,
      [
        '20000000-0000-4000-8000-000000000002',
        JSON.stringify({ stockMovements: [{ id: 'movement-local-1', type: 'out', quantity: 2 }] }),
        0,
      ]
    );
    assert.equal(result.rows[0].save.version, 1);
  });

  await expectFailure('une autre organisation ne peut pas lire la sauvegarde du pressing', async () => {
    await queryAs(
      users.ownerB,
      `select public.get_workspace_snapshot('20000000-0000-4000-8000-000000000001')`
    );
  }, /introuvable ou inaccessible/i);

  await expectFailure('une écriture sur une ancienne version est refusée', async () => {
    await queryAs(
      users.ownerA,
      `select public.save_workspace_snapshot($1, $2::jsonb, $3)`,
      [
        '20000000-0000-4000-8000-000000000001',
        JSON.stringify({ nextTicketNumber: 44 }),
        0,
      ]
    );
  }, /Conflit de version/i);

  await expectFailure('le super-admin sans rattachement ne lit pas la sauvegarde métier', async () => {
    await queryAs(
      users.platform,
      `select public.get_workspace_snapshot('20000000-0000-4000-8000-000000000001')`
    );
  }, /introuvable ou inaccessible/i);

  await expectFailure('la table de sauvegarde ne peut pas être lue directement par un compte authentifié', async () => {
    await queryAs(users.ownerA, 'select data from public.workspace_snapshots');
  }, /permission denied/i);

  await expectFailure('une section arbitraire est refusée par la sauvegarde', async () => {
    await queryAs(
      users.ownerA,
      `select public.save_workspace_snapshot($1, $2::jsonb, $3)`,
      [
        '20000000-0000-4000-8000-000000000001',
        JSON.stringify({ platformSecrets: [{ id: 'forbidden' }] }),
        2,
      ]
    );
  }, /Section de sauvegarde inconnue/i);

  // ---------------------------------------------------------------------------
  // Demandes explicites de rattachement client → fiche CRM
  // ---------------------------------------------------------------------------

  const linkTestIds = {
    managerA1: '00000000-0000-4000-8000-000000000501',
    managerA2: '00000000-0000-4000-8000-000000000502',
    clientPending1: '00000000-0000-4000-8000-000000000511',
    clientPending2: '00000000-0000-4000-8000-000000000512',
    clientNoPhone: '00000000-0000-4000-8000-000000000513',
    clientMismatch: '00000000-0000-4000-8000-000000000514',
    clientReordered: '00000000-0000-4000-8000-000000000515',
    custExactA: '40000000-0000-4000-8000-000000000501',
    custSameNameDiffPhoneA: '40000000-0000-4000-8000-000000000502',
    custNoPhoneA: '40000000-0000-4000-8000-000000000503',
    custReorderedA: '40000000-0000-4000-8000-000000000504',
    custExactB: '40000000-0000-4000-8000-000000000505',
    orderExactA: '50000000-0000-4000-8000-000000000501',
    orderExactB: '50000000-0000-4000-8000-000000000502',
    orgA: '10000000-0000-4000-8000-000000000001',
    orgB: '10000000-0000-4000-8000-000000000002',
    shopA1: '20000000-0000-4000-8000-000000000001',
    shopA2: '20000000-0000-4000-8000-000000000002',
    shopB1: '20000000-0000-4000-8000-000000000003',
  };

  await db.exec(`
    insert into auth.users (id, email, phone, raw_user_meta_data) values
      ('${linkTestIds.managerA1}', 'gerant-a1@example.test', '+2250700000501', '{"full_name":"Gérant A1"}'::jsonb),
      ('${linkTestIds.managerA2}', 'gerant-a2@example.test', '+2250700000502', '{"full_name":"Gérant A2"}'::jsonb),
      ('${linkTestIds.clientPending1}', 'demandeur-1@example.test', '+2250700000511', '{"full_name":"Demandeur Un"}'::jsonb),
      ('${linkTestIds.clientPending2}', 'demandeur-2@example.test', '+2250700000512', '{"full_name":"Demandeur Deux"}'::jsonb),
      ('${linkTestIds.clientNoPhone}', 'sans-tel@example.test', null, '{"full_name":"Sans Téléphone"}'::jsonb),
      ('${linkTestIds.clientMismatch}', 'diff-tel@example.test', '+2250700000599', '{"full_name":"Demandeur Un"}'::jsonb),
      ('${linkTestIds.clientReordered}', 'reordonne@example.test', '+2250712345678', '{"full_name":"Test Chiffres"}'::jsonb);

    insert into public.memberships (organization_id, shop_id, user_id, role) values
      ('${linkTestIds.orgA}', '${linkTestIds.shopA1}', '${linkTestIds.managerA1}', 'shop_manager'),
      ('${linkTestIds.orgA}', '${linkTestIds.shopA2}', '${linkTestIds.managerA2}', 'shop_manager');

    insert into public.customers (id, organization_id, full_name, phone_display, phone_e164, address) values
      ('${linkTestIds.custExactA}', '${linkTestIds.orgA}', 'Demandeur Un', '07 00 00 05 11', '+2250700000511', 'Cocody'),
      ('${linkTestIds.custSameNameDiffPhoneA}', '${linkTestIds.orgA}', 'Demandeur Un', '07 00 00 05 98', '+2250700000598', 'Cocody'),
      ('${linkTestIds.custNoPhoneA}', '${linkTestIds.orgA}', 'Fiche Sans Numéro', 'Non renseigné', null, 'Plateau'),
      ('${linkTestIds.custReorderedA}', '${linkTestIds.orgA}', 'Test Chiffres', '07 87 65 43 21', '+2250787654321', 'Cocody'),
      ('${linkTestIds.custExactB}', '${linkTestIds.orgB}', 'Demandeur Un', '07 00 00 05 11', '+2250700000511', 'Marcory');

    insert into public.orders (
      id, organization_id, shop_id, customer_id,
      customer_name_snapshot, customer_phone_snapshot, customer_address_snapshot,
      lines, subtotal_xof, total_xof, deposit_paid_xof, payment_method,
      status, promised_at, fulfillment_method, created_by
    ) values
      (
        '${linkTestIds.orderExactA}', '${linkTestIds.orgA}', '${linkTestIds.shopA1}', '${linkTestIds.custExactA}',
        'Demandeur Un', '07 00 00 05 11', 'Cocody',
        '[{"name":"Chemise","quantity":1,"unitPrice":500,"subtotal":500}]'::jsonb,
        500, 500, 0, 'especes', 'received', now() + interval '1 day', 'counter_pickup', '${users.ownerA}'
      ),
      (
        '${linkTestIds.orderExactB}', '${linkTestIds.orgB}', '${linkTestIds.shopB1}', '${linkTestIds.custExactB}',
        'Demandeur Un', '07 00 00 05 11', 'Marcory',
        '[{"name":"Pantalon","quantity":1,"unitPrice":800,"subtotal":800}]'::jsonb,
        800, 800, 0, 'especes', 'washing', now() + interval '1 day', 'counter_pickup', '${users.ownerB}'
      );
  `);

  await check('lookup_pressing_by_public_slug expose uniquement les infos publiques d’une agence active', async () => {
    const anonFound = await asRole('anon', null, () =>
      db.query(`select public.lookup_pressing_by_public_slug('alpha-cocody-fictif') as info`)
    );
    assert.deepEqual(anonFound.rows[0].info, {
      public_slug: 'alpha-cocody-fictif',
      shop_name: 'Alpha Cocody',
      organization_name: 'Pressing Alpha Fictif',
      city: 'Abidjan',
    });

    const missing = await asRole('anon', null, () =>
      db.query(`select public.lookup_pressing_by_public_slug('inconnu-999') as info`)
    );
    assert.equal(missing.rows[0].info, null);

    const invalid = await asRole('anon', null, () =>
      db.query(`select public.lookup_pressing_by_public_slug('UPPER_BAD!') as info`)
    );
    assert.equal(invalid.rows[0].info, null);
  });

  await check('une inscription seule ne crée ni demande ni liaison active', async () => {
    const reqs = await queryAs(linkTestIds.clientPending1, 'select id from public.customer_link_requests');
    const links = await queryAs(linkTestIds.clientPending1, 'select id from public.customer_account_links');
    const orders = await queryAs(linkTestIds.clientPending1, 'select id from public.orders');
    assert.equal(reqs.rows.length, 0);
    assert.equal(links.rows.length, 0);
    assert.equal(orders.rows.length, 0);
  });

  await expectFailure('submit_customer_link_request refuse un profil sans téléphone valide', async () => {
    await queryAs(
      linkTestIds.clientNoPhone,
      `select public.submit_customer_link_request('alpha-cocody-fictif')`
    );
  }, /numéro de téléphone valide/i);

  await expectFailure('anon ne peut pas appeler submit_customer_link_request', async () => {
    await asRole('anon', null, () =>
      db.query(`select public.submit_customer_link_request('alpha-cocody-fictif')`)
    );
  }, /permission denied/i);

  let reqA1Id;
  let reqA2Id;
  let reqB1Id;
  let reqReorderedId;
  let approvedLinkA1Id;

  await check('submit_customer_link_request crée une demande pending et reste idempotent', async () => {
    const first = await queryAs(
      linkTestIds.clientPending1,
      `select public.submit_customer_link_request('alpha-cocody-fictif') as res`
    );
    assert.equal(first.rows[0].res.status, 'pending');
    assert.equal(first.rows[0].res.already_pending, false);
    assert.equal(first.rows[0].res.submitted_phone_e164, '+2250700000511');
    reqA1Id = first.rows[0].res.id;

    // Double clic / rappel concurrent : renvoie la même demande sans doublon.
    const second = await queryAs(
      linkTestIds.clientPending1,
      `select public.submit_customer_link_request('alpha-cocody-fictif') as res`
    );
    assert.equal(second.rows[0].res.id, reqA1Id);
    assert.equal(second.rows[0].res.already_pending, true);

    // Un même client peut déposer une demande indépendante chez une autre organisation (B).
    const otherOrg = await queryAs(
      linkTestIds.clientPending1,
      `select public.submit_customer_link_request('bravo-marcory-fictif') as res`
    );
    assert.equal(otherOrg.rows[0].res.status, 'pending');
    assert.equal(otherOrg.rows[0].res.already_pending, false);
    reqB1Id = otherOrg.rows[0].res.id;

    // Demandeur 2 cible l'agence A2.
    const reqA2 = await queryAs(
      linkTestIds.clientPending2,
      `select public.submit_customer_link_request('alpha-plateau-fictif') as res`
    );
    reqA2Id = reqA2.rows[0].res.id;

    // Demandeur aux chiffres réordonnés cible A1.
    const reqReord = await queryAs(
      linkTestIds.clientReordered,
      `select public.submit_customer_link_request('alpha-cocody-fictif') as res`
    );
    reqReorderedId = reqReord.rows[0].res.id;
  });

  await expectFailure('un utilisateur authentifié ne peut pas insérer directement dans customer_link_requests', async () => {
    await queryAs(
      linkTestIds.clientPending1,
      `insert into public.customer_link_requests (organization_id, shop_id, user_id, submitted_name, submitted_email, submitted_phone_e164)
       values ('${linkTestIds.orgA}', '${linkTestIds.shopA1}', '${linkTestIds.clientPending1}', 'Cheat', 'cheat@example.test', '+2250700000511')`
    );
  }, /permission denied/i);

  await expectFailure('un utilisateur authentifié ne peut pas modifier directement customer_link_requests', async () => {
    await queryAs(
      users.ownerA,
      `update public.customer_link_requests set status = 'approved' where id = '${reqA1Id}'`
    );
  }, /permission denied/i);

  await expectFailure('un utilisateur authentifié ne peut pas insérer directement dans customer_account_links', async () => {
    await queryAs(
      linkTestIds.clientPending1,
      `insert into public.customer_account_links (organization_id, customer_id, user_id, verified_phone_e164)
       values ('${linkTestIds.orgA}', '${linkTestIds.custExactA}', '${linkTestIds.clientPending1}', '+2250700000511')`
    );
  }, /permission denied/i);

  await check('RLS et périmètres d’agence isolent strictement les demandes de liaison', async () => {
    const client1Rows = await queryAs(
      linkTestIds.clientPending1,
      'select id from public.customer_link_requests'
    );
    assert.deepEqual(idsOf(client1Rows.rows), [reqA1Id, reqB1Id].sort());

    const ownerARows = await queryAs(
      users.ownerA,
      'select id from public.customer_link_requests'
    );
    assert.deepEqual(idsOf(ownerARows.rows), [reqA1Id, reqA2Id, reqReorderedId].sort());

    const managerA1Rows = await queryAs(
      linkTestIds.managerA1,
      'select id from public.customer_link_requests'
    );
    assert.deepEqual(idsOf(managerA1Rows.rows), [reqA1Id, reqReorderedId].sort());

    const managerA2Rows = await queryAs(
      linkTestIds.managerA2,
      'select id from public.customer_link_requests'
    );
    assert.deepEqual(idsOf(managerA2Rows.rows), [reqA2Id]);

    const cashierRows = await queryAs(users.cashierA1, 'select id from public.customer_link_requests');
    const workshopRows = await queryAs(users.workshopA2, 'select id from public.customer_link_requests');
    const courierRows = await queryAs(users.courierA1, 'select id from public.customer_link_requests');
    const ownerBRows = await queryAs(users.ownerB, 'select id from public.customer_link_requests');
    assert.equal(cashierRows.rows.length, 0);
    assert.equal(workshopRows.rows.length, 0);
    assert.equal(courierRows.rows.length, 0);
    assert.deepEqual(idsOf(ownerBRows.rows), [reqB1Id]);

    // Admin plateforme peut auditer en lecture seule.
    const platformRows = await queryAs(users.platform, 'select id from public.customer_link_requests');
    assert.equal(platformRows.rows.length, 4);
  });

  await expectFailure('le client ne peut pas s’auto-approuver', async () => {
    await queryAs(
      linkTestIds.clientPending1,
      `select public.approve_customer_link_request('${reqA1Id}', '${linkTestIds.custExactA}', 'in_person', true)`
    );
  }, /introuvable ou inaccessible/i);

  await expectFailure('un gérant A1 ne peut pas consulter les candidats CRM de A2', async () => {
    await queryAs(
      linkTestIds.managerA1,
      `select public.list_customer_link_candidates('${reqA2Id}', null)`
    );
  }, /introuvable ou inaccessible/i);

  await expectFailure('un gérant A1 ne peut pas approuver une demande de A2', async () => {
    await queryAs(
      linkTestIds.managerA1,
      `select public.approve_customer_link_request('${reqA2Id}', '${linkTestIds.custExactA}', 'in_person', true)`
    );
  }, /introuvable ou inaccessible/i);

  await expectFailure('un caissier ne peut pas approuver une demande', async () => {
    await queryAs(
      users.cashierA1,
      `select public.approve_customer_link_request('${reqA1Id}', '${linkTestIds.custExactA}', 'in_person', true)`
    );
  }, /introuvable ou inaccessible/i);

  await expectFailure('l’admin plateforme ne peut pas approuver métier sans rôle agence', async () => {
    await queryAs(
      users.platform,
      `select public.approve_customer_link_request('${reqA1Id}', '${linkTestIds.custExactA}', 'in_person', true)`
    );
  }, /introuvable ou inaccessible/i);

  await check('list_customer_link_candidates signale uniquement l’égalité E.164 exacte (aucun fuzzy score)', async () => {
    const candidates = await queryAs(
      linkTestIds.managerA1,
      `select public.list_customer_link_candidates('${reqA1Id}', 'Demandeur') as rows`
    );
    const list = candidates.rows[0].rows;
    assert.equal(list.length, 2);
    const exact = list.find((c) => c.id === linkTestIds.custExactA);
    const diff = list.find((c) => c.id === linkTestIds.custSameNameDiffPhoneA);
    assert.equal(exact.exact_phone_match, true);
    assert.equal(diff.exact_phone_match, false);
    assert.ok(!('matchScore' in exact) && !('score' in exact));

    const reorderedCandidates = await queryAs(
      linkTestIds.managerA1,
      `select public.list_customer_link_candidates('${reqReorderedId}', 'Test Chiffres') as rows`
    );
    assert.equal(reorderedCandidates.rows[0].rows[0].exact_phone_match, false);
  });

  await expectFailure('refuse même nom mais numéro différent', async () => {
    await queryAs(
      linkTestIds.managerA1,
      `select public.approve_customer_link_request('${reqA1Id}', '${linkTestIds.custSameNameDiffPhoneA}', 'in_person', true)`
    );
  }, /ne correspond pas exactement/i);

  await expectFailure('refuse fiche CRM sans numéro E.164', async () => {
    await queryAs(
      linkTestIds.managerA1,
      `select public.approve_customer_link_request('${reqA1Id}', '${linkTestIds.custNoPhoneA}', 'in_person', true)`
    );
  }, /pas de numéro E.164 vérifiable/i);

  await expectFailure('refuse chiffres identiques dans un ordre différent', async () => {
    await queryAs(
      linkTestIds.managerA1,
      `select public.approve_customer_link_request('${reqReorderedId}', '${linkTestIds.custReorderedA}', 'phone_call', true)`
    );
  }, /ne correspond pas exactement/i);

  await expectFailure('refuse fiche CRM appartenant à une autre organisation (B)', async () => {
    await queryAs(
      linkTestIds.managerA1,
      `select public.approve_customer_link_request('${reqA1Id}', '${linkTestIds.custExactB}', 'in_person', true)`
    );
  }, /introuvable dans cette organisation/i);

  await expectFailure('refuse une approbation sans confirmation humaine explicite', async () => {
    await queryAs(
      linkTestIds.managerA1,
      `select public.approve_customer_link_request('${reqA1Id}', '${linkTestIds.custExactA}', 'in_person', false)`
    );
  }, /confirmation explicite/i);

  await expectFailure('refuse une méthode de vérification invalide (ex. otp non configuré)', async () => {
    await queryAs(
      linkTestIds.managerA1,
      `select public.approve_customer_link_request('${reqA1Id}', '${linkTestIds.custExactA}', 'otp', true)`
    );
  }, /Méthode de vérification invalide/i);

  await check('approbation atomique crée liaison, notification outbox et audit_log ; client voit uniquement l’org liée', async () => {
    const approved = await queryAs(
      linkTestIds.managerA1,
      `select public.approve_customer_link_request('${reqA1Id}', '${linkTestIds.custExactA}', 'phone_call', true) as res`
    );
    const res = approved.rows[0].res;
    assert.equal(res.status, 'approved');
    assert.equal(res.verified_phone_e164, '+2250700000511');
    assert.equal(res.notification_event_key, `customer-link-approved:${reqA1Id}`);
    approvedLinkA1Id = res.link_id;

    // Le client voit désormais sa commande A mais PAS encore celle de B (toujours pending).
    const orders = await queryAs(linkTestIds.clientPending1, 'select id from public.orders');
    assert.deepEqual(idsOf(orders.rows), [linkTestIds.orderExactA]);

    const notif = await db.query(
      `select status, event_key, payload ->> 'event_type' as event_type
       from public.notification_outbox
       where event_key = $1`,
      [`customer-link-approved:${reqA1Id}`]
    );
    assert.equal(notif.rows.length, 1);
    assert.equal(notif.rows[0].status, 'completed');
    assert.equal(notif.rows[0].event_type, 'customer_link_request.approved');

    const audit = await db.query(
      `select action from public.audit_log
       where resource_type = 'customer_link_request' and resource_id = $1 and action = 'customer_link_request.approved'`,
      [reqA1Id]
    );
    assert.equal(audit.rows.length, 1);
  });

  await expectFailure('impossible de retraiter une demande déjà approuvée', async () => {
    await queryAs(
      linkTestIds.managerA1,
      `select public.reject_customer_link_request('${reqA1Id}', 'other', 'Trop tard')`
    );
  }, /déjà été traitée/i);

  await expectFailure('impossible de créer une nouvelle demande vers une organisation déjà liée', async () => {
    await queryAs(
      linkTestIds.clientPending1,
      `select public.submit_customer_link_request('alpha-plateau-fictif')`
    );
  }, /déjà rattaché/i);

  await check('refus conserve l’historique, notifie en outbox et permet une nouvelle soumission ultérieure', async () => {
    const rejected = await queryAs(
      linkTestIds.managerA1,
      `select public.reject_customer_link_request('${reqReorderedId}', 'phone_mismatch', 'Numéro différent sur la fiche.') as res`
    );
    assert.equal(rejected.rows[0].res.status, 'rejected');
    assert.equal(rejected.rows[0].res.rejection_reason_code, 'phone_mismatch');
    assert.equal(rejected.rows[0].res.notification_event_key, `customer-link-rejected:${reqReorderedId}`);

    const myList = await queryAs(
      linkTestIds.clientReordered,
      'select public.list_my_customer_link_requests() as rows'
    );
    assert.equal(myList.rows[0].rows.length, 1);
    assert.equal(myList.rows[0].rows[0].status, 'rejected');
    assert.equal(myList.rows[0].rows[0].rejection_message, 'Numéro différent sur la fiche.');
    assert.equal(myList.rows[0].rows[0].notification_status, 'delivered');

    // Nouvelle demande possible après refus.
    const resubmitted = await queryAs(
      linkTestIds.clientReordered,
      `select public.submit_customer_link_request('alpha-cocody-fictif') as res`
    );
    assert.equal(resubmitted.rows[0].res.status, 'pending');
    assert.notEqual(resubmitted.rows[0].res.id, reqReorderedId);

    // Annulation par le client demandeur uniquement.
    await expectFailure('un autre client ne peut pas annuler une demande tierce', async () => {
      await queryAs(
        linkTestIds.clientPending2,
        `select public.cancel_customer_link_request('${resubmitted.rows[0].res.id}')`
      );
    }, /introuvable ou inaccessible/i);

    const cancelled = await queryAs(
      linkTestIds.clientReordered,
      `select public.cancel_customer_link_request('${resubmitted.rows[0].res.id}') as res`
    );
    assert.equal(cancelled.rows[0].res.status, 'cancelled');
  });

  await check('list_active_customer_links et revoke_customer_link fonctionnent avec contrôle de rôle', async () => {
    const activeLinks = await queryAs(
      users.ownerA,
      `select public.list_active_customer_links('${linkTestIds.orgA}') as rows`
    );
    assert.ok(activeLinks.rows[0].rows.some((l) => l.id === approvedLinkA1Id));

    // Périmètre agence des gérants : la liaison approuvée via A1 est visible
    // par le gérant A1, mais jamais par le gérant A2 (même organisation).
    const managerA1Links = await queryAs(
      linkTestIds.managerA1,
      `select public.list_active_customer_links('${linkTestIds.orgA}') as rows`
    );
    assert.ok(managerA1Links.rows[0].rows.some((l) => l.id === approvedLinkA1Id));
    const managerA2Links = await queryAs(
      linkTestIds.managerA2,
      `select public.list_active_customer_links('${linkTestIds.orgA}') as rows`
    );
    assert.ok(!managerA2Links.rows[0].rows.some((l) => l.id === approvedLinkA1Id));

    await expectFailure('un gérant A2 ne peut pas révoquer une liaison créée via A1', async () => {
      await queryAs(
        linkTestIds.managerA2,
        `select public.revoke_customer_link('${approvedLinkA1Id}')`
      );
    }, /introuvable ou inaccessible/i);

    await expectFailure('un client ne peut pas révoquer sa liaison via revoke_customer_link', async () => {
      await queryAs(
        linkTestIds.clientPending1,
        `select public.revoke_customer_link('${approvedLinkA1Id}')`
      );
    }, /introuvable ou inaccessible/i);

    const revoked = await queryAs(
      users.ownerA,
      `select public.revoke_customer_link('${approvedLinkA1Id}') as res`
    );
    assert.equal(revoked.rows[0].res.status, 'revoked');

    const ordersAfterRevoke = await queryAs(linkTestIds.clientPending1, 'select id from public.orders');
    assert.equal(ordersAfterRevoke.rows.length, 0);
  });

  await check('notification_outbox ne contient aucun doublon d’event_key pour les demandes de liaison', async () => {
    const dupes = await db.query(`
      select event_key, count(*)::int as c
      from public.notification_outbox
      where aggregate_type = 'customer_link_request'
      group by event_key
      having count(*) > 1
    `);
    assert.equal(dupes.rows.length, 0);
  });

  await check('le consommateur in_app distribue réellement les notifications sans doublon et garde push honnête', async () => {
    // Chaque événement customer_link_request possède une seule ligne delivery `in_app` à delivered.
    const inAppDeliveries = await db.query(`
      select o.event_key, o.status as outbox_status, d.channel, d.status as delivery_status, d.delivered_at
      from public.notification_outbox o
      join public.notification_deliveries d on d.outbox_id = o.id and d.channel = 'in_app'
      where o.aggregate_type = 'customer_link_request'
      order by o.event_key
    `);
    assert.equal(inAppDeliveries.rows.length, 2);
    for (const row of inAppDeliveries.rows) {
      assert.equal(row.outbox_status, 'completed');
      assert.equal(row.delivery_status, 'delivered');
      assert.ok(row.delivered_at);
    }

    // Rejouer le dispatcher ne crée aucun doublon.
    const firstOutbox = await db.query(`
      select id from public.notification_outbox
      where event_key = $1
    `, [`customer-link-approved:${reqA1Id}`]);
    await db.query('select private.dispatch_customer_link_in_app_notification($1)', [firstOutbox.rows[0].id]);
    const deliveryCount = await db.query(`
      select count(*)::int as c from public.notification_deliveries
      where outbox_id = $1 and channel = 'in_app'
    `, [firstOutbox.rows[0].id]);
    assert.equal(deliveryCount.rows[0].c, 1);

    // Si un canal push est demandé sans worker externe, l'outbox reste pending et push reste pending.
    await db.exec(`
      insert into public.push_subscriptions (user_id, endpoint, subscription_keys)
      values ('${linkTestIds.clientPending2}', 'https://push.example.test/sub-a2', '{"p256dh":"k","auth":"a"}'::jsonb);
    `);
    await queryAs(
      users.ownerA,
      `select public.reject_customer_link_request('${reqA2Id}', 'identity_not_confirmed', 'Merci de passer au comptoir.')`
    );
    const pushOutbox = await db.query(`
      select o.status as outbox_status, d.channel, d.status as delivery_status, d.error_code
      from public.notification_outbox o
      join public.notification_deliveries d on d.outbox_id = o.id
      where o.event_key = $1
      order by d.channel
    `, [`customer-link-rejected:${reqA2Id}`]);
    const inAppRow = pushOutbox.rows.find((r) => r.channel === 'in_app');
    const pushRow = pushOutbox.rows.find((r) => r.channel === 'push');
    assert.equal(inAppRow.outbox_status, 'pending');
    assert.equal(inAppRow.delivery_status, 'delivered');
    assert.equal(pushRow.delivery_status, 'pending');
    assert.equal(pushRow.error_code, 'external_worker_not_configured');
  });

  await check('list_my_customer_notifications et mark_*_read sont isolés et idempotents', async () => {
    const c1Notifs = await queryAs(
      linkTestIds.clientPending1,
      'select public.list_my_customer_notifications(20) as rows'
    );
    assert.equal(c1Notifs.rows[0].rows.length, 1);
    assert.equal(c1Notifs.rows[0].rows[0].event_type, 'customer_link_request.approved');
    assert.equal(c1Notifs.rows[0].rows[0].status, 'delivered');
    assert.equal(c1Notifs.rows[0].rows[0].external_push_pending, false);

    const c2Notifs = await queryAs(
      linkTestIds.clientPending2,
      'select public.list_my_customer_notifications(20) as rows'
    );
    assert.equal(c2Notifs.rows[0].rows.length, 1);
    assert.equal(c2Notifs.rows[0].rows[0].event_type, 'customer_link_request.rejected');
    assert.equal(c2Notifs.rows[0].rows[0].external_push_pending, true);

    const c1DeliveryId = c1Notifs.rows[0].rows[0].delivery_id;

    // Client 2 ne peut pas marquer la notification de Client 1 comme lue.
    await expectFailure('un client tiers ne peut pas marquer une autre notification comme lue', async () => {
      await queryAs(
        linkTestIds.clientPending2,
        `select public.mark_customer_notification_read('${c1DeliveryId}')`
      );
    }, /introuvable ou inaccessible/i);

    // Client 1 marque comme lue (idempotent).
    const firstRead = await queryAs(
      linkTestIds.clientPending1,
      `select public.mark_customer_notification_read('${c1DeliveryId}') as res`
    );
    assert.equal(firstRead.rows[0].res.status, 'read');
    const secondRead = await queryAs(
      linkTestIds.clientPending1,
      `select public.mark_customer_notification_read('${c1DeliveryId}') as res`
    );
    assert.equal(secondRead.rows[0].res.read_at, firstRead.rows[0].res.read_at);

    // Tout marquer comme lu pour client 2.
    const markAll = await queryAs(
      linkTestIds.clientPending2,
      'select public.mark_all_customer_notifications_read() as res'
    );
    assert.equal(markAll.rows[0].res.updated_count, 1);

    // Aucun accès direct aux tables outbox/deliveries ni aux RPC depuis anon.
    await expectFailure('authenticated ne peut pas lire notification_deliveries directement', async () => {
      await queryAs(linkTestIds.clientPending1, 'select id from public.notification_deliveries');
    }, /permission denied/i);

    await expectFailure('anon ne peut pas lire list_my_customer_notifications', async () => {
      await asRole('anon', null, () => db.query('select public.list_my_customer_notifications(10)'));
    }, /permission denied/i);

    // list_my_customer_link_requests retourne bien le statut réel `read` (plus bloqué à `pending`).
    const c1Reqs = await queryAs(
      linkTestIds.clientPending1,
      'select public.list_my_customer_link_requests() as rows'
    );
    const approvedReq = c1Reqs.rows[0].rows.find((r) => r.id === reqA1Id);
    assert.equal(approvedReq.notification_status, 'read');
  });

  // -- Miroir CRM depuis l'instantané d'agence (migration 20261030140000) --
  // Les fiches du POS vivent dans `workspace_snapshots.data->'customers'`
  // (identifiant local texte, téléphone affiché). Le déclencheur doit les
  // projeter dans `public.customers` avec le numéro normalisé côté serveur,
  // afin que la recherche de candidats et l'approbation fonctionnent sur
  // les fiches réellement saisies au comptoir.
  const clientMirrorId = '00000000-0000-4000-8000-000000000516';
  const currentSnapshotVersion = async () => {
    const snap = await db.query(
      'select version from public.workspace_snapshots where shop_id = $1',
      [linkTestIds.shopA1]
    );
    return snap.rows[0]?.version ?? 0;
  };
  const saveSnapshotCustomers = async (customers) => {
    const saved = await queryAs(
      users.ownerA,
      `select public.save_workspace_snapshot($1, $2::jsonb, $3) as save`,
      [
        linkTestIds.shopA1,
        JSON.stringify({ customers }),
        await currentSnapshotVersion(),
      ]
    );
    return saved.rows[0].save;
  };

  await check('le miroir projette la fiche POS dans customers avec le E.164 normalisé serveur', async () => {
    await db.query(`
      insert into auth.users (id, email, phone, raw_user_meta_data) values
        ('${clientMirrorId}', 'client-miroir@example.test', '+2250700000999', '{"full_name":"Client Miroir","phone_e164":"+2250700000999"}'::jsonb)
    `);

    await saveSnapshotCustomers([
      {
        id: 'cust-miroir-1',
        name: 'Client Miroir',
        phone: '07 00 00 09 98',
        address: 'Cocody',
        depositsCount: 2,
        balance: 1000,
        loyaltyDiscountPercent: 0,
        isVip: false,
      },
      {
        id: 'cust-miroir-2',
        name: 'Client International',
        phone: '+225 07 00 00 09 97',
        address: 'Plateau',
        depositsCount: 5,
        balance: 2500,
        loyaltyDiscountPercent: 10,
        isVip: true,
      },
    ]);

    const mirrored = await db.query(
      `select legacy_id, full_name, phone_e164, deposits_count, balance_xof, is_vip
         from public.customers
        where organization_id = $1 and legacy_id in ('cust-miroir-1', 'cust-miroir-2')
        order by legacy_id`,
      [linkTestIds.orgA]
    );
    assert.equal(mirrored.rows.length, 2);
    assert.equal(mirrored.rows[0].phone_e164, '+2250700000998');
    assert.equal(mirrored.rows[0].deposits_count, 2);
    assert.equal(mirrored.rows[1].phone_e164, '+2250700000997');
    assert.equal(mirrored.rows[1].is_vip, true);

    // Correction du numéro au comptoir : la même fiche locale met à jour la
    // même ligne normalisée (clé legacy stable), sans doublon.
    await saveSnapshotCustomers([
      {
        id: 'cust-miroir-1',
        name: 'Client Miroir',
        phone: '07 00 00 09 99',
        address: 'Cocody',
        depositsCount: 3,
        balance: 1500,
        loyaltyDiscountPercent: 5,
        isVip: true,
      },
    ]);
    const updated = await db.query(
      `select count(*)::int as c, max(phone_e164) as phone_e164, max(deposits_count)::int as deposits_count
         from public.customers
        where organization_id = $1 and legacy_id = 'cust-miroir-1'`,
      [linkTestIds.orgA]
    );
    assert.equal(updated.rows[0].c, 1);
    assert.equal(updated.rows[0].phone_e164, '+2250700000999');
    assert.equal(updated.rows[0].deposits_count, 3);
  });

  await check('parcours complet : demande sur fiche issue du miroir CRM, candidat exact puis approbation du gérant A1', async () => {
    const submitted = await queryAs(
      clientMirrorId,
      `select public.submit_customer_link_request('alpha-cocody-fictif') as res`
    );
    const mirrorRequestId = submitted.rows[0].res.id;
    assert.equal(submitted.rows[0].res.status, 'pending');

    const candidates = await queryAs(
      linkTestIds.managerA1,
      `select public.list_customer_link_candidates('${mirrorRequestId}', 'Client Miroir') as rows`
    );
    const candidate = candidates.rows[0].rows.find((c) => c.full_name === 'Client Miroir');
    assert.ok(candidate, 'la fiche POS issue du miroir doit apparaître parmi les candidats');
    assert.equal(candidate.exact_phone_match, true);

    const approved = await queryAs(
      linkTestIds.managerA1,
      `select public.approve_customer_link_request('${mirrorRequestId}', '${candidate.id}', 'in_person', true) as res`
    );
    assert.equal(approved.rows[0].res.status, 'approved');
    assert.equal(approved.rows[0].res.verified_phone_e164, '+2250700000999');

    // Le gérant A2 ne peut pas révoquer cette liaison A1 ; le gérant A1 le peut.
    await expectFailure('un gérant A2 ne peut pas révoquer la liaison créée via le miroir de A1', async () => {
      await queryAs(
        linkTestIds.managerA2,
        `select public.revoke_customer_link('${approved.rows[0].res.link_id}')`
      );
    }, /introuvable ou inaccessible/i);
    const revokedByManager = await queryAs(
      linkTestIds.managerA1,
      `select public.revoke_customer_link('${approved.rows[0].res.link_id}') as res`
    );
    assert.equal(revokedByManager.rows[0].res.status, 'revoked');
  });


  // ---------------------------------------------------------------------------
  // Pont comptoir / espace client (migration 20261030170000)
  // ---------------------------------------------------------------------------
  const bridge = {
    orgA: '10000000-0000-4000-8000-000000000001',
    shopA1: '20000000-0000-4000-8000-000000000001',
    customerA: '40000000-0000-4000-8000-000000000001',
    customerOther: '40000000-0000-4000-8000-000000000003',
    client: users.sharedCustomer,
    otherClient: users.otherCustomer,
    cashier: users.cashierA1,
  };
  let bridgePickupId;
  let bridgeGpsPickupId;
  let bridgeGpsRecordedAt;
  let bridgeOrderId;
  let bridgeOrderRefundedId;

  await check('sync_service_catalog pousse les prix des Paramètres et refuse un caissier', async () => {
    await expectFailure('un caissier ne peut pas synchroniser le catalogue', async () => {
      await queryAs(
        bridge.cashier,
        `select public.sync_service_catalog('${bridge.shopA1}', $1::jsonb)`,
        [JSON.stringify([{ legacy_key: 'pressing:lavage:c1', name: 'Chemise', service_category: 'pressing', pricing_type: 'unit', unit_price_xof: 1500, audience_category: 'all' }])]
      );
    }, /non modifiable|introuvable/i);

    const synced = await queryAs(
      users.ownerA,
      `select public.sync_service_catalog('${bridge.shopA1}', $1::jsonb) as res`,
      [JSON.stringify([
        { legacy_key: 'pressing:lavage:c1', name: 'Chemise', service_category: 'pressing', pricing_type: 'unit', unit_price_xof: 1500, audience_category: 'men', sort_order: 1 },
        { legacy_key: 'pressing:lavage:kilo', name: 'Lavage au kilo', service_category: 'pressing', pricing_type: 'kilo', unit_price_xof: 1200, audience_category: 'all', sort_order: 2 },
      ])]
    );
    assert.equal(synced.rows[0].res.synced_count, 2);

    // Relecture cliente : aucun prix n'est inventé, c'est celui synchronisé.
    const listed = await queryAs(
      bridge.client,
      `select public.list_my_service_catalog('${bridge.shopA1}') as rows`
    );
    const chemise = listed.rows[0].rows.find((row) => row.legacy_key === 'pressing:lavage:c1');
    assert.ok(chemise, 'la ligne synchronisée doit être listée pour la cliente liée');
    assert.equal(Number(chemise.unit_price_xof), 1500);
    assert.equal(chemise.audience_category, 'men');
  });

  await check('create_customer_order crée une commande portail au prix serveur, avec notification', async () => {
    const before = await db.query(
      `select count(*)::int as c from public.notification_outbox where aggregate_type = 'order'`
    );
    const created = await queryAs(
      bridge.client,
      `
        select
          id, origin, status, promised_at,
          total_xof::int as total_xof,
          deposit_paid_xof::int as deposit_paid_xof
        from public.create_customer_order(
          '${bridge.shopA1}'::uuid,
          '${bridge.customerA}'::uuid,
          '[{\"legacy_key\":\"pressing:lavage:c1\",\"quantity\":2,\"isExpress\":false}]'::jsonb,
          now() + interval '3 days',
          'bridge-portal-order-1',
          'pressing', 'standard', null, 'customer_portal', 'counter_pickup'
        )
      `
    );
    const order = created.rows[0];
    assert.equal(order.origin, 'customer_portal');
    assert.equal(order.total_xof, 2850); // 3000 - 5 % fidélité de la fiche fixture
    assert.equal(order.deposit_paid_xof, 0);
    assert.equal(order.status, 'received');
    bridgeOrderId = order.id;

    // Idempotent : même clé, même contenu ⇒ même commande.
    const replay = await queryAs(
      bridge.client,
      `
        select id, promised_at
        from public.create_customer_order(
          '${bridge.shopA1}'::uuid,
          '${bridge.customerA}'::uuid,
          '[{\"legacy_key\":\"pressing:lavage:c1\",\"quantity\":2,\"isExpress\":false}]'::jsonb,
          $1::timestamptz,
          'bridge-portal-order-1',
          'pressing', 'standard', null, 'customer_portal', 'counter_pickup'
        )
      `,
      [order.promised_at]
    );
    assert.equal(replay.rows[0].id, order.id);

    const after = await db.query(
      `select count(*)::int as c from public.notification_outbox where aggregate_type = 'order'`
    );
    assert.equal(after.rows[0].c, before.rows[0].c + 1);

    // Une fiche non liée ne peut pas commander pour la cliente.
    await expectFailure('create_customer_order refuse une fiche non liée au compte', async () => {
      await queryAs(
        bridge.otherClient,
        `select public.create_customer_order(
           '${bridge.shopA1}', '${bridge.customerA}',
           $1::jsonb, now() + interval '3 days', 'bridge-portal-order-2',
           'pressing', 'standard', null, 'customer_portal', 'counter_pickup'
         )`,
        [JSON.stringify([{ legacy_key: 'pressing:lavage:c1', quantity: 1 }])]
      );
    }, /non rattachée|introuvable|activation|portail/i);
  });

  await check('create_order comptoir utilise le catalogue synchronisé et reste refusé sans rôle', async () => {
    const created = await queryAs(
      bridge.cashier,
      `
        select id, total_xof::int as total_xof
        from public.create_order(
          '${bridge.shopA1}'::uuid,
          '${bridge.customerOther}'::uuid,
          '[{\"legacy_key\":\"pressing:lavage:c1\",\"quantity\":1}]'::jsonb,
          now() + interval '2 days',
          'bridge-pos-order-1',
          'pressing', 'standard', 0, null, null, null, 'counter'
        )
      `
    );
    assert.equal(created.rows[0].total_xof, 1500);
    bridgeOrderRefundedId = created.rows[0].id;

    await expectFailure('create_customer_order refuse un montant de remise libre', async () => {
      await queryAs(
        bridge.client,
        `select public.create_customer_order(
           '${bridge.shopA1}', '${bridge.customerA}',
           $1::jsonb, now() + interval '3 days', 'bridge-portal-order-3',
           'pressing', 'standard', null, 'counter', 'counter_pickup'
         )`,
        [JSON.stringify([{ legacy_key: 'pressing:lavage:c1', quantity: 1 }])]
      );
    }, /origine espace client/i);
  });

  // bridgeOrderId est déjà posé par la création portail ci-dessus.

  await check('demandes de ramassage en ligne : création, idempotence, revue comptoir', async () => {
    const created = await queryAs(
      bridge.client,
      `
        select id, status, source
        from public.create_my_pickup_request(
          '${bridge.shopA1}'::uuid, '${bridge.customerA}'::uuid,
          '12 rue Fictive, Cocody', null, current_date + 1, '08:00-10:00', 2,
          'Appeler à l’arrivée', 'bridge-pickup-1'
        )
      `
    );
    assert.equal(created.rows[0].status, 'pending');
    assert.equal(created.rows[0].source, 'customer_portal');
    bridgePickupId = created.rows[0].id;

    const replay = await queryAs(
      bridge.client,
      `
        select id
        from public.create_my_pickup_request(
          '${bridge.shopA1}'::uuid, '${bridge.customerA}'::uuid,
          '12 rue Fictive, Cocody', null, current_date + 1, '08:00-10:00', 2,
          'Appeler à l’arrivée', 'bridge-pickup-1'
        )
      `
    );
    assert.equal(replay.rows[0].id, bridgePickupId);

    const clientCancel = await queryAs(
      bridge.client,
      `
        select id
        from public.create_my_pickup_request(
          '${bridge.shopA1}'::uuid, '${bridge.customerA}'::uuid,
          '99 avenue Annulée, Cocody', null, current_date + 2, '10:00-12:00', 1,
          null, 'bridge-pickup-cancel'
        )
      `
    );
    const cancelled = await queryAs(
      bridge.client,
      `
        select status
        from public.cancel_my_pickup_request('${clientCancel.rows[0].id}'::uuid)
      `
    );
    assert.equal(cancelled.rows[0].status, 'cancelled');

    const reviewed = await queryAs(
      bridge.cashier,
      `
        select status, staff_notes
        from public.review_pickup_request('${bridgePickupId}'::uuid, 'confirmed', 'Nous passerons à 8 h.')
      `
    );
    assert.equal(reviewed.rows[0].status, 'confirmed');
    assert.match(reviewed.rows[0].staff_notes ?? '', /8 h/);

    const notifications = await db.query(
      `select count(*)::int as c from public.notification_outbox
        where aggregate_type = 'pickup_request'`
    );
    assert.ok(notifications.rows[0].c >= 2, 'création et confirmation doivent notifier la cliente');
  });

  await check('mark_order_delivered exige une commande prête et soldée', async () => {
    await expectFailure('une commande non soldée ne peut pas être remise', async () => {
      await queryAs(bridge.cashier, `select public.mark_order_delivered('${bridgeOrderId}')`);
    }, /soldée|prête/i);

    // Solde intégral via le journal, puis prêt, puis remise.
    await queryAs(
      bridge.cashier,
      `select public.record_order_payment(
         '${bridgeOrderId}', 2850, 'cash', 'cash', 'bridge-settle-1', null, '{}'::jsonb
       )`
    );
    await queryAs(
      bridge.cashier,
      `select public.transition_order_status('${bridgeOrderId}', 'washing', 'received', null, 'customer')`
    );
    await queryAs(
      bridge.cashier,
      `select public.transition_order_status('${bridgeOrderId}', 'ironing', 'washing', null, 'customer')`
    );
    await queryAs(
      bridge.cashier,
      `select public.transition_order_status('${bridgeOrderId}', 'ready', 'ironing', null, 'customer')`
    );
    const delivered = await queryAs(
      bridge.cashier,
      `
        select status, delivered_at
        from public.mark_order_delivered('${bridgeOrderId}'::uuid)
      `
    );
    assert.equal(delivered.rows[0].status, 'delivered');
    assert.ok(delivered.rows[0].delivered_at);
  });


  // ---------------------------------------------------------------------------
  // Liens de rattachement uniques émis par le pressing
  // ---------------------------------------------------------------------------

  const invTestIds = {
    clientFresh: '00000000-0000-4000-8000-000000000601',
    clientLimit: '00000000-0000-4000-8000-000000000602',
    ownerC: '00000000-0000-4000-8000-000000000603',
    custInvA: '60000000-0000-4000-8000-000000000601',
    custInvA2: '60000000-0000-4000-8000-000000000602',
    custInvLimitA: '60000000-0000-4000-8000-000000000604',
    custInvLimitB: '60000000-0000-4000-8000-000000000605',
    custInvLimitB2: '60000000-0000-4000-8000-000000000606',
    custInvLimitC: '60000000-0000-4000-8000-000000000607',
    orgC: '10000000-0000-4000-8000-000000006001',
    shopC1: '20000000-0000-4000-8000-000000006001',
  };
  const invHash = (ch) => ch.repeat(64);

  await db.exec(`
    insert into auth.users (id, email, phone, raw_user_meta_data) values
      ('${invTestIds.clientFresh}', 'lien-unique@example.test', '+2250700000601', '{"full_name":"Cliente Lien Unique"}'::jsonb),
      ('${invTestIds.clientLimit}', 'cliente-limite@example.test', '+2250700000612', '{"full_name":"Cliente Limite"}'::jsonb),
      ('${invTestIds.ownerC}', 'proprietaire-c@example.test', '+2250700000603', '{"full_name":"Propriétaire C"}'::jsonb);

    insert into public.profiles (user_id, display_name) values
      ('${invTestIds.clientFresh}', 'Cliente Lien Unique'),
      ('${invTestIds.clientLimit}', 'Cliente Limite'),
      ('${invTestIds.ownerC}', 'Propriétaire C')
    on conflict (user_id) do nothing;

    insert into public.organizations (id, name, slug) values
      ('${invTestIds.orgC}', 'Pressing Gamma Fictif', 'gamma-fictif');

    insert into public.shops (id, organization_id, name, slug, country_code, opening_hours, time_zone) values
      ('${invTestIds.shopC1}', '${invTestIds.orgC}', 'Gamma Plateau', 'gamma-plateau-fictif', 'CI', '{}'::jsonb, 'Africa/Abidjan');

    insert into public.memberships (organization_id, shop_id, user_id, role) values
      ('${invTestIds.orgC}', null, '${invTestIds.ownerC}', 'organization_owner');

    insert into public.customers (id, organization_id, full_name, phone_display, phone_e164, address) values
      ('${invTestIds.custInvA}', '${linkTestIds.orgA}', 'Cliente Lien Unique', '07 00 00 06 01', '+2250700000601', 'Cocody'),
      ('${invTestIds.custInvA2}', '${linkTestIds.orgA}', 'Autre Fiche A', '07 00 00 06 02', '+2250700000602', 'Cocody'),
      ('${invTestIds.custInvLimitA}', '${linkTestIds.orgA}', 'Limite A', '07 00 00 06 04', '+2250700000604', 'Cocody'),
      ('${invTestIds.custInvLimitB}', '${linkTestIds.orgB}', 'Limite B', '07 00 00 06 05', '+2250700000605', 'Marcory'),
      ('${invTestIds.custInvLimitB2}', '${linkTestIds.orgB}', 'Limite B2', '07 00 00 06 06', '+2250700000606', 'Marcory'),
      ('${invTestIds.custInvLimitC}', '${invTestIds.orgC}', 'Limite C', '07 00 00 06 07', '+2250700000607', 'Plateau');
  `);

  await expectFailure('un anonyme ne peut pas émettre de lien unique', async () => {
    await asRole('anon', null, () =>
      db.query(`select public.create_customer_link_invitation('${linkTestIds.shopA1}', '${invTestIds.custInvA}', '${invHash('a')}')`)
    );
  }, /permission denied|Session/i);

  await expectFailure('un caissier ne peut pas émettre de lien unique', async () => {
    await queryAs(users.cashierA1, `select public.create_customer_link_invitation('${linkTestIds.shopA1}', '${invTestIds.custInvA}', '${invHash('a')}')`);
  }, /non émissible/i);

  await expectFailure('l’émission refuse une fiche sans numéro E.164', async () => {
    await queryAs(linkTestIds.managerA1, `select public.create_customer_link_invitation('${linkTestIds.shopA1}', '${linkTestIds.custNoPhoneA}', '${invHash('b')}')`);
  }, /numéro de téléphone normalisé/i);

  await expectFailure('un compte authentifié ne peut pas insérer directement un lien unique', async () => {
    await queryAs(linkTestIds.managerA1, `
      insert into public.customer_link_invitations (organization_id, shop_id, customer_id, token_hash, created_by, expires_at)
      values ('${linkTestIds.orgA}', '${linkTestIds.shopA1}', '${invTestIds.custInvA}', '${invHash('d')}', '${linkTestIds.managerA1}', now() + interval '1 hour')
    `);
  }, /permission denied/i);

  let invAcceptedId;
  await check('l’émission stocke l’empreinte seule et supplante les liens en attente', async () => {
    const first = await queryAs(linkTestIds.managerA1, `select public.create_customer_link_invitation('${linkTestIds.shopA1}', '${invTestIds.custInvA}', '${invHash('d')}') as res`);
    assert.ok(first.rows[0].res.id);
    assert.ok(first.rows[0].res.expires_at);
    const second = await queryAs(linkTestIds.managerA1, `select public.create_customer_link_invitation('${linkTestIds.shopA1}', '${invTestIds.custInvA}', '${invHash('e')}') as res`);
    invAcceptedId = second.rows[0].res.id;
    const rows = await queryAs(linkTestIds.managerA1, `
      select token_hash, invited_phone_e164, revoked_at, accepted_at
      from public.customer_link_invitations
      where customer_id = '${invTestIds.custInvA}'
      order by created_at
    `);
    assert.equal(rows.rows.length, 2);
    assert.equal(rows.rows[0].token_hash, invHash('d'));
    assert.ok(rows.rows[0].revoked_at, 'le premier lien doit être supplanté (révoqué)');
    assert.equal(rows.rows[1].token_hash, invHash('e'));
    assert.equal(rows.rows[1].invited_phone_e164, '+2250700000601');
    assert.equal(rows.rows[1].accepted_at, null);
  });

  await expectFailure('l’activation exige une session authentifiée', async () => {
    await asRole('anon', null, () =>
      db.query(`select public.accept_customer_link_invitation('${invHash('e')}')`)
    );
  }, /permission denied|Session/i);

  await expectFailure('l’émetteur ne peut pas activer son propre lien', async () => {
    await queryAs(linkTestIds.managerA1, `select public.accept_customer_link_invitation('${invHash('e')}')`);
  }, /propre compte/i);

  await check('l’activation relie le compte à la fiche préparée et notifie le client', async () => {
    const res = await queryAs(invTestIds.clientFresh, `select public.accept_customer_link_invitation('${invHash('e')}') as res`);
    assert.equal(res.rows[0].res.already_linked, false);
    assert.equal(res.rows[0].res.organization_name, 'Pressing Alpha Fictif');
    const links = await queryAs(invTestIds.clientFresh, `
      select verified_phone_e164, status from public.customer_account_links
      where customer_id = '${invTestIds.custInvA}'
    `);
    assert.equal(links.rows.length, 1);
    assert.equal(links.rows[0].verified_phone_e164, '+2250700000601');
    assert.equal(links.rows[0].status, 'active');
    const notif = await db.query(
      `select payload ->> 'event_type' as event_type
       from public.notification_outbox
       where event_key = $1`,
      [`customer-link-invitation-accepted:${invAcceptedId}`]
    );
    assert.equal(notif.rows.length, 1);
    assert.equal(notif.rows[0].event_type, 'customer_link_request.invitation_accepted');
  });

  await expectFailure('l’émission refuse une fiche déjà rattachée par un lien actif', async () => {
    await queryAs(linkTestIds.managerA1, `select public.create_customer_link_invitation('${linkTestIds.shopA1}', '${invTestIds.custInvA}', '${invHash('c')}')`);
  }, /déjà rattachée/i);

  await check('la réutilisation par le même client est idempotente', async () => {
    const res = await queryAs(invTestIds.clientFresh, `select public.accept_customer_link_invitation('${invHash('e')}') as res`);
    assert.equal(res.rows[0].res.already_linked, true);
  });

  await expectFailure('un autre compte ne peut pas réutiliser un lien consommé', async () => {
    await queryAs(invTestIds.clientLimit, `select public.accept_customer_link_invitation('${invHash('e')}')`);
  }, /déjà été utilisé/i);

  await check('la révocation par l’émetteur invalide le lien', async () => {
    const created = await queryAs(linkTestIds.managerA1, `select public.create_customer_link_invitation('${linkTestIds.shopA1}', '${invTestIds.custInvA2}', '${invHash('1')}') as res`);
    const res = await queryAs(linkTestIds.managerA1, `select public.revoke_customer_link_invitation('${created.rows[0].res.id}') as res`);
    assert.equal(res.rows[0].res.revoked, true);
  });

  await expectFailure('un lien révoqué ne peut plus être activé', async () => {
    await queryAs(invTestIds.clientLimit, `select public.accept_customer_link_invitation('${invHash('1')}')`);
  }, /révoqué/i);

  await expectFailure('la révocation est refusée hors de l’agence émettrice', async () => {
    const created = await queryAs(linkTestIds.managerA1, `select public.create_customer_link_invitation('${linkTestIds.shopA1}', '${invTestIds.custInvA2}', '${invHash('2')}') as res`);
    await queryAs(users.ownerB, `select public.revoke_customer_link_invitation('${created.rows[0].res.id}')`);
  }, /introuvable ou inaccessible/i);

  await db.exec(`
    insert into public.customer_link_invitations (organization_id, shop_id, customer_id, invited_phone_e164, token_hash, created_by, expires_at, created_at)
    values ('${linkTestIds.orgA}', '${linkTestIds.shopA1}', '${linkTestIds.custReorderedA}', '+2250787654321', '${invHash('3')}', '${users.ownerA}', now() - interval '1 day', now() - interval '2 days')
  `);

  await expectFailure('un lien expiré ne peut plus être activé', async () => {
    await queryAs(invTestIds.clientLimit, `select public.accept_customer_link_invitation('${invHash('3')}')`);
  }, /expiré/i);

  await db.exec(`
    insert into public.customer_account_links (organization_id, customer_id, user_id, verified_phone_e164, status)
    values
      ('${linkTestIds.orgA}', '${invTestIds.custInvLimitA}', '${invTestIds.clientLimit}', '+2250700000604', 'active'),
      ('${linkTestIds.orgB}', '${invTestIds.custInvLimitB}', '${invTestIds.clientLimit}', '+2250700000605', 'active')
  `);

  await expectFailure('le déclencheur refuse une troisième organisation même en insertion directe', async () => {
    await db.exec(`
      insert into public.customer_account_links (organization_id, customer_id, user_id, verified_phone_e164, status)
      values ('${invTestIds.orgC}', '${invTestIds.custInvLimitC}', '${invTestIds.clientLimit}', '+2250700000607', 'active')
    `);
  }, /Limite de 2 pressings/i);

  await check('le propriétaire B émet un lien pour une seconde fiche de son pressing', async () => {
    const created = await queryAs(users.ownerB, `select public.create_customer_link_invitation('${linkTestIds.shopB1}', '${invTestIds.custInvLimitB2}', '${invHash('4')}') as res`);
    assert.ok(created.rows[0].res.id);
  });

  await expectFailure('l’activation refuse une seconde fiche du même pressing', async () => {
    await queryAs(invTestIds.clientLimit, `select public.accept_customer_link_invitation('${invHash('4')}')`);
  }, /déjà rattaché à une autre fiche/i);

  await check('après révocation de l’ancienne liaison B, le lien B2 s’active', async () => {
    await db.exec(`
      update public.customer_account_links
      set status = 'revoked', revoked_at = now()
      where customer_id = '${invTestIds.custInvLimitB}'
    `);
    const res = await queryAs(invTestIds.clientLimit, `select public.accept_customer_link_invitation('${invHash('4')}') as res`);
    assert.equal(res.rows[0].res.already_linked, false);
  });

  await check('le propriétaire C émet un lien pour son pressing', async () => {
    const created = await queryAs(invTestIds.ownerC, `select public.create_customer_link_invitation('${invTestIds.shopC1}', '${invTestIds.custInvLimitC}', '${invHash('5')}') as res`);
    assert.ok(created.rows[0].res.id);
  });

  await expectFailure('à 2 pressings reliés, un troisième lien est refusé avec le motif de limite', async () => {
    await queryAs(invTestIds.clientLimit, `select public.accept_customer_link_invitation('${invHash('5')}')`);
  }, /Limite de 2 pressings/i);

  await check('la liste des liens est visible par le gérant de l’agence', async () => {
    const res = await queryAs(linkTestIds.managerA1, `select public.list_customer_link_invitations('${invTestIds.custInvA}') as res`);
    const rows = res.rows[0].res;
    assert.ok(Array.isArray(rows));
    assert.ok(rows.some((r) => r.status === 'accepted'));
    assert.ok(rows.some((r) => r.status === 'revoked'));
  });

  await expectFailure('la liste est refusée à un propriétaire d’une autre organisation', async () => {
    await queryAs(users.ownerB, `select public.list_customer_link_invitations('${invTestIds.custInvA}')`);
  }, /introuvable ou inaccessible/i);

  // ---------------------------------------------------------------------------
  // Position GPS structurée des demandes de ramassage (migration 20261030190000)
  // ---------------------------------------------------------------------------

  const gpsCall = (key, latClause) => `
        select id, status, location_latitude, location_longitude,
               location_accuracy_m, location_source, location_recorded_at
        from public.create_my_pickup_request(
          '${bridge.shopA1}'::uuid, '${bridge.customerA}'::uuid,
          '7 rue du GPS, Cocody', null, current_date + 1, '08:00-10:00', 1,
          null, '${key}',
          ${latClause}
        )
      `;

  await check('création d’une demande avec GPS structuré : coordonnées stockées séparément', async () => {
    const created = await queryAs(
      bridge.client,
      gpsCall('gps-pickup-1', `5.359987, -4.008312, 12, 'device', now()`)
    );
    assert.equal(created.rows[0].status, 'pending');
    assert.equal(Number(created.rows[0].location_latitude), 5.359987);
    assert.equal(Number(created.rows[0].location_longitude), -4.008312);
    assert.equal(Number(created.rows[0].location_accuracy_m), 12);
    assert.equal(created.rows[0].location_source, 'device');
    assert.ok(created.rows[0].location_recorded_at, 'l’horodatage du relevé est conservé');
    bridgeGpsPickupId = created.rows[0].id;
    bridgeGpsRecordedAt = created.rows[0].location_recorded_at;

    // Le pressing de l’agence relit les coordonnées (transmission au comptoir).
    const staffRead = await queryAs(
      bridge.cashier,
      `select location_latitude, location_longitude
       from public.pickup_requests where id = '${bridgeGpsPickupId}'`
    );
    assert.equal(staffRead.rows.length, 1);
    assert.equal(Number(staffRead.rows[0].location_latitude), 5.359987);

    // Un propriétaire d’une autre organisation ne voit rien (cloisonnement).
    const foreignRead = await queryAs(
      users.ownerB,
      `select id from public.pickup_requests where id = '${bridgeGpsPickupId}'`
    );
    assert.equal(foreignRead.rows.length, 0);
  });

  await check('reprise idempotente : mêmes coordonnées rejouées à l’identique', async () => {
    // Même clé + mêmes coordonnées (horodatage retourné par la création) :
    // la demande existante est rendue, aucun doublon.
    const replay = await queryAs(
      bridge.client,
      gpsCall('gps-pickup-1', `5.359987, -4.008312, 12, 'device', '${new Date(bridgeGpsRecordedAt).toISOString()}'::timestamptz`)
    );
    assert.equal(replay.rows[0].id, bridgeGpsPickupId);
  });

  await expectFailure('même clé d’idempotence mais coordonnées différentes', async () => {
    await queryAs(
      bridge.client,
      gpsCall('gps-pickup-1', `5.37, -4.008312, 12, 'device', '${new Date(bridgeGpsRecordedAt).toISOString()}'::timestamptz`)
    );
  }, /clé d’idempotence/i);

  await expectFailure('latitude hors bornes rejetée par la RPC', async () => {
    await queryAs(
      bridge.client,
      gpsCall('gps-pickup-badlat', `91, -4.0083, 12, 'device', now()`)
    );
  }, /hors limites|inexploitables/i);

  await expectFailure('couple GPS incomplet (latitude seule) rejeté', async () => {
    await queryAs(
      bridge.client,
      gpsCall('gps-pickup-half', `5.359987, null, 12, 'device', now()`)
    );
  }, /incomplètes/i);

  await expectFailure('couple 0,0 rejeté', async () => {
    await queryAs(
      bridge.client,
      gpsCall('gps-pickup-zero', `0, 0, 12, 'device', now()`)
    );
  }, /hors limites|inexploitables/i);

  await expectFailure('source GPS invalide rejetée', async () => {
    await queryAs(
      bridge.client,
      gpsCall('gps-pickup-source', `5.359987, -4.008312, 12, 'gps', now()`)
    );
  }, /Source de la position/i);

  await expectFailure('horodatage futur rejeté', async () => {
    await queryAs(
      bridge.client,
      gpsCall('gps-pickup-future', `5.359987, -4.008312, 12, 'device', now() + interval '2 days'`)
    );
  }, /Horodatage/i);

  await expectFailure('précision négative rejetée', async () => {
    await queryAs(
      bridge.client,
      gpsCall('gps-pickup-negacc', `5.359987, -4.008312, -5, 'device', now()`)
    );
  }, /Précision GPS invalide/i);

  await check('ancienne signature à 9 paramètres : délégation sans GPS, demande manuelle inchangée', async () => {
    const created = await queryAs(
      bridge.client,
      `
        select id, location_latitude, location_source
        from public.create_my_pickup_request(
          '${bridge.shopA1}'::uuid, '${bridge.customerA}'::uuid,
          '9 rue Sans GPS, Cocody', null, current_date + 1, '10:00-12:00', 1,
          null, 'gps-legacy-1'
        )
      `
    );
    assert.equal(created.rows[0].location_latitude, null);
    assert.equal(created.rows[0].location_source, null);
  });

  await check('les contraintes de table rejettent un couple 0,0 inséré directement', async () => {
    await expectFailure('insertion directe avec 0,0', async () => {
      await db.query(
        `insert into public.pickup_requests (
           organization_id, shop_id, customer_id, contact_name,
           contact_phone_display, address, requested_date, requested_time_slot,
           location_latitude, location_longitude, location_source, location_recorded_at
         ) values ($1, $2, $3, 'Test Direct', '07 00 00 00 00', 'Cocody',
           current_date + 1, '08:00-10:00', 0, 0, 'device', now())`,
        [bridge.orgA, bridge.shopA1, bridge.customerA]
      );
    }, /pickup_requests_location_bounds_chk|check constraint/i);
  });


  // ---------------------------------------------------------------------------
  // Ramassage avec vêtements déclarés (migration 20261030200000)
  // ---------------------------------------------------------------------------

  const isoPlusDays = (days) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return date.toISOString().slice(0, 10);
  };

  const pickupWithOrderCall = (key, lines, overrides = {}) => ({
    sql: `
        select id, status, declared_order_id,
               declared_total_xof::int as declared_total_xof,
               declared_ticket_label, declared_lines_count,
               location_latitude, location_longitude
        from public.create_my_pickup_with_order(
          $1::uuid, $2::uuid, $3::jsonb, $4::timestamptz, $5::date, $6,
          $7, $8, $9::date, $10, $11, $12, $13, $14, $15, $16, $17,
          $18::timestamptz
        )`,
    params: [
      bridge.shopA1,
      bridge.customerA,
      JSON.stringify(lines),
      overrides.promisedAt ?? `${isoPlusDays(3)}T12:00:00Z`,
      overrides.deliveryDate ?? isoPlusDays(3),
      overrides.deliverySlot ?? '14:00-16:00',
      overrides.address ?? '15 rue des Vêtements, Cocody',
      null,
      overrides.requestedDate ?? isoPlusDays(1),
      '08:00-10:00',
      1,
      "Appeler à l'arrivée",
      key,
      overrides.withoutGps ? null : 5.359987,
      overrides.withoutGps ? null : -4.008312,
      overrides.withoutGps ? null : 12,
      overrides.withoutGps ? null : 'device',
      overrides.withoutGps ? null : (overrides.recordedAt ?? new Date().toISOString()),
    ],
  });
  const workflowLines = [
    { legacy_key: 'pressing:lavage:c1', quantity: 2 },
    { legacy_key: 'pressing:lavage:kilo', quantity: 1.5 },
  ];
  let bridgeWorkflowPickupId;
  let bridgeWorkflowOrderId;
  let bridgeWorkflowRecordedAt;

  await check('ramassage avec vêtements : commande chiffrée serveur et demande liée, en une transaction', async () => {
    const ordersBefore = await db.query(
      `select count(*)::int as c from public.orders where shop_id = '${bridge.shopA1}'`
    );
    const call = pickupWithOrderCall('workflow-pickup-1', workflowLines);
    const created = await queryAs(bridge.client, call.sql, call.params);
    const row = created.rows[0];
    assert.equal(row.status, 'pending');
    assert.ok(row.declared_order_id, 'la commande déclarée est liée');
    // 2 × 1500 + 1,5 kg × 1200 = 4800 ; −5 % fidélité (240) ; + ramassage
    // (1500, réglage poussé par un contrôle antérieur de cette suite) +
    // livraison (1000) = 7060.
    assert.equal(row.declared_total_xof, 7060);
    assert.equal(row.declared_lines_count, 2);
    assert.ok(row.declared_ticket_label, 'le ticket déclaré est figé sur la demande');
    assert.equal(Number(row.location_latitude), 5.359987);
    bridgeWorkflowPickupId = row.id;
    bridgeWorkflowOrderId = row.declared_order_id;

    const order = await db.query(
      `select origin, status, total_xof::int as total_xof,
              subtotal_xof::int as subtotal_xof, discount_xof::int as discount_xof,
              collection_fee_xof::int as collection_fee_xof,
              delivery_fee_xof::int as delivery_fee_xof,
              lines, ticket_label, collection_date::text as collection_date,
              delivery_date::text as delivery_date
       from public.orders where id = $1`,
      [row.declared_order_id]
    );
    const orderRow = order.rows[0];
    assert.equal(orderRow.origin, 'customer_portal');
    assert.equal(orderRow.status, 'received');
    assert.equal(orderRow.total_xof, 7060);
    assert.equal(orderRow.subtotal_xof, 4800);
    assert.equal(orderRow.discount_xof, 240);
    assert.equal(orderRow.collection_fee_xof, 1500);
    assert.equal(orderRow.delivery_fee_xof, 1000);
    assert.equal(orderRow.ticket_label, row.declared_ticket_label);
    assert.equal(orderRow.collection_date, isoPlusDays(1));
    assert.equal(orderRow.delivery_date, isoPlusDays(3));
    const canonical = orderRow.lines;
    assert.equal(canonical.length, 2);
    assert.equal(Number(canonical[0].subtotal), 3000);
    assert.equal(Number(canonical[1].subtotal), 1800);
    assert.equal(Number(canonical[1].quantity), 1.5);

    const ordersAfter = await db.query(
      `select count(*)::int as c from public.orders where shop_id = '${bridge.shopA1}'`
    );
    assert.equal(ordersAfter.rows[0].c, ordersBefore.rows[0].c + 1);

    const pickupRow = await db.query(
      `select location_recorded_at from public.pickup_requests where id = $1`,
      [row.id]
    );
    bridgeWorkflowRecordedAt = pickupRow.rows[0].location_recorded_at;
  });

  await check('ramassage avec vêtements : reprise idempotente sans doublon de commande ni de demande', async () => {
    const ordersBefore = await db.query(
      `select count(*)::int as c from public.orders where shop_id = '${bridge.shopA1}'`
    );
    const call = pickupWithOrderCall('workflow-pickup-1', workflowLines, {
      // Même horodatage GPS que la création : la reprise est à l'identique.
      recordedAt: new Date(bridgeWorkflowRecordedAt).toISOString(),
    });
    const replay = await queryAs(bridge.client, call.sql, call.params);
    assert.equal(replay.rows[0].id, bridgeWorkflowPickupId);
    assert.equal(replay.rows[0].declared_order_id, bridgeWorkflowOrderId);
    const ordersAfter = await db.query(
      `select count(*)::int as c from public.orders where shop_id = '${bridge.shopA1}'`
    );
    assert.equal(ordersAfter.rows[0].c, ordersBefore.rows[0].c);
  });

  await expectFailure('ramassage avec vêtements : même clé mais adresse différente', async () => {
    const call = pickupWithOrderCall('workflow-pickup-1', workflowLines, {
      address: '99 autre rue, Cocody',
      recordedAt: new Date(bridgeWorkflowRecordedAt).toISOString(),
    });
    await queryAs(bridge.client, call.sql, call.params);
  }, /clé d’idempotence/i);

  await check('ramassage avec vêtements : prestation inconnue annule tout (aucune demande orphelle)', async () => {
    const ordersBefore = await db.query(
      `select count(*)::int as c from public.orders where shop_id = '${bridge.shopA1}'`
    );
    const call = pickupWithOrderCall('workflow-pickup-unknown', [
      { legacy_key: 'pressing:lavage:introuvable', quantity: 1 },
    ]);
    await assert.rejects(
      queryAs(bridge.client, call.sql, call.params),
      /absente ou inactive|introuvable/i
    );
    const ordersAfter = await db.query(
      `select count(*)::int as c from public.orders where shop_id = '${bridge.shopA1}'`
    );
    assert.equal(ordersAfter.rows[0].c, ordersBefore.rows[0].c);
    const orphan = await db.query(
      `select id from public.pickup_requests where idempotency_key = 'workflow-pickup-unknown'`
    );
    assert.equal(orphan.rows.length, 0);
  });

  await expectFailure('ramassage avec vêtements : quantité fractionnaire refusée à la pièce', async () => {
    const call = pickupWithOrderCall('workflow-pickup-frac', [
      { legacy_key: 'pressing:lavage:c1', quantity: 1.5 },
    ]);
    await queryAs(bridge.client, call.sql, call.params);
  }, /quantité entière/i);

  await expectFailure('ramassage avec vêtements : retour avant le ramassage refusé', async () => {
    const call = pickupWithOrderCall('workflow-pickup-return', workflowLines, {
      promisedAt: `${isoPlusDays(1)}T12:00:00Z`,
      deliveryDate: isoPlusDays(1),
      requestedDate: isoPlusDays(2),
    });
    await queryAs(bridge.client, call.sql, call.params);
  }, /retour souhaitée/i);

  await expectFailure('ramassage avec vêtements : fiche non liée refusée', async () => {
    const call = pickupWithOrderCall('workflow-pickup-unliked', workflowLines);
    await queryAs(bridge.otherClient, call.sql, call.params);
  }, /non rattachée|introuvable/i);

  await check('ramassage avec vêtements sans GPS : demande manuelle liée, GPS absent', async () => {
    const call = pickupWithOrderCall('workflow-pickup-nogps', [
      { legacy_key: 'pressing:lavage:c1', quantity: 1 },
    ], { withoutGps: true });
    const created = await queryAs(bridge.client, call.sql, call.params);
    assert.ok(created.rows[0].declared_order_id);
    assert.equal(created.rows[0].location_latitude, null);
    assert.equal(created.rows[0].location_longitude, null);
    // 1500 − 75 (5 %) + 1500 (réglage agence) + 1000 = 3925.
    assert.equal(created.rows[0].declared_total_xof, 3925);
  });

  console.log(`\nPhase 0 PGlite : ${passed} vérifications réussies.`);
} catch (error) {
  console.error(`\nÉchec Phase 0 PGlite : ${error?.message ?? error}`);
  if (error?.detail) console.error(`Détail PostgreSQL : ${error.detail}`);
  if (error?.hint) console.error(`Indice PostgreSQL : ${error.hint}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
