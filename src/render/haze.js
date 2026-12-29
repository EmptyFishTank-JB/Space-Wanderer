// The galaxy map's territory as a HAZE: the same spheres, colors and filled pockets as the faction bubbles had (the glass view, removed 2026-12-29),
// drawn as a volume glow with no surface, wall or rim at all. Pure functions over typed arrays (no canvas, no card): the processor
// rasterizes here, the card's shader (gpu/haze-gl.js) does the same sums over the same instance list, so the two pictures match.
//
// Each sphere is a soft ball of glow, a density q(x) = 1 - |x - c|^2 / r^2 inside it (0 at its surface, smooth to the edge). A ray's
// line integral through it is closed form (a cubic in the distance along the ray, from the eye's near plane to the far side), so a
// sphere costs a handful of operations at a texel and the glow moves with the camera as a volume does: a sphere seen edge-on is
// thin, face-on thick, the eye inside one stands in its glow. The integral I (ly) is divided by DN to x.
//
// What gets added up, per texel of a low-resolution buffer (the picture / HAZE_DIV wide, resolution independent: every size is
// in the picture's own units and the glow is smooth, so a bilinear upscale draws it at any size):
//   density   a smooth max, the p-norm  (sum x^P)^(1/P): spheres of one faction that overlap merge into one cloud, with no hot spot
//             where they cross (two the same on top of each other 2^(1/P) = 1.19 of one, not 2); at P = 4
//   color     the sum of w c, with w = x^Q, over the sum of w: the factions' colors blend by how much glow each puts on the ray, so
//             two factions meet in a soft gradient and a small enclosed one keeps a share of its own color inside the other's glow
// The opacity is a = HAZE_A (1 - exp(-D / HAZE_D0)), D = DN (sum x^P)^(1/P): a saturating glow, so the middle of a big union is a
// plateau and not a pile-up. Premultiplied, an ordinary 'over' on the map.
//
// Filled territory (render/bubblefill.js) is shared: the pockets the bubbles fill (a hollow a union closes round, a gap narrower than
// the closing size) get a few extra soft balls of the pocket's faction (hazeBlobs, from the fill's atlas), and where a foreign
// faction's sphere sits in the pocket its own cell (the same power diagram) is left to it.
export const HAZE_P = 4; // the smooth max's exponent: (sum x^P)^(1/P)
export const HAZE_Q = 1; // the colors' weight: w = x^Q (1 or 2)
export const HAZE_DN = 4; // the integral's unit (ly): x = I / DN
export const HAZE_D0 = 7; // the glow's saturation (ly of line integral): a = HAZE_A (1 - exp(-D / HAZE_D0))
export const HAZE_A = 0.62; // the densest glow's opacity
export const HAZE_DIV = 4, HAZE_MIN_W = 80, HAZE_MAX_W = 128; // the buffer is the picture's width over HAZE_DIV texels, between these
export const HAZE_NEAR = 0.3; // the eye's near plane (ly), as the map's projection has it (galview.js project)
export const ENCLOSED_W = 8; // a foreign sphere inside a filled pocket weighs this much more in the colors (its own cell, as the bubbles cut it out)
export const BLOB_EDGE = 2; // a filled pocket's balls: the blocks they gather (ly)
export const BLOB_MAX = 1500; // and the most of them
const MAP_NEAR = HAZE_NEAR;

/** The low-resolution buffer for a picture W x H: { bw, bh (texels), S (picture px a texel: a float, the buffer covers the picture's width exactly) }. */
export function hazeDims(W, H) {
  const bw = Math.max(HAZE_MIN_W, Math.min(HAZE_MAX_W, Math.ceil(W / HAZE_DIV))), S = W / bw;
  return { bw, bh: Math.max(1, Math.ceil(H / S)), S };
}

// ───────── the filled pockets, as soft balls ─────────
const blobCache = new WeakMap();
/**
 * The extra spheres that carry a fill's pockets (bubblefill.js result `fill`, for `spheres`, the set it was made from): per region,
 * the voxels of K outside every sphere (and not owned, by the power diagram among the region's candidates, by a foreign sphere),
 * gathered in blocks of about BLOB_EDGE ly, a ball of the region's faction on each block that is mostly K. -> [{ pos, r, fi }]. Cached by the fill.
 */
