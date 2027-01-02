export type OrderStatus = 'received' | 'washing' | 'ironing' | 'ready' | 'delivered';

export type ServiceCategory = 'pressing' | 'blanchisserie';

export type ServiceType = 'wash_iron' | 'dry_clean' | 'iron_only' | 'dye' | 'express_24h' | 'kilo_wash' | 'retouch';

export type PricingType = 'unit' | 'kilo';

/** Délai de retrait choisi au comptoir (règles dans src/lib/dates.ts). */
export type PickupOption = 'standard' | 'express' | 'delayed';

/** Moyens d'encaissement acceptés au comptoir et lors d'une livraison. */
export type PaymentMethod = 'especes' | 'wave' | 'momo' | 'om';

/** Nature d'un encaissement enregistré dans le journal d'une commande. */
export type OrderPaymentKind = 'deposit' | 'balance' | 'settlement';

/** Entrée immuable du journal de paiements d'une commande. */
export interface OrderPayment {
  id: string;
  /** Montant encaissé en FCFA entiers (> 0). */
  amount: number;
  method: PaymentMethod;
  kind: OrderPaymentKind;
  /** Horodatage ISO de l'encaissement. */
  recordedAt: string;
  recordedBy?: string;
  note?: string;
  /**
   * Référence fournisseur vérifiée au comptoir (Wave, Orange Money, MTN
   * MoMo…) pour un encaissement non-espèces. Jamais inventée : absente =
   * acompte non-espèces non enregistré côté serveur.
   */
  externalReference?: string;
  /** Identifiant de l'écriture du journal `payments` distant, si créée. */
  remotePaymentId?: string;
}

/* -------------------------------------------------------------------------- */
/* Ramassage & livraison à domicile                                           */
/* -------------------------------------------------------------------------- */

/** Provenance physique du linge : déposé au comptoir ou collecté chez le client. */
export type OrderOrigin = 'counter' | 'home_pickup';

/** Mode de restitution choisi pour la commande. */
export type FulfillmentMethod = 'counter_pickup' | 'home_delivery';

export type LogisticsTaskKind = 'pickup' | 'delivery';

export type LogisticsTaskStatus = 'scheduled' | 'en_route' | 'completed' | 'failed' | 'cancelled';

/** Créneaux de tournée de deux heures (libellés dans src/lib/logistics.ts). */
export type LogisticsTimeSlot =
  | '08:00-10:00'
  | '10:00-12:00'
  | '14:00-16:00'
  | '16:00-18:00'
  | '18:00-20:00';

export type LogisticsIssueReason =
  | 'customer_absent'
  | 'customer_unreachable'
  | 'address_issue'
  | 'payment_unavailable'
  | 'customer_request'
  | 'other';

/**
 * Une course de ramassage ou de livraison. Les coordonnées client, l'adresse
 * et le frais sont des instantanés pris à la réservation : modifier ensuite
 * la fiche client ou les paramètres tarifaires ne réécrit pas une tournée
 * déjà promise. Une livraison est toujours rattachée à une commande ; un
 * ramassage ne l'est qu'après comptage et conversion au POS.
 */
/** Coordonnées géographiques d'un point de tournée. */
export interface GeoPoint {
  lat: number;
  lng: number;
  /** Précision annoncée par l'appareil, en mètres (absente si saisie manuelle). */
  accuracyM?: number;
  /** `device` = GPS du téléphone, `manual` = point placé sur la carte. */
  source: 'device' | 'manual';
  /** Horodatage de la mesure (ISO). */
  recordedAt: string;
}

/**
 * Position GPS ponctuelle du client pour une demande de ramassage,
 * stockée dans des champs dédiés (jamais fondue dans l'adresse texte).
 * `device` = GPS du téléphone du client (action explicite), `manual` =
 * point placé à la main. Toujours optionnelle : une demande sans GPS
 * reste valide avec la seule adresse textuelle.
 */
export interface PickupLocation {
  latitude: number;
  longitude: number;
  /** Précision annoncée par le capteur en mètres, ou null si inconnue. */
  accuracyM: number | null;
  source: 'device' | 'manual';
  /** Horodatage du relevé (ISO), jamais une position mise en cache ancienne. */
  capturedAt: string;
}

/** Réglages du suivi GPS des tournées (phase 1). */
export interface DeliveryGpsSettings {
  /** Affiche la carte et les positions. */
  enabled: boolean;
  /** Autorise l'envoi de la position du téléphone pendant une tournée. */
  trackPositions: boolean;
  avgSpeedKmh: number;
  detourFactor: number;
  /** Au-delà, la position est dite « non actualisée » et aucune heure n'est annoncée. */
  maxAgeSeconds: number;
}

