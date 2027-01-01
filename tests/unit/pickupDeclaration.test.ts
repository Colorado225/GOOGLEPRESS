import { describe, expect, it } from 'vitest';
import {
  createMyPickupDeclaration,
  readPickupDeclaredItems,
} from '../../src/lib/supabaseCustomerServices';

const baseInput = {
  shopId: '00000000-0000-4000-8000-000000000001',
  customerId: '00000000-0000-4000-8000-000000000002',
  address: 'Rue des Jardins, Cocody',
  requestedDate: '2027-01-05',
  requestedTimeSlot: '08:00-10:00' as const,
  location: null,
};

describe('readPickupDeclaredItems', () => {
  it('lit les lignes déclarées sans aucun prix', () => {
    const items = readPickupDeclaredItems({
      declared_items: [
        {
          catalog_item_id: 'a1',
          name: 'Chemise',
          service_label: 'Nettoyage',
          service_category: 'pressing',
          quantity: 2,
          unit_price_xof: 1500,
        },
      ],
    });
    expect(items).toEqual([
      {
        catalog_item_id: 'a1',
        name: 'Chemise',
        service_label: 'Nettoyage',
        service_category: 'pressing',
        quantity: 2,
      },
    ]);
  });

  it('retourne une liste vide pour une ancienne demande', () => {
    expect(readPickupDeclaredItems({})).toEqual([]);
    expect(readPickupDeclaredItems({ declared_items: 'oops' })).toEqual([]);
  });
});

describe('createMyPickupDeclaration — validations locales', () => {
  const fakeClient = { rpc: () => Promise.reject(new Error('ne doit pas être appelé')) };

  it('refuse une clé d’idempotence trop courte sans appeler la base', async () => {
    await expect(
      createMyPickupDeclaration(
        { ...baseInput, items: [{ catalogItemId: 'a1', quantity: 1 }], idempotencyKey: 'court' },
        fakeClient as never
      )
    ).rejects.toThrow(/idempotence/i);
  });

  it('refuse une déclaration sans vêtement', async () => {
    await expect(
      createMyPickupDeclaration(
        { ...baseInput, items: [], idempotencyKey: 'pickup-decl-0001' },
        fakeClient as never
      )
    ).rejects.toThrow(/au moins un vêtement/i);
  });
});
