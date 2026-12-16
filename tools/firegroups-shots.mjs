// The fire groups menu and the HUD's per-hardpoint triggers, photographed in the real game: index.html in headless Chromium (Playwright from
// $PLAYWRIGHT or /opt/node-tools/node_modules/playwright), the survey ship fitted with a mix of weapons (a burst laser, a beam, a multi-cannon,
// a pulse laser and two mining lasers), flown out of the station, the ship panel (4) opened on FUNCTIONS and the fire groups menu in it, walked
// with the keys the controller sends (up, down, left, right, A, and the bumpers as Q/E). 3x (960x540). Writes docs/firegroups/:
//   1-menu-group-a.png    the menu on group A with a mixed assignment (the burst laser and the mining lasers on 2, the beam and the multi-cannon on 1, the pulse laser on neither)
//   2-menu-group-b.png    the same on group B (the mining lasers on 1, the rest on neither)
//   3-hud-mixed.png       the flight HUD with the hardpoints out, group A's mixed assignment: its arcs left (1) and right (2) of the reticle
//   4-hud-group-b.png     the HUD in group B
//
//   node tools/firegroups-shots.mjs [--out DIR]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'firegroups')));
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
try {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1`);
  await p.waitForFunction(() => window.__pilot, null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  const get = (fn, a) => p.evaluate(fn, a);
  const key = async (...ks) => { for (const k of ks) { await get((x) => window.__pilot.press(x), k); await p.waitForTimeout(60); } };
  const shot = async (name) => { const f = path.join(OUT, `${name}.png`); await p.screenshot({ path: f }); console.log(path.relative(ROOT, f)); };
  // a mix of weapons on the survey ship: the pair of large ventral hardpoints take the mining lasers
  await get(() => { const pl = window.__pilot; pl.profile.outfit = { ...pl.profile.outfit, hp: { hp_large_p: 'mining:small', hp_large_s: 'mining:small', hp_med_p: 'burst:medium', hp_med_s: 'beam:medium', hp_small_p: 'multicannon:small', hp_small_s: 'pulse:small' } }; pl.profile.fireGroups = null; pl.saveGame(); });
  await p.reload(); // (the ship is made from the saved record)
  await p.waitForFunction(() => window.__pilot, null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  await get(() => window.__pilot.takeHelm());
  await p.waitForTimeout(1500);
  await p.keyboard.press('Shift+L');
  await p.waitForFunction(() => window.__pilot.session && window.__pilot.session.ship.fr.kind === 'body', null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  const guns = await get(() => window.__pilot.session.ship.guns.length + window.__pilot.session.ship.miners.length);
  console.log('hardpoints fitted:', guns);
  // the ship panel on FUNCTIONS, the fire groups row, and in
  await key('4');
  await key('tabNext', 'tabNext', 'tabNext');
  const at = await get(() => window.__pilot.panel.rows.findIndex((r) => r.id === 'fgMenu'));
  for (let i = 0; i < at; i++) await key('ArrowDown');
  await key('Enter');
  // every group starts clear; set them as a pilot would (A: the guns on 1 and 2, the mining lasers on 2; B: the mining lasers on 1), the row picked and A (Enter) pressed once for 1, twice for 2
  const setRow = async (row, n) => { await get((r) => { window.__pilot.panel.sel = r; }, row); await key(...Array(n).fill('Enter')); };
  for (const [row, n] of [[0, 2], [1, 2], [2, 2], [3, 1], [4, 1]]) await setRow(row, n); // (hardpoint 6, the pulse laser, stays on neither)
  await key('tabNext');
  for (const row of [0, 1]) await setRow(row, 1);
  await key('tabPrev');
  await get(() => { window.__pilot.panel.sel = 1; });
  await p.waitForTimeout(500); await shot('1-menu-group-a');
  await key('tabNext'); await p.waitForTimeout(500); await shot('2-menu-group-b');
  await key('tabPrev');
  await key('Escape', 'Escape'); // out of the menu, out of the panel
  await get(() => { const s = window.__pilot.session; s.hardpoints = true; s.hpK = 1; });
  await p.waitForTimeout(900);
  const open = await get(() => window.__pilot.panel);
  console.log('panel closed:', !open);
  await shot('3-hud-mixed');
  await key('n'); await p.waitForTimeout(700); await shot('4-hud-group-b');
} finally { await browser.close(); srv.close(); }
