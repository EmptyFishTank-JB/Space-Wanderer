// The kinds of station: each docks by the same drum and slot, so its approach
// down the axis and its hangar are clear whatever's built round it; what is
// built is solid; its reach covers all of it; and the kinds turn up across the
// galaxy (the frontier's outposts mostly rock and patchwork).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATION_TYPES, STATION_TYPE_IDS, stationTypeOf, solidHit } from '../src/flight/stationtypes.js';
import { stationClear, STATION, PADS } from '../src/flight/world3d.js';
import { stationMesh } from '../src/flight/models.js';

const E = [30, 30, 12];

test('every kind: the approach down the axis and the hangar are clear, the hull is not', () => {
  for (const id of STATION_TYPE_IDS) {
    for (let x = STATION.L / 2 + 40; x < 8000; x += 250) for (const [y, z] of [[0, 0], [120, 0], [-120, 0], [0, 60], [0, -60]]) assert.ok(stationClear([x, y, z], E, id), `${id}: the approach at ${x} m`);
    for (const p of PADS) assert.ok(stationClear(p.c.map((v, i) => v + p.up[i] * 40), E, id), `${id}: above pad ${p.n} (40 m off it, along its up)`);
    assert.ok(!stationClear([0, STATION.R * 0.95, 0], E, id), `${id}: the drum's hull`);
  }
});

test('what each kind builds is solid, and inside its reach', () => {
  for (const id of STATION_TYPE_IDS) {
    const T = STATION_TYPES[id];
    assert.ok(T.name && T.text && T.reach > 1, id);
    for (const s of T.solids) {
      // a point on (or in) each shape
      const p = s.k === 'torus' ? [s.x, s.R, 0] : s.k === 'cyl' ? [(s.x0 + Math.min(s.x1, -STATION.L / 2 - 50)) / 2, 0, s.r * 0.5] : s.k === 'sphere' ? [s.c[0] - s.r * 0.5, 0, 0] : s.k === 'ell' ? [s.c[0] - s.r[0] * 0.5, 0, 0] : s.k === 'box' ? s.min.map((v, i) => (v + s.max[i]) / 2) : s.b;
      assert.ok(solidHit(s, p, [1, 1, 1]), `${id}: ${s.k} hits at its own point`);
      if (!(Math.abs(p[0]) < STATION.L / 2 && Math.hypot(p[1], p[2]) < STATION.R * 0.9)) assert.ok(!stationClear(p, [1, 1, 1], id), `${id}: ${s.k} is solid`);
      // its far side is within the reach
      const far = s.k === 'torus' ? Math.hypot(s.x, s.R + s.r) : s.k === 'cyl' ? Math.hypot(Math.min(s.x0, s.x1), s.r) : s.k === 'sphere' ? Math.hypot(...s.c) + s.r : s.k === 'ell' ? Math.hypot(...s.c) + Math.max(...s.r) : s.k === 'box' ? Math.max(Math.hypot(...s.min), Math.hypot(...s.max)) : Math.max(Math.hypot(...s.a), Math.hypot(...s.b)) + s.r;
      assert.ok(far <= T.reach * 1000 + 1, `${id}: ${s.k} reaches ${Math.round(far)} m, beyond ${T.reach} km`);
    }
  }
});

test('every kind has its own look: the drum, and more round it for the others, none of it inside the drum', () => {
  const base = stationMesh('drum').length;
  for (const id of STATION_TYPE_IDS) {
    const m = stationMesh(id), extra = m.filter((p) => p.extra);
    if (id === 'drum') { assert.equal(extra.length, 0); continue; }
    assert.ok(extra.length > 60, `${id}: ${extra.length} faces of its own`);
    assert.equal(m.length - extra.length, base, `${id}: the same drum`);
    assert.ok(extra.every((p) => !p.inner), `${id}: none shows only from inside`);
  }
});

test('the kinds turn up across the galaxy; the frontier\'s outposts are rock, patchwork or a plain drum', () => {
  const seen = new Set(), out = new Set();
  for (let i = 0; i < 600; i++) { seen.add(stationTypeOf({ id: `stn:${i}`, outpost: false })); out.add(stationTypeOf({ id: `stn:${i}`, outpost: true })); }
  assert.deepEqual([...seen].sort(), STATION_TYPE_IDS.slice().sort());
  assert.deepEqual([...out].sort(), ['drum', 'patchwork', 'rock']);
  assert.equal(stationTypeOf({ id: 'stn:5' }), stationTypeOf({ id: 'stn:5' }), 'the same station, the same kind');
});

import { inDrum } from '../src/flight/world3d.js';
test('inside the drum means inside its octagon, not a box round it (beside a diagonal face is outside)', () => {
  const r = STATION.R * Math.cos(Math.PI / 8);
  assert.ok(inDrum([0, 0, 0]) && inDrum([-300, 300, 150]), 'the hangar');
  assert.ok(!inDrum([300, 760, 760]), 'beside the diagonal face, 300 m out: outside');
  assert.ok(!inDrum([0, r * 0.8, r * 0.8]), 'past the diagonal face');
  assert.ok(inDrum([0, r * 0.99, 0]), 'just inside a flat face');
  assert.ok(!inDrum([STATION.L / 2 + 10, 0, 0]), 'in front of the slot');
});
