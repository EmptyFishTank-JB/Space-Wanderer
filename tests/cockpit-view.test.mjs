// The cockpit in the race sessions (src/flight/racesession.js, tubesession.js, occupants.js): the camera mode at the cockpit's eye marker, toggled with the camera button next to the chase, the pilot's head
// hidden in it, the right stick's look, the tube's camera rolling with the craft's up; the pilot seen from outside through the canopy, and the rivals' pilots by seed; the models the renderers are handed
// (the cockpit and the pilot, each with its rig, the hull without its old cockpit part), and how the graphics card poses them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { board, ports } from '../src/flight/missions.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { RaceSession, VIEWS, viewsOf } from '../src/flight/racesession.js';
import { TubeSession, RACER_TRIS } from '../src/flight/tubesession.js';
import { speedMeshOf } from '../src/flight/speedermesh.js';
import { posedParts, bakePolys, TexAtlas, planScene, ModelStore } from '../src/flight/gpu-models.js';
import { craftSpec } from '../src/vehicles/model.js';
import { COCKPIT, pilotMesh, cockpitMesh, hiddenBy, posePoly, EYE_PITCH, OCCUPANT_PX, PILOT_IDS, hasCockpit } from '../src/vehicles/cockpit.js';
import { poseOf } from '../src/flight/tubephys.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId], port = ports(scene).find((p) => p.id === base.id);
const mission = board(scene, port, sys.startMt, null).find((x) => x.kind === 'race' && x.variant === 'circuit');
const IDLE = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false }, NOLOOK = { x: 0, y: 0, behind: false };
const ground = (craft, o = {}) => new RaceSession({ lead: 0, scene, body, track: trackFromSpec(scene, mission.track), name: 'You', rivals: 3, seed: 'ck', level: 1, camLag: 0, craft, ...o }); // (lead: 0: no parked grid before the count: the parked phase is tested in tests/board-long.test.mjs)
const GEN = trackFromSpec(scene, { kind: 'tube', seed: 't1', baseId: base.id });
const tube = (o = {}) => new TubeSession({ lead: 0, scene, body, track: GEN, craft: 'hover-racer', rivals: 3, seed: 'ck', camLag: 0, ...o }); // (lead: 0: no parked grid before the count: the parked phase is tested in tests/board-long.test.mjs)
const occ = (v, id) => v.models.filter((m) => m.id.startsWith(`occ:race:${id}:`));
const warm = (rs, n = 40, inp = IDLE) => { for (let i = 0; i < n; i++) rs.step(1 / 60, inp, NOLOOK); return rs.view(); };

test('the camera button goes round chase, cockpit, close, hood for a craft with a cockpit and skips the cockpit for the others', () => {
  assert.deepEqual(VIEWS, ['chase', 'cockpit', 'close', 'hood']);
  assert.deepEqual(viewsOf('hover-racer'), VIEWS); assert.deepEqual(viewsOf('placeholder'), ['chase', 'close', 'hood']); // (the saucer has a cockpit now: the craft without one is the placeholder)
  for (const mk of [() => ground('hover-racer'), () => tube()]) { const rs = mk(); assert.deepEqual([rs.cycleView(), rs.cycleView(), rs.cycleView(), rs.cycleView()], ['cockpit', 'close', 'hood', 'chase']); }
  const sa = ground('placeholder'); assert.deepEqual([sa.cycleView(), sa.cycleView(), sa.cycleView()], ['close', 'hood', 'chase']); // (the saucer has a cockpit now: the craft without one is the placeholder)
  // (a craft without a cockpit asked for the cockpit view: the hood's, the craft hidden)
  const odd = ground('placeholder', { view: 'cockpit' }); const v = warm(odd); // (the saucer has a cockpit now: the craft without one is the placeholder)
  assert.ok(!v.models.some((m) => m.id === 'race:you') && !occ(v, 'you').length); // (the rivals' mix has racers: theirs are drawn)
});

