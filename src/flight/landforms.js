// The version 3 landforms (docs/terrain/landforms-plan.md): rolling detail, ridged mountain ranges and fault scarps, on top of the world's broad shape. ONE function, landforms(), used by relief() (world3d.js
// heightSmooth) and by the card's JS twin (gpu-terrain-ref.js); the GLSL twin is gpu-terrain-glsl.js LAND_LIB (same numbers, same order).
//
// PRECISION. The noise is read on the lattice of the point's own metres (p = the unit direction x the world's radius: the sea-level sphere), wavelengths powers of two in metres. The card gets the same
// point as (the integer 1024 m cell of the patch's middle, worked in float64) + (a small float32 offset), so both hash the same integers: nothing reads direction x frequency.
// BAND LIMIT. A sample asked at vertex spacing s drops every octave under 2s and puts its mean in. landforms() returns the height at its own spacing AND at twice it (the parent grid's), so the
// geomorph has no pop. Pure: no DOM.

export const DETAIL_LO = 3, DETAIL_HI = 13, RANGE_LO = 5, RANGE_HI = 14;
/** The ridge: 1 - RIDGE_K x a smooth |noise| (rounded over RIDGE_EPS, so the ridged sum's own slope has no jump at a crest); each octave weighted by the one over it times RIDGE_GAIN. */
export const RIDGE_K = 1.55, RIDGE_EPS = 0.04, RIDGE_GAIN = 2.2;
/** The finest octave (2^e m) a grid of vertex spacing s carries: an integer, worked here for both twins (the parent's grid: one more). */
export const eMinOf = (s) => Math.ceil(Math.log2(2 * s));
/** The noise layers: each octave of each has its own key from the world's 128-bit seed (seed.js layerKey). */
const DER = [0, 0, 0];
export const TAG = { detail: 1, ridge: 2, warpX: 3, warpY: 4, warpZ: 5, beltA: 6, beltB: 7, rangeSize: 8, scarpMask: 9, scarpLine: 10, scarpStep: 11, scarpRim: 12, dryEdge: 13, dryA: 14, dryB: 15, dryC: 16 };

// (a true three-integer hash: each coordinate is mixed in turn, so no step of the lattice leaves it unchanged; a hash of a weighted sum, as gfx.js noise3's, repeats every few thousand cells)
const HS = 0x165667b1, HX = 0x27d4eb2d, HC = 0x5bd1e995;
/** One round: mixes the 32-bit v. */
function hmix(v) { const m = Math.imul(v ^ (v >>> 15), HC); return (m ^ (m >>> 13)) | 0; }
export const lhash = (x, y, z, s) => hmix((hmix((hmix((Math.imul(s, HS) + x) | 0) + y) | 0) + z) | 0) >>> 0;
/** A corner's gradient (its hash picks one of twelve: two axes, each with a sign) dotted with the way from the corner; the gradient itself left in GX, GY, GZ. */
let GX = 0, GY = 0, GZ = 0;
function grad(h, x, y, z) {
  const k = h & 15, a = (k & 1) === 0 ? 1 : -1, b = (k & 2) === 0 ? 1 : -1;
  GX = 0; GY = 0; GZ = 0;
  if (k < 8) GX = a; else GY = a;
  if (k < 4) GY += b; else if (k === 12 || k === 14) GX += b; else GZ += b;
  return GX * x + GY * y + GZ * z;
}
/** Eight corners' values blended (x, then y, then z). */
function tri(u, v, w, p0, p1, p2, p3, p4, p5, p6, p7) {
  const l0 = p0 + (p1 - p0) * u, l1 = p2 + (p3 - p2) * u, l2 = p4 + (p5 - p4) * u, l3 = p6 + (p7 - p6) * u, m0 = l0 + (l1 - l0) * v, m1 = l2 + (l3 - l2) * v;
  return m0 + (m1 - m0) * w;
}
/**
 * Gradient noise, about -1..1, of the point (px, py, pz) metres on the lattice of 2^e metre cells (quintic fade). Into D (if given): its derivative, per cell along each axis.
 */
