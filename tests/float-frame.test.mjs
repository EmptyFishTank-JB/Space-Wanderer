// The float frame (docs/float-frame/README.md): the color mode and its fallback, the upload and readback of a float slot on a stand-in card, the tone curve's tail, the bloom
// threshold, the light sources' factors, and the order of the frame's end. The pictures themselves are tools/float-frame-shots.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GpuFrame, colorModeFor, bytesFromFloat } from '../src/render/gpu/frame.js';
import { GpuPost, FRAME_FS, SMALL_FS } from '../src/render/gpu/post-gl.js';
import { shoulder, shoulderHdr, shoulderSlope1, toneLinear, TONE } from '../src/render/tone.js';
import { bloomHdrOptions, bloomOptions } from '../src/render/picture-fx.js';
import { EMISSIVE, emissiveFor, inGamma } from '../src/render/emissive.js';
import { Raster } from '../src/walk/raster.js';
import { FOCAL } from '../src/render/celestial.js';

/** A stand-in card: every call recorded with its name; each name given as a constant is that number. */
function standIn() {
  const calls = [], consts = { NO_ERROR: 0, RGBA8: 1, RGBA16F: 30, RGBA32F: 31, R32F: 7, R8: 8, DEPTH_COMPONENT32F: 2, COLOR_ATTACHMENT0: 10, COLOR_ATTACHMENT1: 11, NONE: 0, FRAMEBUFFER_COMPLETE: 5, FRAMEBUFFER: 3, TEXTURE0: 100, UNSIGNED_BYTE: 21, FLOAT: 22 };
  const gl = new Proxy(consts, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'checkFramebufferStatus') return () => 5;
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return () => true;
      return (...a) => { calls.push([String(k), a]); return {}; };
    },
  });
  return { gl, calls };
}
const storage = (calls) => calls.filter(([n]) => n === 'texStorage2D').map(([, a]) => a[2]);

test('the color mode: hdr only with float depth and a card that passes the probe; ?gpucolor=ldr forces the byte frame', () => {
  const s = standIn();
  assert.equal(colorModeFor(s.gl, 'bytes', ''), 'ldr', 'no float targets: the byte frame');
  assert.equal(colorModeFor(s.gl, 'float', '?gpucolor=ldr'), 'ldr');
  // a stand-in card gives nothing back from the probe's read: not trusted
  assert.equal(colorModeFor(s.gl, 'float', ''), 'ldr');
  const good = new Proxy(s.gl, { get: (t, k) => (k === 'readPixels' ? (x, y, w, h, f, ty, out) => { out[0] = 3.5; out[1] = 1.5; } : k === 'createProgram' || k === 'createVertexArray' ? () => ({}) : t[k]) });
  assert.equal(colorModeFor(good, 'float', ''), 'hdr');
});

test('a byte frame is what it was: RGBA8 slots, no staging texture; a float frame has RGBA16F slots and stages the processor\'s bytes through a copy', () => {
  const a = standIn(), A = new GpuFrame(a.gl, 'float'); A.size(8, 8);
  assert.equal(A.colorMode, 'ldr');
  assert.ok(!storage(a.calls).includes(30));
  const b = standIn(), B = new GpuFrame(b.gl, 'float', 'hdr'); B.size(8, 8);
  assert.equal(B.colorMode, 'hdr');
  assert.equal(storage(b.calls).filter((f) => f === 30).length, 2, 'both slots');
  assert.equal(new GpuFrame(b.gl, 'bytes', 'hdr').colorMode, 'ldr', 'never without float depth');
  b.calls.length = 0;
  B.upload(new Raster(8, 8, FOCAL));
  const draws = b.calls.filter(([n]) => n === 'drawArrays');
  assert.equal(draws.length, 1, 'one copy, staged bytes into the slot');
  const byteUploads = b.calls.filter(([n, x]) => n === 'texSubImage2D' && x[7] === 21);
  assert.equal(byteUploads.length, 1, 'the bytes go into the staging texture only');
});

test('a float frame read back is rounded to bytes, clipped at white', () => {
  const out = new Uint8Array(8);
  bytesFromFloat(new Float32Array([0, 100 / 255, 2.5, 1, -1, 254.4 / 255, 0.5, NaN]), out, 0, 8);
  assert.deepEqual([...out], [0, 100, 255, 255, 0, 254, 128, 0]);
  // every level survives the trip through a float exactly
  const src = new Float32Array(256).map((_, k) => Math.fround(k / 255)), back = new Uint8Array(256);
  bytesFromFloat(src, back, 0, 256);
  assert.ok(back.every((v, k) => v === k));
});

