// The Trailglass Beetle's body on its six wheels (src/flight/beetle-ride.js, craft.js drive): the plane fitted to the ground under the tires within the travel's limits,
// the springs toward it at any frame rate, the squat, dive and roll, the bump stops, the touchdown, parking on a slope, and the cameras.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, solid, relief } from '../src/flight/world3d.js';
import { makeCraft, flyStep, placeOnGround } from '../src/flight/craft.js';
import { RIDE, WHEELS, fitBody, anglesOf, newRide, rideStep, rideView } from '../src/flight/beetle-ride.js';

const ground = (f) => WHEELS.map((w) => f(w.x, w.y));
const FLAT = [0, 0, 0, 0, 0, 0];
const within = (F) => F.travel.forEach((t, i) => assert.ok(t >= -WHEELS[i].droop - 1e-9 && t <= WHEELS[i].bump + 1e-9, `wheel ${i}: ${t}`));
const near = (a, b, e, msg) => assert.ok(Math.abs(a - b) <= e, `${msg || ''} ${a} vs ${b}`);

test('plane fit: flat and sloped ground are the ground itself, with no travel', () => {
  for (const [H, b, c] of [[0, 0, 0], [1.5, 0.3, 0], [-0.4, -0.2, 0.25]]) {
    const F = fitBody(ground((x, y) => H + b * x + c * y));
    near(F.H, H, 1e-9); near(F.b, b, 1e-9); near(F.c, c, 1e-9);
    F.travel.forEach((t) => near(t, 0, 1e-9));
  }
});

test('plane fit: twisted ground is shared out by the wheels, within their travel', () => {
  const h = ground((x, y) => 0.02 * x * y), F = fitBody(h);
  within(F);
  assert.ok(F.travel.some((t) => t > 0.03) && F.travel.some((t) => t < -0.03), `wheels both up and down: ${F.travel}`);
  F.travel.forEach((t, i) => near(F.H + F.b * WHEELS[i].x + F.c * WHEELS[i].y + t, h[i], 1e-6, 'every tire on the ground'));
});

test('plane fit: a step under the front, and a rock under one side, pitch and tip the body; no wheel is ever past its bump stop', () => {
  for (const step of [0.2, 0.6, 1.2]) {
    const h = ground((x) => (x > 2 ? step : 0)), F = fitBody(h);
    within(F);
    assert.ok(F.b > 0, 'nose up');
    WHEELS.forEach((w, i) => assert.ok(F.H + F.b * w.x + F.c * w.y >= h[i] - w.bump - 1e-9, `step ${step}: wheel ${i} sunk`));
  }
  const port = fitBody(ground((x, y) => (y < 0 && x > 2 ? 0.5 : 0)));
  assert.ok(port.c < -0.02, `port up: ${port.c}`);
  // (more ground than the travel can take: the wheels at their limits)
  const tall = fitBody([0, 0, 0, 0, 3, 0]);
  within(tall);
  near(tall.travel[4], WHEELS[4].bump, 1e-6);
});

/** A body put on flat ground and run at dt over ground(t). */
function run(dt, secs, h, extra = () => ({})) {
  const R = newRide(), log = [];
  rideStep(R, { h: FLAT, dt, ...extra(0) });
  for (let t = dt; t <= secs + 1e-9; t += dt) { rideStep(R, { h: h(t), dt, ...extra(t) }); log.push({ t, H: R.H, pitch: R.pitch, roll: R.roll, travel: R.travel.slice() }); }
  return { R, log };
}

test('springs: a bump settles with one or two small overshoots, the same at 10, 30, 60 and 120 frames a second', () => {
  const lift = 0.12, end = [];
  for (const dt of [1 / 10, 1 / 30, 1 / 60, 1 / 120]) {
    const { R, log } = run(dt, 3, () => FLAT.map(() => lift)); // (the whole ground comes up at once)
    near(R.H, lift, 2e-3, `dt ${dt}: settles`);
    const peak = Math.max(...log.map((l) => l.H));
    assert.ok(peak > lift * 1.02 && peak < lift * 1.7, `dt ${dt}: overshoot ${peak}`);
    let crossings = 0; for (let i = 1; i < log.length; i++) if ((log[i].H - lift) * (log[i - 1].H - lift) < 0 && Math.abs(log[i].H - lift) > 0.002) crossings++;
    assert.ok(crossings <= 3, `dt ${dt}: no wobble (${crossings} crossings)`);
    end.push(log.find((l) => l.t >= 0.5 - 1e-9).H);
  }
  assert.ok(Math.max(...end) - Math.min(...end) < 0.035, `the same at 0.5 s: ${end}`);
});

