import { describe, expect, it } from 'vitest';
import type { Customer, LaundryOrder, LogisticsTask } from '../../src/types';
import {
  appendSyncLogEntry,
  computeBackoffDelayMs,
  getWorkspacePermissions,
  isLikelyNetworkError,
  isWorkspaceVersionConflict,
  MAX_SYNC_LOG_ENTRIES,
  mergeByIdUpdatedAt,
  mergeCustomersForSync,
  mergeOrdersForSync,
  mergeWorkspaceSectionData,
  parseWorkspaceSaveResponse,
  parseWorkspaceSnapshot,
  sanitizeSyncLogEntries,
  WORKSPACE_SECTION_LABELS,
  WORKSPACE_SECTIONS,
} from '../../src/lib/workspaceSync';

describe('workspaceSync permissions', () => {
  it('autorise toutes les sections au propriétaire', () => {
    const permissions = getWorkspacePermissions('organization_owner');
    for (const section of WORKSPACE_SECTIONS) {
      expect(permissions[section]).toEqual({ read: true, write: true });
    }
  });

  it('limite la caisse à ses écritures et masque les dépenses', () => {
    const permissions = getWorkspacePermissions('cashier');
    expect(permissions.customers).toEqual({ read: true, write: true });
    expect(permissions.orders).toEqual({ read: true, write: true });
    expect(permissions.cashRegister).toEqual({ read: true, write: true });
    expect(permissions.employees).toEqual({ read: true, write: false });
    expect(permissions.products).toEqual({ read: true, write: false });
    expect(permissions.expenses).toEqual({ read: false, write: false });
    expect(permissions.attendanceRecords).toEqual({ read: false, write: false });
  });

  it('autorise l’atelier sur les commandes et mouvements, sans CRM', () => {
    const permissions = getWorkspacePermissions('workshop');
    expect(permissions.orders.write).toBe(true);
    expect(permissions.logisticsTasks.write).toBe(true);
    expect(permissions.stockMovements.write).toBe(true);
    expect(permissions.products.write).toBe(false);
    expect(permissions.customers.read).toBe(false);
    expect(permissions.expenses.read).toBe(false);
  });

  it('ne donne aucun accès de sauvegarde générique au coursier ou à un rôle inconnu', () => {
    for (const permissions of [getWorkspacePermissions('courier'), getWorkspacePermissions(null)]) {
      for (const section of WORKSPACE_SECTIONS) {
        expect(permissions[section]).toEqual({ read: false, write: false });
      }
    }
  });
});

describe('workspaceSync réponses RPC', () => {
  it('lit une sauvegarde et filtre les permissions mal formées', () => {
    const result = parseWorkspaceSnapshot({
      version: 7,
      updatedAt: '2026-10-29T12:00:00Z',
      data: { orders: [{ id: 'legacy-order-1', ticketNumber: 42 }] },
      permissions: {
        orders: { read: true, write: true },
        customers: { read: 'yes', write: true },
        expenses: null,
      },
    });
    expect(result.version).toBe(7);
    expect(result.data.orders?.[0]).toEqual({ id: 'legacy-order-1', ticketNumber: 42 });
    expect(result.permissions.orders).toEqual({ read: true, write: true });
    expect(result.permissions.customers).toEqual({ read: false, write: true });
    expect(result.permissions.expenses).toEqual({ read: false, write: false });
  });

  it('interprète une version nulle comme la première sauvegarde de l’agence', () => {
    const result = parseWorkspaceSnapshot({
      data: { orders: [] },
      permissions: { orders: { read: true, write: true } },
      version: null,
      updatedAt: null,
    });
    expect(result.version).toBe(0);
    expect(result.updatedAt).toBeNull();
  });

  it('normalise un compteur bigint sérialisé en texte', () => {
    const result = parseWorkspaceSnapshot({
      data: {},
      permissions: {},
      version: '12',
    });
    expect(result.version).toBe(12);
  });

  it('refuse une sauvegarde sans version entière valide', () => {
    expect(() => parseWorkspaceSnapshot({ data: {}, permissions: {}, version: -1 })).toThrow(
      /version/i
    );
    expect(() =>
      parseWorkspaceSnapshot({ data: {}, permissions: {}, version: 'pas-une-version' })
    ).toThrow(/version/i);
  });

  it('refuse une réponse RPC qui ne contient pas de données', () => {
    expect(() => parseWorkspaceSnapshot({ version: 1 })).toThrow(/format illisible/i);
  });

  it('lit la confirmation de version et les sections enregistrées', () => {
    expect(
      parseWorkspaceSaveResponse({
        version: '8',
        savedAt: '2026-10-29T12:05:00Z',
        sections: ['orders', 42, 'customers'],
      })
    ).toEqual({
      version: 8,
      savedAt: '2026-10-29T12:05:00Z',
      sections: ['orders', 'customers'],
    });
  });

  it('détecte le conflit PostgreSQL sans confondre les autres erreurs', () => {
    expect(isWorkspaceVersionConflict({ code: 'P0002' })).toBe(true);
    expect(isWorkspaceVersionConflict({ message: 'Conflit de version : rechargez' })).toBe(true);
    expect(isWorkspaceVersionConflict({ code: '42501', message: 'Accès refusé' })).toBe(false);
  });
});

