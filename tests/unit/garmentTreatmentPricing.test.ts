import { describe, expect, it } from 'vitest';
import type { Dispatch, SetStateAction } from 'react';
import { INITIAL_CLOTHING_ITEMS } from '../../src/data/demoData';
import { createCartActions } from '../../src/context/store/cartActions';
import {
  buildFinishCatalogEntries,
  quoteGarmentTreatmentLine,
  resolveFinishPrice,
} from '../../src/lib/garmentTreatmentPricing';
import {
  DEFAULT_PRESSING_SERVICES,
  normalizePressingSettings,
  validatePressingSettings,
} from '../../src/lib/pressing';
import { calculateOrderTotals } from '../../src/lib/pricing';
import { fingerprintPosOrderIntent, mapPosLineToRemoteLine } from '../../src/lib/posRemoteOrder';
import { DEFAULT_FINISH_OPTIONS } from '../../src/lib/treatmentCatalog';
import type { ClothingItem, OrderLine, PressingSettings } from '../../src/types';

const garment = (id: string): ClothingItem => {
  const item = INITIAL_CLOTHING_ITEMS.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`Vêtement ${id} introuvable`);
  return item;
};

const makeSettings = (overrides: Partial<PressingSettings> = {}): PressingSettings => ({
  services: DEFAULT_PRESSING_SERVICES.map((service) => ({ ...service })),
  prices: {},
  finishes: DEFAULT_FINISH_OPTIONS.map((finish) => ({ ...finish })),
  finishPrices: {},
  ...overrides,
});

describe('garmentTreatmentPricing — prix par vêtement et traitement', () => {
  it('hérite du prix de base du vêtement à défaut de prix spécifique (comportement historique)', () => {
    const quote = quoteGarmentTreatmentLine({
      garment: garment('c1'),
      settings: makeSettings(),
      treatmentId: 'wash_iron',
      quantity: 2,
    });
    expect(quote.status).toBe('ok');
    expect(quote.priceSource).toBe('base');
    expect(quote.treatmentUnitPrice).toBe(1500);
    expect(quote.subtotal).toBe(3000);
  });

  it('un prix spécifique configuré prime sur le prix de base', () => {
    const quote = quoteGarmentTreatmentLine({
      garment: garment('c1'),
      settings: makeSettings({ prices: { 'c1:wash_iron': 2000 } }),
      treatmentId: 'wash_iron',
    });
    expect(quote.priceSource).toBe('specific');
    expect(quote.treatmentUnitPrice).toBe(2000);
  });

  it('prix manquant (base 0 sans prix spécifique) : ligne non validable, aucun tarif supposé', () => {
    const unpriced: ClothingItem = { ...garment('c1'), id: 'nouveau-modele', unitPrice: 0 };
    const quote = quoteGarmentTreatmentLine({
      garment: unpriced,
      settings: makeSettings(),
      treatmentId: 'wash_iron',
    });
    expect(quote.status).toBe('price_missing');
    expect(quote.unitPrice).toBeNull();
    expect(quote.subtotal).toBeNull();
  });

  it('prix explicite à 0 : gratuité volontaire configurée, distincte du manquant', () => {
    const unpriced: ClothingItem = { ...garment('c1'), id: 'nouveau-modele', unitPrice: 0 };
    const quote = quoteGarmentTreatmentLine({
      garment: unpriced,
      settings: makeSettings({ prices: { 'nouveau-modele:wash_iron': 0 } }),
      treatmentId: 'wash_iron',
      quantity: 3,
    });
    expect(quote.status).toBe('ok');
    expect(quote.priceSource).toBe('free_configured');
    expect(quote.subtotal).toBe(0);
  });

  it('traitement absent des réglages du pressing : service_inactive', () => {
    const quote = quoteGarmentTreatmentLine({
      garment: garment('c1'),
      settings: makeSettings(),
      treatmentId: 'gentle_wash',
    });
    expect(quote.status).toBe('service_inactive');
  });

  it("le renommage d'un traitement ne casse pas sa résolution (identifiant stable)", () => {
    const settings = makeSettings({
      services: makeSettings().services.map((service) =>
        service.id === 'wash_iron' ? { ...service, label: 'Lavage repassage premium' } : service,
      ),
      prices: { 'c1:wash_iron': 1800 },
    });
    const quote = quoteGarmentTreatmentLine({ garment: garment('c1'), settings, treatmentId: 'wash_iron' });
    expect(quote.status).toBe('ok');
    expect(quote.treatmentLabel).toBe('Lavage repassage premium');
    expect(quote.treatmentUnitPrice).toBe(1800);
  });
});

