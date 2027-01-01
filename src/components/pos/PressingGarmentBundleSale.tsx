import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Minus, Plus, Shirt, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import { getGarmentCatalog } from '../../lib/garmentCatalog';
import {
  MAX_PRESSING_BUNDLE_GARMENTS,
  formatGarmentCount,
  quotePressingGarmentBundle,
} from '../../lib/pressing';
import {
  EXPRESS_SURCHARGE_PERCENT,
  calculateExpressSurcharge,
  calculateExpressTotal,
} from '../../lib/pricing';
import type { ClothingItem, PressingServiceType } from '../../types';

interface PressingGarmentBundleSaleProps {
  service: PressingServiceType;
  isExpress: boolean;
}

interface BreakdownEntry {
  item: ClothingItem;
  quantity: number;
}

const controlClass =
  'h-10 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-[13px] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 transition-colors focus:outline-none focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25';

/**
 * Comptoir de vente pour un forfait Pressing au nombre de vêtements
 * (ex. 20 vêtements = 2 000 FCFA, tout type de vêtement).
 */
export const PressingGarmentBundleSale: React.FC<PressingGarmentBundleSaleProps> = ({
  service,
  isExpress,
}) => {
  const { addCartItem, shopSettings, showToast } = useApp();
  const tiers = useMemo(
    () => [...(service.garmentTiers ?? [])].sort((a, b) => a.garments - b.garments),
    [service.garmentTiers]
  );

  const catalog = useMemo(
    () =>
      getGarmentCatalog(shopSettings).filter(
        (item) => item.serviceCategory === 'pressing' || item.serviceCategory === 'both'
      ),
    [shopSettings]
  );

  const defaultCount = tiers[0]?.garments ?? 1;
  const [countInput, setCountInput] = useState(String(defaultCount));
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [selectedGarmentId, setSelectedGarmentId] = useState<string>(() => catalog[0]?.id ?? '');
  const [addQty, setAddQty] = useState('1');
  const [breakdown, setBreakdown] = useState<BreakdownEntry[]>([]);

  useEffect(() => {
    setCountInput(String(tiers[0]?.garments ?? 1));
    setBreakdown([]);
    setShowBreakdown(false);
  }, [service.id, tiers]);

  const numericCount = useMemo(() => {
    const parsed = Math.round(Number(countInput));
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.min(MAX_PRESSING_BUNDLE_GARMENTS, parsed);
  }, [countInput]);

  const breakdownTotal = useMemo(
    () => breakdown.reduce((sum, entry) => sum + entry.quantity, 0),
    [breakdown]
  );

  const effectiveCount = breakdownTotal > 0 ? Math.max(numericCount, breakdownTotal) : numericCount;

  const result = useMemo(
    () =>
      effectiveCount > 0
        ? quotePressingGarmentBundle(service, effectiveCount)
        : { quote: null, error: null },
    [service, effectiveCount]
  );

  const adjustCount = (delta: number) => {
    const next = Math.max(1, Math.min(MAX_PRESSING_BUNDLE_GARMENTS, (numericCount || 0) + delta));
    setCountInput(String(next));
  };

  const addBreakdownItem = () => {
    const item = catalog.find((entry) => entry.id === selectedGarmentId) ?? catalog[0];
    const qty = Math.max(1, Math.round(Number(addQty) || 1));
    if (!item) return;
    setBreakdown((current) => {
      const existing = current.find((entry) => entry.item.id === item.id);
      if (existing) {
        return current.map((entry) =>
          entry.item.id === item.id ? { ...entry, quantity: entry.quantity + qty } : entry
        );
      }
      return [...current, { item, quantity: qty }];
    });
    const nextTotal = breakdownTotal + qty;
    if (nextTotal > numericCount) {
      setCountInput(String(nextTotal));
    }
    setAddQty('1');
  };

  const updateBreakdownQty = (itemId: string, delta: number) => {
    setBreakdown((current) =>
      current
        .map((entry) =>
          entry.item.id === itemId ? { ...entry, quantity: entry.quantity + delta } : entry
        )
        .filter((entry) => entry.quantity > 0)
    );
  };

  const removeBreakdownItem = (itemId: string) => {
    setBreakdown((current) => current.filter((entry) => entry.item.id !== itemId));
  };

  const handleAddToCart = () => {
    if (!result.quote) {
      showToast(result.error ?? 'Indiquez un nombre de vêtements valide.');
      return;
    }
    const breakdownNote =
      breakdown.length > 0
        ? breakdown.map((entry) => `${entry.quantity} ${entry.item.name}`).join(', ')
        : undefined;

    for (const block of result.quote.blocks) {
      const itemWithDetail =
        breakdownNote && block.kind === 'forfait'
          ? { ...block.item, description: `${service.label} · ${breakdownNote}` }
          : block.item;
      addCartItem(
        itemWithDetail,
        service.label,
        block.quantity,
        undefined,
        {
          isExpress,
          garments: block.garments,
          pricingBasis: block.kind === 'forfait' ? 'forfait' : 'per_garment',
        }
      );
    }
    setCountInput(String(tiers[0]?.garments ?? 1));
    setBreakdown([]);
    setShowBreakdown(false);
  };

  const remainingToDetail = Math.max(0, effectiveCount - breakdownTotal);

  return (
    <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
      {/* En-tête épuré */}
      <div className="flex flex-col gap-3 border-b border-zinc-100 dark:border-zinc-800 p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
            Forfait au nombre de vêtements
          </p>
          <h3 className="mt-0.5 text-[16px] font-bold text-zinc-950 dark:text-zinc-50">
            {service.label}
          </h3>
          <p className="mt-1 text-[12.5px] text-zinc-500 dark:text-zinc-400">
            Tout type de vêtement accepté. La combinaison de paliers la moins chère est calculée automatiquement.
          </p>
        </div>
        {service.extraGarmentPrice !== undefined && service.extraGarmentPrice > 0 && (
          <p className="shrink-0 text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            Pièce sup. · <span className="font-semibold text-zinc-800 dark:text-zinc-200">{formatFCFA(service.extraGarmentPrice)}</span>
          </p>
        )}
      </div>

      <div className="p-5 space-y-5">
        {/* Sélection rapide par palier */}
        {tiers.length > 0 && (
          <div>
            <p className="mb-2 text-[12px] font-semibold text-zinc-700 dark:text-zinc-300">
              Paliers disponibles
            </p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {tiers.map((tier) => {
                const active = effectiveCount === tier.garments;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setCountInput(String(tier.garments))}
                    className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      active
                        ? 'border-blue-600 bg-blue-50/70 text-blue-900 dark:border-blue-500 dark:bg-blue-950/35 dark:text-blue-100'
                        : 'border-zinc-200 bg-white text-zinc-900 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800/70'
                    }`}
                  >
                    <span className="block text-[13px] font-bold tabular-nums">
                      {formatGarmentCount(tier.garments)}
                    </span>
                    <span className="mt-0.5 block text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {formatFCFA(tier.price)} · {formatFCFA(Math.round(tier.price / tier.garments))}/pce
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Saisie du nombre total */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div>
            <label
              htmlFor="bundle-garment-count"
              className="block text-[12px] font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5"
            >
              Nombre total de vêtements confiés
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Retirer un vêtement"
                onClick={() => adjustCount(-1)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <input
                id="bundle-garment-count"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_PRESSING_BUNDLE_GARMENTS}
                step={1}
                value={countInput}
                onChange={(event) => setCountInput(event.target.value)}
                className={`${controlClass} text-center text-[15px] font-bold tabular-nums`}
              />
              <button
                type="button"
                aria-label="Ajouter un vêtement"
                onClick={() => adjustCount(1)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleAddToCart}
            disabled={!result.quote}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Ajouter au panier</span>
          </button>
        </div>

        {/* Détail facultatif par type de vêtement */}
        <div className="border-t border-zinc-100 dark:border-zinc-800 pt-4">
          <button
            type="button"
            onClick={() => setShowBreakdown((open) => !open)}
            className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
          >
            <Shirt className="h-4 w-4" aria-hidden="true" />
            <span>
              Détailler les vêtements déposés (facultatif)
              {breakdownTotal > 0 ? ` · ${breakdownTotal} / ${effectiveCount} répartis` : ''}
            </span>
            {showBreakdown ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          {showBreakdown && (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_88px_auto] sm:items-end">
                <div>
                  <label
                    htmlFor="bundle-garment-select"
                    className="block text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Type de vêtement
                  </label>
                  <select
                    id="bundle-garment-select"
                    value={selectedGarmentId}
                    onChange={(event) => setSelectedGarmentId(event.target.value)}
                    className={controlClass}
                  >
                    {catalog.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="bundle-garment-qty"
                    className="block text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                  >
                    Quantité
                  </label>
                  <input
                    id="bundle-garment-qty"
                    type="number"
                    min={1}
                    max={MAX_PRESSING_BUNDLE_GARMENTS}
                    value={addQty}
                    onChange={(event) => setAddQty(event.target.value)}
                    className={`${controlClass} text-center tabular-nums`}
                  />
                </div>
                <button
                  type="button"
                  onClick={addBreakdownItem}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 text-[13px] font-semibold text-zinc-700 dark:text-zinc-200 whitespace-nowrap hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Ajouter</span>
                </button>
              </div>

              {breakdown.length > 0 && (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border-t border-zinc-100 dark:border-zinc-800">
                  {breakdown.map((entry) => (
                    <div
                      key={entry.item.id}
                      className="flex items-center justify-between gap-3 py-2 text-[13px]"
                    >
                      <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                        {entry.item.name}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center rounded-lg border border-zinc-200 dark:border-zinc-700">
                          <button
                            type="button"
                            aria-label={`Diminuer ${entry.item.name}`}
                            onClick={() => updateBreakdownQty(entry.item.id, -1)}
                            className="px-2 py-1 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-l-lg"
                          >
                            <Minus className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <span className="min-w-[28px] text-center text-[12.5px] font-semibold tabular-nums">
                            {entry.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Augmenter ${entry.item.name}`}
                            onClick={() => updateBreakdownQty(entry.item.id, 1)}
                            className="px-2 py-1 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-r-lg"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                        <button
                          type="button"
                          aria-label={`Retirer ${entry.item.name}`}
                          onClick={() => removeBreakdownItem(entry.item.id)}
                          className="p-1.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {remainingToDetail > 0 && (
                    <p className="pt-2 text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {remainingToDetail} vêtement{remainingToDetail > 1 ? 's' : ''} restant{remainingToDetail > 1 ? 's' : ''} à préciser (facultatif).
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Erreur */}
        {effectiveCount > 0 && result.error && (
          <p
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {result.error}
          </p>
        )}

        {/* Devis en direct */}
        {result.quote && (
          <div
            aria-live="polite"
            className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-950/40 p-4 space-y-2 text-[13px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                Calcul pour {formatGarmentCount(result.quote.garments)}
              </span>
              <span className="text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                {formatFCFA(result.quote.averagePerGarment)} / vêt. en moy.
              </span>
            </div>
            <div className="space-y-1.5 pt-1">
              {result.quote.blocks.map((block) => (
                <div
                  key={block.tierId ?? block.kind}
                  className="flex items-center justify-between gap-3 text-zinc-600 dark:text-zinc-300"
                >
                  <span>
                    {block.kind === 'forfait'
                      ? `${block.quantity} forfait${block.quantity > 1 ? 's' : ''} de ${formatGarmentCount(block.garmentsPerUnit)}`
                      : `${formatGarmentCount(block.quantity)} supp. × ${formatFCFA(block.unitPrice)}`}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatFCFA(block.subtotal)}
                  </span>
                </div>
              ))}
            </div>
            <div className="space-y-1.5 border-t border-zinc-200 dark:border-zinc-700 pt-2.5">
              {isExpress && (
                <>
                  <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-300">
                    <span>Sous-total normal</span>
                    <span className="font-semibold tabular-nums">
                      {formatFCFA(result.quote.total)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-amber-700 dark:text-amber-300">
                    <span>Majoration Express 24h (+{EXPRESS_SURCHARGE_PERCENT} %)</span>
                    <span className="font-semibold tabular-nums">
                      +{formatFCFA(calculateExpressSurcharge(result.quote.total))}
                    </span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between font-bold text-zinc-950 dark:text-zinc-50">
                <span>{isExpress ? 'Total avec Express 24h' : 'Total normal'}</span>
                <span className="text-[15px] tabular-nums">
                  {formatFCFA(
                    isExpress ? calculateExpressTotal(result.quote.total) : result.quote.total
                  )}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
