// Rehearses the game's first minutes on a REAL card with no card: headless Chromium (SwiftShader) with ?gpureal=1, which hides the software card's name so every pass (the one frame,
// the track, the sea, the near ground, the effects, the clouds' volume, the drum...) switches on at once, as on a player's graphics card. Every WebGL call that can stall the main thread
// is timed (compileShader, linkProgram and the status queries that block on them, getUniformLocation, texImage2D/texStorage3D/texSubImage3D, the first draws), and the long tasks
// are listed: a ranked "what took longest" for a start on GPU, and for a switch to GPU made in the options (--switch).
//   node tools/gpu-boot-probe.mjs [--system mw1:0.-1.-1.4] [--query "&x=1"] [--switch] [--frames 60] [--json out.json] [--timeout 240]
// SwiftShader's compiler is not Windows' (ANGLE's D3D11 translation + FXC): the SIZES and the loop shapes say which shaders explode there; the in-game GPU DIAGNOSTICS file
// (DEVELOPER page, src/render/gpu/diagnostics.js) records the real times on a player's machine.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const SYSTEM = opt('--system', 'mw1:0.-1.-1.4'), QUERY = opt('--query', ''), FRAMES = Number(opt('--frames', 60)), TIMEOUT = Number(opt('--timeout', 240)) * 1000, SWITCH = flag('--switch'), JSON_OUT = opt('--json', ''), SHOT = opt('--shot', '');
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
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript(() => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ }
  // time the calls that can block the main thread
  const P = WebGL2RenderingContext.prototype, rec = (window.__glt = { calls: {}, list: [], long: [], t0: performance.now() });
  const srcOf = new WeakMap(), shOf = new WeakMap();
  const add = (k, ms, extra) => { const c = (rec.calls[k] = rec.calls[k] || { n: 0, ms: 0, max: 0 }); c.n++; c.ms += ms; if (ms > c.max) c.max = ms; if (ms >= 25) rec.list.push({ k, ms: Math.round(ms), at: Math.round(performance.now() - rec.t0), ...(ms >= 250 ? { stack: new Error().stack.split('\n').slice(3, 7).map((l) => l.replace(/^\s*at\s+/, '').replace(/http:\/\/[^/]+/, '')).join(' < ') } : {}), ...extra }); };
  const wrap = (name, f) => { const o = P[name]; P[name] = function (...a) { const t = performance.now(); const r = o.apply(this, a); const ms = performance.now() - t; f(ms, a, r, this); return r; }; };
  wrap('shaderSource', (ms, a) => { srcOf.set(a[0], a[1]); });
  wrap('compileShader', (ms, a) => add('compileShader', ms, { src: (srcOf.get(a[0]) || '').length }));
  wrap('attachShader', (ms, a) => { const l = shOf.get(a[0]) || []; l.push(srcOf.get(a[1]) || ''); shOf.set(a[0], l); });
  rec.programs = []; const seenP = new Set();
  wrap('linkProgram', (ms, a) => { const l = shOf.get(a[0]) || []; const key = l.join('\u0001'); if (!seenP.has(key)) { seenP.add(key); rec.programs.push({ vs: l[0] || '', fs: l[1] || '', linkMs: ms }); } });
  wrap('linkProgram', (ms, a) => add('linkProgram', ms, { chars: (shOf.get(a[0]) || []).reduce((n, s) => n + s.length, 0), head: ((shOf.get(a[0]) || []).slice(-1)[0] || '').replace(/\s+/g, ' ').slice(0, 70) }));
  wrap('getShaderParameter', (ms, a) => add('getShaderParameter', ms));
  wrap('getProgramParameter', (ms, a) => add('getProgramParameter', ms, { head: ((shOf.get(a[0]) || []).slice(-1)[0] || '').replace(/\s+/g, ' ').slice(0, 70) }));
  wrap('getUniformLocation', (ms) => add('getUniformLocation', ms));
  wrap('useProgram', (ms) => add('useProgram', ms));
  for (const n of ['texImage2D', 'texImage3D', 'texStorage2D', 'texStorage3D', 'texSubImage2D', 'texSubImage3D', 'generateMipmap', 'bufferData', 'drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'readPixels', 'finish', 'getError', 'clientWaitSync', 'getBufferSubData']) wrap(n, (ms, a) => add(n, ms, n.startsWith('tex') ? { size: a.length > 3 ? [a[2], a[3], a[4]].filter((x) => typeof x === 'number').join('x') : '' } : undefined));
  // long main-thread tasks
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) rec.long.push({ at: Math.round(e.startTime - rec.t0), ms: Math.round(e.duration) }); }).observe({ entryTypes: ['longtask'] }); } catch { /* none */ }
  rec.frames = 0; rec.maxGap = 0; let lastT = performance.now(); const raf = () => { const tn = performance.now(); if (tn - lastT > rec.maxGap) rec.maxGap = tn - lastT; lastT = tn; rec.frames++; if (rec.frames === 1) rec.firstFrame = performance.now() - rec.t0; requestAnimationFrame(raf); }; requestAnimationFrame(raf);
});
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' || /gpu|shader/i.test(m.text())) console.log('console:', m.type(), m.text().slice(0, 300)); });
const base = `http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&gpureal=1`;
const t0 = Date.now();
await p.goto(SWITCH ? base + QUERY : base + '&renderer=gpu' + QUERY);
await p.waitForFunction(() => window.__pilot && window.__pilot.session, null, { timeout: TIMEOUT }).catch(() => console.log('no __pilot: the page did not boot in time'));
const bootMs = Date.now() - t0;
if (SWITCH) {
  await p.waitForTimeout(1500);
  await p.evaluate(() => { window.__glt.mark = performance.now() - window.__glt.t0; window.__glt.frames0 = window.__glt.frames; });
  await p.evaluate(async () => { const g = await import('/src/render/graphics.js'); g.setGfx('renderer', 'gpu'); });
}
// the warm-up: stepped a frame at a time while the processor draws; wait for it to end (ready, failed or slow), then for FRAMES frames of the card's own drawing
const warmAt = Date.now();
const until = Date.now() + TIMEOUT;
let ws = null;
while (Date.now() < until) {
  await p.waitForTimeout(500);
  if (SHOT && !globalThis.__shotDone) {
    const w0 = await p.evaluate(async () => (await import('/src/render/gpu/context.js')).gpuWarmState()).catch(() => null);
    if (w0 && w0.state === 'running' && w0.done >= 1) { globalThis.__shotDone = true; await p.waitForTimeout(2500); await p.screenshot({ path: SHOT, timeout: 120000 }).catch((e) => console.log('shot failed', String(e).slice(0, 100))); console.log('shot:', SHOT, JSON.stringify(w0)); }
  }
  ws = await p.evaluate(async () => { const c = await import('/src/render/gpu/context.js'); return { ...c.gpuWarmState(), frames: window.__glt.frames, maxGap: window.__glt.maxGap || 0 }; }).catch(() => null);
  if (ws && ws.state !== 'running' && ws.state !== 'idle') break;
}
console.log('warm-up:', JSON.stringify(ws), `(waited ${((Date.now() - warmAt) / 1000).toFixed(1)} s)`);
const f0 = await p.evaluate(() => window.__glt.frames);
while (Date.now() < until) { await p.waitForTimeout(500); const f = await p.evaluate(() => window.__glt.frames).catch(() => -1); if (f - f0 >= FRAMES) break; }
const res = await p.evaluate(() => ({ glt: window.__glt, now: performance.now() - window.__glt.t0 })).catch((e) => ({ err: String(e) }));
let shaders = null;
if (flag('--shaders')) {
  const pg = await ctx.newPage();
  await pg.goto('about:blank');
  const progs = res.glt.programs;
  shaders = await pg.evaluate(runShaderBench, progs);
  await pg.close();
}
if (flag('--dump')) fs.writeFileSync(opt('--dump', 'programs.json'), JSON.stringify(res.glt.programs));
const diag = await p.evaluate(async () => { try { const m = await import('/src/render/gpu/diagnostics.js'); return m.gpuDiagnostics(); } catch (e) { return { err: String(e && e.message) }; } }).catch(() => null);
await browser.close(); srv.close();
if (res.err) { console.log('probe failed:', res.err); process.exit(1); }
const g = res.glt;
console.log(`\nlongest gap between frames: ${Math.round(g.maxGap)} ms`);
console.log(`boot to __pilot: ${(bootMs / 1000).toFixed(1)} s; frames drawn: ${g.frames}; first rAF at ${Math.round(g.firstFrame)} ms; total ${(res.now / 1000).toFixed(1)} s${SWITCH ? `; the switch at ${Math.round(g.mark)} ms` : ''}`);
console.log('\nCALLS (sum ms, n, max):');
for (const [k, c] of Object.entries(g.calls).sort((a, b) => b[1].ms - a[1].ms).slice(0, 14)) console.log(`  ${k.padEnd(20)} ${String(Math.round(c.ms)).padStart(7)} ms  n=${String(c.n).padStart(5)}  max ${Math.round(c.max)} ms`);
console.log('\nSLOWEST SINGLE CALLS (>= 25 ms):');
for (const e of g.list.sort((a, b) => b.ms - a.ms).slice(0, 25)) console.log(`  ${String(e.ms).padStart(6)} ms  @${String(e.at).padStart(6)}  ${e.k}${e.chars ? ' ' + e.chars + ' chars' : ''}${e.src ? ' ' + e.src + ' chars' : ''}${e.size ? ' ' + e.size : ''}${e.head ? '  ' + e.head : ''}${e.stack ? '\n          ' + e.stack : ''}`);
const longs = g.long.sort((a, b) => b.ms - a.ms);
console.log(`\nLONG TASKS: ${longs.length}, worst ${longs.slice(0, 8).map((l) => `${l.ms} ms @${l.at}`).join(', ')}`);
console.log(`  in time order: ${g.long.slice().sort((a, b) => a.at - b.at).map((l) => `${l.ms}@${l.at}`).join(' ')}`);
if (shaders) {
  console.log(`\nPER PROGRAM (${shaders.length} distinct): compile+link, first draw (the pipeline's build here), translated size`);
  for (const r of shaders.sort((a, b) => b.total - a.total).slice(0, 30)) console.log(`  ${String(Math.round(r.total)).padStart(6)} ms  link ${String(Math.round(r.link)).padStart(5)}  first draw ${String(Math.round(r.draw)).padStart(6)}  fs ${String(r.fsChars).padStart(6)} chars, ${String(r.fsLoops).padStart(3)} loops${r.err ? '  ERR ' + r.err : ''}  ${r.head}`);
  console.log(`  total ${Math.round(shaders.reduce((n, r) => n + r.total, 0))} ms`);
}
if (diag && !diag.err) {
  console.log(`\nWARM-UP STEPS (the game's own, ${diag.totals.warmMs} ms in all; programs ${diag.totals.programs}, build calls ${diag.totals.buildMs} ms):`);
  for (const sl of diag.slices.slice(0, 16)) console.log(`  ${String(sl.ms).padStart(7)} ms  ${sl.label} (${sl.steps} steps)`);
  console.log('SLOWEST PROGRAMS (compile / link / wait for the result):');
  for (const pr of diag.programs.slice(0, 8)) console.log(`  ${String(pr.totalMs).padStart(7)} ms  ${pr.label.padEnd(10)} fs ${pr.fsChars} chars, ${pr.fsLoops} loops  (${pr.compileMs} / ${pr.linkMs} / ${pr.waitMs})`);
  console.log('EVENTS:', diag.events.map((e) => `${e.at}ms ${e.text}`).join(' | '));
} else if (diag) console.log('diagnostics:', diag.err);
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ boot: bootMs, g: { ...g, programs: undefined }, shaders, diag }, null, 1));

