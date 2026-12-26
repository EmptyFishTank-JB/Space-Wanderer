// The gravity cross (src/flight/gravity-cross.js, docs/continuum/gravity-cross.md): the gravity drive carrying the ship to a near neighbor.
// The range and its trip time, the trip as a pure function of its own clock (the frame rate changes nothing), the whole crossing Sol to
// Alpha Centauri through Continuum's state contract (one live system, the destination prepared from half way, an atomic switch, the drop at
// the jump's arrival distance at 30%), the save mid-trip (the pre-cross state), the cancel in a system and in deep space, the stop, going on
// and going back, fuel, and the craft's J with a cross target.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { neighbors } from '../src/space/galaxy.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, CHARGE_S } from '../src/flight/craft.js';
import { packSession, validSave, packCraft } from '../src/flight/savegame.js';
import { newMarks } from '../src/flight/waypoint.js';
import { newProfile } from '../src/flight/career.js';
import { skyFor } from '../src/render/sky.js';
import { arrivalDistance, ARRIVE_THROTTLE } from '../src/flight/arrival.js';
import { jumpSave, fuelForSave, invariantProblems, jumpView, toSystem, KM_PER_LY, TURB } from '../src/flight/continuum.js';
import { jumpUniforms, emptyField, stretchOf } from '../src/flight/gpu-jump.js';
import { modeChip } from '../src/flight/transitions.js';
import {
  CROSS, EDGE_KM, AU_KM, crossGoal, crossProfile, profileAt, standardSeconds, crossFuel, crossNeed, inCrossRange, beginCross, crossTick, commitCross, returnCross,
  dropCross, cancelCross, crossCancelWhy, resumeCross, coastEnd, crossHud, crossTurbulence, legAt,
} from '../src/flight/gravity-cross.js';

const space = data.space, SEED = MW1_SEED;
const sol = getSystem(SEED, 'real:sol', space), MT = sol.startMt;
const ACEN = 'real:alpha-centauri';

/** A flight in Sol: the ship in gravitational cruise a little beyond Earth's orbit, a cross target set. */
function flight({ fuel = 0.9, to = ACEN } = {}) {
  const sc = systemScene(SEED, 'real:sol', space, MT); sc.t = 0;
  const ship = makeCraft('ship', [1.6e8, 2e7, 1e6]); ship.mode = 'gravity'; ship.fuel = fuel; ship.sc = 30;
  const dst = getSystem(SEED, to, space);
  const dir = toSystem(sol, v3.norm(v3.sub(dst.pos, sol.pos)));
  ship.jumpTo = { id: to, name: dst.name, d: 4.37, fuel: crossNeed(4.37), cls: dst.star.cls, dir, cross: true };
  const session = { seed: SEED, scene: sc, systemId: 'real:sol', mt0: MT, t: 0, ship, skiff: null, rover: null, suit: null, target: 'star', views: { ship: 'bridge' },
    comms: [], traffic: [], phases: {}, at: null, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [], marks: newMarks(), sky: skyFor(SEED, sol, space) };
  return { session, ship, dst, profile: newProfile() };
}
/** Set off, as the pilot does (travel.js startCross): the pre-cross save packed, then the trip. */
function setOff(F) {
  const pre = packSession(F.session, { flying: 'ship', savedAt: 1 });
  return { J: beginCross(F.session, { to: F.dst, pre, preFuel: F.ship.fuel }), pre };
}
/** Fly the cross frame by frame (dt or a function of the frame for it), running the switch and the drop as the pilot does; returns what happened. */
function fly(F, dt = 1 / 30, o = {}) {
  const log = [], phases = [];
  for (let i = 0; i < 60000; i++) {
    const h = typeof dt === 'function' ? dt(i) : dt, r = crossTick(F.session, h, { space, budgetMs: 50, worlds: false, ...o });
    if (!r) break;
    if (phases[phases.length - 1] !== r.phase) phases.push(r.phase);
    const bad = invariantProblems(F.session);
    if (bad.length) throw new Error(bad.join('; '));
    if (o.until && o.until(F.session, r)) return { phases, log, stopped: true };
    if (r.handover && r.back) { returnCross(F.session); log.push('back'); }
    else if (r.handover) { log.push(['commit', commitCross(F.session, F.profile)]); }
    if (r.done) { dropCross(F.session); log.push(['drop', r.why || null]); break; }
  }
  return { phases, log };
}

