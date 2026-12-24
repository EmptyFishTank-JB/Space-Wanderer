// The golden run's drop regression (2026-12-24): since the Continuum follow-up (4d02092) the switch gave every arrival the trip's
// attitude and throttle 0, the developer's direct switch too (pilot's arrive with no plan: ?system=, the golden run's start). The
// keyboard's W is a sprung throttle (full ahead while held, back to the set throttle when let go: pilot.js), so the golden's W hold in
// gravitational cruise fell back to 0 when let go, and the cruise crawled at its 30 km/s floor, never reaching the drop altitude.
// A direct switch (commitArrival's o.placed) is the placement whole again: turned to fly in, at its cruise throttle. A flown trip keeps
// the owner's no-turn arrival at rest (tests/continuum-turbulence.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, atLatLon, fromBody, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, toWorld, dropAltitude } from '../src/flight/craft.js';
import { packSession } from '../src/flight/savegame.js';
import { newMarks } from '../src/flight/waypoint.js';
import { newProfile } from '../src/flight/career.js';
import { skyFor } from '../src/render/sky.js';
import { KM_PER_LY, beginJump, jumpTick, planArrival, commitArrival, stageNow, toGalaxy, toSystem } from '../src/flight/continuum.js';

const space = data.space, SEED = MW1_SEED, ACEN = 'real:alpha-centauri';
const sol = getSystem(SEED, 'real:sol', space), MT = sol.startMt;
const NO_INPUT = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };

/** A flight in Sol lined up for Alpha Centauri, its jump begun (as tests/continuum-turbulence.test.mjs's flight and enter). */
function jumping() {
  const sc = systemScene(SEED, 'real:sol', space, MT); sc.t = 0;
  const dst = getSystem(SEED, ACEN, space), dir = toSystem(sol, v3.norm(v3.sub(dst.pos, sol.pos)));
  // (turned well away from the line to the new system: a direct switch's attitude must not come from here)
  const ship = makeCraft('ship', [1.6e8, 2e7, 1e6], v3.norm(v3.add(dir, [0.3, -0.8, 0.2])), [0, 0, 1]); ship.mode = 'gravity'; ship.fuel = 0.9;
  ship.jumpTo = { id: ACEN, name: dst.name, fuel: 0.2, cls: dst.star.cls, dir };
  const session = { seed: SEED, scene: sc, systemId: 'real:sol', mt0: MT, t: 0, ship, skiff: null, rover: null, suit: null, target: 'star', views: { ship: 'bridge' },
    comms: [], traffic: [], phases: {}, at: null, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [], marks: newMarks(), sky: skyFor(SEED, sol, space) };
  const preFuel = ship.fuel; ship.fuel -= 0.2; ship.mode = 'hyper'; ship.hyperT = 0;
  const pre = packSession(session, { flying: 'ship', savedAt: 1 });
  beginJump(session, { toSystemId: ACEN, from: sol, to: { id: ACEN, pos: dst.pos, name: dst.name, cls: dst.star.cls }, pre, fromMode: 'gravity', preFuel, fuelCost: 0.2, startOff: toGalaxy(sol, ship.p).map((v) => v / KM_PER_LY) });
  return { session, profile: newProfile(), ship };
}

test('a direct switch (no trip flown) is the placement whole: turned to fly in, at its cruise throttle', () => {
  const { session, profile, ship } = jumping();
  stageNow(session, { space });
  const plan = planArrival(session);
  assert.ok(commitArrival(session, profile, plan, { placed: true }));
  assert.equal(session.systemId, ACEN); assert.equal(ship.mode, 'gravity');
  assert.ok(plan.ship.throttle > 0, 'the placement has a cruise throttle');
  assert.equal(ship.throttle, plan.ship.throttle, 'the placement\'s throttle, not 0');
  for (const k of ['f', 'r', 'u']) assert.ok(v3.dot(ship[k], plan.ship[k]) > 0.999999, `${k}: the placement's attitude`);
  // turned to fly in: the star ahead (within the placement's sideways lean), so its throttle doesn't fly the ship off into nothing
  assert.ok(v3.dot(ship.f, v3.norm(v3.mul(ship.p, -1))) > 0.8);
});

test('a flown trip still arrives in the trip\'s attitude and at rest (the owner\'s no turn on arrival); without o.placed so does a staged switch', () => {
  const F = jumping();
  while (F.session.jump) { const r = jumpTick(F.session, 1 / 30, { space, worlds: false }); if (r.arrive) commitArrival(F.session, F.profile, planArrival(F.session)); }
  assert.equal(F.session.systemId, ACEN); assert.equal(F.ship.throttle, 0.3, 'a flown trip arrives at 30%'); // (owner 2026-12-24: arrival at 30% throttle, was 0)
  const G = jumping(), before = toGalaxy(sol, G.ship.f);
  stageNow(G.session, { space });
  const plan = planArrival(G.session);
  commitArrival(G.session, G.profile, plan);
  assert.equal(G.ship.throttle, 0.3); // (owner 2026-12-24: arrival at 30% throttle, was 0)
  assert.ok(v3.dot(toGalaxy(G.session.scene.sys, G.ship.f), before) > 0.999999, 'the attitude carried through, not the placement\'s');
});

test('the cause: gravitational cruise let back to throttle 0 crawls at its floor; at the placement\'s throttle it reaches the drop altitude', () => {
  // the golden run's gravity-cruise step: 30,000 km over Earth, nose on the world, sc 300 km/s, W held 3.5 s (the sprung throttle full
  // ahead), then let go: back to the set throttle, which is the arrival's (0.3 before the follow-up, 0 after it for a direct switch)
  const run = (setThr) => {
    const sc = systemScene(SEED, 'real:sol', space, MT); sc.t = 0;
    const e = sc.byId.earth, nw = fromBody(e, atLatLon(e, 0.4, 1.5)), P = v3.add(e.c, v3.mul(nw, e.R + 30000));
    const sh = makeCraft('ship', P, v3.norm(v3.sub(e.c, P)), [0, 0, 1]); sh.fr = { kind: 'star' }; sh.mode = 'gravity'; sh.sc = 300; sh.gear = false;
    const dt = 1 / 30;
    let t = 0;
    for (; t < 150 && sh.mode === 'gravity'; t += dt) { sh.throttle = t < 3.5 ? 1 : setThr; sc.t += dt; flyStep(sc, sh, NO_INPUT, dt); }
    const W = toWorld(sc, sh.fr, sh.p);
    return { mode: sh.mode, t, sc: sh.sc, altKm: v3.len(v3.sub(W, e.c)) - e.R, drop: dropAltitude(e) };
  };
  const at0 = run(0), at3 = run(0.3);
  assert.equal(at0.mode, 'gravity', 'let back to 0: still in gravitational cruise after 150 s');
  assert.ok(at0.sc <= 30.01 && at0.altKm > 10 * at0.drop, `crawling at the floor (${at0.sc.toFixed(1)} km/s, 30 at most), ${Math.round(at0.altKm)} km up`); // (craft.js scFloor: 30 km/s in open space)
  assert.notEqual(at3.mode, 'gravity', `at 0.3 the drop altitude reached (${at3.t.toFixed(1)} s, now ${at3.mode})`);
});
