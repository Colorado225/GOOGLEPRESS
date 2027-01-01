import type {
  ClothingItem,
  FinishCategory,
  FinishOptionDefinition,
  GarmentFamily,
  PressingPricingMode,
  PressingServiceType,
  PressingSettings,
  PricingType,
  ProcessingServiceKind,
} from '../types';
import { DEFAULT_FINISH_OPTIONS } from './treatmentCatalog';

/**
 * Prestations du pressing : traitement, modèle de facturation et tarifs.
 * « Express 24h » reste un délai ligne par ligne, jamais une prestation.
 */

export const MAX_PRESSING_SERVICES = 20;
export const MAX_PRESSING_PRICE_XOF = 1_000_000;
export const MAX_PRESSING_WEIGHT_KG = 1_000;

/** Prestations proposées au départ ; libellés modifiables dans les Paramètres. */
export const DEFAULT_PRESSING_SERVICES: readonly PressingServiceType[] = [
  { id: 'wash_iron', label: 'Lavage + Repassage' },
  { id: 'dry_clean', label: 'Nettoyage à sec' },
  { id: 'iron_only', label: 'Repassage seul' },
  { id: 'dye', label: 'Teinture' },
] as const;

export const EMPTY_PRESSING_SETTINGS: PressingSettings = {
  services: DEFAULT_PRESSING_SERVICES.map((service) => ({ ...service })),
  prices: {},
  finishes: DEFAULT_FINISH_OPTIONS.map((finish) => ({ ...finish })),
  finishPrices: {},
};

/** Clé du prix d'un article pour une prestation à la pièce. */
export const pressingPriceKey = (itemId: string, serviceId: string): string =>
  `${itemId}:${serviceId}`;

const toPrice = (value: unknown): number | null => {
  const numeric =
    typeof value === 'string' ? Number(value.replace(/[\s\u00a0]/g, '')) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) return null;
  const rounded = Math.round(numeric);
  if (rounded < 0 || rounded > MAX_PRESSING_PRICE_XOF) return null;
  return rounded;
};

const toWeight = (value: unknown): number | null => {
  const numeric =
    typeof value === 'string' ? Number(value.replace(',', '.').replace(/[\s\u00a0]/g, '')) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) return null;
  const rounded = Math.round(numeric * 100) / 100;
  if (rounded <= 0 || rounded > MAX_PRESSING_WEIGHT_KG) return null;
  return rounded;
};

const isPrice = (value: unknown): value is number => toPrice(value) !== null;
const isWeight = (value: unknown): value is number => toWeight(value) !== null;

const toText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';

export const getPressingPricingMode = (
  service: Pick<PressingServiceType, 'pricingMode'> | undefined
): PressingPricingMode => service?.pricingMode ?? 'unit';

const FINISH_CATEGORIES = new Set<string>(['starch', 'care', 'protection', 'presentation', 'other']);
const SERVICE_KINDS = new Set<string>(['wash', 'dry_clean', 'iron', 'specialty', 'shoe_leather', 'sewing']);
const GARMENT_FAMILIES = new Set<string>([
  'shirting', 'tops', 'trousers', 'skirts', 'dresses', 'suits', 'traditional',
  'delicate', 'home', 'shoes', 'accessories', 'workwear', 'other',
]);

const toStringList = (value: unknown, validValues?: ReadonlySet<string>): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const values = value
    .map((entry) => (typeof entry === 'string' ? entry.trim() : ''))
    .filter((entry) => entry.length > 0 && (!validValues || validValues.has(entry)))
    .slice(0, 200);
  return values.length > 0 ? [...new Set(values)] : undefined;
};

/**
 * Nettoie les finitions lues depuis la sauvegarde locale. Absent = référentiel
 * par défaut ; un tableau présent fait foi (le propriétaire peut désactiver
 * une finition via `isActive: false` plutôt que la supprimer).
 */
