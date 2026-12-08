// Damian 1020's surveyed coast: a reef on one of its drowned plateaus in the southern trades, with its lagoon, its
// islets and the shelf round them, and Blackwater, the squall that sits 42 km to its north. The shapes are Codex's,
// from the damian-helm preview (proposals/damian-helm/ocean.js: the sea floor, the sites, the storm's middle and its
// reach), fitted to the game:
// - the coast stands at a fixed place on Damian's own ground (authored.js DAMIAN.coast), so the turquoise seen from
//   orbit is the reef you fly down to, and it turns with the world;
// - its local frame (meters east and north of that place) is the one the sea's waves are laid out in there (sea.js), so
//   the coast changes the incoming swell (shoaling, refraction, breaking) rather than adding seas of its own;
// - where Codex put each thing on the world: its preview's x ran west (coords() in its ocean.js: x along −basis[1],
//   which is west on a world whose basis is (e1, axis × e1, axis)), so its floor, its sites and Blackwater are mirrored
//   into this frame's east (x here is −x there, a heading θ there is π − θ here): Blackwater lies 4 km west of the reef's
//   north, as in the preview;
// - the floor's outer slope runs down to the plateau's own depth (sea.js reads the map's), not to Codex's 156 m, so the
//   coast sits on the plateau without a ring of deep water round it;
// - the preview's picking of a site from the page's address and its teleports are left behind (they were the
//   preview's own).
// Pure: no DOM, nothing from world3d.js (which reads this for the islets).
import { damianDepth } from '../render/looks.js';
import { textureSeed } from '../render/celestial.js';

/** Where the coast is (degrees, Damian's own latitude and longitude) and how far its shapes reach (m). */
export const DAMIAN_COAST = {
  lat: -26.9, lon: 164.1,
  // (the patch the floor is drawn in: within `reach` the coast's own floor, blended out to the map's by `outer`)
  reach: 1600, outer: 3000,
  // the places Codex surveyed (m east and north of the coast's middle, and height over the sea), by their names there
  // (its x mirrored: west there is −x here)
  sites: {
    reef: { x: 0, y: -150, h: 19, name: 'Tideglass reef' },
    lagoon: { x: -75, y: 20, h: 13, name: 'Lanterntide lagoon' },
    shelf: { x: 99, y: -47, h: 18, name: 'Saltfold shelf' },
    reach: { x: -790, y: -690, h: 22, name: 'Windward Reach' },
    storm: { x: -4000, y: 42000, h: 20, name: 'Blackwater squall' },
    lookout: { x: -4000, y: 9500, h: 54, name: 'Clearwater approach' },
    orbit: { x: 0, y: 0, h: 800000, name: 'Orbital survey' },
  },
};

/**
 * Blackwater: the squall's middle (m east and north of the coast's: 4 km west of the reef's north, 42 km out, where
 * Codex put it) and the reach of its seas (the semi-axes of the ellipse its swell fades out at, Codex's 35.2 × 29.6 km),
 * its wind (m/s, the way it blows: radians from east; Codex's −0.63 from its west, π + 0.63 here), its storm swell's
 * three headings (Codex's mirrored the same way), and the fetch its own sea has had to build over (km).
 */
export const BLACKWATER = { x: -4000, y: 42000, ax: 35200, ay: 29600, U: 28, dir: 0.63 - Math.PI, fetchKm: 70, swellHs: 5, swellTp: 11, swellDirs: [1.134 - Math.PI, 1.759 - Math.PI, 0.611 - Math.PI] };

/** How much of Blackwater's sea is at a point of the coast's frame (0..1): Codex's elliptical smoothstep. */
export function stormWeight(x, y) {
  const u = (x - BLACKWATER.x) / BLACKWATER.ax, v = (y - BLACKWATER.y) / BLACKWATER.ay, r2 = u * u + v * v;
  if (r2 >= 1) return 0;
  const k = 1 - Math.sqrt(r2);
  return k * k * (3 - 2 * k);
}

/**
 * The coast's sea floor (m over the sea's level: negative under water) at (x, y) m east and north of its middle, the
 * plateau round it `plateau` m deep. Codex's floor (in its own x, west: −x here): a lagoon 16 m deep, a reef ridge
 * winding north and south along its east side with islets standing up to a few meters out of the water where it's
 * highest, a bar across the lagoon, a ripple of sand along the ridge; its outer slope now running down to the plateau.
 */
export function coastBed(xE, y, plateau = 156) {
  const x = -xE; // (Codex's x: west)
  const ridge = (x + 112 - 19 * Math.sin(y * 0.016)) / 29;
  const drop = Math.max(0, plateau - 16);
  return -16 - drop * Math.min(1, (x * x + y * y) / 4e6) + 23 * Math.exp(-ridge * ridge - ((y - 85) / 156) ** 2)
    + 14 * Math.exp(-(((y - 20 - 15 * Math.sin(x * 0.024)) / 29) ** 2) - (x / 160) ** 2)
    + 2 * Math.sin(x * 0.13 + y * 0.09) * Math.sin(y * 0.08) * Math.exp(-ridge * ridge);
}
/** The highest the coast's floor stands out of the sea (m): its islets, with room to spare. */
export const COAST_TOP_M = 14;

/**
 * Damian 1020's sea floor in meters (how deep the water is) from its map's depth (looks.js damianDepth, 0 shallow to 1
 * the abyss): the drowned plateaus' crests 20 to 30 m down, their shelves out to 150 m, the open sea to 1.5 km, the
 * abyss to 6 km (between these, evenly by the logarithm of the depth). The shallowest any of it comes is 20 m: only
 * the surveyed coast comes up to the surface.
 */
