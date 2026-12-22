// Stage W1's system-map shots (docs/worlds/w1/): Gauss 2724 with Kelvaris, the new ringed giant and Nyxar, on the chart,
// the flat orrery, the 3D orrery and each new world's close-up, through dev/sysmap-shot.html. At 3x (the 320x180 map
// scaled up whole). Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped'.
//
//   node tools/worlds-w1-shots.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'worlds', 'w1');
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
const SYS = 'mw1:-1.0.0.11';
const SHOTS = {
  'system-map': { sys: SYS, mode: 'chart', pick: 'p4k' },
  'system-map-nyxar': { sys: SYS, mode: 'chart', pick: 'pnm' },
  orrery: { sys: SYS, mode: 'orrery', pick: 'pn', mt: 2.3e7 }, // (a date with the giant inside the view)
  'orrery3d': { sys: SYS, mode: 'orrery3d', pick: 'pn', free: true, o3: { yaw: 0.5, pitch: 0.75, dist: 420_000_000, at: [0, 0, 0] } },
  'orrery3d-mavis': { sys: SYS, mode: 'orrery3d', pick: 'p4k', o3: { yaw: 0.6, pitch: 0.45, dist: 1_900_000, at: null } },
  'orrery3d-nyxar': { sys: SYS, mode: 'orrery3d', pick: 'pn', o3: { yaw: 0.6, pitch: 0.4, dist: 1_300_000, at: null } },
  kelvaris: { sys: SYS, mode: 'world', world: 'p4k' },
  nyxar: { sys: SYS, mode: 'world', world: 'pnm' },
  'nyxar-giant': { sys: SYS, mode: 'world', world: 'pn', focus: { pitch: 0.5 } },
};
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 })).newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()); });
  await p.goto(`${base}/dev/sysmap-shot.html`);
  await p.waitForFunction(() => window.shotReady, null, { timeout: 90000 });
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, o] of Object.entries(SHOTS)) {
    await p.evaluate((o) => { window.sysmapShot(o); }, o);
    const file = path.join(OUT, `${name}-3x.png`);
    await p.locator('#c').screenshot({ path: file });
    console.log(path.relative(ROOT, file));
  }
} finally { await browser.close(); srv.close(); }
