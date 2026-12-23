// Continuum's jump between systems (src/flight/continuum.js, src/flight/gpu-jump.js, docs/continuum/README.md): the state contract
// (one live system, the destination prepared a slice a frame, an atomic switch, no saves mid-jump, interruption and abort), the
// Beetle leave-behind through the switch, and the trip's sky (the real stars moving from where they sit seen from the system left to
// where they sit seen from the one ahead, by their true distances, matching render/sky.js at both ends).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, atLatLon, v3 } from '../src/flight/world3d.js';
import { makeCraft, placeOnGround } from '../src/flight/craft.js';
import { packSession, unpackSession, validSave } from '../src/flight/savegame.js';
import { newMarks } from '../src/flight/waypoint.js';
import { newProfile } from '../src/flight/career.js';
import { activeShip } from '../src/flight/shiptypes.js';
import { skyFor, skyJob } from '../src/render/sky.js';
import {
  CONTINUUM, KM_PER_LY, beginJump, jumpTick, planArrival, commitArrival, abortJump, abortWhy, jumpSave, fuelForSave, invariantProblems, jumpView, arrivalTick,
  travelK, toGalaxy, toSystem, stageNow, arrivalAttitudeIn,
} from '../src/flight/continuum.js';
import { jumpField, emptyField, starFrom, endStars, apparentMag, starAlpha, limitFade, camAt, jumpUniforms } from '../src/flight/gpu-jump.js';

const space = data.space, SEED = MW1_SEED;
const sol = getSystem(SEED, 'real:sol', space), MT = sol.startMt, D = Math.PI / 180;
const ACEN = 'real:alpha-centauri';

/** A flight in Sol: the ship in gravitational cruise beyond Earth, a jump target set; with `rover`, the Beetle parked on the Moon. */
function flight({ rover = false, to = ACEN } = {}) {
  const sc = systemScene(SEED, 'real:sol', space, MT); sc.t = 0;
  const ship = makeCraft('ship', [1.6e8, 2e7, 1e6]); ship.mode = 'gravity'; ship.fuel = 0.9;
  const dst = getSystem(SEED, to, space);
  ship.jumpTo = { id: to, name: dst.name, fuel: 0.2, cls: dst.star.cls, dir: toSystem(sol, v3.norm(v3.sub(dst.pos, sol.pos))) };
  const profile = newProfile();
  let r = null;
  if (rover) { const luna = sc.byId.luna; r = makeCraft('rover', [0, 0, 0]); placeOnGround(sc, r, 'luna', atLatLon(luna, 10 * D, 20 * D), [0, 0, 1]); }
  const session = { seed: SEED, scene: sc, systemId: 'real:sol', mt0: MT, t: 0, ship, skiff: null, rover: r, suit: null, target: 'star', views: { ship: 'bridge', skiff: 'chase', rover: 'cockpit' },
    comms: [], traffic: [], phases: {}, at: null, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [], marks: newMarks(), sky: skyFor(SEED, sol, space) };
  return { session, profile, ship, dst };
}
/** Into the tunnel, as the pilot does it (craft.js has just ended the charge: fuel spent, mode 'hyper'), the pre-jump save packed. */
function enter(F) {
  const { session, ship, dst } = F, preFuel = ship.fuel, fromMode = ship.mode;
  ship.fuel -= ship.jumpTo.fuel; ship.mode = 'hyper'; ship.hyperT = 0;
  const pre = packSession(session, { flying: 'ship', savedAt: 1 });
  pre.ship = { ...pre.ship, mode: fromMode, fuel: preFuel, hyperT: 0, v: [0, 0, 0] };
  return beginJump(session, { toSystemId: dst.id, from: sol, to: { id: dst.id, pos: dst.pos, name: dst.name, cls: dst.star.cls }, pre, fromMode, preFuel, fuelCost: ship.jumpTo.fuel, startOff: toGalaxy(sol, ship.p).map((v) => v / KM_PER_LY) });
}
/** A clock the tests move by hand (ms), and a preparation whose every step "takes" `stepMs` of it: a slow destination, deterministic. */
function slowPrep(steps, stepMs) {
  const clk = { t: 0 };
  const job = function* (session, dest, ctx) {
    for (let i = 0; i < steps; i++) { clk.t += stepMs; yield i; }
    // then the real staging, made whole (its own time isn't on this clock)
    const g = (function* () { yield* realJob(session, dest, ctx); })();
    let r = g.next(); while (!r.done) r = g.next();
    return 'ready';
  };
  return { clk, job, clock: () => clk.t };
}
let realJob;
{ const m = await import('../src/flight/continuum.js'); realJob = m.destinationJob; }

