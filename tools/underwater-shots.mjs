// The view under the sea in the real game (index.html in headless Chromium on the card: SwiftShader here, the machine's own card with --realgpu), the free camera put where each picture wants it,
// the game HELD STILL for the picture (the clock frozen inside each frame and the mission's time set to one moment), so the same tree draws the same bytes and two trees can be compared.
//   node tools/underwater-shots.mjs --bench [--root DIR] [--realgpu]   the pass alone on a frame of its own, timed (see bench below)
//   node tools/underwater-shots.mjs [--realgpu] [--out docs/worlds/near/underwater] [--tag after] [--root DIR] [--worlds earth,damian] [--only shallow,mid] [--time] [--against before]
//   -> <out>/<world>-<scene>-<tag>.png (and <world>-strip-<tag>.png: the underwater scenes in a row)
// --root: another tree of the game to photograph the same way (the "before": a checkout of main). --against <tag>: the ABOVE-WATER scenes' pixels compared with <out>/<world>-<scene>-<tag>.png,
// identical or not, the count of pixels that differ printed (the film's grain is off for the pictures: it moves every frame; --grain leaves it as set) (the underwater view must not touch a picture taken above the water). --time: the frame's milliseconds (frozen frames, SwiftShader's
// unless --realgpu) with the underwater pass on and off (?under=0 is not a flag: the pass's own stats say what it cost), and the readbacks a frame.
// Worlds: earth (real:sol, the golden run's Earth: a map-drawn world, its shelf by the distance to land) and damian (Damian 1020, the Mavis system's water world: clearer water, its own floor).
// Scenes (each on a sunlit COAST found once a world, the same finder as tools/seabed-shots.mjs; the path runs seaward from a spot 9 km inland; Damian's reef has its own):
//   above water (the byte-identical check): air (500 m up over 40 m of water, looking down), surface (3 m over the waves, along the horizon), coast (60 m up looking back at the shore)
//   under it: shallow (3 m down in 12 m of water), mid (15 m down in 40 m), deep (80 m down over the deep floor), up (6 m down looking up toward the star: the Snell window, the sun's disc, the mirror),
//   floor (2.5 m over a 7 m floor: the caustics), and the waterline crossing: wl+30, wl+8, wl0, wl-8, wl-30 (the eye that many cm over or under the WAVE surface at it, level).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { decodePng, encodePng } from './png.mjs';

const TOOLS_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', TOOLS_ROOT)), REAL = realGpu(args);
const OUT = path.resolve(opt('--out', path.join(TOOLS_ROOT, 'docs', 'worlds', 'near', 'underwater'))), TAG = opt('--tag', 'after'), TIME = args.includes('--time'), AGAINST = opt('--against', '');
const ALL_WORLDS = {
  earth: { system: 'real:sol', body: 'earth' },
  damian: { system: 'mw1:-1.0.0.11', body: 'p4d', reef: true },
  earth2: { system: 'mw1:6.-4.6.4', body: 'p2' },
};
const WORLDS = opt('--worlds', 'earth,damian').split(',').map((n) => ({ name: n, ...ALL_WORLDS[n] })).filter((w) => w.system);
const ONLY = opt('--only', '') ? opt('--only', '').split(',') : null;
// depth: the water's depth wanted under the eye (m; the path finds where it is); alt: m over the sea's MEAN level (negative: under it); wave: m over the WAVE surface at the eye instead; pitch: degrees down;
// sun: turn the heading toward the star's side (the looking-up picture); above: a picture taken above the water (compared --against)
const SCENES = [
  { n: 'air', depth: 40, alt: 500, pitch: 28, above: true },
  { n: 'surface', depth: 40, alt: 3, pitch: 4, above: true },
  { n: 'coast', depth: 12, alt: 60, pitch: 8, back: true, above: true },
  { n: 'shallow', depth: 12, alt: -3, pitch: 10 },
  { n: 'mid', depth: 40, alt: -15, pitch: 15 },
  { n: 'deep', depth: 1500, alt: -80, pitch: 5 },
  { n: 'up', depth: 40, alt: -6, pitch: -48, sun: true },
  { n: 'floor', depth: 7, alt: -4.5, pitch: 38, sun: true },
  { n: 'wl+30', depth: 40, wave: 0.3, pitch: 0 },
  { n: 'wl+8', depth: 40, wave: 0.08, pitch: 0 },
  { n: 'wl0', depth: 40, wave: 0, pitch: 0 },
  { n: 'wl-8', depth: 40, wave: -0.08, pitch: 0 },
  { n: 'wl-30', depth: 40, wave: -0.3, pitch: 0 },
].filter((s) => !ONLY || ONLY.includes(s.n));
const STRIP = ['shallow', 'mid', 'deep', 'up', 'floor', 'wl+8', 'wl0', 'wl-8'];
const T_SHOT = 7200.25; // (the mission's moment every picture is taken at: seconds past the flight's start)

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm' };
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
if (args.includes('--grain')) await ctx.addInitScript(() => { window.__keepGrain = true; }); // (--grain: the film's grain left on: it moves every frame, so no two pictures are the same bytes)
await ctx.addInitScript(() => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); if (!window.__keepGrain) localStorage.setItem('space-wanderer.filmGrain', '0'); } catch { /* fine */ }
  // (no random encounters while the pictures are taken: pirates and interdictions roll Math.random once a flight has gone on a while)
  let s = 0x2545f491; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
});
let p = null;
const freshPage = async () => {
  if (p) await p.close();
  p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 240)); });
};

