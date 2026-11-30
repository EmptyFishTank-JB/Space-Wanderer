// The command deck: the bridge reaches forward to the foot of the tower's
// glazed nose, so from the helm you look out through the raked canopy the hull
// has outside (not a window in a flat wall); its glass comes down to a low
// console shelf; and the nose beyond the wall is described section by section
// out to its tip, for the shelf and the canopy's frame the walk draws there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data } from './helpers.mjs';
import { buildWorld } from '../src/walk/world.js';
import { hullParts, station } from '../src/ship3d/geometry.js';

const S = JSON.parse(readFileSync(new URL('../data/ship3d.json', import.meta.url)));

test('the bridge opens into the glazed nose of the tower, the canopy coming down low', () => {
  const w = buildWorld(S, data), br = w.rooms.bridge, tower = hullParts(S).find((p) => p.id === 'tower');
  const cap = br.openings.x1.find((o) => o.kind === 'canopy');
  assert.ok(cap, 'a canopy in the forward wall');
  // the wall stands where the nose starts to taper: forward of it, the tower narrows to its tip
  const fore = Math.max(...tower.stations.map((q) => q.x)), atWall = station(tower.stations, br.x[1]);
  assert.ok(br.x[1] >= tower.glass.x[0] && br.x[1] <= tower.glass.x[1], 'the forward wall is under the glass');
  assert.ok(atWall.b >= (br.y[1] - br.y[0]) / 2, 'the room fits inside the tower at its forward wall');
  assert.ok(station(tower.stations, (br.x[1] + fore) / 2).b < atWall.b, 'the nose tapers ahead of it');
  // nearly the whole wall is glass, from a low sill (a seated pilot sees down over the hull)
  assert.ok(cap.z0 <= 0.5, `the sill at ${cap.z0} m`);
  assert.ok(cap.s1 - cap.s0 > (br.y[1] - br.y[0]) * 0.9);
  // the nose's sections run from the wall out toward the tip, narrowing
  const N = cap.nose;
  assert.ok(N && N.sections.length >= 4);
  assert.equal(N.sections[0].x, br.x[1]);
  assert.ok(N.sections[N.sections.length - 1].x > fore - 1.2, 'out to the tip');
  for (let i = 1; i < N.sections.length; i++) assert.ok(N.sections[i].b <= N.sections[i - 1].b + 1e-9 && N.sections[i].zt > N.glassZ);
});
