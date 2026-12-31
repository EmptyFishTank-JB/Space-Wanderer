// How long each program of the GPU warm-up takes to build on this machine's card, one at a time: the tool for the Direct3D 11 compile problem (docs/engine/d3d-shaders.md).
//
//   node tools/shader-build-times.mjs [--realgpu] [--angle d3d11|gl|...] [--looprule d3d|gl|none] [--out docs/engine/d3d-shaders] [--sources file.json] [--only text] [--parallel] [--dump dir] [--repeat n] [--from N]
//
// 1. Collect: the game opened cold with ?loading=1&renderer=gpu (?gpureal=1&looprule=d3d on SwiftShader, so every pass of a real card is warmed, its loops as Direct3D's are) and every program linked on a real WebGL2 context until the
//    loading screen ends is recorded ([vs, fs], the warm-up step that built it, the file that asked for it). The card's own warm-up (context.js) and the loading screen's (warm-list.js) are both
//    in it. --sources file.json reuses a list saved by an earlier run (the run's `sources-<angle>.json`) and skips this step (useful on D3D11, whose warm-up itself takes minutes).
// 2. Time: a fresh page and context build each distinct program alone, in turn: compile both shaders, link, then poll KHR_parallel_shader_compile's COMPLETION_STATUS_KHR on the vertex shader,
//    the fragment shader and the program until all three are done (where the extension is missing, LINK_STATUS is asked, which waits). Each source gets a unique `#define` after its #version line, so
//    no cache (the browser's program cache, its disk cache, ANGLE's blob cache) can serve it: every number is a cold build. The browser is also started with the program caches off.
//    --parallel: afterwards every program kicked at once and waited for (what the loading screen does): the wall time of the whole set.
// 3. Report: a ranked table (program, warm-up step, file, vertex + fragment source size, translated size where WEBGL_debug_shaders answers, vs / fs / link ms) and the total, printed and written to
//    <out>/times-<angle>.md and .json. --dump dir writes each program's sources (and the translated ones: HLSL on D3D11) for reading.
//
// --angle sets SW_ANGLE for tools/browser-launch.mjs (ANGLE's backend: gl, d3d11, d3d11on12, vulkan); only with --realgpu. Here (no --realgpu) the card is SwiftShader and its times are SwiftShader's.
// Crashes: each row is appended to <out>/rows-<angle>.jsonl as it is measured. A program that crashes the page (Direct3D's compiler has, on the near sea's clouds) is written as CRASHED, the
// page is opened again and the next program goes on. --from N starts at program N (1-based, the collected list's order) and keeps the rows before it from the jsonl, so a run cut short can be
// finished: `--sources <out>/sources-<angle>.json --from 91`.
// Nothing is read back: no readPixels, no draws.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const REAL = realGpu(args);
if (opt('--angle')) process.env.SW_ANGLE = opt('--angle');
const ANGLE = REAL ? (process.env.SW_ANGLE || 'gl') : 'swiftshader';
const FROM = Math.max(1, Number(opt('--from', 1)) || 1), OUT = path.resolve(ROOT, opt('--out', 'docs/engine/d3d-shaders')), SOURCES = opt('--sources'), ONLY = opt('--only'), PAR = flag('--parallel'), DUMP = opt('--dump'), REPEAT = Math.max(1, Number(opt('--repeat', 1)) || 1);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };

let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (u === '/__blank') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!DOCTYPE html><title>shader build times</title><canvas id=c width=64 height=64></canvas>'); }
  const file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
// (the program caches off, so the collect run's builds are not kept for the timed ones either; the debug-shaders extension for the translated sizes)
const browser = await chromium.launch(launchOptions(REAL, ['--disable-gpu-program-cache', '--disable-gpu-shader-disk-cache', '--enable-privileged-webgl-extensions']));
fs.mkdirSync(OUT, { recursive: true });

