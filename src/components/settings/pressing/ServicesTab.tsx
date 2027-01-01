import React, { useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Plus, Save, Trash2 } from 'lucide-react';
import { formatFCFA } from '../../../data/demoData';
import {
  MAX_PRESSING_BUNDLE_GARMENTS,
  MAX_PRESSING_PRICE_XOF,
  MAX_PRESSING_SERVICES,
  MAX_PRESSING_TIERS,
  MAX_PRESSING_WEIGHT_KG,
  MIN_PRESSING_BUNDLE_GARMENTS,
  formatGarmentCount,
  formatPressingWeight,
  getEffectiveWeightTiers,
  getPressingExcessPricingMode,
  getPressingPricingMode,
  quotePressingGarmentBundle,
} from '../../../lib/pressing';
import type {
  PressingExcessPricingMode,
  PressingGarmentTier,
  PressingPricingMode,
  PressingServiceType,
  PressingSettings,
  PressingWeightTier,
  ProcessingServiceKind,
} from '../../../types';
import {
  EXCESS_PRICING_OPTIONS,
  NEW_ID,
  PRICING_MODE_OPTIONS,
  SERVICE_KIND_OPTIONS,
  fieldInputClass,
  fieldLabelClass,
  fieldSelectClass,
  formatServiceExcessShort,
  formatServiceSummary,
  parseOptionalPositiveNumber,
  pricingModeLabel,
  secondaryBtnClass,
  serviceKindLabel,
  slugify,
} from './shared';

interface ServicesTabProps {
  draft: PressingSettings;
  patchDraft: (updater: (current: PressingSettings) => PressingSettings) => void;
  setError: (message: string | null) => void;
  onSwitchToPricing: (serviceId: string) => void;
}

