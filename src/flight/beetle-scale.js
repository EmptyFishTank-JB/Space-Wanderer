// The Trailglass Beetle's size in the world: its own. The Blender model (assets/vehicles/trailglass-beetle/) is the real rover, 8.31 m long, 4.05 m wide on its wheels, 3.62 m high, the
// driver's eye 2.70 m over the ground (a utility truck's cab, a lane (3.5 m) narrower than it), so nothing is scaled any more: BEETLE_SCALE is 1. (The old hand-coded rover was drawn at
// 6.8 m and set in the world at 0.65 of that; its fallback mesh, models.js beetleMesh, is drawn at CLASSIC_SCALE of its design to stand about as big as the new one.)
export const BEETLE_SCALE = 1;
/** The old hand-coded rover's design set to the new one's size (the processor's fallback and ?beetle=classic): its design is 6.8 m long, the new rover 8.31. */
export const CLASSIC_SCALE = 1.22;
/** A design length (m) in the world's. */
export const inWorld = (x) => x * BEETLE_SCALE;
/** A design point [x, y, z] in the world's. */
export const pointInWorld = (p) => p.map((x) => x * BEETLE_SCALE);
