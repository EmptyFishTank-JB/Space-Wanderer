// The HD showcase (docs/hd-showcase/README.md): Mavis 1102's storm at 1920 x 1080 (and 3840 x 2160) by the game's own flight renderer with the HD air drawer
// (src/flight/gpu-air-hd.js: a ray for every pixel, offline quality; dev/hd-showcase.js), beside today's picture (320 x 180, shown at 1080p) and today's renderer at native 1080p,
// and a short flythrough past the storm's tower toward the rings. Not real-time: minutes a frame on SwiftShader.
//
//   node tools/hd-showcase.mjs                      everything: the six stills, their sheets, the 4K still, the flythrough
//   node tools/hd-showcase.mjs stills sD rA         only these views' stills (and sheets)
//   node tools/hd-showcase.mjs k4                   the 4K still (view --k4view, default rA)
//   node tools/hd-showcase.mjs refinish             the stills and sheets again from the raw pictures kept (--raw DIR): the finish (bloom, glare) retuned without a render
//   node tools/hd-showcase.mjs fly                  the flythrough (resumable: frames already made are kept, in --frames DIR)
//   --out DIR (docs/hd-showcase)  --subs 4 (jittered sub-frames a still)  --fly-scale 4 (1280 x 720)  --fps 30  --seconds 8  --fly-subs 1  --no-denoise (the video's light temporal denoise off: one sub-frame a frame leaves grain, which a real-time version's temporal filter would take)  --frames DIR  --raw DIR (the unfinished pictures, kept: a still already there is not rendered again; --force does)  --png (stills as PNG too)
//   --realgpu (or SW_REAL_GPU=1): the machine's own card (tools/browser-launch.mjs); else SwiftShader. Times printed are the page's, whole frames.
// Video and the JPEG stills by ffmpeg where it is on the PATH; without it the stills are PNG and the flythrough is left as PNG frames (and a note says so).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { encodePng, decodePng } from './png.mjs';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const VALUED = ['--raw', '--out', '--subs', '--fly-scale', '--fps', '--seconds', '--fly-subs', '--frames', '--k4view', '--k4subs'];
const words = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs/hd-showcase')));
const SUBS = +opt('--subs', 4), FLY_SCALE = +opt('--fly-scale', 4), FPS = +opt('--fps', 30), SECONDS = +opt('--seconds', 8), FLY_SUBS = +opt('--fly-subs', 1);
const FRAMES = path.resolve(opt('--frames', path.join(os.tmpdir(), 'hd-showcase-frames'))), RAW = path.resolve(opt('--raw', path.join(os.tmpdir(), 'hd-showcase-raw'))), K4VIEW = opt('--k4view', 'rA'), K4SUBS = +opt('--k4subs', 1);
const ALL_VIEWS = ['rA', 'sD', 'rC', 'lA', 'lC', 'sB'];
const TITLES = { rA: 'Storm tower, the star and the rings', sD: 'Storm tower', rC: 'Ring arc over the decks', lA: 'Low star through the haze', lC: 'The star through high cloud', sB: 'Across the tops' };
const what = words[0] || 'all', wantViews = words.slice(1).length ? words.slice(1) : ALL_VIEWS;
const FFMPEG = spawnSync('ffmpeg', ['-version']).status === 0;
// (the flythrough's settings: a little coarser than a still's, for its 240 frames)
const FLY_HD = { stepK: 0.42, maxSteps: 260, lightSteps: 5 };

// ───────── the picture's finish: bloom and the star's glare (on the tone-mapped bytes, in linear light) ─────────
const toLin = new Float32Array(256).map((_, i) => Math.pow(i / 255, 2.2));
/** A box blur of a w x h single-channel map, radius r, three times over (about a Gaussian), in place. */
function blur(m, w, h, r) {
  const tmp = new Float32Array(Math.max(w, h));
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let s = 0;
      for (let x = -r; x <= r; x++) s += m[o + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) { tmp[x] = s / (2 * r + 1); s += m[o + Math.min(w - 1, x + r + 1)] - m[o + Math.max(0, x - r)]; }
      m.set(tmp.subarray(0, w), o);
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += m[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) { tmp[y] = s / (2 * r + 1); s += m[Math.min(h - 1, y + r + 1) * w + x] - m[Math.max(0, y - r) * w + x]; }
      for (let y = 0; y < h; y++) m[y * w + x] = tmp[y];
    }
  }
}
/**
 * Bloom (what is near white spills a little light round it, three sizes) and the star's glare (a core, two halos and six faint spikes, as much as the star shows through the
 * cloud: the mean of its disc's pixels). px: RGBA bytes, star [x, y, in front]. Returns new bytes.
 */
