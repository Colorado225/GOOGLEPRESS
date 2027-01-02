import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json, Tables } from './database.types';
import { supabase } from './supabase';
import type {
  PickupIntakeDetail,
  PickupIntakeLineInput,
  PickupIntakeLineRecord,
  PickupIntakeStatus,
} from './pickupIntake';

type Client = SupabaseClient<Database>;
type IntakeRow = Tables<'pickup_intakes'>;
type LineRow = Tables<'pickup_intake_lines'>;

const requireClient = (client?: Client | null): Client => {
  const resolved = client ?? supabase;
  if (!resolved) throw new Error('Supabase n’est pas configuré dans cet environnement.');
  return resolved;
};

const INTAKE_STATUSES: readonly PickupIntakeStatus[] = [
  'received', 'verifying', 'verified', 'quote_pending', 'converted', 'cancelled',
];

const toLineRecord = (row: LineRow): PickupIntakeLineRecord => {
  const discrepancy = row.discrepancy_type;
  return {
    id: row.id,
    intake_id: row.intake_id,
    line_index: row.line_index,
    declared_catalog_item_id: row.declared_catalog_item_id,
    catalog_item_id: row.catalog_item_id,
    declared_name: row.declared_name,
    name: row.name,
    declared_service_label: row.declared_service_label,
    service_label: row.service_label,
    declared_quantity: row.declared_quantity,
    received_quantity: Number(row.received_quantity),
    unit_price_xof: row.unit_price_xof,
    subtotal_xof: row.subtotal_xof,
    price_certain: row.price_certain,
    discrepancy_type: (
      ['none', 'quantity_diff', 'item_missing', 'item_added', 'treatment_changed'].includes(discrepancy)
        ? discrepancy
        : 'none'
    ) as PickupIntakeLineRecord['discrepancy_type'],
    note: row.note,
  };
};

const toIntakeDetail = (row: IntakeRow, lines: LineRow[]): PickupIntakeDetail => ({
  id: row.id,
  taskId: row.task_id,
  collectedBags: row.collected_bags,
  countedBags: row.counted_bags,
  anomalyNote: row.anomaly_note,
  status: INTAKE_STATUSES.includes(row.status as PickupIntakeStatus)
    ? (row.status as PickupIntakeStatus)
    : 'received',
  quoteTotalXof: row.quote_total_xof,
  quoteApprovedAt: row.quote_approved_at,
  orderId: row.order_id,
  receivedAt: row.received_at,
  lines: lines.map(toLineRecord),
});

/** Relit la réception et ses lignes détaillées pour une mission de collecte. */
export async function fetchPickupIntakeDetailRemote(
  taskId: string,
  client?: Client | null
): Promise<PickupIntakeDetail | null> {
  const resolved = requireClient(client);
  const { data: intake, error: intakeError } = await resolved
    .from('pickup_intakes')
    .select('*')
    .eq('task_id', taskId)
    .maybeSingle();
  if (intakeError) throw new Error(intakeError.message);
  if (!intake) return null;

  const { data: lines, error: linesError } = await resolved
    .from('pickup_intake_lines')
    .select('*')
    .eq('intake_id', intake.id)
    .order('line_index', { ascending: true });
  if (linesError) throw new Error(linesError.message);
  return toIntakeDetail(intake, lines ?? []);
}

/** Demande de ramassage liée à une mission serveur (déclaration figée + devis). */
export async function fetchPickupRequestForTaskRemote(
  taskId: string,
  client?: Client | null
): Promise<Tables<'pickup_requests'> | null> {
  const { data, error } = await requireClient(client)
    .from('pickup_requests')
    .select('*')
    .eq('converted_task_id', taskId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

/** Enregistre le contrôle article par article (prix recalculés côté serveur). */
export async function recordPickupIntakeLinesRemote(
  intakeId: string,
  lines: readonly PickupIntakeLineInput[],
  client?: Client | null
): Promise<PickupIntakeDetail | null> {
  const { data, error } = await requireClient(client).rpc('record_pickup_intake_lines', {
    p_intake_id: intakeId,
    p_lines: lines as unknown as Json,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Le serveur n’a renvoyé aucune réception.');
  return fetchPickupIntakeDetailRemote(data.task_id, client);
}

/** Décision du client sur un devis corrigé. */
export async function approvePickupQuoteRemote(
  intakeId: string,
  accept: boolean,
  client?: Client | null
): Promise<PickupIntakeDetail | null> {
  const { data, error } = await requireClient(client).rpc('approve_pickup_quote', {
    p_intake_id: intakeId,
    p_accept: accept,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Le serveur n’a renvoyé aucune réception.');
  return fetchPickupIntakeDetailRemote(data.task_id, client);
}

/** Crée la commande définitive et le ticket officiel depuis une réception validée. */
export async function createOrderFromPickupIntakeRemote(
  intakeId: string,
  client?: Client | null
): Promise<Tables<'orders'>> {
  const { data, error } = await requireClient(client).rpc('create_order_from_pickup_intake', {
    p_intake_id: intakeId,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Le serveur n’a renvoyé aucune commande.');
  return data;
}

/** Documents de ticket officiel émis pour les commandes du client connecté. */
export async function listMyOrderTicketDocumentsRemote(
  client?: Client | null
): Promise<Tables<'order_ticket_documents'>[]> {
  const { data, error } = await requireClient(client)
    .from('order_ticket_documents')
    .select('*')
    .order('issued_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return data ?? [];
}
