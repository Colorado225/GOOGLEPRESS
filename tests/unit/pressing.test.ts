import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRESSING_SERVICES,
  EMPTY_PRESSING_SETTINGS,
  buildPressingCatalogEntries,
  getDefaultGarmentWeightKg,
  getPressingServiceLabel,
  hasPressingPrice,
  normalizePressingSettings,
  pressingPriceKey,
  quotePressingGarmentBundle,
  quotePressingWeightService,
  quotePressingWeightWithGarments,
  resolvePressingPrice,
  validatePressingSettings,
} from '../../src/lib/pressing';
import type { ClothingItem, PressingSettings } from '../../src/types';

const item = (overrides: Partial<ClothingItem> = {}): ClothingItem => ({
  id: 'c1',
  name: 'Chemise',
  category: 'men',
  serviceCategory: 'pressing',
  unitPrice: 1500,
  pricingType: 'unit',
  unitLabel: 'pièce',
  emoji: '👔',
  ...overrides,
});

const settings = (overrides: Partial<PressingSettings> = {}): PressingSettings => ({
  services: DEFAULT_PRESSING_SERVICES.map((service) => ({ ...service })),
  prices: {},
  ...overrides,
});

describe('normalizePressingSettings', () => {
  it('retombe sur les prestations par défaut quand rien n’est enregistré', () => {
    const normalized = normalizePressingSettings(undefined);
    expect(normalized.services.map((service) => service.label)).toEqual([
      'Lavage + Repassage',
      'Nettoyage à sec',
      'Repassage seul',
      'Teinture',
    ]);
    expect(normalized.prices).toEqual({});
  });

  it('écarte les libellés vides et les doublons d’identifiant', () => {
    const normalized = normalizePressingSettings({
      services: [
        { id: 'a', label: '  Nettoyage à sec  ' },
        { id: 'a', label: 'Doublon' },
        { id: 'b', label: '   ' },
        { id: 'c', label: 'Teinture' },
      ],
    });
    expect(normalized.services).toEqual([
      { id: 'a', label: 'Nettoyage à sec' },
      { id: 'c', label: 'Teinture' },
    ]);
  });

  it('ignore les prix hors bornes ou mal formés', () => {
    const normalized = normalizePressingSettings({
      prices: {
        'c1:wash_iron': 2500,
        'c2:dry_clean': -10,
        'c3:dye': 'beaucoup',
        'clé-sans-deux-points': 1000,
        'c4:iron_only': 2000,
      },
    });
    expect(normalized.prices).toEqual({ 'c1:wash_iron': 2500, 'c4:iron_only': 2000 });
  });

  it('ne casse pas sur une sauvegarde corrompue', () => {
    expect(normalizePressingSettings('n’importe quoi').services).toHaveLength(4);
    expect(normalizePressingSettings({ services: 42, prices: 'non' }).prices).toEqual({});
  });

  it('conserve les modèles au kilo et au forfait, sans polluer les prestations à la pièce', () => {
    const normalized = normalizePressingSettings({
      services: [
        { id: 'piece', label: 'Chemise', kiloPrice: 900 },
        { id: 'kilo', label: 'Lavage au kilo', pricingMode: 'kilo', kiloPrice: 600 },
        {
          id: 'forfait',
          label: 'Forfait famille',
          pricingMode: 'forfait',
          packageWeightKg: 5,
          packagePrice: 2500,
          extraKiloPrice: 600,
        },
      ],
    });

    expect(normalized.services).toEqual([
      { id: 'piece', label: 'Chemise' },
      { id: 'kilo', label: 'Lavage au kilo', pricingMode: 'kilo', kiloPrice: 600 },
      {
        id: 'forfait',
        label: 'Forfait famille',
        pricingMode: 'forfait',
        packageWeightKg: 5,
        packagePrice: 2500,
        extraKiloPrice: 600,
      },
    ]);
  });
});

