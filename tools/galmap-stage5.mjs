// The galaxy map on the card, stage 5 (docs/galaxy-map/gpu-stage5.md): the pictures of each view with the card's star deck (stage 5) and without it
// (stage 4's way, the stars recorded by the processor each frame), drawn in the same page one after the other and compared pixel for pixel, at 1X
// and 3X, for the bubbles and the haze. It drives dev/galmap-stage3.html (the game's own drawGalaxy at the 1X picture, 320 x 180). The timing is
// tools/galmap-rec.mjs (Node, the recording alone; --deck off for stage 4's way) and tools/galmap-stage4.mjs (the browser).
//
//   node tools/galmap-stage5.mjs [--realgpu] [--cases a,b] [--territory bubbles,haze] [--scales 1,3] [--step 1|2|3] [--shots dir] [--json out.json]
//     --step    the card's bubbles held at this ray step (default 1), so the two pictures differ only by the stars (the card's own step follows the
//               frames' pace, which differs from one picture to the next)
//     --shots   <dir>/deck-<case>[-haze][-3x].png and <dir>/stage4-<case>[-haze][-3x].png
// Prints one line a case, territory and scale: the pixels that differ, those by more than 8 levels, the largest difference; for the deck's picture
// against stage 4's drawn before it and after it, and stage 4's two against each other (the bubbles' history: their smooth groups' numbering). Exits 0 (it compares,
// it does not judge), 0 with 'skipped' where there is no Playwright.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realGpu, loadChromium, launchOptions } from './browser-launch.mjs';
import { decodePng } from './png.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), SHOTS = opt('--shots', ''), JSON_OUT = opt('--json', ''), TERRS = opt('--territory', 'bubbles,haze').split(','), SCALES = opt('--scales', '1,3').split(',').map(Number), STEP = Number(opt('--step', 1));
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.bin': 'application/octet-stream' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch(launchOptions(REAL));
const out = { real: REAL, rows: [] };
/** The pixels of two shots (PNG buffers) that differ: { n, n8 (by more than 8 levels), max, total }. */
export function diff(a, b) {
  const A = decodePng(a), B = decodePng(b), ch = A.data.length / (A.w * A.h);
  let n = 0, n8 = 0, max = 0;
  for (let i = 0; i < A.w * A.h; i++) { let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(A.data[i * ch + c] - B.data[i * ch + c])); if (d) n++; if (d > 8) n8++; if (d > max) max = d; }
  return { n, n8, max, total: A.w * A.h };
}
try {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  console.log('case          territory scale  deck vs stage4: differ >8 max   vs stage4 again   stage4 vs itself again');
  for (const scale of SCALES) {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: scale });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('page error:', e.message));
    p.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log('console:', m.text()); });
    await p.goto(`${base}/dev/galmap-stage3.html?renderer=gpu`);
    await p.waitForFunction(() => window.stage3Ready, null, { timeout: 120000 });
    if (!out.renderer) {
      out.renderer = await p.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); if (!c) return 'no WebGL2'; const e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER); });
      console.log(`card: ${out.renderer}${REAL ? '' : ' (SwiftShader)'}`);
    }
    const cases = opt('--cases', '') ? opt('--cases', '').split(',') : await p.evaluate(() => window.stage3.cases);
    for (const terr of TERRS) for (const name of cases) {
      const shots = {};
      for (const [key, deck] of [['stage4', false], ['deck', true], ['again', false]]) { // (stage 4's picture twice, before and after the deck's: what the same path's own pictures differ by, its history)
        await p.evaluate(([n, d, t, st]) => window.stage3.shot(n, { gpu: true, frames: 4, deck: d, territory: t, step: st }), [name, deck, terr, STEP]);
        shots[key] = await p.locator('#c').screenshot();
        if (SHOTS && key !== 'again') fs.writeFileSync(path.join(SHOTS, `${key}-${name}${terr === 'haze' ? '-haze' : ''}${scale === 3 ? '-3x' : ''}.png`), shots[key]);
      }
      const d = diff(shots.stage4, shots.deck), d2 = diff(shots.again, shots.deck), self = diff(shots.stage4, shots.again);
      out.rows.push({ name, territory: terr, scale, ...d, again: d2, self });
      const f = (x) => `${String(x.n).padStart(7)} ${String(x.n8).padStart(4)} ${String(x.max).padStart(4)}`;
      console.log(`${name.padEnd(13)} ${terr.padEnd(9)} ${String(scale).padStart(5)} ${f(d)}   ${f(d2)}   ${f(self)}`);
    }
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
