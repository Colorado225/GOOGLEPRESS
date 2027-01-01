import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import { LaundryOrder } from '../../types';
import { Search, ChevronRight, MessageCircle } from 'lucide-react';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TablePagination,
} from '../common/DataTable';
import { isHomeDeliveryOrder } from '../../lib/logistics';
import { buildOrderReadyWhatsAppHref } from '../../lib/logisticsOptions';

const PAGE_SIZE = 6;

const getStatusInfo = (order: LaundryOrder): { label: string; colorClass: string } => {
  switch (order.status) {
    case 'received':
      return { label: 'Réceptionné', colorClass: 'text-zinc-600 dark:text-zinc-400' };
    case 'washing':
      return { label: 'En atelier', colorClass: 'text-sky-700 dark:text-sky-400' };
    case 'ironing':
      return { label: 'Repassage', colorClass: 'text-amber-700 dark:text-amber-400' };
    case 'ready':
      return { label: 'Prêt', colorClass: 'text-blue-600 dark:text-blue-400 font-semibold' };
    case 'delivered':
      return {
        label: isHomeDeliveryOrder(order) ? 'Livré' : 'Remis',
        colorClass: 'text-emerald-700 dark:text-emerald-400',
      };
    default:
      return { label: order.status, colorClass: 'text-zinc-500' };
  }
};

