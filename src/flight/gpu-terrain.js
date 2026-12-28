// UNIFIED PLANET TERRAIN, stage 1 (behind ?terrain=unified; visual only): ONE surface from orbit to the ground, replacing the world's ball and the near ground's rings on the card. Pure, so it is
// tested in Node: the shaders are gpu-terrain-glsl.js's, the WebGL2 calls gpu-terrain-draw.js's, render-post.js hands a frame over.
//
// THE SURFACE. A cube-sphere quadtree. Six cube faces; a face's point (u, v) in -1..1 goes to the sphere by the TANGENT WARP, dir = normalize(face normal + s tan(u pi/4) + t tan(v pi/4)) (terrain.js faceDir's:
// the same mapping the plates' cube map uses), which evens the cells' area (the biggest cell is 1.41 times the smallest at the cube's corners; a plain normalized cube point makes it 5.2) so patches near a
// cube corner are as dense as at a face's middle, and the sphere has no poles at all: nothing pinches. A patch is a node of the quadtree, drawn as one shared 33 x 33 grid (N = 32 cells). Heights, colors and
// every noise are read from the 3D unit-sphere position (never from a face's u, v), so nothing stretches at a corner or a seam.
// SPLIT / MERGE by screen-space error: a patch splits when the eye is nearer than r(L) = max(spacing(L) * focal / TAU, 2.2 * edge(L)) to it (spacing: the grid's cell in meters at level L; focal: the picture's
// focal length in pixels, so the error is a few pixels AT THE CURRENT RENDER SCALE; the second term keeps neighbors within one level of each other, which the geomorph needs). A patch of level L is on
// screen while the eye is between r(L) and r(L-1) = 2 r(L): over that range its odd vertices slide from their own height to the parent's (the mean of their two even neighbors) from 0.6 r(L-1) to r(L-1)
// (per vertex, by its own distance to the eye: CDLOD's geomorph), so a child fully morphed IS its parent, and nothing pops. Skirts (a ring of vertices dropped toward the middle) cover what is left at a
// level change and at a cube edge.
// PRECISION. Everything the card adds up is small: a patch's middle is eye-relative in float64 (meters), its vertices are offsets from that middle (float64 on the processor, float32 on the card: a vertex
// is exact to a few millimeters at any size of world), and the noise's lattice is the patch middle's cell (as gpu-ground-glsl.js's rings) with the offset in it.
// HEIGHTS are made on the card, once a patch, into a layer of a float texture (the 35 x 35 samples of its 33 x 33 vertices and a border of one, so normals agree across a patch's edge): gpu-terrain-glsl.js
// ports terrain.js and world3d.js's relief (the plates' cube map, the folded ranges, the fbm octaves, the islands, the river valleys, the craters, the coast, the sea's level). No readback.
import { onSystemLeft } from '../render/resource-life.js';
import { v3, terrainOf, terrainPeek } from './world3d.js';
import { versionOf, TERRAIN_V3 } from './terrain-version.js';
import { geologyOf } from './geology.js';
import { hasV3, dryOf, impactsOf, riversOf } from './terrain3.js';
import { FACES, faceDir, dirToFace, MIN_SPACING_M, maxLevel, edgeM } from './cubesphere.js';

/** Cells a side of a patch's grid, the samples a side of a patch's height layer (the grid and a border of one), the skirt's vertices a side. */
export const N = 32, NS = N + 3, NV = N + 1;
/** Pixels of error a vertex spacing may be on the screen before a patch splits (at the current render scale). */
export const TAU = 4;
/** The node's reach factor (see the header) and the lowest it may be as a multiple of the patch's edge. */
export const EDGE_K = 2.2;
/** Where the geomorph starts, as a share of the parent's reach (it is complete at 1). */
export const MORPH0 = 0.6;
/** Patches a frame at most (the card's tables hold this many layers): past it the error allowance grows until the set fits. */
export const MAX_PATCHES = 640, LAYERS = 768;
// (the cube's faces and the mapping: cubesphere.js, shared with the scatter lattice)
export { FACES, faceDir, dirToFace, MIN_SPACING_M, maxLevel, edgeM };