function finish(px, w, h, star) {
  const n = w * h, lin = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) lin[c][i] = toLin[px[i * 4 + c]];
  const add = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  // bloom: the light over 0.8 (linear), blurred at three sizes, on a quarter-size copy
  const q = 4, qw = Math.ceil(w / q), qh = Math.ceil(h / q);
  for (let c = 0; c < 3; c++) {
    const m = new Float32Array(qw * qh);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = lin[c][y * w + x]; m[((y / q) | 0) * qw + ((x / q) | 0)] += Math.max(0, v - 0.8) / (q * q); }
    for (const [r, k] of [[Math.round(qw * 0.004) + 1, 0.3], [Math.round(qw * 0.016) + 1, 0.2], [Math.round(qw * 0.05) + 1, 0.12]]) {
      const b = Float32Array.from(m);
      blur(b, qw, qh, r);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) add[c][y * w + x] += k * b[((y / q) | 0) * qw + ((x / q) | 0)];
    }
  }
  // the star's glare
  if (star && star[2] && star[0] > -0.2 * w && star[0] < 1.2 * w && star[1] > -0.2 * h && star[1] < 1.2 * h) {
    const rd = Math.max(2, Math.round(w * 0.003)), sx = Math.round(star[0]), sy = Math.round(star[1]);
    let s = 0, k = 0, col = [0, 0, 0];
    for (let y = sy - rd; y <= sy + rd; y++) for (let x = sx - rd; x <= sx + rd; x++) {
      if (x < 0 || y < 0 || x >= w || y >= h || (x - sx) ** 2 + (y - sy) ** 2 > rd * rd) continue;
      const i = y * w + x, l = (lin[0][i] + lin[1][i] + lin[2][i]) / 3;
      s += l; k++; for (let c = 0; c < 3; c++) col[c] += lin[c][i];
    }
    const vis = k ? Math.min(1, Math.max(0, (s / k - 0.45) / 0.5)) : 0;
    if (vis > 0) {
      const mx = Math.max(...col, 1e-6), tint = col.map((v) => 0.55 + 0.45 * v / mx);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = x - star[0], dy = y - star[1], r = Math.sqrt(dx * dx + dy * dy) / w, th = Math.atan2(dy, dx);
        const g = 0.9 * Math.exp(-r / 0.004) + 0.22 * Math.exp(-r / 0.025) + 0.07 * Math.exp(-r / 0.11);
        const spike = 0.14 * Math.exp(-r / 0.09) * Math.pow(Math.abs(Math.cos(3 * (th + 0.3))), 300) + 0.07 * Math.exp(-r / 0.05) * Math.pow(Math.abs(Math.cos(3 * (th + 0.3) + Math.PI / 2)), 400);
        const v = vis * (g + spike);
        if (v < 1e-4) continue;
        for (let c = 0; c < 3; c++) add[c][y * w + x] += v * tint[c];
      }
    }
  }
  const out = new Uint8Array(px.length);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const v = lin[c][i] + add[c][i], t = v <= 1 ? v : 1 - (1 - 0.8) * Math.exp(-(v - 1) / 0.2) + 0.2; // (a soft shoulder over white)
      out[i * 4 + c] = Math.round(255 * Math.pow(Math.min(1, t), 1 / 2.2));
    }
    out[i * 4 + 3] = 255;
  }
  return out;
}
/** Nearest-neighbor upscale by k (today's 320 x 180 picture as the owner sees it at 1080p). */
function upscale(px, w, h, k) {
  const W = w * k, H = h * k, out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out.set(px.subarray(((y / k | 0) * w + (x / k | 0)) * 4, ((y / k | 0) * w + (x / k | 0)) * 4 + 4), (y * W + x) * 4);
  return out;
}
const savePng = (file, w, h, data) => fs.writeFileSync(file, encodePng({ w, h, data }));
/** A still kept as JPEG (ffmpeg) or PNG. Returns the file written. */
function saveStill(base, w, h, data, q = 2) {
  const png = `${base}.png`;
  savePng(png, w, h, data);
  if (!FFMPEG) return png;
  const jpg = `${base}.jpg`;
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-q:v', String(q), jpg]);
  if (r.status !== 0) return png;
  if (!args.includes('--png')) fs.unlinkSync(png);
  return jpg;
}
/** A sheet of the three pictures side by side (today's at 1x, today's at 1080p, HD), each 960 x 540 with its label; JPEG. */
function sheet(file, panels, title) {
  if (!FFMPEG) { console.log('  (no ffmpeg: no sheet)'); return null; }
  const font = ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/freefont/FreeSans.ttf', 'C:/Windows/Fonts/arial.ttf'].find((f) => fs.existsSync(f));
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, '\u2019');
  const lab = (i, s) => `[${i}:v]scale=960:540:flags=${i === 0 ? 'neighbor' : 'lanczos'}${font ? `,drawtext=fontfile='${font.replace(/:/g, '\\:')}':text='${esc(s)}':x=14:y=12:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=6` : ''}[p${i}]`;
  const f = [...panels.map((p, i) => lab(i, p.label)), `${panels.map((_, i) => `[p${i}]`).join('')}hstack=inputs=${panels.length}[s]`, `[s]pad=iw:ih+44:0:44:color=0x101014${font ? `,drawtext=fontfile='${font.replace(/:/g, '\\:')}':text='${esc(title)}':x=14:y=10:fontsize=24:fontcolor=white` : ''}[o]`].join(';');
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...panels.flatMap((p) => ['-i', p.file]), '-filter_complex', f, '-map', '[o]', '-q:v', '3', file]);
  if (r.status !== 0) { console.log('  sheet failed:', String(r.stderr).slice(0, 400)); return null; }
  return file;
}

