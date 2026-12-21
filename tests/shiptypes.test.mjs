// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The ships to own: their types and builds, the fleet kept with the record, buying, switching and selling at a port.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, FUEL_SC } from '../src/flight/craft.js';
import { damage } from '../src/flight/combat.js';
import { packSession, unpackSession } from '../src/flight/savegame.js';
import { SHIP_TYPES, FOR_SALE, typeOf, jumpFuelFor, fleetOf, activeShip, storedAt, buyShip, switchShip, sellShip } from '../src/flight/shiptypes.js';
import { newProfile } from '../src/flight/career.js';
import { npcMesh, kestrelMesh, courserMesh } from '../src/flight/models.js';
import { CLASSES } from '../src/flight/traffic.js';
import { cockpitMesh } from '../src/flight/cockpit.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const here = { system: 'sys1', port: 'stn1' }, there = { system: 'sys2', port: 'stn2' };

test('two ships for sale beside the survey ship, each its own build: the fighter tough and short-legged, the all-rounder roomy and fast', () => {
  assert.deepEqual(FOR_SALE.map((t) => t.id), ['linnet', 'latchwing', 'courser', 'kestrel']); // (the Linnet joined them, then the Latchwing, cheapest first)
  const K = SHIP_TYPES.kestrel, C = SHIP_TYPES.courser, S = SHIP_TYPES.survey;
  assert.ok(K.armor > C.armor && K.shieldK > C.shieldK && K.dmgK > C.dmgK, 'the Kestrel fights');
  assert.ok(K.spec.rates[0] > C.spec.rates[0] && K.spec.rates[0] > S.spec.rates[0], 'and turns');
  assert.ok(C.cargo > K.cargo && C.jump.range > K.jump.range && C.spec.vmax > K.spec.vmax, 'the Courser carries, jumps and runs');
  assert.ok(S.jump.range > C.jump.range, 'the survey ship jumps farthest');
  for (const t of [K, C]) {
    assert.ok(t.hardpoints.length >= 2 && t.cockpit && t.seat && t.price > 0);
    assert.ok(Math.abs(jumpFuelFor(t, t.jump.range) - t.jump.maxFuel / t.tank) < 1e-12);
    assert.ok(jumpFuelFor(t, t.jump.range / 2) < jumpFuelFor(t, t.jump.range));
  }
  assert.equal(typeOf('nonsense'), S);
});

test('buying stores the ship you came in at the port, with its fuel, hull, outfit and cargo; switching and selling there', () => {
  const p = newProfile();
  assert.deepEqual(fleetOf(p).map((s) => s.type), ['survey']);
  Object.assign(p, { credits: 100000, fuel: 0.4, hull: 0.7, outfit: { laser: 'burst' }, cargo: [{ name: 'Gold', value: 4400 }] });
  assert.equal(buyShip(p, 'kestrel', here).startsWith('Bought'), true);
  assert.equal(p.credits, 100000 - SHIP_TYPES.kestrel.price);
  assert.equal(activeShip(p).type, 'kestrel');
  assert.deepEqual([p.fuel, p.hull, p.outfit, p.cargo], [1, 1, {}, []], 'a new ship, fresh');
  const stored = storedAt(p, here);
  assert.equal(stored.length, 1);
  assert.deepEqual([stored[0].fuel, stored[0].hull, stored[0].outfit, stored[0].cargo.length], [0.4, 0.7, { laser: 'burst' }, 1]);
  assert.equal(storedAt(p, there).length, 0, 'stored here only');
  assert.match(buyShip(p, 'kestrel', here), /Not enough credits/);
  assert.match(switchShip(p, 'survey', there), /not stored here/);
  assert.match(switchShip(p, 'survey', here), /Now flying/);
  assert.equal(p.fuel, 0.4);
  assert.deepEqual(p.outfit, { laser: 'burst' });
  const k = storedAt(p, here).find((s) => s.type === 'kestrel');
  assert.ok(k, 'the Kestrel stored in its place');
  const cr = p.credits;
  assert.match(sellShip(p, k.id, here), /Sold/);
  assert.equal(p.credits, cr + Math.round(SHIP_TYPES.kestrel.price * 0.8));
  assert.equal(p.fleet.length, 1);
  // the survey ship can't be sold
  p.credits = 100000; buyShip(p, 'courser', here);
  assert.match(sellShip(p, 'survey', here), /not yours to sell/);
});

