// The card frame's audit (docs/engine/gpu-frame-map.md): the real game (index.html) at 1X on the HIGH preset, the card's one frame, in six scenes, and in each, every WebGL call of a frame counted
// per pass (tools/gpu-frame-audit-lib.mjs frameProbe: draws, program switches, texture and framebuffer binds, the redundant ones among them, state calls, uniform and buffer uploads, full-screen
// passes and their sizes, blits, queries), the render targets drawn into and the card's texture memory, then the frame's pacing over a few seconds, and on a real card each pass's own GPU time.
//
//   node tools/gpu-frame-audit.mjs [--realgpu] [--only deep,station,rocky,coast,mavis,galaxy] [--frames 6] [--seconds 4] [--settle 6000] [--gputime] [--ab] [--json out.json] [--md out.md] [--shots DIR]
//     --frames   frames counted per scene (the clock held: the same frame each time, so the counts are exact)
//     --seconds  the pacing window per scene (the clock running): median, p90, p99, worst callback ms and the count over 16.7 ms, and the same of the frame-to-frame interval
//     --gputime  each pass's GPU ms (EXT_disjoint_timer_query_webgl2: a real card; on by default with --realgpu)
//     --ab       the engine's frame-architecture switches (src/render/gpu/state-cache.js ENGINE) off, then on, from the very same held frame: the pictures compared byte for byte (off, on, off, on: the
//                noise floor beside), counted both ways, and the pacing window run both ways
//     --engine   on|off: the switches for the pacing and GPU-time windows (without --ab)
//     --set      settings over the HIGH preset (id=value, comma apart)
//     --q        more of the page's query string ("&outpack=0": the Direct3D packing off, docs/engine/d3d-outputs.md)
//   -> a table per scene and a line per scene: GPU FRAME AUDIT <scene>: calls N (redundant M), draws, fs passes ...
// SwiftShader by default (?gpureal=1: every card pass as on a real card; its times are SwiftShader's, for shape only); --realgpu: the machine's Chrome on its card (tools/browser-launch.mjs).
// Each scene takes about a minute on a real card (two page loads in all): the whole run stays under 8 minutes there; split with --only if needed.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { frameProbe, summarize, pacing, sceneTable } from './gpu-frame-audit-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), ONLY = opt('--only', '').split(',').filter(Boolean), FRAMES = Number(opt('--frames', 6)), SECONDS = Number(opt('--seconds', 4)), SETTLE = Number(opt('--settle', REAL ? 6000 : 15000));
const GPUTIME = args.includes('--gputime') || (REAL && !args.includes('--no-gputime')), AB = args.includes('--ab'), JSON_OUT = opt('--json', null), MD_OUT = opt('--md', null), SHOTS = opt('--shots', null);
const SET = opt('--set', '').split(',').filter(Boolean).map((kv) => kv.split('='));
const ENGINE_ARG = opt('--engine', null); // (on|off: the engine's switches for the whole run's pacing and GPU times, src/render/gpu/state-cache.js ENGINE)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const base = `http://127.0.0.1:${srv.address().port}`;
const Q = `skipmenu=1&renderer=gpu${REAL ? '' : '&gpuframe=1&gpuground=1&gpusea=1&gpufx=1&gputrack=1&gpureal=1&mapgpu=1'}${opt('--q', '')}`; // (--q "&outpack=0": more of the page's switches, docs/engine/d3d-outputs.md)
const HOME = 'mw1:0.-1.-1.4', GIANT = 'mw1:-1.0.0.11'; // (a station and the rocky p4; Mavis 1102 and Tamsin's coast)

