// The Frosthorn herds on Kelvaris in the real game (docs/worlds/kelvaris-nyxar/fauna/), W5 of the Kelvaris and Nyxar plan: index.html in Chromium
// (SwiftShader here; --realgpu for the installed Chrome on a real card, tools/browser-launch.mjs), 1X on the HIGH preset. A herd of the world's own is
// found on sunlit ground, the Trailglass Beetle put beside it, the free camera placed for each picture; the herds are held calm (they would run from
// the camera) except in the flight picture. Prints the frame time with the herd in view and without the herds.
//   node tools/frosthorn-shots.mjs [--out DIR] [--only name,name] [--frames N] [--scale 4] [--sun 0.45] [--crisp] [--realgpu]
// (The near ground is drawn with ?nearlook=0: the card's crisp near ground comes out black on Kelvaris, herds or no herds, W5 2026-12-24. --crisp leaves it on.)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchOptions, realGpu, loadChromium } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'worlds', 'kelvaris-nyxar', 'fauna'))), ONLY = opt('--only', '').split(',').filter(Boolean);
const W3 = Number(opt('--scale', 4)), FRAMES = Number(opt('--frames', 20)), SUN = Number(opt('--sun', 0.45));
const SYSTEM = 'mw1:-1.0.0.11', BODY = 'p4k';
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
await ctx.addInitScript(() => {
  try {
    localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.renderScale', '1');
    // (the HIGH preset's settings, render/graphics.js, at 1X)
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', tone: 'filmic', bakedLight: true, renderScale: 1, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true }));
  } catch { /* fine */ }
});
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /herd/i.test(m.text())) console.log('console', m.type(), m.text().slice(0, 240)); });

/** The place: the biggest herd near sunlit ground, the Beetle beside it, the ship well off. */
const setup = () => p.evaluate(async ([BODY, SUN]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), T = await import('/src/vehicles/trailglass.js'), H = await import('/src/flight/herds.js'), G = await import('/src/flight/gpu-herds.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, v3 = W.v3, sp = H.SPECIES_HERD.frosthorn;
  await T.loadBeetle(); await G.loadHerdModels([sp]);
  H.HERD_OPTS.calm = true;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  const Lb = W.toBody(body, v3.norm(v3.mul(body.c, -1)));
  const dth = sp.cellM / 1000 / body.R;
  let best = null;
  for (const lat of [0.2, -0.2, 0.55, -0.55, 0.9]) for (let k = 0; k < 360; k++) {
    const lon = (k / 360) * 2 * Math.PI, n = W.atLatLon(body, lat, lon);
    if (Math.abs(v3.dot(n, Lb) - SUN) > 0.08) continue;
    const i = Math.round(lat / dth), dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), j0 = Math.floor(lon / dph);
    for (let j = j0 - 6; j <= j0 + 6; j++) {
      const h = H.herdAt(body, sp, i, j);
      if (!h) continue;
      // (flat ground: a herd on a plain reads; the flattest of the big ones)
      const score = h.count - 40 * H.slopeAt(body, h.n, 40);
      if (!best || score > best.score) best = { score, h };
    }
    if (best && best.score > 7) break;
  }
  const h = best.h;
  window.__herd = { i: h.i, j: h.j };
  // the Beetle on the sunny side of the herd, side on to it
  const sunE = v3.dot(Lb, h.east), sunN = v3.dot(Lb, h.north), l = Math.hypot(sunE, sunN) || 1, out = sp.spacing * Math.sqrt(h.count) + 10;
  const dir = H.placeOf(body, h, (sunE / l) * out, (sunN / l) * out);
  const r = C.makeCraft('rover', [0, 0, 0]);
  const along = v3.norm(v3.cross(h.n, v3.norm(v3.sub(dir, h.n))));
  C.placeOnGround(sc, r, body.id, dir, along);
  r.roverKit = 'empty'; r.roverUtility = 'survey'; r.lights = false;
  pl.session.rover = r;
  sh.gear = true; C.placeOnGround(sc, sh, body.id, v3.norm(v3.add(dir, v3.mul(v3.sub(dir, h.n), 25))), r.f); sh.v = [0, 0, 0];
  if (!pl.session.fcam) pl.enterFreeCam();
  return { herd: `${h.i}:${h.j}`, count: h.count, slopeDeg: +((H.slopeAt(body, h.n, 40) * 180) / Math.PI).toFixed(1), sun: +v3.dot(h.n, Lb).toFixed(2) };
}, [BODY, SUN]);

