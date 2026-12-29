// The Redline Burn (docs/redline/; the owner's spec, docs/TODO.md 2026-12-22): the main drive pushed past its limit to
// climb out of a gas giant's depths, and the deep air that makes it needed. Pure: no DOM. craft.js calls it from the
// flight step; src/ui/pilot/redline.js wires the keys, the HUD's data, the sounds and the rumble.
//
// The deep air. Down in a giant the main drive's exhaust pushes against the air's own pressure, so its thrust falls
// away with depth (thrustShare: a share of 1 at the cloud tops, a half near the drive's rated ambient pressure, little
// past it). Flight assist has always held a ship up against a world's gravity without showing it; while the drive can
// still do that and more, nothing changes (grip 1). Where what is left of the thrust can't hold the ship's weight any
// more, flight assist loses its grip and the ship sinks: deeper, the thrust falls further and the pressure climbs
// toward the hull's rating. That band, between where the drive stops holding and where the hull gives, is the danger
// zone the Redline Burn was made for: there it is the rescue (the escape margin, the autopilot cutting it once clear).
// Since 2026-12-29 (the owner, docs/DECISIONS.md) it can be lit at will anywhere in a giant's air, the same gate as the
// ship being in the giant's atmosphere (craft.js airStep): higher up, where the drive still holds, it is a fast climb
// out of the clouds for its price, and the pilot cuts it (or the heat, the fuel or leaving the air does). Outside a
// giant's air it can't be lit.
//
// The burn: the drive's chamber run far over pressure, every bit of thrust down the nose. Thrust k times the normal
// drive's (a light hull more, a heavy survey ship less), with a higher rated ambient pressure (BURN_BAR times), so it
// climbs where the normal drive sinks. It costs: fuel 8 to 15 times the main drive's rated draw, heat fast (the ship's
// holdS seconds from cool to the damage line), and past that line its parts take damage, faster the longer it is held;
// the depths' pressure works the hull and its seals the whole time. A cooldown follows. Whether it gets you out is the
// escape margin, from the same physics the flight runs (escapeMargin: a clean, perfectly steered burn simulated from
// here): green gets out clean, amber gets out at a cost, red does not. No dice anywhere: the uncertainty is the air's
// turbulence and the pilot's steering.
//
// Steering: the autopilot holds the escape vector with a limited authority; the air's turbulence (redline-air.js), a
// storm, a damaged thruster pulling to one side or a guidance failure can be more than it can hold, and the ship veers.
// The pilot steers against it (the stick adds its full authority to the autopilot's). Held off the vector past
// VEER_LIMIT for VEER_HOLD seconds, the ship tumbles like an unbalanced bottle rocket: cut the burn, counter-steer, and
// the spin dies away (the autopilot catches it once slow enough). Kept burning while tumbling, the frame's stress
// builds; with the heat over BREAK_HEAT too, it tears itself apart. The redline vent cuts the burn and dumps heat at
// a cost (the thrusters out for a few seconds, the coils and hull marked).
import { v3 } from './world3d.js';
import { thermoAt, weatherOf, overPressure, PA_PER_BAR } from './atmosphere.js';
import { roughAir } from './redline-air.js';

export const RL = {
  /** The main drive's rated draw flat out, a share of the tank a second: the yardstick for the burn's 8-15 times (normal flight's own draw isn't metered). */
  MAIN_DRAW: 0.0002,
  /** The ship's own cooling, a share of its heat a second (craft.js COOL: they must agree). */
  COOL: 0.03,
  /** The burn's rated ambient pressure, as a multiple of the normal drive's. */
  BURN_BAR: 2.2,
  /** Out of danger: the normal drive holds the ship with this share of its weight to spare, and the hull is within its rating. */
  HOVER_RESERVE: 0.1,
  /** The danger zone: the drive's spare thrust under this share of the ship's weight, or the pressure over ZONE_BAR of the hull's rating. */
  ZONE_RESERVE: 0.15, ZONE_BAR: 0.9,
  /** Heat: parts warn past HEAT_WARN, take damage past HEAT_DAMAGE. The burn's heat rate brings a ship from 0.2 to HEAT_DAMAGE in its holdS. */
  HEAT_WARN: 0.8, HEAT_DAMAGE: 0.92,
  /** The autopilot's turn toward the vector (stick units a radian off) and the most the stick and autopilot command together. */
  AP_GAIN: 2.2, STEER_MAX: 1.3,
  /** The turbulence's shove, stick units at turbulence 1, and its steady share (the shear's push one way). */
  TURB_K: 1.3, TURB_BIAS: 0.35,
  /** A damaged thruster's pull: stick units of yaw for the whole difference between the two, with the drive working. */
  PULL_K: 0.35,
  /** Off the vector more than VEER_LIMIT (rad) for VEER_HOLD seconds: the ship tumbles. */
  VEER_LIMIT: (55 * Math.PI) / 180, VEER_HOLD: 1.2, CLOSING: 0.05,
  /** The tumble (rad/s): how it starts, its most, how fast the burn spins it up, how it dies away burn off, counter-steering, the autopilot's catch (under AP_CATCH_W), recovered under RECOVER_W. */
  TUMBLE_START: 1.4, TUMBLE_MAX: 3.2, SPINUP: 0.7, DECAY: 0.35, COUNTER: 1.0, AP_CATCH: 0.5, AP_CATCH_W: 1.4, RECOVER_W: 0.3,
  /** Break-up: seconds of a full-speed tumble under the burn, heat over BREAK_HEAT, to tear the frame apart. */
  BREAK_S: 6, BREAK_HEAT: 0.9,
  /** The redline vent (the emergency vent before 2026-12-29): heat dumped, the thrusters out (s), the coils' and hull's cost. */
  VENT_HEAT: 0.35, VENT_S: 3, VENT_COILS: 0.08, VENT_HULL: 0.03,
  /** The cooldown after a burn: base seconds, more for each second burned, at most. */
  COOL_BASE: 8, COOL_PER_S: 0.5, COOL_MAX: 40,
  /** Seconds safe before the autopilot cuts a rescue burn (one lit in the danger zone) that has got you out. A burn lit at will isn't cut for being safe. */
  CLEAR_S: 2,
  /** Calm air (the gusts' intensity under CALM_TURB: about 0.25 is Mavis 1102's quiet air, 0.6 the shear at a deck's edge, 0.8 under the storm; guidance working, no thruster pulling): the veer allows CALM_VEER_LIMIT (rad) off the vector for CALM_VEER_HOLD seconds
   * before the tumble, easing to VEER_LIMIT and VEER_HOLD by ROUGH_TURB. A pilot leaning the burn in still air isn't flipped: it is the air's shove that overpowers the steering. */
  CALM_TURB: 0.3, ROUGH_TURB: 0.7, CALM_VEER_LIMIT: (80 * Math.PI) / 180, CALM_VEER_HOLD: 3.5,
  /** The pressure's slower work: the hull's fatigue from FATIGUE_FROM of its rating up (a share a second at the rating), the seals' wear from SEAL_FROM. */
  FATIGUE_FROM: 0.75, FATIGUE: 0.0015, SEAL_FROM: 0.6, SEAL_WEAR: 0.003,
  /** A leaking seal: heat in (a share a second) and hull wear (a share a second), each at a fully failed seal at the hull's rating. */
  LEAK_HEAT: 0.03, LEAK_HULL: 0.002,
};

