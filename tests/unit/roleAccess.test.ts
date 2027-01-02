import { describe, expect, it } from 'vitest';
import {
  ALL_ERP_SCREENS,
  ROLE_ALLOWED_SCREENS,
  canAccessScreen,
  getPrimaryStaffRole,
  getRoleHomeScreen,
  getWorkspaceStaffRoles,
  resolveAccessibleScreen,
  resolveRoleAccess,
} from '../../src/lib/roleAccess';
import { DEMO_WORKSPACE_SCOPE, type WorkspaceScope } from '../../src/lib/workspaceScope';

describe('roleAccess — écrans d’arrivée par rôle', () => {
  it('envoie chaque rôle sur son écran d’accueil', () => {
    expect(getRoleHomeScreen('organization_owner')).toBe('dashboard');
    expect(getRoleHomeScreen('shop_manager')).toBe('dashboard');
    expect(getRoleHomeScreen('cashier')).toBe('pos');
    expect(getRoleHomeScreen('workshop')).toBe('workshop');
    expect(getRoleHomeScreen('courier')).toBe('courier');
  });

  it('confine le coursier à sa tournée et à la messagerie', () => {
    const access = resolveRoleAccess(['courier']);
    expect(access.homeScreen).toBe('courier');
    expect(access.allowedScreens).toEqual(['courier', 'messages']);
    expect(access.isFullAccess).toBe(false);
    expect(canAccessScreen(access.allowedScreens, 'settings')).toBe(false);
    expect(canAccessScreen(access.allowedScreens, 'dashboard')).toBe(false);
  });

  it('réserve au gérant le pilotage, sans les écrans d’exécution caisse et tournée', () => {
    const access = resolveRoleAccess(['shop_manager']);
    expect(access.homeScreen).toBe('dashboard');
    expect(canAccessScreen(access.allowedScreens, 'employees')).toBe(true);
    expect(canAccessScreen(access.allowedScreens, 'workshop')).toBe(true);
    expect(canAccessScreen(access.allowedScreens, 'orders')).toBe(true);
    expect(canAccessScreen(access.allowedScreens, 'pos')).toBe(false);
    expect(canAccessScreen(access.allowedScreens, 'courier')).toBe(false);
  });

  it('donne à la caisse la réception et l’atelier, pas la gestion', () => {
    const access = resolveRoleAccess(['cashier']);
    expect(access.homeScreen).toBe('pos');
    expect(access.allowedScreens).toEqual(
      expect.arrayContaining(['pos', 'workshop', 'orders', 'clients', 'messages'])
    );
    expect(canAccessScreen(access.allowedScreens, 'employees')).toBe(false);
    expect(canAccessScreen(access.allowedScreens, 'settings')).toBe(false);
    expect(canAccessScreen(access.allowedScreens, 'expenses')).toBe(false);
  });

  it('limite l’atelier à la production, aux commandes et aux messages', () => {
    const access = resolveRoleAccess(['workshop']);
    expect(access.homeScreen).toBe('workshop');
    expect(access.allowedScreens).toEqual(['workshop', 'orders', 'messages']);
  });
});

