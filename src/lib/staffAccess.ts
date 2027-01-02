import type { RemoteMembership } from './supabaseOrders';

export type StaffAccessMode =
  | 'supabase-required'
  | 'explicit-local-demo'
  | 'configuration-required';

export interface StaffAccessEnvironment {
  supabaseConfigured: boolean;
  isDevelopment: boolean;
  allowLocalDemo: boolean;
}

export const STAFF_ROLES = [
  'organization_owner',
  'shop_manager',
  'cashier',
  'workshop',
  'courier',
] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

const parseBooleanEnv = (value: string | undefined): boolean =>
  value?.trim().toLowerCase() === 'true';

export const getStaffAccessEnvironment = (
  supabaseConfigured: boolean
): StaffAccessEnvironment => {
  const rawAllowDemo = import.meta.env.VITE_ALLOW_LOCAL_DEMO;
  const allowLocalDemo =
    rawAllowDemo !== undefined && rawAllowDemo.trim() !== ''
      ? parseBooleanEnv(rawAllowDemo)
      : !supabaseConfigured;
  return {
    supabaseConfigured,
    isDevelopment: import.meta.env.DEV || allowLocalDemo,
    allowLocalDemo,
  };
};

/**
 * La démonstration locale exige à la fois le développement et son activation
 * explicite. Elle n’est jamais un repli implicite et reste indisponible dans un
 * build de production, qui exige Supabase et une session authentifiée.
 */
export const resolveStaffAccessMode = (
  environment: StaffAccessEnvironment
): StaffAccessMode => {
  if (environment.isDevelopment && environment.allowLocalDemo) return 'explicit-local-demo';
  if (environment.supabaseConfigured) return 'supabase-required';
  return 'configuration-required';
};

/**
 * Le stockage local peut rester disponible pour l’ERP sans jamais faire passer
 * la console éditeur en démonstration lorsqu’un projet Supabase est configuré.
 * Les deux espaces conservent ainsi leurs sources et leurs données distinctes.
 */
export const resolvePlatformAdminAccessMode = (
  environment: StaffAccessEnvironment
): StaffAccessMode => {
  if (environment.supabaseConfigured) return 'supabase-required';
  return resolveStaffAccessMode(environment);
};

export const isStaffRole = (value: string): value is StaffRole =>
  (STAFF_ROLES as readonly string[]).includes(value);

export const getActiveStaffMemberships = (
  memberships: readonly RemoteMembership[]
): RemoteMembership[] =>
  memberships.filter(
    (membership) => membership.status === 'active' && isStaffRole(membership.role)
  );

export const hasActiveStaffMembership = (
  memberships: readonly RemoteMembership[]
): boolean => getActiveStaffMemberships(memberships).length > 0;

/**
 * Rôles actifs d'un compte pour une organisation et une agence données.
 *
 * Un même compte peut cumuler plusieurs rattachements (par exemple
 * propriétaire de l'organisation et coursier d'une de ses agences) : la
 * portée du shell retient tous ceux de l'agence effective — rattachement à
 * l'organisation (`shop_id` nul, typiquement le propriétaire) ou à cette
 * agence — afin que l'interface ne perde aucun droit réel au profit du seul
 * rattachement « principal ». La sélection de l'organisation elle-même
 * reste faite par la garde d'accès.
 */
export const getStaffRolesForWorkspace = (
  memberships: readonly RemoteMembership[],
  organizationId: string | null,
  shopId: string | null
): StaffRole[] => {
  if (!organizationId) return [];
  const roles: StaffRole[] = [];
  for (const membership of getActiveStaffMemberships(memberships)) {
    if (membership.organization_id !== organizationId) continue;
    const scopedToShop =
      membership.shop_id === null || membership.shop_id === shopId;
    if (!scopedToShop) continue;
    const role = membership.role as StaffRole;
    if (!roles.includes(role)) roles.push(role);
  }
  return roles;
};

export const formatStaffRole = (role: string): string => {
  switch (role) {
    case 'organization_owner':
      return 'Propriétaire';
    case 'shop_manager':
      return 'Responsable d’agence';
    case 'cashier':
      return 'Caisse / réception';
    case 'workshop':
      return 'Atelier';
    case 'courier':
      return 'Coursier';
    default:
      return role;
  }
};
