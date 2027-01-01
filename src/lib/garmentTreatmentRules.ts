import type {
  ClothingItem,
  FinishOptionDefinition,
  GarmentFamily,
  PressingServiceType,
} from '../types';
import { getProcessingTreatment, type ProcessingTreatmentDefinition } from './treatmentCatalog';

/**
 * Profils d'entretien des vêtements et moteur de compatibilité textile.
 *
 * Un traitement n'est jamais disponible parce qu'il figure dans la liste du
 * pressing : il doit être **compatible** avec le vêtement (matières,
 * sensibilité à l'eau/chaleur/solvant, caractère délicat). Le résultat est
 * explicite : `compatible`, `incompatible`, `inspection_required`
 * (diagnostic requis — blocage strict, aucune dérogation) ou
 * `service_inactive`. Les raisons sont des messages exploitables au comptoir.
 *
 * Les profils par défaut couvrent le catalogue fourni (`c1`…`c21`) ; un
 * vêtement inconnu (création du pressing) reste permissif comme aujourd'hui,
 * sauf métadonnées explicites (`family`, `materials`, `isDelicate`,
 * `requiresInspection` sur la fiche).
 */

export interface GarmentCareProfile {
  garmentId: string;
  family: GarmentFamily;
  materials: string[];
  delicate: boolean;
  waterSensitive: boolean;
  /** Aucun procédé aqueux toléré (cuir, daim, nubuck…). */
  waterForbidden: boolean;
  heatSensitive: boolean;
  solventSensitive: boolean;
  colorfastRisk: boolean;
  ornamentsPossible: boolean;
  requiresInspection: boolean;
}

const profile = (
  garmentId: string,
  family: GarmentFamily,
  materials: string[],
  flags: Partial<Omit<GarmentCareProfile, 'garmentId' | 'family' | 'materials'>> = {},
): GarmentCareProfile => ({
  garmentId,
  family,
  materials,
  delicate: flags.delicate ?? false,
  waterSensitive: flags.waterSensitive ?? false,
  waterForbidden: flags.waterForbidden ?? false,
  heatSensitive: flags.heatSensitive ?? false,
  solventSensitive: flags.solventSensitive ?? false,
  colorfastRisk: flags.colorfastRisk ?? false,
  ornamentsPossible: flags.ornamentsPossible ?? false,
  requiresInspection: flags.requiresInspection ?? false,
});

/** Profils du catalogue fourni (identifiants historiques inchangés). */
export const GARMENT_PROFILES: Record<string, GarmentCareProfile> = {
  c1: profile('c1', 'shirting', ['cotton', 'linen']),
  c2: profile('c2', 'trousers', ['cotton', 'wool', 'polyester']),
  c3: profile('c3', 'dresses', ['silk', 'chiffon', 'polyester'], {
    delicate: true, waterSensitive: true, colorfastRisk: true, ornamentsPossible: true, requiresInspection: true,
  }),
  c4: profile('c4', 'suits', ['wool', 'polyester']),
  c5: profile('c5', 'traditional', ['bazin', 'cotton'], { colorfastRisk: true, ornamentsPossible: true }),
  c6: profile('c6', 'suits', ['wool', 'polyester', 'velvet']),
  c7: profile('c7', 'accessories', ['silk'], { delicate: true, waterSensitive: true }),
  c8: profile('c8', 'skirts', ['polyester', 'wool']),
  c9: profile('c9', 'tops', ['wool', 'cashmere'], { delicate: true, waterSensitive: true }),
  c10: profile('c10', 'other', []),
  c11: profile('c11', 'suits', ['wool', 'polyester']),
  c12: profile('c12', 'tops', ['cotton']),
  c13: profile('c13', 'trousers', ['denim', 'cotton'], { colorfastRisk: true }),
  c14: profile('c14', 'tops', ['cotton', 'polyester']),
  c15: profile('c15', 'trousers', ['cotton']),
  c16: profile('c16', 'suits', ['wool', 'polyester']),
  c17: profile('c17', 'other', ['cotton', 'denim']),
  c18: profile('c18', 'tops', ['cotton']),
  c19: profile('c19', 'delicate', ['leather'], {
    delicate: true, waterForbidden: true, heatSensitive: true, requiresInspection: true,
  }),
  c20: profile('c20', 'suits', ['nylon', 'down']),
  c21: profile('c21', 'shoes', ['leather', 'textile'], { delicate: true, heatSensitive: true }),
};

