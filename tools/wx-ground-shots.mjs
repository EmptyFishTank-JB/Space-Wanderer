// The weather on the ground in the real game (unified terrain stage 4: rain and snow round the eye, the wet ground and its puddles, fresh snow, drops on the Beetle's windshield and a cockpit's glass),
// photographed: index.html in headless Chromium on the card (SwiftShader here, the machine's own card with --realgpu), the game HELD STILL for each picture (the clock frozen inside each frame, the
// mission's time put at one moment), so the same tree draws the same bytes and two trees can be compared.
//   node tools/wx-ground-shots.mjs [--realgpu] [--out docs/terrain/weather] [--tag after] [--root DIR] [--only a,b] [--terrain 1|3] [--against TAG] [--time] [--check] [--real] [--preset high [--scale 1]]
//   -> <out>/<scene>-<tag>.png (and <out>/strip-<tag>.png: the weather scenes in a row)
// The weather is forced for each scene (window.__wx, render-post.js wxFrame: the state the field would give: rain, a storm, snow lying, the ground wet after rain), so the pictures show each look at
// one moment; --real instead finds, on the world's own field (wx-here.js, the clouds' own), a moment and a place where it rains and one where it snows, and takes them as the game has them.
// --exact (and --against): the eye's adaptation and the glare off (?hdrlook=1: the eye's exposure follows the page's real clock before a picture is held, so two runs differ by a level here and
// there). --against TAG: the clear scenes (clear-*) compared byte for byte with <out>/<scene>-TAG.png (take TAG with --root a checkout of main: the clear pictures must not change). --time: the frame's
// milliseconds over frozen frames with the weather and with it off (?wxground=0 is the page's switch; here window.__wx = clear), and the rain pass's own stats. --check: the column at the eye from
// wx-here.js against the card's own (gpu-sea-draw.js debugWeather), at the scene's place and moment and on a grid round it.
// World: real:sol's Earth (--system, --body for another), the rover set down on dry, gently sloping land 20 or so degrees from the equator where the star is 30 degrees up. Scenes: the free camera 1.7 m over the ground beside the parked Beetle (clear-ground, rain, storm, snow, wet: after the rain, the sun out,
// looking toward it over the puddles), the Beetle's driver's seat (clear-cab, rain-cab), a Kestrel's cockpit on the ground (clear-cockpit, rain-cockpit).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { decodePng, encodePng } from './png.mjs';

