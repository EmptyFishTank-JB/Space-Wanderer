// A small software rasterizer for walking the ship, in the same spirit as the
// hull cameras' renderer (src/render/hull3d.js): triangles straight into the
// 320×180 framebuffer with a depth buffer, the same focal length and the same
// camera basis, so the sky and the hull drawn behind line up with it. This
// one also maps textures (perspective-correct, nearest texel, so the pixels
// stay pixels) with an alpha test, so a wall can have a door or a window cut
// out of it and show what lies beyond. No DOM: the frame is a typed array.
import { W, H } from '../render/gfx.js';
import { FOCAL, FOCAL_REF } from '../render/celestial.js';

export const NEAR = 0.05;

/** Pack an [r, g, b] (0..255) and alpha into one little-endian RGBA word. */
export const pack = (c, a = 255) => ((a & 255) << 24) | ((Math.max(0, Math.min(255, c[2] | 0)) & 255) << 16) | ((Math.max(0, Math.min(255, c[1] | 0)) & 255) << 8) | (Math.max(0, Math.min(255, c[0] | 0)) & 255);

export class Raster {
  constructor(w = W, h = H, focal = FOCAL, scale = focal / FOCAL_REF) {
    this.focal = focal; // (a render scale's raster: more pixels across the same view, its focal length scaled with it; the walk view sets it every frame, to the FIELD OF VIEW setting's lens)
    this.scale = scale; // (how many of its pixels to one of the picture's: 1, or the render scale)
    this.w = w; this.h = h;
    this.buf = new ArrayBuffer(w * h * 4);
    this.color = new Uint32Array(this.buf);
    this.bytes = new Uint8ClampedArray(this.buf);
    this.depth = new Float32Array(w * h); // 1/z: 0 is infinitely far
    this.hit = null;
    // record mode (src/walk/interior-gl.js, the interior on the card): `rec` an InteriorRecord, every triangle written down (screen x, y, 1/z, u/z, v/z and its material) instead of filled,
    // the crosshair's pick worked out at its one pixel (hitIz: the nearest there so far); `fills` counts the triangles filled on the processor (the check's structural test)
    this.rec = null; this.hitIz = 0; this.fills = 0;
  }

  /** Start a frame from an eye { at: [x, y, z], yaw, pitch } (yaw + toward starboard, pitch + up). */
  begin(eye) {
    if (!this.rec) { this.color.fill(0); this.depth.fill(0); } // (recording: nothing of the processor's picture is touched)
    this.hit = null; this.hitIz = 0;
    const cp = Math.cos(eye.pitch), f = [cp * Math.cos(eye.yaw), cp * Math.sin(eye.yaw), Math.sin(eye.pitch)];
    let r = [-f[1], f[0], 0];
    const rl = Math.hypot(r[0], r[1]) || 1; r = [r[0] / rl, r[1] / rl, 0];
    const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
    this.eye = eye; this.f = f; this.r = r; this.u = u; this.at = eye.at;
    this.cx = this.w >> 1; this.cy = this.h >> 1;
  }

  /** Start a frame from an eye and a full attitude: forward, right, up (unit vectors). */
  beginBasis(at, f, r, u) {
    if (!this.rec) { this.color.fill(0); this.depth.fill(0); }
    this.hit = null; this.hitIz = 0;
    this.at = at; this.f = f; this.r = r; this.u = u;
    this.cx = this.w >> 1; this.cy = this.h >> 1;
  }

  /**
   * Whether anything shows through the frame: a pixel nothing has been drawn on (alpha 0), where glass, a window or a
   * door open to space was left out, or a hole in a texture. Stops at the first.
   */
  seeThrough() {
    const c = this.color;
    for (let k = 0, n = c.length; k < n; k++) if (c[k] < 0x1000000) return true;
    return false;
  }

  /** Move the camera without clearing the frame: the same eye seen from another object's own frame. */
  look(at, f, r, u) { this.at = at; this.f = f; this.r = r; this.u = u; }

  /** A ship-frame point in view space: [right, up, forward]. */
  view(p) {
    const a = this.at, dx = p[0] - a[0], dy = p[1] - a[1], dz = p[2] - a[2], r = this.r, u = this.u, f = this.f;
    return [dx * r[0] + dy * r[1] + dz * r[2], dx * u[0] + dy * u[1] + dz * u[2], dx * f[0] + dy * f[1] + dz * f[2]];
  }

