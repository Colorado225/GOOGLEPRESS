import React, { useMemo, useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import { downloadCsv } from '../../lib/csv';
import { normalizeText } from '../../lib/utils';
import {
  Search,
  Plus,
  Phone,
  MapPin,
  ArrowLeft,
  ShoppingBag,
  Users,
  Star,
  Wallet,
  Download,
  MessageCircle,
  PackageCheck,
  UserCheck,
} from 'lucide-react';
import { Tabs } from '../common/Tabs';
import { TablePaginationFooter } from '../common/DataTable';
import { KpiCard } from '../common/ModuleCommon';
import { usePagination } from '../../lib/pagination';
import { Customer } from '../../types';
import { listPendingCustomerLinks, type PendingCustomerLink } from '../../lib/customerLinkVerification';
import { CustomerLinkVerificationModal } from './CustomerLinkVerificationModal';

const buildWhatsAppLink = (phone: string, message: string): string | null => {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8) return null;
  // Numéros ivoiriens locaux (ex. 07 XX XX XX XX) -> préfixe international 225.
  const intl = digits.length === 10 ? `225${digits}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(message)}`;
};

export const ClientsPage: React.FC = () => {
  const {
    customers,
    orders,
    shopSettings,
    setSelectedCustomer,
    setActiveScreen,
    setNewCustomerModalOpen,
    showToast,
  } = useApp();
  const [searchTerm, setSearchTerm] = useState('');
  const [tab, setTab] = useState<'all' | 'loyalty' | 'ready' | 'due' | 'pending'>('all');
  const [pendingLinks, setPendingLinks] = useState<PendingCustomerLink[]>([]);
  const [selectedPendingLink, setSelectedPendingLink] = useState<PendingCustomerLink | null>(null);
  const [verificationModalOpen, setVerificationModalOpen] = useState(false);

  useEffect(() => {
    listPendingCustomerLinks().then(setPendingLinks).catch(console.error);
  }, []);

  const refreshPendingLinks = () => {
    listPendingCustomerLinks().then(setPendingLinks).catch(console.error);
  };

  // Index des commandes prêtes non retirées par client (relance proactive).
  const readyCountByCustomer = useMemo(() => {
    const map = new Map<string, number>();
    for (const order of orders) {
      if (order.status === 'ready') {
        map.set(order.customerId, (map.get(order.customerId) ?? 0) + 1);
      }
    }
    return map;
  }, [orders]);

  const totalDue = useMemo(
    () => customers.reduce((sum, c) => sum + (c.balance > 0 ? c.balance : 0), 0),
    [customers]
  );
  const loyalCount = useMemo(
    () => customers.filter((c) => Boolean(c.isVip) || c.loyaltyDiscountPercent > 0).length,
    [customers]
  );
  const readyCustomersCount = useMemo(
    () => customers.filter((c) => (readyCountByCustomer.get(c.id) ?? 0) > 0).length,
    [customers, readyCountByCustomer]
  );

  const searchedCustomers = useMemo(() => {
    const needle = normalizeText(searchTerm);
    const needleDigits = searchTerm.replace(/\D/g, '');
    if (!needle && !needleDigits) return customers;
    return customers.filter((c) => {
      const textMatch =
        needle.length > 0 &&
        (normalizeText(c.name).includes(needle) || normalizeText(c.address).includes(needle));
      const phoneMatch =
        needleDigits.length > 0 && c.phone.replace(/\D/g, '').includes(needleDigits);
      return textMatch || phoneMatch;
    });
  }, [customers, searchTerm]);

  // Segments métier : tout le fichier · VIP/fidélité · commandes prêtes · soldes à recouvrer · demandes en attente
  const inTab = (cust: Customer, t: typeof tab): boolean => {
    switch (t) {
      case 'loyalty':
        return Boolean(cust.isVip) || cust.loyaltyDiscountPercent > 0;
      case 'ready':
        return (readyCountByCustomer.get(cust.id) ?? 0) > 0;
      case 'due':
        return cust.balance > 0;
      default:
        return true;
    }
  };
  const countFor = (t: typeof tab) => {
    if (t === 'pending') return pendingLinks.length;
    return searchedCustomers.filter((c) => inTab(c, t)).length;
  };
  const filteredCustomers = searchedCustomers.filter((c) => tab !== 'pending' && inTab(c, tab));
  // Grille 3 colonnes (2 en tablette) : 12 cartes par page = rangées complètes.
  const { page, pageCount, setPage, pageItems: pagedCustomers, rangeStart, rangeEnd } = usePagination(
    filteredCustomers,
    12,
    [searchTerm, tab]
  );

  const handleStartOrder = (cust: Customer) => {
    setSelectedCustomer(cust);
    setActiveScreen('pos');
  };

  const handleExportCsv = () => {
    downloadCsv(
      `pressingpro-clients-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Nom', 'Téléphone', 'Adresse', 'Dépôts', 'Remise fidélité (%)', 'VIP', 'Solde dû (FCFA)', 'Commandes prêtes'],
      filteredCustomers.map((c) => [
        c.name,
        c.phone,
        c.address,
        c.depositsCount,
        c.loyaltyDiscountPercent,
        c.isVip ? 'Oui' : 'Non',
        c.balance,
        readyCountByCustomer.get(c.id) ?? 0,
      ])
    );
    showToast(`✓ Fichier clients exporté (${filteredCustomers.length} fiche(s)).`);
  };

  const buildFollowUpUrl = (cust: Customer, readyCount: number): string | null => {
    const shopName = shopSettings.name || 'PressingPro';
    if (readyCount > 0) {
      const duePart = cust.balance > 0 ? ` Solde restant : ${formatFCFA(cust.balance)}.` : '';
      return buildWhatsAppLink(
        cust.phone,
        `Bonjour ${cust.name}, ${readyCount > 1 ? `vos ${readyCount} commandes sont prêtes` : 'votre commande est prête'} chez ${shopName}.${duePart} À très bientôt !`
      );
    }
    if (cust.balance > 0) {
      return buildWhatsAppLink(
        cust.phone,
        `Bonjour ${cust.name}, petit rappel concernant un solde de ${formatFCFA(cust.balance)} chez ${shopName}. Merci de votre confiance !`
      );
    }
    return buildWhatsAppLink(
      cust.phone,
      `Bonjour ${cust.name}, merci pour votre fidélité chez ${shopName} ! N’hésitez pas à nous contacter pour votre prochain dépôt.`
    );
  };

  return (
    <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 sm:py-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
        <div className="flex items-start gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setActiveScreen('dashboard')}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0 mt-0.5 transition-colors"
            aria-label="Retour au tableau de bord"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-[24px] sm:text-[28px] font-bold tracking-tight leading-tight text-zinc-950 dark:text-zinc-50 truncate">
              Clients &amp; fidélité
            </h1>
            <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              Suivi clientèle, relances WhatsApp et recouvrement des soldes
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredCustomers.length === 0}
            className="min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-zinc-800 dark:text-zinc-100 rounded-xl px-3.5 text-[13px] font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setNewCustomerModalOpen(true)}
            className="min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none bg-blue-600 hover:bg-blue-700 text-white rounded-xl px-4 text-[13px] font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Nouveau client</span>
          </button>
        </div>
      </div>

      {/* KPI synthèse croissance & contrôle */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <KpiCard label="Clients enregistrés" value={String(customers.length)} hint="base active locale" />
        <KpiCard label="VIP & fidélité" value={String(loyalCount)} hint="remise ou statut VIP" tone="success" />
        <KpiCard label="Prêts à relancer" value={String(readyCustomersCount)} hint="commande(s) prête(s)" />
        <KpiCard
          label="Soldes à recouvrer"
          value={formatFCFA(totalDue)}
          hint="cumul des comptes clients"
          tone={totalDue > 0 ? 'warning' : 'default'}
        />
      </div>

      {/* Onglets par segment de clientèle */}
      <Tabs
        ariaLabel="Segments du fichier clients"
        className="mb-3"
        activeId={tab}
        onChange={setTab}
        tabs={[
          { id: 'all', label: 'Tous les clients', icon: <Users className="w-4 h-4" aria-hidden="true" />, badge: searchedCustomers.length },
          { id: 'loyalty', label: 'VIP & fidélité', icon: <Star className="w-4 h-4" aria-hidden="true" />, badge: countFor('loyalty') },
          { id: 'ready', label: 'Prêts à retirer', icon: <PackageCheck className="w-4 h-4" aria-hidden="true" />, badge: countFor('ready') },
          { id: 'due', label: 'Soldes dus', icon: <Wallet className="w-4 h-4" aria-hidden="true" />, badge: countFor('due') },
          { id: 'pending', label: 'En attente validation', icon: <UserCheck className="w-4 h-4" aria-hidden="true" />, badge: countFor('pending') },
        ]}
      />

      {tab === 'pending' ? (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-700/90 rounded-xl overflow-hidden shadow-2xs">
          <div className="p-3 border-b border-zinc-200 dark:border-zinc-700">
            <p className="text-[12px] text-zinc-500 dark:text-zinc-400 font-medium">
              {pendingLinks.length} demande{pendingLinks.length > 1 ? 's' : ''} de validation en attente
            </p>
          </div>
          {pendingLinks.length === 0 ? (
            <p className="p-6 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
              Aucune demande de validation en attente. Les clients qui s'inscrivent depuis le portail client apparaîtront ici.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {pendingLinks.map((link) => (
                <div key={link.profileId} className="p-4 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300 text-sm font-medium shrink-0">
                        {(link.displayName || link.email).charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-zinc-900 dark:text-zinc-100 text-sm truncate">
                          {link.displayName || 'Sans nom'}
                        </p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          {link.email} · {link.phoneDisplay}
                        </p>
                        {link.linkedCustomers.length > 0 && (
                          <p className="text-xs text-green-600 dark:text-green-400 mt-0.5">
                            {link.linkedCustomers.length} correspondance{link.linkedCustomers.length > 1 ? 's' : ''} trouvée{link.linkedCustomers.length > 1 ? 's' : ''}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setSelectedPendingLink(link);
                        setVerificationModalOpen(true);
                      }}
                      className="shrink-0 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-2 text-xs font-medium text-white transition-colors"
                    >
                      Valider
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-700/90 rounded-xl overflow-hidden shadow-2xs">
          <div className="p-3 border-b border-zinc-200 dark:border-zinc-700 flex flex-wrap items-center justify-between gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Rechercher nom, téléphone ou quartier..."
                className="border border-zinc-200 dark:border-zinc-700 rounded-lg pl-8 pr-3 py-1.5 text-[12.5px] w-72 focus:outline-none focus:ring-1 focus:ring-zinc-900 dark:focus:ring-zinc-100"
              />
            </div>

            <span className="text-[12px] text-zinc-500 dark:text-zinc-400 font-medium">
              {filteredCustomers.length} client{filteredCustomers.length > 1 ? 's' : ''} affiché{filteredCustomers.length > 1 ? 's' : ''}
            </span>
          </div>

          {filteredCustomers.length === 0 && (
            <p className="p-6 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
              Aucun client dans ce segment pour cette recherche.
            </p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 p-4">
            {pagedCustomers.map((cust) => {
              const readyCount = readyCountByCustomer.get(cust.id) ?? 0;
              const waUrl = buildFollowUpUrl(cust, readyCount);
              return (
                <div
                  key={cust.id}
                  className="border border-zinc-200 dark:border-zinc-700 hover:border-zinc-300 dark:hover:border-zinc-600 rounded-xl p-4 bg-zinc-50/40 dark:bg-zinc-800/40 hover:bg-white dark:hover:bg-zinc-900 transition-all shadow-2xs flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-[14.5px] text-zinc-900 dark:text-zinc-100 leading-tight truncate">
                          {cust.name}
                        </h3>
                        <p className="text-zinc-500 dark:text-zinc-400 text-[12px] flex items-center gap-1 mt-0.5 font-mono tabular-nums">
                          <Phone className="w-3 h-3 text-zinc-400 dark:text-zinc-500 shrink-0" /> {cust.phone}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {cust.loyaltyDiscountPercent > 0 && (
                          <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                            -{cust.loyaltyDiscountPercent}% fidélité
                          </span>
                        )}
                        {readyCount > 0 && (
                          <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            {readyCount} prête{readyCount > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-zinc-600 dark:text-zinc-400 text-[12px] flex items-center gap-1 mb-3">
                      <MapPin className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500 shrink-0" />
                      <span className="truncate">{cust.address || 'Adresse non renseignée'}</span>
                    </p>

                    <div className="flex items-center justify-between text-[11.5px] py-2 border-t border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400">
                      <span>
                        Dépôts : <b className="text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">{cust.depositsCount}</b>
                      </span>
                      <span>
                        Solde :{' '}
                        <b className={`font-mono tabular-nums ${cust.balance > 0 ? 'text-amber-700 dark:text-amber-300 font-bold' : 'text-zinc-900 dark:text-zinc-100'}`}>
                          {formatFCFA(cust.balance)}
                        </b>
                      </span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleStartOrder(cust)}
                      className="flex-1 min-h-[38px] bg-blue-600 hover:bg-blue-700 text-white font-semibold text-[12px] rounded-lg transition-colors flex items-center justify-center gap-1.5"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      <span>Nouveau dépôt</span>
                    </button>
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={
                          readyCount > 0
                            ? 'Prévenir sur WhatsApp que la commande est prête'
                            : cust.balance > 0
                              ? 'Envoyer un rappel de solde sur WhatsApp'
                              : 'Contacter sur WhatsApp'
                        }
                        aria-label={`Contacter ${cust.name} sur WhatsApp`}
                        className="min-h-[38px] px-3 border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-semibold text-[12px] rounded-lg transition-colors inline-flex items-center justify-center gap-1 shrink-0"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">
                          {readyCount > 0 || cust.balance > 0 ? 'Relancer' : 'WhatsApp'}
                        </span>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {filteredCustomers.length > 0 && (
            <TablePaginationFooter
              page={page}
              pageCount={pageCount}
              onPageChange={setPage}
              rangeStart={rangeStart}
              rangeEnd={rangeEnd}
              total={filteredCustomers.length}
              label="client(s)"
              className="border-t border-zinc-200 dark:border-zinc-700"
            />
          )}
        </div>
      )}

      {verificationModalOpen && (
        <CustomerLinkVerificationModal
          open={verificationModalOpen}
          onClose={() => {
            setVerificationModalOpen(false);
            setSelectedPendingLink(null);
          }}
          pendingLink={selectedPendingLink}
          onVerified={() => {
            showToast('✓ Client lié avec succès !');
            refreshPendingLinks();
          }}
        />
      )}
    </div>
  );
};