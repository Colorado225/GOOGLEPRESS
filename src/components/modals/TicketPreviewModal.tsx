import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { ReceiptTicket, ReceiptVariant } from '../receipt/ReceiptTicket';
import { printDocument } from '../../lib/print';
import { resolveShopDisplayName } from '../../lib/shopIdentity';
import { formatFCFA } from '../../data/demoData';
import { X, Printer, Copy, ReceiptText, User, WashingMachine } from 'lucide-react';

/**
 * Aperçu du reçu thermique 80 mm d'une commande.
 * Deux exemplaires possibles : client (avec les montants) ou fiche atelier
 * (production, sans prix). L'impression n'imprime que le ticket.
 */
export const TicketPreviewModal: React.FC = () => {
  const { previewTicket, setPreviewTicket, showToast, customers, shopSettings, workspace } =
    useApp();
  const [variant, setVariant] = useState<ReceiptVariant>('client');

  const order = previewTicket;

  // Chaque nouveau ticket s'ouvre sur l'exemplaire client.
  useEffect(() => {
    setVariant('client');
  }, [order?.id]);

  if (!order) return null;

  const customer = customers.find((c) => c.id === order.customerId) ?? null;

  const handlePrint = () => {
    printDocument('receipt');
    showToast(
      variant === 'client'
        ? 'Reçu client envoyé à l’impression'
        : 'Fiche atelier envoyée à l’impression'
    );
  };

  const handleCopyMessage = async () => {
    const balanceText =
      order.remainingBalance > 0
        ? ` Reste à payer : ${formatFCFA(order.remainingBalance)}.`
        : ' Commande soldée.';
    const message = `${resolveShopDisplayName(shopSettings, workspace)} — Bonjour ${order.customerName}, votre ticket ${order.ticketNumber} est enregistré. Retrait promis : ${order.promisedAt}.${balanceText} Merci.`;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = message;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (!copied) throw new Error('Copie impossible');
      }
      showToast(
        `Message copié pour ${order.customerPhone} — aucun SMS externe n’est envoyé par l’application.`
      );
    } catch {
      showToast('Copie impossible dans ce navigateur. Le message n’a pas été envoyé.');
    }
  };

  const variantButtonClass = (active: boolean) =>
    `flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600/30 ${
      active
        ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-2xs'
        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
    }`;

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Reçu du ticket ${order.ticketNumber}`}
    >
      <div className="bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-lg max-w-md w-full overflow-hidden animate-sheet-up flex flex-col max-h-[92vh] pb-safe">
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0 print:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        </div>
        {/* Barre de titre */}
        <div className="px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0 print:hidden">
          <p className="font-display font-bold text-[16px] text-zinc-950 dark:text-zinc-50 flex items-center gap-2 min-w-0 truncate">
            <ReceiptText className="w-4.5 h-4.5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <span>Ticket <span className="font-mono">{order.ticketNumber}</span></span>
          </p>
          <button
            type="button"
            onClick={() => setPreviewTicket(null)}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
            aria-label="Fermer l’aperçu du reçu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Choix de l'exemplaire */}
        <div className="px-4 pt-3 shrink-0 print:hidden">
          <div
            className="flex gap-1 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 rounded-xl p-1"
            role="tablist"
            aria-label="Exemplaire du reçu"
          >
            <button
              type="button"
              role="tab"
              aria-selected={variant === 'client'}
              onClick={() => setVariant('client')}
              className={variantButtonClass(variant === 'client')}
            >
              <User className="w-3.5 h-3.5" aria-hidden="true" /> Exemplaire client
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={variant === 'atelier'}
              onClick={() => setVariant('atelier')}
              className={variantButtonClass(variant === 'atelier')}
            >
              <WashingMachine className="w-3.5 h-3.5" aria-hidden="true" /> Fiche atelier
            </button>
          </div>
        </div>

        {/* Papier thermique (zone imprimable) */}
        <div className="flex-1 overflow-y-auto bg-zinc-100 dark:bg-zinc-950/60 px-4 py-5 mt-3 print:overflow-visible print:bg-transparent print:p-0 print:m-0">
          <div id="receipt-print-area">
            <ReceiptTicket order={order} variant={variant} customer={customer} />
          </div>
        </div>

        {/* Actions */}
        <div className="bg-white dark:bg-zinc-900 p-3.5 flex gap-2.5 border-t border-zinc-100 dark:border-zinc-800 shrink-0 print:hidden">
          <button
            type="button"
            onClick={handlePrint}
            className="flex-1 min-h-[46px] bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 font-semibold rounded-xl text-[13px] transition-colors flex items-center justify-center gap-1.5"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            {variant === 'client' ? 'Imprimer' : 'Imprimer la fiche'}
          </button>
          {variant === 'client' && (
            <button
              type="button"
              onClick={handleCopyMessage}
              title="Copie un message à envoyer manuellement au client. Aucun SMS externe n’est envoyé."
              className="flex-1 min-h-[46px] bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-[13px] transition-colors flex items-center justify-center gap-1.5"
            >
              <Copy className="w-4 h-4" aria-hidden="true" /> Copier message
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
