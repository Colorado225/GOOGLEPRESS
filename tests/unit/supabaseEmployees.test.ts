import { describe, expect, it, vi } from 'vitest';
import { needsRosterSync, rosterFingerprint, syncEmployeeRoster } from '../../src/lib/supabaseEmployees';
import type { Employee } from '../../src/types';

const base: Employee = {
  id: 'emp-local-1',
  fullName: 'Koffi Yao',
  position: 'Coursier',
  status: 'active',
};

describe('needsRosterSync', () => {
  it('demande un envoi sans référence serveur', () => {
    expect(needsRosterSync(base)).toBe(true);
  });

  it('ne demande rien une fois la version courante envoyée', () => {
    const synced = { ...base, remoteId: 'srv-1', remoteSyncedFor: rosterFingerprint(base) };
    expect(needsRosterSync(synced)).toBe(false);
  });

  it('détecte une modification même dans la même seconde', () => {
    const synced = { ...base, remoteId: 'srv-1', remoteSyncedFor: rosterFingerprint(base) };
    const changed = { ...synced, status: 'leave' as const, updatedAt: synced.updatedAt };
    expect(needsRosterSync(changed)).toBe(true);
  });

  it('ignore les champs locaux non synchronisés', () => {
    const synced = { ...base, remoteId: 'srv-1', remoteSyncedFor: rosterFingerprint(base) };
    expect(needsRosterSync({ ...synced, createdAt: 'x', updatedAt: 'y' })).toBe(false);
  });
});

describe('syncEmployeeRoster', () => {
  it('envoie l’identifiant local et renvoie l’identifiant serveur', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'srv-1', error: null });
    const client = { rpc } as unknown as Parameters<typeof syncEmployeeRoster>[2];
    const id = await syncEmployeeRoster('shop-1', { ...base, phone: '+2250700000001' }, client);
    expect(id).toBe('srv-1');
    expect(rpc).toHaveBeenCalledWith('sync_employee_roster', expect.objectContaining({
      p_shop_id: 'shop-1',
      p_local_id: 'emp-local-1',
      p_full_name: 'Koffi Yao',
      p_phone: '+2250700000001',
      p_status: 'active',
    }));
  });

  it('signale une erreur serveur au lieu de réussir silencieusement', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: 'Accès refusé' } });
    const client = { rpc } as unknown as Parameters<typeof syncEmployeeRoster>[2];
    await expect(syncEmployeeRoster('shop-1', base, client)).rejects.toThrow('Accès refusé');
  });
});
