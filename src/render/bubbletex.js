// (The map's bubbles are now real 3D volumes, render/bubbles3d.js, sampling cloudVolume() below by each surface point's
// place in space. The screen-space functions here, bubbleOwners' regions shaded by shadeBubbles, are kept as the old
// picture's helpers and no longer drawn by the map.)
// The galaxy map's faction bubbles, textured: each region of galview.js bubbleOwners is shaded as a thin translucent
// shell (a fresnel-like falloff: clear toward the middle of the bubble, brighter toward its rim, so the cluster's
// outer edge glows) with a soft cloud of wisps drifting through it, and a faint lit seam where two factions meet.
// Pure functions over the ownership grid (so the tests and the drawing share them); the clouds are one small tileable
// noise texture built once. Quantized on purpose: the alpha steps in twentieths, so the clouds are banded contours in the
// game's pixel look instead of a smooth gradient.

const TEX = 64; // the cloud texture's side (texels, tileable)
let cloud = null;

const hash2 = (x, y, s) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const smooth = (t) => t * t * (3 - 2 * t);
/** Tileable value noise: lattice of `per` cells across the texture, smooth between them. */
function vnoise(u, v, per, seed) {
  const x = (u / TEX) * per, y = (v / TEX) * per, x0 = Math.floor(x), y0 = Math.floor(y), fx = smooth(x - x0), fy = smooth(y - y0);
  const g = (i, j) => hash2(((i % per) + per) % per, ((j % per) + per) % per, seed);
  const a = g(x0, y0), b = g(x0 + 1, y0), c = g(x0, y0 + 1), d = g(x0 + 1, y0 + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
/**
 * The cloud texture, TEX x TEX bytes (0..255), tileable and deterministic: three octaves of value noise, domain-warped
 * so it streaks, and a ridged octave added so thin bright wisps run through the soft body. Built once and cached.
 */
export function cloudTexture() {
  if (cloud) return cloud;
  const t = new Uint8Array(TEX * TEX);
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const wx = x + 9 * (vnoise(x, y, 4, 11) - 0.5), wy = y + 9 * (vnoise(x, y, 4, 12) - 0.5);
    const f = 0.5 * vnoise(wx, wy, 4, 1) + 0.3 * vnoise(wx, wy, 8, 2) + 0.2 * vnoise(wx, wy, 16, 3);
    const ridge = 1 - Math.abs(2 * vnoise(wx, wy, 8, 5) - 1);
    t[y * TEX + x] = Math.max(0, Math.min(255, Math.round(255 * (0.55 * f + 0.45 * ridge * ridge))));
  }
  return (cloud = t);
}

// ───────── the 3D cloud: the same noise style, tileable in all three axes, sampled by a point's place in space ─────────
export const VOL = 32; // the volume's side (voxels)
let volume = null;
const hash3 = (x, y, z, s) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Tileable 3D value noise: `per` cells across the volume, smooth between them. */
function vnoise3(u, v, w, per, seed) {
  const k = per / VOL, x = u * k, y = v * k, z = w * k, x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z), fx = smooth(x - x0), fy = smooth(y - y0), fz = smooth(z - z0);
  const g = (i, j, l) => hash3(((i % per) + per) % per, ((j % per) + per) % per, ((l % per) + per) % per, seed);
  const lerp = (a, b, t) => a + (b - a) * t;
  return lerp(lerp(lerp(g(x0, y0, z0), g(x0 + 1, y0, z0), fx), lerp(g(x0, y0 + 1, z0), g(x0 + 1, y0 + 1, z0), fx), fy),
    lerp(lerp(g(x0, y0, z0 + 1), g(x0 + 1, y0, z0 + 1), fx), lerp(g(x0, y0 + 1, z0 + 1), g(x0 + 1, y0 + 1, z0 + 1), fx), fy), fz);
}
/**
 * The cloud volume, VOL^3 bytes (0..255, x fastest), tileable and deterministic: the 2D cloud's recipe in three
 * dimensions (three octaves of value noise, domain-warped so it streaks, a ridged octave for the thin wisps). Built once.
 */
