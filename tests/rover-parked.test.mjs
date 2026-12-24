// The Beetle left behind (src/flight/rover-parked.js, docs/DECISIONS.md): parked on a world while you take off, kept in the save and
// on the map, recalled only from beside the ship, lost on a confirmed jump out of the system, the bay empty, a new one bought.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, atLatLon, v3 } from '../src/flight/world3d.js';
import { makeCraft, placeOnGround, worldOf, flyStep } from '../src/flight/craft.js';
import { packSession, unpackSession, validSave } from '../src/flight/savegame.js';
import { newMarks, markPos } from '../src/flight/waypoint.js';
import { newProfile, PRICES } from '../src/flight/career.js';
import { activeShip } from '../src/flight/shiptypes.js';
import { latLonOfDir, posOf } from '../src/flight/geo.js';
import {
  BEETLE_PRICE, NO_ROVER_WHY, PARKED_MARK, LIGHTS_OFF_S, RECALL_RANGE_M, REPLACEMENT_FIT, bayEmpty, deployWhy, jumpWarning, loseRover, offerWhy, buyBeetle,
  recallWhy, syncParkedMark, parkedStep, parkedBody,
} from '../src/flight/rover-parked.js';

const sol = getSystem(MW1_SEED, 'real:sol', data.space), MT = sol.startMt, D = Math.PI / 180;
/** A flight on the Moon: the ship landed, the Beetle parked `km` away from it (north), the career a fresh one. */
function flight(km = 0.1) {
  const sc = systemScene(MW1_SEED, 'real:sol', data.space, MT); sc.t = 0;
  const luna = sc.byId.luna, nShip = atLatLon(luna, 10 * D, 20 * D);
  const ship = makeCraft('ship', [0, 0, 0]); placeOnGround(sc, ship, 'luna', nShip, [0, 0, 1]); ship.gear = true;
  const rover = makeCraft('rover', [0, 0, 0]); placeOnGround(sc, rover, 'luna', atLatLon(luna, (10 + (km / luna.R) / D) * D, 20 * D), [0, 0, 1]);
  const profile = newProfile();
  const session = { seed: MW1_SEED, scene: sc, systemId: 'real:sol', mt0: MT, t: 0, ship, skiff: null, rover, suit: null, target: null, views: { ship: 'bridge', skiff: 'chase', rover: 'cockpit' },
    comms: [], traffic: [], phases: {}, at: null, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [], marks: newMarks() };
  return { sc, luna, ship, rover, profile, session, W: (c) => worldOf(sc, c) };
}

test('an old career has no flag: the rover is aboard, and deploys', () => {
  const p = newProfile();
  assert.equal(activeShip(p).roverLost, undefined);
  assert.equal(bayEmpty(p), false);
  assert.equal(deployWhy(p), null);
});

test('parked, the rover is marked on its world where it stands, and the mark follows it and goes when it is driven or stowed', () => {
  const { luna, rover, session } = flight(2);
  const m = syncParkedMark(session, false);
  assert.ok(m && m.name === PARKED_MARK && m.name === 'Beetle (parked)');
  assert.equal(session.marks.list.length, 1);
  const here = latLonOfDir(luna, v3.norm(rover.p));
  assert.ok(Math.abs(m.lat - here.lat) < 1e-3 && Math.abs(m.lon - here.lon) < 1e-3, 'the mark is the rover\'s latitude and longitude');
  // its place in the world is where the rover is (to a meter)
  const w = worldOf(session.scene, rover).p, mp = markPos(session.scene, m);
  assert.ok(v3.len(v3.sub(w, mp)) * 1000 < 12, `${v3.len(v3.sub(w, mp)) * 1000} m (the ground under it, not its origin)`);
  syncParkedMark(session, false);
  assert.equal(session.marks.list.length, 1, 'not marked twice');
  // moved: the mark moves with it
  placeOnGround(session.scene, rover, 'luna', atLatLon(luna, 12 * D, 25 * D), [0, 0, 1]);
  const m2 = syncParkedMark(session, false);
  assert.equal(m2.id, m.id); assert.ok(Math.abs(m2.lat - 12) < 0.05 && Math.abs(m2.lon - 25) < 0.05);
  // driven: gone, and it was the target: the target goes
  session.target = m.id;
  syncParkedMark(session, true);
  assert.equal(session.marks.list.length, 0); assert.equal(session.target, null);
  syncParkedMark(session, false); session.rover = null; syncParkedMark(session, true);
  assert.equal(session.marks.list.length, 0, 'stowed: no mark');
});

