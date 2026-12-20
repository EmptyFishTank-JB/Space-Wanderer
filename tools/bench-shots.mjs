// Runs the in-game benchmark (src/bench/) in the real game in headless Chromium (SwiftShader here: the numbers mean nothing, the scenes and the report are what is checked),
// saving a picture of each scene as it runs and the report. Fast mode shortens every scene (a test of the plumbing, not of a card).
//   node tools/bench-shots.mjs [--out docs/bench] [--seconds 3] [--only id,id] [--scale 1]
// -> <out>/scene-<id>.png (a frame from the middle of each scene), <out>/results.png (the results screen), <out>/report.json
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'bench')));
const SECONDS = Number(opt('--seconds', 3)), ONLY = opt('--only', '').split(',').filter(Boolean), SCALE = opt('--scale', '1');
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
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, acceptDownloads: true });
await ctx.addInitScript((scale) => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.renderScale', scale); } catch { /* fine */ } }, SCALE);
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || /bench|shader|compile/i.test(m.text())) console.log('console:', m.text().slice(0, 400)); });
await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1`);
await p.waitForFunction(() => window.__pilot && window.__pilot.session, null, { timeout: 120000 });
// shorten the scenes (the module is shared: the live layer imports the same one)
await p.evaluate(async ([sec, only]) => {
  const S = await import('/src/bench/scenes.js');
  for (const s of S.BENCH_SCENES) s.seconds = sec;
  if (only.length) for (let i = S.BENCH_SCENES.length - 1; i >= 0; i--) if (!only.includes(S.BENCH_SCENES[i].id)) S.BENCH_SCENES.splice(i, 1);
}, [SECONDS, ONLY]);
await p.evaluate(() => window.__pilot.runBenchmark());
let last = '';
const marks = (opt('--marks', '0.4').split(',')).map(Number), done = new Set();
for (let i = 0; i < 20000; i++) {
  await p.waitForTimeout(150);
  const st = await p.evaluate(() => { const b = window.__pilot.bench; return b ? { phase: b.runner.phase, id: b.runner.scene && b.runner.scene.id, frac: b.runner.progress(performance.now()) * b.runner.count - b.runner.index, rep: !!b.report } : null; });
  if (!st) { if (i > 40) break; continue; }
  if (st.id && st.id !== last) { last = st.id; console.log('scene', st.id); }
  if (st.phase === 'measure' && st.id) for (const m of marks) if (st.frac >= m && !done.has(st.id + m)) { done.add(st.id + m); await p.screenshot({ path: path.join(OUT, `scene-${st.id}${marks.length > 1 ? '-' + Math.round(m * 100) : ''}.png`), timeout: 240000 }); }
  if (st.phase === 'done' && st.rep) break;
}
await p.waitForTimeout(1500);
await p.screenshot({ path: path.join(OUT, 'results.png'), timeout: 240000 });
const rep = await p.evaluate(() => window.__pilot.bench && window.__pilot.bench.report);
if (rep) { fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(rep, null, 1)); console.log(rep.summary.text); }
else console.log('no report');
await browser.close(); srv.close();
