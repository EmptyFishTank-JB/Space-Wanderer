// Water reflections of what stands over the water (card only; docs/water-reflect/README.md): the sea, a living world's lakes (sea-level basins the sea draws), Nyxar's
// lakes and Kelvaris's leads mirror the ships, the stations, the shore and its rocks, not only the sky and the star's glitter. This works out a frame's numbers; pure, tested
// in Node (tests/water-reflect.test.mjs). The view is drawn by water-reflect-view.js, the water's side of it is water-reflect-glsl.js.
//
// THE METHOD. Near water (the eye under PLANAR_H over it) a planar reflection: the scene drawn a second time, from the eye mirrored under the water's plane (the plane
// tangent to the water's sphere under the eye), at a fraction of the picture's size, the ground and the models only (the sky, its clouds, the star's glint stay the water's
// own terms, which know its roughness); whatever is under the plane is clipped away (src/render/gpu/clip-plane.js). Drawn with the mirrored axes (a left-handed set: no pass
// culls faces), its picture lines up with the main view's pixel for pixel: the water at pixel (x, y) shows the reflected view's pixel (x, y), moved by the waves' tilt there.
// Higher up, or with the planar view off, a screen-space reflection of what the frame holds when the water is drawn (the ground, the world's ball, the mountains on a far
// coast): the ray off the mean water marched across the picture's depth. One RGBA texture carries the result (rgb: the reflected scene in the frame's own encoding; alpha:
// the sky's share, 1 where nothing is reflected), sampled once by each water shader.
//
// The world's curve: the plane is tangent to the water under the eye. A point s m off on the water lies s^2 / 2R under it (0.7 m at 3 km on an Earth): the clip follows the
// sphere (curve term), the mirror image is off by twice that, under a pixel at 1X to some tens of kilometers from a low eye.
import { v3, rotate } from './world3d.js';
import { isLakeWorld } from './lakes.js';

/** The setting's levels: the reflected view's size as a share of the picture's (render scale included), and whether the screen-space part runs for far water. */
export const LEVELS = { off: null, low: { scale: 0.25, ssr: false }, high: { scale: 0.5, ssr: true } };
/** The planar view: drawn with the eye under PLANAR_H m over the water, full under PLANAR_FADE m, faded to the screen-space part between. Under MIN_H (or under the water) none. */
export const PLANAR_H = 2500, PLANAR_FADE = 1500, MIN_H = 0.05;
/** The screen-space part: with the eye under SSR_H m over the water. */
export const SSR_H = 60000;
/** What is under the plane by more than CLIP_EPS m is clipped (a flat at the water's level, the seabed's skirt, is not drawn as a ceiling over the reflected scene). */
export const CLIP_EPS = 0.05;
/** The reflection faded with the distance to the water it is seen in (m, where it starts and where it is gone): far off, the waves a pixel holds break the mirror up. */
export const FADE_M = [9000, 45000];
/** The waves' push on the lookup: pixels of the picture per unit of the normal's tilt, at the reference focal length (the picture's 320 x 180 at 1X); capped at MAX_PUSH of the picture's height. */
export const PUSH = 0.6, MAX_PUSH = 0.05;
/** The blur of the waves under a pixel: the reflected ray's spread (twice the slopes' deviation) times the share of it an object near the water shows (about a sixth), as texels of the reflected view.
 * The far water's blur: a fixed mip (its waves are all under a pixel, their spread unknown there). */
export const BLUR = 0.35, FAR_LOD = 1.5;

/** The level asked: ?reflect=off|low|high on the address, else the setting's (gfx('waterReflect')), else 'high'. */
export function levelOf(setting, search = (typeof location !== 'undefined' && location.search) || '') {
  const m = /[?&]reflect=(off|low|high)\b/.exec(search || '');
  const k = m ? m[1] : setting || 'high';
  return LEVELS[k] === undefined ? LEVELS.high : LEVELS[k];
}

/** Whether a body has water the card reflects in: a sea (body.seas: its lakes are sea-level basins the sea draws), or Nyxar's lakes and Kelvaris's leads (gpu-lakes.js). The water's level over the radius (m). */
export function waterOf(b) {
  if (!b || b.kind === 'star') return null;
  if (b.seas) return { level: 0, lake: false };
  if (isLakeWorld(b)) return { level: 0, lake: true };
  return null;
}

