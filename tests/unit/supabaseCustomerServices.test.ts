import { describe, expect, it, vi } from 'vitest';
import {
  createMyPickupRequest,
  createMyPickupWithOrder,
  getPickupTimelineSteps,
  pickupRequestGeoPoint,
  type CreateMyPickupRequestInput,
  type CreateMyPickupWithOrderInput,
  type RemotePickupRequest,
} from '../../src/lib/supabaseCustomerServices';
import type { Tables } from '../../src/lib/database.types';
import type { PickupLocation } from '../../src/types';

const LOCATION: PickupLocation = {
  latitude: 5.359987,
  longitude: -4.008312,
  accuracyM: 12,
  source: 'device',
  capturedAt: '2027-01-01T10:00:00.000Z',
};

const pickupRow = (overrides: Partial<Tables<'pickup_requests'>> = {}): Tables<'pickup_requests'> =>
  ({
    id: '11111111-1111-4111-8111-111111111111',
    organization_id: '22222222-2222-4222-8222-222222222222',
    shop_id: '33333333-3333-4333-8333-333333333333',
    customer_id: '44444444-4444-4444-8444-444444444444',
    address: 'Rue des Jardins, Cocody',
    address_details: null,
    requested_date: '2027-01-02',
    requested_time_slot: '08:00-10:00',
    estimated_bags: 2,
    instructions: null,
    status: 'pending',
    location_latitude: null,
    location_longitude: null,
    location_accuracy_m: null,
    location_source: null,
    location_recorded_at: null,
    ...overrides,
  }) as unknown as Tables<'pickup_requests'>;

const baseInput: CreateMyPickupRequestInput = {
  shopId: '33333333-3333-4333-8333-333333333333',
  customerId: '44444444-4444-4444-8444-444444444444',
  address: 'Rue des Jardins, Cocody',
  addressDetails: null,
  requestedDate: '2027-01-02',
  requestedTimeSlot: '08:00-10:00',
  estimatedBags: 2,
  instructions: null,
  idempotencyKey: 'test-pickup-1',
};

type RpcResult = { data: Tables<'pickup_requests'> | null; error: { code?: string; message: string } | null };

const fakeClient = (results: RpcResult[]) => {
  const rpc = vi.fn(async (..._args: unknown[]) =>
    results.shift() ?? { data: null, error: { message: 'réponses épuisées' } },
  );
  return {
    client: { rpc } as unknown as Parameters<typeof createMyPickupRequest>[1],
    rpc,
  };
};

const rpcArgsAt = (
  rpc: ReturnType<typeof fakeClient>['rpc'],
  index: number,
): Record<string, unknown> => rpc.mock.calls[index]?.[1] as unknown as Record<string, unknown>;

