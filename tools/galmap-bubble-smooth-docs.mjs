// The before and after screenshots of the bubbles' smoothing for docs/bubble-smooth/ (deviceScaleFactor 3, SwiftShader for the card):
//   node tools/galmap-bubble-smooth-docs.mjs
// before: the 'shade' mode the game drew since the card's default went to it (the outline keeps a crease at each seam); after: the game's default now
// (BUBBLE SMOOTHING auto: the card marches, the processor marches once the camera has stood still). The views: a seam close-up (two bubbles of one
// faction), Sol, and a gap bridge (two bubbles a fraction of the join apart); each on the processor ('cpu') and on the card ('gpu').
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'bubble-smooth');
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  fs.mkdirSync(OUT, { recursive: true });
  const { SHOTS, SMOOTH_SHOTS, POCKET_SHOTS } = await import(pathToFileURL(path.join(ROOT, 'dev', 'galmap-cases.js')).href);
  const by = (list, n) => list.find((s) => s.name === n).o;
  const peanut = by(SMOOTH_SHOTS, 'smooth-peanut-a'), sol = by(SHOTS, 'real-sol');
  const VIEWS = [
    ['seam', { ...peanut, dist: 9, yaw: 0.9, pitch: 0.2 }],
    ['sol', sol],
    ['bridge', { ...by(POCKET_SHOTS, 'pocket-bridge'), dist: 14 }],
  ];
  const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 })).newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/dev/galmap-bubbles.html`);
  await p.waitForFunction(() => window.galmapReady, null, { timeout: 90000 });
  for (const [view, o] of VIEWS) for (const gpu of [false, true]) for (const when of ['before', 'after']) {
    // before: forced 'shade'; after: no forcing, the game's own choice, drawn 8 frames on one camera (the processor's auto marches from the 7th: it has stood still)
    const extra = { gpu, step: 1, cap: gpu ? 0 : 1e9, territory: 'bubbles', fillSync: true, frames: 8, ...(when === 'before' ? { smoothMode: 'shade' } : {}) };
    const info = await p.evaluate((x) => window.galmapShot(x), { ...o, ...extra });
    const file = path.join(OUT, `${view}-${gpu ? 'gpu' : 'cpu'}-${when}-3x.png`);
    await p.locator('#c').screenshot({ path: file });
    console.log(path.relative(ROOT, file), JSON.stringify({ gpu: info.drawn.gpu, mode: info.drawn.smoothUsed, step: info.drawn.step, ms: +info.drawn.ms.toFixed(1) }));
  }
} finally { await browser.close(); srv.close(); }