/**
 * The ships whose drive takes a redline burn, and how: k (thrust, times the normal drive's), holdS (seconds from cool to
 * the damage line: the duration), fuelX (fuel, times the main drive's rated draw), ap (the autopilot's authority, stick
 * units), drive (the normal drive's rated ambient pressure, a share of the hull's rating), hot (which thruster runs a
 * little hotter: 1 or 2). The heavy survey ship gets a weaker, shorter burn than a light hull. The skiff and the rover
 * have no drive for it.
 */
export const SHIPS = {
  survey: { k: 2.4, holdS: 22, fuelX: 15, ap: 0.5, drive: 0.58, hot: 2 },
  linnet: { k: 3.0, holdS: 34, fuelX: 8, ap: 0.7, drive: 0.6, hot: 1 },
  kestrel: { k: 2.8, holdS: 28, fuelX: 12, ap: 0.75, drive: 0.55, hot: 2 },
  latchwing: { k: 2.5, holdS: 26, fuelX: 10, ap: 0.6, drive: 0.6, hot: 1 },
  courser: { k: 2.9, holdS: 30, fuelX: 9, ap: 0.65, drive: 0.6, hot: 2 },
};
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const PART_NAMES = { t1: 'THRUSTER 1', t2: 'THRUSTER 2', plant: 'POWER PLANT', coils: 'DRIVE COILS' };

/** A ship's burn: its SHIPS row and heatIn (its heat a second while burning), or null for a craft without one. */
export function burnSpec(c) {
  if (!c || c.kind !== 'ship') return null;
  const s = SHIPS[c.type || 'survey'] || SHIPS.survey;
  return { ...s, heatIn: RL.COOL + (RL.HEAT_DAMAGE - 0.2) / s.holdS };
}
/** The burn's state on a craft (made when first wanted; saved with it: plain data). */
export function rlState(c) {
  if (!c.redline || typeof c.redline !== 'object') c.redline = {};
  const r = c.redline;
  r.on = !!r.on; r.t = +r.t || 0; r.cool = +r.cool || 0; r.vent = +r.vent || 0; r.gfail = +r.gfail || 0; r.stress = +r.stress || 0; r.veerT = +r.veerT || 0;
  r.parts = { t1: 1, t2: 1, plant: 1, coils: 1, ...(r.parts || {}) };
  r.seals = r.seals == null ? 1 : clamp(+r.seals, 0, 1);
  if (r.tumble && !Array.isArray(r.tumble.w)) r.tumble = null;
  if (!Array.isArray(r.events)) r.events = [];
  if (!r.last || typeof r.last !== 'object') r.last = {};
  return r;
}
/** The hull's rated pressure (bar), as outfitted. */
export const ratedOf = (c) => c.ratedBar ?? (c.spec && c.spec.ratedBar) ?? 8;
/** The normal drive's rated ambient pressure (bar): where its thrust is half. */
export const driveBar = (c) => (burnSpec(c) || SHIPS.survey).drive * ratedOf(c);
/** The share of a drive's thrust left against the ambient pressure bar, for a drive rated for pd bar. */
export const thrustShare = (bar, pd) => 1 / (1 + (Math.max(0, bar) / Math.max(0.01, pd)) ** 4);
/** The engines' power (pips) on the top speed and thrust, as craft.js has it. */
const engK = (c) => 0.85 + 0.0375 * (c.pips || [4, 4, 4])[1];
/** The parts' health on the drive: { thr (the thrusters' mean), plant, coils, pull (port minus starboard) }. */
export function partsOf(c) {
  const p = (c.redline && c.redline.parts) || {};
  const t1 = p.t1 ?? 1, t2 = p.t2 ?? 1;
  return { t1, t2, thr: (t1 + t2) / 2, plant: p.plant ?? 1, coils: p.coils ?? 1, pull: t1 - t2 };
}
/** The normal drive's thrust (m/s²) in vacuum: the spec's, the engines' power, and what damage has left. */
export function normalAccel(c) {
  const P = partsOf(c);
  return (c.spec.accel || 0.045) * 1000 * engK(c) * (0.4 + 0.6 * P.thr) * (0.7 + 0.3 * P.plant);
}
/** The burn's thrust (m/s²) at bar: k times the normal drive's, at the burn's rated ambient pressure, less what damage has left. */
export function burnAccel(c, bar, parts = partsOf(c)) {
  const s = burnSpec(c);
  if (!s) return 0;
  return (c.spec.accel || 0.045) * 1000 * engK(c) * s.k * (0.4 + 0.6 * parts.coils) * (0.5 + 0.5 * parts.thr) * thrustShare(bar, driveBar(c) * RL.BURN_BAR);
}
/**
 * The deep air against the normal drive: { A (its vacuum thrust, m/s²), kN (the share left), deficit (m/s²: the
 * weight it can't hold; negative, what it has to spare), grip (0..1: flight assist's authority, 1 wherever the drive
 * holds as it always has), zone (in the danger zone), safe (out of it: holding with RL.HOVER_RESERVE to spare, the hull
 * within its rating) }. g: the world's gravity (m/s²).
 */