describe('validatePressingSettings', () => {
  it('accepte les réglages par défaut', () => {
    expect(validatePressingSettings(settings())).toBeNull();
  });

  it('refuse une liste vide, un nom vide et un doublon', () => {
    expect(validatePressingSettings(settings({ services: [] }))).toMatch(/au moins un/);
    expect(
      validatePressingSettings(settings({ services: [{ id: 'a', label: '  ' }] }))
    ).toMatch(/nom/);
    expect(
      validatePressingSettings(
        settings({
          services: [
            { id: 'a', label: 'Teinture' },
            { id: 'b', label: 'teinture' },
          ],
        })
      )
    ).toMatch(/existe déjà/);
  });

  it('refuse un prix négatif', () => {
    expect(validatePressingSettings(settings({ prices: { 'c1:dye': -5 } }))).toMatch(/invalide/);
  });

  it('exige les tarifs et le poids propres au modèle choisi', () => {
    expect(
      validatePressingSettings(
        settings({ services: [{ id: 'k', label: 'Linge au kilo', pricingMode: 'kilo' }] })
      )
    ).toMatch(/prix au kilo/);
    expect(
      validatePressingSettings(
        settings({
          services: [{ id: 'f', label: 'Forfait', pricingMode: 'forfait', packagePrice: 2500 }],
        })
      )
    ).toMatch(/poids couvert/);
    expect(
      validatePressingSettings(
        settings({
          services: [
            {
              id: 'f',
              label: 'Forfait',
              pricingMode: 'forfait',
              packageWeightKg: 5,
              packagePrice: 2500,
              extraKiloPrice: -1,
            },
          ],
        })
      )
    ).toMatch(/kilo supplémentaire/);
  });
});

describe('resolvePressingPrice', () => {
  it('utilise le prix réglé pour la prestation', () => {
    const priced = settings({ prices: { [pressingPriceKey('c1', 'dry_clean')]: 2500 } });
    expect(resolvePressingPrice(item(), priced, 'dry_clean')).toBe(2500);
    expect(hasPressingPrice(priced, 'c1', 'dry_clean')).toBe(true);
  });

  it('retombe sur le prix de base du catalogue', () => {
    expect(resolvePressingPrice(item(), settings(), 'dry_clean')).toBe(1500);
    expect(hasPressingPrice(settings(), 'c1', 'dry_clean')).toBe(false);
  });

  it('expose le libellé d’une prestation', () => {
    expect(getPressingServiceLabel(settings(), 'dry_clean')).toBe('Nettoyage à sec');
    expect(getPressingServiceLabel(settings(), 'inconnue')).toBe('');
  });
});

describe('buildPressingCatalogEntries', () => {
  it('génère un article par vêtement et par prestation, à clé stable', () => {
    const items = [item(), item({ id: 'c2', name: 'Pantalon', unitPrice: 1500 })];
    const entries = buildPressingCatalogEntries(items, settings());
    expect(entries).toHaveLength(8);
    expect(entries[0]).toMatchObject({
      legacyKey: 'pressing:wash_iron:c1',
      name: 'Chemise — Lavage + Repassage',
      unitPrice: 1500,
      serviceType: 'Lavage + Repassage',
    });
  });

  it('applique les prix réglés et ignore les articles blanchisserie', () => {
    const items = [item(), item({ id: 'b1', serviceCategory: 'blanchisserie' })];
    const entries = buildPressingCatalogEntries(
      items,
      settings({ prices: { [pressingPriceKey('c1', 'dry_clean')]: 3000 } })
    );
    expect(entries).toHaveLength(4);
    expect(entries.every((entry) => entry.legacyKey.includes(':c1'))).toBe(true);
    const dryClean = entries.find((entry) => entry.legacyKey === 'pressing:dry_clean:c1')!;
    expect(dryClean.unitPrice).toBe(3000);
  });

  it('génère les articles serveur au kilo, au forfait et pour les kilos supplémentaires', () => {
    const entries = buildPressingCatalogEntries(
      [item()],
      settings({
        services: [
          { id: 'piece', label: 'Chemise' },
          { id: 'kilo', label: 'Lavage au kilo', pricingMode: 'kilo', kiloPrice: 600 },
          {
            id: 'forfait',
            label: 'Forfait famille',
            pricingMode: 'forfait',
            packageWeightKg: 5,
            packagePrice: 2500,
            extraKiloPrice: 600,
          },
        ],
      })
    );

    expect(entries).toHaveLength(4);
    expect(entries.map((entry) => [entry.legacyKey, entry.pricingType, entry.unitPrice])).toEqual([
      ['pressing:piece:c1', 'unit', 1500],
      ['pressing:kilo:kilo', 'kilo', 600],
      ['pressing:forfait:forfait', 'unit', 2500],
      ['pressing:forfait:forfait-extra', 'kilo', 600],
    ]);
  });

  it('ne produit rien sans prestation', () => {
    expect(buildPressingCatalogEntries([item()], settings({ services: [] }))).toEqual([]);
  });
});

