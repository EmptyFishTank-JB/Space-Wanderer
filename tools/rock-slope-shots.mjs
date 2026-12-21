// A boulder on a slope with the rover against it (terrain contract fix 0: drawn vs felt rocks on slopes), photographed in the real game: the same scene as
// rover-rock-shots.mjs, on ground made steeper (the body's relief times --steep, 4 by default, in the page only) so a boulder stands on 20-30 degrees. The rover is driven at it by
// the game's own flyStep until it stops (or the frames run out). Run it from the tree to be photographed, so the same script makes the "before" and the "after".
//   node tools/rock-slope-shots.mjs --tag before|after [--out DIR] [--system ID] [--body p4] [--steep 4]
//   -> DIR/rock-slope-<tag>-<view>.png, and prints the felt crown height and the drawn one at the rover's contact
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'terrain', 'rock-slope-fix'))), SYSTEM = opt('--system', 'mw1:0.-1.-1.4'), BODY = opt('--body', 'p4');
const TAG = opt('--tag', 'after'), STEEP = Number(opt('--steep', '4')), SPOT = [0.2, 1.1]; // (latitude, longitude, rad: boulders within a few hundred meters on the rocky world of that system)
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
 * Steepen the world, find a big boulder standing on 18-30 degrees, drive the rover at it (the way that ends it stopped against it, else the first), and put the camera beside it.
 * Returns the numbers too: along the line through the rock's center and down the slope, the drawn facet's height over the ground below it and the height boulderTop feels there.
 */
