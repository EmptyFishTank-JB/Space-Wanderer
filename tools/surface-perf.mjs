// Frame times at and near rocky and ocean worlds' surfaces, in the real game (docs/engine/surface-perf.md): a set of views (tools/surface-perf-views.mjs: Earth from orbit, a
// forest, Mars's desert, the Moon's craters, the Beetle driven, the descent from 100 km to 100 m over 20 s, Damian 1020's coast and its Blackwater storm, Port Merrow's
// streets by day from the air and on foot), each warmed up and then measured frame by frame.
//
//   node tools/surface-perf.mjs [--realgpu] [--views orbit,forest,...|sol|mavis] [--seconds 8] [--warm 4] [--viewport 960x540 (640x360 on SwiftShader)] [--scale 1] [--preset HIGH]
//                               [--json out.json] [--shots-only (the pictures, no measure)] [--shots DIR (a still picture of each view at its start, and the descent at four heights: for before/after diffs)]
//                               [--profile DIR (a V8 sampling profile of each view, ranked by part)] [--realtime (SwiftShader: the views move by the clock, not 1/60 s a frame)] [--frames 90 (SwiftShader: frames measured a view; the descent is its 20 s at 20 frames a second)] [--pagejs 'code' (run in the page before the views)] [--serve-replace 'path|from|to' (a change in the served copy only)] [--glcalls (WebGL calls a frame by name, and the redundant binds)] [--cardsplit (diagnostic: the card finished at every part's edge, so the parts' times hold their card work)] [--root CHECKOUT (serve another tree: the "before")] [--query 'a=1&b=2']
//
// Per view it prints the frame interval (requestAnimationFrame to the next: what the player sees; on SwiftShader it is the software card's time) as median, p90, p99, worst and the
// frames over 16.7 ms; the frame's JS (the callback less the calls that wait on the card: SwiftShader draws inside those, a real card does not); the card's own time where the
// browser has timer queries (a real card's Chrome; SwiftShader has none); the world preparation's time a frame (world-prep.js prepTick: terrain, maps, the sea's spectra, the
// ground's grids made ahead: "tiles") with its worst frame; readbacks; and the frame's parts (tools/drive-profile-parts.mjs) by processor and card time.
// The coordinator's runs on the owner's RTX 3060 Ti:  node tools/surface-perf.mjs --realgpu --views sol --json sol.json   and   --views mavis --json mavis.json   (each under 8 min)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { summarize } from '../src/bench/section-timer.js';
import { rankProfile } from './drive-profile-parts.mjs';
import { VIEWS, SYSTEMS, DESCENT, DESCENT_VFPS } from './surface-perf-views.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const ROOT = path.resolve(opt('--root', path.join(TOOLS, '..')));
const REAL = realGpu(args), SECONDS = Number(opt('--seconds', 8)), WARM = Number(opt('--warm', 4)), VP = opt('--viewport', REAL ? '960x540' : '640x360').split('x').map(Number), SCALE = opt('--scale', '1'), PRESET = opt('--preset', 'HIGH');
const SHOTS_ONLY = flag('--shots-only'), SERVE_REPLACE = args.flatMap((a, i) => (a === '--serve-replace' ? [args[i + 1]] : [])).map((x) => x.split('|')), PAGEJS = opt('--pagejs', ''), GLCALLS = flag('--glcalls'), FRAMES = Number(opt('--frames', 90)), CARDSPLIT = flag('--cardsplit'), JSON_OUT = opt('--json', ''), SHOTS = opt('--shots', ''), PROFILE = opt('--profile', ''), EXTRA = opt('--query', '');
let want = opt('--views', 'all').split(',').filter(Boolean);
want = want.flatMap((v) => (v === 'all' ? Object.keys(VIEWS) : SYSTEMS[v] ? Object.keys(VIEWS).filter((k) => VIEWS[k].system === v) : [v]));
for (const v of want) if (!VIEWS[v]) { console.log(`unknown view ${v}: ${Object.keys(VIEWS).join(', ')}, or sol, mavis, all`); process.exit(2); }
const PRESETS = { LOW: { aa: 'off', bloom: 0, fog: 'faces', shafts: false, ao: false, shadows: false, detail: 'low', clouds3d: 'low', dof: false }, MEDIUM: { aa: 'off', bloom: 1, fog: 'faces', shafts: false, ao: false, shadows: true, detail: 'high', clouds3d: 'low', dof: false },
  HIGH: { aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true }, ULTRA: { aa: 'ssaa', bloom: 2, fog: 'pixels', shafts: true, ao: true, shadows: true, detail: 'high', clouds3d: 'high', dof: true } };
