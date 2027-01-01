import type {
  ClothingItem,
  FinishCategory,
  FinishOptionDefinition,
  GarmentFamily,
  PressingExcessPricingMode,
  PressingGarmentTier,
  PressingPricingMode,
  PressingServiceType,
  PressingSettings,
  PressingWeightTier,
  PricingType,
  ProcessingServiceKind,
} from '../types';
import { DEFAULT_FINISH_OPTIONS } from './treatmentCatalog';

/**
 * Prestations du pressing : traitement, modèle de facturation et tarifs.
 * « Express 24h » reste un délai ligne par ligne, jamais une prestation.
 *
 * Modèles supportés :
 * - `unit` : à la pièce selon le vêtement ;
 * - `kilo` : au kilo, avec option de paliers de poids (ex. 10 kg = 5 000,
 *   20 kg = 6 000) et gestion de l'excédent au kilo ou à la pièce ;
 * - `forfait` : forfait poids (simple ou multi-paliers), excédent au kilo
 *   supplémentaire ou à la pièce selon le type de vêtement ;
 * - `garment_bundle` : forfait au nombre de vêtements (ex. 20 vêtements =
 *   2 000 FCFA, tout type de vêtement) + prix facultatif du vêtement sup.
 */

export const MAX_PRESSING_SERVICES = 20;
export const MAX_PRESSING_PRICE_XOF = 1_000_000;
export const MAX_PRESSING_WEIGHT_KG = 1_000;
export const MAX_PRESSING_TIERS = 12;
export const MIN_PRESSING_BUNDLE_GARMENTS = 1;
export const MAX_PRESSING_BUNDLE_GARMENTS = 500;

/**
 * Poids indicatifs (kg/pièce) utilisés uniquement pour pré-remplir le mode
 * « Sélection par vêtements ». L'agent peut modifier le poids réel de chaque
 * article directement au comptoir ou dans le catalogue.
 */
export const DEFAULT_GARMENT_WEIGHTS_KG: Readonly<Record<string, number>> = {
  c1: 0.25, // Chemise
  c2: 0.5, // Pantalon
  c3: 0.45, // Robe
  c4: 1.2, // Costume
  c5: 0.85, // Boubou bazin
  c6: 1.1, // Veste & Manteau
  c7: 0.1, // Foulard & Soie
  c8: 0.35, // Jupe
  c9: 0.55, // Pull & Tricot
  c10: 0.3, // Retouche / Ourlet
  c11: 0.3, // Gilet
  c12: 0.2, // Tee-shirt & Polo
  c13: 0.65, // Jean
  c14: 0.6, // Sweat à capuche
  c15: 0.25, // Short & Culotte
  c16: 1.1, // Tailleur femme
  c17: 0.75, // Combinaison & Salopette
  c18: 0.15, // Marcel & Débardeur
  c19: 1.5, // Veste en cuir
  c20: 1.15, // Doudoune
  c21: 0.9, // Baskets & Chaussures
};

export const getDefaultGarmentWeightKg = (
  item: Pick<ClothingItem, 'id' | 'defaultWeightKg'>
): number => {
  if (typeof item.defaultWeightKg === 'number' && Number.isFinite(item.defaultWeightKg) && item.defaultWeightKg > 0) {
    return Math.round(item.defaultWeightKg * 100) / 100;
  }
  return DEFAULT_GARMENT_WEIGHTS_KG[item.id] ?? 0.35;
};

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

const toGarmentCount = (value: unknown): number | null => {
  const numeric =
    typeof value === 'string' ? Number(value.replace(/[\s\u00a0]/g, '')) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) return null;
  const rounded = Math.round(numeric);
  if (rounded < MIN_PRESSING_BUNDLE_GARMENTS || rounded > MAX_PRESSING_BUNDLE_GARMENTS) return null;
  return rounded;
};

const isPrice = (value: unknown): value is number => toPrice(value) !== null;
const isWeight = (value: unknown): value is number => toWeight(value) !== null;

const toText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';

export const getPressingPricingMode = (
  service: Pick<PressingServiceType, 'pricingMode'> | undefined
): PressingPricingMode => service?.pricingMode ?? 'unit';

export const getPressingExcessPricingMode = (
  service: Pick<PressingServiceType, 'excessPricingMode'> | undefined
): PressingExcessPricingMode =>
  service?.excessPricingMode === 'per_garment' ? 'per_garment' : 'kilo';

