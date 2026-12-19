// Rocks as terrain for the rover (craft.js drive calls it): what a rock does to the Beetle by its size. The rocks are the facets the
// renderer draws (rocks.js; world3d.js rockTop finds their height under a wheel), so what it climbs and what stops it is what is seen.
//   - a pebble or a small stone (well under the wheel's radius): a small jolt, a trace of rumble, a tiny share of the speed;
//   - a medium rock (from about the wheel's height to the chassis' clearance): each wheel climbs it on its own, the hull pitches and rolls
//     on the plane through the six wheels (the suspension takes what is left over), a bump and rumble, a share of the speed lost
//     that grows with the speed (as the square of the height it climbs), a launch and a bounce if hit fast, a little hull wear if very fast;
//   - a large boulder (a face above the clearance steeper than the rover's slope limit): an obstacle: head-on it stops and bounces,
//     at a glancing angle it turns along the face, with damage by the speed into it. A shallow face is climbed, slowly.
// Heights in meters, speeds in the craft's own km/s (speedRover) unless named m/s. Pure: no DOM.
import { v3, rotate, rockTop } from './world3d.js';
import { beetleWheels, beetleStance, beetleWheelRadius, solveBeetleStance } from './beetle-suspension.js';
import { BEETLE_SCALE, inWorld } from './beetle-scale.js';

export const ROCK = {
  wheel: inWorld(beetleWheelRadius), // m: the tire's radius (the design's times BEETLE_SCALE, beetle-scale.js: the stance's numbers below are the design's too, set in the world the same way)
  clear: 0.82, // m (kept as tuned, not scaled: the hull rides up on its wheels' climb): the hull's belly over the ground (the floor at -0.48 over the axle line 1.30 over the ground): a face higher than this is no step
  crawl: 0.0035, // km/s: the most it climbs a big rock's shallow face at
  loss: 0.3, // the share of the speed a wheel loses climbing a height h: loss * (h / wheel)^2.5 / 2.5 (the three wheels of a side cross a rock in turn)
  bump: 0.5, // the hull wear (as an impact, m/s) for each m/s a wheel is lifted at
  bounce: 0.1, // how much of the speed into a boulder it comes back with
  face: 0.6, // m: how far back from the leading edge the face's slope is read
};
/** Whether a body has rocks on it at all (the same bodies world3d.js's rock layers stand on). */
export const hasRocks = (body) => !!(body && body.b && body.relief > 0 && body.b.type !== 'water_world' && !body.noRocks); // (noRocks: a course left clear, for the tests)
/** The rocks' height (m over the ground) at a body-fixed direction. */
export const rockMeters = (body) => (n) => rockTop(body, n) * 1000;

/** The direction (body-fixed, unit) of the point x m ahead and y m to starboard of a craft. */
const at = (c, x, y) => v3.norm(v3.add(c.p, v3.mul(v3.add(v3.mul(c.f, x), v3.mul(c.r, y)), 0.001)));
const ENV = [-0.45, -0.22, 0, 0.22, 0.45]; // (where the rocks are read under a tire, m along its way: a sampling patch as tuned, not a size; past the tire's own radius it is the tire's edge)

/**
 * Each wheel's own ground: the height its axle is held at by the rocks under its tire (m): the tire a circle of the wheel's radius rolling
 * over the highest of the facets in its patch. Then the plane through the six (a: its height at the craft's origin, b: its rise ahead,
 * c: its rise to starboard), what each wheel is off that plane (rel) and the suspension that takes it up: { e, a, b, c, rel, G (the hull's
 * height over the ground plane), travel (each wheel's, m) }.
 */
