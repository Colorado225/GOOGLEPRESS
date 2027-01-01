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
