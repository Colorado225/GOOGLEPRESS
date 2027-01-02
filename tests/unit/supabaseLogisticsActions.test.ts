import { describe, expect, it, vi } from 'vitest';
import {
  courierCompletePickupRemote,
  courierFailPickupRemote,
  courierMarkPickupArrivedRemote,
  courierStartPickupRemote,
  isServerLogisticsTaskId,
  mergeRemoteLogisticsTask,
  remoteRowToLogisticsTask,
} from '../../src/lib/supabaseLogisticsActions';

const ID = '11111111-2222-4333-8444-555555555555';

const row = (over: Record<string, unknown> = {}) => ({
  id: ID,
  organization_id: 'org',
  shop_id: 'shop',
  legacy_id: null,
  kind: 'pickup',
  status: 'en_route',
  customer_id: 'cust',
  customer_name_snapshot: 'Awa Koné',
  customer_phone_snapshot: '+2250700000002',
  address: 'Cocody, Riviera 3',
  address_details: null,
  scheduled_date: '2027-01-03',
  time_slot: '08:00-10:00',
  assigned_employee_id: 'emp',
  assigned_employee_name_snapshot: 'Koffi',
  order_id: null,
  order_ticket_label_snapshot: null,
  fee_xof: 1500,
  estimated_bags: 3,
  collected_bags: null,
  instructions: null,
  issue_reason: null,
  issue_notes: null,
  started_at: '2027-01-03T08:05:00Z',
  completed_at: null,
  arrived_at: '2027-01-03T08:20:00Z',
  collected_amount_xof: null,
  collected_payment_method: null,
  created_by: null,
  created_at: '2027-01-02T10:00:00Z',
  updated_at: '2027-01-03T08:20:00Z',
  ...over,
});

const clientWith = (result: { data: unknown; error: { message: string } | null }) => {
  const rpc = vi.fn().mockResolvedValue(result);
  return { client: { rpc } as unknown as Parameters<typeof courierStartPickupRemote>[1], rpc };
};

describe('isServerLogisticsTaskId', () => {
  it('reconnaît un identifiant uuid serveur', () => {
    expect(isServerLogisticsTaskId(ID)).toBe(true);
  });
  it('rejette un identifiant local généré', () => {
    expect(isServerLogisticsTaskId('log-abc123')).toBe(false);
  });
});

describe('remoteRowToLogisticsTask', () => {
  it('convertit les champs snake_case en modèle local', () => {
    const task = remoteRowToLogisticsTask(row());
    expect(task.customerName).toBe('Awa Koné');
    expect(task.fee).toBe(1500);
    expect(task.arrivedAt).toBe('2027-01-03T08:20:00Z');
    expect(task.assignedEmployeeName).toBe('Koffi');
    expect(task.collectedBags).toBeUndefined();
  });

  it('refuse un statut inconnu au lieu de l’afficher', () => {
    expect(() => remoteRowToLogisticsTask(row({ status: 'lost' }))).toThrow('Statut de tournée inconnu');
  });

  it('refuse un type inconnu', () => {
    expect(() => remoteRowToLogisticsTask(row({ kind: 'teleport' }))).toThrow('Type de tournée inconnu');
  });
});

describe('mergeRemoteLogisticsTask', () => {
  it('garde les champs locaux (preuve, code, point GPS) sans les écraser', () => {
    const remote = remoteRowToLogisticsTask(row());
    const local = {
      ...remote,
      status: 'scheduled' as const,
      deliveryCode: '4821',
      destination: { lat: 5.35, lng: -4.0 },
    };
    const merged = mergeRemoteLogisticsTask(local, remote);
    expect(merged.status).toBe('en_route');
    expect(merged.deliveryCode).toBe('4821');
    expect(merged.destination).toEqual({ lat: 5.35, lng: -4.0 });
  });

  it('prend la version serveur si aucune copie locale n’existe', () => {
    const remote = remoteRowToLogisticsTask(row());
    expect(mergeRemoteLogisticsTask(undefined, remote)).toBe(remote);
  });
});

describe('appels RPC coursier', () => {
  it('départ : envoie l’identifiant de la mission et renvoie la ligne serveur', async () => {
    const { client, rpc } = clientWith({ data: row(), error: null });
    const task = await courierStartPickupRemote(ID, client);
    expect(rpc).toHaveBeenCalledWith('courier_start_pickup', { p_task_id: ID });
    expect(task.status).toBe('en_route');
  });

  it('arrivée : ne transmet aucun statut, seulement l’identifiant', async () => {
    const { client, rpc } = clientWith({ data: row(), error: null });
    await courierMarkPickupArrivedRemote(ID, client);
    expect(rpc).toHaveBeenCalledWith('courier_mark_pickup_arrived', { p_task_id: ID });
  });

  it('collecte : transmet le nombre de sacs, ou null si absent', async () => {
    const { client, rpc } = clientWith({ data: row({ status: 'completed', completed_at: '2027-01-03T08:40:00Z', collected_bags: 3 }), error: null });
    await courierCompletePickupRemote(ID, 3, client);
    expect(rpc).toHaveBeenLastCalledWith('courier_complete_pickup', { p_task_id: ID, p_collected_bags: 3 });
    await courierCompletePickupRemote(ID, undefined, client);
    expect(rpc).toHaveBeenLastCalledWith('courier_complete_pickup', { p_task_id: ID, p_collected_bags: null });
  });

  it('incident : nettoie les précisions vides', async () => {
    const { client, rpc } = clientWith({ data: row({ status: 'failed', issue_reason: 'customer_absent' }), error: null });
    const task = await courierFailPickupRemote(ID, 'customer_absent', '   ', client);
    expect(rpc).toHaveBeenCalledWith('courier_fail_pickup', { p_task_id: ID, p_reason: 'customer_absent', p_notes: null });
    expect(task.issueReason).toBe('customer_absent');
  });

  it('propage le message d’erreur du serveur sans réussite locale', async () => {
    const { client } = clientWith({ data: null, error: { message: 'Démarrez d’abord la tournée' } });
    await expect(courierMarkPickupArrivedRemote(ID, client)).rejects.toThrow('Démarrez d’abord la tournée');
  });
});