/**
 * Preuve de remise enregistrée à la confirmation d'une livraison.
 *
 * Elle est volontairement **immuable** : une fois attachée à une tournée
 * terminée, elle n'est plus modifiée. En cas de litige, la fiche de remise
 * affiche exactement ce qui a été capturé, ou dit clairement qu'aucune preuve
 * n'a été enregistrée.
 */
export interface DeliveryProof {
  /** Photo du linge remis (data URL image, ≤ 350 000 caractères). */
  photoDataUrl?: string;
  /** Signature du réceptionnaire (data URL image, ≤ 40 000 caractères). */
  signatureDataUrl?: string;
  /** Code à 4 chiffres effectivement saisi par le coursier. */
  codeEntered?: string;
  /** Nom de la personne qui a réceptionné le linge. */
  receiverName?: string;
  /** Précision libre du coursier (absence de code, remise à un voisin…). */
  note?: string;
  /** Horodatage de la capture (ISO). */
  capturedAt: string;
  capturedByEmployeeId?: string;
  capturedByEmployeeName?: string;
}

/** Exigences du propriétaire avant de valider une livraison. */
export interface DeliveryProofSettings {
  requirePhoto: boolean;
  requireSignature: boolean;
  requireCode: boolean;
}

export interface LogisticsTask {
  id: string;
  kind: LogisticsTaskKind;
  status: LogisticsTaskStatus;
  customerId: string;
  customerName: string;
  customerPhone: string;
  address: string;
  addressDetails?: string;
  scheduledDate: string; // ISO YYYY-MM-DD
  timeSlot: LogisticsTimeSlot;
  assignedEmployeeId?: string;
  assignedEmployeeName?: string;
  orderId?: string;
  orderTicketNumber?: string;
  /** Frais de ramassage ou de livraison annoncé au client (FCFA). */
  fee: number;
  estimatedBags?: number;
  collectedBags?: number;
  instructions?: string;
  issueReason?: LogisticsIssueReason;
  issueNotes?: string;
  startedAt?: string; // ISO datetime
  completedAt?: string; // ISO datetime
  /**
   * Code de remise à 4 chiffres communiqué au client, contrôlé par le coursier.
   * Généré pour les livraisons créées après l'ajout de la preuve de remise.
   */
  deliveryCode?: string;
  /** Jalon « arrivé sur place », horodaté (ISO datetime). */
  arrivedAt?: string;
  /** Preuve de remise, enregistrée à la confirmation de la livraison. */
  proof?: DeliveryProof;
  /** Point géographique de la livraison, choisi sur la carte. */
  destination?: GeoPoint;
  /** Solde réellement encaissé par le coursier lors d'une livraison. */
  collectedAmount?: number;
  collectedPaymentMethod?: PaymentMethod;
  createdAt: string; // ISO datetime
  updatedAt: string; // ISO datetime
}

/** Saisie du formulaire de réservation d'un ramassage (client existant ou nouveau). */
export interface PickupTaskFormData {
  /** Identifiant imposé (mission créée côté serveur) ; sinon généré localement. */
  id?: string;
  customerMode: 'existing' | 'new';
  customerId?: string;
  newCustomerName?: string;
  newCustomerPhone?: string;
  address: string;
  addressDetails?: string;
  scheduledDate: string; // ISO YYYY-MM-DD
  timeSlot: LogisticsTimeSlot;
  assignedEmployeeId?: string;
  estimatedBags?: number;
  instructions?: string;
  /**
   * Point GPS de destination éventuel (position du client transmise avec
   * sa demande en ligne, ou point placé par l'équipe). Prioritaire sur
   * l'adresse texte pour l'itinéraire Google Maps.
   */
  destination?: GeoPoint;
}

/** Champs modifiables d'une tournée non terminée (édition / reprogrammation). */
export interface LogisticsTaskScheduleFormData {
  address: string;
  addressDetails?: string;
  scheduledDate: string; // ISO YYYY-MM-DD
  timeSlot: LogisticsTimeSlot;
  assignedEmployeeId?: string;
  estimatedBags?: number;
  instructions?: string;
}

/* -------------------------------------------------------------------------- */
/* Rangement atelier des commandes terminées                                   */
/* -------------------------------------------------------------------------- */

/**
 * Familles d'emplacements proposées pour organiser physiquement les articles
 * terminés avant leur remise. Elles décrivent le mode de rangement, sans
 * empêcher le personnel de placer exceptionnellement une commande ailleurs.
 */