describe('roleAccess — le propriétaire joue tous les rôles', () => {
  it('donne au propriétaire la vue complète par défaut', () => {
    const access = resolveRoleAccess(['organization_owner']);
    expect(access.isOrganizationOwner).toBe(true);
    expect(access.isFullAccess).toBe(true);
    expect(access.homeScreen).toBe('dashboard');
    expect(access.allowedScreens).toEqual([...ALL_ERP_SCREENS]);
    expect(ROLE_ALLOWED_SCREENS.organization_owner).toEqual([...ALL_ERP_SCREENS]);
  });

  it('laisse le propriétaire basculer vers la vue d’un rôle absent', () => {
    const asCourier = resolveRoleAccess(['organization_owner'], 'courier');
    expect(asCourier.isOrganizationOwner).toBe(true);
    expect(asCourier.isFullAccess).toBe(false);
    expect(asCourier.roleView).toBe('courier');
    expect(asCourier.homeScreen).toBe('courier');
    expect(asCourier.allowedScreens).toEqual(['courier', 'messages']);

    const asCashier = resolveRoleAccess(['organization_owner'], 'cashier');
    expect(asCashier.homeScreen).toBe('pos');
    expect(canAccessScreen(asCashier.allowedScreens, 'pos')).toBe(true);

    const backToOwner = resolveRoleAccess(['organization_owner'], 'organization_owner');
    expect(backToOwner.isFullAccess).toBe(true);
    expect(backToOwner.homeScreen).toBe('dashboard');
  });

  it('reste complet même si le propriétaire cumule un autre rôle', () => {
    const access = resolveRoleAccess(['courier', 'organization_owner']);
    expect(access.isOrganizationOwner).toBe(true);
    expect(access.isFullAccess).toBe(true);
    expect(access.allowedScreens).toEqual([...ALL_ERP_SCREENS]);
  });

  it('ignore une vue demandée par un compte qui n’est pas propriétaire', () => {
    const access = resolveRoleAccess(['courier'], 'organization_owner');
    expect(access.isOrganizationOwner).toBe(false);
    expect(access.homeScreen).toBe('courier');
    expect(access.allowedScreens).toEqual(['courier', 'messages']);
  });
});

describe('roleAccess — comptes multi-rôles et démonstration', () => {
  it('unit les écrans des rôles cumulés et choisit l’accueil prioritaire', () => {
    expect(getPrimaryStaffRole(['courier', 'cashier'])).toBe('cashier');
    expect(getPrimaryStaffRole(['workshop', 'shop_manager'])).toBe('shop_manager');
    expect(getPrimaryStaffRole([])).toBeNull();

    const access = resolveRoleAccess(['courier', 'shop_manager']);
    expect(access.roleView).toBe('shop_manager');
    expect(access.homeScreen).toBe('dashboard');
    expect(canAccessScreen(access.allowedScreens, 'employees')).toBe(true);
    expect(canAccessScreen(access.allowedScreens, 'courier')).toBe(true);
  });

  it('laisse la démonstration locale entièrement ouverte', () => {
    const access = resolveRoleAccess([]);
    expect(access.allowedScreens).toEqual([...ALL_ERP_SCREENS]);
    expect(access.homeScreen).toBe('dashboard');
    expect(access.isOrganizationOwner).toBe(false);
  });

  it('permet d’essayer une vue de rôle en démonstration locale', () => {
    const access = resolveRoleAccess([], 'courier');
    expect(access.isOrganizationOwner).toBe(false);
    expect(access.roleView).toBe('courier');
    expect(access.homeScreen).toBe('courier');
    expect(access.allowedScreens).toEqual(['courier', 'messages']);
  });

  it('retient les rôles de la portée en filtrant les valeurs inconnues', () => {
    const scope: WorkspaceScope = {
      ...DEMO_WORKSPACE_SCOPE,
      staffRoles: ['courier', 'courier'],
      userRole: 'shop_manager',
    };
    expect(getWorkspaceStaffRoles(scope)).toEqual(['courier', 'shop_manager']);
    expect(getWorkspaceStaffRoles(DEMO_WORKSPACE_SCOPE)).toEqual([]);
  });
});

describe('roleAccess — résolution d’écran', () => {
  it('conserve un écran autorisé et rabat les autres sur l’accueil', () => {
    const access = resolveRoleAccess(['courier']);
    expect(resolveAccessibleScreen('courier', access.allowedScreens, access.homeScreen)).toBe(
      'courier'
    );
    expect(resolveAccessibleScreen('settings', access.allowedScreens, access.homeScreen)).toBe(
      'courier'
    );
    expect(resolveAccessibleScreen('dashboard', access.allowedScreens, access.homeScreen)).toBe(
      'courier'
    );
  });
});