export function hazeBlobs(fill, spheres) {
  if (!fill || !fill.regions || !fill.regions.length) return [];
  let out = blobCache.get(fill);
  if (out) return out;
  out = [];
  const at = fill.atlas, AX = at.nx, AY = at.ny, order = fill.regions.slice().sort((a, b) => b.ly3 - a.ly3);
  for (const R of order) {
    const [mx, my, mz] = R.n, h = R.h, E = Math.max(1, Math.round(BLOB_EDGE / h)), e = E * h;
    const cand = R.nCand ? R.list.map((i) => spheres[i]) : null, blocks = new Map();
    for (let kz = 0; kz < mz; kz++) for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) {
      const q = 2 * (((R.zoff + kz) * AY + j) * AX + i);
      if (at.data[q] >= 128 || at.data[q + 1] < 128) continue; // (in K, outside every sphere)
      const x = R.o[0] + i * h, y = R.o[1] + j * h, z = R.o[2] + kz * h;
      if (cand) {
        let best = null, bp = 1e30;
        for (const s of cand) { const p = (x - s.pos[0]) ** 2 + (y - s.pos[1]) ** 2 + (z - s.pos[2]) ** 2 - s.r * s.r; if (p < bp) { bp = p; best = s; } }
        if (best && best.fi !== R.fi) continue; // (a foreign sphere's cell)
      }
      const key = ((kz / E) | 0) * 1e6 + ((j / E) | 0) * 1e3 + ((i / E) | 0);
      let b = blocks.get(key);
      if (!b) blocks.set(key, (b = { n: 0, x: 0, y: 0, z: 0 }));
      b.n++; b.x += x; b.y += y; b.z += z;
    }
    for (const b of blocks.values()) {
      if (b.n * h * h * h < 0.2 * e * e * e) continue; // (a corner of a block: the spheres' own glow covers it)
      out.push({ pos: [b.x / b.n, b.y / b.n, b.z / b.n], r: 0.9 * e + 0.25, fi: R.fi });
    }
    if (out.length >= BLOB_MAX) { out.length = BLOB_MAX; break; }
  }
  blobCache.set(fill, out);
  return out;
}

// ───────── the scene ─────────
export const STRIDE = 12; // floats an instance: [mf, mr, mu (the center in the camera's axes, eye-relative), r] [i0, j0, i1, j1 (the texels it reaches, i1 and j1 past the last)] [cr, cg, cb (0..1), color weight]

/** The screen box (picture px) a sphere of radius rad at the camera-axes offset (mf, mr, mu) covers, or null when it can't show. */
function silhouette(mf, mr, mu, rad, cam) {
  const { cx, cy, foc } = cam, D2 = mf * mf + mr * mr + mu * mu;
  if (mf < -rad) return null; // (wholly behind the eye)
  if (D2 <= rad * rad * 1.0001 || mf < rad * 1.0001) return { x0: -1e9, x1: 1e9, y0: -1e9, y1: 1e9, D2 }; // (the eye inside, or the sphere crossing the plane through the eye: the whole window)
  const kk = mf * mf - rad * rad, ex = rad * Math.sqrt(Math.max(0, mr * mr + kk)), ey = rad * Math.sqrt(Math.max(0, mu * mu + kk));
  return { x0: cx + (foc * (mr * mf - ex)) / kk - 1, x1: cx + (foc * (mr * mf + ex)) / kk + 1, y0: cy - (foc * (mu * mf + ey)) / kk - 1, y1: cy - (foc * (mu * mf - ey)) / kk + 1, D2 };
}

/**
 * The haze's scene for the processor and the card: spheres [{ pos, r, fi }], cols (each faction's [r, g, b], 0..255), the camera
 * { C, f, r, u, cx, cy, foc }, the picture size { w, h }, the window view { x0, y0, x1, y1 }. opts.fill: the filled territory (its
 * pockets add balls), opts.spheres: the set the fill was made from (default `spheres`), opts.max: at most this many (the nearest).
 * -> { n, dims, cam, view, size, inst (Float32Array, n * STRIDE) }; the same list drives both paths.
 */
