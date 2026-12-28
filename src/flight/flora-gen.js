// Generated trees (docs/flora/generated.md; docs/TODO.md "Unified terrain, stage 3", trees): a branching generator that builds a pool of meshes per species from seeds, in the game, in
// slices of a few milliseconds a frame (like world-prep.js prepTick), kept for the session. The species are parameter sets (GEN_SPECIES); a species-variant is one seeded tree, built at
// three levels of detail (the impostor is baked from level 1 by gpu-flora.js, as for the Blender-built plants). Pure: no card, no DOM (Node tests it).
//
// The growth:
//   - broadleaf crowns, the acacia's umbrella, the shrubs and the alien crowns: SPACE COLONIZATION (Runions, Lane and Prusinkiewicz 2007). Attraction points fill the crown's envelope
//     (an ellipsoid, a dome, a flat disk, a cone, a ground hemisphere, a column, a ring); the trunk climbs till it feels them; then each step every point pulls its nearest node within the
//     influence radius, each pulled node puts out a node a step toward the mean pull (plus the species' tropism: up for a conifer or an alien spire, down for a weeping crown), and points
//     a node reaches within the kill distance are spent. Each point keeps its nearest node, checked only against the nodes new since, so a tree is ~O(points x nodes).
//   - conifers and the succulents: an L-SYSTEM-LIKE recursion (whorls of branches shorter toward the top, each with its sprigs; a candelabra's arms turning up; an ocotillo's whips).
// Radii by the pipe model (a parent's r^2.4 is its children's sum), scaled to the species' trunk. The branches are chains (each node goes on along its thickest child), drawn as tubes;
// leaves are crossed cards at the twigs' ends (the atlas's leaf tiles: the pixel style), their normals bent out from the crown's middle. Level 1 keeps the thicker chains and clusters the
// leaves on a grid into fewer, bigger cards; level 2 is the trunk, the main limbs and a dozen big cards over the same crown.
//
// The vertex is the flora's (assets/flora/flora.json "layout", 28 bytes): position, normal, uv (into the atlas), occlusion and material, wind (trunk sway, branch bend, leaf flutter, phase).
// Wind weights: the trunk's sway by the square of the height share, the bend growing out along a branch from where it leaves the trunk, the flutter on the leaves, and each branch's own
// phase (its leaves take it): the windward and lee sides of a crown move apart.
import { trackCache } from '../render/resource-life.js';

/** The vertex's bytes (the flora's), the atlas's size and tile (texels), the material flags (flora.json "materials"). */
export const STRIDE = 28, ATLAS = 512, TILE = 64;
export const M_ALPHA = 1, M_FOL = 2, M_ALIEN = 4, M_GLOW = 8, LEAF = M_ALPHA | M_FOL, BARK = 0;
/** The atlas's tiles the generator uses: [column, row, w, h] (tools/blender/flora/flora_lib.py; tests/ holds them to flora.json's). */
export const TILES = {
  bark_brown: [0, 0, 1, 1], bark_gray: [1, 0, 1, 1], bark_birch: [2, 0, 1, 1], bark_pine: [3, 0, 1, 1], bark_dead: [5, 0, 1, 1], bark_alien: [7, 0, 1, 1], bark_kapok: [6, 5, 1, 1], bark_cactus_dry: [7, 5, 1, 1],
  leaf_oak: [0, 1, 1, 1], leaf_maple: [1, 1, 1, 1], leaf_birch: [2, 1, 1, 1], leaf_acacia: [3, 1, 1, 1], leaf_kapok: [4, 1, 1, 1], leaf_mangrove: [5, 1, 1, 1], leaf_bush: [6, 1, 1, 1], leaf_scrub: [7, 1, 1, 1],
  needle_spruce: [0, 2, 1, 1], needle_pine: [1, 2, 1, 1], needle_krumm: [2, 2, 1, 1], heather: [3, 2, 1, 1], cactus: [0, 3, 1, 1],
  alien_pod: [4, 4, 1, 1], alien_fan: [5, 4, 1, 1], alien_spiral: [6, 4, 1, 1], alien_cap: [7, 4, 1, 1], alien_leaf: [1, 5, 1, 1], alien_gill: [2, 5, 1, 1],
};
/** The reserved species-variant slots (impostor layers) the card keeps for the generated pool of one world. */
export const GEN_SLOTS = 32;
/** The levels' triangle budgets (the Blender species' rule: lod0 up to about 3,000, lod1 about a third, lod2 a few dozen to 150 or so). */
export const LOD_TRIS = [3000, 1100, 220];