const TOOLS_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', TOOLS_ROOT)), REAL = realGpu(args), TV = opt('--terrain', '1');
const OUT = path.resolve(opt('--out', path.join(TOOLS_ROOT, 'docs', 'terrain', 'weather'))), TAG = opt('--tag', 'after'), TIME = args.includes('--time'), AGAINST = opt('--against', ''), CHECK = args.includes('--check'), FIND = args.includes('--real');
const SYSTEM = opt('--system', 'real:sol'), BODY = opt('--body', 'earth'), EXACT = args.includes('--exact') || !!AGAINST;
const ONLY = opt('--only', '') ? opt('--only', '').split(',') : null;
// --preset NAME: the graphics preset's costly settings (LOW, MEDIUM, HIGH, ULTRA: src/render/graphics.js PRESETS) at the render scale --scale (1: the 320 x 180 picture), as a player has them (FXAA, bloom,
// the light shafts, depth of field on HIGH); without it the game's defaults (none of those). The film's color fringes stay at their default (subtle), the grain off.
const PRESET = opt('--preset', '') ? opt('--preset', '').toUpperCase() : '', SCALE = +opt('--scale', '1');
const { PRESETS } = PRESET ? await import('../src/render/graphics.js') : { PRESETS: {} };
if (PRESET && !PRESETS[PRESET]) { console.log(`no preset ${PRESET}: ${Object.keys(PRESETS).join(', ')}`); process.exit(1); }
const GFX = JSON.stringify({ ...(PRESET ? PRESETS[PRESET] : {}), ...(PRESET ? { renderScale: SCALE } : {}), renderer: 'gpu' });
const F = {
  clear: { rain: 0, snow: 0, fall: 0, wet: 0, puddle: 0, snowCover: 0, snowCm: 0, overcast: 0 },
  rain: { rain: 0.65, snow: 0, fall: 0.65, wet: 0.85, puddle: 0.45, snowCover: 0, snowCm: 0, overcast: 0.9 },
  storm: { rain: 1, snow: 0, fall: 1, wet: 1, puddle: 0.85, snowCover: 0, snowCm: 0, overcast: 1 },
  snow: { rain: 0, snow: 0.85, fall: 0.85, wet: 0, puddle: 0, snowCover: 0.75, snowCm: 1.9, overcast: 0.9 },
  wet: { rain: 0, snow: 0, fall: 0, wet: 0.8, puddle: 0.7, snowCover: 0, snowCm: 0, overcast: 0.1 },
};
// cam: [ahead, starboard, up] m from the ground under the rover, look: the same; seat: the rover's view; ship: a Kestrel's cockpit; wx: the state forced (null: the world's own)
const SCENES = [
  { n: 'clear-ground', wx: F.clear, cam: [-9, 3.5, 1.7], look: [14, 1, 0.9], clear: true },
  { n: 'rain', wx: F.rain, cam: [-9, 3.5, 1.7], look: [14, 1, 0.9] },
  { n: 'storm', wx: F.storm, cam: [-9, 3.5, 1.7], look: [14, 1, 0.9] },
  { n: 'snow', wx: F.snow, cam: [-9, 3.5, 1.7], look: [14, 1, 0.9] },
  { n: 'wet', wx: F.wet, cam: [-9, 3.5, 1.3], look: [14, 1, 0.4], sunward: true },
  { n: 'clear-cab', wx: F.clear, seat: 'cockpit', clear: true },
  { n: 'rain-cab', wx: F.rain, seat: 'cockpit' },
  { n: 'storm-cab', wx: F.storm, seat: 'cockpit' },
  { n: 'clear-cockpit', wx: F.clear, ship: 'kestrel', clear: true },
  { n: 'rain-cockpit', wx: F.rain, ship: 'kestrel' },
].filter((s) => !ONLY || ONLY.includes(s.n));
const STRIP = ['rain', 'storm', 'snow', 'wet', 'rain-cab', 'rain-cockpit'];
const T_SHOT = 7200.25;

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
await ctx.addInitScript((GFX) => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmGrain', '0'); localStorage.setItem('space-wanderer.graphics', GFX); } catch { /* fine */ }
  let s = 0x2545f491; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}, GFX);
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /rain shader|weather|warm|processor|watchdog|failed/i.test(m.text())) console.log('console:', m.text().slice(0, 300)); });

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

