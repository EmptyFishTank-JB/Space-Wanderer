// The card's height function against the world's own (tests/gpu-terrain.test.mjs checks the JS twin; this checks the GLSL itself): headless Chromium, SwiftShader as the card. For a few worlds of the bench's
// systems (Mars: craters, no plates; Earth: a map's seas; Tamsin: plates, islands, rivers, a plate world's sea; a dry plate world) it sends the same tables the game sends (gpu-terrain-draw.js worldTables),
// runs gpu-terrain-glsl.js's HEIGHT_LIB over a few hundred random directions, reads the heights back (this tool only: the game reads nothing back) and prints the worst difference from world3d.js relief().
//   node tools/terrain-gpu-check.mjs [--points 400] [--json out.json] [--v3only] [--only mars,earth] [--near x,y,z;x,y,z --levels 10,11,12 --dump out.json]
// --near: patches round these body-fixed directions too (every version 3 world checked; with --only, one), at --levels (default 10 to 14) besides the finest; --dump: those patches' vertices, card and twin.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { data } from '../tests/helpers.mjs';
import { systemScene, relief } from '../src/flight/world3d.js';
import { mavisAt } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { terrainParams, patchOffsets, patchKey, edgeM, maxLevel, N, NS } from '../src/flight/gpu-terrain.js';
import { terrainAtRef, terrainAtRef3 } from '../src/flight/gpu-terrain-ref.js';
import { faceDir, dirToFace } from '../src/flight/cubesphere.js';
import { parityDirs } from './terrain-parity-dirs.mjs';
import { dryOf, impactsOf } from '../src/flight/terrain3.js';
import { impactsAt } from '../src/flight/impacts.js';
import { riversOf } from '../src/flight/terrain3.js';
import { riverList, riversAt, nodeOf } from '../src/flight/rivers.js';
import { patchRho } from '../src/flight/gpu-terrain-draw.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const K = Number(opt('--points', 400)), JSON_OUT = opt('--json', ''), DUMP = opt('--dump', '');
const NEAR = opt('--near', '') ? opt('--near', '').split(';').map((t) => t.split(',').map(Number)) : [], NEAR_L = opt('--levels', '10,11,12,13,14').split(',').map(Number), dumps = [];
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await browser.newContext()).newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 300)); });
await p.goto(`http://127.0.0.1:${srv.address().port}/tools/blank.html`).catch(() => {});
await p.setContent('<canvas id=c width=8 height=8></canvas>');

