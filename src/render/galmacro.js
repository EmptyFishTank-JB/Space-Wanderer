// The galaxy map's picture of the whole Milky Way (the spec's macro layer), on the Canvas 2D the map is drawn with:
// the galaxy's shape from its baked top-down map (galaxyMap(): R the stars' base density, G the arms, B the dust)
// as seen on the z = 0 plane from the map's camera (each row of the window cast to the plane, the map's light read
// there: a warm yellow-white core and bar, blue-white arms, the dust lanes dark), and a fixed cloud of points drawn from
// the same density (sparkle, and the disk's thickness seen edge-on), all into one ImageData at the UI's resolution. The
// layer's micro stars, their stems and the lanes go into the same picture (additive), and the whole is laid over the
// map's grid in one drawImage. The picture of the galaxy is kept while the camera is still.
import { MW, galaxyMap, heightFalloff, galaxyModel } from '../space/milkyway.js';
import { seedRng, rand, hashString } from '../sim/rng.js';
import { FOC } from '../flight/galview.js';

const WARM = [1.0, 0.8, 0.56], BLUE = [0.6, 0.74, 1.0];
const smooth01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

const TEXS = new Map(); // (one a version of the map: milkyway.js galaxyModel)
/**
 * The map's light as a texture: the baked map turned to color (core and bar warm, arms blue-white, dust darkening
 * both), tone-mapped to 0..1, and halved down level by level (so a zoomed-out view reads its average, not its noise):
 * { levels: [{ n, data (Float32 RGB) }], texel (ly, at the finest) }.
 */
export function macroTexture() {
  const TEX = TEXS.get(galaxyModel());
  if (TEX) return TEX;
  const M = galaxyMap(), N = M.size, d = M.data, L0 = new Float32Array(N * N * 3);
  for (let i = 0; i < N * N; i++) {
    const R = d[i * 4] / 255, G = d[i * 4 + 1] / 255, B = d[i * 4 + 2] / 255, dust = 1 - 0.8 * Math.min(1, B * 1.4);
    // (the old stars' warm light rising steeply into the bulge and the bar; the arms' young blue-white over the disk)
    const warm = R ** 1.4 * 1.25, blue = G * 0.62;
    for (let c = 0; c < 3; c++) L0[i * 3 + c] = 1 - Math.exp(-(WARM[c] * warm + BLUE[c] * blue) * dust * 1.1);
  }
  const levels = [{ n: N, data: L0 }];
  for (let n = N >> 1; n >= 4; n >>= 1) {
    const up = levels[levels.length - 1], src = up.data, m = up.n, out = new Float32Array(n * n * 3);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) {
      const a = ((2 * y) * m + 2 * x) * 3 + c;
      out[(y * n + x) * 3 + c] = (src[a] + src[a + 3] + src[a + m * 3] + src[a + m * 3 + 3]) / 4;
    }
    levels.push({ n, data: out });
  }
  const T = { levels, texel: MW.mapSize / N };
  TEXS.set(galaxyModel(), T);
  return T;
}

/**
 * The proxy points: `n` points drawn from the galaxy's density, the same every time (its own seed): where on the map
 * by the map's light (the arms' and the core's, less in the dust), in height by the disk's falloff there (thin in the
 * arms, thick in the bulge, a share in the thick disk), each a color and a brightness. { n, pos (Float32: x, y, z),
 * col (Float32: r, g, b, 0..1) }.
 */