export function deepAir(c, bar, g) {
  const A = normalAccel(c), kN = thrustShare(bar, driveBar(c)), avail = A * kN, deficit = g - avail, rated = ratedOf(c);
  const grip = A > g ? clamp((avail - g) / (A - g), 0, 1) : kN;
  return { A, kN, deficit, grip, zone: deficit > -RL.ZONE_RESERVE * g || bar > RL.ZONE_BAR * rated, safe: deficit <= -RL.HOVER_RESERVE * g && bar <= rated };
}
/** How fast the pressure takes the hull past its rating (a share a second; over: atmosphere.js overPressure). craft.js uses this. */
export const hullPressureRate = (over) => (over > 0 ? 0.05 * over + 0.3 * over * over : 0);
/** The hull's fatigue under its rating (a share a second): from FATIGUE_FROM of it, rising to FATIGUE at it; twice under the burn's shaking. */
export const hullFatigueRate = (frac, burning = false) => (frac <= RL.FATIGUE_FROM ? 0 : RL.FATIGUE * Math.min(1, ((frac - RL.FATIGUE_FROM) / (1 - RL.FATIGUE_FROM)) ** 2) * (burning ? 2 : 1));
/** The seals' wear (a share a second): from SEAL_FROM of the rating, on up past it; two and a half times under the burn's shaking. */
export const sealWearRate = (frac, burning = false) => (frac <= RL.SEAL_FROM ? 0 : RL.SEAL_WEAR * ((frac - RL.SEAL_FROM) / (1 - RL.SEAL_FROM)) * (burning ? 2.5 : 1));
/** How much a worn seal leaks (0..1.5): its wear, by how hard the air presses (a share of the rating). */
export const leakOf = (seals, frac) => (1 - seals) * Math.min(1.5, Math.max(0, frac));
/** The cooldown after a burn of t seconds. */
export const cooldownFor = (t) => Math.min(RL.COOL_MAX, RL.COOL_BASE + RL.COOL_PER_S * t);
/** The burn's fuel a second (a share of the tank). */
export const burnDraw = (c) => { const s = burnSpec(c); return s ? RL.MAIN_DRAW * s.fuelX * ((c.spec && c.spec.fuelK) ?? 1) : 0; };

/**
 * The best direction to burn (in the giant's turning frame): straight up, leaned against any slip through the air
 * across it (so the thrust spends itself climbing, not carrying you along). p: position, v: velocity, wind: the air's
 * (km/s), all the frame's.
 */
export function escapeVector(p, v, wind = [0, 0, 0]) {
  const n = v3.norm(p), rel = v3.sub(v, wind), vh = v3.sub(rel, v3.mul(n, v3.dot(rel, n))), s = v3.len(vh) * 1000;
  return s > 1 ? v3.norm(v3.add(n, v3.mul(vh, -Math.min(0.35, s / 600) / v3.len(vh)))) : n;
}

/** Each part's temperature (heat, its share of the ship's): the hotter thruster runs a little hot, a thruster working a turn hotter, the coils under the burn. */
export function partTemps(c, heat, yawCmd = 0, burning = true) {
  const s = burnSpec(c) || SHIPS.survey, b = 0.025;
  return {
    t1: heat + (s.hot === 1 ? b : 0) + 0.06 * Math.max(0, yawCmd),
    t2: heat + (s.hot === 2 ? b : 0) + 0.06 * Math.max(0, -yawCmd),
    plant: heat,
    coils: heat + (burning ? 0.04 : 0),
  };
}
/** The damage a second to a part at temperature T, a burn t seconds in (holdS its duration): none under HEAT_DAMAGE; held past holdS, faster. */
export function partWear(T, t, holdS, part) {
  const hold = 1 + 3 * Math.max(0, t / holdS - 1) ** 2;
  return 0.02 * clamp((T - RL.HEAT_DAMAGE) / 0.1, 0, 2) * hold + (part === 'coils' ? 0.006 * Math.max(0, t / holdS - 1) : 0);
}

/**
 * The escape margin: a clean burn, perfectly steered up the escape vector, simulated from where the craft is (the same
 * thrust, gravity, drag, pressure, heat, part wear, seal leak and fuel the flight runs; dt 0.5 s, at most 240 s).
 * { ok, t (s to safety), hull, heat (the peak), fuel, coils, damaged (a part was marked), why ('hull', 'fuel', 'coils',
 * 'weak': the burn can't climb here, the point of no return; 'time'), level ('green' | 'amber' | 'red') }. body: the
 * giant; mt: the mission's clock (the climb's air is a column of heights at the place, which the clock doesn't change: kept for the callers).
 */
