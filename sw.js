/* NETZAR service worker
 * Offline-first Cache API implementation.
 * Kept dependency-free so installation does not require a CDN or a module loader.
 */
'use strict';

const CACHE_PREFIX = 'netzar-';
const CACHE_VERSION = 'v4';
const APP_CACHE = `${CACHE_PREFIX}app-${CACHE_VERSION}`;
const PAGE_CACHE = `${CACHE_PREFIX}pages-${CACHE_VERSION}`;
const ASSET_CACHE = `${CACHE_PREFIX}assets-${CACHE_VERSION}`;
const IMAGE_CACHE = `${CACHE_PREFIX}images-${CACHE_VERSION}`;

// These files are present in the supplied NETZAR project ZIP.
const CORE_FILES = [
  './',
  './front(3).html',
  './front (3).html',
  './front.html',
  './netzar_player.html',
  './netzar_player.js',
  './yellow.html',
  './red.html',
  './netzar_homepage.html',
  './netzar_page_two.html',
  './blue.html',
  './green.html',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './sw.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    // Cache each file separately: one missing optional page must not break install.
    await Promise.all(CORE_FILES.map(async (path) => {
      try {
        const request = new Request(new URL(path, self.registration.scope), { cache: 'reload' });
        const response = await fetch(request);
        if (response.ok && response.type !== 'opaque') {
          await cache.put(request, response);
        }
      } catch (error) {
        // A missing optional page or temporary network failure should not abort install.
        console.warn('[NETZAR SW] Could not precache:', path, error);
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([APP_CACHE, PAGE_CACHE, ASSET_CACHE, IMAGE_CACHE]);
    const names = await caches.keys();
    await Promise.all(names.map((name) => {
      if (name.startsWith(CACHE_PREFIX) && !keep.has(name)) return caches.delete(name);
    }));
    await self.clients.claim();
  })());
});

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type !== 'opaque') {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request) || await caches.match(request);
    if (cached) return cached;
    throw error;
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const update = fetch(request).then(async (response) => {
    if (response && response.ok && response.type !== 'opaque') {
      await cache.put(request, response.clone());
    }
    return response;
  }).catch(() => null);
  return cached || await update || await caches.match(request) || Response.error();
}

async function offlineDocument(request) {
  const exact = await caches.match(request);
  if (exact) return exact;
  const candidates = [
    './netzar_homepage.html',
    './front (3).html',
    './front.html'
  ];
  for (const path of candidates) {
    const response = await caches.match(new URL(path, self.registration.scope).href);
    if (response) return response;
  }
  return new Response('NETZAR is offline and this page has not been cached yet. Reconnect once to load it.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Leave third-party requests, external APIs and cross-origin CDNs to the browser.
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith((async () => {
      try {
        return await networkFirst(request, PAGE_CACHE);
      } catch (error) {
        return await offlineDocument(request);
      }
    })());
    return;
  }

  if (request.destination === 'image') {
    event.respondWith(staleWhileRevalidate(request, IMAGE_CACHE));
    return;
  }

  if (['style', 'script', 'font', 'worker'].includes(request.destination)) {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
  }
});

// Allow the app's update UI, if present, to activate an installed update.
self.addEventListener('message', (event) => {
  if (event.data === 'NETZAR_SKIP_WAITING') self.skipWaiting();
});
