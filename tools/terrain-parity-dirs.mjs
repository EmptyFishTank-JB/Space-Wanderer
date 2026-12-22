// The body-fixed directions the terrain's parity is checked at (tests/terrain-parity.test.mjs, tools/terrain-gpu-check.mjs): each cube face, its edges and corners, the world's poles, the date line
// (longitude 180 degrees) and round every settlement's flat. Seeded, so both read the same points.
import { atLatLon, v3 } from '../src/flight/world3d.js';
import { faceDir } from '../src/flight/cubesphere.js';

/** About 14 x perKind directions, and 9 for each flat. */
export function parityDirs(body, perKind = 40, seed = 5) {
  let s = seed; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296), sym = () => r() * 2 - 1;
  const out = [];
  for (let f = 0; f < 6; f++) for (let i = 0; i < perKind; i++) out.push(faceDir(f, sym(), sym()));
  for (let i = 0; i < perKind * 2; i++) { const f = Math.floor(r() * 6), side = r() < 0.5 ? -1 : 1, off = sym() * 1e-5, t = sym(); out.push(i % 2 ? faceDir(f, side + off, t) : faceDir(f, t, side + off)); } // (edges, either side of them)
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) for (const k of [0, 1e-6]) out.push(v3.norm([x + k, y - k, z])); // (corners)
  const [, , ax] = body.basis;
  for (let i = 0; i < perKind; i++) { const p = i % 2 ? 1 : -1, e = i < 2 ? 0 : 1e-3; out.push(v3.norm([ax[0] * p + sym() * e, ax[1] * p + sym() * e, ax[2] * p + sym() * e])); } // (the poles)
  for (let i = 0; i < perKind * 2; i++) out.push(atLatLon(body, sym() * 1.5, (i % 2 ? 1 : -1) * (Math.PI - (i < 4 ? 0 : r() * 2e-4)))); // (the date line, both sides)
  for (const fl of body.flats || []) {
    const t1 = v3.norm(v3.cross(fl.n, Math.abs(fl.n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), t2 = v3.cross(fl.n, t1);
    out.push(fl.n);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.2831853, d = (fl.r * [0.4, 1.3, 1.8, 2.5][i % 4]) / body.R; out.push(v3.norm(v3.add(fl.n, v3.add(v3.mul(t1, Math.cos(a) * d), v3.mul(t2, Math.sin(a) * d))))); }
  }
  return out;
}
