// The galaxy map's territory HAZE (src/render/haze.js, the card's src/render/gpu/haze-gl.js) against itself and the bubbles, in a real browser:
// dev/galmap-haze.html runs headless in Chromium on SwiftShader (ANGLE's software card: the pictures are the same wherever it's run, but its timings
// are the processor's own and say nothing of a real card's).
//
//   node tools/galmap-haze.mjs            parity of every case (the processor's haze against the card's, at the map's size and at 4x), the timings
//   node tools/galmap-haze.mjs --parity   the parity alone (--time: the timings alone)
//   node tools/galmap-haze.mjs --shots    the screenshots alone, docs/territory-haze/*-3x.png: Sol, Thal 9258 and the route view, each with the
//                                         territory as haze and as bubbles, drawn by the processor and by the card (deviceScaleFactor 3)
//
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0. Exits 1 when a case is out of tolerance
// (99% of the window's pixels within 8 levels). At 4x the bubbles take seconds a picture on SwiftShader: the timings are then few reps.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'territory-haze');
const args = process.argv.slice(2), shots = args.includes('--shots'), only = args.some((a) => ['--parity', '--time', '--shots'].includes(a)), doParity = !only || args.includes('--parity'), doTime = !only || args.includes('--time');
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const cases = await import(pathToFileURL(path.join(ROOT, 'dev', 'galmap-cases.js')).href);
const by = (n) => Object.values(cases).filter(Array.isArray).flat().find((s) => s.name === n).o;
// the parity cases: the dense Sol view, Thal 9258, the route view, made-up layouts (two factions meeting, a shell with a pocket, an enclosed faction, a faction's merge, one in front of another) and a real pocket
const PARITY = ['real-sol', 'real-thal-a', 'route-lanes', 'wall-a', 'merge-a', 'behind-b', 'pocket-sealed-a', 'pocket-foreign-strong', 'smooth-enclosed', 'smooth-contact', 'pocket-real-a'];
let bad = 0;
try {
  const page = await (await browser.newContext({ viewport: { width: 320, height: 180 } })).newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`${base}/dev/galmap-haze.html`);
  await page.waitForFunction(() => window.galmapReady, null, { timeout: 90000 });
  const f = (x, d = 2) => x.toFixed(d);
  if (doParity) {
  console.log('parity: the processor\'s haze against the card\'s, over the window\'s pixels (the picture over black)');
  console.log('case                    size   buffer  spheres cpu/gpu  same%   <=2%   <=8%  max  covered%  <=8 of covered%');
  let w8 = 0, wn = 0;
  for (const name of PARITY) for (const k of [1, 4]) {
    const r = await page.evaluate(([o, k]) => { window.galmapShot({ ...o, territory: 'haze', gpu: false, step: 1, frames: 1 }); return window.hazeBoth(k); }, [by(name), k]);
    const c = r.cmp, ok = c.within8 >= 99 && r.gpu.gpu === true;
    if (!ok) bad++;
    w8 += c.within8; wn++;
    console.log(`${name.padEnd(23)} ${`${r.W}x${r.H}`.padStart(8)} ${`${r.dims.bw}x${r.dims.bh}`.padStart(7)} ${`${r.cpu.n ?? 'kept'}/${r.gpu.n}`.padStart(10)}  ${f(c.same).padStart(6)} ${f(c.within2).padStart(6)} ${f(c.within8).padStart(6)} ${String(c.max).padStart(4)}  ${f(c.coveredPct).padStart(8)}  ${f(c.coveredWithin8).padStart(8)} ${ok ? '' : ' OUT OF TOLERANCE'}`);
  }
  console.log(`within 8 levels, mean over ${wn} cases and sizes: ${f(w8 / wn)}%`);
  }
  if (doTime) {
  console.log('timing (ms, median; SwiftShader: the card\'s numbers are the processor\'s own and say nothing of a real card)');
  for (const name of ['real-sol', 'real-thal-a', 'route-lanes']) for (const k of [1, 4]) {
    const t = await page.evaluate(([o, k]) => { window.galmapShot({ ...o, territory: 'haze', gpu: false, step: 1, frames: 1 }); return window.territoryTime(k > 1 ? 5 : 9, k); }, [by(name), k]);
    console.log(`${name.padEnd(14)} ${t.picture.padStart(8)} (${t.spheres} spheres, haze buffer ${t.buffer}): haze cpu ${f(t.hazeCpu, 1)} gpu ${f(t.hazeGpu, 1)} | bubbles cpu step 1 ${f(t.bubblesCpuStep1, 1)} step 3 ${f(t.bubblesCpuStep3, 1)} gpu ${f(t.bubblesGpu, 1)}`);
  }
  }
  if (shots) {
    fs.mkdirSync(OUT, { recursive: true });
    const VIEWS = [['sol', by('real-sol')], ['thal-9258', by('real-thal-a')], ['route', by('route-lanes')]];
    const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 })).newPage();
    p.on('pageerror', (e) => console.log('page error:', e.message));
    await p.goto(`${base}/dev/galmap-haze.html`);
    await p.waitForFunction(() => window.galmapReady, null, { timeout: 90000 });
    for (const [view, o] of VIEWS) for (const territory of ['haze', 'bubbles']) for (const gpu of [false, true]) {
      const info = await p.evaluate((o) => window.galmapShot(o), { ...o, territory, gpu, ...(gpu ? {} : { step: 1, cap: 1e9 }) });
      const file = path.join(OUT, `${view}-${territory}-${gpu ? 'gpu' : 'cpu'}-3x.png`);
      await p.locator('#c').screenshot({ path: file });
      console.log(path.relative(ROOT, file), JSON.stringify({ gpu: info.drawn.gpu, n: info.drawn.n, ms: Math.round(info.drawn.ms * 10) / 10 }));
    }
  }
} finally { await browser.close(); srv.close(); }
process.exit(bad ? 1 : 0);
