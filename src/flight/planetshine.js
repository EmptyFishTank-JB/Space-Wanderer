// Planetshine: the light a world throws back onto what is near it (a ship over Neptune lit blue from below, one over Mars
// ochre, the Moon's gray on a ship in lunar orbit), and the world's shadow on it (an eclipse: the star hidden behind the
// world, the lit crescent still shining). Worked out once a frame on the processor, at the eye, and handed to the models'
// shader as uniforms (gpu-models-draw.js, gpu-models-glsl.js): a few lines there light each face by it. Pure: no browser,
// no card, tested in Node (tests/planetshine.test.mjs).
//
// The physics. The world's surface is taken as Lambertian with the world's Bond albedo A (its color from its own map,
// clouds and all, scaled so the map's mean is A). The star's light at the world is the object's own direct light (both
// are as far from the star; the game lights a hull with sun 1 wherever it is), so everything here is relative to it. The
// visible cap of the world (from the object) is cut into patches; each patch's radiance A c max(0, n.L) / pi, its solid
// angle from the object dA cos / r^2, summed as a vector (the light's direction, the irradiance on a face turned square to
// it) and as a scalar (the light from all round), per color. That one sum has in it the phase (how much of the visible
// disk is lit), the solid angle (how big the world is in the sky) and the world's colors under the object, at any height:
// far off it is the Lambert sphere's (2/3) A Phi(alpha) (R/d)^2, low over the day side A cos(sun's zenith angle).
//
// The light's shape on a face is a sphere light's (sphereWrap: exact, the illuminance of a disk of angular radius sigma
// on a tilted face; sigma from the spread of the sum, so a thin crescent is a narrower light than a full disk): faces
// turned to the lit part of the disk get most, the far side nothing.

/** Bond albedos of the worlds the game paints by hand (looks.js keys), from the measured values; the rest by type below. */
export const ALBEDO_LOOK = {
  mercury: 0.088, venus: 0.76, earth: 0.306, moon: 0.11, mars: 0.25, jupiter: 0.503, saturn: 0.342, uranus: 0.3, neptune: 0.29,
  io: 0.63, europa: 0.68, ganymede: 0.35, callisto: 0.13, amalthea: 0.06, mimas: 0.6, enceladus: 0.81, titan: 0.265, hyperion: 0.3,
  iapetus: 0.2, miranda: 0.2, triton: 0.76, pluto: 0.72, charon: 0.25, ceres: 0.04, vesta: 0.2, haumea: 0.5, makemake: 0.74,
  eris: 0.96, gonggong: 0.1, sedna: 0.3, comet: 0.04, asteroid: 0.1, icy: 0.5,
  kelvaris: 0.32, nyxar: 0.45, mavis: 0.45, damian: 0.3, mavis_ice: 0.32,
};
/** A generated world's Bond albedo by its type. */
export const ALBEDO_TYPE = { gas_giant: 0.45, ice_giant: 0.3, earth_like: 0.3, water_world: 0.25, ammonia: 0.4, icy: 0.6, metal_rich: 0.08, high_metal: 0.12, rocky: 0.12 };
/** A world's Bond albedo (bb: the sim's body: look, authored, type, atmosphere). A thick or crushing air over rock is bright with cloud. */
export function albedoOf(bb) {
  if (!bb) return 0.12;
  const k = bb.look && ALBEDO_LOOK[bb.look] != null ? bb.look : bb.authored && ALBEDO_LOOK[bb.authored] != null ? bb.authored : null;
  if (k) return ALBEDO_LOOK[k];
  const a = ALBEDO_TYPE[bb.type] ?? ALBEDO_TYPE.rocky;
  if (bb.atmosphere === 'crushing') return Math.max(a, 0.7);
  if (bb.atmosphere === 'thick' && !(bb.type in { gas_giant: 1, ice_giant: 1 })) return Math.max(a, 0.3);
  return a;
}

