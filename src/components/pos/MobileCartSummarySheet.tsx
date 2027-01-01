import React, { useMemo, useState } from 'react';
import { ChevronUp, Minus, Plus, ShoppingBag, Trash2, X, Zap } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import {
  formatCategoryGroupCount,
  groupCartLinesByCategory,
} from '../../lib/cartGrouping';
import { formatPressingWeight } from '../../lib/pressing';
import {
  EXPRESS_SURCHARGE_PERCENT,
  calculateExpressTotal,
  calculateOrderTotals,
  isOrderLineExpress,
} from '../../lib/pricing';
import { resolveDeliveryFeeForAddress } from '../../lib/logisticsOptions';

interface MobileCartSummarySheetProps {
  /** Action principale optionnelle dans le pied du tiroir (ex. étape suivante). */
  onContinue?: () => void;
  continueLabel?: string;
}

/**
 * Récapitulatif flottant mobile des articles sélectionnés, regroupés par
 * catégorie (Hommes, Femmes, Linge maison, Forfaits, Au poids, Blanchisserie).
 * Visible uniquement sous `lg` où la colonne panier passe sous le catalogue.
 */
export const MobileCartSummarySheet: React.FC<MobileCartSummarySheetProps> = ({
  onContinue,
  continueLabel = 'Continuer',
}) => {
  const {
    cartLines,
    selectedServiceCategory,
    selectedCustomer,
    pickupOption,
    pendingPickupTask,
    shopSettings,
    orderFulfillmentMethod,
    deliveryAddress,
    updateCartItemQty,
    removeCartItem,
    setCartLineExpress,
  } = useApp();

  const [isOpen, setIsOpen] = useState(false);

  const isPressing = selectedServiceCategory === 'pressing';
  const wantsHomeDelivery = orderFulfillmentMethod === 'home_delivery';

  const groups = useMemo(
    () => groupCartLinesByCategory(cartLines, shopSettings, pickupOption),
    [cartLines, shopSettings, pickupOption]
  );

  const { subtotal, expressFee, discountPercent, discountAmount, total } = useMemo(
    () =>
      calculateOrderTotals(cartLines, {
        pickupOption,
        loyaltyDiscountPercent: selectedCustomer?.loyaltyDiscountPercent,
        collectionFee: pendingPickupTask?.fee ?? 0,
        deliveryFee: wantsHomeDelivery ? resolveDeliveryFeeForAddress(shopSettings, deliveryAddress) : 0,
      }),
    [
      cartLines,
      pickupOption,
      selectedCustomer?.loyaltyDiscountPercent,
      pendingPickupTask?.fee,
      wantsHomeDelivery,
      shopSettings,
      deliveryAddress,
    ]
  );

  const expressLineCount = useMemo(
    () => cartLines.filter((line) => isOrderLineExpress(line, pickupOption)).length,
    [cartLines, pickupOption]
  );

  if (cartLines.length === 0) return null;

  const compactCategoryLine = groups
    .map((group) => `${group.label} (${formatCategoryGroupCount(group)})`)
    .join(' · ');

  const accentBtn = isPressing
    ? 'bg-blue-600 hover:bg-blue-700 focus-visible:ring-blue-600'
    : 'bg-blue-600 hover:bg-blue-700 focus-visible:ring-blue-600';
  const accentText = isPressing
    ? 'text-blue-600 dark:text-blue-400'
    : 'text-blue-600 dark:text-blue-400';

  return (
    <>
      {/* Barre flottante compacte au-dessus de la navigation mobile */}
      <div className="lg:hidden fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom,0px))] md:bottom-0 z-30 border-t border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md shadow-[0_-6px_24px_rgba(0,0,0,0.08)]">
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-expanded={isOpen}
          aria-controls="mobile-cart-summary-sheet"
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[12.5px] font-bold text-zinc-950 dark:text-zinc-50">
              <ShoppingBag className={`h-3.5 w-3.5 shrink-0 ${accentText}`} aria-hidden="true" />
              <span className="tabular-nums">
                {cartLines.length} référence{cartLines.length > 1 ? 's' : ''}
              </span>
              {expressLineCount > 0 && (
                <span className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
                  <span className="text-zinc-300 dark:text-zinc-600" aria-hidden="true">·</span>
                  <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {expressLineCount} Express
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-[11.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {compactCategoryLine}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="text-right">
              <span className="block text-[14.5px] font-black leading-none text-zinc-950 dark:text-zinc-50 tabular-nums">
                {formatFCFA(total)}
              </span>
              <span className={`mt-1 block text-[11px] font-semibold leading-none ${accentText}`}>
                Détails
              </span>
            </div>
            <ChevronUp className="h-4 w-4 text-zinc-400" aria-hidden="true" />
          </div>
        </button>
      </div>

      {/* Tiroir détaillé par catégorie */}
      {isOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end bg-zinc-950/45 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-cart-summary-title"
          id="mobile-cart-summary-sheet"
        >
          <button
            type="button"
            aria-label="Fermer le récapitulatif"
            onClick={() => setIsOpen(false)}
            className="flex-1 cursor-default"
          />

          <div className="flex max-h-[82vh] flex-col overflow-hidden rounded-t-2xl border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl pb-safe animate-sheet-up">
            {/* Poignée visuelle */}
            <div className="flex justify-center pt-2.5 pb-1" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-zinc-200 dark:bg-zinc-700" />
            </div>

            {/* En-tête */}
            <div className="flex items-center justify-between gap-3 border-b border-zinc-100 dark:border-zinc-800 px-4 py-3">
              <div className="min-w-0">
                <h2
                  id="mobile-cart-summary-title"
                  className="text-[15px] font-bold text-zinc-950 dark:text-zinc-50"
                >
                  Récapitulatif par catégorie
                </h2>
                <p className="text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {cartLines.length} référence{cartLines.length > 1 ? 's' : ''} · {groups.length}{' '}
                  catégorie{groups.length > 1 ? 's' : ''}
                  {expressLineCount > 0 ? ` · ${expressLineCount} Express` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Fermer"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Liste groupée par catégorie */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-5">
              {groups.map((group) => (
                <section key={group.id} className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-1.5">
                    <div className="min-w-0">
                      <h3 className="text-[12.5px] font-bold uppercase tracking-wide text-zinc-800 dark:text-zinc-200">
                        {group.label}
                      </h3>
                      <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {formatCategoryGroupCount(group)}
                        {group.expressLineCount > 0
                          ? ` · ${group.expressLineCount} Express`
                          : ''}
                      </p>
                    </div>
                    <span className="shrink-0 text-[13px] font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                      {formatFCFA(group.totalWithExpress)}
                    </span>
                  </div>

                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {group.lines.map((line) => {
                      const lineIsExpress = isOrderLineExpress(line, pickupOption);
                      const lineTotal = lineIsExpress
                        ? calculateExpressTotal(line.subtotal)
                        : line.subtotal;
                      const qtyText =
                        line.pricingType === 'kilo'
                          ? `${formatPressingWeight(line.weightKg ?? line.quantity)} kg`
                          : line.unitLabel === 'forfait'
                            ? `${line.quantity} forfait${line.quantity > 1 ? 's' : ''}${
                                line.garments ? ` · ${line.garments} vêt.` : ''
                              }`
                            : `${line.quantity} ×`;

                      return (
                        <div key={line.id} className="py-2.5 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">
                                <span className="tabular-nums text-zinc-500 dark:text-zinc-400 font-medium">
                                  {qtyText}{' '}
                                </span>
                                {line.name}
                              </p>
                              <p className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                                {line.serviceType}
                                {line.color ? ` · ${line.color}` : ''}
                                {line.unitLabel === 'forfait' && line.weightKg !== undefined
                                  ? ` · ${formatPressingWeight(line.weightKg)} kg`
                                  : ''}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p
                                className={`text-[13px] font-bold tabular-nums ${
                                  lineIsExpress
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-zinc-900 dark:text-zinc-100'
                                }`}
                              >
                                {formatFCFA(lineTotal)}
                              </p>
                              {lineIsExpress && (
                                <p className="text-[10.5px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                                  normal {formatFCFA(line.subtotal)}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setCartLineExpress(line.id, !lineIsExpress)}
                              aria-pressed={lineIsExpress}
                              className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors ${
                                lineIsExpress
                                  ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200'
                                  : 'border-zinc-200 bg-white text-zinc-500 hover:text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400'
                              }`}
                            >
                              {lineIsExpress && <Zap className="h-3 w-3" aria-hidden="true" />}
                              <span>
                                {lineIsExpress
                                  ? `Express +${EXPRESS_SURCHARGE_PERCENT} %`
                                  : 'Normal · Passer en Express'}
                              </span>
                            </button>

                            <div className="flex items-center gap-1.5">
                              <div className="flex items-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800">
                                <button
                                  type="button"
                                  aria-label={`Diminuer ${line.name}`}
                                  onClick={() => updateCartItemQty(line.id, -1)}
                                  className="px-2 py-1 text-zinc-600 dark:text-zinc-300"
                                >
                                  <Minus className="h-3 w-3" aria-hidden="true" />
                                </button>
                                <span className="min-w-[24px] text-center text-[12px] font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                                  {line.quantity}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Augmenter ${line.name}`}
                                  onClick={() => updateCartItemQty(line.id, 1)}
                                  className="px-2 py-1 text-zinc-600 dark:text-zinc-300"
                                >
                                  <Plus className="h-3 w-3" aria-hidden="true" />
                                </button>
                              </div>
                              <button
                                type="button"
                                aria-label={`Retirer ${line.name}`}
                                onClick={() => removeCartItem(line.id)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>

            {/* Pied financier + action */}
            <div className="border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-950/50 px-4 py-3.5 space-y-2.5">
              <div className="space-y-1 text-[12.5px]">
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>Sous-total normal</span>
                  <span className="font-semibold tabular-nums">{formatFCFA(subtotal)}</span>
                </div>
                {expressFee > 0 && (
                  <div className="flex justify-between text-amber-700 dark:text-amber-300">
                    <span>Majoration Express 24h (+{EXPRESS_SURCHARGE_PERCENT} %)</span>
                    <span className="font-semibold tabular-nums">+{formatFCFA(expressFee)}</span>
                  </div>
                )}
                {discountAmount > 0 && discountPercent > 0 && (
                  <div className="flex justify-between text-blue-700 dark:text-blue-300">
                    <span>Remise fidélité (−{discountPercent}%)</span>
                    <span className="font-semibold tabular-nums">−{formatFCFA(discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-zinc-200 dark:border-zinc-700 pt-1.5 text-[15px] font-black text-zinc-950 dark:text-zinc-50">
                  <span>Total estimé</span>
                  <span className="tabular-nums">{formatFCFA(total)}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onContinue?.();
                }}
                className={`flex h-11 w-full items-center justify-center rounded-xl text-[13.5px] font-bold text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${accentBtn}`}
              >
                {onContinue ? continueLabel : 'Fermer le récapitulatif'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
