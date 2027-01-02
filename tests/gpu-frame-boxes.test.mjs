// The frame's slot copy limited to where the slots differ (src/render/gpu/frame.js begin, ENGINE.boxes; docs/engine/gpu-frame-map.md): in a frame's chain each pass copies into the slot it
// draws only what the passes since drew (their boxes), and the whole picture wherever that is not known for sure: the first pass, after a full pass, after a pass that touched the scissor, after a
// slot made the newest from outside, an upload of everything, or with the switch off. Checked on a stand-in context with the state cache on it (its scissor epoch is what frame.js reads).
import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuFrame } from '../src/render/gpu/frame.js';
import { cacheGl, setEngine } from '../src/render/gpu/state-cache.js';

function standIn() {
  const calls = [], consts = { NO_ERROR: 0, RGBA8: 1, R32F: 7, DEPTH_COMPONENT32F: 2, COLOR_ATTACHMENT0: 10, COLOR_ATTACHMENT1: 11, NONE: 0, FRAMEBUFFER_COMPLETE: 5, FRAMEBUFFER: 0x8D40, READ_FRAMEBUFFER: 0x8CA8, DRAW_FRAMEBUFFER: 0x8CA9, TEXTURE0: 0x84C0, SCISSOR_TEST: 0x0C11 };
  const gl = new Proxy(consts, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'checkFramebufferStatus') return () => 5;
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'canvas' || String(k).startsWith('__')) return undefined; // (no own flags: cacheGl puts its own)
      return (...a) => { calls.push([String(k), a]); return {}; };
    },
  });
  cacheGl(gl);
  return { gl, calls };
}
const frame = () => { const s = standIn(); const F = new GpuFrame(s.gl, 'float'); F.size(320, 180); F.deferred = true; F.where = 'gpu'; return { F, ...s }; };
/** The copy areas of a pass: each blit's [x0, y0, x1, y1] (exclusive ends), or [] for none. */
const pass = (F, calls, box, opts = {}) => {
  const at = calls.length;
  F.begin(box, null, null, !!opts.full);
  if (opts.touch) F.gl.scissor(0, 0, 320, 180);
  F.commit();
  return calls.slice(at).filter((c) => c[0] === 'blitFramebuffer').map((c) => c[1].slice(0, 4));
};
const ALL = [0, 0, 320, 180];

test('a chain: the first pass copies all, each after it only the box the pass before drew', () => {
  const { F, calls } = frame();
  assert.deepEqual(pass(F, calls, [10, 20, 30, 40]), [ALL, ALL]); // (color and depth)
  assert.deepEqual(pass(F, calls, [100, 100, 150, 120]), [[10, 20, 31, 41], [10, 20, 31, 41]]);
  assert.deepEqual(pass(F, calls, [0, 0, 5, 5]), [[100, 100, 151, 121], [100, 100, 151, 121]]);
});

test('a pass that touched the scissor, a full pass, a slot made newest from outside, an upload: the next copies all', () => {
  const { F, calls } = frame();
  pass(F, calls, [10, 20, 30, 40]);
  pass(F, calls, [10, 20, 30, 40], { touch: true });
  assert.deepEqual(pass(F, calls, [10, 20, 30, 40]), [ALL, ALL], 'after a pass that moved the scissor');
  assert.deepEqual(pass(F, calls, [0, 0, 319, 179], { full: true }), [], 'a full pass copies nothing');
  assert.deepEqual(pass(F, calls, [10, 20, 30, 40]), [ALL, ALL], 'after a full pass');
  F.cur = 1 - F.cur;
  assert.deepEqual(pass(F, calls, [10, 20, 30, 40]), [ALL, ALL], 'after a slot was made the newest from outside');
  F.where = 'cpu'; F.upload({ buf: new ArrayBuffer(320 * 180 * 4), depth: new Float32Array(320 * 180) });
  assert.deepEqual(pass(F, calls, [10, 20, 30, 40]), [ALL, ALL], 'after the whole raster went up');
});

test('outside a chain (not deferred) and with the switch off: as it always was', () => {
  const { F, calls } = frame();
  F.deferred = false;
  pass(F, calls, [10, 20, 30, 40]);
  assert.deepEqual(pass(F, calls, [10, 20, 30, 40]), [[10, 20, 31, 41], [10, 20, 31, 41]], 'not deferred: the box itself');
  F.deferred = true;
  setEngine(false, 'boxes');
  try {
    pass(F, calls, [10, 20, 30, 40]);
    assert.deepEqual(pass(F, calls, [10, 20, 30, 40]), [ALL, ALL]);
  } finally { setEngine(true, 'boxes'); }
});

test('a pass that began and never committed: the next copies all', () => {
  const { F, calls } = frame();
  pass(F, calls, [10, 20, 30, 40]);
  F.begin([50, 50, 60, 60]); // (and bails out: no commit, no recover)
  const at = calls.length;
  F.begin([10, 20, 30, 40]); F.commit();
  assert.deepEqual(calls.slice(at).filter((c) => c[0] === 'blitFramebuffer').map((c) => c[1].slice(0, 4)), [ALL, ALL]);
});
