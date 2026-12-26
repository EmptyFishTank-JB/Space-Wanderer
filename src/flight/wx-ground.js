// The ground under the weather (the card's clouds: gpu-cloud-wx-glsl.js wxGround). A world's cloud map has no heights on every world (Earth's has no climate data at all), so the heights are read from the
// ground itself, relief() (terrain-sample.js: the height that is flown over and stood on), at two levels:
//   the COARSE map, the whole world, GW x GH cells (hundreds of km): the far clouds' ground, the orography (lift and rain shadow), the stratus top's level over high ground;
//   the NEAR tile, N x N points STEP km apart round the eye, smoothed to several km, with a second height, the local FLOOR (the lowest ground about, smoothed: the pooled fog's).
// Each height is a function of a fixed lattice on the world, never of the eye's path, so the same place has the same clouds however it is reached (the near tile's edge blends into the coarse map).
// The near tile is made over several frames (a time budget) as the eye moves; the first is made at once. Pure but for the clock of the budget: Node tests it. Sent to the card as texels (gpu-sea-draw.js),
// never read back.
import { relief, atLatLon } from './world3d.js';
import { heightSmooth3, riversOf, hasV3 } from './terrain3.js';
import { versionOf, TERRAIN_V3 } from './terrain-version.js';

/**
 * The ground (km) a sample of spacing sM (m) reads: relief(), but on a world with rivers (terrain version 3 stage 5) the ground at that spacing, carrying the valleys it can show (rivers.js BAND_LO):
 * relief()'s finest triangles at a lone point make the river network's finest streams round it, tens of milliseconds a point (docs/terrain/stage5/README.md, Settling).
 */
function groundKm(body, n, sM) {
  if (versionOf(body) >= TERRAIN_V3 && hasV3(body) && riversOf(body)) return heightSmooth3(body, n, sM)[0];
  return relief(body, n);
}

/** The coarse map's size, the near tile's size and spacing (km), how far (cells) the tile's origin is snapped, and the budget a frame spends making the next tile (ms). */
export const WXG = { GW: 128, GH: 64, N: 96, STEP: 4, SNAP: 8, BUDGET: 1.5, FIRST: 120, MARGIN: 3, NEAR_ALT: 120 };

const coarse = new WeakMap();
const keyOf = (body) => `${body.terrainVersion || 1}:${body.flats ? body.flats.length : 0}`;
/** The coarse map (GW x GH x 4 floats, lon from 0 east, lat from the south pole, cell middles): height m, floor m (the same), 0, 0. Cached per body. */
export function coarseGround(body) {
  let c = coarse.get(body);
  if (c && c.key === keyOf(body)) return c.data;
  const { GW, GH } = WXG, data = new Float32Array(GW * GH * 4);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const h = body.relief ? groundKm(body, atLatLon(body, ((j + 0.5) / GH - 0.5) * Math.PI, ((i + 0.5) / GW) * 2 * Math.PI), 10000) * 1000 : 0, k = (j * GW + i) * 4;
    data[k] = h; data[k + 1] = h;
  }
  coarse.set(body, { key: keyOf(body), data });
  return data;
}

/** The near tile's lattice on a world: nLon cells round it, each d rad (both ways). */
export function latticeOf(body) { const nLon = Math.max(64, Math.round((2 * Math.PI * body.R) / WXG.STEP)); return { nLon, d: (2 * Math.PI) / nLon }; }
/** The tile's origin (lattice indexes i0 east, j0 north) round an eye at lat, lon (rad), snapped to WXG.SNAP. */
export function originOf(body, lat, lon) {
  const { d } = latticeOf(body), { N, SNAP } = WXG, snap = (x) => Math.round(x / SNAP) * SNAP;
  return { i0: snap(lon / d - N / 2), j0: snap(lat / d - N / 2) };
}

