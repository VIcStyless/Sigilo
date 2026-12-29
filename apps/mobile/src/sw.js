// Opens Sigilo with no connection, and keeps the map of the places you play in. The build fills in the
// list of files. A page always comes from the network when there is one, so nobody gets stuck on an old
// version; this copy is only for when the network does not answer.
const BUILD = '__BUILD__', SHELL = `shell-${BUILD}`, TILES = 'tiles-1', FILES = '__FILES__';
/** How many pieces of map to keep of each kind. */
const MAPS = [[/^tiles\.openfreemap\.org$/, 500], [/^s3\.amazonaws\.com$/, 260], [/(^|\.)ign\.es$/, 260], [/(^|\.)eox\.at$/, 80]];

self.addEventListener('install', (e) => { e.waitUntil((async () => { const c = await caches.open(SHELL); await c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))); await self.skipWaiting(); })()); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // The version before this one stays: a page that is still open may ask for one of its files.
    const old = (await caches.keys()).filter((k) => k.startsWith('shell-') && k !== SHELL).sort(); for (const k of old.slice(0, -1)) await caches.delete(k);
    await self.clients.claim();
  })());
});
const slow = (ms) => new Promise((_, no) => { setTimeout(() => no(new Error('slow')), ms); });
async function page(r) {
  const net = fetch(r); net.catch(() => {});
  try { const a = await Promise.race([net, slow(4500)]); if (a.status < 500) return a; throw new Error(String(a.status)); }
  catch { return (await (await caches.open(SHELL)).match('/')) ?? net; }
}
async function file(r) {
  const hit = await caches.match(r, { ignoreVary: true }); if (hit) return hit;
  const a = await fetch(r); if (a.ok && a.type === 'basic') { const c = await caches.open(SHELL); void c.put(r, a.clone()).catch(() => {}); } return a;
}
let puts = 0;
async function tile(r) {
  const c = await caches.open(TILES), hit = await c.match(r, { ignoreVary: true }); if (hit) return hit;
  const a = await fetch(r); if (a.ok && a.type !== 'opaque') { void c.put(r, a.clone()).then(() => { if (++puts % 40 === 0) return trim(c); }).catch(() => {}); } return a;
}
async function trim(c) { const all = await c.keys(); for (const [host, max] of MAPS) { const mine = all.filter((r) => host.test(new URL(r.url).hostname)); for (const r of mine.slice(0, Math.max(0, mine.length - max))) await c.delete(r); } }
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET' || r.headers.has('range')) return;
  const u = new URL(r.url);
  if (u.origin === self.location.origin) {
    if (/^\/(api|m|ws)(\/|$)/.test(u.pathname) || /^\/priva(cidad|cy)\.html$/.test(u.pathname)) return;
    if (r.mode === 'navigate') { e.respondWith(page(r)); return; }
    if (/^\/(assets|models)\//.test(u.pathname) || FILES.includes(u.pathname)) e.respondWith(file(r)); return;
  }
  const map = MAPS.find(([h]) => h.test(u.hostname)); if (map && r.mode !== 'no-cors') e.respondWith(tile(r));
});
