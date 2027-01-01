import type {
  CourierSchedule,
  CourierTimeSlot,
  DeliveryZone,
  ShopSettings,
  WeekdayCode,
} from "../types";
import type { WorkspaceScope } from "./workspaceScope";
import {
  DEMO_BLANCHISSERIE_SETTINGS,
  EMPTY_BLANCHISSERIE_SETTINGS,
  normalizeBlanchisserieSettings,
} from "./blanchisserie";
import { EMPTY_PRESSING_SETTINGS, normalizePressingSettings } from "./pressing";
import {
  DEFAULT_DELIVERY_PROOF_SETTINGS,
  normalizeDeliveryProofSettings,
} from "./deliveryProof";
import {
  DEFAULT_DELIVERY_GPS_SETTINGS,
  normalizeDeliveryGpsSettings,
} from "./geo";
import {
  normalizeCatalogOverrides,
  normalizeCustomGarments,
} from "./garmentCatalog";
import { normalizeLogisticsFee } from "./logistics";
import { sanitizePackageCount } from "./storage";
import { isValidLogoDataUrl } from "./shopIdentity";

/** Clé localStorage des paramètres de la boutique (écran Paramètres). */
export const SHOP_SETTINGS_STORAGE_KEY = "pressingpro_shop_settings";

/**
 * Valeurs par défaut = identité historique de la boutique fictive de
 * démonstration. Tant que rien n'est enregistré dans les Paramètres,
 * l'application se comporte exactement comme avant.
 */
export const ALL_WEEKDAYS: WeekdayCode[] = [
  "lun",
  "mar",
  "mer",
  "jeu",
  "ven",
  "sam",
  "dim",
];

export const DEFAULT_COURIER_SCHEDULE: CourierSchedule = {
  activeDays: ["lun", "mar", "mer", "jeu", "ven", "sam"],
  slots: [
    { id: "slot-morning", label: "Matin", startTime: "08:00", endTime: "12:00", isActive: true },
    { id: "slot-afternoon", label: "Après-midi", startTime: "14:00", endTime: "18:00", isActive: true },
  ],
};

export const DEMO_DELIVERY_ZONES: DeliveryZone[] = [
  { id: "zone-cocody", name: "Cocody", fee: 1000, isActive: true, delayLabel: "24h" },
  { id: "zone-plateau", name: "Plateau", fee: 1500, isActive: true, delayLabel: "24h" },
  { id: "zone-marcory", name: "Marcory", fee: 1500, isActive: true, delayLabel: "24–48h" },
];

export const normalizeDeliveryZones = (raw: unknown): DeliveryZone[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: DeliveryZone[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Partial<DeliveryZone>;
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const id = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : "";
    if (!name || !id || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      name,
      fee: normalizeLogisticsFee(rec.fee),
      isActive: rec.isActive !== false,
      delayLabel: typeof rec.delayLabel === "string" && rec.delayLabel.trim() ? rec.delayLabel.trim() : undefined,
    });
  }
  return result;
};

const VALID_TIME = /^\d{2}:\d{2}$/;

export const normalizeCourierSchedule = (raw: unknown): CourierSchedule => {
  if (!raw || typeof raw !== "object") return DEFAULT_COURIER_SCHEDULE;
  const rec = raw as Partial<CourierSchedule>;
  const activeDays = Array.isArray(rec.activeDays)
    ? Array.from(new Set(rec.activeDays.filter((d): d is WeekdayCode => ALL_WEEKDAYS.includes(d))))
    : DEFAULT_COURIER_SCHEDULE.activeDays;
  const rawSlots = Array.isArray(rec.slots) ? rec.slots : DEFAULT_COURIER_SCHEDULE.slots;
  const slots: CourierTimeSlot[] = [];
  const seen = new Set<string>();
  for (const item of rawSlots) {
    if (!item || typeof item !== "object") continue;
    const s = item as Partial<CourierTimeSlot>;
    const id = typeof s.id === "string" && s.id.trim() ? s.id.trim() : "";
    const label = typeof s.label === "string" ? s.label.trim() : "";
    const startTime = typeof s.startTime === "string" && VALID_TIME.test(s.startTime) ? s.startTime : "08:00";
    const endTime = typeof s.endTime === "string" && VALID_TIME.test(s.endTime) ? s.endTime : "12:00";
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    slots.push({ id, label, startTime, endTime, isActive: s.isActive !== false });
  }
  return {
    activeDays,
    slots: slots.length > 0 ? slots : DEFAULT_COURIER_SCHEDULE.slots,
  };
};

