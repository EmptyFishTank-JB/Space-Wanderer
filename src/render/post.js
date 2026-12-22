// The graphics settings' effects (src/render/graphics.js), each a pass over a frame's pixels: RGBA bytes (a Raster's
// `bytes`, or an ImageData's `data`), w × h, and for the ones that need it the depth the rasterizer left (1/z in
// meters, 0 where nothing was drawn: the sky, or the glass a room looks out through). Plain loops over typed arrays,
// no DOM, so they run the same in a test. `scratch` is any object the caller keeps from frame to frame: a pass keeps
// its working buffers on it, made once for a size. `scale` in an options object is the render scale, so an effect
// reaches as far across the picture at any scale.
//
// Depth effects run in the rasterizers, before their frame is put on the canvas (fog, depth of field, light shafts in
// the flight renderer, src/flight/render-post.js; fog and ambient occlusion on foot, src/walk/render.js); picture
// effects run on the finished picture in src/render/app.js (bloom, anti-aliasing, sharpening), so they see the
// glows and flashes drawn on the canvas too.

const buf = (scratch, name, Type, n) => { let b = scratch[name]; if (!b || b.length < n) b = scratch[name] = new Type(n); return b; };
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** A pixel's brightness, 0..255 (bytes at i). */
const lumaAt = (B, i) => (B[i] * 77 + B[i + 1] * 150 + B[i + 2] * 29) >> 8;

/**
 * Fog: each solid pixel mixed toward the fog's color by how far it is, nothing nearer than `near` (m), the whole
 * `max` at `far` and beyond, along t^power between. The sky (depth 0) is left alone (the sky's own color is its haze
 * already), and so is any pixel `keep` marks (a Uint8Array, 1 to leave it: the worlds in flight, hazed already by
 * their faces). o: { color, near, far, max, power, keep }.
 */
export function fogPass(bytes, depth, w, h, o, scratch = {}) {
  const { color, near = 0, far, max = 1, power = 1, keep = null } = o;
  if (!(max > 0) || !(far > near)) return 0;
  const lut = buf(scratch, 'fogLut', Float32Array, 257);
  for (let i = 0; i <= 256; i++) lut[i] = max * (i / 256) ** power;
  const span = far - near, cr = color[0], cg = color[1], cb = color[2];
  let n = 0;
  for (let k = 0, i = 0, N = w * h; k < N; k++, i += 4) {
    const iz = depth[k];
    if (iz <= 0 || (keep && keep[k])) continue;
    const t = (1 / iz - near) / span;
    if (t <= 0) continue;
    const f = lut[t >= 1 ? 256 : (t * 256) | 0];
    bytes[i] += (cr - bytes[i]) * f; bytes[i + 1] += (cg - bytes[i + 1]) * f; bytes[i + 2] += (cb - bytes[i + 2]) * f;
    n++;
  }
  return n;
}

/**
 * Where each full-size column and row falls in a copy b times smaller (lw × lh): its two nearest blocks each way and
 * how far between them, for reading the copy back smoothly (made once for a size, kept on scratch).
 */
