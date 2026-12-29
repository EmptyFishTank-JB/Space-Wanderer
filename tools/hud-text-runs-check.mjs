// The HUD's text and ring pictures (src/render/gfx.js textRunOf, pixelEllipse) checked in a real browser: strings drawn on a UI layer's context (hudfont.js gridContext over an OffscreenCanvas,
// as the game's UI layer) with the pictures off, then with them on (each string drawn in a first frame to be seen, a second to make its picture, a third from it), the
// three frames' pixels compared with the rectangles' own, byte for byte. Scales 1 to 3, whole and fractional offsets, opaque and faded colors, a button's glyph.
//   node tools/hud-text-runs-check.mjs [--realgpu]   -> prints the strings checked, the pictures made and drawn, and the bytes that differ (0 to pass); exit 1 on a difference
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const REAL = realGpu(process.argv.slice(2));
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (u === '/__blank') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><title>runs</title>'); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
let bad = 0;
try {
  const p = await browser.newPage();
  await p.goto(`http://127.0.0.1:${srv.address().port}/__blank`);
  const out = await p.evaluate(async () => {
    const G = await import('/src/render/gfx.js'), { gridContext } = await import('/src/flight/hudfont.js');
    const STR = ['ALT -40.0 KM', 'PRESSURE 3.28 BAR / 10', 'TANK FULL', 'FUEL 0.00 T/H', 'REDLINE BURN  \uE000 LIGHT', 'NO TARGET', '15.46986°N 57.29578°E', '0123456789 %+-:./()[]<>?!&', 'abc xyz', ''];
    const COLORS = [[120, 230, 170], [255, 200, 90], [90, 140, 255], [255, 255, 255]];
    const res = [];
    for (const k of [1, 2, 3]) for (const off of [[0, 0], [3, 2], [0.5, 0], [1, 0.25]]) for (const a of [1, 0.95, 0.6, 0.12]) {
      const draw = (on) => {
        const cv = new OffscreenCanvas(330 * k, 200 * k), g = cv.getContext('2d');
        G.TEXT_RUNS.runs.clear(); G.TEXT_RUNS.seen.clear();
        const was = G.TEXT_RUNS.real;
        if (!on) G.TEXT_RUNS.real = () => false;
        const frames = [];
        try {
          for (let f = 0; f < 3; f++) {
            g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
            gridContext(g, k);
            g.translate(off[0], off[1]);
            g.fillStyle = 'rgb(10,20,30)'; g.fillRect(0, 0, 330, 200); // (a ground under the text, so a faded string's blend shows)
            STR.forEach((s, i) => G.text(g, s, 4 + (i % 2) * 7, 4 + i * 18, COLORS[i % COLORS.length], a));
            [[6, 4], [12, 7], [20, 20], [3, 1], [30, 9.6]].forEach(([rx, ry], i) => G.pixelEllipse(g, COLORS[i % COLORS.length], 240 + (i % 2) * 31.4, 30 + i * 34, rx, ry, a)); // (the rings: pixelEllipse's pictures)
            frames.push(g.getImageData(0, 0, cv.width, cv.height).data);
          }
        } finally { G.TEXT_RUNS.real = was; }
        return frames;
      };
      const made0 = G.TEXT_RUNS.made, drawn0 = G.TEXT_RUNS.drawn;
      const A = draw(false), B = draw(true);
      let diff = 0;
      for (let f = 0; f < 3; f++) for (let i = 0; i < A[f].length; i++) if (A[f][i] !== B[f][i]) diff++;
      res.push({ k, off: off.join(','), a, diff, made: G.TEXT_RUNS.made - made0, drawn: G.TEXT_RUNS.drawn - drawn0 });
    }
    return res;
  });
  for (const r of out) { console.log(`scale ${r.k} offset ${r.off} alpha ${r.a}: pictures made ${r.made}, drawn ${r.drawn}, bytes that differ ${r.diff}`); bad += r.diff; }
  console.log(bad ? `FAILED: ${bad} bytes differ` : 'the same pixels, every case');
} finally { await browser.close(); srv.close(); }
process.exit(bad ? 1 : 0);