/** The rover put down at latitude 0.2 where the star stands sunUp high (once: q.fresh), then the view: the free camera, the rover's seat or a Kestrel's cockpit beside it. */
const scene = (q) => p.evaluate(async ([q, BODY]) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), T = await import('/src/vehicles/trailglass.js');
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], sh = pl.session.ship, V = W.v3;
  await T.loadBeetle();
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
  if (!pl.session.rover || q.fresh) {
    // (dry, gently sloping land where the star stands sunUp high: latitudes from 0.2 rad out, the first that has it)
    let start = q.at || null;
    for (let li = 0; li < 40 && !start; li++) {
      const lat = (q.lat ?? 0.2) + (li >> 1) * 0.02 * (li & 1 ? -1 : 1);
      for (let k = 0; k < 1440 && !start; k++) {
        const n = W.atLatLon(body, lat, (k / 1440) * 2 * Math.PI);
        if (Math.abs(V.dot(n, Lb) - (q.sun ?? 0.5)) > 0.03 || W.wetAt(body, n)) continue;
        let dry = true; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const m = W.atLatLon(body, lat + a * 0.002, (k / 1440) * 2 * Math.PI + b * 0.002); if (W.wetAt(body, m)) dry = false; }
        const h0 = W.relief(body, n), h1 = W.relief(body, W.atLatLon(body, lat + 0.00002, (k / 1440) * 2 * Math.PI));
        if (dry && Math.abs(h1 - h0) * 1000 < 1.2 && h0 > 0.02) start = n;
      }
    }
    const r = C.makeCraft('rover', [0, 0, 0]);
    // (the rover faces east, or toward the star's side on the ground for the picture that looks into the light)
    let head = V.norm(V.cross(start, [0, 0, 1]));
    if (q.sunward) { const L = V.sub(Lb, V.mul(start, V.dot(Lb, start))); if (V.len(L) > 1e-6) head = V.norm(L); }
    C.placeOnGround(sc, r, body.id, start, head);
    r.roverKit = 'empty'; r.roverUtility = 'survey'; r.lights = false;
    pl.session.rover = r;
    const far = V.norm(V.add(start, V.mul(r.r, -0.25 / body.R)));
    sh.gear = true; C.placeOnGround(sc, sh, body.id, far, r.f); sh.v = [0, 0, 0];
  }
  const r = pl.session.rover;
  pl.session.suit = null;
  if (q.seat) { if (pl.session.fcam) pl.leaveFreeCam(); pl.dev.flying = 'rover'; pl.session.views.rover = q.seat; return { seat: q.seat, frameOn: pl.dev.frameOn(), on: pl.dev.beetleOn() }; }
  if (q.ship) {
    if (pl.session.fcam) pl.leaveFreeCam();
    sh.type = q.ship; if (pl.dev && pl.dev.applyShip) pl.dev.applyShip(sh);
    const n = V.norm(r.p), P = V.norm(V.add(r.p, V.mul(r.r, 0.03 / body.R)));
    sh.gear = true; C.placeOnGround(sc, sh, body.id, P, r.f); sh.v = [0, 0, 0];
    pl.dev.flying = 'ship'; pl.session.views.ship = 'bridge';
    return { ship: sh.type };
  }
  if (!pl.session.fcam) pl.enterFreeCam();
  const n = V.norm(r.p), m = (a) => V.add(r.p, V.mul(V.add(V.add(V.mul(r.f, a[0]), V.mul(r.r, a[1])), V.mul(n, a[2])), 0.001));
  const P = m(q.cam), at = m(q.look);
  const look = V.norm(V.sub(at, P)), rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
  return { cam: q.cam };
}, [q, BODY]);
const wx = (state) => p.evaluate((s) => { window.__wx = s; }, state);
const stats = () => p.evaluate(() => { const r = window.__pilot.renderer, s = (r && r.stats) || {}; return { wx: s.wx, ground: s.gpuGround && s.gpuGround.ok, terrain: s.terrain && s.terrain.ok, rb: s.gpuFrame && s.gpuFrame.readbacks, tail: s.gpuFrame && s.gpuFrame.tail }; });

/** The frame's milliseconds over n frozen frames (the time between the game's frames: the card's work shows in it). */
const frameMs = (n) => p.evaluate(async (n) => {
  const A = await import('/src/render/app.js'), P = A.TerrariumRenderer.prototype, pn = window.__realNow || (window.__realNow = performance.now.bind(performance));
  if (!P.__timed) { P.__timed = true; const f0 = P.frame; P.frame = function (...a) { if (window.__T) window.__T.push(pn()); return f0.apply(this, a); }; }
  window.__T = [];
  while (window.__T.length < n + 2) await new Promise((ok) => setTimeout(ok, 30));
  const T = window.__T; window.__T = null;
  const d = []; for (let i = 2; i < T.length; i++) d.push(T[i] - T[i - 1]);
  d.sort((x, y) => x - y);
  return +d[d.length >> 1].toFixed(1);
}, n);

/** --real: a moment and a place on the world's own field where it rains (and one where it snows): the rover's latitude band searched over a day, a quarter hour at a time. */
const findReal = (want) => p.evaluate(async ([BODY, want, T0]) => {
  const W = await import('/src/flight/world3d.js'), X = await import('/src/flight/wx-here.js'), Ce = await import('/src/render/celestial.js'), V = W.v3;
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], tex = Ce.bodyTexture(body.b, sc.texSeed);
  for (let k = 0; k < 400; k++) {
    const T = T0 + k * 900, mt = await window.__atMoment(T), Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
    for (let li = 0; li < 36; li++) for (let j = 0; j < 72; j++) {
      const lat = (want === 'snow' ? 0.75 : 0.1) + li * 0.012 * (want === 'snow' ? 1 : 1), n = W.atLatLon(body, want === 'snow' ? lat : (li % 2 ? lat : -lat), (j / 72) * 2 * Math.PI);
      if (W.wetAt(body, n) || V.dot(n, Lb) < 0.15) continue;
      const c = X.wxColumn(body, tex, n, mt, V.dot(n, Lb), 0);
      if (c.rain < 0.45) continue;
      const h = Math.max(0, W.relief(body, n)), t = X.tempHere(body, n, h, V.dot(n, Lb));
      if ((want === 'snow') !== (X.snowShare(t, X.weatherKindOf(body)) > 0.6)) continue;
      return { T, at: n, rain: +c.rain.toFixed(2), temp: +t.toFixed(1), sun: +V.dot(n, Lb).toFixed(2) };
    }
  }
  return null;
}, [BODY, want, T_SHOT]);