test('springs: a long frame or a stopped clock does no harm', () => {
  const { R } = run(1 / 60, 0.5, () => FLAT);
  for (const dt of [0, 5, 0.1, 0]) rideStep(R, { h: [0.1, 0, 0, 0, 0, 0], dt, speed: 20, yawRate: 0.7 });
  for (const v of [R.H, R.pitch, R.roll, ...R.travel]) assert.ok(Number.isFinite(v) && Math.abs(v) < 1, `${v}`);
});

test('speeding up squats it, braking dives it, a turn rolls it outward; steady, it comes back level', () => {
  const dt = 1 / 60;
  const up = run(dt, 0.8, () => FLAT, (t) => ({ speed: 6 * t })).R;
  assert.ok(up.pitch > 0.015, `squat, nose up: ${up.pitch}`);
  assert.ok(up.travel[0] > 0 && up.travel[4] < 0, 'the rear wheels up in their arches, the front hanging');
  const brake = run(dt, 0.4, () => FLAT, (t) => ({ speed: Math.max(0, 20 - 24 * t) })).log;
  assert.ok(Math.min(...brake.map((l) => l.pitch)) < -0.03, 'dive, nose down');
  const stb = run(dt, 1.5, () => FLAT, () => ({ speed: 15, yawRate: 0.5 })).R;
  assert.ok(stb.roll > 0.02, `turning to starboard, the starboard side rises: ${stb.roll}`);
  const port = run(dt, 1.5, () => FLAT, () => ({ speed: 15, yawRate: -0.5 })).R;
  near(port.roll, -stb.roll, 1e-9);
  const rest = run(dt, 4, () => FLAT, () => ({ speed: 15 })).R;
  near(rest.pitch, 0, 1e-4); near(rest.roll, 0, 1e-4); near(rest.H, 0, 1e-4);
});

test('a wheel thrown up past its travel hits the bump stop and lifts the body; no frame has a wheel past its limits', () => {
  const { log } = run(1 / 60, 1, (t) => (t > 0.1 ? [0, 0, 0, 0, 0.8, 0] : FLAT));
  for (const l of log) l.travel.forEach((x, i) => assert.ok(x <= WHEELS[i].bump + 1e-9 && x >= -WHEELS[i].droop - 1e-9));
  const hit = log.find((l) => l.t > 0.11);
  assert.ok(hit.H > 0.1, `the body took the hit at once: ${hit.H}`);
  assert.ok(hit.roll < -0.01, 'the port side up');
});

test('touching down from a hop it sinks on its springs, bounces back and settles', () => {
  const R = newRide(), dt = 1 / 60;
  rideStep(R, { h: FLAT, dt });
  for (let i = 0; i < 30; i++) rideStep(R, { h: FLAT, dt, air: true, hop: 2, pitch: 0, roll: 0 });
  R.travel.forEach((t, i) => near(t, -WHEELS[i].droop, 0.01, 'the wheels hang'));
  const H = [], over = [];
  for (let i = 0; i < 180; i++) { rideStep(R, { h: FLAT, dt, sink: i ? 0 : 5 }); H.push(R.H); over.push(...WHEELS.map((w, k) => -(R.H + Math.tan(R.pitch) * w.x + Math.tan(R.roll) * w.y) - w.bump)); }
  assert.ok(Math.min(...H) < -0.12, `sinks: ${Math.min(...H)}`);
  assert.ok(Math.max(...over) < 1e-3, `never past the stops: ${Math.max(...over)}`);
  assert.ok(Math.max(...H) > 0.01, 'bounces back up');
  near(H.at(-1), 0, 2e-3, 'settles');
});

const world = () => { const s = fresh('beetle-ride'), sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 0); return { sc, b: sc.bodies.find((x) => solid(x) && x.relief > 0 && x.b.type === 'rocky') || sc.bodies.find((x) => solid(x) && x.relief > 0 && x.b.type !== 'water_world') }; };
const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };

