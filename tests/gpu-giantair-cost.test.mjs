// The gas giant air's cost pass (docs/gpu-giantair-cost/): the march's structure, guarded on a stand-in card that keeps track of what is bound, used and drawn into.
//   no copies and nothing read back: each layer draws its records straight into its own layer of one set of arrays (the even layers' or the odd ones');
//   four calls a layer (a program, a framebuffer, its number, a draw), every texture of the rays on a unit of its own for the whole march;
//   no texture a layer's program reads is attached to the framebuffer it draws into (WebGL refuses such a draw: a feedback loop);
//   each ray's settings worked out once a frame, before the layers; a frame with no storm tower draws 41 layers, not 49;
//   ended rays draw nothing after one copy, and the passes after search a ray's records only up to the layer it ended at;
//   the noise one filtered fetch of a 3D table (eight texel reads with AIR_NT8, the stage 5 way, kept for before and after on a card).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { AIR_NP } from '../src/flight/haze.js';
import { packFrame, layersFor, UI, NLAYER, CAP_NORMAL, CAP_STORM, REC_SETS, NOISE_SIDE, noiseBytes } from '../src/flight/gpu-air.js';
import { MARCH_FS, OVER_FS, BOLT_FS, RAYSET_FS, AIR_SAMPLE, marchFs } from '../src/flight/gpu-air-glsl.js';
import { GpuAir, AU } from '../src/flight/gpu-air-draw.js';
import { GpuFrame } from '../src/render/gpu/frame.js';

const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
const sun = v3.norm(v3.mul(b.c, -1)), up0 = v3.norm(v3.add(sun, [0, 0, -0.2])), east0 = v3.norm(v3.cross(up0, [0, 0, 1]));
function camAt(alt, look = 0) {
  const f = v3.norm(v3.add(east0, v3.mul(up0, look))), r = v3.norm(v3.cross(f, up0)), u = v3.cross(r, f);
  return { p: v3.add(b.c, v3.mul(up0, b.R + alt)), f, r, u };
}

