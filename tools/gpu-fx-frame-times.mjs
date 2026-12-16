// The frame time of the game's own races with a race's effects on the card (stage 4 of the races on the GPU), SOFTWARE CARD ONLY: index.html in headless Chromium on SwiftShader, the processor
// standing in for a card, so the times are no guide to a real card's (none was available); what they show is that the path works in the game and what it sends and brings back. A built raceway, a
// ground circuit on Mars and a water race round an ocean station, driven by the race's own driver, the draw timed by the pilot (src/ui/pilot-race.js perf). Three paths: the processor's
// (renderer=software); the card for the models, the track, the sea and the ground (stages 1 to 3) with the effects still the stage before's (the burns and cues through the blend list, the processor's
// belt haze, the shadows over water brought back to it); and that with the effects on the card (&gpufx=1). stats.gpuFrame says the trips (syncs, readbacks) and the effects' own counts.
//
//   node tools/gpu-fx-frame-times.mjs [--secs 8] [--out docs/gpu-fx/frame-times-game.txt]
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
const STAGES = '&renderer=gpu&gpuframe=1&gputrack=1&gpuground=1&gpusea=1';
const MODES = [['cpu', '&renderer=software'], ['gpu stages 1-3', STAGES], ['gpu + effects', `${STAGES}&gpufx=1`]];
const COURSES = [['built raceway', 'speeder=built&world=mars'], ['ground circuit', 'speeder=circuit&world=mars'], ['water race', `speeder=water&system=${WATER_SYSTEM}`]];
const rows = [];
try {
  for (const [course, q] of COURSES) for (const [mode, extra] of MODES) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 1, camLag: 1, detail: 'high' })); } catch { /* none */ } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('page error:', e.message));
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&${q}&effects=1&seed=a&craft=hover-racer&view=chase&day=1&rivals=3&auto=1${extra}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 120000 });
    await p.waitForFunction(() => window.__pilot.race.race.race.phase === 'run', null, { timeout: 60000 });
    await p.evaluate(() => window.__pilot.race.perfReset());
    if (mode !== 'cpu') await p.evaluate(async () => { const D = await import('/src/flight/gpu-models-draw.js'), M = await import('/src/flight/gpu-models.js'); const G = D.gpuModels(); if (G) G.cost = M.COST.always; });
    await p.waitForTimeout(SECS * 1000);
    const r = await p.evaluate(() => { const f = window.__pilot.race.perf(), s = window.__pilot.renderer.stats; return { n: f.n, avg: f.avg, p95: f.p95, max: f.max, fx: window.__pilot.renderer.fxLast, frame: s.gpuFrame && { readbacks: s.gpuFrame.readbacks, uploads: s.gpuFrame.uploads, passes: s.gpuFrame.passes, tail: s.gpuFrame.tail, syncs: s.gpuFrame.syncs } }; });
    rows.push({ course, mode, ...r });
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
const f = (x, d = 1) => (x == null ? '-' : Number(x).toFixed(d));
const lines = ['course          path             frames  avg ms  p95 ms  max ms  particles  lines  fx KB  readbacks/uploads  syncs', ...rows.map((r) => `${r.course.padEnd(15)} ${r.mode.padEnd(16)} ${String(r.n).padStart(6)}  ${f(r.avg).padStart(6)}  ${f(r.p95).padStart(6)}  ${f(r.max).padStart(6)}  ${String(r.fx ? r.fx.discs : '-').padStart(9)}  ${String(r.fx ? r.fx.lines : '-').padStart(5)}  ${r.fx ? f(r.fx.bytes / 1024, 0).padStart(5) : '    -'}  ${r.frame ? `${r.frame.readbacks}/${r.frame.uploads}`.padStart(16) : '               -'}  ${r.frame ? (r.frame.syncs || []).join(', ') || 'none' : '-'}`)];
const text = `${lines.join('\n')}\n(headless Chromium on SwiftShader, a SOFTWARE card: the processor stands in for the card, so its times are no guide to a real one, which was not available; ${SECS} s of a driven race each, 960x540 page, picture at 320x180; gpu stages 1-3: the models, track, sea and ground on the card, the effects as before; gpu + effects: &gpufx=1)\n`;
console.log(text);
if (OUT) { fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true }); fs.writeFileSync(OUT, text); }
