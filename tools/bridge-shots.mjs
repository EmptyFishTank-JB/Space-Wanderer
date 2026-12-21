// The survey ship's command deck from the helm, photographed in the real game (index.html in headless Chromium: Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright): docked in its hangar, in flight, and walking the bridge looking at the column. Writes docs/ship/bridge-simplify/<prefix>-*.png.
//   node tools/bridge-shots.mjs [--prefix after] [--out DIR]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'ship', 'bridge-simplify'))), PRE = opt('--prefix', 'after');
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
  // the walk view's own picture (320x180, before the HUD goes over it), kept each frame and saved at 3x
  await p.evaluate(() => {
    const v = window.__pilot.walkUI.view, o = v.render.bind(v);
    v.render = (ctx, ...a) => { const r = o(ctx, ...a); const c = document.createElement('canvas'); c.width = ctx.canvas.width; c.height = ctx.canvas.height; c.getContext('2d').drawImage(ctx.canvas, 0, 0); window.__snap = c; return r; };
  });
  const shot = async (n, hud = false) => {
    await p.waitForTimeout(700);
    const file = path.join(OUT, `${PRE}-${n}.png`);
    if (hud) await p.screenshot({ path: file });
    else {
      const url = await p.evaluate(() => { const s = window.__snap, c = document.createElement('canvas'); c.width = s.width * 3; c.height = s.height * 3; const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(s, 0, 0, c.width, c.height); return c.toDataURL('image/png'); });
      fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    }
    console.log(`${PRE}-${n}.png`);
  };
  await p.evaluate(() => window.__pilot.takeHelm());
  await p.evaluate(() => { window.__pilot.session.views.ship = 'bridge'; });
  await p.waitForTimeout(1500);
  await shot('helm-docked');
  // the draw count: polygons handed to the raster per frame at the helm
  console.log(`${PRE} polygons per frame at the helm:`, await p.evaluate(async () => { const v = window.__pilot.walkUI.view, R = v.raster, o = R.poly.bind(R), r0 = v.render.bind(v); let n = 0, f = 0; R.poly = (...a) => { n++; return o(...a); }; v.render = (...a) => { f++; return r0(...a); }; await new Promise((r) => setTimeout(r, 1500)); R.poly = o; v.render = r0; return f ? Math.round(n / f) : 0; }));
  // flight: the ship put into open space by hand (the launch takes minutes on a software card)
  await p.evaluate(() => { const s = window.__pilot.session; s.ship.mode = 'normal'; s.ship.v = [0, 0, 0]; });
  await shot('helm-flight');
  // walking: up from the helm, a step back, looking at what stands ahead
  await p.evaluate(() => { window.__pilot.dev.flying = null; });
  await p.waitForTimeout(800);
  await p.evaluate(() => { const w = window.__pilot.walkUI.here.walker; w.x -= 0.9; w.yaw = 0; w.pitch = -0.1; });
  await shot('walk-bridge');
} finally { await browser.close(); srv.close(); }
