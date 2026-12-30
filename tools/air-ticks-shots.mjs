// The fence posts inside a giant's air (src/flight/air-ticks.js, hud.js airTicks), photographed in the real game (index.html; SwiftShader here, the machine's card with
// --realgpu): the ship put at a place in the giant's air, in its turning frame, its nose on a heading and pitch, its speed through the air held (the wind added, so it
// makes that airspeed), from its own bridge, the classic HUD on. The views (SHOTS): Mavis 1102 cruising level between the haze and the main deck (slow, cruising,
// fast: the 100 m, 1 km and 10 km posts), diving through the main deck's base, and level in the ice giant beside it; and the same with the posts off (--off: the
// "before"). Each shot's numbers (the airspeed, the spacing shown, the deck lines in reach, the HUD's ms) go into <out>/shots.json.
//
//   node tools/air-ticks-shots.mjs [--realgpu] [--out docs/air-ticks/shots] [--only mavis-level,ice-level] [--off] [--wait 2500]
//
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'air-ticks', 'shots'))), ONLY = opt('--only', '').split(',').filter(Boolean);
const SYSTEM = 'mw1:-1.0.0.11'; // (Mavis 1102 and the ice giant beside it, p5)
const OFF = args.includes('--off'), WAIT = +opt('--wait', REAL ? 2500 : 9000);
/**
 * Each view: the world ('mavis', or 'ice': the ice giant, p5), latitude and longitude (degrees; the longitude east of the point under the star, so it's day), height (km over
 * the 1-bar level), heading (degrees from north), pitch (degrees), airspeed (km/s along the nose, through the air).
 */
const SHOTS = {
  'mavis-slow': { world: 'mavis', lat: 10, lon: 30, km: 14, hd: 20, pitch: 2, air: 0.25 },
  'mavis-level': { world: 'mavis', lat: 10, lon: 30, km: 14, hd: 20, pitch: 2, air: 2.5 },
  'mavis-fast': { world: 'mavis', lat: 10, lon: 30, km: 14, hd: 20, pitch: 2, air: 25 },
  'mavis-dive': { world: 'mavis', lat: 10, lon: 30, km: -13.2, hd: 20, pitch: -40, air: 1.2 },
  'mavis-gap': { world: 'mavis', lat: 10, lon: 30, km: -26, hd: 20, pitch: -12, air: 1.5 },
  'ice-level': { world: 'ice', lat: 10, lon: 30, km: 10, hd: 20, pitch: 2, air: 2.5 },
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
      localStorage.setItem('space-wanderer.airTicks', off ? 'off' : 'both');
      // (the owner's target picture: the HIGH preset at 1X, on the card)
      localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', tone: 'filmic', bakedLight: true, planetshine: true, renderScale: 1, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true, navGrid: false }));
    } catch { /* fine */ }
  }, OFF);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console', m.type(), m.text().slice(0, 240)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}${REAL ? '&renderer=gpu&gpuframe=1' : '&gpureal=1&gpusea=1&gpuground=1&gpuframe=1'}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 480000 }).catch(() => console.log('no card frame: the processor draws'));
  await p.evaluate(() => window.__pilot.takeHelm());
  // the ship placed at the view's place in the giant's own turning frame, its nose on the heading and pitch
  const put = (s) => p.evaluate(async (s) => {
    const W = await import('/src/flight/world3d.js'), V = W.v3, pl = window.__pilot, sc = pl.session.scene, sh = pl.session.ship;
    const body = s.world === 'ice' ? sc.bodies.find((b) => b.id === 'p5') : sc.bodies.find((b) => b.b && b.b.authored === 'mavis');
    if (!body) return { none: true };
    pl.session.suit = null; pl.session.rover = null; pl.session.look = null; if (pl.session.fcam) pl.leaveFreeCam();
    sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.comms.length = 0;
    const D = Math.PI / 180, sun = W.latLon(body, W.toBody(body, V.norm(V.mul(body.c, -1)))), lon = sun.lon + s.lon * D;
    const n = W.atLatLon(body, s.lat * D, lon), ax = body.basis[2];
    let north = V.sub(ax, V.mul(n, V.dot(ax, n)));
    north = V.len(north) > 1e-9 ? V.norm(north) : body.basis[0];
    const east = V.cross(north, n), h = V.add(V.mul(north, Math.cos(s.hd * D)), V.mul(east, Math.sin(s.hd * D)));
    const f = V.norm(V.add(V.mul(h, Math.cos(s.pitch * D)), V.mul(n, Math.sin(s.pitch * D)))), r = V.norm(V.cross(f, n)), u = V.cross(r, f);
    Object.assign(sh, { fr: { kind: 'spin', id: body.id }, p: V.mul(n, body.R + s.km), v: V.mul(f, s.air), mode: 'normal', gear: false, throttle: 0, f, r, u, hull: 1 });
    window.__airHold = { p: sh.p.slice(), f, r, u, air: s.air };
    return { body: body.name, type: body.type || (body.b && body.b.type) || null, R: body.R };
  }, s);
  // (held where it was put while the frames settle, its velocity the wind's plus the airspeed along the nose: the posts stream, the view holds still)
  await p.evaluate(() => {
    if (window.__airHolding) return;
    window.__airHolding = setInterval(() => {
      const h = window.__airHold, sh = window.__pilot.session.ship;
      if (!h) return;
      const w = (sh.air && sh.air.wind) || [0, 0, 0];
      Object.assign(sh, { p: h.p.slice(), v: [w[0] + h.f[0] * h.air, w[1] + h.f[1] * h.air, w[2] + h.f[2] * h.air], f: h.f, r: h.r, u: h.u, hull: 1 });
    }, 16);
  });
  for (const [name, s] of list) {
    const where = await put(s);
    if (where.none) { console.log(name, 'no such world here'); continue; }
    await p.waitForTimeout(WAIT);
    const file = path.join(OUT, `${name}${OFF ? '-off' : ''}.png`);
    await p.screenshot({ path: file, timeout: 300000 });
    const st = await p.evaluate(async () => {
      const s = window.__pilot.dev.stats(), sh = window.__pilot.session.ship;
      let ticks = null;
      try { const A = await import('/src/flight/air-ticks.js'); ticks = A.lastAirTicks ? A.lastAirTicks() : null; } catch { /* the "before": no such module */ }
      return { readbacks: s.gpuFrame ? s.gpuFrame.readbacks : null, frameMs: s.frame ?? null, hudMs: s.hud ?? s.hudMs ?? null, bar: sh.air ? +sh.air.bar.toFixed(3) : null, alt: sh.air ? +sh.air.alt.toFixed(2) : null, windMS: sh.air ? Math.round(sh.air.windMS) : null, ticks };
    });
    report.shots[name] = { ...s, ...where, file: path.relative(ROOT, file), ...st };
    console.log(name, JSON.stringify(report.shots[name]));
  }
} finally { await browser.close(); srv.close(); }
const F = path.join(OUT, `shots${OFF ? '-off' : ''}.json`);
let was = {}; try { was = JSON.parse(fs.readFileSync(F, 'utf8')); } catch { /* none yet */ }
fs.writeFileSync(F, JSON.stringify({ ...report, shots: { ...(was.shots || {}), ...report.shots } }, null, 1) + '\n'); // (a run of a few views keeps the others')
console.log('wrote', path.relative(ROOT, F));