export function rockPose(c, hm) {
  const R = ROCK.wheel, K = BEETLE_SCALE, e = beetleWheels.map((w) => {
    let top = 0;
    for (const dx of ENV) { const h = hm(at(c, w.center[0] * K + dx, w.center[1] * K)); if (h > 0) top = Math.max(top, h + Math.sqrt(Math.max(0, R * R - dx * dx)) - R); }
    return top;
  });
  if (e.every((v) => v === 0)) return { e, a: 0, b: 0, c: 0, rel: e.map(() => 0), G: 0, travel: e.map(() => 0) };
  let sx = 0, sxx = 0, sy = 0, sye = 0, se = 0, sxe = 0;
  beetleWheels.forEach((w, i) => { const x = w.center[0] * K, y = w.center[1] * K; sx += x; sy += y * y; se += e[i]; sxe += x * e[i]; sye += y * e[i]; sxx += x * x; });
  const n = e.length, xm = sx / n, em = se / n, vx = sxx - n * xm * xm;
  const b = vx > 0 ? (sxe - n * xm * em) / vx : 0, cc = sy > 0 ? sye / sy : 0, a = em - b * xm;
  const rel = e.map((v, i) => v - (a + b * beetleWheels[i].center[0] * K + cc * beetleWheels[i].center[1] * K));
  const sol = solveBeetleStance(rel.map((v) => v / K)); // (the suspension's travel is the design's: solved in its meters, set in the world's)
  return { e, a, b, c: cc, rel, G: a + sol.body * K, travel: sol.wheels.map((w) => w.travel * K) };
}

/**
 * The rock in the way of a craft moving on (sgn: +1 ahead, -1 astern) at its present place: the highest face of the three leading tire
 * edges (the wheels' track and the middle) that is above the hull's clearance and steeper than slopeMax (rad) along the way. null when
 * the way is clear (or a shallow face to climb). Else { h (m), hf, hs (the face's rise per m, ahead and to starboard) }.
 * hop: how high the craft is off the ground (m).
 */
export function rockBlock(c, sgn, hm, slopeMax, hop = 0) {
  const K = BEETLE_SCALE, lead = sgn > 0 ? beetleStance.axles[2] * K + ROCK.wheel : beetleStance.axles[0] * K - ROCK.wheel, d = ROCK.face, tan = Math.tan(slopeMax);
  let worst = null;
  for (const y of [-beetleStance.halfTrack * K, 0, beetleStance.halfTrack * K]) {
    const h = hm(at(c, lead, y)) - hop;
    if (h <= ROCK.clear || (worst && h <= worst.h)) continue;
    const rise = (hm(at(c, lead, y)) - hm(at(c, lead - sgn * d, y))) / d;
    if (rise <= tan) continue; // (a face shallow enough: it climbs it, at a crawl)
    const e = 0.25;
    worst = { h, hf: (hm(at(c, lead + e, y)) - hm(at(c, lead - e, y))) / (2 * e), hs: (hm(at(c, lead, y + e)) - hm(at(c, lead, y - e))) / (2 * e) };
  }
  return worst;
}

/**
 * The craft meets the rock it was blocked by: the speed it had into the face, how much of it stays and which way it turns.
 * Returns { speed (the new, km/s signed), yaw (rad to starboard to turn the nose), impact (m/s into the face), cos (1 head on) }.
 */
export function rockGlance(speed, sgn, blk) {
  const g = Math.hypot(blk.hf, blk.hs) || 1e-9, cos = Math.max(0, Math.min(1, (sgn * blk.hf) / g)), sin = Math.sqrt(1 - cos * cos), v = Math.abs(speed);
  // (along the face: the way it runs that goes on the way it was going)
  let tf = -blk.hs / g, ts = blk.hf / g;
  if (sgn * tf < 0) { tf = -tf; ts = -ts; }
  const yaw = Math.atan2(sgn * ts, sgn * tf) * 0.6 * (sin > 0.25 ? 1 : 0);
  return { speed: sgn * Math.max(-v, v * (0.7 * sin - ROCK.bounce * cos)), yaw, impact: v * 1000 * cos, cos };
}

/**
 * One step of the wheels on the rocks. Sets on c: rockG (the hull's height over the ground, m), rockE (each wheel's), the pose
 * (rockPitch, rockRoll: eased), wheelTravel; the speed lost, the jolt (c.rockJolt, 0..1, kept till the pilot takes it), the camera's shake,
 * c.impact (m/s) when a wheel is lifted hard. In the air it only keeps the height over the ground the craft had; on its way off a rock
 * at speed it leaves the ground (c.hop, c.vh) as a body thrown up would. g: the world's pull (m/s2).
 */
