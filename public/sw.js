// Lets the app open without a connection. Only the app's own files and the public map layers are kept; no API data, account data or report is cached.
const SHELL = 'resqnet-shell-v3', TILES = 'resqnet-tiles-v1', MOST = 6000;   // map pieces are kept apart and the oldest go first
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then(async c => { const r = await fetch('/app'); if (!r.ok) throw new Error('no page'); await c.put('/app', r.clone()); await c.addAll([...new Set((await r.text()).match(/\/(?:assets|brand)\/[\w./-]+/g) ?? [])]); }));  });   // the page is of no use without its script and style
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== TILES).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const page = e.request.mode === 'navigate', file = u.pathname.startsWith('/assets/') || u.pathname.startsWith('/brand/') || u.pathname.startsWith('/api/basemap/'); if (!page && !file) return;
  if (u.pathname.startsWith('/api/basemap/tiles/') && u.pathname !== '/api/basemap/tiles/info') return void e.respondWith(caches.open(TILES).then(async c => { const old = await c.match(e.request); if (old) return old; const r = await fetch(e.request); if (r.ok) { const copy = r.clone(); e.waitUntil(c.put(e.request, copy).then(async () => { if (Math.random() < 0.01) { const ks = await c.keys(); await Promise.all(ks.slice(0, Math.max(0, ks.length - MOST)).map(k => c.delete(k))); } }).catch(() => {})); } return r; }).catch(() => Response.error()));
  // Newest copy first; the kept copy is used only when the network fails.
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(SHELL).then(c => c.put(page ? '/app' : e.request, copy))); } return r; })
    .catch(async () => (await caches.match(page ? '/app' : e.request)) ?? Response.error()));
});