export function escapeMargin(c, body, mt = 0) {
  const s = burnSpec(c);
  if (!s || !body) return null;
  const R = body.R, g = body.g || 24, n = v3.norm(c.p), W = weatherOf(body), rated = ratedOf(c);
  const beta = (c.spec && c.spec.ballistic) || 1500, rl = c.redline || {}, draw = burnDraw(c);
  let h = v3.len(c.p) - R, vu = v3.dot(c.v || [0, 0, 0], n) * 1000, heat = c.heat || 0, hull = c.hull ?? 1, fuel = c.fuel ?? 1, t0 = rl.on ? rl.t : 0, peak = heat;
  const parts = { ...partsOf(c) }, seals = rl.seals ?? 1;
  // (the craft as deepAir reads it, with the climb's own parts: made once, not the whole craft copied at each step; the air a column at this
  // place, atmosphere.js thermoAt, sampleAir's pressure and density without the winds and storms the climb doesn't read: the same numbers)
  const cx = { kind: c.kind, type: c.type, spec: c.spec, pips: c.pips, ratedBar: c.ratedBar, redline: { parts } };
  // (first the swing onto the vector, at the autopilot's turn rate: the thrust's share up is the cosine of what's left of it)
  const e0 = escapeVector(c.p, c.v || [0, 0, 0]), th0 = c.f ? Math.acos(clamp(v3.dot(c.f, e0), -1, 1)) : 0, wTurn = Math.max(0.05, s.ap * Math.max(...((c.spec && c.spec.rates) || [0.75, 0.4]).slice(0, 2)));
  let damaged = false;
  const dt = 0.5;
  for (let t = 0; t <= 240; t += dt) {
    const a = thermoAt(W, g, h), bar = a.pressurePa / PA_PER_BAR, frac = bar / rated;
    const D = deepAir(cx, bar, g);
    if (D.safe) return grade({ ok: true, t, hull, heat: peak, fuel, coils: parts.coils, damaged });
    const Arl = burnAccel(c, bar, { ...parts, thr: (parts.t1 + parts.t2) / 2 }) * Math.cos(Math.max(0, th0 - wTurn * t)), net = Arl - g;
    if (net <= 0 && vu <= 0 && wTurn * t >= th0) return grade({ ok: false, t, hull, heat: peak, fuel, coils: parts.coils, damaged, why: 'weak' });
    vu += (net - (a.density * vu * Math.abs(vu)) / (2 * beta)) * dt;
    h += (vu * dt) / 1000;
    const leak = leakOf(seals, frac);
    heat = Math.min(1.2, heat + (s.heatIn + RL.LEAK_HEAT * leak - RL.COOL) * dt); peak = Math.max(peak, heat);
    const T = partTemps(c, heat, 0, true), tb = t0 + t;
    for (const k of ['t1', 't2', 'plant', 'coils']) { const w = partWear(T[k], tb, s.holdS, k) * dt; if (w > 0) { parts[k] = Math.max(0, parts[k] - w); damaged = true; } }
    hull -= (hullPressureRate(overPressure(a.pressurePa, rated)) + hullFatigueRate(frac, true) + RL.LEAK_HULL * leak + (heat >= 1 ? 0.02 : 0)) * dt;
    fuel -= draw * dt;
    if (hull <= 0) return grade({ ok: false, t, hull: 0, heat: peak, fuel, coils: parts.coils, damaged, why: 'hull' });
    if (fuel <= 0) return grade({ ok: false, t, hull, heat: peak, fuel: 0, coils: parts.coils, damaged, why: 'fuel' });
    if (parts.coils <= 0.02) return grade({ ok: false, t, hull, heat: peak, fuel, coils: 0, damaged, why: 'coils' });
  }
  return grade({ ok: false, t: 240, hull, heat: peak, fuel, coils: parts.coils, damaged, why: 'time' });
}
function grade(m) {
  m.level = !m.ok ? 'red' : m.hull < 0.25 || m.damaged || m.heat > RL.HEAT_DAMAGE ? 'amber' : 'green';
  return m;
}

/**
 * The deep air and the burn on the craft's motion this step, for craft.js's normal flight (after redlineTick): null away
 * from a giant's danger; else { burn (the burn's change of velocity, km/s: thrust down the nose and the weight; flight
 * assist off), grip (flight assist's authority), sink (m/s²: the weight the drive can't hold, down) }. While venting the
 * thrusters are out: no grip, all the weight.
 */
export function redlineAccel(c, dt) {
  const r = c.redline, x = r && r.ctx;
  if (!x) return null;
  const n = v3.norm(c.p);
  if (r.vent > 0) return { burn: null, grip: 0, sink: x.g };
  if (r.on) return { burn: v3.mul(v3.sub(v3.mul(c.f, burnAccel(c, x.bar)), v3.mul(n, x.g)), dt / 1000), grip: 0, sink: 0 };
  const D = deepAir(c, x.bar, x.g);
  return D.grip >= 1 && D.deficit <= 0 ? null : { burn: null, grip: D.grip, sink: Math.max(0, D.deficit) };
}

/**
 * The stick, as the burn changes it (craft.js, before the turn, in normal flight): a damaged thruster pulling to its side
 * whenever the drive works; burning, the autopilot's turn toward the escape vector (its authority, none with guidance
 * failed) added to the pilot's, and the air's shove on top; tumbling, the spin, whatever the stick says (the tumble's
 * own step reads the stick for the counter-steer).
 */
