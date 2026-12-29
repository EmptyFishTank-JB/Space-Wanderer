// The galaxy map's faction bubbles, filled: where a faction's merged union closes round a pocket of empty space, or round a
// gap narrower than the closing size, that space becomes the faction's territory (no inner surface drawn), and a foreign
// faction's spheres inside it keep their own share, cut out by the same power diagram as everywhere else. Pure functions over
// typed arrays (no canvas, no card): the territory haze reads the result (render/haze.js hazeBlobs, on the card gpu/haze-gl.js); the glass
// bubbles that first drew it were removed (docs/DECISIONS.md, 2026-12-29).
//
// The closing size w (BUBBLE_CLOSE, ?bubbleclose=) is the width of what is shut: an opening, a tunnel or a gap narrower than w
// (the closing ball's radius rho is w / 2). The method, per faction and per cluster of its spheres that the closing could join
// (spheres within r1 + r2 + w of each other):
//   1. voxelize the cluster's box, cell h (0.3 ly; coarser, up to about 1 ly, for a very big cluster, so the grid stays under
//      MAX_VOXELS; a cluster past that is left alone): U, the union of the spheres; D, its dilation by rho (the spheres grown by
//      rho: exact, no voxel pass);
//   2. close: C = the voxels of D whose ball of radius rho lies wholly in D (a squared distance transform of what is not D), the
//      morphological closing of the union: what a ball of that size cannot get into from outside;
//   3. flood the empty space in from the box's border: over what is not C (the ball's reach), and over what is not U (the pure
//      voids). Space neither flood reaches is an enclosed pocket: sealed, or sealed once the tolerance shuts what leads out;
//   4. the territory gained, K: the pockets, the closed space that seals them (the part of C outside U within PLUG_REACH of a
//      pocket: the tunnel the tolerance shut), and the necks that bridge a gap (closed space that sees two separate unions of
//      the faction along the axes). The closing's fillets, the little rounded corners it would add in every crease between two
//      overlapping spheres, are not wanted (they would change every merged bubble): they are dropped, so a scene with no pocket
//      and no narrow gap is untouched. Slivers (K thinner than SLIVER_CELLS all through) and specks (under MIN_POCKET_LY3) go too;
//   5. K's signed distance (an exact transform; K grown one cell into the spheres it touches, so where K meets a sphere the
//      surface lies inside the sphere and is the sphere's to draw; and the spheres' own union's, to tell the two apart) is
//      kept in 8 bits over +-SDF_RANGE cells in an atlas and read trilinearly at ray time: the rays march K's surface; a
//      sphere's surface is hidden where K lies just outside it along the ray (the inner side of a pocket, the facing sides of a
//      bridged gap);
//   6. where foreign spheres lie in or touch K, each voxel of K belongs to the sphere with the smallest power distance
//      |x - c|^2 - r^2 among the cluster's spheres near it and those foreign spheres (the same power diagram as the lens walls);
//      the candidates are the spheres that own a voxel, and every pair of different factions that meets in K gets a wall on its
//      radical plane, drawn where that plane lies in K.
// Everything is worked out once per sphere set (and closing size): the map's FillCache keys it by fillSignature, and the work is
// a generator that the map steps a few milliseconds a frame.

export const BUBBLE_CLOSE = 1.2; // the closing size (ly): an opening, a tunnel or a gap between bubbles narrower than this is shut (the closing ball's radius is half of it: 0.6 ly); the default of the dev setting ?bubbleclose=
export const SDF_RANGE = 12; // the signed distance's 8 bits span +-SDF_RANGE cells (a ray may stride most of that at a step)
export const SOFT_VOXELS = 300000, MAX_VOXELS = 4000000; // the voxels a cluster's grid is held to (the cell grows to fit, up to H_FINE), and the most it may take (the cell grows to fit, up to H_MAX: a very big cluster)
export const H_MIN = 0.3, H_FINE = 0.8, H_MAX = 1.3; // the voxel cell (ly): the finest, the coarsest the soft cap may ask for, and the coarsest before a cluster is left alone
export const MAX_ATLAS = 2000; // the atlas's depth (slices) and the widest region (cells): what every card's 3D textures hold
export const MAX_ATLAS_VOX = 24e6; // and its texels (2 bytes each)
export const OWNER_REACH = 4; // a cluster sphere farther than this (ly) from a filled piece's box is not among the candidates that may own a part of it
export const MAX_REGIONS = 200; // the most filled pieces kept (the biggest by volume)
export const HIDE_CELLS = 0.5; // a sphere's surface is hidden where K lies within this many cells of it on the outside along the ray
export const REJECT_CELLS = 0.25; // a surface of K within this many cells of a sphere's surface (or inside it) is that sphere's, not K's
export const PLUG_REACH = 3; // how far (ly) from a pocket the space that seals it is filled: a tunnel shut by the tolerance, up to this deep
export const SLIVER_CELLS = 2; // K thinner than this many cells all through (against the open space) is dropped
export const MIN_PIECE_LY3 = 1.5; // a bridge or plug with no pocket, smaller than this (ly^3), is not worth a surface
export const MIN_POCKET_LY3 = 8; // a pocket smaller than this (ly^3: a void under about 2.5 ly across) is left as it is
export const WALL_DEPTH = 1.5; // the depth (ly) inside K at which a wall in K is at its dimmest (the removed glass bubbles' wallAlpha's wd = 1)

