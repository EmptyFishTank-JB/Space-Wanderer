// Continuum's jump, the owner's follow-up (2026-12-23, docs/continuum/README.md): the trip's turbulence (smooth, seeded, bounded,
// frame-rate independent, moving the ship's own attitude), no turn on arrival (the attitude the same either side of the switch, the
// star on the screen where that attitude puts it), the HUD's target and gravitational cruise from that attitude, and the stretch (what's
// in view stretches out past the frame as the jump begins, the new sky's stars stretch in and snap to their exact places as it ends).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep } from '../src/flight/craft.js';
import { packSession } from '../src/flight/savegame.js';
import { newMarks } from '../src/flight/waypoint.js';
import { newProfile } from '../src/flight/career.js';
import { skyFor } from '../src/render/sky.js';
import { FOCAL_REF } from '../src/render/celestial.js';
import {
  CONTINUUM, TURB, KM_PER_LY, beginJump, jumpTick, planArrival, commitArrival, jumpView, arrivalTick, stageNow, toGalaxy, toSystem,
  turbulence, turnedBy, vnoise, jumpTurbulence, jumpShakeCam, travelK,
} from '../src/flight/continuum.js';
import { jumpField, jumpUniforms, project, STRETCH, STAR_SOFT, stretchOf, streakEnds, stretchGrow } from '../src/flight/gpu-jump.js';
import { MIX_FS, STAR_VS, BAND_VS } from '../src/flight/gpu-jump-glsl.js';

const space = data.space, SEED = MW1_SEED, D = Math.PI / 180;
const sol = getSystem(SEED, 'real:sol', space), MT = sol.startMt, ACEN = 'real:alpha-centauri';
const VIEW = { W: 320, H: 180, FOCAL: FOCAL_REF };

/** A flight in Sol, the ship lined up for Alpha Centauri (as the jump needs it), in gravitational cruise. */
function flight(fuel = 0.9) {
  const sc = systemScene(SEED, 'real:sol', space, MT); sc.t = 0;
  const dst = getSystem(SEED, ACEN, space), dir = toSystem(sol, v3.norm(v3.sub(dst.pos, sol.pos)));
  const ship = makeCraft('ship', [1.6e8, 2e7, 1e6], dir, [0, 0, 1]); ship.mode = 'gravity'; ship.fuel = fuel;
  ship.jumpTo = { id: ACEN, name: dst.name, fuel: 0.2, cls: dst.star.cls, dir };
  const session = { seed: SEED, scene: sc, systemId: 'real:sol', mt0: MT, t: 0, ship, skiff: null, rover: null, suit: null, target: 'star', views: { ship: 'bridge' },
    comms: [], traffic: [], phases: {}, at: null, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [], marks: newMarks(), sky: skyFor(SEED, sol, space) };
  return { session, profile: newProfile(), ship, dst };
}
function enter(F) {
  const { session, ship, dst } = F, preFuel = ship.fuel;
  ship.fuel -= ship.jumpTo.fuel; ship.mode = 'hyper'; ship.hyperT = 0;
  const pre = packSession(session, { flying: 'ship', savedAt: 1 });
  return beginJump(session, { toSystemId: dst.id, from: sol, to: { id: dst.id, pos: dst.pos, name: dst.name, cls: dst.star.cls }, pre, fromMode: 'gravity', preFuel, fuelCost: 0.2, startOff: toGalaxy(sol, ship.p).map((v) => v / KM_PER_LY) });
}
const ang = (a, b) => Math.acos(Math.min(1, Math.max(-1, v3.dot(v3.norm(a), v3.norm(b))))) / D;