// ───────── the species ─────────
// form: 'sc' space colonization | 'conifer' | 'candelabra' | 'ocotillo'. H: [min, max] m (variant k of n at min + (max - min) * k / (n - 1)); env: the crown's envelope (shares of H):
// shape, base (its bottom), top, r (radius); stems: leaders from the foot (or from the fork: forkAt, a share of H); pts: attraction points; trop: tropism (+ up, - down); leaf tile and card
// size (m); twig: leaves on the last `twig` nodes of a chain; bark tile; tr: trunk radius (share of H); stiff: the wind's (flora.json's meaning); sway etc. are the card's.
const S = (o) => ({ variants: 3, form: 'sc', stems: 1, trop: 0.15, pts: 300, twig: 2, cards: 2, tr: 0.022, stiff: 0.65, kind: 'tree', family: 'earth', flat: false, ...o });
export const GEN_SPECIES = {
  // tropical rainforest: tall emergents with a buttressed bole and a broad, flat-topped crown high up
  g_emergent: S({ H: [28, 38], env: { shape: 'dome', base: 0.58, top: 1, r: 0.36 }, leaf: 'leaf_kapok', card: 1.5, bark: 'bark_kapok', tr: 0.028, pts: 340, stiff: 0.8, flare: 1.8 }),
  // the rainforest's and seasonal forest's middle story: a rounded crown on a straight trunk
  g_tropical: S({ H: [14, 22], env: { shape: 'ellipsoid', base: 0.42, top: 1, r: 0.3 }, leaf: 'leaf_mangrove', card: 1.2, bark: 'bark_gray', tr: 0.024, pts: 300, stiff: 0.7 }),
  // temperate deciduous: a broad oak-like crown on a short bole, limbs low
  g_oakish: S({ H: [11, 17], env: { shape: 'ellipsoid', base: 0.26, top: 1, r: 0.46 }, leaf: 'leaf_oak', card: 1.1, bark: 'bark_brown', tr: 0.03, pts: 330, trop: 0.05, stiff: 0.72 }),
  // temperate deciduous: a taller ovoid crown (maple, beech, linden)
  g_mapleish: S({ H: [15, 23], env: { shape: 'ellipsoid', base: 0.32, top: 1, r: 0.3 }, leaf: 'leaf_maple', card: 1.05, bark: 'bark_gray', tr: 0.022, pts: 300, trop: 0.2, stiff: 0.62 }),
  // boreal and temperate conifers: whorls in a narrow cone (spruce, fir) and a high, open crown (pine)
  g_fir: S({ form: 'conifer', H: [14, 27], cone: { base: 0.12, r: 0.2, whorl: 0.55, droop: 0.35 }, leaf: 'needle_spruce', card: 0.9, bark: 'bark_pine', tr: 0.02, stiff: 0.6 }),
  g_pine: S({ form: 'conifer', H: [17, 26], cone: { base: 0.55, r: 0.2, whorl: 0.9, droop: 0.05, open: true }, leaf: 'needle_pine', card: 1.2, bark: 'bark_pine', tr: 0.021, stiff: 0.6 }),
  // savanna: an acacia-like umbrella on two or three leaders forking low
  g_umbrella: S({ H: [5, 8.5], env: { shape: 'disk', base: 0.7, top: 1, r: 0.85 }, stems: 1, forkAt: 0.3, leaf: 'leaf_acacia', card: 1.0, bark: 'bark_brown', tr: 0.035, pts: 260, trop: -0.05, flat: true, stiff: 0.72 }),
  // dry shrubland and desert: a many-stemmed shrub from the ground (creosote, sagebrush), small sparse leaves
  g_shrub: S({ kind: 'shrub', H: [1.1, 2.2], env: { shape: 'hemi', base: 0, top: 1, r: 0.75 }, stems: 6, leaf: 'leaf_scrub', card: 0.32, bark: 'bark_dead', tr: 0.03, pts: 170, trop: 0.25, twig: 2, stiff: 0.6 }),
  // tundra: a low, wide willow or dwarf birch scrub
  g_tundra: S({ kind: 'shrub', variants: 2, H: [0.45, 0.9], env: { shape: 'hemi', base: 0, top: 1, r: 1.5 }, stems: 7, leaf: 'leaf_bush', card: 0.2, bark: 'bark_brown', tr: 0.05, pts: 150, trop: -0.05, twig: 2, stiff: 0.85 }),
  // desert succulents: a candelabra (arms turning up from a short trunk) and an ocotillo (whips fanning from the foot)
  g_candelabra: S({ form: 'candelabra', kind: 'tree', variants: 2, H: [3, 5.5], leaf: null, bark: 'cactus', tr: 0.07, stiff: 1 }),
  g_ocotillo: S({ form: 'ocotillo', kind: 'shrub', variants: 2, H: [2.6, 4.2], leaf: 'leaf_scrub', card: 0.16, bark: 'bark_cactus_dry', tr: 0.016, stiff: 0.55 }),
};
/** The alien crowns a world chooses from (alienSpecies: three of these a world, set by its seed), each with its leaf tiles. */
const ALIEN_FORMS = [
  { env: { shape: 'dome', base: 0.45, top: 1, r: 0.42 }, trop: -0.55, name: 'weeping' },
  { env: { shape: 'column', base: 0.2, top: 1, r: 0.16 }, trop: 0.6, name: 'spire' },
  { env: { shape: 'disk', base: 0.75, top: 1, r: 0.7 }, trop: 0.05, name: 'umbrella', flat: true },
  { env: { shape: 'ellipsoid', base: 0.55, top: 1, r: 0.3 }, trop: 0.1, name: 'orb' },
  { env: { shape: 'ring', base: 0.4, top: 0.95, r: 0.45 }, trop: 0.3, name: 'chalice' },
];
const ALIEN_LEAVES = ['alien_leaf', 'alien_fan', 'alien_gill', 'alien_pod', 'alien_spiral'];
/** A living alien world's three generated species, from its seed: { id: params }. The world's hue is laid on by the card (the alien flag). */
export function alienSpecies(seed) {
  const r = rng(hashStr(`alien:${seed >>> 0}`)), out = {}, used = new Set();
  for (let k = 0; k < 3; k++) {
    let f; do f = Math.floor(r() * ALIEN_FORMS.length); while (used.has(f)); used.add(f);
    const F = ALIEN_FORMS[f], leaf = ALIEN_LEAVES[Math.floor(r() * ALIEN_LEAVES.length)], H0 = 5 + r() * 12;
    out[`ga_${k}`] = S({ family: 'alien', variants: 2, H: [H0, H0 * (1.25 + 0.3 * r())], env: { ...F.env, r: F.env.r * (0.8 + 0.4 * r()) }, trop: F.trop, flat: !!F.flat, leaf, card: 0.9 + r() * 0.9,
      bark: 'bark_alien', tr: 0.02 + r() * 0.02, pts: 240 + Math.floor(r() * 80), alien: true, glow: leaf === 'alien_pod', stiff: 0.45 + 0.4 * r(), form: 'sc', shape: F.name });
  }
  return out;
}
/** A species-variant's height (m), from its parameters alone (the built tree is scaled to it: the trunk colliders and the ship's clearing need no mesh). */
export const genHeight = (P, v) => P.H[0] + (P.H[1] - P.H[0]) * (P.variants > 1 ? v / (P.variants - 1) : 0.5);
/** A species-variant's crown reach (m), from its parameters (the envelope's radius, or the cone's). */
export function genReach(P, v) {
  const H = genHeight(P, v);
  if (P.form === 'conifer') return P.cone.r * H * 1.1;
  if (P.form === 'candelabra') return 0.3 * H;
  if (P.form === 'ocotillo') return 0.42 * H;
  return P.env.r * H * (P.env.shape === 'hemi' ? 1.05 : 1.08);
}
/** The trunk collider of a generated species (flora-collide.js: { trunk (m at scale 1), v: [[h, reach], ...] }), or null for one that is walked through. */
export function genSolid(id, P = GEN_SPECIES[id]) {
  if (!P) return null;
  if (P.kind === 'shrub' && genHeight(P, 0) < 1) return null; // (a low scrub is passable)
  const v = Array.from({ length: P.variants }, (_, k) => [genHeight(P, k), genReach(P, k)]);
  const tr = P.form === 'candelabra' ? 0.3 : P.kind === 'shrub' ? 0.4 : Math.max(0.15, P.tr * genHeight(P, 1) * (P.flare || 1.2));
  return { trunk: Math.min(1.8, tr), v };
}

// ───────── numbers ─────────
/** FNV-1a of a string (a species-variant's seed: the same tree on every build). */
export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; }
/** mulberry32: uniform [0, 1). */
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);

