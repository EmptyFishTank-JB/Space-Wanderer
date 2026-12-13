// The galaxy map's star-size screenshots (docs/galmap-star-size/): Sol close, mid and far zoom, and a tilted view with near and far stars together,
// in the standard view, the population-scaled view (on and off) and (mid) the realistic one, at 3x (the 320x180 map scaled up whole, nearest neighbor). Run once on the old drawing (--tag before) and once
// on the new (--tag after, the default); --size sets the SYSTEM SIZE factor (default: the game's).
//
//   node tools/galmap-star-size-shots.mjs [--tag before|after] [--size 1] [--gpu]
//
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'galmap-star-size');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const tag = opt('--tag', 'after'), size = opt('--size', undefined), gpu = args.includes('--gpu');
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
const SOL = { real: true, focus: [0, 0, 0], pick: [0, 0, 0], bubbles: false, budget: 6000, yaw: -1.2, pitch: 0.45 };
const SHOTS = [
  ['sol-close', { ...SOL, dist: 7 }],
  ['sol-mid', { ...SOL, dist: 30 }],
  ['sol-far', { ...SOL, dist: 140 }],
  ['sol-tilted', { ...SOL, dist: 22, pitch: 0.12, yaw: -0.8 }], // (near the horizon: the near stars and the far ones together)
  ['sol-population', { ...SOL, dist: 45, pitch: 0.7 }], // (settled systems by their population: a log scale, outposts to capitals)
  ['sol-population-off', { ...SOL, dist: 45, pitch: 0.7, pop: 0 }], // (POPULATION SCALING off: every settled system the same size)
  ['sol-mid-realistic', { ...SOL, dist: 30, realistic: true }],
  ['sol-tilted-realistic', { ...SOL, dist: 22, pitch: 0.12, yaw: -0.8, realistic: true }],
];
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 })).newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`${base}/dev/galmap-bubbles.html`);
  await p.waitForFunction(() => window.galmapReady, null, { timeout: 90000 });
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, o] of SHOTS) {
    await p.evaluate((o) => window.galmapShot(o), { ...o, gpu: gpu ? true : false, ...(size != null ? { size: +size } : {}) });
    const file = path.join(OUT, `${name}-${tag}-3x.png`);
    await p.locator('#c').screenshot({ path: file });
    console.log(path.relative(ROOT, file));
  }
} finally { await browser.close(); srv.close(); }