export const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  name: "Pressing Pro CI",
  logoDataUrl: null,
  tagline: "Pressing & Blanchisserie — Haute qualité",
  address: "Rue des Jardins, Cocody, Abidjan",
  phone: "+225 07 08 09 10 11",
  email: "",
  city: "Abidjan",
  openingHours: "Lun–Sam · 08:00–19:00",
  ticketHeader: "",
  ticketFooter: "",
  currency: "XOF",
  enableSms: true,
  enableThermalPrinter: true,
  // Proposition commerciale de démarrage, modifiable dans Paramètres.
  pickupFee: 1000,
  deliveryFee: 1000,
  deliveryZones: DEMO_DELIVERY_ZONES,
  courierSchedule: DEFAULT_COURIER_SCHEDULE,
  // Aucune preuve exigée au départ : le pressing l'active dans Paramètres.
  deliveryProof: DEFAULT_DELIVERY_PROOF_SETTINGS,
  // Carte disponible, mais le partage de position reste au choix du coursier.
  deliveryGps: DEFAULT_DELIVERY_GPS_SETTINGS,
  // Rangement : souple au démarrage (file « À ranger » et dépassement
  // signalé mais autorisé), durcissable par le propriétaire.
  storageAssignmentRequired: false,
  storageAllowCapacityOverflow: true,
  storageSuggestionsEnabled: true,
  storageDefaultCapacityPackages: 20,
  // Grille d'exemple : le modèle est celui des forfaits au nombre de
  // vêtements, pas des kilos.
  blanchisserie: DEMO_BLANCHISSERIE_SETTINGS,
  // Prestations pressing et prix par vêtement : liste de départ, tarifs
  // laissés au catalogue tant que le propriétaire ne saisit rien.
  pressing: EMPTY_PRESSING_SETTINGS,
  // Aucun vêtement créé ni retouché au départ : le catalogue fourni suffit.
  customGarments: [],
  catalogOverrides: {},
};

/**
 * Identité de départ selon la portée.
 *
 * - **Espace réel** : le nom vient du pressing effectivement créé (agence, puis
 *   organisation côté Supabase). Aucune coordonnée n'est inventée : adresse,
 *   téléphone et slogan restent vides jusqu'à saisie. Le nom d'application
 *   n'est jamais repris.
 * - **Démonstration** : l'identité d'exemple historique, inchangée.
 *
 * Les règles de configuration (frais, rangement) restent identiques : ce sont
 * des valeurs par défaut de paramétrage, pas des données d'un autre pressing.
 */
export const resolveDefaultShopSettings = (
  workspace: WorkspaceScope,
): ShopSettings => {
  if (workspace.mode !== "live") return DEFAULT_SHOP_SETTINGS;
  const name =
    workspace.shopName?.trim() || workspace.organizationName?.trim() || "";
  return {
    ...DEFAULT_SHOP_SETTINGS,
    name,
    logoDataUrl: null,
    tagline: "",
    address: "",
    phone: "",
    email: "",
    city: "",
    openingHours: "",
    ticketHeader: "",
    ticketFooter: "",
    deliveryZones: [],
    courierSchedule: DEFAULT_COURIER_SCHEDULE,
    // Aucun tarif inventé : le pressing définit sa grille dans Paramètres →
    // Prestations avant la première commande de blanchisserie.
    blanchisserie: EMPTY_BLANCHISSERIE_SETTINGS,
    pressing: EMPTY_PRESSING_SETTINGS,
    customGarments: [],
    catalogOverrides: {},
  };
};

const readString = (value: unknown, fallback: string): string =>
  typeof value === "string" ? value : fallback;