const shotScene = (q) => p.evaluate(async ([q, BODY, SPOT, STEEP]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), G = await import('/src/render/gfx.js'), RK = await import('/src/flight/rocks.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, seed = body.seed || 1, R0 = body.R;
  if (!body._steepened) { body.relief *= STEEP; body._steepened = true; }
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const Lb = W.toBody(body, W.v3.norm(W.v3.mul(body.c, -1)));
  let lon = 0, best = 9;
  for (let k = 0; k < 720; k++) { const d = Math.abs(W.v3.dot(W.atLatLon(body, SPOT[0], (k / 720) * 2 * Math.PI - Math.PI), Lb) - 0.6); if (d < best) { best = d; lon = (k / 720) * 2 * Math.PI - Math.PI; } }
  const stony = { rocky: 1, high_metal: 1, metal_rich: 1.1, icy: 0.6, ammonia: 0.5, earth_like: 0.35 }[body.b.type] ?? 0.7, dth = 40 / 1000 / R0, i0 = Math.floor(SPOT[0] / dth), dens = 0.32 * stony;
  const frameOf = (nn) => { const east = W.v3.norm(W.v3.cross(body.basis[2], nn)); return { east, north: W.v3.cross(nn, east) }; };
  const stepRover = (r, n) => { for (let i = 0; i < n; i++) C.flyStep(sc, r, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, 1 / 60); };
  let pick = null;
  for (let di = 0; di < 600 && !pick; di++) {
    const i = i0 + (di % 2 ? 1 : -1) * ((di + 1) >> 1), dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), j0 = Math.floor(lon / dph);
    for (let dj = -200; dj <= 200 && !pick; dj++) {
      const j = j0 + dj;
      if (G.hash(i, j, seed) >= dens) continue;
      const rk = RK.rockOf('boulder', i, j, seed), la = (i + G.hash(i, j, seed + 11)) * dth, lo = (j + G.hash(i, j, seed + 12)) * dph, nn = W.atLatLon(body, la, lo);
      const sl = W.slopeAt(body, nn, 0.006) * 180 / Math.PI;
      if (lo > Math.PI - 0.01 || rk.peak < 3.2 || sl < 18 || sl > 30 || W.wetAt(body, nn)) continue;
      pick = { rk, la, lo, nn, sl };
    }
  }
  if (!pick) return { error: 'no boulder on a slope found' };
  const { rk, nn } = pick, fr = frameOf(nn), Gp = W.v3.mul(nn, R0 + W.relief(body, nn));
  // the slope's downhill direction in the rock's frame (east, north): the way the relief falls
  const h = (x, y) => W.relief(body, W.v3.norm(W.v3.add(Gp, W.v3.mul(W.v3.add(W.v3.mul(fr.east, x), W.v3.mul(fr.north, y)), 0.001))));
  const gx = (h(2, 0) - h(-2, 0)) / 0.004, gy = (h(0, 2) - h(0, -2)) / 0.004, gl = Math.hypot(gx, gy) || 1, down = [-gx / gl, -gy / gl];
  // along the downhill line: facet z (the same facets rockHeight reads) and the drawn height over the ground below it, against what boulderTop feels there
  const rows = [];
  for (const m of [-6, -4, -2, 0, 2, 4, 6]) {
    const x = down[0] * m, y = down[1] * m, z = RK.rockHeight(rk, x, y);
    if (z <= 0.05) continue;
    const Pt = W.v3.add(Gp, W.v3.mul(W.v3.add(W.v3.mul(fr.east, x), W.v3.mul(fr.north, y)), 0.001)), qd = W.v3.norm(Pt);
    const drawn = (W.v3.dot(W.v3.add(Pt, W.v3.mul(nn, z / 1000)), qd) - R0 - W.relief(body, qd)) * 1000;
    rows.push({ m, facetZ: +z.toFixed(2), drawnOverGround: +drawn.toFixed(2), felt: +(W.boulderTop(body, qd) * 1000).toFixed(2) });
  }
  // the rover, driven at the rock from the uphill side or the downhill one (the first that ends stopped against it)
  const make = (bearing) => {
    const dx = Math.cos(bearing), dy = Math.sin(bearing), from = q.from || 16;
    const start = W.v3.norm(W.v3.add(Gp, W.v3.mul(W.v3.add(W.v3.mul(fr.east, dx * from), W.v3.mul(fr.north, dy * from)), 0.001)));
    const r = C.makeCraft('rover', [0, 0, 0]); C.placeOnGround(sc, r, body.id, start, W.v3.add(W.v3.mul(fr.east, -dx), W.v3.mul(fr.north, -dy)));
    r.assist = true; r.throttle = 0; r.speedRover = 0.016;
    return r;
  };
  let bearing = 0, stopAt = 200;
  const down0 = Math.atan2(down[1], down[0]);
  for (const b of [down0 + Math.PI, down0, down0 + Math.PI / 2, down0 - Math.PI / 2]) {
    const r = make(b); let hit = -1;
    for (let t = 0; t < 420; t++) { stepRover(r, 1); if (hit < 0 && (r.impact || 0) > 8) hit = t; r.impact = 0; r.rockJolt = 0; r.rockHit = 0; }
    if (hit > 0 && Math.abs(r.speedRover) * 1000 < 3) { bearing = b; stopAt = 420; break; }
    bearing = b;
  }
  const r = make(bearing); stepRover(r, stopAt);
  pl.session.rover = r;
  const far = W.v3.norm(W.v3.add(W.v3.norm(r.p), W.v3.mul(r.f, -0.5 / R0)));
  sh.gear = true; C.placeOnGround(sc, sh, body.id, far, r.f); sh.v = [0, 0, 0];
  // the camera: beside the rover's starboard, out `side` m, up `lift` m, looking at its middle (a side view of the slope's profile)
  const n = W.v3.norm(r.p), mid = W.v3.add(W.v3.add(r.p, W.v3.mul(r.u, 0.0009)), W.v3.mul(r.f, (q.look || 0) / 1000)), P = W.v3.add(mid, W.v3.add(W.v3.mul(r.r, (q.side || 9) / 1000), W.v3.add(W.v3.mul(r.f, (q.ahead || 1.5) / 1000), W.v3.mul(n, (q.lift || 2) / 1000))));
  const look = W.v3.norm(W.v3.sub(mid, P)), rr = W.v3.norm(W.v3.cross(look, n)), uu = W.v3.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: W.v3.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, W.v3.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  return { slopeDeg: +pick.sl.toFixed(1), peak: +rk.peak.toFixed(2), s0: +rk.s0.toFixed(2), bearingDeg: +(bearing * 180 / Math.PI).toFixed(0), speed: +(Math.abs(r.speedRover) * 1000).toFixed(2), rows };
}, [q, BODY, SPOT, STEEP]);
const shot = async (name) => { const file = path.join(OUT, `rock-slope-${TAG}-${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };

try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
  await p.waitForTimeout(2500);
  await p.evaluate(([B, S]) => { const b = window.__pilot.session.scene.byId[B]; if (!b._steepened) { b.relief *= S; b._steepened = true; } }, [BODY, STEEP]); // (before any ground frame, so nothing is cached at the old height)
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  for (const [name, q] of [
    ['side', { side: 9, lift: 2, ahead: 1.5, look: 1.5 }],
    ['close', { side: 5, lift: 1.2, ahead: 2.5, look: 2.5 }],
  ]) {
    const r = await shotScene(q);
    console.log(name, JSON.stringify(r));
    await p.waitForTimeout(1800);
    await shot(name);
  }
} finally { await browser.close(); srv.close(); }
