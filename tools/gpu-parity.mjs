// The worlds on the graphics card against the processor, in a real browser: dev/gpu-parity.html run headless in
// Chromium on SwiftShader (ANGLE's, the processor standing in for a card: the same card wherever it's run), every shot
// at render scales 1, 2 and 3, the two rasters compared pixel by pixel against the GPU plan's tolerances; then the
// ways back to the processor: no WebGL2, the card lost between frames and back, the page address asking for
// software, and RENDERER on SOFTWARE making no card at all (in the page and in the game itself).
//
//   node tools/gpu-parity.mjs                 every shot at 1x, 2x and 3x, and the four ways back
//   node tools/gpu-parity.mjs earth mars      the shots named (any part of the name)
//   node tools/gpu-parity.mjs --scales 1,2    those scales; --reps 7 frames timed each way (5)
//   node tools/gpu-parity.mjs --lavapipe      Mesa's lavapipe for the card (ANGLE on Vulkan; skipped where there's none)
//   node tools/gpu-parity.mjs --shots DIR     the SOFTWARE and GPU pictures side by side, a PNG each shot, into DIR
//   node tools/gpu-parity.mjs hole            the black holes only (any shot named hole...: holeFeedingFace, holeSgrA, ...)
//   node tools/gpu-parity.mjs --hole-scales 1,2 --hole-modes port,pixel,flight    the holes' scales and comparisons
//   node tools/gpu-parity.mjs --hole-shots DIR    the holes' pictures for docs/blackholes (gpu-feeding-face_1x.png, _3x, ...)
//   node tools/gpu-parity.mjs models          the models on the card against the processor (ships, stations, rocks, the rover): tools/gpu-parity-models.mjs
//   node tools/gpu-parity.mjs --turning DIR       the view turning near a feeding hole: cpu-turning-before, cpu-turning, gpu-turning
//
// The black holes (the card's pass, gpu-hole.js) are compared in the same page: the processor as ideal as it goes (every cell a
// pixel, every row a frame) against the card emulating that grid ('port': the shader itself), against the card tracing every
// pixel's own ray ('pixel': the grid's half-pixel blur is the difference), and the processor as the game flies it (cells of
// two or three pixels, a few rows a frame) against the card ('flight'); the match is the share of the card's box within 2, 8 and
// 24 levels (of 255), the mean error, and the share within 8 once both are blurred 3 x 3.
//
// Prints a table and the four checks; exits 1 when anything is out of tolerance. The table: the run (its entries, its
// box's share of the screen, and its route: 'card' where the card's cost sends it there, 'cpu' where the processor
// keeps it, a run too small to be worth the trip); the comparison (every run sent to the card for it, whatever its
// route); and the times, medians in ms: the run on the processor and on the card, the worlds and the whole frame each
// way as the game draws them (by the route). A run routed to the card must be no slower there. Playwright from
// $PLAYWRIGHT or /opt/node-tools/node_modules/playwright: without it, it says 'skipped' and exits 0 (the Node tests
// never need it).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const scales = opt('--scales', '1,2,3').split(',').map(Number), reps = +opt('--reps', 5), shotsDir = opt('--shots', null);
const valued = new Set(['--scales', '--reps', '--shots', '--hole-scales', '--hole-modes', '--hole-shots', '--turning', '--model-shots']);
const holeScales = opt('--hole-scales', '1').split(',').map(Number), holeModes = opt('--hole-modes', 'port,pixel,flight').split(','), holeShotsDir = opt('--hole-shots', null), turningDir = opt('--turning', null);
const want = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
// (the models' parity, tools/gpu-parity-models.mjs: `models`, or the names of its shots; `models` alone leaves the worlds and the holes out)
const modelsShotsDir = opt('--model-shots', null), modelsAsked = want.includes('models'), MODEL_SHOTS = ['stationapproach', 'hangar', 'menucombat', 'rockfield', 'dogfight', 'rover'];
const modelsRun = !want.length || modelsAsked || want.some((w) => MODEL_SHOTS.some((n) => n.includes(w.toLowerCase())));

