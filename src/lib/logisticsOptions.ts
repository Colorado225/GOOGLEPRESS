import type { CourierTimeSlot, DeliveryZone, LaundryOrder, ShopSettings, WeekdayCode } from '../types';
import { DEFAULT_COURIER_SCHEDULE } from './shopSettings';
import { normalizeLogisticsFee } from './logistics';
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
