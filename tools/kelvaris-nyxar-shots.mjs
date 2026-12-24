// Kelvaris and Nyxar, stages W2 (looks and sky) and W3 (weather): pictures from the real game at render scale 1 on the HIGH preset (index.html in headless Chromium, frames held and stepped by hand), from the
// fixed viewpoints of docs/worlds/kelvaris-nyxar/views.json.
//   node tools/kelvaris-nyxar-shots.mjs [--views file] [--out dir] [--only name,name] [--root dir] [--png dir] [--realgpu] [--nograin]
//     --root: shoot another checkout (the "before"). --png: also keep the 320x180 pictures as PNG there (to compare two runs). --realgpu (or SW_REAL_GPU=1): the installed Chrome on the real card.
//   node tools/kelvaris-nyxar-shots.mjs --find spec.json     prints places with a given weather (see findSite below), to put into views.json
//   node tools/kelvaris-nyxar-shots.mjs --compare dirA dirB  the two PNG sets pixel by pixel
// A view: { name, world: kelvaris | nyxar | mavis | tamsin | earth, mt | sunEl (deg; then mt is searched over one day of the world), and one of
//   orbit: { phase (deg from full), elev (deg over the equator), dist (radii from the middle), aim: body id (default the world) }
//   ground: { sub (body id: the point under it), off: [north, east] deg from there, lat, lon (or instead of sub), altM (over the ground), head, pitch (deg), look: body id | 'sun' | 'anti' } ,
//   fov (rad, across), note }. Four hooks are patched into files as they are SERVED (nothing on disk changes): the weather read-out, the HUD and the orbit lines left off, a longer wait for a slow software card's shader builds.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchOptions, loadChromium, realGpu } from './browser-launch.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const DOCS = path.join(HERE, 'docs', 'worlds', 'kelvaris-nyxar');
const ROOT = path.resolve(opt('--root', HERE)), OUT = path.resolve(opt('--out', DOCS)), PNG = opt('--png', null), REAL = realGpu(args);
const ONLY = opt('--only', '').split(',').filter(Boolean), FIND = opt('--find', null), QUERY = opt('--query', ''), NOGRAIN = args.includes('--nograin'); // (--nograin: the film grain off, whose offset is random each frame: for comparing two runs) // (--query "&cloud3d=0": more of the page's own switches)
const WORLD = {
  kelvaris: { system: 'mw1:-1.0.0.11', body: 'p4k' }, nyxar: { system: 'mw1:-1.0.0.11', body: 'pnm' }, mavis: { system: 'mw1:-1.0.0.11', body: 'p4' },
  tamsin: { system: 'mw1:-1.0.0.11', body: 'pw' }, earth: { system: 'real:sol', body: 'earth' },
};
const MT0 = 958022640;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
const PATCH = {
  '/src/flight/render.js': [['{ this.orbits(o); this.wells(o); }', '{ if (!globalThis.__noHud) { this.orbits(o); this.wells(o); } }']],
  '/src/render/gpu/context.js': [['WARM_LIMIT_MS = 150000, STEP_LIMIT_MS = 45000, BUDGET_MS = 60000', 'WARM_LIMIT_MS = 1800000, STEP_LIMIT_MS = 900000, BUDGET_MS = 900000']],
  '/src/flight/gpu-sea-draw.js': [['drawCloudL() {', 'drawCloudL() { if (globalThis.__wxAsk) { const q = globalThis.__wxAsk; globalThis.__wxAsk = null; globalThis.__wxGot = this.debugWeather(...q); }']],
  '/src/ui/pilot.js': [['session.cabGlass = btCab && glassHudOn(', 'session.cabGlass = !globalThis.__noHud && btCab && glassHudOn('], ['&& !(draw && session.cabGlass)) {', '&& !(draw && session.cabGlass) && !globalThis.__noHud) {']],
};

