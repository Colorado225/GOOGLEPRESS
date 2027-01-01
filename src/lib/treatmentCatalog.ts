import type { FinishOptionDefinition, ProcessingServiceKind, TreatmentProcess } from '../types';

/**
 * Référentiel des traitements textiles (dimension B) et des finitions
 * (dimension C) de PressingPro CI.
 *
 * Les identifiants sont **stables** : un libellé peut changer dans les
 * Paramètres sans jamais casser les commandes historiques ni les clés de
 * catalogue (`pressing:<traitementId>:<vêtementId>`). Les quatre identifiants
 * historiques des prestations par défaut (`wash_iron`, `dry_clean`,
 * `iron_only`, `dye`) sont conservés tels quels.
 *
 * Ce référentiel décrit les traitements *possibles* ; seuls ceux présents
 * (et actifs) dans les réglages du pressing sont proposés à la vente. Aucun
 * tarif n'est défini ici : les prix restent ceux configurés par le
 * propriétaire (matrice par vêtement, `src/lib/pressing.ts`).
 *
 * « Express 24h » n'apparaît volontairement nulle part : c'est la dimension
 * délai (D), indépendante du traitement et des finitions.
 */

export interface ProcessingTreatmentDefinition {
  id: string;
  label: string;
  description?: string;
  serviceKind: ProcessingServiceKind;
  process: TreatmentProcess;
  compatibleFamilies?: string[];
  compatibleMaterials?: string[];
  excludedMaterials?: string[];
  compatibleGarmentIds?: string[];
  excludedGarmentIds?: string[];
  requiresInspection?: boolean;
  requiresApproval?: boolean;
  sortOrder: number;
}

const wash = (water: TreatmentProcess['water'], heat: TreatmentProcess['heat'], mechanical: TreatmentProcess['mechanical']): TreatmentProcess => ({
  water,
  heat,
  solvent: 'none',
  mechanical,
});