test('the trip leaves and arrives at rest: k runs 0 to 1 with no rate at either end', () => {
  assert.equal(travelK(0), 0); assert.equal(travelK(1), 1); assert.ok(Math.abs(travelK(0.5) - 0.5) < 1e-12);
  for (let u = 0; u < 1; u += 0.01) assert.ok(travelK(u + 0.01) >= travelK(u), 'never back');
});

test('the destination is prepared within the frame budget even when it is slow, the trip waits for it, and a long frame skips nothing', () => {
  const F = flight(), { session } = F;
  enter(F);
  const S = slowPrep(400, 0.3); // (400 steps of 0.3 ms: 120 ms of preparation, a stall of seven frames if done at once)
  let worst = 0, n = 0, waited = false, prevU = 0, arrivedAt = -1;
  for (let i = 0; i < 2000 && arrivedAt < 0; i++) {
    const t0 = S.clk.t, dt = i === 30 ? 5 : 1 / 60; // (frame 30: a tab come back after five seconds)
    const r = jumpTick(session, dt, { space, budgetMs: 1.5, clock: S.clock, job: S.job, worlds: false });
    worst = Math.max(worst, S.clk.t - t0); n++;
    assert.deepEqual(invariantProblems(session), [], `frame ${i}: one live system`);
    assert.ok(r.u >= prevU, 'the trip never goes back');
    assert.ok(r.u - prevU <= CONTINUUM.maxDt / CONTINUUM.tunnelS + 1e-9, `frame ${i}: a step of at most ${CONTINUUM.maxDt} s (${r.u - prevU})`);
    prevU = r.u;
    if (r.phase === 'waiting') { waited = true; assert.ok(!r.ready && r.u <= CONTINUUM.holdU + 1e-12, 'held short of the end while not ready'); }
    if (r.arrive) { arrivedAt = i; assert.ok(r.ready, 'never due before the destination is ready'); }
  }
  assert.ok(worst <= 1.5 + 0.3 + 1e-9, `the slowest frame's preparation ${worst} ms: the budget and at most one step over`);
  assert.ok(arrivedAt > 0, 'it arrives');
  assert.ok(session.destination.stats.slices >= 400);
  // a slower preparation still (2 s of it): the trip holds in the tunnel, waiting, then goes on
  const G = flight(); enter(G);
  const S2 = slowPrep(4000, 0.5);
  let w2 = 0;
  for (let i = 0; i < 4000; i++) { const r = jumpTick(G.session, 1 / 60, { space, budgetMs: 1.5, clock: S2.clock, job: S2.job, worlds: false }); if (r.phase === 'waiting') w2++; if (r.arrive) break; }
  assert.ok(waited || w2 > 0, 'a destination not ready in time holds the tunnel');
  assert.ok(G.session.jump.waited > 0 && G.session.jump.u >= 1, `waited ${G.session.jump.waited.toFixed(2)} s, then went on to the end`);
});

test('the real destination is staged a slice at a time: its system, scene and sky (the same sky skyFor makes), and the arrival plan', () => {
  const F = flight({ to: 'real:barnard' }), { session } = F;
  enter(F);
  let ticks = 0;
  while (session.jump.destinationStatus === 'preparing' && ticks < 5000) { jumpTick(session, 1 / 60, { space, worlds: false }); ticks++; }
  const d = session.destination;
  assert.equal(session.jump.destinationStatus, 'ready');
  assert.ok(ticks > 3, `over ${ticks} frames, not one`);
  assert.equal(d.scene.sys.id, 'real:barnard'); assert.equal(d.sys.id, 'real:barnard');
  assert.equal(d.sky, skyFor(SEED, d.sys, space), 'the sky is the one the game draws there (cached by the job)');
  assert.equal(session.systemId, 'real:sol', 'the live system is still the source');
  assert.equal(session.scene.sys.id, 'real:sol');
  // the plan: the ship on the side it came from, in gravitational cruise
  const back = toSystem(d.sys, v3.norm(v3.sub(sol.pos, d.sys.pos)));
  assert.ok(v3.dot(v3.norm(d.plan.ship.p), back) > 0.95, 'dropped out on the side toward Sol');
  assert.equal(d.plan.ship.mode, 'gravity');
});

