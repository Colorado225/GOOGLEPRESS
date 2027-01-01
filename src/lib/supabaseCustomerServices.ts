import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Tables } from './database.types';
import { supabase } from './supabase';
import type { LogisticsTimeSlot } from '../types';

type Client = SupabaseClient<Database>;

export type RemotePickupRequest = Omit<Tables<'pickup_requests'>, 'requested_time_slot'> & {
  requested_time_slot: LogisticsTimeSlot;
};

export interface CreateMyPickupRequestInput {
  shopId: string;
  customerId: string;
  address: string;
  addressDetails?: string | null;
  requestedDate: string;
  requestedTimeSlot: LogisticsTimeSlot;
  estimatedBags?: number | null;
  instructions?: string | null;
  idempotencyKey?: string | null;
}

const TIME_SLOTS = new Set<string>([
  '08:00-10:00',
  '10:00-12:00',
  '14:00-16:00',
  '16:00-18:00',
  '18:00-20:00',
]);

const requireSupabaseClient = (client?: Client | null): Client => {
  const resolved = client ?? supabase;
  if (!resolved) {
    throw new Error('Supabase n’est pas configuré dans cet environnement.');
  }
  return resolved;
};

const normalizePickupRequest = (
  row: Tables<'pickup_requests'>
): RemotePickupRequest | null =>
  TIME_SLOTS.has(row.requested_time_slot)
    ? { ...row, requested_time_slot: row.requested_time_slot as LogisticsTimeSlot }
    : null;

/**
 * Demande de ramassage à domicile depuis l'espace client. Les coordonnées de
 * contact sont relues depuis la fiche CRM liée côté serveur, jamais saisies
 * librement par le navigateur.
 */
export async function createMyPickupRequest(
  input: CreateMyPickupRequestInput,
  client?: Client | null
): Promise<RemotePickupRequest> {
  const resolved = requireSupabaseClient(client);
  const { data, error } = await resolved.rpc('create_my_pickup_request', {
    p_shop_id: input.shopId,
    p_customer_id: input.customerId,
    p_address: input.address.trim(),
    p_address_details: input.addressDetails?.trim() || null,
    p_requested_date: input.requestedDate,
    p_requested_time_slot: input.requestedTimeSlot,
    p_estimated_bags: input.estimatedBags ?? null,
    p_instructions: input.instructions?.trim() || null,
    p_idempotency_key: input.idempotencyKey?.trim() || null,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('La demande de ramassage n’a renvoyé aucun résultat.');
  const normalized = normalizePickupRequest(data);
  if (!normalized) throw new Error('La demande renvoyée par Supabase est invalide.');
  return normalized;
}

/** Demandes du client connecté (RLS : ses seules fiches liées). */
export async function listMyPickupRequests(
  options: { customerId?: string | null; shopId?: string | null; limit?: number } = {},
  client?: Client | null
): Promise<RemotePickupRequest[]> {
  const resolved = requireSupabaseClient(client);
  let query = resolved
    .from('pickup_requests')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(options.limit ?? 20);
  if (options.customerId) query = query.eq('customer_id', options.customerId);
  if (options.shopId) query = query.eq('shop_id', options.shopId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map(normalizePickupRequest)
    .filter((row): row is RemotePickupRequest => row !== null);
}

/** Demandes reçues par une agence, pour l'écran Tournées du personnel. */
export async function listShopPickupRequests(
  shopId: string,
  client?: Client | null
): Promise<RemotePickupRequest[]> {
  return listMyPickupRequests({ shopId, limit: 50 }, client);
}

export async function cancelMyPickupRequest(
  requestId: string,
  client?: Client | null
): Promise<RemotePickupRequest> {
  const resolved = requireSupabaseClient(client);
  const { data, error } = await resolved.rpc('cancel_my_pickup_request', {
    p_request_id: requestId,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('L’annulation n’a renvoyé aucun résultat.');
  const normalized = normalizePickupRequest(data);
  if (!normalized) throw new Error('La demande renvoyée par Supabase est invalide.');
  return normalized;
}

export type PickupRequestReviewStatus = 'confirmed' | 'rejected' | 'cancelled';

/** Confirmation/refus comptoir d'une demande de ramassage en ligne. */
export async function reviewShopPickupRequest(
  input: {
    requestId: string;
    status: PickupRequestReviewStatus;
    staffNotes?: string | null;
  },
  client?: Client | null
): Promise<RemotePickupRequest> {
  const resolved = requireSupabaseClient(client);
  const { data, error } = await resolved.rpc('review_pickup_request', {
    p_request_id: input.requestId,
    p_target_status: input.status,
    p_staff_notes: input.staffNotes?.trim() || null,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('La décision sur la demande n’a renvoyé aucun résultat.');
  const normalized = normalizePickupRequest(data);
  if (!normalized) throw new Error('La demande renvoyée par Supabase est invalide.');
  return normalized;
}
