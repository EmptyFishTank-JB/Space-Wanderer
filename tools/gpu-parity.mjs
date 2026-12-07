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
const valued = new Set(['--scales', '--reps', '--shots']);
const want = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));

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

let failed = false;
const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));
try {
  // ── parity ──
  const p = await page('/dev/gpu-parity.html');
  await ready(p);
  const names = await p.evaluate(() => window.parity.SHOTS);
  const only = want.length ? names.filter((n) => want.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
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
  // ── the ways back to the processor ──
  const lost = await p.evaluate(() => window.parity.fallback.lost());
  const lostOk = lost.decisionNext.path === 'gpu' && lost.next.identical && lost.drawRunLost === false && lost.untouched && !lost.black && lost.decisionAfterEvent.reason === 'lost' && lost.decisionRestored.path === 'gpu' && lost.runAfter && lost.runAfter.ok && lost.after.ok;
  console.log(`${lostOk ? 'ok  ' : 'FAIL'} the card lost between frames: the next frame the processor's (same as SOFTWARE: ${lost.next.identical}, black: ${lost.black}), drawRun on the lost card ${lost.drawRunLost} (raster untouched: ${lost.untouched}), then '${lost.decisionAfterEvent.reason}'; restored: ${lost.decisionRestored.path}, its run ${lost.runAfter && lost.runAfter.ok ? 'on the card' : 'not drawn'}, parity ${lost.after.ok ? 'kept' : 'LOST'} (same ${fmt(lost.after.eqPct, 3)}%, max ${lost.after.max})`);
  failed ||= !lostOk;
  await p.context().close();

  const nw = await page('/dev/gpu-parity.html', counting(true));
  await ready(nw);
  const no = await nw.evaluate(() => window.parity.fallback.noWebgl2());
  const noOk = no.decision.path === 'software' && no.decision.reason === 'no-webgl2' && !no.made && no.asked.identical && no.forced.identical;
  console.log(`${noOk ? 'ok  ' : 'FAIL'} no WebGL2: ${no.decision.path} / ${no.decision.reason}, a card made: ${no.made}, frames as SOFTWARE's: ${no.asked.identical} (and with the GPU forced on: ${no.forced.identical})`);
  failed ||= !noOk;
  await nw.context().close();

  const pu = await page('/dev/gpu-parity.html?renderer=software', counting(false));
  await ready(pu);
  const url = await pu.evaluate(() => ({ ...window.parity.fallback.url(), contexts: window.__gl2 }));
  const urlOk = url.decision.path === 'software' && url.decision.reason === 'url' && !url.made && url.contexts === 0 && url.frames.identical;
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
