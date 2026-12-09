// The editor's views: a perspective camera orbiting a point, and three fixed views (top, front, side) drawn as near
// to flat as the game's own rasterizer allows (the eye far off, the focal length long to match), so one projection
// serves every view, its picking and its gizmos. A view's basis follows the game's rasterizer (src/walk/raster.js):
// f ahead, r to the picture's right, u up it, u = r × f: the design's frame is right-handed, as a CAD program's (+X
// east, which is fore; +Y north, to port; +Z up), so seen from above east is to the right and north up, and from
// astern starboard is on the right. Sizes on screen are in the picture's own
// pixels for a picture `h` tall; the focal length is the game's (its 1.25 rad across 320 pixels, so 180 tall), scaled
// to the height. Pure: no DOM.
import { add, sub, scale, dot, cross, norm, len } from '../vec.js';

export const FOV = 1.25;
export const GAME_W = 320, GAME_H = 180;
/** The game's focal length for its 320×180 picture (src/render/celestial.js FOCAL). */
export const GAME_FOCAL = GAME_W / 2 / Math.tan(FOV / 2);
/** How far off the flat views' eye stands (m): far enough that they look flat, near enough for the depth buffer. */
export const FLAT_EYE = 4000;

export const VIEW_KINDS = ['persp', 'top', 'front', 'side'];
export const VIEW_NAMES = { persp: 'Perspective', top: 'Top', front: 'Front', side: 'Side' };
/** The flat views' fixed bases (u = r × f): top with east to the right and north up, front seen from ahead, side seen from starboard (the south). */
export const FLAT = {
  top: { f: [0, 0, -1], r: [1, 0, 0], u: [0, 1, 0] },
  front: { f: [-1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] },
  side: { f: [0, 1, 0], r: [1, 0, 0], u: [0, 0, 1] },
};
/** Which world axis a flat view looks along (its grid lies across it). */
export const FLAT_NORMAL = { top: 2, front: 0, side: 1 };

/** A new camera for a view: the perspective one from astern, to starboard and above; the flat ones 12 m across. */
export function makeCamera(kind) {
  if (kind === 'persp') return { kind, target: [0, 0, 0], yaw: Math.PI + 0.65, pitch: 0.42, dist: 9 };
  if (!FLAT[kind]) throw new Error(`no view called ${kind}`);
  return { kind, target: [0, 0, 0], span: 12 };
}

/** The focal length (px) for a picture `h` pixels tall. */
export const focalFor = (h) => (GAME_FOCAL * h) / GAME_H;

/**
 * A camera's eye and basis for a picture `h` tall: { eye, f, r, u, focal, flat }. The perspective eye orbits its target
 * (yaw about Z from +X, pitch up); a flat view's eye stands FLAT_EYE back along its fixed direction.
 */
export function basis(cam, h) {
  if (cam.kind === 'persp') {
    const cp = Math.cos(cam.pitch), back = [cp * Math.cos(cam.yaw), cp * Math.sin(cam.yaw), Math.sin(cam.pitch)];
    const eye = add(cam.target, scale(back, cam.dist)), f = scale(back, -1);
    let r = [f[1], -f[0], 0];
    const rl = Math.hypot(r[0], r[1]);
    r = rl > 1e-9 ? [r[0] / rl, r[1] / rl, 0] : [0, 1, 0];
    return { eye, f, r, u: cross(r, f), focal: focalFor(h), flat: false };
  }
  const B = FLAT[cam.kind];
  return { eye: sub(cam.target, scale(B.f, FLAT_EYE)), f: [...B.f], r: [...B.r], u: [...B.u], focal: (h / cam.span) * FLAT_EYE, flat: true, base: FLAT_EYE };
}

