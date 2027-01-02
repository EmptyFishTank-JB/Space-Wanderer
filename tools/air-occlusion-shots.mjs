// What a giant's air does to the effects and the far ships (docs/air-occlusion/README.md), pictured in the real game (index.html in headless Chromium: SwiftShader here, the machine's own card
// with --realgpu): the survey ship by the ice giant in Mavis 1102's system,
//   space-lasers   450 km over its cloud tops (inside the 600 km where its air is marched), climbing, boosting with the Redline Burn lit and its lasers fanned down across the limb, seen from the side
//                  with the giant's disk behind the lower half of the picture;
//   space-chase    the same from the chase camera, nose down so the limb crosses the middle;
//   space-far      1,500 km up (no air marched: the control);
//   air-farship    71.7 km up (the owner's height, in the upper deck), boosting, with a courser 12 km ahead in the air, one 900 km off out in space past the air, and a ship in gravitational cruise
//                  crossing beyond the deck (its streak);
//   air-deep       15 km up, the same ships, from the side (its own trail, the lasers, the far ships in the haze).
// Each before (SpaceRenderer.oldAirFx: the effects laid in under the air's pass, the streaks not dimmed by it) and after. The game is held still for each picture and the flight stepped by the
// script (window.__pilot.step) with one frame drawn after each step, so the trail is laid as in play; the beams, the far ships and the streak are handed to the renderer each frame.
//   mavis-storm-15, mavis-storm-72, mavis-gap-15, mavis-gap-72   inside Mavis 1102's air (15 and 71.7 km, in the great storm and 60 degrees of longitude off it), ships in gravitational cruise far off: out in space,
//                  past the limb, behind the giant, far off in the air, and a hull 30 km off; each as a streak (o.scShips) and as a station's traffic in gravitational cruise (sc: true). Before: SpaceRenderer.oldGcAir
//                  (each streak and flash dimmed by the processor's one ray), after: by the card's fog map. run.json: what each lets through, by the processor's ray and by the card's map (read back by the tool)
//   node tools/air-occlusion-shots.mjs [--realgpu] [--high] [--out docs/air-occlusion/shots] [--only space-lasers,air-farship,mavis-storm-15] [--secs 1.5]
//   -> <out>/<scenario>-<before|after>.png (960 x 540), <out>/<scenario>-strip.png (320 x 180 cells: before, after), <out>/run.json (the frame times held at air-farship, new and old,
//      SwiftShader's unless --realgpu; the readbacks; the fog map's size)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { decodePng, encodePng } from './png.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'air-occlusion', 'shots'))), SECS = Number(opt('--secs', 1.5));
const ONLY = opt('--only', '') ? opt('--only', '').split(',') : null, HIGH = args.includes('--high'); // (--high: the owner's HIGH preset (bloom, its glare's starburst, filmic tone), as tools/air-ticks-shots.mjs sets it)
const { loadData } = await import(pathToFileURL(path.join(ROOT, 'tools/node-data.mjs')).href);
const { iceGiantAt, mavisAt } = await import(pathToFileURL(path.join(ROOT, 'src/space/authored.js')).href);
const { MW1_SEED } = await import(pathToFileURL(path.join(ROOT, 'src/space/world.js')).href);
const ICE = iceGiantAt(MW1_SEED, loadData().space), MAVIS = mavisAt(MW1_SEED, loadData().space); // (the same system: Mavis 1102 is p4, the ice giant p5)

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm', '.bin': 'application/octet-stream' };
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
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
await ctx.addInitScript((high) => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmGrain', '0'); localStorage.setItem('space-wanderer.graphics', JSON.stringify(high ? { renderer: 'gpu', tone: 'filmic', bakedLight: true, planetshine: true, renderScale: 1, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true, navGrid: false } : { renderer: 'gpu', renderScale: 1 })); } catch { /* fine */ }
  let s = 0x2545f491; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}, HIGH);
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => { errors.push(e.message); console.log('page error:', e.message); });
p.on('console', (m) => { if (m.type() === 'error' || /shader|compile/i.test(m.text())) console.log('console:', m.text().slice(0, 400)); });