export type StorageZone = 'hanging' | 'folded' | 'delivery' | 'bulky' | 'hold' | 'other';

/**
 * Un emplacement physique de l'atelier (portant, étagère, bac…). La capacité
 * est indicative et exprimée en paquets/sacs afin de signaler la saturation.
 */
export interface StorageLocation {
  id: string;
  /** Code court à reporter sur l'étiquette physique, ex. « A-01 ». */
  code: string;
  label: string;
  zone: StorageZone;
  capacityPackages: number;
  description?: string;
  isActive: boolean;
  createdAt?: string; // ISO datetime
  updatedAt?: string; // ISO datetime
}

export interface StorageLocationFormData {
  code: string;
  label: string;
  zone: StorageZone;
  capacityPackages: number;
  description?: string;
  isActive: boolean;
}

/**
 * Création en série d'emplacements numérotés (ex. B-01 → B-12). Le modèle
 * de libellé accepte {code}, {nn} (01, 02…) et {n} (1, 2…).
 */
export interface StorageLocationSeriesInput {
  codePrefix: string;
  startNumber: number;
  count: number;
  labelTemplate: string;
  zone: StorageZone;
  capacityPackages: number;
  description?: string;
  isActive: boolean;
}

/** Affectation physique d'une commande prête à un emplacement. */
export interface StorageAssignmentInput {
  locationId?: string;
  packageCount: number;
  notes?: string;
}

export type GarmentFamily =
  | 'shirting'
  | 'tops'
  | 'trousers'
  | 'skirts'
  | 'dresses'
  | 'suits'
  | 'traditional'
  | 'delicate'
  | 'home'
  | 'shoes'
  | 'accessories'
  | 'workwear'
  | 'other';

/** Métadonnées textiles facultatives d'un vêtement (moteur de compatibilité). */
export interface GarmentCareHints {
  family?: GarmentFamily;
  materials?: string[];
  isDelicate?: boolean;
  requiresInspection?: boolean;
}

export interface ClothingItem extends GarmentCareHints {
  id: string;
  name: string;
  category: 'all' | 'men' | 'women' | 'home' | 'pro';
  serviceCategory: 'pressing' | 'blanchisserie' | 'both';
  unitPrice: number;
  pricingType: PricingType;
  unitLabel?: string; // 'pièce', 'kg', 'panneau'
  emoji: string;
  /** Vignette illustrée (URL importée) ; si absente, l'emoji est affiché. */
  image?: string;
  /** Poids indicatif d'une pièce (kg), utilisé pour le pré-remplissage au poids. */
  defaultWeightKg?: number;
  description?: string;
}

export interface OrderLine {
  id: string;
  clothingItemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  pricingType?: PricingType;
  weightKg?: number;
  /** Prestation de blanchisserie facturée (forfait ou à l'unité). */
  blanchisserieService?: BlanchisserieServiceId;
  /** Nombre de vêtements couverts par la ligne (forfait ou complément). */
  garments?: number;
  /** Nature de la ligne blanchisserie : bloc de forfait ou vêtements à l'unité. */
  pricingBasis?: 'forfait' | 'per_garment';
  unitLabel?: string;
  subtotal: number;
  /** Libellé du traitement au moment de la commande (instantané historique). */
  serviceType: string;
  /**
   * Identifiant stable du traitement principal (ex. `wash_iron`). Additif :
   * absent sur les anciennes lignes, où seul le libellé `serviceType` fait foi.
   */
  treatmentId?: string;
  /** Prix unitaire du traitement seul, hors finitions (détail du `unitPrice`). */
  treatmentUnitPrice?: number;
  /** Finitions choisies sur la ligne, figées à la réception (libellé + prix par pièce). */
  finishes?: OrderLineFinish[];
  /** Informations d'étiquette d'entretien relevées à la réception, si renseignées. */
  careLabel?: CareLabelInfo;
  /**
   * Délai propre à cette ligne. `true` = Express 24h (majoration ×2),
   * `false` = Normal. Absent sur les anciennes lignes : l'option globale de
   * retrait fait alors foi, ce qui préserve leur tarification historique.
   */
  isExpress?: boolean;
  /** Couleur de la pièce (identification et tri) — voir GARMENT_COLORS. Absente = non précisée. */
  color?: string;
  notes?: string;
}

