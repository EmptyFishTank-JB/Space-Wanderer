// A shipyard ship's rooms to walk: the layout builds with no problems, every
// room is reached from the cockpit, the seat, the airlock and the rover bay are
// where you can stand, and a walker gets from the seat back to the airlock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { interiorLayout } from '../src/walk/shipint.js';
import { buildWorld, walkable, roomAt } from '../src/walk/world.js';
import { Walker } from '../src/walk/walker.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';

for (const id of ['kestrel', 'courser']) {
  const T = SHIP_TYPES[id];
  test(`the ${T.name}'s rooms build, all reached from the cockpit, only what a lone pilot needs`, () => {
    const L = interiorLayout(T), w = buildWorld(L, data);
    assert.deepEqual(w.problems, []);
    const ids = Object.keys(w.rooms);
    assert.ok(ids.length >= 4 && ids.length <= 6, `${ids.length} rooms`);
    const seen = new Set([L.spots.seat.room]), q = [L.spots.seat.room];
    while (q.length) for (const n of w.links[q.shift()]) if (!seen.has(n)) { seen.add(n); q.push(n); }
    assert.deepEqual(ids.filter((r) => !seen.has(r)), []);
    for (const [name, sp] of Object.entries(L.spots)) {
      assert.ok(walkable(w, 'deck', sp.x, sp.y), `${name} stands in a wall`);
      assert.equal(roomAt(w, 'deck', sp.x, sp.y).id, sp.room, name);
    }
    assert.equal(!!L.spots.roverbay, T.rover, 'a rover bay where the ship carries a rover');
    assert.ok(ids.some((r) => /hold/.test(r)) && ids.some((r) => /lock/.test(r)) && ids.some((r) => /cockpit/.test(r)));
  });

  test(`in the ${T.name}, a walker gets from the seat to the airlock`, () => {
    const L = interiorLayout(T), w = buildWorld(L, data);
    for (const d of w.doors) d.open = 1;
    const k = new Walker(w);
    const s = L.spots.seat, lk = L.spots.lock;
    k.place(s.room, s.x, s.y);
    const passage = Object.values(w.rooms).find((r) => /passage/.test(r.id));
    const door = (a, b) => L.doors.find((d) => d.between.includes(a) && d.between.includes(b)).at;
    const d1 = door(s.room, passage.id), d2 = door(passage.id, lk.room);
    const path = [[d1[0] + 0.6, d1[1]], [d1[0] - 0.6, d1[1]], [d2[0], 0], [d2[0], d2[1]], [lk.x, lk.y]];
    for (const [x, y] of path) for (let i = 0; i < 30 * 8 && Math.hypot(x - k.x, y - k.y) > 0.3; i++) { k.yaw = Math.atan2(y - k.y, x - k.x); k.step(1 / 30, { fwd: 1 }); }
    assert.equal(k.room.id, lk.room);
    assert.ok(Math.hypot(k.x - lk.x, k.y - lk.y) < 0.6);
  });
}