export function samplePoints(n = 24000, seed = 'milky-way-v1|map-points') {
  const M = galaxyMap(), N = M.size, d = M.data, cdf = new Float64Array(N * N);
  let tot = 0;
  for (let i = 0; i < N * N; i++) { const R = d[i * 4] / 255, G = d[i * 4 + 1] / 255, B = d[i * 4 + 2] / 255; tot += (R + 0.7 * G) * (1 - 0.6 * B); cdf[i] = tot; }
  const st = seedRng(hashString(seed)), pos = new Float32Array(n * 3), col = new Float32Array(n * 3), px = MW.mapSize / N;
  for (let k = 0; k < n; k++) {
    const u = rand(st) * tot;
    let lo = 0, hi = N * N - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < u) lo = m + 1; else hi = m; }
    const i = lo % N, j = (lo / N) | 0;
    const x = MW.core[0] + (i + rand(st)) * px - MW.mapSize / 2, y = MW.core[1] + (j + rand(st)) * px - MW.mapSize / 2;
    // the height: the thin disk's scale here (550 ly in the arms, out to 5,000 in the bulge), or the thick disk's
    const r2 = (x - MW.core[0]) ** 2 + (y - MW.core[1]) ** 2, bf = Math.exp(-r2 / (MW.bulgeR * MW.bulgeR));
    const thin = MW.thinHalfH + (MW.bulgeHalfH - MW.thinHalfH) * bf, thickShare = (MW.thickK * MW.thickH) / (MW.thickK * MW.thickH + thin);
    const h = rand(st) < thickShare ? MW.thickH : thin, z = (rand(st) < 0.5 ? -1 : 1) * -h * Math.log(Math.max(1e-6, rand(st)));
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    // (warm in the bulge, blue-white out in the disk, a few red; each dimmer where they crowd, so the core's glow is
    // the backdrop's and the sparkle is the arms')
    const R = d[lo * 4] / 255, b = (0.12 + 0.88 * rand(st) ** 5) / (1 + 3 * R), tint = rand(st);
    for (let c = 0; c < 3; c++) col[k * 3 + c] = b * (tint < 0.08 ? [1, 0.6, 0.42][c] : tint > 0.75 ? 1 : WARM[c] + (BLUE[c] - WARM[c]) * (1 - bf));
  }
  return { n, pos, col };
}
const PTS = new Map();
/** The map's proxy points, made once a version of the map. */
export const macroPoints = () => PTS.get(galaxyModel()) || (PTS.set(galaxyModel(), samplePoints()), PTS.get(galaxyModel()));

/**
 * Sample a level of the texture (bilinear) at texel coordinates (fx, fy), adding k times it into out[0..2]. Outside the
 * map nothing; the map's edge texels are dark, so clamping to them reads as dark beyond.
 */
function addSample(D, n, fx, fy, k, out) {
  if (!(fx > -1 && fy > -1 && fx < n && fy < n)) return;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  const xa = x0 < 0 ? 0 : x0, xb = x0 + 1 > n - 1 ? n - 1 : x0 + 1, ya = y0 < 0 ? 0 : y0, yb = y0 + 1 > n - 1 ? n - 1 : y0 + 1;
  const a = (ya * n + xa) * 3, b = (ya * n + xb) * 3, e = (yb * n + xa) * 3, g = (yb * n + xb) * 3;
  const w00 = (1 - tx) * (1 - ty) * k, w10 = tx * (1 - ty) * k, w01 = (1 - tx) * ty * k, w11 = tx * ty * k;
  out[0] += D[a] * w00 + D[b] * w10 + D[e] * w01 + D[g] * w11;
  out[1] += D[a + 1] * w00 + D[b + 1] * w10 + D[e + 1] * w01 + D[g + 1] * w11;
  out[2] += D[a + 2] * w00 + D[b + 2] * w10 + D[e + 2] * w01 + D[g + 2] * w11;
}

/**
 * The galaxy's picture into `buf` (RGBA, w × h, the window from (x0, y0) in UI units), seen from the view v
 * (src/flight/galview.js mapView): the plane cast row by row (a row's rays all meet the plane at one distance, so its
 * level of detail and its brightness, more where the plane is seen edge-on, are the row's), then the points added.
 * alpha: the layer's strength. Overwrites the buffer.
 */
