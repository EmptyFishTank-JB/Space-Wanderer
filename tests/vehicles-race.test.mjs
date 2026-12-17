// The vehicles in the race: the thrusters' swivel (clamped to each pivot's limits, signed by steerRight, smoothed), the plumes
// following the pivots, the level of detail picked by screen size (the player's craft full when close, the rivals light, no flicker
// between), the choice of craft (the player's, the rivals' mix), the landmarks the race uses (the seat for the hood camera, the chase
// anchor as a hint, the hover clearance, the collision boxes' footprint), and the handling shared by every craft.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { pivotTarget, stepSwivel, turnMatrix, turnAbout, turned, exhausts, modelOf, craftSpec, pickLod, screenLength, LOD, SWIVEL, chaseHint, CHASE_REF, CHASE_LIFT, vehicleMesh, triangleCount } from '../src/vehicles/model.js';
import { exhaustsOf } from '../src/flight/render.js';
import { speedMeshOf } from '../src/flight/speedermesh.js';
import { posedParts, bakePolys, TexAtlas } from '../src/flight/gpu-models.js';
import { RaceSession } from '../src/flight/racesession.js';
import { newRace, stepRace, rivalInput, rivalCraft } from '../src/flight/race.js';
import { newSpeeder, stepSpeeder, settle, SPEEDER } from '../src/flight/speeder.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { board, ports } from '../src/flight/missions.js';
import { trackFromSpec } from '../src/flight/racetrack.js';

const D2R = Math.PI / 180, IDS = ['hover-racer', 'hover-saucer'];
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

test('the swivel is clamped to the pivot\'s min..max degrees: a full stick is the limit, a part of it a part of the way, more than full no further', () => {
  for (const id of IDS) for (const pv of modelOf(id).pivots) {
    const lim = Math.min(Math.abs(pv.min), Math.abs(pv.max));
    assert.ok(near(Math.abs(pivotTarget(pv, 1)) / D2R, lim, 1e-9), `${pv.id} at full: ${pivotTarget(pv, 1) / D2R}`);
    assert.ok(near(Math.abs(pivotTarget(pv, 5)) / D2R, lim, 1e-9), 'a steer past full is no further');
    assert.ok(near(Math.abs(pivotTarget(pv, 0.25)) / D2R, SWIVEL.gain * 0.25, 1e-9) && SWIVEL.gain * 0.25 < lim, 'a quarter of the stick, a part of the way');
    assert.ok(near(pivotTarget(pv, 0), 0), 'a straight stick, straight');
    assert.ok(Math.abs(pivotTarget(pv, -1)) / D2R <= Math.max(Math.abs(pv.min), Math.abs(pv.max)) + 1e-9);
  }
  // (a pivot whose limits are not the same each way clamps each way by its own)
  const odd = { min: -5, max: 15, steerRight: 1 };
  assert.ok(near(pivotTarget(odd, 1) / D2R, 15) && near(pivotTarget(odd, -1) / D2R, -5) && near(pivotTarget(odd, -0.1) / D2R, -2.4));
});

test('the swivel is signed by steerRight: steering right drives each thruster\'s angle by steerRight, and the exhaust goes to port (the tail pushed left, the nose to the right), left the other way', () => {
  for (const id of IDS) {
    const M = modelOf(id);
    for (const pv of M.pivots) {
      assert.equal(Math.sign(pivotTarget(pv, 1)), Math.sign(pv.steerRight), `${pv.id} right`);
      assert.equal(Math.sign(pivotTarget(pv, -1)), -Math.sign(pv.steerRight), `${pv.id} left`);
      // (a pivot that says +1 is the other way round)
      assert.equal(Math.sign(pivotTarget({ ...pv, steerRight: -pv.steerRight }, 1)), -Math.sign(pv.steerRight));
    }
    const ang = (steer) => Object.fromEntries(M.pivots.map((p) => [p.id, pivotTarget(p, steer)]));
    for (const e of exhausts(id, ang(1))) assert.ok(e.d[1] < -0.2 && e.d[0] < -0.9, `${id} ${e.id}: steering right, the exhaust streams aft and to port (${e.d})`);
    for (const e of exhausts(id, ang(-1))) assert.ok(e.d[1] > 0.2, `${id} ${e.id}: steering left, to starboard`);
    for (const e of exhausts(id, ang(0))) assert.deepEqual(e.d, [-1, 0, 0]);
    // by the limit: 15 degrees of it
    const e = exhausts(id, ang(1))[0];
    assert.ok(near(Math.atan2(-e.d[1], -e.d[0]) / D2R, 15, 1e-6), `${Math.atan2(-e.d[1], -e.d[0]) / D2R}`);
  }
});

