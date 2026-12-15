// The moon pool's water follows the sea outside (walk/moonpool.js, walk/render.js's 'tide' group): the layout's mesh.tide() is the swell the picture's sea has at the station
// (flight/sea.js seaSample at the station's own direction, at the mission clock), softened (tideOf); the water, its foam and the skiff are the group that rides it and nothing
// else is; the pool is kept clear and open in front of its launch edge (the future dive point). No racing through the pool.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { basesIn } from '../src/space/ports.js';
import { systemScene } from '../src/flight/world3d.js';
import { seaSample } from '../src/flight/sea.js';
import { moonpoolLayout, tideOf, POOL, DIVE, POOL_CLEAR, ROOMS } from '../src/walk/moonpool.js';
import { buildWorld, walkable } from '../src/walk/world.js';

const found = (() => {
  const s = fresh('moonpool-swell-tests');
  for (const c of neighbors(s.space.galaxySeed, s.space.pos, 400, data.space)) if (basesIn(s.space.galaxySeed, c.id, data.space).some((x) => x.ocean)) return { id: c.id, seed: s.space.galaxySeed };
  return null;
})();
const scene = systemScene(found.seed, found.id, data.space, 3e6), base = scene.bases.find((b) => b.ocean), body = scene.byId[base.bodyId];
const seaH = (mt) => seaSample(body, base.nb, mt).h;
const tideLayout = (clock) => moonpoolLayout(base, 7, { sea: seaH, clock });

test('the pool rises and falls with the station\'s sea: its tide is the swell there at the mission clock, softened, in step over a whole minute of it', () => {
  let t = 3e6;
  const L = tideLayout(() => t), tide = L.mesh.tide;
  assert.equal(typeof tide, 'function');
  const hs = [], ts = [];
  for (let k = 0; k < 120; k++) { t = 3e6 + k * 0.5; hs.push(seaH(t)); ts.push(tide()); assert.equal(ts[k], tideOf(hs[k]), `the tide at ${t} is the sea's`); }
  const range = (a) => Math.max(...a) - Math.min(...a);
  assert.ok(range(hs) > 0.2, `the sea there moves (${range(hs).toFixed(2)} m)`);
  assert.ok(range(ts) > 0.03, `and so does the pool (${range(ts).toFixed(2)} m)`);
  assert.ok(Math.max(...ts.map(Math.abs)) <= 0.4 + 1e-12, 'gently: never more than 0.4 m either way');
  // in step: the pool's rise and the sea's have the same sign at the same moment, nearly always, and move together
  let same = 0, moves = 0;
  for (let k = 1; k < 120; k++) { if (Math.sign(ts[k]) === Math.sign(hs[k]) || Math.abs(hs[k]) < 0.02) same++; if (Math.sign(ts[k] - ts[k - 1]) === Math.sign(hs[k] - hs[k - 1])) moves++; }
  assert.ok(same >= 118 && moves >= 118, `in phase: ${same} and ${moves} of 119`);
  // a correlation of one: the tide is the sea's height scaled (and cut) the same way at every moment
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length, mh = mean(hs), mt = mean(ts);
  const cov = hs.reduce((s, v, i) => s + (v - mh) * (ts[i] - mt), 0), vh = hs.reduce((s, v) => s + (v - mh) ** 2, 0), vt = ts.reduce((s, v) => s + (v - mt) ** 2, 0);
  assert.ok(cov / Math.sqrt(vh * vt) > 0.99, `correlation ${(cov / Math.sqrt(vh * vt)).toFixed(4)}`);
  // without a sea and a clock the water lies still
  assert.equal(moonpoolLayout(base, 7).mesh.tide(), 0);
  // a swell's pull is cut at 0.4 m, and the sign kept
  assert.equal(tideOf(100), 0.4); assert.equal(tideOf(-100), -0.4); assert.equal(tideOf(0), 0); assert.ok(tideOf(1) > 0 && tideOf(-1) < 0);
});