/** The game held still: each frame of the game's loop runs with the clock stopped inside it (no time passes: dt 0), while window.__still is set; and the mission's time put at one moment. */
const HOLD = `
  window.__holdReady = (async () => {
    const A = await import('/src/render/app.js'), P = A.TerrariumRenderer.prototype;
    if (P.__held) return true;
    P.__held = true;
    const f0 = P.frame, pn = performance.now.bind(performance);
    P.frame = function (...a) {
      if (!window.__still) return f0.apply(this, a);
      const at = window.__stillAt ?? (window.__stillAt = pn());
      performance.now = () => at;
      this.last = at / 1000;
      try { return f0.apply(this, a); } finally { performance.now = pn; }
    };
    return true;
  })();
  window.__atMoment = async (T) => {
    const W = await import('/src/flight/world3d.js'), s = window.__pilot.session, sc = s.scene;
    s.t = T; sc.t = T; W.advance(sc, s.mt0 + T);
    return sc.mt;
  };
`;

/** Finds, once a world, the coast path (the spot 9 km inland on the sunlit side, the heading seaward) and the water's depth along it. Stored on window.__sp. */
const findSpots = (BODY, REEF) => p.evaluate(async ([BODY, REEF]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, body = pl.session.scene.byId[BODY], V = W.v3;
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
  const km = (d) => d / body.R, mv = (n, t, d) => V.norm(V.add(V.mul(n, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
  let best = null;
  if (REEF) { // (Damian's reef: from its middle out east along the coast's own frame, the star wherever it is)
    const C = await import('/src/flight/coast.js'), a = C.coastToBody(body, 0, 0), b = C.coastToBody(body, 1000, 0);
    best = { n: a, head: V.norm(V.sub(b, V.mul(a, V.dot(b, a)))), base: 0 };
  }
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
      best = { n: spot, head: V.norm(V.sub(t, V.mul(spot, V.dot(t, spot)))), base: 9 };
    }
  }
  const at = (s) => mv(best.n, best.head, best.base + s), prof = [];
  const depthAt = (q) => { const d = W.bedDepthM ? W.bedDepthM(body, q) : null; return d == null ? null : d; };
  for (let s = 0; s <= 400; s += 0.05 * (1 + Math.floor(s / 4))) prof.push([s, depthAt(at(s))]);
  const where = (d) => { for (const [s, b] of prof) if (b != null && b >= d) return s; return prof[prof.length - 1][0]; };
  best.at = {}; for (const d of [7, 12, 40, 1500]) best.at[d] = where(d);
  best.sun = Lb;
  window.__sp = best;
  return { base: best.base, R: body.R, at: best.at, sunUp: +V.dot(best.n, Lb).toFixed(2) };
}, [BODY, REEF]);

/** The free camera put per scene (see the header), the ship hung well off to the side; returns where (the water's depth, the wave's height at the eye). */
const put = (BODY, sc, atS) => p.evaluate(async ([BODY, sc, atS, T_SHOT]) => {
  T_SHOT = window.__T_SHOT ?? T_SHOT;
  const W = await import('/src/flight/world3d.js'), S = await import('/src/flight/sea.js'), pl = window.__pilot, Sc = pl.session.scene, body = Sc.byId[BODY], sh = pl.session.ship, V = W.v3, SP = window.__sp;
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const km = (d) => d / body.R, mv = (n, t, d) => V.norm(V.add(V.mul(n, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
  const n = mv(SP.n, SP.head, SP.base + atS);
  let head = sc.back ? V.mul(SP.head, -1) : SP.head;
  if (sc.sun) { const L = V.sub(SP.sun, V.mul(n, V.dot(SP.sun, n))); if (V.len(L) > 1e-6) head = V.norm(L); }
  let alt = sc.alt;
  const mt = await window.__atMoment(T_SHOT);
  const sea = S.seaSample(body, n, mt, {});
  if (sc.wave != null) alt = sea.h + sc.wave;
  const pitch = (sc.pitch * Math.PI) / 180, g = V.mul(n, body.R + W.SEA_H), fwd = V.norm(V.sub(head, V.mul(n, V.dot(head, n))));
  const P = V.add(g, V.mul(n, alt / 1000));
  const look = V.norm(V.add(V.mul(fwd, Math.cos(pitch)), V.mul(n, -Math.sin(pitch))));
  const rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  sh.p = V.add(V.add(g, V.mul(n, 2)), V.mul(rr, 1.5)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false;
  return { s: +atS.toFixed(2), alt: +alt.toFixed(3), wave: +sea.h.toFixed(3), depth: W.bedDepthM ? +(W.bedDepthM(body, n) ?? 0).toFixed(1) : null };
}, [BODY, sc, atS, T_SHOT]);

/**
 * The cost (SwiftShader's unless --realgpu): the time between the game's frames over n frozen frames (each the same picture: the card's work shows in it, nothing waits on it), with the underwater pass and
 * with it left out (gpu-under-draw.js setGpuUnderForTest(null): the frame as the sea passes drew it), the pass alone (drawn again eight times over the frozen frame and the card waited for by a pixel read back: passMs, a measurement's sync the game never makes), and the readbacks a frame.
 */
const timing = (n) => p.evaluate(async (n) => {
  const A = await import('/src/render/app.js'), P = A.TerrariumRenderer.prototype, pn = window.__realNow || (window.__realNow = performance.now.bind(performance));
  const { SpaceRenderer } = await import('/src/flight/render.js'), D = await import('/src/flight/gpu-under-draw.js');
  if (!P.__timed) { P.__timed = true; const f0 = P.frame; P.frame = function (...a) { if (window.__T) window.__T.at.push(pn()); return f0.apply(this, a); }; }
  if (!SpaceRenderer.prototype.__timedU) { SpaceRenderer.prototype.__timedU = true; const r0 = SpaceRenderer.prototype.render; SpaceRenderer.prototype.render = function (...a) { const r = r0.apply(this, a); const T = window.__T, s = this.stats || {}; if (T) { if (s.gpuUnder) T.under++; if (s.gpuFrame) T.rb = Math.max(T.rb, s.gpuFrame.readbacks || 0); } return r; }; }
  const run = async () => {
    window.__T = { at: [], under: 0, rb: 0 };
    while (window.__T.at.length < n + 2) await new Promise((ok) => setTimeout(ok, 30));
    const T = window.__T; window.__T = null;
    const d = []; for (let i = 2; i < T.at.length; i++) d.push(T.at[i] - T.at[i - 1]);
    d.sort((x, y) => x - y);
    return { ms: +d[d.length >> 1].toFixed(2), under: T.under, rb: T.rb };
  };
  const on = await run();
  if (D.setGpuUnderForTest) D.setGpuUnderForTest(null);
  await new Promise((ok) => setTimeout(ok, 400));
  const off = await run();
  if (D.setGpuUnderForTest) D.setGpuUnderForTest(undefined);
  { const t0 = pn(); while (!(window.__pilot.renderer.stats && window.__pilot.renderer.stats.gpuUnder) && pn() - t0 < 6000) await new Promise((ok) => setTimeout(ok, 100)); } // (the pass back in a frame)
  // the pass alone, timed on its own (a measurement's sync, never the game's): drawn again over the frame as it stands, eight times, then the card waited for; the median of five
  let passMs = null;
  const r = window.__pilot.renderer, G = D.gpuUnder(), Fm = await import('/src/render/gpu/frame.js'), Cx = await import('/src/render/gpu/context.js'), F = Cx.gpuDevice() && Fm.frameOf(Cx.gpuDevice());
  if (G && F && r && r.underBlock && r.stats && r.stats.gpuUnder) {
    const gl = G.gl, ms = [], px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // (a pixel read back to wait for the card: finish() alone does not wait here)
    G.over(F, r.underBlock); wait();
    for (let b = 0; b < 5; b++) { const t = pn(); for (let i = 0; i < 8; i++) G.over(F, r.underBlock); wait(); ms.push((pn() - t) / 8); }
    ms.sort((x, y) => x - y); passMs = +ms[2].toFixed(2);
  }
  return { frameMs: on.ms, withoutPassMs: off.ms, passMs, passFrames: on.under, readbacks: Math.max(on.rb, off.rb) };
}, n);

/**
 * --bench: the pass alone, on a frame of its own (a 320 x 180 picture: the sky over a floor 8 to 48 m off, a GpuFrame like the game's), in a page with nothing else: the block planned in Node by the tree's own
 * planUnder (earth1 of the Milky Way's first systems, deep water, at a fixed moment) for a few eyes, the tree's own shader drawn 24 times a batch and the card waited for by a pixel read (a measurement's sync),
 * the median of seven batches. --root another tree: its own planner and shader (the before's has no waves: its block is its own).
 */
async function bench() {
  const { data } = await import(pathToFileURL(path.join(ROOT, 'tests', 'helpers.mjs')).href);
  const W3 = await import(pathToFileURL(path.join(ROOT, 'src', 'flight', 'world3d.js')).href), U = await import(pathToFileURL(path.join(ROOT, 'src', 'flight', 'gpu-under.js')).href);
  const { MW1_SEED } = await import(pathToFileURL(path.join(ROOT, 'src', 'space', 'world.js')).href);
  const body = W3.systemScene(MW1_SEED, 'mw1:-1.-7.3.2', data.space, 0).byId.p4, V = W3.v3;
  let n = null; for (let k = 0; k < 2000 && !n; k++) { const q = W3.atLatLon(body, 0.31 + (k % 7) * 0.05, 0.7 + k * 0.013); if (W3.wetAt(body, q) && (W3.bedDepthM(body, q) ?? 0) > 60) n = q; }
  const Lb = V.norm(V.add(V.mul(n, 0.6), V.mul(V.norm(V.cross(n, [0, 1, 0])), 0.8)));
  const blocks = [];
  for (const [name, h, pitch] of [['deep 15 m, level', -15, 0], ['5 m, looking up', -5, -30], ['at the waterline', 0.02, 0]]) {
    const e = V.norm(V.cross(n, [0, 1, 0])), pr = (pitch * Math.PI) / 180, f = V.norm(V.add(V.mul(e, Math.cos(pr)), V.mul(n, -Math.sin(pr)))), r = V.norm(V.cross(f, n)), u = V.cross(r, f);
    const out = new Float32Array(U.UNDER_FLOATS), mt = 4321.5;
    let hh = h; if (h > -1) { const S = await import(pathToFileURL(path.join(ROOT, 'src', 'flight', 'sea.js')).href); hh = S.seaSample(body, n, mt, {}).h + h; }
    const P = U.planUnder({ body, eyeB: V.mul(n, body.R + hh / 1000), fB: f, rB: r, uB: u, Lb, skyC: [90, 130, 200], atmo: 1, t: mt % 3600, mt, pal: { shallow: [50, 110, 150] }, floorM: 200 }, { W: 320, H: 180, focal: 250 }, out);
    if (P) blocks.push({ name, block: [...out] });
  }
  await freshPage();
  await p.goto(`http://127.0.0.1:${srv.address().port}/manifest.webmanifest`);
  const res = await p.evaluate(async (blocks) => {
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
    const gl = canvas.getContext('webgl2'), float = !!gl.getExtension('EXT_color_buffer_float');
    const Fm = await import('/src/render/gpu/frame.js'), D = await import('/src/flight/gpu-under-draw.js');
    const dev = { gl, zMode: float ? 'float' : 'bytes', colorMode: 'ldr', generation: 1, lost: false };
    const F = new Fm.GpuFrame(gl, dev.zMode, 'ldr'); F.size(320, 180);
    const buf = new Uint32Array(320 * 180), depth = new Float32Array(320 * 180);
    for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) { const i = y * 320 + x; buf[i] = 0xff806040; depth[i] = y < 90 ? 0 : 1 / (8 + 40 * (1 - (y - 90) / 90)); }
    const G = new D.GpuUnder(dev), px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const out = [];
    for (const { name, block } of blocks) {
      const B = new Float32Array(block), ms = [];
      F.where = 'cpu'; F.upload({ buf: buf.buffer, depth });
      G.over(F, B); wait();
      for (let b = 0; b < 7; b++) { const t = performance.now(); for (let i = 0; i < 24; i++) G.over(F, B); wait(); ms.push((performance.now() - t) / 24); }
      ms.sort((a, c) => a - c);
      out.push({ name, ms: +ms[3].toFixed(2), err: gl.getError() });
    }
    return { renderer: gl.getParameter(gl.RENDERER), out };
  }, blocks);
  console.log('the underwater pass alone, 320 x 180,', res.renderer, '(' + (REAL ? 'the real card' : 'SwiftShader: the processor standing in for a card') + ')');
  for (const o of res.out) console.log(`  ${o.name.padEnd(20)} ${o.ms} ms a pass${o.err ? ` (GL error ${o.err})` : ''}`);
}

const shots = {};
if (args.includes('--bench')) { try { await bench(); } finally { await browser.close(); srv.close(); } process.exit(0); }
try {
  for (const w of WORLDS) {
    await freshPage();
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${w.system}&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gpureal=1`);
    await p.waitForFunction(() => window.__pilot, null, { timeout: 180000 });
    await p.evaluate(async () => { try { (await import('/src/render/gpu/context.js')).setWarmLimitsForTest(36e5, 9e5, 36e5); } catch { /* fine */ } });
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 180000 });
    await p.evaluate(HOLD);
    await p.evaluate(() => window.__holdReady);
    await p.waitForTimeout(2500);
    await p.evaluate(() => window.__pilot.devOcean && window.__pilot.devOcean({ mode: 'ground' })).catch(() => null);
    await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* fine */ } });
    await p.evaluate((T) => window.__atMoment(T), T_SHOT); // (the moment first: the star's side the coast is found on is the one the pictures have)
    const spot = await findSpots(w.body, !!w.reef);
    if (w.reef) { // (Damian's reef is where it is: the moment is moved on, a quarter hour at a time, until the star stands high over it)
      const T = await p.evaluate(async ([BODY, T0]) => {
        const W = await import('/src/flight/world3d.js'), V = W.v3, n = window.__sp.n, B = () => window.__pilot.session.scene.byId[BODY];
        const sunOf = (body) => W.toBody(body, V.norm(V.mul(body.c, -1)));
        let best = T0, top = -2;
        for (let k = 0; k < 480; k++) { const T = T0 + k * 1800; await window.__atMoment(T); const s = V.dot(n, sunOf(B())); if (s > top) { top = s; best = T; } if (s > 0.6) break; } // (its day is ten of ours: up to ten days on)
        await window.__atMoment(best); window.__sp.sun = sunOf(B()); window.__T_SHOT = best;
        return { T: best, sunUp: +top.toFixed(2) };
      }, [w.body, T_SHOT]);
      console.log(w.name, 'moment', JSON.stringify(T));
    }
    console.log(w.name, 'spot', JSON.stringify(spot));
    for (const sc of SCENES) {
      await p.evaluate(() => { window.__still = false; window.__stillAt = null; });
      const atS = spot.at[sc.depth] ?? 0;
      let r = await put(w.body, sc, atS);
      await p.waitForFunction(async ([BODY]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } const b = window.__pilot.session.scene.byId[BODY]; return P.prepState(b).hi; }, [w.body], { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map for', w.body));
      await p.waitForTimeout(sc.alt > 100 ? 4000 : 6000);
      r = await put(w.body, sc, atS); // (again at the moment, after the ground and the sea have settled round the eye)
      await p.evaluate(() => { window.__still = true; window.__stillAt = null; });
      await p.waitForTimeout(2500);
      let tm = null;
      if (TIME) { tm = await timing(16); await p.waitForTimeout(2000); } // (a few frames drawn afresh after the pass was timed over the frame)
      const st = await p.evaluate(() => { const r = window.__pilot.renderer, s = (r && r.stats) || {}; return { under: s.gpuUnder, sea: s.gpuSea && s.gpuSea.ok, rb: s.gpuFrame && s.gpuFrame.readbacks }; });
      const file = path.join(OUT, `${w.name}-${sc.n}-${TAG}.png`);
      const buf = await p.screenshot();
      fs.writeFileSync(file, buf);
      shots[`${w.name}-${sc.n}`] = buf;
      let cmp = '';
      if (AGAINST && sc.above) {
        const other = path.join(OUT, `${w.name}-${sc.n}-${AGAINST}.png`);
        if (fs.existsSync(other)) {
          const a = decodePng(buf), b = decodePng(fs.readFileSync(other));
          let diff = 0; for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) diff++;
          cmp = diff === 0 && a.w === b.w ? `IDENTICAL to ${AGAINST}` : `DIFFERS from ${AGAINST}: ${diff} pixels`;
        } else cmp = `(no ${AGAINST} picture to compare)`;
      }
      console.log(' ', path.relative(TOOLS_ROOT, file), JSON.stringify(r), JSON.stringify(st), tm ? JSON.stringify(tm) : '', cmp);
    }
    await p.evaluate(() => { window.__still = false; });
    // the strip: the underwater scenes a third size, in a row
    const row = STRIP.map((n) => shots[`${w.name}-${n}`]).filter(Boolean).map((b) => decodePng(b));
    if (row.length) {
      const k = 3, cw = (row[0].w / k) | 0, ch = (row[0].h / k) | 0, Wd = cw * row.length + (row.length - 1) * 2, out = new Uint8Array(Wd * ch * 4);
      row.forEach((im, i) => { for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const s = ((y * k) * im.w + x * k) * 4, d = (y * Wd + i * (cw + 2) + x) * 4; out[d] = im.data[s]; out[d + 1] = im.data[s + 1]; out[d + 2] = im.data[s + 2]; out[d + 3] = 255; } });
      const f = path.join(OUT, `${w.name}-strip-${TAG}.png`);
      fs.writeFileSync(f, encodePng({ w: Wd, h: ch, data: out }));
      console.log(' ', path.relative(TOOLS_ROOT, f));
    }
  }
} finally { await browser.close(); srv.close(); }