/** In a blank page: each program built and drawn once on its own (uniform blocks, samplers and outputs bound to dummies), timed: link, then the first draw and a 1-pixel read (where a lazy compiler pays). */
function runShaderBench(progs) {
  const c = document.createElement('canvas'); c.width = c.height = 8;
  const gl = c.getContext('webgl2', { antialias: false, depth: false, stencil: false });
  gl.getExtension('EXT_color_buffer_float');
  const out = [], tex = {}, vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const kinds = { 0x8B5E: [gl.TEXTURE_2D, 1, 1], 0x8B5F: [gl.TEXTURE_3D, 1, 1, 1], 0x8DC1: [gl.TEXTURE_2D_ARRAY, 1, 1, 1], 0x8B60: [gl.TEXTURE_CUBE_MAP], 0x8DCA: [gl.TEXTURE_2D, 1, 1], 0x8DD2: [gl.TEXTURE_2D, 1, 1], 0x8DCF: [gl.TEXTURE_2D, 1, 1], 0x8DC2: [gl.TEXTURE_2D, 1, 1] };
  for (const pr of progs) {
    const r = { head: pr.fs.replace(/\s+/g, ' ').replace(/#version 300 es/, '').trim().slice(0, 60), fsChars: pr.fs.length, fsLoops: (pr.fs.match(/\b(for|while)\s*\(/g) || []).length, link: 0, draw: 0, total: 0, err: '' };
    try {
      const t0 = performance.now(), p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, pr.vs], [gl.FRAGMENT_SHADER, pr.fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
      gl.linkProgram(p);
      const ok = gl.getProgramParameter(p, gl.LINK_STATUS);
      r.link = performance.now() - t0;
      if (!ok) { r.err = 'link: ' + (gl.getProgramInfoLog(p) || '').slice(0, 120); out.push(r); continue; }
      gl.useProgram(p);
      let unit = 0;
      const nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < nu; i++) {
        const u = gl.getActiveUniform(p, i), k = kinds[u.type];
        if (!k) continue;
        const loc = gl.getUniformLocation(p, u.name.replace(/\[0\]$/, ''));
        if (!loc) continue;
        const units = []; for (let j = 0; j < u.size; j++) { gl.activeTexture(gl.TEXTURE0 + unit); const t = gl.createTexture(); gl.bindTexture(k[0], t); if (k[0] === gl.TEXTURE_3D || k[0] === gl.TEXTURE_2D_ARRAY) gl.texStorage3D(k[0], 1, gl.RGBA8, 1, 1, 1); else if (k[0] === gl.TEXTURE_CUBE_MAP) gl.texStorage2D(k[0], 1, gl.RGBA8, 1, 1); else gl.texStorage2D(k[0], 1, gl.RGBA8, 1, 1); gl.texParameteri(k[0], gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(k[0], gl.TEXTURE_MAG_FILTER, gl.NEAREST); units.push(unit++); }
        gl.uniform1iv(loc, units);
      }
      const nb = gl.getProgramParameter(p, gl.ACTIVE_UNIFORM_BLOCKS);
      for (let i = 0; i < nb; i++) { const size = gl.getActiveUniformBlockParameter(p, i, gl.UNIFORM_BLOCK_DATA_SIZE), b = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, b); gl.bufferData(gl.UNIFORM_BUFFER, size, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, i, b); gl.uniformBlockBinding(p, i, i); }
      gl.viewport(0, 0, 8, 8); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      gl.getError();
      const t1 = performance.now();
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      r.draw = performance.now() - t1;
      const e = gl.getError(); if (e) r.err = 'draw error 0x' + e.toString(16);
      const dbg = gl.getExtension('WEBGL_debug_shaders');
      if (dbg) { const fsh = gl.getAttachedShaders(p)[1]; r.translated = (dbg.getTranslatedShaderSource(fsh) || '').length; }
    } catch (e) { r.err = String(e && e.message || e).slice(0, 100); }
    r.total = r.link + r.draw;
    out.push(r);
  }
  return out;
}