// the worlds
const sol = getSystem(MW1_SEED, 'real:sol', data.space), S1 = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
const S2 = systemScene(MW1_SEED, mavisAt(MW1_SEED, data.space).systemId, data.space, 0);
S1.byId.earth.terrainVersion = 2; // (terrain version 2: a map world's coast is the card's contour, docs/terrain/contract.md)
const worlds = [['mars', S1.byId.mars], ['earth', S1.byId.earth], ['tamsin', S2.byId.pw], ['p0 (dry plates)', S2.byId.p0], ['p4m1 (icy plates)', S2.byId.p4m1]];
const b64 = (a) => (a ? Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64') : null);
const results = [];
for (const [name, body] of args.includes('--v3only') ? [] : worlds) { // (--v3only: the version 3 part alone)
  const params = terrainParams(body); // (for Tamsin the drainage is made by the relief() calls below, so ask after them)
  const dirs = [];
  for (let k = 0; k < K; k++) { const z = Math.random() * 2 - 1, a = Math.random() * 6.2831853, r = Math.sqrt(1 - z * z); dirs.push([r * Math.cos(a), r * Math.sin(a), z]); }
  dirs.push(...parityDirs(body, 20)); // (every face, the edges and corners, the poles, the date line, the flats)
  const js = dirs.map((d) => relief(body, d));
  const P2 = terrainParams(body), ref = dirs.map((d) => terrainAtRef(P2, d).hKm);
  const ser = { ...P2, grid: b64(P2.grid), riv: b64(P2.riv), sea: P2.sea ? b64(Uint8Array.from(P2.sea)) : null, tex: undefined };
  const out = await p.evaluate(async ([ser, dirs, base]) => {
    const { HEIGHT_LIB, HEIGHT_VS } = await import(`${base}/src/flight/gpu-terrain-glsl.js`);
    const { GpuTerrain } = await import(`${base}/src/flight/gpu-terrain-draw.js`);
    const un = (s, T) => { if (!s) return null; const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); return new T(b.buffer); };
    const params = { ...ser, grid: un(ser.grid, Float32Array), riv: un(ser.riv, Float32Array), sea: un(ser.sea, Uint8Array) };
    const gl = document.getElementById('c').getContext('webgl2');
    gl.getExtension('EXT_color_buffer_float');
    const dev = { gl, generation: 1, zMode: 'float', lost: false };
    const G = Object.create(GpuTerrain.prototype);
    G.gl = gl; G.sent = 0; G.world = null; G.slots = new Map(); G.owner = []; G.maps = new Map();
    G.tex = (unit, target, fmt, w, h, layers = 0) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, t); if (layers) gl.texStorage3D(target, 1, fmt, w, h, layers); else gl.texStorage2D(target, 1, fmt, w, h); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(target, k, v); return t; };
    const W = G.worldTables(params, 'x');
    const src = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
#define TEX_WF ${params.TEX[0]}.0
#define TEX_HF ${params.TEX[1]}.0
#define MAX_ISL 128
#define MAX_CR 160
${HEIGHT_LIB}
uniform sampler2D uDirs;
layout(location = 0) out vec4 o;
void main() { vec3 n = texelFetch(uDirs, ivec2(gl_FragCoord.xy), 0).xyz; float h, w; terrainAt(n, h, w); o = vec4(h, w, 0.0, 1.0); }`;
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, HEIGHT_VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, src)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    const n = dirs.length, units = { uGrid: 6, uRiv: 7, uIsl: 8, uCrat: 9, uSea: 10, uDirs: 11 };
    for (const [k, u] of Object.entries(units)) gl.uniform1i(gl.getUniformLocation(pr, k), u);
    W.tex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + 6 + i); gl.bindTexture(i === 0 ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, t); });
    const dt = G.tex(11, gl.TEXTURE_2D, gl.RGBA32F, n, 1), buf = new Float32Array(n * 4); dirs.forEach((d, i) => buf.set(d, i * 4));
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, 1, gl.RGBA, gl.FLOAT, buf);
    const P = params.P || { seed: 0, k1: 0, k2: 0, stripe: 1, shift: 0, icy: 0 }, U = (k) => gl.getUniformLocation(pr, k);
    gl.uniform4f(U('uT0'), params.plates ? 1 : 0, params.relief, P.seed, params.bodySeed); gl.uniform4f(U('uT1'), P.k1, P.k2, P.stripe, P.shift); gl.uniform4f(U('uT2'), P.icy, params.seas, params.rivOn, params.craters.length); gl.uniform4f(U('uT3'), params.isl.length, params.R, 0, 0);
    gl.uniform3fv(U('uE1'), params.e1); gl.uniform3fv(U('uAX'), params.ax); gl.uniform3fv(U('uE2'), params.e2);
    gl.uniform1i(U('uFlats'), params.flats.length);
    if (params.flats.length) { gl.uniform4fv(U('uFlatN'), new Float32Array(params.flats.flatMap((f) => [f.n[0], f.n[1], f.n[2], f.r]))); gl.uniform1fv(U('uFlatH'), new Float32Array(params.flats.map((f) => f.h))); }
    const rt = G.tex(12, gl.TEXTURE_2D, gl.RGBA32F, n, 1), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rt, 0);
    gl.viewport(0, 0, n, 1); gl.bindVertexArray(gl.createVertexArray()); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const out = new Float32Array(n * 4); gl.readPixels(0, 0, n, 1, gl.RGBA, gl.FLOAT, out);
    if (gl.getError()) throw new Error('GL error');
    return Array.from(out);
  }, [ser, dirs, `http://127.0.0.1:${srv.address().port}`]);
  if (process.env.DBG) for (let i = 0; i < 6; i++) console.log(name, i, 'gpu', out[i * 4].toFixed(4), 'js', js[i].toFixed(4), 'twin', ref[i].toFixed(4), 'wet', out[i * 4 + 1].toFixed(2));
  let worst = 0, sum = 0, bad = 0, wetBad = 0, worstRef = 0;
  for (let i = 0; i < dirs.length; i++) { const e = Math.abs(out[i * 4] - js[i]) * 1000; worst = Math.max(worst, e); sum += e; if (e > 5) bad++; worstRef = Math.max(worstRef, Math.abs(ref[i] - js[i]) * 1000); }
  results.push({ world: name, plates: P2.plates, seas: P2.seas, islands: P2.isl.length, rivers: P2.rivOn, craters: P2.craters.length, points: dirs.length, flats: P2.flats.length, worstM: +worst.toFixed(3), meanM: +(sum / dirs.length).toFixed(4), over5m: bad, jsTwinWorstM: +worstRef.toFixed(3), reliefKm: +body.relief.toFixed(2) });
  console.log(JSON.stringify(results[results.length - 1]));
}