/** The free camera for a picture: q.at ('herd' | 'beetle' | 'one'), q.cam and q.look as [ahead (toward the herd from the Beetle), aside, up] meters. */
const view = (q) => p.evaluate(async ([q, BODY]) => {
  const W = await import('/src/flight/world3d.js'), H = await import('/src/flight/herds.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], v3 = W.v3, sp = H.SPECIES_HERD.frosthorn;
  H.HERD_OPTS.calm = !q.scare;
  const h = H.herdAt(body, sp, window.__herd.i, window.__herd.j), r = pl.session.rover;
  const at = (s) => v3.mul(s, body.R + W.relief(body, s));
  const members = h.members.map((m) => { const s = H.wander(body, h, m, pl.session.t); const n = H.placeOf(body, h, s.x, s.y); return { m, s, P: at(n), n }; });
  const center = v3.mul(members.reduce((a, x) => v3.add(a, x.P), [0, 0, 0]), 1 / members.length);
  let base, F, R, U;
  if (q.at === 'one' || q.at === 'pair') {
    // one grown animal, on the side of it where no other stands in front of the camera (for the pair, the Beetle put beside it)
    const Lb = W.toBody(body, v3.norm(v3.mul(body.c, -1)));
    let pick = null;
    for (const one of members.filter((x) => !x.m.young)) {
      const ahead = v3.norm(v3.add(v3.mul(h.east, Math.cos(one.s.hd)), v3.mul(h.north, Math.sin(one.s.hd))));
      for (const side of [1, -1]) {
        const right = v3.mul(v3.norm(v3.cross(ahead, one.n)), side);
        const eye = v3.add(one.P, v3.mul(v3.add(v3.mul(ahead, q.cam[0]), v3.mul(right, q.cam[1])), 0.001));
        const ab = v3.sub(one.P, eye), L = v3.dot(ab, ab);
        let clear = 99;
        for (const o of members) { if (o === one) continue; const k = Math.max(-0.3, Math.min(1.6, v3.dot(v3.sub(o.P, eye), ab) / L)); clear = Math.min(clear, v3.len(v3.sub(o.P, v3.add(eye, v3.mul(ab, k)))) * 1000); }
        const score = Math.min(clear, 9) + 1.5 * v3.dot(right, Lb) - 3 * Math.abs(one.s.graze - (q.graze || 0));
        if (!pick || score > pick.score) pick = { score, one, ahead, right };
      }
    }
    base = pick.one.P; U = pick.one.n; F = pick.ahead; R = pick.right;
    if (q.at === 'pair') {
      const C = await import('/src/flight/craft.js');
      // (the Beetle 8 m from the animal, alongside it, away from the herd)
      let away = v3.sub(base, center); away = v3.sub(away, v3.mul(U, v3.dot(away, U))); away = v3.norm(away);
      const spot = v3.norm(v3.add(base, v3.mul(away, 0.0085))), along = v3.norm(v3.cross(U, away));
      C.placeOnGround(sc, r, body.id, spot, along);
      const mid = v3.mul(v3.add(base, r.p), 0.5);
      base = mid; R = away; F = along;
      if (v3.dot(F, Lb) < 0) F = v3.mul(F, -1);
    }
  } else {
    base = q.at === 'beetle' ? r.p : center; U = v3.norm(base);
    F = v3.sub(center, r.p); F = v3.norm(v3.sub(F, v3.mul(U, v3.dot(F, U))));
    R = v3.norm(v3.cross(F, U));
  }
  const pt = (a) => v3.add(base, v3.mul(v3.add(v3.add(v3.mul(F, a[0]), v3.mul(R, a[1])), v3.mul(U, a[2])), 0.001));
  let P = pt(q.cam);
  const floor = body.R + W.relief(body, v3.norm(P)) + 0.0011;
  if (v3.len(P) < floor) P = v3.mul(v3.norm(P), floor);
  const look = v3.norm(v3.sub(pt(q.look), P)), up = v3.norm(P), rr = v3.norm(v3.cross(look, up)), uu = v3.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: v3.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, v3.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null, fov: q.fov });
  return { members: members.length, dist: +(v3.len(v3.sub(P, base)) * 1000).toFixed(1) };
}, [q, BODY]);

