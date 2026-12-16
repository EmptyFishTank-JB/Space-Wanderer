// The saucer (hover-saucer) as a third craft with a cockpit (assets/models/SAUCER_HANDOVER.md): its cockpit, pilots, screens and canopy load beside the racer's and the orb's, which are unchanged; the canopy lifts and tips by its
// boarding sequence and carries the hull's glass and frame, the rear screen, the rams and the dice; the drive ring's spin never seems to turn backward; the dice hang along the felt pull on a spring within their limit; the pilot's
// right hand leaves the wheel for the hand brake while drifting (a blend of quaternions); the side jets fire in diagonal pairs; and all of it bakes for the graphics card within its 24 groups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hasCockpit, cockpitOf, pilotsOf, cockpitMesh, pilotMesh, cockpitRig, pilotRig, poseWeights, posePoly, groupMoves, groupCount, chairOf, cockpitGroups, controlsOf, holdsOf, moveAngle, posedPoint, lightOf } from '../src/vehicles/cockpit.js';
import { vehicleMesh, modelOf, turnAbout, turned, turnMatrix } from '../src/vehicles/model.js';
import { boardingOf, boardValues, boardPre, boardRules, stepBoard, hullRigOf, hullPosePoly, hullGroupMoves, sideJetsOf, boardPoint, boardOnModel, jetPuffs } from '../src/vehicles/boarding.js';
import { newSkids, stepSkids } from '../src/vehicles/skids.js';
import { newMotion, stepMotion, motionSteps, newHolds, stepHolds, holdBlend, holdTurns, qSlerp, turnOfQ, poseQ, stepCap, spinTarget, MOTION, HOLD, VANES } from '../src/vehicles/motion.js';
import { SCREEN_SIZES, newScreens } from '../src/vehicles/screens.js';
import { speedMeshOf } from '../src/flight/speedermesh.js';
import { posedParts, bakePolys, TexAtlas, GROUPS } from '../src/flight/gpu-models.js';
import { newOccupants, occupantModels, skipGlassOf } from '../src/flight/occupants.js';

const SA = 'hover-saucer', RACER = 'hover-racer', ORB = 'hover-sphere', D2R = Math.PI / 180;
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const vnear = (a, b, e = 1e-6) => a.forEach((x, i) => near(x, b[i], e));
const env = () => ({ atlas: new TexAtlas(), stationTex: null });
const C = cockpitOf(SA);

test('the saucer has its cockpit, pilots and screens; the racer\'s and the orb\'s are as they were', () => {
  assert.ok(hasCockpit(SA) && hasCockpit(RACER) && hasCockpit(ORB));
  assert.deepEqual([0, 1, 2].map((l) => cockpitMesh(l, { craft: SA, seated: false }).tris), [22734, 3200, 400]);
  assert.deepEqual([0, 1, 2].map((l) => pilotMesh('pilot-m', l, SA).tris), [10350, 1424, 272]);
  assert.deepEqual([0, 1, 2].map((l) => pilotMesh('pilot-f', l, SA).tris), [10399, 1424, 272]);
  assert.deepEqual([0, 1, 2].map((l) => cockpitMesh(l, { seated: false }).tris), [27769, 3192, 400], 'the racer by default (racer rework: new triangle counts)');
  assert.deepEqual([0, 1, 2].map((l) => cockpitMesh(l, { craft: ORB, seated: false }).tris), [33079, 3299, 400], 'the orb, unchanged');
  assert.equal(pilotMesh('pilot-m', 0).tris, 10348); assert.deepEqual([0, 1, 2].map((l) => pilotMesh('pilot-m', l, ORB).tris), [10339, 1424, 272]);
  assert.equal(C.craft, SA); assert.notEqual(pilotsOf(SA)['pilot-m'], pilotsOf(RACER)['pilot-m']);
  assert.deepEqual(C.markers.eye, [2.65, 0, 2.36]);
  // the racer's rig is the plain one it had; the orb's has its chains
  // racer rework: its rig has a canopy chain now (act, craft, steps beside mats and moves), and the chained polygons carry xs
  assert.ok(['mats', 'moves'].every((k) => k in cockpitRig(controlsOf({ steer: 0.5, thr: 1 }), RACER)));
  assert.ok(cockpitMesh(0).some((p) => p.part === 'canopy_pad' && p.xs));
  assert.ok(holdsOf(SA).hand_brake && !holdsOf(RACER) && !holdsOf(ORB));
  // the screens: the saucer's quads have their own shapes
  assert.deepEqual(Object.values(SCREEN_SIZES[SA]), [[76, 40], [40, 27], [40, 27], [96, 23]]); assert.equal(newScreens(SA).tex.screen_1.w, 76);
  assert.equal(newScreens().tex.screen_1.w, 64); assert.equal(newScreens(ORB).tex.screen_1.w, 80);
  // the hull's old inside goes with the glass
  assert.deepEqual(skipGlassOf(SA), ['cockpit', 'canopy_glass']);
});

