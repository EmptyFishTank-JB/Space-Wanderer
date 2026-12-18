// The craft in a tube, in TUBE COORDINATES: s along the line, theta round it (0 the floor, + to the right, pi the ceiling), h the height off the wall, and their rates.
// Pure: no DOM. It is handed the tube (tubetrack.js: tubeAt, surfaceAt) and the same per-craft HANDLING the speeder has (speeder.js: top speed, thrust, boost,
// turn, grip, drift, hover height and spring), so each craft keeps its feel.
//
//  - The craft's own pads pull it to the wall it rides, so the wall is "down" wherever it is: round the walls and over the ceiling of a closed tube, up a half-pipe.
//    The world's gravity is only a small bias along the wall in the open sections (the floor is a little downhill), and all of it once it leaves the surface.
//  - Speed along the tube: thrust against a quadratic drag, as the speeder, so 150 m/s on the throttle and 215 on the boost (craft by craft), and the world's gravity along the line, asymmetric (README "Drops and climbs"):
//    a drop speeds the craft up a lot past its top speed (to a ceiling; the drag bleeds it back on the flat), a climb only lowers its top speed by a small share (10% on a vertical one), so nothing stalls.
//  - Steering moves theta: the sideways speed u eases to the stick's (turn rate x radius); the grip is how fast it gets there; drifting loosens the grip and widens the turn.
//  - A bend pushes the craft to the outside wall: the centrifugal pull -v^2 k (k: the line's curvature vector) has a part along the wall (it slides to the outside) and a part
//    into or away from it (the pads' spring takes it: the hover height sinks on the outside, and on the inside wall of a hard bend the pads let go and it is thrown across).
//  - Where the wall is not (the opening of a half-pipe or a trough) or the pads let go, it is in the AIR: a ballistic flight in the world's gravity, caught by the wall
//    again where it meets it; a fall that finds no wall (or the ground) is a fall: the race puts it back at the last ring (tuberace.js), as the built raceway does.
//  - Power-ups (POWER): a boost refill and an overcharge (a few seconds of a speed over the boost's), floating on the line; each respawns.
// Fixed steps of 1/120 s with the leftover carried, so the same input gives the same result at any frame rate.
import { SPEEDER, handlingOf } from './speeder.js';
import { wallAt, sectionOf, pickupsOf, PICKUP_EVERY, wrapPi } from './tubetrack.js';

