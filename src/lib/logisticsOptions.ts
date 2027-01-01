import type {
  CourierTimeSlot,
  DeliveryZone,
  LaundryOrder,
  LogisticsTimeSlot,
  ShopSettings,
  WeekdayCode,
} from '../types';
import { DEFAULT_COURIER_SCHEDULE } from './shopSettings';
import {
  LOGISTICS_TIME_SLOTS,
  getLogisticsTimeSlotLabel,
  normalizeLogisticsFee,
} from './logistics';
import { normalizeText } from './utils';
import { formatFCFA } from '../data/demoData';

const JS_DAY_TO_WEEKDAY: WeekdayCode[] = [
  'dim',
  'lun',
  'mar',
  'mer',
  'jeu',
  'ven',
  'sam',
];

export const WEEKDAY_FULL_LABELS: Record<WeekdayCode, string> = {
  lun: 'lundi',
  mar: 'mardi',
  mer: 'mercredi',
  jeu: 'jeudi',
  ven: 'vendredi',
  sam: 'samedi',
  dim: 'dimanche',
};

/** Retourne les zones / quartiers actifs configurés par l'établissement. */
export function getActiveDeliveryZones(shopSettings: ShopSettings): DeliveryZone[] {
  return (shopSettings.deliveryZones ?? []).filter((zone) => zone.isActive);
}

/** Retrouve la zone active correspondant au début ou au texte d'une adresse. */
export function matchDeliveryZoneByAddress(
  shopSettings: ShopSettings,
  address: string
): DeliveryZone | null {
  const haystack = normalizeText(address);
  if (!haystack) return null;
  const zones = getActiveDeliveryZones(shopSettings).sort(
    (a, b) => b.name.length - a.name.length
  );
  return (
    zones.find((zone) => {
      const needle = normalizeText(zone.name);
      return needle.length > 0 && haystack.includes(needle);
    }) ?? null
  );
}

/**
 * Calcule le tarif de livraison applicable à une adresse donnée :
 * tarif de la zone active reconnue, sinon tarif par défaut.
 */
export function resolveDeliveryFeeForAddress(
  shopSettings: ShopSettings,
  address: string
): number {
  const matched = matchDeliveryZoneByAddress(shopSettings, address);
  if (matched) return normalizeLogisticsFee(matched.fee);
  return normalizeLogisticsFee(shopSettings.deliveryFee);
}

/** Échappe un nom de quartier pour un usage sûr dans une RegExp. */
const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Applique un quartier choisi dans un sélecteur à l'adresse libre, sans
 * jamais dupliquer le quartier : si l'adresse contient déjà une zone
 * active, son nom est remplacé ; sinon le quartier est préfixé.
 * Partagé par le POS et l'espace client pour un tarif auto identique.
 */
export function applyDeliveryZoneToAddress(
  shopSettings: ShopSettings,
  address: string,
  zone: DeliveryZone
): string {
  const trimmed = address.trim();
  if (!trimmed) return zone.name;
  const existing = matchDeliveryZoneByAddress(shopSettings, trimmed);
  if (existing) {
    return trimmed.replace(
      new RegExp(escapeRegExp(existing.name), 'i'),
      zone.name
    );
  }
  return `${zone.name} — ${trimmed}`;
}

/** Retourne les créneaux horaires actifs des coursiers. */
export function getActiveCourierSlots(shopSettings: ShopSettings): CourierTimeSlot[] {
  const schedule = shopSettings.courierSchedule ?? DEFAULT_COURIER_SCHEDULE;
  return schedule.slots.filter((slot) => slot.isActive);
}

/** Indique si la date ISO (`YYYY-MM-DD`) correspond à un jour de tournée actif. */
export function isCourierOperatingDate(
  isoDate: string,
  shopSettings: ShopSettings
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return true;
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return true;
  const weekday = JS_DAY_TO_WEEKDAY[date.getDay()];
  const activeDays = (shopSettings.courierSchedule ?? DEFAULT_COURIER_SCHEDULE).activeDays;
  if (activeDays.length === 0) return false;
  return activeDays.includes(weekday);
}

/** Libellé d'affichage d'un créneau coursier (ex. « Matin (08:00–12:00) »). */
export function formatCourierSlotOption(slot: CourierTimeSlot): string {
  return `${slot.label} (${slot.startTime}–${slot.endTime})`;
}

/** Convertit « HH:MM » en minutes depuis minuit ; `null` si invalide. */
const timeToMinutes = (value: string): number | null => {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};

/** Plage [début, fin) en minutes d'un créneau logistique « HH:MM-HH:MM ». */
const logisticsSlotRange = (
  slotId: LogisticsTimeSlot
): [number, number] | null => {
  const [start, end] = slotId.split('-');
  const startMin = timeToMinutes(start ?? '');
  const endMin = timeToMinutes(end ?? '');
  if (startMin === null || endMin === null || endMin <= startMin) return null;
  return [startMin, endMin];
};

