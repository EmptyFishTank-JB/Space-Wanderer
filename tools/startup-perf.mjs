// How long the game takes to start, phase by phase, and what the long tasks of each phase are.
//
//   launch   navigation start -> first paint -> every module run (sw:main) -> data in (sw:data) -> the sim caught up (sw:sim) -> the passes mounted and the
//            renderer started (sw:mounted, sw:started) -> the first frame -> the menu interactive (the menu up, the loading screen gone, a frame drawn after)
//   flight   CONTINUE picked on the menu (the game's own key) -> in flight with a stable frame (the first run of --stable frames none over 1.6x their median)
//   jump     a jump to a settled system 7 to 15 ly off (pilot.continuum.go: the tunnel, the destination staged in it, the switch) -> the switch -> stable
// Each phase: its wall time, its frames (median, p90, p99, worst, over 16.7 ms), its long tasks (the browser's longtask entries, > 50 ms) biggest first, and with
// --profile each long task's hot functions (the DevTools sampling profiler over the whole run, its samples put on the page's clock by the navigation's start).
//
//   node tools/startup-perf.mjs [--realgpu] [--electron] [--gpu|--cpu] [--runs 2] [--warm] [--no-jump] [--no-flight] [--profile] [--stable 20]
//                               [--root <checkout>] [--query 'a=1&b=2'] [--json out.json] [--top 6] [--away DAYS]
//   --realgpu   the machine's Chrome on its real card (tools/browser-launch.mjs: SW_BROWSER, SW_ANGLE)
//   --electron  the desktop shell (electron/main.js through Playwright's _electron; needs `cd electron && npm install`), its app:// protocol and its own flags
//   --gpu       on SwiftShader: the card's path (?renderer=gpu&gpureal=1; its shader warm-up is SwiftShader's, minutes). Default: what the game picks itself
//   --cpu       the processor's path (?renderer=cpu)
//   --runs N    N starts; the first is cold (no HTTP cache, no V8 code cache, no save), the others warm (--warm: the files served cacheable, as a web host or
//               the installed app serves them, so the browser keeps their compiled code), the save the first made kept
//   --root      another checkout served (a worktree of main: the before numbers)
//   --away DAYS the later runs (--runs 2 or more) find the save DAYS old: the start catches the ship's life up (on a job worker beside the loading screen; ?jobs=0 on the main thread first)
// Every run is under ~8 minutes on SwiftShader with the default renderer; on SwiftShader the frame times are the software card's.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { arrivalProbe, quantile, profileWindow } from './arrival-lib.mjs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(opt('--root', HERE));
const REAL = realGpu(args), ELECTRON = flag('--electron'), PROFILE = flag('--profile'), RUNS = Number(opt('--runs', 1)), WARM = flag('--warm') || RUNS > 1;
const TRACE = flag('--trace');
const JUMP = !flag('--no-jump'), FLIGHT = !flag('--no-flight'), STABLE = Number(opt('--stable', 20)), TOP = Number(opt('--top', 6)), JSON_OUT = opt('--json', '');
const RENDER = flag('--cpu') ? '&renderer=cpu' : flag('--gpu') ? `&renderer=gpu${REAL ? '' : '&gpureal=1'}` : '';
const QUERY = opt('--query', '');
const AWAY = Number(opt('--away', 0)); // (--away DAYS: the later runs find the save DAYS old, so the start catches the ship's life up: src/sim/catchup.js, on a job worker or here)
const TIMEOUT = Number(opt('--timeout', 420)) * 1000;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg' };
const r1 = (x) => (x == null ? null : +x.toFixed(1));

/** The frames' numbers: median, p90, p99, worst, over 16.7 ms. */
export function frameStats(ms) {
  if (!ms.length) return { frames: 0 };
  return { frames: ms.length, median: r1(quantile(ms, 0.5)), p90: r1(quantile(ms, 0.9)), p99: r1(quantile(ms, 0.99)), worst: r1(Math.max(...ms)), over16: ms.filter((x) => x > 16.7).length, over33: ms.filter((x) => x > 33.4).length };
}

/** The index of the first frame that starts a stable run: n frames in a row none over 1.6x the run's median (nor over its median plus 50 ms). -1 if none. */
export function stableFrom(ms, n = 20) {
  for (let i = 0; i + n <= ms.length; i++) {
    const w = ms.slice(i, i + n), m = quantile(w, 0.5), cap = Math.min(m * 1.6, m + 50);
    if (w.every((x) => x <= Math.max(cap, 4))) return i;
  }
  return -1;
}