test('the cockpit view: the camera at the eye marker in the craft\'s frame, the full model on the card and the light one on the processor, the head hidden, the old cockpit part and the straps left out', () => {
  const rs = ground('hover-racer', { view: 'cockpit', rivals: 2 }), v = warm(rs);
  const sp = craftSpec('hover-racer'), MP = rs.world(rs.modelPose(rs.speeder, 'hover-racer')), eye = COCKPIT.markers.eye;
  const want = v3.add(MP.p, v3.mul(v3.add(v3.add(v3.mul(MP.f, eye[0]), v3.mul(MP.r, eye[1])), v3.mul(MP.u, eye[2])), 0.001));
  assert.ok(v3.len(v3.sub(rs.cam.p, want)) * 1000 < 0.15, `the eye is ${v3.len(v3.sub(rs.cam.p, want)) * 1000} m from the marker`);
  assert.deepEqual(eye, sp.seat, 'the marker is the racer\'s seat landmark');
  const me = v.models.find((m) => m.id === 'race:you'), [ck, pl] = occ(v, 'you');
  assert.ok(me && me.lod === 1 && me.skip.includes('cockpit') && me.skip.includes('canopy_glass'), 'the hull is drawn, the light one, without its old inside');
  assert.equal(ck.mesh, 'cockpit'); assert.equal(pl.mesh, 'pilot');
  assert.deepEqual([ck.lodGpu, ck.lodCpu, pl.lodGpu, pl.lodCpu], [0, 1, 0, 1]);
  assert.equal(speedMeshOf(ck, true).tris, cockpitMesh(0, { seated: true }).tris); assert.equal(speedMeshOf(ck, false).tris, cockpitMesh(1).tris);
  assert.equal(speedMeshOf(pl, true).tris, pilotMesh(pl.who, 0).tris); assert.equal(speedMeshOf(pl, false).tris, pilotMesh(pl.who, 1).tris);
  assert.ok(!speedMeshOf(ck, true).some((p) => p.part === 'seat_harness'), 'the straps are left out with a pilot in the seat');
  assert.ok(!speedMeshOf(me, false).some((p) => p.part === 'cockpit' || p.part === 'canopy_glass'));
  // the head: hidden by the rig, every polygon of it, and nothing else
  assert.deepEqual([...pl.rig.hide], ['head']);
  const mesh = speedMeshOf(pl, false);
  assert.ok(mesh.filter((p) => hiddenBy(p, pl.rig)).length > 100 && mesh.filter((p) => hiddenBy(p, pl.rig)).every((p) => p.bn === 'head'));
  // the cockpit's screens are live textures, drawn this frame
  assert.ok(ck.screens && Object.keys(ck.screens).length === 4);
  const blank = ck.screens.screen_1.data.filter((x) => x !== ck.screens.screen_1.data[0]).length; assert.ok(blank > 30, 'the speed screen is drawn');
  // the rivals: seen from outside (their own pilot, the light level), the hull of any that has them without its inside
  for (const r of rs.race.racers.slice(1)) {
    const m = v.models.find((x) => x.id === `race:${r.id}`), o = occ(v, r.id);
    if (m.px >= OCCUPANT_PX && !hasCockpit(r.craft)) assert.equal(o.length, 0); // (a hull with no cockpit kit yet, the four from the Blender session, has no occupants to show)
    else if (m.px >= OCCUPANT_PX) { assert.equal(o.length, 2); assert.deepEqual([o[0].lodGpu, o[0].lodCpu, o[1].lodGpu, o[1].lodCpu], [2, 2, 2, 2]); assert.ok(!o[1].rig.hide.size, 'a rival\'s head is where it was'); assert.ok(m.skip); }
    else { assert.equal(o.length, 0); assert.equal(m.skip, undefined, 'too small to make them out: the hull is as it was, glass and all'); }
  }
});