test('the turbulence is smooth noise, seeded, bounded, zero as the trip begins and settled (no buffeting) as it ends', () => {
  // the noise itself: in -1..1 and continuous (no white jitter)
  let prev = vnoise(7, 0), worst = 0;
  for (let x = 0.001; x < 40; x += 0.001) { const n = vnoise(7, x); assert.ok(n >= -1 && n <= 1); worst = Math.max(worst, Math.abs(n - prev)); prev = n; }
  assert.ok(worst < 0.005, `a thousandth of a cell moves it ${worst} at most: smooth`);
  const lim = (TURB.drift[1] + 2 * TURB.wander + TURB.buffet) * D, limR = (TURB.roll[1] + 2 * TURB.wanderRoll + TURB.buffetRoll) * D;
  for (const seed of [1, 2, 3, 12345, 0xdeadbeef]) {
    const z = turbulence(seed, 0, 0);
    assert.deepEqual([z.yaw, z.pitch, z.roll, ...z.shake].map(Math.abs), [0, 0, 0, 0, 0, 0], 'nothing at the start');
    let last = null, fastest = 0;
    for (let i = 0; i <= 2400; i++) {
      const e = i / 240, T = turbulence(seed, e, e / 10), again = turbulence(seed, e, e / 10);
      assert.deepEqual(T, again, 'the same numbers for the same seed and time');
      assert.ok(Math.abs(T.yaw) <= lim && Math.abs(T.pitch) <= lim && Math.abs(T.roll) <= limR, `seed ${seed} at ${e}s: within bounds`);
      for (const s of T.shake) assert.ok(Math.abs(s) <= 0.03, 'the chase camera shaken by a few hundredths of its distance at most');
      if (last) fastest = Math.max(fastest, Math.hypot(T.yaw - last.yaw, T.pitch - last.pitch, T.roll - last.roll) / D * 240);
      last = T;
    }
    assert.ok(fastest < 60, `seed ${seed}: turning ${fastest.toFixed(1)} degrees a second at most (a buffeting, not a jitter)`);
    const end = turbulence(seed, 10, 1), off = Math.hypot(end.yaw, end.pitch) / D;
    assert.equal(end.env, 0, 'no buffeting at rest');
    assert.ok(off >= TURB.drift[0] - 1e-9 && off <= TURB.drift[1] + 1e-9, `seed ${seed}: drifted ${off.toFixed(2)} degrees off the nose by the end`);
    // strongest mid-trip: the buffeting's envelope follows the trip's speed
    assert.ok(turbulence(seed, 5, 0.5).env > 0.99 && turbulence(seed, 1, 0.1).env < 0.25 && turbulence(seed, 9, 0.9).env < 0.25);
  }
  assert.notDeepEqual(turbulence(1, 5, 0.5), turbulence(2, 5, 0.5), 'another seed, another trip');
});

test('the trip moves the ship\'s own attitude by the turbulence, the same whatever the frame rate', () => {
  const run = (dt) => {
    const F = flight(); enter(F); stageNow(F.session, { space });
    const J = F.session.jump, att = [];
    let t = 0;
    while (J.elapsed < 7 - 1e-9) { const step = Math.min(dt, 7 - J.elapsed); jumpTick(F.session, step, { space, worlds: false }); t += step; if (Math.abs(J.elapsed - Math.round(J.elapsed)) < 1e-9) att.push({ e: J.elapsed, f: F.ship.f.slice(), u: F.ship.u.slice() }); }
    return { att, J, ship: F.ship };
  };
  const a = run(1 / 30), b = run(1 / 144);
  assert.ok(Math.abs(a.J.elapsed - b.J.elapsed) < 1e-9);
  assert.ok(ang(a.ship.f, b.ship.f) < 1e-6 && ang(a.ship.u, b.ship.u) < 1e-6, `30 against 144 frames a second: ${ang(a.ship.f, b.ship.f)} degrees apart`);
  // the attitude is the one it went in with, turned by the turbulence
  const T = jumpTurbulence(a.J), o = turnedBy(a.J.att0, T);
  assert.ok(ang(o.f, a.ship.f) < 1e-5 && ang(o.u, a.ship.u) < 1e-5);
  assert.ok(ang(a.ship.f, a.J.att0.f) > 0.5, 'and it has moved');
  // the chase camera shaken a little along its own axes; with no jump, left as it is
  const F = flight(); enter(F); stageNow(F.session, { space });
  for (let i = 0; i < 300; i++) jumpTick(F.session, 1 / 60, { space, worlds: false });
  const cam = { p: v3.add(F.ship.p, v3.mul(F.ship.f, -0.05)), f: F.ship.f, r: F.ship.r, u: F.ship.u }, s = jumpShakeCam(F.session, cam, F.ship.p);
  const moved = v3.len(v3.sub(s.p, cam.p)) / 0.05;
  assert.ok(moved > 0 && moved < 0.05, `the chase camera moved ${moved.toFixed(4)} of its distance`);
  assert.equal(s.f, cam.f, 'its aim left alone (the rotation is the ship\'s)');
  assert.equal(jumpShakeCam({ jump: null }, cam, F.ship.p), cam);
});

