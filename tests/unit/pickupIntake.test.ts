import { describe, expect, it } from 'vitest';
import {
  addIntakeComparisonRow,
  buildIntakeComparisonRows,
  compileIntakeLineInputs,
  countIntakeDiscrepancies,
  pickupEstimateHasToWeigh,
  pickupEstimateKnownTotal,
} from '../../src/lib/pickupIntake';
import { remoteOrderToTicketOrder } from '../../src/lib/orderTicketPdf';
import type { RemoteOrder } from '../../src/lib/supabaseOrders';

const declared = [
  {
    catalog_item_id: '11111111-1111-4111-8111-111111111111',
    name: 'Chemise',
    service_label: 'Lavage + repassage',
    service_category: 'pressing',
    quantity: 3,
  },
  {
    catalog_item_id: '22222222-2222-4222-8222-222222222222',
    name: 'Pantalon',
    service_label: 'Nettoyage à sec',
    service_category: 'pressing',
    quantity: 2,
  },
];

const catalogItem = {
  id: '33333333-3333-4333-8333-333333333333',
  legacyKey: null,
  name: 'Veste',
  audienceCategory: 'all',
  serviceCategory: 'pressing' as const,
  pricingType: 'unit' as const,
  unitPriceXof: 4000,
  unitLabel: null,
  description: 'Repassage',
  imageUrl: null,
  sortOrder: 0,
};

describe('contrôle article par article de la réception', () => {
  it('préremplit le contrôle avec les quantités déclarées', () => {
    const rows = buildIntakeComparisonRows(declared);
    expect(rows).toHaveLength(2);
    expect(rows[0].receivedQuantity).toBe('3');
    expect(rows[1].declaredServiceLabel).toBe('Nettoyage à sec');
    expect(rows.every((row) => !row.isAdded)).toBe(true);
  });

  it('compile les lignes saisies sans jamais inclure de prix du navigateur', () => {
    const rows = buildIntakeComparisonRows(declared);
    rows[0].receivedQuantity = '2';
    rows[1].receivedQuantity = '0';
    rows[1].note = 'Non remise';
    const compiled = compileIntakeLineInputs(rows);
    expect(compiled.error).toBeNull();
    expect(compiled.lines).toEqual([
      { declared_catalog_item_id: declared[0].catalog_item_id, catalog_item_id: declared[0].catalog_item_id, received_quantity: 2, note: null },
      { declared_catalog_item_id: declared[1].catalog_item_id, catalog_item_id: declared[1].catalog_item_id, received_quantity: 0, note: 'Non remise' },
    ]);
  });

  it('permet d’ajouter un article réellement remis et refuse les doublons', () => {
    const rows = addIntakeComparisonRow(buildIntakeComparisonRows(declared), catalogItem);
    expect(rows).toHaveLength(3);
    expect(rows[2].isAdded).toBe(true);
    expect(rows[2].declaredCatalogItemId).toBeNull();
    expect(addIntakeComparisonRow(rows, catalogItem)).toHaveLength(3);
  });

  it('refuse une quantité invalide et conserve un message explicite', () => {
    const rows = buildIntakeComparisonRows(declared);
    rows[0].receivedQuantity = 'abc';
    expect(compileIntakeLineInputs(rows).error).toContain('Quantité reçue invalide');
    rows[0].receivedQuantity = '-1';
    expect(compileIntakeLineInputs(rows).error).toBeTruthy();
  });

  it('accepte une quantité décimale pour une prestation au kilo', () => {
    const rows = buildIntakeComparisonRows(declared);
    rows[0].receivedQuantity = '4,5';
    expect(compileIntakeLineInputs(rows).lines?.[0].received_quantity).toBe(4.5);
  });

  it('compte les écarts enregistrés par le serveur', () => {
    const lines = [
      { discrepancy_type: 'none' },
      { discrepancy_type: 'item_missing' },
      { discrepancy_type: 'quantity_diff' },
    ] as unknown as Parameters<typeof countIntakeDiscrepancies>[0];
    expect(countIntakeDiscrepancies(lines)).toBe(2);
  });

  it('lit une estimation serveur figée, y compris les postes à peser', () => {
    expect(pickupEstimateKnownTotal({ known_total_xof: 11500, has_to_weigh: false })).toBe(11500);
    expect(pickupEstimateHasToWeigh({ known_total_xof: 1500, has_to_weigh: true })).toBe(true);
    expect(pickupEstimateKnownTotal(null)).toBeNull();
    expect(pickupEstimateHasToWeigh(null)).toBe(false);
  });
});

describe('ticket officiel issu d’une réception', () => {
  it('réutilise le modèle de commande pour le PDF client', () => {
    const order: RemoteOrder = {
      id: 'order-1',
      legacy_id: null,
      organization_id: 'org-1',
      shop_id: 'shop-1',
      customer_id: 'cust-1',
      ticket_number: 42,
      ticket_label: '#TK-42',
      service_category: 'pressing',
      customer_name_snapshot: 'Awa Koné',
      customer_phone_snapshot: '+2250700000001',
      customer_address_snapshot: 'Cocody',
      lines: [
        {
          catalogItemId: declared[0].catalog_item_id,
          name: 'Chemise',
          quantity: 3,
          unitPrice: 1500,
          subtotal: 4500,
          pricingType: 'unit',
          isExpress: false,
        },
      ],
      subtotal_xof: 4500,
      service_fees_xof: 0,
      collection_fee_xof: 500,
      delivery_fee_xof: 0,
      discount_xof: 0,
      total_xof: 5000,
      deposit_paid_xof: 0,
      remaining_balance_xof: 5000,
      payment_method: 'especes',
      status: 'received',
      received_at: '2027-01-02T10:00:00Z',
      promised_at: '2027-01-05T10:00:00Z',
      ready_at: null,
      delivered_at: null,
      notes: null,
      is_late: false,
      is_urgent: false,
      rack_location_snapshot: null,
      storage_location_id: null,
      storage_location_code_snapshot: null,
      storage_location_label_snapshot: null,
      storage_package_count: null,
      storage_notes: null,
      stored_at: null,
      machine_assigned: null,
      assignee_name_snapshot: null,
      progress_percent: null,
      legacy_sms_sent: false,
      origin: 'home_pickup',
      fulfillment_method: 'counter_pickup',
      collection_address_snapshot: 'Cocody',
      collection_address_details_snapshot: null,
      collection_date: '2027-01-02',
      collection_time_slot: '10:00-12:00',
      delivery_address_snapshot: null,
      delivery_address_details_snapshot: null,
      delivery_date: null,
      delivery_time_slot: null,
      created_by: null,
      created_at: '2027-01-02T10:00:00Z',
      updated_at: '2027-01-02T10:00:00Z',
      idempotency_key: 'pickup-intake-intake-1',
    };
    const ticket = remoteOrderToTicketOrder(order);
    expect(ticket.ticketNumber).toBe('#TK-42');
    expect(ticket.customerName).toBe('Awa Koné');
    expect(ticket.lines).toHaveLength(1);
    expect(ticket.lines[0].subtotal).toBe(4500);
    expect(ticket.total).toBe(5000);
    expect(ticket.remainingBalance).toBe(5000);
  });
});
