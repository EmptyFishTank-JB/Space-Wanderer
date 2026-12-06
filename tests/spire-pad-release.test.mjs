// An aerostat's pad comes free for docking once the ship that was on it has lifted off and flown clear of the pad and
// a small radius round its middle; until then (coming down, sitting, lifting off over it) it's taken.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spireVisit, spirePadsTaken, spireLegAt, PAD_CLEAR_M } from '../src/flight/spiretraffic.js';
import { AERO_KINDS } from '../src/flight/aerostat.js';

for (const ap of [{ id: 'sagan', kind: 'spire' }, { id: 'huygens', kind: 'carrier' }]) {
  test(`${ap.id}: a pad's taken while its ship comes down, sits and lifts off over it; free once it's clear`, () => {
    const K = AERO_KINDS[ap.kind], R = K.padR() + PAD_CLEAR_M;
    for (let k = 2; k < 12; k++) {
      const v = spireVisit('sys-r', k, ap), P = K.pads()[v.pad - 1];
      const dist = (t) => { const q = spireLegAt(v, t).p; return Math.hypot(q[0] - P.x, q[1] - P.y, q[2] - K.padTop()); };
      for (const t of [v.t.in + 1, v.t.pad - 5, v.t.pad + 10, v.t.out - 1, v.t.out + 0.5]) assert.ok(spirePadsTaken('sys-r', t, ap).includes(v.pad), `visit ${k}: pad ${v.pad} taken at ${(t - v.t.in).toFixed(0)} s`);
      let t = v.t.out;
      while (dist(t) < R && t < v.t.jump) t += 0.25;
      assert.ok(t < v.t.out + 40, `visit ${k}: clear of the pad within 40 s of lifting off`);
      assert.ok(!spirePadsTaken('sys-r', t + 0.25, ap).includes(v.pad), `visit ${k}: pad ${v.pad} free once the ship's ${dist(t + 0.25).toFixed(0)} m off (over ${R} m)`);
    }
  });
}
