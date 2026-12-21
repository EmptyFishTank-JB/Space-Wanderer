// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// Ships in gravitational cruise: other pilots on their own errands between the
// system's places, made from the system and the clock alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { gravityCruiseAt } from '../src/flight/traffic.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';

function stationScene() {
  const s = fresh('supercruise-tests');
  for (const c of [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)]) {
    if (stationIn(s.space.galaxySeed, c.id, data.space)) return { scene: systemScene(s.space.galaxySeed, c.id, data.space, 3e6), id: c.id };
  }
  throw new Error('no station system near');
}

test('gravity drive ships are the same for the same system and moment', () => {
  const { scene, id } = stationScene();
  const a = gravityCruiseAt(scene, 3e6 + 100, id), b = gravityCruiseAt(scene, 3e6 + 100, id);
  assert.deepEqual(a, b);
});

test('gravity drive ships are on errands, between two different places, moving smoothly', () => {
  const { scene, id } = stationScene();
  let seen = 0;
  for (let t = 0; t < 1200; t += 30) {
    const now = gravityCruiseAt(scene, 3e6 + t, id), next = gravityCruiseAt(scene, 3e6 + t + 0.1, id);
    for (const sh of now) {
      seen++;
      assert.match(sh.id, /^sc:\d+:-?\d+$/);
      assert.ok(sh.name && sh.errand && sh.role, 'named, with a role and an errand');
      assert.notEqual(sh.from, sh.to);
      assert.ok(sh.p.every(Number.isFinite) && sh.speed >= 0);
      assert.ok(Math.abs(v3.len(sh.dir) - 1) < 1e-9);
      const later = next.find((x) => x.id === sh.id);
      if (later) {
        // a tenth of a second on, it has moved about as far as its speed says, along its course
        const step = v3.sub(later.p, sh.p), moved = v3.len(step), want = ((sh.speed + later.speed) / 2) * 0.1;
        assert.ok(Math.abs(moved - want) <= want * 0.02 + 1, `moved ${moved}, ${want} expected`);
        if (moved > 1) assert.ok(v3.dot(v3.norm(step), sh.dir) > 0.999);
      }
    }
  }
  assert.ok(seen > 20, `a station system has ships in gravitational cruise (${seen} seen)`);
});