// ── the files, served as a local web host would: no-store when cold; with --warm, cacheable with an ETag (the browser's code cache keeps what it compiled) ──
let srv = null, base = '';
if (!ELECTRON) {
  srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      const h = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' };
      if (WARM) {
        const tag = `"${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16)}"`;
        h.etag = tag; h['cache-control'] = 'max-age=3600';
        if (req.headers['if-none-match'] === tag) { res.writeHead(304, h); return res.end(); }
      } else h['cache-control'] = 'no-store';
      res.writeHead(200, h); res.end(buf);
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${srv.address().port}`;
}

/** In the page before the game: the long tasks, and the moments the tool waits for, found at the end of the frame they happen in (window.__sp). */
function startupProbe() {
  if (window.__sp) return;
  const S = (window.__sp = { lt: [], at: {} });
  try { performance.setResourceTimingBufferSize(20000); } catch { /* fine */ }
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) S.lt.push({ at: e.startTime, ms: e.duration }); }).observe({ type: 'longtask', buffered: true }); } catch { /* no long tasks here */ }
  const A = window.__arr;
  A.phase = () => {
    const t = window.terrarium, pl = t && t.renderer && t.renderer.pilot, L = window.__loading, now = performance.now();
    if (!S.at.frame1) S.at.frame1 = now;
    const loading = !!(L && L.shown), menu = !!(pl && pl.menuShown), s = pl && pl.session;
    if (!S.at.menu && t && !loading && (menu || !pl)) { S.at.menu = now; try { performance.mark('sp:menu'); } catch { /* fine */ } }
    if (S.at.continued && !S.at.flying && !menu) S.at.flying = now;
    return `${loading ? 'L' : ''}${menu ? 'M' : ''}|${s ? s.systemId : '-'}|${s && s.jump ? s.jump.phase : '-'}`;
  };
}

let USER = null; // (the desktop shell's user data folder: one for all the runs, so the second start finds the first's caches, as a player's does)
async function launch() {
  if (ELECTRON) {
    const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs';
    const { _electron } = await import(at.startsWith('/') || /^[A-Za-z]:/.test(at) ? pathToFileURL(at).href : at);
    const exe = createRequire(path.join(HERE, 'electron', 'package.json'))('electron'); // (the binary's path: this checkout's electron/node_modules)
    USER ||= fs.mkdtempSync(path.join(os.tmpdir(), 'sw-startup-'));
    const app = await _electron.launch({ executablePath: exe, args: [path.join(ROOT, 'electron'), `--user-data-dir=${USER}`, ...(REAL ? [] : ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])], cwd: path.join(ROOT, 'electron'), env: { ...process.env, SW_GAME_ROOT: ROOT, SW_HOLD_LOAD: '1' } });
    await app.context().addInitScript(arrivalProbe); await app.context().addInitScript(startupProbe);
    return { app };
  }
  const chromium = await loadChromium();
  return { browser: await chromium.launch(launchOptions(REAL)) };
}

const L0 = await launch().catch((e) => { console.log(`skipped: ${e.message.split('\n')[0]}`); process.exit(0); });
let ctx = null, cdp = null;
if (!ELECTRON) {
  ctx = await L0.browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { if (sessionStorage.getItem('spCleared')) return; sessionStorage.setItem('spCleared', '1'); localStorage.clear(); localStorage.setItem('space-wanderer.uiSize', '1'); } catch { /* fine */ } });
  await ctx.addInitScript(arrivalProbe); await ctx.addInitScript(startupProbe);
  // (--away: before the page's own code, the save's clock moved back; done as the next page loads, since the page going away saves first)
  await ctx.addInitScript(() => { try { const d = +sessionStorage.getItem('spAway'); if (!d) return; sessionStorage.removeItem('spAway'); for (const k of ['deep-space-terrarium.snapshot', 'deep-space-terrarium.snapshot.prev']) { const t = localStorage.getItem(k); if (!t) continue; const o = JSON.parse(t); if (o.state && o.state.wallMs != null) o.state.wallMs -= d * 864e5; if (o.savedAtMs != null) o.savedAtMs -= d * 864e5; localStorage.setItem(k, JSON.stringify(o)); } } catch { /* fine */ } });
}

async function pageOf(run) {
  if (ELECTRON) {
    if (run > 0) { await L0.app.close(); Object.assign(L0, await launch()); } // (a new start of the shell, its user data folder kept)
    const p = await L0.app.firstWindow();
    await p.waitForTimeout(300);
    const t = Date.now();
    await p.goto('app://game/index.html'); // (the shell held its load: SW_HOLD_LOAD; an older checkout's shell loads it itself, and this is a second load)
    L0.goneMs = Date.now() - t;
    return p;
  }
  const p = run === 0 ? await ctx.newPage() : ctx.pages()[0];
  return p;
}

async function oneRun(run) {
  const p = await pageOf(run);
  p.on('pageerror', (e) => console.log('page error:', e.message));
  if (PROFILE) { cdp = await p.context().newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Performance.enable'); }
  const url = ELECTRON ? null : `${base}/?${RENDER.slice(1)}${QUERY ? `&${QUERY}` : ''}`;
  const tWall = Date.now();
  if (PROFILE) await cdp.send('Profiler.start');
  let tracer = null;
  const CATS = ['toplevel', 'v8', 'disabled-by-default-v8.compile', 'blink.user_timing', '__metadata'];
  if (TRACE && ELECTRON) { tracer = { electron: true }; await L0.app.evaluate(({ contentTracing }, cats) => contentTracing.startRecording({ included_categories: cats, record_mode: 'record-until-full', trace_buffer_size_in_kb: 400000 }), CATS); } // (the whole shell: the page's own session drops when its process is swapped)
  else if (TRACE) { // (the renderer's thread CPU time: what the launch costs the processor whatever else the machine runs)
    tracer = { cdp: await p.context().newCDPSession(p), events: [] };
    tracer.cdp.on('Tracing.dataCollected', (e) => { for (const x of e.value) tracer.events.push(x); });
    await tracer.cdp.send('Tracing.start', { categories: CATS.join(','), transferMode: 'ReportEvents' });
  }
  if (ELECTRON) { /* the shell loads its own page */ } else if (run === 0) await p.goto(url); else { if (AWAY) await p.evaluate((d) => sessionStorage.setItem('spAway', String(d)), AWAY); await p.reload(); }
  const out = { run, cold: run === 0, phases: {} };
  // launch -> menu interactive
  await p.waitForFunction(() => window.__sp && window.__sp.at.menu, null, { timeout: TIMEOUT, polling: 100 });
  await p.waitForTimeout(1500);
  const boot = await p.evaluate(() => {
    const m = Object.fromEntries(performance.getEntriesByType('mark').filter((e) => e.name.startsWith('sw:')).map((e) => [e.name, e.startTime]));
    const paint = Object.fromEntries(performance.getEntriesByType('paint').map((e) => [e.name, e.startTime]));
    const nav = performance.getEntriesByType('navigation')[0] || {};
    const res = performance.getEntriesByType('resource'), js = res.filter((r) => /\.m?js(\?|$)/.test(r.name));
    const L = window.__loading, rep = L && L.report ? L.report() : null;
    return { marks: m, paint, nav: { responseEnd: nav.responseEnd, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd }, resources: res.length, jsFiles: js.length, jsKB: Math.round(js.reduce((a, r) => a + (r.decodedBodySize || 0), 0) / 1024), lastJs: Math.max(0, ...js.map((r) => r.responseEnd)), bigJs: js.filter((r) => r.responseEnd < (window.__sp.at.menu || 1e12)).sort((a, b) => b.decodedBodySize - a.decodedBodySize).slice(0, 12).map((r) => `${Math.round(r.decodedBodySize / 1024)}KB ${r.name.replace(/^.*?\/src\//, 'src/')} @${Math.round(r.startTime)}`), jsBeforeMenu: js.filter((r) => r.responseEnd < (window.__sp.at.menu || 1e12)).length, at: window.__sp.at, loading: rep && { shownMs: rep.shownMs, finishedMs: rep.finishedMs, items: (rep.items || []).map((x) => `${x.id}:${x.ms}`).join(' ') } };
  });
  const B = { firstPaint: r1(boot.paint['first-paint']), lastModuleFetched: r1(boot.lastJs), modulesRun: r1(boot.marks['sw:main']), data: r1(boot.marks['sw:data']), simCaughtUp: r1(boot.marks['sw:sim']), mounted: r1(boot.marks['sw:mounted']), started: r1(boot.marks['sw:started']), firstFrame: r1(boot.at.frame1), menuInteractive: r1(boot.at.menu) };
  if (tracer) {
    if (tracer.electron) { const f = await L0.app.evaluate(({ contentTracing }) => contentTracing.stopRecording()); const j = JSON.parse(fs.readFileSync(f, 'utf8')); tracer.events = j.traceEvents || j; fs.rmSync(f, { force: true }); }
    else { const done = new Promise((ok) => tracer.cdp.once('Tracing.tracingComplete', ok)); await tracer.cdp.send('Tracing.end'); await done; }
    out.cpu = traceCpu(tracer.events);
    if (!ELECTRON && run > 0 && out.cpu.steps) { // (a reload keeps the renderer: its CPU clock counts the earlier load too, so only the steps between marks hold)
      for (const k of Object.keys(out.cpu.steps)) if (k.startsWith('thread start')) delete out.cpu.steps[k];
      out.cpu.mainCpuMs = +Object.values(out.cpu.steps).reduce((a, b) => a + b, 0).toFixed(1); out.cpu.note = 'from sw:main on (a reload: the renderer is the earlier one)';
    }
    if (JSON_OUT && process.env.SP_DUMP_TRACE) fs.writeFileSync(JSON_OUT.replace(/\.json$/, '') + `-run${run}.trace.json`, JSON.stringify(tracer.events));
  }
  const lt = await p.evaluate((t1) => window.__sp.lt.filter((x) => x.at < t1), boot.at.menu);
  out.phases.launch = { ms: B.menuInteractive, steps: B, files: { all: boot.resources, js: boot.jsFiles, jsKB: boot.jsKB, jsBeforeMenu: boot.jsBeforeMenu, biggest: boot.bigJs }, loading: boot.loading,
    longTaskMs: r1(lt.reduce((a, x) => a + x.ms, 0)), longTasks: lt.sort((a, b) => b.ms - a.ms).slice(0, TOP).map((x) => ({ at: r1(x.at), ms: r1(x.ms), atPage: x.at })) };
  // menu -> flying, stable
  if (FLIGHT) {
    await p.evaluate(() => { window.__sp.at.continued = performance.now(); const pl = window.terrarium.renderer.pilot; if (pl && pl.menuShown) pl.menuKey('Enter'); });
    await p.waitForFunction(() => window.__sp.at.flying, null, { timeout: 60000, polling: 100 }).catch(() => {});
    await settle(p, 'continued');
    const at = await p.evaluate(() => window.__sp.at);
    out.phases.flight = await phaseOf(p, at.continued, `menu: CONTINUE -> stable`);
  }
  if (JUMP) out.phases.jump = await jumpPhase(p);
  if (PROFILE) {
    const { profile } = await cdp.send('Profiler.stop');
    const offset = profile.startTime / 1000 - (await navStart(p)).delta;
    if (JSON_OUT) fs.writeFileSync(JSON_OUT.replace(/\.json$/, '') + `-run${run}.cpuprofile`, JSON.stringify({ ...profile, pageOffsetMs: offset })); // (opens in DevTools' Performance panel)
    const hot = (t) => { t.hot = profileWindow(profile, offset, t.atPage, t.atPage + t.ms, 5).self.filter((x) => x.ms >= 5).map((x) => `${x.ms} ${x.fn}`); };
    for (const ph of Object.values(out.phases)) { for (const t of ph.longTasks || []) hot(t); for (const t of (ph.tunnel && ph.tunnel.longTasks) || []) hot(t); }
    out.phases.launch.hot = profileWindow(profile, offset, 0, out.phases.launch.ms, 16).self.map((x) => `${x.ms} ${x.fn}`); // (the whole launch: self time by function)
  }
  out.wallS = r1((Date.now() - tWall) / 1000);
  return out;
}

