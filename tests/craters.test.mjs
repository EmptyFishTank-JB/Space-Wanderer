// Craters in the ground where the texture paints them: a bowl at each, its rim standing above its floor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, relief, slopeAt, v3, rotate } from '../src/flight/world3d.js';
import { neighbors } from '../src/space/galaxy.js';
import { craterSpots } from '../src/render/celestial.js';

function cratered() {
  const s = fresh('craters'), seed = s.space.galaxySeed;
  for (const c of [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 60, data.space)]) {
    const sc = systemScene(seed, c.id, data.space, 1e6);
    const b = sc.bodies.find((x) => x.relief > 0 && x.b && craterSpots(x.b, x.texSeed).length && !x.seas);
    if (b) return b;
  }
  throw new Error('no cratered world near');
}

test('the ground dips where the texture paints a crater, its rim above its floor', () => {
  const b = cratered(), [e1, e2, ax] = b.basis;
  let deeper = 0;
  const spots = craterSpots(b.b, b.texSeed);
  for (const { c, rad } of spots) {
    const n = v3.norm(v3.add(v3.add(v3.mul(e1, c[0]), v3.mul(e2, c[2])), v3.mul(ax, c[1])));
    const side = v3.norm(v3.cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    const at = (k) => rotate(n, side, rad * k);
    if (relief(b, at(0.92)) > relief(b, n)) deeper++;
  }
  assert.ok(deeper >= spots.length * 0.7, `rims over floors: ${deeper} of ${spots.length}`);
  assert.ok(slopeAt(b, v3.norm([0.3, 0.4, 0.86])) >= 0);
});
