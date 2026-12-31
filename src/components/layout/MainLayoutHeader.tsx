import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import {
  PanelLeftClose,
  PanelLeftOpen,
  Keyboard,
  Plus,
  RefreshCw,
  ChevronRight,
  Search,
  X,
  User,
  FileText,
  Moon,
  Sun,
} from 'lucide-react';
import { formatFCFA } from '../../data/demoData';
import { PressingAlertsButton } from './PressingAlertsButton';
import { SignOutButton } from './SignOutButton';
import { SyncStatusButton } from './SyncStatusButton';
import { getUserDisplayName, getUserInitials, getUserRoleLabel } from '../../lib/workspaceScope';
import { getBrandInitials, resolveShopDisplayName } from '../../lib/shopIdentity';

export const MainLayoutHeader: React.FC = () => {
  const {
    activeScreen,
    setActiveScreen,
    isSidebarCollapsed,
    toggleSidebar,
    theme,
    toggleTheme,
    setShortcutHelpOpen,
    orders,
    customers,
    setPreviewTicket,
    setSelectedCustomer,
    showToast,
    workspace,
    shopSettings,
  } = useApp();

  const brandName = resolveShopDisplayName(shopSettings, workspace);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setMobileSearchOpen(true);
          setTimeout(() => mobileSearchInputRef.current?.focus(), 40);
        } else {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
          setSearchDropdownOpen(true);
        }
      }
      if (e.key === 'Escape') {
        setSearchDropdownOpen(false);
        setMobileSearchOpen(false);
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getScreenTitle = () => {
    switch (activeScreen) {
      case 'dashboard':
        return 'Tableau de bord';
      case 'pos':
        return 'Réception POS';
      case 'workshop':
        return 'Atelier';
      case 'courier':
        return 'Ma tournée';
      case 'orders':
        return 'Commandes';
      case 'clients':
        return 'Clients';
      case 'employees':
        return 'Personnel';
      case 'inventory':
        return 'Stocks';
      case 'expenses':
        return 'Dépenses';
      case 'reports':
        return 'Rapports';
      case 'settings':
        return 'Paramètres';
      default:
        return 'Tableau de bord';
    }
  };

  const query = searchQuery.trim().toLowerCase();
  const matchingOrders = query
    ? orders
        .filter(
          (o) =>
            o.ticketNumber.toLowerCase().includes(query) ||
            o.customerName.toLowerCase().includes(query) ||
            o.customerPhone.includes(searchQuery.trim()) ||
            o.lines.some((l) => l.name.toLowerCase().includes(query))
        )
        .slice(0, 5)
    : [];

  const matchingCustomers = query
    ? customers
        .filter(
          (c) =>
            c.name.toLowerCase().includes(query) ||
            c.phone.includes(searchQuery.trim()) ||
            c.address.toLowerCase().includes(query)
        )
        .slice(0, 3)
    : [];

  const hasResults = matchingOrders.length > 0 || matchingCustomers.length > 0;

  const statusLabelFor = (status: string) => {
    switch (status) {
      case 'received':
        return 'Reçu';
      case 'washing':
        return 'En lavage';
      case 'ironing':
        return 'Repassage';
      case 'ready':
        return 'Prêt';
      case 'delivered':
        return 'Remis';
      default:
        return status;
    }
  };

  const closeSearch = () => {
    setSearchDropdownOpen(false);
    setMobileSearchOpen(false);
    setSearchQuery('');
  };

  const renderSearchResults = () => (
    <>
      {hasResults ? (
        <div className="max-h-[340px] overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800">
          {matchingOrders.length > 0 && (
            <div className="p-2">
              <p className="px-2.5 py-1 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                Commandes
              </p>
              {matchingOrders.map((ord) => (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => {
                    setPreviewTicket(ord);
                    closeSearch();
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2.5 rounded-xl hover:bg-zinc-50 dark:hover:bg-zinc-800 text-left transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        <span className="font-mono">{ord.ticketNumber}</span> · {ord.customerName}
                      </p>
                      <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 truncate">
                        {ord.lines.map((l) => l.name).join(', ')}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-[12.5px] font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                      {formatFCFA(ord.total)}
                    </span>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {statusLabelFor(ord.status)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {matchingCustomers.length > 0 && (
            <div className="p-2">
              <p className="px-2.5 py-1 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                Clients
              </p>
              {matchingCustomers.map((cust) => (
                <button
                  key={cust.id}
                  type="button"
                  onClick={() => {
                    setSelectedCustomer(cust);
                    setActiveScreen('pos');
                    closeSearch();
                    showToast(`Client ${cust.name} sélectionné pour dépôt au comptoir`);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2.5 rounded-xl hover:bg-zinc-50 dark:hover:bg-zinc-800 text-left transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <User className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {cust.name}
                      </p>
                      <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 truncate">
                        {cust.phone}
                        {cust.address ? ` · ${cust.address}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="text-[12px] font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0">
                    Déposer →
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="p-5 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
          Aucun résultat pour « {searchQuery} »
        </div>
      )}
    </>
  );

  return (
    <header className="glass-bar border-b border-zinc-200/80 dark:border-zinc-800 sticky top-0 z-30 pt-safe">
      <div className="flex h-[52px] md:h-[60px] items-center justify-between gap-2 md:gap-6 px-3 sm:px-5">
        {/* Zone gauche : marque mobile / bascule barre latérale bureau + fil d'Ariane */}
        <div className="flex min-w-0 items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={toggleSidebar}
            title={
              isSidebarCollapsed
                ? 'Afficher la barre latérale (Alt+S)'
                : 'Masquer la barre latérale (Alt+S)'
            }
            aria-label={isSidebarCollapsed ? 'Afficher le menu' : 'Masquer le menu'}
            className="hidden md:flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-50 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
          >
            {isSidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>

          {/* Marque compacte sur mobile */}
          <button
            type="button"
            onClick={() => setActiveScreen('dashboard')}
            className="flex md:hidden items-center gap-2 min-w-0 focus:outline-none"
          >
            {shopSettings.logoDataUrl ? (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
                <img
                  src={shopSettings.logoDataUrl}
                  alt=""
                  aria-hidden="true"
                  className="h-full w-full object-contain p-0.5"
                />
              </span>
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-[11px] font-bold text-white dark:bg-blue-400 dark:text-zinc-950 font-display">
                {getBrandInitials(brandName)}
              </span>
            )}
            <span className="truncate font-display text-[15px] font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
              {getScreenTitle()}
            </span>
          </button>

          {/* Marque repliée sur bureau */}
          {isSidebarCollapsed && (
            <button
              type="button"
              onClick={() => setActiveScreen('dashboard')}
              className="hidden md:flex items-center gap-2 pr-2 border-r border-zinc-200 dark:border-zinc-700"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-[10px] font-bold text-white dark:bg-blue-400 dark:text-zinc-950 font-display">
                {getBrandInitials(brandName)}
              </span>
              <span className="max-w-[150px] truncate font-display text-[14px] font-bold text-zinc-950 dark:text-zinc-50">
                {brandName}
              </span>
            </button>
          )}

          {/* Fil d'Ariane bureau */}
          <div className="hidden md:flex min-w-0 items-center gap-1.5 text-[13px] text-zinc-500 dark:text-zinc-400">
            <button
              type="button"
              onClick={() => setActiveScreen('dashboard')}
              className="hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors whitespace-nowrap truncate max-w-[180px]"
              title={brandName}
            >
              {brandName}
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
            <span className="font-semibold text-zinc-950 dark:text-zinc-50 whitespace-nowrap">
              {getScreenTitle()}
            </span>
          </div>
        </div>

        {/* Zone centrale : recherche rapide bureau (⌘K) */}
        <div ref={searchContainerRef} className="relative hidden md:block flex-1 max-w-[400px]">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchDropdownOpen(true);
              }}
              onFocus={() => setSearchDropdownOpen(true)}
              placeholder="Rechercher ticket, client, article…"
              className="w-full h-9 bg-zinc-100/80 dark:bg-zinc-800/70 hover:bg-zinc-100 dark:hover:bg-zinc-800 focus:bg-white dark:focus:bg-zinc-900 border border-transparent focus:border-blue-600 dark:focus:border-blue-400 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 text-[13px] rounded-xl pl-9 pr-14 focus:outline-none focus:ring-4 focus:ring-blue-600/10 transition-all"
            />
            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center">
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Effacer la recherche"
                  className="p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-medium bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-md text-zinc-500">
                  ⌘K
                </kbd>
              )}
            </div>
          </div>

          {searchDropdownOpen && searchQuery.trim().length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl shadow-pop z-50 overflow-hidden animate-in fade-in duration-150">
              {renderSearchResults()}
            </div>
          )}
        </div>

        {/* Zone droite : actions compactes tactiles (mobile 40px / bureau 36px) */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Déclencheur de recherche mobile */}
          <button
            type="button"
            onClick={() => {
              setMobileSearchOpen(true);
              setTimeout(() => mobileSearchInputRef.current?.focus(), 40);
            }}
            aria-label="Rechercher"
            className="flex md:hidden h-10 w-10 items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <Search className="h-[19px] w-[19px]" />
          </button>

          {/* Action principale bureau */}
          {activeScreen !== 'pos' && (
            <button
              type="button"
              onClick={() => setActiveScreen('pos')}
              className="hidden lg:inline-flex h-9 items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 dark:bg-blue-400 dark:hover:bg-blue-300 text-white dark:text-zinc-950 text-[13px] font-semibold px-4 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Nouvelle réception</span>
            </button>
          )}

          <SyncStatusButton />

          <PressingAlertsButton
            title="Alertes en direct"
            buttonClassName="relative flex h-10 w-10 md:h-9 md:w-9 items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 md:border md:border-zinc-200 md:dark:border-zinc-700 md:bg-white md:dark:bg-zinc-900 transition-colors"
          />

          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            aria-label={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
            title={theme === 'dark' ? 'Thème clair (Alt+T)' : 'Thème sombre (Alt+T)'}
            className="flex h-10 w-10 md:h-9 md:w-9 items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 md:border md:border-zinc-200 md:dark:border-zinc-700 md:bg-white md:dark:bg-zinc-900 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
          </button>

          <button
            type="button"
            onClick={() => window.location.reload()}
            aria-label="Actualiser l’application"
            title="Actualiser"
            className="hidden sm:flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <RefreshCw className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShortcutHelpOpen(true)}
            title="Raccourcis clavier (?)"
            aria-label="Raccourcis clavier"
            className="hidden md:flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <Keyboard className="w-4 h-4" />
          </button>

          <div className="hidden md:flex items-center gap-2 pl-2 border-l border-zinc-200 dark:border-zinc-700">
            <SignOutButton />
            <div
              className="h-8 w-8 rounded-full bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 flex items-center justify-center font-bold text-[11px] shrink-0"
              title={`${getUserDisplayName(workspace)} — ${getUserRoleLabel(workspace)}`}
            >
              {getUserInitials(workspace)}
            </div>
            <div className="hidden 2xl:block text-left leading-tight">
              <p className="text-[12.5px] font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                {getUserDisplayName(workspace)}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                {getUserRoleLabel(workspace)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Superposition de recherche mobile-first */}
      {mobileSearchOpen && (
        <div className="md:hidden fixed inset-0 z-50 bg-zinc-50 dark:bg-zinc-950 flex flex-col animate-in fade-in duration-150">
          <div className="flex items-center gap-2 px-3 py-2.5 bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 pt-safe">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                ref={mobileSearchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ticket, client, téléphone…"
                className="w-full h-11 rounded-xl bg-zinc-100 dark:bg-zinc-800 pl-10 pr-9 text-[15px] text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Effacer"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={closeSearch}
              className="h-11 px-3 text-[14px] font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap"
            >
              Fermer
            </button>
          </div>
          <div className="flex-1 overflow-y-auto bg-white dark:bg-zinc-900">
            {searchQuery.trim() ? (
              renderSearchResults()
            ) : (
              <p className="p-6 text-center text-[13.5px] text-zinc-500 dark:text-zinc-400">
                Tapez un numéro de ticket, un nom ou un numéro de téléphone.
              </p>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