export const normalizeFinishOptions = (value: unknown): FinishOptionDefinition[] => {
  if (value === undefined) return DEFAULT_FINISH_OPTIONS.map((finish) => ({ ...finish }));
  if (!Array.isArray(value)) return [];
  const seenIds = new Set<string>();
  const finishes: FinishOptionDefinition[] = [];
  for (const rawFinish of value) {
    if (!rawFinish || typeof rawFinish !== 'object') continue;
    const candidate = rawFinish as FinishOptionDefinition;
    const id = toText(candidate.id);
    const label = toText(candidate.label);
    if (!id || !label || seenIds.has(id)) continue;
    seenIds.add(id);
    const category = FINISH_CATEGORIES.has(candidate.category)
      ? (candidate.category as FinishCategory)
      : 'other';
    finishes.push({
      id,
      label,
      ...(toText(candidate.description) ? { description: toText(candidate.description) } : {}),
      category,
      ...(candidate.billingMode === 'per_garment' ? { billingMode: 'per_garment' as const } : {}),
      ...(toStringList(candidate.compatibleTreatmentIds) ? { compatibleTreatmentIds: toStringList(candidate.compatibleTreatmentIds) } : {}),
      ...(toStringList(candidate.compatibleGarmentIds) ? { compatibleGarmentIds: toStringList(candidate.compatibleGarmentIds) } : {}),
      ...(toStringList(candidate.excludedGarmentIds) ? { excludedGarmentIds: toStringList(candidate.excludedGarmentIds) } : {}),
      ...(toStringList(candidate.compatibleFamilies, GARMENT_FAMILIES)
        ? { compatibleFamilies: toStringList(candidate.compatibleFamilies, GARMENT_FAMILIES) as GarmentFamily[] }
        : {}),
      ...(candidate.isActive === false ? { isActive: false } : {}),
      ...(Number.isInteger(candidate.sortOrder) ? { sortOrder: candidate.sortOrder as number } : {}),
    });
    if (finishes.length >= 40) break;
  }
  return finishes;
};

/**
 * Nettoie les prestations lues depuis la sauvegarde locale. L'absence de
 * `pricingMode` conserve exactement l'ancienne facturation à la pièce.
 */