describe('quotePressingWeightService', () => {
  it('facture le poids exact au kilo, avec arrondi au FCFA', () => {
    const { quote, error } = quotePressingWeightService(
      { id: 'k', label: 'Lavage au kilo', pricingMode: 'kilo', kiloPrice: 600 },
      2.5
    );

    expect(error).toBeNull();
    expect(quote?.total).toBe(1500);
    expect(quote?.blocks).toHaveLength(1);
    expect(quote?.blocks[0]).toMatchObject({ kind: 'kilo', weightKg: 2.5, subtotal: 1500 });
    expect(quote?.blocks[0].item.pricingType).toBe('kilo');
  });

  it('facture un forfait fixe sans inventer de kilos supplémentaires sous le seuil', () => {
    const { quote, error } = quotePressingWeightService(
      {
        id: 'f',
        label: 'Forfait famille',
        pricingMode: 'forfait',
        packageWeightKg: 5,
        packagePrice: 2500,
        extraKiloPrice: 600,
      },
      4
    );

    expect(error).toBeNull();
    expect(quote?.total).toBe(2500);
    expect(quote?.blocks).toHaveLength(1);
    expect(quote?.blocks[0]).toMatchObject({ kind: 'forfait', weightKg: 4, subtotal: 2500 });
  });

  it('sépare le forfait et les kilos supplémentaires au-delà du seuil', () => {
    const { quote, error } = quotePressingWeightService(
      {
        id: 'f',
        label: 'Forfait famille',
        pricingMode: 'forfait',
        packageWeightKg: 5,
        packagePrice: 2500,
        extraKiloPrice: 600,
      },
      6.5
    );

    expect(error).toBeNull();
    expect(quote?.total).toBe(3400);
    expect(quote?.blocks.map((block) => [block.kind, block.weightKg, block.subtotal])).toEqual([
      ['forfait', 5, 2500],
      ['extra', 1.5, 900],
    ]);
  });

  it('bloque un dépassement sans tarif supplémentaire et un poids invalide', () => {
    const service = {
      id: 'f',
      label: 'Forfait famille',
      pricingMode: 'forfait' as const,
      packageWeightKg: 5,
      packagePrice: 2500,
    };
    expect(quotePressingWeightService(service, 6).quote).toBeNull();
    expect(quotePressingWeightService(service, 6).error).toMatch(/limité à 5 kg/);
    expect(quotePressingWeightService(service, 0).error).toMatch(/poids/);
  });
});

describe('réglages par défaut', () => {
  it('ne contient aucun tarif inventé', () => {
    expect(EMPTY_PRESSING_SETTINGS.prices).toEqual({});
  });

  it('propose les quatre traitements demandés, sans Express 24h', () => {
    const labels = EMPTY_PRESSING_SETTINGS.services.map((service) => service.label);
    expect(labels).toEqual([
      'Lavage + Repassage',
      'Nettoyage à sec',
      'Repassage seul',
      'Teinture',
    ]);
    expect(labels.some((label) => /express/i.test(label))).toBe(false);
  });
});

