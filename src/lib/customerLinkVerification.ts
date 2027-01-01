import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from './database.types';
import {
  CUSTOMER_INVITATION_QUERY_PARAM,
  CUSTOMER_REGISTER_PATH,
  buildCustomerPathWithPressing,
  normalizeInvitationToken,
  normalizePhoneToE164,
  normalizePressingSlug,
} from './customerAuth';
import type { StaffRole } from './staffAccess';
import { supabase } from './supabase';

type Client = SupabaseClient<Database>;

export type CustomerLinkRequestStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export type VerificationMethod = 'in_person' | 'phone_call';

export type RejectionReasonCode =
  | 'no_matching_customer'
  | 'phone_mismatch'
  | 'identity_not_confirmed'
  | 'duplicate_request'
  | 'other';

export interface PublicPressingInfo {
  publicSlug: string;
  shopName: string;
  organizationName: string;
  city: string | null;
}

export interface CustomerLinkRequestItem {
  id: string;
  organizationId: string;
  shopId: string;
  shopName: string;
  shopCity: string | null;
  shopPublicSlug: string | null;
  userId: string;
  submittedName: string;
  submittedEmail: string;
  submittedPhoneE164: string;
  submittedPhoneDisplay: string;
  matchedCustomerId: string | null;
  status: CustomerLinkRequestStatus;
  verificationMethod: VerificationMethod | null;
  verifiedPhoneE164: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReasonCode: RejectionReasonCode | null;
  rejectionMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MyCustomerLinkRequest {
  id: string;
  shopName: string;
  shopCity: string | null;
  shopPublicSlug: string | null;
  organizationName: string;
  submittedName: string;
  submittedEmail: string;
  submittedPhoneE164: string;
  status: CustomerLinkRequestStatus;
  verificationMethod: VerificationMethod | null;
  verifiedPhoneE164: string | null;
  rejectionReasonCode: RejectionReasonCode | null;
  rejectionReasonLabel: string | null;
  rejectionMessage: string | null;
  createdAt: string;
  reviewedAt: string | null;
  notificationStatus: string | null;
  notificationEventKey: string | null;
}

export interface CustomerLinkCandidate {
  id: string;
  fullName: string;
  phoneDisplay: string;
  phoneE164: string | null;
  depositsCount: number;
  exactPhoneMatch: boolean;
  hasActiveLink: boolean;
}

export interface ActiveCustomerLink {
  id: string;
  organizationId: string;
  customerId: string;
  userId: string;
  displayName: string | null;
  email: string;
  verifiedPhoneE164: string;
  verifiedAt: string;
  customerName: string;
  customerPhone: string;
}

export interface SubmitLinkRequestResult {
  id: string;
  shopName: string;
  shopPublicSlug: string;
  organizationName: string;
  status: CustomerLinkRequestStatus;
  alreadyPending: boolean;
  createdAt: string;
}

export interface ApproveLinkRequestResult {
  requestId: string;
  linkId: string;
  customerId: string;
  verifiedPhoneE164: string;
  status: 'approved';
  reviewedAt: string;
  notificationEventKey: string;
}

export interface RejectLinkRequestResult {
  requestId: string;
  status: 'rejected';
  rejectionReasonCode: RejectionReasonCode;
  rejectionReasonLabel: string;
  rejectionMessage: string | null;
  reviewedAt: string;
  notificationEventKey: string;
}

export type CustomerNotificationDeliveryStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed' | 'skipped';

export interface CustomerNotificationItem {
  deliveryId: string;
  outboxId: string;
  eventKey: string;
  eventType: string | null;
  aggregateType: string | null;
  aggregateId: string | null;
  title: string;
  body: string;
  organizationName: string | null;
  shopName: string | null;
  reasonCode: RejectionReasonCode | null;
  reasonLabel: string | null;
  status: CustomerNotificationDeliveryStatus;
  externalPushPending: boolean;
  deliveredAt: string | null;
  readAt: string | null;
  createdAt: string;
}

export const NOTIFICATION_STATUS_LABELS: Record<CustomerNotificationDeliveryStatus, string> = {
  pending: 'En attente de distribution',
  sent: 'Envoyée',
  delivered: 'Reçue dans l’application',
  read: 'Lue',
  failed: 'Échec de distribution',
  skipped: 'Ignorée',
};

export const countUnreadNotifications = (
  notifications: ReadonlyArray<Pick<CustomerNotificationItem, 'status'>>
): number => notifications.filter((item) => item.status !== 'read').length;

export const LINK_REQUEST_STATUS_LABELS: Record<CustomerLinkRequestStatus, string> = {
  pending: 'En attente',
  approved: 'Approuvée',
  rejected: 'Refusée',
  cancelled: 'Annulée',
};

export const VERIFICATION_METHOD_LABELS: Record<VerificationMethod, string> = {
  in_person: 'Vérification en présence du client',
  phone_call: 'Vérification par appel téléphonique sortant',
};

export const VERIFICATION_METHOD_OPTIONS: ReadonlyArray<{
  value: VerificationMethod;
  label: string;
  description: string;
}> = [
  {
    value: 'in_person',
    label: 'En présence du client',
    description: 'Le client est au comptoir et son numéro a été contrôlé directement.',
  },
  {
    value: 'phone_call',
    label: 'Par appel téléphonique sortant',
    description: 'Vous avez rappelé le numéro enregistré sur la fiche CRM et confirmé l’identité.',
  },
];

export const REJECTION_REASON_LABELS: Record<RejectionReasonCode, string> = {
  no_matching_customer: 'Aucune fiche correspondante',
  phone_mismatch: 'Numéro de téléphone différent',
  identity_not_confirmed: 'Identité non confirmée',
  duplicate_request: 'Demande en doublon ou déjà traitée',
  other: 'Autre motif',
};

export const REJECTION_REASON_OPTIONS: ReadonlyArray<{
  value: RejectionReasonCode;
  label: string;
}> = [
  { value: 'no_matching_customer', label: 'Aucune fiche correspondante' },
  { value: 'phone_mismatch', label: 'Numéro de téléphone différent' },
  { value: 'identity_not_confirmed', label: 'Identité non confirmée' },
  { value: 'duplicate_request', label: 'Demande déjà traitée ou doublon' },
  { value: 'other', label: 'Autre motif' },
];

export const canManageCustomerLinkRequests = (
  role: StaffRole | null | undefined
): boolean => role === 'organization_owner' || role === 'shop_manager';

/**
 * Comparaison stricte de numéros E.164 normalisés.
 * Aucun score de similarité, aucune intersection de chiffres, aucun rapprochement partiel.
 */
export const isExactPhoneMatch = (
  declaredPhone: string | null | undefined,
  customerPhone: string | null | undefined
): boolean => {
  const left = declaredPhone ? normalizePhoneToE164(declaredPhone) : null;
  const right = customerPhone ? normalizePhoneToE164(customerPhone) : null;
  if (!left || !right) return false;
  return left === right;
};

export const formatPhoneDisplay = (phoneE164: string | null | undefined): string => {
  if (!phoneE164) return '—';
  const matchIvory = /^\+225(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(phoneE164.trim());
  if (matchIvory) {
    return `${matchIvory[1]} ${matchIvory[2]} ${matchIvory[3]} ${matchIvory[4]} ${matchIvory[5]}`;
  }
  return phoneE164;
};

export const formatRelativeRequestAge = (
  createdAtIso: string,
  now: Date = new Date()
): string => {
  const created = Date.parse(createdAtIso);
  if (!Number.isFinite(created)) return '—';
  const diffMs = Math.max(0, now.getTime() - created);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'À l’instant';
  if (minutes < 60) return `Il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Hier';
  return `Il y a ${days} j`;
};

const requireSupabaseClient = (client?: Client | null): Client => {
  const resolved = client ?? supabase;
  if (!resolved) {
    throw new Error('Supabase n’est pas configuré dans cet environnement.');
  }
  return resolved;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

const asString = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

const asRequestStatus = (value: string): CustomerLinkRequestStatus => {
  if (
    value === 'pending' ||
    value === 'approved' ||
    value === 'rejected' ||
    value === 'cancelled'
  ) {
    return value;
  }
  return 'pending';
};

const asVerificationMethod = (value: string | null): VerificationMethod | null => {
  if (value === 'in_person' || value === 'phone_call') return value;
  return null;
};

const asRejectionReasonCode = (value: string | null): RejectionReasonCode | null => {
  if (
    value === 'no_matching_customer' ||
    value === 'phone_mismatch' ||
    value === 'identity_not_confirmed' ||
    value === 'duplicate_request' ||
    value === 'other'
  ) {
    return value;
  }
  return null;
};

const mapRpcError = (error: unknown, fallback: string): Error => {
  if (error instanceof Error) return error;
  if (isRecord(error) && typeof error.message === 'string' && error.message.trim()) {
    return new Error(error.message.trim());
  }
  return new Error(fallback);
};

export async function lookupPressingByPublicSlug(
  publicSlug: string,
  client?: Client | null
): Promise<PublicPressingInfo | null> {
  const normalized = normalizePressingSlug(publicSlug);
  if (!normalized) return null;
  const resolved = requireSupabaseClient(client);

  const { data, error } = await resolved.rpc('lookup_pressing_by_public_slug', {
    p_public_slug: normalized,
  });

  if (error) throw mapRpcError(error, 'Impossible de rechercher ce pressing.');
  if (!isRecord(data)) return null;

  const slug = asString(data.public_slug);
  const shopName = asString(data.shop_name);
  const organizationName = asString(data.organization_name);
  if (!slug || !shopName || !organizationName) return null;

  return {
    publicSlug: slug,
    shopName,
    organizationName,
    city: asString(data.city),
  };
}

export async function submitCustomerLinkRequest(
  publicSlug: string,
  client?: Client | null
): Promise<SubmitLinkRequestResult> {
  const normalized = normalizePressingSlug(publicSlug);
  if (!normalized) {
    throw new Error('Identifiant de pressing invalide. Vérifiez le lien ou le QR code fourni.');
  }
  const resolved = requireSupabaseClient(client);

  const { data, error } = await resolved.rpc('submit_customer_link_request', {
    p_public_slug: normalized,
  });

  if (error) throw mapRpcError(error, 'Impossible d’envoyer la demande de rattachement.');
  if (!isRecord(data)) throw new Error('Réponse serveur invalide lors de l’envoi de la demande.');

  const id = asString(data.id);
  const shopName = asString(data.shop_name);
  const shopPublicSlug = asString(data.shop_public_slug);
  const organizationName = asString(data.organization_name);
  const status = asString(data.status);
  const createdAt = asString(data.created_at);
  if (!id || !shopName || !shopPublicSlug || !organizationName || !status || !createdAt) {
    throw new Error('Réponse serveur incomplète lors de l’envoi de la demande.');
  }

  return {
    id,
    shopName,
    shopPublicSlug,
    organizationName,
    status: asRequestStatus(status),
    alreadyPending: data.already_pending === true,
    createdAt,
  };
}

export async function cancelCustomerLinkRequest(
  requestId: string,
  client?: Client | null
): Promise<void> {
  const resolved = requireSupabaseClient(client);
  const { error } = await resolved.rpc('cancel_customer_link_request', {
    p_request_id: requestId,
  });
  if (error) throw mapRpcError(error, 'Impossible d’annuler cette demande.');
}

const parseMyRequestRow = (raw: Json): MyCustomerLinkRequest | null => {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id);
  const shopName = asString(raw.shop_name);
  const organizationName = asString(raw.organization_name);
  const submittedName = asString(raw.submitted_name);
  const submittedEmail = asString(raw.submitted_email);
  const submittedPhoneE164 = asString(raw.submitted_phone_e164);
  const status = asString(raw.status);
  const createdAt = asString(raw.created_at);
  if (
    !id ||
    !shopName ||
    !organizationName ||
    !submittedName ||
    !submittedEmail ||
    !submittedPhoneE164 ||
    !status ||
    !createdAt
  ) {
    return null;
  }

  return {
    id,
    shopName,
    shopCity: asString(raw.shop_city),
    shopPublicSlug: asString(raw.shop_public_slug),
    organizationName,
    submittedName,
    submittedEmail,
    submittedPhoneE164,
    status: asRequestStatus(status),
    verificationMethod: asVerificationMethod(asString(raw.verification_method)),
    verifiedPhoneE164: asString(raw.verified_phone_e164),
    rejectionReasonCode: asRejectionReasonCode(asString(raw.rejection_reason_code)),
    rejectionReasonLabel: asString(raw.rejection_reason_label),
    rejectionMessage: asString(raw.rejection_message),
    createdAt,
    reviewedAt: asString(raw.reviewed_at),
    notificationStatus: asString(raw.notification_status),
    notificationEventKey: asString(raw.notification_event_key),
  };
};

export async function listMyCustomerLinkRequests(
  client?: Client | null
): Promise<MyCustomerLinkRequest[]> {
  const resolved = requireSupabaseClient(client);
  const { data, error } = await resolved.rpc('list_my_customer_link_requests');
  if (error) throw mapRpcError(error, 'Impossible de charger vos demandes de rattachement.');
  if (!Array.isArray(data)) return [];
  return data
    .map((entry) => parseMyRequestRow(entry))
    .filter((entry): entry is MyCustomerLinkRequest => entry !== null);
}

export async function listCustomerLinkRequests(
  options: {
    status?: CustomerLinkRequestStatus | 'all';
    organizationId?: string | null;
    shopId?: string | null;
    limit?: number;
  } = {},
  client?: Client | null
): Promise<CustomerLinkRequestItem[]> {
  const resolved = client ?? supabase;
  if (!resolved) return [];

  let query = resolved
    .from('customer_link_requests')
    .select(
      `
      id,
      organization_id,
      shop_id,
      user_id,
      submitted_name,
      submitted_email,
      submitted_phone_e164,
      matched_customer_id,
      status,
      verification_method,
      verified_phone_e164,
      reviewed_by,
      reviewed_at,
      rejection_reason_code,
      rejection_message,
      created_at,
      updated_at,
      shops!customer_link_requests_org_shop_fk (name, city, public_slug)
    `
    )
    .order('created_at', { ascending: false })
    .limit(options.limit ?? 200);

  if (options.status && options.status !== 'all') {
    query = query.eq('status', options.status);
  }
  // La portée organisation issue du contexte d'espace de travail borne la
  // liste affichée (la RLS reste l'autorité serveur, jamais ce filtre seul).
  if (options.organizationId) {
    query = query.eq('organization_id', options.organizationId);
  }
  if (options.shopId) {
    query = query.eq('shop_id', options.shopId);
  }

  const { data, error } = await query;
  if (error) throw mapRpcError(error, 'Impossible de charger les demandes de rattachement.');

  return (data ?? []).map((row) => {
    const shopInfo = isRecord(row.shops) ? row.shops : null;
    return {
      id: row.id,
      organizationId: row.organization_id,
      shopId: row.shop_id,
      shopName: asString(shopInfo?.name) ?? 'Agence',
      shopCity: asString(shopInfo?.city),
      shopPublicSlug: asString(shopInfo?.public_slug),
      userId: row.user_id,
      submittedName: row.submitted_name,
      submittedEmail: row.submitted_email,
      submittedPhoneE164: row.submitted_phone_e164,
      submittedPhoneDisplay: formatPhoneDisplay(row.submitted_phone_e164),
      matchedCustomerId: row.matched_customer_id,
      status: asRequestStatus(row.status),
      verificationMethod: asVerificationMethod(row.verification_method),
      verifiedPhoneE164: row.verified_phone_e164,
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at,
      rejectionReasonCode: asRejectionReasonCode(row.rejection_reason_code),
      rejectionMessage: row.rejection_message,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

export async function countPendingCustomerLinkRequests(
  options: { organizationId?: string | null; shopId?: string | null } = {},
  client?: Client | null
): Promise<number> {
  const resolved = client ?? supabase;
  if (!resolved) return 0;

  let query = resolved
    .from('customer_link_requests')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending');

  if (options.organizationId) {
    query = query.eq('organization_id', options.organizationId);
  }
  if (options.shopId) {
    query = query.eq('shop_id', options.shopId);
  }

  const { count, error } = await query;
  if (error) throw mapRpcError(error, 'Impossible de compter les demandes en attente.');
  return count ?? 0;
}

const parseCandidateRow = (raw: Json): CustomerLinkCandidate | null => {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id);
  const fullName = asString(raw.full_name);
  const phoneDisplay = asString(raw.phone_display) ?? '';
  if (!id || !fullName) return null;

  return {
    id,
    fullName,
    phoneDisplay,
    phoneE164: asString(raw.phone_e164),
    depositsCount: typeof raw.deposits_count === 'number' ? raw.deposits_count : 0,
    exactPhoneMatch: raw.exact_phone_match === true,
    hasActiveLink: raw.has_active_link === true,
  };
};

export async function listCustomerLinkCandidates(
  requestId: string,
  search = '',
  client?: Client | null
): Promise<CustomerLinkCandidate[]> {
  const resolved = requireSupabaseClient(client);
  const trimmed = search.trim();
  const { data, error } = await resolved.rpc('list_customer_link_candidates', {
    p_request_id: requestId,
    p_search: trimmed ? trimmed : null,
  });

  if (error) throw mapRpcError(error, 'Impossible de rechercher les fiches CRM.');
  if (!Array.isArray(data)) return [];
  return data
    .map((entry) => parseCandidateRow(entry))
    .filter((entry): entry is CustomerLinkCandidate => entry !== null);
}

export async function approveCustomerLinkRequest(
  input: {
    requestId: string;
    customerId: string;
    verificationMethod: VerificationMethod;
    humanVerificationConfirmed: boolean;
  },
  client?: Client | null
): Promise<ApproveLinkRequestResult> {
  if (!input.humanVerificationConfirmed) {
    throw new Error('Confirmez explicitement avoir vérifié l’identité et le numéro du client.');
  }
  const resolved = requireSupabaseClient(client);

  const { data, error } = await resolved.rpc('approve_customer_link_request', {
    p_request_id: input.requestId,
    p_customer_id: input.customerId,
    p_verification_method: input.verificationMethod,
    p_human_verification_confirmed: true,
  });

  if (error) throw mapRpcError(error, 'Impossible de valider cette demande de rattachement.');
  if (!isRecord(data)) throw new Error('Réponse serveur invalide lors de la validation.');

  const requestId = asString(data.request_id);
  const linkId = asString(data.link_id);
  const customerId = asString(data.customer_id);
  const verifiedPhoneE164 = asString(data.verified_phone_e164);
  const reviewedAt = asString(data.reviewed_at);
  const notificationEventKey = asString(data.notification_event_key);
  if (
    !requestId ||
    !linkId ||
    !customerId ||
    !verifiedPhoneE164 ||
    !reviewedAt ||
    !notificationEventKey
  ) {
    throw new Error('Réponse serveur incomplète lors de la validation.');
  }

  return {
    requestId,
    linkId,
    customerId,
    verifiedPhoneE164,
    status: 'approved',
    reviewedAt,
    notificationEventKey,
  };
}

export async function rejectCustomerLinkRequest(
  input: {
    requestId: string;
    reasonCode: RejectionReasonCode;
    rejectionMessage?: string | null;
  },
  client?: Client | null
): Promise<RejectLinkRequestResult> {
  const resolved = requireSupabaseClient(client);
  const message = input.rejectionMessage?.trim() || null;

  const { data, error } = await resolved.rpc('reject_customer_link_request', {
    p_request_id: input.requestId,
    p_reason_code: input.reasonCode,
    p_rejection_message: message,
  });

  if (error) throw mapRpcError(error, 'Impossible de refuser cette demande de rattachement.');
  if (!isRecord(data)) throw new Error('Réponse serveur invalide lors du refus.');

  const requestId = asString(data.request_id);
  const rejectionReasonCode = asRejectionReasonCode(asString(data.rejection_reason_code));
  const rejectionReasonLabel = asString(data.rejection_reason_label);
  const reviewedAt = asString(data.reviewed_at);
  const notificationEventKey = asString(data.notification_event_key);
  if (
    !requestId ||
    !rejectionReasonCode ||
    !rejectionReasonLabel ||
    !reviewedAt ||
    !notificationEventKey
  ) {
    throw new Error('Réponse serveur incomplète lors du refus.');
  }

  return {
    requestId,
    status: 'rejected',
    rejectionReasonCode,
    rejectionReasonLabel,
    rejectionMessage: asString(data.rejection_message),
    reviewedAt,
    notificationEventKey,
  };
}

export async function listActiveCustomerLinks(
  organizationId: string,
  client?: Client | null
): Promise<ActiveCustomerLink[]> {
  if (!organizationId) return [];
  const resolved = client ?? supabase;
  if (!resolved) return [];

  const { data, error } = await resolved.rpc('list_active_customer_links', {
    p_organization_id: organizationId,
  });

  if (error) throw mapRpcError(error, 'Impossible de charger les liaisons actives.');
  if (!Array.isArray(data)) return [];

  return data
    .map((raw): ActiveCustomerLink | null => {
      if (!isRecord(raw)) return null;
      const id = asString(raw.id);
      const orgId = asString(raw.organization_id);
      const customerId = asString(raw.customer_id);
      const userId = asString(raw.user_id);
      const verifiedPhoneE164 = asString(raw.verified_phone_e164);
      const verifiedAt = asString(raw.verified_at);
      const customerName = asString(raw.customer_name) ?? '';
      const customerPhone = asString(raw.customer_phone) ?? '';
      if (!id || !orgId || !customerId || !userId || !verifiedPhoneE164 || !verifiedAt) {
        return null;
      }
      return {
        id,
        organizationId: orgId,
        customerId,
        userId,
        displayName: asString(raw.display_name),
        email: asString(raw.email) ?? '',
        verifiedPhoneE164,
        verifiedAt,
        customerName,
        customerPhone,
      };
    })
    .filter((entry): entry is ActiveCustomerLink => entry !== null);
}

export async function revokeCustomerLink(
  linkId: string,
  client?: Client | null
): Promise<void> {
  const resolved = requireSupabaseClient(client);
  const { error } = await resolved.rpc('revoke_customer_link', {
    p_link_id: linkId,
  });
  if (error) throw mapRpcError(error, 'Impossible de révoquer cette liaison.');
}

export function subscribeToCustomerLinkRequests(
  options: {
    filter?: string;
    onChange: () => void;
  },
  client?: Client | null
): () => void {
  const resolved = client ?? supabase;
  if (!resolved) return () => {};

  const channelName = `customer-link-requests-${Math.random().toString(36).slice(2, 10)}`;
  const channel: RealtimeChannel = resolved
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'customer_link_requests',
        ...(options.filter ? { filter: options.filter } : {}),
      },
      () => {
        options.onChange();
      }
    )
    .subscribe();

  return () => {
    void resolved.removeChannel(channel);
  };
}

const asNotificationStatus = (value: string): CustomerNotificationDeliveryStatus => {
  if (
    value === 'pending' ||
    value === 'sent' ||
    value === 'delivered' ||
    value === 'read' ||
    value === 'failed' ||
    value === 'skipped'
  ) {
    return value;
  }
  return 'pending';
};

const parseNotificationRow = (raw: Json): CustomerNotificationItem | null => {
  if (!isRecord(raw)) return null;
  const deliveryId = asString(raw.delivery_id);
  const outboxId = asString(raw.outbox_id);
  const eventKey = asString(raw.event_key);
  const title = asString(raw.title);
  const createdAt = asString(raw.created_at);
  const status = asString(raw.status);
  if (!deliveryId || !outboxId || !eventKey || !title || !createdAt || !status) {
    return null;
  }

  return {
    deliveryId,
    outboxId,
    eventKey,
    eventType: asString(raw.event_type),
    aggregateType: asString(raw.aggregate_type),
    aggregateId: asString(raw.aggregate_id),
    title,
    body: typeof raw.body === 'string' ? raw.body : '',
    organizationName: asString(raw.organization_name),
    shopName: asString(raw.shop_name),
    reasonCode: asRejectionReasonCode(asString(raw.reason_code)),
    reasonLabel: asString(raw.reason_label),
    status: asNotificationStatus(status),
    externalPushPending: raw.external_push_pending === true,
    deliveredAt: asString(raw.delivered_at),
    readAt: asString(raw.read_at),
    createdAt,
  };
};

export async function listMyCustomerNotifications(
  limit = 30,
  client?: Client | null
): Promise<CustomerNotificationItem[]> {
  const resolved = requireSupabaseClient(client);
  const { data, error } = await resolved.rpc('list_my_customer_notifications', {
    p_limit: limit,
  });
  if (error) throw mapRpcError(error, 'Impossible de charger vos notifications.');
  if (!Array.isArray(data)) return [];
  return data
    .map((entry) => parseNotificationRow(entry))
    .filter((entry): entry is CustomerNotificationItem => entry !== null);
}

export async function markCustomerNotificationRead(
  deliveryId: string,
  client?: Client | null
): Promise<void> {
  const resolved = requireSupabaseClient(client);
  const { error } = await resolved.rpc('mark_customer_notification_read', {
    p_delivery_id: deliveryId,
  });
  if (error) throw mapRpcError(error, 'Impossible de marquer cette notification comme lue.');
}

export async function markAllCustomerNotificationsRead(
  client?: Client | null
): Promise<number> {
  const resolved = requireSupabaseClient(client);
  const { data, error } = await resolved.rpc('mark_all_customer_notifications_read');
  if (error) throw mapRpcError(error, 'Impossible de marquer vos notifications comme lues.');
  if (isRecord(data) && typeof data.updated_count === 'number') {
    return data.updated_count;
  }
  return 0;
}

export interface ShopInvitationInfo {
  id: string;
  organizationId: string;
  name: string;
  city: string | null;
  publicSlug: string | null;
}

export const suggestPublicSlug = (raw: string | null | undefined): string => {
  if (!raw) return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
};

export const buildCustomerInvitationUrl = (
  origin: string,
  publicSlug: string | null | undefined
): string | null => {
  const normalizedSlug = normalizePressingSlug(publicSlug);
  if (!normalizedSlug) return null;
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  if (!cleanOrigin) return null;
  return `${cleanOrigin}${buildCustomerPathWithPressing(CUSTOMER_REGISTER_PATH, normalizedSlug)}`;
};

export async function listManagedShopInvitations(
  options: {
    organizationId?: string | null;
    shopId?: string | null;
  },
  client?: Client | null
): Promise<ShopInvitationInfo[]> {
  const resolved = requireSupabaseClient(client);
  let query = resolved
    .from('shops')
    .select('id, organization_id, name, city, public_slug')
    .order('name', { ascending: true });

  if (options.shopId) {
    query = query.eq('id', options.shopId);
  } else if (options.organizationId) {
    query = query.eq('organization_id', options.organizationId);
  }

  const { data, error } = await query;
  if (error) throw mapRpcError(error, 'Impossible de charger les agences gérées.');
  if (!Array.isArray(data)) return [];

  return data.map((row) => ({
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    city: row.city,
    publicSlug: row.public_slug,
  }));
}

export async function updateShopPublicSlug(
  shopId: string,
  publicSlug: string,
  client?: Client | null
): Promise<ShopInvitationInfo> {
  const normalizedSlug = normalizePressingSlug(publicSlug);
  if (!normalizedSlug) {
    throw new Error(
      'Identifiant invalide. Utilisez uniquement des lettres minuscules, chiffres et tirets (ex. alpha-cocody).'
    );
  }
  const resolved = requireSupabaseClient(client);
  const { data, error } = await resolved
    .from('shops')
    .update({ public_slug: normalizedSlug })
    .eq('id', shopId)
    .select('id, organization_id, name, city, public_slug')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('Cet identifiant public est déjà utilisé par un autre pressing.');
    }
    throw mapRpcError(error, 'Impossible d’enregistrer l’identifiant public du pressing.');
  }

  return {
    id: data.id,
    organizationId: data.organization_id,
    name: data.name,
    city: data.city,
    publicSlug: data.public_slug,
  };
}

// ---------------------------------------------------------------------------
// Liens de rattachement uniques, générés par le pressing pour un client précis
//
// Le jeton en clair (256 bits aléatoires) n'existe que dans le navigateur du
// pressing puis dans le lien transmis au client. Seul son SHA-256 transite
// vers le serveur, qui ne stocke jamais le jeton lui-même. À l'activation,
// le client (session authentifiée requise) présente le jeton : le serveur
// vérifie l'empreinte, active la liaison vers la fiche préparée et taxe le
// lien comme utilisé (72 h, usage unique). Voir migration
// 20261030180000_customer_link_invitations.
// ---------------------------------------------------------------------------

export type CustomerLinkInvitationStatus =
  | 'pending'
  | 'accepted'
  | 'revoked'
  | 'expired';

export interface CreatedCustomerLinkInvitation {
  id: string;
  customerId: string;
  shopId: string;
  expiresAt: string;
  /** Jeton en clair, à transmettre uniquement au client concerné. */
  token: string;
}

export interface CustomerLinkInvitationInfo {
  id: string;
  customerId: string;
  shopId: string;
  status: CustomerLinkInvitationStatus;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface AcceptCustomerLinkInvitationResult {
  alreadyLinked: boolean;
  organizationName: string | null;
  shopName: string | null;
  customerName: string | null;
}

/** Jeton opaque de 256 bits encodé base64url (43 caractères). */
export const generateCustomerLinkInvitationToken = (): string => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};

/** SHA-256 hexadécimal du jeton : seule cette empreinte est persistée. */
export const hashCustomerLinkInvitationToken = async (
  token: string
): Promise<string> => {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token)
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
};

export const buildCustomerLinkInvitationUrl = (
  origin: string,
  token: string
): string | null => {
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  if (!cleanOrigin || !normalizeInvitationToken(token)) return null;
  return `${cleanOrigin}${CUSTOMER_REGISTER_PATH}?${CUSTOMER_INVITATION_QUERY_PARAM}=${encodeURIComponent(token)}`;
};

// Les RPC de cette section sont des fonctions génériques tant que les types
// générés n'ont pas été régénérés après déploiement de la migration.
const callLinkInvitationRpc = async (
  functionName: string,
  args: Record<string, unknown>,
  client?: Client | null
): Promise<unknown> => {
  const resolved = requireSupabaseClient(client);
  const rpc = resolved.rpc as unknown as (
    name: string,
    params: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc(functionName, args);
  if (error) throw mapRpcError(error, 'Impossible de traiter le lien de rattachement.');
  return data;
};

export async function createCustomerLinkInvitation(
  input: { shopId: string; customerId: string },
  client?: Client | null
): Promise<CreatedCustomerLinkInvitation> {
  const token = generateCustomerLinkInvitationToken();
  const tokenHash = await hashCustomerLinkInvitationToken(token);
  const data = await callLinkInvitationRpc(
    'create_customer_link_invitation',
    {
      p_shop_id: input.shopId,
      p_customer_id: input.customerId,
      p_token_hash: tokenHash,
    },
    client
  );
  if (!isRecord(data)) {
    throw new Error('Réponse inattendue du serveur.');
  }
  return {
    id: String(data.id),
    customerId: String(data.customer_id),
    shopId: String(data.shop_id),
    expiresAt: String(data.expires_at),
    token,
  };
}

export async function acceptCustomerLinkInvitation(
  token: string,
  client?: Client | null
): Promise<AcceptCustomerLinkInvitationResult> {
  const normalizedToken = normalizeInvitationToken(token);
  if (!normalizedToken) {
    throw new Error('Lien de rattachement invalide.');
  }
  const tokenHash = await hashCustomerLinkInvitationToken(normalizedToken);
  const data = await callLinkInvitationRpc(
    'accept_customer_link_invitation',
    { p_token_hash: tokenHash },
    client
  );
  if (!isRecord(data)) {
    throw new Error('Réponse inattendue du serveur.');
  }
  return {
    alreadyLinked: data.already_linked === true,
    organizationName:
      typeof data.organization_name === 'string' ? data.organization_name : null,
    shopName: typeof data.shop_name === 'string' ? data.shop_name : null,
    customerName:
      typeof data.customer_name === 'string' ? data.customer_name : null,
  };
}

export async function listCustomerLinkInvitations(
  customerId: string,
  client?: Client | null
): Promise<CustomerLinkInvitationInfo[]> {
  const data = await callLinkInvitationRpc(
    'list_customer_link_invitations',
    { p_customer_id: customerId },
    client
  );
  if (!Array.isArray(data)) return [];
  return data.filter(isRecord).map((row) => ({
    id: String(row.id),
    customerId: String(row.customer_id),
    shopId: String(row.shop_id),
    status: row.status as CustomerLinkInvitationStatus,
    expiresAt: String(row.expires_at),
    acceptedAt: typeof row.accepted_at === 'string' ? row.accepted_at : null,
    revokedAt: typeof row.revoked_at === 'string' ? row.revoked_at : null,
    createdAt: String(row.created_at),
  }));
}

export async function revokeCustomerLinkInvitation(
  invitationId: string,
  client?: Client | null
): Promise<void> {
  await callLinkInvitationRpc(
    'revoke_customer_link_invitation',
    { p_invitation_id: invitationId },
    client
  );
}