test('what rides the tide is the water, its foam and the skiff, as one group the renderer lifts; the quay, the rails and the walls stand', () => {
  const L = tideLayout(() => 3e6), polys = L.mesh.polys, riding = polys.filter((p) => p.grp === 'tide');
  assert.ok(riding.length >= 80 + 4, `the water cells (80) and the foam: ${riding.length}`);
  for (const p of riding) { assert.ok(p.apts && p.amid, 'a grouped poly keeps its rest points and middle (the renderer moves them)'); assert.ok(p.mid[2] < 0, `under the quay: ${p.name} at ${p.mid[2].toFixed(2)}`); }
  assert.ok(riding.some((p) => p.name === 'A hover skiff'), 'the skiff floats');
  assert.ok(polys.filter((p) => p.name === 'A pier' || p.name === 'The rail' || p.name === 'The pool\'s edge').every((p) => !p.grp), 'the pier, rail and walls are fixed');
  // the water at its highest is still under the pier's deck and the quay's lip
  const water = riding.filter((p) => p.name === 'The moon pool'), top = Math.max(...water.map((p) => p.mid[2])) + 0.4;
  assert.ok(top < -0.5, `high water at ${top.toFixed(2)} m, under the quay at 0`);
  assert.ok(polys.filter((p) => p.name === 'A pier').every((p) => p.mid[2] >= top - 0.2), 'the pier stands over the high water');
  // every cell of water lies inside the pool
  for (const p of water) for (const q of p.pts) assert.ok(Math.abs(q[0]) <= POOL.hx + 1e-9 && Math.abs(q[1]) <= POOL.hy + 1e-9, 'inside the pool');
});

test('the pool is a clear, open one with a launch edge: nothing floats or is moored in front of it, the edge has no rail and a davit, and the quay is still walkable round it', () => {
  const L = tideLayout(() => 3e6), polys = L.mesh.polys, [x0, x1, y0, y1] = POOL_CLEAR;
  // the clear water: nothing that floats there but the water itself and its foam
  for (const p of polys.filter((q) => q.grp === 'tide' && q.name !== 'The moon pool' && !/foam/i.test(q.info))) {
    assert.ok(p.mid[1] < y0 || p.mid[0] < x0 || p.mid[0] > x1 || p.mid[1] > y1, `${p.name} is clear of the launch water (${p.mid.map((v) => v.toFixed(1))})`);
  }
  assert.ok(!polys.some((p) => p.name === 'A pier' && p.mid[1] > y0 && p.mid[1] < y1), 'no pier into the launch water');
  // the edge: a hazard apron, a davit, and no rail across its width
  assert.ok(polys.some((p) => p.name === 'The launch edge'), 'the launch edge is marked');
  assert.ok(polys.some((p) => p.name === 'The davit arm') && polys.some((p) => p.name === 'The winch beam'), 'with a davit and a winch beam over open water');
  const rails = polys.filter((p) => p.name === 'The rail' && Math.abs(p.mid[1] - POOL.hy) < 0.5);
  assert.ok(rails.length > 0, 'rails on the west edge, either side of the gap');
  assert.ok(rails.every((p) => !(p.pts.every((q) => Math.abs(q[0]) < DIVE.half - 0.2))), 'no rail in the launch gap');
  assert.ok(DIVE.half >= 3 && ROOMS[DIVE.room], 'a gap a few meters wide, in a room that exists');
  // the concourse is still one connected, walkable whole, and the pool itself is not walkable
  const W = buildWorld(L, {});
  assert.deepEqual(W.problems, []);
  assert.ok(!walkable(W, 'deck', 0, 0), 'no walking into the pool'); assert.ok(!walkable(W, 'deck', 0, POOL.hy - 1), 'nor off the launch edge');
  assert.ok(walkable(W, 'deck', 0, POOL.hy + 1.2), 'but the quay at the launch edge is floor');
});