/** Précisions portées par une ligne ajoutée au panier depuis le comptoir. */
export interface CartLineDetails {
  /** Délai du lot ajouté ; permet deux lots Normal/Express du même vêtement. */
  isExpress?: boolean;
  /** Poids rattaché à un forfait Pressing (les lignes au kilo utilisent quantity). */
  weightKg?: number;
  /** Nombre de vêtements couverts par la ligne (forfait ou complément). */
  garments?: number;
  /** Bloc de forfait ou vêtements facturés à l'unité. */
  pricingBasis?: 'forfait' | 'per_garment';
  /** Prestation de blanchisserie concernée. */
  blanchisserieService?: BlanchisserieServiceId;
  /** Traitement principal stable choisi pour ce lot (dimension B). */
  treatmentId?: string;
  /** Finitions choisies pour ce lot (dimension C), prix unitaires inclus. */
  finishes?: OrderLineFinish[];
  /** Étiquette d'entretien relevée à la réception pour ce lot. */
  careLabel?: CareLabelInfo;
}

/** Finition (option complémentaire) figée sur une ligne de commande. */
export interface OrderLineFinish {
  finishId: string;
  label: string;
  /** Prix de la finition par pièce (ou par kg pour une ligne au kilo, non autorisé). */
  unitPrice: number;
}

/** Relevé facultatif de l'étiquette d'entretien du vêtement à la réception. */
export interface CareLabelInfo {
  presence?: 'present' | 'absent' | 'unknown';
  washInstruction?: string;
  maxWashTemperatureC?: number;
  bleachingAllowed?: boolean | null;
  tumbleDryAllowed?: boolean | null;
  maxIronTemperatureC?: number;
  professionalDryCleanAllowed?: boolean | null;
  professionalWetCleanAllowed?: boolean | null;
  notes?: string;
}

export interface GarmentColor {
  name: string;
  /** Valeur CSS de la pastille (couleur unie ou dégradé pour Multicolore). */
  swatch: string;
}

/** Palette proposée au comptoir pour identifier les pièces confiées (tri au lavage, retrait sans confusion). */
export const GARMENT_COLORS: GarmentColor[] = [
  { name: 'Blanc', swatch: '#F8FAFC' },
  { name: 'Noir', swatch: '#18181B' },
  { name: 'Gris', swatch: '#A1A1AA' },
  { name: 'Beige', swatch: '#D8C7A5' },
  { name: 'Marron', swatch: '#7C4A21' },
  { name: 'Rouge', swatch: '#DC2626' },
  { name: 'Orange', swatch: '#EA580C' },
  { name: 'Jaune', swatch: '#EAB308' },
  { name: 'Vert', swatch: '#16A34A' },
  { name: 'Bleu', swatch: '#2563EB' },
  { name: 'Violet', swatch: '#7C3AED' },
  { name: 'Rose', swatch: '#EC4899' },
  { name: 'Multicolore', swatch: 'conic-gradient(#ef4444, #f59e0b, #84cc16, #06b6d4, #8b5cf6, #ef4444)' },
];

export const getGarmentColorSwatch = (name?: string): string | undefined =>
  GARMENT_COLORS.find((c) => c.name === name)?.swatch;

/**
 * Normalise une couleur saisie librement : si elle correspond (casse/accents
 * près) à une couleur de la palette, on retient le nom officiel (pastille
 * correcte, fusion des lignes cohérente) ; sinon le texte nettoyé est conservé.
 */
export const resolveGarmentColorName = (raw: string): string | undefined => {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return undefined;
  const norm = (value: string) =>
    value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return GARMENT_COLORS.find((c) => norm(c.name) === norm(trimmed))?.name ?? trimmed;
};

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  depositsCount: number;
  balance: number;
  loyaltyDiscountPercent: number;
  isVip?: boolean;
  /**
   * Identifiant UUID de la fiche normalisée `public.customers` résolu via
   * `legacy_id`, renseigné dès la première commande distante réussie. Le
   * miroir snapshot→CRM reste la source de création de cette fiche.
   */
  remoteCustomerId?: string;
}

