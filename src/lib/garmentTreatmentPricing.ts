import type {
  ClothingItem,
  FinishOptionDefinition,
  OrderLineFinish,
  PressingSettings,
  PressingServiceType,
} from '../types';
import { DEFAULT_FINISH_OPTIONS } from './treatmentCatalog';
import {
  evaluateFinishOption,
  evaluateTreatmentCompatibility,
  resolveProcessingTreatment,
  type FinishEvaluation,
} from './garmentTreatmentRules';
import { getPressingPricingMode, pressingPriceKey } from './pressing';

/**
 * Tarification manuelle par vêtement : traitement principal + finitions.
 *
 * Règles (décisions produit) :
 * - un prix **explicite** trouvé dans la matrice fait foi, même à 0 (gratuité
 *   volontaire) ;
 * - à défaut, le prix de base du vêtement est hérité (comportement historique
 *   des boutiques déjà configurées) ;
 * - sans prix explicite ni prix de base (> 0), le tarif est **manquant** :
 *   la ligne n'est pas validable — aucun montant supposé ;
 * - une finition n'hérite d'aucun prix : sans tarif configuré pour le
 *   vêtement, elle n'est pas sélectionnable ;
 * - l'Express n'est **pas** tarifé ici : il reste une majoration de la ligne
 *   (`pricing.ts`, ×2 sur le sous-total de la ligne, finitions comprises),
 *   jamais un traitement ni une finition.
 *
 * Les montants sont des FCFA entiers, arrondis une seule fois par composante.
 */

export interface TreatmentPriceResolution {
  configured: boolean;
  priceXof: number | null;
  source: 'specific' | 'base' | 'free_configured' | null;
}

/** Prix d'un traitement pour un vêtement, sans jamais supposer de tarif. */
export const resolveTreatmentPrice = (
  garment: Pick<ClothingItem, 'id' | 'unitPrice'>,
  settings: PressingSettings,
  treatmentId: string,
): TreatmentPriceResolution => {
  const specific = settings.prices[pressingPriceKey(garment.id, treatmentId)];
  if (Number.isInteger(specific) && specific >= 0) {
    return {
      configured: true,
      priceXof: specific,
      source: specific === 0 ? 'free_configured' : 'specific',
    };
  }
  if (Number.isInteger(garment.unitPrice) && garment.unitPrice > 0) {
    return { configured: true, priceXof: garment.unitPrice, source: 'base' };
  }
  return { configured: false, priceXof: null, source: null };
};

/** Prix d'une finition pour un vêtement ; `null` = non configuré. */
export const resolveFinishPrice = (
  garmentId: string,
  settings: PressingSettings,
  finishId: string,
): number | null => {
  const configured = settings.finishPrices?.[pressingPriceKey(garmentId, finishId)];
  return typeof configured === 'number' && Number.isInteger(configured) && configured >= 0
    ? configured
    : null;
};

/** Définition de finition effective : réglages du pressing, sinon défaut. */
export const resolveFinishDefinition = (
  settings: PressingSettings,
  finishId: string,
): FinishOptionDefinition | undefined =>
  (settings.finishes ?? DEFAULT_FINISH_OPTIONS).find((finish) => finish.id === finishId);

export type GarmentTreatmentQuoteStatus =
  | 'ok'
  | 'incompatible'
  | 'inspection_required'
  | 'service_inactive'
  | 'price_missing'
  | 'finish_unavailable';

export interface GarmentTreatmentQuoteFinish extends OrderLineFinish {
  status: FinishEvaluation['status'];
}

export interface GarmentTreatmentQuote {
  status: GarmentTreatmentQuoteStatus;
  reasons: string[];
  treatmentId: string;
  treatmentLabel: string;
  /** Prix unitaire du traitement seul ; `null` si non chiffrable. */
  treatmentUnitPrice: number | null;
  priceSource: TreatmentPriceResolution['source'];
  finishes: GarmentTreatmentQuoteFinish[];
  /** Prix unitaire total (traitement + finitions) ; `null` si non chiffrable. */
  unitPrice: number | null;
  /** Sous-total de ligne (prix unitaire × quantité), hors majoration Express. */
  subtotal: number | null;
}

export interface QuoteGarmentTreatmentInput {
  garment: ClothingItem;
  settings: PressingSettings;
  treatmentId: string;
  quantity?: number;
  /** Identifiants de finitions choisies pour cette ligne. */
  finishIds?: readonly string[];
}

const findService = (settings: PressingSettings, treatmentId: string): PressingServiceType | undefined =>
  settings.services.find((service) => service.id === treatmentId);

/**
 * Devis déterministe d'une ligne vêtement × traitement × finitions.
 * La majoration Express n'est pas incluse (dimension délai séparée, tarifée
 * par `calculateOrderTotals` sur le sous-total de la ligne).
 */
