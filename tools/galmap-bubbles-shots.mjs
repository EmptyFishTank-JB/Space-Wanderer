// The galaxy map's 3D faction bubbles, photographed: dev/galmap-bubbles.html in headless Chromium (Playwright from
// $PLAYWRIGHT or /opt/node-tools/node_modules/playwright), the game's own drawGalaxy and drawBubbles over the Milky Way's
// own stars (the real seed) or a made-up layout. Writes docs/galmap-markers/bubbles3d-*.png at deviceScaleFactor 1 (the
// 320x180 raster itself) and *-3x.png (the same, upscaled 3x nearest-neighbor, as the game's canvas is shown).
//
//   node tools/galmap-bubbles-shots.mjs            all the shots
//   node tools/galmap-bubbles-shots.mjs behind     those named (any part of the name)
//   node tools/galmap-bubbles-shots.mjs --time     also time the redraws on the page (ms, medians)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'galmap-markers');
const args = process.argv.slice(2), timing = args.includes('--time'), want = args.filter((a) => !a.startsWith('--'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }

const { SHOTS } = await import(pathToFileURL(path.join(ROOT, 'dev', 'galmap-cases.js')).href); // (the cases: dev/galmap-cases.js)

const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch();
fs.mkdirSync(OUT, { recursive: true });
try {
  for (const scale of [1, 3]) {
    const page = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: scale })).newPage();
    page.on('pageerror', (e) => console.log('page error:', e.message));
    await page.goto(`${base}/dev/galmap-bubbles.html`);
    await page.waitForFunction(() => window.galmapReady, null, { timeout: 60000 });
    for (const s of SHOTS) {
      if (want.length && !want.some((w) => s.name.includes(w))) continue;
      const info = await page.evaluate((o) => window.galmapShot(o), s.o);
      const file = path.join(OUT, `bubbles3d-${s.name}${scale === 3 ? '-3x' : ''}.png`);
      await page.locator('#c').screenshot({ path: file });
      console.log(path.relative(ROOT, file), JSON.stringify(info));
    }
    if (timing && scale === 1) {
      // the bubbles' own cost (ms, median of 9 redraws each a drift step apart) at each ray step, and what the game's own pick (the step that fits 8 ms) is
      for (const s of SHOTS) {
        if (want.length && !want.some((w) => s.name.includes(w))) continue;
        const row = [];
        for (const step of [1, 2, 3, 0]) {
          const r = await page.evaluate(([o, step]) => { const t = [], st = []; for (let i = 0; i < 11; i++) { const r = window.galmapShot({ ...o, step, t: 2 + i * 0.2 }); if (i > 1) { t.push(r.drawn.ms); st.push(r.drawn.step); } } t.sort((a, b) => a - b); return { ms: t[4], step: st[4], n: window.galmapShot({ ...o, step, t: 9 }).drawn.n }; }, [s.o, step]);
          row.push(`${step ? `step ${step}` : 'auto'} ${r.ms.toFixed(1)} ms${step ? '' : ` (step ${r.step})`}`);
          if (step === 1) row.push(`${(await page.evaluate((o) => window.galmapShot({ ...o, step: 1 }).drawn, s.o)).n} bubbles`);
        }
        console.log(`${s.name}: ${row.join(', ')}`);
      }
    }
  }
} finally { await browser.close(); srv.close(); }