test('the sky job slices (none of it made whole at once) and its stars carry their places and absolute magnitudes', () => {
  const sys = getSystem(SEED, 'real:wolf-359', space);
  const g = skyJob(SEED, sys, space);
  let r = g.next(), slices = 0;
  while (!r.done) { r = g.next(); slices++; }
  assert.ok(slices > 20, `${slices} slices`);
  const sky = r.value;
  assert.equal(skyFor(SEED, sys, space), sky);
  for (const s of sky.stars.slice(-60)) {
    const dist = Math.hypot(...s.p.map((v, i) => v - sys.pos[i]));
    assert.ok(Math.abs(apparentMag(s.M, Math.max(dist, s.id.startsWith('real:') ? 0.01 : 0.3)) - s.m) < 1e-9, `${s.id}: m from M and its true distance`);
  }
});

test('the switch is atomic: a plan that cannot be made changes nothing, a failed preparation leaves the source whole, and a second switch is a no-op', () => {
  const F = flight(), { session, profile } = F;
  enter(F);
  const before = JSON.stringify({ id: session.systemId, sc: session.scene.sys.id, p: session.ship.p, fuel: session.ship.fuel, jumps: profile.jumps || 0 });
  assert.throws(() => planArrival(session), /not ready/);
  assert.equal(JSON.stringify({ id: session.systemId, sc: session.scene.sys.id, p: session.ship.p, fuel: session.ship.fuel, jumps: profile.jumps || 0 }), before, 'nothing moved');
  // a preparation that throws: retried, then failed; the source as it was; the trip can be aborted
  const bad = function* () { yield 0; throw Object.assign(new Error('boom'), { code: 'test-fault' }); };
  for (let i = 0; i < 200; i++) jumpTick(session, 1 / 60, { space, job: bad, worlds: false });
  assert.equal(session.jump.destinationStatus, 'failed'); assert.equal(session.jump.tries, CONTINUUM.retries); assert.equal(session.jump.errorCode, 'test-fault');
  assert.deepEqual(invariantProblems(session), []);
  assert.equal(abortWhy(session), null, 'a failed trip can be aborted');
  // a good one, staged, then the switch made twice
  const G = flight(), s2 = G.session;
  enter(G); stageNow(s2, { space });
  const plan = planArrival(s2);
  assert.ok(Object.isFrozen(plan) && plan.systemId === ACEN);
  const r1 = commitArrival(s2, G.profile, plan), r2 = commitArrival(s2, G.profile, plan);
  assert.ok(r1 && r1.systemId === ACEN); assert.equal(r2, null, 'the second switch does nothing');
  assert.equal(G.profile.jumps, 1, 'one jump counted'); assert.equal(G.profile.visited[ACEN], 1);
  assert.equal(s2.systemId, ACEN); assert.equal(s2.scene.sys.id, ACEN); assert.equal(s2.jump, null); assert.equal(s2.destination, null);
  assert.equal(s2.ship.mode, 'gravity'); assert.equal(s2.ship.jumpTo, null); assert.equal(s2.target, plan.target);
  assert.deepEqual(invariantProblems(s2), []);
  // a stale plan (another jump's token) is refused too
  const H = flight(); enter(H); stageNow(H.session, { space });
  assert.equal(commitArrival(H.session, H.profile, { ...planArrival(H.session), token: 'j0:other' }), null);
  assert.equal(H.session.systemId, 'real:sol');
});

