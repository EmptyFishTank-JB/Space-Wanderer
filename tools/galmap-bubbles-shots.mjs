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

const AMBER = 'lantern', BLUE = 'meridian', PURPLE = 'cobalt';
const D = 0.6; // (a little off the plane's tilt so the bubbles' stems read)
/** The shots: name, the page's options. The user's spot: Thal 9258 (a Meridian frontier outpost, the Mbeki Liberation Front's blue bubble) among the Lantern Worlds. */
const THAL = [-75.1, 297, 60.9];
const SHOTS = [
  ...[['a', -1.9, 0.5, 22], ['b', -2.6, 0.3, 22], ['c', -0.9, 0.75, 26], ['d', 0.2, 0.2, 30]].map(([k, yaw, pitch, dist]) => ({ name: `real-thal-${k}`, o: { real: true, focus: THAL, yaw, pitch, dist, pick: THAL } })),
  // a blue bubble in front of separate amber and purple ones: the nearer shows the farther through it, and no wall between them
  ...[['a', 0.0, 0.18], ['b', 0.5, 0.3], ['c', 1.0, 0.45], ['d', -0.5, 0.12]].map(([k, yaw, pitch]) => ({ name: `behind-${k}`, o: { focus: [0, 8, 0], yaw, pitch, dist: 38, synthetic: [
    { pos: [0, 0, 0], faction: BLUE, r: 4.5 }, { pos: [3, 15, 1], faction: AMBER, r: 4 }, { pos: [-2.5, 22, -1], faction: PURPLE, r: 3.6 }, { pos: [8, 9, 0], faction: AMBER, r: 2.6 }] } })),
  // a real contact in 3D: a wall on the radical plane, clipped to the lens (and a third bubble meeting both)
  ...[['a', 0.3, 0.35], ['b', 1.2, 0.5], ['c', -0.6, 0.25]].map(([k, yaw, pitch]) => ({ name: `wall-${k}`, o: { focus: [3, 1, 0], yaw, pitch, dist: 28, synthetic: [
    { pos: [0, 0, 0], faction: BLUE, r: 4.5 }, { pos: [6, 0, 0.5], faction: AMBER, r: 4 }, { pos: [3, 5, -0.5], faction: PURPLE, r: 3.2 }] } })),
  // one faction's bubbles overlapping: one union, no seam inside
  ...[['a', 0.4, 0.35], ['b', 1.4, 0.2]].map(([k, yaw, pitch]) => ({ name: `merge-${k}`, o: { focus: [1, 1, 0], yaw, pitch, dist: 26, synthetic: [
    { pos: [0, 0, 0], faction: BLUE, r: 4 }, { pos: [5, 0.5, 0], faction: BLUE, r: 3.4 }, { pos: [2.5, 4, 1], faction: BLUE, r: 3 }, { pos: [-4, -3, 0], faction: BLUE, r: 2.4 }, { pos: [12, -2, 1], faction: AMBER, r: 3 }] } })),
  { name: 'real-sol', o: { real: true, focus: [0, 0, 0], yaw: -1.2, pitch: 0.45, dist: 60 } },
];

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
