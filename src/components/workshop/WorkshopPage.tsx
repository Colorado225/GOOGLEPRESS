import React, { useEffect, useState } from 'react';
import { useApp, type WorkshopTab } from '../../context/AppContext';
import { KanbanColumn } from './KanbanColumn';
import { Tabs } from '../common/Tabs';
import { formatFCFA } from '../../data/demoData';
import { HandoverSection } from './HandoverSection';
import { DailyClosingCard } from './DailyClosingCard';
import { LogisticsPanel } from '../logistics/LogisticsPanel';
import { StoragePanel } from './StoragePanel';
import { RemoteOrderTrackingPanel } from './RemoteOrderTrackingPanel';
import { StorageAssignmentModal, type StorageAssignmentMode } from './StorageAssignmentModal';
import type { LaundryOrder, OrderStatus } from '../../types';
import { isHomeDeliveryOrder, isLogisticsTaskActionable } from '../../lib/logistics';
import {
  getOrderStorageCode,
  getOrderStorageSearchText,
  getOrdersOutForDeliveryIds,
  hasStructuredStorage,
} from '../../lib/storage';
import { normalizeText } from '../../lib/utils';
import { getReadyOrdersToMarkNotified } from '../../lib/alerts';
import { Search, Smartphone, ArrowLeft, WashingMachine, PackageCheck, Wallet, Truck, Archive, RadioTower } from 'lucide-react';

