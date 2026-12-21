// The last processor-drawn parts of the flight frame, on the graphics card: GPU stage 5g (src/flight/gpu-last-glsl.js, gpu-last-draw.js, gpu-overlays*.js, gpu-models*.js). What is here is the plan, pure data, importable in Node and
// tested there (tests/gpu-last.test.mjs):
//
//   boomRecords   an explosion (render.js boom) as records in the world: glows (added, or laid over for the smoke), sparks (one pixel: the shockwave's ring, the fragments' embers) and short segments (the fragments' trails), in
//                 the overlay list the card blends in one pass (gpu-overlays.js), where the processor drew them on a canvas the size of the picture.
//   PointList     specks and far points: a faint speck of light that mixes into the pixel under it (an Aero-glint, a creature under four pixels across), a point of light that stands where it is and takes the depth (a rock too
//                 far to be a shape, a far ship or station, a world's speck), and the soft smudge a glowing creature sheds into the cloud, each a place in the world: the card projects it and tests it against the frame's depth.
//   herdBeasts    the grazing herds (render.js detail): each beast's frame, its colors and its leg's swing, as instances of a handful of meshes for the models' pass (MODE.herd).
//   cockpit       a shipyard ship's cockpit (render.js cockpit): its polygons as meshes baked once, the eye's place the instance's, drawn by the models' pass in a depth range of its own, in front of the world.
//   RecCtx, cabOps   the struts and dash, the visor and the rover's cab (src/ui/pilot.js, rover-cab.js: 2D drawing on a canvas after the frame): the same drawing functions run on a recorder that keeps what they would paint
//                 (polygons, rectangles, an image) as triangles in view-angle coordinates, which the card draws inside the frame, so bloom, FXAA and the palette see them.
//
// Nothing here is 320 x 180: a record is in the world's meters or in the angles of the view (the card scales them by the picture it draws into), a second eye is another uniform. Gate: `o.post.last` (not false), each part by
// its name (`o.post.lastOff`: a list of parts left to the processor, for the parity page and the tests); where the card can't, the processor's own drawer, as before.
import { v3 } from './world3d.js';
import { hash, mix, mul, clamp01 } from '../render/gfx.js';
import { fwdBoost, G as GSCAT, HAZE } from '../render/scatter.js';
import { FOCAL_REF as FOCAL0 } from '../render/celestial.js'; // (REF: the reference picture the cab art was drawn on)
import { W as W0, H as H0 } from '../render/gfx.js';
import { pack } from '../walk/raster.js';

const TAU = Math.PI * 2;

/** The card's limits: more are dropped (the first recorded kept). */
export const LAST = { dots: 8192, smudges: 128, floats: 12, sparks: 4096, segs: 1024, herds: 4000, cabTris: 20000 };

// ───────── explosions ─────────
/**
 * A ship blowing up as records (render.js boom's own numbers, one set of them): ov is the overlay list (gpu-overlays.js OverlayList, begun with the camera), b the boom { p (world km), size (m), age (s), seed }, sun where the
 * star is (world km: the smoke's forward-scattered glow), k how much of it shows (a giant's air in between). Radii are in reference pixels (320 wide, the card scales them), a 1 pixel spark is one pixel of the render scale. Returns the records made.
 */
