import { describe, expect, it } from 'vitest';
import {
  TICKET_PDF_PAGE_WIDTH_MM,
  TICKET_SHEET_MAX_HEIGHT_MM,
  computeTicketPdfLayout,
} from '../../src/lib/ticketPdfLayout';
import { computeReceiptPrintScale } from '../../src/lib/print';

describe('ticketPdfLayout — page unique, jamais plus haute qu’une feuille', () => {
  it('ticket court : pleine largeur 80 mm, hauteur proportionnelle au contenu', () => {
    // Ratio 1,5 (ticket d’environ 120 mm une fois imprimé)
    const layout = computeTicketPdfLayout(1020, 1530);
    expect(layout.pageWidthMm).toBe(80);
    expect(layout.pageHeightMm).toBeCloseTo(120, 6);
    expect(layout.imageWidthMm).toBeCloseTo(80, 6);
    expect(layout.imageHeightMm).toBeCloseTo(120, 6);
    expect(layout.imageXmm).toBeCloseTo(0, 6);
    expect(layout.scale).toBe(1);
  });

  it('indépendant du facteur d’échelle de capture (régression page géante presque vide)', () => {
    const reference = computeTicketPdfLayout(510, 918);
    const scaled2x = computeTicketPdfLayout(1020, 1836);
    const scaled3x = computeTicketPdfLayout(1530, 2754);
    expect(scaled2x).toEqual(reference);
    expect(scaled3x).toEqual(reference);
    // 918/510 = 1,8 → 144 mm de haut, très loin des ~440 mm de l’ancien calcul.
    expect(reference.pageHeightMm).toBeCloseTo(144, 6);
  });

  it('ticket très long : réduit proportionnellement pour tenir sur une feuille, centré', () => {
    // Ratio 6 → 480 mm à pleine largeur, au-delà de la feuille.
    const layout = computeTicketPdfLayout(1020, 6120);
    expect(layout.pageHeightMm).toBeCloseTo(TICKET_SHEET_MAX_HEIGHT_MM, 6);
    expect(layout.imageHeightMm).toBeCloseTo(TICKET_SHEET_MAX_HEIGHT_MM, 6);
    expect(layout.scale).toBeCloseTo(TICKET_SHEET_MAX_HEIGHT_MM / 480, 6);
    expect(layout.imageWidthMm).toBeCloseTo(80 * (TICKET_SHEET_MAX_HEIGHT_MM / 480), 6);
    expect(layout.imageXmm).toBeCloseTo(
      (80 - layout.imageWidthMm) / 2,
      6,
    );
    expect(layout.imageYmm).toBe(0);
  });

  it('invariant pour toutes les formes : une page ≤ feuille, image contenue', () => {
    const sizes: Array<[number, number]> = [
      [100, 100],
      [100, 10_000],
      [10_000, 100],
      [333, 7777],
      [1020, 1020],
      [1020, 3000],
    ];
    for (const [w, h] of sizes) {
      const layout = computeTicketPdfLayout(w, h);
      expect(layout.pageWidthMm).toBe(TICKET_PDF_PAGE_WIDTH_MM);
      expect(layout.pageHeightMm).toBeLessThanOrEqual(TICKET_SHEET_MAX_HEIGHT_MM + 1e-9);
      expect(layout.imageWidthMm).toBeLessThanOrEqual(TICKET_PDF_PAGE_WIDTH_MM + 1e-9);
      expect(layout.imageHeightMm).toBeLessThanOrEqual(layout.pageHeightMm + 1e-9);
      expect(layout.imageXmm).toBeGreaterThanOrEqual(0);
      expect(layout.scale).toBeGreaterThan(0);
      expect(layout.scale).toBeLessThanOrEqual(1);
    }
  });

  it('dimensions invalides : rejet explicite plutôt qu’une page arbitraire', () => {
    expect(() => computeTicketPdfLayout(0, 100)).toThrow(RangeError);
    expect(() => computeTicketPdfLayout(100, 0)).toThrow(RangeError);
    expect(() => computeTicketPdfLayout(-5, 100)).toThrow(RangeError);
    expect(() => computeTicketPdfLayout(Number.NaN, 100)).toThrow(RangeError);
    expect(() => computeTicketPdfLayout(100, 100, 0)).toThrow(RangeError);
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
