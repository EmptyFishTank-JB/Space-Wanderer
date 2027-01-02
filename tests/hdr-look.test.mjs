// The float frame's look, phases 2 to 4 (src/render/hdr-look.js, docs/float-frame/README.md): the eye's target and pace and their shader twins, its meter, the glare's options
// and its chain of small passes on a stand-in card, the light sources' factors, and that a byte frame (the fallback) runs none of it. The pictures: tools/hdr-look-shots.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EYE, eyeTarget, eyeStep, eyeMeter, eyeWeight, glareOptions, glareWeights, HDR_LOOK } from '../src/render/hdr-look.js';
import { GpuPost, SMALL_FS } from '../src/render/gpu/post-gl.js';
import { GpuFrame } from '../src/render/gpu/frame.js';
import { EMISSIVE, EMISSIVE_P1, emissiveFor, inGamma } from '../src/render/emissive.js';

/** A stand-in card (tests/float-frame.test.mjs's): every call recorded. */
function standIn() {
  const calls = [], consts = { NO_ERROR: 0, RGBA8: 1, RGBA16F: 30, RGBA32F: 31, R32F: 7, DEPTH_COMPONENT32F: 2, COLOR_ATTACHMENT0: 10, COLOR_ATTACHMENT1: 11, NONE: 0, FRAMEBUFFER_COMPLETE: 5, FRAMEBUFFER: 3, TEXTURE0: 100, UNSIGNED_BYTE: 21, FLOAT: 22 };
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
const card = (mode) => {
  const s = standIn(), X = new GpuPost({ gl: s.gl, generation: 1, zMode: 'float', colorMode: mode, canvas: {} }), F = new GpuFrame(s.gl, 'float', mode);
  F.size(320, 180); F.deferred = true; F.where = 'gpu';
  s.calls.length = 0;
  return { s, X, F, draws: () => s.calls.filter(([n]) => n === 'drawArrays').length };
};

test('the eye\'s target: 1 in its dead band, stopped down for a bright view, opened a little in the dark, never past its bounds, and 1 where little is lit', () => {
  for (const L of [EYE.lo, 0.05, 0.1, 0.166, EYE.hi]) assert.equal(eyeTarget(L, 1), 1, `L ${L}`);
  assert.ok(eyeTarget(0.3, 1) < 1 && eyeTarget(0.3, 1) > EYE.min);
  assert.ok(eyeTarget(0.015, 1) > 1 && eyeTarget(0.015, 1) <= EYE.max);
  assert.equal(eyeTarget(100, 1), EYE.min); assert.equal(eyeTarget(1e-5, 1), EYE.max);
  assert.equal(eyeTarget(5, 0), 1, 'nothing lit (black space): left alone');
  assert.ok(Math.abs(eyeTarget(5, 0.2) - 1) < Math.abs(eyeTarget(5, 1) - 1), 'little lit: drawn toward 1');
  let last = 2;
  for (let L = 0.25; L < 10; L *= 1.3) { const t = eyeTarget(L, 1); assert.ok(t <= last); last = t; }
});

test('the eye\'s pace: snapped with nothing held or after a gap, quicker to a bright view than to the dark, and settles on its target', () => {
  assert.equal(eyeStep(0, 0.7, 0.016), 0.7); assert.equal(eyeStep(NaN, 0.7, 0.016), 0.7); assert.equal(eyeStep(1, 0.7, EYE.gap + 0.1), 0.7);
  assert.equal(eyeStep(1, 0.7, 0), 1, 'a still clock holds it');
  const down = Math.log(eyeStep(1, 0.5, 0.25)) / Math.log(0.5), up = Math.log(eyeStep(1, 2, 0.25)) / Math.log(2);
  assert.ok(down > up * 2, 'stopping down is the quicker');
  let e = 1.16;
  for (let i = 0; i < 240; i++) e = eyeStep(e, 0.8, 1 / 60);
  assert.ok(Math.abs(e - 0.8) < 1e-3);
});

test('the eye\'s shaders carry its numbers, and its meter in JS counts only lit samples, weighted toward the middle', () => {
  const A = SMALL_FS.eyeAdapt, M = SMALL_FS.eyeMeter;
  for (const v of [EYE.hi.toFixed(4), EYE.lo.toFixed(4), EYE.min.toFixed(3), EYE.max.toFixed(3), EYE.tauDown.toFixed(3), EYE.tauUp.toFixed(3), EYE.coverLo.toFixed(3), EYE.coverHi.toFixed(3)]) assert.ok(A.includes(v), v);
  assert.ok(M.includes(`NS = ${EYE.samples}`) && M.includes(String(EYE.lit)));
  const w = 64, h = 36, flat = new Float32Array(w * h * 3).fill(0.1), m = eyeMeter(flat, w, h);
  assert.ok(Math.abs(m.L - 0.1) < 1e-6 && Math.abs(m.cover - 1) < 1e-9); // (the picture is float32: 0.1 is 0.1000000015)
  const black = eyeMeter(new Float32Array(w * h * 3), w, h);
  assert.equal(black.cover, 0); assert.equal(eyeTarget(black.L, black.cover), 1);
  assert.ok(eyeWeight(0.5, 0.5) === 1 && eyeWeight(0, 0) < eyeWeight(0.3, 0.4));
});

test('the glare follows BLOOM: none when off, two levels and no cross at LOW, four levels and the cross at HIGH', () => {
  assert.equal(glareOptions(0), null);
  const lo = glareOptions(1), hi = glareOptions(2, 2);
  assert.equal(lo.levels, 2); assert.equal(lo.cross, 0);
  assert.equal(hi.levels, 4); assert.ok(hi.cross > 0 && hi.reach > 0 && hi.crossOver > 1); assert.equal(hi.scale, 2);
  assert.deepEqual(glareWeights(lo), [1, lo.fall]);
  assert.ok(SMALL_FS.glareGather.includes('uCap.y') && SMALL_FS.glareGather.includes('<= 0.6'), 'only light over white (at the eye\'s exposure) is gathered');
});

test('the glare and the eye are small passes on a float frame, nothing read back; on a byte frame neither runs', () => {
  const H = card('hdr'), eye = H.X.eye(H.F, 0.016);
  assert.ok(eye && H.draws() === 3, 'the meter, its step down and the eye'); // (edited 2026-12-31: the eye's meter is a chain to 1 x 1 now, every pixel counted: color grading round)
  const n0 = H.draws(), g = H.X.glare(H.F, glareOptions(2), eye);
  assert.equal(H.draws() - n0, 1 + 3 + 3 + 2, 'gather, three down, three up, the cross\'s gather and cross');
  assert.equal(g.tex.w, 80); assert.equal(g.tex.h, 45); assert.equal(g.cross.w, 320);
  const L = card('hdr'); L.X.glare(L.F, glareOptions(1), null);
  assert.equal(L.draws(), 3, 'LOW: gather, down, up');
  assert.ok(!H.s.calls.some(([n]) => n === 'readPixels'), 'no readback');
  const B = card('ldr');
  assert.equal(B.X.eye(B.F, 0.016), null); assert.equal(B.X.glare(B.F, glareOptions(2)), null);
  assert.equal(B.s.calls.length, 0, 'a byte frame: not one call');
  const lk = H.X.boundary(H.F, [1, 0.08, 0, 0], true, { glare: g, eye });
  assert.equal(lk.colorMode, 'ldr');
});

test('the frame\'s end: the look is taken only on the float frame, before its boundary; the byte frame\'s end is as it was', () => {
  const src = fs.readFileSync(new URL('../src/flight/render-post.js', import.meta.url), 'utf8');
  const tail = src.slice(src.indexOf('  gpuTail('), src.indexOf('  /** Whether the card can draw Continuum'));
  assert.ok(tail.includes('if (hdr) G2 = X.boundary(G2, tu, !quant, this.hdrLook(X, G2, fx, tu, P));'));
  assert.equal((tail.match(/hdrLook\(/g) || []).length, 2, 'called once (and defined once) in the tail\'s span');
  assert.ok(tail.includes('if (tu && !hdr && !cover) C.tone')); // (edited 2026-12-26: a frame with a cover, the walk's interior, has its tone before the cover is laid: render-post.js coverEnd)
});

test('the light sources: 1 on a byte frame; the star, its far point and a station\'s lamps above white on a float frame, phase 1\'s numbers with the look off', () => {
  for (const k of Object.keys(EMISSIVE)) assert.equal(emissiveFor(k, false), 1);
  assert.ok(EMISSIVE.star > 1 && EMISSIVE.point > EMISSIVE.star && EMISSIVE.station > 1);
  assert.equal(emissiveFor('star', true), inGamma(EMISSIVE.star));
  HDR_LOOK.look = false;
  try { for (const k of ['star', 'point', 'station']) assert.equal(emissiveFor(k, true), 1); assert.equal(emissiveFor('glare', true), inGamma(EMISSIVE_P1.glare)); } finally { HDR_LOOK.look = true; }
  const worlds = fs.readFileSync(new URL('../src/flight/gpu-worlds-glsl.js', import.meta.url), 'utf8');
  assert.ok(worlds.includes('if (kind == DISC_STAR) col *= uStar.x;') && worlds.includes('col = vec3(255.0 * uStar.y)'));
});