export function buildHaze(spheres, cols, cam, size, view, opts = {}) {
  const { C, f, r: R, u } = cam, dims = hazeDims(size.w, size.h), { bw, bh, S } = dims, list = [];
  const all = opts.fill ? spheres.concat(hazeBlobs(opts.fill, opts.spheres || spheres)) : spheres, enclosed = new Set();
  if (opts.fill) for (const rg of opts.fill.regions) for (const i of rg.list) if (spheres[i] && spheres[i].fi !== rg.fi) enclosed.add(i); // (foreign spheres that own a part of a pocket)
  // (the texels whose centers lie in the window and one texel beyond it: the upscale reads their neighbors)
  const ti0 = Math.max(0, Math.ceil((view.x0 - S) / S - 0.5)), ti1 = Math.min(bw - 1, Math.floor((view.x1 + S) / S - 0.5));
  const tj0 = Math.max(0, Math.ceil((view.y0 - S) / S - 0.5)), tj1 = Math.min(bh - 1, Math.floor((view.y1 + S) / S - 0.5));
  for (let k = 0; k < all.length; k++) {
    const s = all[k], mx = s.pos[0] - C[0], my = s.pos[1] - C[1], mz = s.pos[2] - C[2], rad = s.r;
    const mf = mx * f[0] + my * f[1] + mz * f[2], mr = mx * R[0] + my * R[1] + mz * R[2], mu = mx * u[0] + my * u[1] + mz * u[2];
    const b = silhouette(mf, mr, mu, rad, cam);
    if (!b) continue;
    const i0 = Math.max(ti0, Math.ceil(b.x0 / S - 0.5)), i1 = Math.min(ti1, Math.floor(b.x1 / S - 0.5)), j0 = Math.max(tj0, Math.ceil(b.y0 / S - 0.5)), j1 = Math.min(tj1, Math.floor(b.y1 / S - 0.5));
    if (i1 < i0 || j1 < j0) continue;
    list.push({ mf, mr, mu, rad, i0, j0, i1: i1 + 1, j1: j1 + 1, fi: s.fi, D2: b.D2, cw: enclosed.has(k) ? ENCLOSED_W : 1 });
  }
  if (opts.max && list.length > opts.max) { list.sort((p, q) => p.D2 - q.D2); list.length = opts.max; }
  const n = list.length, inst = new Float32Array(n * STRIDE);
  list.forEach((e, k) => {
    const c = cols[e.fi] || [200, 200, 200], o = k * STRIDE;
    inst[o] = e.mf; inst[o + 1] = e.mr; inst[o + 2] = e.mu; inst[o + 3] = e.rad;
    inst[o + 4] = e.i0; inst[o + 5] = e.j0; inst[o + 6] = e.i1; inst[o + 7] = e.j1;
    inst[o + 8] = c[0] / 255; inst[o + 9] = c[1] / 255; inst[o + 10] = c[2] / 255; inst[o + 11] = e.cw;
  });
  return { n, dims, cam, view, size, inst };
}

/**
 * The haze's WORLD instances (stage 4, docs/galaxy-map/gpu-stage4.md): the same list as buildHaze's before the camera is applied, each
 * sphere (and pocket ball) [x, y, z relative to the origin O, r] [0, 0, 0, 0] [cr, cg, cb, color weight], in buildHaze's order; the card
 * (gpu/haze-gl.js) works out each one's camera-axes place and texel box in its vertex shader, so the list goes up once a set, not every frame.
 * -> { n, inst, O }.
 */
export function hazeWorld(spheres, cols, O, opts = {}) {
  const all = opts.fill ? spheres.concat(hazeBlobs(opts.fill, opts.spheres || spheres)) : spheres, enclosed = new Set();
  if (opts.fill) for (const rg of opts.fill.regions) for (const i of rg.list) if (spheres[i] && spheres[i].fi !== rg.fi) enclosed.add(i);
  const n = all.length, inst = new Float32Array(Math.max(1, n) * STRIDE);
  all.forEach((s, k) => {
    const c = cols[s.fi] || [200, 200, 200], o = k * STRIDE;
    inst[o] = s.pos[0] - O[0]; inst[o + 1] = s.pos[1] - O[1]; inst[o + 2] = s.pos[2] - O[2]; inst[o + 3] = s.r;
    inst[o + 8] = c[0] / 255; inst[o + 9] = c[1] / 255; inst[o + 10] = c[2] / 255; inst[o + 11] = enclosed.has(k) ? ENCLOSED_W : 1;
  });
  return { n, inst, O };
}
/**
 * hazeWorld's list kept from frame to frame and UPDATED as the set changes (a turning or panning view drops and adds a few spheres every
 * frame: the whole list sent up again each time was more than buildHaze's own): each sphere keeps a slot (an emptied one has r 0, which the
 * card's vertex shader draws nothing for), the pocket balls follow the spheres' slots, and only the slots written since are sent
 * (take(): { full } or { runs: [[first, past]] } in instances). sync() returns whether anything changed.
 */