/**
 * Créneau coursier actif qui couvre un créneau logistique donné.
 * Un créneau logistique est proposé seulement s'il chevauche un créneau
 * coursier actif : c'est le lien « horaires des coursiers → créneaux
 * proposés » partagé par le POS et l'espace client. `null` = hors horaires.
 */
export function findCourierSlotForLogisticsSlot(
  slotId: LogisticsTimeSlot,
  shopSettings: ShopSettings
): CourierTimeSlot | null {
  const range = logisticsSlotRange(slotId);
  if (!range) return null;
  const [slotStart, slotEnd] = range;
  return (
    getActiveCourierSlots(shopSettings).find((courierSlot) => {
      const courierStart = timeToMinutes(courierSlot.startTime);
      const courierEnd = timeToMinutes(courierSlot.endTime);
      if (courierStart === null || courierEnd === null) return false;
      // Chevauchement strict : le créneau logistique commence avant la
      // fin du créneau coursier et finit après son début.
      return slotStart < courierEnd && slotEnd > courierStart;
    }) ?? null
  );
}

/** Indique si un créneau logistique est proposable selon les horaires coursiers. */
export function isLogisticsSlotAvailable(
  slotId: LogisticsTimeSlot,
  shopSettings: ShopSettings
): boolean {
  return findCourierSlotForLogisticsSlot(slotId, shopSettings) !== null;
}

export interface AvailableLogisticsSlot {
  id: LogisticsTimeSlot;
  label: string;
  /** Libellé du créneau coursier couvrant ce créneau, si renseigné. */
  courierLabel?: string;
}

/**
 * Créneaux logistiques proposables (dans l'ordre chronologique), déduits
 * des créneaux coursiers actifs. Vide si aucun créneau coursier n'est actif.
 */
export function getAvailableLogisticsSlots(
  shopSettings: ShopSettings
): AvailableLogisticsSlot[] {
  return LOGISTICS_TIME_SLOTS.filter((slot) =>
    isLogisticsSlotAvailable(slot.id, shopSettings)
  ).map((slot) => {
    const courierSlot = findCourierSlotForLogisticsSlot(slot.id, shopSettings);
    return {
      id: slot.id,
      label: slot.label,
      courierLabel: courierSlot?.label,
    };
  });
}

/**
 * Libellé d'option pour un créneau logistique, enrichi du créneau coursier
 * couvrant (ex. « 08h – 10h · Matin »), ou `null` si hors horaires.
 */
export function formatLogisticsSlotOption(
  slotId: LogisticsTimeSlot,
  shopSettings: ShopSettings
): string | null {
  const courierSlot = findCourierSlotForLogisticsSlot(slotId, shopSettings);
  if (!courierSlot) return null;
  return `${getLogisticsTimeSlotLabel(slotId)} · ${courierSlot.label}`;
}

/**
 * Indique si une date + un créneau sont tous deux proposables :
 * jour de tournée actif ET créneau couvert par les horaires coursiers.
 */
export function isLogisticsSlotAvailableOnDate(
  isoDate: string,
  slotId: LogisticsTimeSlot,
  shopSettings: ShopSettings
): boolean {
  return (
    isCourierOperatingDate(isoDate, shopSettings) &&
    isLogisticsSlotAvailable(slotId, shopSettings)
  );
}

/** Libellé court du jour de la semaine pour une date ISO. */
export function getWeekdayLabelForDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return '';
  return WEEKDAY_FULL_LABELS[JS_DAY_TO_WEEKDAY[date.getDay()]];
}

/** Construit un lien WhatsApp sécurisé (normalise les numéros ivoiriens 10 chiffres). */
export function buildWhatsAppHref(phone: string, message: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8) return null;
  const intl = digits.length === 10 ? `225${digits}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(message)}`;
}

/** Lien de rappel WhatsApp en un appui pour une commande prête. */
export function buildOrderReadyWhatsAppHref(
  order: Pick<LaundryOrder, 'customerName' | 'customerPhone' | 'ticketNumber' | 'remainingBalance' | 'fulfillmentMethod'>,
  shopName: string
): string | null {
  const balanceText =
    order.remainingBalance > 0
      ? ` Solde à régler : ${formatFCFA(order.remainingBalance)}.`
      : '';
  const actionText =
    order.fulfillmentMethod === 'home_delivery'
      ? 'Elle est prête pour la livraison.'
      : 'Vous pouvez passer la récupérer.';
  const message = `Bonjour ${order.customerName}, votre commande ${order.ticketNumber} chez ${
    shopName.trim() || 'notre pressing'
  } est prête. ${actionText}${balanceText} Merci !`;
  return buildWhatsAppHref(order.customerPhone, message);
}