let closeLy = BUBBLE_CLOSE;
/** The closing size now in force (ly): openings and gaps narrower than this are shut. */
export const bubbleClose = () => closeLy;
/** Sets the closing size (ly; 0 or less switches the fill off). */
export function setBubbleClose(v) { closeLy = Number.isFinite(+v) ? Math.max(0, +v) : BUBBLE_CLOSE; }
/** The closing size an address's query asks for (?bubbleclose=1.2), or null. */
export function bubbleCloseFrom(search) {
  let v = null;
  try { v = new URLSearchParams(search || '').get('bubbleclose'); } catch { /* not a query */ }
  return v != null && v !== '' && Number.isFinite(+v) ? Math.max(0, Math.min(4, +v)) : null;
}

/** A signature of the sphere set and closing size (what the fill is cached by). */
export function fillSignature(spheres, close = closeLy) {
  let h = 0x811c9dc5 ^ Math.round(close * 1000);
  const mix = (v) => { h = Math.imul(h ^ (Math.round(v * 100) | 0), 0x01000193); h ^= h >>> 13; };
  for (const s of spheres) { mix(s.pos[0]); mix(s.pos[1]); mix(s.pos[2]); mix(s.r); mix(s.fi); }
  return `${spheres.length}:${(h >>> 0).toString(36)}:${close}`;
}

/** fillSignature(spheres, close) and fillSignature(spheres, 0) in one pass over the spheres (FillCache.request asks for both every frame). */
let SIGS = null; // (stage 5: the last stable set's signatures: galview.js bubbleSet hands the same array while the set stands)
export function fillSignatures(spheres, close = closeLy) {
  if (spheres.stable && SIGS && SIGS.a === spheres && SIGS.close === close) return SIGS.r;
  const r = fillSigs(spheres, close);
  if (spheres.stable) SIGS = { a: spheres, close, r };
  return r;
}
function fillSigs(spheres, close) {
  let h = 0x811c9dc5 ^ Math.round(close * 1000), g = 0x811c9dc5;
  // (no array made for each sphere's five numbers: a pan asks for a new set's signatures every frame, thousands of spheres)
  const mix = (v) => { const q = Math.round(v * 100) | 0; h = Math.imul(h ^ q, 0x01000193); h ^= h >>> 13; g = Math.imul(g ^ q, 0x01000193); g ^= g >>> 13; };
  for (const s of spheres) { const p = s.pos; mix(p[0]); mix(p[1]); mix(p[2]); mix(s.r); mix(s.fi); }
  return [`${spheres.length}:${(h >>> 0).toString(36)}:${close}`, `${spheres.length}:${(g >>> 0).toString(36)}:0`];
}

