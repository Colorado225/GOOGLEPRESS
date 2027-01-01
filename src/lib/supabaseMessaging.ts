import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Tables } from './database.types';
import { supabase } from './supabase';
import type { MessageSenderType, MessageSide } from './messagingRules';

/**
 * Accès Supabase à la messagerie intégrée client ↔ pressing.
 * Le schéma, les déclencheurs (dernier message, expéditeur) et la RLS existent
 * déjà côté base : ce module ne fait que les appeler dans le bon ordre.
 */

type Client = SupabaseClient<Database>;

export type RemoteConversation = Tables<'conversations'>;
export type RemoteMessage = Tables<'messages'>;
export type ConversationType = 'general' | 'order';

export interface ConversationReadState {
  conversation_id: string;
  last_read_at: string | null;
}

export interface ConversationSummary {
  conversation: RemoteConversation;
  lastMessageSenderType: MessageSenderType | null;
  lastReadAt: string | null;
}

const requireClient = (client?: Client | null): Client => {
  const resolved = client ?? supabase;
  if (!resolved) throw new Error('Supabase n’est pas configuré dans cet environnement.');
  return resolved;
};

const currentUserId = async (client: Client): Promise<string> => {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error('Session expirée : reconnectez-vous pour écrire.');
  return data.user.id;
};

/** Traduit les erreurs techniques de la base en message utilisable. */
export const describeMessagingError = (message: string): string => {
  if (/row-level security|permission denied|42501/i.test(message)) {
    return 'Vous n’avez pas l’autorisation d’écrire dans cette conversation.';
  }
  if (/Message automatique réservé/i.test(message)) {
    return 'Ce type de message est réservé au pressing.';
  }
  return message || 'Envoi impossible pour le moment.';
};

/**
 * Erreur de LECTURE (chargement des conversations ou des messages). Un refus
 * de lecture vient presque toujours d'une session expirée : la requête part
 * alors avec la clé anonyme, qui n'a pas accès à la messagerie. Le message ne
 * parle donc pas d'écriture.
 */
export const describeMessagingReadError = (message: string): string => {
  if (/row-level security|permission denied|42501|403|JWT|session/i.test(message)) {
    return 'Votre session a expiré : reconnectez-vous pour voir vos messages.';
  }
  return message || 'Messagerie indisponible pour le moment.';
};

export interface ConversationScope {
  organizationId: string;
  shopId: string;
  customerId: string;
}

/**
 * Ouvre (ou retrouve) la conversation ouverte du client avec un pressing.
 * Une seule discussion générale ouverte par boutique ; une conversation par
 * commande. En cas de course entre deux onglets, l'index unique fait échouer
 * l'insertion : on relit alors la conversation créée par l'autre.
 */
export async function openConversation(
  scope: ConversationScope,
  target: { type: 'general' } | { type: 'order'; orderId: string },
  client?: Client | null
): Promise<RemoteConversation> {
  const resolved = requireClient(client);
  const type: ConversationType = target.type;
  const orderId = target.type === 'order' ? target.orderId : null;

  const findOpen = async (): Promise<RemoteConversation | null> => {
    let query = resolved
      .from('conversations')
      .select('*')
      .eq('shop_id', scope.shopId)
      .eq('customer_id', scope.customerId)
      .eq('conversation_type', type)
      .eq('status', 'open')
      .order('updated_at', { ascending: false })
      .limit(1);
    query = orderId ? query.eq('order_id', orderId) : query.is('order_id', null);
    const { data, error } = await query;
    if (error) throw new Error(describeMessagingReadError(error.message));
    return data?.[0] ?? null;
  };

  const existing = await findOpen();
  if (existing) return existing;

  // Pas de .select() après l'insertion : la règle de lecture de conversations
  // appelle une fonction qui relit la table, et ne voit pas la ligne qui vient
  // d'être créée dans la même instruction. Le RETURNING était alors refusé
  // (« new row violates row-level security »). On relit donc la ligne ensuite.
  const { error } = await resolved.from('conversations').insert({
    organization_id: scope.organizationId,
    shop_id: scope.shopId,
    customer_id: scope.customerId,
    conversation_type: type,
    order_id: orderId,
  });

  if (error) {
    if (error.code === '23505') {
      const raced = await findOpen();
      if (raced) return raced;
    }
    throw new Error(describeMessagingError(error.message));
  }
  const created = await findOpen();
  if (!created) throw new Error('La conversation a été créée mais reste introuvable.');
  return created;
}

/**
 * Garde de lecture : sans session utilisateur, la requête partirait avec la clé
 * anonyme, que la base refuse (403). On n'envoie donc rien et on demande de se
 * reconnecter, au lieu d'afficher une erreur réseau trompeuse.
 */
const requireSession = async (client: Client): Promise<void> => {
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) {
    throw new Error('Votre session a expiré : reconnectez-vous pour voir vos messages.');
  }
};

/** Conversations visibles pour la session (RLS : client lié ou équipe du pressing). */
export async function listConversations(
  filter: { shopId?: string } = {},
  client?: Client | null
): Promise<RemoteConversation[]> {
  const resolved = requireClient(client);
  await requireSession(resolved);
  let query = resolved
    .from('conversations')
    .select('*')
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .limit(200);
  if (filter.shopId) query = query.eq('shop_id', filter.shopId);
  const { data, error } = await query;
  if (error) throw new Error(describeMessagingReadError(error.message));
  return data ?? [];
}

