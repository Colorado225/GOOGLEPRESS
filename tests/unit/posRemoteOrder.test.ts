import { describe, expect, it } from 'vitest';
import {
  buildPosRemoteOrderInput,
  fingerprintPosOrderIntent,
  mapLocalPaymentToRemote,
  mapPosLineToRemoteLine,
  remoteOrderLinesToOrderLines,
} from '../../src/lib/posRemoteOrder';
import { DEFAULT_SHOP_SETTINGS } from '../../src/lib/shopSettings';
import type { OrderLine, ShopSettings } from '../../src/types';

const line = (overrides: Partial<OrderLine> = {}): OrderLine => ({
  id: 'cl-1',
  clothingItemId: 'c1',
  name: 'Chemise',
  quantity: 2,
  unitPrice: 1500,
  pricingType: 'unit',
  subtotal: 3000,
  serviceType: 'Lavage + Repassage',
  ...overrides,
});

const settings = (): ShopSettings =>
  mergeSettings({
    ...DEFAULT_SHOP_SETTINGS,
    pressing: {
      services: [{ id: 'lavage', label: 'Lavage + Repassage' }],
      prices: {},
    },
  });

const mergeSettings = (value: ShopSettings): ShopSettings => value;

describe('mapPosLineToRemoteLine', () => {
  it('traduit une ligne pressing à la pièce en clé catalogue stable', () => {
    const remote = mapPosLineToRemoteLine(line(), settings(), 'pressing');
    expect(remote.legacyKey).toBe('pressing:lavage:c1');
    expect(remote.quantity).toBe(2);
    expect(remote.color).toBeNull();
  });

  it('conserve une clé pressing déjà canonique', () => {
    const remote = mapPosLineToRemoteLine(
      line({ clothingItemId: 'pressing:lavage:c1' }),
      settings(),
      'pressing'
    );
    expect(remote.legacyKey).toBe('pressing:lavage:c1');
  });

  it('propage le mode Express d’une ligne mixte', () => {
    const remote = mapPosLineToRemoteLine(
      line({ isExpress: true, color: 'Bleu' }),
      settings(),
      'pressing'
    );
    expect(remote.isExpress).toBe(true);
    expect(remote.color).toBe('Bleu');
  });

  it('laisse la clé blanchisserie inchangée', () => {
    const remote = mapPosLineToRemoteLine(
      line({ clothingItemId: 'bf:lavage-sechage:c1' }),
      settings(),
      'blanchisserie'
    );
    expect(remote.legacyKey).toBe('bf:lavage-sechage:c1');
  });

  it('n’envoie jamais de prix dans la ligne distante', () => {
    const remote = mapPosLineToRemoteLine(line(), settings(), 'pressing');
    expect(Object.keys(remote)).not.toContain('unitPrice');
    expect(Object.keys(remote)).not.toContain('price');
  });
});

describe('buildPosRemoteOrderInput', () => {
  it('injecte l’identifiant distant résolu côté serveur', () => {
    const input = buildPosRemoteOrderInput({
      remoteCustomerId: '00000000-0000-4000-8000-0000000000aa',
      cartLines: [line()],
      shopSettings: settings(),
      serviceCategory: 'pressing',
      shopId: 'shop-1',
      promisedAt: '2027-01-03T12:00:00',
      idempotencyKey: 'pos-test-key',
    });
    expect(input.customerId).toBe('00000000-0000-4000-8000-0000000000aa');
    expect(input.lines[0]?.legacyKey).toBe('pressing:lavage:c1');
  });
});

describe('mapLocalPaymentToRemote', () => {
  it('mappe les quatre moyens du POS vers le journal serveur', () => {
    expect(mapLocalPaymentToRemote('especes')).toEqual({ method: 'cash', provider: 'cash' });
    expect(mapLocalPaymentToRemote('wave')).toEqual({
      method: 'mobile_money',
      provider: 'wave',
    });
    expect(mapLocalPaymentToRemote('momo')).toEqual({
      method: 'mobile_money',
      provider: 'mtn_momo',
    });
    expect(mapLocalPaymentToRemote('om')).toEqual({
      method: 'mobile_money',
      provider: 'orange_money',
    });
  });
});

describe('fingerprintPosOrderIntent', () => {
  it('est stable pour la même intention et change dès qu’un montant change', () => {
    const base = {
      shopId: 'shop-1',
      localCustomerId: 'cust-1',
      lines: [line()],
      total: 3000,
      deposit: 1000,
      paymentMethod: 'wave' as const,
    };
    expect(fingerprintPosOrderIntent(base)).toBe(fingerprintPosOrderIntent({ ...base }));
    expect(fingerprintPosOrderIntent(base)).not.toBe(
      fingerprintPosOrderIntent({ ...base, deposit: 1500 })
    );
    expect(fingerprintPosOrderIntent(base)).not.toBe(
      fingerprintPosOrderIntent({
        ...base,
        lines: [line({ quantity: 3 })],
      })
    );
  });
});

describe('remoteOrderLinesToOrderLines', () => {
  it('relit les lignes canoniques renvoyées par le serveur', () => {
    const lines = remoteOrderLinesToOrderLines({
      lines: [
        {
          legacyKey: 'pressing:lavage:c1',
          name: 'Chemise',
          quantity: 2,
          unitPrice: 1500,
          subtotal: 3000,
          pricingType: 'unit',
          serviceType: 'Lavage + Repassage',
          isExpress: false,
        },
      ],
    } as never);
    expect(lines).toHaveLength(1);
    expect(lines?.[0]?.clothingItemId).toBe('pressing:lavage:c1');
    expect(lines?.[0]?.subtotal).toBe(3000);
  });

  it('refuse une réponse malformée plutôt que d’inventer des lignes', () => {
    expect(remoteOrderLinesToOrderLines({ lines: null } as never)).toBeNull();
    expect(remoteOrderLinesToOrderLines({ lines: [{ name: 'X' }] } as never)).toBeNull();
  });
});
