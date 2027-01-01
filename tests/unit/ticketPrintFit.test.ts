import { describe, expect, it } from 'vitest';
import {
  TICKET_SHEET_MAX_HEIGHT_MM,
  fitToSheetScale,
} from '../../src/lib/ticketPdfLayout';
import { computeReceiptPrintScale } from '../../src/lib/print';

describe('fitToSheetScale — tenir sur une seule feuille', () => {
  it('contenu qui tient sur une feuille : aucune réduction', () => {
    expect(fitToSheetScale(120)).toBe(1);
    expect(fitToSheetScale(TICKET_SHEET_MAX_HEIGHT_MM)).toBe(1);
    expect(fitToSheetScale(10)).toBe(1);
  });

  it('contenu trop haut : réduction proportionnelle exacte', () => {
    expect(fitToSheetScale(550)).toBeCloseTo(0.5, 6);
    expect(fitToSheetScale(1100)).toBeCloseTo(0.25, 6);
    expect(fitToSheetScale(800, 200)).toBeCloseTo(0.25, 6);
  });

  it('le produit hauteur × échelle ne dépasse jamais la feuille', () => {
    for (const heightMm of [275, 300, 480, 900, 2000]) {
      expect(heightMm * fitToSheetScale(heightMm)).toBeLessThanOrEqual(
        TICKET_SHEET_MAX_HEIGHT_MM + 1e-9,
      );
    }
  });

  it('hauteurs invalides : aucune réduction plutôt qu’une échelle aberrante', () => {
    expect(fitToSheetScale(0)).toBe(1);
    expect(fitToSheetScale(-42)).toBe(1);
    expect(fitToSheetScale(Number.NaN)).toBe(1);
    expect(fitToSheetScale(Number.POSITIVE_INFINITY)).toBe(1);
    expect(fitToSheetScale(100, 0)).toBe(1);
  });
});

describe('computeReceiptPrintScale — impression navigateur sur une feuille', () => {
  it('contenu qui tient sur une feuille : aucune réduction', () => {
    expect(computeReceiptPrintScale(120)).toBe(1);
    expect(computeReceiptPrintScale(TICKET_SHEET_MAX_HEIGHT_MM)).toBe(1);
  });

  it('contenu trop haut : réduction proportionnelle à la hauteur de feuille', () => {
    expect(computeReceiptPrintScale(550)).toBeCloseTo(0.5, 6);
    expect(computeReceiptPrintScale(1100)).toBeCloseTo(0.25, 6);
    expect(computeReceiptPrintScale(800, 200)).toBeCloseTo(0.25, 6);
  });

  it('hauteurs invalides : aucune réduction plutôt qu’un zoom aberrant', () => {
    expect(computeReceiptPrintScale(0)).toBe(1);
    expect(computeReceiptPrintScale(-42)).toBe(1);
    expect(computeReceiptPrintScale(Number.NaN)).toBe(1);
    expect(computeReceiptPrintScale(Number.POSITIVE_INFINITY)).toBe(1);
  });
});