const refl = (a, n) => { const d = 2 * (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]); return [a[0] - d * n[0], a[1] - d * n[1], a[2] - d * n[2]]; };

/**
 * The frame's reflection: the nearest world with water under the eye, the eye's height over the water, the mirrored camera and the clips; null where nothing is reflected
 * (no level, no water near, the eye under the water or too high). scene: { bodies }, cam: { p (world km), f, r, u }, level: LEVELS'.
 * Returns { body, lake, h (m over the water), Rw (the water's radius, m), upW (world), nb (body frame), mirror: { p, f, r, u }, planar (0..1: the planar view's share), ssr, scale,
 *   clipGround (8: body frame, for gpu-ground-glsl.js), clipModels (4: the mirrored eye's axes, for gpu-models-glsl.js), local: the camera's axes in the water's frame (z up at the eye's nadir) }.
 */
export function reflectPlan(scene, cam, level) {
  if (!level || !scene || !cam) return null;
  let best = null;
  for (const b of scene.bodies || []) {
    const w = waterOf(b);
    if (!w) continue;
    const d = v3.sub(cam.p, b.c), dl = v3.len(d), h = (dl - b.R) * 1000 - w.level;
    if (!(h > MIN_H) || h > (level.ssr ? SSR_H : PLANAR_H)) continue;
    if (!best || h < best.h) best = { b, w, d, dl, h };
  }
  if (!best) return null;
  const { b, w, d, dl, h } = best, upW = [d[0] / dl, d[1] / dl, d[2] / dl], Rw = b.R * 1000 + w.level;
  const planar = h >= PLANAR_H ? 0 : h <= PLANAR_FADE ? 1 : 1 - (h - PLANAR_FADE) / (PLANAR_H - PLANAR_FADE);
  const hk = (2 * h) / 1000;
  const mirror = { ...cam, p: [cam.p[0] - upW[0] * hk, cam.p[1] - upW[1] * hk, cam.p[2] - upW[2] * hk], f: refl(cam.f, upW), r: refl(cam.r, upW), u: refl(cam.u, upW) };
  const nb = rotate(upW, b.axis, -b.spin);
  // (the ground's clip, body frame: a point rel m from the mirrored eye is dot(rel, nb) - h over the plane, plus s^2 / 2R over the sphere's water; clipped under CLIP_EPS)
  const clipGround = new Float32Array([nb[0], nb[1], nb[2], -h - CLIP_EPS, 1 / (2 * Rw), 0, 0, 0]);
  // (the models' clip, in the mirrored eye's axes (x right, y up, z ahead), as gpu-models-glsl.js has the point; a ship is too small for the curve)
  const clipModels = new Float32Array([v3.dot(upW, mirror.r), v3.dot(upW, mirror.u), v3.dot(upW, mirror.f), -h]);
  // (the star's height at the eye: the lamps' streaks by night, none by day; the star at the system's middle)
  const L = v3.norm(v3.mul(cam.p, -1)), sunUp = v3.dot(upW, L), night = sunUp >= 0.1 ? 0 : sunUp <= -0.05 ? 1 : (0.1 - sunUp) / 0.15;
  return { body: b, lake: w.lake, h, Rw, upW, nb, mirror, planar, ssr: !!level.ssr, scale: level.scale, clipGround, clipModels, local: localAxes(cam, upW), night };
}

/**
 * The camera's axes in the water's frame: z up at the eye's nadir, x and y across (any pair: the shaders only take dot products), as the sea's own block has them. { f, r, u }.
 */
export function localAxes(cam, up) {
  const a = Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const ex = v3.norm(v3.cross(a, up)), ey = v3.cross(up, ex);
  const to = (v) => [v3.dot(v, ex), v3.dot(v, ey), v3.dot(v, up)];
  return { f: to(cam.f), r: to(cam.r), u: to(cam.u) };
}

/** The reflected view's picture size for a main picture of w x h at this level (at least 32 x 18). */
export function viewSize(w, h, level) {
  const k = level ? level.scale : 0.5;
  return { w: Math.max(32, Math.round(w * k)), h: Math.max(18, Math.round(h * k)) };
}