/** The shader's text with its #ifdef / #ifndef / #else / #endif taken as its own #defines have them (the stand-in's compiler: enough to see which samplers a program declares). */
function preprocess(src) {
  const defs = new Set(), out = [], stack = [];
  for (const line of src.split('\n')) {
    const m = line.match(/^#(ifdef|ifndef|else|endif|define)\s*(\w*)/), on = stack.every(Boolean);
    if (!m) { if (on) out.push(line); continue; }
    if (m[1] === 'define') { if (on) defs.add(m[2]); out.push(line); } else if (m[1] === 'ifdef') stack.push(defs.has(m[2])); else if (m[1] === 'ifndef') stack.push(!defs.has(m[2]));
    else if (m[1] === 'else') stack.push(!stack.pop()); else stack.pop();
  }
  return out.join('\n');
}
const samplersOf = (src) => new Set([...preprocess(src).matchAll(/uniform\s+(?:highp\s+|mediump\s+|lowp\s+)?(?:sampler|isampler|usampler)\w+\s+(\w+)/g)].map((m) => m[1]));

const K = { COLOR_ATTACHMENT0: 2000, TEXTURE0: 1000, MAX_DRAW_BUFFERS: 100, MAX_ARRAY_TEXTURE_LAYERS: 101, NO_ERROR: 0, FRAMEBUFFER_COMPLETE: 5, NONE: 0, FRAMEBUFFER: 3000 };
/** A stand-in card that keeps what is bound on each unit, each program's sampler units and declared samplers, and each framebuffer's attachments; every draw is checked for a feedback loop. */
function tracking() {
  const calls = [], units = new Map(), progUnits = new Map(), progSrc = new Map(), shaderSrc = new Map(), att = new Map(), loops = [];
  let unit = 0, prog = null, fb = null, id = 0;
  const obj = (kind) => ({ kind, id: ++id });
  const checkDraw = () => {
    if (!prog) return;
    const names = progSrc.get(prog) || new Set(), su = progUnits.get(prog) || {}, A = att.get(fb) || new Map();
    const drawnInto = new Set([...A.values()].map((a) => a.tex));
    for (const n of names) {
      if (!(n in su)) continue;
      const bound = units.get(su[n]) || {};
      for (const t of Object.values(bound)) if (t && drawnInto.has(t)) loops.push({ sampler: n, unit: su[n] });
    }
  };
  const fns = {
    getParameter: (p) => (p === K.MAX_DRAW_BUFFERS ? 8 : p === K.MAX_ARRAY_TEXTURE_LAYERS ? 2048 : 0),
    checkFramebufferStatus: () => K.FRAMEBUFFER_COMPLETE, getError: () => 0, isContextLost: () => false,
    getShaderParameter: () => true, getProgramParameter: () => true,
    createTexture: () => obj('tex'), createFramebuffer: () => obj('fb'), createProgram: () => obj('prog'), createShader: () => obj('shader'), createVertexArray: () => obj('vao'),
    shaderSource: (s, src) => shaderSrc.set(s, src),
    attachShader: (p, s) => { const prev = progSrc.get(p) || new Set(); for (const n of samplersOf(shaderSrc.get(s) || '')) prev.add(n); progSrc.set(p, prev); },
    getUniformLocation: (p, name) => ({ p, name }),
    uniform1i: (loc, v) => { if (loc && loc.p) { const m = progUnits.get(loc.p) || {}; m[loc.name] = v; progUnits.set(loc.p, m); } },
    activeTexture: (u) => { unit = u - K.TEXTURE0; },
    bindTexture: (target, t) => { const m = units.get(unit) || {}; m[target] = t; units.set(unit, m); },
    useProgram: (p) => { prog = p; },
    bindFramebuffer: (_t, f) => { fb = f; },
    framebufferTexture2D: (_t, a, _tt, tex) => { const m = att.get(fb) || new Map(); m.set(a, { tex, layer: null }); att.set(fb, m); },
    framebufferTextureLayer: (_t, a, tex, _l, layer) => { const m = att.get(fb) || new Map(); m.set(a, { tex, layer }); att.set(fb, m); },
    drawArrays: () => checkDraw(), drawArraysInstanced: () => checkDraw(),
  };
  const gl = new Proxy({ ...K }, {
    get(t, k) {
      if (k in t) return t[k];
      const key = String(k);
      if (/^COLOR_ATTACHMENT(\d+)$/.test(key)) return K.COLOR_ATTACHMENT0 + Number(key.slice(16));
      if (/^TEXTURE_(2D|3D|2D_ARRAY)$/.test(key)) return `T:${key}`;
      if (/^[A-Z0-9_]+$/.test(key)) return 7000 + key.length;
      return (...a) => { calls.push([key, a]); const f = fns[key]; return f ? f(...a) : {}; };
    },
  });
  return { gl, calls, loops, att, units };
}
const device = (s) => ({ gl: s.gl, generation: 1, zMode: 'float', canvas: {}, lost: false });
function prepared() {
  const Rn = new SpaceRenderer(); let A = null, Fm = null;
  Rn.airMarch = function (a, F) { a.prepare(F); A = a; Fm = F; };
  Rn.giantAir(b, { cam: camAt(12, -0.3), scene, t: 12 });
  return { A, Fm, view: { w: Fm.w, h: Fm.h, focal: Fm.focal, cx: Fm.w / 2, cy: Fm.h / 2, cam: { f: Fm.f, r: Fm.r, u: Fm.u } } };
}

test('the march: no copies, nothing read back; the rays\' settings one draw first; then four calls a layer, each layer drawn straight into its own layer of one set of records', () => {
  const s = tracking(), GA = new GpuAir(device(s)), { A, Fm, view } = prepared();
  s.calls.length = 0;
  GA.march(A, Fm, view, 0);
  const names = s.calls.map((c) => c[0]);
  assert.ok(!names.includes('copyTexSubImage3D') && !names.includes('copyTexSubImage2D'), 'no copies');
  assert.ok(!names.includes('readPixels') && !names.includes('getBufferSubData') && !names.includes('readBuffer'), 'nothing read back');
  const draws = s.calls.map((c, i) => (c[0] === 'drawArrays' ? i : -1)).filter((i) => i >= 0), layers = GA.last.layers;
  assert.equal(draws.length, layers + 1, 'the rays\' settings, then a draw a layer');
  // (between one layer's draw and the next: only the next layer's program, framebuffer and number)
  for (let k = 1; k + 1 < draws.length; k++) {
    const between = s.calls.slice(draws[k] + 1, draws[k + 1]).map((c) => c[0]);
    assert.deepEqual(between, ['useProgram', 'bindFramebuffer', 'uniform1i'], `layer ${k}: four calls`);
  }
  // (each layer's framebuffer: the other state's three, and its own layer n >> 1 of set n & 1)
  const R = GA.rays;
  R.fbs.forEach((f, n) => {
    const A2 = s.att.get(f);
    for (let k = 0; k < 3; k++) {
      assert.equal(A2.get(K.COLOR_ATTACHMENT0 + k).tex, R.st[(n + 1) & 1][k], `layer ${n}: state ${k}`);
      const r = A2.get(K.COLOR_ATTACHMENT0 + 3 + k);
      assert.equal(r.tex, R.rec[n & 1][k], `layer ${n}: record ${k} in its set`);
      assert.equal(r.layer, n >> 1, `layer ${n}: at ${n >> 1}`);
    }
  });
  assert.equal(REC_SETS * 2 >= NLAYER, true, 'the two sets hold every layer');
  assert.equal(R.last, 1, 'the last layer drew the odd state: the rays\' end (on endA..C)');
  assert.equal(NLAYER % 2, 1); assert.equal((CAP_NORMAL + 1) % 2, 1, 'both layer counts odd');
});

test('no draw of the march, the pass over the frame or the bolts reads a texture it draws into (WebGL would refuse it)', () => {
  const s = tracking(), GA = new GpuAir(device(s)), { A, Fm, view } = prepared();
  GA.march(A, Fm, view, 0);
  assert.deepEqual(s.loops, [], 'the march');
  const F = new GpuFrame(s.gl, 'float'); F.size(320, 180); F.deferred = true; F.where = 'gpu'; F.resetCounts();
  GA.over(F);
  assert.deepEqual(s.loops, [], 'the pass over the frame');
  GA.bolts(F, { n: 1, data: new Float32Array([10, 10, 20, 30, 1, 0, 3, 0]) }, 1);
  assert.deepEqual(s.loops, [], 'the bolts');
  // (and the stand-in does catch one: the even layers' program with the odd state bound where it reads its state)
  s.gl.useProgram(GA.march_[0].p); s.gl.bindFramebuffer(K.FRAMEBUFFER, GA.rays.fbs[0]);
  s.gl.activeTexture(K.TEXTURE0 + AU.stA); s.gl.bindTexture('T:TEXTURE_2D', GA.rays.st[1][0]);
  s.gl.drawArrays(0, 0, 3);
  assert.ok(s.loops.length > 0, 'the check sees a loop');
});

test('a frame with no storm tower draws 41 layers, one with one 49; the passes after are told how many, and search a ray\'s records only up to its end', () => {
  const { A } = prepared(), P = A.props, n = A.grid.gx * A.grid.gy, was = P.slice();
  for (let g = 0; g < n; g++) P[g * AIR_NP + 2] = 0;
  assert.equal(layersFor(A), CAP_NORMAL + 1);
  P[Math.floor(n / 2) * AIR_NP + 2] = 0.06;
  assert.equal(layersFor(A), NLAYER);
  assert.equal(CAP_STORM + 1, NLAYER);
  P.set(was);
  const { Fm, view } = prepared(), A2 = prepared().A, out = packFrame(A2, Fm, view, 0);
  assert.equal(out[UI.GRID3 * 4 + 3], layersFor(A2), 'the frame block holds the layers drawn');
  assert.ok(OVER_FS.includes('texelFetch(uEndC, r, 0).w') && OVER_FS.includes('U_GRID3.w'), 'the search: up to the ray\'s end layer, else the layers drawn');
  assert.equal((MARCH_FS.match(/\bdiscard\b/g) || []).length, 1, 'ended rays discard (after one copy)');
  assert.ok(/float\(n\) - endN >= 2\.0\) discard/.test(MARCH_FS), 'two layers after its end, not one: both states hold it');
});

