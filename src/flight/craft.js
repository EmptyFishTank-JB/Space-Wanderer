// Flying the ship, the skiff and the rover in the system. Each craft lives in
// the frame of whatever dominates its space: free space round the star; a
// planet's frame (moving with it round the star), turning with its ground
// once you're within a few radii so the surface holds still under you; or the
// station's turning frame once you're through its slot. Normal space is six
// axes with flight assist: the throttle sets a speed and the thrusters hold
// it (they hold you up against a world's gravity too). Gravity drive is a
// different animal: always moving, its speed limited by how deep you are in a
// gravity well, building and falling away exponentially, and the ship turns
// like a liner. The warp drive charges before it takes you in;
// dropping out near the station leaves you a few km off its slot.
// Units: km, km/s, seconds. Attitudes are { f (fore), r (starboard), u (up) }
// with u = f × r, the same basis the cameras use. Pure: no DOM.
import { STATION_TYPES } from './stationtypes.js';
import { cityContact } from '../city/contact.js';
import { ringAt, ringDensity } from './rings.js';
/** How near a ring's plane (km), over its band, gravity drive drops you out. */
const RING_DROP_KM = 150;
/** How far off the plane (km) a drop into a ring leaves you: it's detected 150 km out, and the drop is carried on along the nose to here. */
export const RING_LAND_KM = 10;
/** A drop at a targeted resource site (or belt cluster) starts this far out (km) and glides in to SITE_END_KM, facing it. */
export const SITE_GLIDE_KM = 30;
export const SITE_END_KM = 5;
/** How near a site must be (km) for a drop to be made at it. */
export const SITE_RANGE_KM = 2500;
/** The site glide's speed (km/s) this far (km) out: 100 m/s at its end, brisker the farther out (1.4 km/s at its start). */
export const siteGlideSpeed = (d) => 0.1 + Math.max(0, d - SITE_END_KM) / 20;
import { airAt, airDrag, overPressure, giantDepth, PA_PER_BAR, DEEP_KM } from './atmosphere.js';
import { gustAt, couplingAt } from './giant-gusts.js';
import { aerostatsOf, aerostatNear, kindOf } from './aerostat.js';
import { redlineTick, redlineSteer, redlineAccel, redlineAir, hullPressureRate } from './redline.js'; // (the Redline Burn and the deep air: docs/redline/)
import { deckAt, padRoom, oceanSolidAt, localOf, SOLID_REACH } from './oceanstation.js';
import { surfaceAt, seaMaxM, bedAt } from './sea.js';
import { isLakeWorld, iceMarginM, thinIce, lakeWet, FREEBOARD_M } from './lakes.js';
import { floatStep, newFloat, floats } from './float.js';
import { liquidOf } from './liquid.js';
import { emitSplash, stepSplash } from './splash.js';
import { frontAngleFor, beetleWheelRadius, beetleStance } from './beetle-suspension.js';
import { inWorld, BEETLE_SCALE } from './beetle-scale.js';
import { roverWalkStep } from './roverwalk.js';
import { padState, stationPad, DOCK_TOL, deg } from './padview.js';
import { roverMeetsFlora, walkerMeetsFlora } from './flora-collide.js';
import { hasRocks, rockMeters, rockBlock, rockGlance, rockRide, ROCK } from './rockdrive.js';
import { versionOf, TERRAIN_V3 } from './terrain-version.js';
import { groundNormal } from './terrain-sample.js';
import { newRide, rideStep, tiltFrame, WHEELS } from './beetle-ride.js';
import { hash, strHash } from '../render/gfx.js';
import { padKey, padLoadOf, padTime, busyPads, occupied, queueStatus, waitersAhead, HOLD_S, CLEAR_S } from './padboard.js';
import { liftPose, visitLift, LIFT_TOTAL, travelOf } from './bays.js';
import { v3, rotate, relief, wetAt, nearestSurface, stationFrame, stationClear, inHangar, solid, PADS, STATION, FACES, octR, faceOf, padFrame, overPad, sizeOf, fitsPad, PAD_SIZES, SIZE_RANK, boulderTop } from './world3d.js';
/** A craft's size class (the pads it can use), from its hull's footprint. */
export const craftSize = (c) => sizeOf(c.spec.box[0] * 2, c.spec.box[1] * 2);

export const C_KMS = 299792.458;
// box: half extents (m) along fore, starboard, up; boxC: the box's center off the craft's origin (m);
// clear: how high the origin sits over the ground on its gear or wheels (km)
export const SPEC = {
  ship: { water: { reserve: 0.4, seaCode: 7, flood: 600 }, vmax: 0.26, boost: 0.46, rev: 0.1, accel: 0.045, lat: 0.06, rates: [0.75, 0.4, 1.3], sc: true, box: [70.5, 31, 13.7], boxC: [3, 0, 3.9], clear: 0.0098, name: 'the ship' },
  skiff: { water: { reserve: 0.3, seaCode: 4, flood: 60 }, vmax: 0.12, boost: 0.18, rev: 0.04, accel: 0.06, lat: 0.04, rates: [1.3, 0.9, 2.0], sc: false, box: [4, 3.2, 1.15], boxC: [0, 0, 0], clear: 0.00155, name: 'the skiff' },
  rover: { water: { reserve: -0.5, seaCode: 0, flood: 20, wade: 1.2, floats: false }, vmax: 0.025, rev: 0.008, accel: 0.006, turn: 0.7, box: [4.2, 2.05, 1.85], boxC: [-0.4, 0, 1.81], clear: 0.00002, name: 'the Trailglass Beetle' }, // (the Beetle: assets/vehicles/trailglass-beetle/, 8.31 x 4.05 x 3.62 m at its real size, the craft's origin where its tires meet the ground: the box is half-lengths, boxC its middle over that origin)
  suit: { vmax: 0.0016, run: 0.0042, box: [0.3, 0.3, 0.9], boxC: [0, 0, 0], clear: 0, name: 'your suit' },
};
export const CHARGE_S = 4;
export const FUEL_CHARGE = 0.004; // of a tank, to charge the warp drive
export const FUEL_SC = 0.0001; // of a tank a second in gravitational cruise: nearly three hours on a full tank (the jumps are what drink it)
export const MASS_LOCK_KM = 5;
export const TANK_T = 64; // the ship's tank, as the voyage's own (t)
export const JUMP_RANGE_LY = 36;
export const JUMP_CHARGE_S = 6;
export const HYPER_S = 10;
/** Fuel (of a tank) a hyperspace jump of d ly takes: the drive's own curve, 8 t at full range. */
export const jumpFuel = (d) => (8 * Math.min(1, d / JUMP_RANGE_LY) ** 2.45) / TANK_T;
// scooping: in the zone round a scoopable star (3.5 radii in at the Sun's surface temperature), fuel comes in faster the deeper you
// go, and so does the heat
const SCOOP_OUT = 3.5, SCOOP_IN = 1.3, SCOOP_MAX = 0.012, HEAT_IN = 0.055, COOL = 0.03;
/**
 * The star's heat goes by the light it sends you (the owner, 2026-12-26: heat by the star's surface temperature; docs/DECISIONS.md):
 * the flux at distance d from a star of radius R and surface temperature T is σT⁴ (R/d)², so it is told as the Sun-equivalent
 * distance, sunRadii = (d/R) (T☉/T)²: how many of its own radii from the Sun (T☉ 5,772 K) you'd be to feel the same. The heat's
 * curve is the one the game always had, in those radii, so a star at the Sun's temperature heats exactly as before at every
 * distance; a 3,600 K red supergiant is 2.6 times gentler in radii (Betelgeuse never overheats you outside its push), a
 * 12,100 K blue supergiant 4.4 times harsher. Past the Sun's push (HEAT_NEAR radii) the flux grows on as (HEAT_NEAR/sunRadii)²
 * (only a star hotter than the Sun gets you there), held to HEAT_MAX times.
 * The emergency drop (dropAltitude) and the star's push (STAR_PUSH) stay by radius.
 */
export const T_SUN_K = 5772, HEAT_NEAR = 1.15, HEAT_MAX = 25, STAR_PUSH = 1.15;
/** A star's surface temperature (K): its record's (0 for a black hole, which sends no light), else the Sun's (a scene without one heats as it always did). */
export const starTempK = (star) => { const T = star ? (star.b && star.b.tempK != null ? star.b.tempK : star.tempK) : null; return T == null || !Number.isFinite(T) ? T_SUN_K : Math.max(0, T); };
/** The Sun-equivalent distance (in the Sun's radii) of a point dRadii of a star's radii from it: the same flux (Infinity for a star with no light). */
export const sunRadii = (star, dRadii) => { const T = starTempK(star); return T > 0 ? dRadii * (T_SUN_K / T) ** 2 : Infinity; };
/** How deep into the heat a Sun-equivalent distance is, 0 (out past SCOOP_OUT) to 1 (SCOOP_IN and in). */
const heatDepth = (de) => (de < SCOOP_OUT ? Math.min(1, Math.max(0, (SCOOP_OUT - de) / (SCOOP_OUT - SCOOP_IN))) : 0);
/** The star's heat a second (of the ship's heat, before what it sheds) at dRadii of its radii: HEAT_IN at the Sun's SCOOP_IN. */
export function starHeatIn(star, dRadii) {
  const de = sunRadii(star, dRadii), h = heatDepth(de);
  return HEAT_IN * h * h * h * Math.min(HEAT_MAX, Math.max(1, (HEAT_NEAR / Math.max(de, 1e-9)) ** 2));
}
/** The share of the heat the hull keeps in (1 - hot/2 of the cooling works): heatDepth's at the same flux. */
export const starHeatDepth = (star, dRadii) => heatDepth(sunRadii(star, dRadii));
/**
 * How deep in the scoop's zone dRadii is (0..1). A star hotter than the Sun is scooped where its heat is (the same flux, from
 * farther out); a cooler one where it always was, by radius (the scoop takes the corona, which every star has close in: no star
 * that could be scooped stops being so, and a red supergiant is scooped with little heat).
 */
export const scoopDepth = (star, dRadii) => { const T = starTempK(star); return T > 0 ? heatDepth(dRadii * Math.min(1, (T_SUN_K / T) ** 2)) : 0; };
/** The ship's heat a second at dRadii from a star, holding still, with its normal cooling (positive: it heats). */
export const netStarHeat = (star, dRadii) => starHeatIn(star, dRadii) - COOL * (1 - starHeatDepth(star, dRadii) * 0.5);
export const DROP_KM = 25; // near the station at under this distance and SAFE_DROP_KMS: a safe drop, where you are
export const SAFE_DROP_KMS = 12;
/** The nearest a safe drop leaves you (km): clear of the station's structure, however it's built. */
export const safeDropMin = (st) => Math.max(4, stationReach(st) + 1.5);

/**
 * An attitude from a forward and an up: { f, r, u }, r to the right as you look along f with u up, a right-handed
 * frame (r = f × u), so the view's left and right are the real world's and not its mirror image (Earth's continents,
 * the real sky). The turning below goes by each frame's own hand (hand()), so one made the old way (r = u × f, from
 * an old save) turns as it always did until it's squared again.
 */
const ortho = (f, u) => { f = v3.norm(f); const r = v3.norm(v3.cross(f, u)); return { f, r, u: v3.cross(r, f) }; };
/** A frame's hand: -1 for a right-handed one (r = f × u, as ortho makes them), +1 for the old left-handed kind. */
export const hand = (c) => (v3.dot(v3.cross(c.u, c.f), c.r) >= 0 ? 1 : -1);

/** A craft at a frame position and attitude. */
// ───────── lining up a jump ─────────
/** How near the nose must point at the jump star to start the charge (rad, about 7°), and to keep it (12°). */
export const JUMP_ALIGN = 0.12, JUMP_HOLD = 0.21;
/** Which way a star lies from a system, as the sky draws it: a unit vector in the system's frame. */
export function jumpDir(fromPos, toPos) { return v3.norm(v3.sub(toPos, fromPos)); }
/** The first thing on the line from P out toward a jump star: a world or the star ({ name, id, t km }), or the station; null if clear. */
export function jumpBlock(scene, P, dir) {
  let best = null;
  const hit = (c, R, name, id) => { const d = v3.sub(c, P), t = v3.dot(d, dir); if (t > 0 && v3.len(v3.sub(d, v3.mul(dir, t))) < R && (!best || t < best.t)) best = { name, id, t }; };
  for (const b of scene.bodies) hit(b.c, b.R * 1.001, b.name, b.id);
  if (scene.station) hit(scene.station.c, Math.max((STATION.R * 1.6) / 1000, stationReach(scene.station)), scene.station.name, 'station');
  return best;
}
/** How far a station's structure reaches from its middle (km). */
const stationReach = (st) => (STATION_TYPES[st.type] || STATION_TYPES.drum).reach;
/** For a craft with a jump target: how far its nose is off the star (rad), and what's in the way. Null with no target (or no way to it known). */
export function jumpCheck(scene, c) {
  if (!c.jumpTo || !c.jumpTo.dir) return null;
  const w = worldOf(scene, c), dir = c.jumpTo.dir;
  return { off: Math.acos(Math.max(-1, Math.min(1, v3.dot(w.f, dir)))), block: jumpBlock(scene, w.p, dir), dir };
}

/**
 * The power distributor [systems, engines, weapons], kept in half pips (12 in all, at most 8 to one) but moved a
 * whole pip at a time: a pip to one comes from whichever of the others has most; of two with the same, the one
 * that was given a pip first (longest ago). c.pipAt: when each was last given one (a count).
 */
export function addPip(c, i) {
  let P = (c.pips || [4, 4, 4]).slice();
  if (P.some((v) => v % 2)) P = [4, 4, 4]; // (half pips from before: balanced again)
  if (P[i] >= 8) { c.pips = P; return P; }
  const at = c.pipAt || [0, 0, 0];
  const from = [0, 1, 2].filter((j) => j !== i && P[j] >= 2).sort((a, b) => P[b] - P[a] || at[a] - at[b] || a - b)[0];
  if (from == null) { c.pips = P; return P; }
  P[from] -= 2; P[i] += 2;
  c.pipSeq = (c.pipSeq || 0) + 1;
  c.pipAt = at.slice(); c.pipAt[i] = c.pipSeq;
  c.pips = P;
  return P;
}

/** A boost lasts BOOST_S seconds and takes BOOST_COOL more to recharge. */
export const BOOST_S = 3, BOOST_COOL = 3;

export function makeCraft(kind, pos, f = [1, 0, 0], u = [0, 0, 1], fr = { kind: 'star' }) {
  const b = ortho(f, u);
  return { kind, spec: SPEC[kind], fr, p: pos.slice(), v: [0, 0, 0], f: b.f, r: b.r, u: b.u, rot: [0, 0, 0], throttle: 0, mode: kind === 'rover' ? 'ground' : 'normal', sc: 0, charge: 0, gear: kind !== 'ship', boostT: 0, dock: null, msg: null, msgT: 0, shake: 0, flash: 0, speedRover: 0 };
}

// ───────── frames ─────────
/** Frame → world: a point, and a direction. */
export function toWorld(scene, fr, p) {
  if (fr.kind === 'star') return p.slice();
  if (fr.kind === 'station') { const s = stationFrame(scene.station, scene.t); return v3.add(s.c, v3.add(v3.add(v3.mul(s.f, p[0]), v3.mul(s.r, p[1])), v3.mul(s.u, p[2]))); }
  const b = scene.byId[fr.id];
  return v3.add(b.c, fr.kind === 'spin' ? rotate(p, b.axis, b.spin) : p);
}
export function dirToWorld(scene, fr, d) {
  if (fr.kind === 'star' || fr.kind === 'body') return d.slice();
  if (fr.kind === 'station') { const s = stationFrame(scene.station, scene.t); return v3.add(v3.add(v3.mul(s.f, d[0]), v3.mul(s.r, d[1])), v3.mul(s.u, d[2])); }
  const b = scene.byId[fr.id];
  return rotate(d, b.axis, b.spin);
}
export function fromWorld(scene, fr, p) {
  if (fr.kind === 'star') return p.slice();
  if (fr.kind === 'station') { const s = stationFrame(scene.station, scene.t); const d = v3.sub(p, s.c); return [v3.dot(d, s.f), v3.dot(d, s.r), v3.dot(d, s.u)]; }
  const b = scene.byId[fr.id], d = v3.sub(p, b.c);
  return fr.kind === 'spin' ? rotate(d, b.axis, -b.spin) : d;
}
export function dirFromWorld(scene, fr, d) {
  if (fr.kind === 'star' || fr.kind === 'body') return d.slice();
  if (fr.kind === 'station') { const s = stationFrame(scene.station, scene.t); return [v3.dot(d, s.f), v3.dot(d, s.r), v3.dot(d, s.u)]; }
  const b = scene.byId[fr.id];
  return rotate(d, b.axis, -b.spin);
}
const sameFrame = (a, b) => a.kind === b.kind && a.id === b.id;

/** Move a craft into another frame, keeping where it is and which way it points. */
export function rehome(scene, c, fr) {
  if (sameFrame(c.fr, fr)) return;
  const P = toWorld(scene, c.fr, c.p), V = dirToWorld(scene, c.fr, c.v), F = dirToWorld(scene, c.fr, c.f), U = dirToWorld(scene, c.fr, c.u);
  c.fr = fr;
  c.p = fromWorld(scene, fr, P); c.v = dirFromWorld(scene, fr, V);
  const b = ortho(dirFromWorld(scene, fr, F), dirFromWorld(scene, fr, U));
  c.f = b.f; c.r = b.r; c.u = b.u;
}

/**
 * Which frame a craft should be in: the station's inside it; near the station,
 * its host world's (where the station holds still); near a world's ground,
 * turning with it; near a world, moving with it; else the star's.
 */
function frameFor(scene, c, W) {
  if (c.fr.kind === 'station') return c.fr; // left only by flying back out through the slot (stationContact)
  return openFrame(scene, W);
}
/** The frame for a point outside the station: as frameFor, for a craft that isn't inside. */
function openFrame(scene, W) {
  const st = scene.station;
  if (st && v3.len(v3.sub(W, st.c)) < 60) return { kind: 'body', id: st.host };
  const near = nearestSurface(scene, W);
  if (near.body && near.body.kind !== 'star') {
    const d = near.d;
    if (solid(near.body) && d < near.body.R * 0.5) return { kind: 'spin', id: near.body.id };
    // a giant: turning with its clouds near them, so its weather holds still round you and only its winds move you
    if (!solid(near.body) && d < Math.min(near.body.R * 0.05, 8000)) return { kind: 'spin', id: near.body.id };
    if (d < near.body.R * 40) return { kind: 'body', id: near.body.id };
  }
  return { kind: 'star' };
}