describe('garment_bundle (forfait au nombre de vêtements)', () => {
  it('normalise et valide les paliers de vêtements', () => {
    const normalized = normalizePressingSettings({
      services: [
        {
          id: 'bundle_wash',
          label: 'Lavage simple',
          pricingMode: 'garment_bundle',
          garmentTiers: [
            { id: 'gt-20', garments: 20, price: 2000 },
            { id: 'gt-10', garments: 10, price: 1200 },
            { id: 'gt-dup', garments: 20, price: 2500 },
          ],
          extraGarmentPrice: 150,
        },
      ],
    });
    expect(normalized.services[0].garmentTiers).toEqual([
      { id: 'gt-10', garments: 10, price: 1200 },
      { id: 'gt-20', garments: 20, price: 2000 },
    ]);
    expect(normalized.services[0].extraGarmentPrice).toBe(150);
    expect(validatePressingSettings(normalized)).toBeNull();
  });

  it('génère les entrées catalogue pour chaque palier et les pièces supplémentaires', () => {
    const entries = buildPressingCatalogEntries(
      [item()],
      settings({
        services: [
          {
            id: 'bundle_wash',
            label: 'Lavage simple',
            pricingMode: 'garment_bundle',
            garmentTiers: [
              { id: 'gt-10', garments: 10, price: 1200 },
              { id: 'gt-20', garments: 20, price: 2000 },
            ],
            extraGarmentPrice: 150,
          },
        ],
      })
    );
    expect(entries.map((e) => [e.legacyKey, e.pricingType, e.unitPrice])).toEqual([
      ['pressing:bundle_wash:bundle-10', 'unit', 1200],
      ['pressing:bundle_wash:bundle-20', 'unit', 2000],
      ['pressing:bundle_wash:bundle-extra', 'unit', 150],
    ]);
  });

  it('calcule la combinaison la moins chère de paliers + pièces sup.', () => {
    const service = {
      id: 'bundle_wash',
      label: 'Lavage simple',
      pricingMode: 'garment_bundle' as const,
      garmentTiers: [
        { id: 'gt-10', garments: 10, price: 1200 },
        { id: 'gt-20', garments: 20, price: 2000 },
      ],
      extraGarmentPrice: 150,
    };

    // Palier exact
    const exact = quotePressingGarmentBundle(service, 20);
    expect(exact.error).toBeNull();
    expect(exact.quote?.total).toBe(2000);
    expect(exact.quote?.averagePerGarment).toBe(100);

    // 25 vêtements : 1x20 (2000) + 5x150 (750) = 2750 < 1x20 + 1x10 (3200)
    const mixed = quotePressingGarmentBundle(service, 25);
    expect(mixed.error).toBeNull();
    expect(mixed.quote?.total).toBe(2750);
    expect(mixed.quote?.blocks.map((b) => [b.kind, b.quantity, b.garments, b.subtotal])).toEqual([
      ['forfait', 1, 20, 2000],
      ['extra', 5, 5, 750],
    ]);

    // 19 vêtements : 1x20 (2000) < 1x10 (1200) + 9x150 (1350 = 2550)
    const smarter = quotePressingGarmentBundle(service, 19);
    expect(smarter.quote?.total).toBe(2000);
  });

  it('signale clairement l’absence de palier ou de prix unitaire', () => {
    expect(
      validatePressingSettings(
        settings({
          services: [
            { id: 'empty', label: 'Vide', pricingMode: 'garment_bundle', garmentTiers: [] },
          ],
        })
      )
    ).toMatch(/palier/i);
    expect(
      quotePressingGarmentBundle(
        { id: 'b', label: 'Bundle', pricingMode: 'garment_bundle', garmentTiers: [] },
        5
      ).quote
    ).toBeNull();
  });
});

