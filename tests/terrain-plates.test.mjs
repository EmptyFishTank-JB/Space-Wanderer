// Plate tectonics for generated worlds (src/flight/terrain.js): plates cached and deterministic, ranges on convergent boundaries,
// no steps in the relief, the biome table by latitude and rain, and the cost of a relief() call bounded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { terrainFor, terrainUnit, plateInfo } from '../src/flight/terrain.js';
import { biomeName, climateMap } from '../src/render/celestial.js';

const body = (id, type = 'earth_like', radiusKm = 6371) => ({ id, type, kind: 'planet', radiusKm, atmosphere: 'thick', tempK: 288 });
const dir = (lat, lon) => [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];

test('plates are cached per world and deterministic from the seed', () => {
  const a = terrainFor(body('t1'), 'sysA'), b = terrainFor(body('t1'), 'sysA'), c = terrainFor(body('t2'), 'sysA');
  assert.equal(a, b, 'cached');
  assert.ok(a.plates.length >= 8 && a.plates.length <= 28); // (was 24: the generator now seeds up to 28 plates on big worlds, for smaller continents and more of them)
  assert.ok(a.plates.some((p) => p.cont) && a.plates.some((p) => !p.cont));
  assert.notDeepEqual(a.plates.map((p) => p.c), c.plates.map((p) => p.c));
  assert.equal(terrainUnit(a, dir(0.3, 1.1)), terrainUnit(b, dir(0.3, 1.1)));
  assert.equal(terrainFor({ ...body('gg'), type: 'gas_giant' }, 'sysA'), null);
  assert.equal(terrainFor({ ...body('moonlet'), radiusKm: 400 }, 'sysA'), null);
});

test('relief has no steps and no NaNs, poles included', () => {
  const P = terrainFor(body('t3'), 'sysB');
  for (const lat of [Math.PI / 2, -Math.PI / 2]) assert.ok(Number.isFinite(terrainUnit(P, dir(lat, 0.3))));
  let worst = 0;
  for (let k = 0; k < 40; k++) { // along great-circle walks, one step is ~2 km on an Earth-sized world
    let p = dir(((k * 37) % 100) / 100 * 2.4 - 1.2, k), prev = null;
    const q = dir(0.2, k + 1);
    for (let i = 0; i < 400; i++) {
      const t = i / 400 * 0.05, n = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t], l = Math.hypot(...n), h = terrainUnit(P, [n[0] / l, n[1] / l, n[2] / l], false);
      if (prev !== null) worst = Math.max(worst, Math.abs(h - prev));
      prev = h;
    }
  }
  assert.ok(worst < 0.08, `largest step ${worst}`);
});

test('ranges stand along boundaries where plates close', () => {
  const P = terrainFor(body('t4'), 'sysC');
  let hi = 0, lo = 0, nHi = 0, nLo = 0;
  for (let i = 0; i < 6000; i++) {
    const n = dir(Math.asin(2 * ((i * 0.6180339) % 1) - 1), i * 2.399963), f = plateInfo(P, n);
    if (f.mountain > 0.5 && f.cont) { hi += terrainUnit(P, n, false); nHi++; } else if (f.mountain < 0.1 && f.cont) { lo += terrainUnit(P, n, false); nLo++; }
  }
  assert.ok(nHi > 20 && nLo > 20, 'both kinds of ground exist');
  assert.ok(hi / nHi > lo / nLo + 0.2, 'the ranges are higher than the plain continental ground');
});

test('biomes by latitude, and a rain shadow behind a range', () => {
  assert.equal(biomeName(-25, 0.3), 'ice cap');
  assert.equal(biomeName(28, 0.9), 'rainforest');
  assert.equal(biomeName(28, 0.02), 'desert');
  assert.equal(biomeName(-2, 0.3), 'tundra');
  const b = body('t5'), P = terrainFor(b, 'sysD'), C = climateMap(b, P);
  const warm = (j) => { let s = 0; for (let i = 0; i < 384; i++) s += C.tc[j * 384 + i]; return s / 384; };
  assert.ok(warm(96) > warm(10) + 15 && warm(96) > warm(185) + 15, 'the equator is warmer than the poles');
  assert.ok(C.rain.some((r) => r > 0.5) && C.rain.some((r) => r < 0.06), 'wet and dry land both exist');
});

test('a relief() call stays cheap', () => {
  const P = terrainFor(body('t6', 'rocky', 4000), 'sysE'), N = 20000;
  terrainUnit(P, dir(0.1, 0.1));
  const t = performance.now();
  for (let i = 0; i < N; i++) terrainUnit(P, dir(Math.asin(2 * ((i * 0.6180339) % 1) - 1), i * 2.399963));
  assert.ok((performance.now() - t) / N < 0.05, `${((performance.now() - t) / N * 1000).toFixed(1)} us per call`);
});
