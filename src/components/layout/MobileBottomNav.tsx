import React from 'react';
import {
  LayoutDashboard,
  PlusCircle,
  WashingMachine,
  Truck,
  Menu,
} from 'lucide-react';
import { useApp, type ScreenId } from '../../context/AppContext';
import { isLogisticsTaskActionable } from '../../lib/logistics';
import { getOrdersOutForDeliveryIds, hasStructuredStorage } from '../../lib/storage';

interface BottomNavItem {
  id: ScreenId | 'more';
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  badge?: number;
}

/**
 * Barre de navigation inférieure mobile-first (zone du pouce, visible < 768 px).
 * Hauteur compacte (60 px + zone de sécurité) pour rester sous le plafond de
 * 15 % d'éléments collants cumulés avec l'en-tête supérieur (52 px).
 */
export const MobileBottomNav: React.FC = () => {
  const {
    activeScreen,
    setActiveScreen,
    isMobileMenuOpen,
    toggleMobileMenu,
    setMobileMenuOpen,
    orders,
    logisticsTasks,
    allowedScreens,
  } = useApp();

  const logisticsActionCount = logisticsTasks.filter(isLogisticsTaskActionable).length;
  const outForDeliveryIds = getOrdersOutForDeliveryIds(logisticsTasks);
  const storageActionCount = orders.filter(
    (order) =>
      order.status === 'ready' &&
      !outForDeliveryIds.has(order.id) &&
      !hasStructuredStorage(order)
  ).length;
  const workshopActionCount = storageActionCount + logisticsActionCount;

  const bottomItems: BottomNavItem[] = [
    { id: 'dashboard', label: 'Accueil', icon: LayoutDashboard },
    { id: 'pos', label: 'Caisse', icon: PlusCircle },
    {
      id: 'workshop',
      label: 'Atelier',
      icon: WashingMachine,
      badge: workshopActionCount > 0 ? workshopActionCount : undefined,
    },
    {
      id: 'courier',
      label: 'Tournée',
      icon: Truck,
      badge: logisticsActionCount > 0 ? logisticsActionCount : undefined,
    },
  ];
  // Rôle connecté uniquement : un coursier ne garde que sa tournée (+ Plus
  // pour la messagerie), un gérant ne voit pas Caisse/Tournée en exécution.
  const visibleBottomItems = bottomItems.filter((item) =>
    allowedScreens.includes(item.id as ScreenId)
  );
  const bottomScreenIds = new Set(visibleBottomItems.map((item) => item.id));
  const hasDrawerOnlyScreen = allowedScreens.some((screen) => !bottomScreenIds.has(screen));
  const items: BottomNavItem[] = hasDrawerOnlyScreen
    ? [...visibleBottomItems, { id: 'more', label: 'Plus', icon: Menu }]
    : visibleBottomItems;

  const isMoreActive =
    isMobileMenuOpen ||
    (activeScreen !== 'dashboard' &&
      activeScreen !== 'pos' &&
      activeScreen !== 'workshop' &&
      activeScreen !== 'courier');

  const handleTap = (id: ScreenId | 'more') => {
    if (id === 'more') {
      toggleMobileMenu();
      return;
    }
    setActiveScreen(id);
    setMobileMenuOpen(false);
  };

  return (
    <nav
      aria-label="Navigation mobile"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 glass-bar border-t border-zinc-200/90 dark:border-zinc-800 pb-safe"
    >
      <div
        className="grid h-[56px] items-stretch"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.id === 'more' ? isMoreActive : activeScreen === item.id && !isMobileMenuOpen;
          const isPos = item.id === 'pos';

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleTap(item.id)}
              aria-current={active && item.id !== 'more' ? 'page' : undefined}
              aria-expanded={item.id === 'more' ? isMobileMenuOpen : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] px-1 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
                active
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {/* Filet supérieur discret d'état actif */}
              <span
                aria-hidden="true"
                className={`absolute top-0 left-1/2 -translate-x-1/2 h-[2px] rounded-full bg-blue-600 dark:bg-blue-400 transition-[width,opacity] duration-200 ${
                  active && !isPos ? 'w-7 opacity-100' : 'w-0 opacity-0'
                }`}
              />

              <span
                className={`relative flex items-center justify-center transition-transform duration-150 ${
                  isPos
                    ? active
                      ? 'h-8 w-8 rounded-xl bg-blue-600 text-white dark:bg-blue-400 dark:text-zinc-950'
                      : 'h-8 w-8 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                    : ''
                }`}
              >
                <Icon className="h-[19px] w-[19px]" strokeWidth={active || isPos ? 2.2 : 1.8} aria-hidden="true" />
                {item.badge !== undefined && !isPos && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 dark:bg-blue-400 text-white dark:text-zinc-950 text-[9.5px] font-bold leading-4 text-center tabular-nums">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </span>

              <span
                className={`text-[10.5px] leading-none tracking-tight whitespace-nowrap ${
                  active ? 'font-bold' : 'font-medium'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
