// The free camera's zoom, rotation lock and attachment, tried in the real game (index.html in headless Chromium, Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright): the camera entered by F9 and driven by the keys (Z and X zoom, K the lock, G the attachment, then
// W and the mouse's turn), what it says of itself read back, and the frames taken at 3x into docs/freecam-controls/.
//
//   node tools/freecam-shots.mjs [--out DIR]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'freecam-controls')));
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
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
try {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); } catch { /* fine */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=mw1:-1.-1.-1.0&ocean=air`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  const shot = async (name) => { await p.waitForTimeout(500); const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };
  const fc = () => p.evaluate(() => { const c = window.__pilot.freeCam; return c && { fov: c.fov ?? null, lock: !!c.lock, attach: c.attach || 'world', p: c.p, f: c.f, note: c.note && c.note.text }; });
  const hold = async (key, ms) => { await p.keyboard.down(key); await p.waitForTimeout(ms); await p.keyboard.up(key); await p.waitForTimeout(150); };
  await p.keyboard.press('F9'); await p.waitForTimeout(600);
  let s = await fc();
  check(!!s && s.fov === null && !s.lock && s.attach === 'world', 'F9: in the free camera, the game\'s lens, turning free, fixed to the world');
  await shot('1-default-lens');
  await hold('z', 500);
  s = await fc(); check(s.fov > 0.35 && s.fov < 1.25, `Z held: the lens narrows (${s.fov && s.fov.toFixed(2)} rad); says "${s.note}"`);
  await shot('2-zoomed-in');
  await hold('x', 1500);
  s = await fc(); check(s.fov > 1.25, `X held: wider than the game's lens (${s.fov && s.fov.toFixed(2)} rad)`);
  await shot('3-zoomed-out');
  await p.keyboard.press('k'); await p.waitForTimeout(200);
  const f0 = (await fc()).f;
  await hold('ArrowRight', 600); await hold('w', 800);
  s = await fc(); check(s.lock && Math.hypot(...s.f.map((v, i) => v - f0[i])) < 1e-9, `K: turning locked; the arrows did not turn it, W moved it; says "${s.note}"`);
  await p.keyboard.press('k'); await p.waitForTimeout(100); await hold('ArrowRight', 400);
  s = await fc(); check(!s.lock && Math.hypot(...s.f.map((v, i) => v - f0[i])) > 0.05, 'K again: free, the arrows turn it');
  await p.keyboard.press('g'); await p.waitForTimeout(200);
  s = await fc(); check(s.attach === 'ship', `G: fixed to the ship; says "${s.note}"`);
  await shot('4-fixed-to-ship');
  await p.keyboard.press('g'); await p.waitForTimeout(200);
  s = await fc(); check(s.attach === 'world', 'G again: fixed to the world');
} finally { await browser.close(); srv.close(); }
process.exit(failed ? 1 : 0);
