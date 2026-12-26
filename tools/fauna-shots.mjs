// The wild animals of a generated life world in the real game (docs/fauna/): index.html in Chromium (SwiftShader here; --realgpu for the installed
// Chrome on a real card, tools/browser-launch.mjs), 1X on the HIGH preset. On Tamsin (earth-like, Gauss's system): a herd of the ground's detail pass
// found on sunlit open ground, each herd role forced on it in turn (src/flight/wild-herds.js WILD.force), shot before (the plain beasts, WILD.on false)
// and after, close up and with the Trailglass Beetle beside it; a moving herd in a sequence of pictures; a flock overhead; the shore animals. Prints the
// frame time with the animals in view and without, the warm-up's numbers, and the CPU time of placing and posing them.
//   node tools/fauna-shots.mjs [--out DIR] [--only name,name] [--frames N] [--scale 4] [--realgpu]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchOptions, realGpu, loadChromium } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'fauna'))), ONLY = opt('--only', '').split(',').filter(Boolean);
const W3 = Number(opt('--scale', 4)), FRAMES = Number(opt('--frames', 20));
const SYSTEM = 'mw1:-1.0.0.11', BODY = opt('--body', 'pw');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(realGpu() ? launchOptions(true) : { args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 320 * W3, height: 180 * W3 } });
// (the HIGH preset at 1X; on SwiftShader the 3D clouds are off by default (--clouds high to keep them): with them Tamsin's frames take over 1.5 s
// and the card's watchdog gives the frame to the processor, src/render/gpu/context.js)
const CLOUDS = opt('--clouds', realGpu() ? 'high' : 'off');
await ctx.addInitScript((c3) => {
  try {
    localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.renderScale', '1');
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', tone: 'filmic', bakedLight: true, renderScale: 1, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: c3, dof: true }));
  } catch { /* fine */ }
}, CLOUDS);
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /fauna|herd|gpu|card|processor/i.test(m.text())) console.log('console', m.type(), m.text().slice(0, 240)); });