const SHOTS = {
  'beside-beetle': { at: 'pair', cam: [17, 5, 3.2], look: [0, 0, 1.5] },
  'beetle-and-herd': { at: 'beetle', cam: [-17, 7, 6], look: [14, -1, 0.5] },
  herd: { at: 'herd', cam: [-34, 8, 9], look: [0, 0, 1] },
  'herd-far': { at: 'herd', cam: [-120, 30, 24], look: [0, 0, 0] },
  'close-up': { at: 'one', cam: [6.2, 4.4, 1.9], look: [0.8, 0, 1.7] },
  'close-up-side': { at: 'one', cam: [0.8, 7.4, 1.8], look: [0.3, 0, 1.5] },
  'close-up-graze': { at: 'one', graze: 1, cam: [4.8, 5.2, 1.7], look: [1.0, 0, 1.0] },
  flee: { at: 'beetle', cam: [-22, 12, 13], look: [30, 0, 0], scare: true, run: 70 },
};
const timeFrames = (n) => p.evaluate((n) => new Promise((ok) => {
  const T = []; let last = null;
  const step = (t) => { if (last != null) T.push(t - last); last = t; if (T.length < n) requestAnimationFrame(step); else { T.sort((a, b) => a - b); ok({ median: +T[n >> 1].toFixed(1), p90: +T[Math.floor(n * 0.9)].toFixed(1) }); } };
  requestAnimationFrame(step);
}), n);
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&gpureal=1&warm=sync${args.includes('--crisp') ? '' : '&nearlook=0'}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 120000 }).catch(() => console.log('the card frame did not come on'));
  console.log('setup', JSON.stringify(await setup()));
  await view(SHOTS.herd);
  await p.waitForTimeout(12000); // (the ground built, the jump's flash gone)
  let first = true;
  for (const [name, q] of Object.entries(SHOTS)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const r = await view(q);
    await p.waitForTimeout(first ? 6000 : 2500);
    // (the free camera holds the clock: for the flight it is stepped by hand, a tenth of a second a picture)
    if (q.run) await p.evaluate((n) => new Promise((ok) => { let i = 0; const step = () => { window.__pilot.session.t += 0.1; if (++i < n) requestAnimationFrame(() => requestAnimationFrame(step)); else ok(); }; step(); }), q.run);
    first = false;
    if (!q.scare) await view(q); // (they have wandered on meanwhile: aim again)
    await p.waitForTimeout(700);
    await p.screenshot({ path: path.join(OUT, `${name}.png`) });
    const stats = await p.evaluate(() => { const s = window.__pilot.dev.stats(); return { animals: s.leftovers && s.leftovers.animals, gpuScene: s.gpuScene && { instances: s.gpuScene.instances, polys: s.gpuScene.polys, ok: s.gpuScene.ok, readbacks: s.gpuScene.readbacks, draws: s.gpuScene.draws }, models: s.gpuModels }; });
    console.log(name, JSON.stringify(r), JSON.stringify(stats));
    // (how far the drawn animals have run from where they would be: the renderer's own memory of them)
    if (q.scare) console.log('flee', JSON.stringify(await p.evaluate(() => { const H = window.__pilot.renderer.herds; if (!H) return null; const run = [...H.cells.values()].filter(Boolean).flatMap((h) => h.members).filter((m) => m.flee).map((m) => Math.hypot(m.flee.fx, m.flee.fy)); return { animals: run.length, meanRunM: Math.round(run.reduce((a, b) => a + b, 0) / (run.length || 1)), farthestM: Math.round(Math.max(0, ...run)) }; })));
    if (name === 'herd' || name === 'beside-beetle') {
      await view(q);
      const on = await timeFrames(FRAMES);
      // (the same view with no herds, to tell their share)
      await p.evaluate(async () => { const H = await import('/src/flight/herds.js'); const s = H.SPECIES_HERD.frosthorn; s.kept = s.worlds; s.worlds = []; });
      await p.waitForTimeout(800);
      const off = await timeFrames(FRAMES);
      await p.evaluate(async () => { const H = await import('/src/flight/herds.js'); const s = H.SPECIES_HERD.frosthorn; s.worlds = s.kept; });
      console.log(`frame time (${realGpu() ? 'real card' : 'SwiftShader'}) ${name}: with herds ${JSON.stringify(on)} ms, without ${JSON.stringify(off)} ms`);
    }
  }
} finally { await browser.close(); srv.close(); }