  /** Where a ship-frame point lands on screen, or null behind the eye. */
  project(p) {
    const v = this.view(p);
    if (v[2] < NEAR) return null;
    return { x: this.w / 2 + (this.focal * v[0]) / v[2], y: this.h / 2 - (this.focal * v[1]) / v[2], z: v[2] };
  }

  /**
   * A convex polygon (ship-frame points, each optionally with a texel
   * [u, v]) in one material: { tex: { w, h, data: Uint32Array, wrap }, shade },
   * { color: packed }, or { detail: { w, h, data: Uint8Array (128 is 1) }, tint: [r, g, b] } (a grayscale detail
   * laid over a color, wrapping; and optionally `detail2: { w, h (powers of two), data }` with `d2m: [a, b, c, d, e, f]`, a second grain
   * laid over that at its own scale and turn: the texel (u, v) of the first is (a u + b v + e, c u + d v + f) in the second, so the
   * two repeat out of step). `id` is reported if it ends up under the crosshair.
   */
  poly(pts, uvs, mat, id = null) {
    // into view space, then clip against the near plane, carrying the texels along
    let P = pts.map((p, i) => { const v = this.view(p); return [v[0], v[1], v[2], uvs ? uvs[i][0] : 0, uvs ? uvs[i][1] : 0]; });
    if (P.every((v) => v[2] < NEAR)) return;
    if (P.some((v) => v[2] < NEAR)) {
      const out = [];
      for (let i = 0; i < P.length; i++) {
        const A = P[i], B = P[(i + 1) % P.length];
        if (A[2] >= NEAR) out.push(A);
        if ((A[2] >= NEAR) !== (B[2] >= NEAR)) { const s = (NEAR - A[2]) / (B[2] - A[2]); out.push(A.map((v, k) => v + (B[k] - v) * s)); }
      }
      P = out;
      if (P.length < 3) return;
    }
    const hw = this.w / 2, hh = this.h / 2;
    const F = this.focal, S = P.map(([x, y, z, u, v]) => { const iz = 1 / z; return [hw + F * x * iz, hh - F * y * iz, iz, u * iz, v * iz]; });
    // quick reject off screen
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of S) { if (s[0] < x0) x0 = s[0]; if (s[0] > x1) x1 = s[0]; if (s[1] < y0) y0 = s[1]; if (s[1] > y1) y1 = s[1]; }
    if (x1 < 0 || y1 < 0 || x0 >= this.w || y0 >= this.h) return;
    for (let i = 1; i < S.length - 1; i++) this.tri(S[0], S[i], S[i + 1], mat, id);
  }

  tri(a, b, c, mat, id) {
    if (this.rec) return this.recTri(a, b, c, mat, id);
    this.fills++;
    let area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) return;
    if (area < 0) { const t = b; b = c; c = t; area = -area; }
    const w = this.w, h = this.h;
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), maxX = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), maxY = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    if (minX > maxX || minY > maxY) return;
    // edge functions: e0 for edge b→c (weight of a), e1 for c→a (weight of b); each linear in x and y
    const e0dx = -(c[1] - b[1]), e1dx = -(a[1] - c[1]), e2dx = -(b[1] - a[1]);
    const ia = 1 / area;
    const color = this.color, depth = this.depth;
    const dtl = mat.detail, tex = mat.tex || dtl, flat = mat.color;
    const tw = tex ? tex.w : 0, th = tex ? tex.h : 0, td = tex ? tex.data : null, wrap = tex ? !!tex.wrap || !!dtl : false;
    const d2 = dtl && mat.detail2 ? mat.detail2 : null, d2d = d2 ? d2.data : null, d2m = d2 ? mat.d2m : null, D0 = d2 ? d2m[0] : 0, D1 = d2 ? d2m[1] : 0, D2 = d2 ? d2m[2] : 0, D3 = d2 ? d2m[3] : 0, D4 = d2 ? d2m[4] + (1 << 22) : 0, D5 = d2 ? d2m[5] + (1 << 22) : 0, // (the offsets lifted clear of zero: `| 0` then floors)
      d2w = d2 ? d2.w - 1 : 0, d2s = d2 ? Math.log2(d2.w) : 0;
    const tr = dtl ? mat.tint[0] / 128 : 0, tg = dtl ? mat.tint[1] / 128 : 0, tb = dtl ? mat.tint[2] / 128 : 0;
    const sh = Math.round((mat.shade ?? 1) * 256);
    const cx = this.cx, cy = this.cy;
    const EPS = -1e-4;
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5, px0 = minX + 0.5;
      let e0 = (c[0] - b[0]) * (py - b[1]) - (c[1] - b[1]) * (px0 - b[0]);
      let e1 = (a[0] - c[0]) * (py - c[1]) - (a[1] - c[1]) * (px0 - c[0]);
      let e2 = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px0 - a[0]);
      let k = y * w + minX;
      for (let x = minX; x <= maxX; x++, k++, e0 += e0dx, e1 += e1dx, e2 += e2dx) {
        if (e0 * ia < EPS || e1 * ia < EPS || e2 * ia < EPS) continue;
        const w0 = e0 * ia, w1 = e1 * ia, w2 = 1 - w0 - w1;
        const iz = w0 * a[2] + w1 * b[2] + w2 * c[2];
        if (iz <= depth[k]) continue;
        let px;
        let tu = 0, tv = 0;
        if (td) {
          tu = (w0 * a[3] + w1 * b[3] + w2 * c[3]) / iz;
          tv = (w0 * a[4] + w1 * b[4] + w2 * c[4]) / iz;
          let ix = tu | 0, iy = tv | 0;
          if (wrap) { ix %= tw; if (ix < 0) ix += tw; iy %= th; if (iy < 0) iy += th; }
          else { if (ix < 0) ix = 0; else if (ix >= tw) ix = tw - 1; if (iy < 0) iy = 0; else if (iy >= th) iy = th - 1; }
          if (dtl) {
            let dd = td[iy * tw + ix];
            if (d2d) dd = (dd * d2d[((((D2 * tu + D3 * tv + D5) | 0) & d2w) << d2s) + (((D0 * tu + D1 * tv + D4) | 0) & d2w)]) >> 7;
            px = 0xff000000 | (Math.min(255, (tb * dd) | 0) << 16) | (Math.min(255, (tg * dd) | 0) << 8) | Math.min(255, (tr * dd) | 0);
            depth[k] = iz; color[k] = px;
            if (x === cx && y === cy) this.hit = { id, u: tu, v: tv, z: 1 / iz };
            continue;
          }
          const t = td[iy * tw + ix];
          if ((t >>> 24) < 128) continue; // a hole: a door, a window, an empty corner of a sprite
          px = sh === 256 ? t | 0xff000000
            : sh < 256 ? 0xff000000 | ((((t >>> 16) & 255) * sh >> 8) << 16) | ((((t >>> 8) & 255) * sh >> 8) << 8) | (((t & 255) * sh) >> 8)
              : 0xff000000 | (Math.min(255, ((t >>> 16) & 255) * sh >> 8) << 16) | (Math.min(255, ((t >>> 8) & 255) * sh >> 8) << 8) | Math.min(255, ((t & 255) * sh) >> 8); // brighter than drawn, as under floodlights
        } else px = flat;
        depth[k] = iz;
        color[k] = px;
        if (x === cx && y === cy) this.hit = { id, u: tu, v: tv, z: 1 / iz };
      }
    }
  }

  /**
   * A triangle written down for the card (record mode): what tri() would fill, the same screen corners, and its pick at the crosshair's pixel worked out here as tri() would leave it
   * (the nearest there, a hole in a texture not counted), so lookAt() names the same thing. A material the card does not draw (a detail grain: the flight's ground) marks the record.
   */
  recTri(a, b, c, mat, id) {
    let area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) return;
    if (area < 0) { const t = b; b = c; c = t; area = -area; }
    const w = this.w, h = this.h;
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), maxX = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), maxY = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    if (minX > maxX || minY > maxY) return;
    this.rec.tri(a, b, c, mat, id);
    const cx = this.cx, cy = this.cy;
    if (cx < minX || cx > maxX || cy < minY || cy > maxY) return;
    const s = sampleTri(a, b, c, area, mat, cx + 0.5, cy + 0.5);
    if (s && s.iz > this.hitIz) { this.hitIz = s.iz; this.hit = { id, u: s.u, v: s.v, z: 1 / s.iz }; }
  }

  /** The recorded triangles filled on the processor after all (the card would not take the frame): the same picture tri() would have made, and the same pick. */
  replay() {
    const rec = this.rec;
    this.rec = null;
    this.color.fill(0); this.depth.fill(0);
    this.hit = null; this.hitIz = 0;
    if (!rec) return;
    const L = rec.list;
    for (let i = 0; i < L.length; i += 4) this.tri(L[i], L[i + 1], L[i + 2], L[i + 3], rec.ids ? rec.ids[i >> 2] : null);
    if (rec.fx && rec.fx.length) plotFx(this, rec.fx); // (a fight's flashes after the triangles, as render.js plots them)
  }
}

