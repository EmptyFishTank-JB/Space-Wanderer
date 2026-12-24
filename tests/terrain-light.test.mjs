// Terrain landforms stage 2 (scale and light): the shadow maps' planning and geometry, the air's layers, and that version 3's ranges do cast shadows kilometers long at a low sun.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NW, LEVELS, SPACING_M, levelSteps, activeLevels, windowAt, windowServes, pointDir, shadowHeight, marchDistances, nextJob, REACH_M, MARCH_FS, SHADOW_LIB } from '../src/flight/gpu-terrain-shadow.js';
import { airOf, transmit3, LIGHT3_LIB } from '../src/flight/gpu-terrain-light.js';
import { lightFlags, TERRAIN_SAMPLERS } from '../src/flight/gpu-terrain-draw.js';
import { faceDir, dirToFace } from '../src/flight/cubesphere.js';
import { systemScene, advance, v3, toBody } from '../src/flight/world3d.js';
import { heightSmooth3 } from '../src/flight/terrain3.js';
import { MW1_SEED } from '../src/space/world.js';
import { data } from './helpers.mjs';

const R = 6371000;
const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };

test('the shadow levels: spacings from 16 m to 4 km, a small world\'s coarse windows held to its face, three kept by the eye\'s height', () => {
  const s = levelSteps(R);
  assert.equal(s.length, LEVELS);
  for (let k = 0; k < LEVELS; k++) assert.ok(Math.abs(s[k].sM / SPACING_M[k] - 1) < 1e-9);
  for (const x of levelSteps(200000)) assert.ok(x.du * NW <= 1.2 + 1e-9);
  assert.deepEqual(activeLevels(100), [0, 1, 2]);
  assert.deepEqual(activeLevels(20000), [1, 2, 3]);
  assert.deepEqual(activeLevels(2e6), [2, 3, 4]);
});

test('a window\'s points are fixed places on the world: two windows round nearby eyes share them exactly (so nothing crawls), and the eye may wander an eighth of a window before it is made again', () => {
  const steps = levelSteps(R), eye = norm([0.9, 0.2, 0.31]), a = windowAt(steps, 0, eye);
  assert.ok(windowServes(a, eye));
  const { u, v } = dirToFace(eye), far = faceDir(a.f, u + 100 * a.du, v), near = faceDir(a.f, u + 20 * a.du, v - 10 * a.du);
  assert.ok(windowServes(a, near));
  assert.ok(!windowServes(a, far));
  const b = windowAt(steps, 0, far);
  const di = b.i0 - a.i0, dj = b.j0 - a.j0;
  assert.ok(Number.isInteger(di) && Number.isInteger(dj) && di > 0);
  assert.deepEqual(pointDir(b, 10, 20), pointDir(a, 10 + di, 20 + dj));
});

test('the shadow height is the ray\'s own geometry on a round world: the occluder just reaches a ray that starts at the shadow height', () => {
  for (const [h, km, deg] of [[3000, 12, 10], [500, 1, 2], [5000, 80, 5], [800, 30, 0.5]]) {
    const t = (km * 1000) / R, E = (deg * Math.PI) / 180, H = shadowHeight(h, t, Math.tan(E), R);
    // (the ray from radius R + H at elevation E, at arc t: radius (R + H) cos E / cos(E + t))
    assert.ok(Math.abs(((R + H) * Math.cos(E)) / Math.cos(E + t) - (R + h)) < 1e-3, `${h} ${km} ${deg}`);
  }
  const d = marchDistances(16, REACH_M[0]);
  assert.equal(d[0], 24);
  assert.ok(Math.abs(d[d.length - 1] - REACH_M[0]) < 1);
});

test('the work order: what has no shadow yet first and coarsest first, then a window left behind, then the march the sun has moved past', () => {
  const steps = levelSteps(R), eye = norm([1, 0.1, 0.1]), sun = norm([0.3, 0.8, 0.5]);
  const state = Array.from({ length: LEVELS }, () => ({ hWin: null, sWin: null, sun: null, at: 0 }));
  assert.deepEqual(nextJob(state, [0, 1, 2], eye, sun), { lv: 2, what: 'height' });
  state[2].hWin = windowAt(steps, 2, eye);
  assert.deepEqual(nextJob(state, [0, 1, 2], eye, sun), { lv: 2, what: 'march' });
  for (const lv of [0, 1, 2]) { const w = windowAt(steps, lv, eye); state[lv] = { hWin: w, sWin: w, sun: sun.slice(), at: lv }; }
  assert.equal(nextJob(state, [0, 1, 2], eye, sun), null);
  assert.deepEqual(nextJob(state, [0, 1, 2], eye, norm([0.3, 0.8, 0.502])), { lv: 0, what: 'march' }, 'the oldest march');
  assert.deepEqual(nextJob(state, [0, 1, 2], norm([1, 0.2, 0.1]), sun), { lv: 2, what: 'height' });
});