export function gnoise(px, py, pz, e, seed, D = null) {
  const k = INV[e], qx = px * k, qy = py * k, qz = pz * k, X = Math.floor(qx), Y = Math.floor(qy), Z = Math.floor(qz), x = qx - X, y = qy - Y, z = qz - Z;
  const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10), w = z * z * z * (z * (z * 6 - 15) + 10);
  const sx = (Math.imul(seed, HS) + X) | 0, h0 = hmix(sx), h1 = hmix((sx + 1) | 0);
  const h00 = hmix((h0 + Y) | 0), h10 = hmix((h1 + Y) | 0), h01 = hmix((h0 + Y + 1) | 0), h11 = hmix((h1 + Y + 1) | 0);
  const a = grad(hmix((h00 + Z) | 0), x, y, z), ax = GX, ay = GY, az = GZ;
  const b = grad(hmix((h10 + Z) | 0), x - 1, y, z), bx = GX, by = GY, bz = GZ;
  const c = grad(hmix((h01 + Z) | 0), x, y - 1, z), cx = GX, cy = GY, cz = GZ;
  const d = grad(hmix((h11 + Z) | 0), x - 1, y - 1, z), dx = GX, dy = GY, dz = GZ;
  const e1 = grad(hmix((h00 + Z + 1) | 0), x, y, z - 1), ex = GX, ey = GY, ez = GZ;
  const f = grad(hmix((h10 + Z + 1) | 0), x - 1, y, z - 1), fx = GX, fy = GY, fz = GZ;
  const g = grad(hmix((h01 + Z + 1) | 0), x, y - 1, z - 1), gx = GX, gy = GY, gz = GZ;
  const h = grad(hmix((h11 + Z + 1) | 0), x - 1, y - 1, z - 1), hx = GX, hy = GY, hz = GZ;
  const ab = a + (b - a) * u, cd = c + (d - c) * u, ef = e1 + (f - e1) * u, gh = g + (h - g) * u, l = ab + (cd - ab) * v, m = ef + (gh - ef) * v;
  if (D) {
    const du = 30 * x * x * (x * (x - 2) + 1), dv = 30 * y * y * (y * (y - 2) + 1), dw = 30 * z * z * (z * (z - 2) + 1);
    const ux = (b - a) + ((d - c) - (b - a)) * v, uy = (f - e1) + ((h - g) - (f - e1)) * v;
    D[0] = tri(u, v, w, ax, bx, cx, dx, ex, fx, gx, hx) + du * (ux + (uy - ux) * w);
    D[1] = tri(u, v, w, ay, by, cy, dy, ey, fy, gy, hy) + dv * ((cd - ab) + ((gh - ef) - (cd - ab)) * w);
    D[2] = tri(u, v, w, az, bz, cz, dz, ez, fz, gz, hz) + dw * (m - l);
  }
  return l + (m - l) * w;
}
const INV = Array.from({ length: 32 }, (_, e) => 1 / 2 ** e);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * The landforms' height (m) at a point p (m, body-fixed, on the sea-level sphere) of the world whose record is G (geology.js): out[0] on the grid whose finest octave is eMin (eMinOf its vertex
 * spacing s, m), out[1] on the parent's (2s, eMin + 1). mount: the plates' mountain field there (0..1; 0 with none), rough: the ground's roughness (0..1), fadeK: how far the ranges and scarps
 * are let (0 at the sea, on a settlement's ground, in a river's valley), detailK: the same for the rolling detail, room: the share of a range's height there is room for on this ground, flatK:
 * how much of the ranges' ridges and the scarps' steps give way while their uplift stays (stage 4: inside a crater, a volcano, a mare).
 */