export const PROCESSING_TREATMENTS: readonly ProcessingTreatmentDefinition[] = [
  {
    id: 'wash_iron',
    label: 'Lavage + repassage',
    description: 'Lavage en machine et repassage de finition.',
    serviceKind: 'wash',
    process: wash('standard', 'standard', 'standard'),
    sortOrder: 10,
  },
  {
    id: 'wash_only',
    label: 'Lavage seul',
    description: 'Lavage sans repassage.',
    serviceKind: 'wash',
    process: wash('standard', 'none', 'standard'),
    sortOrder: 20,
  },
  {
    id: 'gentle_wash',
    label: 'Lavage délicat',
    description: 'Cycle délicat, action mécanique réduite.',
    serviceKind: 'wash',
    process: wash('gentle', 'none', 'delicate'),
    sortOrder: 30,
  },
  {
    id: 'hand_wash',
    label: 'Lavage à la main',
    description: 'Nettoyage manuel, adapté aux pièces fragiles.',
    serviceKind: 'wash',
    process: wash('hand', 'none', 'delicate'),
    sortOrder: 40,
  },
  {
    id: 'professional_wet_cleaning',
    label: "Nettoyage professionnel à l'eau",
    description: 'Nettoyage humide professionnel contrôlé (pas un lavage domestique).',
    serviceKind: 'wash',
    process: wash('professional', 'low', 'delicate'),
    sortOrder: 50,
  },
  {
    id: 'wash_delicate_iron',
    label: 'Lavage délicat + finition repassée',
    description: 'Lavage délicat suivi d’un repassage basse température.',
    serviceKind: 'wash',
    process: wash('gentle', 'low', 'delicate'),
    sortOrder: 60,
  },
  {
    id: 'dry_clean',
    label: 'Nettoyage à sec',
    description: 'Nettoyage au solvant, sans trempage aqueux.',
    serviceKind: 'dry_clean',
    process: { water: 'none', heat: 'none', solvent: 'standard', mechanical: 'delicate' },
    sortOrder: 70,
  },
  {
    id: 'dry_clean_delicate',
    label: 'Nettoyage à sec délicat',
    description: 'Nettoyage au solvant adapté aux textiles fragiles.',
    serviceKind: 'dry_clean',
    process: { water: 'none', heat: 'none', solvent: 'delicate', mechanical: 'delicate' },
    sortOrder: 80,
  },
  {
    id: 'dry_clean_special',
    label: 'Nettoyage à sec spécialisé',
    description: 'Traitement solvant spécialisé, diagnostic obligatoire.',
    serviceKind: 'dry_clean',
    process: { water: 'none', heat: 'none', solvent: 'standard', mechanical: 'delicate' },
    requiresInspection: true,
    sortOrder: 90,
  },
  {
    id: 'iron_only',
    label: 'Repassage seul',
    description: 'Repassage sans lavage.',
    serviceKind: 'iron',
    process: wash('none', 'standard', 'standard'),
    sortOrder: 100,
  },
  {
    id: 'delicate_iron',
    label: 'Repassage délicat',
    description: 'Repassage basse température.',
    serviceKind: 'iron',
    process: wash('none', 'low', 'delicate'),
    sortOrder: 110,
  },
  {
    id: 'steam_iron',
    label: 'Repassage vapeur',
    description: 'Défroissage et repassage à la vapeur.',
    serviceKind: 'iron',
    process: wash('none', 'standard', 'delicate'),
    sortOrder: 120,
  },
  {
    id: 'dye',
    label: 'Teinture',
    description: 'Coloration textile, diagnostic de tenue des couleurs requis.',
    serviceKind: 'specialty',
    process: wash('standard', 'none', 'delicate'),
    requiresInspection: true,
    sortOrder: 130,
  },
  {
    id: 'leather_cleaning',
    label: 'Nettoyage du cuir',
    description: 'Nettoyage spécialisé du cuir, diagnostic obligatoire.',
    serviceKind: 'shoe_leather',
    process: { water: 'none', heat: 'none', solvent: 'delicate', mechanical: 'delicate' },
    compatibleMaterials: ['leather'],
    requiresInspection: true,
    sortOrder: 140,
  },
  {
    id: 'suede_cleaning',
    label: 'Nettoyage du daim et nubuck',
    description: 'Nettoyage spécialisé du daim et du nubuck, diagnostic obligatoire.',
    serviceKind: 'shoe_leather',
    process: { water: 'none', heat: 'none', solvent: 'delicate', mechanical: 'delicate' },
    compatibleMaterials: ['suede', 'nubuck'],
    requiresInspection: true,
    sortOrder: 150,
  },
  {
    id: 'shoe_cleaning',
    label: 'Nettoyage de chaussures',
    description: 'Nettoyage des chaussures (hors cuir noble, voir nettoyage du cuir).',
    serviceKind: 'shoe_leather',
    process: { water: 'gentle', heat: 'none', solvent: 'delicate', mechanical: 'delicate' },
    compatibleFamilies: ['shoes'],
    sortOrder: 160,
  },
  {
    id: 'retouch',
    label: 'Retouche / couture',
    description: 'Ourlet, reprise et petite couture.',
    serviceKind: 'sewing',
    process: wash('none', 'none', 'none'),
    sortOrder: 170,
  },
] as const;

export const getProcessingTreatment = (id: string): ProcessingTreatmentDefinition | undefined =>
  PROCESSING_TREATMENTS.find((treatment) => treatment.id === id);

/**
 * Finitions proposées par défaut (dimension C). L'amidonnage est une
 * finition, jamais un lavage : trois niveaux, tarifés par vêtement dans les
 * Paramètres, jamais appliqués automatiquement. Une finition sans prix
 * configuré pour le vêtement n'est pas sélectionnable (décision produit).
 */