let chromium;
try {
  const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs';
  ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at));
} catch {
  console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)');
  process.exit(0);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
/** The repository, served as the game is (the page imports the game's own modules). */
function serve() {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, base: `http://127.0.0.1:${srv.address().port}` })));
}

/** Count every WebGL2 context asked for (window.__gl2), and with block, refuse them all (canvas and OffscreenCanvas). */
const counting = (block) => `(() => {
  window.__gl2 = 0;
  for (const C of [globalThis.HTMLCanvasElement, globalThis.OffscreenCanvas]) {
    if (!C) continue;
    const get = C.prototype.getContext;
    C.prototype.getContext = function (kind, ...a) { if (kind === 'webgl2') { window.__gl2++; if (${block}) return null; } return get.call(this, kind, ...a); };
  }
})();`;

const { srv, base } = await serve();
// the card: SwiftShader, pinned (a machine with a real card would use it otherwise); or Mesa's lavapipe through ANGLE's
// Vulkan, where its driver is installed
let launch = { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
if (args.includes('--lavapipe')) {
  const icd = ['/usr/share/vulkan/icd.d', '/etc/vulkan/icd.d', '/usr/local/share/vulkan/icd.d'].flatMap((d) => { try { return fs.readdirSync(d).filter((f) => /^lvp_icd/.test(f)).map((f) => path.join(d, f)); } catch { return []; } })[0];
  if (!icd) { console.log('skipped: no lavapipe here (no lvp_icd*.json in the Vulkan driver folders)'); process.exit(0); }
  launch = { headless: true, args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=native'], env: { ...process.env, VK_ICD_FILENAMES: icd } };
}
const browser = await chromium.launch(launch);
const errors = [];
async function page(url, init = null) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${url}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`${url}: ${m.text()}`); });
  await p.goto(`${base}${url}`);
  return p;
}
const ready = (p) => p.waitForFunction(() => window.parityReady, null, { timeout: 120000 });

