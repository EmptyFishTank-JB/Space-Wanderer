// The real star systems' screenshots (docs/real-systems/): each of Alpha Centauri, Proxima Centauri, Sirius, Barnard's Star
// and Wolf 359 in the system map (the chart and the 3D orrery) and in the galaxy map (picked, named, the real stars round it),
// at 3x (the 320x180 map scaled up whole).
//
//   node tools/real-systems-shots.mjs [--only key,key]
//
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'real-systems');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const only = opt('--only', null);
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
const KEYS = ['alpha-centauri', 'proxima', 'sirius', 'barnard', 'wolf-359', 'lalande-21185', 'luyten-726-8', 'ross-154', 'epsilon-eridani', 'lacaille-9352', 'ross-128', 'epsilon-indi', '61-cygni', 'procyon', 'tau-ceti', 'luyten', 'teegarden'].filter((k) => !only || only.split(',').includes(k));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  fs.mkdirSync(OUT, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 });
  // the system map
  let p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`${base}/dev/sysmap-shot.html`);
  await p.waitForFunction(() => window.shotReady, null, { timeout: 90000 });
  for (const k of KEYS) {
    for (const mode of ['chart', 'orrery3d']) {
      await p.evaluate((o) => window.sysmapShot(o), { sys: `real:${k}`, mode, sel: 0, frames: 8 });
      const file = path.join(OUT, `${k}-system-${mode}-3x.png`);
      await p.locator('#c').screenshot({ path: file });
      console.log(path.relative(ROOT, file));
    }
  }
  await p.close();
  // the galaxy map: the system picked and named, the real stars round it (its position, from the game's own catalog)
  p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`${base}/dev/galmap-bubbles.html`);
  await p.waitForFunction(() => window.galmapReady, null, { timeout: 90000 });
  const POS = await p.evaluate(async (keys) => { const m = await import('/src/space/milkyway.js'); return Object.fromEntries(keys.map((k) => [k, m.catalogStar(k).pos])); }, KEYS);
  for (const k of KEYS) {
    await p.evaluate((o) => window.galmapShot(o), { real: true, focus: POS[k], pick: POS[k], bubbles: false, budget: 6000, dist: 7, yaw: -1.2, pitch: 0.45 });
    const file = path.join(OUT, `${k}-galaxy-map-3x.png`);
    await p.locator('#c').screenshot({ path: file });
    console.log(path.relative(ROOT, file));
  }
} finally { await browser.close(); srv.close(); }