// ───────── terrain version 3: the game's own height pass (GpuTerrain.heights, the patches' offsets and all), against the twin at each vertex and against relief() at the finest vertices ─────────
const b64p = (a) => (a ? Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64') : null);
// (stage 4: a saturated airless world and a volcanic one with thin air, generated)
const S3 = systemScene(MW1_SEED, 'mw1:9.0.4.4', data.space, 0), S4 = systemScene(MW1_SEED, 'mw1:0.0.0.11', data.space, 0), S5 = systemScene(MW1_SEED, 'mw1:0.-6.-2.3', data.space, 0);
const v3Worlds = [['mars', S1.byId.mars], ['earth', S1.byId.earth], ['luna', S1.byId.luna], ['tamsin', S2.byId.pw], ['p0 (dry plates)', S2.byId.p0], ['p4m1 (icy plates)', S2.byId.p4m1], ['titan (dunes)', S1.byId.titan], ['9.0.4.4 p4 (cratered)', S3.byId.p4], ['0.0.0.11 p5m2 (volcanic)', S4.byId.p5m2], ['0.-6.-2.3 p2 v3', S5.byId.p2, 3], ['0.-6.-2.3 p2 v4 (planet generator)', S5.byId.p2, 4], ['tamsin v4', S2.byId.pw, 4]]; // (terrain version 4: a generated living world on the planet generator's plates and climate; Tamsin, authored, on version 3's ground)
const impStats = [];
const ONLY = opt('--only', ''); // (--only mars,earth: those version 3 worlds alone)
for (const [name, body, ver] of v3Worlds.filter(([n]) => !ONLY || ONLY.split(',').some((w) => n.startsWith(w)))) {
  body.terrainVersion = ver || 3; body._dry = body._imp = body._riv = body._v3 = undefined; // (a world checked at two versions: its tables made again)
  relief(body, [1, 0, 0]);
  const params = terrainParams(body), Rm = body.R * 1000, top = maxLevel(Rm);
  let seed = 9; const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  // patches: the finest (where things stand) and coarser ones, over random ground, a cube edge, a corner and the settlements
  const dirs = [];
  for (let k = 0; k < 10; k++) { const z = r() * 2 - 1, a = r() * 6.2831853, q = Math.sqrt(1 - z * z); dirs.push([q * Math.cos(a), q * Math.sin(a), z]); }
  dirs.push(faceDir(0, 0.999999, 0.3), faceDir(2, 0.999999, -0.999999), ...(body.flats || []).slice(0, 2).map((f) => f.n));
  // (stage 3: inside the dry regions too, a few of every kind, a little off each one's middle)
  const regs = dryOf(body).list, byKind = {};
  for (const g of regs) if ((byKind[`${g.kind}:${g.sub}`] = (byKind[`${g.kind}:${g.sub}`] || 0) + 1) <= 2) { const off = 0.3 * g.rM / Rm, m = [g.n[0] + g.d[0] * off, g.n[1] + g.d[1] * off, g.n[2] + g.d[2] * off], l = Math.hypot(...m); dirs.push(m.map((v) => v / l)); }
  // (stage 4: on the craters, volcanoes and maria: two of each kind, at their middle, wall, rim and ejecta; and on a few of the cell craters near the first point)
  const I = impactsOf(body), byK = {}, along = (F, x) => { const m = [0, 1, 2].map((c) => F.n[c] * Rm + F.e1[c] * x * F.R), l = Math.hypot(...m); return m.map((v) => v / l); };
  for (const F of I.feats) if ((byK[F.kind] = (byK[F.kind] || 0) + 1) <= 2) for (const x of [0.12, 0.6, 0.97, 1.5]) dirs.push(along(F, x));
  for (const F of impactsAt(I, dirs[0], 50, false, []).slice(0, 4)) for (const x of [0.5, 1]) dirs.push(along(F, x));
  // (stage 5: on the rivers, a delta or fan, and the canyons: the biggest level 0 rivers and the finer streams by them, a little off their lines)
  const rv = riversOf(body);
  if (rv && rv.levels.length) {
    nodeOf(rv, 0, 0, 0, 0);
    const T = rv.net0, big = [];
    for (let i = 0; i < T.N; i++) if (!T.wet[i] && T.down[i] >= 0) big.push(i);
    big.sort((a, b) => T.A[b] - T.A[a]);
    for (const i of big.filter((_, j) => j % 37 === 0).slice(0, 6)) {
      const n0 = T.dirs[i];
      for (const R of riversAt(rv, n0, 2, []).slice(0, 8)) { const q = R.kind === 2 ? R.a : [0, 1, 2].map((c) => R.a[c] + (R.b[c] - R.a[c]) * 0.4), l = Math.hypot(...q), side = R.kind === 2 ? 0.3 * R.R : 0.5 * R.cw; dirs.push(q.map((v, c) => v / l + (R.kind === 2 ? R.b[c] : 0) * side / Rm)); }
    }
  }
  for (const R of (rv ? rv.canyons : []).filter((_, j) => j % 3 === 0)) { const q = [0, 1, 2].map((c) => R.a[c] + (R.b[c] - R.a[c]) * 0.5), l = Math.hypot(...q); dirs.push(q.map((v) => v / l)); }
  for (let i = 0; i < dirs.length; i++) { const l = Math.hypot(...dirs[i]); dirs[i] = dirs[i].map((v) => v / l); }
  const patches = [];
  dirs.forEach((d, k) => { const { f, u, v } = dirToFace(d); for (const L of [top, k % 2 ? 12 : 9, k % 3 ? 6 : 3]) { const n = 2 ** L, at = (x) => Math.max(0, Math.min(n - 1, Math.floor(((x + 1) / 2) * n))); patches.push({ f, L, ix: at(u), iy: at(v) }); } });
  for (const d0 of NEAR) { const l = Math.hypot(...d0), d = d0.map((v) => v / l), { f, u, v } = dirToFace(d); for (const L of [top, ...NEAR_L]) { const n = 2 ** L, at = (x) => Math.max(0, Math.min(n - 1, Math.floor(((x + 1) / 2) * n))); patches.push({ f, L, ix: at(u), iy: at(v), near: true }); } }
  const P2 = terrainParams(body);
  // (the rivers' lists made here, as the game makes them on the processor: the page gets each patch's, by its middle)
  const rivLists = {};
  let rivMax = 0;
  if (P2.rv) for (const q of patches) { const off = patchOffsets(Rm, q.f, q.L, q.ix, q.iy), l = riverList(P2.rv, off.c, patchRho(off), edgeM(Rm, q.L) / N, []); rivMax = Math.max(rivMax, l.length); rivLists[off.c.map((v) => Math.round(v)).join(',')] = l.map((R) => ({ ...R })); }
  const ser = { ...P2, rv: undefined, grid: b64p(P2.grid), riv: b64p(P2.riv), sea: P2.sea ? b64p(Uint8Array.from(P2.sea)) : null, tex: undefined, dry: P2.dry ? { count: P2.dry.count, data: b64p(P2.dry.data) } : null, rivLists: P2.rv ? rivLists : null };
  const got = await p.evaluate(async ([ser, patches, base]) => {
    const { GpuTerrain } = await import(`${base}/src/flight/gpu-terrain-draw.js`);
    const un = (s, T) => { if (!s) return null; const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); return new T(b.buffer); };
    const params = { ...ser, grid: un(ser.grid, Float32Array), riv: un(ser.riv, Float32Array), sea: un(ser.sea, Uint8Array), dry: ser.dry ? { count: ser.dry.count, data: un(ser.dry.data, Float32Array) } : null };
    if (ser.rivLists) params.rv = { listFor: (j) => ser.rivLists[j.mid.map((v) => Math.round(v)).join(',')] || [] };
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const gl = c.getContext('webgl2'); gl.getExtension('EXT_color_buffer_float');
    window.__G ??= new GpuTerrain({ gl, generation: 1, zMode: 'float', lost: false });
    const G = window.__G.gl.isContextLost() ? null : window.__G;
    G.world = null; G.slots.clear(); G.owner.fill(null); G.stamp++;
    G.worldTables(params, `check:${params.seed}:${params.R}`);
    const queue = [], slots = patches.map((q) => G.layerOf('check', q, queue));
    G.heights(queue);
    const g = G.gl, fb = g.createFramebuffer(), res = [];
    g.bindFramebuffer(g.FRAMEBUFFER, fb);
    for (const s of slots) {
      g.framebufferTextureLayer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, G.H, 0, s.layer);
      const px = new Float32Array(35 * 35 * 4); g.readPixels(0, 0, 35, 35, g.RGBA, g.FLOAT, px);
      res.push(Array.from(px));
      // (the second target: the ranges' slope, card only: that it is there, finite and of a believable size)
      g.framebufferTextureLayer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, G.S, 0, s.layer);
      const sl = new Float32Array(35 * 35 * 4); g.readPixels(0, 0, 35, 35, g.RGBA, g.FLOAT, sl);
      for (let i = 0; i < 35 * 35; i++) { const m = Math.hypot(sl[i * 4], sl[i * 4 + 1]); if (!Number.isFinite(m)) window.__slopeBad = (window.__slopeBad || 0) + 1; else window.__slopeMax = Math.max(window.__slopeMax || 0, m); }
    }
    if (g.getError()) throw new Error('GL error');
    const st = { ...(G.impStats || {}) }; G.impStats = null;
    return { res, st };
  }, [ser, patches, `http://127.0.0.1:${srv.address().port}`]);
  const out = got.res, listMax = got.st.max || 0, listOver = got.st.over || 0;
  let worstAt = null, worst = 0, worstPar = 0, worstFelt = 0, worstSteep = 0, sum = 0, n = 0, steep = 0, over = 0, marked = 0, markOff = 0;
  const atSteep = [];
  patches.forEach((q, k) => {
    const sM = edgeM(Rm, q.L) / N, K = 2 ** q.L * N, px = out[k];
    const dump = q.near && DUMP ? { world: name, f: q.f, L: q.L, ix: q.ix, iy: q.iy, sM, gpu: [], twin: [] } : null;
    if (dump) dumps.push(dump);
    for (let j = 0; j < NS; j += q.L === top || q.near ? 1 : 3) for (let i = 0; i < NS; i += q.L === top || q.near ? 1 : 3) {
      const d = faceDir(q.f, -1 + (2 * (q.ix * N + i - 1)) / K, -1 + (2 * (q.iy * N + j - 1)) / K), ref = terrainAtRef3(P2, d, sM), o = (j * NS + i) * 4;
      const e = Math.abs(px[o] - ref.hKm * 1000), ep = Math.abs(px[o + 2] - ref.parKm * 1000);
      if (dump) { dump.gpu.push(+px[o].toFixed(3)); dump.twin.push(+(ref.hKm * 1000).toFixed(3)); }
      if (e > worst) {
        worstAt = { level: q.L, sM: +sM.toFixed(2), d: d.map((v) => +v.toFixed(7)), gpu: +px[o].toFixed(2), twin: +(ref.hKm * 1000).toFixed(2), i, j };
        if (P2.rv && process.env.DBG_RIV) { const off = patchOffsets(Rm, q.f, q.L, q.ix, q.iy), key = off.c.map((v) => Math.round(v)).join(','), pl = rivLists[key] || [], sl = riversAt(P2.rv, d, sM, []); worstAt.patchList = pl.length; worstAt.sampleList = sl.length; worstAt.missing = sl.filter((R) => !pl.some((Q) => Q.id === R.id)).map((R) => R.id); worstAt.idsDiffer = pl.filter((Q) => sl.some((R) => R.id === Q.id && (R.z0 !== Q.z0 || R.cw !== Q.cw))).length; }
      }
      worst = Math.max(worst, e); worstPar = Math.max(worstPar, ep); sum += e; n++; if (e > 0.6) over++;
      if (ref.flags && ref.flags.some((x) => x > 0)) { // (stage 3's marks, six bits each in the height texture's spare value)
        marked++;
        const w = px[o + 3], got = [w % 64, Math.floor(w / 64) % 64, Math.floor(w / 4096) % 64, Math.floor(w / 262144)];
        if (got.some((g, c) => Math.abs(g - ref.flags[c] * 63) > 2)) markOff++;
      }
      if (q.L === top && i >= 1 && j >= 1 && i <= N && j <= N) { // (on the finest grid the card's vertex against what is felt there)
        const felt = relief(body, d) * 1000, f = Math.abs(px[o] - felt); worstFelt = Math.max(worstFelt, f);
        const right = (j * NS + i + 1) * 4, slope = Math.atan(Math.abs(px[right] - px[o]) / sM) * 180 / Math.PI;
        if (slope >= 30) { steep++; atSteep.push(f); worstSteep = Math.max(worstSteep, f); }
      }
    }
  });
  atSteep.sort((a, b) => a - b);
  const slope = await p.evaluate(() => { const r = { slopeMax: +(window.__slopeMax || 0).toFixed(3), slopeBad: window.__slopeBad || 0 }; window.__slopeMax = 0; window.__slopeBad = 0; return r; });
  const p99 = atSteep.length ? atSteep[Math.floor(0.99 * (atSteep.length - 1))] : 0;
  results.push({ world: `${name} v3`, features: I.feats.length, cellCraterShare: +I.cells.p.toFixed(3), listMax, listOver, patches: patches.length, vertices: n, worstM: +worst.toFixed(3), parentWorstM: +worstPar.toFixed(3), meanM: +(sum / n).toFixed(4), over06m: over, finestVsFeltM: +worstFelt.toFixed(3), steepVertices: steep, steepVsFeltM: +worstSteep.toFixed(3), steepVsFeltP99M: +p99.toFixed(3), dryVertices: marked, dryMarksOff: markOff, rivers: rv ? rv.levels.length : 0, canyons: rv ? rv.canyons.length : 0, rivListMax: rivMax, worstAt, ...slope });
  console.log(JSON.stringify(results[results.length - 1]));
  body.terrainVersion = 1;
}
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
if (DUMP) fs.writeFileSync(DUMP, JSON.stringify(dumps));
await browser.close(); srv.close();