/** The geomorph's weight of a vertex at distance D (m) from the eye in a patch whose morph ends at rp (TERRAIN_VS's own formula): 0 until MORPH0 of rp, 1 at rp. */
export const morphWeight = (D, rp) => Math.max(0, Math.min(1, (D / rp - MORPH0) / (1 - MORPH0)));
/** A patch's lattice coordinate (a whole number of 1 / (2^L N) of the face) as u or v in -1..1: exact in a float32 up to level 18. */
export const latU = (k, L) => -1 + (2 * k) / (2 ** L * N);

/** The distance (m) inside which a patch of level L splits, for a picture focal px wide; and the one its children's morph ends at. */
export const reachM = (Rm, L, focal, tau = TAU) => Math.max(((edgeM(Rm, L) / N) * focal) / tau, EDGE_K * edgeM(Rm, L));

/**
 * A patch's bounds, cached by key (the sphere is static): its middle's direction, its place (m, body-fixed) at the ground's height there, the bounding sphere's radius (m) and the angular radius (rad)
 * of the patch seen from the world's middle. The height is one sample of the world's own relief at the middle (heightM(dir), m; 0 where the caller has none) and the sphere takes in what the ground
 * may stand off it inside the patch (a share of the patch's edge, never more than E): a small patch is a tight sphere round its own piece of ground, a big one is as loose as the world's relief.
 * slope.own: the middle's height too at the patch's own scale (heightM(dir, edge / 8), as its corners'), not the finest grid's: on a world with rivers the finest grid's height asks for the network's
 * finest streams round every patch's middle out to the horizon, seconds of work (docs/terrain/stage5/README.md, Settling).
 */
const metas = new Map();
export function patchMeta(Rm, E, f, L, ix, iy, heightM = null, tag = '', slope = null) {
  const key = `${tag}:${f}:${L}:${ix}:${iy}:${Rm}`;
  let m = metas.get(key);
  if (m) return m;
  const n = 2 ** L, u0 = -1 + (2 * ix) / n, u1 = -1 + (2 * (ix + 1)) / n, v0 = -1 + (2 * iy) / n, v1 = -1 + (2 * (iy + 1)) / n;
  const d = faceDir(f, (u0 + u1) / 2, (v0 + v1) / 2), hc = heightM ? heightM(d, slope && slope.own ? edgeM(Rm, L) / 8 : undefined) : 0, rc = Rm + hc, c = [d[0] * rc, d[1] * rc, d[2] * rc];
  let rho = 0, ang = 0;
  const q = [0, 0, 0];
  for (const [u, v] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1], [(u0 + u1) / 2, v0], [(u0 + u1) / 2, v1], [u0, (v0 + v1) / 2], [u1, (v0 + v1) / 2]]) {
    faceDir(f, u, v, q);
    rho = Math.max(rho, Math.hypot(q[0] * rc - c[0], q[1] * rc - c[1], q[2] * rc - c[2]));
    ang = Math.max(ang, Math.acos(Math.min(1, d[0] * q[0] + d[1] * q[1] + d[2] * q[2])));
  }
  // (the surface between the sample points bulges outside the chord a little: 1%; the ground may stand off the sample by a share of the edge: HEIGHT_SLOPE, 20 m, at most E)
  const off = heightM ? Math.min(E, HEIGHT_SLOPE * edgeM(Rm, L) + 20) : E;
  m = { d, c, rho: Math.hypot(rho * 1.01, off), ang: ang * 1.01 };
  if (slope) { // (steep ground, terrain version 3: the band of heights the patch's ground stands in, from its middle's and corners' and a margin, for splitting; a looser sphere for culling)
    let lo = hc, hi = hc;
    if (heightM) for (const [u, v] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]) { const h = heightM(faceDir(f, u, v, q), edgeM(Rm, L) / 8); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    const slack = Math.min(E, slope.split * edgeM(Rm, L) + 20);
    m.lo = Rm + lo - slack; m.hi = Rm + hi + slack; m.angP = ang;
    m.rhoC = Math.hypot(rho * 1.01, Math.min(E, slope.cull * edgeM(Rm, L) + 40 + Math.max(hi - hc, hc - lo)));
  }
  if (metas.size > 60000) metas.clear();
  metas.set(key, m);
  return m;
}
/** How far the ground may stand off a sample of its height, as a share of the distance (a slope of 0.4 over a patch's edge: the tallest ranges are about 0.1 to 0.3). */
export const HEIGHT_SLOPE = 0.4;

