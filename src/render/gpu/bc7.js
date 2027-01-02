// BC7 (BPTC) blocks, our own (docs/engine/memory.md): 4 x 4 texels in 16 bytes, a quarter of RGBA8, read by the card itself (EXT_texture_compression_bptc, on every
// desktop card of the last decade and on SwiftShader), so a big baked map takes a quarter of the card's memory with the card's nearest filtering kept (no blur: the
// texels are decoded exactly as they were encoded, and sampled with texelFetch or NEAREST like the RGBA they replace).
//   encodeBC7(rgba, w, h, o)   RGBA bytes (w x h, any size: edge blocks padded by repeating the edge) -> BC7 blocks, ceil(w/4) x ceil(h/4) x 16 bytes. A block of one color
//                              exact (mode 5, solidBlock); otherwise mode 6 (one
//                              subset, 7-bit endpoints with a p-bit each, 4-bit indices): the endpoints along the block's principal axis, then refined by least squares
//                              and each p-bit pair tried; a block of one color is exact. o.refine (2): least-squares rounds.
//   decodeBC7(blocks, w, h)    -> RGBA bytes: modes 1, 3, 4, 5 and 6 (what encodeBC7 writes, and the one-subset modes others use); a block of another mode decodes as magenta
//                              (counted in decodeBC7.unsupported): the card decodes every mode, this is the fallback for a card without BPTC and the tools' measure.
//   psnr(a, b)                 the peak signal to noise of two RGBA byte arrays (RGB), and the largest difference of a channel.
// Opaque blocks whose single line misses a texel by more than o.split (12) are tried in modes 1 and 3 too (two subsets on the best few of the 64 partitions):
// sharp pixel-art edges between three or four colors.
// Pure: no DOM, runs in Node (the tools) and in the page or a worker.

const W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
const W3 = [0, 9, 18, 27, 37, 46, 55, 64];
const W2 = [0, 21, 43, 64];
const lerp = (a, b, w) => ((64 - w) * a + w * b + 32) >> 6;
// the two-subset partitions (bit i: texel i's subset) and the second subset's anchor texel, as the format defines them (checked against the card's own decoder:
// tests/bc7-ktx2.test.mjs draws every partition through SwiftShader's BPTC and compares)
export const P2 = [0xcccc, 0x8888, 0xeeee, 0xecc8, 0xc880, 0xfeec, 0xfec8, 0xec80, 0xc800, 0xffec, 0xfe80, 0xe800, 0xffe8, 0xff00, 0xfff0, 0xf000,
  0xf710, 0x008e, 0x7100, 0x08ce, 0x008c, 0x7310, 0x3100, 0x8cce, 0x088c, 0x3110, 0x6666, 0x366c, 0x17e8, 0x0ff0, 0x718e, 0x399c,
  0xaaaa, 0xf0f0, 0x5a5a, 0x33cc, 0x3c3c, 0x55aa, 0x9696, 0xa55a, 0x73ce, 0x13c8, 0x324c, 0x3bdc, 0x6996, 0xc33c, 0x9966, 0x0660,
  0x0272, 0x04e4, 0x4e40, 0x2720, 0xc936, 0x936c, 0x39c6, 0x639c, 0x9336, 0x9cc6, 0x817e, 0xe718, 0xccf0, 0x0fcc, 0x7744, 0xee22];
export const A2 = [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2,
  15, 15, 6, 8, 2, 8, 15, 15, 2, 8, 2, 2, 2, 15, 15, 6, 6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15];
/** Modes 1 and 3 (two subsets, opaque): endpoint bits, p-bits shared by a subset's two endpoints (mode 1) or one each (mode 3), index bits. */
const M2 = { 1: { eb: 6, shared: true, ib: 3, W: W3, partBits: 6, modeBits: 2 }, 3: { eb: 7, shared: false, ib: 2, W: W2, partBits: 6, modeBits: 4 } };

