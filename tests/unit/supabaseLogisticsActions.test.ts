import { describe, expect, it, vi } from 'vitest';
import {
  courierCompletePickupRemote,
  courierFailPickupRemote,
  courierMarkPickupArrivedRemote,
  courierStartPickupRemote,
  fetchPickupIntakeRemote,
  isServerLogisticsTaskId,
  listRemotePickupTasks,
  recordPickupIntakeRemote,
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
      destination: { lat: 5.35, lng: -4.0, source: 'manual' as const, recordedAt: '2027-01-03T08:00:00Z' },
    };
    const merged = mergeRemoteLogisticsTask(local, remote);
    expect(merged.status).toBe('en_route');
    expect(merged.deliveryCode).toBe('4821');
    expect(merged.destination?.lat).toBe(5.35);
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

describe('listRemotePickupTasks', () => {
  const chain = (result: { data: unknown; error: { message: string } | null }) => {
    const calls: Record<string, unknown[]> = {};
    const self: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'order', 'limit']) {
      self[m] = vi.fn((...args: unknown[]) => {
        calls[m] = args;
        return self;
      });
    }
    self.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
    const from = vi.fn(() => self);
    return { client: { from } as unknown as Parameters<typeof listRemotePickupTasks>[1], from, calls };
  };

  it('filtre par boutique (ramassages et livraisons) et convertit les lignes', async () => {
    const { client, from, calls } = chain({ data: [row()], error: null });
    const tasks = await listRemotePickupTasks('shop', client);
    expect(from).toHaveBeenCalledWith('logistics_tasks');
    expect(calls.eq).toEqual(['shop_id', 'shop']);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].customerName).toBe('Awa Koné');
  });

  it('joint la preuve de remise serveur des livraisons terminées', async () => {
    const calls: Record<string, unknown[]> = {};
    const proofSelf: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'order', 'limit', 'in']) {
      proofSelf[m] = vi.fn((...args: unknown[]) => {
        calls[m] = args;
        return proofSelf;
      });
    }
    proofSelf.then = (resolve: (v: unknown) => unknown) => Promise.resolve({
      data: [{
        task_id: ID,
        proof_recipient_name: 'Awa Koné',
        proof_code: '4821',
        proof_notes: 'Remise en main propre',
        proof_recorded_at: '2027-01-05T14:10:00Z',
      }],
      error: null,
    }).then(resolve);
    const from = vi.fn((table: string) => {
      if (table === 'delivery_requests') return proofSelf;
      const self: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit', 'in']) {
        self[m] = vi.fn(() => self);
      }
      self.then = (resolve: (v: unknown) => unknown) => Promise.resolve({
        data: [row({ kind: 'delivery', status: 'completed', completed_at: '2027-01-05T14:10:00Z' })],
        error: null,
      }).then(resolve);
      return self;
    });
    const tasks = await listRemotePickupTasks('shop', { from } as unknown as Parameters<typeof listRemotePickupTasks>[1]);
    expect(calls.in?.[0]).toBe('task_id');
    expect(tasks[0].proof?.receiverName).toBe('Awa Koné');
    expect(tasks[0].proof?.codeEntered).toBe('4821');
  });

  it('propage l’erreur de lecture sans renvoyer une liste partielle', async () => {
    const { client } = chain({ data: null, error: { message: 'permission denied' } });
    await expect(listRemotePickupTasks('shop', client)).rejects.toThrow('permission denied');
  });

  it('refuse toute la liste si une ligne est inconnue', async () => {
    const { client } = chain({ data: [row(), row({ id: '22222222-2222-4333-8444-555555555555', status: 'lost' })], error: null });
    await expect(listRemotePickupTasks('shop', client)).rejects.toThrow('Statut de tournée inconnu');
  });
});

import { mergeServerPickupTasks, isServerPickupTask } from '../../src/lib/logisticsServerSync';