export function redlineSteer(c, input) {
  const r = c.redline;
  if (!r) return input;
  const S = c.spec, P = partsOf(c), load = r.on ? 1 : Math.max(0, c.throttle || 0);
  if (r.tumble) { const w = r.tumble.w; return { ...input, pitch: w[0] / S.rates[0], yaw: w[1] / S.rates[1], roll: w[2] / S.rates[2] }; }
  let pitch = input.pitch || 0, yaw = (input.yaw || 0) + RL.PULL_K * P.pull * load;
  if (r.on && r.ctx && r.ctx.e) {
    const s = burnSpec(c), e = r.ctx.e, ef = v3.dot(e, c.f), er = v3.dot(e, c.r), eu = v3.dot(e, c.u);
    const G = r.gfail > 0 ? 0 : s.ap * (0.5 + 0.5 * P.plant);
    const apP = clamp(Math.atan2(eu, ef) * RL.AP_GAIN, -G, G), apY = clamp(Math.atan2(er, ef) * RL.AP_GAIN, -G, G);
    r.ap = [apP, apY];
    const d = r.dist || [0, 0];
    pitch = clamp(pitch + apP, -RL.STEER_MAX, RL.STEER_MAX) + d[0];
    yaw = clamp(yaw + apY, -RL.STEER_MAX, RL.STEER_MAX) + d[1];
    r.yawCmd = clamp(yaw, -1, 1);
  } else { r.ap = null; r.yawCmd = 0; }
  return { ...input, pitch, yaw };
}

/** A warning said at most every `every` seconds (by key). */
function nag(r, t, key, every, f) { if (!(r.last[key] > t - every)) { r.last[key] = t; f(); } }

/**
 * The burn's step (craft.js, normal flight, before the thrust): the pilot's request (c.rlAsk: 'toggle' or 'abort', set by
 * the keys), the clocks (cooldown, vent, guidance), the heat, the fuel, the parts' temperatures and wear and what's said
 * of them, the air's shove, the veer and the tumble, the frame's stress and the break-up, the cut once you're clear.
 * input: the pilot's own stick (for the counter-steer). say(c, text, secs): the craft's line. scene: for its clock.
 * Leaves sound cues in c.redline.events ('ignite', 'cut', 'vent', 'tumble', 'recover', 'groan', 'fail', 'breakup', 'clear').
 */