/** A tile being made: its raw samples over the lattice (with a margin), shared with the last tile where they overlap. */
function job(body, i0, j0, prior) {
  const { N, MARGIN } = WXG, M = N + 2 * MARGIN, { nLon, d } = latticeOf(body), raw = new Float32Array(M * M), done = new Uint8Array(M * M);
  if (prior) for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const oi = i + i0 - prior.i0, oj = j + j0 - prior.j0;
    if (oi >= 0 && oi < M && oj >= 0 && oj < M) { raw[j * M + i] = prior.raw[oj * M + oi]; done[j * M + i] = 1; }
  }
  return { body, i0, j0, nLon, d, raw, done, next: 0 };
}
/** Sample until the job is done or budget ms have gone (at least a row's worth). True when done. */
function work(J, budget, now) {
  const { N, MARGIN } = WXG, M = N + 2 * MARGIN, t0 = now();
  let n = 0;
  while (J.next < M * M) {
    const k = J.next++;
    if (J.done[k]) continue;
    const i = (k % M) - MARGIN + J.i0, j = ((k / M) | 0) - MARGIN + J.j0;
    const lat = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, j * J.d)), lon = i * J.d;
    J.raw[k] = J.body.relief ? groundKm(J.body, atLatLon(J.body, lat, lon), 1000) * 1000 : 0;
    J.done[k] = 1;
    if (++n % 64 === 0 && now() - t0 > budget) return false;
  }
  return true;
}
/** A finished job's texels (N x N x 4 floats): the height smoothed 1-2-1 both ways, the floor (the lowest within two cells, smoothed), 0, 0. */
export function smoothTile(raw) {
  const { N, MARGIN } = WXG, M = N + 2 * MARGIN, out = new Float32Array(N * N * 4), low = new Float32Array(M * M), W = [1, 2, 1];
  for (let j = 2; j < M - 2; j++) for (let i = 2; i < M - 2; i++) {
    let m = Infinity;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) m = Math.min(m, raw[(j + b) * M + i + a]);
    low[j * M + i] = m;
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let h = 0, f = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = (j + MARGIN + b) * M + i + MARGIN + a, w = W[a + 1] * W[b + 1]; h += raw[q] * w; f += low[q] * w; }
    const k = (j * N + i) * 4;
    out[k] = h / 16; out[k + 1] = f / 16;
  }
  return out;
}

/** The near tile of one drawer: update() each frame with the eye; tile() the finished one. */
export class NearGround {
  constructor() { this.tileNow = null; this.job = null; this.serial = 0; }
  /** lat, lon (rad) of the eye in the map's frame, its height over the sea (m). Returns the tile in force ({ i0, j0, nLon, data, serial, body }), or null (too high up). */
  update(body, lat, lon, altM, now = () => performance.now()) {
    const key = keyOf(body);
    if (this.tileNow && (this.tileNow.body !== body || this.tileNow.key !== key)) { this.tileNow = null; this.job = null; }
    if (altM > WXG.NEAR_ALT * 1000) return this.tileNow;
    const { N, SNAP } = WXG, T = this.tileNow, o = originOf(body, lat, lon), { nLon } = latticeOf(body);
    const off = (a, b) => { let d = a - b; d -= Math.round(d / nLon) * nLon; return d; };
    // (made again when the eye is a fifth of the tile off its middle)
    const far = !T || Math.abs(off(o.i0, T.i0)) > N / 5 + SNAP / 2 || Math.abs(o.j0 - T.j0) > N / 5 + SNAP / 2;
    if (far && (!this.job || Math.abs(off(o.i0, this.job.i0)) > N / 3 || Math.abs(o.j0 - this.job.j0) > N / 3 || this.job.body !== body)) {
      // (the i0 kept near the last one's, so the date line's seam copies the overlap too)
      const i0 = T ? T.i0 + off(o.i0, T.i0) : o.i0;
      this.job = job(body, i0, o.j0, T);
    }
    if (this.job && work(this.job, T ? WXG.BUDGET : WXG.FIRST, now)) {
      const J = this.job;
      this.tileNow = { body, key, i0: J.i0, j0: J.j0, nLon: J.nLon, raw: J.raw, data: smoothTile(J.raw), serial: ++this.serial };
      this.job = null;
    }
    return this.tileNow;
  }
}
