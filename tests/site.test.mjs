// An infiltration site: every job's site builds into a walkable world with no
// problems, everything reached from the lock, the job's room behind its lock,
// the guards standing where they can stand, and the same job always the same site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { siteLayout, armSite, OPS, OP_IDS } from '../src/walk/site.js';
import { buildWorld, walkable, roomAt } from '../src/walk/world.js';

const port = (kind = 'station') => ({ id: kind === 'base' ? 'base:7' : 'stn:7', name: 'Ibarra Station', faction: 'meridian', kind });
const built = (op, seed = 3, kind = 'station', level = 2) => { const L = siteLayout({ seed, port: port(kind), op, level, id: `job${seed}` }); const w = buildWorld(L, data); armSite(w, L); return { L, w }; };

test('every job makes a site with no problems, every room reached from the lock', () => {
  for (const op of OP_IDS) for (const seed of [1, 2, 3, 4, 5]) for (const kind of ['station', 'base']) {
    const { L, w } = built(op, seed, kind);
    assert.deepEqual(w.problems, [], `${op} ${seed} ${kind}`);
    const seen = new Set(['st_lock']), q = ['st_lock'];
    while (q.length) for (const n of w.links[q.shift()]) if (!seen.has(n)) { seen.add(n); q.push(n); }
    assert.deepEqual(Object.keys(w.rooms).filter((r) => !seen.has(r)), [], `${op} ${seed}: rooms cut off`);
    // the job's room is the op's, behind a door with the op's lock
    const goal = w.rooms[L.site.goal.room];
    assert.equal(goal.id, `st_${OPS[op].room}`);
    const gd = w.doors.filter((d) => d.a === goal.id || d.b === goal.id);
    assert.equal(gd.length, 1, 'one way in');
    assert.equal(gd[0].lock, OPS[op].lock);
    assert.ok(w.rooms.st_security && L.site.lockers.length && L.site.consoles.length);
    assert.ok(L.rooms.length >= 14, `${op} ${seed}: only ${L.rooms.length} rooms`);
  }
});

test('the guards stand on the floor of their own rooms, armed, one of them at the job\'s door', () => {
  for (const op of OP_IDS) {
    const { L, w } = built(op, 7);
    assert.ok(L.site.guards.filter((g) => !g.target).length >= 4);
    for (const g of L.site.guards) {
      for (const p of [g.post, ...g.route].filter(Boolean)) {
        assert.ok(walkable(w, 'site', p.x, p.y), `${op}: ${g.name} at ${p.x.toFixed(1)},${p.y.toFixed(1)} stands in a wall`);
        assert.equal(roomAt(w, 'site', p.x, p.y).id, p.room, `${op}: ${g.name}`);
      }
      if (!g.target) assert.ok(['tack', 'arc'].includes(g.weapon) && g.hp > 0);
    }
    assert.equal(L.site.guards[0].post.room, L.site.goal.room);
    // every guard (and the captive) is a person the walk can draw
    for (const q of L.npcs) assert.ok(q.person && q.look && q.name, q.id);
    if (op === 'rescue') assert.ok(L.npcs.some((q) => q.id === 'captive' && q.room === L.site.goal.room));
    if (op === 'eliminate') assert.ok(L.site.guards.some((g) => g.target && !g.weapon && g.post.room === L.site.goal.room));
  }
});

test('the same job always makes the same site; another job another', () => {
  const a = JSON.stringify(siteLayout({ seed: 9, port: port(), op: 'steal', level: 2, id: 'x' }));
  assert.equal(JSON.stringify(siteLayout({ seed: 9, port: port(), op: 'steal', level: 2, id: 'x' })), a);
  assert.notEqual(JSON.stringify(siteLayout({ seed: 9, port: port(), op: 'steal', level: 2, id: 'y' })), a);
});

test('the doors are locked as the layout says, and the props stand clear of the walls', () => {
  const { L, w } = built('data', 4);
  L.doors.forEach((d, i) => { const wd = w.doors.find((q) => q.id.startsWith(`door:${i}:`)); assert.equal(wd.lock, d.lock || 0); assert.equal(wd.locked, (d.lock || 0) > 0); });
  assert.ok(w.props.some((p) => p.id === 'goal' && p.kind === 'terminal'));
  for (const p of w.props) {
    const r = w.rooms[p.room];
    assert.ok(p.at[0] > r.x[0] && p.at[0] < r.x[1] && p.at[1] > r.y[0] && p.at[1] < r.y[1], `${p.name} outside ${r.id}`);
    assert.ok(!walkable(w, 'site', p.at[0], p.at[1]), `${p.name} is walked through`);
  }
});