function upTables(scratch, w, h, b) {
  const key = `${w}x${h}/${b}`, ups = (scratch.ups ||= {});
  if (ups[key]) return ups[key];
  const lw = Math.ceil(w / b), lh = Math.ceil(h / b), axis = (n, ln) => {
    const i0 = new Int32Array(n), i1 = new Int32Array(n), a = new Float32Array(n), cell = new Int32Array(n);
    for (let x = 0; x < n; x++) {
      const f = Math.max(0, (x + 0.5) / b - 0.5), c0 = Math.min(ln - 1, f | 0);
      i0[x] = c0; i1[x] = Math.min(ln - 1, c0 + 1); a[x] = Math.min(1, f - c0); cell[x] = (x / b) | 0;
    }
    return { i0, i1, a, cell };
  };
  return (ups[key] = { lw, lh, X: axis(w, lw), Y: axis(h, lh) });
}
/** The picture averaged into blocks of b × b pixels (a smaller copy, three floats a block; those at the edges smaller). */
function shrink(bytes, w, h, b, out, T) {
  const { lw, lh, X, Y } = T;
  out.fill(0, 0, lw * lh * 3);
  for (let y = 0; y < h; y++) {
    const row = Y.cell[y] * lw;
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      const q = (row + X.cell[x]) * 3;
      out[q] += bytes[i]; out[q + 1] += bytes[i + 1]; out[q + 2] += bytes[i + 2];
    }
  }
  for (let gy = 0; gy < lh; gy++) for (let gx = 0; gx < lw; gx++) {
    const inv = 1 / (Math.min(b, w - gx * b) * Math.min(b, h - gy * b)), q = (gy * lw + gx) * 3;
    out[q] *= inv; out[q + 1] *= inv; out[q + 2] *= inv;
  }
}
/** A box blur of radius r across a small copy (three floats a pixel), along x then y, `times` over. */
function blur(src, tmp, lw, lh, r, times) {
  const norm = 1 / (2 * r + 1);
  for (let t = 0; t < times; t++) {
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let d = -r; d <= r; d++) { const xx = x + d < 0 ? 0 : x + d >= lw ? lw - 1 : x + d; s += src[(y * lw + xx) * 3 + c]; }
      tmp[(y * lw + x) * 3 + c] = s * norm;
    }
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let d = -r; d <= r; d++) { const yy = y + d < 0 ? 0 : y + d >= lh ? lh - 1 : y + d; s += tmp[(yy * lw + x) * 3 + c]; }
      src[(y * lw + x) * 3 + c] = s * norm;
    }
  }
}

/**
 * Bloom: what's brighter than `threshold` (0..255) spills a soft glow round itself. The bright part is gathered into a
 * copy a quarter the picture's size (whatever the render scale), each block keeping its brightest (so a lamp a pixel
 * wide still glows), blurred there and added back over the picture, `k` strong. A pixel with nothing bright near it is
 * left exactly as it was. o: { k, threshold, passes, scale }.
 */
export function bloomPass(bytes, w, h, o = {}, scratch = {}) {
  const { k = 0.8, threshold = 190, passes = 2, scale = 1 } = o;
  const b = Math.max(2, Math.round(4 * scale)), U = upTables(scratch, w, h, b), { lw, lh, X, Y } = U;
  const L = buf(scratch, 'bloomL', Float32Array, lw * lh * 3), T = buf(scratch, 'bloomT', Float32Array, lw * lh * 3), E = buf(scratch, 'bloomE', Float32Array, lw * lh);
  const span = 1 / (255 - threshold);
  L.fill(0, 0, lw * lh * 3);
  let any = false;
  for (let y = 0; y < h; y++) {
    const row = Y.cell[y] * lw;
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      const l = lumaAt(bytes, i);
      if (l <= threshold) continue;
      const u = (l - threshold) * span, s = u * u, q = (row + X.cell[x]) * 3; // (squared: the brightest by far the most)
      if (bytes[i] * s > L[q]) L[q] = bytes[i] * s;
      if (bytes[i + 1] * s > L[q + 1]) L[q + 1] = bytes[i + 1] * s;
      if (bytes[i + 2] * s > L[q + 2]) L[q + 2] = bytes[i + 2] * s;
      any = true;
    }
  }
  if (!any) return 0;
  blur(L, T, lw, lh, 2, passes);
  for (let q = 0; q < lw * lh; q++) E[q] = L[q * 3] + L[q * 3 + 1] + L[q * 3 + 2];
  // back over the picture, between the copy's four nearest blocks (none of them lit: nothing to add)
  let n = 0;
  for (let y = 0; y < h; y++) {
    const r0 = Y.i0[y] * lw, r1 = Y.i1[y] * lw, ay = Y.a[y];
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      const qa = r0 + X.i0[x], qb = r0 + X.i1[x], qc = r1 + X.i0[x], qd = r1 + X.i1[x];
      if (E[qa] + E[qb] + E[qc] + E[qd] < 0.02) continue;
      // (the four blocks' weights, then each channel)
      const ax = X.a[x], wa = (1 - ax) * (1 - ay) * k, wb = ax * (1 - ay) * k, wc = (1 - ax) * ay * k, wd = ax * ay * k, a = qa * 3, bq = qb * 3, c = qc * 3, d = qd * 3;
      bytes[i] += L[a] * wa + L[bq] * wb + L[c] * wc + L[d] * wd;
      bytes[i + 1] += L[a + 1] * wa + L[bq + 1] * wb + L[c + 1] * wc + L[d + 1] * wd;
      bytes[i + 2] += L[a + 2] * wa + L[bq + 2] * wb + L[c + 2] * wc + L[d + 2] * wd;
      n++;
    }
  }
  return n;
}

