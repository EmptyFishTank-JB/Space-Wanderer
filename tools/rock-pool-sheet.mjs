// A contact sheet of the rock pool (src/flight/rock-pool.js) drawn in Node by a small flat-shaded raster: every shape of a world's pool, each LOD a row band (finest at the top), so the shapes and
// their LODs can be judged without a browser or Blender.  node tools/rock-pool-sheet.mjs [--type rocky|icy|earth_like] [--seed N] [--air] [--out docs/terrain/rocks/pool-sheet.png]
import fs from 'node:fs';
import path from 'node:path';
import { encodePng } from './png.mjs';
import { poolOf, shapeVerts, trisOf, LOD_N } from '../src/flight/rock-pool.js';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const pool = poolOf({ seed: +opt('--seed', 1234), b: { type: opt('--type', 'rocky') }, atmosphere: args.includes('--air') ? 'thin' : null });
const C = 64, cols = 16, rowsPer = Math.ceil(pool.shapes.length / cols), W = cols * C, H = rowsPer * C * LOD_N.length;
const data = new Uint8Array(W * H * 4), zb = new Float32Array(W * H).fill(-1e9);
for (let i = 0; i < W * H; i++) { data[i * 4] = 18; data[i * 4 + 1] = 20; data[i * 4 + 2] = 26; data[i * 4 + 3] = 255; }
const L = (() => { const v = [0.5, -0.4, 0.75], l = Math.hypot(...v); return v.map((x) => x / l); })();
// (a view from the south-east and a little above: x right, y up on the sheet)
const view = ([x, y, z]) => { const a = 0.6, ca = Math.cos(a), sa = Math.sin(a), X = x * ca - y * sa, Y = x * sa + y * ca, e = 0.45, ce = Math.cos(e), se = Math.sin(e); return [X, z * ce + Y * se, -Y * ce + z * se]; };
pool.shapes.forEach((S, i) => LOD_N.forEach((N, k) => {
  const V = shapeVerts(S, k), ox = (i % cols) * C + C / 2, oy = (k * rowsPer + Math.floor(i / cols)) * C + C / 2, sc = C * 0.36;
  const col = S.look === 'ice' ? [180, 200, 225] : i >= 64 ? [150, 128, 104] : [128, 120, 112];
  for (const [a, b, c] of trisOf(k)) {
    const P = [V[a], V[b], V[c]], u = P[1].map((x, j) => x - P[0][j]), w = P[2].map((x, j) => x - P[0][j]);
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const nl = Math.hypot(...n) || 1; n = n.map((x) => x / nl);
    const m = P.reduce((s, p) => s.map((x, j) => x + p[j] / 3), [0, 0, 0]); if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0) n = n.map((x) => -x);
    const vn = view(n); if (vn[2] < 0) continue;
    const lit = 0.25 + 0.75 * Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
    const Q = P.map(view).map(([x, y, z]) => [ox + x * sc, oy - y * sc, z]);
    const x0 = Math.max(0, Math.floor(Math.min(...Q.map((q) => q[0])))), x1 = Math.min(W - 1, Math.ceil(Math.max(...Q.map((q) => q[0])))), y0 = Math.max(0, Math.floor(Math.min(...Q.map((q) => q[1])))), y1 = Math.min(H - 1, Math.ceil(Math.max(...Q.map((q) => q[1]))));
    const d = (Q[1][0] - Q[0][0]) * (Q[2][1] - Q[0][1]) - (Q[2][0] - Q[0][0]) * (Q[1][1] - Q[0][1]); if (Math.abs(d) < 1e-9) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5, b1 = ((Q[1][0] - px) * (Q[2][1] - py) - (Q[2][0] - px) * (Q[1][1] - py)) / d, b2 = ((Q[2][0] - px) * (Q[0][1] - py) - (Q[0][0] - px) * (Q[2][1] - py)) / d, b3 = 1 - b1 - b2;
      if (b1 < 0 || b2 < 0 || b3 < 0) continue;
      const z = b1 * Q[0][2] + b2 * Q[1][2] + b3 * Q[2][2], o = y * W + x; if (z <= zb[o]) continue; zb[o] = z;
      for (let j = 0; j < 3; j++) data[o * 4 + j] = Math.min(255, col[j] * lit);
    }
  }
}));
const out = path.resolve(opt('--out', 'docs/terrain/rocks/pool-sheet.png'));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, encodePng({ w: W, h: H, data }));
console.log(`${pool.shapes.length} shapes (${pool.look}), ${LOD_N.length} LODs: ${out}`);
