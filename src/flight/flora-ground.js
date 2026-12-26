// The ground as the card draws it under the near grass (docs/flora/README.md, "Grass on the drawn ground"). The near ground's rings (ground.js) are coarser than the 4 m samples the
// grass's patches are made from, and their vertices slide toward the next ring's (the seamless look's geomorph), so on rough ground a blade rooted on its own samples stood under the
// mesh. Here the two finest rings' vertex heights, as drawn this frame, go to the card, and each blade's root is put on the triangle under it (GRASS_VS does groundAt's sums).
// Pure: no card. Not for the unified terrain (?terrain=unified), which has no rings: the grass stands on its own samples there.
import { STAT_TEXELS } from './gpu-ground.js';
import { GRASS_RINGS, CELLS, RING_N } from './gpu-flora-glsl.js';

/** Floats of uniforms a ring. */
export const RING_UNI = 16;
export { GRASS_RINGS, RING_N };

/** A ring's static offsets (kept on S): each vertex's sink (the shore's water side, m, body-fixed) and its geomorph's rise (hTD - hD, m; zero where the look is not the crisp one), from the triangle table's texels. */
function ringStatic(S) {
  if (S.grassStatic) return S.grassStatic;
  const N = RING_N * RING_N, sink = new Float64Array(N * 3), rise = new Float64Array(N), T = S.T, idx = S.idx;
  for (let t = 0; t < idx.length / 3; t++) for (let k = 0; k < 3; k++) {
    const v = idx[t * 3 + k];
    for (let z = 0; z < 3; z++) if (S.disp[t * 9 + k * 3 + z]) sink[v * 3 + z] = S.disp[t * 9 + k * 3 + z];
    if (!S.skip[t]) rise[v] = T[(t * STAT_TEXELS + 12) * 4 + k] - T[(t * STAT_TEXELS + 7) * 4 + k];
  }
  return (S.grassStatic = { sink, rise });
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * slots: planGround's ([{ g, S, vx }], finest first); morph: the block's SH.MORPH vec4s (the eye's place in each ring's cells, its height in cells), or null where the look does not morph.
 * Into out ({ uni: Float32Array(GRASS_RINGS * RING_UNI), h: Float32Array(GRASS_RINGS * RING_N * RING_N) }, made if not given). A ring's uniforms: its middle as drawn (eye-relative m) and 1 (in
 * use), the two dual edges (dot with a point from the middle: cells), its up. Its heights: each vertex's over the middle's level plane (m).
 */
export function grassGround(body, slots, morph, out = null) {
  const G = out || { uni: new Float32Array(GRASS_RINGS * RING_UNI), h: new Float32Array(GRASS_RINGS * RING_N * RING_N) };
  G.uni.fill(0);
  const mid = (CELLS / 2) * RING_N + CELLS / 2;
  for (let k = 0; k < GRASS_RINGS && k < slots.length; k++) {
    const { g, S, vx } = slots[k], st = ringStatic(S), d = g.dir, N = RING_N * RING_N, P = new Float64Array(N * 3);
    for (let v = 0; v < N; v++) {
      let lift = 0;
      if (morph) {
        const i = v % RING_N, j = (v / RING_N) | 0, mx = morph[k * 4], my = morph[k * 4 + 1], mz = morph[k * 4 + 2];
        let w = smooth(4.5, 7, Math.max(Math.abs(i - CELLS / 2 - mx), Math.abs(j - CELLS / 2 - my)));
        if (mz >= 0) w = Math.max(w, smooth(11.8, 23.6, mz));
        lift = st.rise[v] * w;
      }
      for (let z = 0; z < 3; z++) P[v * 3 + z] = vx[v * 3 + z] + st.sink[v * 3 + z] + d[v * 3 + z] * lift;
    }
    const up = [d[mid * 3], d[mid * 3 + 1], d[mid * 3 + 2]], Rm = (body.R + g.h[mid]) * 1000;
    const edge = (a, b) => { const e = [0, 1, 2].map((z) => ((d[b * 3 + z] - d[a * 3 + z]) * Rm) / CELLS), u = e[0] * up[0] + e[1] * up[1] + e[2] * up[2]; return e.map((x, z) => x - up[z] * u); };
    const eu = edge((CELLS / 2) * RING_N, (CELLS / 2) * RING_N + CELLS), ev = edge(CELLS / 2, CELLS * RING_N + CELLS / 2);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cu = cross(ev, up), cv = cross(up, eu), det = dot(eu, cu);
    if (!det) continue;
    const O = [P[mid * 3], P[mid * 3 + 1], P[mid * 3 + 2]], o = k * RING_UNI;
    G.uni.set([...O, 1, cu[0] / det, cu[1] / det, cu[2] / det, 0, cv[0] / det, cv[1] / det, cv[2] / det, 0, ...up, 0], o);
    for (let v = 0; v < N; v++) G.h[k * N + v] = (P[v * 3] - O[0]) * up[0] + (P[v * 3 + 1] - O[1]) * up[1] + (P[v * 3 + 2] - O[2]) * up[2];
  }
  return G;
}

/** The point p (eye-relative m) moved along the finest ring's up onto the drawn ground there, or null where no ring holds it (the shader's own sums, GRASS_VS). */
export function groundAt(G, p) {
  for (let k = 0; k < GRASS_RINGS; k++) {
    const U = G.uni, o = k * RING_UNI;
    if (!U[o + 3]) continue;
    const q = [p[0] - U[o], p[1] - U[o + 1], p[2] - U[o + 2]], dot = (a) => q[0] * U[o + a] + q[1] * U[o + a + 1] + q[2] * U[o + a + 2];
    const x = dot(4) + CELLS / 2, y = dot(8) + CELLS / 2;
    if (!(x >= 0 && y >= 0 && x <= CELLS && y <= CELLS)) continue;
    const i = Math.min(CELLS - 1, Math.floor(x)), j = Math.min(CELLS - 1, Math.floor(y)), fx = x - i, fy = y - j, at = (a, b) => G.h[k * RING_N * RING_N + b * RING_N + a];
    const a = at(i, j), c = at(i + 1, j + 1);
    const h = fx >= fy ? a + (at(i + 1, j) - a) * fx + (c - at(i + 1, j)) * fy : a + (c - at(i, j + 1)) * fx + (at(i, j + 1) - a) * fy;
    const lift = h - dot(12);
    return [p[0] + U[o + 12] * lift, p[1] + U[o + 13] * lift, p[2] + U[o + 14] * lift];
  }
  return null;
}