export function rockRide(c, hm, dt, g) {
  const P = rockPose(c, hm), prevE = c.rockE || P.e, G0 = c.rockG || 0, R = beetleWheelRadius; // (R: the design's tire, for how much speed a climb costs: the rover's grip on a rock is as it was tuned, the smaller rover set in the world only changes what it sees and fits under)
  c.rockE = P.e; c.rockG = P.G; c.wheelTravel = P.travel;
  const dG = P.G - G0;
  if ((c.hop || 0) > 0) { c.hop = Math.max(0, c.hop - dG); c.rockVz = 0; return P; } // (the rock catches it, or it clears it: the same height over the sea level of it)
  const v = Math.abs(c.speedRover) * 1000;
  // each wheel climbing: the share of the speed it costs (the square of its height), the jolt, the wear
  let climb = 0, frac = 0, lift = 0, tall = 0;
  for (let i = 0; i < P.e.length; i++) {
    const d = P.e[i] - prevE[i];
    if (d <= 0) continue;
    climb += d; frac += ROCK.loss * (((P.e[i] + prevE[i]) / 2) / R) ** 1.5 * (d / R); lift = Math.max(lift, d / Math.max(dt, 1e-3)); tall = Math.max(tall, P.e[i]);
  }
  if (frac > 0) c.speedRover *= 1 - Math.min(0.5, frac);
  // up on a big rock (a shallow face, or it wouldn't be there): it only crawls
  if (Math.max(...P.e) > ROCK.clear && Math.abs(c.speedRover) > ROCK.crawl) c.speedRover = Math.sign(c.speedRover) * ROCK.crawl;
  if (climb > 0.005) {
    const j = Math.min(1, lift / 14) * Math.min(1, 0.1 + tall / 0.5); // (how fast a wheel is lifted, and how tall what lifts it)
    c.rockJolt = Math.max(c.rockJolt || 0, j);
    c.shake = Math.max(c.shake || 0, j * 0.5);
    // (the hull's wear: how fast a wheel is lifted, no faster than the way it comes at it, and only by a rock of some height: a pebble wears nothing)
    c.impact = Math.max(c.impact || 0, Math.min(lift, v * 1.2) * ROCK.bump * Math.max(0, Math.min(1, (tall - 0.1) / 0.3)));
  }
  // hit hard and fast, a wheel's rebound throws the hull up a little: it leaves the ground (c.hop, c.vh) and comes down on its suspension
  if (climb > 0.005 && v > 11) {
    const kick = Math.min(3, 0.12 * Math.min(lift, v * 1.2) * Math.max(0, Math.min(1, (tall - 0.2) / 0.3)));
    if (kick > 1) { c.hop = 1e-4; c.vh = Math.max(c.vh || 0, kick); c.rockAir = true; c.rockVz = 0; return P; }
  }
  // off the far side, or over the top of a rock at speed: it carries on up as it was going while the ground falls away
  const vz = c.rockVz || 0, ff = G0 + vz * dt - 0.5 * g * dt * dt;
  c.rockVz = dt > 0 ? dG / dt : 0;
  if (vz > 1.5 && ff - P.G > 0.12) { c.hop = ff - P.G; c.vh = vz - g * dt; c.rockAir = true; c.rockVz = 0; }
  return P;
}

/** Tilt a craft to the pose the rocks put it in (eased: the suspension), after its frame is on the ground's plane. */
export function rockTilt(c, P, h, dt) {
  const k = 1 - Math.exp(-dt * 14), pitch = Math.atan(P.b), roll = Math.atan(P.c);
  c.rockPitch = (c.rockPitch || 0) + (pitch - (c.rockPitch || 0)) * k;
  c.rockRoll = (c.rockRoll || 0) + (roll - (c.rockRoll || 0)) * k;
  if (Math.abs(c.rockPitch) < 1e-5 && Math.abs(c.rockRoll) < 1e-5) return;
  // (about r by -h*pitch lifts the nose; about f by h*roll lifts the starboard side)
  const f1 = rotate(c.f, c.r, -h * c.rockPitch), u1 = rotate(c.u, c.r, -h * c.rockPitch);
  c.f = f1; c.u = u1;
  const r2 = rotate(c.r, c.f, h * c.rockRoll), u2 = rotate(c.u, c.f, h * c.rockRoll);
  c.r = r2; c.u = u2;
}
