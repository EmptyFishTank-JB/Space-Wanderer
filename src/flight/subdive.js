// A racer that goes under the water: the Pill's capsule hull (src/vehicles: hover-pill, a sixteen-sided pressure capsule with a glass nose and nozzles on top and under it) sealed and
// trimmed as a small fast submersible. The physics of it, in a local frame of meters (x east, y north, z up over the sea's mean level), pure: the world comes in through `env`.
//
//   BUOYANCY by displaced volume: the hull is six upright columns (three along it, two across), each with its share of the hull's volume; a column displaces the water it stands in
//     (its wet share between its bottom and its top, against the sea's height at it), and pushes up there. So the craft floats on the waves with its reserve showing, pitches and rolls with
//     them, and once wholly under it has its whole volume's lift, less a little as the hull squeezes with the pressure (it is more compressible than the water).
//   BALLAST: tanks that flood with sea water (heavier) or are blown with air (lighter). Three settings: SURFACE (blown: it floats), NEUTRAL (a trim pump holds the weight at the hull's lift at
//     the depth it is at: it hangs where it is) and DIVE (flooded: a few hundred kilograms heavy, it sinks slowly). An emergency blow empties them fast.
//   DRAG: quadratic, per axis of the hull (along it slim, across and up and down broad), in water 850 times the air's; the added mass of the water it has to push aside with it.
//   THRUST: water-jets at the stern, only while their intakes are wet; boost is a jet burst off a meter; the brake reverses the jets. A low top speed (12 m/s submerged, about 23 knots) and
//     gentle turning (the rudder and the planes work with the speed through the water; the nozzles alone turn it slowly when it is still).
//   WAVES: near the surface the waves push it (the columns' buoyancy against the moving surface; under it the waves' pressure gradient, fading with depth by the wave's own decay).
//   PRESSURE: 1 bar more each 10 m; the hull is rated to RATED m, stressed past it (the hull wears) and crushed at CRUSH m.
//   THE SEABED: the floor under the bow, the middle and the stern; a knock coming down on it hard, a scrape along it.
// Events out of each step: dive (wholly under), surfaced, breach (out of the water from under it, going up), splash (back down into it), knock, warn (a pressure level), ballast, crushed.
import { v3 } from './world3d.js';

export const RHO_W = 1025, RHO_A = 1.2, P_ATM = 1.01325, G0 = 9.81;
/** The submersible racer's numbers (the Pill: 8.6 m long, 2.9 m across; its pressure capsule and sealed pods are 9.5 m3 of the 75 m3 its envelope holds: the rest floods freely). */
export const SUB = {
  craft: 'hover-pill', name: 'THE PILL (SUBMERSIBLE)',
  L: 8.6, B: 2.9, H: 2.4, // (m: the hull's length, beam and the height the columns stand)
  vol: 9.5, dry: 7600, tank: 2.5, // (m3 of buoyant volume, kg dry, m3 of ballast tanks: blown it floats with 28% of its lift to spare, 0.65 m of it out of the water; flooded it is 425 kg heavy)
  compress: 0.002, // (the share of its volume the hull loses each 100 m: at 200 m about 40 kg of lift)
  cdA: [0.64, 9, 20], added: [0.1, 0.8, 1.0], // (Cd x area, m2, and the added mass's share: along, across, up and down)
  thrust: 47000, boostK: 1.7, boostSecs: 3, boostRecharge: 7, rev: 0.35, // (N; the burst's factor, how long a full meter lasts and refills)
  yawMax: 0.3, yawLow: 0.1, pitchMax: 0.4, pitchLimit: 0.785, // (rad/s at speed and still; rad/s of pitch; the steepest dive or climb, 45 degrees)
  BG: 0.18, // (m the hull's middle of buoyancy sits over its weight's: what rights it under the water)
  flood: 0.08, blow: 0.25, emergency: 1.2, trim: 0.05, // (the tanks' share a second: flooding, blowing, the emergency blow, the trim pump in NEUTRAL)
  RATED: 250, CRUSH: 350, // (m)
  waveDecay: 15, // (m: how fast the waves' push fades with depth, e^(-d / 15): a 95 m wave's)
};
export const BALLAST = ['surface', 'neutral', 'dive'];
const SUBSTEP = 1 / 40;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** The height (m) its middle floats at in still water with its tanks blown: its weight's worth of the columns under the surface. */
export const floatZ = (S) => S.H / 2 - (S.dry / (RHO_W * S.vol)) * S.H;
/** A new submersible at (x, y), heading psi (rad from east, counter-clockwise), afloat at rest with its tanks blown. */
export function newSub(x = 0, y = 0, psi = 0, o = {}) {
  const S = o.spec || SUB;
  return { spec: S, x, y, z: o.z ?? floatZ(S), vx: 0, vy: 0, vz: 0, psi, pitch: 0, bank: 0, yawRate: 0, pitchRate: 0, ballast: o.ballast ?? 0, mode: o.mode || 'surface', emergency: false, hull: 1, boost: 1, boosting: false, thr: 0, brake: 0,
    speed: 0, u: 0, depth: 0, wet: 0, eta: 0, floor: null, alt: null, ahead: null, warn: 0, t: 0, under: false, air: false, underAt: -99, lastUnder: -99, out: false, wetMin: 1, peak: 0, crushed: false, steer: 0, crash: 0, rideDepth: 0 };
}

