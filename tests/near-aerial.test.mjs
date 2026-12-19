// The near mesh's aerial perspective, the ball's own (aerial-glsl.js, gpu-ground-glsl.js, gpu-ocean-glsl.js), as far as Node can see it: that the ball and the mesh read one piece of GLSL, the
// haze's numbers in JS (the twin) and what they must do (the mesh's column is the ball's from high up and fades as the eye comes down; a world with no haze of its own gets none), the block's
// layout, the gate (?nearair=0), and that the old look is still there to be asked for. The pictures and the numbers at the handoff: tools/near-handoff.mjs (docs/worlds/near/handoff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { AERIAL_GLSL, AIR_HZ, hazeFloorJS, hazeTauJS, hazeToJS, ballHaze } from '../src/flight/aerial-glsl.js';
import { OCEAN_LIB } from '../src/flight/gpu-ocean-glsl.js';
import { GROUND_VS, GROUND_FS, groundFS, groundVS } from '../src/flight/gpu-ground-glsl.js';
import { SH, GROUND_FLOATS, GROUND_VEC4, packGround, grainMean } from '../src/flight/gpu-ground.js';
import { gpuAerialWanted } from '../src/render/gpu/context.js';

const BETA = 3.912 / 25000; // (an air whose haze is 98% at 25 km: sea-draw.js hazeBeta)

test('the ball and the mesh read the same haze: one chunk of GLSL, in both', () => {
  for (const name of ['skyLight', 'hazeSky', 'hazeOver', 'hazeTau', 'hazeTo', 'hazeFloor']) assert.ok(AERIAL_GLSL.includes(` ${name}(`), `${name} is in the chunk`);
  assert.ok(OCEAN_LIB.includes(AERIAL_GLSL), 'the ball (and the near sea, which reads the same library) has it whole');
  for (const src of [GROUND_VS, GROUND_FS, groundVS(true), groundFS(true)]) assert.ok(src.includes(AERIAL_GLSL), 'the mesh has it whole');
  // (and neither keeps a second copy of the sky's light or of the ball's haze)
  assert.equal(OCEAN_LIB.split('vec3 skyLight(').length, 2); assert.equal(OCEAN_LIB.split('vec4 hazeOver(').length, 2);
  assert.ok(GROUND_FS.includes('hazeTo(') && GROUND_FS.includes('hazeSky('));
});

test('from high up the mesh\'s column is the ball\'s: beta * HZ / mu, at any angle and over any ground', () => {
  for (const mu of [0.3, 0.5, 0.8, 1]) {
    const d = 400000 / mu, k = hazeToJS(BETA, d, mu, hazeFloorJS(900, 300000), 300000); // (land 900 m up seen from 300 km: the ball takes it as at the sea's level)
    assert.ok(Math.abs(k - (BETA * AIR_HZ) / mu) < 1e-9, `mu ${mu}: ${k}`);
    assert.ok(Math.abs(1 - Math.exp(-k) - ballHaze(BETA, mu)) < 1e-12);
  }
});

test('and the haze fades as the eye comes down: less air between, none at the ground, the land\'s own height counted once the eye is in the air\'s reach', () => {
  let last = Infinity;
  for (const z of [300000, 100000, 30000, 10000, 3000, 1000, 300, 100, 10]) {
    const k = hazeToJS(BETA, z / 0.6, 0.6, 0, z);
    assert.ok(k <= last + 1e-12, `${z} m: ${k}`); last = k;
  }
  assert.ok(hazeToJS(BETA, 10 / 0.6, 0.6, 0, 10) < 0.01 * hazeToJS(BETA, 1e6, 0.6, 0, 300000));
  // (along the ground: beta times the distance, the flat path's)
  assert.ok(Math.abs(hazeToJS(BETA, 5000, 0.02, 0, 0) - BETA * 5000) < 1e-9);
  assert.equal(hazeFloorJS(900, 300000), 0); assert.equal(hazeFloorJS(900, 900 + 5000), 900);
  assert.ok(hazeTauJS(BETA, 10000, 2000, 2010) > hazeTauJS(BETA, 10000, 6000, 6010)); // (higher air is thinner)
  // (a world whose ball has no haze of its own: nothing)
  assert.equal(hazeToJS(0, 1e5, 0.5, 0, 300000), 0);
});

test('the block carries the ball\'s numbers, and a world without them gets none', () => {
  const base = { body: { b: { type: 'earth_like' }, basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, eyeB: [0, 0, 0], fB: [0, 0, 1], rB: [1, 0, 0], uB: [0, 1, 0], Lb: [0, 0, 1], landC: [1, 2, 3], hor: 100, lamps: [] };
  const aer = { beta: BETA, skyC: [60, 120, 200], skyA: 0.8, atmo: 0.8, limb: [90, 140, 255], rimC: [70, 130, 255], zE: 295000, zG: 120 };
  const g = (B, j, k) => B[j * 4 + k], view = { W: 320, H: 180, focal: 222, fx: 12 };
  const B = packGround({ ...base, aer }, view, { slots: [] }, new Float64Array(GROUND_FLOATS));
  assert.deepEqual([0, 1, 2, 3].map((k) => g(B, SH.AER0, k)), [BETA, 0.8, 295000, 120]);
  assert.deepEqual([0, 1, 2, 3].map((k) => g(B, SH.AER1, k)), [60, 120, 200, 0.8]);
  assert.deepEqual([0, 1, 2, 3].map((k) => g(B, SH.AER2, k)), [90, 140, 255, 1]);
  assert.deepEqual([0, 1, 2].map((k) => g(B, SH.AER3, k)), [70, 130, 255]);
  assert.equal(g(B, SH.AER3, 3), grainMean(base.body));
  const N = packGround(base, view, { slots: [] }, new Float64Array(GROUND_FLOATS));
  assert.deepEqual([SH.AER0, SH.AER1, SH.AER2].flatMap((j) => [0, 1, 2, 3].map((k) => g(N, j, k))), new Array(12).fill(0));
  assert.equal(GROUND_FLOATS, GROUND_VEC4 * 4);
  for (const src of [GROUND_FS, groundVS(true)]) for (const m of src.matchAll(/\bSH_AER[0-3]\b/g)) assert.ok(src.includes(`#define ${m[0]} `));
});

test('the grain keeps the ground\'s mean: its textures darken it by a tenth or so, and the card\'s crisp look takes that back out', () => {
  const m = grainMean({ b: { type: 'earth_like' } });
  assert.ok(m > 0.8 && m < 0.97, `${m}`);
  assert.ok(GROUND_FS.includes('uG[SH_AER3].w'));
});

test('?nearair=0 gives the mesh\'s own haze and light back (the handoff pictures\' "before")', () => {
  assert.equal(gpuAerialWanted(''), true);
  assert.equal(gpuAerialWanted('?gpuground=1&nearlook=1'), true);
  assert.equal(gpuAerialWanted('?nearair=0'), false);
  assert.equal(gpuAerialWanted('?gpuground=1&nearair=0'), false);
});