test('the wheel steers 36 degrees each way, the hand brake and the pedals follow drift and brake, the skid lever follows the skids', () => {
  const ang = (ctl, n) => cockpitRig(controlsOf(ctl), SA).moves[n] / D2R;
  near(ang({ steer: -1 }, 'wheel'), 36, 1e-9); near(ang({ steer: 1 }, 'wheel'), -36, 1e-9); near(ang({ steer: 0 }, 'wheel'), 0, 1e-9); near(ang({ steer: 0.5 }, 'wheel'), -18, 1e-9);
  near(ang({ drifting: true }, 'hand_brake'), -24, 1e-9); near(ang({ drifting: true }, 'pedal_r'), 8, 1e-9);
  near(ang({}, 'pedal_l'), 0); near(cockpitRig(controlsOf({}, { brake: 1 }), SA).moves.pedal_l / D2R, 8, 1e-9);
  near(cockpitRig({ ...controlsOf({}), skids_down: 1 }, SA).moves.skid_lever / D2R, 46, 1e-9); near(cockpitRig({ ...controlsOf({}), skids_down: 0 }, SA).moves.skid_lever, 0);
  // a held lever follows the hand, not the craft's drift (ext.hold: the hand's own 0..1)
  near(cockpitRig(controlsOf({ drifting: true }), SA, { hold: { hand_brake: 0.5 } }).moves.hand_brake / D2R, -12, 1e-9);
  // the wheel moves its polygons about its point and axis, the pedal does not move at rest
  const m = cockpitMesh(0, { craft: SA }), w = m.find((p) => p.part === 'wheel'), rig = cockpitRig(controlsOf({ steer: 1 }), SA);
  const q = posePoly(w, rig); assert.ok(q); vnear(q.pts[0], turnAbout(w.pts[0], C.moves[0], -36 * D2R), 1e-9);
  assert.equal(posePoly(m.find((p) => p.part === 'pedal_l'), rig), null);
  // the pilot's pose for skids moves while the lever moves; eject stays posable only
  const wts = poseWeights({ ...controlsOf({}), skids_down: 0.5 }); assert.ok(wts.skids > 0.9 && !wts.eject && !wts.eject_pull);
  assert.ok(!poseWeights({ ...controlsOf({}), skids_down: 0 }).skids && !poseWeights({ ...controlsOf({}), skids_down: 1 }).skids);
  const P = pilotsOf(SA)['pilot-f']; assert.ok(P.morePoses.skids && P.morePoses.eject && P.morePoses.eject_pull);
  const pr = pilotRig('pilot-f', poseWeights({ ...controlsOf({}), skids_down: 0.5 }), 'outside', SA), h = pilotMesh('pilot-f', 0, SA).find((p) => p.bn === 'hand_r');
  assert.ok(posePoly(h, pr), 'the right hand goes to the lever');
  assert.equal(posePoly(h, pilotRig('pilot-f', poseWeights({ ...controlsOf({}), skids_down: 0 }), 'outside', SA)), null);
});