/** The hull's axes in the local frame: forward f, right r, up u, from its heading, pitch (nose up +) and bank (starboard down +). */
export function axesOf(s) {
  const cp = Math.cos(s.pitch), sp = Math.sin(s.pitch), cy = Math.cos(s.psi), sy = Math.sin(s.psi);
  const f = [cp * cy, cp * sy, sp], r0 = [sy, -cy, 0], u0 = v3.cross(r0, f);
  const cb = Math.cos(s.bank), sb = Math.sin(s.bank);
  const r = v3.add(v3.mul(r0, cb), v3.mul(u0, -sb)), u = v3.add(v3.mul(u0, cb), v3.mul(r0, sb));
  return { f, r, u };
}
/** The mass (kg) with the ballast in, and the buoyant volume (m3) at a depth (m). */
export const massOf = (s) => s.spec.dry + s.ballast * s.spec.tank * RHO_W;
export const volumeAt = (S, depth) => S.vol * (1 - (S.compress * Math.max(0, depth)) / 100);
/** The ballast that holds the hull neutral (its weight its lift) at a depth: 0..1 (the trim pump's aim in NEUTRAL). */
export const neutralBallast = (S, depth) => clamp((RHO_W * volumeAt(S, depth) - S.dry) / (RHO_W * S.tank), 0, 1);
/** Pressure (bar) at a depth (m) of sea water (g: the world's). */
export const pressureAt = (depth, g = G0) => P_ATM + (RHO_W * g * Math.max(0, depth)) / 1e5;
/** The hull's warning level at a depth: 0 none, 1 CAUTION (80% of its rating), 2 WARNING (past its rating: the hull stressed), 3 DANGER (within a tenth of crush). */
export const warnOf = (S, depth) => (depth >= S.CRUSH * 0.9 ? 3 : depth >= S.RATED ? 2 : depth >= S.RATED * 0.8 ? 1 : 0);
export const WARN_NAMES = ['', 'CAUTION', 'HULL STRESS: SURFACE', 'CRUSH DEPTH: SURFACE']; // (the giant's air's wording, craft.js: "Hull stress ... Climb", with Surface for Climb, as Grok Bot's oceans spec 4.6 asks)

/**
 * A step (s) on the input { throttle 0..1, brake 0..1, steer -1..1 (right +), pitch -1..1 (nose up +), boost, ballastUp (a tap: a setting heavier), ballastDown (a tap: lighter),
 * emergency (held: blow the tanks) } in the world `env`: { g, sea(x, y) -> { h (m over the mean level), gx, gy (its slope, m/m, along x and y) }, seaMax (m: the tallest the waves get here),
 * floor(x, y) -> m (the seabed's height: under the sea below zero), current: [x, y] m/s (the surface drift) }. Returns the events.
 */
export function subStep(s, dt, input = {}, env = {}) {
  const ev = [];
  const S = s.spec;
  // the ballast setting: a tap a setting heavier or lighter; the emergency blow empties the tanks
  if (input.ballastUp || input.ballastDown) {
    const i = clamp(BALLAST.indexOf(s.mode) + (input.ballastUp ? 1 : -1), 0, 2);
    if (BALLAST[i] !== s.mode) { s.mode = BALLAST[i]; s.emergency = false; ev.push({ type: 'ballast', mode: s.mode }); }
  }
  if (input.emergency && !s.emergency) { s.emergency = true; s.mode = 'surface'; ev.push({ type: 'ballast', mode: 'surface', emergency: true }); }
  const n = Math.max(1, Math.ceil(dt / SUBSTEP)), h = dt / n;
  for (let k = 0; k < n; k++) substep(s, h, input, env, ev);
  return ev;
}