describe('garmentTreatmentPricing — finitions et amidonnage', () => {
  const withStarch = makeSettings({ finishPrices: { 'c1:starch_medium': 300 } });

  it('chemise lavage + repassage + amidonnage moyen : détail traitement + finition', () => {
    const quote = quoteGarmentTreatmentLine({
      garment: garment('c1'),
      settings: withStarch,
      treatmentId: 'wash_iron',
      quantity: 2,
      finishIds: ['starch_medium'],
    });
    expect(quote.status).toBe('ok');
    expect(quote.treatmentUnitPrice).toBe(1500);
    expect(quote.finishes).toEqual([
      { finishId: 'starch_medium', label: 'Amidonnage moyen', unitPrice: 300, status: 'available' },
    ]);
    expect(quote.unitPrice).toBe(1800);
    expect(quote.subtotal).toBe(3600);
  });

  it('finition sans tarif pour ce vêtement : finish_unavailable', () => {
    const quote = quoteGarmentTreatmentLine({
      garment: garment('c2'),
      settings: withStarch,
      treatmentId: 'wash_iron',
      finishIds: ['starch_medium'],
    });
    expect(quote.status).toBe('finish_unavailable');
    expect(quote.unitPrice).toBeNull();
  });

  it('amidonnage sur nettoyage à sec : finish_unavailable (incompatible)', () => {
    const quote = quoteGarmentTreatmentLine({
      garment: garment('c1'),
      settings: withStarch,
      treatmentId: 'dry_clean',
      finishIds: ['starch_medium'],
    });
    expect(quote.status).toBe('finish_unavailable');
  });

  it('resolveFinishPrice distingue configuré (même 0) et manquant', () => {
    const settings = makeSettings({ finishPrices: { 'c1:starch_light': 0 } });
    expect(resolveFinishPrice('c1', settings, 'starch_light')).toBe(0);
    expect(resolveFinishPrice('c1', settings, 'starch_heavy')).toBeNull();
  });

  it('aucune finition n’est ajoutée automatiquement au devis', () => {
    const quote = quoteGarmentTreatmentLine({
      garment: garment('c1'),
      settings: withStarch,
      treatmentId: 'wash_iron',
    });
    expect(quote.finishes).toEqual([]);
    expect(quote.unitPrice).toBe(1500);
  });

  it('buildFinishCatalogEntries : seules les finitions tarifées, clés pressing-finish sans collision', () => {
    const settings = makeSettings({
      finishPrices: { 'c1:starch_medium': 300, 'c2:starch_medium': 150 },
    });
    const entries = buildFinishCatalogEntries([garment('c1'), garment('c2'), garment('c3')], settings);
    expect(entries.map((entry) => entry.legacyKey)).toEqual([
      'pressing-finish:starch_medium:c1',
      'pressing-finish:starch_medium:c2',
    ]);
    expect(entries[0]).toMatchObject({ unitPrice: 300, name: 'Chemise — Amidonnage moyen' });
  });
});

