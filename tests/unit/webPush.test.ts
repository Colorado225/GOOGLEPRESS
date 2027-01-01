import { describe, expect, it } from 'vitest';
import { urlBase64ToUint8Array } from '../../src/lib/webPush';

describe('urlBase64ToUint8Array', () => {
  it('décode une clé base64url sans remplissage', () => {
    // "hello" en base64 : aGVsbG8=  ->  variante url sans « = » : aGVsbG8
    const bytes = urlBase64ToUint8Array('aGVsbG8');
    expect(Array.from(bytes)).toEqual([104, 101, 108, 108, 111]);
  });

  it('remplace les caractères - et _ de base64url', () => {
    // 0xfb 0xff -> base64 « +/8 » -> base64url « -_8 »
    const bytes = urlBase64ToUint8Array('-_8');
    expect(Array.from(bytes)).toEqual([0xfb, 0xff]);
  });
});

import { buildPushSubscriptionUpdate, PUSH_SUBSCRIPTION_UPDATABLE_COLUMNS } from '../../src/lib/webPush';

describe('mise à jour d’un abonnement push', () => {
  it('ne modifie que des colonnes accordées au rôle authenticated', () => {
    const update = buildPushSubscriptionUpdate({
      keys: { p256dh: 'k', auth: 'a' },
      userAgent: 'ua',
      now: '2027-01-01T00:00:00.000Z',
    });
    const allowed = new Set<string>(PUSH_SUBSCRIPTION_UPDATABLE_COLUMNS);
    for (const column of Object.keys(update)) {
      expect(allowed.has(column)).toBe(true);
    }
    expect(Object.keys(update)).not.toContain('user_id');
    expect(Object.keys(update)).not.toContain('updated_at');
    expect(Object.keys(update)).not.toContain('endpoint');
  });
});
