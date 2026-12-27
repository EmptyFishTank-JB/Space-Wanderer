// Stage 3's crater decals (crater-decals.js, gpu-terrain-decal-glsl.js): the craters a frame shows, picked by how big they look from the world's own list (version 3 and up), packed from the eye,
// faded by the world's air, off with ?craterdecals=0; color and normal only (no height: the terrain's heights are untouched).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, relief } from '../src/flight/world3d.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { impactsOf } from '../src/flight/terrain3.js';
import { dirAtBody } from '../src/flight/dry-regions.js';
import * as D from '../src/flight/crater-decals.js';
import { DECAL_LIB } from '../src/flight/gpu-terrain-decal-glsl.js';
import { TERRAIN_FS } from '../src/flight/gpu-terrain-glsl.js';

const moon = () => { setDefaultVersion(3); const sc = systemScene(MW1_SEED, 'real:sol', data.space, 0); setDefaultVersion(null); return sc.byId.luna; };

test('the decals a frame shows: the biggest-looking first, none under a few pixels, at most 64, the same for the same eye', () => {
  const b = moon(), imp = impactsOf(b), n = dirAtBody(b, (-9 * Math.PI) / 180, (15.5 * Math.PI) / 180), Rm = b.R * 1000;
  for (const altM of [3, 300, 3000, 60000]) {
    const eye = n.map((x) => x * (Rm + relief(b, n) * 1000 + altM)), a = D.pickDecals(imp, eye, altM, 277), c = D.pickDecals(imp, eye, altM, 277);
    assert.ok(a.length > 3, `${a.length} decals from ${altM} m`);
    assert.ok(a.length <= D.MAX_DECALS);
    assert.deepEqual(a.map((x) => x.F.seed), c.map((x) => x.F.seed));
    for (let i = 1; i < a.length; i++) assert.ok(a[i].px <= a[i - 1].px);
    for (const x of a) assert.ok(x.px >= D.DECAL_MIN_PX);
    const buf = new Float32Array(D.MAX_DECALS * D.DECAL_TEXELS * 4), k = D.packDecals(a, eye, buf);
    assert.equal(k, a.length);
    const F = a[0].F;
    assert.ok(Math.abs(buf[0] - (F.c[0] - eye[0])) < Math.max(1e-3, Math.abs(F.c[0] - eye[0]) * 1e-6) && Math.abs(buf[3] - F.R) < F.R * 1e-6);
    assert.ok(buf[16] >= 0 && buf[16] < 1 && buf[17] >= 0, 'the rays\' share and reach apart');
  }
});

test('the air fades them, the page can turn them off, and they only shade (no height)', () => {
  assert.equal(D.decalStrength(0), 1); assert.ok(D.decalStrength(0.3) > 0.4 && D.decalStrength(0.3) < 0.6); assert.equal(D.decalStrength(0.8), 0);
  assert.ok(D.decalsOff('?terrain=unified&craterdecals=0')); assert.ok(!D.decalsOff('?terrain=unified'));
  assert.match(TERRAIN_FS, /craterDecals\(c, nP, vPW, foot, n16, n64\)/);
  assert.ok(!/gl_Position|uH\b|height/i.test(DECAL_LIB.replace(/\/\/.*$/gm, '')), 'the decals\' GLSL writes no height');
});