test('the range: six light-years, the standard trip to it within three minutes, and it reaches a neighbor from nearly every system', () => {
  assert.equal(CROSS.rangeLy, 6);
  const at = standardSeconds(CROSS.rangeLy);
  assert.ok(at <= CROSS.maxS && at > 160, `the trip to the range limit: ${at.toFixed(1)} s`);
  assert.ok(standardSeconds(CROSS.rangeLy + 1) > CROSS.maxS, 'a light-year more is over the budget');
  // the time grows with the distance at the cap (12 s a light-year: 5 ly a minute), the climb out and the fall in a fixed part
  const a = standardSeconds(2), b = standardSeconds(5);
  assert.ok(Math.abs((b - a) / 3 - 12) < 0.5, `seconds a light-year at the cap: ${((b - a) / 3).toFixed(2)}`);
  assert.ok(standardSeconds(4.37) < 160, 'Sol to Alpha Centauri, the standard trip: under 2:40');
  assert.ok(inCrossRange(4.37) && inCrossRange(6) && !inCrossRange(6.01) && !inCrossRange(0));
  // Sol's neighbors in reach: Proxima, Alpha Centauri, Barnard's
  assert.deepEqual(neighbors(SEED, sol.pos, CROSS.rangeLy, space).map((s) => s.id), ['real:proxima', 'real:alpha-centauri', 'real:barnard']);
});

test('the speed law: the gravity drive\'s, a quarter of the distance to the nearest surface, held to the cap between the stars', () => {
  assert.equal(crossGoal(4e6), 1e6);
  assert.equal(crossGoal(1e20), CROSS.vmax);
  assert.equal(crossGoal(100), 25);
  assert.equal(crossGoal(1), 0.6); // (its floor near a surface, as craft.js scFloor)
  assert.equal(crossGoal(1e6, 30), 10); // (near a station: a third of the distance to it)
  // the profile: never faster than the law and the drive's rates allow, the drop to the kilometer
  const L = 4 * KM_PER_LY, P = crossProfile({ s0: 0, v0: 30, sEnd: L - 4.4e6, sArr: L - EDGE_KM, sPrep: L / 2, nearAt: (s) => ({ d: Math.min(AU_KM + s, L - s), st: Infinity }), originDist: (s) => AU_KM + s });
  assert.equal(P.s[P.n - 1], L - 4.4e6);
  for (let i = 1; i < P.n; i++) {
    assert.ok(P.s[i] >= P.s[i - 1], 'it never goes back');
    assert.ok(P.v[i] <= CROSS.vmax * 1.000001);
    const r = Math.log(P.v[i] / P.v[i - 1]) / P.dt;
    assert.ok(r <= CROSS.up + 1e-9 && r >= -CROSS.down - 1e-9, `rate ${r} at ${i}`);
  }
  assert.ok(P.tDep < P.tPrep && P.tPrep < P.tArr && P.tArr < P.T);
  assert.deepEqual(profileAt(P, 0), { s: 0, v: P.v[0] });
  assert.equal(profileAt(P, P.T + 5).s, P.s[P.n - 1]);
});

