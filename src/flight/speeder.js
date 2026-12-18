// The surface-skimming speeder's handling: a hover craft a meter or two over the ground, quick and a little loose.
// Pure: no DOM, no world. It lives in a flat local frame laid over a stretch of a world's ground (x east, y north,
// meters; heading psi counter-clockwise from east; z the height over the world's sphere in meters), and is handed
// the ground as a function (env.ground(x, y) -> meters) so the same step runs on any world and in the tests.
//
// What makes it feel the way it does (every number is in SPEEDER, and tunable):
//  - thrust against a quadratic drag, so it pulls hard from a standstill and settles at its top speed (150 m/s; 200+
//    on boost): v(t) = top * tanh(t * thrust / top), about 7 s to 130 m/s;
//  - grip: sideways speed bleeds off at a rate (strong, so it turns where it points; drifting, so it slides), and the
//    turn rate falls with speed so the lateral pull stays under what the hover pads can hold;
//  - the hover: a spring and a damper on the height over the ground sampled under it and ahead (two lookaheads,
//    longer the faster it goes), so it rises over a crest before it gets there; banked into turns, pitched on slopes;
//  - the boost: a meter that drains while it burns and recharges after a pause, plus a small mini-boost for a drift
//    held long enough and let go;
//  - knocks: a rock, a building or a rising wall of ground bounces it off and costs speed and hull; a hard crash
//    sets a timer and the race puts it back at the last checkpoint. The hull is never fatal.
//  - craft: every number below is the placeholder's; a craft scales them (HANDLING, one row each: top speed, pull, boost, turn, grip, drift,
//    hover stiffness, mass, bank), so each has a character of its own. The speeder keeps its resolved numbers in s.P.
//  - water (env.water, a race on the sea: src/flight/watertrack.js): the surface under it is the swell's height at the moment (env.waterH(x, y, t) at t = env.t0 + the speeder's own
//    clock, so it follows the waves at any frame rate), the grip is lower and the slide longer, the water drags a little, there is no rough ground, the pads press down less (so
//    a big swell throws it a little into the air, and it lands in a splash), and the swell's rhythm is kept in s.slapT for the haptics.
// Steps are fixed (1/120 s) with the leftover carried, so the same input gives the same result at any frame rate.

/** Handling. Speeds m/s, accelerations m/s^2, rates 1/s, lengths m. */
export const SPEEDER = {
  top: 150, // top speed without the boost
  thrust: 30, // forward pull at full throttle; the drag is thrust / top^2 * v^2
  boostThrust: 62, // the pull on boost (a terminal speed of top * sqrt(62 / 30) = 215 m/s)
  brake: 62, // the air brake at full
  reverse: 14, // the most it backs up
  turn: 1.9, // rad/s of turn at a crawl
  latMax: 72, // the most sideways pull the pads hold, m/s^2: it limits the turn rate at speed (turn <= latMax / v)
  grip: 5.5, // how fast sideways speed dies out, 1/s
  driftGrip: 0.9, // the same, drifting
  driftTurn: 1.5, // the turn rate drifting multiplies by
  driftBleed: 0.05, // the speed a drift costs, a share a second
  miniBoost: { min: 0.8, thrust: 22, time: 0.9, meter: 0.12 }, // a drift held at least this long (s) pays this much pull for this long, and a bit of meter
  hover: 1.6, // the height it floats at, over the ground under it (a Blender-made craft says its own: its landmarks' hover clearance, set on the speeder as s.hover)
  hoverK: 260, hoverC: 26, // the spring and the damper
  upMax: 42, // the most its pads push up, m/s^2 (over gravity's share)
  look: [0.17, 0.42], // how far ahead (s of travel) the two height samples are taken
  lookMax: [30, 75], // ...and the most meters
  boostUse: 0.3, boostRecharge: 0.1, boostDelay: 1.1, // the meter: a share a second burned, recharged, and the wait before it recharges
  radius: 1.9, // for knocks (a Blender-made craft: the circle of its collision boxes' footprint, set on the speeder as s.radius)
  restitution: 0.45, knockLoss: 0.32, // what a knock gives back, and the speed it costs besides
  crashSpeed: 62, // a knock this hard (m/s into the thing) is a crash: respawn
  crashTime: 1.9,
  steerRate: 10, // how fast the steering eases to the stick, 1/s
  air: { reach: 3.2, control: 0.3, grip: 0.15, drag: 0.25, land: 26, absorb: 0.35, loss: 0.004, railH: 1.6, railIn: 0.9, fallBelow: 4, hazardBelow: 6 }, // in the air (over a built track's gaps): the height over the surface it takes to be airborne, how much of the steering is left, of the grip, of the drag, the landing speed (m/s into the surface) that crashes it, the share of a landing the pads soak up, the speed a landing costs per m/s, the rails' height and how far in from the edge they are, how far under the deck it must be to have fallen, under the ground a hazard has lowered
  mass: 1, // for how a bump or a knock moves it (the placeholder's is 1)
  bank: 1, // how far it leans into a turn (a share of the usual)
  crashHull: 1, // the share of a knock's damage the hull takes
  step: 1 / 120,
};

