// The Beetle's drive-out profile (docs/perf/drive-profile/README.md): the Trailglass Beetle driven by a script over varied ground, from the chase view and the cab, on the
// default ground (terrain version 1) and the unified surface's version 3, with every frame's processor time and card time cut into the frame's parts (src/bench/section-timer.js):
// the ground (its rings, statics and records), the rocks and plants (scatter), the models, the Beetle's posing, the cab, the aft camera's feed, the sky, the post passes, and the rest.
//   node tools/drive-profile.mjs [--realgpu] [--terrain v1,v3] [--views chase,cab] [--seconds 20] [--warm 6] [--viewport 640x360] [--scale 1] [--preset HIGH]
//                                [--system real:sol --body earth] [--profile DIR (a V8 sampling profile of each leg, ranked by part)] [--json out.json] [--shots DIR] [--query 'extra=flags']
//                                [--glcalls (every WebGL and 2D call timed by name: what a frame waits in)] [--inspect "page expression" (printed before the legs)] [--verbose]
//   --realgpu  the machine's installed Chrome on its real card (tools/browser-launch.mjs: SW_BROWSER, SW_ANGLE). The card's times need EXT_disjoint_timer_query_webgl2, which a real
//              card's Chrome has and SwiftShader does not: here the card's column is empty and every number is SwiftShader's processor (it draws on the same cores: say so).
// The drive: the ship set down on a dry sunlit site with some relief, the Beetle deployed by the game's own lift (dev.boardRover), then driven by the keys (W, S, A, D through the browser's
// keyboard: the game's own controls and physics) at up to 14 m/s on a weave of +-40 degrees about its first heading, 14 s a swing, so it crosses slopes, rocks and plants; held up by a
// boulder (the Beetle stops at them by design), it backs off turning and goes on. Each view is one leg of --seconds, after --warm seconds of the same drive unrecorded.
// Per leg it prints the frame's wall time between frames (median, p95), the JS of the frame (the rAF callback less the calls that wait on the card), the main thread's own CPU time
// (CDP ThreadTime), the readbacks, and a table of the parts: processor ms (mean, p95) and card ms (mean, p95) a frame. With --profile, the leg's samples ranked by part (self time).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { summarize } from '../src/bench/section-timer.js';
import { rankProfile } from './drive-profile-parts.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const REAL = realGpu(args), TERRAINS = opt('--terrain', 'v1,v3').split(',').filter(Boolean), VIEWS = opt('--views', 'chase,cab').split(',').filter(Boolean);
const SECONDS = Number(opt('--seconds', 20)), WARM = Number(opt('--warm', 6)), VP = opt('--viewport', '640x360').split('x').map(Number), SCALE = opt('--scale', '1'), PRESET = opt('--preset', 'HIGH');
const VERBOSE = flag('--verbose'), GLCALLS = flag('--glcalls'), INSPECT = opt('--inspect', ''), SYSTEM = opt('--system', 'real:sol'), BODY = opt('--body', 'earth'), PROFILE = opt('--profile', ''), JSON_OUT = opt('--json', ''), SHOTS = opt('--shots', ''), EXTRA = opt('--query', '');
const TERRAIN_Q = { v1: '', v2: 'terrain=unified&terrainv=2', v3: 'terrain=unified&terrainv=3', v4: 'terrain=unified&terrainv=4' };
// (a software card bakes the unified surface's material swatches too slowly for its warm-up: there they are left out, as the terrain shot tools leave them; the real card has them)
const SOFT_Q = { v1: '', v2: 'terrainmat=0', v3: 'terrainmat=0', v4: 'terrainmat=0' };
for (const t of TERRAINS) if (!(t in TERRAIN_Q)) { console.log(`--terrain takes ${Object.keys(TERRAIN_Q).join(', ')}`); process.exit(2); }
for (const v of VIEWS) if (!['chase', 'cab'].includes(v)) { console.log('--views takes chase, cab'); process.exit(2); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    // (a software card's frames on a busy machine pass the frame watchdog's 1.5 s four times running, and the card is given up for the processor: its limit lifted there, as the terrain shot tools lift it)
    if (!REAL && u === '/src/render/gpu/context.js') buf = Buffer.from(String(buf).replace('FRAME_STALL_MS = 1500', 'FRAME_STALL_MS = 1e9'));
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(REAL ? launchOptions(true) : { args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
// The graphics presets as the Options screen sets them (the same table tools/scene-perf.mjs keeps).
const PRESETS = { LOW: { aa: 'off', bloom: 0, fog: 'faces', shafts: false, ao: false, shadows: false, detail: 'low', clouds3d: 'low', dof: false }, MEDIUM: { aa: 'off', bloom: 1, fog: 'faces', shafts: false, ao: false, shadows: true, detail: 'high', clouds3d: 'low', dof: false },
  HIGH: { aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true }, ULTRA: { aa: 'ssaa', bloom: 2, fog: 'pixels', shafts: true, ao: true, shadows: true, detail: 'high', clouds3d: 'high', dof: true } };
if (!PRESETS[PRESET]) { console.log('--preset LOW|MEDIUM|HIGH|ULTRA'); process.exit(2); }

/** One page: the world at a terrain version, the ship down, the Beetle out; its legs driven and measured. */
let liveCtx = null;
async function runTerrain(tv) {
  const ctx = (liveCtx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } }));
  await ctx.addInitScript(([scale, preset]) => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.renderScale', scale); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ ...preset, renderer: 'gpu', renderScale: Number(scale) || 1 })); } catch { /* fine */ }
  }, [SCALE, PRESETS[PRESET]]);
  // The page's side of the measure: each rAF callback is a frame of the section timer (the frames with no section in them are not the game's and are dropped), its JS less the calls
  // that wait on the card (SwiftShader draws inside them; a real card does not), and the frame's readbacks.
  await ctx.addInitScript(() => {
    window.__wait = 0;
    const D = (window.__drive = { frames: [], card: [], on: false, timer: null, last: 0 });
    const wrap = (proto, name) => { const f = proto && proto[name]; if (!f) return; proto[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { window.__wait += performance.now() - t; } }; };
    wrap(CanvasRenderingContext2D.prototype, 'drawImage'); wrap(CanvasRenderingContext2D.prototype, 'getImageData');
    if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') { wrap(OffscreenCanvasRenderingContext2D.prototype, 'drawImage'); wrap(OffscreenCanvasRenderingContext2D.prototype, 'getImageData'); }
    for (const P of [typeof WebGL2RenderingContext !== 'undefined' && WebGL2RenderingContext.prototype]) for (const n of ['readPixels', 'finish', 'getError', 'getSyncParameter', 'clientWaitSync']) wrap(P, n);
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((ts) => {
      const T = D.timer;
      if (!T || !D.on) return cb(ts);
      const t0 = performance.now(), w0 = window.__wait;
      T.beginFrame(D.frames.length);
      let r;
      try { cb(ts); } finally {
        r = T.endFrame();
        const st = window.__pilot && window.__pilot.dev && window.__pilot.dev.stats ? window.__pilot.dev.stats() : null, gf = st && st.gpuFrame;
        if (r && Object.keys(r.calls).length) D.frames.push({ tag: r.tag, at: t0, gap: D.last ? t0 - D.last : 0, js: Math.max(0, performance.now() - t0 - (window.__wait - w0)), wait: window.__wait - w0, wall: performance.now() - t0, cpu: r.cpu, card: !!(gf && gf.tail), readPixels: gf ? gf.readPixels || 0 : -1, syncs: gf && gf.syncs ? gf.syncs.length : 0, speed: window.__driveSpeed ? window.__driveSpeed() : 0 });
        if (r && Object.keys(r.calls).length) D.last = t0;
        for (const c of T.poll()) D.card.push(c);
      }
    });
  });
  // --glcalls: every WebGL2 call timed by name (what a frame waits in; the wrapping costs, so the parts' numbers of such a run are not the frame's)
  if (GLCALLS) await ctx.addInitScript(() => {
    const T = (window.__glt = {});
    for (const [P, pre] of [[WebGL2RenderingContext.prototype, ''], [CanvasRenderingContext2D.prototype, '2d.'], [HTMLCanvasElement.prototype, 'canvas.'], [typeof OffscreenCanvasRenderingContext2D !== 'undefined' && OffscreenCanvasRenderingContext2D.prototype, 'off2d.']]) {
      if (!P) continue;
      for (const n of Object.getOwnPropertyNames(P)) {
        const d = Object.getOwnPropertyDescriptor(P, n);
        if (!d || typeof d.value !== 'function' || n === 'constructor') continue;
        const f = d.value, key = pre + n;
        P[n] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { const e = T[key] || (T[key] = [0, 0]); e[0] += performance.now() - t; e[1]++; } };
      }
    }
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => { errors.push(e.message); console.log('page error:', e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) console.log('console error:', m.text().slice(0, 200)); });
  p.on('response', (r) => { if (r.status() >= 400) console.log('http', r.status(), r.url().replace(/^http:\/\/127.0.0.1:\d+/, '')); });
  const sleep = (ms) => p.waitForTimeout(ms), ev = (f, a) => p.evaluate(f, a);
  const q = [`skipmenu=1&system=${encodeURIComponent(SYSTEM)}&renderer=gpu`, REAL ? '' : `gpuframe=1&gpuground=1&gpusea=1&gpureal=1${SOFT_Q[tv] ? `&${SOFT_Q[tv]}` : ''}`, TERRAIN_Q[tv], EXTRA].filter(Boolean).join('&');
  await p.goto(`http://127.0.0.1:${srv.address().port}/?${q}`);
  await p.waitForFunction(() => window.__pilot, null, { timeout: 180000 });
  if (!REAL) await ev(async () => { (await import('/src/render/gpu/context.js')).setWarmLimitsForTest(36e5, 9e5, 36e5); }); // (SwiftShader's warm-up is slow on a busy machine: its watchdog's limits raised, as the golden run does; the frame watchdog's: the server below)
  await p.waitForFunction((s) => window.__pilot.session && window.__pilot.session.systemId === s, SYSTEM, { timeout: 180000 });
  await sleep(2500);
  await p.waitForFunction(() => window.__pilot.dev && window.__pilot.dev.frameOn(), null, { timeout: 240000 }).catch(() => console.log('the card frame did not come on'));
  // the ship down on a dry sunlit site with some relief (the golden run's choice of site), the Beetle out by the game's own lift
  if (!(await ev(() => window.__pilot.dev.frameOn()))) throw new Error('the card frame did not come on (crashed GPU process?)');
  const off = await ev(async () => { const C = await import('/src/render/gpu/context.js'); return ['sea', 'ground', 'models', 'ocean', 'sea clouds', 'sky', 'terrain'].filter((f) => C.gpuFeatureOn && !C.gpuFeatureOn(f)); }).catch(() => []);
  if (off.length) console.log(`${tv}: WARNING: the warm-up left these passes on the processor: ${off.join(', ')}`);
  const site = await ev(async ([BODY]) => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), G = await import('/src/flight/geo.js'), T = await import('/src/vehicles/trailglass.js'), V = W.v3;
    await T.loadBeetle();
    const pl = window.__pilot, s = pl.session, sh = s.ship, body = s.scene.byId[BODY];
    s.noEncounters = true;
    const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
    const flatEnough = (n, lim) => {
      if (W.wetAt(body, n)) return false;
      const h0 = W.relief(body, n), east = V.norm(V.cross(body.basis ? body.basis[2] : [0, 0, 1], n)), north = V.cross(n, east);
      for (const [d, l] of [[0.06, lim], [0.15, lim * 2]]) for (let a = 0; a < 8; a++) { const t = V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(north, Math.sin(a * 0.785))), q = V.norm(V.add(n, V.mul(t, d / body.R))); if (W.wetAt(body, q) || Math.abs(W.relief(body, q) - h0) > l) return false; }
      // (and dry for 1.5 km round, with some rise and fall in it: the drive's ground)
      let lo = h0, hi = h0;
      for (const d of [0.5, 1, 1.5]) for (let a = 0; a < 8; a++) { const t = V.add(V.mul(east, Math.cos(a * 0.785)), V.mul(north, Math.sin(a * 0.785))), q = V.norm(V.add(n, V.mul(t, d / body.R))); if (W.wetAt(body, q)) return false; const h = W.relief(body, q); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      return hi - lo > 0.012;
    };
    let at = null;
    for (const lim of [0.004, 0.008]) { for (const lat of [0.6, 0.5, 0.7, 0.4, 0.3, 0.2, 0.1, -0.1, -0.3, -0.5]) { for (let k = 0; k < 720 && !at; k++) { const n = W.atLatLon(body, lat, (k / 720) * 2 * Math.PI); if (Math.abs(V.dot(n, Lb) - 0.62) > 0.1) continue; if (W.relief(body, n) > 0.05 && W.relief(body, n) < 2 && flatEnough(n, lim)) at = n; } if (at) break; } if (at) break; }
    if (!at) return null;
    pl.devOcean({ mode: 'ground' });
    const east = V.norm(V.cross(body.basis[2], at)), head = V.norm(V.cross(at, east));
    sh.fr = { kind: 'spin', id: body.id }; sh.gear = true; C.placeOnGround(s.scene, sh, body.id, at, head); sh.v = [0, 0, 0]; sh.mode = 'landed';
    window.__driveSpeed = () => { const r = s.rover; return r ? Math.abs(r.speedRover || 0) * 1000 : 0; };
    const ll = G.latLonOfDir(body, at);
    return { lat: ll.lat, lon: ll.lon, h: W.relief(body, at), version: body.terrainVersion || 1 };
  }, [BODY]);
  if (!site) { console.log(`${tv}: no dry site found on ${BODY}`); await ctx.close(); return null; }
  if (VERBOSE) console.log(`${tv}: ship down at ${site.lat.toFixed(3)} ${site.lon.toFixed(3)}`);
  await sleep(3000);
  await ev(() => window.__pilot.dev.boardRover());
  if (VERBOSE) console.log(`${tv}: the Beetle asked for`);
  await p.waitForFunction(() => window.__pilot.flying === 'rover', null, { timeout: 120000 }).catch(() => { throw new Error('the Beetle did not come out (the card frame crashed?)'); });
  await sleep(4000);
  // the system's worlds made ready first (world-prep.js prepTick until nothing is pending), as a session that flew down from orbit has them: else the far worlds' maps are made in the
  // legs' frames, a start-up cost and not the drive's
  const prep = await ev(async () => {
    const WP = await import('/src/flight/world-prep.js'), C = await import('/src/flight/craft.js'), s = window.__pilot.session, t0 = performance.now();
    let r = null, n = 0;
    let best = Infinity, still = 0;
    // (prepTick makes one plain world's map a call, a slice of it: many calls a slice of the page's time, the page let breathe between)
    do { const t1 = performance.now(); do { r = WP.prepTick(s.scene, C.toWorld(s.scene, s.rover.fr, s.rover.p), 0, { budgetMs: 60 }); n++; } while (r.pending && performance.now() - t1 < 250); if (r.pending < best) { best = r.pending; still = 0; } else still++; await new Promise((ok) => setTimeout(ok, 0)); } while (r.pending && still < 60 && performance.now() - t0 < 90000);
    return { ms: Math.round(performance.now() - t0), ticks: n, pending: r.pending };
  });
  if (VERBOSE || prep.pending) console.log(`${tv}: worlds made ready in ${prep.ms} ms (${prep.ticks} slices${prep.pending ? `, ${prep.pending} jobs still pending` : ''})`);
  // the section timer on the game's own context, round the frame's parts (drive-profile-parts.mjs: the methods wrapped, by part)
  const avail = await ev(async () => {
    const { createSectionTimer } = await import('/src/bench/section-timer.js'), { gpuDevice } = await import('/src/render/gpu/context.js'), P = await import('/tools/drive-profile-parts.mjs');
    const dev = gpuDevice(), T = createSectionTimer({ gl: dev && dev.gl, now: () => performance.now() - window.__wait }); // (the parts' processor times less the calls that wait on the card: that wait is its own column)
    const done = await P.wrapParts(T, window.__pilot);
    window.__drive.timer = T; window.__drive.on = true;
    return { card: T.available, wrapped: done };
  });
  console.log(`${tv}: terrain version ${site.version}, site ${site.lat.toFixed(3)} ${site.lon.toFixed(3)} (${(site.h * 1000).toFixed(0)} m), card times ${avail.card ? 'on' : 'unavailable (no timer queries: SwiftShader)'}; parts wrapped: ${avail.wrapped.length}`);
  // the drive: W and A/D held as a driver's hands would, from Node every 100 ms
  const held = new Set();
  const hold = async (keys) => { const want = new Set(keys); for (const k of [...held]) if (!want.has(k)) { await p.keyboard.up(k); held.delete(k); } for (const k of want) if (!held.has(k)) { await p.keyboard.down(k); held.add(k); } };
  const look = () => ev(async () => {
    const W = await import('/src/flight/world3d.js'), V = W.v3, s = window.__pilot.session, r = s.rover, body = s.scene.byId[r.fr.id], n = V.norm(r.p);
    const east = V.norm(V.cross(body.basis[2], n)), north = V.cross(n, east), f = V.sub(r.f, V.mul(n, V.dot(r.f, n)));
    return { head: Math.atan2(V.dot(f, east), V.dot(f, north)), speed: Math.abs(r.speedRover || 0) * 1000 };
  });
  const st0 = await look();
  const base = st0.head, t00 = Date.now();
  let stuck = 0, backUntil = 0, backSide = 'a', detours = 0, biasUntil = 0, bias = 0;
  const drive = async (ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const s = await look(), now = Date.now();
      if (now < backUntil) { await hold(['s', backSide]); await sleep(100); continue; }
      if (s.speed < 0.4) { stuck = stuck || now; } else stuck = 0;
      if (stuck && now - stuck > 2500) { detours++; backSide = detours % 2 ? 'a' : 'd'; backUntil = now + 2500; biasUntil = now + 9000; bias = backSide === 'a' ? 1 : -1; stuck = 0; continue; }
      const want = base + 0.7 * Math.sin(((now - t00) / 14000) * 2 * Math.PI) + (now < biasUntil ? bias : 0); // (after backing off a boulder: round it, the way it backed)
      let err = want - s.head; err = Math.atan2(Math.sin(err), Math.cos(err));
      const keys = [];
      if (err > 0.06) keys.push('d'); else if (err < -0.06) keys.push('a');
      if (s.speed < 14) keys.push('w');
      await hold(keys);
      await sleep(100);
    }
  };
  const threadMs = async (cdp) => { const { metrics } = await cdp.send('Performance.getMetrics'); const m = metrics.find((x) => x.name === 'ThreadTime'); return m ? m.value * 1000 : 0; };
  if (INSPECT) for (let k = 0; k < 3; k++) { await sleep(1500); console.log(`${tv} inspect:`, JSON.stringify(await ev((x) => (0, eval)(x), INSPECT).catch((e) => String(e.message))).slice(0, 3000)); }
  const perf = await ctx.newCDPSession(p); await perf.send('Performance.enable');
  const legs = [];
  for (const view of VIEWS) {
    await ev((v) => window.__pilot.dev.setView('rover', v === 'cab' ? 'cockpit' : 'chase'), view);
    await drive(WARM * 1000);
    if (GLCALLS) await ev(() => { for (const k of Object.keys(window.__glt)) delete window.__glt[k]; });
    const i0 = await ev(() => window.__drive.frames.length), th0 = await threadMs(perf), d0 = detours;
    let cdp = null;
    if (PROFILE) { cdp = await ctx.newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
    await drive(SECONDS * 1000);
    let prof = null;
    if (cdp) { prof = (await cdp.send('Profiler.stop')).profile; fs.mkdirSync(PROFILE, { recursive: true }); fs.writeFileSync(path.join(PROFILE, `drive-${tv}-${view}.cpuprofile`), JSON.stringify(prof)); }
    const th1 = await threadMs(perf);
    await sleep(500); // (the last frames' card queries come in)
    const got = await ev((i0) => { const D = window.__drive, fr = D.frames.slice(i0), tags = new Set(fr.map((f) => f.tag)); return { fr, card: D.card.filter((c) => tags.has(c.tag)) }; }, i0);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `drive-${tv}-${view}.png`) }); }
    const L = legReport(tv, view, got, (th1 - th0), detours - d0, prof);
    if (GLCALLS) { L.glcalls = await ev(() => { const T = window.__glt, out = Object.entries(T).sort((a, b) => b[1][0] - a[1][0]).slice(0, 16).map(([k, v]) => [k, Math.round(v[0]), v[1]]); for (const k of Object.keys(T)) delete T[k]; return out; }); }
    legs.push(L);
  }
  await hold([]);
  const sum = await ev(() => window.__drive.timer.notes);
  await ctx.close();
  return { tv, site, card: avail.card, notes: sum, legs, errors };
}