test('left parked, saved and loaded: the rover is where it was, brake on, lights off, and the waypoint with it', () => {
  const { rover, session, luna } = flight(0.5);
  rover.handbrake = true; rover.lights = false; rover.speedRover = 0; rover.roverKit = 'cargo'; rover.samples = 1.25;
  syncParkedMark(session, false);
  const o = JSON.parse(JSON.stringify(packSession(session, { flying: null })));
  assert.ok(validSave(o));
  assert.ok(o.rover && o.rover.fr.id === 'luna', 'the rover is in the save');
  const back = unpackSession(o, data.space);
  assert.ok(back.rover, 'it is there after loading');
  assert.deepEqual(back.rover.p, rover.p); assert.deepEqual(back.rover.f, rover.f); assert.deepEqual(back.rover.fr, rover.fr);
  assert.equal(back.rover.handbrake, true); assert.equal(back.rover.lights, false);
  assert.equal(back.rover.roverKit, 'cargo'); assert.equal(back.rover.samples, 1.25);
  assert.equal(back.marks.list.length, 1);
  assert.equal(back.marks.list[0].name, PARKED_MARK);
  assert.equal(parkedBody(back).id, luna.id);
  // flown on a step, with the brake on, it stays put
  assert.ok(back.rover.spec, 'its spec found again');
});

test('with the brake on and nobody at the wheel, the rover stays where it was left as the world goes on', () => {
  const { sc, rover } = flight(0.3);
  const p0 = rover.p.slice();
  for (let i = 0; i < 600; i++) { sc.t += 0.05; flyStep(sc, rover, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0, brake: true }, 0.05); }
  assert.ok(v3.len(v3.sub(rover.p, p0)) * 1000 < 0.5, `${v3.len(v3.sub(rover.p, p0)) * 1000} m in 30 s`);
});

test('a parked rover nobody drives has its lights off after a while; driven, the clock starts again', () => {
  const { rover, session } = flight();
  rover.lights = true;
  parkedStep(session, LIGHTS_OFF_S - 1, false); assert.notEqual(rover.lights, false); assert.equal(rover.handbrake, true);
  parkedStep(session, 2, false); assert.equal(rover.lights, false);
  rover.lights = true; parkedStep(session, 100, true); assert.equal(rover.parkT, 0); assert.equal(rover.lights, true, 'driven: they stay');
});

test('recall works from within reach of the ship, landed; farther, or with the ship up, the ship must land near it', () => {
  const near = flight(0.1);
  assert.equal(recallWhy(near.session, near.W), null, '100 m off');
  const far = flight(2);
  const why = recallWhy(far.session, far.W);
  assert.match(why, /land the ship within 300 m of it/); assert.match(why, /Beetle/); assert.equal(RECALL_RANGE_M, 300);
  far.session.ship.mode = 'normal';
  assert.match(recallWhy(far.session, far.W), /parked on Moon: land the ship/);
  near.session.suit = { inRover: { x: 0, y: 0 } };
  assert.match(recallWhy(near.session, near.W), /in the cabin/);
  assert.match(recallWhy({ ...near.session, rover: null }, near.W), /No rover/);
});

test('leaving the system with it parked warns by name; with none out, there is nothing to say', () => {
  const { session } = flight();
  assert.equal(jumpWarning(session), 'The Beetle is parked on Moon. It will be left behind. Jump anyway?');
  session.rover = null;
  assert.equal(jumpWarning(session), null);
});

test('a confirmed jump loses it for good: the craft and its waypoint gone, the bay empty, deploy refused with the reason', () => {
  const { session, profile } = flight();
  syncParkedMark(session, false);
  session.ship.beetleLeft = { cargo: 1.5 };
  assert.equal(loseRover(session, profile), 'Moon');
  assert.equal(session.rover, null); assert.equal(session.marks.list.length, 0);
  assert.equal(bayEmpty(profile), true); assert.equal(activeShip(profile).roverLost, true);
  assert.deepEqual(session.ship.beetleLeft, {});
  assert.equal(deployWhy(profile), NO_ROVER_WHY);
  assert.equal(NO_ROVER_WHY, 'No rover aboard: buy one at a station or settlement');
  // the career keeps it: saved and loaded through JSON
  const p2 = JSON.parse(JSON.stringify(profile));
  assert.equal(bayEmpty(p2), true);
  // nothing out and a second call changes nothing more
  assert.equal(loseRover(session, profile), null);
});