export interface LaundryOrder {
  id: string;
  /**
   * Identifiant UUID de la commande normalisée créée sur Supabase (POS réel
   * branché). Absent en démonstration et sur les commandes locales
   * historiques : leurs transitions restent purement locales.
   */
  remoteOrderId?: string;
  ticketNumber: string; // e.g., "#TK-2854" (ticket serveur quand la commande est distante)
  serviceCategory?: ServiceCategory;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  lines: OrderLine[];
  subtotal: number;
  serviceFees: number;
  discount: number;
  total: number;
  depositPaid: number;
  remainingBalance: number;
  paymentMethod: PaymentMethod;
  /** Journal horodaté des encaissements (acompte, solde comptoir ou livraison). */
  payments?: OrderPayment[];
  status: OrderStatus;
  receivedAt: string;
  promisedAt: string;
  /** Échéance ISO exacte utilisée pour calculer automatiquement les retards. */
  promisedAtISO?: string;
  readyAt?: string;
  deliveredAt?: string;
  notes?: string;
  isLate?: boolean;
  isUrgent?: boolean;
  /**
   * Libellé d'affichage de l'emplacement, conservé pour les anciens tickets
   * et comme instantané lisible (ex. « A-02 · Portant costumes »).
   */
  rackLocation?: string;
  /** Emplacement structuré courant, pour recherche et taux d'occupation. */
  storageLocationId?: string;
  storageLocationCode?: string;
  storageLocationLabel?: string;
  /** Nombre de paquets/sacs physiquement présents à cet emplacement. */
  storagePackageCount?: number;
  storageNotes?: string;
  storedAt?: string; // "JJ/MM/AAAA HH:mm"
  machineAssigned?: string; // e.g. "L1 • 40 min"
  assignee?: string; // e.g. "Grâce"
  progressPercent?: number; // for washing machines, e.g. 65%
  /**
   * Nom historique conservé pour compatibilité localStorage : signifie
   * « notification marquée localement », pas « SMS externe confirmé ».
   */
  smsSent?: boolean;
  /**
   * Logistique (champs optionnels : les anciennes commandes sans ces champs
   * valent automatiquement dépôt + retrait au comptoir).
   * Les frais et adresses sont figés à la création de la commande.
   */
  origin?: OrderOrigin;
  fulfillmentMethod?: FulfillmentMethod;
  collectionTaskId?: string;
  collectionFee?: number;
  collectionAddress?: string;
  collectionAddressDetails?: string;
  collectionDate?: string; // ISO YYYY-MM-DD
  collectionTimeSlot?: LogisticsTimeSlot;
  deliveryTaskId?: string;
  deliveryFee?: number;
  deliveryAddress?: string;
  deliveryAddressDetails?: string;
  deliveryDate?: string; // ISO YYYY-MM-DD
  deliveryTimeSlot?: LogisticsTimeSlot;
}

/**
 * Paramètres de la boutique (écran Paramètres), persistés dans le navigateur
 * (clé pressingpro_shop_settings). L'identité alimente le ticket thermique,
 * la barre latérale et l'en-tête imprimé des rapports.
 */
/**
 * Prestations de blanchisserie.
 *
 * La blanchisserie ne se vend plus au kilo ni à la pièce du catalogue : elle
 * propose trois prestations, dont deux au forfait par NOMBRE DE VÊTEMENTS
 * (ex. 20 vêtements = 3 000 FCFA). La grille est définie à l'avance dans les
 * Paramètres ; le repassage seul se facture au vêtement, avec un prix par
 * type de vêtement (robe, pantalon, chemise…).
 */
export type BlanchisserieServiceId = 'wash_only' | 'wash_iron' | 'iron_only';

/** Un palier de forfait : N vêtements et le prix de chaque prestation. */
export interface BlanchisserieTier {
  id: string;
  garments: number;
  prices: Record<BlanchisserieServiceId, number>;
}

export interface BlanchisserieSettings {
  /** Paliers de forfaits (nombre de vêtements croissant). */
  tiers: BlanchisserieTier[];
  /**
   * Prix du vêtement supplémentaire au-delà du forfait, et tarif des
   * prestations lavage basculées à l'unité. La clé `iron_only` est un reliquat
   * historique (ancien prix unique du repassage) : elle n'est plus lue pour
   * tarifer, mais conservée pour proposer une reprise en un clic.
   */
  unitPrices: Record<BlanchisserieServiceId, number>;
  /** `true` = prestation facturée au vêtement, sans forfait. */
  perGarment: Record<BlanchisserieServiceId, boolean>;
  /**
   * Prix du repassage par vêtement : clé = identifiant du vêtement au
   * catalogue (`c1`, `cg:robe-lin`…), valeur = prix en FCFA. Une ligne à 0
   * (ou absente) bloque la vente de ce vêtement au comptoir.
   */
  ironPrices: Record<string, number>;
}

/** Modèle de facturation d'une prestation Pressing. Absent = à la pièce (legacy). */
export type PressingPricingMode = 'unit' | 'kilo' | 'forfait' | 'garment_bundle';

/** Mode de facturation de l'excédent au-delà d'un palier de poids. */
export type PressingExcessPricingMode = 'kilo' | 'per_garment';