export const RecentOrdersTable: React.FC = () => {
  const { orders, shopSettings, setPreviewTicket, setActiveScreen } = useApp();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [page, setPage] = useState(1);

  const filteredOrders = orders.filter((order) => {
    const query = searchTerm.toLowerCase();
    const matchesSearch =
      order.ticketNumber.toLowerCase().includes(query) ||
      order.customerName.toLowerCase().includes(query) ||
      order.lines.some((l) => l.name.toLowerCase().includes(query));
    const matchesStatus = statusFilter === 'all' || order.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const pageCount = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const paginatedOrders = filteredOrders.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const firstShown = filteredOrders.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const lastShown = Math.min(currentPage * PAGE_SIZE, filteredOrders.length);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, statusFilter]);

  return (
    <section className="card-3d overflow-hidden rounded-2xl">
      {/* Barre de titre et filtres mobile-first */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-zinc-100 dark:border-zinc-800">
        <div>
          <h2 className="font-display text-[17px] font-bold text-zinc-950 dark:text-zinc-50 tracking-tight">
            Dernières réceptions
          </h2>
          <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            {filteredOrders.length} commande{filteredOrders.length > 1 ? 's' : ''}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Client, ticket, article…"
              aria-label="Rechercher une réception"
              className="w-full sm:w-56 h-10 sm:h-9 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-950/60 pl-9 pr-3 text-[13px] text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:bg-white dark:focus:bg-zinc-900 focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrer par statut"
            className="h-10 sm:h-9 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-[13px] font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10"
          >
            <option value="all">Tous les statuts</option>
            <option value="received">Réceptionné</option>
            <option value="washing">En atelier</option>
            <option value="ironing">Repassage</option>
            <option value="ready">Prêt</option>
          </select>
        </div>
      </div>

      {/* Vue mobile : lignes tactiles pleine largeur (>= 64px) */}
      <div className="md:hidden divide-y divide-zinc-100 dark:divide-zinc-800">
        {filteredOrders.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-[13.5px] font-semibold text-zinc-700 dark:text-zinc-300">
              Aucune réception trouvée
            </p>
            <p className="mt-1 text-[12.5px] text-zinc-500 dark:text-zinc-400">
              Modifiez votre recherche ou le filtre de statut.
            </p>
          </div>
        ) : (
          paginatedOrders.map((order) => {
            const status = getStatusInfo(order);
            const waHref =
              order.status === 'ready'
                ? buildOrderReadyWhatsAppHref(order, shopSettings.name)
                : null;
            return (
              <div
                key={order.id}
                className="min-h-[68px] flex items-center justify-between gap-2 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setPreviewTicket(order)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="text-[14px] font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                    {order.customerName}
                  </p>
                  <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-zinc-400 truncate">
                    <span className="font-mono">{order.ticketNumber}</span>
                    <span aria-hidden="true"> · </span>
                    <span className={status.colorClass}>{status.label}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{order.promisedAt}</span>
                  </p>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Rappel WhatsApp pour ${order.customerName}`}
                      className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewTicket(order)}
                    className="flex items-center gap-1"
                  >
                    <span className="font-mono text-[13.5px] font-semibold text-zinc-950 dark:text-zinc-50 tabular-nums">
                      {formatFCFA(order.total)}
                    </span>
                    <ChevronRight className="w-4 h-4 text-zinc-400" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Vue bureau : tableau haute densité sobre */}
      <div className="hidden md:block">
        <Table className="text-[13px]">
          <TableHeader>
            <TableRow>
              <TableHead className="px-5">Ticket</TableHead>
              <TableHead className="px-4">Client</TableHead>
              <TableHead className="px-4">Articles</TableHead>
              <TableHead className="px-4">Retour prévu</TableHead>
              <TableHead className="px-4">Statut</TableHead>
              <TableHead className="px-5 text-right">Montant</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredOrders.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={6} className="px-5 py-10 text-center">
                  <p className="text-[13.5px] font-semibold text-zinc-700 dark:text-zinc-300">
                    Aucune réception ne correspond à la recherche
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400">
                    Modifiez le texte recherché ou le statut pour élargir la liste.
                  </p>
                </TableCell>
              </TableRow>
            ) : (
              paginatedOrders.map((order) => {
                const status = getStatusInfo(order);
                const summaryArticles = order.lines
                  .map((l) => `${l.quantity > 1 ? `${l.quantity} ` : ''}${l.name.toLowerCase()}`)
                  .join(', ');

                return (
                  <TableRow
                    key={order.id}
                    className="cursor-pointer hover:bg-zinc-50/80 dark:hover:bg-zinc-800/50"
                    onClick={() => setPreviewTicket(order)}
                  >
                    <TableCell className="px-5 whitespace-nowrap">
                      <span className="font-mono text-[12.5px] font-semibold text-zinc-950 dark:text-zinc-50">
                        {order.ticketNumber}
                      </span>
                      <span className="ml-2 text-[11.5px] text-zinc-400">
                        {order.serviceCategory === 'blanchisserie' ? 'Blanch.' : 'Press.'}
                      </span>
                    </TableCell>
                    <TableCell className="px-4">
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">
                        {order.customerName}
                      </p>
                      <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400">
                        {order.customerPhone}
                      </p>
                    </TableCell>
                    <TableCell className="px-4 text-zinc-600 dark:text-zinc-300 max-w-[240px] truncate capitalize">
                      {summaryArticles || 'Articles de pressing'}
                    </TableCell>
                    <TableCell className="px-4 text-zinc-600 dark:text-zinc-400 whitespace-nowrap tabular-nums">
                      {order.promisedAt}
                    </TableCell>
                    <TableCell className="px-4 whitespace-nowrap">
                      <span className={`text-[12.5px] font-medium ${status.colorClass}`}>
                        {status.label}
                      </span>
                    </TableCell>
                    <TableCell className="px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        {order.status === 'ready' && (() => {
                          const waHref = buildOrderReadyWhatsAppHref(order, shopSettings.name);
                          return waHref ? (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title="Rappel WhatsApp"
                              aria-label={`Rappel WhatsApp pour ${order.customerName}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300"
                            >
                              <MessageCircle className="h-4 w-4" aria-hidden="true" />
                            </a>
                          ) : null;
                        })()}
                        <span className="font-mono text-[13px] font-semibold text-zinc-950 dark:text-zinc-50 tabular-nums">
                          {formatFCFA(order.total)}
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pied de pagination sobre */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-t border-zinc-100 dark:border-zinc-800 px-4 sm:px-5 py-3">
        <p className="text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums" aria-live="polite">
          {filteredOrders.length === 0
            ? 'Aucune commande'
            : `${firstShown}–${lastShown} sur ${filteredOrders.length} commande${filteredOrders.length > 1 ? 's' : ''}`}
        </p>
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3">
          <TablePagination page={currentPage} pageCount={pageCount} onPageChange={setPage} />
          <button
            type="button"
            onClick={() => setActiveScreen('orders')}
            className="text-[12.5px] font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            Toutes les commandes →
          </button>
        </div>
      </div>
    </section>
  );
};