/**
 * Catalogue élargi préparé (classification complète §5 du cahier des charges).
 * Ces références ne sont **pas** encore vendables : elles n'entreront au
 * catalogue actif qu'avec un tarif configuré par le propriétaire (aucun prix
 * n'est inventé ici). Leurs profils alimentent dès maintenant le moteur de
 * compatibilité.
 */
export interface GarmentCatalogBlueprintEntry {
  id: string;
  name: string;
  category: ClothingItem['category'];
  family: GarmentFamily;
  emoji: string;
  materials: string[];
  delicate?: boolean;
  requiresInspection?: boolean;
  waterForbidden?: boolean;
  heatSensitive?: boolean;
  solventSensitive?: boolean;
  colorfastRisk?: boolean;
  ornamentsPossible?: boolean;
}

export const GARMENT_CATALOG_BLUEPRINT: readonly GarmentCatalogBlueprintEntry[] = [
  { id: 'chemise-femme', name: 'Chemise femme', category: 'women', family: 'shirting', emoji: '👚', materials: ['cotton', 'silk'] },
  { id: 'chemise-manches-courtes', name: 'Chemise manches courtes', category: 'men', family: 'shirting', emoji: '👔', materials: ['cotton', 'linen'] },
  { id: 'chemise-manches-longues', name: 'Chemise manches longues', category: 'men', family: 'shirting', emoji: '👔', materials: ['cotton'] },
  { id: 'blouse', name: 'Blouse', category: 'women', family: 'tops', emoji: '👚', materials: ['silk', 'polyester'], delicate: true },
  { id: 'tunique', name: 'Tunique', category: 'all', family: 'tops', emoji: '👕', materials: ['cotton'] },
  { id: 'haut-soie', name: 'Haut en soie', category: 'women', family: 'delicate', emoji: '👚', materials: ['silk'], delicate: true, requiresInspection: true },
  { id: 'top-delicat', name: 'Top délicat', category: 'women', family: 'delicate', emoji: '👚', materials: ['silk', 'chiffon'], delicate: true, requiresInspection: true },
  { id: 'pantalon-costume', name: 'Pantalon de costume', category: 'men', family: 'trousers', emoji: '👖', materials: ['wool'] },
  { id: 'pantalon-lin', name: 'Pantalon en lin', category: 'men', family: 'trousers', emoji: '👖', materials: ['linen'] },
  { id: 'pantalon-delicat', name: 'Pantalon délicat', category: 'all', family: 'trousers', emoji: '👖', materials: ['silk'], delicate: true, requiresInspection: true },
  { id: 'jupe-droite', name: 'Jupe droite', category: 'women', family: 'skirts', emoji: '🩳', materials: ['polyester', 'wool'] },
  { id: 'jupe-plissee', name: 'Jupe plissée', category: 'women', family: 'skirts', emoji: '🩳', materials: ['chiffon'], delicate: true },
  { id: 'jupe-longue', name: 'Jupe longue', category: 'women', family: 'skirts', emoji: '👗', materials: ['cotton', 'polyester'] },
  { id: 'legging', name: 'Legging', category: 'women', family: 'trousers', emoji: '👖', materials: ['polyester', 'elastane'] },
  { id: 'robe-longue', name: 'Robe longue', category: 'women', family: 'dresses', emoji: '👗', materials: ['polyester'], delicate: true },
  { id: 'robe-soiree', name: 'Robe de soirée', category: 'women', family: 'dresses', emoji: '👗', materials: ['satin', 'sequins'], delicate: true, requiresInspection: true, heatSensitive: true, ornamentsPossible: true },
  { id: 'robe-ceremonie', name: 'Robe de cérémonie', category: 'women', family: 'dresses', emoji: '👗', materials: ['silk', 'chiffon'], delicate: true, requiresInspection: true, ornamentsPossible: true },
  { id: 'robe-mariee', name: 'Robe de mariée', category: 'women', family: 'dresses', emoji: '👰', materials: ['lace', 'silk'], delicate: true, requiresInspection: true, ornamentsPossible: true },
  { id: 'robe-soie', name: 'Robe en soie', category: 'women', family: 'dresses', emoji: '👗', materials: ['silk'], delicate: true, requiresInspection: true },
  { id: 'robe-delicate', name: 'Robe délicate', category: 'women', family: 'dresses', emoji: '👗', materials: ['chiffon'], delicate: true, requiresInspection: true },
  { id: 'veste-costume', name: 'Veste de costume', category: 'men', family: 'suits', emoji: '🤵', materials: ['wool', 'polyester'] },
  { id: 'costume-deux-pieces', name: 'Costume deux pièces', category: 'men', family: 'suits', emoji: '🤵', materials: ['wool'] },
  { id: 'costume-trois-pieces', name: 'Costume trois pièces', category: 'men', family: 'suits', emoji: '🤵', materials: ['wool'] },
  { id: 'blazer', name: 'Blazer', category: 'men', family: 'suits', emoji: '🧥', materials: ['wool', 'polyester'] },
  { id: 'veste-classique', name: 'Veste classique', category: 'all', family: 'suits', emoji: '🧥', materials: ['cotton', 'polyester'] },
  { id: 'pardessus', name: 'Pardessus', category: 'men', family: 'suits', emoji: '🧥', materials: ['wool'], delicate: true },
  { id: 'blouson', name: 'Blouson', category: 'all', family: 'suits', emoji: '🧥', materials: ['nylon', 'polyester'] },
  { id: 'boubou-simple', name: 'Boubou simple', category: 'men', family: 'traditional', emoji: '🥻', materials: ['cotton'] },
  { id: 'boubou-bazin-riche', name: 'Boubou bazin riche', category: 'men', family: 'traditional', emoji: '🥻', materials: ['bazin'], delicate: true, requiresInspection: true, colorfastRisk: true, ornamentsPossible: true },
  { id: 'grand-boubou', name: 'Grand boubou brodé', category: 'men', family: 'traditional', emoji: '🥻', materials: ['bazin', 'lace'], delicate: true, requiresInspection: true, ornamentsPossible: true },
  { id: 'ensemble-bazin', name: 'Ensemble bazin', category: 'men', family: 'traditional', emoji: '🥻', materials: ['bazin'], colorfastRisk: true },
  { id: 'pagne', name: 'Pagne', category: 'all', family: 'traditional', emoji: '🧣', materials: ['wax', 'cotton'], colorfastRisk: true },
  { id: 'tunique-traditionnelle', name: 'Tunique traditionnelle', category: 'all', family: 'traditional', emoji: '🥻', materials: ['cotton', 'bazin'] },
  { id: 'tenue-traditionnelle', name: 'Tenue traditionnelle complète', category: 'all', family: 'traditional', emoji: '🥻', materials: ['bazin', 'cotton'], ornamentsPossible: true },
  { id: 'vetement-brode', name: 'Vêtement avec broderies', category: 'all', family: 'traditional', emoji: '🧵', materials: ['cotton', 'silk'], delicate: true, requiresInspection: true, ornamentsPossible: true },
  { id: 'tenue-ceremonie-traditionnelle', name: 'Tenue de cérémonie traditionnelle', category: 'all', family: 'traditional', emoji: '🥻', materials: ['bazin', 'lace'], delicate: true, requiresInspection: true, ornamentsPossible: true },
  { id: 'pull-cachemire', name: 'Pull en cachemire', category: 'all', family: 'delicate', emoji: '🧶', materials: ['cashmere'], delicate: true, requiresInspection: true },
  { id: 'vetement-satin', name: 'Vêtement en satin', category: 'all', family: 'delicate', emoji: '👗', materials: ['satin'], delicate: true, requiresInspection: true },
  { id: 'dentelle', name: 'Dentelle', category: 'all', family: 'delicate', emoji: '🧵', materials: ['lace'], delicate: true, requiresInspection: true },
  { id: 'velours', name: 'Velours', category: 'all', family: 'delicate', emoji: '🧥', materials: ['velvet'], delicate: true, requiresInspection: true },
  { id: 'vetement-paillettes', name: 'Vêtement avec paillettes', category: 'all', family: 'delicate', emoji: '✨', materials: ['sequins'], delicate: true, requiresInspection: true, heatSensitive: true, ornamentsPossible: true },
  { id: 'vetement-perles', name: 'Vêtement avec perles', category: 'all', family: 'delicate', emoji: '✨', materials: ['beads'], delicate: true, requiresInspection: true, heatSensitive: true, ornamentsPossible: true },
  { id: 'similicuir', name: 'Similicuir', category: 'all', family: 'delicate', emoji: '🧥', materials: ['synthetic'], delicate: true, solventSensitive: true, requiresInspection: true },
  { id: 'daim-nubuck', name: 'Daim et nubuck', category: 'all', family: 'delicate', emoji: '🧥', materials: ['suede', 'nubuck'], waterForbidden: true, heatSensitive: true, requiresInspection: true },
  { id: 'drap-simple', name: 'Drap simple', category: 'home', family: 'home', emoji: '🛏️', materials: ['cotton'] },
  { id: 'drap-double', name: 'Drap double', category: 'home', family: 'home', emoji: '🛏️', materials: ['cotton'] },
  { id: 'housse-couette', name: 'Housse de couette', category: 'home', family: 'home', emoji: '🛏️', materials: ['cotton'] },
  { id: 'taie-oreiller', name: 'Taie d’oreiller', category: 'home', family: 'home', emoji: '🛏️', materials: ['cotton'] },
  { id: 'couette', name: 'Couette', category: 'home', family: 'home', emoji: '🛏️', materials: ['cotton', 'down'] },
  { id: 'couverture', name: 'Couverture', category: 'home', family: 'home', emoji: '🧣', materials: ['wool', 'polyester'] },
  { id: 'plaid', name: 'Plaid', category: 'home', family: 'home', emoji: '🧣', materials: ['cotton', 'wool'] },
  { id: 'serviette', name: 'Serviette', category: 'home', family: 'home', emoji: '🏖️', materials: ['cotton'] },
  { id: 'nappe', name: 'Nappe', category: 'home', family: 'home', emoji: '🍽️', materials: ['cotton', 'linen'] },
  { id: 'rideau', name: 'Rideau', category: 'home', family: 'home', emoji: '🪟', materials: ['polyester'] },
  { id: 'voilage', name: 'Voilage', category: 'home', family: 'delicate', emoji: '🪟', materials: ['chiffon'], delicate: true },
  { id: 'housse-canape', name: 'Housse de canapé', category: 'home', family: 'home', emoji: '🛋️', materials: ['cotton'] },
  { id: 'chaussure-ville', name: 'Chaussure de ville', category: 'all', family: 'shoes', emoji: '👞', materials: ['leather', 'synthetic'] },
  { id: 'chaussure-cuir', name: 'Chaussure en cuir', category: 'all', family: 'shoes', emoji: '👞', materials: ['leather'], requiresInspection: true },
  { id: 'mocassin', name: 'Mocassin', category: 'all', family: 'shoes', emoji: '👞', materials: ['leather', 'suede'], waterForbidden: true, requiresInspection: true },
  { id: 'sac-tissu', name: 'Sac en tissu', category: 'all', family: 'accessories', emoji: '👜', materials: ['cotton'] },
  { id: 'sac-cuir', name: 'Sac en cuir', category: 'all', family: 'accessories', emoji: '👜', materials: ['leather'], requiresInspection: true },
  { id: 'echarpe', name: 'Écharpe', category: 'all', family: 'accessories', emoji: '🧣', materials: ['wool', 'cashmere'], delicate: true },
  { id: 'cravate', name: 'Cravate', category: 'all', family: 'accessories', emoji: '👔', materials: ['silk'], delicate: true },
  { id: 'casquette', name: 'Casquette', category: 'all', family: 'accessories', emoji: '🧢', materials: ['cotton'] },
  { id: 'chapeau', name: 'Chapeau', category: 'all', family: 'accessories', emoji: '👒', materials: ['straw', 'wool'], delicate: true },
  { id: 'blouse-medicale', name: 'Blouse médicale', category: 'pro', family: 'workwear', emoji: '🥼', materials: ['cotton', 'polyester'] },
  { id: 'uniforme-professionnel', name: 'Uniforme professionnel', category: 'pro', family: 'workwear', emoji: '🦺', materials: ['polyester'] },
  { id: 'tenue-travail', name: 'Tenue de travail', category: 'pro', family: 'workwear', emoji: '🦺', materials: ['cotton'] },
  { id: 'tablier', name: 'Tablier', category: 'pro', family: 'workwear', emoji: '🧑‍🍳', materials: ['cotton', 'linen'] },
  { id: 'uniforme-hotelier', name: 'Uniforme hôtelier', category: 'pro', family: 'workwear', emoji: '🛎️', materials: ['polyester'] },
  { id: 'tenue-restauration', name: 'Tenue de restauration', category: 'pro', family: 'workwear', emoji: '🧑‍🍳', materials: ['cotton'] },
  { id: 'draps-hoteliers', name: 'Draps hôteliers', category: 'pro', family: 'home', emoji: '🛏️', materials: ['cotton'] },
  { id: 'serviettes-hoteleres', name: 'Serviettes hôtelières', category: 'pro', family: 'home', emoji: '🏖️', materials: ['cotton'] },
] as const;