// ───────── the mesh ─────────
class Mesh {
  // (typed arrays grown by doubling: a tree's vertices are tens of thousands of numbers, and the garbage collector was most of the pool's time with plain arrays)
  constructor() { this.cap = 1024; this.nv = 0; this.ni = 0; this.F = new Float32Array(this.cap * 15); this.MAT = new Uint8Array(this.cap); this.Ib = new Uint32Array(this.cap * 3); }
  get tris() { return this.ni / 3; }
  get I() { return this.Ib.subarray(0, this.ni); }
  /** A vertex: place, normal (normalized here), uv, material, wind (4), occlusion; its number. Floats a vertex: p 0..2, n 3..5, uv 6..7, w 8..11, ao 12. */
  v(px, py, pz, nx, ny, nz, u, vv, mat, w, ao = 1) {
    if (this.nv >= this.cap) { this.cap *= 2; const F = new Float32Array(this.cap * 15); F.set(this.F); this.F = F; const M = new Uint8Array(this.cap); M.set(this.MAT); this.MAT = M; }
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1, o = this.nv * 15, F = this.F;
    F[o] = px; F[o + 1] = py; F[o + 2] = pz; F[o + 3] = nx / l; F[o + 4] = ny / l; F[o + 5] = nz / l; F[o + 6] = u; F[o + 7] = vv;
    F[o + 8] = w[0]; F[o + 9] = w[1]; F[o + 10] = w[2]; F[o + 11] = w[3]; F[o + 12] = ao;
    this.MAT[this.nv] = mat;
    return this.nv++;
  }
  push3(a, b, c) {
    if (this.ni + 3 > this.Ib.length) { const I = new Uint32Array(this.Ib.length * 2); I.set(this.Ib); this.Ib = I; }
    this.Ib[this.ni++] = a; this.Ib[this.ni++] = b; this.Ib[this.ni++] = c;
  }
  quad(a, b, c, d) { this.push3(a, b, c); this.push3(a, c, d); }
  reset() { this.nv = 0; this.ni = 0; return this; }
}
/** A texel spot of an atlas tile (u, v in 0..1 of the tile, v 0 at a card's root: the tile's bottom row), as flora_lib.py uv(). */
const UV = [0, 0];
function uvOf(tile, u, v) {
  const t = TILES[tile], pad = 0.5 / TILE;
  u = clamp(u, pad, 1 - pad); v = clamp(v, pad, 1 - pad);
  UV[0] = ((t[0] + u * t[2]) * TILE) / ATLAS; UV[1] = ((t[1] + (1 - v) * t[3]) * TILE) / ATLAS;
  return UV;
}
/** Any unit vector square to d. */
function perp(d) { const a = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]; const x = [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]], l = len3(...x); return [x[0] / l, x[1] / l, x[2] / l]; }
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = len3(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/**
 * A tube along pts (radii rs), sides round, the bark tile wrapped once (twice on a thick trunk) and repeating along by length; wind(i) gives the ring's [trunk, branch, leaf, phase], ao(i) its
 * occlusion. Parallel-transported rings: no twist. cap: a point closing the end.
 */
function tube(m, pts, rs, sides, tile, wind, ao, cap = false, ribs = 0) {
  const n = pts.length;
  if (n < 2 || sides < 3) return;
  let d = norm([pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]]), u = perp(d), along = 0;
  const rings = [], wraps = rs[0] > 0.25 ? 2 : 1, circ = 2 * Math.PI * Math.max(rs[0], 0.02);
  for (let i = 0; i < n; i++) {
    if (i > 0) along += len3(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    d = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const k = u[0] * d[0] + u[1] * d[1] + u[2] * d[2];
    u = norm([u[0] - d[0] * k, u[1] - d[1] * k, u[2] - d[2] * k]);
    const w = cross(d, u), wi = wind(i), ai = ao(i), ring = [], tv = (along / circ) % 1;
    for (let s = 0; s <= sides; s++) {
      const ang = (2 * Math.PI * s) / sides, ca = Math.cos(ang), sa = Math.sin(ang);
      const r = rs[i] * (ribs ? 1 - 0.18 * (0.5 - 0.5 * Math.cos(ang * ribs)) : 1), nx = u[0] * ca + w[0] * sa, ny = u[1] * ca + w[1] * sa, nz = u[2] * ca + w[2] * sa;
      const t = uvOf(tile, s < sides ? ((s / sides) * wraps) % 1 : 0.999, tv);
      ring.push(m.v(pts[i][0] + nx * r, pts[i][1] + ny * r, pts[i][2] + nz * r, nx, ny, nz, t[0], t[1], BARK, wi, ai));
    }
    rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) m.quad(rings[i][s], rings[i][s + 1], rings[i + 1][s + 1], rings[i + 1][s]);
  if (cap) {
    const p = pts[n - 1], q = pts[n - 2], dn = norm([p[0] - q[0], p[1] - q[1], p[2] - q[2]]), t = uvOf(tile, 0.5, 0.5), k = rs[n - 1] * 0.6;
    const tip = m.v(p[0] + dn[0] * k, p[1] + dn[1] * k, p[2] + dn[2] * k, dn[0], dn[1], dn[2], t[0], t[1], BARK, wind(n - 1), ao(n - 1));
    for (let s = 0; s < sides; s++) m.push3(rings[n - 1][s], rings[n - 1][s + 1], tip);
  }
}
const CARD_IDS = [0, 0, 0, 0];
/**
 * A leaf card: a quad from c - right to c + right, from its root edge (c) out along up (the tile's v 0 at the root), its normals bent out from the crown's middle C by k (foliage lit as a
 * crown, not as flat cards), the wind from wr at the root to wt at the tip.
 */
function card(m, c, right, up, tile, wr, wt, mat, C, k = 0.7) {
  const n0 = norm(cross(right, up)), ids = CARD_IDS;
  for (let j = 0; j <= 1; j++) for (let i = 0; i <= 1; i++) {
    const su = i ? 1 : -1, px = c[0] + right[0] * su + up[0] * j, py = c[1] + right[1] * su + up[1] * j, pz = c[2] + right[2] * su + up[2] * j;
    let ox = px - C[0], oy = py - C[1], oz = pz - C[2];
    const ol = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1;
    ox /= ol; oy /= ol; oz /= ol;
    const t = uvOf(tile, i, j);
    ids[j * 2 + i] = m.v(px, py, pz, n0[0] + (ox - n0[0]) * k, n0[1] + (oy - n0[1]) * k, n0[2] + (oz - n0[2]) * k, t[0], t[1], mat, j ? wt : wr, 1);
  }
  m.quad(ids[0], ids[1], ids[3], ids[2]);
}
/** n crossed cards about a tilted axis through c (a leaf cluster), each 2 size square, centered on c. */
function cluster(m, r, c, size, tile, wr, wt, mat, C, n = 2, up = [0, 0, 1], tilt = 0.35) {
  const ax = norm([up[0] + (r() * 2 - 1) * tilt, up[1] + (r() * 2 - 1) * tilt, up[2]]), a0 = r() * Math.PI, u = perp(ax), w = cross(ax, u);
  for (let k = 0; k < n; k++) {
    const ang = a0 + (Math.PI * k) / n, ca = Math.cos(ang) * size, sa = Math.sin(ang) * size;
    const right = [u[0] * ca + w[0] * sa, u[1] * ca + w[1] * sa, u[2] * ca + w[2] * sa];
    card(m, [c[0] - ax[0] * size, c[1] - ax[1] * size, c[2] - ax[2] * size], right, [ax[0] * 2 * size, ax[1] * 2 * size, ax[2] * 2 * size], tile, wr, wt, mat, C);
  }
}
/** A flat leaf layer (an umbrella crown): a card lying near level, turned at random. */
function flatCard(m, r, c, size, tile, wr, wt, mat, C) {
  const a = r() * Math.PI, right = [Math.cos(a) * size, Math.sin(a) * size, 0], fwd = [-Math.sin(a) * size * 2, Math.cos(a) * size * 2, (r() - 0.5) * 0.3 * size];
  card(m, [c[0] - fwd[0] * 0.5, c[1] - fwd[1] * 0.5, c[2] - fwd[2] * 0.5], right, fwd, tile, wr, wt, mat, C, 0.5);
}
/** Darken what lies deep in a crown (by how far inside the ellipsoid C, radii it is, lower a little more) and the foot (the ground's shade), as flora_lib.py bake_crown_ao and ground_ao. */
function bakeAo(m, C, R, k = 0.55, floor = 0.3) {
  const F = m.F;
  for (let i = 0; i < m.nv; i++) {
    const o = i * 15, x = F[o], y = F[o + 1], z = F[o + 2];
    const qx = (x - C[0]) / R[0], qy = (y - C[1]) / R[1], qz = (z - C[2]) / R[2], rr = len3(qx, qy, qz);
    let ao = 1 - k * clamp(1 - rr) - 0.25 * clamp(-qz * 0.5 + 0.5) * clamp(1.2 - rr);
    ao = Math.max(floor, Math.min(F[o + 12], ao));
    if (z < 0.6) ao = Math.min(ao, 0.45 + 0.55 * clamp(z / 0.6));
    F[o + 12] = ao;
  }
}

// ───────── space colonization ─────────
/** A point inside the envelope (local m, z up), or null (rejected: draw again). */
function inEnv(r, E, H) {
  const base = E.base * H, top = E.top * H, R = E.r * H, hh = (top - base) / 2, cz = base + hh;
  const x = (r() * 2 - 1) * R, y = (r() * 2 - 1) * R, z = base + r() * (top - base), q = Math.hypot(x, y) / R;
  switch (E.shape) {
    case 'ellipsoid': return q * q + ((z - cz) / hh) ** 2 <= 1 ? [x, y, z] : null;
    case 'dome': { const t = (z - base) / (top - base); return q <= Math.sqrt(Math.max(0, 1 - t * t)) * 0.95 + 0.05 && t > 0.05 ? [x, y, z] : null; } // (an upper half ellipsoid: a flat-bottomed, rounded crown)
    case 'disk': { const t = (z - base) / (top - base); return q <= 1 - 0.35 * t * t && q > 0.05 + 0.2 * (1 - t) ? [x, y, z] : null; } // (a wide flat layer, thin over the middle: the umbrella's)
    case 'cone': { const t = (z - base) / (top - base); return q <= 1 - t ? [x, y, z] : null; }
    case 'hemi': { const t = z / top; return q * q + t * t <= 1 && (q > 0.12 || t > 0.3) ? [x, y, z] : null; } // (a shrub's dome from the ground, hollow at its foot)
    case 'column': { const t = (z - base) / (top - base); return q <= 0.55 + 0.45 * Math.sin(Math.PI * t) ? [x, y, z] : null; }
    case 'ring': { const t = (z - base) / (top - base); return q <= 0.4 + 0.6 * t && q >= 0.25 + 0.55 * t ? [x, y, z] : null; } // (a chalice: an open cup)
    default: return [x, y, z];
  }
}
/**
 * The tree's skeleton by space colonization, a generator (yields every few dozen points of work): { x, y, z (Float32Arrays, local m), parent (Int32Array, -1 for a root), n }. P: the
 * species; H: the height wanted; r: its draws.
 */
function* colonize(P, H, r) {
  const E = P.env, D = clamp(0.034 * H, 0.06, 0.75), di = Math.max(6 * D, 0.55 * E.r * H), dk = 1.6 * D, di2 = di * di, dk2 = dk * dk;
  const cap = 4096;
  const X = new Float32Array(cap), Y = new Float32Array(cap), Z = new Float32Array(cap), PAR = new Int32Array(cap);
  let n = 0;
  const add = (x, y, z, p) => { if (n >= cap) return -1; X[n] = x; Y[n] = y; Z[n] = z; PAR[n] = p; return n++; };
  // the attraction points
  const ax = [], ay = [], az = [];
  for (let tries = 0; ax.length < P.pts && tries < P.pts * 40; tries++) { const p = inEnv(r, E, H); if (p) { ax.push(p[0]); ay.push(p[1]); az.push(p[2]); } }
  const NA = ax.length, near = new Int32Array(NA).fill(-1), nd = new Float64Array(NA).fill(Infinity), live = new Uint8Array(NA).fill(1);
  // the roots: one trunk, or a shrub's stems from the foot
  const roots = [];
  if (P.stems > 1) for (let k = 0; k < P.stems; k++) { const a = (k / P.stems) * 2 * Math.PI + r() * 0.8, o = 0.06 * H * r(); roots.push(add(Math.cos(a) * o, Math.sin(a) * o, 0, -1)); }
  else roots.push(add(0, 0, 0, -1));
  let work = 0;
  const reach = (i, a0 = 0, a1 = NA) => { // (each point's nearest node, checked against nodes i.. only)
    for (let a = a0; a < a1; a++) {
      if (!live[a]) continue;
      for (let k = i; k < n; k++) {
        const dx = ax[a] - X[k], dy = ay[a] - Y[k], dz = az[a] - Z[k], d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < nd[a]) { nd[a] = d2; near[a] = k; }
      }
      if (nd[a] < dk2) live[a] = 0;
    }
    work += (a1 - a0) * (n - i);
  };
  function* reachSliced(i) { const per = Math.max(1, Math.floor(20000 / Math.max(1, n - i))); for (let a = 0; a < NA; a += per) { reach(i, a, Math.min(NA, a + per)); yield; } }
  // the trunk (a shrub's stems: a step or two) climbing, with a little wander, till it feels a point; past the fork the leaders spread
  const lean = [(r() - 0.5) * 0.08, (r() - 0.5) * 0.08];
  if (P.stems === 1) {
    let k = roots[0];
    const forkZ = P.forkAt ? P.forkAt * H : Infinity;
    for (let s = 0; s < 400; s++) {
      reach(k);
      if (work > 20000) { work = 0; yield; }
      let felt = false;
      for (let a = 0; a < NA; a++) if (live[a] && nd[a] < di2) { felt = true; break; }
      if (felt && !(Z[k] < forkZ && P.forkAt)) break;
      if (Z[k] >= forkZ) { // (a fork: two or three leaders out and up, the crown's colonization takes them on)
        const nl = 2 + Math.floor(r() * 2), a0 = r() * 2 * Math.PI;
        let last = k;
        for (let l = 0; l < nl; l++) {
          const a = a0 + (l / nl) * 2 * Math.PI, dir = norm([Math.cos(a) * 0.75, Math.sin(a) * 0.75, 1]);
          let q = k;
          for (let j = 0; j < 4; j++) q = add(X[q] + dir[0] * D, Y[q] + dir[1] * D, Z[q] + dir[2] * D, q);
          last = q;
        }
        yield* reachSliced(k + 1); k = last;
        break;
      }
      k = add(X[k] + (lean[0] + (r() - 0.5) * 0.12) * D, Y[k] + (lean[1] + (r() - 0.5) * 0.12) * D, Z[k] + D, k);
      if (Z[k] > E.top * H) break;
    }
  }
  yield* reachSliced(0);
  // the growth
  const acc = new Float32Array(cap * 3), cnt = new Int32Array(cap);
  for (let it = 0; it < 90; it++) {
    acc.fill(0, 0, n * 3); cnt.fill(0, 0, n);
    let any = false;
    for (let a = 0; a < NA; a++) {
      if (!live[a] || nd[a] >= di2) continue;
      const k = near[a], dx = ax[a] - X[k], dy = ay[a] - Y[k], dz = az[a] - Z[k], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      acc[k * 3] += dx / l; acc[k * 3 + 1] += dy / l; acc[k * 3 + 2] += dz / l; cnt[k]++; any = true;
    }
    if (!any) break;
    const from = n;
    for (let k = 0; k < from; k++) {
      if (!cnt[k]) continue;
      let dx = acc[k * 3] / cnt[k], dy = acc[k * 3 + 1] / cnt[k], dz = acc[k * 3 + 2] / cnt[k] + P.trop;
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (l < 0.05) continue; // (pulled every way at once: no growth)
      dx /= l; dy /= l; dz /= l;
      if (add(X[k] + dx * D, Y[k] + dy * D, Math.max(0.02, Z[k] + dz * D), k) < 0) break;
    }
    if (n === from) break;
    yield* reachSliced(from);
  }
  return { x: X, y: Y, z: Z, parent: PAR, n, roots };
}

