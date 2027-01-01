import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import { Search, Eye, Filter, ArrowLeft, List, WashingMachine, PackageCheck, Clock, CheckCircle2, Inbox, Shirt, Truck, MapPin, MessageCircle, MessagesSquare, Plus } from 'lucide-react';
import { requestMessagingFocus } from '../../lib/messagingFocus';
import { isLiveWorkspace } from '../../lib/workspaceScope';
import { Tabs } from '../common/Tabs';
import { Frame, FramePanel, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Badge, Avatar, AvatarFallback, TablePaginationFooter, type BadgeVariant } from '../common/DataTable';
import { usePagination } from '../../lib/pagination';
import { getInitials, normalizeText } from '../../lib/utils';
import { isOrderLate } from '../../lib/reports';
import { getOrderSpeed, getOrderSpeedLabel, matchesOrderSpeedFilter, type OrderSpeedFilter } from '../../lib/orderSpeed';
import { formatLogisticsSchedule, isHomeDeliveryOrder, isHomePickupOrder } from '../../lib/logistics';
import { buildOrderReadyWhatsAppHref } from '../../lib/logisticsOptions';
import {
  formatPackageCount,
  getOrderStorageCode,
  getOrderStorageSearchText,
  getOrdersOutForDeliveryIds,
  hasStructuredStorage,
} from '../../lib/storage';
import { LaundryOrder } from '../../types';

const ORDER_STATUS_BADGE_VARIANT: Record<LaundryOrder['status'], BadgeVariant> = {
  received: 'secondary',
  washing: 'info',
  ironing: 'warning',
  ready: 'purple',
  delivered: 'success',
};

const ORDER_STATUS_LABEL: Record<LaundryOrder['status'], string> = {
  received: 'Réceptionné',
  washing: 'Lavage',
  ironing: 'Repassage',
  ready: 'Prêt ✓',
  delivered: 'Remis ✓',
};

const getOrderStatusLabel = (order: LaundryOrder): string =>
  order.status === 'delivered' && isHomeDeliveryOrder(order)
    ? 'Livré ✓'
    : ORDER_STATUS_LABEL[order.status];

