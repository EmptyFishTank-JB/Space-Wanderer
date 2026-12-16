// The orb (hover-sphere) as a second craft with a cockpit (assets/models/ORB_HANDOVER.md): its cockpit, pilots and levels load beside the racer's, which is unchanged; the hull's `cabin` is skipped with its `cockpit`;
// the things that float follow the handover's formulas; the boarding sequence has its end states and keeps its rules; the side jets fire in diagonal pairs; and all of it bakes for the graphics card within its 24 groups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COCKPIT, hasCockpit, cockpitOf, pilotsOf, cockpitMesh, pilotMesh, cockpitRig, pilotRig, poseWeights, posePoly, groupMoves, groupCount, chairOf, cockpitGroups, controlsOf, markersOf, lightOf } from '../src/vehicles/cockpit.js';
import { SKIP_GLASS, SKIP_HIDDEN, skipGlassOf, skipBareOf } from '../src/flight/occupants.js';
import { vehicleMesh, modelOf, turnAbout, turned, turnMatrix } from '../src/vehicles/model.js';
import { boardingOf, boardValues, boardPre, boardRules, stepBoard, newBoard, hullRigOf, hullPosePoly, hullGroupMoves, sideJetsOf, boardPoint, jetPuffs, boardOnModel } from '../src/vehicles/boarding.js';
import { newSkids, stepSkids } from '../src/vehicles/skids.js';
import { mugAngles, levelAngles, headingOf, shortestTurn, feltUp, newFloats, stepFloats, floatSteps } from '../src/vehicles/floats.js';
import { SCREEN_SIZES, newScreens } from '../src/vehicles/screens.js';
import { speedMeshOf } from '../src/flight/speedermesh.js';
import { posedParts, bakePolys, TexAtlas, GROUPS } from '../src/flight/gpu-models.js';

const ORB = 'hover-sphere', RACER = 'hover-racer', D2R = Math.PI / 180, near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const env = () => ({ atlas: new TexAtlas(), stationTex: null });
const vnear = (a, b, e = 1e-6) => a.forEach((x, i) => near(x, b[i], e));

test('a second craft has its cockpit, pilots and levels; the racer\'s are as they were', () => {
  assert.ok(hasCockpit(ORB) && hasCockpit(RACER) && !hasCockpit('placeholder')); // (the saucer has a cockpit now: the craft without one is the placeholder)
  assert.deepEqual([0, 1, 2].map((l) => cockpitMesh(l, { craft: ORB, seated: false }).tris), [33079, 3299, 400]); // (seated: the harness and the clear panes left out)
  assert.deepEqual([0, 1, 2].map((l) => cockpitMesh(l, { seated: false }).tris), [27769, 3192, 400], 'the racer by default, unchanged'); // (racer rework: 27,769 / 3,192 triangles)
  assert.equal(cockpitOf(ORB).craft, ORB); assert.equal(cockpitOf(RACER), COCKPIT);
  assert.notEqual(pilotsOf(ORB)['pilot-m'], pilotsOf(RACER)['pilot-m']);
  assert.deepEqual([0, 1, 2].map((l) => pilotMesh('pilot-m', l, ORB).tris), [10339, 1424, 272]);
  assert.deepEqual([0, 1, 2].map((l) => pilotMesh('pilot-f', l, ORB).tris), [10390, 1424, 272]);
  assert.equal(pilotMesh('pilot-m', 0).tris, 10348);
  assert.deepEqual(markersOf(ORB).eye, [0.42, 0, 2.51]);
  // the racer's rig is the plain one it had; its polygons carry the plain move, no chain
  const rr = cockpitRig(controlsOf({ steer: 0.5, thr: 1 }), RACER);
  // racer rework: the racer's rig now also has act, craft and steps (the canopy chain), so check what it keeps instead of the exact key list
  assert.ok(['mats', 'moves'].every((k) => k in rr));
  // racer rework: the racer's moving parts carry a chain now (the canopy's canopy_lift then canopy_tip, the level's swing); the fixed ones still have none
  assert.ok(cockpitMesh(0).some((p) => p.part === 'canopy_pad' && p.xs) && cockpitMesh(0).some((p) => !p.xs));
  assert.ok(Object.keys(SCREEN_SIZES[ORB]).length === 4 && newScreens(ORB).tex.screen_1.w === 80);
  assert.equal(newScreens().tex.screen_1.w, 64);
});