/** Pipe-model radii (r^2.4 of a parent is its children's sum; a tip's is 1), scaled so the trunk's foot is tr. Children always follow their parents in the list. */
function radii(T, tr, tipShare = 0.035) {
  const E = 2.4, rr = new Float32Array(T.n);
  // (s[i]: the sum of the tips' r^E below i, a tip's 1; r = s^(1/E))
  const s = new Float64Array(T.n);
  for (let i = T.n - 1; i >= 0; i--) { if (s[i] === 0) s[i] = 1; const p = T.parent[i]; if (p >= 0) s[p] += s[i]; }
  let top = 0;
  for (const k of T.roots) top = Math.max(top, s[k]);
  const k0 = tr / top ** (1 / E);
  for (let i = 0; i < T.n; i++) rr[i] = Math.max(tr * tipShare, k0 * s[i] ** (1 / E));
  return rr;
}

/**
 * The skeleton as chains: each node goes on along its thickest child, its other children start chains of their own (their first point the node they leave from). Each chain: { nodes (indices,
 * the first its parent's node for a child chain), order (0 a trunk or stem), from (the distance along the branches from where its line left order 0, m, at its first node), ph (its phase) }.
 */
function chains(T, R, r) {
  const kids = Array.from({ length: T.n }, () => []);
  for (let i = 0; i < T.n; i++) if (T.parent[i] >= 0) kids[T.parent[i]].push(i);
  const out = [], dist = new Float32Array(T.n);
  const walk = (start, first, order, ph) => {
    const nodes = first >= 0 ? [first, start] : [start];
    if (first >= 0) dist[start] = order <= 0 ? 0 : dist[first] + len3(T.x[start] - T.x[first], T.y[start] - T.y[first], T.z[start] - T.z[first]);
    let k = start;
    const side = [];
    for (;;) {
      const ks = kids[k];
      if (!ks.length) break;
      let best = ks[0];
      for (const c of ks) if (R[c] > R[best]) best = c;
      for (const c of ks) if (c !== best) side.push([c, k]);
      dist[best] = order === 0 ? 0 : dist[k] + len3(T.x[best] - T.x[k], T.y[best] - T.y[k], T.z[best] - T.z[k]);
      nodes.push(best); k = best;
    }
    const ch = { nodes, order, ph };
    out.push(ch);
    for (const [c, p] of side) walk(c, p, order + 1, order === 0 ? r() : (ph + 0.15 * r()) % 1);
  };
  for (const k of T.roots) walk(k, -1, 0, r());
  return { list: out, dist };
}

