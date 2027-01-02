import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Circle, Loader2, ShieldCheck } from 'lucide-react';
import {
  isOrderOperationCode,
  listOrderLineOperations,
  ORDER_OPERATION_LABELS,
  completeOrderLineOperationRemote,
  type OrderOperationCode,
  type RemoteOrderLineOperation,
} from '../../lib/supabaseOrderOperations';
import type { RemoteOrder } from '../../lib/supabaseOrders';

interface WorkshopLineOperationsPanelProps {
  order: RemoteOrder;
  canOperate: boolean;
  onUpdated: () => Promise<void>;
  onMessage: (text: string) => void;
  onError: (text: string) => void;
  onHasOperations?: (hasOperations: boolean) => void;
}

const getArticleName = (order: RemoteOrder, lineIndex: number): string => {
  const lines: unknown = order.lines;
  if (!Array.isArray(lines)) return `Article ${lineIndex + 1}`;
  const line = lines[lineIndex];
  if (!line || typeof line !== 'object') return `Article ${lineIndex + 1}`;
  const raw = line as Record<string, unknown>;
  const name = typeof raw.name === 'string' ? raw.name : `Article ${lineIndex + 1}`;
  const quantity = typeof raw.quantity === 'number' && raw.quantity > 1 ? `${raw.quantity} × ` : '';
  return `${quantity}${name}`;
};

/**
 * Suivi de production article par article : chaque étape (lavage, nettoyage à
 * sec, repassage, finition, contrôle qualité) est validée sur le serveur dans
 * l'ordre du circuit. Le statut global « Prête » n'est jamais posé par le
 * navigateur : il est dérivé côté serveur quand toutes les lignes sont finies.
 */
export const WorkshopLineOperationsPanel: React.FC<WorkshopLineOperationsPanelProps> = ({
  order,
  canOperate,
  onUpdated,
  onMessage,
  onError,
  onHasOperations,
}) => {
  const [operations, setOperations] = useState<RemoteOrderLineOperation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingLine, setPendingLine] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setOperations(await listOrderLineOperations(order.id));
    } catch (error: unknown) {
      setLoadError(error instanceof Error ? error.message : 'Lecture des opérations impossible.');
    } finally {
      setLoading(false);
    }
  }, [order.id, onHasOperations]);

  useEffect(() => {
    onHasOperations?.(operations.length > 0);
  }, [onHasOperations, operations.length]);

  useEffect(() => {
    void load();
  }, [load, order.updated_at]);

  const lines = useMemo(() => {
    const grouped = new Map<number, RemoteOrderLineOperation[]>();
    for (const op of operations) {
      const current = grouped.get(op.line_index) ?? [];
      current.push(op);
      grouped.set(op.line_index, current);
    }
    return [...grouped.entries()].sort(([a], [b]) => a - b);
  }, [operations]);

  const doneCount = operations.filter((op) => op.status === 'done').length;
  const allDone = operations.length > 0 && doneCount === operations.length;

  const handleComplete = async (lineIndex: number, operation: string) => {
    if (!isOrderOperationCode(operation) || pendingLine !== null) return;
    setPendingLine(lineIndex);
    setActionError(null);
    try {
      const updated = await completeOrderLineOperationRemote(
        order.id,
        lineIndex,
        operation as OrderOperationCode
      );
      setOperations((prev) =>
        prev.map((row) =>
          row.order_id === updated.order_id &&
          row.line_index === updated.line_index &&
          row.operation === updated.operation
            ? updated
            : row
        )
      );
      await onUpdated();
      const text = `${ORDER_OPERATION_LABELS[operation]} validé pour « ${getArticleName(order, lineIndex)} » dans Supabase.`;
      onMessage(text);
    } catch (error: unknown) {
      const text = error instanceof Error ? error.message : 'Validation refusée par le serveur.';
      setActionError(text);
      onError(text);
      await load();
    } finally {
      setPendingLine(null);
    }
  };

  if (loading && operations.length === 0) {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-lg bg-zinc-50 px-3 py-2.5 text-[12.5px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Chargement du circuit de production…
      </div>
    );
  }

  if (loadError) {
    return (
      <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12.5px] text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
        {loadError}
      </p>
    );
  }

  if (operations.length === 0) return null;

  return (
    <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-700 dark:bg-zinc-800/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[13px] font-black text-zinc-900 dark:text-zinc-50">
          Production par article ({doneCount}/{operations.length} étapes)
        </h4>
        {allDone && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Contrôle qualité terminé
          </span>
        )}
      </div>
      <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
        Chaque opération est validée dans l’ordre sur le serveur. « Prête » et la notification
        client ne sont émis qu’après le contrôle qualité de tous les articles.
      </p>

      <div className="mt-3 space-y-2.5">
        {lines.map(([lineIndex, steps]) => {
          const next = steps.find((step) => step.status !== 'done');
          const nextOperation = next?.operation;
          const isQc = nextOperation === 'quality_control';
          return (
            <div
              key={lineIndex}
              className="rounded-lg border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-700 dark:bg-zinc-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12.5px] font-bold text-zinc-900 dark:text-zinc-100">
                  {getArticleName(order, lineIndex)}
                </p>
                {canOperate && order.status !== 'delivered' && nextOperation && (
                  <button
                    type="button"
                    disabled={pendingLine !== null}
                    onClick={() => void handleComplete(lineIndex, nextOperation)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-bold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      isQc ? 'bg-violet-600 hover:bg-violet-700' : 'bg-blue-600 hover:bg-blue-700'
                    }`}
                  >
                    {pendingLine === lineIndex ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : isQc ? (
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Valider : {isOrderOperationCode(nextOperation) ? ORDER_OPERATION_LABELS[nextOperation] : nextOperation}
                  </button>
                )}
              </div>
              <ol className="mt-2 flex flex-wrap items-center gap-1.5">
                {steps.map((step) => {
                  const label = isOrderOperationCode(step.operation)
                    ? ORDER_OPERATION_LABELS[step.operation]
                    : step.operation;
                  const done = step.status === 'done';
                  return (
                    <li
                      key={step.id}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                        done
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400'
                      }`}
                    >
                      {done ? (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Circle className="h-3 w-3" aria-hidden="true" />
                      )}
                      {step.step_order}. {label}
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>

      {actionError && (
        <p role="alert" className="mt-2.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
          {actionError}
        </p>
      )}
    </div>
  );
};
