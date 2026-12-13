// The galaxy map's faction bubbles for the graphics card (stage 1 of the map's GPU port): what the shader reads, packed
// from render/bubbles3d.js's buildScene (the same scene the processor ray casts: the same spheres, neighbor lists,
// walls and live set, binned to the screen's tiles). Pure, so Node can test every layout; gpu/bubbles-gl.js uploads it.
//
// Everything is a float texture TEXW texels wide (RGBA32F, or R32F for the index list; indices are whole numbers well
// under 2^24, so floats hold them exactly): a thing's texel k is at (k % TEXW, k / TEXW). The numbers are eye-relative
// (the scene's own), worked out in float64 here and cast once, so the card only sees small ones.
//   spheres  2 texels each: [mx, my, mz, r^2]  [faction, its neighbors' first index in idx, how many, its smooth group (-1: none)]
//   walls    2 texels each: [nx, ny, nz, k] (the radical plane p . n = k, n from the first sphere to the second)
//            [first sphere, second sphere, pm (the lens's deepest power distance), region + 1 (0: a lens wall; else a wall inside that region's K) plus
//            a quarter of enc (which side is an enclosed faction cut out by this wall: 1 the first sphere, 2 the second, 0 neither)]
//   idx      R32F: the neighbor lists, then the tiles' sphere lists, then their wall lists, end to end
//   tiles    RGBA32F, one texel per screen tile (row-major, gw x gh): [first sphere index in idx, count, first wall, count]
//   shade    only in the 'shade' smooth mode (bubbles3d.js shadeCos2): n more texels at the spheres' end (texel 2n + i): [first index in idx of sphere i's blended
//            neighbors (the same-faction spheres within the blend), how many, 0, 0]; their list is at the idx's very end
//   facs     RGBA32F, one texel per faction: [r, g, b (0..255), 0]
// Filled territory (render/bubblefill.js; empty and all-zero when the scene has none in view):
//   regions  4 texels each: [ox, oy, oz (the field's first texel, eye-relative), h (the cell)]  [nx, ny, nz, z offset in the atlas]
//            [first candidate in idx, how many (0: the faction's own), the owner a cell without candidates has (a sphere), 0]  [0 0 0 0]
//   rtiles   RGBA32F, one texel per screen tile like tiles: [first region index in idx, count, first blended sphere in idx, count]
//            (the blended spheres: those of a smooth group, marched as a field, bubbles3d.js; none with k = 0)
//   atlas    the signed distances (RG8: K's and the spheres' union's, 8 bits over +-SDF_RANGE cells) of every region, stacked along z:
//            uploaded once per fill (it keys on atlas.key), the rest each picture
//   a wall's second texel: [first sphere, second sphere, pm, region + 1 (0: a lens wall; else a wall inside that region's K) + enc / 4]
import { BUBBLE_STEPS, VOL } from '../bubbletex.js';
import { SCALE0, SCALE1, DRIFT, CLOUD_OFF1 } from '../bubbles3d.js';

export const TEXW = 1024; // every texture's width (texels)
export const TILE = 8; // the screen tile (px) the lists are binned to: finer than the processor's 12, the card is not slowed by a long list
export const MAX_LAYERS = 16; // hits composited per pixel, front to back (the processor keeps 64): 8 leaves a dense view's deep stacks short (67% of Sol's pixels within 8 levels), 16 matches 99.9%
export const GPU_MAX = 6000; // the nearest this many spheres go to the card (the processor's cap is 500)
export { BUBBLE_STEPS };

const rowsFor = (texels) => Math.max(1, Math.ceil(texels / TEXW));
/** A TEXW-wide float texture's backing array for `texels` texels of `ch` channels (rows enough, zero padded). */
const make = (texels, ch) => ({ w: TEXW, h: rowsFor(texels), ch, data: new Float32Array(TEXW * rowsFor(texels) * ch) });

/**
 * The scene (bubbles3d.js buildScene's, binned with opts.cell = TILE) as the card's textures:
 * { n, nw, nr, gw, gh, tile, spheres, walls, idx, tiles, facs, regions, rtiles, atlas } each texture { w, h, ch, data }.
 */