test('the swivel is smoothed: it follows the target, not at once, the same at any frame rate; it settles on the target and lets go back to zero', () => {
  for (const id of IDS) {
    const a = {}, one = stepSwivel(id, a, 1, 1 / 60);
    const target = Math.abs(pivotTarget(modelOf(id).pivots[0], 1));
    const first = Math.abs(one.yaw_1);
    assert.ok(first > 0 && first < target * 0.2, `a step is a part of the way: ${first / D2R} of ${target / D2R}`);
    const at = (fps, secs) => { const s = {}; for (let i = 0; i < Math.round(fps * secs); i++) stepSwivel(id, s, 1, 1 / fps); return s.yaw_1; };
    assert.ok(Math.abs(at(30, 0.25) - at(144, 0.25)) < 0.005, 'frame-rate independent');
    assert.ok(Math.abs(Math.abs(at(60, 1.5)) - target) < 0.002, 'settled');
    const s = { ...stepSwivel(id, {}, 1, 3) };
    for (let i = 0; i < 180; i++) stepSwivel(id, s, 0, 1 / 60);
    assert.ok(Math.abs(s.yaw_1) < 0.002, 'back to straight');
  }
});

test('a turn is about the pivot\'s point and axis: the point stays, distances to it are kept, the turn is a rotation (orthonormal, undone by its opposite), the nose of a thruster swings the way the sign says', () => {
  for (const id of IDS) for (const pv of modelOf(id).pivots) {
    const a = 0.2, R = turnMatrix(pv.axis, a);
    assert.ok(near(R[0] * R[0] + R[1] * R[1] + R[2] * R[2], 1, 1e-12) && near(R[0] * R[3] + R[1] * R[4] + R[2] * R[5], 0, 1e-12));
    const det = R[0] * (R[4] * R[8] - R[5] * R[7]) - R[1] * (R[3] * R[8] - R[5] * R[6]) + R[2] * (R[3] * R[7] - R[4] * R[6]);
    assert.ok(near(det, 1, 1e-12), 'a rotation, not a reflection');
    const fixed = turnAbout(pv.point, pv, a, R);
    assert.deepEqual(fixed.map((v) => +v.toFixed(12)), pv.point.map((v) => +v.toFixed(12)));
    const p = [pv.point[0] - 1, pv.point[1] + 0.3, pv.point[2] + 0.1], q = turnAbout(p, pv, a, R);
    assert.ok(near(v3.len(v3.sub(q, pv.point)), v3.len(v3.sub(p, pv.point)), 1e-12));
    const back = turnAbout(q, pv, -a);
    for (let k = 0; k < 3; k++) assert.ok(near(back[k], p[k], 1e-12));
    // (about +Z, a positive angle swings an aft vector to starboard: counterclockwise seen from above, as Blender turns, the export's own)
    const aft = turned(turnMatrix([0, 0, 1], 0.3), [-1, 0, 0]);
    assert.ok(aft[1] > 0.29 && aft[0] < -0.95 && aft[2] === 0);
  }
});

