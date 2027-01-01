import React, { useMemo, useState } from 'react';
import { AlertCircle, Loader2, Plus, RefreshCw } from 'lucide-react';
import { formatFCFA } from '../../data/demoData';
import type { RemoteCatalogItem } from '../../lib/supabaseCatalog';

export type CustomerServiceQuality = 'standard' | 'express';

export interface CustomerPrestationSelection {
  item: RemoteCatalogItem;
  serviceTypeLabel: string;
  quantity: number;
  color: string;
  isExpress: boolean;
}

interface ParsedCatalogItem {
  item: RemoteCatalogItem;
  category: 'pressing' | 'blanchisserie';
  serviceTypeLabel: string;
  articleLabel: string;
}

const CATEGORY_LABELS: Record<'pressing' | 'blanchisserie', string> = {
  pressing: 'Pressing',
  blanchisserie: 'Blanchisserie',
};

const parseCatalogItem = (item: RemoteCatalogItem): ParsedCatalogItem => {
  const category: 'pressing' | 'blanchisserie' =
    item.serviceCategory === 'blanchisserie' ? 'blanchisserie' : 'pressing';

  const parts = item.name.split(' — ').map((part) => part.trim()).filter(Boolean);
  const hasSeparator = parts.length >= 2;

  if (category === 'pressing') {
    const serviceTypeLabel =
      item.description?.trim() || (hasSeparator ? parts[parts.length - 1] : 'Standard');
    const articleLabel = hasSeparator ? parts.slice(0, -1).join(' — ') : item.name;
    return { item, category, serviceTypeLabel, articleLabel };
  }

  // Blanchisserie : « Forfait 20 vêtements — Lavage simple » ou « Repassage — Chemise »
  const firstIsIron = parts[0]?.toLowerCase() === 'repassage';
  if (hasSeparator && firstIsIron) {
    return {
      item,
      category,
      serviceTypeLabel: parts[0],
      articleLabel: parts.slice(1).join(' — '),
    };
  }
  const serviceTypeLabel = hasSeparator
    ? parts[parts.length - 1]
    : item.description?.trim() || 'Blanchisserie';
  const articleLabel = hasSeparator ? parts.slice(0, -1).join(' — ') : item.name;
  return { item, category, serviceTypeLabel, articleLabel };
};

const formatUnitSuffix = (item: RemoteCatalogItem): string => {
  if (item.pricingType === 'kilo') return ' / kg';
  if (item.unitLabel) return ` / ${item.unitLabel}`;
  return '';
};

const labelClass = 'block text-[12px] font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5';
const controlClass =
  'h-10 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-[13px] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 transition-colors focus:outline-none focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25 disabled:cursor-not-allowed disabled:opacity-60';