/** World-space position and attitude of a craft, for drawing. */
export function worldOf(scene, c) {
  return { p: toWorld(scene, c.fr, c.p), f: dirToWorld(scene, c.fr, c.f), r: dirToWorld(scene, c.fr, c.r), u: dirToWorld(scene, c.fr, c.u) };
}

/** A craft's altitude over the world it's turning with (km), the ground's up, and that world; null away from any ground. */
export function altitude(scene, c) {
  if (c.fr.kind !== 'spin') return null;
  const body = scene.byId[c.fr.id], n = v3.norm(c.p);
  const deck = deckAt(scene, body, n); // (over an ocean station's pad, the pad's deck)
  return { body, n, alt: v3.len(c.p) - body.R - (deck ? deck.h : relief(body, n)) - c.spec.clear, vs: v3.dot(c.v, n) };
}

let sayHook = null;
/** Hear what a craft says (f(c, text, secs)): the pilot hands its own craft's lines to the message log (src/flight/msglog.js); null to stop. */
export const onCraftSay = (f) => { sayHook = typeof f === 'function' ? f : null; };
const say = (c, m, t = 3) => { c.msg = m; c.msgT = t; if (sayHook) sayHook(c, m, t); };
/** A transition the HUD banners (src/flight/transitions.js `transitionOf`): the last one of this step, read and cleared by the pilot. Its sentence is still said, for the log; no rule changes with it. */
const event = (c, kind, facts) => { c.event = { kind, ...facts }; };
/** Square a craft's attitude again, keeping its hand (a right-handed frame stays so; an old one stays as it was). */
export const square = (c) => { const h = hand(c), b = ortho(c.f, c.u); c.f = b.f; c.u = b.u; c.r = h > 0 ? v3.mul(b.r, -1) : b.r; };
export const turn = (c, axis, a) => { c.f = rotate(c.f, axis, a); c.r = rotate(c.r, axis, a); c.u = rotate(c.u, axis, a); square(c); };

/** The gravity drive speed limit here (km/s): how deep in a gravity well, and how near the station. */
export function wellLimit(scene, W) {
  const near = nearestSurface(scene, W);
  let lim = near.d / 4;
  if (scene.station) lim = Math.min(lim, v3.len(v3.sub(W, scene.station.c)) / 3);
  return Math.max(scFloor(scene, W), Math.min(2001 * C_KMS, lim));
}
/** The slowest gravity drive goes here: 30 km/s in open space, less down a world's well or near the station, so you can come in close. */
function scFloor(scene, W) {
  const near = nearestSurface(scene, W), dst = scene.station ? v3.len(v3.sub(W, scene.station.c)) : Infinity;
  return Math.min(30, Math.max(0.6, Math.min(near.d, dst) / 5));
}
/** The altitude gravity drive needs over the nearest world: { body, alt (km), min (km), below }. */
export function scCeiling(scene, W) {
  const near = nearestSurface(scene, W);
  if (!near.body) return { body: null, alt: Infinity, min: 0, below: false };
  const min = dropAltitude(near.body) * 1.15;
  return { body: near.body, alt: near.d, min, below: near.d < min };
}
/** How low over a world gravity drive holds before it drops you (km). */
export function dropAltitude(b) {
  if (b.kind === 'star') return b.R * 0.3;
  return solid(b) ? Math.max(6, b.R * 0.0015) : Math.max(60, b.R * 0.0006); // (a giant: a little over its haze, to fly down into it)
}

/**
 * One step. input: { pitch, yaw, roll (−1..1; pitch + nose up, yaw + to
 * starboard, roll + starboard wing down), up, side (−1..1), boost, sc
 * (toggle), gear (toggle), launch }. The throttle is the craft's own setting
 * (c.throttle, −0.4..1). scene.t is the session time (s), for the station.
 */
export function flyStep(scene, c, input, dt) {
  if (c.msgT > 0) c.msgT -= dt;
  if (c.liftOffT > 0) c.liftOffT -= dt; // (the lift-off's grace: see the launch below and groundContact)
  c.shake = Math.max(0, c.shake - dt);
  c.flash = Math.max(0, c.flash - dt);
  if (c.kind === 'rover') return drive(scene, c, input, dt);
  if (c.kind === 'suit') { if (c.inRover && c.roverRef) { c.stepOut = roverWalkStep(scene, c, input, dt); return; } return walkStep(scene, c, input, dt); } // (in the Beetle's cabin: its own floor, src/flight/roverwalk.js)
  if (c.mode === 'hyper') { c.hyperT = (c.hyperT || 0) + dt; return; } // in the tunnel: the controller brings you out
  if (c.cross) { if (input.sc) c.crossCancel = true; return; } // a gravity cross flies the ship (gravity-cross.js); the drive's key asks it to stop
  const S = c.spec, air0 = c.air;
  c.air = null; c.gust = null; // (the air round you: set again below if you're in a giant's)
  // ── the hyperspace drive: a target star, a longer charge, then away ──
  if (input.jump && S.sc && c.jumpTo && c.jumpTo.cross && c.jcharge == null) {
    // a gravity cross target (gravity-cross.js): no charge, the gravity drive carries the ship across. In normal space J charges the
    // gravity drive first (J again once it's engaged); lined up in gravitational cruise, J sets off
    const jc = jumpCheck(scene, c), nm = c.jumpTo.name;
    if (c.mode === 'normal') input = { ...input, jump: false, sc: true };
    else if (c.mode !== 'gravity') { input = { ...input, jump: false }; say(c, c.mode === 'charging' ? 'The gravity drive is charging: J again once it is engaged' : 'Not from here'); }
    else {
      input = { ...input, jump: false };
      if (c.fuel !== undefined && c.fuel < c.jumpTo.fuel) say(c, `Not enough fuel to cross to ${nm}: it takes ${Math.ceil(c.jumpTo.fuel * 100)}%`);
      else if (jc && jc.off > JUMP_ALIGN) say(c, `Face ${nm} to cross: ${Math.round((jc.off * 180) / Math.PI)} degrees off. Turn to the marker`, 3);
      else if (jc && jc.block) say(c, `${jc.block.name} is in the way of ${nm}: fly round it`, 3);
      else { c.crossGo = true; say(c, `Gravity cross to ${nm}`, 3); event(c, 'cross', { name: nm }); }
    }
  }
  if (input.jump && S.sc) {
    const W0 = toWorld(scene, c.fr, c.p);
    if (c.jcharge != null) { c.jcharge = null; say(c, 'Hyperspace jump cancelled', 1.5); }
    else if (!c.jumpTo) say(c, 'No jump target: pick a star on the galaxy map (3)');
    else if (c.mode !== 'normal' && c.mode !== 'gravity') say(c, c.mode === 'charging' ? 'The drive is charging for gravity drive' : c.mode === 'glide' ? 'Not while gliding: the glide ends by itself near the target' : 'Not from here');
    else if (c.fr.kind === 'station' || (scene.station && v3.len(v3.sub(W0, scene.station.c)) < MASS_LOCK_KM)) say(c, 'Mass locked: clear of the station first');
    else if (c.gear) say(c, 'Raise the landing gear first (L)');
    else if (c.fuel !== undefined && c.fuel < c.jumpTo.fuel) say(c, `Not enough fuel for ${c.jumpTo.name}: it takes ${Math.ceil(c.jumpTo.fuel * 100)}%`);
    else {
      // face the star, with nothing in the way
      const jc = jumpCheck(scene, c);
      if (jc && jc.off > JUMP_ALIGN) say(c, `Face ${c.jumpTo.name} to jump: ${Math.round((jc.off * 180) / Math.PI)} degrees off. Turn to the jump marker`, 3);
      else if (jc && jc.block) say(c, `${jc.block.name} is in the way of ${c.jumpTo.name}: fly round it`, 3);
      else { c.jcharge = 0; say(c, `Hyperspace jump to ${c.jumpTo.name}: charging. Hold her steady`, JUMP_CHARGE_S); }
    }
  }
  if (c.jcharge != null) {
    // swing off the star, or let something come between, and the charge is lost
    const jc = jumpCheck(scene, c);
    if (jc && jc.off > JUMP_HOLD) { c.jcharge = null; say(c, `Lost the line to ${c.jumpTo.name}: jump cancelled`, 2.5); }
    else if (jc && jc.block) { c.jcharge = null; say(c, `${jc.block.name} came between: jump cancelled`, 2.5); }
  }
  if (c.jcharge != null) {
    c.jcharge += dt;
    c.shake = Math.max(c.shake, 0.25 * c.jcharge / JUMP_CHARGE_S);
    if (c.jcharge >= JUMP_CHARGE_S) {
      c.jcharge = null; c.mode = 'hyper'; c.hyperT = 0; c.flash = 0.8; c.v = [0, 0, 0];
      if (c.fuel !== undefined) c.fuel = Math.max(0, c.fuel - c.jumpTo.fuel);
      return;
    }
  }
  // ── scooping, and the heat that comes with it ──
  if (c.fuel !== undefined) {
    const star = scene.star, d = v3.len(toWorld(scene, c.fr, c.p)) / star.R;
    const k = star.scoopable ? scoopDepth(star, d) : 0; // (by the star's light for a star hotter than the Sun, by radius for a cooler one)
    c.scoop = (c.mode === 'gravity' || c.mode === 'normal') && !(c.off && c.off.scoop) && !(c.redline && c.redline.on) ? Math.max(k, air0 ? air0.skim : 0) : 0; // the fuel scoop switched off scoops nothing; a giant's air skims
    if (c.scoop > 0 && c.fuel < 1) c.fuel = Math.min(1, c.fuel + SCOOP_MAX * (c.scoopK ?? 1) * c.scoop * c.scoop * dt);
    const hot = starHeatDepth(star, d), heatIn = starHeatIn(star, d); // (by the light it sends: its surface temperature and how big it looks)
    // the star's heat while scooping, and what the ship makes itself (c.heatIn: the guns, a shield cell), against what it sheds:
    // little under silent running, a lot with a heat sink just thrown
    const shed = COOL * (c.silent ? 0.06 : 1) * (c.sinkUntil > scene.t ? 5 : 1);
    c.heat = Math.max(0, Math.min(1.2, (c.heat || 0) + (heatIn + (c.heatIn || 0) - shed * (1 - hot * 0.5)) * dt));
    if (c.heat >= 1) { c.burn = (c.burn || 0) + dt; c.impact = 0; c.overheat = true; if (Math.floor(c.burn * 2) !== Math.floor((c.burn - dt) * 2)) say(c, c.redline && c.redline.on ? 'Heat critical: cut the burn' : 'Heat critical: pull away from the star', 1.5); }
    else c.overheat = false;
  }
  let W = toWorld(scene, c.fr, c.p);
  // the right frame for where we are
  const want = frameFor(scene, c, W);
  if (!sameFrame(want, c.fr) && c.mode !== 'landed' && c.mode !== 'docked' && c.mode !== 'glide') rehome(scene, c, want); // (a glide keeps to its world's turning frame)
  if (input.gear) {
    if (c.mode === 'glide') say(c, 'No gear in the glide: it comes down after', 1.5);
    else { c.gear = !c.gear; say(c, c.gear ? 'Landing gear down' : 'Landing gear up', 1.5); event(c, c.gear ? 'gearDown' : 'gearUp'); }
  }
  // docked or landed, only a deliberate launch takes it up: the throttle and the thrusters do nothing there
  if (c.mode === 'docked') {
    const L = c.lift;
    if (L && !L.settled) {
      // the pad's lift is moving the ship (bays.js): pressing launch again skips the rest of it; collisions are off while it runs
      if (input.launch || c.liftSkip) L.skip = true;
      liftStep(scene, c);
      if (L.settled && L.dir === 'up') { c.lift = null; c.liftLaunch = true; } else return;
    } else if (L && L.settled && L.dir === 'down' && input.launch) {
      // down in its bay: the launch begins with the pad rising, and the hatch opening above
      c.lift = { dir: 'up', t0: scene.t, pad: L.pad, p0: L.p0, skip: !!c.liftSkip };
      say(c, 'Hatch opening: the pad is rising', 4);
      return;
    }
    if (input.launch || c.liftLaunch) { c.liftLaunch = false; c.mode = 'normal'; c.v = v3.mul(c.u, 0.012); if (c.dock && scene.station) c.padRel = { pad: c.dock, from: c.dockT, until: padTime(scene) }; c.dock = null; c.lift = null; // (up off the pad: its own up, whichever face it's
      say(c, 'Launching: up off the pad, then out through the slot', 4); event(c, 'launch', { pad: c.padRel && c.padRel.pad }); }
    else return;
  }
  if (c.mode === 'landed' && c.afloat) {
    // set down on the water (WATER LANDING): it floats by its buoyancy (float.js) until launched
    const body = c.fr.kind === 'spin' && scene.byId[c.fr.id];
    if (input.launch) { c.afloat = false; c.float = null; c.mode = 'normal'; c.gear = false; c.liftOffT = 1; c.v = v3.mul(v3.norm(c.p), 0.006); say(c, 'Lifting off the water: gear up', 1.5); // (the gear up, or WATER LANDING would let it down again)
 event(c, 'liftoff'); }
    else { if (body) floatOn(scene, body, c, dt); return; }
  }
  if (c.mode === 'landed') {
    if (input.launch) { c.mode = 'normal'; c.liftOffT = 1; /* (a second of grace: resting on a slope the hull's feet are a little under the ground's mean height, and the same step's ground contact set it down again, so SHIFT+L did nothing unless the up thruster was held: found by the golden run) */ c.v = v3.mul(c.u, 0.01); if (c.atBase) { c.atBase = null; c.dockBase = null; } c.atSpire = null; c.dockSpire = null; c.spireId = null; c.tubeT = 0; say(c, 'Lifting off', 1.5); event(c, 'liftoff'); }
    else {
      // down on an aerostat's pad: the air round you still read (pressure, wind), the ship held where it stands
      const lb = c.fr.kind === 'spin' && scene.byId[c.fr.id];
      if (lb && !solid(lb)) { const p0 = c.p, v0 = c.v; airStep(scene, c, 0, lb); c.p = p0; c.v = v0; }
      return;
    }
  }
  // gliding down to a target on a world: its own motion, the stick steering it and nothing else
  if (c.mode === 'glide') return glideStep(scene, c, input, dt);
  // ── the warp drive ──
  if (input.sc) {
    if (!S.sc) say(c, `${S.name[0].toUpperCase()}${S.name.slice(1)} has no warp drive`);
    else if (c.mode === 'gravity') dropOut(scene, c, W);
    else if (c.mode === 'charging') { c.mode = 'normal'; say(c, 'Warp charge cancelled', 1.5); }
    else if (c.warpCool > scene.t) say(c, `The warp drive is cooling: ${Math.ceil(c.warpCool - scene.t)} s`);
    else if (c.fr.kind === 'station') say(c, 'Mass locked: inside the station');
    else if (scene.station && v3.len(v3.sub(W, scene.station.c)) < MASS_LOCK_KM) say(c, 'Mass locked: too close to the station');
    else if (c.gear) say(c, 'Raise the landing gear first (L)');
    else if (c.fuel !== undefined && c.fuel < FUEL_CHARGE * (S.fuelK ?? 1)) say(c, 'Not enough fuel to charge the warp drive');
    else if (scCeiling(scene, W).below) { const s2 = scCeiling(scene, W); say(c, `Too low for gravity drive: climb above ${s2.min < 10 ? s2.min.toFixed(1) : Math.round(s2.min)} km`); }
    else { c.mode = 'charging'; c.charge = 0; say(c, 'Warp drive charging', CHARGE_S); }
  }
  if (c.mode === 'charging') {
    c.charge += dt;
    c.shake = Math.max(c.shake, 0.15 * c.charge / CHARGE_S);
    if (c.charge >= CHARGE_S) {
      // gravity drive speeds are through the nearest world's frame (it moves with that world round the star), or the star's
      c.mode = 'gravity'; c.sc = scFloor(scene, W); c.v = [0, 0, 0]; c.shake = 0.7; c.flash = 0.6; c.throttle = Math.max(0, c.throttle);
      if (c.fuel !== undefined) c.fuel = Math.max(0, c.fuel - FUEL_CHARGE * (S.fuelK ?? 1)); // a smaller tank: a bigger share of it
      c.dock = null;
      say(c, 'Gravity drive engaged', 1.5); event(c, 'gravity');
    }
  }
  // the Redline Burn (redline.js): the keys' request, its clocks, heat, fuel, parts and tumble; then the stick as the autopilot, the air and a damaged thruster change it
  if (c.kind === 'ship' && (c.mode === 'normal' || c.rlAsk || (c.redline && c.redline.on))) { redlineTick(scene, c, input, dt, say); if (c.mode === 'normal') input = redlineSteer(c, input); }
  // ── turning: flight assist damps it; gravity drive turns slowly ──
  // with flight assist off (normal space only), the stick fires the attitude thrusters and the turn carries on until you stop it
  const k = c.mode === 'gravity' ? 0.38 : 1, faOff = c.faOff && c.mode === 'normal';
  const target = [input.pitch * S.rates[0] * k, input.yaw * S.rates[1] * k, input.roll * S.rates[2] * k];
  if (c.redline && c.redline.tumble && c.mode === 'normal') c.rot = c.redline.tumble.w.slice(); // (tumbling: the spin, whatever flight assist would do)
  else if (faOff) for (let i = 0; i < 3; i++) c.rot[i] = Math.max(-S.rates[i] * 1.2, Math.min(S.rates[i] * 1.2, c.rot[i] + target[i] * 1.6 * dt));
  else for (let i = 0; i < 3; i++) c.rot[i] += (target[i] - c.rot[i]) * Math.min(1, dt * (c.mode === 'gravity' ? 2.2 : 4.5));
  // (pitch up toward u, yaw toward r, roll the right side down, whichever hand the frame is)
  { const h = hand(c); turn(c, c.r, -h * c.rot[0] * dt); turn(c, c.u, h * c.rot[1] * dt); turn(c, c.f, -h * c.rot[2] * dt); }
  // inside a station, flight assist's rotational correction: let go of pitch and roll and the ship levels itself
  // to the station (it turns with it already, in its frame), so it lines up with the tunnel and the pads
  // (to the slot, near the axis and in the tunnel; out over a face of the hangar, to that face, its pads' up)
  if (c.fr.kind === 'station' && c.mode === 'normal' && !faOff && c.rotCorr !== false && Math.abs(input.pitch || 0) < 0.05 && Math.abs(input.roll || 0) < 0.05) {
    const Q = c.p.map((x) => x * 1000), axial = !inHangar(Q) || Q[0] > STATION.hangar.x[1] - 160 || octR(Q[1], Q[2]) < 150;
    const up = axial ? [0, 0, 1] : v3.mul(FACES[faceOf(Q[1], Q[2])], -1);
    if (Math.abs(v3.dot(c.f, up)) < 0.9) {
      const ax = v3.cross(c.u, up), sn = v3.len(ax);
      if (sn > 1e-5) turn(c, v3.mul(ax, 1 / sn), Math.min(Math.asin(Math.min(1, sn)), 0.4 * dt));
    }
  }
  if (c.mode === 'gravity' && c.fuel !== undefined) {
    c.fuel = Math.max(0, c.fuel - FUEL_SC * (S.fuelK ?? 1) * dt);
    if (c.fuel <= 0) { dropOut(scene, c, W, 'Fuel exhausted: dropped to normal space'); return; }
  }
  if (c.mode === 'gravity') {
    // always moving; the well limits how fast; speed builds and falls away exponentially
    if (c.throttle < 0) c.throttle = 0;
    const lim = wellLimit(scene, W), floor = scFloor(scene, W), goal = Math.max(floor, c.throttle * lim);
    c.scLim = lim; // (for the speed bar: how fast the throttle would take you here)
    const ln = Math.log(c.sc), lg = Math.log(goal);
    c.sc = Math.exp(ln + Math.max(-1.6 * dt, Math.min(0.75 * dt, lg - ln)));
    const W0 = W;
    c.p = v3.add(c.p, v3.mul(c.f, c.sc * dt));
    W = toWorld(scene, c.fr, c.p);
    const near = nearestSurface(scene, W);
    if (near.body && near.d < dropAltitude(near.body)) {
      // down to a world's drop altitude with the target on it, and heading for it: a glide down to it instead
      const gl = near.body.kind !== 'star' ? glideFrom(scene, c, near.body) : null;
      if (gl) startGlide(scene, c, near.body, gl);
      else dropOut(scene, c, W, near.body.kind === 'star' ? 'Too close to the star: emergency drop' : `Dropped out over ${near.body.name}`);
    }
    // coming in on the station too close for gravity drive: dropped out, clear of it
    else if (scene.station && v3.len(v3.sub(W, scene.station.c)) < safeDropMin(scene.station)) dropOut(scene, c, W);
    // a targeted resource site (or cluster) passed within the glide's start on the way: the site drop, short of it
    else if (siteTarget(c) && segDist(W0, W, c.glideTo.p) < SITE_GLIDE_KM) dropOut(scene, c, W, null, { from: W0 });
    // into a world's rings, closing on their plane over the band: dropped out short of them (as at a world); heading
    // away from the plane (out of a ring you were in) you're let go. The drop is where the line meets the plane's
    // RING_LAND_KM, not where the ring was first noticed (150 km out); at a targeted site it's the site glide
    else {
      const rg = ringAt(scene, W, RING_DROP_KM);
      if (rg && ringDensity(rg.ring, rg.rr) > 0.02) {
        const fw = dirToWorld(scene, c.fr, c.f), dz = v3.dot(fw, rg.ring.axis), closing = dz * Math.sign(rg.z || 1) < 0;
        if (closing) {
          const label = `Too close to ${rg.ring.nameAt ? rg.ring.nameAt(rg.rr) : rg.ring.name}: dropped out`;
          const az = Math.abs(rg.z), s = az > RING_LAND_KM ? Math.min(600, (az - RING_LAND_KM) / Math.max(0.02, Math.abs(dz))) : 0;
          const Wp = v3.add(W, v3.mul(fw, s));
          c.p = fromWorld(scene, c.fr, Wp);
          dropOut(scene, c, Wp, label, { ring: true, from: W0 });
        }
      }
    }
    return;
  }
  // ── normal space: thrusters hold the speed the throttle asks for ──
  // a boost: a kick, then every thruster flat out forward whatever the throttle, for a few seconds; then it recharges
  c.boostCD = Math.max(0, (c.boostCD || 0) - dt);
  if (input.boost && c.boostT <= 0 && c.boostCD <= 0 && !(c.redline && c.redline.on)) { // (not while a Redline Burn runs: the drive is already past its limit, redline.js)
    const eng = (c.pips || [4, 4, 4])[1];
    c.boostT = BOOST_S; c.boostCD = BOOST_S + BOOST_COOL * (1.4 - 0.1 * eng); c.boosts = (c.boosts || 0) + 1; // engines' power recharges it sooner
    if (c.heat !== undefined || c.fuel !== undefined) c.heat = (c.heat || 0) + 0.1; // the boost's kick heats the ship
    c.v = v3.add(c.v, v3.mul(c.f, S.boost * 0.4)); c.shake = Math.max(c.shake || 0, 0.35);
  } else c.boostT = Math.max(0, c.boostT - dt);
  const boosting = c.boostT > 0;
  const engK = 0.85 + 0.0375 * (c.pips || [4, 4, 4])[1]; // the engines' power: top speed 85% with none, 115% with all of it
  const fwd = boosting ? S.boost : c.throttle >= 0 ? c.throttle * S.vmax * engK : (c.throttle / 0.4) * S.rev;
  const v0 = c.v, RA = redlineAccel(c, dt), grip = RA ? RA.grip : 1; // (the deep air and the burn: redline.js; null wherever the drive holds as it always has)
  if (RA && RA.burn) c.v = v3.add(c.v, RA.burn); // (burning: the thrust down the nose and the ship's weight; flight assist off)
  else if (faOff && !boosting) {
    // flight assist off: the throttle and the thrusters push, nothing holds the speed; it drifts, up to the top speed
    const push = v3.add(v3.add(v3.mul(c.f, c.throttle >= 0 ? c.throttle : c.throttle / 0.4 * (S.rev / S.vmax)), v3.mul(c.u, (input.up || 0) * (S.lat / S.vmax))), v3.mul(c.r, (input.side || 0) * (S.lat / S.vmax)));
    c.v = v3.add(c.v, v3.mul(push, S.accel * dt * grip));
    const sp = v3.len(c.v), top = S.vmax * engK;
    if (sp > top) c.v = v3.mul(c.v, Math.max(top, sp - S.accel * dt) / sp); // past top speed (after a boost) it eases back
  } else {
    const goal = v3.add(v3.add(v3.mul(c.f, fwd), v3.mul(c.u, (input.up || 0) * S.lat)), v3.mul(c.r, (input.side || 0) * S.lat));
    const dv = v3.sub(goal, c.v), dl = v3.len(dv), amax = S.accel * dt * (boosting ? 4 : 1) * grip;
    c.v = dl > amax ? v3.add(c.v, v3.mul(dv, amax / dl)) : goal;
  }
  if (RA && RA.sink > 0) c.v = v3.sub(c.v, v3.mul(v3.norm(c.p), (RA.sink * dt) / 1000)); // (the weight the drive can't hold: sinking)
  pushOf(c, v3.mul(v3.sub(c.v, v0), 1 / Math.max(1e-9, S.accel * dt)), dt);
  const prev = c.p;
  c.p = v3.add(c.p, v3.mul(c.v, dt));
  if (scene.station) stationContact(scene, c, prev);
  if (c.fr.kind === 'spin') {
    // the city's towers and monorail (src/city/contact.js): slid along, knocked by, or a roof landed on; then the ground below it
    if (cityContact(scene, c, prev, input, dt, say) === 2) { const up = c.cityUp, b = ortho(v3.sub(c.f, v3.mul(up, v3.dot(c.f, up))), up); c.f = b.f; c.r = b.r; c.u = b.u; }
    if (c.mode !== 'landed') groundContact(scene, c, input, dt);
    oceanContact(scene, c, prev);
  }
  // the star: its heat pushes you back
  W = toWorld(scene, c.fr, c.p);
  if (v3.len(W) < scene.star.R * STAR_PUSH) { c.p = prev; c.v = v3.mul(c.v, -0.2); say(c, 'Heat critical: pull away from the star', 2); }
}