export function renderMacro(buf, w, h, v, x0, y0, alpha) {
  const T = macroTexture(), maxL = T.levels.length - 1, s = new Float64Array(3);
  const { C, f, r, u, cx, cy } = v;
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, w * h);
  u32.fill(0xff000000);
  if (alpha <= 0.003) return;
  // (close in, the map's 195 ly texels are a wash, so dimmer; the whole galaxy at its full light)
  const expo = 0.3 + 0.7 * smooth01((v.dist - 2000) / 28000);
  // (faint, far behind the stars close in, half as fine: every other pixel of every other row, each a 2 × 2 block)
  const step = alpha < 0.35 ? 2 : 1;
  for (let j = 0; j < h; j += step) {
    if (step === 2 && j + 1 < h) u32.fill(0xff000000, (j + 1) * w, (j + 2) * w); // (the row under it, copied from it at the end)
    const sy = (y0 + j + 0.5 - cy) / FOC, dz = f[2] - sy * u[2];
    const t = -C[2] / dz;
    if (!(t > 0) || !Number.isFinite(t)) continue;
    // where the row's left end meets the plane, the step a pixel along it, and the step to the next row (for the level)
    const sx0 = (x0 + 0.5 - cx) / FOC, bx = f[0] - sy * u[0], by = f[1] - sy * u[1];
    const hx0 = C[0] + t * (bx + sx0 * r[0]), hy0 = C[1] + t * (by + sx0 * r[1]), stx = (t * r[0]) / FOC, sty = (t * r[1]) / FOC;
    const sy2 = sy + 1 / FOC, dz2 = f[2] - sy2 * u[2], t2 = -C[2] / dz2;
    const mx = (x0 + w / 2 + 0.5 - cx) / FOC;
    const across = t2 > 0 ? Math.hypot(C[0] + t2 * (f[0] - sy2 * u[0] + mx * r[0]) - (C[0] + t * (bx + mx * r[0])), C[1] + t2 * (f[1] - sy2 * u[1] + mx * r[1]) - (C[1] + t * (by + mx * r[1]))) : 1e9;
    const foot = Math.max(t / FOC, Math.min(across, 1e7)), lod = Math.max(0, Math.min(maxL, Math.log2(foot / T.texel) + 0.5));
    // (the two levels either side blended only through the middle of the step between them: one read a pixel elsewhere)
    const l0 = Math.floor(lod), l1 = Math.min(maxL, l0 + 1), lt = l1 === l0 ? 0 : smooth01((lod - l0 - 0.3) / 0.4);
    // seen edge-on, the disk is brighter (a longer path through it)
    const dl = Math.hypot(bx + mx * r[0], by + mx * r[1], dz), sinT = Math.abs(dz) / dl;
    const gain = alpha * expo * Math.min(2, Math.max(1, 0.5 / Math.max(sinT, 0.05))) * 255;
    // the row in each level's texel coordinates: a start and a step a pixel
    const A = T.levels[l0], B = T.levels[l1], ka = A.n / MW.mapSize, kb = B.n / MW.mapSize;
    let ax = (hx0 - MW.core[0]) * ka + A.n / 2 - 0.5, ay = (hy0 - MW.core[1]) * ka + A.n / 2 - 0.5;
    let bx2 = (hx0 - MW.core[0]) * kb + B.n / 2 - 0.5, by2 = (hy0 - MW.core[1]) * kb + B.n / 2 - 0.5;
    const dax = stx * ka, day = sty * ka, dbx = stx * kb, dby = sty * kb, wa = (1 - lt) * gain, wb = lt * gain;
    // only the stretch of the row over the map (its line's run inside the square, in the finer level's texels)
    let i0 = 0, i1 = w - 1;
    for (const [p0, dp] of [[ax, dax], [ay, day]]) {
      if (Math.abs(dp) < 1e-12) { if (!(p0 > -1 && p0 < A.n)) { i0 = 1; i1 = 0; } continue; }
      const ia = (-1 - p0) / dp, ib = (A.n - p0) / dp;
      i0 = Math.max(i0, Math.floor(Math.min(ia, ib))); i1 = Math.min(i1, Math.ceil(Math.max(ia, ib)));
    }
    if (i0 > i1) continue;
    if (step === 2) i0 -= i0 & 1;
    ax += dax * i0; ay += day * i0; bx2 += dbx * i0; by2 += dby * i0;
    const D = A.data, n = A.n, sax = dax * step, say = day * step, sbx = dbx * step, sby = dby * step;
    for (let i = i0, o = (j * w + i0) * 4; i <= i1; i += step, o += 4 * step, ax += sax, ay += say, bx2 += sbx, by2 += sby) {
      if (wb > 0) {
        s[0] = s[1] = s[2] = 0;
        addSample(D, n, ax, ay, wa, s);
        addSample(B.data, B.n, bx2, by2, wb, s);
        buf[o] = s[0]; buf[o + 1] = s[1]; buf[o + 2] = s[2];
      } else {
        // (one level: the bilinear read written out here, the common case)
        if (!(ax > -1 && ay > -1 && ax < n && ay < n)) continue;
        const x0 = Math.floor(ax), y0 = Math.floor(ay), tx = ax - x0, ty = ay - y0;
        const xa = x0 < 0 ? 0 : x0, xb = x0 + 1 > n - 1 ? n - 1 : x0 + 1, ya = y0 < 0 ? 0 : y0, yb = y0 + 1 > n - 1 ? n - 1 : y0 + 1;
        const a = (ya * n + xa) * 3, b = (ya * n + xb) * 3, e = (yb * n + xa) * 3, g = (yb * n + xb) * 3;
        const w00 = (1 - tx) * (1 - ty) * wa, w10 = tx * (1 - ty) * wa, w01 = (1 - tx) * ty * wa, w11 = tx * ty * wa;
        buf[o] = D[a] * w00 + D[b] * w10 + D[e] * w01 + D[g] * w11;
        buf[o + 1] = D[a + 1] * w00 + D[b + 1] * w10 + D[e + 1] * w01 + D[g + 1] * w11;
        buf[o + 2] = D[a + 2] * w00 + D[b + 2] * w10 + D[e + 2] * w01 + D[g + 2] * w11;
      }
      if (step === 2 && i + 1 < w) u32[(o >> 2) + 1] = u32[o >> 2];
    }
    if (step === 2 && j + 1 < h) u32.copyWithin((j + 1) * w, j * w, (j + 1) * w);
  }
  // the points: projected as the stars are, each added where it falls
  // (zoomed far out many fall on each pixel: each the fainter, so they sparkle and don't burn the disk white)
  const P = macroPoints(), pos = P.pos, col = P.col, pg = alpha * 190 * Math.min(1, (20000 / v.dist) ** 0.9);
  for (let k = 0; k < P.n; k++) {
    const d0 = pos[k * 3] - C[0], d1 = pos[k * 3 + 1] - C[1], d2 = pos[k * 3 + 2] - C[2], z = d0 * f[0] + d1 * f[1] + d2 * f[2];
    if (z < 1) continue;
    const X = Math.floor(cx + (FOC * (d0 * r[0] + d1 * r[1] + d2 * r[2])) / z - x0), Y = Math.floor(cy - (FOC * (d0 * u[0] + d1 * u[1] + d2 * u[2])) / z - y0);
    if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
    const o = (Y * w + X) * 4;
    buf[o] += col[k * 3] * pg; buf[o + 1] += col[k * 3 + 1] * pg; buf[o + 2] += col[k * 3 + 2] * pg;
  }
}

