import { describe, expect, it } from 'vitest';
import {
  formatCategoryGroupCount,
  groupCartLinesByCategory,
  resolveCartLineCategory,
} from '../../src/lib/cartGrouping';
import type { OrderLine, ShopSettings } from '../../src/types';

const emptyShop: Pick<ShopSettings, 'customGarments' | 'catalogOverrides'> = {
  customGarments: [],
  catalogOverrides: {},
};

const line = (overrides: Partial<OrderLine>): OrderLine => ({
  id: 'l1',
  clothingItemId: 'c1',
  name: 'Chemise',
  quantity: 1,
  pricingType: 'unit',
  unitPrice: 1500,
  subtotal: 1500,
  serviceType: 'Lavage + Repassage',
  ...overrides,
});

describe('cartGrouping', () => {
  it('classe les articles du catalogue, les forfaits, le kilo et la blanchisserie', () => {
    expect(resolveCartLineCategory(line({ clothingItemId: 'c1' }), emptyShop)).toBe('men');
    expect(resolveCartLineCategory(line({ clothingItemId: 'c3' }), emptyShop)).toBe('women');
    expect(
      resolveCartLineCategory(
        line({ clothingItemId: 'pressing:svc:forfait', unitLabel: 'forfait', pricingBasis: 'forfait' }),
        emptyShop
      )
    ).toBe('forfaits');
    expect(
      resolveCartLineCategory(
        line({ clothingItemId: 'pressing:svc:kilo', pricingType: 'kilo', weightKg: 3.5 }),
        emptyShop
      )
    ).toBe('kilo');
    expect(
      resolveCartLineCategory(
        line({ clothingItemId: 'blanchisserie:wash', blanchisserieService: 'wash_only' }),
        emptyShop
      )
    ).toBe('blanchisserie');
  });

  it('regroupe les lignes dans un ordre stable avec sous-totaux Express inclus', () => {
    const groups = groupCartLinesByCategory(
      [
        line({ id: 'l1', clothingItemId: 'c1', quantity: 2, subtotal: 3000, isExpress: true }),
        line({ id: 'l2', clothingItemId: 'c2', name: 'Pantalon', quantity: 1, subtotal: 1500, isExpress: false }),
        line({ id: 'l3', clothingItemId: 'c3', name: 'Robe', quantity: 1, subtotal: 2500, isExpress: false }),
        line({
          id: 'l4',
          clothingItemId: 'pressing:svc:bundle-20',
          name: 'Forfait 20 vêtements',
          quantity: 1,
          unitLabel: 'forfait',
          pricingBasis: 'forfait',
          garments: 20,
          subtotal: 2000,
          isExpress: false,
        }),
      ],
      emptyShop,
      'standard'
    );

    expect(groups.map((g) => g.id)).toEqual(['men', 'women', 'forfaits']);
    expect(groups[0]).toMatchObject({
      label: 'Hommes',
      itemCount: 3,
      expressLineCount: 1,
      baseSubtotal: 4500,
      totalWithExpress: 7500,
    });
    expect(formatCategoryGroupCount(groups[0])).toBe('3 art.');
    expect(formatCategoryGroupCount(groups[2])).toBe('1 forfait');
  });

  it('formate correctement les groupes au poids (kg)', () => {
    const groups = groupCartLinesByCategory(
      [
        line({
          id: 'k1',
          clothingItemId: 'pressing:k:kilo',
          pricingType: 'kilo',
          quantity: 2.5,
          weightKg: 2.5,
          subtotal: 1500,
        }),
      ],
      emptyShop,
      'standard'
    );
    expect(groups[0].id).toBe('kilo');
    expect(formatCategoryGroupCount(groups[0])).toBe('2,5 kg');
  });
});