if (!PRESETS[PRESET]) { console.log('--preset LOW|MEDIUM|HIGH|ULTRA'); process.exit(2); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream', '.webp': 'image/webp' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  // (the tool's own page-side files always from this tree, so --root can measure an older checkout with them)
  const base = u.startsWith('/tools/surface-perf-views.mjs') || u.startsWith('/tools/drive-profile-parts.mjs') ? path.join(TOOLS, '..') : ROOT, file = path.join(base, u === '/' ? 'index.html' : u);
  if (!file.startsWith(base)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    // (a software card's slow frames would trip the frame watchdog and its warm-up limits on a busy machine: lifted there, as the shot tools lift them)
    if (!REAL && u === '/src/render/gpu/context.js') buf = Buffer.from(String(buf).replace('FRAME_STALL_MS = 1500', 'FRAME_STALL_MS = 1e9').replace('WARM_LIMIT_MS = 150000, STEP_LIMIT_MS = 45000, BUDGET_MS = 60000', 'WARM_LIMIT_MS = 1e9, STEP_LIMIT_MS = 1e9, BUDGET_MS = 1e9'));
    // (--serve-replace 'path|from|to': a diagnostic change made in the served copy only, the file on disk untouched: a fix tried in the picture before anyone edits the file)
    for (const [fp, from, to] of SERVE_REPLACE) if (u === fp) { const t = String(buf); if (!t.includes(from)) console.log(`--serve-replace: "${from}" not in ${fp}`); buf = Buffer.from(t.split(from).join(to)); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf);
  });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));

const q = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const r2 = (x) => Math.round(x * 100) / 100;
const stats = (a) => ({ n: a.length, median: r2(q(a, 0.5)), p90: r2(q(a, 0.9)), p99: r2(q(a, 0.99)), worst: r2(a.length ? Math.max(...a) : 0), mean: r2(a.reduce((s, x) => s + x, 0) / Math.max(1, a.length)), over16: a.filter((x) => x > 16.7).length, over33: a.filter((x) => x > 33.3).length });