/** A picture on the page (a canvas by id) alone at the top left corner, screenshot at its own size, a pixel of it a pixel of the file. */
async function shotOf(p, id, file) {
  const { w, h } = await p.evaluate((id) => window.parityHoles.showAlone(id), id);
  await p.screenshot({ path: file, clip: { x: 0, y: 0, width: w, height: h } });
}
let failed = false;
const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));
try {
  // ── parity ──
  const p = await page('/dev/gpu-parity.html');
  await ready(p);
  const names = await p.evaluate(() => window.parity.SHOTS);
  const only = modelsAsked ? [] : want.length ? names.filter((n) => want.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parity.run(o), { scales, reps, only });
  console.log(`card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); failed = true; }
  const cols = ['shot', 's', 'run', 'box%', 'route', 'same%', 'max', '>2%', '>8%', 'covXor', 'zRel', 'glare', 'run cpu', 'run gpu', 'worlds cpu', 'worlds gpu', 'frame cpu', 'frame gpu'];
  const rows = out.results.map((r) => {
    const c = r.cmp, m = r.ms;
    return [r.shot, `${r.s}`, r.run ? `${r.run.n}${r.run.ok ? '' : '!'}` : '-', r.run ? fmt(r.run.pct) : '-', r.run ? (r.run.sent ? 'card' : 'cpu') : '-', fmt(c.eqPct, 3), `${c.max}`, fmt(c.over2Pct, 3), fmt(c.over8Pct, 3), `${c.covXor}`, c.zRel ? c.zRel.toExponential(1) : '0', c.glare ? (c.glare.seen ? 'seen' : 'hidden') : '-', fmt(m.cpuRun), fmt(m.gpRun), fmt(m.swWorlds), fmt(m.gpWorlds), fmt(m.swFrame), fmt(m.gpFrame)];
  });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  for (const r of out.results) {
    const bad = r.verdicts.filter(([, ok]) => !ok).map(([n]) => n);
    // (a run the card's cost sends there should be no slower there than on the processor; one it keeps here may be)
    if (r.run && r.run.sent && r.ms.gpRun != null && r.ms.cpuRun != null && r.ms.gpRun > r.ms.cpuRun) bad.push(`sent to the card, and slower there than on the processor (${fmt(r.ms.gpRun)} > ${fmt(r.ms.cpuRun)} ms)`);
    if (r.run && !r.run.ok) bad.push('the run failed on the card');
    if (bad.length) { failed = true; console.log(`FAIL ${r.shot} ${r.s}x: ${bad.join('; ')}`); }
  }
  const planned = out.results.filter((r) => r.run), sent = planned.filter((r) => r.run.sent);
  console.log(`${out.results.length} shots and scales: ${planned.length} with a run (each drawn on the card for the comparison: ${planned.filter((r) => r.run.ok).length} went through), ${sent.length} routed to the card by its cost, ${planned.length - sent.length} kept on the processor`);
  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    for (const n of only || names) for (const s of [1, 2]) {
      const id = await p.evaluate(([n, s]) => window.parity.pair(n, s), [n, s]);
      await p.locator(`#${id}`).screenshot({ path: path.join(shotsDir, `${n}-${s}x.png`) });
    }
    console.log(`pictures in ${shotsDir}`);
  }

  // ── the black holes ──
  const holeNames = await p.evaluate(() => window.parityHoles.SHOTS);
  const holeOnly = modelsAsked ? [] : want.length ? holeNames.filter((n) => want.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  if (!want.length || holeOnly.length) {
    const H = await p.evaluate((o) => window.parityHoles.holes(o), { scales: holeScales, modes: holeModes, reps: Math.min(reps, 3), only: holeOnly });
    console.log(`\nblack holes on the card: ${H.hole ? 'built' : 'NOT BUILT (the processor draws them)'}`);
    if (!H.hole) failed = true;
    const hc = ['shot', 's', 'comparison', 'box%', '<=2%', '<=8%', '<=24%', 'mae', 'blur<=8%', 'outside', 'covXor', 'zRel', 'cpu ms', 'gpu ms', 'pass ms'];
    const hr = H.results.map((r) => { const c = r.cmp; return [r.shot, `${r.s}`, r.mode, c ? fmt(c.boxPct) : '-', c ? fmt(c.le2, 2) : '-', c ? fmt(c.le8, 2) : '-', c ? fmt(c.le24, 2) : '-', c ? fmt(c.mae, 2) : '-', c ? fmt(c.blur8, 2) : '-', c ? `${c.outside}` : '-', c ? `${c.covXor}` : '-', c ? (c.zRel ? c.zRel.toExponential(1) : '0') : '-', fmt(r.ms.sw), fmt(r.ms.gp), fmt(r.ms.pass)]; });
    const hw = hc.map((h, i) => Math.max(h.length, ...hr.map((r) => r[i].length)));
    const hl = (r) => r.map((v, i) => (i < 3 ? v.padEnd(hw[i]) : v.padStart(hw[i]))).join('  ');
    console.log(hl(hc)); for (const r of hr) console.log(hl(r));
    for (const r of H.results) {
      const bad = [], c = r.cmp;
      if (!r.ok || !c) bad.push('the card drew nothing');
      else {
        if (c.outside) bad.push(`${c.outside} pixels changed outside the pass's box`);
        if (c.covXor) bad.push(`coverage differs at ${c.covXor} pixels`);
        if (!(c.zRel <= 1e-3)) bad.push(`depth ${c.zRel}`);
        if (r.mode === 'port' && !(c.le8 >= 99.9 && c.le2 >= 99.5)) bad.push(`the port is ${fmt(c.le2, 2)}% within 2 and ${fmt(c.le8, 2)}% within 8, under 99.5 and 99.9`);
        if (r.mode === 'pixel' && !(c.blur8 >= 90)) bad.push(`blurred 3x3 only ${fmt(c.blur8, 2)}% within 8, under 90`);
      }
      if (bad.length) { failed = true; console.log(`FAIL ${r.shot} ${r.s}x ${r.mode}: ${bad.join('; ')}`); }
    }
    if (holeShotsDir) {
      fs.mkdirSync(holeShotsDir, { recursive: true });
      const docName = { holeFeedingFace: 'gpu-feeding-face', holeFeedingEdge: 'gpu-feeding-edge', holeFeedingTilted: 'gpu-feeding-tilted', holeSgrA: 'gpu-sgra-observed', holeLone: 'gpu-lone-lens', holeBehindPlanet: 'gpu-feeding-behind-planet' };
      for (const n of holeOnly || holeNames) for (const k of [1, 3]) {
        const id = await p.evaluate(([n, k]) => window.parityHoles.holePicture(n, 1, 'gp', 'pixel', k), [n, k]);
        await shotOf(p, id, path.join(holeShotsDir, `${docName[n] || n}_${k}x.png`));
      }
      for (const n of holeOnly || holeNames) {
        const id = await p.evaluate((n) => window.parityHoles.holePair(n, 1, 'port', 2), n);
        await p.locator(`#${id}`).screenshot({ path: path.join(holeShotsDir, `parity-${(docName[n] || n).replace(/^gpu-/, '')}.png`) });
      }
      console.log(`hole pictures in ${holeShotsDir}`);
    }
    if (turningDir) {
      fs.mkdirSync(turningDir, { recursive: true });
      for (const k of [1, 3]) {
        const T = await p.evaluate((k) => window.parityHoles.turning({ k, frames: 16, yaw: 0.012, pitch: 0.004, roll: 0.03 }), k);
        if (k === 1) {
          const f = (x) => (x == null ? '-' : x.toFixed(2));
          console.log('the view turning (16 frames, rolling 0.03 rad a frame, yawing 0.012, pitching 0.004), the last frame against the one-pixel grid traced afresh:');
          for (const [n, label] of [['sw', 'processor, rows staggered, as it was'], ['fix', 'processor, the grid kept in its axes and read turned'], ['gp', 'card']]) console.log(`  ${label.padEnd(52)} mean error ${f(T.out[n].mae)} levels, ${f(T.out[n].over24)}% of pixels over 24 off, grid ${T.out[n].gasMode || '-'}`);
        }
        const suffix = k === 1 ? '' : '_3x';
        for (const [n, file] of [['sw', 'cpu-turning-before'], ['fix', 'cpu-turning'], ['gp', 'gpu-turning']]) await shotOf(p, T.ids[n], path.join(turningDir, `${file}${suffix}.png`));
      }
      console.log(`turning pictures in ${turningDir}`);
    }
  }
  // ── the models ──
  if (modelsRun) {
    const { runModels } = await import('./gpu-parity-models.mjs');
    failed = (await runModels({ browser, base, page, ready, want, scales, reps, shotsDir: modelsShotsDir, diffs: args.includes('--model-diffs') })) || failed;
  }
  // ── the ways back to the processor ──
  const lost = await p.evaluate(() => window.parity.fallback.lost());
  const lostOk = lost.decisionNext.path === 'gpu' && lost.next.identical && lost.drawRunLost === false && lost.untouched && !lost.black && lost.decisionAfterEvent.reason === 'lost' && lost.decisionRestored.path === 'gpu' && lost.runAfter && lost.runAfter.ok && lost.after.ok;
  console.log(`${lostOk ? 'ok  ' : 'FAIL'} the card lost between frames: the next frame the processor's (same as SOFTWARE: ${lost.next.identical}, black: ${lost.black}), drawRun on the lost card ${lost.drawRunLost} (raster untouched: ${lost.untouched}), then '${lost.decisionAfterEvent.reason}'; restored: ${lost.decisionRestored.path}, its run ${lost.runAfter && lost.runAfter.ok ? 'on the card' : 'not drawn'}, parity ${lost.after.ok ? 'kept' : 'LOST'} (same ${fmt(lost.after.eqPct, 3)}%, max ${lost.after.max})`);
  failed ||= !lostOk;
  const hl = await p.evaluate(() => window.parity.fallback.holeLost());
  const hlOk = hl.onCardBefore && hl.next.identical && hl.next.pass == null && hl.decisionRestored.path === 'gpu' && hl.onCardAfter;
  console.log(`${hlOk ? 'ok  ' : 'FAIL'} the card lost with a black hole on it: the hole was on the card (${hl.onCardBefore}), the next frame the processor's (same as SOFTWARE: ${hl.next.identical}, the card drew it: ${hl.next.pass != null}); restored: ${hl.decisionRestored.path}, the hole on the card again (${hl.onCardAfter})`);
  failed ||= !hlOk;
  await p.context().close();

  const nw = await page('/dev/gpu-parity.html', counting(true));
  await ready(nw);
  const no = await nw.evaluate(() => window.parity.fallback.noWebgl2());
  const noOk = no.decision.path === 'software' && no.decision.reason === 'no-webgl2' && !no.made && no.asked.identical && no.forced.identical && no.hole.identical && no.hole.pass == null;
  console.log(`${noOk ? 'ok  ' : 'FAIL'} no WebGL2: ${no.decision.path} / ${no.decision.reason}, a card made: ${no.made}, frames as SOFTWARE's: ${no.asked.identical} (and with the GPU forced on: ${no.forced.identical}; a black hole too: ${no.hole.identical})`);
  failed ||= !noOk;
  await nw.context().close();

  const pu = await page('/dev/gpu-parity.html?renderer=software', counting(false));
  await ready(pu);
  const url = await pu.evaluate(() => ({ ...window.parity.fallback.url(), contexts: window.__gl2 }));
  const urlOk = url.decision.path === 'software' && url.decision.reason === 'url' && !url.made && url.contexts === 0 && url.frames.identical && url.hole.identical;
  console.log(`${urlOk ? 'ok  ' : 'FAIL'} ?renderer=software with the row on GPU: ${url.decision.path} / ${url.decision.reason}, WebGL2 contexts made: ${url.contexts}, frames as SOFTWARE's: ${url.frames.identical}`);
  failed ||= !urlOk;
  await pu.context().close();

  const ps = await page('/dev/gpu-parity.html', counting(false));
  await ready(ps);
  const sw = await ps.evaluate(() => window.parity.fallback.software());
  await ps.context().close();
  // and the game itself, a new player's (SOFTWARE): booted and drawing, never a WebGL2 context
  const g = await page('/', counting(false));
  await g.waitForFunction(() => window.terrarium && window.terrarium.renderer && window.terrarium.renderer.pilot, null, { timeout: 60000 });
  await g.waitForTimeout(3000);
  const game = await g.evaluate(async () => { const G = await import('/src/render/graphics.js'); return { setting: G.gfx('renderer'), path: G.live.renderer.path, contexts: window.__gl2 }; });
  await g.context().close();
  const swOk = sw.decision.path === 'software' && sw.decision.reason === 'setting' && !sw.made && sw.contexts === 0 && game.setting === 'software' && game.path === 'software' && game.contexts === 0;
  console.log(`${swOk ? 'ok  ' : 'FAIL'} RENDERER on SOFTWARE: no card made (WebGL2 contexts: ${sw.contexts} in the page, ${game.contexts} in the game, a new player's setting ${game.setting})`);
  failed ||= !swOk;
} catch (e) {
  failed = true;
  console.log(`FAIL ${e.stack || e}`);
} finally {
  await browser.close();
  srv.close();
}
if (errors.length) { console.log(`page errors:\n  ${errors.slice(0, 12).join('\n  ')}`); failed = true; }
console.log(failed ? 'FAILED' : 'passed');
process.exit(failed ? 1 : 0);