/** Step 1: the programs the warm-up links, in order: [{ vs, fs, label, file }]. */
async function collect() {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => {
    try { if (!sessionStorage.getItem('sbtCleared')) { sessionStorage.setItem('sbtCleared', '1'); localStorage.clear(); localStorage.setItem('space-wanderer.uiSize', '1'); } } catch { /* fine */ }
    const P = WebGL2RenderingContext.prototype, link = P.linkProgram, src = P.shaderSource, att = P.attachShader, S = new WeakMap(), A = new WeakMap(), seen = new Map();
    window.__sbt = [];
    P.shaderSource = function (sh, t) { S.set(sh, String(t)); return src.call(this, sh, t); };
    P.attachShader = function (p, sh) { if (!A.has(p)) A.set(p, []); A.get(p).push(sh); return att.call(this, p, sh); };
    P.linkProgram = function (p) {
      try {
        const sh = A.get(p) || [], VS = this.VERTEX_SHADER;
        const vsh = sh.find((s) => this.getShaderParameter && S.has(s) && /gl_Position/.test(S.get(s))) || sh[0], fsh = sh.find((s) => s !== vsh);
        const vs = S.get(vsh) || '', fs = S.get(fsh) || '', k = vs + '\u0000' + fs;
        // (a program linked again keeps its first place in the list but takes the label of its last link: the warm-up kicks a pass's programs early, during another pass's step, and the pass's own
        // build of them comes at its turn, under its own name)
        const W0 = window.__swGpuContext && window.__swGpuContext.warm && window.__swGpuContext.warm(), L0 = window.__loading;
        const lab0 = (W0 && W0.state === 'running' && W0.label) || (L0 && L0.shown && L0.label) || 'later';
        if (vs && fs && seen.has(k) && lab0 !== 'later') { const e = window.__sbt[seen.get(k)]; e.label = String(lab0).toLowerCase().replace(/^\w+ · /, ''); }
        if (vs && fs && !seen.has(k)) {
          seen.set(k, window.__sbt.length);
          const W = window.__swGpuContext && window.__swGpuContext.warm && window.__swGpuContext.warm(), L = window.__loading;
          const label = (W && W.state === 'running' && W.label) || (L && L.shown && L.label) || 'later';
          // (the pass's own file, where the stack has it: a kicked capture's is warm-list.js / context.js, and the label names it)
          const frames = String(new Error().stack || '').split('\n').map((l) => (/\/src\/([^:?)]+\.js)/.exec(l) || [])[1]).filter(Boolean);
          const file = frames.find((f) => !/render\/gpu\/(shader-build|shader-capture|context|gl-check|diagnostics)\.js|render\/warm-list\.js|ui\/loading\.js/.test(f)) || frames[0] || '';
          window.__sbt.push({ vs, fs, label: String(label).toLowerCase().replace(/^\w+ · /, ''), file, vsType: VS }); // (the loading screen's label is 'shaders · flora': the item's name kept)
        }
      } catch { /* the record is the tool's: never the game's */ }
      return link.call(this, p);
    };
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  const t0 = Date.now();
  await p.goto(`${base}/?loading=1&renderer=gpu${REAL ? '' : '&gpureal=1'}${opt('--looprule') ? `&looprule=${opt('--looprule')}` : REAL ? '' : '&looprule=d3d'}`); // (the loops hidden as the card's backend has them; --looprule d3d|gl|none forces one)
  await p.waitForFunction(() => window.__loading && window.__loading.frames > 1, null, { timeout: 600000 });
  await p.waitForFunction(() => window.__loading && !window.__loading.shown, null, { timeout: 1800000, polling: 500 });
  await p.waitForTimeout(500);
  const rep = await p.evaluate(() => { const r = window.__loading.report(); return { shownMs: r.shownMs, finishedMs: r.finishedMs }; });
  const skipped = await p.evaluate(() => { const c = window.__swGpuContext && window.__swGpuContext.choice(); return (c && c.skipped) || []; });
  const progs = await p.evaluate(() => window.__sbt);
  const renderer = await p.evaluate(() => (window.__swGpuContext && window.__swGpuContext.rendererTrue) || '');
  await ctx.close();
  console.log(JSON.stringify({ collected: progs.length, warmUp: rep, wallS: +((Date.now() - t0) / 1000).toFixed(1), skipped, renderer }));
  return { progs, warmUp: rep, skipped, renderer };
}

