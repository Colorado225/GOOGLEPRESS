import { describe, expect, it } from 'vitest';
import {
  appendExactPositionToAddress,
  DEFAULT_DELIVERY_GPS_SETTINGS,
  estimateArrival,
  formatDistanceKm,
  formatEtaWindow,
  formatCoordinates,
  formatPositionAge,
  getPositionAgeMinutes,
  haversineKm,
  isPositionFresh,
  isValidLatLng,
  normalizeDeliveryGpsSettings,
  normalizePickupLocation,
  normalizeGeoPoint,
} from '../../src/lib/geo';
import type { GeoPoint } from '../../src/types';

const NOW = new Date('2026-10-28T10:00:00.000Z');

const point = (overrides: Partial<GeoPoint> = {}): GeoPoint => ({
  lat: 5.36,
  lng: -4.0083,
  accuracyM: 12,
  source: 'device',
  recordedAt: '2026-10-28T09:59:30.000Z',
  ...overrides,
});

const destination = (overrides: Partial<GeoPoint> = {}): GeoPoint => ({
  lat: 5.37,
  lng: -4.0083,
  source: 'manual',
  recordedAt: '2026-10-27T08:00:00.000Z',
  ...overrides,
});

describe('geo — réglages', () => {
  it('applique des valeurs par défaut raisonnables', () => {
    expect(normalizeDeliveryGpsSettings(undefined)).toEqual(DEFAULT_DELIVERY_GPS_SETTINGS);
    expect(DEFAULT_DELIVERY_GPS_SETTINGS.trackPositions).toBe(false);
  });

  it('borne les réglages hors plage sans planter', () => {
    expect(
      normalizeDeliveryGpsSettings({ avgSpeedKmh: 2, detourFactor: 9, maxAgeSeconds: 5, enabled: false })
    ).toMatchObject({ avgSpeedKmh: 5, detourFactor: 2.5, maxAgeSeconds: 30, enabled: false });
    expect(normalizeDeliveryGpsSettings({ avgSpeedKmh: 200 }).avgSpeedKmh).toBe(60);
    expect(normalizeDeliveryGpsSettings({ trackPositions: 'oui' as unknown as boolean })).toMatchObject({
      trackPositions: false,
    });
  });
});

describe('geo — points', () => {
  it('rejette les coordonnées impossibles, dont 0,0', () => {
    expect(isValidLatLng(5.36, -4.0)).toBe(true);
    expect(isValidLatLng(0, 0)).toBe(false);
    expect(isValidLatLng(91, 0)).toBe(false);
    expect(isValidLatLng(-181, 0)).toBe(false);
    expect(isValidLatLng(Number.NaN, 1)).toBe(false);
    expect(isValidLatLng('5' as unknown as number, 1)).toBe(false);
  });

  it('relit un point stocké et écarte les données douteuses', () => {
    expect(normalizeGeoPoint(point())).toMatchObject({ lat: 5.36, lng: -4.0083, source: 'device' });
    expect(normalizeGeoPoint({ ...point(), recordedAt: '' })).toBeUndefined();
    expect(normalizeGeoPoint({ ...point(), recordedAt: 'invalide' })).toBeUndefined();
    expect(normalizeGeoPoint({ lat: 0, lng: 0, recordedAt: NOW.toISOString() })).toBeUndefined();
    expect(normalizeGeoPoint(null)).toBeUndefined();

    const manual = normalizeGeoPoint({
      lat: 5.4,
      lng: -4.1,
      accuracyM: -5,
      source: 'autre',
      recordedAt: NOW.toISOString(),
    });
    expect(manual).toMatchObject({ source: 'manual' });
    expect(manual?.accuracyM).toBeUndefined();
  });
});

