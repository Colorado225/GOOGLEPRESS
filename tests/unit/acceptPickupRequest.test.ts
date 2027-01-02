import { describe, expect, it } from 'vitest';
import { acceptShopPickupRequest } from '../../src/lib/supabaseCustomerServices';

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'req-1',
  organization_id: 'org-1',
  shop_id: 'shop-1',
  customer_id: 'cust-1',
  requester_user_id: null,
  contact_name: 'Awa',
  contact_phone_display: '+225 07 00 00 00 00',
  contact_phone_e164: null,
  address: 'Cocody',
  address_details: null,
  requested_date: '2027-01-05',
  requested_time_slot: '10:00-12:00',
  estimated_bags: 2,
  instructions: null,
  status: 'confirmed',
  staff_notes: null,
  converted_task_id: 'task-1',
  source: 'customer_portal',
  idempotency_key: 'k',
  created_at: '2027-01-01T00:00:00Z',
  updated_at: '2027-01-01T00:00:00Z',
  ...overrides,
});

const fakeClient = (result: { data: unknown; error: { message: string } | null }) => {
  const calls: Array<{ name: string; args: unknown }> = [];
  return {
    calls,
    client: {
      rpc: async (name: string, args: unknown) => {
        calls.push({ name, args });
        return result;
      },
    },
  };
};

describe('acceptShopPickupRequest', () => {
  it('appelle la RPC atomique et renvoie la mission liée', async () => {
    const { client, calls } = fakeClient({ data: row(), error: null });
    const accepted = await acceptShopPickupRequest(
      { requestId: 'req-1', staffNotes: '  ok  ' },
      client as never
    );
    expect(calls).toEqual([
      { name: 'accept_pickup_request', args: { p_request_id: 'req-1', p_staff_notes: 'ok' } },
    ]);
    expect(accepted.status).toBe('confirmed');
    expect(accepted.converted_task_id).toBe('task-1');
  });

  it('remonte le message serveur (créneau complet, demande traitée…)', async () => {
    const { client } = fakeClient({
      data: null,
      error: { message: 'Ce créneau est complet : proposez-en un autre' },
    });
    await expect(
      acceptShopPickupRequest({ requestId: 'req-1' }, client as never)
    ).rejects.toThrow(/créneau est complet/);
  });

  it('refuse une réponse dont le créneau est inconnu', async () => {
    const { client } = fakeClient({ data: row({ requested_time_slot: '25:00' }), error: null });
    await expect(
      acceptShopPickupRequest({ requestId: 'req-1' }, client as never)
    ).rejects.toThrow(/invalide/);
  });
});
