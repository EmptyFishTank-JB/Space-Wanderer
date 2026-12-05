// The Huygens Carrier (carrier.js): a second aerostat over Mavis 1102. Its pads land on, its envelopes and deck solid;
// its traffic keeps to its own pads and clear of its envelopes; the Keel Gallery under its deck walked end to end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { aerostatsOf, aerostatById, aerostatNear, kindOf } from '../src/flight/aerostat.js';
import { CARRIER, CARRIER_PADS, carrierMesh } from '../src/flight/carrier.js';
import { spireVisit, spirePadsBusy, spireLegAt } from '../src/flight/spiretraffic.js';
import { requestDocking } from '../src/flight/craft.js';
import { keelLayout, keelSpot, keelArrival } from '../src/walk/keel.js';
import { buildWorld, walkable } from '../src/walk/world.js';

const setup = () => { const s = fresh('carrier-a'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space); return { sc: systemScene(seed, at.systemId, data.space, 0), sys: at.systemId }; };

test('two aerostats over Mavis 1102: the spire and the carrier, apart, each with its pads', () => {
  const { sc } = setup(), all = aerostatsOf(sc), hc = aerostatById(sc, 'huygens');
  assert.deepEqual(all.map((a) => a.id), ['sagan', 'huygens']);
  assert.equal(hc.pads.length, 5);
  assert.ok(v3.len(v3.sub(all[0].P, hc.P)) > 500, 'far apart');
  assert.ok(carrierMesh().length > 1500 && carrierMesh().some((p) => p.spin), 'detailed, its fans turning');
});

test('a ship lands on a carrier pad gear down and slow; its envelopes and deck keep it out; docking clears a free pad', () => {
  const { sc, sys } = setup(), hc = aerostatById(sc, 'huygens'), K = kindOf(hc), pad = CARRIER_PADS[2];
  const craft = (x, y, z, v = [0, 0, 0]) => ({ p: hc.L(x, y, z), v, gear: true, u: hc.u, spec: { clear: 0.003 }, fr: { kind: 'spin', id: hc.body.id }, mode: 'normal' });
  const c = craft(pad.x + 10, pad.y - 5, 1, v3.mul(hc.u, -0.002));
  assert.deepEqual(K.contact(hc, c, {}), { landed: true, pad: 3 });
  const e = craft(0, CARRIER.env.y, CARRIER.env.z + 20);
  K.contact(hc, e, {});
  const d = v3.sub(e.p, hc.P), yy = v3.dot(d, hc.r) * 1000 - CARRIER.env.y, zz = v3.dot(d, hc.u) * 1000 - CARRIER.env.z;
  assert.ok(Math.hypot(yy, zz) >= CARRIER.env.r, 'pushed out of the envelope');
  const u = craft(0, 0, -20); K.contact(hc, u, {}); assert.ok(v3.dot(v3.sub(u.p, hc.P), hc.u) * 1000 < -CARRIER.deck.depth, 'out under the deck');
  const near = craft(0, 0, 2000);
  assert.equal(aerostatNear(sc, near).id, 'huygens');
  sc.t = 500;
  const busy = spirePadsBusy(sys, 500, 300, hc), r = requestDocking(sc, near, [], (ap) => spirePadsBusy(sys, 500, 300, ap));
  if (busy.length < 5) assert.ok(near.dockSpire && !busy.includes(near.dockSpire) && near.spireId === 'huygens', r);
});

test("the carrier's traffic: its own pads, one ship a pad, never through its envelopes", () => {
  const ap = { id: 'huygens', kind: 'carrier' }, E = CARRIER.env;
  for (let t = 0; t < 4000; t += 9) {
    const down = [];
    for (let k = Math.floor((t - 700) / 110); k <= Math.floor(t / 110); k++) { const v = spireVisit('z', k, ap); if (t >= v.t.app && t < v.t.jump) down.push(v.pad); }
    assert.equal(new Set(down).size, down.length);
  }
  for (let k = 0; k < 30; k++) {
    const v = spireVisit('z', k, ap);
    assert.ok(v.id.startsWith('npc:huygens') && v.pad >= 1 && v.pad <= 5);
    for (let t = v.t.in; t < v.t.gone; t += 0.5) {
      const [x, y, z] = spireLegAt(v, t).p;
      for (const s of [-1, 1]) { const xc = Math.max(E.x0 - E.tail, Math.min(E.x1 + E.nose, x)); assert.ok(Math.hypot(x - xc, y - s * E.y, z - E.z) > E.r, `through an envelope, visit ${k} at ${t}`); }
    }
  }
});

test('the Keel Gallery: walked end to end, its lifts and counters stood at', () => {
  const L = keelLayout({ id: 'huygens', name: 'Huygens Carrier' }, 4), W = buildWorld(L, {});
  assert.deepEqual(W.problems, []);
  for (let n = 1; n <= 5; n++) { const a = keelArrival(n); assert.ok(walkable(W, 'deck', a.x, a.y)); assert.deepEqual({ kind: keelSpot(a.x, a.y).kind, pad: keelSpot(a.x, a.y).pad }, { kind: 'gate', pad: n }); }
  assert.ok(!walkable(W, 'deck', 0, 7.2) && !walkable(W, 'deck', 0, 0));
  assert.ok(L.npcs.some((q) => q.role === 'bartender') && L.npcs.filter((q) => q.route).length >= 6);
});
