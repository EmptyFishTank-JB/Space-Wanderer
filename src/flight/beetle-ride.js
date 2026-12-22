// The Trailglass Beetle's body on its six wheels (docs/vehicles/beetle/suspension/): the plane fitted to the ground under the six tires within the suspension's travel, and the body as a mass
// on springs and dampers toward that plane (heave, pitch, roll), squatting, diving and rolling with the rover's own acceleration. Pure: no DOM; craft.js drive hands it the six heights.
// Frame: meters, x forward, y starboard, heights up. The body's plane is H + b*x + c*y (H its height at the craft's origin); pitch is nose up +, roll is starboard side up +.
import { beetleWheels, beetleTravel } from './beetle-suspension.js';
import { BEETLE_SCALE } from './beetle-scale.js';

/** Every tuning number of the ride, in one place. */
export const RIDE = {
  heaveHz: 1.4, heaveZeta: 0.45, // the body up and down: its natural frequency and its damping (share of critical)
  pitchHz: 1.3, pitchZeta: 0.5,
  rollHz: 1.5, rollZeta: 0.5,
  squat: 0.0045, // rad of pitch a m/s2 of speeding up (nose up) or braking (nose down)
  lean: 0.005, // rad of roll, out of a turn, a m/s2 across
  maxLong: 14, maxLat: 10, // m/s2: the most of each the body feels
  accelTau: 0.08, // s: how fast the felt acceleration follows the rover's
  inertiaX: 5, inertiaY: 2, // m2: the radii of gyration squared (pitch, roll): how a bump stop's hit is shared between heave and turning
  bumpBounce: 0.2, // the share of the closing speed a bump stop gives back
  landK: 0.8, // the share of the sink speed at touchdown the body carries on with
  substep: 1 / 240, maxDt: 0.1, // s: the integrator's step, and the longest frame it takes (longer ones are cut)
  jump: 4, // m: the ground's fit moving more than this in a frame is a teleport: the body set down at rest
  camTau: 0.25, // s: the cameras' own easing of the ground's pose
  headEase: 0.35, // the cab's head: the share of the body's quick motion it takes out (0: bolted to the seat)
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const K = BEETLE_SCALE;
/** Each wheel's place in the plane and its travel's limits (the game's order, beetle-suspension.js). */
export const WHEELS = beetleWheels.map((w) => ({ x: w.center[0] * K, y: w.center[1] * K, bump: w.bump * K, droop: beetleTravel.droop * K }));

/** Least squares of h = H + b x + c y over weighted rows [x, y, h, weight]. */
function plane(rows) {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0, sh = 0, sxh = 0, syh = 0;
  for (const [x, y, h, w] of rows) { n += w; sx += w * x; sy += w * y; sxx += w * x * x; sxy += w * x * y; syy += w * y * y; sh += w * h; sxh += w * x * h; syh += w * y * h; }
  const xm = sx / n, ym = sy / n, hm = sh / n, vxx = sxx - n * xm * xm, vyy = syy - n * ym * ym, vxy = sxy - n * xm * ym, vxh = sxh - n * xm * hm, vyh = syh - n * ym * hm;
  const det = vxx * vyy - vxy * vxy, b = det > 1e-9 ? (vxh * vyy - vyh * vxy) / det : 0, c = det > 1e-9 ? (vyh * vxx - vxh * vxy) / det : 0;
  return { H: hm - b * xm - c * ym, b, c };
}

/**
 * The body's plane over six ground heights (m, in the wheels' order): least squares, then pulled to where no wheel is past its travel (a wheel past it weighs much more, at the
 * limit), and last raised so that none is ever past its bump stop (ground can't be sunk into). Returns { H, b, c, travel (each wheel's, m, + up: within the limits) }.
 */
export function fitBody(h) {
  const rows = WHEELS.map((w, i) => [w.x, w.y, h[i], 1]), up = new Set(), down = new Set();
  let P = plane(rows);
  for (let it = 0; it < 8; it++) {
    let more = false;
    WHEELS.forEach((w, i) => {
      const t = h[i] - (P.H + P.b * w.x + P.c * w.y);
      if (t > w.bump + 1e-4 && !up.has(i)) { up.add(i); rows.push([w.x, w.y, h[i] - w.bump, 60]); more = true; }
      if (t < -w.droop - 1e-4 && !down.has(i)) { down.add(i); rows.push([w.x, w.y, h[i] + w.droop, 12]); more = true; }
    });
    if (!more) break;
    P = plane(rows);
  }
  P.H += Math.max(0, ...WHEELS.map((w, i) => h[i] - (P.H + P.b * w.x + P.c * w.y) - w.bump));
  P.travel = WHEELS.map((w, i) => clamp(h[i] - (P.H + P.b * w.x + P.c * w.y), -w.droop, w.bump));
  return P;
}

/** The pitch and roll (rad) of a plane's rises ahead and to starboard, and back. */
export const anglesOf = (b, c) => ({ pitch: Math.atan(b), roll: Math.atan(c * Math.hypot(1, b)) });
const slopesOf = (pitch, roll) => ({ b: Math.tan(pitch), c: Math.tan(roll) * Math.cos(pitch) });

/** A body not yet set down. */
export const newRide = () => ({ set: false });

function rest(R, base, F, A, speed) {
  Object.assign(R, {
    set: true, air: false, z: base + F.H, v: 0, pitch: A.pitch, vp: 0, roll: A.roll, vr: 0, T: base + F.H, Tp: A.pitch, Tr: A.roll, vT: 0, vTp: 0, vTr: 0,
    speed, ax: 0, ay: 0, held: 0, camH: F.H, camP: A.pitch, camR: A.roll, H: F.H, travel: F.travel.slice(), groundPitch: A.pitch,
  });
}

/**
 * One frame of the body. R: its state (newRide(), kept on the craft; plain numbers, so a save carries it). input:
 *   h: the six ground heights (m over the ground under the origin, rocks included, the wheels' order); base: the height (m) of the ground under the origin;
 *   dt (s); speed (m/s, signed); yawRate (rad/s, + to starboard); air: off the ground (hop m over it, rockG: the rocks' share of the height under it);
 *   pitch, roll: the body's own attitude in the air (kept for the touchdown); sink: how fast it was coming down (m/s) when it touches down.
 * Leaves on R: H (m, the body's height over the ground under the origin), pitch, roll, travel (each wheel's, m), groundPitch (the fitted slope ahead, without the springs).
 */
export function rideStep(R, input) {
  const { h, base = 0, speed = 0, yawRate = 0, air = false, hop = 0 } = input;
  const dt = clamp(input.dt || 0, 0, RIDE.maxDt), F = fitBody(h), A = anglesOf(F.b, F.c), T = base + F.H;
  if (!R.set || (!air && !R.air && Math.abs(T - R.T) > RIDE.jump)) rest(R, base, F, A, speed);
  R.groundPitch = A.pitch;
  // the felt acceleration: the rate of the speed as followed, so a sudden stop gives the same push whatever the frame rate
  const k = 1 - Math.exp(-dt / RIDE.accelTau), was = R.speed, rockG = input.rockG || 0;
  R.speed += (speed - R.speed) * k;
  R.ax = dt > 0 ? clamp((R.speed - was) / dt, -RIDE.maxLong, RIDE.maxLong) : 0;
  R.ay += (clamp(air ? 0 : speed * yawRate, -RIDE.maxLat, RIDE.maxLat) - R.ay) * k;
  if (air) {
    // off the ground: the wheels hang (no further than it is up), the body keeps the height it left with, easing onto the rocks' own
    if (!R.air) R.held = R.H - rockG;
    R.air = true;
    R.held *= Math.exp(-dt * 3);
    R.H = rockG + R.held;
    R.z = base + R.H; R.v = 0; R.vp = 0; R.vr = 0; R.T = T; R.Tp = A.pitch; R.Tr = A.roll; R.vT = 0; R.vTp = 0; R.vTr = 0;
    if (input.pitch != null) { R.pitch = input.pitch; R.roll = input.roll || 0; }
    R.camH = R.H; R.camP = R.pitch; R.camR = R.roll;
    const hang = 1 - Math.exp(-dt * 10);
    R.travel = R.travel.map((t, i) => t + (-Math.min(WHEELS[i].droop, hop) - t) * hang);
    return R;
  }
  if (R.air) {
    // touchdown: it carries on down as it came, from the attitude it came down in, and the springs take it
    R.air = false;
    R.v = -(input.sink || 0) * RIDE.landK;
    R.pitch = A.pitch + clamp(R.pitch - A.pitch, -0.15, 0.15); R.roll = A.roll + clamp(R.roll - A.roll, -0.15, 0.15);
    R.T = T; R.Tp = A.pitch; R.Tr = A.roll;
  }
  if (dt > 0) integrate(R, h, base, T, A, dt);
  R.H = R.z - base;
  const S = slopesOf(R.pitch, R.roll);
  R.travel = WHEELS.map((w, i) => { const t = clamp(h[i] - (R.H + S.b * w.x + S.c * w.y), -w.droop, w.bump); return Math.abs(t) < 1e-4 ? 0 : t; });
  const e = 1 - Math.exp(-dt / RIDE.camTau);
  R.camH += (F.H - R.camH) * e; R.camP += (A.pitch - R.camP) * e; R.camR += (A.roll - R.camR) * e;
  return R;
}

/** The springs and dampers, in small steps (semi-implicit Euler), the ground's fit moving evenly from where it was to where it is. The dampers act against the ground's own motion, as a real strut does. */
function integrate(R, h, base, T, A, dt) {
  const n = Math.max(1, Math.ceil(dt / RIDE.substep - 1e-9)), s = dt / n;
  const vT = clamp((T - R.T) / dt, -8, 8), vTp = clamp((A.pitch - R.Tp) / dt, -3, 3), vTr = clamp((A.roll - R.Tr) / dt, -3, 3);
  const wH = 2 * Math.PI * RIDE.heaveHz, wP = 2 * Math.PI * RIDE.pitchHz, wR = 2 * Math.PI * RIDE.rollHz;
  const lean = R.ax * RIDE.squat, roll = R.ay * RIDE.lean;
  const T0 = R.T, P0 = R.Tp, R0 = R.Tr;
  for (let i = 1; i <= n; i++) {
    const u = i / n, t = T0 + (T - T0) * u, tp = P0 + (A.pitch - P0) * u, tr = R0 + (A.roll - R0) * u;
    R.v += s * (wH * wH * (t - R.z) + 2 * RIDE.heaveZeta * wH * (vT - R.v));
    R.vp += s * (wP * wP * (tp + lean - R.pitch) + 2 * RIDE.pitchZeta * wP * (vTp - R.vp));
    R.vr += s * (wR * wR * (tr + roll - R.roll) + 2 * RIDE.rollZeta * wR * (vTr - R.vr));
    R.z += s * R.v; R.pitch += s * R.vp; R.roll += s * R.vr;
    for (let it = 0; it < 12 && stops(R, h, base, vT, vTp, vTr); it++); // (again while any wheel is still past: a push for one moves the others)
  }
  R.T = T; R.Tp = A.pitch; R.Tr = A.roll; R.vT = vT; R.vTp = vTp; R.vTr = vTr;
}

/** A wheel at its bump stop: the ground pushes the body itself (heave, pitch and roll as its place says) and the speed into the stop is taken, a little given back. */
function stops(R, h, base, vT, vTp, vTr) {
  const S = slopesOf(R.pitch, R.roll);
  let moved = false;
  for (let i = 0; i < WHEELS.length; i++) {
    const w = WHEELS[i], over = h[i] - (R.z - base + S.b * w.x + S.c * w.y) - w.bump;
    if (over <= 2e-4) continue;
    const gx = w.x / RIDE.inertiaX, gy = w.y / RIDE.inertiaY, m = 1 + w.x * gx + w.y * gy, d = over / m;
    R.z += d; S.b += d * gx; S.c += d * gy; moved = true;
    const closing = (R.v - vT) + w.x * (R.vp - vTp) + w.y * (R.vr - vTr);
    if (closing < 0) { const j = (-(1 + RIDE.bumpBounce) * closing) / m; R.v += j; R.vp += j * gx; R.vr += j * gy; }
  }
  if (moved) { const a = anglesOf(S.b, S.c); R.pitch = a.pitch; R.roll = a.roll; }
  return moved;
}

// ───────── the cameras ─────────
const rot = (v, a, th) => {
  const c = Math.cos(th), s = Math.sin(th), d = (v[0] * a[0] + v[1] * a[1] + v[2] * a[2]) * (1 - c);
  return [v[0] * c + (a[1] * v[2] - a[2] * v[1]) * s + a[0] * d, v[1] * c + (a[2] * v[0] - a[0] * v[2]) * s + a[1] * d, v[2] * c + (a[0] * v[1] - a[1] * v[0]) * s + a[2] * d];
};
/** A frame { f, r, u } pitched (nose up +) then rolled (starboard up +); h: its handedness (craft.js hand). */
export function tiltFrame({ f, r, u }, pitch, roll, h) {
  const f1 = rot(f, r, -h * pitch), u1 = rot(u, r, -h * pitch);
  return { f: f1, r: rot(r, f1, h * roll), u: rot(u1, f1, h * roll) };
}

/**
 * Where a camera takes the rover from: w, the rover's frame in the world ({ p (km), f, r, u }); view 'chase' (behind it: the ground's pose eased, none of the body's bouncing) or the
 * seat (the body's own, a little of its quick motion taken out). Returns { p (the origin to place the camera off), f, r, u (the axes to look along) }.
 */
export function rideView(c, w, view) {
  const R = c.ride;
  if (!R || !R.set || R.air) return w;
  const chase = view === 'chase', k = chase ? 1 : RIDE.headEase, h = (w.u[1] * w.f[2] - w.u[2] * w.f[1]) * w.r[0] + (w.u[2] * w.f[0] - w.u[0] * w.f[2]) * w.r[1] + (w.u[0] * w.f[1] - w.u[1] * w.f[0]) * w.r[2] >= 0 ? 1 : -1;
  const t = tiltFrame(w, (R.camP - R.pitch) * k, (R.camR - R.roll) * k, h), lift = chase ? R.camH - R.H : clamp((R.camH - R.H) * k, -0.08, 0.08);
  return { p: [w.p[0] + w.u[0] * lift / 1000, w.p[1] + w.u[1] * lift / 1000, w.p[2] + w.u[2] * lift / 1000], f: t.f, r: t.r, u: t.u };
}