test('the orb\'s cockpit: panes stay hidden seated, the player\'s color goes on the paint and the light only where it is given', () => {
  const C = cockpitOf(ORB), seated = cockpitMesh(0, { craft: ORB }), parts = new Set(seated.map((p) => p.part));
  for (const n of C.panes) assert.ok(!parts.has(n), `${n} stays hidden`);
  const as = (m, mat) => m.filter((p) => p.part && C.matNames[0] && true).length && m;
  void as;
  const plain = cockpitMesh(0, { craft: ORB }), red = cockpitMesh(0, { craft: ORB, tint: [235, 70, 90] });
  assert.notEqual(plain, red);
  assert.equal(plain.length, red.length);
  const diff = plain.filter((p, i) => p.c.join() !== red[i].c.join());
  assert.ok(diff.length > 100, 'paint and light strips change');
  assert.ok(red.some((p, i) => p.c.join() === lightOf([235, 70, 90]).join() && plain[i].c.join() !== p.c.join()), 'the light is a shade brighter than the paint');
  assert.ok(lightOf([235, 70, 90]).every((v, i) => v >= [235, 70, 90][i]));
  assert.equal(cockpitMesh(0, { craft: ORB, tint: null }), plain, 'nobody has picked: as modeled');
  // the racer's cockpit has nothing marked: a color changes nothing
  // racer rework: the racer's orange and stitch are paint and its accent_light is light now, so a color does change it. (This assert.equal on two whole meshes failed and printed both, which ran out of memory: compare a small value instead.)
  assert.notEqual(cockpitMesh(0, { tint: [1, 2, 3] }).map((p) => p.c.join()).join('|'), cockpitMesh(0).map((p) => p.c.join()).join('|'));
  // the level option: the little ship in the ring instead of the world
  const ship = cockpitMesh(0, { craft: ORB, level: 'ship' }), sp = new Set(ship.map((p) => p.part));
  assert.ok(sp.has('gyro_ship') && !sp.has('gyro_globe') && !sp.has('gyro_you'));
  assert.ok(ship.filter((p) => p.part === 'gyro_ship').every((p) => p.grp === 'ck:gyro_globe'), 'it turns as the globe');
});

test('the hull\'s cabin is skipped with its cockpit; the racer keeps SKIP_GLASS', () => {
  assert.deepEqual(skipGlassOf(RACER), SKIP_GLASS);
  assert.deepEqual(skipGlassOf(ORB), ['cockpit', 'cabin', 'canopy_glass']);
  assert.ok(skipBareOf(ORB).includes('canopy_frame'));
  for (const s of SKIP_HIDDEN) assert.ok(skipGlassOf(ORB).includes(s));
  const whole = vehicleMesh(ORB, 0), cut = vehicleMesh(ORB, 0, null, false, skipGlassOf(ORB));
  const has = (m, n) => m.some((p) => p.part === n);
  assert.ok(has(whole, 'cabin') && has(whole, 'cockpit') && !has(cut, 'cabin') && !has(cut, 'cockpit') && !has(cut, 'canopy_glass') && has(cut, 'canopy_frame'));
});

