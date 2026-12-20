// The near ground from 300 km down to the surface, in the real game (index.html in headless Chromium on the card, SwiftShader here; the free camera put where the picture wants it), over a COAST of the
// sunlit side so the ground's color, its light and its shore all show: the series 296 km (just under the switch), 100 km, 20 km, 2 km and on the ground, and a handoff pair just above and below the switch from the world's ball
// to the near mesh (min(300 km, 8% of the radius)). The same script makes the "before" (--look old: the per-triangle look, ?nearlook=0) and the "after" (--look new, the crisp look).
//   node tools/near-shots.mjs [--out docs/worlds/near] [--look new|old|noseam] [--worlds earth1:mw1:-1.-7.3.2:p4,earth2:mw1:6.-4.6.4:p2,rocky1:mw1:4.-7.1.3:p1] [--only a300,d2] [--time]
//   -> <out>/<name>-<step>-<look>.png; --time prints the frame's and the card's ground pass's milliseconds (SwiftShader: relative, not a card's) and the readbacks a frame
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'near'))), LOOK = opt('--look', 'new'), TIME = args.includes('--time');
const WORLDS = opt('--worlds', 'earth1:mw1:-1.-7.3.2:p4,earth2:mw1:6.-4.6.4:p2,rocky1:mw1:4.-7.1.3:p1').split(',').map((s) => { const [name, ...r] = s.split(':'); return { name, body: r.pop(), system: r.join(':') }; });
const ONLY = opt('--only', '') ? opt('--only', '').split(',') : null;
// (km over the ground, and how far the eye looks down: high up it looks out over the coast, near the ground it looks along it)
const STEPS = [
  { n: 'a300', km: 296, pitch: 0.62 }, { n: 'b100', km: 100, pitch: 0.5 }, { n: 'c20', km: 20, pitch: 0.38 }, { n: 'd2', km: 2, pitch: 0.26 }, { n: 'e0', km: 0.03, pitch: 0.06 },
  { n: 'hoAbove', km: 'switch*1.04', pitch: 0.62 }, { n: 'hoBelow', km: 'switch*0.96', pitch: 0.62 },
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
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /near ground/i.test(m.text())) console.log('console:', m.text().slice(0, 240)); });

/** The spot: land a few km inland of a coast on the sunlit side (the heading toward the sea), found once a world. Returns { n, head, coast } in the page's world3d terms (stored on window). */
const findSpot = (BODY) => p.evaluate(async ([BODY]) => {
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
      const head = V.norm(V.sub(t, V.mul(spot, V.dot(t, spot))));
      best = { n: spot, head, coast: lo };
    }
  }
  if (!best) { // (no sea: a barren world: a sunlit spot and any heading)
    for (let k = 0; k < 720; k++) { const lon = (k / 720) * 2 * Math.PI, n = W.atLatLon(body, 0.3, lon); if (Math.abs(V.dot(n, Lb) - 0.6) < 0.05) { const east = V.norm(V.cross([0, 1, 0], n)); best = { n, head: V.norm(V.add(V.mul(east, 0.8), V.mul(V.cross(n, east), 0.6))), coast: null }; break; } }
  }
  window.__spot = best;
  return best && { coast: best.coast, R: body.R };
}, [BODY]);

/** The free camera `km` over the ground at the spot, `pitch` rad down along its heading, the ship parked on the ground behind it so the game has the world as its near ground. */
const put = (BODY, km, pitch) => p.evaluate(async ([BODY, km, pitch]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const { n, head } = window.__spot, sw = Math.min(300, body.R * 0.08);
  const alt = typeof km === 'string' ? sw * Number(km.split('*')[1]) : km;
  const g = V.mul(n, body.R + W.relief(body, n)), fwd = V.norm(V.sub(head, V.mul(n, V.dot(head, n))));
  const P = V.add(g, V.add(V.mul(fwd, -Math.max(0, alt * 0.8) / 1000 * 0), V.mul(n, alt)));
  const look = V.norm(V.add(V.mul(fwd, Math.cos(pitch)), V.mul(n, -Math.sin(pitch))));
  const rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  if (alt >= 0.5) { sh.p = V.add(P, V.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; } // (high up: the ship hung beside the camera, which is leashed to it)
  else { const far = V.norm(V.add(V.add(n, V.mul(fwd, -0.4 / body.R)), V.mul(rr, 0.3 / body.R))); sh.gear = true; C.placeOnGround(sc, sh, body.id, far, head); sh.v = [0, 0, 0]; } // (low: parked on the ground 400 m behind and a little aside, so the game has the world as its near ground)
  return { alt: +alt.toFixed(2), sw: +sw.toFixed(1) };
}, [BODY, km, pitch]);

/** Wrap the renderer's frame and the card's ground (once), and report what a few seconds of frames cost. */
const timing = (ms) => p.evaluate(async (ms) => {
  const { SpaceRenderer } = await import('/src/flight/render.js'), P = SpaceRenderer.prototype, T = { n: 0, frame: 0, ground: 0, readbacks: 0, last: null }, f0 = P.render;
  if (!P.__timed) {
    P.__timed = true;
    P.render = function (...a) { const t = performance.now(); const r = f0.apply(this, a); window.__T.frame += performance.now() - t; window.__T.n++; const g = this.stats && this.stats.gpuGround; if (g) { window.__T.ground += g.ms || 0; window.__T.last = g; } const fr = this.stats && this.stats.gpuFrame; if (fr) window.__T.readbacks = fr.readbacks; return r; };
  }
  window.__T = T;
  await new Promise((ok) => setTimeout(ok, ms));
  const n = Math.max(1, T.n);
  return { frames: T.n, frameMs: +(T.frame / n).toFixed(1), groundMs: +(T.ground / n).toFixed(2), last: T.last && { ok: T.last.ok, tris: T.last.tris, grids: T.last.grids, bytes: T.last.bytes, crisp: T.last.crisp, layers: T.last.layers }, readbacks: T.readbacks };
}, ms);

try {
  for (const w of WORLDS) {
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${w.system}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1${LOOK === 'old' ? '&nearlook=0' : LOOK === 'noseam' ? '&seamless=0' : ''}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
    await p.waitForTimeout(2500);
    await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
    await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* (before world-prep.js) */ } });
    const spot = await findSpot(w.body);
    console.log(w.name, 'spot', JSON.stringify(spot));
    if (!spot) continue;
    for (const s of STEPS) {
      const r = await put(w.body, s.km, s.pitch);
      await p.waitForFunction(async ([BODY]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } const b = window.__pilot.session.scene.byId[BODY]; return P.prepState(b).hi || (b.b.type === 'gas_giant'); }, [w.body], { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map for', w.body));
      await p.waitForTimeout(2600);
      let tm = null;
      if (TIME) tm = await timing(4000);
      if (process.env.DBG) { await p.evaluate((d) => { globalThis.__groundDbg = d; }, +process.env.DBG); await p.waitForTimeout(1500); } const file = path.join(OUT, `${w.name}-${s.n}-${LOOK}${process.env.DBG ? 'dbg' + process.env.DBG : ''}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file), JSON.stringify(r), tm ? JSON.stringify(tm) : '');
    }
  }
} finally { await browser.close(); srv.close(); }