/**
 * How the strength and the shape are tuned: the light's share kept (1: as physics has it), the least worth sending, the patches of the sum, the maps' saturation kept (the painted maps
 * are more saturated in linear light than the worlds' measured colors: Mars's red to blue about 4 to 1, Neptune's blue to red about 3.5 to 1, not 9 and 6), the most a channel's albedo
 * may be over the color's luminance, the share of the air's own color laid over a world's.
 */
export const PS = { gain: 1, minE: 2e-4, rings: 10, around: 18, sat: 0.75, satCap: 2.2, airTint: 0.25 };

const lin = (v) => Math.pow(v / 255, 2.2);
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * A world's map in coarse cells, linear light: nx by ny cells (longitude 0..2pi across, latitude -pi/2..pi/2 down the
 * rows, as celestial.js lays its texture: u = lon / 2pi, v = lat / pi + 0.5), each the mean of its texels with the
 * clouds laid over (cloudC their color), and the map's mean luminance weighted by area (meanLum). tex: { data (RGB bytes,
 * w x h), clouds? (0..255 a texel), cloudC? } with w, h given.
 */
export function colorGrid(tex, w, h, nx = 24, ny = 12) {
  const rgb = new Float32Array(nx * ny * 3), wt = new Float32Array(nx * ny), cc = tex.cloudC || [240, 242, 245], cl = [lin(cc[0]), lin(cc[1]), lin(cc[2])];
  const LUT = new Float32Array(256); for (let i = 0; i < 256; i++) LUT[i] = lin(i);
  let sl = 0, sw = 0;
  for (let j = 0; j < h; j += 2) {
    const lat = (j / (h - 1) - 0.5) * Math.PI, aw = Math.cos(lat), cj = Math.min(ny - 1, Math.floor((j / h) * ny));
    for (let i = 0; i < w; i += 2) {
      const k = j * w + i, o = k * 3, a = tex.clouds ? tex.clouds[k] / 255 : 0, ci = Math.min(nx - 1, Math.floor((i / w) * nx)), q = cj * nx + ci;
      const r = LUT[tex.data[o]] * (1 - a) + cl[0] * a, g = LUT[tex.data[o + 1]] * (1 - a) + cl[1] * a, b = LUT[tex.data[o + 2]] * (1 - a) + cl[2] * a;
      rgb[q * 3] += r * aw; rgb[q * 3 + 1] += g * aw; rgb[q * 3 + 2] += b * aw; wt[q] += aw;
      sl += lum(r, g, b) * aw; sw += aw;
    }
  }
  for (let q = 0; q < nx * ny; q++) if (wt[q] > 0) { rgb[q * 3] /= wt[q]; rgb[q * 3 + 1] /= wt[q]; rgb[q * 3 + 2] /= wt[q]; }
  return { nx, ny, rgb, meanLum: sw > 0 ? sl / sw : 0 };
}
/** A flat-colored world's grid (no map yet: its palette's main color), in the same form. */
export function flatGrid(c) {
  const r = lin(c[0]), g = lin(c[1]), b = lin(c[2]), L = lum(r, g, b), cap = (v) => Math.max(0, Math.min(PS.satCap, 1 + (v / L - 1) * PS.sat));
  return { nx: 1, ny: 1, rgb: new Float32Array([r, g, b]), meanLum: L, flat: L > 0 ? [cap(r), cap(g), cap(b)] : [1, 1, 1] };
}

/**
 * The world's albedo color at a body-frame direction (x, y along its turned equator's axes, z up its pole), linear: the
 * grid's cell, scaled so the map's mean luminance is A, each channel held to satCap times the cell's luminance and to 1.
 * (Exported for the sky light's disks, skylight.js: the same colors as planetshine's.)
 */