test('the plume follows the pivot: the nozzles are the export\'s own, and with a thruster turned its plume\'s mouth and its way turn about the pivot with it, the others stay', () => {
  for (const id of IDS) {
    const M = modelOf(id), m0 = { mesh: 'speeder', craft: id };
    const rest = exhaustsOf(m0);
    assert.equal(rest.length, M.nozzles.length, 'a plume for each nozzle in the list (not for each glow face)');
    M.nozzles.forEach((z, i) => { assert.deepEqual(rest[i].p, z.p); assert.deepEqual(rest[i].d, z.d); assert.equal(rest[i].r, z.r); });
    // (the glow face of a thruster is at its nozzle: the plume starts where the bell is)
    const mesh = vehicleMesh(id, 0);
    for (const z of M.nozzles) {
      const glow = mesh.filter((q) => q.tag === 'thrust' && q.pv.nozzles.includes(z.id))[0], c = glow.pts.reduce((s, p) => [s[0] + p[0] / glow.pts.length, s[1] + p[1] / glow.pts.length, s[2] + p[2] / glow.pts.length], [0, 0, 0]);
      assert.ok(v3.len(v3.sub(c, z.p)) < 0.6, `${z.id}: the nozzle is ${v3.len(v3.sub(c, z.p)).toFixed(2)} m from its glow`);
    }
    const pv = M.pivots[1], a = 0.2, swivel = { [pv.id]: a }, turned1 = exhaustsOf({ ...m0, swivel });
    M.nozzles.forEach((z, i) => {
      if (pv.nozzles.includes(z.id)) {
        assert.deepEqual(turned1[i].p.map((v) => +v.toFixed(9)), turnAbout(z.p, pv, a).map((v) => +v.toFixed(9)), `${z.id} moved about the pivot`);
        assert.ok(near(turned1[i].d[1], Math.sin(a), 1e-9) && near(turned1[i].d[0], -Math.cos(a), 1e-9), 'and streams the way it points now');
        assert.ok(v3.len(v3.sub(turned1[i].p, z.p)) > 0.05);
      } else { assert.deepEqual(turned1[i].p, z.p); assert.deepEqual(turned1[i].d, z.d); }
    });
    // (the polygons of the part turn as the nozzle does: the glow face's middle moves to where the turned nozzle's mouth is, as far from it as before)
    const glow = mesh.find((q) => q.tag === 'thrust' && q.pv === pv), c = glow.pts.reduce((s, p) => [s[0] + p[0] / glow.pts.length, s[1] + p[1] / glow.pts.length, s[2] + p[2] / glow.pts.length], [0, 0, 0]);
    const z = M.nozzles.find((n) => pv.nozzles.includes(n.id)), i = M.nozzles.indexOf(z);
    assert.ok(near(v3.len(v3.sub(turnAbout(c, pv, a), turned1[i].p)), v3.len(v3.sub(c, z.p)), 1e-9));
    // the same for another craft's, a plain model: the placeholder keeps guessing from its thrust faces
    assert.ok(exhaustsOf({ mesh: 'speeder', tint: 0 }).length === 2);
  }
});

test('on the card the swiveled thrusters are the dynamic stream: a pivot at rest stays in the mesh, a turned one is left out of it and posed (turned polygons, normals turned too)', () => {
  const id = 'hover-racer', mesh = speedMeshOf({ mesh: 'speeder', craft: id, lod: 1 }), entry = bakePolys(mesh, { atlas: new TexAtlas(), stationTex: null });
  assert.equal(entry.groups.size, 6 + 8 + 2); // racer rework: 16 groups (the canopy's two)
  void 0; // (6 pivots, and the racer's 8 skid groups, which the card poses the same way: tests/vehicles-skids.test.mjs)
  assert.deepEqual(posedParts(entry, { mesh: 'speeder', craft: id }), { excl: 0, polys: [] });
  assert.deepEqual(posedParts(entry, { mesh: 'speeder', craft: id, swivel: { yaw_1: 0, yaw_2: 0 } }), { excl: 0, polys: [] });
  const P = posedParts(entry, { mesh: 'speeder', craft: id, swivel: { yaw_1: 0.2, yaw_3: -0.1 } });
  const n1 = mesh.filter((q) => q.grp === 'yaw_1').length, n3 = mesh.filter((q) => q.grp === 'yaw_3').length;
  assert.equal(P.polys.length, n1 + n3);
  assert.equal(P.excl, (1 << (entry.groups.get('yaw_1') - 1)) | (1 << (entry.groups.get('yaw_3') - 1)));
  const glow = P.polys.find((p) => p.tag === 'thrust'), was = mesh.find((q) => q.tag === 'thrust' && q.i === glow.i);
  assert.ok(glow.pts[0].some((v, k) => Math.abs(v - was.pts[0][k]) > 1e-3), 'turned');
  assert.ok(Math.abs(Math.hypot(...glow.n) - 1) < 1e-9 && glow.n[1] !== 0, 'its normal turned with it');
});