const blueprintProfile = (entry: GarmentCatalogBlueprintEntry): GarmentCareProfile =>
  profile(entry.id, entry.family, [...entry.materials], {
    delicate: entry.delicate ?? false,
    requiresInspection: entry.requiresInspection ?? false,
    waterForbidden: entry.waterForbidden ?? false,
    heatSensitive: entry.heatSensitive ?? false,
    solventSensitive: entry.solventSensitive ?? false,
    colorfastRisk: entry.colorfastRisk ?? false,
    ornamentsPossible: entry.ornamentsPossible ?? false,
    waterSensitive: (entry.materials.includes('silk') || entry.materials.includes('cashmere')),
  });

const BLUEPRINT_PROFILES: Record<string, GarmentCareProfile> = Object.fromEntries(
  GARMENT_CATALOG_BLUEPRINT.map((entry) => [entry.id, blueprintProfile(entry)]),
);

export const getGarmentBlueprint = (id: string): GarmentCatalogBlueprintEntry | undefined =>
  GARMENT_CATALOG_BLUEPRINT.find((entry) => entry.id === id);

/** Profil d'entretien effectif d'un vêtement du catalogue (ou créé). */
export const getGarmentProfile = (item: ClothingItem): GarmentCareProfile => {
  const known = GARMENT_PROFILES[item.id] ?? BLUEPRINT_PROFILES[item.id];
  if (known) {
    // Des matières/famille affinées sur la fiche (réception, retouche
    // catalogue) priment sur le profil par défaut de l'identifiant.
    return {
      ...known,
      family: item.family ?? known.family,
      materials: item.materials && item.materials.length > 0 ? [...item.materials] : known.materials,
      delicate: item.isDelicate ?? known.delicate,
      requiresInspection: item.requiresInspection ?? known.requiresInspection,
    };
  }
  return profile(item.id, item.family ?? 'other', [...(item.materials ?? [])], {
    delicate: item.isDelicate ?? false,
    requiresInspection: item.requiresInspection ?? false,
  });
};