export function albedoAt(G, A, x, y, z, out) {
  if (G.nx === 1 && G.ny === 1 && G.flat) { out[0] = G.flat[0] * A; out[1] = G.flat[1] * A; out[2] = G.flat[2] * A; return out; } // (one color: no lookup)
  const lat = Math.asin(z < -1 ? -1 : z > 1 ? 1 : z), lon = Math.atan2(y, x);
  let u = lon / (2 * Math.PI); u -= Math.floor(u);
  const ci = Math.min(G.nx - 1, Math.floor(u * G.nx)), cj = Math.min(G.ny - 1, Math.max(0, Math.floor((lat / Math.PI + 0.5) * G.ny)));
  const q = (cj * G.nx + ci) * 3, k = G.meanLum > 1e-6 ? A / G.meanLum : 0;
  let r = G.rgb[q] * k, g = G.rgb[q + 1] * k, b = G.rgb[q + 2] * k;
  const L = lum(r, g, b), cap = PS.satCap * L;
  r = L + (r - L) * PS.sat; g = L + (g - L) * PS.sat; b = L + (b - L) * PS.sat;
  out[0] = Math.min(1, r, cap); out[1] = Math.min(1, g, cap); out[2] = Math.min(1, b, cap);
  return out;
}

/**
 * A sphere light on a tilted face, as a share of what a face turned square to it gets: x the cosine between the face's
 * normal and the light's middle, s2 the sine squared of its angular radius. Exact for a uniform disk (the illuminance of a
 * sphere or disk light, as Frostbite's PBR notes give it): x where the whole disk is over the face's horizon, nothing where
 * it is all under, the part over it between. s2 1 is a half sky: (1 + x) / 2.
 */
export function sphereWrap(x, s2) {
  s2 = Math.min(0.9999, Math.max(1e-6, s2));
  if (x * x > s2) return x > 0 ? x : 0;
  const st = Math.sqrt(Math.max(1e-9, 1 - x * x)), cx = Math.sqrt(1 / s2 - 1), y = Math.max(-1, Math.min(1, -cx * (x / st)));
  const sty = st * Math.sqrt(1 - y * y), e = (x * Math.acos(y) - cx * sty) * s2 + Math.atan(sty / cx);
  return Math.max(0, e / (Math.PI * s2));
}

/** GLSL of sphereWrap, the same numbers (the models' vertex shader takes it). */
export const GLSL_PS = `
float psWrap(float x, float s2) {
  s2 = clamp(s2, 1e-6, 0.9999);
  if (x * x > s2) return max(x, 0.0);
  float st = sqrt(max(1e-9, 1.0 - x * x)), cx = sqrt(1.0 / s2 - 1.0), y = clamp(-cx * (x / st), -1.0, 1.0);
  float sty = st * sqrt(1.0 - y * y), e = (x * acos(y) - cx * sty) * s2 + atan(sty / cx);
  return max(0.0, e / (3.141592653589793 * s2));
}`;

/**
 * The light one world throws on a point. body: { c (km), R (km), basis [e1, e2, axis], axis, spin } (the scene's: its map
 * turned by spin about its axis, as render.js turns it); P the point (km); Ls the star's direction at the world (unit);
 * A its Bond albedo; G its color grid (colorGrid / flatGrid), tint { c (linear, luminance 1), k } the air's color laid
 * over. Returns { D (unit, world: toward the light), rgb (irradiance on a face square to D, per channel, relative to the
 * star's direct light), s2 (the light's angular radius, sine squared), sum (luminance from all round), lit (share of the
 * visible disk in daylight, by its projected solid angle) } or null where nothing of it is lit or seen.
 */