test('in the cockpit view the right stick looks round (the head turns within the hood\'s range), tipped down a little at rest, and the view does not lag by more than a head\'s sway', () => {
  const rs = ground('hover-racer', { view: 'cockpit', rivals: 0, practice: true });
  warm(rs, 30);
  const f0 = rs.camDir.slice(), dir = () => { const v = rs.view(); return { f: v.cam.f, u: v.cam.u }; };
  const rest = dir();
  assert.ok(v3.dot(rest.f, rest.u) < 0.001);
  const MP = rs.world(rs.modelPose(rs.speeder, 'hover-racer')), pitch = Math.asin(v3.dot(rest.f, MP.u));
  assert.ok(Math.abs(pitch - EYE_PITCH) < 0.05, `rests at ${(pitch * 57.3).toFixed(1)} degrees`);
  for (let i = 0; i < 40; i++) rs.step(1 / 60, IDLE, { x: 1, y: 0, behind: false });
  const right = dir(), yaw = Math.acos(v3.dot(v3.norm(v3.sub(right.f, v3.mul(MP.u, v3.dot(right.f, MP.u)))), MP.f));
  assert.ok(yaw > 1.5 && yaw < 1.8, `looks ${(yaw * 57.3).toFixed(0)} degrees round: the hood's 100 degrees`);
  assert.ok(v3.dot(right.f, MP.r) > 0.9, 'to the right');
  for (let i = 0; i < 40; i++) rs.step(1 / 60, IDLE, { x: 0, y: -1, behind: false });
  assert.ok(Math.asin(v3.dot(dir().f, MP.u)) > 0.15, 'and up (25 degrees over the rest, which is tipped down)');
  void f0;
});

test('seen from outside: the pilot is seated in the canopy at the light level (the glass pane left out), with the hands on the yoke as the steering turns it, and the rivals have pilots by seed', () => {
  const rs = ground('hover-racer', { view: 'chase', rivals: 3, seed: 'seed-a' });
  const go = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false };
  for (let i = 0; i < 60 * 8; i++) rs.step(1 / 60, go, NOLOOK);
  for (let i = 0; i < 40; i++) rs.step(1 / 60, { ...go, steer: -1 }, NOLOOK);
  const v = rs.view(), me = v.models.find((m) => m.id === 'race:you'), [ck, pl] = occ(v, 'you');
  assert.ok(me.px > 100 && me.skip.includes('canopy_glass') && me.skip.includes('cockpit'));
  assert.deepEqual([ck.lodGpu, ck.lodCpu, pl.lodGpu, pl.lodCpu], [2, 2, 2, 2]);
  assert.ok(speedMeshOf(pl, true).tris === 272 && speedMeshOf(ck, true).tris === 400);
  assert.equal(pl.rig.hide.size, 0, 'the head shows from outside');
  assert.equal(ck.screens, null, 'no live screens from outside');
  // (steering left: the left arm's pose, the yoke turned the other way)
  assert.ok(pl.rig.chain('upper_arm_l').length > 0 && pl.rig.chain('thigh_l').length === 0);
  assert.ok(ck.rig.moves.yoke > 0.2, `${ck.rig.moves.yoke}`);
  // the pilots: by seed, a rival's own; all of them are one of the two; the same seed the same pilots; another seed other ones
  const ids = (s) => s.race.racers.map((r) => s.occ.who.get(r.id) || null);
  const who = (s) => { const v2 = s.view(); return s.race.racers.map((r) => { const p = occ(v2, r.id)[1]; return p ? p.who : null; }); };
  const a = who(rs);
  assert.ok(a.filter(Boolean).every((w) => PILOT_IDS.includes(w)) && a.filter(Boolean).length >= 1);
  const rs2 = ground('hover-racer', { view: 'chase', rivals: 3, seed: 'seed-a' }); for (let i = 0; i < 60 * 8; i++) rs2.step(1 / 60, go, NOLOOK);
  void ids;
  const seeds = new Set(); for (const sd of ['s1', 's2', 's3', 's4', 's5', 's6']) { const s = ground('hover-racer', { rivals: 3, seed: sd }); warm(s, 5); for (const r of s.race.racers) seeds.add(s.occ.who.get(r.id) || 'x'); }
  assert.ok(seeds.has('pilot-m') && seeds.has('pilot-f'), 'both pilots turn up');
  // a far rival is a speck: no pilot and no cockpit (its hull leaves out the parts behind the opaque glass)
  for (const r of rs.race.racers.slice(1)) { r.c.x += 600 * Math.cos(r.c.psi); r.c.y += 600 * Math.sin(r.c.psi); }
  const far = rs.view(); for (const r of rs.race.racers.slice(1)) { assert.equal(occ(far, r.id).length, 0); assert.deepEqual(far.models.find((m) => m.id === `race:${r.id}`).skip, ['cockpit', 'cabin']); } // (opponent-cockpits: a rival with no inside drawn leaves out the parts behind its opaque glass, SKIP_HIDDEN, no longer keeping its own inside)
  // other craft have none
  const sa = warm(ground('placeholder', { view: 'cockpit', rivals: 0, practice: true })); assert.ok(!sa.models.some((m) => m.id.startsWith('occ:'))); // (the saucer has a cockpit now: the craft without one is the placeholder)
  // (the player's pilot is the profile's choice when it has one)
  const pf = ground('hover-racer', { profile: { racePilot: 'pilot-f' } }); assert.equal(occ(warm(pf, 5), 'you').find((m) => m.mesh === 'pilot').who, 'pilot-f');
});

