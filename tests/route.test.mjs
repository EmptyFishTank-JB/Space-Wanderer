// Routes across the stars: one jump to a star in reach; a long way in hops
// the drive can make, round the thin places; the fuel followed along it,
// solid while the tank lasts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { plotRoute } from '../src/space/route.js';
import { nearestStar, neighbors } from '../src/space/galaxy.js';
import { jumpFuel, JUMP_RANGE_LY } from '../src/flight/craft.js';

const s = fresh('route'), seed = s.space.galaxySeed, here = { id: s.space.systemId, pos: s.space.pos };
const opts = (fuel = 1) => ({ range: JUMP_RANGE_LY, fuel, jumpFuel });

test('a star in reach is one jump', () => {
  const t = neighbors(seed, here.pos, 20, data.space)[3];
  const r = plotRoute(seed, here, t, data.space, opts());
  assert.equal(r.jumps, 1);
  assert.equal(r.stops[0].id, t.id);
  assert.ok(r.stops[0].fueled);
});

test('a long way: every hop within the drive, getting there, round a thin place the straight line runs into', () => {
  const t = nearestStar(seed, [here.pos[0] + 400, here.pos[1] + 120, here.pos[2]], data.space);
  const r = plotRoute(seed, here, t, data.space, opts(0.5));
  assert.ok(!r.error, r.error);
  assert.equal(r.stops[r.stops.length - 1].id, t.id);
  for (const st of r.stops) assert.ok(st.d <= JUMP_RANGE_LY + 1e-9, `a hop of ${st.d} ly`);
  assert.ok(r.jumps > 10);
  // the tank: solid while it lasts, then not, and where it ran out
  assert.ok(r.runsOutAt > 0 && r.runsOutAt < r.jumps);
  assert.ok(r.stops.slice(0, r.runsOutAt).every((x) => x.fueled) && r.stops.slice(r.runsOutAt).every((x) => !x.fueled));
  assert.ok(r.stops.some((x) => x.scoop), 'scoopable stops on the way');
});