/**
 * A trace's numbers for the launch: the renderer main thread's CPU time (thread time of its top-level tasks) from the navigation to the menu and between the
 * boot marks, V8's compile CPU time, and the scripts compiled vs. taken from the code cache. mainAt: the page time of the sw:main mark (to put the trace on the page's clock).
 */
export function traceCpu(events) {
  const marks = new Map(events.filter((e) => e.cat === 'blink.user_timing' && /^s[wp]:/.test(e.name) && e.tts != null).map((e) => [e.name, e]));
  const any = marks.values().next().value;
  if (!any) return { note: 'no boot marks in the trace' };
  const pid = any.pid, tid = any.tid;
  const r = (x) => +x.toFixed(1);
  // (a mark's tts is the page's main thread's own CPU clock since the thread started: the page's renderer is a new one for the load, so at the first mark it is the
  // CPU spent loading and running the modules, and between two marks the CPU between them, whatever else the machine runs)
  const order = ['sw:main', 'sw:data', 'sw:sim', 'sw:mounted', 'sw:started', 'sp:menu'], names = { 'sw:main': 'navigation -> modules run', 'sw:data': '-> data', 'sw:sim': '-> sim caught up', 'sw:mounted': '-> mounted', 'sw:started': '-> renderer started', 'sp:menu': '-> menu' };
  const steps = {};
  let prev = null;
  for (const k of order) { const e = marks.get(k); if (!e) continue; steps[prev ? names[k] : `thread start -> ${k}`] = r((e.tts - (prev ? prev.tts : 0)) / 1000); prev = e; }
  const end = marks.get('sp:menu') || prev;
  const main = events.filter((e) => e.pid === pid && e.tid === tid && e.ph === 'X' && e.tdur != null && e.ts <= end.ts);
  const comp = main.filter((e) => /^v8\.(compile|compileModule)$/.test(e.name));
  const bgCompile = events.filter((e) => e.pid === pid && /^V8\.(CompileStreamedModule|CompileCodeBackground)$/.test(e.name) && e.ts <= end.ts && e.tdur != null).reduce((n, e) => n + e.tdur / 1000, 0);
  const consumed = events.filter((e) => e.pid === pid && e.args && e.args.data && e.args.data.consumedCacheSize > 0 && e.ts <= end.ts).length;
  const produced = events.filter((e) => e.pid === pid && /^v8\.produce(Module)?Cache$/.test(e.name)).length;
  return { mainCpuMs: r(end.tts / 1000), steps, compileCpuMs: r(comp.reduce((n, e) => n + e.tdur / 1000, 0)), bgCompileCpuMs: r(bgCompile), compiled: comp.length, fromCache: consumed, cacheProduced: produced, complete: marks.has('sw:main') };
}

