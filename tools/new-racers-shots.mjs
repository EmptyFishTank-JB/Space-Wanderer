// The four new hulls (talon, outrigger, eleven, pill) on the start grid in one picture, on the card's path (?renderer=gpu): the player's Talon at the back and three
// rivals, set by the seed, who are the Outrigger, the Eleven and the Pill. Writes docs/new-racers/grid.png. (Playwright from $PLAYWRIGHT or /opt/node-tools.)
//
//   node tools/new-racers-shots.mjs [--world luna] [--out DIR]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'new-racers'))), WORLD = opt('--world', 'luna'), VIEW = opt('--view', 'show'), CAM = JSON.parse(opt('--cam', '{"eye":[-16,-9,6],"look":[14,0,0]}')); // (the show view, its camera in the player's craft frame: behind and above, looking down the grid)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs';
const { chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at);
const srv = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 0, camLag: 0 })); } catch { /* none */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&speeder=circuit&world=${WORLD}&effects=0&rivals=3&seed=2&craft=hover-talon&view=${VIEW}&renderer=gpu`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 90000 });
  console.log(await p.evaluate(() => window.__pilot.race.race.race.racers.map((r) => r.craft).join(' ')));
  await p.evaluate((c) => { window.__pilot.race.race.showCam = c; }, CAM);
  await p.waitForFunction(() => { const r = window.__pilot.race.race; return r && r.race.t > -2.6; }, null, { timeout: 60000, polling: 20 });
  await p.waitForTimeout(300);
  const f = path.join(OUT, 'grid.png'); await p.screenshot({ path: f }); console.log(path.relative(ROOT, f));
  await ctx.close();
} finally { await browser.close(); srv.close(); }
