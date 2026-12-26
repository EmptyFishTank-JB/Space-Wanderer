// The stars of the system map's 3D orrery, drawn as lit 3D balls like its worlds, each kind its own way, and the
// habitable zone's band on the orbital plane. Pure drawing: the map (sysmap.js drawOrrery3d) places them.
//
//   ordinary stars   a limb-darkened, emissive ball boiling with granules (and spots on a cool one), in the color of its
//                    temperature, in a corona that grows with the heat (a giant's granules coarse, a Wolf-Rayet's wind wide)
//   brown dwarfs     the same, dim and dark red, with next to no corona (L, T and Y)
//   white dwarfs     a tiny, hard bright ball in a bloom, four faint spikes
//   neutron stars    a tiny bright ball and its two beams out along the magnetic axis (static for a neutron star, a
//   and pulsars      lighthouse for a pulsar), the beam that points to us flaring the star; as the flight's exotic()
//   black holes      a black ball, a bright photon ring just outside it, the disk's near half over it and its far half
//                    bent up over the top and under the bottom (a lensed arc), brighter on the side turning toward us
import { mix, hex, clamp01, noise3 } from '../render/gfx.js';
import { makeCanvas } from '../render/celestial.js';

const TAU = Math.PI * 2;
/** The conservative habitable zone's flux limits, in the Sun's (runaway greenhouse, maximum greenhouse). */
export const HZ_FLUX_INNER = 1.1, HZ_FLUX_OUTER = 0.53;

/** The Sun's luminosity from a radius (its) and a temperature (K), where a star has no luminosity of its own. */
const lumOf = (sim) => (sim.radiusSun > 0 && sim.tempK > 0 ? sim.radiusSun ** 2 * (sim.tempK / 5772) ** 4 : 0);
/**
 * The habitable zone round a star (AU): the band where a world takes between 1.1 and 0.53 of the flux the Earth gets, so
 * inner = sqrt(L / 1.1) and outer = sqrt(L / 0.53) for a luminosity L in the Sun's. For a binary it's the primary's
 * light round the primary (a companion is 25 AU and more out, and lights the band the little it does). Null where the
 * star gives no light to speak of: a black hole, a neutron star or pulsar (a wind and X-rays, no warmth), or no
 * luminosity at all. star: the scene's star (or its record).
 */
export function habitableZone(star) {
  const sim = star && (star.b || star);
  if (!sim || sim.cls === 'BH' || sim.cls === 'N' || sim.variant === 'PSR') return null;
  const L = sim.lum != null ? sim.lum : lumOf(sim); // (a luminosity of 0 is none)
  if (!(L > 0)) return null;
  return { inner: Math.sqrt(L / HZ_FLUX_INNER), outer: Math.sqrt(L / HZ_FLUX_OUTER), lum: L };
}

/** What kind of picture a star is: 'bh', 'pulsar', 'neutron', 'wd', 'brown' (L, T, Y), 'wr', 'giant' (red giants, carbon stars, the catalog's cool giants) or 'star'. */
export function starKind(star) {
  const sim = (star && star.b) || star || {}, c = sim.cls, v = sim.variant;
  if (c === 'BH') return 'bh';
  if (v === 'PSR') return 'pulsar';
  if (c === 'N') return 'neutron';
  if (c === 'D') return 'wd';
  if (v === 'WR') return 'wr';
  if (v === 'RG' || v === 'C' || (sim.giant && sim.tempK < 5500)) return 'giant'; // (a catalog giant at its real size: system.js realStar)
  if (c === 'L' || c === 'T' || c === 'Y' || v === 'Y') return 'brown';
  return 'star';
}