/** The targeted site as the ship's glide has it (siteGlideFor's form), when it has one, with a point in the system. */
const siteTarget = (c) => (c.glideTo && c.glideTo.site && Array.isArray(c.glideTo.p) && c.glideTo.p.every(Number.isFinite) ? c.glideTo : null);
/** The nearest a segment AB comes to P (km). */
function segDist(A, B, P) {
  const ab = v3.sub(B, A), l2 = v3.dot(ab, ab), t = l2 > 1e-12 ? Math.max(0, Math.min(1, v3.dot(v3.sub(P, A), ab) / l2)) : 0;
  return v3.len(v3.sub(v3.add(A, v3.mul(ab, t)), P));
}
/**
 * The drop at a targeted resource site: out SITE_GLIDE_KM from it, on the side you came from, nose on it, and a glide
 * in from there to SITE_END_KM (siteGlideStep). Already inside that, you stay where you are (a plain drop facing it,
 * or the glide's rest if there's any left).
 */
function siteDrop(scene, c, W, from, tgt) {
  const d0 = v3.len(v3.sub(from, tgt.p)), away = d0 > 1e-6 ? v3.mul(v3.sub(from, tgt.p), 1 / d0) : [0, 0, 1];
  const dd = Math.min(d0, SITE_GLIDE_KM), P = d0 <= SITE_GLIDE_KM ? from : v3.add(tgt.p, v3.mul(away, SITE_GLIDE_KM));
  c.fr = { kind: 'star' }; c.p = P;
  const b = ortho(v3.sub(tgt.p, P), Math.abs(away[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]); c.f = b.f; c.r = b.r; c.u = b.u;
  rehome(scene, c, frameFor(scene, c, P));
  c.rot = [0, 0, 0]; c.sc = 0;
  if (dd > SITE_END_KM + 0.5) {
    const v = siteGlideSpeed(dd);
    c.mode = 'glide'; c.glide = { to: tgt.id, name: tgt.name, site: true, t: 0, v, v0: v, bank: 0 };
    c.v = v3.mul(c.f, v); c.throttle = 0;
    say(c, `Gliding in to ${tgt.name}, ${kmText(dd)} off`, 5); event(c, 'glide', { name: tgt.name, km: dd, site: true });
  } else {
    c.v = v3.mul(c.f, 0.1); c.throttle = 0.35;
    say(c, `Dropped out ${kmText(dd)} from ${tgt.name}`, 5); event(c, 'dropped', { km: dd });
  }
}

function dropOut(scene, c, W, why = null, opts = {}) {
  c.mode = 'normal';
  c.shake = 0.8; c.flash = 0.5;
  // a targeted resource site (or cluster): the glide in (a manual drop, a ring met on the way, or the site passed)
  const stg = siteTarget(c);
  if (stg && (!why || opts.ring) && v3.len(v3.sub(W, stg.p)) < SITE_RANGE_KM) { siteDrop(scene, c, W, opts.from || W, stg); return; }
  // a signal you're closing on (a mission's canister): drop out right by it
  const sig = !why && (scene.signals || []).find((s) => v3.len(v3.sub(W, s.p)) < 2500 && c.sc < 2500);
  if (sig) {
    const away = v3.norm(v3.sub(W, sig.p)), P = v3.add(sig.p, v3.mul(away, 2));
    c.fr = { kind: 'star' }; c.p = P;
    const b = ortho(v3.sub(sig.p, P), Math.abs(away[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]); c.f = b.f; c.r = b.r; c.u = b.u;
    c.v = v3.mul(c.f, 0.05); c.throttle = 0.2; c.sc = 0;
    rehome(scene, c, frameFor(scene, c, P));
    say(c, `Dropped out at the ${sig.name.toLowerCase()}, 2 km off`, 4);
    return;
  }
  const st = scene.station;
  if (!why && st && v3.len(v3.sub(W, st.c)) < DROP_KM && c.sc < SAFE_DROP_KMS) {
    // a safe drop: right where you were (from behind it, behind it: its back to you), never inside its structure, facing it
    const fr = stationFrame(st, scene.t), d0 = v3.len(v3.sub(W, st.c)), away = d0 > 1e-6 ? v3.mul(v3.sub(W, st.c), 1 / d0) : st.axis;
    const P = v3.add(st.c, v3.mul(away, Math.max(d0, safeDropMin(st))));
    c.fr = { kind: 'star' }; c.p = P;
    const b = ortho(v3.sub(st.c, P), Math.abs(v3.dot(away, fr.u)) < 0.95 ? fr.u : fr.r); c.f = b.f; c.r = b.r; c.u = b.u;
    c.v = v3.mul(c.f, 0.1); c.throttle = 0.35; c.sc = 0;
    rehome(scene, c, frameFor(scene, c, P));
    const behind = v3.dot(away, st.axis) < -0.2;
    const dd = Math.max(d0, safeDropMin(st));
    say(c, `Dropped out ${dd.toFixed(1)} km from ${st.name}${behind ? ', behind it' : ''}. Request docking within 8 km`, 5); event(c, 'dropped', { km: dd, station: st.name });
    return;
  }
  const fast = c.sc > 1500;
  c.v = v3.mul(c.f, Math.min(0.2, c.sc)); c.throttle = Math.min(Math.max(0, c.throttle), 0.7); c.sc = 0;
  rehome(scene, c, frameFor(scene, c, W));
  say(c, why || (fast ? 'Emergency drop' : 'Dropped to normal space'), 2.5); event(c, fast || why ? 'emergency' : 'dropped', { why });
}

// ───────── the glide: down from gravity drive to a target on a world ─────────
// Coming down to a world's drop altitude in gravitational cruise with the target on or in that world (c.glideTo: a settlement,
// an aerostat in a giant's air, a mission's mark on the ground, set by whoever resolves the target: { id, name, body
// (its world's id), p (where it is in that world's turning frame, km), air (true for one in a giant's air, whose level
// is its own height, not the ground) }), heading roughly for it and not too far round the world, the drop is a glide
// instead: the ship carries on down along its nose in the world's turning frame, fast high up and slowing as it gets
// lower, and the stick only steers it (pitch and yaw at reduced rates; no throttle, boost, thrusters or gear). The nose
// is kept between GLIDE_BAND degrees below the horizon: steeper is held at the limit; held shallower for more than
// GLIDE_BREAK_S it breaks the glide (an emergency drop). It ends by itself near the target, into normal flight toward it.
// Worlds only: a target anywhere else (a station, a ship, the world itself, a ring's site) gets the drop it always had.
const D2R = Math.PI / 180;
/** How far below the horizon the nose is kept in the glide (degrees): no shallower than the first, no steeper than the second. */
export const GLIDE_BAND = [5, 60];
/** How long the nose can be held shallower than the band before the glide breaks (s). */
export const GLIDE_BREAK_S = 1.5;
/** The first moments of a glide (s), while the drive puts the nose into the band (a shallow approach is let off). */
export const GLIDE_GRACE = 2;
/** How far off the bearing to the target the ship's way over the ground can be for a drop to become a glide (degrees). */
export const GLIDE_HEADING = 45;
/** The stick's rates in the glide, a share of the ship's own (pitch, yaw): reduced, as gravity drive's are. */
export const GLIDE_TURN = 0.4;
/** The share of the hull a broken glide costs. */
export const GLIDE_BREAK_HULL = 0.03;
/**
 * Where a glide over a world ends by itself (km): alt, this high over what it's coming down to (the ground, or an
 * aerostat's own level), or km, this near the target, whichever comes first. A fifth of the world's drop altitude,
 * 1.5 to 5 km: a moon's (dropping out 6 km up) ends 1.5 km over the ground, a giant's (dropping 60 km or more over
 * its clouds) 5 km over the aerostat, clear of its envelope; the distance a little over twice that, at most 8 km, so a
 * glide to an aerostat ends where it will clear you for a pad.
 */
export function glideEnds(b) {
  const alt = Math.min(5, Math.max(1.5, dropAltitude(b) * 0.2));
  return { alt, km: Math.min(8, Math.max(3.5, alt * 2.2)) };
}
/**
 * The glide's speed (km/s) at a height h (km) over what it's coming down to: the height over a time constant of 6 s,
 * so the ground comes up at the same pace on every world, the height the drop leaves you at setting how fast that is
 * (from a moon's 6 km, about 800 m/s, down to 250 m/s at its end; from a giant's 80 km and more, over 10 km/s, down to
 * about 1 km/s), a little brisker on a heavy world and slower on a light one (gK), with a floor of some 60 to 100 m/s.
 * A small moon isn't a blur, a giant isn't a crawl.
 */
export const glideSpeed = (b, h) => gK(b) * (0.08 + Math.max(0, h) / 6);
/** How the glide's pace goes with the world's gravity: as its fifteenth root (sixth of Earth's: 0.76), 0.7 to 1.3. */
const gK = (b) => Math.min(1.3, Math.max(0.7, ((b.g || 9.81) / 9.81) ** 0.15));
/** The shallowest the glide flies itself (degrees below the horizon): a little inside the band, clear of its limit. */
const ASSIST_TOP = GLIDE_BAND[0] + 1.5;
/** How fast the glide turns itself, left alone (rad/s, in pitch and in its way round). */
const ASSIST = 0.1;
/** How far along the ground (km) a glide from a height h can reach: down to its end at the shallowest it flies itself, and on to its end distance. */
const glideReach = (h, e) => Math.max(0, h - e.alt) / Math.tan(ASSIST_TOP * D2R) + e.km;
/** How high (km) a point in a world's turning frame is over what a glide to `to` comes down to: the ground under it, or the aerostat's own level. */
function glideHeight(body, to, p) {
  return to.air ? v3.len(p) - v3.len(to.p) : v3.len(p) - body.R - relief(body, v3.norm(p));
}
/** A direction's part along the ground (square to the up n), unit; null if it's straight up or down. */
const level = (d, n) => { const h = v3.sub(d, v3.mul(n, v3.dot(d, n))), l = v3.len(h); return l > 1e-9 ? v3.mul(h, 1 / l) : null; };
const clamp1 = (x) => Math.max(-1, Math.min(1, x));
const kmText = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km < 100 ? km.toFixed(1) : Math.round(km)} km`);
/** Where something lies from the ship's way over the ground, in a word: ahead, behind, to port or to starboard, or below (more than 60 degrees under the horizon). */
function whereFrom(c, n, at) {
  const dv = v3.sub(at, c.p), down = -v3.dot(dv, n), flat = v3.len(v3.sub(dv, v3.mul(n, v3.dot(dv, n))));
  const hd = level(c.f, n), bt = level(dv, n);
  if (!hd || !bt || down > flat * Math.tan(60 * D2R)) return 'below';
  const a = Math.atan2(v3.dot(bt, v3.cross(hd, n)), v3.dot(bt, hd)) / D2R;
  return Math.abs(a) < 35 ? 'ahead' : Math.abs(a) > 145 ? 'behind' : a > 0 ? 'to starboard' : 'to port';
}

/**
 * Whether a target can be glided down to: { id, name, body, p, air } (c.glideTo's form) for one on or in a world, below
 * where gravity drive can go there (a settlement, an aerostat, a mission's mark on the ground), or null. t: { id, name,
 * kind, p (where it is in the world now, km) }, as the HUD's target is. A station, a ship, a canister, a creature, a
 * world or a star is never one, nor anything up in space (a ring's site, a signal off a world, the middle of a world).
 */
export function glideToFor(scene, t) {
  if (!t || !t.p || !t.p.every(Number.isFinite) || ['station', 'ship', 'cargo', 'fauna', 'planet', 'moon', 'star'].includes(t.kind)) return null;
  const near = nearestSurface(scene, t.p), b = near.body;
  if (!b || b.kind === 'star' || scene.byId[t.id]) return null;
  const alt = v3.len(v3.sub(t.p, b.c)) - b.R;
  if (alt < -(b.relief || 0) - 1 || alt >= dropAltitude(b) + (b.relief || 0)) return null; // (on the ground, its highest too, or in the air below the drop)
  return { id: t.id, name: t.name, body: b.id, p: fromWorld(scene, { kind: 'spin', id: b.id }, t.p), air: !solid(b) };
}

/**
 * Whether a drop at a world can be a glide: { h (km over what it comes down to), d (km along the ground to the
 * target) }, or null for the drop as it always was. The target (c.glideTo) on or in this world; the nose below the
 * horizon, its way over the ground within GLIDE_HEADING of the bearing to the target (or the target right under
 * you); the target within the glide's reach and not already close; and high enough over the ground here (a mountain
 * under the drop leaves nothing to glide).
 */
export function glideFrom(scene, c, body) {
  const to = c.glideTo;
  if (!to || to.body !== body.id || !Array.isArray(to.p) || !to.p.every(Number.isFinite) || !c.spec.sc) return null;
  const fr = { kind: 'spin', id: body.id }, p = sameFrame(c.fr, fr) ? c.p : fromWorld(scene, fr, toWorld(scene, c.fr, c.p));
  const f = sameFrame(c.fr, fr) ? c.f : dirFromWorld(scene, fr, dirToWorld(scene, c.fr, c.f));
  const n = v3.norm(p), e = glideEnds(body), h = glideHeight(body, to, p);
  if (!(h > e.alt * 1.5) || v3.dot(f, n) >= 0) return null;
  if (v3.len(v3.sub(to.p, p)) <= e.km) return null; // (already by it: the drop leaves you there)
  const d = Math.acos(clamp1(v3.dot(n, v3.norm(to.p)))) * body.R;
  if (d > glideReach(h, e)) return null; // (too far round the world to glide to)
  // too steeply under you: the steepest line the glide flies itself (a little inside the band) passes it by more than
  // its end distance, so the band would carry you past it (an aerostat near the middle of a giant's disk on the way in)
  const st = (GLIDE_BAND[1] - 3) * D2R;
  if (h * Math.cos(st) - d * Math.sin(st) > e.km * 1.3) return null;
  // the nose far shallower than the line down to it: the ground covered while the glide turns the nose down to the line
  // (at its own pace) mustn't take it past
  const line = Math.atan2(h - e.alt * 0.9, d), nose = -Math.asin(clamp1(v3.dot(f, n))); // (the line it flies itself, as glideStep has it)
  if (line > nose && glideSpeed(body, h) * ((line - nose) / ASSIST) * Math.cos((line + nose) / 2) > d) return null;
  if (d > 0.5) {
    const hd = level(f, n), bt = level(v3.sub(to.p, p), n);
    if (!hd || !bt || Math.acos(clamp1(v3.dot(hd, bt))) > GLIDE_HEADING * D2R) return null;
  }
  return { h, d };
}

/** Into the glide, from gravitational cruise: in the world's turning frame, at about the speed the glide wants there (no faster than a quarter over it). */
function startGlide(scene, c, body, gl) {
  const fr = { kind: 'spin', id: body.id };
  if (!sameFrame(c.fr, fr)) rehome(scene, c, fr);
  const to = c.glideTo, v0 = glideSpeed(body, gl.h);
  c.mode = 'glide';
  c.glide = { to: to.id, name: to.name, body: body.id, air: !!to.air, t: 0, shallow: 0, v: Math.min(Math.max(c.sc || 0, v0 * 0.5), v0 * 1.25), v0, bank: 0 };
  c.sc = 0; c.rot = [0, 0, 0]; c.v = v3.mul(c.f, c.glide.v);
  c.shake = Math.max(c.shake, 0.6); c.flash = Math.max(c.flash, 0.35);
  say(c, `Gliding down to ${to.name}, ${kmText(v3.len(v3.sub(to.p, c.p)))} off. Keep the nose ${GLIDE_BAND[0]} to ${GLIDE_BAND[1]} degrees down`, 5);
  event(c, 'glide', { name: to.name, km: v3.len(v3.sub(to.p, c.p)), band: GLIDE_BAND.slice() });
}

/**
 * A step of the glide. The stick turns the nose (pitch) and its way over the ground (yaw; a roll banks it into the same
 * turn) at GLIDE_TURN of the ship's rates; let go, the glide flies itself toward the target, easing its way round to
 * the bearing and the nose to the line down to it (within the band), so a glide left alone comes down by it. The
 * wings are kept level, banked into a turn. It moves along the nose a piece at a time, a quarter of its end height at
 * most, so the ground can't come up between two looks at it, and ends when it's near the target or low enough.
 */
function glideStep(scene, c, input, dt) {
  if (c.glide && c.glide.site) return siteGlideStep(scene, c, input, dt);
  const g = c.glide, body = g && scene.byId[g.body], S = c.spec;
  if (!body || !(g.v > 0) || c.fr.kind !== 'spin' || c.fr.id !== body.id) return endGlide(scene, c, 'lost');
  const to = c.glideTo;
  if (!to || to.id !== g.to || to.body !== g.body) return endGlide(scene, c, to ? 'changed' : 'lost'); // (a new target, or none: ended gently)
  if (input.sc) say(c, 'Gliding: the warp drive is spent until the glide ends', 2);
  g.t += dt;
  const n = v3.norm(c.p), sinP = clamp1(v3.dot(c.f, n)), pitch0 = Math.asin(sinP);
  let hd = level(c.f, n) || level(c.u, n) || level([1, 0, 0], n) || [0, 1, 0];
  const side = v3.cross(hd, n); // (to starboard, level)
  const top = -GLIDE_BAND[0] * D2R, bottom = -GLIDE_BAND[1] * D2R, maxP = S.rates[0] * GLIDE_TURN, maxY = S.rates[1] * GLIDE_TURN;
  const pIn = clamp1(input.pitch || 0), yIn = clamp1((input.yaw || 0) + (input.roll || 0) * 0.6);
  let wantP = pIn * maxP, wantY = yIn * maxY;
  if (Math.abs(pIn) < 0.05 && Math.abs(yIn) < 0.05) {
    // left alone: toward the target, gently (a few degrees a second), the nose on the line down to a point a little
    // under the glide's end height over it, so the glide comes to its end by the target and not short of it
    // (the line taken over the ground, along the world's curve: on a small moon the straight line through it would dive
    // far steeper than the descent needs, and end low and short)
    const e0 = glideEnds(body), bt = level(v3.sub(to.p, c.p), n), dAl = Math.acos(clamp1(v3.dot(n, v3.norm(to.p)))) * body.R;
    if (bt) wantY = Math.max(-ASSIST, Math.min(ASSIST, Math.atan2(v3.dot(bt, side), v3.dot(bt, hd))));
    const line = -Math.atan2(glideHeight(body, to, c.p) - e0.alt * 0.9, dAl), goal = Math.max(bottom + 2 * D2R, Math.min(-ASSIST_TOP * D2R, line));
    wantP = Math.max(-ASSIST, Math.min(ASSIST, goal - pitch0));
  }
  // at first the drive puts the nose into the band, whatever the stick says
  if (g.t < GLIDE_GRACE) { if (pitch0 > top - 3 * D2R) wantP = Math.min(wantP, -0.35); else if (pitch0 < bottom) wantP = Math.max(wantP, 0.35); }
  if (!c.rot) c.rot = [0, 0, 0];
  const k = Math.min(1, dt * 3);
  c.rot[0] += (wantP - c.rot[0]) * k; c.rot[1] += (wantY - c.rot[1]) * k; c.rot[2] = 0;
  // the nose: steeper than the band, held at its limit
  let pitch = Math.min(80 * D2R, pitch0 + c.rot[0] * dt);
  if (pitch < bottom && g.t >= GLIDE_GRACE) { pitch = bottom; if (c.rot[0] < 0) c.rot[0] = 0; }
  const ya = c.rot[1] * dt;
  hd = v3.norm(v3.add(v3.mul(hd, Math.cos(ya)), v3.mul(side, Math.sin(ya))));
  const f = v3.norm(v3.add(v3.mul(hd, Math.cos(pitch)), v3.mul(n, Math.sin(pitch))));
  // the wings level, banked into a turn (up to about 23 degrees, the starboard wing down turning to starboard)
  g.bank = (g.bank || 0) + ((maxY > 0 ? clamp1(c.rot[1] / maxY) : 0) * 0.4 - (g.bank || 0)) * k;
  const uL = v3.norm(v3.sub(n, v3.mul(f, v3.dot(f, n)))), rL = v3.cross(f, uL);
  const o = ortho(f, v3.add(v3.mul(uL, Math.cos(g.bank)), v3.mul(rL, Math.sin(g.bank))));
  c.f = o.f; c.r = o.r; c.u = o.u;
  // shallower than the band for more than a moment: the glide breaks
  if (g.t >= GLIDE_GRACE && pitch > top) g.shallow += dt; else g.shallow = 0;
  if (g.shallow > GLIDE_BREAK_S) return breakGlide(scene, c);
  // the speed: easing to what the glide wants at this height
  const e = glideEnds(body), vGoal = glideSpeed(body, glideHeight(body, to, c.p));
  g.v = vGoal + (g.v - vGoal) * Math.exp(-dt / 1.2);
  const run = g.v * dt, nSub = Math.max(1, Math.ceil(run / (e.alt * 0.25)));
  for (let i = 0; i < nSub; i++) {
    c.p = v3.add(c.p, v3.mul(c.f, run / nSub));
    if (v3.len(v3.sub(to.p, c.p)) <= e.km) return endGlide(scene, c, 'near');
    if (glideHeight(body, to, c.p) <= e.alt) return endGlide(scene, c, 'low');
  }
  c.v = v3.mul(c.f, g.v);
  // in a giant's air: its pressure, wind and weather read for the instruments (and a shake), the glide's way kept
  if (!solid(body)) { const keep = { p: c.p, v: c.v, f: c.f, r: c.r, u: c.u }; airStep(scene, c, dt, body); Object.assign(c, keep); }
}

/** How fast the site glide turns itself toward the site, left alone (rad/s). */
const SITE_AIM = 0.5;
/**
 * A step of the glide in to a resource site (or cluster): in open space, along the nose, at siteGlideSpeed of the
 * distance left; the stick steers (at GLIDE_TURN of the ship's rates), and let go the nose comes round to the site by
 * itself. It ends by itself SITE_END_KM out, into normal flight; a new target (or none), or a long way off it, ends
 * it gently, as at a world.
 */
function siteGlideStep(scene, c, input, dt) {
  const g = c.glide, S = c.spec, to = c.glideTo;
  if (!to || !to.site || to.id !== g.to) return endGlide(scene, c, to ? 'changed' : 'lost');
  if (input.sc) say(c, 'Gliding: the warp drive is spent until the glide ends', 2);
  g.t += dt;
  const W = toWorld(scene, c.fr, c.p), d = v3.len(v3.sub(to.p, W));
  if (d <= SITE_END_KM) return endGlide(scene, c, 'near');
  if (d > SITE_GLIDE_KM * 4) return endGlide(scene, c, 'lost');
  const pIn = clamp1(input.pitch || 0), yIn = clamp1((input.yaw || 0) + (input.roll || 0) * 0.6), h = hand(c);
  if (Math.abs(pIn) > 0.05 || Math.abs(yIn) > 0.05) { turn(c, c.r, -h * pIn * S.rates[0] * GLIDE_TURN * dt); turn(c, c.u, h * yIn * S.rates[1] * GLIDE_TURN * dt); }
  else {
    const toward = dirFromWorld(scene, c.fr, v3.norm(v3.sub(to.p, W))), ax = v3.cross(c.f, toward), sn = v3.len(ax);
    if (sn > 1e-6) turn(c, v3.mul(ax, 1 / sn), Math.min(Math.asin(Math.min(1, sn)), SITE_AIM * dt));
  }
  const vGoal = siteGlideSpeed(d);
  g.v = vGoal + (g.v - vGoal) * Math.exp(-dt / 1.2);
  const run = Math.max(0, Math.min(g.v * dt, d - SITE_END_KM + 0.01));
  c.p = v3.add(c.p, v3.mul(c.f, run));
  c.v = v3.mul(c.f, g.v);
  if (v3.len(v3.sub(to.p, toWorld(scene, c.fr, c.p))) <= SITE_END_KM + 0.02) endGlide(scene, c, 'near');
}

/**
 * Whether a target can be glided in to in space: a resource extraction site or an asteroid cluster ('res:', 'belt:'),
 * as { id, name, site: true, p (system km) }, or null. It's c.glideTo's form; glideToFor is the one for worlds.
 */
export function siteGlideFor(scene, t) {
  if (!t || !t.p || !t.p.every(Number.isFinite) || typeof t.id !== 'string' || !/^(res|belt):/.test(t.id)) return null;
  return { id: t.id, name: t.name, site: true, p: t.p.slice() };
}

/**
 * Out of the glide into normal flight. 'near' and 'low': it's done, near the target or low enough; 'changed' and
 * 'lost': the target changed or went, ended gently. Either way at a modest speed (three quarters of the ship's top
 * speed, or slower if the glide was) the throttle holds, so it carries on; the nose no steeper than 20 degrees down (a glide's 60
 * would have the ship in the ground before you'd taken it), except a target ahead and steeper than that under you, which
 * the nose is put on (up to the band's 60), so it's in front of you and not under the dashboard or flown past; and a
 * message where the target is.
 */
function endGlide(scene, c, how) {
  const g = c.glide || {}, to = c.glideTo && c.glideTo.id === g.to ? c.glideTo : null, body = scene.byId[g.body], S = c.spec;
  const top = S.vmax * (0.85 + 0.0375 * (c.pips || [4, 4, 4])[1]); // (the engines' power, as in normal flight)
  if (c.fr.kind === 'spin' && !g.site) {
    const n = v3.norm(c.p), hd = level(c.f, n), dv = to ? v3.sub(to.p, c.p) : null, bt = dv && level(dv, n);
    const tgt = dv ? Math.asin(clamp1(-v3.dot(v3.norm(dv), n))) : 0, ahead = !!(hd && bt && v3.dot(bt, hd) > 0);
    // (a target ahead and steeper than 20 degrees under you: the nose put on it, up to the band's 60; otherwise no steeper than 20)
    const pitchTo = ahead && tgt > 20 * D2R ? Math.min(tgt, GLIDE_BAND[1] * D2R) : v3.dot(c.f, n) < -Math.sin(20 * D2R) ? 20 * D2R : null;
    if (hd && pitchTo != null) { const o = ortho(v3.add(v3.mul(hd, Math.cos(pitchTo)), v3.mul(n, -Math.sin(pitchTo))), n); c.f = o.f; c.r = o.r; c.u = o.u; }
  }
  const v = Math.min(g.v > 0 ? g.v : top * 0.5, top * 0.75);
  c.mode = 'normal'; c.glide = null; c.sc = 0; c.rot = [0, 0, 0];
  c.v = v3.mul(c.f, v); c.throttle = v / top;
  c.shake = Math.max(c.shake, how === 'near' || how === 'low' ? 0.35 : 0.2);
  if (how === 'near' || how === 'low') {
    c.flash = Math.max(c.flash, 0.25);
    const d = to ? v3.len(v3.sub(to.p, c.p)) : null;
    if (g.site) say(c, to ? `Glide complete: ${to.name} ${kmText(v3.len(v3.sub(to.p, toWorld(scene, c.fr, c.p))))} ahead` : 'Glide complete', 5);
    else say(c, to ? `Glide complete: ${to.name} ${kmText(d)} ${whereFrom(c, v3.norm(c.p), to.p)}` : 'Glide complete', 5);
    event(c, 'glideDone', { name: to ? to.name : null, km: !to ? null : g.site ? v3.len(v3.sub(to.p, toWorld(scene, c.fr, c.p))) : d, site: !!g.site });
  } else { say(c, how === 'changed' ? 'Glide ended: the target changed' : `Glide ended: no target${g.site ? '' : ` on ${body ? body.name : 'the world'}`}`, 4); event(c, 'glideEnded', { changed: how === 'changed' }); }
}

/** The glide broken (the nose held up out of it): an emergency drop. A hard shake, a little of the hull, normal flight at a low speed, and the drive a moment to recover. */
function breakGlide(scene, c) {
  const S = c.spec, v = Math.min(c.glide && c.glide.v > 0 ? c.glide.v : 0.1, S.vmax * 0.3);
  c.mode = 'normal'; c.glide = null; c.sc = 0; c.rot = [0, 0, 0];
  c.v = v3.mul(c.f, v); c.throttle = 0.3;
  c.shake = 1; c.flash = 0.5;
  if (c.hull !== undefined) c.hull = Math.max(Math.min(c.hull, 0.01), c.hull - GLIDE_BREAK_HULL);
  c.warpCool = (scene.t || 0) + 10;
  say(c, `Emergency drop: pulled up out of the glide. ${c.hull !== undefined ? `Hull ${Math.round(c.hull * 100)}%` : 'The hull shaken'}`, 5);
  event(c, 'glideBroken', { hull: c.hull });
}

/**
 * The glide as the instruments show it: { name, d (km to the target), h (km over what it comes down to), air, pitch
 * (degrees, the nose over the horizon), band (degrees below the horizon), room (degrees the nose can come up before
 * the limit; below 0 past it), breakIn (s left before it breaks, while it's past the limit), endAlt (km, where it ends,
 * over the ground or over the 1-bar level as the altitude gauge reads), endKm }; null if it isn't gliding.
 */
export function glideInfo(scene, c) {
  const g = c.glide, body = g && scene.byId[g.body], to = c.glideTo;
  if (c.mode === 'glide' && g && g.site && to && to.id === g.to) {
    return { name: g.name, site: true, d: v3.len(v3.sub(to.p, toWorld(scene, c.fr, c.p))), h: 0, air: false, pitch: 0, band: GLIDE_BAND.slice(), room: 0, breakIn: null, endAlt: 0, endKm: SITE_END_KM, speed: g.v, v0: g.v0 };
  }
  if (c.mode !== 'glide' || !body || !to || to.id !== g.to) return null;
  const n = v3.norm(c.p), e = glideEnds(body), pitch = Math.asin(clamp1(v3.dot(c.f, n))) / D2R;
  return {
    name: g.name, d: v3.len(v3.sub(to.p, c.p)), h: glideHeight(body, to, c.p), air: !!to.air, pitch, band: GLIDE_BAND.slice(), room: -pitch - GLIDE_BAND[0],
    breakIn: g.shallow > 0 ? Math.max(0, GLIDE_BREAK_S - g.shallow) : null, endAlt: to.air ? v3.len(to.p) - body.R + e.alt : e.alt, endKm: e.km, speed: g.v, v0: g.v0,
  };
}

/** A craft's half extents (m) along three axes, given those axes in the craft's own frame of reference. */
function extentsAlong(c, axes) {
  // the hull as a rounded body (an ellipsoid in its box), not the box's corners: a little tilt doesn't make a 140 m hull touch
  const [hl, hw, hh] = c.spec.box;
  return axes.map((a) => Math.hypot(hl * v3.dot(c.f, a), hw * v3.dot(c.r, a), hh * v3.dot(c.u, a)));
}
const boxCenter = (c, p) => { const o = c.spec.boxC; return v3.add(p, v3.mul(v3.add(v3.add(v3.mul(c.f, o[0]), v3.mul(c.r, o[1])), v3.mul(c.u, o[2])), 0.001)); };

/** Where a craft is in the station's own frame (m), and its half extents along the station's axes. */
export function inStation(scene, c) {
  const st = scene.station, fr = stationFrame(st, scene.t);
  if (c.fr.kind === 'station') return { q: boxCenter(c, c.p).map((x) => x * 1000), e: extentsAlong(c, [[1, 0, 0], [0, 1, 0], [0, 0, 1]]), fr, sup: reachOf(c, c.f, c.r, c.u) };
  const W = boxCenter({ ...c, f: dirToWorld(scene, c.fr, c.f), r: dirToWorld(scene, c.fr, c.r), u: dirToWorld(scene, c.fr, c.u) }, toWorld(scene, c.fr, c.p));
  const d = v3.mul(v3.sub(W, fr.c), 1000);
  const F = dirToWorld(scene, c.fr, c.f), R = dirToWorld(scene, c.fr, c.r), U = dirToWorld(scene, c.fr, c.u);
  const inSt = (v) => [v3.dot(v, fr.f), v3.dot(v, fr.r), v3.dot(v, fr.u)];
  return { q: inSt(d), e: extentsAlong({ ...c, f: F, r: R, u: U }, [fr.f, fr.r, fr.u]), fr, sup: reachOf(c, inSt(F), inSt(R), inSt(U)) };
}
/** How far a craft reaches from its middle along a direction d (station terms), by its hull (an ellipsoid in its box): f, r, u its axes there. */
const reachOf = (c, f, r, u) => { const [hl, hw, hh] = c.spec.box; return (d) => Math.hypot(hl * v3.dot(f, d), hw * v3.dot(r, d), hh * v3.dot(u, d)); };
/**
 * The pads a ship has or has had, as the pad board (padboard.js skipped) takes them: the one it's cleared for or sits on
 * (no visitor is given it), and the one it launched from (a visitor that would have been on it by then isn't).
 */
export const padHeld = (c) => {
  const out = [];
  if (c.dock && !c.dockBase) out.push({ pad: c.dock, from: c.dockT, until: Infinity });
  if (c.padRel) out.push(c.padRel);
  return out.length ? out : null;
};
/**
 * Whether a craft (center q, its reach) is into a ship sitting on its pad (each one solid, in its pad's own frame, by its own
 * size). The ships on the pads are the pad board's (padboard.js), at the scene's time.
 */
const parkedHit = (scene, q, sup, c) => {
  const st = scene.station;
  return !!st && occupied(padKey(scene, st), padLoadOf(st), padTime(scene), padHeld(c)).some(({ pad, cls, visit }) => {
    const p = PADS[pad - 1], F = padFrame(p), rel = v3.sub(q, p.c), V = { len: cls.len, wid: cls.wid, top: cls.hgt + 3 };
    if (visitLift(visit, padTime(scene), p.size).depth > 0.5) return false; // (its pad has taken it down into its bay: nothing stands on the pad, bays.js)
    return Math.abs(rel[0]) < V.len / 2 + sup(F.x) && Math.abs(v3.dot(rel, F.t)) < V.wid / 2 + sup(F.t) && v3.dot(rel, F.up) < V.top + sup(F.up);
  });
};
/** Whether a craft (in the station's frame) is clear of the walls and the ships parked on their pads. */
function clearInside(scene, c) {
  const { q, e, sup } = inStation(scene, c);
  if (!stationClear(q, e, scene.station.type, sup)) return false;
  return !parkedHit(scene, q, sup, c);
}
/**
 * Inside the station, touching a wall: slide along it. Whatever part of the move along the station's axes
 * stays clear is kept, the part into the wall stops (with a little give), and only that part's speed is an
 * impact. Turned into a wall where it stood: eased back out, a meter or so at a time.
 */
function slideInside(scene, c, prev) {
  const moved = v3.sub(c.p, prev);
  let blocked = [1, 1, 1], ok = false;
  for (const mask of [[1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    c.p = prev.map((v, i) => v + moved[i] * mask[i]);
    if (clearInside(scene, c)) { blocked = mask.map((m) => 1 - m); ok = true; break; }
  }
  if (!ok) {
    c.p = prev;
    if (!clearInside(scene, c)) {
      // already in the wall (a turn did it): find the nearest clear spot
      out: for (const d of [1, 2, 4, 8, 16]) for (let i = 0; i < 3; i++) for (const sgn of [1, -1]) {
        const P = prev.slice(); P[i] += (sgn * d) / 1000; c.p = P;
        if (clearInside(scene, c)) break out;
        c.p = prev;
      }
    }
  }
  const vin = Math.hypot(...c.v.map((v, i) => v * blocked[i])) * 1000;
  c.v = c.v.map((v, i) => (blocked[i] ? -v * 0.15 : v));
  c.impact = Math.max(c.impact || 0, vin);
  if (vin > 2) { c.shake = 0.5; say(c, 'Collision: the station', 1.5); }
}

/**
 * An ocean station's hull, pads, tower and rig are solid (oceanstation.js oceanSolidAt), as a station's hull is: a craft flying into them is thrown back, a jolt, and told what it hit.
 * Only a craft in flight within a kilometer of one (landed, docked or far away: nothing to do).
 */
function oceanContact(scene, c, prev) {
  if (c.mode !== 'normal' || !scene.bases) return;
  for (const b of scene.bases) {
    if (!b.ocean || b.bodyId !== c.fr.id) continue;
    const body = scene.byId[b.bodyId], P = v3.sub(c.p, v3.mul(b.nb, body.R + b.h));
    if (v3.len(P) * 1000 > SOLID_REACH + 150) continue;
    const L = localOf(b, body, v3.norm(c.p), v3), z = (v3.len(c.p) - body.R - b.h) * 1000, m = Math.min(14, Math.max(c.spec.box[0], c.spec.box[1]) * 0.5);
    const hit = oceanSolidAt(L.x, L.y, z, m);
    if (!hit) return;
    c.impact = Math.max(c.impact || 0, v3.len(c.v) * 1000);
    c.p = prev; c.v = v3.mul(c.v, -0.25); c.shake = 0.5; say(c, `Collision: ${hit}`, 1.5);
    return;
  }
}
/** The station: its hull is solid; its slot leads in; inside, the craft turns with it; the pads take a docked craft. */
function stationContact(scene, c, prev) {
  const st = scene.station;
  if (c.fr.kind !== 'station' && v3.len(v3.sub(toWorld(scene, c.fr, c.p), st.c)) > Math.max(2.5, stationReach(st) + 0.3)) return;
  const { q, e, sup } = inStation(scene, c);
  // the ships parked on their pads are solid too
  const parked = c.fr.kind === 'station' && parkedHit(scene, q, sup, c);
  if (!stationClear(q, e, st.type, sup) || parked) {
    if (c.fr.kind === 'station') return slideInside(scene, c, prev);
    // struck the hull or the slot's frame: back off, bounce, a jolt
    c.impact = Math.max(c.impact || 0, v3.len(c.v) * 1000);
    c.p = prev; c.v = v3.mul(c.v, -0.25); c.shake = 0.5; say(c, 'Collision: the station', 1.5);
    return;
  }
  // through the slot: into the station's turning frame; back out: into the star's
  const inSlot = Math.abs(q[1]) < STATION.slotW / 2 && Math.abs(q[2]) < STATION.slotH / 2;
  if (c.fr.kind !== 'station' && q[0] < STATION.L / 2 - 5 && inSlot) { rehome(scene, c, { kind: 'station' }); say(c, `Entering ${st.name}`, 2); }
  else if (c.fr.kind === 'station' && q[0] > STATION.L / 2 + 60) { rehome(scene, c, openFrame(scene, toWorld(scene, c.fr, c.p))); say(c, `Clear of ${st.name}`, 2); event(c, 'clear', { name: st.name }); }
  // a pad: gear down, slow, level, on your assigned pad
  // (whichever face it's on: a pad's "level" is its own up, toward the axis)
  if (c.fr.kind === 'station' && inHangar(q)) {
    const P = c.p.map((x) => x * 1000), clear = c.spec.clear * 1000;
    let pad = null, h = 0;
    for (const p of PADS) {
      const rel = v3.sub(P, p.c), hp = v3.dot(rel, p.up);
      if (hp < -5 || hp > clear + 40) continue;
      if (overPad(p, rel) && (!pad || hp < h)) { pad = p; h = hp; }
    }
    // (tipped, the hull can reach the deck before the gear's clearance does: whichever is nearer it is the contact)
    const above = pad ? Math.min(h - clear, v3.dot(v3.sub(q, pad.c), pad.up) - sup(pad.up)) : 99;
    if (pad && above < 0.6) {
      const vs = -v3.dot(c.v, pad.up) * 1000;
      const fits = fitsPad(craftSize(c), pad);
      // lying along the pad (either end to its chevron) and level with it, each within the tolerance (padview.js)
      const ps = padState(stationPad(pad), P, c.f, c.u);
      if (pad.n === c.dock && fits && c.gear && vs < 4 && ps.ok.yaw && ps.ok.level) {
        c.mode = 'docked'; c.v = [0, 0, 0];
        c.p = v3.sub(P, v3.mul(pad.up, h - clear)).map((x) => x / 1000);
        // the clamps square it up: along the pad's line, the end it was nearer, and level
        const b = ortho([ps.back ? -1 : 1, 0, 0], pad.up); c.f = b.f; c.r = b.r; c.u = b.u;
        c.lift = { dir: 'down', t0: scene.t, pad: pad.n, p0: c.p.slice(), skip: !!c.liftSkip };
        say(c, `Docked: pad ${pad.n}, ${st.name}. The pad is taking you down to its bay (launch skips it)`, 6); event(c, 'docked', { pad: pad.n, name: st.name });
      } else {
        c.p = v3.add(P, v3.mul(pad.up, 0.6 - above)).map((x) => x / 1000);
        const vn = v3.dot(c.v, pad.up);
        c.v = v3.add(v3.mul(v3.sub(c.v, v3.mul(pad.up, vn)), 0.6), v3.mul(pad.up, Math.abs(vn) * 0.2));
        if (vs > 6) c.shake = 0.4;
        say(c, !c.dock ? `No pad assigned: request docking${fits ? '' : ` (pad ${pad.n} is ${PAD_SIZES[pad.size].name}, too small for ${c.spec.name || 'the ship'})`}` : pad.n !== c.dock ? `Wrong pad: yours is pad ${c.dock}` : !fits ? `Pad ${pad.n} is ${PAD_SIZES[pad.size].name}: too small for ${c.spec.name || 'the ship'}. Request docking again for one it fits` : !c.gear ? 'Lower the landing gear (L)' : !ps.ok.level ? `Not level with the pad: ${deg(ps.tilt)}° off, ${DOCK_TOL.levelDeg}° at most` : !ps.ok.yaw ? `Turn to lie along the pad: ${deg(ps.off)}° off its line, ${DOCK_TOL.yawDeg}° at most` : 'Too fast: come down slower', 2);
      }
    }
  }
}

/**
 * In a giant's air (atmosphere.js): the wind carrying you and the air holding you back (drag, toward the air's own
 * speed), buffeting in storms and at speed, and the hull feeling the pressure past what it's rated for (c.spec.ratedBar,
 * 8 bar unless said; it gives way the deeper you go). The fuel scoop skims the air from a twentieth of a bar down
 * (c.air.skim, used by the scooping above next step). The deepest the model goes is a floor. Leaves c.air for the HUD.
 */
export const RATED_BAR = 8, BALLISTIC = 1500;
/**
 * How hard a giant's air shakes a craft (0..0.6), from the air where it is (atmosphere.js airAt) and the dynamic
 * pressure (Pa): the storm's eddies in its clouds, the turbulence where the winds shear (the same field the clouds are
 * drawn churning by: rough even drifting with the wind, rougher the faster through it), and the air rushing past.
 */
export const buffetOf = (a, qPa) => Math.min(0.6, a.storm * a.clouds * 0.6 + (a.turb || 0) * (0.22 + Math.min(0.3, qPa / 40000)) + qPa / 50000);
function airStep(scene, c, dt, body) {
  const a = airAt(body, c.p, scene.mt || 0);
  if (a.altKm > 400) return;
  const S = c.spec, bar = a.pressurePa / PA_PER_BAR, rated = c.ratedBar ?? S.ratedBar ?? RATED_BAR; // (the ship's own, as outfitted: applyShip)
  const d = airDrag(c.v, a.wind, a.density, S.ballistic ?? BALLISTIC, dt);
  c.v = d.velocity;
  // buffeting: the storm's eddies, the rough air where the winds shear and the air rushing past, a small shove each way
  // that the stick has to hold
  const buffet = buffetOf(a, d.qPa);
  if (buffet > 0.02) {
    c.shake = Math.max(c.shake, buffet);
    const t = scene.t || 0, w = (k) => Math.sin(t * (5.3 + k) + k * 2.1) * Math.sin(t * (2.9 + k * 0.7) + k);
    turn(c, c.r, w(1) * buffet * 0.6 * dt); turn(c, c.f, w(2) * buffet * 0.8 * dt);
  }
  gustStep(scene, c, dt, body, a);
  // the hull under pressure: past its rating it gives way, and fast: a little past, a slow creak; half again its rating,
  // about ten seconds; twice it, about three. No hull goes far past its rating and lives (there's no floor below)
  const over = overPressure(a.pressurePa, rated), was = c.air0Bar || 0;
  if (over > 0 && c.hull !== undefined) { c.hull = Math.max(0, c.hull - hullPressureRate(over) * dt); c.impact = Math.max(c.impact || 0, 0); }
  if (bar > rated * 0.75 && was <= rated * 0.75) say(c, `Hull stress: ${bar.toFixed(1)} bar of ${rated}. Climb`, 3);
  else if (over > 0 && Math.floor(scene.t || 0) !== Math.floor((scene.t || 0) - dt)) say(c, `The hull is giving: ${bar.toFixed(1)} bar. Climb now`, 1.2);
  c.air0Bar = bar;
  // the bottom of the model (thousands of bar: only a hull without a rating's hull gets here)
  const n = v3.norm(c.p);
  if (a.altKm < -DEEP_KM + 5) {
    c.p = v3.mul(n, body.R - DEEP_KM + 5); c.v = v3.add(c.v, v3.mul(n, Math.max(0, -v3.dot(c.v, n)))); }
  const skim = bar < 0.05 ? 0 : Math.min(1, (bar - 0.05) / 0.95);
  redlineAir(scene, c, a, body, dt, say); // (the deep air's slower work, the danger zone, the escape vector and margin: redline.js)
  c.air = { body: body.id, bar, rated, tempK: a.temperatureK, alt: a.altKm, wind: a.wind, windMS: v3.len(a.wind) * 1000, q: d.qPa, clouds: a.clouds, storm: a.storm, skim, over, depth: giantDepth(a.pressurePa, a.altKm, rated) }; // (depth: how deep and how dangerous, atmosphere.js)
}
/**
 * The air's gusts (giant-gusts.js gustAt) on a craft, moving or drifting with the wind alike: each gust shoves the ship
 * (a real change of velocity, harder the denser the air and the faster through it), turns it a little and shakes it. With
 * flight assist on, the thrusters hold the speed the throttle asks for, but they take a moment to catch a gust: its push
 * (c.gv, km/s) is carried apart from the held speed and caught over GUST_CATCH_S; with it off, it goes into the speed
 * itself and stays until drag or the stick takes it out. c.gust = { k (0..1), ms } for the camera and the HUD.
 */
export const GUST_CATCH_S = 1.2;
function gustStep(scene, c, dt, body, a) {
  const mt = scene.mt || 0, G = gustAt(body, c.p, mt, a);
  if (!(G.intensity > 0.003)) { c.gust = null; if (c.gv) c.gv = v3.mul(c.gv, Math.max(0, 1 - dt / GUST_CATCH_S)); return; }
  const vrel = v3.len(v3.sub(c.v, a.wind)) * 1000, kick = v3.mul(G.gust, couplingAt(a.density, vrel) * dt);
  if (c.faOff && c.mode === 'normal') c.v = v3.add(c.v, kick);
  else {
    c.gv = v3.add(v3.mul(c.gv || [0, 0, 0], Math.max(0, 1 - dt / GUST_CATCH_S)), kick);
    c.p = v3.add(c.p, v3.mul(c.gv, dt));
  }
  // (and turned and shaken by it: a lurch the stick has to hold, at rest as much as at speed)
  const t = mt, k = G.intensity, w = (q) => Math.sin(t * (1.7 + 0.9 * q) + q * 2.3) * Math.sin(t * (0.61 + 0.37 * q) + q);
  turn(c, c.r, w(1) * k * 0.3 * dt); turn(c, c.f, w(2) * k * 0.45 * dt); turn(c, c.u, w(3) * k * 0.2 * dt);
  c.shake = Math.max(c.shake, Math.min(0.6, 0.55 * k));
  c.gust = { k, ms: G.gustMS };
}
/** Near a world's ground: the terrain under you, a landing if gear down and gentle, a scrape if not; in a giant's air, its weather (airStep). */
function groundContact(scene, c, input, dt) {
  const body = scene.byId[c.fr.id];
  if (!body || body.kind === 'star') return;
  const n = v3.norm(c.p), r = v3.len(c.p);
  // an ocean station's deck (oceanstation.js): over one of its pads the ground is the pad, a few meters over the sea
  const deck = deckAt(scene, body, n), h = deck ? deck.h : relief(body, n);
  if (!solid(body)) {
    airStep(scene, c, dt, body);
    // an aerostat station in the air: kept out of it, and its pads to land on
    for (const sp of aerostatsOf(scene)) {
      if (sp.body !== body || v3.len(v3.sub(c.p, sp.P)) > 4) continue;
      const hit = kindOf(sp).contact(sp, c, input);
      if (hit && hit.landed) {
        // (a clearance given by another aerostat doesn't hold here)
        if (c.spireId && c.spireId !== sp.id) c.dockSpire = null;
        c.mode = 'landed'; c.v = [0, 0, 0]; c.throttle = 0; c.atSpire = hit.pad; c.spireId = sp.id;
        const b = ortho(v3.sub(c.f, v3.mul(sp.u, v3.dot(c.f, sp.u))), sp.u); c.f = b.f; c.r = b.r; c.u = b.u;
        if (c.dockSpire && c.dockSpire !== hit.pad) { c.dockSpire = hit.pad; say(c, `Down on pad ${hit.pad}, not the one given: ${sp.name} lets it go. The boarding tube is coming out to you`, 5); }
        else say(c, c.dockSpire ? `Landed at ${sp.name}, pad ${hit.pad}. The boarding tube is coming out to you` : `Down on ${sp.name}'s pad ${hit.pad}, uncleared: request docking for the boarding tube`, 5);
        event(c, 'landed', { body: body.name, spire: sp.name, pad: hit.pad, cleared: !!c.dockSpire });
        c.tubeT = 0;
        break;
      }
    }
    return;
  }
  // open water: the moving sea (sea.js, the same surface the picture draws), the one contact decision for it
  if (isLakeWorld(body) && !deck && thinUnder(body, c, n)) { iceHold(body, c, input, dt, n, r); if (input.up <= 0) c.safeP = c.p.slice(); return; }
  if ((body.seas || isLakeWorld(body)) && !deck && wetAt(body, n)) { seaContact(scene, body, c, input, dt, n, r); c.safeP = c.p.slice(); return; }
  const hAt = scene.bases && scene.bases.some((b) => b.ocean) ? (m) => { const d = deckAt(scene, body, m); return d ? d.h : relief(body, m) + boulderTop(body, m); } : undefined; // (the deck's height under the feet that stand on it)
  const alt = r - body.R - h - c.spec.clear;
  // landing assist: with the gear down near the ground, the ship levels itself (unless that's switched off: autoLevel)
  if (c.gear && alt < 2.5 && input.roll === 0 && c.autoLevel !== false) {
    // (close in, to the ground under its feet as it lies; higher up, to the world's up)
    const up = alt < 0.3 && c.kind !== 'rover' ? groundUnderLegs(body, c, hAt).N : n;
    const ax = v3.cross(c.u, up), s = v3.len(ax);
    if (s > 1e-4) turn(c, v3.mul(ax, 1 / s), Math.min(Math.asin(Math.min(1, s)), 0.5 * dt));
  }
  // and the last few tens of meters down are gentle, whatever the thrusters were told
  if (c.gear && alt < 0.06) { const vd = v3.dot(c.v, n); if (vd < -0.004) c.v = v3.add(c.v, v3.mul(n, -0.004 - vd)); }
  if (alt >= 0) { c.safeP = c.p.slice(); return; }
  const vr = v3.dot(c.v, n);
  // a wall, not a slope: the ground has risen far more over one step than a slope can (a cliff, a coast's edge): the craft hits it, stays where it was and bounces off, and is never lifted up onto the top
  if (-alt > 0.03 + 2 * v3.len(c.v) * dt && c.safeP && v3.len(v3.sub(c.safeP, c.p)) < 2) {
    const sn = v3.norm(c.safeP), wall = v3.sub(c.p, c.safeP), wn = v3.sub(wall, v3.mul(sn, v3.dot(wall, sn))), wl = v3.len(wn);
    c.p = c.safeP.slice();
    const wv = wl > 1e-9 ? v3.mul(wn, 1 / wl) : null, into = wv ? v3.dot(c.v, wv) : 0;
    if (wv && into > 0) c.v = v3.sub(c.v, v3.mul(wv, into * 1.3));
    c.impact = Math.max(c.impact || 0, Math.max(into, 0) * 1000 * (c.gear ? 0.5 : 1)); c.shake = 0.4;
    say(c, 'Collision with the cliff: pull up and go round', 1.5);
    return;
  }
  c.p = v3.mul(n, body.R + h + c.spec.clear);
  if (c.liftOffT > 0) return; // (just lifted off: pushed up to the ground's height, not set down again)
  const st = c.gear && c.kind !== 'rover' ? settleOn(body, c, hAt) : null;
  if (st && !st.ok && -vr < 0.007) {
    // too steep for its gear: no settling here; it slides off down the slope
    if (vr < 0) c.v = v3.sub(c.v, v3.mul(n, vr));
    c.v = v3.add(c.v, v3.mul(st.downhill, ((body.g || 9.8) / 1000) * Math.max(Math.sin(st.slope), st.rock ? 0.2 : 0) * dt));
    if (st.rock && st.slope <= st.max) say(c, `Rock under the hull: ${st.rock.toFixed(1)} m of it, the belly clears ${bellyRoom(c).toFixed(1)} m. Find clearer ground`, 1.2);
    else say(c, `Too steep to set down: ${Math.round((st.slope * 180) / Math.PI)}°, the gear takes ${Math.round((st.max * 180) / Math.PI)}°. Find flatter ground`, 1.2);
    return;
  }
  if (c.gear && -vr < 0.007 && v3.dot(c.u, n) > 0.82 && !(input.up > 0)) {
    c.mode = 'landed'; c.v = [0, 0, 0]; c.throttle = 0;
    // its feet on the ground as it lies: the hull tilted to the plane through them, resting on them
    const up = st ? st.N : n;
    if (st) c.p = st.p;
    const b = ortho(v3.sub(c.f, v3.mul(up, v3.dot(c.f, up))), up); c.f = b.f; c.r = b.r; c.u = b.u;
    // on the pad a settlement gave you?
    const base = c.dockBase && scene.bases.find((x) => x.id === c.dockBase.base);
    const pad = base && base.pads.find((p) => p.n === c.dockBase.pad);
    const padD = pad ? Math.acos(Math.min(1, v3.dot(n, pad.nb))) * body.R : 0; // (km)
    if (pad && padD < pad.r && base.ocean && padD * 1000 > padRoom(Math.max(c.spec.box[0], c.spec.box[1]))) say(c, `Hanging over the edge of pad ${pad.n}: lift and set down nearer its middle`, 5);
    else if (pad && padD < pad.r) { c.atBase = base.id; say(c, `Landed at ${base.name}, pad ${pad.n}`, 5); event(c, 'landed', { body: body.name, base: base.name, pad: pad.n }); }
    else { say(c, `Touchdown on ${body.name}`, 3); event(c, 'landed', { body: body.name }); }
  } else {
    c.impact = Math.max(c.impact || 0, -vr * 1000 * (c.gear ? 0.5 : 1));
    c.v = v3.sub(c.v, v3.mul(n, vr * 1.3)); c.shake = 0.4;
    say(c, c.gear ? 'Hard contact: come down slower, level' : 'Ground contact: gear down to land (L)', 1.5);
  }
}

