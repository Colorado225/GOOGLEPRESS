import { describe, expect, it } from 'vitest';
import {
  describeExactPositionError,
  ExactPositionError,
  getExactPosition,
  type ExactPositionErrorCode,
} from '../../src/lib/exactPosition';

/**
 * Faux capteur de géolocalisation : rejoue un succès ou un refus du
 * téléphone, et capture les options réellement demandées au GPS.
 */
const fakeGeolocation = (behavior: {
  lat?: number;
  lng?: number;
  accuracy?: number;
  errorCode?: number;
  capture: { options?: PositionOptions; calls: number };
}): Geolocation =>
  ({
    getCurrentPosition: (
      success: PositionCallback,
      error: PositionErrorCallback | null,
      options?: PositionOptions,
    ) => {
      behavior.capture.options = options;
      behavior.capture.calls += 1;
      if (behavior.errorCode !== undefined) {
        error?.({
          code: behavior.errorCode,
          message: `fake error ${behavior.errorCode}`,
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        } as GeolocationPositionError);
        return;
      }
      success({
        coords: {
          latitude: behavior.lat ?? 5.3599,
          longitude: behavior.lng ?? -4.0083,
          accuracy: behavior.accuracy ?? 12,
        },
      } as GeolocationPosition);
    },
  }) as unknown as Geolocation;

const newCapture = () => ({ options: undefined, calls: 0 }) as {
  options?: PositionOptions;
  calls: number;
};

const expectErrorCode = async (
  promise: Promise<unknown>,
  code: ExactPositionErrorCode,
): Promise<ExactPositionError> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ExactPositionError);
    expect((error as ExactPositionError).code).toBe(code);
    return error as ExactPositionError;
  }
  throw new Error(`Attendu : rejet avec le code ${code}, mais la promesse a abouti.`);
};

describe('exactPosition — localisation exacte du téléphone', () => {
  it('résout la position GPS avec sa précision, en haute précision et sans cache', async () => {
    const capture = newCapture();
    const position = await getExactPosition({
      geolocation: fakeGeolocation({ lat: 5.359987, lng: -4.008312, accuracy: 12.6, capture }),
      isSecureContext: true,
    });

    expect(position).toEqual({ lat: 5.359987, lng: -4.008312, accuracyM: 13 });
    expect(capture.calls).toBe(1);
    expect(capture.options).toMatchObject({
      enableHighAccuracy: true,
      maximumAge: 0,
    });
    expect(capture.options?.timeout).toBeGreaterThan(0);
  });

  it('respecte le délai personnalisé demandé', async () => {
    const capture = newCapture();
    await getExactPosition({
      geolocation: fakeGeolocation({ capture }),
      isSecureContext: true,
      timeoutMs: 7_500,
    });
    expect(capture.options?.timeout).toBe(7_500);
  });

  it('omet la précision quand le capteur n’en fournit pas une exploitable', async () => {
    const capture = newCapture();
    const position = await getExactPosition({
      geolocation: fakeGeolocation({ accuracy: Number.NaN, capture }),
      isSecureContext: true,
    });
    expect(position.accuracyM).toBeUndefined();
  });

  it('traduit le refus de l’utilisateur en consigne de réglages', async () => {
    const capture = newCapture();
    const error = await expectErrorCode(
      getExactPosition({
        geolocation: fakeGeolocation({ errorCode: 1, capture }),
        isSecureContext: true,
      }),
      'denied',
    );
    expect(error.message).toContain('Autorisez la localisation');
  });

  it('distingue position indisponible et délai dépassé', async () => {
    const capture = newCapture();
    await expectErrorCode(
      getExactPosition({
        geolocation: fakeGeolocation({ errorCode: 2, capture }),
        isSecureContext: true,
      }),
      'unavailable',
    );
    await expectErrorCode(
      getExactPosition({
        geolocation: fakeGeolocation({ errorCode: 3, capture }),
        isSecureContext: true,
      }),
      'timeout',
    );
  });

  it('refuse hors contexte sécurisé sans interroger le GPS', async () => {
    const capture = newCapture();
    const error = await expectErrorCode(
      getExactPosition({
        geolocation: fakeGeolocation({ capture }),
        isSecureContext: false,
      }),
      'insecure',
    );
    expect(error.message).toContain('HTTPS');
    expect(capture.calls).toBe(0);
  });

  it('signale l’absence de géolocalisation sur l’appareil', async () => {
    await expectErrorCode(
      getExactPosition({ geolocation: null, isSecureContext: true }),
      'unsupported',
    );
    // Sans API ET sans HTTPS : c’est le contexte sécurisé qui bloque d’abord.
    await expectErrorCode(
      getExactPosition({ geolocation: null, isSecureContext: false }),
      'insecure',
    );
  });

  it('rejette des coordonnées inexploitables (0,0)', async () => {
    const capture = newCapture();
    await expectErrorCode(
      getExactPosition({
        geolocation: fakeGeolocation({ lat: 0, lng: 0, capture }),
        isSecureContext: true,
      }),
      'invalid',
    );
  });

  it('fournit un message français pour chaque code d’erreur', () => {
    const codes: ExactPositionErrorCode[] = [
      'unsupported',
      'insecure',
      'denied',
      'unavailable',
      'timeout',
      'invalid',
      'unknown',
    ];
    for (const code of codes) {
      const message = describeExactPositionError(code);
      expect(message.length).toBeGreaterThan(20);
      expect(message).toContain('adresse à la main');
    }
    expect(describeExactPositionError('timeout')).toContain('extérieur');
    expect(describeExactPositionError('insecure')).toContain('https://');
  });
});