/**
 * What each craft changes of SPEEDER: multipliers (1 or absent: the placeholder's). The characters, by the look and the size:
 *  - placeholder: the all-rounder, middle in everything.
 *  - hover-racer (twin hull, 10.9 m, six thrusters): the highest top speed and the strongest boost, heavy, a wide turn, steady at speed, grips on the straights.
 *  - hover-saucer (a disc, 10.7 m, four thrusters): grippy and balanced, a drift that holds and pays well, medium speed, sturdy in a knock.
 *  - the four newer ones (talon, outrigger, eleven, pill) are described by their rows below.
 *  - hover-sphere (a 3.8 m ball, nine thrusters, light): the quickest to pick up speed and the sharpest to turn, the lowest top speed, pushed about by a knock, a twitchy drift.
 * They are tuned so no craft is more than a few percent quicker round a lap (tests: vehicles-race); the AI's line and braking take them from s.P.
 */
export const HANDLING = {
  placeholder: {},
  'hover-racer': { top: 1.03, thrust: 0.9, boostThrust: 1.14, boostUse: 1.0, boostRecharge: 0.9, boostDelay: 1.1, turn: 0.76, latMax: 0.96, grip: 1.12, driftGrip: 1.0, driftTurn: 0.9, miniTime: 1.1, hoverK: 1.2, hoverC: 1.25, mass: 1.7, restitution: 0.75, knockLoss: 0.8, bank: 0.7, steerRate: 0.75, brake: 0.9, crashSpeed: 1.1, crashHull: 0.85 },
  'hover-saucer': { top: 1.0, thrust: 1.0, boostThrust: 1.12, boostUse: 0.95, boostRecharge: 1.05, boostDelay: 0.95, turn: 1.02, latMax: 1.08, grip: 1.2, driftGrip: 0.95, driftTurn: 1.12, driftBleed: 0.7, miniTime: 0.75, miniThrust: 1.2, hoverK: 1.0, hoverC: 1.0, mass: 1.35, restitution: 0.6, knockLoss: 0.65, bank: 1.0, steerRate: 1.0, brake: 1.0, crashSpeed: 1.25, crashHull: 0.7 },
  // the four from the Blender session (no cockpit kits yet), each with something the others lack and a price for it:
  //  - hover-talon: fast and precise (quick steering, firm grip) but a wide turn; middling weight, light boost.
  'hover-talon': { top: 1.02, thrust: 0.98, boostThrust: 1.12, boostUse: 1.05, boostRecharge: 1.0, boostDelay: 1.0, turn: 0.85, latMax: 1.0, grip: 1.2, driftGrip: 1.05, driftTurn: 0.95, miniTime: 1.0, hoverK: 1.1, hoverC: 1.1, mass: 1.2, restitution: 0.65, knockLoss: 0.75, bank: 0.85, steerRate: 1.25, brake: 1.0, crashSpeed: 1.0, crashHull: 0.9 },
  //  (the numbers of the last four rows were re-balanced across all seven craft on the ground, built, water and tube courses: tests/craft-balance.test.mjs)
  //  - hover-outrigger: the strongest pull and the highest top speed, very heavy, slow to turn and to steer, brakes late.
  'hover-outrigger': { top: 1.05, thrust: 1.1, boostThrust: 1.26, boostUse: 1.0, boostRecharge: 0.9, boostDelay: 1.15, turn: 0.74, latMax: 0.98, grip: 1.0, driftGrip: 0.9, driftTurn: 0.8, miniTime: 1.2, hoverK: 1.3, hoverC: 1.3, mass: 2.0, restitution: 0.65, knockLoss: 0.6, bank: 0.55, steerRate: 0.6, brake: 0.8, crashSpeed: 1.15, crashHull: 0.8 },
  //  - hover-eleven: the all-rounder: a little over the placeholder in grip and drift, nothing extreme, a modest top speed.
  'hover-eleven': { top: 1.0, thrust: 1.02, boostThrust: 1.16, boostUse: 1.0, boostRecharge: 1.05, boostDelay: 0.95, turn: 1.0, latMax: 1.08, grip: 1.3, driftGrip: 1.1, driftTurn: 1.05, driftBleed: 0.85, miniTime: 0.9, miniThrust: 1.1, hoverK: 1.0, hoverC: 1.0, mass: 1.2, restitution: 0.6, knockLoss: 0.7, bank: 1.0, steerRate: 1.0, brake: 1.0, crashSpeed: 1.1, crashHull: 0.85 },
  //  - hover-pill: heavy and sturdy, shoves the others aside and keeps its speed in a knock, slow off the line, very fast once it runs (the best top speed bar the Outrigger's, a long boost), slow to turn.
  'hover-pill': { top: 1.04, thrust: 0.78, boostThrust: 1.0, boostUse: 1.0, boostRecharge: 0.9, boostDelay: 1.05, turn: 0.8, latMax: 1.0, grip: 1.05, driftGrip: 0.95, driftTurn: 0.85, miniTime: 1.15, hoverK: 1.25, hoverC: 1.2, mass: 2.3, restitution: 0.5, knockLoss: 0.35, bank: 0.6, steerRate: 0.7, brake: 0.85, crashSpeed: 1.3, crashHull: 0.6 },
  'hover-sphere': { top: 0.985, thrust: 1.2, boostThrust: 1.2, boostUse: 1.0, boostRecharge: 1.2, boostDelay: 0.85, turn: 1.4, latMax: 1.15, grip: 1.25, driftGrip: 1.5, driftTurn: 1.35, driftBleed: 1.2, miniTime: 0.9, miniThrust: 1.0, hoverK: 0.9, hoverC: 0.8, mass: 0.5, restitution: 1.3, knockLoss: 1.1, bank: 1.4, steerRate: 1.6, brake: 1.1, crashSpeed: 0.9, crashHull: 1.2 },
};
const handlingCache = new Map();
/** The handling numbers of a craft (a vehicles/model.js id; the placeholder's for none or an unknown one): SPEEDER with the craft's multipliers on it. */
export function handlingOf(id) {
  const key = HANDLING[id] ? id : 'placeholder';
  let P = handlingCache.get(key);
  if (P) return P;
  const m = HANDLING[key], k = (n) => (m[n] == null ? 1 : m[n]), B = SPEEDER;
  P = {
    ...B, id: key, top: B.top * k('top'), thrust: B.thrust * k('thrust'), boostThrust: B.boostThrust * k('boostThrust'), brake: B.brake * k('brake'),
    turn: B.turn * k('turn'), latMax: B.latMax * k('latMax'), grip: B.grip * k('grip'), driftGrip: B.driftGrip * k('driftGrip'), driftTurn: B.driftTurn * k('driftTurn'), driftBleed: B.driftBleed * k('driftBleed'),
    miniBoost: { ...B.miniBoost, min: B.miniBoost.min * k('miniTime'), thrust: B.miniBoost.thrust * k('miniThrust') },
    boostUse: B.boostUse * k('boostUse'), boostRecharge: B.boostRecharge * k('boostRecharge'), boostDelay: B.boostDelay * k('boostDelay'),
    hoverK: B.hoverK * k('hoverK'), hoverC: B.hoverC * k('hoverC'), restitution: B.restitution * k('restitution'), knockLoss: Math.min(0.6, B.knockLoss * k('knockLoss')), crashSpeed: B.crashSpeed * k('crashSpeed'),
    steerRate: B.steerRate * k('steerRate'), mass: B.mass * k('mass'), bank: B.bank * k('bank'), crashHull: B.crashHull * k('crashHull'),
  };
  handlingCache.set(key, P);
  return P;
}
/**
 * A craft's stats for display, five bars each 0..1 (SPEED, ACCEL, HANDLING, BOOST, WEIGHT), from its handling and not typed in: top speed, the pull from a standstill, the turn (the rate, the
 * pull the pads hold, the grip), the boost (its push, its length, how soon it comes back), the mass. The ends of each scale are fixed so the bars compare across craft.
 */
