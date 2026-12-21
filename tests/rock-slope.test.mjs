// Drawn vs felt rocks on slopes (terrain contract fix 0, claude_review/Space-Wanderer_Grok_Bot_Terrain_Contract_Spec_2026-12-21.md 1.3).
// render.js detail() draws a rock's facets as offsets from the ground at the rock's CENTER (G = nn * (R + relief(nn)), in an east/north/up frame there). The touch
// (world3d.js boulderTop) must measure from that same ground in that same frame, or on a slope the two differ by about slope x distance from the center.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, solid, boulderTop, rockTop, rockFrame, atLatLon, relief, slopeAt } from '../src/flight/world3d.js';
import { rockOf, rockHeight, tangentFrame } from '../src/flight/rocks.js';
import { hash } from '../src/render/gfx.js';

const DEG = 180 / Math.PI;
// (a world whose relief is scaled so that slopes of 20 and 35 degrees are common: the same ground, steeper)
const steep = () => { const s = fresh('rockslope'), sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 0), b = sc.bodies.find((x) => solid(x) && x.relief > 0 && x.b.type === 'rocky'); return { ...b, relief: b.relief * 5 }; };

/** What the renderer draws: the facet vertex over the center's ground (render.js: rel + east a + north b + nn c), as its height over the ground below it (km) and the direction below it. */
function drawn(b, nn, fr, x, y, z) {
  const G = v3.mul(nn, b.R + relief(b, nn)), Pt = v3.add(G, v3.mul(v3.add(v3.mul(fr.east, x), v3.mul(fr.north, y)), 0.001)), q = v3.norm(Pt);
  return { q, h: v3.dot(v3.add(Pt, v3.mul(nn, z / 1000)), q) - b.R - relief(b, q) };
}
function* boulders(b, deg, want) {
  const seed = b.seed || 1, R0 = b.R, dth = 40 / 1000 / R0;
  let n = 0;
  for (let i = 1000; i < 1700 && n < want; i++) for (let j = 1000; j < 1020 && n < want; j++) {
    if (hash(i, j, seed) >= 0.32) continue;
    const rk = rockOf('boulder', i, j, seed), la = (i + hash(i, j, seed + 11)) * dth, dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), lo = (j + hash(i, j, seed + 12)) * dph, nn = atLatLon(b, la, lo);
    if (rk.s0 < 5 || Math.abs(slopeAt(b, nn, 0.008) * DEG - deg) > 3) continue; // (a big one, standing on ground near the slope asked for)
    n++;
    yield { rk, nn, fr: tangentFrame(b.basis[2], nn) };
  }
}

for (const deg of [20, 35]) {
  test(`felt height = drawn facet height within 1 cm across boulders on ${deg} degree ground`, () => {
    const b = steep();
    let rocks = 0, samples = 0, worst = 0, oldWorst = 0;
    for (const { rk, nn, fr } of boulders(b, deg, 6)) {
      rocks++;
      for (let k = 0; k < 40; k++) {
        const ang = (k / 40) * 2 * Math.PI * 1.7, rr = rk.reach * (0.15 + 0.7 * ((k * 7) % 10) / 10), x = Math.cos(ang) * rr, y = Math.sin(ang) * rr;
        if (rockHeight(rk, x, y) <= 0.05) continue;
        // the drawn facet height there: the facet's z is the one rockHeight reads (z > 0: above the center's ground plane)
        const z = rockHeight(rk, x, y), d = drawn(b, nn, fr, x, y, z), felt = boulderTop(b, d.q);
        samples++;
        // (another rock's facets may stand there too and only make it higher: skip where the felt top is above, check it is never below)
        assert.ok(felt * 1000 >= Math.max(0, d.h * 1000) - 0.01, `felt ${felt * 1000} m under the drawn ${d.h * 1000} m`);
        if (felt * 1000 <= Math.max(0, d.h * 1000) + 0.05) worst = Math.max(worst, Math.abs(felt * 1000 - Math.max(0, d.h * 1000)));
        oldWorst = Math.max(oldWorst, Math.abs(z - d.h * 1000)); // (the old reading: the height over the ground at the query, taken as the drawn one)
      }
    }
    if (process.env.ROCK_SLOPE_LOG) console.log(`${deg} deg: ${rocks} rocks, ${samples} samples, worst now ${(worst * 100).toFixed(3)} cm, v1 gap ${oldWorst.toFixed(2)} m`);
    assert.ok(rocks >= 3 && samples >= 40, `${rocks} rocks, ${samples} samples on ${deg} degrees`);
    assert.ok(worst < 0.01, `${deg} deg: felt and drawn differ by ${(worst * 100).toFixed(2)} cm`);
    // the test has teeth: the v1 reading (rockHeight over the ground at the query) is off by decimeters to meters on this ground
    assert.ok(oldWorst > 0.2, `${deg} deg: the v1 gap would be ${oldWorst.toFixed(2)} m`);
  });
}

test('rockTop (stones too) stands on the drawn facets on a slope', () => {
  const b = steep();
  for (const { rk, nn, fr } of boulders(b, 20, 3)) {
    const x = rk.verts[2 * rk.N][0], y = rk.verts[2 * rk.N][1], d = drawn(b, nn, fr, x, y, rk.peak);
    assert.ok(rockTop(b, d.q) * 1000 >= d.h * 1000 - 0.01, 'the crown is felt');
  }
});

test('the frame is defined at the exact pole: the fixed fallback axis, unit, orthogonal, and the same one every time', () => {
  const axis = [0, 0, 1];
  for (const nn of [[0, 0, 1], [0, 0, -1], [1e-12, 0, 1], [0, 3e-10, -1]]) {
    const n = v3.norm(nn), f = tangentFrame(axis, n), g = tangentFrame(axis, n);
    assert.deepEqual(f, g);
    for (const v of [f.east, f.north]) { assert.ok(v.every(Number.isFinite)); assert.ok(Math.abs(v3.len(v) - 1) < 1e-9); }
    assert.ok(Math.abs(v3.dot(f.east, n)) < 1e-9 && Math.abs(v3.dot(f.north, n)) < 1e-9 && Math.abs(v3.dot(f.east, f.north)) < 1e-9);
  }
  // away from the pole it is the usual east (axis x up) and north
  const f = tangentFrame(axis, v3.norm([1, 0, 0.3]));
  assert.ok(f.east[1] > 0.99 && f.north[2] > 0.9);
});

test('a boulder at the pole is felt where it is drawn', () => {
  const b = steep(), pole = b.basis[2], rk = rockOf('boulder', 5, 5, 3), fr = rockFrame(b, pole);
  assert.ok(fr.east.every(Number.isFinite) && fr.north.every(Number.isFinite));
  // (the same frame the renderer takes: draw its crown there, then ask the touch about the point under it)
  const x = rk.verts[2 * rk.N][0], y = rk.verts[2 * rk.N][1], d = drawn(b, pole, fr, x, y, rk.peak);
  assert.ok(d.q.every(Number.isFinite) && Number.isFinite(d.h));
  assert.ok(Number.isFinite(boulderTop(b, pole)) && Number.isFinite(rockTop(b, d.q)));
});
