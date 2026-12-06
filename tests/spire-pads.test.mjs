// An aerostat's pads as the pilot asks for one: taken only while a visiting ship is on one or coming down to it (until
// it lifts off), so a pad is given whenever one's free; the old look far ahead took every pad nearly all the time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spirePadsTaken, spireVisitsAt } from '../src/flight/spiretraffic.js';

const KINDS = [[{ id: 'sagan', kind: 'spire' }, 4], [{ id: 'huygens', kind: 'carrier' }, 5]];

test('an aerostat always has a pad to give: never all of them taken', () => {
  for (const [ap, n] of KINDS) {
    let worst = 0;
    for (let t = 0; t < 60000; t += 13) worst = Math.max(worst, spirePadsTaken('sys-a', t, ap).length);
    assert.ok(worst < n, `${ap.id}: at most ${worst} of ${n} taken`);
  }
});

test('a pad given is one no ship is on or coming down to now', () => {
  for (const [ap] of KINDS) {
    for (let t = 0; t < 20000; t += 41) {
      const taken = spirePadsTaken('sys-b', t, ap);
      for (const v of spireVisitsAt('sys-b', t, ap)) if (t < v.t.out) assert.ok(taken.includes(v.pad), `${ap.id} at ${t}: pad ${v.pad} has a ship on it or coming down`);
    }
  }
});