/** Derniers messages d'une conversation, dans l'ordre chronologique. */
export async function listMessages(
  conversationId: string,
  limit = 200,
  client?: Client | null
): Promise<RemoteMessage[]> {
  const resolved = requireClient(client);
  await requireSession(resolved);
  const { data, error } = await resolved
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(describeMessagingReadError(error.message));
  return (data ?? []).reverse();
}

/**
 * Envoie un message texte. La clé d'idempotence évite un doublon si le réseau
 * coupe après l'insertion : le second envoi renvoie le message déjà enregistré.
 */
export async function sendMessage(
  input: {
    conversation: RemoteConversation;
    side: MessageSide;
    body: string;
    idempotencyKey: string;
  },
  client?: Client | null
): Promise<RemoteMessage> {
  const resolved = requireClient(client);
  const userId = await currentUserId(resolved);
  const { conversation } = input;

  const { data, error } = await resolved
    .from('messages')
    .insert({
      organization_id: conversation.organization_id,
      shop_id: conversation.shop_id,
      customer_id: conversation.customer_id,
      conversation_id: conversation.id,
      sender_type: input.side,
      sender_user_id: userId,
      message_kind: 'text',
      body: input.body,
      client_idempotency_key: input.idempotencyKey,
    })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      const { data: existing } = await resolved
        .from('messages')
        .select('*')
        .eq('conversation_id', conversation.id)
        .eq('client_idempotency_key', input.idempotencyKey)
        .maybeSingle();
      if (existing) return existing;
    }
    throw new Error(describeMessagingError(error.message));
  }
  return data;
}

/** Marque une conversation comme lue jusqu'au dernier message affiché. */
export async function markConversationRead(
  conversation: RemoteConversation,
  lastMessageId: string,
  client?: Client | null
): Promise<void> {
  const resolved = requireClient(client);
  const userId = await currentUserId(resolved);
  const { error } = await resolved.from('conversation_reads').upsert(
    {
      conversation_id: conversation.id,
      user_id: userId,
      last_read_message_id: lastMessageId,
      last_read_at: new Date().toISOString(),
    },
    { onConflict: 'conversation_id,user_id' }
  );
  if (error) throw new Error(describeMessagingError(error.message));
}

/** Dates de lecture de l'utilisateur courant, indexées par conversation. */
export async function listMyReadStates(
  client?: Client | null
): Promise<Map<string, string | null>> {
  const resolved = requireClient(client);
  const userId = await currentUserId(resolved);
  const { data, error } = await resolved
    .from('conversation_reads')
    .select('conversation_id, last_read_at')
    .eq('user_id', userId);
  if (error) throw new Error(describeMessagingError(error.message));
  return new Map((data ?? []).map((row: ConversationReadState) => [row.conversation_id, row.last_read_at]));
}

/**
 * Associe à chaque conversation l'expéditeur de son dernier message, nécessaire
 * pour savoir si elle est non lue pour le côté courant.
 */
export async function summarizeConversations(
  conversations: RemoteConversation[],
  client?: Client | null
): Promise<ConversationSummary[]> {
  const resolved = requireClient(client);
  const lastIds = conversations
    .map((conversation) => conversation.last_message_id)
    .filter((id): id is string => Boolean(id));
  const senderById = new Map<string, MessageSenderType>();
  if (lastIds.length > 0) {
    const { data, error } = await resolved
      .from('messages')
      .select('id, sender_type')
      .in('id', lastIds);
    if (error) throw new Error(describeMessagingError(error.message));
    for (const row of data ?? []) {
      senderById.set(row.id, row.sender_type as MessageSenderType);
    }
  }
  const readStates = await listMyReadStates(resolved);
  return conversations.map((conversation) => ({
    conversation,
    lastMessageSenderType: conversation.last_message_id
      ? senderById.get(conversation.last_message_id) ?? null
      : null,
    lastReadAt: readStates.get(conversation.id) ?? null,
  }));
}

/** Change le statut d'une conversation côté pressing (résolue / rouverte). */
export async function setConversationStatus(
  conversationId: string,
  status: 'open' | 'resolved',
  client?: Client | null
): Promise<void> {
  const resolved = requireClient(client);
  const { error } = await resolved
    .from('conversations')
    .update({ status })
    .eq('id', conversationId);
  if (error) throw new Error(describeMessagingError(error.message));
}

export interface ConversationContact {
  id: string;
  full_name: string;
  phone_display: string;
}

/** Nom et téléphone des clients d'une liste de conversations (côté pressing). */
export async function listConversationContacts(
  customerIds: string[],
  client?: Client | null
): Promise<Map<string, ConversationContact>> {
  const resolved = requireClient(client);
  const unique = [...new Set(customerIds)];
  if (unique.length === 0) return new Map();
  const { data, error } = await resolved
    .from('customers')
    .select('id, full_name, phone_display')
    .in('id', unique);
  if (error) throw new Error(describeMessagingError(error.message));
  return new Map((data ?? []).map((row) => [row.id, row]));
}
