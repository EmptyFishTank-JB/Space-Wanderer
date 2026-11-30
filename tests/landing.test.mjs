// Every ship can set down on a pad: its collision box fits its hull (and isn't
// taller than it), so resting on its gear the box clears the deck; and the
// docking computer takes each type in and down, without a scrape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, stationFrame, v3, GUEST } from '../src/flight/world3d.js';
import { makeCraft, flyStep } from '../src/flight/craft.js';
import { dockingStep } from '../src/flight/autopilot.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { shipTypeMesh } from '../src/flight/models.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const yard = Object.values(SHIP_TYPES).filter((t) => t.id !== 'survey');

test('each shipyard ship\'s box fits its hull, and resting on its gear clears the deck', () => {
  for (const T of yard) {
    const pts = shipTypeMesh(T.id).flatMap((p) => p.pts), { box, boxC, clear } = T.spec;
    for (let i = 0; i < 3; i++) {
      const lo = Math.min(...pts.map((q) => q[i])), hi = Math.max(...pts.map((q) => q[i]));
      assert.ok(Math.abs(boxC[i] - box[i] - lo) < 1.2 && Math.abs(boxC[i] + box[i] - hi) < 1.2, `${T.id}: the box on axis ${i} (${(boxC[i] - box[i]).toFixed(1)}..${(boxC[i] + box[i]).toFixed(1)}) fits the hull (${lo.toFixed(1)}..${hi.toFixed(1)})`);
    }
    assert.ok(clear * 1000 + boxC[2] - box[2] >= 0, `${T.id}: the box's bottom clears the deck on its gear`);
  }
});

test('the docking computer sets every ship type down on its pad', () => {
  const s = fresh('landing-tests');
  const sys = [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)].find((c) => stationIn(s.space.galaxySeed, c.id, data.space));
  for (const T of Object.values(SHIP_TYPES)) {
    const sc = systemScene(s.space.galaxySeed, sys.id, data.space, 3e6), st = sc.station, fr0 = stationFrame(st, 0);
    const c = makeCraft('ship', [0, 0, 0], v3.add(v3.mul(st.axis, -1), [0.2, 0.1, 0]), [0.3, 0.5, 0.8], { kind: 'body', id: st.host });
    c.type = T.id; c.spec = T.spec; c.dock = GUEST[1];
    c.p = v3.sub(v3.add(st.c, v3.add(v3.mul(st.axis, 6), v3.mul(fr0.u, 0.3))), sc.byId[st.host].c);
    let hits = 0;
    for (let i = 0; i < 40000 && c.mode !== 'docked'; i++) { sc.t += 0.05; const ap = dockingStep(sc, c, 0.05); flyStep(sc, c, ap ? ap.input : I, 0.05); if (c.shake === 0.5) hits++; }
    assert.equal(c.mode, 'docked', `${T.id}: ${c.msg}`);
    assert.equal(hits, 0, `${T.id}: never touched the station`);
  }
});
