// The ground near the eye, as a mesh: nested square grids on a face of a cube
// wrapped round the world (each one twice as coarse as the one inside it, out
// to past the horizon), every vertex lifted by the world's relief, the same
// function the wheels and the landing gear stand on. The grids are fixed to
// the world's surface and step as the eye moves, so the hills don't swim, and
// each grid's rim is pinned to the coarser grid outside it, so there are no
// cracks. Pure: no DOM.
import { relief, standOf } from './world3d.js';

export const CELLS = 16; // cells along each side of each grid
const cache = new Map();

/** Which cube face a body-fixed direction lies on, and where on it. */
function faceOf(n) {
  const a = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])];
  const i = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2;
  const j = (i + 1) % 3, k = (i + 2) % 3, s = Math.sign(n[i]) || 1;
  return { i, j, k, s, u: n[j] / a[i], v: n[k] / a[i] };
}
function dirOn(F, u, v) {
  const d = [0, 0, 0];
  d[F.i] = F.s; d[F.j] = u; d[F.k] = v;
  const l = Math.hypot(d[0], d[1], d[2]);
  return [d[0] / l, d[1] / l, d[2] / l];
}

/** The finest grid's cell (km) for an altitude: a power of two, so it steps rather than slides. */
export function baseCell(altKm) {
  const g = Math.min(4, Math.max(0.003, altKm * 0.06));
  return 2 ** Math.round(Math.log2(g));
}

/**
 * The grids round a body-fixed direction nb, for an eye altKm above the ground.
 * Each: { level, n (vertices per side), pos: Float64Array (body-fixed km, xyz),
 * h: Float32Array (relief km), dir: Float64Array, hole: [i0, i1, j0, j1] | null, memo }.
 */
export function groundGrids(body, nb, altKm) {
  const F = faceOf(nb);
  const g0 = baseCell(altKm);
  // (a water world's ground is its sea, and the few islets on it: no hills past the horizon to see over it to)
  const hor = Math.sqrt(2 * body.R * (Math.max(0, altKm) + standOf(body) * 1.6 + 0.3)) * 1.15;
  const out = [];
  let prev = null;
  for (let L = 0; L < 18; L++) {
    const g = g0 * 2 ** L, step = g / body.R;
    if (step * CELLS / 2 > 0.9) break; // the grid would wrap too far round the cube
    const cu = Math.round(F.u / (2 * step)) * 2 * step, cv = Math.round(F.v / (2 * step)) * 2 * step;
    // (a body by its system too: p0 is a world's local name, the same in every system; and by its level ground's sites)
    const key = `${body.texSeed ?? ''}:${body.id}:${(body.flats || []).length}:${F.i}${F.s}:${g}:${cu.toFixed(9)}:${cv.toFixed(9)}`;
    let grid = cache.get(key);
    if (!grid) {
      grid = build(body, F, cu, cv, step, L);
      cache.set(key, grid);
      if (cache.size > 160) cache.delete(cache.keys().next().value);
    }
    const hole = prev ? (() => { const i0 = Math.round((prev.cu - cu) / step) + CELLS / 4, j0 = Math.round((prev.cv - cv) / step) + CELLS / 4; return [i0, i0 + CELLS / 2, j0, j0 + CELLS / 2]; })() : null;
    out.push({ ...grid, hole, g });
    prev = { cu, cv };
    if (g * CELLS / 2 >= hor) break;
  }
  // pin each grid's rim to the next one out: its in-between rim vertices onto the coarser edge
  for (let k = 0; k < out.length - 1; k++) out[k] = stitched(out[k]);
  return out;
}

function build(body, F, cu, cv, step, level) {
  const n = CELLS + 1, pos = new Float64Array(n * n * 3), h = new Float32Array(n * n), dir = new Float64Array(n * n * 3);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const d = dirOn(F, cu + (i - CELLS / 2) * step, cv + (j - CELLS / 2) * step);
    const hh = relief(body, d), r = body.R + hh, o = (j * n + i) * 3;
    pos[o] = d[0] * r; pos[o + 1] = d[1] * r; pos[o + 2] = d[2] * r;
    dir[o] = d[0]; dir[o + 1] = d[1]; dir[o + 2] = d[2];
    h[j * n + i] = hh;
  }
  return { level, n, pos, h, dir, cu, cv, memo: {} }; // (memo: what render.js ground() works out for a grid once, by how near the eye is: its sea and river vertices and its colors)
}

function stitched(grid) {
  const n = grid.n, pos = grid.pos.slice();
  const mid = (a, b, c) => { for (let q = 0; q < 3; q++) pos[a * 3 + q] = (grid.pos[b * 3 + q] + grid.pos[c * 3 + q]) / 2; };
  for (let i = 1; i < n - 1; i += 2) {
    mid(i, i - 1, i + 1); // the near edge
    mid((n - 1) * n + i, (n - 1) * n + i - 1, (n - 1) * n + i + 1); // the far edge
    mid(i * n, (i - 1) * n, (i + 1) * n); // the left
    mid(i * n + n - 1, (i - 1) * n + n - 1, (i + 1) * n + n - 1); // the right
  }
  return { ...grid, pos };
}
