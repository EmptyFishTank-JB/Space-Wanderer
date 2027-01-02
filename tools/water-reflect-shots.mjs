// Water reflections, before and after (docs/water-reflect/README.md): dev/water-reflect.html in headless Chromium on the card (SwiftShader here: its times are the emulation's, not a card's;
// the machine's own card with --realgpu, tools/browser-launch.mjs), each viewpoint drawn with the reflections off (before) and at a level (after, HIGH by default), at 1X by default.
//   node tools/water-reflect-shots.mjs [--realgpu] [--out docs/water-reflect] [--scale 1] [--level high] [--debug] [--times] [names...]
//   -> <out>/<name>-before.png, <name>-after.png (960 x 540: the 320 x 180 picture three times up), <name>-pair.png (the two cells side by side, 1X), and with --debug <name>-view.png and
//      <name>-resolve.png (the reflected view and the resolve's texture: premultiplied, black where nothing is reflected); --times: each viewpoint's frame time (ms, median of 7, the card
//      finished each frame) with the reflections off, low and high, and the reflection's numbers (stats.reflect). Every picture prints the frame's syncs and readbacks (none wanted).
//   --times options: --frames N (timed frames a level, 30), --warm N (frames drawn first at each level and not timed, 12: a pass's first draws ask the card for errors, which waits on it, and
//      its caches fill), --levels off,high (the levels, off,low,high by default), --parts (the section timer: processor and card time of the reflected view's parts, its ground, its models,
//      the rest of it, the resolve, and the main view's ground and models; the card's by EXT_disjoint_timer_query_webgl2 where the browser has it, read once ready: nothing waits on the card).
//      Each level prints the frame's median, p90, p99, worst and frames over 16.7 ms, the processor's median (before the card is waited for) and the reflection's processor time.
// Names: pill, hover, station, station-night, coast, sunset, lake (all, by default).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { decodePng, encodePng } from './png.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(ROOT, opt('--out', 'docs/water-reflect')), SCALE = Number(opt('--scale', '1')), LEVEL = opt('--level', 'high'), DEBUG = args.includes('--debug'), TIMES = args.includes('--times');
const FRAMES = Number(opt('--frames', '30')), WARM = Number(opt('--warm', '12')), LEVELS = opt('--levels', 'off,low,high').split(','), PARTS = args.includes('--parts');
const names = args.filter((a, i) => !a.startsWith('--') && !['--out', '--scale', '--level', '--frames', '--warm', '--levels'].includes(args[i - 1]));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.webmanifest': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const real = realGpu(args), browser = await chromium.launch(launchOptions(real));
const png = (url) => Buffer.from(url.split(',')[1], 'base64');
/** The 1X cells of two 3X pictures side by side, 2 px apart. */
function pair(a, b) {
  const A = decodePng(a), B = decodePng(b), k = Math.round(A.w / (320 * SCALE)) || 1, w = A.w / k, h = A.h / k, W = 2 * w + 2, out = new Uint8Array(W * h * 4).fill(255);
  [A, B].forEach((im, j) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = ((y * k + (k >> 1)) * im.w + x * k + (k >> 1)) * 4, d = (y * W + j * (w + 2) + x) * 4; out[d] = im.data[s]; out[d + 1] = im.data[s + 1]; out[d + 2] = im.data[s + 2]; } });
  return encodePng({ w: W, h, data: out });
}
/** A capture's RGBA bytes as a PNG, k times up; alpha: shown as the color over black by (1 - a) (the resolve's sky share) where asked. */
function dump(D, bytes, k = 3, skyShare = false) {
  const { w, h } = D, out = new Uint8Array(w * k * h * k * 4);
  for (let y = 0; y < h * k; y++) for (let x = 0; x < w * k; x++) {
    const s = ((Math.floor(y / k)) * w + Math.floor(x / k)) * 4, d = (y * w * k + x) * 4, m = skyShare ? 1 - bytes[s + 3] / 255 : 1;
    out[d] = bytes[s] * m; out[d + 1] = bytes[s + 1] * m; out[d + 2] = bytes[s + 2] * m; out[d + 3] = 255;
  }
  return encodePng({ w: w * k, h: h * k, data: out });
}
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver|404/.test(m.text())) console.log('console:', m.text().slice(0, 900)); });
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:${srv.address().port}/dev/water-reflect.html?renderer=gpu&gpusea=1&gpuground=1&gpufx=1${real ? '' : '&gpureal=1'}`);
  await page.waitForFunction(() => window.wrReady, null, { timeout: 3600000, polling: 1000 });
  console.log(`ready in ${((Date.now() - t0) / 1000).toFixed(0)} s${real ? '' : ' (SwiftShader: every time below is the emulation\'s)'}`);
  const list = names.length ? names : await page.evaluate(() => window.waterReflect.names);
  fs.mkdirSync(OUT, { recursive: true });
  const line = (name, tag, r) => console.log(`${name.padEnd(14)} ${tag.padEnd(6)} ${String(r.ms).padStart(7)} ms  sun ${r.sunDeg} deg  sea ${r.sea ? r.sea.ok || r.sea.reason : '-'} lakes ${r.lakes ? r.lakes.ok : '-'} ground ${r.ground}  syncs ${JSON.stringify(r.syncs)} readbacks ${r.readbacks} uploads ${r.uploads}  reflect ${JSON.stringify(r.reflect)}`);
  for (const name of list) {
    if (TIMES) {
      const t = {};
      for (const level of LEVELS) {
        const r = await page.evaluate(([n, s, level, frames, warm, parts]) => window.waterReflect.render(n, { s, k: 1, n: frames, warm, level, parts }), [name, SCALE, level, FRAMES, WARM, PARTS]);
        t[level] = r.frame.median; line(name, level, r);
        console.log(`${name.padEnd(14)} ${level.padEnd(6)} frame ${JSON.stringify(r.frame)}  cpu ${r.cpuMs} ms  reflect.ms ${JSON.stringify(r.reflectMs)} reused ${r.reused}/${r.frame.n}${r.partsCpu ? `  parts cpu ${JSON.stringify(r.partsCpu)}` : ''}`);
      }
      const d = (l) => (t[l] == null ? '' : `, ${l} ${t[l]} (${t[l] - t.off >= 0 ? '+' : ''}${(t[l] - t.off).toFixed(1)})`);
      console.log(`${name.padEnd(14)} frame ms (median of ${FRAMES} after ${WARM} warm) off ${t.off}${d('low')}${d('high')}`);
      if (PARTS) { await page.waitForTimeout(400); const cp = await page.evaluate(() => window.waterReflect.cardParts()); console.log(`${name.padEnd(14)} card parts ms (medians, EXT_disjoint_timer_query_webgl2): ${cp ? JSON.stringify(cp) : 'n/a here'}`); }
      continue;
    }
    // (the viewpoint drawn a few times first, a second apart: the models' meshes and the ground's tables sent, the built models loaded, so both pictures show the same things)
    for (let i = 0; i < 3; i++) { await page.evaluate(([n, s]) => window.waterReflect.render(n, { s, k: 1, n: 2, level: 'high' }), [name, SCALE]); await page.waitForTimeout(1000); }
    const before = await page.evaluate(([n, s]) => window.waterReflect.render(n, { s, level: 'off' }), [name, SCALE]);
    line(name, 'before', before);
    const after = await page.evaluate(([n, s, level, debug]) => window.waterReflect.render(n, { s, level, debug }), [name, SCALE, LEVEL, DEBUG]);
    line(name, 'after', after);
    const a = png(before.url), b = png(after.url);
    fs.writeFileSync(path.join(OUT, `${name}-before.png`), a);
    fs.writeFileSync(path.join(OUT, `${name}-after.png`), b);
    fs.writeFileSync(path.join(OUT, `${name}-pair.png`), pair(a, b));
    if (after.debug) {
      if (after.debug.view) fs.writeFileSync(path.join(OUT, `${name}-view.png`), dump(after.debug, after.debug.view));
      fs.writeFileSync(path.join(OUT, `${name}-resolve.png`), dump(after.debug, after.debug.out)); // (premultiplied: black where nothing is reflected)
    }
    console.log(`  -> ${path.relative(ROOT, path.join(OUT, `${name}-pair.png`))}`);
  }
} finally { await browser.close(); srv.close(); }
