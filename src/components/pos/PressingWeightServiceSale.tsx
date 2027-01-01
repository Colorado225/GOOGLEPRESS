import React, { useEffect, useMemo, useState } from 'react';
import { PackagePlus, Plus, Scale, Sparkles, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatFCFA } from '../../data/demoData';
import { getGarmentCatalog } from '../../lib/garmentCatalog';
import {
  formatPressingWeight,
  getDefaultGarmentWeightKg,
  getEffectiveWeightTiers,
  getPressingExcessPricingMode,
  getPressingPricingMode,
  quotePressingWeightService,
  quotePressingWeightWithGarments,
  type SelectedWeightedGarmentLine,
} from '../../lib/pressing';
import {
  EXPRESS_SURCHARGE_PERCENT,
  calculateExpressSurcharge,
  calculateExpressTotal,
} from '../../lib/pricing';
import type { PressingServiceType } from '../../types';
import { SegmentedControl } from '../common/SegmentedControl';

interface PressingWeightServiceSaleProps {
  service: PressingServiceType;
  isExpress: boolean;
}

type WeightEntryMode = 'garments' | 'direct';

const controlClass =
  'h-10 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-[13px] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 transition-colors focus:outline-none focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25';
const labelClass = 'block text-[12px] font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5';

/**
 * Comptoir de vente au poids / paliers de kg pour le Pressing.
 * - Mode « Sélection par vêtements » : l'agent ajoute les vêtements déposés
 *   (poids de référence pré-rempli et modifiable), compare automatiquement les
 *   paliers (ex. 10 kg = 5 000, 20 kg = 6 000) et facture l'excédent à la pièce
 *   (selon le type de vêtement) ou au kilo supplémentaire.
 * - Mode « Saisie directe du poids » : pesée globale rapide (compatibilité
 *   complète avec les forfaits simples et la facturation pure au kilo).
 */