test('the trip is a pure function of its own clock: the same place whatever the frames between', () => {
  const at = (dt) => {
    const F = flight();
    setOff(F);
    fly(F, dt, { until: (S) => S.jump.tau >= 60 });
    const J = F.session.jump, P = J.leg.prof, x = profileAt(P, J.tau);
    return { tau: J.tau, s: J.s, sx: x.s, p: F.ship.p.slice(), f: F.ship.f.slice(), T: P.T };
  };
  const a = at(1 / 30), b = at(1 / 144), c = at((i) => [0.004, 0.05, 0.1, 0.02][i % 4]);
  assert.equal(a.T, b.T); assert.equal(a.T, c.T);
  for (const X of [a, b, c]) assert.ok(Math.abs(X.s - X.sx) < 1e-6 * Math.max(1, X.s));
  // the same clock, the same place and attitude: (each run's last frame lands on its own clock; compared at that clock through the profile)
  const F = flight(); setOff(F);
  const J = F.session.jump;
  J.tau = 50; crossTick(F.session, 0, { space, worlds: false }); const p1 = F.ship.p.slice(), f1 = F.ship.f.slice();
  const G = flight(); setOff(G); fly(G, 1 / 7, { until: (S) => S.jump.tau >= 49.99 });
  G.session.jump.tau = 50; crossTick(G.session, 0, { space, worlds: false });
  assert.deepEqual(G.ship.p, p1); assert.deepEqual(G.ship.f, f1);
});

test('Sol to Alpha Centauri: the climb, deep space, the switch, the way in, the drop at the jump\'s arrival distance at 30%', () => {
  const F = flight(), fuel0 = F.ship.fuel;
  const { J } = setOff(F);
  const P = J.leg.prof, T = P.T;
  assert.equal(J.kind, 'cross'); assert.equal(F.ship.cross, true);
  assert.ok(T < CROSS.maxS + 10, `the trip: ${T.toFixed(1)} s`);
  // before half way, nothing is prepared (the destination loads in as you near it)
  fly(F, 1 / 30, { until: (S) => S.jump.tau >= P.tPrep - 0.5 });
  assert.equal(F.session.jump.destinationStatus, 'idle'); assert.equal(F.session.destination, null);
  assert.equal(F.session.jump.phase, 'deep'); assert.equal(F.ship.crossDeep, true);
  assert.equal(modeChip(F.ship).word, 'DEEP SPACE');
  const v = jumpView(F.session);
  assert.ok(v && v.cross && v.sceneK === 0 && v.k > 0.3 && v.k < 0.6, 'deep space: the jump\'s sky, the camera on the line');
  const U = jumpUniforms(v, emptyField(SEED, space, sol, F.dst), { f: F.ship.f, r: F.ship.r, u: F.ship.u }, { tint: [255, 255, 255] });
  for (const k of ['cam', 'travel', 'fromStar', 'toStar', 'stretch', 'body', 'endW']) assert.ok(Array.isArray(U[k]) && U[k].every(Number.isFinite), `the card's uniform ${k}`);
  assert.ok(U.speed > 0 && U.speed <= 1);
  const r = fly(F);
  assert.deepEqual(r.phases, ['deep', 'switch', 'in']);
  const [c] = r.log.filter((x) => x[0] === 'commit').map((x) => x[1]);
  assert.equal(c.systemId, ACEN);
  assert.deepEqual(r.log[r.log.length - 1], ['drop', null]);
  const S = F.session, sh = F.ship;
  assert.equal(S.systemId, ACEN); assert.equal(S.scene.sys.id, ACEN); assert.equal(S.jump, null); assert.equal(S.destination, null);
  assert.equal(F.profile.jumps || 0, 0, 'a cross is not a jump'); assert.equal(F.profile.visited[ACEN], 1, 'but a visit');
  assert.equal(sh.mode, 'gravity'); assert.equal(sh.throttle, ARRIVE_THROTTLE); assert.equal(sh.cross, false);
  assert.ok(Math.abs(v3.len(sh.p) - arrivalDistance(S.scene)) < 1, `dropped at ${v3.len(sh.p)} km, the arrival distance ${arrivalDistance(S.scene)}`);
  assert.ok(sh.sc > 1e4, 'at the leg\'s speed there: the drive lets it fall to the throttle\'s');
  assert.ok(Math.abs(fuel0 - sh.fuel - crossFuel(T)) < 1e-9, `the fuel: ${fuel0 - sh.fuel} against ${crossFuel(T)}`);
  // the switch handed over the system state: the fade in under the snapped stars after it
  assert.ok(S.arrival && S.arrival.kind === 'arrive');
});

