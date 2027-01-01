import { describe, expect, it } from 'vitest';
import { describeMessagingReadError } from '../../src/lib/supabaseMessaging';

describe('describeMessagingReadError', () => {
  it('ne parle jamais d’écriture pour un refus de lecture', () => {
    const text = describeMessagingReadError('permission denied for table conversations');
    expect(text).not.toMatch(/écrire/);
    expect(text).toMatch(/reconnectez-vous/);
  });

  it('traite une réponse 403 comme une session expirée', () => {
    expect(describeMessagingReadError('JWT expired')).toMatch(/session a expiré/);
  });

  it('garde le message d’origine pour les autres erreurs', () => {
    expect(describeMessagingReadError('timeout')).toBe('timeout');
  });
});

describe('garde de session des lectures messagerie', () => {
  const fakeClient = (session: unknown) => {
    const calls: string[] = [];
    const client = {
      auth: {
        getSession: async () => ({ data: { session }, error: null }),
      },
      from: (table: string) => {
        calls.push(table);
        const chain: Record<string, unknown> = {};
        const self = () => chain;
        for (const m of ['select', 'order', 'limit', 'eq']) chain[m] = self;
        chain.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
        return chain;
      },
    };
    return { client, calls };
  };

  it('n’envoie aucune requête sans session', async () => {
    const { listConversations } = await import('../../src/lib/supabaseMessaging');
    const { client, calls } = fakeClient(null);
    await expect(listConversations({}, client as never)).rejects.toThrow(/reconnectez-vous/);
    expect(calls).toHaveLength(0);
  });

  it('lit normalement avec une session', async () => {
    const { listConversations } = await import('../../src/lib/supabaseMessaging');
    const { client, calls } = fakeClient({ user: { id: 'u' } });
    await expect(listConversations({}, client as never)).resolves.toEqual([]);
    expect(calls).toEqual(['conversations']);
  });
});
