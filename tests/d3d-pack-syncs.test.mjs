// The Direct3D packing's frame cost (docs/engine/d3d-outputs.md "The frame cost"): packBegin and packEnd (src/render/gpu/frame-pack.js) once asked the context for its color mask and scissor box,
// getParameter(COLOR_WRITEMASK) and getParameter(SCISSOR_BOX), three or four times a packed pass. Each crosses to the browser's GPU process and waits for everything queued before it (about 0.1 ms
// on an idle pipeline, tools/d3d-pack-cost.mjs): 30 to 39 waits a frame, the packing's whole 3 to 5 ms on the owner's RTX 3060 Ti. They come from the state cache's shadow now
// (state-cache.js shadowState). Checked here, on a stand-in context with the state cache on it:
//  - a packed pass, begin to end, asks the context nothing that waits once the shadow knows the mask and the box (the first pass after a reset may ask: the mask once, the box twice, read before anything sets it);
//  - what it changes is put back: the color mask and the scissor box as they were, the scissor test too;
//  - shadowState reads what was set (the mask as GL takes it: JavaScript's truth), and null where nothing was set or the context has no cache;
//  - no call in frame-pack.js asks for either outside the shadow's fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packBegin, packEnd } from '../src/render/gpu/frame-pack.js';
import { cacheGl, shadowState, dropShadow } from '../src/render/gpu/state-cache.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const WAITS = new Set(['COLOR_WRITEMASK', 'SCISSOR_BOX']);

/** A stand-in WebGL2 context: constants are numbers, calls are recorded; what the packing reads back answered from its own little state. */
function standIn() {
  const K = new Map(), T = { calls: [], state: { mask: [true, true, true, true], box: [0, 0, 320, 180], on: new Set(), prog: null, vao: null, unit: 0 } };
  const num = (n) => { if (!K.has(n)) K.set(n, 0x10000 + K.size); return K.get(n); };
  const name = (v) => [...K].find(([, x]) => x === v)?.[0];
  let id = 0;
  const impl = {
    getParameter(p) { T.calls.push(['getParameter', name(p)]); const S = T.state; return p === num('COLOR_WRITEMASK') ? [...S.mask] : p === num('SCISSOR_BOX') ? Int32Array.from(S.box) : p === num('CURRENT_PROGRAM') ? S.prog : p === num('VERTEX_ARRAY_BINDING') ? S.vao : p === num('ACTIVE_TEXTURE') ? S.unit : null; },
    isEnabled(c) { return T.state.on.has(c); },
    enable(c) { T.state.on.add(c); }, disable(c) { T.state.on.delete(c); },
    colorMask(r, g, b, a) { T.state.mask = [!!r, !!g, !!b, !!a]; }, scissor(x, y, w, h) { T.state.box = [x, y, w, h]; },
    useProgram(p) { T.state.prog = p; }, bindVertexArray(v) { T.state.vao = v; }, activeTexture(u) { T.state.unit = u; },
    checkFramebufferStatus() { return num('FRAMEBUFFER_COMPLETE'); },
    getProgramParameter() { return true; }, getShaderParameter() { return true; }, isContextLost() { return false; },
    getExtension() { return null; }, getError() { T.calls.push(['getError']); return 0; },
  };
  const gl = new Proxy({}, {
    get(t, p) {
      if (p in t) return t[p];
      if (typeof p !== 'string') return undefined;
      if (p === 'canvas' || p.startsWith('__')) return undefined;
      if (/^[A-Z0-9_]+$/.test(p)) return num(p);
      if (impl[p]) return impl[p];
      return (...a) => { T.calls.push([p]); return /^create/.test(p) ? { id: ++id } : /^get/.test(p) ? null : undefined; };
    },
    set(t, p, v) { t[p] = v; return true; },
  });
  return { gl, T, num };
}
const frameOf = (gl) => ({ gl, w: 320, h: 180, depth: { rb: 1 }, mode: 'float', gen: 1, colorMode: 'hdr', pack: null, write: () => ({ fb: { slot: 1 } }) });
const waits = (T) => T.calls.filter(([n, p]) => (n === 'getParameter' && WAITS.has(p)) || n === 'getError');

test('a packed pass asks the context nothing that waits once the state cache knows the mask and the box', () => {
  const { gl, T } = standIn();
  cacheGl(gl);
  const F = frameOf(gl);
  gl.enable(gl.SCISSOR_TEST); gl.scissor(8, 4, 100, 60); gl.colorMask(true, true, true, false); // (what the frame's begin sets: known to the shadow)
  for (let pass = 0; pass < 20; pass++) { packBegin(F); packEnd(F); }
  assert.deepEqual(waits(T), [], 'twenty packed passes: no getParameter(COLOR_WRITEMASK / SCISSOR_BOX), no getError');
  assert.deepEqual(T.state.mask, [true, true, true, false], 'the color mask put back');
  assert.deepEqual(T.state.box, [8, 4, 100, 60], 'the scissor box put back');
  assert.ok(T.state.on.has(gl.SCISSOR_TEST), 'the scissor test put back');
});

test('the first pass after a reset may ask once, the next ones not at all', () => {
  const { gl, T } = standIn();
  cacheGl(gl);
  const F = frameOf(gl);
  gl.enable(gl.SCISSOR_TEST);
  dropShadow(gl); // (a lost and restored context: nothing known)
  gl.enable(gl.SCISSOR_TEST);
  packBegin(F); packEnd(F);
  const first = waits(T).length;
  assert.ok(first > 0 && first <= 3, `the first pass asks for what the shadow did not know (${first})`);
  T.calls.length = 0;
  for (let pass = 0; pass < 5; pass++) { packBegin(F); packEnd(F); }
  assert.deepEqual(waits(T), [], 'then the shadow knows: nothing asked');
  assert.deepEqual(T.state.box, [0, 0, 320, 180], 'the box as the context had it');
});

test('shadowState: what was set, as GL takes it; null where not known', () => {
  const { gl } = standIn();
  assert.equal(shadowState(gl, 'scissor'), null, 'no cache on the context');
  cacheGl(gl);
  assert.equal(shadowState(gl, 'scissor'), null, 'nothing set yet');
  assert.equal(shadowState(gl, 'colorMask'), null);
  gl.scissor(1, 2, 3, 4); gl.colorMask(1, 0, true, false);
  assert.deepEqual(shadowState(gl, 'scissor'), [1, 2, 3, 4]);
  assert.deepEqual(shadowState(gl, 'colorMask'), [true, false, true, false]);
  const s = shadowState(gl, 'scissor'); s[0] = 99;
  assert.deepEqual(shadowState(gl, 'scissor'), [1, 2, 3, 4], 'a copy: the caller cannot change the shadow');
  dropShadow(gl);
  assert.equal(shadowState(gl, 'colorMask'), null, 'a reset forgets');
  assert.equal(shadowState(gl, 'viewport'), null, 'only what it answers for');
});

test('frame-pack.js asks for the color mask and the scissor box only through the shadow\'s fallback', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/render/gpu/frame-pack.js'), 'utf8');
  const hits = src.split('\n').filter((l) => /getParameter\(\s*gl\.(COLOR_WRITEMASK|SCISSOR_BOX)\s*\)/.test(l));
  assert.equal(hits.length, 2, 'two fallbacks, nothing else');
  for (const l of hits) assert.ok(/shadowState\(gl, '(colorMask|scissor)'\) \|\|/.test(l), `behind the shadow: ${l.trim()}`);
});
