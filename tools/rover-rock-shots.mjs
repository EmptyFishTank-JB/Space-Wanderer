// The rover and the rocks (src/flight/rockdrive.js), photographed in the real game: a medium stone climbed by a wheel (before, on it, past) and a
// boulder stopped against (just before, then stopped). The scene is the surface-shots.mjs one (index.html in headless Chromium, the free camera);
// the rover is stepped by the game's own flyStep at 60 Hz from a spot found for it, and stopped on the frame wanted.
//   node tools/rover-rock-shots.mjs [--out DIR] [--system ID] [--body p4]
//   -> DIR/rover-rock-<scene>.png (docs/surfaces by default)
// (the first lines below are surface-shots.mjs's description:)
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
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'surfaces'))), SYSTEM = opt('--system', 'mw1:0.-1.-1.4'), BODY = opt('--body', 'p4');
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
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
fs.mkdirSync(OUT, { recursive: true });
const GPU = args.includes('--gpu'); // (--gpu: the card's frame on a software card treated as a real one (?gpureal=1), the Trailglass Beetle model drawn by the card: docs/vehicles/beetle/)
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript((gpu) => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); if (gpu) localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ } }, GPU);
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });


/**
 * Find a rock and a way at it in the page, set the rover going for it and stop it on the wanted frame; the camera beside it (from its starboard, a
 * few meters out and up), looking at it. q: { what: 'stone' | 'boulder', frame: 'before' | 'on' | 'past' | 'stopped', ... }.
 */
