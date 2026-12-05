// Offline support. Bump VERSION whenever you deploy changes so phones pick them up.
const VERSION = 'v60';
const CACHE = `budget-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/core.js',
  './js/render.js',
  './js/view-overview.js',
  './js/view-entries.js',
  './js/view-transactions.js',
  './js/view-payees.js',
  './js/view-accounts.js',
  './js/shortcuts.js',
  './js/view-settings.js',
  './js/sheet-entry.js',
  './js/sheet-budgets.js',
  './js/sheet-labels.js',
  './js/importer.js',
  './js/backup.js',
  './js/db.js',
  './js/calc.js',
  './js/chart.js',
  './js/schema.js',
  './js/reports.js',
  './js/bank.js',
  './js/model.js',
  './js/picker.js',
  './js/groups.js',
  './js/sheet-accounts.js',
  './js/sheet-payees.js',
  './js/sheet-tidy.js',
  './js/sheet-paytags.js',
  './js/sheet-payment.js',
  './js/cell-edit.js',
  './js/goals.js',
  './js/sheet-goals.js',
  './js/sheet-columns.js',
  './js/up.js',
  './js/sheet-up.js',
  './js/a11y.js',
  './js/help.js',
  './fonts/AtkinsonHyperlegibleNext-latin.woff2',
  './fonts/AtkinsonHyperlegibleNext-latin-ext.woff2',
  './fonts/AtkinsonHyperlegibleMono-latin.woff2',
  './fonts/AtkinsonHyperlegibleMono-latin-ext.woff2',
  './icons/icon.svg',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', e => {
  // cache: 'reload' skips the browser's own HTTP cache, so a new version never stores old files
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

// Settings asks which version is running (shown under Storage → Version)
self.addEventListener('message', e => {
  if (e.data === 'version') e.ports[0]?.postMessage({ version: VERSION });
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('budget-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache-first (works offline), refreshing the cache in the background.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = (await cache.match(req, { ignoreSearch: true })) ||
                   (req.mode === 'navigate' ? await cache.match('./index.html') : undefined);
    const network = fetch(req)
      .then(res => { if (res.ok) cache.put(req, res.clone()); return res; })
      .catch(() => cached);
    if (cached) { e.waitUntil(network); return cached; }
    return network;
  })());
});