test('each ray\'s settings: one pass of six layers before the march, read by every layer; the noise one filtered fetch of a 3D table', () => {
  assert.equal((RAYSET_FS.match(/layout\(location = \d\) out vec4/g) || []).length, 6);
  assert.ok(RAYSET_FS.includes('loadProps(') && RAYSET_FS.includes('settleQ('));
  const march = preprocess(MARCH_FS);
  assert.ok(march.includes('texelFetch(uRaySet, ivec3(ij, m), 0)'));
  assert.ok(!/\bloadProps\(i, j\)/.test(march.split('void main()')[1]), 'the march\'s layers blend no grid points');
  for (const src of [MARCH_FS, AIR_SAMPLE]) {
    const p = preprocess(src.startsWith('#version') ? src : `#version 300 es\n${src}`);
    assert.ok(/uniform highp sampler3D uNT;/.test(p), 'the table a 3D texture');
    assert.ok(!/texelFetch\(uNT/.test(p), 'not read texel by texel');
    assert.equal((p.match(/textureLod\(uNT,/g) || []).length, 1, 'one fetch a point');
  }
  const nt8 = preprocess(marchFs(['AIR_NT8']));
  assert.ok(nt8.includes('texelFetch(uNT2') && !/sampler3D uNT;/.test(nt8), 'AIR_NT8: the stage 5 way, for before and after');
  assert.equal(noiseBytes().length, NOISE_SIDE ** 3);
});

test('the 3D noise table is the processor\'s bytes, filtered linearly and repeating; the march\'s two programs read their state and records from different units', () => {
  const s = tracking(), GA = new GpuAir(device(s));
  const tex3 = s.calls.find((c) => c[0] === 'texSubImage3D' && c[1][0] === 'T:TEXTURE_3D');
  assert.ok(tex3, 'sent up once');
  assert.equal(tex3[1][10], noiseBytes());
  const params = s.calls.filter((c) => c[0] === 'texParameteri' && c[1][0] === 'T:TEXTURE_3D').map((c) => c[1][2]);
  assert.ok(params.includes(s.gl.LINEAR) && params.includes(s.gl.REPEAT));
  const [ev, od] = GA.marchUnits;
  assert.deepEqual([ev.uStA, ev.uRecA], [AU.stA, AU.recA1], 'even layers: the even state, the odd records');
  assert.deepEqual([od.uStA, od.uRecA], [AU.endA, AU.recA], 'odd layers: the odd state, the even records');
  for (const src of [OVER_FS, BOLT_FS]) assert.ok(src.includes('uRecA1') && !samplersOf(src).has('uStA'), 'the passes after read both sets and never the state by its march name');
});