export function shineOf(body, P, Ls, A, G, tint = null, nr = PS.rings, na = PS.around) {
  const C = body.c, R = body.R;
  const dx = P[0] - C[0], dy = P[1] - C[1], dz = P[2] - C[2], d = Math.hypot(dx, dy, dz);
  if (!(d > R * 1.000001)) return null;
  const up = [dx / d, dy / d, dz / d];
  // two axes square to up, for the patches round it
  const ref = Math.abs(up[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let e1 = [up[1] * ref[2] - up[2] * ref[1], up[2] * ref[0] - up[0] * ref[2], up[0] * ref[1] - up[1] * ref[0]];
  const l1 = Math.hypot(e1[0], e1[1], e1[2]); e1 = [e1[0] / l1, e1[1] / l1, e1[2] / l1];
  const e2 = [up[1] * e1[2] - up[2] * e1[1], up[2] * e1[0] - up[0] * e1[2], up[0] * e1[1] - up[1] * e1[0]];
  // the map's axes as turned now (render.js: T0 = rotate(e1, axis, spin), T1 likewise, T2 the axis)
  const B = body.basis || [[1, 0, 0], [0, 1, 0], [0, 0, 1]], ax = B[2], sp = body.spin || 0, cs = Math.cos(sp), sn = Math.sin(sp);
  const rot = (v) => { const c = [ax[1] * v[2] - ax[2] * v[1], ax[2] * v[0] - ax[0] * v[2], ax[0] * v[1] - ax[1] * v[0]], k = (ax[0] * v[0] + ax[1] * v[1] + ax[2] * v[2]) * (1 - cs); return [v[0] * cs + c[0] * sn + ax[0] * k, v[1] * cs + c[1] * sn + ax[1] * k, v[2] * cs + c[2] * sn + ax[2] * k]; };
  const T0 = rot(B[0]), T1 = rot(B[1]), T2 = ax;
  // the patches as the object sees them: rings in the nadir angle psi out to the world's edge (theta), even in sin^2 psi (each ring the
  // same share of the disk's projected solid angle, so the bright middle under a low object is sampled as finely as the edge), each ray
  // met with the sphere; its solid angle dw = (pi sin^2 theta / (nr na)) / cos psi
  const s2t = Math.min(1, (R / d) * (R / d)), dp = (2 * Math.PI) / na, wProj = (Math.PI * s2t) / (nr * na);
  const F = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], Fs = [0, 0, 0], alb = [0, 0, 0];
  let litW = 0, allW = 0;
  for (let i = 0; i < nr; i++) {
    const sp2 = ((i + 0.5) / nr) * s2t, sps = Math.sqrt(sp2), cps = Math.sqrt(1 - sp2), dw = wProj / cps;
    // where the ray meets the sphere: t from the object along w (the nearer root)
    const t = d * cps - Math.sqrt(Math.max(0, R * R - d * d * sp2));
    for (let j = 0; j < na; j++) {
      const ph = (j + 0.5) * dp, cp = Math.cos(ph) * sps, spp = Math.sin(ph) * sps;
      const w = [-up[0] * cps + e1[0] * cp + e2[0] * spp, -up[1] * cps + e1[1] * cp + e2[1] * spp, -up[2] * cps + e1[2] * cp + e2[2] * spp];
      const n = [(dx + w[0] * t) / R, (dy + w[1] * t) / R, (dz + w[2] * t) / R];
      allW += dw * cps;
      const mu0 = n[0] * Ls[0] + n[1] * Ls[1] + n[2] * Ls[2];
      if (mu0 <= 0) continue;
      litW += dw * cps;
      albedoAt(G, A, n[0] * T0[0] + n[1] * T0[1] + n[2] * T0[2], n[0] * T1[0] + n[1] * T1[1] + n[2] * T1[2], n[0] * T2[0] + n[1] * T2[1] + n[2] * T2[2], alb);
      if (tint && tint.k > 0) { const L = lum(alb[0], alb[1], alb[2]); for (let c = 0; c < 3; c++) alb[c] += (L * tint.c[c] - alb[c]) * tint.k; }
      const k = (mu0 / Math.PI) * dw;
      for (let c = 0; c < 3; c++) { const e = alb[c] * k; F[c][0] += e * w[0]; F[c][1] += e * w[1]; F[c][2] += e * w[2]; Fs[c] += e; }
    }
  }
  const FL = [0, 1, 2].map((a) => lum(F[0][a], F[1][a], F[2][a])), fl = Math.hypot(FL[0], FL[1], FL[2]), sum = lum(Fs[0], Fs[1], Fs[2]);
  if (!(fl > 1e-12)) return null;
  const D = [FL[0] / fl, FL[1] / fl, FL[2] / fl];
  const rgb = [0, 1, 2].map((c) => Math.max(0, F[c][0] * D[0] + F[c][1] * D[1] + F[c][2] * D[2]));
  // the spread: for a uniform disk of angular radius sigma, (light on the square face) / (light from all round) = (1 + cos sigma) / 2
  const ratio = Math.min(1, fl / Math.max(1e-30, sum)), cosS = Math.max(-1, Math.min(1, 2 * ratio - 1));
  return { D, rgb, s2: 1 - cosS * cosS, sum, lit: allW > 0 ? litW / allW : 0 };
}

/** A ring's particles: their Bond albedo (Saturn's B ring's, about), and the share of the light that comes through the sheet to its unlit face, of what its lit face throws back. */
export const RING = { albedo: 0.5, through: 0.25, radii: 10, around: 36 };
/**
 * The light a world's rings throw on a point: the sheet in its world's equator (body.basis[2] its axis), from ring.inner to ring.outer radii, each
 * patch's opacity k (kAt(x), x in radii: celestial.js ringProfile), lit as a Lambertian sheet of albedo RING.albedo x k on its lit face (on the other,
 * RING.through of it, times 1 - k: what comes through), dark where the world's shadow falls on it, hidden where the world stands in front of it.
 * tint: its color, linear, luminance 1. Returns shineOf's { D, rgb, s2, sum } or null.
 */
export function ringShineOf(body, P, Ls, ring, kAt, tint = [1, 1, 1], nr = RING.radii, na = RING.around) {
  const C = body.c, R = body.R, ax = (body.basis || [[1, 0, 0], [0, 1, 0], [0, 0, 1]])[2], e1 = body.basis[0], e2 = body.basis[1];
  const mu0 = ax[0] * Ls[0] + ax[1] * Ls[1] + ax[2] * Ls[2];
  if (Math.abs(mu0) < 1e-4) return null; // (the star in the ring's plane: edge on, unlit)
  const dx = P[0] - C[0], dy = P[1] - C[1], dz = P[2] - C[2], side = dx * ax[0] + dy * ax[1] + dz * ax[2];
  const litFace = side * mu0 > 0, r0 = ring.inner * R, r1 = ring.outer * R, dr = (r1 - r0) / nr, dp = (2 * Math.PI) / na;
  const F = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], Fs = [0, 0, 0];
  for (let i = 0; i < nr; i++) {
    const rr = r0 + (i + 0.5) * dr, k = Math.max(0, Math.min(1, kAt(rr / R)));
    if (k <= 0) continue;
    const L0 = (RING.albedo * k * Math.abs(mu0)) / Math.PI * (litFace ? 1 : RING.through * (1 - k));
    if (L0 <= 0) continue;
    for (let j = 0; j < na; j++) {
      const ph = (j + 0.5) * dp, c = Math.cos(ph) * rr, sn = Math.sin(ph) * rr;
      const sx = e1[0] * c + e2[0] * sn, sy = e1[1] * c + e2[1] * sn, sz = e1[2] * c + e2[2] * sn; // (from the world's middle)
      // in the world's shadow: behind it from the star, within its radius of the line through its middle
      const sl = sx * Ls[0] + sy * Ls[1] + sz * Ls[2];
      if (sl < 0 && sx * sx + sy * sy + sz * sz - sl * sl < R * R) continue;
      const vx = sx - dx, vy = sy - dy, vz = sz - dz, d2 = vx * vx + vy * vy + vz * vz, d = Math.sqrt(d2), w = [vx / d, vy / d, vz / d];
      // the world in front of it: the ray from the point to the patch through the sphere
      const b = dx * w[0] + dy * w[1] + dz * w[2], cc = dx * dx + dy * dy + dz * dz - R * R, disc = b * b - cc;
      if (disc > 0) { const t = -b - Math.sqrt(disc); if (t > 0 && t < d) continue; }
      const dw = (rr * dr * dp * Math.abs(w[0] * ax[0] + w[1] * ax[1] + w[2] * ax[2])) / d2;
      for (let q = 0; q < 3; q++) { const e = L0 * tint[q] * dw; F[q][0] += e * w[0]; F[q][1] += e * w[1]; F[q][2] += e * w[2]; Fs[q] += e; }
    }
  }
  const FL = [0, 1, 2].map((a) => lum(F[0][a], F[1][a], F[2][a])), fl = Math.hypot(FL[0], FL[1], FL[2]), sum = lum(Fs[0], Fs[1], Fs[2]);
  if (!(fl > 1e-14)) return null;
  const D = [FL[0] / fl, FL[1] / fl, FL[2] / fl], rgb = [0, 1, 2].map((q) => Math.max(0, F[q][0] * D[0] + F[q][1] * D[1] + F[q][2] * D[2]));
  const cosS = Math.max(-1, Math.min(1, 2 * Math.min(1, fl / sum) - 1));
  return { D, rgb, s2: 1 - cosS * cosS, sum };
}

