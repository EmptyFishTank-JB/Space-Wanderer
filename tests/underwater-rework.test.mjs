// The oceans rework, under the water (src/flight/gpu-under.js underwaterView and planUnder's particles and lamps, gpu-under-glsl.js; render-post.js; docs/oceans/rework/README.md): the waterline from the
// waves where they are now (for the camera, the rain and the navigation's HUD), the light left at a depth (red first, then nothing past the black depth), the lamps in the camera's axes, the particles on
// the world's own lattice, what stands in the water lit by its depth's light.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, atLatLon, v3, wetAt, bedDepthM } from '../src/flight/world3d.js';
import { seaSample } from '../src/flight/sea.js';
import { planUnder, underwaterView, waterOf, blackDepthM, UH, UNDER_FLOATS, UNDER_LAMPS, PART_CELL, PART_WRAP } from '../src/flight/gpu-under.js';
import { UNDER_FS } from '../src/flight/gpu-under-glsl.js';

const earth = () => { const sc = systemScene(MW1_SEED, 'mw1:-1.-7.3.2', data.space, 0); return sc.byId.p4; };
function spot(body) {
  for (let k = 0; k < 2000; k++) {
    const n = atLatLon(body, 0.31 + (k % 7) * 0.05, 0.7 + k * 0.013);
    if (!wetAt(body, n) || !((bedDepthM(body, n) ?? 0) > 60)) continue;
    const f = v3.norm(v3.cross(n, [0, 1, 0])), r = v3.cross(f, n), u = v3.cross(r, f);
    return { n, f, r, u };
  }
  throw new Error('no deep water');
}

test('the waterline from the waves: an eye between a trough and the mean sea is in the air, one between the mean and a crest is under it', () => {
  const body = earth(), S = spot(body);
  let crest = null, trough = null;
  for (let mt = 1000; mt < 1400 && !(crest && trough); mt += 0.5) {
    const h = seaSample(body, S.n, mt, {}).h;
    if (!crest && h > 0.35) crest = { mt, h };
    if (!trough && h < -0.35) trough = { mt, h };
  }
  assert.ok(crest && trough);
  const at = (hM) => v3.mul(S.n, body.R + hM / 1000);
  // (the eye 0.2 m over the mean sea, under a crest: in the water; 0.2 m under the mean, over a trough: in the air)
  const a = underwaterView(body, at(0.2), crest.mt), b = underwaterView(body, at(-0.2), trough.mt);
  assert.equal(a.under, true); assert.ok(Math.abs(a.depthM - (crest.h - 0.2)) < 1e-5 && Math.abs(a.surfaceM - crest.h) < 1e-9); // (the place in km: micrometers of rounding)
  assert.equal(b.under, false); assert.ok(b.depthM < 0 && Math.abs(b.meanDepthM - 0.2) < 1e-9);
  // (far over the sea: no wave is sampled, and it is air)
  const c = underwaterView(body, at(500), crest.mt);
  assert.equal(c.under, false); assert.equal(c.surfaceM, 0);
  assert.equal(underwaterView({ seas: false }, at(0), 0), null);
});

test('the light at a depth: red goes first, then green, blue last; none past the black depth; the visibility from the beam\'s attenuation', () => {
  const body = earth(), S = spot(body), mt = 1000;
  const at = (D) => { const h = seaSample(body, S.n, mt, {}).h; return underwaterView(body, v3.mul(S.n, body.R + (h - D) / 1000), mt); };
  const v10 = at(10), v80 = at(80);
  assert.ok(v10.light[0] < v10.light[1] && v10.light[1] < v10.light[2], `red first at 10 m: ${v10.light.map((x) => x.toFixed(3))}`);
  assert.ok(v10.light[0] < 0.12 && v10.light[2] > 0.7);
  assert.ok(v80.light[2] < v10.light[2] && !v80.dark);
  const W = waterOf(body), black = blackDepthM(W.kd);
  assert.ok(Math.abs(v10.blackDepthM - black) < 1e-9 && black > 200 && black < 600);
  const deep = at(black + 5);
  assert.equal(deep.dark, true); assert.deepEqual(deep.light, [0, 0, 0]);
  assert.ok(Math.abs(v10.visibilityM - 4 / W.kc[1]) < 1e-9 && v10.visibilityM > 40 && v10.visibilityM < 200);
});