export function cloudVolume() {
  if (volume) return volume;
  const t = new Uint8Array(VOL * VOL * VOL);
  for (let z = 0; z < VOL; z++) for (let y = 0; y < VOL; y++) for (let x = 0; x < VOL; x++) {
    const wx = x + 5 * (vnoise3(x, y, z, 2, 11) - 0.5), wy = y + 5 * (vnoise3(x, y, z, 2, 12) - 0.5), wz = z + 5 * (vnoise3(x, y, z, 2, 13) - 0.5);
    const f = 0.5 * vnoise3(wx, wy, wz, 2, 1) + 0.3 * vnoise3(wx, wy, wz, 4, 2) + 0.2 * vnoise3(wx, wy, wz, 8, 3);
    const ridge = 1 - Math.abs(2 * vnoise3(wx, wy, wz, 4, 5) - 1);
    t[(z * VOL + y) * VOL + x] = Math.max(0, Math.min(255, Math.round(255 * (0.55 * f + 0.45 * ridge * ridge))));
  }
  return (volume = t);
}

/** The texture bilinearly sampled at (u, v) texels, wrapping. 0..1. */
function sample(tex, u, v) {
  const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
  const xa = ((x0 % TEX) + TEX) % TEX, xb = (xa + 1) % TEX, ya = ((y0 % TEX) + TEX) % TEX, yb = (ya + 1) % TEX;
  const a = tex[ya * TEX + xa], b = tex[ya * TEX + xb], c = tex[yb * TEX + xa], d = tex[yb * TEX + xb];
  return (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) / 255;
}

/**
 * How deep into its shell each pixel is, 0 at the middle of a bubble to 1 at its rim: the smallest distance over the
 * pixel's own faction's discs that hold it, divided by that disc's radius (so two bubbles of one faction merge, the
 * seam between them not a rim, and only the union's outer edge reaches 1). owners: bubbleOwners' result; groups:
 * its input. -> Float32Array(w * h), 2 where no bubble is.
 */
export function bubbleDepth(groups, owners) {
  const { w, h, facs, own } = owners, dep = new Float32Array(w * h).fill(2);
  facs.forEach((f, fi) => {
    for (const d of groups[f]) {
      const x0 = Math.max(0, Math.floor(d.x - d.r)), x1 = Math.min(w - 1, Math.ceil(d.x + d.r));
      const y0 = Math.max(0, Math.floor(d.y - d.r)), y1 = Math.min(h - 1, Math.ceil(d.y + d.r)), r2 = d.r * d.r;
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - d.y, dy2 = dy * dy;
        for (let x = x0, i = y * w + x0; x <= x1; x++, i++) {
          if (own[i] !== fi) continue;
          const q = ((x + 0.5 - d.x) ** 2 + dy2) / r2;
          if (q < dep[i] * dep[i]) dep[i] = Math.sqrt(q);
        }
      }
    }
  });
  return dep;
}

export const BUBBLE_STEPS = 20; // the alpha in twentieths: banded, not smooth (no dither: clouds read as pixel-art contours)
const WHITE_MIX = [0, 0.12, 0.24, 0.36]; // how far toward white the brightest levels go

/**
 * The alpha (0..1, before quantizing) of a pixel in a bubble: a faint body (the clouds), the shell's glow rising
 * toward the rim (depth^3, so the middle stays clear and the edge lights), clouds drifting through it (stronger in
 * the shell), a seam lift near a wall (`seam`: 0 none, 1 beside a wall, 2 on its lower side's rim) and a lit outer rim.
 */
export function bubbleAlpha(depth, cloudV, seam, outer) {
  const d2 = depth * depth, shell = d2 * d2 * d2 * depth * depth; // depth^8: clear through the middle, lit only near the rim
  const wisp = Math.max(0, Math.min(1, (cloudV - 0.38) / 0.34)); // the bright part of the clouds
  const body = 0.06 + 0.04 * cloudV;
  let a = body + wisp * (0.2 + 0.12 * depth) + 0.5 * shell;
  if (seam === 1) a += 0.1; else if (seam === 2) a += 0.32;
  if (outer) a += 0.2;
  return Math.max(0.02, Math.min(0.85, a));
}

/**
 * Shades the regions into RGBA bytes (out, w * h * 4; transparent where no bubble). cols: each faction's [r, g, b];
 * t: seconds (the clouds drift); anchor { x, y, k }: where the world's pivot is on the screen and the pixels per
 * light-year there, so the clouds ride with the map (omit: fixed to the window). Deterministic in its arguments.
 */