/**
 * Whether thin sea ice (or a lead narrower than the hull) lies under a ship's middle or any foot, near the ground (lakes.js: Kelvaris). Open water under every one of them is not: a hull may set
 * down on it (seaContact).
 */
export function thinUnder(body, c, n) {
  if ((v3.len(c.p) - body.R - c.spec.clear) * 1000 > 12) return false;
  const at = [n, ...gearLegs(c).map(([x, y]) => v3.norm(v3.add(c.p, v3.mul(v3.add(v3.mul(c.f, x), v3.mul(c.r, y)), 0.001))))];
  if (at.every((m) => lakeWet(body, m))) return false;
  return at.some((m) => iceMarginM(body, m) < 0);
}
/** The ice will not take a ship: it is held a few meters over it, warned, until it goes elsewhere or climbs (breaking through is not built). */
export const ICE_HOLD = 0.004;
function iceHold(body, c, input, dt, n, r) {
  const above = r - body.R - FREEBOARD_M / 1000 - c.spec.clear, vr = v3.dot(c.v, n);
  if (above >= ICE_HOLD + 0.002 || input.up > 0) return;
  if (vr < 0) c.v = v3.sub(c.v, v3.mul(n, vr));
  if (above < ICE_HOLD) c.p = v3.add(c.p, v3.mul(n, Math.min(ICE_HOLD - above, (above < 0 ? 0.01 : 0.004) * dt)));
  say(c, 'Thin ice: it will not take the ship. Set down farther from the leads', 2);
}

