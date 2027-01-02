// The service worker: the game, kept on the machine so it plays offline, and updated without ever mixing versions.
//
// precache-manifest.js (made by `node tools/sw-manifest.mjs`) lists every file the app needs, each with a content hash,
// and a version made from them all. This file imports it, so a changed list is a changed worker, and the browser installs it.
//   install   downloads the whole list into a cache of its own, wanderer-<version>, straight from the network (never the
//             browser's HTTP cache), checking every file against its hash. One bad file and the install fails: the running
//             version is left alone and the next check tries again.
//   waiting   the new worker waits. The page that sees it says UPDATE READY; RESTART (a message here: SKIP_WAITING) swaps.
//             (The very first install has nothing to wait for and takes over at once.)
//   activate  the old version's cache is deleted in the same step the new worker takes over: a page is only ever served
//             from one cache, so never old and new modules together.
//   fetch     * the game's page (index.html): the network first, so a new version is noticed at once; it is served only
//               when it is the very file the cache holds (else the cached, consistent one is, and an update check starts);
//             * a listed file: from the cache;
//             * docs/, tools/, tests/ ... (NETWORK_ONLY): the network, never kept;
//             * any other file of the app (one a forgotten regeneration left off the list, a file opened on demand): the
//               network, then kept for offline; the cache only when the network fails. A stale list never breaks the game.
//             * the few pinned files of other sites the developer pages use (three.js, fonts): kept after first use.
importScripts('precache-manifest.js');

const M = self.WANDERER_PRECACHE;
const PREFIX = 'wanderer-';
const CACHE = `${PREFIX}${M.version}`;
const EXT_CACHE = `${PREFIX}ext`; // (other sites' pinned files: not versioned, never swept)
const SCOPE = self.registration.scope;
const EXT_HOSTS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const keyOf = (path) => new URL(path, SCOPE).href;

async function hashOf(buf) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  let s = '';
  for (let i = 0; i < 8; i++) s += d[i].toString(16).padStart(2, '0');
  return s; // (the first 16 hex digits, as the manifest has them)
}

async function precache() {
  const cache = await caches.open(CACHE);
  const todo = Object.entries(M.files);
  let next = 0;
  async function worker() {
    while (next < todo.length) {
      const [path, hash] = todo[next++];
      const key = keyOf(path);
      if (await cache.match(key)) continue; // (kept from an install that was cut short: it was checked then)
      const res = await fetch(new Request(key, { cache: 'reload' }));
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      const buf = await res.arrayBuffer();
      if ((await hashOf(buf)) !== hash) throw new Error(`${path}: not the version the list names`);
      await cache.put(key, new Response(buf, { status: 200, headers: { 'content-type': res.headers.get('content-type') || 'application/octet-stream' } }));
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  // pinned files of other sites (best effort: the page that wants one still has the network)
  const ext = await caches.open(EXT_CACHE);
  await Promise.all((M.external || []).map(async (u) => { try { if (!(await ext.match(u))) { const r = await fetch(u, { mode: 'cors' }); if (r.ok) await ext.put(u, r); } } catch { /* offline now: first use keeps it */ } }));
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => { if (!self.registration.active) return self.skipWaiting(); }));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE && k !== EXT_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });

const offlinePage = (what) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Needs a connection</title>
<body style="margin:0;background:#000;color:#bff5dc;font:14px ui-monospace,Menlo,Consolas,monospace;display:grid;place-items:center;height:100vh;text-align:center">
<div><p>${what} NEEDS A CONNECTION</p><p><a style="color:#ff8c28" href="${SCOPE}">BACK TO GAME</a></p></div>`,
  { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } });

/** A request's path under the app's folder, or null when it isn't under it. */
function relOf(url) {
  return url.href.startsWith(SCOPE) ? decodeURIComponent(url.pathname.slice(new URL(SCOPE).pathname.length)) : null;
}

async function page(req) {
  const cache = await caches.open(CACHE), key = keyOf('index.html');
  const cached = await cache.match(key);
  if (!cached) return fetch(req);
  try {
    const net = await Promise.race([
      fetch(key, { cache: 'no-cache' }),
      new Promise((_, no) => setTimeout(() => no(new Error('slow')), 3500)),
    ]);
    if (net.ok) {
      const same = (await hashOf(await net.clone().arrayBuffer())) === M.files['index.html'];
      if (same) return net;
      self.registration.update().catch(() => {}); // (a newer page than this version's modules: the update is fetched; this page stays whole)
    }
  } catch { /* offline or slow: the kept page */ }
  return cached;
}

async function listed(req, rel) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(keyOf(rel), { ignoreMethod: true });
  if (hit) return hit;
  return fetch(req);
}

async function fallback(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') cache.put(new Request(req.url.split('#')[0]), res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await cache.match(req.url, { ignoreSearch: false });
    if (hit) return hit;
    throw err;
  }
}

async function external(req) {
  const cache = await caches.open(EXT_CACHE);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req.url, res.clone()).catch(() => {});
  return res;
}

// Cross-origin isolation for the game's page (as electron/main.js serves it): its job workers share a SharedArrayBuffer (src/jobs/pool.js). The page gets COOP
// same-origin and COEP require-corp; every other file of the app (not the developer pages, which load other sites' files) CORP same-origin and COEP, so the
// workers' scripts start under the isolated page. Only what this worker hands back is changed; a page it doesn't control (the very first visit) is not isolated,
// and the pool works without the shared flags there.
function isolated(res, rel) {
  if (!res || res.type === 'opaque' || res.type === 'opaqueredirect' || res.status === 0) return res;
  const page = rel === 'index.html';
  if (!page && /\.html?$/i.test(rel)) return res;
  const h = new Headers(res.headers);
  if (page) h.set('cross-origin-opener-policy', 'same-origin');
  else h.set('cross-origin-resource-policy', 'same-origin');
  h.set('cross-origin-embedder-policy', 'require-corp');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
const isolate = (p, rel) => p.then((res) => isolated(res, rel));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' && req.method !== 'HEAD') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) {
    if (req.method === 'GET' && EXT_HOSTS.includes(url.hostname)) e.respondWith(external(req));
    return;
  }
  let rel = relOf(url);
  if (rel == null) return;
  if (rel === '' || rel.endsWith('/')) rel += 'index.html'; // (a folder's address is its index page)
  if ((M.networkOnly || []).some((p) => rel.startsWith(p))) {
    if (req.mode === 'navigate') e.respondWith(fetch(req).catch(() => offlinePage(rel.split('/')[0].toUpperCase())));
    return;
  }
  if (rel === 'index.html') { e.respondWith(isolate(req.method === 'HEAD' ? listed(req, 'index.html') : page(req), rel)); return; }
  if (Object.prototype.hasOwnProperty.call(M.files, rel)) { e.respondWith(isolate(listed(req, rel), rel)); return; }
  if (req.method === 'GET') e.respondWith(isolate(fallback(req), rel));
});
