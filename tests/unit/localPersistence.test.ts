import { describe, expect, it, vi } from 'vitest';
import {
  createLocalId,
  estimateStorageUsage,
  formatBytesFr,
  hasPersistedValue,
  isQuotaExceededError,
  loadPersistedState,
  loadPersistedString,
  parseTicketNumber,
  persistState,
  persistString,
  removePersistedValue,
  STORAGE_WRITE_ERROR_EVENT,
  type JsonStorage,
} from '../../src/lib/localPersistence';

class MemoryStorage implements JsonStorage {
  readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null;
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe('localPersistence', () => {
  it('extrait le numéro final d’un ticket', () => {
    expect(parseTicketNumber('#TK-2854')).toBe(2854);
    expect(parseTicketNumber('TK-0007 ')).toBe(7);
    expect(parseTicketNumber('sans-numero')).toBe(0);
  });

  it('écrit puis relit un JSON persisté', () => {
    const storage = new MemoryStorage();
    expect(persistState('cle', [{ id: 1 }], storage)).toBe(true);
    expect(loadPersistedState('cle', [], storage)).toEqual([{ id: 1 }]);
    expect(loadPersistedState('absente', ['repli'], storage)).toEqual(['repli']);
  });

  it('retombe sur la valeur initiale et sauvegarde le brut si le JSON local est corrompu', () => {
    const storage = new MemoryStorage();
    storage.setItem('cle', '{json-invalide');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(loadPersistedState('cle', ['repli'], storage)).toEqual(['repli']);
    expect(storage.getItem('cle__corrupt_backup')).toBe('{json-invalide');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('signale une écriture refusée sans lever d’exception', () => {
    const storage: JsonStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('Quota simulé');
      },
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(persistState('cle', { ok: true }, storage)).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('lit et écrit les valeurs textuelles simples par la même frontière', () => {
    const storage = new MemoryStorage();

    expect(hasPersistedValue('compteur', storage)).toBe(false);
    expect(persistString('compteur', '42', storage)).toBe(true);
    expect(hasPersistedValue('compteur', storage)).toBe(true);
    expect(loadPersistedString('compteur', storage)).toBe('42');
  });

  it('génère un identifiant local déterministe pour les tests', () => {
    expect(createLocalId('ord', 1761667200000, 0.123456789)).toMatch(/^ord-1761667200000-[a-z0-9]+$/);
  });

  it('génère des identifiants distincts sans injection de hasard faible', () => {
    const first = createLocalId('ord', 1761667200000);
    const second = createLocalId('ord', 1761667200000);

    expect(first).toMatch(/^ord-1761667200000-[a-z0-9]+$/);
    expect(second).not.toBe(first);
  });

  it('supprime une clé persistée de façon sûre', () => {
    const storage = new MemoryStorage();
    persistString('cle-temp', 'valeur', storage);
    expect(removePersistedValue('cle-temp', storage)).toBe(true);
    expect(hasPersistedValue('cle-temp', storage)).toBe(false);
  });

  it('détecte les erreurs de dépassement de quota navigateur', () => {
    expect(isQuotaExceededError({ name: 'QuotaExceededError' })).toBe(true);
    expect(isQuotaExceededError({ code: 22 })).toBe(true);
    expect(isQuotaExceededError({ message: 'Quota simulé dépassé' })).toBe(true);
    expect(isQuotaExceededError({ name: 'TypeError', message: 'other' })).toBe(false);
  });

  it('estime le volume stocké et formate la taille en français', () => {
    const storage = new MemoryStorage();
    persistString('petite', 'abc', storage);
    persistString('grande', 'x'.repeat(500), storage);

    const usage = estimateStorageUsage(storage, 10_000);
    expect(usage.keyCount).toBe(2);
    expect(usage.usedBytes).toBe(('petite'.length + 3 + 'grande'.length + 500) * 2);
    expect(usage.largestKeys[0]?.key).toBe('grande');
    expect(usage.percentUsed).toBeGreaterThan(0);

    expect(formatBytesFr(512)).toBe('512 o');
    expect(formatBytesFr(2048)).toBe('2,0 Ko');
    expect(formatBytesFr(2 * 1024 * 1024)).toBe('2,00 Mo');
  });

  it('émet un événement global lorsqu’une écriture échoue dans le navigateur', () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    const storage: JsonStorage = {
      getItem: () => null,
      setItem: () => {
        const error = new Error('Quota exceeded');
        error.name = 'QuotaExceededError';
        throw error;
      },
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(persistState('orders', [{ id: '1' }], storage)).toBe(false);
    expect(dispatchEvent).toHaveBeenCalledOnce();
    const emitted = dispatchEvent.mock.calls[0]?.[0] as CustomEvent;
    expect(emitted.type).toBe(STORAGE_WRITE_ERROR_EVENT);
    expect(emitted.detail.isQuotaError).toBe(true);

    warn.mockRestore();
    vi.unstubAllGlobals();
  });
});
