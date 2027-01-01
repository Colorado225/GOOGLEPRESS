import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  generateTicketPDF,
  toPdfSafeText,
  type TicketPdfShop,
} from '../../src/lib/pdfGenerator';
import type { LaundryOrder, OrderLine } from '../../src/types';

/**
 * Régression : l'ancien pipeline capturait un clone en `opacity: 0` via
 * html2canvas (qui applique l'opacité via globalAlpha) → PDF blancs.
 * Le générateur est désormais vectoriel : ces tests vérifient le contenu
 * réel des flux du PDF (pas seulement ses dimensions), la mono-page et
 * la tenue sur une feuille même avec beaucoup de lignes.
 */

const SHOP: TicketPdfShop = {
  name: 'Pressing Coco',
  tagline: 'Pressing & blanchisserie',
  address: 'Cocody, Abidjan',
  phone: '07 00 00 00 00',
  logoDataUrl: null,
};

const makeLine = (overrides: Partial<OrderLine> = {}): OrderLine => ({
  id: 'l1',
  clothingItemId: 'c1',
  name: 'Chemise',
  quantity: 2,
  unitPrice: 1800,
  treatmentUnitPrice: 1500,
  treatmentId: 'wash_iron',
  finishes: [{ finishId: 'starch_medium', label: 'Amidonnage moyen', unitPrice: 300 }],
  subtotal: 3600,
  serviceType: 'Lavage + Repassage',
  color: 'Blanc',
  ...overrides,
});

const makeOrder = (overrides: Partial<LaundryOrder> = {}): LaundryOrder => ({
  id: 'ord-1',
  ticketNumber: '#TK-2854',
  serviceCategory: 'pressing',
  customerId: 'cust-1',
  customerName: 'Awa Koné',
  customerPhone: '07 11 22 33 44',
  lines: [makeLine()],
  subtotal: 3600,
  serviceFees: 0,
  discount: 0,
  total: 3600,
  depositPaid: 1000,
  remainingBalance: 2600,
  paymentMethod: 'especes',
  status: 'received',
  receivedAt: '01/01/2027 10:00',
  promisedAt: '02 janv. • 17h',
  notes: 'Vérifier les cols',
  ...overrides,
});

/**
 * Texte des flux du PDF : décompresse si le flux est en FlateDecode
 * (navigateur), sinon lit les opérateurs en clair (environnement Node,
 * où jsPDF n'applique pas la compression par défaut).
 */
const pdfInflatedText = (bytes: Buffer): string => {
  const latin = bytes.toString('latin1');
  const streams = [...latin.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)];
  return streams
    .map((match) => {
      try {
        return inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1');
      } catch {
        return match[1];
      }
    })
    .join('\n');
};