test('the canopy: lifted and tipped parked and open, as modeled flying; the tip comes only once it is up; the hull\'s glass and frame and the cockpit\'s dependents move with it', () => {
  const B = boardingOf(SA);
  assert.ok(B && B.moves.map((m) => m.name).join() === 'canopy_lift,canopy_tip,eject_handle' && B.sequence.length === 5);
  const lift = B.moves[0], tip = B.moves[1]; assert.equal(tip.parent, 'canopy_lift'); assert.deepEqual(lift.slide, [0, 0, 0.16]); near(tip.degrees, 52);
  const v0 = boardValues(SA, 0), v1 = boardValues(SA, B.seconds);
  near(v0.canopy_lift, 1); near(v0.canopy_tip, 1); near(v1.canopy_lift, 0); near(v1.canopy_tip, 0); near(v0.engines, 0); near(v1.engines, 1); near(v0.eject_handle, 0);
  near(boardPre(B), 4.0);
  for (let u = 0; u <= B.seconds; u += 0.01) assert.deepEqual(boardRules(boardValues(SA, u)), [], `u=${u.toFixed(2)}`);
  // the rule itself: a tip with the canopy half way up is broken
  assert.equal(boardRules({ canopy_tip: 0.5, canopy_lift: 0.5 }).length, 1); assert.deepEqual(boardRules({ canopy_tip: 1, canopy_lift: 1 }), []);
  // the launch runs: the tip first, then the canopy comes down
  near(boardValues(SA, 2.4).canopy_tip, 0, 1e-9); near(boardValues(SA, 2.4).canopy_lift, 1, 1e-9); near(boardValues(SA, 1.4).canopy_tip, 0.5, 1e-9); near(boardValues(SA, 2.7).canopy_lift, 0.5, 1e-9);
  // the clock: forward to the pre-lift end, back once set down
  const k = newSkids(SA); assert.equal(k.u, 0);
  for (let i = 0; i < 60 * 8; i++) stepSkids(k, 1 / 60, { go: false, finished: false, speed: 0, steer: 0 });
  near(k.u, boardPre(B), 1e-9);
  for (let i = 0; i < 60 * 30; i++) stepSkids(k, 1 / 60, { go: true, finished: true, speed: 0, steer: 0 });
  near(k.u, 0, 1e-9);
  // the hull: glass and frame go through the slide then the tip (a move, then its parent's)
  const m = { craft: SA }, k2 = newSkids(SA); boardOnModel(m, k2); assert.ok(m.board && m.hrig && m.hrig.board);
  const hull = vehicleMesh(SA, 0), moved = new Set(hull.filter((p) => p.grp === 'hx:board').map((p) => p.part));
  assert.deepEqual([...moved].sort(), ['canopy_frame', 'canopy_glass']);
  const fp = hull.find((p) => p.part === 'canopy_frame'), q = hullPosePoly(fp, m.hrig), want = turnAbout(fp.pts[0], tip, 52 * D2R); want[2] += 0.16;
  vnear(q.pts[0], want, 1e-9); vnear(boardPoint(B, m.board, ['canopy_tip', 'canopy_lift'], fp.pts[0]), want, 1e-9);
  // flying: as modeled
  k2.u = boardPre(B); const f = { craft: SA }; boardOnModel(f, k2); assert.equal(f.board, null); assert.equal(f.hrig, null);
  // the cockpit: the rear mount, the rear screen, the rams and the dice take the same two moves; the dice have their swing first; the eject handle and the rest stay
  const crig = cockpitRig(controlsOf({}), SA, { board: m.board }), mesh = cockpitMesh(0, { craft: SA });
  for (const n of ['rear_mount', 'screen_4', 'canopy_rams', 'dice_l', 'dice_r']) {
    const p = mesh.find((x) => x.part === n); assert.ok(groupMoves(p.grp, crig), n);
    const pp = posePoly(p, crig), w2 = turnAbout(p.pts[0], tip, 52 * D2R); w2[2] += 0.16; vnear(pp.pts[0], w2, 1e-9);
  }
  assert.deepEqual(mesh.find((x) => x.part === 'dice_l').xs, ['sw:dice_l', 'bd:canopy_tip', 'bd:canopy_lift']);
  assert.equal(posePoly(mesh.find((x) => x.part === 'seat_harness' || x.part === 'lining'), crig), null);
  const frig = cockpitRig(controlsOf({}), SA, { board: null }); assert.ok(!groupMoves('ck:canopy_tip', frig));
  // seen from outside the canopy's parts follow too
  const out = cockpitMesh(2, { craft: SA }); assert.ok(out.some((p) => p.xs && p.xs.every((x) => x.startsWith('bd:'))));
});