export const PressingWeightServiceSale: React.FC<PressingWeightServiceSaleProps> = ({
  service,
  isExpress,
}) => {
  const { addCartItem, shopSettings, showToast } = useApp();
  const mode = getPressingPricingMode(service);
  const tiers = useMemo(() => getEffectiveWeightTiers(service), [service]);
  const excessMode = getPressingExcessPricingMode(service);
  const hasTieredExperience = tiers.length > 0 || excessMode === 'per_garment';

  const catalog = useMemo(
    () =>
      getGarmentCatalog(shopSettings).filter(
        (item) => item.serviceCategory === 'pressing' || item.serviceCategory === 'both'
      ),
    [shopSettings]
  );

  const [entryMode, setEntryMode] = useState<WeightEntryMode>(() =>
    excessMode === 'per_garment' || tiers.length > 0 ? 'garments' : 'direct'
  );
  const [selectedTierId, setSelectedTierId] = useState<string>('auto');

  // --- Mode Sélection par vêtements ---
  const [selectedGarmentId, setSelectedGarmentId] = useState<string>(() => catalog[0]?.id ?? '');
  const [unitWeightInput, setUnitWeightInput] = useState<string>(() =>
    catalog[0] ? String(getDefaultGarmentWeightKg(catalog[0])) : '0.35'
  );
  const [garmentQtyInput, setGarmentQtyInput] = useState<string>('1');
  const [weightedLines, setWeightedLines] = useState<SelectedWeightedGarmentLine[]>([]);

  // --- Mode Saisie directe ---
  const [directWeight, setDirectWeight] = useState('');

  useEffect(() => {
    setDirectWeight('');
    setWeightedLines([]);
    setSelectedTierId('auto');
    setEntryMode(
      getPressingExcessPricingMode(service) === 'per_garment' ||
        getEffectiveWeightTiers(service).length > 0
        ? 'garments'
        : 'direct'
    );
  }, [service]);

  const handleGarmentSelect = (nextId: string) => {
    setSelectedGarmentId(nextId);
    const found = catalog.find((item) => item.id === nextId);
    if (found) {
      setUnitWeightInput(String(getDefaultGarmentWeightKg(found)));
    }
  };

  const addGarmentLine = () => {
    const garment = catalog.find((item) => item.id === selectedGarmentId) ?? catalog[0];
    if (!garment) return;
    const unitWeight = Number(unitWeightInput.replace(',', '.'));
    const qty = Math.round(Number(garmentQtyInput));
    if (!Number.isFinite(unitWeight) || unitWeight <= 0) {
      showToast('Indiquez un poids unitaire valide (> 0 kg).');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast('Indiquez une quantité d’au moins 1 vêtement.');
      return;
    }
    const roundedWeight = Math.round(unitWeight * 100) / 100;
    setWeightedLines((current) => {
      const existingIndex = current.findIndex(
        (line) => line.item.id === garment.id && line.unitWeightKg === roundedWeight
      );
      if (existingIndex >= 0) {
        return current.map((line, index) =>
          index === existingIndex ? { ...line, quantity: line.quantity + qty } : line
        );
      }
      return [...current, { item: garment, quantity: qty, unitWeightKg: roundedWeight }];
    });
    setGarmentQtyInput('1');
  };

  const updateLineQty = (index: number, raw: string) => {
    const parsed = Math.round(Number(raw));
    if (!Number.isFinite(parsed) || parsed < 1) return;
    setWeightedLines((current) =>
      current.map((line, i) => (i === index ? { ...line, quantity: parsed } : line))
    );
  };

  const updateLineWeight = (index: number, raw: string) => {
    const parsed = Number(raw.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const rounded = Math.round(parsed * 100) / 100;
    setWeightedLines((current) =>
      current.map((line, i) => (i === index ? { ...line, unitWeightKg: rounded } : line))
    );
  };

  const removeLine = (index: number) => {
    setWeightedLines((current) => current.filter((_, i) => i !== index));
  };

  const tieredResult = useMemo(
    () =>
      quotePressingWeightWithGarments(
        service,
        shopSettings.pressing,
        weightedLines,
        selectedTierId === 'auto' ? undefined : selectedTierId
      ),
    [service, shopSettings.pressing, weightedLines, selectedTierId]
  );

  const numericDirectWeight = Number(directWeight.replace(',', '.'));
  const directResult = useMemo(
    () => quotePressingWeightService(service, numericDirectWeight),
    [service, numericDirectWeight]
  );
  const directQuote = directWeight.trim() && numericDirectWeight > 0 ? directResult.quote : null;

  const handleAddTieredToCart = () => {
    if (!tieredResult.quote) {
      showToast(tieredResult.error ?? 'Ajoutez au moins un vêtement avant de valider.');
      return;
    }
    const detailSummary = tieredResult.quote.allocations
      .filter((entry) => entry.includedCount > 0)
      .map((entry) => `${entry.includedCount} ${entry.item.name}`)
      .join(', ');

    for (const block of tieredResult.quote.blocks) {
      if (block.kind === 'forfait') {
        const item = detailSummary
          ? { ...block.item, description: `${service.label} · ${detailSummary}` }
          : block.item;
        addCartItem(item, service.label, block.quantity, block.weightKg, {
          isExpress,
          weightKg: block.weightKg,
          garments: block.garments,
          pricingBasis: 'forfait',
        });
      } else if (block.kind === 'per_garment') {
        addCartItem(block.item, tieredResult.quote.excessServiceLabel, block.quantity, undefined, {
          isExpress,
          garments: block.quantity,
          pricingBasis: 'per_garment',
        });
      } else {
        addCartItem(block.item, service.label, block.quantity, block.weightKg, {
          isExpress,
        });
      }
    }
    setWeightedLines([]);
    setSelectedTierId('auto');
  };

  const handleAddDirectToCart = () => {
    if (!directResult.quote) {
      showToast(directResult.error ?? 'Indiquez un poids valide avant d’ajouter la prestation.');
      return;
    }
    for (const block of directResult.quote.blocks) {
      addCartItem(block.item, service.label, block.quantity, block.weightKg, {
        isExpress,
        ...(block.kind === 'forfait'
          ? { weightKg: block.weightKg, pricingBasis: 'forfait' as const }
          : {}),
      });
    }
    setDirectWeight('');
  };

  const activeTier = tieredResult.quote?.selectedTier ?? null;
  const fillRatio =
    activeTier && tieredResult.quote
      ? Math.min(100, Math.round((tieredResult.quote.totalWeightKg / activeTier.weightKg) * 100))
      : 0;
  const hasExcessWeight = (tieredResult.quote?.excessWeightKg ?? 0) > 0;

  return (
    <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
      {/* En-tête épuré */}
      <div className="flex flex-col gap-3 border-b border-zinc-100 dark:border-zinc-800 p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300">
            {mode === 'forfait' || tiers.length > 0 ? (
              <PackagePlus className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Scale className="h-5 w-5" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <p className="text-[11.5px] font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
              {tiers.length > 0 ? 'Vente par paliers de poids' : 'Vente au kilo'}
            </p>
            <h3 className="mt-0.5 text-[16px] font-bold text-zinc-950 dark:text-zinc-50">
              {service.label}
            </h3>
            <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400">
              {tiers.length > 0
                ? tiers
                    .map((tier) => `${formatPressingWeight(tier.weightKg)} kg · ${formatFCFA(tier.price)}`)
                    .join('  |  ')
                : `${formatFCFA(service.kiloPrice ?? 0)} / kg`}
              {tiers.length > 0 && (
                <span>
                  {' · '}
                  {excessMode === 'per_garment'
                    ? 'Excédent facturé à la pièce'
                    : service.extraKiloPrice !== undefined
                      ? `Au-delà : ${formatFCFA(service.extraKiloPrice)}/kg`
                      : 'Dépassement non tarifé'}
                </span>
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {hasTieredExperience && (
          <SegmentedControl
            ariaLabel="Choisir le mode de saisie au poids"
            tone="blue"
            options={[
              { id: 'garments', label: 'Sélection par vêtements' },
              { id: 'direct', label: 'Saisie directe du poids' },
            ]}
            value={entryMode}
            onChange={(value) => setEntryMode(value as WeightEntryMode)}
          />
        )}

        {entryMode === 'garments' ? (
          <div className="space-y-5">
            {/* Formulaire d'ajout de vêtement pesé */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_104px_84px_auto] sm:items-end">
              <div>
                <label htmlFor="wt-garment-select" className={labelClass}>
                  Vêtement
                </label>
                <select
                  id="wt-garment-select"
                  value={selectedGarmentId}
                  onChange={(event) => handleGarmentSelect(event.target.value)}
                  className={controlClass}
                >
                  {catalog.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({formatPressingWeight(getDefaultGarmentWeightKg(item))} kg)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="wt-garment-weight" className={labelClass}>
                  Poids/pce (kg)
                </label>
                <input
                  id="wt-garment-weight"
                  type="number"
                  inputMode="decimal"
                  min={0.05}
                  max={50}
                  step={0.05}
                  value={unitWeightInput}
                  onChange={(event) => setUnitWeightInput(event.target.value)}
                  className={`${controlClass} text-right tabular-nums`}
                />
              </div>
              <div>
                <label htmlFor="wt-garment-qty" className={labelClass}>
                  Qté
                </label>
                <input
                  id="wt-garment-qty"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={200}
                  step={1}
                  value={garmentQtyInput}
                  onChange={(event) => setGarmentQtyInput(event.target.value)}
                  className={`${controlClass} text-center tabular-nums`}
                />
              </div>
              <button
                type="button"
                onClick={addGarmentLine}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 text-[13px] font-semibold text-zinc-800 dark:text-zinc-100 whitespace-nowrap shrink-0 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Ajouter</span>
              </button>
            </div>

            {/* Sélection du palier */}
            {tiers.length > 0 && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
                <div>
                  <label htmlFor="wt-tier-select" className={labelClass}>
                    Palier appliqué
                  </label>
                  <select
                    id="wt-tier-select"
                    value={selectedTierId}
                    onChange={(event) => setSelectedTierId(event.target.value)}
                    className={controlClass}
                  >
                    <option value="auto">Automatique (meilleur prix)</option>
                    {tiers.map((tier) => (
                      <option key={tier.id} value={tier.id}>
                        Jusqu’à {formatPressingWeight(tier.weightKg)} kg — {formatFCFA(tier.price)}
                      </option>
                    ))}
                  </select>
                </div>

                {tieredResult.quote && activeTier && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[12px] tabular-nums">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        {formatPressingWeight(tieredResult.quote.totalWeightKg)} kg /{' '}
                        {formatPressingWeight(activeTier.weightKg)} kg
                      </span>
                      <span
                        className={
                          hasExcessWeight
                            ? 'font-semibold text-amber-700 dark:text-amber-300'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }
                      >
                        {hasExcessWeight
                          ? `Excédent : ${formatPressingWeight(tieredResult.quote.excessWeightKg)} kg`
                          : `Reste ${formatPressingWeight(
                              Math.max(
                                0,
                                Math.round(
                                  (activeTier.weightKg - tieredResult.quote.totalWeightKg) * 100
                                ) / 100
                              )
                            )} kg`}
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={fillRatio}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700"
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          hasExcessWeight ? 'bg-amber-500' : 'bg-blue-600'
                        }`}
                        style={{ width: `${fillRatio}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Alerte recommandation d'un palier plus avantageux */}
            {tieredResult.quote?.recommendedTier && tieredResult.quote.savingsWithRecommended > 0 && (
              <div className="flex flex-col gap-2.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-3 text-[12.5px] text-blue-900 sm:flex-row sm:items-center sm:justify-between dark:border-blue-800/70 dark:bg-blue-950/35 dark:text-blue-200">
                <div className="flex items-start gap-2">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <span>
                    Le palier{' '}
                    <strong className="tabular-nums">
                      {formatPressingWeight(tieredResult.quote.recommendedTier.weightKg)} kg (
                      {formatFCFA(tieredResult.quote.recommendedTier.price)})
                    </strong>{' '}
                    fait économiser{' '}
                    <strong className="tabular-nums">
                      {formatFCFA(tieredResult.quote.savingsWithRecommended)}
                    </strong>{' '}
                    sur ce dépôt.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTierId(tieredResult.quote!.recommendedTier!.id)}
                  className="inline-flex h-8 items-center justify-center rounded-lg border border-blue-300 bg-white px-3 text-[12px] font-semibold text-blue-700 whitespace-nowrap shrink-0 hover:bg-blue-50 dark:border-blue-700 dark:bg-blue-900/50 dark:text-blue-100"
                >
                  Appliquer {formatPressingWeight(tieredResult.quote.recommendedTier.weightKg)} kg
                </button>
              </div>
            )}

            {/* Tableau épuré du dépôt */}
            {weightedLines.length === 0 ? (
              <p className="border-t border-dashed border-zinc-200 dark:border-zinc-800 py-6 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
                Ajoutez les vêtements déposés pour calculer automatiquement le poids total, le palier optimal et l’excédent éventuel.
              </p>
            ) : (
              <div className="overflow-x-auto border-t border-zinc-100 dark:border-zinc-800">
                <table className="w-full min-w-[500px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-zinc-100 dark:border-zinc-800 text-[12px] text-zinc-500 dark:text-zinc-400">
                      <th className="py-2 pr-3 font-medium">Vêtement</th>
                      <th className="py-2 px-2 text-right font-medium">Poids/pce</th>
                      <th className="py-2 px-2 text-center font-medium">Qté</th>
                      <th className="py-2 px-2 text-right font-medium">Total</th>
                      <th className="py-2 px-2 font-medium">Statut</th>
                      <th className="py-2 pl-2 w-9" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {weightedLines.map((line, index) => {
                      const allocation = tieredResult.quote?.allocations[index];
                      const hasLineExcess = (allocation?.excessCount ?? 0) > 0;
                      return (
                        <tr key={`${line.item.id}-${index}`} className="h-12">
                          <td className="py-1.5 pr-3 font-medium text-zinc-900 dark:text-zinc-100">
                            {line.item.name}
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <input
                              type="number"
                              aria-label={`Poids unitaire de ${line.item.name}`}
                              min={0.05}
                              max={50}
                              step={0.05}
                              value={line.unitWeightKg}
                              onChange={(event) => updateLineWeight(index, event.target.value)}
                              className="h-8 w-20 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-right text-[12.5px] tabular-nums focus:outline-none focus:border-blue-600"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="number"
                              aria-label={`Quantité de ${line.item.name}`}
                              min={1}
                              max={200}
                              step={1}
                              value={line.quantity}
                              onChange={(event) => updateLineQty(index, event.target.value)}
                              className="h-8 w-16 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-center text-[12.5px] tabular-nums focus:outline-none focus:border-blue-600"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-right tabular-nums text-zinc-600 dark:text-zinc-300">
                            {formatPressingWeight(line.unitWeightKg * line.quantity)} kg
                          </td>
                          <td className="py-1.5 px-2 text-[12px]">
                            {!allocation ? (
                              <span className="text-zinc-400">—</span>
                            ) : hasLineExcess ? (
                              <span className="font-medium text-amber-700 dark:text-amber-300 tabular-nums">
                                {allocation.includedCount > 0
                                  ? `${allocation.includedCount} inclus · `
                                  : ''}
                                {allocation.excessCount} excédent
                                {excessMode === 'per_garment'
                                  ? ` (+${formatFCFA(allocation.excessUnitPrice)}/pce)`
                                  : ''}
                              </span>
                            ) : (
                              <span className="text-zinc-500 dark:text-zinc-400">Inclus</span>
                            )}
                          </td>
                          <td className="py-1.5 pl-2 text-right">
                            <button
                              type="button"
                              aria-label={`Retirer ${line.item.name}`}
                              onClick={() => removeLine(index)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {tieredResult.error && (
              <p
                role="alert"
                className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
              >
                {tieredResult.error}
              </p>
            )}

            {/* Devis détaillé */}
            {tieredResult.quote && (
              <div
                aria-live="polite"
                className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-950/40 p-4 space-y-2 text-[13px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    Devis pour {tieredResult.quote.totalGarments} vêtement
                    {tieredResult.quote.totalGarments > 1 ? 's' : ''} (
                    {formatPressingWeight(tieredResult.quote.totalWeightKg)} kg)
                  </span>
                </div>
                <div className="space-y-1.5 pt-1">
                  {tieredResult.quote.blocks.map((block, idx) => (
                    <div
                      key={`${block.kind}-${block.item.id}-${idx}`}
                      className="flex items-center justify-between gap-3 text-zinc-600 dark:text-zinc-300"
                    >
                      <span>
                        {block.kind === 'forfait'
                          ? `Forfait ${formatPressingWeight(activeTier?.weightKg ?? block.weightKg)} kg (${block.garments ?? 0} pce${(block.garments ?? 0) > 1 ? 's' : ''})`
                          : block.kind === 'per_garment'
                            ? `Excédent : ${block.quantity} × ${block.item.name} (${formatFCFA(block.item.unitPrice)})`
                            : block.kind === 'extra'
                              ? `Kilos sup. : ${formatPressingWeight(block.weightKg)} kg × ${formatFCFA(block.item.unitPrice)}/kg`
                              : `${formatPressingWeight(block.weightKg)} kg × ${formatFCFA(block.item.unitPrice)}/kg`}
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
                          {formatFCFA(tieredResult.quote.total)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-amber-700 dark:text-amber-300">
                        <span>Majoration Express 24h (+{EXPRESS_SURCHARGE_PERCENT} %)</span>
                        <span className="font-semibold tabular-nums">
                          +{formatFCFA(calculateExpressSurcharge(tieredResult.quote.total))}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex items-center justify-between font-bold text-zinc-950 dark:text-zinc-50">
                    <span>{isExpress ? 'Total avec Express 24h' : 'Sous-total normal'}</span>
                    <span className="text-[15px] tabular-nums">
                      {formatFCFA(
                        isExpress
                          ? calculateExpressTotal(tieredResult.quote.total)
                          : tieredResult.quote.total
                      )}
                    </span>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={handleAddTieredToCart}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white whitespace-nowrap transition-colors hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Ajouter la prestation au panier</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div>
                <label htmlFor="direct-weight-input" className={labelClass}>
                  Poids total du linge confié (kg)
                </label>
                <span className="relative block">
                  <input
                    id="direct-weight-input"
                    type="number"
                    inputMode="decimal"
                    min={0.01}
                    step={0.1}
                    aria-label={`Poids en kilos pour ${service.label}`}
                    value={directWeight}
                    onChange={(event) => setDirectWeight(event.target.value)}
                    placeholder="Ex. 10"
                    className={`${controlClass} pr-10 text-[15px] font-bold tabular-nums`}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12.5px] font-semibold text-zinc-400">
                    kg
                  </span>
                </span>
              </div>
              <button
                type="button"
                onClick={handleAddDirectToCart}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Ajouter la prestation au panier</span>
              </button>
            </div>

            {directWeight.trim() && directResult.error && (
              <p
                role="alert"
                className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
              >
                {directResult.error}
              </p>
            )}

            {directQuote && (
              <div
                aria-live="polite"
                className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-950/40 p-4 space-y-2 text-[13px]"
              >
                <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Calcul pour {formatPressingWeight(directQuote.weightKg)} kg
                </p>
                <div className="space-y-1.5">
                  {directQuote.blocks.map((block) => (
                    <div
                      key={block.kind}
                      className="flex items-center justify-between gap-3 text-zinc-600 dark:text-zinc-300"
                    >
                      <span>
                        {block.kind === 'forfait'
                          ? `1 forfait (${formatPressingWeight(block.weightKg)} kg couverts)`
                          : `${formatPressingWeight(block.weightKg)} kg × ${formatFCFA(block.item.unitPrice)}/kg`}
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
                          {formatFCFA(directQuote.total)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-amber-700 dark:text-amber-300">
                        <span>Majoration Express 24h (+{EXPRESS_SURCHARGE_PERCENT} %)</span>
                        <span className="font-semibold tabular-nums">
                          +{formatFCFA(calculateExpressSurcharge(directQuote.total))}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex items-center justify-between font-bold text-zinc-950 dark:text-zinc-50">
                    <span>{isExpress ? 'Total avec Express 24h' : 'Sous-total normal'}</span>
                    <span className="text-[15px] tabular-nums">
                      {formatFCFA(
                        isExpress ? calculateExpressTotal(directQuote.total) : directQuote.total
                      )}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