/**
 * The patches to draw for a frame. view: { Rm (m), E (the greatest height, m), slope? ({ split, cull }: how far the ground may stand off a sample, as a share of a patch's edge: terrain version 3), heightM? (dir -> the ground's height there in m: one sample a patch, kept), tag? (what the kept heights belong to), eye ([x, y, z] m, body-fixed), f, r, u (the camera's axes, body-fixed), focal (px), W, H (px), tau?, maxL? }.
 * Returns { list: [{ f, L, ix, iy, rp (the reach the geomorph ends at, m: a level 0 patch has none), dn (the patch's nearest possible distance to the eye) }], visited, culled, tau }.
 * A node is skipped when it is behind the world's horizon or outside the view (a patch's skirt and morph never need a neighbor that is not drawn: the neighbor's own level is the nodes' alone).
 */
export function selectPatches(view) {
  const { Rm, E, eye, focal, W, H } = view, maxL = view.maxL ?? maxLevel(Rm);
  const el = Math.hypot(eye[0], eye[1], eye[2]), ed = [eye[0] / el, eye[1] / el, eye[2] / el];
  const lo = Math.max(1, Rm - E), hi = Rm + E;
  // (the horizon: a point as high as the highest ground is seen from the eye beyond the horizon of the lowest, by the angle between the two)
  const horizon = (el > lo ? Math.acos(Math.min(1, lo / el)) : Math.PI) + Math.acos(Math.min(1, lo / hi));
  const tx = W / 2 / focal, ty = H / 2 / focal, kx = Math.sqrt(1 + tx * tx), ky = Math.sqrt(1 + ty * ty);
  let tau = view.tau ?? TAU, out;
  for (let attempt = 0; attempt < 12; attempt++) {
    out = { list: [], visited: 0, culled: 0, tau };
    const walk = (f, L, ix, iy) => {
      out.visited++;
      const m = patchMeta(Rm, E, f, L, ix, iy, view.heightM, view.tag, view.slope), rc = m.rhoC ?? m.rho;
      // the horizon
      const ang = Math.acos(Math.max(-1, Math.min(1, ed[0] * m.d[0] + ed[1] * m.d[1] + ed[2] * m.d[2])));
      if (ang - m.ang > horizon) { out.culled++; return; }
      // the view: the node's sphere against the four side planes (and what is behind the eye)
      const dx = m.c[0] - eye[0], dy = m.c[1] - eye[1], dz = m.c[2] - eye[2];
      const z = dx * view.f[0] + dy * view.f[1] + dz * view.f[2], x = dx * view.r[0] + dy * view.r[1] + dz * view.r[2], y = dx * view.u[0] + dy * view.u[1] + dz * view.u[2];
      if (z < -rc || Math.abs(x) > z * tx + rc * kx || Math.abs(y) > z * ty + rc * ky) { out.culled++; return; }
      // (version 3: the distance to the patch's footprint and its band of heights, not to a sphere round one sample: under a peak or over a cliff the ground at the eye must still be the finest)
      const dn = m.lo != null ? Math.hypot(Math.max(0, ang - m.angP) * Rm, Math.max(0, el - m.hi, m.lo - el)) : Math.max(0, Math.hypot(dx, dy, dz) - m.rho), r = reachM(Rm, L, focal, tau);
      if (L < maxL && dn < r) {
        const a = 2 * ix, b = 2 * iy;
        walk(f, L + 1, a, b); walk(f, L + 1, a + 1, b); walk(f, L + 1, a, b + 1); walk(f, L + 1, a + 1, b + 1);
        return;
      }
      out.list.push({ f, L, ix, iy, rp: L === 0 ? 1e30 : 2 * r, dn });
    };
    for (let f = 0; f < 6; f++) walk(f, 0, 0, 0);
    if (out.list.length <= (view.max ?? MAX_PATCHES)) break;
    tau *= 1.35; // (too many patches: allow a larger error, until it fits)
  }
  return out;
}

