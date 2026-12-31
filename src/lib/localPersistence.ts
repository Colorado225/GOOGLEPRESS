/**
 * Petite frontière de persistance locale.
 *
 * Ces helpers vivaient dans AppContext. Les extraire ne remplace pas encore
 * les repositories Supabase, mais cela isole l'accès au localStorage, le rend
 * testable et prépare une décomposition du contexte par domaine.
 */

export const TICKET_COUNTER_STORAGE_KEY = 'pressingpro_next_ticket_number';
export const STORAGE_WRITE_ERROR_EVENT = 'pressingpro:storage-write-error';
export const STORAGE_QUOTA_BYTES = 5 * 1024 * 1024;
const CORRUPT_BACKUP_SUFFIX = '__corrupt_backup';

export interface JsonStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
}

export interface StorageWriteErrorDetail {
  key: string;
  isQuotaError: boolean;
  message: string;
  estimatedBytesUsed: number;
  occurredAt: string;
}

export interface StorageUsageKeyStat {
  key: string;
  bytes: number;
}

export interface StorageUsageEstimate {
  usedBytes: number;
  quotaBytes: number;
  keyCount: number;
  percentUsed: number;
  largestKeys: StorageUsageKeyStat[];
}

function getBrowserStorage(storage?: JsonStorage): JsonStorage | null {
  if (storage) return storage;
  return typeof localStorage === 'undefined' ? null : localStorage;
}

function utf16ByteLength(text: string): number {
  // Les navigateurs mesurent généralement le quota localStorage en octets UTF-16.
  return text.length * 2;
}

/** Indique si l'erreur correspond à un dépassement de quota navigateur. */
export function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; code?: unknown; message?: unknown };
  if (
    candidate.name === 'QuotaExceededError' ||
    candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    candidate.code === 22 ||
    candidate.code === 1014
  ) {
    return true;
  }
  return (
    typeof candidate.message === 'string' &&
    /quota|storage.{0,20}(full|exceeded)/i.test(candidate.message)
  );
}

/** Estime l'espace consommé dans le stockage local (en octets UTF-16). */
export function estimateStorageUsage(
  storage?: JsonStorage,
  quotaBytes = STORAGE_QUOTA_BYTES
): StorageUsageEstimate {
  const target = getBrowserStorage(storage);
  if (
    !target ||
    typeof target.length !== 'number' ||
    typeof target.key !== 'function'
  ) {
    return { usedBytes: 0, quotaBytes, keyCount: 0, percentUsed: 0, largestKeys: [] };
  }

  let usedBytes = 0;
  const stats: StorageUsageKeyStat[] = [];
  try {
    for (let i = 0; i < target.length; i += 1) {
      const key = target.key(i);
      if (key === null) continue;
      const value = target.getItem(key) ?? '';
      const bytes = utf16ByteLength(key) + utf16ByteLength(value);
      usedBytes += bytes;
      stats.push({ key, bytes });
    }
  } catch (error) {
    console.warn('LocalStorage usage estimate error', error);
  }

  stats.sort((a, b) => b.bytes - a.bytes);
  const safeQuota = quotaBytes > 0 ? quotaBytes : STORAGE_QUOTA_BYTES;
  const percentUsed = Math.min(100, Math.round((usedBytes / safeQuota) * 100));
  return {
    usedBytes,
    quotaBytes: safeQuota,
    keyCount: stats.length,
    percentUsed,
    largestKeys: stats.slice(0, 5),
  };
}

/** Formate un volume d'octets en français (o, Ko, Mo). */
export function formatBytesFr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  if (bytes < 1024) return `${Math.round(bytes)} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0).replace('.', ',')} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} Mo`;
}

function emitStorageWriteError(key: string, error: unknown, storage?: JsonStorage): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  if (typeof CustomEvent !== 'function') return;

  const isQuotaError = isQuotaExceededError(error);
  const usage = estimateStorageUsage(storage);
  const message = isQuotaError
    ? 'Espace de stockage local saturé. Exportez une sauvegarde et libérez de la place pour ne perdre aucune commande.'
    : 'Impossible d’enregistrer les données localement sur cet appareil.';
  const detail: StorageWriteErrorDetail = {
    key,
    isQuotaError,
    message,
    estimatedBytesUsed: usage.usedBytes,
    occurredAt: new Date().toISOString(),
  };
  window.dispatchEvent(new CustomEvent<StorageWriteErrorDetail>(STORAGE_WRITE_ERROR_EVENT, { detail }));
}

