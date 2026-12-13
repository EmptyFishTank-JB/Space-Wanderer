// The main menu's scenes, photographed and timed: dev/menuscene.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), the game's own MenuBackdrop and menu text. Writes docs/menuscenes/<name>_1x.png
// at deviceScaleFactor 1 (the 320x180 raster itself) and <name>_3x.png (the same picture, upscaled 3x nearest-neighbor).
//
//   node tools/menuscene-shots.mjs 6:12.5:new-pulsar-beam 19:7:new-storm-strike    scene:time:name, any number of them
//   node tools/menuscene-shots.mjs --time 6 19 20 21                            the render time of those scenes (ms)
//   --out DIR changes where the pictures go (default docs/menuscenes); --menu=0 leaves the menu's words off
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), timing = args.includes('--time'), menu = args.includes('--menu=0') ? '0' : '1';
const oi = args.indexOf('--out'), OUT = oi >= 0 ? path.resolve(args[oi + 1]) : path.join(ROOT, 'docs', 'menuscenes');
const rest = args.filter((a, i) => !a.startsWith('--') && (oi < 0 || i !== oi + 1));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  if (timing) {
    for (const n of rest.filter((a) => /^\d+$/.test(a))) {
      const page = await (await browser.newContext({ viewport: { width: 320, height: 180 } })).newPage();
      page.on('pageerror', (e) => console.log('page error:', e.message));
      await page.goto(`${base}/dev/menuscene.html?menuscene=${n}&menu=${menu}`);
      await page.waitForFunction(() => window.menuReady, null, { timeout: 120000 });
      const r = await page.evaluate(() => window.menuTime(0, 30, 0.4));
      console.log(`scene ${n} ${await page.evaluate(() => window.__menuScene.id)}: median ${r.median.toFixed(1)} ms, p95 ${r.p95.toFixed(1)}, max ${r.max.toFixed(1)}, min ${r.min.toFixed(1)}`);
      await page.close();
    }
  } else {
    fs.mkdirSync(OUT, { recursive: true });
    for (const scale of [1, 3]) {
      for (const spec of rest) {
        const [n, t, name] = spec.split(':');
        const page = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: scale })).newPage();
        page.on('pageerror', (e) => console.log('page error:', e.message));
        page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()); });
        await page.goto(`${base}/dev/menuscene.html?menuscene=${n}&t=${t}&menu=${menu}&shot=1`);
        await page.waitForFunction(() => window.menuReady, null, { timeout: 120000 });
        const file = path.join(OUT, `${name}_${scale}x.png`);
        await page.locator('#c').screenshot({ path: file });
        console.log(path.relative(ROOT, file));
        await page.close();
      }
    }
  }
} finally { await browser.close(); srv.close(); }
