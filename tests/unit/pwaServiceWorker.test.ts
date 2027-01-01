import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

/**
 * Régression : `sw.js:1 Uncaught (in promise) TypeError: Failed to convert
 * value to 'Response'.`
 *
 * Chrome lève cette erreur quand la promesse passée à `event.respondWith()`
 * se résout en `undefined` — ce qui arrivait quand le réseau échouait et que
 * le repli cache (`caches.match(...)`) ne trouvait rien à servir. Le service
 * worker doit TOUJOURS résoudre vers une vraie `Response` : coquille en
 * cache, `Response.error()` pour les assets, ou page hors-ligne pour les
 * navigations.
 */

const SW_SOURCE = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://pressingpro.test';

type FetchBehavior = (input: any, init?: any) => Promise<Response>;

const keyOf = (input: any): string => (typeof input === 'string' ? input : input.url);

class FakeCache {
  readonly store = new Map<string, Response>();

  constructor(private readonly owner: FakeCaches) {}

  async add(input: any): Promise<void> {
    const key = keyOf(input);
    if (this.owner.shouldFailAdd?.(key)) {
      throw new TypeError(`Échec de mise en cache : ${key}`);
    }
    this.store.set(key, new Response(`cached:${key}`));
  }

  async addAll(inputs: readonly any[]): Promise<void> {
    for (const input of inputs) await this.add(input);
  }

  async put(request: any, response: Response): Promise<void> {
    this.store.set(keyOf(request), response);
  }

  async match(request: any): Promise<Response | undefined> {
    return this.store.get(keyOf(request));
  }
}

class FakeCaches {
  readonly stores = new Map<string, FakeCache>();
  shouldFailAdd: ((key: string) => boolean) | null = null;

  async open(name: string): Promise<FakeCache> {
    let cache = this.stores.get(name);
    if (!cache) {
      cache = new FakeCache(this);
      this.stores.set(name, cache);
    }
    return cache;
  }

  async keys(): Promise<string[]> {
    return [...this.stores.keys()];
  }

  async delete(name: string): Promise<boolean> {
    return this.stores.delete(name);
  }

  async match(request: any): Promise<Response | undefined> {
    for (const cache of this.stores.values()) {
      const hit = await cache.match(request);
      if (hit) return hit;
    }
    return undefined;
  }
}

interface Harness {
  caches: FakeCaches;
  setFetch: (behavior: FetchBehavior) => void;
  dispatchFetch: (request: any) => Promise<any>;
  dispatchInstall: () => Promise<void>;
}

const createHarness = (): Harness => {
  const listeners = new Map<string, (event: any) => void>();
  const caches = new FakeCaches();
  let fetchBehavior: FetchBehavior = async () => {
    throw new TypeError('Failed to fetch');
  };

  const sandbox: Record<string, unknown> = {};
  sandbox.self = sandbox;
  sandbox.location = { origin: ORIGIN };
  sandbox.addEventListener = (type: string, callback: (event: any) => void) => {
    listeners.set(type, callback);
  };
  sandbox.caches = caches;
  sandbox.fetch = (input: any, init?: any) => fetchBehavior(input, init);
  sandbox.Response = Response;
  sandbox.URL = URL;
  sandbox.console = console;

  vm.createContext(sandbox);
  vm.runInContext(SW_SOURCE, sandbox, { filename: 'sw.js' });

  const dispatchFetch = async (request: any): Promise<any> => {
    const handler = listeners.get('fetch');
    if (!handler) throw new Error('Gestionnaire fetch du service worker absent');
    let promised: Promise<any> | undefined;
    handler({
      request,
      respondWith: (value: any) => {
        promised = Promise.resolve(value);
      },
    });
    if (!promised) throw new Error('respondWith n’a jamais été appelé');
    return promised;
  };

  const dispatchInstall = async (): Promise<void> => {
    const handler = listeners.get('install');
    if (!handler) throw new Error('Gestionnaire install du service worker absent');
    let waited: Promise<unknown> | undefined;
    handler({
      waitUntil: (value: unknown) => {
        waited = Promise.resolve(value);
      },
    });
    await waited;
  };

  return {
    caches,
    setFetch: (behavior) => {
      fetchBehavior = behavior;
    },
    dispatchFetch,
    dispatchInstall,
  };
};

const offline = async (): Promise<Response> => {
  throw new TypeError('Failed to fetch');
};

describe('service worker — respondWith résout toujours vers une Response', () => {
  it('navigation hors ligne sans coquille en cache : page hors-ligne (503), jamais undefined', async () => {
    const harness = createHarness();
    harness.setFetch(offline);
    const response = await harness.dispatchFetch({
      method: 'GET',
      mode: 'navigate',
      url: `${ORIGIN}/reception`,
    });
    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(503);
    expect(await response.text()).toMatch(/hors ligne/i);
  });

  it('navigation hors ligne avec coquille en cache : la coquille est servie', async () => {
    const harness = createHarness();
    const cache = await harness.caches.open('pressingpro-test');
    await cache.put('/index.html', new Response('<html>coquille</html>', { status: 200 }));
    harness.setFetch(offline);
    const response = await harness.dispatchFetch({
      method: 'GET',
      mode: 'navigate',
      url: `${ORIGIN}/commandes`,
    });
    expect(response).toBeInstanceOf(Response);
    expect(await response.text()).toContain('coquille');
  });

  it('asset du build hors ligne sans cache : Response.error(), jamais de rejet', async () => {
    const harness = createHarness();
    harness.setFetch(offline);
    const response = await harness.dispatchFetch({
      method: 'GET',
      mode: 'same-origin',
      url: `${ORIGIN}/assets/app-abc123.js`,
    });
    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(0);
  });

  it('requête générique (manifeste) hors ligne sans cache : une Response, pas undefined', async () => {
    const harness = createHarness();
    harness.setFetch(offline);
    const response = await harness.dispatchFetch({
      method: 'GET',
      mode: 'same-origin',
      url: `${ORIGIN}/manifest.webmanifest`,
    });
    expect(response).toBeInstanceOf(Response);
  });

  it('police Google Fonts hors ligne sans cache : une Response, pas de rejet', async () => {
    const harness = createHarness();
    harness.setFetch(offline);
    const response = await harness.dispatchFetch({
      method: 'GET',
      mode: 'cors',
      url: 'https://fonts.googleapis.com/css2?family=DM+Sans',
    });
    expect(response).toBeInstanceOf(Response);
  });

  it('navigation en ligne : la réponse réseau est servie telle quelle', async () => {
    const harness = createHarness();
    harness.setFetch(async () => new Response('<html>réseau</html>', { status: 200 }));
    const response = await harness.dispatchFetch({
      method: 'GET',
      mode: 'navigate',
      url: `${ORIGIN}/atelier`,
    });
    expect(response).toBeInstanceOf(Response);
    expect(await response.text()).toContain('réseau');
  });

  it('install : un asset de coquille en échec n’empêche pas la mise en cache des autres', async () => {
    const harness = createHarness();
    harness.caches.shouldFailAdd = (key) => key.includes('icon-512.png') && !key.includes('maskable');
    await expect(harness.dispatchInstall()).resolves.toBeUndefined();
    const cached = await harness.caches.match('/index.html');
    expect(cached).toBeInstanceOf(Response);
  });
});