/** Points of a chain, every step-th node kept (the ends always). */
function thin(nodes, step) {
  if (step <= 1 || nodes.length <= 3) return nodes;
  const o = [];
  for (let i = 0; i < nodes.length; i += step) o.push(nodes[i]);
  if (o[o.length - 1] !== nodes[nodes.length - 1]) o.push(nodes[nodes.length - 1]);
  return o;
}

/** Leaf spots on a grid of cell size g: the mean of the spots in each cell, with the count (fewer, bigger cards for the coarser levels). */
function gridded(spots, g) {
  const m = new Map();
  for (const s of spots) {
    const key = `${Math.floor(s.p[0] / g)},${Math.floor(s.p[1] / g)},${Math.floor(s.p[2] / g)}`;
    let c = m.get(key);
    if (!c) m.set(key, (c = { p: [0, 0, 0], n: 0, ph: s.ph, d: [0, 0, 0] }));
    c.p[0] += s.p[0]; c.p[1] += s.p[1]; c.p[2] += s.p[2]; c.d[0] += s.d[0]; c.d[1] += s.d[1]; c.d[2] += s.d[2]; c.n++;
  }
  return [...m.values()].map((c) => ({ p: [c.p[0] / c.n, c.p[1] / c.n, c.p[2] / c.n], n: c.n, ph: c.ph, d: norm(c.d) }));
}

