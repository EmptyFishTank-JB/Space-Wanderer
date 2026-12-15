// The galaxy map's sector screenshots (docs/galaxy-sectors/): the boundaries and the names at a few zooms, each switch alone, and the picked
// system's info with its sector, on the processor (cpu) and on the card (gpu), at 3x (the 320x180 map scaled up whole, nearest neighbor).
//
//   node tools/galmap-sector-shots.mjs
//
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'galaxy-sectors');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const SOL = { real: true, focus: [0, 0, 0], pick: [0, 0, 0], bubbles: false, budget: 3000, yaw: -0.5, pitch: 1.0, pickLines: ['Sol', 'G star', '0.0, 0.0, 0.0 LY', '0.0 ly', 'Sector: Sol', 'Meridian Concord'] };
const SHOTS = [
  ['both-1500', { ...SOL, dist: 1500 }],
  ['both-4000', { ...SOL, dist: 4000, pitch: 1.2 }],
  ['lines-only-4000', { ...SOL, dist: 4000, pitch: 1.2, show: { sectorNames: false } }],
  ['names-only-1500', { ...SOL, dist: 1500, show: { sectors: false } }],
  ['off-1500', { ...SOL, dist: 1500, show: { sectors: false, sectorNames: false } }],
  ['lines-20000', { ...SOL, dist: 20000, pitch: 1.4, show: { sectorNames: false } }],
  ['info-sol-20', { ...SOL, dist: 20, pitch: 0.7 }], // (close in: the picked system's info with its sector)
  ['tilted-2500', { ...SOL, dist: 2500, pitch: 0.5, yaw: -0.9 }],
];
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 })).newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`${base}/dev/galmap-bubbles.html`);
  await p.waitForFunction(() => window.galmapReady, null, { timeout: 90000 });
  fs.mkdirSync(OUT, { recursive: true });
  for (const gpu of [false, true]) for (const [name, o] of SHOTS) {
    await p.evaluate((o) => window.galmapShot(o), { ...o, gpu });
    const file = path.join(OUT, `${name}-${gpu ? 'gpu' : 'cpu'}-3x.png`);
    await p.locator('#c').screenshot({ path: file });
    console.log(path.relative(ROOT, file));
  }
} finally { await browser.close(); srv.close(); }
