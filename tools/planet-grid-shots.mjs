// The world's navigational grid (src/flight/planet-grid.js, gpu-grid.js), photographed in the real game (index.html; SwiftShader here, the machine's card
// with --realgpu): the ship flown by hand at a place over a world, from its own bridge, the HUD on. The views (SHOTS): from orbit facing the ground, at a
// middling height where the ground's grid and the sky's meet, mid-air facing the horizon, near the ground facing up, along a meridian, at a pole (from
// orbit and from low down), inside Mavis 1102's air and over its cloud tops; and the same views with NAV GRID off (--off). The renderer's numbers for the
// grid's pass go with each (stats.gpuGrid: its ms, the spacing, the ground's share) into <out>/shots.json.
//
//   node tools/planet-grid-shots.mjs [--realgpu] [--out docs/planet-grid/shots] [--only orbit,pole] [--off] [--wait 2500]
//
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'planet-grid', 'shots'))), ONLY = opt('--only', '').split(',').filter(Boolean);
const SYSTEM = 'mw1:-1.0.0.11'; // (Mavis 1102's: Tamsin, the settled Earth-like world, and the giant)
const OFF = args.includes('--off'), WAIT = +opt('--wait', REAL ? 1500 : 8000);
/**
 * Each view: the world ('rocky': Tamsin, the settled Earth-like world; 'giant': Mavis 1102), latitude and longitude (degrees; the longitude east of the point under the star, so the place is
 * lit, unless abs), height (km over the ground), heading (degrees from north), pitch (degrees).
 */
const SHOTS = {
  orbit: { world: 'rocky', lat: 25, lon: 40, km: 900, hd: 30, pitch: -55 },
  middle: { world: 'rocky', lat: 25, lon: 40, km: 14, hd: 30, pitch: -12 },
  horizon: { world: 'rocky', lat: 25, lon: 40, km: 2, hd: 60, pitch: 6 },
  up: { world: 'rocky', lat: 25, lon: 40, km: 0.4, hd: 60, pitch: 72 },
  meridian: { world: 'rocky', lat: 10, lon: 0.002, abs: true, km: 1.5, hd: 0, pitch: 22 },
  'pole-orbit': { world: 'rocky', lat: 78, lon: 10, km: 700, hd: 0, pitch: -50 },
  'pole-low': { world: 'rocky', lat: 89.97, lon: 10, km: 1.5, hd: 0, pitch: 40 },
  'mavis-air': { world: 'giant', lat: 10, lon: 30, km: 60, hd: 20, pitch: 18 },
  'mavis-tops': { world: 'giant', lat: 10, lon: 30, km: 1400, hd: 20, pitch: -35 },
};
const list = Object.entries(SHOTS).filter(([k]) => !ONLY.length || ONLY.includes(k));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });
const report = { card: REAL ? 'real GPU' : 'SwiftShader (software: its times say nothing of a card)', off: OFF, shots: {} };
try {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript((off) => {
    try {
      localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic');
      localStorage.removeItem('space-wanderer.fov'); localStorage.setItem('space-wanderer.renderScale', '1');
      // (the owner's target picture: the HIGH preset at 1X, on the card)
      localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', tone: 'filmic', bakedLight: true, planetshine: true, renderScale: 1, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true, navGrid: !off }));
    } catch { /* fine */ }
  }, OFF);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' || /grid/i.test(m.text())) console.log('console', m.type(), m.text().slice(0, 240)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}${REAL ? '&renderer=gpu&gpuframe=1' : '&gpureal=1&gpusea=1&gpuground=1&gpuframe=1'}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 480000 }).catch(() => console.log('no card frame: the processor draws'));
  await p.evaluate(() => window.__pilot.takeHelm());
  // the ship placed at the view's place, held still, its nose on the heading and pitch, in the world's own turning frame
  const put = (s) => p.evaluate(async (s) => {
    const W = await import('/src/flight/world3d.js'), V = W.v3, pl = window.__pilot, sc = pl.session.scene, sh = pl.session.ship;
    const body = s.world === 'giant' ? sc.bodies.find((b) => b.b && b.b.authored === 'mavis') : sc.bodies.find((b) => b.b && b.b.authored === 'tamsin') || sc.bodies.find((b) => W.solid(b) && b.relief > 0 && b.seas);
    if (!body) return { none: true };
    pl.session.suit = null; pl.session.rover = null; pl.session.look = null; if (pl.session.fcam) pl.leaveFreeCam();
    sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.comms.length = 0;
    const D = Math.PI / 180, sun = W.latLon(body, W.toBody(body, V.norm(V.mul(body.c, -1)))), lon = s.abs ? s.lon * D : sun.lon + s.lon * D;
    const n = W.atLatLon(body, s.lat * D, lon), ax = body.basis[2];
    let north = V.sub(ax, V.mul(n, V.dot(ax, n)));
    north = V.len(north) > 1e-9 ? V.norm(north) : body.basis[0];
    const east = V.cross(north, n), h = V.add(V.mul(north, Math.cos(s.hd * D)), V.mul(east, Math.sin(s.hd * D)));
    const f = V.norm(V.add(V.mul(h, Math.cos(s.pitch * D)), V.mul(n, Math.sin(s.pitch * D)))), r = V.norm(V.cross(f, n)), u = V.cross(r, f);
    const ground = W.solid(body) ? Math.max(0, W.relief(body, n)) : 0;
    Object.assign(sh, { fr: { kind: 'spin', id: body.id }, p: V.mul(n, body.R + ground + s.km), v: [0, 0, 0], mode: 'normal', gear: false, throttle: 0, f, r, u });
    window.__gridHold = { p: sh.p.slice(), f, r, u };
    return { body: body.name, R: body.R, lonDeg: +(((lon / D + 540) % 360) - 180).toFixed(3) };
  }, s);
  // (held where it was put while the frames settle: gravity would pull it down)
  await p.evaluate(() => { if (window.__gridHolding) return; window.__gridHolding = setInterval(() => { const h = window.__gridHold, sh = window.__pilot.session.ship; if (h) Object.assign(sh, { p: h.p.slice(), v: [0, 0, 0], f: h.f, r: h.r, u: h.u }); }, 16); });
  for (const [name, s] of list) {
    const where = await put(s);
    if (where.none) { console.log(name, 'no such world here'); continue; }
    await p.waitForTimeout(WAIT);
    const file = path.join(OUT, `${name}${OFF ? '-off' : ''}.png`);
    await p.screenshot({ path: file, timeout: 300000 });
    const st = await p.evaluate(() => { const s = window.__pilot.dev.stats(); return { gpuGrid: s.gpuGrid || null, readbacks: s.gpuFrame ? s.gpuFrame.readbacks : null, frameMs: s.frame ?? null }; });
    report.shots[name] = { ...s, ...where, file: path.relative(ROOT, file), ...st };
    console.log(name, JSON.stringify(report.shots[name]));
  }
} finally { await browser.close(); srv.close(); }
const F = path.join(OUT, `shots${OFF ? '-off' : ''}.json`);
let was = {}; try { was = JSON.parse(fs.readFileSync(F, 'utf8')); } catch { /* none yet */ }
fs.writeFileSync(F, JSON.stringify({ ...report, shots: { ...(was.shots || {}), ...report.shots } }, null, 1) + '\n'); // (a run of a few views keeps the others')
console.log('wrote', path.relative(ROOT, F));