/** Height passes a frame at most on a version 3 world (its samples are dear): the rest wait, a coarser patch standing in for them. */
export const FRESH_PER_FRAME = 32;
/**
 * A frame's patches with no more than budget new ones: list is selectPatches' (leaves); ready(p) says whether a patch's heights are on the card. Refined from the six faces down, the nearest
 * first: a patch is split only where its children are there or can still be made this frame, else it is drawn itself (rpOf(L): a drawn patch's geomorph reach). { list: the patches to draw, make:
 * the ones to make now (every one counted against the budget), pending: whether anything waits }.
 */
export function capFresh(list, ready, budget = FRESH_PER_FRAME, rpOf = () => 1e30) {
  if (list.every(ready)) return { list, make: [], pending: false };
  const nodes = new Map(), roots = [];
  const node = (f, L, ix, iy) => {
    const k = `${f}:${L}:${ix}:${iy}`;
    let n = nodes.get(k);
    if (!n) {
      nodes.set(k, (n = { f, L, ix, iy, dn: Infinity, kids: [], leaf: null }));
      if (L === 0) roots.push(n); else node(f, L - 1, ix >> 1, iy >> 1).kids.push(n);
    }
    return n;
  };
  for (const p of list) {
    node(p.f, p.L, p.ix, p.iy).leaf = p;
    for (let L = p.L; L >= 0; L--) { const n = node(p.f, L, p.ix >> (p.L - L), p.iy >> (p.L - L)); n.dn = Math.min(n.dn, p.dn); }
  }
  // (a node is there if it is on the card, or everything under it is: then it is never needed itself)
  const there = (n) => (n.ok ??= ready(n) || (!n.leaf && n.kids.every(there)));
  const out = [], make = [], queue = [];
  let pending = false;
  for (const n of roots) { if (!there(n)) make.push(n); queue.push(n); }
  while (queue.length) {
    let best = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].dn < queue[best].dn) best = i;
    const n = queue[best]; queue[best] = queue[queue.length - 1]; queue.pop();
    if (n.leaf) { out.push(n.leaf); continue; }
    const missing = n.kids.filter((k) => !there(k));
    if (make.length + missing.length <= budget) { make.push(...missing); queue.push(...n.kids); } else { out.push({ f: n.f, L: n.L, ix: n.ix, iy: n.iy, rp: rpOf(n.L), dn: n.dn }); pending = true; }
  }
  return { list: out, make, pending };
}

/** A patch's key (the card's layer is looked up by it). */
export const patchKey = (body, p) => `${body}:${p.f}:${p.L}:${p.ix}:${p.iy}`;

/**
 * A patch's static vertex data: the 35 x 35 sea-level points of its samples (the grid's 33 x 33 and a border of one), as offsets (m, float32) from the patch's middle, which is the sample (16, 16)
 * of the grid; worked out in float64. Returns { c: the middle's place (m, body-fixed, float64), K, off: the middle's noise lattice cell (1024 m, mod 4096) and the offset in it, data: Float32Array(NS * NS * 4) }.
 */
