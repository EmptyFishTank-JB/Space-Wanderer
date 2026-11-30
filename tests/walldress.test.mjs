// A wall's dressing (the concourse's posters, the office's screens, the bar's
// sconces, the outfitter's tool boards, the lounge's pictures, the gate's
// departures board) is kept off the doors and windows and the signs over them:
// the station's doors are tall enough for every people, and reach up into it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { concourseLayout } from '../src/walk/concourse.js';
import { buildWorld } from '../src/walk/world.js';
import { dressingSpots, DRESSING } from '../src/render/rooms.js';

const PPM = 32, PAD = 12;

test('no wall dressing in a concourse sits on a door, a window or a sign', () => {
  let placed = 0;
  for (const seed of [1, 7, 42, 99]) {
    const L = concourseLayout({ id: `stn-${seed}`, name: 'Ibarra Station', faction: 'meridian' }, seed), W = buildWorld(L, data);
    const role = Object.fromEntries(L.rooms.map((r) => [r.id, r.role]));
    for (const r of Object.values(W.rooms)) {
      const d = DRESSING[role[r.id]];
      if (!d) continue;
      const [step, half] = d;
      for (const w of r.walls) {
        const lenPx = Math.round(w.len * PPM), k = lenPx / w.len, ops = (r.openings[w.side] || []).map((o) => [o.s0 * k, o.s1 * k]);
        const spots = dressingSpots(0, lenPx, step, half, ops);
        for (const { c } of spots) {
          assert.ok(c - half >= 0 && c + half <= lenPx, `${r.id} ${w.side}: off the wall at ${c}`);
          for (const [a, b] of ops) assert.ok(c + half <= a - PAD || c - half >= b + PAD, `${r.id} ${w.side}: dressing at ${c} px on an opening ${a}-${b}`);
        }
        // and a wall with room for it still has its dressing
        const nominal = Math.max(0, Math.ceil((lenPx - 12 - step / 2) / step));
        assert.equal(spots.length, nominal, `${r.id} ${w.side}: lost some of its dressing`);
        placed += spots.length;
      }
    }
  }
  assert.ok(placed > 100);
});

test('dressing slides to the nearer side of a door, and drops out only when there is no room', () => {
  // a poster due at 75 px on a door 60-90: moved off it, the nearer way
  const [s] = dressingSpots(0, 150, 150, 13, [[60, 90]]);
  assert.ok(s && (s.c + 13 <= 48 || s.c - 13 >= 102));
  // a wall that's all door has none
  assert.equal(dressingSpots(0, 150, 150, 13, [[0, 150]]).length, 0);
  // no doors: evenly spaced, where they always were
  assert.deepEqual(dressingSpots(0, 600, 150, 13).map((q) => q.c), [75, 225, 375, 525]);
});