const q = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const r1 = (x) => Math.round(x * 100) / 100;
function legReport(tv, view, { fr, card }, threadTotal, detours, prof) {
  const frames = fr.slice(2), gaps = frames.map((f) => f.gap).filter((g) => g > 0), js = frames.map((f) => f.js);
  const cpu = summarize(frames.map((f) => f.cpu)), cardS = summarize(card.map((c) => c.card)), cardTot = card.map((c) => c.total);
  const out = { terrain: tv, view, frames: frames.length, speedMean: r1(frames.reduce((s, f) => s + f.speed, 0) / Math.max(1, frames.length)), detours,
    gap: { median: r1(q(gaps, 0.5)), p95: r1(q(gaps, 0.95)) }, js: { median: r1(q(js, 0.5)), mean: r1(js.reduce((s, x) => s + x, 0) / Math.max(1, js.length)), p95: r1(q(js, 0.95)), over8: js.filter((x) => x > 8).length },
    thread: r1(threadTotal / Math.max(1, frames.length)), wait: r1(frames.reduce((s, f) => s + f.wait, 0) / Math.max(1, frames.length)), readbacks: frames.reduce((s, f) => s + Math.max(0, f.readPixels), 0), cardFrames: frames.filter((f) => f.card).length, syncFrames: frames.filter((f) => f.syncs > 0).length,
    card: card.length ? { frames: card.length, median: r1(q(cardTot, 0.5)), p95: r1(q(cardTot, 0.95)) } : null, parts: {}, profile: null };
  for (const k of new Set([...Object.keys(cpu), ...Object.keys(cardS)])) out.parts[k] = { cpu: cpu[k] ? r1(cpu[k].mean) : 0, cpuP95: cpu[k] ? r1(cpu[k].p95) : 0, card: cardS[k] ? r1(cardS[k].mean) : null, cardP95: cardS[k] ? r1(cardS[k].p95) : null };
  if (prof) out.profile = rankProfile(prof);
  return out;
}
function printLeg(L) {
  console.log(`\n${L.terrain} ${L.view}: ${L.frames} frames at ${L.speedMean} m/s (${L.detours} detours)  frame gap median ${L.gap.median} p95 ${L.gap.p95} ms  JS median ${L.js.median} mean ${L.js.mean} p95 ${L.js.p95} (over 8 ms: ${L.js.over8})  thread ${L.thread} ms/frame  waiting on the card ${L.wait} ms/frame  readbacks ${L.readbacks}${L.cardFrames < L.frames ? `  WARNING: only ${L.cardFrames} of the frames were the card's (the rest the processor's: not this profile's numbers)` : ''}${L.syncFrames ? `  frames brought back to the processor ${L.syncFrames}` : ''}${L.card ? `  card median ${L.card.median} p95 ${L.card.p95} ms (${L.card.frames} frames timed)` : '  card: no timer queries'}`);
  console.log(`  ${'part'.padEnd(12)} ${'cpu mean'.padStart(9)} ${'cpu p95'.padStart(8)} ${'card mean'.padStart(10)} ${'card p95'.padStart(9)}`);
  for (const [k, v] of Object.entries(L.parts).sort((a, b) => (b[1].cpu + (b[1].card || 0)) - (a[1].cpu + (a[1].card || 0)))) console.log(`  ${k.padEnd(12)} ${v.cpu.toFixed(2).padStart(9)} ${v.cpuP95.toFixed(2).padStart(8)} ${v.card == null ? '-'.padStart(10) : v.card.toFixed(2).padStart(10)} ${v.cardP95 == null ? '-'.padStart(9) : v.cardP95.toFixed(2).padStart(9)}`);
  if (L.glcalls) console.log(`  GL calls by time over the leg (ms, calls): ${L.glcalls.map(([k, ms, n]) => `${k} ${ms} (${n})`).join(', ')}`);
  if (L.profile) {
    console.log(`  profile (self time in the game's frame, ${L.profile.totalMs} ms over the leg; by part, then the top functions):`);
    for (const [k, v] of L.profile.parts.slice(0, 14)) console.log(`    ${k.padEnd(16)} ${v.ms.toFixed(0).padStart(6)} ms ${(v.share * 100).toFixed(1).padStart(5)}%   ${v.top.slice(0, 3).map(([n, ms]) => `${n} ${ms.toFixed(0)}`).join(', ')}`);
  }
}

const meta = { when: new Date().toISOString().slice(0, 10), machine: `${os.cpus()[0] ? os.cpus()[0].model : 'cpu'} x${os.cpus().length}, ${os.platform()}`, card: REAL ? `real card (Chrome, ANGLE ${process.env.SW_ANGLE || 'gl'})` : 'SwiftShader (software: the card draws on the processor\'s cores)', viewport: VP.join('x'), scale: SCALE, preset: PRESET, seconds: SECONDS, world: `${SYSTEM} ${BODY}` };
console.log(`drive profile: ${meta.card}, ${meta.viewport} at render scale ${SCALE}, ${PRESET}, ${SECONDS} s a leg, ${meta.world}`);
const runs = [];
try {
  for (const tv of TERRAINS) {
    let r = null;
    // (a page lost under the run (a busy machine's memory) is run again, once)
    try { r = await runTerrain(tv); } catch (e) { if (!/crash|closed|card frame|Beetle did not|Target/i.test(String(e && e.message))) throw e; console.log(`${tv}: the page crashed (${String(e.message).split('\n')[0]}); once more`); await liveCtx.close().catch(() => {}); try { r = await runTerrain(tv); } catch (e2) { console.log(`${tv}: the page crashed again (${String(e2.message).split('\n')[0]}): skipped`); await liveCtx.close().catch(() => {}); } }
    if (r) { runs.push(r); for (const L of r.legs) printLeg(L); if (r.errors.length) console.log(`  page errors: ${r.errors.length}`); } }
} finally { await browser.close(); srv.close(); }
if (JSON_OUT) { fs.mkdirSync(path.dirname(path.resolve(JSON_OUT)), { recursive: true }); fs.writeFileSync(JSON_OUT, JSON.stringify({ meta, runs }, null, 1)); console.log(`\n${JSON_OUT}`); }