test('a shipyard ship flies on its own spec: its tank, its armor, saved and restored as itself', () => {
  const s = fresh('shiptype-tests');
  const sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 3e6);
  const c = makeCraft('ship', v3.mul([1, 0.2, 0], sc.star.R * 40), [0, 1, 0]);
  c.type = 'kestrel'; c.spec = SHIP_TYPES.kestrel.spec; c.armor = SHIP_TYPES.kestrel.armor;
  c.fuel = 1; c.mode = 'gravity'; c.sc = 1000; c.throttle = 0.5; c.shield = 0; c.hull = 1;
  flyStep(sc, c, I, 1);
  assert.ok(Math.abs((1 - c.fuel) - FUEL_SC * SHIP_TYPES.kestrel.spec.fuelK) < 1e-9, 'its smaller tank drains faster');
  damage(sc, c, 0.2);
  const plain = { shield: 0, hull: 1 };
  damage(sc, plain, 0.2);
  assert.ok(Math.abs((1 - c.hull) * c.armor - (1 - plain.hull)) < 1e-9, 'its armor takes the hit');
  // through a save
  const sess = { seed: s.space.galaxySeed, scene: sc, systemId: s.space.systemId, mt0: 3e6, t: 0, ship: c, skiff: null, rover: null, suit: null, target: null, views: {}, comms: [], fighters: [], loot: [], diverted: new Set(), calm: 0, scT: 0, interdict: null };
  c.fr = { kind: 'star' };
  const r = unpackSession(JSON.parse(JSON.stringify(packSession(sess))), data.space);
  assert.equal(r.ship.type, 'kestrel');
  assert.equal(r.ship.spec, SHIP_TYPES.kestrel.spec);
});

test('the shipyard ships fly about the stations too, in their own shapes; and each has a cockpit of struts and screens', () => {
  for (const id of ['kestrel', 'courser']) {
    const cls = CLASSES.find((c) => c.id === id);
    assert.ok(cls, `${id} in the traffic`);
    assert.equal(npcMesh(cls), id === 'kestrel' ? kestrelMesh() : courserMesh());
    const m = npcMesh(cls);
    assert.ok(m.some((q) => q.kind === 'glass') && m.some((q) => q.tag === 'thrust') && m.some((q) => q.tag === 'nav'));
    const ck = cockpitMesh(id);
    const frames = ck.filter((q) => q.kind === 'frame').length / 4, glows = ck.filter((q) => q.kind === 'glow').length;
    assert.ok(frames >= 8, `${frames} struts and sills: more than one pane`);
    assert.ok(glows >= 4, 'screens with readouts');
    // the struts that hold the panes are out in front of you, inside the view
    const inView = ck.filter((q) => q.kind === 'frame' && q.pts.every((p) => p[0] > 0.3 && Math.abs(p[1] / p[0]) < 0.7 && Math.abs(p[2] / p[0]) < 0.45));
    assert.ok(inView.length >= 4, 'struts across the view');
  }
});

test('your ships stored elsewhere can be sent for: a fee and a while by how far, then stored where you sent for them', async () => {
  const { transferShip, transferCost, transferTime, settleTransfers } = await import('../src/flight/shiptypes.js');
  const p = newProfile();
  p.credits = 200000;
  const A = { system: 'sysA', port: 'station', name: 'Port A' }, Bp = { system: 'sysB', port: 'station', name: 'Port B' };
  buyShip(p, 'linnet', A); // the survey ship stored at A, the Linnet flown
  assert.equal(storedAt(p, A).length, 1);
  const survey = fleetOf(p).find((s) => s.type === 'survey');
  assert.equal(survey.at.name, 'Port A', 'where it is, named');
  // away at B: bring it there
  const cost = transferCost(typeOf('survey'), 30), t = transferTime(30), was = p.credits;
  assert.ok(cost > transferCost(typeOf('survey'), 5) && t > transferTime(5), 'farther costs more and takes longer');
  assert.ok(cost > 0, 'the survey ship costs something to move, priced at nothing as it is');
  assert.match(transferShip(p, survey.id, Bp, 30, 1000), /Transfer booked/);
  assert.equal(p.credits, was - cost);
  assert.equal(storedAt(p, Bp).length, 0, 'on its way: not there yet');
  assert.equal(storedAt(p, A).length, 0, 'nor where it was');
  assert.deepEqual(settleTransfers(p, 1000 + t - 1), []);
  assert.equal(settleTransfers(p, 1000 + t).length, 1);
  assert.equal(storedAt(p, Bp).length, 1, 'arrived');
  assert.match(switchShip(p, survey.id, Bp), /Now flying/);
  assert.equal(activeShip(p).type, 'survey');
  // not the one flown, nor one where you are, nor without the credits
  assert.match(transferShip(p, survey.id, A, 30, 2000), /flying/);
  const linnet = fleetOf(p).find((s) => s.type === 'linnet');
  assert.match(transferShip(p, linnet.id, Bp, 0, 2000), /here already/);
  p.credits = 0;
  assert.match(transferShip(p, linnet.id, A, 30, 2000), /Not enough credits/);
});