/**
 * Depth of field: what's well in front of or behind the focus (m) blurred, more the farther it is from it (by default
 * twice the focus distance or half of it still sharp, the most blurred from 8 times; the sky, at infinity, the most);
 * `max` how far toward the blurred copy the most blurred goes. A pixel in focus is left exactly as it was.
 * o: { focus, max, scale, near (the ratio still sharp), full (the ratio blurred the most: growing linearly from `near`,
 * or with the ratio's logarithm if `log`), sky (false: the sky left sharp), keep (a mask:
 * 1 where a pixel's left alone) }.
 */
export function dofPass(bytes, depth, w, h, o, scratch = {}) {
  const { focus, max = 0.85, scale = 1, near = 2, full = 8, sky = true, keep = null, log = false } = o;
  if (!(focus > 0)) return 0;
  const b = Math.max(2, Math.round(2 * scale)), U = upTables(scratch, w, h, b), { lw, lh, X, Y } = U;
  const L = buf(scratch, 'dofL', Float32Array, lw * lh * 3), T = buf(scratch, 'dofT', Float32Array, lw * lh * 3);
  shrink(bytes, w, h, b, L, U);
  blur(L, T, lw, lh, 1, 2);
  const izF = 1 / focus;
  let n = 0;
  for (let y = 0; y < h; y++) {
    const r0 = Y.i0[y] * lw, r1 = Y.i1[y] * lw, ay = Y.a[y];
    for (let x = 0, k = y * w, i = k * 4; x < w; x++, k++, i += 4) {
      const iz = depth[k];
      if ((iz <= 0 && !sky) || (keep && keep[k])) continue;
      // how far out of focus: the distance's ratio to the focus's, either way, from `near` (still sharp) to `full`
      const r = iz <= 0 ? Infinity : iz < izF ? izF / iz : iz / izF;
      if (r <= near) continue;
      const c = r >= full ? max : max * (log ? Math.log(r / near) / Math.log(full / near) : (r - near) / (full - near)), ax = X.a[x], wa = (1 - ax) * (1 - ay), wb = ax * (1 - ay), wc = (1 - ax) * ay, wd = ax * ay;
      const a = (r0 + X.i0[x]) * 3, bq = (r0 + X.i1[x]) * 3, cc = (r1 + X.i0[x]) * 3, d = (r1 + X.i1[x]) * 3;
      bytes[i] += (L[a] * wa + L[bq] * wb + L[cc] * wc + L[d] * wd - bytes[i]) * c;
      bytes[i + 1] += (L[a + 1] * wa + L[bq + 1] * wb + L[cc + 1] * wc + L[d + 1] * wd - bytes[i + 1]) * c;
      bytes[i + 2] += (L[a + 2] * wa + L[bq + 2] * wb + L[cc + 2] * wc + L[d + 2] * wd - bytes[i + 2]) * c;
      n++;
    }
  }
  return n;
}

/**
 * Ambient occlusion: inside corners and creases darker, as less of the room's light reaches into them. From the depth
 * alone: round each pixel, pairs of points on opposite sides a hand's width away (`radius`, m) — on a flat surface
 * the pair's depths (as 1/z) average to the pixel's own, in a crease they're nearer — so a flat wall is never darkened,
 * and nothing is where a pair reaches onto something far in front (a person's outline doesn't shadow the wall behind).
 * Worked out on the picture's own grid (a block of scale × scale pixels at a time) and smoothed. o: { focal, radius,
 * k, scale }.
 */
