// The card's sky (src/flight/gpu-sky.js) against the processor's drawSky, through the game's own GraphicsRenderer.drawSky: the same inputs drawn both ways in headless Chromium, the
// pixels compared, and the frame's trips read (no upload, no readback but the capture).
//   node tools/gpu-sky-check.mjs [--realgpu] [--shots DIR]     (DIR/<scene>.png: the processor's, the card's side by side)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { encodePng } from './png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), args = process.argv.slice(2);
const SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const chromium = await loadChromium();
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (u === '/blank.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><title>sky</title>'); }
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': /\.m?js$/.test(file) ? 'text/javascript' : /\.json$/.test(file) ? 'application/json' : 'application/octet-stream' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(realGpu()));
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.goto(`http://127.0.0.1:${srv.address().port}/blank.html`);
const out = await page.evaluate(async () => {
  const [{ GraphicsRenderer }, { SpaceRenderer }, { GpuFrame, zModeFor }, S] = await Promise.all([import('/src/flight/render-post.js'), import('/src/flight/render.js'), import('/src/render/gpu/frame.js'), import('/src/flight/gpu-sky.js')]);
  const gl = document.createElement('canvas').getContext('webgl2', { antialias: false });
  const mode = zModeFor(gl, ''), dev = { gl, zMode: mode, generation: 0, lost: false };
  const stars = Array.from({ length: 900 }, (_, i) => ({ az: i * 2.39996, el: Math.asin(((i * 0.6180339) % 1) * 2 - 1), c: [255, 235 - (i % 60), 200 + (i % 55)], m: (i % 66) / 10 - 0.5 }));
  const band = Array.from({ length: 2500 }, (_, i) => { const a = i * 0.137, z = 0.12 * Math.sin(i * 7.7); const l = Math.hypot(Math.cos(a), Math.sin(a), z); return { d: [Math.cos(a) / l, Math.sin(a) / l, z / l], c: [180, 185, 210], a: 0.12 + (i % 7) * 0.03 }; });
  const sky = { stars, band: { points: band, field: 1 }, nebulae: [{ az: 0.1, el: 0.05, ang: 0.35, color: '#8866aa', bright: 1, id: 'a' }, { az: -0.3, el: -0.1, ang: 0.2, color: '#4488aa', bright: 1, id: 'b' }], asterisms: [{ name: 'The Kite', stars: [{ az: -0.2, el: 0.1 }, { az: 0.05, el: 0.2 }, { az: 0.3, el: 0.05 }, { az: 0.05, el: -0.15 }] }] };
  const cam = { p: [0, 0, 0], f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] }, norm = (v) => v.map((x) => x / Math.hypot(...v));
  const scenes = [
    ['space', null],
    ['day', { up: [0, 0, 1], L: norm([1, 0.2, 0.3]), c: [90, 140, 220], k: 0.7, fs: 1 }],
    ['dusk', { up: [0, 0, 1], L: norm([1, -0.3, 0.02]), c: [200, 120, 80], k: 0.25, fs: 0.6 }],
  ];
  const results = [];
  for (const [name, air] of scenes) {
    const o = { cam, sky, t: 0, scene: { sys: { id: 'check', star: {} }, star: {} }, post: {} };
    const cpu = new SpaceRenderer(); cpu.o = o; cpu.R.beginBasis([0, 0, 0], cam.f, cam.r, cam.u); cpu.drawSky(o, air);
    const card = new GraphicsRenderer(); card.o = o; card.R.beginBasis([0, 0, 0], cam.f, cam.r, cam.u);
    const F = new GpuFrame(gl, mode); F.size(card.R.w, card.R.h); F.deferred = true; F.where = 'cpu'; F.resetCounts(); card.F = F; card.G = { X: null }; card.leftovers = {};
    const drawer = new S.GpuSky(dev); S.setGpuSkyForTest(drawer);
    card.drawSky(o, air);
    const counts = { ...F.counts, pictures: F.pictures || 0 }, got = F.capture(), want = cpu.R.bytes, w = cpu.R.w, h = cpu.R.h;
    let le1 = 0, worst = 0, sum = 0;
    for (let i = 0; i < w * h * 4; i += 4) { const d = Math.max(Math.abs(got[i] - want[i]), Math.abs(got[i + 1] - want[i + 1]), Math.abs(got[i + 2] - want[i + 2])); if (d <= 1) le1++; worst = Math.max(worst, d); sum += d; }
    const t = (fn) => { const a = performance.now(); for (let i = 0; i < 30; i++) fn(); gl.finish(); return +((performance.now() - a) / 30).toFixed(2); };
    results.push({ name, w, h, le1: +((100 * le1) / (w * h)).toFixed(3), worst, mean: +(sum / (w * h)).toFixed(4), counts, labels: (card.figureLabels || []).length === (cpu.figureLabels || []).length, points: drawer.last ? drawer.last.points : -1, err: drawer.error,
      cpuMs: t(() => { cpu.skyKept = null; cpu.R.beginBasis([0, 0, 0], cam.f, cam.r, cam.u); cpu.drawSky(o, air); }), cardMs: t(() => { F.where = 'cpu'; card.drawSky(o, air); }), cpu: Array.from(want), card: Array.from(got) });
  }
  return { results, renderer: gl.getParameter(gl.RENDERER) };
});
console.log(`card: ${out.renderer}${realGpu() ? '' : ' (SwiftShader: the processor standing in for a card; its times are not a card\'s)'}`);
let failed = false;
for (const r of out.results) {
  const ok = r.le1 >= 99 && r.counts.uploads === 0 && r.counts.readPixels === 0 && !r.counts.pictures && r.labels;
  failed ||= !ok;
  if (r.err) console.log(r.err); console.log(`${ok ? 'PASS' : 'FAIL'} ${r.name}: ${r.le1}% of pixels within 1 level (worst ${r.worst}, mean ${r.mean}); ${r.points} points; uploads ${r.counts.uploads}, readPixels ${r.counts.readPixels}, pictures ${r.counts.pictures || 0}; processor ${r.cpuMs} ms, card ${r.cardMs} ms`);
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    const W = r.w * 2 + 4, both = new Uint8Array(W * r.h * 4).fill(255);
    for (let y = 0; y < r.h; y++) { both.set(r.cpu.slice(y * r.w * 4, (y + 1) * r.w * 4), y * W * 4); both.set(r.card.slice(y * r.w * 4, (y + 1) * r.w * 4), (y * W + r.w + 4) * 4); }
    fs.writeFileSync(path.join(SHOTS, `${r.name}.png`), encodePng({ w: W, h: r.h, data: both }));
  }
}
await browser.close(); srv.close();
process.exit(failed ? 1 : 0);
