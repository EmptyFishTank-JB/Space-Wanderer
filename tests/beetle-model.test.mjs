// The Trailglass Beetle's rig (src/vehicles/trailglass.js): what is away from rest moves as the handover says (doors and steps about their own origins, children with parents,
// the steering wheel 3.4 times the front wheels, each wheel's arms, knuckle, damper and spring on the suspension), and what is at rest does not move at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBeetle, beetleModel, beetlePolys, rigOf, posePoly, restState, STATIONS, readoutTiles, BEETLE } from '../src/vehicles/trailglass.js';

const apply = (A, p) => [A.m[0] * p[0] + A.m[1] * p[1] + A.m[2] * p[2] + A.t[0], A.m[3] * p[0] + A.m[4] * p[1] + A.m[5] * p[2] + A.t[1], A.m[6] * p[0] + A.m[7] * p[1] + A.m[8] * p[2] + A.t[2]];
const close = (a, b, e = 1e-6) => a.every((x, i) => Math.abs(x - b[i]) < e);
test.before(async () => { await loadBeetle(); });

test('at rest nothing moves; a door opens about its own hinge and takes its glass with it', () => {
  const m = beetleModel();
  assert.equal(rigOf(m, restState()).map.size, 0);
  const st = restState(); st.door_port = 1;
  const rig = rigOf(m, st), o = m.origins.door_port;
  assert.ok(rig.map.has('door_port') && rig.map.has('door_port_glass') && rig.map.has('door_port_frit'), 'its children go with it');
  assert.ok(!rig.map.has('door_stbd'));
  assert.ok(close(apply(rig.map.get('door_port'), o), o), 'its hinge stays where it is');
  const far = [o[0] - 0.7, o[1], o[2]], moved = apply(rig.map.get('door_port'), far);
  assert.ok(Math.abs(Math.hypot(moved[0] - o[0], moved[1] - o[1]) - 0.7) < 1e-6, 'it turns about the hinge');
  assert.ok(Math.abs(Math.atan2(moved[1] - o[1], moved[0] - o[0]) - Math.atan2(far[1] - o[1], far[0] - o[0])) > 1.5, 'by about 100 degrees');
  assert.deepEqual([...rig.groups], ['bt:door_port']);
});
test('the steps unfold one on the other: a child moves by its parent\'s turn and its own', () => {
  const st = restState(); st.steps_port = 1;
  const rig = rigOf(beetleModel(), st), a = rig.map.get('steps_port'), b = rig.map.get('steps_port_middle'), c = rig.map.get('steps_port_lowest');
  assert.ok(a && b && c);
  const p = beetleModel().origins.steps_port_lowest;
  assert.ok(!close(apply(b, p), apply(a, p), 1e-4), 'the middle step turns on its own as well');
  assert.ok(Math.hypot(...apply(c, p).map((v, i) => v - p[i])) > 0.1);
});
test('the steering wheel turns 3.4 times the front wheels\' angle about its own axis', () => {
  const m = beetleModel(), st = restState(); st.steer = 0.2;
  const A = rigOf(m, st).map.get('steering_wheel'), sw = m.layout.points.steering_wheel;
  assert.ok(close(apply(A, sw.center), sw.center, 1e-9), 'its middle stays');
  const p = [sw.center[0] + 0.1 * 0.405, sw.center[1] + 0.12, sw.center[2] + 0.1 * 0.914], q = apply(A, p), r0 = [p[0] - sw.center[0], p[1] - sw.center[1], p[2] - sw.center[2]], r1 = [q[0] - sw.center[0], q[1] - sw.center[1], q[2] - sw.center[2]];
  const ang = Math.acos((r0[0] * r1[0] + r0[1] * r1[1] + r0[2] * r1[2]) / (Math.hypot(...r0) * Math.hypot(...r1)));
  assert.ok(Math.abs(ang - 0.2 * 3.4) < 0.15, `${ang}`); // (the probe point is off the axis a little: its angle about the axis is the turn)
  assert.equal(BEETLE.steerRatio, 3.4);
});
test('a wheel station rises by its travel: knuckle and wheel up by it, the arms turned, damper and spring following', () => {
  const m = beetleModel(), st = restState(); st.travel[0] = 0.2; // front port up 0.2 m
  const rig = rigOf(m, st), hub = m.origins.knuckle_front_port;
  assert.deepEqual([...rig.groups], ['bt:s_front_port']);
  const k = apply(rig.map.get('knuckle_front_port'), hub);
  assert.ok(Math.abs(k[2] - hub[2] - 0.2) < 1e-6, 'up by the travel');
  assert.ok(Math.abs(k[1] - hub[1]) < 0.1 && Math.abs(k[1] - hub[1]) > 0.001, `a little in or out as the arms swing: ${k[1] - hub[1]}`);
  assert.ok(rig.map.has('arm_upper_front_port') && rig.map.has('arm_lower_front_port') && rig.map.has('damper_body_front_port') && rig.map.has('damper_rod_front_port') && rig.map.has('spring_front_port') && rig.map.has('halfshaft_front_port'));
  for (const side of ['port', 'stbd']) for (const ax of ['mid', 'rear']) assert.ok(!rig.map.has(`knuckle_${ax}_${side}`));
  // the two arms turn together about their own pivots (a parallelogram): the lower arm's far end rises as much as the knuckle does
  const lo = m.origins.arm_lower_front_port, end = [lo[0], lo[1] - 0.956, lo[2] - 0.371];
  assert.ok(Math.abs(apply(rig.map.get('arm_lower_front_port'), end)[2] - end[2] - 0.2) < 1e-3); // (the layout's reach is rounded to a millimeter)
  // the spring is stretched along its axis (not squashed to nothing, nor turned over)
  const s = rig.map.get('spring_front_port'), det = s.m[0] * (s.m[4] * s.m[8] - s.m[5] * s.m[7]) - s.m[1] * (s.m[3] * s.m[8] - s.m[5] * s.m[6]) + s.m[2] * (s.m[3] * s.m[7] - s.m[4] * s.m[6]);
  assert.ok(det > 0.5 && det < 2, `${det}`);
});
test('kneeling drops the body: every station\'s travel is that much more, the wheels staying on the ground', () => {
  const st = restState(); st.drop = 0.25;
  const rig = rigOf(beetleModel(), st);
  assert.equal(rig.groups.size, 6);
  for (const [axle, side] of STATIONS) assert.ok(rig.map.has(`wheel_${axle}_${side}`));
  const hub = beetleModel().origins.wheel_mid_stbd;
  assert.ok(Math.abs(apply(rig.map.get('wheel_mid_stbd'), hub)[2] - hub[2] - 0.25) < 1e-6);
});
test('a wheel\'s polygons carry its center for the card\'s spin and steer; a moved wheel carries its moved center', () => {
  const near = beetlePolys({ level: 'near' }), w = near.find((p) => p.part === 'wheel_front_stbd'), k = near.find((p) => p.part === 'knuckle_front_stbd');
  assert.deepEqual(w.wheel.center, [2.509, 1.688, 0.72]);
  assert.equal(w.wheel.steer, true); assert.ok(near.find((p) => p.part === 'wheel_rear_port').wheel.dx < 0);
  assert.equal(k.wheel.nospin, true, 'the knuckle steers with the wheel but does not roll');
  const st = restState(); st.travel[1] = 0.1;
  const q = posePoly(w, rigOf(beetleModel(), st));
  assert.ok(Math.abs(q.wheel.center[2] - 0.82) < 1e-6);
  assert.equal(posePoly(near.find((p) => p.part === 'frame'), rigOf(beetleModel(), st)), null, 'the frame is not posed');
});
test('the windshield readouts lie on the glass where the layout puts them, by angle from the driver\'s eye', () => {
  const m = beetleModel(), glass = beetlePolys({ level: 'near', glass: true }).filter((p) => p.part === 'cab_glass'), tiles = readoutTiles(m, glass);
  // (the glass HUD's six new tiles have default places now, src/vehicles/beetle-hud-layout.js: the layout's six plus them)
  assert.deepEqual(Object.keys(tiles).sort(), ['aft_camera', 'attitude', 'comms', 'heading', 'map', 'nav', 'pips_speed_hull', 'prompts', 'ship', 'status', 'waves', 'wheels']);
  const eye = m.layout.readouts.seen_from;
  for (const [name, t] of Object.entries(tiles)) {
    const d = [t.center[0] - eye[0], t.center[1] - eye[1], t.center[2] - eye[2]];
    assert.ok(Math.hypot(...d) > 0.2 && Math.hypot(...d) < 2.2, `${name} at ${Math.hypot(...d)}`);
    assert.ok(t.center[0] > eye[0], 'ahead of the eye');
  }
  // above the horizon: map, aft camera and ship; below: speed, wheels
  assert.ok(tiles.map.center[2] > eye[2] && tiles.aft_camera.center[2] > eye[2] && tiles.ship.center[2] > eye[2]);
  assert.ok(tiles.pips_speed_hull.center[2] < eye[2] && tiles.wheels.center[2] < eye[2]);
  assert.ok(tiles.ship.center[1] < tiles.aft_camera.center[1] && tiles.aft_camera.center[1] < tiles.map.center[1], 'left to right: ship, aft camera, map');
});
