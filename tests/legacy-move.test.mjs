// The old galaxy is gone: a career saved there moves into the Milky Way (src/persist/legacy.js) with what is the pilot's
// kept and what pointed at the old galaxy's stars dropped, the ship docked at the starting station; a career already in
// the Milky Way loads exactly as it was and is saved back unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1, MW1_SEED, WORLD_KEY, worldStore } from '../src/space/world.js';
import { moveLegacyCareer, moveProfile, startPort, MOVED_NOTICE, isMwId } from '../src/persist/legacy.js';
import { loadProfile, saveProfile, rankOf } from '../src/flight/career.js';
import { fleetOf, activeShip } from '../src/flight/shiptypes.js';
import { loadFlight, saveFlight, validSave, packSession, unpackSession, FLIGHT_KEY } from '../src/flight/savegame.js';
import { systemScene } from '../src/flight/world3d.js';
import { makeCraft, placeOnPad } from '../src/flight/craft.js';
import { stationIn } from '../src/space/ports.js';

const sp = data.space;
const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const snap = (s) => JSON.stringify([...s.m.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
const OLD = ['12.-3.4.2', '-7.0.1.5', '3.3.-2.0']; // (the old galaxy's ids: cells)

/** A career as the old galaxy kept it: a rank, two ships (one stored at an old port), cargo, missions there and not, charts. */
function oldProfile() {
  return {
    v: 1, credits: 48210, earned: 61000, standing: { meridian: 22, hale: -12 }, done: 14, failed: 2, fuel: 0.7, hull: 0.9, kills: 5, notoriety: 1, jumps: 31,
    vouchers: [{ system: OLD[0], amount: 900, name: 'Pirate' }, { system: 'real:sol', amount: 400, name: 'Raider' }], bonds: [{ system: OLD[1], faction: 'hale', amount: 5000 }],
    wanted: { [OLD[0]]: { fine: 400, until: 99 }, 'mw1:1.1.0.3': { fine: 100, until: 99 } },
    outfit: { laser: 'beam', shield: 'reinforced', power: 'charged' },
    cargo: [{ name: 'Grain', value: 0, kind: 'mission', mission: 'm-old' }, { name: 'Alloys', value: 700 }, { name: 'Ore', value: 90 }],
    missions: [
      { id: 'm-old', kind: 'delivery', system: OLD[0], dest: { id: 'stn-x', name: 'X Port', system: OLD[1], sysName: 'Aster 1234' }, qty: 1, title: 'Delivery to Aster 1234' },
      { id: 'm-old2', kind: 'survey', system: OLD[2], title: 'Survey' },
      { id: 'm-mw', kind: 'survey', system: 'real:sol', title: 'Survey at Sol' },
    ],
    bookmarks: [{ sys: OLD[0], sysName: 'Aster 1234', pos: [1, 2, 3], id: null, name: 'Aster 1234', kind: 'system' }, { sys: 'real:sirius', sysName: 'Sirius', pos: [-1.6, 8.1, -2.5], id: null, name: 'Sirius', kind: 'system' }],
    visited: { [OLD[0]]: 1, [OLD[1]]: 1, 'real:sol': 1 }, carto: { [OLD[0]]: { honk: true, bodies: {}, sold: {}, first: false, survey: false } },
    fleet: [{ id: 'survey', type: 'survey', at: null }, { id: 'linnet-2-1', type: 'linnet', name: 'Linnet', fuel: 0.4, hull: 1, outfit: { laser: 'burst' }, cargo: [{ name: 'Gold', value: 3000 }], at: { system: OLD[0], port: `stn:${OLD[0]}`, name: 'Old Port' } }],
    shipId: 'survey', plan: { shipId: 'linnet-2-1', typeId: 'linnet', name: 'Linnet', issuer: { system: OLD[2], port: `stn:${OLD[2]}`, name: 'Old Bank' }, owed: 9000, paid: 3000, opened: 0, due: 1e9, accrued: 0, warned: [] },
    routeSet: { mode: 'fastest', lanes: false, maxJump: 14 }, galMapView: 'realistic', galShow: { names: false }, mapMode: 'default', dockComputer: false, mavisMarked: true, crew: [{ id: 'c1', name: 'Ada', role: 'gunner', roleName: 'Gunner', share: 0.1 }],
  };
}
const oldFlight = () => ({ v: 1, seed: 2564289125, world: undefined, systemId: OLD[0], mt0: 1, t: 2, ship: { fr: { kind: 'star' }, p: [0, 0, 0], v: [0, 0, 0], f: [1, 0, 0], u: [0, 0, 1] } });

test('an old-galaxy career moves into the Milky Way: credits, ships and their fit, cargo, rank, settings kept; nothing of the old stars', () => {
  for (const world of ['legacy', null]) { // (the old galaxy chosen, or from before there was a choice: no world key)
    const root = mem({ 'terrarium.pilot': JSON.stringify(oldProfile()), 'terrarium.flight': JSON.stringify(oldFlight()), 'terrarium.controls': '{"b":1}', 'space-wanderer.uiSize': '0.7' });
    if (world) root.setItem(WORLD_KEY, world);
    assert.equal(moveLegacyCareer(root, sp), true, 'moved');
    // the old keys are gone, the settings and bindings untouched, the world key says the Milky Way
    assert.equal(root.getItem('terrarium.pilot'), null); assert.equal(root.getItem('terrarium.flight'), null);
    assert.equal(root.getItem('terrarium.controls'), '{"b":1}'); assert.equal(root.getItem('space-wanderer.uiSize'), '0.7');
    assert.equal(root.getItem(WORLD_KEY), MW1);
    // no flight: the ship starts docked at the Milky Way's starting station (the new-career path)
    const store = worldStore(root);
    assert.equal(loadFlight(store), null); assert.equal(root.getItem('terrarium.mw1.flight'), null);
    const p = loadProfile(store), home = startPort(sp);
    assert.ok(home && isMwId(home.system) && home.port.startsWith('stn:mw1:'));
    // kept: credits, rank and progress, standing, the fit, cargo, the fleet, crew, settings
    assert.equal(p.credits, 48210); assert.equal(p.earned, 61000); assert.equal(rankOf(p.earned).name, 'Navigator');
    assert.deepEqual([p.done, p.failed, p.kills, p.notoriety, p.jumps], [14, 2, 5, 1, 31]);
    assert.deepEqual(p.standing, { meridian: 22, hale: -12 });
    assert.deepEqual(p.outfit, { laser: 'beam', shield: 'reinforced', power: 'charged' });
    assert.deepEqual(p.cargo.map((c) => c.name), ['Alloys', 'Ore'], 'the hold, less the cargo of the mission that went');
    assert.equal(fleetOf(p).length, 2); assert.equal(activeShip(p).type, 'survey');
    const linnet = p.fleet.find((s) => s.type === 'linnet');
    assert.deepEqual(linnet.outfit, { laser: 'burst' }); assert.deepEqual(linnet.cargo, [{ name: 'Gold', value: 3000 }]); assert.equal(linnet.fuel, 0.4);
    assert.deepEqual(linnet.at, home, 'the stored ship is at the starting station');
    assert.deepEqual(p.plan.issuer, { ...oldProfile().plan.issuer, ...home }, 'the payment plan\'s issuer too'); assert.equal(p.plan.owed, 9000);
    assert.deepEqual(p.routeSet, { mode: 'fastest', lanes: false, maxJump: 14 }); assert.equal(p.galMapView, 'realistic'); assert.deepEqual(p.galShow, { names: false });
    assert.equal(p.dockComputer, false); assert.equal(p.crew.length, 1);
    // dropped: the old stars everywhere; kept: what is the Milky Way's
    assert.deepEqual(p.missions.map((m) => m.id), ['m-mw'], 'the mission at Sol stays, those in the old galaxy go');
    assert.deepEqual(p.bookmarks.map((b) => b.sys), ['real:sirius']);
    assert.deepEqual(Object.keys(p.visited), ['real:sol']);
    assert.equal(p.carto && Object.keys(p.carto).length, 0);
    assert.deepEqual(Object.keys(p.wanted), ['mw1:1.1.0.3']);
    assert.deepEqual(p.vouchers.map((v) => v.system), ['real:sol']); assert.deepEqual(p.bonds, []);
    assert.ok(!/"-?\d+\.-?\d+\.-?\d+\.\d+"/.test(JSON.stringify(p).replace(/"mw1:[^"]*"/g, '')), 'no old id left anywhere in the record');
    // and it is a record as any other: saved again and loaded, nothing more is moved
    saveProfile(p, store);
    assert.equal(moveProfile(loadProfile(store), () => startPort(sp)), false);
    assert.equal(moveLegacyCareer(root, sp), false, 'moved once');
  }
  assert.ok(MOVED_NOTICE.length < 60 && /Milky Way/.test(MOVED_NOTICE));
});

test('an old career with a Milky Way one beside it: the one in play is moved and the other kept aside; if the Milky Way\'s is in play, nothing is touched', () => {
  const mw = JSON.stringify({ v: 1, credits: 7 });
  const a = mem({ 'terrarium.pilot': JSON.stringify(oldProfile()), [WORLD_KEY]: 'legacy', 'terrarium.mw1.pilot': mw, 'terrarium.mw1.flight': '{"x":1}' });
  assert.equal(moveLegacyCareer(a, sp), true);
  assert.equal(loadProfile(worldStore(a)).credits, 48210);
  assert.equal(a.getItem('terrarium.mw1.pilot.replaced'), mw); assert.equal(a.getItem('terrarium.mw1.flight.replaced'), '{"x":1}');
  const b = mem({ 'terrarium.pilot': JSON.stringify(oldProfile()), [WORLD_KEY]: MW1, 'terrarium.mw1.pilot': mw });
  const before = snap(b);
  assert.equal(moveLegacyCareer(b, sp), false); assert.equal(snap(b), before);
  const c = mem({ 'terrarium.pilot': JSON.stringify(oldProfile()), 'terrarium.mw1.pilot': mw }); // (no world key, a Milky Way career there: that one is the player's)
  assert.equal(moveLegacyCareer(c, sp), false); assert.equal(c.getItem('terrarium.mw1.pilot'), mw);
});

test('an exported file from the old galaxy (its record, an old flight) is made whole the same way', () => {
  const p = { ...loadProfile(mem({ 'terrarium.pilot': JSON.stringify(oldProfile()) })) };
  assert.equal(moveProfile(p, () => startPort(sp)), true);
  assert.equal(p.credits, 48210); assert.ok(!validSave(oldFlight()), 'the old flight is refused: it is not flown');
});

test('a career already in the Milky Way loads exactly as before: docked at Gauss 2724, Quill Terminal, pad 1', () => {
  const GAUSS = 'mw1:-1.0.0.11', stn = stationIn(MW1_SEED, GAUSS, sp);
  assert.equal(MW1_SEED, 3229451055); assert.equal(stn.name, 'Quill Terminal');
  // the record as the game keeps it, and the flight packed from a ship docked on pad 1 there
  const profile = { ...loadProfile(mem()), credits: 91234, earned: 130000, missions: [], bookmarks: [{ sys: GAUSS, sysName: 'Gauss 2724', pos: [-5.92, 13.9, 2.34], id: null, name: 'Gauss 2724', kind: 'system' }], visited: { 'real:sol': 1, [GAUSS]: 1 }, carto: { [GAUSS]: { honk: true, bodies: {}, sold: {}, first: false, survey: false } }, galMapView: 'realistic', mavisMarked: true };
  profile.fleet = [{ id: 'survey', type: 'survey', at: null }, { id: 'linnet-2-1', type: 'linnet', name: 'Linnet', at: { system: GAUSS, port: stn.id, name: stn.name } }]; profile.shipId = 'survey';
  const mt0 = 2e6, scene = systemScene(MW1_SEED, GAUSS, sp, mt0);
  const ship = makeCraft('ship', [0, 0, 0]); placeOnPad(scene, ship, 1);
  const s = { seed: MW1_SEED, scene, systemId: GAUSS, mt0, t: 0, ship, skiff: null, rover: null, suit: null, target: 'station', views: { ship: 'bridge', skiff: 'chase', rover: 'chase' }, comms: [], traffic: [], phases: {}, at: null, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [] };
  const saved = JSON.parse(JSON.stringify(packSession(s, { flying: 'ship' })));
  assert.equal(saved.world, MW1); assert.equal(saved.seed, 3229451055); assert.ok(validSave(saved));
  const root = mem({ [WORLD_KEY]: MW1, 'terrarium.controls': '{"b":1}' }), store = worldStore(root);
  saveProfile(profile, store); assert.ok(saveFlight(saved, store));
  assert.equal(root.getItem(FLIGHT_KEY), null, 'not under the old keys'); assert.ok(root.getItem('terrarium.mw1.flight'));
  const before = snap(root);
  // loading it moves nothing and writes nothing
  assert.equal(moveLegacyCareer(root, sp), false); assert.equal(snap(root), before);
  const loaded = loadProfile(store), flight = loadFlight(store);
  assert.deepEqual(loaded, { ...loadProfile(mem()), ...profile }, 'the record as it was saved');
  assert.equal(moveProfile(loaded, () => startPort(sp)), false, 'nothing of it is the old galaxy\'s'); assert.deepEqual(loaded, { ...loadProfile(mem()), ...profile });
  // the flight comes back docked where it was, and packs to the same save
  const r = unpackSession(flight, sp);
  assert.equal(r.systemId, GAUSS); assert.equal(r.ship.mode, 'docked'); assert.equal(r.ship.dock, 1); assert.equal(r.scene.station.name, 'Quill Terminal');
  assert.deepEqual(JSON.parse(JSON.stringify(packSession(r, { flying: 'ship' }))), saved, 'saved again: the same');
  saveProfile(loaded, store); saveFlight(flight, store);
  assert.equal(snap(root), before, 'the whole store, round-tripped, unchanged');
});
