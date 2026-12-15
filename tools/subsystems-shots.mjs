// Subsystem targeting, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), on the developer address (?racinghub=menu: the ship on a settlement's pad), put into flight with
// a pirate placed 800 m dead ahead, its nose turned away (so your shots come from astern, the drives' side), targeted, a subsystem picked
// with the same key the controller's A+RB sends, and the guns fired. 3x (960x540). Writes docs/subsystems/<name>.png:
// 1-picked (the drives picked: the dashboard's target block names it, its hologram brackets it), 2-shot (the drives shot away: the pirate yields),
// 3-panel (the left panel's TARGET tab: the five, integrity bars, the pick marked), and 1-crop, 2-crop (the dashboard's target hologram close).
//
//   node tools/subsystems-shots.mjs                 every picture
//   node tools/subsystems-shots.mjs --out DIR --world luna
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'subsystems'))), WORLD = opt('--world', 'luna');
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
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
const shot = async (name, clip) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file, ...(clip ? { clip } : {}) }); console.log(path.relative(ROOT, file)); };
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&racinghub=menu&world=${WORLD}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.dockMenu.a > 0.9, null, { timeout: 90000 });
  // into flight, a pirate ahead, targeted
  await p.evaluate(() => { const pl = window.__pilot, s = pl.session, sh = s.ship; sh.mode = 'normal'; sh.cap = 1; s.hardpoints = true; s.hpK = 1; sh.gear = false; sh.dock = null; sh.atBase = null; pl.spawnPirates(1); });
  await p.waitForTimeout(300);
  await p.evaluate(() => { const pl = window.__pilot; pl.setTarget(pl.session.fighters[0].id); });
  const hold = () => p.evaluate(async () => {
    const pl = window.__pilot, s = pl.session, f = s.fighters[0], sh = s.ship;
    if (!f) return;
    const { worldOf, fromWorld } = await import('/src/flight/craft.js'), { v3 } = await import('/src/flight/world3d.js'), w = worldOf(s.scene, sh);
    f.p = fromWorld(s.scene, f.fr, v3.add(w.p, v3.mul(w.f, 0.8))); f.v = sh.v.slice(); f.f = w.f.slice(); f.r = w.r.slice(); f.u = w.u.slice(); f.shield = 0; f.cap = 1; sh.cap = 1; f.ai.state = 'flee';
  });
  await hold();
  await p.evaluate((k) => window.__pilot.press(k), '.'); // the next subsystem: the drives
  await p.waitForTimeout(700);
  await shot('1-picked'); await shot('1-crop', { x: 0, y: 380, width: 330, height: 160 });
  // the left panel's TARGET tab
  await p.evaluate(() => window.__pilot.press('1')); await p.waitForTimeout(300);
  await p.evaluate(() => { const P = window.__pilot.panel; if (P) P.tab = 3; }); await p.waitForTimeout(500);
  await shot('3-panel');
  await p.evaluate(() => window.__pilot.press('Escape')); await p.waitForTimeout(300);
  // fire from astern until the drives go
  for (let i = 0; i < 5; i++) { await hold(); await p.evaluate(() => { const pl = window.__pilot; pl.fire(true); pl.step(0.05); }); }
  await p.evaluate(() => window.__pilot.fire(false));
  await hold(); await p.waitForTimeout(600);
  await shot('2-shot'); await shot('2-crop', { x: 0, y: 380, width: 330, height: 160 });
  await p.evaluate(() => window.__pilot.press('1')); await p.waitForTimeout(300);
  await p.evaluate(() => { const P = window.__pilot.panel; if (P) P.tab = 3; }); await p.waitForTimeout(500);
  await shot('3b-panel-shot');
} finally { await browser.close(); srv.close(); }