/** How far off the water a craft rides over open sea (km): its hull's bottom two meters over the waves under it. */
export const SEA_HOLD = 0.002;
/** How quickly a craft riding the sea closes on its height over it (s): the gap shrinking by e in this time. */
const SEA_TAU = 0.25;
/**
 * Over open water (Damian's sea, an earth-like world's): the sea under the craft as it is at this moment of the
 * mission's clock (sea.js surfaceAt: the waves the picture draws; seaUnder: their level under its hull), and the one
 * decision about it. Nothing to stand the gear on: within its hold of the water (SEA_HOLD over the waves) the craft is
 * lifted toward that height by its own thrusters, as fast as they can push it upward and no faster, so a crest rising
 * quicker than that can overtake it (Blackwater's), and it settles back as a trough passes; with the stick held up it
 * climbs away as it likes. Hitting the water fast is a knock (c.impact, as the ground's); in it, the water drags at it
 * (half rho Cd A v squared, rho 1,025 kg/m3). A craft riding the swell with the stick left alone eases its up to the
 * water's.
 */
function seaContact(scene, body, c, input, dt, n, r) {
  // (above the tallest wave the patches could raise, with room to spare for the hull's own reach: no need to ask the sea at all)
  if (input.up > 0 || (r - body.R - c.spec.clear) * 1000 > seaMaxM(body, n) + SEA_HOLD * 1000 + 6) { c.seaRise = 0; return; }
  const mt = scene.mt ?? 0, under = seaUnder(body, c, mt), top = under.top;
  const above = r - body.R - top - c.spec.clear;
  // (riding it within a few meters of its hold: higher up, the flight's own hover holds the ship where it is)
  if (above >= SEA_HOLD + 0.004 || input.up > 0) { c.seaRise = 0; return; }
  const S = c.spec, vr = v3.dot(c.v, n);
  stepSplash(c, dt);
  // WATER LANDING allowed: the gear down and coming gently onto it, the craft sets down and floats (or sinks: float.js)
  if (c.waterLanding && c.gear && above * 1000 < 1 && vr > -0.006 && !(input.up > 0)) {
    c.mode = 'landed'; c.afloat = true; c.throttle = 0; c.float = newFloat(vr * 1000); c.seaRise = 0; c.atBase = null;
    say(c, floats(c, body) ? 'Set down on the water: afloat' : 'This hull does not float: lift off', 4);
    emitSplash(c, body, v3.norm(c.p), Math.max(1, -vr * 1000), c.spec.box[1]);
    event(c, 'landed', { body: body.name, water: true });
    return;
  }
  // in the water: a knock coming in fast; then its drag on the way through
  if (above < 0) {
    if (vr < -0.004) { c.impact = Math.max(c.impact || 0, -vr * 1000 * (c.gear ? 0.5 : 1)); c.shake = Math.max(c.shake || 0, 0.5); say(c, 'Into the water: pull up', 1.5); }
    const sp = v3.len(c.v);
    if (sp > 1e-6) {
      const [L, W, Hh] = S.box || [10, 5, 2], wet = Math.min(1, (-above * 1000) / Math.max(1, Hh)), area = W * Hh, mass = (2e4 * L * W * Hh) / 600;
      emitSplash(c, body, v3.norm(c.p), sp * 1000, W, dt);
      const k = Math.min(1, ((0.5 * liquidOf(body).rho * 0.8 * area * wet * sp * 1000) / mass) * dt); // (the share of its speed the water takes this step)
      c.v = v3.mul(c.v, 1 - k);
    }
  }
  // held over the swell by its thrusters: up and down with the water under it, its rise and fall (c.seaRise, km/s: the
  // thrusters' own, apart from the flight's hover) changed no faster than they can push
  const aUp = S.accel * ((S.lat || S.accel) / S.vmax), hold = c.waterLanding && c.gear && c.kind !== 'rover' ? 0 : SEA_HOLD, want = (hold - above) / SEA_TAU, // (WATER LANDING with the gear down: let down onto it)
     was = c.seaRise || 0;
  c.seaRise = was + Math.max(-aUp * dt, Math.min(aUp * dt, want - was));
  if (hold === 0 && c.seaRise < -0.003) c.seaRise = -0.003; // (and gently: 3 m/s at most)
  c.p = v3.add(c.p, v3.mul(n, c.seaRise * dt));
  if (vr < 0 && above < SEA_HOLD) c.v = v3.sub(c.v, v3.mul(n, vr)); // (no further down through it than the swell takes it)
  // never left far under: a crest that buries it deeper than its height lets it go only as fast as it can climb
  if (above < -0.03) c.p = v3.mul(n, body.R + top + c.spec.clear - 0.03);
  // riding it: up eased toward the water's own
  if (!input.roll && !input.pitch) {
    const ax = v3.cross(c.u, under.N), sn = v3.len(ax);
    if (sn > 1e-4) turn(c, v3.mul(ax, 1 / sn), Math.min(Math.asin(Math.min(1, sn)), 2 * dt * Math.asin(Math.min(1, sn))));
  }
  say(c, c.waterLanding ? 'Lower the gear and come down gently to set down on the water' : 'Open water: no landing on the sea (holding the hover). Allow WATER LANDING in ship functions to set down', 2);
}
/** A step of a craft afloat on a world's sea (float.js): buoyancy, the roll and pitch of the swell, drift; flooding and sinking; its splashes. */
function floatOn(scene, body, c, dt) {
  const mt = scene.mt ?? 0, out = floatStep(body, c, dt, mt, { bed: (n) => bedAt(body, n) });
  stepSplash(c, dt);
  if (out.splash > 1.2) emitSplash(c, body, v3.norm(c.p), out.splash, c.spec.box[1]);
  c.shake = Math.max(c.shake || 0, Math.min(0.3, out.splash * 0.03));
  if (out.sinking) say(c, out.depth > 0 ? `Sinking: ${Math.round(out.depth)} m under. Lift off (launch)` : 'Taking on water: lift off (launch)', 2);
  else if (c.float.flood > 0.15) say(c, `Water over the deck: ${Math.round(c.float.flood * 100)}% flooded. Lift off before it goes`, 2);
}
/**
 * The sea under a craft (sea.js surfaceAt, at mission time mt): { top (km over the world's radius: the water's level
 * under its hull, its middle and its bow, stern and either side together, so the short waves a hull spans average
 * out), N (the water's up there: the plane through those four) }.
 */