// ───────── the squared distance transform (Felzenszwalb & Huttenlocher), in place, as a generator: yields between lines ─────────
function* edt3(f, nx, ny, nz) {
  const m = Math.max(nx, ny, nz), v = new Int32Array(m), z = new Float64Array(m + 1), g = new Float64Array(m);
  const line = (n, base, stride) => {
    for (let i = 0; i < n; i++) g[i] = f[base + i * stride];
    let k = 0; v[0] = 0; z[0] = -1e30; z[1] = 1e30;
    for (let q = 1; q < n; q++) {
      let s = (g[q] + q * q - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = (g[q] + q * q - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = 1e30;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const d = q - v[k]; f[base + q * stride] = d * d + g[v[k]]; }
  };
  for (let kz = 0; kz < nz; kz++) { for (let j = 0; j < ny; j++) line(nx, (kz * ny + j) * nx, 1); yield; }
  for (let kz = 0; kz < nz; kz++) { for (let i = 0; i < nx; i++) line(ny, kz * ny * nx + i, nx); yield; }
  for (let j = 0; j < ny; j++) { for (let i = 0; i < nx; i++) line(nz, j * nx + i, nx * ny); if ((j & 1) === 1) yield; }
}

// ───────── the clusters ─────────
const find = (p, a) => { while (p[a] !== a) { p[a] = p[p[a]]; a = p[a]; } return a; };
const join = (p, a, b) => { a = find(p, a); b = find(p, b); if (a !== b) p[Math.max(a, b)] = Math.min(a, b); };
/** Each faction's clusters (spheres the closing could join) as lists of sphere indices, and each sphere's union (overlap) id. */
function clusters(spheres, rho) {
  const n = spheres.length, order = Array.from({ length: n }, (_, i) => i).sort((a, b) => spheres[a].pos[0] - spheres[b].pos[0]);
  const link = Array.from({ length: n }, (_, i) => i), over = Array.from({ length: n }, (_, i) => i);
  let rmax = 0; for (const s of spheres) rmax = Math.max(rmax, s.r);
  for (let a = 0; a < n; a++) {
    const i = order[a], si = spheres[i];
    for (let b = a + 1; b < n; b++) {
      const j = order[b], sj = spheres[j], dx = sj.pos[0] - si.pos[0];
      if (dx > si.r + rmax + 2 * rho) break;
      if (si.fi !== sj.fi) continue;
      const d = Math.hypot(dx, sj.pos[1] - si.pos[1], sj.pos[2] - si.pos[2]), rs = si.r + sj.r;
      if (d < rs + 2 * rho) join(link, i, j);
      if (d < rs) join(over, i, j);
    }
  }
  const groups = new Map();
  for (let i = 0; i < n; i++) { const k = find(link, i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
  return { groups: [...groups.values()].filter((g) => g.length >= 2), over: over.map((_, i) => find(over, i)) };
}

const N6 = (nx, nxy) => [1, -1, nx, -nx, nxy, -nxy];

/**
 * The filled territory of a sphere set: a generator (yield between slices of work; the return value is the fill). spheres:
 * [{ pos, r, fi }] (all of them: the clusters are over the whole set, not the view). Returns { sig, close, regions, atlas, stats }:
 *   regions[q] = { fi (the cluster's faction), o: [x, y, z] (the voxel (0,0,0)'s place, ly), h, n: [nx, ny, nz], zoff (its first slice in the
 *     atlas), lo, hi (K's box, ly), c, rad (a bounding sphere), list: [sphere indices in the box, the owners first], nCand
 *     (how many of them are candidates for owning a part of K: 0 when no foreign sphere is in K), pairs: [[i, j]] (spheres of
 *     different factions that meet in K, i < j), vox (K's voxels) }
 *   atlas = { nx, ny, nz, data: Uint8Array } two channels a texel: K's signed distance and the spheres' union's, stacked along z (nx, ny the largest; unused texels 255).
 */
export function* fillSteps(spheres, opts = {}) {
  const width = opts.close ?? closeLy, rho = width / 2, sig = fillSignature(spheres, width), regions = [], stats = { clusters: 0, skipped: 0, voxels: 0, pocketVoxels: 0, keptVoxels: 0, droppedVoxels: 0, ms: 0 };
  const out = { sig, close: width, regions, atlas: { nx: 1, ny: 1, nz: 1, data: new Uint8Array(2).fill(255) }, stats };
  if (!(width > 0) || spheres.length < 2) return out;
  const { groups, over } = clusters(spheres, rho);
  stats.clusters = groups.length;
  const maxVox = opts.maxVoxels || MAX_VOXELS, hMin = opts.hMin || H_MIN;
  for (const grp of groups) {
    // (a cluster of under four spheres all overlapping has neither a pocket nor a gap to bridge: nothing to work out)
    if (grp.length < 4 && new Set(grp.map((i) => over[i])).size < 2) { stats.trivial = (stats.trivial || 0) + 1; continue; }
    // the box and its cell
    const lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30];
    for (const i of grp) { const s = spheres[i]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], s.pos[k] - s.r); hi[k] = Math.max(hi[k], s.pos[k] + s.r); } }
    const ext = [0, 1, 2].map((k) => hi[k] - lo[k] + 2 * rho);
    let h = hMin;
    const count = () => ext.reduce((p, e) => p * (Math.floor(e / h) + 11), 1);
    while (count() > (opts.softVoxels || SOFT_VOXELS) && h < H_FINE) h *= 1.1; // (a cluster's grid: as fine as the soft cap allows down to H_FINE, then as the hard cap does up to H_MAX)
    while (count() > maxVox && h < H_MAX) h *= 1.1;
    const dims = ext.map((e) => Math.floor(e / h) + 11), N = dims[0] * dims[1] * dims[2]; // (5 free cells all round)
    if (N > maxVox * 1.05) { stats.skipped++; continue; }
    const [nx, ny, nz] = dims, nxy = nx * ny, o = [0, 1, 2].map((k) => lo[k] - rho - 5 * h);
    stats.voxels += N;
    // the union (labeled by its overlap group) and its dilation
    const U = new Uint8Array(N), D = new Uint8Array(N), L = new Uint16Array(N), ids = new Map();
    for (const i of grp) if (!ids.has(over[i])) ids.set(over[i], ids.size + 1);
    const box = (s, rr) => { const r0 = [0, 1, 2].map((k) => Math.max(0, Math.ceil((s.pos[k] - rr - o[k]) / h))), r1 = [0, 1, 2].map((k) => Math.min(dims[k] - 1, Math.floor((s.pos[k] + rr - o[k]) / h))); return [r0, r1]; };
    let nsp = 0;
    for (const i of grp) {
      if ((nsp++ & 3) === 3) yield;
      const s = spheres[i], lab = ids.get(over[i]);
      for (const [rr, mark] of [[s.r + rho, 0], [s.r, 1]]) {
        const [r0, r1] = box(s, rr), r2 = rr * rr;
        for (let kz = r0[2]; kz <= r1[2]; kz++) { const dz = o[2] + kz * h - s.pos[2]; for (let j = r0[1]; j <= r1[1]; j++) { const dy = o[1] + j * h - s.pos[1], b = (kz * ny + j) * nx; for (let q = r0[0]; q <= r1[0]; q++) { const dx = o[0] + q * h - s.pos[0]; if (dx * dx + dy * dy + dz * dz <= r2) { if (mark) { U[b + q] = 1; L[b + q] = lab; } else D[b + q] = 1; } } } }
      }
    }
    yield;
    // the closing: the voxels of D whose rho-ball is in D
    const F = new Float32Array(N);
    for (let q = 0; q < N; q++) { F[q] = D[q] ? 1e20 : 0; if ((q & 0x7ffff) === 0x7ffff) yield; }
    yield* edt3(F, nx, ny, nz);
    const r2c = (rho / h) * (rho / h), C = new Uint8Array(N);
    for (let q = 0; q < N; q++) { C[q] = D[q] && F[q] >= r2c * (1 - 1e-6) ? 1 : 0; if ((q & 0x7ffff) === 0x7ffff) yield; }
    yield;
    // the flood from the border over what is not C
    const reach = new Uint8Array(N), queue = new Int32Array(N), nb = N6(nx, nxy);
    let qh = 0, qt = 0;
    const seed = (q) => { if (!C[q] && !reach[q]) { reach[q] = 1; queue[qt++] = q; } };
    for (let kz = 0; kz < nz; kz++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (kz === 0 || kz === nz - 1 || j === 0 || j === ny - 1 || i === 0 || i === nx - 1) seed((kz * ny + j) * nx + i);
    while (qh < qt) {
      const q = queue[qh++], i = q % nx, j = ((q / nx) | 0) % ny, kz = (q / nxy) | 0;
      if (i > 0) seed(q - 1); if (i < nx - 1) seed(q + 1); if (j > 0) seed(q - nx); if (j < ny - 1) seed(q + nx); if (kz > 0) seed(q - nxy); if (kz < nz - 1) seed(q + nxy);
      if ((qh & 0xffff) === 0) yield;
    }
    yield;
    // the territory gained: the pocket, the plug that seals it (the closed space outside the union within PLUG_REACH of the
    // pocket), and the necks that bridge two separate unions (closed space that sees both along the axes, within the closing size)
    const keepK = new Uint8Array(N), depth = new Uint8Array(N), mb = Math.max(1, Math.ceil(2 * rho / h)), reachCells = Math.min(250, Math.ceil((opts.plugReach ?? PLUG_REACH) / h));
    let pocket = 0, kept = 0, closedOut = 0;
    // (a void the closing swallows whole, smaller than its ball, is a pocket too: the empty space the border cannot reach at all)
    const out = new Uint8Array(N); qh = 0; qt = 0;
    const seedU = (q) => { if (!U[q] && !out[q]) { out[q] = 1; queue[qt++] = q; } };
    for (let kz = 0; kz < nz; kz++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (kz === 0 || kz === nz - 1 || j === 0 || j === ny - 1 || i === 0 || i === nx - 1) seedU((kz * ny + j) * nx + i);
    while (qh < qt) {
      const q = queue[qh++], i = q % nx, j = ((q / nx) | 0) % ny, kz = (q / nxy) | 0;
      if (i > 0) seedU(q - 1); if (i < nx - 1) seedU(q + 1); if (j > 0) seedU(q - nx); if (j < ny - 1) seedU(q + nx); if (kz > 0) seedU(q - nxy); if (kz < nz - 1) seedU(q + nxy);
      if ((qh & 0xffff) === 0) yield;
    }
    qh = 0; qt = 0;
    for (let q = 0; q < N; q++) {
      if ((!C[q] && !reach[q]) || (!U[q] && !out[q])) { keepK[q] = 2; queue[qt++] = q; pocket++; }
      if (C[q] && !U[q]) closedOut++;
      if ((q & 0x7ffff) === 0x7ffff) yield;
    }
    stats.pocketVoxels += pocket;
    while (qh < qt) { // (the plug: 26-connected steps through C outside U, nearest first)
      const q = queue[qh++], dq = depth[q];
      if (dq >= reachCells) continue;
      const i = q % nx, j = ((q / nx) | 0) % ny, kz = (q / nxy) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = i + dx, y = j + dy, zz = kz + dz;
        if (x < 0 || x >= nx || y < 0 || y >= ny || zz < 0 || zz >= nz) continue;
        const w = (zz * ny + y) * nx + x;
        if (C[w] && !U[w] && !keepK[w]) { keepK[w] = 1; depth[w] = dq + 1; queue[qt++] = w; }
      }
      if ((qh & 0xffff) === 0) yield;
    }
    for (let q = 0; q < N; q++) { // (the necks)
      if (!C[q] || U[q] || keepK[q]) continue;
      const i = q % nx, j = ((q / nx) | 0) % ny, kz = (q / nxy) | 0;
      let seen1 = 0, two = false;
      for (let d = 0; d < 6 && !two; d++) {
        let x = i, y = j, zz = kz;
        for (let m = 1; m <= mb; m++) {
          if (d === 0) x++; else if (d === 1) x--; else if (d === 2) y++; else if (d === 3) y--; else if (d === 4) zz++; else zz--;
          if (x < 0 || x >= nx || y < 0 || y >= ny || zz < 0 || zz >= nz) break;
          const l = L[(zz * ny + y) * nx + x];
          if (l) { if (!seen1) seen1 = l; else if (l !== seen1) two = true; break; }
        }
      }
      if (two) keepK[q] = 1;
      if ((q & 0x7ffff) === 0x7ffff) yield;
    }
    for (let q = 0; q < N; q++) { if (keepK[q]) kept++; if ((q & 0x7ffff) === 0x7ffff) yield; }
    stats.keptVoxels += kept; stats.droppedVoxels += closedOut - (kept - pocket);
    yield;
    if (!kept) continue;
    // K's pieces (26-connected) each a region
    yield* regionsOf({ keepK, U, nx, ny, nz, h, o, spheres, grp, fi: spheres[grp[0]].fi, regions });
  }
  // the atlas
  const AX = Math.max(1, ...regions.map((r) => r.n[0])), AY = Math.max(1, ...regions.map((r) => r.n[1])), AZ = Math.max(1, regions.reduce((s, r) => s + r.n[2], 0));
  const data = new Uint8Array(AX * AY * AZ * 2).fill(255);
  let z0 = 0;
  for (const r of regions) {
    r.zoff = z0;
    for (let kz = 0; kz < r.n[2]; kz++) for (let j = 0; j < r.n[1]; j++) data.set(r.sdf.subarray(2 * (kz * r.n[1] + j) * r.n[0], 2 * (kz * r.n[1] + j + 1) * r.n[0]), 2 * ((z0 + kz) * AY + j) * AX);
    z0 += r.n[2];
    delete r.sdf;
  }
  out.atlas = { nx: AX, ny: AY, nz: AZ, data };
  return out;
}

/** The kept voxels' connected pieces, each with its signed distance, its spheres and its power diagram. */
function* regionsOf(c) {
  const { keepK, U, nx, ny, nz, h, o, spheres, grp, fi, regions } = c, nxy = nx * ny, N = nx * ny * nz, seen = new Uint8Array(N), queue = new Int32Array(N);
  const pieces = [];
  for (let s0 = 0; s0 < N; s0++) {
    if ((s0 & 0x7ffff) === 0x7ffff) yield;
    if (!keepK[s0] || seen[s0]) continue;
    let qh = 0, qt = 0; queue[qt++] = s0; seen[s0] = 1;
    const lo = [1e9, 1e9, 1e9], hi = [-1, -1, -1], vox = []; let seeds = 0;
    while (qh < qt) {
      const q = queue[qh++], i = q % nx, j = ((q / nx) | 0) % ny, kz = (q / nxy) | 0;
      vox.push(q); if (keepK[q] === 2) seeds++; lo[0] = Math.min(lo[0], i); hi[0] = Math.max(hi[0], i); lo[1] = Math.min(lo[1], j); hi[1] = Math.max(hi[1], j); lo[2] = Math.min(lo[2], kz); hi[2] = Math.max(hi[2], kz);
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = i + dx, y = j + dy, zz = kz + dz;
        if (x < 0 || x >= nx || y < 0 || y >= ny || zz < 0 || zz >= nz) continue;
        const w = (zz * ny + y) * nx + x; if (keepK[w] && !seen[w]) { seen[w] = 1; queue[qt++] = w; }
      }
    }
    const ly3 = vox.length * h * h * h; // (a pocket under MIN_POCKET_LY3, a void about a cell across, is not worked on: a cell cannot tell it from a hole in the sampling; a bridge or plug alone under MIN_PIECE_LY3 likewise)
    if (seeds ? seeds * h * h * h >= MIN_POCKET_LY3 : ly3 >= MIN_PIECE_LY3) pieces.push({ lo, hi, vox, seeds });
    if ((pieces.length & 7) === 0) yield;
  }
  pieces.sort((a, b) => b.vox.length - a.vox.length);
  for (const pc of pieces.slice(0, Math.max(0, MAX_REGIONS - regions.length))) {
    yield;
    const M = 3, ox = pc.lo[0] - M, oy = pc.lo[1] - M, oz = pc.lo[2] - M, mx = pc.hi[0] - pc.lo[0] + 1 + 2 * M, my = pc.hi[1] - pc.lo[1] + 1 + 2 * M, mz = pc.hi[2] - pc.lo[2] + 1 + 2 * M, n = mx * my * mz;
    const ax = Math.max(mx, ...regions.map((r) => r.n[0])), ay = Math.max(my, ...regions.map((r) => r.n[1])), az = regions.reduce((a, r) => a + r.n[2], 0) + mz;
    if (ax > MAX_ATLAS || ay > MAX_ATLAS || az > MAX_ATLAS || ax * ay * az > MAX_ATLAS_VOX) continue; // (past what the atlas holds)
    yield;
    const inK = new Uint8Array(n), A = new Float32Array(n), B = new Float32Array(n), seedK = new Uint8Array(n);
    for (const q of pc.vox) { const i = q % nx, j = ((q / nx) | 0) % ny, kz = (q / nxy) | 0, l = ((kz - oz) * my + (j - oy)) * mx + (i - ox); inK[l] = 1; if (keepK[q] === 2) seedK[l] = 1; }
    // the spheres' own union in the box (every faction's: the cluster's from the grid, the rest rasterized)
    const inU = new Uint8Array(n);
    for (let kz = 0; kz < mz; kz++) for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) inU[(kz * my + j) * mx + i] = U[((kz + oz) * ny + (j + oy)) * nx + (i + ox)];
    const org = [o[0] + ox * h, o[1] + oy * h, o[2] + oz * h], pad = (REJECT_CELLS + 1) * h, inBox = [], inGrp = new Set(grp);
    for (let i = 0; i < spheres.length; i++) {
      const sp = spheres[i]; let d2 = 0;
      for (let k = 0; k < 3; k++) { const v = sp.pos[k], a = org[k], b = org[k] + ([mx, my, mz][k] - 1) * h; const e = v < a ? a - v : v > b ? v - b : 0; d2 += e * e; }
      if (d2 < (sp.r + pad) * (sp.r + pad)) { inBox.push(i); if (inGrp.has(i)) continue; const r2 = sp.r * sp.r, dm = [mx, my, mz]; // (the others' voxels)
        const r0 = [0, 1, 2].map((k) => Math.max(0, Math.ceil((sp.pos[k] - sp.r - org[k]) / h))), r1 = [0, 1, 2].map((k) => Math.min(dm[k] - 1, Math.floor((sp.pos[k] + sp.r - org[k]) / h)));
        for (let kz = r0[2]; kz <= r1[2]; kz++) for (let j = r0[1]; j <= r1[1]; j++) for (let i2 = r0[0]; i2 <= r1[0]; i2++) { const dx = org[0] + i2 * h - sp.pos[0], dy = org[1] + j * h - sp.pos[1], dz = org[2] + kz * h - sp.pos[2]; if (dx * dx + dy * dy + dz * dz <= r2) inU[(kz * my + j) * mx + i2] = 1; }
      }
    }
    // the slivers go: K within SLIVER_CELLS of the open space on every side (a skin on a sphere's outside, thinner than a couple of cells) has no
    // surface of its own worth drawing (it would sit inside the sphere's skin); what stays is K within that distance of a voxel deeper than it
    // from the open space, so a bridge (thin, but wide, between spheres) and a pocket keep their whole extent
    for (let q = 0; q < n; q++) A[q] = !inU[q] && !inK[q] ? 0 : 1e20;
    yield* edt3(A, mx, my, mz);
    const t2 = SLIVER_CELLS * SLIVER_CELLS;
    for (let q = 0; q < n; q++) B[q] = inK[q] && A[q] >= t2 ? 0 : 1e20;
    yield* edt3(B, mx, my, mz);
    const vox = [];
    let seedsLeft = 0;
    for (let kz = 0; kz < mz; kz++) for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) {
      const l = (kz * my + j) * mx + i;
      if (inK[l] && B[l] <= t2) { vox.push(((kz + oz) * ny + (j + oy)) * nx + (i + ox)); if (seedK[l]) seedsLeft++; } else inK[l] = 0;
    }
    if (!vox.length || (seedsLeft ? seedsLeft * h * h * h < MIN_POCKET_LY3 : vox.length * h * h * h < MIN_PIECE_LY3)) continue;
    pc.vox = vox; pc.seeds = seedsLeft;
    // (K's field is K grown one cell into the spheres it touches: the surface that results where K meets a sphere lies inside the sphere, never
    // in a thin gap outside it, so it is the sphere's to draw and no layer is doubled or missing there)
    const kp = new Uint8Array(n);
    for (let kz = 0; kz < mz; kz++) for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) {
      const l = (kz * my + j) * mx + i;
      if (inK[l]) { kp[l] = 1; continue; }
      if (!inU[l]) continue;
      grow: for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = i + dx, y = j + dy, zz = kz + dz;
        if (x >= 0 && x < mx && y >= 0 && y < my && zz >= 0 && zz < mz && inK[(zz * my + y) * mx + x]) { kp[l] = 1; break grow; }
      }
    }
    for (let q = 0; q < n; q++) { A[q] = kp[q] ? 0 : 1e20; B[q] = kp[q] ? 1e20 : 0; }
    yield* edt3(A, mx, my, mz); // (A: the squared distance to K, for the outside)
    yield* edt3(B, mx, my, mz); // (B: to what is not K, for the inside)
    const sdf = new Uint8Array(2 * n), D = SDF_RANGE, enc = (d) => Math.round(255 * (0.5 + 0.5 * Math.max(-1, Math.min(1, d / D))));
    for (let q = 0; q < n; q++) sdf[2 * q] = enc(kp[q] ? -(Math.sqrt(B[q]) - 0.5) : Math.sqrt(A[q]) - 0.5); // (in cells; the surface half way between a voxel of K and one not)
    // (and the spheres' union's signed distance, the second channel)
    for (let q = 0; q < n; q++) { A[q] = inU[q] ? 0 : 1e20; B[q] = inU[q] ? 1e20 : 0; }
    yield* edt3(A, mx, my, mz); yield* edt3(B, mx, my, mz);
    for (let q = 0; q < n; q++) sdf[2 * q + 1] = enc(inU[q] ? -(Math.sqrt(B[q]) - 0.5) : Math.sqrt(A[q]) - 0.5);
    const R = { fi, o: [o[0] + ox * h, o[1] + oy * h, o[2] + oz * h], h, n: [mx, my, mz], zoff: 0, sdf, vox: pc.vox.length, pocket: pc.seeds, ly3: pc.vox.length * h * h * h };
    R.c = [(R.o[0] + R.o[0] + (mx - 1) * h) / 2, (R.o[1] + R.o[1] + (my - 1) * h) / 2, (R.o[2] + R.o[2] + (mz - 1) * h) / 2];
    R.rad = 0.5 * Math.hypot((mx - 1) * h, (my - 1) * h, (mz - 1) * h);
    // the foreign spheres that touch K, and the cells of the power diagram over K's voxels
    const own = new Set(grp), foreign = [];
    for (const i of inBox) {
      if (own.has(i) || spheres[i].fi === fi) continue;
      const s = spheres[i]; let touch = false;
      const r2 = (s.r + 0.5 * h) ** 2;
      yield;
      for (const q of pc.vox) { const x = o[0] + (q % nx) * h - s.pos[0], y = o[1] + (((q / nx) | 0) % ny) * h - s.pos[1], z = o[2] + ((q / nxy) | 0) * h - s.pos[2]; if (x * x + y * y + z * z <= r2) { touch = true; break; } }
      if (touch) foreign.push(i);
    }
    R.nCand = 0; R.pairs = []; R.list = []; R.rep = grp[0];
    if (foreign.length) {
      const nearGrp = grp.filter((i) => { const sp = spheres[i]; let d2 = 0; for (let k = 0; k < 3; k++) { const v = sp.pos[k], a = org[k], b = org[k] + ([mx, my, mz][k] - 1) * h; const e = v < a ? a - v : v > b ? v - b : 0; d2 += e * e; } return d2 < (sp.r + OWNER_REACH) ** 2; }); // (the cluster's spheres that could own a part of K: near it)
      const cand = [...nearGrp, ...foreign], cx = new Float64Array(cand.length), cy = new Float64Array(cand.length), cz = new Float64Array(cand.length), cr = new Float64Array(cand.length);
      cand.forEach((i, k) => { cx[k] = spheres[i].pos[0]; cy[k] = spheres[i].pos[1]; cz[k] = spheres[i].pos[2]; cr[k] = spheres[i].r * spheres[i].r; });
      const owner = new Int32Array(n).fill(-1), used = new Int32Array(cand.length);
      let vc = 0;
      for (const q of pc.vox) {
        if ((vc++ & 1023) === 1023) yield;
        const x = o[0] + (q % nx) * h, y = o[1] + (((q / nx) | 0) % ny) * h, z = o[2] + ((q / nxy) | 0) * h;
        let best = 0, bp = 1e30;
        for (let k = 0; k < cand.length; k++) { const p = (x - cx[k]) ** 2 + (y - cy[k]) ** 2 + (z - cz[k]) ** 2 - cr[k]; if (p < bp) { bp = p; best = k; } }
        owner[((((q / nxy) | 0) - oz) * my + (((q / nx) | 0) % ny - oy)) * mx + (q % nx - ox)] = best; used[best]++;
      }
      const pairs = new Set();
      for (let kz = 0; kz < mz; kz++) for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) {
        if (i === 0 && j === 0) yield;
        const q = (kz * my + j) * mx + i, a = owner[q]; if (a < 0) continue;
        for (const w of [i + 1 < mx ? q + 1 : -1, j + 1 < my ? q + mx : -1, kz + 1 < mz ? q + mx * my : -1]) {
          if (w < 0) continue; const b = owner[w];
          if (b >= 0 && b !== a) { const ia = cand[a], ib = cand[b]; if (spheres[ia].fi !== spheres[ib].fi) pairs.add(ia < ib ? `${ia},${ib}` : `${ib},${ia}`); }
        }
      }
      // (a faction's cells split among its own spheres are no walls; the candidates are those that own a voxel of K)
      const cands = cand.filter((_, k) => used[k] > 0);
      R.list = cands; R.nCand = cands.length;
      R.pairs = [...pairs].sort().map((s) => s.split(',').map(Number));
    }
    regions.push(R);
  }
}

