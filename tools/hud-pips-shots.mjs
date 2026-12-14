// The power distributor (pips) and the own-ship hologram, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), the pilot's own session flown out of the station, each HUD style (CLASSIC, CONSOLE, VISOR, CLUSTER, HALO) cycled with
// the HUD STYLE key (F8) so every style sees the same moment. Writes into docs/hud-pips/:
//   <style>-pips.png               the whole screen, the power split 4 / 1 / 1 (SYS / ENG / WEP: 8, 2, 2 half pips)
//   hologram-<tag>-<style>.png     the whole screen with the ship turning to starboard (yaw right and roll right held), for a before and after of the hologram
//
//   node tools/hud-pips-shots.mjs [--ui 1] [--out DIR] [--styles a,b] [--tag after] [--only hologram|pips]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const UI = opt('--ui', '1'), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'hud-pips'))), only = opt('--styles', null), TAG = opt('--tag', 'after'), WHAT = opt('--only', null);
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
  await ctx.addInitScript((ui) => { try { localStorage.setItem('space-wanderer.uiSize', ui); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } }, UI);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1`);
  await p.waitForFunction(() => window.__pilot, null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  const get = (fn, a) => p.evaluate(fn, a);
  fs.mkdirSync(OUT, { recursive: true });
  await get(() => window.__pilot.takeHelm());
  await p.waitForTimeout(1500);
  await p.keyboard.press('Shift+L');
  await p.waitForFunction(() => window.__pilot.session && window.__pilot.session.ship.fr.kind === 'body', null, { timeout: 90000 });
  const order = [];
  for (let i = 0; i < 8; i++) { const st = await get(() => localStorage.getItem('space-wanderer.hudStyle')); if (order.includes(st)) break; order.push(st); await p.keyboard.press('F8'); await p.waitForTimeout(150); }
  const want = order.filter((st) => !only || only.split(',').includes(st));
  const setStyle = async (name) => { for (let i = 0; i < order.length + 1; i++) { if ((await get(() => localStorage.getItem('space-wanderer.hudStyle'))) === name) return; await p.keyboard.press('F8'); await p.waitForTimeout(150); } };
  await get(() => { const s = window.__pilot.session; s.target = 'station'; });
  await p.waitForTimeout(1500);
  for (const st of want) {
    await setStyle(st);
    // the power split 4 / 1 / 1: systems 4 pips, engines 1, weapons 1 (half pips: 8, 2, 2)
    await get(() => { window.__pilot.session.ship.pips = [8, 2, 2]; });
    await p.waitForTimeout(400);
    if (WHAT !== 'hologram') { const f = path.join(OUT, `${st}-pips.png`); await p.screenshot({ path: f }); console.log(path.relative(ROOT, f)); }
    if (WHAT !== 'pips') {
      // turning to starboard: the right arrow (yaw right) and D (roll right) held, the hologram tipped the way the nose swings and the wing banks
      await p.keyboard.down('ArrowRight'); await p.keyboard.down('d'); await p.waitForTimeout(900);
      const rot = await get(() => window.__pilot.session.ship.rot.slice());
      const f = path.join(OUT, `hologram-${TAG}-${st}.png`);
      await p.screenshot({ path: f });
      await p.keyboard.up('ArrowRight'); await p.keyboard.up('d'); await p.waitForTimeout(1200);
      console.log(path.relative(ROOT, f), 'yaw', rot[1].toFixed(2), 'roll', rot[2].toFixed(2));
    }
  }
} finally { await browser.close(); srv.close(); }
