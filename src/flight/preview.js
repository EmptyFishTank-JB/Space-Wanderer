// A mesh drawn into a small picture by the walk's software rasterizer: the
// shipyard's turning ship, and the system map's ports in their own view. A
// ship (in its own frame, m: x fore, y starboard, z up) is seen from a camera
// circling it a little above, lit from over the viewer's shoulder; any other
// mesh from a camera of the caller's, lit as it says. The background is left
// clear. Pure: no DOM; the picture is RGBA bytes, for the caller to put on a
// canvas.
import { Raster, pack } from '../walk/raster.js';
import { FOCAL_REF as FOCAL } from '../render/celestial.js'; // (the previews are drawn at the reference lens)

const v = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};
const rasters = new Map(), radii = new WeakMap();
/** How far its farthest point is from its middle (m): to frame it whatever its shape. */
function radiusOf(faces) {
  let r = radii.get(faces);
  if (r == null) { r = 1; for (const q of faces) for (const p of q.pts) r = Math.max(r, Math.hypot(p[0], p[1], p[2])); radii.set(faces, r); }
  return r;
}
/** A raster of a size (and focal length), kept. */
function rasterOf(w, h, focal = FOCAL) {
  const key = `${w}x${h}${focal === FOCAL ? '' : `:${focal}`}`;
  let R = rasters.get(key);
  if (!R) { R = new Raster(w, h, focal); rasters.set(key, R); }
  return R;
}
/** The faces into a raster begun from `eye`, lit from L: amb where the light doesn't reach, plus lit times its share. */
function drawFaces(R, faces, eye, L, amb, lit) {
  for (const q of faces) {
    const n = q.n;
    if (n && !q.noCull && v.dot(n, v.sub(eye, q.pts[0])) <= 0) continue; // its back, turned away
    if (q.tex && q.uv && q.kind === 'ext') {
      // a built hull (src/ships/): its own texels; a flat plate lit from whichever side the light is
      const ln = q.ln || n || [0, 0, 1], lam = n ? Math.max(0, v.dot(n, L)) : Math.abs(v.dot(ln, L));
      R.poly(q.pts, q.uv, { tex: q.tex, shade: (amb + lit * lam) * (q.sh || 1) });
      continue;
    }
    let c;
    if (q.kind === 'lamp') c = q.c;
    else if (q.kind === 'glass') c = [44, 70, 92];
    else { const lam = n ? Math.max(0, v.dot(n, L)) : 0.6; c = q.c.map((x) => x * (amb + lit * lam)); }
    R.poly(q.pts, null, { color: pack(c) });
  }
}

/**
 * faces: [{ pts, n (outward, optional), c (color), kind ('lamp' glows, 'glass' a dark blue) }]; yaw (rad) where the
 * camera stands round it (it's framed by its own farthest point). Returns w × h RGBA bytes (Uint8ClampedArray).
 */
export function previewShip(faces, w, h, yaw) {
  const R = rasterOf(w, h);
  const rb = radiusOf(faces), D = (rb * FOCAL) / (Math.min(w, h * 1.7) * 0.46), eye = [D * Math.cos(yaw), D * Math.sin(yaw), D * 0.34];
  const f = v.norm(v.sub([0, 0, 0], eye)), r = v.norm(v.cross([0, 0, 1], f)), u = v.cross(f, r); // (starboard to the right, looking along the bow)
  R.beginBasis(eye, f, r, u);
  const L = v.norm([-f[0] * 0.5 - r[0] * 0.45 + u[0] * 0.75, -f[1] * 0.5 - r[1] * 0.45 + u[1] * 0.75, -f[2] * 0.5 - r[2] * 0.45 + u[2] * 0.75]);
  drawFaces(R, faces, eye, L, 0.32, 0.8);
  return new Uint8ClampedArray(R.bytes);
}

/**
 * faces (as previewShip's) seen from a camera of the caller's, in the faces' own frame: { eye (m), f, r, u (unit:
 * ahead, the picture's right, its up), L (unit, toward the light), focal (px, else the walk's), amb (the shade where
 * the light doesn't reach, 0.32), lit (what the light adds at full, 0.8) }. Returns w × h RGBA bytes, the background
 * clear (alpha 0) wherever no face is.
 */
export function previewMesh(faces, w, h, cam) {
  // (one raster of its own, made afresh when the size or the focal length changes: a window dragged wider doesn't keep
  // one for every size it passed through)
  const focal = cam.focal || FOCAL;
  if (!meshR || meshR.w !== w || meshR.h !== h || meshR.focal !== focal) meshR = new Raster(w, h, focal);
  const R = meshR;
  R.beginBasis(cam.eye, cam.f, cam.r, cam.u);
  drawFaces(R, faces, cam.eye, cam.L || [0, 0, 1], cam.amb ?? 0.32, cam.lit ?? 0.8);
  return R.bytes; // (the raster's own: good till the next previewMesh)
}
let meshR = null;
