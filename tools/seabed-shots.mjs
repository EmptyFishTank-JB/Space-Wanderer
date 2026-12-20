// Cliffs and the seabed in the real game (index.html in headless Chromium on the card, SwiftShader here; the free camera put where the picture wants it).
//   node tools/seabed-shots.mjs [--out docs/worlds/near/seabed] [--tag after] [--extra "&seabed=0"] [--worlds earth1:mw1:-1.-7.3.2:p4,earth2:mw1:6.-4.6.4:p2] [--only cliff,under20] [--time]
//   -> <out>/<world>-<scene>-<tag>.png
// Scenes: cliff (a 200 m mesa with a 70 degree face, put on the ground with a settlement's level (body.flats) so the world has a real cliff, the star behind it, seen from its foot: the face turned from the light),
// slope (the steepest natural slope the star is behind, the same), shelf (from orbit over a coast's shelf), shallows (500 m up over water 40 m deep), surface
// (3 m over the water), under20 / under200 (20 m and 200 m under it, looking out and a little down), looking-up (20 m under, looking up at the surface), floor (a few m over the seabed).
// Every scene stands on a COAST of the sunlit side found once a world (the same finder as near-shots.mjs): the spot is 9 km inland, the path runs seaward from it.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'near', 'seabed'))), TAG = opt('--tag', 'after'), EXTRA = opt('--extra', ''), TIME = args.includes('--time');
const WORLDS = opt('--worlds', 'earth1:mw1:-1.-7.3.2:p4,earth2:mw1:6.-4.6.4:p2').split(',').map((s) => { const [name, ...r] = s.split(':'); return { name, body: r.pop(), system: r.join(':') }; });
const ONLY = opt('--only', '') ? opt('--only', '').split(',') : null;
// s: km seaward of the coast along the path (negative: inland); alt: meters over the sea level (negative: under it) or, with ground, over the land; pitch: degrees down
const SCENES = [
  { n: 'cliff', mesa: true, alt: 30, pitch: -14 },
  { n: 'slope', cliff: true, alt: 25, pitch: 6 },
  { n: 'shelf', s: 25, alt: 290000, pitch: 62 },
  { n: 'shallows', depth: 40, alt: 500, pitch: 28 },
  { n: 'surface', depth: 40, alt: 3, pitch: 4 },
  { n: 'under20', depth: 45, alt: -20, pitch: 28 },
  { n: 'under200', depth: 1500, alt: -200, pitch: 12 },
  { n: 'looking-up', depth: 90, alt: -20, pitch: -52 },
  { n: 'floor', depth: 15, alt: -9, pitch: 18 },
].filter((s) => !ONLY || ONLY.includes(s.n));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
let p = null;
/** A fresh page a world (a software card holds a world's tables in memory: a page gone through two worlds has been seen to crash). */
const freshPage = async () => {
  if (p) await p.close();
  p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 240)); });
};