const normalizeWeightTiers = (raw: unknown): PressingWeightTier[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const tiers: PressingWeightTier[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const candidate = entry as Partial<PressingWeightTier>;
    const weightKg = toWeight(candidate.weightKg);
    const price = toPrice(candidate.price);
    if (weightKg === null || price === null || seen.has(weightKg)) continue;
    seen.add(weightKg);
    const id = toText(candidate.id) || `wt-${String(weightKg).replace('.', '_')}`;
    tiers.push({ id, weightKg, price });
    if (tiers.length >= MAX_PRESSING_TIERS) break;
  }
  tiers.sort((a, b) => a.weightKg - b.weightKg);
  return tiers;
};

const normalizeGarmentTiers = (raw: unknown): PressingGarmentTier[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const tiers: PressingGarmentTier[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const candidate = entry as Partial<PressingGarmentTier>;
    const garments = toGarmentCount(candidate.garments);
    const price = toPrice(candidate.price);
    if (garments === null || price === null || seen.has(garments)) continue;
    seen.add(garments);
    const id = toText(candidate.id) || `gt-${garments}`;
    tiers.push({ id, garments, price });
    if (tiers.length >= MAX_PRESSING_TIERS) break;
  }
  tiers.sort((a, b) => a.garments - b.garments);
  return tiers;
};

/**
 * Retourne les paliers de poids effectifs d'une prestation :
 * `weightTiers` s'ils sont renseignés, sinon conversion transparente du couple
 * historique `packageWeightKg` / `packagePrice`.
 */