test('the switch: where the ship is handed over, the new system drawn from its edge, the attitude carried through (no turn)', () => {
  const F = flight();
  setOff(F);
  let before = null;
  fly(F, 1 / 30, { until: (S, r) => { if (r.handover) { before = { f: F.ship.f.slice(), sys: S.scene.sys }; return true; } return false; } });
  const S = F.session, gal = (sys, d) => toSystem(getSystem(SEED, ACEN, space), (() => { const F2 = sys.frame; return F2 ? [F2[0][0] * d[0] + F2[1][0] * d[1] + F2[2][0] * d[2], F2[0][1] * d[0] + F2[1][1] * d[1] + F2[2][1] * d[2], F2[0][2] * d[0] + F2[1][2] * d[1] + F2[2][2] * d[2]] : d; })());
  commitCross(S, F.profile);
  assert.equal(S.systemId, ACEN); assert.equal(S.jump.phase, 'in'); assert.equal(S.jump.pre, null);
  const d = v3.len(F.ship.p);
  assert.ok(Math.abs(d - EDGE_KM) < EDGE_KM * 0.05, `handed over ${(d / AU_KM).toFixed(2)} AU from the star`);
  const fc = gal(before.sys, before.f);
  assert.ok(v3.dot(fc, F.ship.f) > 1 - 1e-9, 'the attitude in the new frame is the one it had');
  assert.equal(commitCross(S, F.profile), null, 'a second switch does nothing');
});

test('saved mid-cross: the pre-cross state, the same however far in; after the switch, the ship in plain gravitational cruise', () => {
  const F = flight();
  const { pre } = setOff(F);
  const snap = (extra) => JSON.stringify(jumpSave(F.session, extra));
  fly(F, 1 / 30, { until: (S) => S.jump.tau > 10 });
  const a = snap({ savedAt: 5 });
  fly(F, 1 / 30, { until: (S) => S.jump.tau > 120 });
  assert.equal(snap({ savedAt: 5 }), a);
  assert.deepEqual(JSON.parse(a), { ...JSON.parse(JSON.stringify(pre)), savedAt: 5 });
  assert.equal(fuelForSave(F.session), pre.ship.fuel, 'the career keeps the tank as it was');
  assert.ok(validSave(JSON.parse(a)));
  fly(F, 1 / 30, { until: (S) => S.jump && S.jump.phase === 'in' && S.jump.tau > S.jump.leg.prof.tArr + 3 });
  assert.equal(jumpSave(F.session, {}), null, 'after the switch the live state is saved');
  const o = packSession(F.session, { flying: 'ship' });
  assert.ok(validSave(o)); assert.equal(o.systemId, ACEN); assert.equal(o.ship.mode, 'gravity');
  for (const k of ['cross', 'crossGo', 'crossCancel', 'crossDeep']) assert.ok(!(k in o.ship), `no ${k} in the save`);
  assert.deepEqual(Object.keys(packCraft({ kind: 'ship', p: [1, 2, 3], spec: {} })), ['kind', 'p'], 'a craft with none packs as ever');
});