let col;
if (SOURCES) col = JSON.parse(fs.readFileSync(path.resolve(SOURCES), 'utf8'));
else { col = await collect(); fs.writeFileSync(path.join(OUT, `sources-${ANGLE}.json`), JSON.stringify(col)); }
let progs = col.progs.map((x, i) => ({ ...x, n: i + 1, id: `${x.label}#${col.progs.slice(0, i).filter((y) => y.label === x.label).length + 1}` }));
if (ONLY) progs = progs.filter((x) => x.label.includes(ONLY) || x.file.includes(ONLY) || x.id.includes(ONLY));

// Step 2: each program alone, cold, in a fresh context.
let ctx, page;
/** A fresh page and context for the timed builds (again after a crash). */
async function openPage() {
  try { if (ctx) await ctx.close(); } catch { /* it crashed */ }
  ctx = await browser.newContext({ viewport: { width: 320, height: 200 } });
  page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`${base}/__blank`);
  return page.evaluate(() => {
  const gl = document.getElementById('c').getContext('webgl2'); window.__gl = gl;
  const par = !!gl.getExtension('KHR_parallel_shader_compile'), dbg = gl.getExtension('WEBGL_debug_shaders'), ri = gl.getExtension('WEBGL_debug_renderer_info');
  window.__dbg = dbg;
  return { parallel: par, debugShaders: !!dbg, renderer: ri ? gl.getParameter(ri.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) };
  });
}
const info = await openPage();
console.log(JSON.stringify({ angle: ANGLE, ...info, programs: progs.length }));

