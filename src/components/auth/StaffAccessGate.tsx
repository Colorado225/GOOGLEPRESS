import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { KeyRound, Loader2, LockKeyhole, LogOut, RefreshCw, Store } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { fetchPlatformPublicConfig, isPlatformAdminUser } from '../../lib/platformAdmin';
import { PLATFORM_ADMIN_PATH } from '../../lib/platformAdminAuth';
import { validateNewPassword } from '../../lib/customerAuth';
import {
  STAFF_ONBOARDING_PATH,
  mapStaffAuthError,
} from '../../lib/staffAuth';
import { getStaffLoginRedirectPath } from '../../lib/routes';
import { clearWorkspaceSessionPersistence } from '../../lib/sessionPersistence';
import {
  formatStaffRole,
  getActiveStaffMemberships,
  getStaffAccessEnvironment,
  getStaffRolesForWorkspace,
  resolveStaffAccessMode,
  type StaffRole,
} from '../../lib/staffAccess';
import {
  listAccessibleOrganizations,
  listAccessibleShops,
  listCurrentMemberships,
  type RemoteMembership,
} from '../../lib/supabaseOrders';
import { getCustomerProfile } from '../../lib/supabaseCustomer';
import type { WorkspaceScope } from '../../lib/workspaceScope';
import { WorkspaceScopeProvider } from '../../context/WorkspaceScopeContext';
import { AuthPasswordField } from './AuthFields';
import {
  authPrimaryButtonClassName,
  authSecondaryButtonClassName,
} from './authStyles';
import {
  StaffAuthAlert,
  StaffAuthHeader,
  StaffAuthLoading,
  staffPanelClassName,
  staffShellClassName,
} from './StaffAuthCommon';

interface StaffAccessGateProps {
  children: React.ReactNode;
}

/**
 * Frontière d'accès de l'ERP :
 * - démonstration locale explicite (développement avec variable dédiée) :
 *   l'ERP s'ouvre immédiatement, avec des données locales du navigateur ;
 * - production configurée : session Supabase + membership actif exigés.
 *   Sans session, on redirige vers la page /connexion ; sans rattachement,
 *   un propriétaire peut créer son pressing via /bienvenue ;
 * - production non configurée : erreur de configuration, jamais de démo
 *   implicite.
 * Cette garde n'est qu'une frontière d'interface : la RLS et les RPC
 * PostgreSQL restent l'autorité pour chaque donnée et chaque action.
 */