/** Palier au nombre de vêtements (ex. 20 vêtements = 2 000 FCFA). */
export interface PressingGarmentTier {
  id: string;
  garments: number;
  price: number;
}

/** Palier de poids en kg (ex. 10 kg = 5 000 FCFA, 20 kg = 6 000 FCFA). */
export interface PressingWeightTier {
  id: string;
  weightKg: number;
  price: number;
}

export type ProcessingServiceKind =
  | 'wash'
  | 'dry_clean'
  | 'iron'
  | 'specialty'
  | 'shoe_leather'
  | 'sewing';

/** Contraintes de procédé d'un traitement (moteur de compatibilité textile). */
export interface TreatmentProcess {
  water: 'none' | 'hand' | 'gentle' | 'standard' | 'professional';
  heat: 'none' | 'low' | 'standard';
  solvent: 'none' | 'delicate' | 'standard';
  mechanical: 'standard' | 'delicate' | 'none';
}

/** Type de prestation pressing (« Nettoyage à sec », « Lavage au kilo »…). */
export interface PressingServiceType {
  id: string;
  label: string;
  description?: string;
  serviceKind?: ProcessingServiceKind;
  /** `false` = prestation retirée des nouvelles réceptions (historique conservé). */
  isActive?: boolean;
  compatibleGarmentIds?: string[];
  excludedGarmentIds?: string[];
  compatibleFamilies?: GarmentFamily[];
  compatibleMaterials?: string[];
  excludedMaterials?: string[];
  /** Diagnostic requis avant validation (blocage strict, sans dérogation). */
  requiresInspection?: boolean;
  requiresApproval?: boolean;
  pricingMode?: PressingPricingMode;
  /** Prix d'un kilo pour le modèle `kilo` (hors paliers). */
  kiloPrice?: number;
  /** Poids couvert par un forfait unique et prix de ce bloc (legacy/simple). */
  packageWeightKg?: number;
  packagePrice?: number;
  /** Tarif facultatif de chaque kilo au-delà du forfait. */
  extraKiloPrice?: number;
  /** Paliers de poids (ex. 10 kg = 5 000, 20 kg = 6 000) pour `kilo` ou `forfait`. */
  weightTiers?: PressingWeightTier[];
  /** Mode de facturation de l'excédent au-delà du palier de poids retenu. */
  excessPricingMode?: PressingExcessPricingMode;
  /** Prestation à la pièce de référence pour tarifer l'excédent par vêtement. */
  excessServiceId?: string;
  /** Paliers au nombre de vêtements (ex. 20 vêtements = 2 000) pour `garment_bundle`. */
  garmentTiers?: PressingGarmentTier[];
  /** Tarif facultatif par vêtement au-delà d'un forfait au nombre de vêtements. */
  extraGarmentPrice?: number;
}

/**
 * Réglages du pressing : liste des prestations et prix de chaque vêtement
 * pour chaque prestation (`prix[articleId:prestationId]`).
 *
 * « Express 24h » n'est pas une prestation : c'est un type de service
 * (normal / express) qui double le montant des prestations.
 */
export type FinishCategory = 'starch' | 'care' | 'protection' | 'presentation' | 'other';

/** Finition / option complémentaire (dimension C), ex. amidonnage léger. */
export interface FinishOptionDefinition {
  id: string;
  label: string;
  description?: string;
  category: FinishCategory;
  billingMode?: 'per_garment';
  compatibleTreatmentIds?: string[];
  compatibleGarmentIds?: string[];
  excludedGarmentIds?: string[];
  compatibleFamilies?: GarmentFamily[];
  isActive?: boolean;
  sortOrder?: number;
}

export interface PressingSettings {
  services: PressingServiceType[];
  prices: Record<string, number>;
  /**
   * Finitions proposées (amidonnage, assouplissant…). Absent = référentiel
   * par défaut au moment de la normalisation.
   */
  finishes?: FinishOptionDefinition[];
  /** Prix des finitions par vêtement : `prixFinitions[articleId:finitionId]`. */
  finishPrices?: Record<string, number>;
}

/**
 * Vêtement ajouté par le pressing depuis les Paramètres.
 *
 * Il rejoint le catalogue du comptoir avec sa photo (data URL) et son prix de
 * base ; ses prix par prestation se règlent dans la même grille que les
 * vêtements fournis.
 */