/** A space-colonized tree's three levels: [Mesh, Mesh, Mesh]. */
function* scTree(P, H, r, scr) {
  const T = yield* colonize(P, H, r);
  // scaled to its height exactly (its skeleton's top at H less the leaves' reach above it)
  let top = 0;
  for (let i = 0; i < T.n; i++) top = Math.max(top, T.z[i]);
  const s = (H - P.card * 0.9) / Math.max(top, 0.1);
  for (let i = 0; i < T.n; i++) { T.x[i] *= s; T.y[i] *= s; T.z[i] *= s; }
  const tr = P.tr * H, R = radii(T, tr), C = envCenter(P, H), CR = envRadii(P, H);
  const { list, dist } = chains(T, R, r);
  const Hs = H;
  const mat = LEAF | (P.alien ? M_ALIEN : 0) | (P.glow ? M_GLOW : 0); // (a pod-leaved alien glows by night, as the lantern's pods)
  // the leaf spots: the last `twig` nodes of every chain (not the trunk's foot), the direction they grow
  const spots = [];
  for (const ch of list) {
    const nn = ch.nodes, L = nn.length;
    if (ch.order === 0 && P.stems === 1 && L < 4) continue;
    for (let j = Math.max(1, L - P.twig); j < L; j++) {
      const a = nn[j - 1], b = nn[j];
      spots.push({ p: [T.x[b], T.y[b], T.z[b]], d: norm([T.x[b] - T.x[a], T.y[b] - T.y[a], T.z[b] - T.z[a]]), ph: ch.ph, k: dist[b] });
    }
  }
  const windAt = (i, ch, leaf = 0) => [clamp(T.z[i] / Hs) ** 2, ch.order === 0 ? 0 : clamp(0.15 + dist[i] / Math.max(0.5, 0.6 * CR[0])), leaf, ch.ph];
  return yield* levelsOf(r, scr, function* (lod, c, r, m) {
    let nb = 0;
    // the branches: thinner ones dropped at the coarser levels (and on each retry over the level's budget), fewer sides, fewer points
    const rMin = [tr * 0.07, tr * 0.2, tr * 0.42][lod] * 1.5 ** c;
    for (const ch of list) {
      const r0 = R[ch.nodes[Math.min(1, ch.nodes.length - 1)]];
      if (ch.order > 0 && r0 < rMin) continue;
      if (lod === 2 && ch.order > 1) continue;
      const step = (lod === 0 ? (ch.order === 0 ? 1 : 2) : lod === 1 ? 3 : 5) + (ch.order === 0 ? 0 : c);
      const nodes = thin(ch.nodes, step);
      if (nodes.length < 2) continue;
      const pts = nodes.map((i) => [T.x[i], T.y[i], T.z[i]]);
      const rs = nodes.map((i, k) => R[i] * (ch.order === 0 && k === 0 && P.flare ? P.flare : 1));
      if (ch.order === 0 && !ch.nodes.length) continue;
      if (ch.order === 0) pts[0] = [pts[0][0], pts[0][1], -0.15]; // (the trunk's foot a little into the ground)
      const sides = lod === 0 ? (r0 > tr * 0.6 ? 7 : r0 > tr * 0.25 ? 5 : 3) : lod === 1 ? (r0 > tr * 0.5 ? 5 : 3) : 3;
      tube(m, pts, rs, sides, P.bark, (k) => windAt(nodes[k], ch), (k) => 0.75 + 0.25 * clamp(pts[k][2] / Hs));
      if (++nb % 24 === 0) yield;
    }
    // the leaves
    if (P.leaf) {
      let list2 = spots.map((sp) => ({ ...sp, n: 1 }));
      if (lod === 0) {
        const maxC = Math.floor((LOD_TRIS[0] - m.tris - 50) / (2 * P.cards));
        if (list2.length > maxC || c > 2) list2 = gridded(list2, P.card * (0.9 + 0.3 * c)).slice(0, Math.max(10, maxC));
      } else {
        const g = lod === 1 ? P.card * 2.4 : Math.max(P.card * 4, CR[0] * 0.7);
        list2 = gridded(list2, g);
        const cap = lod === 1 ? Math.floor((LOD_TRIS[1] - m.tris) / 4) : Math.max(6, Math.floor((LOD_TRIS[2] - m.tris) / 4));
        if (list2.length > cap) { const st = list2.length / cap; list2 = Array.from({ length: cap }, (_, k) => list2[Math.floor(k * st)]); }
      }
      const total = spots.length, k0 = lod === 0 ? 1 : Math.sqrt(total / Math.max(1, list2.length)) * (lod === 1 ? 0.78 : 0.62);
      for (const sp of list2) {
        const size = P.card * (lod === 0 ? 1 : Math.max(1, k0)) * (0.85 + 0.3 * r());
        const p = lod === 2 ? [C[0] + (sp.p[0] - C[0]) * 0.88, C[1] + (sp.p[1] - C[1]) * 0.88, C[2] + (sp.p[2] - C[2]) * 0.88] : sp.p.slice();
        p[2] = Math.max(p[2], size * (P.flat ? 0.3 : P.kind === 'tree' ? 1.45 : 0.5)); // (no card into the ground)
        const wr = [clamp(p[2] / Hs) ** 2, 0.6, 0.35, sp.ph], wt = [clamp(p[2] / Hs) ** 2, 0.9, 1, (sp.ph + 0.07) % 1];
        if (P.flat) flatCard(m, r, p, size * 1.05, P.leaf, wr, wt, mat, C);
        else cluster(m, r, p, size, P.leaf, wr, wt, mat, C, lod === 2 ? 2 : P.cards, P.trop < -0.2 ? [0, 0, -1] : [0, 0, 1]);
        if (++nb % 48 === 0) yield;
      }
    }
    bakeAo(m, C, [CR[0] * 1.05, CR[1] * 1.05, CR[2] * 1.1]);
    return m;
  });
}
const envCenter = (P, H) => (P.env ? [0, 0, ((P.env.base + P.env.top) / 2) * H] : [0, 0, H * 0.6]);
const envRadii = (P, H) => (P.env ? [P.env.r * H, P.env.r * H, Math.max(0.2, ((P.env.top - P.env.base) / 2) * H)] : [H * 0.25, H * 0.25, H * 0.4]);

// ───────── L-system-like forms ─────────
/** A conifer: a straight trunk; whorls of branches, shorter toward the top (a cone), drooping and rising at the tips, each with sprigs; needle sprays along them. Three levels. */
function* conifer(P, H, r, scr) {
  const cn = P.cone, tr = P.tr * H, base = cn.base * H, R = cn.r * H, C = [0, 0, base + (H - base) * 0.45], CR = [R, R, (H - base) * 0.55];
  // the plan: whorls up the trunk, each with its branches and their sprigs
  const whorls = [];
  for (let z = Math.max(base, P.card * 2.2); z < H * 0.97; z += cn.whorl * (0.8 + 0.4 * r())) { // (the lowest sprays hang clear of the ground)
    const t = (z - base) / Math.max(0.1, H - base), L = R * (cn.open ? 0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t * 1.1)) : 1 - t * 0.92) * (0.85 + 0.3 * r());
    const nb = cn.open ? 3 + Math.floor(r() * 2) : 4 + Math.floor(r() * 3), a0 = r() * 6.283, br = [];
    for (let b = 0; b < nb; b++) br.push({ a: a0 + (b / nb) * 6.283 + (r() - 0.5) * 0.5, L: L * (0.8 + 0.4 * r()), el: -cn.droop * (1 - t) + 0.12 + (r() - 0.5) * 0.15, ph: r(), sprigs: [r(), r(), r(), r()] });
    whorls.push({ z, t, br });
  }
  return yield* levelsOf(r, scr, function* (lod, c, r, m) {
    const mat = LEAF;
    const nT = lod === 0 ? 8 : lod === 1 ? 4 : 2, sides = [7, 5, 3][lod];
    const tp = Array.from({ length: nT + 1 }, (_, k) => [0, 0, -0.15 + (H * 0.98 + 0.15) * (k / nT)]);
    tube(m, tp, tp.map((p) => tr * (1 - 0.85 * clamp(p[2] / H)) * (p[2] < 0.5 ? 1.25 : 1)), sides, P.bark, (k) => [clamp(tp[k][2] / H) ** 2, 0, 0, 0.1], (k) => 0.7 + 0.3 * clamp(tp[k][2] / H), true);
    const every = (lod === 0 ? 1 : lod === 1 ? 2 : 3) + c;
    for (let wi = 0; wi < whorls.length; wi++) {
      const w = whorls[wi];
      if (wi % every) continue;
      if (wi % 4 === 0) yield;
      for (const b of w.br) {
        const d = [Math.cos(b.a) * Math.cos(b.el), Math.sin(b.a) * Math.cos(b.el), Math.sin(b.el)], L = b.L * (lod === 2 ? 1.05 : 1);
        const p0 = [d[0] * tr * 0.5, d[1] * tr * 0.5, w.z], p1 = [p0[0] + d[0] * L, p0[1] + d[1] * L, p0[2] + d[2] * L + (cn.open ? 0.12 * L : -0.05 * L)];
        const wnd = (t) => [clamp(w.z / H) ** 2, clamp(0.2 + 0.8 * t), 0, b.ph];
        if (lod < 2 && L > 0.6) tube(m, [p0, p1], [tr * 0.22 * (1 - w.t * 0.6), tr * 0.05], 3, P.bark, (k) => wnd(k), () => 0.6);
        // the sprays: needle cards along the branch, hanging (a spruce) or tufted at the end (a pine)
        const nS = Math.max(1, (lod === 0 ? (cn.open ? 2 : 3) : lod === 1 ? 2 : 1) - (c >> 1));
        for (let s = 0; s < nS; s++) {
          const u = cn.open ? 0.7 + 0.3 * (s / Math.max(1, nS - 1)) : (s + 0.6) / (nS + 0.2), p = [p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u, p0[2] + (p1[2] - p0[2]) * u];
          const size = P.card * (lod === 0 ? 1 : lod === 1 ? 1.45 : 2.1) * (0.75 + 0.5 * (1 - w.t)) * (0.85 + 0.3 * b.sprigs[s & 3]);
          const wr = [clamp(p[2] / H) ** 2, clamp(0.3 + 0.7 * u), 0.35, b.ph], wt = [clamp(p[2] / H) ** 2, 1, 1, (b.ph + 0.1) % 1];
          if (cn.open) cluster(m, r, p, size, P.leaf, wr, wt, mat, C, 2);
          else { // (a spray: a card lying along the branch, tilted down at its tip, and one across it)
            const side = norm(cross(d, [0, 0, 1])), along = [d[0] * size * 1.6, d[1] * size * 1.6, -size * cn.droop * 0.8 + d[2] * size];
            card(m, [p[0] - along[0] * 0.4, p[1] - along[1] * 0.4, p[2] - along[2] * 0.4], [side[0] * size * 0.8, side[1] * size * 0.8, 0], along, P.leaf, wr, wt, mat, C, 0.75);
            if (lod === 0) card(m, [p[0] - along[0] * 0.4, p[1] - along[1] * 0.4, p[2] - along[2] * 0.4 - size * 0.3], [0, 0, size * 0.6], along, P.leaf, wr, wt, mat, C, 0.75);
          }
        }
      }
    }
    // the leader's top tuft
    const wtop = [1, 0.5, 0.6, 0.3];
    cluster(m, r, [0, 0, H - P.card * 0.9], P.card * (lod === 2 ? 1.2 : 0.9), P.leaf, wtop, [1, 0.8, 1, 0.35], mat, C, 2);
    bakeAo(m, C, [CR[0] * 1.1, CR[1] * 1.1, CR[2] * 1.15], 0.5);
    return m;
  });
}

