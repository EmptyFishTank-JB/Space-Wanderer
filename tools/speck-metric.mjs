// The cloud-speck metric (tools/cloud-speck-shots.mjs, tests/cloud-speck.test.mjs): how much high-frequency energy a picture has at the thin edges of its clouds, at the game's own 320 x 180.
//   luma320(png)              the picture's luma at 320 x 180 (a 960 x 540 screenshot is the game's pixels three times over: each block's middle pixel)
//   edgeMask(alpha, w, h)     the thin cloud's pixels at 320 x 180 from the march's half-size opacity (box-blurred over 5 x 5 so the mask is the same for either jitter): 0.03 < a < 0.9, away from
//                             anything near (far: from the finished frame's own depth), so a hull's or the rover's edges do not count
//   speck(Y, mask, w, h)      over the mask: { hf: the mean square of the luma less its 3 x 3 mean (levels^2: all the high frequencies, the cloud's own edges and texture too), speckE: the mean square
//                             of the luma less its 3 x 3 median (levels^2: the high frequencies a median takes out, isolated specks, not edges: the speckle's energy), specks: the share of the mask's
//                             pixels more than 10 levels off their 3 x 3 median, mean: the luma's mean (the cloud kept as it was on the whole) }
// And a model of the fix on the processor (the same jitters and the same filter as gpu-cloud-layers-glsl.js), for the test: a thin edge's opacity sampled with each jitter, then upsampled.

/** Rec. 601 luma of an RGBA picture, sampled at its blocks' middles down to w x h. */
export function luma320(img, w = 320, h = 180) {
  const kx = img.w / w, ky = img.h / h, Y = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(img.w - 1, Math.floor((x + 0.5) * kx)), sy = Math.min(img.h - 1, Math.floor((y + 0.5) * ky)), i = (sy * img.w + sx) * 4;
    Y[y * w + x] = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
  }
  return Y;
}

/** The thin cloud's mask at w x h from a half-size opacity (aw x ah, its rows from the top as the game draws its frames; flipY for rows from the bottom). */
export function edgeMask(alpha, aw, ah, w = 320, h = 180, flipY = false, lo = 0.03, hi = 0.9, far = null) {
  const B = new Float32Array(aw * ah);
  for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) {
    let s = 0, n = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const xx = x + i, yy = y + j; if (xx < 0 || yy < 0 || xx >= aw || yy >= ah) continue; s += alpha[yy * aw + xx]; n++; }
    B[y * aw + x] = s / n;
  }
  const M = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ax = Math.min(aw - 1, (x * aw / w) | 0), ayTop = Math.min(ah - 1, (y * ah / h) | 0), ay = flipY ? ah - 1 - ayTop : ayTop, a = B[ay * aw + ax];
    let ok = a > lo && a < hi;
    // (far, w x h: 1 where the finished frame's depth there is the sky or more than a few km off; a pixel within two of a nearer one (a hull, the rover, a plant, a ridge close by) is left out: its edges are not the cloud's)
    if (ok && far) for (let j = -2; j <= 2 && ok; j++) for (let i = -2; i <= 2; i++) { const xx = x + i, yy = y + j; if (xx >= 0 && yy >= 0 && xx < w && yy < h && !far[yy * w + xx]) { ok = false; break; } }
    M[y * w + x] = ok ? 1 : 0;
  }
  return M;
}

/** The speckle numbers of a luma picture over a mask (the frame's border left out). */
export function speck(Y, M, w = 320, h = 180) {
  let hf = 0, med = 0, sp = 0, n = 0, mean = 0;
  const nb = new Float32Array(9);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    if (!M[y * w + x]) continue;
    let s = 0, k = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const v = Y[(y + j) * w + x + i]; s += v; nb[k++] = v; }
    const c = Y[y * w + x], d = c - s / 9;
    nb.sort();
    const e = c - nb[4];
    hf += d * d; med += e * e; if (Math.abs(e) > 10) sp++; mean += c; n++;
  }
  return n ? { hf: +(hf / n).toFixed(2), speckE: +(med / n).toFixed(2), specks: +(sp / n).toFixed(4), mean: +(mean / n).toFixed(2), n } : { hf: 0, speckE: 0, specks: 0, mean: 0, n: 0 };
}

// ───────── the model of the fix (gpu-cloud-layers-glsl.js) ─────────
const fract = (x) => x - Math.floor(x);
/** The old jitter: the white-noise hash (GLSL's sin, float64 here: the same kind of noise, not the same bits). */
export const jitHash = (x, y) => fract(Math.sin((x + 0.5) * 12.9898 + (y + 0.5) * 78.233) * 43758.5453);
/** The new jitter: interleaved gradient noise at the pixel (x, y). */
export const jitIgn = (x, y) => fract(52.9829189 * fract(x * 0.06711056 + y * 0.00583715));

/** The four nearest half-size samples, bilinear (the old upsample, all on one surface): the full-size picture's opacity w x h from A (aw x ah). */
export function upNear(A, aw, ah, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ux = (x + 0.5) / 2 - 0.5, uy = (y + 0.5) / 2 - 0.5, ix = Math.floor(ux), iy = Math.floor(uy), fx = ux - ix, fy = uy - iy;
    let s = 0;
    for (let k = 0; k < 4; k++) { const dx = k & 1, dy = k >> 1, i = Math.min(aw - 1, Math.max(0, ix + dx)), j = Math.min(ah - 1, Math.max(0, iy + dy)); s += A[j * aw + i] * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy); }
    out[y * w + x] = s;
  }
  return out;
}
/** The new upsample (c3Soft, all on one surface and one cloud): the four nearest where they are all near opaque, the 4 x 4 Gaussian (sigma 0.8) where the cloud is thin, mixed by thinness. */
export function upSoft(A, aw, ah, w, h) {
  const near = upNear(A, aw, ah, w, h), out = new Float32Array(w * h);
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ux = (x + 0.5) / 2 - 0.5, uy = (y + 0.5) / 2 - 0.5, ix = Math.floor(ux), iy = Math.floor(uy), fx = ux - ix, fy = uy - iy;
    const at = (i, j) => A[Math.min(ah - 1, Math.max(0, j)) * aw + Math.min(aw - 1, Math.max(0, i))];
    const aMin = Math.min(at(ix, iy), at(ix + 1, iy), at(ix, iy + 1), at(ix + 1, iy + 1)), s = 1 - sm(0.8, 0.985, aMin);
    let sum = 0, ws = 0;
    for (let k = 0; k < 16; k++) { const dx = (k & 3) - 1, dy = (k >> 2) - 1, ddx = dx - fx, ddy = dy - fy, wk = Math.exp(-(ddx * ddx + ddy * ddy) * 0.78); sum += at(ix + dx, iy + dy) * wk; ws += wk; }
    out[y * w + x] = near[y * w + x] * (1 - s) + (sum / ws) * s;
  }
  return out;
}