export function aoPass(bytes, depth, w, h, o, scratch = {}) {
  const { focal, radius = 0.35, k = 0.55, scale = 1 } = o;
  const s = Math.max(1, Math.round(scale)), aw = Math.ceil(w / s), ah = Math.ceil(h / s);
  const A = buf(scratch, 'aoA', Float32Array, aw * ah), T = buf(scratch, 'aoT', Float32Array, aw * ah);
  // the four ways a pair looks: across, down, and the two diagonals
  const DX = [1, 0, 0.7071, 0.7071], DY = [0, 1, 0.7071, -0.7071];
  const rMin = 1.5 * s, rMax = 9 * s;
  for (let gy = 0; gy < ah; gy++) {
    const y = Math.min(h - 1, gy * s + (s >> 1));
    for (let gx = 0; gx < aw; gx++) {
      const x = Math.min(w - 1, gx * s + (s >> 1)), iz = depth[y * w + x];
      let occ = 0;
      if (iz > 0) {
        let r = focal * radius * iz;
        r = r < rMin ? rMin : r > rMax ? rMax : r;
        const near = iz * 1.6, inv = 1 / (2 * iz);
        for (let j = 0; j < 4; j++) {
          // (the same whole-pixel step either way, so a pair is exactly opposite)
          const ox = Math.round(DX[j] * r), oy = Math.round(DY[j] * r);
          if (x - ox < 0 || x + ox < 0 || x - ox >= w || x + ox >= w || y - oy < 0 || y + oy < 0 || y - oy >= h || y + oy >= h) continue;
          const za = depth[(y + oy) * w + x + ox], zb = depth[(y - oy) * w + x - ox];
          if (za <= 0 || zb <= 0 || za > near || zb > near) continue; // the sky, or something well in front: not this surface's crease
          const e = (za + zb) * inv - 1.004;
          if (e > 0) occ += e > 1 / 9 ? 1 : e * 9;
        }
        occ *= 0.25;
      }
      A[gy * aw + gx] = occ;
    }
  }
  // smoothed, a 3 × 3 average on the grid
  for (let gy = 0; gy < ah; gy++) for (let gx = 0; gx < aw; gx++) {
    let sum = 0, c = 0;
    for (let yy = gy - 1; yy <= gy + 1; yy++) for (let xx = gx - 1; xx <= gx + 1; xx++) if (xx >= 0 && yy >= 0 && xx < aw && yy < ah) { sum += A[yy * aw + xx]; c++; }
    T[gy * aw + gx] = sum / c;
  }
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0, q = y * w, i = q * 4; x < w; x++, q++, i += 4) {
    if (depth[q] <= 0) continue;
    const a = T[((y / s) | 0) * aw + ((x / s) | 0)];
    if (a <= 0.001) continue;
    const m = 1 - k * a;
    bytes[i] *= m; bytes[i + 1] *= m; bytes[i + 2] *= m;
    n++;
  }
  return n;
}

/**
 * Light shafts: the bright sky round a star streaming out past whatever stands in front of it, as rays. The open sky
 * and the star itself (no nearer than its depth, `iz`) near where it is on screen (x, y: it may be off the edge) are
 * gathered into a small copy, smeared toward the star (each pixel the sum of what lies between it and the star, the
 * nearer the more) and added over the picture in the star's color. o: { x, y, iz, color, k, scale }.
 */