export interface CustomGarment {
  id: string;
  name: string;
  category: 'all' | 'men' | 'women' | 'home' | 'pro';
  unitPrice: number;
  unitLabel: string;
  emoji: string;
  /** Photo descriptive (data URL), ou `null` si aucune image n'a été fournie. */
  imageDataUrl: string | null;
  /** Poids indicatif par pièce (kg), facultatif. */
  defaultWeightKg?: number;
  description?: string;
}

/**
 * Retouche d'un vêtement du catalogue fourni.
 *
 * Chaque champ absent laisse la valeur d'origine ; `imageDataUrl: null`
 * retire la photo fournie. `hidden: true` masque le vêtement au comptoir sans
 * le supprimer (les commandes déjà enregistrées gardent leur libellé).
 */
export interface GarmentOverride {
  name?: string;
  category?: CustomGarment['category'];
  unitPrice?: number;
  unitLabel?: string;
  defaultWeightKg?: number;
  description?: string;
  imageDataUrl?: string | null;
  hidden?: boolean;
}

export interface DeliveryZone {
  id: string;
  name: string;
  fee: number;
  isActive: boolean;
  delayLabel?: string;
}

export type WeekdayCode = 'lun' | 'mar' | 'mer' | 'jeu' | 'ven' | 'sam' | 'dim';

export interface CourierTimeSlot {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
  isActive: boolean;
}

export interface CourierSchedule {
  activeDays: WeekdayCode[];
  slots: CourierTimeSlot[];
}

export interface ShopSettings {
  name: string;
  /** Logo de l'établissement en data URL (PNG/WebP 256 px), `null` = aucun. */
  logoDataUrl: string | null;
  tagline: string;
  address: string;
  phone: string;
  email?: string;
  city?: string;
  openingHours?: string;
  /** Mention d'en-tête imprimée sur les tickets (ex. RCCM, N° contribuable). */
  ticketHeader?: string;
  /** Note de pied de ticket (ex. conditions de retrait). */
  ticketFooter?: string;
  currency: string;
  enableSms: boolean;
  enableThermalPrinter: boolean;
  /** Forfaits appliqués aux NOUVEAUX ramassages / livraisons (0 = offert). */
  pickupFee: number;
  deliveryFee: number;
  /** Zones et tarifs de livraison par quartier. */
  deliveryZones?: DeliveryZone[];
  /** Jours et créneaux horaires des coursiers. */
  courierSchedule?: CourierSchedule;
  /** Ce qui doit être fourni pour confirmer une livraison (photo, signature, code). */
  deliveryProof: DeliveryProofSettings;
  /** Suivi GPS des tournées : carte, positions, heure d'arrivée. */
  deliveryGps: DeliveryGpsSettings;
  /** Règles du propriétaire pour le rangement des commandes terminées. */
  storageAssignmentRequired: boolean;
  storageAllowCapacityOverflow: boolean;
  storageSuggestionsEnabled: boolean;
  storageDefaultCapacityPackages: number;
  /** Grille des prestations de blanchisserie (forfaits au nombre de vêtements). */
  blanchisserie: BlanchisserieSettings;
  /** Prestations du pressing et prix par vêtement. */
  pressing: PressingSettings;
  /** Vêtements créés par le pressing, affichés dans le catalogue. */
  customGarments: CustomGarment[];
  /** Modifications et masquages des vêtements fournis (`c1`…), par identifiant. */
  catalogOverrides: Record<string, GarmentOverride>;
}

export interface CashRegisterData {
  date: string;
  cashAmount: number;
  waveAmount: number;
  momoAmount: number;
  totalAmount: number;
  floatAmount: number; // Fond de caisse
  targetGoal: number; // Objectif du mois
  monthAchieved: number;
}

/** Archive immuable d'une clôture de caisse journalière (rapport Z). */
export interface DailyClosingReport {
  id: string;
  /** Journée comptable clôturée (ISO YYYY-MM-DD). */
  date: string;
  /** Horodatage exact de validation (ISO datetime). */
  closedAt: string;
  cashAmount: number;
  waveAmount: number;
  momoAmount: number;
  totalAmount: number;
  floatAmount: number;
  theoreticalCash: number;
  countedCash: number;
  variance: number;
  note?: string;
}

/* ============================================================================
 * Modules Personnel, Stocks, Dépenses (frontend uniquement)
 * - Dates "métier" stockées en ISO YYYY-MM-DD pour des calculs fiables,
 *   puis formatées en français à l'affichage (voir src/lib/dates.ts).
 * - Montants numériques en FCFA, jamais de chaînes formatées dans les calculs.
 * ========================================================================== */

// ---------- Personnel ----------

export type EmployeeStatus = 'active' | 'inactive' | 'leave';

