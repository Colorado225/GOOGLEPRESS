import { formatFCFA } from '../../../data/demoData';
import {
  formatPressingWeight,
  getEffectiveWeightTiers,
  getPressingExcessPricingMode,
  getPressingPricingMode,
} from '../../../lib/pressing';
import type {
  CustomGarment,
  FinishCategory,
  PressingExcessPricingMode,
  PressingPricingMode,
  PressingServiceType,
  ProcessingServiceKind,
} from '../../../types';

export const NEW_ID = '__new__';

export const SERVICE_KIND_OPTIONS: readonly { value: ProcessingServiceKind; label: string }[] = [
  { value: 'wash', label: 'Lavage' },
  { value: 'dry_clean', label: 'Nettoyage à sec' },
  { value: 'iron', label: 'Repassage' },
  { value: 'specialty', label: 'Spécialité' },
  { value: 'shoe_leather', label: 'Cuir & chaussures' },
  { value: 'sewing', label: 'Retouche / couture' },
];

export const PRICING_MODE_OPTIONS: readonly { value: PressingPricingMode; label: string }[] = [
  { value: 'unit', label: 'À la pièce' },
  { value: 'garment_bundle', label: 'Forfait au nombre' },
  { value: 'kilo', label: 'Au kilo / paliers' },
  { value: 'forfait', label: 'Forfait poids' },
];

export const EXCESS_PRICING_OPTIONS: readonly { value: PressingExcessPricingMode; label: string }[] = [
  { value: 'per_garment', label: 'À la pièce' },
  { value: 'kilo', label: 'Au kilo sup.' },
];

export const FINISH_CATEGORY_OPTIONS: readonly { value: FinishCategory; label: string }[] = [
  { value: 'starch', label: 'Amidonnage' },
  { value: 'care', label: 'Soin textile' },
  { value: 'protection', label: 'Protection' },
  { value: 'presentation', label: 'Présentation' },
  { value: 'other', label: 'Autre' },
];

export const fieldLabelClass =
  'block text-[12px] font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5';

export const fieldInputClass =
  'h-11 sm:h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-[14px] sm:text-[13px] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 transition-colors focus:outline-none focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25';

export const fieldSelectClass =
  'h-11 sm:h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-[14px] sm:text-[13px] text-zinc-900 dark:text-zinc-100 transition-colors focus:outline-none focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25';

export const primaryBtnClass =
  'inline-flex h-11 sm:h-10 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-[13px] font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900';

export const secondaryBtnClass =
  'inline-flex h-11 sm:h-10 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 text-[13px] font-semibold text-zinc-700 dark:text-zinc-200 whitespace-nowrap shrink-0 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600';

export const serviceKindLabel = (kind?: ProcessingServiceKind): string =>
  SERVICE_KIND_OPTIONS.find((opt) => opt.value === kind)?.label ?? 'Autre';

export const pricingModeLabel = (mode: PressingPricingMode): string =>
  PRICING_MODE_OPTIONS.find((opt) => opt.value === mode)?.label ?? 'À la pièce';

export const finishCategoryLabel = (category: FinishCategory): string =>
  FINISH_CATEGORY_OPTIONS.find((opt) => opt.value === category)?.label ?? 'Autre';

export const slugify = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);

export const normalizeSearch = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const parseOptionalPositiveNumber = (raw: string): number | undefined | 'invalid' => {
  if (raw.trim() === '') return undefined;
  const numeric = Number(raw.replace(',', '.').replace(/[\s\u00a0]/g, ''));
  if (!Number.isFinite(numeric) || numeric < 0) return 'invalid';
  return numeric;
};

export const formatServiceSummary = (service: PressingServiceType): string => {
  const mode = getPressingPricingMode(service);
  if (mode === 'garment_bundle') {
    const tiers = [...(service.garmentTiers ?? [])].sort((a, b) => a.garments - b.garments);
    if (tiers.length > 0) {
      const first = tiers[0];
      return `${first.garments} vêt. · ${formatFCFA(first.price)}${tiers.length > 1 ? ` (+${tiers.length - 1})` : ''}`;
    }
    return service.extraGarmentPrice
      ? `${formatFCFA(service.extraGarmentPrice)} / vêt.`
      : 'Paliers à définir';
  }
  if (mode === 'kilo' || mode === 'forfait') {
    const tiers = getEffectiveWeightTiers(service);
    if (tiers.length > 0) {
      const first = tiers[0];
      const suffix = tiers.length > 1 ? ` (+${tiers.length - 1})` : '';
      return `${formatPressingWeight(first.weightKg)} kg · ${formatFCFA(first.price)}${suffix}`;
    }
    if (mode === 'kilo' && service.kiloPrice !== undefined) {
      return `${formatFCFA(service.kiloPrice)} / kg`;
    }
    return 'Paliers à définir';
  }
  return 'À la pièce';
};

export const formatServiceExcessShort = (service: PressingServiceType): string | null => {
  const mode = getPressingPricingMode(service);
  if (mode !== 'kilo' && mode !== 'forfait') return null;
  const excessMode = getPressingExcessPricingMode(service);
  if (excessMode === 'per_garment') return 'Excédent à la pièce';
  if (service.extraKiloPrice !== undefined) return `+${formatFCFA(service.extraKiloPrice)}/kg`;
  return null;
};

export interface CatalogEntry {
  id: string;
  name: string;
  category: CustomGarment['category'];
  unitPrice: number;
  defaultWeightKg?: number;
  unitLabel: string;
  emoji: string;
  imageDataUrl: string | null;
  hidden: boolean;
  custom: boolean;
  basePrice: number;
}