export function shaftsPass(bytes, depth, w, h, o, scratch = {}) {
  const { x: sx, y: sy, iz: izStar = 0, color, k = 0.5, scale = 1 } = o;
  const b = Math.max(2, Math.round(4 * scale)), U = upTables(scratch, w, h, b), { lw, lh, X, Y } = U;
  const M = buf(scratch, 'shaftM', Float32Array, lw * lh), S = buf(scratch, 'shaftS', Float32Array, lw * lh), F = buf(scratch, 'shaftF', Float32Array, lw * lh);
  M.fill(0, 0, lw * lh);
  // the light: the sky's brightness, falling off away from the star (a reach of a third of the picture's width)
  const lx = sx / b, ly = sy / b, reach = lw / 3, cnt = 1 / (b * b * 255), izSky = izStar * 1.0001;
  for (let gy = 0; gy < lh; gy++) for (let gx = 0; gx < lw; gx++) { const d2 = ((gx - lx) ** 2 + (gy - ly) ** 2) / (reach * reach); F[gy * lw + gx] = d2 > 4 ? 0 : Math.exp(-d2 * 1.5) * cnt; }
  let any = false;
  for (let y = 0; y < h; y++) {
    const row = Y.cell[y] * lw;
    for (let x = 0, q = y * w, i = q * 4; x < w; x++, q++, i += 4) {
      if (depth[q] > izSky) continue; // something solid in front of the star's light
      const c = row + X.cell[x], f = F[c];
      if (f > 0) { const l = lumaAt(bytes, i); if (l > 0) { M[c] += l * f; any = true; } }
    }
  }
  if (!any) return 0;
  // toward the star, step by step, most of the way there but never farther than its reach: the rays (a fixed reach,
  // not a share of the way, so the light thins out smoothly away from the star, with no ring where the steps stop
  // reaching it)
  const N = 20, decay = 0.94;
  for (let gy = 0; gy < lh; gy++) for (let gx = 0; gx < lw; gx++) {
    const ex = lx - gx, ey = ly - gy, d = Math.hypot(ex, ey) || 1, L = Math.min(d * 0.9, reach), dx = (ex / d) * (L / N), dy = (ey / d) * (L / N);
    let px = gx + 0.5, py = gy + 0.5, acc = 0, wgt = 1;
    for (let i = 0; i < N; i++) {
      const ix = px | 0, iy = py | 0;
      if (ix >= 0 && iy >= 0 && ix < lw && iy < lh) acc += M[iy * lw + ix] * wgt;
      wgt *= decay; px += dx; py += dy;
    }
    S[gy * lw + gx] = acc / N;
  }
  // back over the picture, between the small copy's four nearest
  const cr = color[0] * k * 2.2, cg = color[1] * k * 2.2, cb = color[2] * k * 2.2;
  let n = 0;
  for (let y = 0; y < h; y++) {
    const r0 = Y.i0[y] * lw, r1 = Y.i1[y] * lw, ay = Y.a[y];
    for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
      const x0 = X.i0[x], x1 = X.i1[x], ax = X.a[x];
      const top = S[r0 + x0] + (S[r0 + x1] - S[r0 + x0]) * ax, bot = S[r1 + x0] + (S[r1 + x1] - S[r1 + x0]) * ax;
      const v = top + (bot - top) * ay;
      if (v < 0.002) continue;
      bytes[i] += cr * v; bytes[i + 1] += cg * v; bytes[i + 2] += cb * v;
      n++;
    }
  }
  return n;
}

/**
 * Anti-aliasing after the fact (FXAA's way): where the brightness steps sharply, the pixel is blended a little
 * with its neighbor across the edge, more toward the ends of a long shallow edge (the steps of a staircase), so the
 * stairs become a slope. Flat areas and soft gradients are left as they are. Alpha is kept.
 */