/** A canvas to put the picture through (an OffscreenCanvas where there is one). */
function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/**
 * The map's picture, frame by frame: layer.begin(v, alpha) → the raster ({ data, w, h, x0, y0 }) with the galaxy in it
 * (drawn again only when the camera, the window or the strength changed), for the stars to be added to; layer.end(ctx)
 * lays it over what's drawn (added to it: black adds nothing). Every pixel is opaque (alpha 255) so nothing is lost to
 * premultiplying.
 */
export function mapLayer() {
  let cv = null, g = null, img = null, macro = null, key = '', at = null;
  return {
    begin(v, alpha) {
      const w = Math.max(1, Math.round(v.MW)), h = Math.max(1, Math.round(v.bottom - v.top));
      if (!cv || cv.width !== w || cv.height !== h) { cv = makeCanvas(w, h); g = cv.getContext('2d'); img = g.createImageData(w, h); macro = new Uint8ClampedArray(w * h * 4); key = ''; }
      const k = [...v.C, ...v.f, ...v.u, v.cx, v.cy, w, h, alpha.toFixed(3), galaxyModel()].map((x) => (typeof x === 'number' ? x.toFixed(4) : x)).join(',');
      if (k !== key) { renderMacro(macro, w, h, v, 0, v.top, alpha); key = k; }
      img.data.set(macro);
      at = { data: img.data, w, h, x0: 0, y0: v.top };
      return at;
    },
    end(ctx) {
      if (!at) return;
      g.putImageData(img, 0, 0);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(cv, at.x0, at.y0);
      ctx.restore();
    },
  };
}