export function boomRecords(ov, b, sun = null, k = 1) {
  const v = ov.view, S = b.size / 1000, t = b.age, seed = b.seed || 1, n0 = ov.ng + ov.nsp + ov.nsg;
  const dir = (i, s) => { const z = hash(i, 1, s) * 2 - 1, a = hash(i, 2, s) * TAU, q = Math.sqrt(1 - z * z); return [q * Math.cos(a), q * Math.sin(a), z]; };
  const at = (d, r) => ov.rel(v3.add(b.p, v3.mul(d, r))); // (eye-relative m)
  const rel0 = ov.rel(b.p), z0 = rel0[0] * v.f[0] + rel0[1] * v.f[1] + rel0[2] * v.f[2];
  if (z0 <= 0) return 0;
  const px1 = (v.FOCAL / v.scale) * S * 1000 / Math.max(0.1, z0); // (the ship's length in pixels of the reference picture, at that distance: render.js's px1 over the scale)
  const fs = sun ? fwdBoost(GSCAT.DEBRIS, HAZE.DEBRIS_K, v3.dot(v3.norm(v3.sub(sun, b.p)), v3.norm(v3.sub(b.p, v.p)))) - 1 : 0;
  const fire = (u) => (u < 0.15 ? [255, 255, 230] : u < 0.35 ? mix([255, 240, 160], [255, 170, 60], (u - 0.15) / 0.2) : u < 0.6 ? mix([255, 170, 60], [200, 60, 30], (u - 0.35) / 0.25) : mix([200, 60, 30], [60, 56, 56], Math.min(1, (u - 0.6) / 0.4)));
  // the flash
  if (t < 0.25) ov.glow(rel0, Math.max(6, px1 * 2.2), [255, 255, 240], (1 - t / 0.25) * k);
  // the shockwave: a ring in a plane of its own, racing out (48 points)
  if (t < 0.9) {
    const n = dir(7, seed), e1 = v3.norm(v3.cross(n, [0, 0, 1])), e2 = v3.cross(n, e1), R = S * (0.5 + t * 4.5);
    for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU; ov.spark(at(v3.add(v3.mul(e1, Math.cos(a)), v3.mul(e2, Math.sin(a))), R), [170, 200, 255], 0.7 * (1 - t / 0.9) * k); }
  }
  // the fireball: puffs swelling out, cooling as they go
  for (let i = 0; i < 14; i++) {
    const delay = hash(i, 3, seed) * 0.35, u = (t - delay) / 2.4;
    if (u <= 0 || u >= 1) continue;
    const P = at(dir(i, seed), S * (0.15 + 0.9 * Math.sqrt(u))), rr = Math.max(1.5, px1 * (0.25 + 0.6 * Math.sqrt(u))), c = fire(u);
    if (u < 0.6) ov.glow(P, rr, c, 0.75 * (1 - u) * k);
    else {
      ov.glow(P, rr * 1.2, c, 0.35 * (1 - u) * k, -1, true); // (the smoke: laid over what is there, not added)
      if (fs > 0.02) ov.glow(P, rr * 1.2, mix(c, [255, 232, 200], 0.6), Math.min(0.7, 0.2 * (1 - u) * fs) * k);
    }
  }
  // secondary blasts
  for (const [i, when] of [[1, 0.35], [2, 0.7]]) if (t > when && t < when + 0.5) ov.glow(at(dir(20 + i, seed), S * 0.6), Math.max(3, px1 * 0.7), [255, 220, 150], (1 - (t - when) / 0.5) * k);
  // fragments, tumbling out with a trail of embers
  for (let i = 0; i < 30; i++) {
    const d = dir(40 + i, seed), sp = S * (0.8 + hash(i, 4, seed) * 2.2), kk = Math.max(0, 1 - t / 3), hot = i % 3 !== 0;
    if (kk <= 0) continue; // (burnt out: the processor's lines at no level paint nothing)
    const A = at(d, sp * t), Z = at(d, sp * Math.max(0, t - 0.12));
    ov.seg(Z, A, hot ? [255, 150, 60] : [150, 150, 160], (hot ? 0.8 : 0.5) * kk * k);
    if (Math.sin(t * 20 + i) > 0) ov.spark(A, hot ? [255, 220, 160] : [200, 200, 210], kk * k);
  }
  return ov.ng + ov.nsp + ov.nsg - n0;
}

// ───────── specks, far points, a creature's glow ─────────
/** The kinds of a point record: mixed into the pixel (depth-tested), a point that stands there and takes the depth, a soft smudge added. */
export const PT = { mix: 0, dot: 1, smudge: 2 };