const shotScene = (q) => p.evaluate(async ([q, BODY, SPOT]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), G = await import('/src/render/gfx.js'), RK = await import('/src/flight/rocks.js'), RD = await import('/src/flight/rockdrive.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, seed = body.seed || 1, R0 = body.R;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const Lb = W.toBody(body, W.v3.norm(W.v3.mul(body.c, -1)));
  let lon = 0, best = 9;
  for (let k = 0; k < 720; k++) { const d = Math.abs(W.v3.dot(W.atLatLon(body, SPOT[0], (k / 720) * 2 * Math.PI), Lb) - 0.6); if (d < best) { best = d; lon = (k / 720) * 2 * Math.PI; } }
  const ll0 = { lat: SPOT[0], lon }, stony = { rocky: 1, high_metal: 1, metal_rich: 1.1, icy: 0.6, ammonia: 0.5, earth_like: 0.35 }[body.b.type] ?? 0.7;
  const kind = q.what, cell = kind === 'boulder' ? 40 : 7, off = kind === 'boulder' ? 0 : 977, dens = (kind === 'boulder' ? 0.32 : 0.45) * stony, dth = cell / 1000 / R0;
  const dims = (rk) => rk.peak;
  const stepRover = (r, n, from, toward) => { for (let i = 0; i < n; i++) C.flyStep(sc, r, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, 1 / 60); };
  const make = (la, lo, rk, bearing, v, aim) => {
    const top = rk.verts[2 * rk.N], at = (e, n) => W.atLatLon(body, la + (top[1] + n) / (R0 * 1000), lo + (top[0] + e) / (R0 * 1000 * Math.cos(la)));
    const dx = Math.cos(bearing), dy = Math.sin(bearing), off2 = aim ? 1.688 : 0, /* (the starboard track: the Trailglass Beetle model's half track, 1.688 m) */ from = q.from || 14;
    const start = at(dx * from - dy * off2, dy * from + dx * off2), east = W.v3.norm(W.v3.cross(body.basis[2], start)), north = W.v3.cross(start, east);
    const r = C.makeCraft('rover', [0, 0, 0]); C.placeOnGround(sc, r, body.id, start, W.v3.add(W.v3.mul(east, -dx), W.v3.mul(north, -dy)));
    r.assist = true; r.throttle = 0; r.speedRover = v / 1000;
    return r;
  };
  // the rock: the first in the stretch of the right size (and, for a boulder, one that stops it from the way tried)
  const i0 = Math.floor(ll0.lat / dth);
  let pick = null;
  for (let di = 0; di < 400 && !pick; di++) {
    const i = i0 + (di % 2 ? 1 : -1) * ((di + 1) >> 1), dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), j0 = Math.floor(ll0.lon / dph);
    for (let dj = -200; dj <= 200 && !pick; dj++) {
      const j = j0 + dj;
      if (G.hash(i, j, seed + off) >= dens) continue;
      const rk = RK.rockOf(kind, i, j, seed), la = (i + G.hash(i, j, seed + 11)) * dth, lo = (j + G.hash(i, j, seed + 12)) * dph;
      if (kind === 'stone' ? !(rk.peak > 0.44 && rk.peak < 0.6) : !(rk.peak > 3.2)) continue;
      // (the way at it: for a boulder, one that ends stopped against it; for a stone, the wheel climbs it, the pitch most the frame wanted)
      for (let k = 0; k < 8 && !pick; k++) {
        const bearing = (k * Math.PI) / 4, r = make(la, lo, rk, bearing, q.v || 16, kind === 'stone' ? 1 : 0);
        let maxP = 0, maxAt = 0, eMax = 0, hit = -1;
        for (let t = 0; t < 360; t++) {
          stepRover(r, 1);
          const n = W.v3.norm(r.p), pitch = Math.abs(Math.asin(W.v3.dot(r.f, n)));
          if (pitch > maxP) { maxP = pitch; maxAt = t; }
          eMax = Math.max(eMax, ...(r.rockE || [0]));
          if (hit < 0 && (r.impact || 0) > 8) hit = t;
          r.impact = 0; r.rockJolt = 0; r.rockHit = 0;
        }
        if (kind === 'stone' && eMax > 0.4 && eMax < 0.7 && maxP > 0.03) pick = { la, lo, rk, bearing, maxAt, eMax };
        if (kind === 'boulder' && eMax < 0.9 && Math.abs(r.speedRover) * 1000 < 3 && hit > 0) pick = { la, lo, rk, bearing, maxAt: hit, eMax };
      }
    }
  }
  if (!pick) return { error: 'no rock found' };
  // (run it again to the frame: before the rock, on it (the most pitch), past it; against the boulder: just before it hits, and once it has stopped)
  const at0 = { before: pick.maxAt - 26, on: pick.maxAt, past: pick.maxAt + 34, stopped: pick.maxAt + 70 }[q.frame] ?? pick.maxAt;
  const r = make(pick.la, pick.lo, pick.rk, pick.bearing, q.v || 16, kind === 'stone' ? 1 : 0);
  stepRover(r, Math.max(0, at0));
  pl.session.rover = r;
  const far = W.v3.norm(W.v3.add(W.v3.norm(r.p), W.v3.mul(r.f, -0.5 / R0)));
  sh.gear = true; C.placeOnGround(sc, sh, body.id, far, r.f); sh.v = [0, 0, 0];
  // the camera: from the rover's starboard (and a little ahead), out `side` m, up `lift` m, looking at its middle
  const n = W.v3.norm(r.p), mid = W.v3.add(W.v3.add(r.p, W.v3.mul(r.u, 0.0009)), W.v3.mul(r.f, (q.look || 0) / 1000)), P = W.v3.add(mid, W.v3.add(W.v3.mul(r.r, (q.side || 7.5) / 1000), W.v3.add(W.v3.mul(r.f, (q.ahead || 1.5) / 1000), W.v3.mul(n, (q.lift || 1.6) / 1000))));
  const look = W.v3.norm(W.v3.sub(mid, P)), rr = W.v3.norm(W.v3.cross(look, n)), uu = W.v3.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: W.v3.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, W.v3.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  return { peak: pick.rk.peak, eMax: pick.eMax, bearing: pick.bearing, frame: at0, v: Math.abs(r.speedRover) * 1000, hull: r.impact || 0, pitch: Math.asin(W.v3.dot(r.f, n)) * 180 / Math.PI };
}, [q, BODY, SPOT]);
const shot = async (name) => { const file = path.join(OUT, `rover-rock-${GPU ? 'beetle-' : ''}${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };

try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}${GPU ? '&gpureal=1' : ''}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  if (GPU) await p.waitForFunction(() => window.__pilot.dev && window.__pilot.dev.frameOn(), null, { timeout: 120000 }).catch(() => console.log('the card frame did not come on'));
  if (GPU) await p.evaluate(() => import('/src/vehicles/trailglass.js').then((T) => T.loadBeetle()));
  for (const [name, q] of [
    ['stone-before', { what: 'stone', frame: 'before', side: 5.5, ahead: 7, lift: 1.4, look: 2.5 }],
    ['stone-climbing', { what: 'stone', frame: 'on', side: 5.5, ahead: 7, lift: 1.4, look: 2.5 }],
    ['stone-past', { what: 'stone', frame: 'past', side: 5.5, ahead: 7, lift: 1.4, look: 2.5 }],
    ['boulder-approach', { what: 'boulder', frame: 'before', from: 22, side: 6, lift: 2.2, ahead: 9, look: 3 }],
    ['boulder-stopped', { what: 'boulder', frame: 'stopped', from: 22, side: 6, lift: 2.2, ahead: 9, look: 3 }],
  ]) {
    const r = await shotScene(q);
    console.log(name, JSON.stringify(r));
    await p.waitForTimeout(1800);
    await shot(name);
  }
} finally { await browser.close(); srv.close(); }