const DEPTH_KNOTS = [[0, 20], [0.08, 28], [0.3, 150], [0.6, 1500], [1, 6000]];
export function depthMOf(d01) {
  const K = DEPTH_KNOTS;
  if (d01 <= 0) return K[0][1];
  for (let i = 1; i < K.length; i++) {
    if (d01 <= K[i][0]) { const t = (d01 - K[i - 1][0]) / (K[i][0] - K[i - 1][0]); return K[i - 1][1] * (K[i][1] / K[i - 1][1]) ** t; }
  }
  return K[K.length - 1][1];
}
/** How deep Damian's sea is at a body-fixed direction (m), by its map (the face's own depth, worked out at the point). */
export function damianDepthM(body, nB) {
  const [e1, e2, ax] = body.basis, s = seedOf(body);
  // (the face's frame: x along e1, y up the pole, z along e2)
  return depthMOf(damianDepth(s, dot(nB, e1), dot(nB, ax), dot(nB, e2)));
}
const seeds = new WeakMap();
function seedOf(body) { let s = seeds.get(body); if (s === undefined) { s = textureSeed(body.b, body.texSeed); seeds.set(body, s); } return s; }
/** How deep the plateau round the coast is (m): the map's depth at its middle. */
export function coastPlateau(body) { const F = coastFrame(body); return F ? (F.plateau ??= damianDepthM(body, F.n0)) : 0; }

const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Whether a body is the one with the coast (Damian 1020, by what it was made as). */
export const hasCoast = (body) => !!(body && body.b && body.b.authored === 'damian' && body.basis);

const frames = new WeakMap();
/**
 * The coast's frame on its body (body-fixed): n0 its middle's direction, e and n east and north there; null for a body
 * without it. Kept with the body.
 */
export function coastFrame(body) {
  if (!hasCoast(body)) return null;
  let F = frames.get(body);
  if (F && F.basis === body.basis) return F;
  const [e1, e2, ax] = body.basis, la = (DAMIAN_COAST.lat * Math.PI) / 180, lo = (DAMIAN_COAST.lon * Math.PI) / 180;
  const c = Math.cos(la);
  const n0 = norm([e1[0] * c * Math.cos(lo) + e2[0] * c * Math.sin(lo) + ax[0] * Math.sin(la), e1[1] * c * Math.cos(lo) + e2[1] * c * Math.sin(lo) + ax[1] * Math.sin(la), e1[2] * c * Math.cos(lo) + e2[2] * c * Math.sin(lo) + ax[2] * Math.sin(la)]);
  const e = norm(cross(ax, n0)), n = cross(n0, e);
  F = { basis: body.basis, n0, e, n, Rm: body.R * 1000 };
  frames.set(body, F);
  return F;
}
/**
 * A body-fixed direction in the coast's frame: [x, y] m east and north of its middle, on the plane touching the ground
 * there (the point seen from the world's middle: a gnomonic projection, the same the sea's waves are laid out in), or
 * null for the far side of the world.
 */
export function bodyToCoast(body, nB) {
  const F = coastFrame(body);
  if (!F) return null;
  const w = dot(nB, F.n0);
  if (w < 0.5) return null;
  return [(F.Rm * dot(nB, F.e)) / w, (F.Rm * dot(nB, F.n)) / w];
}
/** The body-fixed direction at (x, y) m east and north of the coast's middle: bodyToCoast's other way. */
export function coastToBody(body, x, y) {
  const F = coastFrame(body);
  if (!F) return null;
  const R = F.Rm;
  return norm([F.n0[0] * R + F.e[0] * x + F.n[0] * y, F.n0[1] * R + F.e[1] * x + F.n[1] * y, F.n0[2] * R + F.e[2] * x + F.n[2] * y]);
}
/**
 * How high the coast's floor stands at a body-fixed direction (m over the sea's level), where it's the coast's own (in
 * its patch), or null elsewhere. plateau: the map's depth round it (m), the plateau's own unless given.
 */
export function coastBedAt(body, nB, plateau = coastPlateau(body)) {
  const F = coastFrame(body);
  if (!F) return null;
  const w = dot(nB, F.n0);
  if (w < 0.99999) return null; // (more than about 30 km off: nowhere near)
  const x = (F.Rm * dot(nB, F.e)) / w, y = (F.Rm * dot(nB, F.n)) / w;
  if (Math.abs(x) > DAMIAN_COAST.outer || Math.abs(y) > DAMIAN_COAST.outer) return null;
  return coastBedXY(x, y, plateau);
}
/** The coast's floor at (x, y) of its frame, blended out to the plateau's depth between its reach and its edge (m). */
export function coastBedXY(x, y, plateau) {
  const r = Math.max(Math.abs(x), Math.abs(y)), { reach, outer } = DAMIAN_COAST;
  if (r >= outer) return -plateau;
  const b = coastBed(x, y, plateau);
  if (r <= reach) return b;
  const t = (r - reach) / (outer - reach), w = t * t * (3 - 2 * t);
  return b + (-plateau - b) * w;
}
/** Whether a body-fixed direction is dry ground on the coast (one of its islets). */
export function coastDry(body, nB) {
  if (!hasCoast(body)) return false;
  const F = coastFrame(body), w = dot(nB, F.n0);
  if (w < 0.9999999) return false; // (more than about 3 km off)
  const x = (F.Rm * dot(nB, F.e)) / w, y = (F.Rm * dot(nB, F.n)) / w;
  if (Math.abs(x) > 700 || Math.abs(y) > 700) return false; // (the islets stand within the reef's few hundred meters)
  return coastBed(x, y, coastPlateau(body)) > 0;
}