/**
 * The frame's specks and points as they are in the world (eye-relative meters), 12 floats a record (three vec4): [x, y, z, kind][r, g, b, a][size m, pixel dx, pixel dy, T]. begin() at the frame's start with the camera.
 * `mix(rel, c, a)`: the pixel toward c by a where nothing nearer stands (a glint, a creature's dot). `dot(rel, c, dx, dy)`: the pixel is c and the depth its own where nothing nearer stands (a point of light too far to be a
 * shape: a rock, a ship, a station), dx and dy a pixel further. `smudge(rel, size, c, s, T)`: c s (1 - q)^2 added over a disc whose radius comes from the creature's size seen from here and how hazed it is.
 * `toLayers(R, BL)` is the processor's own: the same pixels, made by the arithmetic the sites had (a mix or an add to the blend list, a point to the opaque raster), for the frame that must come back first or where the card fails.
 */
export class PointList {
  constructor() { this.D = new Float64Array(LAST.floats * 256); this.n = 0; this.view = null; this.dropped = 0; this.nSmudge = 0; }
  get empty() { return this.n === 0; }
  clear() { this.n = 0; this.nSmudge = 0; this.dropped = 0; }
  begin(cam, W, H, FOCAL, scale = W / 320) { this.view = { p: cam.p, f: cam.f, r: cam.r, u: cam.u, W, H, FOCAL, scale }; }
  push(kind, rel, c, a, size = 0, dx = 0, dy = 0, T = 1) {
    if (this.n >= LAST.dots) { this.dropped++; return; }
    if (kind === PT.smudge) { if (this.nSmudge >= LAST.smudges) { this.dropped++; return; } this.nSmudge++; }
    if ((this.n + 1) * LAST.floats > this.D.length) { const g = new Float64Array(this.D.length * 2); g.set(this.D); this.D = g; }
    const o = this.n++ * LAST.floats, D = this.D;
    D[o] = rel[0]; D[o + 1] = rel[1]; D[o + 2] = rel[2]; D[o + 3] = kind;
    D[o + 4] = c[0]; D[o + 5] = c[1]; D[o + 6] = c[2]; D[o + 7] = a;
    D[o + 8] = size; D[o + 9] = dx; D[o + 10] = dy; D[o + 11] = T;
  }
  /** How many of each kind are in the list: { mix, dot, smudge }. */
  kinds() { const k = { mix: 0, dot: 0, smudge: 0 }, names = ['mix', 'dot', 'smudge']; for (let i = 0; i < this.n; i++) k[names[this.D[i * LAST.floats + 3]]]++; return k; }
  mix(rel, c, a) { this.push(PT.mix, rel, c, a); }
  dot(rel, c, dx = 0, dy = 0) { this.push(PT.dot, rel, c, 1, 0, dx, dy); }
  smudge(rel, size, c, s, T = 1) { this.push(PT.smudge, rel, c, s, size, 0, 0, T); }
  /** The record's pixel and depth as the processor's sites worked them: { x, y, z (m) } or null behind the eye. */
  pixelOf(i) {
    const v = this.view, D = this.D, o = i * LAST.floats, x = D[o], y = D[o + 1], z0 = D[o + 2];
    const z = x * v.f[0] + y * v.f[1] + z0 * v.f[2];
    if (z <= 0) return null;
    return { x: Math.floor(v.W / 2 + (v.FOCAL * (x * v.r[0] + y * v.r[1] + z0 * v.r[2])) / z) + (D[o + 9] | 0), y: Math.floor(v.H / 2 - (v.FOCAL * (x * v.u[0] + y * v.u[1] + z0 * v.u[2])) / z) + (D[o + 10] | 0), z };
  }
  /** The same points laid by the processor: the mixes and the smudges as blend records (BL), the points on the raster R's color and depth (R.depth: 1/z). */
  toLayers(R, BL) {
    const D = this.D, W = R.w, H = R.h;
    for (let i = 0; i < this.n; i++) {
      const o = i * LAST.floats, kind = D[o + 3], P = this.pixelOf(i), c = [D[o + 4], D[o + 5], D[o + 6]], a = D[o + 7];
      if (!P || P.x < 0 || P.y < 0 || P.x >= W || P.y >= H) continue;
      if (kind === PT.mix) BL.lerp(P.x, P.y, 1 / P.z, c, a);
      else if (kind === PT.dot) { const k = P.y * W + P.x, iz = 1 / P.z; if (R.depth[k] > iz) continue; R.color[k] = pack(c); R.depth[k] = iz; }
      else this.smudgeBlend(BL, o, P, c, a);
    }
  }
  /** One smudge as render.js glowSmudge laid it (its pixels added by s (1 - q)^2, tested at 1/(z - 20)). */
  smudgeBlend(BL, o, P, c, s) {
    const v = this.view, D = this.D, T = D[o + 11], S = v.scale, px = (v.FOCAL * D[o + 8]) / P.z, r = Math.max(1.5 * S, px * 0.8 + S * (1.5 + 4 * (1 - T))), iz = 1 / Math.max(1, P.z - 20);
    const cx = v.W / 2 + (v.FOCAL * (D[o] * v.r[0] + D[o + 1] * v.r[1] + D[o + 2] * v.r[2])) / P.z, cy = v.H / 2 - (v.FOCAL * (D[o] * v.u[0] + D[o + 1] * v.u[1] + D[o + 2] * v.u[2])) / P.z;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(v.W - 1, Math.ceil(cx + r)), y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(v.H - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const q = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) / (r * r);
      if (q >= 1) continue;
      BL.add(x, y, iz, c, s * (1 - q) * (1 - q));
    }
  }
}

