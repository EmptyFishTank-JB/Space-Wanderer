// The hand-coded Beetle's own stance and arms (the rover before the Trailglass Beetle model, models.js beetleMesh): the old design's numbers, kept as they were for the
// processor's fallback mesh and ?beetle=classic. The game's gameplay numbers are beetle-suspension.js's (the new model's).
// Beetle model frame: X forward, Y starboard, Z up. Geometry and the editor
// share these pivots. Terrain callers supply six contact heights in this
// frame, relative to the plane under the tires at neutral ride height.
export const beetleStance = { axles: [-2.34, -.25, 2.22], halfTrack: 1.62, axleHeight: -.66 };
export const beetleWheelRadius = .64;
export const beetleTravel = { droop: .38, bump: .70, kneel: .51, kneelSeconds: .88 };
export const beetleWheels = beetleStance.axles.flatMap((x, axle) => [-1, 1].map((side) => ({
  axle, side, name: `${['Rear', 'Middle', 'Front'][axle]} ${side < 0 ? 'port' : 'starboard'}`,
  center: [x, side * beetleStance.halfTrack, beetleStance.axleHeight],
  pivot: [x + (axle === 0 ? 1.25 : -1.25), side * .74, .43],
  shockMount: [x + .08, side * .88, .68],
})));

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/** A trailing arm rotates about its lateral pivot without changing track width. */
export function beetleWheelCenter(index, travel = 0) {
  const { center, pivot } = beetleWheels[index];
  const z = center[2] + clamp(travel, -beetleTravel.droop, beetleTravel.bump);
  const radius = Math.hypot(center[0] - pivot[0], center[2] - pivot[2]);
  const arm = Math.sign(center[0] - pivot[0]) * Math.sqrt(Math.max(0, radius ** 2 - (z - pivot[2]) ** 2));
  return [pivot[0] + arm, center[1], z];
}

/** Keep reachable tires on their contact planes. Lowered ranges from zero to full kneel. */
export function solveBeetleStance(terrain, lowered = false) {
  const heights = beetleWheels.map((_, i) => Number.isFinite(terrain?.[i]) ? terrain[i] : 0);
  const mean = heights.reduce((sum, height) => sum + height, 0) / heights.length;
  const low = Math.max(...heights) - beetleTravel.bump;
  const high = Math.min(...heights) + beetleTravel.droop;
  const kneel = clamp(Number(lowered) || 0, 0, 1) * beetleTravel.kneel;
  const body = low > high ? low : clamp(mean - kneel, low, high);
  return { body, wheels: heights.map((height, i) => {
    const travel = clamp(height - body, -beetleTravel.droop, beetleTravel.bump);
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
export function frontAngleFor(rate, speed, lock = 0.6, L = beetleStance.axles[2] - beetleStance.axles[1]) {
  // (backing up, the same turn takes the wheels the other way: the signed speed sees to it)
  const v = (speed < 0 ? -1 : 1) * Math.max(0.6, Math.abs(speed));
  return Math.max(-lock, Math.min(lock, Math.atan((L * rate) / v)));
}
