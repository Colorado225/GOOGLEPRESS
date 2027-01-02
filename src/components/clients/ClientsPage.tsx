import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { useWorkspaceScope } from '../../context/WorkspaceScopeContext';
import { getWorkspaceStaffRoles } from '../../lib/roleAccess';
import { formatFCFA } from '../../data/demoData';
import { downloadCsv } from '../../lib/csv';
import { formatLongDateTime, parseStoredDateTime } from '../../lib/dates';
import { normalizeText } from '../../lib/utils';
import {
  Search,
  Plus,
  Phone,
  MapPin,
  ArrowLeft,
  ShoppingBag,
  Download,
  MessageCircle,
  RefreshCw,
  Loader2,
  Building2,
  Clock3,
  Link2,
} from 'lucide-react';
import { Tabs } from '../common/Tabs';
import { SegmentedControl } from '../common/SegmentedControl';
import { Badge, TablePaginationFooter, type BadgeVariant } from '../common/DataTable';
import { usePagination } from '../../lib/pagination';
import { Customer } from '../../types';
import {
  canManageCustomerLinkRequests,
  countPendingCustomerLinkRequests,
  formatRelativeRequestAge,
  LINK_REQUEST_STATUS_LABELS,
  listCustomerLinkRequests,
  REJECTION_REASON_LABELS,
  subscribeToCustomerLinkRequests,
  type CustomerLinkRequestItem,
  type CustomerLinkRequestStatus,
} from '../../lib/customerLinkVerification';
import { CustomerLinkVerificationModal } from './CustomerLinkVerificationModal';
import { PressingInvitationCard } from './PressingInvitationCard';
import { CustomerLinkInvitationModal } from './CustomerLinkInvitationModal';

const REQUEST_STATUS_BADGE_VARIANTS: Record<CustomerLinkRequestStatus, BadgeVariant> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'destructive',
  cancelled: 'secondary',
};

