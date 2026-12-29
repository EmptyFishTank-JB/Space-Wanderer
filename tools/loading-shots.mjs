// The loading screen (src/ui/loading.js), seen from a cold start: the game opened with ?loading=1 in headless Chromium (SwiftShader, with ?gpureal=1 so every pass of a
// real card is warmed; --software for the processor's path), screenshots of the screen part way through at render scale 1 and 2, the station's box on the picture, how
// the bar moved, and the screen's own report (how long it was up, each warmed item's time and result).
//   node tools/loading-shots.mjs [--out docs/loading] [--scales 1,2] [--software] [--realgpu] [--viewport 960x540] [--at 0.35]
//   --realgpu   the machine's installed Chrome on its real card (tools/browser-launch.mjs; SW_BROWSER, SW_ANGLE); without ?gpureal (a real card is a real card)
// Frame times here are SwiftShader's.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { decodePng } from './png.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const OUT = opt('--out', 'docs/loading'), SCALES = opt('--scales', '1,2').split(',').map(Number), SOFT = flag('--software'), REAL = realGpu(args), VP = opt('--viewport', '960x540').split('x').map(Number), AT = Number(opt('--at', 0.35));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(path.join(ROOT, OUT), { recursive: true });

/** The station's box on a screenshot: the lit pixels in the picture's top 52% (above the name), in 320 x 180 picture pixels. */
function stationBox(png, w, h) {
  const { data } = decodePng(png), sx = w / 320, sy = h / 180;
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < Math.floor(h * 0.52); y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; if (data[k] + data[k + 1] + data[k + 2] > 60) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return x1 < 0 ? null : { x: +(x0 / sx).toFixed(1), y: +(y0 / sy).toFixed(1), w: +((x1 - x0 + 1) / sx).toFixed(1), h: +((y1 - y0 + 1) / sy).toFixed(1) };
}

const summary = [];
for (const scale of SCALES) {
  const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } });
  await ctx.addInitScript((s) => { try { localStorage.clear(); localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.renderScale', String(s)); } catch { /* fine */ } }, scale);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  const q = SOFT ? '&renderer=cpu' : `&renderer=gpu${REAL ? '' : '&gpureal=1'}`;
  const t0 = Date.now();
  await p.goto(`http://127.0.0.1:${srv.address().port}/?loading=1${q}`);
  await p.waitForFunction(() => window.__loading && window.__loading.frames > 1, null, { timeout: 180000 });
  const track = [];
  let shot = false, done = false;
  for (let i = 0; i < 6000 && !done; i++) {
    const st = await p.evaluate(() => { const L = window.__loading; return { f: L.plan.fraction, shown: L.shown, units: L.plan.units, done: L.plan.unitsDone, label: L.label, onCard: false }; });
    track.push({ s: +((Date.now() - t0) / 1000).toFixed(1), f: +st.f.toFixed(3), label: st.label });
    if (!shot && (st.f >= AT || !st.shown)) {
      shot = true;
      const file = path.join(ROOT, OUT, `loading-${SOFT ? 'software' : 'gpu'}-${scale}x.png`);
      const png = await p.screenshot({ path: file, timeout: 240000 });
      summary.push({ scale, shot: path.relative(ROOT, file), at: st.f, station: stationBox(png, VP[0], VP[1]) });
    }
    if (!st.shown) done = true; else await p.waitForTimeout(100);
  }
  const rep = await p.evaluate(() => window.__loading.report());
  console.log(JSON.stringify({ scale, software: SOFT, real: REAL, wallS: +((Date.now() - t0) / 1000).toFixed(1), report: rep, track: track.filter((_, i) => i % 10 === 0) }));
  await ctx.close();
}
console.log(JSON.stringify({ shots: summary }));
await browser.close(); srv.close();
