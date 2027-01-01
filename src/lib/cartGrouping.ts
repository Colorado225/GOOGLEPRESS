import { GARMENT_CATEGORIES, getGarmentById } from './garmentCatalog';
import { formatPressingWeight } from './pressing';
import { calculateExpressTotal, isOrderLineExpress } from './pricing';
import type { OrderLine, PickupOption, ShopSettings } from '../types';

export type CartSummaryCategoryId =
  | 'men'
  | 'women'
  | 'home'
  | 'pro'
  | 'forfaits'
  | 'kilo'
  | 'blanchisserie'
  | 'other';

export interface CartCategoryGroup {
  id: CartSummaryCategoryId;
  label: string;
  lines: OrderLine[];
  /** Nombre total de pièces (ou d'unités pour les forfaits). */
  itemCount: number;
  /** Poids total en kg des lignes au kilo ou forfaits pesés. */
  weightKg: number;
  hasKiloLines: boolean;
  expressLineCount: number;
  /** Sous-total hors majoration Express. */
  baseSubtotal: number;
  /** Sous-total incluant la majoration Express des lignes urgentes. */
  totalWithExpress: number;
}

const CATEGORY_ORDER: readonly CartSummaryCategoryId[] = [
  'men',
  'women',
  'home',
  'pro',
  'forfaits',
  'kilo',
  'blanchisserie',
  'other',
];

const EXTRA_CATEGORY_LABELS: Record<
  Exclude<CartSummaryCategoryId, 'men' | 'women' | 'home' | 'pro'>,
  string
> = {
  forfaits: 'Forfaits',
  kilo: 'Au poids (kg)',
  blanchisserie: 'Blanchisserie',
  other: 'Autres articles',
};

const getCategoryLabel = (id: CartSummaryCategoryId): string => {
  if (id === 'men' || id === 'women' || id === 'home' || id === 'pro') {
    return GARMENT_CATEGORIES.find((cat) => cat.id === id)?.label ?? 'Autres articles';
  }
  return EXTRA_CATEGORY_LABELS[id];
};

/** Détermine la catégorie d'affichage d'une ligne du panier POS. */
export const resolveCartLineCategory = (
  line: OrderLine,
  shopSettings: Pick<ShopSettings, 'customGarments' | 'catalogOverrides'>
): CartSummaryCategoryId => {
  if (line.blanchisserieService || line.clothingItemId.startsWith('blanchisserie:')) {
    return 'blanchisserie';
  }
  if (line.unitLabel === 'forfait' || line.pricingBasis === 'forfait') {
    return 'forfaits';
  }
  if (line.pricingType === 'kilo') {
    return 'kilo';
  }
  const garment = getGarmentById(shopSettings, line.clothingItemId);
  if (garment) {
    if (garment.category === 'men') return 'men';
    if (garment.category === 'women') return 'women';
    if (garment.category === 'home') return 'home';
    if (garment.category === 'pro') return 'pro';
  }
  return 'other';
};

/** Formate un compteur compact pour un groupe de catégories. */
export const formatCategoryGroupCount = (group: Pick<CartCategoryGroup, 'itemCount' | 'weightKg' | 'hasKiloLines' | 'id'>): string => {
  if (group.id === 'kilo' || (group.hasKiloLines && group.weightKg > 0 && group.itemCount === 0)) {
    return `${formatPressingWeight(group.weightKg)} kg`;
  }
  if (group.id === 'forfaits') {
    return `${group.itemCount} forfait${group.itemCount > 1 ? 's' : ''}`;
  }
  return `${group.itemCount} art.`;
};

/**
 * Regroupe les lignes du panier par catégorie métier dans un ordre stable,
 * avec sous-totaux normaux et majorés Express calculés automatiquement.
 */
export const groupCartLinesByCategory = (
  lines: readonly OrderLine[],
  shopSettings: Pick<ShopSettings, 'customGarments' | 'catalogOverrides'>,
  pickupOption: PickupOption
): CartCategoryGroup[] => {
  const buckets = new Map<CartSummaryCategoryId, CartCategoryGroup>();

  for (const line of lines) {
    const id = resolveCartLineCategory(line, shopSettings);
    let group = buckets.get(id);
    if (!group) {
      group = {
        id,
        label: getCategoryLabel(id),
        lines: [],
        itemCount: 0,
        weightKg: 0,
        hasKiloLines: false,
        expressLineCount: 0,
        baseSubtotal: 0,
        totalWithExpress: 0,
      };
      buckets.set(id, group);
    }

    const lineIsExpress = isOrderLineExpress(line, pickupOption);
    const lineBase = Math.max(0, Math.round(Number.isFinite(line.subtotal) ? line.subtotal : 0));
    group.lines.push(line);
    if (line.pricingType === 'kilo') {
      group.hasKiloLines = true;
      group.weightKg = Math.round((group.weightKg + (line.weightKg ?? line.quantity)) * 100) / 100;
    } else {
      group.itemCount += line.quantity;
      if (line.weightKg !== undefined) {
        group.weightKg = Math.round((group.weightKg + line.weightKg) * 100) / 100;
      }
    }
    if (lineIsExpress) group.expressLineCount += 1;
    group.baseSubtotal += lineBase;
    group.totalWithExpress += lineIsExpress ? calculateExpressTotal(lineBase) : lineBase;
  }

  return CATEGORY_ORDER.map((id) => buckets.get(id)).filter(
    (group): group is CartCategoryGroup => Boolean(group)
  );
};
