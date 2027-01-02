import { describe, expect, it } from 'vitest';
import { getOrderEventLabel } from '../../src/lib/orderTracking';
import {
  isOrderOperationCode,
  ORDER_OPERATION_LABELS,
} from '../../src/lib/supabaseOrderOperations';

describe('suivi de production et de restitution', () => {
  it('reconnaît les opérations de production autorisées', () => {
    expect(Object.keys(ORDER_OPERATION_LABELS)).toEqual([
      'washing',
      'dry_cleaning',
      'ironing',
      'finishing',
      'quality_control',
    ]);
    expect(isOrderOperationCode('quality_control')).toBe(true);
    expect(isOrderOperationCode('unknown')).toBe(false);
  });

  it('libelle les événements de production et de livraison', () => {
    expect(getOrderEventLabel({
      event_type: 'order.line_operation_completed',
      from_status: null,
      to_status: null,
      payload: { operation: 'quality_control', line_index: 1 },
    })).toBe('Atelier : Contrôle qualité validé');
    expect(getOrderEventLabel({
      event_type: 'order.delivery_requested',
      from_status: 'ready',
      to_status: 'ready',
    })).toBe('Livraison demandée');
    expect(getOrderEventLabel({
      event_type: 'order.counter_pickup_chosen',
      from_status: 'ready',
      to_status: 'ready',
    })).toBe('Retrait au comptoir choisi');
    expect(getOrderEventLabel({
      event_type: 'order.delivered_at_home',
      from_status: 'ready',
      to_status: 'delivered',
    })).toBe('Livraison à domicile confirmée');
  });
});
