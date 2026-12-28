// Skybind service worker: lets the installed game open and play offline. Network first, bypassing the browser's
// HTTP cache for the page itself, so a new version shows as soon as the phone is online; the last copy is kept for
// offline play. './' and './index.html' are one entry. CACHE is renamed each version (tools/pages-index.js).
const CACHE = 'skybind-0.4.1';
const FILES = ['./index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './install.html', './troupe.webp'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return; // weather and fonts go straight to the network
  const scope = new URL(self.registration.scope);
  const isPage = e.request.mode === 'navigate' || u.pathname === scope.pathname || u.pathname === scope.pathname + 'index.html';
  const key = isPage && !/install\.html$/.test(u.pathname) ? new URL('index.html', scope).href : e.request;
  const req = isPage ? new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }) : e.request;
  e.respondWith(fetch(req).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(key, copy)); } return r; })
    .catch(() => caches.match(key).then(m => m || caches.match(new URL('index.html', scope).href))));
});