/**
 * Définition de traitement résolue pour une prestation des réglages du
 * pressing : le référentiel donne le procédé et les contraintes par défaut,
 * les réglages du propriétaire (libellé, activation, listes explicites)
 * priment. Une prestation entièrement créée par le pressing reste permissive,
 * comme aujourd'hui.
 */
export const resolveProcessingTreatment = (
  service: PressingServiceType,
): ProcessingTreatmentDefinition => {
  const base = getProcessingTreatment(service.id);
  const fallback: ProcessingTreatmentDefinition = {
    id: service.id,
    label: service.label,
    serviceKind: service.serviceKind ?? 'specialty',
    process: { water: 'none', heat: 'none', solvent: 'none', mechanical: 'standard' },
    sortOrder: 0,
  };
  const reference = base ?? fallback;
  return {
    ...reference,
    label: service.label.trim() || reference.label,
    description: service.description ?? reference.description,
    serviceKind: service.serviceKind ?? reference.serviceKind,
    compatibleGarmentIds: service.compatibleGarmentIds ?? reference.compatibleGarmentIds,
    excludedGarmentIds: service.excludedGarmentIds ?? reference.excludedGarmentIds,
    compatibleFamilies: service.compatibleFamilies ?? reference.compatibleFamilies,
    compatibleMaterials: service.compatibleMaterials ?? reference.compatibleMaterials,
    excludedMaterials: service.excludedMaterials ?? reference.excludedMaterials,
    requiresInspection: service.requiresInspection ?? reference.requiresInspection,
    requiresApproval: service.requiresApproval ?? reference.requiresApproval,
  };
};