// ───────── the herds ─────────
/** The hides of a herd (render.js detail), and the beast's numbers: body length, width, back and belly heights, the legs' swing. */
export const HIDES = [[120, 90, 60], [150, 140, 120], [80, 70, 60], [170, 120, 70]];
export const BEAST = { L: 1.4, Wd: 0.55, Hb: 1.6, Ht: 0.8, swing: 0.25, steps: 4 };
/** A face's polygon: its three points in the beast's frame (x ahead, y aside, z up, m), its shade in the hide's own (1: the hide). */
const faceP = (pts, k) => ({ pts, c: [255 * k, 255 * k, 255 * k], kind: 'int', noCull: true, n: tmpNormal(pts) });
function tmpNormal(p) {
  const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], w = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}
/** One beast's polygons at a leg swing sw (m): render.js detail's own fourteen faces, the legs' feet at +-sw. */
export function beastPolys(sw) {
  const { L, Wd, Hb, Ht } = BEAST, P = (x, y, z) => [x, y, z], out = [];
  out.push(faceP([P(-L, -Wd, Hb), P(L, -Wd, Hb), P(L, Wd, Hb)], 1), faceP([P(-L, -Wd, Hb), P(L, Wd, Hb), P(-L, Wd, Hb)], 1));
  out.push(faceP([P(-L, -Wd, Ht), P(L, -Wd, Ht), P(L, -Wd, Hb)], 0.8), faceP([P(-L, -Wd, Ht), P(L, -Wd, Hb), P(-L, -Wd, Hb)], 0.8));
  out.push(faceP([P(-L, Wd, Ht), P(L, Wd, Ht), P(L, Wd, Hb)], 0.8), faceP([P(-L, Wd, Ht), P(L, Wd, Hb), P(-L, Wd, Hb)], 0.8));
  out.push(faceP([P(L, -0.18, Hb + 0.15), P(L + 0.55, 0, Hb), P(L, 0.18, Hb + 0.15)], 0.9), faceP([P(L, -0.18, Hb - 0.2), P(L + 0.55, 0, Hb), P(L, 0.18, Hb - 0.2)], 0.7));
  for (const [lx, ly, k] of [[0.7, 0.25, 1], [0.7, -0.25, -1], [-0.7, 0.25, -1], [-0.7, -0.25, 1]]) out.push(faceP([P(lx, ly, Ht), P(lx + 0.1, ly, Ht), P(lx + sw * k, ly, 0)], 0.6));
  return out;
}
const beastCache = new Map();
/** The mesh of a beast at swing step s (-steps..steps: the swing quantized to 1/steps of its range), made once. */
export function beastMesh(s) {
  let m = beastCache.get(s);
  if (!m) { m = beastPolys((s / BEAST.steps) * BEAST.swing); beastCache.set(s, m); }
  return m;
}
/**
 * The beasts of the herds a frame's detail pass found (the sink render.js detail fills: { frame: { f, r, u (the camera's axes in the ground's frame), L (the star's direction there) }, herds: [{ rel (the herd's
 * ground point from the eye, m), east, north, nn (its frame), h1, h2, h3 (its hashes) }], t }), each as { I, step }: the instance (the models' mode MODE.herd: its frame, the eye's place in it, the hide in `tint`)
 * and the swing's step. render.js detail's loop, the numbers the same: where each wanders, which way it faces, how its legs swing.
 */