export const normalizeCurrency = (currency: string): string => {
  const upper = currency.toUpperCase().trim();
  if (upper === "FCFA") return "XOF";
  return "XOF";
};

/**
 * Fusionne un enregistrement de paramètres (localStorage ou base de données)
 * avec une base complète.
 *
 * Une valeur absente ne doit jamais écraser un réglage : c'est ce qui permet
 * d'ouvrir une sauvegarde d'ancienne version, ou une ligne serveur encore
 * partielle, sans perdre les réglages ni inventer de valeurs métier.
 */
export const mergeShopSettings = (
  base: ShopSettings,
  raw: Partial<ShopSettings> | null | undefined,
): ShopSettings => {
  const persisted = raw ?? {};
  const merged: ShopSettings = {
    ...base,
    ...persisted,
    name: persisted.name?.trim() ? persisted.name : base.name,
    tagline: readString(persisted.tagline, base.tagline),
    address: readString(persisted.address, base.address),
    phone: readString(persisted.phone, base.phone),
    email: readString(persisted.email, base.email ?? ""),
    city: readString(persisted.city, base.city ?? ""),
    openingHours: readString(persisted.openingHours, base.openingHours ?? ""),
    ticketHeader: readString(persisted.ticketHeader, base.ticketHeader ?? ""),
    ticketFooter: readString(persisted.ticketFooter, base.ticketFooter ?? ""),
    currency: normalizeCurrency(readString(persisted.currency, base.currency)),
    enableSms:
      typeof persisted.enableSms === "boolean"
        ? persisted.enableSms
        : base.enableSms,
    enableThermalPrinter:
      typeof persisted.enableThermalPrinter === "boolean"
        ? persisted.enableThermalPrinter
        : base.enableThermalPrinter,
    logoDataUrl: isValidLogoDataUrl(persisted.logoDataUrl)
      ? persisted.logoDataUrl
      : null,
    pickupFee:
      persisted.pickupFee === undefined
        ? base.pickupFee
        : normalizeLogisticsFee(persisted.pickupFee),
    deliveryFee:
      persisted.deliveryFee === undefined
        ? base.deliveryFee
        : normalizeLogisticsFee(persisted.deliveryFee),
    deliveryZones:
      persisted.deliveryZones === undefined
        ? base.deliveryZones ?? []
        : normalizeDeliveryZones(persisted.deliveryZones),
    courierSchedule:
      persisted.courierSchedule === undefined
        ? base.courierSchedule ?? DEFAULT_COURIER_SCHEDULE
        : normalizeCourierSchedule(persisted.courierSchedule),
    // Une sauvegarde absente ne doit pas écraser la grille de départ :
    // seule une valeur réellement enregistrée est nettoyée.
    blanchisserie:
      persisted.blanchisserie === undefined
        ? base.blanchisserie
        : normalizeBlanchisserieSettings(persisted.blanchisserie),
    pressing:
      persisted.pressing === undefined
        ? base.pressing
        : normalizePressingSettings(persisted.pressing),
    customGarments:
      persisted.customGarments === undefined
        ? base.customGarments
        : normalizeCustomGarments(persisted.customGarments),
    catalogOverrides:
      persisted.catalogOverrides === undefined
        ? base.catalogOverrides
        : normalizeCatalogOverrides(persisted.catalogOverrides),
    deliveryProof:
      persisted.deliveryProof === undefined
        ? base.deliveryProof
        : normalizeDeliveryProofSettings(persisted.deliveryProof),
    deliveryGps:
      persisted.deliveryGps === undefined
        ? base.deliveryGps
        : normalizeDeliveryGpsSettings(persisted.deliveryGps),
  };

  return {
    ...merged,
    storageAssignmentRequired: merged.storageAssignmentRequired === true,
    storageAllowCapacityOverflow: merged.storageAllowCapacityOverflow !== false,
    storageSuggestionsEnabled: merged.storageSuggestionsEnabled !== false,
    storageDefaultCapacityPackages:
      sanitizePackageCount(merged.storageDefaultCapacityPackages) ??
      DEFAULT_SHOP_SETTINGS.storageDefaultCapacityPackages,
  };
};