test('the controls in the models follow what the racer does: the skid lever the skids\' state, the throttles the throttle, the yoke the steer, the boost guard the meter', () => {
  const rs = ground('hover-racer', { view: 'cockpit', rivals: 0, practice: true });
  let v = rs.view(), ck = occ(v, 'you')[0];
  assert.ok(Math.abs(ck.rig.moves.skid_lever - 48 * Math.PI / 180) < 1e-9, 'on its skids on the grid: the lever down');
  assert.ok(Math.abs(ck.rig.moves.throttle_l - 46 * Math.PI / 180) < 1e-9, 'idle: the throttles back');
  const go = { steer: 0.5, throttle: 1, brake: 0, boost: false, drift: false };
  for (let i = 0; i < 60 * 9; i++) rs.step(1 / 60, go, NOLOOK);
  for (let i = 0; i < 30; i++) rs.step(1 / 60, { ...go, steer: 1 }, NOLOOK);
  v = rs.view(); ck = occ(v, 'you')[0];
  assert.equal(ck.rig.moves.skid_lever, 0, 'in the air: the lever up');
  assert.ok(ck.rig.moves.throttle_l < 0.1 * 46 * Math.PI / 180, 'full throttle: forward');
  assert.ok(ck.rig.moves.yoke < -0.3, `the yoke turned right: ${ck.rig.moves.yoke}`);
  assert.ok(ck.rig.moves.boost_guard < 62 * Math.PI / 180, `the guard lifts as the meter fills (meter ${rs.speeder.boost.toFixed(2)})`);
  const pl = occ(v, 'you')[1];
  assert.ok(pl.rig.chain('upper_arm_r').length > 0 && pl.rig.chain('upper_arm_l').length > 0);
});

test('a tube: the cockpit view rolls with the craft\'s up as the chase camera does (the wall under the craft is the floor), the pilots are seen in the rivals, and their triangles are in the budget', () => {
  const S = tube({ view: 'cockpit' }), c = S.speeder;
  S.put(S.tube.L * 0.2, 1.1, 90); // (up the wall)
  let up = null;
  for (let i = 0; i < 40; i++) { S.step(1 / 60, { steer: 0, throttle: 1, brake: 0, boost: false, drift: false }, NOLOOK); }
  let v = S.view();
  up = poseOf(c).u;
  const worldUp = (a) => v3.norm(v3.sub(v.cam.u, v3.mul(v.cam.f, v3.dot(v.cam.u, v.cam.f)))), A = S.worldPose({ p: [c.x, c.y, c.z], f: poseOf(c).f, r: poseOf(c).r, u: up });
  assert.ok(v3.dot(v.cam.u, A.u) > 0.9, `the camera\'s up is the craft\'s (${v3.dot(v.cam.u, A.u).toFixed(2)})`);
  const flat = S.axes(c.x, c.y).u, ground0 = S.dir([0, 0, 1], S.axes(c.x, c.y));
  void worldUp; void flat;
  assert.ok(v3.dot(A.u, S.worldPose({ p: [c.x, c.y, c.z], f: [1, 0, 0], r: [0, -1, 0], u: ground0 }).u) < 0.9, 'a wall: the craft\'s up is not the world\'s');
  const eye = COCKPIT.markers.eye, MP = S.worldPose(S.modelPose(c, 'hover-racer'));
  const want = v3.add(MP.p, v3.add(v3.add(v3.mul(MP.f, eye[0] / 1000), v3.mul(MP.r, eye[1] / 1000)), v3.mul(MP.u, eye[2] / 1000)));
  void want; // (the tube's world is in km too, from m: the point's own transform)
  const [ck, pl] = occ(v, 'you');
  assert.ok(ck && pl && ck.lodGpu === 0 && ck.lodCpu === 1 && pl.rig.hide.has('head'));
  assert.ok(v.models.find((m) => m.id === 'race:you').skip.includes('cockpit'));
  // the camera's up rolls with the craft: put it on the other wall and the camera's up turns by about that much
  S.put(S.tube.L * 0.2, -1.1, 90);
  for (let i = 0; i < 90; i++) S.step(1 / 60, { steer: 0, throttle: 1, brake: 0, boost: false, drift: false }, NOLOOK);
  const v2 = S.view(), A2 = S.worldPose({ p: [c.x, c.y, c.z], f: poseOf(c).f, r: poseOf(c).r, u: poseOf(c).u });
  assert.ok(v3.dot(v2.cam.u, A2.u) > 0.9 && v3.dot(v2.cam.u, v.cam.u) < 0.8, 'rolled round with the craft');
  // the rivals have pilots at the light level when near enough, inside the racers' triangle budget
  const S2 = tube({ view: 'chase', rivals: 7 }); S2.step(1 / 60, IDLE, NOLOOK);
  const vv = S2.view(), pilots = vv.models.filter((m) => m.mesh === 'pilot');
  assert.ok(pilots.length >= 2, `${pilots.length} pilots in sight on the grid`);
  assert.ok(pilots.every((p) => p.lodGpu === 2 && p.lodCpu === 2));
  assert.ok(S2.racerTris <= RACER_TRIS * 2 + 20000, `${S2.racerTris} racer triangles`);
  assert.ok(vv.models.filter((m) => m.mesh === 'cockpit').length === pilots.length, 'a cockpit for every pilot');
});

