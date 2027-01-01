import React from 'react';
import { LaundryOrder } from '../../types';
import { formatFCFA } from '../../data/demoData';
import { useApp } from '../../context/AppContext';
import { formatLogisticsSchedule, isHomeDeliveryOrder, isHomePickupOrder } from '../../lib/logistics';
import { isOrderLate } from '../../lib/reports';
import { buildOrderReadyWhatsAppHref } from '../../lib/logisticsOptions';
import {
  formatPackageCount,
  getOrderStorageCode,
  hasLegacyStorage,
  hasStructuredStorage,
} from '../../lib/storage';
import {
  ChevronRight,
  ChevronLeft,
  Clock,
  AlertTriangle,
  Smartphone,
  Truck,
  PackageCheck,
  Archive,
  MapPin,
  Wallet,
} from 'lucide-react';

interface KanbanCardProps {
  order: LaundryOrder;
  onMoveForward?: () => void;
  onMoveBackward?: () => void;
  onSelectForHandover?: () => void;
  onAssignStorage?: () => void;
}

export const KanbanCard: React.FC<KanbanCardProps> = ({
  order,
  onMoveForward,
  onMoveBackward,
  onSelectForHandover,
  onAssignStorage,
}) => {
  const { setPreviewTicket, settleAndDeliverOrder, focusLogisticsTask, logisticsTasks, shopSettings } = useApp();

  const isLate = isOrderLate(order);
  const isReady = order.status === 'ready';
  const isHomePickup = isHomePickupOrder(order);
  const isHomeDelivery = isHomeDeliveryOrder(order);
  const isOutForDelivery = logisticsTasks.some(
    (task) => task.kind === 'delivery' && task.orderId === order.id && task.status === 'en_route'
  );

  const openDeliveryTask = () => {
    if (order.deliveryTaskId) focusLogisticsTask(order.deliveryTaskId);
    else setPreviewTicket(order);
  };

  const summaryArticles = order.lines
    .map((l) => `${l.quantity > 1 ? `${l.quantity} ` : ''}${l.name.toLowerCase()}${l.color ? ` (${l.color.toLowerCase()})` : ''}`)
    .join(' + ');

  const shortName = `${order.customerName.split(' ')[0]}${
    order.customerName.split(' ')[1]?.[0] ? ` ${order.customerName.split(' ')[1][0]}.` : ''
  }`;

  return (
    <div
      onClick={() => {
        if (isReady && isHomeDelivery) {
          openDeliveryTask();
        } else if (isReady && onSelectForHandover) {
          onSelectForHandover();
        } else {
          setPreviewTicket(order);
        }
      }}
      className={`bg-white dark:bg-zinc-900 border rounded-xl p-3.5 transition-colors cursor-pointer group ${
        isLate
          ? 'border-red-200 dark:border-red-900/70 bg-red-50/30 dark:bg-red-950/15'
          : isReady
          ? 'border-blue-200 dark:border-blue-900/70'
          : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
      }`}
    >
      {/* Top row */}
      <div className="flex justify-between items-start gap-2">
        <p className="text-[13.5px] text-zinc-950 dark:text-zinc-50 leading-snug min-w-0">
          <span className="font-mono font-semibold">{order.ticketNumber}</span>
          <span className="text-zinc-300 dark:text-zinc-600 mx-1.5">·</span>
          <span className="font-semibold">{shortName}</span>
        </p>

        {isLate ? (
          <span className="text-[11px] font-semibold text-red-600 dark:text-red-400 whitespace-nowrap shrink-0">
            Retard
          </span>
        ) : order.isUrgent ? (
          <span className="text-[11px] font-semibold text-red-600 dark:text-red-400 whitespace-nowrap shrink-0">
            Prioritaire
          </span>
        ) : order.machineAssigned ? (
          <span className="font-mono text-[11px] font-medium text-blue-700 dark:text-blue-300 whitespace-nowrap shrink-0">
            {order.machineAssigned}
          </span>
        ) : isReady ? (
          order.smsSent ? (
            <span
              className="text-[11px] font-medium text-blue-700 dark:text-blue-300 whitespace-nowrap shrink-0 inline-flex items-center gap-1"
              title="Notification marquée dans l’application — aucun SMS externe confirmé"
            >
              <Smartphone className="w-3 h-3" aria-hidden="true" /> Notifié
            </span>
          ) : (
            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap shrink-0 inline-flex items-center gap-1">
              <Smartphone className="w-3 h-3" aria-hidden="true" /> À notifier
            </span>
          )
        ) : null}
      </div>

      {/* Articles & amount */}
      <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400 mt-1 line-clamp-1">
        {summaryArticles}
      </p>
      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <span className="font-mono text-[13px] font-semibold text-zinc-950 dark:text-zinc-50 tabular-nums">
          {formatFCFA(order.total)}
        </span>
        {order.remainingBalance > 0 && isReady && (
          <span className="font-mono text-[11.5px] font-semibold text-blue-700 dark:text-blue-300 tabular-nums">
            Reste {formatFCFA(order.remainingBalance)}
          </span>
        )}
      </div>

      {(isHomePickup || isHomeDelivery) && (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] font-medium">
          {isHomePickup && (
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
              <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" /> Ramassage
            </span>
          )}
          {isHomeDelivery && (
            <span className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-300">
              <Truck className="h-3.5 w-3.5" aria-hidden="true" />
              Livraison{order.deliveryDate ? ` · ${formatLogisticsSchedule(order.deliveryDate, order.deliveryTimeSlot)}` : ''}
            </span>
          )}
        </div>
      )}

      {isReady && (
        <div
          className="mt-2 flex items-center justify-between gap-2 text-[12px]"
          onClick={(e) => e.stopPropagation()}
        >
          {isOutForDelivery ? (
            <span className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-blue-300">
              <Truck className="h-3.5 w-3.5" aria-hidden="true" />
              En livraison · {formatPackageCount(order)}
            </span>
          ) : hasStructuredStorage(order) ? (
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300 font-mono">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              {getOrderStorageCode(order)} · {formatPackageCount(order)}
            </span>
          ) : hasLegacyStorage(order) ? (
            <span className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              {getOrderStorageCode(order)}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Non rangée
            </span>
          )}

          {onAssignStorage && !isOutForDelivery && (
            <button
              type="button"
              onClick={onAssignStorage}
              className="inline-flex min-h-[32px] items-center gap-1 font-semibold text-blue-700 dark:text-blue-300 hover:underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-blue-600/30 rounded px-1.5"
            >
              <Archive className="h-3 w-3" aria-hidden="true" />
              {hasStructuredStorage(order) ? 'Déplacer' : 'Ranger'}
            </button>
          )}
        </div>
      )}

      {/* Progress bar for washing machines */}
      {order.status === 'washing' && order.progressPercent && (
        <div className="h-1 bg-zinc-100 dark:bg-zinc-800 rounded-full mt-2.5 overflow-hidden">
          <div
            className="h-1 bg-blue-600 dark:bg-blue-400 rounded-full transition-transform duration-300 origin-left"
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, order.progressPercent / 100))})` }}
          />
        </div>
      )}

      {/* Promised date & step controls */}
      <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800 text-[12px] text-zinc-500 dark:text-zinc-400">
        <span className="flex items-center gap-1.5 truncate">
          <Clock className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500 shrink-0" />
          <span className="truncate">{order.promisedAt}</span>
        </span>

        <div
          className="flex items-center gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          {onMoveBackward && (
            <button
              type="button"
              onClick={onMoveBackward}
              className="flex h-8 w-8 items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50 rounded-lg transition-colors"
              title="Étape précédente"
              aria-label="Étape précédente"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          {onMoveForward && (
            <button
              type="button"
              onClick={onMoveForward}
              className="flex h-8 w-8 items-center justify-center bg-zinc-100 dark:bg-zinc-800 hover:bg-blue-600 hover:text-white text-zinc-700 dark:text-zinc-200 rounded-lg transition-colors"
              title="Étape suivante"
              aria-label="Étape suivante"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Rappel WhatsApp en un appui pour une commande prête */}
      {isReady && (() => {
        const waHref = buildOrderReadyWhatsAppHref(order, shopSettings.name);
        if (!waHref) return null;
        return (
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            aria-label={`Rappel WhatsApp pour ${order.customerName}`}
            className="mt-2 inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-600/40 text-[12px] font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/40 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
          >
            WhatsApp · rappeler le client
          </a>
        );
      })()}

      {/* Ready column action buttons */}
      {isReady && (
        <div className="mt-2.5" onClick={(e) => e.stopPropagation()}>
          {isHomeDelivery ? (
            <button
              type="button"
              onClick={openDeliveryTask}
              className="w-full min-h-[42px] bg-blue-600 hover:bg-blue-700 text-white text-[12.5px] font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            >
              <Truck className="h-4 w-4" aria-hidden="true" />
              <span>{order.remainingBalance > 0 ? 'Livrer & encaisser' : 'Gérer la livraison'}</span>
            </button>
          ) : order.remainingBalance > 0 ? (
            <button
              type="button"
              onClick={() => {
                if (onSelectForHandover) {
                  onSelectForHandover();
                } else {
                  setPreviewTicket(order);
                }
              }}
              className="w-full min-h-[42px] bg-blue-600 hover:bg-blue-700 text-white text-[12.5px] font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5"
            >
              <Wallet className="h-4 w-4" aria-hidden="true" />
              <span>Encaisser &amp; remettre</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => settleAndDeliverOrder(order.id, order.paymentMethod)}
              className="w-full min-h-[42px] border border-blue-600 dark:border-blue-400 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-[12.5px] font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5"
            >
              <PackageCheck className="h-4 w-4" aria-hidden="true" />
              <span>Remettre (soldé)</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
