// The galaxy map's faction bubbles on the graphics card against the processor, in a real browser: dev/gpu-parity.html's
// bubbles section and dev/galmap-bubbles.html run headless in Chromium on SwiftShader (ANGLE's software card: the numbers
// are the same wherever it's run, but its timings are the processor's own and say nothing of a real card's).
//
//   node tools/galmap-gpu-bubbles.mjs             parity of every case, the dense views' timings
//   node tools/galmap-gpu-bubbles.mjs --shots    also the screenshots, docs/galmap-markers/gpu-bubbles-*.png (320x180 at
//                                                 deviceScaleFactor 1, and -3x: the same scaled up 3x nearest-neighbor)
//   node tools/galmap-gpu-bubbles.mjs --shade-shots  the Sol view's CPU shade, the card's exact march and the card's shade, docs/gpu-map-shade/*-3x.png (deviceScaleFactor 3)
//   node tools/galmap-gpu-bubbles.mjs --lavapipe  Mesa's lavapipe for the card (skipped where there's none)
//
// Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright; without it, 'skipped' and exit 0. Exits 1 when
// a case is out of tolerance (99% of pixels within 8 levels, 98% in the same twentieth of alpha, no coverage gap beyond
// 0.2% of the picture).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'docs', 'galmap-markers');
const args = process.argv.slice(2), shots = args.includes('--shots'), lavapipe = args.includes('--lavapipe'), shadeShots = args.includes('--shade-shots');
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
let launch = { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
if (lavapipe) {
  const icd = ['/usr/share/vulkan/icd.d/lvp_icd.x86_64.json', '/usr/share/vulkan/icd.d/lvp_icd.json'].find((p) => fs.existsSync(p));
  if (!icd) { console.log('skipped: no lavapipe'); process.exit(0); }
  launch = { headless: true, args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=native'], env: { ...process.env, VK_ICD_FILENAMES: icd } };
}
const browser = await chromium.launch(launch);
let bad = 0;
try {
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 800 } })).newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`${base}/dev/gpu-parity.html?renderer=gpu`);
  await page.waitForFunction(() => window.parityBubblesReady, null, { timeout: 90000 });
  const decision = await page.evaluate(() => window.parityBubbles.decide());
  console.log('decision:', JSON.stringify(decision));
  if (decision.path !== 'gpu') { console.log('no WebGL2 here: the card cannot be tried'); process.exit(0); }
  const f = (x, d = 2) => x.toFixed(d);
  // each smooth mode against the processor's own: 'march' (the exact smooth unions) and 'shade' (the blended normals on the hard spheres: the game's default)
  // (and at the ray steps 2 and 3, the card's blocks against the processor's, the shade mode only: the picture the game draws when a map costs more than its budget)
  for (const [mode, step] of [['march', 1], ['shade', 1], ['shade', 2], ['shade', 3]]) {
    const rows = await page.evaluate(([m, st]) => window.parityBubbles.run(null, m, st), [mode, step]);
    console.log(`smooth mode '${mode}', ray step ${step}: card against the processor's '${mode}' at step ${step}`);
    console.log('case            spheres cpu/gpu  walls  same%   <=2%   <=8%  max  alphaLvl%  off2+%  coverXor  covered%');
    let w8 = 0, wn = 0;
    for (const r of rows) {
      if (r.error) { console.log(r.name, r.error); bad++; continue; }
      const c = r.cmp, ok = c.within8 >= 99 && c.levelSame >= 98 && c.covXorPct <= 0.2;
      if (!ok) bad++;
      w8 += c.within8; wn++;
      console.log(`${r.name.padEnd(15)} ${`${r.cpu.n}/${r.gpu.n}`.padStart(8)}  ${String(r.cpu.walls).padStart(5)}  ${f(c.same).padStart(6)} ${f(c.within2).padStart(6)} ${f(c.within8).padStart(6)} ${String(c.max).padStart(4)}  ${f(c.levelSame).padStart(8)}  ${f(c.levelOffBy2, 3).padStart(6)}  ${String(c.covXor).padStart(8)}  ${f(c.drawnPct).padStart(7)} ${ok ? '' : ' OUT OF TOLERANCE'}`);
    }
    if (wn) console.log(`'${mode}' step ${step}: within 8 levels, mean over ${wn} cases ${f(w8 / wn)}%`);
  }
  for (const name of ['real-sol', 'real-thal-a', 'pocket-real-a', 'pocket-foreign-strong']) {
    const t = await page.evaluate((n) => window.parityBubbles.time(n), name);
    const sm = (tag) => `step 1 ${t[`cpuStep1Cap500${tag}`].toFixed(1)} ms, step 3 ${t[`cpuStep3Cap500${tag}`].toFixed(1)} ms`;
    console.log(`timing ${name} (smooth unions, processor with the 500 cap): hard seams (smooth 0) ${sm('Hard')}; card with smooth 0 ${t.gpuHard.toFixed(1)} ms vs smooth on, exact march ${t.gpu.toFixed(1)} ms, shade ${t.gpuShade.toFixed(1)} ms (step 2 ${t.gpuShadeStep2.toFixed(1)}, step 3 ${t.gpuShadeStep3.toFixed(1)}); shade (the game's way without a card) ${sm('Shade')}; exact march ${sm('March')}`);
    console.log(`timing ${name}: ${t.spheres} spheres in the map; processor step 1 cap 500 ${t.cpuStep1Cap500.toFixed(1)} ms, step 1 no cap ${t.cpuStep1NoCap.toFixed(1)} ms, step 3 cap 500 ${t.cpuStep3Cap500.toFixed(1)} ms; card ${t.gpu.toFixed(1)} ms in all, of which ${t.gpuPrep.toFixed(1)} ms is the scene's binning and packing on the processor (${t.gpuSpheres} spheres sent); filled territory: ${t.fillRegions} regions, precompute ${t.fillMs.toFixed(0)} ms once; without it the processor's step 1 takes ${t.cpuStep1NoFill.toFixed(1)} ms and the card ${t.gpuNoFill.toFixed(1)} ms`);
  }
  const lost = await page.evaluate(() => window.parityBubbles.lost());
  const lostOk = lost.before.gpu && !lost.during.gpu && !lost.lost.gpu && lost.after.gpu && lost.again.gpu;
  console.log(`context lost between frames: the frames used the card ${JSON.stringify(['before', 'during (event not yet in)', 'lost', 'restored', 'again'].map((k, i) => [k, [lost.before, lost.during, lost.lost, lost.after, lost.again][i].gpu]))} ${lostOk ? 'ok: processor while lost, card again once restored' : 'NOT AS EXPECTED'}`);
  if (!lostOk) bad++;
  if (shots) {
    fs.mkdirSync(OUT, { recursive: true });
    const { SHOTS } = await import(pathToFileURL(path.join(ROOT, 'dev', 'galmap-cases.js')).href);
    const by = (n) => SHOTS.find((s) => s.name === n).o;
    const LIST = [
      ['sol-cpu', by('real-sol'), { gpu: false, step: 3, cap: 500 }], // (what the processor falls back to over the budget: 3x3 blocks, the nearest 500)
      ['sol-cpu-full', by('real-sol'), { gpu: false, step: 1, cap: 1e9 }], // (the reference: every ray, no cap)
      ['sol-gpu', by('real-sol'), { gpu: true }],
      ['thal-cpu', by('real-thal-a'), { gpu: false, step: 3, cap: 500 }], ['thal-gpu', by('real-thal-a'), { gpu: true }],
      ['behind-cpu', by('behind-b'), { gpu: false, step: 1 }], ['behind-gpu', by('behind-b'), { gpu: true }],
      ['wall-cpu', by('wall-a'), { gpu: false, step: 1 }], ['wall-gpu', by('wall-a'), { gpu: true }],
    ];
    for (const scale of [1, 3]) {
      const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: scale })).newPage();
      p.on('pageerror', (e) => console.log('page error:', e.message));
      await p.goto(`${base}/dev/galmap-bubbles.html`);
      await p.waitForFunction(() => window.galmapReady, null, { timeout: 90000 });
      for (const [name, o, extra] of LIST) {
        const info = await p.evaluate((o) => window.galmapShot(o), { ...o, ...extra });
        const file = path.join(OUT, `gpu-bubbles-${name}${scale === 3 ? '-3x' : ''}.png`);
        await p.locator('#c').screenshot({ path: file });
        console.log(path.relative(ROOT, file), JSON.stringify({ gpu: info.drawn.gpu, n: info.drawn.n, step: info.drawn.step }));
      }
    }
  }
  if (shadeShots) { // (the map's three ways to draw the Sol view's bubbles, each at the game's own smooth mode or the exact one)
    const dir = path.join(ROOT, 'docs', 'gpu-map-shade');
    fs.mkdirSync(dir, { recursive: true });
    const { SHOTS } = await import(pathToFileURL(path.join(ROOT, 'dev', 'galmap-cases.js')).href);
    const sol = SHOTS.find((s) => s.name === 'real-sol').o;
    const p = await (await browser.newContext({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 })).newPage();
    p.on('pageerror', (e) => console.log('page error:', e.message));
    await p.goto(`${base}/dev/galmap-bubbles.html`);
    await p.waitForFunction(() => window.galmapReady, null, { timeout: 90000 });
    for (const [name, extra] of [['sol-cpu-shade', { gpu: false, step: 1, cap: 1e9, smoothMode: 'shade' }], ['sol-gpu-march', { gpu: true, smoothMode: 'march' }], ['sol-gpu-shade', { gpu: true, smoothMode: 'shade' }]]) {
      const info = await p.evaluate((o) => window.galmapShot(o), { ...sol, ...extra });
      const file = path.join(dir, `${name}-3x.png`);
      await p.locator('#c').screenshot({ path: file });
      console.log(path.relative(ROOT, file), JSON.stringify({ gpu: info.drawn.gpu, n: info.drawn.n, step: info.drawn.step }));
    }
  }
} finally { await browser.close(); srv.close(); }
process.exit(bad ? 1 : 0);