const formatRequestDate = (value: string): string => {
  const date = parseStoredDateTime(value);
  return date ? formatLongDateTime(date) : 'Non renseigné';
};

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
  const workspaceScope = useWorkspaceScope();
  const [searchTerm, setSearchTerm] = useState('');
  const [tab, setTab] = useState<'all' | 'loyalty' | 'ready' | 'due' | 'requests'>('all');
  const [requestStatusFilter, setRequestStatusFilter] = useState<CustomerLinkRequestStatus | 'all'>('pending');
  const [linkRequests, setLinkRequests] = useState<CustomerLinkRequestItem[]>([]);
  const [pendingRequestCount, setPendingRequestCount] = useState(0);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestsError, setRequestsError] = useState<string | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<CustomerLinkRequestItem | null>(null);
  const [verificationModalOpen, setVerificationModalOpen] = useState(false);
  const [invitationCustomer, setInvitationCustomer] = useState<Customer | null>(null);

  const isLiveScope = workspaceScope.mode === 'live';
  // Rôles cumulés du compte : un gérant aussi caissier garde la gestion des
  // demandes de liaison, sans dépendre du seul rattachement principal.
  const staffRoles = getWorkspaceStaffRoles(workspaceScope);
  const requestManagerRole = staffRoles.includes('organization_owner')
    ? 'organization_owner'
    : staffRoles.includes('shop_manager')
      ? 'shop_manager'
      : null;
  const canManageRequests = isLiveScope && canManageCustomerLinkRequests(requestManagerRole);
  const scopedShopId = requestManagerRole === 'shop_manager' ? workspaceScope.shopId : null;

  const refreshLinkRequests = useCallback(async () => {
    if (!canManageRequests) {
      setLinkRequests([]);
      setPendingRequestCount(0);
      setRequestsError(null);
      return;
    }
    setRequestsLoading(true);
    setRequestsError(null);
    try {
      const [rows, pendingCount] = await Promise.all([
        listCustomerLinkRequests({
          status: requestStatusFilter,
          organizationId: workspaceScope.organizationId,
          shopId: scopedShopId,
        }),
        countPendingCustomerLinkRequests({
          organizationId: workspaceScope.organizationId,
          shopId: scopedShopId,
        }),
      ]);
      setLinkRequests(rows);
      setPendingRequestCount(pendingCount);
    } catch (err: unknown) {
      setRequestsError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger les demandes de liaison.'
      );
    } finally {
      setRequestsLoading(false);
    }
  }, [canManageRequests, requestStatusFilter, scopedShopId, workspaceScope.organizationId]);

  useEffect(() => {
    void refreshLinkRequests();
  }, [refreshLinkRequests]);

  useEffect(() => {
    if (!canManageRequests) return;
    const filter =
      requestManagerRole === 'shop_manager' && workspaceScope.shopId
        ? `shop_id=eq.${workspaceScope.shopId}`
        : workspaceScope.organizationId
          ? `organization_id=eq.${workspaceScope.organizationId}`
          : undefined;
    return subscribeToCustomerLinkRequests({
      filter,
      onChange: () => {
        void refreshLinkRequests();
      },
    });
  }, [
    canManageRequests,
    refreshLinkRequests,
    workspaceScope.organizationId,
    workspaceScope.shopId,
    requestManagerRole,
  ]);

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
    if (t === 'requests') return pendingRequestCount;
    return searchedCustomers.filter((c) => inTab(c, t)).length;
  };
  const filteredCustomers = searchedCustomers.filter((c) => tab !== 'requests' && inTab(c, tab));
  // Grille 3 colonnes (2 en tablette) : 12 cartes par page = rangées complètes.
  const { page, pageCount, setPage, pageItems: pagedCustomers, rangeStart, rangeEnd } = usePagination(
    filteredCustomers,
    12,
    [searchTerm, tab]
  );
  const {
    page: reqPage,
    pageCount: reqPageCount,
    setPage: setReqPage,
    pageItems: pagedRequests,
    rangeStart: reqRangeStart,
    rangeEnd: reqRangeEnd,
  } = usePagination(linkRequests, 10, [requestStatusFilter, tab]);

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
    <div className="flex-1 w-full max-w-[1440px] mx-auto px-3.5 sm:px-6 py-4 sm:py-6 pb-24 md:pb-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4">
        <div className="flex items-start gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setActiveScreen('dashboard')}
            className="flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0 mt-0.5 transition-colors"
            aria-label="Retour au tableau de bord"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-[22px] sm:text-[26px] font-bold tracking-tight leading-tight text-zinc-950 dark:text-zinc-50 truncate">
              Clients
            </h1>
            <p className="text-[12.5px] sm:text-[13px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate tabular-nums">
              {customers.length} fiche{customers.length > 1 ? 's' : ''}
              {readyCustomersCount > 0 ? ` · ${readyCustomersCount} à relancer` : ''}
              {totalDue > 0 ? ` · ${formatFCFA(totalDue)} dus` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredCustomers.length === 0}
            className="min-h-[42px] sm:min-h-[40px] flex-1 sm:flex-none border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-zinc-800 dark:text-zinc-100 rounded-xl px-3.5 text-[13px] font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setNewCustomerModalOpen(true)}
            className="hidden md:inline-flex min-h-[40px] bg-blue-600 hover:bg-blue-700 text-white rounded-xl px-4 text-[13px] font-semibold transition-colors items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Nouveau client</span>
          </button>
        </div>
      </div>

      {/* Bande de chiffres compacte : une ligne, sans cartes. */}
      <dl
        aria-label="Chiffres clés"
        className="mb-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums"
      >
        <div className="flex items-baseline gap-1">
          <dt className="inline">Clients</dt>
          <dd className="font-bold text-zinc-900 dark:text-zinc-100">{customers.length}</dd>
        </div>
        <div className="flex items-baseline gap-1">
          <dt className="inline">VIP</dt>
          <dd className="font-bold text-emerald-700 dark:text-emerald-300">{loyalCount}</dd>
        </div>
        <div className="flex items-baseline gap-1">
          <dt className="inline">À relancer</dt>
          <dd className="font-bold text-zinc-900 dark:text-zinc-100">{readyCustomersCount}</dd>
        </div>
        <div className="flex items-baseline gap-1">
          <dt className="inline">Soldes dus</dt>
          <dd className={`font-bold ${totalDue > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-zinc-900 dark:text-zinc-100'}`}>
            {formatFCFA(totalDue)}
          </dd>
        </div>
      </dl>

      {/* Onglets par segment de clientèle */}
      <Tabs
        ariaLabel="Segments du fichier clients"
        className="mb-3"
        activeId={tab}
        onChange={setTab}
        tabs={[
          { id: 'all', label: 'Tous', badge: searchedCustomers.length },
          { id: 'loyalty', label: 'VIP', badge: countFor('loyalty') },
          { id: 'ready', label: 'Prêts', badge: countFor('ready') },
          { id: 'due', label: 'Dus', badge: countFor('due') },
          { id: 'requests', label: 'Liaisons', badge: countFor('requests') },
        ]}
      />

      {tab === 'requests' ? (
        <>
          {canManageRequests && (
            <PressingInvitationCard
              organizationId={workspaceScope.organizationId}
              scopedShopId={scopedShopId}
              onNotify={showToast}
            />
          )}
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-700/90 rounded-xl overflow-hidden shadow-2xs">
          {!isLiveScope ? (
            <div className="p-6 text-center space-y-1.5">
              <p className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                Mode démonstration locale actif
              </p>
              <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400">
                Les demandes de liaison client sont traitées uniquement sur un espace connecté à Supabase. Aucune demande fictive n’est affichée.
              </p>
            </div>
          ) : !canManageRequests ? (
            <div className="p-6 text-center space-y-1.5">
              <p className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                Accès réservé à la direction
              </p>
              <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400">
                Seuls le propriétaire du pressing et le gérant de l’agence concernée peuvent consulter et traiter les demandes de liaison de comptes clients.
              </p>
            </div>
          ) : (
            <>
              <div className="p-3 border-b border-zinc-200 dark:border-zinc-700 flex flex-wrap items-center justify-between gap-2.5">
                <SegmentedControl<CustomerLinkRequestStatus | 'all'>
                  ariaLabel="Filtrer les demandes par statut"
                  value={requestStatusFilter}
                  onChange={setRequestStatusFilter}
                  options={[
                    { id: 'pending', label: 'En attente' },
                    { id: 'approved', label: 'Approuvées' },
                    { id: 'rejected', label: 'Refusées' },
                    { id: 'cancelled', label: 'Annulées' },
                    { id: 'all', label: 'Historique' },
                  ]}
                />
                <button
                  type="button"
                  onClick={() => void refreshLinkRequests()}
                  disabled={requestsLoading}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-[12px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  {requestsLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  Actualiser
                </button>
              </div>

              {requestsError ? (
                <div className="m-4 rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 p-4 text-[13px] text-rose-800 dark:text-rose-200">
                  {requestsError}
                </div>
              ) : requestsLoading && linkRequests.length === 0 ? (
                <p className="p-6 flex items-center justify-center gap-2 text-[13px] text-zinc-500 dark:text-zinc-400">
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Chargement des demandes…
                </p>
              ) : linkRequests.length === 0 ? (
                <p className="p-6 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
                  {requestStatusFilter === 'pending'
                    ? 'Aucune demande de liaison en attente. Les clients qui envoient une demande explicite depuis leur espace client apparaîtront ici.'
                    : 'Aucune demande trouvée pour ce filtre.'}
                </p>
              ) : (
                <>
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {pagedRequests.map((req) => (
                      <div
                        key={req.id}
                        className="p-4 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-sm font-bold shrink-0">
                              {(req.submittedName || req.submittedEmail).charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-bold text-zinc-900 dark:text-zinc-100 text-[14px] truncate">
                                  {req.submittedName}
                                </p>
                                <Badge variant={REQUEST_STATUS_BADGE_VARIANTS[req.status]} size="sm">
                                  {LINK_REQUEST_STATUS_LABELS[req.status]}
                                </Badge>
                              </div>
                              <p className="text-[12px] text-zinc-600 dark:text-zinc-400 truncate">
                                {req.submittedEmail} ·{' '}
                                <span className="font-mono tabular-nums font-semibold">
                                  {req.submittedPhoneDisplay}
                                </span>
                              </p>
                              <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                                <span className="inline-flex items-center gap-1">
                                  <Building2 className="w-3 h-3" aria-hidden="true" />
                                  {req.shopName}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Clock3 className="w-3 h-3" aria-hidden="true" />
                                  {formatRequestDate(req.createdAt)} · {formatRelativeRequestAge(req.createdAt)}
                                </span>
                              </p>
                              {req.status === 'rejected' && req.rejectionReasonCode && (
                                <p className="text-[11.5px] font-medium text-rose-700 dark:text-rose-300">
                                  Motif : {REJECTION_REASON_LABELS[req.rejectionReasonCode]}
                                </p>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRequest(req);
                              setVerificationModalOpen(true);
                            }}
                            className={
                              req.status === 'pending'
                                ? 'shrink-0 min-h-[38px] rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 text-[12.5px] font-semibold text-white transition-colors'
                                : 'shrink-0 min-h-[38px] rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 px-3.5 text-[12.5px] font-semibold text-zinc-700 dark:text-zinc-200 transition-colors'
                            }
                          >
                            {req.status === 'pending' ? 'Examiner' : 'Voir le détail'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <TablePaginationFooter
                    page={reqPage}
                    pageCount={reqPageCount}
                    onPageChange={setReqPage}
                    rangeStart={reqRangeStart}
                    rangeEnd={reqRangeEnd}
                    total={linkRequests.length}
                    label="demande(s)"
                    className="border-t border-zinc-200 dark:border-zinc-700"
                  />
                </>
              )}
            </>
          )}
          </div>
        </>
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
                    {canManageRequests && (
                      <button
                        type="button"
                        onClick={() => setInvitationCustomer(cust)}
                        title="Générer un lien de rattachement unique pour ce client"
                        aria-label={`Lien de rattachement unique pour ${cust.name}`}
                        className="min-h-[38px] px-3 border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 font-semibold text-[12px] rounded-lg transition-colors inline-flex items-center justify-center gap-1 shrink-0"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Lien unique</span>
                      </button>
                    )}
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

      {invitationCustomer && (
        <CustomerLinkInvitationModal
          customer={invitationCustomer}
          organizationId={workspaceScope.organizationId}
          shopId={scopedShopId ?? workspaceScope.shopId}
          onClose={() => setInvitationCustomer(null)}
          onNotify={showToast}
        />
      )}

      {verificationModalOpen && (
        <CustomerLinkVerificationModal
          open={verificationModalOpen}
          onClose={() => {
            setVerificationModalOpen(false);
            setSelectedRequest(null);
          }}
          request={selectedRequest}
          onCompleted={(toastMessage) => {
            showToast(toastMessage);
            void refreshLinkRequests();
          }}
        />
      )}
      {/* Barre compacte mobile */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] shadow-lg backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95 md:hidden">
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <p className="truncate text-[12.5px] font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {customers.length} client{customers.length > 1 ? 's' : ''}
              {readyCustomersCount > 0 ? ` · ${readyCustomersCount} prêt${readyCustomersCount > 1 ? 's' : ''}` : ''}
            </p>
            <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {totalDue > 0 ? `Dus ${formatFCFA(totalDue)}` : 'Aucun solde dû'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNewCustomerModalOpen(true)}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-[13px] font-bold text-white hover:bg-blue-700 dark:bg-blue-400 dark:text-zinc-950"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nouveau
          </button>
        </div>
      </div>
    </div>
  );
};