/** A candelabra succulent: a short trunk, arms out and turning up, ribbed, a crown of shorter arms on the tallest; no leaves. Three levels. */
function* candelabra(P, H, r, scr) {
  const tr = P.tr * H, trunkH = H * (0.25 + 0.15 * r()), arms = [], na = 3 + Math.floor(r() * 4), C = [0, 0, H * 0.55], CR = [H * 0.3, H * 0.3, H * 0.5];
  for (let k = 0; k < na; k++) {
    const a = (k / na) * 6.283 + r() * 0.6, z0 = trunkH * (0.7 + 0.3 * r()), out = H * (0.08 + 0.12 * r()), up = H * (0.95 - 0.25 * r()) - z0;
    arms.push({ a, z0, out, up, ph: r() });
  }
  return yield* levelsOf(r, scr, function* (lod, c, r, m) {
    const sides = [8, 6, 4][lod], ribs = lod === 0 ? 8 : lod === 1 ? 6 : 0;
    tube(m, [[0, 0, -0.1], [0, 0, trunkH * 0.5], [0, 0, trunkH]], [tr * 1.1, tr, tr * 0.9], sides, P.bark, (k) => [0, 0, 0, 0.2], () => 0.85, false, ribs);
    for (const A of arms) {
      const c = Math.cos(A.a), s = Math.sin(A.a), n = lod === 0 ? 6 : lod === 1 ? 4 : 3, pts = [];
      for (let i = 0; i <= n; i++) { const t = i / n, bend = Math.sin(Math.min(1, t * 1.6) * Math.PI / 2); pts.push([c * A.out * bend, s * A.out * bend, A.z0 + A.up * t * t * 0.3 + A.up * 0.7 * Math.max(0, (t - 0.25) / 0.75)]); }
      pts[0] = [0, 0, A.z0 - tr * 0.5];
      tube(m, pts, pts.map((_, i) => tr * 0.62 * (1 - 0.15 * (i / n))), Math.max(3, sides - 2), P.bark, (k) => [clamp(pts[k][2] / H) ** 2 * 0.4, 0, 0, A.ph], () => 0.9, true, ribs);
    }
    bakeAo(m, C, CR, 0.1, 0.8); // (a succulent has no crown to shade it: only its foot darker)
    return m;
  });
}

/** An ocotillo: whips fanning up from the foot, thin and a little bent, tiny leaves along their upper half. Three levels. */
function* ocotillo(P, H, r, scr) {
  const nw = 9 + Math.floor(r() * 8), whips = [], C = [0, 0, H * 0.5], CR = [H * 0.4, H * 0.4, H * 0.5];
  for (let k = 0; k < nw; k++) { const a = r() * 6.283, sp = 0.15 + 0.35 * r(); whips.push({ d: norm([Math.cos(a) * sp, Math.sin(a) * sp, 1]), L: H * (0.7 + 0.3 * r()), bow: (r() - 0.5) * 0.2, ph: r(), lv: [r(), r(), r(), r(), r(), r()] }); }
  return yield* levelsOf(r, scr, function* (lod, c, r, m) {
    const mat = LEAF;
    whips.forEach((w, wi) => {
      if (lod === 2 && wi % 2) return;
      const n = lod === 0 ? 5 : 3, pts = [];
      for (let i = 0; i <= n; i++) { const t = i / n; pts.push([w.d[0] * w.L * t + w.bow * t * t * w.L, w.d[1] * w.L * t, w.d[2] * w.L * t]); }
      const rs = pts.map((_, i) => P.tr * H * (1 - 0.7 * (i / n)) * (lod === 2 ? 1.6 : 1));
      tube(m, pts, rs, 3, P.bark, (k) => [clamp(pts[k][2] / H) ** 2, clamp(k / n), 0, w.ph], () => 0.85);
      const nl = lod === 0 ? 6 : lod === 1 ? 3 : 1;
      for (let l = 0; l < nl; l++) {
        const t = 0.45 + 0.55 * (l / Math.max(1, nl - 1)), p = [pts[0][0] + (pts[n][0] - pts[0][0]) * t, pts[0][1] + (pts[n][1] - pts[0][1]) * t, pts[0][2] + (pts[n][2] - pts[0][2]) * t];
        const size = P.card * (lod === 0 ? 1 : lod === 1 ? 1.7 : 3) * (0.8 + 0.4 * w.lv[l % 6]);
        cluster(m, r, p, size, P.leaf, [clamp(p[2] / H) ** 2, 0.8, 0.5, w.ph], [clamp(p[2] / H) ** 2, 1, 1, w.ph], mat, C, 2, w.d, 0.2);
      }
    });
    bakeAo(m, C, CR, 0.3, 0.5);
    return m;
  });
}

/** The three levels from build(lod, c, r) (a Mesh), each built again coarser (c = 1, 2, ...) while it is over its triangle budget; each level's draws its own (r: from the tree's). */
function* levelsOf(r0, scr, build) {
  const seed = Math.floor(r0() * 4294967296), out = [];
  for (let lod = 0; lod < 3; lod++) {
    let m;
    for (let c = 0; c < 8; c++) { m = scr[lod].reset(); yield* build(lod, c, rng(seed + lod * 7919 + c * 104729), m); if (m.tris <= LOD_TRIS[lod]) break; yield; }
    out.push(m);
    yield;
  }
  return out;
}

