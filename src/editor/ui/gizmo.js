// The gizmos drawn over a view: move arrows, rotate rings and scale handles along the three axes of the chosen space
// (world, the object's own, or the camera's), a constant size on screen, colored by axis (X red, Y green, Z blue); and
// the math of dragging them: how far along an axis the mouse has gone, how far round a ring, how much a handle has
// been pulled. Pure: no DOM.
import { add, sub, scale, dot, cross, norm, len } from '../vec.js';
import { project, metersPerPixel } from './camera.js';

export const GIZMO_PX = 92;
export const AXIS_NAMES = ['x', 'y', 'z'];
export const AXIS_COLORS = { x: '#ff6f5e', y: '#86e690', z: '#6fa9ff' };
const RING_STEPS = 64;

/**
 * The handles of a gizmo at `origin` along `axes` (three unit vectors, X Y Z of the space) for the tool ('move',
 * 'rotate' or 'scale'), in a w × h picture of basis B: [{ id, kind, axis, pts (screen polyline), at (its grab point on
 * screen), world }]. An axis seen end on (shorter than a few pixels) gets no arrow; its ring is a circle then.
 */
export function handles(B, w, h, origin, axes, tool) {
  const o = project(B, origin, w, h);
  if (!o) return [];
  const mpp = metersPerPixel(B, origin), out = [];
  if (tool === 'move' || tool === 'scale') {
    const L = GIZMO_PX * mpp;
    axes.forEach((a, k) => {
      const p = project(B, add(origin, scale(a, L)), w, h);
      if (!p || Math.hypot(p.x - o.x, p.y - o.y) < 12) return;
      out.push({ id: AXIS_NAMES[k], kind: tool === 'move' ? 'arrow' : 'stretch', axis: k, pts: [[o.x, o.y], [p.x, p.y]], at: [p.x, p.y], dir: a });
    });
    out.push({ id: tool === 'move' ? 'free' : 'uniform', kind: tool === 'move' ? 'free' : 'uniform', axis: -1, pts: [[o.x, o.y]], at: [o.x, o.y] });
  } else if (tool === 'rotate') {
    const R = GIZMO_PX * 0.82 * mpp;
    axes.forEach((a, k) => {
      const b1 = norm(perp(a)), b2 = cross(a, b1), pts = [], world = [];
      for (let i = 0; i <= RING_STEPS; i++) {
        const t = (2 * Math.PI * i) / RING_STEPS, P = add(origin, add(scale(b1, R * Math.cos(t)), scale(b2, R * Math.sin(t))));
        const s = project(B, P, w, h);
        if (!s) return;
        pts.push([s.x, s.y]); world.push(P);
      }
      out.push({ id: AXIS_NAMES[k], kind: 'ring', axis: k, pts, world, at: pts[0], dir: a, radius: R });
    });
  }
  return out;
}
const perp = (a) => (Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]));

/** Distance from a point to a segment on screen. */
export function segDist(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
  return Math.hypot(px - (a[0] + dx * t), py - (a[1] + dy * t));
}
/** The handle under the mouse (within `tol` pixels), the nearest, or null; a ring also tells which of its points. */
export function hitHandle(list, x, y, tol = 9) {
  let best = null;
  for (const hd of list) {
    let d = Infinity, at = 0;
    if (hd.kind === 'free' || hd.kind === 'uniform') d = Math.max(0, Math.max(Math.abs(x - hd.at[0]), Math.abs(y - hd.at[1])) - 6);
    else if (hd.kind === 'ring') {
      for (let i = 0; i + 1 < hd.pts.length; i++) { const e = segDist(x, y, hd.pts[i], hd.pts[i + 1]); if (e < d) { d = e; at = i; } }
    } else {
      // (an axis is grabbed from a little way out: its first pixels are the middle handle's)
      const a = hd.pts[0], b = hd.pts[1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = Math.min(0.5, 14 / l);
      d = segDist(x, y, [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], b);
      d = Math.min(d, Math.max(0, Math.hypot(x - hd.at[0], y - hd.at[1]) - 6));
    }
    if (d <= tol && (!best || d < best.d)) best = { handle: hd, d, at };
  }
  return best && { ...best.handle, ringAt: best.at };
}

/** The parameter along a line (point o, unit direction a) nearest a ray; null when they're parallel. */
export function axisParam(o, a, r) {
  const w0 = sub(o, r.origin), b = dot(a, r.dir), d = dot(a, w0), e = dot(r.dir, w0), den = 1 - b * b;
  if (den < 1e-6) return null;
  return (b * e - d) / den;
}
/** Where a ray meets a plane (point o, normal n), or null. */
export function planeHit(o, n, r) {
  const den = dot(n, r.dir);
  if (Math.abs(den) < 1e-9) return null;
  const t = dot(n, sub(o, r.origin)) / den;
  return t > 0 ? add(r.origin, scale(r.dir, t)) : null;
}
/**
 * A ring's drag set up: from the point grabbed (its index on the ring), the way a positive turn moves it on screen,
 * so the mouse's travel along that way is the angle (one ring radius of travel a radian). { tangent: [tx, ty] unit,
 * radiusPx }.
 */
export function ringDrag(B, w, h, hd, index, origin) {
  const P = hd.world[Math.max(0, Math.min(hd.world.length - 1, index))];
  const t3 = norm(cross(hd.dir, sub(P, origin))), s0 = project(B, P, w, h), s1 = project(B, add(P, scale(t3, hd.radius * 0.05)), w, h);
  const o = project(B, origin, w, h), p = project(B, P, w, h);
  let tx = s1 && s0 ? s1.x - s0.x : 0, ty = s1 && s0 ? s1.y - s0.y : 0;
  const l = Math.hypot(tx, ty);
  // seen face on, a point on the ring moves along it; edge on, a pull across the ring still turns it
  if (l < 1e-6) { tx = 0; ty = -1; } else { tx /= l; ty /= l; }
  const radiusPx = Math.max(24, o && p ? Math.hypot(p.x - o.x, p.y - o.y) : GIZMO_PX * 0.82);
  return { tangent: [tx, ty], radiusPx };
}
/** The angle (degrees) a ring drag has turned, from the mouse's travel (dx, dy) since the grab. */
export const ringAngle = (drag, dx, dy) => ((dx * drag.tangent[0] + dy * drag.tangent[1]) / drag.radiusPx) * (180 / Math.PI);

/** A scale handle's factor from the mouse's travel along it (its length on screen doubling at one handle's length). */
export function stretchFactor(hd, dx, dy) {
  if (hd.kind === 'uniform') return Math.max(0.01, 1 + (dx - dy) / GIZMO_PX);
  const v = [hd.pts[1][0] - hd.pts[0][0], hd.pts[1][1] - hd.pts[0][1]], l = Math.hypot(v[0], v[1]) || 1;
  return Math.max(0.01, 1 + (dx * v[0] + dy * v[1]) / (l * l));
}
/** Unit vectors, checked: any that has no length is replaced by the world axis. */
export const cleanAxes = (axes) => axes.map((a, k) => (len(a) > 1e-9 ? norm(a) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]][k]));
