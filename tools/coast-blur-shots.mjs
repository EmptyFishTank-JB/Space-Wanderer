// The near-coast sea across a sweep of view angles and heights, in the real game (index.html in headless Chromium on the card: SwiftShader here, the machine's own card with --realgpu), on the
// player's settings (the graphics preset at a render scale: --preset high --scale 1 by default, FXAA, bloom, the light shafts, depth of field, filmic tone), the game's clock held still for each
// picture. For the blur the owner saw: shallow coastal water and the seabed under it a blurry mess at most angles, snapping clear at a few (docs/coast-blur/README.md).
//   node tools/coast-blur-shots.mjs [--realgpu] [--out docs/coast-blur] [--tag after] [--spots bahamas,redsea,northsea,gen1,gen3,gen4] [--alts 0.03,3,40,300] [--sweep pitch|heading|both]
//                                   [--cam chase|free] [--extra "&seabed=0"] [--preset high] [--scale 1] [--steps 9]
//   -> <out>/<spot>-<alt>km-<sweep>-<tag>.png (the sweep's pictures in a row, the 320 x 180 cells, labeled), <out>/metrics-<tag>.json (each picture's sharpness of the water near the coast, and each sweep's
//      spread: the least over the most, and the largest jump between neighboring angles)
// Spots: Earth (real:sol): the Great Bahama Bank's edge, the Red Sea's African coast, the North Sea's Dutch coast (each found from a latitude and longitude: the nearest coast on a line out to sea);
// a generated living world (earth1, mw1:-1.-7.3.2 p4) on terrain version 1, 3 and 4 (gen1, gen3, gen4: the coast finder of near-shelf-shots.mjs).
// The camera: chase (the ship flown level over the water, the chase camera behind it, the depth of field focused on it as the game has it) or free (the free camera, the ship beside it).
// The sweep: pitch (the nose from 2 to 60 degrees down, toward the coast) or heading (round from along the coast to straight at it, at the height's own pitch).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { decodePng, encodePng } from './png.mjs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const TOOLS_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), ROOT = path.resolve(opt('--root', TOOLS_ROOT)); // (--root DIR: serve another checkout, e.g. main's, for the before pictures)
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(TOOLS_ROOT, 'docs', 'coast-blur'))), TAG = opt('--tag', 'after'), EXTRA = opt('--extra', '');
const ALTS = opt('--alts', '0.03,3,40,300').split(',').map(Number), CAM = opt('--cam', 'free'), SWEEP = opt('--sweep', 'both'), STEPS = +opt('--steps', '9');
const SUNWARD = args.includes('--sunward'); // (heading 0 toward the star's bearing instead of the coast: the glint and the light shafts in view)
const FULL = args.includes('--full'), SETTLE = +opt('--settle', '40'); // (each picture at full size too: <out>/<spot>-<alt>km-<sweep>-<i>-<tag>.png)
const PRESET = opt('--preset', 'high').toUpperCase(), SCALE = +opt('--scale', '1');
const { PRESETS } = await import('../src/render/graphics.js');
// --set id=value,...: settings over the preset's (dof=false, aa=off, bloom=0: each suspect alone)
const SET = Object.fromEntries((opt('--set', '') || '').split(',').filter(Boolean).map((kv) => { const [k, v] = kv.split('='); return [k, v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v]; }));
const GFX = JSON.stringify({ ...(PRESETS[PRESET] || {}), renderScale: SCALE, renderer: 'gpu', camLag: 0, grain: 'off', ...SET });
const ALL_SPOTS = {
  // Tamsin (Mavis 1102's settled world, where the owner saw it; terrain version 1, the game's own): shelves a few to 20 m deep near Port Merrow, from a scan of bedDepthM
  tamsin1: { system: 'mw1:-1.0.0.11', body: 'pw', lat: -19, lon: 127 },
  tamsin2: { system: 'mw1:-1.0.0.11', body: 'pw', lat: -24, lon: 112 },
  tamsin3: { system: 'mw1:-1.0.0.11', body: 'pw', lat: -21, lon: 136 },
  bahamas: { system: 'real:sol', body: 'earth', lat: 24.3, lon: -77.9 },
  redsea: { system: 'real:sol', body: 'earth', lat: 19.6, lon: 38.0 },
  northsea: { system: 'real:sol', body: 'earth', lat: 53.2, lon: 4.4 },
  gen1: { system: 'mw1:-1.-7.3.2', body: 'p4', tv: 1, lat: -45, lon: -34.5 }, // (a shelf a few meters deep: found by a scan of the world's bedDepthM)
  gen1s: { system: 'mw1:-1.-7.3.2', body: 'p4', tv: 1, steep: true }, // (the first coast on the sunlit side, a steep one)
  gen3: { system: 'mw1:-1.-7.3.2', body: 'p4', tv: 3, lat: -45, lon: -34.5 }, // (a shelf a few meters deep: found by a scan of the world's bedDepthM)
  gen4: { system: 'mw1:-1.-7.3.2', body: 'p4', tv: 4, lat: -45, lon: -34.5 }, // (a shelf a few meters deep: found by a scan of the world's bedDepthM)
};
const SPOTS = opt('--spots', 'tamsin1,tamsin2,tamsin3,bahamas,redsea,northsea,gen1,gen3,gen4').split(',').map((n) => ({ n, ...ALL_SPOTS[n] }));
/** The pitch a height looks down at when the heading sweeps (degrees): steeper as the eye climbs. */
const HPITCH = opt('--hpitch', ''); // (the heading sweep's pitch, degrees, in place of the height's own)
const pitchOf = (h) => (HPITCH !== '' ? +HPITCH : h > 100 ? 35 : h > 10 ? 22 : h > 1 ? 14 : 6);
const PITCHES = opt('--pitches', '') ? opt('--pitches', '').split(',').map(Number) : null; // (the pitch sweep's own angles, in place of the steps)
const sweepOf = (kind, h) => {
  if (PITCHES && kind === 'pitch') return PITCHES.map((p) => ({ pitch: p, head: 0 }));
  const n = STEPS, lin = (a, b) => Array.from({ length: n }, (_, i) => +(a + ((b - a) * i) / (n - 1)).toFixed(2));
  return kind === 'pitch' ? lin(h < 0.1 ? 1 : 2, h < 0.1 ? 30 : 60).map((p) => ({ pitch: p, head: 0 })) : lin(-90, 90).map((d) => ({ pitch: pitchOf(h), head: d }));
};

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