const COLS = [[0.38, -0.3], [0.38, 0.3], [0, -0.3], [0, 0.3], [-0.38, -0.3], [-0.38, 0.3]]; // (along, across: shares of the length and the beam)
function substep(s, dt, inp, env, ev) {
  const S = s.spec, g = env.g || G0, A = axesOf(s), { f, r, u } = A;
  s.t += dt;
  // the tanks
  const target = s.emergency ? 0 : s.mode === 'surface' ? 0 : s.mode === 'dive' ? 1 : neutralBallast(S, s.depth);
  const rate = s.emergency ? S.emergency : s.mode === 'neutral' ? S.trim : target > s.ballast ? S.flood : S.blow;
  s.ballast += clamp(target - s.ballast, -rate * dt, rate * dt);
  if (s.emergency && s.ballast <= 0) s.emergency = false;
  // the columns: how much of each is under the waves (sampled only near the surface: well under, or well over, the sea's height does not matter)
  const reach = S.L * 0.5 + S.H, seaMax = env.seaMax ?? 2, near = s.z < seaMax + reach + 1 && s.z > -(seaMax + reach + 2) && env.sea;
  let wsum = 0, tauP = 0, tauR = 0, jet = 0, gx = 0, gy = 0, eta = 0;
  for (let i = 0; i < COLS.length; i++) {
    const a = COLS[i][0] * S.L, b = COLS[i][1] * S.B;
    const cx = s.x + f[0] * a + r[0] * b, cy = s.y + f[1] * a + r[1] * b, cz = s.z + f[2] * a + r[2] * b;
    let hh = 0;
    if (near) { const q = env.sea(cx, cy); hh = q.h; gx += q.gx / COLS.length; gy += q.gy / COLS.length; eta += q.h / COLS.length; } else if (s.z > 0) hh = -1e9;
    const w = near ? clamp((hh - (cz - S.H / 2)) / S.H, 0, 1) : s.z > 0 ? 0 : 1;
    wsum += w; tauP += w * a; tauR += w * b;
    if (i >= 4) jet += w / 2;
  }
  const wet = wsum / COLS.length;
  if (near && s.etaT != null && dt > 0) s.etaV = (eta - s.eta) / dt; else s.etaV = 0;
  s.eta = near ? eta : 0; s.etaT = s.t;
  const depth = Math.max(0, s.eta - s.z); // (the hull's middle under the surface over it, m)
  s.depth = depth;
  const V = volumeAt(S, depth), m = massOf(s), Vc = V / COLS.length;
  // forces (N, the local frame)
  const F = [0, 0, -m * g + RHO_W * g * V * wet];
  // afloat, the hull's heave radiates waves away: a damping on its rise and fall against the surface's own (float.js's share of the critical)
  if (wet > 0.001 && wet < 0.999) { const kW = (RHO_W * g * V) / S.H; const vh = s.vz - (s.etaV || 0); F[2] += (-2 * 0.35 * Math.sqrt(kW * m) * vh) / (1 + (vh / 1.5) ** 2); } // (a bob's damping: a hull driven through the surface fast is not held by it)
  // the waves' push under the surface (their pressure gradient, fading with depth) and their lift over a shallow hull wholly under them
  if (near && wet > 0) {
    const fade = Math.exp(-depth / S.waveDecay) * RHO_W * g * V * wet;
    F[0] += -fade * gx; F[1] += -fade * gy;
    if (wet >= 0.999) F[2] += (fade * s.eta) / S.waveDecay;
  }
  // drag against the water's own motion (the surface drift fading with depth), along the hull's axes, in the water or the air
  const cur = env.current || [0, 0], cf = Math.exp(-depth / 30);
  const vr = [s.vx - cur[0] * cf * wet, s.vy - cur[1] * cf * wet, s.vz];
  const rho = RHO_A + (RHO_W - RHO_A) * wet, axes = [f, r, u], vel = axes.map((ax) => v3.dot(vr, ax));
  const waveMaking = 1 + 4.8 * wet * (1 - wet); // (half in, half out: it makes waves, and that drags)
  for (let k = 0; k < 3; k++) { const d = -0.5 * rho * S.cdA[k] * (k === 0 ? waveMaking : 1) * Math.abs(vel[k]) * vel[k]; F[0] += axes[k][0] * d; F[1] += axes[k][1] * d; F[2] += axes[k][2] * d; }
  // thrust: the jets while their intakes are wet; boost a burst off the meter; the brake reverses them
  const thr = clamp(inp.throttle || 0, 0, 1), brk = clamp(inp.brake || 0, 0, 1);
  s.boosting = !!inp.boost && s.boost > 0.02 && thr > 0.05 && jet > 0.3;
  if (s.boosting) s.boost = Math.max(0, s.boost - dt / S.boostSecs); else s.boost = Math.min(1, s.boost + dt / S.boostRecharge);
  const T = S.thrust * clamp(jet * 1.5, 0, 1) * (thr * (s.boosting ? S.boostK : 1) - brk * S.rev);
  F[0] += f[0] * T; F[1] += f[1] * T; F[2] += f[2] * T;
  s.thr = thr; s.brake = brk;
  // accelerations along each axis with the water's added mass
  const acc = [0, 0, 0];
  for (let k = 0; k < 3; k++) { const a = v3.dot(F, axes[k]) / (m * (1 + S.added[k] * wet)); acc[0] += axes[k][0] * a; acc[1] += axes[k][1] * a; acc[2] += axes[k][2] * a; }
  s.vx += acc[0] * dt; s.vy += acc[1] * dt; s.vz += acc[2] * dt;
  // turning: the rudder and the planes with the speed through the water, the nozzles alone when it is still; nothing in the air
  const uW = v3.dot(vr, f), ctl = wet < 0.25 ? 0 : clamp((wet - 0.25) / 0.5, 0, 1), sp = clamp(Math.abs(uW) / 8, 0, 1);
  s.steer = clamp(inp.steer || 0, -1, 1);
  const yawT = -s.steer * (S.yawLow + (S.yawMax - S.yawLow) * sp) * ctl * Math.sign(uW || 1);
  s.yawRate += (yawT - s.yawRate) * Math.min(1, dt / 0.6);
  s.psi += s.yawRate * dt;
  const L2 = S.L * S.L, Iyy = (m * L2) / 12 * (1 + 0.6 * wet);
  let alpha = 0;
  if (wet <= 0.001) {
    // in the air: the nose follows the way it flies (it arcs over and comes down nose first)
    const gam = Math.atan2(s.vz, Math.hypot(s.vx, s.vy));
    alpha = (gam - s.pitch) * 2.5 - s.pitchRate * 1.5;
  } else {
    // the planes and the nozzles (a rate the stick asks), the water's own torque on the columns (afloat: the waves'), the hull righting itself under the water, the water's damping
    const eff = (0.3 + 0.7 * clamp(Math.abs(uW) / 6, 0, 1)) * ctl;
    const want = clamp(inp.pitch || 0, -1, 1) * S.pitchMax * eff;
    alpha = (want - s.pitchRate) * (ctl > 0 ? 2 : 0) + (RHO_W * g * Vc * tauP) / Iyy - (wet >= 0.999 ? (m * g * S.BG * Math.sin(s.pitch)) / Iyy : 0) - s.pitchRate * 1.2 * wet;
  }
  s.pitchRate += alpha * dt;
  s.pitch += s.pitchRate * dt;
  if (Math.abs(s.pitch) > S.pitchLimit) { s.pitch = Math.sign(s.pitch) * S.pitchLimit; s.pitchRate = 0; }
  // bank: into the turn at speed, the waves' roll afloat, level under the water
  const lean = clamp(-s.yawRate * Math.abs(uW) * 0.09, -0.45, 0.45), rollSea = wet > 0 && wet < 0.999 ? clamp((tauR / COLS.length / (S.B * 0.3)) * 0.6, -0.3, 0.3) : 0;
  s.bank += (lean + rollSea - s.bank) * Math.min(1, dt / 0.8);
  // move
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  s.speed = Math.hypot(s.vx, s.vy, s.vz); s.u = uW;
  // the seabed: under the bow, the middle and the stern
  if (env.floor) seabed(s, env, dt, ev);
  // pressure: the hull's warning level, its wear past its rating, crushed at the crush depth
  const wl = warnOf(S, depth);
  if (wl !== s.warn) { if (wl > s.warn) ev.push({ type: 'warn', level: wl, depth }); s.warn = wl; }
  if (depth > S.RATED) s.hull = Math.max(0, s.hull - 0.06 * ((depth - S.RATED) / (S.CRUSH - S.RATED)) ** 2 * dt);
  if ((depth >= S.CRUSH || s.hull <= 0) && !s.crushed) { s.crushed = true; s.hull = 0; ev.push({ type: 'crushed', depth }); }
  // in and out of the water: wholly under (dive), up again (surfaced), out of it going up (breach), back into it (splash)
  const under = s.under ? wet > 0.95 : wet >= 0.999 && depth > S.H / 2 + 0.8, air = s.air ? wet < 0.03 : wet <= 0.001; // (under: its top 0.8 m down, and out again only once a twentieth of it is in the air: a crest washing over the deck is not a dive and a surfacing)
  if (under && !s.under) ev.push({ type: 'dive', depth });
  if (!under && s.under && !air) ev.push({ type: 'surfaced', vz: s.vz });
  // (a breach: most of the hull out of the water, still rising, a moment after it was wholly under; then the splash as it comes back down into it. A long hull climbing steeply clears
  //  the water nose first and its stern last, so "wholly out" is not the test)
  if (!s.out && wet < 0.4 && s.vz > 1.5 && s.t - s.lastUnder < 3) { s.out = true; s.wetMin = wet; s.peak = s.z; ev.push({ type: 'breach', vz: s.vz, speed: s.speed }); }
  if (!s.out && air) { s.out = true; s.wetMin = wet; s.peak = s.z; }
  if (s.out) {
    s.wetMin = Math.min(s.wetMin, wet); s.peak = Math.max(s.peak, s.z);
    if (s.vz < -1 && wet > s.wetMin + 0.08) { s.out = false; ev.push({ type: 'splash', vz: s.vz, speed: s.speed, height: s.peak }); }
  }
  if (under) s.lastUnder = s.t;
  s.under = under; s.air = air; s.wet = wet;
  s.crash = Math.max(0, (s.crash || 0) - dt);
}