test('the floats follow the handover\'s formulas', () => {
  const F = COCKPIT_ORB().floats, V = F.mug.vectors;
  // the mug: its up goes through plate, ring and fork back to the cabin's up
  const chainUp = (a) => { let p = [0, 0, 1]; for (const [axis, deg] of [[V.m, a.plate], [V.k, a.ring], [[0, 0, 1], a.fork]]) p = turnAbout(p, { point: [0, 0, 0], axis }, deg * D2R); return p; };
  for (const up of [[0, 0, 1], [0.3, 0.2, 0.93], [-0.5, 0.1, 0.86], [0.1, -0.7, 0.7], [0.4, 0.4, -0.8]]) {
    const l = Math.hypot(...up), u = up.map((v) => v / l), a = mugAngles(V, u, 0);
    vnear(chainUp(a), u, 1e-6); // (the export's vectors have 6 decimals)
  }
  // the old fork is kept where up is straight up; the nearest equivalent otherwise (never a flip)
  assert.equal(mugAngles(V, [0.001, 0, 1].map((v) => v / Math.hypot(0.001, 0, 1)), 37).fork, 37);
  const w = mugAngles(V, [0.5, 0.3, 0.81].map((v) => v / Math.hypot(0.5, 0.3, 0.81)), 0).fork, w2 = mugAngles(V, [0.5, 0.3, 0.81].map((v) => v / Math.hypot(0.5, 0.3, 0.81)), w + 170).fork;
  near(((w2 - w) / 180) % 1, 0, 1e-9);
  assert.ok(Math.abs(w2 - (w + 170)) <= 90 + 1e-9);
  // the felt up: gravity's plus the acceleration over g (forward acceleration leans it forward)
  const fu = feltUp([0, 0, 1], [3.7, 0, 0], 3.7); vnear(fu, [Math.SQRT1_2, 0, Math.SQRT1_2]);
  // the level: true gravity only
  const lv = levelAngles([0.5, 0.2, Math.sqrt(1 - 0.29)]);
  near(lv.ring, Math.atan2(-0.2, Math.sqrt(0.71))); near(lv.globe, Math.asin(0.5));
  // the compass: grows as the nose goes to starboard (the star at the nose's port side is the nose going to starboard of north)
  near(headingOf([1, 0, 0]), 0); assert.ok(headingOf([Math.SQRT1_2, -Math.SQRT1_2, 0]) > 0); near(headingOf([0, -1, 0]), Math.PI / 2);
  // the garden's ball: the shortest turn carries one up to the other, and the steps never flip through a half turn
  const a = [0, 0, 1], b = [0.6, 0, 0.8], R = shortestTurn(a, b); vnear(turned(R, a), b, 1e-9);
  const S = newFloats(F); let prev = null, maxStep = 0;
  for (let i = 0; i < 400; i++) {
    const ang = i * 0.03, up = [Math.sin(ang) * 0.8, 0, Math.cos(ang) * 0.8 + 0.2 * 0]; const l = Math.hypot(...up);
    const o = stepFloats(S, 1 / 60, { up: up.map((v) => v / l), acc: [0, 0, 0], g: 3.7 }), q = turned(o.garden, [0, 0, 1]);
    if (prev) maxStep = Math.max(maxStep, Math.acos(Math.min(1, prev[0] * q[0] + prev[1] * q[1] + prev[2] * q[2])));
    prev = q;
  }
  assert.ok(maxStep < 0.1, `the ball turns gently (${maxStep})`);
  // the coffee's surface follows the springs' coffee up, within its limit
  const T = newFloats(F); let o;
  for (let i = 0; i < 120; i++) o = stepFloats(T, 1 / 60, { up: [0, 0, 1], acc: i < 30 ? [4, 0, 0] : [0, 0, 0], g: 3.7 });
  assert.ok(o.coffee.every((c) => Math.abs(c) <= 11 + 1e-9));
  const st = floatSteps(F, o); assert.ok(st['fl:mug_fork'] && st['fl:coffee_a'] && st['fl:garden'] && st['fl:gyro_compass']);
});
function COCKPIT_ORB() { return cockpitOf(ORB); }

