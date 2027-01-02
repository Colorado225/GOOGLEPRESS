/**
 * Tests d'intégration locaux (PGlite, jamais production) de la jonction
 * ramassage → réception article par article → devis corrigé → commande + ticket.
 *
 * Toutes les migrations réelles du dépôt sont appliquées dans l'ordre, avec
 * seulement les minima Supabase (auth.users, auth.uid, vault) simulés.
 *
 * Exécution : node supabase/tests/pickup_intake_lines/run_pglite.mjs
 */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const MIGRATIONS = path.join(ROOT, 'supabase', 'migrations');

const db = new PGlite();
let passed = 0;
let failed = 0;

const ok = (label, condition, detail = '') => {
  if (condition) {
    passed += 1;
    console.log(`  OK   ${label}`);
  } else {
    failed += 1;
    console.error(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`);
  }
};

const eq = (label, actual, expected) =>
  ok(label, actual === expected, `attendu ${JSON.stringify(expected)}, reçu ${JSON.stringify(actual)}`);

async function q(sql, params = []) {
  const res = await db.query(sql, params);
  return res.rows;
}
async function one(sql, params = []) {
  const rows = await q(sql, params);
  return rows.length ? Object.values(rows[0])[0] : null;
}
async function row(sql, params = []) {
  const rows = await q(sql, params);
  return rows[0] ?? null;
}
async function rpc(fn, params = {}) {
  const entries = Object.entries(params);
  // Chaque paramètre passe par $n, avec nommage explicite de l'argument RPC.
  const names = entries.map(([name]) => `"${name}"`);
  const placeholders = entries.map((_, i) => `$${i + 1}`);
  const sql = `select to_jsonb(public."${fn}"(${names.map((n, i) => `${n} := ${placeholders[i]}`).join(', ')})) as result`;
  const values = entries.map(([, value]) =>
    value !== null && value !== undefined && typeof value === 'object' ? JSON.stringify(value) : value
  );
  const rows = await q(sql, values);
  return rows[0]?.result;
}
async function attempt(label, fn, expectedCode) {
  try {
    const result = await fn();
    if (expectedCode) {
      ok(`${label} (REFUS ATTENDU ${expectedCode})`, false, `réussi : ${JSON.stringify(result)}`);
    } else {
      ok(label, true);
      return result;
    }
  } catch (error) {
    const code = error.code ?? '';
    if (expectedCode) {
      ok(`${label} → ${code}`, code === expectedCode, String(error.message).split('\n')[0]);
    } else {
      ok(`${label} (erreur inattendue)`, false, `${code} ${error.message}`);
    }
  }
  return null;
}
let currentUser = null;
async function asUser(userId) {
  currentUser = userId;
  await q("reset role");
  await q("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: userId, role: 'authenticated' })]);
  await q('set role authenticated');
}
async function admin() {
  currentUser = null;
  await q('reset role');
}
/** L'outbox est interne : seul le rôle serveur peut la lire. */
async function outboxCount(eventKey) {
  const previous = currentUser;
  await admin();
  const count = Number(await one('select count(*) from notification_outbox where event_key = $1', [eventKey]));
  if (previous) await asUser(previous);
  return count;
}

// ---------------------------------------------------------------------------
// 1. Schéma réel complet
// ---------------------------------------------------------------------------
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin;
  create schema auth;
  create schema extensions;
  create schema vault;
  create table auth.users(id uuid primary key default gen_random_uuid(), email text, phone text, raw_user_meta_data jsonb default '{}'::jsonb);
  create table auth.sessions(id uuid primary key, user_id uuid, created_at timestamptz default now());
  create table vault.decrypted_secrets(name text, decrypted_secret text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true)::json->>'sub','')::uuid
  $$;
`);

const files = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
for (const file of files) {
  const sql = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8')
    .replace(/create extension if not exists pg_net with schema extensions;/g, '-- pg_net simulé');
  try {
    await db.exec(sql);
  } catch (error) {
    console.error(`Migration ${file} échouée : ${error.message}`);
    process.exit(1);
  }
}
console.log(`\n${files.length} migrations appliquées (PGlite).\n`);

// ---------------------------------------------------------------------------
// 2. Fixtures
// ---------------------------------------------------------------------------
await admin();
const org = await one("insert into organizations(name, slug) values ('Pressing A', 'pressing-a') returning id");
const shop = await one("insert into shops(organization_id, name, slug) values ($1, 'Cocody', 'cocody') returning id", [org]);
await q("insert into shop_subscriptions(shop_id, organization_id, plan, status) values ($1,$2,'pro','actif') on conflict (shop_id) do update set plan = 'pro', status = 'actif'", [shop, org]);
await q("insert into shop_settings(shop_id, organization_id, pickup_fee_xof, delivery_fee_xof) values ($1,$2,500,1000) on conflict (shop_id) do update set pickup_fee_xof = 500, delivery_fee_xof = 1000", [shop, org]);
const orgB = await one("insert into organizations(name, slug) values ('Pressing B', 'pressing-b') returning id");
const shopB = await one("insert into shops(organization_id, name, slug) values ($1, 'Plateau', 'plateau') returning id", [orgB]);
await q("insert into shop_settings(shop_id, organization_id) values ($1,$2) on conflict (shop_id) do nothing", [shopB, orgB]);

const catalog = {};
for (const [key, name, desc, pricing, price] of [
  ['chemise', 'Chemise', 'Lavage + repassage', 'unit', 1500],
  ['pantalon', 'Pantalon', 'Nettoyage à sec', 'unit', 2500],
  ['veste', 'Veste', 'Repassage', 'unit', 2000],
  ['veste_sec', 'Veste', 'Nettoyage à sec', 'unit', 4000],
  ['kilo', 'Linge au kilo', 'Lavage au kilo', 'kilo', 900],
]) {
  catalog[key] = await one(
    `insert into service_catalog_items
      (organization_id, shop_id, name, description, service_category, pricing_type, unit_price_xof)
     values ($1,$2,$3,$4,'pressing',$5,$6) returning id`,
    [org, shop, name, desc, pricing, price]
  );
}

const cust = await one("insert into customers(organization_id, full_name, phone_display, phone_e164, address) values ($1,'Awa Koné','+2250700000001','+2250700000001','Cocody Riviera') returning id", [org]);
const custB = await one("insert into customers(organization_id, full_name, phone_display, phone_e164) values ($1,'Koffi B','+2250700000009','+2250700000009') returning id", [orgB]);
const customerUser = await one("insert into auth.users(email) values ('awa@t') returning id");
const customerUserB = await one("insert into auth.users(email) values ('koffi@t') returning id");
await q("insert into customer_account_links(organization_id, customer_id, user_id, verified_phone_e164) values ($1,$2,$3,'+2250700000001')", [org, cust, customerUser]);

const manager = await one("insert into auth.users(email) values ('manager@t') returning id");
const cashier = await one("insert into auth.users(email) values ('cashier@t') returning id");
const workshop = await one("insert into auth.users(email) values ('workshop@t') returning id");
const courier = await one("insert into auth.users(email) values ('courier@t') returning id");
const employee = await one("insert into employees(organization_id, shop_id, full_name, position) values ($1,$2,'Moussa','coursier') returning id", [org, shop]);
const otherManager = await one("insert into auth.users(email) values ('other@t') returning id");
await q("insert into memberships(user_id, organization_id, shop_id, role) values ($1,$2,null,'organization_owner')", [manager, org]);
await q("insert into memberships(user_id, organization_id, shop_id, role) values ($1,$2,$3,'shop_manager')", [cashier, org, shop]);
await q("insert into memberships(user_id, organization_id, shop_id, role) values ($1,$2,$3,'workshop')", [workshop, org, shop]);
await q("insert into memberships(user_id, organization_id, shop_id, role, employee_id) values ($1,$2,$3,'courier',$4)", [courier, org, shop, employee]);
await q("insert into memberships(user_id, organization_id, shop_id, role) values ($1,$2,null,'organization_owner')", [otherManager, orgB]);

const futureDate = await one("select (current_date + 2)::text");
const declared = [
  { catalog_item_id: catalog.chemise, quantity: 3 },
  { catalog_item_id: catalog.pantalon, quantity: 2 },
  { catalog_item_id: catalog.veste, quantity: 1 },
];

// ---------------------------------------------------------------------------
// 3. Parcours nominal complet : 3 articles conformes → commande + ticket
// ---------------------------------------------------------------------------
console.log('--- Parcours nominal : déclaration → collecte → réception → commande ---');
await asUser(customerUser);
const requestId = (await attempt(
  'déclaration client avec estimation serveur',
  () => rpc('create_my_pickup_declaration', {
    p_shop_id: shop,
    p_customer_id: cust,
    p_items: declared,
    p_address: 'Cocody Riviera 3',
    p_requested_date: futureDate,
    p_requested_time_slot: '10:00-12:00',
    p_estimated_bags: 2,
    p_idempotency_key: 'decl-nominal-0001',
  })
)).id;
const estimate = await one('select declared_estimate from pickup_requests where id = $1', [requestId]);
eq('estimation serveur figée (3×1500 + 2×2500 + 1×2000)', Number(estimate.known_total_xof), 11500);
eq('prix certain pour une prestation à la pièce', estimate.lines[0].price_certain, true);
eq('aucune prestation à peser', estimate.has_to_weigh, false);

await asUser(cashier);
const accepted = await attempt('acceptation atomique', () => rpc('accept_pickup_request', { p_request_id: requestId }));
const taskId = accepted.converted_task_id;
ok('mission créée et liée', Boolean(taskId));
await attempt('affectation du coursier', () => rpc('assign_pickup_task', { p_task_id: taskId, p_employee_id: employee }));

await asUser(courier);
await attempt('départ du coursier', () => rpc('courier_start_pickup', { p_task_id: taskId }));
await attempt('arrivée du coursier', () => rpc('courier_mark_pickup_arrived', { p_task_id: taskId }));
await attempt('collecte des 3 sacs', () => rpc('courier_complete_pickup', { p_task_id: taskId, p_collected_bags: 3 }));

await asUser(workshop);
const intake = await attempt('réception physique (3 sacs comptés)', () => rpc('record_pickup_intake', {
  p_task_id: taskId, p_counted_bags: 3, p_anomaly_note: null,
}));
eq('statut initial de la réception', intake.status, 'received');

const conformingLines = declared.map((line) => ({
  catalog_item_id: line.catalog_item_id,
  received_quantity: line.quantity,
  // Tentative de fraude : le prix envoyé par le navigateur est ignoré.
  unit_price_xof: 1,
  subtotal_xof: 1,
}));
const verified = await attempt('contrôle article par article conforme', () => rpc('record_pickup_intake_lines', {
  p_intake_id: intake.id, p_lines: conformingLines,
}));
eq('réception vérifiée sans devis corrigé', verified.status, 'verified');
eq('3 lignes contrôlées', Number(await one('select count(*) from pickup_intake_lines where intake_id = $1', [intake.id])), 3);
eq('aucun écart enregistré', Number(await one("select count(*) from pickup_intake_lines where intake_id = $1 and discrepancy_type <> 'none'", [intake.id])), 0);

await asUser(cashier);
const order = await attempt('conversion atomique en commande (caissier)', () => rpc('create_order_from_pickup_intake', { p_intake_id: intake.id }));
ok('commande officielle créée', Boolean(order?.id));
eq('prix recalculé depuis le catalogue (pas du navigateur)', Number(order.subtotal_xof), 11500);
eq('frais de ramassage appliqués', Number(order.collection_fee_xof), 500);
eq('total = sous-total + frais de ramassage', Number(order.total_xof), 12000);
eq('origine home_pickup', order.origin, 'home_pickup');
eq('restitution au comptoir par défaut', order.fulfillment_method, 'counter_pickup');
eq('demande convertie', await one('select status from pickup_requests where id = $1', [requestId]), 'converted');
eq('lien demande → commande', await one('select converted_order_id from pickup_requests where id = $1', [requestId]), order.id);
eq('lien mission → commande', await one('select order_id from logistics_tasks where id = $1', [taskId]), order.id);
eq('lien réception → commande', await one('select order_id from pickup_intakes where id = $1', [intake.id]), order.id);
eq('statut réception converti', await one('select status from pickup_intakes where id = $1', [intake.id]), 'converted');
eq('document de ticket officiel émis', Number(await one('select count(*) from order_ticket_documents where order_id = $1', [order.id])), 1);
eq('notification « Votre reçu est disponible »', await outboxCount(`order-ticket:${order.id}:available`), 1);
eq('événement client order.ticket_issued', Number(await one("select count(*) from order_events where order_id = $1 and event_type = 'order.ticket_issued'", [order.id])), 1);

const repeated = await attempt('double clic : aucune seconde commande', () => rpc('create_order_from_pickup_intake', { p_intake_id: intake.id }));
eq('même commande renvoyée', repeated.id, order.id);
eq('une seule commande en base pour cette réception', Number(await one('select count(*) from orders where idempotency_key = $1', [`pickup-intake-${intake.id}`])), 1);
await attempt('lignes verrouillées après conversion (refus attendu 23514)',
  () => rpc('record_pickup_intake_lines', { p_intake_id: intake.id, p_lines: conformingLines }), '23514');

// ---------------------------------------------------------------------------
// 4. Écart : 3 articles déclarés, 2 réceptionnés → devis corrigé obligatoire
// ---------------------------------------------------------------------------
console.log('\n--- Écart déclaration / réception ---');
await asUser(customerUser);
const reqGap = (await rpc('create_my_pickup_declaration', {
  p_shop_id: shop,
  p_customer_id: cust,
  p_items: declared,
  p_address: 'Cocody Riviera 3',
  p_requested_date: futureDate,
  p_requested_time_slot: '14:00-16:00',
  p_idempotency_key: 'decl-gap-0002',
})).id;
await asUser(cashier);
const taskGap = (await rpc('accept_pickup_request', { p_request_id: reqGap })).converted_task_id;
await attempt('affectation coursier (gap)', () => rpc('assign_pickup_task', { p_task_id: taskGap, p_employee_id: employee }));
await asUser(courier);
await rpc('courier_start_pickup', { p_task_id: taskGap });
await rpc('courier_complete_pickup', { p_task_id: taskGap, p_collected_bags: 2 });
await asUser(workshop);
const intakeGap = await rpc('record_pickup_intake', { p_task_id: taskGap, p_counted_bags: 2, p_anomaly_note: 'Veste manquante' });

await attempt('conversion avec 2 articles sans signaler le manquant (refus 22023)',
  () => rpc('record_pickup_intake_lines', {
    p_intake_id: intakeGap.id,
    p_lines: [declared[0], declared[1]].map((l) => ({ catalog_item_id: l.catalog_item_id, received_quantity: l.quantity })),
  }), '22023');

const gapLines = [
  { catalog_item_id: catalog.chemise, received_quantity: 3 },
  { catalog_item_id: catalog.pantalon, received_quantity: 2 },
  { catalog_item_id: catalog.veste, received_quantity: 0, note: 'Non remise par le client' },
];
const pendingQuote = await attempt('écart explicitement enregistré (veste × 0)', () => rpc('record_pickup_intake_lines', {
  p_intake_id: intakeGap.id, p_lines: gapLines,
}));
eq('devis corrigé en attente', pendingQuote.status, 'quote_pending');
eq('devis corrigé = 3×1500 + 2×2500 = 9500 FCFA', Number(pendingQuote.quote_total_xof), 9500);
eq('type d’écart item_missing', await one("select discrepancy_type from pickup_intake_lines where intake_id = $1 and received_quantity = 0", [intakeGap.id]), 'item_missing');
await asUser(cashier);
await attempt('commande bloquée avant acceptation du devis (refus 23514)',
  () => rpc('create_order_from_pickup_intake', { p_intake_id: intakeGap.id }), '23514');
eq('notification de devis corrigé enfilée', await outboxCount(`pickup-intake:${intakeGap.id}:quote_pending`), 1);

await asUser(customerUser);
await attempt('le client refuse le devis corrigé', () => rpc('approve_pickup_quote', { p_intake_id: intakeGap.id, p_accept: false }));
eq('réception annulée après refus', await one('select status from pickup_intakes where id = $1', [intakeGap.id]), 'cancelled');
await asUser(cashier);
await attempt('aucune commande après refus (refus 23514)',
  () => rpc('create_order_from_pickup_intake', { p_intake_id: intakeGap.id }), '23514');

// ---------------------------------------------------------------------------
// 5. Traitement modifié après inspection + acceptation du devis
// ---------------------------------------------------------------------------
console.log('\n--- Traitement modifié et devis accepté ---');
await asUser(customerUser);
const reqTreat = (await rpc('create_my_pickup_declaration', {
  p_shop_id: shop,
  p_customer_id: cust,
  p_items: [{ catalog_item_id: catalog.veste, quantity: 1 }],
  p_address: 'Cocody Riviera 3',
  p_requested_date: futureDate,
  p_requested_time_slot: '16:00-18:00',
  p_idempotency_key: 'decl-treat-0003',
})).id;
await asUser(cashier);
const taskTreat = (await rpc('accept_pickup_request', { p_request_id: reqTreat })).converted_task_id;
await attempt('affectation coursier (treat)', () => rpc('assign_pickup_task', { p_task_id: taskTreat, p_employee_id: employee }));
await asUser(courier);
await rpc('courier_start_pickup', { p_task_id: taskTreat });
await rpc('courier_complete_pickup', { p_task_id: taskTreat, p_collected_bags: 1 });
await asUser(workshop);
const intakeTreat = await rpc('record_pickup_intake', { p_task_id: taskTreat, p_counted_bags: 1, p_anomaly_note: null });
const changed = await attempt('traitement remplacé après inspection', () => rpc('record_pickup_intake_lines', {
  p_intake_id: intakeTreat.id,
  p_lines: [{
    declared_catalog_item_id: catalog.veste,
    catalog_item_id: catalog.veste_sec,
    received_quantity: 1,
    note: 'Taches à traiter au sec',
  }],
}));
eq('écart treatment_changed', changed.status, 'quote_pending');
eq('type d’écart', await one('select discrepancy_type from pickup_intake_lines where intake_id = $1', [intakeTreat.id]), 'treatment_changed');
eq('devis recalculé au tarif du nouveau traitement', Number(changed.quote_total_xof), 4000);
await asUser(customerUser);
await attempt('client accepte le devis corrigé', () => rpc('approve_pickup_quote', { p_intake_id: intakeTreat.id, p_accept: true }));
eq('réception vérifiée après acceptation', await one('select status from pickup_intakes where id = $1', [intakeTreat.id]), 'verified');
await asUser(workshop);
await attempt('lignes verrouillées après acceptation du devis (refus 23514)',
  () => rpc('record_pickup_intake_lines', { p_intake_id: intakeTreat.id, p_lines: [{ catalog_item_id: catalog.veste_sec, received_quantity: 1 }] }), '23514');
await asUser(cashier);
const orderTreat = await attempt('commande émise au tarif accepté', () => rpc('create_order_from_pickup_intake', { p_intake_id: intakeTreat.id }));
eq('sous-total = 4000 FCFA', Number(orderTreat.subtotal_xof), 4000);

// ---------------------------------------------------------------------------
// 6. Prestation au kilo : estimation incertaine puis pesée au comptoir
// ---------------------------------------------------------------------------
console.log('\n--- Prestation au kilo ---');
await asUser(customerUser);
const reqKilo = (await rpc('create_my_pickup_declaration', {
  p_shop_id: shop,
  p_customer_id: cust,
  p_items: [{ catalog_item_id: catalog.chemise, quantity: 1 }, { catalog_item_id: catalog.kilo, quantity: 1 }],
  p_address: 'Cocody Riviera 3',
  p_requested_date: futureDate,
  p_requested_time_slot: '08:00-10:00',
  p_idempotency_key: 'decl-kilo-0004',
})).id;
const kiloEstimate = await one('select declared_estimate from pickup_requests where id = $1', [reqKilo]);
eq(' estimation partielle (hors kilo)', Number(kiloEstimate.known_total_xof), 1500);
eq('prestation à peser signalée', kiloEstimate.has_to_weigh, true);
eq('ligne kilo non chiffrée artificiellement', kiloEstimate.lines[1].price_certain, false);
await asUser(cashier);
const taskKilo = (await rpc('accept_pickup_request', { p_request_id: reqKilo })).converted_task_id;
await attempt('affectation coursier (kilo)', () => rpc('assign_pickup_task', { p_task_id: taskKilo, p_employee_id: employee }));
await asUser(courier);
await rpc('courier_start_pickup', { p_task_id: taskKilo });
await rpc('courier_complete_pickup', { p_task_id: taskKilo, p_collected_bags: 1 });
await asUser(workshop);
const intakeKilo = await rpc('record_pickup_intake', { p_task_id: taskKilo, p_counted_bags: 1, p_anomaly_note: null });
const kiloChecked = await rpc('record_pickup_intake_lines', {
  p_intake_id: intakeKilo.id,
  p_lines: [
    { catalog_item_id: catalog.chemise, received_quantity: 1 },
    { catalog_item_id: catalog.kilo, received_quantity: 4.5 },
  ],
});
eq('devis requis après pesée', kiloChecked.status, 'quote_pending');
eq('devis = 1500 + 4,5 × 900 = 5550', Number(kiloChecked.quote_total_xof), 5550);
await asUser(customerUser);
await rpc('approve_pickup_quote', { p_intake_id: intakeKilo.id, p_accept: true });
await asUser(cashier);
const kiloOrder = await rpc('create_order_from_pickup_intake', { p_intake_id: intakeKilo.id });
eq('commande au kilo chiffrée depuis le poids réel', Number(kiloOrder.subtotal_xof), 5550);

// ---------------------------------------------------------------------------
// 7. Isolation des rôles et des boutiques (RLS + RPC)
// ---------------------------------------------------------------------------
console.log('\n--- Permissions & isolation ---');
await asUser(courier);
await attempt('coursier ne saisit pas les lignes (refus 42501)',
  () => rpc('record_pickup_intake_lines', { p_intake_id: intake.id, p_lines: conformingLines }), '42501');
await attempt('coursier ne crée pas la commande (refus 42501)',
  () => rpc('create_order_from_pickup_intake', { p_intake_id: intake.id }), '42501');
await asUser(customerUser);
await attempt('client ne crée pas la commande (refus 42501)',
  () => rpc('create_order_from_pickup_intake', { p_intake_id: intake.id }), '42501');
await attempt('client ne modifie pas les lignes (refus 42501)',
  () => rpc('record_pickup_intake_lines', { p_intake_id: intake.id, p_lines: conformingLines }), '42501');
eq('client lit son propre document de ticket', Number(await one('select count(*) from order_ticket_documents where order_id = $1', [order.id])), 1);
eq('client lit ses propres lignes de réception', Number(await one('select count(*) from pickup_intake_lines where intake_id = $1', [intake.id])), 3);

await asUser(otherManager);
await attempt('gérant d’une autre boutique ne crée pas la commande (refus 42501)',
  () => rpc('create_order_from_pickup_intake', { p_intake_id: intake.id }), '42501');
await attempt('gérant d’une autre boutique ne saisit pas les lignes (refus 42501)',
  () => rpc('record_pickup_intake_lines', { p_intake_id: intake.id, p_lines: conformingLines }), '42501');
eq('RLS : autre boutique ne voit aucune réception', Number(await one('select count(*) from pickup_intakes')), 0);
eq('RLS : autre boutique ne voit aucun document de ticket', Number(await one('select count(*) from order_ticket_documents')), 0);
await asUser(customerUserB);
eq('autre client ne voit pas le document du client A', Number(await one('select count(*) from order_ticket_documents')), 0);
eq('autre client ne voit pas les lignes du client A', Number(await one('select count(*) from pickup_intake_lines')), 0);


// ---------------------------------------------------------------------------
// 8. Étape 6 : production par article, contrôle qualité, notification « Prête »
// ---------------------------------------------------------------------------
console.log('\n--- Étape 6 : production par article → contrôle qualité → « Prête » ---');
await asUser(manager);
await attempt('circuit de traitement invalide refusé (22023)',
  () => rpc('configure_catalog_operations', {
    p_catalog_item_id: catalog.chemise,
    p_operations: ['washing', 'unknown_operation'],
  }), '22023');
const configuredKilo = await attempt('circuit configurable par prestation du catalogue', () => rpc('configure_catalog_operations', {
  p_catalog_item_id: catalog.kilo,
  p_operations: ['washing', 'quality_control'],
}));
eq('circuit enregistré sur la prestation', JSON.stringify(configuredKilo.operations), JSON.stringify(['washing', 'quality_control']));
await asUser(otherManager);
await attempt('gérant d’une autre boutique ne configure pas le catalogue (42501)',
  () => rpc('configure_catalog_operations', {
    p_catalog_item_id: catalog.chemise, p_operations: ['washing'],
  }), '42501');

// Nouvelle commande pour vérifier circuit configuré + circuit par défaut.
await asUser(customerUser);
const reqConfigured = (await rpc('create_my_pickup_declaration', {
  p_shop_id: shop, p_customer_id: cust,
  p_items: [{ catalog_item_id: catalog.chemise, quantity: 1 }, { catalog_item_id: catalog.kilo, quantity: 1 }],
  p_address: 'Cocody Riviera 3', p_requested_date: futureDate,
  p_requested_time_slot: '10:00-12:00', p_idempotency_key: 'decl-configured-0005',
})).id;
await asUser(cashier);
const taskConfigured = (await rpc('accept_pickup_request', { p_request_id: reqConfigured })).converted_task_id;
await attempt('affectation coursier (configured)', () => rpc('assign_pickup_task', { p_task_id: taskConfigured, p_employee_id: employee }));
await asUser(courier);
await rpc('courier_start_pickup', { p_task_id: taskConfigured });
await rpc('courier_complete_pickup', { p_task_id: taskConfigured, p_collected_bags: 1 });
await asUser(workshop);
const intakeConfigured = await rpc('record_pickup_intake', { p_task_id: taskConfigured, p_counted_bags: 1, p_anomaly_note: null });
await rpc('record_pickup_intake_lines', {
  p_intake_id: intakeConfigured.id,
  p_lines: [
    { catalog_item_id: catalog.chemise, received_quantity: 1 },
    { catalog_item_id: catalog.kilo, received_quantity: 2 },
  ],
});
await asUser(customerUser);
await rpc('approve_pickup_quote', { p_intake_id: intakeConfigured.id, p_accept: true });
await asUser(cashier);
const configuredOrder = await rpc('create_order_from_pickup_intake', { p_intake_id: intakeConfigured.id });
const configuredOps = await q(
  'select line_index, operation, step_order, status from order_line_operations where order_id = $1 order by line_index, step_order',
  [configuredOrder.id]
);
eq('circuit configuré utilisé à la création (kilo : 2 étapes)', configuredOps.filter((r) => r.line_index === 1).length, 2);
eq('circuit par défaut utilisé pour le lavage + repassage (3 étapes)', configuredOps.filter((r) => r.line_index === 0).length, 3);
eq('contrôle qualité présent sur chaque ligne', configuredOps.filter((r) => r.operation === 'quality_control').length, 2);

const nominalOps = await q(
  'select line_index, operation, step_order, status from order_line_operations where order_id = $1 order by line_index, step_order',
  [order.id]
);
eq('8 opérations initialisées pour les 3 articles de la commande nominale', nominalOps.length, 8);
ok('toutes les opérations démarrent « pending »', nominalOps.every((r) => r.status === 'pending'));
eq('première étape de la ligne 0 = washing', nominalOps[0].operation, 'washing');
eq('dernière étape de chaque ligne = quality_control',
  nominalOps.filter((r) => r.step_order === 3 || r.line_index === 2).filter((r) => r.operation === 'quality_control').length, 3);

await asUser(courier);
await attempt('coursier ne valide pas la production (42501)',
  () => rpc('complete_order_line_operation', { p_order_id: order.id, p_line_index: 0, p_operation: 'washing' }), '42501');
await asUser(otherManager);
await attempt('gérant d’une autre boutique ne valide pas la production (42501)',
  () => rpc('complete_order_line_operation', { p_order_id: order.id, p_line_index: 0, p_operation: 'washing' }), '42501');

await asUser(workshop);
await attempt('impossible de sauter les étapes avant le contrôle qualité (23514)',
  () => rpc('complete_order_line_operation', { p_order_id: order.id, p_line_index: 0, p_operation: 'quality_control' }), '23514');
await attempt('opération non prévue pour cette ligne refusée (22023)',
  () => rpc('complete_order_line_operation', { p_order_id: order.id, p_line_index: 0, p_operation: 'dry_cleaning' }), '22023');
for (const [line, op] of [[0, 'washing'], [0, 'ironing'], [0, 'quality_control']]) {
  await attempt(`opération ligne ${line} : ${op}`,
    () => rpc('complete_order_line_operation', { p_order_id: order.id, p_line_index: line, p_operation: op }));
}
ok('commande pas encore « ready » tant que toutes les lignes ne sont pas finies',
  ['received', 'washing', 'ironing'].includes(await one('select status from orders where id = $1', [order.id])));
await attempt('transition globale « Prête » interdite avant contrôle qualité complet (23514)',
  () => rpc('transition_order_status', { p_order_id: order.id, p_target_status: 'ready' }), '23514');
for (const [line, op] of [[1, 'dry_cleaning'], [1, 'finishing'], [2, 'ironing']]) {
  await attempt(`opération ligne ${line} : ${op}`,
    () => rpc('complete_order_line_operation', { p_order_id: order.id, p_line_index: line, p_operation: op }));
}
ok('toujours pas « Prête » : contrôle qualité des lignes 1 et 2 manquant',
  ['received', 'washing', 'ironing'].includes(await one('select status from orders where id = $1', [order.id])));
await attempt('contrôle qualité ligne 1',
  () => rpc('complete_order_line_operation', { p_order_id: order.id, p_line_index: 1, p_operation: 'quality_control' }));
ok('toujours pas « Prête » : contrôle qualité ligne 2 manquant',
  ['received', 'washing', 'ironing'].includes(await one('select status from orders where id = $1', [order.id])));
await attempt('contrôle qualité ligne 2 → commande prête',
  () => rpc('complete_order_line_operation', { p_order_id: order.id, p_line_index: 2, p_operation: 'quality_control' }));
eq('statut global dérivé « ready » uniquement après toutes les lignes + QC',
  await one('select status from orders where id = $1', [order.id]), 'ready');
ok('ready_at renseigné', Boolean(await one('select ready_at from orders where id = $1', [order.id])));
eq('notification idempotente « Prêt » enfilée une fois', await outboxCount(`order-ready:${order.id}`), 1);
await attempt('rejouer la dernière opération est idempotent',
  () => rpc('complete_order_line_operation', { p_order_id: order.id, p_line_index: 2, p_operation: 'quality_control' }));
eq('aucune notification « Prêt » dupliquée après retry', await outboxCount(`order-ready:${order.id}`), 1);
eq('événement de production professionnelle tracé', Number(await one(
  "select count(*) from order_events where order_id = $1 and event_type = 'order.line_operation_completed'", [order.id]
)), 8);
eq('événement « Prête » avec source line_operations', Number(await one(
  "select count(*) from order_events where order_id = $1 and to_status = 'ready' and payload->>'source' = 'line_operations'", [order.id]
)), 1);

// ---------------------------------------------------------------------------
// 9. Étapes 6 + 7 : retrait au comptoir, demande de livraison, remise et preuve
// ---------------------------------------------------------------------------
console.log('\n--- Étape 7 : retrait / demande de livraison → livraison avec preuve ---');
await asUser(customerUser);
await attempt('commande non prête : livraison refusée (23514)',
  () => rpc('request_order_delivery', {
    p_order_id: kiloOrder.id, p_address: 'Cocody Riviera 3',
    p_date: futureDate, p_time_slot: '14:00-16:00',
  }), '23514');
await attempt('adresse manquante refusée (22023)',
  () => rpc('request_order_delivery', {
    p_order_id: order.id, p_address: '  ',
    p_date: futureDate, p_time_slot: '14:00-16:00',
  }), '22023');
await attempt('créneau invalide refusé (22023)',
  () => rpc('request_order_delivery', {
    p_order_id: order.id, p_address: 'Cocody Riviera 3',
    p_date: futureDate, p_time_slot: '23:00-01:00',
  }), '22023');

const deliveryReq = await attempt('demande de livraison après « Prête »', () => rpc('request_order_delivery', {
  p_order_id: order.id,
  p_address: 'Cocody Riviera 3',
  p_address_details: 'Portail bleu',
  p_date: futureDate,
  p_time_slot: '14:00-16:00',
  p_note: 'Appeler en arrivant',
}));
ok('demande de livraison créée', Boolean(deliveryReq?.id));
const deliveryTask = await row('select * from logistics_tasks where id = $1', [deliveryReq.task_id]);
eq('mission de livraison créée atomiquement', deliveryTask.kind, 'delivery');
eq('mission liée à la commande', deliveryTask.order_id, order.id);
eq('frais de livraison issus des paramètres boutique', Number(deliveryTask.fee_xof), 1000);
eq('mode de restitution mis à jour', await one('select fulfillment_method from orders where id = $1', [order.id]), 'home_delivery');
eq('notification au pressing', await outboxCount(`delivery-request:${deliveryReq.id}:created`), 1);
eq('événement client order.delivery_requested', Number(await one(
  "select count(*) from order_events where order_id = $1 and event_type = 'order.delivery_requested'", [order.id]
)), 1);
const retriedRequest = await attempt('retry réseau : aucune double demande ni double mission', () => rpc('request_order_delivery', {
  p_order_id: order.id, p_address: 'Cocody Riviera 3',
  p_date: futureDate, p_time_slot: '14:00-16:00',
}));
eq('même demande renvoyée', retriedRequest.id, deliveryReq.id);
eq('une seule mission de livraison pour cette commande',
  Number(await one("select count(*) from logistics_tasks where kind = 'delivery' and order_id = $1", [order.id])), 1);
eq('aucune notification dupliquée', await outboxCount(`delivery-request:${deliveryReq.id}:created`), 1);

await asUser(cashier);
await attempt('affectation du coursier à la livraison',
  () => rpc('assign_delivery_task', { p_task_id: deliveryTask.id, p_employee_id: employee }));
await asUser(courier);
await attempt('départ de la livraison par le coursier assigné',
  () => rpc('start_order_delivery', { p_task_id: deliveryTask.id }));
eq('mission en route', await one('select status from logistics_tasks where id = $1', [deliveryTask.id]), 'en_route');
await asUser(cashier);
eq('demande en route', await one('select status from delivery_requests where id = $1', [deliveryReq.id]), 'en_route');
await asUser(workshop);
await attempt('retour en production interdit pendant la livraison (23514)',
  () => rpc('transition_order_status', { p_order_id: order.id, p_target_status: 'washing' }), '23514');
await asUser(courier);
await attempt('remise sans preuve refusée (22023)',
  () => rpc('complete_order_delivery', {
    p_task_id: deliveryTask.id, p_payment_method: 'especes',
    p_recipient_name: 'A', p_delivery_code: '1234',
  }), '22023');
await attempt('remise avec solde impayé : encaissement réservé au comptoir (42501)',
  () => rpc('complete_order_delivery', {
    p_task_id: deliveryTask.id, p_payment_method: 'especes',
    p_recipient_name: 'Awa Koné', p_delivery_code: 'CD-4821',
  }), '42501');
await attempt('motif d’incident invalide refusé (22023)',
  () => rpc('fail_order_delivery', { p_task_id: deliveryTask.id, p_reason: 'inconnu' }), '22023');

await asUser(cashier);
const completedTask = await attempt('remise à domicile avec preuve + encaissement du solde', () => rpc('complete_order_delivery', {
  p_task_id: deliveryTask.id,
  p_payment_method: 'especes',
  p_recipient_name: 'Awa Koné',
  p_delivery_code: 'CD-4821',
  p_proof_notes: 'Remise en main propre',
}));
eq('mission terminée', completedTask.status, 'completed');
eq('solde encaissé = 12000 FCFA', Number(completedTask.collected_amount_xof), 12000);
eq('commande livrée', await one('select status from orders where id = $1', [order.id]), 'delivered');
eq('un seul paiement enregistré', Number(await one('select count(*) from payments where order_id = $1', [order.id])), 1);
eq('commande intégralement soldée', Number(await one('select deposit_paid_xof from orders where id = $1', [order.id])), 12000);
const proof = await row('select status, proof_recipient_name, proof_code, proof_notes, proof_recorded_at from delivery_requests where id = $1', [deliveryReq.id]);
eq('demande livrée', proof.status, 'delivered');
eq('preuve : destinataire', proof.proof_recipient_name, 'Awa Koné');
eq('preuve : code de remise', proof.proof_code, 'CD-4821');
eq('preuve : horodatage', Boolean(proof.proof_recorded_at), true);
eq('événement client de remise à domicile', Number(await one(
  "select count(*) from order_events where order_id = $1 and event_type = 'order.delivered_at_home'", [order.id]
)), 1);
const retryComplete = await attempt('retry réseau sur la remise : aucun double encaissement', () => rpc('complete_order_delivery', {
  p_task_id: deliveryTask.id, p_payment_method: 'especes',
  p_recipient_name: 'Awa Koné', p_delivery_code: 'CD-4821',
}));
eq('même mission renvoyée', retryComplete.id, deliveryTask.id);
eq('toujours un seul paiement', Number(await one('select count(*) from payments where order_id = $1', [order.id])), 1);
await attempt('commande livrée : plus aucune transition production (23514)',
  () => rpc('transition_order_status', { p_order_id: order.id, p_target_status: 'washing' }), '23514');
await attempt('commande non prête : mark_order_delivered refusé (23514)',
  () => rpc('mark_order_delivered', { p_order_id: kiloOrder.id }), '23514');

// Retrait au comptoir + incident de livraison sur une seconde commande prête.
await asUser(workshop);
const remainingOps = await q(
  "select line_index, operation from order_line_operations where order_id = $1 and status = 'pending' order by line_index, step_order",
  [configuredOrder.id]
);
for (const rec of remainingOps) {
  await attempt(`production ${rec.operation} ligne ${rec.line_index} (commande comptoir)`,
    () => rpc('complete_order_line_operation', { p_order_id: configuredOrder.id, p_line_index: rec.line_index, p_operation: rec.operation }));
}
eq('seconde commande prête', await one('select status from orders where id = $1', [configuredOrder.id]), 'ready');
await asUser(customerUser);
await attempt('choix du retrait au comptoir', () => rpc('choose_counter_pickup', { p_order_id: configuredOrder.id }));
eq('mode retrait comptoir', await one('select fulfillment_method from orders where id = $1', [configuredOrder.id]), 'counter_pickup');
eq('notification « Retrait au comptoir choisi »',
  await outboxCount(`delivery-request:${configuredOrder.id}:counter_pickup`), 1);
const failReq = await rpc('request_order_delivery', {
  p_order_id: configuredOrder.id, p_address: 'Cocody Riviera 3',
  p_date: futureDate, p_time_slot: '16:00-18:00',
});
await attempt('retour au retrait comptoir interdit une fois livraison programmée (23514)',
  () => rpc('choose_counter_pickup', { p_order_id: configuredOrder.id }), '23514');
await asUser(cashier);
await rpc('assign_delivery_task', { p_task_id: failReq.task_id, p_employee_id: employee });
await asUser(courier);
await rpc('start_order_delivery', { p_task_id: failReq.task_id });
await attempt('incident de livraison signalé',
  () => rpc('fail_order_delivery', {
    p_task_id: failReq.task_id, p_reason: 'customer_absent', p_notes: 'Personne au portail',
  }));
eq('mission échouée avec motif', await one('select status from logistics_tasks where id = $1', [failReq.task_id]), 'failed');
await asUser(cashier);
eq('demande échouée', await one('select status from delivery_requests where id = $1', [failReq.id]), 'failed');
eq('commande reste prête après incident (pas de perte ni remise anticipée)',
  await one('select status from orders where id = $1', [configuredOrder.id]), 'ready');
eq('aucun paiement sur incident de livraison',
  Number(await one('select count(*) from payments where order_id = $1', [configuredOrder.id])), 0);

// ---------------------------------------------------------------------------
// 10. Isolation des rôles et des boutiques sur les étapes 6 et 7
// ---------------------------------------------------------------------------
console.log('\n--- Isolation production / livraison ---');
await asUser(customerUser);
eq('client lit ses propres opérations',
  Number(await one('select count(*) from order_line_operations where order_id = $1', [order.id])), 8);
eq('client lit sa demande de livraison',
  Number(await one('select count(*) from delivery_requests where order_id = $1', [order.id])), 1);
await asUser(otherManager);
eq('RLS : autre boutique ne voit aucune opération de production',
  Number(await one('select count(*) from order_line_operations')), 0);
eq('RLS : autre boutique ne voit aucune demande de livraison',
  Number(await one('select count(*) from delivery_requests')), 0);
await attempt('autre boutique ne valide pas une opération (42501)',
  () => rpc('complete_order_line_operation', { p_order_id: order.id, p_line_index: 0, p_operation: 'washing' }), '42501');
await attempt('autre boutique ne démarre pas une livraison (42501)',
  () => rpc('start_order_delivery', { p_task_id: deliveryTask.id }), '42501');
await attempt('autre boutique n’affecte pas un coursier (42501)',
  () => rpc('assign_delivery_task', { p_task_id: deliveryTask.id, p_employee_id: employee }), '42501');
await attempt('autre boutique ne confirme pas une remise (42501)',
  () => rpc('complete_order_delivery', {
    p_task_id: deliveryTask.id, p_payment_method: 'especes',
    p_recipient_name: 'Awa Koné', p_delivery_code: 'CD-4821',
  }), '42501');

await asUser(customerUserB);
eq('autre client ne voit pas les opérations du client A',
  Number(await one('select count(*) from order_line_operations')), 0);
eq('autre client ne voit pas les demandes de livraison du client A',
  Number(await one('select count(*) from delivery_requests')), 0);
await attempt('autre client ne demande pas la livraison d’une commande d’une autre boutique (42501)',
  () => rpc('request_order_delivery', {
    p_order_id: order.id, p_address: 'Plateau', p_date: futureDate, p_time_slot: '14:00-16:00',
  }), '42501');
await attempt('autre client ne choisit pas le retrait d’une commande d’une autre boutique (42501)',
  () => rpc('choose_counter_pickup', { p_order_id: order.id }), '42501');

await admin();
await q("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: otherManager, role: 'authenticated' })]);
const catalogB = await one(
  `insert into service_catalog_items
    (organization_id, shop_id, name, description, service_category, pricing_type, unit_price_xof)
   values ($1,$2,'Chemise','Lavage + repassage','pressing','unit',1500) returning id`,
  [orgB, shopB]
);
const orderBRow = await q(
  `select (private.create_order_internal(
    "p_shop_id" := $1,
    "p_customer_id" := $2,
    "p_lines" := $3::jsonb,
    "p_promised_at" := now() + interval '2 days',
    "p_idempotency_key" := 'cross-shop-order-0001',
    "p_actor_type" := 'staff',
    "p_actor_user_id" := $4
  )).id as id`,
  [shopB, custB, JSON.stringify([{ catalogItemId: catalogB, quantity: 1, serviceType: 'Lavage + repassage' }]), otherManager]
);
const orderBId = orderBRow[0]?.id;
await q('reset role');
const taskB = await one(
  `insert into logistics_tasks (
    organization_id, shop_id, kind, status, customer_id, customer_name_snapshot,
    customer_phone_snapshot, address, scheduled_date, time_slot, order_id
  ) values ($1,$2,'delivery','scheduled',$3,'Koffi B','+2250700000009','Plateau',$4,'14:00-16:00',$5)
  returning id`,
  [orgB, shopB, custB, futureDate, orderBId]
);
await asUser(courier);
eq('coursier boutique A ne voit pas la mission boutique B',
  Number(await one('select count(*) from logistics_tasks where id = $1', [taskB])), 0);
await attempt('coursier boutique A ne démarre pas la mission boutique B (42501)',
  () => rpc('start_order_delivery', { p_task_id: taskB }), '42501');
await attempt('coursier boutique A ne signale pas d’incident sur la mission B (42501)',
  () => rpc('fail_order_delivery', { p_task_id: taskB, p_reason: 'customer_absent' }), '42501');
await attempt('coursier boutique A ne confirme pas la remise de la mission B (42501)',
  () => rpc('complete_order_delivery', {
    p_task_id: taskB, p_payment_method: 'especes',
    p_recipient_name: 'Koffi B', p_delivery_code: 'BB-0001',
  }), '42501');
await attempt('coursier boutique A n’affecte pas un coursier boutique B (42501)',
  () => rpc('assign_delivery_task', { p_task_id: taskB, p_employee_id: employee }), '42501');

await admin();
console.log(`\n${passed} réussites, ${failed} échecs.`);
process.exit(failed === 0 ? 0 : 1);
