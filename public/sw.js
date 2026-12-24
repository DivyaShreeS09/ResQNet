// Lets the app open without a connection. Only the app's own files and the public map layers are kept; no API data, account data or report is cached.
const SHELL = 'resqnet-shell-v1';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then(c => c.add('/app'))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const page = e.request.mode === 'navigate', file = u.pathname.startsWith('/assets/') || u.pathname.startsWith('/api/basemap/'); if (!page && !file) return;
  // Newest copy first; the kept copy is used only when the network fails.
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(SHELL).then(c => c.put(page ? '/app' : e.request, copy))); } return r; })
    .catch(async () => (await caches.match(page ? '/app' : e.request)) ?? Response.error()));
});
