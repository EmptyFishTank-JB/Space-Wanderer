// The retracting skids, photographed in the real game: each Blender-made racer on its skids on the start grid, half way through retracting them
// after the lights, and stowed in flight (the show view, low and to the side, so the legs and pads show). index.html in headless Chromium
// (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright). Writes docs/speeder/skids/<racer|saucer|sphere>-<grid|retract|stowed>.png.
//
//   node tools/skids-shots.mjs [--world luna] [--gpu] [--out DIR]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'speeder', 'skids'))), WORLD = opt('--world', 'luna'), GPU = args.includes('--gpu');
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
const until = (p, fn, arg, ms = 60000) => p.waitForFunction(fn, arg, { timeout: ms, polling: 20 });
const AT = { 'hover-racer': [3.2, 3.4, 0.25], 'hover-saucer': [3.2, 3.4, 0.25], 'hover-sphere': [3.6, 3.6, 0.3] }; // (the show view's offset, x the craft's size)
try {
  for (const [id, name] of [['hover-racer', 'racer'], ['hover-saucer', 'saucer'], ['hover-sphere', 'sphere']]) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 0, camLag: 0 })); } catch { /* none */ } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('page error:', e.message));
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&speeder=circuit&world=${WORLD}&effects=0&rivals=0&view=show&craft=${id}${GPU ? '&renderer=gpu' : ''}`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 90000 });
    await p.evaluate((a) => { window.__pilot.race.race.showAt = a; }, AT[id]);
    const shot = async (what) => { const f = path.join(OUT, `${name}-${what}.png`); await p.screenshot({ path: f }); console.log(path.relative(ROOT, f)); };
    // (before the lights: on its skids)
    await until(p, () => { const r = window.__pilot.race.race; return r && r.race.t > -3.4; });
    await p.waitForTimeout(300); await shot('grid');
    // (the skids half way)
    await until(p, () => { const k = window.__pilot.race.race.skids.get('you'); return k && k.t > 0.45 && k.t < 0.6; });
    await shot('retract');
    // (and stowed, in flight: held on the throttle so it is under way)
    await p.keyboard.down('w');
    await until(p, () => { const k = window.__pilot.race.race.skids.get('you'); return k && k.t >= 1 && window.__pilot.race.race.speeder.speed > 25; });
    await shot('stowed');
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
