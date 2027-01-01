import React, { useMemo, useState } from 'react';
import { AlertTriangle, Save } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { INITIAL_CLOTHING_ITEMS } from '../../data/demoData';
import { applyGarmentOverride } from '../../lib/garmentCatalog';
import {
  getPressingPricingMode,
  normalizePressingSettings,
  validatePressingSettings,
} from '../../lib/pressing';
import type { PressingSettings } from '../../types';
import { Tabs } from '../common/Tabs';
import { ServicesTab } from './pressing/ServicesTab';
import { FinishesTab } from './pressing/FinishesTab';
import { PricingTab, type PriceTarget } from './pressing/PricingTab';
import { CatalogTab } from './pressing/CatalogTab';
import { type CatalogEntry, primaryBtnClass, secondaryBtnClass } from './pressing/shared';

type PressingTab = 'services' | 'finishes' | 'pricing' | 'catalog';

/**
 * Réglages des prestations Pressing.
 * Découpés en 4 sous-onglets courts, pensés mobile-first :
 * Services | Qualités | Prix / vêt. | Catalogue.
 */
export const PressingSettingsSection: React.FC = () => {
  const { shopSettings, updateShopSettings, showToast } = useApp();
  const [draft, setDraft] = useState<PressingSettings>(() =>
    normalizePressingSettings(shopSettings.pressing)
  );
  const [activeTab, setActiveTab] = useState<PressingTab>('services');
  const [error, setError] = useState<string | null>(null);

  const [priceTarget, setPriceTarget] = useState<PriceTarget>('service');
  const [priceTargetId, setPriceTargetId] = useState<string>(
    () => draft.services.find((s) => getPressingPricingMode(s) === 'unit')?.id ?? ''
  );

  const savedSnapshot = useMemo(
    () => JSON.stringify(normalizePressingSettings(shopSettings.pressing)),
    [shopSettings.pressing]
  );
  const isDirty = useMemo(
    () => JSON.stringify(normalizePressingSettings(draft)) !== savedSnapshot,
    [draft, savedSnapshot]
  );

  const catalogEntries = useMemo<CatalogEntry[]>(() => {
    const overrides = shopSettings.catalogOverrides;
    const customs = shopSettings.customGarments.map((garment) => ({
      ...garment,
      defaultWeightKg: garment.defaultWeightKg,
      hidden: false,
      custom: true,
      basePrice: garment.unitPrice,
    }));
    const supplied = INITIAL_CLOTHING_ITEMS.map((item) => {
      const override = overrides[item.id];
      const merged = applyGarmentOverride(item, override);
      return {
        id: merged.id,
        name: merged.name,
        category: merged.category,
        unitPrice: merged.unitPrice,
        defaultWeightKg: override?.defaultWeightKg,
        unitLabel: merged.unitLabel || 'pièce',
        emoji: merged.emoji,
        imageDataUrl: merged.image ?? null,
        hidden: override?.hidden === true,
        custom: false,
        basePrice: item.unitPrice,
      };
    });
    return [...customs, ...supplied];
  }, [shopSettings]);

  const visibleItems = useMemo(
    () => catalogEntries.filter((entry) => !entry.hidden),
    [catalogEntries]
  );

  const patchDraft = (updater: (current: PressingSettings) => PressingSettings) => {
    setError(null);
    setDraft((current) => updater(current));
  };

  const openPricingFor = (target: PriceTarget, id: string) => {
    setPriceTarget(target);
    setPriceTargetId(id);
    setActiveTab('pricing');
  };

  const saveAll = () => {
    const normalized = normalizePressingSettings(draft);
    const validationError = validatePressingSettings(normalized);
    if (validationError) {
      setError(validationError);
      return;
    }
    updateShopSettings({ ...shopSettings, pressing: normalized });
    setDraft(normalized);
    setError(null);
    showToast('✓ Prestations enregistrées');
  };

  const resetAll = () => {
    setDraft(normalizePressingSettings(shopSettings.pressing));
    setError(null);
  };

  const finishesCount = (draft.finishes ?? []).length;

  return (
    <div className="space-y-4">
      <Tabs<PressingTab>
        ariaLabel="Sous-onglets pressing"
        activeId={activeTab}
        onChange={(id) => {
          setError(null);
          setActiveTab(id);
        }}
        size="sm"
        tabs={[
          { id: 'services', label: 'Services', badge: draft.services.length },
          { id: 'finishes', label: 'Qualités', badge: finishesCount },
          { id: 'pricing', label: 'Prix / vêt.' },
          { id: 'catalog', label: 'Catalogue', badge: visibleItems.length },
        ]}
      />

      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        <div className="p-4 sm:p-6">
          {activeTab === 'services' && (
            <ServicesTab
              draft={draft}
              patchDraft={patchDraft}
              setError={setError}
              onSwitchToPricing={(serviceId) => openPricingFor('service', serviceId)}
            />
          )}

          {activeTab === 'finishes' && (
            <FinishesTab
              draft={draft}
              patchDraft={patchDraft}
              setError={setError}
              onSwitchToPricing={(finishId) => openPricingFor('finish', finishId)}
            />
          )}

          {activeTab === 'pricing' && (
            <PricingTab
              draft={draft}
              visibleItems={visibleItems}
              patchDraft={patchDraft}
              target={priceTarget}
              onTargetChange={setPriceTarget}
              targetId={priceTargetId}
              onTargetIdChange={setPriceTargetId}
            />
          )}

          {activeTab === 'catalog' && (
            <CatalogTab
              shopSettings={shopSettings}
              draft={draft}
              catalogEntries={catalogEntries}
              visibleItems={visibleItems}
              setDraft={setDraft}
              updateShopSettings={updateShopSettings}
              showToast={showToast}
            />
          )}

          {error && (
            <p
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-medium text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}
        </div>

        {activeTab !== 'catalog' && (
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/40 px-4 sm:px-6 py-3">
            <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400">
              {isDirty ? (
                <span className="font-semibold text-amber-700 dark:text-amber-300">
                  Modifications non enregistrées
                </span>
              ) : (
                'À jour'
              )}
            </p>
            <div className="flex items-center gap-2">
              {isDirty && (
                <button type="button" onClick={resetAll} className={`${secondaryBtnClass} flex-1 sm:flex-none`}>
                  Annuler
                </button>
              )}
              <button type="button" onClick={saveAll} className={`${primaryBtnClass} flex-1 sm:flex-none`}>
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>Enregistrer</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
