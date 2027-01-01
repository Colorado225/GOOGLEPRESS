import React, { useEffect, useRef } from 'react';
import {
  Bell,
  MessageCircle,
  Building2,
  House,
  Loader2,
  LogOut,
  PackageCheck,
  Menu,
  RadioTower,
  RefreshCw,
  Shirt,
  Truck,
  UserRound,
  X,
} from 'lucide-react';
import { Badge } from '../common/DataTable';
import {
  CUSTOMER_SECTIONS,
  type CustomerSectionId,
} from '../../lib/customerPortal';

/**
 * Barre latérale de l'espace client : une entrée par section d'activité,
 * avec les pastilles réelles (notifications non lues, demandes de
 * rattachement en attente, commandes prêtes). Sur mobile, la même
 * navigation devient un tiroir ouvert depuis l'en-tête, complété par la
 * barre d'onglets horizontale (`CustomerMobileTabs`) visible en permanence.
 */

const SECTION_ICONS: Record<CustomerSectionId, React.ReactNode> = {
  accueil: <House className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
  commandes: <PackageCheck className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
  'nouvelle-commande': <Shirt className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
  ramassage: <Truck className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
  pressings: <Building2 className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
  messages: <MessageCircle className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
  notifications: <Bell className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
  compte: <UserRound className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />,
};

export interface CustomerSidebarBadges {
  messagesUnread: number;
  notificationsUnread: number;
  pendingLinkRequests: number;
  readyOrders: number;
}

