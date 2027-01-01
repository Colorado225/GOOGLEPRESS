import { describe, expect, it } from 'vitest';
import {
  applyDeliveryZoneToAddress,
  findCourierSlotForLogisticsSlot,
  formatLogisticsSlotOption,
  getAvailableLogisticsSlots,
  isLogisticsSlotAvailable,
  isLogisticsSlotAvailableOnDate,
  matchDeliveryZoneByAddress,
  resolveDeliveryFeeForAddress,
} from '../../src/lib/logisticsOptions';
import { DEFAULT_COURIER_SCHEDULE } from '../../src/lib/shopSettings';
import type { ShopSettings } from '../../src/types';

const makeShop = (overrides: Partial<ShopSettings> = {}): ShopSettings =>
  ({
    name: 'Pressing Test',
    deliveryFee: 1000,
    deliveryZones: [
      { id: 'z-cocody', name: 'Cocody', fee: 1000, isActive: true },
      { id: 'z-plateau', name: 'Plateau', fee: 1500, isActive: true },
      { id: 'z-riviera', name: 'Riviera 3', fee: 2000, isActive: true },
      { id: 'z-off', name: 'Yopougon', fee: 500, isActive: false },
    ],
    courierSchedule: DEFAULT_COURIER_SCHEDULE,
    ...overrides,
  }) as ShopSettings;

describe('logisticsOptions — quartier et tarif auto', () => {
  it('retrouve la zone active contenue dans l’adresse et ignore les zones inactives', () => {
    const shop = makeShop();
    expect(matchDeliveryZoneByAddress(shop, 'Cocody, rue des Jardins')?.id).toBe('z-cocody');
    expect(matchDeliveryZoneByAddress(shop, 'Yopougon, rue 12')).toBeNull();
    expect(matchDeliveryZoneByAddress(shop, 'Adresse inconnue')).toBeNull();
  });

  it('applique le tarif de la zone reconnue, sinon le tarif par défaut', () => {
    const shop = makeShop();
    expect(resolveDeliveryFeeForAddress(shop, 'Plateau — immeuble 4')).toBe(1500);
    expect(resolveDeliveryFeeForAddress(shop, 'Quartier inconnu')).toBe(1000);
    expect(resolveDeliveryFeeForAddress(shop, '')).toBe(1000);
  });

  it('applique le quartier choisi sans le dupliquer et sans casser les caractères spéciaux', () => {
    const shop = makeShop();
    const plateau = shop.deliveryZones![1];
    const riviera = shop.deliveryZones![2];
    // Adresse vide -> quartier seul
    expect(applyDeliveryZoneToAddress(shop, '', plateau)).toBe('Plateau');
    // Adresse avec zone existante -> remplacement
    expect(applyDeliveryZoneToAddress(shop, 'Cocody — rue 12', plateau)).toBe('Plateau — rue 12');
    // Adresse sans zone -> préfixe
    expect(applyDeliveryZoneToAddress(shop, 'rue 12', plateau)).toBe('Plateau — rue 12');
    // Nom de zone avec chiffre/espace : remplacement exact, pas de doublon
    expect(applyDeliveryZoneToAddress(shop, 'Riviera 3 — villa 2', plateau)).toBe('Plateau — villa 2');
    expect(applyDeliveryZoneToAddress(shop, 'Plateau — villa 2', riviera)).toBe('Riviera 3 — villa 2');
  });
});

describe('logisticsOptions — créneaux selon les horaires coursiers', () => {
  it('propose les créneaux logistiques couverts par Matin (08–12) et Après-midi (14–18)', () => {
    const shop = makeShop();
    const available = getAvailableLogisticsSlots(shop).map((s) => s.id);
    expect(available).toEqual(['08:00-10:00', '10:00-12:00', '14:00-16:00', '16:00-18:00']);
    expect(isLogisticsSlotAvailable('18:00-20:00', shop)).toBe(false);
    expect(findCourierSlotForLogisticsSlot('08:00-10:00', shop)?.label).toBe('Matin');
    expect(findCourierSlotForLogisticsSlot('16:00-18:00', shop)?.label).toBe('Après-midi');
  });

  it('libelle le créneau avec son créneau coursier couvrant', () => {
    const shop = makeShop();
    expect(formatLogisticsSlotOption('08:00-10:00', shop)).toBe('08h – 10h · Matin');
    expect(formatLogisticsSlotOption('18:00-20:00', shop)).toBeNull();
  });

  it('respecte un créneau coursier désactivé et un horaire personnalisé', () => {
    const shop = makeShop({
      courierSchedule: {
        activeDays: ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam'],
        slots: [
          { id: 's1', label: 'Soir', startTime: '17:00', endTime: '20:00', isActive: true },
          { id: 's2', label: 'Matin', startTime: '08:00', endTime: '12:00', isActive: false },
        ],
      },
    });
    expect(getAvailableLogisticsSlots(shop).map((s) => s.id)).toEqual(['16:00-18:00', '18:00-20:00']);
    expect(formatLogisticsSlotOption('18:00-20:00', shop)).toBe('18h – 20h · Soir');
  });

  it('ne propose aucun créneau si tous les créneaux coursiers sont en pause', () => {
    const shop = makeShop({
      courierSchedule: {
        activeDays: ['lun'],
        slots: [{ id: 's1', label: 'Matin', startTime: '08:00', endTime: '12:00', isActive: false }],
      },
    });
    expect(getAvailableLogisticsSlots(shop)).toEqual([]);
  });

  it('combine jour de tournée et créneau pour la disponibilité complète', () => {
    const shop = makeShop();
    // 2027-01-04 est un lundi (jour actif), 2027-01-03 un dimanche (inactif par défaut)
    expect(isLogisticsSlotAvailableOnDate('2027-01-04', '08:00-10:00', shop)).toBe(true);
    expect(isLogisticsSlotAvailableOnDate('2027-01-03', '08:00-10:00', shop)).toBe(false);
    expect(isLogisticsSlotAvailableOnDate('2027-01-04', '18:00-20:00', shop)).toBe(false);
  });
});