test('level of detail by screen size: the full model from LOD.up pixels, the light one under LOD.down, and in between whichever it was (no flicker)', () => {
  assert.ok(LOD.down < LOD.up);
  assert.equal(pickLod(200, 1), 0); assert.equal(pickLod(20, 0), 1); assert.equal(pickLod(20, 1), 1); assert.equal(pickLod(200, 0), 0);
  // (the player's own craft keeps the full model down to a much smaller size)
  assert.equal(pickLod(70, 0, true), 0); assert.equal(pickLod(70, 0, false), 1); assert.equal(pickLod(20, 0, true), 1); assert.equal(pickLod(60, 1, true), 0); assert.equal(pickLod(40, 1, true), 1);
  const mid = (LOD.up + LOD.down) / 2;
  assert.equal(pickLod(mid, 0), 0, 'full stays full in between'); assert.equal(pickLod(mid, 1), 1, 'light stays light in between');
  // sweeping a craft away and back: it switches once each way, not at the same place
  let was = 0, ups = [], downs = [];
  for (let d = 5; d < 80; d += 0.5) { const l = pickLod(screenLength(10.9, d, 70 * D2R), was); if (l !== was) downs.push(d); was = l; }
  for (let d = 80; d > 5; d -= 0.5) { const l = pickLod(screenLength(10.9, d, 70 * D2R), was); if (l !== was) ups.push(d); was = l; }
  assert.equal(downs.length, 1); assert.equal(ups.length, 1); assert.ok(downs[0] > ups[0], `light beyond ${downs[0]} m, full again only inside ${ups[0]} m`);
  // the player's racer 14 m behind in the chase view is full; a rival at 40 m is light (at the field of view of a standstill)
  assert.equal(pickLod(screenLength(10.9, 14, 70 * D2R), 1), 0); assert.equal(pickLod(screenLength(10.9, 40, 70 * D2R), 0), 1);
  // the mesh the renderer gets: the light one has a sixth of the triangles
  for (const id of IDS) { const full = speedMeshOf({ mesh: 'speeder', craft: id, lod: 0 }), light = speedMeshOf({ mesh: 'speeder', craft: id, lod: 1 }); assert.ok(light.tris * 4 < full.tris && light !== full, id); assert.equal(light.tris, triangleCount(id, 1)); }
});

const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId], port = ports(scene).find((p) => p.id === base.id);
const mission = board(scene, port, sys.startMt, null).find((x) => x.kind === 'race' && x.variant === 'circuit');
const session = (craft, o = {}) => new RaceSession({ lead: 0, scene, body, track: trackFromSpec(scene, mission.track), name: 'You', rivals: 3, seed: 'veh', level: 1, camLag: 0, craft, ...o }); // (lead: 0: no parked grid before the count: the parked phase is tested in tests/board-long.test.mjs)
const IDLE = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };

test('in a race: the player\'s craft is full when close and the rivals are light; a rival that comes close is full, and goes light again as it drops back; the swivel follows the steering and is on the model it hands the renderer', () => {
  const rs = session('hover-racer');
  for (let i = 0; i < 30; i++) rs.step(1 / 60, IDLE, { x: 0, y: 0, behind: false });
  let v = rs.view(), me = v.models.find((m) => m.id === 'race:you'), riv = v.models.filter((m) => m.id.startsWith('race:r'));
  assert.equal(me.craft, 'hover-racer'); assert.equal(me.lod, 0, `the player's: ${me.px} px`);
  assert.equal(riv.length, 3);
  // (the grid: the rivals are a few meters off, so near that they are full; send them off down the track and they are light)
  const racers = rs.race.racers;
  for (const r of racers.slice(1)) { r.c.x += 140 * Math.cos(r.c.psi); r.c.y += 140 * Math.sin(r.c.psi); }
  v = rs.view(); riv = v.models.filter((m) => m.id.startsWith('race:r'));
  for (const m of riv) assert.equal(m.lod, 1, `${m.id} at ${m.px.toFixed(0)} px`);
  assert.ok(v.models.find((m) => m.id === 'race:you').lod === 0);
  // (a rival sent away down the track and brought back: full close, light far, and each way a single change, at two distances: no flicker)
  racers[1].craft = 'hover-racer'; // (the sphere joined the rivals' mix: it is a third the racer's length, so it goes full nearer; this probe is about the racer's switch distances)
  const r1 = racers[1], p = racers[0].c, put = (d) => { r1.c.x = p.x + d * Math.cos(p.psi); r1.c.y = p.y + d * Math.sin(p.psi); return rs.view().models.find((m) => m.id === 'race:r0'); };
  const out = [], back = [];
  for (let d = 4; d <= 120; d += 1) out.push(put(d).lod);
  for (let d = 120; d >= 4; d -= 1) back.push(put(d).lod);
  const flips = (a) => a.reduce((n, v, i) => n + (i && v !== a[i - 1] ? 1 : 0), 0);
  assert.equal(out[0], 0, 'close: full'); assert.equal(out[out.length - 1], 1, 'far: light');
  assert.equal(flips(out), 1); assert.equal(flips(back), 1);
  assert.ok(out.indexOf(1) + 4 > back.length - back.indexOf(0) + 4 - 1, 'it goes light further out than it comes back to full');
  // the models carry their craft's own mesh: the full or the light one by lod, with their swivel
  // (a racer that shows its Blender-made cockpit and pilot leaves out its own old cockpit part (m.skip): its count is tested in cockpit-view.test.mjs)
  for (const m of v.models.filter((q) => q.mesh === 'speeder' && !q.skip)) assert.equal(speedMeshOf(m).tris, triangleCount(m.craft, m.lod));
  assert.ok(v.models.find((m) => m.id === 'race:you').swivel, 'the swivel angles are handed over');
});

