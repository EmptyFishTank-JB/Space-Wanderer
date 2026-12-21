// Rehearses the GPU warm-up's per-pass degradation on a real card with none: headless Chromium (SwiftShader) with ?gpureal=1 (every pass on, the warm-up staged as on a player's card) and the per-warmer
// test hooks (?gpuwarm=, src/render/gpu/context.js parseWarmHooks) that make one warmer too slow or throw. Checks, in the page itself: the slow pass is left on the processor and the rest are on the card,
// the options' RENDERER note says so, the skip is kept (localStorage) and the next start does not build it, and RETRY SKIPPED GPU PASSES (context.js retrySkippedGpuPasses) prepares it again.
//   node tools/gpu-skip-probe.mjs [--timeout 300] [--json out.json] [--only lazy]
// Exit code 0 when every check held, 1 when one did not; prints "skipped: no Playwright" and exits 0 where there is none.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const TIMEOUT = Number(opt('--timeout', 300)) * 1000, JSON_OUT = opt('--json', ''), ONLY = opt('--only', ''); // (--only lazy: just the lazy programs' scenario)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('swProbeInit')) { localStorage.clear(); sessionStorage.setItem('swProbeInit', '1'); } localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
const results = [], checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? '  ' + detail : ''}`); };
const base = `http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=mw1:0.-1.-1.4&gpureal=1&renderer=gpu`;

/** Boot (or reload) with a query, wait for the warm-up to end, and read what the page says about it. */
async function boot(page, query, label) {
  const t0 = Date.now();
  await page.goto(base + query);
  await page.waitForFunction(() => window.__pilot && window.__pilot.session, null, { timeout: TIMEOUT }).catch(() => console.log('no __pilot in time'));
  const until = Date.now() + TIMEOUT;
  let ws = null;
  while (Date.now() < until) {
    await page.waitForTimeout(500);
    ws = await page.evaluate(async () => { const c = await import('/src/render/gpu/context.js'); return c.gpuWarmState(); }).catch(() => null);
    if (ws && ws.state !== 'running' && ws.state !== 'idle') break;
  }
  const out = await page.evaluate(async () => {
    const c = await import('/src/render/gpu/context.js'), ch = await import('/src/render/gpu/choose.js'), dg = await import('/src/render/gpu/diagnostics.js');
    const d = c.gpuDecide('gpu', location.search, true), D = dg.gpuDiagnostics();
    return {
      warm: c.gpuWarmState(), decided: { path: d.path, reason: d.reason }, skipped: c.gpuSkippedList(), note: ch.rendererNote('gpu', d), on: Object.fromEntries(['sea', 'sea clouds', 'ground', 'models', 'under', 'fx'].map((f) => [f, c.gpuFeatureOn(f)])),
      kept: JSON.parse(localStorage.getItem('space-wanderer.gpuSkips') || 'null'), steps: D.slices.map((s) => ({ label: s.label, ms: s.ms })), programs: D.programs.map((p) => ({ label: p.label, fs: p.fsChars, ms: p.totalMs, ok: p.ok, waitMs: p.waitMs })),
      text: dg.gpuDiagnosticsText(D).split('\n').filter((l) => /PASSES LEFT|sea|ground/.test(l)).slice(0, 8), notice: c.takeGpuNotice(),
    };
  }).catch((e) => ({ err: String(e) }));
  out.label = label; out.waitedS = (Date.now() - t0) / 1000;
  results.push(out);
  console.log(`\n== ${label} (${out.waitedS.toFixed(1)} s): warm ${JSON.stringify(out.warm)}  ->  ${JSON.stringify(out.decided)}  note: ${out.note}`);
  return out;
}

const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
// 1. the sea too slow (its budget 1 ms): left on the processor, the rest on the card
let r;
if (ONLY !== 'lazy') {
r = await boot(page, '&gpuwarm=sea:budget=1', 'the sea over its budget');
check('the GPU is on (not software) with the sea skipped', r.decided.path === 'gpu' && r.warm.state === 'ready', JSON.stringify(r.decided));
check('the sea is skipped as slow, the ground, models and the rest are on', r.skipped.some((s) => s.feature === 'sea' && s.why === 'slow') && r.on.ground && r.on.models && r.on.fx && !r.on.sea, JSON.stringify(r.skipped));
check('the note says GPU · SEA ON PROCESSOR (TOO SLOW TO PREPARE)', /^GPU · SEA.* ON PROCESSOR \(TOO SLOW TO PREPARE\)/.test(r.note), r.note);
check('the skip is kept for this card and build', !!(r.kept && Object.values(r.kept.cards).some((c) => c.sea && c.sea.why === 'slow')), JSON.stringify(r.kept));
check('the abandoned sea programs were never asked for (no wait on them): none of the sea\'s kicked programs has a result', r.programs.length > 0 && r.programs.filter((p) => p.label === 'sea').every((p) => p.ok === null && p.waitMs === 0), JSON.stringify(r.programs.filter((p) => p.label === 'sea')));
check('the diagnostics list the skipped pass with its time', r.text.some((l) => /PASSES LEFT ON THE PROCESSOR \(\d+\)/.test(l)) && r.text.some((l) => /sea\s+slow/.test(l)), r.text.join(' | '));
// 2. the next start (the page address as the game has it: no hook): the kept skip means the sea is not built at all
r = await boot(page, '', 'the next start, the skip kept');
check('the next start does not build the sea', !r.programs.some((p) => p.label === 'sea') && r.skipped.some((s) => s.feature === 'sea' && s.kept), JSON.stringify(r.skipped));
check('and the GPU is still on, the same note', r.decided.path === 'gpu' && /SEA/.test(r.note), r.note);
// 3. RETRY SKIPPED GPU PASSES
const retried = await page.evaluate(async () => { const c = await import('/src/render/gpu/context.js'); return c.retrySkippedGpuPasses(); });
check('the retry forgets the kept skip and names the pass', retried.retried.includes('sea') && retried.cleared >= 1, JSON.stringify(retried));
{
  const until = Date.now() + TIMEOUT; let ws = null;
  while (Date.now() < until) { await page.waitForTimeout(500); ws = await page.evaluate(async () => (await import('/src/render/gpu/context.js')).gpuWarmState()); if (ws.state === 'ready') break; }
  const after = await page.evaluate(async () => { const c = await import('/src/render/gpu/context.js'), ch = await import('/src/render/gpu/choose.js'); const d = c.gpuDecide('gpu', location.search, true); return { on: c.gpuFeatureOn('sea'), skipped: c.gpuSkippedList(), note: ch.rendererNote('gpu', d), path: d.path, kept: localStorage.getItem('space-wanderer.gpuSkips') }; });
  check('the sea is prepared again and on the card, nothing skipped', after.on && after.skipped.length === 0 && after.path === 'gpu' && /^GPU/.test(after.note) && !/PROCESSOR/.test(after.note), JSON.stringify(after));
  check('and nothing is kept', !after.kept || Object.keys(JSON.parse(after.kept).cards).length === 0, after.kept || '');
}
// 4. a warmer that throws (the ground), forced
await page.evaluate(() => { try { localStorage.clear(); } catch { /* (not on the game's page yet) */ } });
r = await boot(page, '&gpuwarm=ground:throw', 'the ground made to throw');
check('a forced throw leaves the ground on the processor, the sea and the rest on the card', r.decided.path === 'gpu' && r.skipped.length === 1 && r.skipped[0].feature === 'ground' && r.skipped[0].why === 'error' && r.on.sea && r.on.models, JSON.stringify(r.skipped));
check('the note says it would not build', /GROUND ON PROCESSOR \(WOULD NOT BUILD HERE\)/.test(r.note), r.note);
// 5. the sea's clouds over a budget of their own (the water stays on the card)
await page.evaluate(() => { try { localStorage.clear(); } catch { /* (not on the game's page yet) */ } });
r = await boot(page, '&gpuwarm=sea%20clouds:budget=1', 'the sea\'s clouds over their budget');
check('the clouds\' volume is left on the processor, the water is not', r.skipped.length === 1 && r.skipped[0].feature === 'sea clouds' && r.on.sea && !r.on['sea clouds'], JSON.stringify(r.skipped));
}
// 6. the lazy programs (the cloud shadows' field, the storm): not at boot, built a frame at a time when wanted, skipped and kept when they are not there in time
await page.evaluate(() => { try { localStorage.clear(); } catch { /* (not on the game's page yet) */ } });
r = await boot(page, '', 'the lazy programs');
check('the boot leaves nothing skipped, and the storm and the cloud shade are not built by it', r.skipped.length === 0 && r.programs.filter((p) => p.label === 'sea clouds').length === 4, JSON.stringify(r.programs.map((p) => p.label + ':' + p.fs)));
const lazy = await page.evaluate(async () => {
  const S = await import('/src/flight/gpu-sea-draw.js'), g = S.gpuSea();
  if (!g) return { err: 'no sea drawer' };
  const out = { first: !!g.lazy('storm'), stormAtBoot: !!g.storm };
  let n = 0;
  while (!g.lazy('storm') && n++ < 600) await new Promise((ok) => setTimeout(ok, 100));
  out.built = !!g.storm; out.frames = n; out.mode = !!g.stormMode;
  out.shade = (() => { g.lazy('shade'); return true; })();
  return out;
});
check('the storm\'s program is kicked on first use (not there that frame), then there, with its mode uniform', lazy.first === false && lazy.stormAtBoot === false && lazy.built === true && lazy.mode, JSON.stringify(lazy));
// (a lazy build that is not there in time is dropped, skipped and kept: tests/gpu-sea-lazy.test.mjs, with a card whose builds never finish; SwiftShader's are done at once)
await browser.close(); srv.close();
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length} of ${checks.length} checks held`);
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ checks, results }, null, 1));
process.exit(failed.length ? 1 : 0);
