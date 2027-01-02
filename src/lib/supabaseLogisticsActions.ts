import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Tables } from './database.types';
import { supabase } from './supabase';
import type {
  LogisticsIssueReason,
  LogisticsTask,
  LogisticsTaskKind,
  LogisticsTaskStatus,
  LogisticsTimeSlot,
  PaymentMethod,
} from '../types';

type Client = SupabaseClient<Database>;
type TaskRow = Tables<'logistics_tasks'>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Une mission est « serveur » si son identifiant est celui de logistics_tasks. */
export const isServerLogisticsTaskId = (id: string): boolean => UUID_PATTERN.test(id);

const STATUSES: readonly LogisticsTaskStatus[] = ['scheduled', 'en_route', 'completed', 'failed', 'cancelled'];
const KINDS: readonly LogisticsTaskKind[] = ['pickup', 'delivery'];
const ISSUE_REASONS: readonly LogisticsIssueReason[] = [
  'customer_absent', 'customer_unreachable', 'address_issue', 'payment_unavailable', 'customer_request', 'other',
];
const PAYMENT_METHODS: readonly PaymentMethod[] = ['especes', 'wave', 'momo', 'om'];

const requireClient = (client?: Client | null): Client => {
  const resolved = client ?? supabase;
  if (!resolved) throw new Error('Supabase n’est pas configuré dans cet environnement.');
  return resolved;
};

/**
 * Convertit une ligne serveur en mission locale. Les champs qui n'existent
 * que sur l'appareil (code de remise, preuve, point GPS) sont conservés par
 * mergeRemoteLogisticsTask, jamais écrasés.
 */
