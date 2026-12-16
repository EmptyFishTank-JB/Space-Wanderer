// The frame time of the game's own water race, the processor's against the card's, with and without the near sea on the card: index.html in headless Chromium on a software card
// (SwiftShader), a rival-filled water time trial driven by the race's own driver for a while, the world's draw timed by the pilot (src/ui/pilot-race.js frame: the view and the draw, in
// ms). Three paths: the processor's (renderer=software); the card for the models and the track (renderer=gpu&gpuframe=1&gputrack=1: stage 1) with the sea still the processor's; and that
// with the near sea on the card too (&gpusea=1: stage 2). On a software card the "card" is the processor standing in for one, so the times are no guide to a real card's; what they show
// is that the path works in the game and what it sends (stats.gpuSea: the clipmap's rings, draw calls, bytes a frame).
//
//   node tools/gpu-sea-frame-times.mjs [--secs 8] [--out docs/gpu-sea/frame-times.txt]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const SECS = +opt('--secs', 8), OUT = opt('--out', null), WATER_SYSTEM = 'mw1:-1.-1.-1.0';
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
const MODES = [['cpu', '&renderer=software'], ['gpu models + track', '&renderer=gpu&gpuframe=1&gputrack=1'], ['gpu + near sea', '&renderer=gpu&gpuframe=1&gputrack=1&gpusea=1']];
const rows = [];
try {
  for (const [mode, extra] of MODES) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 1, camLag: 1 })); } catch { /* none */ } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('page error:', e.message));
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&speeder=water&effects=1&seed=a&craft=hover-racer&view=chase&day=1&rivals=3&auto=1&system=${WATER_SYSTEM}${extra}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 120000 });
    await p.waitForFunction(() => window.__pilot.race.race.race.phase === 'run', null, { timeout: 60000 });
    await p.evaluate(() => window.__pilot.race.perfReset());
    if (mode !== 'cpu') await p.evaluate(async () => { const D = await import('/src/flight/gpu-models-draw.js'), M = await import('/src/flight/gpu-models.js'); const G = D.gpuModels(); if (G) G.cost = M.COST.always; });
    await p.waitForTimeout(SECS * 1000);
    const r = await p.evaluate(() => { const f = window.__pilot.race.perf(), s = window.__pilot.renderer.stats; return { n: f.n, avg: f.avg, p95: f.p95, max: f.max, sea: s.gpuSea, seaMs: s.sea, scene: s.gpuScene && { ok: s.gpuScene.ok, draws: s.gpuScene.draws }, frame: s.gpuFrame && { readbacks: s.gpuFrame.readbacks, uploads: s.gpuFrame.uploads, passes: s.gpuFrame.passes, tail: s.gpuFrame.tail } }; });
    rows.push({ mode, ...r });
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
const f = (x, d = 1) => (x == null ? '-' : Number(x).toFixed(d));
const lines = ['water race        frames  avg ms  p95 ms  max ms  sea ms  sea on card  rings  draws  up KB  frame readbacks/uploads', ...rows.map((r) => {
  const se = r.sea;
  return `${r.mode.padEnd(17)} ${String(r.n).padStart(6)}  ${f(r.avg).padStart(6)}  ${f(r.p95).padStart(6)}  ${f(r.max).padStart(6)}  ${f(se && se.ok ? se.ms : r.seaMs).padStart(6)}  ${(se ? (se.ok ? 'yes' : `no: ${se.reason}`) : '-').padEnd(11)}  ${String(se && se.ok ? se.levels : '-').padStart(5)}  ${String(se && se.ok ? se.draws : '-').padStart(5)}  ${se && se.ok ? f(se.bytes / 1024, 0).padStart(5) : '    -'}  ${r.frame ? `${r.frame.readbacks}/${r.frame.uploads}` : '-'}`;
})];
const text = `${lines.join('\n')}\n(headless Chromium on SwiftShader, a software card: the processor stands in for the card, so its times are no guide to a real one; ${SECS} s of a driven water race each, 960x540 page, picture at 320x180; sea ms: the processor's SeaPass on the first two paths, the card's pass (as the page sees it, the wind grids' FFT on the processor included) on the third)\n`;
console.log(text);
if (OUT) { fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true }); fs.writeFileSync(OUT, text); }