/** The page clock's time of the profiler's start: the profile's times are the browser's monotonic clock in µs, the page's are ms from its navigation's start. */
async function navStart(p) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
  const pageNow = await p.evaluate(() => performance.now());
  // (Timestamp: now on the monotonic clock in s; the page's now on its own clock: the difference is the offset between them)
  return { delta: m.Timestamp * 1000 - pageNow };
}

/** Waits until the frames after the page's moment `key` are stable (or 90 s). */
async function settle(p, key) {
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    const ok = await p.evaluate(({ key, n }) => {
      const t = window.__sp.at[key], ms = window.__arr.frames.filter((f) => f.at >= t).map((f) => f.ms);
      for (let i = 0; i + n <= ms.length; i++) { const w = ms.slice(i, i + n).sort((a, b) => a - b), m = w[n >> 1], cap = Math.min(m * 1.6, m + 50); if (w[n - 1] <= Math.max(cap, 4)) return true; }
      return false;
    }, { key, n: STABLE });
    if (ok) break;
    await p.waitForTimeout(500);
  }
  await p.waitForTimeout(300);
}

/** A phase's numbers from the page moment t0: the time to the first stable run, the frames until then (and the stable run), its long tasks. */
async function phaseOf(p, t0, what, t1 = Infinity) {
  const { frames, lt } = await p.evaluate(({ t0, t1 }) => ({ frames: window.__arr.frames.filter((f) => f.at >= t0 && f.at < t1).map((f) => ({ at: f.at, ms: f.ms })), lt: window.__sp.lt.filter((x) => x.at >= t0 - 1 && x.at < t1) }), { t0, t1 });
  const ms = frames.map((f) => f.ms), i = stableFrom(ms, STABLE);
  const until = i >= 0 ? frames[i].at : null;
  const before = i >= 0 ? ms.slice(0, i) : ms;
  return {
    what, ms: until == null ? null : r1(until - t0), settledFrames: i, framesBefore: frameStats(before), stable: i >= 0 ? frameStats(ms.slice(i, i + STABLE)) : null,
    longTasks: lt.filter((x) => until == null || x.at < until).sort((a, b) => b.ms - a.ms).slice(0, TOP).map((x) => ({ at: r1(x.at - t0), ms: r1(x.ms), atPage: x.at })),
    longTaskMs: r1(lt.filter((x) => until == null || x.at < until).reduce((a, x) => a + x.ms, 0)),
  };
}

