// The handoff's crossfade (src/flight/handoff-fade.js, docs/approach-snaps/handoff-fade/): the band's share, the dither every pass of the near world shares with the ball, the band's ball, and a map
// world's ball coast where the game's sea is. The pictures and the before/after numbers: node tools/approach-snaps.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solScene, offCenter } from '../tools/render-hash.mjs';
import { handoffKm, handoffK, coastSharp, HANDOFF_FADE, handoffFadeWanted, bayer4, ballPixel, HANDOFF_GLSL, maskRead, maskShare } from '../src/flight/handoff-fade.js';
import { handoffAlt, packOcean, OH, OCEAN_FLOATS } from '../src/flight/gpu-ocean.js';
import { packRun, RUN_FLOATS } from '../src/flight/gpu-worlds.js';
import { groundFS } from '../src/flight/gpu-ground-glsl.js';
import { SEA_FS_MESH, SEA_FS_FAR, SEA_FS_SKY, SEA_FS_TOP, SEA_FS_STORM, SEA_FS_NODES } from '../src/flight/gpu-sea-glsl.js';
import { SEA_FS_CLOUD3D } from '../src/flight/gpu-cloud3d-glsl.js';
import { SEA_FS_CLOUDL_UP, SEA_FS_CLOUDL } from '../src/flight/gpu-cloud-layers-glsl.js';
import { LAKES_FS } from '../src/flight/gpu-lakes-glsl.js';
import { OCEAN_FS } from '../src/flight/gpu-ocean-glsl.js';
import { WORLDS_FS } from '../src/flight/gpu-worlds-glsl.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { setGpuGroundForTest } from '../src/flight/gpu-ground-draw.js';
import { wetAt, v3 } from '../src/flight/world3d.js';
import { seaMaskOf } from '../src/flight/sea.js';
import { TEX_W, TEX_H } from '../src/render/celestial.js';
import { standOf } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';

const { scene, sky } = solScene();

test('the band: none of the near world at and over the handoff, all of it at half its height and under, smooth and rising between; the flag gives the old switch', () => {
  for (const R of [6371, 3390, 1200, 800]) {
    const H = handoffKm(R);
    assert.equal(H, handoffAlt(R), 'the handoff is gpu-ocean.js\'s');
    assert.equal(handoffK(H, R), 0); assert.equal(handoffK(H * 1.5, R), 0); assert.equal(handoffK(5e4, R), 0);
    assert.equal(handoffK(H * HANDOFF_FADE.LO, R), 1); assert.equal(handoffK(H * 0.2, R), 1); assert.equal(handoffK(0, R), 1);
    let last = 0;
    for (let i = 0; i <= 60; i++) { const k = handoffK(H * (1 - (i / 60) * (1 - HANDOFF_FADE.LO)), R); assert.ok(k >= last - 1e-12 && k >= 0 && k <= 1); last = k; }
    // (each 4% step of the approach moves it a little: the step that was the whole switch is spread over the band)
    for (let km = H; km > H * HANDOFF_FADE.LO; km *= 0.96) assert.ok(handoffK(km * 0.96, R) - handoffK(km, R) < 0.15, `${km} km`);
    assert.equal(handoffK(H * 0.7, R, false), 1, '?handfade=0: the near world whole under the handoff, as before');
  }
  assert.equal(handoffFadeWanted(''), true); assert.equal(handoffFadeWanted('?x=1&handfade=0'), false);
});

test('the coast: smooth over the handoff, leaning toward the texel boxes through the band as the mesh\'s own coast sharpens, a third of the way and a bit at its foot', () => {
  const R = 6371, H = handoffKm(R);
  assert.equal(coastSharp(H, R), 0); assert.equal(coastSharp(H * 4, R), 0);
  assert.equal(coastSharp(H * HANDOFF_FADE.LO, R), HANDOFF_FADE.SHARP); assert.equal(coastSharp(H * 0.2, R), HANDOFF_FADE.SHARP);
  assert.ok(HANDOFF_FADE.SHARP > 0 && HANDOFF_FADE.SHARP < 1);
  let last = 0;
  for (let km = H; km >= H * HANDOFF_FADE.LO; km *= 0.97) { const s = coastSharp(km, R); assert.ok(s >= last - 1e-12); last = s; }
});

test('the dither: sixteen levels, nested (a pixel the near world has taken stays its own as it grows), the ball\'s share as asked', () => {
  const lv = new Set();
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) lv.add(bayer4(x, y));
  assert.equal(lv.size, 16);
  assert.equal(bayer4(1, 2), bayer4(5, 6), 'a 4 x 4 tile');
  for (let i = 0; i <= 16; i++) {
    const k = i / 16 - 0.01;
    let ball = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { if (ballPixel(x, y, k)) ball++; if (!ballPixel(x, y, k)) assert.ok(!ballPixel(x, y, k + 0.05), 'nested'); }
    assert.equal(ball, 16 - i, `k ${k}`);
  }
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { assert.equal(ballPixel(x, y, 1), false); assert.equal(ballPixel(x, y, 0), true); }
});

