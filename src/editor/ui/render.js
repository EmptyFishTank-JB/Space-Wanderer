// The design drawn as the game draws a hull: every face of every part (prefab instances opened, each axis at its
// preview angle) with its finish expanded by the game's own src/ships/materials.js (its texels laid as the game lays
// them, a convex piece at a time as the export writes them), into the game's own software rasterizer
// (src/walk/raster.js), lit as the shipyard's preview lights a ship (src/flight/preview.js: from over the viewer's
// shoulder, the face's own shade on top). Lamps (a glow over half) are flat in their color and glass a tint, as in
// flight. Also: the rooms a design keeps from a proposal, built as the game builds them, drawn behind the parts; a cut
// that takes away everything past a plane (a deck seen from above, a hull opened along any axis), its outline kept;
// the first face a ray meets (from the same faces), and lines tested against the picture's depth, so what's behind a
// part shows faint. Pure: no DOM (the picture is RGBA bytes for the page to put on a canvas).
import { Raster, pack } from '../../walk/raster.js';
import { materialSet, uvsOf, faceShade } from '../../ships/materials.js';
import { m4Point, sub, dot, cross, add, scale } from '../vec.js';
import { faceNormal, isClosed, convexPieces } from '../mesh.js';
import { parts } from '../scene.js';

// ───── finishes, expanded one at a time as they change ─────
/** A cache of expanded finishes: get(finishes, id) gives the game's material for it (steel, or the first, if none). */
export function finishCache() {
  const seen = new Map();
  const one = (id, f) => {
    const json = JSON.stringify(f), c = seen.get(id);
    if (c && c.json === json) return c.mat;
    let mat = null;
    try { mat = materialSet({ [id]: f }).byId[id]; } catch { mat = null; }
    seen.set(id, { json, mat });
    return mat;
  };
  const plain = materialSet({ steel: { label: 'steel', tileMeters: 1, palette: { '.': '#8a9097' }, tile: ['.'.repeat(16)] } }).byId.steel;
  return {
    get(finishes, id) {
      if (finishes[id]) { const m = one(id, finishes[id]); if (m) return m; }
      if (finishes.steel) { const m = one('steel', finishes.steel); if (m) return m; }
      const first = Object.keys(finishes)[0];
      return (first && one(first, finishes[first])) || plain;
    },
  };
}

const closedCache = new WeakMap();
const closedOf = (mesh) => { let c = closedCache.get(mesh); if (c === undefined) { c = isClosed(mesh); closedCache.set(mesh, c); } return c; };
const piecesCache = new WeakMap();
function piecesOf(mesh) {
  let p = piecesCache.get(mesh);
  if (!p) { p = mesh.faces.map((f) => (f.loop.length <= 3 ? [f.loop] : convexPieces(mesh.vertices, f.loop))); piecesCache.set(mesh, p); }
  return p;
}

/**
 * Every face of what a scope shows as polygons for the rasterizer: [{ pts, uv, tex, sh, kind ('ext' | 'lamp' | 'glass'),
 * c (its color, unlit), n (outward; null for a part that isn't closed, so it's drawn both ways), object, path, face,
 * finish }], one per convex piece.
 */
// each part's polygons kept from one build to the next while it is the same (its mesh, where it is, its faces' finishes
// and what they look like), so an edit to one part of thousands makes only that part's again
const partPolys = new WeakMap();
const sameMatrix = (a, b) => { for (let k = 0; k < 16; k++) if (a[k] !== b[k]) return false; return true; };
export function buildPolys(design, finishes, cache, { scope = null, posed = true } = {}) {
  const out = [], mats = new Map();
  // (each finish looked up once a build)
  const matOf = (id) => { let m = mats.get(id); if (m === undefined) { m = cache.get(finishes, id); mats.set(id, m); } return m; };
  for (const p of parts(design, { scope, posed })) {
    let byPath = partPolys.get(p.mesh);
    if (!byPath) partPolys.set(p.mesh, (byPath = new Map()));
    const was = byPath.get(p.path);
    if (was && was.object === p.object && was.id === p.id && sameMatrix(was.matrix, p.matrix) && p.mesh.faces.every((f, i) => f.finish === was.finishes[i]) && was.mats.every(([id, m]) => matOf(id) === m)) {
      for (const q of was.polys) out.push(q);
      continue;
    }
    const vs = p.mesh.vertices.map((v) => m4Point(p.matrix, v)), closed = closedOf(p.mesh), pcs = piecesOf(p.mesh), polys = [];
    p.mesh.faces.forEach((f, i) => {
      const mat = matOf(f.finish), kind = mat.glass ? 'glass' : mat.glow > 0.5 ? 'lamp' : 'ext';
      const loop = p.mirrored ? [...f.loop].reverse() : f.loop, n = faceNormal(vs, loop), sh = faceShade(n);
      for (const piece of pcs[i]) {
        const idx = p.mirrored ? [...piece].reverse() : piece, pts = idx.map((k) => vs[k]);
        polys.push({ pts, uv: kind === 'ext' ? uvsOf({ pts }, mat) : null, tex: mat.tex, sh, kind, c: mat.avg, n: closed ? n : null, ln: n, object: p.object, path: p.path, id: p.id, face: i, finish: f.finish });
      }
    });
    const used = [...new Set(p.mesh.faces.map((f) => f.finish))].map((id) => [id, matOf(id)]);
    byPath.set(p.path, { object: p.object, id: p.id, matrix: [...p.matrix], finishes: p.mesh.faces.map((f) => f.finish), mats: used, polys });
    for (const q of polys) out.push(q);
  }
  return out;
}

