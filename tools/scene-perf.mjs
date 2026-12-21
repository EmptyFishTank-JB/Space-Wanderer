// Measures ONE scene of the in-game benchmark (src/bench/scenes.js; --scene id, default galaxy-map) in headless Chromium and can profile it (CDP sampling profiler).
// SwiftShader/software here, so absolute numbers are this machine's: compare before and after on the same one.
//   node tools/scene-perf.mjs [--scene cloud-descent|city-night|handoff-300km|...] [--renderer cpu|gpu] [--gpureal] [--mapgpu] [--viewport 1211x681] [--scale 1] [--preset MEDIUM|LOW|HIGH|ULTRA] [--seconds 8]
//                              [--freeze 0.5 (hold the scene's camera path at that fraction)] [--query 'oceanball=0' (extra URL flags)] [--marks 0.1,0.5,0.9] [--profile out.cpuprofile] [--shots dir] [--tag name] [--json out.json]
//   --renderer cpu : the processor path (the user's RENDERER = SOFTWARE); gpu : the card (SwiftShader here), with the map's GPU stages as the game would choose.
//   --geo on|off   : forces the map's geometry stage (grid, lanes, stars) onto the card or the processor; --hazegpu on|off the territory the same.
// -> prints one line: frame mean/median/p95 (ms), the draw's own cpu mean, fps. Screenshots (scene mid-run) go to --shots.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const SCENE = opt('--scene', 'galaxy-map'), RENDERER = opt('--renderer', 'cpu'), VP = opt('--viewport', '1211x681').split('x').map(Number), SCALE = opt('--scale', '1'), PRESET = opt('--preset', ''), SECONDS = Number(opt('--seconds', 8));
const FREEZE = opt('--freeze', ''), EXTRA = opt('--query', ''), PROFILE = opt('--profile', ''), SHOTS = opt('--shots', ''), TAG = opt('--tag', ''), JSON_OUT = opt('--json', ''), GEO = opt('--geo', ''), HAZEGPU = opt('--hazegpu', '');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } });
await ctx.addInitScript(([scale, preset]) => {
  try {
    localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.renderScale', scale);
    if (preset) { const P = { LOW: { aa: 'off', bloom: 0, fog: 'faces', shafts: false, ao: false, shadows: false, detail: 'low', clouds3d: 'low', dof: false }, MEDIUM: { aa: 'off', bloom: 1, fog: 'faces', shafts: false, ao: false, shadows: true, detail: 'high', clouds3d: 'low', dof: false },
      HIGH: { aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true }, ULTRA: { aa: 'ssaa', bloom: 2, fog: 'pixels', shafts: true, ao: true, shadows: true, detail: 'high', clouds3d: 'high', dof: true } }[preset];
      if (P) localStorage.setItem('space-wanderer.graphics', JSON.stringify({ ...P, renderScale: Number(scale) || 1, })); }
  } catch { /* fine */ }
}, [SCALE, PRESET]);
// SwiftShader makes every card-synchronizing call slow (the software card draws inside them), which the real card does not: time those calls, so the JS-only frame time is the frame's cpu minus them.
await ctx.addInitScript(() => {
  window.__wait = 0;
  const wrap = (proto, name) => { const f = proto && proto[name]; if (!f) return; proto[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { window.__wait += performance.now() - t; } }; };
  wrap(CanvasRenderingContext2D.prototype, 'drawImage'); if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') { wrap(OffscreenCanvasRenderingContext2D.prototype, 'drawImage'); wrap(OffscreenCanvasRenderingContext2D.prototype, 'getImageData'); } wrap(CanvasRenderingContext2D.prototype, 'getImageData');
  for (const P of [typeof WebGL2RenderingContext !== 'undefined' && WebGL2RenderingContext.prototype, typeof WebGLRenderingContext !== 'undefined' && WebGLRenderingContext.prototype]) for (const n of ['readPixels', 'finish', 'getError', 'getSyncParameter', 'clientWaitSync']) wrap(P, n);
});
const p = await ctx.newPage();
p.on('console', (m) => { if (/^DBG/.test(m.text())) console.log(m.text().slice(0, 700)); });
p.on('pageerror', (e) => console.log('page error:', e.message));
const gpuQ = RENDERER === 'gpu' ? `&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1${flag('--gpureal') ? '&gpureal=1' : ''}${flag('--mapgpu') ? '&mapgpu=1' : ''}${EXTRA ? '&' + EXTRA : ''}` : '&renderer=cpu';
await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1${gpuQ}`);
await p.waitForFunction(() => window.__pilot && window.__pilot.session, null, { timeout: 120000 });
await p.evaluate(async ([sec, geo, hz, scene]) => {
  const S = await import('/src/bench/scenes.js');
  for (const s of S.EXTRA_SCENES || []) if (s.id === scene) S.BENCH_SCENES.push(s); // (scenes outside the tour: src/bench/scenes.js EXTRA_SCENES)
  for (const s of S.BENCH_SCENES) s.seconds = sec;
  for (let i = S.BENCH_SCENES.length - 1; i >= 0; i--) if (S.BENCH_SCENES[i].id !== scene) S.BENCH_SCENES.splice(i, 1);
  const P = await import('/src/flight/panels.js');
  if (geo && P.geoStats) P.geoStats.forceGpu = geo === 'on';
  if (hz && P.bubbleStats) P.bubbleStats.forceGpu = hz === 'on';
}, [SECONDS, GEO, HAZEGPU, SCENE]).catch((e) => console.log('setup:', e.message));
let cdp = null;
if (PROFILE) { cdp = await ctx.newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); }
await p.evaluate(() => window.__pilot.runBenchmark());
await p.waitForFunction(() => window.__pilot.bench && window.__pilot.bench.runner, null, { timeout: 60000 });
await p.evaluate((freeze) => { const r = window.__pilot.bench.runner, rec = r.record.bind(r); let w0 = window.__wait; const t0 = r.tick.bind(r); r.tick = (n) => { w0 = window.__wait; const k = t0(n); if (freeze !== '' && k.action === 'draw' && k.spec) { k.u = Number(freeze); k.elapsed = k.u * k.spec.seconds; } return k; }; window.__jsf = []; window.__st = []; import('/src/render/graphics.js').then((G) => { window.__G = G; }); r.record = (x) => { const w = window.__wait; let st = null; try { const S = window.__benchStats; st = { syncs: S.gpuFrame && S.gpuFrame.syncs, rb: S.gpuFrame && S.gpuFrame.readbacks, run: S.gpuRun, ocean: S.gpuOceanRun, ground: S.ground, gg: S.gpuGround && 1 }; } catch { /* */ } window.__jsf.push({ st, cpu: x.cpuMs, js: x.cpuMs - (w - w0), ph: r.phase }); return rec(x); }; }, FREEZE);
let profiling = false; const MARKS = opt('--marks', '0.4').split(',').map(Number), shotsDone = new Set();
for (let i = 0; i < 4000; i++) {
  await p.waitForTimeout(150);
  const st = await p.evaluate(() => { const b = window.__pilot.bench; return b ? { phase: b.runner.phase, frac: b.runner.progress(performance.now()) * b.runner.count - b.runner.index, rep: !!b.report } : null; });
  if (!st) { if (i > 40) break; continue; }
  if (st.phase === 'measure' && cdp && !profiling) { profiling = true; await cdp.send('Profiler.start'); }
  if (st.phase === 'measure' && SHOTS) for (const m of MARKS) if (st.frac >= m && !shotsDone.has(m)) { shotsDone.add(m); fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `${TAG || SCENE}${MARKS.length > 1 ? '-' + Math.round(m * 100) : ''}.png`), timeout: 240000 }); }
  if (st.phase === 'done' && st.rep) break;
  if (profiling && st.phase !== 'measure') break;
}
if (profiling) { const { profile } = await cdp.send('Profiler.stop'); fs.writeFileSync(PROFILE, JSON.stringify(profile)); }
await p.waitForTimeout(500);
const jsf = await p.evaluate(() => window.__jsf || []);
const rep = await p.evaluate(() => window.__pilot.bench && window.__pilot.bench.report), geoSt = await p.evaluate(async () => { const P = await import('/src/flight/panels.js'); return { geoGpu: P.geoStats.gpu, hazeGpu: !!(P.bubbleStats && P.bubbleStats.gpu) }; });
if (!rep) { console.log('no report'); } else {
  const s = rep.scenes[0], f = s.frame || {}, c = s.cpu || {};
  const line = { tag: TAG, scene: SCENE, renderer: RENDERER, viewport: VP.join('x'), scale: SCALE, preset: PRESET || '(default)', status: s.status, frames: f.n, frameMean: f.mean, frameMedian: f.median, frameP95: f.p95, cpuMean: c.mean, cpuMedian: c.median, cpuP95: c.p95, cpuWorst: c.worst, cpuP99: c.p99, cpuOver33: undefined, over16: f.over16, fps: f.fps, geoGpu: geoSt.geoGpu, hazeGpu: geoSt.hazeGpu, passes: s.passesMs };
  const js = jsf.filter((x) => x.ph === 'measure').map((x) => x.js).sort((a, b) => a - b), q = (f) => js.length ? +js[Math.min(js.length - 1, Math.floor(f * js.length))].toFixed(2) : 0;
  line.jsOnly = { n: js.length, mean: js.length ? +(js.reduce((a, b) => a + b, 0) / js.length).toFixed(2) : 0, median: q(0.5), p95: q(0.95), p99: q(0.99), worst: q(1), over33: js.filter((x) => x > 33).length, over10: js.filter((x) => x > 10).length };
  line.stats = jsf.filter((x) => x.ph === 'measure' && x.st).filter((_, i) => i % 6 === 0).map((x) => x.st);
  line.jsFrames = jsf.filter((x) => x.ph === 'measure').map((x) => +x.js.toFixed(1));
  console.log(JSON.stringify(line));
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(line, null, 1));
}
await browser.close(); srv.close();