/**
 * A fight's flashes (render.js fxPrims: tracers, blasts, grenades, muzzle flashes) plotted into the raster's color against its depth, as they always were: each point or disc pixel
 * written where its 1/z is no farther than what is there (less 1e-4), the depth itself left as it is (a flash hides nothing), later ones over earlier ones. The primitives:
 * { k: 0, x, y, iz, c } a pixel (x, y whole and on the picture); { k: 1, xa, xb, ya, yb, px, py, r2, iz, c0, c1, c2 } a disc: every pixel (x, y) of the box with
 * dd = ((x - px)^2 + (y - py)^2) / r2 at most 1, c0 where dd < 0.25, c1 where dd < 0.7, else c2. The card draws the same list (interior-gl.js fx).
 */
export function plotFx(R, L) {
  const w = R.w, col = R.color, dep = R.depth;
  for (const e of L) {
    if (e.k === 0) { const i = e.y * w + e.x; if (e.iz >= dep[i] - 1e-4) col[i] = e.c; continue; }
    for (let y = e.ya; y <= e.yb; y++) for (let x = e.xa; x <= e.xb; x++) {
      const dd = ((x - e.px) ** 2 + (y - e.py) ** 2) / e.r2;
      if (dd > 1) continue;
      const i = y * w + x;
      if (e.iz >= dep[i] - 1e-4) col[i] = dd < 0.25 ? e.c0 : dd < 0.7 ? e.c1 : e.c2;
    }
  }
}