/** --check: the column at the eye from wx-here.js against the card's own (gpu-sea-draw.js debugWeather: one draw, read back for the check only), on a grid of 9 x 5 round the scene's place. */
const checkColumn = () => p.evaluate(async ([BODY]) => {
  const W = await import('/src/flight/world3d.js'), X = await import('/src/flight/wx-here.js'), Ce = await import('/src/render/celestial.js'), S = await import('/src/flight/gpu-sea-draw.js'), V = W.v3;
  const pl = window.__pilot, sc = pl.session.scene, body = sc.byId[BODY], tex = Ce.bodyTexture(body.b, sc.texSeed), G = S.gpuSea();
  if (!G || !G.debugWeather) return { skipped: 'no card weather' };
  const r = pl.session.rover, n = V.norm(r.p), [e1, e2, ax] = body.basis;
  const lat = Math.asin(V.dot(n, ax)) * 180 / Math.PI, lon = Math.atan2(V.dot(n, e2), V.dot(n, e1)) * 180 / Math.PI, Lb = W.toBody(body, V.norm(V.mul(body.c, -1))), sun = V.dot(n, Lb);
  window.__wxCheckAll = [];
  { const Od = await import('/src/flight/gpu-ocean-draw.js'), O = Od.gpuOcean && Od.gpuOcean(); if (O && O.slot) O.slot({ tex, b: body }, O.stamp || 0); } // (the world's tables back on their units: the passes after the sea's bound others there)
  const nx = 9, ny = 5, d = 1.5, out = G.debugWeather(lat - d, lat + d, lon - d, lon + d, nx, ny, sun);
  let worst = { sys: 0, hum: 0, cNs: 0, cCb: 0 }, sum = { sys: 0, hum: 0, cNs: 0, cCb: 0 }, k = 0, rows = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const la = (lat - d + (2 * d * (j + 0.5)) / ny) * Math.PI / 180, lo = (lon - d + (2 * d * (i + 0.5)) / nx) * Math.PI / 180;
    const q = W.atLatLon(body, la, lo), c = X.wxColumn(body, tex, q, sc.mt, sun, 0), o = (j * nx + i) * 16;
    const card = { cNs: out[o + 3], cCb: out[o + 6], sys: out[o + 8], hum: out[o + 9], ins: out[o + 10], zt: out[o + 11], mp: out[o + 12], lift: out[o + 14] };
    for (const key of Object.keys(sum)) { const e = Math.abs(card[key] - c[key]); sum[key] += e; worst[key] = Math.max(worst[key], e); }
    if (window.__wxCheckAll && j === 2 && i === 4) window.__wxCheckAll.push({ card, js: { ins: c.ins, zt: c.zt, mp: c.mp, lift: c.lift, sys: c.sys, hum: c.hum, parts: c.parts, lee: c.parts.lee }, cardLee: out[o + 15], cardShSt: out[o + 13], card0: Array.from(out.slice(o, o + 8)) });
    k++;
    if (j === 2 && i % 2 === 0) rows.push({ card: Object.fromEntries(Object.entries(card).map(([a, b]) => [a, +b.toFixed(3)])), js: { cNs: +c.cNs.toFixed(3), cCb: +c.cCb.toFixed(3), sys: +c.sys.toFixed(3), hum: +c.hum.toFixed(3) } });
  }
  const Sm = await import('/src/flight/gpu-sea.js'), Wm = await import('/src/flight/weather.js'), B = G.seaBlock, T = Wm.cloudTurns(body, sc.mt);
  const slots = B ? { clv4: Array.from(B.slice(Sm.SH.CLV4 * 4, Sm.SH.CLV4 * 4 + 4)), clv7w: B[Sm.SH.CLV7 * 4 + 3], clw2: Array.from(B.slice(Sm.SH.CLW2 * 4, Sm.SH.CLW2 * 4 + 4)), clw3: Array.from(B.slice(Sm.SH.CLW3 * 4, Sm.SH.CLW3 * 4 + 4)), clw0: Array.from(B.slice(Sm.SH.CLW0 * 4, Sm.SH.CLW0 * 4 + 8)), clv3: Array.from(B.slice(Sm.SH.CLV3 * 4, Sm.SH.CLV3 * 4 + 4)), eye: Array.from(B.slice(Sm.SH.EYE * 4, Sm.SH.EYE * 4 + 4)) } : null;
  const js = { clv4: [1, 1.25, 1.5, 2].map((k) => T * k - Math.floor(T * k)), clv7w: Wm.weatherClock(body, sc.mt), mt: sc.mt, T };
  return { slots, js, all: window.__wxCheckAll, mean: Object.fromEntries(Object.entries(sum).map(([a, b]) => [a, +(b / k).toFixed(4)])), worst: Object.fromEntries(Object.entries(worst).map(([a, b]) => [a, +b.toFixed(4)])), rows };
}, [BODY]);