test('in a race: steering swivels the player\'s thrusters (right: to the right\'s sign), crash or no input lets them straighten, and the plumes drawn from them follow', () => {
  const rs = session('hover-saucer', { rivals: 1 });
  const go = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false };
  for (let i = 0; i < 60 * 6; i++) rs.step(1 / 60, go, { x: 0, y: 0, behind: false });
  for (let i = 0; i < 60; i++) rs.step(1 / 60, { ...go, steer: 1 }, { x: 0, y: 0, behind: false });
  let you = rs.view().models.find((m) => m.id === 'race:you');
  const pv = modelOf('hover-saucer').pivots[0];
  assert.equal(Math.sign(you.swivel.yaw_1), Math.sign(pv.steerRight), 'steering right');
  assert.ok(Math.abs(you.swivel.yaw_1) > 0.14 && Math.abs(you.swivel.yaw_1) <= 15 * D2R + 1e-9, `${you.swivel.yaw_1 / D2R} deg`);
  const ex = exhaustsOf(you);
  assert.ok(ex[0].d[1] < -0.2, 'the plume streams to port, with the thruster');
  for (let i = 0; i < 60 * 2; i++) rs.step(1 / 60, { ...go, steer: -1 }, { x: 0, y: 0, behind: false });
  you = rs.view().models.find((m) => m.id === 'race:you');
  assert.equal(Math.sign(you.swivel.yaw_1), -Math.sign(pv.steerRight), 'steering left');
  assert.ok(exhaustsOf(you)[0].d[1] > 0.2);
});

test('the craft choice: yours as asked, the placeholder by default for a session that is not told; the rivals a mix of racer and saucer (both in any field of two or more), the same for the same seed; a placeholder player has placeholder rivals', () => {
  assert.equal(session(undefined).craft, 'placeholder'); assert.equal(session('nonsense').craft, 'placeholder');
  for (const c of IDS) { const rs = session(c); assert.equal(rs.craft, c); assert.equal(rs.race.player.craft, c); }
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) {
    // (seven rivals, a full round of the mix: there are seven craft in it now, so five would not hold both)
    const list = [0, 1, 2, 3, 4, 5, 6].map((i) => rivalCraft(i, 'hover-racer', seed));
    assert.deepEqual(list, [0, 1, 2, 3, 4, 5, 6].map((i) => rivalCraft(i, 'hover-saucer', seed)), 'the same whichever the player has');
    assert.ok(list.includes('hover-racer') && list.includes('hover-saucer'), `seed ${seed}: ${list}`);
    for (let i = 1; i < list.length; i++) assert.notEqual(list[i], list[i - 1], 'alternating');
  }
  assert.deepEqual([0, 1, 2].map((i) => rivalCraft(i, 'placeholder', 'a')), ['placeholder', 'placeholder', 'placeholder']);
  const track = trackFromSpec(scene, mission.track);
  const race = newRace(track, { seed: 'veh', rivals: 5, craft: 'hover-saucer', env: { g: body.g } });
  assert.deepEqual(race.racers.map((r) => r.craft).slice(0, 1), ['hover-saucer']);
  assert.ok(new Set(race.racers.slice(1).map((r) => r.craft)).size >= 2, 'a mix'); // (the sphere joined the mix: three craft now, so two or more)
  assert.equal(newRace(track, { seed: 'veh', rivals: 5, env: { g: body.g } }).player.craft, 'placeholder', 'newRace on its own: the slab');
});