export function seaUnder(body, c, mt) {
  const [L, W] = c.spec.box || [10, 5], n = v3.norm(c.p), pts = [];
  let sum = 0;
  for (const [x, y] of [[0, 0], [0.5 * L, 0], [-0.5 * L, 0], [0, 0.5 * W], [0, -0.5 * W]]) {
    const m = x || y ? v3.norm(v3.add(c.p, v3.mul(v3.add(v3.mul(c.f, x), v3.mul(c.r, y)), 0.001))) : n, s = surfaceAt(body, m, mt), h = Math.max(s.waterM, s.bedM) / 1000;
    sum += h; pts.push(v3.mul(m, body.R + h));
  }
  let N = v3.norm(v3.cross(v3.sub(pts[1], pts[2]), v3.sub(pts[3], pts[4])));
  if (!(v3.len(N) > 0.5)) N = n;
  else if (v3.dot(N, n) < 0) N = v3.mul(N, -1);
  return { top: sum / 5, N };
}

// ───────── landing on the ground as it lies ─────────
/** The steepest ground each kind of craft's gear takes (degrees): a ship's legs less than the skiff's skids. */
export const MAX_SLOPE_DEG = { ship: 14, skiff: 20 };
export const maxSlopeOf = (c) => ((c.spec && c.spec.maxSlope) ?? MAX_SLOPE_DEG[c.kind] ?? 14) * (Math.PI / 180);
/** The four feet a craft stands on, in its own frame (m: x forward, y to starboard), from its box. */
export function gearLegs(c) {
  const [L, W] = c.spec.box || [10, 5];
  return [[0.55 * L, 0.62 * W], [0.55 * L, -0.62 * W], [-0.55 * L, -0.62 * W], [-0.55 * L, 0.62 * W]];
}
/**
 * The ground under a craft's feet as it is now: { feet (body-fixed km, each foot's ground), N (the plane through them,
 * up), mid (their middle), slope (rad, from the world's own up there), n (that up) }. hAt(n): the ground's height
 * there (km over the radius: the relief and the boulders on it, unless given another for the tests).
 */
