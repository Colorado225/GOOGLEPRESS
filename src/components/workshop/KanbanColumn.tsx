import React from 'react';
import { LaundryOrder, OrderStatus } from '../../types';
import { KanbanCard } from './KanbanCard';

interface KanbanColumnProps {
  title: string;
  count: number;
  headerClass: string;
  badgeClass: string;
  orders: LaundryOrder[];
  status: OrderStatus;
  prevStatus?: OrderStatus;
  nextStatus?: OrderStatus;
  onMoveOrder: (orderId: string, targetStatus: OrderStatus) => void;
  onSelectForHandover?: (order: LaundryOrder) => void;
  onAssignStorage?: (order: LaundryOrder) => void;
}

export const KanbanColumn: React.FC<KanbanColumnProps> = ({
  title,
  count,
  headerClass,
  badgeClass,
  orders,
  status,
  prevStatus,
  nextStatus,
  onMoveOrder,
  onSelectForHandover,
  onAssignStorage,
}) => {
  return (
    <div className="flex flex-col min-w-0">
      {/* Column Head */}
      <div className={`px-3.5 py-2.5 rounded-xl mb-2.5 flex items-center justify-between ${headerClass}`}>
        <span className="font-display text-[13.5px] font-bold tracking-tight">{title}</span>
        <span className={`font-mono text-[12.5px] font-semibold tabular-nums ${badgeClass}`}>
          {count}
        </span>
      </div>

      {/* Cards List */}
      <div className="flex-1 space-y-2.5 min-h-[120px] md:min-h-[260px]">
        {orders.length === 0 ? (
          <div className="p-6 text-center text-zinc-400 dark:text-zinc-500 text-[12.5px] border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl bg-white/50 dark:bg-zinc-900/40">
            Aucun article à cette étape
          </div>
        ) : (
          orders.map((order) => (
            <KanbanCard
              key={order.id}
              order={order}
              onMoveBackward={prevStatus ? () => onMoveOrder(order.id, prevStatus) : undefined}
              onMoveForward={nextStatus ? () => onMoveOrder(order.id, nextStatus) : undefined}
              onSelectForHandover={onSelectForHandover ? () => onSelectForHandover(order) : undefined}
              onAssignStorage={onAssignStorage ? () => onAssignStorage(order) : undefined}
            />
          ))
        )}
      </div>
    </div>
  );
};
