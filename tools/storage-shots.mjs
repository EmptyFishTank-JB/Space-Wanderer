// Module storage, photographed in the real game (see tools/outfitting-shots.mjs for how): a hardpoint's folder with the modules stored
// at this station first (STORED, FREE), and the STORAGE folder with its summary of the other stations. Writes docs/outfitting/
// 9-slot-stored.png and 10-storage.png.
//
//   node tools/storage-shots.mjs                 both pictures
//   node tools/storage-shots.mjs --out DIR --world luna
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
  await p.evaluate(async () => {
    const pl = window.__pilot, d = pl.dockMenu;
    d.sel = 4; pl.dockKey('choose');
    const { TABS } = await import('/src/flight/panels.js');
    const P = pl.panel; P.tab = TABS.indexOf('OUTFIT'); P.focus = 'list'; P.sel = 0; P.out = null;
  });
  await settle();
  // buy a burst laser over the 3 MEDIUM hardpoint's pulse laser: the pulse laser goes into storage here
  await key('Enter', 'ArrowDown', 'ArrowDown', 'Enter'); await key('ArrowDown', 'ArrowDown', 'Enter'); await settle(300);
  // more modules: here (a beam, a chaff launcher) and at another station
  await p.evaluate(async () => {
    const { stow } = await import('/src/flight/storage.js'), pr = window.__pilot.profile, here = pr.storage[0].at;
    stow(pr, 'beam:medium', here); stow(pr, 'multicannon:small', here, 900); stow(pr, 'chaff', here);
    stow(pr, 'cannon:large', { system: 'far', port: 'far:1', name: 'Hale Orbital' }); stow(pr, 'ecm', { system: 'far', port: 'far:1', name: 'Hale Orbital' });
  });
  await key('Escape'); await key('Enter'); await settle(); await shot(p, '9-slot-stored');
  await key('Escape', 'Escape'); await key('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter'); await settle(); await shot(p, '10-storage');
} finally { await browser.close(); srv.close(); }
