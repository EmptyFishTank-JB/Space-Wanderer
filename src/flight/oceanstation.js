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
/**
 * A landing pad: octagonal, its circumradius (m), its distance out from the ring's middle, the angle round from +x (north) toward +y (west). Sized for the largest ship that can be
 * cleared for it, the Survey ship (141 x 62 m, 154 m corner to corner): the octagon's flats are 170 m apart, a circle of 85 m radius inside it, so that ship lies wholly on the deck
 * (padRoom: within 14 m of the middle). Every other ship of the yards is smaller (the Kestrel, the next, is 40 x 34 m).
 */
export const PAD = { r: 92, at: 228, angles: [45, 135, 225, 315] };
/** Landing radius of a pad (m): the deck a ship may touch down on, just inside the octagon's flats (apothem 85 m). */
export const PAD_LAND = PAD.r * 0.92;
/** How far from a pad's middle a ship may set down and still lie wholly on it (m), by its reach (its longest half extent, m); negative: it does not fit at all. */
export const padRoom = (reach) => PAD_LAND - reach;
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

const inOct = (dx, dy, a) => Math.abs(dx) <= a && Math.abs(dy) <= a && Math.abs(dx) + Math.abs(dy) <= a * Math.SQRT2; // (an octagon of apothem a, its flats on the axes: oceanmesh.js octAt)
/**
 * What holds each pad up, as oceanmesh.js builds it (its pad block): per pad two trusses (the beam back to the hull: a square section 3.4 m across, from the hull's side at z -3 to the pad's
 * underside at -3.2, and the brace under it, 2 m across, from z -22 at the hull up to the pad's underside) and two legs (an octagonal column, circumradius 4.4 m, from the pad's underside to
 * RING.drop + 8 m down). { beams: [{ a, b, half }], legs: [{ x, y, r, z0, z1 }] } in the model frame (m).
 */
export const padSupports = () => PAD.angles.flatMap((deg, i) => {
  const [px, py] = padAt(i + 1), a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), hx = (RING.hull - 8) * ca, hy = (RING.hull - 8) * sa, beams = [], legs = [];
  for (const s of [-1, 1]) {
    const ox = -sa * s * 13, oy = ca * s * 13, ex = px - ca * 44 + ox, ey = py - sa * 44 + oy;
    beams.push({ a: [hx + ox, hy + oy, -3], b: [ex, ey, -3.2], half: 1.7 }, { a: [hx + ox, hy + oy, -22], b: [ex, ey, -3.2], half: 1 });
    legs.push({ x: px - ca * 24 + ox * 1.8, y: py - sa * 24 + oy * 1.8, r: 4.4, z0: -RING.drop - 8, z1: -3.2 });
  }
  return [{ pad: i + 1, beams, legs }];
});
const PADS_UNDER = padSupports();
/** The name of the pad support a point (grown by m) is inside, or null: a truss or brace (a thick segment: the point within its half width of the line) or a leg's column. */
function padSupportAt(x, y, z, m) {
  for (const { pad, beams, legs } of PADS_UNDER) {
    for (const l of legs) if (z > l.z0 - m && z < l.z1 && Math.hypot(x - l.x, y - l.y) < l.r + m) return `pad ${pad}'s leg`;
    for (const { a, b, half } of beams) {
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L2 = dx * dx + dy * dy + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / L2));
      const side = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t), up = z - a[2] - dz * t; // (m grows it sideways and downward, never up)
      if (side < half + m && up < half && up > -half - m) return `pad ${pad}'s truss`;
    }
  }
  return null;
}
/** How far the station's solid things reach: from the middle, horizontally (m, the rig's corner and its derrick), and up (the tower's mast). */
export const SOLID_REACH = Math.hypot(RIG.x, RIG.y) + RIG.half * 1.5 + 30, SOLID_TOP = TOWER.h + 8;
/**
 * What is solid at a point of the station's model frame (x north, y west, z up from the deck, m), the point grown by `m` (a craft's size): a name, or null. The ring's hull (an octagonal
 * annulus round the open moon pool, from the deck down to the keel, so a craft can fly in over the pool but not through the wall), the wave-breaker skirt (its top awash), the four pads'
 * slabs (their tops are the decks a ship lands on: the point must be under one) and what holds them up (two trusses, a brace under each and two legs a pad), the tower, and the rig: its deck and topsides, the derrick and its four columns.
 */
export function oceanSolidAt(x, y, z, m = 0) {
  if (z > SOLID_TOP || z < -Math.max(RING.drop, RIG.draft) - m) return null; // (m grows a thing sideways and downward, never up: a craft above a deck is above it)
  const r = Math.hypot(x, y);
  if (r < RING.hull / Math.cos(Math.PI / 8) + m + 2) {
    if (z < 0 && z > -RING.drop && inOct(x, y, RING.hull + m) && !inOct(x, y, RING.pool - m)) return 'the ring';
  } else if (r > RING.skirtIn - m && r < RING.skirt + m + 3 && z < -9) return 'the skirt';
  if (z < 0 && z > -3.2 - m) for (let i = 1; i <= PAD.angles.length; i++) { const [px, py] = padAt(i); if (inOct(x - px, y - py, PAD.r * Math.cos(Math.PI / 8) + m)) return `pad ${i}`; }
  if (z < 0 && r > RING.hull - 10 - m && r < PAD.at + PAD.r + m) { const sup = padSupportAt(x, y, z, m); if (sup) return sup; } // (what holds the pads up: trusses and legs)
  if (z >= 0 && z < TOWER.h + 6 && Math.abs(x - TOWER.x) < TOWER.w / 2 + m && Math.abs(y - TOWER.y) < TOWER.w / 2 + m) return 'the tower';
  const rx = x - RIG.x, ry = y - RIG.y;
  if (Math.abs(rx) < RIG.half + 6 + m && Math.abs(ry) < RIG.half + 6 + m) {
    if (z > -8 - m && z < 16) return 'the rig';
    if (z >= 16 && z < RIG.derrick && Math.abs(rx - 8) < 7 + m && Math.abs(ry + 6) < 7 + m) return 'the rig';
  }
  if (z < 8) for (const l of rigLegs()) if (Math.hypot(x - l.x, y - l.y) < l.r + 0.3 + m && z > -RIG.draft - m) return 'a rig column';
  return null;
}

/**
 * Where the station's light model (oceanmesh.js level 1) takes over from the whole one (level 0), by the eye's distance from the station's port point (km). It was 6 km, farther than a
 * race ever gets, so a regatta always drew the whole model (2,354 polygons, 1,123 of them small deck gear). Now 1.5 km out, and back in at 1.25 (a hysteresis: a craft idling on the
 * line does not flicker). Level 1 keeps everything that is more than a pixel or two there (the outline, the hull's bands, the skirt's ring and its lamps, the pads' paint and lights, the tower).
 */
export const OCEAN_LOD = { far: 1.5, near: 1.25 };
export const oceanLod = (distKm, prev = 0) => (prev ? (distKm < OCEAN_LOD.near ? 0 : 1) : (distKm > OCEAN_LOD.far ? 1 : 0));

/** The ocean station's name and a line of what it is. */
export const OCEAN_NAMES = ['Atoll', 'Ring', 'Skerry', 'Haven', 'Reef'];
export const oceanNameOf = (id) => OCEAN_NAMES[Math.floor(hash(strHash(`${id}:ocean`), 1) * OCEAN_NAMES.length)];
