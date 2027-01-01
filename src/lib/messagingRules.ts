/**
 * Règles pures de la messagerie client ↔ pressing.
 * Sans dépendance réseau : partagées par l'espace client et l'écran pressing,
 * et testées unitairement.
 */

/** Limite affichée à l'utilisateur (la base accepte jusqu'à 8000 caractères). */
export const MESSAGE_MAX_LENGTH = 2000;

export type MessageSide = 'customer' | 'staff';
export type MessageSenderType = MessageSide | 'system';

export type MessageValidation =
  | { ok: true; body: string }
  | { ok: false; error: string };

/** Nettoie et valide un message avant envoi. Le brouillon n'est jamais perdu côté UI. */
export function validateMessageBody(raw: string): MessageValidation {
  const body = raw.replace(/\r\n/g, '\n').trim();
  if (!body) return { ok: false, error: 'Écrivez un message avant d’envoyer.' };
  if (body.length > MESSAGE_MAX_LENGTH) {
    return {
      ok: false,
      error: `Message trop long (${body.length}/${MESSAGE_MAX_LENGTH} caractères).`,
    };
  }
  return { ok: true, body };
}

export interface UnreadInput {
  lastMessageAt: string | null;
  lastMessageSenderType: MessageSenderType | null;
  lastReadAt: string | null;
}

/**
 * Une conversation est non lue pour un côté si le dernier message vient de
 * l'autre côté et qu'il est postérieur à la dernière lecture de ce côté.
 * Un message système compte comme venant du pressing.
 */
export function isUnreadForSide(side: MessageSide, input: UnreadInput): boolean {
  if (!input.lastMessageAt || !input.lastMessageSenderType) return false;
  const lastSide: MessageSide = input.lastMessageSenderType === 'customer' ? 'customer' : 'staff';
  if (lastSide === side) return false;
  const lastAt = Date.parse(input.lastMessageAt);
  if (Number.isNaN(lastAt)) return false;
  const readAt = input.lastReadAt ? Date.parse(input.lastReadAt) : Number.NEGATIVE_INFINITY;
  return Number.isNaN(readAt) ? true : lastAt > readAt;
}

export function countUnreadForSide(side: MessageSide, items: UnreadInput[]): number {
  return items.filter((item) => isUnreadForSide(side, item)).length;
}

/** Réponses rapides côté client : courtes, sans engagement de l'agence. */
export const CUSTOMER_QUICK_REPLIES: readonly string[] = [
  'Où en est ma commande ?',
  'Je passe la récupérer aujourd’hui.',
  'Pouvez-vous me rappeler ?',
  'Merci beaucoup !',
];

/** Réponses rapides côté pressing : factuelles, à compléter par le personnel. */
export const STAFF_QUICK_REPLIES: readonly string[] = [
  'Votre commande est prête.',
  'Merci de passer récupérer votre linge.',
  'Le solde reste à régler à la remise.',
  'Bien reçu, nous revenons vers vous rapidement.',
];

/** Libellé court d'une conversation (général ou liée à une commande). */
export function conversationTitle(
  conversation: { conversation_type: string; order_id: string | null },
  orderLabels: Readonly<Record<string, string>> = {}
): string {
  if (conversation.conversation_type === 'order' && conversation.order_id) {
    return orderLabels[conversation.order_id] ?? 'Question sur une commande';
  }
  return 'Discussion générale';
}

/** Lien WhatsApp de secours vers un contact, avec message pré-rempli. */
export function buildWhatsAppMessageText(
  contactName: string,
  shopName: string,
  orderLabel?: string
): string {
  const name = contactName.trim();
  const greeting = name ? `Bonjour ${name}` : 'Bonjour';
  const about = orderLabel ? ` au sujet de ${orderLabel}` : '';
  return `${greeting}, je vous contacte depuis l’espace ${shopName.trim() || 'pressing'}${about}.`;
}
