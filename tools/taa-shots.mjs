// TAA and temporal upscaling, measured and shot (docs/taa/README.md): dev/taa-shots.html flies short paths (the plants of Earth's plateau, the rover among
// boulders, a turning station with its traffic, a dogfight, Mavis 1102's cloud tops) with the game's own flight renderer on the card, each in the modes asked:
// off, fxaa, taa (TAA; at an output scale of 1 the still mode), up (drawn at half the output scale and rebuilt at it). For each: res (the change the motion
// does not explain, ripple-sweep.mjs's measure: shimmer, crawling, swimming noise), err (the mean difference from a reference drawn twice as fine and
// averaged down: blur, ghosts, aliasing), ghost (the share of pixels more than 32 levels off it: trails). Writes <out>/<tag>-<shot>.png (a sheet: each mode's
// last frame, the reference, and each one 3x enlarged from the middle) and <out>/<tag>.json; with --times, the frame's time (median and 90th percentile) in each
// mode at each --time-scales output (e.g. 4 and 6: native 720p and 1080p against the upscale from 2X and 3X).
//
//   node tools/taa-shots.mjs [--realgpu] [--shots plants,rover,station,dogfight,giant] [--modes off,fxaa,taa,up] [--scale 2] [--n 40] [--warm 8]
//                            [--times] [--time-scales 2,4,6] [--time-modes off,taa,up] [--ratio 0.5] [--tag after] [--out DIR] [--ab FILE.json] [--search '?x=1']
//   --realgpu (or SW_REAL_GPU=1): the machine's own card (tools/browser-launch.mjs); else SwiftShader (its frame times are a software renderer's, not a card's).
//   --ab FILE.json: [[served path's end, text, its replacement], ...] applied to the files as served (an A/B without touching the checkout: ripple-sweep.mjs's).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, decodePng } from './png.mjs';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'taa', 'shots'))), TAG = opt('--tag', 'after');
const SHOTS = opt('--shots', 'plants,rover,station,dogfight,giant').split(','), MODES = opt('--modes', 'off,fxaa,taa,up').split(','), SCALE = +opt('--scale', 2);
const N = +opt('--n', 40), WARM = +opt('--warm', 8), RATIO = +opt('--ratio', 0.5), SEARCH = opt('--search', '');
const AB = args.includes('--ab') ? JSON.parse(fs.readFileSync(opt('--ab'), 'utf8')) : [];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary' };

let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    for (const [f, a, b] of AB) if (u.endsWith(f)) { const t = buf.toString('utf8'); if (!t.includes(a)) console.log(`--ab: not found in ${f}: ${a}`); buf = Buffer.from(t.split(a).join(b)); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf);
  });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const errors = [];
const png = (url) => decodePng(Buffer.from(url.split(',')[1], 'base64'));
/** A sheet: a row of pictures (each with its 3x middle under it). */
function sheet(ims) {
  const w = ims[0].w, h = ims[0].h, gap = 4, K = 3, cw = Math.floor(w / K), ch = Math.floor(h / K), W = ims.length * (w + gap), H = h * 2 + gap, data = new Uint8Array(W * H * 4).fill(30);
  for (let k = 3; k < data.length; k += 4) data[k] = 255;
  ims.forEach((im, n) => {
    const x0 = n * (w + gap);
    for (let y = 0; y < h; y++) data.set(im.data.subarray(y * w * 4, (y + 1) * w * 4), (y * W + x0) * 4);
    const sx = Math.floor((w - cw) / 2), sy = Math.floor((h - ch) / 2);
    for (let y = 0; y < ch * K && y < h; y++) for (let x = 0; x < cw * K && x < w; x++) { const s = ((sy + Math.floor(y / K)) * w + sx + Math.floor(x / K)) * 4; data.set(im.data.subarray(s, s + 4), ((h + gap + y) * W + x0 + x) * 4); }
  });
  return encodePng({ w: W, h: H, data });
}
const summary = { card: REAL ? 'real GPU' : 'SwiftShader (software: the times are not a card\'s)', tag: TAG, scale: SCALE, n: N, ratio: RATIO, shots: {}, times: {} };
try {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /TAA/.test(m.text()))) errors.push(m.text()); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/dev/taa-shots.html${SEARCH || '?gpu=1'}`);
  await p.waitForFunction(() => window.taaShotsReady, null, { timeout: 400000 });
  const have = await p.evaluate(() => window.taaShots.SHOTS);
  fs.mkdirSync(OUT, { recursive: true });
  if (!args.includes('--times-only')) for (const s of SHOTS) {
    if (!have[s]) { console.log(`${s}: not built here`); continue; }
    const ims = [], row = {};
    let refUrl = null;
    for (const m of MODES) {
      const t0 = Date.now();
      const r = await p.evaluate(([s, m, o]) => window.taaShots.run(s, m, o), [s, m, { out: SCALE, n: N, warm: WARM, ratio: RATIO, every: N - 1, search: SEARCH, hold: args.includes('--hold') }]);
      if (r.error) { console.log(`${s} ${m}: ${r.error}`); continue; }
      row[m] = { ...r.mean, history: r.history, taa: r.taa ? { mode: r.taa.mode, objects: r.taa.objects, out: r.taa.out, drawn: r.taa.drawn } : null };
      const last = r.urls[r.urls.length - 1];
      if (last) { ims.push(png(last.url)); refUrl = last.ref; }
      console.log(`${s.padEnd(9)} ${m.padEnd(5)} res ${r.mean.res.toFixed(2).padStart(6)}  err ${r.mean.err.toFixed(2).padStart(6)}  ghost ${r.mean.ghost.toFixed(2).padStart(6)}%  (history ${r.history}/${N}${r.taa ? `, objects ${r.taa.objects.length}` : ''}; ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
    if (refUrl) ims.push(png(refUrl));
    if (ims.length) { fs.writeFileSync(path.join(OUT, `${TAG}-${s}.png`), sheet(ims)); row.sheet = path.relative(ROOT, path.join(OUT, `${TAG}-${s}.png`)); row.columns = [...MODES, 'reference']; }
    summary.shots[s] = { why: have[s], ...row };
  }
  if (args.includes('--times') || args.includes('--times-only')) {
    const scales = opt('--time-scales', '2,4,6').split(',').map(Number), tmodes = opt('--time-modes', 'off,taa,up').split(','), tshots = opt('--time-shots', 'plants,giant').split(',');
    for (const s of tshots) {
      if (!have[s]) continue;
      for (const sc of scales) for (const m of tmodes) {
        const r = await p.evaluate(([s, m, o]) => window.taaShots.time(s, m, o), [s, m, { out: sc, n: +opt('--time-n', 12), warm: 4, ratio: RATIO, search: SEARCH }]);
        if (r.error) { console.log(`time ${s} ${sc}X ${m}: ${r.error}`); continue; }
        (summary.times[s] ||= {})[`${sc}X ${m}`] = r;
        console.log(`time ${s.padEnd(8)} ${`${sc}X`.padEnd(4)} ${m.padEnd(4)} ${String(r.ms).padStart(8)} ms  (p90 ${r.p90}, drawn ${r.drawn[0]}x${r.drawn[1]}, resolve ${r.taa ?? '-'} ms js, readbacks ${r.readbacks})`);
      }
    }
  }
} finally { await browser.close(); srv.close(); }
const F = path.join(OUT, `${TAG}.json`);
fs.writeFileSync(F, JSON.stringify(summary, null, 1) + '\n');
console.log(REAL ? 'real card' : 'SwiftShader (not a card)');
if (errors.length) console.log(`page errors:\n${[...new Set(errors)].slice(0, 12).join('\n')}`);
