import React, { useState } from 'react';
import { LineColorSelect } from './ColorPicker';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import { calculateOrderTotals, isOrderLineExpress, resolveOrderPickupOption } from '../../lib/pricing';
import { formatPressingWeight } from '../../lib/pressing';
import { formatPromised, isValidISODate, nowDateTime, resolvePromisedDate, todayISO } from '../../lib/dates';
import { formatLogisticsSchedule } from '../../lib/logistics';
import { resolveDeliveryFeeForAddress } from '../../lib/logisticsOptions';
import { resolveShopDisplayName } from '../../lib/shopIdentity';
import { Trash2, Plus, Minus, Printer, MessageSquare, Check, ShieldAlert, Sparkles } from 'lucide-react';
import { ConfettiButton } from '../../registry/magicui/confetti';

export const OrderCartTicket: React.FC = () => {
  const {
    cartLines,
    removeCartItem,
    updateCartItemQty,
    setCartLineExpress,
    selectedCustomer,
    pickupOption,
    promisedDateISO,
    depositAmount,
    setDepositAmount,
    paymentMethod,
    setPaymentMethod,
    paymentReference,
    setPaymentReference,
    submitNewOrder,
    nextTicketNumber,
    pendingPickupTask,
    shopSettings,
    workspace,
    orderFulfillmentMethod,
    deliveryAddress,
    deliveryDateISO,
    deliveryTimeSlot,
  } = useApp();

  const wantsHomeDelivery = orderFulfillmentMethod === 'home_delivery';
  const effectivePickupOption = resolveOrderPickupOption(cartLines, pickupOption);
  const deliveryDetailsMissing =
    wantsHomeDelivery &&
    (!deliveryAddress.trim() || !isValidISODate(deliveryDateISO) || deliveryDateISO < todayISO());
  const {
    subtotal,
    expressFee,
    collectionFee,
    deliveryFee,
    discountPercent,
    discountAmount,
    total: finalTotal,
    remaining,
  } = calculateOrderTotals(cartLines, {
    pickupOption,
    loyaltyDiscountPercent: selectedCustomer?.loyaltyDiscountPercent,
    depositAmount,
    collectionFee: pendingPickupTask?.fee ?? 0,
    deliveryFee: wantsHomeDelivery ? resolveDeliveryFeeForAddress(shopSettings, deliveryAddress) : 0,
  });

  // Date/heure figées à l'ouverture du ticket (évite un affichage qui bouge à chaque rendu).
  const [ticketDateTime] = useState(() => nowDateTime());

  const [customDeposit, setCustomDeposit] = useState<string>(depositAmount.toString());

  const handleDepositChange = (valStr: string) => {
    setCustomDeposit(valStr);
    const parsed = parseInt(valStr.replace(/\D/g, ''), 10);
    setDepositAmount(isNaN(parsed) ? 0 : parsed);
  };

  const handleQuickDepositAll = () => {
    setDepositAmount(finalTotal);
    setCustomDeposit(finalTotal.toString());
  };

  const handleQuickDepositHalf = () => {
    const half = Math.round(finalTotal / 2);
    setDepositAmount(half);
    setCustomDeposit(half.toString());
  };

  const handlePayOnDelivery = () => {
    setDepositAmount(0);
    setCustomDeposit('0');
  };

  return (
    <div className="card-3d rounded-2xl overflow-hidden lg:sticky lg:top-4">
      {/* Atelier Ticket Header */}
      <div className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 flex justify-between items-center gap-3">
        <div className="min-w-0">
          <p className="font-display font-bold text-[16px] tracking-tight text-zinc-950 dark:text-zinc-50">
            Ticket <span className="font-mono">#{String(nextTicketNumber).padStart(4, '0')}</span>
          </p>
          <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
            {selectedCustomer?.name ?? 'Client à définir'} · {ticketDateTime}
          </p>
        </div>
        <span
          className={`text-[11.5px] font-semibold whitespace-nowrap shrink-0 ${
            remaining === 0 && finalTotal > 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-amber-600 dark:text-amber-400'
          }`}
        >
          {remaining === 0 && finalTotal > 0 ? 'Soldé' : 'À encaisser'}
        </span>
      </div>

      <div className="p-4 space-y-3 text-[13px]">
        {/* Cart Item Lines */}
        {cartLines.length === 0 ? (
          <div className="p-8 text-center text-zinc-400 dark:text-zinc-500 border-2 border-dashed border-zinc-200 dark:border-zinc-700 rounded-lg">
            <p className="text-[13px] font-medium text-zinc-600 dark:text-zinc-400">Le panier est vide</p>
            <p className="text-[11.5px] mt-1">Sélectionnez des vêtements dans le catalogue à gauche.</p>
          </div>
        ) : (
          <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
            {cartLines.map((line) => (
              <div
                key={line.id}
                className="flex items-center justify-between border border-zinc-200 dark:border-zinc-700 rounded-lg p-2.5 bg-zinc-50/50 dark:bg-zinc-800/50 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
              >
                <div className="flex-1 pr-2">
                  <p className="font-bold text-zinc-900 dark:text-zinc-100 leading-snug">
                    <span className="tabular-nums">
                      {line.pricingType === 'kilo'
                        ? `${formatPressingWeight(line.weightKg ?? line.quantity)} kg`
                        : line.unitLabel === 'forfait'
                          ? `${line.quantity} forfait${line.quantity > 1 ? 's' : ''}`
                          : `${line.quantity} ×`}
                    </span>{' '}
                    {line.name}{' '}
                    <span className="font-normal text-zinc-500 dark:text-zinc-400 text-[11.5px]">— {line.serviceType}</span>
                    {isOrderLineExpress(line, pickupOption) && (
                      <span className="ml-1 inline-flex rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                        Express 24h
                      </span>
                    )}
                  </p>
                  <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 truncate">
                    {line.notes || `${formatFCFA(line.unitPrice)} / ${line.unitLabel || 'pièce'}`}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <LineColorSelect line={line} />
                    <button
                      type="button"
                      onClick={() =>
                        setCartLineExpress(line.id, !isOrderLineExpress(line, pickupOption))
                      }
                      aria-pressed={isOrderLineExpress(line, pickupOption)}
                      className={`rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                        isOrderLineExpress(line, pickupOption)
                          ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200'
                          : 'border-zinc-200 bg-white text-zinc-500 hover:border-zinc-300 hover:text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                      }`}
                    >
                      {isOrderLineExpress(line, pickupOption) ? 'Express 24h ×2' : 'Passer en Express'}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center border border-zinc-200 dark:border-zinc-700 rounded-md bg-white dark:bg-zinc-900">
                    <button
                      type="button"
                      onClick={() => updateCartItemQty(line.id, -1)}
                      className="px-1.5 py-0.5 text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-l transition-colors"
                      title="Diminuer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="px-1.5 font-bold text-[12px] tabular-nums text-zinc-900 dark:text-zinc-100">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCartItemQty(line.id, 1)}
                      className="px-1.5 py-0.5 text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-r transition-colors"
                      title="Augmenter"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="text-right min-w-[70px]">
                    <p className="font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                      {formatFCFA(line.subtotal)}
                    </p>
                    <button
                      type="button"
                      onClick={() => removeCartItem(line.id)}
                      className="text-red-500 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 text-[11px] font-semibold transition-colors"
                    >
                      retirer
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Loyalty Discount Box */}
        {discountPercent > 0 && cartLines.length > 0 && (
          <div className="flex justify-between items-center border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/80 rounded-lg px-3 py-2 text-blue-900 dark:text-blue-100">
            <div>
              <p className="font-bold text-[12.5px]">Remise fidélité −{discountPercent} %</p>
              <p className="text-[11px] text-blue-700 dark:text-blue-300">Carte Gold • dès 20 dépôts</p>
            </div>
            <p className="font-bold text-blue-700 dark:text-blue-300 tabular-nums text-[13.5px]">
              −{formatFCFA(discountAmount)}
            </p>
          </div>
        )}

        {/* Financial Summary */}
        <div className="border-t border-dashed border-zinc-300 dark:border-zinc-600 pt-3 space-y-1 text-zinc-700 dark:text-zinc-300 text-[12.5px]">
          <div className="flex justify-between">
            <span>Sous-total</span>
            <span className="font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">{formatFCFA(subtotal)}</span>
          </div>
          {expressFee > 0 && (
            <div className="flex justify-between text-amber-800 dark:text-amber-200">
              <span>Supplément Express 24h — lignes sélectionnées (×2)</span>
              <span className="font-semibold tabular-nums">+{formatFCFA(expressFee)}</span>
            </div>
          )}
          {pendingPickupTask && (
            <div className="flex justify-between text-emerald-700 dark:text-emerald-300">
              <span>Ramassage à domicile</span>
              <span className="font-semibold tabular-nums">
                {collectionFee > 0 ? `+${formatFCFA(collectionFee)}` : 'Offert'}
              </span>
            </div>
          )}
          {wantsHomeDelivery && (
            <div className="flex justify-between text-blue-700 dark:text-blue-300">
              <span>Livraison à domicile</span>
              <span className="font-semibold tabular-nums">
                {deliveryFee > 0 ? `+${formatFCFA(deliveryFee)}` : 'Offerte'}
              </span>
            </div>
          )}
          {discountAmount > 0 && (
            <div className="flex justify-between text-blue-700 dark:text-blue-300">
              <span>Remise</span>
              <span className="font-semibold tabular-nums">−{formatFCFA(discountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between text-[18px] font-black text-zinc-950 dark:text-zinc-50 pt-1 border-t border-zinc-200 dark:border-zinc-700">
            <span>Total</span>
            <span className="tabular-nums">{formatFCFA(finalTotal)}</span>
          </div>
        </div>

        {/* Acompte reçu payment block */}
        <div className="pt-1">
          <div className="flex justify-between items-center mb-1.5">
            <p className="font-bold text-[11.5px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              Acompte reçu
            </p>
            <div className="flex gap-1">
              {wantsHomeDelivery && (
                <button
                  type="button"
                  onClick={handlePayOnDelivery}
                  className="text-[10.5px] text-purple-700 dark:text-purple-300 hover:text-purple-900 dark:hover:text-purple-100 bg-purple-50 dark:bg-purple-950 hover:bg-purple-100 dark:hover:bg-purple-900 px-1.5 py-0.5 rounded font-semibold"
                >
                  À la livraison
                </button>
              )}
              <button
                type="button"
                onClick={handleQuickDepositHalf}
                className="text-[10.5px] text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-zinc-50 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 px-1.5 py-0.5 rounded"
              >
                50%
              </button>
              <button
                type="button"
                onClick={handleQuickDepositAll}
                className="text-[10.5px] text-blue-700 dark:text-blue-300 hover:text-blue-900 dark:hover:text-blue-100 bg-blue-50 dark:bg-blue-950 hover:bg-blue-100 dark:hover:bg-blue-900 px-1.5 py-0.5 rounded font-semibold"
              >
                100% (Soldé)
              </button>
            </div>
          </div>

          {/* Payment Method Selector */}
          <div className="grid grid-cols-3 gap-1.5 font-semibold text-[12.5px] mb-2.5">
            <button
              type="button"
              onClick={() => setPaymentMethod('especes')}
              className={`min-h-[42px] rounded-xl border transition-colors ${
                paymentMethod === 'especes'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
              }`}
            >
              Espèces
            </button>
            <button
              type="button"
              onClick={() => setPaymentMethod('wave')}
              className={`min-h-[42px] rounded-xl border transition-colors flex items-center justify-center ${
                paymentMethod === 'wave'
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
              }`}
            >
              Wave
            </button>
            <button
              type="button"
              onClick={() => setPaymentMethod('momo')}
              className={`min-h-[42px] rounded-xl border transition-colors ${
                paymentMethod === 'momo' || paymentMethod === 'om'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
              }`}
            >
              MTN / Orange
            </button>
          </div>

          {/* Deposit input + Reste */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type="number"
                aria-label="Acompte perçu"
                value={customDeposit}
                onChange={(e) => handleDepositChange(e.target.value)}
                className="pos-field pr-[74px] text-[15px] font-bold"
                placeholder="Montant FCFA"
              />
              <span className="pos-field-affix">
                FCFA
              </span>
            </div>
            <div className="text-[12px] text-zinc-500 dark:text-zinc-400 self-center shrink-0 text-right">
              <span>{wantsHomeDelivery ? 'À la livraison :' : 'Reste :'}</span>
              <br />
              <b className={`text-[15px] tabular-nums ${remaining > 0 ? 'text-black dark:text-zinc-50' : 'text-emerald-600 dark:text-emerald-400'}`}>
                {formatFCFA(remaining)}
              </b>
            </div>
          </div>
        </div>

        {paymentMethod !== 'especes' && depositAmount > 0 && (
          <div>
            <input
              type="text"
              aria-label="Référence du paiement mobile money"
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value.slice(0, 160))}
              placeholder="Référence mobile money vérifiée"
              className="pos-field text-[13px]"
              autoComplete="off"
            />
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              Référence du paiement vérifiée sur votre terminal (obligatoire en espace réel).
            </p>
          </div>
        )}

        {deliveryDetailsMissing && (
          <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 px-2.5 py-2 text-[11.5px] font-medium text-amber-800 dark:text-amber-200">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Complétez l’adresse et une date de livraison valide dans l’onglet « Retrait &amp; livraison ».
          </p>
        )}

        {/* Validation CTA Button with Confetti */}
        <ConfettiButton
          type="button"
          onClick={() => { void submitNewOrder(); }}
          disabled={cartLines.length === 0 || deliveryDetailsMissing}
          options={{
            particleCount: 80,
            spread: 70,
            colors: ['#2563EB', '#0D9488', '#F59E0B', '#10B981'],
          }}
          className={`w-full min-h-[48px] font-semibold rounded-xl py-3 text-[14.5px] transition-colors flex items-center justify-center gap-2 cursor-pointer ${
            cartLines.length === 0 || deliveryDetailsMissing
              ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 cursor-not-allowed'
              : 'bg-blue-600 hover:bg-blue-700 text-white active:scale-[0.99]'
          }`}
        >
          <Check className="w-4 h-4" />
          <span>Valider la réception</span>
        </ConfettiButton>

        {/* Message client à copier manuellement après validation */}
        <p className="text-center text-[11.5px] text-zinc-500 dark:text-zinc-400 leading-relaxed bg-zinc-50 dark:bg-zinc-800 p-2 rounded-md border border-zinc-200 dark:border-zinc-700">
          Message à copier après validation : « Merci {selectedCustomer?.name?.split(' ')[0] ?? 'cher client'} ! Ticket TK-{nextTicketNumber} : {formatFCFA(finalTotal)}.{' '}
          {wantsHomeDelivery
            ? `Livraison ${formatLogisticsSchedule(deliveryDateISO, deliveryTimeSlot).toLowerCase()}`
            : `Retrait ${formatPromised(resolvePromisedDate(effectivePickupOption, promisedDateISO)).toLowerCase()}`}
          . {resolveShopDisplayName(shopSettings, workspace)} »
        </p>
      </div>
    </div>
  );
};