async function runSystem(sysKey, views) {
  const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } });
  await ctx.addInitScript(([scale, preset, still]) => {
    // (with --shots the film's grain, fringes and dark corners off: the grain moves from frame to frame, and the pictures are for a before/after difference)
    try { for (const [k, v] of [['uiSize', '1'], ['hudStyle', 'classic'], ['renderScale', scale], ...(still ? [['filmGrain', '0'], ['colorFringes', '0'], ['darkCorners', '0'], ['filmLook', '0']] : [])]) localStorage.setItem(`space-wanderer.${k}`, v); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ ...preset, renderer: 'gpu', renderScale: Number(scale) || 1 })); } catch { /* fine */ }
  }, [SCALE, PRESETS[PRESET], !!SHOTS]);
  // the page's side of the measure (tools/drive-profile.mjs's): each rAF callback that draws a frame (the section timer's frame with the renderer's render in it) is a frame: its start, the gap
  // since the last, its JS less the calls that wait on the card, the parts, the world preparation's ms in it, the readbacks
  await ctx.addInitScript(() => {
    window.__wait = 0;
    const D = (window.__sp = { frames: [], card: [], on: false, timer: null, last: 0, prep: null });
    const wrap = (proto, name) => { const f = proto && proto[name]; if (!f) return; proto[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { window.__wait += performance.now() - t; } }; };
    wrap(CanvasRenderingContext2D.prototype, 'drawImage'); wrap(CanvasRenderingContext2D.prototype, 'getImageData');
    if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') { wrap(OffscreenCanvasRenderingContext2D.prototype, 'drawImage'); wrap(OffscreenCanvasRenderingContext2D.prototype, 'getImageData'); }
    for (const n of ['readPixels', 'finish', 'getError', 'getSyncParameter', 'clientWaitSync']) wrap(WebGL2RenderingContext.prototype, n);
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((ts) => {
      const T = D.timer;
      if (!T || !D.on) return cb(ts);
      const t0 = performance.now(), w0 = window.__wait, P = D.prep, p0 = P ? P.total : 0, k0 = P ? P.ticks : 0;
      T.beginFrame(D.frames.length);
      try { cb(ts); } finally {
        const r = T.endFrame();
        if (r && r.calls.render) {
          const st = window.__pilot && window.__pilot.dev && window.__pilot.dev.stats ? window.__pilot.dev.stats() : null, gf = st && st.gpuFrame;
          D.frames.push({ tag: r.tag, at: t0, gap: D.last ? t0 - D.last : 0, js: Math.max(0, performance.now() - t0 - (window.__wait - w0)), wait: window.__wait - w0, cpu: r.cpu, prep: P ? P.total - p0 : 0, prepTicks: P ? P.ticks - k0 : 0, card: !!(gf && gf.tail), readPixels: gf ? gf.readPixels || 0 : -1, syncs: gf && gf.syncs ? gf.syncs.length : 0, mark: D.mark || null });
          D.last = t0;
        }
        for (const c of T.poll()) D.card.push(c);
      }
    });
  });
  // --glcalls: every WebGL2 call counted by name, and the binds that set what was already set (the same texture on the same unit, the same program, framebuffer, vertex array, active unit)
  if (GLCALLS) await ctx.addInitScript(() => {
    const C = (window.__glc = { n: {}, redundant: {}, frames: 0 }), P = WebGL2RenderingContext.prototype;
    for (const name of Object.getOwnPropertyNames(P)) {
      const d = Object.getOwnPropertyDescriptor(P, name);
      if (!d || typeof d.value !== 'function' || name === 'constructor') continue;
      const f = d.value;
      // (where the calls come from: one in 8 calls' caller, by the first frame of the stack outside this wrapper)
      const site = /^(vertexAttribPointer|vertexAttribDivisor|enableVertexAttribArray|bindTexture|activeTexture|isContextLost|uniform\w+)$/.test(name);
      P[name] = function (...a) {
        const c = (C.n[name] = (C.n[name] || 0) + 1);
        if (site && (c & 7) === 0) { const ln = (new Error().stack || '').split('\n').find((l) => /\/src\//.test(l)) || '', m = /\/(src\/[^:)]+:\d+)/.exec(ln), k = `${name} ${m ? m[1] : '?'}`; (C.sites ||= {})[k] = (C.sites[k] || 0) + 8; }
        return f.apply(this, a);
      };
    }
    const st = new WeakMap(), S = (gl) => { let s = st.get(gl); if (!s) st.set(gl, (s = { unit: 33984, tex: new Map(), prog: undefined, fb: new Map(), vao: undefined })); return s; };
    const red = (k) => { C.redundant[k] = (C.redundant[k] || 0) + 1; };
    const wrapS = (name, fn) => { const f = P[name]; P[name] = function (...a) { fn(S(this), ...a); return f.apply(this, a); }; };
    wrapS('activeTexture', (s, u) => { if (s.unit === u) red('activeTexture'); s.unit = u; });
    wrapS('bindTexture', (s, t, x) => { const k = `${s.unit}:${t}`; if (s.tex.has(k) && s.tex.get(k) === x) red('bindTexture'); s.tex.set(k, x); });
    wrapS('useProgram', (s, p) => { if (s.prog === p) red('useProgram'); s.prog = p; });
    wrapS('bindFramebuffer', (s, t, f) => { if (s.fb.has(t) && s.fb.get(t) === f) red('bindFramebuffer'); s.fb.set(t, f); if (t === 36160) { s.fb.set(36008, f); s.fb.set(36009, f); } });
    wrapS('bindVertexArray', (s, v) => { if (s.vao === v) red('bindVertexArray'); s.vao = v; });
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => { errors.push(e.message); console.log('page error:', e.message); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) console.log('console error:', m.text().slice(0, 300)); });
  const ev = (f, a) => p.evaluate(f, a), sleep = (ms) => p.waitForTimeout(ms);
  const system = SYSTEMS[sysKey];
  const qs = [`skipmenu=1&system=${encodeURIComponent(system)}&renderer=gpu`, REAL ? '' : 'gpuframe=1&gpuground=1&gpusea=1&gpureal=1', EXTRA].filter(Boolean).join('&');
  await p.goto(`http://127.0.0.1:${srv.address().port}/?${qs}`);
  await p.waitForFunction((s) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === s && window.__pilot.session.scene, system, { timeout: 240000 });
  await sleep(2500);
  await p.waitForFunction(() => window.__pilot.dev && window.__pilot.dev.frameOn(), null, { timeout: 300000 }).catch(() => console.log('the card frame did not come on'));
  const off = await ev(async () => { const C = await import('/src/render/gpu/context.js'); return ['sea', 'ground', 'models', 'ocean', 'sea clouds', 'sky'].filter((f) => C.gpuFeatureOn && !C.gpuFeatureOn(f)); }).catch(() => []);
  if (off.length) console.log(`${sysKey}: WARNING: the warm-up left these passes on the processor: ${off.join(', ')}`);
  const avail = await ev(async (split) => {
    const { createSectionTimer } = await import('/src/bench/section-timer.js'), { gpuDevice } = await import('/src/render/gpu/context.js'), P = await import('/tools/drive-profile-parts.mjs'), WP = await import('/src/flight/world-prep.js');
    const dev = gpuDevice(), gl = dev && dev.gl, T = createSectionTimer({ gl: split ? null : gl, now: split ? () => performance.now() : () => performance.now() - window.__wait });
    // (--cardsplit: the card made to finish at every part's entry and exit, so a part's time holds its own card work: a diagnostic on SwiftShader, where the card is the processor; it slows the frame)
    if (split && gl) { const e = T.enter, l = T.leave; T.enter = (...a) => { gl.finish(); return e(...a); }; T.leave = () => { gl.finish(); return l(); }; }
    const done = await P.wrapParts(T, window.__pilot);
    window.__sp.timer = T; window.__sp.prep = WP.prepStats; window.__sp.on = true;
    return { card: T.available, wrapped: done.length };
  }, CARDSPLIT);
  // (--pagejs: page code run once before the views, e.g. a pass switched off for a comparison picture)
  if (PAGEJS) console.log(`${sysKey}: --pagejs ->`, JSON.stringify(await ev(async (code) => { const f = new Function(`return (async () => { ${code} })()`); return f(); }, PAGEJS).catch((e) => `error: ${e.message}`)));
  const out = [];
  for (const name of views) {
    const t00 = Date.now();
    const note = await ev(async ([n, v]) => { const V = await import('/tools/surface-perf-views.mjs'); V.virtualTime(v); return V.setup(n); }, [name, !REAL && !flag('--realtime')]).catch((e) => `setup failed: ${e.message}`);
    if (/failed|unknown|no /.test(note)) { console.log(`${name}: ${note}`); out.push({ view: name, note, error: true }); continue; }
    const isDescent = VIEWS[name].kind === 'descent';
    // (the worlds made ready where the view starts: the descent at its first height, so its streaming is measured; every other view where it is)
    if (isDescent) await ev(async () => (await import('/tools/surface-perf-views.mjs')).hold(0));
    await sleep(1500);
    const settled = await ev(async () => (await import('/tools/surface-perf-views.mjs')).settle());
    if (settled.pending) console.log(`${name}: the worlds' preparation still had ${settled.pending} jobs after ${settled.ms} ms`);
    // the shots: the view's start held still (the descent at four heights), after the world has settled
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      const still = async (file, el) => {
        await ev(async (e) => (await import('/tools/surface-perf-views.mjs')).hold(e), el);
        await sleep(REAL ? 2500 : 6000);
        await p.screenshot({ path: path.join(SHOTS, file), timeout: 300000 });
        await ev(async () => (await import('/tools/surface-perf-views.mjs')).hold(null));
      };
      if (VIEWS[name].kind === 'cam') await still(`${name}.png`, 0);
      if (isDescent) for (const [lab, el] of [['100km', 0], ['10km', DESCENT.seconds / 3], ['1km', (2 * DESCENT.seconds) / 3], ['100m', DESCENT.seconds]]) await still(`descent-${lab}.png`, el);
    }
    if (SHOTS_ONLY) { console.log(`${name}: shots taken`); out.push({ view: name, note, shotsOnly: true }); continue; }
    if (isDescent) await ev(async () => { const V = await import('/tools/surface-perf-views.mjs'); V.hold(0); });
    await sleep(WARM * 1000);
    if (isDescent) await ev(async () => { const V = await import('/tools/surface-perf-views.mjs'); V.hold(null); V.restart(); });
    else await ev(async () => { (await import('/tools/surface-perf-views.mjs')).restart(); });
    if (GLCALLS) await ev(() => { const C = window.__glc; C.n = {}; C.redundant = {}; C.sites = {}; });
    const i0 = await ev(() => window.__sp.frames.length);
    let cdp = null;
    if (PROFILE) { cdp = await ctx.newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
    // (virtual time: the measure is a number of frames (the view's seconds at 60 a second, the descent's at DESCENT_VFPS), however long the software card takes over them)
    const virt = !REAL && !flag('--realtime');
    if (virt) { const nWant = isDescent ? DESCENT.seconds * DESCENT_VFPS : FRAMES; await p.waitForFunction(([i0, n]) => window.__sp.frames.length - i0 >= n, [i0, nWant], { timeout: 0, polling: 500 }); }
    else await sleep((isDescent ? DESCENT.seconds + 1 : SECONDS) * 1000);
    let prof = null;
    if (cdp) { prof = (await cdp.send('Profiler.stop')).profile; fs.mkdirSync(PROFILE, { recursive: true }); fs.writeFileSync(path.join(PROFILE, `${name}.cpuprofile`), JSON.stringify(prof)); await cdp.detach(); }
    await sleep(400);
    const got = await ev((i0) => { const D = window.__sp, fr = D.frames.slice(i0), tags = new Set(fr.map((f) => f.tag)); return { fr, card: D.card.filter((c) => tags.has(c.tag)) }; }, i0);
    const st = await ev(async () => (await import('/tools/surface-perf-views.mjs')).state());
    // (a --pagejs probe's findings: window.__spDump(), if it set one, printed after each view)
    const dump = await ev(() => (typeof window.__spDump === 'function' ? window.__spDump() : null)).catch(() => null);
    if (dump != null) console.log(`${name} probe:`, JSON.stringify(dump).slice(0, 2000));
    if (SHOTS && VIEWS[name].kind !== 'cam' && !isDescent) await p.screenshot({ path: path.join(SHOTS, `${name}.png`), timeout: 300000 });
    const L = report(name, note, got, prof, st);
    if (GLCALLS) { const C = await ev(() => window.__glc), nF = Math.max(1, got.fr.length), per = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round((v / nF) * 10) / 10]); L.glcalls = { total: Math.round(Object.values(C.n).reduce((a, b) => a + b, 0) / nF), byName: per(C.n).slice(0, 20), redundant: per(C.redundant), sites: per(C.sites || {}).slice(0, 25) }; }
    L.settleMs = settled.ms;
    L.seconds = Math.round((Date.now() - t00) / 1000);
    printView(L);
    out.push(L);
    await ev(async () => (await import('/tools/surface-perf-views.mjs')).pause(true));
  }
  // (the game's own save, as it runs every 5 s inside a frame (pilot.js hooks.tick): its cost, five times)
  const saveMs = await ev(() => { const pl = window.__pilot, out = []; if (!pl || !pl.saveGame) return null; for (let k = 0; k < 5; k++) { const t0 = performance.now(); pl.saveGame(); out.push(+(performance.now() - t0).toFixed(2)); } return out; }).catch(() => null);
  if (saveMs) console.log(`\n${sysKey}: the game's save (every 5 s in a frame): ${saveMs.join(', ')} ms`);
  await ctx.close();
  return { system: sysKey, saveMs, card: avail.card, wrapped: avail.wrapped, off, views: out, errors };
}