export const WorkshopPage: React.FC = () => {
  const {
    orders,
    moveOrderStatus,
    activeHandoverOrder,
    setActiveHandoverOrder,
    markReadyOrdersAsNotifiedLocally,
    setActiveScreen,
    showToast,
    logisticsTasks,
    focusedLogisticsTaskId,
    focusLogisticsTask,
    focusedStorageOrderId,
    workshopTabRequest,
    clearWorkshopTabRequest,
    activeWorkshopTab: tab,
    setActiveWorkshopTab: setTab,
  } = useApp();

  const [searchTerm, setSearchTerm] = useState('');
  // L'onglet courant vit dans le contexte : la barre latérale le surligne et
  // les raccourcis de navigation peuvent le changer depuis n'importe où.
  const [storageRequest, setStorageRequest] = useState<{
    order: LaundryOrder;
    mode: StorageAssignmentMode;
  } | null>(null);

  // Une demande d’ouverture ciblée (carte Kanban « Prêts ») bascule l’atelier
  // sur les Tournées ; le panneau se charge ensuite du défilement.
  useEffect(() => {
    if (focusedLogisticsTaskId) setTab('logistics');
  }, [focusedLogisticsTaskId]);

  useEffect(() => {
    if (focusedStorageOrderId) setTab('storage');
  }, [focusedStorageOrderId]);

  useEffect(() => {
    if (!workshopTabRequest) return;
    setTab(workshopTabRequest);
    clearWorkshopTabRequest();
  }, [workshopTabRequest, clearWorkshopTabRequest]);

  const needle = normalizeText(searchTerm);
  const filteredOrders = orders.filter((o) => {
    if (!needle) return true;
    const haystack = normalizeText(
      [
        o.ticketNumber,
        o.customerName,
        o.customerPhone,
        getOrderStorageSearchText(o),
        ...o.lines.map((line) => `${line.name} ${line.color ?? ''}`),
      ].join(' ')
    );
    return haystack.includes(needle);
  });

  const receivedOrders = filteredOrders.filter((o) => o.status === 'received');
  const washingOrders = filteredOrders.filter((o) => o.status === 'washing');
  const ironingOrders = filteredOrders.filter((o) => o.status === 'ironing');
  const readyOrders = filteredOrders.filter((o) => o.status === 'ready');
  const readyToNotifyCount = getReadyOrdersToMarkNotified(orders).length;
  const counterReadyOrders = readyOrders.filter((o) => !isHomeDeliveryOrder(o));
  const outForDeliveryIds = getOrdersOutForDeliveryIds(logisticsTasks);
  const readyToStoreCount = orders.filter(
    (o) =>
      o.status === 'ready' &&
      !outForDeliveryIds.has(o.id) &&
      !hasStructuredStorage(o)
  ).length;
  const readyInShopCount = orders.filter(
    (o) => o.status === 'ready' && !outForDeliveryIds.has(o.id)
  ).length;
  const actionableLogisticsCount = logisticsTasks.filter(isLogisticsTaskActionable).length;

  const handleMoveOrder = (orderId: string, targetStatus: OrderStatus) => {
    if (targetStatus === 'ready') {
      const order = orders.find((item) => item.id === orderId);
      if (order) {
        setStorageRequest({ order, mode: 'mark_ready' });
        return;
      }
    }
    moveOrderStatus(orderId, targetStatus);
  };

  const handleAssignStorage = (order: LaundryOrder) => {
    setStorageRequest({ order, mode: 'assign' });
  };

  return (
    <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 sm:py-6">
      {/* Top bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 mb-5">
        <div className="flex items-start gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setActiveScreen('dashboard')}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0 mt-0.5 transition-colors"
            title="Retour au tableau de bord"
            aria-label="Retour au tableau de bord"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-[24px] sm:text-[28px] font-bold tracking-tight leading-tight text-zinc-950 dark:text-zinc-50 truncate">
              Production &amp; remises
            </h1>
            <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              Suivi atelier, rangement, tournées et remises au comptoir
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 text-[13px] font-semibold">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 dark:text-zinc-500 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Ticket, client ou casier…"
              className="pos-field pl-9 pr-3 w-full sm:w-52"
            />
          </div>

          <button
            type="button"
            onClick={markReadyOrdersAsNotifiedLocally}
            disabled={readyToNotifyCount === 0}
            title="Marque les commandes prêtes comme notifiées dans l’application. Aucun SMS externe n’est envoyé."
            className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Notifier {readyToNotifyCount} prête(s)</span>
          </button>
        </div>
      </div>

      {/* Onglets par moment du workflow : produire · remettre · encaisser/clôturer */}
      <Tabs
        ariaLabel="Sections de l'atelier"
        className="mb-4"
        activeId={tab}
        onChange={setTab}
        tabs={[
          {
            id: 'production',
            label: 'Production',
            icon: <WashingMachine className="w-4 h-4" aria-hidden="true" />,
            badge: receivedOrders.length + washingOrders.length + ironingOrders.length,
          },
          {
            id: 'storage',
            label: 'Rangement',
            icon: <Archive className="w-4 h-4" aria-hidden="true" />,
            badge: readyToStoreCount > 0 ? `${readyToStoreCount} à ranger` : readyInShopCount > 0 ? `${readyInShopCount} prête(s)` : undefined,
          },
          {
            id: 'logistics',
            label: 'Tournées',
            icon: <Truck className="w-4 h-4" aria-hidden="true" />,
            badge: actionableLogisticsCount > 0 ? actionableLogisticsCount : undefined,
          },
          {
            id: 'handover',
            label: 'Remises comptoir',
            icon: <PackageCheck className="w-4 h-4" aria-hidden="true" />,
            badge: counterReadyOrders.length > 0 ? `${counterReadyOrders.length} prête(s)` : undefined,
          },
          {
            id: 'cash',
            label: 'Caisse & clôture',
            icon: <Wallet className="w-4 h-4" aria-hidden="true" />,
          },
          {
            id: 'remote',
            label: 'Suivi distant',
            icon: <RadioTower className="w-4 h-4" aria-hidden="true" />,
            badge: 'Supabase',
          },
        ]}
      />

      {tab === 'production' && (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        {/* Column 1 */}
        <KanbanColumn
          title="Réceptionnés"
          count={receivedOrders.length}
          headerClass="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200"
          badgeClass="text-zinc-500 dark:text-zinc-400"
          orders={receivedOrders}
          status="received"
          nextStatus="washing"
          onMoveOrder={handleMoveOrder}
        />

        {/* Column 2 */}
        <KanbanColumn
          title="Lavage"
          count={washingOrders.length}
          headerClass="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-blue-700 dark:text-blue-300"
          badgeClass="text-blue-700 dark:text-blue-300"
          orders={washingOrders}
          status="washing"
          prevStatus="received"
          nextStatus="ironing"
          onMoveOrder={handleMoveOrder}
        />

        {/* Column 3 */}
        <KanbanColumn
          title="Repassage / Finition"
          count={ironingOrders.length}
          headerClass="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-amber-700 dark:text-amber-300"
          badgeClass="text-amber-700 dark:text-amber-300"
          orders={ironingOrders}
          status="ironing"
          prevStatus="washing"
          nextStatus="ready"
          onMoveOrder={handleMoveOrder}
        />

        {/* Column 4 */}
        <KanbanColumn
          title="Prêts"
          count={readyOrders.length}
          headerClass="bg-blue-600 text-white border border-blue-600"
          badgeClass="text-white/90"
          orders={readyOrders}
          status="ready"
          prevStatus="ironing"
          onMoveOrder={handleMoveOrder}
          onAssignStorage={handleAssignStorage}
          onSelectForHandover={(order) => {
            if (isHomeDeliveryOrder(order)) {
              if (order.deliveryTaskId) focusLogisticsTask(order.deliveryTaskId);
              else setTab('logistics');
              showToast(`Commande ${order.ticketNumber} à livrer depuis l'onglet Tournées`);
              return;
            }
            setActiveHandoverOrder(order);
            setTab('handover');
            showToast(`Commande ${order.ticketNumber} ouverte dans l'onglet Remises comptoir`);
          }}
        />
      </div>

      )}

      {tab === 'storage' && <StoragePanel />}

      {tab === 'logistics' && <LogisticsPanel />}

      {tab === 'handover' && (
        <div className="space-y-3">
          {/* Sélection rapide parmi les commandes prêtes */}
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-700/90 rounded-xl p-3.5 shadow-2xs">
            <h2 className="font-bold text-[13.5px] text-zinc-900 dark:text-zinc-100">
              Commandes prêtes à remettre au comptoir
              <span className="text-zinc-500 dark:text-zinc-400 font-semibold"> · {counterReadyOrders.length} en attente de retrait</span>
            </h2>
            {counterReadyOrders.length === 0 ? (
              <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400 mt-1.5">
                {readyOrders.length > 0
                  ? 'Les commandes actuellement prêtes sont en livraison à domicile : gérez leur départ et leur encaissement depuis l’onglet Tournées.'
                  : "Aucune commande n'est prête pour le moment. Les commandes terminées apparaîtront ici depuis l'onglet Production (colonne « Prêts »)."}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 mt-3">
                {counterReadyOrders.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setActiveHandoverOrder(o)}
                    aria-pressed={activeHandoverOrder?.id === o.id}
                    className={`min-h-[60px] text-left border rounded-xl px-3.5 py-2.5 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600/30 ${
                      activeHandoverOrder?.id === o.id
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-zinc-50 dark:bg-zinc-800/70 hover:bg-zinc-100 dark:hover:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100'
                    }`}
                  >
                    <span className="block font-semibold text-[13px] truncate">
                      <span className="font-mono">{o.ticketNumber}</span> · {o.customerName}
                    </span>
                    <span className={`block text-[12px] font-mono tabular-nums mt-0.5 ${activeHandoverOrder?.id === o.id ? 'text-white/85' : 'text-zinc-500 dark:text-zinc-400'}`}>
                      {o.remainingBalance > 0 ? `Reste : ${formatFCFA(o.remainingBalance)}` : 'Déjà soldée'}
                    </span>
                    <span className={`block text-[11.5px] font-semibold mt-0.5 ${activeHandoverOrder?.id === o.id ? 'text-teal-100' : getOrderStorageCode(o) ? 'text-blue-700 dark:text-blue-300' : 'text-amber-700 dark:text-amber-300'}`}>
                      {getOrderStorageCode(o) ? `Casier ${getOrderStorageCode(o)}` : 'Non rangée'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <HandoverSection />
        </div>
      )}

      {tab === 'cash' && (
        <div className="max-w-xl">
          <DailyClosingCard />
        </div>
      )}

      {tab === 'remote' && <RemoteOrderTrackingPanel />}

      {storageRequest && (
        <StorageAssignmentModal
          key={`${storageRequest.mode}-${storageRequest.order.id}`}
          order={storageRequest.order}
          mode={storageRequest.mode}
          onClose={() => setStorageRequest(null)}
        />
      )}

      <p className="mt-4 text-[12px] text-zinc-500 dark:text-zinc-400">
        Kanban atelier, casiers, tournées, remise comptoir et Mobile Money · Données locales hors onglet Suivi distant.
      </p>
    </div>
  );
};
