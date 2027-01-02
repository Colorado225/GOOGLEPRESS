import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json, Tables } from './database.types';
import { supabase } from './supabase';
import type { CreateRemoteOrderLineInput } from './supabaseOrders';
import {
  appendExactPositionToAddress,
  normalizeGeoPoint,
  normalizePickupLocation,
} from './geo';
import type { GeoPoint, LogisticsTimeSlot, PickupLocation } from '../types';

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
  /**
   * Position GPS ponctuelle du client (relevée après action explicite).
   * Transmise dans les champs dédiés de la demande ; l'adresse texte
   * reste indépendante. Absente = demande manuelle classique.
   */
  location?: PickupLocation | null;
}

/**
 * Point GPS d'une demande reçue, prêt pour la tâche de tournée.
 * `undefined` quand la demande n'a pas de coordonnées exploitables
 * (ancienne demande, saisie manuelle, relevé incohérent) : la tournée
 * retombe alors proprement sur l'adresse texte.
 */
export const pickupRequestGeoPoint = (
  request: RemotePickupRequest,
): GeoPoint | undefined =>
  normalizeGeoPoint({
    lat: request.location_latitude,
    lng: request.location_longitude,
    accuracyM: request.location_accuracy_m ?? undefined,
    source: request.location_source === 'device' ? 'device' : 'manual',
    recordedAt: request.location_recorded_at ?? '',
  });