export function groundUnderLegs(body, c, hAt = (n) => relief(body, n) + boulderTop(body, n)) {
  const feet = gearLegs(c).map(([x, y]) => {
    const P = v3.add(c.p, v3.mul(v3.add(v3.mul(c.f, x), v3.mul(c.r, y)), 0.001)), n = v3.norm(P);
    return v3.mul(n, body.R + hAt(n));
  });
  // (the plane's normal by Newell's sum round the four, turned outward)
  let N = [0, 0, 0];
  for (let i = 0; i < feet.length; i++) { const a = feet[i], b = feet[(i + 1) % feet.length]; N = v3.add(N, [(a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])]); }
  const mid = v3.mul(feet.reduce((s, q) => v3.add(s, q), [0, 0, 0]), 1 / feet.length), n = v3.norm(mid);
  N = v3.norm(N);
  if (v3.dot(N, n) < 0) N = v3.mul(N, -1);
  // the ground under the hull between the feet (their middle, and the middle of each side): a boulder there standing up through the plane they make, in m, and where
  let belly = 0, bellyAt = null;
  const under = [mid, ...feet.map((a, i) => v3.mul(v3.add(a, feet[(i + 1) % feet.length]), 0.5))];
  for (const q of under) {
    const m = v3.norm(q), top = v3.mul(m, body.R + hAt(m)), rise = v3.dot(v3.sub(top, mid), N) * 1000;
    if (rise > belly) { belly = rise; bellyAt = top; }
  }
  return { feet, N, mid, n, slope: Math.acos(Math.max(-1, Math.min(1, v3.dot(N, n)))), belly, bellyAt };
}
/** How much rock a craft's belly clears between its feet (m): a share of the height its origin stands over the ground. */
export const bellyRoom = (c) => c.spec.clear * 1000 * 0.3;
/**
 * Whether a craft can settle where it's coming down, and how: { ok, slope (rad), max (rad), N, p (where its middle
 * rests: its feet on the ground, its body tilted to it), downhill (the way it slides where it can't), rock (m: a boulder
 * under its belly higher than it clears: no settling on it, as on a slope too steep) }.
 */
export function settleOn(body, c, hAt) {
  const g = groundUnderLegs(body, c, hAt), max = maxSlopeOf(c);
  const across = v3.sub(g.N, v3.mul(g.n, v3.dot(g.N, g.n))), downhill = v3.len(across) > 1e-9 ? v3.norm(across) : [0, 0, 0];
  const rock = g.belly > bellyRoom(c) ? g.belly : 0;
  // (a boulder under the belly on level ground: it slides off away from it)
  let away = downhill;
  if (rock && g.slope <= max && g.bellyAt) { const d = v3.sub(g.mid, g.bellyAt), h = v3.sub(d, v3.mul(g.N, v3.dot(d, g.N))); if (v3.len(h) > 1e-9) away = v3.norm(h); }
  return { ok: g.slope <= max && !rock, slope: g.slope, max, N: g.N, p: v3.add(g.mid, v3.mul(g.N, c.spec.clear)), downhill: away, rock };
}

/** The settlement whose field is near a craft (within 8 km), or null. */
export function baseNear(scene, c, km = 8) {
  if (c.fr.kind !== 'spin') return null;
  for (const b of scene.bases) {
    if (b.bodyId !== c.fr.id) continue;
    const body = scene.byId[b.bodyId];
    if (v3.len(v3.sub(c.p, v3.mul(b.nb, body.R + b.h))) < km) return b;
  }
  return null;
}

/** Ask the station (or a settlement on the ground below) for a pad. busy: pads someone else is using. */
export function requestDocking(scene, c, busy = [], spireBusy = []) {
  // an aerostat in a giant's air (aerostat.js): a pad, a sealed tube out to you once you're down
  // (spireBusy: the pads its traffic wants, as a list, or a function of the aerostat)
  const sp = aerostatNear(scene, c, 8);
  if (sp) {
    if (c.spireId && c.spireId !== sp.id) { c.dockSpire = null; c.atSpire = null; }
    c.spireId = sp.id;
    spireBusy = typeof spireBusy === 'function' ? spireBusy(sp) : spireBusy;
    if (c.atSpire && c.dockSpire) return `Docked at ${sp.name}, pad ${c.atSpire}`;
    if (c.mode !== 'normal' && c.mode !== 'landed') return 'Drop to normal space first';
    if (c.atSpire) { c.dockSpire = c.atSpire; return `${sp.name}: you're down on pad ${c.atSpire}. Cleared: the boarding tube is coming out to you`; }
    if (c.dockSpire) return `Already cleared for ${sp.name}, pad ${c.dockSpire}`;
    // (a pad no visiting ship wants soon; if every one is, the one turned to)
    const n0 = Math.floor((scene.t * 3.7) % sp.pads.length), free = sp.pads.map((_, i) => 1 + ((n0 + i) % sp.pads.length)).filter((n) => !spireBusy.includes(n));
    if (!free.length) return `${sp.name}: all pads are taken. Hold off and ask again shortly`;
    c.dockSpire = free[0];
    return `${sp.name}: cleared for pad ${c.dockSpire}. Gear down and set down on it; the boarding tube comes out to you`;
  }
  const base = baseNear(scene, c);
  if (base) {
    if (c.atBase) return `Landed at ${base.name}`;
    if (c.mode !== 'normal') return 'Drop to normal space first';
    if (c.dockBase) return `Already cleared for ${base.name}, pad ${c.dockBase.pad}`;
    c.dockBase = { base: base.id, pad: 1 + Math.floor((scene.t * 3.7) % base.pads.length) };
    return `${base.name}: cleared for pad ${c.dockBase.pad}. Gear down and set down on it`;
  }
  const st = scene.station;
  if (!st) return 'There is no station in this system';
  if (c.mode === 'docked') return `Docked at ${st.name}`;
  if (c.mode !== 'normal') return 'Drop to normal space first';
  const W = toWorld(scene, c.fr, c.p);
  if (v3.len(v3.sub(W, st.c)) > 8 && c.fr.kind !== 'station') return `Too far from ${st.name}: come within 8 km`;
  const size = craftSize(c), key = padKey(scene, st), load = padLoadOf(st), T = padTime(scene);
  if (c.dock) {
    // a clearance kept from before (another ship's, or one given before the pads had sizes) that this ship doesn't fit:
    // asked for again
    const held = PADS.find((p) => p.n === c.dock);
    if (held && fitsPad(size, held)) return `Already cleared for pad ${c.dock}, ${PAD_SIZES[held.size].name}`;
    c.dock = null; c.clearUntil = null;
  }
  // in the line already: your turn comes as the pads in front of you free, one at a time (padStep gives it to you)
  if (c.queue && c.queue.size === size) {
    const q = queueStatus(key, load, c.queue, T);
    if (!q.pad) return queueText(st, c, q);
    return grantPad(scene, c, st, q.pad);
  }
  c.queue = null;
  // every pad is a guest pad: any face, whichever your size fits and no ship has or wants soon
  const pad = padFor(scene, c, [...busy, ...busyPads(key, load, T, HOLD_S)]);
  if (!pad) {
    c.queue = { size, since: T, ahead: waitersAhead(key, load, size, T) };
    return queueText(st, c, queueStatus(key, load, c.queue, T));
  }
  return grantPad(scene, c, st, pad.n);
}
/** Gives the craft a pad, for CLEAR_S seconds to be on it. */
function grantPad(scene, c, st, n) {
  const pad = PADS[n - 1];
  c.dock = n; c.queue = null; c.dockT = padTime(scene); c.clearUntil = c.dockT + CLEAR_S;
  return `${st.name}: cleared for pad ${c.dock}, ${PAD_SIZES[pad.size].name}. Roll to the slot's turn and fly in`;
}
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** What the station says to a ship in its line, and what the HUD shows: { n (their place), wait (s, or null) }. */
function queueText(st, c, q) {
  c.queue.n = q.n; c.queue.wait = q.wait;
  return `${st.name}: no pad free for a ${PAD_SIZES[c.queue.size].name} ship, you're number ${q.n} in the queue, hold outside the slot${q.wait != null ? `. About ${mmss(q.wait)} to wait` : ''}`;
}
/** The HUD's line for a ship in the line, or null. */
export const queueLine = (c) => (c.queue && c.queue.n ? `QUEUE ${c.queue.n} · ${PAD_SIZES[c.queue.size].name.toUpperCase()} PAD · ${c.queue.wait != null ? `EST. WAIT ${mmss(c.queue.wait)}` : 'WAIT UNKNOWN'}` : null);
/** The HUD's line for a clearance that runs out (s left), or null. */
export const clearanceLeft = (scene, c) => (c.dock && c.clearUntil != null && c.mode === 'normal' ? Math.max(0, c.clearUntil - padTime(scene)) : null);
/**
 * Once a frame: a ship in the line is given the pad whose turn it is (returns { kind: 'granted', text, pad }), and a
 * clearance that wasn't used within CLEAR_S lapses ({ kind: 'expired', text }); a ship that has left the station's
 * neighborhood leaves the line. null when nothing happened.
 */
export function padStep(scene, c) {
  const st = scene.station;
  if (!st || c.kind !== 'ship') return null;
  const T = padTime(scene);
  if (c.mode === 'docked') { c.queue = null; c.clearUntil = null; return null; }
  if (c.queue) {
    if (c.fr.kind !== 'station' && v3.len(v3.sub(toWorld(scene, c.fr, c.p), st.c)) > 12) { c.queue = null; return { kind: 'left', text: `${st.name}: you've left the queue` }; }
    const q = queueStatus(padKey(scene, st), padLoadOf(st), c.queue, T);
    if (q.pad) { const text = grantPad(scene, c, st, q.pad); return { kind: 'granted', text, pad: c.dock }; }
    c.queue.n = q.n; c.queue.wait = q.wait;
    return null;
  }
  if (c.dock && c.clearUntil != null && T > c.clearUntil) {
    const n = c.dock; c.dock = null; c.clearUntil = null; c.ap = null;
    return { kind: 'expired', text: `${st.name}: your clearance for pad ${n} has lapsed. Request docking again` };
  }
  return null;
}
/**
 * The pad a station gives a craft: the smallest size it fits, of those free (busy: pad numbers taken); null if none. Of the
 * smallest, the quickest to reach (from the mouth of the tunnel, and the less it asks you to roll from the slot's up),
 * one of the three best by the minute, so the faces are shared out rather than the floor's always going first.
 */
export function padFor(scene, c, busy = []) {
  const size = craftSize(c), free = PADS.filter((p) => !busy.includes(p.n) && fitsPad(size, p));
  if (!free.length) return null;
  const least = Math.min(...free.map((p) => SIZE_RANK[p.size])), pick = free.filter((p) => SIZE_RANK[p.size] === least);
  const cost = (p) => Math.hypot(STATION.hangar.x[1] - p.c[0], STATION.hangar.A) + 160 * Math.acos(Math.max(-1, Math.min(1, p.up[2]))) / Math.PI;
  pick.sort((a, b) => cost(a) - cost(b) || a.n - b.n);
  const k = Math.min(3, pick.length), h = strHash(`${scene.sys ? scene.sys.id : ''}:pick:${Math.floor((scene.t || 0) / 60)}:${c.type || ''}`);
  return pick[Math.floor(hash(h, 1) * k)];
}
/** Whether a craft fits the pad it's cleared for (or sits on); true with none. */
export const fitsOwnPad = (c) => { const p = c.dock && PADS.find((q) => q.n === c.dock); return !p || fitsPad(craftSize(c), p); };

/**
 * The rover's vertical thrusters (Elite's SRV jump): held, they push it up at JET_UP m/s² more than the world pulls,
 * while their charge lasts (JET_S seconds from full); it comes back at JET_RECHARGE of a full charge a second, times
 * the systems' power (roverSysK). Coming down faster than LAND_HARD m/s is a hard landing.
 */
export const JET_S = 1.6, JET_UP = 5, JET_RECHARGE = 0.22, LAND_HARD = 7;
/** The rover's power distributor [systems, engines, weapons] (half pips, as the ship's): the engines' share sets its top speed and pull (85% with none, 115% with all of it); the systems' the thrusters' recharge (half with none, half as much again with all). */
export const roverEngK = (pips) => 0.85 + 0.0375 * (pips || [4, 4, 4])[1];
export const roverSysK = (pips) => 0.5 + 0.125 * (pips || [4, 4, 4])[0];
/**
 * The rover: wheels on the ground, throttle and steering, the slope tilting it. The wheels take it to the throttle's
 * speed, up hill and down. Let go of the throttle and, drive assist off (as it starts: c.assist not true), it slows
 * to a stop; on, it holds the speed it had, up hill and down, until you brake or drive it faster or slower (reverse
 * or the brake slows it). input.up fires the thrusters: in the air
 * (c.hop m over the ground, rising at c.vh m/s) the wheels do nothing, it carries on as it left the ground, and
 * input.pitch and input.roll turn it (airTurn).
 */
/** The rover in the air: how fast it rolls and pitches on its thrusters at most (rad/s), how quickly that rate and the tilt's limit ease in (1/s), how far off level the stick can take it (deg), and how far off level it can come down (deg). */
export const AIR_RATE = 1.1, AIR_EASE = 6, AIR_TILT = 45;
const LAND_TILT = 22;
/** The steepest slope the rover's wheels will climb (deg). */
export const SLOPE_MAX = 34;
/**
 * Terrain version 3 has cliffs. Ground falling away steeper than FALL_SLOPE (deg) under a rover or your boots is left: you fall (nothing stops you driving off). Ground standing up ahead of the
 * Beetle steeper than WALL_SLOPE (deg), higher than its belly clears, is a wall: it stops there.
 */