test('no turn on arrival: the attitude is the same either side of the switch, and the star lands on the screen where that attitude puts it', () => {
  const F = flight(), { session, profile, ship } = F;
  const J = enter(F), att0 = { f: ship.f.slice(), u: ship.u.slice() };
  let before = null, field = null, pix = null, dirBefore = null, planned = null;
  while (session.jump) {
    const r = jumpTick(session, 1 / 60, { space, worlds: false });
    if (r.arrive) {
      const src = session.scene.sys;
      before = { f: toGalaxy(src, ship.f), r: toGalaxy(src, ship.r), u: toGalaxy(src, ship.u) };
      assert.equal(jumpTurbulence(J).env, 0, 'the buffeting is over as the trip ends');
      // where the trip's pass puts the star ahead on its last frame (the card's sums: jumpUniforms and the projection)
      const d = session.destination;
      field = jumpField(SEED, space, sol, session.sky, d.sys, d.sky);
      const U = jumpUniforms(jumpView(session), field, { f: ship.f, r: ship.r, u: ship.u });
      dirBefore = U.toStar.slice(0, 3);
      pix = project(dirBefore, { f: U.f, r: U.r, u: U.u }, VIEW);
      const plan = planArrival(session); planned = plan.ship.p;
      commitArrival(session, profile, plan);
    }
  }
  const dst = session.scene.sys, after = { f: toGalaxy(dst, ship.f), r: toGalaxy(dst, ship.r), u: toGalaxy(dst, ship.u) };
  for (const k of ['f', 'r', 'u']) assert.ok(ang(before[k], after[k]) < 1e-6, `${k}: ${ang(before[k], after[k])} degrees across the switch`);
  // the ship drifted off the line it went in on, and arrives at rest at the planned distance from the star
  assert.ok(ang(toGalaxy(sol, att0.f), after.f) > TURB.drift[0] - 0.01, `arrived ${ang(toGalaxy(sol, att0.f), after.f).toFixed(2)} degrees off the line it went in on`);
  const R = session.scene.star.R;
  assert.deepEqual(ship.p, planned, 'where the plan puts it'); assert.ok(Math.abs(v3.len(ship.p) - (R * 6 + 2e5)) < R * 0.5, 'six radii and 200,000 km out');
  assert.equal(ship.throttle, 0.3); assert.equal(ship.mode, 'gravity'); // (owner 2026-12-24: arrival at 30% throttle, was 0) assert.equal(ship.shake, 0, 'no picture shake on arrival');
  // the star: in the scene, from the ship, where the trip's last frame drew it
  const toStar = v3.norm(v3.mul(ship.p, -1)), cam = { f: ship.f, r: ship.r, u: ship.u };
  assert.ok(ang(toGalaxy(dst, toStar), dirBefore) < 1e-6, 'the same direction in the galaxy');
  const here = project(toStar, cam, VIEW);
  assert.deepEqual(here, pix, `the same pixel: ${here} (the trip's ${pix})`);
  const off = Math.hypot(here[0] - VIEW.W / 2, here[1] - VIEW.H / 2);
  assert.ok(off > 10, `the star ${off.toFixed(0)} pixels off the middle of the picture: where the drift left it, not turned to`);
  // the HUD's target is the system's star or station, and it is ahead (within the drift, the drop-out's height and the frame)
  assert.ok(session.target === 'star' || session.target === 'station');
  assert.ok(ang(ship.f, toStar) < TURB.drift[1] + 2 * TURB.wander + 5, 'the star ahead, on the screen');
  // gravitational cruise from that attitude: throttle up and it flies the way it points
  const p0 = ship.p.slice();
  ship.throttle = 0.5;
  for (let i = 0; i < 30; i++) flyStep(session.scene, ship, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, 1 / 30);
  assert.equal(ship.mode, 'gravity');
  const moved = v3.sub(ship.p, p0);
  assert.ok(v3.len(moved) > 1 && ang(moved, ship.f) < 5, `flew ${v3.len(moved).toFixed(0)} km along its nose`);
  // the arrival's fade runs out
  for (let i = 0; i < 200; i++) arrivalTick(session, 1 / 60);
  assert.equal(jumpView(session), null);
});

