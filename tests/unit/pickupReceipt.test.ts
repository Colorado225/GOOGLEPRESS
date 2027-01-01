import { describe, expect, it } from 'vitest';
import { buildPickupReceiptText, parseReceiptAmount } from '../../src/lib/pickupReceipt';

describe('pickupReceipt', () => {
  it('lit un montant saisi avec séparateurs', () => {
    expect(parseReceiptAmount('12 500')).toBe(12500);
    expect(parseReceiptAmount('3.000')).toBe(3000);
    expect(parseReceiptAmount('')).toBeNull();
    expect(parseReceiptAmount('0')).toBeNull();
    expect(parseReceiptAmount('abc')).toBeNull();
  });

  it('construit un reçu texte sans montant tant que le pressing ne l’a pas saisi', () => {
    const text = buildPickupReceiptText({
      requestedDate: '2027-01-05',
      lines: [{ name: 'Chemise', serviceLabel: 'Nettoyage', quantity: 3 }],
      totalXof: null,
    });
    expect(text).toContain('ramassage du 2027-01-05');
    expect(text).toContain('- 3 × Chemise (Nettoyage)');
    expect(text).not.toContain('FCFA');
  });

  it('ajoute le montant et la remarque quand ils sont fournis', () => {
    const text = buildPickupReceiptText({
      requestedDate: '2027-01-05',
      lines: [{ name: 'Drap', serviceLabel: 'Repassage', quantity: 1 }],
      totalXof: 2500,
      note: '  Retrait mardi.  ',
    });
    expect(text).toContain('Montant à régler');
    expect(text).toContain('FCFA');
    expect(text.endsWith('Retrait mardi.')).toBe(true);
  });
});