/** Finds, once a world, the coast path (the spot 9 km inland on the sunlit side, the heading seaward) and a steep slope with the star behind it. Stored on window.__sp. */
const findSpots = (BODY) => p.evaluate(async ([BODY]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, body = pl.session.scene.byId[BODY], V = W.v3;
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
  const km = (d) => d / body.R, mv = (n, t, d) => V.norm(V.add(V.mul(n, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
  let best = null;
  for (let li = 0; li < 28 && !best; li++) for (let k = 0; k < 360 && !best; k++) {
    const lat = [0.35, 0.2, 0.5, 0.05, -0.15, 0.7, -0.35, 0.85, -0.55][li % 9] + Math.floor(li / 9) * 0.013, lon = (k / 360) * 2 * Math.PI, n = W.atLatLon(body, lat, lon);
    if (Math.abs(V.dot(n, Lb) - 0.6) > 0.12 || W.wetAt(body, n)) continue;
    const east = V.norm(V.cross([0, 1, 0], n));
    for (let a = 0; a < 8 && !best; a++) {
      const t = V.norm(V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(V.cross(n, east), Math.sin(a * 0.785))));
      if (!W.wetAt(body, mv(n, t, 40))) continue;
      let lo = 0, hi = 40; for (let q = 0; q < 14; q++) { const m = (lo + hi) / 2; if (W.wetAt(body, mv(n, t, m))) hi = m; else lo = m; }
      if (lo < 12) continue;
      const spot = mv(n, t, lo - 9); if (W.wetAt(body, spot)) continue;
      best = { n: spot, head: V.norm(V.sub(t, V.mul(spot, V.dot(t, spot)))), coast: 9 };
    }
  }
  if (!best) { // (a water world: no coast; a sunlit spot and any heading)
    for (let k = 0; k < 720 && !best; k++) { const n = W.atLatLon(body, 0.3, (k / 720) * 2 * Math.PI); if (Math.abs(V.dot(n, Lb) - 0.6) < 0.05) { const east = V.norm(V.cross([0, 1, 0], n)); best = { n, head: east, coast: 9 }; } }
  }
  // the seaward path's depth profile (km seaward of the coast -> the floor's depth, m): where the water is `depth` deep
  const path = (s) => mv(best.n, best.head, 9 + s), prof = [];
  best.coast = best.coast ?? 9;
  for (let s = 0; s <= 400; s += 0.25) { const q = path(s), b = W.seaBedAt ? W.seaBedAt(body, q) : null; prof.push([s, b == null ? null : -b * 1000]); }
  const at = (d) => { for (const [s, b] of prof) if (b != null && b >= d) return s; return prof[prof.length - 1][0]; };
  best.at = { 15: at(15), 30: at(30), 40: at(40), 45: at(45), 90: at(90), 1500: at(1500) };
  // the steepest slope with the star behind it (the face turned from the light: the star's cosine on the face under 0.12), 8..40 degrees up
  let cl = null, seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 120000; i++) {
    const lat = Math.asin(rnd() * 1.6 - 0.8), lon = rnd() * 6.2832, n = W.atLatLon(body, lat, lon);
    if (W.wetAt(body, n)) continue;
    const sun = V.dot(n, Lb); if (sun < 0.14 || sun > 0.65) continue;
    const e = V.norm(V.cross([0, 1, 0], n)), f = V.cross(n, e), d = 0.04 / body.R, h = (a) => W.relief(body, V.norm(V.add(n, V.mul(a, d)))) * 1000;
    const gx = (h(e) - h(V.mul(e, -1))) / 80, gy = (h(f) - h(V.mul(f, -1))) / 80, g = Math.hypot(gx, gy);
    if (g < 0.2 || (cl && g < cl.grade)) continue;
    const up = V.norm(V.add(V.mul(e, gx), V.mul(f, gy))), face = V.norm(V.sub(n, V.mul(up, g)));
    if (V.dot(face, Lb) > 0.12 || V.dot(V.sub(Lb, V.mul(n, sun)), up) <= 0) continue;
    cl = { n: mv(n, V.mul(up, -1), 0.3), head: up, grade: +g.toFixed(2), sun: +sun.toFixed(2), lam: +V.dot(face, Lb).toFixed(2) };
  }
  window.__sp = { ...best, cliff: cl };
  return { coast: best.coast, R: body.R, at: best.at, cliff: cl && { grade: cl.grade, sun: cl.sun, lam: cl.lam }, prof: prof.filter((_, i) => i % 40 === 0) };
}, [BODY]);

/** The free camera put per scene (see the header). */
const put = (BODY, sc, atS) => p.evaluate(async ([BODY, sc, atS]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, S = pl.session.scene, body = S.byId[BODY], sh = pl.session.ship, V = W.v3, SP = window.__sp;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const km = (d) => d / body.R, mv = (n, t, d) => V.norm(V.add(V.mul(n, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
  if (sc.mesa && !SP.mesaDone) { // (a mesa: 200 m high, its face a ramp 60 m wide: the ground's own level function (a settlement's flat) laid on the spot, so relief(), the mesh and the wheels all have it)
    SP.mesaDone = true;
    const Lb = W.toBody(body, V.norm(V.mul(body.c, -1))), sh = V.sub(Lb, V.mul(SP.n, V.dot(Lb, SP.n))), sd = V.norm(sh);
    body.flats = [...(body.flats || []), { n: SP.n, r: 0.05, h: W.relief(body, SP.n) + 0.2 }];
    SP.mesaSun = sd;
  }
  const base = sc.cliff ? SP.cliff : sc.mesa ? { n: mv(SP.n, SP.mesaSun, -0.26 * 1.0), head: SP.mesaSun } : SP;
  if (!base || !base.n) return { error: 'no spot' };
  const s = sc.s != null ? sc.s : atS; // (km seaward of the coast)
  const n = sc.cliff || sc.mesa ? base.n : mv(base.n, base.head, 9 + s), head = base.head;
  const ground = sc.cliff || sc.mesa ? W.relief(body, n) : 0, alt = sc.alt / 1000, pitch = (sc.pitch * Math.PI) / 180;
  const g = V.mul(n, body.R + ground), fwd = V.norm(V.sub(head, V.mul(n, V.dot(head, n))));
  const P = V.add(g, V.mul(n, alt));
  const look = V.norm(V.add(V.mul(fwd, Math.cos(pitch)), V.mul(n, -Math.sin(pitch))));
  const rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  // (the ship hung well off to the side, 2 km up the star-side so it is never in the picture: the camera is leashed to it)
  sh.p = V.add(V.add(g, V.mul(n, Math.max(0.05, alt + 0.05))), V.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false;
  return { s: +s.toFixed(2), alt: sc.alt, ground: +(ground * 1000).toFixed(1) };
}, [BODY, sc, atS]);

const timing = (ms) => p.evaluate(async (ms) => {
  const { SpaceRenderer } = await import('/src/flight/render.js'), P = SpaceRenderer.prototype, T = { n: 0, frame: 0, ground: 0, readbacks: 0, last: null }, f0 = P.render;
  if (!P.__timed) {
    P.__timed = true;
    P.render = function (...a) { const t = performance.now(); const r = f0.apply(this, a); window.__T.frame += performance.now() - t; window.__T.n++; const g = this.stats && this.stats.gpuGround; if (g) { window.__T.ground += g.ms || 0; window.__T.last = g; } const fr = this.stats && this.stats.gpuFrame; if (fr) window.__T.readbacks = fr.readbacks; return r; };
  }
  window.__T = T;
  await new Promise((ok) => setTimeout(ok, ms));
  const n = Math.max(1, T.n);
  return { frames: T.n, frameMs: +(T.frame / n).toFixed(1), groundMs: +(T.ground / n).toFixed(2), readbacks: T.readbacks, flags: T.last && T.last.fx, tris: T.last && T.last.tris, draws: T.last && T.last.draws };
}, ms);

try {
  for (const w of WORLDS) {
    await freshPage();
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${w.system}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1${EXTRA}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
    await p.waitForTimeout(2500);
    await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
    await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* fine */ } });
    const spot = await findSpots(w.body);
    console.log(w.name, 'spots', JSON.stringify(spot));
    for (const sc of SCENES) {
      const atS = sc.depth ? spot.at[sc.depth] : 0, r = await put(w.body, sc, atS);
      await p.waitForFunction(async ([BODY]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } const b = window.__pilot.session.scene.byId[BODY]; return P.prepState(b).hi; }, [w.body], { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map for', w.body));
      await p.waitForTimeout(sc.alt > 1000 ? 3500 : 6000);
      let tm = null;
      if (TIME) tm = await timing(4000);
      const st = await p.evaluate(() => { const r = window.__pilot.renderer, s = r && r.stats || {}; return { sea: s.gpuSea && { ok: s.gpuSea.ok, reason: s.gpuSea.reason }, under: s.gpuUnder, ground: s.gpuGround && { ok: s.gpuGround.ok, reason: s.gpuGround.reason } }; });
      console.log('  stats', JSON.stringify(st));
      const file = path.join(OUT, `${w.name}-${sc.n}-${TAG}.png`);
      await p.screenshot({ path: file });
      console.log(path.relative(ROOT, file), JSON.stringify(r), tm ? JSON.stringify(tm) : '');
    }
  }
} finally { await browser.close(); srv.close(); }