export function packScene(sc) {
  const n = sc.n, shade = !!sc.shade, sbN = shade ? sc.snb.length : 0, nw = sc.nw, gw = sc.gw, gh = sc.gh, nbN = sc.nb.length, sN = sc.sList.length, wN = sc.wList.length, nr = sc.nr, cN = sc.rcL.length, rN = sc.rList.length, gN = sc.gList ? sc.gList.length : 0;
  const spheres = make((shade ? 3 : 2) * n, 4), walls = make(2 * nw, 4), idx = make(nbN + sN + wN + cN + rN + gN + sbN, 1), tiles = { w: gw, h: gh, ch: 4, data: new Float32Array(gw * gh * 4) };
  const regions = make(4 * nr, 4), rtiles = { w: gw, h: gh, ch: 4, data: new Float32Array(gw * gh * 4) };
  for (let i = 0; i < n; i++) {
    const a = 8 * i;
    spheres.data[a] = sc.mx[i]; spheres.data[a + 1] = sc.my[i]; spheres.data[a + 2] = sc.mz[i]; spheres.data[a + 3] = sc.rr2[i];
    spheres.data[a + 4] = sc.fi[i]; spheres.data[a + 5] = sc.nbS[i]; spheres.data[a + 6] = sc.nbS[i + 1] - sc.nbS[i]; spheres.data[a + 7] = sc.grp[i];
  }
  if (shade) { // (the blended neighbors' lists, at the idx's end, and where each sphere's is)
    const base = nbN + sN + wN + cN + rN + gN;
    idx.data.set(sc.snb, base);
    for (let i = 0; i < n; i++) { const a = 8 * n + 4 * i; spheres.data[a] = base + sc.snbS[i]; spheres.data[a + 1] = sc.snbS[i + 1] - sc.snbS[i]; }
  }
  for (let q = 0; q < nw; q++) {
    const a = 8 * q;
    walls.data[a] = sc.wnx[q]; walls.data[a + 1] = sc.wny[q]; walls.data[a + 2] = sc.wnz[q]; walls.data[a + 3] = sc.wk[q];
    walls.data[a + 4] = sc.wi[q]; walls.data[a + 5] = sc.wj[q]; walls.data[a + 6] = sc.wpm[q]; walls.data[a + 7] = sc.wreg[q] + sc.wenc[q] / 4;
  }
  for (let r = 0; r < nr; r++) {
    const a = 16 * r;
    regions.data[a] = sc.rox[r]; regions.data[a + 1] = sc.roy[r]; regions.data[a + 2] = sc.roz[r]; regions.data[a + 3] = sc.rh[r];
    regions.data[a + 4] = sc.rnx[r]; regions.data[a + 5] = sc.rny[r]; regions.data[a + 6] = sc.rnz[r]; regions.data[a + 7] = sc.rzoff[r];
    regions.data[a + 8] = nbN + sN + wN + sc.rcS[r]; regions.data[a + 9] = sc.rcS[r + 1] - sc.rcS[r]; regions.data[a + 10] = sc.rrep[r];
  }
  idx.data.set(sc.nb, 0); idx.data.set(sc.sList, nbN); idx.data.set(sc.wList, nbN + sN); idx.data.set(sc.rcL, nbN + sN + wN); idx.data.set(sc.rList, nbN + sN + wN + cN);
  if (gN) idx.data.set(sc.gList, nbN + sN + wN + cN + rN);
  for (let c = 0; c < gw * gh; c++) {
    tiles.data[4 * c] = nbN + sc.sStart[c]; tiles.data[4 * c + 1] = sc.sStart[c + 1] - sc.sStart[c];
    tiles.data[4 * c + 2] = nbN + sN + sc.wStart[c]; tiles.data[4 * c + 3] = sc.wStart[c + 1] - sc.wStart[c];
    rtiles.data[4 * c] = nbN + sN + wN + cN + sc.rStart[c]; rtiles.data[4 * c + 1] = sc.rStart[c + 1] - sc.rStart[c];
    if (gN) { rtiles.data[4 * c + 2] = nbN + sN + wN + cN + rN + sc.gStart[c]; rtiles.data[4 * c + 3] = sc.gStart[c + 1] - sc.gStart[c]; }
  }
  const nf = Math.max(1, sc.cols.length), facs = { w: nf, h: 1, ch: 4, data: new Float32Array(nf * 4) };
  sc.cols.forEach((c, k) => { facs.data.set([c[0], c[1], c[2], 0], 4 * k); });
  const at = sc.nr && sc.atlas ? sc.atlas : null;
  return { n, shade, nw, nr, gw, gh, k: sc.kS || 0, reach: sc.reach || 0, tile: sc.cell, spheres, walls, idx, tiles, facs, regions, rtiles, atlas: at ? { key: sc.fill.sig, nx: at.nx, ny: at.ny, nz: at.nz, data: at.data } : null };
}