export function redlineTick(scene, c, input, dt, say) {
  const s = burnSpec(c);
  if (!s) { if (c.rlAsk) { say(c, 'No redline burn: this craft\'s drive can\'t take it', 2.5); c.rlAsk = null; } return; }
  if (!c.redline && !c.rlAsk) return; // (nothing to do for a ship that has never been deep or asked: its state is made when first wanted)
  const r = rlState(c), t = scene.t || 0, x = r.ctx && r.ctx.t > t - 0.5 ? r.ctx : null, ask = c.rlAsk;
  c.rlAsk = null;
  r.cool = Math.max(0, r.cool - dt); r.vent = Math.max(0, r.vent - dt); r.gfail = Math.max(0, r.gfail - dt);
  if (!x) r.ctx = null;
  const end = (why, line, secs = 3) => { r.on = false; r.cool = Math.max(r.cool, cooldownFor(r.t)); r.dist = [0, 0]; r.events.push(why === 'clear' ? 'clear' : 'cut'); if (line) say(c, line, secs); };
  if (ask === 'toggle') {
    if (r.on) end('cut', `Redline burn cut after ${Math.round(r.t)} s. Cooling down: ${Math.ceil(r.cool || cooldownFor(r.t))} s`);
    else if (r.vent > 0) say(c, 'The drive is venting: wait for the thrusters', 2);
    else if (r.cool > 0) say(c, `Redline cooling: ${Math.ceil(r.cool)} s`, 2);
    else if (!x) say(c, 'No redline burn here: only inside a gas giant\'s air', 3); // (at will anywhere in a giant's air since 2026-12-29: the owner)
    else if (c.gear) say(c, 'Raise the landing gear first (L)', 2);
    else if (c.fuel !== undefined && c.fuel < 0.01) say(c, 'Not enough fuel for a redline burn', 2.5);
    else if (partsOf(c).coils <= 0.05) say(c, 'The drive coils have failed: no redline burn', 3);
    else {
      // (lit in the danger zone, it is the rescue: the autopilot cuts it once clear; lit at will higher up, the pilot cuts it)
      r.on = true; r.t = 0; r.veerT = 0; r.clearT = 0; r.rescue = !!x.zone; r.events.push('ignite');
      say(c, r.rescue ? 'REDLINE BURN: hold the escape vector' : 'REDLINE BURN: full climb. Cut it before the heat reaches the red line', 3);
    }
  } else if (ask === 'abort') {
    if (r.on || r.tumble || (c.heat || 0) > 0.5) {
      const was = r.on;
      r.on = false; r.dist = [0, 0];
      c.heat = Math.max(0, (c.heat || 0) - RL.VENT_HEAT); r.vent = RL.VENT_S;
      r.parts.coils = Math.max(0, r.parts.coils - RL.VENT_COILS);
      if (c.hull !== undefined) c.hull = Math.max(0.001, c.hull - RL.VENT_HULL);
      if (was) r.cool = Math.max(r.cool, cooldownFor(r.t));
      r.events.push('vent');
      say(c, `REDLINE VENT: ${was ? 'burn cut, ' : ''}heat dumped. Thrusters back in ${RL.VENT_S} s`, 3);
    } else say(c, 'Nothing to vent: the redline vent is for a burn running or a hot drive', 2);
  }
  if (r.on && c.mode !== 'normal') end('cut', null);
  if (r.on && !x) end('clear', r.rescue === false ? 'Out of the giant\'s air: redline burn cut' : 'Out of the deep air: redline burn cut', 3);
  if (r.on) {
    r.t += dt;
    c.heat = Math.min(1.2, (c.heat || 0) + s.heatIn * dt);
    if (c.fuel !== undefined) { c.fuel = Math.max(0, c.fuel - burnDraw(c) * dt); if (c.fuel <= 0) end('fuel', 'Fuel exhausted: the redline burn dies', 3); }
  }
  if (r.on) {
    // the parts: hot, then damaged, said by name so the pilot can back off
    const T = partTemps(c, c.heat, r.yawCmd || 0, true);
    for (const k of ['t2', 't1', 'coils', 'plant']) {
      const was = r.parts[k], w = partWear(T[k], r.t, s.holdS, k) * dt;
      if (w > 0) r.parts[k] = Math.max(0, was - w);
      const now = r.parts[k], nm = PART_NAMES[k];
      if (now <= 0.05 && was > 0.05) { r.events.push('fail'); say(c, `${nm} FAILED`, 3); }
      else if (now < 0.5 && was >= 0.5) { r.events.push('fail'); say(c, k === 't1' ? `${nm} DAMAGED: PULLING TO PORT` : k === 't2' ? `${nm} DAMAGED: PULLING TO STARBOARD` : `${nm} DAMAGED`, 3); }
      else if (T[k] > RL.HEAT_WARN && k !== 'plant') nag(r, t, `hot:${k}`, 4, () => say(c, `${nm} OVERHEATING${T[k] > RL.HEAT_DAMAGE ? ': BACK OFF' : ''}`, 2));
    }
    if (r.parts.coils <= 0.02) end('fail', 'Drive coils gone: the burn dies', 3);
  }
  // guidance: the heat at its limit, or the plant failing, and the autopilot can't hold anything
  if ((r.on && c.heat > 0.98) || partsOf(c).plant < 0.4) { if (r.gfail <= 0) { r.events.push('fail'); say(c, 'GUIDANCE FAILURE: STEER BY HAND', 2.5); } r.gfail = Math.max(r.gfail, 3); }
  // the air's shove on a burning ship, deterministic in time: a wandering push and a steady one, as rough as the air is
  if (r.on && x) {
    const tb = x.turb, ph = (c.seedPh ?? 0);
    const np = 0.6 * Math.sin(1.3 * t + ph) + 0.4 * Math.sin(0.47 * t + 2.1 + ph), ny = 0.6 * Math.sin(0.9 * t + 4.2 + ph) + 0.4 * Math.sin(0.31 * t + 0.7 + ph);
    r.dist = [tb * RL.TURB_K * np, tb * RL.TURB_K * ny + tb * RL.TURB_BIAS * Math.sign(Math.sin(0.05 * t + ph) || 1)];
    c.shake = Math.max(c.shake || 0, 0.18 + 0.22 * tb + 0.25 * Math.min(1, r.t / s.holdS));
  } else if (!r.on) r.dist = [0, 0];
  // off the vector: the veer, then the tumble
  if (r.on && x && x.e) {
    const th = Math.acos(clamp(v3.dot(c.f, x.e), -1, 1)), closing = dt > 0 && r.th != null ? (r.th - th) / dt : 0;
    r.th = th;
    // (swinging round onto the vector, as at the light, is no veer: only off it and not closing on it)
    const V = veerLimits(c, r, x);
    r.veerT = th > V.limit && closing < RL.CLOSING ? r.veerT + dt : Math.max(0, r.veerT - 2 * dt);
    if (!r.tumble && r.veerT > V.hold) {
      const rot = c.rot || [0, 0, 0], m = Math.hypot(rot[0], rot[1]) || 1, d = r.dist || [0, 0];
      const dir = m > 0.05 ? [rot[0] / m, rot[1] / m] : [Math.sign(d[0]) || 1, Math.sign(d[1]) || 0];
      r.tumble = { w: [dir[0] * RL.TUMBLE_START, dir[1] * RL.TUMBLE_START, 0.6 * (Math.sign(dir[1]) || 1)], t: 0 };
      r.events.push('tumble');
      say(c, 'LOST CONTROL: TUMBLING. Cut the burn and counter-steer', 4);
    }
    // clear of the depths: the autopilot cuts a rescue burn (one lit at will burns on until the pilot cuts it)
    r.clearT = x.safe && r.rescue !== false ? (r.clearT || 0) + dt : 0;
    if (r.clearT >= RL.CLEAR_S && !r.tumble) end('clear', `Clear of the depths: burn cut after ${Math.round(r.t)} s. Cooling down`, 4);
  } else r.th = 0;
  if (r.tumble) tumbleStep(c, r, s, input, dt, say);
  else r.stress = Math.max(0, r.stress - 0.05 * dt);
}

/**
 * How far off the escape vector a burn may run, and for how long, before it tumbles: { limit (rad), hold (s) }. In rough
 * air, with guidance failed or a thruster pulling, VEER_LIMIT for VEER_HOLD (the air's shove or the pull overpowers the
 * steering); in calm air with guidance working, the wider CALM_VEER_LIMIT for CALM_VEER_HOLD, easing between.
 */