export function herdBeasts(sink, MODE) {
  const out = [], { f, r, u, L } = sink.frame, t = sink.t, sw0 = BEAST.swing;
  for (const it of sink.herds) {
    const n = 3 + Math.floor(it.h1 * 5), hide = HIDES[Math.floor(it.h2 * 4)];
    for (let b = 0; b < n; b++) {
      if (out.length >= LAST.herds) return out;
      const ph = t * 0.04 + b * 1.7 + it.h3 * 6, r0 = 6 + b * 3, cx = Math.cos(ph) * r0, cy = Math.sin(ph) * r0, hd = ph + Math.PI / 2, ca = Math.cos(hd), sa = Math.sin(hd);
      // the beast's axes in the ground's frame: ahead, aside, up; its origin on the ground at (cx, cy) from the herd's point
      const X = v3.add(v3.mul(it.east, ca), v3.mul(it.north, sa)), Y = v3.add(v3.mul(it.east, -sa), v3.mul(it.north, ca)), Z = it.nn;
      const o = v3.add(it.rel, v3.add(v3.add(v3.mul(it.east, cx), v3.mul(it.north, cy)), v3.mul(Z, 0)));
      const loc = (v) => [v3.dot(v, X), v3.dot(v, Y), v3.dot(v, Z)];
      const q = loc(v3.mul(o, -1)); // (the eye in the beast's frame)
      const sw = Math.sin(t * 3 + b) * sw0, step = Math.max(-BEAST.steps, Math.min(BEAST.steps, Math.round((sw / sw0) * BEAST.steps)));
      out.push({ step, I: { mode: MODE.herd, q, rows: [loc(r), loc(u), loc(f)], L: loc(L), U: [0, 0, 0], sun: 1, top: 0, amb: 0, env: 1, sc: 1, thrust: 0, charge: 0, dm: v3.len(o), fineAt: 0, gear: 1, dark: 0, pad: -1, lights: 1, excl: 0, inside: 0, front: 0, tint: hide } });
    }
  }
  return out;
}

// ───────── a shipyard ship's cockpit ─────────
/** The light a cockpit has (render.js cockpit): the star through the glass, and its own lamps. */
export const COCKPIT_LIGHT = { amb: 0.24, sun: 0.85, hullAmb: 0.2, hullSun: 0.8, texAmb: 0.55, texSun: 0.35, screenMix: [30, 50, 60], screenK: 0.15 };
/**
 * A cockpit mesh (cockpit.js cockpitMesh: { pts (m from the eye), c, kind, n?, tex, uv, hull, sh, glow }) as three meshes of polygons for the models' pass: `plain` (frames, panels, glass, glow, screens), `hull` (a built hull's
 * textured plates, lit by |n . L|) and `tex` (other textured plates). Each polygon turns its face toward the eye in the shader (flag `two`), a frame's strut far side is culled, a hull's glass is left out, a glow and a screen
 * are their own light: the same choices render.js cockpit() makes polygon by polygon, made once.
 */