/** A texel k of a packed texture's data: its channels. */
export const texel = (tex, k) => Array.from(tex.data.subarray(k * tex.ch, k * tex.ch + tex.ch));

/** Sphere i as packed: { m: [x, y, z], rr, fi, nb: [neighbor indices], grp (its smooth group, -1 for none) }. */
export function unpackSphere(P, i) {
  const a = texel(P.spheres, 2 * i), b = texel(P.spheres, 2 * i + 1), nb = [];
  for (let q = 0; q < b[2]; q++) nb.push(P.idx.data[b[1] + q]);
  return { m: [a[0], a[1], a[2]], rr: a[3], fi: b[0], nb, grp: b[3] };
}
/** Wall q as packed: { n: [x, y, z], k, i, j, pm, reg (0 for a lens wall, else the region + 1 it lies in), enc (the enclosed faction's side: 0, 1 or 2) }. */
export function unpackWall(P, q) {
  const a = texel(P.walls, 2 * q), b = texel(P.walls, 2 * q + 1);
  return { n: [a[0], a[1], a[2]], k: a[3], i: b[0], j: b[1], pm: b[2], reg: Math.floor(b[3]), enc: Math.round((b[3] - Math.floor(b[3])) * 4) };
}
/** Tile (tx, ty) as packed: { spheres: [indices], walls: [indices] }. */
export function unpackTile(P, tx, ty) {
  const t = texel(P.tiles, ty * P.gw + tx), s = [], w = [];
  for (let e = 0; e < t[1]; e++) s.push(P.idx.data[t[0] + e]);
  for (let e = 0; e < t[3]; e++) w.push(P.idx.data[t[2] + e]);
  return { spheres: s, walls: w };
}

/** Region r as packed: { o: [x, y, z], h, n: [nx, ny, nz], zoff, cands: [sphere indices], rep }. */
export function unpackRegion(P, r) {
  const a = texel(P.regions, 4 * r), b = texel(P.regions, 4 * r + 1), c = texel(P.regions, 4 * r + 2), cands = [];
  for (let q = 0; q < c[1]; q++) cands.push(P.idx.data[c[0] + q]);
  return { o: [a[0], a[1], a[2]], h: a[3], n: [b[0], b[1], b[2]], zoff: b[3], cands, rep: c[2] };
}
/** Sphere i's blended neighbors as packed in the 'shade' mode: [sphere indices] (empty when the scene was not packed for it). */
export function unpackShadeNeighbors(P, i) {
  if (!P.shade) return [];
  const t = texel(P.spheres, 2 * P.n + i), out = [];
  for (let q = 0; q < t[1]; q++) out.push(P.idx.data[t[0] + q]);
  return out;
}
/** Tile (tx, ty)'s blended spheres as packed: [sphere indices]. */
export function unpackBlendTile(P, tx, ty) {
  const t = texel(P.rtiles, ty * P.gw + tx), out = [];
  for (let e = 0; e < t[3]; e++) out.push(P.idx.data[t[2] + e]);
  return out;
}
/** Tile (tx, ty)'s regions as packed: [region indices]. */
export function unpackRegionTile(P, tx, ty) {
  const t = texel(P.rtiles, ty * P.gw + tx), out = [];
  for (let e = 0; e < t[1]; e++) out.push(P.idx.data[t[0] + e]);
  return out;
}

/**
 * The per-frame numbers the shader takes as uniforms, from the scene's camera and the time t (seconds), in float64
 * here: the camera's axes, the screen (middle, focal length), the window's origin, and the cloud volume's coordinates
 * at the eye (the two layers' voxel offsets, wrapped to the volume's 32 voxels so the card never sees a big number).
 */
export function frameUniforms(sc, t) {
  const { cam, view, size } = sc, { C, f, r, u } = cam, VOLN = VOL;
  const wrap = (v) => ((v % VOLN) + VOLN) % VOLN;
  return {
    f: [...f], r: [...r], u: [...u], c: [cam.cx, cam.cy], foc: cam.foc, view: [view.x0, view.y0, view.x1, view.y1], size: [size.w, size.h],
    cl0: [0, 1, 2].map((k) => wrap(C[k] * SCALE0 + t * DRIFT[0][k])),
    cl1: [0, 1, 2].map((k) => wrap(C[k] * SCALE1 + CLOUD_OFF1[k] + t * DRIFT[1][k])),
    scale: [SCALE0, SCALE1], k: sc.kS || 0, reach: sc.reach || 0,
  };
}