export function veerLimits(c, r = c.redline || {}, x = r.ctx) {
  const pull = Math.abs(partsOf(c).pull), rough = (r.gfail || 0) > 0 || pull > 0.25 ? 1 : clamp((((x && x.turb) || 0) - RL.CALM_TURB) / (RL.ROUGH_TURB - RL.CALM_TURB), 0, 1);
  return { limit: RL.CALM_VEER_LIMIT * (1 - rough) + RL.VEER_LIMIT * rough, hold: RL.CALM_VEER_HOLD * (1 - rough) + RL.VEER_HOLD * rough, rough }; // (exactly the rough values at 1)
}

/** The tumble's step: spun up under the burn, dying away without it, faster counter-steered, caught by the autopilot once slow; the frame's stress, and the break-up. */
function tumbleStep(c, r, s, input, dt, say) {
  const T = r.tumble, w = T.w, S = c.spec, rates = S.rates;
  T.t += dt;
  let mag = Math.hypot(...w);
  const dir = mag > 1e-6 ? w.map((x) => x / mag) : [1, 0, 0];
  if (r.on) mag = Math.min(RL.TUMBLE_MAX, mag + RL.SPINUP * dt);
  else mag -= RL.DECAY * dt;
  // counter-steering: the stick against the spin (in its own rates), as far as it's pushed
  const st = [(input.pitch || 0) * rates[0], (input.yaw || 0) * rates[1], (input.roll || 0) * rates[2]], sl = Math.hypot(...st);
  if (sl > 0.05) { const against = Math.max(0, -(st[0] * dir[0] + st[1] * dir[1] + st[2] * dir[2]) / sl); mag -= RL.COUNTER * against * Math.min(1, Math.hypot(input.pitch || 0, input.yaw || 0, input.roll || 0)) * dt; }
  if (!r.on && r.gfail <= 0 && mag < RL.AP_CATCH_W) mag -= RL.AP_CATCH * dt;
  // the bottle rocket's wobble: the spin's axis wanders while the burn drives it
  const wob = r.on ? 0.35 * dt : 0;
  const d2 = [dir[0] + wob * dir[1], dir[1] - wob * dir[0], dir[2]], dl = Math.hypot(...d2) || 1;
  T.w = d2.map((x) => (x / dl) * Math.max(0, mag));
  if (r.on) {
    r.stress += (dt * (mag / RL.TUMBLE_MAX) * ((c.heat || 0) > RL.BREAK_HEAT ? 1 : 0.3)) / RL.BREAK_S;
    if (r.stress >= 1) {
      if ((c.heat || 0) >= RL.BREAK_HEAT) {
        if (c.hull !== undefined) c.hull = 0;
        r.broke = true; r.on = false; r.tumble = null; r.events.push('breakup');
        say(c, 'STRUCTURAL FAILURE: the ship tore itself apart', 5);
        return;
      }
      if (c.hull !== undefined) c.hull = Math.max(0.001, c.hull - 0.12);
      r.stress = 0.6; r.events.push('groan');
      say(c, `Frame overstressed: hull ${Math.round((c.hull ?? 1) * 100)}%. Cut the burn`, 3);
    }
  } else r.stress = Math.max(0, r.stress - 0.03 * dt);
  if (mag < RL.RECOVER_W) { c.rot = T.w.slice(); r.tumble = null; r.veerT = 0; r.events.push('recover'); say(c, 'Control back: the spin is out', 3); }
}

/**
 * The deep air's work on the craft and what the burn needs to know of where it is (craft.js's airStep, a giant's air
 * a: atmosphere.js airAt, body the giant): the hull's fatigue and the seals' wear and leak under the pressure, the
 * danger zone, the escape vector, and the escape margin (worked out four times a second while it matters). Leaves
 * c.redline.ctx for the next step's tick, steer and thrust. Only for a craft with a burn (the ship); the skiff and the
 * rover feel the pressure as they always have.
 */
export function redlineAir(scene, c, a, body, dt, say) {
  if (!burnSpec(c)) return;
  const r = rlState(c), t = scene.t || 0, bar = a.pressurePa / PA_PER_BAR, rated = ratedOf(c), frac = bar / rated, g = body.g || 24;
  const D = deepAir(c, bar, g), on = r.on;
  // the pressure's slow work (the hull past its rating is craft.js's own): fatigue under it, the seals, what leaks through them
  if (c.hull !== undefined && dt > 0) {
    const leak = leakOf(r.seals, frac);
    r.seals = Math.max(0, r.seals - sealWearRate(frac, on) * dt);
    c.hull = Math.max(0, c.hull - (hullFatigueRate(Math.min(frac, 1), on) + RL.LEAK_HULL * leak) * dt);
    if (leak > 0.01) c.heat = Math.min(1.2, (c.heat || 0) + RL.LEAK_HEAT * leak * dt);
    if (r.seals < 0.8) nag(r, t, 'seals', 12, () => say(c, `HULL SEALS ${Math.round(r.seals * 100)}%: LEAKING`, 2.5));
    if (frac > RL.FATIGUE_FROM && frac <= 1) nag(r, t, 'creak', 9, () => r.events.push('creak'));
  }
  const rough = roughAir(body, c.p, scene.mt || 0, a);
  const e = escapeVector(c.p, c.v, a.wind);
  const wasZone = r.ctx && r.ctx.zone;
  r.ctx = { t, body: body.id, bar, rated, g, zone: D.zone, safe: D.safe, deficit: D.deficit, grip: D.grip, kN: D.kN, turb: rough ? rough.turb : 0, e };
  if (D.zone && !wasZone && !on) nag(r, t, 'zone', 20, () => say(c, D.deficit > 0 ? 'The drive can\'t hold you up here: you\'re sinking. Redline burn ready to climb out' : 'Deep: the drive is losing its grip. Redline burn ready to climb out', 4));
  if ((D.zone || on) && !(r.mAt > t - 0.25)) { r.mAt = t; r.margin = escapeMargin(c, body, scene.mt || 0); }
  if (!D.zone && !on) r.margin = null;
}