export function cockpitPolys(mesh) {
  const plain = [], hull = [], tex = [];
  for (const q of mesh) {
    if (q.kind === 'glass' && q.hull) continue; // (its glass is clear from the seat)
    const n = q.n || tmpNormal(q.pts);
    const base = { pts: q.pts, n, c: q.c };
    if (q.tex && q.uv) {
      const sh = q.sh == null ? 1 : q.sh, g = q.glow || 0;
      const p = { ...base, kind: 'ext', tex: q.tex, uvs: q.uv, sh: g ? sh * (1 - g) + g : sh, tone: 0 };
      if (q.hull) { delete p.n; p.ln = n; hull.push(p); } else { p.noCull = true; p.two = true; p.ln = n; tex.push(p); }
      continue;
    }
    if (q.kind === 'glow') {
      // (a screen's rows of readout lie in the screen's own plane: the processor lets the later polygon win the tie, the card's depth test has no such order, so each is lifted 4 mm toward the seated eye)
      const side = n[0] * q.pts[0][0] + n[1] * q.pts[0][1] + n[2] * q.pts[0][2] < 0 ? 1 : -1, e = 0.004 * side;
      plain.push({ ...base, pts: q.pts.map((p) => [p[0] + n[0] * e, p[1] + n[1] * e, p[2] + n[2] * e]), n: undefined, kind: 'lamp' });
    }
    else if (q.kind === 'screen') plain.push({ ...base, n: undefined, kind: 'lamp', c: mix(q.c, COCKPIT_LIGHT.screenMix, COCKPIT_LIGHT.screenK) });
    else if (q.kind === 'frame') plain.push({ ...base, kind: 'int', two: false }); // (a strut: culled when its face is turned from the eye)
    else plain.push({ ...base, kind: 'int', noCull: true, two: true });
  }
  return { plain, hull, tex };
}
const cockpitSets = new WeakMap();
let cockpitIds = 0;
/** A cockpit mesh's three polygon sets, made once for the mesh (cockpit.js keeps one array a ship type): [{ id, which, polys }] for the sets that have polygons. */
export function cockpitSet(mesh) {
  let e = cockpitSets.get(mesh);
  if (!e) {
    const P = cockpitPolys(mesh), id = ++cockpitIds;
    e = ['plain', 'hull', 'tex'].filter((w) => P[w].length).map((which) => ({ id, which, polys: P[which] }));
    cockpitSets.set(mesh, e);
  }
  return e;
}
/**
 * The instances of a cockpit for the models' pass: ck { mesh, f, r, u (the ship's axes), off (the seat's eye from yours, m in the ship's frame, or null), L (the star's direction), lampK }, cam the eye's axes. Each is { which:
 * 'plain' | 'hull' | 'tex', I }: the eye's place in the cockpit's frame, the camera's axes there, and the light as the processor's formula 0.24 + 0.85 max(0, n . L) + lamp, said as the shader's amb + (1 - amb) sun lam. near: the
 * instance is drawn in the cockpit's own depth range, in front of the world.
 */
export function cockpitInstances(ck, cam, MODE) {
  const off = ck.off || [0, 0, 0], loc = (v) => [v3.dot(v, ck.f), v3.dot(v, ck.r), v3.dot(v, ck.u)], lamp = ck.lampK || 0, L = loc(ck.L || [0, 0, 1]);
  const base = { mode: MODE.model, q: [-off[0], -off[1], -off[2]], rows: [loc(cam.r), loc(cam.u), loc(cam.f)], L, U: L, top: 0, env: 1, sc: 1, thrust: 0, charge: 0, dm: 0, fineAt: 4000, gear: 1, dark: 0, pad: -1, lights: 1, excl: 0, inside: 0, front: 0, tint: [0, 0, 0], near: 1 };
  const C = COCKPIT_LIGHT, a1 = C.amb + lamp, a3 = C.texAmb + lamp;
  return [
    { which: 'plain', I: { ...base, amb: a1, sun: C.sun / (1 - a1) } },
    { which: 'hull', I: { ...base, amb: C.hullAmb, sun: 1 } },
    { which: 'tex', I: { ...base, amb: a3, sun: C.texSun / (1 - a3) } },
  ];
}