export function landforms(G, px, py, pz, s, mount, rough, fadeK, detailK, room = 1, out = [0, 0], flatK = 0) {
  const K = G.keys, eMin = eMinOf(s);
  let own = 0, par = 0;
  // ---- the rolling detail, 8 km down to 8 m ----
  if (detailK > 0) {
    let a = 0, b = 0, amp = G.detailM * (0.3 + 0.7 * rough) * detailK;
    for (let e = DETAIL_HI; e >= DETAIL_LO && e >= eMin; e--, amp *= G.stp) {
      const v = amp * gnoise(px, py, pz, e, K[TAG.detail][e]);
      a += v;
      if (e > eMin) b += v;
    }
    own += a; par += b;
  }
  if (fadeK > 0) {
    // (a warp shared by the belts and the scarps, so their lines wander)
    const wx = 5000 * gnoise(px, py, pz, 15, K[TAG.warpX][15]), wy = 5000 * gnoise(px, py, pz, 15, K[TAG.warpY][15]), wz = 5000 * gnoise(px, py, pz, 15, K[TAG.warpZ][15]);
    const qx = px + wx, qy = py + wy, qz = pz + wz;
    // ---- where the ranges are: belts along the zero lines of a broad noise, and along the plates' own ranges ----
    const bn = Math.abs(gnoise(qx, qy, qz, 19, K[TAG.beltA][19]) + 0.35 * gnoise(qx, qy, qz, 17, K[TAG.beltB][17]));
    const line = 1 - smooth(G.beltWidth * 0.35, G.beltWidth, bn);
    const belt = Math.max(line, smooth(0.05, 0.6, mount));
    if (belt > 0) {
      const M = G.rangeM * (0.62 + 0.38 * smooth(-0.35, 0.35, gnoise(px, py, pz, 17, K[TAG.rangeSize][17]))) * belt * fadeK * room;
      // ---- the ridged multifractal: each octave ridged by itself, the finer ones only where the coarser are high, and damped where the coarser are steep ----
      const il = 1 / Math.sqrt(px * px + py * py + pz * pz), nx = px * il, ny = py * il, nz = pz * il, kd = G.kd, q = G.q;
      let sum = 0, psum = 0, w = 1, pw = 1, norm = 0, amp = 1, rem = 0, prem = 0, damp = 1, pdamp = 1, dx = 0, dy = 0, dz = 0;
      for (let e = RANGE_HI; e >= RANGE_LO; e--, amp *= G.stp) {
        const a = e === 12 || e === 13 ? amp * G.bump : amp; // (real ranges' valleys are a few km apart: those octaves carry more)
        norm += a;
        if (e < eMin) { rem += a; prem += a; continue; }
        const g = gnoise(qx, qy, qz, e, K[TAG.ridge][e], DER), r0 = Math.max(0, 1 - RIDGE_K * (Math.sqrt(g * g + RIDGE_EPS * RIDGE_EPS) - RIDGE_EPS)), r = r0 * (1 - q + q * r0), c = a * r * w * damp;
        sum += c;
        w = clamp01(r * w * RIDGE_GAIN);
        const up = DER[0] * nx + DER[1] * ny + DER[2] * nz; // (the slope along the ground only: what points up is no slope)
        dx += DER[0] - up * nx; dy += DER[1] - up * ny; dz += DER[2] - up * nz;
        damp = 1 / (1 + kd * (dx * dx + dy * dy + dz * dz));
        if (e > eMin) { psum += c; pw = w; pdamp = damp; } else prem += a;
      }
      const uplift = 0.22 * M;
      own += uplift + ((1 - flatK) * M * (sum + G.tail * w * damp * rem)) / norm;
      par += uplift + ((1 - flatK) * M * (psum + G.tail * pw * pdamp * prem)) / norm;
    }
    // ---- fault scarps: a sharp step along a wandering line, the ground easing back over a few kilometres behind it ----
    const mask = smooth(G.scarpT, G.scarpT + 0.16, gnoise(px, py, pz, 16, K[TAG.scarpMask][16]));
    if (mask > 0) {
      const d0 = gnoise(qx, qy, qz, 15, K[TAG.scarpLine][15]) * 16384;
      // (in lengths of a few kilometres that die away at their ends: a whole contour line would draw a round table)
      const H = G.scarpM * mask * fadeK * (1 - flatK) * smooth(-0.05, 0.3, gnoise(px, py, pz, 13, K[TAG.scarpStep][13]));
      // (the rim's jagged line: its finer waves dropped with the grid too, so each height is the one its own grid draws)
      const at = (lo, sp) => {
        let d = d0;
        for (let e = 9; e >= 5; e -= 2) if (e >= lo) d += 0.3 * 2 ** e * gnoise(px, py, pz, e, K[TAG.scarpRim][e]);
        const wd = Math.max(G.scarpW, 1.4 * sp);
        return H * smooth(-wd, wd, d) * (1 - smooth(700, 4200, d));
      };
      own += at(eMin, s); par += at(eMin + 1, 2 * s);
    }
  }
  out[0] = own; out[1] = par;
  return out;
}
