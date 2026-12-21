// A scripted, frame-stepped descent of a bench scene (src/bench/scenes.js EXTRA_SCENES: terrain-descent-seas, terrain-descent-dry, or any `log` scene) in headless Chromium, SwiftShader as the card, for the
// unified terrain's numbers and pictures (docs/terrain/unified/). Unlike tools/scene-perf.mjs the path is driven by FRAMES, not by time: step k of N draws the scene at path fraction k/(N-1) (a slow software card
// sees the same path), so a run with the flag on and one with it off see the same cameras. Per step it records the frame's JS-side ms (the draw's cpu less the calls that wait for the card), its cpu ms, the
// gap to the frame before (the whole frame, SwiftShader's drawing included), readbacks, and the renderer's stats (stats.terrain / stats.gpuGround). With --shots dir --alts 3000,800,...: a screenshot at the
// first step at or under each altitude (km), after SETTLE frames at that camera (so what was made for it is there).
//   node tools/terrain-descent.mjs --scene terrain-descent-seas --query 'terrain=unified' --steps 60 --shots out/dir --alts 3000,500,100,10,1,0.1 --tag on --json out.json [--viewport 640x360 --scale 1]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const SCENE = opt('--scene', 'terrain-descent-seas'), VP = opt('--viewport', '640x360').split('x').map(Number), SCALE = opt('--scale', '1'), EXTRA = opt('--query', ''), STEPS = Number(opt('--steps', 60)), SETTLE = Number(opt('--settle', 3));
const UF = Number(opt('--ufrom', 0)), UT = Number(opt('--uto', 1)), PREBAKE = args.includes('--prebake'), SHOTS = opt('--shots', ''), ALTS = opt('--alts', '').split(',').filter(Boolean).map(Number), TAG = opt('--tag', 'run'), JSON_OUT = opt('--json', '');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(realGpu(args)));
const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } });
await ctx.addInitScript(([scale]) => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.renderScale', scale);
    localStorage.setItem('space-wanderer.graphics', JSON.stringify({ aa: 'off', bloom: 1, fog: 'faces', shafts: false, ao: false, shadows: true, detail: 'high', clouds3d: 'low', dof: false, renderScale: Number(scale) || 1 })); } catch { /* fine */ }
}, [SCALE]);
await ctx.addInitScript(() => {
  window.__wait = 0;
  const wrap = (proto, name) => { const f = proto && proto[name]; if (!f) return; proto[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { window.__wait += performance.now() - t; } }; };
  wrap(CanvasRenderingContext2D.prototype, 'drawImage'); if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') { wrap(OffscreenCanvasRenderingContext2D.prototype, 'drawImage'); wrap(OffscreenCanvasRenderingContext2D.prototype, 'getImageData'); } wrap(CanvasRenderingContext2D.prototype, 'getImageData');
  for (const P of [typeof WebGL2RenderingContext !== 'undefined' && WebGL2RenderingContext.prototype]) for (const n of ['readPixels', 'finish', 'getError', 'getSyncParameter', 'clientWaitSync']) wrap(P, n);
});
const p = await ctx.newPage();
p.on('console', (m) => { if (/^DBG|warn|rror/i.test(m.type()) || /terrain/i.test(m.text())) console.log(m.type(), m.text().slice(0, 500)); });
p.on('pageerror', (e) => console.log('page error:', e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1${EXTRA ? '&' + EXTRA : ''}`);
await p.waitForFunction(() => window.__pilot && window.__pilot.session, null, { timeout: 120000 });
await p.evaluate(async ([scene]) => {
  const S = await import('/src/bench/scenes.js');
  for (const s of S.EXTRA_SCENES || []) if (s.id === scene) S.BENCH_SCENES.push(s);
  for (let i = S.BENCH_SCENES.length - 1; i >= 0; i--) if (S.BENCH_SCENES[i].id !== scene) S.BENCH_SCENES.splice(i, 1);
  S.BENCH_SCENES[0].seconds = 3600;
  window.__S = S;
}, [SCENE]);
await p.evaluate(() => window.__pilot.runBenchmark());
await p.waitForFunction(() => window.__pilot.bench && window.__pilot.bench.runner, null, { timeout: 60000 });
await p.evaluate(() => {
  const r = window.__pilot.bench.runner, rec = r.record.bind(r), t0 = r.tick.bind(r);
  window.__u = 0; window.__jsf = []; let w0 = window.__wait, last = null;
  r.tick = (n) => { w0 = window.__wait; const k = t0(n); if (k.action === 'draw' && k.spec) { k.u = window.__u; window.__uTick = k.u; k.elapsed = k.u * k.spec.seconds; } return k; };
  r.record = (x) => {
    const w = window.__wait, S = window.__benchStats || {}, spec = r.scene;
    window.__jsf.push({ u: window.__uTick, alt: spec ? window.__S.altitudeKm(spec, window.__uTick) : null, cpu: x.cpuMs, js: x.cpuMs - (w - w0), gap: last == null ? null : x.now - last, rb: S.gpuFrame ? S.gpuFrame.readbacks : null, readbacks: x.readbacks, ph: r.phase, terrain: S.terrain || null, ground: S.gpuGround ? { ok: S.gpuGround.ok, tris: S.gpuGround.tris, ms: S.gpuGround.ms } : null, frameMs: S.frame ?? null });
    last = x.now; return rec(x);
  };
});
// (the warm-up: the shaders built, the first frames' hitches kept out)
await p.waitForFunction(() => window.__pilot.bench.runner.phase === 'measure', null, { timeout: 300000 });
const frames = async (n) => { const k = await p.evaluate(() => window.__jsf.length); await p.waitForFunction((t) => window.__jsf.length >= t, k + n, { timeout: 600000 }); };
const altAt = (u) => p.evaluate((x) => window.__S.altitudeKm(window.__pilot.bench.runner.scene, x), u);
// --prebake: with the unified terrain's materials (stage 2), sit at about 800 km until every material is baked on the card (a software card makes a few rows a frame), so the run and its pictures see them all
if (PREBAKE) {
  let u0 = 0; for (let k = 0; k <= 200 && (await altAt(k / 200)) > 800; k++) u0 = (k + 1) / 200;
  await p.evaluate((x) => { window.__u = x; }, u0);
  for (let i = 0; i < 4000; i++) { await frames(5); const m = await p.evaluate(() => { const t = (window.__benchStats || {}).terrain; return t ? t.materials : -1; }); if (i % 20 === 0) console.log('prebake: materials', m, 'frame', (i + 1) * 5);
    if (m < 0 || m >= 13) { console.log('prebake: materials', m, 'after', (i + 1) * 5, 'frames'); break; } }
}
// --costs 0,15,...: at the first step's place, the frame's whole time with each of the materials' cost switches (window.__matCost bits: 1 no coarse scales, 2 no stochastic taps, 4 one projection, 8 one material)
if (opt('--costs', '')) {
  await p.evaluate((x) => { window.__u = x; }, UF);
  for (const c of opt('--costs', '').split(',').map(Number)) {
    await p.evaluate((x) => { window.__matCost = x; }, c); await frames(2);
    const n0 = await p.evaluate(() => window.__jsf.length); await frames(3);
    const rows = await p.evaluate((n) => window.__jsf.slice(n), n0); console.log('cost', c, 'gap ms', rows.map((r) => Math.round(r.gap)).join(' '));
  }
  await browser.close(); srv.close(); process.exit(0);
}
const steps = [], shotsDone = new Set();
for (let k = 0; k < STEPS; k++) {
  const u = STEPS > 1 ? UF + (UT - UF) * k / (STEPS - 1) : UF;
  await p.evaluate((x) => { window.__u = x; }, u);
  const n0 = await p.evaluate(() => window.__jsf.length);
  await frames(1);
  const rows = await p.evaluate((n) => window.__jsf.slice(n), n0), row = rows.find((x) => Math.abs(x.u - u) < 1e-9) || rows[rows.length - 1];
  steps.push({ k, u, alt: await altAt(u), ...row });
  if (SHOTS) for (const a of ALTS) if (steps[k].alt <= a && !shotsDone.has(a)) {
    shotsDone.add(a); await frames(SETTLE); fs.mkdirSync(SHOTS, { recursive: true });
    await p.screenshot({ path: path.join(SHOTS, `${TAG}-${String(a).replace('.', 'p')}km.png`), timeout: 240000 });
  }
}
const q = (a, f) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(2) : 0; };
const js = steps.map((s) => s.js), gap = steps.map((s) => s.gap).filter((x) => x != null), cpu = steps.map((s) => s.cpu);
const out = { tag: TAG, scene: SCENE, query: EXTRA, viewport: VP.join('x'), scale: SCALE, steps: STEPS, js: { mean: +(js.reduce((a, b) => a + b, 0) / js.length).toFixed(2), median: q(js, 0.5), p95: q(js, 0.95), worst: q(js, 1) }, cpu: { mean: +(cpu.reduce((a, b) => a + b, 0) / cpu.length).toFixed(2), median: q(cpu, 0.5), p95: q(cpu, 0.95) }, frameGap: { mean: gap.length ? +(gap.reduce((a, b) => a + b, 0) / gap.length).toFixed(1) : 0, median: q(gap, 0.5), p95: q(gap, 0.95) }, readbacks: steps.reduce((a, s) => a + (s.readbacks || 0), 0), rows: steps };
console.log(JSON.stringify({ ...out, rows: undefined }));
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
await browser.close(); srv.close();
