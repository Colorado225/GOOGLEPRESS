import { isValidLatLng } from './geo';

/**
 * Position exacte du téléphone via le GPS intégré des smartphones
 * (`navigator.geolocation`, haute précision, aucune position en cache).
 *
 * Sert à remplir automatiquement le champ « Adresse de ramassage » de
 * l’espace client : le navigateur demande l’autorisation de localisation
 * au premier usage, le coursier reçoit ensuite l’adresse texte complétée
 * des coordonnées GPS. Aucune coordonnée n’est transmise à un tiers :
 * la position ne quitte le téléphone que dans la demande envoyée au pressing.
 */

export interface ExactPosition {
  lat: number;
  lng: number;
  /** Rayon de confiance annoncé par le capteur, en mètres (si fourni). */
  accuracyM?: number;
}

export type ExactPositionErrorCode =
  | 'unsupported'
  | 'insecure'
  | 'denied'
  | 'unavailable'
  | 'timeout'
  | 'invalid'
  | 'unknown';

/** Message clair et actionnable pour chaque motif d’échec de localisation. */
export const describeExactPositionError = (code: ExactPositionErrorCode): string => {
  switch (code) {
    case 'unsupported':
      return 'La géolocalisation n’est pas disponible sur cet appareil ou ce navigateur. Saisissez votre adresse à la main ci-dessus.';
    case 'insecure':
      return 'La position exacte du téléphone nécessite une connexion sécurisée (HTTPS). Ouvrez cette page via son adresse en https://, ou saisissez votre adresse à la main.';
    case 'denied':
      return 'Position refusée. Autorisez la localisation dans les réglages du téléphone ou du navigateur (paramètres du site), puis réessayez — ou saisissez votre adresse à la main.';
    case 'unavailable':
      return 'Position indisponible pour le moment (GPS ou réseau). Réessayez à l’extérieur, ou saisissez votre adresse à la main.';
    case 'timeout':
      return 'Délai dépassé pour obtenir une position exacte. Réessayez, de préférence à l’extérieur, ou saisissez votre adresse à la main.';
    case 'invalid':
      return 'La position reçue est inexploitable. Réessayez ou saisissez votre adresse à la main.';
    case 'unknown':
      return 'Impossible d’obtenir votre position exacte. Réessayez ou saisissez votre adresse à la main.';
  }
};

export class ExactPositionError extends Error {
  readonly code: ExactPositionErrorCode;

  constructor(code: ExactPositionErrorCode) {
    super(describeExactPositionError(code));
    this.name = 'ExactPositionError';
    this.code = code;
  }
}

export interface GetExactPositionOptions {
  /** Injection pour les tests ; par défaut `navigator.geolocation`. */
  geolocation?: Geolocation | null;
  /** Injection pour les tests ; par défaut `window.isSecureContext`. */
  isSecureContext?: boolean;
  /** Délai maximal d’attente du fix GPS, en ms (défaut 20 s). */
  timeoutMs?: number;
}

const defaultGeolocation = (): Geolocation | null =>
  typeof navigator === 'undefined' ? null : (navigator.geolocation ?? null);

const defaultSecureContext = (): boolean =>
  typeof window === 'undefined' ? true : window.isSecureContext;

/**
 * Obtient la position exacte actuelle du téléphone.
 * `maximumAge: 0` interdit toute position en cache : le GPS recalcule un fix.
 * Rejette toujours avec une `ExactPositionError` documentée en français.
 */
export const getExactPosition = (
  options: GetExactPositionOptions = {},
): Promise<ExactPosition> => {
  const geolocation =
    options.geolocation !== undefined ? options.geolocation : defaultGeolocation();
  const secure = options.isSecureContext ?? defaultSecureContext();

  return new Promise<ExactPosition>((resolve, reject) => {
    if (!geolocation) {
      reject(new ExactPositionError(secure ? 'unsupported' : 'insecure'));
      return;
    }
    if (!secure) {
      reject(new ExactPositionError('insecure'));
      return;
    }

    geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        if (!isValidLatLng(lat, lng)) {
          reject(new ExactPositionError('invalid'));
          return;
        }
        const rawAccuracy = position.coords.accuracy;
        resolve({
          lat,
          lng,
          accuracyM:
            typeof rawAccuracy === 'number' &&
            Number.isFinite(rawAccuracy) &&
            rawAccuracy >= 0
              ? Math.round(rawAccuracy)
              : undefined,
        });
      },
      (geoError) => {
        const code = geoError?.code;
        reject(
          new ExactPositionError(
            code === 1
              ? 'denied'
              : code === 2
                ? 'unavailable'
                : code === 3
                  ? 'timeout'
                  : 'unknown',
          ),
        );
      },
      {
        enableHighAccuracy: true,
        timeout: options.timeoutMs ?? 20_000,
        maximumAge: 0,
      },
    );
  });
};