export function patchOffsets(Rm, f, L, ix, iy, data = new Float32Array(NS * NS * 4)) {
  const d = [0, 0, 0], q = [0, 0, 0];
  faceDir(f, latU(ix * N + N / 2, L), latU(iy * N + N / 2, L), d);
  const c = [d[0] * Rm, d[1] * Rm, d[2] * Rm];
  for (let tj = 0; tj < NS; tj++) for (let ti = 0; ti < NS; ti++) {
    faceDir(f, latU(ix * N + ti - 1, L), latU(iy * N + tj - 1, L), q);
    const o = (tj * NS + ti) * 4;
    data[o] = q[0] * Rm - c[0]; data[o + 1] = q[1] * Rm - c[1]; data[o + 2] = q[2] * Rm - c[2]; data[o + 3] = 0;
  }
  const K = c.map((v) => ((Math.floor(v / 1024) % 4096) + 4096) % 4096), off = c.map((v) => v - Math.floor(v / 1024) * 1024);
  return { c, K, off, data };
}

/** The mesh's vertex count for one patch (the grid with its skirt: a cell of 34 x 34, two triangles each). */
export const PATCH_VERTS = (NS - 1) * (NS - 1) * 6;

/** Instance texels a patch holds in the card's table. */
export const INST_TEXELS = 5;
/**
 * A patch's instance record (into out at row k): texel 0 (layer, face, level, 2^(1 - L - 5): u's step a sample), texel 1 (ix * N, iy * N: the lattice's origin as whole numbers), texel 2 (the middle's
 * place eye-relative, m; the geomorph's end reach), texel 3 (the noise lattice cell of the middle), texel 4 (the offset in it, m; the patch's coverage 0..1 for the dithered fade).
 */
export function packInstance(p, layer, off, eye, cover, out, k) {
  const o = k * INST_TEXELS * 4;
  out[o] = layer; out[o + 1] = p.f; out[o + 2] = p.L; out[o + 3] = 2 ** (1 - p.L - 5);
  out[o + 4] = p.ix * N; out[o + 5] = p.iy * N; out[o + 6] = 0; out[o + 7] = 0;
  out[o + 8] = off.c[0] - eye[0]; out[o + 9] = off.c[1] - eye[1]; out[o + 10] = off.c[2] - eye[2]; out[o + 11] = p.rp;
  out[o + 12] = off.K[0]; out[o + 13] = off.K[1]; out[o + 14] = off.K[2]; out[o + 15] = 0;
  out[o + 16] = off.off[0]; out[o + 17] = off.off[1]; out[o + 18] = off.off[2]; out[o + 19] = cover;
}

/** The share of the surface the unified terrain covers (the rest is the old ball, dither-faded): full below FULL_KM of altitude, none above NONE_KM; ?terrainfar=1 holds it at 1 from orbit (pictures). */
export const FULL_KM = 400, NONE_KM = 1600;
export function coverAt(altKm, far = false) {
  if (far) return 1;
  const t = Math.max(0, Math.min(1, (altKm - FULL_KM) / (NONE_KM - FULL_KM)));
  return 1 - t * t * (3 - 2 * t);
}

/** ?terrain=unified (the page's address): the unified surface is wanted. ?terrainfar=1 keeps it full from orbit (the old ball's cloud sheet is then under it). */
export const terrainWanted = (search = (typeof location !== 'undefined' && location.search) || '') => /[?&]terrain=unified\b/.test(search || '');
export const terrainFarWanted = (search = (typeof location !== 'undefined' && location.search) || '') => /[?&]terrainfar=1\b/.test(search || '');

/** Whether a body gets the unified surface: a solid world with a relief and a ground (not a water world: its ball is its sea). */
export const terrainBody = (b) => !!b && b.kind !== 'star' && !!b.relief && b.relief > 0 && !!b.b && b.b.type !== 'water_world' && !['gas_giant', 'ice_giant'].includes(b.b.type);

// ───────── the height function's parameters (the card's tables) ─────────
import { facesGen, facesBuilt, riversState } from './terrain.js';
import { craterSpots, bodyTexture, TEX_W, TEX_H } from '../render/celestial.js';
import { seaMaskOf } from './sea.js';