/** All of it at once (the tests', the harness's, the still shots'): the fill of these spheres. */
export function computeFill(spheres, opts = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0, g = fillSteps(spheres, opts);
  let r; while (!(r = g.next()).done);
  r.value.stats.ms = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
  return r.value;
}

/**
 * The map's way: a job stepped a few milliseconds a frame. request(spheres) -> the fill of that sphere set when it is ready (and
 * the closing size still the one it was made for), else null (the job runs on: call it again next frame). One job at a
 * time; a different sphere set restarts it, the last finished fill is kept (by signature) so going back to a view costs nothing.
 */
/**
 * The fill's worker (bubblefill-worker.js), made once, where the browser has module workers: a FillCache with a frame's budget (not the eager
 * one) sends its jobs there and steps nothing on the main thread. setFillWorker(false) keeps the jobs on the main thread (the tests, Node).
 */
let fillWorkerOn = true, fillWorkerInst;
export function setFillWorker(on) { fillWorkerOn = !!on; fillWorkerInst = undefined; }
function fillWorker() {
  if (!fillWorkerOn) return null;
  if (fillWorkerInst !== undefined) return fillWorkerInst;
  fillWorkerInst = null;
  try {
    if (typeof Worker !== 'undefined') {
      fillWorkerInst = new Worker(new URL('./bubblefill-worker.js', import.meta.url), { type: 'module' });
      fillWorkerInst.onerror = () => { fillWorkerInst = null; fillWorkerOn = false; }; // (no worker after all, as where its module will not load (a page's scheme, Electron's app://, that serves no module worker): the jobs go back to the frames)
    }
  } catch { fillWorkerInst = null; }
  return fillWorkerInst;
}