test('the drive ring spins at idle, up to full with the throttle, boost while boosting, and never seems to turn backward', () => {
  const sp = C.spins[0]; assert.equal(sp.name, 'drive_ring'); assert.deepEqual(sp.degreesPerSecond, { idle: 60, full: 540, boost: 900 }); assert.equal(VANES.drive_ring, 9);
  near(spinTarget(sp, 0, false), 60); near(spinTarget(sp, 1, false), 540); near(spinTarget(sp, 0.5, false), 300); near(spinTarget(sp, 0, true), 900);
  // the steady rates
  const run = (S, thr, boost, n, dt = 1 / 60) => { let o; for (let i = 0; i < n; i++) o = stepMotion(S, C, dt, { thr, boosting: boost }); return o.spins.drive_ring; };
  let S = newMotion(C); near(run(S, 0, false, 120).rate, 60, 0.5); near(run(S, 1, false, 240).rate, 540, 0.5); near(run(S, 1, true, 240).rate, 900, 0.5); near(run(S, 0, false, 240).rate, 60, 0.5);
  // the gap between two vanes is 40 degrees: a step of 20 or more would seem to go backward; at no frame rate and for no rate does it happen
  near(stepCap('drive_ring'), 360 / 9 * 0.49); assert.ok(stepCap('drive_ring') < 20);
  for (const fps of [240, 144, 120, 60, 59.94, 30, 24, 15, 10]) {
    const S2 = newMotion(C); let last = 0, worst = 0, fastest = 0;
    for (let i = 0; i < fps * 6; i++) { const o = stepMotion(S2, C, 1 / fps, { thr: 1, boosting: true }).spins.drive_ring; worst = Math.max(worst, o.step); fastest = Math.max(fastest, o.rate); const d = (o.ang - last + 360) % 360; near(d, o.step, 1e-9); last = o.ang; }
    assert.ok(worst < 20, `${fps} fps: ${worst} degrees a frame`); assert.ok(fastest <= MOTION.rateMax && MOTION.rateMax < 1200);
    if (fps >= 60) near(worst * fps >= 899 ? 1 : 0, 1); // (it still turns as asked where it can)
  }
  // an absurd export (5,000 a second) is held to the limit
  const wild = { ...C, spins: [{ ...sp, degreesPerSecond: { idle: 5000, full: 9000, boost: 9000 } }] }, W = newMotion(wild);
  for (let i = 0; i < 120; i++) { const o = stepMotion(W, wild, 1 / 60, { thr: 1, boosting: true }).spins.drive_ring; assert.ok(o.step < 20 && o.rate <= MOTION.rateMax && o.step >= 0); }
  // the same clock reading twice is the caller's to avoid; a big dt is clamped
  const big = newMotion(C), o = stepMotion(big, C, 5, { thr: 1, boosting: true }).spins.drive_ring; assert.ok(o.step < 20);
  // the rig: the ring turns about its point and axis by the angle; at rest of angle 0 it stands off
  const st = motionSteps(C, S.out); assert.ok(st['sp:drive_ring'].on); near(st['sp:drive_ring'].ang, S.out.spins.drive_ring.ang * D2R);
  const mesh = cockpitMesh(0, { craft: SA }), ring = mesh.find((p) => p.part === 'drive_ring'), crig = cockpitRig(controlsOf({}), SA, { motion: st });
  assert.equal(ring.grp, 'ck:drive_ring'); assert.ok(groupMoves('ck:drive_ring', crig));
  vnear(posePoly(ring, crig).pts[0], turnAbout(ring.pts[0], sp, st['sp:drive_ring'].ang), 1e-9);
  assert.ok(!groupMoves('ck:drive_ring', cockpitRig(controlsOf({}), SA)), 'with no motion given it stands as modeled');
});

test('the dice hang along the felt pull on a spring, within their limit, and go up with the canopy', () => {
  const [dl, dr] = C.swings; assert.equal(dl.name, 'dice_l'); assert.deepEqual(dl.spring, [90, 5]); near(dl.max, 25);
  const ang = (o, n) => o.swings[n].ang, run = (S, cabin, n, dt = 1 / 60) => { let o; for (let i = 0; i < n; i++) o = stepMotion(S, C, dt, { thr: 0, boosting: false, cabin }); return o; };
  // at rest (and in a quiet cabin) they hang straight
  const S = newMotion(C); let o = run(S, { up: [0, 0, 1], acc: [0, 0, 0], g: 3.7 }, 60); near(ang(o, 'dice_l'), 0, 1e-9); near(ang(o, 'dice_r'), 0, 1e-9);
  assert.ok(!motionSteps(C, o)['sw:dice_l'].on);
  // a gentle pull to the side (acceleration 0.2 g aft): they lean to it, settling on the pull's own angle: atan(0.2)
  o = run(S, { up: [0, 0, 1], acc: [0.74, 0, 0], g: 3.7 }, 600); near(ang(o, 'dice_l'), Math.atan(0.2) / D2R, 0.05);
  const st = motionSteps(C, o)['sw:dice_l'], pull = [0.2, 0, 1].map((v) => v / Math.hypot(0.2, 0, 1)); assert.ok(st.on);
  vnear(turned(st.R, [0, 0, 1]), pull, 1e-9); // (the hanging direction's up is the felt up: the dice hang down along the pull)
  // a hard pull is held to `max`, at every moment of the spring's swing (an underdamped spring: it rings, but within it)
  const H = newMotion(C); let worst = 0;
  for (let i = 0; i < 600; i++) { const hard = Math.floor(i / 90) % 2 ? [0, 0, 1] : [0, 3.7 * 3, 0]; const q = stepMotion(H, C, 1 / 60, { thr: 0, boosting: false, cabin: { up: [0, 0, 1], acc: hard, g: 3.7 } }); for (const d of [dl, dr]) worst = Math.max(worst, ang(q, d.name)); }
  assert.ok(worst <= 25 + 1e-9 && worst > 24, `worst ${worst}`);
  // it springs: after the pull is gone the lean falls back through straight (it does not snap)
  const R = newMotion(C); run(R, { up: [0, 0, 1], acc: [0, 3.7, 0], g: 3.7 }, 300); const mid = stepMotion(R, C, 1 / 60, { thr: 0, boosting: false, cabin: { up: [0, 0, 1], acc: [0, 0, 0], g: 3.7 } });
  assert.ok(ang(mid, 'dice_l') > 20, 'one frame after, still leaning (not a snap)'); const back = run(R, { up: [0, 0, 1], acc: [0, 0, 0], g: 3.7 }, 400); near(ang(back, 'dice_l'), 0, 0.01);
  // a big step in time is no worse (the spring is stepped in substeps)
  const L = newMotion(C); for (let i = 0; i < 40; i++) { const q = stepMotion(L, C, 0.1, { thr: 0, boosting: false, cabin: { up: [0, 0, 1], acc: [i % 2 ? 50 : -50, 0, 0], g: 3.7 } }); assert.ok(ang(q, 'dice_l') <= 25 + 1e-9 && Number.isFinite(ang(q, 'dice_l'))); }
  // the dice are two groups of their own, beside the canopy's; they go through their swing and then the canopy's moves
  const mesh = cockpitMesh(0, { craft: SA }), die = mesh.find((p) => p.part === 'dice_l'), cr = cockpitRig(controlsOf({}), SA, { motion: motionSteps(C, o), board: boardValues(SA, 0) });
  const tip = boardingOf(SA).moves[1], p0 = posePoly(die, cockpitRig(controlsOf({}), SA, { motion: motionSteps(C, o) })).pts[0], want = turnAbout(p0, tip, 52 * D2R); want[2] += 0.16;
  vnear(posePoly(die, cr).pts[0], want, 1e-9);
  assert.ok(new Set(mesh.filter((p) => p.part === 'dice_l' || p.part === 'dice_r').map((p) => p.grp)).size === 2);
  // with no cabin given (seen from outside) they hang straight
  assert.ok(!motionSteps(C, stepMotion(newMotion(C), C, 1 / 60, { thr: 0, boosting: false })).hasOwnProperty('x') && !motionSteps(C, stepMotion(newMotion(C), C, 1 / 60, { thr: 0 }))['sw:dice_r'].on);
});