export type AttendanceStatus = 'present' | 'absent' | 'leave' | 'late' | 'unrecorded';

export interface Employee {
  id: string;
  fullName: string;
  phone?: string;
  position: string;
  status: EmployeeStatus;
  hiredAt?: string; // ISO YYYY-MM-DD
  notes?: string;
  createdAt?: string; // ISO datetime
  updatedAt?: string; // ISO datetime
  /** Identifiant serveur (employees.id) une fois la fiche synchronisée. */
  remoteId?: string;
  /** Version (updatedAt) effectivement envoyée au serveur. */
  remoteSyncedFor?: string;
}

/** Une présence est unique par couple (employé, date). 'unrecorded' = absence d'enregistrement. */
export interface AttendanceRecord {
  id: string;
  employeeId: string;
  date: string; // ISO YYYY-MM-DD
  status: Exclude<AttendanceStatus, 'unrecorded'>;
  arrivalTime?: string; // "08:05"
  reason?: string;
  notes?: string;
}

/** Postes proposés dans le formulaire employé (liste fermée, extensible ici). */
export const EMPLOYEE_POSITIONS = [
  'Réception',
  'Lavage',
  'Repassage',
  'Finition',
  'Livraison',
  'Responsable / Gestion',
  'Autre',
] as const;

// ---------- Stocks ----------

export type StockMovementType = 'in' | 'out' | 'adjustment';

export type StockStatus = 'normal' | 'low' | 'out';

export interface InventoryProduct {
  id: string;
  name: string;
  reference: string;
  category: string;
  unit: string;
  currentQuantity: number;
  alertThreshold: number;
  unitCostXof?: number; // Dernier coût d'achat connu ; absent = inconnu (pas zéro)
  supplier?: string;
  description?: string;
  isActive: boolean;
}

export interface StockMovement {
  id: string;
  productId: string;
  type: StockMovementType;
  /** Quantité saisie : variation pour entrée/sortie, quantité cible pour un ajustement. */
  quantity: number;
  quantityBefore: number;
  quantityAfter: number;
  date: string; // ISO YYYY-MM-DD
  reason: string;
  unitCostXof?: number;
  note?: string;
}

/** Catégories de produits proposées au départ (saisie libre possible via le champ). */
export const PRODUCT_CATEGORIES = [
  'Détergents et lessives',
  'Détachants et solvants',
  'Assouplissants et finition',
  'Cintres',
  'Housses et emballages',
  'Fournitures diverses',
] as const;

/** Unités de mesure proposées (saisie libre possible). Ne jamais additionner des unités différentes. */
export const PRODUCT_UNITS = ['L', 'kg', 'unité', 'paquet', 'bidon', 'carton', 'bouteille'] as const;

// ---------- Dépenses ----------

export type ExpensePaymentMethod =
  | 'cash'
  | 'wave'
  | 'orange_money'
  | 'mtn_momo'
  | 'transfer'
  | 'other';

export const EXPENSE_PAYMENT_LABELS: Record<ExpensePaymentMethod, string> = {
  cash: 'Espèces',
  wave: 'Wave',
  orange_money: 'Orange Money',
  mtn_momo: 'MTN MoMo',
  transfer: 'Virement',
  other: 'Autre',
};

export interface ExpenseCategory {
  id: string;
  label: string;
  isActive: boolean;
}

export interface Expense {
  id: string;
  label: string;
  categoryId: string;
  amountXof: number;
  date: string; // ISO YYYY-MM-DD
  paymentMethod: ExpensePaymentMethod;
  supplier?: string;
  reference?: string;
  description?: string;
  status: 'recorded' | 'cancelled';
  cancellationReason?: string;
  createdAt?: string; // ISO datetime
  updatedAt?: string; // ISO datetime
}

// ---------- Saisies des formulaires des nouveaux modules ----------

export type EmployeeFormData = Omit<Employee, 'id' | 'createdAt' | 'updatedAt'>;

export type ProductFormData = Omit<InventoryProduct, 'id' | 'currentQuantity'>;

export interface StockMovementInput {
  productId: string;
  type: StockMovementType;
  quantity: number;
  date: string; // ISO YYYY-MM-DD
  reason: string;
  unitCostXof?: number;
  note?: string;
}

export type ExpenseFormData = Omit<
  Expense,
  'id' | 'status' | 'cancellationReason' | 'createdAt' | 'updatedAt'
>;

/** Résultat d'une action pouvant échouer pour une règle métier (doublon, stock…). */
export type ActionResult = { ok: true } | { ok: false; error: string };