/** Pixel differences of two folders of PNGs: { file: { mean (0..255, over channels), max, changed (share of pixels off by more than 8) } }. */
async function compare(a, b) {
  const chromium = await loadChromium(), br = await chromium.launch(), q = await br.newPage(), out = {};
  for (const f of fs.readdirSync(a).filter((x) => x.endsWith('.png')).sort()) {
    if (!fs.existsSync(path.join(b, f))) continue;
    out[f] = await q.evaluate(async ([x, y]) => {
      const px = async (d) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${d}`)).blob()), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, bm.width, bm.height).data; };
      const A = await px(x), B = await px(y);
      let sum = 0, max = 0, n = 0;
      for (let i = 0; i < A.length; i += 4) { let d = 0; for (let c = 0; c < 3; c++) { const v = Math.abs(A[i + c] - B[i + c]); sum += v; d = Math.max(d, v); } max = Math.max(max, d); if (d > 8) n++; }
      return { mean: +(sum / (A.length * 0.75)).toFixed(3), max, changed: +(n / (A.length / 4)).toFixed(5) };
    }, [fs.readFileSync(path.join(a, f)).toString('base64'), fs.readFileSync(path.join(b, f)).toString('base64')]);
  }
  await br.close();
  console.log(JSON.stringify(out, null, 1));
}
if (args[0] === '--compare') { await compare(args[1], args[2]); process.exit(0); }

const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    if (PATCH[u]) { let s = buf.toString('utf8'); for (const [a, b] of PATCH[u]) { if (s.includes(a)) s = s.replace(a, b); else console.log('PATCH MISSED in', u, a); } buf = Buffer.from(s); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf);
  });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });
if (PNG) fs.mkdirSync(PNG, { recursive: true });

async function openPage(W) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript((noGrain) => {
    try {
      if (noGrain) localStorage.setItem('space-wanderer.filmGrain', '0');
      localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.removeItem('space-wanderer.fov'); localStorage.setItem('space-wanderer.renderScale', '1');
      localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', tone: 'filmic', bakedLight: true, renderScale: 1, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true }));
    } catch { /* fine */ }
    const raf = window.requestAnimationFrame.bind(window), now = performance.now.bind(performance), queue = [];
    let held = null, ts = 0;
    performance.now = () => (held === null ? now() : held);
    window.requestAnimationFrame = (cb) => (held === null ? raf((t) => (held === null ? cb(t) : queue.push(cb))) : (queue.push(cb), 0));
    window.__hold = () => { held = 1e7; ts = held; }; // (the same clock every run, so two runs' grain and blinks match)
    window.__draw = (n) => new Promise((done) => { const one = (i) => raf(() => { ts += 100; held = ts; for (const cb of queue.splice(0)) cb(ts); if (i + 1 < n) one(i + 1); else done(); }); one(0); });
    window.__noHud = true;
  }, NOGRAIN);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || /shader|compile|would not build|cloud.*fail/i.test(m.text())) console.log('console', m.type(), m.text().slice(0, 1500)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${W.system}${REAL ? '' : '&gpureal=1&gpusea=1&gpuground=1&gpuframe=1'}${QUERY}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  await p.waitForTimeout(3000);
  await p.evaluate(async () => {
    const W3 = await import('/src/flight/world3d.js'), G = await import('/src/flight/geo.js');
    const pl = window.__pilot, sc = pl.session.scene, V = W3.v3, D = Math.PI / 180;
    const toSun = (body) => W3.toBody(body, V.norm(V.mul(body.c, -1)));
    const nOf = (body, lat, lon) => W3.atLatLon(body, lat * D, lon * D);
    const frameAt = (body, n) => { const east = V.norm(V.cross(body.basis[2], n)); return { east, north: V.cross(n, east) }; };
    const SC = (window.__sc = {
      freeze(mt) { Object.defineProperty(pl.session, 't', { configurable: true, get: () => 8, set: () => {} }); pl.session.mt0 = mt - 8; W3.advance(sc, mt); },
      async wx(...box) { window.__wxAsk = box; window.__wxGot = null; await window.__draw(1); if (!window.__wxGot) throw new Error('no layered cloud pass this frame'); return Array.from(window.__wxGot); },
      sun(id, lat, lon) { return Math.asin(Math.max(-1, Math.min(1, V.dot(nOf(sc.byId[id], lat, lon), toSun(sc.byId[id]))))) / D; },
      sep(id, other) { const a = sc.byId[id].c, b = sc.byId[other].c; return Math.acos(Math.max(-1, Math.min(1, V.dot(V.norm(V.mul(a, -1)), V.norm(V.sub(b, a)))))) / D; },
      relief(id, lat, lon) { return W3.relief(sc.byId[id], nOf(sc.byId[id], lat, lon)) * 1000; },
      /** The lat/lon (deg) under another body, then off it north and east (deg of arc). */
      under(id, other, off = [0, 0]) {
        const body = sc.byId[id], dir = W3.toBody(body, V.norm(V.sub(sc.byId[other].c, body.c))), ll = G.latLonOfDir(body, dir);
        return { lat: ll.lat + off[0], lon: ll.lon + off[1] };
      },
      /** A day of a world (s): its turn. */
      day(id) { return Math.abs(sc.byId[id].period); },
      cam(p, f, up, fov) {
        if (!pl.session.fcam) pl.enterFreeCam();
        const r = V.norm(V.cross(f, up)), u = V.cross(r, f);
        Object.assign(pl.session.fcam, { p, f, r: V.cross(f, u), u, hud: false, note: null, fov });
      },
      park(body, pBody) { const sh = pl.session.ship; sh.dock = null; sh.atSpire = null; pl.session.inside = false; pl.session.look = null; pl.session.rover = null; pl.dev.flying = 'ship'; sh.fr = { kind: 'spin', id: body.id }; sh.p = pBody; sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; },
      place(id, v) {
        const body = sc.byId[id], fov = v.fov || 1.25;
        if (v.orbit) {
          const o = v.orbit, L = V.norm(V.mul(body.c, -1)), ax = body.axis, side = V.norm(V.cross(ax, L)), up = V.norm(V.cross(L, side));
          const a = o.phase * D, e = (o.elev || 0) * D, dir = V.norm(V.add(V.mul(V.add(V.mul(L, Math.cos(a)), V.mul(side, Math.sin(a))), Math.cos(e)), V.mul(up, Math.sin(e))));
          const p = V.add(body.c, V.mul(dir, body.R * o.dist)), aim = sc.byId[o.aim || id];
          const local = W3.toBody(body, V.sub(p, body.c));
          const behind = V.norm(V.sub(p, aim.c));
          this.park(body, W3.toBody(body, V.sub(V.add(p, V.mul(behind, 0.4)), body.c))); // (the ship out of the picture: just behind the eye)
          let f = V.norm(V.sub(aim.c, p));
          if (o.shift) f = V.norm(V.add(f, V.add(V.mul(V.norm(V.cross(f, ax)), o.shift[0]), V.mul(ax, o.shift[1]))));
          this.cam(p, f, ax, fov);
          return { distKm: Math.round(body.R * o.dist) };
        }
        const g = v.ground, at = g.sub ? this.under(id, g.sub, g.off) : { lat: g.lat, lon: g.lon };
        const n = nOf(body, at.lat, at.lon), { east, north } = frameAt(body, n), ground = W3.relief(body, n) * 1000, alt = ground + (g.altM ?? 30);
        const P = V.mul(n, body.R + alt / 1000);
        let head = g.head || 0, pitch = g.pitch || 0, target = null;
        if (g.look) {
          const world = g.look === 'sun' || g.look === 'anti' ? V.mul(body.c, g.look === 'sun' ? -1 : 1) : V.sub(sc.byId[g.look].c, V.add(body.c, W3.fromBody(body, P)));
          const d = V.norm(W3.toBody(body, world));
          head += Math.atan2(V.dot(d, east), V.dot(d, north)) / D;
          const el = Math.asin(V.dot(d, n)) / D;
          target = { el: +el.toFixed(1), head: +head.toFixed(1) };
          if (g.pitch === undefined) pitch = Math.max(2, Math.min(35, el * 0.6));
        }
        const h = head * D, q = pitch * D, hd = V.add(V.mul(north, Math.cos(h)), V.mul(east, Math.sin(h)));
        const f = V.norm(V.add(V.mul(hd, Math.cos(q)), V.mul(n, Math.sin(q))));
        this.park(body, V.add(P, V.mul(V.norm(V.cross(f, n)), 3)));
        this.cam(V.add(body.c, W3.fromBody(body, P)), W3.fromBody(body, f), W3.fromBody(body, n), fov);
        return { lat: +at.lat.toFixed(2), lon: +at.lon.toFixed(2), groundM: Math.round(ground), sunEl: +this.sun(id, at.lat, at.lon).toFixed(1), sep: g.look && sc.byId[g.look] ? +this.sep(id, g.look).toFixed(0) : undefined, target };
      },
    });
  });
  await p.evaluate(() => window.__hold());
  await p.evaluate(() => window.__draw(4));
  return { p, ctx };
}

/** The mission time of a view: its own, or the first in one day of the world from MT0 where the sun at its place stands nearest sunEl (rising where rising is asked). */
async function timeOf(P, id, v) {
  if (v.mt != null) return v.mt;
  if (v.sunEl == null && v.sep == null) return MT0;
  return P.p.evaluate(([id, v, MT0]) => {
    const S = window.__sc, day = S.day(id), g = v.ground || {};
    let best = null, prev = null;
    for (let k = 0; k <= 240; k++) {
      const mt = MT0 + (day * k) / 240;
      S.freeze(mt);
      const at = g.sub ? S.under(id, g.sub, g.off) : { lat: g.lat || 0, lon: g.lon || 0 }, el = S.sun(id, at.lat, at.lon);
      const ok = v.rising == null || prev === null || (el > prev) === v.rising;
      prev = el;
      // (sep: the angle wanted between the star and the body looked at, so it is seen lit, or not)
      const d = (v.sunEl == null ? 0 : Math.abs(el - v.sunEl)) + (v.sep == null ? 0 : 0.5 * Math.abs(S.sep(id, g.look) - v.sep));
      if (k > 0 && ok && (!best || d < best.d)) best = { d, mt: Math.round(mt) };
    }
    return best.mt;
  }, [id, v, MT0]);
}

async function view(P, v) {
  const id = WORLD[v.world].body, mt = await timeOf(P, id, v);
  const place = () => P.p.evaluate(([id, v, mt]) => { window.__sc.freeze(mt); return window.__sc.place(id, v); }, [id, v, mt]);
  await place();
  await P.p.evaluate(() => window.__draw(12));
  // (the ground's tile and the maps are made over several frames)
  for (let k = 0; k < 3; k++) { await P.p.waitForTimeout(1500); await place(); await P.p.evaluate(() => window.__draw(8)); }
  const info = await place();
  const t0 = Date.now();
  await P.p.evaluate(() => window.__draw(4));
  const ms = (Date.now() - t0) / 4;
  const png = await P.p.screenshot();
  const out = await P.p.evaluate(async (data) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d');
    g.drawImage(bm, 0, 0);
    const s = new OffscreenCanvas(320, 180), h = s.getContext('2d'); h.imageSmoothingEnabled = false; h.drawImage(bm, 0, 0, 320, 180);
    const b64 = async (blob) => { const u = new Uint8Array(await blob.arrayBuffer()); let t = ''; for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(t); };
    return { jpg: await b64(await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })), small: await b64(await s.convertToBlob({ type: 'image/png' })) };
  }, png.toString('base64'));
  fs.writeFileSync(path.join(OUT, `${v.name}.jpg`), Buffer.from(out.jpg, 'base64'));
  if (PNG) fs.writeFileSync(path.join(PNG, `${v.name}.png`), Buffer.from(out.small, 'base64'));
  console.log(v.name, JSON.stringify({ mt, msPerFrame: Math.round(ms), ...info }));
}

/**
 * Places with a given weather, from the card's own weather field: spec { world, sunEl: [lo, hi] (deg), days: n times over the day, want: a JS expression over the cell's ci cs as ns ac cc cb cu sys hum ins zt mp shSt,
 * score: another, count }. Prints { lat, lon, mt, ... } of the best.
 */
async function findSite(spec) {
  const W = WORLD[spec.world], P = await openPage(W), found = [];
  const day = await P.p.evaluate((id) => window.__sc.day(id), W.body);
  for (let k = 0; k < (spec.days || 4); k++) {
    const mt = Math.round(MT0 + (day * k) / (spec.days || 4));
    await P.p.evaluate(([mt, id]) => { window.__sc.freeze(mt); window.__sc.place(id, { ground: { lat: 0, lon: 0, altM: 4000, head: 90, pitch: 5 } }); }, [mt, W.body]);
    await P.p.evaluate(() => window.__draw(6));
    const nx = 180, ny = 90, box = [-80, 80, -180, 180];
    const g = await P.p.evaluate(([b, nx, ny]) => window.__sc.wx(...b, nx, ny, 0.3), [box, nx, ny]);
    for (const sp of spec.sites || [spec]) {
      const want = new Function('c', `const { ci, cs, as, ns, ac, cc, cb, cu, sys, hum, ins, zt, mp, shSt, lat } = c; return ${sp.want};`);
      const score = new Function('c', `const { ci, cs, as, ns, ac, cc, cb, cu, sys, hum, ins, zt, mp, shSt, lat } = c; return ${sp.score || '0'};`);
      const cells = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const [ci, cs, as, ns, ac, cc, cb, cu, sys, hum, ins, zt, mp, shSt] = g.slice((j * nx + i) * 16, (j * nx + i) * 16 + 16);
        const c = { lat: box[0] + ((j + 0.5) / ny) * 160, lon: box[2] + ((i + 0.5) / nx) * 360, ci, cs, as, ns, ac, cc, cb, cu, sys, hum, ins, zt, mp, shSt };
        if (want(c)) cells.push({ ...c, score: score(c) });
      }
      cells.sort((a, b) => b.score - a.score);
      for (const c of cells.slice(0, 600)) {
        const el = await P.p.evaluate(([id, c]) => window.__sc.sun(id, c.lat, c.lon), [W.body, c]);
        const [lo, hi] = sp.sunEl || [-90, 90];
        if (el < lo || el > hi) continue;
        found.push({ label: sp.label, mt, sunEl: +el.toFixed(1), ...Object.fromEntries(Object.entries(c).map(([a, b]) => [a, +b.toFixed(2)])) });
        break;
      }
    }
  }
  found.sort((a, b) => (a.label || '').localeCompare(b.label || '') || b.score - a.score);
  console.log(found.map((x) => JSON.stringify(x)).join('\n'));
  await P.ctx.close();
}

try {
  if (FIND) await findSite(JSON.parse(fs.readFileSync(FIND, 'utf8')));
  else {
    const views = JSON.parse(fs.readFileSync(opt('--views', path.join(DOCS, 'views.json')), 'utf8')).filter((v) => !ONLY.length || ONLY.some((o) => v.name.startsWith(o)));
    const bySystem = new Map();
    for (const v of views) { const s = WORLD[v.world].system; if (!bySystem.has(s)) bySystem.set(s, []); bySystem.get(s).push(v); }
    for (const [system, list] of bySystem) {
      let P = await openPage({ system });
      for (const v of list) await view(P, v);
      await P.ctx.close();
    }
  }
} finally { await browser.close(); srv.close(); }
