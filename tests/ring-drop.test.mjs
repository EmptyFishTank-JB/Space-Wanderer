// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// Gravity drive into a world's rings: dropped out short of them when closing on their plane; let go heading away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { neighbors } from '../src/space/galaxy.js';
import { ringOf, ringDensity, sitesInSystem } from '../src/flight/rings.js';
import { makeCraft, flyStep } from '../src/flight/craft.js';

function ringed() {
  const s = fresh('rings-tests'), seed = s.space.galaxySeed;
  for (const c of [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 60, data.space)]) {
    const sc = systemScene(seed, c.id, data.space, 3e6), sites = sitesInSystem(sc);
    if (sites.length && ringOf(sc, sites[0].ring.body)) return { sc, ring: ringOf(sc, sites[0].ring.body) }; // (a planet's ring, not a belt's site)
  }
  throw new Error('no ringed world near');
}
const input = { pitch: 0, yaw: 0, roll: 0, throttle: 0.5, up: 0, side: 0, fwd: 0 };

test('closing on a ring\'s plane in gravitational cruise drops you out; heading away from it does not', () => {
  const { sc, ring } = ringed();
  // over the band's thickest part, 100 km above the plane
  let rr = ring.inner + (ring.outer - ring.inner) * 0.3;
  for (let k = 0.3; k < 0.9 && ringDensity(ring, rr) < 0.2; k += 0.05) rr = ring.inner + (ring.outer - ring.inner) * k;
  const at = v3.add(ring.body.c, v3.add(v3.mul(ring.e1, rr), v3.mul(ring.axis, 100)));
  const down = makeCraft('ship', at, v3.mul(ring.axis, -1), ring.e1);
  Object.assign(down, { mode: 'gravity', sc: 30, throttle: 0.5, fuel: 1 });
  flyStep(sc, down, input, 0.05);
  assert.equal(down.mode, 'normal');
  const up = makeCraft('ship', at, ring.axis, ring.e1);
  Object.assign(up, { mode: 'gravity', sc: 30, throttle: 0.5, fuel: 1 });
  flyStep(sc, up, input, 0.05);
  assert.equal(up.mode, 'gravity');
});