/** The place: a herd cell of the detail pass (render.js detail's herd layer, the same hashes) on dry, gentle, sunlit ground; a flock; a shore group. */
const setup = () => p.evaluate(async ([BODY]) => {
  const W = await import('/src/flight/world3d.js'), Gx = await import('/src/render/gfx.js'), WH = await import('/src/flight/wild-herds.js'), H = await import('/src/flight/herds.js');
  const C = await import('/src/flight/craft.js'), T = await import('/src/vehicles/trailglass.js'), WA = await import('/src/fauna/herd-warm.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], v3 = W.v3, seed = body.seed || 1, li = 3, dth = 110 / 1000 / body.R;
  await T.loadBeetle();
  await WA.loadFaunaNow(WH.wildSpeciesOf(body));
  const Lb = W.toBody(body, v3.norm(v3.mul(body.c, -1)));
  // a herd cell (render.js detail's herd layer, the same hashes) on dry, gentle ground round a direction, the best by size and flatness
  const herdNear = (lat, lon, span, margin = 60) => {
    let best = null;
    const i0 = Math.round(lat / dth);
    for (let i = i0 - span; i <= i0 + span; i++) {
      const dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), j0 = Math.floor(lon / dph);
      for (let j = j0 - span; j <= j0 + span; j++) {
        if (Gx.hash(i, j, seed + li * 977) >= 0.22) continue;
        const la = (i + Gx.hash(i, j, seed + 11)) * dth, lo = (j + Gx.hash(i, j, seed + 12)) * dph, nn = W.atLatLon(body, la, lo);
        if (W.wetAt(body, nn) || H.nearLiquid(body, nn, margin)) continue; // (well off the water: render.js's own test of it is its map's nearest texel)
        const h1 = Gx.hash(i, j, seed + 13), slope = H.slopeAt(body, nn, 25), score = (3 + Math.floor(h1 * 5)) / 3 - 20 * slope;
        if (!best || score > best.score) best = { score, i, j, nn, h1, h2: Gx.hash(i, j, seed + 14), h3: Gx.hash(i, j, seed + 15), sun: v3.dot(nn, Lb) };
      }
    }
    return best;
  };
  // first a sunlit coast with a herd near it (so the shore animals are in the same place), else any sunlit open ground
  let best = null, shoreEye = null;
  const roster = (await import('/src/fauna/wild.js')).wildRoster(body, WH.landOf(body));
  if (roster.shore) {
    search: for (const lat of [0.1, -0.1, 0.3, -0.3, 0.5, -0.5]) for (let k = 0; k < 2000; k++) {
      const lon = (k / 2000) * 2 * Math.PI, a = W.atLatLon(body, lat, lon), b = W.atLatLon(body, lat, lon + Math.PI / 1000), sun = v3.dot(a, Lb);
      if (sun < 0.45 || sun > 0.85 || W.wetAt(body, a) === W.wetAt(body, b)) continue;
      let lo = lon, hi = lon + Math.PI / 1000;
      for (let q = 0; q < 14; q++) { const mid = (lo + hi) / 2; if (W.wetAt(body, W.atLatLon(body, lat, mid)) === W.wetAt(body, a)) lo = mid; else hi = mid; }
      const c = W.atLatLon(body, lat, lo), eye = v3.mul(c, body.R + 0.002);
      if (WH.wildShore(roster, body, eye, pl.session.t).length < 2) continue;
      shoreEye = eye; break search; // (render.js's herds keep off a coast by their map's coarse texels: the herd is found inland, below)
    }
  }
  for (const lat of [0.15, -0.15, 0.4, -0.4, 0.7, -0.7]) for (let k = 0; k < 720 && !best; k += 3) {
    const lon = (k / 720) * 2 * Math.PI, n = W.atLatLon(body, lat, lon), sun = v3.dot(n, Lb);
    if (sun < 0.45 || sun > 0.8) continue;
    const h = herdNear(lat, lon, 30);
    if (h && h.score > 2.6) best = h;
  }
  const { east, north } = W.rockFrame(body, best.nn);
  window.__wild = { BODY, shoreEye, it: { nn: best.nn, east, north, h1: best.h1, h2: best.h2, h3: best.h3 }, G: v3.mul(best.nn, body.R + W.relief(body, best.nn)) };
  // the Beetle and the ship well off
  const r = C.makeCraft('rover', [0, 0, 0]), off = v3.norm(v3.add(best.nn, v3.mul(east, 60 / (body.R * 1000))));
  C.placeOnGround(sc, r, body.id, off, north);
  r.roverKit = 'empty'; r.roverUtility = 'survey'; r.lights = false; pl.session.rover = r;
  const sh = pl.session.ship;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  sh.gear = true; C.placeOnGround(sc, sh, body.id, v3.norm(v3.add(best.nn, v3.mul(east, -400 / (body.R * 1000)))), north); sh.v = [0, 0, 0];
  if (!pl.session.fcam) pl.enterFreeCam();
  return { shore: !!window.__wild.shoreEye, cell: `${best.i}:${best.j}`, beasts: 3 + Math.floor(best.h1 * 5), sun: +best.sun.toFixed(2), slopeDeg: +((H.slopeAt(body, best.nn, 25) * 180) / Math.PI).toFixed(1), roster: WH.wildSpeciesOf(body).map((s) => `${s.role}: ${s.genome.options.join('+') || 'plain'}`) };
}, [BODY]);

