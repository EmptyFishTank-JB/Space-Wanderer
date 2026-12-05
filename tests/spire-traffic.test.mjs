// Traffic at Sagan Spire (spiretraffic.js): ships drop in, land on its pads, stay, climb away and jump; never two on
// a pad at once, never through the spire; and the pad you're given is one they leave alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { spireOf, SPIRE, SPIRE_PADS } from '../src/flight/aerostat.js';
import { spireVisit, spireVisitsAt, spireLegAt, spirePadsBusy, spireTrafficAt } from '../src/flight/spiretraffic.js';
import { requestDocking } from '../src/flight/craft.js';

const setup = () => { const s = fresh('spire-t'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space); return { sc: systemScene(seed, at.systemId, data.space, 0), sys: at.systemId }; };

test('visits are a pure function of time, and no two ships hold one pad at once', () => {
  assert.deepEqual(spireVisit('x', 7), spireVisit('x', 7));
  for (let t = 0; t < 6000; t += 7) {
    const down = spireVisitsAt('x', t).filter((v) => t >= v.t.app && t < v.t.jump).map((v) => v.pad);
    assert.equal(new Set(down).size, down.length, `pads shared at ${t}`);
  }
});

test('a visit sits on its pad while docked, and its path never goes through the spire', () => {
  const S = SPIRE, E = S.env;
  for (let k = 0; k < 40; k++) {
    const v = spireVisit('y', k), pad = SPIRE_PADS[v.pad - 1];
    const L = spireLegAt(v, (v.t.pad + v.t.out) / 2);
    assert.equal(L.phase, 'docked');
    assert.ok(Math.hypot(L.p[0] - pad.x, L.p[1] - pad.y) < 1 && L.p[2] > S.pad.top);
    for (let t = v.t.in; t < v.t.gone; t += 0.5) {
      const [x, y, z] = spireLegAt(v, t).p, rr = Math.hypot(x, y);
      assert.ok((rr / (E.rx + 20)) ** 2 + ((z - E.z) / (E.rz + 20)) ** 2 > 1, `through the envelope, visit ${k} at ${t}`);
      assert.ok(!(rr < S.deck.r + 20 && z < S.tower.z1 && z > S.funnel.z1), `through the tower, visit ${k} at ${t}`);
      for (const q of SPIRE_PADS) if (q.n !== v.pad) assert.ok(Math.hypot(x - q.x, y - q.y) > S.pad.r || Math.abs(z - S.pad.top) > 60, `over another pad, visit ${k}`);
    }
  }
});

test('the spire gives you a pad its traffic leaves alone, and the traffic is in the world near the spire', () => {
  const { sc, sys } = setup(), sp = spireOf(sc);
  for (const t of [0, 400, 1234, 5000]) {
    sc.t = t;
    const busy = spirePadsBusy(sys, t), c = { fr: { kind: 'spin', id: sp.body.id }, p: sp.L(0, 2000, 500), mode: 'normal' };
    const r = requestDocking(sc, c, [], busy);
    if (busy.length < 4) assert.ok(c.dockSpire && !busy.includes(c.dockSpire), r);
    else assert.ok(!c.dockSpire && /all pads/.test(r));
  }
  sc.t = 3000;
  const ships = spireTrafficAt(sc, sp, sys, 3000);
  assert.ok(ships.length > 0);
  for (const n of ships) { assert.ok(v3.len(v3.sub(n.p, sc.byId[sp.body.id].c)) < sp.body.R + 40); assert.ok(Math.abs(v3.len(n.f) - 1) < 1e-6); }
});
