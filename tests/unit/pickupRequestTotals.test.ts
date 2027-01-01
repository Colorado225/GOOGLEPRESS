import { describe, expect, it } from 'vitest';
import { computePickupRequestTotal } from '../../src/lib/pickupRequestTotals';
import { countPendingPickups, diffNewPendingPickups } from '../../src/lib/pickupRequestAlerts';

const catalog = [
  { id: 'a', unitPriceXof: 1500, pricingType: 'unit' as const },
  { id: 'b', unitPriceXof: 5000, pricingType: 'unit' as const },
  { id: 'k', unitPriceXof: 2000, pricingType: 'kilo' as const },
];

describe('computePickupRequestTotal', () => {
  it('additionne prix × quantité pour des lignes à la pièce', () => {
    const result = computePickupRequestTotal(
      [
        { catalog_item_id: 'a', quantity: 3 },
        { catalog_item_id: 'b', quantity: 2 },
      ],
      catalog
    );
    expect(result).toEqual({ totalXof: 14500, pricedLines: 2, unpricedLines: 0 });
  });

  it('renvoie null si une ligne est au kilo', () => {
    const result = computePickupRequestTotal(
      [
        { catalog_item_id: 'a', quantity: 1 },
        { catalog_item_id: 'k', quantity: 1 },
      ],
      catalog
    );
    expect(result.totalXof).toBeNull();
    expect(result.unpricedLines).toBe(1);
  });

  it('renvoie null si une prestation est introuvable dans le catalogue', () => {
    const result = computePickupRequestTotal([{ catalog_item_id: 'zz', quantity: 1 }], catalog);
    expect(result.totalXof).toBeNull();
  });

  it('renvoie null pour une demande vide', () => {
    expect(computePickupRequestTotal([], catalog).totalXof).toBeNull();
  });
});

describe('alertes de demandes', () => {
  const requests = [
    { id: 'r1', status: 'pending', contact_name: 'Awa' },
    { id: 'r2', status: 'confirmed', contact_name: 'Koffi' },
    { id: 'r3', status: 'pending', contact_name: 'Ama' },
  ];

  it('compte seulement les demandes à traiter', () => {
    expect(countPendingPickups(requests)).toBe(2);
  });

  it('n’alerte pas à l’ouverture pour les demandes déjà en attente', () => {
    expect(diffNewPendingPickups(requests, new Set(), false)).toEqual([]);
  });

  it('alerte une seule fois pour une nouvelle demande en attente', () => {
    const fresh = diffNewPendingPickups(requests, new Set(['r1']), true);
    expect(fresh.map((request) => request.id)).toEqual(['r3']);
  });
});