interface CustomerPrestationsFormProps {
  shopId: string;
  catalog: RemoteCatalogItem[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onAdd: (selection: CustomerPrestationSelection) => void;
  cartCountByKey: Map<string, number>;
}

/**
 * Formulaire léger et fluide de sélection des prestations côté client.
 * Alimenté directement par le catalogue réel de l'agence :
 * - Type de service (Pressing / Blanchisserie)
 * - Qualité / traitement (selon les prestations réellement publiées)
 * - Article ou forfait
 * - Niveau de délai (Standard / Express 24h)
 * - Quantité (ou poids en kg) et couleur facultative
 */
export const CustomerPrestationsForm: React.FC<CustomerPrestationsFormProps> = ({
  shopId,
  catalog,
  loading,
  error,
  onRefresh,
  onAdd,
  cartCountByKey,
}) => {
  const parsedItems = useMemo(
    () => catalog.filter((item) => Boolean(item.legacyKey)).map(parseCatalogItem),
    [catalog]
  );

  const availableCategories = useMemo(() => {
    const present = new Set<'pressing' | 'blanchisserie'>();
    for (const entry of parsedItems) present.add(entry.category);
    return Array.from(present);
  }, [parsedItems]);

  const [selectedCategory, setSelectedCategory] = useState<'pressing' | 'blanchisserie' | ''>('');
  const [selectedTreatment, setSelectedTreatment] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [serviceQuality, setServiceQuality] = useState<CustomerServiceQuality>('standard');
  const [quantityInput, setQuantityInput] = useState('1');
  const [color, setColor] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const effectiveCategory = useMemo<'pressing' | 'blanchisserie' | ''>(() => {
    if (selectedCategory && availableCategories.includes(selectedCategory)) {
      return selectedCategory;
    }
    return availableCategories[0] ?? '';
  }, [selectedCategory, availableCategories]);

  const itemsInCategory = useMemo(
    () =>
      effectiveCategory
        ? parsedItems.filter((entry) => entry.category === effectiveCategory)
        : parsedItems,
    [parsedItems, effectiveCategory]
  );

  const availableTreatments = useMemo(() => {
    const labels: string[] = [];
    const seen = new Set<string>();
    for (const entry of itemsInCategory) {
      if (!seen.has(entry.serviceTypeLabel)) {
        seen.add(entry.serviceTypeLabel);
        labels.push(entry.serviceTypeLabel);
      }
    }
    return labels;
  }, [itemsInCategory]);

  const effectiveTreatment = useMemo(() => {
    if (selectedTreatment && availableTreatments.includes(selectedTreatment)) {
      return selectedTreatment;
    }
    return availableTreatments[0] ?? '';
  }, [selectedTreatment, availableTreatments]);

  const matchingArticles = useMemo(
    () =>
      effectiveTreatment
        ? itemsInCategory.filter((entry) => entry.serviceTypeLabel === effectiveTreatment)
        : itemsInCategory,
    [itemsInCategory, effectiveTreatment]
  );

  const effectiveEntry = useMemo(() => {
    if (selectedItemId) {
      const exact = matchingArticles.find((entry) => entry.item.id === selectedItemId);
      if (exact) return exact;
    }
    return matchingArticles[0] ?? null;
  }, [matchingArticles, selectedItemId]);

  const isKilo = effectiveEntry?.item.pricingType === 'kilo';
  const parsedQuantity = useMemo(() => {
    const raw = Number(quantityInput.replace(',', '.'));
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return isKilo ? Math.round(raw * 100) / 100 : Math.round(raw);
  }, [quantityInput, isKilo]);

  const isExpress = serviceQuality === 'express';
  const unitPrice = effectiveEntry?.item.unitPriceXof ?? 0;
  const estimatedSubtotal = Math.round(unitPrice * parsedQuantity * (isExpress ? 2 : 1));
  const inCartQty = effectiveEntry?.item.legacyKey
    ? cartCountByKey.get(effectiveEntry.item.legacyKey) ?? 0
    : 0;

  const handleCategoryChange = (value: string) => {
    setSelectedCategory(value as 'pressing' | 'blanchisserie');
    setSelectedTreatment('');
    setSelectedItemId('');
    setFormError(null);
  };

  const handleTreatmentChange = (value: string) => {
    setSelectedTreatment(value);
    setSelectedItemId('');
    setFormError(null);
  };

  const handleArticleChange = (value: string) => {
    setSelectedItemId(value);
    setFormError(null);
    const next = matchingArticles.find((entry) => entry.item.id === value);
    if (next && next.item.pricingType !== 'kilo' && Number(quantityInput) % 1 !== 0) {
      setQuantityInput('1');
    }
  };

  const handleAdd = () => {
    setFormError(null);
    if (!effectiveEntry) {
      setFormError('Sélectionnez une prestation disponible.');
      return;
    }
    if (parsedQuantity <= 0) {
      setFormError(
        isKilo ? 'Indiquez un poids valide supérieur à 0 kg.' : 'Indiquez une quantité d’au moins 1.'
      );
      return;
    }
    onAdd({
      item: effectiveEntry.item,
      serviceTypeLabel: effectiveEntry.serviceTypeLabel,
      quantity: parsedQuantity,
      color: color.trim().slice(0, 80),
      isExpress,
    });
    setQuantityInput('1');
    setColor('');
  };

  return (
    <div className="mt-6 border-t border-zinc-200 dark:border-zinc-800 pt-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-[14.5px] font-bold text-zinc-950 dark:text-zinc-50">
            Prestations de l’agence
          </h3>
          <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400">
            Choisissez le type de service, la qualité souhaitée et l’article à ajouter.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading || !shopId}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-[12px] font-semibold text-zinc-700 dark:text-zinc-200 whitespace-nowrap shrink-0 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>Actualiser</span>
        </button>
      </div>

      {loading ? (
        <div className="mt-4 flex items-center gap-2 py-6 text-[13px] text-zinc-500 dark:text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Chargement des prestations…</span>
        </div>
      ) : error ? (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-[12.5px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Les services en ligne ne sont pas disponibles pour cette agence pour le moment ({error}).
            Contactez le pressing ou déposez votre linge au comptoir.
          </span>
        </div>
      ) : parsedItems.length === 0 ? (
        <p className="mt-4 py-6 text-center text-[13px] text-zinc-500 dark:text-zinc-400 border-t border-zinc-100 dark:border-zinc-800">
          Aucune prestation n’est encore publiée par cette agence.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {/* Ligne 1 : Type de service, Traitement, Article */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {availableCategories.length > 1 && (
              <div>
                <label htmlFor="client-service-category" className={labelClass}>
                  Type de service
                </label>
                <select
                  id="client-service-category"
                  value={effectiveCategory}
                  onChange={(event) => handleCategoryChange(event.target.value)}
                  className={controlClass}
                >
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="client-service-treatment" className={labelClass}>
                {availableCategories.length > 1 ? 'Prestation / traitement' : 'Type de service'}
              </label>
              <select
                id="client-service-treatment"
                value={effectiveTreatment}
                onChange={(event) => handleTreatmentChange(event.target.value)}
                className={controlClass}
              >
                {availableTreatments.map((label) => (
                  <option key={label} value={label}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className={availableCategories.length > 1 ? '' : 'sm:col-span-1 lg:col-span-2'}>
              <label htmlFor="client-service-article" className={labelClass}>
                Article / formule
              </label>
              <select
                id="client-service-article"
                value={effectiveEntry?.item.id ?? ''}
                onChange={(event) => handleArticleChange(event.target.value)}
                className={controlClass}
              >
                {matchingArticles.map((entry) => (
                  <option key={entry.item.id} value={entry.item.id}>
                    {entry.articleLabel} — {formatFCFA(entry.item.unitPriceXof)}
                    {formatUnitSuffix(entry.item)}
                  </option>
                ))}
              </select>
              {effectiveEntry && /forfait\s+\d+\s+vêtement/i.test(effectiveEntry.articleLabel) && (
                <p className="mt-1 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                  Tout type de vêtement accepté dans ce forfait.
                </p>
              )}
              {effectiveEntry && /forfait\s+[\d.,]+\s*kg/i.test(effectiveEntry.articleLabel) && (
                <p className="mt-1 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                  Excédent éventuel ajusté par l’agence selon votre dépôt.
                </p>
              )}
            </div>
          </div>

          {/* Ligne 2 : Qualité de service, Quantité, Couleur */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="client-service-quality" className={labelClass}>
                Qualité de service
              </label>
              <select
                id="client-service-quality"
                value={serviceQuality}
                onChange={(event) =>
                  setServiceQuality(event.target.value as CustomerServiceQuality)
                }
                className={controlClass}
              >
                <option value="standard">Standard (délai normal)</option>
                <option value="express">Express 24h (tarif ×2)</option>
              </select>
            </div>

            <div>
              <label htmlFor="client-service-qty" className={labelClass}>
                {isKilo ? 'Poids estimé (kg)' : 'Quantité'}
              </label>
              <input
                id="client-service-qty"
                type="number"
                min={isKilo ? 0.5 : 1}
                step={isKilo ? 0.5 : 1}
                value={quantityInput}
                onChange={(event) => {
                  setQuantityInput(event.target.value);
                  setFormError(null);
                }}
                className={`${controlClass} tabular-nums`}
              />
            </div>

            <div>
              <label htmlFor="client-service-color" className={labelClass}>
                Couleur (facultatif)
              </label>
              <input
                id="client-service-color"
                type="text"
                maxLength={80}
                value={color}
                placeholder="Ex. Blanc, bleu marine…"
                onChange={(event) => setColor(event.target.value)}
                className={controlClass}
              />
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-[12.5px] font-medium text-red-600 dark:text-red-400">
              {formError}
            </p>
          )}

          {/* Barre d'estimation et action d'ajout */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-zinc-100 dark:border-zinc-800 pt-4">
            <div className="min-w-0 text-[13px] text-zinc-600 dark:text-zinc-400">
              {effectiveEntry && (
                <span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {formatFCFA(estimatedSubtotal)}
                  </span>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span>
                    {formatFCFA(unitPrice)}
                    {formatUnitSuffix(effectiveEntry.item)}
                    {isExpress ? ' × 2 (Express 24h)' : ''}
                  </span>
                  {inCartQty > 0 && (
                    <>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="text-blue-700 dark:text-blue-400 tabular-nums">
                        {inCartQty} déjà ajouté{inCartQty > 1 ? 's' : ''}
                      </span>
                    </>
                  )}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleAdd}
              disabled={!effectiveEntry}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Ajouter à ma demande</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
