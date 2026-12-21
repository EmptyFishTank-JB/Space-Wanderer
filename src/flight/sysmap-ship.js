// Your ship on the system map's 3D views: a small solid dart, lit like the worlds, pointing the way you are going. Pure:
// the heading, the dart's faces projected for a camera, and the picture of them.
import { v3 } from './world3d.js';

/** Slower than SPEED_LO (km/s) the dart points the way the ship faces; faster than SPEED_HI, the way it moves; between, a blend. */
export const SPEED_LO = 0.05, SPEED_HI = 0.6;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/**
 * The unit vector the dart points along, for a ship { f (its forward axis), v (its velocity, km/s, in the same frame; none:
 * at rest) }: the velocity when the ship moves (gravity drive too), its facing when it's nearly stopped or docked, a
 * smooth blend of the two between (by speed: SPEED_LO to SPEED_HI). Flying backward (the velocity opposite its facing)
 * takes the velocity: it points where the ship is going.
 */
export function shipHeading(ship) {
  const f = v3.norm(ship.f && v3.len(ship.f) > 0 ? ship.f : [1, 0, 0]), sp = ship.v ? v3.len(ship.v) : 0, w = smooth(SPEED_LO, SPEED_HI, sp);
  if (w <= 0) return f;
  const vn = v3.mul(ship.v, 1 / sp);
  if (w >= 1) return vn;
  const m = v3.add(v3.mul(f, 1 - w), v3.mul(vn, w));
  return v3.len(m) < 1e-3 ? vn : v3.norm(m);
}

// the dart in its own frame (x ahead, y right, z up): a tip, two swept wings, a notch at the tail, a ridge and a keel
const T = [1, 0, 0], L = [-0.75, -0.7, 0], R = [-0.75, 0.7, 0], N = [-0.35, 0, 0], U = [-0.5, 0, 0.32], D = [-0.5, 0, -0.32];
const TRIS = [[T, L, U], [T, U, R], [T, D, L], [T, R, D], [U, L, N], [U, N, R], [D, N, L], [D, R, N]];
const CENTER = [-0.2, 0, 0];
/**
 * The dart's faces for a camera cam { r, u, f } (the picture's right, up, ahead), heading h (unit, world), light (unit,
 * toward the star), size (px: the tip's distance from its middle): [{ pts: [[x, y] x 3] (px from the middle, y down), z
 * (depth, bigger is farther), k (shade 0..1) }] for the faces that face the camera, farthest first, and tip: [x, y] (px).
 */
export function dartFaces(h, cam, light, size) {
  const right = v3.norm(Math.abs(h[2]) > 0.999 ? v3.cross(h, [1, 0, 0]) : v3.cross(h, [0, 0, 1])), up = v3.cross(right, h);
  const w = (p) => v3.add(v3.add(v3.mul(h, p[0]), v3.mul(right, p[1])), v3.mul(up, p[2]));
  const scr = (q) => [v3.dot(q, cam.r) * size, -v3.dot(q, cam.u) * size];
  const out = [];
  for (const [a, b, c] of TRIS) {
    const A = w(a), B = w(b), C = w(c);
    let n = v3.norm(v3.cross(v3.sub(B, A), v3.sub(C, A)));
    if (v3.dot(n, v3.sub(v3.mul(v3.add(v3.add(A, B), C), 1 / 3), w(CENTER))) < 0) n = v3.mul(n, -1); // (out, away from the middle)
    if (v3.dot(n, cam.f) >= 0) continue; // (turned away)
    out.push({ pts: [scr(A), scr(B), scr(C)], z: v3.dot(v3.add(v3.add(A, B), C), cam.f) / 3, k: 0.45 + 0.55 * Math.max(0, v3.dot(n, light)) });
  }
  out.sort((p, q) => q.z - p.z);
  return { faces: out, tip: scr(w(T)) };
}

/** The dart on ctx at (x, y): in color col, size px, its edges a little lighter. */
export function drawDart(ctx, x, y, h, cam, light, size, col) {
  const { faces } = dartFaces(h, cam, light, Math.max(4, size));
  for (const F of faces) {
    const c = col.map((v) => Math.min(255, v * F.k));
    ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
    ctx.beginPath();
    ctx.moveTo(Math.round(x + F.pts[0][0]) + 0.5, Math.round(y + F.pts[0][1]) + 0.5);
    ctx.lineTo(Math.round(x + F.pts[1][0]) + 0.5, Math.round(y + F.pts[1][1]) + 0.5);
    ctx.lineTo(Math.round(x + F.pts[2][0]) + 0.5, Math.round(y + F.pts[2][1]) + 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(${Math.min(255, col[0] * F.k + 40)},${Math.min(255, col[1] * F.k + 40)},${Math.min(255, col[2] * F.k + 40)},0.6)`;
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
}
