// The Milky Way on the galaxy map at every zoom (docs/galmap-mw/README.md): the game's own drawGalaxy through dev/galmap-stage3.html
// (the 1X picture, 320 x 180, on the card's whole-map path), for a Milky Way career's stars, from the local bubble round Sol out to the
// whole galaxy face-on and edge-on, in the standard view and the REALISTIC one, and a contact sheet of them all.
//
//   node tools/galmap-mw-shots.mjs [--realgpu] [--out dir] [--views a,b] [--modes std,real] [--scale 1|3] [--sheet name.png] [--perf N] [--json out.json]
//     --out     where the shots go (default docs/galmap-mw/after): <view>-<mode>.png, and sheet.png
//     --model   the map's version (milkyway.js MW_MODELS: milky-way-v1, an old career's; milky-way-v2, a new one's, the default)
//     --perf    instead of shots: N frames of each view (std) with the camera turning (stage3.measure: nothing reused), the median frame (ms), the
//               card's share, the draw calls and the readbacks, processor pictures and uploads a frame (all must stay 0 but the draws)
// Prints each shot's path and its mean brightness. Exits 0 with 'skipped' where there is no Playwright.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realGpu, loadChromium, launchOptions } from './browser-launch.mjs';
import { decodePng, encodePng } from './png.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), MODEL = opt('--model', ''), OUT = path.resolve(ROOT, opt('--out', 'docs/galmap-mw/after')), SCALE = Number(opt('--scale', 1));
/** The views: the camera (focus ly, yaw, pitch, dist ly), from the local bubble out. */
export const VIEWS = {
  'local-60': { focus: [0, 0, 0], yaw: -1.2, pitch: 0.45, dist: 60 },
  'near-400': { focus: [0, 0, 0], yaw: -1.2, pitch: 0.5, dist: 400 },
  'mid-1200': { focus: [0, 0, 0], yaw: -1.2, pitch: 0.55, dist: 1200 },
  'region-3000': { focus: [0, 0, 0], yaw: -1.2, pitch: 0.6, dist: 3000 },
  'spur-12000': { focus: [0, 0, 0], yaw: -1.2, pitch: 0.8, dist: 12000 },
  'arms-30000': { focus: [8000, 0, 0], yaw: -1.2, pitch: 0.9, dist: 30000 },
  'whole-face': { focus: [26000, 0, 0], yaw: -1.57, pitch: 1.45, dist: 120000 },
  'whole-tilt': { focus: [26000, 0, 0], yaw: -0.9, pitch: 0.35, dist: 90000 },
  'whole-edge': { focus: [26000, 0, 0], yaw: -0.4, pitch: 0.05, dist: 100000 },
};
const MODES = { std: {}, real: { realistic: true } };
const PERF = Number(opt('--perf', 0)), JSON_OUT = opt('--json', '');
const views = opt('--views', '') ? opt('--views', '').split(',') : Object.keys(VIEWS), modes = opt('--modes', 'std,real').split(',');
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.bin': 'application/octet-stream' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const tiles = [];
try {
  fs.mkdirSync(OUT, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: SCALE });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/dev/galmap-stage3.html?renderer=gpu`);
  await p.waitForFunction(() => window.stage3Ready, null, { timeout: 180000 });
  if (MODEL) console.log('map version:', await p.evaluate(async (m) => (await import('/src/space/milkyway.js')).setGalaxyModel(m), MODEL));
  if (PERF) {
    const rows = [];
    for (const view of views) {
      const o = { ...VIEWS[view], here: [0, 0, 0], bubbles: false, landmarkStars: true, budget: 12000 + Object.keys(VIEWS).indexOf(view) * 2, frames: PERF };
      // (with the field stars and without, alternating runs of 4 frames in the same page, so the machine's own drift falls on both alike; a base
      // checkout without the field: 'off' is the same as 'on')
      const runs = { on: [], off: [] };
      let last = null;
      for (let k = 0; k < PERF / 4; k++) for (const on of [true, false]) {
        const r = await p.evaluate(async ([oo, onn, from]) => { const g = await import('/src/render/gpu/galdisk-gl.js'); if (g.fieldStars) g.fieldStars.on = onn; const x = window.stage3.measure('galaxy-whole', { ...oo, frames: 4, from }); delete x.frameRows; delete x.worst; return x; }, [o, on, k * 4]);
        runs[on ? 'on' : 'off'].push(...r.perFrame); if (on) last = r;
      }
      const med = (a) => { const v = a.slice().sort((x, y) => x - y); return v[v.length >> 1]; }, r = last, on = med(runs.on), off = med(runs.off);
      rows.push({ view, msOn: on, msOff: off, field: on - off, draws: r.draws, readPixels: r.readPixels, getImageData: r.getImageData, pictures: r.pictures, buffers: r.buffers, tables: r.tables, recMs: r.recMs });
      console.log(`${view.padEnd(12)} ms ${on.toFixed(2).padStart(7)} (field off ${off.toFixed(2).padStart(7)}: the field ${(on - off).toFixed(2).padStart(6)})  draws ${r.draws}  readPixels ${r.readPixels}  getImageData ${r.getImageData}  pictures ${r.pictures}  buffers ${r.buffers}  tables ${r.tables}`);
    }
    if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ real: REAL, model: MODEL || 'default', rows }, null, 1));
    await ctx.close();
    await browser.close(); srv.close();
    process.exit(0);
  }
  for (const view of views) for (const mode of modes) {
    // (the budget the card's, 12,000, plus the view's place in the list: the harness keeps one star field a budget, and a field left from another view would fade out in this one)
    const o = { ...VIEWS[view], ...MODES[mode], here: [0, 0, 0], bubbles: false, landmarkStars: true, frames: 4, budget: 12000 + Object.keys(VIEWS).indexOf(view) * 2 + (mode === 'real' ? 1 : 0) };
    await p.evaluate(([oo]) => window.stage3.shot('galaxy-whole', oo), [o]);
    const png = await p.locator('#c').screenshot(), file = path.join(OUT, `${view}-${mode}.png`);
    fs.writeFileSync(file, png);
    const img = decodePng(png), ch = img.data.length / (img.w * img.h);
    let sum = 0;
    for (let i = 0; i < img.w * img.h; i++) sum += (img.data[i * ch] + img.data[i * ch + 1] + img.data[i * ch + 2]) / 3;
    tiles.push({ view, mode, img });
    console.log(`${path.relative(ROOT, file)}  mean ${(sum / (img.w * img.h)).toFixed(1)}`);
  }
  await ctx.close();
} finally { await browser.close(); srv.close(); }
// the sheet: a row a view, a column a mode
const tw = tiles[0].img.w, th = tiles[0].img.h, cols = modes.length, rows = views.length, W = tw * cols + 4 * (cols - 1), H = th * rows + 4 * (rows - 1);
const sheet = new Uint8Array(W * H * 4);
for (let i = 0; i < W * H; i++) { sheet[i * 4] = sheet[i * 4 + 1] = sheet[i * 4 + 2] = 40; sheet[i * 4 + 3] = 255; }
tiles.forEach((t, k) => {
  const c = modes.indexOf(t.mode), r = views.indexOf(t.view), ch = t.img.data.length / (t.img.w * t.img.h);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { const o = ((r * (th + 4) + y) * W + c * (tw + 4) + x) * 4, s = (y * tw + x) * ch; sheet[o] = t.img.data[s]; sheet[o + 1] = t.img.data[s + 1]; sheet[o + 2] = t.img.data[s + 2]; }
  void k;
});
const sheetFile = path.join(OUT, opt('--sheet', 'sheet.png'));
fs.writeFileSync(sheetFile, encodePng({ w: W, h: H, data: sheet }));
console.log(`${path.relative(ROOT, sheetFile)}  (${cols} x ${rows})`);
