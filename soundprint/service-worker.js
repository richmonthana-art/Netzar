// Network first, so a new upload always shows; the saved copy is used only when offline.
// Files are fetched past the browser's own cache so every file in the app comes from the same update.
const VERSION = 'soundprint-v6';
const FILES = ['./', 'index.html', 'style.css', 'format.js', 'encoder.js', 'decoder.js', 'app.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION)
    .then(cache => Promise.all(FILES.map(f => fetch(f, { cache: 'reload' }).then(r => r.ok ? cache.put(f, r) : null).catch(() => null))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('soundprint-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(fetch(request, { cache: 'no-cache' })
    .then(response => {
      if (response.ok) { const copy = response.clone(); caches.open(VERSION).then(cache => cache.put(request, copy)); }
      return response;
    })
    .catch(() => caches.match(request, { ignoreSearch: true })
      .then(hit => hit || (request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