export const TUBEP = {
  step: 1 / 120,
  turnK: 0.78, // the share of the craft's own turn rate (rad/s) that is its theta rate at full stick
  bias: 0.28, // the share of the world's gravity that works along the wall in an open section
  boostMin: 2.3, // the least boost thrust in a tube, times the craft's thrust (the base is 62 over 30, 2.07; the crafts are 2.07 to 2.65 over theirs, every one but the Sphere at 2.3 or more already)
  padPull: 0.8, // the pads' pull to the wall, a share of the craft's latMax (m/s^2)
  hmin: 0.3, // m: the least height (the pads fully pressed)
  detach: 3.4, // m over the hover height at which the pads have let go
  reach: 0.55, // m: the air catches a wall this far inside the hover shell
  fallTime: 2.3, // s in the air with no wall before it is a fall
  airDrag: 0.05, // 1/s in the air
  padLoad: 165, // m/s^2: the bend's press the pads take at the placeholder's pull (a craft's own is this times its latMax over the placeholder's); past it they bottom out
  padSpeed: 0.2, // the pads' capacity grows with the speed over the craft's top, by this times (v / top)^2 - 1 (the faster it goes, the harder the pads are driven: a drop's speed is not met by a pad of a flat run's)
  stiff: 0.25, // how much stiffer the spring is at that load than at none (it hardens in proportion to the load)
  scrape: { from: 4, span: 60, gap: 0.9, clear: 0.5, every: 2.5, mu: 3, knock: 0.3 }, // m/s^2 of press beyond padLoad that is a scrape, the one that is a full one; the least seconds between two knocks, the pads' clear time that ends a scrape, the seconds a long one knocks again after; the COST: mu is the wall's friction (the craft slows by this times the press, in m/s^2, for as long as the pads are on the wall: a graze takes a little, a grind or a hard hit a lot), knock the share of its speed a knock takes at a full scrape (times the press)
  land: { crash: 60 }, // m/s into a wall from the air that is a knock
  gMin: 4.5, // the world gravity in the air (and along the line) is at least this (m/s^2), so a fall and a drop read on a low-gravity world
  slope: 1, // the master gain of gravity along the line (0 turns drops and climbs off): drops speed the craft up, climbs lower its top speed a little
  drop: {
    gain: 2.4, // the downhill pull is g . steepness times this (a drop is a reward, not a physical slope: 9.81 * 0.7 * 2.4 = 16.5 m/s^2 on a 45 degree drop, up to 3.4 times that once it has gone on); g is the body's, but at least gMin
    cap: 1.8, // the overspeed ceiling, times the craft's top speed (270 m/s for the racer): a drop's pull fades out toward it, so a drop never runs away
    capBoost: 2.0, // the same with the boost or the overcharge on (and so with both stacked on a drop): 300 m/s for the racer
    fade: 0.12, // the share of the ceiling over which the pull fades out
    build: { max: 3.4, delay: 1, span: 2, steep: 0.25 }, // the pull of a drop that goes on builds: after `delay` s on a slope steeper than `steep` it grows over `span` s to (1 + max) times (a short drop keeps the base gain, a huge one is a ride)
    glide: 0.6, // on a drop the drag over the top speed is eased by this share times the steepness (a craft gliding down the wall loses less), so a long drop keeps building speed
  },
  climb: { share: 0.1 }, // a climb lowers the craft's top speed by up to this share (a vertical one; eased in and out with the steepness): a climb never takes it below (1 - share) x top at full throttle
  hold: 3, // s held on the line after a fall
  fallDelay: 0.9, // s to sink before the race puts it back
};
/** The power-ups: a boost refill (the meter to full) and an overcharge (a surge of speed over the boost's for a few seconds). */
export const POWER = {
  every: PICKUP_EVERY, // m of line between two (800: sparse)
  respawn: 12, // s before a taken one is back
  reach: 6.5, // m (the craft's middle to the crystal's) that takes it
  over: { time: 3, pull: 1.3 }, // seconds of overcharge; the boost's pull times this (a terminal speed of top * sqrt(boost pull * this / thrust): about 1.28 x top for the racer, 1.4 x before the nerf: an edge, not a race-winner)
  kinds: { boost: { name: 'BOOST REFILL', color: [255, 150, 50] }, over: { name: 'OVERCHARGE', color: [190, 90, 255] } },
  // What a pickup gives in a RACE (rivals on the grid) depends on where the racer is: the catch-up. f (0..1) is 0.65 of the gap to the leader (seconds, full at gapFull) and 0.35 of the place
  // (0 first, 1 last); the last place is at least lastMin. f under refillBelow gets the boost refill (the leader's); under weakBelow a short, weak overcharge; above, an overcharge from
  // `min` (just past weakBelow) to `max` (f = 1): longer and with a harder pull the farther back. A BOOST crystal is the poorer of the two (it gives the overcharge only from boostOverFrom, at
  // boostShare of the strength); an OVERCHARGE crystal gives it from weakBelow. The solo time trial has none of this (the crystal's own kind, as before).
  catchup: {
    gapFull: 8, gapWeight: 0.65, lastMin: 0.9, refillBelow: 0.2, weakBelow: 0.35, boostOverFrom: 0.5, boostShare: 0.75, leaderSpeed: 60, jitter: 0.1,
    weak: { time: 1.2, pull: 1.1 }, min: { time: 2, pull: 1.2 }, max: { time: 4.5, pull: 1.45 },
  },
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** A new craft on the line at s, theta, floating at its hover height, still. craft: { id, hover, radius } as speeder.js newSpeeder takes. */
export function newTubeCraft(tube, s = 0, theta = 0, craft = null) {
  const P = handlingOf(craft && craft.id), hov = craft && craft.hover > 0 ? craft.hover : SPEEDER.hover;
  const c = {
    tubeCraft: true, P, hover: hov, radius: craft && craft.radius > 0 ? craft.radius : SPEEDER.radius,
    s, sTotal: s, th: theta, h: hov, v: 0, u: 0, hd: 0, air: false, airT: 0,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, psi: 0, bank: 0, pitch: 0, speed: 0, fwd: 0, lat: 0, slip: 0, alt: hov, ground: 0, accel: 0,
    boost: 1, boosting: false, boostWait: 0, drifting: false, driftT: 0, miniT: 0, minied: 0, ov: 0, ovTotal: 0, ovPull: 0, ovMax: 0, hull: 1, rough: 0, steer: 0,
    crash: 0, crashed: false, hit: null, hitT: -9, t: 0, acc: 0, landed: 0, thr: 0, fell: null, wall: 0, edge: 0, landing: null, section: 'closed', pressed: 0,
    up: [0, 0, 1], fv: [1, 0, 0], offT: 0, slope: 0, dropT: 0, load: 0, scrapeT: -9,
  };
  place(c, tube);
  return c;
}

/** The craft's world place and attitude from its tube coordinates (ride mode): on the wall point at theta, h along the true inward normal. */
export function placeCraft(c, tube) { return place(c, tube); }
function place(c, tube) {
  const q = tube.tubeAt(c.s), w = wallAt(q, c.th);
  c.x = q.center[0] + w.off[0] + w.n[0] * c.h; c.y = q.center[1] + w.off[1] + w.n[1] * c.h; c.z = q.center[2] + w.off[2] + w.n[2] * c.h;
  c.up = w.n.slice(); c.fv = q.tangent.slice(); c.section = q.span.kind;
  return q;
}
const wrapS = (tube, s) => ((s % tube.L) + tube.L) % tube.L;

/** Advance dt seconds. input: { steer (-1 left .. 1 right), throttle 0..1, brake 0..1, boost (bool), drift (bool) }; env: { tube, g, ground(x, y) -> m }. Returns the events of the step. */
export function stepTube(c, input, dt, env) {
  const ev = [];
  c.acc += Math.min(0.1, Math.max(0, dt));
  while (c.acc >= TUBEP.step) { c.acc -= TUBEP.step; sub(c, input, TUBEP.step, env, ev); }
  return ev;
}

function sub(c, inp, h, env, ev) {
  const P = c.P, tube = env.tube, g = Math.max(env.g ?? 9.81, TUBEP.gMin), px = c.x, py = c.y, pz = c.z;
  c.t += h;
  if (c.crash > 0) c.crash = Math.max(0, c.crash - h);
  const hot = c.crash <= 0 && !c.fell;
  const over = c.ov > 0;
  const throttle = hot ? (over ? 1 : clamp(inp.throttle || 0, 0, 1)) : 0, brake = hot ? clamp(inp.brake || 0, 0, 1) : 0;
  // the boost meter (the overcharge burns none: it is its own)
  const wantBoost = hot && !over && !!inp.boost && c.boost > 0.02 && throttle > 0.05;
  if (wantBoost) { c.boost = Math.max(0, c.boost - P.boostUse * h); c.boostWait = P.boostDelay; } else { c.boostWait = Math.max(0, c.boostWait - h); if (c.boostWait <= 0) c.boost = Math.min(1, c.boost + P.boostRecharge * h); }
  c.boosting = wantBoost || over; c.thr = throttle;
  if (over) c.ov = Math.max(0, c.ov - h);
  // drifting: the button held with the stick over, fast enough to slide
  const wasDrift = c.drifting, steerIn = hot ? clamp(inp.steer || 0, -1, 1) : 0;
  c.drifting = hot && !!inp.drift && Math.abs(c.v) > 28 && (wasDrift || Math.abs(steerIn) > 0.25);
  if (c.drifting) c.driftT += h;
  else {
    if (wasDrift && c.driftT >= P.miniBoost.min) { c.miniT = P.miniBoost.time; c.boost = Math.min(1, c.boost + P.miniBoost.meter); c.minied++; }
    c.driftT = 0;
  }
  if (c.miniT > 0) c.miniT = Math.max(0, c.miniT - h);
  c.steer += (steerIn - c.steer) * (1 - Math.exp(-P.steerRate * h));
  // along the tube: thrust against drag
  // gravity along the line (README "Drops and climbs"). A DROP (tangent z < 0) pulls the craft along: g . steepness times drop.gain, fading out toward the overspeed ceiling (drop.cap x top,
  // drop.capBoost with the boost or the overcharge on), so a long drop is a lasting reward and the drag bleeds the speed back on the flat. A CLIMB does not decelerate the craft: it lowers its top speed
  // (the speed the drag settles at) by up to climb.share of it on a vertical climb, eased with the steepness, so the craft slows toward (1 - share) x top and no further at full throttle;
  // speed carried in from a drop bleeds off into the climb through the same drag. In the air the flight has all of gravity already.
  const tz = !c.air && TUBEP.slope > 0 ? tube.tubeAt(c.s).tangent[2] : 0;
  const ease = tz > 0 ? clamp(tz, 0, 1) ** 2 * (3 - 2 * clamp(tz, 0, 1)) : 0, topK = 1 - TUBEP.climb.share * TUBEP.slope * ease;
  const k = P.thrust / (P.top * P.top) / (topK * topK), vf0 = c.v;
  let drag = k * c.v * Math.abs(c.v) * (1 + 0.5 * (c.drifting ? 1 : 0)) * (c.air ? 0.25 : 1);
  const D = TUBEP.drop;
  if (tz < 0 && c.v > P.top) { const flat = P.thrust; drag = flat + (drag - flat) * (1 - D.glide * -tz); } // (the drag at the top speed stays, the part over it is eased)
  const bT = Math.max(P.boostThrust, P.thrust * TUBEP.boostMin); // (a boost in a tube is at least this much over the flat thrust: the Sphere's, at 2.07 on the ground against the others' 2.3 to 2.65, was short of top speed in a tube)
  let a = (over ? bT * (c.ovPull || POWER.over.pull) : wantBoost ? bT : P.thrust * throttle + (c.miniT > 0 ? P.miniBoost.thrust * (c.miniT / P.miniBoost.time) : 0)) - drag;
  if (brake > 0) a -= c.v > 0.5 ? P.brake * brake : brake > 0.3 ? P.reverse * 2.5 * brake : 0;
  else if (throttle === 0 && c.miniT <= 0) a -= Math.sign(c.v) * 4;
  let slope = 0;
  const vcap = P.top * (c.boosting ? D.capBoost : D.cap);
  const bt = clamp((c.dropT - D.build.delay) / D.build.span, 0, 1), build = 1 + D.build.max * bt * bt * (3 - 2 * bt);
  if (tz < 0) { slope = g * D.gain * build * TUBEP.slope * -tz * clamp((vcap - c.v) / (D.fade * vcap), 0, 1); a += slope; }
  else if (ease > 0) slope = -drag * (1 - topK * topK); // (the HUD's CLIMB: the drag the climb adds to what the flat would have)
  c.slope += (slope - c.slope) * (1 - Math.exp(-6 * h));
  c.dropT = tz < -D.build.steep ? c.dropT + h : Math.max(0, c.dropT - 2 * h);
  c.v += a * h;
  if (c.v > P.top * D.capBoost) c.v = P.top * D.capBoost; // (the ceiling, hard)
  if ((brake > 0 || throttle === 0) && vf0 * c.v < 0 && Math.abs(c.v) < 3) c.v = 0;
  c.v = Math.max(c.v, -P.reverse);
  if (c.drifting) c.v *= Math.exp(-P.driftBleed * h);
  c.accel += ((c.v - vf0) / h - c.accel) * (1 - Math.exp(-8 * h));
  if (c.air) airStep(c, tube, env, g, h, ev); else rideStep(c, tube, env, g, h, ev, P, inp);
  // what the rest of the game reads
  const sp = Math.hypot(c.x - px, c.y - py, c.z - pz) / h;
  if (h > 0) { c.vx = (c.x - px) / h; c.vy = (c.y - py) / h; c.vz = (c.z - pz) / h; }
  c.speed = Math.max(Math.abs(c.v), c.air ? sp : 0); c.fwd = c.v; c.lat = c.u;
  c.slip = c.speed > 3 ? Math.atan2(c.u, Math.max(0.01, Math.abs(c.v))) : 0;
  c.psi = Math.atan2(c.fv[1], c.fv[0]);
  const lean = (clamp(c.steer, -1, 1) * clamp(c.speed / 70, 0, 1) * 0.5 + (c.drifting ? 0.18 * Math.sign(c.steer || 0) : 0)) * P.bank;
  c.bank += (lean * 0.9 - c.bank) * (1 - Math.exp(-7 * h));
  c.alt = c.air ? c.alt : c.h;
  c.rough += ((c.air ? 0 : c.wall * 1.6) - c.rough) * (1 - Math.exp(-8 * h)); // (the wall's grind, for the haptics and the shake)
}

/** On the wall. */
function rideStep(c, tube, env, g, h, ev, P, inp) {
  let q = tube.tubeAt(c.s), w = wallAt(q, c.th);
  const kap = q.curvature, e = [-w.n[0], -w.n[1], -w.n[2]], th = w.t, rr = Math.max(1, w.dl - c.h), off = [w.off[0] + w.n[0] * c.h, w.off[1] + w.n[1] * c.h, w.off[2] + w.n[2] * c.h], f = clamp(1 - dot(kap, off), 0.35, 2.5), v = c.v;
  // the centrifugal pull of the bend: -v^2 k; along the wall it slides the craft to the outside, into the wall it presses the pads
  const acf = [-v * v * kap[0], -v * v * kap[1], -v * v * kap[2]], aTh = dot(acf, th), aR = dot(acf, e);
  const open = q.span.open, grip = c.drifting ? P.driftGrip : P.grip * (c.boosting ? 0.85 : 1);
  const rate = P.turn * TUBEP.turnK * (c.drifting ? P.driftTurn : 1) * (1 - 0.2 * (c.boosting ? 1 : 0)) * (c.crash > 0 ? 0 : 1);
  const uT = c.steer * rate * rr, bias = open ? -TUBEP.bias * g * th[2] : 0;
  c.u += ((uT - c.u) * grip + aTh + bias) * h;
  c.th = wrapPi(c.th + (c.u / Math.max(1, w.dl)) * h);
  // the height: the pads' spring and damper against what the bend presses with. The pads stiffen in proportion to that load (the spring and the damper harden, and the push the pads can give
  // is a craft's padLoad, well over gravity's share), so a hard bend sinks the craft a little (the feel) and the spring takes the load; only what is past padLoad (a craft much too fast for the
  // bend, or badly steered into it) bottoms the pads out on the wall: the scrape.
  const hov = c.hover, load = Math.max(0, aR), stiff = 1 + TUBEP.stiff * (load / TUBEP.padLoad), padLoad = TUBEP.padLoad * (P.latMax / SPEEDER.latMax) * (1 + TUBEP.padSpeed * clamp((v / P.top) ** 2 - 1, 0, 1.5)), push = Math.max(P.upMax, g * 2.2, padLoad), pull = P.latMax * TUBEP.padPull;
  const F = clamp(P.hoverK * stiff * (hov - c.h) - P.hoverC * Math.sqrt(stiff) * c.hd, -pull, push);
  c.hd += (F - aR) * h; c.h += c.hd * h;
  c.pressed = Math.max(0, aR - push); c.load = load;
  if (c.h < TUBEP.hmin) {
    c.h = TUBEP.hmin; c.hd = Math.max(0, c.hd);
    const press = clamp((c.pressed - TUBEP.scrape.from) / TUBEP.scrape.span, 0, 1);
    c.wall = press;
    if (c.v > 0) c.v = Math.max(0, c.v - TUBEP.scrape.mu * c.pressed * h); // (the scrape's friction)
    // (one knock for a scrape, not one for every step of it: a new one only after the pads were clear for a moment, or every few seconds of a long one; the grind goes on as c.wall, the rumble's continuous layer)
    const fresh = c.t - c.scrapeT > TUBEP.scrape.clear || c.t - c.hitT > TUBEP.scrape.every;
    if (press > 0.05) { if (fresh && c.t - c.hitT > TUBEP.scrape.gap && c.speed > 20) { c.hit = { kind: 'wall', impact: 14 + 70 * press, t: c.t }; c.hitT = c.t; c.v *= 1 - TUBEP.scrape.knock * press; ev.push({ type: 'knock', kind: 'wall', impact: c.hit.impact }); } c.scrapeT = c.t; }
  } else c.wall += (0 - c.wall) * (1 - Math.exp(-6 * h));
  c.s = wrapS(tube, c.s + (c.v / f) * h); c.sTotal += (c.v / f) * h;
  // where it is now, and what is there to hold it
  q = tube.tubeAt(c.s); w = wallAt(q, c.th);
  c.x = q.center[0] + w.off[0] + w.n[0] * c.h; c.y = q.center[1] + w.off[1] + w.n[1] * c.h; c.z = q.center[2] + w.off[2] + w.n[2] * c.h;
  c.up = w.n.slice(); c.fv = nrm(add(q.tangent, w.t, c.u / Math.max(40, Math.abs(c.v)) * 0.8)); c.section = q.span.kind;
  const ed = Math.abs(wrapPi(c.th)) - q.span.half;
  if (open) c.edge = ed;
  // off the edge of an open section, or the pads let go: in the air, with the speed it had
  if ((open && ed > 0.015) || c.h > hov + TUBEP.detach) {
    const lift = c.hd, t = q.tangent;
    c.air = true; c.airT = 0; c.launch = { t: c.t, speed: c.speed, kind: ed > 0.015 ? 'edge' : 'thrown' };
    c.vx = t[0] * c.v + w.t[0] * c.u + w.n[0] * lift; c.vy = t[1] * c.v + w.t[1] * c.u + w.n[1] * lift; c.vz = t[2] * c.v + w.t[2] * c.u + w.n[2] * lift; c.hd = 0;
    ev.push({ type: 'air', kind: c.launch.kind });
  }
  void inp;
}

/** In the air: the world's gravity, caught by the wall where it meets it; a fall where there is none. */
function airStep(c, tube, env, g, h, ev) {
  const P = c.P;
  c.airT += h;
  const d = Math.exp(-TUBEP.airDrag * h);
  c.vx *= d; c.vy *= d; c.vz = c.vz * d - g * h;
  c.x += c.vx * h; c.y += c.vy * h; c.z += c.vz * h;
  c.fv = nrm([c.vx, c.vy, c.vz]);
  // where it is in the tube: s from the nearest sample ahead of where it was, then where in the section and how far from the wall
  let sp = c.s, q = tube.tubeAt(sp);
  for (let it = 0; it < 3; it++) { const so = sectionOf(q, [c.x, c.y, c.z]); sp = wrapS(tube, sp + so.axial); q = tube.tubeAt(sp); }
  const so = sectionOf(q, [c.x, c.y, c.z]), th = so.theta, wl = wallAt(q, th), rw = Math.hypot(wl.X, wl.Y), dist = (1 - so.k) * rw; // (the distance to the wall along its ray, near enough)
  c.s = sp; c.th = th; c.alt = Math.max(0, dist);
  c.up = wl.n.slice(); c.section = q.span.kind;
  const wall = Math.abs(th) <= q.span.half;
  if (wall && so.k < 1.5 && dist <= c.hover - TUBEP.reach) {
    // caught: the speed along the wall carries on, the speed into it is a landing
    const e = [-wl.n[0], -wl.n[1], -wl.n[2]], vn = c.vx * e[0] + c.vy * e[1] + c.vz * e[2], vt = [c.vx - vn * e[0], c.vy - vn * e[1], c.vz - vn * e[2]], t = q.tangent;
    c.air = false; c.h = clamp(dist, TUBEP.hmin, c.hover + 1); c.hd = -Math.max(0, vn) * 0.25;
    c.v = dot(vt, t); c.u = dot(vt, wl.t);
    const into = Math.max(0, vn);
    c.landing = { t: c.t, vn: -into, air: c.airT, speed: c.speed }; c.landed = Math.max(c.landed, into);
    const keep = 1 - clamp(into * 0.004, 0, 0.12); c.v *= keep; c.u *= keep;
    if (into > TUBEP.land.crash) { c.hit = { kind: 'wall', impact: into, t: c.t }; c.hitT = c.t; ev.push({ type: 'knock', kind: 'wall', impact: into }); c.hull = Math.max(0, c.hull - clamp((into - 12) / 160, 0, 0.3) * P.crashHull); }
    else if (into > 6) { c.hit = { kind: 'ground', impact: into, t: c.t }; c.hitT = c.t; }
    ev.push({ type: 'land', impact: into, air: c.airT });
    c.fv = nrm(add(t, wl.t, c.u / Math.max(40, Math.abs(c.v)) * 0.8));
    c.x = q.center[0] + wl.off[0] + wl.n[0] * c.h; c.y = q.center[1] + wl.off[1] + wl.n[1] * c.h; c.z = q.center[2] + wl.off[2] + wl.n[2] * c.h;
    return;
  }
  const r = so.k > 1 ? 1e3 * (so.k - 1) + 1 : 0, outside = so.k > 1.3;
  // no wall for it: the ground, or too long out
  const gr = env.ground ? env.ground(c.x, c.y) : -1e9;
  c.ground = gr;
  if (!c.fell && (c.z < gr + 1.5 || (c.airT > TUBEP.fallTime && (!wall || outside)) || (so.k > 4 && r > 0))) { c.fell = c.z < gr + 1.5 ? 'ground' : 'open'; c.fellT = c.t; ev.push({ type: 'fell', kind: c.fell }); }
}

const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** Put the craft back on the line at s (theta 0), still, on the wall, with a little speed to carry (and the boost at least half): the race's respawn. */
export function putOn(c, tube, s, theta = 0) {
  c.s = wrapS(tube, s); c.th = theta; c.h = c.hover; c.hd = 0; c.v = 0; c.u = 0; c.air = false; c.airT = 0; c.fell = null; c.fellT = null; c.crash = 0; c.crashed = false; c.steer = 0; c.drifting = false; c.miniT = 0;
  c.vx = c.vy = c.vz = 0; c.speed = c.fwd = c.lat = c.slip = c.accel = 0; c.hull = Math.max(c.hull, 0.45); c.boost = Math.max(c.boost, 0.5); c.landing = null; c.hit = null; c.wall = 0; c.ov = 0; c.ovTotal = 0; c.ovPull = 0;
  place(c, tube);
  return c;
}

/** The world pose of the craft for drawing and the camera: { p, f, r, u } (the local frame: x east, y north, z up), the nose along the line (turned a little by a drift), up away from the wall, banked by its lean. */
export function poseOf(c) {
  let f = c.fv, u = c.up;
  f = nrm([f[0] - dot(f, u) * u[0], f[1] - dot(f, u) * u[1], f[2] - dot(f, u) * u[2]]);
  let r = cross(f, u);
  if (c.bank) { const b = c.bank, cb = Math.cos(b), sb = Math.sin(b); const r2 = add([r[0] * cb, r[1] * cb, r[2] * cb], u, sb), u2 = add([u[0] * cb, u[1] * cb, u[2] * cb], r, -sb); r = r2; u = u2; }
  return { p: [c.x, c.y, c.z], f, r, u };
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// ───────── power-ups ─────────
/** The power-ups on the line (tubetrack.js pickupsOf: every POWER.every m, an overcharge every third, off the loop; the track's own are its pickups). */
export const powerupsOf = (tube, seed = 0) => { void seed; return pickupsOf(tube, POWER.every); };
/** What a power-up does to the craft. grant (from powerGrant, a race's): the overcharge's own time and pull; none: the standard overcharge. */
export function applyPower(c, kind, grant) {
  if (kind === 'over') {
    const time = grant ? grant.time : POWER.over.time, pull = grant ? grant.pull : POWER.over.pull;
    const on = c.ov > 0; c.ov = Math.max(c.ov, time); c.ovTotal = c.ov; c.ovPull = on ? Math.max(c.ovPull || 0, pull) : pull; c.ovMax = Math.max(c.ovMax, c.speed);
  } else c.boost = 1;
}
const sm01 = (x) => Math.max(0, Math.min(1, x));
/** Where a racer stands for the power-ups: { place, n, gap (s behind the race leader, 0 for the leader), f (0 the front .. 1 the back: see POWER.catchup) }. racers: a race's (c.sTotal, place, out). */
export function powerStanding(racers, r) {
  const C = POWER.catchup, live = racers.filter((o) => !o.out), n = live.length;
  if (n < 2 || r.out) return { place: 1, n: Math.max(1, n), gap: 0, f: 0 };
  let lead = live[0]; for (const o of live) if (o.c.sTotal > lead.c.sTotal) lead = o; // (the one farthest along the line, not the order of the list)
  const gap = Math.max(0, (lead.c.sTotal - r.c.sTotal) / Math.max(C.leaderSpeed, lead.c.speed || 0));
  const behind = live.filter((o) => o !== r && o.c.sTotal > r.c.sTotal).length, place = 1 + behind;
  let f = C.gapWeight * sm01(gap / C.gapFull) + (1 - C.gapWeight) * (place - 1) / (n - 1);
  if (place === n) f = Math.max(f, C.lastMin);
  return { place, n, gap, f: sm01(f) };
}
/** What a crystal of this kind gives a racer who stands so (powerStanding): { kind: 'boost' | 'over', tier: 'refill' | 'weak' | 'catchup', time, pull, f }. jit (-1..1): the seeded shake of the time. A pure function of its arguments. */
export function powerGrant(kind, st, jit = 0) {
  const C = POWER.catchup;
  if (!st) return kind === 'over' ? { kind, tier: 'standard', time: POWER.over.time, pull: POWER.over.pull, f: 1 } : { kind: 'boost', tier: 'refill', time: 0, pull: 0, f: 0 };
  const f = st.f, rich = kind === 'over';
  if (f < C.refillBelow || (!rich && f < C.boostOverFrom)) return { kind: 'boost', tier: 'refill', time: 0, pull: 0, f };
  if (f < C.weakBelow) return { kind: 'over', tier: 'weak', time: C.weak.time, pull: C.weak.pull, f };
  const x = sm01((f - C.weakBelow) / (1 - C.weakBelow)) * (rich ? 1 : C.boostShare), k = 1 + C.jitter * jit;
  return { kind: 'over', tier: 'catchup', time: (C.min.time + (C.max.time - C.min.time) * x) * k, pull: C.min.pull + (C.max.pull - C.min.pull) * x, f };
}
/** Time on the power-ups: ones taken come back after POWER.respawn s (once a step, however many craft are racing). */
export function tickPowerups(list, dt) {
  for (const p of list) {
    if (p.back > 0) p.back = Math.max(0, p.back - dt);
    if (p.backs) for (const k in p.backs) { p.backs[k] -= dt; if (p.backs[k] <= 0) delete p.backs[k]; }
  }
}
/**
 * A racer takes the power-ups it is within reach of, FOR ITSELF: each racer has its own clock on each pickup, so one taken by a racer is gone only for that racer (the leader cannot deny the field).
 * The player's clock is p.back (the drawing and the tools read it); the rivals' are p.backs[id]. grantOf(p, r): what the pickup gives this racer (powerGrant), or none for the pickup's own kind.
 * Returns the events ({ type: 'power', kind (what it gave), tier, time, pull, f, id }).
 */
export function takePowerupsFor(list, r, grantOf) {
  const ev = [], c = r.c;
  if (c.fell) return ev;
  for (const p of list) {
    const left = r.player ? p.back : (p.backs && p.backs[r.id]) || 0;
    if (left > 0) continue;
    if (Math.hypot(c.x - p.p[0], c.y - p.p[1], c.z - p.p[2]) > POWER.reach) continue;
    if (r.player) p.back = POWER.respawn; else (p.backs || (p.backs = {}))[r.id] = POWER.respawn;
    const g = grantOf ? grantOf(p, r) : null, kind = g ? g.kind : p.kind;
    applyPower(c, kind, g && g.kind === 'over' ? g : null);
    ev.push({ type: 'power', kind, id: p.id, tier: g ? g.tier : 'standard', time: g ? g.time : kind === 'over' ? POWER.over.time : 0, pull: g ? g.pull : 0, f: g ? g.f : 0 });
  }
  return ev;
}
/** A craft takes the power-ups it is within reach of (none that is not there). Returns the events ({ type: 'power', kind, id }). */
export function takePowerups(list, c) {
  const ev = [];
  if (c.fell) return ev;
  for (const p of list) {
    if (p.back > 0) continue;
    if (Math.hypot(c.x - p.p[0], c.y - p.p[1], c.z - p.p[2]) <= POWER.reach) { p.back = POWER.respawn; applyPower(c, p.kind); ev.push({ type: 'power', kind: p.kind, id: p.id }); }
  }
  return ev;
}
/** One step of the power-ups for one craft: ones taken come back after POWER.respawn s; one the craft is within reach of is taken. Returns the events ({ type: 'power', kind, id }). */
export function stepPowerups(list, c, dt) {
  const ev = [];
  for (const p of list) {
    if (p.back > 0) { p.back = Math.max(0, p.back - dt); continue; }
    if (c.fell) continue;
    if (Math.hypot(c.x - p.p[0], c.y - p.p[1], c.z - p.p[2]) <= POWER.reach) { p.back = POWER.respawn; applyPower(c, p.kind); ev.push({ type: 'power', kind: p.kind, id: p.id }); }
  }
  return ev;
}
