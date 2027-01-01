import { describe, expect, it } from 'vitest';
import type { Dispatch, SetStateAction } from 'react';
import { createCartActions } from '../../src/context/store/cartActions';
import { quotePressingGarmentBundle, quotePressingWeightService } from '../../src/lib/pressing';
import { calculateOrderTotals } from '../../src/lib/pricing';
import type { OrderLine, PressingServiceType } from '../../src/types';

const setup = () => {
  let lines: OrderLine[] = [];
  const setCartLines: Dispatch<SetStateAction<OrderLine[]>> = (action) => {
    lines = typeof action === 'function' ? action(lines) : action;
  };
  const actions = createCartActions({
    selectedServiceFilter: 'Forfait famille',
    pickupOption: 'standard',
    selectedGarmentColor: undefined,
    setCartLines,
    setDepositAmount: () => undefined,
    notify: () => undefined,
  });
  return { actions, getLines: () => lines };
};

const packageService: PressingServiceType = {
  id: 'family',
  label: 'Forfait famille',
  pricingMode: 'forfait',
  packageWeightKg: 5,
  packagePrice: 2500,
  extraKiloPrice: 600,
};

const addQuote = (
  actions: ReturnType<typeof setup>['actions'],
  weightKg: number,
  isExpress = false
) => {
  const { quote, error } = quotePressingWeightService(packageService, weightKg);
  expect(error).toBeNull();
  for (const block of quote?.blocks ?? []) {
    actions.addCartItem(block.item, packageService.label, block.quantity, block.weightKg, {
      isExpress,
      ...(block.kind === 'forfait'
        ? { weightKg: block.weightKg, pricingBasis: 'forfait' as const }
        : {}),
    });
  }
};

describe('cartActions — prestations Pressing au poids', () => {
  it('conserve forfait, kilos supplémentaires et majoration de la seule ligne Express', () => {
    const { actions, getLines } = setup();
    addQuote(actions, 6.5);

    let lines = getLines();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ quantity: 1, weightKg: 5, subtotal: 2500 });
    expect(lines[1]).toMatchObject({ quantity: 1.5, weightKg: 1.5, subtotal: 900 });

    actions.setCartLineExpress(lines[1].id, true);
    lines = getLines();
    expect(calculateOrderTotals(lines, { pickupOption: 'standard' })).toMatchObject({
      subtotal: 3400,
      expressFee: 900,
      total: 4300,
    });
  });

  it('fusionne les lots identiques en additionnant leurs poids et leurs sous-totaux', () => {
    const { actions, getLines } = setup();
    addQuote(actions, 6.5);
    addQuote(actions, 6.5);

    const lines = getLines();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ quantity: 2, weightKg: 10, subtotal: 5000 });
    expect(lines[1]).toMatchObject({ quantity: 3, weightKg: 3, subtotal: 1800 });

    actions.setCartLineExpress(lines[0].id, true);
    actions.updateCartItemQty(lines[0].id, 1);
    const updated = getLines().find((line) => line.unitLabel === 'forfait');
    expect(updated).toMatchObject({ quantity: 3, weightKg: 15, subtotal: 7500, isExpress: true });
  });

  it('ajoute un forfait au nombre de vêtements avec pièces supplémentaires et Express ciblé', () => {
    const { actions, getLines } = setup();
    const bundleService: PressingServiceType = {
      id: 'bundle_wash',
      label: 'Lavage simple',
      pricingMode: 'garment_bundle',
      garmentTiers: [{ id: 'gt-20', garments: 20, price: 2000 }],
      extraGarmentPrice: 150,
    };
    const { quote, error } = quotePressingGarmentBundle(bundleService, 23);
    expect(error).toBeNull();
    for (const block of quote?.blocks ?? []) {
      actions.addCartItem(block.item, bundleService.label, block.quantity, undefined, {
        isExpress: block.kind === 'extra',
        garments: block.garments,
        pricingBasis: block.kind === 'forfait' ? 'forfait' : 'per_garment',
      });
    }

    const lines = getLines();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ quantity: 1, garments: 20, subtotal: 2000, isExpress: false });
    expect(lines[1]).toMatchObject({ quantity: 3, garments: 3, subtotal: 450, isExpress: true });
    expect(calculateOrderTotals(lines, { pickupOption: 'standard' })).toMatchObject({
      subtotal: 2450,
      expressFee: 450,
      total: 2900,
    });
  });
});