describe('supabaseCustomerServices — createMyPickupRequest avec GPS structuré', () => {
  it('transmet les coordonnées dans les paramètres dédiés de la RPC étendue', async () => {
    const { client, rpc } = fakeClient([
      {
        data: pickupRow({
          location_latitude: LOCATION.latitude,
          location_longitude: LOCATION.longitude,
          location_accuracy_m: LOCATION.accuracyM,
          location_source: 'device',
          location_recorded_at: LOCATION.capturedAt,
        }),
        error: null,
      },
    ]);

    const created = await createMyPickupRequest({ ...baseInput, location: LOCATION }, client);

    expect(created.location_latitude).toBe(LOCATION.latitude);
    expect(rpc).toHaveBeenCalledTimes(1);
    const args = rpcArgsAt(rpc, 0);
    expect(args.p_location_latitude).toBe(LOCATION.latitude);
    expect(args.p_location_longitude).toBe(LOCATION.longitude);
    expect(args.p_location_accuracy_m).toBe(12);
    expect(args.p_location_source).toBe('device');
    expect(args.p_location_recorded_at).toBe(LOCATION.capturedAt);
    // L'adresse texte ne contient pas les coordonnées : champs séparés.
    expect(args.p_address).toBe('Rue des Jardins, Cocody');
  });

  it('retombe sur l’ancien format texte si la migration GPS n’est pas encore appliquée (PGRST202)', async () => {
    const { client, rpc } = fakeClient([
      {
        data: null,
        error: {
          code: 'PGRST202',
          message: 'Could not find the function public.create_my_pickup_request(p_location_latitude) in the schema cache',
        },
      },
      { data: pickupRow({ address: 'Rue des Jardins, Cocody — Position GPS : 5.359987, -4.008312' }), error: null },
    ]);

    const created = await createMyPickupRequest({ ...baseInput, location: LOCATION }, client);

    expect(created.id).toBe('11111111-1111-4111-8111-111111111111');
    expect(rpc).toHaveBeenCalledTimes(2);
    const legacyArgs = rpcArgsAt(rpc, 1);
    expect(legacyArgs.p_address).toBe('Rue des Jardins, Cocody — Position GPS : 5.359987, -4.008312');
    expect(legacyArgs.p_location_latitude).toBeUndefined();
  });

  it('ne retombe pas sur l’ancien format pour une vraie erreur serveur', async () => {
    const { client, rpc } = fakeClient([
      { data: null, error: { code: '22023', message: 'Coordonnées GPS hors limites' } },
    ]);

    await expect(
      createMyPickupRequest({ ...baseInput, location: LOCATION }, client),
    ).rejects.toThrow('Coordonnées GPS hors limites');
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('sans GPS, appelle directement l’ancienne signature (demande manuelle inchangée)', async () => {
    const { client, rpc } = fakeClient([{ data: pickupRow(), error: null }]);

    await createMyPickupRequest({ ...baseInput, location: null }, client);

    expect(rpc).toHaveBeenCalledTimes(1);
    const args = rpcArgsAt(rpc, 0);
    expect(args.p_address).toBe('Rue des Jardins, Cocody');
    expect(args.p_location_latitude).toBeUndefined();
  });

  it('ignore une localisation locale inexploitable au lieu de l’envoyer au serveur', async () => {
    const broken = { ...LOCATION, latitude: 91 } as PickupLocation;
    const { client, rpc } = fakeClient([{ data: pickupRow(), error: null }]);

    await createMyPickupRequest({ ...baseInput, location: broken }, client);

    const args = rpcArgsAt(rpc, 0);
    expect(args.p_location_latitude).toBeUndefined();
    expect(args.p_address).toBe('Rue des Jardins, Cocody');
  });
});

describe('supabaseCustomerServices — pickupRequestGeoPoint', () => {
  const asRequest = (overrides: Partial<Tables<'pickup_requests'>>): RemotePickupRequest =>
    pickupRow(overrides) as unknown as RemotePickupRequest;

  it('convertit les colonnes GPS en point de tournée exploitable', () => {
    const point = pickupRequestGeoPoint(
      asRequest({
        location_latitude: 5.359987,
        location_longitude: -4.008312,
        location_accuracy_m: 12,
        location_source: 'device',
        location_recorded_at: '2027-01-01T10:00:00.000Z',
      }),
    );
    expect(point).toEqual({
      lat: 5.359987,
      lng: -4.008312,
      accuracyM: 12,
      source: 'device',
      recordedAt: '2027-01-01T10:00:00.000Z',
    });
  });

  it('retourne undefined sans coordonnées (ancienne demande ou saisie manuelle)', () => {
    expect(pickupRequestGeoPoint(asRequest({}))).toBeUndefined();
  });

  it('retourne undefined pour un couple inexploitable ou sans horodatage', () => {
    expect(
      pickupRequestGeoPoint(
        asRequest({
          location_latitude: 0,
          location_longitude: 0,
          location_source: 'device',
          location_recorded_at: '2027-01-01T10:00:00.000Z',
        }),
      ),
    ).toBeUndefined();
    expect(
      pickupRequestGeoPoint(
        asRequest({
          location_latitude: 5.36,
          location_longitude: -4.0083,
          location_source: 'manual',
          location_recorded_at: null,
        }),
      ),
    ).toBeUndefined();
  });

  it('omet la précision quand elle est absente en base', () => {
    const point = pickupRequestGeoPoint(
      asRequest({
        location_latitude: 5.36,
        location_longitude: -4.0083,
        location_accuracy_m: null,
        location_source: 'manual',
        location_recorded_at: '2027-01-01T10:00:00.000Z',
      }),
    );
    expect(point?.accuracyM).toBeUndefined();
    expect(point?.source).toBe('manual');
  });
});

describe('supabaseCustomerServices — createMyPickupWithOrder (ramassage avec vêtements)', () => {
  const withOrderInput: CreateMyPickupWithOrderInput = {
    ...baseInput,
    lines: [
      { legacyKey: 'pressing:lavage:c1', quantity: 2 },
      { legacyKey: 'pressing:lavage:kilo', quantity: 1.5 },
    ],
    promisedAt: '2027-01-05T12:00:00',
    deliveryDate: '2027-01-05',
    deliveryTimeSlot: '14:00-16:00',
  };
  const declaredRow = () =>
    pickupRow({
      declared_order_id: '55555555-5555-4555-8555-555555555555',
      declared_total_xof: 7060,
      declared_ticket_label: '#TK-42',
      declared_lines_count: 2,
    });

  it('envoie lignes, retour souhaité et GPS structuré à la RPC transactionnelle, en un seul appel', async () => {
    const { client, rpc } = fakeClient([
      {
        data: pickupRow({
          location_latitude: LOCATION.latitude,
          location_longitude: LOCATION.longitude,
          ...{
            declared_order_id: '55555555-5555-4555-8555-555555555555',
            declared_total_xof: 7060,
            declared_ticket_label: '#TK-42',
            declared_lines_count: 2,
          },
        } as Partial<Tables<'pickup_requests'>>),
        error: null,
      },
    ]);

    const created = await createMyPickupWithOrder({ ...withOrderInput, location: LOCATION }, client);

    expect(created.declared_total_xof).toBe(7060);
    expect(created.declared_ticket_label).toBe('#TK-42');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]?.[0]).toBe('create_my_pickup_with_order');
    const args = rpcArgsAt(rpc, 0);
    expect(args.p_delivery_date).toBe('2027-01-05');
    expect(args.p_delivery_time_slot).toBe('14:00-16:00');
    expect(args.p_promised_at).toBe('2027-01-05T12:00:00');
    expect(args.p_location_latitude).toBe(LOCATION.latitude);
    expect(args.p_location_source).toBe('device');
    const lines = args.p_lines as Array<Record<string, unknown>>;
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ legacyKey: 'pressing:lavage:c1', quantity: 2 });
    expect(lines[1]).toMatchObject({ legacyKey: 'pressing:lavage:kilo', quantity: 1.5 });
    // Aucun prix ne transite côté navigateur.
    expect(lines[0]).not.toHaveProperty('unitPrice');
  });

  it('sans GPS, transmet des paramètres null (demande manuelle liée)', async () => {
    const { client, rpc } = fakeClient([{ data: declaredRow(), error: null }]);

    await createMyPickupWithOrder({ ...withOrderInput, location: null }, client);

    const args = rpcArgsAt(rpc, 0);
    expect(args.p_location_latitude).toBeNull();
    expect(args.p_location_longitude).toBeNull();
    expect(args.p_location_source).toBeNull();
    expect(args.p_location_recorded_at).toBeNull();
  });

  it('RPC absente (PGRST202) : erreur claire, aucun repli vers la demande simple', async () => {
    const { client, rpc } = fakeClient([
      {
        data: null,
        error: {
          code: 'PGRST202',
          message: 'Could not find the function public.create_my_pickup_with_order in the schema cache',
        },
      },
    ]);

    await expect(createMyPickupWithOrder(withOrderInput, client)).rejects.toThrow(
      /pas encore activé/i,
    );
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]?.[0]).toBe('create_my_pickup_with_order');
  });

  it('propage les erreurs serveur (validation, catalogue)', async () => {
    const { client } = fakeClient([
      { data: null, error: { code: '23503', message: 'Prestation absente ou inactive dans le catalogue de cette agence' } },
    ]);
    await expect(createMyPickupWithOrder(withOrderInput, client)).rejects.toThrow(/absente ou inactive/i);
  });

  it('refuse une déclaration sans vêtement avant tout appel réseau', async () => {
    const { client, rpc } = fakeClient([]);
    await expect(
      createMyPickupWithOrder({ ...withOrderInput, lines: [] }, client),
    ).rejects.toThrow(/au moins un vêtement/i);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('supabaseCustomerServices — getPickupTimelineSteps', () => {
  const states = (status: RemotePickupRequest['status'], orderStatus?: string | null) =>
    getPickupTimelineSteps({ status } as RemotePickupRequest, orderStatus).map((step) => step.state);

  it('demande en attente sur commande réceptionnée : envoyée faite, confirmation en cours', () => {
    expect(states('pending', 'received')).toEqual(['done', 'current', 'upcoming', 'upcoming']);
  });

  it('confirmation du pressing fait avancer la frise', () => {
    expect(states('confirmed', 'received')).toEqual(['done', 'done', 'current', 'upcoming']);
  });

  it('commande en lavage puis prête : les étapes suivent le statut de la commande liée', () => {
    expect(states('confirmed', 'washing')).toEqual(['done', 'done', 'done', 'current']);
    expect(states('confirmed', 'ironing')).toEqual(['done', 'done', 'done', 'current']);
    expect(states('confirmed', 'ready')).toEqual(['done', 'done', 'done', 'done']);
    expect(states('converted', 'delivered')).toEqual(['done', 'done', 'done', 'done']);
  });

  it('demande refusée/annulée : aucune étape courante inventée', () => {
    expect(states('rejected', 'received')).toEqual(['done', 'upcoming', 'upcoming', 'upcoming']);
    expect(states('cancelled', null)).toEqual(['done', 'upcoming', 'upcoming', 'upcoming']);
  });

  it('sans commande liée, le suivi s’arrête à la confirmation', () => {
    expect(states('confirmed', null)).toEqual(['done', 'done', 'current', 'upcoming']);
  });
});