test('the tone curve above white: today\'s curve up to 1, then a slope-continuous tail that never passes white', () => {
  for (let x = 0; x <= 1; x += 0.01) assert.equal(shoulderHdr(x), shoulder(x));
  const d = (shoulderHdr(1 + 1e-6) - shoulderHdr(1)) / 1e-6;
  assert.ok(Math.abs(d - shoulderSlope1()) < 1e-3 && Math.abs(shoulderSlope1() - 0.7617) < 1e-3, 'C1 at 1');
  let last = shoulderHdr(1);
  for (let x = 1.02; x < 40; x *= 1.05) { const y = shoulderHdr(x); assert.ok(y >= last && y <= 1, `monotonic and at most 1 at ${x}`); last = y; }
  const byte = (x) => Math.round(Math.pow(shoulderHdr(x), 1 / TONE.gamma) * 255);
  assert.deepEqual([0.9, 1.0, 1.1, 1.25, 1.5, 4].map(byte), [237, 247, 252, 254, 255, 255]);
  const out = toneLinear([4, 0.2, 100]);
  assert.ok(out.every((v) => v >= 0 && v <= 1));
  assert.ok(Math.abs(toneLinear([0.2, 0.2, 0.2])[0] - 0.2) < 1e-9, 'identity under the knee');
});

test('the float frame\'s bloom takes the byte bloom\'s own threshold, as linear light, and its curve, so nothing under white glows differently', () => {
  for (const level of [1, 2]) {
    const o = bloomHdrOptions(level), b = bloomOptions(level);
    assert.equal(Math.round(Math.pow(o.thresholdLin, 1 / 2.2) * 255), b.threshold);
    assert.equal(o.k, b.k); assert.equal(o.passes, b.passes);
  }
  assert.deepEqual(bloomOptions(2, 1), { k: 1.1, threshold: 180, passes: 3, scale: 1 });
  assert.ok(SMALL_FS.bloomGatherHdr.includes('lumaOf') && SMALL_FS.bloomGatherHdr.includes('u * u'));
});

test('the light sources\' factors are 1 on a byte frame', () => {
  for (const kind of Object.keys(EMISSIVE)) {
    assert.equal(emissiveFor(kind, false), 1);
    assert.equal(emissiveFor(kind, true), inGamma(EMISSIVE[kind]));
    assert.ok(emissiveFor(kind, true) >= 1);
  }
});

test('bloom on a float frame runs on linear light in half-float copies; on a byte frame it is the pass it was', () => {
  const run = (mode) => {
    const s = standIn(), dev = { gl: s.gl, generation: 1, zMode: 'float', colorMode: mode, canvas: {} }, X = new GpuPost(dev), F = new GpuFrame(s.gl, 'float', mode);
    F.size(320, 180); F.deferred = true; F.where = 'gpu';
    s.calls.length = 0;
    X.bloom(F, bloomOptions(2, 1));
    return storage(s.calls);
  };
  assert.ok(run('hdr').every((f) => f === 30), 'RGBA16F copies');
  assert.ok(run('ldr').every((f) => f === 31), 'the byte frame\'s RGBA32F copies, as before');
  assert.ok(SMALL_FS.bloomGatherHdr && FRAME_FS.bloomUpHdr);
});

test('the frame\'s end: a float frame ends into a byte one after bloom, and FXAA, sharpening, the motion blur and the palette run on bytes', () => {
  const src = fs.readFileSync(new URL('../src/flight/render-post.js', import.meta.url), 'utf8');
  const tail = src.slice(src.indexOf('  gpuTail('), src.indexOf('  /** Whether the card can draw Continuum'));
  const at = (t) => { const i = tail.indexOf(t); assert.ok(i >= 0, t); return i; };
  assert.ok(at('X.downsample(') < at('X.bloom(') && at('X.bloom(') < at('X.boundary(') && at('X.boundary(') < at('X.fxaa(') && at('X.fxaa(') < at('X.sharpen(') && at('X.motionBlur(') < at('C.quant(') && at('C.quant(') < at('C.present('));
  assert.ok(tail.includes('if (tu && !hdr && !cover) C.tone'), 'the byte frame\'s tone pass stays where it was'); // (edited 2026-12-26: a frame with a cover, the walk's interior, has its tone before the cover is laid: render-post.js coverEnd)
});

test('the boundary writes a byte frame of the float one\'s size, once', () => {
  const s = standIn(), dev = { gl: s.gl, generation: 1, zMode: 'float', colorMode: 'hdr', canvas: {} }, X = new GpuPost(dev), F = new GpuFrame(s.gl, 'float', 'hdr');
  F.size(320, 180); F.where = 'gpu';
  const L = X.boundary(F, [1, 0.08, 0, 0], true);
  assert.equal(L.colorMode, 'ldr'); assert.equal(L.w, 320); assert.equal(L.h, 180);
  assert.equal(X.boundary(F, null, false), L, 'kept');
});