test('the hand leaves the wheel for the hand brake: steering pose to up, then to pulled with the lever, and back; a blend of quaternions', () => {
  const H = holdsOf(SA).hand_brake; assert.equal(H.input, 'drift'); assert.deepEqual(H.bones, ['upper_arm_r', 'forearm_r', 'hand_r']);
  // the phases: 0.15 s to up, then 0.15 s to pulled; back the same way (the lever's end first)
  const S = newHolds({ hand_brake: H }), ctl = (d) => ({ drift: d }), at = () => S.by.hand_brake;
  stepHolds(S, { hand_brake: H }, 0.075, ctl(1)); near(at().a, 0.5, 1e-9); near(at().b, 0);
  stepHolds(S, { hand_brake: H }, 0.075, ctl(1)); near(at().a, 1, 1e-9); near(at().b, 0);
  stepHolds(S, { hand_brake: H }, 0.075, ctl(1)); stepHolds(S, { hand_brake: H }, 0.075, ctl(1)); near(at().a, 1); near(at().b, 1, 1e-9); // (a step is held to 0.1 s: two halves)
  stepHolds(S, { hand_brake: H }, 0.075, ctl(0)); near(at().b, 0.5, 1e-9); near(at().a, 1);
  stepHolds(S, { hand_brake: H }, 0.075, ctl(0)); near(at().b, 0); near(at().a, 1);
  stepHolds(S, { hand_brake: H }, 0.075, ctl(0)); stepHolds(S, { hand_brake: H }, 0.075, ctl(0)); near(at().a, 0); near(at().b, 0); near(HOLD.time, 0.15);
  assert.deepEqual(holdBlend({ a: 0, b: 1 }), { a: 0, b: 1 }); near(holdBlend({ a: 0.5, b: 0.5 }).a, 0.5); // (smoothstep: the ends are the ends)
  for (const who of ['pilot-m', 'pilot-f']) {
    const P = pilotsOf(SA)[who], HH = P.holds.hand_brake, mesh = pilotMesh(who, 0, SA);
    // a posed point of each bone of the right arm under a rig, against the handover's formula by hand
    const byName = new Map(P.bones.map((b) => [b.name, b]));
    const chainTurns = (bn, turns) => { const out = []; for (let b = byName.get(bn); b; b = b.parent ? byName.get(b.parent) : null) if (turns[b.name]) out.push([b, turns[b.name]]); return out; };
    const byHand = (bn, p, turns) => { let q = p; for (const [b, t] of chainTurns(bn, turns)) q = turnAbout(q, { point: b.head, axis: t.axis }, t.deg * D2R); return q; };
    for (const steer of [-1, 0, 0.6, 1]) {
      const w = poseWeights({ ...controlsOf({}), steer }), pl = (st) => pilotRig(who, w, 'outside', SA, null, st);
      const steerTurn = {}; for (const [bn, t] of Object.entries(P.poses[steer < 0 ? 'steer_l' : 'steer_r'])) steerTurn[bn] = { axis: t.axis, deg: t.deg * Math.abs(steer) };
      for (const bn of HH.bones) {
        const poly = mesh.find((p) => p.bn === bn), p = poly.pts[0];
        // a = 0: the steering pose, as with no hold at all
        vnear(posedPoint(p, bn, pl({ hand_brake: { a: 0, b: 0 } })), posedPoint(p, bn, pl(null)), 1e-12);
        // a = 1, b = 0: `up`; a = b = 1: `pulled` (the bones above them in the chain take their own: the shoulder's turn is the upper arm's, so use the listed bones' own)
        const upT = {}, pulledT = {}; for (const b of HH.bones) { upT[b] = HH.up[b]; pulledT[b] = HH.pulled[b]; } // (each pilot's own)
        for (const [name, st, T] of [['up', { a: 1, b: 0 }, upT], ['pulled', { a: 1, b: 1 }, pulledT]]) {
          const rest = {}; for (const [b, t] of Object.entries(steerTurn)) if (!HH.bones.includes(b)) rest[b] = t; // (the other bones of the chain: the steer pose's, before the hold's turns)
          const ours = posedPoint(p, bn, pl({ hand_brake: st })), mine = [...chainTurns(bn, { ...rest, ...T })];
          let q = p; for (const [b, t] of mine) q = turnAbout(q, { point: b.head, axis: t.axis }, t.deg * D2R); // (the handover's loop: the bone's own turn, then each parent's)
          vnear(ours, q, 1e-9); void name; void byHand;
        }
      }
      // in between: the quaternions are unit, the blend is on the short way, and it is not the same as scaling the degrees
      for (const [a, b] of [[0, 0], [0.25, 0], [0.5, 0], [1, 0], [1, 0.3], [1, 0.5], [1, 1]]) {
        const steerQ = {}; for (const [bn, t] of Object.entries(steerTurn)) steerQ[bn] = [{ axis: t.axis, deg: t.deg, w: 1 }];
        for (const t of holdTurns(HH, steerQ, a, b)) { near(Math.hypot(...t.q), 1, 1e-12); assert.ok(t.ang >= 0 && t.ang <= Math.PI + 1e-9); const rt = poseQ({ axis: t.axis, deg: t.ang / D2R }); near(Math.abs(rt[0] * t.q[0] + rt[1] * t.q[1] + rt[2] * t.q[2] + rt[3] * t.q[3]), 1, 1e-9); }
      }
    }
    // the middle of the way is not the linear one: half way from up to pulled is half the *rotation*, not half of each angle (the forearm's axes differ a good deal)
    const half = holdTurns(HH, {}, 1, 0.5).find((t) => t.bone === 'forearm_r'), lin = HH.up.forearm_r.deg / 2 + HH.pulled.forearm_r.deg / 2;
    assert.ok(Math.abs(half.ang / D2R - lin) > 0.5, `${who}: ${half.ang / D2R} vs ${lin}`);
    // pose polygons: with a = 0 the right hand polygon is as posed without a hold; with a hold it is posed by the quaternion chain
    const hp = mesh.find((p) => p.bn === 'hand_r'); assert.ok(posePoly(hp, pilotRig(who, poseWeights(controlsOf({})), 'outside', SA, null, { hand_brake: { a: 1, b: 0 } })));
    assert.equal(posePoly(hp, pilotRig(who, poseWeights(controlsOf({})), 'outside', SA, null, { hand_brake: { a: 0, b: 0 } })), null);
  }
  // slerp's ends and the short way
  const q1 = poseQ({ axis: [1, 0, 0], deg: 170 }), q2 = poseQ({ axis: [1, 0, 0], deg: -170 });
  assert.deepEqual(qSlerp(q1, q2, 0).map((v) => +v.toFixed(9)), q1.map((v) => +v.toFixed(9))); assert.deepEqual(qSlerp(q1, q2, 1).map((v) => +v.toFixed(9)), q2.map((v) => +v.toFixed(9)));
  near(turnOfQ(qSlerp(q1, q2, 0.5)).ang / D2R, 180, 1e-6); // (the short way round: through 180, not through 0)
  // the lever is pulled by the hand: the hold's b is the control's input, the lever's angle
  near(cockpitRig(controlsOf({}), SA, { hold: { hand_brake: 1 } }).moves.hand_brake / D2R, -24, 1e-9); near(cockpitRig(controlsOf({ drifting: true }), SA, { hold: { hand_brake: 0 } }).moves.hand_brake, 0);
});