export const DEFAULT_FINISH_OPTIONS: readonly FinishOptionDefinition[] = [
  {
    id: 'starch_light',
    label: 'Amidonnage léger',
    description: 'Finition légèrement amidonnée.',
    category: 'starch',
    billingMode: 'per_garment',
    compatibleTreatmentIds: ['wash_iron', 'wash_only', 'gentle_wash', 'hand_wash', 'professional_wet_cleaning', 'wash_delicate_iron'],
    sortOrder: 10,
  },
  {
    id: 'starch_medium',
    label: 'Amidonnage moyen',
    description: 'Tenue plus marquée.',
    category: 'starch',
    billingMode: 'per_garment',
    compatibleTreatmentIds: ['wash_iron', 'wash_only', 'gentle_wash', 'hand_wash', 'professional_wet_cleaning', 'wash_delicate_iron'],
    sortOrder: 20,
  },
  {
    id: 'starch_heavy',
    label: 'Amidonnage fort',
    description: 'Finition fortement amidonnée.',
    category: 'starch',
    billingMode: 'per_garment',
    compatibleTreatmentIds: ['wash_iron', 'wash_only', 'gentle_wash', 'hand_wash', 'professional_wet_cleaning', 'wash_delicate_iron'],
    sortOrder: 30,
  },
  {
    id: 'softener',
    label: 'Assouplissant',
    description: 'Adoucissant ajouté au rinçage.',
    category: 'care',
    billingMode: 'per_garment',
    compatibleTreatmentIds: ['wash_iron', 'wash_only', 'gentle_wash', 'hand_wash', 'professional_wet_cleaning', 'wash_delicate_iron'],
    sortOrder: 40,
  },
  {
    id: 'scented_finish',
    label: 'Finition parfumée',
    description: 'Parfum de finition au pliage.',
    category: 'care',
    billingMode: 'per_garment',
    compatibleTreatmentIds: ['wash_iron', 'wash_only', 'gentle_wash', 'hand_wash', 'professional_wet_cleaning', 'wash_delicate_iron', 'dry_clean', 'dry_clean_delicate'],
    sortOrder: 50,
  },
  {
    id: 'stain_treatment',
    label: 'Détachage complémentaire',
    description: 'Prétraitement localisé des taches — sans garantie de disparition complète.',
    category: 'care',
    billingMode: 'per_garment',
    compatibleTreatmentIds: ['wash_iron', 'wash_only', 'gentle_wash', 'hand_wash', 'professional_wet_cleaning', 'wash_delicate_iron', 'dry_clean', 'dry_clean_delicate', 'dry_clean_special'],
    sortOrder: 60,
  },
  {
    id: 'anti_wrinkle',
    label: 'Traitement anti-froissage',
    description: 'Finition facilitant le repassage et le port.',
    category: 'care',
    billingMode: 'per_garment',
    compatibleTreatmentIds: ['wash_iron', 'wash_delicate_iron', 'iron_only', 'delicate_iron', 'steam_iron'],
    sortOrder: 70,
  },
  {
    id: 'waterproofing',
    label: 'Imperméabilisation',
    description: 'Traitement hydrofuge après nettoyage.',
    category: 'protection',
    billingMode: 'per_garment',
    compatibleTreatmentIds: ['wash_iron', 'wash_only', 'gentle_wash', 'dry_clean', 'dry_clean_delicate', 'shoe_cleaning'],
    sortOrder: 80,
  },
  {
    id: 'white_treatment',
    label: 'Traitement du linge blanc',
    description: 'Blanchiment adapté aux blancs.',
    category: 'care',
    billingMode: 'per_garment',
    compatibleTreatmentIds: ['wash_only', 'wash_iron', 'gentle_wash', 'professional_wet_cleaning'],
    sortOrder: 90,
  },
  {
    id: 'cover_presentation',
    label: 'Présentation sous housse',
    description: 'Mise sous housse de protection.',
    category: 'presentation',
    billingMode: 'per_garment',
    sortOrder: 100,
  },
] as const;

export const getDefaultFinishOption = (id: string): FinishOptionDefinition | undefined =>
  DEFAULT_FINISH_OPTIONS.find((finish) => finish.id === id);