/** The share of a disk of radius a hidden by a disk of radius b, their middles c apart (all angles, small enough to take as flat). */
export function diskHidden(a, b, c) {
  if (c >= a + b) return 0;
  if (c <= Math.abs(b - a)) return b >= a ? 1 : (b * b) / (a * a);
  const a2 = a * a, b2 = b * b;
  const p = Math.acos(Math.max(-1, Math.min(1, (c * c + a2 - b2) / (2 * c * a)))), q = Math.acos(Math.max(-1, Math.min(1, (c * c + b2 - a2) / (2 * c * b))));
  const area = a2 * p + b2 * q - 0.5 * Math.sqrt(Math.max(0, (-c + a + b) * (c + a - b) * (c - a + b) * (c + a + b)));
  return Math.min(1, area / (Math.PI * a2));
}
/** How much of the star's disk a point P (km) sees past the worlds (1 all, 0 none: in a world's umbra); the star at the origin, radius starR (km). */
export function sunVisible(P, bodies, starR) {
  const dS = Math.hypot(P[0], P[1], P[2]);
  if (!(dS > 0)) return 1;
  const toS = [-P[0] / dS, -P[1] / dS, -P[2] / dS], aS = Math.asin(Math.min(1, Math.max(1e-6, starR / dS)));
  let vis = 1;
  for (const b of bodies) {
    if (b.kind === 'star' || !(b.R > 0)) continue;
    const vx = b.c[0] - P[0], vy = b.c[1] - P[1], vz = b.c[2] - P[2], d = Math.hypot(vx, vy, vz);
    if (d - b.R > dS) continue; // (beyond the star)
    const cosD = (vx * toS[0] + vy * toS[1] + vz * toS[2]) / d;
    const aB = Math.asin(Math.min(1, b.R / d)), sep = Math.acos(Math.max(-1, Math.min(1, cosD)));
    if (sep >= aB + aS) continue;
    vis *= 1 - diskHidden(aS, aB, sep);
    if (vis <= 0) return 0;
  }
  return vis;
}