const STALE_FRAMES = 15;
export class FillCache {
  /**
   * budgetMs: how long a request may work; settle: how many requests in a row must ask for the same sphere set before work starts (a moving view changes the
   * set all the time; none of that is worth starting a grid for; the closing size changing is not the set moving, so it starts at once). A budget past a
   * million ms works eagerly, at once. While a new set is waited for or worked out the last fill is still handed back (stale) when the closing size is
   * the same and 95% of the spheres are the same: a turning camera drops and adds a few stars at the view's edge all the time, and without this the
   * pockets and the bridged gaps would be gone for as long as the map moves and for seconds after.
   */
  constructor(budgetMs = 4, settle = 12) { this.budget = budgetMs; this.settle = settle; this.done = new Map(); this.job = null; this.sig = ''; this.active = false; this.seen = ''; this.stable = 0; this.spent = 0; this.last = null; this.stale = false; this.kSet = ''; this.kKeys = null; }
  /** The spheres as a set of numbers (what the stale fill's likeness is judged by). */
  static keys(spheres) { const k = new Set(); for (const s of spheres) k.add((Math.imul(Math.round(s.pos[0] * 100), 73856093) ^ Math.imul(Math.round(s.pos[1] * 100), 19349663) ^ Math.imul(Math.round(s.pos[2] * 100), 83492791) ^ Math.imul(Math.round(s.r * 100), 2654435761) ^ s.fi) | 0); return k; }
  /** The last fill, when it is near enough to this sphere set to be shown until the right one is in (else null). */
  staleFor(spheres, close) {
    const L = this.last;
    if (!L || L.close !== close) return null;
    // (the same last fill against a set of about the same size, judged lately: the same answer. A panning view changes its set every frame by a
    // few spheres, and the keys made and compared afresh each time cost a millisecond a frame; judged again every STALE_FRAMES frames)
    const M = this.staleMemo;
    if (M && M.L === L && (M.set === this.seen || (++M.age < STALE_FRAMES && Math.abs(spheres.length - M.n) <= 0.02 * M.n))) return M.res;
    // (the set's keys are made once while the set stands: a still map asks every frame, a turning one asks with the set it has)
    const k = this.kSet === this.seen && this.kSet !== '' ? this.kKeys : (this.kKeys = FillCache.keys(spheres), this.kSet = this.seen, this.kKeys); let same = 0;
    for (const v of k) if (L.keys.has(v)) same++;
    const res = same >= 0.95 * Math.max(k.size, L.keys.size) ? L.res : null;
    this.staleMemo = { set: this.seen, L, res, n: spheres.length, age: 0 };
    return res;
  }
  request(spheres, close = closeLy) {
    this.stale = false;
    const [sig, set] = fillSignatures(spheres, close); // (set: the sphere set alone; both in one pass)
    if (set !== this.seen) { this.seen = set; this.stable = 0; } else this.stable++; // (counted on a cache hit too: a closing size changed after the set has stood still starts at once)
    const hit = this.done.get(sig);
    if (hit) { this.active = false; if (!(this.last && this.last.res === hit && this.lastSet === set)) { this.last = { res: hit, keys: FillCache.keys(spheres), close }; this.lastSet = set; } return hit; } // (the keys made once while the set and its fill stand, not every frame)
    if (!(close > 0) || spheres.length < 2) { this.active = false; return null; }
    if (this.job && this.sig !== sig) { this.job.return(); this.job = null; this.spent = 0; } // (a different set: the old work is dropped)
    // the worker's way (stage 4): the job posted once the set has settled, the last fill shown till it comes back; one job out at a time
    const wk = this.budget < 1e6 && !this.job ? fillWorker() : null;
    if (wk) {
      if (this.posted && this.postedTo === wk) { this.active = true; return this.hold(spheres, close); } // (stage 5: a job posted to a worker since gone is not waited for)
      if (this.stable < this.settle) { this.active = false; return this.hold(spheres, close); }
      const id = (this.postId = (this.postId || 0) + 1), t0 = performance.now(), posOf = spheres.map((q) => q.pos); // (posOf: the places, the stars' own arrays, of the spheres the fill's indices name)
      this.posted = sig; this.postedTo = wk;
      const done = (e) => {
        if (!e.data || e.data.id !== id) return;
        wk.removeEventListener('message', done);
        this.posted = null;
        if (e.data.error || !e.data.res) { fillWorkerInst = null; fillWorkerOn = false; return; } // (stage 5: a worker that loaded but could not work it out: the jobs go back to the frames, not posted again and again)
        if (e.data.res) { const r = e.data.res; r.stats.ms = performance.now() - t0; r.posOf = posOf; if (this.done.size > 6) this.done.delete(this.done.keys().next().value); this.done.set(sig, r); }
      };
      wk.addEventListener('message', done);
      try { wk.postMessage({ id, close, spheres: spheres.map((q) => ({ pos: [q.pos[0], q.pos[1], q.pos[2]], r: q.r, fi: q.fi })) }); this.active = true; return this.hold(spheres, close); } catch { wk.removeEventListener('message', done); this.posted = null; fillWorkerInst = null; fillWorkerOn = false; } // (stage 5: a worker that will not take it: the frames' way, below)
    }
    if (!this.job) {
      if (this.stable < this.settle && this.budget < 1e6) { this.active = false; return this.hold(spheres, close); }
      this.job = fillSteps(spheres, { close }); this.sig = sig; this.spent = 0; this.jobPos = spheres.map((q) => q.pos);
    }
    this.active = true;
    const t0 = performance.now(), dl = t0 + this.budget;
    let r;
    do { r = this.job.next(); } while (!r.done && performance.now() < dl);
    this.spent += performance.now() - t0;
    if (r.done) {
      r.value.stats.ms = this.spent; this.spent = 0; r.value.posOf = this.jobPos;
      if (this.done.size > 6) this.done.delete(this.done.keys().next().value);
      this.done.set(sig, r.value); this.job = null; this.active = false;
      this.last = { res: r.value, keys: FillCache.keys(spheres), close };
      return r.value;
    }
    return this.hold(spheres, close);
  }
  /** What to show while no exact fill is ready: the last one when it is near enough (this.stale says so), else nothing. */
  hold(spheres, close) { const st = this.staleFor(spheres, close); this.stale = !!st; return st; }
}