/** A blackbody's color (RGB, 0..255) at tempK, by the usual fit (Tanner Helland's). */
export function tempColor(tempK) {
  const t = Math.max(1000, Math.min(40000, tempK)) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** (-0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** (-0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return [r, g, b].map((v) => Math.max(0, Math.min(255, v)));
}
/** A star's color: its temperature's, where it has one that's hot enough to shine in it; else its own. */
export function starColor(sim) {
  return sim.tempK >= 1800 ? tempColor(sim.tempK) : hex(sim.color && sim.color !== '#000000' ? sim.color : '#c85a3a');
}

/** A companion's stand-ins by class: a temperature each, for its color. */
const CLASS_T = { O: 38000, B: 18000, A: 8700, F: 6700, G: 5600, K: 4400, M: 3200, D: 14000 };
/**
 * A scene's companion star as the orrery draws it, or null: { star (a stand-in for paintStar3d: id, seed, b), name, p
 * (km from the star, in the system's plane), R (km) }. Its place is its separation out at its angle.
 */
export function companionOf(scene, au) {
  const S = scene.sys && scene.sys.star, C = S && S.companion;
  if (!C || !(C.sepAU > 0)) return null;
  const b = { cls: C.cls, tempK: CLASS_T[C.cls] || 3200, color: '#ffffff', radiusSun: C.radiusSun || 0.3 };
  return { star: { id: 'companion', seed: 4321, b }, name: `${scene.sys.name} B`, p: [Math.cos(C.angle || 0) * C.sepAU * au, Math.sin(C.angle || 0) * C.sepAU * au, 0], R: (C.radiusSun || 0.3) * 695700, comp: C };
}

// ───────── painting ─────────
const balls = new Map();
/** Straight-alpha "over": the light c (alpha a) laid on the pixel at byte offset o of d. */
function over(d, o, c, a) {
  if (a <= 0.002) return;
  const da = d[o + 3] / 255, oa = a + da * (1 - a);
  d[o] = (c[0] * a + d[o] * da * (1 - a)) / oa; d[o + 1] = (c[1] * a + d[o + 1] * da * (1 - a)) / oa; d[o + 2] = (c[2] * a + d[o + 2] * da * (1 - a)) / oa; d[o + 3] = oa * 255;
}
/** A soft round blot of light, sigma px, centered (x, y) (in pixels of an n-wide buffer). */
function blot(d, n, x, y, sg, c, k) {
  const R = Math.max(1, Math.ceil(sg * 2.2)), y0 = Math.max(0, Math.floor(y - R)), y1 = Math.min(n - 1, Math.ceil(y + R)), x0 = Math.max(0, Math.floor(x - R)), x1 = Math.min(n - 1, Math.ceil(x + R)), R2 = 1 / (R * R);
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
    const u = 1 - ((i - x) ** 2 + (j - y) ** 2) * R2;
    if (u > 0) over(d, (j * n + i) * 4, c, k * u * u);
  }
}

/**
 * A star as a ball of r px in its own light, and what goes with it (corona, beams, disk): returns { canvas, ext } with the
 * ball's middle at (ext, ext) of a canvas 2 ext + 1 square. Cached (a quarter second at a time; a pulsar's turning, a
 * tenth). view: { r, u, f } the camera's axes (the beams and the disk are seen as the camera has them); axis: the spin's.
 */
export function paintStar3d(star, r, t, view = null, axis = [0, 0, 1]) {
  const sim = star.b || {}, kind = starKind(star), fast = kind === 'pulsar' || kind === 'neutron', frame = Math.floor(t * (fast ? 10 : 4));
  const V = view || { r: [1, 0, 0], u: [0, 0, 1], f: [0, 1, 0] };
  const key = `${star.id}:${r}:${kind}:${star.seed || 0}:${V.u[2].toFixed(2)}:${V.r[0].toFixed(1)}:${V.r[1].toFixed(1)}:${V.f[2].toFixed(2)}`, got = balls.get(key);
  if (got && got.frame === frame) return got;
  const col = starColor(sim), L = fast ? Math.max(18, Math.min(130, r * 7)) : 0;
  const glow = kind === 'wd' ? 4.5 : kind === 'star' ? (sim.tempK > 9000 ? 0.9 : sim.tempK > 5000 ? 0.6 : 0.4) : kind === 'wr' ? 1.4 : kind === 'giant' ? 0.7 : kind === 'brown' ? 0.12 : fast ? 3.5 : 0;
  const Rd = kind === 'bh' ? r * 3.7 : 0;
  const ext = Math.min(300, Math.ceil(Math.max(r * (1 + glow), L, Rd, r + 3)) + 3), n = 2 * ext + 1;
  const cv = got ? got.canvas : makeCanvas(n, n), cx = cv.getContext('2d');
  if (got && cv.width !== n) { cv.width = n; cv.height = n; }
  const img = cx.createImageData(n, n), d = img.data, M = ext;
  const sd = (star.seed || 1) % 997, cool = sim.tempK > 0 && sim.tempK < 4600, coarse = kind === 'giant' ? 0.45 : 1;
  const white = mix(col, [255, 255, 255], 0.55);
  const px = (x, y) => (y * n + x) * 4;
  if (kind === 'bh') paintHole(d, n, M, r, t, V, sim);
  else {
    // the corona, out from the limb
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const dd = Math.hypot(i - M, j - M);
      if (dd < r - 1 || glow <= 0 || dd > r * (1 + glow) + 2) continue;
      const q = (dd - r) / (r * glow + 1e-6), a = (kind === 'wd' || fast ? 0.7 : 0.55) * Math.exp(-3.2 * Math.max(0, q)) * (1 - clamp01(q - 0.6) * 0.5);
      over(d, px(i, j), kind === 'wd' || fast ? white : mix(col, [255, 255, 255], 0.25), a * clamp01(1.4 - q));
    }
    // a beam that points far from us goes behind the ball: drawn first
    if (fast) beams(d, n, M, r, L, t, V, axis, kind === 'pulsar', false);
    // the ball: limb-darkened, boiling with granules, spotted if cool
    for (let j = 0; j < n; j++) {
      const dy = (M - j) / (r + 0.5);
      for (let i = 0; i < n; i++) {
        const dx = (i - M) / (r + 0.5), q = dx * dx + dy * dy;
        if (q > 1.12) continue;
        const cov = clamp01((1 - Math.sqrt(q)) * (r + 0.5) + 0.5);
        if (cov <= 0) continue;
        const nz = Math.sqrt(Math.max(0, 1 - q));
        let c;
        if (kind === 'wd' || fast || r < 4) c = mix(white, [255, 255, 255], 0.5 * nz);
        else {
          const lon = Math.atan2(dx, nz) + t * 0.05, lat = Math.asin(Math.max(-1, Math.min(1, dy))), X = Math.cos(lat) * Math.cos(lon), Y = Math.cos(lat) * Math.sin(lon), Z = Math.sin(lat);
          const g = noise3(X * 9 * coarse + sd, Y * 9 * coarse, Z * 9 * coarse + t * 0.15) * 0.65 + noise3(X * 22 * coarse, Y * 22 * coarse + sd, Z * 22 * coarse - t * 0.3) * 0.35;
          const spot = cool ? clamp01((noise3(X * 3 + sd, Y * 3, Z * 3) - 0.74) * 6) : 0;
          const limb = 1 - 0.62 * (1 - Math.pow(nz, 0.7)), dim = kind === 'brown' ? 0.55 : 1, k = limb * (0.8 + 0.34 * g) * (1 - 0.6 * spot) * dim, hot = mix(col, [255, 255, 255], 0.45 * nz * (kind === 'brown' ? 0.3 : 1));
          c = hot.map((v) => Math.min(255, v * k));
        }
        over(d, px(i, j), c, cov);
      }
    }
    if (fast) beams(d, n, M, r, L, t, V, axis, kind === 'pulsar', true);
    if (kind === 'wd') for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let s = r + 1; s < r * 4.5 + 3; s++) { const x = Math.round(M + sx * s), y = Math.round(M + sy * s); if (x >= 0 && y >= 0 && x < n && y < n) over(d, px(x, y), white, 0.35 * (1 - (s - r) / (r * 3.5 + 3))); }
  }
  cx.putImageData(img, 0, 0);
  const out = { canvas: cv, ext, frame };
  balls.set(key, out);
  if (balls.size > 24) balls.delete(balls.keys().next().value);
  return out;
}