test('the stretch: lengthening the whole departure, past the frame, and back to the exact sky as the trip ends', () => {
  const S = STRETCH, C = [160, 90], frame = [[0, 0], [319, 0], [0, 179], [319, 179], [160, 90], [161, 90], [40, 120], [300, 20]];
  assert.equal(stretchGrow(0), 0); assert.equal(stretchGrow(1), 1);
  // at the jump's first moment nothing is stretched: the card's sky is the raster's there (the no-cut check)
  assert.deepEqual(stretchOf({ phase: 'tunnel', elapsed: 0, u: 0, sceneK: 1 }), { sIn: 0, sOut: 0, bIn: 0, bOut: 0 });
  // the departure: every streak only ever lengthens and moves out
  let prev = null;
  for (let e = 0; e <= S.starS + 0.5; e += 1 / 120) {
    const st = stretchOf({ phase: 'tunnel', elapsed: e, u: e / CONTINUUM.tunnelS, sceneK: 1 });
    if (prev) for (const k of ['sIn', 'sOut', 'bIn', 'bOut']) assert.ok(st[k] >= prev[k] - 1e-12, `${k} at ${e.toFixed(3)} s`);
    assert.ok(st.sIn <= st.sOut && st.bIn <= st.bOut, 'the head inside the tail');
    if (prev) for (const h of frame) {
      const a = streakEnds(h, C, st.sIn, st.sOut, S.starPush), b = streakEnds(h, C, prev.sIn, prev.sOut, S.starPush);
      assert.ok(v3.len([a.b[0] - a.a[0], a.b[1] - a.a[1], 0]) >= v3.len([b.b[0] - b.a[0], b.b[1] - b.a[1], 0]) - 1e-9, 'the star\'s streak lengthens');
    }
    prev = st;
  }
  // by the departure's end the live picture is past the frame: everything's inner end is out, wherever the point ahead is near the middle
  const end = stretchOf({ phase: 'tunnel', elapsed: CONTINUUM.departS, u: CONTINUUM.departS / CONTINUUM.tunnelS, sceneK: 0 });
  const out = (p) => p[0] < 0 || p[0] >= 320 || p[1] < 0 || p[1] >= 180;
  for (const c of [[160, 90], [140, 100], [180, 75]]) for (let x = 0; x < 320; x += 7) for (let y = 0; y < 180; y += 7) assert.ok(out(streakEnds([x, y], c, end.bIn, end.bOut, S.bodyPush).a), `(${x}, ${y}) from (${c}) is past the edge`);
  // a star right on the point ahead has no line to stretch along: it stays a point (the push eased in over STAR_SOFT pixels)
  { const st = stretchOf({ phase: 'tunnel', elapsed: 5, u: 0.5, sceneK: 0 }), e = streakEnds(C, C, st.sIn, st.sOut, S.starPush, STAR_SOFT); assert.deepEqual([e.a, e.b], [C, C]); }
  // and the stars' streaks reach past it: one 30 pixels out from the point ahead
  const mid = stretchOf({ phase: 'tunnel', elapsed: 5, u: 0.5, sceneK: 0 });
  assert.ok(out(streakEnds([190, 90], C, mid.sIn, mid.sOut, S.starPush).b), 'mid-trip a star\'s streak runs past the edge');
  // the arrival: shrinking (the head first), snapping to nothing as the trip ends; after the switch the stars are exact
  prev = null;
  for (let u = S.arriveFrom; u <= 1 + 1e-9; u += 0.002) {
    const st = stretchOf({ phase: 'tunnel', elapsed: u * 10, u: Math.min(1, u), sceneK: 0 });
    if (prev) assert.ok(st.sIn <= prev.sIn + 1e-12 && st.sOut <= prev.sOut + 1e-12, `shrinking at ${u.toFixed(3)}`);
    prev = st;
  }
  const last = stretchOf({ phase: 'tunnel', elapsed: 10, u: 1, sceneK: 0 });
  assert.equal(last.sIn, 0); assert.equal(last.sOut, 0);
  assert.ok(stretchOf({ phase: 'tunnel', elapsed: 9.9, u: 0.99, sceneK: 0 }).sOut > 0.3, 'still a streak a moment before: a snap, not a fade');
  for (const h of frame) { const e = streakEnds(h, C, 0, 0, S.starPush); assert.deepEqual([e.a, e.b], [h, h], 'exactly in place'); }
  for (const t of [0, 0.2, 1]) { const a = stretchOf({ phase: 'arrive', t, sceneK: 0.3 }); assert.deepEqual(a, { sIn: 0, sOut: 0, bIn: 0, bOut: 0 }, 'after the switch: the new sky exactly, its worlds unsmeared'); }
  assert.equal(stretchOf({ phase: 'tunnel', elapsed: 5, u: 0.5, still: true }).sOut, 0, 'held still for the no-cut check');
});