test('cancelled on the climb: gravitational cruise where the ship is; in deep space: a coast to rest, then on, or back', () => {
  const F = flight();
  setOff(F);
  fly(F, 1 / 30, { until: (S) => S.jump.tau > 20 });
  const p = F.ship.p.slice();
  assert.equal(crossCancelWhy(F.session), null);
  assert.equal(cancelCross(F.session), 'dropped');
  assert.equal(F.session.jump, null); assert.equal(F.ship.mode, 'gravity'); assert.equal(F.ship.cross, false); assert.deepEqual(F.ship.p, p);
  // deep space
  const G = flight();
  setOff(G);
  fly(G, 1 / 30, { until: (S) => S.jump.tau > (S.jump.leg.prof.tDep + S.jump.leg.prof.tArr) / 2 });
  const J = G.session.jump, s0 = J.s, end = coastEnd(J.s, J.sp);
  assert.equal(cancelCross(G.session), 'coasting');
  fly(G, 1 / 30, { until: (S) => S.jump.phase === 'stopped' });
  assert.ok(Math.abs(J.s - end) < 1e-6 * end && J.s > s0, 'it coasts to where the drive lets it fall to rest');
  assert.equal(J.sp, 0); assert.equal(G.ship.sc, 0);
  const H = crossHud(G.session);
  assert.ok(H.stopped && H.leftLy > 1 && H.goneLy > 1 && Math.abs(H.leftLy + H.goneLy - 4.37) < 0.01, `${H.goneLy} + ${H.leftLy} ly`);
  assert.equal(jumpView(G.session).stretchK, 0, 'at rest the stars are points');
  // resting a while changes nothing, burns nothing
  const fuel = G.ship.fuel; fly(G, 0.1, { until: (S) => S.jump.elapsed > J.elapsed + 30 });
  assert.equal(G.ship.fuel, fuel); assert.equal(J.phase, 'stopped');
  // on: a new leg from here, on the same line, to the drop at Alpha Centauri, even on an empty tank (the reserve)
  G.ship.fuel = 0;
  const leg = resumeCross(G.session, ACEN, { space });
  assert.ok(leg && leg.deep && !leg.targetIsLive);
  assert.ok(v3.dot(leg.dir, v3.norm(v3.sub(leg.Bt, legAt(leg, 0)))) > 1 - 1e-12);
  const r = fly(G);
  assert.equal(G.session.systemId, ACEN); assert.equal(r.log[r.log.length - 1][0], 'drop'); assert.equal(G.ship.fuel, 0);
});

test('stopped in deep space and turned back: the system left fades back in, the drop near its star, no system changed', () => {
  const F = flight();
  setOff(F);
  fly(F, 1 / 30, { until: (S) => S.jump.tau > S.jump.leg.prof.tDep + 20 });
  cancelCross(F.session);
  fly(F, 1 / 30, { until: (S) => S.jump.phase === 'stopped' });
  const leg = resumeCross(F.session, 'real:sol', { space });
  assert.ok(leg.targetIsLive && leg.fromId === ACEN && leg.toId === 'real:sol', 'the presentation turned round: from Alpha Centauri to Sol');
  const r = fly(F);
  assert.deepEqual(r.log.map((x) => (Array.isArray(x) ? x[0] : x)), ['back', 'drop']);
  assert.equal(F.session.systemId, 'real:sol'); assert.equal(F.session.jump, null);
  assert.ok(Math.abs(v3.len(F.ship.p) - arrivalDistance(F.session.scene)) < 1);
  assert.equal(F.profile.visited && F.profile.visited[ACEN], undefined);
});

test('a cancel near the star ahead is refused: the switch is near', () => {
  const F = flight();
  setOff(F);
  fly(F, 1 / 30, { until: (S) => S.jump.tau > S.jump.leg.prof.tArr - 2 });
  assert.match(crossCancelWhy(F.session), /committed/);
  assert.equal(cancelCross(F.session), null);
});

