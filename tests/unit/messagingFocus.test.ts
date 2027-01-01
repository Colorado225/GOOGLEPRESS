import { describe, expect, it } from 'vitest';
import { takeMessagingFocus } from '../../src/lib/messagingFocus';

describe('messagingFocus', () => {
  it('renvoie null sans contexte, et sans erreur hors navigateur', () => {
    expect(takeMessagingFocus()).toBeNull();
  });
});
