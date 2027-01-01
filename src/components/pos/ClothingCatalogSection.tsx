import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import { getGarmentCatalog } from '../../lib/garmentCatalog';
import {
  EXPRESS_SURCHARGE_PERCENT,
  calculateExpressTotal,
} from '../../lib/pricing';
import { getPressingPricingMode, resolvePressingPrice } from '../../lib/pressing';
import { ClothingItem } from '../../types';
import { CurrentColorSelector } from './ColorPicker';
import { Reveal } from '../common/Reveal';
import { SegmentedControl } from '../common/SegmentedControl';
import { BlanchisserieCounter } from './BlanchisserieCounter';
import { PressingGarmentBundleSale } from './PressingGarmentBundleSale';
import { PressingWeightServiceSale } from './PressingWeightServiceSale';

export const ClothingCatalogSection: React.FC = () => {
  const {
    addCartItem,
    cartLines,
    selectedServiceFilter,
    setSelectedServiceFilter,
    selectedServiceCategory,
    shopSettings,
    pickupOption,
  } = useApp();
  const [selectedCategory, setSelectedCategory] = useState<'all' | 'men' | 'women' | 'home'>('all');
  const [nextItemExpress, setNextItemExpress] = useState(pickupOption === 'express');

  // Prestations réglées dans Paramètres → Prestations (Express 24h est un
  // mode de délai avec majoration automatique, pas un traitement séparé).
  const pressingServices = shopSettings.pressing.services;
  const services = pressingServices.map((service) => ({
    id: service.label,
    label: service.label,
    serviceId: service.id,
  }));
  const activeServiceDef =
    pressingServices.find((service) => service.label === selectedServiceFilter) ??
    pressingServices[0];
  const activePricingMode = getPressingPricingMode(activeServiceDef);
  const priceFor = (item: ClothingItem) =>
    resolvePressingPrice(item, shopSettings.pressing, activeServiceDef?.id ?? '');

  // La blanchisserie a son comptoir dédié (qui gère aussi le mode Express).
  if (selectedServiceCategory === 'blanchisserie') return <BlanchisserieCounter />;

  const filteredItems = getGarmentCatalog(shopSettings).filter((item) => {
    const matchesCat =
      selectedCategory === 'all' || item.category === selectedCategory || item.category === 'all';
    return matchesCat;
  });

  const getItemCountInCart = (itemId: string) => {
    return cartLines
      .filter((line) => line.clothingItemId === itemId)
      .reduce((sum, line) => sum + line.quantity, 0);
  };

  return (
    <Reveal className="card-3d rounded-xl p-4 space-y-3">
      {/* Category & processing mode header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h2 className="font-bold text-[14.5px] text-zinc-900 dark:text-zinc-100">
          2 • Articles &amp; prestations
        </h2>
        <SegmentedControl
          ariaLabel="Choisir le mode de traitement des prochains articles"
          tone="blue"
          options={[
            { id: 'normal', label: 'Normal' },
            { id: 'express', label: `Express 24h (+${EXPRESS_SURCHARGE_PERCENT} %)` },
          ]}
          value={nextItemExpress ? 'express' : 'normal'}
          onChange={(speed) => setNextItemExpress(speed === 'express')}
        />
      </div>

      {/* Traitement selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-2.5 dark:border-zinc-800">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mr-1">
            Traitement :
          </span>
          <SegmentedControl
            ariaLabel="Choisir le traitement appliqué aux articles ajoutés"
            tone="blue"
            options={services}
            value={selectedServiceFilter}
            onChange={setSelectedServiceFilter}
          />
        </div>
        {activePricingMode === 'unit' && (
          <SegmentedControl
            ariaLabel="Filtrer le catalogue par rayon"
            options={[
              { id: 'all', label: 'Tous' },
              { id: 'men', label: 'Hommes' },
              { id: 'women', label: 'Femmes' },
              { id: 'home', label: 'Maison' },
            ]}
            value={selectedCategory}
            onChange={setSelectedCategory}
          />
        )}
      </div>

      {activePricingMode === 'garment_bundle' && activeServiceDef ? (
        <PressingGarmentBundleSale service={activeServiceDef} isExpress={nextItemExpress} />
      ) : activePricingMode !== 'unit' && activeServiceDef ? (
        <PressingWeightServiceSale service={activeServiceDef} isExpress={nextItemExpress} />
      ) : (
        <>
          <div className="flex items-center justify-between text-[12px] text-zinc-500 dark:text-zinc-400">
            <p>
              {nextItemExpress
                ? `Majoration Express automatique (+${EXPRESS_SURCHARGE_PERCENT} %) incluse dans les prix affichés.`
                : 'Tarifs affichés en FCFA • Basculez en Express 24h pour majorer automatiquement.'}
            </p>
            <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500 hidden sm:inline">
              Cliquez pour ajouter
            </span>
          </div>

          <div className="pb-3 border-b border-dashed border-zinc-200 dark:border-zinc-700">
            <CurrentColorSelector />
          </div>

          {/* Grid of Clothing Items */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12.5px]">
            {filteredItems.map((item) => {
              const count = getItemCountInCart(item.id);
              const isSelected = count > 0;
              const basePrice = priceFor(item);
              const displayPrice = nextItemExpress
                ? calculateExpressTotal(basePrice)
                : basePrice;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    addCartItem(
                      { ...item, unitPrice: basePrice },
                      undefined,
                      undefined,
                      undefined,
                      { isExpress: nextItemExpress }
                    )
                  }
                  className={`border-1.5 rounded-xl p-3 text-center transition-all duration-200 cursor-pointer relative group flex flex-col items-center justify-between min-h-[115px] select-none ${
                    isSelected
                      ? 'border-[#09090b] dark:border-zinc-100 bg-[#09090b] dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-pop scale-[1.02]'
                      : 'border-zinc-300 dark:border-zinc-600 hover:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-card hover:shadow-card-hover hover:-translate-y-0.5'
                  }`}
                >
                  {item.image ? (
                    <img
                      src={item.image}
                      alt=""
                      className="w-14 h-14 rounded-lg object-cover shadow-xs transform group-hover:scale-110 transition-transform duration-300"
                    />
                  ) : (
                    <div className="text-3xl filter drop-shadow-xs transform group-hover:scale-110 transition-transform duration-300">
                      {item.emoji}
                    </div>
                  )}
                  <div className="my-1">
                    <p className="font-bold text-[13px] leading-tight">{item.name}</p>
                    <p
                      className={`text-[11.5px] font-semibold tabular-nums ${
                        isSelected
                          ? nextItemExpress
                            ? 'text-amber-300 dark:text-amber-700'
                            : 'text-zinc-300 dark:text-zinc-600'
                          : nextItemExpress
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {formatFCFA(displayPrice)}
                    </p>
                    {nextItemExpress && (
                      <p
                        className={`text-[10px] tabular-nums ${
                          isSelected
                            ? 'text-zinc-400 dark:text-zinc-500'
                            : 'text-zinc-400 dark:text-zinc-500'
                        }`}
                      >
                        Normal {formatFCFA(basePrice)}
                      </p>
                    )}
                  </div>
                  {count > 0 ? (
                    <span className="font-black text-[12px] bg-white/20 dark:bg-zinc-900/20 text-white dark:text-zinc-950 px-2 py-0.5 rounded-md mt-0.5 tabular-nums">
                      × {count}
                    </span>
                  ) : (
                    <span className="text-[11px] text-zinc-400 dark:text-zinc-500 group-hover:text-zinc-600 dark:group-hover:text-zinc-400 transition-colors">
                      {nextItemExpress ? '+ Express' : '+ Ajouter'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
    </Reveal>
  );
};