function backupCorruptRawValue(key: string, raw: string, target: JsonStorage): void {
  if (key.endsWith(CORRUPT_BACKUP_SUFFIX)) return;
  try {
    target.setItem(`${key}${CORRUPT_BACKUP_SUFFIX}`, raw);
  } catch {
    // Best-effort : si le stockage est plein, ne bloque jamais le repli applicatif.
  }
}

/** Extrait le numéro d'un libellé de ticket ("#TK-2854" → 2854), 0 si illisible. */
export function parseTicketNumber(ticketNumber: string): number {
  const match = ticketNumber.match(/(\d+)\s*$/);
  return match ? parseInt(match[1], 10) : 0;
}

/** Chargement JSON avec repli explicite et sauvegarde brute si la valeur est corrompue. */
export function loadPersistedState<T>(
  key: string,
  fallback: T,
  storage?: JsonStorage
): T {
  const target = getBrowserStorage(storage);
  if (!target) return fallback;

  let saved: string | null = null;
  try {
    saved = target.getItem(key);
    if (saved) return JSON.parse(saved) as T;
  } catch (error) {
    if (saved) {
      backupCorruptRawValue(key, saved, target);
    }
    console.warn('LocalStorage load error', error);
  }
  return fallback;
}

/** Écriture JSON best-effort. Retourne false et notifie l'interface si le navigateur refuse l'écriture. */
export function persistState(
  key: string,
  value: unknown,
  storage?: JsonStorage
): boolean {
  const target = getBrowserStorage(storage);
  if (!target) return false;

  try {
    target.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn('LocalStorage save error', error);
    emitStorageWriteError(key, error, target);
    return false;
  }
}

/** Supprime une clé persistée de manière sûre. */
export function removePersistedValue(key: string, storage?: JsonStorage): boolean {
  const target = getBrowserStorage(storage);
  if (!target || typeof target.removeItem !== 'function') return false;

  try {
    target.removeItem(key);
    return true;
  } catch (error) {
    console.warn('LocalStorage remove error', error);
    return false;
  }
}

/** Indique si une clé existe, sans interpréter son contenu. */
export function hasPersistedValue(key: string, storage?: JsonStorage): boolean {
  const target = getBrowserStorage(storage);
  if (!target) return false;

  try {
    return target.getItem(key) !== null;
  } catch (error) {
    console.warn('LocalStorage load error', error);
    return false;
  }
}

/** Lit une valeur textuelle simple (par exemple un compteur), sans JSON. */
export function loadPersistedString(
  key: string,
  storage?: JsonStorage
): string | null {
  const target = getBrowserStorage(storage);
  if (!target) return null;

  try {
    return target.getItem(key);
  } catch (error) {
    console.warn('LocalStorage load error', error);
    return null;
  }
}

/** Écrit une valeur textuelle simple. Retourne false et notifie l'interface en cas de refus. */
export function persistString(
  key: string,
  value: string,
  storage?: JsonStorage
): boolean {
  const target = getBrowserStorage(storage);
  if (!target) return false;

  try {
    target.setItem(key, value);
    return true;
  } catch (error) {
    console.warn('LocalStorage save error', error);
    emitStorageWriteError(key, error, target);
    return false;
  }
}

let localIdFallbackCounter = 0;

function createRandomIdSuffix(): string {
  const cryptoObject = globalThis.crypto;
  if (typeof cryptoObject?.randomUUID === 'function') {
    return cryptoObject.randomUUID().replace(/-/g, '').slice(0, 12);
  }
  if (typeof cryptoObject?.getRandomValues === 'function') {
    const bytes = new Uint8Array(new ArrayBuffer(6));
    cryptoObject.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  // Repli pour les environnements de test très anciens : l'horodatage passé
  // à createLocalId et ce compteur monotone évitent les collisions dans la
  // même session sans recourir à Math.random.
  localIdFallbackCounter += 1;
  return `fallback${localIdFallbackCounter.toString(36)}`;
}

/**
 * Identifiant temporaire local. Les entités persistées côté serveur doivent
 * utiliser les UUID PostgreSQL ; cet identifiant ne constitue jamais une
 * preuve d'autorisation. Le troisième paramètre reste injectable uniquement
 * pour les tests déterministes historiques.
 */
export function createLocalId(
  prefix: string,
  now = Date.now(),
  random?: number
): string {
  const suffix =
    random === undefined
      ? createRandomIdSuffix()
      : random.toString(36).slice(2, 6);
  return `${prefix}-${now}-${suffix}`;
}
