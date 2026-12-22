// The shared CPU height sampler (terrain-sample.js heightAt = relief()) against the height math the card runs, at many points: every face, the cube's edges and corners, the world's poles, the date line
// and the settlements' flats (docs/terrain/contract.md). GLSL cannot run in Node, so the comparison is against the JS twin (gpu-terrain-ref.js: the shader line for line, reading only what the card is
// sent); tools/terrain-gpu-check.mjs runs the real shader in a browser over the same kinds of points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { heightAt } from '../src/flight/terrain-sample.js';
import { getSystem } from '../src/space/system.js';
import { mavisAt } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import { terrainParams, MAX_FLATS } from '../src/flight/gpu-terrain.js';
import { terrainAtRef } from '../src/flight/gpu-terrain-ref.js';
import { HEIGHT_LIB } from '../src/flight/gpu-terrain-glsl.js';
import { FACES, faceDir } from '../src/flight/cubesphere.js';
import { parityDirs } from '../tools/terrain-parity-dirs.mjs';

const sol = getSystem(MW1_SEED, 'real:sol', data.space), S1 = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt), S2 = systemScene(MW1_SEED, mavisAt(MW1_SEED, data.space).systemId, data.space, 0);
const worlds = [['mars', S1.byId.mars, 1], ['luna', S1.byId.luna, 1], ['tamsin', S2.byId.pw, 1], ['a dry plate world', S2.byId.p0, 1], ['an icy plate world', S2.byId.p4m1, 1], ['earth (map seas, version 2)', S1.byId.earth, 2]];

test('the card and the CPU sampler agree on every face, edge and corner, the poles, the date line and the flats', () => {
  const seen = [];
  for (const [name, body, version] of worlds) {
    body.terrainVersion = version;
    const dirs = parityDirs(body, 40);
    const js = dirs.map((d) => heightAt(body, d));
    const P = terrainParams(body);
    let worst = 0;
    dirs.forEach((d, i) => { worst = Math.max(worst, Math.abs(terrainAtRef(P, d).hKm - js[i])); });
    seen.push(`${name}: ${dirs.length} points, ${P.flats.length} flats, worst ${(worst * 1000).toExponential(2)} m`);
    assert.ok(worst < 1e-9, seen.at(-1));
    body.terrainVersion = 1;
  }
  console.log(seen.join('\n'));
});

test('a settlement\'s flat is in the card\'s heights, not only in relief()', () => {
  const body = [...S1.bodies, ...S2.bodies].find((b) => b.flats && b.flats.length && b.relief > 0 && b.type !== 'water_world');
  assert.ok(body, 'a world with a settlement');
  const P = terrainParams(body), bare = { ...P, flats: [] };
  let moved = 0;
  for (const fl of body.flats) { // (at its middle the level is the ground's own: look off it)
    const t = v3.norm(v3.cross(fl.n, Math.abs(fl.n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    for (let k = 1; k <= 8; k++) {
      const d = v3.norm(v3.add(fl.n, v3.mul(t, (fl.r * k * 0.25) / body.R))), on = terrainAtRef(P, d).hKm;
      if (Math.abs(on - terrainAtRef(bare, d).hKm) > 1e-4) moved++;
      assert.ok(Math.abs(on - heightAt(body, d)) < 1e-9);
    }
  }
  assert.ok(moved > 0, 'the flat levels the ground round its middle');
});

test('a map world\'s coast: version 2 is the card\'s contour everywhere, version 1 is as it was', () => {
  const body = S1.byId.earth, P = terrainParams(body);
  let off1 = 0, off2 = 0, n = 0;
  let s = 11; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 1500; i++, n++) {
    const z = r() * 2 - 1, a = r() * 6.2831853, q = Math.sqrt(1 - z * z), d = [q * Math.cos(a), q * Math.sin(a), z], c = terrainAtRef(P, d).hKm;
    body.terrainVersion = 1; if (Math.abs(heightAt(body, d) - c) > 1e-9) off1++;
    body.terrainVersion = 2; if (Math.abs(heightAt(body, d) - c) > 1e-9) off2++;
  }
  body.terrainVersion = 1;
  assert.equal(off2, 0);
  assert.ok(off1 > 0 && off1 < n * 0.04, `${off1} of ${n}: version 1 keeps its nearest texel`);
});

test('the shader takes the cube\'s faces and the flats as the module lays them', () => {
  const vecs = (name) => [...HEIGHT_LIB.match(new RegExp(`const vec3 ${name}\\[6\\] = vec3\\[6\\]\\((.*)\\);`))[1].matchAll(/vec3\(([^)]*)\)/g)].map((m) => m[1].split(',').map(Number));
  assert.deepEqual(vecs('FN'), FACES.map((f) => f[0]));
  assert.deepEqual(vecs('FSx'), FACES.map((f) => f[1]));
  assert.deepEqual(vecs('FTx'), FACES.map((f) => f[2]));
  assert.ok(HEIGHT_LIB.includes(`uniform vec4 uFlatN[${MAX_FLATS}]`) && HEIGHT_LIB.includes(`i < ${MAX_FLATS};`));
  // terrain.js's own faces (the plates' cube map) are the same mapping
  const d = faceDir(2, 0.3, -0.6);
  const [n, a, b] = FACES[2], x = Math.tan(0.3 * Math.PI / 4), y = Math.tan(-0.6 * Math.PI / 4), e = v3.norm([0, 1, 2].map((k) => n[k] + a[k] * x + b[k] * y));
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(d[k] - e[k]) < 1e-12);
});
