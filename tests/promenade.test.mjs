// The Spire Ring Promenade (walk/promenade.js): a ring walked all the way round, its gates toward the real pads, its
// counters where the actions find them, its glass and inner wall solid.
import test from 'node:test';
import assert from 'node:assert/strict';
import { promenadeLayout, promenadeSpot, wedgeOf, RING, GATE_AT } from '../src/walk/promenade.js';
import { buildWorld, walkable } from '../src/walk/world.js';
import { Walker } from '../src/walk/walker.js';
import { SPIRE_PADS } from '../src/flight/aerostat.js';

const L = promenadeLayout({ id: 'sagan', name: 'Sagan Spire' }, 3, { crew: [] });

test('the promenade is a ring of wedges, open each to the next, drawn as a hull is', () => {
  assert.equal(L.rooms.length, RING.N);
  assert.equal(L.portals.length, RING.N);
  assert.ok(L.mesh.polys.length > 400 && L.mesh.polys.every((p) => p.uv && p.tex && p.mid));
  const W = buildWorld(L, {});
  assert.deepEqual(W.problems, []);
  // walked all the way round, and nobody through the glass or the core
  const w = new Walker(W);
  w.place(wedgeOf(0.05), 22.5, 1);
  let total = 0, prev = Math.atan2(w.y, w.x);
  for (let i = 0; i < 2500; i++) {
    const a = Math.atan2(w.y, w.x), r = Math.hypot(w.x, w.y);
    w.yaw = a + Math.PI / 2 + (r < 22.5 ? -0.15 : r > 23.5 ? 0.15 : 0);
    w.step(0.05, { fwd: 1 });
    const b = Math.atan2(w.y, w.x); let d = b - prev; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; total += d; prev = b;
  }
  assert.ok(total > 2 * Math.PI, `round the ring: ${total}`);
  assert.ok(!walkable(W, 'deck', RING.ro + 0.5, 0) && !walkable(W, 'deck', RING.ri - 0.5, 0));
});

test('each gate faces its own pad, and the counters are where the actions look for them', () => {
  GATE_AT.forEach((a, i) => { const p = SPIRE_PADS[i]; assert.ok(Math.abs(Math.atan2(p.y, p.x) - Math.atan2(Math.sin(a), Math.cos(a))) < 1e-9); });
  const s = L.spots;
  s.gates.forEach((g) => assert.deepEqual(promenadeSpot(...g.at), { kind: 'gate', pad: g.pad }));
  for (const k of ['board', 'bar', 'market', 'outfit', 'crew']) assert.equal(promenadeSpot(...s[k]).kind, k);
  assert.equal(promenadeSpot(23, 9), null);
  const W = buildWorld(L, {});
  for (const k of ['board', 'bar', 'market', 'outfit', 'crew']) assert.ok(walkable(W, 'deck', ...s[k]), `${k} can be stood at`);
  assert.ok(L.npcs.some((q) => q.role === 'bartender') && L.npcs.filter((q) => q.route).length >= 8);
});
