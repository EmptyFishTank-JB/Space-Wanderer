// The rocks on the ground (rocks.js): faceted lumps, each its own shape from its cell, one description for the picture (render.js
// detail()) and for the touch (world3d.js boulderTop(): what the landing gear and the rover's wheels stand on), with a near and a far level of
// detail; and the ground's grains (grain.js): a second, broader one at a scale that is no whole number of the first's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, solid, boulderTop, atLatLon, latLon, relief } from '../src/flight/world3d.js';
import { makeCraft, flyStep, placeOnGround } from '../src/flight/craft.js';
import { rockOf, rockHeight, ROCK_NEAR } from '../src/flight/rocks.js';
import { grainFor, grainBroad, grainRock, GRAIN } from '../src/flight/grain.js';
import { Raster } from '../src/walk/raster.js';
import { hash } from '../src/render/gfx.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const world = () => { const s = fresh('rocks'), sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 0); return { sc, b: sc.bodies.find((x) => solid(x) && x.relief > 0 && x.b.type === 'rocky') || sc.bodies.find((x) => solid(x) && x.relief > 0 && x.b.type !== 'water_world') }; };

test('a rock is seeded: the same cell the same rock, other cells other shapes and sizes', () => {
  const a = rockOf('boulder', 3, 9, 77), b = rockOf('boulder', 3, 9, 77);
  assert.deepEqual(a, b);
  const sizes = new Set(), facets = new Set(), shapes = new Set();
  for (let i = 0; i < 60; i++) { const r = rockOf('boulder', i, 5, 77); sizes.add(r.s0.toFixed(1)); facets.add(r.N); shapes.add((r.reach / r.s0).toFixed(2) + ':' + (r.peak / r.s0).toFixed(2)); }
  assert.ok(sizes.size > 25, `${sizes.size} sizes`);
  assert.ok(facets.size >= 3, `${facets.size} facet counts`);
  assert.ok(shapes.size > 40, `${shapes.size} proportions: not all one cone`);
  assert.notDeepEqual(rockOf('boulder', 3, 9, 78).verts, a.verts, 'another world another rock');
});

test('low triangle counts, two levels of detail that share the feet and the crown', () => {
  for (let i = 0; i < 80; i++) {
    for (const kind of ['boulder', 'stone']) {
      const r = rockOf(kind, i, 2, 5), top = 2 * r.N;
      assert.equal(r.verts.length, 2 * r.N + 1);
      assert.equal(r.hi.length, 3 * r.N);
      assert.equal(r.lo.length, r.N);
      assert.ok(r.hi.length <= 24 && r.lo.length <= 8, 'a few facets');
      assert.equal(r.tint.length, r.hi.length + r.lo.length, 'a tint to each facet');
      for (const [a, b, c] of r.lo) assert.ok(a < r.N && b < r.N && c === top, 'the far level: feet and crown only');
      for (const f of [...r.hi, ...r.lo]) for (const q of f) assert.ok(q >= 0 && q < r.verts.length);
    }
  }
  assert.ok(ROCK_NEAR.boulder > ROCK_NEAR.stone);
});

test('the facets are real surfaces: each a triangle with an area, the crown the top, the feet sunk, a stone inside a boulder\'s sizes', () => {
  for (let i = 0; i < 80; i++) {
    const r = rockOf('boulder', i, 11, 9), V = r.verts;
    for (const [a, b, c] of r.hi) {
      const u = v3.sub(V[b], V[a]), w = v3.sub(V[c], V[a]), area = v3.len(v3.cross(u, w)) / 2;
      assert.ok(area > 0.01 * r.s0 * r.s0, `facet area ${area}`);
    }
    assert.ok(Math.abs(V[2 * r.N][2] - r.peak) < 1e-9);
    for (let k = 0; k < r.N; k++) assert.ok(V[k][2] < 0, 'feet under the ground');
    assert.ok(r.peak <= 0.75 * r.s0 + 1e-9 && r.peak >= 0.3 * r.s0 - 1e-9);
    assert.ok(r.s0 >= 2 && r.s0 <= 11);
  }
  for (let i = 0; i < 80; i++) { const r = rockOf('stone', i, 4, 9); assert.ok(r.s0 >= 0.2 && r.s0 <= 0.8); }
});

test('rockHeight is the very surface of the facets: the vertices, the crown, nothing outside', () => {
  const r = rockOf('boulder', 12, 31, 5), V = r.verts;
  assert.ok(Math.abs(rockHeight(r, V[2 * r.N][0], V[2 * r.N][1]) - r.peak) < 1e-6, 'its crown');
  for (let k = 0; k < r.N; k++) assert.ok(Math.abs(rockHeight(r, V[r.N + k][0], V[r.N + k][1]) - V[r.N + k][2]) < 1e-6, `shoulder ${k}`);
  assert.equal(rockHeight(r, r.reach + 1, 0), 0);
  assert.equal(rockHeight(r, 0, -r.reach - 1), 0);
  // (rising from its rim to its crown, never above the crown)
  let max = 0;
  for (let x = -r.reach; x <= r.reach; x += r.reach / 20) for (let y = -r.reach; y <= r.reach; y += r.reach / 20) { const z = rockHeight(r, x, y); assert.ok(z >= 0 && z <= r.peak + 1e-9); max = Math.max(max, z); }
  assert.ok(max > 0.9 * r.peak, 'its crown found');
});