/** A pulsar's (or neutron star's) two beams: the magnetic axis leans from the spin and sweeps round it. near: the one(s) toward us, after the ball; else the far one's. */
function beams(d, n, M, r, L, t, V, axis, sweeping, near) {
  const spin = v3n(axis), e1 = v3n(cross(spin, Math.abs(spin[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), e2 = cross(spin, e1), tilt = 0.5, a = t * (sweeping ? 2.6 : 0.25);
  const m = [0, 1, 2].map((k) => spin[k] * Math.cos(tilt) + (e1[k] * Math.cos(a) + e2[k] * Math.sin(a)) * Math.sin(tilt));
  const along = dot(m, V.f), flare = Math.exp(-((Math.acos(Math.min(1, Math.abs(along))) / 0.5) ** 2));
  for (const sg of [1, -1]) {
    const nearSide = dot(m, V.f) * sg < 0; // (toward us: the camera looks along f)
    if (nearSide !== near) continue;
    const sx = dot(m, V.r) * sg, sy = -dot(m, V.u) * sg, len = Math.hypot(sx, sy);
    const reach = L * Math.max(0.12, len), bright = sweeping ? 0.9 : 0.5;
    const N = Math.max(8, Math.round(reach / 1.5));
    for (let i = 1; i <= N; i++) {
      const k = i / N, x = M + (len > 1e-6 ? sx / len : 0) * reach * k, y = M + (len > 1e-6 ? sy / len : 0) * reach * k;
      blot(d, n, x, y, 0.7 + k * (r * 0.5 + L * 0.03), k < 0.5 ? [200, 225, 255] : [140, 175, 255], bright * (1 - k) ** 1.3 * 0.55 * (1 + flare * 1.5) / Math.sqrt(1 + i * 0.05));
    }
  }
  if (near) blot(d, n, M, M, r * (1.6 + 2 * flare), [200, 225, 255], 0.35 + 0.5 * flare);
}

/** A black hole and its disk: the far half of the disk and its lensed arc, the black ball, the near half, the photon ring. */
function paintHole(d, n, M, r, t, V, sim) {
  const inc = Math.max(0.1, Math.min(1, Math.abs(V.f[2]))), above = V.f[2] <= 0 ? 1 : -1; // (V.f[2] < 0: looking down on it: its near half is the lower)
  const rin = r * 1.5, rout = r * 3.6, ring = r * 1.12;
  const diskC = (rho, x) => {
    const k = clamp01((rho - rin) / (rout - rin)), heat = Math.pow(1 - k, 1.6), dop = 0.72 + 0.4 * clamp01((x / rout + 1) / 2);
    return { c: mix([255, 240, 215], [255, 120, 40], Math.sqrt(k)), a: Math.min(0.95, (0.15 + 0.85 * heat) * dop) * clamp01((rout - rho) / (r * 0.5)) * clamp01((rho - rin) / (r * 0.12) + 0.15) };
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i - M, y = M - j, dd = Math.hypot(x, y), o = (j * n + i) * 4;
    if (dd > rout + 2) continue;
    const swirl = 0.88 + 0.12 * noise3(Math.atan2(y / inc, x) * 2 + t * 0.5, Math.hypot(x, y / inc) * 0.35, 3);
    // the disk's plane seen at inclination inc: an ellipse; its far half is the half away from us
    const rho = Math.hypot(x, y / inc), farHalf = y * above > 0;
    if (farHalf && rho > rin && rho < rout) { const s = diskC(rho, x); over(d, o, s.c, s.a * swirl); }
    // the far half's image bent over the hole: an arc just outside the shadow, brighter toward the top, with a faint
    // one under it, wider where the disk is bright
    const lensA = dd > ring && dd < ring + r * 0.55 ? Math.exp(-(((dd - ring) / (r * 0.28)) ** 2)) * (y * above > 0 ? 0.85 : 0.3) * (0.55 + 0.45 * Math.abs(y) / (dd + 1e-6)) : 0;
    if (lensA > 0) over(d, o, mix([255, 200, 140], [255, 235, 210], 0.5), lensA * 0.75 * (0.7 + 0.3 * swirl));
    // the ball: black, its edge soft
    const cov = clamp01(r + 0.5 - dd);
    if (cov > 0) over(d, o, [0, 0, 0], cov);
    if (!farHalf && rho > rin && rho < rout && dd > r * 0.9) { const s = diskC(rho, x); over(d, o, s.c, s.a * swirl); }
    // the photon ring, thin and bright, just outside the shadow
    const pr = Math.exp(-(((dd - r * 1.06) / (r * 0.07 + 0.35)) ** 2));
    if (pr > 0.02) over(d, o, [255, 245, 225], 0.8 * pr);
  }
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const v3n = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * The habitable zone's band on the plane z = 0, as an image of the map's window (w × h px at (0, y0) of the layer), seen
 * by a camera at C looking along f (right r, up u, focal length foc px, middle at (cx, cy)): a soft green, brightest
 * mid-band and fading to nothing at both edges. zone: { inner, outer } in km. Returns the canvas, or null where none of it shows.
 */
let hzCanvas = null;
export function paintZone(zone, cam, w, h, y0) {
  const { C, r, u, f, foc, cx, cy } = cam;
  if (!zone || !(zone.outer > 0)) return null;
  if (!hzCanvas || hzCanvas.width !== w || hzCanvas.height !== h) hzCanvas = makeCanvas(w, h);
  const cx2 = hzCanvas.getContext('2d'), img = cx2.createImageData(w, h), d = img.data;
  const wid = zone.outer - zone.inner, ink = [96, 224, 140];
  let any = false;
  for (let j = 0; j < h; j++) {
    const sy = (cy - (j + y0 + 0.5)) / foc;
    for (let i = 0; i < w; i++) {
      const sx = (i + 0.5 - cx) / foc, dz = f[2] + sx * r[2] + sy * u[2];
      if (Math.abs(dz) < 1e-9) continue;
      const tt = -C[2] / dz;
      if (tt <= 0) continue;
      const X = C[0] + tt * (f[0] + sx * r[0] + sy * u[0]), Y = C[1] + tt * (f[1] + sx * r[1] + sy * u[1]), rad = Math.hypot(X, Y);
      if (rad < zone.inner || rad > zone.outer) continue;
      const k = (rad - zone.inner) / wid, a = 0.2 * Math.pow(Math.sin(Math.PI * k), 0.8);
      if (a < 0.004) continue;
      const o = (j * w + i) * 4;
      d[o] = ink[0]; d[o + 1] = ink[1]; d[o + 2] = ink[2]; d[o + 3] = a * 255;
      any = true;
    }
  }
  if (!any) return null;
  cx2.putImageData(img, 0, 0);
  return hzCanvas;
}
