// The galaxy map on the card, stage 3 (docs/galaxy-map/gpu-stage3.md): per-frame counts (readbacks, processor pictures sent up, uploads,
// composites, draw calls, 2D drawing) and frame times of the map's views, on the card's path and the processor's, and the 1X shots.
// It drives dev/galmap-stage3.html (the game's own drawGalaxy at the 1X picture, 320 x 180).
//
//   node tools/galmap-stage3.mjs [--realgpu] [--frames 12] [--cases a,b] [--cpu] [--step 1|2|3] [--json out.json] [--shots dir --tag before|after]
//     --realgpu   the machine's Chrome on its real card (tools/browser-launch.mjs); default: Playwright's Chromium on SwiftShader, whose times are
//                 the processor's own and say nothing of a real card
//     --cpu       also the processor's path (RENDERER = SOFTWARE), for the comparison
//     --step      the card's bubbles held at this ray step (else the card's own: in the one frame, moved by the frames' pace, never by a readback)
//     --shots     <dir>/<tag>-<case>.png at 1X (320 x 180) and <tag>-<case>-3x.png (the same frame at deviceScaleFactor 3, nearest-neighbor)
// Prints one line a case and path; exits 0 (it measures, it does not judge), 0 with 'skipped' where there is no Playwright.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realGpu, loadChromium, launchOptions } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const STEP = Number(opt('--step', 0)) || undefined;
const REAL = realGpu(args), FRAMES = Number(opt('--frames', 12)), JSON_OUT = opt('--json', ''), SHOTS = opt('--shots', ''), TAG = opt('--tag', 'shot'), CPU = flag('--cpu');
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch(launchOptions(REAL));
const out = { real: REAL, frames: FRAMES, rows: [], shots: [] };
const open = async (scale) => {
  const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: scale })).newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log('console:', m.text()); });
  await p.goto(`${base}/dev/galmap-stage3.html?renderer=gpu`);
  await p.waitForFunction(() => window.stage3Ready, null, { timeout: 120000 });
  return p;
};
try {
  const p = await open(1);
  const renderer = await p.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); if (!c) return 'no WebGL2'; const e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER); });
  out.renderer = renderer;
  console.log(`card: ${renderer}${REAL ? '' : ' (SwiftShader: the processor standing in for a card; its times are not a real card\'s)'}`);
  const cases = opt('--cases', '') ? opt('--cases', '').split(',') : await p.evaluate(() => window.stage3.cases);
  console.log('case          path  ms med  ms mean  rec ms  card ms  stars  card geo/bub/full  readPx getImg pictures tables(kB) buffers(kB) composites copies draws ops2d');
  for (const name of cases) {
    for (const gpu of CPU ? [true, false] : [true]) {
      const r = await p.evaluate(([n, g, f, st]) => window.stage3.measure(n, { gpu: g, frames: f, ...(g && st ? { step: st } : {}) }), [name, gpu, FRAMES, STEP]);
      out.rows.push(r);
      console.log(`${name.padEnd(13)} ${gpu ? 'card' : 'cpu '}  ${r.msMedian.toFixed(1).padStart(6)}  ${r.msMean.toFixed(1).padStart(7)}  ${r.recMs.toFixed(1).padStart(6)}  ${r.cardMs.toFixed(1).padStart(7)}  ${String(r.drawnStars).padStart(5)}  ${r.geoOnCard ? 'yes' : 'no '}/${r.bubblesOnCard ? 'yes' : 'no '}/${r.full ? 'yes' : 'no '}     ${String(r.readPixels).padStart(4)} ${String(r.getImageData).padStart(6)} ${String(r.pictures).padStart(8)} ${`${r.tables}(${(r.tableBytes / 1024).toFixed(0)})`.padStart(10)} ${`${r.buffers}(${(r.bufferBytes / 1024).toFixed(0)})`.padStart(11)} ${String(r.composites).padStart(10)} ${String(r.copies).padStart(6)} ${String(r.draws).padStart(5)} ${String(r.ops2d).padStart(5)}`);
    }
  }
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    for (const scale of [1, 3]) {
      const q = scale === 1 ? p : await open(scale);
      for (const name of cases) {
        const info = await q.evaluate((n) => window.stage3.shot(n, { gpu: true, frames: 4 }), name);
        const file = path.join(SHOTS, `${TAG}-${name}${scale === 3 ? '-3x' : ''}.png`);
        await q.locator('#c').screenshot({ path: file });
        out.shots.push({ file: path.relative(ROOT, file), ...info });
        console.log(path.relative(ROOT, file), JSON.stringify(info));
      }
    }
  }
} finally { await browser.close(); srv.close(); }
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