/** Bits read LSB first from a 16-byte block. */
class Bits {
  constructor(b, o) { this.b = b; this.o = o; this.p = 0; }
  read(n) { let v = 0; for (let i = 0; i < n; i++, this.p++) v |= ((this.b[this.o + (this.p >> 3)] >> (this.p & 7)) & 1) << i; return v; }
}
/** Bits written LSB first into a 16-byte block. */
class BitW {
  constructor(b, o) { this.b = b; this.o = o; this.p = 0; for (let i = 0; i < 16; i++) b[o + i] = 0; }
  write(v, n) { for (let i = 0; i < n; i++, this.p++) if ((v >> i) & 1) this.b[this.o + (this.p >> 3)] |= 1 << (this.p & 7); }
}

/** One block (16 bytes at o) into out (RGBA, 64 bytes at oo, rows of 4). Returns false for a mode it does not decode (magenta written). */
export function decodeBlock(b, o, out, oo) {
  const r = new Bits(b, o);
  let mode = 0; while (mode < 8 && !r.read(1)) mode++;
  if (mode === 6) {
    const e = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (let c = 0; c < 4; c++) for (let k = 0; k < 2; k++) e[k][c] = r.read(7);
    const p0 = r.read(1), p1 = r.read(1);
    for (let c = 0; c < 4; c++) { e[0][c] = (e[0][c] << 1) | p0; e[1][c] = (e[1][c] << 1) | p1; }
    for (let i = 0; i < 16; i++) { const ix = r.read(i === 0 ? 3 : 4), w = W4[ix]; for (let c = 0; c < 4; c++) out[oo + i * 4 + c] = lerp(e[0][c], e[1][c], w); }
    return true;
  }
  if (mode === 1 || mode === 3) {
    const M = M2[mode], part = r.read(6), sub = P2[part], anchor = A2[part];
    const e = [[0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255]]; // (subset 0's two endpoints, then subset 1's)
    for (let c = 0; c < 3; c++) for (let k = 0; k < 4; k++) e[k][c] = r.read(M.eb);
    const p = M.shared ? [r.read(1), r.read(1)] : [r.read(1), r.read(1), r.read(1), r.read(1)];
    for (let k = 0; k < 4; k++) { const pb = M.shared ? p[k >> 1] : p[k]; for (let c = 0; c < 3; c++) { const v = (e[k][c] << 1) | pb, bits = M.eb + 1; e[k][c] = (v << (8 - bits)) | (v >> (2 * bits - 8)); } }
    for (let i = 0; i < 16; i++) {
      const s = (sub >> i) & 1, ix = r.read(i === 0 || i === anchor ? M.ib - 1 : M.ib), w = M.W[ix];
      for (let c = 0; c < 4; c++) out[oo + i * 4 + c] = lerp(e[s * 2][c], e[s * 2 + 1][c], w);
    }
    return true;
  }
  if (mode === 4 || mode === 5) {
    const rot = r.read(2), sel = mode === 4 ? r.read(1) : 0, cb = mode === 4 ? 5 : 7, ab = mode === 4 ? 6 : 8;
    const e = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (let c = 0; c < 3; c++) for (let k = 0; k < 2; k++) { const v = r.read(cb); e[k][c] = (v << (8 - cb)) | (v >> (2 * cb - 8)); }
    for (let k = 0; k < 2; k++) { const v = r.read(ab); e[k][3] = ab === 8 ? v : (v << (8 - ab)) | (v >> (2 * ab - 8)); }
    const ci = new Array(16), ai = new Array(16);
    const cBits = mode === 4 ? 2 : 2, aBits = mode === 4 ? 3 : 2;
    for (let i = 0; i < 16; i++) ci[i] = r.read(i === 0 ? cBits - 1 : cBits);
    for (let i = 0; i < 16; i++) ai[i] = r.read(i === 0 ? aBits - 1 : aBits);
    for (let i = 0; i < 16; i++) {
      // (mode 4's selection bit swaps which index set colors and which alpha)
      const cI = sel ? ai[i] : ci[i], aI = sel ? ci[i] : ai[i], cW = (sel ? aBits : cBits) === 3 ? W3[cI] : W2[cI], aW = (sel ? cBits : aBits) === 3 ? W3[aI] : W2[aI];
      const px = [lerp(e[0][0], e[1][0], cW), lerp(e[0][1], e[1][1], cW), lerp(e[0][2], e[1][2], cW), lerp(e[0][3], e[1][3], aW)];
      if (rot) { const t = px[3]; px[3] = px[rot - 1]; px[rot - 1] = t; }
      for (let c = 0; c < 4; c++) out[oo + i * 4 + c] = px[c];
    }
    return true;
  }
  for (let i = 0; i < 16; i++) { out[oo + i * 4] = 255; out[oo + i * 4 + 1] = 0; out[oo + i * 4 + 2] = 255; out[oo + i * 4 + 3] = 255; }
  return false;
}

