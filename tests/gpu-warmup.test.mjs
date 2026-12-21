// The GPU's warm-up (src/render/gpu/context.js): on a real card the shaders are built a step a frame while the processor draws (the freeze on switching RENDERER to GPU was every program being
// built at once on the main thread), a generator warmer gives the frame back until its build is there, the watchdogs (the whole warm-up, one step, frames that stall) drop to the processor with a note,
// a context lost over and over is not trusted again, and a software card standing in (the tests, the dev pages) still builds it all at once as it always did. A stand-in card: Node has no WebGL2.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rendererNote, RENDERER_NOTES } from '../src/render/gpu/choose.js';
import { wrap } from '../src/flight/panels.js';
import { GLYPHS, WIDE_GLYPHS, textWidth } from '../src/render/gfx.js';

const made = [];
class FakeCanvas {
  constructor() { this.on = {}; made.push(this); this.lost = false; }
  addEventListener(k, fn) { this.on[k] = fn; }
  getContext(kind) {
    if (kind !== 'webgl2') return null;
    const cv = this;
    return {
      getExtension: () => null, getShaderPrecisionFormat: () => ({ precision: 23 }), getParameter: (p) => (p === 3 ? 'Google SwiftShader' : 4096),
      isContextLost: () => cv.lost, HIGH_FLOAT: 1, FRAGMENT_SHADER: 2, RENDERER: 3, MAX_ARRAY_TEXTURE_LAYERS: 4, MAX_UNIFORM_BLOCK_SIZE: 5,
    };
  }
}
globalThis.OffscreenCanvas = FakeCanvas;
const C = await import('../src/render/gpu/context.js');
const { gpuDecide, onWarm, gpuWarmState, takeGpuNotice, gpuFrameTook, resetGpuForTest, setWarmLimitsForTest } = C;
const reset = () => { resetGpuForTest(); made.length = 0; takeGpuNotice(); setWarmLimitsForTest(150000, 45000); };
const log = [];
// the warmers of this test (the only ones registered: nothing else imports a drawer here)
onWarm(() => { log.push('plain'); }, 'plain', { core: true }); // (core: the warm-up now degrades a pass at a time; a core warmer's overrun or throw is still the GPU's end, which these watchdog tests are about: tests/gpu-warm-skip.test.mjs has the per-pass ones)
onWarm(function* gen() { log.push('gen1'); yield; log.push('gen2'); yield; log.push('gen3'); }, 'gen');
onWarm(() => { log.push('last'); }, 'last');

function withRealCard(fn) {
  const orig = FakeCanvas.prototype.getContext;
  FakeCanvas.prototype.getContext = function (kind) { const gl = orig.call(this, kind); if (gl) { gl.getParameter = (p) => (p === 3 ? 'NVIDIA GeForce RTX 3060' : 4096); gl.getExtension = () => null; } return gl; };
  try { return fn(); } finally { FakeCanvas.prototype.getContext = orig; }
}

test('a software card standing in builds everything at once, as it always did; so does ?warm=sync, and a start with no staging', () => {
  reset(); log.length = 0;
  const d = gpuDecide('gpu', '', true); // (the game asks for staging; the card's name says SwiftShader, so it is not given)
  assert.equal(d.path, 'gpu'); assert.equal(d.softwareGpu, true);
  assert.deepEqual(log, ['plain', 'gen1', 'gen2', 'gen3', 'last'], 'every warmer ran to its end in that one call');
  assert.equal(gpuWarmState().state, 'ready');
  // a real card with ?warm=sync: the same
  withRealCard(() => {
    reset(); log.length = 0;
    assert.equal(gpuDecide('gpu', '?warm=sync', true).path, 'gpu');
    assert.equal(log.length, 5);
    reset(); log.length = 0;
    assert.equal(gpuDecide('gpu', '', false).path, 'gpu', 'a caller that does not ask for staging (a dev page, a parity tool) gets it all at once');
    assert.equal(log.length, 5);
  });
});

test('a real card: a step a frame, the processor drawing meanwhile, then the GPU', () => {
  reset(); log.length = 0;
  // (the stand-in's name: a card that is not software)
  const real = { getParameter: () => 'NVIDIA GeForce RTX 3060' };
  void real;
  const orig = FakeCanvas.prototype.getContext;
  FakeCanvas.prototype.getContext = function (kind) {
    const gl = orig.call(this, kind);
    if (gl) { gl.getParameter = (p) => (p === 3 ? 'NVIDIA GeForce RTX 3060' : 4096); gl.getExtension = () => null; }
    return gl;
  };
  try {
    const seen = [];
    let d = gpuDecide('gpu', '', true);
    seen.push(`${d.path}:${d.reason}:${d.warming && d.warming.done}`);
    assert.equal(d.path, 'software'); assert.equal(d.reason, 'preparing');
    assert.deepEqual([d.warming.done, d.warming.total], [0, 3], 'the frame that asks begins it; nothing is built in that frame');
    let guard = 0;
    d = gpuDecide('gpu', '', true);
    assert.deepEqual([d.warming.done, d.warming.total], [1, 3], 'a step a frame');
    while (d.reason === 'preparing' && guard++ < 20) { d = gpuDecide('gpu', '', true); seen.push(`${d.path}:${d.reason}`); }
    assert.equal(d.path, 'gpu', seen.join(' '));
    assert.deepEqual(log, ['plain', 'gen1', 'gen2', 'gen3', 'last']);
    assert.ok(guard >= 4, 'it took several frames, not one: ' + guard);
    assert.equal(gpuWarmState().state, 'ready');
    assert.equal(gpuDecide('gpu', '', true), d, 'once ready the answer is kept');
  } finally { FakeCanvas.prototype.getContext = orig; }
});