describe('geo — distance et fraîcheur', () => {
  it('calcule une distance à vol d’oiseau cohérente', () => {
    expect(haversineKm(point(), point())).toBeCloseTo(0, 5);
    // 0,01° de latitude ≈ 1,11 km.
    expect(haversineKm({ lat: 5.36, lng: -4.0083 }, { lat: 5.37, lng: -4.0083 })).toBeCloseTo(1.111, 2);
  });

  it('distingue une position fraîche d’une position périmée', () => {
    expect(isPositionFresh(point(), NOW, 180)).toBe(true);
    expect(isPositionFresh(point({ recordedAt: '2026-10-28T09:50:00.000Z' }), NOW, 180)).toBe(false);
    expect(isPositionFresh(point({ recordedAt: '2026-10-28T10:05:00.000Z' }), NOW, 180)).toBe(false);
    expect(isPositionFresh(point({ recordedAt: 'n’importe quoi' }), NOW, 180)).toBe(false);
    expect(getPositionAgeMinutes(point(), NOW)).toBe(1);
  });

  it('formate distance, fourchette et âge', () => {
    expect(formatDistanceKm(0.85)).toBe('850 m');
    expect(formatDistanceKm(3.42)).toBe('3,4 km');
    expect(formatDistanceKm(Number.NaN)).toBe('—');
    expect(formatEtaWindow('2026-10-28T10:20:00.000Z', '2026-10-28T10:45:00.000Z')).toMatch(
      /^\d{2} h \d{2} – \d{2} h \d{2}$/
    );
    expect(formatPositionAge(point(), NOW)).toBe('il y a 30 s');
    expect(formatPositionAge(point({ recordedAt: '2026-10-28T09:55:00.000Z' }), NOW)).toBe('il y a 5 min');
  });
});

describe('geo — heure d’arrivée estimée', () => {
  it('estime une fourchette à partir de la distance et de la vitesse', () => {
    const estimate = estimateArrival({
      position: point(),
      destination: destination(),
      now: NOW,
      settings: DEFAULT_DELIVERY_GPS_SETTINGS,
    });

    expect(estimate).not.toBeNull();
    // 1,111 km × 1,3 de détour = 1,44 km ; à 18 km/h ≈ 4,8 min → 5 min.
    expect(estimate?.distanceKm).toBeCloseTo(1.444, 2);
    expect(estimate?.delayMinutes).toBe(5);
    // Marge de 10 min avant, mais jamais dans le passé : au plus tôt maintenant + 1 min.
    expect(estimate?.earliest).toBe('2026-10-28T10:01:00.000Z');
    expect(estimate?.latest).toBe('2026-10-28T10:20:00.000Z');
    expect(estimate?.approximate).toBe(false);
  });

  it('ajoute les arrêts restants du coursier', () => {
    const estimate = estimateArrival({
      position: point(),
      destination: destination(),
      now: NOW,
      settings: DEFAULT_DELIVERY_GPS_SETTINGS,
      remainingStops: 3,
    });
    expect(estimate?.remainingStops).toBe(3);
    expect(estimate?.delayMinutes).toBe(29); // 5 min de route + 3 × 8 min
  });

  it('n’annonce aucune heure sur une position périmée ou des coordonnées invalides', () => {
    expect(
      estimateArrival({
        position: point({ recordedAt: '2026-10-28T09:40:00.000Z' }),
        destination: destination(),
        now: NOW,
        settings: DEFAULT_DELIVERY_GPS_SETTINGS,
      })
    ).toBeNull();

    expect(
      estimateArrival({
        position: point({ lat: 0, lng: 0 }),
        destination: destination(),
        now: NOW,
        settings: DEFAULT_DELIVERY_GPS_SETTINGS,
      })
    ).toBeNull();
  });

  it('élargit la fourchette quand la position est imprécise', () => {
    const estimate = estimateArrival({
      position: point({ accuracyM: 400 }),
      destination: destination(),
      now: NOW,
      settings: DEFAULT_DELIVERY_GPS_SETTINGS,
    });
    expect(estimate?.approximate).toBe(true);
    expect(estimate?.earliest).toBe('2026-10-28T10:01:00.000Z');
    expect(estimate?.latest).toBe('2026-10-28T10:30:00.000Z');
  });
});