export const normalizePressingSettings = (value: unknown): PressingSettings => {
  const source = (value && typeof value === 'object' ? value : {}) as Partial<PressingSettings>;
  const rawServices = Array.isArray(source.services) ? source.services : [];
  const seenIds = new Set<string>();
  const services: PressingServiceType[] = [];

  for (const rawService of rawServices) {
    if (!rawService || typeof rawService !== 'object') continue;
    const candidate = rawService as PressingServiceType;
    const label = toText(candidate.label);
    if (!label) continue;
    const id = toText(candidate.id) || `svc-${services.length + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const mode = getPressingPricingMode(candidate);
    const extras: Partial<PressingServiceType> = {};
    const description = toText(candidate.description);
    if (description) extras.description = description;
    if (SERVICE_KINDS.has(candidate.serviceKind as string)) {
      extras.serviceKind = candidate.serviceKind as ProcessingServiceKind;
    }
    if (candidate.isActive === false) extras.isActive = false;
    const compatibleGarmentIds = toStringList(candidate.compatibleGarmentIds);
    if (compatibleGarmentIds) extras.compatibleGarmentIds = compatibleGarmentIds;
    const excludedGarmentIds = toStringList(candidate.excludedGarmentIds);
    if (excludedGarmentIds) extras.excludedGarmentIds = excludedGarmentIds;
    const compatibleFamilies = toStringList(candidate.compatibleFamilies, GARMENT_FAMILIES);
    if (compatibleFamilies) extras.compatibleFamilies = compatibleFamilies as GarmentFamily[];
    const compatibleMaterials = toStringList(candidate.compatibleMaterials);
    if (compatibleMaterials) extras.compatibleMaterials = compatibleMaterials;
    const excludedMaterials = toStringList(candidate.excludedMaterials);
    if (excludedMaterials) extras.excludedMaterials = excludedMaterials;
    if (candidate.requiresInspection === true) extras.requiresInspection = true;
    if (candidate.requiresApproval === true) extras.requiresApproval = true;
    if (mode === 'kilo') {
      const kiloPrice = toPrice(candidate.kiloPrice);
      services.push({
        id,
        label,
        pricingMode: 'kilo',
        ...(kiloPrice !== null ? { kiloPrice } : {}),
        ...extras,
      });
    } else if (mode === 'forfait') {
      const packageWeightKg = toWeight(candidate.packageWeightKg);
      const packagePrice = toPrice(candidate.packagePrice);
      const extraKiloPrice = toPrice(candidate.extraKiloPrice);
      services.push({
        id,
        label,
        pricingMode: 'forfait',
        ...(packageWeightKg !== null ? { packageWeightKg } : {}),
        ...(packagePrice !== null ? { packagePrice } : {}),
        ...(extraKiloPrice !== null ? { extraKiloPrice } : {}),
        ...extras,
      });
    } else {
      services.push({ id, label, ...extras });
    }
    if (services.length >= MAX_PRESSING_SERVICES) break;
  }

  const rawPrices = (source.prices && typeof source.prices === 'object' ? source.prices : {}) as Record<
    string,
    unknown
  >;
  const prices: Record<string, number> = {};
  for (const [key, rawPrice] of Object.entries(rawPrices)) {
    const separator = key.lastIndexOf(':');
    if (separator <= 0 || separator === key.length - 1) continue;
    const price = toPrice(rawPrice);
    if (price === null) continue;
    prices[key] = price;
  }

  const finishes = normalizeFinishOptions(source.finishes);
  const rawFinishPrices = (
    source.finishPrices && typeof source.finishPrices === 'object' ? source.finishPrices : {}
  ) as Record<string, unknown>;
  const finishPrices: Record<string, number> = {};
  for (const [key, rawPrice] of Object.entries(rawFinishPrices)) {
    const separator = key.lastIndexOf(':');
    if (separator <= 0 || separator === key.length - 1) continue;
    const price = toPrice(rawPrice);
    if (price === null) continue;
    finishPrices[key] = price;
  }

  return {
    services: services.length > 0 ? services : DEFAULT_PRESSING_SERVICES.map((service) => ({ ...service })),
    prices,
    finishes,
    finishPrices,
  };
};

/** Message d'erreur des réglages, ou `null` s'ils sont enregistrables. */
export const validatePressingSettings = (settings: PressingSettings): string | null => {
  if (settings.services.length === 0) {
    return 'Ajoutez au moins un type de prestation.';
  }
  if (settings.services.length > MAX_PRESSING_SERVICES) {
    return `Vous ne pouvez pas dépasser ${MAX_PRESSING_SERVICES} types de prestation.`;
  }
  const labels = new Set<string>();
  const ids = new Set<string>();
  for (const service of settings.services) {
    const label = service.label.trim();
    if (!label) return 'Chaque type de prestation doit avoir un nom.';
    const normalizedLabel = label.toLowerCase();
    if (labels.has(normalizedLabel)) {
      return `La prestation « ${label} » existe déjà.`;
    }
    labels.add(normalizedLabel);
    if (!service.id.trim()) return 'Identifiant de prestation manquant.';
    if (ids.has(service.id)) return `La prestation « ${label} » est en double.`;
    ids.add(service.id);

    const mode = getPressingPricingMode(service);
    if (mode === 'kilo' && !isPrice(service.kiloPrice)) {
      return `Définissez un prix au kilo valide pour « ${label} ».`;
    }
    if (mode === 'forfait') {
      if (!isWeight(service.packageWeightKg)) {
        return `Définissez le poids couvert par le forfait « ${label} ».`;
      }
      if (!isPrice(service.packagePrice)) {
        return `Définissez un prix de forfait valide pour « ${label} ».`;
      }
      if (service.extraKiloPrice !== undefined && !isPrice(service.extraKiloPrice)) {
        return `Le prix du kilo supplémentaire est invalide pour « ${label} ».`;
      }
    }
  }
  for (const [key, price] of Object.entries(settings.prices)) {
    if (!Number.isInteger(price) || price < 0 || price > MAX_PRESSING_PRICE_XOF) {
      return `Prix invalide pour ${key}.`;
    }
  }
  const finishIds = new Set<string>();
  const finishLabels = new Set<string>();
  for (const finish of settings.finishes ?? []) {
    const label = finish.label.trim();
    if (!finish.id.trim()) return 'Identifiant de finition manquant.';
    if (finishIds.has(finish.id)) return `La finition « ${label} » est en double.`;
    finishIds.add(finish.id);
    if (!label) return 'Chaque finition doit avoir un nom.';
    const normalizedLabel = label.toLowerCase();
    if (finishLabels.has(normalizedLabel)) return `La finition « ${label} » existe déjà.`;
    finishLabels.add(normalizedLabel);
  }
  for (const [key, price] of Object.entries(settings.finishPrices ?? {})) {
    if (!Number.isInteger(price) || price < 0 || price > MAX_PRESSING_PRICE_XOF) {
      return `Prix de finition invalide pour ${key}.`;
    }
  }
  return null;
};

/** Libellé d'une prestation à partir de son identifiant. */
export const getPressingServiceLabel = (
  settings: PressingSettings,
  serviceId: string
): string =>
  settings.services.find((service) => service.id === serviceId)?.label ?? '';

/** Prix d'un vêtement pour une prestation à la pièce. */
export const resolvePressingPrice = (
  item: Pick<ClothingItem, 'id' | 'unitPrice'>,
  settings: PressingSettings,
  serviceId: string
): number => {
  const configured = settings.prices[pressingPriceKey(item.id, serviceId)];
  return Number.isInteger(configured) && configured >= 0 ? configured : item.unitPrice;
};

/** `true` si le propriétaire a fixé un prix spécifique pour ce couple. */
export const hasPressingPrice = (
  settings: PressingSettings,
  itemId: string,
  serviceId: string
): boolean => Number.isInteger(settings.prices[pressingPriceKey(itemId, serviceId)]);

export const formatPressingWeight = (weightKg: number): string =>
  String(Math.round(weightKg * 100) / 100).replace('.', ',');

const weightedItem = (
  service: PressingServiceType,
  kind: 'kilo' | 'forfait' | 'extra'
): ClothingItem => {
  const packageWeight = service.packageWeightKg ?? 0;
  const config = {
    kilo: {
      suffix: 'kilo',
      name: `Linge au kilo — ${service.label}`,
      unitPrice: service.kiloPrice ?? 0,
      pricingType: 'kilo' as const,
      unitLabel: 'kg',
      emoji: '⚖️',
    },
    forfait: {
      suffix: 'forfait',
      name: `Forfait ${formatPressingWeight(packageWeight)} kg — ${service.label}`,
      unitPrice: service.packagePrice ?? 0,
      pricingType: 'unit' as const,
      unitLabel: 'forfait',
      emoji: '🧺',
    },
    extra: {
      suffix: 'forfait-extra',
      name: `Kilos supplémentaires — ${service.label}`,
      unitPrice: service.extraKiloPrice ?? 0,
      pricingType: 'kilo' as const,
      unitLabel: 'kg',
      emoji: '⚖️',
    },
  }[kind];
  return {
    id: `pressing:${service.id}:${config.suffix}`,
    name: config.name,
    category: 'all',
    serviceCategory: 'pressing',
    unitPrice: config.unitPrice,
    pricingType: config.pricingType,
    unitLabel: config.unitLabel,
    emoji: config.emoji,
    description: service.label,
  };
};

/** Articles de catalogue nécessaires à une prestation au poids ou au forfait. */
const buildWeightedCatalogItems = (service: PressingServiceType): ClothingItem[] => {
  const mode = getPressingPricingMode(service);
  if (mode === 'kilo') {
    return isPrice(service.kiloPrice) ? [weightedItem(service, 'kilo')] : [];
  }
  if (mode === 'forfait' && isWeight(service.packageWeightKg) && isPrice(service.packagePrice)) {
    return [
      weightedItem(service, 'forfait'),
      ...(isPrice(service.extraKiloPrice) ? [weightedItem(service, 'extra')] : []),
    ];
  }
  return [];
};

export interface PressingCatalogEntry {
  legacyKey: string;
  name: string;
  unitPrice: number;
  unitLabel: string;
  pricingType: PricingType;
  serviceType: string;
  sortOrder: number;
}

/**
 * Lignes de catalogue à refléter côté Supabase. Un forfait est un article
 * `unit` ; ses kilos supplémentaires ont leur propre article `kilo`.
 */
export const buildPressingCatalogEntries = (
  items: readonly ClothingItem[],
  settings: PressingSettings
): PressingCatalogEntry[] => {
  const entries: PressingCatalogEntry[] = [];
  let sortOrder = 10;

  for (const service of settings.services) {
    if (getPressingPricingMode(service) !== 'unit') {
      for (const weighted of buildWeightedCatalogItems(service)) {
        entries.push({
          legacyKey: weighted.id,
          name: weighted.name,
          unitPrice: weighted.unitPrice,
          unitLabel: weighted.unitLabel ?? (weighted.pricingType === 'kilo' ? 'kg' : 'forfait'),
          pricingType: weighted.pricingType,
          serviceType: service.label,
          sortOrder,
        });
        sortOrder += 10;
      }
      continue;
    }

    for (const item of items) {
      if (item.serviceCategory !== 'pressing' && item.serviceCategory !== 'both') continue;
      entries.push({
        legacyKey: `pressing:${service.id}:${item.id}`,
        name: `${item.name} — ${service.label}`,
        unitPrice: resolvePressingPrice(item, settings, service.id),
        unitLabel: item.unitLabel || 'pièce',
        pricingType: 'unit',
        serviceType: service.label,
        sortOrder,
      });
      sortOrder += 10;
    }
  }

  return entries;
};

export interface PressingWeightQuoteBlock {
  kind: 'kilo' | 'forfait' | 'extra';
  item: ClothingItem;
  quantity: number;
  weightKg: number;
  subtotal: number;
}

export interface PressingWeightQuote {
  weightKg: number;
  blocks: PressingWeightQuoteBlock[];
  total: number;
}

/**
 * Devis d'une prestation au kilo ou au forfait. Le poids du bloc forfait est
 * limité au poids couvert ; le reste devient une ligne `extra`, ce qui évite
 * de compter deux fois les kilos dans le récapitulatif.
 */
export const quotePressingWeightService = (
  service: PressingServiceType,
  rawWeightKg: number
): { quote: PressingWeightQuote | null; error: string | null } => {
  const weightKg = toWeight(rawWeightKg);
  if (weightKg === null) {
    return { quote: null, error: `Indiquez un poids entre 0,01 et ${MAX_PRESSING_WEIGHT_KG} kg.` };
  }

  const mode = getPressingPricingMode(service);
  if (mode === 'kilo') {
    if (!isPrice(service.kiloPrice)) {
      return { quote: null, error: `Définissez d’abord le prix au kilo de « ${service.label} ».` };
    }
    const item = weightedItem(service, 'kilo');
    const block = {
      kind: 'kilo' as const,
      item,
      quantity: 1,
      weightKg,
      subtotal: Math.round(item.unitPrice * weightKg),
    };
    return { quote: { weightKg, blocks: [block], total: block.subtotal }, error: null };
  }

  if (mode !== 'forfait') {
    return { quote: null, error: 'Cette prestation est facturée à la pièce.' };
  }
  if (!isWeight(service.packageWeightKg) || !isPrice(service.packagePrice)) {
    return { quote: null, error: `Complétez d’abord le forfait « ${service.label} » dans les Paramètres.` };
  }

  const includedWeight = service.packageWeightKg;
  const baseWeight = Math.min(weightKg, includedWeight);
  const item = weightedItem(service, 'forfait');
  const blocks: PressingWeightQuoteBlock[] = [
    {
      kind: 'forfait',
      item,
      quantity: 1,
      weightKg: baseWeight,
      subtotal: item.unitPrice,
    },
  ];
  const extraWeight = Math.round((weightKg - includedWeight) * 100) / 100;
  if (extraWeight > 0) {
    if (!isPrice(service.extraKiloPrice)) {
      return {
        quote: null,
        error: `Ce forfait est limité à ${formatPressingWeight(includedWeight)} kg. Définissez le prix du kilo supplémentaire dans les Paramètres.`,
      };
    }
    const extraItem = weightedItem(service, 'extra');
    blocks.push({
      kind: 'extra',
      item: extraItem,
      quantity: 1,
      weightKg: extraWeight,
      subtotal: Math.round(extraItem.unitPrice * extraWeight),
    });
  }

  return {
    quote: {
      weightKg,
      blocks,
      total: blocks.reduce((total, block) => total + block.subtotal, 0),
    },
    error: null,
  };
};