export function fxaaPass(bytes, w, h, scratch = {}) {
  const n = w * h, src = buf(scratch, 'fxSrc', Uint8ClampedArray, n * 4), Lu = buf(scratch, 'fxL', Int16Array, n);
  src.set(bytes.subarray(0, n * 4));
  for (let k = 0, i = 0; k < n; k++, i += 4) Lu[k] = lumaAt(src, i);
  const SEARCH = 8;
  let changed = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const k = y * w + x, lM = Lu[k], lN = Lu[k - w], lS = Lu[k + w], lE = Lu[k + 1], lW = Lu[k - 1];
    let hi = lM, lo = lM;
    if (lN > hi) hi = lN; if (lN < lo) lo = lN; if (lS > hi) hi = lS; if (lS < lo) lo = lS;
    if (lE > hi) hi = lE; if (lE < lo) lo = lE; if (lW > hi) hi = lW; if (lW < lo) lo = lW;
    const range = hi - lo;
    if (range < 12 || range < hi * 0.125) continue;
    const lNW = Lu[k - w - 1], lNE = Lu[k - w + 1], lSW = Lu[k + w - 1], lSE = Lu[k + w + 1];
    // the edge's way: across rows (horizontal) or across columns
    const horz = Math.abs(lNW + lNE - 2 * lN) + 2 * Math.abs(lW + lE - 2 * lM) + Math.abs(lSW + lSE - 2 * lS);
    const vert = Math.abs(lNW + lSW - 2 * lW) + 2 * Math.abs(lN + lS - 2 * lM) + Math.abs(lNE + lSE - 2 * lE);
    const isH = horz >= vert;
    const l1 = isH ? lN : lW, l2 = isH ? lS : lE, g1 = Math.abs(l1 - lM), g2 = Math.abs(l2 - lM);
    const side = g1 >= g2 ? -1 : 1, lSide = side < 0 ? l1 : l2, grad = Math.max(g1, g2) / 4, avg = (lM + lSide) / 2;
    // along the edge both ways, to where it ends (the pair of rows or columns no longer straddling it): a step of
    // one along it, the pair's other half one across, and how far it can go before the picture's edge
    const along = isH ? 1 : w, across = isH ? side * w : side, room0 = isH ? x : y, room1 = isH ? w - 1 - x : h - 1 - y;
    const lim0 = Math.min(SEARCH, room0), lim1 = Math.min(SEARCH, room1);
    let dn = 1, dp = 1, q = k - along, en = (Lu[q] + Lu[q + across]) / 2 - avg;
    while (dn < lim0 && (en < 0 ? -en : en) < grad) { dn++; q -= along; en = (Lu[q] + Lu[q + across]) / 2 - avg; }
    q = k + along;
    let ep = (Lu[q] + Lu[q + across]) / 2 - avg;
    while (dp < lim1 && (ep < 0 ? -ep : ep) < grad) { dp++; q += along; ep = (Lu[q] + Lu[q + across]) / 2 - avg; }
    const nearer = dn < dp, dist = nearer ? dn : dp, span = dn + dp;
    const endD = nearer ? en : ep, smaller = lM - avg < 0;
    let off = (endD < 0) !== smaller ? 0.5 - dist / span : 0;
    // and a little for a pixel standing out from all round it (a lone speck, a thin line)
    const sub = clamp01(Math.abs((2 * (lN + lS + lE + lW) + lNW + lNE + lSW + lSE) / 12 - lM) / range);
    const subOff = sub * sub * (3 - 2 * sub) * sub * 0.75;
    if (subOff > off) off = subOff;
    if (off <= 0.01) continue;
    const i = k * 4, j = (isH ? k + side * w : k + side) * 4;
    bytes[i] = src[i] + (src[j] - src[i]) * off; bytes[i + 1] = src[i + 1] + (src[j + 1] - src[i + 1]) * off; bytes[i + 2] = src[i + 2] + (src[j + 2] - src[i + 2]) * off;
    changed++;
  }
  return changed;
}

/**
 * Sharpening (contrast-adaptive, as AMD's CAS does it): each pixel pushed away from its four neighbors' average, less
 * where the contrast is already high, so detail crisps up without ringing round hard edges. o: { k: 0..1 }.
 */
export function sharpenPass(bytes, w, h, o = {}, scratch = {}) {
  const { k = 0.5 } = o, n = w * h, src = buf(scratch, 'shSrc', Uint8ClampedArray, n * 4);
  src.set(bytes.subarray(0, n * 4));
  const peak = -1 / (8 - 3 * clamp01(k)), W4 = w * 4;
  let changed = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1, i = (y * w + 1) * 4; x < w - 1; x++, i += 4) {
    // the amount, from the green channel's spread round the pixel
    const g = src[i + 1], gn = src[i + 1 - W4], gs = src[i + 1 + W4], ge = src[i + 5], gw = src[i - 3];
    const mn = Math.min(g, gn, gs, ge, gw), mx = Math.max(g, gn, gs, ge, gw);
    if (mx === mn) continue;
    const amp = Math.sqrt(clamp01(Math.min(mn, 255 - mx) / mx)), wt = amp * peak;
    if (wt > -0.001) continue;
    const inv = 1 / (1 + 4 * wt);
    for (let c = 0; c < 3; c++) bytes[i + c] = (src[i + c] + wt * (src[i + c - W4] + src[i + c + W4] + src[i + c + 4] + src[i + c - 4])) * inv;
    changed++;
  }
  return changed;
}

/** The average color of a frame's solid pixels (every 7th one looked at), or null with none: the air's own light, for fog indoors. */
export function averageColor(bytes, depth, w, h) {
  let r = 0, g = 0, b = 0, c = 0;
  for (let k = 0, N = w * h; k < N; k += 7) if (depth[k] > 0) { const i = k * 4; r += bytes[i]; g += bytes[i + 1]; b += bytes[i + 2]; c++; }
  return c ? [r / c, g / c, b / c] : null;
}