/** The seabed under the hull: kept out of it (the floor's slope its normal), a knock when it comes down hard, a scrape along it; the altitude over it and the floor ahead (for the sonar). */
function seabed(s, env, dt, ev) {
  const S = s.spec, { f, r, u } = axesOf(s);
  const fl = (x, y) => env.floor(x, y);
  let worst = 0, at = null;
  for (const a of [0.45, 0, -0.45]) {
    const px = s.x + f[0] * a * S.L, py = s.y + f[1] * a * S.L, pz = s.z + f[2] * a * S.L - (S.H / 2) * Math.abs(u[2]) - Math.abs(r[2]) * S.B * 0.5;
    const pen = fl(px, py) - pz;
    if (pen > worst) { worst = pen; at = [px, py, a]; }
  }
  const under = fl(s.x, s.y);
  s.floor = under; s.alt = s.z - S.H / 2 - under;
  const hx = Math.cos(s.psi), hy = Math.sin(s.psi);
  s.ahead = Math.max(fl(s.x + hx * 25, s.y + hy * 25), fl(s.x + hx * 50, s.y + hy * 50)); // (the higher of the floor 25 and 50 m ahead: what it would hit)
  if (worst <= 0) return;
  // the floor's normal from its slope there
  const e = 1.5, nx = (fl(at[0] - e, at[1]) - fl(at[0] + e, at[1])) / (2 * e), ny = (fl(at[0], at[1] - e) - fl(at[0], at[1] + e)) / (2 * e);
  const nn = v3.norm([nx, ny, 1]);
  s.z += worst / Math.max(0.3, nn[2]);
  const vn = s.vx * nn[0] + s.vy * nn[1] + s.vz * nn[2];
  if (vn < 0) {
    const imp = -vn;
    s.vx -= 1.15 * vn * nn[0]; s.vy -= 1.15 * vn * nn[1]; s.vz -= 1.15 * vn * nn[2];
    if (imp > 1.2 && s.crash <= 0) { ev.push({ type: 'knock', impact: imp, kind: 'seabed' }); s.crash = 0.4; }
    if (imp > 3) s.hull = Math.max(0, s.hull - (imp - 3) * 0.04);
  }
  // the scrape: the sand and rock take speed along it
  const k = Math.exp(-dt * 1.6);
  s.vx *= k; s.vy *= k;
  if (at[2] > 0.2 && s.pitchRate < 0) s.pitchRate = 0, s.pitch += 0.02; // (the nose dug in: it rides up)
  s.alt = Math.max(0, s.alt);
}

/** The terminal speed (m/s) a hull reaches along an axis (0 along it, 2 up and down) under a steady force (N), in water. */
export const terminalSpeed = (S, axis, force) => Math.sqrt((2 * Math.abs(force)) / (RHO_W * S.cdA[axis]));
