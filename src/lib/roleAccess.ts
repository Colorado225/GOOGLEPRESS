import type { ScreenId } from '../context/store/types';
import type { StaffRole } from './staffAccess';
import { isStaffRole } from './staffAccess';
import type { WorkspaceScope } from './workspaceScope';

/**
 * Accès aux écrans ERP selon le rôle du compte connecté.
 *
 * Frontière d'interface uniquement : la RLS et les RPC PostgreSQL restent
 * l'autorité pour chaque donnée et chaque action. Cette matrice décide quels
 * écrans sont proposés (barre latérale, navigation mobile, en-tête) et vers
 * quel écran un compte arrive après connexion — jamais un droit serveur.
 *
 * Règle du propriétaire : un compte `organization_owner` a accès à **tous**
 * les écrans et peut, depuis son interface, jouer le rôle d'un employé
 * absent (gérant, caisse, atelier, coursier) via le sélecteur de vue de la
 * barre latérale. Même sans aucun employé embauché, le propriétaire n'est
 * donc jamais bloqué hors d'un rôle. C'est l'inverse pour les autres rôles :
 * la vue demandée est ignorée si le compte ne la possède pas.
 *
 * Sans rôle connu (démonstration locale explicite), l'interface reste
 * ouverte par défaut — la démonstration n'est pas un espace réel — mais le
 * sélecteur de vue y fonctionne comme bac à sable pour essayer les rôles.
 */

/** Les douze écrans ERP (voir `ERP_ROUTES` dans `lib/routes.ts`). */
export const ALL_ERP_SCREENS: readonly ScreenId[] = [
  'dashboard',
  'pos',
  'workshop',
  'courier',
  'orders',
  'clients',
  'messages',
  'employees',
  'inventory',
  'expenses',
  'reports',
  'settings',
];

/**
 * Écrans proposés par rôle.
 *
 * - Propriétaire : tout, y compris l'exécution caisse et tournée.
 * - Gérant (`shop_manager`) : pilotage et supervision — il voit l'atelier et
 *   les tournées côté organisation (Atelier → Tournées), mais pas les écrans
 *   d'exécution POS et « Ma tournée », réservés à la caisse et au coursier.
 * - Caisse : réception, atelier (comptage, remises), commandes et clients.
 * - Atelier : production, commandes et messagerie.
 * - Coursier : sa tournée et la messagerie.
 *
 * La messagerie est commune : chaque rôle doit pouvoir échanger avec
 * l'agence et les clients.
 */
export const ROLE_ALLOWED_SCREENS: Record<StaffRole, readonly ScreenId[]> = {
  organization_owner: ALL_ERP_SCREENS,
  shop_manager: [
    'dashboard',
    'workshop',
    'orders',
    'clients',
    'messages',
    'employees',
    'inventory',
    'expenses',
    'reports',
    'settings',
  ],
  cashier: ['pos', 'workshop', 'orders', 'clients', 'messages'],
  workshop: ['workshop', 'orders', 'messages'],
  courier: ['courier', 'messages'],
};

/** Écran d'arrivée après connexion, par rôle. */
export const ROLE_HOME_SCREEN: Record<StaffRole, ScreenId> = {
  organization_owner: 'dashboard',
  shop_manager: 'dashboard',
  cashier: 'pos',
  workshop: 'workshop',
  courier: 'courier',
};

/** Priorité d'accueil quand un compte cumule plusieurs rôles actifs. */
const ROLE_PRIORITY: readonly StaffRole[] = [
  'organization_owner',
  'shop_manager',
  'cashier',
  'workshop',
  'courier',
];

/** Tous les rôles qu'un propriétaire peut jouer depuis son interface. */
export const OWNER_PLAYABLE_ROLES: readonly StaffRole[] = ROLE_PRIORITY;

export interface RoleAccessResolution {
  /** Rôles actifs réels du compte pour l'agence courante (vide en démo). */
  staffRoles: StaffRole[];
  /** Vrai si le compte est propriétaire de l'organisation. */
  isOrganizationOwner: boolean;
  /**
   * Vue effective : le rôle joué par un propriétaire, sinon le rôle
   * principal du compte. `organization_owner` en repli (démo, vue complète).
   */
  roleView: StaffRole;
  /** Écrans accessibles dans la vue effective. */
  allowedScreens: ScreenId[];
  /** Écran d'arrivée de la vue effective. */
  homeScreen: ScreenId;
  /** Vrai quand aucun écran n'est masqué (propriétaire en vue complète, démo). */
  isFullAccess: boolean;
}