describe('garmentTreatmentPricing — Express par ligne sur le détail complet', () => {
  it('même commande : seule la ligne Express (finitions comprises) est majorée', () => {
    const settings = makeSettings({ finishPrices: { 'c1:starch_medium': 300 } });
    const normal = quoteGarmentTreatmentLine({
      garment: garment('c1'),
      settings,
      treatmentId: 'wash_iron',
      quantity: 2,
      finishIds: ['starch_medium'],
    });
    const express = quoteGarmentTreatmentLine({
      garment: garment('c2'),
      settings,
      treatmentId: 'dry_clean',
      quantity: 1,
    });
    expect(normal.status).toBe('ok');
    expect(express.status).toBe('ok');
    const lines: Array<Pick<OrderLine, 'subtotal' | 'isExpress'>> = [
      { subtotal: normal.subtotal ?? 0, isExpress: false },
      { subtotal: express.subtotal ?? 0, isExpress: true },
    ];
    const totals = calculateOrderTotals(lines, { pickupOption: 'standard' });
    // 2 × (1500 + 300) = 3600 Normal ; 1500 Express → supplément 1500, total 6600.
    expect(totals.subtotal).toBe(5100);
    expect(totals.expressFee).toBe(1500);
    expect(totals.total).toBe(6600);
  });
});

describe('cartActions — lots indépendants (scénarios B, C, E)', () => {
  const setup = () => {
    let lines: OrderLine[] = [];
    const setCartLines: Dispatch<SetStateAction<OrderLine[]>> = (action) => {
      lines = typeof action === 'function' ? action(lines) : action;
    };
    const actions = createCartActions({
      selectedServiceFilter: 'Lavage + Repassage',
      pickupOption: 'standard',
      selectedGarmentColor: undefined,
      setCartLines,
      setDepositAmount: () => undefined,
      notify: () => undefined,
    });
    return { actions, getLines: () => lines };
  };
  const chemise = garment('c1');
  const starchLight = { finishId: 'starch_light', label: 'Amidonnage léger', unitPrice: 200 };
  const starchHeavy = { finishId: 'starch_heavy', label: 'Amidonnage fort', unitPrice: 500 };

  it('3 chemises Normal amidonnage léger + même ajout Normal : fusion dans le même lot', () => {
    const { actions, getLines } = setup();
    actions.addCartItem(chemise, 'Lavage + Repassage', 3, undefined, {
      treatmentId: 'wash_iron',
      finishes: [starchLight],
    });
    actions.addCartItem(chemise, 'Lavage + Repassage', 1, undefined, {
      treatmentId: 'wash_iron',
      finishes: [starchLight],
    });
    const lines = getLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ quantity: 4, unitPrice: 1700, treatmentUnitPrice: 1500, subtotal: 6800 });
  });

  it('même vêtement, amidonnage fort : lot distinct (aucune fusion)', () => {
    const { actions, getLines } = setup();
    actions.addCartItem(chemise, 'Lavage + Repassage', 1, undefined, {
      treatmentId: 'wash_iron',
      finishes: [starchLight],
    });
    actions.addCartItem(chemise, 'Lavage + Repassage', 1, undefined, {
      treatmentId: 'wash_iron',
      finishes: [starchHeavy],
    });
    const lines = getLines();
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => line.unitPrice)).toEqual([1700, 2000]);
  });

  it('express partiel : 2 chemises Express restent un lot séparé des normales', () => {
    const { actions, getLines } = setup();
    actions.addCartItem(chemise, 'Lavage + Repassage', 3, undefined, {
      treatmentId: 'wash_iron',
      isExpress: false,
    });
    actions.addCartItem(chemise, 'Lavage + Repassage', 2, undefined, {
      treatmentId: 'wash_iron',
      isExpress: true,
    });
    const lines = getLines();
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => [line.quantity, line.isExpress])).toEqual([
      [3, false],
      [2, true],
    ]);
  });

  it('même vêtement, traitements différents : trois lignes distinctes', () => {
    const { actions, getLines } = setup();
    actions.addCartItem(chemise, 'Lavage + Repassage', 1, undefined, { treatmentId: 'wash_iron' });
    actions.addCartItem(chemise, 'Nettoyage à sec', 1, undefined, { treatmentId: 'dry_clean' });
    actions.addCartItem(chemise, 'Repassage seul', 1, undefined, { treatmentId: 'iron_only' });
    expect(getLines()).toHaveLength(3);
  });
});

