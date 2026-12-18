// The galaxy map in State mode (docs/galaxy-map/state-mode.png): the real stars round Sol, each in the color of its ruling
// faction's state (src/flight/mapmode.js), at 3x. Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright.
//
//   node tools/state-mode-shot.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'galaxy-map');
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  fs.mkdirSync(OUT, { recursive: true });
  const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 })).newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/dev/galmap-bubbles.html`);
  await p.waitForFunction(() => window.galmapReady, null, { timeout: 90000 });
  await p.evaluate((o) => window.galmapShot(o), { real: true, focus: [0, 0, 0], bubbles: false, mode: 'state', budget: 6000, dist: 60, yaw: -1.2, pitch: 0.55, frames: 4 });
  const file = path.join(OUT, 'state-mode.png');
  await p.locator('#c').screenshot({ path: file });
  console.log(path.relative(ROOT, file));
} finally { await browser.close(); srv.close(); }
