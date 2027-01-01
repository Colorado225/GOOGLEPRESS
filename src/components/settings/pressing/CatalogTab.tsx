import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  ImagePlus,
  Pencil,
  Plus,
  Save,
  Search,
  Shirt,
  Trash2,
  X,
} from 'lucide-react';
import { formatFCFA } from '../../../data/demoData';
import { fileToGarmentImageDataUrl } from '../../../lib/imageDownscale';
import {
  GARMENT_CATEGORIES,
  MAX_GARMENT_NAME_LENGTH,
  MAX_GARMENT_PRICE_XOF,
  buildGarmentId,
  getBaseGarment,
  isBaseGarmentId,
  validateCustomGarment,
} from '../../../lib/garmentCatalog';
import { formatPressingWeight, getDefaultGarmentWeightKg } from '../../../lib/pressing';
import type { CustomGarment, GarmentOverride, PressingSettings, ShopSettings } from '../../../types';
import {
  type CatalogEntry,
  fieldInputClass,
  fieldLabelClass,
  fieldSelectClass,
  normalizeSearch,
  parseOptionalPositiveNumber,
  primaryBtnClass,
  secondaryBtnClass,
} from './shared';

interface CatalogTabProps {
  shopSettings: ShopSettings;
  draft: PressingSettings;
  catalogEntries: CatalogEntry[];
  visibleItems: CatalogEntry[];
  setDraft: React.Dispatch<React.SetStateAction<PressingSettings>>;
  updateShopSettings: (next: ShopSettings) => void;
  showToast: (message: string) => void;
}