const makeOrder = (overrides: Partial<LaundryOrder>): LaundryOrder => ({
  id: 'ord-1',
  ticketNumber: '#TK-100',
  customerId: 'cust-1',
  customerName: 'Awa',
  customerPhone: '0700000000',
  lines: [],
  subtotal: 5000,
  serviceFees: 0,
  discount: 0,
  total: 5000,
  depositPaid: 2000,
  remainingBalance: 3000,
  paymentMethod: 'wave',
  status: 'received',
  receivedAt: '2026-12-31T08:00:00Z',
  promisedAt: '02/01/2027',
  ...overrides,
});

describe('workspaceSync fusion hors ligne et reprise', () => {
  it('conserve les commandes créées hors ligne sur deux appareils et fusionne les paiements', () => {
    const localOrders = [
      makeOrder({ id: 'ord-local', ticketNumber: '#TK-102' }),
      makeOrder({
        id: 'ord-shared',
        status: 'washing',
        depositPaid: 2000,
        remainingBalance: 3000,
        payments: [
          { id: 'p1', amount: 2000, method: 'especes', kind: 'deposit', recordedAt: '2026-12-31T08:00:00Z' },
        ],
      }),
    ];
    const remoteOrders = [
      makeOrder({ id: 'ord-remote', ticketNumber: '#TK-101' }),
      makeOrder({
        id: 'ord-shared',
        status: 'ready',
        readyAt: '2026-12-31T12:00:00Z',
        rackLocation: 'A-01',
        depositPaid: 2000,
        remainingBalance: 3000,
        payments: [
          { id: 'p1', amount: 2000, method: 'especes', kind: 'deposit', recordedAt: '2026-12-31T08:00:00Z' },
          { id: 'p2', amount: 3000, method: 'wave', kind: 'settlement', recordedAt: '2026-12-31T12:05:00Z' },
        ],
      }),
    ];

    const merged = mergeOrdersForSync(localOrders, remoteOrders);
    expect(merged.map((o) => o.id).sort()).toEqual(['ord-local', 'ord-remote', 'ord-shared']);
    const shared = merged.find((o) => o.id === 'ord-shared');
    expect(shared?.status).toBe('ready');
    expect(shared?.rackLocation).toBe('A-01');
    expect(shared?.payments).toHaveLength(2);
    expect(shared?.depositPaid).toBe(5000);
    expect(shared?.remainingBalance).toBe(0);
  });

  it('fusionne les clients sans perdre de fiche ni décrémenter les dépôts', () => {
    const local: Customer[] = [
      { id: 'c1', name: 'Awa', phone: '0701', address: '', depositsCount: 4, balance: 0, loyaltyDiscountPercent: 0 },
      { id: 'c2', name: 'Koffi', phone: '0702', address: 'Cocody', depositsCount: 1, balance: 0, loyaltyDiscountPercent: 0 },
    ];
    const remote: Customer[] = [
      { id: 'c1', name: 'Awa', phone: '0701', address: 'Plateau', depositsCount: 2, balance: 0, loyaltyDiscountPercent: 0, isVip: true },
      { id: 'c3', name: 'Yao', phone: '0703', address: 'Marcory', depositsCount: 3, balance: 0, loyaltyDiscountPercent: 0 },
    ];

    const merged = mergeCustomersForSync(local, remote);
    expect(merged.map((c) => c.id).sort()).toEqual(['c1', 'c2', 'c3']);
    const c1 = merged.find((c) => c.id === 'c1');
    expect(c1?.address).toBe('Plateau');
    expect(c1?.depositsCount).toBe(4);
    expect(c1?.isVip).toBe(true);
  });

  it('retient la version la plus récente pour les tournées logistiques', () => {
    const local: Pick<LogisticsTask, 'id' | 'status' | 'updatedAt'>[] = [
      { id: 't1', status: 'scheduled', updatedAt: '2026-12-31T08:00:00Z' },
    ];
    const remote: Pick<LogisticsTask, 'id' | 'status' | 'updatedAt'>[] = [
      { id: 't1', status: 'completed', updatedAt: '2026-12-31T10:00:00Z' },
      { id: 't2', status: 'scheduled', updatedAt: '2026-12-31T09:00:00Z' },
    ];
    const merged = mergeByIdUpdatedAt(local, remote);
    expect(merged).toHaveLength(2);
    expect(merged.find((t) => t.id === 't1')?.status).toBe('completed');
  });

  it('prend le plus grand numéro de ticket lors de la fusion de nextTicketNumber', () => {
    expect(mergeWorkspaceSectionData('nextTicketNumber', 105, 112)).toBe(112);
    expect(mergeWorkspaceSectionData('nextTicketNumber', 120, 112)).toBe(120);
  });

  it('calcule un délai de reprise exponentiel borné et détecte les coupures réseau', () => {
    expect(computeBackoffDelayMs(0)).toBe(2000);
    expect(computeBackoffDelayMs(1)).toBe(4000);
    expect(computeBackoffDelayMs(2)).toBe(8000);
    expect(computeBackoffDelayMs(10)).toBe(30000);

    expect(isLikelyNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isLikelyNetworkError({ message: 'Network request failed' })).toBe(true);
    expect(isLikelyNetworkError({ code: '42501', message: 'Accès refusé' })).toBe(false);
  });

  it('fournit un libellé français pour chaque section de la file d’attente', () => {
    for (const section of WORKSPACE_SECTIONS) {
      expect(WORKSPACE_SECTION_LABELS[section]).toBeTruthy();
    }
  });

  it('valide, filtre et borne le journal des files d’attente hors-ligne', () => {
    const cleaned = sanitizeSyncLogEntries([
      { id: '1', kind: 'queued', message: 'Mis en file', sections: ['orders', 'inconnue'], at: '2026-12-31T10:00:00Z' },
      { id: '2', kind: 'invalid_kind', message: 'Ignoré', at: '2026-12-31T10:01:00Z' },
      null,
      { id: '3', kind: 'synced', message: 'OK', at: '2026-12-31T10:02:00Z' },
    ]);
    expect(cleaned).toHaveLength(2);
    expect(cleaned[0]?.sections).toEqual(['orders']);
    expect(cleaned[1]?.kind).toBe('synced');

    let log = cleaned;
    for (let i = 0; i < MAX_SYNC_LOG_ENTRIES + 5; i += 1) {
      log = appendSyncLogEntry(log, {
        id: `n-${i}`,
        kind: 'queued',
        message: `Event ${i}`,
        at: '2026-12-31T10:05:00Z',
      });
    }
    expect(log).toHaveLength(MAX_SYNC_LOG_ENTRIES);
    expect(log[0]?.id).toBe(`n-${MAX_SYNC_LOG_ENTRIES + 4}`);
  });
});