/** Rôles actifs d'une portée de travail, sans doublon ni valeur inconnue. */
export const getWorkspaceStaffRoles = (
  scope: Pick<WorkspaceScope, 'staffRoles' | 'userRole'>
): StaffRole[] => {
  const candidates: readonly string[] = [
    ...(scope.staffRoles ?? []),
    ...(scope.userRole ? [scope.userRole] : []),
  ];
  const roles: StaffRole[] = [];
  for (const candidate of candidates) {
    if (isStaffRole(candidate) && !roles.includes(candidate)) roles.push(candidate);
  }
  return roles;
};

export const isOrganizationOwner = (roles: readonly StaffRole[]): boolean =>
  roles.includes('organization_owner');

/** Rôle principal d'un compte multi-rôles, selon la priorité d'accueil. */
export const getPrimaryStaffRole = (roles: readonly StaffRole[]): StaffRole | null =>
  ROLE_PRIORITY.find((role) => roles.includes(role)) ?? null;

/**
 * Résout les écrans autorisés et l'écran d'arrivée.
 *
 * `requestedView` n'est honorée que pour un propriétaire : c'est elle qui lui
 * permet de jouer un rôle absent (par exemple « Coursier » alors qu'aucun
 * coursier n'est embauché). Pour tout autre compte, une vue demandée hors de
 * ses rôles est ignorée et l'union de ses rôles s'applique.
 */
export const resolveRoleAccess = (
  roles: readonly StaffRole[],
  requestedView?: StaffRole | null
): RoleAccessResolution => {
  const uniqueRoles = ROLE_PRIORITY.filter((role) => roles.includes(role));
  const owner = uniqueRoles.includes('organization_owner');

  // Démonstration locale (aucun rôle réel) : interface complète par
  // défaut, comme avant ; une vue demandée y est honorée à titre d'essai,
  // sans jamais valoir droit réel.
  if (uniqueRoles.length === 0) {
    if (requestedView && isStaffRole(requestedView) && requestedView !== 'organization_owner') {
      return {
        staffRoles: [],
        isOrganizationOwner: false,
        roleView: requestedView,
        allowedScreens: [...ROLE_ALLOWED_SCREENS[requestedView]],
        homeScreen: ROLE_HOME_SCREEN[requestedView],
        isFullAccess: false,
      };
    }
    return {
      staffRoles: [],
      isOrganizationOwner: false,
      roleView: 'organization_owner',
      allowedScreens: [...ALL_ERP_SCREENS],
      homeScreen: 'dashboard',
      isFullAccess: true,
    };
  }

  if (owner) {
    const roleView =
      requestedView && isStaffRole(requestedView) ? requestedView : 'organization_owner';
    const allowedScreens = [...ROLE_ALLOWED_SCREENS[roleView]];
    return {
      staffRoles: uniqueRoles,
      isOrganizationOwner: true,
      roleView,
      allowedScreens,
      homeScreen: ROLE_HOME_SCREEN[roleView],
      isFullAccess: roleView === 'organization_owner',
    };
  }

  const roleView = getPrimaryStaffRole(uniqueRoles) ?? 'organization_owner';
  const allowed = new Set<ScreenId>();
  for (const role of uniqueRoles) {
    for (const screen of ROLE_ALLOWED_SCREENS[role]) allowed.add(screen);
  }
  const allowedScreens = ALL_ERP_SCREENS.filter((screen) => allowed.has(screen));
  return {
    staffRoles: uniqueRoles,
    isOrganizationOwner: false,
    roleView,
    allowedScreens,
    homeScreen: ROLE_HOME_SCREEN[roleView],
    isFullAccess: allowedScreens.length === ALL_ERP_SCREENS.length,
  };
};

export const canAccessScreen = (
  allowedScreens: readonly ScreenId[],
  screen: ScreenId
): boolean => allowedScreens.includes(screen);

/** Écran à afficher pour une demande donnée : elle-même, ou l'accueil. */
export const resolveAccessibleScreen = (
  requested: ScreenId,
  allowedScreens: readonly ScreenId[],
  homeScreen: ScreenId
): ScreenId =>
  canAccessScreen(allowedScreens, requested) ? requested : homeScreen;

/** Écran d'accueil d'une vue de rôle précise (sélecteur du propriétaire). */
export const getRoleHomeScreen = (role: StaffRole): ScreenId => ROLE_HOME_SCREEN[role];
