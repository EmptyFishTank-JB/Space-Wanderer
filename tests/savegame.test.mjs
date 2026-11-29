// The game, saved: a flight packed into plain data and back comes out the
// same, flies on the same, and keeps who shot whom; a broken or old save is
// turned down rather than flown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, placeOnPad, worldOf } from '../src/flight/craft.js';
import { makeFighter } from '../src/flight/combat.js';
import { packSession, unpackSession, validSave, loadFlight, saveFlight, FLIGHT_KEY, SAVE_VERSION } from '../src/flight/savegame.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';
import { MemoryStorage } from '../src/persist/snapshot.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
function session() {
  const s = fresh('savegame-tests'), seed = s.space.galaxySeed;
  let id = s.space.systemId;
  if (!stationIn(seed, id, data.space)) for (const c of neighbors(seed, s.space.pos, 150, data.space)) if (stationIn(seed, c.id, data.space)) { id = c.id; break; }
  const mt0 = 2e6, t = 412.5;
  const scene = systemScene(seed, id, data.space, mt0 + t);
  scene.t = t;
  const ship = makeCraft('ship', [0, 0, 0]);
  placeOnPad(scene, ship, 4);
  Object.assign(ship, { fuel: 0.62, hull: 0.8, shield: 1, cap: 1, lastHit: -99 });
  // out and flying: in the host's frame, a few km off the station, moving
  const sc2 = systemScene(seed, id, data.space, mt0 + t); sc2.t = t;
  const flyer = makeCraft('ship', v3.add(sc2.station.c, [4, 1, 0.5]), [0, 1, 0]);
  flyer.fr = { kind: 'star' };
  const pirate = makeFighter(scene, 'pirate', 'p1', flyer, [0, 1, 0], 2, [0, -1, 0]);
  pirate.lastBy = ship;
  return { seed, scene, systemId: id, mt0, t, ship, skiff: null, rover: null, suit: null, target: 'station', views: { ship: 'bridge', skiff: 'chase', rover: 'chase' },
    comms: [{ who: 'you', text: 'hello', t: 1 }], traffic: [], phases: {}, at: null, fighters: [pirate], beams: [], booms: [{ t: 1 }],
    diverted: new Set([7, 9]), calm: 12, scT: 3, interdict: null, loot: [{ id: 'loot:1', fr: { kind: 'star' }, p: [1, 2, 3], name: 'Alloys', value: 400, t: 2 }] };
}

test('a flight packed and unpacked through JSON is the same flight', () => {
  const s = session();
  const o = JSON.parse(JSON.stringify(packSession(s, { flying: 'ship', walk: { place: 'ship', room: 'bridge', x: 1, y: 2, yaw: 0.3, pitch: 0 } })));
  assert.ok(validSave(o));
  assert.equal(o.v, SAVE_VERSION);
  assert.equal(o.ship.spec, undefined, 'no spec in the save');
  const r = unpackSession(o, data.space);
  assert.equal(r.systemId, s.systemId);
  assert.equal(r.scene.t, s.scene.t);
  assert.deepEqual(r.ship.p, s.ship.p);
  assert.deepEqual(r.ship.fr, { kind: 'station' });
  assert.equal(r.ship.mode, 'docked'); assert.equal(r.ship.dock, 4); assert.equal(r.ship.fuel, 0.62);
  assert.equal(r.ship.spec, s.ship.spec, 'the spec found again by kind');
  assert.deepEqual(r.fighters[0].spec, s.fighters[0].spec);
  assert.equal(r.fighters[0].lastBy, r.ship, 'who shot whom, by name');
  assert.deepEqual([...r.diverted], [7, 9]);
  assert.equal(r.booms.length, 0, 'explosions are not kept');
  assert.equal(r.loot[0].name, 'Alloys');
  assert.equal(o.flying, 'ship'); assert.equal(o.walk.room, 'bridge');
  // the system is where it was: the worlds and the station's turn
  for (const b of s.scene.bodies) assert.deepEqual(r.scene.byId[b.id].c, b.c, b.id);
  assert.deepEqual(worldOf(r.scene, r.ship).p, worldOf(s.scene, s.ship).p);
});

test('a ship unpacked flies on exactly as the one that was saved', () => {
  const s = session();
  s.ship.mode = 'normal'; s.ship.fr = { kind: 'star' }; s.ship.p = v3.add(s.scene.station.c, [6, 0, 0]); s.ship.v = [0.01, 0.02, 0]; s.ship.throttle = 0.5;
  const r = unpackSession(JSON.parse(JSON.stringify(packSession(s))), data.space);
  const input = { ...I, pitch: 0.3, roll: -0.2 };
  for (let i = 0; i < 90; i++) { flyStep(s.scene, s.ship, input, 1 / 30); flyStep(r.scene, r.ship, input, 1 / 30); }
  assert.deepEqual(r.ship.p, s.ship.p);
  assert.deepEqual(r.ship.f, s.ship.f);
});

test('a broken or old save is turned down', () => {
  const o = packSession(session());
  assert.ok(validSave(o));
  assert.ok(!validSave(null));
  assert.ok(!validSave({ ...o, v: SAVE_VERSION + 1 }));
  assert.ok(!validSave({ ...o, ship: { ...o.ship, p: [NaN, 0, 0] } }));
  assert.ok(!validSave({ ...o, systemId: null }));
  const st = new MemoryStorage();
  assert.equal(loadFlight(st), null);
  st.setItem(FLIGHT_KEY, '{not json');
  assert.equal(loadFlight(st), null);
  assert.ok(saveFlight(o, st));
  assert.deepEqual(loadFlight(st), JSON.parse(JSON.stringify(o)));
});

test('night vision, the ship\'s lights and its switches come back with the save', () => {
  const s = session();
  s.nv = true;
  Object.assign(s.ship, { lights: true, faOff: true, hatch: true, off: { shield: true }, rotCorr: false });
  const r = unpackSession(JSON.parse(JSON.stringify(packSession(s))), data.space);
  assert.equal(r.nv, true);
  for (const k of ['lights', 'faOff', 'hatch', 'rotCorr']) assert.equal(r.ship[k], s.ship[k], k);
  assert.deepEqual(r.ship.off, { shield: true });
  const plain = unpackSession(JSON.parse(JSON.stringify(packSession(session()))), data.space);
  assert.equal(plain.nv, false);
});
