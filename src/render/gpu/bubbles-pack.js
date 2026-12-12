// The galaxy map's faction bubbles for the graphics card (stage 1 of the map's GPU port): what the shader reads, packed
// from render/bubbles3d.js's buildScene (the same scene the processor ray casts: the same spheres, neighbor lists,
// walls and live set, binned to the screen's tiles). Pure, so Node can test every layout; gpu/bubbles-gl.js uploads it.
//
// Everything is a float texture TEXW texels wide (RGBA32F, or R32F for the index list; indices are whole numbers well
// under 2^24, so floats hold them exactly): a thing's texel k is at (k % TEXW, k / TEXW). The numbers are eye-relative
// (the scene's own), worked out in float64 here and cast once, so the card only sees small ones.
//   spheres  2 texels each: [mx, my, mz, r^2]  [faction, its neighbors' first index in idx, how many, 0]
//   walls    2 texels each: [nx, ny, nz, k] (the radical plane p . n = k, n from the first sphere to the second)
//            [first sphere, second sphere, pm (the lens's deepest power distance), 0]
//   idx      R32F: the neighbor lists, then the tiles' sphere lists, then their wall lists, end to end
//   tiles    RGBA32F, one texel per screen tile (row-major, gw x gh): [first sphere index in idx, count, first wall, count]
//   facs     RGBA32F, one texel per faction: [r, g, b (0..255), 0]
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
 * { n, nw, gw, gh, tile, spheres, walls, idx, tiles, facs } each texture { w, h, ch, data }.
 */
export function packScene(sc) {
  const n = sc.n, nw = sc.nw, gw = sc.gw, gh = sc.gh, nbN = sc.nb.length, sN = sc.sList.length, wN = sc.wList.length;
  const spheres = make(2 * n, 4), walls = make(2 * nw, 4), idx = make(nbN + sN + wN, 1), tiles = { w: gw, h: gh, ch: 4, data: new Float32Array(gw * gh * 4) };
  for (let i = 0; i < n; i++) {
    const a = 8 * i;
    spheres.data[a] = sc.mx[i]; spheres.data[a + 1] = sc.my[i]; spheres.data[a + 2] = sc.mz[i]; spheres.data[a + 3] = sc.rr2[i];
    spheres.data[a + 4] = sc.fi[i]; spheres.data[a + 5] = sc.nbS[i]; spheres.data[a + 6] = sc.nbS[i + 1] - sc.nbS[i];
  }
  for (let q = 0; q < nw; q++) {
    const a = 8 * q;
    walls.data[a] = sc.wnx[q]; walls.data[a + 1] = sc.wny[q]; walls.data[a + 2] = sc.wnz[q]; walls.data[a + 3] = sc.wk[q];
    walls.data[a + 4] = sc.wi[q]; walls.data[a + 5] = sc.wj[q]; walls.data[a + 6] = sc.wpm[q];
  }
  idx.data.set(sc.nb, 0); idx.data.set(sc.sList, nbN); idx.data.set(sc.wList, nbN + sN);
  for (let c = 0; c < gw * gh; c++) {
    tiles.data[4 * c] = nbN + sc.sStart[c]; tiles.data[4 * c + 1] = sc.sStart[c + 1] - sc.sStart[c];
    tiles.data[4 * c + 2] = nbN + sN + sc.wStart[c]; tiles.data[4 * c + 3] = sc.wStart[c + 1] - sc.wStart[c];
  }
  const nf = Math.max(1, sc.cols.length), facs = { w: nf, h: 1, ch: 4, data: new Float32Array(nf * 4) };
  sc.cols.forEach((c, k) => { facs.data.set([c[0], c[1], c[2], 0], 4 * k); });
  return { n, nw, gw, gh, tile: sc.cell, spheres, walls, idx, tiles, facs };
}

/** A texel k of a packed texture's data: its channels. */
export const texel = (tex, k) => Array.from(tex.data.subarray(k * tex.ch, k * tex.ch + tex.ch));

/** Sphere i as packed: { m: [x, y, z], rr, fi, nb: [neighbor indices] }. */
export function unpackSphere(P, i) {
  const a = texel(P.spheres, 2 * i), b = texel(P.spheres, 2 * i + 1), nb = [];
  for (let q = 0; q < b[2]; q++) nb.push(P.idx.data[b[1] + q]);
  return { m: [a[0], a[1], a[2]], rr: a[3], fi: b[0], nb };
}
/** Wall q as packed: { n: [x, y, z], k, i, j, pm }. */
export function unpackWall(P, q) {
  const a = texel(P.walls, 2 * q), b = texel(P.walls, 2 * q + 1);
  return { n: [a[0], a[1], a[2]], k: a[3], i: b[0], j: b[1], pm: b[2] };
}
/** Tile (tx, ty) as packed: { spheres: [indices], walls: [indices] }. */
export function unpackTile(P, tx, ty) {
  const t = texel(P.tiles, ty * P.gw + tx), s = [], w = [];
  for (let e = 0; e < t[1]; e++) s.push(P.idx.data[t[0] + e]);
  for (let e = 0; e < t[3]; e++) w.push(P.idx.data[t[2] + e]);
  return { spheres: s, walls: w };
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
    scale: [SCALE0, SCALE1],
  };
}