test('no saves mid-jump: a save during the trip is the pre-jump state, the same however far in, and round-trips; after the switch it is the arrived one', () => {
  const F = flight(), { session, profile } = F;
  enter(F);
  for (let i = 0; i < 120; i++) jumpTick(session, 1 / 60, { space, worlds: false });
  const a = jumpSave(session, { savedAt: 2 });
  for (let i = 0; i < 240; i++) jumpTick(session, 1 / 60, { space, worlds: false });
  const b = jumpSave(session, { savedAt: 2 });
  assert.ok(session.jump.u > 0.3);
  assert.deepEqual(a, b, 'deterministic: the same save at 12% and 36% of the trip');
  assert.ok(validSave(a));
  assert.equal(a.systemId, 'real:sol'); assert.equal(a.ship.mode, 'gravity'); assert.equal(a.ship.fuel, 0.9, 'the fuel as it was'); assert.equal(a.ship.jumpTo.id, ACEN, 'the jump target still set');
  assert.equal(fuelForSave(session), 0.9, 'the career keeps the pre-jump tank too');
  const back = unpackSession(JSON.parse(JSON.stringify(a)), space);
  assert.equal(back.systemId, 'real:sol'); assert.equal(back.scene.sys.id, 'real:sol'); assert.ok(!back.jump);
  assert.deepEqual(back.ship.p, F.ship.p, 'at the departure point');
  // the switch: the save is the arrived state
  while (session.jump) { const r = jumpTick(session, 1 / 60, { space }); if (r.arrive) commitArrival(session, profile, planArrival(session)); }
  assert.equal(jumpSave(session, {}), null, 'no jump: the live session is packed');
  const c = packSession(session, { savedAt: 3 });
  assert.ok(validSave(c)); assert.equal(c.systemId, ACEN); assert.equal(c.ship.mode, 'gravity');
  const back2 = unpackSession(JSON.parse(JSON.stringify(c)), space);
  assert.equal(back2.systemId, ACEN); assert.equal(back2.scene.sys.id, ACEN);
});

test('abort: before the midpoint the ship drops back where it went in, the fuel spent; past it the jump is committed', () => {
  const F = flight(), { session } = F, p0 = F.ship.p.slice();
  enter(F);
  for (let i = 0; i < 60; i++) jumpTick(session, 1 / 60, { space, worlds: false });
  assert.equal(abortWhy(session), null);
  assert.ok(abortJump(session));
  assert.equal(session.jump, null); assert.equal(session.destination, null); assert.equal(session.systemId, 'real:sol');
  assert.equal(session.ship.mode, 'gravity'); assert.deepEqual(session.ship.p, p0); assert.ok(Math.abs(session.ship.fuel - 0.7) < 1e-12, 'the fuel spent (CONTINUUM.refundOnAbort false)'); assert.equal(session.ship.jumpTo.id, ACEN);
  assert.equal(session.arrival.kind, 'abort', 'the system fades back in');
  const jv = jumpView(session); assert.ok(jv.k > 0 && jv.sceneK < 0.05);
  for (let i = 0; i < 200; i++) arrivalTick(session, 1 / 60);
  assert.equal(session.arrival, null);
  const G = flight(); enter(G);
  for (let i = 0; i < 400; i++) jumpTick(G.session, 1 / 60, { space, worlds: false });
  assert.match(abortWhy(G.session), /midpoint/); assert.equal(abortJump(G.session), false); assert.ok(G.session.jump);
});

test('the Beetle leave-behind still applies through the switch, and not on an abort', () => {
  const F = flight({ rover: true }), { session, profile } = F;
  assert.ok(session.rover);
  enter(F); stageNow(session, { space });
  const r = commitArrival(session, profile, planArrival(session));
  assert.equal(r.lostOn, 'Moon'); assert.equal(session.rover, null); assert.equal(activeShip(profile).roverLost, true);
  const G = flight({ rover: true });
  enter(G); jumpTick(G.session, 1 / 60, { space, worlds: false });
  assert.ok(abortJump(G.session));
  assert.ok(G.session.rover, 'aborted: the Beetle is still parked'); assert.ok(!activeShip(G.profile).roverLost);
});

