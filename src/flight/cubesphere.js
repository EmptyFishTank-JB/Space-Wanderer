// The cube-sphere: the one mapping between a face's (u, v) and a body-fixed direction, and the scatter lattice on it (docs/terrain/contract.md). The unified terrain's patches (gpu-terrain.js) and its
// height pass (gpu-terrain-glsl.js: FN, FSx, FTx are these FACES) use the mapping; the rocks, stones and plants of terrain version 2 (scatter.js) stand on the lattice. Pure: no DOM, no imports.
// (terrain.js keeps its own copy of the same mapping for the plates' cube map: it must stay bit for bit, and the test holds the two equal.)

/** The cube's faces: the normal, then the axes of u and v. */
export const FACES = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]]];
/** Cells of a patch's edge (gpu-terrain.js's N: the lattice nests in the patches). */
export const PATCH_CELLS = 32;

/** The finest vertex spacing (m) a patch goes to: a float32 direction holds a world to about half a meter, so a finer grid would only show the number's own steps (the fragment shader's detail is finer than this). */
export const MIN_SPACING_M = 1;
/** The level count a world of radius Rm (m) goes to: the finest patch's spacing is not under MIN_SPACING_M. */
export const maxLevel = (Rm) => Math.max(1, Math.min(18, Math.floor(Math.log2((Rm * Math.PI) / 2 / PATCH_CELLS / MIN_SPACING_M))));
/** A patch's edge in meters (at the face's middle: the cells are smaller toward a corner) at a level. */
export const edgeM = (Rm, L) => (Rm * Math.PI) / 2 / 2 ** L;

/** The unit direction at a face's (u, v) in -1..1 (the tangent warp: the biggest cell is 1.41 times the smallest), into out. */
export function faceDir(f, u, v, out = [0, 0, 0]) {
  const [n, s, t] = FACES[f], a = Math.tan((u * Math.PI) / 4), c = Math.tan((v * Math.PI) / 4);
  const x = n[0] + s[0] * a + t[0] * c, y = n[1] + s[1] * a + t[1] * c, z = n[2] + s[2] * a + t[2] * c, l = Math.sqrt(x * x + y * y + z * z);
  out[0] = x / l; out[1] = y / l; out[2] = z / l;
  return out;
}
/** (u, v) of a direction on face f, even off the face (|u| or |v| over 1); null behind the face's plane. */
export function projectToFace(d, f) {
  const [n, s, t] = FACES[f], dn = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
  if (!(dn > 0.2)) return null;
  return { u: (Math.atan((d[0] * s[0] + d[1] * s[1] + d[2] * s[2]) / dn) * 4) / Math.PI, v: (Math.atan((d[0] * t[0] + d[1] * t[1] + d[2] * t[2]) / dn) * 4) / Math.PI };
}
/** The face, and (u, v) in -1..1 on it, of a unit direction (faceDir's inverse). */
export function dirToFace(d) {
  const ax = Math.abs(d[0]), ay = Math.abs(d[1]), az = Math.abs(d[2]);
  const f = ax >= ay && ax >= az ? (d[0] > 0 ? 0 : 1) : ay >= az ? (d[1] > 0 ? 2 : 3) : d[2] > 0 ? 4 : 5, p = projectToFace(d, f);
  return { f, u: p.u, v: p.v };
}

/** The level a layer's lattice is at on a world of radius Rm (m): the one whose cells at a face's middle are nearest cellM. */
export const latticeLevel = (Rm, cellM) => Math.max(0, Math.min(19, Math.round(Math.log2((Rm * Math.PI) / 2 / (PATCH_CELLS * cellM)))));
/** Cells along a face's edge at a level (a patch of level L <= level is a block of them: cellsOfPatch). */
export const cellsPerEdge = (level) => PATCH_CELLS * 2 ** level;
/** The size (m) of a cell at a face's middle. */
export const cellSizeM = (Rm, K) => (Rm * Math.PI) / 2 / K;
/** A cell's middle as (u, v). */
export const cellCenter = (K, i) => -1 + (2 * i + 1) / K;
/** A cell's area (m²): the tangent warp's area element at its middle. */
export function cellAreaM2(Rm, K, ix, iy) {
  const a = Math.tan((cellCenter(K, ix) * Math.PI) / 4), c = Math.tan((cellCenter(K, iy) * Math.PI) / 4);
  return ((Math.PI / 4) ** 2 * (1 + a * a) * (1 + c * c) / (1 + a * a + c * c) ** 1.5) * (2 / K) ** 2 * Rm * Rm;
}
/** The narrowest a cell gets, as a share of its size at a face's middle (skewed at a cube corner, squeezed at an edge's middle): what a reach in meters is turned into cells with. */
export const NARROWEST = 0.65;

/**
 * Visit (f, ix, iy) of every cell, on any face, whose inside could be within reachM of the direction d, once each. A cell belongs to the one face of its integer grid, so what stands in it is found once
 * from either side of an edge.
 */
export function cellsNear(d, Rm, K, reachM, visit) {
  const span = Math.ceil(reachM / (NARROWEST * cellSizeM(Rm, K)));
  for (let f = 0; f < 6; f++) {
    const p = projectToFace(d, f);
    if (!p) continue;
    const i = Math.floor(((p.u + 1) / 2) * K), j = Math.floor(((p.v + 1) / 2) * K);
    const i0 = Math.max(0, i - span), i1 = Math.min(K - 1, i + span), j0 = Math.max(0, j - span), j1 = Math.min(K - 1, j + span);
    for (let y = j0; y <= j1; y++) for (let x = i0; x <= i1; x++) visit(f, x, y);
  }
}
/** The block of lattice cells of one quadtree patch (face, level L <= the lattice's level, ix, iy): { x0, y0, n } (cells x0 .. x0 + n - 1 and the same in y); what stage 3 enumerates a patch's instances with. */
export function cellsOfPatch(level, L, ix, iy) {
  if (L > level) throw new Error(`a patch of level ${L} is finer than the lattice's ${level}`);
  const n = PATCH_CELLS * 2 ** (level - L);
  return { x0: ix * n, y0: iy * n, n };
}