test('the sticks lean with the throttle and steer, the pedals brake and drift, and the lever follows the skids', () => {
  const C = cockpitOf(ORB), rig = cockpitRig({ steer: 1, throttle: 1, brake: 1, drift: 1, skids_down: 1 }, ORB);
  const stick = C.moves.find((m) => m.name === 'stick_r'), p0 = [0.71, 0.38, 2.0];
  const mesh = cockpitMesh(0, { craft: ORB }), poly = mesh.find((q) => q.part === 'stick_r');
  assert.deepEqual(poly.xs, ['th:stick_r', 'mv:stick_r', 'bd:chair']);
  assert.ok(rig.steps['th:stick_r'].on && rig.steps['mv:stick_r'].on && !rig.steps['bd:chair']);
  // the lean first (4 degrees about its own point), then the steer's 12.8
  const lean = turnAbout(p0, { point: stick.point, axis: C.throttle.axis }, 4 * D2R), want = turnAbout(lean, stick, 12.8 * D2R);
  let got = p0; for (const n of poly.xs) { const s = rig.steps[n]; if (s && s.on) got = turnAbout(got, s, s.ang, s.R); }
  vnear(got, want, 1e-9);
  for (const n of ['pedal_l', 'pedal_r', 'skid_lever']) assert.ok(mesh.find((q) => q.part === n).grp === `ck:${n}`);
  assert.ok(cockpitRig({ brake: 1 }, ORB).act.has('ck:pedal_l') && !cockpitRig({ brake: 1 }, ORB).act.has('ck:pedal_r'));
  // the pilot's throttle pose goes with it, and the skids pose while the lever moves; eject has no action: posable only
  const w = poseWeights({ throttle: 1, skids_down: 0.5, steer: 0.2 });
  assert.equal(w.throttle, 1); assert.equal(w.skids, 1); assert.equal(w.eject, undefined);
  const pr = pilotRig('pilot-m', { eject: 1 }, 'outside', ORB), bones = pilotsOf(ORB)['pilot-m'].morePoses.eject;
  assert.ok(Object.keys(bones).every((b) => pr.chain(b).length > 0));
});

test('the boarding sequence: parked and open at 0, flying as modeled at the end, forward to launch, back to land; its rules hold throughout', () => {
  const B = boardingOf(ORB);
  assert.ok(B && B.moves.length === 10 && B.sequence.length === 8);
  const v0 = boardValues(ORB, 0), v1 = boardValues(ORB, B.seconds);
  for (const mv of B.moves) { near(v0[mv.name], 1); near(v1[mv.name], 0); }
  near(v0.engines, 0); near(v1.engines, 1); near(v0.lift, 0); near(v1.lift, 1); near(v0.skids, 0); near(v1.skids, 1);
  near(boardPre(B), 8.5);
  for (let u = 0; u <= B.seconds; u += 0.02) assert.deepEqual(boardRules(boardValues(ORB, u)), [], `u=${u.toFixed(2)}`);
  // smoothstep: half way through a step is half
  near(boardValues(ORB, (0.33 + 2.17) / 2).chair, 0.5, 1e-9);
  // a point of the hull's door and of a wing tip (which goes with its door): the handover's moves, a move then its parent's
  const door = B.moves.find((m) => m.name === 'door_port'), p = [0.9, -1.8, 2.1];
  vnear(boardPoint(B, { door_port: 1 }, ['door_port'], p), turnAbout(p, door, -102 * D2R), 1e-9);
  const tip = B.moves.find((m) => m.name === 'wing_tip_port'), q = [0, -2.2, 2.2];
  vnear(boardPoint(B, { door_port: 1, wing_tip_port: 1 }, ['wing_tip_port', 'door_port'], q), turnAbout(turnAbout(q, tip, -90 * D2R), door, -102 * D2R), 1e-9);
  // the orb's clock: forward from the first moment to the pre-lift end, back once a finished racer has set down
  const k = newSkids(ORB); assert.equal(k.u, 0);
  for (let i = 0; i < 60 * 5; i++) stepSkids(k, 1 / 60, { go: false, finished: false, speed: 0, steer: 0 });
  near(k.u, boardPre(B), 1e-9);
  for (let i = 0; i < 60 * 6; i++) stepSkids(k, 1 / 60, { go: true, finished: false, speed: 100, steer: 0 });
  assert.ok(k.u === boardPre(B) && k.lift > 0.99 && k.t > 0.99);
  stepSkids(k, 1 / 60, { go: true, finished: true, speed: 100, steer: 0 }); assert.ok(k.u === boardPre(B), 'still flying');
  for (let i = 0; i < 60 * 30; i++) stepSkids(k, 1 / 60, { go: true, finished: true, speed: 0, steer: 0 });
  assert.ok(k.lift === 0 && k.s === 0 && k.u === 0, 'landed: parked and open again');
  // the racer has none
  // the racer rework gave it a boarding (the canopy); the old assert.equal(boardingOf(RACER), null) failed and printed the whole mesh-laden object, which ran out of memory: compare small values instead
  assert.ok(boardingOf(RACER)); assert.equal(typeof boardingOf(RACER).seconds, 'number'); assert.equal(typeof newSkids(RACER).u, 'number');
});