describe('mergeServerPickupTasks', () => {
  const server = remoteRowToLogisticsTask(row());
  const localOnly = { ...server, id: 'log-abc', status: 'scheduled' as const, customerName: 'Locale' };
  const localDelivery = { ...server, id: 'log-del', kind: 'delivery' as const };

  it('remplace le ramassage serveur et garde les missions locales', () => {
    const previous = [{ ...server, status: 'scheduled' as const, deliveryCode: undefined }, localOnly, localDelivery];
    const merged = mergeServerPickupTasks(previous, [server]);
    expect(merged.map((t) => t.id).sort()).toEqual(['log-abc', 'log-del', ID].sort());
    expect(merged.find((t) => t.id === ID)?.status).toBe('en_route');
    expect(merged.find((t) => t.id === 'log-abc')).toBe(localOnly);
  });

  it('retire un ramassage serveur absent de la lecture (réaffecté ou hors périmètre)', () => {
    const merged = mergeServerPickupTasks([server], []);
    expect(merged.find((t) => t.id === ID)).toBeUndefined();
  });

  it('reconnaît un ramassage serveur, pas une livraison ni une mission locale', () => {
    expect(isServerPickupTask(server)).toBe(true);
    expect(isServerPickupTask(localOnly)).toBe(false);
    expect(isServerPickupTask({ ...server, kind: 'delivery' })).toBe(false);
  });
});

describe('réception au pressing (record_pickup_intake)', () => {
  const intakeRow = (over: Record<string, unknown> = {}) => ({
    id: 'intake-1',
    organization_id: 'org',
    shop_id: 'shop',
    task_id: ID,
    collected_bags: 3,
    counted_bags: 3,
    anomaly_note: null,
    received_by: 'user',
    received_at: '2027-01-02T08:00:00Z',
    ...over,
  });

  it('envoie le comptage et renvoie la réception en camelCase', async () => {
    const { client, rpc } = clientWith({ data: intakeRow(), error: null });
    const record = await recordPickupIntakeRemote(ID, 3, undefined, client);
    expect(rpc).toHaveBeenCalledWith('record_pickup_intake', {
      p_task_id: ID,
      p_counted_bags: 3,
      p_anomaly_note: null,
    });
    expect(record).toEqual({
      id: 'intake-1',
      taskId: ID,
      collectedBags: 3,
      countedBags: 3,
      anomalyNote: null,
      receivedAt: '2027-01-02T08:00:00Z',
    });
  });

  it('transmet la note d’anomalie après nettoyage, ou null si vide', async () => {
    const { client, rpc } = clientWith({ data: intakeRow({ counted_bags: 2, anomaly_note: 'Un sac mouillé' }), error: null });
    await recordPickupIntakeRemote(ID, 2, '  Un sac mouillé  ', client);
    expect(rpc).toHaveBeenLastCalledWith('record_pickup_intake', expect.objectContaining({ p_anomaly_note: 'Un sac mouillé' }));
    await recordPickupIntakeRemote(ID, 3, '   ', client);
    expect(rpc).toHaveBeenLastCalledWith('record_pickup_intake', expect.objectContaining({ p_anomaly_note: null }));
  });

  it('remonte le message serveur en cas de refus (écart sans note, autre comptage)', async () => {
    const { client } = clientWith({ data: null, error: { message: 'Écart entre sacs collectés et comptés : précisez l’anomalie' } });
    await expect(recordPickupIntakeRemote(ID, 2, undefined, client)).rejects.toThrow('précisez l’anomalie');
  });
});

describe('relecture de la réception (pickup_intakes)', () => {
  const fromClient = (result: { data: unknown; error: { message: string } | null }) => {
    const maybeSingle = vi.fn().mockResolvedValue(result);
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    return { client: { from } as unknown as Parameters<typeof fetchPickupIntakeRemote>[1], from, select, eq };
  };

  it('renvoie null quand la mission n’a pas encore de réception', async () => {
    const { client, from, eq } = fromClient({ data: null, error: null });
    expect(await fetchPickupIntakeRemote(ID, client)).toBeNull();
    expect(from).toHaveBeenCalledWith('pickup_intakes');
    expect(eq).toHaveBeenCalledWith('task_id', ID);
  });

  it('convertit la ligne en camelCase', async () => {
    const { client } = fromClient({
      data: { id: 'i1', task_id: ID, collected_bags: 3, counted_bags: 2, anomaly_note: 'Un sac mouillé', received_at: 'T' },
      error: null,
    });
    expect(await fetchPickupIntakeRemote(ID, client)).toEqual({
      id: 'i1', taskId: ID, collectedBags: 3, countedBags: 2, anomalyNote: 'Un sac mouillé', receivedAt: 'T',
    });
  });

  it('remonte l’erreur de lecture au lieu de la masquer', async () => {
    const { client } = fromClient({ data: null, error: { message: 'permission denied' } });
    await expect(fetchPickupIntakeRemote(ID, client)).rejects.toThrow('permission denied');
  });
});