/** A set of three meshes to build a tree's levels in (a pool's job keeps one and reuses it tree after tree: packTree copies a tree out before the next is built). */
export const scratch = () => [new Mesh(), new Mesh(), new Mesh()];

/** One species-variant's three levels, as a generator yielding between pieces of work (each well under a millisecond on a desktop). */
export function* buildTree(id, P, v, seedKey = id, scr = scratch()) {
  const r = rng(hashStr(`${seedKey}:${v}`)), H = genHeight(P, v);
  if (P.form === 'conifer') return yield* conifer(P, H, r, scr);
  if (P.form === 'candelabra') return yield* candelabra(P, H, r, scr);
  if (P.form === 'ocotillo') return yield* ocotillo(P, H, r, scr);
  return yield* scTree(P, H, r, scr);
}

/** The three levels packed in the flora's vertex layout, with their bounds: { vertex (Uint8Array), index (Uint32Array, from 0), lods: [{ first, count }], h, r, zmin }. base: the first vertex's number. */
export function packTree(levels, base = 0) {
  const nv = levels.reduce((s, m) => s + m.nv, 0), ni = levels.reduce((s, m) => s + m.ni, 0);
  const buf = new ArrayBuffer(nv * STRIDE), dv = new DataView(buf), index = new Uint32Array(ni), lods = [];
  let o = 0, vi = 0, ii = 0, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const q = (x) => Math.max(-127, Math.min(127, Math.round(x * 127))), u16 = (x) => Math.max(0, Math.min(65535, Math.round(x * 65535))), u8 = (x) => Math.max(0, Math.min(255, Math.round(x * 255)));
  levels.forEach((m, L) => {
    const first = ii, v0 = vi;
    const F = m.F;
    for (let i = 0; i < m.nv; i++, o += STRIDE) {
      const f = i * 15, x = F[f], y = F[f + 1], z = F[f + 2];
      dv.setFloat32(o, x, true); dv.setFloat32(o + 4, y, true); dv.setFloat32(o + 8, z, true);
      dv.setInt8(o + 12, q(F[f + 3])); dv.setInt8(o + 13, q(F[f + 4])); dv.setInt8(o + 14, q(F[f + 5])); dv.setInt8(o + 15, 0);
      dv.setUint16(o + 16, u16(F[f + 6]), true); dv.setUint16(o + 18, u16(F[f + 7]), true);
      dv.setUint8(o + 20, u8(F[f + 12])); dv.setUint8(o + 21, m.MAT[i] & 255); dv.setUint8(o + 22, 0); dv.setUint8(o + 23, 0);
      dv.setUint8(o + 24, u8(F[f + 8])); dv.setUint8(o + 25, u8(F[f + 9])); dv.setUint8(o + 26, u8(F[f + 10])); dv.setUint8(o + 27, u8(F[f + 11] % 1));
      if (L === 0) { if (x < lo[0]) lo[0] = x; if (y < lo[1]) lo[1] = y; if (z < lo[2]) lo[2] = z; if (x > hi[0]) hi[0] = x; if (y > hi[1]) hi[1] = y; if (z > hi[2]) hi[2] = z; }
      vi++;
    }
    for (const k of m.I) index[ii++] = base + v0 + k;
    lods.push({ first, count: ii - first });
  });
  const r = Math.max(Math.hypot(lo[0], lo[1]), Math.hypot(hi[0], lo[1]), Math.hypot(lo[0], hi[1]), Math.hypot(hi[0], hi[1]));
  return { vertex: new Uint8Array(buf), index, lods, h: hi[2], r, zmin: lo[2], verts: nv };
}

// ───────── the pool ─────────
/** The generated species a world grows: the Earth-like set, or an alien world's own three (by its seed). */
export function genSetOf(fl, seed) { return fl && fl.family === 'alien' ? alienSpecies(seed) : GEN_SPECIES; }
/** The pool's key for a world (its species set: the Earth-like one is shared by every such world). */
export const genKeyOf = (fl, seed) => (fl && fl.family === 'alien' ? `alien:${seed >>> 0}` : 'earth');

const pools = new Map(); // key -> { key, set, gen (the job), done, species, sv, pack }
/** How many worlds' pools are kept (docs/crash-memory/README.md: a long flight past many alien worlds kept every one). */
export const POOLS_KEPT = 4;
trackCache('generated plant pools (flora-gen.js)', () => { let bytes = 0; for (const p of pools.values()) if (p.done) bytes += p.done.pack.vertex.byteLength + p.done.pack.index.byteLength; return { n: pools.size, bytes }; });
/**
 * A world's generated pool, built a slice at a time (ms: this call's budget): null till it is done, then { key, species: Map(id -> { id, kind, stiff, family, variants: [{ h, r, zmin, k (its
 * place in sv), lods: [{ first, count }] }] }), sv: [{ id, v, h, r, zmin }], pack: { vertex, index, stride }, ms (the work it took) }. The last POOLS_KEPT asked for are kept (the Earth-like one always).
 */
export function genPool(key, set, ms = Infinity) {
  let p = pools.get(key);
  if (p) { pools.delete(key); pools.set(key, p); } // (the last asked for kept longest)
  else {
    // past POOLS_KEPT, the least recently asked for goes (an alien world's own set: 0.7 MB and 0.2 s to make again; the Earth-like set, shared by every such world, is kept)
    for (const k of pools.keys()) { if (pools.size < POOLS_KEPT) break; if (k !== 'earth') pools.delete(k); }
    pools.set(key, (p = { key, set, job: poolJob(key, set), done: null, ms: 0 }));
  }
  if (p.done) return p.done;
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()), t0 = now();
  for (;;) {
    const r = p.job.next();
    if (r.done) { p.done = r.value; p.done.ms = p.ms + (now() - t0); return p.done; }
    if (now() - t0 >= ms) { p.ms += now() - t0; return null; }
  }
}
/** How many pools are kept now (for the tests). */
export const genPoolCount = () => pools.size;
/** For the tests: forget the pools. */
export const dropGenPools = () => pools.clear();

function* poolJob(key, set) {
  const species = new Map(), sv = [], parts = [], scr = scratch();
  let nv = 0, ni = 0;
  for (const [id, P] of Object.entries(set)) {
    const row = { id, kind: P.kind, stiff: P.stiff, family: P.family, gen: true, variants: [] };
    for (let v = 0; v < P.variants && sv.length < GEN_SLOTS; v++) {
      const levels = yield* buildTree(id, P, v, key === 'earth' ? id : `${key}:${id}`, scr);
      const pk = packTree(levels, nv);
      parts.push(pk);
      const iOff = ni;
      row.variants.push({ h: pk.h, r: pk.r, zmin: pk.zmin, k: sv.length, lods: pk.lods.map((l) => ({ first: l.first + iOff, count: l.count })) });
      sv.push({ id, v, h: pk.h, r: pk.r, zmin: pk.zmin });
      nv += pk.verts; ni += pk.index.length;
      yield;
    }
    species.set(id, row);
  }
  const vertex = new Uint8Array(nv * STRIDE), index = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const pk of parts) { vertex.set(pk.vertex, vo); vo += pk.vertex.length; index.set(pk.index, io); io += pk.index.length; }
  return { key, species, sv, pack: { vertex, index, stride: STRIDE } };
}