// ───────── the cab, the visor and the struts ─────────
/** The reference picture the 2D art was drawn on (the view-angle coordinates are from its middle, in its own focal lengths). */
export const REF = { w: W0, h: H0, focal: FOCAL0 };
/**
 * The cab art's option. pinned false (the default, as the game is): the art stays in the view's angles, so a wider lens (the free camera's, up to 2.2 rad) draws it smaller in pixels and a
 * narrower one larger. pinned true: the art is pinned to the reference lens, its size on the screen the same at every field of view (the picture's height is what it scales with).
 */
export const CABOPT = { cabPinned: false };

/** A CSS color ('#rrggbb', '#rgb', 'rgb(r,g,b)', 'rgba(r,g,b,a)') as [r, g, b, a] (0..255, a 0..1). */
export function cssColor(s) {
  let m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]; }
  m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) { const h = m[1]; return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), 1]; }
  m = /^rgba?\(([^)]*)\)/.exec(s);
  if (m) { const p = m[1].split(',').map(Number); return [p[0] | 0, p[1] | 0, p[2] | 0, p.length > 3 ? p[3] : 1]; }
  return [0, 0, 0, 1];
}

/**
 * A recorder with as much of a 2D canvas context as the cab's, the visor's and the struts' drawing uses (fillStyle, fillRect, a path of lines, rounded rectangles and ellipses filled or stroked, drawImage, save and restore):
 * what the drawing would paint is kept as ops in the reference picture's pixels, not painted. cabOps(...) turns them into triangles.
 */