test('the occupants step the saucer\'s extras once a clock reading: the ring turns, the dice swing, the hand goes to the lever and comes back', () => {
  const O = newOccupants('s'), r = { id: 'you', craft: SA, player: true }, m0 = () => ({ id: 'race:you', fr: 'f', p: [1e6, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], craft: SA, px: 300 });
  const drive = (t, drift, o = {}) => occupantModels({ O, r, ctl: { ...controlsOf({ steer: 0.5, thr: 1 }), drift, throttle: 1, ...o }, look: { yaw: 0, pitch: 0 }, cockpit: true, cabin: { up: [0, 0, 1], acc: [1.5, 0, 0], g: 3.7 }, hud: null, t, px: 300 }, m0());
  let out; for (let i = 0; i <= 12; i++) out = drive(i / 60, 0); // (0.2 s of cruising)
  let ck = out.find((x) => x.mesh === 'cockpit'), pl = out.find((x) => x.mesh === 'pilot');
  assert.equal(ck.craft, SA); assert.ok(ck.rig.steps['sp:drive_ring'].on && ck.rig.steps['sw:dice_l'].on); assert.ok(groupMoves('ck:drive_ring', ck.rig) && groupMoves('ck:dice_l', ck.rig));
  const a1 = ck.rig.steps['sp:drive_ring'].ang; out = drive(13 / 60, 0); assert.ok(out[0].rig.steps['sp:drive_ring'].ang > a1);
  const same = drive(13 / 60, 0); near(same[0].rig.steps['sp:drive_ring'].ang, out[0].rig.steps['sp:drive_ring'].ang, 1e-12); // (the same frame drawn twice: not stepped twice)
  assert.ok(Math.abs(ck.rig.moves.hand_brake) < 1e-9 && !pl.rig.chain('hand_r').some((t) => t.pv.axis[1] === H_UP.hand_r.axis[1]));
  // drift: 0.15 s to up (the lever still at rest), 0.15 more to pulled
  let t = 13; const go = (n, d) => { for (let i = 0; i < n; i++) { t++; out = drive(t / 60, d); } };
  go(8, 1); near(out[0].rig.moves.hand_brake, 0, 1e-9);
  go(11, 1); assert.ok(out[0].rig.moves.hand_brake / D2R < -23.9); // (0.3 s on: pulled)
  const pulled = out.find((x) => x.mesh === 'pilot').rig, hand = pilotMesh(out[1].who, 0, SA).find((p) => p.bn === 'hand_r');
  assert.ok(posePoly(hand, pulled));
  go(4, 0); assert.ok(out[0].rig.moves.hand_brake / D2R > -23 && out[0].rig.moves.hand_brake / D2R < -1, 'on its way back'); go(20, 0); near(out[0].rig.moves.hand_brake, 0, 1e-9);
  // seen from outside (no cockpit view): the ring and the dice stand as modeled
  const far = occupantModels({ O, r: { id: 'rival', craft: SA, player: false }, ctl: controlsOf({ steer: 0, thr: 0 }), px: 300, interior: true }, m0());
  assert.ok(far[0].rig.steps && !far[0].rig.steps['sp:drive_ring']);
});
const H_UP = holdsOf(SA).hand_brake.up;