test('boulderTop stands on the facets the renderer draws', () => {
  const { b } = world(), seed = b.seed || 1, R0 = b.R, dth = 40 / 1000 / R0, dens = 0.32;
  let checked = 0;
  for (let i = 1000; i < 1400 && checked < 6; i++) for (let j = 1000; j < 1010 && checked < 6; j++) {
    if (hash(i, j, seed) >= dens) continue;
    const rk = rockOf('boulder', i, j, seed), la = (i + hash(i, j, seed + 11)) * dth, dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), lo = (j + hash(i, j, seed + 12)) * dph;
    // (the rock's own crown, as the game's lat/lon find it; another rock overlapping it could only make it higher)
    const n = atLatLon(b, la + (rk.verts[2 * rk.N][1] * 0.001) / R0, lo + (rk.verts[2 * rk.N][0] * 0.001) / (R0 * Math.cos(la)));
    const t = boulderTop(b, n) * 1000;
    assert.ok(t >= rk.peak * 0.97, `crown ${rk.peak.toFixed(2)} m, found ${t.toFixed(2)} m`);
    assert.ok(t <= 11, 'no more than the biggest boulder');
    // beyond its reach, nothing of it
    const away = atLatLon(b, la + (rk.reach * 3 * 0.001) / R0, lo);
    assert.ok(boulderTop(b, away) * 1000 <= 11);
    checked++;
  }
  assert.ok(checked >= 4, `${checked} rocks checked`);
  // the land has them: not under every step, not nowhere
  let hit = 0, max = 0;
  for (let i = 0; i < 4000; i++) { const t = boulderTop(b, atLatLon(b, 0.2 + (i % 80) * 4e-6, 1.1 + Math.floor(i / 80) * 4e-6)); if (t > 0) { hit++; max = Math.max(max, t); } }
  assert.ok(hit > 20 && hit < 3000 && max * 1000 > 1 && max * 1000 <= 8.3, `${hit} hits, ${max * 1000} m`);
});

test('the rover drives over a rock: its height follows the facets it stands on', () => {
  const { sc, b } = world(), seed = b.seed || 1, R0 = b.R, dth = 40 / 1000 / R0;
  let found = null;
  for (let i = 1000; i < 1600 && !found; i++) for (let j = 1000; j < 1020 && !found; j++) {
    if (hash(i, j, seed) >= 0.32) continue;
    const rk = rockOf('boulder', i, j, seed);
    if (rk.peak < 2) continue;
    const la = (i + hash(i, j, seed + 11)) * dth, dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), lo = (j + hash(i, j, seed + 12)) * dph;
    found = { rk, la, lo };
  }
  assert.ok(found, 'a boulder to drive on');
  const { rk, la, lo } = found, V = rk.verts, top = V[2 * rk.N];
  const n = atLatLon(b, la + (top[1] * 0.001) / R0, lo + (top[0] * 0.001) / (R0 * Math.cos(la)));
  const r = makeCraft('rover', [0, 0, 0]);
  placeOnGround(sc, r, b.id, n, [0, 0, 1]);
  r.p = v3.mul(n, b.R + relief(b, n) + 0.01);
  flyStep(sc, r, { ...I }, 0.05);
  const clear = r.spec.clear, h = (v3.len(r.p) - b.R - relief(b, n) - clear) * 1000;
  assert.ok(h > rk.peak * 0.7, `up on the rock (${h.toFixed(2)} m of ${rk.peak.toFixed(2)} m)`); // (the hull rides the plane through its six wheels now, not the one point: rockdrive.js)
  assert.ok(h <= boulderTop(b, n) * 1000 + 0.01, 'no higher than boulderTop says');
});

test('the second grain: broad, gentler, its own pattern, wrapping; the raster lays it over the first at its own scale', () => {
  for (const type of ['rocky', 'icy', 'earth_like']) {
    const g = grainFor(type), b = grainBroad(type), k = grainRock(type);
    for (const t of [b, k]) { assert.equal(t.w, GRAIN); assert.equal(t.data.length, GRAIN * GRAIN); }
    let sg = 0, sb = 0, mb = 0;
    for (let i = 0; i < g.data.length; i++) { sg += Math.abs(g.data[i] - 128); sb += Math.abs(b.data[i] - 128); mb += b.data[i]; }
    assert.ok(sb < sg, 'the broad grain is gentler than the first');
    assert.ok(Math.abs(mb / b.data.length - 128) < 12, 'about 128: it keeps the ground\'s brightness');
    assert.notDeepEqual(Array.from(b.data.slice(0, 64)), Array.from(g.data.slice(0, 64)));
  }
  assert.notDeepEqual(Array.from(grainBroad('rocky').data), Array.from(grainBroad('icy').data), 'each kind of world its own');
  // the raster: with the second grain the same triangle comes out different, and not by a whole repeat of the first
  const draw = (extra) => {
    const R = new Raster(32, 32, 24);
    R.look([0, 0, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0]);
    const tri = [[-8, -2, 2], [8, -2, 2], [8, -2, 12]], uv = tri.map((p) => [p[0] * 9, p[2] * 9]);
    R.poly(tri, uv, { detail: grainFor('rocky'), tint: [128, 128, 128], ...extra });
    return Array.from(R.color);
  };
  const one = draw({}), two = draw({ detail2: grainBroad('rocky'), d2m: [0.27 * Math.cos(1), -0.27 * Math.sin(1), 0.27 * Math.sin(1), 0.27 * Math.cos(1), 3, 5] });
  assert.notDeepEqual(one, two);
  assert.deepEqual(one, draw({}), 'and without it, as it was');
});