test('the arrival attitude: the ship turns in the tunnel so the view in the galaxy is the same either side of the switch', () => {
  const F = flight(), { session, profile } = F;
  enter(F);
  let last = null;
  while (session.jump) {
    const r = jumpTick(session, 1 / 60, { space });
    if (r.arrive) { last = { f: toGalaxy(session.scene.sys, session.ship.f), u: toGalaxy(session.scene.sys, session.ship.u) }; commitArrival(session, profile, planArrival(session)); }
  }
  const now = { f: toGalaxy(session.scene.sys, session.ship.f), u: toGalaxy(session.scene.sys, session.ship.u) };
  assert.ok(v3.dot(last.f, now.f) > 0.99999 && v3.dot(last.u, now.u) > 0.99999, `forward ${v3.dot(last.f, now.f)}, up ${v3.dot(last.u, now.u)}`);
  const A = arrivalAttitudeIn(sol, session.scene.sys, { f: session.ship.f, u: session.ship.u });
  assert.ok(v3.dot(toGalaxy(sol, A.f), now.f) > 0.99999);
});

// ── the trip's sky ──
/** The sky-motion check (reported in docs/continuum/README.md): a nearby star's apparent place at 0, 50 and 100% of the jump, against where it is seen from those places. */
export function skyMotion(fromId, toId, starId) {
  const A = getSystem(SEED, fromId, space), B = getSystem(SEED, toId, space);
  const sa = skyFor(SEED, A, space), sb = skyFor(SEED, B, space);
  const v = { from: A.pos, to: B.pos, startOff: [0, 0, 0], endOff: [0, 0, 0] };
  const star = sa.stars.find((s) => s.id === starId) || sb.stars.find((s) => s.id === starId);
  const p = star.p.map((x, i) => x - A.pos[i]);
  const dirOf = (s) => [Math.cos(s.el) * Math.cos(s.az), Math.cos(s.el) * Math.sin(s.az), Math.sin(s.el)];
  const out = [];
  for (const k of [0, 0.5, 1]) {
    const got = starFrom(v, p, k); // (the card's math, in doubles)
    const P = A.pos.map((x, i) => x + (B.pos[i] - x) * k), e = star.p.map((x, i) => x - P[i]), el = Math.hypot(...e), exp = e.map((x) => x / el);
    const ang = Math.acos(Math.min(1, v3.dot(got.d, exp))) / D;
    const sky = k === 0 ? sa.stars.find((s) => s.id === starId) : k === 1 ? sb.stars.find((s) => s.id === starId) : null;
    const skyAng = sky ? Math.acos(Math.min(1, v3.dot(toSystem(k === 0 ? A : B, got.d), dirOf(sky)))) / D : null;
    out.push({ k, dir: got.d, dist: got.r, m: apparentMag(star.M, got.r), errDeg: ang, skyErrDeg: skyAng, skyM: sky ? sky.m : null });
  }
  return { star: star.name || star.id, out };
}

test('the sky-motion check: a nearby star moves from where Sol sees it to where Alpha Centauri sees it, by its true distance', () => {
  const R = skyMotion('real:sol', ACEN, 'real:sirius');
  for (const o of R.out) {
    assert.ok(o.errDeg < 1e-4, `k ${o.k}: ${o.errDeg} degrees from the expected direction`);
    // (the sky's direction against Sol's ecliptic frame, which is orthonormal to a few arcseconds: under a twentieth of a pixel)
    if (o.skyErrDeg != null) { assert.ok(o.skyErrDeg < 0.01, `k ${o.k}: ${o.skyErrDeg} degrees from the sky's own`); assert.ok(Math.abs(o.m - o.skyM) < 1e-9, `k ${o.k}: magnitude ${o.m} vs the sky's ${o.skyM}`); }
  }
  const sep = Math.acos(v3.dot(R.out[0].dir, R.out[2].dir)) / D;
  assert.ok(sep > 5, `Sirius shifts ${sep.toFixed(1)} degrees over the trip (parallax at 8.6 ly)`);
  // a far star barely moves
  const far = skyMotion('real:sol', ACEN, 'real:betelgeuse');
  assert.ok(Math.acos(v3.dot(far.out[0].dir, far.out[2].dir)) / D < 1, 'Betelgeuse, hundreds of ly off, hardly moves');
});