/** The free camera: q.at 'herd' (the herd's middle), 'one' (beast q.k of the herd), 'beetle', 'flock', 'shore'; q.cam and q.look [ahead, aside, up] m in the subject's frame. */
const view = (q) => p.evaluate(async ([q]) => {
  const W = await import('/src/flight/world3d.js'), WH = await import('/src/flight/wild-herds.js'), WI = await import('/src/fauna/wild.js');
  const pl = window.__pilot, S = window.__wild, sc = pl.session.scene, body = sc.byId[S.BODY], v3 = W.v3, t = pl.session.t;
  WH.WILD.on = q.before ? false : true; WH.WILD.force = q.role || null;
  const roster = WI.wildRoster(body, WH.landOf(body)), it = { ...S.it, rel: [0, 0, 0] };
  let base, F, R, U;
  if (q.at === 'flock' || q.at === 'shore') {
    // the nearest flock or shore group: its animals' middle, or (q.k) one of them, in its own heading
    const eye = q.at === 'shore' ? S.shoreEye : v3.mul(v3.norm(S.G), v3.len(S.G) + 0.002);
    if (!eye) return { none: true };
    const list = q.at === 'flock' ? WH.wildFliers(roster, body, eye, t) : WH.wildShore(roster, body, eye, t);
    if (!list.length) return { none: true };
    const first = list.sort((a, b) => a.dist - b.dist)[0], group = list.filter((a) => v3.len(v3.sub(a.G, first.G)) < 0.15);
    const fit = group.filter((a) => (!q.swim || a.flat) && (!q.rest || !a.flat)), pick = q.k != null ? fit[q.k % Math.max(1, fit.length)] || first : null;
    if (pick) { base = pick.G; U = v3.norm(base); F = v3.norm(v3.add(v3.mul(pick.herd.east, Math.cos(pick.state.hd)), v3.mul(pick.herd.north, Math.sin(pick.state.hd)))); }
    else { base = v3.mul(group.reduce((s, a) => v3.add(s, a.G), [0, 0, 0]), 1 / group.length); U = v3.norm(base); F = first.herd.north; }
    R = v3.norm(v3.cross(F, U));
  } else if (q.at === 'beetle') {
    const r = pl.session.rover; base = r.p ? W.toBody(body, v3.sub(r.p, body.c)) : S.G; U = v3.norm(base); F = S.it.north; R = v3.norm(v3.cross(F, U));
  } else {
    const list = WH.wildHerdBeasts(roster, body, S.G, [it], t), herd = list.filter((a) => a.sp.role !== 'flier');
    const one = herd[Math.min(herd.length - 1, q.k || 0)] || herd[0];
    if (q.at === 'one') { base = one.G; U = one.n; F = v3.norm(v3.add(v3.mul(S.it.east, Math.cos(one.state.hd)), v3.mul(S.it.north, Math.sin(one.state.hd)))); R = v3.norm(v3.cross(F, U)); }
    else { base = v3.mul(herd.reduce((s, a) => v3.add(s, a.G), [0, 0, 0]), 1 / herd.length); U = v3.norm(base); F = S.it.north; R = v3.norm(v3.cross(F, U)); }
    if (q.pair) {
      // the Beetle beside this beast, alongside, 6 m off
      const C = await import('/src/flight/craft.js'), r = pl.session.rover, spot = v3.norm(v3.add(base, v3.mul(R, -0.0065)));
      C.placeOnGround(sc, r, body.id, spot, F);
      base = v3.mul(v3.add(base, W.toBody(body, v3.sub(r.p, body.c))), 0.5);
    }
  }
  const pt = (a) => v3.add(base, v3.mul(v3.add(v3.add(v3.mul(F, a[0]), v3.mul(R, a[1])), v3.mul(U, a[2])), 0.001));
  let P = pt(q.cam);
  const floor = body.R + Math.max(body.seas ? 0 : -1, W.relief(body, v3.norm(P))) + 0.0011;
  if (v3.len(P) < floor) P = v3.mul(v3.norm(P), floor);
  const look = v3.norm(v3.sub(pt(q.look), P)), up = v3.norm(P), rr = v3.norm(v3.cross(look, up)), uu = v3.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: v3.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, v3.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null, fov: q.fov });
  return { dist: +(v3.len(v3.sub(P, base)) * 1000).toFixed(1), up: +((v3.len(base) - body.R) * 1000).toFixed(1), camUp: +((v3.len(P) - body.R) * 1000).toFixed(1), fromHerdKm: +(v3.len(v3.sub(v3.norm(base), v3.norm(S.G))) * body.R).toFixed(1), shipKm: +(v3.len(v3.sub(W.toBody(body, v3.sub(pl.session.ship.p, body.c)), base))).toFixed(2) };
}, [q]);