const pdfPageBoxes = (bytes: Buffer): Array<[number, number]> => {
  const latin = bytes.toString('latin1');
  return [...latin.matchAll(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(
    (match) => [Number(match[1]), Number(match[2])] as [number, number],
  );
};

const MM_TO_PT = 72 / 25.4;

const generateBytes = async (
  order: LaundryOrder,
  variant: 'client' | 'atelier' = 'client',
  shop: TicketPdfShop = SHOP,
): Promise<Buffer> => {
  const blob = await generateTicketPDF(order, variant, null, shop);
  expect(blob.type).toBe('application/pdf');
  return Buffer.from(await blob.arrayBuffer());
};

describe('pdfGenerator — PDF vectoriel, une page, contenu réel', () => {
  it('reçu client : en-tête, lignes, finitions et reste à payer présents', async () => {
    const bytes = await generateBytes(makeOrder());
    expect(bytes.subarray(0, 4).toString()).toBe('%PDF');

    const boxes = pdfPageBoxes(bytes);
    expect(boxes).toHaveLength(1);
    expect(boxes[0][0]).toBeCloseTo(80 * MM_TO_PT, 1);
    expect(boxes[0][1]).toBeGreaterThan(0);
    expect(boxes[0][1]).toBeLessThanOrEqual(275 * MM_TO_PT + 1);

    const text = pdfInflatedText(bytes);
    expect(text).toContain('PRESSING COCO');
    expect(text).toContain('#TK-2854');
    expect(text).toContain('Chemise');
    expect(text).toContain('Amidonnage moyen');
    expect(text).toContain('RESTE');
    expect(text).toContain('2600');
  });

  it('commande soldée : le tampon SOLDÉ remplace le reste à payer', async () => {
    const bytes = await generateBytes(
      makeOrder({ depositPaid: 3600, remainingBalance: 0 }),
    );
    const text = pdfInflatedText(bytes);
    expect(text).toContain('SOLD');
    expect(text).not.toContain('RESTE');
  });

  it('fiche atelier : production et finitions, aucun montant de reste à payer', async () => {
    const bytes = await generateBytes(makeOrder(), 'atelier');
    const text = pdfInflatedText(bytes);
    expect(text).toContain('FICHE ATELIER');
    expect(text).toContain('PRODUCTION');
    expect(text).toContain('Amidonnage moyen');
    expect(text).not.toContain('RESTE');
    expect(pdfPageBoxes(bytes)).toHaveLength(1);
  });

  it('commande très longue (40 lignes) : toujours une seule page ≤ feuille', async () => {
    const lines = Array.from({ length: 40 }, (_, i) =>
      makeLine({
        id: `l${i + 1}`,
        name: `Article ${String(i + 1).padStart(2, '0')}`,
        finishes: undefined,
      }),
    );
    const bytes = await generateBytes(
      makeOrder({
        lines,
        subtotal: 144000,
        total: 144000,
        depositPaid: 0,
        remainingBalance: 144000,
      }),
    );
    const boxes = pdfPageBoxes(bytes);
    expect(boxes).toHaveLength(1);
    expect(boxes[0][1]).toBeLessThanOrEqual(275 * MM_TO_PT + 1);
    const text = pdfInflatedText(bytes);
    expect(text).toContain('Article 01');
    expect(text).toContain('Article 40');
  });

  it('commande sans ligne : pas d’erreur, une page valide', async () => {
    const bytes = await generateBytes(
      makeOrder({ lines: [], subtotal: 0, total: 0, depositPaid: 0, remainingBalance: 0 }),
    );
    expect(pdfPageBoxes(bytes)).toHaveLength(1);
    expect(pdfInflatedText(bytes)).toContain('#TK-2854');
  });

  it('en-tête et pied de ticket personnalisés : présents sur le reçu client, pied absent de la fiche atelier', async () => {
    const shop: TicketPdfShop = {
      ...SHOP,
      city: 'Abidjan',
      email: 'contact@pressing.test',
      openingHours: 'Lun-Sam 08:00-19:00',
      ticketHeader: 'RCCM CI-ABJ-2027-B-1234',
      ticketFooter: 'Retrait sous 30 jours - Merci de votre confiance',
    };
    const clientBytes = await generateBytes(makeOrder(), 'client', shop);
    const clientText = pdfInflatedText(clientBytes);
    expect(clientText).toContain('RCCM');
    expect(clientText).toContain('Retrait sous 30 jours');
    expect(clientText).toContain('contact@pressing.test');
    expect(clientText).toContain('Lun-Sam');
    expect(pdfPageBoxes(clientBytes)).toHaveLength(1);

    const atelierBytes = await generateBytes(makeOrder(), 'atelier', shop);
    const atelierText = pdfInflatedText(atelierBytes);
    // L'en-tête boutique reste sur les deux exemplaires ; le pied client non.
    expect(atelierText).toContain('RCCM');
    expect(atelierText).not.toContain('Retrait sous 30 jours');
  });

  it('logo illisible ou non pris en charge : repli monogramme, pas d’erreur fatale', async () => {
    const bytes = await generateBytes(makeOrder(), 'client', {
      ...SHOP,
      logoDataUrl: 'data:image/webp;base64,AAAA',
    });
    expect(bytes.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdfInflatedText(bytes)).toContain('PRESSING COCO');
  });
});

describe('toPdfSafeText', () => {
  it('remplace les glyphes décoratifs et la ponctuation typographique', () => {
    expect(toPdfSafeText('★ VIP ✓')).toBe(' VIP ');
    expect(toPdfSafeText('↳ tache')).toBe('> tache');
    expect(toPdfSafeText('l’établissement — 5 − 3')).toBe("l'établissement - 5 - 3");
    expect(toPdfSafeText('cœur €')).toBe('coeur EUR');
    expect(toPdfSafeText('« bonjour »…')).toBe('« bonjour »...');
  });

  it('conserve les accents latins et le séparateur habituel', () => {
    expect(toPdfSafeText('Awa Koné • 2 × 1 500')).toBe('Awa Koné • 2 × 1 500');
  });
});