test('the side jets fire in diagonal pairs; their throats are dark until they burn; the player\'s color goes on the hull and the cockpit', () => {
  const J = sideJetsOf(SA); assert.equal(J.length, 4);
  const pair = (side) => J.filter((j) => j.firesWhen === side).map((j) => j.id).sort();
  assert.deepEqual(pair('steer right'), ['side_fl', 'side_rr']); assert.deepEqual(pair('steer left'), ['side_fr', 'side_rl']);
  const k = newSkids(SA); k.rise = k.lift = 1; k.s = 1; k.u = boardPre(boardingOf(SA));
  for (let i = 0; i < 30; i++) stepBoard(k, 1 / 60, { steer: 1, go: true });
  assert.ok(k.sj.side_fl > 0.9 && k.sj.side_rr > 0.9 && k.sj.side_rl === 0 && k.sj.side_fr === 0);
  const hull = vehicleMesh(SA, 0), thr = hull.filter((p) => p.jet && p.lit), dark = thr[0].c, lit = thr[0].lit;
  assert.ok(thr.length > 0 && dark.every((v, i) => v < lit[i]));
  const rig = hullRigOf(SA, null, k.sj); assert.ok(rig && hullGroupMoves('hx:jets', rig));
  const q = hullPosePoly(thr.find((p) => p.jet === 'side_fl'), rig); assert.equal(q.kind, 'lamp'); assert.equal(hullPosePoly(thr.find((p) => p.jet === 'side_rl'), rig), null);
  assert.equal(jetPuffs({ craft: SA, hrig: rig }).length, 2);
  // the color: `orange` (hull and cockpit) and `dice` are paint, `accent_light` is light
  const mats = Object.entries(C.materials).filter(([, v]) => v.player).map(([n, v]) => `${n}:${v.player}`).sort(); assert.deepEqual(mats, ['accent_light:light', 'dice:paint', 'orange:paint']);
  const tint = [235, 70, 90], plain = cockpitMesh(0, { craft: SA }), red = cockpitMesh(0, { craft: SA, tint });
  assert.equal(plain.length, red.length); assert.ok(red.filter((p, i) => p.c.join() !== plain[i].c.join()).length > 50);
  assert.ok(red.some((p) => p.c.join() === tint.join()) && red.some((p, i) => p.c.join() === lightOf(tint).join() && plain[i].c.join() !== p.c.join()));
  assert.ok(red.filter((p) => p.part === 'dice_l').every((p) => p.c.join() === tint.join()) || red.filter((p) => p.part === 'dice_l').some((p) => p.c.join() === tint.join()));
  const hr = vehicleMesh(SA, 0, tint); assert.ok(hr.some((p) => p.c.join() === tint.join()));
  assert.equal(cockpitMesh(0, { craft: SA, tint: null }), plain);
});

