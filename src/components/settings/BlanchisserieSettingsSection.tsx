import React, { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Save, Search, Shirt, Trash2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import {
  BLANCHISSERIE_SERVICES,
  MAX_PRICE_XOF,
  MAX_TIERS,
  MAX_TIER_GARMENTS,
  MIN_TIER_GARMENTS,
  calculateBlanchisserieQuote,
  countPricedIronGarments,
  describeBlanchisserieQuote,
  formatGarments,
  getBlanchisserieMode,
  normalizeBlanchisserieSettings,
  validateBlanchisserieSettings,
} from '../../lib/blanchisserie';
import { BASE_GARMENT_IDS, getGarmentById, getGarmentCatalog } from '../../lib/garmentCatalog';
import type { BlanchisserieServiceId, BlanchisserieSettings, ClothingItem } from '../../types';
import { Tabs } from '../common/Tabs';
import {
  fieldInputClass,
  fieldLabelClass,
  fieldSelectClass,
  normalizeSearch,
  primaryBtnClass,
  secondaryBtnClass,
} from './pressing/shared';

type BlanchisserieTab = 'formulas' | 'tiers' | 'iron';
type ForfaitServiceId = 'wash_only' | 'wash_iron';

/**
 * Réglages Blanchisserie — mobile-first en 3 sous-onglets courts :
 * Formules | Forfaits | Repassage.
 */
export const BlanchisserieSettingsSection: React.FC = () => {
  const { shopSettings, updateShopSettings, showToast } = useApp();
  const [draft, setDraft] = useState<BlanchisserieSettings>(shopSettings.blanchisserie);
  const [activeTab, setActiveTab] = useState<BlanchisserieTab>('formulas');
  const [error, setError] = useState<string | null>(null);

  const knownGarmentIds = useMemo(
    () => [...BASE_GARMENT_IDS, ...shopSettings.customGarments.map((g) => g.id)],
    [shopSettings.customGarments]
  );

  const isDirty = useMemo(
    () => JSON.stringify(shopSettings.blanchisserie) !== JSON.stringify(draft),
    [draft, shopSettings.blanchisserie]
  );

  const patch = (updater: (current: BlanchisserieSettings) => BlanchisserieSettings) => {
    setError(null);
    setDraft((current) => updater(current));
  };

  // --- Formules ---
  const [selectedServiceId, setSelectedServiceId] = useState<ForfaitServiceId>('wash_only');
  const selectedMode = getBlanchisserieMode(draft, selectedServiceId);

  const setServiceMode = (serviceId: ForfaitServiceId, mode: 'forfait' | 'per_garment') => {
    patch((current) => ({
      ...current,
      perGarment: { ...current.perGarment, [serviceId]: mode === 'per_garment' },
    }));
  };

  const setUnitPrice = (serviceId: BlanchisserieServiceId, rawValue: string) => {
    patch((current) => ({
      ...current,
      unitPrices: {
        ...current.unitPrices,
        [serviceId]: Math.max(0, Math.min(MAX_PRICE_XOF, Math.round(Number(rawValue) || 0))),
      },
    }));
  };

  // --- Forfaits ---
  const [newTierGarments, setNewTierGarments] = useState('');
  const [newTierWashOnly, setNewTierWashOnly] = useState('');
  const [newTierWashIron, setNewTierWashIron] = useState('');
  const [simulation, setSimulation] = useState('20');

  const forfaitServices = BLANCHISSERIE_SERVICES.filter(
    (s) => s.id !== 'iron_only' && getBlanchisserieMode(draft, s.id) === 'forfait'
  );

  const setTierField = (
    tierId: string,
    field: 'garments' | BlanchisserieServiceId,
    rawValue: string
  ) => {
    patch((current) => ({
      ...current,
      tiers: current.tiers.map((tier) => {
        if (tier.id !== tierId) return tier;
        const value = Math.max(0, Math.min(MAX_PRICE_XOF, Math.round(Number(rawValue) || 0)));
        if (field === 'garments') {
          return { ...tier, garments: Math.min(MAX_TIER_GARMENTS, value) };
        }
        return { ...tier, prices: { ...tier.prices, [field]: value } };
      }),
    }));
  };

  const addTier = () => {
    if (draft.tiers.length >= MAX_TIERS) {
      setError(`Maximum ${MAX_TIERS} paliers.`);
      return;
    }
    const garments = Math.round(Number(newTierGarments));
    if (!Number.isFinite(garments) || garments < MIN_TIER_GARMENTS || garments > MAX_TIER_GARMENTS) {
      setError(`Nombre entre ${MIN_TIER_GARMENTS} et ${MAX_TIER_GARMENTS}.`);
      return;
    }
    if (draft.tiers.some((t) => t.garments === garments)) {
      setError(`Le palier ${formatGarments(garments)} existe déjà.`);
      return;
    }
    const washOnly = Math.max(0, Math.min(MAX_PRICE_XOF, Math.round(Number(newTierWashOnly) || 0)));
    const washIron = Math.max(0, Math.min(MAX_PRICE_XOF, Math.round(Number(newTierWashIron) || 0)));
    if (washOnly === 0 && washIron === 0) {
      setError('Indiquez au moins un prix de forfait.');
      return;
    }
    patch((current) => ({
      ...current,
      tiers: [
        ...current.tiers,
        {
          id: `tier-${garments}-${Date.now().toString(36)}`,
          garments,
          prices: { wash_only: washOnly, wash_iron: washIron, iron_only: 0 },
        },
      ].sort((a, b) => a.garments - b.garments),
    }));
    setNewTierGarments('');
    setNewTierWashOnly('');
    setNewTierWashIron('');
    showToast(`Palier ${formatGarments(garments)} ajouté`);
  };

  const removeTier = (tierId: string) => {
    patch((current) => ({
      ...current,
      tiers: current.tiers.filter((t) => t.id !== tierId),
    }));
  };

  const simulationCount = Math.round(Number(simulation));
  const simulations = useMemo(
    () =>
      BLANCHISSERIE_SERVICES.filter((s) => s.id !== 'iron_only').map((service) => ({
        service,
        quote:
          Number.isFinite(simulationCount) && simulationCount > 0
            ? calculateBlanchisserieQuote(draft, service.id, simulationCount)
            : null,
      })),
    [draft, simulationCount]
  );

  // --- Repassage ---
  const allCatalog = useMemo(
    () => getGarmentCatalog(shopSettings).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [shopSettings]
  );
  const ironLines = useMemo(() => {
    const lines: { id: string; item: ClothingItem; price: number; hidden: boolean }[] = [];
    for (const [id, price] of Object.entries(draft.ironPrices)) {
      const item = getGarmentById(shopSettings, id);
      if (!item) continue;
      lines.push({
        id,
        item,
        price,
        hidden: shopSettings.catalogOverrides?.[id]?.hidden === true,
      });
    }
    lines.sort((a, b) => a.item.name.localeCompare(b.item.name, 'fr'));
    return lines;
  }, [draft.ironPrices, shopSettings]);

  const pricedIronCount = useMemo(() => countPricedIronGarments(draft), [draft]);
  const unpricedIronLines = ironLines.filter((l) => l.price <= 0).length;

  const [selectedIronId, setSelectedIronId] = useState<string>(() => allCatalog[0]?.id ?? '');
  const [ironQuickPrice, setIronQuickPrice] = useState('');
  const [ironSearch, setIronSearch] = useState('');
  const [fillPrice, setFillPrice] = useState('');

  const effectiveIronId = allCatalog.some((i) => i.id === selectedIronId)
    ? selectedIronId
    : (allCatalog[0]?.id ?? '');

  const applyQuickIron = () => {
    if (!effectiveIronId) return;
    const price = Math.round(Number(ironQuickPrice));
    if (!Number.isFinite(price) || price <= 0 || price > MAX_PRICE_XOF) {
      setError('Indiquez un prix valide (> 0 FCFA).');
      return;
    }
    patch((current) => ({
      ...current,
      ironPrices: { ...current.ironPrices, [effectiveIronId]: price },
    }));
    showToast('Prix repassage appliqué');
  };

  const setIronPrice = (garmentId: string, rawValue: string) => {
    patch((current) => ({
      ...current,
      ironPrices: {
        ...current.ironPrices,
        [garmentId]: Math.max(0, Math.min(MAX_PRICE_XOF, Math.round(Number(rawValue) || 0))),
      },
    }));
  };

  const removeIronLine = (garmentId: string) => {
    patch((current) => {
      const ironPrices = { ...current.ironPrices };
      delete ironPrices[garmentId];
      return { ...current, ironPrices };
    });
  };

  const fillUnpriced = () => {
    const price = Math.max(0, Math.min(MAX_PRICE_XOF, Math.round(Number(fillPrice) || 0)));
    if (price <= 0) return;
    patch((current) => {
      const ironPrices = { ...current.ironPrices };
      for (const line of ironLines) {
        if (ironPrices[line.id] <= 0) ironPrices[line.id] = price;
      }
      return { ...current, ironPrices };
    });
    setFillPrice('');
  };

  const showLegacyIronBanner =
    Object.keys(draft.ironPrices).length === 0 && draft.unitPrices.iron_only > 0;

  const applyLegacyIron = () => {
    const legacy = draft.unitPrices.iron_only;
    if (legacy <= 0) return;
    patch((current) => {
      const ironPrices = { ...current.ironPrices };
      for (const item of allCatalog) {
        if (ironPrices[item.id] === undefined) ironPrices[item.id] = legacy;
      }
      return { ...current, ironPrices };
    });
  };

  const filteredIronLines = useMemo(() => {
    const query = normalizeSearch(ironSearch);
    if (!query) return ironLines;
    return ironLines.filter((l) => normalizeSearch(l.item.name).includes(query));
  }, [ironLines, ironSearch]);

  const saveAll = () => {
    const normalized = normalizeBlanchisserieSettings(draft, knownGarmentIds);
    const validationError = validateBlanchisserieSettings(normalized);
    if (validationError) {
      setError(validationError);
      return;
    }
    updateShopSettings({ ...shopSettings, blanchisserie: normalized });
    setDraft(normalized);
    setError(null);
    showToast('✓ Grille blanchisserie enregistrée');
  };

  const resetAll = () => {
    setDraft(shopSettings.blanchisserie);
    setError(null);
  };

  return (
    <div className="space-y-4">
      <Tabs<BlanchisserieTab>
        ariaLabel="Sous-onglets blanchisserie"
        activeId={activeTab}
        onChange={(id) => {
          setError(null);
          setActiveTab(id);
        }}
        size="sm"
        tabs={[
          { id: 'formulas', label: 'Formules' },
          { id: 'tiers', label: 'Forfaits', badge: draft.tiers.length },
          { id: 'iron', label: 'Repassage', badge: pricedIronCount },
        ]}
      />

      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        <div className="p-4 sm:p-6 space-y-5">
          {/* FORMULES */}
          {activeTab === 'formulas' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-[14.5px] font-bold text-zinc-950 dark:text-zinc-50">
                  Mode de facturation
                </h3>
                <p className="text-[12px] text-zinc-500 dark:text-zinc-400">
                  Forfait au nombre de vêtements ou tarif à la pièce.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <div>
                  <label htmlFor="bl-service-select" className={fieldLabelClass}>Service</label>
                  <select
                    id="bl-service-select"
                    value={selectedServiceId}
                    onChange={(e) => setSelectedServiceId(e.target.value as ForfaitServiceId)}
                    className={fieldSelectClass}
                  >
                    <option value="wash_only">Lavage simple</option>
                    <option value="wash_iron">Lavage + repassage</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="bl-mode-select" className={fieldLabelClass}>Facturation</label>
                  <select
                    id="bl-mode-select"
                    value={selectedMode}
                    onChange={(e) =>
                      setServiceMode(selectedServiceId, e.target.value as 'forfait' | 'per_garment')
                    }
                    className={fieldSelectClass}
                  >
                    <option value="forfait">Forfait (paliers)</option>
                    <option value="per_garment">Au vêtement</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="bl-unit-price" className={fieldLabelClass}>
                    {selectedMode === 'per_garment' ? 'Prix / vêt. (FCFA)' : 'Vêt. sup. (FCFA)'}
                  </label>
                  <input
                    id="bl-unit-price"
                    type="number"
                    min={0}
                    max={MAX_PRICE_XOF}
                    step={50}
                    inputMode="numeric"
                    value={draft.unitPrices[selectedServiceId]}
                    onChange={(e) => setUnitPrice(selectedServiceId, e.target.value)}
                    className={`${fieldInputClass} tabular-nums`}
                  />
                </div>
              </div>

              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 border-t border-zinc-100 dark:border-zinc-800">
                {BLANCHISSERIE_SERVICES.map((service) => {
                  const isIron = service.id === 'iron_only';
                  const mode = getBlanchisserieMode(draft, service.id);
                  const selected = !isIron && service.id === selectedServiceId;
                  return (
                    <li key={service.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (isIron) setActiveTab('iron');
                          else setSelectedServiceId(service.id as ForfaitServiceId);
                        }}
                        className={`flex w-full min-h-[54px] items-center justify-between gap-3 px-2.5 py-2 text-left rounded-lg transition-colors ${
                          selected
                            ? 'bg-blue-50/80 dark:bg-blue-950/30'
                            : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                            {service.label}
                          </p>
                          <p className="text-[12px] text-zinc-500 dark:text-zinc-400">
                            {isIron ? 'Par vêtement' : mode === 'forfait' ? 'Forfait' : 'Au vêtement'}
                          </p>
                        </div>
                        <span className="text-[13px] font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums shrink-0">
                          {isIron ? `${pricedIronCount} tarifé(s)` : formatFCFA(draft.unitPrices[service.id])}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* FORFAITS */}
          {activeTab === 'tiers' && (
            <div className="space-y-5">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-[14.5px] font-bold text-zinc-950 dark:text-zinc-50">
                    Paliers de forfait
                  </h3>
                  <p className="text-[12px] text-zinc-500 dark:text-zinc-400">
                    Ex. 20 vêtements à prix fixe.
                  </p>
                </div>
                <span className="text-[12px] text-zinc-500 tabular-nums">
                  {draft.tiers.length}/{MAX_TIERS}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
                <div>
                  <label htmlFor="new-tier-garments" className={fieldLabelClass}>Vêtements</label>
                  <input
                    id="new-tier-garments"
                    type="number"
                    min={MIN_TIER_GARMENTS}
                    max={MAX_TIER_GARMENTS}
                    inputMode="numeric"
                    value={newTierGarments}
                    placeholder="20"
                    onChange={(e) => setNewTierGarments(e.target.value)}
                    className={`${fieldInputClass} tabular-nums`}
                  />
                </div>
                <div>
                  <label htmlFor="new-tier-wash-only" className={fieldLabelClass}>Lavage simple</label>
                  <input
                    id="new-tier-wash-only"
                    type="number"
                    min={0}
                    max={MAX_PRICE_XOF}
                    step={50}
                    inputMode="numeric"
                    value={newTierWashOnly}
                    placeholder="3500"
                    onChange={(e) => setNewTierWashOnly(e.target.value)}
                    className={`${fieldInputClass} tabular-nums`}
                  />
                </div>
                <div>
                  <label htmlFor="new-tier-wash-iron" className={fieldLabelClass}>Lavage + rep.</label>
                  <input
                    id="new-tier-wash-iron"
                    type="number"
                    min={0}
                    max={MAX_PRICE_XOF}
                    step={50}
                    inputMode="numeric"
                    value={newTierWashIron}
                    placeholder="5000"
                    onChange={(e) => setNewTierWashIron(e.target.value)}
                    className={`${fieldInputClass} tabular-nums`}
                  />
                </div>
                <button
                  type="button"
                  onClick={addTier}
                  disabled={draft.tiers.length >= MAX_TIERS}
                  className={`${secondaryBtnClass} w-full`}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Ajouter</span>
                </button>
              </div>

              {draft.tiers.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-zinc-500 dark:text-zinc-400 border-t border-zinc-100 dark:border-zinc-800">
                  Aucun palier défini.
                </p>
              ) : (
                <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 border-t border-zinc-100 dark:border-zinc-800">
                  {draft.tiers.map((tier) => (
                    <li key={tier.id} className="py-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <label htmlFor={`tier-garments-${tier.id}`} className="sr-only">
                            Nombre de vêtements
                          </label>
                          <input
                            id={`tier-garments-${tier.id}`}
                            type="number"
                            min={MIN_TIER_GARMENTS}
                            max={MAX_TIER_GARMENTS}
                            inputMode="numeric"
                            value={tier.garments}
                            onChange={(e) => setTierField(tier.id, 'garments', e.target.value)}
                            className="h-9 w-20 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-center text-[13px] font-semibold tabular-nums"
                          />
                          <span className="text-[13px] text-zinc-600 dark:text-zinc-400">vêtements</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeTier(tier.id)}
                          aria-label={`Supprimer ${formatGarments(tier.garments)}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      {forfaitServices.length > 0 && (
                        <div className="grid grid-cols-2 gap-2.5">
                          {forfaitServices.map((service) => (
                            <div key={service.id}>
                              <label htmlFor={`tier-${tier.id}-${service.id}`} className="block text-[11.5px] text-zinc-500 dark:text-zinc-400 mb-1">
                                {service.label}
                              </label>
                              <input
                                id={`tier-${tier.id}-${service.id}`}
                                type="number"
                                min={0}
                                max={MAX_PRICE_XOF}
                                step={50}
                                inputMode="numeric"
                                value={tier.prices[service.id]}
                                onChange={(e) => setTierField(tier.id, service.id, e.target.value)}
                                className="h-9 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 text-right text-[13px] tabular-nums"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {/* Simulation rapide */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 dark:border-zinc-800 pt-4 text-[12.5px]">
                <div className="flex items-center gap-2">
                  <label htmlFor="simulation-count" className="font-medium text-zinc-700 dark:text-zinc-300">
                    Test
                  </label>
                  <input
                    id="simulation-count"
                    type="number"
                    min={1}
                    inputMode="numeric"
                    value={simulation}
                    onChange={(e) => setSimulation(e.target.value)}
                    className="h-9 w-16 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-center text-[13px] tabular-nums"
                  />
                  <span className="text-zinc-500">vêt.</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {simulations.map(({ service, quote }) => (
                    <span key={service.id} className="text-zinc-600 dark:text-zinc-400">
                      {service.label} :{' '}
                      <strong
                        className="font-semibold text-zinc-950 dark:text-zinc-50 tabular-nums"
                        title={quote ? describeBlanchisserieQuote(quote) : undefined}
                      >
                        {quote ? formatFCFA(quote.subtotal) : '—'}
                      </strong>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* REPASSAGE */}
          {activeTab === 'iron' && (
            <div className="space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-[14.5px] font-bold text-zinc-950 dark:text-zinc-50">
                    Repassage par vêtement
                  </h3>
                  <p className="text-[12px] text-zinc-500 dark:text-zinc-400">
                    Sans prix = bloqué au comptoir.
                  </p>
                </div>
                <span className="text-[12px] text-zinc-500 tabular-nums">
                  {pricedIronCount}/{ironLines.length}
                </span>
              </div>

              {showLegacyIronBanner && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
                  <span>Ancien prix : {formatFCFA(draft.unitPrices.iron_only)}</span>
                  <button
                    type="button"
                    onClick={applyLegacyIron}
                    className="font-semibold underline underline-offset-2"
                  >
                    Appliquer partout
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_130px_auto] items-end">
                <div>
                  <label htmlFor="iron-garment-select" className={fieldLabelClass}>Vêtement</label>
                  <select
                    id="iron-garment-select"
                    value={effectiveIronId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedIronId(nextId);
                      const existing = draft.ironPrices[nextId];
                      setIronQuickPrice(existing !== undefined && existing > 0 ? String(existing) : '');
                    }}
                    className={fieldSelectClass}
                  >
                    {allCatalog.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="iron-quick-price" className={fieldLabelClass}>Prix (FCFA)</label>
                  <input
                    id="iron-quick-price"
                    type="number"
                    min={0}
                    max={MAX_PRICE_XOF}
                    step={50}
                    inputMode="numeric"
                    value={ironQuickPrice}
                    placeholder="500"
                    onChange={(e) => setIronQuickPrice(e.target.value)}
                    className={`${fieldInputClass} tabular-nums`}
                  />
                </div>
                <button
                  type="button"
                  onClick={applyQuickIron}
                  disabled={!effectiveIronId}
                  className={primaryBtnClass}
                >
                  Appliquer
                </button>
              </div>

              {ironLines.length > 0 && (
                <div className="space-y-3 border-t border-zinc-100 dark:border-zinc-800 pt-3">
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="relative flex-1 sm:max-w-xs">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
                      <input
                        type="search"
                        value={ironSearch}
                        onChange={(e) => setIronSearch(e.target.value)}
                        placeholder="Rechercher…"
                        className={`${fieldInputClass} pl-9 pr-9`}
                      />
                      {ironSearch && (
                        <button
                          type="button"
                          onClick={() => setIronSearch('')}
                          aria-label="Effacer"
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-700"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {unpricedIronLines > 0 && (
                      <div className="flex items-center gap-2 text-[12px]">
                        <span className="text-amber-700 dark:text-amber-300 whitespace-nowrap">
                          {unpricedIronLines} sans prix
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={MAX_PRICE_XOF}
                          step={50}
                          inputMode="numeric"
                          value={fillPrice}
                          onChange={(e) => setFillPrice(e.target.value)}
                          placeholder="500"
                          className="h-9 w-20 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-right tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={fillUnpriced}
                          disabled={!(Number(fillPrice) > 0)}
                          className="inline-flex h-9 items-center rounded-lg bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                        >
                          Remplir
                        </button>
                      </div>
                    )}
                  </div>

                  <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-[380px] overflow-y-auto">
                    {filteredIronLines.map((line) => (
                      <li key={line.id} className="flex min-h-[54px] items-center justify-between gap-2.5 py-2">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-100 dark:bg-zinc-800">
                            {line.item.image ? (
                              <img src={line.item.image} alt="" className="h-full w-full object-cover" />
                            ) : (
                              <Shirt className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-medium text-zinc-900 dark:text-zinc-100">
                              {line.item.name}
                            </p>
                            {line.price <= 0 && (
                              <p className="text-[11.5px] text-amber-700 dark:text-amber-400">
                                Sans prix
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <input
                            type="number"
                            aria-label={`Prix ${line.item.name}`}
                            min={0}
                            max={MAX_PRICE_XOF}
                            step={50}
                            inputMode="numeric"
                            value={line.price}
                            onChange={(e) => setIronPrice(line.id, e.target.value)}
                            className={`h-10 w-24 rounded-xl border bg-white dark:bg-zinc-900 px-2.5 text-right text-[13.5px] font-medium tabular-nums focus:outline-none focus:border-blue-600 ${
                              line.price <= 0
                                ? 'border-amber-400 dark:border-amber-700'
                                : 'border-zinc-200 dark:border-zinc-700'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => removeIronLine(line.id)}
                            aria-label={`Retirer ${line.item.name}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-medium text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}
        </div>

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
      </div>
    </div>
  );
};
