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

test('economical routes take shorter hops and less fuel than the fastest, for a jump or two more; each plots only so far', async () => {
  const { ROUTE_MODES } = await import('../src/space/route.js');
  const t = nearestStar(seed, [here.pos[0] + 300, here.pos[1] + 60, here.pos[2]], data.space);
  const fast = plotRoute(seed, here, t, data.space, { ...opts(), mode: 'fastest' });
  const eco = plotRoute(seed, here, t, data.space, { ...opts(), mode: 'economical' });
  assert.ok(!fast.error && !eco.error, fast.error || eco.error);
  assert.equal(fast.mode, 'fastest'); assert.equal(eco.mode, 'economical');
  assert.equal(eco.stops[eco.stops.length - 1].id, t.id);
  const fuel = (r) => r.stops.reduce((a, x) => a + x.fuel, 0);
  assert.ok(eco.jumps >= fast.jumps, `${eco.jumps} jumps economical, ${fast.jumps} fastest`);
  assert.ok(fuel(eco) < fuel(fast), `${fuel(eco)} of a tank economical, ${fuel(fast)} fastest`);
  assert.ok(eco.ly / eco.jumps < fast.ly / fast.jumps, 'shorter hops');
  // too far for economical: it says so, and the fastest plots farther
  const far = { id: 'far', pos: [here.pos[0] + ROUTE_MODES.economical.maxLy + 50, here.pos[1], here.pos[2]] };
  assert.match(plotRoute(seed, here, far, data.space, { ...opts(), mode: 'economical' }).error, /at most/);
});

test('jump lanes run from where you are as a route would: one hop out, or on hop by hop while the fuel lasts', async () => {
  const { laneTree } = await import('../src/space/route.js');
  // a line of stars 3 ly apart, and one off to the side 9 ly away
  const here = { id: 'h', pos: [0, 0, 0] }, stars = [1, 2, 3, 4, 5].map((i) => ({ id: `s${i}`, pos: [i * 3, 0, 0] })).concat([{ id: 'far', pos: [0, 9, 0] }]);
  const fuelOf = (d) => 0.1 * (d / 3) ** 2; // a 3 ly jump a tenth of the tank
  // one hop out at a reach of 10 ly: every star within it, each straight from here
  const one = laneTree(here, stars, { hop: 10, fuel: 1, jumpFuel: fuelOf, multi: false });
  assert.ok(one.every(([a]) => a.id === 'h'));
  assert.deepEqual(one.map(([, b]) => b.id).sort(), ['far', 's1', 's2', 's3']);
  // hops of 3.5 ly, on while the fuel lasts: a chain out along the line, each from the one before
  const chain = laneTree(here, stars, { hop: 3.5, fuel: 0.35, jumpFuel: fuelOf, multi: true });
  const via = Object.fromEntries(chain.map(([a, b]) => [b.id, a.id]));
  assert.equal(via.s1, 'h'); assert.equal(via.s2, 's1'); assert.equal(via.s3, 's2');
  assert.ok(!via.s4, 'three jumps of fuel: no fourth');
  assert.ok(!via.far, 'out of a 3.5 ly hop from anything');
});

test('a route as it is flown: the jumps made behind you, the rest worked out on the fuel aboard now', async () => {
  const { routeProgress } = await import('../src/space/route.js');
  const route = { stops: ['a', 'b', 'c', 'd'].map((id) => ({ id, fuel: 0.3 })), jumps: 4, from: { id: 'o' } };
  const start = routeProgress(route, 'o', 0.7);
  assert.equal(start.at, -1); assert.equal(start.left, 4);
  assert.deepEqual(start.stops.map((s) => s.fueled), [true, true, false, false]);
  assert.equal(start.runsOutAt, 2);
  const mid = routeProgress(route, 'b', 0.7);
  assert.equal(mid.at, 1); assert.equal(mid.left, 2);
  assert.deepEqual(mid.stops.map((s) => !!s.done), [true, true, false, false], 'a and b flown');
  assert.deepEqual(mid.stops.map((s) => s.fueled), [true, true, true, true], 'scooped on the way: the rest covered');
  assert.equal(mid.runsOutAt, -1);
  assert.deepEqual(routeProgress(route, 'b', 0.4).stops.map((s) => s.fueled).slice(2), [true, false], 'past where it runs out, dashed');
});
