import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { LogisticsTask } from '../../src/types';

const remoteStart = vi.fn();
const remoteArrived = vi.fn();
const remoteCancel = vi.fn();
const remoteReschedule = vi.fn();
vi.mock('../../src/lib/supabaseLogisticsActions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/supabaseLogisticsActions')>();
  return {
    ...actual,
    courierStartPickupRemote: (...args: unknown[]) => remoteStart(...args),
    courierMarkPickupArrivedRemote: (...args: unknown[]) => remoteArrived(...args),
    cancelPickupTaskRemote: (...args: unknown[]) => remoteCancel(...args),
    reschedulePickupTaskRemote: (...args: unknown[]) => remoteReschedule(...args),
  };
});

const { createLogisticsActions } = await import('../../src/context/store/logisticsActions');
const { remoteRowToLogisticsTask } = await import('../../src/lib/supabaseLogisticsActions');

const SERVER_ID = '11111111-2222-4333-8444-555555555555';

const serverTask = (over: Partial<LogisticsTask> = {}): LogisticsTask => ({
  ...remoteRowToLogisticsTask({
    id: SERVER_ID, organization_id: 'o', shop_id: 's', legacy_id: null, kind: 'pickup', status: 'scheduled',
    customer_id: 'c', customer_name_snapshot: 'Awa', customer_phone_snapshot: '+2250700000002', address: 'Cocody',
    address_details: null, scheduled_date: '2027-01-03', time_slot: '08:00-10:00', assigned_employee_id: 'e',
    assigned_employee_name_snapshot: 'Koffi', order_id: null, order_ticket_label_snapshot: null, fee_xof: 0,
    estimated_bags: null, collected_bags: null, instructions: null, issue_reason: null, issue_notes: null,
    started_at: null, completed_at: null, arrived_at: null, collected_amount_xof: null,
    collected_payment_method: null, created_by: null, created_at: '2027-01-02T10:00:00Z', updated_at: '2027-01-02T10:00:00Z',
  }),
  ...over,
});

const build = (tasks: LogisticsTask[]) => {
  let state = tasks;
  const setLogisticsTasks = vi.fn((update: unknown) => {
    state = typeof update === 'function' ? (update as (p: LogisticsTask[]) => LogisticsTask[])(state) : (update as LogisticsTask[]);
  });
  const notify = vi.fn();
  const actions = createLogisticsActions({
    logisticsTasks: tasks,
    setLogisticsTasks,
    employees: [],
    notify,
    // Dépendances non utilisées par les actions testées.
  } as unknown as Parameters<typeof createLogisticsActions>[0]);
  return { actions, setLogisticsTasks, notify, current: () => state };
};

beforeEach(() => {
  remoteStart.mockReset();
  remoteArrived.mockReset();
  remoteCancel.mockReset();
  remoteReschedule.mockReset();
});