test('the air in layers: nothing on an airless world; on Earth, ridges at 5, 15 and 45 km stand clearly apart, and a high eye looks through little of it', () => {
  assert.deepEqual(transmit3(airOf(0, null), 80000, 0, 1000), [1, 1, 1]);
  const air = airOf(0.8, [60, 110, 190]), g = [5000, 15000, 45000].map((d) => transmit3(air, d, 800, 800)[1]);
  assert.ok(g[0] - g[1] > 0.1 && g[1] - g[2] > 0.1, String(g));
  assert.ok(g[2] > 0.05, 'and the far ridge is still there');
  assert.ok(transmit3(air, 200000, 0, 200000)[1] > 0.8);
  const b = transmit3(air, 30000, 800, 800);
  assert.ok(b[0] > b[1] && b[1] > b[2], 'blue goes first');
});

test('version 3\'s ranges cast shadows kilometers long at a low sun (Tamsin, the plan\'s own march on the ground\'s function)', () => {
  const plan = JSON.parse(fs.readFileSync(new URL('../docs/terrain/stage1/views.json', import.meta.url))).worlds.find((w) => w.world === 'tamsin');
  const sc = systemScene(MW1_SEED, plan.system, data.space, 0);
  advance(sc, 0);
  const body = sc.byId[plan.body];
  body.terrainVersion = 3;
  const Rm = body.R * 1000, n = plan.peak.n, h = (d) => heightSmooth3(body, d, 256)[0] * 1000;
  const E = (10 * Math.PI) / 180, tanE = Math.tan(E), dists = marchDistances(256, 60000);
  const east = norm(v3.cross([0, 1, 0], n)), north = v3.cross(n, east);
  let longest = 0;
  for (let b = 0; b < 4; b++) { // (the star from four sides)
    const t = v3.add(v3.mul(east, Math.cos((b * Math.PI) / 2)), v3.mul(north, Math.sin((b * Math.PI) / 2)));
    for (let back = 2000; back <= 20000; back += 1500) { // (points behind the peak, away from the star)
      const q = norm(v3.sub(v3.mul(n, Math.cos(back / Rm)), v3.mul(t, Math.sin(back / Rm)))), tg = norm(v3.sub(t, v3.mul(q, v3.dot(t, q)))), h0 = h(q);
      for (const d of dists) {
        const a = d / Rm, p = v3.add(v3.mul(q, Math.cos(a)), v3.mul(tg, Math.sin(a)));
        if (shadowHeight(h(p), a, tanE, Rm) > h0) longest = Math.max(longest, d);
      }
    }
  }
  assert.ok(longest > 6000, `the longest shadow ${(longest / 1000).toFixed(1)} km`);
});

test('the shaders\' pieces and the page\'s switches', () => {
  assert.ok(SHADOW_LIB.includes('float sunShadow(vec3 n, float h)') && MARCH_FS.includes('uSunB') && LIGHT3_LIB.includes('vec4 aerial3'));
  assert.deepEqual(lightFlags(''), { on: true, shadows: true, air: true, slopes: true });
  assert.deepEqual(lightFlags('?terrainlight=0'), { on: false, shadows: false, air: false, slopes: false });
  assert.equal(lightFlags('?a=1&terrainshadow=0').shadows, false);
  assert.equal(new Set(Object.values(TERRAIN_SAMPLERS)).size, Object.keys(TERRAIN_SAMPLERS).length);
});

// (added with stage 3: the snow line that replaced stage 2's noisy one, after the owner's card showed snow as camouflage)
test('the snow line follows the climate: high in the tropics, falling toward the poles, and lower on a colder world', async () => {
  const { snowLineM } = await import('../src/flight/gpu-terrain-light.js');
  const d = Math.PI / 180;
  assert.ok(snowLineM(15, 17 * d) > 4500, 'no snow on a tropical valley floor');
  assert.ok(snowLineM(15, 45 * d) > 2400 && snowLineM(15, 45 * d) < 3600);
  assert.ok(snowLineM(15, 17 * d) > snowLineM(15, 45 * d) && snowLineM(15, 45 * d) > snowLineM(15, 70 * d));
  assert.ok(snowLineM(0, 30 * d) < snowLineM(15, 30 * d));
});