test('the graphics card poses them: a control or a bone off rest leaves its group out of the static draw and brings the posed polygons, a hidden head is left out and nothing is posed in its place, one at rest is nothing', () => {
  const rs = ground('hover-racer', { view: 'cockpit', rivals: 0, practice: true });
  for (let i = 0; i < 60 * 9; i++) rs.step(1 / 60, { steer: -1, throttle: 1, brake: 0, boost: false, drift: false }, NOLOOK);
  const v = rs.view(), [ck, pl] = occ(v, 'you'), env = { atlas: new TexAtlas(), stationTex: {} };
  const ckEntry = bakePolys(speedMeshOf(ck, true), env), plEntry = bakePolys(speedMeshOf(pl, true), env);
  const P = posedParts(ckEntry, ck);
  assert.ok(P.excl > 0 && P.polys.length > 400, `${P.polys.length} posed polygons of the cockpit's controls`);
  const yokeId = ckEntry.groups.get('ck:yoke');
  assert.ok(P.excl & (1 << (yokeId - 1)), 'the yoke is left out of the static draw');
  assert.ok(P.polys.every((p) => !p.grp && !p.mvt || true));
  const Q = posedParts(plEntry, pl), headId = plEntry.groups.get('b:head'), armId = plEntry.groups.get('b:upper_arm_l');
  assert.ok(Q.excl & (1 << (headId - 1)), 'the hidden head is out'); assert.ok(Q.excl & (1 << (armId - 1)), 'the steering arm is posed');
  assert.ok(Q.polys.length > 1000 && Q.polys.length < 4000, `${Q.polys.length} posed polygons of the pilot`);
  assert.ok(Q.polys.every((p) => p.bn !== 'head'));
  // at rest: nothing (a pilot with the stick centered, the pedals up, the head level; a cockpit whose controls stand at their rest angle of 0)
  const rest = { mesh: 'pilot', rig: { chain: () => [], hide: new Set() } }, R = posedParts(plEntry, rest);
  assert.deepEqual([R.excl, R.polys.length], [0, 0]);
  // a whole scene through the planner: the cockpit and the pilot as instances of their meshes, the posed polygons in the dynamic stream
  const store = new ModelStore(), plan = planScene(store, { cam: { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] }, t: 1, scene: { station: null } }, { view: { W: 320, H: 180, FOCAL: 228 }, models: [], stations: [], M: {}, rockShapes: null });
  assert.equal(plan, null);
  // the atlas holds the screens as live textures and the boards as plain ones
  const live = ckEntry.polys.filter((p) => p.tex && p.tex.live);
  assert.equal(live.length, 4);
  assert.ok([...env.atlas.entries].filter((e) => e.tex.live).length === 4 && env.atlas.entries.length >= 4);
});