test('the shaders\' threshold is the JS one, and the unified terrain\'s', () => {
  const tab = (src) => /float\[16\]\(([^)]*)\)/.exec(src)[1].split(',').map(Number);
  const js = []; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) js.push(bayer4(x, y) * 16 - 0.5);
  assert.deepEqual(tab(HANDOFF_GLSL), js);
  assert.deepEqual(tab(readFileSync(new URL('../src/flight/gpu-terrain-glsl.js', import.meta.url), 'utf8')), js);
  assert.match(HANDOFF_GLSL, /uniform float uHandOut;/, 'the ball\'s share as the uniform: one left unset (0) leaves every pixel to the near world');
});

test('every pass of the near world that writes the frame leaves the ball\'s pixels alone, before it writes anything; the ball\'s own passes and the off-frame ones do not', () => {
  const drop = /if \(hoBall\(ivec2\(gl_FragCoord\.xy\)\)\) discard;|if \(hoBall\(P\)\) discard;|if \(hoBall\(P\)\) return;/;
  const passes = { 'ground rings': groundFS(false), 'ground rings (effects)': groundFS(true), 'sea mesh': SEA_FS_MESH, 'far sea': SEA_FS_FAR, 'sheet from under': SEA_FS_SKY, 'sheet from above': SEA_FS_TOP, storm: SEA_FS_STORM, 'cloud volume': SEA_FS_CLOUD3D, 'cloud layers upsample': SEA_FS_CLOUDL_UP, lakes: LAKES_FS };
  for (const [name, src] of Object.entries(passes)) {
    assert.match(src, /uniform float uHandOut;/, name);
    const m = src.slice(src.lastIndexOf('void main() {'));
    assert.match(m, drop, `${name}: drops the ball's pixels`);
    const at = m.search(drop), w = m.search(/oColor\s*=|oDepth\s*=|gl_FragDepth\s*=/);
    if (name !== 'lakes') assert.ok(w < 0 || at < w, `${name}: before it writes`); // (the lakes' pass copies the frame first, then leaves the ball's pixels as copied)
  }
  for (const [name, src] of Object.entries({ nodes: SEA_FS_NODES, 'cloud layers (half size)': SEA_FS_CLOUDL, 'the ball (ocean)': OCEAN_FS, 'the ball (worlds)': WORLDS_FS })) assert.doesNotMatch(src.slice(src.lastIndexOf('void main() {')), /hoBall/, name);
});

/** A camera alt km over Earth's sunward side, looking along the ground a little down. */
function overEarth(alt) {
  const b = scene.byId.earth, up = v3.norm(v3.add(v3.norm(v3.mul(b.c, -1)), [0, 0.3, 0.2])), p = v3.add(b.c, v3.mul(up, b.R + alt));
  const east = v3.norm(v3.cross([0, 0, 1], up)), f = v3.norm(v3.add(east, v3.mul(up, -0.5)));
  return { p, ...ortho(f, up) };
}

test('the band\'s ball: drawn at the radius it had over the handoff, its depth on the lowest the ground goes, in both balls\' blocks; none outside the band', () => {
  const r = new SpaceRenderer(), b = scene.byId.earth, cam = overEarth(220), o = { scene, sky, cam, t: 12.5, orbits: false };
  const view = { W: r.R.w, H: r.R.h, FOCAL: r.R.focal, cam };
  const S = r.sphereSetup(b, o, false, null), M = r.sphereSetup(b, o, true, null);
  S.meshed = true; S.zR = M.rad / S.rad;
  assert.ok(S.zR < 1 && S.zR > 0.99, `${S.zR}`);
  assert.ok(Math.abs(M.rad - (b.R - standOf(b) * 1.15)) < 1e-9);
  const blk = packOcean({ S, box: [0, 0, view.W - 1, view.H - 1] }, view, new Float64Array(OCEAN_FLOATS));
  assert.ok(Math.abs(blk[OH.T0 * 4 + 3] - S.zR) < 1e-12, 'T0.w: the depth sphere');
  assert.equal(blk[OH.GEO * 4], b.R, 'drawn at R');
  delete S.zR;
  assert.equal(packOcean({ S, box: [0, 0, 1, 1] }, view, new Float64Array(OCEAN_FLOATS))[OH.T0 * 4 + 3], 0, 'none outside the band');
  // (the worlds' run: a planet's [11].w)
  const mars = scene.byId.mars, Sm = r.sphereSetup(mars, { ...o, cam: offCenter(scene, 'mars', 1.2, 40) }, false, null);
  Sm.zR = 0.995;
  const run = { entries: [{ kind: 2, S: Sm, box: [0, 0, 10, 10] }] }, out = packRun(run, view, [0], new Float64Array(RUN_FLOATS));
  assert.equal(out[4 + 11 * 4 + 3], 0.995);
});