// ───────── drawing into the raster (additive: each adds its light to what's there) ─────────
/**
 * The card's smooth pixel (stage 3, a raster with .smooth): a pixel's light as a square SPLAT pixels across at its exact place, its light
 * shared by the pixels it overlaps. Half a pixel: crisp in one pixel while it is within a quarter of a pixel's middle (most of the time,
 * so the stars keep the pixel look), shared between two (or four) only as it crosses over, so a turning map moves its stars smoothly and
 * none of them twinkles; at 2X it is exactly one of the canvas's pixels.
 */
export const SPLAT = 0.5;
/** A pixel (UI units, as the map's projection gives them), color [r, g, b] 0..255 times a. */
export function addPx(R, x, y, c, a = 1) {
  const X = Math.floor(x) - R.x0, Y = Math.floor(y) - R.y0;
  if (X < 0 || Y < 0 || X >= R.w || Y >= R.h) return;
  if (R.gpu && R.gpu.isGeoRec) return R.smooth ? R.gpu.box(x - SPLAT / 2, y - SPLAT / 2, SPLAT, SPLAT, c, a / (SPLAT * SPLAT)) : R.gpu.px(X + R.x0, Y + R.y0, c, a); // (the card's recording of the same raster: its pixels, added where it is laid on; smooth, stage 3: a pixel's light at its exact place, see SPLAT)
  const o = (Y * R.w + X) * 4, d = R.data;
  d[o] += c[0] * a; d[o + 1] += c[1] * a; d[o + 2] += c[2] * a;
}
/** A square of n × n pixels centered on (x, y). */
export function addDot(R, x, y, c, a = 1, n = 1) {
  const h = (n - 1) / 2;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) addPx(R, x - h + i, y - h + j, c, a);
}
/**
 * A disc of radius r (px) centered on (x, y), soft at its rim: each pixel the share of it the disc covers, r + 0.5 - its distance
 * (so a radius of half a pixel is the one pixel, as addPx). Pixels are the map's own units, so it is the same at any resolution.
 */
export function addDisc(R, x, y, c, a = 1, r = 0.5) {
  if (r <= 0.5) return addPx(R, x, y, c, a);
  const x0 = Math.floor(x - r), x1 = Math.floor(x + r), y0 = Math.floor(y - r), y1 = Math.floor(y + r);
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
    const k = Math.min(1, r + 0.5 - Math.hypot(i + 0.5 - x, j + 0.5 - y));
    if (k > 0.02) addPx(R, i, j, c, a * k);
  }
}
/** A line a pixel wide (no smoothing), as the map's own are. */
export function addLine(R, x0, y0, x1, y1, c, a = 1) {
  if (R.gpu && R.gpu.isGeoRec) return R.gpu.hard(x0, y0, x1, y1, c, a); // (a pixel line: the card's, between the same pixels)
  const n = Math.min(4000, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  if (n === 0) return addPx(R, x0, y0, c, a);
  const dx = (x1 - x0) / n, dy = (y1 - y0) / n, d = R.data, w = R.w, h = R.h, cr = c[0] * a, cg = c[1] * a, cb = c[2] * a;
  let x = x0 + 0.5 - R.x0, y = y0 + 0.5 - R.y0;
  for (let i = 0; i <= n; i++, x += dx, y += dy) {
    const X = Math.floor(x), Y = Math.floor(y);
    if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
    const o = (Y * w + X) * 4;
    d[o] += cr; d[o + 1] += cg; d[o + 2] += cb;
  }
}
