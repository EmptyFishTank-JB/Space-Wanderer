// The lighting track's before/after pictures (docs/lighting/): the real game in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright),
// a software card treated as a real one (?gpureal=1), the GPU frame on. Each scene is taken twice from one place, a setting flipped between the two (setGfx, in the page):
//   --step tone   TONE MAPPING off / filmic:  orbit, the hangar, the city at night (dev/city-shots.html), the Beetle's cockpit at night, Mars's surface
//   --step bake   BAKED LIGHTING off / on:    the Beetle's cab by day, the cab by night, the cabin by night, the outside at night with the lights on
//   node tools/lighting-track-shots.mjs --step tone|bake [--out DIR] [--only a,b] [--scale 3] [--measure]
//   --measure: also the cost of each setting (ms, medians over frames of the models pass and the tone pass, each closed by gl.finish so the software card has done its work) -> DIR/cost-<step>.json
//   -> DIR/<scene>-<before>.png and <scene>-<after>.png (before: off; after: filmic / on). Frames are 320x180 at --scale.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const STEP = opt('--step', 'tone'), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'lighting'))), ONLY = opt('--only', '').split(',').filter(Boolean), K = Number(opt('--scale', 3));
const SETTING = STEP === 'bake' ? ['bakedLight', false, true] : ['tone', 'off', 'filmic'];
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
const base = `http://127.0.0.1:${srv.address().port}`;
const want = (n) => !ONLY.length || ONLY.includes(n);
const MEASURE = args.includes('--measure'), COST = {};