export const StaffAccessGate: React.FC<StaffAccessGateProps> = ({ children }) => {
  const mode = resolveStaffAccessMode(getStaffAccessEnvironment(isSupabaseConfigured));
  const [session, setSession] = useState<Session | null>(null);
  const [memberships, setMemberships] = useState<RemoteMembership[]>([]);
  const [loadingSession, setLoadingSession] = useState(
    mode === 'supabase-required' && Boolean(supabase)
  );
  const [checkingMemberships, setCheckingMemberships] = useState(false);
  const [membershipCheckComplete, setMembershipCheckComplete] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  // Portée réelle transmise au shell ERP : organisation et agence effectives.
  // Tant qu'elle n'est pas résolue, l'ERP n'est pas monté — sans quoi il
  // choisirait la portée de démonstration (données d'exemple).
  const [workspaceScope, setWorkspaceScope] = useState<WorkspaceScope | null>(null);
  const [workspaceSuspended, setWorkspaceSuspended] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState<string | null>(null);
  // Référence à jour pour l'écouteur Auth, conservé sans le réabonner à
  // chaque chargement des informations de l'organisation.
  const workspaceScopeRef = useRef<WorkspaceScope | null>(null);
  workspaceScopeRef.current = workspaceScope;

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (mode === 'supabase-required') {
      document.title = 'Accès personnel — PressingPro CI';
    }
  }, [mode]);

  useEffect(() => {
    if (mode !== 'supabase-required' || !supabase) return;

    let cancelled = false;
    supabase.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (cancelled) return;
        if (sessionError) setError(mapStaffAuthError(sessionError));
        setSession(data.session);
      })
      .finally(() => {
        if (!cancelled) setLoadingSession(false);
      });

    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'SIGNED_OUT') {
        // Supabase supprime le jeton Auth ; retirer aussi le brouillon et le
        // panier de cette session, sans effacer les données métier validées.
        if (workspaceScopeRef.current) {
          clearWorkspaceSessionPersistence(workspaceScopeRef.current);
        }
        workspaceScopeRef.current = null;
      }
      setSession(nextSession);
      setLoadingSession(false);
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
      if (!nextSession) {
        setMemberships([]);
        setMembershipCheckComplete(false);
        setRecoveryMode(false);
        setWorkspaceScope(null);
        setWorkspaceSuspended(false);
      }
    });

    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, [mode]);

  const loadMemberships = useCallback(async () => {
    if (!supabase || !session || recoveryMode) return;
    setCheckingMemberships(true);
    setMembershipCheckComplete(false);
    setWorkspaceSuspended(false);
    setMaintenanceMessage(null);
    setError(null);
    try {
      const remoteMemberships = await listCurrentMemberships(session.user.id);
      setMemberships(remoteMemberships);

      const activeMemberships = getActiveStaffMemberships(remoteMemberships);
      if (activeMemberships.length === 0) {
        const platformAdmin = await isPlatformAdminUser(session.user.id).catch(() => false);
        if (platformAdmin) {
          window.location.replace(PLATFORM_ADMIN_PATH);
          return;
        }
        setWorkspaceScope(null);
        return;
      }

      const platformConfig = await fetchPlatformPublicConfig().catch(() => null);
      if (platformConfig?.maintenance_mode) {
        setMaintenanceMessage(
          platformConfig.support_message.trim() ||
            'Une maintenance de PressingPro CI est en cours. Réessayez après l’intervention.'
        );
        setWorkspaceScope(null);
        return;
      }

      // Le nom de l'enseigne ne conditionne jamais l'accès : si la lecture
      // échoue, l'ERP s'ouvre avec un libellé neutre, mais la portée reste
      // « réelle » et donc vide de toute donnée d'exemple.
      let primary = activeMemberships[0];
      let organizationName: string | null = null;
      let shopName: string | null = null;
      // Le propriétaire initial est rattaché à l'organisation sans agence :
      // on retient alors la première agence de l'organisation, celle que
      // l'onboarding vient de créer.
      let shopId: string | null = primary.shop_id ?? null;
      try {
        const [organizations, shops] = await Promise.all([
          listAccessibleOrganizations(),
          listAccessibleShops(),
        ]);
        const accessiblePrimary = activeMemberships.find((membership) => {
          if (!organizations.some((entry) => entry.id === membership.organization_id)) {
            return false;
          }
          const organizationShops = shops.filter(
            (shop) => shop.organization_id === membership.organization_id
          );
          return membership.shop_id
            ? organizationShops.some((shop) => shop.id === membership.shop_id)
            : organizationShops.length > 0;
        });
        if (!accessiblePrimary) {
          setWorkspaceSuspended(true);
          setWorkspaceScope(null);
          return;
        }
        primary = accessiblePrimary;
        organizationName =
          organizations.find((entry) => entry.id === primary.organization_id)?.name ?? null;
        const organizationShops = shops.filter(
          (shop) => shop.organization_id === primary.organization_id
        );
        shopId = primary.shop_id ?? organizationShops[0]?.id ?? null;
        shopName =
          organizationShops.find((shop) => shop.id === shopId)?.name ??
          organizationShops[0]?.name ??
          null;
      } catch {
        organizationName = null;
        shopName = null;
      }

      // Identité affichée : profil applicatif d'abord, puis métadonnées Auth,
      // puis la partie locale de l'e-mail. Aucun nom d'exemple en repli.
      let userName: string | null = null;
      try {
        const profile = await getCustomerProfile(session.user.id);
        userName = profile?.display_name?.trim() || null;
      } catch {
        userName = null;
      }
      if (!userName) {
        const metadataName =
          session.user.user_metadata?.full_name ?? session.user.user_metadata?.name;
        userName = typeof metadataName === 'string' && metadataName.trim()
          ? metadataName.trim()
          : (session.user.email?.split('@')[0] ?? null);
      }

      // Tous les rôles actifs du compte pour cette agence : un propriétaire
      // aussi coursier, ou un gérant aussi caissier, ne doit pas perdre ses
      // autres écrans derrière le seul rattachement principal. La fiche
      // employé liée (rôles d'exécution d'abord) ouvre l'écran coursier sur
      // la bonne personne sur un appareil partagé.
      const staffRoles = getStaffRolesForWorkspace(
        activeMemberships,
        primary.organization_id,
        shopId
      );
      const linkedMembership =
        activeMemberships.find(
          (membership) =>
            membership.organization_id === primary.organization_id &&
            Boolean(membership.employee_id) &&
            (membership.role === 'courier' || membership.role === 'workshop')
        ) ??
        activeMemberships.find(
          (membership) =>
            membership.organization_id === primary.organization_id && Boolean(membership.employee_id)
        ) ??
        primary;

      setWorkspaceScope({
        mode: 'live',
        organizationId: primary.organization_id,
        shopId,
        organizationName,
        shopName,
        userName,
        userRoleLabel: formatStaffRole(primary.role),
        userRole: primary.role as StaffRole,
        staffRoles,
        userEmployeeId: linkedMembership.employee_id ?? null,
      });
    } catch (membershipError) {
      setMemberships([]);
      setWorkspaceScope(null);
      setError(
        membershipError instanceof Error
          ? membershipError.message
          : 'Les autorisations de ce compte sont illisibles.'
      );
    } finally {
      setCheckingMemberships(false);
      setMembershipCheckComplete(true);
    }
  }, [recoveryMode, session]);

  const sessionUserId = session?.user.id ?? null;
  useEffect(() => {
    if (mode !== 'supabase-required' || !sessionUserId || recoveryMode) return;
    void loadMemberships();
    // `loadMemberships` lit la session du rendu courant. Ne pas relancer ce
    // chargement à chaque nouvel objet Session : Supabase en émet notamment
    // au retour sur l'onglet (SIGNED_IN) et après un TOKEN_REFRESHED. Seuls
    // un changement d'utilisateur ou une revérification explicite justifient
    // de refermer temporairement le shell ERP.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, recoveryMode, refreshTick, sessionUserId]);

  // Aucune session établie : la connexion vit sur sa page dédiée. Si le
  // visiteur visait un écran ERP précis (lien profond), la destination est
  // conservée en paramètre `retour` — validée par liste blanche côté
  // connexion — pour l'y ramener après authentification.
  const shouldRedirectToLogin =
    mode === 'supabase-required' && !loadingSession && !session && !recoveryMode;
  useEffect(() => {
    if (shouldRedirectToLogin) {
      window.location.replace(
        getStaffLoginRedirectPath(window.location.pathname)
      );
    }
  }, [shouldRedirectToLogin]);

  if (mode === 'explicit-local-demo') return <>{children}</>;

  if (mode === 'configuration-required') {
    return (
      <main className={staffShellClassName}>
        <section className={staffPanelClassName} aria-labelledby="staff-config-title">
          <StaffAuthHeader
            title="Configuration requise"
            description="Ce build de production ne peut pas ouvrir l’ERP sans le client Supabase du personnel. Aucune donnée de démonstration n’a été chargée."
          />
          <div className="mt-5">
            <StaffAuthAlert tone="error">
              Renseignez `VITE_SUPABASE_URL` et la clé publique Supabase, puis
              redéployez. Le mode local doit être explicitement réservé à une
              démonstration avec `VITE_ALLOW_LOCAL_DEMO=true`.
            </StaffAuthAlert>
          </div>
        </section>
      </main>
    );
  }

  if (!supabase) {
    return (
      <main className={staffShellClassName}>
        <section className={staffPanelClassName}>
          <StaffAuthHeader
            title="Service d’authentification indisponible"
            description="La configuration annonce Supabase, mais le client n’a pas pu être initialisé."
          />
        </section>
      </main>
    );
  }

  const authClient = supabase;
  const activeMemberships = getActiveStaffMemberships(memberships);

  if (
    !recoveryMode &&
    session &&
    membershipCheckComplete &&
    activeMemberships.length > 0 &&
    workspaceScope
  ) {
    return <WorkspaceScopeProvider scope={workspaceScope}>{children}</WorkspaceScopeProvider>;
  }

  const signOut = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const { error: signOutError } = await authClient.auth.signOut();
    setBusy(false);
    if (signOutError) {
      setError(mapStaffAuthError(signOutError));
      return;
    }
    setNewPassword('');
    setConfirmPassword('');
    // La perte de session déclenche la redirection vers /connexion.
  };

  const submitNewPassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const validationError = validateNewPassword(newPassword, confirmPassword);
    setMessage(null);
    setError(validationError);
    if (validationError) return;

    setBusy(true);
    const { error: updateError } = await authClient.auth.updateUser({
      password: newPassword,
    });
    setBusy(false);
    setNewPassword('');
    setConfirmPassword('');
    if (updateError) {
      setError(mapStaffAuthError(updateError));
      return;
    }
    setRecoveryMode(false);
    setRefreshTick((value) => value + 1);
    setMessage('Mot de passe modifié. Vérification de vos accès d’agence…');
  };

  if (shouldRedirectToLogin) {
    return <StaffAuthLoading label="Redirection vers la page de connexion…" />;
  }

  if (session && maintenanceMessage) {
    return (
      <main className={staffShellClassName}>
        <section className={staffPanelClassName}>
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-300">
            <LockKeyhole className="h-5 w-5" aria-hidden="true" />
          </div>
          <StaffAuthHeader
            title="Maintenance de PressingPro CI"
            description="L’éditeur a planifié une interruption pour votre espace. Vos données restent conservées ; seule la console d’administration plateforme reste ouverte pendant l’opération."
          />
          <div className="mt-5 space-y-4">
            <StaffAuthAlert tone="warning">{maintenanceMessage}</StaffAuthAlert>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                className={authSecondaryButtonClassName}
                onClick={() => setRefreshTick((value) => value + 1)}
                disabled={busy || checkingMemberships}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Revérifier la disponibilité
              </button>
              <button
                type="button"
                className={authSecondaryButtonClassName}
                onClick={() => void signOut()}
                disabled={busy}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Se déconnecter
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  if (session && workspaceSuspended) {
    return (
      <main className={staffShellClassName}>
        <section className={staffPanelClassName}>
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300">
            <LockKeyhole className="h-5 w-5" aria-hidden="true" />
          </div>
          <StaffAuthHeader
            title="Compte du pressing verrouillé"
            description="L’accès de cette organisation est suspendu par l’administration de PressingPro CI. Les données sont conservées, mais les écrans métier et les écritures restent fermés. Contactez le support de l’éditeur pour régulariser le compte."
          />
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              className={authSecondaryButtonClassName}
              onClick={() => setRefreshTick((value) => value + 1)}
              disabled={busy || checkingMemberships}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Revérifier l’accès
            </button>
            <button
              type="button"
              className={authPrimaryButtonClassName}
              onClick={() => void signOut()}
              disabled={busy}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Se déconnecter
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (
    loadingSession ||
    (session &&
      (checkingMemberships ||
        !membershipCheckComplete ||
        (activeMemberships.length > 0 && !workspaceScope)) &&
      !recoveryMode)
  ) {
    return (
      <StaffAuthLoading label="Vérification de la session et des autorisations…" />
    );
  }

  if (session && recoveryMode) {
    return (
      <main className={staffShellClassName}>
        <section className={staffPanelClassName}>
          <StaffAuthHeader
            title="Nouveau mot de passe"
            description="Choisissez le nouveau mot de passe de votre compte personnel, puis vos accès d’agence seront revérifiés."
          />
          <form
            className="mt-6 space-y-4"
            onSubmit={(event) => void submitNewPassword(event)}
            noValidate
          >
            {error && <StaffAuthAlert tone="error">{error}</StaffAuthAlert>}
            {message && <StaffAuthAlert tone="success">{message}</StaffAuthAlert>}
            <AuthPasswordField
              id="staff-new-password"
              label="Nouveau mot de passe"
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              disabled={busy}
            />
            <p className="-mt-2 text-[12px] text-zinc-500 dark:text-zinc-400">
              Au moins 8 caractères.
            </p>
            <AuthPasswordField
              id="staff-confirm-password"
              label="Confirmer le mot de passe"
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              disabled={busy}
            />
            <button
              type="submit"
              className={authPrimaryButtonClassName}
              disabled={busy}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <KeyRound className="h-4 w-4" aria-hidden="true" />
              )}
              Enregistrer le mot de passe
            </button>
            <button
              type="button"
              className={authSecondaryButtonClassName}
              onClick={() => void signOut()}
              disabled={busy}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Fermer cette session
            </button>
          </form>
        </section>
      </main>
    );
  }

  if (session && membershipCheckComplete && activeMemberships.length === 0 && error) {
    return (
      <main className={staffShellClassName}>
        <section className={staffPanelClassName}>
          <StaffAuthHeader
            title="Vérification des accès impossible"
            description="Le service n’a pas pu lire les rattachements du compte. Ce résultat n’est pas traité comme une absence de pressing et aucun parcours de création ne vous est proposé."
          />
          <div className="mt-5 space-y-4">
            <StaffAuthAlert tone="error">{error}</StaffAuthAlert>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                className={authSecondaryButtonClassName}
                onClick={() => setRefreshTick((value) => value + 1)}
                disabled={busy || checkingMemberships}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Revérifier mes accès
              </button>
              <button
                type="button"
                className={authSecondaryButtonClassName}
                onClick={() => void signOut()}
                disabled={busy}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Se déconnecter
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  if (session && membershipCheckComplete && activeMemberships.length === 0 && !error) {
    return (
      <main className={staffShellClassName}>
        <section className={staffPanelClassName}>
          <StaffAuthHeader
            title="Aucun accès d’agence actif"
            description="Votre compte est authentifié, mais il n’est rattaché à aucun rôle actif d’un pressing. L’ERP reste fermé."
          />
          <div className="mt-5 space-y-4">
            {error ? (
              <StaffAuthAlert tone="error">{error}</StaffAuthAlert>
            ) : (
              <StaffAuthAlert tone="warning">
                Vous gérez un pressing ? Créez votre organisation ci-dessous.
                Vous êtes employé(e) ? Demandez à votre propriétaire ou
                responsable d’activer votre accès. Un compte client ne donne
                pas accès aux écrans du personnel.
              </StaffAuthAlert>
            )}
            <dl className="rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-[13px] dark:border-zinc-800 dark:bg-zinc-800/60">
              <dt className="font-bold text-zinc-500 dark:text-zinc-400">
                Compte connecté
              </dt>
              <dd className="mt-1 break-all font-semibold">
                {session.user.email ?? 'Non renseigné'}
              </dd>
              <dt className="mt-3 font-bold text-zinc-500 dark:text-zinc-400">
                Rôles renvoyés
              </dt>
              <dd className="mt-1 font-semibold">
                {memberships.length > 0
                  ? memberships
                      .map((membership) => formatStaffRole(membership.role))
                      .join(', ')
                  : 'Aucun'}
              </dd>
            </dl>
            <a href={STAFF_ONBOARDING_PATH} className={authPrimaryButtonClassName}>
              <Store className="h-4 w-4" aria-hidden="true" />
              Créer mon pressing
            </a>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                className={authSecondaryButtonClassName}
                onClick={() => setRefreshTick((value) => value + 1)}
                disabled={busy || checkingMemberships}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Revérifier mes accès
              </button>
              <button
                type="button"
                className={authSecondaryButtonClassName}
                onClick={() => void signOut()}
                disabled={busy}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Se déconnecter
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  return <StaffAuthLoading label="Vérification de la session et des autorisations…" />;
};