export const getEffectiveWeightTiers = (
  service: Pick<PressingServiceType, 'weightTiers' | 'packageWeightKg' | 'packagePrice'> | undefined
): PressingWeightTier[] => {
  if (!service) return [];
  if (service.weightTiers && service.weightTiers.length > 0) {
    return [...service.weightTiers].sort((a, b) => a.weightKg - b.weightKg);
  }
  if (isWeight(service.packageWeightKg) && isPrice(service.packagePrice)) {
    return [
      {
        id: 'legacy-package',
        weightKg: service.packageWeightKg,
        price: service.packagePrice,
      },
    ];
  }
  return [];
};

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
 * par défaut ; un tableau présent fait foi.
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
      const weightTiers = normalizeWeightTiers(candidate.weightTiers);
      const extraKiloPrice = toPrice(candidate.extraKiloPrice);
      const excessPricingMode =
        candidate.excessPricingMode === 'per_garment' ? 'per_garment' : undefined;
      const excessServiceId = toText(candidate.excessServiceId);
      services.push({
        id,
        label,
        pricingMode: 'kilo',
        ...(kiloPrice !== null ? { kiloPrice } : {}),
        ...(weightTiers.length > 0 ? { weightTiers } : {}),
        ...(extraKiloPrice !== null ? { extraKiloPrice } : {}),
        ...(excessPricingMode ? { excessPricingMode } : {}),
        ...(excessPricingMode && excessServiceId ? { excessServiceId } : {}),
        ...extras,
      });
    } else if (mode === 'forfait') {
      const packageWeightKg = toWeight(candidate.packageWeightKg);
      const packagePrice = toPrice(candidate.packagePrice);
      const extraKiloPrice = toPrice(candidate.extraKiloPrice);
      const weightTiers = normalizeWeightTiers(candidate.weightTiers);
      const excessPricingMode =
        candidate.excessPricingMode === 'per_garment' ? 'per_garment' : undefined;
      const excessServiceId = toText(candidate.excessServiceId);
      services.push({
        id,
        label,
        pricingMode: 'forfait',
        ...(packageWeightKg !== null ? { packageWeightKg } : {}),
        ...(packagePrice !== null ? { packagePrice } : {}),
        ...(extraKiloPrice !== null ? { extraKiloPrice } : {}),
        ...(weightTiers.length > 0 ? { weightTiers } : {}),
        ...(excessPricingMode ? { excessPricingMode } : {}),
        ...(excessPricingMode && excessServiceId ? { excessServiceId } : {}),
        ...extras,
      });
    } else if (mode === 'garment_bundle') {
      const garmentTiers = normalizeGarmentTiers(candidate.garmentTiers);
      const extraGarmentPrice = toPrice(candidate.extraGarmentPrice);
      services.push({
        id,
        label,
        pricingMode: 'garment_bundle',
        garmentTiers,
        ...(extraGarmentPrice !== null ? { extraGarmentPrice } : {}),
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
    if (mode === 'kilo') {
      const hasTiers = (service.weightTiers?.length ?? 0) > 0;
      if (!hasTiers && !isPrice(service.kiloPrice)) {
        return `Définissez un prix au kilo valide pour « ${label} ».`;
      }
      if (service.kiloPrice !== undefined && !isPrice(service.kiloPrice)) {
        return `Définissez un prix au kilo valide pour « ${label} ».`;
      }
      if (service.extraKiloPrice !== undefined && !isPrice(service.extraKiloPrice)) {
        return `Le prix du kilo supplémentaire est invalide pour « ${label} ».`;
      }
      if (service.weightTiers) {
        const tierWeights = new Set<number>();
        for (const tier of service.weightTiers) {
          if (!isWeight(tier.weightKg) || !isPrice(tier.price)) {
            return `Palier de poids invalide pour « ${label} ».`;
          }
          if (tierWeights.has(tier.weightKg)) {
            return `Deux paliers ont le même poids (${formatPressingWeight(tier.weightKg)} kg) pour « ${label} ».`;
          }
          tierWeights.add(tier.weightKg);
        }
      }
    }
    if (mode === 'forfait') {
      const tiers = getEffectiveWeightTiers(service);
      if (tiers.length === 0) {
        if (!isWeight(service.packageWeightKg)) {
          return `Définissez le poids couvert par le forfait « ${label} ».`;
        }
        if (!isPrice(service.packagePrice)) {
          return `Définissez un prix de forfait valide pour « ${label} ».`;
        }
      } else {
        const tierWeights = new Set<number>();
        for (const tier of tiers) {
          if (!isWeight(tier.weightKg)) {
            return `Définissez le poids couvert par chaque palier de « ${label} ».`;
          }
          if (!isPrice(tier.price)) {
            return `Définissez un prix valide pour chaque palier de « ${label} ».`;
          }
          if (tierWeights.has(tier.weightKg)) {
            return `Deux paliers ont le même poids (${formatPressingWeight(tier.weightKg)} kg) pour « ${label} ».`;
          }
          tierWeights.add(tier.weightKg);
        }
      }
      if (service.extraKiloPrice !== undefined && !isPrice(service.extraKiloPrice)) {
        return `Le prix du kilo supplémentaire est invalide pour « ${label} ».`;
      }
    }
    if (mode === 'garment_bundle') {
      const tiers = service.garmentTiers ?? [];
      if (tiers.length === 0 && !isPrice(service.extraGarmentPrice)) {
        return `Ajoutez au moins un palier de vêtements (ex. 20 vêtements = 2 000 FCFA) pour « ${label} ».`;
      }
      const counts = new Set<number>();
      for (const tier of tiers) {
        if (toGarmentCount(tier.garments) === null || !isPrice(tier.price)) {
          return `Palier de vêtements invalide pour « ${label} ».`;
        }
        if (counts.has(tier.garments)) {
          return `Deux paliers ont le même nombre de vêtements (${tier.garments}) pour « ${label} ».`;
        }
        counts.add(tier.garments);
      }
      if (service.extraGarmentPrice !== undefined && !isPrice(service.extraGarmentPrice)) {
        return `Prix du vêtement supplémentaire invalide pour « ${label} ».`;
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

export const formatGarmentCount = (count: number): string =>
  `${count} vêtement${Math.abs(count) > 1 ? 's' : ''}`;

const weightedItem = (
  service: PressingServiceType,
  kind: 'kilo' | 'forfait' | 'extra',
  tierOverride?: PressingWeightTier
): ClothingItem => {
  const packageWeight = tierOverride?.weightKg ?? service.packageWeightKg ?? 0;
  const packagePrice = tierOverride?.price ?? service.packagePrice ?? 0;
  const suffix =
    kind === 'forfait'
      ? tierOverride && tierOverride.id !== 'legacy-package'
        ? `forfait-${String(tierOverride.weightKg).replace('.', '_')}`
        : 'forfait'
      : kind === 'extra'
        ? 'forfait-extra'
        : 'kilo';
  const config = {
    kilo: {
      name: `Linge au kilo — ${service.label}`,
      unitPrice: service.kiloPrice ?? 0,
      pricingType: 'kilo' as const,
      unitLabel: 'kg',
      emoji: '⚖️',
    },
    forfait: {
      name: `Forfait ${formatPressingWeight(packageWeight)} kg — ${service.label}`,
      unitPrice: packagePrice,
      pricingType: 'unit' as const,
      unitLabel: 'forfait',
      emoji: '🧺',
    },
    extra: {
      name: `Kilos supplémentaires — ${service.label}`,
      unitPrice: service.extraKiloPrice ?? 0,
      pricingType: 'kilo' as const,
      unitLabel: 'kg',
      emoji: '⚖️',
    },
  }[kind];
  return {
    id: `pressing:${service.id}:${suffix}`,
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

const bundleItem = (
  service: PressingServiceType,
  kind: 'forfait' | 'extra',
  tier?: PressingGarmentTier
): ClothingItem => {
  if (kind === 'forfait' && tier) {
    return {
      id: `pressing:${service.id}:bundle-${tier.garments}`,
      name: `Forfait ${formatGarmentCount(tier.garments)} — ${service.label}`,
      category: 'all',
      serviceCategory: 'pressing',
      unitPrice: tier.price,
      pricingType: 'unit',
      unitLabel: 'forfait',
      emoji: '🧺',
      description: service.label,
    };
  }
  return {
    id: `pressing:${service.id}:bundle-extra`,
    name: `Vêtements supplémentaires — ${service.label}`,
    category: 'all',
    serviceCategory: 'pressing',
    unitPrice: service.extraGarmentPrice ?? 0,
    pricingType: 'unit',
    unitLabel: 'vêtement',
    emoji: '👕',
    description: service.label,
  };
};

/** Articles de catalogue nécessaires à une prestation non unitaire. */
const buildNonUnitCatalogItems = (service: PressingServiceType): ClothingItem[] => {
  const mode = getPressingPricingMode(service);
  if (mode === 'kilo') {
    const items: ClothingItem[] = [];
    if (isPrice(service.kiloPrice)) items.push(weightedItem(service, 'kilo'));
    for (const tier of service.weightTiers ?? []) {
      items.push(weightedItem(service, 'forfait', tier));
    }
    if (isPrice(service.extraKiloPrice)) items.push(weightedItem(service, 'extra'));
    return items;
  }
  if (mode === 'forfait') {
    const tiers = getEffectiveWeightTiers(service);
    if (tiers.length === 0) return [];
    return [
      ...tiers.map((tier) => weightedItem(service, 'forfait', tier)),
      ...(isPrice(service.extraKiloPrice) ? [weightedItem(service, 'extra')] : []),
    ];
  }
  if (mode === 'garment_bundle') {
    const items: ClothingItem[] = (service.garmentTiers ?? []).map((tier) =>
      bundleItem(service, 'forfait', tier)
    );
    if (isPrice(service.extraGarmentPrice) && (service.extraGarmentPrice ?? 0) > 0) {
      items.push(bundleItem(service, 'extra'));
    }
    return items;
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
 * Lignes de catalogue à refléter côté Supabase. Un forfait (poids ou nombre de
 * vêtements) est un article `unit` ; les kilos au-delà sont des articles `kilo`.
 */
export const buildPressingCatalogEntries = (
  items: readonly ClothingItem[],
  settings: PressingSettings
): PressingCatalogEntry[] => {
  const entries: PressingCatalogEntry[] = [];
  let sortOrder = 10;

  for (const service of settings.services) {
    if (getPressingPricingMode(service) !== 'unit') {
      for (const nonUnit of buildNonUnitCatalogItems(service)) {
        entries.push({
          legacyKey: nonUnit.id,
          name: nonUnit.name,
          unitPrice: nonUnit.unitPrice,
          unitLabel: nonUnit.unitLabel ?? (nonUnit.pricingType === 'kilo' ? 'kg' : 'forfait'),
          pricingType: nonUnit.pricingType,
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
  kind: 'kilo' | 'forfait' | 'extra' | 'per_garment';
  item: ClothingItem;
  quantity: number;
  weightKg: number;
  garments?: number;
  subtotal: number;
}

export interface PressingWeightQuote {
  weightKg: number;
  blocks: PressingWeightQuoteBlock[];
  total: number;
}

/**
 * Devis d'une prestation au kilo ou au forfait (saisie directe du poids).
 * Conserve intégralement la compatibilité avec les forfaits simples existants.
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
    const tiers = service.weightTiers ?? [];
    if (tiers.length > 0 && !isPrice(service.kiloPrice)) {
      const sorted = [...tiers].sort((a, b) => a.weightKg - b.weightKg);
      const chosen =
        sorted.find((tier) => tier.weightKg >= weightKg) ?? sorted[sorted.length - 1];
      const baseWeight = Math.min(weightKg, chosen.weightKg);
      const blocks: PressingWeightQuoteBlock[] = [
        {
          kind: 'forfait',
          item: weightedItem(service, 'forfait', chosen),
          quantity: 1,
          weightKg: baseWeight,
          subtotal: chosen.price,
        },
      ];
      const extraWeight = Math.round((weightKg - chosen.weightKg) * 100) / 100;
      if (extraWeight > 0) {
        if (!isPrice(service.extraKiloPrice)) {
          return {
            quote: null,
            error: `Poids supérieur au palier ${formatPressingWeight(chosen.weightKg)} kg. Passez en « Sélection par vêtements » ou définissez le tarif du kilo supplémentaire.`,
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
    }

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
    return { quote: null, error: 'Cette prestation n’est pas facturée au poids.' };
  }
  const tiers = getEffectiveWeightTiers(service);
  if (tiers.length === 0) {
    return { quote: null, error: `Complétez d’abord le forfait « ${service.label} » dans les Paramètres.` };
  }

  const chosen = tiers.find((tier) => tier.weightKg >= weightKg) ?? tiers[tiers.length - 1];
  const includedWeight = chosen.weightKg;
  const baseWeight = Math.min(weightKg, includedWeight);
  const item = weightedItem(service, 'forfait', chosen);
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

// ============================================================================
// Forfait au nombre de vêtements (ex. 20 vêtements = 2 000 FCFA, tout type)
// ============================================================================

export interface PressingGarmentBundleQuoteBlock {
  kind: 'forfait' | 'extra';
  item: ClothingItem;
  tierId?: string;
  garmentsPerUnit: number;
  quantity: number;
  garments: number;
  unitPrice: number;
  subtotal: number;
}

export interface PressingGarmentBundleQuote {
  garments: number;
  blocks: PressingGarmentBundleQuoteBlock[];
  total: number;
  averagePerGarment: number;
  summary: string;
}

/**
 * Calcule la combinaison la moins chère de forfaits au nombre de vêtements
 * (+ vêtements supplémentaires éventuels) couvrant `garments` pièces.
 */
export const quotePressingGarmentBundle = (
  service: PressingServiceType,
  rawGarments: number
): { quote: PressingGarmentBundleQuote | null; error: string | null } => {
  if (getPressingPricingMode(service) !== 'garment_bundle') {
    return { quote: null, error: 'Cette prestation n’est pas un forfait au nombre de vêtements.' };
  }
  const count = toGarmentCount(rawGarments);
  if (count === null) {
    return {
      quote: null,
      error: `Indiquez un nombre de vêtements entre ${MIN_PRESSING_BUNDLE_GARMENTS} et ${MAX_PRESSING_BUNDLE_GARMENTS}.`,
    };
  }

  const tiers = [...(service.garmentTiers ?? [])]
    .filter((tier) => tier.garments > 0 && tier.price >= 0)
    .sort((a, b) => b.garments - a.garments);
  const extraPrice = isPrice(service.extraGarmentPrice) && (service.extraGarmentPrice ?? 0) > 0
    ? service.extraGarmentPrice!
    : 0;

  if (tiers.length === 0 && extraPrice <= 0) {
    return {
      quote: null,
      error: `Définissez au moins un palier de vêtements pour « ${service.label} » dans les Paramètres.`,
    };
  }

  const maxTier = tiers[0]?.garments ?? 0;
  const limit = count + (maxTier > 0 ? maxTier - 1 : 0);
  const dpCost = new Array<number>(limit + 1).fill(Infinity);
  const dpBlocks = new Array<number>(limit + 1).fill(Infinity);
  const dpPrev: Array<{ prev: number; tierId?: string } | null> = new Array(limit + 1).fill(null);
  dpCost[0] = 0;
  dpBlocks[0] = 0;

  for (let i = 1; i <= limit; i += 1) {
    if (extraPrice > 0 && dpCost[i - 1] < Infinity) {
      const candidateCost = dpCost[i - 1] + extraPrice;
      const candidateBlocks = dpBlocks[i - 1] + 1;
      if (
        candidateCost < dpCost[i] ||
        (candidateCost === dpCost[i] && candidateBlocks < dpBlocks[i])
      ) {
        dpCost[i] = candidateCost;
        dpBlocks[i] = candidateBlocks;
        dpPrev[i] = { prev: i - 1 };
      }
    }

    for (const tier of tiers) {
      if (i < tier.garments) continue;
      const prevCost = dpCost[i - tier.garments];
      if (prevCost === Infinity) continue;
      const candidateCost = prevCost + tier.price;
      const candidateBlocks = dpBlocks[i - tier.garments] + 1;
      if (
        candidateCost < dpCost[i] ||
        (candidateCost === dpCost[i] && candidateBlocks < dpBlocks[i])
      ) {
        dpCost[i] = candidateCost;
        dpBlocks[i] = candidateBlocks;
        dpPrev[i] = { prev: i - tier.garments, tierId: tier.id };
      }
    }
  }

  let bestCovered = -1;
  let bestCost = Infinity;
  let bestBlocks = Infinity;
  for (let covered = count; covered <= limit; covered += 1) {
    const cost = dpCost[covered];
    if (cost === Infinity) continue;
    const better =
      cost < bestCost ||
      (cost === bestCost &&
        (covered < bestCovered || (covered === bestCovered && dpBlocks[covered] < bestBlocks)));
    if (better) {
      bestCovered = covered;
      bestCost = cost;
      bestBlocks = dpBlocks[covered];
    }
  }

  if (bestCovered === -1) {
    return {
      quote: null,
      error: `Aucun palier ne couvre exactement ${formatGarmentCount(count)}. Ajoutez un prix du vêtement supplémentaire dans les Paramètres.`,
    };
  }

  const tierCounts = new Map<string, number>();
  let extraCount = 0;
  let cursor = bestCovered;
  while (cursor > 0) {
    const step = dpPrev[cursor];
    if (!step) return { quote: null, error: 'Calcul de forfait impossible.' };
    if (step.tierId) tierCounts.set(step.tierId, (tierCounts.get(step.tierId) ?? 0) + 1);
    else extraCount += 1;
    cursor = step.prev;
  }

  const blocks: PressingGarmentBundleQuoteBlock[] = [];
  for (const tier of tiers) {
    const quantity = tierCounts.get(tier.id) ?? 0;
    if (quantity === 0) continue;
    blocks.push({
      kind: 'forfait',
      item: bundleItem(service, 'forfait', tier),
      tierId: tier.id,
      garmentsPerUnit: tier.garments,
      quantity,
      garments: tier.garments * quantity,
      unitPrice: tier.price,
      subtotal: tier.price * quantity,
    });
  }

  if (extraCount > 0) {
    blocks.push({
      kind: 'extra',
      item: bundleItem(service, 'extra'),
      garmentsPerUnit: 1,
      quantity: extraCount,
      garments: extraCount,
      unitPrice: extraPrice,
      subtotal: extraPrice * extraCount,
    });
  }

  const total = blocks.reduce((sum, block) => sum + block.subtotal, 0);
  const summary = blocks
    .map((block) =>
      block.kind === 'forfait'
        ? `${block.quantity} forfait${block.quantity > 1 ? 's' : ''} de ${formatGarmentCount(block.garmentsPerUnit)}`
        : `${formatGarmentCount(block.quantity)} supp.`
    )
    .join(' + ');

  return {
    quote: {
      garments: count,
      blocks,
      total,
      averagePerGarment: Math.round(total / count),
      summary,
    },
    error: null,
  };
};

// ============================================================================
// Sélection au poids par vêtements + paliers de kg + excédent à la pièce / au kg
// ============================================================================

export interface SelectedWeightedGarmentLine {
  item: ClothingItem;
  quantity: number;
  /** Poids unitaire effectif d'une pièce (modifiable au comptoir). */
  unitWeightKg: number;
}

export interface GarmentWeightAllocation {
  item: ClothingItem;
  quantity: number;
  unitWeightKg: number;
  totalWeightKg: number;
  includedCount: number;
  excessCount: number;
  includedWeightKg: number;
  excessWeightKg: number;
  /** Tarif unitaire appliqué aux pièces en excédent (si excédent à la pièce). */
  excessUnitPrice: number;
  excessSubtotal: number;
}

export interface PressingTieredWeightQuote {
  totalWeightKg: number;
  totalGarments: number;
  selectedTier: PressingWeightTier | null;
  excessPricingMode: PressingExcessPricingMode;
  excessServiceLabel: string;
  coveredWeightKg: number;
  excessWeightKg: number;
  allocations: GarmentWeightAllocation[];
  blocks: PressingWeightQuoteBlock[];
  total: number;
  /** Palier offrant un total strictement inférieur (si disponible). */
  recommendedTier: PressingWeightTier | null;
  savingsWithRecommended: number;
}

const resolveExcessUnitPrice = (
  item: ClothingItem,
  service: PressingServiceType,
  settings: PressingSettings
): { price: number; label: string } => {
  const configuredServiceId = service.excessServiceId;
  const targetService = configuredServiceId
    ? settings.services.find((candidate) => candidate.id === configuredServiceId)
    : undefined;
  const serviceId = targetService?.id ?? service.id;
  const label = targetService?.label ?? service.label;
  return {
    price: resolvePressingPrice(item, settings, serviceId),
    label,
  };
};

const evaluateWeightTierQuote = (
  service: PressingServiceType,
  settings: PressingSettings,
  lines: readonly SelectedWeightedGarmentLine[],
  tier: PressingWeightTier
): {
  allocations: GarmentWeightAllocation[];
  blocks: PressingWeightQuoteBlock[];
  coveredWeightKg: number;
  excessWeightKg: number;
  total: number;
  excessServiceLabel: string;
  error: string | null;
} => {
  const excessMode = getPressingExcessPricingMode(service);
  const totalWeightKg = Math.round(
    lines.reduce((sum, line) => sum + line.unitWeightKg * line.quantity, 0) * 100
  ) / 100;
  const coveredWeightKg = Math.min(totalWeightKg, tier.weightKg);
  const excessWeightKg = Math.max(0, Math.round((totalWeightKg - tier.weightKg) * 100) / 100);

  let remainingCapacity = tier.weightKg;
  let excessServiceLabel = service.label;
  const allocations: GarmentWeightAllocation[] = [];
  const blocks: PressingWeightQuoteBlock[] = [
    {
      kind: 'forfait',
      item: weightedItem(service, 'forfait', tier),
      quantity: 1,
      weightKg: coveredWeightKg,
      garments: 0,
      subtotal: tier.price,
    },
  ];

  for (const line of lines) {
    const qty = Math.max(0, Math.round(line.quantity));
    const unitWeight = Math.max(0, Math.round(line.unitWeightKg * 100) / 100);
    if (qty <= 0 || unitWeight <= 0) continue;

    let includedCount = 0;
    let excessCount = 0;
    for (let piece = 0; piece < qty; piece += 1) {
      if (remainingCapacity + 0.0001 >= unitWeight) {
        remainingCapacity = Math.max(0, Math.round((remainingCapacity - unitWeight) * 100) / 100);
        includedCount += 1;
      } else {
        excessCount += 1;
      }
    }

    const { price, label } = resolveExcessUnitPrice(line.item, service, settings);
    excessServiceLabel = label;
    const excessSubtotal = excessMode === 'per_garment' ? excessCount * price : 0;
    const totalLineWeight = Math.round(qty * unitWeight * 100) / 100;
    const includedWeight = Math.round(includedCount * unitWeight * 100) / 100;
    const excessWeight = Math.round(excessCount * unitWeight * 100) / 100;

    allocations.push({
      item: line.item,
      quantity: qty,
      unitWeightKg: unitWeight,
      totalWeightKg: totalLineWeight,
      includedCount,
      excessCount,
      includedWeightKg: includedWeight,
      excessWeightKg: excessWeight,
      excessUnitPrice: price,
      excessSubtotal,
    });

    if (excessMode === 'per_garment' && excessCount > 0) {
      blocks.push({
        kind: 'per_garment',
        item: {
          ...line.item,
          unitPrice: price,
          description: `Excédent hors forfait ${formatPressingWeight(tier.weightKg)} kg (${label})`,
        },
        quantity: excessCount,
        weightKg: excessWeight,
        garments: excessCount,
        subtotal: excessSubtotal,
      });
    }
  }

  const includedGarmentsCount = allocations.reduce((sum, entry) => sum + entry.includedCount, 0);
  blocks[0].garments = includedGarmentsCount;

  if (excessMode === 'kilo' && excessWeightKg > 0) {
    if (!isPrice(service.extraKiloPrice)) {
      return {
        allocations,
        blocks,
        coveredWeightKg,
        excessWeightKg,
        total: blocks.reduce((sum, block) => sum + block.subtotal, 0),
        excessServiceLabel,
        error: `Dépassement de ${formatPressingWeight(excessWeightKg)} kg au-delà du palier ${formatPressingWeight(tier.weightKg)} kg. Définissez le tarif du kilo supplémentaire ou basculez l’excédent à la pièce dans les Paramètres.`,
      };
    }
    const extraItem = weightedItem(service, 'extra');
    blocks.push({
      kind: 'extra',
      item: extraItem,
      quantity: 1,
      weightKg: excessWeightKg,
      subtotal: Math.round(extraItem.unitPrice * excessWeightKg),
    });
  }

  return {
    allocations,
    blocks,
    coveredWeightKg,
    excessWeightKg,
    total: blocks.reduce((sum, block) => sum + block.subtotal, 0),
    excessServiceLabel,
    error: null,
  };
};

/**
 * Calcule le devis d'un dépôt composé de vêtements pesés individuellement.
 * - Compare automatiquement les paliers de poids définis par le propriétaire
 *   (ex. 10 kg = 5 000 FCFA, 20 kg = 6 000 FCFA).
 * - Facture l'excédent soit à la pièce (selon le type de vêtement et la
 *   prestation choisie), soit au kilo supplémentaire.
 * - Recommande automatiquement un palier supérieur s'il revient moins cher.
 */
export const quotePressingWeightWithGarments = (
  service: PressingServiceType,
  settings: PressingSettings,
  lines: readonly SelectedWeightedGarmentLine[],
  selectedTierId?: string
): { quote: PressingTieredWeightQuote | null; error: string | null } => {
  const validLines = lines.filter((line) => line.quantity > 0 && line.unitWeightKg > 0);
  if (validLines.length === 0) {
    return { quote: null, error: null };
  }

  const totalWeightKg = Math.round(
    validLines.reduce((sum, line) => sum + line.unitWeightKg * line.quantity, 0) * 100
  ) / 100;
  const totalGarments = validLines.reduce((sum, line) => sum + Math.round(line.quantity), 0);
  const tiers = getEffectiveWeightTiers(service);
  const excessMode = getPressingExcessPricingMode(service);

  // Cas simple sans palier : prix au kilo pur
  if (tiers.length === 0) {
    if (!isPrice(service.kiloPrice)) {
      return { quote: null, error: `Définissez un prix au kilo ou un palier de poids pour « ${service.label} ».` };
    }
    const item = weightedItem(service, 'kilo');
    const subtotal = Math.round(item.unitPrice * totalWeightKg);
    const allocations: GarmentWeightAllocation[] = validLines.map((line) => ({
      item: line.item,
      quantity: Math.round(line.quantity),
      unitWeightKg: Math.round(line.unitWeightKg * 100) / 100,
      totalWeightKg: Math.round(line.quantity * line.unitWeightKg * 100) / 100,
      includedCount: Math.round(line.quantity),
      excessCount: 0,
      includedWeightKg: Math.round(line.quantity * line.unitWeightKg * 100) / 100,
      excessWeightKg: 0,
      excessUnitPrice: 0,
      excessSubtotal: 0,
    }));
    return {
      quote: {
        totalWeightKg,
        totalGarments,
        selectedTier: null,
        excessPricingMode: excessMode,
        excessServiceLabel: service.label,
        coveredWeightKg: totalWeightKg,
        excessWeightKg: 0,
        allocations,
        blocks: [
          {
            kind: 'kilo',
            item,
            quantity: 1,
            weightKg: totalWeightKg,
            garments: totalGarments,
            subtotal,
          },
        ],
        total: subtotal,
        recommendedTier: null,
        savingsWithRecommended: 0,
      },
      error: null,
    };
  }

  // Évalue tous les paliers valides pour trouver le meilleur prix
  const evaluations = tiers.map((tier) => ({
    tier,
    result: evaluateWeightTierQuote(service, settings, validLines, tier),
  }));

  const validEvaluations = evaluations.filter((entry) => entry.result.error === null);
  const bestEvaluation = validEvaluations.length > 0
    ? validEvaluations.reduce((best, candidate) =>
        candidate.result.total < best.result.total ||
        (candidate.result.total === best.result.total && candidate.tier.weightKg > best.tier.weightKg)
          ? candidate
          : best
      )
    : null;

  const chosenEntry = selectedTierId
    ? evaluations.find((entry) => entry.tier.id === selectedTierId)
    : bestEvaluation ?? evaluations[evaluations.length - 1];

  if (!chosenEntry) {
    return { quote: null, error: 'Palier de poids introuvable.' };
  }

  if (chosenEntry.result.error) {
    return { quote: null, error: chosenEntry.result.error };
  }

  const recommendedEntry =
    bestEvaluation && bestEvaluation.tier.id !== chosenEntry.tier.id && bestEvaluation.result.total < chosenEntry.result.total
      ? bestEvaluation
      : null;

  return {
    quote: {
      totalWeightKg,
      totalGarments,
      selectedTier: chosenEntry.tier,
      excessPricingMode: excessMode,
      excessServiceLabel: chosenEntry.result.excessServiceLabel,
      coveredWeightKg: chosenEntry.result.coveredWeightKg,
      excessWeightKg: chosenEntry.result.excessWeightKg,
      allocations: chosenEntry.result.allocations,
      blocks: chosenEntry.result.blocks,
      total: chosenEntry.result.total,
      recommendedTier: recommendedEntry?.tier ?? null,
      savingsWithRecommended: recommendedEntry
        ? chosenEntry.result.total - recommendedEntry.result.total
        : 0,
    },
    error: null,
  };
};