describe('actions de ramassage sur tournée serveur', () => {
  it('départ : attend le serveur puis reflète la ligne renvoyée', async () => {
    remoteStart.mockResolvedValue(remoteRowToLogisticsTask({
      id: SERVER_ID, organization_id: 'o', shop_id: 's', legacy_id: null, kind: 'pickup', status: 'en_route',
      customer_id: 'c', customer_name_snapshot: 'Awa', customer_phone_snapshot: '+2250700000002', address: 'Cocody',
      address_details: null, scheduled_date: '2027-01-03', time_slot: '08:00-10:00', assigned_employee_id: 'e',
      assigned_employee_name_snapshot: 'Koffi', order_id: null, order_ticket_label_snapshot: null, fee_xof: 0,
      estimated_bags: null, collected_bags: null, instructions: null, issue_reason: null, issue_notes: null,
      started_at: '2027-01-03T08:05:00Z', completed_at: null, arrived_at: null, collected_amount_xof: null,
      collected_payment_method: null, created_by: null, created_at: '2027-01-02T10:00:00Z', updated_at: '2027-01-03T08:05:00Z',
    }));
    const { actions, current, notify } = build([serverTask()]);
    const result = await actions.startLogisticsTask(SERVER_ID);
    expect(result).toEqual({ ok: true });
    expect(remoteStart).toHaveBeenCalledWith(SERVER_ID);
    expect(current().find((t) => t.id === SERVER_ID)?.status).toBe('en_route');
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('est en route pour Awa'));
  });

  it('erreur serveur : renvoie l’erreur, ne change rien localement, ne notifie pas de succès', async () => {
    remoteStart.mockRejectedValue(new Error('Assignez un coursier avant le départ'));
    const task = serverTask();
    const { actions, current, notify } = build([task]);
    const result = await actions.startLogisticsTask(SERVER_ID);
    expect(result).toEqual({ ok: false, error: 'Assignez un coursier avant le départ' });
    expect(current()).toEqual([task]);
    expect(notify).not.toHaveBeenCalled();
  });

  it('arrivée : transmet uniquement l’identifiant', async () => {
    remoteArrived.mockRejectedValue(new Error('Démarrez d’abord la tournée'));
    const { actions } = build([serverTask({ status: 'en_route' })]);
    const result = await actions.markLogisticsTaskArrived(SERVER_ID);
    expect(remoteArrived).toHaveBeenCalledWith(SERVER_ID);
    expect(result.ok).toBe(false);
  });

  it('annulation d’une tournée serveur : passe par la RPC, pas de modification locale seule', async () => {
    remoteCancel.mockRejectedValue(new Error('Seule une tournée programmée ou en échec peut être annulée'));
    const task = serverTask({ status: 'en_route' });
    const { actions, setLogisticsTasks, current } = build([task]);
    const result = await actions.cancelLogisticsTask(SERVER_ID, 'other');
    expect(remoteCancel).toHaveBeenCalledWith(SERVER_ID, 'other', undefined);
    expect(result).toEqual({ ok: false, error: 'Seule une tournée programmée ou en échec peut être annulée' });
    expect(current()).toEqual([task]);
    expect(setLogisticsTasks).not.toHaveBeenCalled();
  });

  it('reprogrammation : envoie la saisie à la RPC et reflète la ligne renvoyée', async () => {
    remoteReschedule.mockResolvedValue(remoteRowToLogisticsTask({
      id: SERVER_ID, organization_id: 'o', shop_id: 's', legacy_id: null, kind: 'pickup', status: 'scheduled',
      customer_id: 'c', customer_name_snapshot: 'Awa', customer_phone_snapshot: '+2250700000002', address: 'Plateau',
      address_details: null, scheduled_date: '2027-01-05', time_slot: '10:00-12:00', assigned_employee_id: 'e',
      assigned_employee_name_snapshot: 'Koffi', order_id: null, order_ticket_label_snapshot: null, fee_xof: 0,
      estimated_bags: 3, collected_bags: null, instructions: null, issue_reason: null, issue_notes: null,
      started_at: null, completed_at: null, arrived_at: null, collected_amount_xof: null,
      collected_payment_method: null, created_by: null, created_at: '2027-01-02T10:00:00Z', updated_at: '2027-01-02T11:00:00Z',
    }));
    const { actions, current, notify } = build([serverTask({ status: 'failed', issueReason: 'customer_absent' })]);
    const result = await actions.updateLogisticsTask(SERVER_ID, {
      address: 'Plateau', scheduledDate: '2027-01-05', timeSlot: '10:00-12:00', assignedEmployeeId: 'e', estimatedBags: 3,
    } as never);
    expect(result).toEqual({ ok: true });
    expect(remoteReschedule).toHaveBeenCalledWith(SERVER_ID, expect.objectContaining({
      address: 'Plateau', scheduledDate: '2027-01-05', timeSlot: '10:00-12:00', employeeId: 'e',
    }));
    expect(current()[0].status).toBe('scheduled');
    expect(notify).toHaveBeenCalledWith('✓ Tournée reprogrammée.');
  });

  it('reprogrammation sans coursier sur une tournée assignée : refusée, sans appel serveur', async () => {
    const { actions, setLogisticsTasks } = build([serverTask()]);
    const result = await actions.updateLogisticsTask(SERVER_ID, {
      address: 'Plateau', scheduledDate: '2027-01-05', timeSlot: '10:00-12:00', assignedEmployeeId: undefined,
    } as never);
    expect(result.ok).toBe(false);
    expect(remoteReschedule).not.toHaveBeenCalled();
    expect(setLogisticsTasks).not.toHaveBeenCalled();
  });
});