export class HazeWorld {
  constructor() { this.O = null; this.cap = 0; this.inst = new Float32Array(0); this.slotOf = new Map(); this.free = []; this.top = 0; this.full = true; this.dirty = []; this.sig = ''; this.blobAt = 0; this.blobN = 0; this.fillKey = null; this.cw = new Map(); }
  get n() { return this.blobAt + this.blobN; }
  sync(spheres, cols, C, { fill = null, setSig = '' } = {}) {
    const far = this.O && Math.hypot(C[0] - this.O[0], C[1] - this.O[1], C[2] - this.O[2]) > 256;
    if (setSig && setSig === this.sig && (fill ? fill.sig : '-') === this.fillKey && !far) return false;
    const colKey = cols.map((c) => c.join()).join(';');
    if (!this.O || far || colKey !== this.colKey || spheres.length + BLOB_MAX > this.cap) this.reset(C, spheres.length, colKey);
    const O = this.O, I = this.inst, seen = new Set();
    const put = (q, s, cw) => { const o = q * STRIDE, c = cols[s.fi] || [200, 200, 200]; I[o] = s.pos[0] - O[0]; I[o + 1] = s.pos[1] - O[1]; I[o + 2] = s.pos[2] - O[2]; I[o + 3] = s.r; I[o + 8] = c[0] / 255; I[o + 9] = c[1] / 255; I[o + 10] = c[2] / 255; I[o + 11] = cw; this.mark(q); };
    // (a foreign sphere in a pocket: by the fill's own spheres' places where it names them (bubblefill.js posOf), so a fill made for the set of a
    // few frames ago, shown while a new one is worked out, still marks the same spheres; else by index, as buildHaze)
    const enclosed = new Set(), regFi = new Map();
    if (fill && fill.posOf) for (const rg of fill.regions) for (const i of rg.list) { const p = fill.posOf[i]; if (!p) continue; let f = regFi.get(p); if (!f) regFi.set(p, (f = new Set())); f.add(rg.fi); }
    else if (fill) for (const rg of fill.regions) for (const i of rg.list) if (spheres[i] && spheres[i].fi !== rg.fi) enclosed.add(i);
    const isEnclosed = (s, k) => { if (!regFi.size) return enclosed.has(k); const f = regFi.get(s.pos); if (!f) return false; for (const v of f) if (v !== s.fi) return true; return false; };
    spheres.forEach((s, k) => {
      const key = s.pos, cw = isEnclosed(s, k) ? ENCLOSED_W : 1;
      let q = this.slotOf.get(key);
      if (q !== undefined && (I[q * STRIDE + 3] !== Math.fround(s.r) || I[q * STRIDE + 8] !== Math.fround((cols[s.fi] || [200])[0] / 255))) q = undefined; // (the same place, another sphere)
      if (q === undefined) { q = this.slotOf.get(key); if (q === undefined) q = this.free.length ? this.free.pop() : this.top++; this.slotOf.set(key, q); put(q, s, cw); }
      else if (I[q * STRIDE + 11] !== cw) { I[q * STRIDE + 11] = cw; this.mark(q); }
      seen.add(key);
    });
    for (const [key, q] of this.slotOf) if (!seen.has(key)) { this.slotOf.delete(key); I[q * STRIDE + 3] = 0; this.mark(q); this.free.push(q); }
    // the pocket balls, after the spheres' slots (all of them again when the fill changed)
    const fk = fill ? fill.sig : '-';
    if (fk !== this.fillKey || this.blobAt !== this.cap - BLOB_MAX) {
      const blobs = fill ? hazeBlobs(fill, spheres) : [];
      this.blobAt = this.cap - BLOB_MAX; this.blobN = Math.min(BLOB_MAX, blobs.length);
      for (let e = 0; e < BLOB_MAX; e++) { const q = this.blobAt + e; if (e < this.blobN) put(q, blobs[e], 1); else if (I[q * STRIDE + 3] !== 0) { I[q * STRIDE + 3] = 0; this.mark(q); } }
      this.fillKey = fk;
    }
    this.sig = setSig || `${Math.random()}`;
    return true;
  }
  reset(C, n, colKey) {
    this.O = C.map((v) => Math.round(v)); this.colKey = colKey;
    let cap = 1024; while (cap < (n + BLOB_MAX) * 1.25) cap *= 2;
    this.cap = cap; this.inst = new Float32Array(cap * STRIDE); this.slotOf.clear(); this.free = []; this.top = 0; this.full = true; this.dirty = []; this.fillKey = null; this.blobAt = 0; this.blobN = 0;
  }
  mark(q) { if (!this.full) this.dirty.push(q); }
  /** The instances to send since the last call: { full } or { runs: [[first, past]] } (merged). */
  take() {
    if (this.full) { this.full = false; this.dirty.length = 0; return { full: true, runs: [] }; }
    const d = this.dirty.sort((a, b) => a - b), runs = [];
    for (const q of d) { const l = runs[runs.length - 1]; if (l && q <= l[1]) l[1] = Math.max(l[1], q + 1); else runs.push([q, q + 1]); }
    this.dirty = [];
    return runs.length > 256 ? { full: true, runs: [] } : { full: false, runs };
  }
}
/** How many of the spheres (and the fill's pocket balls) buildHaze would keep before its cap: those whose silhouette reaches a texel in reach. */
export function hazeCount(spheres, cam, size, view, fill = null, limit = Infinity) {
  const { C, f, r: R, u } = cam, { S } = hazeDims(size.w, size.h), [ti0, tj0, ti1, tj1] = hazeTexels(size, view);
  // (stage 5: the spheres and the pockets' balls walked in turn, not joined into a fresh array every frame; and done once past `limit`, all the
  // caller asks being whether it is under it: the count returned is then limit + 1)
  let n = 0;
  for (const all of fill ? [spheres, hazeBlobs(fill, spheres)] : [spheres]) for (const s of all) {
    const mx = s.pos[0] - C[0], my = s.pos[1] - C[1], mz = s.pos[2] - C[2], b = silhouette(mx * f[0] + my * f[1] + mz * f[2], mx * R[0] + my * R[1] + mz * R[2], mx * u[0] + my * u[1] + mz * u[2], s.r, cam);
    if (b && Math.min(ti1, Math.floor(b.x1 / S - 0.5)) >= Math.max(ti0, Math.ceil(b.x0 / S - 0.5)) && Math.min(tj1, Math.floor(b.y1 / S - 0.5)) >= Math.max(tj0, Math.ceil(b.y0 / S - 0.5)) && ++n > limit) return n;
  }
  return n;
}
/** The texels whose centers lie in the window and one beyond it (buildHaze's ti0, tj0, ti1, tj1). */
export function hazeTexels(size, view) {
  const { bw, bh, S } = hazeDims(size.w, size.h);
  return [Math.max(0, Math.ceil((view.x0 - S) / S - 0.5)), Math.max(0, Math.ceil((view.y0 - S) / S - 0.5)), Math.min(bw - 1, Math.floor((view.x1 + S) / S - 0.5)), Math.min(bh - 1, Math.floor((view.y1 + S) / S - 0.5))];
}

