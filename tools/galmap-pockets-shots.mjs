// The galaxy map's filled pockets, photographed: dev/galmap-bubbles.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), the game's own drawGalaxy (the territory as haze since the bubble view was removed, 2026-12-29). Each case of dev/galmap-cases.js
// POCKET_SHOTS (and the real view near Sol) is drawn twice, before (close: 0, no fill: what the map drew until now) and after
// (the default closing size, render/bubblefill.js), by the processor at ray step 1. Writes docs/galmap-markers/pockets-*.png at
// deviceScaleFactor 1 (the 320x180 raster itself) and *-3x.png (a 3x capture, cropped to the bubble for the made-up cases: the same
// shot at three times the pixels, as the game's canvas is shown).
//
//   node tools/galmap-pockets-shots.mjs            all the shots
//   node tools/galmap-pockets-shots.mjs tunnel     those named (any part of the name)
//   node tools/galmap-pockets-shots.mjs --gpu      the card's picture instead (SwiftShader here)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'galmap-markers');
const args = process.argv.slice(2), gpu = args.includes('--gpu'), want = args.filter((a) => !a.startsWith('--'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const { POCKET_SHOTS, POCKET_REAL, SHOTS } = await import(pathToFileURL(path.join(ROOT, 'dev', 'galmap-cases.js')).href);
// the real views near Sol: the dense Sol view (the Meridian bubble round Sol is a sponge of overlapping spheres and voids), close in on two real pockets
const SOL = SHOTS.find((s) => s.name === 'real-sol').o;
const LIST = [...POCKET_SHOTS, ...POCKET_REAL, { name: 'pocket-real-sol-far', o: { ...SOL, dist: 60 } }];

const CROP = { x: 50, y: 40, width: 110, height: 105 }; // (the 3x files of the made-up cases are cropped to the bubble: 330 x 315 px; css px of the 320 x 180 canvas, which the page puts at the top left)
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch(gpu ? { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {});
fs.mkdirSync(OUT, { recursive: true });
try {
  for (const scale of [1, 3]) {
    const page = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: scale })).newPage();
    page.on('pageerror', (e) => console.log('page error:', e.message));
    await page.goto(`${base}/dev/galmap-bubbles.html`);
    await page.waitForFunction(() => window.galmapReady, null, { timeout: 60000 });
    for (const s of LIST) {
      if (want.length && !want.some((w) => s.name.includes(w))) continue;
      for (const [tag, extra] of [['before', { close: 0 }], ['after', {}]]) {
        const info = await page.evaluate((o) => window.galmapShot(o), { ...s.o, gpu, ...(gpu ? {} : { step: 1, cap: 1e9 }), ...extra });
        const file = path.join(OUT, `pockets-${s.name.replace(/^pocket-/, '')}-${tag}${scale === 3 ? '-3x' : ''}.png`);
        if (scale === 3 && !s.name.includes('real')) await page.screenshot({ path: file, clip: CROP }); else await page.locator('#c').screenshot({ path: file });
        console.log(path.relative(ROOT, file), JSON.stringify({ n: info.drawn.n, walls: info.drawn.walls, regions: info.drawn.fillRegions, fillMs: Math.round(info.drawn.fillMs), ms: Math.round(info.drawn.ms) }));
      }
    }
  }
} finally { await browser.close(); srv.close(); }