const HOLD = `
  window.__holdReady = (async () => {
    const A = await import('/src/render/app.js'), P = A.TerrariumRenderer.prototype;
    if (P.__held) return true;
    P.__held = true;
    const f0 = P.frame, pn = performance.now.bind(performance);
    window.__frames = 0;
    P.frame = function (...a) {
      window.__frames++;
      if (!window.__still) return f0.apply(this, a);
      const at = window.__stillAt ?? (window.__stillAt = pn());
      performance.now = () => at;
      this.last = at / 1000;
      try { return f0.apply(this, a); } finally { performance.now = pn; }
    };
    return true;
  })();
`;

/** The coast: a spot on the sea's edge and the direction out to sea from it (body-fixed), from a latitude and longitude (Earth) or found on the sunlit side (a generated world). */
const findCoast = (s) => p.evaluate(async (s) => {
  const W = await import('/src/flight/world3d.js'), G = await import('/src/flight/geo.js'), pl = window.__pilot, body = pl.session.scene.byId[s.body], V = W.v3;
  const km = (d) => d / body.R, mv = (n, t, d) => V.norm(V.add(V.mul(n, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
  const tang = (n, a) => { const e = V.norm(V.cross(body.basis[2], n)), no = V.cross(n, e); return V.norm(V.add(V.mul(e, Math.cos(a)), V.mul(no, Math.sin(a)))); };
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
  const cands = [];
  if (s.lat != null) cands.push(G.dirOf(body, s.lat, s.lon));
  else for (let li = 0; li < 9; li++) for (let k = 0; k < 360; k++) { const n = W.atLatLon(body, [0.35, 0.2, 0.5, 0.05, -0.15, 0.7, -0.35, 0.85, -0.55][li], (k / 360) * 2 * Math.PI); if (Math.abs(V.dot(n, Lb) - 0.6) < 0.06 && !W.wetAt(body, n)) cands.push(n); }
  for (const n0 of cands) {
    // the nearest coast: from the point (land or sea), out along 24 bearings, the first step that changes from land to sea; the shelf wanted: shallow water (bedDepthM < 60 m) 3 km out
    let best = null;
    const wet0 = W.wetAt(body, n0);
    for (let a = 0; a < 24; a++) {
      const t = tang(n0, (a / 24) * 2 * Math.PI);
      for (let d = 0.5; d < (s.lat != null ? 400 : 60); d += 0.5) {
        if (W.wetAt(body, mv(n0, t, d)) === wet0) continue;
        if (!best || d < best.d) best = { d, t };
        break;
      }
    }
    if (!best) continue;
    let lo = best.d - 0.5, hi = best.d;
    for (let q = 0; q < 14; q++) { const m = (lo + hi) / 2; if (W.wetAt(body, mv(n0, best.t, m)) === wet0) lo = m; else hi = m; }
    const c = mv(n0, best.t, (lo + hi) / 2), tc = V.norm(V.sub(best.t, V.mul(c, V.dot(best.t, c))));
    // the seaward direction at the coast: toward the wetter side, the coast's normal from the wet points round it
    let sea = [0, 0, 0];
    for (let a = 0; a < 16; a++) { const t = tang(c, (a / 16) * 2 * Math.PI); if (W.wetAt(body, mv(c, t, 2))) sea = V.add(sea, t); }
    if (V.len(sea) < 1e-6) sea = wet0 ? V.mul(tc, -1) : tc;
    sea = V.norm(V.sub(sea, V.mul(c, V.dot(sea, c))));
    const bed = (d) => { const b = W.bedDepthM ? W.bedDepthM(body, mv(c, sea, d), true) : null; return b == null ? null : +b.toFixed(1); };
    if (s.lat == null && !s.steep && !(bed(3) < 40 && bed(1) < 25)) continue; // (a generated world: a coast with a shallow shelf, the water under 40 m deep 3 km out)
    window.__coast = { c, sea };
    // (the moment: the first, a quarter hour at a time over three days, when the star stands at the coast as it does at mid-morning: its dot with up 0.6)
    const ses = pl.session, sc = ses.scene;
    const T0 = ses.t, sunAt = () => V.dot(c, W.toBody(body, V.norm(V.mul(body.c, -1))));
    let bestT = T0, bestS = -2;
    for (let k = 0; k < 864 && Math.abs(sunAt() - 0.6) > 0.04; k++) { if (sunAt() > bestS) { bestS = sunAt(); bestT = ses.t; } const T = ses.t + 300; ses.t = T; sc.t = T; W.advance(sc, ses.mt0 + T); }
    if (Math.abs(sunAt() - 0.6) > 0.04) { ses.t = bestT; sc.t = bestT; W.advance(sc, ses.mt0 + bestT); } // (a winter's high latitude: the star's highest in the three days)
    window.__T = ses.t;
    const Lb2 = W.toBody(body, V.norm(V.mul(body.c, -1)));
    const ll = G.latLonOfDir(body, c);
    return { lat: +ll.lat.toFixed(3), lon: +ll.lon.toFixed(3), sun: +V.dot(c, Lb2).toFixed(2), T: ses.t, bed: [1, 3, 10, 30].map(bed) };
  }
  return null;
}, s);

/** The view: h km over the sea, the eye a way out from the coast (seaward), looking `pitch` degrees down, heading `head` degrees off straight at the coast. */
const put = (s, h, pitch, head) => p.evaluate(async ([s, h, pitch, head, CAM, SUNWARD, BACK]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, sc = pl.session.scene, body = sc.byId[s.body], sh = pl.session.ship, V = W.v3;
  const km = (d) => d / body.R, mv = (n, t, d) => V.norm(V.add(V.mul(n, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
  const { c, sea } = window.__coast;
  // (the eye over the water where the line of sight at the sweep's middle pitch meets the coast: out by h / tan(pitch) km, at least 0.3 km)
  const back = BACK !== '' ? +BACK : Math.max(0.3, Math.min(400, h / Math.tan(((h > 100 ? 35 : h > 10 ? 22 : h > 1 ? 14 : 6) * Math.PI) / 180) * 0.8)); // (the height's own pitch: the eye stays put through a sweep)
  const n = mv(c, sea, back), toC = V.norm(V.sub(V.mul(sea, -1), V.mul(n, V.dot(V.mul(sea, -1), n))));
  if (SUNWARD) { const Lb = W.toBody(body, V.norm(V.mul(body.c, -1))), t = V.sub(Lb, V.mul(n, V.dot(Lb, n))); if (V.len(t) > 1e-6) toC.splice(0, 3, ...V.norm(t)); }
  const side = V.norm(V.cross(n, toC)), a = (head * Math.PI) / 180, hd = V.norm(V.add(V.mul(toC, Math.cos(a)), V.mul(side, Math.sin(a))));
  const pr = (pitch * Math.PI) / 180, f = V.norm(V.add(V.mul(hd, Math.cos(pr)), V.mul(n, -Math.sin(pr)))), r = V.norm(V.cross(f, n)), u = V.cross(r, f);
  const P = V.mul(n, body.R + Math.max(0, W.relief(body, n)) + h);
  if (window.__T != null) { const ses = pl.session; ses.t = window.__T; sc.t = window.__T; W.advance(sc, ses.mt0 + window.__T); }
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  pl.dev.flying = 'ship';
  if (CAM === 'free') {
    if (!pl.session.fcam) pl.enterFreeCam();
    Object.assign(pl.session.fcam, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, f), r: W.fromBody(body, r), u: W.fromBody(body, u), hud: false, note: null });
    sh.p = V.add(P, V.mul(f, -0.05)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; sh.f = f; sh.r = r; sh.u = u;
  } else {
    if (pl.session.fcam) pl.leaveFreeCam();
    sh.p = P; sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; sh.f = f; sh.r = r; sh.u = u; sh.w = [0, 0, 0];
    pl.session.views.ship = 'chase';
  }
  return { back: +back.toFixed(2), wet: W.wetAt(body, n), bedM: W.bedDepthM(body, n) };
}, [s, h, pitch, head, CAM, SUNWARD, opt('--back', '')]);

/** --time: the frame's milliseconds (median of n frames' spacing, the clock held: the card's work shows in it; SwiftShader's here). */
const TIME = args.includes('--time');
const frameMs = (n) => p.evaluate(async (n) => {
  const pn = window.__realNow || (window.__realNow = performance.now.bind(performance)), T = [];
  const goal = window.__frames + n + 1;
  let last = window.__frames;
  await new Promise((ok) => { const t = () => { if (window.__frames !== last) { last = window.__frames; T.push(pn()); } if (window.__frames >= goal) ok(); else setTimeout(t, 2); }; t(); });
  const d = []; for (let i = 1; i < T.length; i++) d.push(T[i] - T[i - 1]);
  d.sort((a, b) => a - b);
  return +d[d.length >> 1].toFixed(1);
}, n);
const frames = (n) => p.evaluate(async (n) => { const goal = window.__frames + n; await new Promise((ok) => { const t = () => (window.__frames >= goal ? ok() : setTimeout(t, 50)); t(); }); }, n);
const stats = () => p.evaluate(() => { const r = window.__pilot.renderer, s = (r && r.stats) || {}; return { seaMs: s.gpuSea && s.gpuSea.ms, sea: s.gpuSea ? s.gpuSea.ok || s.gpuSea.reason : 'none (the processor\'s frame?)', path: window.__pilot.renderer && window.__pilot.renderer.F ? 'gpu' : 'cpu', rb: s.gpuFrame && s.gpuFrame.readbacks, tail: s.gpuFrame && s.gpuFrame.tail }; });

/** The 320 x 180 cell of a 960 x 540 picture (each cell's middle pixel). */
function cellOf(buf) {
  const im = decodePng(buf), k = im.w / 320, out = new Uint8Array(320 * 180 * 4);
  for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) { const s = ((Math.floor(y * k + k / 2)) * im.w + Math.floor(x * k + k / 2)) * 4, d = (y * 320 + x) * 4; out[d] = im.data[s]; out[d + 1] = im.data[s + 1]; out[d + 2] = im.data[s + 2]; out[d + 3] = 255; }
  return { w: 320, h: 180, data: out };
}
/**
 * The water's sharpness in a cell: the mean absolute difference between neighbors (right and down), over the pixels that read as water (bluer than red, below the horizon's row band)
 * and outside the middle where the chase camera's ship sits; and how many pixels that was.
 */
export function sharpness(im) {
  const { w, h, data } = im, at = (x, y) => (y * w + x) * 4;
  let s = 0, n = 0;
  for (let y = 20; y < h - 12; y++) for (let x = 8; x < w - 8; x++) {
    if (x > w * 0.38 && x < w * 0.62 && y > h * 0.35 && y < h * 0.8) continue;
    const i = at(x, y), r = data[i], g = data[i + 1], b = data[i + 2];
    if (!(b > r + 6 && b + g > 60)) continue;
    const j = at(x + 1, y), k = at(x, y + 1);
    for (let c = 0; c < 3; c++) s += Math.abs(data[i + c] - data[j + c]) + Math.abs(data[i + c] - data[k + c]);
    n++;
  }
  return { sharp: n ? +(s / n / 6).toFixed(3) : 0, px: n };
}
/** A row of cells with labels under each, as one PNG. */
function strip(cells, labels, title) {
  const W = cells.length * 322 - 2, H = 180 + 12, out = new Uint8Array(W * H * 4);
  cells.forEach((im, i) => { for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) { const s = (y * 320 + x) * 4, d = (y * W + i * 322 + x) * 4; out[d] = im.data[s]; out[d + 1] = im.data[s + 1]; out[d + 2] = im.data[s + 2]; out[d + 3] = 255; } });
  for (let i = 0; i < W * H; i++) out[i * 4 + 3] = 255;
  // (labels: a bar under each cell, its length the sharpness against the row's most, yellow)
  const mx = Math.max(...labels.map((l) => l.sharp), 1e-6);
  labels.forEach((l, i) => { const len = Math.round((l.sharp / mx) * 316); for (let y = 182; y < 190; y++) for (let x = 0; x < len; x++) { const d = (y * W + i * 322 + 2 + x) * 4; out[d] = 240; out[d + 1] = 200; out[d + 2] = 60; } });
  return encodePng({ w: W, h: H, data: out });
}

let p;
const metrics = {};
try {
  let lastKey = '';
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  await ctx.addInitScript((GFX) => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmGrain', '0'); localStorage.setItem('space-wanderer.graphics', GFX); } catch { /* fine */ }
    let s = 0x2545f491; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  }, GFX);
  p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' || /shader|compile|failed/i.test(m.text())) console.log('console:', m.text().slice(0, 300)); });
  for (const s of SPOTS) {
    const key = `${s.system}|${s.tv || 1}`;
    if (key !== lastKey) {
      const tq = !s.tv || s.tv === 1 ? '' : `&terrain=unified&terrainv=${s.tv}`;
      await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&renderer=gpu&system=${s.system}&gpureal=1&gpuframe=1&gpuground=1&gpusea=1${tq}${EXTRA}`);
      await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 180000 });
      await p.evaluate(async () => { try { (await import('/src/render/gpu/context.js')).setWarmLimitsForTest(36e5, 9e5, 36e5); } catch { /* fine */ } });
      await p.evaluate(HOLD); await p.evaluate(() => window.__holdReady);
      await p.evaluate(() => { window.__holdAll = true; window.__still = true; }); // (the clock held from here on, as wx-ground-shots.mjs does: a software card's frames past the watchdog's 1.5 s would hand the game to the processor, whose sea is another picture)
      await p.waitForTimeout(2500);
      await p.evaluate(async () => { try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 40; P.PREP.nearK = 1; } catch { /* fine */ } });
      lastKey = key;
    }
    await p.evaluate(() => { window.__still = !!window.__holdAll; window.__stillAt = null; });
    const coast = await findCoast(s);
    console.log(s.n, 'coast', JSON.stringify(coast));
    if (!coast) continue;
    for (const h of ALTS) {
      for (const kind of SWEEP === 'both' ? ['pitch', 'heading'] : [SWEEP]) {
        const sw = sweepOf(kind, h), cells = [], labels = [];
        await put(s, h, sw[0].pitch, sw[0].head);
        await p.evaluate(() => { window.__still = !!window.__holdAll; window.__stillAt = null; });
        await p.waitForFunction(async ([B]) => { let P; try { P = await import('/src/flight/world-prep.js'); } catch { return true; } return P.prepState(window.__pilot.session.scene.byId[B]).hi; }, [s.body], { timeout: 120000, polling: 500 }).catch(() => {});
        await frames(SETTLE); // (the shore's square round the eye is made a slice a frame, the plants come in: the first pictures waited for)
        for (const v of sw) {
          await put(s, h, v.pitch, v.head);
          await p.evaluate(() => { window.__still = true; window.__stillAt = null; });
          await frames(3);
          if (TIME && cells.length === Math.floor(sw.length / 2)) console.log(`  frame ms (median of 8, held): ${await frameMs(8)}`);
          const buf = await p.screenshot(), im = cellOf(buf), m = sharpness(im);
          cells.push(im); labels.push(m);
          if (FULL) fs.writeFileSync(path.join(OUT, `${s.n}-${h}km-${kind}-${cells.length - 1}-${TAG}.png`), buf);
          const st = { ...(await stats()), ...(cells.length === 1 ? await put(s, h, v.pitch, v.head) : {}) };
          console.log(`  ${s.n} ${h}km ${kind} pitch ${v.pitch} head ${v.head}: sharp ${m.sharp} (${m.px} px) ${JSON.stringify(st)}`);
          await p.evaluate(() => { window.__still = !!window.__holdAll; window.__stillAt = null; });
        }
        const name = `${s.n}-${h}km-${kind}-${TAG}.png`;
        fs.writeFileSync(path.join(OUT, name), strip(cells, labels));
        const sh = labels.map((l) => l.sharp), mx = Math.max(...sh), mn = Math.min(...sh);
        let jump = 0; for (let i = 1; i < sh.length; i++) jump = Math.max(jump, Math.abs(sh[i] - sh[i - 1]) / Math.max(mx, 1e-6));
        metrics[`${s.n}-${h}km-${kind}`] = { coast, sweep: sw, sharp: sh, px: labels.map((l) => l.px), mean: +(sh.reduce((a, b) => a + b, 0) / sh.length).toFixed(3), spread: +(mx > 0 ? mn / mx : 0).toFixed(3), jump: +jump.toFixed(3) };
        console.log(' ', name, JSON.stringify({ mean: metrics[`${s.n}-${h}km-${kind}`].mean, spread: metrics[`${s.n}-${h}km-${kind}`].spread, jump: metrics[`${s.n}-${h}km-${kind}`].jump }));
      }
    }
  }
} finally {
  const mf = path.join(OUT, `metrics-${TAG}.json`); let had = {}; try { had = JSON.parse(fs.readFileSync(mf, 'utf8')); } catch { /* none yet */ }
  fs.writeFileSync(mf, JSON.stringify({ ...had, ...metrics }, null, 1)); // (merged with a run's before: one spot a run)
  await browser.close(); srv.close();
}
