import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Database, Tables } from './database.types';

type Client = SupabaseClient<Database>;

export type RemoteOrderLineOperation = Tables<'order_line_operations'>;
export type RemoteDeliveryRequest = Tables<'delivery_requests'>;

export type OrderOperationCode =
  | 'washing'
  | 'dry_cleaning'
  | 'ironing'
  | 'finishing'
  | 'quality_control';

export const ORDER_OPERATION_LABELS: Record<OrderOperationCode, string> = {
  washing: 'Lavage',
  dry_cleaning: 'Nettoyage à sec',
  ironing: 'Repassage',
  finishing: 'Finition',
  quality_control: 'Contrôle qualité',
};

export const isOrderOperationCode = (value: unknown): value is OrderOperationCode =>
  value === 'washing' ||
  value === 'dry_cleaning' ||
  value === 'ironing' ||
  value === 'finishing' ||
  value === 'quality_control';

const requireClient = (client?: Client | null): Client => {
  const resolved = client ?? supabase;
  if (!resolved) throw new Error('Supabase n’est pas configuré dans cet environnement.');
  return resolved;
};

async function rpcRow<T>(client: Client, fn: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await (client.rpc as unknown as (
    name: string,
    args: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>)(fn, params);
  if (error) throw new Error(error.message);
  if (data === null || data === undefined) throw new Error('Le serveur n’a renvoyé aucune confirmation.');
  return data as T;
}

/** Circuit d'opérations d'une commande, dans l'ordre d'exécution par article. */
export async function listOrderLineOperations(
  orderId: string,
  client?: Client | null
): Promise<RemoteOrderLineOperation[]> {
  const resolved = requireClient(client);
  const { data, error } = await resolved
    .from('order_line_operations')
    .select('*')
    .eq('order_id', orderId)
    .order('line_index', { ascending: true })
    .order('step_order', { ascending: true })
    .limit(1600);
  if (error) throw new Error(error.message);
  return (data ?? []) as RemoteOrderLineOperation[];
}

/** Demandes de livraison visibles pour la session (RLS). */
export async function listDeliveryRequests(
  client?: Client | null
): Promise<RemoteDeliveryRequest[]> {
  const resolved = requireClient(client);
  const { data, error } = await resolved
    .from('delivery_requests')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as RemoteDeliveryRequest[];
}

/** Valide l'opération suivante d'un article ; le serveur dérive le statut global. */
export const completeOrderLineOperationRemote = (
  orderId: string,
  lineIndex: number,
  operation: OrderOperationCode,
  client?: Client | null
) =>
  rpcRow<RemoteOrderLineOperation>(
    requireClient(client),
    'complete_order_line_operation',
    { p_order_id: orderId, p_line_index: lineIndex, p_operation: operation }
  );

/** Le client choisit le retrait au comptoir pour une commande prête. */
export const chooseCounterPickupRemote = (orderId: string, client?: Client | null) =>
  rpcRow<Tables<'orders'>>(requireClient(client), 'choose_counter_pickup', {
    p_order_id: orderId,
  });

export interface RemoteOrderDeliveryInput {
  orderId: string;
  address: string;
  addressDetails?: string;
  date: string;
  timeSlot: string;
  note?: string;
}

/** Le client demande la livraison d'une commande prête (crée la mission atomiquement). */
export const requestOrderDeliveryRemote = (
  input: RemoteOrderDeliveryInput,
  client?: Client | null
) =>
  rpcRow<RemoteDeliveryRequest>(requireClient(client), 'request_order_delivery', {
    p_order_id: input.orderId,
    p_address: input.address,
    p_address_details: input.addressDetails?.trim() || null,
    p_date: input.date,
    p_time_slot: input.timeSlot,
    p_note: input.note?.trim() || null,
  });

/** Circuit de traitement configurable par prestation du catalogue (gérant). */
export const configureCatalogOperationsRemote = (
  catalogItemId: string,
  operations: OrderOperationCode[] | null,
  client?: Client | null
) =>
  rpcRow<Tables<'service_catalog_items'>>(
    requireClient(client),
    'configure_catalog_operations',
    { p_catalog_item_id: catalogItemId, p_operations: operations }
  );