export type TreatmentCompatibilityStatus =
  | 'compatible'
  | 'incompatible'
  | 'inspection_required'
  | 'service_inactive';

export interface TreatmentCompatibility {
  status: TreatmentCompatibilityStatus;
  reasons: string[];
  treatment: ProcessingTreatmentDefinition;
  profile: GarmentCareProfile;
}

/** Traitements doux que les profils « diagnostic requis » tolèrent sans blocage. */
const INSPECTION_EXEMPT_TREATMENTS = new Set([
  'gentle_wash',
  'hand_wash',
  'professional_wet_cleaning',
  'dry_clean_delicate',
]);

/**
 * Compatibilité d'un traitement avec un vêtement. Ordre de décision :
 * prestation désactivée → incompatibilités dures → diagnostic requis →
 * compatible. Le diagnostic est un blocage strict (décision produit) : le
 * traitement n'est pas sélectionnable tant qu'il n'est pas débloqué.
 */
export const evaluateTreatmentCompatibility = (
  garment: ClothingItem,
  service: PressingServiceType,
): TreatmentCompatibility => {
  const treatment = resolveProcessingTreatment(service);
  const profile = getGarmentProfile(garment);

  if (service.isActive === false) {
    return {
      status: 'service_inactive',
      reasons: [`« ${treatment.label} » est désactivée dans les Paramètres.`],
      treatment,
      profile,
    };
  }

  const hardReasons: string[] = [];
  const inspectionReasons: string[] = [];

  if (garment.serviceCategory === 'blanchisserie') {
    hardReasons.push('Ce traitement pressing ne s’applique pas à cet article de blanchisserie.');
  }
  if (treatment.excludedGarmentIds?.includes(garment.id)) {
    hardReasons.push(`« ${treatment.label} » ne peut pas être appliqué à « ${garment.name} ».`);
  }
  if (
    treatment.compatibleGarmentIds &&
    treatment.compatibleGarmentIds.length > 0 &&
    !treatment.compatibleGarmentIds.includes(garment.id)
  ) {
    hardReasons.push(`« ${treatment.label} » n’est pas prévu pour « ${garment.name} ».`);
  }
  if (
    treatment.compatibleFamilies &&
    treatment.compatibleFamilies.length > 0 &&
    !treatment.compatibleFamilies.includes(profile.family)
  ) {
    hardReasons.push(`« ${treatment.label} » ne concerne pas cette famille d’articles.`);
  }
  if (
    treatment.compatibleMaterials &&
    treatment.compatibleMaterials.length > 0 &&
    !treatment.compatibleMaterials.some((material) => profile.materials.includes(material))
  ) {
    hardReasons.push(`« ${treatment.label} » ne convient pas aux matières de « ${garment.name} ».`);
  }
  if (
    treatment.excludedMaterials &&
    treatment.excludedMaterials.some((material) => profile.materials.includes(material))
  ) {
    hardReasons.push(`« ${treatment.label} » est incompatible avec les matières de « ${garment.name} ».`);
  }
  if (profile.waterForbidden && treatment.process.water !== 'none') {
    hardReasons.push(`« ${garment.name} » ne supporte aucun traitement à l’eau.`);
  }
  if (profile.heatSensitive && treatment.process.heat === 'standard') {
    hardReasons.push(`« ${garment.name} » ne supporte pas la chaleur de ce traitement.`);
  }
  if (profile.solventSensitive && treatment.process.solvent !== 'none') {
    hardReasons.push(`« ${garment.name} » ne supporte pas le nettoyage au solvant.`);
  }

  if (treatment.requiresInspection) {
    inspectionReasons.push(`« ${treatment.label} » exige un diagnostic préalable.`);
  }
  if (profile.requiresInspection && !INSPECTION_EXEMPT_TREATMENTS.has(treatment.id)) {
    inspectionReasons.push(`« ${garment.name} » exige un diagnostic avant ce traitement.`);
  }
  if (
    profile.delicate &&
    treatment.process.water === 'standard' &&
    treatment.process.mechanical === 'standard'
  ) {
    inspectionReasons.push(`« ${garment.name} » est délicat : vérifiez le traitement avant validation.`);
  }
  if (profile.waterSensitive && treatment.process.water === 'standard') {
    inspectionReasons.push(`« ${garment.name} » est sensible à l’eau : un lavage standard doit être vérifié.`);
  }
  if (profile.heatSensitive && treatment.process.heat === 'low') {
    inspectionReasons.push(`« ${garment.name} » est sensible à la chaleur : vérifiez ce repassage.`);
  }

  if (hardReasons.length > 0) {
    return { status: 'incompatible', reasons: hardReasons, treatment, profile };
  }
  if (inspectionReasons.length > 0) {
    return { status: 'inspection_required', reasons: inspectionReasons, treatment, profile };
  }
  return { status: 'compatible', reasons: [], treatment, profile };
};