async function open(system) {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 } });
  await ctx.addInitScript(frameProbe); // (first: it sees the real ticks, under the held clock)
  await ctx.addInitScript(() => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ }
    // (the clock that can be held: window.__still(true); frames go on being drawn, nothing moves)
    let at = null;
    const now = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    performance.now = () => (at ?? now());
    window.requestAnimationFrame = (cb) => raf((ts) => cb(at ?? ts));
    window.__still = (on) => { at = on ? now() : null; };
    window.__realNow = now;
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 300)); });
  await p.goto(`${base}/?${Q}&system=${system}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.evaluate(async ([SET]) => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu');
    for (const id of ['grain', 'fringes', 'corners']) G.setGfx(id, 0); // (the grain is random every frame: two pictures of one held frame would differ by it)
    try { const P = await import('/src/flight/world-prep.js'); P.PREP.budgetMs = 60; P.PREP.nearK = 1; } catch { /* fine */ }
    window.__pilot.devOcean?.({ mode: 'ground' });
    for (const [id, v] of SET) G.setGfx(id, Number.isNaN(Number(v)) ? v : Number(v));
    // (a pass: a GpuFrame begin to its commit, named after begin's caller)
    const M = await import('/src/render/gpu/frame.js'), FP = M.GpuFrame.prototype;
    if (!FP.__fa) {
      FP.__fa = true;
      const b = FP.begin, c = FP.commit;
      FP.begin = function (...a) { window.__fa.passBegin(this.gl); return b.apply(this, a); };
      FP.commit = function (...a) { const r = c.apply(this, a); window.__fa.passEnd(this.gl); return r; };
    }
  }, [SET]);
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 480000 }).catch(() => console.log('the card frame did not come on'));
  return p;
}

const common = `
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, sh = s.ship, V = W.v3;
  if (pl.panel) pl.press('Escape');
  if (pl.flying !== 'ship') pl.takeHelm();
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null; s.rover = null;
`;
/** A free camera at q's place about a body: { body, lat, sun, altM, heading, pitch, wet } (tools/gpu-audit.mjs placeAt's). */
const placeAt = (p, q) => p.evaluate(async (q) => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, sc = pl.session.scene, body = typeof q.body === 'string' ? sc.byId[q.body] : sc.bodies.find((b) => b.b && b.b.authored === q.body.authored), sh = pl.session.ship, V = W.v3;
  if (pl.flying !== 'ship') pl.takeHelm();
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false; pl.session.look = null; sh.fr = { kind: 'spin', id: body.id };
  if (!pl.session.fcam) pl.enterFreeCam();
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1))), lat = q.lat ?? 0.2;
  let lon = 0, best = 9;
  for (let k = 0; k < 1440; k++) {
    const n = W.atLatLon(body, lat, (k / 1440) * 2 * Math.PI), d = Math.abs(V.dot(n, Lb) - (q.sun ?? 0.6));
    if (d < best && (q.wet == null || !!W.wetAt(body, n) === q.wet)) { best = d; lon = (k / 1440) * 2 * Math.PI; }
  }
  const n = W.atLatLon(body, lat, lon), side = V.norm(V.cross(n, Lb)), fore = V.cross(side, n), h = q.heading ?? 0.5, head = V.add(V.mul(fore, Math.cos(h)), V.mul(side, Math.sin(h)));
  sh.gear = true; C.placeOnGround(sc, sh, body.id, V.norm(V.add(n, V.mul(head, -0.4 / body.R))), head); sh.v = [0, 0, 0];
  const g = V.mul(n, body.R + Math.max(0, W.relief(body, n))), P = V.add(g, V.mul(n, (q.altM ?? 14) / 1000)), pitch = q.pitch ?? -0.16;
  const look = V.norm(V.add(V.mul(head, Math.cos(pitch)), V.mul(n, Math.sin(pitch)))), up0 = Math.abs(V.dot(look, n)) > 0.95 ? side : n, r = V.norm(V.cross(look, up0)), u = V.cross(r, look), fc = pl.session.fcam;
  Object.assign(fc, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, V.cross(look, u)), u: W.fromBody(body, u), hud: false, note: null });
  return { body: body.name || body.id };
}, q);

const SCENES = {
  deep: {
    system: HOME, what: 'deep space: the ship in open flight 60 radii out from p4, looking away from the star system\'s worlds (stars, the galaxy\'s band, the HUD)',
    setup: (p) => p.evaluate(new Function(`return (async () => {${common}
      if (s.fcam) pl.leaveFreeCam();
      const body = sc.byId.p4, sun = V.norm(V.mul(body.c, -1)), side = V.norm(V.cross(sun, [0, 0, 1])), out = V.norm(V.add(V.mul(sun, -0.3), side));
      sh.fr = { kind: 'spin', id: body.id }; sh.mode = 'normal'; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0;
      const P = V.mul(W.toBody(body, out), body.R * 60), f = V.norm(P), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f);
      sh.p = P; Object.assign(sh, { f, r, u }); pl.dev.setView('ship', 'chase');
    })()`)),
  },
  station: {
    system: HOME, what: 'station approach: a free camera 2.5 km off the station, its traffic coming and going, the world behind it',
    setup: (p) => p.evaluate(new Function(`return (async () => {${common}
      const st = sc.station; if (!st) throw new Error('no station');
      sh.fr = { kind: 'star' }; sh.mode = 'normal'; sh.gear = false; sh.v = [0, 0, 0];
      const fr = W.stationFrame(st, sc.t), from = V.add(fr.c, V.add(V.mul(fr.f, 2.2), V.add(V.mul(fr.r, 0.9), V.mul(fr.u, 0.5)))), f = V.norm(V.sub(fr.c, from)), r = V.norm(V.cross(f, fr.u)), u = V.cross(r, f);
      sh.p = V.add(from, V.mul(r, 0.05));
      if (!s.fcam) pl.enterFreeCam();
      Object.assign(s.fcam, { p: from, f, r, u, hud: false, note: null });
      return { traffic: s.traffic.length };
    })()`)),
  },
  rocky: { system: HOME, what: 'low over the rocky world p4: 30 m up by day, the ground, rocks, haze and the ship\'s shadow', setup: (p) => placeAt(p, { body: 'p4', sun: 0.55, lat: 0.3, wet: false, altM: 30, pitch: -0.1 }) },
  coast: {
    system: GIANT, settle: REAL ? 15000 : 45000, what: 'ocean coast: Tamsin\'s coast (pw, tools/coast-blur-shots.mjs tamsin1), 40 m up over the shallows looking at the shore, mid-morning',
    setup: (p) => p.evaluate(new Function(`return (async () => {${common}
      const G = await import('/src/flight/geo.js'), body = sc.byId.pw, km = (d) => d / body.R, mv = (n, t, d) => V.norm(V.add(V.mul(n, Math.cos(km(d))), V.mul(t, Math.sin(km(d)))));
      const tang = (n, a) => { const e = V.norm(V.cross(body.basis[2], n)), no = V.cross(n, e); return V.norm(V.add(V.mul(e, Math.cos(a)), V.mul(no, Math.sin(a)))); };
      const n0 = G.dirOf(body, -19, 127), wet0 = W.wetAt(body, n0);
      let best = null;
      for (let a = 0; a < 24; a++) { const t = tang(n0, (a / 24) * 2 * Math.PI); for (let d = 0.5; d < 400; d += 0.5) { if (W.wetAt(body, mv(n0, t, d)) === wet0) continue; if (!best || d < best.d) best = { d, t }; break; } }
      if (!best) throw new Error('no coast');
      let lo = best.d - 0.5, hi = best.d; for (let q = 0; q < 14; q++) { const m = (lo + hi) / 2; if (W.wetAt(body, mv(n0, best.t, m)) === wet0) lo = m; else hi = m; }
      const c = mv(n0, best.t, (lo + hi) / 2);
      let sea = [0, 0, 0]; for (let a = 0; a < 16; a++) { const t = tang(c, (a / 16) * 2 * Math.PI); if (W.wetAt(body, mv(c, t, 2))) sea = V.add(sea, t); }
      sea = V.norm(V.sub(sea, V.mul(c, V.dot(sea, c))));
      const T0 = s.t, sunAt = () => V.dot(c, W.toBody(body, V.norm(V.mul(body.c, -1))));
      for (let k = 0; k < 864 && Math.abs(sunAt() - 0.6) > 0.04; k++) { const T = s.t + 300; s.t = T; sc.t = T; W.advance(sc, s.mt0 + T); }
      sh.fr = { kind: 'spin', id: body.id };
      if (!s.fcam) pl.enterFreeCam();
      const n = mv(c, sea, 0.35), toC = V.norm(V.sub(V.mul(sea, -1), V.mul(n, V.dot(V.mul(sea, -1), n)))), pitch = -6 * Math.PI / 180;
      sh.gear = true; C.placeOnGround(sc, sh, body.id, V.norm(V.add(c, V.mul(toC, 0.8 / body.R))), toC); sh.v = [0, 0, 0];
      const P = V.mul(n, body.R + 0.04), look = V.norm(V.add(V.mul(toC, Math.cos(pitch)), V.mul(n, Math.sin(pitch)))), r = V.norm(V.cross(look, n)), u = V.cross(r, look);
      Object.assign(s.fcam, { p: V.add(body.c, W.fromBody(body, P)), f: W.fromBody(body, look), r: W.fromBody(body, r), u: W.fromBody(body, u), hud: false, note: null });
      return { sun: +sunAt().toFixed(2) };
    })()`)),
  },
  mavis: {
    system: GIANT, what: 'inside Mavis 1102: the ship cruising level 14 km over the giant\'s haze, its decks of cloud round it (tools/air-ticks-shots.mjs mavis-level)',
    setup: (p) => p.evaluate(new Function(`return (async () => {${common}
      if (s.fcam) pl.leaveFreeCam();
      const body = sc.bodies.find((b) => b.b && b.b.authored === 'mavis'); if (!body) throw new Error('no Mavis 1102 here');
      const D = Math.PI / 180, sun = W.latLon(body, W.toBody(body, V.norm(V.mul(body.c, -1)))), lon = sun.lon + 30 * D, n = W.atLatLon(body, 10 * D, lon), ax = body.basis[2];
      let north = V.sub(ax, V.mul(n, V.dot(ax, n))); north = V.len(north) > 1e-9 ? V.norm(north) : body.basis[0];
      const east = V.cross(north, n), h = V.add(V.mul(north, Math.cos(20 * D)), V.mul(east, Math.sin(20 * D)));
      const f = V.norm(V.add(V.mul(h, Math.cos(2 * D)), V.mul(n, Math.sin(2 * D)))), r = V.norm(V.cross(f, n)), u = V.cross(r, f);
      Object.assign(sh, { fr: { kind: 'spin', id: body.id }, p: V.mul(n, body.R + 14), v: [0, 0, 0], mode: 'normal', gear: false, throttle: 0, f, r, u, hull: 1 });
      window.__hold = { p: sh.p.slice(), f, r, u };
      if (!window.__holding) window.__holding = setInterval(() => { const q = window.__hold; if (q) Object.assign(window.__pilot.session.ship, { p: q.p.slice(), v: [0, 0, 0], f: q.f, r: q.r, u: q.u, hull: 1 }); }, 16);
      pl.dev.setView('ship', 'chase');
      return { body: body.name };
    })()`)),
  },
  galaxy: {
    system: HOME, what: 'the galaxy map (3), from open flight',
    setup: async (p) => { await SCENES.deep.setup(p); await p.waitForTimeout(500); await p.evaluate(() => { window.__pilot.press('3'); window.__yaw0 = null; }); },
    // (the map draws only when its view changes: while counting, its camera is turned a little every frame; before a picture, turned away and back to one yaw, so both ways draw that view afresh)
    animate: (p, on) => p.evaluate((on) => {
      const step = () => { const c = window.__pilot.panel && window.__pilot.panel.cam; if (c && window.__mapTurn) { c.yaw += 0.002; requestAnimationFrame(step); } };
      window.__mapTurn = on; if (on) requestAnimationFrame(step);
    }, on),
    prime: async (p) => {
      await p.evaluate(() => { const c = window.__pilot.panel.cam; if (window.__yaw0 == null) window.__yaw0 = c.yaw; c.yaw = window.__yaw0 + 0.3; });
      for (let i = 0; i < 3; i++) await p.evaluate(() => new Promise((ok) => requestAnimationFrame(ok)));
      await p.evaluate(() => { window.__pilot.panel.cam.yaw = window.__yaw0; });
    },
  },
};
const ORDER = ['deep', 'station', 'rocky', 'galaxy', 'coast', 'mavis'];

/** The picture as the page shows it (its largest canvas), as RGBA bytes in a base64 string, and a PNG data URL. */
const grab = async (p, S) => { if (S && S.prime) await S.prime(p); return grab0(p); };
const grab0 = (p) => p.evaluate(async () => {
  for (let i = 0; i < 3; i++) await new Promise((ok) => requestAnimationFrame(ok));
  return new Promise((ok) => requestAnimationFrame(() => {
    const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const g = o.getContext('2d'); g.drawImage(c, 0, 0);
    const d = g.getImageData(0, 0, o.width, o.height).data;
    let bin = ''; for (let k = 0; k < d.length; k += 8192) bin += String.fromCharCode.apply(null, d.subarray(k, k + 8192));
    ok({ w: o.width, h: o.height, b64: btoa(bin), png: o.toDataURL('image/png') });
  }));
});
const diff = (a, b) => {
  const A = Buffer.from(a.b64, 'base64'), B = Buffer.from(b.b64, 'base64');
  if (A.length !== B.length) return { same: false, why: 'size' };
  let n = 0, max = 0, sum = 0;
  for (let k = 0; k < A.length; k++) { if ((k & 3) === 3) continue; const d = Math.abs(A[k] - B[k]); if (d) { n++; max = Math.max(max, d); sum += d; } }
  return { same: n === 0, bytesDiffering: n, maxDiff: max, meanDiff: +(sum / (A.length * 0.75)).toFixed(4) };
};
/** Count FRAMES held frames: the summary. */
const count = async (p, S) => {
  await p.evaluate(() => window.__still(true));
  if (S && S.animate) await S.animate(p, true);
  for (let i = 0; i < 3; i++) await p.evaluate(() => new Promise((ok) => requestAnimationFrame(ok)));
  await p.evaluate(() => window.__fa.start());
  await p.waitForFunction((n) => window.__fa.frames.length >= n, FRAMES, { timeout: 300000, polling: 200 });
  const frames = await p.evaluate(() => window.__fa.stop());
  if (S && S.animate) await S.animate(p, false);
  return summarize(frames);
};
const setEngine = (p, on) => p.evaluate(async (on) => { try { const E = await import('/src/render/gpu/state-cache.js'); E.setEngine(on); return E.ENGINE; } catch (e) { return String(e.message); } }, on);

const results = {};
let page = null;
try {
  for (const id of ORDER) {
    if (ONLY.length && !ONLY.includes(id)) continue;
    const S = SCENES[id], t0 = Date.now();
    if (!page || page.system !== S.system) { if (page) await page.context().close(); page = await open(S.system); page.system = S.system; }
    try {
      await page.evaluate(() => window.__still(false));
      const info = await S.setup(page);
      await page.waitForTimeout(S.settle ?? SETTLE);
      const out = { what: S.what, info: info || null };
      if (AB) {
        // (off, on, off, on: what two pictures with nothing changed differ by, the noise floor, beside what the switches change)
        await setEngine(page, false);
        out.off = await count(page, S); const pa = await grab(page, S);
        await setEngine(page, true);
        out.on = await count(page, S); const pb = await grab(page, S);
        await setEngine(page, false); const pa2 = await grab(page, S);
        await setEngine(page, true); const pb2 = await grab(page, S);
        out.pixels = { offVsOn: diff(pa2, pb2), offVsOnFirst: diff(pa, pb), offVsOff: diff(pa, pa2), onVsOn: diff(pb, pb2) };
        if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, `${id}-off.png`), Buffer.from(pa.png.split(',')[1], 'base64')); fs.writeFileSync(path.join(SHOTS, `${id}-on.png`), Buffer.from(pb.png.split(',')[1], 'base64')); }
      } else {
        out.on = await count(page, S);
        if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); const pb = await grab(page, S); fs.writeFileSync(path.join(SHOTS, `${id}.png`), Buffer.from(pb.png.split(',')[1], 'base64')); }
      }
      out.memory = await page.evaluate(() => window.__fa.memory());
      out.readbacks = await page.evaluate(async () => {
        const g = window.__pilot.dev.stats().gpuFrame;
        let skipped = null; try { const X = await import('/src/render/gpu/context.js'); skipped = X.gpuSkippedList ? X.gpuSkippedList().map((x) => `${x.feature || x.name}: ${x.why}`) : null; } catch { /* fine */ }
        return g ? { readbacks: g.readbacks, readPixels: g.readPixels, pictures: g.pictures, sent: g.sentPictures || null, syncs: g.syncs || null, skipped } : null;
      });
      if (out.readbacks && (out.readbacks.readbacks || out.readbacks.pictures)) console.log(`NOT READBACK-FREE ${id}: ${JSON.stringify(out.readbacks)}`);
      // (the pacing: the clock running, the counting off; on a real card each pass timed by the card)
      const timed = async (GT) => {
        await page.evaluate(([gt]) => { window.__still(false); const A = window.__fa; A.ms = []; A.iv = []; A.timing = gt; A.gpu = {}; A.gpuN = {}; A.on = gt; A.timeOn = true; A.frames = []; }, [GT]);
        await page.evaluate((sec) => new Promise((ok) => { const iv = window.__fa.iv; let last = null; const t = window.__realNow(); const tick = (ts) => { const n = window.__realNow(); if (last != null) iv.push(n - last); last = n; if (n - t < sec * 1000) requestAnimationFrame(tick); else ok(); }; requestAnimationFrame(tick); }), SECONDS);
        await page.waitForTimeout(300);
        return page.evaluate(() => { const A = window.__fa; A.timeOn = false; A.on = false; A.timing = false; const g = {}; for (const k of Object.keys(A.gpu)) g[k] = +(A.gpu[k] / Math.max(1, A.frames.length)).toFixed(3); return { cb: A.ms.slice(), iv: A.iv.slice(), gpu: g, frames: A.frames.length }; });
      };
      if (AB) { await setEngine(page, false); const T0 = await timed(false); out.pacingOff = { callback: pacing(T0.cb), interval: pacing(T0.iv) }; await setEngine(page, true); }
      if (ENGINE_ARG) await setEngine(page, ENGINE_ARG === 'on');
      const T = await timed(false);
      out.pacing = { callback: pacing(T.cb), interval: pacing(T.iv) };
      if (GPUTIME) { const G = await timed(true); out.gpuMs = G.gpu; out.gpuFrameMs = +Object.values(G.gpu).reduce((a, b) => a + b, 0).toFixed(3); }
      out.wallS = Math.round((Date.now() - t0) / 1000);
      results[id] = out;
      if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ card: REAL ? 'real GPU' : 'SwiftShader (?gpureal=1)', when: new Date().toISOString(), frames: FRAMES, seconds: SECONDS, partial: true, scenes: results }, null, 1) + '\n'); // (kept as it goes: a crash keeps what was measured)
      const s = out.on;
      console.log(`\n## ${id}: ${S.what}\n` + (AB ? `off: calls ${out.off.calls} (redundant ${out.off.redundant})  on: calls ${s.calls} (redundant ${s.redundant})  pixels off vs on ${JSON.stringify(out.pixels.offVsOn)} (first pair ${JSON.stringify(out.pixels.offVsOnFirst)}), noise: off vs off ${JSON.stringify(out.pixels.offVsOff)} on vs on ${JSON.stringify(out.pixels.onVsOn)}\n` : '') + sceneTable(s));
      console.log(`uploads by site (bytes a frame): ${JSON.stringify(s.uploads)}\nmemory by format (MB): ${JSON.stringify(Object.fromEntries(Object.entries(out.memory.byFormat).map(([k, v]) => [k, +(v / 1048576).toFixed(1)])))}\nlargest textures: ${out.memory.top.map((t) => `${t.fmt} ${t.w}x${t.h}${t.d > 1 ? 'x' + t.d : ''}${t.levels > 1 ? ' (' + t.levels + ' levels)' : ''} ${(t.bytes / 1048576).toFixed(1)} MB`).join('; ')}\ndrawn into: ${JSON.stringify(s.drawnInto)}`);
      if (out.pacingOff) console.log(`pacing with the switches off: callback ${JSON.stringify(out.pacingOff.callback)} interval ${JSON.stringify(out.pacingOff.interval)}`);
      console.log(`GPU FRAME AUDIT ${id}: calls ${s.calls} (redundant ${s.redundant}), draws ${s.total.draw}, fs passes ${s.total.fs}, programs ${s.total.prog}, tex binds ${s.total.tex}, fb binds ${s.total.fb}, uniforms ${s.total.uni}, blits ${s.total.blit}; mem ${(out.memory.total / 1048576).toFixed(1)} MB; callback ms ${JSON.stringify(out.pacing.callback)} interval ${JSON.stringify(out.pacing.interval)}${GPUTIME ? ' gpu ' + JSON.stringify(out.gpuMs) : ''} [${REAL ? 'real GPU' : 'SwiftShader'}] (${out.wallS}s)`);
    } catch (e) {
      results[id] = { what: S.what, error: e.message.split('\n')[0] };
      console.log(`${id}: NOT SET UP (${e.message.split('\n')[0]})`);
    }
  }
} finally { await browser.close(); srv.close(); }
const card = REAL ? 'real GPU' : 'SwiftShader (?gpureal=1)';
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ card, when: new Date().toISOString(), frames: FRAMES, seconds: SECONDS, scenes: results }, null, 1) + '\n');
if (MD_OUT) {
  const md = [`card: ${card}, ${new Date().toISOString()}`];
  for (const [id, r] of Object.entries(results)) { md.push(`\n### ${id}\n\n${r.what}\n`); if (r.error) { md.push(`not set up: ${r.error}`); continue; } md.push(sceneTable(r.on)); }
  fs.writeFileSync(MD_OUT, md.join('\n') + '\n');
}