const SHOTS = {};
for (const role of ['large', 'browser', 'runner']) {
  const small = role === 'runner';
  const k = small ? 0.45 : role === 'browser' ? 0.8 : 1;
  SHOTS[`${role}-before`] = { at: 'one', k: 1, role, before: true, cam: [6 * k, 5.5 * k, 1.8 * k], look: [0.3 * k, 0, 1.1 * k] };
  SHOTS[`${role}-after`] = { at: 'one', k: 1, role, cam: [6 * k, 5.5 * k, 1.8 * k], look: [0.3 * k, 0, 1.1 * k] };
  SHOTS[`${role}-close-side`] = { at: 'one', k: 2, role, cam: [0.6 * k, 6.5 * k, 1.5 * k], look: [0.2 * k, 0, 1.0 * k] };
  SHOTS[`${role}-herd`] = { at: 'herd', role, cam: [-30, 9, 7], look: [0, 0, 0.8] };
  SHOTS[`${role}-beetle`] = { at: 'one', k: 1, role, pair: true, cam: [3, 13, 3.2], look: [0, 0, 1.2] };
}
SHOTS['herd-before'] = { at: 'herd', role: 'large', before: true, cam: [-30, 9, 7], look: [0, 0, 0.8] };
for (let i = 0; i < 6; i++) SHOTS[`sequence-${i + 1}`] = { at: 'herd', role: 'large', cam: [-22, 6, 4], look: [0, 0, 1], step: i ? 0.5 : 0, seq: true };
SHOTS.flock = { at: 'flock', cam: [-70, 25, -30], look: [0, 0, 0] };
SHOTS['flock-close'] = { at: 'flock', k: 0, cam: [-5, 5, 1.2], look: [0.3, 0, 0] };
SHOTS['flock-close-2'] = { at: 'flock', k: 1, cam: [2, -6, -1.5], look: [0, 0, 0] };
SHOTS.shore = { at: 'shore', cam: [-30, 12, 7], look: [0, 0, 0] };
SHOTS['shore-swim'] = { at: 'shore', k: 0, swim: true, cam: [-4, 5, 1.6], look: [0.4, 0, 0.2] };
SHOTS['shore-beach'] = { at: 'shore', k: 0, rest: true, cam: [5, 5.5, 1.6], look: [0.3, 0, 0.3] };

