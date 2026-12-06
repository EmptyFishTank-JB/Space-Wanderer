// What the fauna's shapes share: the frame count of their animations (a wingbeat, a grip, a pulse), a cache of
// built meshes, and helpers for closed solids. A shape is a list of faces { pts (m: x forward, y starboard, z up),
// n (outward; null for a two-sided sheet), c (color), kind ('ext', or 'lamp' to glow), tag ('glow' pulsing slowly,
// 'sparkle' flashing now and then: render.js), fine (small detail, drawn only near) }. Pure: no DOM.
import { v3 } from '../world3d.js';

export { v3 };
export const FLAP_FRAMES = 24;
/** Built meshes, by kind and frame. */
export const meshCache = new Map();
/** A frame number brought into 0..FLAP_FRAMES-1. */
export const wrapFrame = (frame) => ((Math.round(frame) % FLAP_FRAMES) + FLAP_FRAMES) % FLAP_FRAMES;
/** A closed solid's faces, outward: each face's normal turned away from the solid's middle C. */
export function faceOut(out, pts, C, c, kind = 'ext', extra = {}) {
  const n = v3.norm(v3.cross(v3.sub(pts[1], pts[0]), v3.sub(pts[2], pts[0]))), mid = pts.reduce((s, p) => v3.add(s, v3.mul(p, 1 / pts.length)), [0, 0, 0]);
  out.push({ pts, n: v3.dot(n, v3.sub(mid, C)) >= 0 ? n : v3.mul(n, -1), c, kind, ...extra });
}
/** A tapered tube along x from x0 to x1 (radii ry, rz at each end), k sides: [rings] for its faces. */
export function ringAt(x, ry, rz, k, zc = 0) { return Array.from({ length: k }, (_, i) => { const a = (i / k) * Math.PI * 2; return [x, Math.cos(a) * ry, zc + Math.sin(a) * rz]; }); }

