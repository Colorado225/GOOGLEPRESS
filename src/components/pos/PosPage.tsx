import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { resolveShopDisplayName } from '../../lib/shopIdentity';
import { OrderStepperHeader } from './OrderStepperHeader';
import { Step1ClientAndDates } from './Step1ClientAndDates';
import { Step2ArticlesAndServices } from './Step2ArticlesAndServices';
import { Step3LogisticsAndNotes } from './Step3LogisticsAndNotes';
import { Step3SummaryAndConfirm } from './Step3SummaryAndConfirm';
import { CustomerSection } from './CustomerSection';
import { ClothingCatalogSection } from './ClothingCatalogSection';
import { PickupOptionsSection } from './PickupOptionsSection';
import { LogisticsOptionsSection, PendingPickupBanner } from './LogisticsOptionsSection';
import { PromoBanner } from './PromoBanner';
import { OrderCartTicket } from './OrderCartTicket';
import { MobileCartSummarySheet } from './MobileCartSummarySheet';
import { Tabs } from '../common/Tabs';
import { RotateCcw, Eye, ArrowLeft, LayoutGrid, Layers, Shirt, Waves, User, Clock } from 'lucide-react';

export const PosPage: React.FC = () => {
  const {
    orderStep,
    nextTicketNumber,
    clearCart,
    setPreviewTicket,
    orders,
    setActiveScreen,
    cartLines,
    workspace,
    shopSettings,
  } = useApp();

  // Mode: 'stepper' (new multi-step flow) or 'classic' (single-view all-in-one POS)
  const [viewMode, setViewMode] = useState<'stepper' | 'classic'>('stepper');
  // Vue directe : saisie découpée en onglets, dans l'ordre du workflow comptoir
  const [classicTab, setClassicTab] = useState<'client' | 'articles' | 'retrait'>('client');

  const handlePreviewCurrent = () => {
    if (orders.length > 0) {
      setPreviewTicket(orders[0]);
    }
  };

  return (
    <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 sm:py-6">
      {/* En-tête POS mobile-first */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
        <div className="flex items-start gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setActiveScreen('dashboard')}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0 mt-0.5"
            title="Retour au tableau de bord (F1)"
            aria-label="Retour au tableau de bord"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-[24px] sm:text-[26px] font-bold tracking-tight leading-tight text-zinc-950 dark:text-zinc-50 truncate">
              Nouvelle commande
            </h1>
            <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              <span>Ticket </span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                #{String(nextTicketNumber).padStart(4, '0')}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="bg-zinc-100 dark:bg-zinc-800 p-1 rounded-xl border border-zinc-200/80 dark:border-zinc-700 flex items-center text-[12.5px] font-semibold">
            <button
              type="button"
              onClick={() => setViewMode('stepper')}
              className={`min-h-[36px] px-3 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                viewMode === 'stepper'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-2xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
              title="Parcours guidé en 4 étapes"
            >
              <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Guidé</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('classic')}
              className={`min-h-[36px] px-3 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                viewMode === 'classic'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-2xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
              title="Vue directe tout-en-un"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Direct</span>
            </button>
          </div>

          <button
            type="button"
            onClick={clearCart}
            className="min-h-[40px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 px-3 text-[13px] font-semibold rounded-xl flex items-center gap-1.5"
            title="Vider le panier"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Vider</span>
          </button>

          <button
            type="button"
            onClick={handlePreviewCurrent}
            className="min-h-[40px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 px-3 text-[13px] font-semibold rounded-xl flex items-center gap-1.5"
            title="Aperçu du dernier ticket généré"
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Ticket</span>
          </button>
        </div>
      </div>

      <PendingPickupBanner />

      {/* Main Content Area */}
      {viewMode === 'stepper' ? (
        <div className="mx-auto max-w-[1600px] space-y-4">
          <OrderStepperHeader />

          {/* 1. Client et grille tarifaire */}
          {orderStep === 1 && <Step1ClientAndDates />}

          {/* 2. Articles, prestations et panier persistant */}
          {orderStep === 2 && <Step2ArticlesAndServices />}

          {/* 3. Date promise, restitution et consignes atelier */}
          {orderStep === 3 && <Step3LogisticsAndNotes />}

          {/* 4. Contrôle, encaissement et édition du ticket */}
          {orderStep === 4 && <Step3SummaryAndConfirm />}
        </div>
      ) : (
        /* Classic Single-View POS */
        <div className={classicTab === 'articles' ? 'pb-24 lg:pb-0' : ''}>
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
            {/* Colonne de saisie en onglets : Client -> Articles -> Retrait.
                Les sections restent montées (masquées en CSS) pour conserver leur état de saisie
                pendant la navigation entre onglets ; le panier à droite reste toujours visible. */}
            <div className="lg:col-span-3 space-y-3">
              <Tabs
                ariaLabel="Sections de la réception comptoir"
                activeId={classicTab}
                onChange={setClassicTab}
                tabs={[
                  { id: 'client', label: 'Client', icon: <User className="w-4 h-4" aria-hidden="true" /> },
                  {
                    id: 'articles',
                    label: 'Articles',
                    icon: <Shirt className="w-4 h-4" aria-hidden="true" />,
                    badge: cartLines.length > 0 ? cartLines.length : undefined,
                  },
                  { id: 'retrait', label: 'Retrait & livraison', icon: <Clock className="w-4 h-4" aria-hidden="true" /> },
                ]}
              />
              <div className={classicTab === 'client' ? '' : 'hidden'}>
                <CustomerSection />
              </div>
              <div className={classicTab === 'articles' ? 'space-y-3' : 'hidden'}>
                <ClothingCatalogSection />
                <PromoBanner
                  brandName={resolveShopDisplayName(shopSettings, workspace)}
                  logoDataUrl={shopSettings.logoDataUrl}
                />
              </div>
              <div className={classicTab === 'retrait' ? 'space-y-3' : 'hidden'}>
                <PickupOptionsSection />
                <LogisticsOptionsSection />
              </div>
            </div>

            {/* Right Col (Ticket / Cart) */}
            <div className="lg:col-span-2">
              <OrderCartTicket />
            </div>
          </div>

          {classicTab === 'articles' && (
            <MobileCartSummarySheet
              onContinue={() => setClassicTab('retrait')}
              continueLabel="Continuer — Retrait & livraison"
            />
          )}
        </div>
      )}
    </div>
  );
};
