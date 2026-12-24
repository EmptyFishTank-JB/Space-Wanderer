// Measures the benchmark's galaxy-map scene (src/bench/scenes.js 'galaxy-map', the game's real map panel) in headless Chromium and can profile it.
// SwiftShader/software here, so absolute numbers are this machine's: compare before and after on the same one.
//   node tools/galmap-perf.mjs [--renderer cpu|gpu] [--gpureal] [--mapgpu] [--realgpu] [--viewport 1211x681] [--scale 1] [--preset MEDIUM|LOW|HIGH|ULTRA] [--seconds 8]
//                              [--profile out.cpuprofile] [--shots dir] [--tag name] [--json out.json]
//   --realgpu      : the machine's Chrome on its real card (tools/browser-launch.mjs), in a window; else Playwright's Chromium on SwiftShader.
//   --mapgpu off   : the map's card path off (?mapgpu=0); --mapgpu alone keeps the old opt-in address (?mapgpu=1), the default now anyway.
//   --renderer cpu : the processor path (the user's RENDERER = SOFTWARE); gpu : the card (SwiftShader here), with the map's GPU stages as the game would choose.
//   --geo on|off   : forces the map's geometry stage (grid, lanes, stars) onto the card or the processor; --hazegpu on|off the territory the same.
// -> prints one line: frame mean/median/p95 (ms), the draw's own cpu mean, fps. Screenshots (scene mid-run) go to --shots.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realGpu, loadChromium, launchOptions } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const RENDERER = opt('--renderer', 'cpu'), VP = opt('--viewport', '1211x681').split('x').map(Number), SCALE = opt('--scale', '1'), PRESET = opt('--preset', ''), SECONDS = Number(opt('--seconds', 8));
const PROFILE = opt('--profile', ''), SHOTS = opt('--shots', ''), TAG = opt('--tag', ''), JSON_OUT = opt('--json', ''), GEO = opt('--geo', ''), HAZEGPU = opt('--hazegpu', '');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const REAL = realGpu(args);
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } });
await ctx.addInitScript(([scale, preset]) => {
  try {
    localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.renderScale', scale);
    if (preset) { const P = { LOW: { aa: 'off', bloom: 0, fog: 'faces', shafts: false, ao: false, shadows: false, detail: 'low', clouds3d: 'low', dof: false }, MEDIUM: { aa: 'off', bloom: 1, fog: 'faces', shafts: false, ao: false, shadows: true, detail: 'high', clouds3d: 'low', dof: false },
      HIGH: { aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true }, ULTRA: { aa: 'ssaa', bloom: 2, fog: 'pixels', shafts: true, ao: true, shadows: true, detail: 'high', clouds3d: 'high', dof: true } }[preset];
      if (P) localStorage.setItem('space-wanderer.graphics', JSON.stringify({ ...P, renderScale: Number(scale) || 1, })); }
  } catch { /* fine */ }
}, [SCALE, PRESET]);
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
const gpuQ = RENDERER === 'gpu' ? `&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1${flag('--gpureal') ? '&gpureal=1' : ''}${opt('--mapgpu', '') === 'off' ? '&mapgpu=0' : flag('--mapgpu') ? '&mapgpu=1' : ''}` : '&renderer=cpu';
await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1${gpuQ}`);
await p.waitForFunction(() => window.__pilot && window.__pilot.session, null, { timeout: 120000 });
await p.evaluate(async ([sec, geo, hz]) => {
  const S = await import('/src/bench/scenes.js');
  for (const s of S.BENCH_SCENES) s.seconds = sec;
  for (let i = S.BENCH_SCENES.length - 1; i >= 0; i--) if (S.BENCH_SCENES[i].id !== 'galaxy-map') S.BENCH_SCENES.splice(i, 1);
  const P = await import('/src/flight/panels.js');
  if (geo) P.geoStats.forceGpu = geo === 'on';
  if (hz) P.bubbleStats.forceGpu = hz === 'on';
}, [SECONDS, GEO, HAZEGPU]).catch((e) => console.log('setup:', e.message));
let cdp = null;
if (PROFILE) { cdp = await ctx.newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); }
await p.evaluate(() => window.__pilot.runBenchmark());
let profiling = false, shot = false;
for (let i = 0; i < 4000; i++) {
  await p.waitForTimeout(150);
  const st = await p.evaluate(() => { const b = window.__pilot.bench; return b ? { phase: b.runner.phase, frac: b.runner.progress(performance.now()) * b.runner.count - b.runner.index, rep: !!b.report } : null; });
  if (!st) { if (i > 40) break; continue; }
  if (st.phase === 'measure' && cdp && !profiling) { profiling = true; await cdp.send('Profiler.start'); }
  if (st.phase === 'measure' && SHOTS && !shot && st.frac >= 0.4) { shot = true; fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `${TAG || 'galmap'}.png`), timeout: 240000 }); }
  if (st.phase === 'done' && st.rep) break;
  if (profiling && st.phase !== 'measure') break;
}
if (profiling) { const { profile } = await cdp.send('Profiler.stop'); fs.writeFileSync(PROFILE, JSON.stringify(profile)); }
await p.waitForTimeout(500);
const rep = await p.evaluate(() => window.__pilot.bench && window.__pilot.bench.report), geoSt = await p.evaluate(async () => { const P = await import('/src/flight/panels.js'); return { geoGpu: P.geoStats.gpu, geoFull: P.geoStats.full, pictures: P.geoStats.pictures, hazeGpu: !!(P.bubbleStats && P.bubbleStats.gpu) }; });
if (!rep) { console.log('no report'); } else {
  const s = rep.scenes[0], f = s.frame || {}, c = s.cpu || {};
  const line = { tag: TAG, real: REAL, renderer: RENDERER, viewport: VP.join('x'), scale: SCALE, preset: PRESET || '(default)', status: s.status, frames: f.n, frameMean: f.mean, frameMedian: f.median, frameP95: f.p95, cpuMean: c.mean, cpuMedian: c.median, cpuP95: c.p95, over16: f.over16, fps: f.fps, geoGpu: geoSt.geoGpu, geoFull: geoSt.geoFull, pictures: geoSt.pictures, hazeGpu: geoSt.hazeGpu, passes: s.passesMs };
  console.log(JSON.stringify(line));
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(line, null, 1));
}
await browser.close(); srv.close();