interface CustomerSidebarProps {
  displayName: string;
  email: string | null;
  section: CustomerSectionId;
  badges: CustomerSidebarBadges;
  realtimeLabel: string;
  onSelectSection: (section: CustomerSectionId) => void;
  onRefresh: () => void;
  refreshing: boolean;
  onSignOut: () => void;
  signingOut: boolean;
  /** Tiroir mobile ouvert (l'aside bureau est toujours rendu en `lg:`). */
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const badgeForSection = (
  sectionId: CustomerSectionId,
  badges: CustomerSidebarBadges
): { count: number; label: string } | null => {
  if (sectionId === 'messages' && badges.messagesUnread > 0) {
    return {
      count: badges.messagesUnread,
      label: `${badges.messagesUnread} conversation(s) non lue(s)`,
    };
  }
  if (sectionId === 'notifications' && badges.notificationsUnread > 0) {
    return {
      count: badges.notificationsUnread,
      label: `${badges.notificationsUnread} notification(s) non lue(s)`,
    };
  }
  if (sectionId === 'pressings' && badges.pendingLinkRequests > 0) {
    return {
      count: badges.pendingLinkRequests,
      label: `${badges.pendingLinkRequests} demande(s) de rattachement en attente`,
    };
  }
  if (sectionId === 'commandes' && badges.readyOrders > 0) {
    return {
      count: badges.readyOrders,
      label: `${badges.readyOrders} commande(s) prête(s) à retirer`,
    };
  }
  return null;
};

const getInitials = (name: string): string =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'P';

export const CustomerSidebar: React.FC<CustomerSidebarProps> = ({
  displayName,
  email,
  section,
  badges,
  realtimeLabel,
  onSelectSection,
  onRefresh,
  refreshing,
  onSignOut,
  signingOut,
  mobileOpen,
  onCloseMobile,
}) => {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  // Tiroir mobile : Échap pour fermer, focus rendu au bouton de fermeture,
  // puis restitué à l'en-tête quand le tiroir se referme (comportement du
  // shell ERP, adapté à l'espace client).
  useEffect(() => {
    if (!mobileOpen) return;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const navContent = (
    <>
      <div className="flex items-center gap-3 px-1">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-[15px] font-black text-white shadow-md shadow-blue-600/25">
          P
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-black leading-tight text-white">
            PressingPro CI
          </p>
          <p className="truncate text-[11.5px] font-medium text-zinc-400">
            Mon espace client
          </p>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onCloseMobile}
          aria-label="Fermer le menu"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-300 transition hover:text-white lg:hidden"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-5 flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-3 py-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-500/20 text-[13px] font-black text-blue-300"
        >
          {getInitials(displayName)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-bold text-white">{displayName}</p>
          <p className="truncate text-[11.5px] text-zinc-400">{email ?? 'Compte connecté'}</p>
        </div>
      </div>

      <nav aria-label="Sections de mon espace client" className="mt-5 flex-1 space-y-1">
        <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          Mon activité
        </p>
        {CUSTOMER_SECTIONS.map((item) => {
          const isActive = item.id === section;
          const badge = badgeForSection(item.id, badges);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`group flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13.5px] transition ${
                isActive
                  ? 'bg-blue-600 font-bold text-white shadow-md shadow-blue-600/25'
                  : 'font-medium text-zinc-300 hover:bg-zinc-800/80 hover:text-white'
              }`}
            >
              <span className={isActive ? '' : 'text-zinc-400 group-hover:text-zinc-100'}>
                {SECTION_ICONS[item.id]}
              </span>
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {badge && (
                <span
                  className={`inline-flex min-h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-black tabular-nums ${
                    isActive
                      ? 'bg-white/25 text-white'
                      : 'bg-blue-500/25 text-blue-200'
                  }`}
                  title={badge.label}
                  aria-label={badge.label}
                >
                  {badge.count > 99 ? '99+' : badge.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="space-y-2 pt-4">
        <p className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-zinc-500">
          <RadioTower className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{realtimeLabel}</span>
        </p>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-[13px] font-semibold text-zinc-200 transition hover:border-zinc-700 hover:text-white disabled:opacity-50"
        >
          {refreshing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          )}
          Actualiser
        </button>
        <button
          type="button"
          onClick={onSignOut}
          disabled={signingOut}
          className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-[13px] font-semibold text-zinc-200 transition hover:border-red-400/60 hover:text-red-300 disabled:opacity-50"
        >
          {signingOut ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <LogOut className="h-4 w-4" aria-hidden="true" />
          )}
          Se déconnecter
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* Bureau : colonne latérale fixe, toujours visible en lg et au-delà. */}
      <aside className="sticky top-0 hidden h-screen w-[272px] shrink-0 flex-col overflow-y-auto border-r border-zinc-800 bg-[#0b111a] p-4 text-white lg:flex">
        {navContent}
      </aside>

      {/* Mobile / tablette : tiroir coulissant par-dessus le contenu. */}
      {mobileOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={onCloseMobile}
            className="fixed inset-0 z-40 bg-zinc-950/55 backdrop-blur-[2px] animate-in fade-in duration-150 lg:hidden"
          />
          <aside
            aria-label="Menu de mon espace client"
            className="fixed inset-y-0 left-0 z-50 flex w-[min(300px,86vw)] flex-col overflow-y-auto bg-[#0b111a] p-4 text-white shadow-2xl animate-in slide-in-from-left duration-200 lg:hidden"
          >
            {navContent}
          </aside>
        </>
      )}
    </>
  );
};

interface CustomerMobileTabsProps {
  section: CustomerSectionId;
  badges: CustomerSidebarBadges;
  onSelectSection: (section: CustomerSectionId) => void;
}

/**
 * Barre d'onglets horizontale mobile (sous l'en-tête, collante) : même
 * navigation que la sidebar, défilante horizontalement sans scrollbar.
 * Le bouton « Menu » de l'en-tête ouvre le tiroir complet.
 */
export const CustomerMobileTabs: React.FC<CustomerMobileTabsProps> = ({
  section,
  badges,
  onSelectSection,
}) => (
  <nav
    aria-label="Onglets de mon espace client"
    className="no-scrollbar sticky top-[52px] z-30 -mx-4 flex gap-1.5 overflow-x-auto border-b border-zinc-200 bg-white/95 px-4 py-2 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95 sm:top-[57px] lg:hidden"
  >
    {CUSTOMER_SECTIONS.map((item) => {
      const isActive = item.id === section;
      const badge = badgeForSection(item.id, badges);
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelectSection(item.id)}
          aria-current={isActive ? 'page' : undefined}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-[12.5px] font-bold transition ${
            isActive
              ? 'bg-zinc-950 text-white dark:bg-zinc-50 dark:text-zinc-950'
              : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
          }`}
        >
          {SECTION_ICONS[item.id]}
          {item.label}
          {badge && (
            <span
              className={`inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10.5px] font-black tabular-nums ${
                isActive
                  ? 'bg-white/25 dark:bg-zinc-950/15'
                  : 'bg-blue-600 text-white'
              }`}
              title={badge.label}
              aria-label={badge.label}
            >
              {badge.count > 99 ? '99+' : badge.count}
            </span>
          )}
        </button>
      );
    })}
  </nav>
);

interface CustomerMobileHeaderProps {
  displayName: string;
  realtimeLabel: string;
  realtimeVariant: 'success' | 'destructive' | 'warning';
  onOpenMenu: () => void;
}

/** En-tête mobile/tablette : marque, bouton Menu (tiroir) et état du suivi. */
export const CustomerMobileHeader: React.FC<CustomerMobileHeaderProps> = ({
  displayName,
  realtimeLabel,
  realtimeVariant,
  onOpenMenu,
}) => (
  <header className="sticky top-0 z-40 -mx-4 border-b border-zinc-200 bg-white/95 px-4 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95 lg:hidden">
    <div className="flex h-[52px] items-center gap-2.5 sm:h-[57px]">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="Ouvrir le menu de mon espace client"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-800 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
      >
        <Menu className="h-5 w-5" aria-hidden="true" />
      </button>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0b111a] text-[14px] font-black text-white dark:bg-zinc-100 dark:text-zinc-950">
        P
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-black leading-tight">PressingPro CI</p>
        <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
          {displayName}
        </p>
      </div>
      <Badge variant={realtimeVariant} className="hidden sm:inline-flex">
        <RadioTower className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden xl:inline">{realtimeLabel}</span>
      </Badge>
    </div>
  </header>
);