// ───────── the processor's rasterizer ─────────
export const ACC = 5; // floats a texel of the accumulation: the colors' sum of w c (3), the sum of w, the sum of x^P

/** The accumulation of a scene: Float32Array(bw * bh * ACC) of the sums above. */
export function rasterHaze(sc, acc = null) {
  const { bw, bh, S } = sc.dims, { cx, cy, foc } = sc.cam, inst = sc.inst, n = sc.n, invDN = 1 / HAZE_DN;
  if (!acc || acc.length !== bw * bh * ACC) acc = new Float32Array(bw * bh * ACC); else acc.fill(0);
  const sxs = new Float64Array(bw), sys = new Float64Array(bh), near = MAP_NEAR;
  for (let i = 0; i < bw; i++) sxs[i] = ((i + 0.5) * S - cx) / foc;
  for (let j = 0; j < bh; j++) sys[j] = ((j + 0.5) * S - cy) / foc;
  // (what a texel's ray is, whatever the sphere: a = 1 + sx^2 + sy^2 and its root, once for the picture and not for each sphere that reaches the texel)
  const rowA = new Float64Array(bw * bh), rowN = new Float64Array(bw * bh);
  for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { const a = 1 + sxs[i] * sxs[i] + sys[j] * sys[j]; rowA[j * bw + i] = a; rowN[j * bw + i] = Math.sqrt(a); }
  for (let e = 0; e < n; e++) {
    const o = e * STRIDE, mf = inst[o], mr = inst[o + 1], mu = inst[o + 2], r = inst[o + 3], ir2 = 1 / (r * r);
    const i0 = inst[o + 4], j0 = inst[o + 5], i1 = inst[o + 6], j1 = inst[o + 7], cr = inst[o + 8], cg = inst[o + 9], cb = inst[o + 10], cw = inst[o + 11];
    for (let j = j0; j < j1; j++) {
      const sy = sys[j], row = j * bw;
      for (let i = i0; i < i1; i++) {
        const sx = sxs[i], a = rowA[row + i], bq = mf + sx * mr - sy * mu;
        const c0 = -mr * sy - mu * sx, c1 = mu + mf * sy, c2 = mf * sx - mr, w = 1 - ((c0 * c0 + c1 * c1 + c2 * c2) / a) * ir2; // (the squared miss distance, from the cross product: no cancellation far off)
        if (w <= 0) continue;
        const h = r * Math.sqrt(w), na = rowN[row + i];
        let u0 = near * na - bq / na; // (the integral starts at the eye's near plane, or the sphere's near side)
        if (u0 < -h) u0 = -h;
        if (u0 >= h) continue;
        const x = ((2 / 3) * w * h - (w * u0 - (u0 * u0 * u0 * ir2) / 3)) * invDN, x2 = x * x, wq = (HAZE_Q === 1 ? x : x2) * cw, k = (row + i) * ACC;
        acc[k] += wq * cr; acc[k + 1] += wq * cg; acc[k + 2] += wq * cb; acc[k + 3] += wq; acc[k + 4] += x2 * x2;
      }
    }
  }
  return acc;
}