/** A point in view space: [right, up, ahead]. */
export function toView(B, p) {
  const d = sub(p, B.eye);
  return [dot(d, B.r), dot(d, B.u), dot(d, B.f)];
}
/** Where a point lands in a w × h picture: { x, y, z (ahead) } or null behind the eye. */
export function project(B, p, w, h) {
  const v = toView(B, p);
  if (v[2] < 0.05) return null;
  return { x: w / 2 + (B.focal * v[0]) / v[2], y: h / 2 - (B.focal * v[1]) / v[2], z: v[2] };
}
/** The ray through a pixel: { origin, dir (unit) }. */
export function ray(B, x, y, w, h) {
  const dx = (x - w / 2) / B.focal, dy = (y - h / 2) / B.focal;
  return { origin: [...B.eye], dir: norm(add(B.f, sub(scale(B.r, dx), scale(B.u, dy)))) };
}
/** How many meters one pixel spans at a point (for sizes kept constant on screen). */
export function metersPerPixel(B, p) {
  const z = Math.max(0.05, dot(sub(p, B.eye), B.f));
  return z / B.focal;
}
/** The camera's own axes for the editor's camera space: right and up (its z is right × up, the way it looks). */
export const cameraSpace = (B) => ({ right: [...B.r], up: [...B.u] });

/**
 * The perspective camera turned by a drag of dx, dy pixels, as if the drag took hold of what's in front of you: a drag
 * right turns its near side right, a drag down tips its near side down (so you see more of its top).
 */
export function orbit(cam, dx, dy) {
  if (cam.kind !== 'persp') return;
  cam.yaw -= dx * 0.008;
  cam.pitch = Math.max(-1.55, Math.min(1.55, cam.pitch + dy * 0.008));
}
/** Any camera slid across the view by a drag of dx, dy pixels (the point under the mouse staying under it). */
export function pan(cam, dx, dy, h) {
  const B = basis(cam, h), k = cam.kind === 'persp' ? cam.dist / B.focal : cam.span / h;
  cam.target = add(cam.target, add(scale(B.r, -dx * k), scale(B.u, dy * k)));
}
/**
 * Zoomed by a factor (under 1 nearer): the perspective camera toward its target; a flat view about the pixel (x, y),
 * so the point under the mouse stays under it.
 */
export function zoom(cam, factor, x = null, y = null, w = 0, h = 1) {
  if (cam.kind === 'persp') { cam.dist = Math.max(0.2, Math.min(5000, cam.dist * factor)); return; }
  const k0 = cam.span / h, span = Math.max(0.05, Math.min(20000, cam.span * factor)), k1 = span / h;
  if (x !== null) {
    const B = FLAT[cam.kind], ox = x - w / 2, oy = y - h / 2;
    cam.target = add(cam.target, add(scale(B.r, ox * (k0 - k1)), scale(B.u, -oy * (k0 - k1))));
  }
  cam.span = span;
}
/** A camera aimed at bounds ({ min, max }) so they fill about two thirds of a w × h view. */
export function frame(cam, bounds, w, h) {
  const ok = bounds && bounds.min.every(Number.isFinite) && bounds.max.every(Number.isFinite);
  const c = ok ? bounds.min.map((v, k) => (v + bounds.max[k]) / 2) : [0, 0, 0];
  const r = Math.max(0.5, ok ? len(sub(bounds.max, bounds.min)) / 2 : 2);
  cam.target = c;
  if (cam.kind === 'persp') {
    const tanHalf = Math.min(w / 2, h / 2) / focalFor(h);
    cam.dist = Math.max(0.5, (r / tanHalf) * 1.25);
    return;
  }
  // a flat view: what the bounds span across it and up it (a long hull seen end on fills the front view too)
  const F = FLAT[cam.kind], size = ok ? sub(bounds.max, bounds.min) : [4, 4, 4];
  const across = Math.abs(F.r[0]) * size[0] + Math.abs(F.r[1]) * size[1] + Math.abs(F.r[2]) * size[2];
  const up = Math.abs(F.u[0]) * size[0] + Math.abs(F.u[1]) * size[1] + Math.abs(F.u[2]) * size[2];
  cam.span = Math.max(0.5, 1.4 * Math.max(up, (across * h) / Math.max(1, w)));
}