export type FinishEvaluationStatus = 'available' | 'incompatible' | 'inactive' | 'price_missing';

export interface FinishEvaluation {
  status: FinishEvaluationStatus;
  reasons: string[];
}

/**
 * Disponibilité d'une finition pour un vêtement + traitement donnés.
 * Une finition sans prix configuré pour ce vêtement est `price_missing` :
 * elle n'est pas sélectionnable (décision produit — aucun tarif supposé).
 */
export const evaluateFinishOption = (input: {
  garment: ClothingItem;
  finish: FinishOptionDefinition;
  treatmentId: string;
  hasConfiguredPrice: boolean;
}): FinishEvaluation => {
  const { garment, finish, treatmentId, hasConfiguredPrice } = input;
  const profile = getGarmentProfile(garment);

  if (finish.isActive === false) {
    return { status: 'inactive', reasons: [`« ${finish.label} » est désactivée dans les Paramètres.`] };
  }
  if (
    finish.compatibleTreatmentIds &&
    finish.compatibleTreatmentIds.length > 0 &&
    !finish.compatibleTreatmentIds.includes(treatmentId)
  ) {
    return {
      status: 'incompatible',
      reasons: [`« ${finish.label} » n’est pas applicable avec ce traitement.`],
    };
  }
  if (finish.excludedGarmentIds?.includes(garment.id)) {
    return { status: 'incompatible', reasons: [`« ${finish.label} » ne s’applique pas à « ${garment.name} ».`] };
  }
  if (
    finish.compatibleGarmentIds &&
    finish.compatibleGarmentIds.length > 0 &&
    !finish.compatibleGarmentIds.includes(garment.id)
  ) {
    return { status: 'incompatible', reasons: [`« ${finish.label} » n’est pas prévu pour « ${garment.name} ».`] };
  }
  if (
    finish.compatibleFamilies &&
    finish.compatibleFamilies.length > 0 &&
    !finish.compatibleFamilies.includes(profile.family)
  ) {
    return { status: 'incompatible', reasons: [`« ${finish.label} » ne concerne pas cette famille d’articles.`] };
  }
  if (!hasConfiguredPrice) {
    return {
      status: 'price_missing',
      reasons: [`Tarif de « ${finish.label} » non configuré pour « ${garment.name} ».`],
    };
  }
  return { status: 'available', reasons: [] };
};