test('the note says how far it is, and fits the screen', () => {
  const n = rendererNote('gpu', { path: 'software', reason: 'preparing', warming: { done: 4, total: 15, label: 'sea' } });
  assert.match(n, /PREPARING THE GPU SHADERS, 4 OF 15 \(SEA\)/);
  const notes = [n, rendererNote('gpu', { path: 'software', reason: 'preparing', warming: { done: 15, total: 15, label: 'cloud layers xx' } }), RENDERER_NOTES.slow];
  for (const s of notes) {
    const lines = wrap(s, 42);
    assert.ok(lines.length <= 2, `two lines: ${s}`);
    for (const l of lines) assert.ok(textWidth(l) <= 170, l);
    for (const ch of s) assert.ok(GLYPHS[ch] || WIDE_GLYPHS[ch], `"${ch}" in "${s}"`);
  }
});

test('the watchdog: a warm-up past its limit gives up, says so once, and the processor draws', () => {
  withRealCard(() => {
    reset(); setWarmLimitsForTest(0, 45000); // (every step is over the limit)
    gpuDecide('gpu', '', true);
    let d = gpuDecide('gpu', '', true), guard = 0;
    while (d.reason === 'preparing' && guard++ < 20) d = gpuDecide('gpu', '', true);
    assert.equal(d.path, 'software'); assert.equal(d.reason, 'slow');
    assert.equal(gpuWarmState().state, 'slow');
    assert.match(takeGpuNotice(), /TOO SLOW TO PREPARE/);
    assert.equal(takeGpuNotice(), '', 'said once');
    assert.equal(rendererNote('gpu', d), RENDERER_NOTES.slow);
  });
});

test('the watchdog: one step that blocked the page for long, and frames that stall again and again', () => {
  withRealCard(() => {
    reset(); setWarmLimitsForTest(150000, -1); // (a step of any length is "long")
    let d = gpuDecide('gpu', '', true), guard = 0;
    while (d.reason === 'preparing' && guard++ < 20) d = gpuDecide('gpu', '', true);
    assert.equal(d.reason, 'slow');
    // frames: a stall counts only on the GPU, and a good frame clears the count
    reset();
    d = gpuDecide('gpu', '', true); guard = 0;
    while (d.reason === 'preparing' && guard++ < 20) d = gpuDecide('gpu', '', true);
    assert.equal(d.path, 'gpu');
    for (let i = 0; i < 10; i++) gpuFrameTook(5000, false);
    gpuFrameTook(5000, true); gpuFrameTook(5000, true); gpuFrameTook(16, true); gpuFrameTook(5000, true); gpuFrameTook(5000, true); gpuFrameTook(5000, true);
    assert.equal(gpuDecide('gpu', '', true).path, 'gpu', 'a good frame between: not yet');
    gpuFrameTook(5000, true);
    d = gpuDecide('gpu', '', true);
    assert.equal(d.reason, 'slow'); assert.equal(d.path, 'software');
    assert.match(takeGpuNotice(), /TOO SLOW/);
  });
});

test('a warmer that throws leaves the processor drawing (reason shader), as before', () => {
  withRealCard(() => {
    reset();
    const bad = () => { throw new Error('would not build'); };
    onWarm(bad, 'bad', { core: true }); // (core: see the top of this file; a non-core throw is only that pass left on the processor)
    try {
      const warn = console.warn; console.warn = () => {};
      let d = gpuDecide('gpu', '', true), guard = 0;
      while (d.reason === 'preparing' && guard++ < 20) d = gpuDecide('gpu', '', true);
      console.warn = warn;
      assert.equal(d.reason, 'shader'); assert.equal(d.path, 'software');
    } finally { /* (the throwing warmer stays registered: it is last in the file's tests that use the registry) */ }
  });
});

test('a context lost three times in five minutes is not trusted again until a reload, and says so', () => {
  withRealCard(() => {
    reset();
    // (the throwing warmer from the test before is still registered: drain by sync warm-up so a card is made)
    gpuDecide('gpu', '', false);
    const cv = made[0];
    assert.ok(cv && cv.on.webglcontextlost, 'the loss handler is on');
    const ev = { preventDefault() {} };
    cv.on.webglcontextlost(ev); cv.on.webglcontextrestored();
    cv.on.webglcontextlost(ev); cv.on.webglcontextrestored();
    assert.equal(takeGpuNotice(), '');
    cv.on.webglcontextlost(ev);
    assert.match(takeGpuNotice(), /LOST THREE TIMES/);
    assert.equal(gpuDecide('gpu', '', true).reason, 'lost', 'lost now');
    cv.on.webglcontextrestored();
    assert.equal(gpuDecide('gpu', '', true).reason, 'errors', 'back, but not trusted');
  });
});