async function open(url, wait = 'game') {
  const ctx = await browser.newContext({ viewport: { width: 320 * K, height: 180 * K } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(base + url);
  if (wait === 'game') {
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 120000 });
    await p.waitForTimeout(2500);
    await p.evaluate(() => window.__pilot.devOcean({ mode: 'ground' }));
    await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 120000 }).catch(() => console.log('the card frame did not come on'));
  }
  return p;
}
const set = (p, v) => p.evaluate(async ([id, v]) => { const G = await import('/src/render/graphics.js'); G.setGfx(id, v); return G.gfx(id); }, [SETTING[0], v]);
/** Both pictures of a scene from one place: `place` has put the camera; the setting is flipped between the two. */
async function pair(p, name, settle = 2500) {
  await p.waitForTimeout(settle);
  for (const [tag, v] of [['before', SETTING[1]], ['after', SETTING[2]]]) {
    await set(p, v); await p.waitForTimeout(1200);
    const file = path.join(OUT, `${name}-${tag}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file));
    if (MEASURE) { (COST[name] = COST[name] || {})[tag] = await cost(p); console.log(name, tag, JSON.stringify(COST[name][tag])); }
  }
  await set(p, SETTING[2]);
}
/** The card's cost of the frame now: the models pass and the tone pass closed by gl.finish (a software card does the work then), the frame's own cadence, the medians over ~6 s. */
const cost = (p) => p.evaluate(async () => {
  const M = await import('/src/flight/gpu-models-draw.js'), Cm = await import('/src/render/gpu/compose-gl.js'), D = M.gpuModels(), C = Cm.gpuCompose(), T = { models: [], tone: [], frame: [] };
  const wrap = (o, k, list) => { const f = o[k].bind(o); o[k] = (...a) => { const t = performance.now(); const r = f(...a); o.gl.finish(); list.push(performance.now() - t); return r; }; return () => { o[k] = f; }; };
  const undo = [D && wrap(D, 'draw', T.models), C && wrap(C, 'tone', T.tone)].filter(Boolean);
  let last = performance.now();
  await new Promise((done) => { const tick = (t) => { T.frame.push(t - last); last = t; if (T.frame.length < 14) requestAnimationFrame(tick); else done(); }; requestAnimationFrame(tick); });
  undo.forEach((u) => u());
  const med = (a) => (a.length ? +a.slice().sort((x, y) => x - y)[a.length >> 1].toFixed(2) : null);
  return { modelsMs: med(T.models), toneMs: med(T.tone), frameMs: med(T.frame.slice(2)), n: T.models.length };
});

/** The Beetle scenes (tools/beetle-shots.mjs's own placing). */
const beetle = (p, q, BODY = 'p4') => p.evaluate(async ([q, BODY]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), T = await import('/src/vehicles/trailglass.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship;
  await T.loadBeetle();
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  if (!pl.session.rover || q.fresh) {
    const Lb = W.toBody(body, W.v3.norm(W.v3.mul(body.c, -1)));
    let lon = 0, best = 9;
    for (let k = 0; k < 720; k++) { const d = Math.abs(W.v3.dot(W.atLatLon(body, 0.2, (k / 720) * 2 * Math.PI), Lb) - (q.sun ?? 0.6)); if (d < best) { best = d; lon = (k / 720) * 2 * Math.PI; } }
    const start = W.atLatLon(body, 0.2, lon);
    const r = C.makeCraft('rover', [0, 0, 0]);
    C.placeOnGround(sc, r, body.id, start, W.v3.norm(W.v3.cross(start, [0, 0, 1])));
    r.roverKit = q.kit || 'empty'; r.roverUtility = q.roof || 'survey'; r.lights = q.lights !== false;
    pl.session.rover = r;
    const far = W.v3.norm(W.v3.add(start, W.v3.mul(r.r, -0.2 / body.R)));
    sh.gear = true; C.placeOnGround(sc, sh, body.id, far, r.f); sh.v = [0, 0, 0];
  }
  const r = pl.session.rover;
  Object.assign(r, q.state || {});
  if (q.walk) {
    if (pl.session.fcam) pl.leaveFreeCam();
    pl.session.views.rover = 'cockpit';
    if (pl.session.suit && !pl.session.suit.inRover) pl.session.suit = null;
    if (!pl.session.suit) { pl.dev.flying = 'rover'; pl.dev.roverWalk.leaveSeat(); } else pl.dev.flying = 'suit';
    const e = pl.session.suit;
    if (q.walk.at) { e.inRover.x = q.walk.at[0]; e.inRover.y = q.walk.at[1]; }
    const rv = pl.session.rover, a = q.walk.yaw || 0;
    e.u = rv.u.slice(); e.f = W.rotate(rv.f, rv.u, -a); e.r = W.rotate(rv.r, rv.u, -a); e.look = q.walk.pitch || 0;
    return { walk: e.inRover };
  }
  if (q.seat) { if (pl.session.fcam) pl.leaveFreeCam(); pl.dev.flying = 'rover'; pl.session.views.rover = q.seat; pl.session.look = q.head ? { on: true, yaw: q.head[0], pitch: q.head[1], roll: 0 } : null; return { seat: q.seat, on: pl.dev.beetleOn() }; }
  const n = W.v3.norm(r.p), m = (a) => W.v3.add(r.p, W.v3.mul(W.v3.add(W.v3.add(W.v3.mul(r.f, a[0]), W.v3.mul(r.r, a[1])), W.v3.mul(n, a[2])), 0.001));
  const P = m(q.cam), at = m(q.look || [0, 0, 1.6]);
  const look = W.v3.norm(W.v3.sub(at, P)), rr = W.v3.norm(W.v3.cross(look, n)), uu = W.v3.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: W.v3.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, W.v3.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null, fov: q.fov });
  return { mesh: T.beetleStatus() };
}, [q, BODY]);
const BEETLE_SHOTS = {
  'cab-day': { seat: 'cockpit', head: [0, 0.35] },
  'cab-night': { seat: 'cockpit', sun: -0.55, fresh: true, head: [0, 0.35] },
  'cabin-night': { walk: { at: [1.0, 0], yaw: Math.PI, pitch: 0 }, sun: -0.55, fresh: true },
  'cabin-day': { walk: { at: [1.0, 0], yaw: Math.PI, pitch: 0 }, fresh: true },
  'cabin-night-front': { walk: { at: [0.3, 0], yaw: 0, pitch: 0 }, sun: -0.55, fresh: true },
  'cockpit-night': { seat: 'cockpit', sun: -0.55, fresh: true, head: [0, 0.1] },
  'outside-night': { cam: [14, 5, 2.4], look: [1, 0, 1.8], sun: -0.55, fresh: true },
  'outside-night-rear': { cam: [-13, -6, 2.6], look: [-1, 0, 1.8], sun: -0.55, fresh: true },
};

try {
  const wantBeetle = (STEP === 'bake' ? Object.keys(BEETLE_SHOTS) : ['cockpit-night']).filter(want);
  if (wantBeetle.length) {
    const p = await open('/?skipmenu=1&system=mw1:0.-1.-1.4&gpureal=1');
    for (const name of wantBeetle) {
      const q = BEETLE_SHOTS[name], r = await beetle(p, { ...q, fresh: q.fresh || name === wantBeetle[0] });
      console.log(name, JSON.stringify(r));
      await p.waitForTimeout(3500);
      if (!q.walk) { await beetle(p, { ...q, fresh: true }); await p.waitForTimeout(1500); }
      await pair(p, name, 600);
    }
    await p.context().close();
  }
  if (STEP === 'tone') {
    if (want('orbit')) {
      const p = await open('/?skipmenu=1&system=mw1:-1.-7.3.2&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1');
      await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* fine */ } });
      await p.evaluate(async () => {
        const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId.p4, sh = pl.session.ship;
        sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
        if (!pl.session.fcam) pl.enterFreeCam();
        const Lb = W.toBody(body, W.v3.norm(W.v3.mul(body.c, -1)));
        let lon = 0, best = 9;
        for (let k = 0; k < 360; k++) { const d = Math.abs(W.v3.dot(W.atLatLon(body, 0.3, (k / 360) * 2 * Math.PI), Lb) - 0.62); if (d < best) { best = d; lon = (k / 360) * 2 * Math.PI; } }
        const n = W.atLatLon(body, 0.3, lon), up = Math.abs(n[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
        sh.gear = true; C.placeOnGround(sc, sh, body.id, n, W.v3.norm(W.v3.cross(n, up))); sh.v = [0, 0, 0];
        const P = W.v3.mul(n, body.R * 2.8), look = W.v3.mul(n, -1), rr = W.v3.norm(W.v3.cross(up, n));
        const fc = pl.session.fcam;
        Object.assign(fc, { p: W.v3.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), hud: false, note: null });
        sh.p = W.v3.add(P, W.v3.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false;
        fc.u = W.v3.norm(W.v3.sub(W.fromBody(body, [0, 1, 0]), W.v3.mul(fc.f, W.v3.dot(W.fromBody(body, [0, 1, 0]), fc.f)))); fc.r = W.v3.cross(fc.f, fc.u);
      });
      await p.waitForFunction(async () => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } return P.prepState(window.__pilot.session.scene.byId.p4).hi; }, null, { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map'));
      await pair(p, 'orbit', 2500);
      await p.context().close();
    }
    if (want('hangar')) {
      const p = await open('/?skipmenu=1&system=mw1:0.-1.-1.4&effects=1&renderer=gpu&gpuframe=1&gpureal=1');
      await p.waitForFunction(() => window.__pilot.session.scene.station, null, { timeout: 60000 });
      await p.evaluate(async () => {
        const W = await import('/src/flight/world3d.js'), TR = await import('/src/flight/traffic.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, st = sc.station;
        if (pl.flying !== 'ship') pl.takeHelm();
        if (s.ship.fr.kind !== 'station') { const sh = s.ship, q = C.ortho([-1, 0, 0], [0, 0, 1]); sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.dock = null; sh.p = [0, 0, -0.25]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [0, 0, 0]; sh.gear = false; }
        st.load = 0.92; s.traffic = TR.trafficAt(sc, sc.t, C.padHeld(s.ship));
        const fr = W.stationFrame(st, sc.t), V = W.v3, w = (q) => W.fromStation(fr, q), d = (q) => V.add(V.add(V.mul(fr.f, q[0]), V.mul(fr.r, q[1])), V.mul(fr.u, q[2]));
        if (!s.fcam) pl.enterFreeCam();
        const from = [380, 0, 40], to = [-200, 0, 20], f = V.norm(V.sub(w(to), w(from))), r = V.norm(V.cross(f, d([0, 0, 1]))), u = V.cross(r, f);
        Object.assign(s.fcam, { p: w(from), f, r, u, hud: false, note: null, fov: 1.5 });
      });
      await pair(p, 'hangar', 2500);
      await p.context().close();
    }
    if (want('mars')) {
      const p = await open('/?skipmenu=1&system=real:sol&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1');
      await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* fine */ } });
      await p.evaluate(async () => {
        const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId.mars, sh = pl.session.ship;
        sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
        if (!pl.session.fcam) pl.enterFreeCam();
        const Lb = W.toBody(body, W.v3.norm(W.v3.mul(body.c, -1)));
        let lon = 0, best = 9;
        for (let k = 0; k < 720; k++) { const d = Math.abs(W.v3.dot(W.atLatLon(body, 0.2, (k / 720) * 2 * Math.PI), Lb) - 0.6); if (d < best) { best = d; lon = (k / 720) * 2 * Math.PI; } }
        const n = W.atLatLon(body, 0.2, lon), side = W.v3.norm(W.v3.cross(n, Lb)), fore = W.v3.cross(side, n), head = W.v3.add(W.v3.mul(side, Math.cos(0.5)), W.v3.mul(fore, Math.sin(0.5)));
        const far = W.v3.norm(W.v3.add(n, W.v3.mul(head, -0.4 / body.R)));
        sh.gear = true; C.placeOnGround(sc, sh, body.id, far, head); sh.v = [0, 0, 0];
        const g = W.v3.mul(n, body.R + W.relief(body, n)), P = W.v3.add(g, W.v3.mul(n, 14 / 1000)), look = W.v3.norm(W.v3.add(W.v3.mul(head, Math.cos(0.16)), W.v3.mul(n, -Math.sin(0.16))));
        const rr = W.v3.norm(W.v3.cross(look, n)), uu = W.v3.cross(rr, look), fc = pl.session.fcam;
        Object.assign(fc, { p: W.v3.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, W.v3.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
      });
      await p.waitForFunction(async () => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } return P.prepState(window.__pilot.session.scene.byId.mars).hi; }, null, { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map'));
      await pair(p, 'mars', 3000);
      await p.context().close();
    }
    if (want('city-night')) {
      const p = await open('/dev/city-shots.html?renderer=gpu&gpuframe=1&gpuground=1', 'dev');
      await p.waitForFunction(() => window.cityShotsReady, null, { timeout: 120000 });
      for (const [tag, v] of [['before', 'off'], ['after', 'filmic']]) {
        await p.evaluate((v) => { window.cityShotsPost = { tone: v }; }, v);
        await p.evaluate(() => window.cityShots.run('night')); await p.evaluate(() => window.cityShots.run('night'));
        const file = path.join(OUT, `city-night-${tag}.png`); await p.locator('#c').screenshot({ path: file }); console.log(path.relative(ROOT, file));
      }
      await p.context().close();
    }
  }
  if (MEASURE) fs.writeFileSync(path.join(OUT, `cost-${STEP}.json`), JSON.stringify(COST, null, 1));
} finally { await browser.close(); srv.close(); }