test('on the card: the saucer\'s meshes bake within the 24 groups, and the moving parts are posed in the dynamic stream', () => {
  assert.equal(GROUPS, 24);
  for (const lod of [0, 1]) for (const skid of [0, 1]) {
    const e = bakePolys(speedMeshOf({ mesh: 'speeder', craft: SA, lod, skid }, true), env());
    assert.ok(e.groups.size <= GROUPS && e.groups.has('hx:board') && e.groups.has('hx:jets'), `hull ${lod}/${skid}: ${e.groups.size}`);
  }
  const k = newSkids(SA), m = { mesh: 'speeder', craft: SA, lod: 0, skid: 0 }; boardOnModel(m, k);
  const e = bakePolys(speedMeshOf(m, true), env()), P = posedParts(e, m);
  assert.ok(P.excl & (1 << (e.groups.get('hx:board') - 1)) && P.polys.length > 50);
  const ck = speedMeshOf({ mesh: 'cockpit', craft: SA, lodGpu: 0 }, true), ce = bakePolys(ck, env());
  assert.equal(groupCount(ck), 10); assert.equal(cockpitGroups(SA).length, 10); assert.ok(ce.groups.size <= GROUPS);
  assert.deepEqual(cockpitGroups(SA).sort(), ['ck:canopy_tip', 'ck:dice_l', 'ck:dice_r', 'ck:drive_ring', 'ck:eject_handle', 'ck:hand_brake', 'ck:pedal_l', 'ck:pedal_r', 'ck:skid_lever', 'ck:wheel']);
  const S = newMotion(C), o = stepMotion(S, C, 1 / 60, { thr: 1, boosting: false, cabin: { up: [0, 0, 1], acc: [3, 0, 0], g: 3.7 } });
  const crig = cockpitRig(controlsOf({ steer: 0.5, thr: 1, drifting: true }), SA, { board: m.board, motion: motionSteps(C, o), hold: { hand_brake: 1 } }), cp = posedParts(ce, { mesh: 'cockpit', craft: SA, rig: crig });
  assert.ok(cp.excl && cp.polys.length > 1000);
  for (const who of ['pilot-m', 'pilot-f']) {
    const pm = speedMeshOf({ mesh: 'pilot', craft: SA, who, lodGpu: 0 }, true), pe = bakePolys(pm, env());
    assert.ok(pe.groups.size <= GROUPS && groupCount(pm) <= GROUPS, `${who}: ${pe.groups.size}`);
    const pr = pilotRig(who, poseWeights(controlsOf({ steer: -0.5, drifting: true })), 'cockpit', SA, chairOf(crig, SA), { hand_brake: { a: 1, b: 0.5 } }), pp = posedParts(pe, { mesh: 'pilot', craft: SA, rig: pr });
    assert.ok(pp.polys.length > 1000, `${who}: ${pp.polys.length}`);
  }
  assert.ok(modelOf(SA).boarding && modelOf(SA).sideJets.length === 4);
  // the outside levels: a rival's cockpit and pilot for looking in through the canopy
  assert.deepEqual([ck.tris, speedMeshOf({ mesh: 'cockpit', craft: SA, lodGpu: 2 }, true).tris, speedMeshOf({ mesh: 'pilot', craft: SA, who: 'pilot-m', lodGpu: 2 }, true).tris], [22546, 400, 272]); // (seated: the empty harness is left out of the full level)
});