test('driven on a world: parked on a slope it does not creep or move, and it lies along the slope', () => {
  const { sc, b } = world();
  b.noRocks = true;
  // the steepest of a few hundred spots
  let n = null, best = 0;
  for (let k = 0; k < 400; k++) {
    const p = v3.norm([Math.sin(k * 1.7), Math.cos(k * 2.3), Math.sin(k * 0.7 + 1)]), t = v3.norm(v3.cross(p, [0, 0, 1])), d = 4 / 1000 / b.R;
    const s = Math.abs(relief(b, v3.norm(v3.add(p, v3.mul(t, d)))) - relief(b, p)) / 0.004;
    if (s > best && s < 0.4) { best = s; n = p; }
  }
  const r = makeCraft('rover', [0, 0, 0]);
  placeOnGround(sc, r, b.id, n, v3.cross(n, [0, 0, 1]));
  for (let i = 0; i < 120; i++) flyStep(sc, r, { ...I, brake: true }, 1 / 60);
  const p0 = r.p.slice(), f0 = r.f.slice();
  for (let i = 0; i < 1200; i++) flyStep(sc, r, { ...I, brake: true }, 1 / 60);
  assert.ok(v3.len(v3.sub(r.p, p0)) * 1000 < 1e-3, `moved ${v3.len(v3.sub(r.p, p0)) * 1000} m in 20 s`);
  assert.ok(v3.len(v3.sub(r.f, f0)) < 1e-6, 'nor turned');
  const nose = Math.asin(v3.dot(r.f, v3.norm(r.p)));
  near(nose, r.ride.groundPitch, 1e-3, 'along the ground ahead');
  assert.ok(Math.abs(nose) > 0.03, `on a slope (${nose})`);
  b.noRocks = false;
});

test('the cameras: the chase view takes none of the bounce, the seat takes most of it', () => {
  const R = newRide(), w = { p: [0, 0, 1000], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  rideStep(R, { h: FLAT, dt: 1 / 60 });
  for (let i = 0; i < 20; i++) rideStep(R, { h: FLAT, dt: 1 / 60, speed: 0.4 * i });
  assert.ok(R.pitch > 0.005);
  const pitched = { ...w, f: [Math.cos(R.pitch), 0, Math.sin(R.pitch)], u: [-Math.sin(R.pitch), 0, Math.cos(R.pitch)] };
  const chase = rideView({ ride: R }, pitched, 'chase'), seat = rideView({ ride: R }, pitched, 'cockpit');
  near(chase.f[2], 0, 1e-9, 'level');
  near(Math.asin(seat.f[2]), R.pitch * (1 - RIDE.headEase), 1e-9);
  assert.equal(rideView({}, w, 'chase'), w);
  assert.ok(Math.abs(anglesOf(0.1, 0).pitch - Math.atan(0.1)) < 1e-12);
});

test('driven on a world: every tire is on the ground under it (the body\'s frame and the wheels\' travel agree with where the ground was read)', () => {
  const { sc, b } = world();
  b.noRocks = true;
  let worst = 0, steep = 0;
  for (let k = 0; k < 120; k++) {
    const n = v3.norm([Math.sin(k * 1.3), Math.cos(k * 2.9), Math.sin(k * 0.9 + 2)]), r = makeCraft('rover', [0, 0, 0]);
    placeOnGround(sc, r, b.id, n, v3.cross(n, [Math.sin(k), 0, 1]));
    for (let i = 0; i < 90; i++) flyStep(sc, r, { ...I, brake: true }, 1 / 30);
    WHEELS.forEach((w, i) => {
      const q = v3.add(r.p, v3.mul(v3.add(v3.add(v3.mul(r.f, w.x), v3.mul(r.r, w.y)), v3.mul(r.u, r.wheelTravel[i])), 0.001));
      const off = (v3.len(q) - b.R - relief(b, v3.norm(q))) * 1000;
      if (Math.abs(r.wheelTravel[i]) < 0.2) worst = Math.max(worst, Math.abs(off)); // (a wheel at its limit may hang)
    });
    steep = Math.max(steep, Math.abs(r.ride.groundPitch));
  }
  assert.ok(steep > 0.05, `some of it sloped: ${steep}`);
  assert.ok(worst < 0.03, `the worst tire is ${worst.toFixed(3)} m off the ground`);
  b.noRocks = false;
});