test('the renderer asks for the band only where the near world is the card\'s in the one GPU frame, and not on the unified surface', () => {
  const b = scene.byId.earth, near = { body: b, alt: 220 }, o = { post: { gpu: true, ground: true } };
  setGpuGroundForTest({ drawGround: () => false });
  try {
    const k = handoffK(220, b.R);
    assert.ok(k > 0 && k < 1);
    assert.equal(GraphicsRenderer.prototype.handFor.call({ F: {}, terr: null }, near, o), k);
    assert.equal(GraphicsRenderer.prototype.handFor.call({ F: null, terr: null }, near, o), 1, 'no card frame: the old switch');
    assert.equal(GraphicsRenderer.prototype.handFor.call({ F: {}, terr: { body: b } }, near, o), 1, 'the unified surface fades by itself');
    assert.equal(GraphicsRenderer.prototype.handFor.call({ F: {}, terr: null }, near, { post: { gpu: true, ground: false } }), 1, 'the processor\'s ground');
    assert.equal(GraphicsRenderer.prototype.handFor.call({ F: {}, terr: null }, null, o), 1);
  } finally { setGpuGroundForTest(undefined); }
});

test('a map world of version 1 (Earth): the ball reads its mask half a texel west, so its coast is wetAt\'s once sharp (to the sample) and nearer it smooth than the old read; other worlds read as before', () => {
  const E = scene.byId.earth, Mk = seaMaskOf(E), [e1, e2, ax] = E.basis, H = handoffKm(E.R);
  assert.deepEqual(maskRead(true, 5000, E.R), { off: 0.5, sharp: 0 }, 'from orbit: the place moved, the contour as smooth as it was');
  assert.equal(maskRead(true, H * HANDOFF_FADE.LO, E.R).sharp, HANDOFF_FADE.SHARP);
  assert.deepEqual(maskRead(false, 250, E.R), { off: 0, sharp: 0 });
  assert.deepEqual(maskRead(true, 250, E.R, false), { off: 0, sharp: 0 }, '?handcoast=0');
  let n = 0, boxes = 0, smooth = 0, old = 0, s = 12345;
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let k = 0; k < 60000; k++) {
    const z = rnd() * 2 - 1, ph = rnd() * 2 * Math.PI, rr = Math.sqrt(1 - z * z), q = [rr * Math.cos(ph), rr * Math.sin(ph), z];
    const d = [0, 1, 2].map((i) => q[0] * e1[i] + q[1] * e2[i] + q[2] * ax[i]);
    let fu = (Math.atan2(q[1], q[0]) / (2 * Math.PI)) * TEX_W; if (fu < 0) fu += TEX_W;
    const fv = Math.min(TEX_H - 1.001, Math.max(0, (Math.asin(q[2]) / Math.PI + 0.5) * (TEX_H - 1)));
    const o0 = maskShare(Mk, TEX_W, TEX_H, fu, fv, 0, 0);
    if (!(o0 > 0.02 && o0 < 0.98)) continue; // (near a coast)
    n++;
    const w = wetAt(E, d);
    if ((maskShare(Mk, TEX_W, TEX_H, fu, fv, 0.5, 1, 0.001) > 0.5) === w) boxes++;
    if ((maskShare(Mk, TEX_W, TEX_H, fu, fv, 0.5, 0) > 0.5) === w) smooth++;
    if ((o0 > 0.5) === w) old++;
  }
  assert.ok(n > 1500, `${n} samples`);
  assert.equal(boxes, n, `the boxes are wetAt's at every coastal sample (${boxes} of ${n})`);
  assert.ok(smooth / n > 0.9 && old / n < 0.85, `the smooth read half a texel west agrees far more often than the old one (${(smooth / n).toFixed(3)} against ${(old / n).toFixed(3)})`);
  // (off 0, sharp 0: wetFrac's own bilinear, the read every other world keeps)
  assert.equal(maskShare(Mk, TEX_W, TEX_H, 100.25, 50.75, 0, 0), (Mk[50 * TEX_W + 100] * 0.75 + Mk[50 * TEX_W + 101] * 0.25) * 0.25 + (Mk[51 * TEX_W + 100] * 0.75 + Mk[51 * TEX_W + 101] * 0.25) * 0.75);
});
