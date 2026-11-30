// A station's concourse to walk: the layout builds into a walkable world with
// no problems, every room can be reached from the pad gate, its people stand
// somewhere they can stand, and the same station always looks the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { concourseLayout } from '../src/walk/concourse.js';
import { buildWorld, walkable, roomAt } from '../src/walk/world.js';
import { Walker } from '../src/walk/walker.js';

const station = { id: 'stn-test', name: 'Ibarra Station', faction: 'meridian' };
const built = (st = station, seed = 7) => { const L = concourseLayout(st, seed); return { L, w: buildWorld(L, data) }; };

test('the concourse builds with no problems and every room is reached from the pad gate', () => {
  const { w } = built();
  assert.deepEqual(w.problems, []);
  for (const id of ['cc_gate', 'cc_hall', 'cc_board', 'cc_outfit', 'cc_bar', 'cc_lounge']) assert.ok(w.rooms[id], `${id} missing`);
  const seen = new Set(['cc_gate']), q = ['cc_gate'];
  while (q.length) for (const n of w.links[q.shift()]) if (!seen.has(n)) { seen.add(n); q.push(n); }
  assert.deepEqual(Object.keys(w.rooms).filter((r) => !seen.has(r)), []);
});

test('everyone on the concourse stands on the floor of their own room, with something to say', () => {
  const { L, w } = built();
  assert.ok(L.npcs.length >= 8);
  for (const p of L.npcs) {
    assert.ok(walkable(w, 'concourse', p.at[0], p.at[1]), `${p.name} stands in a wall`);
    assert.equal(roomAt(w, 'concourse', p.at[0], p.at[1]).id, p.room, p.name);
    assert.ok(p.lines.length > 0 && p.name && p.look.skin, p.name);
  }
  for (const role of ['bartender', 'clerk', 'outfitter']) assert.ok(L.npcs.some((p) => p.role === role), role);
});

test('a walker from the gate can walk the hall to the contracts office', () => {
  const { w } = built();
  for (const d of w.doors) d.open = 1; // the view opens each door as you come up to it
  const k = new Walker(w);
  k.place('cc_gate', 1.4, 3);
  const path = [[7, 3], [10, 3], [19, 3], [19, 7.5], [19, 11]];
  for (const [x, y] of path) for (let i = 0; i < 30 * 8 && Math.hypot(x - k.x, y - k.y) > 0.3; i++) { k.yaw = Math.atan2(y - k.y, x - k.x); k.step(1 / 30, { fwd: 1 }); }
  assert.equal(roomAt(w, 'concourse', k.x, k.y).id, 'cc_board');
});

test('the same station has the same concourse, and another station a different one', () => {
  const a = concourseLayout(station, 7), b = concourseLayout(station, 7);
  assert.deepEqual(a, b);
  const other = concourseLayout({ ...station, id: 'stn-other', name: 'Corvo Port' }, 7);
  assert.notDeepEqual(other.npcs.map((p) => p.name), a.npcs.map((p) => p.name));
  assert.match(a.rooms.find((r) => r.id === 'cc_hall').info, /Meridian Compact/);
});

test('the bay gallery looks out through glass, and the infirmary has its medic', () => {
  const { L, w } = built();
  assert.ok(w.rooms.cc_view && w.rooms.cc_med, 'the gallery and the infirmary');
  const glass = w.rooms.cc_view.openings.x1.find((o) => o.kind === 'window');
  assert.ok(glass && glass.s1 - glass.s0 > 15, 'a wall of glass');
  assert.ok(w.rooms.cc_view.solids.some((s) => s.kind === 'rail'), 'a rail along it');
  assert.ok(L.npcs.some((q) => q.role === 'medic' && q.room === 'cc_med'));
  // both reached from the hall
  for (const id of ['cc_view', 'cc_med']) assert.ok(L.doors.some((d) => d.between.includes(id) && d.between.includes('cc_hall')), id);
});
