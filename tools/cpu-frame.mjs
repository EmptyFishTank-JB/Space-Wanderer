// The main thread's JavaScript cost per frame in ordinary play (docs/engine/cpu-frame.md): the real game (index.html) on the GPU renderer, put into one scene after
// another (on foot, flight by a station with its traffic, the hangar, gravitational cruise, a fight, low over a rocky world, the galaxy and system maps), and in each:
//   - every requestAnimationFrame callback timed, minus the calls that make the page wait for the card (drawImage, getError, finish, readPixels, ...: SwiftShader draws inside
//     them, a real card does not; the same set tools/scene-perf.mjs and tools/golden-run.mjs leave out): median, p90, p99, worst, mean, frames over 16.7 ms;
//   - the garbage collector, from a CDP trace (v8 gc events) over the same seconds: minor and major collections, their pauses, and the heap allocated per second, the
//     page's main thread's on its own (the trace holds every thread's: the galaxy map's bubbles' worker's, each its own heap; docs/engine/cpu-frame2.md), every thread's
//     together beside it (round 1's figure);
//   - then, on their own (the sampler makes the collector's work dearer, so never during the timing): allocation sites (CDP HeapProfiler sampling, the objects
//     later collected included), the top functions by bytes allocated per second;
//   - a V8 sampling profile (CDP, 0.25 ms) of the frame callback: the top functions by self time (the waits left out).
//
//   node tools/cpu-frame.mjs [--scene onfoot,station,combat,...|all] [--realgpu] [--seconds 6] [--heap-seconds 3] [--profile-seconds 4] [--settle 4000] [--top 30] [--json out.json] [--keep dir]
//     scenes: onfoot (aboard the survey ship), concourse (on foot in the station), station (flight 2.5 km off the station's slot, its traffic coming and going),
//             hangar (inside the station's hangar, traffic on the pads), cruise (gravitational cruise toward p4), combat (four pirates, guns firing),
//             rocky (150 m/s, 300 m over p4's rock), galaxy (the galaxy map open), sysmap (the system map open)
//     --realgpu   the machine's own Chrome on its own card (tools/browser-launch.mjs); SwiftShader otherwise (with ?gpureal=1)
//     --keep dir  writes <scene>.cpuprofile and <scene>.heapprofile there
//     --no-profile  timing and GC only (the quickest run); --no-heap: no allocation sampling (its sites and its MB/s), the GC trace's numbers only
//     --eval "expr"   a page expression printed (as JSON) after each scene's measuring, e.g. "window.__pilot.dev.stats().gpuFrame"
// The whole default run (all scenes) is about 4 to 6 minutes; one scene about 40 s after the page loads.
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { frameStatsOf, gcStatsOf, gcByThread, mainThreadOf, selfTop, allocTop } from './cpu-frame-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const REAL = realGpu(args), SECONDS = Number(opt('--seconds', 6)), PSECONDS = Number(opt('--profile-seconds', 4)), HSECONDS = Number(opt('--heap-seconds', 3)), SETTLE = Number(opt('--settle', 4000)), TOP = Number(opt('--top', 30));
const EVAL = opt('--eval', ''), JSON_OUT = opt('--json', ''), KEEP = opt('--keep', ''), NOPROF = flag('--no-profile'), NOHEAP = flag('--no-heap'), PRESET = opt('--preset', 'HIGH'), QUERY = opt('--query', '');
const ORDER = ['onfoot', 'concourse', 'station', 'hangar', 'cruise', 'combat', 'rocky', 'galaxy', 'sysmap'];
const want = opt('--scene', 'all'), SCENES = want === 'all' ? ORDER : want.split(',').filter(Boolean);
for (const s of SCENES) if (!ORDER.includes(s)) { console.log(`unknown scene ${s}; scenes: ${ORDER.join(', ')}`); process.exit(2); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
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
const Q = `skipmenu=1&renderer=gpu${REAL ? '' : '&gpuframe=1&gpuground=1&gpusea=1&gpufx=1&gputrack=1&gpureal=1'}${QUERY ? '&' + QUERY : ''}`;
const SYSTEM = 'mw1:0.-1.-1.4'; // (a system with a station and a rocky world, p4: tools/gpu-audit.mjs's)

// The frame's JS-side time: each requestAnimationFrame callback, minus the time inside the calls that wait for the card.
const probe = () => {
  window.__wait = 0; window.__cf = { on: false, js: [], at: [], resizes: 0, where: {} };
  // (a canvas whose size is set to another: its drawing buffer made again; a WebGL canvas so resized every frame costs on any card)
  for (const C of [HTMLCanvasElement, typeof OffscreenCanvas !== 'undefined' && OffscreenCanvas]) for (const k of ['width', 'height']) {
    const d = C && Object.getOwnPropertyDescriptor(C.prototype, k); if (!d || !d.set) continue;
    Object.defineProperty(C.prototype, k, { configurable: true, enumerable: d.enumerable, get: d.get, set(v) { const c = window.__cf; if (c.on && d.get.call(this) !== (v >>> 0)) { c.resizes++; const at = (new Error().stack.split('\n')[2] || '').trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\//, ''); c.where[at] = (c.where[at] || 0) + 1; } d.set.call(this, v); } });
  }
  const wrap = (proto, name) => { const f = proto && proto[name]; if (!f) return; proto[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { window.__wait += performance.now() - t; } }; };
  wrap(CanvasRenderingContext2D.prototype, 'drawImage'); wrap(CanvasRenderingContext2D.prototype, 'getImageData');
  if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') { wrap(OffscreenCanvasRenderingContext2D.prototype, 'drawImage'); wrap(OffscreenCanvasRenderingContext2D.prototype, 'getImageData'); }
  for (const P of [typeof WebGL2RenderingContext !== 'undefined' && WebGL2RenderingContext.prototype, typeof WebGLRenderingContext !== 'undefined' && WebGLRenderingContext.prototype]) for (const n of ['readPixels', 'finish', 'getError', 'getSyncParameter', 'clientWaitSync']) wrap(P, n);
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => { const t0 = performance.now(), w0 = window.__wait; try { cb(ts); } finally { const c = window.__cf; if (c.on) { c.js.push(Math.max(0, performance.now() - t0 - (window.__wait - w0))); c.at.push(t0); } } });
};

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu' })); } catch { /* fine */ } });
  await ctx.addInitScript(probe);
  const p = await ctx.newPage();
  p.setDefaultTimeout(600000);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 300)); });
  await p.goto(`${base}/?${Q}&system=${SYSTEM}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 300000 });
  await p.evaluate(async (PRESET) => {
    const G = await import('/src/render/graphics.js');
    for (const [id, v] of Object.entries(G.PRESETS[PRESET] || G.PRESETS.HIGH)) G.setGfx(id, v);
    G.setGfx('renderScale', 1); G.setGfx('renderer', 'gpu');
  }, PRESET);
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  return p;
}

/** The ship in open flight `far` radii out from p4 on its day side (tools/gpu-audit.mjs flyAt), the view as given, moving at `v` km/s along its nose. */
const flyAt = (p, view, far = 2.5, v = 0) => p.evaluate(async ([view, far, v]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId.p4, sh = s.ship, V = W.v3;
  if (s.fcam) pl.leaveFreeCam();
  if (pl.flying !== 'ship') pl.takeHelm();
  const sun = V.norm(V.mul(body.c, -1)), side = V.norm(V.cross(sun, [0, 0, 1])), out = V.norm(V.add(sun, V.mul(side, 0.6)));
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null;
  sh.fr = { kind: 'spin', id: body.id }; sh.mode = 'normal'; sh.gear = false; sh.throttle = 0;
  const P = V.mul(W.toBody(body, out), body.R * far), f = V.norm(V.mul(P, -1)), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f);
  sh.p = P; Object.assign(sh, { f, r, u }); sh.v = V.mul(f, v);
  pl.dev.setView('ship', view);
}, [view, far, v]);

/** The ship in the station's frame, `km` out in front of its slot, nose to the slot (traffic comes and goes past it). */
const byStation = (p, km = 2.5) => p.evaluate(async (km) => {
  const C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene;
  if (!sc.station) throw new Error('no station');
  if (s.fcam) pl.leaveFreeCam();
  if (pl.flying !== 'ship') pl.takeHelm();
  const sh = s.ship, q = C.ortho([-1, 0, 0], [0, 0, 1]);
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null;
  sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.p = [km, 0.05, 0.02]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [0, 0, 0]; sh.gear = false; sh.throttle = 0;
  s.target = 'station'; pl.dev.setView('ship', 'chase');
}, km);

/** The station's hangar hall from inside, a free camera down its length (tools/gpu-audit.mjs hall). */
const hall = (p) => p.evaluate(async () => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, st = sc.station;
  if (pl.flying !== 'ship') pl.takeHelm();
  if (s.ship.fr.kind !== 'station') { const sh = s.ship, q = C.ortho([-1, 0, 0], [0, 0, 1]); sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.dock = null; sh.p = [0, 0, -0.25]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [0, 0, 0]; sh.gear = false; }
  const fr = W.stationFrame(st, sc.t), V = W.v3, w = (q) => W.fromStation(fr, q), d = (q) => V.add(V.add(V.mul(fr.f, q[0]), V.mul(fr.r, q[1])), V.mul(fr.u, q[2]));
  if (!s.fcam) pl.enterFreeCam();
  const from = [380, 0, 40], to = [-200, 0, 20], f = V.norm(V.sub(w(to), w(from))), r = V.norm(V.cross(f, d([0, 0, 1]))), u = V.cross(r, f);
  Object.assign(s.fcam, { p: w(from), f, r, u, hud: false, note: null, fov: 1.5 });
});

/** The ship 300 m over p4's rock by day at 150 m/s, level, the chase view (it sinks under the world's pull over a run: re-placed before the profile). */
const lowOver = (p) => p.evaluate(async () => {
  const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId.p4, sh = s.ship, V = W.v3;
  if (s.fcam) pl.leaveFreeCam();
  if (pl.flying !== 'ship') pl.takeHelm();
  sh.dock = null; sh.atSpire = null; sh.dockSpire = null; s.inside = false; s.look = null; sh.fr = { kind: 'spin', id: body.id };
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1))), lat = 0.2;
  let lon = 0, best = 9;
  for (let k = 0; k < 720; k++) { const d = Math.abs(V.dot(W.atLatLon(body, lat, (k / 720) * 2 * Math.PI), Lb) - 0.6); if (d < best) { best = d; lon = (k / 720) * 2 * Math.PI; } }
  const n = W.atLatLon(body, lat, lon), side = V.norm(V.cross(n, Lb)), head = V.cross(side, n);
  sh.gear = false; C.placeOnGround(sc, sh, body.id, n, head);
  const up = V.norm(sh.p); sh.p = V.mul(up, V.len(sh.p) + 0.3); sh.mode = 'normal'; sh.throttle = 0;
  const f = V.norm(V.sub(head, V.mul(up, V.dot(head, up)))), r = V.norm(V.cross(f, up)); Object.assign(sh, { f, r, u: V.cross(r, f) }); sh.v = V.mul(f, 0.15);
  pl.dev.setView('ship', 'chase');
});

const SETUPS = {
  onfoot: { what: 'on foot aboard the survey ship', setup: (p) => p.evaluate(() => { const pl = window.__pilot; if (pl.session.fcam) pl.leaveFreeCam(); if (pl.flying !== 'ship') pl.takeHelm(); pl.dev.flying = null; const w = pl.walkUI.here.walker; w.x -= 0.9; w.yaw = 0; w.pitch = -0.1; }) },
  concourse: {
    what: 'on foot on the station\'s concourse',
    setup: async (p) => {
      const why = await p.evaluate(async () => {
        const C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sh = s.ship;
        if (s.fcam) pl.leaveFreeCam();
        if (!s.scene.station) return 'no station in the system';
        if (pl.flying !== 'ship') pl.takeHelm();
        if (sh.mode !== 'docked') C.placeOnPad(s.scene, sh, 1, { down: true });
        pl.dev.flying = null; pl.goConcourse();
        return pl.walkUI.place.startsWith('concourse') ? null : `walk place ${pl.walkUI.place}`;
      });
      if (why) throw new Error(why);
    },
    after: (p) => p.evaluate(() => { try { const pl = window.__pilot; pl.walkUI.setPlace && pl.walkUI.setPlace('ship'); pl.takeHelm(); } catch { /* the next setup puts the ship where it wants */ } }),
  },
  station: { what: 'flight 2.5 km off the station\'s slot, its traffic coming and going, chase view', setup: (p) => byStation(p, 2.5) },
  hangar: { what: 'the station\'s hangar hall from inside (free camera), traffic on the pads', setup: hall, after: (p) => p.evaluate(() => { const pl = window.__pilot; if (pl.session.fcam) pl.leaveFreeCam(); }) },
  cruise: {
    what: 'gravitational cruise toward p4 (J), chase view',
    setup: async (p) => {
      await flyAt(p, 'chase', 6);
      await p.evaluate(() => { window.__pilot.session.target = 'p4'; });
      await p.waitForTimeout(500); await p.keyboard.press('j');
      await p.waitForFunction(() => window.__pilot.session.ship.mode === 'gravity', null, { timeout: 30000, polling: 200 }).catch(() => {}); // (the warp drive charges a few seconds first)
      const m = await p.evaluate(() => { const sh = window.__pilot.session.ship; sh.throttle = 0.6; return sh.mode; });
      if (m !== 'gravity') throw new Error(`ship mode ${m}, not gravity`);
    },
    after: async (p) => { await p.keyboard.press('j'); await p.waitForTimeout(1500); },
  },
  combat: {
    what: 'four pirates on the ship, hardpoints out, guns firing, chase view',
    setup: async (p) => {
      await flyAt(p, 'chase', 2.5);
      await p.evaluate(() => {
        const pl = window.__pilot, s = pl.session; s.hardpoints = true; s.hpK = 1; pl.spawnPirates(4); pl.fire(true);
        const sh = s.ship, hull = sh.hull; clearInterval(window.__keepAlive); window.__keepAlive = setInterval(() => { if (sh.hull < hull) sh.hull = hull; if (sh.shield != null && sh.shieldMax) sh.shield = sh.shieldMax; }, 200);
      });
    },
    after: (p) => p.evaluate(() => { const pl = window.__pilot; pl.fire(false); clearInterval(window.__keepAlive); pl.session.fighters.length = 0; }),
  },
  rocky: { what: '150 m/s, 300 m over p4\'s rock by day, chase view', setup: lowOver, again: lowOver },
  galaxy: { what: 'the galaxy map open', setup: async (p) => { await flyAt(p, 'chase'); await p.waitForTimeout(500); await p.evaluate(() => window.__pilot.press('3')); }, after: (p) => p.evaluate(() => { const pl = window.__pilot; if (pl.panel) pl.press('Escape'); }) },
  sysmap: { what: 'the system map open', setup: async (p) => { await flyAt(p, 'chase'); await p.waitForTimeout(500); await p.evaluate(() => window.__pilot.press('2')); }, after: (p) => p.evaluate(() => { const pl = window.__pilot; if (pl.panel) pl.press('Escape'); }) },
};

/** One scene measured: frame times and the collector (trace + allocation sampling) over SECONDS, then a CPU profile over PSECONDS. */
async function measure(p, cdp, id) {
  const S = SETUPS[id];
  await p.evaluate(() => { const pl = window.__pilot; if (pl.panel) pl.press('Escape'); });
  await S.setup(p);
  await p.waitForTimeout(SETTLE);
  if (S.again) await S.again(p);
  // 1. the frames and the collector: a trace of v8's gc events (their pause and the heap before and after), nothing else listening (the allocation sampler
  // makes the collector's work far dearer: it showed a 200 to 900 ms major collection in every scene that the game alone does not have)
  const events = [];
  const onData = (d) => { for (const e of d.value) if ((/GC|gc/.test(e.name) && e.ph !== 'M') || (e.ph === 'M' && e.name === 'thread_name')) events.push(e); }; // (the threads' names: the page's main thread is read on its own)
  cdp.on('Tracing.dataCollected', onData);
  await cdp.send('Tracing.start', { traceConfig: { includedCategories: ['v8', 'devtools.timeline', 'disabled-by-default-v8.gc'], excludedCategories: ['*'] }, transferMode: 'ReportEvents' });
  const h0 = await p.evaluate(() => { window.__cf.js.length = 0; window.__cf.at.length = 0; window.__cf.resizes = 0; window.__cf.where = {}; window.__cf.on = true; return performance.now(); });
  await p.waitForTimeout(SECONDS * 1000);
  const fr = await p.evaluate(() => { window.__cf.on = false; return { js: window.__cf.js.slice(), at: window.__cf.at.slice(), resizes: window.__cf.resizes, where: window.__cf.where, t: performance.now() }; });
  const done = new Promise((ok) => cdp.once('Tracing.tracingComplete', ok));
  await cdp.send('Tracing.end'); await done; cdp.off('Tracing.dataCollected', onData);
  const sec = (fr.t - h0) / 1000;
  // (the collector: the page's main thread's on its own; every thread's together as the tool gave it before, and each other thread's, for comparison)
  const main = mainThreadOf(events), frame = { ...frameStatsOf(fr.js, fr.at), resizesPerFrame: fr.js.length ? fr.resizes / fr.js.length : 0, resizedAt: Object.entries(fr.where).sort((a, b) => b[1] - a[1]).slice(0, 4) }, gc = { ...gcStatsOf(events, sec, main), thread: main, all: gcStatsOf(events, sec), threads: gcByThread(events, sec).filter((t) => t.thread !== main).slice(0, 4) };
  // 2. where it allocates: the sampling heap profiler (the objects collected since included), on its own
  let heap = null, alloc = { mbps: 0, top: [] };
  if (!NOHEAP) {
    if (S.again) await S.again(p);
    await cdp.send('HeapProfiler.enable');
    await cdp.send('HeapProfiler.startSampling', { samplingInterval: 8192, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    const a0 = Date.now(); await p.waitForTimeout(HSECONDS * 1000);
    heap = (await cdp.send('HeapProfiler.stopSampling')).profile;
    alloc = allocTop(heap, (Date.now() - a0) / 1000, 15);
  }
  let prof = null;
  if (!NOPROF) {
    if (S.again) await S.again(p);
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start');
    await p.waitForTimeout(PSECONDS * 1000);
    const { profile } = await cdp.send('Profiler.stop');
    prof = profile;
  }
  const state = await p.evaluate(() => { const pl = window.__pilot, s = pl.session; return { flying: pl.flying, view: s && pl.flying && s.views[pl.flying], panel: pl.panel && pl.panel.kind, place: pl.walkUI && pl.walkUI.place, mode: s && s.ship && s.ship.mode, traffic: s && s.traffic && s.traffic.length, fighters: s && s.fighters && s.fighters.length, frameOn: pl.dev.frameOn() }; });
  if (KEEP) { fs.mkdirSync(KEEP, { recursive: true }); if (prof) fs.writeFileSync(path.join(KEEP, `${id}.cpuprofile`), JSON.stringify(prof)); if (heap) fs.writeFileSync(path.join(KEEP, `${id}.heapprofile`), JSON.stringify(heap)); }
  const evaluated = EVAL ? await p.evaluate(EVAL).catch((e) => `eval failed: ${e.message.split('\n')[0]}`) : undefined;
  if (EVAL) console.log(`--eval ${id}: ${JSON.stringify(evaluated)}`);
  if (S.after) await S.after(p).catch(() => {});
  return { id, evaluated, what: S.what, state, frame, gc, alloc, self: prof ? selfTop(prof, TOP) : null };
}

const fmt = (x, d = 2) => (x == null ? '-' : Number(x).toFixed(d));
const results = [];
let page = null;
try {
  page = await open();
  const cdp = await page.context().newCDPSession(page);
  for (const id of SCENES) {
    const t0 = Date.now();
    try {
      const r = await measure(page, cdp, id);
      results.push(r);
      const f = r.frame, g = r.gc;
      console.log(`\n=== ${id}: ${r.what}  ${JSON.stringify(r.state)}  (${Math.round((Date.now() - t0) / 1000)} s)`);
      console.log(`JS ms/frame: median ${fmt(f.median)} p90 ${fmt(f.p90)} p99 ${fmt(f.p99)} worst ${fmt(f.worst)} mean ${fmt(f.mean)}  frames ${f.n} (${fmt(f.fps, 1)} fps), over 16.7 ms: ${f.over16}, canvas resizes a frame ${fmt(f.resizesPerFrame, 2)}${f.resizedAt.length ? ' ' + JSON.stringify(f.resizedAt) : ''}`);
      console.log(`GC (the page's main thread): ${g.minor} minor + ${g.major} major in ${fmt(g.seconds, 1)} s, pauses ${fmt(g.pauseMs, 1)} ms total, worst ${fmt(g.worstMs, 2)} ms; allocated ${fmt(g.mbps, 2)} MB/s (gc trace; the sampler's own count, after: ${fmt(r.alloc.mbps, 2)})`);
      console.log(`GC, every thread together (round 1's figure): ${g.all.minor} minor + ${g.all.major} major, ${fmt(g.all.mbps, 2)} MB/s; others: ${g.threads.map((t) => `${t.name} ${t.minor}+${t.major} ${fmt(t.mbps, 1)} MB/s`).join(', ') || 'none'}`);
      console.log('allocation sites (KB/s):'); for (const a of r.alloc.top) console.log(`  ${fmt(a.kbps, 1).padStart(8)}  ${a.key}`);
      if (r.self) { console.log(`self time, frame callback only (${fmt(r.self.totalMs, 0)} ms of JS in ${PSECONDS} s):`); for (const s of r.self.top) console.log(`  ${fmt(s.ms, 1).padStart(8)} ms ${fmt(s.pct, 1).padStart(5)}%  ${s.key}`); }
    } catch (e) {
      results.push({ id, what: SETUPS[id].what, error: e.message.split('\n')[0] });
      console.log(`\n=== ${id}: NOT MEASURED (${e.message.split('\n')[0]})`);
    }
  }
} finally { await browser.close(); srv.close(); }
console.log(`\n| scene | JS median | p90 | p99 | worst | mean | over 16.7 | alloc MB/s | GCs (minor+major) | GC pause ms |\n|---|---|---|---|---|---|---|---|---|---|`);
for (const r of results) console.log(r.error ? `| ${r.id} | ${r.error} |` : `| ${r.id} | ${fmt(r.frame.median)} | ${fmt(r.frame.p90)} | ${fmt(r.frame.p99)} | ${fmt(r.frame.worst)} | ${fmt(r.frame.mean)} | ${r.frame.over16}/${r.frame.n} | ${fmt(r.gc.mbps)} | ${r.gc.minor}+${r.gc.major} | ${fmt(r.gc.pauseMs, 1)} (worst ${fmt(r.gc.worstMs, 1)}) |`);
console.log(REAL ? '(real GPU)' : '(SwiftShader: the JS-side times leave out the calls that wait for the card)');
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ card: REAL ? 'real GPU' : 'SwiftShader (?gpureal=1)', when: new Date().toISOString(), seconds: SECONDS, scenes: results }, null, 1) + '\n');
