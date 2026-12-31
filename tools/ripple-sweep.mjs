// The ripples the owner saw on the worlds in gravity cruise (2026-12-30: "visible on the planet surface as you get closer or further away"), measured: a smooth approach flown
// over each world, 200,000 km down to its cloud tops (or ground) in frames spaced evenly in log distance (and back up with --back), the clock held so only the motion changes
// (dev/giant-shots.js sweep: the game's own flight renderer on the card at render scale 1, 320 x 180). For each frame: d1, its change from the last (levels of 255), and res, the
// change the motion does not explain: each pixel's point on the ball found in the last frame through its camera and compared (a pattern fixed on the world: ~0 however the view
// moves; one that swims, slides, pops or shimmers with the distance: not). Writes <out>/<tag>-<world>.png (a sheet of every `every`th frame, the residual image (x8) under each),
// <tag>-<world>.json (every frame's numbers) and prints res by band of distance.
//
//   node tools/ripple-sweep.mjs [--realgpu] [--worlds ice,mavis,p2,p1,pw] [--n 120] [--back] [--limb 0.18 | --nadir] [--alt0 200000] [--alt1 40] [--tag before] [--out DIR] [--frames] [--every 12] [--ab FILE.json] [--shell km] [--post '{"air":false}']
//     worlds: ice (Gauss 2724 f, the ice giant), mavis (Mavis 1102), or any body of their system by id (p2 rocky, p0 high metal, p1 the water world, pw Tamsin)
//     --limb R: the nose R rad past the horizon's dip (default 0.18: the disc far off, the clouds ahead close by); --nadir: straight down (a pure zoom)
//     --post: settings over dev/giant-shots.js's POST, for A/B (e.g. {"air":false}: the giant's air volume off, the body alone)
//   --realgpu (or SW_REAL_GPU=1): the machine's own card (tools/browser-launch.mjs); else SwiftShader.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, decodePng } from './png.mjs';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'ripples'))), TAG = opt('--tag', 'after');
const WORLDS = opt('--worlds', 'ice,mavis,p2,p1,pw').split(','), N = +opt('--n', 120), EVERY = +opt('--every', 12), POSTX = JSON.parse(opt('--post', '{}'));
// (--ab FILE.json: [[served path's end, text, its replacement], ...] applied to the files as served: a pass toggled for an A/B without touching the checkout)
const AB = args.includes('--ab') ? JSON.parse(fs.readFileSync(opt('--ab'), 'utf8')) : [];
const LIMB = args.includes('--nadir') ? null : +opt('--limb', 0.18);
/** Each world's lowest point of the approach (km over its 1-bar level or its ground) and the star's height there (mu). */
const LOW = { ice: 40, mavis: 60, gen: 60, p2: 15, p0: 15, p1: 15, pw: 15 };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    for (const [f, a, b] of AB) if (u.endsWith(f)) { const t = buf.toString('utf8'); if (!t.includes(a)) console.log(`--ab: not found in ${f}: ${a}`); buf = Buffer.from(t.split(a).join(b)); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const errors = [];
/** A sheet: the frames in columns, each frame's s2 image under it. */
function sheet(urls, cols = 6) {
  const im = urls.map((u) => [decodePng(Buffer.from(u.url.split(',')[1], 'base64')), u.s2url ? decodePng(Buffer.from(u.s2url.split(',')[1], 'base64')) : null]);
  const w = im[0][0].w, h = im[0][0].h, gap = 3, rows = Math.ceil(im.length / cols), W = cols * (w + gap), H = rows * (2 * h + gap * 2), data = new Uint8Array(W * H * 4).fill(40).map((v, i) => (i % 4 === 3 ? 255 : v));
  im.forEach(([a, b], i) => {
    const x0 = (i % cols) * (w + gap), y0 = ((i / cols) | 0) * (2 * h + gap * 2);
    for (const [img, dy] of [[a, 0], [b, h + 1]]) if (img) for (let y = 0; y < h; y++) data.set(img.data.subarray(y * w * 4, (y + 1) * w * 4), ((y0 + dy + y) * W + x0) * 4);
  });
  return encodePng({ w: W, h: H, data });
}
const summary = { card: REAL ? 'real GPU' : 'SwiftShader (software)', tag: TAG, limb: LIMB, n: N, post: POSTX, worlds: {} };
try {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/dev/giant-shots.html?gpu=1`);
  await p.waitForFunction(() => window.giantShotsReady, null, { timeout: 240000 });
  fs.mkdirSync(OUT, { recursive: true });
  for (const w of WORLDS) {
    const t0 = Date.now();
    const o = { n: N, alt0: +opt('--alt0', 200000), alt1: +opt('--alt1', LOW[w] ?? 30), every: EVERY, back: args.includes('--back'), shellKm: +opt('--shell', 0), limb: LIMB, cam: { mu: 0.55, ...(LIMB == null ? { pitch: Math.PI / 2 - 0.001 } : {}) }, post: POSTX };
    const r = await p.evaluate(([w, o]) => window.giantShots.sweep(w, o), [w, o]);
    if (r.error) { console.log(w, r.error); continue; }
    fs.writeFileSync(path.join(OUT, `${TAG}-${w}.png`), sheet(r.urls));
    if (args.includes('--frames')) {
      // (--frames: each kept frame alone, 3x nearest, into <out>/<tag>-<world>/<alt>km.png)
      const dir = path.join(OUT, `${TAG}-${w}`);
      fs.mkdirSync(dir, { recursive: true });
      for (const u of r.urls) {
        const im = decodePng(Buffer.from(u.url.split(',')[1], 'base64')), K = 3, W = im.w * K, H = im.h * K, data = new Uint8Array(W * H * 4);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s0 = (((y / K) | 0) * im.w + ((x / K) | 0)) * 4; data.set(im.data.subarray(s0, s0 + 4), (y * W + x) * 4); }
        fs.writeFileSync(path.join(dir, `${String(u.i).padStart(3, '0')}-${Math.round(u.alt)}km.png`), encodePng({ w: W, h: H, data }));
      }
    }
    // by band of distance (km): the mean s2 and the shimmer (s2 / d1)
    const bands = [[1e5, 3e5], [3e4, 1e5], [1e4, 3e4], [3e3, 1e4], [1e3, 3e3], [300, 1e3], [100, 300], [0, 100]].map(([lo, hi]) => {
      const rs = r.rows.filter((x) => x.alt >= lo && x.alt < hi && x.ball > 0.02);
      if (!rs.length) return null;
      const res = rs.reduce((a, x) => a + x.res, 0) / rs.length, d1 = rs.reduce((a, x) => a + x.d1, 0) / rs.length, mx = rs.reduce((a, x) => (x.res > a.res ? x : a), rs[0]);
      return { km: `${lo}-${hi}`, res: +res.toFixed(3), d1: +d1.toFixed(3), worst: +mx.res.toFixed(3), worstAt: mx.alt };
    }).filter(Boolean);
    const rr = r.rows.filter((x) => x.ball > 0.02), all = rr.reduce((a, x) => a + x.res, 0) / Math.max(1, rr.length), alld = r.rows.reduce((a, x) => a + x.d1, 0) / r.rows.length;
    summary.worlds[w] = { body: r.body, res: +all.toFixed(3), d1: +alld.toFixed(3), bands, sheet: path.relative(ROOT, path.join(OUT, `${TAG}-${w}.png`)) };
    fs.writeFileSync(path.join(OUT, `${TAG}-${w}.json`), JSON.stringify({ ...summary.worlds[w], rows: r.rows }, null, 0) + '\n');
    console.log(`${w} (${r.body.name}, R ${Math.round(r.body.R)} km): residual ${all.toFixed(3)}  d1 ${alld.toFixed(3)}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    for (const b of summary.worlds[w].bands) console.log(`   ${b.km.padEnd(13)} residual ${b.res.toFixed(3).padStart(7)}  d1 ${b.d1.toFixed(3).padStart(7)}  worst ${b.worst} at ${b.worstAt} km`);
  }
} finally { await browser.close(); srv.close(); }
const F = path.join(OUT, `${TAG}.json`);
let was = {}; try { was = JSON.parse(fs.readFileSync(F, 'utf8')); } catch { /* none yet */ }
fs.writeFileSync(F, JSON.stringify({ ...summary, worlds: { ...(was.worlds || {}), ...summary.worlds } }, null, 1) + '\n');
console.log(REAL ? 'real card' : 'SwiftShader (not a card)');
if (errors.length) console.log(`page errors:\n${[...new Set(errors)].slice(0, 12).join('\n')}`);