// ───────── palette and dither: the picture in fewer colors ─────────
/**
 * The palettes the picture can be drawn in (the GRAPHICS screen's PALETTE row), each one of three kinds: a cube, so
 * many levels of red, green and blue (`levels`); a ramp, shades from dark to light by brightness (`ramp`, darkest
 * first); or a set, any colors, each pixel the nearest of them (`set`). The game's own: none is a machine's palette.
 */
export const PALETTES = {
  // 8 reds, 8 greens, 4 blues: 256 colors
  c256: { levels: [8, 8, 4] },
  // 4 of each: 64
  c64: { levels: [4, 4, 4] },
  // sixteen for the game's look: the dark of space and its blues, the hulls' grays, rust, copper and amber, the
  // panels' green, a teal and a red
  c16: { set: [[0, 0, 0], [20, 22, 40], [44, 52, 84], [86, 104, 150], [150, 180, 220], [236, 240, 244], [56, 58, 64], [104, 106, 112], [168, 170, 176],
    [92, 56, 40], [176, 104, 56], [236, 184, 92], [64, 96, 48], [120, 200, 150], [40, 120, 130], [168, 52, 44]] },
  // four grays, black to white
  gray: { ramp: [[10, 10, 12], [88, 90, 94], [168, 170, 174], [240, 240, 236]] },
  // a monochrome monitor's: eight shades of amber, and of green
  amber: { ramp: [[0, 0, 0], [40, 20, 0], [84, 44, 0], [128, 70, 0], [172, 100, 8], [212, 132, 20], [244, 170, 44], [255, 214, 120]] },
  green: { ramp: [[0, 0, 0], [8, 36, 14], [16, 70, 28], [26, 106, 44], [40, 144, 62], [62, 184, 84], [104, 222, 120], [180, 255, 190]] },
  // no palette, dithered: 32 levels a channel, the pattern only in the smoothest shading
  light: { levels: [32, 32, 32] },
};
/** The ordered dither's thresholds (Bayer's), 2 × 2 and 4 × 4: each cell's place in the order, row by row. */
export const BAYER = { 2: [0, 2, 3, 1], 4: [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] };
/** A set's nearest color for every color, 32 levels a channel each way (made once a set). */
function setTable(P) {
  if (P.table) return P.table;
  const T = new Uint8Array(32 * 32 * 32), set = P.set;
  for (let r = 0; r < 32; r++) for (let g = 0; g < 32; g++) for (let b = 0; b < 32; b++) {
    const R = r * 8 + 4, G = g * 8 + 4, B = b * 8 + 4;
    let best = 0, bd = Infinity;
    for (let i = 0; i < set.length; i++) {
      // (weighted by the red's mean, nearer to how far apart two colors look than the plain distance)
      const c = set[i], rm = (R + c[0]) / 2, dr = R - c[0], dg = G - c[1], db = B - c[2];
      const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
      if (d < bd) { bd = d; best = i; }
    }
    T[(r << 10) | (g << 5) | b] = best;
  }
  return (P.table = T);
}
/**
 * The picture in a palette (an id of PALETTES), dithered or not: `dither` 0 (each pixel the nearest color), 2 or 4 (an
 * ordered dither, Bayer's 2 × 2 or 4 × 4: the shades between two colors made of a fixed pattern of both). The pattern
 * goes by the picture's own pixels (x, y), so a still view's stands still. Alpha is kept. o: { palette, dither }.
 * Returns how many pixels it changed.
 */
