// The genera's noise lattice as a texture (docs/engine/d3d-shaders.md, "The noise as a texture"): the clouds' value noise wxN (gpu-cloud-wx-glsl.js) reads its lattice from a 128 x 128 x 128 table
// of the lattice hash wxH, repeating, in place of hashing 8 corners in the shader. One filtered fetch per noise: Direct3D's compiler (FXC) took most of the near sea's build time on the 39 inlined
// copies of the hashed noise. The lattice is the same hash on the same integer points, taken modulo 128 on each axis; the values are the hash's 16 bits rounded to a half float (the texture is R16F:
// filtered linearly on every WebGL2 card), and the in-between is the same smoothstep-weighted trilinear blend (the fetch's coordinate carries the smoothstep: floor + smooth(fract) + 0.5 texels).
// The processor's twin (wx-here.js wxN) reads the same table, so the rain the eye stands in still falls from the shafts the card draws.

export const WXN_SIDE = 128;
const M = WXN_SIDE - 1;

/** The lattice hash (the card's wxH): 0..65535 / 65536. */
export function wxHash(x, y, z) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) & 65535) * 1.52587890625e-5;
}

// a float to IEEE half (round to nearest even), as the card stores it; and back
const F32 = new Float32Array(1), U32 = new Uint32Array(F32.buffer);
export function toHalf(v) {
  F32[0] = v;
  const x = U32[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 0xff) - 127 + 15;
  let m = x & 0x7fffff;
  if (e <= 0) { // (subnormal or zero)
    if (e < -10) return s;
    m |= 0x800000;
    const sh = 14 - e, half = m >>> sh, rem = m & ((1 << sh) - 1), mid = 1 << (sh - 1);
    return s | (rem > mid || (rem === mid && (half & 1)) ? half + 1 : half);
  }
  if (e >= 31) return s | 0x7c00;
  const half = (e << 10) | (m >>> 13), rem = m & 0x1fff;
  return s | (rem > 0x1000 || (rem === 0x1000 && (half & 1)) ? half + 1 : half);
}
export function fromHalf(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >>> 10) & 31, m = h & 1023;
  return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
}

let table = null, halfOf = null;
/** The table as the card gets it: Uint16Array of half floats, x fastest (WXN_SIDE^3). Built once (about 2 M hashes: some 30 ms). */
export function wxNoiseTable() {
  if (table) return table;
  if (!halfOf) { halfOf = new Uint16Array(65536); for (let k = 0; k < 65536; k++) halfOf[k] = toHalf(k * 1.52587890625e-5); }
  const n = WXN_SIDE, t = new Uint16Array(n * n * n);
  let o = 0;
  for (let z = 0; z < n; z++) {
    const hz = Math.imul(z, 2147483647);
    for (let y = 0; y < n; y++) {
      const hyz = (Math.imul(y, 668265263) + hz) | 0;
      for (let x = 0; x < n; x++) {
        let h = (Math.imul(x, 374761393) + hyz) >>> 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
        t[o++] = halfOf[(h ^ (h >>> 16)) & 65535];
      }
    }
  }
  return (table = t);
}
/** The lattice's value at an integer point (wrapped), as the card reads it (the hash's value rounded to a half). */
export const wxLattice = (x, y, z) => fromHalf(toHalf(wxHash(x & M, y & M, z & M)));
/** The noise at a point (the card's wxN): the smoothstep-weighted trilinear blend of the lattice round it. */
export function wxNoise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let tx = x - ix, ty = y - iy, tz = z - iz;
  tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty); tz = tz * tz * (3 - 2 * tz);
  const L = (a, b, t) => a + (b - a) * t, H = wxLattice;
  const a = L(L(H(ix, iy, iz), H(ix + 1, iy, iz), tx), L(H(ix, iy + 1, iz), H(ix + 1, iy + 1, iz), tx), ty);
  const b = L(L(H(ix, iy, iz + 1), H(ix + 1, iy, iz + 1), tx), L(H(ix, iy + 1, iz + 1), H(ix + 1, iy + 1, iz + 1), tx), ty);
  return L(a, b, tz);
}
/** The texture on a card (R16F, linear, repeating), bound to TEXTURE_3D on `unit` (left bound there). */
export function makeWxNoiseTexture(gl, unit) {
  const t = gl.createTexture(), n = WXN_SIDE;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_3D, t);
  gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R16F, n, n, n);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT], [gl.TEXTURE_WRAP_R, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, n, n, n, gl.RED, gl.HALF_FLOAT, wxNoiseTable());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  return t;
}
