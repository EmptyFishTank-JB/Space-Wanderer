// The Trailglass Beetle's size in the world. The rover was drawn and tuned at a larger size (6.8 m long, 4.4 m tall with its wheels, the driver's eye 3.9 m over the road): over a city's streets it
// towered over the cars (4.4 m long, 1.45 m tall) and the buses (3.0 m), and the city looked like a model from the cab. Everything about the Beetle that is a length in the world (its mesh, the
// driver's eye, the rear lens, its box, its clearance over the ground, its wheels and their rock-climbing) is the design's length times BEETLE_SCALE: the one place to change it. The design's own
// numbers (models.js beetleMesh's boxes, beetle-suspension.js's stance) stay as drawn; ratios (steering geometry, the wheel's turns per meter once the radius is scaled) don't change.
// Result at 0.65: 4.4 m long, 2.6 m wide on its wheels, 2.9 m tall, the eye 2.5 m over the ground (a van's or a truck cab's), a lane (3.5 m) wider than it.
export const BEETLE_SCALE = 0.65;
/** A design length (m) in the world's. */
export const inWorld = (x) => x * BEETLE_SCALE;
/** A design point [x, y, z] in the world's. */
export const pointInWorld = (p) => p.map((x) => x * BEETLE_SCALE);
