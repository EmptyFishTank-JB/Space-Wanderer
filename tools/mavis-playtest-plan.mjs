// The pure part of the Mavis 1102 play test (tools/mavis-playtest.mjs): which keys to hold, and for how long, to fly the ship toward a point with flight assist on.
// With flight assist on the ship's velocity goes toward the one its controls ask for (craft.js flyStep): a thruster key held asks for the thrusters' full speed sideways or up
// (the spec's lat), let go for none, at most `accel` a second either way; so a key held for half of each tick keeps the speed it has, more speeds it up, less lets it slow.
// The throttle (Shift+W/S, 0.6 a second) sets the speed ahead, as a share of the top speed (reverse: of the reverse speed, as -0.4 of the throttle).
import { SPEC } from '../src/flight/craft.js';
import { AIR_BANDS } from '../src/flight/missions.js';

const S = SPEC.ship;
export const TICK = 260; // ms of keys a tick
const ACC = S.accel * 1000, TOP = S.vmax * 1000, REV = S.rev * 1000; // m/s², m/s
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A share of a tick as ms (0 for nothing worth pressing). */
export const pwm = (frac, tick = TICK) => { const ms = Math.round(clamp(frac, 0, 1) * tick); return ms < 25 ? 0 : ms; };

/** One axis: the key (plus or minus) and how long to hold it this tick, for velocity v toward a wanted vd (m/s). */
export function axisKeys(v, vd, plus, minus, tick = TICK) {
  const dv = vd - v, T = tick / 1000;
  if (vd > 0.5) { const ms = pwm(0.5 + dv / (ACC * T), tick); return ms ? { key: plus, ms } : null; }
  if (vd < -0.5) { const ms = pwm(0.5 - dv / (ACC * T), tick); return ms ? { key: minus, ms } : null; }
  // nothing wanted: flight assist slows it by itself (as quick as a key against it would)
  return null;
}

/**
 * The keys for a tick: s (the probe's state: vel, fL, rL, throttle in the aerostat's frame), e the error to the goal (m, that frame), vmax and vzmax the speeds allowed (m/s),
 * face a heading (rad, in that frame) to turn the nose to, or null. Returns { side, up, thr, yaw }, each { key, ms } or null.
 */
export function padPlan(s, e, { vmax = 40, vzmax = 25, face = null, tick = TICK } = {}) {
  const f = s.fL, r = s.rL;
  const fh = [f[0], f[1], 0], rh = [r[0], r[1], 0];
  const eF = dot(e, fh), eR = dot(e, rh), eZ = e[2], vF = dot(s.vel, fh), vR = dot(s.vel, rh), vZ = s.vel[2];
  const dist = Math.hypot(eF, eR);
  // slow near: about a tenth of the distance a second (never under 3 m/s), never past vmax (half of it under 300 m)
  const cap = dist < 300 ? Math.min(vmax, Math.max(15, vmax / 2)) : vmax;
  const want = (x, c) => (Math.abs(x) < 4 ? 0 : clamp(Math.sign(x) * Math.max(3, Math.abs(x) * 0.12), -c, c));
  const vdF = want(eF, cap), vdR = want(eR, cap), vdZ = want(eZ, vzmax);
  const side = axisKeys(vR, vdR, 'e', 'q', tick);
  const up = vzmax > 0 ? axisKeys(vZ, vdZ, ' ', 'c', tick) : null;
  // the throttle: wanted share of the top speed ahead (or of the reverse speed, back)
  const thrD = vdF >= 0 ? vdF / TOP : (vdF / REV) * 0.4, dT = thrD - (s.throttle || 0);
  const thr = Math.abs(dT) > 0.006 ? { key: dT > 0 ? 'w' : 's', ms: Math.round(clamp((Math.abs(dT) / 0.6) * 1000, 20, 400)) } : null;
  let yaw = null;
  if (face != null) {
    const hd = Math.atan2(f[1], f[0]); let err = face - hd;
    while (err > Math.PI) err -= 2 * Math.PI;
    while (err < -Math.PI) err += 2 * Math.PI;
    const sgn = f[0] * r[1] - f[1] * r[0]; // (which way the nose goes toward starboard, in the frame's heading)
    const ms = pwm(Math.abs(err) / (S.rates[1] * (tick / 1000)), tick);
    if (Math.abs(err) > 0.05 && ms) yaw = { key: err * sgn > 0 ? 'ArrowRight' : 'ArrowLeft', ms };
  }
  return { side, up, thr, yaw, vd: [vdF, vdR, vdZ], v: [vF, vR, vZ] };
}

/** A sampling band of the giant's air (missions.js AIR_BANDS): its name and pressure range (bar). */
export const bandOf = (i) => AIR_BANDS[i];