test('the card\'s sky at the ends is the raster\'s: the same stars, places, magnitudes and alphas; the limit soft only between', () => {
  const B = getSystem(SEED, ACEN, space), sa = skyFor(SEED, sol, space), sb = skyFor(SEED, B, space);
  const fld = jumpField(SEED, space, sol, sa, B, sb);
  assert.equal(fld.full, true);
  assert.ok(fld.nStars >= Math.max(sa.stars.length, sb.stars.length) - 2, 'the union of both skies');
  const ids = new Set([...sa.stars, ...sb.stars].map((s) => s.id));
  assert.equal(fld.nStars, [...ids].filter((id) => id !== sol.id && id !== B.id).length, 'every star of either sky once, the two systems\' own left to the uniforms');
  assert.equal(fld.nBand, sa.band.points.length + sb.band.points.length + 1800);
  assert.equal(limitFade(6.19, 0), 1); assert.equal(limitFade(6.21, 0), 0); assert.equal(limitFade(6.21, 1), 0);
  assert.ok(limitFade(6.21, 0.5) > 0.3 && limitFade(6.21, 0.5) < 0.7, 'soft in the middle');
  assert.equal(starAlpha(6.2), 0.25); assert.equal(starAlpha(-3), 1);
  // the end stars: Sol behind at the start, Alpha Centauri ahead, brightening to blazing as the trip ends, its own color and light
  const v = { from: sol.pos, to: B.pos, startOff: [0, 0, 1e-6], endOff: [0, 0, 1e-7], fromM: fld.fromM, toM: fld.toM };
  const ms = [0, 0.25, 0.5, 0.75, 0.95, 1].map((k) => endStars(v, k).to.m);
  for (let i = 1; i < ms.length; i++) assert.ok(ms[i] < ms[i - 1], `brightening: ${ms.map((m) => m.toFixed(2))}`);
  assert.ok(Math.abs(ms[0] - sa.stars.find((s) => s.id === B.id).m) < 0.01, 'from Sol, Alpha Centauri at its sky magnitude');
  assert.ok(ms[5] < -20, 'at the drop-out point it is the sun of the sky');
  assert.ok(Math.abs(fld.toM - 4.1) < 0.2 && Math.abs(fld.fromM - 4.83) < 1e-9, 'real absolute magnitudes (Alpha Centauri A+B, the Sun)');
  assert.deepEqual(fld.toC, sa.stars.find((s) => s.id === B.id).c, 'its real color (its class\'s)');
  const T = endStars(v, 1).to.d, P = toGalaxy(B, v3.norm(v3.mul([0, 0, 1e-7], -1)));
  assert.ok(v3.dot(T, P) > 0.999999, 'at the end, the star ahead is where the drop-out point sees it');
  // the uniforms a frame sends: the camera's axes into the galaxy's frame
  const U = jumpUniforms({ k: 0.5, rate: 0.1, sceneK: 0, from: sol.pos, to: B.pos, startOff: [0, 0, 0], endOff: [0, 0, 0], sys: sol }, fld, { f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] });
  assert.ok(Math.abs(v3.dot(U.f, toGalaxy(sol, [1, 0, 0])) - 1) < 1e-9, `${v3.dot(U.f, toGalaxy(sol, [1, 0, 0]))}`); assert.ok(U.kTail < U.k);
  assert.deepEqual(U.cam, camAt({ from: sol.pos, to: B.pos, startOff: [0, 0, 0], endOff: [0, 0, 0] }, 0.5));
  const E = emptyField(SEED, space, sol, B); assert.equal(E.nStars, 0); assert.equal(E.toM, fld.toM);
});

test('the presentation: the system left fades out over the departure, the new one in after the switch', () => {
  const F = flight(), { session, profile } = F;
  enter(F);
  assert.equal(jumpView(session).sceneK, 1);
  for (let i = 0; i < 120; i++) jumpTick(session, 1 / 60, { space, worlds: false });
  assert.ok(jumpView(session).sceneK < 0.01, 'gone after the departure');
  while (session.jump) { const r = jumpTick(session, 1 / 60, { space }); if (r.arrive) commitArrival(session, profile, planArrival(session)); }
  assert.equal(jumpView(session).sceneK, 0); assert.equal(jumpView(session).k, 1);
  for (let i = 0; i < 60; i++) arrivalTick(session, 1 / 60);
  assert.ok(jumpView(session).sceneK > 0.5);
  for (let i = 0; i < 60; i++) arrivalTick(session, 1 / 60);
  assert.equal(jumpView(session), null, 'the fade done');
});