/** One texel's resolved premultiplied color from its sums: [r, g, b, a] each 0..1 (the card's resolve pass does the same). */
export function resolveTexel(acc, k, out) {
  const sp = acc[k + 4], wc = acc[k + 3];
  if (!(sp > 1e-12) || !(wc > 0)) { out[0] = out[1] = out[2] = out[3] = 0; return out; }
  const D = HAZE_DN * Math.sqrt(Math.sqrt(sp)), a = HAZE_A * (1 - Math.exp(-D / HAZE_D0)), g = a / wc;
  out[0] = acc[k] * g; out[1] = acc[k + 1] * g; out[2] = acc[k + 2] * g; out[3] = a;
  return out;
}
/** The accumulation resolved to bytes: unpremultiplied RGBA (what ImageData and putImageData take: the canvas premultiplies it), into `data` (Uint8ClampedArray, bw * bh * 4). */
export function resolveHaze(acc, bw, bh, data) {
  const t = [0, 0, 0, 0];
  for (let q = 0; q < bw * bh; q++) {
    resolveTexel(acc, q * ACC, t);
    const a = t[3], o = q * 4;
    if (a <= 0) { data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0; continue; }
    data[o] = Math.round((t[0] / a) * 255); data[o + 1] = Math.round((t[1] / a) * 255); data[o + 2] = Math.round((t[2] / a) * 255); data[o + 3] = Math.round(a * 255);
  }
  return data;
}

/** All of it: the scene drawn into data (the low-resolution buffer, unpremultiplied RGBA bytes). Returns { n, bw, bh, S }. */
export function renderHaze(spheres, cols, cam, size, view, data, opts = {}) {
  const sc = buildHaze(spheres, cols, cam, size, view, opts), { bw, bh, S } = sc.dims;
  const out = data && data.length === bw * bh * 4 ? data : new Uint8ClampedArray(bw * bh * 4);
  resolveHaze(rasterHaze(sc), bw, bh, out);
  return { n: sc.n, bw, bh, S, data: out };
}