export const quoteGarmentTreatmentLine = (
  input: QuoteGarmentTreatmentInput,
): GarmentTreatmentQuote => {
  const { garment, settings, treatmentId } = input;
  const quantity = input.quantity ?? 1;
  const service = findService(settings, treatmentId);

  if (!service) {
    return {
      status: 'service_inactive',
      reasons: [`Traitement inconnu ou non activé pour ce pressing.`],
      treatmentId,
      treatmentLabel: treatmentId,
      treatmentUnitPrice: null,
      priceSource: null,
      finishes: [],
      unitPrice: null,
      subtotal: null,
    };
  }

  const treatment = resolveProcessingTreatment(service);
  const compatibility = evaluateTreatmentCompatibility(garment, service);
  const price = resolveTreatmentPrice(garment, settings, treatmentId);
  const pricingMode = getPressingPricingMode(service);

  const finishIds = [...new Set(input.finishIds ?? [])];
  const finishes: GarmentTreatmentQuoteFinish[] = finishIds.map((finishId) => {
    const definition = resolveFinishDefinition(settings, finishId);
    const finishPrice = resolveFinishPrice(garment.id, settings, finishId);
    if (!definition) {
      return { finishId, label: finishId, unitPrice: 0, status: 'inactive' as const };
    }
    const evaluation =
      pricingMode !== 'unit'
        ? { status: 'incompatible' as const, reasons: ['Les finitions ne s’appliquent qu’aux prestations à la pièce.'] }
        : evaluateFinishOption({
            garment,
            finish: definition,
            treatmentId,
            hasConfiguredPrice: finishPrice !== null,
          });
    return {
      finishId,
      label: definition.label,
      unitPrice: finishPrice ?? 0,
      status: evaluation.status,
    };
  });

  const finishReasons = finishes
    .filter((finish) => finish.status !== 'available')
    .map((finish) => {
      const definition = resolveFinishDefinition(settings, finish.finishId);
      const evaluation = definition
        ? evaluateFinishOption({
            garment,
            finish: definition,
            treatmentId,
            hasConfiguredPrice: resolveFinishPrice(garment.id, settings, finish.finishId) !== null,
          })
        : null;
      return evaluation?.reasons[0] ?? `Finition « ${finish.label} » indisponible.`;
    });

  let status: GarmentTreatmentQuoteStatus = 'ok';
  const reasons = [...compatibility.reasons];
  if (compatibility.status === 'incompatible') status = 'incompatible';
  else if (compatibility.status === 'inspection_required') status = 'inspection_required';
  else if (compatibility.status === 'service_inactive') status = 'service_inactive';

  if (status === 'ok' && !price.configured) {
    status = 'price_missing';
    reasons.push(
      `Tarif de « ${treatment.label} » non configuré pour « ${garment.name} » : renseignez-le dans les Paramètres.`,
    );
  }
  if (status === 'ok' && finishReasons.length > 0) {
    status = 'finish_unavailable';
    reasons.push(...finishReasons);
  }

  const treatmentUnitPrice = price.configured ? price.priceXof : null;
  const finishesTotal = finishes.reduce((sum, finish) => sum + finish.unitPrice, 0);
  const unitPrice =
    status === 'ok' && treatmentUnitPrice !== null ? treatmentUnitPrice + finishesTotal : null;

  return {
    status,
    reasons,
    treatmentId,
    treatmentLabel: treatment.label,
    treatmentUnitPrice,
    priceSource: price.source,
    finishes,
    unitPrice,
    subtotal: unitPrice !== null ? Math.round(unitPrice * quantity) : null,
  };
};

export interface FinishCatalogEntry {
  legacyKey: string;
  name: string;
  unitPrice: number;
  unitLabel: string;
  pricingType: 'unit';
  serviceType: string;
  sortOrder: number;
}

/**
 * Lignes de catalogue des finitions tarifées, prêtes pour la synchronisation
 * serveur de la phase suivante. Clés sans collision avec les prestations :
 * `pressing-finish:<finitionId>:<vêtementId>` (une finition n'est tarifée
 * que si le propriétaire a configuré son prix pour ce vêtement).
 */
export const buildFinishCatalogEntries = (
  garments: readonly ClothingItem[],
  settings: PressingSettings,
): FinishCatalogEntry[] => {
  const entries: FinishCatalogEntry[] = [];
  let sortOrder = 10_000;
  const finishes = [...(settings.finishes ?? DEFAULT_FINISH_OPTIONS)]
    .filter((finish) => finish.isActive !== false)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  for (const finish of finishes) {
    for (const garment of garments) {
      if (garment.serviceCategory !== 'pressing' && garment.serviceCategory !== 'both') continue;
      const price = resolveFinishPrice(garment.id, settings, finish.id);
      if (price === null) continue;
      entries.push({
        legacyKey: `pressing-finish:${finish.id}:${garment.id}`,
        name: `${garment.name} — ${finish.label}`,
        unitPrice: price,
        unitLabel: garment.unitLabel || 'pièce',
        pricingType: 'unit',
        serviceType: finish.label,
        sortOrder,
      });
      sortOrder += 10;
    }
  }
  return entries;
};