const timeFrames = (n) => p.evaluate((n) => new Promise((ok) => {
  const T = []; let last = null;
  const step = (t) => { if (last != null) T.push(t - last); last = t; if (T.length < n) requestAnimationFrame(step); else { T.sort((a, b) => a - b); ok({ median: +T[n >> 1].toFixed(1), p90: +T[Math.floor(n * 0.9)].toFixed(1) }); } };
  requestAnimationFrame(step);
}), n);
const cpuCost = () => p.evaluate(async () => {
  // (the processor's time to place and pose the animals of one picture, and to make their instances: the herd's and the flocks' round the eye)
  const W = await import('/src/flight/world3d.js'), WH = await import('/src/flight/wild-herds.js'), GH = await import('/src/flight/gpu-herds.js');
  const pl = window.__pilot, S = window.__wild, body = pl.session.scene.byId[S.BODY], v3 = W.v3, eye = v3.mul(v3.norm(S.G), v3.len(S.G) + 0.004);
  const herds = [{ ...S.it, rel: v3.mul(v3.sub(S.G, eye), 1000) }], t0 = performance.now(), N = 60;
  let list, items;
  for (let k = 0; k < N; k++) list = WH.wildAnimals(body, eye, pl.session.t + k / 60, herds);
  const t1 = performance.now(), up = v3.norm(eye), f = S.it.north, r = v3.norm(v3.cross(f, up));
  for (let k = 0; k < N; k++) items = GH.herdInstances(list, { f, r, u: up, L: up }, eye, 200);
  return { animals: list.length, instances: items.length, placeMs: +((t1 - t0) / N).toFixed(3), poseMs: +((performance.now() - t1) / N).toFixed(3) };
});
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&gpureal=1&warm=sync${args.includes("--crisp") ? "" : "&nearlook=0"}${opt("--extra", "")}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  // (SwiftShader draws Tamsin's first frames, its plants and its ground made, in over 1.5 s each: the card's watchdog would give the GPU up for the processor
  // after four in a row, src/render/gpu/context.js gpuFrameTook. A quick frame told to it every few hundred ms keeps the count down; not on a real card)
  if (!realGpu()) await p.evaluate(async () => { const C = await import('/src/render/gpu/context.js'); setInterval(() => C.gpuFrameTook(0, true), 300); });
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 120000 }).catch(() => console.log('the card frame did not come on'));
  console.log('setup', JSON.stringify(await setup()));
  await view(SHOTS[opt('--first', 'large-herd')]);
  await p.waitForTimeout(12000);
  // (the herd the detail pass really placed: its cells as the renderer keeps them, render.js detail; the nearest to the one picked, whose map may differ near a coast)
  console.log('herd', JSON.stringify(await p.evaluate(async () => {
    const W = await import('/src/flight/world3d.js'), H = await import('/src/flight/herds.js'), v3 = W.v3, S = window.__wild, body = window.__pilot.session.scene.byId[S.BODY];
    const cells = window.__pilot.renderer.detailCache && window.__pilot.renderer.detailCache.cells;
    if (!cells) return null;
    let best = null;
    for (const [k, it] of cells) {
      if (!it || !k.startsWith('3:')) continue;
      const d = v3.len(v3.sub(it.G, S.G)) * 1000, score = d + 4000 * H.slopeAt(body, it.nn, 25) - 30 * Math.floor(it.h1 * 5);
      if (!best || score < best.score) best = { score, it, d };
    }
    if (!best) return null;
    const it = best.it;
    S.it = { nn: it.nn, east: it.east, north: it.north, h1: it.h1, h2: it.h2, h3: it.h3 }; S.G = it.G;
    return { movedM: Math.round(best.d), beasts: 3 + Math.floor(it.h1 * 5) };
  })));
  console.log('warm-up', JSON.stringify(await p.evaluate(async () => (await import('/src/fauna/herd-warm.js')).faunaWarmState())));
  let first = true, shoreReady = false;
  for (const [name, q] of Object.entries(SHOTS)) {
    if (ONLY.length && !ONLY.some((o) => name.startsWith(o))) continue;
    if (q.step) await p.evaluate((dt) => { window.__pilot.session.t += dt; }, q.step);
    if (q.at === 'shore' && !shoreReady) {
      // (the ship set down by the shore, far from the herd: the ground there built before the pictures)
      const ok = await p.evaluate(async () => {
        const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), v3 = W.v3, S = window.__wild, pl = window.__pilot, body = pl.session.scene.byId[S.BODY];
        if (!S.shoreEye) return false;
        const n = v3.norm(S.shoreEye), { north } = W.rockFrame(body, n);
        C.placeOnGround(pl.session.scene, pl.session.ship, body.id, v3.norm(v3.add(n, v3.mul(north, 0.4 / body.R))), north);
        return true;
      });
      if (!ok) { console.log(name, 'no shore'); continue; }
      await view(q); await p.waitForTimeout(12000); shoreReady = true;
    }
    const r = await view(q);
    if (r.none) { console.log(name, 'none near'); continue; }
    await p.waitForTimeout(first ? 6000 : q.seq ? 1200 : 2500);
    first = false;
    await view(q);
    await p.waitForTimeout(500);
    if (q.at === 'one' && !q.seq) {
      // (a tree of the ground's plants may stand between: the side with less of their dark green over the picture's middle is kept)
      const green = async () => p.evaluate(() => { const c = document.querySelector('canvas'), g = document.createElement('canvas'); g.width = 160; g.height = 90; const x = g.getContext('2d'); x.drawImage(c, 0, 0, 160, 90); const d = x.getImageData(30, 10, 100, 70).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 1] > d[i] * 1.5 && d[i + 1] > d[i + 2] * 1.3 && d[i] < 60) n++; return n / (d.length / 4); });
      const a = await green();
      if (a > 0.04) {
        const q2 = { ...q, cam: [q.cam[0], -q.cam[1], q.cam[2]] };
        await view(q2); await p.waitForTimeout(1800); await view(q2); await p.waitForTimeout(400);
        const b = await green();
        if (b >= a) { await view(q); await p.waitForTimeout(1800); await view(q); await p.waitForTimeout(400); }
      }
    }
    await p.screenshot({ path: path.join(OUT, `${name}.png`) });
    const stats = await p.evaluate(() => { const s = window.__pilot.dev.stats(), L = (s.gpuFrame && s.gpuFrame.leftovers) || {}; return { animals: L.animals, wild: L.wild, boxes: L.herds, boxesCpu: L.herdsCpu, gpuScene: s.gpuScene && { instances: s.gpuScene.instances, polys: s.gpuScene.polys, ok: s.gpuScene.ok, readbacks: s.gpuScene.readbacks } }; });
    console.log(name, JSON.stringify(r), JSON.stringify(stats));
    if (args.includes('--debug')) console.log(await p.evaluate(() => { const s = window.__pilot.dev.stats(); return JSON.stringify({ gpuFrame: s.gpuFrame, gpuGround: s.gpuGround, terrain: s.terrain }).slice(0, 1500); }));
    if (name === 'large-herd') {
      const on = await timeFrames(FRAMES);
      await p.evaluate(async () => { (await import('/src/flight/wild-herds.js')).WILD.on = false; });
      await p.waitForTimeout(800);
      const off = await timeFrames(FRAMES);
      console.log(`frame time (${realGpu() ? 'real card' : 'SwiftShader'}) herd in view: with the animals ${JSON.stringify(on)} ms, with the plain beasts ${JSON.stringify(off)} ms`);
      console.log('cpu', JSON.stringify(await cpuCost()));
    }
  }
} finally { await browser.close(); srv.close(); }