/** La migration GPS n'est pas encore appliquée sur cet environnement. */
const isMissingRpcFunctionError = (error: {
  code?: string;
  message?: string;
} | null): boolean =>
  !!error &&
  (error.code === 'PGRST202' ||
    /could not find the function|does not exist/i.test(error.message ?? ''));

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
  // Les types générés ne décrivent que la surcharge étendue (14 paramètres,
  // tous requis) : les deux appels passent donc par un cast d'argument local.
  const callPickupRpc = (args: Record<string, unknown>) =>
    resolved.rpc('create_my_pickup_request', args as never) as unknown as Promise<{
      data: Tables<'pickup_requests'> | null;
      error: { code?: string; message: string } | null;
    }>;

  const baseArgs: Record<string, unknown> = {
    p_shop_id: input.shopId,
    p_customer_id: input.customerId,
    p_address: input.address.trim(),
    p_address_details: input.addressDetails?.trim() || null,
    p_requested_date: input.requestedDate,
    p_requested_time_slot: input.requestedTimeSlot,
    p_estimated_bags: input.estimatedBags ?? null,
    p_instructions: input.instructions?.trim() || null,
    p_idempotency_key: input.idempotencyKey?.trim() || null,
  };

  const location = normalizePickupLocation(input.location ?? null);

  if (location) {
    const structured = await callPickupRpc({
      ...baseArgs,
      p_location_latitude: location.latitude,
      p_location_longitude: location.longitude,
      p_location_accuracy_m: location.accuracyM,
      p_location_source: location.source,
      p_location_recorded_at: location.capturedAt,
    });
    if (!structured.error && structured.data) {
      const normalized = normalizePickupRequest(structured.data);
      if (!normalized) throw new Error('La demande renvoyée par Supabase est invalide.');
      return normalized;
    }
    if (structured.error && !isMissingRpcFunctionError(structured.error)) {
      throw new Error(structured.error.message);
    }
    if (!structured.error && !structured.data) {
      throw new Error('La demande de ramassage n’a renvoyé aucun résultat.');
    }
    // Fonction étendue introuvable : migration GPS pas encore appliquée sur
    // cet environnement. Repli propre sur l'ancien format — les coordonnées
    // sont alors collées à l'adresse texte, comme avant cette évolution —
    // plutôt que de faire échouer la demande du client.
  }

  const { data, error } = await callPickupRpc({
    ...baseArgs,
    p_address: location
      ? appendExactPositionToAddress(input.address, location.latitude, location.longitude)
      : baseArgs.p_address,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('La demande de ramassage n’a renvoyé aucun résultat.');
  const normalized = normalizePickupRequest(data);
  if (!normalized) throw new Error('La demande renvoyée par Supabase est invalide.');
  return normalized;
}

/** Ligne de linge déclarée par photo au comptoir virtuel : aucun prix. */
export interface PickupDeclaredLineInput {
  catalogItemId: string;
  quantity: number;
}

export interface PickupDeclaredItem {
  catalog_item_id: string;
  name: string;
  service_label: string;
  service_category: string;
  quantity: number;
}

export interface CreateMyPickupDeclarationInput extends CreateMyPickupRequestInput {
  items: PickupDeclaredLineInput[];
}

/**
 * Déclaration de ramassage SANS prix (migration 20261101100000, non appliquée
 * tant que l'opérateur ne l'a pas validée). Le client indique les vêtements
 * par photo et le type de prestation ; le pressing vérifie la demande puis
 * envoie le reçu par la messagerie interne. Aucune commande n'est créée ici.
 */
export async function createMyPickupDeclaration(
  input: CreateMyPickupDeclarationInput,
  client?: Client | null
): Promise<RemotePickupRequest> {
  const resolved = requireSupabaseClient(client);
  const idempotencyKey = input.idempotencyKey?.trim() ?? '';
  if (idempotencyKey.length < 8 || idempotencyKey.length > 120) {
    throw new Error('Clé d’idempotence requise (8 à 120 caractères).');
  }
  if (!input.items || input.items.length === 0) {
    throw new Error('Sélectionnez au moins un vêtement pour le ramassage.');
  }

  const location = normalizePickupLocation(input.location ?? null);
  const items = input.items.map((item) => ({
    catalog_item_id: item.catalogItemId,
    quantity: item.quantity,
  })) as unknown as Json;

  const { data, error } = await (
    resolved as unknown as {
      rpc: (
        fn: string,
        args: Record<string, unknown>
      ) => Promise<{ data: Tables<'pickup_requests'> | null; error: { message: string } | null }>;
    }
  ).rpc('create_my_pickup_declaration', {
    p_shop_id: input.shopId,
    p_customer_id: input.customerId,
    p_items: items,
    p_address: input.address.trim(),
    p_address_details: input.addressDetails?.trim() || null,
    p_requested_date: input.requestedDate,
    p_requested_time_slot: input.requestedTimeSlot,
    p_estimated_bags: input.estimatedBags ?? null,
    p_instructions: input.instructions?.trim() || null,
    p_idempotency_key: idempotencyKey,
    p_location_latitude: location?.latitude ?? null,
    p_location_longitude: location?.longitude ?? null,
    p_location_accuracy_m: location?.accuracyM ?? null,
    p_location_source: location?.source ?? null,
    p_location_recorded_at: location?.capturedAt ?? null,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Réponse de demande de ramassage invalide.');
  return data as RemotePickupRequest;
}

/** Lignes déclarées d'une demande (sans prix), lues depuis `declared_items`. */
export const readPickupDeclaredItems = (request: object): PickupDeclaredItem[] => {
  // `declared_items` n'est pas encore dans les types générés (migration non appliquée).
  const raw = (request as { declared_items?: unknown }).declared_items;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const record = entry as Record<string, unknown>;
    return [
      {
        catalog_item_id: String(record.catalog_item_id ?? ''),
        name: String(record.name ?? 'Vêtement'),
        service_label: String(record.service_label ?? 'Prestation'),
        service_category: String(record.service_category ?? ''),
        quantity: Number(record.quantity ?? 0),
      },
    ];
  });
};

export type PickupTimelineStepId = 'sent' | 'confirmed' | 'preparing' | 'ready';

export interface PickupTimelineStep {
  id: PickupTimelineStepId;
  label: string;
  state: 'done' | 'current' | 'upcoming';
}

const ORDER_STATUS_RANK: Record<string, number> = {
  received: 1,
  washing: 2,
  ironing: 3,
  ready: 4,
  delivered: 5,
};

/**
 * Frise de suivi d'une demande de ramassage côté client, dérivée du statut
 * de la demande et de celui de la commande déclarée liée (lu sous RLS).
 * La commande est créée « réceptionnée » dès l'envoi ; sa progression
 * (lavage, prête, livrée) fait avancer les dernières étapes. Aucune étape
 * n'est inventée : sans commande liée, le suivi s'arrête à la confirmation.
 */
export function getPickupTimelineSteps(
  request: Pick<RemotePickupRequest, 'status'>,
  orderStatus?: string | null,
): PickupTimelineStep[] {
  const terminal = request.status === 'rejected' || request.status === 'cancelled';
  const rank = orderStatus ? ORDER_STATUS_RANK[orderStatus] ?? 0 : 0;
  const done: Record<PickupTimelineStepId, boolean> = {
    sent: true,
    confirmed: request.status === 'confirmed' || request.status === 'converted',
    preparing: rank >= 2,
    ready: rank >= 4,
  };
  const labels: Record<PickupTimelineStepId, string> = {
    sent: 'Demande envoyée',
    confirmed: 'Confirmée par le pressing',
    preparing: 'Linge récupéré · en préparation',
    ready: 'Prêt / livré',
  };
  const ids: PickupTimelineStepId[] = ['sent', 'confirmed', 'preparing', 'ready'];
  let currentAssigned = false;
  return ids.map((id) => {
    if (done[id]) return { id, label: labels[id], state: 'done' as const };
    if (!terminal && !currentAssigned) {
      currentAssigned = true;
      return { id, label: labels[id], state: 'current' as const };
    }
    return { id, label: labels[id], state: 'upcoming' as const };
  });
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

export type PickupRequestReviewStatus = 'needs_info' | 'rejected' | 'cancelled';

/**
 * Confirmation atomique : la demande passe à « confirmed » et la mission de
 * ramassage est créée dans la même transaction (RPC accept_pickup_request).
 * `converted_task_id` désigne la mission serveur.
 */
export async function acceptShopPickupRequest(
  input: { requestId: string; staffNotes?: string | null },
  client?: Client | null
): Promise<RemotePickupRequest> {
  const resolved = requireSupabaseClient(client);
  const { data, error } = await resolved.rpc('accept_pickup_request', {
    p_request_id: input.requestId,
    p_staff_notes: input.staffNotes?.trim() || null,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('La confirmation n’a renvoyé aucun résultat.');
  const normalized = normalizePickupRequest(data);
  if (!normalized) throw new Error('La demande renvoyée par Supabase est invalide.');
  return normalized;
}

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