// ───────── the page ─────────
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.bin': 'application/octet-stream' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const real = realGpu(args), lo = launchOptions(real);
lo.args = [...lo.args, '--disable-gpu-watchdog']; // (a frame's pass runs for minutes on SwiftShader)
const browser = what === 'refinish' ? null : await (await loadChromium()).launch(lo);
const page = browser && await browser.newPage({ viewport: { width: 1000, height: 600 } });
if (page) {
  page.on('pageerror', (e) => console.log('page error:', e.message));
  page.setDefaultTimeout(0);
  await page.goto(`http://127.0.0.1:${srv.address().port}/dev/hd-showcase.html?gpu=1`);
  await page.waitForFunction(() => window.hdShowReady, null, { timeout: 300000 });
}
fs.mkdirSync(OUT, { recursive: true });
const frame = async (o) => {
  const r = await page.evaluate((o) => window.hdShow.frame(o), o);
  if (r.error) throw new Error(`no card: ${r.error}`);
  r.data = new Uint8Array(Buffer.from(r.px, 'base64'));
  delete r.px;
  return r;
};
const timing = [];
/** A picture rendered, or the raw one kept from before (RAW: its PNG and its star), unless --force. */
async function rendered(name, o) {
  const f = path.join(RAW, `${name}.png`), j = f.replace(/\.png$/, '.json');
  if (!args.includes('--force') && fs.existsSync(f) && fs.existsSync(j)) { const im = decodePng(fs.readFileSync(f)); return { w: im.w, h: im.h, data: im.data, ...JSON.parse(fs.readFileSync(j, 'utf8')), old: true }; }
  const r = await frame(o);
  fs.mkdirSync(RAW, { recursive: true });
  savePng(f, r.w, r.h, r.data);
  fs.writeFileSync(j, JSON.stringify({ star: r.star, ms: r.ms, stats: r.stats }));
  return r;
}
/** A view's three stills and its sheet, from its three raw pictures. */
function stillsOf(v, g1, g6, hd) {
  const f1 = saveStill(path.join(OUT, `${v}-today-320x180`), 1920, 1080, upscale(g1.data, g1.w, g1.h, 6));
  const f2 = saveStill(path.join(OUT, `${v}-today-native-1080p`), g6.w, g6.h, g6.data);
  const f3 = saveStill(path.join(OUT, `${v}-hd-1080p`), hd.w, hd.h, finish(hd.data, hd.w, hd.h, hd.star));
  sheet(path.join(OUT, `${v}-sheet.jpg`), [{ file: f1, label: 'Today: 320 x 180 (the game), shown at 1080p' }, { file: f2, label: 'Today\'s renderer at native 1920 x 1080' }, { file: f3, label: 'HD showcase, 1920 x 1080' }], `Mavis 1102: ${TITLES[v]} (view ${v})`);
}
try {
  if (what === 'all' || what === 'stills') {
    for (const v of wantViews) {
      console.log(`${v}: ${TITLES[v]}`);
      const g1 = await rendered(`${v}-today-1x`, { view: v, scale: 1, mode: 'game', warm: 3 });
      const g6 = await rendered(`${v}-today-6x`, { view: v, scale: 6, mode: 'game', warm: 2 });
      const t0 = Date.now(), hd = await rendered(`${v}-hd-6x`, { view: v, scale: 6, mode: 'hd', subs: SUBS, warm: 2 });
      if (!hd.old) timing.push({ what: `${v} HD 1920x1080, ${SUBS} sub-frames`, s: (Date.now() - t0) / 1000, perSub: hd.ms / SUBS / 1000, today: g6.ms / 1000 });
      if (!hd.old) console.log(`  today 1080p ${g6.ms} ms, HD ${(hd.ms / 1000).toFixed(0)} s (${(hd.ms / SUBS / 1000).toFixed(0)} s a sub-frame)`);
      stillsOf(v, g1, g6, hd);
    }
  }
  if (what === 'refinish') for (const v of wantViews) {
    const ld = (n) => { const f = path.join(RAW, `${n}.png`); if (!fs.existsSync(f)) return null; const im = decodePng(fs.readFileSync(f)); return { w: im.w, h: im.h, data: im.data, star: JSON.parse(fs.readFileSync(f.replace(/\.png$/, '.json'), 'utf8')).star }; };
    const [g1, g6, hd] = [`${v}-today-1x`, `${v}-today-6x`, `${v}-hd-6x`].map(ld);
    if (g1 && g6 && hd) { stillsOf(v, g1, g6, hd); console.log(`${v}: refinished`); }
    const k4 = ld(`${v}-hd-12x`);
    if (k4) saveStill(path.join(OUT, `${v}-hd-2160p`), k4.w, k4.h, finish(k4.data, k4.w, k4.h, k4.star), 3);
  }
  if (what === 'all' || what === 'k4') {
    console.log(`4K: ${K4VIEW}`);
    const t0 = Date.now(), hd = await rendered(`${K4VIEW}-hd-12x`, { view: K4VIEW, scale: 12, mode: 'hd', subs: K4SUBS, warm: 2 });
    const f = saveStill(path.join(OUT, `${K4VIEW}-hd-2160p`), hd.w, hd.h, finish(hd.data, hd.w, hd.h, hd.star), 3);
    timing.push({ what: `${K4VIEW} HD 3840x2160, ${K4SUBS} sub-frame(s)`, s: (Date.now() - t0) / 1000, perSub: hd.ms / K4SUBS / 1000 });
    console.log(`  ${(hd.ms / 1000).toFixed(0)} s -> ${path.relative(ROOT, f)}`);
  }
  if (what === 'all' || what === 'fly') {
    const N = Math.round(FPS * SECONDS);
    fs.mkdirSync(FRAMES, { recursive: true });
    console.log(`flythrough: ${N} frames at render scale ${FLY_SCALE} into ${FRAMES}`);
    let made = 0, ms = 0;
    for (let i = 0; i < N; i++) {
      const file = path.join(FRAMES, `f${String(i).padStart(4, '0')}.png`);
      if (fs.existsSync(file)) continue;
      const u = i / (N - 1), r = await frame({ fly: u, t: 40 + i / FPS, scale: FLY_SCALE, mode: 'hd', subs: FLY_SUBS, warm: 1, hd: FLY_HD });
      savePng(file, r.w, r.h, finish(r.data, r.w, r.h, r.star));
      made++; ms += r.ms;
      if (i % 10 === 0) console.log(`  frame ${i}/${N}: ${(r.ms / 1000).toFixed(1)} s`);
    }
    if (made) timing.push({ what: `flythrough frame at scale ${FLY_SCALE}, ${FLY_SUBS} sub-frame(s)`, s: ms / made / 1000 });
    if (FFMPEG) {
      const mp4 = path.join(OUT, 'flythrough.mp4');
      const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(FRAMES, 'f%04d.png'), ...(args.includes('--no-denoise') ? [] : ['-vf', 'hqdn3d=3:3:6:6']), '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
      console.log(r.status === 0 ? `  -> ${path.relative(ROOT, mp4)} (${(fs.statSync(mp4).size / 1e6).toFixed(1)} MB)` : `  ffmpeg failed: ${String(r.stderr).slice(0, 400)}`);
      const gif = path.join(OUT, 'flythrough-preview.webp');
      spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(FRAMES, 'f%04d.png'), '-vf', 'fps=15,scale=480:-1:flags=lanczos', '-c:v', 'libwebp_anim', '-q:v', '60', '-loop', '0', gif]);
    } else console.log(`  no ffmpeg: the frames are in ${FRAMES} (encode them with: ffmpeg -framerate ${FPS} -i f%04d.png -c:v libx264 -crf 21 -pix_fmt yuv420p flythrough.mp4)`);
  }
} finally {
  if (timing.length) {
    const tf = path.join(OUT, `timing-${real ? 'realgpu' : 'swiftshader'}.json`), old = fs.existsSync(tf) ? JSON.parse(fs.readFileSync(tf, 'utf8')) : [];
    fs.writeFileSync(tf, JSON.stringify([...old.filter((o) => !timing.some((t) => t.what === o.what)), ...timing], null, 1) + '\n');
  }
  if (browser) await browser.close();
  srv.close();
}