export class RecCtx {
  constructor() { this.ops = []; this.fillStyle = '#000'; this.strokeStyle = '#000'; this.lineWidth = 1; this.globalAlpha = 1; this.imageSmoothingEnabled = true; this.globalCompositeOperation = 'source-over'; this.path = []; this.cur = null; this.stack = []; }
  save() { this.stack.push({ f: this.fillStyle, s: this.strokeStyle, w: this.lineWidth, a: this.globalAlpha }); }
  restore() { const s = this.stack.pop(); if (s) { this.fillStyle = s.f; this.strokeStyle = s.s; this.lineWidth = s.w; this.globalAlpha = s.a; } }
  color(s) { const c = cssColor(s); return [c[0], c[1], c[2], c[3] * this.globalAlpha]; }
  fillRect(x, y, w, h) { this.ops.push({ k: 'poly', c: this.color(this.fillStyle), pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] }); }
  beginPath() { this.path = []; this.cur = null; }
  moveTo(x, y) { this.cur = [[x, y]]; this.path.push(this.cur); }
  lineTo(x, y) { if (!this.cur) this.moveTo(x, y); else this.cur.push([x, y]); }
  closePath() { this.cur = null; }
  rect(x, y, w, h) { this.path.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]); this.cur = null; }
  roundRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    const pts = [], arc = (cx, cy, a0) => { for (let i = 0; i <= 8; i++) { const a = a0 + (i / 8) * (Math.PI / 2); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
    arc(x + w - r, y + r, -Math.PI / 2); arc(x + w - r, y + h - r, 0); arc(x + r, y + h - r, Math.PI / 2); arc(x + r, y + r, Math.PI);
    this.path.push(pts); this.cur = null;
  }
  ellipse(cx, cy, rx, ry, rot, a0, a1) {
    const pts = [], n = 24, cr = Math.cos(rot), sr = Math.sin(rot);
    for (let i = 0; i < n; i++) { const a = a0 + ((a1 - a0) * i) / n, x = rx * Math.cos(a), y = ry * Math.sin(a); pts.push([cx + x * cr - y * sr, cy + x * sr + y * cr]); }
    this.path.push(pts); this.cur = null;
  }
  fill(rule = 'nonzero') {
    const c = this.color(this.fillStyle);
    if (rule === 'evenodd' && this.path.length > 1) { this.ops.push({ k: 'rows', c, subs: this.path.map((p) => p.slice()) }); return; }
    for (const p of this.path) if (p.length >= 3) this.ops.push({ k: 'poly', c, pts: p.slice() });
  }
  stroke() {
    const c = this.color(this.strokeStyle), w = this.lineWidth;
    for (const p of this.path) for (let i = 0; i < p.length; i++) {
      const A = p[i], B = p[(i + 1) % p.length], dx = B[0] - A[0], dy = B[1] - A[1], l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * (w / 2), ny = (dx / l) * (w / 2);
      this.ops.push({ k: 'poly', c, pts: [[A[0] + nx, A[1] + ny], [B[0] + nx, B[1] + ny], [B[0] - nx, B[1] - ny], [A[0] - nx, A[1] - ny]] });
    }
  }
  drawImage(img, x, y, w, h) { this.ops.push({ k: 'image', img, rect: [x, y, w, h] }); }
}
/** A simple polygon's triangles by ear clipping (counter-clockwise or clockwise: either), indices into pts. */
export function triangulate(pts) {
  const n = pts.length;
  if (n < 3) return [];
  let area = 0;
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const idx = Array.from({ length: n }, (_, i) => (area >= 0 ? i : n - 1 - i)), out = [];
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  let guard = n * n;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const i0 = idx[(i + idx.length - 1) % idx.length], i1 = idx[i], i2 = idx[(i + 1) % idx.length], a = pts[i0], b = pts[i1], c = pts[i2];
      if (cross(a, b, c) <= 1e-9) continue; // (a reflex or flat corner)
      let ear = true;
      for (const j of idx) if (j !== i0 && j !== i1 && j !== i2 && inside(pts[j], a, b, c)) { ear = false; break; }
      if (!ear) continue;
      out.push([i0, i1, i2]); idx.splice(i, 1); clipped = true; break;
    }
    if (!clipped) break; // (a degenerate polygon: what is left is dropped)
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}
/** A path filled by the even-odd rule as rows of the reference picture (res rows to a pixel): rectangles [x0, y, x1, y + 1 / res], where the processor's canvas would have painted. */
export function evenOddRows(subs, res = 1) {
  const rows = [];
  let y0 = Infinity, y1 = -Infinity;
  for (const s of subs) for (const p of s) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const step = 1 / res;
  for (let y = Math.max(0, Math.floor(y0 * res) / res); y < Math.min(REF.h, y1); y += step) {
    const yc = y + step / 2, xs = [];
    for (const s of subs) for (let i = 0; i < s.length; i++) {
      const a = s[i], b = s[(i + 1) % s.length];
      if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + ((yc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) rows.push([xs[i], y, xs[i + 1], y + step]);
  }
  return rows;
}
/**
 * What a recorded cab (RecCtx ops) paints, as triangles and images for the card: { tris: Float32Array [x, y, r, g, b, a] a vertex (x, y in the reference picture's pixels, a 0..1), n (vertices), images: [{ img, rect }] }.
 * res: how many rows to a reference pixel an even-odd fill is cut into (the render scale's, so a curved edge is no coarser than the picture).
 */
export function cabOps(ops, res = 1) {
  const v = [], images = [];
  const tri = (a, b, c, col) => { for (const p of [a, b, c]) v.push(p[0], p[1], col[0], col[1], col[2], col[3]); };
  for (const op of ops) {
    if (op.k === 'poly') { for (const t of triangulate(op.pts)) tri(op.pts[t[0]], op.pts[t[1]], op.pts[t[2]], op.c); }
    else if (op.k === 'rows') { for (const [x0, y0, x1, y1] of evenOddRows(op.subs, res)) { tri([x0, y0], [x1, y0], [x1, y1], op.c); tri([x0, y0], [x1, y1], [x0, y1], op.c); } }
    else if (op.k === 'image') images.push({ img: op.img, rect: op.rect });
  }
  return { tris: new Float32Array(v), n: v.length / 6, images };
}
/** Whether this list of parts is on (o.post.last not false, and the part not among o.post.lastOff). */
export const lastOn = (P, part) => !!P && P.last !== false && !(P.lastOff && P.lastOff.includes(part));
export { clamp01, mul };