describe('quotePressingWeightWithGarments (paliers de poids + excédent à la pièce)', () => {
  const chemise = item({ id: 'c1', name: 'Chemise', unitPrice: 1500 });
  const costume = item({ id: 'c4', name: 'Costume', unitPrice: 4000 });
  const pantalon = item({ id: 'c2', name: 'Pantalon', unitPrice: 1500 });

  const tieredService = {
    id: 'kilo_tiers',
    label: 'Lavage au poids',
    pricingMode: 'forfait' as const,
    weightTiers: [
      { id: 'wt-10', weightKg: 10, price: 5000 },
      { id: 'wt-20', weightKg: 20, price: 6000 },
    ],
    excessPricingMode: 'per_garment' as const,
    excessServiceId: 'wash_iron',
  };

  const fullSettings = settings({
    services: [
      { id: 'wash_iron', label: 'Lavage + Repassage' },
      tieredService,
    ],
    prices: {
      [pressingPriceKey('c1', 'wash_iron')]: 1200,
      [pressingPriceKey('c4', 'wash_iron')]: 4500,
    },
  });

  it('retombe sur le poids indicatif par défaut et respecte defaultWeightKg', () => {
    expect(getDefaultGarmentWeightKg(chemise)).toBe(0.25);
    expect(getDefaultGarmentWeightKg({ id: 'custom-1', defaultWeightKg: 0.7 })).toBe(0.7);
    expect(getDefaultGarmentWeightKg({ id: 'unknown' })).toBe(0.35);
  });

  it('facture le palier exact sans excédent sous le seuil', () => {
    const { quote, error } = quotePressingWeightWithGarments(
      tieredService,
      fullSettings,
      [{ item: chemise, quantity: 10, unitWeightKg: 0.25 }],
      'wt-10'
    );
    expect(error).toBeNull();
    expect(quote?.totalWeightKg).toBe(2.5);
    expect(quote?.excessWeightKg).toBe(0);
    expect(quote?.total).toBe(5000);
    expect(quote?.blocks).toHaveLength(1);
    expect(quote?.blocks[0]).toMatchObject({ kind: 'forfait', garments: 10, subtotal: 5000 });
  });

  it('facture l’excédent à la pièce selon le type de vêtement et recommande le palier supérieur moins cher', () => {
    // 10 pantalons (5 kg) + 4 costumes (4.8 kg) = 9.8 kg, puis + 1 costume (1.2 kg) = 11 kg
    const { quote, error } = quotePressingWeightWithGarments(
      tieredService,
      fullSettings,
      [
        { item: pantalon, quantity: 10, unitWeightKg: 0.5 },
        { item: costume, quantity: 5, unitWeightKg: 1.2 },
      ],
      'wt-10'
    );
    expect(error).toBeNull();
    expect(quote?.totalWeightKg).toBe(11);
    expect(quote?.excessWeightKg).toBe(1);
    // 10 kg = 5000 + 1 costume excédent (4500) = 9500
    expect(quote?.total).toBe(9500);
    expect(quote?.blocks.map((b) => [b.kind, b.quantity, b.subtotal])).toEqual([
      ['forfait', 1, 5000],
      ['per_garment', 1, 4500],
    ]);
    // Recommande automatiquement le palier 20 kg à 6000 (économie 3500)
    expect(quote?.recommendedTier?.id).toBe('wt-20');
    expect(quote?.savingsWithRecommended).toBe(3500);

    // En mode automatique, sélectionne directement le palier 20 kg
    const autoQuote = quotePressingWeightWithGarments(tieredService, fullSettings, [
      { item: pantalon, quantity: 10, unitWeightKg: 0.5 },
      { item: costume, quantity: 5, unitWeightKg: 1.2 },
    ]);
    expect(autoQuote.quote?.selectedTier?.id).toBe('wt-20');
    expect(autoQuote.quote?.total).toBe(6000);
    expect(autoQuote.quote?.recommendedTier).toBeNull();
  });

  it('gère aussi l’excédent au kilo supplémentaire quand configuré en mode kilo', () => {
    const kiloExcessService = {
      id: 'kilo_extra',
      label: 'Forfait kilo',
      pricingMode: 'forfait' as const,
      weightTiers: [{ id: 'wt-10', weightKg: 10, price: 5000 }],
      excessPricingMode: 'kilo' as const,
      extraKiloPrice: 600,
    };
    const { quote, error } = quotePressingWeightWithGarments(
      kiloExcessService,
      fullSettings,
      [{ item: costume, quantity: 10, unitWeightKg: 1.2 }]
    );
    expect(error).toBeNull();
    expect(quote?.totalWeightKg).toBe(12);
    expect(quote?.excessWeightKg).toBe(2);
    expect(quote?.total).toBe(6200);
    expect(quote?.blocks.map((b) => [b.kind, b.weightKg, b.subtotal])).toEqual([
      ['forfait', 10, 5000],
      ['extra', 2, 1200],
    ]);
  });
});