/**
 * The rooms a design keeps from a proposal (proposal.js roomFaces: as the game builds them) as polygons to draw
 * behind the parts, each turned to face into its room and seen from that side only: from outside, a room's near walls
 * and its overhead are out of the way and its floor, far walls and fittings show, as a cutaway does. { pts, uv, tex,
 * sh, kind, c, n, ln, object: null, path: null, room, name, finish }.
 */
export function roomPolys(faces, finishes, cache) {
  const out = [];
  for (const f of faces) {
    const mat = cache.get(finishes, f.finish), kind = mat.glass ? 'glass' : mat.glow > 0.5 ? 'lamp' : 'ext';
    let points = f.points, n = faceNormal(points, points.map((_, i) => i));
    if (!(Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) > 0)) continue;
    if (f.center && dot(n, sub(f.center, points[0])) < 0) { points = [...points].reverse(); n = n.map((v) => -v); }
    const pieces = points.length <= 3 ? [points.map((_, i) => i)] : convexPieces(points, points.map((_, i) => i));
    for (const piece of pieces) {
      const pts = piece.map((k) => points[k]);
      out.push({ pts, uv: kind === 'ext' ? uvsOf({ pts }, mat) : null, tex: mat.tex, sh: faceShade(n) * 0.92, kind, c: mat.avg, n: f.center ? n : null, ln: n, object: null, path: null, room: f.room, name: f.name, finish: f.finish });
    }
  }
  return out;
}

/**
 * The polygons cut by a plane square to an axis (cut: { axis: 'x' | 'y' | 'z', at (m), flip }): what lies past it (above
 * it, or with `flip` below it) taken away, a polygon crossing it clipped (its texels with it), and every face of a part
 * the cut opens drawn from either side, so the inside of a hull shows. { polys, section: [[a, b]] (where the plane
 * cuts the faces, for drawing its outline) }.
 */
export function cutPolys(polys, cut) {
  const k = { x: 0, y: 1, z: 2 }[cut.axis] ?? 2, sign = cut.flip ? -1 : 1, at = cut.at;
  const s = (p) => (p[k] - at) * sign;
  // the parts the plane passes through or above: their faces drawn both ways
  const opened = new Set();
  for (const q of polys) if (q.n && q.path !== null && q.pts.some((p) => s(p) > 0)) opened.add(q.path);
  const out = [], section = [];
  for (const q of polys) {
    let lo = Infinity, hi = -Infinity;
    for (const p of q.pts) { const v = s(p); if (v < lo) lo = v; if (v > hi) hi = v; }
    if (lo > 0) continue;
    const n = q.n && q.path !== null && opened.has(q.path) ? null : q.n;
    if (hi <= 0) { out.push(n === q.n ? q : { ...q, n }); continue; }
    const pts = [], uv = q.uv ? [] : null, cross = [];
    for (let i = 0; i < q.pts.length; i++) {
      const j = (i + 1) % q.pts.length, a = q.pts[i], b = q.pts[j], sa = s(a), sb = s(b);
      if (sa <= 0) { pts.push(a); if (uv) uv.push(q.uv[i]); }
      if ((sa <= 0) !== (sb <= 0)) {
        const t = sa / (sa - sb), p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        p[k] = at;
        pts.push(p); cross.push(p);
        if (uv) uv.push([q.uv[i][0] + (q.uv[j][0] - q.uv[i][0]) * t, q.uv[i][1] + (q.uv[j][1] - q.uv[i][1]) * t]);
      }
    }
    if (cross.length >= 2) section.push([cross[0], cross[1]]);
    if (pts.length >= 3) out.push({ ...q, pts, uv, n });
  }
  return { polys: out, section };
}

/** A raster kept for each view (`key`), made again when its size changes; its focal length set each frame. */
const rasters = new Map();
function rasterOf(w, h, key) {
  let R = rasters.get(key);
  if (!R || R.w !== w || R.h !== h) { R = new Raster(w, h); rasters.set(key, R); }
  return R;
}
/**
 * The polygons drawn from a view basis B ({ eye, f, r, u, focal for this picture }) into a w × h picture: the raster
 * (its bytes, RGBA, clear where nothing is; its depth, 1/z), lit as the shipyard's preview lights a hull (`amb`,
 * `lit`), with `head` more on what faces the eye. Each view
 * (`key`) keeps its own raster, so its depth stays good for the lines drawn over it.
 */
