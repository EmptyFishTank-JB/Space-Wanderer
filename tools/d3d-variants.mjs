// Which programs build a second pixel shader at their first draw on Direct3D 11 (docs/engine/d3d-shaders.md, round 3). ANGLE's D3D11 backend compiles a program's pixel shader at link time for
// one output layout only: its lowest-numbered output alone (ProgramExecutableD3D.cpp GetDefaultOutputLayoutFromShader). A draw whose layout differs (the attachments that are attached, enabled
// in drawBuffers and written by the program: FramebufferD3D::getColorAttachmentsForRender with the MRT workaround Direct3D 11 runs with) has another pixel shader generated and compiled with FXC
// inside the draw call, on the browser's GPU thread, the page's frames stopped meanwhile (Context11::triggerDrawCallProgramRecompilation). A program that writes oColor and oDepth into two
// enabled targets pays for its pixel shader twice: once at its link (on the browser's threads, side by side) and once at its first draw (alone, waited for).
//
// This records, for every program the game draws with, the layouts it is drawn with, and says which differ from the link's. The layouts are the game's, whatever the card: SwiftShader here.
//   node tools/d3d-variants.mjs [--realgpu] [--viewport 960x540] [--json out.json] [--dump dir]
// --q '&outpack=1': more of the page's address (the packed passes forced on SwiftShader: docs/engine/d3d-outputs.md; on the owner's Direct3D 11 they are on by themselves).
// --dump dir: every program with more than one output (drawn or not) written as dir/NNN.vs, NNN.fs and a list for tools/fxc-wine/draw-time.c (dir/list.txt: one line a layout to warm, the attachments
// as formats that match the outputs' types), to time each draw-time build under ANGLE's D3D11 and FXC (docs/engine/d3d-outputs.md).
// It opens the game's loading screen (?loading=1, a cold start, every pass of a real card warmed: ?gpureal=1 on SwiftShader) and reads what was drawn until the screen goes.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), VP = opt('--viewport', '960x540').split('x').map(Number), JSON_OUT = opt('--json', null), DUMP = opt('--dump', null), EXTRA_Q = opt('--q', '');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } });
await ctx.addInitScript(() => {
  try { if (!sessionStorage.getItem('variantsCleared')) { sessionStorage.setItem('variantsCleared', '1'); localStorage.clear(); localStorage.setItem('space-wanderer.renderScale', '1'); } } catch { /* fine */ }
  const P = WebGL2RenderingContext.prototype, src = new WeakMap(), att = new WeakMap(), info = new WeakMap(), cur = new WeakMap(), all = [];
  const orig = {}; for (const k of ['shaderSource', 'attachShader', 'linkProgram', 'useProgram', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) orig[k] = P[k];
  P.shaderSource = function (s, t) { src.set(s, String(t)); return orig.shaderSource.call(this, s, t); };
  P.attachShader = function (p, s) { const l = att.get(p) || []; l.push(s); att.set(p, l); return orig.attachShader.call(this, p, s); };
  P.linkProgram = function (p) {
    const fsrc = (att.get(p) || []).map((s) => src.get(s) || '').find((t) => !/\bgl_Position\b/.test(t)) || '';
    const outs = [];
    for (const m of fsrc.matchAll(/layout\s*\(\s*location\s*=\s*(\d+)\s*\)\s*out\s+\w+\s+\w+\s+(\w+)|layout\s*\(\s*location\s*=\s*(\d+)\s*\)\s*out\s+\w+\s+(\w+)/g)) {
      const loc = Number(m[1] ?? m[3]), name = m[2] ?? m[4], uses = (fsrc.match(new RegExp(`\\b${name}\\b`, 'g')) || []).length;
      if (uses > 1) outs.push(loc); // (declared and used: an active output, as ANGLE counts it)
    }
    if (!outs.length && /\bout\s+(?:highp\s+|mediump\s+|lowp\s+)?vec4\s+\w+\s*;/.test(fsrc)) outs.push(0); // (one output with no location: location 0)
    outs.sort((a, b) => a - b);
    let label = '';
    try { const w = window.__swGpuContext && window.__swGpuContext.warm(); label = (w && w.state === 'running' && w.label) || (window.__loading && window.__loading.label) || 'late'; } catch { label = '?'; }
    const vsrc = (att.get(p) || []).map((s) => src.get(s) || '').find((t) => /\bgl_Position\b/.test(t)) || '';
    const types = {}; for (const m of fsrc.matchAll(/layout\s*\(\s*location\s*=\s*(\d+)\s*\)\s*out\s+(?:highp\s+|mediump\s+|lowp\s+)?(\w+)/g)) types[m[1]] = m[2];
    const r = { label, fsChars: fsrc.length, outs, layouts: {}, draws: 0, sig: (() => { let h = 2166136261; for (let i = 0; i < fsrc.length; i++) h = Math.imul(h ^ fsrc.charCodeAt(i), 16777619); return fsrc.length + ':' + (h >>> 0).toString(36); })(), vs: outs.length > 1 ? vsrc : '', fs: outs.length > 1 ? fsrc : '', types };
    info.set(p, r); all.push(r);
    return orig.linkProgram.call(this, p);
  };
  P.useProgram = function (p) { cur.set(this, p); return orig.useProgram.call(this, p); };
  const note = (gl) => {
    const p = cur.get(gl), r = p && info.get(p);
    if (!r) return;
    r.draws++;
    const fb = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), lay = [];
    if (!fb) { if (r.outs.includes(0)) lay.push(0); }
    else for (let i = 0; i < 8; i++) {
      const db = gl.getParameter(gl.DRAW_BUFFER0 + i);
      if (db === gl.NONE || !r.outs.includes(i)) continue;
      const t = gl.getFramebufferAttachmentParameter(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE);
      if (t !== gl.NONE) lay.push(i);
    }
    const k = lay.join(',');
    r.layouts[k] = (r.layouts[k] || 0) + 1;
  };
  for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) P[k] = function (...a) { try { note(this); } catch { /* a stand-in */ } return orig[k].apply(this, a); };
  window.__variants = all;
});
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/?loading=1&renderer=gpu${REAL ? '' : '&gpureal=1'}${EXTRA_Q}`);
await p.waitForFunction(() => window.__loading && window.__loading.frames > 1, null, { timeout: 180000 });
await p.waitForFunction(() => window.__loading && !window.__loading.shown, null, { timeout: 900000, polling: 500 });
await p.waitForTimeout(3000); // (the first frames of play: the passes drawn at once aboard)
const rows = await p.evaluate(() => window.__variants.map((r) => ({ label: r.label, fsChars: r.fsChars, outs: r.outs, layouts: r.layouts, draws: r.draws, sig: r.sig, vs: r.vs, fs: r.fs, types: r.types })));
await browser.close(); srv.close();
// (one row a program source: the link default is the lowest active output alone; every other layout drawn is one more FXC build in a draw call)
const seen = new Map();
for (const r of rows) { const k = r.sig; const o = seen.get(k); if (o) { o.draws += r.draws; for (const [l, n] of Object.entries(r.layouts)) o.layouts[l] = (o.layouts[l] || 0) + n; } else seen.set(k, { ...r, layouts: { ...r.layouts } }); }
const out = [];
for (const r of seen.values()) {
  const def = r.outs.length ? String(r.outs[0]) : '';
  const extra = Object.keys(r.layouts).filter((l) => l !== def && l !== '');
  out.push({ label: r.label, fsChars: r.fsChars, outs: r.outs.join(','), linkLayout: def, drawn: Object.entries(r.layouts).map(([l, n]) => `[${l}]x${n}`).join(' '), extraBuilds: extra.length, extra: extra.map((l) => `[${l}]`).join(' ') });
}
out.sort((a, b) => b.extraBuilds * b.fsChars - a.extraBuilds * a.fsChars);
const bad = out.filter((r) => r.extraBuilds);
console.log(`programs drawn: ${out.filter((r) => r.drawn).length} of ${out.length}; with a layout other than the link's (a second FXC build in their first draw on Direct3D 11): ${bad.length}, ${bad.reduce((n, r) => n + r.fsChars * r.extraBuilds, 0)} source characters`);
for (const r of bad) console.log(`  ${r.label.padEnd(18)} ${String(r.fsChars).padStart(7)} chars  outputs ${r.outs.padEnd(5)} link [${r.linkLayout}]  drawn ${r.drawn}`);
if (JSON_OUT) fs.writeFileSync(path.resolve(ROOT, JSON_OUT), JSON.stringify(out, null, 1));
if (DUMP) {
  // (each multi-output program once; its layouts: the ones drawn, else all its outputs together, as its pass's framebuffer has them)
  const dir = path.resolve(DUMP); fs.mkdirSync(dir, { recursive: true });
  const fmt = (t) => (/^u/.test(t) ? 'rgba32ui' : /^i/.test(t) ? 'rgba32i' : 'rgba32f'), lines = [];
  let n = 0;
  for (const r of seen.values()) {
    if (r.outs.length < 2 || !r.fs) continue;
    const id = String(++n).padStart(3, '0'); fs.writeFileSync(path.join(dir, `${id}.vs`), r.vs); fs.writeFileSync(path.join(dir, `${id}.fs`), r.fs);
    const lays = Object.keys(r.layouts).filter((l) => l !== '' && l !== String(r.outs[0]));
    if (!r.draws) lays.push(r.outs.join(','));
    for (const l of lays) {
      const on = l.split(',').map(Number), top = Math.max(...on), f = [];
      for (let i = 0; i <= top; i++) f.push(on.includes(i) ? fmt(r.types[i] || 'vec4') : 'none');
      lines.push(`${id} ${r.label.replace(/\s+/g, '_')} ${r.fsChars} [${l}]${r.draws ? '' : ' undrawn'}\t${id}.vs\t${id}.fs\t${f.join(',')}`);
    }
  }
  fs.writeFileSync(path.join(dir, 'list.txt'), lines.join('\n') + '\n');
  console.log(`dumped ${n} programs with more than one output, ${lines.length} layouts other than the link's, to ${dir}`);
}
