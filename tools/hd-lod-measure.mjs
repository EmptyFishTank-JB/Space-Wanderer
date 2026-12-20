// The LOD policy measured (README, "Models from Blender"): a fly-away of the Courser, 60 frames from 20 m to 20 km, drawn by the flight renderer on the card, with the ship's own pixels
// compared frame to frame. Three policies: the crossfade (the game's), a hard switch at the same sizes, and a hard switch at the old policy's sizes. A spike in the change at a switch
// is a pop. Writes docs/models/courser/lod-flyaway.json, lod-contact-sheet.png (the crossfade's frames) and lod-chart.png.
//
//   node tools/hd-lod-measure.mjs [--out docs/models/courser] [--frames 60]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs/models/courser'))), N = +opt('--frames', 60);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png' };
const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs';
const { chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at);
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await (await browser.newContext({ viewport: { width: 1000, height: 600 } })).newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/dev/hd-models.html`);
await p.waitForFunction(() => window.hdShots && window.hdShots.ready, null, { timeout: 180000 });
fs.mkdirSync(OUT, { recursive: true });
const SERIES = [
  { name: 'crossfade (the game)', cfg: { band: 0.25, scale: 1 }, color: '#2a7' },
  { name: 'hard switch, same sizes', cfg: { band: 0, scale: 1 }, color: '#d83' },
  { name: 'hard switch, the old sizes (90 and 26 px)', cfg: { band: 0, scale: 3.75 }, color: '#c33' },
];
const results = [];
for (const [i, s] of SERIES.entries()) {
  const r = await p.evaluate(([cfg, n, keep]) => window.hdShots.flyaway(cfg, n, 20, 20000, 2, keep), [s.cfg, N, i === 0]);
  results.push({ ...s, rows: r.rows, frames: r.frames });
  const dv = r.rows.map((x) => x.dev), steps = dv.slice(1).map((v, i) => Math.abs(v - dv[i])), at = steps.indexOf(Math.max(...steps));
  s.maxStep = results[i].maxStep = Math.max(...steps); s.at = results[i].at = r.rows[at + 1].dm;
  console.log(s.name.padEnd(44), `distance from the finest-LOD picture: up to ${Math.max(...dv).toFixed(2)}; the biggest step between frames ${s.maxStep.toFixed(2)} (at ${s.at} m)`);
}
fs.writeFileSync(path.join(OUT, 'lod-flyaway.json'), JSON.stringify(results.map((r) => ({ name: r.name, cfg: r.cfg, maxStep: r.maxStep, at: r.at, rows: r.rows })), null, 1));
// the contact sheet and the chart, composed in the page
const png = await p.evaluate(async ([res, N]) => {
  const load = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
  const frames = await Promise.all(res[0].frames.map((f) => load(f.png)));
  const cw = 160, ch = 90, cols = 10, rows = Math.ceil(frames.length / cols);
  const sheet = Object.assign(document.createElement('canvas'), { width: cols * cw, height: rows * ch });
  const g = sheet.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = '#000'; g.fillRect(0, 0, sheet.width, sheet.height);
  frames.forEach((im, i) => {
    // a crop of the picture round the ship (twice the size where the ship is small), drawn at the cell's size
    const f = res[0].frames[i], z = f.dm > 150 ? 2 : 1, sw = 320 / z, sh = 180 / z, sx = Math.min(im.width - sw, Math.max(0, f.cx - sw / 2)), sy = Math.min(im.height - sh, Math.max(0, f.cy - sh / 2));
    g.drawImage(im, sx, sy, sw, sh, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch);
    g.fillStyle = '#fff'; g.font = '9px monospace'; g.fillText(`${res[0].frames[i].dm < 1000 ? res[0].frames[i].dm.toFixed(0) + ' m' : (res[0].frames[i].dm / 1000).toFixed(1) + ' km'}`, (i % cols) * cw + 3, Math.floor(i / cols) * ch + 10);
  });
  const W = 900, H = 420, c = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.fillStyle = '#000'; x.font = '13px sans-serif';
  const L = 60, T = 30, R = W - 20, B = H - 60, all = res.flatMap((r) => r.rows.map((q) => q.dev)), ymax = Math.max(...all) * 1.1;
  const X = (dm) => L + ((Math.log(dm) - Math.log(20)) / (Math.log(20000) - Math.log(20))) * (R - L), Y = (v) => B - (v / ymax) * (B - T);
  x.strokeStyle = '#999'; x.beginPath(); x.moveTo(L, T); x.lineTo(L, B); x.lineTo(R, B); x.stroke();
  for (const d of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) { x.fillText(d >= 1000 ? d / 1000 + ' km' : d + ' m', X(d) - 14, B + 16); x.beginPath(); x.moveTo(X(d), B); x.lineTo(X(d), B + 4); x.stroke(); }
  for (let v = 0; v <= ymax; v += Math.max(1, Math.round(ymax / 5))) { x.fillText(String(v), 28, Y(v) + 4); x.beginPath(); x.moveTo(L - 4, Y(v)); x.lineTo(L, Y(v)); x.stroke(); }
  x.fillText('how far the ship\'s pixels are from the finest-LOD picture (mean luminance, 0-255), by distance (log): a step is a pop', L, 18);
  for (const [k, r] of res.entries()) {
    x.strokeStyle = r.color; x.lineWidth = 2; x.beginPath();
    r.rows.forEach((q, i) => { const px = X(q.dm), py = Y(q.dev); i === 0 ? x.moveTo(px, py) : x.lineTo(px, py); });
    x.stroke(); x.fillStyle = r.color; x.fillRect(L + 10, B + 30 + k * 0, 0, 0);
    x.fillStyle = r.color; x.fillText(`${r.name}: biggest step ${r.maxStep.toFixed(1)}`, L + 10, H - 36 + k * 14);
  }
  return { sheet: sheet.toDataURL('image/png'), chart: c.toDataURL('image/png') };
}, [results, N]);
fs.writeFileSync(path.join(OUT, 'lod-contact-sheet.png'), Buffer.from(png.sheet.split(',')[1], 'base64'));
fs.writeFileSync(path.join(OUT, 'lod-chart.png'), Buffer.from(png.chart.split(',')[1], 'base64'));
await browser.close(); srv.close();
