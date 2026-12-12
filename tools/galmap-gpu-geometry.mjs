// The galaxy map's geometry on the graphics card against the processor, in a real browser: dev/gpu-parity.html's geometry
// section and dev/galmap-bubbles.html run headless in Chromium on SwiftShader (ANGLE's software card: the pictures are the
// same wherever it's run, but its timings are the processor's own and say nothing of a real card's).
//
//   node tools/galmap-gpu-geometry.mjs             parity of every case, the star counts and the timings
//   node tools/galmap-gpu-geometry.mjs --shots     also the screenshots, docs/galmap-markers/gpu-map-*.png (320x180 at
//                                                  deviceScaleFactor 1, and -3x: the same scaled up 3x nearest-neighbor, and
//                                                  -crop3x: a 3x crop of a region)
//   node tools/galmap-gpu-geometry.mjs --lavapipe  Mesa's lavapipe for the card (skipped where there's none)
//
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0. Exits 1 when
// a case is out of tolerance (see TOL below), a pass fell back to the processor, or the card lost mid-frame is not handled.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'galmap-markers');
const args = process.argv.slice(2), shots = args.includes('--shots'), lavapipe = args.includes('--lavapipe');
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
let launch = { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
if (lavapipe) {
  const icd = ['/usr/share/vulkan/icd.d/lvp_icd.x86_64.json', '/usr/share/vulkan/icd.d/lvp_icd.json'].find((p) => fs.existsSync(p));
  if (!icd) { console.log('skipped: no lavapipe'); process.exit(0); }
  launch = { headless: true, args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=native'], env: { ...process.env, VK_ICD_FILENAMES: icd } };
}
/** The tolerance: the share of pixels within 8 levels of the processor's, of the lit ones' brightness that matches, and the pixels lit in one picture and not the other. */
const TOL = { within8: 97, litMatch: 90, xorPct: 2.5 };
const browser = await chromium.launch(launch);
let bad = 0;
try {
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 800 } })).newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log('console:', m.text()); });
  await page.goto(`${base}/dev/gpu-parity.html?renderer=gpu`);
  await page.waitForFunction(() => window.parityGeoReady, null, { timeout: 90000 });
  const decision = await page.evaluate(() => window.parityGeo.decide());
  console.log('decision:', JSON.stringify(decision));
  if (decision.path !== 'gpu') { console.log('no WebGL2 here: the card cannot be tried'); process.exit(0); }
  const rows = await page.evaluate(() => window.parityGeo.run());
  const f = (x, d = 2) => x.toFixed(d);
  console.log('case              stars drawn/chosen  card  passes instances   same%   <=2%   <=8%  <=24%  max   lit%  litMatch%  energy  coverXor');
  for (const r of rows) {
    const c = r.cmp, ok = r.gpuUsed && !r.replayed && c.within8 >= TOL.within8 && c.litMatch >= TOL.litMatch && c.xorPct <= TOL.xorPct;
    if (!ok) bad++;
    console.log(`${r.name.padEnd(17)} ${`${r.drawnStars}/${r.stars}`.padStart(12)}  ${r.gpuUsed ? 'yes' : 'NO '}  ${String(r.passes).padStart(6)} ${String(r.instances).padStart(9)}  ${f(c.same).padStart(6)} ${f(c.within2).padStart(6)} ${f(c.within8).padStart(6)} ${f(c.within24).padStart(6)} ${String(c.max).padStart(4)} ${f(c.litPct).padStart(6)} ${f(c.litMatch).padStart(9)} ${f(c.energyRatio, 3).padStart(7)} ${String(c.xor).padStart(8)} ${ok ? '' : ' OUT OF TOLERANCE'}`);
  }
  const budgets = [3000, 6000, 12000, 24000];
  for (const name of ['sol-dense', 'sol-far', 'thal-9258', 'route-lanes']) {
    for (const budget of budgets) {
      const t = await page.evaluate(([n, b]) => window.parityGeo.time(n, b), [name, budget]);
      console.log(`timing ${name.padEnd(12)} budget ${String(budget).padStart(5)}: ${String(t.stars).padStart(5)} stars chosen, ${String(t.drawnStars).padStart(5)} drawn on screen; processor ${t.cpuMs.toFixed(1).padStart(6)} ms, card ${t.gpuMs.toFixed(1).padStart(6)} ms in all (${t.cardMs.toFixed(1)} ms in ${t.passes} passes, ${t.instances} instances)${t.onCard ? '' : ' NOT ON THE CARD'}`);
    }
  }
  const lost = await page.evaluate(() => window.parityGeo.lost());
  const lostOk = lost.before.gpu && !lost.before.replayed && !lost.during.gpu && lost.duringVsProcessor.within8 > 99 && !lost.lost.gpu && lost.after.gpu && lost.again.gpu;
  console.log(`context lost: ${JSON.stringify(lost)} ${lostOk ? 'ok: the processor draws the same picture while lost, the card again once restored' : 'NOT AS EXPECTED'}`);
  if (!lostOk) bad++;
  if (shots) {
    fs.mkdirSync(OUT, { recursive: true });
    const { GEO_SHOTS } = await import(pathToFileURL(path.join(ROOT, 'dev', 'galmap-cases.js')).href);
    const by = (n) => GEO_SHOTS.find((s) => s.name === n).o;
    // the whole map, bubbles on: the processor's own frame (its 3x3 ray blocks, 500 bubbles) against the card's (geometry and bubbles), at the game's own star budgets
    const LIST = [
      ['sol-cpu', { ...by('sol-dense'), bubbles: true, gpu: false, step: 3, cap: 500 }], ['sol-gpu', { ...by('sol-dense'), bubbles: true, gpu: true, budget: 12000 }],
      ['route-cpu', { ...by('route-lanes'), bubbles: true, gpu: false, step: 3, cap: 500 }], ['route-gpu', { ...by('route-lanes'), bubbles: true, gpu: true }],
    ];
    const CROP = { x: 96, y: 56, width: 110, height: 62 }; // (CSS px of the 320x180 canvas: the middle, where the stems, footings and the route are)
    for (const scale of [1, 3]) {
      const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: scale })).newPage();
      p.on('pageerror', (e) => console.log('page error:', e.message));
      await p.goto(`${base}/dev/galmap-bubbles.html`);
      await p.waitForFunction(() => window.galmapReady, null, { timeout: 90000 });
      for (const [name, o] of LIST) {
        const info = await p.evaluate((o) => window.galmapShot(o), o);
        const file = path.join(OUT, `gpu-map-${name}${scale === 3 ? '-3x' : ''}.png`);
        await p.locator('#c').screenshot({ path: file });
        console.log(path.relative(ROOT, file), JSON.stringify({ geoOnCard: info.geo.gpu, bubblesOnCard: info.drawn.gpu, drawnStars: info.drawnStars }));
        if (scale === 3) await p.screenshot({ path: path.join(OUT, `gpu-map-${name}-crop3x.png`), clip: CROP });
      }
    }
  }
} finally { await browser.close(); srv.close(); }
process.exit(bad ? 1 : 0);