export const ServicesTab: React.FC<ServicesTabProps> = ({
  draft,
  patchDraft,
  setError,
  onSwitchToPricing,
}) => {
  const unitServices = useMemo(
    () => draft.services.filter((service) => getPressingPricingMode(service) === 'unit'),
    [draft.services]
  );

  const [selectedId, setSelectedId] = useState<string>(() => draft.services[0]?.id ?? NEW_ID);
  const [mobileEditing, setMobileEditing] = useState(false);

  const initial = draft.services[0];
  const [label, setLabel] = useState(() => initial?.label ?? '');
  const [kind, setKind] = useState<ProcessingServiceKind>(() => initial?.serviceKind ?? 'wash');
  const [mode, setMode] = useState<PressingPricingMode>(() => getPressingPricingMode(initial));
  const [kiloPrice, setKiloPrice] = useState(() =>
    initial?.kiloPrice !== undefined ? String(initial.kiloPrice) : ''
  );
  const [packageWeight, setPackageWeight] = useState(() =>
    initial?.packageWeightKg !== undefined ? String(initial.packageWeightKg) : ''
  );
  const [packagePrice, setPackagePrice] = useState(() =>
    initial?.packagePrice !== undefined ? String(initial.packagePrice) : ''
  );
  const [extraKiloPrice, setExtraKiloPrice] = useState(() =>
    initial?.extraKiloPrice !== undefined ? String(initial.extraKiloPrice) : ''
  );
  const [weightTiers, setWeightTiers] = useState<PressingWeightTier[]>(() =>
    getEffectiveWeightTiers(initial)
  );
  const [newWtKg, setNewWtKg] = useState('');
  const [newWtPrice, setNewWtPrice] = useState('');
  const [excessMode, setExcessMode] = useState<PressingExcessPricingMode>(() =>
    getPressingExcessPricingMode(initial)
  );
  const [excessServiceId, setExcessServiceId] = useState(() => initial?.excessServiceId ?? '');
  const [garmentTiers, setGarmentTiers] = useState<PressingGarmentTier[]>(() => [
    ...(initial?.garmentTiers ?? []),
  ]);
  const [newGtCount, setNewGtCount] = useState('');
  const [newGtPrice, setNewGtPrice] = useState('');
  const [extraGarmentPrice, setExtraGarmentPrice] = useState(() =>
    initial?.extraGarmentPrice !== undefined ? String(initial.extraGarmentPrice) : ''
  );
  const [simCount, setSimCount] = useState('25');
  const [description, setDescription] = useState(() => initial?.description ?? '');
  const [active, setActive] = useState(() => initial?.isActive !== false);
  const [inspection, setInspection] = useState(() => initial?.requiresInspection === true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadService = (id: string, source = draft.services, openOnMobile = true) => {
    setSelectedId(id);
    setFeedback(null);
    setError(null);
    setNewWtKg('');
    setNewWtPrice('');
    setNewGtCount('');
    setNewGtPrice('');
    if (id === NEW_ID) {
      setLabel('');
      setKind('wash');
      setMode('unit');
      setKiloPrice('');
      setPackageWeight('');
      setPackagePrice('');
      setExtraKiloPrice('');
      setWeightTiers([]);
      setExcessMode('per_garment');
      setExcessServiceId(unitServices[0]?.id ?? '');
      setGarmentTiers([]);
      setExtraGarmentPrice('');
      setDescription('');
      setActive(true);
      setInspection(false);
    } else {
      const found = source.find((s) => s.id === id);
      if (found) {
        setLabel(found.label);
        setKind(found.serviceKind ?? 'wash');
        setMode(getPressingPricingMode(found));
        setKiloPrice(found.kiloPrice !== undefined ? String(found.kiloPrice) : '');
        setPackageWeight(found.packageWeightKg !== undefined ? String(found.packageWeightKg) : '');
        setPackagePrice(found.packagePrice !== undefined ? String(found.packagePrice) : '');
        setExtraKiloPrice(found.extraKiloPrice !== undefined ? String(found.extraKiloPrice) : '');
        setWeightTiers(getEffectiveWeightTiers(found));
        setExcessMode(getPressingExcessPricingMode(found));
        setExcessServiceId(found.excessServiceId ?? '');
        setGarmentTiers([...(found.garmentTiers ?? [])].sort((a, b) => a.garments - b.garments));
        setExtraGarmentPrice(
          found.extraGarmentPrice !== undefined ? String(found.extraGarmentPrice) : ''
        );
        setDescription(found.description ?? '');
        setActive(found.isActive !== false);
        setInspection(found.requiresInspection === true);
      }
    }
    if (openOnMobile) setMobileEditing(true);
  };

  const addWeightTier = () => {
    setError(null);
    const kg = parseOptionalPositiveNumber(newWtKg);
    const price = parseOptionalPositiveNumber(newWtPrice);
    if (kg === undefined || kg === 'invalid' || kg <= 0 || kg > MAX_PRESSING_WEIGHT_KG) {
      setError('Poids de palier invalide (ex. 10 kg).');
      return;
    }
    if (price === undefined || price === 'invalid' || price > MAX_PRESSING_PRICE_XOF) {
      setError('Prix de palier invalide (ex. 5000).');
      return;
    }
    const roundedKg = Math.round(kg * 100) / 100;
    if (weightTiers.some((t) => t.weightKg === roundedKg)) {
      setError(`Le palier ${formatPressingWeight(roundedKg)} kg existe déjà.`);
      return;
    }
    if (weightTiers.length >= MAX_PRESSING_TIERS) {
      setError(`Maximum ${MAX_PRESSING_TIERS} paliers.`);
      return;
    }
    const nextTier: PressingWeightTier = {
      id: `wt-${String(roundedKg).replace('.', '_')}`,
      weightKg: roundedKg,
      price: Math.round(price),
    };
    setWeightTiers((curr) => [...curr, nextTier].sort((a, b) => a.weightKg - b.weightKg));
    setNewWtKg('');
    setNewWtPrice('');
    setFeedback(null);
  };

  const addGarmentTier = () => {
    setError(null);
    const countRaw = parseOptionalPositiveNumber(newGtCount);
    const price = parseOptionalPositiveNumber(newGtPrice);
    const count = countRaw !== undefined && countRaw !== 'invalid' ? Math.round(countRaw) : NaN;
    if (
      !Number.isFinite(count) ||
      count < MIN_PRESSING_BUNDLE_GARMENTS ||
      count > MAX_PRESSING_BUNDLE_GARMENTS
    ) {
      setError(
        `Nombre entre ${MIN_PRESSING_BUNDLE_GARMENTS} et ${MAX_PRESSING_BUNDLE_GARMENTS}.`
      );
      return;
    }
    if (price === undefined || price === 'invalid' || price > MAX_PRESSING_PRICE_XOF) {
      setError('Prix du forfait invalide (ex. 2000).');
      return;
    }
    if (garmentTiers.some((t) => t.garments === count)) {
      setError(`Le palier ${formatGarmentCount(count)} existe déjà.`);
      return;
    }
    if (garmentTiers.length >= MAX_PRESSING_TIERS) {
      setError(`Maximum ${MAX_PRESSING_TIERS} paliers.`);
      return;
    }
    const nextTier: PressingGarmentTier = {
      id: `gt-${count}`,
      garments: count,
      price: Math.round(price),
    };
    setGarmentTiers((curr) => [...curr, nextTier].sort((a, b) => a.garments - b.garments));
    setNewGtCount('');
    setNewGtPrice('');
    setFeedback(null);
  };

  const bundleSimulation = useMemo(() => {
    if (mode !== 'garment_bundle') return null;
    const extraParsed = parseOptionalPositiveNumber(extraGarmentPrice);
    const previewService: PressingServiceType = {
      id: 'preview',
      label: label.trim() || 'Forfait',
      pricingMode: 'garment_bundle',
      garmentTiers,
      ...(extraParsed !== undefined && extraParsed !== 'invalid' && extraParsed > 0
        ? { extraGarmentPrice: Math.round(extraParsed) }
        : {}),
    };
    const count = Math.round(Number(simCount));
    if (!Number.isFinite(count) || count <= 0) return null;
    return quotePressingGarmentBundle(previewService, count);
  }, [mode, garmentTiers, extraGarmentPrice, label, simCount]);

  const applyForm = () => {
    const cleanLabel = label.trim().replace(/\s+/g, ' ');
    if (!cleanLabel) {
      setError('Indiquez un nom de service.');
      return;
    }
    const duplicate = draft.services.some(
      (s) => s.id !== selectedId && s.label.trim().toLowerCase() === cleanLabel.toLowerCase()
    );
    if (duplicate) {
      setError(`« ${cleanLabel} » existe déjà.`);
      return;
    }

    const parsedKilo = parseOptionalPositiveNumber(kiloPrice);
    const parsedExtraKilo = parseOptionalPositiveNumber(extraKiloPrice);
    const parsedExtraGarment = parseOptionalPositiveNumber(extraGarmentPrice);
    const sortedWt = [...weightTiers].sort((a, b) => a.weightKg - b.weightKg);
    const sortedGt = [...garmentTiers].sort((a, b) => a.garments - b.garments);

    if (mode === 'kilo') {
      if (sortedWt.length === 0 && (parsedKilo === undefined || parsedKilo === 'invalid')) {
        setError('Saisissez un prix/kg ou ajoutez un palier.');
        return;
      }
      if (parsedKilo === 'invalid' || parsedExtraKilo === 'invalid') {
        setError('Prix au kilo invalide.');
        return;
      }
    }
    if (mode === 'forfait') {
      if (sortedWt.length === 0) {
        const legW = parseOptionalPositiveNumber(packageWeight);
        const legP = parseOptionalPositiveNumber(packagePrice);
        if (legW === undefined || legW === 'invalid' || legW <= 0 || legP === undefined || legP === 'invalid') {
          setError('Ajoutez au moins un palier (ex. 10 kg = 5 000 FCFA).');
          return;
        }
        sortedWt.push({
          id: `wt-${String(Math.round(legW * 100) / 100).replace('.', '_')}`,
          weightKg: Math.round(legW * 100) / 100,
          price: Math.round(legP),
        });
      }
      if (parsedExtraKilo === 'invalid') {
        setError('Prix du kilo sup. invalide.');
        return;
      }
    }
    if (mode === 'garment_bundle') {
      if (parsedExtraGarment === 'invalid') {
        setError('Prix du vêtement sup. invalide.');
        return;
      }
      if (sortedGt.length === 0 && parsedExtraGarment === undefined) {
        setError('Ajoutez au moins un palier (ex. 20 vêt. = 2 000 FCFA).');
        return;
      }
    }

    const firstWt = sortedWt[0];
    const baseFields: PressingServiceType = {
      id: selectedId === NEW_ID ? '' : selectedId,
      label: cleanLabel,
      serviceKind: kind,
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(active ? {} : { isActive: false }),
      ...(inspection ? { requiresInspection: true } : {}),
      ...(mode === 'kilo'
        ? {
            pricingMode: 'kilo' as const,
            ...(parsedKilo !== undefined && parsedKilo !== 'invalid'
              ? { kiloPrice: Math.round(parsedKilo) }
              : {}),
            ...(sortedWt.length > 0 ? { weightTiers: sortedWt } : {}),
            ...(excessMode === 'per_garment'
              ? {
                  excessPricingMode: 'per_garment' as const,
                  ...(excessServiceId ? { excessServiceId } : {}),
                }
              : parsedExtraKilo !== undefined
                ? { extraKiloPrice: Math.round(parsedExtraKilo as number) }
                : {}),
          }
        : mode === 'forfait'
          ? {
              pricingMode: 'forfait' as const,
              weightTiers: sortedWt,
              ...(firstWt ? { packageWeightKg: firstWt.weightKg, packagePrice: firstWt.price } : {}),
              ...(excessMode === 'per_garment'
                ? {
                    excessPricingMode: 'per_garment' as const,
                    ...(excessServiceId ? { excessServiceId } : {}),
                  }
                : parsedExtraKilo !== undefined
                  ? { extraKiloPrice: Math.round(parsedExtraKilo as number) }
                  : {}),
            }
          : mode === 'garment_bundle'
            ? {
                pricingMode: 'garment_bundle' as const,
                garmentTiers: sortedGt,
                ...(parsedExtraGarment !== undefined
                  ? { extraGarmentPrice: Math.round(parsedExtraGarment as number) }
                  : {}),
              }
            : {}),
    };

    if (selectedId === NEW_ID) {
      if (draft.services.length >= MAX_PRESSING_SERVICES) {
        setError(`Maximum ${MAX_PRESSING_SERVICES} services.`);
        return;
      }
      const used = new Set(draft.services.map((s) => s.id));
      let id = slugify(cleanLabel) || `svc_${draft.services.length + 1}`;
      let suffix = 2;
      while (used.has(id)) {
        id = `${slugify(cleanLabel) || 'svc'}_${suffix}`;
        suffix += 1;
      }
      const nextServices = [...draft.services, { ...baseFields, id }];
      patchDraft((curr) => ({ ...curr, services: nextServices }));
      loadService(id, nextServices, true);
      setFeedback(`« ${cleanLabel} » ajouté.`);
    } else {
      const nextServices = draft.services.map((s) =>
        s.id === selectedId
          ? {
              ...s,
              ...baseFields,
              pricingMode: baseFields.pricingMode,
              kiloPrice: baseFields.kiloPrice,
              packageWeightKg: baseFields.packageWeightKg,
              packagePrice: baseFields.packagePrice,
              extraKiloPrice: baseFields.extraKiloPrice,
              weightTiers: baseFields.weightTiers,
              excessPricingMode: baseFields.excessPricingMode,
              excessServiceId: baseFields.excessServiceId,
              garmentTiers: baseFields.garmentTiers,
              extraGarmentPrice: baseFields.extraGarmentPrice,
              description: baseFields.description,
              isActive: baseFields.isActive,
              requiresInspection: baseFields.requiresInspection,
            }
          : s
      );
      patchDraft((curr) => ({ ...curr, services: nextServices }));
      setFeedback(`« ${cleanLabel} » mis à jour.`);
    }
  };

  const removeService = (serviceId: string) => {
    if (draft.services.length <= 1) return;
    const nextServices = draft.services.filter((s) => s.id !== serviceId);
    patchDraft((curr) => ({ ...curr, services: nextServices }));
    loadService(nextServices[0]?.id ?? NEW_ID, nextServices, false);
    setMobileEditing(false);
    setFeedback('Service retiré.');
  };

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,310px)_1fr] lg:divide-x lg:divide-zinc-200 dark:lg:divide-zinc-800">
      {/* Liste des services */}
      <div className={`${mobileEditing ? 'hidden lg:block' : 'block'} lg:pr-5 space-y-3`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[14.5px] font-bold text-zinc-950 dark:text-zinc-50">
              Services pressing
            </h3>
            <p className="text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {draft.services.length} / {MAX_PRESSING_SERVICES}
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadService(NEW_ID)}
            className="inline-flex h-9 items-center gap-1 rounded-lg bg-blue-600 px-3 text-[12.5px] font-semibold text-white hover:bg-blue-700 active:scale-[0.98]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Ajouter</span>
          </button>
        </div>

        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 border-t border-zinc-100 dark:border-zinc-800">
          {draft.services.map((service) => {
            const isSelected = service.id === selectedId;
            const excess = formatServiceExcessShort(service);
            return (
              <li key={service.id}>
                <button
                  type="button"
                  onClick={() => loadService(service.id)}
                  className={`flex w-full min-h-[60px] items-center justify-between gap-3 px-2.5 py-2.5 text-left transition-colors rounded-lg ${
                    isSelected
                      ? 'bg-blue-50/80 dark:bg-blue-950/30'
                      : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                      {service.label}
                    </p>
                    <p className="text-[12px] text-zinc-500 dark:text-zinc-400 truncate">
                      {serviceKindLabel(service.serviceKind)}
                      <span aria-hidden="true"> · </span>
                      {pricingModeLabel(getPressingPricingMode(service))}
                      {service.isActive === false && (
                        <>
                          <span aria-hidden="true"> · </span>
                          Inactif
                        </>
                      )}
                    </p>
                    <p className="text-[12px] font-medium text-zinc-700 dark:text-zinc-300 tabular-nums truncate">
                      {formatServiceSummary(service)}
                      {excess ? ` · ${excess}` : ''}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400 lg:hidden" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Formulaire compact */}
      <div className={`${mobileEditing ? 'block' : 'hidden lg:block'} lg:pl-6 space-y-4`}>
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileEditing(false)}
              aria-label="Retour à la liste des services"
              className="lg:hidden inline-flex h-10 w-10 -ml-2 items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <h3 className="truncate text-[14.5px] font-bold text-zinc-950 dark:text-zinc-50">
              {selectedId === NEW_ID ? 'Nouveau service' : label || 'Modifier le service'}
            </h3>
          </div>
          {selectedId !== NEW_ID && mode === 'unit' && (
            <button
              type="button"
              onClick={() => onSwitchToPricing(selectedId)}
              className="text-[12.5px] font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Prix / vêt.
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div>
            <label htmlFor="svc-label" className={fieldLabelClass}>
              Nom
            </label>
            <input
              id="svc-label"
              type="text"
              maxLength={40}
              value={label}
              placeholder="Ex. Nettoyage à sec"
              onChange={(e) => {
                setLabel(e.target.value);
                setFeedback(null);
              }}
              className={fieldInputClass}
            />
          </div>

          <div>
            <label htmlFor="svc-kind" className={fieldLabelClass}>
              Type
            </label>
            <select
              id="svc-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as ProcessingServiceKind)}
              className={fieldSelectClass}
            >
              {SERVICE_KIND_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="svc-mode" className={fieldLabelClass}>
              Facturation
            </label>
            <select
              id="svc-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as PressingPricingMode)}
              className={fieldSelectClass}
            >
              {PRICING_MODE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="svc-description" className={fieldLabelClass}>
              Note (facultatif)
            </label>
            <input
              id="svc-description"
              type="text"
              maxLength={120}
              value={description}
              placeholder="Ex. Soin délicat"
              onChange={(e) => setDescription(e.target.value)}
              className={fieldInputClass}
            />
          </div>

          {mode === 'kilo' && (
            <div className="sm:col-span-2">
              <label htmlFor="svc-kilo-price" className={fieldLabelClass}>
                Prix / kg de base (FCFA{weightTiers.length > 0 ? ', fac.' : ''})
              </label>
              <input
                id="svc-kilo-price"
                type="number"
                min={0}
                max={MAX_PRESSING_PRICE_XOF}
                step={50}
                inputMode="numeric"
                value={kiloPrice}
                placeholder={weightTiers.length > 0 ? 'Optionnel' : '600'}
                onChange={(e) => setKiloPrice(e.target.value)}
                className={`${fieldInputClass} tabular-nums`}
              />
            </div>
          )}
        </div>

        {/* Paliers au nombre de vêtements */}
        {mode === 'garment_bundle' && (
          <div className="space-y-3 border-t border-zinc-100 dark:border-zinc-800 pt-4">
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                Paliers (ex. 20 vêt. = 2 000 FCFA)
              </h4>
              <span className="text-[12px] text-zinc-500 tabular-nums">
                {garmentTiers.length}/{MAX_PRESSING_TIERS}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-end">
              <div>
                <label htmlFor="new-gt-count" className={fieldLabelClass}>Vêtements</label>
                <input
                  id="new-gt-count"
                  type="number"
                  min={MIN_PRESSING_BUNDLE_GARMENTS}
                  max={MAX_PRESSING_BUNDLE_GARMENTS}
                  inputMode="numeric"
                  value={newGtCount}
                  placeholder="20"
                  onChange={(e) => setNewGtCount(e.target.value)}
                  className={`${fieldInputClass} tabular-nums`}
                />
              </div>
              <div>
                <label htmlFor="new-gt-price" className={fieldLabelClass}>Prix (FCFA)</label>
                <input
                  id="new-gt-price"
                  type="number"
                  min={0}
                  max={MAX_PRESSING_PRICE_XOF}
                  step={100}
                  inputMode="numeric"
                  value={newGtPrice}
                  placeholder="2000"
                  onChange={(e) => setNewGtPrice(e.target.value)}
                  className={`${fieldInputClass} tabular-nums`}
                />
              </div>
              <button
                type="button"
                onClick={addGarmentTier}
                className={`${secondaryBtnClass} col-span-2 sm:col-span-1 w-full`}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Ajouter palier</span>
              </button>
            </div>

            {garmentTiers.length > 0 && (
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 border-t border-zinc-100 dark:border-zinc-800">
                {garmentTiers.map((tier) => (
                  <li key={tier.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                        {formatGarmentCount(tier.garments)}
                      </p>
                      <p className="text-[11.5px] text-zinc-500 tabular-nums">
                        {formatFCFA(Math.round(tier.price / tier.garments))} / vêt.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        aria-label={`Prix pour ${formatGarmentCount(tier.garments)}`}
                        min={0}
                        max={MAX_PRESSING_PRICE_XOF}
                        step={100}
                        inputMode="numeric"
                        value={tier.price}
                        onChange={(e) => {
                          const parsed = Math.round(Number(e.target.value.replace(/[\s\u00a0]/g, '')));
                          if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_PRESSING_PRICE_XOF) return;
                          setGarmentTiers((c) => c.map((t) => (t.id === tier.id ? { ...t, price: parsed } : t)));
                        }}
                        className="h-9 w-24 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-right text-[13px] tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setGarmentTiers((c) => c.filter((t) => t.id !== tier.id))}
                        aria-label={`Retirer ${formatGarmentCount(tier.garments)}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label htmlFor="svc-extra-garment" className={fieldLabelClass}>
                  Vêtement sup. (FCFA)
                </label>
                <input
                  id="svc-extra-garment"
                  type="number"
                  min={0}
                  max={MAX_PRESSING_PRICE_XOF}
                  step={50}
                  inputMode="numeric"
                  value={extraGarmentPrice}
                  placeholder="Optionnel"
                  onChange={(e) => setExtraGarmentPrice(e.target.value)}
                  className={`${fieldInputClass} tabular-nums`}
                />
              </div>
              <div className="flex items-end gap-2">
                <div className="w-20 shrink-0">
                  <label htmlFor="sim-garment-count" className={fieldLabelClass}>Test</label>
                  <input
                    id="sim-garment-count"
                    type="number"
                    min={1}
                    max={MAX_PRESSING_BUNDLE_GARMENTS}
                    inputMode="numeric"
                    value={simCount}
                    onChange={(e) => setSimCount(e.target.value)}
                    className={`${fieldInputClass} text-center tabular-nums px-1.5`}
                  />
                </div>
                <p className="pb-2.5 text-[12.5px] text-zinc-600 dark:text-zinc-400 tabular-nums truncate">
                  {bundleSimulation?.quote
                    ? `= ${formatFCFA(bundleSimulation.quote.total)}`
                    : '—'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Paliers de poids + excédent */}
        {(mode === 'kilo' || mode === 'forfait') && (
          <div className="space-y-3 border-t border-zinc-100 dark:border-zinc-800 pt-4">
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                Paliers de poids (ex. 10 kg = 5 000 FCFA)
              </h4>
              <span className="text-[12px] text-zinc-500 tabular-nums">
                {weightTiers.length}/{MAX_PRESSING_TIERS}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-end">
              <div>
                <label htmlFor="new-wt-kg" className={fieldLabelClass}>Poids (kg)</label>
                <input
                  id="new-wt-kg"
                  type="number"
                  min={0.1}
                  max={MAX_PRESSING_WEIGHT_KG}
                  step={0.5}
                  inputMode="decimal"
                  value={newWtKg}
                  placeholder="10"
                  onChange={(e) => setNewWtKg(e.target.value)}
                  className={`${fieldInputClass} tabular-nums`}
                />
              </div>
              <div>
                <label htmlFor="new-wt-price" className={fieldLabelClass}>Prix (FCFA)</label>
                <input
                  id="new-wt-price"
                  type="number"
                  min={0}
                  max={MAX_PRESSING_PRICE_XOF}
                  step={100}
                  inputMode="numeric"
                  value={newWtPrice}
                  placeholder="5000"
                  onChange={(e) => setNewWtPrice(e.target.value)}
                  className={`${fieldInputClass} tabular-nums`}
                />
              </div>
              <button
                type="button"
                onClick={addWeightTier}
                className={`${secondaryBtnClass} col-span-2 sm:col-span-1 w-full`}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Ajouter palier</span>
              </button>
            </div>

            {weightTiers.length > 0 && (
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 border-t border-zinc-100 dark:border-zinc-800">
                {weightTiers.map((tier) => (
                  <li key={tier.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                        Jusqu’à {formatPressingWeight(tier.weightKg)} kg
                      </p>
                      <p className="text-[11.5px] text-zinc-500 tabular-nums">
                        {formatFCFA(Math.round(tier.price / tier.weightKg))} / kg
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        aria-label={`Prix pour ${formatPressingWeight(tier.weightKg)} kg`}
                        min={0}
                        max={MAX_PRESSING_PRICE_XOF}
                        step={100}
                        inputMode="numeric"
                        value={tier.price}
                        onChange={(e) => {
                          const parsed = Math.round(Number(e.target.value.replace(/[\s\u00a0]/g, '')));
                          if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_PRESSING_PRICE_XOF) return;
                          setWeightTiers((c) => c.map((t) => (t.id === tier.id ? { ...t, price: parsed } : t)));
                        }}
                        className="h-9 w-24 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-right text-[13px] tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setWeightTiers((c) => c.filter((t) => t.id !== tier.id))}
                        aria-label={`Retirer ${formatPressingWeight(tier.weightKg)} kg`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label htmlFor="svc-excess-mode" className={fieldLabelClass}>Excédent</label>
                <select
                  id="svc-excess-mode"
                  value={excessMode}
                  onChange={(e) => setExcessMode(e.target.value as PressingExcessPricingMode)}
                  className={fieldSelectClass}
                >
                  {EXCESS_PRICING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              {excessMode === 'per_garment' ? (
                <div>
                  <label htmlFor="svc-excess-service" className={fieldLabelClass}>Tarif appliqué</label>
                  <select
                    id="svc-excess-service"
                    value={excessServiceId}
                    onChange={(e) => setExcessServiceId(e.target.value)}
                    className={fieldSelectClass}
                  >
                    <option value="">Prix de base</option>
                    {unitServices.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label htmlFor="svc-extra-kilo" className={fieldLabelClass}>Kilo sup. (FCFA)</label>
                  <input
                    id="svc-extra-kilo"
                    type="number"
                    min={0}
                    max={MAX_PRESSING_PRICE_XOF}
                    step={50}
                    inputMode="numeric"
                    value={extraKiloPrice}
                    placeholder="Optionnel"
                    onChange={(e) => setExtraKiloPrice(e.target.value)}
                    className={`${fieldInputClass} tabular-nums`}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
            <span className="text-[13px] font-medium text-zinc-900 dark:text-zinc-100">
              Actif au comptoir
            </span>
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="h-4 w-4 rounded accent-blue-600"
            />
          </label>
          <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
            <span className="text-[13px] font-medium text-zinc-900 dark:text-zinc-100">
              Diagnostic requis
            </span>
            <input
              type="checkbox"
              checked={inspection}
              onChange={(e) => setInspection(e.target.checked)}
              className="h-4 w-4 rounded accent-blue-600"
            />
          </label>
        </div>

        {feedback && (
          <p className="text-[12.5px] font-medium text-blue-600 dark:text-blue-400">
            {feedback} — pensez à enregistrer.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {selectedId !== NEW_ID ? (
            <button
              type="button"
              onClick={() => removeService(selectedId)}
              disabled={draft.services.length <= 1}
              className={`${secondaryBtnClass} text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30`}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Supprimer</span>
            </button>
          ) : (
            <span />
          )}

          <button type="button" onClick={applyForm} className={secondaryBtnClass}>
            {selectedId === NEW_ID ? (
              <Plus className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{selectedId === NEW_ID ? 'Ajouter' : 'Appliquer'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
