// The camera lag, photographed in the real game (index.html in headless Chromium: Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright):
// the ship flown out of the station (the dock computer's launch), then, in the chase view and in the cockpit, with CAMERA LAG off and low, a hard yaw
// (the yaw key held) photographed three times in a row, so the swing off center and the catching up show. Writes docs/camera-lag/<view>-<off|low>-<1..3>.png.
//
//   node tools/camlag-shots.mjs [--out DIR]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'camera-lag')));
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
try {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1`);
  await p.waitForFunction(() => window.__pilot, null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  fs.mkdirSync(OUT, { recursive: true });
  await p.evaluate(() => window.__pilot.takeHelm());
  await p.waitForTimeout(1500);
  await p.keyboard.press('Shift+L');
  await p.waitForFunction(() => window.__pilot.session && window.__pilot.session.ship.fr.kind === 'body', null, { timeout: 90000 });
  await p.keyboard.press('y'); await p.waitForTimeout(800); // (the docking computer hands the ship back: the stick is yours)
  await p.waitForTimeout(1500);
  for (const view of ['chase', 'cockpit']) {
    for (const [name, level] of [['off', 0], ['low', 1]]) {
      await p.evaluate(async ([v, l]) => { (await import('/src/render/graphics.js')).setGfx('camLag', l); window.__pilot.session.views.ship = v === 'chase' ? 'chase' : 'bridge'; }, [view, level]);
      await p.waitForTimeout(1200); // (settled, and steady)
      await p.keyboard.down('ArrowRight'); await p.waitForTimeout(250);
      for (let i = 1; i <= 3; i++) { await p.screenshot({ path: path.join(OUT, `${view}-${name}-${i}.png`) }); console.log(`${view}-${name}-${i}.png`); }
      await p.keyboard.up('ArrowRight');
      await p.waitForTimeout(1500);
    }
  }
} finally { await browser.close(); srv.close(); }
