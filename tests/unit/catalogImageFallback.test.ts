import { describe, expect, it } from 'vitest';
import { bundledGarmentImageForLegacyKey } from '../../src/lib/garmentCatalog';
import { listMyServiceCatalog } from '../../src/lib/supabaseCatalog';

describe('bundledGarmentImageForLegacyKey', () => {
  it('retrouve la photo embarquée d’un vêtement standard', () => {
    expect(bundledGarmentImageForLegacyKey('pressing:svc-1:c1')).toBeTruthy();
  });

  it('ne renvoie rien pour un vêtement personnalisé ou une clé inconnue', () => {
    expect(bundledGarmentImageForLegacyKey('pressing:svc-1:custom-abc')).toBeUndefined();
    expect(bundledGarmentImageForLegacyKey('blanchisserie:svc-1:c1')).toBeUndefined();
    expect(bundledGarmentImageForLegacyKey(null)).toBeUndefined();
  });
});

describe('listMyServiceCatalog — repli photo', () => {
  it('complète une prestation standard sans image en base', async () => {
    const fakeClient = {
      rpc: async () => ({
        data: [
          {
            id: 'row-1',
            legacy_key: 'pressing:svc-1:c1',
            name: 'Chemise',
            audience_category: 'men',
            service_category: 'pressing',
            pricing_type: 'unit',
            unit_price_xof: 1500,
            unit_label: 'pièce',
            description: null,
            image_url: null,
            sort_order: 1,
          },
        ],
        error: null,
      }),
    };
    const [item] = await listMyServiceCatalog('shop-1', fakeClient as never);
    expect(item.imageUrl).toBeTruthy();
  });
});