function report(view, note, { fr, card }, prof, st) {
  const frames = fr.slice(1), gaps = frames.map((f) => f.gap).filter((g) => g > 0), js = frames.map((f) => f.js), prep = frames.map((f) => f.prep);
  const cpu = summarize(frames.map((f) => f.cpu)), cardS = summarize(card.map((c) => c.card)), cardTot = card.map((c) => c.total);
  const L = { view, note, why: VIEWS[view].why, flying: st.flying, virtual: !!st.virtual, err: st.err, frames: frames.length, frame: stats(gaps), js: stats(js), tiles: { mean: r2(prep.reduce((s, x) => s + x, 0) / Math.max(1, prep.length)), worst: r2(prep.length ? Math.max(...prep) : 0), frames: prep.filter((x) => x > 0.05).length },
    card: card.length ? stats(cardTot) : null, readbacks: frames.reduce((s, f) => s + Math.max(0, f.readPixels), 0), cardFrames: frames.filter((f) => f.card).length, syncFrames: frames.filter((f) => f.syncs > 0).length, parts: {}, worstFrames: [], profile: null };
  for (const k of new Set([...Object.keys(cpu), ...Object.keys(cardS)])) L.parts[k] = { cpu: cpu[k] ? r2(cpu[k].mean) : 0, cpuP95: cpu[k] ? r2(cpu[k].p95) : 0, card: cardS[k] ? r2(cardS[k].mean) : null };
  // (the five worst frames by interval, and where their processor time went)
  L.worstFrames = frames.map((f, i) => ({ i, gap: r2(f.gap), js: r2(f.js), prep: r2(f.prep), top: Object.entries(f.cpu).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ') })).sort((a, b) => b.gap - a.gap).slice(0, 5);
  if (prof) L.profile = rankProfile(prof);
  return L;
}
function printView(L) {
  const f = L.frame, j = L.js;
  console.log(`\n${L.view} (${L.note}; ${L.flying}${L.err ? `; motion error: ${L.err}` : ''}): ${L.frames} frames  interval median ${f.median} p90 ${f.p90} p99 ${f.p99} worst ${f.worst} ms, over 16.7 ms: ${f.over16}  |  JS median ${j.median} p90 ${j.p90} p99 ${j.p99} worst ${j.worst}, over 16.7: ${j.over16}  |  tiles ${L.tiles.mean} ms/frame (worst ${L.tiles.worst})${L.card ? `  |  card median ${L.card.median} p90 ${L.card.p90} worst ${L.card.worst}` : ''}  |  readbacks ${L.readbacks}${L.cardFrames < L.frames ? `  WARNING: ${L.frames - L.cardFrames} frames not the card's` : ''}`);
  console.log(`  parts (cpu mean / p95${L.card ? ' / card mean' : ''}): ${Object.entries(L.parts).sort((a, b) => (b[1].cpu + (b[1].card || 0)) - (a[1].cpu + (a[1].card || 0))).slice(0, 10).map(([k, v]) => `${k} ${v.cpu}/${v.cpuP95}${v.card != null ? `/${v.card}` : ''}`).join(', ')}`);
  console.log(`  worst frames: ${L.worstFrames.map((w) => `${w.gap} ms (js ${w.js}, tiles ${w.prep}: ${w.top})`).join(' | ')}`);
  if (L.glcalls) console.log(`  GL calls a frame: ${L.glcalls.total}; ${L.glcalls.byName.map(([k, v]) => `${k} ${v}`).join(', ')}\n  redundant a frame: ${L.glcalls.redundant.map(([k, v]) => `${k} ${v}`).join(', ')}\n  by site a frame: ${L.glcalls.sites.map(([k, v]) => `${k} ${v}`).join(', ')}`);
  if (L.profile) for (const [k, v] of L.profile.parts.slice(0, 10)) console.log(`    ${k.padEnd(16)} ${v.ms.toFixed(0).padStart(6)} ms ${(v.share * 100).toFixed(1).padStart(5)}%   ${v.top.slice(0, 4).map(([n, ms]) => `${n} ${ms.toFixed(0)}`).join(', ')}`);
}

const meta = { when: new Date().toISOString(), root: ROOT, machine: `${os.cpus()[0] ? os.cpus()[0].model : 'cpu'} x${os.cpus().length}, ${os.platform()}`, card: REAL ? `real card (Chrome, ANGLE ${process.env.SW_ANGLE || 'gl'})` : 'SwiftShader (software: the card draws on the processor\'s cores; frame intervals are the emulator\'s, the JS column is what carries over)', viewport: VP.join('x'), scale: SCALE, preset: PRESET, seconds: SECONDS, warm: WARM };
console.log(`surface perf: ${meta.card}, ${meta.viewport} at render scale ${SCALE}, ${PRESET}; views ${want.join(', ')}`);
const runs = [];
try {
  for (const sysKey of Object.keys(SYSTEMS)) {
    const vs = want.filter((v) => VIEWS[v].system === sysKey);
    // (the Beetle and the suit change the session: they go last in their system)
    vs.sort((a, b) => (VIEWS[a].kind === 'cam' || VIEWS[a].kind === 'descent' ? 0 : 1) - (VIEWS[b].kind === 'cam' || VIEWS[b].kind === 'descent' ? 0 : 1));
    if (vs.length) runs.push(await runSystem(sysKey, vs));
  }
} finally { await browser.close(); srv.close(); }
console.log('\nsummary (frame interval median / p90 / p99 / worst ms, frames over 16.7 ms; JS median / p99):');
for (const r of runs) for (const L of r.views) if (!L.error && !L.shotsOnly) console.log(`  ${L.view.padEnd(8)} ${String(L.frame.median).padStart(7)} ${String(L.frame.p90).padStart(7)} ${String(L.frame.p99).padStart(7)} ${String(L.frame.worst).padStart(8)} ${String(L.frame.over16).padStart(5)}   js ${L.js.median} / ${L.js.p99}   tiles ${L.tiles.mean} (worst ${L.tiles.worst})`);
if (JSON_OUT) { fs.mkdirSync(path.dirname(path.resolve(JSON_OUT)), { recursive: true }); fs.writeFileSync(JSON_OUT, JSON.stringify({ meta, runs }, null, 1)); console.log(`\n${JSON_OUT}`); }