async function jumpPhase(p) {
  const to = await p.evaluate(async () => {
    const P = window.terrarium.renderer.pilot; if (!P || !P.session) return null;
    if (P.flying !== 'ship') P.takeHelm();
    const S = P.session; S.comms.length = 0; S.noEncounters = true;
    const G = await import('/src/space/galaxy.js'), Pt = await import('/src/space/ports.js'), here = S.scene.sys.pos;
    const data = window.terrarium.data.space;
    const ns = G.neighbors(S.seed, here, 15, data).filter((n) => { const d = Math.hypot(...n.pos.map((v, i) => v - here[i])); return d > 7 && n.id !== S.systemId && Pt.inhabited(S.seed, n) && (!Pt.stationIn || Pt.stationIn(S.seed, n.id, data)); });
    return ns.length ? ns[0].id : null;
  }).catch((e) => { console.log('jump: no destination:', e.message); return null; });
  if (!to) return { what: 'jump', skipped: 'no settled system 7 to 15 ly off' };
  await p.waitForTimeout(1500);
  const t0 = await p.evaluate((id) => { const P = window.terrarium.renderer.pilot; P.continuum.hold(null); const t = performance.now(); window.__sp.at.jump = t; P.continuum.go(id); return t; }, to);
  await p.waitForFunction((id) => { const S = window.terrarium.renderer.pilot.session; return S.systemId === id && !S.jump; }, to, { timeout: 240000, polling: 50 }).catch(() => {});
  const sw = await p.evaluate(() => { window.__sp.at.switched = performance.now(); return window.__sp.at.switched; });
  // (the switch's moment: the first frame whose phase names the new system)
  const tSwitch = await p.evaluate(({ id, t0 }) => { const f = window.__arr.frames.find((x) => x.at >= t0 && x.phase && x.phase.split('|')[1] === id); return f ? f.at : null; }, { id: to, t0 });
  await settle(p, 'switched');
  const tunnel = await phaseOf(p, t0, 'jump: the tunnel (the destination staged in it)', tSwitch ?? sw);
  const after = await phaseOf(p, tSwitch ?? sw, 'jump: the switch -> stable');
  const stats = await p.evaluate(() => { const T = window.terrarium.renderer.pilot.lastJumpStats; return T || null; }).catch(() => null);
  return { what: 'jump', to, tunnelS: r1(((tSwitch ?? sw) - t0) / 1000), tunnel: { framesBefore: tunnel.framesBefore, longTasks: tunnel.longTasks, longTaskMs: tunnel.longTaskMs }, ms: after.ms, settledFrames: after.settledFrames, framesBefore: after.framesBefore, stable: after.stable, longTasks: after.longTasks, longTaskMs: after.longTaskMs, stats };
}