/** One program built cold in the page: { vsMs, fsMs, linkMs, ok, log, tvs, tfs (translated lengths), tvsText, tfsText (with dump) }. */
const buildOne = (prog, nonce, dump) => page.evaluate(({ vs, fs, nonce, dump }) => {
  const gl = window.__gl, dbg = window.__dbg, C = 0x91b1, par = !!gl.getExtension('KHR_parallel_shader_compile');
  const tag = (s) => { const m = /^[^\n]*#version[^\n]*\n/.exec(s); return m ? m[0] + `#define SW_BUILD_NONCE_${nonce} 1\n` + s.slice(m[0].length) : `#define SW_BUILD_NONCE_${nonce} 1\n` + s; };
  const t0 = performance.now();
  const v = gl.createShader(gl.VERTEX_SHADER), f = gl.createShader(gl.FRAGMENT_SHADER), p = gl.createProgram();
  gl.shaderSource(v, tag(vs)); gl.compileShader(v); gl.shaderSource(f, tag(fs)); gl.compileShader(f);
  gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
  let vsMs = 0, fsMs = 0, linkMs = 0;
  if (par) {
    for (let i = 0; ; i++) {
      const t = performance.now() - t0;
      if (!vsMs && gl.getShaderParameter(v, C)) vsMs = t;
      if (!fsMs && gl.getShaderParameter(f, C)) fsMs = t;
      if (gl.getProgramParameter(p, C)) { linkMs = performance.now() - t0; break; }
      if (t > 1200000) { linkMs = t; break; } // (20 minutes: given up)
    }
  }
  const ok = !!gl.getProgramParameter(p, gl.LINK_STATUS);
  if (!par) { linkMs = performance.now() - t0; vsMs = fsMs = 0; }
  const log = ok ? '' : `${gl.getProgramInfoLog(p) || ''} ${gl.getShaderInfoLog(v) || ''} ${gl.getShaderInfoLog(f) || ''}`.trim().slice(0, 400);
  const tv = dbg ? dbg.getTranslatedShaderSource(v) || '' : '', tf = dbg ? dbg.getTranslatedShaderSource(f) || '' : '';
  gl.deleteProgram(p); gl.deleteShader(v); gl.deleteShader(f);
  return { vsMs, fsMs, linkMs, ok, log, tvs: tv.length, tfs: tf.length, tvsText: dump ? tv : '', tfsText: dump ? tf : '' };
}, { vs: prog.vs, fs: prog.fs, nonce, dump });

const ROWS = path.join(OUT, `rows-${ANGLE}.jsonl`);
// (a resumed run keeps the rows measured before program FROM; a fresh one starts the file again)
const rows = FROM > 1 && fs.existsSync(ROWS) ? fs.readFileSync(ROWS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.n < FROM) : [];
fs.writeFileSync(ROWS, rows.map((r) => JSON.stringify(r) + '\n').join(''));
const runTag = Date.now().toString(36);
for (const prog of progs) {
  const i = prog.n - 1;
  if (prog.n < FROM) continue;
  const times = [];
  let r, crashed = false;
  for (let k = 0; k < REPEAT && !crashed; k++) {
    try { r = await buildOne(prog, `${runTag}_${i}_${k}`, !!DUMP && k === 0); times.push(r.linkMs); }
    catch (e) { crashed = true; console.log(`  ${prog.id}: the page crashed (${String(e.message || e).split('\n')[0].slice(0, 120)}): opened again, going on`); await openPage(); }
  }
  const row = crashed
    ? { n: prog.n, id: prog.id, label: prog.label, file: prog.file, vsLen: prog.vs.length, fsLen: prog.fs.length, tvs: 0, tfs: 0, vsMs: 0, fsMs: 0, ms: null, ok: false, crashed: true, log: 'the page crashed' }
    : { n: prog.n, id: prog.id, label: prog.label, file: prog.file, vsLen: prog.vs.length, fsLen: prog.fs.length, tvs: r.tvs, tfs: r.tfs, vsMs: Math.round(r.vsMs), fsMs: Math.round(r.fsMs), ms: Math.round(Math.min(...times)), ok: r.ok, log: r.log };
  rows.push(row);
  fs.appendFileSync(ROWS, JSON.stringify(row) + '\n');
  console.log(`${String(prog.n).padStart(3)}/${col.progs.length} ${prog.id.padEnd(22)} ${crashed ? ' CRASHED' : String(row.ms).padStart(7) + ' ms'}  vs ${prog.vs.length} fs ${prog.fs.length}${r && !r.ok && !crashed ? '  FAILED: ' + r.log : ''}`);
  if (crashed) continue;
  if (DUMP) {
    const d = path.resolve(DUMP), n = prog.id.replace(/[^a-z0-9#-]+/gi, '_').replace('#', '-');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${n}.vert`), prog.vs); fs.writeFileSync(path.join(d, `${n}.frag`), prog.fs);
    if (r.tvsText) fs.writeFileSync(path.join(d, `${n}.vert.${ANGLE}.txt`), r.tvsText);
    if (r.tfsText) fs.writeFileSync(path.join(d, `${n}.frag.${ANGLE}.txt`), r.tfsText);
  }
}

// --parallel: all at once, as the loading screen kicks them.
let parallel = null;
if (PAR) {
  parallel = await page.evaluate(({ list, nonce }) => {
    const gl = window.__gl, C = 0x91b1, par = !!gl.getExtension('KHR_parallel_shader_compile');
    const tag = (s, i) => { const m = /^[^\n]*#version[^\n]*\n/.exec(s); const d = `#define SW_BUILD_NONCE_${nonce}_${i} 1\n`; return m ? m[0] + d + s.slice(m[0].length) : d + s; };
    const t0 = performance.now(), ps = [], done = [];
    list.forEach(([vs, fs], i) => {
      const v = gl.createShader(gl.VERTEX_SHADER), f = gl.createShader(gl.FRAGMENT_SHADER), p = gl.createProgram();
      gl.shaderSource(v, tag(vs, i)); gl.compileShader(v); gl.shaderSource(f, tag(fs, i)); gl.compileShader(f); gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
      ps.push({ p, v, f }); done.push(0);
    });
    const kickMs = performance.now() - t0;
    if (par) {
      for (let left = ps.length; left > 0;) {
        left = 0;
        ps.forEach((x, i) => { if (!done[i]) { if (gl.getProgramParameter(x.p, C)) done[i] = performance.now() - t0; else left++; } });
        if (performance.now() - t0 > 1800000) break;
      }
    } else ps.forEach((x, i) => { gl.getProgramParameter(x.p, gl.LINK_STATUS); done[i] = performance.now() - t0; });
    const wallMs = performance.now() - t0;
    for (const x of ps) { gl.deleteProgram(x.p); gl.deleteShader(x.v); gl.deleteShader(x.f); }
    return { kickMs: Math.round(kickMs), wallMs: Math.round(wallMs), lastDone: done.map(Math.round) };
  }, { list: progs.filter((x) => !rows.some((r) => r.n === x.n && r.crashed)).map((x) => [x.vs, x.fs]), nonce: `${runTag}_par` }).catch((e) => { console.log('the all-at-once run crashed the page:', String(e.message || e).slice(0, 120)); return { kickMs: 0, wallMs: 0, crashed: true }; });
  console.log(JSON.stringify({ parallel: { kickMs: parallel.kickMs, wallMs: parallel.wallMs } }));
}

// Step 3: the table.
const total = rows.reduce((s, r) => s + (r.ms || 0), 0);
const byLabel = {};
for (const r of rows) byLabel[r.label] = (byLabel[r.label] || 0) + (r.ms || 0);
const ranked = [...rows].sort((a, b) => (b.crashed - a.crashed) || (b.ms - a.ms));
const kb = (n) => (n / 1000).toFixed(1);
const md = [
  `# Shader build times: ${ANGLE} on ${info.renderer}`, '',
  `Made by \`node tools/shader-build-times.mjs${REAL ? ' --realgpu' : ''} --angle ${ANGLE}\` on ${new Date().toISOString().slice(0, 10)}. Each program built alone, cold (a unique define defeats every cache), ` +
  `compile + link until KHR_parallel_shader_compile says done${info.parallel ? '' : ' (no extension here: LINK_STATUS waited)'}${REPEAT > 1 ? `, best of ${REPEAT}` : ''}. Sizes in thousands of characters (translated: WEBGL_debug_shaders, ${info.debugShaders ? 'HLSL on D3D11' : 'not available'}).`, '',
  `Programs: ${rows.length}${rows.some((r) => r.crashed) ? ` (${rows.filter((r) => r.crashed).length} crashed the page: not in the total)` : ''}. **Total, one at a time: ${(total / 1000).toFixed(1)} s.**${parallel ? ` All at once (as the loading screen kicks them): ${(parallel.wallMs / 1000).toFixed(1)} s.` : ''}` +
  `${col.warmUp ? ` The collect run's own warm-up: ${(col.warmUp.shownMs / 1000).toFixed(1)} s on screen.` : ''}${col.skipped && col.skipped.length ? ` Skipped in it: ${col.skipped.map((s) => `${s.feature} (${s.why})`).join(', ')}.` : ''}`, '',
  '## By warm-up step', '', '| step | programs | ms |', '|---|---:|---:|',
  ...Object.entries(byLabel).sort((a, b) => b[1] - a[1]).map(([l, ms]) => `| ${l} | ${rows.filter((r) => r.label === l).length} | ${ms} |`), '',
  '## Programs, slowest first', '', '| # | program | file | vs k | fs k | translated vs k | translated fs k | vs done ms | fs done ms | linked ms |', '|---:|---|---|---:|---:|---:|---:|---:|---:|---:|',
  ...ranked.map((r, i) => `| ${i + 1} | ${r.id}${r.crashed ? ' (CRASHED THE PAGE)' : r.ok ? '' : ' (FAILED)'} | ${r.file} | ${kb(r.vsLen)} | ${kb(r.fsLen)} | ${kb(r.tvs)} | ${kb(r.tfs)} | ${r.vsMs} | ${r.fsMs} | ${r.crashed ? 'CRASHED' : r.ms} |`), '',
];
fs.writeFileSync(path.join(OUT, `times-${ANGLE}.md`), md.join('\n'));
fs.writeFileSync(path.join(OUT, `times-${ANGLE}.json`), JSON.stringify({ angle: ANGLE, renderer: info.renderer, parallelExt: info.parallel, totalMs: total, parallel, warmUp: col.warmUp || null, skipped: col.skipped || [], rows }, null, 1));
console.log(`\ntotal one at a time: ${(total / 1000).toFixed(1)} s over ${rows.length} programs${parallel ? `; all at once ${(parallel.wallMs / 1000).toFixed(1)} s` : ''}`);
console.log('slowest:'); for (const r of ranked.slice(0, 15)) console.log(`  ${String(r.ms).padStart(7)} ms  ${r.id}  (${r.file}, fs ${kb(r.fsLen)}k)`);
console.log(`written: ${path.relative(ROOT, path.join(OUT, `times-${ANGLE}.md`))}`);
await ctx.close(); await browser.close(); srv.close();
