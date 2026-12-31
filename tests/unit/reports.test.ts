import { describe, expect, it } from 'vitest';
import { isOrderLate } from '../../src/lib/reports';
import { getLateOrders } from '../../src/lib/alerts';
import type { LaundryOrder } from '../../src/types';

const makeOrder = (overrides: Partial<LaundryOrder> = {}): LaundryOrder => ({
  id: 'ord-1',
  ticketNumber: '#TK-100',
  customerId: 'cust-1',
  customerName: 'Awa Koné',
  customerPhone: '07 00 00 00 00',
  lines: [],
  subtotal: 2000,
  serviceFees: 0,
  discount: 0,
  total: 2000,
  depositPaid: 0,
  remainingBalance: 2000,
  paymentMethod: 'especes',
  status: 'received',
  receivedAt: '30/12/2026 10:00',
  promisedAt: '31 déc. • 17h',
  ...overrides,
});

describe('isOrderLate / getLateOrders', () => {
  const now = new Date('2026-12-31T18:00:00.000Z');

  it('marque automatiquement en retard une commande dont promisedAtISO est dépassée', () => {
    const overdue = makeOrder({ promisedAtISO: '2026-12-31T17:00:00.000Z', status: 'washing' });
    expect(isOrderLate(overdue, now)).toBe(true);
    expect(getLateOrders([overdue], now)).toHaveLength(1);
  });

  it('ne marque pas en retard une commande dont l’échéance n’est pas atteinte', () => {
    const onTime = makeOrder({ promisedAtISO: '2027-01-01T12:00:00.000Z', isLate: true });
    expect(isOrderLate(onTime, now)).toBe(false);
    expect(getLateOrders([onTime], now)).toHaveLength(0);
  });

  it('ne marque jamais en retard une commande déjà remise ou livrée', () => {
    const delivered = makeOrder({
      promisedAtISO: '2026-12-20T12:00:00.000Z',
      isLate: true,
      status: 'delivered',
    });
    expect(isOrderLate(delivered, now)).toBe(false);
  });

  it('conserve le repli sur le drapeau historique isLate sans promisedAtISO', () => {
    expect(isOrderLate(makeOrder({ isLate: true }), now)).toBe(true);
    expect(isOrderLate(makeOrder({ isLate: false }), now)).toBe(false);
    expect(isOrderLate(makeOrder(), now)).toBe(false);
  });
});