export function remoteRowToLogisticsTask(row: TaskRow): LogisticsTask {
  if (!STATUSES.includes(row.status as LogisticsTaskStatus)) {
    throw new Error(`Statut de tournée inconnu : ${row.status}`);
  }
  if (!KINDS.includes(row.kind as LogisticsTaskKind)) {
    throw new Error(`Type de tournée inconnu : ${row.kind}`);
  }
  const issueReason = row.issue_reason && ISSUE_REASONS.includes(row.issue_reason as LogisticsIssueReason)
    ? (row.issue_reason as LogisticsIssueReason)
    : undefined;
  const paymentMethod = row.collected_payment_method && PAYMENT_METHODS.includes(row.collected_payment_method as PaymentMethod)
    ? (row.collected_payment_method as PaymentMethod)
    : undefined;
  return {
    id: row.id,
    kind: row.kind as LogisticsTaskKind,
    status: row.status as LogisticsTaskStatus,
    customerId: row.customer_id,
    customerName: row.customer_name_snapshot,
    customerPhone: row.customer_phone_snapshot,
    address: row.address,
    addressDetails: row.address_details ?? undefined,
    scheduledDate: row.scheduled_date,
    timeSlot: row.time_slot as LogisticsTimeSlot,
    assignedEmployeeId: row.assigned_employee_id ?? undefined,
    assignedEmployeeName: row.assigned_employee_name_snapshot ?? undefined,
    orderId: row.order_id ?? undefined,
    orderTicketNumber: row.order_ticket_label_snapshot ?? undefined,
    fee: Number(row.fee_xof),
    estimatedBags: row.estimated_bags ?? undefined,
    collectedBags: row.collected_bags ?? undefined,
    instructions: row.instructions ?? undefined,
    issueReason,
    issueNotes: row.issue_notes ?? undefined,
    startedAt: row.started_at ?? undefined,
    completedAt: row.completed_at ?? undefined,
    arrivedAt: row.arrived_at ?? undefined,
    collectedAmount: row.collected_amount_xof === null ? undefined : Number(row.collected_amount_xof),
    collectedPaymentMethod: paymentMethod,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Applique la version serveur tout en gardant les champs locaux (preuve, code, point GPS). */
export function mergeRemoteLogisticsTask(local: LogisticsTask | undefined, remote: LogisticsTask): LogisticsTask {
  if (!local) return remote;
  return {
    ...remote,
    deliveryCode: local.deliveryCode,
    proof: local.proof,
    destination: local.destination,
  };
}

const rpcTask = async (
  client: Client,
  name: keyof Database['public']['Functions'],
  args: Record<string, unknown>
): Promise<LogisticsTask> => {
  const { data, error } = await (client.rpc as unknown as (
    fn: string,
    params: Record<string, unknown>
  ) => Promise<{ data: TaskRow | null; error: { message: string } | null }>)(name as string, args);
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Le serveur n’a renvoyé aucune tournée.');
  return remoteRowToLogisticsTask(data);
};

/** Affectation d'un coursier (personnel de la boutique). */
export const assignPickupTaskRemote = (taskId: string, employeeId: string, client?: Client | null) =>
  rpcTask(requireClient(client), 'assign_pickup_task', { p_task_id: taskId, p_employee_id: employeeId });

/** Départ : programmée → en route. */
export const courierStartPickupRemote = (taskId: string, client?: Client | null) =>
  rpcTask(requireClient(client), 'courier_start_pickup', { p_task_id: taskId });

/** Arrivée sur place (ne change pas le statut). */
export const courierMarkPickupArrivedRemote = (taskId: string, client?: Client | null) =>
  rpcTask(requireClient(client), 'courier_mark_pickup_arrived', { p_task_id: taskId });

/** Collecte confirmée avec le nombre réel de sacs. */
export const courierCompletePickupRemote = (taskId: string, collectedBags: number | undefined, client?: Client | null) =>
  rpcTask(requireClient(client), 'courier_complete_pickup', {
    p_task_id: taskId,
    p_collected_bags: collectedBags ?? null,
  });

export interface PickupIntakeRecord {
  id: string;
  taskId: string;
  collectedBags: number | null;
  countedBags: number;
  anomalyNote: string | null;
  receivedAt: string;
}

/**
 * Relit la réception d'une mission (ou null). La RLS limite la lecture au
 * personnel de la boutique ; l'appelant doit ignorer une erreur réseau sans
 * supposer qu'il n'y a pas de réception.
 */
export const fetchPickupIntakeRemote = async (
  taskId: string,
  client?: Client | null
): Promise<PickupIntakeRecord | null> => {
  const { data, error } = await requireClient(client)
    .from('pickup_intakes')
    .select('id, task_id, collected_bags, counted_bags, anomaly_note, received_at')
    .eq('task_id', taskId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return {
    id: data.id,
    taskId: data.task_id,
    collectedBags: data.collected_bags,
    countedBags: data.counted_bags,
    anomalyNote: data.anomaly_note,
    receivedAt: data.received_at,
  };
};

/**
 * Réception physique au pressing : comptage du linge collecté. Distincte de la
 * collecte. Le serveur refuse un écart sans note et un second comptage différent.
 */
export const recordPickupIntakeRemote = async (
  taskId: string,
  countedBags: number,
  anomalyNote: string | undefined,
  client?: Client | null
): Promise<PickupIntakeRecord> => {
  const { data, error } = await requireClient(client).rpc('record_pickup_intake', {
    p_task_id: taskId,
    p_counted_bags: countedBags,
    p_anomaly_note: anomalyNote?.trim() ? anomalyNote.trim() : null,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Le serveur n’a renvoyé aucune réception.');
  return {
    id: data.id,
    taskId: data.task_id,
    collectedBags: data.collected_bags,
    countedBags: data.counted_bags,
    anomalyNote: data.anomaly_note,
    receivedAt: data.received_at,
  };
};

/** Incident : client absent, injoignable, etc. */
export const courierFailPickupRemote = (
  taskId: string,
  reason: LogisticsIssueReason,
  notes: string | undefined,
  client?: Client | null
) =>
  rpcTask(requireClient(client), 'courier_fail_pickup', {
    p_task_id: taskId,
    p_reason: reason,
    p_notes: notes?.trim() || null,
  });

/**
 * Missions de ramassage et de livraison visibles par la session (RLS) :
 * le personnel voit toute la boutique, le coursier seulement ses missions
 * assignées. Une ligne inconnue lève une erreur : on n'affiche jamais une
 * mission tronquée.
 */
export async function listRemoteLogisticsTasks(
  shopId: string,
  client?: Client | null
): Promise<LogisticsTask[]> {
  const resolved = requireClient(client);
  const { data, error } = await resolved
    .from('logistics_tasks')
    .select('*')
    .eq('shop_id', shopId)
    .order('scheduled_date', { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);
  const tasks = (data ?? []).map(remoteRowToLogisticsTask);
  const deliveredTaskIds = tasks
    .filter((task) => task.kind === 'delivery' && task.status === 'completed')
    .map((task) => task.id);
  if (deliveredTaskIds.length === 0) return tasks;

  // Preuve de remise enregistrée côté serveur (delivery_requests), affichée
  // dans la fiche de preuve sans jamais être reconstruite localement.
  const { data: proofs, error: proofError } = await resolved
    .from('delivery_requests')
    .select('task_id, proof_recipient_name, proof_code, proof_notes, proof_recorded_at')
    .in('task_id', deliveredTaskIds);
  if (proofError) throw new Error(proofError.message);
  const byTask = new Map(
    (proofs ?? []).map((proof) => [proof.task_id as string, proof])
  );
  return tasks.map((task) => {
    const proof = byTask.get(task.id);
    if (!proof?.proof_recorded_at) return task;
    return {
      ...task,
      proof: {
        receiverName: proof.proof_recipient_name ?? undefined,
        codeEntered: proof.proof_code ?? undefined,
        note: proof.proof_notes ?? undefined,
        capturedAt: proof.proof_recorded_at,
      },
    };
  });
}

export const listRemotePickupTasks = listRemoteLogisticsTasks;

/** Affectation d'un coursier à une mission de livraison programmée. */
export const assignDeliveryTaskRemote = (
  taskId: string,
  employeeId: string,
  client?: Client | null
) =>
  rpcTask(requireClient(client), 'assign_delivery_task', {
    p_task_id: taskId,
    p_employee_id: employeeId,
  });

/** Départ de la livraison (programmée → en route). */
export const startOrderDeliveryRemote = (taskId: string, client?: Client | null) =>
  rpcTask(requireClient(client), 'start_order_delivery', { p_task_id: taskId });

/** Incident de livraison : la commande reste prête au pressing. */
export const failOrderDeliveryRemote = (
  taskId: string,
  reason: LogisticsIssueReason,
  notes: string | undefined,
  client?: Client | null
) =>
  rpcTask(requireClient(client), 'fail_order_delivery', {
    p_task_id: taskId,
    p_reason: reason,
    p_notes: notes?.trim() || null,
  });

/** Remise à domicile avec preuve et encaissement idempotent du solde. */
export const completeOrderDeliveryRemote = (
  input: {
    taskId: string;
    paymentMethod: PaymentMethod;
    externalReference?: string;
    recipientName: string;
    deliveryCode: string;
    proofNotes?: string;
  },
  client?: Client | null
) =>
  rpcTask(requireClient(client), 'complete_order_delivery', {
    p_task_id: input.taskId,
    p_payment_method: input.paymentMethod,
    p_external_reference: input.externalReference?.trim() || null,
    p_recipient_name: input.recipientName,
    p_delivery_code: input.deliveryCode,
    p_proof_notes: input.proofNotes?.trim() || null,
  });

export interface RemotePickupScheduleInput {
  address: string;
  addressDetails?: string;
  scheduledDate: string;
  timeSlot: LogisticsTimeSlot;
  estimatedBags?: number;
  instructions?: string;
  /** Coursier choisi ; absent = conserver l'affectation actuelle. */
  employeeId?: string;
}

/** Reprogrammation par le personnel (adresse, date, créneau, sacs, consignes, coursier). */
export const reschedulePickupTaskRemote = (
  taskId: string,
  data: RemotePickupScheduleInput,
  client?: Client | null
) =>
  rpcTask(requireClient(client), 'reschedule_pickup_task', {
    p_task_id: taskId,
    p_address: data.address,
    p_address_details: data.addressDetails?.trim() || null,
    p_scheduled_date: data.scheduledDate,
    p_time_slot: data.timeSlot,
    p_estimated_bags: data.estimatedBags ?? null,
    p_instructions: data.instructions?.trim() || null,
    p_employee_id: data.employeeId ?? null,
  });

/** Annulation par le personnel (tournée programmée ou en échec uniquement). */
export const cancelPickupTaskRemote = (
  taskId: string,
  reason: LogisticsIssueReason,
  notes: string | undefined,
  client?: Client | null
) =>
  rpcTask(requireClient(client), 'cancel_pickup_task', {
    p_task_id: taskId,
    p_reason: reason,
    p_notes: notes?.trim() || null,
  });