test('the turbulence: the jump\'s, halved, nothing at either end of a leg', () => {
  const F = flight();
  const { J } = setOff(F);
  J.tau = 0; const a = crossTurbulence(J);
  assert.ok(Math.abs(a.yaw) + Math.abs(a.pitch) + Math.abs(a.roll) < 1e-12 && a.env === 0);
  let most = 0;
  for (let t = 0; t <= J.leg.prof.T; t += 0.5) { J.tau = t; const T = crossTurbulence(J); most = Math.max(most, Math.abs(T.roll)); }
  assert.ok(most > 0 && most <= (TURB.roll[1] + TURB.wanderRoll + TURB.buffetRoll) * CROSS.turbK * (Math.PI / 180) * 1.01);
  J.tau = J.leg.prof.T; assert.equal(crossTurbulence(J).env, 0);
});

test('the stretch: the jump\'s scaled for the cross, back in over its last 1.6 s', () => {
  const v = { phase: 'tunnel', u: 0.5, elapsed: 30, stretchK: 0.4, arriveFrom: 0.98 };
  const a = stretchOf(v), b = stretchOf({ phase: 'tunnel', u: 0.5, elapsed: 30 });
  assert.ok(Math.abs(a.sOut - b.sOut * 0.4) < 1e-12);
  assert.equal(stretchOf({ ...v, u: 1 }).sOut, 0);
  assert.ok(stretchOf({ ...v, u: 0.97 }).sOut === a.sOut, 'before its share the stretch holds');
});

test('the craft\'s J with a cross target: in normal space it charges the gravity drive; in gravitational cruise, lined up, it sets off', () => {
  const F = flight(), sc = F.session.scene, sh = F.ship;
  const o = { f: sh.jumpTo.dir, u: [0, 0, 1] };
  const turnTo = () => { const r = v3.norm(v3.cross(o.f, o.u)); sh.f = o.f.slice(); sh.r = r; sh.u = v3.cross(r, o.f); };
  const J = { pitch: 0, yaw: 0, roll: 0, jump: true };
  sh.mode = 'normal'; sh.gear = false; turnTo();
  flyStep(sc, sh, J, 0.01);
  assert.equal(sh.mode, 'charging', 'J in normal space charges the gravity drive');
  for (let t = 0; t < CHARGE_S + 0.1; t += 0.05) flyStep(sc, sh, { pitch: 0, yaw: 0, roll: 0 }, 0.05);
  assert.equal(sh.mode, 'gravity');
  turnTo();
  flyStep(sc, sh, J, 0.01);
  assert.equal(sh.crossGo, true); assert.equal(sh.jcharge == null, true, 'no warp charge');
  // off the line: refused, says how far
  sh.crossGo = false; sh.f = v3.norm(v3.add(o.f, [0.5, 0.5, 0])); sh.r = v3.norm(v3.cross(sh.f, [0, 0, 1])); sh.u = v3.cross(sh.r, sh.f);
  flyStep(sc, sh, J, 0.01);
  assert.ok(!sh.crossGo && /Face Alpha Centauri to cross/.test(sh.msg));
  // short of fuel: refused
  turnTo(); sh.fuel = 0.01; flyStep(sc, sh, J, 0.01);
  assert.ok(!sh.crossGo && /Not enough fuel/.test(sh.msg));
  // under way the craft leaves the ship to the trip; the drive's key asks it to stop
  sh.fuel = 0.9; sh.cross = true; const p = sh.p.slice();
  flyStep(sc, sh, { pitch: 1, yaw: 0, roll: 0, sc: true }, 0.1);
  assert.deepEqual(sh.p, p); assert.equal(sh.crossCancel, true);
});

test('fuel: what a cross target needs, and a cross the tank can\'t cover refused by the craft', () => {
  assert.ok(Math.abs(crossFuel(100) - 100 * 0.0001 * CROSS.fuelK) < 1e-15);
  assert.ok(crossNeed(6) > crossFuel(standardSeconds(6)) + CROSS.reserve * 0.99);
  assert.ok(crossNeed(6) < 0.06, `a full-range cross takes ${crossNeed(6)} of a tank`);
});