/** The point's height over the water's sphere by the ground's clip (what gpu-ground-glsl.js works out per vertex): rel m from the mirrored eye, body frame. Kept for the tests. */
export function clipHeight(clip, rel) {
  const cn = rel[0] * clip[0] + rel[1] * clip[1] + rel[2] * clip[2], rr = rel[0] * rel[0] + rel[1] * rel[1] + rel[2] * rel[2];
  return cn + clip[3] + (rr - cn * cn) * clip[4];
}

// ───────── what a frame can leave out (docs/water-reflect/README.md "Cost") ─────────
/**
 * The water's share of the picture: of a GRID of rays across it (the main picture's W x H at its focal length, the camera's axes in the water's frame: reflectPlan's local),
 * how many meet the water's sphere nearer than FADE_M[1] (the resolve's own test: past it nothing is reflected). 0: no water on the picture that shows a reflection, so the frame
 * draws none (the resolve would leave every pixel as it is). h: the eye's height over the water (m), Rw: the water's radius (m).
 */
export const WATER_GRID = [33, 19];
export function waterShare(local, h, Rw, view, grid = WATER_GRID) {
  const [nx, ny] = grid, { f, r, u } = local, far = FADE_M[1];
  let hit = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    // (the rays through the picture's edges and evenly between: the corners included, so a sliver of water along an edge is found)
    const dx = ((i / (nx - 1)) * view.W - view.W / 2) / view.focal, dy = -((j / (ny - 1)) * view.H - view.H / 2) / view.focal;
    const vx = f[0] + r[0] * dx + u[0] * dy, vy = f[1] + r[1] * dx + u[1] * dy, vz = f[2] + r[2] * dx + u[2] * dy;
    const a2 = vx * vx + vy * vy + vz * vz, bq = vz * (Rw + h), cq = h * (2 * Rw + h), disc = bq * bq - a2 * cq;
    if (disc < 0 || bq >= 0) continue;
    const t = cq / (-bq + Math.sqrt(disc));
    if (t * Math.sqrt(a2) < far) hit++;
  }
  return hit / (nx * ny);
}

/**
 * The reflected view drawn on one frame standing for the next (half rate), where nothing in it would move by a pixel: the camera moved under REUSE.move m since it was drawn, and each
 * model's place seen from the eye turned under REUSE.model rad (a ship flying by, or the eye's own move near a hull: the parallax). The camera's own turn is taken out by the resolve
 * (it looks the view up where the camera's axes then send the ray: reprojected), up to REUSE.turn rad. At most REUSE.max frames in a row, so the view is never more than one frame old.
 */
export const REUSE = { on: true, move: 0.25, model: 0.004, turn: 0.03, max: 1 };
/** What reuseOk compares against: the camera and the models' places (m from the eye) as the view was drawn. */
export function snapOf(cam, models) {
  const rel = [];
  for (const m of models || []) rel.push(m && m.p ? [(m.p[0] - cam.p[0]) * 1000, (m.p[1] - cam.p[1]) * 1000, (m.p[2] - cam.p[2]) * 1000, m.mesh] : null);
  return { cam: { p: cam.p.slice(), f: cam.f.slice(), r: cam.r.slice(), u: cam.u.slice() }, rel };
}
/** Whether the view drawn at snap (snapOf) can stand for the camera and models now (the rule above). */
export function reuseOk(snap, cam, models, R = REUSE) {
  if (!snap || !R.on) return false;
  const c = snap.cam, dm = Math.hypot(cam.p[0] - c.p[0], cam.p[1] - c.p[1], cam.p[2] - c.p[2]) * 1000;
  if (!(dm <= R.move)) return false;
  const turn = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  if (!(turn(cam.f, c.f) <= R.turn && turn(cam.u, c.u) <= R.turn)) return false;
  const list = models || [];
  if (list.length !== snap.rel.length) return false;
  for (let i = 0; i < list.length; i++) {
    const m = list[i], s = snap.rel[i];
    if (!m || !m.p || !s) { if (s || (m && m.p)) return false; continue; }
    if (m.mesh !== s[3]) return false;
    const x = (m.p[0] - cam.p[0]) * 1000, y = (m.p[1] - cam.p[1]) * 1000, z = (m.p[2] - cam.p[2]) * 1000, d = Math.hypot(x, y, z);
    if (!(Math.hypot(x - s[0], y - s[1], z - s[2]) <= R.model * Math.max(d, 1))) return false;
  }
  return true;
}
