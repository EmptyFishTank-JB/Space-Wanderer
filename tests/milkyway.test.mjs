import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data } from './helpers.mjs';
import { MW, ARMS, armRadius, polar, fromPolar, densityAt, starsInCube, CATALOG, catalogStar, catalogId, galLonLat, galaxyMap } from '../src/space/milkyway.js';

const near = (a, b, tol) => Math.abs(a - b) <= tol;

test('Sol is at the origin, the core 26,000 ly away along y, and Sagittarius A* on it', () => {
  assert.deepEqual(catalogStar('sol').pos, [0, 0, 0]);
  assert.equal(Math.hypot(...MW.core), 26000);
  assert.deepEqual(catalogStar('sagittarius-a').pos, MW.core);
  assert.equal(catalogId('sol'), 'real:sol');
  const { R, beta } = polar(0, 0);
  assert.ok(near(R, 26000, 1e-6) && near(beta, 0, 1e-9), 'Sol at azimuth 0');
  assert.deepEqual(fromPolar(26000, 0).map((v) => Math.round(v)), [0, 0]);
});

test('the real stars sit at their real galactic coordinates and distances', () => {
  for (const [key, l, b, ly] of [['sirius', 227.23, -8.89, 8.6], ['alpha-centauri', 315.73, -0.68, 4.37], ['barnard', 31.01, 14.06, 5.96], ['polaris', 123.28, 26.46, 433], ['deneb', 84.28, 1.99, 2615], ['vega', 67.45, 19.24, 25.04]]) {
    const s = catalogStar(key), g = galLonLat(s.pos);
    assert.ok(near(g.l, l, 0.05) && near(g.b, b, 0.05), `${key}: l ${g.l.toFixed(2)}, b ${g.b.toFixed(2)}`);
    assert.ok(near(Math.hypot(...s.pos), ly, 1e-6), key);
  }
  // the center is toward l = 0 (+x); l = 90° (the way the disk turns) is +y
  assert.ok(near(galLonLat([1, 0, 0]).l, 0, 1e-9) && near(galLonLat([0, 1, 0]).l, 90, 1e-9));
});

test('the bar\'s near end lies on the positive-longitude side, 28° off Sol\'s line to the core', () => {
  const tip = fromPolar(MW.barHalfLen, 28), l = galLonLat([tip[0], tip[1], 0]).l;
  assert.ok(l > 0 && l < 90, `near end at l ${l.toFixed(1)}°`);
  // and the map is brightest along it
  const m = galaxyMap(), along = fromPolar(11000, 28), across = fromPolar(11000, 118);
  assert.ok(m.sample(along[0], along[1]).r > m.sample(across[0], across[1]).r * 1.3);
});

test('the arms follow the published fit: Sol on the inner edge of the Local Arm, Perseus outside it', () => {
  const local = ARMS.find((a) => /Local/.test(a.name)), perseus = ARMS.find((a) => a.name === 'Perseus');
  const rL = armRadius(local, 0), rP = armRadius(perseus, 0);
  assert.ok(rL > MW.R0 && rL - MW.R0 < 2000, `the Local Arm ${(rL - MW.R0).toFixed(0)} ly outside Sol`);
  assert.ok(rP > rL + 3000, 'Perseus farther out');
  assert.ok(ARMS.filter((a) => a.k === 1).length === 2 && ARMS.filter((a) => a.k < 1 && !/Local/.test(a.name)).length === 2, 'two major arms, two minor');
});

test('density: about 1 at Sol, thinning with height, densest at the core, nothing past the halo', () => {
  assert.ok(near(densityAt([0, 0, 0], true).density, 1, 1e-9));
  let last = Infinity;
  for (const z of [0, 300, 1000, 3000, 8000]) { const d = densityAt([0, 0, z], true).density; assert.ok(d < last, `falls with height at ${z} ly`); last = d; }
  assert.ok(densityAt(MW.core, true).density > 4);
  assert.ok(densityAt([0, MW.core[1] + 47000, 0], true).density < densityAt([0, MW.core[1] + 30000, 0], true).density * 0.5, 'thinning to the rim');
  assert.equal(densityAt([0, MW.core[1] + 160000, 0], true).density, 0);
});

test('the cubes: the same stars whatever the order they are visited in, the catalog first, none generated in its bubble', () => {
  const space = data.space, cubes = [];
  for (let x = -2; x <= 1; x++) for (let y = -1; y <= 2; y++) for (let z = -1; z <= 0; z++) cubes.push([x, y, z]);
  const a = cubes.map((c) => JSON.stringify(starsInCube(7, ...c, space)));
  const b = cubes.slice().reverse().map((c) => JSON.stringify(starsInCube(7, ...c, space))).reverse();
  assert.deepEqual(a, b);
  const all = cubes.flatMap((c) => starsInCube(7, ...c, space));
  assert.equal(new Set(all.map((s) => s.id)).size, all.length, 'ids unique');
  for (const s of all) if (!s.real) assert.ok(Math.hypot(...s.pos) >= MW.catalogLy, 'no generated star in the catalog\'s bubble');
  const home = starsInCube(7, 0, 0, 0, space);
  assert.equal(home[0].name, 'Sol');
  // about 30 a cube round Sol (outside the bubble)
  const ring = [];
  for (let x = 2; x < 6; x++) for (let y = -2; y < 2; y++) ring.push(starsInCube(7, x, y, 0, space).length);
  const mean = ring.reduce((s, n) => s + n, 0) / ring.length;
  assert.ok(mean > 15 && mean < 50, `${mean} a cube`);
});

test('the galaxy is the project\'s own integer hash, not Math.sin', () => {
  assert.ok(!/Math\.sin\([^)]*\)\s*\*\s*43758/.test(readFileSync(new URL('../src/space/milkyway.js', import.meta.url), 'utf8')));
  assert.ok(CATALOG.length >= 40);
});