export function shadeBubbles(owners, depth, cols, t, anchor, out) {
  const { w, h, own } = owners, tex = cloudTexture();
  const ax = anchor ? anchor.x : 0, ay = anchor ? anchor.y : 0;
  const sc = anchor ? Math.max(0.6, Math.min(1.4, anchor.k / 6)) : 1; // pixels per texel, following the zoom within limits
  const inv = 1 / (2.4 * sc), inv2 = inv * 0.55, M = TEX - 1, OFF = 4 * TEX; // (OFF keeps the texel coordinates positive)
  const ux0 = (0 - ax) * inv * 0.6 + t * 1.1 + OFF, vy0 = (0 - ay) * inv + t * 0.35 + OFF, ux1 = (0 - ax) * inv2 * 0.6 + 17 - t * 0.6 + OFF, vy1 = (0 - ay) * inv2 + 31 + t * 0.5 + OFF;
  const dxu = inv * 0.6, dxv = inv, dx2u = inv2 * 0.6, dx2v = inv2;
  const rgb = cols.map((c) => WHITE_MIX.map((m) => [c[0] + (255 - c[0]) * m, c[1] + (255 - c[1]) * m, c[2] + (255 - c[2]) * m]));
  for (let y = 0; y < h; y++) {
    let u0 = ux0, v0 = vy0 + y * dxv, u1 = ux1, v1 = vy1 + y * dx2v;
    for (let x = 0, i = y * w; x < w; x++, i++, u0 += dxu, u1 += dx2u) {
      const o = own[i], j = i * 4;
      if (o < 0) { out[j + 3] = 0; continue; }
      let L = o, R = o, U = o, B = o, seam = 0;
      if (x > 0) L = own[i - 1]; if (x < w - 1) R = own[i + 1]; if (y > 0) U = own[i - w]; if (y < h - 1) B = own[i + w]; // (the window's edge is no rim)
      const outer = (L | R | U | B) < 0 || L < 0 || R < 0 || U < 0 || B < 0;
      if ((L >= 0 && L !== o) || (R >= 0 && R !== o) || (U >= 0 && U !== o) || (B >= 0 && B !== o)) seam = L > o || R > o || U > o || B > o ? 2 : 1;
      else if (x > 1 && x < w - 2 && y > 1 && y < h - 2) {
        const L2 = own[i - 2], R2 = own[i + 2], U2 = own[i - 2 * w], B2 = own[i + 2 * w];
        if ((L2 >= 0 && L2 !== o) || (R2 >= 0 && R2 !== o) || (U2 >= 0 && U2 !== o) || (B2 >= 0 && B2 !== o)) seam = 1;
      }
      // the two cloud layers, bilinear, wrapping (the texture is a power of two)
      let fx = u0 - (u0 | 0), fy = v0 - (v0 | 0), xa = u0 & M, ya = v0 & M, xb = (xa + 1) & M, yb = (ya + 1) & M;
      let a = tex[(ya << 6) + xa], b = tex[(ya << 6) + xb], c = tex[(yb << 6) + xa];
      const n0 = a + (b - a) * fx + (c - a) * fy + (a - b - c + tex[(yb << 6) + xb]) * fx * fy;
      fx = u1 - (u1 | 0); fy = v1 - (v1 | 0); xa = u1 & M; ya = v1 & M; xb = (xa + 1) & M; yb = (ya + 1) & M;
      a = tex[(ya << 6) + xa]; b = tex[(ya << 6) + xb]; c = tex[(yb << 6) + xa];
      const n1 = a + (b - a) * fx + (c - a) * fy + (a - b - c + tex[(yb << 6) + xb]) * fx * fy;
      const n = (0.65 * n0 + 0.35 * n1) / 255;
      const lvl = Math.max(1, Math.round(bubbleAlpha(depth[i] > 1 ? 1 : depth[i], n, seam, outer) * BUBBLE_STEPS));
      const q = rgb[o][Math.min(3, Math.max(0, (lvl - 4) >> 1))];
      out[j] = q[0]; out[j + 1] = q[1]; out[j + 2] = q[2];
      out[j + 3] = Math.round((lvl * 255) / BUBBLE_STEPS);
    }
  }
  return out;
}
