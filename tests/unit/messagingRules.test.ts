import { describe, expect, it } from 'vitest';
import {
  MESSAGE_MAX_LENGTH,
  buildWhatsAppMessageText,
  conversationTitle,
  countUnreadForSide,
  isUnreadForSide,
  validateMessageBody,
} from '../../src/lib/messagingRules';

describe('messagingRules — validation', () => {
  it('refuse un message vide ou uniquement composé d’espaces', () => {
    expect(validateMessageBody('   \n  ')).toMatchObject({ ok: false });
  });

  it('nettoie les espaces et normalise les fins de ligne', () => {
    expect(validateMessageBody('  Bonjour\r\nmerci  ')).toEqual({ ok: true, body: 'Bonjour\nmerci' });
  });

  it('refuse au-delà de la limite affichée, sans tronquer silencieusement', () => {
    const result = validateMessageBody('a'.repeat(MESSAGE_MAX_LENGTH + 1));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(String(MESSAGE_MAX_LENGTH));
    expect(validateMessageBody('a'.repeat(MESSAGE_MAX_LENGTH)).ok).toBe(true);
  });
});

describe('messagingRules — non-lus', () => {
  const base = { lastMessageAt: '2027-01-02T10:00:00Z', lastReadAt: null };

  it('compte non lu un message du pressing pour le client jamais lu', () => {
    expect(isUnreadForSide('customer', { ...base, lastMessageSenderType: 'staff' })).toBe(true);
  });

  it('ne compte pas ses propres messages comme non lus', () => {
    expect(isUnreadForSide('customer', { ...base, lastMessageSenderType: 'customer' })).toBe(false);
    expect(isUnreadForSide('staff', { ...base, lastMessageSenderType: 'staff' })).toBe(false);
  });

  it('un message système est traité comme venant du pressing', () => {
    expect(isUnreadForSide('customer', { ...base, lastMessageSenderType: 'system' })).toBe(true);
    expect(isUnreadForSide('staff', { ...base, lastMessageSenderType: 'system' })).toBe(false);
  });

  it('une lecture postérieure au dernier message éteint la pastille', () => {
    expect(
      isUnreadForSide('customer', {
        ...base,
        lastMessageSenderType: 'staff',
        lastReadAt: '2027-01-02T10:05:00Z',
      })
    ).toBe(false);
    expect(
      isUnreadForSide('customer', {
        ...base,
        lastMessageSenderType: 'staff',
        lastReadAt: '2027-01-02T09:00:00Z',
      })
    ).toBe(true);
  });

  it('compte les conversations non lues pour un côté donné', () => {
    const items = [
      { ...base, lastMessageSenderType: 'staff' as const },
      { ...base, lastMessageSenderType: 'customer' as const },
      { lastMessageAt: null, lastMessageSenderType: null, lastReadAt: null },
    ];
    expect(countUnreadForSide('customer', items)).toBe(1);
    expect(countUnreadForSide('staff', items)).toBe(1);
  });
});

describe('messagingRules — libellés', () => {
  it('nomme la conversation selon son type, avec le libellé de commande si connu', () => {
    expect(conversationTitle({ conversation_type: 'general', order_id: null })).toBe('Discussion générale');
    expect(
      conversationTitle({ conversation_type: 'order', order_id: 'o1' }, { o1: 'TK-0042' })
    ).toBe('TK-0042');
    expect(conversationTitle({ conversation_type: 'order', order_id: 'o2' }, {})).toBe(
      'Question sur une commande'
    );
  });

  it('pré-remplit le message WhatsApp de secours avec le contexte', () => {
    expect(buildWhatsAppMessageText('Awa', 'PressingPro', 'TK-0042')).toContain('au sujet de TK-0042');
    expect(buildWhatsAppMessageText('', '')).toBe('Bonjour, je vous contacte depuis l’espace pressing.');
  });
});