export const CatalogTab: React.FC<CatalogTabProps> = ({
  shopSettings,
  draft,
  catalogEntries,
  visibleItems,
  setDraft,
  updateShopSettings,
  showToast,
}) => {
  const [search, setSearch] = useState('');
  const [mobileEditing, setMobileEditing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<CustomGarment['category']>('all');
  const [price, setPrice] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const imageRef = useRef<HTMLInputElement>(null);

  const filteredCatalog = useMemo(() => {
    const query = normalizeSearch(search);
    if (!query) return catalogEntries;
    return catalogEntries.filter((entry) => normalizeSearch(entry.name).includes(query));
  }, [catalogEntries, search]);

  const resetForm = (closeMobile = false) => {
    setEditingId(null);
    setName('');
    setPrice('');
    setWeightKg('');
    setImage(null);
    setCategory('all');
    setFormError(null);
    setImageError(null);
    if (closeMobile) setMobileEditing(false);
  };

  const startNew = () => {
    resetForm(false);
    setMobileEditing(true);
  };

  const startEdit = (entry: CatalogEntry) => {
    setEditingId(entry.id);
    setName(entry.name);
    setCategory(entry.category);
    setPrice(String(entry.unitPrice));
    setWeightKg(entry.defaultWeightKg !== undefined ? String(entry.defaultWeightKg) : '');
    setImage(entry.imageDataUrl);
    setFormError(null);
    setImageError(null);
    setMobileEditing(true);
  };

  const handleImage = async (file: File | null) => {
    if (!file) return;
    setImageError(null);
    setImageBusy(true);
    try {
      setImage(await fileToGarmentImageDataUrl(file));
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Image invalide.');
    } finally {
      setImageBusy(false);
      if (imageRef.current) imageRef.current.value = '';
    }
  };

  const saveGarment = () => {
    if (!price.trim()) {
      setFormError('Indiquez le prix de base.');
      return;
    }
    const parsedPrice = Math.round(Number(price.replace(/[\s\u00a0]/g, '')));
    const validationError = validateCustomGarment({
      name,
      unitPrice: parsedPrice,
      category,
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }
    const parsedWeight = parseOptionalPositiveNumber(weightKg);
    if (parsedWeight === 'invalid' || (parsedWeight !== undefined && (parsedWeight <= 0 || parsedWeight > 50))) {
      setFormError('Poids entre 0,05 et 50 kg.');
      return;
    }
    const normalizedWeight =
      parsedWeight !== undefined ? Math.round(parsedWeight * 100) / 100 : undefined;
    const cleanName = name.trim().replace(/\s+/g, ' ');

    if (editingId && isBaseGarmentId(editingId)) {
      const base = getBaseGarment(editingId)!;
      const current = shopSettings.catalogOverrides[editingId] ?? {};
      const nextOverride: GarmentOverride = {};
      if (cleanName !== base.name) nextOverride.name = cleanName;
      if (category !== base.category) nextOverride.category = category;
      if (parsedPrice !== base.unitPrice) nextOverride.unitPrice = parsedPrice;
      if (normalizedWeight !== undefined) nextOverride.defaultWeightKg = normalizedWeight;
      if (image !== (base.image ?? null)) nextOverride.imageDataUrl = image;
      if (current.hidden === true) nextOverride.hidden = true;

      const overrides = { ...shopSettings.catalogOverrides };
      if (Object.keys(nextOverride).length === 0) delete overrides[editingId];
      else overrides[editingId] = nextOverride;
      updateShopSettings({ ...shopSettings, catalogOverrides: overrides });
      showToast(`✓ ${cleanName} mis à jour`);
      resetForm(true);
      return;
    }

    if (editingId) {
      updateShopSettings({
        ...shopSettings,
        customGarments: shopSettings.customGarments.map((g) =>
          g.id === editingId
            ? {
                ...g,
                name: cleanName,
                category,
                unitPrice: parsedPrice,
                ...(normalizedWeight !== undefined
                  ? { defaultWeightKg: normalizedWeight }
                  : { defaultWeightKg: undefined }),
                imageDataUrl: image,
              }
            : g
        ),
      });
      showToast(`✓ ${cleanName} mis à jour`);
      resetForm(true);
      return;
    }

    const garment: CustomGarment = {
      id: buildGarmentId(cleanName, shopSettings.customGarments),
      name: cleanName,
      category,
      unitPrice: parsedPrice,
      ...(normalizedWeight !== undefined ? { defaultWeightKg: normalizedWeight } : {}),
      unitLabel: 'pièce',
      emoji: '👕',
      imageDataUrl: image,
    };
    updateShopSettings({
      ...shopSettings,
      customGarments: [garment, ...shopSettings.customGarments],
    });
    showToast(`✓ ${garment.name} ajouté`);
    resetForm(true);
  };

  const toggleHidden = (entry: CatalogEntry) => {
    if (entry.custom) return;
    const overrides = { ...shopSettings.catalogOverrides };
    const current = { ...(overrides[entry.id] ?? {}) };
    if (entry.hidden) {
      delete current.hidden;
      if (Object.keys(current).length === 0) delete overrides[entry.id];
      else overrides[entry.id] = current;
      showToast(`✓ ${entry.name} affiché`);
    } else {
      overrides[entry.id] = { ...current, hidden: true };
      showToast(`${entry.name} masqué`);
    }
    if (editingId === entry.id) resetForm(true);
    updateShopSettings({ ...shopSettings, catalogOverrides: overrides });
  };

  const removeCustom = (entry: CatalogEntry) => {
    const prices = { ...draft.prices };
    const finishPrices = { ...(draft.finishPrices ?? {}) };
    for (const key of Object.keys(prices)) {
      if (key.startsWith(`${entry.id}:`)) delete prices[key];
    }
    for (const key of Object.keys(finishPrices)) {
      if (key.startsWith(`${entry.id}:`)) delete finishPrices[key];
    }
    const nextDraft = { ...draft, prices, finishPrices };
    setDraft(nextDraft);
    updateShopSettings({
      ...shopSettings,
      customGarments: shopSettings.customGarments.filter((g) => g.id !== entry.id),
      pressing: nextDraft,
    });
    if (editingId === entry.id) resetForm(true);
    showToast(`${entry.name} supprimé`);
  };

  return (
    <div className="lg:grid lg:grid-cols-[1fr_minmax(0,320px)] lg:divide-x lg:divide-zinc-200 dark:lg:divide-zinc-800">
      {/* Liste des vêtements */}
      <div className={`${mobileEditing ? 'hidden lg:block' : 'block'} lg:pr-6 space-y-3`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[14.5px] font-bold text-zinc-950 dark:text-zinc-50">
              Catalogue vêtements
            </h3>
            <p className="text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {visibleItems.length} affiché{visibleItems.length > 1 ? 's' : ''}
              {catalogEntries.length - visibleItems.length > 0 &&
                ` · ${catalogEntries.length - visibleItems.length} masqué(s)`}
            </p>
          </div>
          <button
            type="button"
            onClick={startNew}
            className="lg:hidden inline-flex h-9 items-center gap-1 rounded-lg bg-blue-600 px-3 text-[12.5px] font-semibold text-white hover:bg-blue-700 active:scale-[0.98]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Ajouter</span>
          </button>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
            aria-hidden="true"
          />
          <label htmlFor="catalog-search" className="sr-only">
            Rechercher un vêtement
          </label>
          <input
            id="catalog-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher…"
            className={`${fieldInputClass} pl-9 pr-9`}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Effacer"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-[420px] overflow-y-auto border-t border-zinc-100 dark:border-zinc-800">
          {filteredCatalog.map((entry) => (
            <li
              key={entry.id}
              className={`flex min-h-[58px] items-center justify-between gap-2.5 py-2 ${
                entry.hidden ? 'opacity-55' : ''
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-100 dark:bg-zinc-800">
                  {entry.imageDataUrl ? (
                    <img src={entry.imageDataUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <Shirt className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                    {entry.name}
                  </p>
                  <p className="text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
                    {formatFCFA(entry.unitPrice)}
                    <span aria-hidden="true"> · </span>
                    {formatPressingWeight(getDefaultGarmentWeightKg(entry))} kg
                    {entry.hidden ? ' · Masqué' : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => startEdit(entry)}
                  aria-label={`Modifier ${entry.name}`}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
                {entry.custom ? (
                  <button
                    type="button"
                    onClick={() => removeCustom(entry)}
                    aria-label={`Supprimer ${entry.name}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleHidden(entry)}
                    aria-label={entry.hidden ? `Afficher ${entry.name}` : `Masquer ${entry.name}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                  >
                    {entry.hidden ? (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>

      {/* Formulaire ajout / modification */}
      <div className={`${mobileEditing ? 'block' : 'hidden lg:block'} lg:pl-5 space-y-4`}>
        <div className="flex items-center gap-2 pb-2 border-b border-zinc-100 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => resetForm(true)}
            aria-label="Retour au catalogue"
            className="lg:hidden inline-flex h-10 w-10 -ml-2 items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <h3 className="text-[14.5px] font-bold text-zinc-950 dark:text-zinc-50">
            {editingId ? 'Modifier' : 'Nouveau vêtement'}
          </h3>
        </div>

        <div className="space-y-3">
          <div>
            <label htmlFor="new-garment-name" className={fieldLabelClass}>Nom</label>
            <input
              id="new-garment-name"
              type="text"
              maxLength={MAX_GARMENT_NAME_LENGTH}
              value={name}
              placeholder="Ex. Chemise en lin"
              onChange={(e) => {
                setName(e.target.value);
                setFormError(null);
              }}
              className={fieldInputClass}
            />
          </div>

          <div>
            <label htmlFor="new-garment-category" className={fieldLabelClass}>Catégorie</label>
            <select
              id="new-garment-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as CustomGarment['category'])}
              className={fieldSelectClass}
            >
              {GARMENT_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-garment-price" className={fieldLabelClass}>Prix (FCFA)</label>
              <input
                id="new-garment-price"
                type="number"
                min={0}
                max={MAX_GARMENT_PRICE_XOF}
                step={50}
                inputMode="numeric"
                value={price}
                placeholder="1500"
                onChange={(e) => {
                  setPrice(e.target.value);
                  setFormError(null);
                }}
                className={`${fieldInputClass} tabular-nums`}
              />
            </div>

            <div>
              <label htmlFor="new-garment-weight" className={fieldLabelClass}>Poids (kg)</label>
              <input
                id="new-garment-weight"
                type="number"
                min={0.05}
                max={50}
                step={0.05}
                inputMode="decimal"
                value={weightKg}
                placeholder="0.35"
                onChange={(e) => {
                  setWeightKg(e.target.value);
                  setFormError(null);
                }}
                className={`${fieldInputClass} tabular-nums`}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800">
              {image ? (
                <img src={image} alt="" className="h-full w-full object-cover" />
              ) : (
                <Shirt className="h-4 w-4 text-zinc-400" aria-hidden="true" />
              )}
            </span>
            <input
              ref={imageRef}
              id="new-garment-image"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => void handleImage(e.target.files?.[0] ?? null)}
            />
            <label
              htmlFor="new-garment-image"
              className={`${secondaryBtnClass} cursor-pointer ${
                imageBusy ? 'pointer-events-none opacity-60' : ''
              }`}
            >
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              <span>{imageBusy ? 'Lecture…' : image ? 'Changer' : 'Photo'}</span>
            </label>
            {image && (
              <button
                type="button"
                onClick={() => setImage(null)}
                aria-label="Retirer la photo"
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {(imageError || formError) && (
          <p role="alert" className="text-[12.5px] font-medium text-red-600 dark:text-red-400">
            {imageError || formError}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {editingId && (
            <button
              type="button"
              onClick={() => resetForm(true)}
              className={`${secondaryBtnClass} flex-1`}
            >
              Annuler
            </button>
          )}
          <button
            type="button"
            onClick={saveGarment}
            className={`${primaryBtnClass} flex-1`}
          >
            {editingId ? <Save className="h-4 w-4" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
            <span>{editingId ? 'Mettre à jour' : 'Ajouter'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