export function craftBars(id) {
  const P = handlingOf(id), c = (v) => Math.max(0.05, Math.min(1, v));
  const boostTop = P.top * Math.sqrt(P.boostThrust / P.thrust), burn = 1 / P.boostUse, back = P.boostRecharge / (1 + P.boostDelay * 0.35);
  return {
    speed: c((P.top - 120) / 60), accel: c((P.thrust - 20) / 30), handling: c(((P.turn / 1.9) * 0.4 + (P.latMax / 72) * 0.3 + (P.grip / 5.5) * 0.3 - 0.45) / 0.9),
    boost: c(((boostTop - 150) / 120) * 0.5 + ((burn - 2) / 3) * 0.25 + (back / 0.12 - 0.5) * 0.25), weight: c((P.mass - 0.2) / 1.8),
  };
}
export const BAR_NAMES = [['speed', 'SPEED'], ['accel', 'ACCEL'], ['handling', 'HANDLING'], ['boost', 'BOOST'], ['weight', 'WEIGHT']];

/**
 * A new speeder at x, y heading psi (rad), floating. craft: { id, hover, radius } a craft's own handling, height and knock radius (src/vehicles/model.js
 * craftSpec); its id picks the handling (HANDLING: thrust, drag, grip, turn, boost, drift, mass), kept on the speeder as s.P; none, the placeholder's.
 */