export function quantizePass(bytes, w, h, o = {}, scratch = {}) {
  const Q = quantTables(o, scratch);
  if (!Q) return 0;
  const { mask, shift } = Q;
  let changed = 0;
  if (Q.kind === 'cube') {
    const [LR, LG, LB] = Q.L;
    for (let y = 0, i = 0; y < h; y++) {
      const ry = (y & mask) << shift;
      for (let x = 0; x < w; x++, i += 4) {
        const q = (ry + (x & mask)) << 8, r = LR[q + bytes[i]], g = LG[q + bytes[i + 1]], b = LB[q + bytes[i + 2]];
        if (r !== bytes[i] || g !== bytes[i + 1] || b !== bytes[i + 2]) { bytes[i] = r; bytes[i + 1] = g; bytes[i + 2] = b; changed++; }
      }
    }
  } else if (Q.kind === 'ramp') {
    const LL = Q.L[0], C = Q.colors;
    for (let y = 0, i = 0; y < h; y++) {
      const ry = (y & mask) << shift;
      for (let x = 0; x < w; x++, i += 4) {
        const c = C[LL[((ry + (x & mask)) << 8) + lumaAt(bytes, i)]];
        bytes[i] = c[0]; bytes[i + 1] = c[1]; bytes[i + 2] = c[2]; changed++;
      }
    }
  } else {
    const T = Q.T, C = Q.colors, I = Q.I;
    for (let y = 0, i = 0; y < h; y++) {
      const ry = (y & mask) << shift;
      for (let x = 0; x < w; x++, i += 4) {
        const q = (ry + (x & mask)) << 8, c = C[T[(I[q + bytes[i]] << 10) | (I[q + bytes[i + 1]] << 5) | I[q + bytes[i + 2]]]];
        bytes[i] = c[0]; bytes[i + 1] = c[1]; bytes[i + 2] = c[2]; changed++;
      }
    }
  }
  return changed;
}

/**
 * The tables quantizePass works from, for o: { palette, dither }: null for no such palette, else { kind, n (the dither's
 * size, 0 for none), m (cells), mask, shift (a pixel's cell: ((y & mask) << shift) + (x & mask)), ... } and by kind
 *   'cube'  L: [LR, LG, LB], each m x 256 bytes: the value (with the cell's threshold added) to its level's color;
 *   'ramp'  L: [LL], m x 256 bytes: the brightness (luma, lumaAt) to a shade's index, colors: the shades;
 *   'set'   I: m x 256 bytes (each value, nudged by the cell's threshold, to the table's 32 levels), T: 32768 bytes (the nearest
 *           color's index), colors: the set.
 * Made once a palette and dither (kept in scratch). The one source of the palette's arithmetic: the processor's pass reads
 * it, and so does the card's (src/render/gpu/compose-gl.js uploads these very bytes as textures), so the two cannot differ.
 */
export function quantTables(o = {}, scratch = {}) {
  const P = PALETTES[o.palette], n = o.dither === 2 || o.dither === 4 ? o.dither : 0;
  if (!P) return null;
  const key = `quantT:${o.palette}:${n}`;
  if (scratch[key]) return scratch[key];
  const cells = n ? BAYER[n] : [0], m = cells.length, mask = n ? n - 1 : 0, shift = n === 4 ? 2 : n === 2 ? 1 : 0;
  // each cell's threshold (0 undithered; -0.3 to 0.3 for 2x2, -0.375 to 0.375 for 4x4): a shade within a fifth of a
  // step (2x2) or an eighth (4x4) of one of the colors is that color, no pattern, so the black of space stays black
  // rather than flecked with the next color up
  const th = cells.map((c) => (n ? ((c + 0.5) / m - 0.5) * 0.8 : 0));
  const Q = { n, m, mask, shift, palette: o.palette };
  if (P.levels || P.ramp) {
    // a cube, each channel to its levels; a ramp, the brightness to its shades: a table a cell (each value with the
    // cell's threshold added, to the nearest level), made once
    const table = (levels) => {
      const k = levels - 1, step = 255 / k, t = new Uint8Array(m * 256);
      for (let q = 0; q < m; q++) for (let v = 0; v < 256; v++) { const l = Math.max(0, Math.min(k, Math.round((v + th[q] * step) / step))); t[q * 256 + v] = P.ramp ? l : Math.round(l * step); }
      return t;
    };
    if (P.levels) { Q.kind = 'cube'; Q.L = P.levels.map(table); } else { Q.kind = 'ramp'; Q.L = [table(P.ramp.length)]; Q.colors = P.ramp; }
  } else {
    // a set: the nearest of its colors, from a table; dithered, each channel nudged by the cell's threshold first, by
    // about the colors' spacing
    const spread = 56;
    Q.kind = 'set'; Q.T = setTable(P); Q.colors = P.set;
    // (each value, nudged and kept in range, to the table's 32 levels: a table a cell, made once)
    Q.I = new Uint8Array(m * 256);
    for (let q = 0; q < m; q++) for (let v = 0; v < 256; v++) Q.I[q * 256 + v] = Math.max(0, Math.min(255, Math.round(v + th[q] * spread))) >> 3;
  }
  return (scratch[key] = Q);
}