// the game held still (its clock frozen inside each frame), each drawn frame counted; the renderer handed this script's beams, ships and streak each frame (window.__inject)
const HOLD = `
  window.__holdReady = (async () => {
    const A = await import('/src/render/app.js'), P = A.TerrariumRenderer.prototype;
    if (P.__held) return true;
    P.__held = true; window.__fc = 0;
    const f0 = P.frame, pn = performance.now.bind(performance);
    P.frame = function (...a) {
      if (window.__T) window.__T.push(pn());
      if (!window.__still) { window.__fc++; return f0.apply(this, a); }
      const at = window.__stillAt ?? (window.__stillAt = pn());
      performance.now = () => at;
      this.last = at / 1000;
      try { return f0.apply(this, a); } finally { performance.now = pn; window.__fc++; }
    };
    const R = window.__pilot.renderer, r0 = R.render.bind(R);
    R.render = (ctx, o, sc) => r0(ctx, window.__inject && o && o.models ? window.__inject(o) : o, sc);
    return true;
  })();
`;
const cell = (buf) => { const im = decodePng(buf), k = im.w / 320, out = new Uint8Array(320 * 180 * 4); for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) { const s = (Math.floor(y * k) * im.w + Math.floor(x * k)) * 4, d = (y * 320 + x) * 4; for (let c = 0; c < 4; c++) out[d + c] = im.data[s + c]; } return out; };
const strip = (cells) => { const W = cells.length * 322 - 2, H = 180, out = new Uint8Array(W * H * 4); cells.forEach((c, i) => { for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) { const s = (y * 320 + x) * 4, d = (y * W + i * 322 + x) * 4; out[d] = c[s]; out[d + 1] = c[s + 1]; out[d + 2] = c[s + 2]; } }); for (let i = 0; i < W * H; i++) out[i * 4 + 3] = 255; return encodePng({ w: W, h: H, data: out }); };