/** Plates' texels a side of a face's padded grid (terrain.js: N + 2 PAD), channels, the rivers' raster. */
export const PLATE_M = 72, PLATE_CH = 4, RIV_W = 1024, RIV_H = 512;
/** Islands, craters and settlements' flats the tables hold. */
export const MAX_ISL = 128, MAX_CRATERS = 160, MAX_FLATS = 32;

/**
 * What the height function needs of a body, as plain numbers and arrays (a pure description; the card's textures are made from it): the plates' padded cube map (all six faces made), the islands,
 * the rivers' valley and lake raster, the craters, the sea. Made once a body. Null where the body has no relief.
 */
export function terrainParams(body, sysSeed) {
  if (!body || !(body.relief > 0)) return null;
  // (the settlements' leveled flats, in relief()'s order: their heights first, as asking them makes what drainage they need)
  const flats = (body.flats || []).slice(0, MAX_FLATS).map((fl) => ({ n: [fl.n[0], fl.n[1], fl.n[2]], r: fl.r, h: fl.h }));
  const P = terrainOf(body); // (the body's own version's plates: version 4's are the planet generator's)
  const [e1, e2, ax] = body.basis;
  const seas = !!body.seas, tex = bodyTexture(body.b, body.texSeed), v3on = versionOf(body) >= TERRAIN_V3 && hasV3(body);
  const out = { relief: body.relief, R: body.R, seed: body.seed, bodySeed: body.seed, plates: !!P, e1, ax, e2, seas: !seas ? 0 : P && body.type !== 'water_world' ? 2 : 1, craters: [], flats, isl: [], grid: null, riv: null, rivOn: 0, tex, v3: v3on, geo: v3on ? { ...geologyOf(body) } : null, dry: v3on ? dryOf(body) : null, imp: v3on ? impactsOf(body) : null, rv: v3on ? riversOf(body) : null };
  if (P) {
    if (!facesBuilt(P)) { const g = facesGen(P); while (!g.next().done); }
    const st = riversState(P);
    out.P = { seed: P.seed, k1: P.k1, k2: P.k2, stripe: P.stripe, shift: P.shift, icy: P.icy ? 1 : 0 };
    out.pg32 = v3on && !!P.pg; // (terrain version 4's forms a float32 card holds to a meter: the coast's fade from the ground without the ranges' fine ridges, an island's distance as its chord)
    out.grid = P.grid;
    out.isl = P.isl.slice(0, MAX_ISL).map((c) => ({ c: c.c, h: c.h, s: c.s, cut: c.cut }));
    if (P.riv && (st === 'ready' || st === 'fading')) { out.riv = P.riv.vl; out.rivOn = 1; }
  }
  // (the craters stamped where the texture paints them: world3d.js cratersOf, in the body's own frame)
  if (body.b && body.basis) for (const { c, rad } of craterSpots(body.b, body.texSeed).slice(0, MAX_CRATERS)) {
    const n = v3.norm(v3.add(v3.add(v3.mul(e1, c[0]), v3.mul(e2, c[2])), v3.mul(ax, c[1])));
    out.craters.push({ n, cosOut: Math.cos(rad * 1.15), rad });
  }
  out.sea = out.seas === 1 ? seaMaskOf(body) : null;
  out.TEX = [TEX_W, TEX_H];
  return out;
}

const pcache = new WeakMap();
// a system left: its worlds' parameters let go (they hold each world's rivers and craters; a body still held by a "last world" holder kept them, docs/crash-memory/README.md)
onSystemLeft((from, to, scene, left) => { if (left && left !== scene) for (const b of left.bodies || []) pcache.delete(b); });
/** terrainParams kept with the body (made again when its drainage lands, the only thing that changes in it). */
export function terrainParamsOf(body) {
  const P = terrainPeek(body);
  const on = P && P.riv && (riversState(P) === 'ready' || riversState(P) === 'fading') ? 1 : 0;
  let c = pcache.get(body);
  if (c && c.rivOn === on && c.version === versionOf(body)) return c;
  c = terrainParams(body);
  if (c) c.version = versionOf(body);
  if (c) pcache.set(body, c);
  return c;
}
