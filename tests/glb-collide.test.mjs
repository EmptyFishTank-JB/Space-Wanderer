// Walking and flying against a .glb set's col_* stand-ins (src/models/glb/collide.js, src/walk/glb-walk.js): the highest floor under the feet within a
// step, ramps followed, a body pushed sideways out of walls, a col_door_* passable while its door is open, a ship's sphere pushed out, and the walker
// crossing from zone to zone, up a ramp, never off an edge with no floor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { make, boxPrim, placed, yawR, Prim, GAME } from './glb-fixtures.mjs';
import { collisionWorld, floorAt, pushWalker, pushSphere, pushFromBox } from '../src/models/glb/collide.js';
import { GlbWalker, GLB_WALK } from '../src/walk/glb-walk.js';

async function rooms() {
  const r = await make((w) => {
    const m = w.material({ name: 'c', base: [1, 0, 1, 1] }), box = (name, c, h) => w.node({ name, mesh: w.mesh(name, [{ ...boxPrim(c, h), mat: m }]) });
    // a ramp: a slab tilted up 1 m over 6 m along +x (faces in the game's frame, outward)
    const R = new Prim(), x0 = 20, x1 = 26, zr = 1;
    R.poly([[x0, -2, 0], [x1, -2, zr], [x1, 2, zr], [x0, 2, 0]]); R.poly([[x0, -2, -0.2], [x0, 2, -0.2], [x1, 2, zr - 0.2], [x1, -2, zr - 0.2]]);
    return [
      box('col_floor_a', [5, 0, -0.25], [5.5, 3, 0.25]), box('col_floor_b', [15, 0, -0.25], [5, 3, 0.25]), box('col_floor_top', [29, 0, 0.75], [3, 2, 0.25]),
      w.node({ name: 'col_ramp_1', mesh: w.mesh('ramp', [{ ...R.toFile(), mat: m }]) }),
      box('col_wall_a_y0', [5, -3.2, 1.5], [5.5, 0.2, 1.5]), box('col_wall_a_y1', [5, 3.2, 1.5], [5.5, 0.2, 1.5]),
      box('col_wall_ab_0', [10, -2, 1.5], [0.2, 1, 1.5]), box('col_wall_ab_1', [10, 2, 1.5], [0.2, 1, 1.5]), // (a doorway 2 m wide at x 10)
      box('col_door_b_1', [10, 0, 1.5], [0.1, 1, 1.5]),
      box('col_pillar', [4, 2, 1.5], [0.4, 0.4, 1.5]),
      box('col_kerb', [7, -2, 0.1], [0.3, 0.3, 0.1]), // (under a step: walked over)
    ];
  });
  return r.asset.collision;
}

test('floors: the highest under the feet within reach; a ramp\'s height along it; nothing where there is no floor', async () => {
  const W = collisionWorld([await rooms()]);
  assert.equal(W.floors.length, 4);
  assert.ok(Math.abs(floorAt(W, 5, 0, 1).z) < 1e-5);
  assert.ok(Math.abs(floorAt(W, 23, 0, 2).z - 0.5) < 1e-4, 'half way up the ramp');
  assert.equal(floorAt(W, 23, 0, 0.2), null, 'too high above the feet to step on');
  assert.equal(floorAt(W, 5, 10, 5), null);
  assert.equal(W.solids.length, 7);
});

test('a body is pushed sideways out of a wall, steps over a kerb, and a door blocks only while shut', async () => {
  const W = collisionWorld([await rooms()]), body = GLB_WALK;
  const p = pushWalker(W, 4.5, 2, 0, body);
  assert.ok(Math.hypot(p.dx, p.dy) > 0.1 && !p.stuck, 'out of the pillar');
  assert.ok(Math.abs(4.5 + p.dx - 4) >= 0.4 + body.r - 0.02 || Math.abs(2 + p.dy - 2) >= 0.4 + body.r - 0.02);
  const k = pushWalker(W, 7, -2, 0, body);
  assert.ok(Math.hypot(k.dx, k.dy) < 1e-6, 'a kerb under the step height is walked over');
  const shut = pushWalker(W, 10, 0, 0, body, () => false), open = pushWalker(W, 10, 0, 0, body, (n) => n === 'col_door_b_1');
  assert.ok(Math.hypot(shut.dx, shut.dy) > 0.1);
  assert.ok(Math.hypot(open.dx, open.dy) < 1e-6);
  // a box's push: outside, along the nearest point; inside, out of the nearest face
  const s = W.solids.find((q) => q.name === 'col_pillar');
  assert.ok(pushFromBox(s, [5, 2, 1], 0.2) === null);
  const v = pushFromBox(s, [4.3, 2, 1], 0.2);
  assert.ok(v[0] > 0.29 && v[0] < 0.31 && Math.abs(v[1]) < 1e-9, `${v}`);
});

test('a ship\'s sphere is pushed out of the solids along the shortest way, and says what it hit', async () => {
  const W = collisionWorld([await rooms()]);
  const r = pushSphere(W, [4, 2, 3.5], 1);
  assert.ok(Math.abs(r.push[2] - 0.5) < 1e-6 && Math.hypot(r.push[0], r.push[1]) < 1e-6, `up and out of the pillar's top (3 m): ${r.push}`);
  assert.ok(r.hit.includes('col_pillar'));
  assert.deepEqual(pushSphere(W, [50, 50, 50], 1).push, [0, 0, 0]);
});

test('the walker: across a doorway into the next room, up a ramp, stopped by walls and an edge, held by a shut door', async () => {
  const shape = await rooms(), W = collisionWorld([shape]);
  let doorOpen = true;
  const walker = new GlbWalker(() => W, () => doorOpen);
  assert.ok(walker.place([2, 0, 0.3], 0));
  for (let i = 0; i < 300 && walker.x < 28; i++) walker.step(0.1, { fwd: 1, side: walker.y > 0.3 ? -0.3 : walker.y < -0.3 ? 0.3 : 0 });
  assert.ok(walker.x > 27.5, `walked through to the top: ${walker.x}`);
  assert.ok(Math.abs(walker.z - 1) < 1e-3, `on the top floor: ${walker.z}`);
  // back the other way and off the end: the top floor ends at x 32 with nothing beyond: stopped at the edge
  walker.yaw = 0;
  for (let i = 0; i < 100; i++) walker.step(0.1, { fwd: 1 });
  assert.ok(walker.x < 32.1 && walker.x > 31, `held at the edge: ${walker.x}`);
  // a wall: straight at it, held off by the body's radius
  walker.place([5, 0, 0.3], Math.PI / 2);
  for (let i = 0; i < 60; i++) walker.step(0.1, { fwd: 1 });
  assert.ok(walker.y < 3 - GLB_WALK.r + 0.05 && walker.y > 2, `held off the wall: ${walker.y}`);
  // the door shut: held in room a
  doorOpen = false;
  walker.place([8, 0, 0.3], 0);
  for (let i = 0; i < 60; i++) walker.step(0.1, { fwd: 1 });
  assert.ok(walker.x < 10 - 0.1 - GLB_WALK.r + 0.05, `held by the shut door: ${walker.x}`);
  doorOpen = true;
  for (let i = 0; i < 60; i++) walker.step(0.1, { fwd: 1 });
  assert.ok(walker.x > 11, 'and through once it opens');
  void placed; void yawR; void GAME;
});