test('the pass\'s block: the particles\' lattice from the eye\'s body-fixed meters, wrapped by whole cells; the lamps in the camera\'s axes; nothing for none', () => {
  const body = earth(), S = spot(body), mt = 1000, h = seaSample(body, S.n, mt, {}).h;
  assert.ok(Number.isInteger(PART_WRAP / PART_CELL), 'the wrap a whole number of cells: no jump');
  const eyeB = v3.mul(S.n, body.R + (h - 20) / 1000), eyeM = eyeB.map((x) => x * 1000);
  const c = { body, eyeB, fB: S.f, rB: S.r, uB: S.u, Lb: v3.norm([0.3, 0.8, 0.2]), skyC: [90, 130, 200], atmo: 1, t: 0, mt, eyeM,
    lamps: [{ p: v3.mul(S.r, 1.5), d: S.f, range: 70, cone: 0.4, k: 1.6 }] };
  const out = new Float32Array(UNDER_FLOATS), P = planUnder(c, { W: 320, H: 180, focal: 250 }, out);
  assert.ok(P && P.depth > 19 && P.lamps === 1);
  const g = (j, k) => out[j * 4 + k];
  for (let k = 0; k < 3; k++) { const w = ((eyeM[k] % PART_WRAP) + PART_WRAP) % PART_WRAP; assert.ok(Math.abs(g(UH.PEYE, k) - w) < 1e-2); }
  assert.equal(g(UH.PEYE, 3), 1);
  // (the lamp 1.5 m to the right, pointing forward: in the camera's axes (forward, right, up))
  assert.ok(Math.abs(g(UH.LAMP, 0)) < 1e-6 && Math.abs(g(UH.LAMP, 1) - 1.5) < 1e-6 && Math.abs(g(UH.LAMP, 2)) < 1e-6 && g(UH.LAMP, 3) === 70);
  assert.ok(Math.abs(g(UH.LAMP + 1, 0) - 1) < 1e-6 && Math.abs(g(UH.LAMP + 1, 3) - Math.cos(0.4)) < 1e-6);
  assert.ok(Math.abs(g(UH.LAMP + 2, 3) - 1.6) < 1e-6 && g(UH.LAMP + 3 * (UNDER_LAMPS - 1) + 2, 3) === 0, 'the second lamp off');
  const P0 = planUnder({ ...c, lamps: null }, { W: 320, H: 180, focal: 250 }, out);
  assert.equal(P0.lamps, 0); assert.equal(g(UH.LAMP + 2, 3), 0);
});

test('the shader: what stands in the water lit by its depth\'s light and the lamps, the beams, the particles; the rain\'s under by the waves', () => {
  assert.ok(UNDER_FS.includes('bc *= exp(-KD * dG) * smoothstep(dBlack, dBlack * 0.8, dG)'), 'red first on a hull or the floor, nothing past the black depth');
  assert.ok(UNDER_FS.includes('vec3 lampAt(int i, vec3 q, vec3 n, out float dl)') && UNDER_FS.includes('exp(-KC * dl)'), 'a lamp goes blue-green with its range');
  assert.ok(UNDER_FS.includes('vec4 pHash(vec3 c)') && UNDER_FS.includes('mod(c, P_WRAPN)'), 'the particles\' lattice wraps with the eye\'s place');
  assert.ok(UNDER_FS.includes(`#define UH_LAMP ${UH.LAMP}`) && UNDER_FS.includes(`uniform vec4 uU[${UH.N}]`));
  const rp = fs.readFileSync(new URL('../src/flight/render-post.js', import.meta.url), 'utf8');
  assert.ok(rp.includes('underwaterView(body, eyeB, mt)?.under'), 'no rain falls under the waves, by the waves');
  assert.ok(rp.includes('lamps: underLampsB(o.underLamps, body)'), 'a frame\'s lamps reach the pass');
});