/**
 * What the HUD shows of the burn (null when nothing): { on, t, holdS, heat, cool, vent, zone, margin, e (the escape
 * vector, the craft's frame), th (rad off it), tumble (its spin, rad/s), gfail, stress, parts, seals, sinking (m/s²),
 * warnings [[text, 'red' | 'amber']] }.
 */
export function redlineView(c, t = 0) {
  const s = burnSpec(c), r = c && c.redline;
  if (!s || !r) return null;
  const x = r.ctx && r.ctx.t > t - 0.5 ? r.ctx : null, P = partsOf(c);
  const show = r.on || r.tumble || r.cool > 0 || r.vent > 0 || (x && x.zone); // (lit at will, it shows while it burns and cools; idle out of danger, nothing)
  if (!show) return null;
  const W = [];
  if (r.tumble) W.push(['TUMBLING: CUT THE BURN, COUNTER-STEER', 'red']);
  if (r.gfail > 0) W.push(['GUIDANCE FAILURE: STEER BY HAND', 'red']);
  if (r.on && !r.tumble && r.th > 0.35) W.push([r.th > RL.VEER_LIMIT ? 'VEERING: STEER TO THE VECTOR NOW' : 'VEERING: STEER TO THE VECTOR', r.th > RL.VEER_LIMIT ? 'red' : 'amber']);
  if (r.on) { const T = partTemps(c, c.heat || 0, r.yawCmd || 0, true); for (const k of ['t2', 't1', 'coils']) if (T[k] > RL.HEAT_WARN) W.push([`${PART_NAMES[k]} OVERHEATING`, T[k] > RL.HEAT_DAMAGE ? 'red' : 'amber']); }
  for (const k of ['t1', 't2', 'coils', 'plant']) { const h = r.parts[k] ?? 1; if (h < 0.6) W.push([h <= 0.05 ? `${PART_NAMES[k]} FAILED` : `${PART_NAMES[k]} ${Math.round(h * 100)}%${k === 't1' ? ': PULLS TO PORT' : k === 't2' ? ': PULLS TO STARBOARD' : ''}`, h < 0.3 ? 'red' : 'amber']); }
  if (r.seals < 0.8) W.push([`HULL SEALS ${Math.round(r.seals * 100)}%: LEAKING`, r.seals < 0.5 ? 'red' : 'amber']);
  if (r.stress > 0.3) W.push([`FRAME STRESS ${Math.round(r.stress * 100)}%`, r.stress > 0.6 ? 'red' : 'amber']);
  if (x && x.deficit > 0 && !r.on) W.push([`SINKING: THE DRIVE ${Math.round(x.deficit * 10) / 10} M/S2 SHORT`, 'amber']);
  const zone = !!(x && x.zone), rescue = r.on ? r.rescue !== false : zone;
  return { on: r.on, t: r.t, holdS: s.holdS, heat: c.heat || 0, cool: r.cool, vent: r.vent, zone, rescue, optional: !rescue && !r.tumble, ttd: timeToDamage(c), climb: c.p && c.v ? v3.dot(c.v, v3.norm(c.p)) * 1000 : 0, verdict: verdictOf(r.margin, !rescue), safe: !!(x && x.safe), margin: r.margin || null, e: x ? x.e : null, th: r.th || 0, tumble: r.tumble ? Math.hypot(...r.tumble.w) : 0, gfail: r.gfail, stress: r.stress, parts: P, seals: r.seals, sinking: x ? Math.max(0, x.deficit) : 0, push: r.dist || [0, 0], ap: r.ap || null, warnings: W.slice(0, 5) };
}

/**
 * Seconds until the burn starts marking parts (the hottest part, the coils under the burn, past HEAT_DAMAGE): burning,
 * from now; not burning, if it were lit now. 0 once past it; Infinity for a craft without a burn.
 */
export function timeToDamage(c) {
  const s = burnSpec(c);
  if (!s) return Infinity;
  const T = partTemps(c, c.heat || 0, 0, true), hot = Math.max(T.t1, T.t2, T.coils), rate = s.heatIn - RL.COOL;
  return hot >= RL.HEAT_DAMAGE ? 0 : rate > 0 ? (RL.HEAT_DAMAGE - hot) / rate : Infinity;
}
/** The escape verdict in plain words, from the margin: 'CLEAR' (green), 'COSTLY' (amber), 'WON\'T MAKE IT' (red); out of danger (optional), 'CLEAR'; null while not worked out. */
export function verdictOf(m, optional = false) {
  if (optional && (!m || m.ok)) return 'CLEAR';
  if (!m) return null;
  return { green: 'CLEAR', amber: 'COSTLY', red: 'WON\'T MAKE IT' }[m.level] || null;
}

/** What mending the burn's damage costs at a port (credits): the parts and the seals, at `perShare` a whole part. */
export function redlineRepairCost(c, perShare = 2400) {
  const r = c && c.redline;
  if (!r || !r.parts) return 0;
  const lost = ['t1', 't2', 'plant', 'coils'].reduce((a, k) => a + (1 - (r.parts[k] ?? 1)), 0) + (1 - (r.seals ?? 1));
  return Math.round(lost * perShare);
}
/** Mended at a port, or a new ship (the insurer's, a tow's patch-up): the parts and seals whole, the burn's clocks and the tumble cleared. */
export function redlineReset(c) {
  if (!c || !c.redline) return;
  c.redline = { parts: { t1: 1, t2: 1, plant: 1, coils: 1 }, seals: 1, events: [], last: {} };
}