const report = { card: REAL ? 'real GPU' : 'SwiftShader (software: frame times are not the game\'s)', ice: ICE, scenarios: {} };
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${encodeURIComponent(ICE.systemId)}&renderer=gpu&gpuframe=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 240000 });
  await p.evaluate(async () => { try { (await import('/src/render/gpu/context.js')).setWarmLimitsForTest(36e5, 9e5, 36e5); } catch { /* fine */ } });
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 480000 }).catch(() => console.log('no card frame: the processor draws'));
  await p.addScriptTag({ content: HOLD });
  await p.evaluate(() => window.__holdReady);
  await p.evaluate(() => window.__pilot.takeHelm());
  await p.waitForTimeout(800);

  /** The ship over the ice giant at alt km, the star sunEl up, flying east at speed (km/s) with its nose `pitch` degrees over the horizon; S.old: the old order (SpaceRenderer.oldAirFx). */
  const place = (S, old) => p.evaluate(async ([S, old, BODY]) => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), Rn = await import('/src/flight/render.js'), pl = window.__pilot, s = pl.session, sc = s.scene, b = sc.byId[BODY], V = W.v3, sh = s.ship;
    window.__still = true;
    if (pl.freeCam) pl.leaveFreeCam();
    Rn.SpaceRenderer.oldAirFx = !!old;
    const R = pl.renderer; R.trailStats = null; if (R.trails) R.trails.reset(); if (R.exLast) R.exLast.clear();
    sh.type = 'survey';
    Object.assign(sh, { dock: null, atSpire: null, dockSpire: null, lift: null, gear: false, mode: 'normal', throttle: 1, hull: 1, fuel: 1, heat: 0.6, shield: 1, redline: null, rlAsk: null, rot: [0, 0, 0], faOff: false, boostT: 0, boostCD: 0 });
    s.inside = false; s.at = null; s.target = null; s.comms.length = 0; pl.dev.flying = 'ship'; s.views.ship = 'chase';
    const fr = { kind: 'spin', id: b.id };
    let best = null;
    for (let i = 0; i < 72; i++) {
      const lon = (i / 72) * Math.PI * 2, n = W.atLatLon(b, 0.25, lon), up = C.dirToWorld(sc, fr, n), P = C.toWorld(sc, fr, V.mul(n, b.R + S.alt)), el = Math.asin(V.dot(up, V.norm(V.sub(sc.star.c, P)))) * 180 / Math.PI;
      if (!best || Math.abs(el - S.sunEl) < Math.abs(best.el - S.sunEl)) best = { lon, el, n };
    }
    const n = best.n;
    sh.fr = fr; sh.p = V.mul(n, b.R + S.alt);
    window.__aim = (S.pitch || 0) * Math.PI / 180;
    const aim = () => { const nn = V.norm(sh.p), east = V.norm(V.cross([0, 0, 1], nn)), a = window.__aim, f = V.norm(V.add(V.mul(east, Math.cos(a)), V.mul(nn, Math.sin(a)))), u = V.norm(V.sub(nn, V.mul(f, V.dot(nn, f)))); sh.f = f; sh.u = u; sh.r = V.mul(V.cross(f, u), -1); };
    window.__level = aim; aim();
    sh.v = V.mul(sh.f, S.speed);
    // (what this script hands the renderer each frame, in the world: beams fanned from the ship, the redline glow, a courser ahead in the air, one far off in space, a ship in gravitational cruise)
    const M = S.mark || {};
    window.__inject = (o) => {
      const me = o.models.find((m) => m.id === 'ship');
      if (!me) return o;
      const out = { ...o, models: o.models.map((m) => (m === me && M.redline ? { ...m, redline: 0.9 } : m)) };
      const f = me.f, u = me.u, r = me.r, at = (a, b2, c, d) => V.add(me.p, V.add(V.add(V.mul(f, a), V.mul(u, b2)), V.mul(r, c * (d || 1))));
      if (M.beams) {
        out.beams = [];
        for (const [pa, ya] of M.fan || [[-1.2, -0.12], [-0.95, 0.1], [-0.75, -0.05], [-0.5, 0.12], [-0.2, -0.1]]) {
          const d = V.norm(V.add(V.add(V.mul(f, Math.cos(pa) * Math.cos(ya)), V.mul(u, Math.sin(pa))), V.mul(r, Math.sin(ya))));
          out.beams.push({ from: V.add(me.p, V.mul(f, 0.012)), to: V.add(me.p, V.mul(d, M.beams)), c: [255, 80, 60], hit: false });
        }
      }
      if (M.ships) {
        const cls = { id: 'courser' }, up = V.norm(me.p.map((x, k) => x - sc.byId[BODY].c[k])), O = { f, r, u, thrust: 0.8 };
        out.models.push({ id: 'npc-near', mesh: 'npc', cls, ...O, p: at(5, 0.3, 0.6) }); // (5 km ahead, in the air)
        out.models.push({ id: 'npc-mid', mesh: 'npc', cls, ...O, p: at(30, 1.5, -4) }); // (30 km ahead, in the haze)
        out.models.push({ id: 'npc-under', mesh: 'npc', cls, ...O, p: V.add(at(40, 0, 6), V.mul(up, -35)) }); // (40 km ahead and 35 km down: under the deck, in the cloud)
        out.models.push({ id: 'npc-space', mesh: 'npc', cls, ...O, p: V.add(at(900, 0, -60), V.mul(up, 420)) }); // (out past the air's top)
        out.scShips = [...(o.scShips || []), { p: V.add(at(900, 0, 150), V.mul(up, 140)), dir: r, speed: 299792 * 6, id: 'sc-test' }];
      }
      return out;
    };
    return { name: b.name, sunEl: +best.el.toFixed(1) };
  }, [S, old, ICE.bodyId]);
  /** Fly secs, a frame drawn after every step (the boost held, the nose kept where place() put it). */
  const fly = (secs, step, boost) => p.evaluate(async ([secs, step, boost]) => {
    const pl = window.__pilot, s = pl.session, sh = s.ship, V = (await import('/src/flight/world3d.js')).v3;
    window.__still = true;
    const frame = async () => { const f0 = window.__fc; const t0 = performance.now(); while (window.__fc === f0 && performance.now() - t0 < 20000) await new Promise((ok) => setTimeout(ok, 5)); };
    for (let i = 0; i < Math.round(secs / step); i++) {
      if (boost) { sh.boostT = 3; sh.boostCD = 3; }
      window.__level();
      pl.step(step);
      await frame();
    }
    const R = pl.renderer, G = R.stats.gpuFrame;
    return { t: +s.t.toFixed(2), alt: +(V.len(sh.p) - s.scene.byId[sh.fr.id].R).toFixed(1), air: !!R.airFrame, airCard: !!R.airCard, fog: R.stats.airFog || null, fx: R.fxLast || null, readbacks: G ? G.readbacks : null, syncs: G ? G.syncs : null };
  }, [secs, step, boost]);
  /** The free camera off the ship's side (dist km, up km), looking at it, turned down `down` degrees. */
  const side = (dist, up, down) => p.evaluate(async ([dist, up, down]) => {
    const C = await import('/src/flight/craft.js'), V = (await import('/src/flight/world3d.js')).v3, pl = window.__pilot, s = pl.session, sh = s.ship;
    pl.enterFreeCam();
    const P = C.toWorld(s.scene, sh.fr, sh.p), f = C.dirToWorld(s.scene, sh.fr, sh.f), r = C.dirToWorld(s.scene, sh.fr, sh.r), n = V.norm(V.sub(P, s.scene.byId[sh.fr.id].c));
    const eye = V.add(P, V.add(V.add(V.mul(r, dist), V.mul(f, -dist * 0.5)), V.mul(n, up)));
    let look = V.norm(V.sub(P, eye));
    const rr0 = V.norm(V.cross(look, n)), a = (down * Math.PI) / 180;
    look = V.norm(V.sub(V.mul(look, Math.cos(a)), V.mul(V.cross(rr0, look), Math.sin(a))));
    const rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look);
    Object.assign(s.fcam, { p: eye, f: look, r: rr, u: uu, hud: false, note: null });
  }, [dist, up, down]);
  /** The free camera behind the ship (back km, up km), looking along its way, turned down `down` degrees (no HUD). */
  const behind = (back, up, down) => p.evaluate(async ([back, up, down]) => {
    const C = await import('/src/flight/craft.js'), V = (await import('/src/flight/world3d.js')).v3, pl = window.__pilot, s = pl.session, sh = s.ship;
    pl.enterFreeCam();
    const P = C.toWorld(s.scene, sh.fr, sh.p), f = C.dirToWorld(s.scene, sh.fr, sh.f), n = V.norm(V.sub(P, s.scene.byId[sh.fr.id].c));
    const eye = V.add(P, V.add(V.mul(f, -back), V.mul(n, up))), a = (down * Math.PI) / 180;
    const look = V.norm(V.sub(V.mul(f, Math.cos(a)), V.mul(n, Math.sin(a)))), rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look);
    Object.assign(s.fcam, { p: eye, f: look, r: rr, u: uu, hud: false, note: null });
  }, [back, up, down]);
  const settle = async () => { await p.evaluate(() => { window.__stillAt = null; }); await p.waitForTimeout(REAL ? 300 : 1500); };
  const shot = async (name) => { const f = path.join(OUT, `${name}.png`), buf = await p.screenshot({ path: f }); console.log(`  ${path.relative(ROOT, f)}`); return cell(buf); };
  const heldMs = () => p.evaluate(async () => { window.__T = []; await new Promise((ok) => setTimeout(ok, 3000)); const T = window.__T; window.__T = null; const d = T.slice(1).map((x, i) => x - T[i]).sort((a, b) => a - b); return d.length ? { frames: d.length, median: +d[d.length >> 1].toFixed(1), p90: +d[Math.floor(d.length * 0.9)].toFixed(1) } : null; });

  const SC = {
    'space-lasers': { alt: 450, pitch: 28, speed: 0.46, sunEl: 30, boost: true, mark: { beams: 6, redline: true }, cam: ['side', 0.22, 0.02, 14] },
    'space-chase': { alt: 450, pitch: -11, speed: 0.46, sunEl: 30, boost: true, mark: { beams: 6, redline: true }, cam: ['chase'] },
    'space-far': { alt: 1500, pitch: 28, speed: 0.46, sunEl: 30, boost: true, mark: { beams: 6, redline: true }, cam: ['side', 0.22, 0.02, 24] },
    'air-farship': { alt: 71.7, pitch: 0, speed: 0.46, sunEl: 25, boost: true, mark: { beams: 4, ships: true, fan: [[-0.04, -0.03], [0.02, 0.03], [0.06, 0.0]] }, cam: ['behind', 0.16, 0.035, -3], time: true },
    'air-deep': { alt: 15, pitch: 6, speed: 0.46, sunEl: 25, boost: true, mark: { beams: 4, ships: true, redline: true }, cam: ['side', 0.2, 0.01, 0] },
  };
  for (const [name, S] of Object.entries(SC)) {
    if (ONLY && !ONLY.includes(name)) continue;
    const R = report.scenarios[name] = {}, cells = [];
    for (const old of [true, false]) {
      const tag = old ? 'before' : 'after';
      R[tag] = { place: await place(S, old) };
      R[tag].flight = await fly(SECS, 1 / 20, S.boost);
      if (S.cam[0] === 'side') await side(S.cam[1], S.cam[2], S.cam[3]);
      if (S.cam[0] === 'behind') await behind(S.cam[1], S.cam[2], S.cam[3]);
      await settle();
      console.log(`${name}/${tag}: ${JSON.stringify(R[tag].flight)}`);
      cells.push(await shot(`${name}-${tag}`));
      if (S.time) R[tag].heldMs = await heldMs();
      // (the fog map's own cost: drawn 20 times over the last frame's march, the card waited for (a measuring tool's finish, not the game's))
      if (S.time && !old) R[tag].fogMapMs = await p.evaluate(async () => {
        const GA = (await import('/src/flight/gpu-air-draw.js')).gpuAir();
        if (!GA || !GA.view) return null;
        const gl = GA.gl, px = new Float32Array(4), wait = (M) => { gl.bindFramebuffer(gl.FRAMEBUFFER, M.fb || GA.fogT.fb); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }; // (a one-pixel read to wait for the card: the tool's, not the game's)
        const M0 = GA.fogMap(); if (!M0) return { drawn: false };
        wait(M0);
        const t0 = performance.now(); for (let i = 0; i < 20; i++) GA.fogMap(); wait(M0);
        const t1 = performance.now(); wait(M0); const t2 = performance.now();
        return { drawn: true, ms: +((t1 - t0 - (t2 - t1)) / 20).toFixed(3), size: [GA.fogT.w, GA.fogT.h], readMs: +(t2 - t1).toFixed(3) };
      });
      if (S.cam[0] !== 'chase') await p.evaluate(() => window.__pilot.leaveFreeCam());
    }
    const f = path.join(OUT, `${name}-strip.png`); fs.writeFileSync(f, strip(cells)); console.log(`  ${path.relative(ROOT, f)}`);
  }
  await p.evaluate(async () => { (await import('/src/flight/render.js')).SpaceRenderer.oldAirFx = false; window.__inject = null; });

  // ───── Mavis 1102 from inside its air (the owner's report, 2027-01-02): ships in gravitational cruise far off, out in space, past the limb, behind the giant and far off in the air ─────
  // Each far ship is placed by its direction in the view (yaw, pitch from the camera's forward, degrees) and its distance (km; 'behind': that far past where the ray leaves the giant's sphere),
  // and handed to the renderer twice: as a ship crossing the system in gravitational cruise (o.scShips: the streak) and as a station's traffic in gravitational cruise (a model with sc: true:
  // a point of light past 40 km, a hull nearer, its drive's plume). The camera is the free camera at the ship's place, level, looking east (turned `look` degrees round the local up).
  /** The camera in Mavis's air at alt km over (the great storm's middle, or a clear gap `gap` degrees of longitude off it), the giant turned so it stands `sunDeg` past noon. */
  const placeMavis = (S) => p.evaluate(async ([S, BODY]) => {
    const Wd = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), A = await import('/src/flight/atmosphere.js'), G = await import('/src/flight/greatstorm.js');
    const pl = window.__pilot, s = pl.session, sc = s.scene, b = sc.byId[BODY], V = Wd.v3, sh = s.ship, mt = sc.mt || 0;
    window.__still = true;
    if (pl.freeCam) pl.leaveFreeCam();
    const W = A.weatherOf(b), g = A.greatOf(W) ? G.greatCenter(A.greatOf(W), mt) : { lat: 0.3, lon: 0 };
    const lat = g.lat + (S.gapLat || 0) * Math.PI / 180, lon = g.lon + (S.gap || 0) * Math.PI / 180;
    const ax = b.basis[2], Ld = V.norm(V.mul(b.c, -1)), perp = V.norm(V.sub(Ld, V.mul(ax, V.dot(Ld, ax))));
    const n0 = Wd.rotate(Wd.atLatLon(b, 0, lon), b.axis, b.spin), np = V.norm(V.sub(n0, V.mul(ax, V.dot(n0, ax))));
    b.spin0 = (b.spin0 || 0) - Math.atan2(V.dot(V.cross(perp, np), ax), V.dot(perp, np)) + (S.sunDeg ?? 30) * Math.PI / 180;
    Wd.advance(sc, mt);
    Object.assign(sh, { dock: null, atSpire: null, dockSpire: null, lift: null, gear: false, mode: 'normal', throttle: 0, hull: 1, fuel: 1, heat: 0.2, shield: 1, redline: null, rlAsk: null, rot: [0, 0, 0], v: [0, 0, 0], boostT: 0 });
    s.inside = false; s.at = null; s.target = null; s.comms.length = 0; pl.dev.flying = 'ship'; s.views.ship = 'chase';
    const n = Wd.atLatLon(b, lat, lon);
    sh.fr = { kind: 'spin', id: b.id }; sh.p = V.mul(n, b.R + S.alt);
    const east = V.norm(V.cross(b.basis ? [0, 0, 1] : [0, 0, 1], n)), B = C.ortho(east, n); sh.f = B.f; sh.r = B.r; sh.u = B.u; sh.v = [0, 0, 0];
    window.__level = () => {};
    // (the camera 0.3 km over the ship, level, turned `look` degrees round the up: the ship under the view)
    pl.enterFreeCam();
    const P = C.toWorld(sc, sh.fr, sh.p), up = V.norm(V.sub(P, b.c)), e0 = C.dirToWorld(sc, sh.fr, sh.f), a = (S.look || 0) * Math.PI / 180;
    const nr = V.norm(V.cross(e0, up)), fw = V.norm(V.add(V.mul(e0, Math.cos(a)), V.mul(nr, Math.sin(a)))), pa = (S.camPitch || 0) * Math.PI / 180;
    const look = V.norm(V.add(V.mul(fw, Math.cos(pa)), V.mul(up, Math.sin(pa)))), rr = V.norm(V.cross(look, up)), uu = V.cross(rr, look);
    Object.assign(s.fcam, { p: V.add(P, V.mul(up, 0.3)), f: look, r: rr, u: uu, hud: false, note: null });
    const dip = Math.acos(b.R / (b.R + S.alt)) * 180 / Math.PI; // (how far under level the giant's edge stands: the limb)
    const R = pl.renderer; if (R.trails) R.trails.reset(); if (R.exLast) R.exLast.clear(); R.trailStats = null;
    window.__farLog = null;
    window.__inject = (o) => {
      const cam = o.cam, bc = sc.byId[BODY].c, Rb = sc.byId[BODY].R, out = { ...o, models: [...o.models], scShips: [...(o.scShips || [])] }, log = [];
      const dirOf = (yaw, pitch) => { const y = yaw * Math.PI / 180, q = pitch * Math.PI / 180; return V.norm(V.add(V.mul(V.add(V.mul(cam.f, Math.cos(y)), V.mul(cam.r, Math.sin(y))), Math.cos(q)), V.mul(cam.u, Math.sin(q)))); };
      for (const F of S.far) {
        const pitch = F.pitch === 'limb' ? -dip + (F.dp || 0) : F.pitch, d = dirOf(F.yaw, pitch);
        let dist = F.km;
        if (F.behind) { const oc = V.sub(bc, cam.p), t = V.dot(oc, d), m2 = V.dot(oc, oc) - t * t; if (m2 < Rb * Rb) dist = t + Math.sqrt(Rb * Rb - m2) + F.km; }
        const P = V.add(cam.p, V.mul(d, dist)), side = V.norm(V.cross(d, cam.u));
        if (F.as !== 'model') out.scShips.push({ p: P, dir: side, speed: 299792 * 6, id: `sc-${F.tag}` });
        if (F.as !== 'streak') {
          const B2 = C.ortho(side, cam.u);
          out.models.push({ id: `npc-${F.tag}`, mesh: 'npc', cls: { id: 'courser' }, p: F.as === 'both' ? V.add(P, V.mul(cam.u, dist * 0.02)) : P, f: B2.f, r: B2.r, u: B2.u, thrust: 1, sc: true, flash: 0 });
        }
        log.push({ tag: F.tag, km: +dist.toFixed(0), pitch: +pitch.toFixed(2), alt: +(V.len(V.sub(P, bc)) - Rb).toFixed(0), behindBody: !!Wd.occluder(sc, cam.p, P) });
      }
      window.__farLog = log;
      return out;
    };
    return { name: b.name, lat: +(lat * 57.2958).toFixed(1), lon: +((lon * 57.2958) % 360).toFixed(1), dip: +dip.toFixed(2) };
  }, [S, MAVIS.bodyId]);
  // (yaw left for the streaks, right for the traffic models; 'both': the same place, a streak and a model 2% of the way above it)
  const FAR = [
    { tag: 'space', yaw: -22, pitch: 14, km: 1500 }, // (out in space over the cloud tops)
    { tag: 'limb', yaw: -8, pitch: 'limb', dp: 0.6, km: 4000 }, // (just over the giant's edge, far past it)
    { tag: 'behind', yaw: 8, pitch: -18, km: 2500, behind: true }, // (on the far side of the giant: behind its body)
    { tag: 'air', yaw: 22, pitch: -0.5, km: 300 }, // (in the air, far off)
    { tag: 'near', yaw: 30, pitch: 3, km: 30, as: 'model' }, // (a hull 30 km off in the air, its drive lit)
  ].map((F) => ({ as: 'both', ...F }));
  const MSC = {
    'mavis-storm-15': { alt: 15, sunDeg: 30, far: FAR, camPitch: 0 },
    'mavis-storm-72': { alt: 71.7, sunDeg: 30, far: FAR, camPitch: 0 },
    'mavis-gap-15': { alt: 15, sunDeg: 30, gap: 60, far: FAR, camPitch: 0 },
    'mavis-gap-72': { alt: 71.7, sunDeg: 30, gap: 60, far: FAR, camPitch: 0 },
  };
  const FIXES = (process.env.AIR_GC_FIX_OFF ? [true] : [true, false]); // (before: SpaceRenderer.oldGcAir, the far ships as they were drawn before this work; after: as now)
  for (const [name, S] of Object.entries(MSC)) {
    if (ONLY && !ONLY.includes(name)) continue;
    const Rr = report.scenarios[name] = {}, cells = [];
    for (const old of FIXES) {
      const tag = old ? 'before' : 'after';
      await p.evaluate(async (old) => { (await import('/src/flight/render.js')).SpaceRenderer.oldGcAir = old; }, old);
      Rr[tag] = { place: await placeMavis(S) };
      Rr[tag].flight = await fly(0.5, 1 / 20, false);
      await settle();
      Rr[tag].far = await p.evaluate(() => window.__farLog);
      Rr[tag].overlays = await p.evaluate(() => window.__pilot.renderer.ovStats || null);
      console.log(`${name}/${tag}: ${JSON.stringify(Rr[tag].place)} ${JSON.stringify(Rr[tag].flight)} ${JSON.stringify(Rr[tag].far)}`);
      cells.push(await shot(`${name}-${tag}`));
      // (what the air lets through to each far ship: the processor's one ray (airProbe, what the streaks took before) and the card's fog map at its distance (read back here by the tool, not the game))
      Rr[tag].seen = await p.evaluate(async (BODY) => {
        const GA = (await import('/src/flight/gpu-air-draw.js')).gpuAir(), Ga = await import('/src/flight/gpu-air.js'), Rn = await import('/src/flight/render.js'), pl = window.__pilot, R = pl.renderer, s = pl.session;
        if (!GA || !GA.fogT || !R.airCard || !window.__farLog) return null;
        const gl = GA.gl, M = GA.fogT, px = new Float32Array(M.w * M.h * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, M.fb); gl.readBuffer(gl.COLOR_ATTACHMENT1); gl.readPixels(0, 0, M.w, M.h, gl.RGBA, gl.FLOAT, px); gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        const nfx = M.w / Ga.FOG.n, step = GA.view.A.step * Ga.FOG.stride, off = (GA.view.A.step * (Ga.FOG.stride - 1)) / 2, cam = R.o.cam, H = R.R.h;
        const out = [];
        for (const e of window.__farLog) for (const m of [(R.o.scShips || []).find((x) => x.id === `sc-${e.tag}`), (R.o.models || []).find((x) => x.id === `npc-${e.tag}`)]) {
          if (!m) continue;
          const as = m.mesh ? 'model' : 'streak', q = Rn.SpaceRenderer.project(cam, m.p); if (!q) { out.push({ tag: e.tag, as, q: null }); continue; }
          const d = Math.hypot(m.p[0] - cam.p[0], m.p[1] - cam.p[1], m.p[2] - cam.p[2]), x = Math.max(0, Math.min(R.R.w - 1, q.x)), y = Math.max(0, Math.min(H - 1, q.y));
          const i = Math.max(0, Math.min(nfx - 1, Math.round((x + off) / step - 0.5))), j = Math.max(0, Math.min(M.h - 1, Math.round((y + off) / step - 0.5))), kq = Math.max(0, Math.min(Ga.FOG.n - 1, Ga.fogSlice(d)));
          const at = (k) => px[(j * M.w + k * nfx + i) * 4 + 1]; // (the green channel's T)
          out.push({ tag: e.tag, as, x: +q.x.toFixed(1), y: +q.y.toFixed(1), km: +d.toFixed(0), cpu: +R.airFrame.A.through(Math.round(x), Math.round(y), d).toFixed(4), map: +at(Math.round(kq)).toFixed(4), mapLast: +at(Ga.FOG.n - 1).toFixed(4) });
        }
        return out;
      }, MAVIS.bodyId);
      console.log(`  seen: ${JSON.stringify(Rr[tag].seen)}`);
      await p.evaluate(() => window.__pilot.leaveFreeCam());
    }
    const f = path.join(OUT, `${name}-strip.png`); fs.writeFileSync(f, strip(cells)); console.log(`  ${path.relative(ROOT, f)}`);
  }
  await p.evaluate(async () => { (await import('/src/flight/render.js')).SpaceRenderer.oldGcAir = false; window.__inject = null; });
} finally {
  report.errors = [...new Set(errors)].slice(0, 20);
  fs.writeFileSync(path.join(OUT, 'run.json'), `${JSON.stringify(report, null, 1)}\n`);
  console.log(`report: ${path.relative(ROOT, path.join(OUT, 'run.json'))}`);
  await browser.close();
  srv.close();
}