test('flying leaves the hull as modeled; parked poses its doors, tips and locks, the cockpit\'s doors, ladders and chair, and the pilot turns with the chair', () => {
  const k = newSkids(ORB), m = { craft: ORB, burnK: 1, thrust: 1 };
  boardOnModel(m, k);
  assert.ok(m.board && m.hrig && m.hrig.board); near(m.burnK, 0);
  k.u = boardPre(boardingOf(ORB)); const f = { craft: ORB }; boardOnModel(f, k); assert.equal(f.board, null); assert.equal(f.hrig, null);
  const hull = vehicleMesh(ORB, 0), moved = hull.filter((p) => p.grp === 'hx:board');
  assert.ok(moved.length > 100 && moved.every((p) => p.xs && p.xs.length >= 1));
  const rig = m.hrig, dp = moved.find((p) => p.part === 'wing_port'), q = hullPosePoly(dp, rig);
  assert.ok(q && q.pts.some((v, i) => Math.hypot(v[0] - dp.pts[i][0], v[1] - dp.pts[i][1], v[2] - dp.pts[i][2]) > 0.1));
  assert.ok(hullGroupMoves('hx:board', rig) && !hullGroupMoves('hx:jets', rig));
  const crig = cockpitRig(controlsOf({}), ORB, { board: m.board }), mesh = cockpitMesh(0, { craft: ORB });
  for (const n of ['chair', 'side_door_port', 'ladder_stbd', 'eject_handle']) { const p = mesh.find((x) => x.part === n); assert.ok(groupMoves(p.grp, crig), n); assert.ok(posePoly(p, crig), n); }
  // seen from outside the doors and the chair follow too
  const out = cockpitMesh(2, { craft: ORB }); assert.ok(out.some((p) => p.part === 'chair' && p.xs) && !out.some((p) => p.part === 'screen_1' && p.xs));
  // the chair turns the pilot: every bone's chain ends with it, every polygon of him is in a group that moves
  const chair = chairOf(crig, ORB); assert.ok(chair && chair.on); near(chair.ang, -180 * D2R, 1e-9);
  const pr = pilotRig('pilot-m', poseWeights(controlsOf({})), 'outside', ORB, chair), pm = pilotMesh('pilot-m', 0, ORB);
  assert.ok(pm.every((p) => p.grp && groupMoves(p.grp, pr)));
  const hips = pm.find((p) => p.bn === 'hips'), pp = posePoly(hips, pr);
  assert.ok(pp); vnear(pp.pts[0], turnAbout(hips.pts[0], { point: chair.point, axis: chair.axis }, -Math.PI), 1e-6);
  // flying: no chair, the static pilot
  const fr = pilotRig('pilot-m', poseWeights(controlsOf({})), 'outside', ORB, chairOf(cockpitRig(controlsOf({}), ORB, { board: null }), ORB));
  assert.ok(!groupMoves('b:rest', fr) && posePoly(hips, fr) === null);
});