test('a replacement is bought at a port, only with the bay empty, for its price, bare, and the bay is full again', () => {
  const { session, profile } = flight();
  profile.credits = 100000;
  assert.match(offerWhy(profile), /not empty/, 'not offered with the bay full');
  assert.equal(buyBeetle(profile, session.ship).ok, false); assert.equal(profile.credits, 100000);
  loseRover(session, profile);
  session.ship.roverKit = 'lab'; session.ship.roverUtility = 'worklight';
  profile.credits = BEETLE_PRICE - 1;
  assert.match(offerWhy(profile), /Not enough credits: 6,500 cr/);
  assert.equal(buyBeetle(profile, session.ship).ok, false); assert.equal(bayEmpty(profile), true);
  profile.credits = BEETLE_PRICE + 40;
  assert.equal(offerWhy(profile), null);
  const r = buyBeetle(profile, session.ship);
  assert.ok(r.ok, r.msg); assert.match(r.msg, /6,500 cr/);
  assert.equal(profile.credits, 40); assert.equal(bayEmpty(profile), false); assert.equal(deployWhy(profile), null);
  assert.equal(session.ship.roverKit, REPLACEMENT_FIT.roverKit); assert.equal(session.ship.roverKit, 'empty');
  assert.equal(session.ship.roverUtility, 'survey');
  assert.equal(buyBeetle(profile, session.ship).ok, false, 'a second one is not sold while the bay is full');
});

test('the price sits against the game\'s economy: under the cheapest ship, over a module or two, a few refuels', () => {
  assert.equal(BEETLE_PRICE, 6500);
  assert.ok(BEETLE_PRICE < 9000, 'a Linnet is 9,000');
  assert.ok(BEETLE_PRICE > PRICES.rebuy, 'more than the insurer\'s rebuy (5,000)');
});

// the pilot's wiring (the pilot is a closure over the DOM: read, as docked-menu.test.mjs does)
const pilot = ['pilot.js', 'pilot/panel-keys.js'].map((f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'), roverJs = readFileSync(new URL('../src/ui/pilot-rover.js', import.meta.url), 'utf8'); // (the pilot.js split: the code this reads is in src/ui/pilot/panel-keys.js too)
const panels = readFileSync(new URL('../src/flight/panels.js', import.meta.url), 'utf8');
test('the pilot: the jump asks, arriving loses the rover, the deploy is refused and the ROVER entry buys one', () => {
  const jump = pilot.split("case 'jump':")[1].split("case 'sc':")[0];
  assert.ok(jump.includes('jumpGate()') && !jump.includes('Stow the Beetle before jumping'), 'the jump case asks, and no longer refuses');
  const sc = pilot.split("case 'sc': {")[1].split("case 'sconly'")[0];
  assert.ok(sc.includes('jumpGate()') && !/session\.rover\)\)\)/.test(sc), 'the combination asks too, and does not refuse');
  assert.match(readFileSync(new URL('../src/flight/continuum.js', import.meta.url), 'utf8').split('export function commitArrival(')[1].split('export function abortWhy')[0], /loseRover\(session, profile\)/); // (Continuum: the switch, with the Beetle left behind, moved from pilot.js arrive() to continuum.js commitArrival)
  assert.ok(pilot.includes('deployWhy(profile) || roverBlocked()'), 'the deploy is refused with the reason');
  assert.ok(pilot.split('\n').some((l) => l.includes("tab === 'ROVER'") && l.includes('buyRoverHere()')));
  assert.ok(panels.includes("'REPAIR', 'ROVER', 'PILOT'"), 'the services list has the ROVER entry');
  assert.match(roverJs, /Jump anyway|jumpWarning/);
  assert.ok(!/recallRover/.test(pilot.split("case 'dock':")[1].split("case 'dockpc'")[0]), 'B at the wheel still calls the ship to you');
});
