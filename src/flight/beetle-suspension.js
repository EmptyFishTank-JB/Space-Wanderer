// The Trailglass Beetle's wheels and suspension, as the game drives it (the numbers are the Blender model's: assets/vehicles/TRAILGLASS_BEETLE_HANDOVER.md, layout.json `suspension`).
// Frame: meters, X forward, Y starboard, Z up, the ground at z 0 with the rover at neutral ride height (the craft's origin is where its tires meet the ground). Terrain callers
// supply six contact heights in this frame, relative to the plane under the tires at neutral ride height. Six driven wheels, each on two equal arms (a parallelogram: the wheel stays
// upright and goes up and down with a little sideways travel); the front and the rear axle steer opposite ways up to 26 degrees.
// (The old hand-coded rover's numbers are beetle-classic.js's, for its fallback mesh.)
export const beetleStance = { axles: [-3.33, -1.417, 2.509], halfTrack: 1.688, axleHeight: 0.72 };
export const beetleWheelRadius = 0.72;
/** Travel in meters from neutral: up (bump) 0.25 in front and 0.36 behind, down (droop) 0.25; kneeling 0.25 m for boarding. */
export const beetleTravel = { droop: 0.25, bump: 0.36, bumpFront: 0.25, kneel: 0.25, kneelSeconds: 0.88 };
/** How far each axle's wheels can rise (m): the front 0.25, the middle and the rear 0.36. */
export const bumpOf = (axle) => (axle === 2 ? beetleTravel.bumpFront : beetleTravel.bump);
/** The front axle's steering lock (rad), 26 degrees; the rear turns the other way. */
export const STEER_LOCK = 26 * Math.PI / 180;
/** The steering wheel turns this many times the front wheels' angle. */
export const STEER_RATIO = 3.4;
/** The arms: pivots on the frame (yz, to starboard; the port side is mirrored) and the reach to the knuckle (m), as modeled. */
export const beetleArms = { upper: [0.472, 1.271], lower: [0.472, 0.9], reach: [0.956, -0.371] };
export const beetleWheels = beetleStance.axles.flatMap((x, axle) => [-1, 1].map((side) => ({
  axle, side, name: `${['Rear', 'Middle', 'Front'][axle]} ${side < 0 ? 'port' : 'starboard'}`,
  center: [x, side * beetleStance.halfTrack, beetleStance.axleHeight],
  bump: bumpOf(axle),
})));

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/** The wheel's centre at a travel (m, + up): up and down on the parallelogram, a little in or out as the arms swing. */
export function beetleWheelCenter(index, travel = 0) {
  const w = beetleWheels[index], { reach } = beetleArms, R = Math.hypot(reach[0], reach[1]), d0 = Math.atan2(reach[1], reach[0]);
  const dz = clamp(travel, -beetleTravel.droop, w.bump), phi = Math.asin(clamp((reach[1] + dz) / R, -1, 1)) - d0;
  const dOut = reach[0] * Math.cos(phi) - reach[1] * Math.sin(phi) - reach[0];
  return [w.center[0], w.center[1] + w.side * dOut, w.center[2] + dz];
}

/** Keep reachable tires on their contact planes. Lowered ranges from zero to full kneel. */
export function solveBeetleStance(terrain, lowered = false) {
  const heights = beetleWheels.map((_, i) => Number.isFinite(terrain?.[i]) ? terrain[i] : 0);
  const mean = heights.reduce((sum, height) => sum + height, 0) / heights.length;
  const low = Math.max(...heights.map((h, i) => h - beetleWheels[i].bump));
  const high = Math.min(...heights) + beetleTravel.droop;
  const kneel = clamp(Number(lowered) || 0, 0, 1) * beetleTravel.kneel;
  const body = low > high ? low : clamp(mean - kneel, low, high);
  return { body, wheels: heights.map((height, i) => {
    const travel = clamp(height - body, -beetleTravel.droop, beetleWheels[i].bump);
    return { travel, center: beetleWheelCenter(i, travel), contact: Math.abs(body + travel - height) < 1e-6 };
  }) };
}

/**
 * Six-wheel steering from one curvature: the turn's center abreast the middle axle, each wheel turned square to its
 * line from there. front: the front axle's angle (rad, + to starboard), the one the path asks for; dx: the wheel's
 * axle ahead of the middle (m; behind, less than 0); side: its side (+1 starboard); halfTrack, L: the stance's half
 * track and the front axle's distance ahead of the middle. The front and the rear turn opposite ways, the middle
 * stays straight, and the wheel on the inside of the turn turns more than the outside one.
 */
export function wheelAngle(front, dx, side, halfTrack = beetleStance.halfTrack, L = beetleStance.axles[2] - beetleStance.axles[1]) {
  if (!front || !dx) return 0;
  const k = Math.tan(front) / L; // (the curvature: 1 / the turn's radius, + to starboard)
  return Math.atan((dx * k) / (1 - side * halfTrack * k));
}
/** The front axle's angle a turn at `rate` (rad/s, + to starboard) asks for at `speed` (m/s), within the steering's lock. */
export function frontAngleFor(rate, speed, lock = STEER_LOCK, L = beetleStance.axles[2] - beetleStance.axles[1]) {
  // (backing up, the same turn takes the wheels the other way: the signed speed sees to it)
  const v = (speed < 0 ? -1 : 1) * Math.max(0.6, Math.abs(speed));
  return Math.max(-lock, Math.min(lock, Math.atan((L * rate) / v)));
}