export function drawPolys(polys, B, w, h, { amb = 0.32, lit = 0.8, head = 0.22, key = 'view' } = {}) {
  const R = rasterOf(w, h, key);
  R.focal = B.focal;
  R.beginBasis(B.eye, B.f, B.r, B.u);
  const f = B.f, r = B.r, u = B.u, eye = B.eye;
  const L = norm3([-f[0] * 0.5 - r[0] * 0.45 + u[0] * 0.75, -f[1] * 0.5 - r[1] * 0.45 + u[1] * 0.75, -f[2] * 0.5 - r[2] * 0.45 + u[2] * 0.75]);
  for (const q of polys) {
    const n = q.n, p0 = q.pts[0];
    if (n && n[0] * (eye[0] - p0[0]) + n[1] * (eye[1] - p0[1]) + n[2] * (eye[2] - p0[2]) <= 0) continue; // its back
    const ln = q.ln, facing = n ? 1 : Math.sign(ln[0] * (eye[0] - p0[0]) + ln[1] * (eye[1] - p0[1]) + ln[2] * (eye[2] - p0[2])) || 1;
    const lam = Math.max(0, facing * (ln[0] * L[0] + ln[1] * L[1] + ln[2] * L[2]));
    // (and a little more on what faces the eye, so no face turned from the light is lost in the dark)
    const toEye = Math.max(0, -facing * (ln[0] * f[0] + ln[1] * f[1] + ln[2] * f[2]));
    if (q.kind === 'ext' && q.uv) R.poly(q.pts, q.uv, { tex: q.tex, shade: (amb + lit * lam + head * toEye) * q.sh });
    else if (q.kind === 'lamp') R.poly(q.pts, null, { color: pack(q.c) });
    else R.poly(q.pts, null, { color: pack(q.c.map((v) => v * q.sh * (0.5 + 0.5 * lam))) });
  }
  return { bytes: R.bytes, depth: R.depth, w, h };
}
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** The first polygon a ray ({ origin, dir }) meets: { poly, point, distance } or null. Back faces of closed parts don't count. */
export function pickPoly(polys, ray) {
  let best = null;
  const o = ray.origin, d = ray.dir;
  for (const q of polys) {
    const n = q.ln, den = dot(n, d);
    if (Math.abs(den) < 1e-12 || (q.n && den >= 0)) continue;
    const t = dot(n, sub(q.pts[0], o)) / den;
    if (t <= 0 || (best && t >= best.distance)) continue;
    const p = add(o, scale(d, t));
    let inside = true, sign = 0;
    for (let i = 0; i < q.pts.length && inside; i++) {
      const a = q.pts[i], b = q.pts[(i + 1) % q.pts.length], s = dot(n, cross(sub(b, a), sub(p, a)));
      if (Math.abs(s) < 1e-12) continue;
      if (!sign) sign = Math.sign(s); else if (Math.sign(s) !== sign) inside = false;
    }
    if (inside) best = { poly: q, point: p, distance: t };
  }
  return best;
}

/**
 * A 3D segment cut where it's hidden: [[ax, ay, bx, by, visible]] runs in the picture's pixels, against a drawn
 * picture's depth (`pic`, from drawPolys, `k` of its pixels to one of the overlay's). Sampled every few pixels.
 */
export function depthRuns(B, pic, k, a, b, w, h) {
  const A = toView(B, a), C = toView(B, b), base = B.flat ? B.base || 0 : 0;
  // clipped to before the eye
  const near = 0.06;
  if (A[2] < near && C[2] < near) return [];
  let P = A, Q = C;
  if (P[2] < near) P = lerp3(P, Q, (near - P[2]) / (Q[2] - P[2]));
  if (Q[2] < near) Q = lerp3(Q, P, (near - Q[2]) / (P[2] - Q[2]));
  const sx = (v) => w / 2 + (B.focal * v[0]) / v[2], sy = (v) => h / 2 - (B.focal * v[1]) / v[2];
  const x0 = sx(P), y0 = sy(P), x1 = sx(Q), y1 = sy(Q);
  const steps = Math.max(1, Math.min(600, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3)));
  const runs = [];
  let cur = null;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // 1/z is linear on screen: interpolate it so the sample's depth is right
    const iz = (1 - t) / P[2] + t / Q[2], x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    let vis = true;
    if (pic) {
      const px = Math.floor(x * k), py = Math.floor(y * k);
      if (px >= 0 && py >= 0 && px < pic.w && py < pic.h) {
        const dz = pic.depth[py * pic.w + px];
        // a little slack, in meters from where the view looks (a flat view's eye is far off): the line lies on the
        // face it edges
        if (dz > 0) { const zl = 1 / iz, zd = 1 / dz; vis = zl <= zd + 0.03 + 0.006 * Math.abs(zd - base); }
      }
    }
    if (!cur || cur[4] !== vis) { if (cur) { cur[2] = x; cur[3] = y; runs.push(cur); } cur = [x, y, x, y, vis]; }
    else { cur[2] = x; cur[3] = y; }
  }
  if (cur) runs.push(cur);
  return runs;
}
const toView = (B, p) => { const d = sub(p, B.eye); return [dot(d, B.r), dot(d, B.u), dot(d, B.f)]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