test('the side jets fire in diagonal pairs: steer right fires front-left and rear-right, steer left the other two; their throats are dark until then', () => {
  const J = sideJetsOf(ORB); assert.equal(J.length, 4);
  const pair = (side) => J.filter((j) => j.firesWhen === side).map((j) => j.id).sort();
  assert.deepEqual(pair('steer right'), ['side_fl', 'side_rr']); assert.deepEqual(pair('steer left'), ['side_fr', 'side_rl']);
  const k = newSkids(ORB); k.rise = k.lift = 1; k.s = 1; k.u = 8.5;
  for (let i = 0; i < 30; i++) stepBoard(k, 1 / 60, { steer: 1, go: true });
  assert.ok(k.sj.side_fl > 0.9 && k.sj.side_rr > 0.9 && k.sj.side_rl === 0 && k.sj.side_fr === 0);
  for (let i = 0; i < 90; i++) stepBoard(k, 1 / 60, { steer: -1, go: true });
  assert.ok(k.sj.side_rl > 0.9 && k.sj.side_fr > 0.9 && k.sj.side_fl === 0 && k.sj.side_rr === 0);
  for (let i = 0; i < 90; i++) stepBoard(k, 1 / 60, { steer: 0.1, go: true }); assert.ok(Object.values(k.sj).every((s) => s === 0), 'a gentle steer fires none');
  const idle = newSkids(ORB); stepBoard(idle, 1, { steer: 1 }); assert.ok(Object.values(idle.sj).every((s) => s === 0), 'none on the ground');
  // the throat: dark at rest, its lit color burning; a short pale puff for each jet that fires
  const hull = vehicleMesh(ORB, 0), thr = hull.filter((p) => p.jet && p.lit), dark = thr[0].c, lit = thr[0].lit;
  assert.ok(thr.length > 0 && dark.every((v, i) => v < lit[i]));
  for (let i = 0; i < 30; i++) stepBoard(k, 1 / 60, { steer: 1, go: true });
  const rig = hullRigOf(ORB, null, k.sj); assert.ok(rig && hullGroupMoves('hx:jets', rig));
  const burning = thr.find((p) => p.jet === 'side_fl'), qq = hullPosePoly(burning, rig); assert.equal(qq.kind, 'lamp'); assert.ok(qq.c.every((v, i) => v > dark[i]));
  assert.equal(hullPosePoly(thr.find((p) => p.jet === 'side_rl'), rig), null);
  const puffs = jetPuffs({ craft: ORB, hrig: rig }); assert.deepEqual(puffs.length, 2);
  assert.equal(hullRigOf(ORB, null, { side_fl: 0 }), null);
});

test('on the card: the orb\'s meshes bake within the 24 groups, and the moving parts are posed in the dynamic stream', () => {
  assert.equal(GROUPS, 24);
  for (const lod of [0, 1]) for (const skid of [0, 1]) {
    const hull = speedMeshOf({ mesh: 'speeder', craft: ORB, lod, skid }, true), e = bakePolys(hull, env());
    assert.ok(e.groups.size <= GROUPS, `hull lod ${lod} skid ${skid}: ${e.groups.size}`);
    assert.ok(e.groups.has('hx:board') && e.groups.has('hx:jets'));
  }
  const k = newSkids(ORB), m = { mesh: 'speeder', craft: ORB, lod: 0, skid: 0 }; boardOnModel(m, k);
  const e = bakePolys(speedMeshOf(m, true), env()), P = posedParts(e, m);
  assert.ok(P.excl & (1 << (e.groups.get('hx:board') - 1)) && P.polys.length > 100);
  const flying = { mesh: 'speeder', craft: ORB, lod: 0, skid: 1 }; assert.deepEqual(posedParts(bakePolys(speedMeshOf(flying, true), env()), flying), { excl: 0, polys: [] });
  // the cockpit (19 groups in the full model) and both pilots, parked
  const ck = speedMeshOf({ mesh: 'cockpit', craft: ORB, lodGpu: 0 }, true), ce = bakePolys(ck, env());
  assert.equal(groupCount(ck), 19); assert.deepEqual(cockpitGroups(ORB).length, 19); assert.ok(ce.groups.size <= GROUPS);
  const crig = cockpitRig(controlsOf({ steer: 0.5, thr: 1 }), ORB, { board: m.board }), cp = posedParts(ce, { mesh: 'cockpit', craft: ORB, rig: crig });
  assert.ok(cp.excl && cp.polys.length > 1000);
  for (const who of ['pilot-m', 'pilot-f']) {
    const pm = speedMeshOf({ mesh: 'pilot', craft: ORB, who, lodGpu: 0 }, true), pe = bakePolys(pm, env());
    assert.ok(pe.groups.size <= GROUPS, `${who}: ${pe.groups.size}`);
    const pr = pilotRig(who, poseWeights(controlsOf({ steer: -0.5 })), 'outside', ORB, chairOf(crig, ORB)), pp = posedParts(pe, { mesh: 'pilot', craft: ORB, rig: pr });
    assert.equal(pp.polys.length, pm.length, `${who}: all of him is posed with the chair`);
  }
  // the card's cockpit and pilot at the level the racer's are: same API, other meshes
  assert.notEqual(speedMeshOf({ mesh: 'cockpit', craft: RACER, lodGpu: 0 }, true), ck);
  assert.ok(modelOf(ORB).boarding && modelOf(ORB).sideJets.length === 4);
});
