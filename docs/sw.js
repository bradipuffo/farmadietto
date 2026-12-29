// Offline cache. It never touches IndexedDB, where the user's data lives.
// VERSIONE and FILE are written by strumenti/versione.mjs: do not edit by hand.
const VERSIONE = '841b4262eb';
const FILE = ["./","icone/icona-180.png","icone/icona-192.png","icone/icona-512.png","icone/icona-piena-512.png","js/app.js","js/archivio.js","js/foto.js","js/regole.js","manifest.webmanifest","stile.css"];
const PREFISSO = 'farmadietto-';
const CACHE = PREFISSO + VERSIONE;

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(CACHE).then((c) => c.addAll(FILE.map((f) => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // The github.io address is shared by other projects: delete only our own old caches.
  for (const k of await caches.keys()) if (k.startsWith(PREFISSO) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => { if (e.data === 'attiva') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const r = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return r ?? fetch(e.request);
  })());
});
