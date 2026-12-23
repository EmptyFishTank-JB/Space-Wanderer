// The gas giants' air pictures (stages 2 to 5): dev/giant-shots.html run in Chromium, the card's own frame at render scale 1 (the target picture), saved 3x (nearest) into a folder.
//
//   node tools/giant-stages-shots.mjs                       every view of both giants into docs/gpu-giants/stages2-5/
//   node tools/giant-stages-shots.mjs mavis:alt alt600      the views named (any part of the name)
//   --out DIR  --tag before  (files are <tag->giant-view.png)   --k 3 (times up)   --reps 3 (frames timed)   --off  (the new air features off: post.giantAir2 false, for before/after)
//   --realgpu (or SW_REAL_GPU=1): the machine's own card (tools/browser-launch.mjs); else SwiftShader, whose times say only how the work is spread.
// The times printed are the whole frame's (render plus a one-pixel read that waits for the card).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, decodePng } from './png.mjs';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const outDir = path.resolve(opt('--out', path.join(ROOT, 'docs/gpu-giants/stages2-5'))), tag = opt('--tag', ''), K = +opt('--k', 3), reps = +opt('--reps', 2), off = args.includes('--off');
const want = args.filter((a, i) => !a.startsWith('--') && !['--out', '--tag', '--k', '--reps'].includes(args[i - 1]));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css' };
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
const chromium = await loadChromium(), real = realGpu(args);
const browser = await chromium.launch(launchOptions(real));
const errors = [];
let failed = false;
try {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/dev/giant-shots.html?gpu=1`);
  await p.waitForFunction(() => window.giantShotsReady, null, { timeout: 240000 });
  const names = await p.evaluate(() => window.giantShots.SHOTS);
  const list = want.length ? names.filter((n) => want.some((w) => n.includes(w))) : names;
  fs.mkdirSync(outDir, { recursive: true });
  for (const n of list) {
    const r = await p.evaluate(([n, o]) => window.giantShots.shot(n, o), [n, { reps, post: off ? { giantAir2: false } : {} }]);
    if (r.error) { console.log(`no card: ${r.error}`); failed = true; break; }
    const img = decodePng(Buffer.from(r.url.split(',')[1], 'base64')), W = img.w * K, H = img.h * K, data = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set(img.data.subarray((((y / K) | 0) * img.w + ((x / K) | 0)) * 4, (((y / K) | 0) * img.w + ((x / K) | 0)) * 4 + 4), (y * W + x) * 4);
    const file = path.join(outDir, `${tag ? `${tag}-` : ''}${n.replace(':', '-')}.png`);
    fs.writeFileSync(file, encodePng({ w: W, h: H, data }));
    console.log(`${n}  ${r.ms.toFixed(1)} ms  syncs [${(r.syncs || []).join(', ')}] readbacks ${r.readbacks}  air ${r.air ? `${r.air.nbx}x${r.air.nby} rays` : '-'}  ${file}`);
  }
  console.log(real ? 'real card' : 'SwiftShader (not a card: times are not the game\'s)');
} finally {
  await browser.close();
  srv.close();
}
if (errors.length) console.log(`page errors:\n${[...new Set(errors)].slice(0, 20).join('\n')}`);
process.exit(failed ? 1 : 0);