/**
 * What tri() leaves at one pixel center (px, py) of a triangle (its corners in tri()'s order, area > 0), or null: outside it, or a hole in its texture. { iz, u, v }.
 */
export function sampleTri(a, b, c, area, mat, px, py) {
  const ia = 1 / area, EPS = -1e-4;
  const w0 = ((c[0] - b[0]) * (py - b[1]) - (c[1] - b[1]) * (px - b[0])) * ia, w1 = ((a[0] - c[0]) * (py - c[1]) - (a[1] - c[1]) * (px - c[0])) * ia, e2 = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) * ia;
  if (w0 < EPS || w1 < EPS || e2 < EPS) return null;
  const w2 = 1 - w0 - w1, iz = w0 * a[2] + w1 * b[2] + w2 * c[2];
  const dtl = mat.detail, tex = mat.tex || dtl;
  if (!tex) return { iz, u: 0, v: 0 };
  const u = (w0 * a[3] + w1 * b[3] + w2 * c[3]) / iz, v = (w0 * a[4] + w1 * b[4] + w2 * c[4]) / iz;
  if (dtl) return { iz, u, v };
  const tw = tex.w, th = tex.h;
  let ix = u | 0, iy = v | 0;
  if (tex.wrap) { ix %= tw; if (ix < 0) ix += tw; iy %= th; if (iy < 0) iy += th; }
  else { if (ix < 0) ix = 0; else if (ix >= tw) ix = tw - 1; if (iy < 0) iy = 0; else if (iy >= th) iy = th - 1; }
  if ((tex.data[iy * tw + ix] >>> 24) < 128) return null;
  return { iz, u, v };
}

/**
 * A frame's triangles written down for the card (Raster record mode): list holds [a, b, c, mat] per triangle (screen corners [x, y, 1/z, u/z, v/z] in tri()'s order, area > 0), ids their picks;
 * hull holds the hull's flat triangles seen through the glass (src/render/hull3d.js renderShip o.rec: [a, b, c, color] with corners [x, y, z]); fx a fight's flashes (plotFx's primitives,
 * drawn after the triangles); cpuOnly is set by a material the card does not draw.
 */
export class InteriorRecord {
  constructor() { this.list = []; this.ids = []; this.hull = []; this.fx = []; this.cpuOnly = false; }
  clear() { this.list.length = 0; this.ids.length = 0; this.hull.length = 0; this.fx = []; this.cpuOnly = false; }
  tri(a, b, c, mat, id) { if (mat.detail) this.cpuOnly = true; this.list.push(a, b, c, mat); this.ids.push(id); }
  get count() { return this.list.length >> 2; }
}