export const OrdersPage: React.FC = () => {
  const {
    orders,
    logisticsTasks,
    shopSettings,
    setPreviewTicket,
    workspace,
    setActiveScreen,
    focusStorageOrder,
    focusLogisticsTask,
  } = useApp();
  const [searchTerm, setSearchTerm] = useState('');
  const [speedFilter, setSpeedFilter] = useState<OrderSpeedFilter>('all');
  const [tab, setTab] = useState<'all' | 'received' | 'washing' | 'ironing' | 'ready' | 'late' | 'delivered'>('all');
  // Discussion pressing ↔ client : seulement pour une commande synchronisée.
  const canOpenMessages = (order: LaundryOrder): boolean =>
    isLiveWorkspace(workspace) && Boolean(order.remoteOrderId);
  const openOrderMessages = (order: LaundryOrder) => {
    if (!order.remoteOrderId) return;
    requestMessagingFocus(order.remoteOrderId);
    setActiveScreen('messages');
  };

  const searchedOrders = orders.filter((order) => {
    const needle = normalizeText(searchTerm);
    if (!needle) return true;
    const haystack = normalizeText(
      [
        order.ticketNumber,
        order.customerName,
        order.customerPhone,
        order.customerAddress ?? '',
        order.deliveryAddress ?? '',
        order.collectionAddress ?? '',
        getOrderStorageSearchText(order),
        order.storageNotes ?? '',
        getOrderSpeedLabel(order),
        ...order.lines.map((line) => `${line.name} ${line.color ?? ''}`),
      ].join(' ')
    );
    return haystack.includes(needle);
  });

  const speedFilteredOrders = searchedOrders.filter((order) => matchesOrderSpeedFilter(order, speedFilter));
  const outForDeliveryIds = getOrdersOutForDeliveryIds(logisticsTasks);

  // Onglets par statut exact du workflow, plus la file transversale des retards à relancer
  const inTab = (order: LaundryOrder, t: typeof tab): boolean => {
    if (t === 'all') return true;
    if (t === 'late') return isOrderLate(order);
    return order.status === t;
  };
  const countFor = (t: typeof tab) => speedFilteredOrders.filter((o) => inTab(o, t)).length;
  const filteredOrders = speedFilteredOrders.filter((o) => inTab(o, tab));
  const { page, pageCount, setPage, pageItems: pagedOrders, rangeStart, rangeEnd } = usePagination(filteredOrders, 10, [searchTerm, speedFilter, tab]);

  const readyCount = filteredOrders.filter((o) => o.status === 'ready').length;
  const totalRemaining = filteredOrders.reduce((sum, o) => sum + Math.max(0, o.remainingBalance), 0);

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
              Commandes
            </h1>
            <p className="text-[12.5px] sm:text-[13px] text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums truncate">
              {filteredOrders.length} affichée{filteredOrders.length > 1 ? 's' : ''}
              {readyCount > 0 ? ` · ${readyCount} prête${readyCount > 1 ? 's' : ''}` : ''}
              {totalRemaining > 0 ? ` · ${formatFCFA(totalRemaining)} dus` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setActiveScreen('pos')}
          className="hidden md:inline-flex min-h-[40px] items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl px-4 text-[13px] font-semibold transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Nouvelle commande
        </button>
      </div>

      {/* Onglets par étape */}
      <Tabs
        ariaLabel="Commandes par étape"
        className="mb-3"
        activeId={tab}
        onChange={setTab}
        tabs={[
          { id: 'all', label: 'Toutes', icon: <List className="w-4 h-4" aria-hidden="true" />, badge: speedFilteredOrders.length },
          { id: 'received', label: 'Reçues', icon: <Inbox className="w-4 h-4" aria-hidden="true" />, badge: countFor('received') },
          { id: 'washing', label: 'Lavage', icon: <WashingMachine className="w-4 h-4" aria-hidden="true" />, badge: countFor('washing') },
          { id: 'ironing', label: 'Repass.', icon: <Shirt className="w-4 h-4" aria-hidden="true" />, badge: countFor('ironing') },
          { id: 'ready', label: 'Prêtes', icon: <PackageCheck className="w-4 h-4" aria-hidden="true" />, badge: countFor('ready') },
          { id: 'late', label: 'Retard', icon: <Clock className="w-4 h-4" aria-hidden="true" />, badge: countFor('late') },
          { id: 'delivered', label: 'Remises', icon: <CheckCircle2 className="w-4 h-4" aria-hidden="true" />, badge: countFor('delivered') },
        ]}
      />

      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-700/90 rounded-xl overflow-hidden shadow-2xs">
        <div className="p-3 border-b border-zinc-200 dark:border-zinc-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
              <input
                type="search"
                aria-label="Rechercher une commande"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Ticket, client, tél., casier…"
                className="border border-zinc-200 dark:border-zinc-700 rounded-lg pl-8 pr-3 h-10 sm:h-auto py-1.5 text-[12.5px] w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
            <label className="relative">
              <span className="sr-only">Filtrer les commandes par délai</span>
              <Filter className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
              <select
                aria-label="Filtrer les commandes par délai"
                value={speedFilter}
                onChange={(event) => setSpeedFilter(event.target.value as OrderSpeedFilter)}
                className="w-full sm:w-auto h-10 sm:h-auto rounded-lg border border-zinc-200 bg-white py-1.5 pl-8 pr-7 text-[12px] font-semibold text-zinc-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <option value="all">Tous délais</option>
                <option value="normal">Normal</option>
                <option value="express">Express</option>
                <option value="mixed">Express mixtes</option>
              </select>
            </label>
          </div>

          <span className="hidden sm:inline text-[12px] text-zinc-500 dark:text-zinc-400 font-medium tabular-nums">
            {filteredOrders.length} commande{filteredOrders.length > 1 ? 's' : ''}
          </span>
        </div>

        {/* Vue mobile compacte (cartes sans scroll horizontal) */}
        <div className="md:hidden divide-y divide-zinc-100 dark:divide-zinc-800">
          {pagedOrders.length === 0 ? (
            <p className="px-4 py-8 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
              Aucune commande trouvée.
            </p>
          ) : (
            pagedOrders.map((order) => {
              const waHref =
                order.status === 'ready'
                  ? buildOrderReadyWhatsAppHref(order, shopSettings.name)
                  : null;
              return (
                <div
                  key={order.id}
                  className="p-3.5 flex flex-col gap-2.5 bg-white dark:bg-zinc-900"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewTicket(order)}
                    className="w-full text-left flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[13.5px] text-zinc-950 dark:text-zinc-50 truncate">
                        {order.customerName}
                      </p>
                      <p className="text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
                        {order.ticketNumber} · {order.promisedAt}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-[13px] font-bold text-zinc-950 dark:text-zinc-50 tabular-nums">
                        {formatFCFA(order.total)}
                      </p>
                      {order.remainingBalance > 0 && (
                        <p className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                          Dû {formatFCFA(order.remainingBalance)}
                        </p>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <Badge variant={ORDER_STATUS_BADGE_VARIANT[order.status]} size="sm">
                        {getOrderStatusLabel(order)}
                      </Badge>
                      {getOrderSpeed(order) !== 'normal' && (
                        <Badge variant="warning" size="sm">
                          {getOrderSpeedLabel(order)}
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Rappel WhatsApp pour ${order.customerName}`}
                          className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-700"
                        >
                          <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          WhatsApp
                        </a>
                      )}
                      {canOpenMessages(order) && (
                        <button
                          type="button"
                          onClick={() => openOrderMessages(order)}
                          className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 text-[12px] font-semibold text-blue-800 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200"
                        >
                          <MessagesSquare className="h-3.5 w-3.5" aria-hidden="true" />
                          Messages
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPreviewTicket(order)}
                        className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-[12px] font-semibold text-zinc-700 dark:text-zinc-200"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Ticket
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <Frame className="hidden md:block">
          <FramePanel className="p-0">
          <Table className="text-[12.5px]">
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">Ticket</TableHead>
                <TableHead className="px-4">Client & Contact</TableHead>
                <TableHead className="px-4">Articles confiés</TableHead>
                <TableHead className="px-4">Montant Total</TableHead>
                <TableHead className="px-4">Acompte / Reste</TableHead>
                <TableHead className="px-4">Promis pour</TableHead>
                <TableHead className="px-4">Statut</TableHead>
                <TableHead className="px-4 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-zinc-200 dark:divide-zinc-700">
              {pagedOrders.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="px-4 py-8 text-center text-zinc-500 dark:text-zinc-400">
                    Aucune commande ne correspond à cette recherche.
                  </TableCell>
                </TableRow>
              )}
              {pagedOrders.map((order) => (
                <TableRow
                  key={order.id}
                  onClick={() => setPreviewTicket(order)}
                  className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/80 cursor-pointer transition-colors"
                >
                  <TableCell className="px-4 py-3 font-bold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span>{order.ticketNumber}</span>
                      <Badge variant={order.serviceCategory === 'blanchisserie' ? 'teal' : 'info'} size="sm" className="rounded-md px-1.5 text-[9.5px] uppercase">{order.serviceCategory === 'blanchisserie' ? 'Blanch.' : 'Press.'}</Badge>
                      <Badge variant={getOrderSpeed(order) === 'normal' ? 'secondary' : 'warning'} size="sm" className="rounded-md px-1.5 text-[9.5px]">
                        {getOrderSpeedLabel(order)}
                      </Badge>
                    </div>
                    {(isHomePickupOrder(order) || isHomeDeliveryOrder(order)) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {isHomePickupOrder(order) && (
                          <Badge variant="success" size="sm" className="rounded-md px-1.5 text-[9.5px]">
                            <PackageCheck className="h-3 w-3" aria-hidden="true" /> Ramassage
                          </Badge>
                        )}
                        {isHomeDeliveryOrder(order) && (
                          <Badge variant="info" size="sm" className="rounded-md px-1.5 text-[9.5px]">
                            <Truck className="h-3 w-3" aria-hidden="true" /> Livraison
                          </Badge>
                        )}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <Avatar size="sm" aria-hidden="true">
                        <AvatarFallback>{getInitials(order.customerName)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="font-bold text-zinc-900 dark:text-zinc-100">{order.customerName}</p>
                        <p className="text-zinc-500 dark:text-zinc-400 text-[11.5px]">{order.customerPhone}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="px-4 py-3 text-zinc-700 dark:text-zinc-300 max-w-[200px] truncate">
                    {order.lines.map((l) => `${l.quantity}× ${l.name}${l.color ? ` (${l.color})` : ''}`).join(', ')}
                  </TableCell>
                  <TableCell className="px-4 py-3 font-bold text-zinc-900 dark:text-zinc-100 tabular-nums whitespace-nowrap">
                    {formatFCFA(order.total)}
                  </TableCell>
                  <TableCell className="px-4 py-3 tabular-nums whitespace-nowrap text-[12px]">
                    <span className="text-zinc-600 dark:text-zinc-400">Payé {formatFCFA(order.depositPaid)}</span>
                    {order.remainingBalance > 0 && (
                      <p className="text-purple-700 dark:text-purple-300 font-bold">Reste {formatFCFA(order.remainingBalance)}</p>
                    )}
                  </TableCell>
                  <TableCell className="px-4 py-3 text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                    <span>{order.promisedAt}</span>
                    {isHomeDeliveryOrder(order) && order.deliveryDate && (
                      <span className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                        <Truck className="h-3 w-3" aria-hidden="true" />
                        {formatLogisticsSchedule(order.deliveryDate, order.deliveryTimeSlot)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="px-4 py-3 whitespace-nowrap">
                    <Badge variant={ORDER_STATUS_BADGE_VARIANT[order.status]}>
                      {getOrderStatusLabel(order)}
                    </Badge>
                    {order.status === 'ready' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (outForDeliveryIds.has(order.id) && order.deliveryTaskId) {
                            focusLogisticsTask(order.deliveryTaskId);
                          } else {
                            focusStorageOrder(order.id);
                          }
                        }}
                        className={`mt-1 flex items-center gap-1 rounded px-1 py-0.5 text-[11px] font-bold underline-offset-2 hover:underline focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100 ${
                          outForDeliveryIds.has(order.id)
                            ? 'text-blue-700 dark:text-blue-300'
                            : hasStructuredStorage(order)
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : getOrderStorageCode(order)
                                ? 'text-zinc-600 dark:text-zinc-400'
                                : 'text-amber-700 dark:text-amber-300'
                        }`}
                        title={
                          outForDeliveryIds.has(order.id)
                            ? 'Ouvrir la tournée en cours'
                            : 'Ouvrir dans le rangement atelier'
                        }
                      >
                        {outForDeliveryIds.has(order.id) ? (
                          <Truck className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <MapPin className="h-3 w-3" aria-hidden="true" />
                        )}
                        {outForDeliveryIds.has(order.id)
                          ? `En livraison • ${formatPackageCount(order)}`
                          : getOrderStorageCode(order)
                            ? `${getOrderStorageCode(order)}${hasStructuredStorage(order) ? ` • ${formatPackageCount(order)}` : ''}`
                            : 'Non rangée'}
                      </button>
                    )}
                  </TableCell>
                  <TableCell className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {canOpenMessages(order) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openOrderMessages(order);
                          }}
                          title="Ouvrir la discussion de cette commande"
                          className="px-2.5 py-1 text-[11.5px] font-semibold text-blue-800 dark:text-blue-200 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-950 rounded-md transition-colors inline-flex items-center gap-1"
                        >
                          <MessagesSquare className="w-3 h-3" aria-hidden="true" />
                          <span>Messages</span>
                        </button>
                      )}
                      {order.status === 'ready' && (() => {
                        const waHref = buildOrderReadyWhatsAppHref(order, shopSettings.name);
                        return waHref ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            title="Rappel WhatsApp"
                            className="px-2.5 py-1 text-[11.5px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors inline-flex items-center gap-1"
                          >
                            <MessageCircle className="w-3 h-3" aria-hidden="true" />
                            <span>WhatsApp</span>
                          </a>
                        ) : null;
                      })()}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewTicket(order);
                        }}
                        className="px-2.5 py-1 text-[11.5px] font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-md transition-colors inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" aria-hidden="true" />
                        <span>Ticket</span>
                      </button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePaginationFooter
            page={page}
            pageCount={pageCount}
            onPageChange={setPage}
            rangeStart={rangeStart}
            rangeEnd={rangeEnd}
            total={filteredOrders.length}
            label="commande(s)"
            className="border-t border-zinc-200 dark:border-zinc-700"
          />
          </FramePanel>
        </Frame>
        <div className="md:hidden border-t border-zinc-200 dark:border-zinc-700">
          <TablePaginationFooter
            page={page}
            pageCount={pageCount}
            onPageChange={setPage}
            rangeStart={rangeStart}
            rangeEnd={rangeEnd}
            total={filteredOrders.length}
            label="commande(s)"
          />
        </div>
      </div>

      {/* Barre compacte mobile */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] shadow-lg backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95 md:hidden">
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <p className="truncate text-[12.5px] font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {filteredOrders.length} cmd · {readyCount} prête{readyCount > 1 ? 's' : ''}
            </p>
            <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {totalRemaining > 0 ? `Reste ${formatFCFA(totalRemaining)}` : 'Tout soldé'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveScreen('pos')}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-[13px] font-bold text-white hover:bg-blue-700 dark:bg-blue-400 dark:text-zinc-950"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nouvelle
          </button>
        </div>
      </div>
    </div>
  );
};
