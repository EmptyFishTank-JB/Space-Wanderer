// The outfitting menu's folders, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), on the developer address (?racinghub=menu: the ship on the first settlement's pad, docked), the
// services panel opened on OUTFIT and walked down through the folders with the same keys the controller sends (up, down, A, B), 3x (960x540).
// Writes docs/outfitting/<name>.png: 1-top, 2-hardpoints, 3-hardpoint, 4-hardpoint-fitted, 5-utilities, 6-utility, 7-slot (the shield's choices),
// and 8-courser-hardpoints (a shipyard ship, mixed weapons).
//
//   node tools/outfitting-shots.mjs                 every picture
//   node tools/outfitting-shots.mjs --out DIR --world luna
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'outfitting'))), WORLD = opt('--world', 'luna');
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
const shot = async (p, name) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&credits=90000&racinghub=menu&world=${WORLD}`);
await p.waitForFunction(() => window.__pilot && window.__pilot.dockMenu.a > 0.9, null, { timeout: 90000 });
const settle = (ms = 700) => p.waitForTimeout(ms);
const key = async (...ks) => { for (const k of ks) { await p.evaluate((x) => window.__pilot.press(x), k); await p.waitForTimeout(60); } };
try {
  // the services panel, on OUTFIT, in the list
  await p.evaluate(async () => {
    const pl = window.__pilot, d = pl.dockMenu;
    d.sel = 4; pl.dockKey('choose');
    const { TABS } = await import('/src/flight/panels.js');
    const P = pl.panel; P.tab = TABS.indexOf('OUTFIT'); P.focus = 'list'; P.sel = 0; P.out = null;
  });
  await settle(); await shot(p, '1-top');
  await key('Enter'); await settle(); await shot(p, '2-hardpoints');
  await key('ArrowDown', 'ArrowDown', 'Enter'); await settle(); await shot(p, '3-hardpoint');
  // a weapon bought (two rows down from the one fitted), and the hardpoint's list again with it fitted and the old one's trade-in in the prices
  await key('ArrowDown', 'ArrowDown', 'Enter'); await settle(); await shot(p, '4-hardpoint-fitted');
  await key('ArrowDown'); await settle(300); await shot(p, '4b-hardpoint-swap-prices');
  await key('Escape'); await settle(300); await shot(p, '2b-hardpoints-mixed'); // back up a level, to the hardpoints
  await key('Escape'); // and to the top
  await key('ArrowDown', 'Enter'); await settle(); await shot(p, '5-utilities');
  await key('ArrowDown', 'Enter'); await settle(); await shot(p, '6-utility');
  await key('ArrowDown', 'Enter'); await settle(300); await shot(p, '6b-utility-fitted');
  await key('Escape', 'Escape'); await key('ArrowDown', 'ArrowDown', 'Enter'); await settle(); await shot(p, '7-slot');
} finally { await browser.close(); srv.close(); }
