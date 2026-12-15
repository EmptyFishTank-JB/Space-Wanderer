// Planet ground and rocks, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), the free camera put where the picture wants it (matched, in the world's own frame), the
// frames taken at 3x (960x540 of the game's 320x180). Run it from the tree to be photographed, so the same script makes the
// "before" and the "after".
//
//   node tools/surface-shots.mjs --tag before|after [--out DIR] [--system ID] [--body p4] [--measure]
//   -> DIR/surface-<scene>-<tag>.png for low flight, a landed ship, a boulder close up, and the rover on the ground; --measure prints frame times
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'surfaces'))), TAG = opt('--tag', 'after'), SYSTEM = opt('--system', 'mw1:0.-1.-1.4'), BODY = opt('--body', 'p4'), MEASURE = args.includes('--measure');
const SPOT = [0.2, 1.1]; // (latitude, longitude, rad: boulders within a few hundred meters on the rocky world of that system)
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
p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });

/**
 * One scene: what stands on the ground at SPOT (nothing, the rover, the ship landed), and the free camera `back` m behind a point `lift` m
 * over the ground there (looking `pitch` rad down, along the heading `hd`, rad from east toward north). Returns the heights it found.
 */
const scene = (q) => p.evaluate(async ([q, BODY, SPOT]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY];
  const sh = pl.session.ship;
  // (the ship out of the dock and flying: what the developer's ocean address does first)
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  // (a spot at the latitude where the star stands about 37 degrees up: the pictures in daylight; the heading by hd rad from across the light)
  const Lb = W.toBody(body, W.v3.norm(W.v3.mul(body.c, -1)));
  let lon = 0, best = 9;
  for (let k = 0; k < 720; k++) { const d = Math.abs(W.v3.dot(W.atLatLon(body, SPOT[0], (k / 720) * 2 * Math.PI), Lb) - 0.6); if (d < best) { best = d; lon = (k / 720) * 2 * Math.PI; } }
  const n = W.atLatLon(body, SPOT[0], lon), side = W.v3.norm(W.v3.cross(n, Lb)), fore = W.v3.cross(side, n);
  const head = W.v3.add(W.v3.mul(side, Math.cos(q.hd)), W.v3.mul(fore, Math.sin(q.hd)));
  if (q.what === 'rover') { const r = C.makeCraft('rover', [0, 0, 0]); C.placeOnGround(sc, r, body.id, n, head); pl.session.rover = r; }
  // (the ship stands on the spot for its own picture; in the others it's parked 400 m behind the camera, so the game has the world as its near ground)
  const far = W.v3.norm(W.v3.add(n, W.v3.mul(head, -0.4 / body.R)));
  sh.gear = true; C.placeOnGround(sc, sh, body.id, q.what === 'ship' ? n : far, head); sh.v = [0, 0, 0];
  let tn = n;
  if (q.what === 'rocks') {
    // (the biggest boulder within a few cells of the spot, found as the game finds them: a 40 m grid from the world's seed, one at most to a cell)
    const G = await import('/src/render/gfx.js'), ll = W.latLon(body, n), dth = 40 / 1000 / body.R, seed = body.seed || 1, dens = 0.32 * ({ rocky: 1, high_metal: 1, metal_rich: 1.1, icy: 0.6, ammonia: 0.5, earth_like: 0.35 }[body.b.type] ?? 0.7);
    let big = -1;
    for (let i = Math.floor(ll.lat / dth) - 3; i <= Math.floor(ll.lat / dth) + 3; i++) {
      const dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth));
      for (let j = Math.floor(ll.lon / dph) - 3; j <= Math.floor(ll.lon / dph) + 3; j++) {
        if (G.hash(i, j, seed) >= dens) continue;
        const h1 = G.hash(i, j, seed + 13);
        if (h1 > big) { big = h1; tn = W.atLatLon(body, (i + G.hash(i, j, seed + 11)) * dth, (j + G.hash(i, j, seed + 12)) * dph); }
      }
    }
  }
  const g = W.v3.mul(tn, body.R + W.relief(body, tn)), fwd = W.v3.norm(W.v3.sub(head, W.v3.mul(tn, W.v3.dot(head, tn))));
  const P = W.v3.add(g, W.v3.add(W.v3.mul(fwd, -q.back / 1000), W.v3.mul(tn, q.lift / 1000)));
  const look = W.v3.norm(W.v3.add(W.v3.mul(fwd, Math.cos(q.pitch)), W.v3.mul(tn, -Math.sin(q.pitch))));
  const rr = W.v3.norm(W.v3.cross(look, tn)), uu = W.v3.cross(rr, look);
  const fc = pl.session.fcam; // (this game's frames: r = f x u)
  Object.assign(fc, { p: W.v3.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, W.v3.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  return { h: W.relief(body, n), top: W.boulderTop(body, n), fc: !!pl.session.fcam };
}, [q, BODY, SPOT]);
const shot = async (name) => { const file = path.join(OUT, `surface-${name}-${TAG}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
/**
 * Time the renderer's own work over `ms` of real time: the module's SpaceRenderer.render (the whole frame), ground and detail (the mesh and
 * the rocks and plants) wrapped, summed per call; the mean ms per frame of each.
 */
const frames = (ms) => p.evaluate(async (ms) => {
  const { SpaceRenderer } = await import('/src/flight/render.js'), P = SpaceRenderer.prototype, T = { render: 0, ground: 0, detail: 0 }, N = { render: 0, ground: 0, detail: 0 }, S = { render: [], ground: [], detail: [] }, orig = {}, median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);
  for (const k of Object.keys(T)) { orig[k] = P[k]; P[k] = function (...a) { const t = performance.now(); try { return orig[k].apply(this, a); } finally { const d = performance.now() - t; T[k] += d; N[k]++; S[k].push(d); } }; }
  await new Promise((ok) => setTimeout(ok, ms));
  for (const k of Object.keys(T)) P[k] = orig[k];
  return { frames: N.render, render: T.render / N.render, ground: T.ground / N.render, detail: T.detail / N.render, med: median(S.render), medGround: median(S.ground), medDetail: median(S.detail) };
}, ms);

try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  const SC = [
    ['flight', { what: null, hd: 0.5, back: 0, lift: 14, pitch: 0.16 }],
    ['ship', { what: 'ship', hd: 0.5, back: 150, lift: 22, pitch: 0.12 }],
    ['rocks', { what: 'rocks', hd: 3.6, back: 22, lift: 3, pitch: 0.14 }],
    ['rover', { what: 'rover', hd: 0.5, back: 9, lift: 3.2, pitch: 0.16 }],
  ];
  for (const [name, q] of SC) {
    const r = await scene(q);
    await p.waitForTimeout(1800);
    await shot(name);
    if (MEASURE) { await p.waitForTimeout(500); const f = await frames(4000); console.log(`${name}: ${f.frames} frames; ms per frame, mean (median): render ${f.render.toFixed(2)} (${f.med.toFixed(2)}), ground mesh ${f.ground.toFixed(2)} (${f.medGround.toFixed(2)}), of it rocks and plants ${f.detail.toFixed(2)} (${f.medDetail.toFixed(2)})`); }
  }
} finally { await browser.close(); srv.close(); }
