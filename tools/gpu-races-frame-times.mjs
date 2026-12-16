// The frame time of the game's own race scenes, the processor's against the card's, per race kind: index.html in headless Chromium on a software card (SwiftShader), a rival-filled
// time trial of each kind driven by the race's own driver for a while, the world's draw timed by the pilot (src/ui/pilot-race.js frame: the view and the draw, in ms).
// On a software card the "card" is the processor standing in for one (so no guide to a real card's time: what it shows is that the card's path works in the game and what it sends);
// `?gputrack=1` asks for the track on the card anyway. Prints a table and the track's counts from the renderer (stats.gpuScene).
//
//   node tools/gpu-races-frame-times.mjs [--secs 10] [--kinds tube,built,circuit,water] [--out docs/gpu-races/frame-times.txt]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const SECS = +opt('--secs', 10), KINDS = opt('--kinds', 'tube,built,circuit,water').split(','), OUT = opt('--out', null);
const WATER_SYSTEM = 'mw1:-1.-1.-1.0';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const rows = [];
try {
  for (const kind of KINDS) for (const mode of ['cpu', 'gpu']) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 1, camLag: 1 })); } catch { /* none */ } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('page error:', e.message));
    const q = `skipmenu=1&speeder=${kind}&effects=1&seed=a&craft=hover-racer&view=chase&day=1&rivals=3&auto=1${kind === 'water' ? `&system=${WATER_SYSTEM}` : ''}${mode === 'gpu' ? '&renderer=gpu&gpuframe=1&gputrack=1' : '&renderer=software'}`;
    await p.goto(`http://127.0.0.1:${srv.address().port}/?${q}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 120000 });
    await p.waitForFunction(() => window.__pilot.race.race.race.phase === 'run', null, { timeout: 60000 });
    await p.evaluate(() => window.__pilot.race.perfReset());
    // (the card's drawer made the models' cost always worth it: on a software card the scene would otherwise be weighed against the processor's)
    if (mode === 'gpu') await p.evaluate(async () => { const D = await import('/src/flight/gpu-models-draw.js'), M = await import('/src/flight/gpu-models.js'); const G = D.gpuModels(); if (G) G.cost = M.COST.always; });
    await p.waitForTimeout(SECS * 1000);
    const r = await p.evaluate(() => { const f = window.__pilot.race.perf(), s = window.__pilot.renderer.stats; return { n: f.n, avg: f.avg, p95: f.p95, max: f.max, scene: s.gpuScene, models: s.gpuModels, frame: s.gpuFrame }; });
    rows.push({ kind, mode, ...r });
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
const f = (x, d = 1) => (x == null ? '-' : x.toFixed(d));
const lines = ['race kind  path  frames  avg ms  p95 ms  max ms  draws  chunks drawn / tris  track pass ms', ...rows.map((r) => {
  const sc = r.scene, tk = sc && sc.track;
  return `${r.kind.padEnd(9)}  ${r.mode.padEnd(4)}  ${String(r.n).padStart(6)}  ${f(r.avg).padStart(6)}  ${f(r.p95).padStart(6)}  ${f(r.max).padStart(6)}  ${sc && sc.ok ? String(sc.draws).padStart(5) : '    -'}  ${tk && tk.drawn != null ? `${tk.drawn}/${tk.tris}` : '-'}  ${f(r.models)}`;
})];
const text = `${lines.join('\n')}\n(headless Chromium on SwiftShader, a software card: the processor stands in for the card, so its times are no guide to a real one; ${SECS} s of a driven race each, 960x540 page, picture at 320x180)\n`;
console.log(text);
if (OUT) { fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true }); fs.writeFileSync(OUT, text); }
