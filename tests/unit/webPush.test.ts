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
