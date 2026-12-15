// The speeder, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright),
// dropped straight onto a track by the developer address (?speeder=circuit&world=luna&auto=1: the player's speeder driven by the rivals' own
// driver, so a frame can be had at a given speed), and its frames taken: the model, the start grid, at speed (at each SPEED EFFECTS level, and on
// the boost), a bend with banking, the racing HUD. Also times the world's draw (the browser's own, on its software renderer unless there's a card).
// Writes docs/speeder/<name>.png.
//
//   node tools/speeder-shots.mjs                 every picture
//   node tools/speeder-shots.mjs --only model,grid
//   node tools/speeder-shots.mjs --world mars --gpu      the address's ?renderer=gpu for the frames (a card, or the software one standing in)
//   node tools/speeder-shots.mjs --out DIR --measure     also the frame times, written to docs/speeder/frame-times.txt
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'speeder'))), only = opt('--only', null), WORLD = opt('--world', 'luna'), GPU = args.includes('--gpu');
const want = (n) => !only || only.split(',').includes(n);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
const times = [];
/** A fresh page on a track: query is the speeder address's parts. */
async function open(query, effects = 1) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript((fx) => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: fx, camLag: 1 })); } catch { /* fine */ } }, effects);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&speeder=circuit&world=${WORLD}&effects=${effects}${GPU ? '&renderer=gpu' : ''}&${query}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 90000 });
  return { p, ctx };
}
const shot = async (p, name) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
const state = (p) => p.evaluate(() => { const r = window.__pilot.race.race, s = r.speeder, h = r.view().hud; return { speed: s.speed, t: r.race.t, bank: s.bank, boosting: s.boosting, gate: h.gate, phase: r.race.phase, lap: h.lap, place: h.place }; });
const until = async (p, fn, arg, ms = 60000) => p.waitForFunction(fn, arg, { timeout: ms, polling: 50 });

try {
  // the model: three-quarter view from the front, the speeder alone on the grid, lit
  if (want('model')) {
    const { p, ctx } = await open('rivals=0&view=show', 1);
    await p.waitForTimeout(1500); await shot(p, 'model'); await ctx.close();
  }
  // the start grid: the lights, the field in front of you
  if (want('grid')) {
    const { p, ctx } = await open('rivals=5', 1);
    await until(p, () => { const r = window.__pilot.race.race; return r && r.race.t > -2.2; });
    await shot(p, 'grid'); await ctx.close();
  }
  // at speed: the player's speeder on the rivals' driver, at each effects level, then on the boost; a frame sequence of the climb through the speeds
  if (want('speed')) {
    for (const [fx, name] of [[0, 'low'], [1, 'medium'], [2, 'high']]) {
      const { p, ctx } = await open('rivals=0&auto=1', fx);
      await until(p, () => window.__pilot.race.race.speeder.speed > 138);
      await shot(p, `speed-${name}`);
      if (fx === 1) {
        // the boost, held on the keys (Shift) as the player does: the field of view and the lens pushed
        await p.keyboard.down('Shift'); await p.waitForTimeout(500);
        await shot(p, 'boost-start'); await p.waitForTimeout(1200); await shot(p, 'boost'); await p.keyboard.up('Shift');
      }
      await ctx.close();
    }
    // and the same speed with the effects flat: no widening, no blur, fringes or streaks (what the setting's LOW is the gentle end of), for the comparison
    const { p, ctx } = await open('rivals=0&auto=1', 1);
    await until(p, () => window.__pilot.race.race.speeder.speed > 60);
    await shot(p, 'speed-60'); await ctx.close();
  }
  // a turn with the bank: the first bend of the circuit at speed
  if (want('turn')) {
    const { p, ctx } = await open('rivals=2&auto=1', 1);
    await until(p, () => Math.abs(window.__pilot.race.race.speeder.bank) > 0.2 && window.__pilot.race.race.speeder.speed > 110);
    await shot(p, 'turn'); await ctx.close();
  }
  // a drift: the keys' own (steer and Space), no driver
  if (want('drift')) {
    const { p, ctx } = await open('rivals=0', 1);
    await until(p, () => window.__pilot.race.race.race.phase === 'run');
    await p.keyboard.down('w'); await until(p, () => window.__pilot.race.race.speeder.speed > 90);
    await p.keyboard.down('d'); await p.keyboard.down(' '); await p.waitForTimeout(900);
    await shot(p, 'drift'); await ctx.close();
  }
  // the racing HUD at speed, on a clean full frame: the finish's panel too, by the race run fast (a short track would do; here the result is drawn from a finished race by the page itself)
  if (want('hud')) {
    const { p, ctx } = await open('rivals=5&auto=1', 1);
    await until(p, () => window.__pilot.race.race.speeder.speed > 120 && window.__pilot.race.race.race.player.gatesDone >= 2);
    await shot(p, 'hud'); await ctx.close();
  }
  if (args.includes('--measure')) {
    // the world's draw, timed in the browser: grid, then at speed with five rivals, per SPEED EFFECTS level
    const lines = [];
    for (const fx of [0, 1, 2]) {
      const { p, ctx } = await open('rivals=5&auto=1', fx);
      await until(p, () => window.__pilot.race.race.speeder.speed > 120);
      await p.waitForTimeout(500); await p.evaluate(() => window.__pilot.race.perfReset && window.__pilot.race.perfReset());
      await p.waitForTimeout(6000);
      const r = await p.evaluate(() => window.__pilot.race.perf());
      lines.push(`speed effects ${['LOW', 'MEDIUM', 'HIGH'][fx]}: world draw ${r.avg.toFixed(1)} ms average, ${r.p95.toFixed(1)} ms at the 95th, ${r.max.toFixed(1)} ms worst, over ${r.n} frames (${GPU ? 'renderer GPU' : 'software'}${process.env.NOTE ? `; ${process.env.NOTE}` : ''})`);
      await ctx.close();
    }
    fs.writeFileSync(path.join(OUT, 'frame-times.txt'), `${lines.join('\n')}\n`);
    console.log(lines.join('\n'));
  }
} finally { await browser.close(); srv.close(); }