describe('pressing — normalisation des finitions', () => {
  it('sans réglage de finitions sauvegardé : référentiel par défaut, aucun prix supposé', () => {
    const normalized = normalizePressingSettings({ services: [{ id: 'wash_iron', label: 'Lavage + Repassage' }], prices: {} });
    expect(normalized.finishes).toHaveLength(DEFAULT_FINISH_OPTIONS.length);
    expect(normalized.finishPrices).toEqual({});
  });

  it('conserve les prix de finitions et les désactivations du propriétaire', () => {
    const normalized = normalizePressingSettings({
      services: [{ id: 'wash_iron', label: 'Lavage + Repassage' }],
      prices: {},
      finishes: [{ id: 'starch_medium', label: 'Amidonnage moyen', category: 'starch', isActive: false }],
      finishPrices: { 'c1:starch_medium': 300, invalide: 10 },
    });
    expect(normalized.finishes).toEqual([
      expect.objectContaining({ id: 'starch_medium', isActive: false }),
    ]);
    expect(normalized.finishPrices).toEqual({ 'c1:starch_medium': 300 });
  });

  it('valide les doublons de finitions', () => {
    const settings = makeSettings({
      finishes: [
        { id: 'starch_medium', label: 'Amidonnage moyen', category: 'starch' },
        { id: 'custom', label: 'Amidonnage moyen', category: 'care' },
      ],
    });
    expect(validatePressingSettings(settings)).toMatch(/existe déjà/i);
  });
});

describe('posRemoteOrder — préparation traitement/finitions', () => {
  it('utilise l’identifiant stable du traitement plutôt que le libellé', () => {
    const settings = makeSettings({
      services: makeSettings().services.map((service) =>
        service.id === 'wash_iron' ? { ...service, label: 'Libellé renommé' } : service,
      ),
    });
    const line: OrderLine = {
      id: 'cl-1',
      clothingItemId: 'c1',
      name: 'Chemise',
      quantity: 2,
      unitPrice: 1800,
      subtotal: 3600,
      serviceType: 'Libellé renommé',
      treatmentId: 'wash_iron',
      finishes: [{ finishId: 'starch_medium', label: 'Amidonnage moyen', unitPrice: 300 }],
    };
    const remote = mapPosLineToRemoteLine(line, { pressing: settings } as never, 'pressing');
    expect(remote.legacyKey).toBe('pressing:wash_iron:c1');
    expect(remote.treatmentId).toBe('wash_iron');
    expect(remote.finishes).toEqual([
      { finishId: 'starch_medium', label: 'Amidonnage moyen', unitPrice: 300 },
    ]);
  });

  it('l’empreinte d’intention change quand les finitions changent', () => {
    const base: OrderLine = {
      id: 'cl-1',
      clothingItemId: 'c1',
      name: 'Chemise',
      quantity: 1,
      unitPrice: 1500,
      subtotal: 1500,
      serviceType: 'Lavage + Repassage',
      treatmentId: 'wash_iron',
    };
    const withFinish: OrderLine = {
      ...base,
      unitPrice: 1800,
      subtotal: 1800,
      finishes: [{ finishId: 'starch_medium', label: 'Amidonnage moyen', unitPrice: 300 }],
    };
    const fingerprint = (lines: OrderLine[]) =>
      fingerprintPosOrderIntent({
        shopId: 'shop-1',
        localCustomerId: 'cust-1',
        lines,
        total: 1500,
        deposit: 0,
        paymentMethod: 'especes',
      });
    expect(fingerprint([withFinish])).not.toBe(fingerprint([base]));
  });
});