describe('geo — coordonnées GPS pour champ adresse', () => {
  it('formate les coordonnées à 6 décimales, recopiables dans une application de cartes', () => {
    expect(formatCoordinates(5.3599, -4.0083)).toBe('5.359900, -4.008300');
    expect(formatCoordinates(-0.1234567, 2)).toBe('-0.123457, 2.000000');
  });

  it('remplit un champ vide avec la seule position GPS', () => {
    expect(appendExactPositionToAddress('', 5.3599, -4.0083)).toBe(
      'Position GPS : 5.359900, -4.008300',
    );
    expect(appendExactPositionToAddress('   ', 5.3599, -4.0083)).toBe(
      'Position GPS : 5.359900, -4.008300',
    );
  });

  it('conserve le texte saisi et ajoute les coordonnées à la fin', () => {
    expect(appendExactPositionToAddress('Rue des Jardins, Cocody', 5.3599, -4.0083)).toBe(
      'Rue des Jardins, Cocody — Position GPS : 5.359900, -4.008300',
    );
  });

  it('est idempotent : un second ajout ne duplique pas les coordonnées', () => {
    const once = appendExactPositionToAddress('Rue des Jardins', 5.3599, -4.0083);
    expect(appendExactPositionToAddress(once, 5.3599, -4.0083)).toBe(once);
  });

  it('ignore des coordonnées invalides et rend l’adresse inchangée', () => {
    expect(appendExactPositionToAddress('Rue des Jardins', 0, 0)).toBe('Rue des Jardins');
    expect(appendExactPositionToAddress('', Number.NaN, -4)).toBe('');
    expect(appendExactPositionToAddress('Rue des Jardins', 91, -4)).toBe('Rue des Jardins');
  });
});

describe('geo — normalizePickupLocation', () => {
  const valid = {
    latitude: 5.359987,
    longitude: -4.008312,
    accuracyM: 12,
    source: 'device',
    capturedAt: '2027-01-01T10:00:00.000Z',
  };

  it('accepte un relevé GPS complet et le rend tel quel', () => {
    expect(normalizePickupLocation(valid)).toEqual(valid);
  });

  it('accepte une précision absente (null) sans inventer de valeur', () => {
    expect(normalizePickupLocation({ ...valid, accuracyM: null })?.accuracyM).toBeNull();
    expect(normalizePickupLocation({ ...valid, accuracyM: -3 })?.accuracyM).toBeNull();
    expect(normalizePickupLocation({ ...valid, accuracyM: Number.NaN })?.accuracyM).toBeNull();
  });

  it('accepte la source manuelle', () => {
    expect(normalizePickupLocation({ ...valid, source: 'manual' })?.source).toBe('manual');
  });

  it('rejette les entrées inexploitables', () => {
    expect(normalizePickupLocation(null)).toBeNull();
    expect(normalizePickupLocation(undefined)).toBeNull();
    expect(normalizePickupLocation('5.36,-4.00')).toBeNull();
    expect(normalizePickupLocation({ ...valid, latitude: 91 })).toBeNull();
    expect(normalizePickupLocation({ ...valid, longitude: -181 })).toBeNull();
    expect(normalizePickupLocation({ ...valid, latitude: 0, longitude: 0 })).toBeNull();
    expect(normalizePickupLocation({ ...valid, latitude: '5.36' })).toBeNull();
    expect(normalizePickupLocation({ ...valid, source: 'gps' })).toBeNull();
    expect(normalizePickupLocation({ ...valid, capturedAt: 'pas-une-date' })).toBeNull();
    expect(normalizePickupLocation({ ...valid, capturedAt: '' })).toBeNull();
  });
});