export const FALL_SLOPE = 48, WALL_SLOPE = 62;
const cliffs = (body) => versionOf(body) >= TERRAIN_V3;
/** A wheel hangs (or is pushed up) no further than this from the hull's own ground (m), at (x, y) m from its middle. */
const droop = (h, x, y) => Math.max(-(1.2 * Math.hypot(x, y) + 0.4), Math.min(1.2 * Math.hypot(x, y) + 0.4, h));
function drive(scene, c, input, dt) {
  const body = scene.byId[c.fr.id];
  if (!body) return;
  // grip by gravity: on a light world the wheels hold the ground less, so it speeds up and stops slower
  const S = c.spec, g = body.g || 1.6, grip = Math.min(1, 0.35 + 0.65 * Math.sqrt(g / 9.81)), engK = roverEngK(c.pips), vmax = S.vmax * engK, accel = S.accel * engK * grip;
  const n0 = v3.norm(c.p), air = (c.hop || 0) > 0;
  // the thrusters
  c.jet = Math.min(1, c.jet ?? 1);
  c.jetOn = !!(input.up > 0) && c.jet > 0;
  c.jet = c.jetOn ? Math.max(0, c.jet - dt / JET_S) : Math.min(1, c.jet + JET_RECHARGE * roverSysK(c.pips) * dt);
  if (c.jetOn || air) {
    c.vh = (c.vh || 0) + ((c.jetOn ? g + JET_UP : 0) - g) * dt;
    c.hop = (c.hop || 0) + c.vh * dt;
    if (c.hop <= 0) {
      // down: how far off level it came down (its up against the world's), as hard as coming down fast
      const tilt = Math.acos(Math.max(-1, Math.min(1, v3.dot(c.u, cliffs(body) ? groundNormal(body, n0, 2) : n0)))) * 180 / Math.PI; // (version 3: off the ground it comes down on, however steep)
      if (tilt > LAND_TILT) { c.shake = Math.min(1, 0.4 + (tilt - LAND_TILT) * 0.02); c.speedRover *= 0.4; say(c, `Came down ${Math.round(tilt)}° off level: level it before touchdown`, 2.5); }
      else if (-c.vh > LAND_HARD) { c.shake = Math.min(1, (-c.vh - LAND_HARD) * 0.12 + 0.3); say(c, `Hard landing: ${(-c.vh).toFixed(0)} m/s`, 2); }
      const vin = -c.vh;
      c.touchV = vin; // (the body's springs take it: beetle-ride.js)
      c.landed = -c.vh + (tilt > LAND_TILT ? (tilt - LAND_TILT) * 0.2 : 0); c.hop = 0; c.vh = 0;
      // thrown up by a rock: down on its suspension, it bounces a little (and a hard one wears the hull); a rover landing on its thrusters does not
      if (c.rockAir) {
        c.rockAir = false; c.rockJolt = Math.max(c.rockJolt || 0, Math.min(1, vin / 10)); c.shake = Math.max(c.shake || 0, Math.min(1, vin * 0.08));
        if (vin > 9) c.impact = Math.max(c.impact || 0, vin * 0.6);
        if (vin > 3) { c.hop = 1e-4; c.vh = vin * 0.25; c.rockAir = vin * 0.25 > 3; }
      }
    }
  }
  if (!air) {
    const goal = input.brake ? 0 : c.throttle > 0.02 ? c.throttle * vmax : c.throttle < -0.02 ? -S.rev : 0, v = c.speedRover;
    // (assist on, the throttle let go: it holds the speed it has; else to the throttle's, braking to a stop let go)
    const hold = c.assist === true && !input.brake && Math.abs(c.throttle) <= 0.02;
    if (!hold) {
      const brake = input.brake ? 4 : goal === 0 ? 1.5 : 1;
      c.speedRover += Math.sign(goal - v) * Math.min(Math.abs(goal - v), accel * dt * brake);
    }
    // the slope: past SLOPE_MAX it won't climb (it slides back, slowly); downhill, it runs on a little
    const ahead = c.ride && c.ride.set ? c.ride.groundPitch : Math.asin(Math.max(-1, Math.min(1, v3.dot(c.f, n0)))); // (the ground's own slope under the six wheels, not the body's squat or dive)
    const grade = ahead * Math.sign(c.speedRover || 1) * 180 / Math.PI;
    if (grade > SLOPE_MAX && Math.abs(c.speedRover) > 0) { c.speedRover -= Math.sign(c.speedRover) * Math.min(Math.abs(c.speedRover) + 0.0005, g * 0.0004 * dt * 10); if (!c.msgT || c.msgT < 0.2) say(c, `Too steep: ${Math.round(grade)}°, more than the wheels will climb`, 1.6); }
    c.yawRate = input.yaw * S.turn * Math.min(1, Math.abs(c.speedRover) / 0.004 + 0.2) * Math.sign(c.speedRover || 1);
    turn(c, n0, hand(c) * c.yawRate * dt);
  }
  // along the ground, then down onto it
  const fwd = v3.norm(v3.sub(c.f, v3.mul(n0, v3.dot(c.f, n0))));
  const was = c.p;
  // wading (the water's drag): the deeper, the slower
  const deep0 = waterDepthM(body, n0), slow = deep0 > 0 ? Math.min(1, deep0 / S.water.wade) : 0;
  if (slow > 0) c.speedRover *= Math.max(0, 1 - 1.6 * slow * dt);
  c.p = v3.add(c.p, v3.mul(c.speedRover ? fwd : v3.mul(fwd, 0), c.speedRover * dt));
  // the rocks (rockdrive.js): a boulder's face above the hull's clearance and steeper than the wheels climb stops it, or turns it along the face
  const rocks = hasRocks(body), hm = rocks ? rockMeters(body) : null;
  if (rocks && c.speedRover) {
    const sgn = Math.sign(c.speedRover), blk = rockBlock(c, sgn, hm, SLOPE_MAX * Math.PI / 180, c.hop || 0);
    if (blk) {
      const hit = rockGlance(c.speedRover, sgn, blk);
      c.p = was; c.speedRover = hit.speed;
      if (hit.yaw) turn(c, n0, hand(c) * hit.yaw);
      if (hit.impact > 1) {
        c.impact = Math.max(c.impact || 0, hit.impact); c.rockHit = Math.max(c.rockHit || 0, Math.min(1, hit.impact / 20));
        c.shake = Math.max(c.shake || 0, Math.min(1, 0.2 + hit.impact * 0.04));
        say(c, hit.cos > 0.8 ? 'Collision: a boulder in the way' : 'Glancing off a boulder', 1.8);
      }
    }
  }
  // the trunks, big shrubs and cacti (flora-collide.js): pushed out of them, and met as a rock's face is: head-on it stops, at a glance it turns along
  const tree = roverMeetsFlora(body, c);
  if (tree && c.speedRover) {
    const sgn = Math.sign(c.speedRover);
    if (sgn * tree.nx > 0.05) {
      const hit = rockGlance(c.speedRover, sgn, { hf: tree.nx, hs: tree.ny });
      c.speedRover = hit.speed;
      if (hit.yaw) turn(c, n0, hand(c) * hit.yaw * 0.5);
      if (hit.impact > 1) {
        c.impact = Math.max(c.impact || 0, hit.impact); c.shake = Math.max(c.shake || 0, Math.min(1, 0.2 + hit.impact * 0.04));
        say(c, hit.cos > 0.8 ? 'Collision: a tree in the way' : 'Glancing off a tree', 1.8);
      }
    }
  }
  // (terrain version 3: a wall of rock in the way stops it; ground falling away is left, and it falls)
  if (cliffs(body)) {
    const step = Math.abs(c.speedRover) * dt * 1000; // (m)
    if (c.speedRover && wallAhead(body, c, fwd, Math.sign(c.speedRover), step)) {
      const into = Math.abs(c.speedRover) * 1000;
      c.p = was; c.speedRover *= -ROCK.bounce;
      if (into > 1) { c.impact = Math.max(c.impact || 0, into); c.shake = Math.max(c.shake || 0, Math.min(1, 0.2 + into * 0.04)); say(c, 'Collision: a wall of rock', 1.8); }
    }
    const fell = (relief(body, n0) - relief(body, v3.norm(c.p))) * 1000, moved = v3.len(v3.sub(c.p, was)) * 1000; // (m the ground under it dropped this step)
    if ((c.hop || 0) > 0) c.hop = Math.max(1e-4, c.hop + fell); // (in the air its height is its own: it does not follow the ground up or down)
    else if (fell > moved * Math.tan(FALL_SLOPE * Math.PI / 180) + 0.02) { c.hop = fell; c.vh = 0; }
  }
  c.v = v3.add(v3.mul(fwd, c.speedRover), v3.mul(n0, (c.vh || 0) / 1000)); // (and up or down, on its thrusters)
  // Kelvaris's sea ice: thin round the leads, and the Beetle won't go onto it (its nose or tail, whichever leads; backing away is always allowed)
  if (isLakeWorld(body)) {
    const lead = 4.5 * Math.sign(c.speedRover || 1), margin = (p) => iceMarginM(body, v3.norm(v3.add(p, v3.mul(fwd, lead * 0.001))));
    const m1 = margin(c.p);
    if (m1 < 0 && m1 < margin(was)) { c.p = was; c.v = [0, 0, 0]; c.speedRover = 0; say(c, `Thin ice ahead: the ${BEETLE_SHORT} won't go onto it`, 2); }
    else if (m1 < 40 && !(c.msgT > 0.2)) say(c, 'Thin ice nearby', 1.2);
  }
  // the sea: it wades the shallows, splashing, and stops where it gets deeper than it can wade (it can't float, unless a vehicle's own rule says so)
  const deep = waterDepthM(body, v3.norm(c.p));
  if (deep > S.water.wade && !S.water.floats && deep > deep0) { c.p = was; c.v = [0, 0, 0]; c.speedRover = 0; say(c, `Too deep: ${deep.toFixed(1)} m of water. The ${BEETLE_SHORT} can't float: back out`, 2); }
  else if (deep > 0.1 && Math.abs(c.speedRover) > 0.002) { emitSplash(c, body, v3.norm(c.p), Math.abs(c.speedRover) * 1000, 2.2, dt); if (!(c.msgT > 0.2)) say(c, `Wading: ${deep.toFixed(1)} m`, 1); }
  stepSplash(c, dt);
  c.wheelRoll = ((c.wheelRoll || 0) + c.speedRover * dt * 1000 / inWorld(beetleWheelRadius)) % (2 * Math.PI); // (the tire's turns: its radius, scaled with the rover)
  // the wheels as the path turns: the front angle that turn asks for at this speed (sharp slow, slight fast)
  const want = air ? 0 : frontAngleFor(c.yawRate || 0, c.speedRover * 1000);
  c.wheelSteer = (c.wheelSteer || 0) + (want - (c.wheelSteer || 0)) * Math.min(1, dt * 12);
  const n = v3.norm(c.p);
  const groundKm = (m) => { const d = waterDepthM(body, m); return d > 0 ? -Math.min(d, S.water.floats ? S.water.draft ?? d : d) / 1000 : relief(body, m); }; // (under the water the ground is the floor of the shallows)
  const at = (d) => { const m = v3.norm(d); return v3.mul(m, body.R + relief(body, m)); }; // (the relief: the rocks are each wheel's own, rockdrive.js: the same facets the renderer draws)
  const P = rocks ? rockRide(c, hm, dt, g) : null; // (each wheel on its own rock: the speed it costs, the jolts, being thrown up)
  // the body on its six wheels (beetle-ride.js): the ground under each tire, the relief and the rocks on it, the plane through them, the springs toward it
  const o = ortho(fwd, n), h = hand(o), flat = o.f, side = v3.mul(v3.norm(v3.cross(n, flat)), h); // (the level frame at the rover: ahead, and to starboard)
  const base = groundKm(n);
  const heights = WHEELS.map((w, i) => { const h = (groundKm(v3.norm(v3.add(v3.mul(n, body.R), v3.mul(v3.add(v3.mul(flat, w.x), v3.mul(side, w.y)), 0.001)))) - base) * 1000; return (cliffs(body) ? droop(h, w.x, w.y) : h) + (P ? P.e[i] : 0); });
  const up = c.hop > 0, R = c.ride || (c.ride = newRide());
  rideStep(R, {
    h: heights, base: base * 1000, dt, speed: c.speedRover * 1000, yawRate: c.yawRate || 0, air: up, hop: c.hop || 0, rockG: P ? P.G : 0, sink: c.touchV || 0,
    ...(up ? { pitch: Math.asin(Math.max(-1, Math.min(1, v3.dot(c.f, n)))), roll: Math.asin(Math.max(-1, Math.min(1, v3.dot(c.r, n)))) } : {}),
  });
  c.touchV = 0;
  if (!up) c.airRate = null;
  c.wheelTravel = R.travel;
  c.p = v3.mul(n, body.R + base + S.clear + (R.H + (c.hop || 0)) / 1000);
  if (up) {
    airTurn(c, input, n, h, dt); // (in the air the wheels do nothing: pitch and roll on the thrusters, to level it before it comes down)
    return;
  }
  const t = tiltFrame(o, R.pitch, R.roll, h);
  c.f = t.f; c.r = t.r; c.u = t.u;
  square(c);
}

/**
 * The Beetle's attitude with no wheel on the ground (Elite's SRV): input.pitch (nose up +) and input.roll (right side
 * down +), each -1..1; the throttle and the steering don't turn it. The turn rate eases to what's asked, AIR_RATE at
 * most. Its tilt off the world's up (n) eases to a stop at AIR_TILT; thrown further over than that (off a cliff, a
 * rock), it can be brought back but not tipped further. h: the frame's hand.
 */
function airTurn(c, input, n, h, dt) {
  const k = Math.min(1, dt * AIR_EASE), ask = (v) => Math.max(-1, Math.min(1, v || 0)) * AIR_RATE;
  const w = c.airRate || (c.airRate = { pitch: 0, roll: 0 });
  w.pitch += (ask(input.pitch) - w.pitch) * k; w.roll += (ask(input.roll) - w.roll) * k;
  const tilt = () => Math.acos(Math.max(-1, Math.min(1, v3.dot(c.u, n))));
  const was = tilt(), lim = AIR_TILT * Math.PI / 180;
  // (r is to starboard: a turn about the nose by -roll drops the right side; about r by -pitch, lifts the nose)
  const roll = h * w.roll * dt, pitch = -h * w.pitch * dt;
  if (roll) { const rr = rotate(c.r, c.f, -roll), uu = rotate(c.u, c.f, -roll); c.r = rr; c.u = uu; }
  if (pitch) { const ff = rotate(c.f, c.r, pitch), uu = rotate(c.u, c.r, pitch); c.f = ff; c.u = uu; }
  square(c);
  const now = tilt(), most = was + Math.max(0, lim - was) * k;
  if (now > most + 1e-12) { // (back toward up by what's over, so at the limit the stick still carries it round)
    const axis = v3.cross(c.u, n);
    if (v3.len(axis) > 1e-9) turn(c, v3.norm(axis), now - most);
  }
}

const BEETLE_SHORT = 'Beetle';
/** How deep (m) the water is over the ground a vehicle stands on, 0 on dry land (the drawn and felt coast: the sea's own floor, sea.js bedAt). */
export function waterDepthM(body, n) {
  if (!(body.seas || isLakeWorld(body)) || !wetAt(body, n)) return 0;
  return Math.max(0, -bedAt(body, n));
}
/** Whether a wall stands in the Beetle's way (terrain version 3): the ground at its leading edge (and a step on) higher than its belly clears and steeper than WALL_SLOPE, under either track or the middle. */
function wallAhead(body, c, fwd, sgn, step) {
  const lead = (sgn > 0 ? beetleStance.axles[2] : -beetleStance.axles[0]) * BEETLE_SCALE + ROCK.wheel + step, d = ROCK.face;
  const n = v3.norm(c.p), side = v3.norm(v3.cross(n, fwd)), here = relief(body, n);
  for (const y of [-beetleStance.halfTrack * BEETLE_SCALE, 0, beetleStance.halfTrack * BEETLE_SCALE]) {
    const at = (x) => relief(body, v3.norm(v3.add(v3.mul(n, body.R), v3.mul(v3.add(v3.mul(fwd, sgn * x), v3.mul(side, y)), 0.001))));
    const top = at(lead);
    if ((top - here) * 1000 > ROCK.clear + lead * Math.tan(SLOPE_MAX * Math.PI / 180) * 0.5 && (top - at(lead - d)) * 1000 > d * Math.tan(WALL_SLOPE * Math.PI / 180)) return true;
  }
  return false;
}

/**
 * On foot: walk and run over the ground (input.fwd, input.side, input.run),
 * turn (input.yaw, rad), jump (input.jump) under the world's own gravity,
 * always upright. c.hz is the height of your boots over the ground (m).
 */
export const O2_S = 1500; // the suit's air, in seconds
function walkStep(scene, c, input, dt) {
  const body = scene.byId[c.fr.id];
  if (!body) return;
  const S = c.spec, g = body.g || 1.6;
  const n0 = v3.norm(c.p);
  if (input.yaw) turn(c, n0, hand(c) * input.yaw);
  const fwd = v3.norm(v3.sub(c.f, v3.mul(n0, v3.dot(c.f, n0)))), side = v3.mul(v3.norm(v3.cross(n0, fwd)), hand(c)); // (to the right)
  const sp = input.run ? S.run : S.vmax;
  let mv = v3.add(v3.mul(fwd, input.fwd || 0), v3.mul(side, input.side || 0));
  const ml = v3.len(mv);
  if (ml > 1) mv = v3.mul(mv, 1 / ml);
  const air = (c.hz || 0) > 0.01;
  // on the ground your feet set the pace; in the air you carry on as you left
  c.v = air ? c.v : v3.mul(mv, sp);
  const was = c.p;
  c.p = v3.add(c.p, v3.mul(c.v, dt));
  // no wading out to sea
  if (wetAt(body, v3.norm(c.p)) && !wetAt(body, n0)) { c.p = was; c.v = [0, 0, 0]; say(c, 'The water is too deep to wade into', 2); }
  if (thinIce(body, v3.norm(c.p)) && !thinIce(body, n0)) { c.p = was; c.v = [0, 0, 0]; say(c, 'Thin ice: it will not hold you', 2); }
  walkerMeetsFlora(body, c); // (trunks and big shrubs stop you: flora-collide.js)
  if (input.jump && !air) c.vz = 2.6;
  c.vz = (c.vz || 0) - g * dt;
  c.hz = Math.max(0, (c.hz || 0) + c.vz * dt);
  if (c.hz === 0) c.vz = Math.max(0, c.vz);
  const n = v3.norm(c.p);
  if (cliffs(body)) { // (off an edge: you fall, at the world's own pull)
    const fell = (relief(body, n0) - relief(body, n)) * 1000;
    if (air) c.hz = Math.max(0, c.hz + fell);
    else if (fell > v3.len(v3.sub(c.p, was)) * 1000 * Math.tan(FALL_SLOPE * Math.PI / 180) + 0.03) { c.hz = fell; c.vz = 0; }
  }
  c.p = v3.mul(n, body.R + relief(body, n) + (c.hz || 0) / 1000);
  const o = ortho(v3.sub(fwd, v3.mul(n, v3.dot(fwd, n))), n); c.f = o.f; c.r = o.r; c.u = o.u;
  c.o2 = Math.max(0, (c.o2 ?? 1) - dt / O2_S);
  c.stride = (c.stride || 0) + (air ? 0 : v3.len(c.v) * 1000 * dt);
}

/**
 * What the drives are doing (a: the change of velocity this step, as a share of what they can give): c.push, the push in
 * the craft's own axes (fore, starboard, up), smoothed; c.burn, how hard (0 .. 1, more with the boost); and c.vector
 * (rad), where drives that swivel point, easing round to push the way it's pushing: aft for ahead (0), down for up
 * (+pi/2), forward for astern; left alone with nothing to push, they settle aft (or, gear down, down, to hover on).
 */
export function pushOf(c, a, dt) {
  const p = [v3.dot(a, c.f), v3.dot(a, c.r), v3.dot(a, c.u)], k = 1 - Math.exp(-dt * 8);
  c.push = c.push ? c.push.map((v, i) => v + (p[i] - v) * k) : p;
  const [fo, , up] = c.push, mag = Math.hypot(fo, up);
  c.burn = Math.min(1.3, Math.max(Math.hypot(...c.push), Math.max(0, c.throttle) * 0.55));
  const want = mag > 0.12 ? Math.atan2(up, fo) : c.gear ? Math.PI / 2 : 0;
  let d = want - (c.vector || 0);
  d = Math.atan2(Math.sin(d), Math.cos(d));
  const v = (c.vector || 0) + Math.max(-2.2 * dt, Math.min(2.2 * dt, d));
  c.vector = Math.atan2(Math.sin(v), Math.cos(v));
}

/** Put a craft down on a body's ground at a body-fixed direction, pointing along the ground. */
export function placeOnGround(scene, c, bodyId, nBody, heading = [1, 0, 0]) {
  const body = scene.byId[bodyId];
  c.fr = { kind: 'spin', id: bodyId };
  const n = v3.norm(nBody);
  const deck = deckAt(scene, body, n);
  c.p = v3.mul(n, body.R + (deck ? deck.h : relief(body, n)) + c.spec.clear);
  if (c.ride) c.ride = null; // (set down afresh: the rover's body at rest where it is put, beetle-ride.js)
  const f = v3.sub(heading, v3.mul(n, v3.dot(heading, n)));
  const o = ortho(v3.len(f) > 1e-6 ? f : v3.cross(n, [0, 0, 1]), n);
  c.f = o.f; c.r = o.r; c.u = o.u; c.v = [0, 0, 0]; c.throttle = 0;
  if (c.kind !== 'rover') c.mode = 'landed';
}

/** Put a craft on a pad in the station, docked. */
export function placeOnPad(scene, c, n = 1, opts = {}) {
  const pad = PADS.find((p) => p.n === n) || PADS[0];
  c.fr = { kind: 'station' };
  c.p = v3.add(pad.c, v3.mul(pad.up, c.spec.clear * 1000)).map((x) => x / 1000);
  const o = ortho([1, 0, 0], pad.up); c.f = o.f; c.r = o.r; c.u = o.u;
  c.v = [0, 0, 0]; c.mode = 'docked'; c.dock = pad.n; c.gear = true; c.throttle = 0; c.undock = false; // (on the pad: nothing's taking it out until you launch)
  // (opts.down, a game that loads docked or a new one: the pad has already taken the ship down to its bay, bays.js; else it is at the pad's top, no lift in play)
  c.lift = opts.down ? { dir: 'down', t0: -1e9, pad: pad.n, p0: c.p.slice(), settled: true } : null;
  if (opts.down) c.p = c.p.map((x, i) => x - (pad.up[i] * travelOf(pad.size)) / 1000);
}
/** The craft on its pad's lift at scene time t (c.lift): its place along the pad's up. Returns whether it is still moving. */
function liftStep(scene, c) {
  const L = c.lift, pad = PADS.find((q) => q.n === L.pad);
  const pose = liftPose(pad.size, L.dir, L.skip ? LIFT_TOTAL : Math.max(0, scene.t - L.t0));
  c.p = L.p0.map((x, i) => x - (pad.up[i] * pose.depth) / 1000);
  if (pose.done) L.settled = true;
  return !pose.done;
}

export { ortho };