const report = { card: REAL ? 'real GPU' : 'SwiftShader (software card: frame times are its own)', shell: ELECTRON ? 'electron' : 'chrome', renderer: RENDER || 'default', root: path.relative(HERE, ROOT) || '.', runs: [] };
try {
  for (let r = 0; r < RUNS; r++) {
    const o = await oneRun(r);
    report.runs.push(o);
    console.log(JSON.stringify(o));
  }
} finally {
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(report, null, 1));
  // the summary: one line a phase a run
  for (const o of report.runs) {
    const L = o.phases.launch, s = L.steps;
    if (o.cpu) console.log(`run ${o.run} CPU (main thread, thread time): ${o.cpu.mainCpuMs} ms to the menu, compile ${o.cpu.compileCpuMs} ms on it + ${o.cpu.bgCompileCpuMs} ms off it (${o.cpu.compiled} compiles, ${o.cpu.fromCache} from the code cache); ${JSON.stringify(o.cpu.steps)}`);
    console.log(`run ${o.run} (${o.cold ? 'cold' : 'warm'}): first paint ${s.firstPaint} | modules run ${s.modulesRun} (${L.files.js} files, ${L.files.jsKB} KB) | data ${s.data} | sim ${s.simCaughtUp} | started ${s.started} | first frame ${s.firstFrame} | menu ${s.menuInteractive} ms`);
    for (const [k, ph] of Object.entries(o.phases)) if (k !== 'launch') console.log(`  ${k}: ${ph.ms} ms to stable${ph.tunnelS != null ? ` (after a ${ph.tunnelS} s tunnel)` : ''}; frames before ${JSON.stringify(ph.framesBefore)}; long tasks ${ph.longTaskMs} ms: ${(ph.longTasks || []).map((t) => t.ms).join(', ')}`);
  }
  if (L0.browser) await L0.browser.close(); if (L0.app) await L0.app.close().catch(() => {});
  if (srv) srv.close();
}