const shots = {};
try {
  const tq = TV === '1' ? '' : `&terrain=unified&terrainv=${TV}`;
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&renderer=gpu&system=${SYSTEM}&gpureal=1&gpuframe=1&gpuground=1&gpusea=1${tq}${EXACT ? '&hdrlook=1' : ''}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 180000 });
  await p.evaluate(async () => { try { (await import('/src/render/gpu/context.js')).setWarmLimitsForTest(36e5, 9e5, 36e5); } catch { /* fine */ } });
  await p.evaluate(HOLD);
  await p.evaluate(() => window.__holdReady);
  if (TV !== '1') await p.evaluate(() => { window.__holdAll = true; window.__still = true; }); // (version 3's ground and the clouds take this software card past the frame watchdog's 1.5 s: the clock held from here on, so the frames' own time reads none)
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__pilot.devOcean && window.__pilot.devOcean({ mode: 'ground' })).catch(() => null);
  await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* fine */ } });
  let list = SCENES;
  if (FIND) {
    list = [];
    for (const want of ['rain', 'snow']) {
      const f = await findReal(want);
      console.log('real', want, JSON.stringify(f && { ...f, at: undefined }));
      if (f) { list.push({ n: `real-${want}`, wx: null, cam: [-9, 3.5, 1.7], look: [14, 1, 0.9], T: f.T, at: f.at }); list.push({ n: `real-${want}-cab`, wx: null, seat: 'cockpit', T: f.T, at: f.at }); }
    }
  }
  let first = true;
  for (const sc of list) {
    await p.evaluate(() => { window.__still = !!window.__holdAll; window.__stillAt = null; });
    await p.evaluate((T) => window.__atMoment(T), sc.T ?? T_SHOT);
    await wx(sc.wx);
    let r = await scene({ ...sc, fresh: first || !!sc.at || !!sc.sunward || sc.sunward !== list[list.indexOf(sc) - 1]?.sunward });
    first = false;
    await p.waitForFunction(async ([BODY]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } const b = window.__pilot.session.scene.byId[BODY]; return P.prepState(b).hi; }, [BODY], { timeout: 120000, polling: 500 }).catch(() => console.log('no fine map for', BODY));
    await p.waitForTimeout(6000);
    await p.evaluate((T) => window.__atMoment(T), sc.T ?? T_SHOT);
    r = await scene({ ...sc, fresh: true }); // (put down afresh at the moment: the rover settled on its springs while the ground came in)
    await p.evaluate(() => { window.__still = true; window.__stillAt = null; });
    await p.waitForTimeout(3000);
    let tm = '';
    if (TIME) {
      const on = await frameMs(12);
      await wx(F.clear); await p.waitForTimeout(800);
      const off = await frameMs(12);
      await wx(sc.wx); await p.waitForTimeout(1500);
      // the passes alone, drawn again over the held frame eight times a batch and the card waited for by a pixel read (a measurement's sync, never the game's): the median of five batches
      const pass = await p.evaluate(async () => {
        const r = window.__pilot.renderer, D = (await import('/src/flight/gpu-precip.js')).gpuPrecip(), W = r && r.wxP;
        if (!D) return null;
        const gl = D.gl, px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px), R = r.R, view = { W: R.w, H: R.h, FOCAL: R.focal, scale: R.w / 320 };
        const time = (fn) => { fn(); wait(); const ms = []; for (let b = 0; b < 5; b++) { const t = performance.now(); for (let i = 0; i < 8; i++) fn(); wait(); ms.push((performance.now() - t) / 8); } ms.sort((a, c) => a - c); return +ms[2].toFixed(2); };
        const out = {};
        if (W) out.rainMs = time(() => D.draw(W.P, { ...view, f: W.f, r: W.r, u: W.u }, W.camV));
        const g = r.wxGlass && r.wxGlass.g;
        if (g && g[0] + g[1] > 0) out.screenGlassMs = time(() => D.glass(g, view, [0, 1]));
        return out;
      });
      tm = JSON.stringify({ frameMs: on, clearMs: off, ...(pass || {}) });
    }
    const st = await stats();
    const file = path.join(OUT, `${sc.n}-${TAG}.png`), buf = await p.screenshot();
    fs.writeFileSync(file, buf); shots[sc.n] = buf;
    let cmp = '';
    if (AGAINST && sc.clear) {
      const other = path.join(OUT, `${sc.n}-${AGAINST}.png`);
      if (fs.existsSync(other)) {
        const a = decodePng(buf), b = decodePng(fs.readFileSync(other));
        let diff = 0; for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) diff++;
        cmp = diff === 0 && a.w === b.w ? `IDENTICAL to ${AGAINST}` : `DIFFERS from ${AGAINST}: ${diff} pixels`;
      } else cmp = `(no ${AGAINST} picture to compare)`;
    }
    console.log(' ', path.relative(TOOLS_ROOT, file), JSON.stringify(r), JSON.stringify(st), tm, cmp);
    if (CHECK && sc.n === list[0].n) {
      // (the card's debug read takes the sea pass's tables as the last pass bound them: from 25 km up, over the spot, only the ball, the sea and the clouds are drawn)
      await p.evaluate(async ([BODY]) => {
        const W = await import('/src/flight/world3d.js'), pl = window.__pilot, body = pl.session.scene.byId[BODY], V = W.v3, n = V.norm(pl.session.rover.p);
        if (!pl.session.fcam) pl.enterFreeCam();
        const e = V.norm(V.cross([0, 0, 1], n)), P = V.mul(n, body.R + 25), look = V.norm(V.add(V.mul(n, -0.6), V.mul(e, 0.8))), rr = V.norm(V.cross(look, n)), uu = V.cross(rr, look);
        Object.assign(pl.session.fcam, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, uu)), u: W.fromBody(body, uu), hud: false, note: null });
      }, [BODY]);
      await p.waitForTimeout(4000);
      console.log('  column, wx-here.js against the card:', JSON.stringify(await checkColumn()));
    }
  }
  await p.evaluate(() => { window.__still = false; });
  const row = STRIP.map((n) => shots[n]).filter(Boolean).map((b) => decodePng(b));
  if (row.length > 1) {
    const k = 3, cw = (row[0].w / k) | 0, ch = (row[0].h / k) | 0, Wd = cw * row.length + (row.length - 1) * 2, out = new Uint8Array(Wd * ch * 4);
    row.forEach((im, i) => { for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const s = ((y * k) * im.w + x * k) * 4, d = (y * Wd + i * (cw + 2) + x) * 4; out[d] = im.data[s]; out[d + 1] = im.data[s + 1]; out[d + 2] = im.data[s + 2]; out[d + 3] = 255; } });
    const f = path.join(OUT, `strip-${TAG}.png`);
    fs.writeFileSync(f, encodePng({ w: Wd, h: ch, data: out }));
    console.log(' ', path.relative(TOOLS_ROOT, f));
  }
} finally { await browser.close(); srv.close(); }