test('the presentation\'s weights: the trip\'s pass carries the stars and band from the first frame to the last, the live sky\'s left out', () => {
  const F = flight(), { session, profile, ship } = F;
  enter(F); stageNow(session, { space });
  const d = session.destination, fld = jumpField(SEED, space, sol, session.sky, d.sys, d.sky), cam = { f: ship.f, r: ship.r, u: ship.u };
  let U = jumpUniforms(jumpView(session), fld, cam);
  assert.equal(U.starK, 1); assert.deepEqual(U.endW, [0, 1], 'the star ahead a star of the sky (whole), the star left with the scene');
  assert.equal(U.baseW, 1); assert.deepEqual(U.stretch.slice(0, 2), [0, 0]);
  session.jumpSceneK = 1; U = jumpUniforms(jumpView(session), fld, cam);
  assert.equal(U.starK, 0, 'the no-cut check: the raster\'s sky alone'); assert.equal(U.baseW, 1);
  session.jumpSceneK = null;
  while (session.jump) { const r = jumpTick(session, 1 / 60, { space, worlds: false }); if (r.arrive) commitArrival(session, profile, planArrival(session)); }
  for (let i = 0; i < 20; i++) arrivalTick(session, 1 / 60);
  const jv = jumpView(session);
  U = jumpUniforms(jv, fld, { f: ship.f, r: ship.r, u: ship.u });
  assert.ok(Math.abs(U.endW[1] - (1 - jv.sceneK)) < 1e-12, 'after the switch the trip\'s glow of the new star crosses over with its disc');
  assert.equal(U.baseW, jv.sceneK, 'and the new system\'s worlds fade in under the stars');
  // the card's code carries the same sums (the stretch, the weights)
  assert.match(STAR_VS, /stretchAt\(h0, uStr\.x, pu, 2\.0 \* S\)/); assert.match(STAR_VS, /uEnd == 0 \? uStarK : ew/);
  assert.match(MIX_FS, /vec3 smear\(vec2 X\)/); assert.match(BAND_VS, /uStarK/);
  assert.ok(travelK(1) === 1);
});