/** Blocks (bw x bh, 16 bytes each, rows of blocks) to RGBA bytes w x h. */
export function decodeBC7(blocks, w, h) {
  const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4), out = new Uint8Array(w * h * 4), px = new Uint8Array(64);
  let bad = 0;
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    if (!decodeBlock(blocks, (by * bw + bx) * 16, px, 0)) bad++;
    for (let y = 0; y < 4; y++) { const yy = by * 4 + y; if (yy >= h) break; for (let x = 0; x < 4; x++) { const xx = bx * 4 + x; if (xx >= w) break; out.set(px.subarray((y * 4 + x) * 4, (y * 4 + x) * 4 + 4), (yy * w + xx) * 4); } }
  }
  decodeBC7.unsupported = bad;
  return out;
}
decodeBC7.unsupported = 0;

// ── the encoder: mode 6 ──
const best = { err: 0, e0: [0, 0, 0, 0], e1: [0, 0, 0, 0], ix: new Uint8Array(16), p0: 0, p1: 0 };
const cand = { e0: [0, 0, 0, 0], e1: [0, 0, 0, 0], ix: new Uint8Array(16) };
/** The block's error with endpoints (8-bit, as decoded) e0, e1: each texel's nearest of the 16 colors (its index written into ix). */
function fit(px, e0, e1, ix) {
  let err = 0;
  const pal = fit.pal;
  for (let k = 0; k < 16; k++) { const w = W4[k]; for (let c = 0; c < 4; c++) pal[k * 4 + c] = lerp(e0[c], e1[c], w); }
  // (the nearest along the line first, then its neighbors: the palette is monotone along the axis e0 -> e1)
  const d = [e1[0] - e0[0], e1[1] - e0[1], e1[2] - e0[2], e1[3] - e0[3]], dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] + d[3] * d[3];
  for (let i = 0; i < 16; i++) {
    const o = i * 4;
    let k0 = 0;
    if (dd > 0) { const t = ((px[o] - e0[0]) * d[0] + (px[o + 1] - e0[1]) * d[1] + (px[o + 2] - e0[2]) * d[2] + (px[o + 3] - e0[3]) * d[3]) / dd; k0 = Math.round(t * 15); k0 = k0 < 0 ? 0 : k0 > 15 ? 15 : k0; }
    let bk = k0, be = Infinity;
    for (let k = Math.max(0, k0 - 1); k <= Math.min(15, k0 + 1); k++) {
      const a = px[o] - pal[k * 4], b = px[o + 1] - pal[k * 4 + 1], c = px[o + 2] - pal[k * 4 + 2], q = px[o + 3] - pal[k * 4 + 3], e = a * a + b * b + c * c + q * q;
      if (e < be) { be = e; bk = k; }
    }
    ix[i] = bk; err += be;
  }
  return err;
}
fit.pal = new Int32Array(64);
/** A float endpoint pair quantized to 7 bits with p-bits p0, p1 (the decoded 8-bit values written into out0, out1). */
function quant(f0, f1, p0, p1, out0, out1) {
  for (let c = 0; c < 4; c++) {
    const q0 = Math.max(0, Math.min(127, Math.round((f0[c] - p0) / 2))), q1 = Math.max(0, Math.min(127, Math.round((f1[c] - p1) / 2)));
    out0[c] = (q0 << 1) | p0; out1[c] = (q1 << 1) | p1;
  }
}
/** Tries a float endpoint pair with every p-bit pair, keeping the best in `best`. */
function tryPair(px, f0, f1) {
  for (let p = 0; p < 4; p++) {
    const p0 = p & 1, p1 = p >> 1;
    quant(f0, f1, p0, p1, cand.e0, cand.e1);
    const err = fit(px, cand.e0, cand.e1, cand.ix);
    if (err < best.err) { best.err = err; best.e0 = cand.e0.slice(); best.e1 = cand.e1.slice(); best.ix.set(cand.ix); best.p0 = p0; best.p1 = p1; }
  }
}
/** One block of 16 RGBA texels (px: Int32Array(64)) into 16 bytes at o. */
export function encodeBlock(px, out, o, refine = 2) {
  // the mean and the principal axis (power iteration on the covariance)
  const m = [0, 0, 0, 0];
  for (let i = 0; i < 16; i++) for (let c = 0; c < 4; c++) m[c] += px[i * 4 + c] / 16;
  const C = new Float64Array(16);
  for (let i = 0; i < 16; i++) for (let a = 0; a < 4; a++) { const da = px[i * 4 + a] - m[a]; for (let b = a; b < 4; b++) C[a * 4 + b] += da * (px[i * 4 + b] - m[b]); }
  for (let a = 0; a < 4; a++) for (let b = 0; b < a; b++) C[a * 4 + b] = C[b * 4 + a];
  let v = [1, 1, 1, 0.5];
  for (let it = 0; it < 8; it++) { const n = [0, 0, 0, 0]; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) n[a] += C[a * 4 + b] * v[b]; const l = Math.hypot(...n); if (l < 1e-9) break; v = n.map((x) => x / l); }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 16; i++) { const t = (px[i * 4] - m[0]) * v[0] + (px[i * 4 + 1] - m[1]) * v[1] + (px[i * 4 + 2] - m[2]) * v[2] + (px[i * 4 + 3] - m[3]) * v[3]; if (t < lo) lo = t; if (t > hi) hi = t; }
  if (!Number.isFinite(lo)) { lo = 0; hi = 0; }
  let f0 = m.map((x, c) => x + v[c] * lo), f1 = m.map((x, c) => x + v[c] * hi);
  best.err = Infinity;
  tryPair(px, f0, f1);
  // least squares: the endpoints that best fit the indices found, then the indices again
  for (let r = 0; r < refine && best.err > 0; r++) {
    let aa = 0, ab = 0, bb = 0; const ax = [0, 0, 0, 0], bx = [0, 0, 0, 0];
    for (let i = 0; i < 16; i++) { const w = W4[best.ix[i]] / 64, a = 1 - w; aa += a * a; ab += a * w; bb += w * w; for (let c = 0; c < 4; c++) { ax[c] += a * px[i * 4 + c]; bx[c] += w * px[i * 4 + c]; } }
    const det = aa * bb - ab * ab;
    if (Math.abs(det) < 1e-9) break;
    f0 = ax.map((x, c) => (bb * x - ab * bx[c]) / det); f1 = ax.map((x, c) => (aa * bx[c] - ab * x) / det);
    tryPair(px, f0, f1);
  }
  // mode 6: the anchor (texel 0) must have its index's top bit clear: swap the endpoints and flip the indices where it does not
  let { e0, e1, p0, p1 } = best; const ix = best.ix;
  if (ix[0] >= 8) { [e0, e1] = [e1, e0]; [p0, p1] = [p1, p0]; for (let i = 0; i < 16; i++) ix[i] = 15 - ix[i]; }
  const wr = new BitW(out, o);
  wr.write(1 << 6, 7);
  for (let c = 0; c < 4; c++) { wr.write(e0[c] >> 1, 7); wr.write(e1[c] >> 1, 7); }
  wr.write(p0, 1); wr.write(p1, 1);
  for (let i = 0; i < 16; i++) wr.write(ix[i], i === 0 ? 3 : 4);
  return best.err;
}
/** A subset's texels (their indices in `ids`) fit with endpoints quantized for mode M: returns { err, e0, e1, ix (per texel of ids), p0, p1 }. */
function fitSubset(px, ids, M, refine) {
  const n = ids.length, m = [0, 0, 0];
  for (const i of ids) for (let c = 0; c < 3; c++) m[c] += px[i * 4 + c] / n;
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const i of ids) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a * 3 + b] += (px[i * 4 + a] - m[a]) * (px[i * 4 + b] - m[b]);
  let v = [1, 1, 1];
  for (let it = 0; it < 6; it++) { const q = [0, 0, 0]; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) q[a] += C[a * 3 + b] * v[b]; const l = Math.hypot(...q); if (l < 1e-9) break; v = q.map((x) => x / l); }
  let lo = Infinity, hi = -Infinity;
  for (const i of ids) { const t = (px[i * 4] - m[0]) * v[0] + (px[i * 4 + 1] - m[1]) * v[1] + (px[i * 4 + 2] - m[2]) * v[2]; if (t < lo) lo = t; if (t > hi) hi = t; }
  let f0 = m.map((x, c) => x + v[c] * lo), f1 = m.map((x, c) => x + v[c] * hi);
  const bits = M.eb + 1, nW = M.W.length, B = { err: Infinity };
  const deq = (q, p) => { const x = (q << 1) | p; return (x << (8 - bits)) | (x >> (2 * bits - 8)); };
  const tryIt = (f0, f1) => {
    for (let pc = 0; pc < (M.shared ? 2 : 4); pc++) {
      const p0 = M.shared ? pc : pc & 1, p1 = M.shared ? pc : pc >> 1, q0 = [0, 0, 0], q1 = [0, 0, 0], e0 = [0, 0, 0], e1 = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        // (the nearest quantized endpoint to each float one, searched a step either way of the rounding: the expansion is not linear in the last bit)
        for (const [f, q, e, p] of [[f0[c], q0, e0, p0], [f1[c], q1, e1, p1]]) {
          const g = Math.round((f / 255) * ((1 << M.eb) - 1)); let bq = 0, bd = Infinity;
          for (let k = Math.max(0, g - 1); k <= Math.min((1 << M.eb) - 1, g + 1); k++) { const d = Math.abs(deq(k, p) - f); if (d < bd) { bd = d; bq = k; } }
          q[c] = bq; e[c] = deq(bq, p);
        }
      }
      let err = 0; const ix = new Uint8Array(n);
      ids.forEach((i, j) => { let be = Infinity, bk = 0; for (let k = 0; k < nW; k++) { const w = M.W[k]; let e = 0; for (let c = 0; c < 3; c++) { const d = px[i * 4 + c] - lerp(e0[c], e1[c], w); e += d * d; } if (e < be) { be = e; bk = k; } } ix[j] = bk; err += be; });
      if (err < B.err) Object.assign(B, { err, q0, q1, ix, p0, p1 });
    }
  };
  tryIt(f0, f1);
  for (let r = 0; r < refine && B.err > 0; r++) {
    let aa = 0, ab = 0, bb = 0; const ax = [0, 0, 0], bx = [0, 0, 0];
    ids.forEach((i, j) => { const w = M.W[B.ix[j]] / 64, a = 1 - w; aa += a * a; ab += a * w; bb += w * w; for (let c = 0; c < 3; c++) { ax[c] += a * px[i * 4 + c]; bx[c] += w * px[i * 4 + c]; } });
    const det = aa * bb - ab * ab; if (Math.abs(det) < 1e-9) break;
    tryIt(ax.map((x, c) => (bb * x - ab * bx[c]) / det), ax.map((x, c) => (aa * bx[c] - ab * x) / det));
  }
  return B;
}
/** The block in mode 1 or 3 on partition `part`: its error, and its 16 bytes written at o (when out is given). */
function encode2(px, mode, part, refine, out, o) {
  const M = M2[mode], sub = P2[part], ids = [[], []];
  for (let i = 0; i < 16; i++) ids[(sub >> i) & 1].push(i);
  const S = [fitSubset(px, ids[0], M, refine), fitSubset(px, ids[1], M, refine)];
  if (!out) return S[0].err + S[1].err;
  const ix = new Uint8Array(16), top = 1 << (M.ib - 1), anchors = [0, A2[part]];
  for (let s = 0; s < 2; s++) {
    const B = S[s];
    ids[s].forEach((i, j) => { ix[i] = B.ix[j]; });
    if (ix[anchors[s]] >= top) { [B.q0, B.q1] = [B.q1, B.q0]; [B.p0, B.p1] = [B.p1, B.p0]; for (const i of ids[s]) ix[i] = (1 << M.ib) - 1 - ix[i]; } // (the anchor's top bit is implied 0: the subset's endpoints swapped)
  }
  const wr = new BitW(out, o);
  wr.write(1 << (M.modeBits - 1), M.modeBits); wr.write(part, 6);
  for (let c = 0; c < 3; c++) for (let s = 0; s < 2; s++) { wr.write(S[s].q0[c], M.eb); wr.write(S[s].q1[c], M.eb); }
  if (M.shared) { wr.write(S[0].p0, 1); wr.write(S[1].p0, 1); } else for (let s = 0; s < 2; s++) { wr.write(S[s].p0, 1); wr.write(S[s].p1, 1); }
  for (let i = 0; i < 16; i++) wr.write(ix[i], i === 0 || i === anchors[1] ? M.ib - 1 : M.ib);
  return S[0].err + S[1].err;
}
/** The partitions most likely to fit, by the spread of each subset about its mean (the n smallest). */
function rankPartitions(px, n) {
  const sc = [];
  for (let p = 0; p < 64; p++) {
    const sub = P2[p]; let e = 0;
    for (let s = 0; s < 2; s++) {
      const m = [0, 0, 0]; let k = 0;
      for (let i = 0; i < 16; i++) if (((sub >> i) & 1) === s) { k++; for (let c = 0; c < 3; c++) m[c] += px[i * 4 + c]; }
      for (let c = 0; c < 3; c++) m[c] /= k || 1;
      for (let i = 0; i < 16; i++) if (((sub >> i) & 1) === s) for (let c = 0; c < 3; c++) { const d = px[i * 4 + c] - m[c]; e += d * d; }
    }
    sc.push([e, p]);
  }
  return sc.sort((a, b) => a[0] - b[0]).slice(0, n).map((x) => x[1]);
}
const tmp16 = new Uint8Array(16), dec64 = new Uint8Array(64);
/** The largest channel difference of a block as written (16 bytes at o) from its texels. */
function blockMax(px, b, o) { decodeBlock(b, o, dec64, 0); let m = 0; for (let i = 0; i < 64; i++) { const d = Math.abs(dec64[i] - px[i]); if (d > m) m = d; } return m; }
// one color, exact: mode 5 (7-bit endpoints expanded to 8, a 2-bit index; alpha 8-bit on its own) with every texel at index 1, each channel's endpoints chosen so
// (43 a + 21 b + 32) >> 6 is the color: a table for the 256 values, made the first time
let SOLID = null;
function solidTable() {
  const E = (q) => (q << 1) | (q >> 6), t = new Int16Array(512).fill(-1);
  for (let c = 0; c < 256; c++) for (let a = 0; a < 128 && t[c * 2] < 0; a++) for (let b = 0; b < 128; b++) if (((43 * E(a) + 21 * E(b) + 32) >> 6) === c) { t[c * 2] = a; t[c * 2 + 1] = b; break; }
  return t;
}
/** A block of one color (r, g, b, a) written exactly in mode 5 at o. False where the table has no pair for a channel (then mode 6 approximates it). */
export function solidBlock(r, g, b, a, out, o) {
  if (!SOLID) SOLID = solidTable();
  const q = [r, g, b].map((c) => [SOLID[c * 2], SOLID[c * 2 + 1]]);
  if (q.some(([x]) => x < 0)) return false;
  const wr = new BitW(out, o);
  wr.write(1 << 5, 6); wr.write(0, 2);
  for (const [x, y] of q) { wr.write(x, 7); wr.write(y, 7); }
  wr.write(a, 8); wr.write(a, 8);
  for (let i = 0; i < 16; i++) wr.write(1, i === 0 ? 1 : 2);
  for (let i = 0; i < 16; i++) wr.write(0, i === 0 ? 1 : 2);
  return true;
}
/** RGBA bytes w x h -> BC7 blocks (mode 6, and modes 1 and 3 where a block's colors do not lie on one line; a block of one color exact in mode 5). o: { refine, split (12), tries (4) }. */
export function encodeBC7(rgba, w, h, o = {}) {
  const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4), out = new Uint8Array(bw * bh * 16), px = new Int32Array(64), refine = o.refine ?? 2, split = o.split ?? 12, tries = o.tries ?? 4;
  encodeBC7.stats = { blocks: bw * bh, split: 0 };
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let same = true;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const xx = Math.min(w - 1, bx * 4 + x), yy = Math.min(h - 1, by * 4 + y), s = (yy * w + xx) * 4, d = (y * 4 + x) * 4;
      for (let c = 0; c < 4; c++) { px[d + c] = rgba[s + c]; if (px[d + c] !== px[c]) same = false; }
    }
    const at = (by * bw + bx) * 16;
    if (same && solidBlock(px[0], px[1], px[2], px[3], out, at)) continue;
    let err = encodeBlock(px, out, at, same ? 0 : refine);
    if (!same && split >= 0 && err > 0 && blockMax(px, out, at) > split) {
      let opaque = true; for (let i = 3; i < 64; i += 4) if (px[i] !== 255) { opaque = false; break; }
      if (opaque) {
        let won = false;
        for (const part of rankPartitions(px, tries)) for (const mode of [1, 3]) {
          const e = encode2(px, mode, part, refine, null, 0);
          if (e < err) { encode2(px, mode, part, refine, tmp16, 0); out.set(tmp16, at); err = e; won = true; }
        }
        if (won) encodeBC7.stats.split++;
      }
    }
  }
  return out;
}
/** Peak signal to noise (dB, RGB) of two RGBA byte arrays, and the largest difference of a channel. */
export function psnr(a, b) {
  let se = 0, max = 0, n = 0;
  for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) { const d = a[i + c] - b[i + c]; se += d * d; n++; if (Math.abs(d) > max) max = Math.abs(d); }
  const mse = se / n;
  return { db: mse === 0 ? Infinity : +(10 * Math.log10((255 * 255) / mse)).toFixed(2), maxDiff: max };
}
/** One block in a given two-subset mode (1 or 3) and partition, written at o (the tests: every partition through the card's own decoder). */
export function encodeBlockMode(px, mode, part, out, o, refine = 2) { return encode2(px, mode, part, refine, out, o); }
