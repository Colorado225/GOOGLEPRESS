/* PressingPro CI — Service Worker PWA (manuel, sans dépendance)
 *
 * Stratégies :
 *  - Navigations : réseau d'abord, repli sur la coquille en cache (hors ligne).
 *  - Assets hachés du build (/assets/, images, icônes) : cache d'abord
 *    (noms immuables grâce au hachage Vite), remplissage au premier passage.
 *  - Polices Google Fonts : cache d'abord après le premier chargement.
 *  - Modules du serveur de dev Vite (/src/, /@…, node_modules) : jamais interceptés.
 *
 * Invariant : la promesse passée à `event.respondWith()` doit TOUJOURS se
 * résoudre vers une `Response`. Sinon Chrome lève
 * « TypeError: Failed to convert value to 'Response' » — c'est ce qui
 * arrivait quand le réseau échouait sans rien en cache (`caches.match`
 * résout alors `undefined`). Chaque branche retombe donc sur une vraie
 * Response : coquille en cache, page hors-ligne (navigations) ou
 * `Response.error()` (assets/polices/manifeste).
 *
 * Incrémenter VERSION à chaque évolution de ce fichier pour purger l'ancien cache.
 */
const VERSION = 'pressingpro-v5';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

async function precache(cache) {
  try {
    await cache.addAll(APP_SHELL);
  } catch {
    // Un seul asset en échec (404, réseau coupé…) ne doit pas empêcher
    // la mise en cache du reste de la coquille, dont /index.html.
    await Promise.allSettled(APP_SHELL.map((url) => cache.add(url)));
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then(precache));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)))),
  );
});

function isCacheableResponse(response) {
  return Boolean(response && response.ok && (response.type === 'basic' || response.type === 'cors'));
}

function storeInCache(request, response) {
  if (!isCacheableResponse(response)) return;
  const copy = response.clone();
  caches
    .open(VERSION)
    .then((cache) => cache.put(request, copy))
    .catch(() => {
      // Quota plein, réponse non stockable… : jamais bloquant pour la requête.
    });
}

/**
 * Filet de sécurité : transforme toute résolution non-Response (ou tout
 * rejet) en vraie Response via le repli fourni. Garantit l'invariant
 * « respondWith résout toujours vers une Response ».
 */
async function asResponse(promise, fallback) {
  try {
    const response = await promise;
    return response instanceof Response ? response : await fallback();
  } catch {
    return fallback();
  }
}

function offlineNavigationResponse() {
  return new Response(
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>Hors ligne — PressingPro CI</title></head>' +
      '<body style="font-family:system-ui,sans-serif;padding:2rem;text-align:center">' +
      '<h1>Vous êtes hors ligne</h1>' +
      '<p>La connexion réseau est indisponible et l’application n’est pas en cache sur cet appareil. ' +
      'Vérifiez votre connexion puis rechargez la page.</p></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}

async function navigationFallback() {
  try {
    const cached = (await caches.match('/index.html')) || (await caches.match('/'));
    if (cached) return cached;
  } catch {
    // Cache indisponible : on tente le réseau ci-dessous.
  }
  try {
    const fresh = await fetch('/index.html');
    if (fresh && fresh.ok) return fresh;
  } catch {
    // Toujours hors ligne : page de repli ci-dessous.
  }
  return offlineNavigationResponse();
}

async function cacheFirst(request) {
  const cached = await caches.match(request).catch(() => undefined);
  if (cached) return cached;
  const response = await fetch(request);
  storeInCache(request, response);
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Polices externes : cache d'abord (servies avec CORS par Google Fonts).
  // Hors ligne sans cache : Response.error() plutôt qu'un rejet.
  if (url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com') {
    event.respondWith(asResponse(cacheFirst(request), () => Response.error()));
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Serveur de dev Vite : modules sources et HMR passent toujours par le réseau
  if (url.pathname.startsWith('/src/') || url.pathname.startsWith('/@') || url.pathname.includes('node_modules')) {
    return;
  }

  // Navigations : réseau d'abord, coquille en cache si hors ligne ;
  // jamais `undefined` (anciennement : `caches.match` pouvait résoudre
  // `undefined` → « Failed to convert value to 'Response' »).
  if (request.mode === 'navigate') {
    event.respondWith(asResponse(fetch(request), navigationFallback));
    return;
  }

  // Assets du build et images : cache d'abord
  if (url.pathname.startsWith('/assets/') || /\.(?:png|jpe?g|webp|svg|ico|woff2?)$/.test(url.pathname)) {
    event.respondWith(asResponse(cacheFirst(request), () => Response.error()));
    return;
  }

  // Le reste (manifeste…) : réseau d'abord, repli cache, sinon Response.error()
  event.respondWith(
    asResponse(
      fetch(request).then((response) => {
        storeInCache(request, response);
        return response;
      }),
      async () => (await caches.match(request).catch(() => undefined)) || Response.error(),
    ),
  );
});

/* Notifications push (demandes de ramassage en ligne). Le texte reçu est
 * générique : le détail se lit dans l'application. */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'PressingPro', {
      body: data.body || '',
      tag: data.tag || 'pressingpro',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: data.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          await client.focus();
          return;
        }
      }
      await self.clients.openWindow(target);
    })()
  );
});