export function newSpeeder(x = 0, y = 0, psi = 0, z = 0, craft = null) {
  return {
    P: handlingOf(craft && craft.id), hover: craft && craft.hover > 0 ? craft.hover : SPEEDER.hover, radius: craft && craft.radius > 0 ? craft.radius : SPEEDER.radius,
    x, y, z, vx: 0, vy: 0, vz: 0, psi, bank: 0, pitch: 0, speed: 0, fwd: 0, lat: 0, slip: 0, alt: craft && craft.hover > 0 ? craft.hover : SPEEDER.hover, ground: z, accel: 0,
    boost: 1, boosting: false, boostWait: 0, drifting: false, driftT: 0, miniT: 0, hull: 1, rough: 0, steer: 0, steerOut: 0,
    crash: 0, hit: null, hitT: -9, t: 0, acc: 0, landed: 0, thr: 0,
  };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Put it on the ground of env at its x, y, floating, still. */
export function settle(s, env) { s.air = false; s.fell = null; s.ground = env.surface ? env.surface(s.x, s.y, Infinity) : env.ground(s.x, s.y); s.z = s.ground + (s.hover ?? SPEEDER.hover); s.vx = s.vy = s.vz = 0; s.speed = s.fwd = s.lat = s.slip = s.accel = 0; s.crash = 0; return s; }

/**
 * Advance dt seconds. input: { steer (-1 left .. 1 right), throttle 0..1, brake 0..1, boost (bool), drift (bool) }.
 * env: { ground(x, y) -> m, g (m/s^2), air (0..1, how thick), obstacles?(x, y, r) -> [{ x, y, r, h }], wall?: true }.
 * Returns the speeder.
 */
export function stepSpeeder(s, input, dt, env) {
  s.acc += Math.min(0.1, Math.max(0, dt));
  const h = SPEEDER.step;
  while (s.acc >= h) { s.acc -= h; sub(s, input, h, env); }
  return s;
}

function sub(s, inp, h, env) {
  const P = s.P || SPEEDER, g = env.g ?? 9.81, air = env.air ?? 0, built = !!env.surface, A = SPEEDER.air, airG = built ? g + (env.downforce ?? 18) : g, flying = built && s.air, W = env.water || null;
  s.t += h;
  const tNow = (env.t0 ?? 0) + s.t; // (the sea's clock, for a water track)
  if (s.crash > 0) { s.crash = Math.max(0, s.crash - h); s.vx *= Math.exp(-3 * h); s.vy *= Math.exp(-3 * h); s.boosting = false; }
  const cf = Math.cos(s.psi), sf = Math.sin(s.psi), rx = sf, ry = -cf; // forward and right in the plane
  let vf = s.vx * cf + s.vy * sf, vl = s.vx * rx + s.vy * ry; // forward and rightward speed
  const hot = s.crash <= 0;
  const throttle = hot ? clamp(inp.throttle || 0, 0, 1) : 0, brake = hot ? clamp(inp.brake || 0, 0, 1) : 0;
  // the boost meter
  const wantBoost = hot && !!inp.boost && s.boost > 0.02 && throttle > 0.05;
  if (wantBoost) { s.boost = Math.max(0, s.boost - P.boostUse * h); s.boostWait = P.boostDelay; } else { s.boostWait = Math.max(0, s.boostWait - h); if (s.boostWait <= 0) s.boost = Math.min(1, s.boost + P.boostRecharge * h); }
  s.boosting = wantBoost; s.thr = throttle;
  // drifting: the button held with the nose turned, going fast enough to slide
  const wasDrift = s.drifting, steerIn = hot ? clamp(inp.steer || 0, -1, 1) : 0;
  s.drifting = hot && !!inp.drift && Math.abs(vf) > 28 && (wasDrift || Math.abs(steerIn) > 0.25);
  if (s.drifting) s.driftT += h;
  else {
    if (wasDrift && s.driftT >= P.miniBoost.min) { s.miniT = P.miniBoost.time; s.boost = Math.min(1, s.boost + P.miniBoost.meter); s.minied = (s.minied || 0) + 1; }
    s.driftT = 0;
  }
  if (s.miniT > 0) s.miniT = Math.max(0, s.miniT - h);
  // steering: eased, and the turn rate limited by what the pads can hold at this speed
  s.steer += (steerIn - s.steer) * (1 - Math.exp(-P.steerRate * h));
  const sp = Math.hypot(s.vx, s.vy), carve = built && !s.air && s.deckBank ? 1 + Math.min(0.5, Math.max(0, s.deckBank * Math.sign(s.steer || 0)) * 1.5) : 1, turnMax = Math.min(P.turn, (P.latMax * carve) / Math.max(sp, 1)) * (s.drifting ? P.driftTurn : 1) * (1 - 0.25 * (wantBoost ? 1 : 0)) * (flying ? A.control : 1);
  const yaw = -s.steer * turnMax * (vf < -1 ? -1 : 1) * clamp(Math.abs(vf) / 8 + 0.15, 0, 1);
  s.psi += yaw * h;
  // longitudinal: thrust against drag, the air brake, the reverse
  const k = (P.thrust / (P.top * P.top)) * (1 + 0.18 * air) * (W ? 1 + W.drag : 1); // (a thick air slows it a little; the water drags at its hover pads)
  let a = 0;
  const pull = flying ? 0 : wantBoost ? P.boostThrust : P.thrust * throttle + (s.miniT > 0 ? P.miniBoost.thrust * (s.miniT / P.miniBoost.time) : 0);
  a += pull - k * vf * Math.abs(vf) * (1 + 0.5 * (s.drifting ? 1 : 0)) * (flying ? A.drag : 1);
  if (brake > 0) a -= vf > 0.5 ? P.brake * brake : brake > 0.3 ? P.reverse * 2.5 * brake : 0; // (the air brake; at a standstill, on to a slow reverse)
  else if (throttle === 0 && s.miniT <= 0) a -= Math.sign(vf) * 4; // (coasting: a little more drag than the air's)
  const was = vf;
  vf += a * h;
  if ((brake > 0 || throttle === 0) && was * vf < 0 && Math.abs(vf) < 3) vf = 0; // (the brake stops it, it doesn't flip it)
  vf = Math.max(vf, -P.reverse);
  // the sideways speed: grip, or a slide; a slide bleeds speed too
  const grip = (s.drifting ? P.driftGrip * (W ? W.driftGrip : 1) : P.grip * (wantBoost ? 0.8 : 1) * (W ? W.grip : 1)) * (flying ? A.grip : 1) * (W && s.wAir ? 0.3 : 1);
  vl *= Math.exp(-grip * h);
  if (s.drifting) vf *= Math.exp(-P.driftBleed * h);
  // back into the plane
  const vx0 = s.vx, vy0 = s.vy;
  s.vx = vf * cf + vl * rx; s.vy = vf * sf + vl * ry;
  s.accel += ((vf - was) / h - s.accel) * (1 - Math.exp(-8 * h)); // (smoothed, for the camera and the pitch)
  s.x += s.vx * h; s.y += s.vy * h;
  // ── the ground and the hover ──
  // (a built track: the surface under it is the deck where there is one it can have reached, else the ground; samples ahead look for a deck a little higher the farther they are)
  const G = W ? (x, y) => env.waterH(x, y, tNow) : built ? (x, y, d = 0) => env.surface(x, y, s.z + 0.17 * d) : env.ground;
  const g0 = G(s.x, s.y), spd = Math.hypot(s.vx, s.vy), ux = spd > 1 ? s.vx / spd : cf, uy = spd > 1 ? s.vy / spd : sf;
  const d1 = Math.min(P.lookMax[0], spd * P.look[0] + 3), d2 = Math.min(P.lookMax[1], spd * P.look[1] + 6);
  const g1 = G(s.x + ux * d1, s.y + uy * d1, d1), g2 = G(s.x + ux * d2, s.y + uy * d2, d2), gb = G(s.x - ux * 8, s.y - uy * 8);
  const dk = built ? env.deckAt(s.x, s.y, s.z, 3) : null;
  if (built) {
    if (dk) { s.deckZ = dk.z; s.offT = 0; s.onDeck = true; s.deckBank = dk.bank; s.deckSlope = dk.slope; } else { s.offT = (s.offT || 0) + h; s.onDeck = false; s.deckBank = 0; }
  }
  // the height it aims for: the ground here, and more where the ground ahead rises more than the slope it is on carries it (a crest, the foot of a
  // hill), so it is over the rise before it gets there; a steady slope is followed, not climbed ahead of
  const here = (g0 - gb) / 8, ex1 = Math.max(0, g1 - g0 - here * d1), ex2 = Math.max(0, g2 - g0 - here * d2);
  const tg = g0 + Math.max(ex1 * 0.9, ex2 * 0.6);
  const gRear = built ? G(s.x - ux * 3, s.y - uy * 3) : 0;
  const gRate = W ? (() => { const r = s.gPrev == null ? 0 : clamp((g0 - s.gPrev) / h, -60, 60); s.gPrev = g0; return r; })() : built ? clamp(((g0 - gRear) / 3) * spd, -spd * 0.4 - 6, spd * 0.4 + 6) : ((g1 - g0) / d1) * spd; // (how fast the surface under it is rising: the pads follow it with no lag)
  s.ground = g0;
  const alt = s.z - g0;
  if (built) {
    if (!s.air && !dk && alt > (s.hover ?? P.hover) + A.reach && s.vz > gRate - 6 && (s.offT < 0.8 || (env.carve && env.carve(s.x, s.y) > 1))) { // (it only leaves the surface where a deck ends or a hazard opens: natural ground is followed, as on any track)
      s.air = true; s.airT = 0; s.launch = { t: s.t, speed: spd, vz: s.vz }; }
    if (s.air) {
      s.airT += h; s.vz -= airG * h; s.z += s.vz * h;
      s.alt = s.z - g0;
      if (s.z - g0 <= (s.hover ?? P.hover) + 0.25 && s.vz <= gRate + 0.5) {
        // down: the pads soak up some of it, the rest is a crash; a little speed goes
        const vn = s.vz - gRate;
        s.air = false; s.landing = { t: s.t, vn, air: s.airT, speed: spd };
        s.landed = Math.max(s.landed, -vn);
        const keep = 1 - clamp(-vn * A.loss, 0, 0.12);
        s.vx *= keep; s.vy *= keep;
        s.vz = gRate + vn * A.absorb;
        if (-vn > A.land * (P.crashSpeed / SPEEDER.crashSpeed)) { s.hit = { kind: 'land', impact: -vn, t: s.t }; s.hitT = s.t; s.hull = Math.max(0, s.hull - clamp((-vn - 12) / 120, 0, 0.35) * P.crashHull); s.crash = P.crashTime; s.crashed = true; s.crashes = (s.crashes || 0) + 1; }
        else if (-vn > 6) { s.hit = { kind: 'ground', impact: -vn, t: s.t }; s.hitT = s.t; }
      }
    }
  }
  if (!flying || !s.air) {
    let up = P.hoverK * (tg + (s.hover ?? P.hover) - s.z) - P.hoverC * (s.vz - gRate);
    up = clamp(up, -(g * 0.9 + (W ? W.press : 34)), Math.max(P.upMax, g * 2.2)); // (the pads can press down as well as lift: it is held to the ground, not dropped on it; on the sea they press less: a swell throws it)
    s.vz += (up) * h; // (the pads carry gravity's share: the spring is on the height)
    s.z += s.vz * h;
    s.alt = s.z - g0;
  }
  const floor = g0 + 0.35;
  if (s.z < floor) {
    if (W) { if (s.vz < -9) { s.landed = Math.max(s.landed, -s.vz); s.vx *= 0.985; s.vy *= 0.985; } } // (into the water: a splash, not a knock)
    else if (s.vz < -9 && alt > -1 && !flying) { s.landed = Math.max(s.landed, -s.vz); knock(s, 0, 0, -s.vz * 0.3, 'ground', env); }
    s.z = floor; s.vz = Math.max(s.vz, 0);
  }
  if (built) {
    // the guard rails: a wall along a railed edge of the deck, as high as the rail
    if (dk && dk.rail) {
      const over = Math.abs(dk.lat) - (dk.hw - A.railIn);
      if (over > 0 && s.z - dk.z < A.railH + 0.4) {
        const sg = Math.sign(dk.lat) || 1, lx = -dk.uy, ly = dk.ux;
        s.x -= sg * lx * over; s.y -= sg * ly * over;
        knock(s, -sg * lx, -sg * ly, spd, 'rail', env);
      }
    }
    // fallen: off the deck and a long way under it, or down in a hazard's pit (the ground there is lowered; the race puts it back at the last gate)
    if (!s.fell) {
      if (!dk && s.air && s.deckZ != null && s.offT < 4 && s.z < s.deckZ - A.fallBelow) { s.fell = 'deck'; s.fellT = s.t; }
      else if (env.carve && s.z < (env.baseGround ? env.baseGround(s.x, s.y) : g0) - A.hazardBelow && env.carve(s.x, s.y) > 10) { s.fell = env.hazard || 'chasm'; s.fellT = s.t; }
    }
  }
  // the sea: off the water on a swell's crest (air), back down in a splash; the swell's rhythm for the haptics
  if (W) {
    const high = s.z - g0 > (s.hover ?? P.hover) + W.airAt;
    if (high && !s.wAir) { s.wAir = true; s.wAirT = 0; s.launch = { t: s.t, speed: spd, vz: s.vz }; }
    else if (s.wAir) {
      s.wAirT += h;
      if (!high) { const vn = s.vz - gRate; s.wAir = false; s.landing = { t: s.t, vn, air: s.wAirT, speed: spd, water: true }; s.landed = Math.max(s.landed, -vn); if (-vn > 6) { s.hit = { kind: 'splash', impact: -vn, t: s.t }; } }
    }
    // (a slap: the surface under it turning from falling to rising: one for each trough it crosses)
    const rising = gRate > 0.4; if (rising && s.slapDown && spd > 20) { s.slapT = s.t; s.slapK = clamp(Math.abs(gRate) / 6, 0.2, 1); } s.slapDown = gRate < -0.4 ? true : rising ? false : s.slapDown;
    s.waterRate = gRate;
  }
  // a rising wall of ground ahead that it can't float up: a knock against its face
  const aheadH = W ? -1e9 : G(s.x + ux * 3.2, s.y + uy * 3.2, 3.2);
  if (!W && !flying && !dk && aheadH > s.z + 0.25 && spd > 4) {
    const gx = (G(s.x + 2.5, s.y) - G(s.x - 2.5, s.y)) / 5, gy = (G(s.x, s.y + 2.5) - G(s.x, s.y - 2.5)) / 5, gl = Math.hypot(gx, gy) || 1;
    knock(s, -gx / gl, -gy / gl, spd, 'wall', env);
    s.z = Math.max(s.z, aheadH - 0.1);
  }
  // rocks and buildings
  if (env.obstacles) {
    const rad = s.radius ?? P.radius;
    for (const o of env.obstacles(s.x, s.y, rad)) {
      if (s.z - (G(o.x, o.y)) > (o.h ?? 12) + 0.5) continue; // (over it)
      if (o.box) { // (an oriented box: a trackside piece's footprint, trackside.js solidsOf; its sides u along the piece's X on the track, v along its Y)
        const bx = s.x - o.x, by = s.y - o.y, u = bx * o.c + by * o.s, v = bx * o.s - by * o.c, qu = clamp(u, -o.hx, o.hx), qv = clamp(v, -o.hy, o.hy), du = u - qu, dv = v - qv, db = Math.hypot(du, dv);
        if (db >= rad) continue;
        let nu = du / (db || 1), nv = dv / (db || 1), eu = qu, ev = qv;
        if (db < 1e-6) { if (o.hx - Math.abs(u) < o.hy - Math.abs(v)) { nu = Math.sign(u) || 1; nv = 0; eu = nu * o.hx; } else { nu = 0; nv = Math.sign(v) || 1; ev = nv * o.hy; } } // (inside it: out by the nearest side)
        const nx = nu * o.c + nv * o.s, ny = nu * o.s - nv * o.c;
        s.x = o.x + (eu * o.c + ev * o.s) + nx * rad; s.y = o.y + (eu * o.s - ev * o.c) + ny * rad;
        knock(s, nx, ny, spd, o.kind, env);
        continue;
      }
      const dx = s.x - o.x, dy = s.y - o.y, d = Math.hypot(dx, dy), min = o.r + rad;
      if (d >= min) continue;
      const nx = d > 1e-6 ? dx / d : 1, ny = d > 1e-6 ? dy / d : 0;
      s.x = o.x + nx * min; s.y = o.y + ny * min; // (out of it)
      knock(s, nx, ny, spd, o.kind || 'rock', env);
    }
  }
  // ── what it shows: bank, pitch, how rough the ground is ──
  const lean = (clamp(s.steer, -1, 1) * clamp(sp / 70, 0, 1) * 0.5 + (s.drifting ? 0.18 * Math.sign(s.steer || 0) : 0) + clamp(vl * 0.006, -0.12, 0.12)) * P.bank;
  const rgt = G(s.x + rx * 2.2, s.y + ry * 2.2), lft = G(s.x - rx * 2.2, s.y - ry * 2.2), side = Math.atan2(rgt - lft, 4.4);
  let bankT = lean * 0.9 + side * 0.55, slope = Math.atan2(g2 - g0, d2) * 0.75, rate = 7;
  if (built) {
    // (on a deck it lies in the deck's own plane: the bank of its surface, its slope here; in the air it levels out and noses along its flight)
    if (flying && s.air) { bankT = lean * 0.4; slope = Math.atan2(s.vz, Math.max(10, spd)) * 0.8; rate = 3; }
    else if (dk) { bankT = lean * 0.45 - Math.atan2(rgt - lft, 4.4); slope = Math.atan2(g0 - G(s.x - ux * 4, s.y - uy * 4), 4); rate = 14; }
  }
  s.bank += (bankT - s.bank) * (1 - Math.exp(-rate * h));
  s.pitch += ((slope) + clamp(-s.accel * 0.0035, -0.07, 0.05) - s.pitch) * (1 - Math.exp(-(built && dk ? 12 : 6) * h));
  s.rough += ((W ? 0 : Math.abs(g1 - 2 * g0 + G(s.x - ux * d1, s.y - uy * d1)) / Math.max(1, d1 * 0.05) * 0.1) - s.rough) * (1 - Math.exp(-4 * h)); // (ground's curvature at a stride: bumpiness; the sea has none)
  s.speed = Math.hypot(s.vx, s.vy);
  const f2 = Math.cos(s.psi), f3 = Math.sin(s.psi);
  s.fwd = s.vx * f2 + s.vy * f3; s.lat = s.vx * f3 - s.vy * f2;
  s.slip = s.speed > 3 ? Math.atan2(s.lat, Math.max(0.01, s.fwd)) : 0;
  void vx0; void vy0;
}

/** A knock against something whose outward normal is (nx, ny) (zero: straight up): the speed along it given back, less, and the hull. */
function knock(s, nx, ny, impact, kind, env) {
  const P = s.P || SPEEDER;
  if (s.t - s.hitT < 0.25 && kind !== 'ground') return; // (one knock at a time)
  if (nx || ny) {
    const vn = s.vx * nx + s.vy * ny;
    if (vn >= 0) return;
    s.vx -= (1 + P.restitution) * vn * nx; s.vy -= (1 + P.restitution) * vn * ny;
    impact = -vn;
    const keep = 1 - P.knockLoss * clamp(impact / 60, 0.25, 1);
    s.vx *= keep; s.vy *= keep;
  }
  s.hit = { kind, impact, t: s.t }; s.hitT = s.t;
  const dmg = clamp((impact - 12) / 260, 0, 0.3) * P.crashHull;
  s.hull = Math.max(0, s.hull - dmg);
  if (impact >= P.crashSpeed && kind !== 'ground') { s.crash = P.crashTime; s.crashed = true; s.crashes = (s.crashes || 0) + 1; }
  void env;
}

/** The pull of the pads on its height: where the ground it floats on is, for a drawn shadow (m). */
export const shadowHeight = (s) => s.z - s.ground;

/** A craft's top speed with and without the boost (m/s), from its handling (the placeholder's with no id). */
export const topSpeed = (boost = false, id = null) => { const P = handlingOf(id); return P.top * Math.sqrt((boost ? P.boostThrust : P.thrust) / P.thrust); };