/**
 * The frame's planetshine at P (km, the eye's place: every model of the frame is within tens of km of it). scene: {
 * bodies, star }; opts: { gridOf(b) (the color grid: colorGrid / flatGrid), albedo(b)? (default albedoOf(b.b)), tintOf(b)?
 * ({ c, k } or null), airTop(b) (km: how high its air goes; planetshine fades in from airTop to twice it, the air and the
 * ground's own light have the low flight), skip (a body to leave out: the giant whose air you are in), n (lights, 2) }.
 * Returns { lights: [{ id, D, rgb, s2 }] (the brightest first), ecl (the star's share seen, 1 none hidden) }.
 */
export function planetshineFrame(scene, P, opts = {}) {
  const bodies = scene.bodies || [], n = opts.n ?? 2, starR = scene.star ? scene.star.R : 696000;
  const cand = [];
  for (const b of bodies) {
    if (b.kind === 'star' || !(b.R > 0) || b === opts.skip) continue;
    const vx = P[0] - b.c[0], vy = P[1] - b.c[1], vz = P[2] - b.c[2], d = Math.hypot(vx, vy, vz);
    if (!(d > b.R)) continue;
    const A = opts.albedo ? opts.albedo(b) : albedoOf(b.b), lc = Math.hypot(b.c[0], b.c[1], b.c[2]) || 1;
    const cosA = -(vx * b.c[0] + vy * b.c[1] + vz * b.c[2]) / (d * lc), s = b.R / d;
    const est = A * s * s * (0.05 + (1 + cosA) / 2); // (a quick guess, to choose: the albedo, the solid angle, the lit share)
    if (est > PS.minE * 0.25) cand.push({ b, A, d, est });
  }
  // (a world's rings: their own light, where opts.ringOf(b) gives them { ring (inner, outer radii), kAt, tint })
  if (opts.ringOf) for (const b of bodies) {
    if (b.kind === 'star' || !b.rings || b === opts.skip) continue;
    const RG = opts.ringOf(b);
    if (!RG) continue;
    const d = Math.hypot(P[0] - b.c[0], P[1] - b.c[1], P[2] - b.c[2]), s = (RG.ring.outer * b.R) / Math.max(d, b.R);
    cand.push({ b, RG, d, est: RING.albedo * 0.3 * s * s });
  }
  cand.sort((x, y) => y.est - x.est);
  const lights = [];
  for (const { b, A, d, RG } of cand.slice(0, n + 1)) {
    const lc = Math.hypot(b.c[0], b.c[1], b.c[2]) || 1, Ls = [-b.c[0] / lc, -b.c[1] / lc, -b.c[2] / lc];
    const S = RG ? ringShineOf(b, P, Ls, RG.ring, RG.kAt, RG.tint) : shineOf(b, P, Ls, A, opts.gridOf ? opts.gridOf(b) : flatGrid([160, 160, 160]), opts.tintOf ? opts.tintOf(b) : null);
    if (!S) continue;
    const top = opts.airTop && !RG ? opts.airTop(b) : 0, alt = d - b.R, f = top > 0 ? Math.max(0, Math.min(1, (alt - top) / top)) : 1, fade = f * f * (3 - 2 * f);
    const rgb = S.rgb.map((v) => v * fade * PS.gain);
    if (Math.max(rgb[0], rgb[1], rgb[2]) < PS.minE) continue;
    lights.push({ id: RG ? `${b.id}:rings` : b.id, D: S.D, rgb, s2: S.s2, lit: S.lit });
  }
  lights.sort((x, y) => Math.max(...y.rgb) - Math.max(...x.rgb));
  return { lights: lights.slice(0, n), ecl: sunVisible(P, bodies, starR) };
}

/**
 * The uniforms for the models' shader: two lights, each the light's direction in the eye's axes (x along cam.r, y cam.u,
 * z cam.f: the shader turns it into each instance's frame by the instance's own rows) and its s2, then its color (linear,
 * relative to the star's light) and 1 for on. 16 floats; all 0 with none.
 */
export function psUniforms(F, cam, out = new Float32Array(16)) {
  out.fill(0);
  if (!F) return out;
  F.lights.slice(0, 2).forEach((L, i) => {
    const D = L.D, o = i * 8;
    out[o] = D[0] * cam.r[0] + D[1] * cam.r[1] + D[2] * cam.r[2];
    out[o + 1] = D[0] * cam.u[0] + D[1] * cam.u[1] + D[2] * cam.u[2];
    out[o + 2] = D[0] * cam.f[0] + D[1] * cam.f[1] + D[2] * cam.f[2];
    out[o + 3] = L.s2;
    out[o + 4] = L.rgb[0]; out[o + 5] = L.rgb[1]; out[o + 6] = L.rgb[2]; out[o + 7] = 1;
  });
  return out;
}