test('the landmarks are used: the hover clearance is the speeder\'s floating height and the knock radius the footprint\'s, the hood camera is at the seat and the chase camera is hinted by the chase anchor', () => {
  for (const id of IDS) {
    const sp = craftSpec(id), c = settle(newSpeeder(0, 0, 0, 0, sp), { ground: () => 0 });
    assert.equal(c.hover, sp.hover); assert.ok(near(c.alt ?? c.z, 1.6, 1e-9)); assert.equal(c.radius, sp.radius);
    assert.ok(c.radius > SPEEDER.radius, 'a bigger craft knocks at a bigger circle');
  }
  assert.equal(newSpeeder().hover, SPEEDER.hover); assert.equal(newSpeeder().radius, SPEEDER.radius);
  // the hood: the eye is the seat, in the craft's frame, at its origin (on the ground under the skids, hovering a clearance up)
  const rs = session('hover-racer', { view: 'hood', rivals: 0, practice: true });
  for (let i = 0; i < 30; i++) rs.step(1 / 60, IDLE, { x: 0, y: 0, behind: false });
  rs.view();
  const sp = craftSpec('hover-racer'), MP = rs.world(rs.modelPose(rs.speeder, 'hover-racer')), want = v3.add(MP.p, v3.mul(v3.add(v3.add(v3.mul(MP.f, sp.seat[0]), v3.mul(MP.r, sp.seat[1])), v3.mul(MP.u, sp.seat[2])), 0.001));
  assert.ok(v3.len(v3.sub(rs.cam.p, want)) * 1000 < 0.15, `the eye is ${v3.len(v3.sub(rs.cam.p, want)) * 1000} m from the seat`);
  const placeholder = session('placeholder', { view: 'hood', rivals: 0, practice: true });
  for (let i = 0; i < 30; i++) placeholder.step(1 / 60, IDLE, { x: 0, y: 0, behind: false });
  placeholder.view();
  const P0 = placeholder.world(placeholder.pose(placeholder.speeder)), eye0 = v3.add(P0.p, v3.add(v3.mul(P0.f, 0.0011), v3.mul(P0.u, 0.00085)));
  assert.ok(v3.len(v3.sub(placeholder.cam.p, eye0)) * 1000 < 0.15, 'the placeholder\'s hood is as it was');
  // the chase: the hint widens the speed-feel camera's distance and lifts it, by half of the way to the anchor; the placeholder's is none
  assert.deepEqual(chaseHint('placeholder'), { back: 1, up: CHASE_LIFT.placeholder.up }); // (the placeholder's chase camera is lifted a little now, so it no longer has none)
  for (const id of IDS) { const h = chaseHint(id), s = craftSpec(id); assert.ok(near(h.back, 1 + 0.5 * (-s.chase[0] / CHASE_REF.back - 1) + CHASE_LIFT[id].back) && h.back > 1 && h.up > 0.5 && h.up < s.chase[2] - CHASE_REF.up + CHASE_LIFT[id].up); } // (+ the craft's own lift: tests in vehicles-handling)
  // the craft stands on its origin and banks about its center of gravity: level, the origin is below the speeder's point by nothing; banked, the cog stays where it was
  const lvl = session('hover-racer', { rivals: 0, practice: true }), c = lvl.speeder;
  const cogAt = (bank) => { c.bank = bank; const P = lvl.modelPose(c, 'hover-racer'), [x, y, z] = sp.cog; return v3.add(P.p, v3.mul(v3.add(v3.add(v3.mul(P.f, x), v3.mul(P.r, y)), v3.mul(P.u, z)), 0.001)); };
  assert.ok(v3.len(v3.sub(cogAt(0), cogAt(0.5))) * 1000 < 1e-6, 'the center of gravity does not move as it banks');
});

test('each craft has its own handling (a different speed on the same input), balanced so that the race times lie within a few percent', () => {
  const flat = { ground: () => 0, g: 3.7, air: 0 }, go = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false };
  const speeds = [null, craftSpec('hover-racer'), craftSpec('hover-saucer')].map((sp) => { const s = settle(newSpeeder(0, 0, 0, 0, sp), flat); for (let i = 0; i < 600; i++) stepSpeeder(s, go, 1 / 60, flat); return s.speed; });
  assert.ok(!near(speeds[0], speeds[1], 1e-6) && Math.max(...speeds) / Math.min(...speeds) < 1.1, `${speeds}`); // (the racer's not the same any more: but near)
  const track = trackFromSpec(scene, mission.track), time = (craft) => { const race = newRace(track, { seed: 1, rivals: 0, practice: true, craft, env: { g: body.g } }); while (race.phase !== 'done' && race.t < 400) stepRace(race, 1 / 60, rivalInput(race, race.player, 1 / 60)); return race.player.finished; };
  const ts = ['placeholder', 'hover-racer', 'hover-saucer', 'hover-sphere'].map(time); assert.ok(Math.max(...ts) / Math.min(...ts) < 1.06 && Math.max(...ts) > Math.min(...ts), `lap times ${ts}`); // (the balance band: within 6%, and not all the same)
});
