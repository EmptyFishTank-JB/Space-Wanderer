// The ocean station of a water world: an offshore ring-atoll with a moon pool (assets/concepts/stations/offshore-ring/moonpool-atoll/*.jpg;
// assets/concepts/docs/concepts-info-gemini.md "Floating Ring-Atoll Spaceport"), and, off its shoulder, a legged drilling rig
// (assets/concepts/stations/ocean-rig/legged-rig/legged-rig-elevations.jpg: four great columns braced under a deck, a derrick, cranes).
//
// The layout and the numbers, pure: no DOM, nothing from the renderers (the mesh is oceanmesh.js's).
//   - the model's frame is a settlement's (models.js baseMesh): x along the site's north (f), y along its west (r), z up, meters,
//     its origin the middle of the ring at DECK level (z = 0 is the deck's top, the ships' pads);
//   - the sea lies DECK_M under it (z = -DECK_M), the waves riding up and down about that;
//   - four cantilevered octagonal pads, at the diagonals, each a site pad as a settlement's (scene.bases[i].pads);
//   - the moon pool, an octagonal well open to the sea in the middle, a ring of piers round its inside at sea level.
// The deck is a landing surface of its own (deckAt), since the world's ground under it is open sea.
import { hash, strHash } from '../render/gfx.js';

/** How high the deck stands over the sea (m). */
export const DECK_M = 16;
export const DECK_KM = DECK_M / 1000;
/** The ring: the hull's apothem, the wave-breaker skirt's outer radius, the moon pool's apothem (m). */
export const RING = { hull: 112, skirt: 150, skirtIn: 134, pool: 50, drop: 34 };
/** A landing pad: octagonal, its circumradius (m), its distance out from the ring's middle, the angle round from +x (north) toward +y (west). */
export const PAD = { r: 70, at: 204, angles: [45, 135, 225, 315] };
/** Pad n's middle in the model's frame (m). */
export const padAt = (n) => { const a = (PAD.angles[n - 1] * Math.PI) / 180; return [PAD.at * Math.cos(a), PAD.at * Math.sin(a)]; };
/** The flight-control tower's place: north of the ring on the deck. */
export const TOWER = { x: 92, y: 0, w: 16, h: 74 };
/**
 * The legged drilling rig, off the ring's shoulder (m, model frame): a deck on four columns, the water's depth is
 * theirs to stand in (z -RIG.draft up to the deck at z 0). The columns are what a race course must keep clear of.
 */
export const RIG = { x: -560, y: 340, half: 28, col: 7, draft: 60, derrick: 58 };
/** The rig's four columns: [{ x, y, r }] in the model frame (m). */
export const rigLegs = () => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: RIG.x + i * RIG.half, y: RIG.y + j * RIG.half, r: RIG.col }));
/** The ring's own solid footprint for what must keep clear of it on the water: the skirt's circle (m). */
export const RING_CLEAR = RING.skirt + 6;

/** Whether a base is an ocean station (a settlement site on open sea). */
export const isOcean = (b) => !!b && !!b.ocean;

/**
 * The site of an ocean station on a water world: the settlement frame (f along north, r west, u up) and four pads, like
 * world3d.js siteOf, but no field of ground is leveled (there is none): its deck stands DECK_KM over the sea.
 * `v3` and `atLatLon` come from world3d.js (passed in: this file keeps clear of it).
 */
export function oceanSite(base, body, { v3, atLatLon }) {
  const n = atLatLon(body, base.lat, base.lon);
  const north = v3.norm(v3.sub(body.basis[2], v3.mul(n, v3.dot(body.basis[2], n))));
  const f = v3.len(north) > 1e-6 ? north : body.basis[0], r = v3.norm(v3.cross(n, f));
  const at = (x, y) => v3.norm(v3.add(n, v3.mul(v3.add(v3.mul(f, x / 1000), v3.mul(r, y / 1000)), 1 / body.R))); // (m along the ground)
  const pads = PAD.angles.map((_, i) => { const [x, y] = padAt(i + 1); return { n: i + 1, nb: at(x, y), r: PAD.r / 1000 * 0.92 }; });
  return { ...base, nb: n, f, r, u: n, h: DECK_KM, pads, ocean: true };
}

/**
 * The deck under a body-fixed direction, if it is over a pad of an ocean station: { base, pad, h (km over the sea) } or null.
 * Cheap: a few distance tests, and none at all on a scene with no ocean station.
 */
export function deckAt(scene, body, n) {
  const bs = scene.bases;
  if (!bs || !body) return null;
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (!b.ocean || b.bodyId !== body.id) continue;
    const dot = b.nb[0] * n[0] + b.nb[1] * n[1] + b.nb[2] * n[2];
    if (dot < 0.9999) continue; // (more than a few km off)
    for (const p of b.pads) {
      const d = Math.acos(Math.min(1, p.nb[0] * n[0] + p.nb[1] * n[1] + p.nb[2] * n[2])) * body.R;
      if (d < p.r) return { base: b, pad: p, h: b.h };
    }
  }
  return null;
}

/** A point in the station's model frame (m) from a body-fixed direction, for a base: { x (north), y (west) }. */
export function localOf(base, body, n, v3) {
  const d = v3.sub(v3.mul(n, body.R), v3.mul(base.nb, body.R));
  return { x: v3.dot(d, base.f) * 1000, y: v3.dot(d, base.r) * 1000 };
}

/** The solid things in the water (circles in the model frame, m) a craft on the sea must keep out of: the skirt (a disc), the rig's columns. */
export function oceanObstacles() {
  return [{ kind: 'ring', x: 0, y: 0, r: RING_CLEAR }, ...rigLegs().map((l) => ({ kind: 'leg', ...l })), ...PAD.angles.map((_, i) => { const [x, y] = padAt(i + 1); return { kind: 'pad', x, y, r: PAD.r + 4 }; })];
}

/** The ocean station's name and a line of what it is. */
export const OCEAN_NAMES = ['Atoll', 'Ring', 'Skerry', 'Haven', 'Reef'];
export const oceanNameOf = (id) => OCEAN_NAMES[Math.floor(hash(strHash(`${id}:ocean`), 1) * OCEAN_NAMES.length)];
