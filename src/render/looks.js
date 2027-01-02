// The looks of worlds made by hand, by name (a body's `look`): what each one's texture is painted from, and what else
// about how it's drawn is its own. celestial.js paints the textures from these (and stamps their craters in the
// ground), render.js and sysmap.js edge them with their air, and atmosphere.js flies in a giant's weather. A body
// without a look, or with a look not here, is drawn from its type as before.
//
// Each look is { palette, face, ... }:
// - palette: its colors (typePalette's answer for it): `a` (or `ocean`, `base`) is the world seen as a dot, `dark` its
//   rock seen close, and Mavis 1102's `glow`, `limb` and `halo` as the renderer has always read them.
// - face(P, s, x, y, z, b): its color at a direction in the texture's own frame (y up the north pole; longitude
//   atan2(z, x), east from the body's e1 axis, which is the prime meridian), as [r, g, b] or { c, cloud (0..1),
//   glow (0..1), sea (true where it's water) }. s is the texture's seed, b the body.
// - seed: 'look' (the default: seeded by the look's name, the same in any system), 'each' (by the look's name and the
//   body's id: a look shared by many bodies, each its own), or 'body' (by the system and the body, as a generated
//   world is: Mavis 1102 and Damian 1020 keep the faces they've always had).
// - clouds: 'face' for a cloud layer from the face (drawn over it, drifting), cloudK its densest (0..255), cloudC its
//   color; glow: true for a channel of what glows of its own; sea: true for a sea mask (where you can't land).
// - craters: the ones stamped in the ground (the texture paints them too): [{ la, lo, r }] in degrees, or a function
//   (s, b) returning them; none if left out.
// - air: how thick its air is drawn at the limb (0..1; else the atmosphere's own), rim: the air's color at the limb,
//   sky: its color from inside it (else the rim's), skyK: how strongly its sky is drawn from inside the air (else its
//   thickness: Mars's thin air still has a butterscotch sky), dust: how much dust or haze its air carries, which glows
//   when you look toward the star through it (render/scatter.js; else by its type), seaK: how high its seas run, weather: a giant's
//   (atmosphere.js; its detailK how strongly the generic cloud mottling shows close up, flowK how fast its clouds drift).
//
// The Sun's worlds are painted from real positions (Earth's map, the Moon's maria, Mars's markings, the moons'
// craters...): latitude north up the body's axis, longitude east from its prime meridian, which is texture longitude
// 0, the body's e1 axis at spin 0 (IAU longitudes; for a moon locked to its planet, longitude 0 is the middle of the
// face toward it). The system's builder turns each body so that its prime meridian faces where it should. North is
// always the pole on the ecliptic's north side (the IAU's for the planets and their moons: Venus's and Uranus's,
// which turn backward about it, and Triton's, Miranda's and the other moons going round backward); Pluto and Charon,
// mapped with the right-hand-rule pole north, are turned over to match.
import { mix, mul, hash, fbm3, clamp01 } from './gfx.js';
import { earthMap, EARTH_W, EARTH_H, EARTH_CLASSES, EARTH_WATER } from './earthmap.js';
import { regionsOf, planeOf, edgeM, cracksAt } from '../flight/lakes.js';

const D = 180 / Math.PI, R = Math.PI / 180;

// ───────────────────────── shared pieces ─────────────────────────
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const latOf = (y) => Math.asin(y < -1 ? -1 : y > 1 ? 1 : y) * D;
const lonOf = (x, z) => { const l = Math.atan2(z, x) * D; return l < 0 ? l + 360 : l; };
/** The way from longitude b to longitude a, degrees (−180..180). */
const dLon = (a, b) => { let d = (a - b) % 360; if (d > 180) d -= 360; else if (d < -180) d += 360; return d; };
/** A unit direction at a latitude and an east longitude (degrees), in the texture's frame. */
export const dirAt = (la, lo) => [Math.cos(la * R) * Math.cos(lo * R), Math.sin(la * R), Math.cos(la * R) * Math.sin(lo * R)];
const band = (la, l0, w) => Math.exp(-(((la - l0) / w) ** 2));
const smooth = (e0, e1, v) => { const t = clamp01((v - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
/** An oval patch round (la0, lo0), its half-widths north-south and east-west in degrees along the ground: 1 at its middle. */
const oval = (la, lo, la0, lo0, rLa, rLo) => {
  const a = (la - la0) / rLa;
  if (a > 3.2 || a < -3.2) return 0;
  const b = (dLon(lo, lo0) * Math.cos(la0 * R)) / rLo;
  return Math.exp(-(a * a + b * b));
};
/** A round patch, r degrees its half-width, by the angle to its middle c (a direction). */
const patch = (x, y, z, c, r) => Math.exp((-2 * (1 - (x * c[0] + y * c[1] + z * c[2]))) / (r * R) ** 2);
/** The angle (degrees) from a point to a direction. */
const angTo = (x, y, z, c) => Math.acos(Math.max(-1, Math.min(1, x * c[0] + y * c[1] + z * c[2]))) * D;
/** How far (degrees along the ground, about) a point is from a path of [lat, lon] points. */
function fromPath(la, lo, path) {
  let best = 1e9;
  for (let k = 0; k + 1 < path.length; k++) {
    const [a0, o0] = path[k], [a1, o1] = path[k + 1], cl = Math.cos(((a0 + a1) / 2) * R);
    const px = dLon(lo, o0) * cl, py = la - a0, vx = dLon(o1, o0) * cl, vy = a1 - a0, L = vx * vx + vy * vy;
    const t = L > 0 ? clamp01((px * vx + py * vy) / L) : 0;
    best = Math.min(best, Math.hypot(px - vx * t, py - vy * t));
  }
  return best;
}
/** A color blended from a table of [latitude, color] stops (south to north), its bands' edges softened over `soft`°. */
function bands(stops, la, soft = 1.2) {
  let k = 0;
  while (k < stops.length - 1 && la > stops[k + 1][0]) k++;
  const next = stops[k + 1];
  if (!next) return stops[k][1];
  const prev = stops[k - 1];
  let c = mix(stops[k][1], next[1], smooth(next[0] - soft, next[0] + soft, la));
  if (prev) c = mix(prev[1], c, smooth(stops[k][0] - soft, stops[k][0] + soft, la));
  return c;
}
/**
 * A quick value noise (0..1) on a 3D lattice, its hash inlined (the textures of the Sun's worlds are made with it, a
 * good deal faster than gfx.js's; Mavis 1102's and Damian 1020's keep that one, so they stay as they were).
 */
const h3 = (i, j, k, s) => {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1440662683) + Math.imul(s, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function vnoise(x, y, z, s) {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  let tx = x - x0, ty = y - y0, tz = z - z0;
  tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty); tz = tz * tz * (3 - 2 * tz);
  const a = h3(x0, y0, z0, s), b = h3(x0 + 1, y0, z0, s), c = h3(x0, y0 + 1, z0, s), d = h3(x0 + 1, y0 + 1, z0, s);
  const e = h3(x0, y0, z0 + 1, s), f = h3(x0 + 1, y0, z0 + 1, s), g = h3(x0, y0 + 1, z0 + 1, s), q = h3(x0 + 1, y0 + 1, z0 + 1, s);
  const ab = a + (b - a) * tx, cd = c + (d - c) * tx, ef = e + (f - e) * tx, gq = g + (q - g) * tx;
  const l0 = ab + (cd - ab) * ty, l1 = ef + (gq - ef) * ty;
  return l0 + (l1 - l0) * tz;
}
function vfbm(x, y, z, s, oct = 3) {
  let a = 0.5, f = 1, v = 0, n = 0;
  for (let i = 0; i < oct; i++) { v += a * vnoise(x * f, y * f, z * f, s + i * 31); n += a; a *= 0.5; f *= 2.03; }
  return v / n;
}
/** A look's pieces made once for a texture seed (the last seed's kept: a texture's texels all share one). */
const perSeed = (make) => { let s0 = NaN, v = null; return (s, b) => { if (s !== s0 || !v) { v = make(s, b); s0 = s; } return v; }; };

/**
 * A crater made ready to paint (la, lo its middle, r its radius, in degrees): its middle and the east and north there,
 * how far it reaches, and its rays. o: fresh (its blanket's brightness, 0..1), rays (their brightness), rayLen (how far
 * they run, in radii), rayN, rayC; floor (its floor's color) and floorA (how much), floorK (its floor's shade), wall
 * (how strongly its walls are shaded, lit from the west), rimK (its rim's brightness), peak (a central peak).
 */
function craterAt(la, lo, r, o = {}, seed = 0) {
  const n = dirAt(la, lo), e = [-Math.sin(lo * R), 0, Math.cos(lo * R)], u = [-Math.sin(la * R) * Math.cos(lo * R), Math.cos(la * R), -Math.sin(la * R) * Math.sin(lo * R)];
  const reach = o.rays ? o.rayLen || 8 : 2.4;
  const rayA = o.rays ? Array.from({ length: o.rayN || 16 }, (_, k) => ({ a: hash(k, 1, seed + 91) * Math.PI * 2, w: 0.03 + 0.09 * hash(k, 2, seed + 91) ** 2, l: 0.25 + 0.75 * hash(k, 3, seed + 91), b: 0.3 + 0.7 * hash(k, 4, seed + 91) })) : null;
  return { la, lo, r, n, e, u, rad: r * R, cos: Math.cos(Math.min(Math.PI, r * R * reach)), reach, rayA, seed, ...o };
}
/** A crater's mark on a color at a point: its floor, walls lit from the west, a bright rim, its blanket and rays. */
function paintCrater(c, x, y, z, C) {
  const d = x * C.n[0] + y * C.n[1] + z * C.n[2];
  if (d < C.cos) return c;
  const th = Math.acos(d > 1 ? 1 : d) / C.rad;
  const pe = x * C.e[0] + y * C.e[1] + z * C.e[2], pu = x * C.u[0] + y * C.u[1] + z * C.u[2], pl = Math.hypot(pe, pu) || 1;
  let k = 1;
  if (th < 1) {
    if (C.floor) c = mix(c, C.floor, smooth(0.95, 0.75, th) * (C.floorA ?? 1));
    k *= 1 - (1 - (C.floorK ?? 0.9)) * smooth(1, 0.7, th);
    k *= 1 + (C.wall ?? 0.32) * (pe / pl) * smooth(0.35, 0.95, th);
    if (C.peak && th < 0.2) k *= 1 + 0.35 * (1 - th / 0.2);
  }
  k *= 1 + (C.rimK ?? 0.22) * Math.exp(-(((th - 1) / 0.12) ** 2));
  if (th > 1 && C.fresh) k *= 1 + C.fresh * 0.4 * clamp01(1 - (th - 1) / 1.3);
  c = mul(c, k);
  if (C.rays && th > 0.8) {
    // the rays: streaks fanning out, broken along their length, over a bright halo fading from the rim
    const az = Math.atan2(pu, pe);
    let ray = 0.35 * Math.exp(-(th - 1) / 2.2);
    for (const q of C.rayA) {
      const da = Math.abs(Math.atan2(Math.sin(az - q.a), Math.cos(az - q.a)));
      const w = q.w * (1.2 / Math.max(1, th * 0.3));
      if (da < w * 3) ray = Math.max(ray, Math.exp(-((da / w) ** 2)) * q.b * clamp01(1 - (th - 1) / ((C.reach - 1) * q.l)) * (0.45 + 0.9 * vnoise(th * 0.8, q.a * 7, 0, C.seed)));
    }
    c = mix(c, C.rayC || [236, 236, 230], C.rays * clamp01(ray) * 0.7);
  }
  return c;
}
/**
 * A field of small craters (at most one to a cell of a grid F cells across the world, `dens` of the cells holding one,
 * each within its cell's middle, so only the cells beside a point need looking at): a brightness factor at a point,
 * floors darker, walls lit from the west, rims bright. k scales how strongly.
 */
function pockmarks(x, y, z, s, F, dens, k = 1) {
  if (k <= 0.01) return 1;
  const px = x * F, py = y * F, pz = z * F, ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz), fx = px - ix, fy = py - iy, fz = pz - iz;
  const el = Math.hypot(x, z) || 1, ex = -z / el, ez = x / el;
  let m = 1;
  for (let a = fx < 0.12 ? -1 : 0, a1 = fx > 0.88 ? 1 : 0; a <= a1; a++) for (let b = fy < 0.12 ? -1 : 0, b1 = fy > 0.88 ? 1 : 0; b <= b1; b++) for (let c = fz < 0.12 ? -1 : 0, c1 = fz > 0.88 ? 1 : 0; c <= c1; c++) {
    const i = ix + a, j = iy + b, l = iz + c;
    if (h3(i, j, l, s) > dens) continue;
    const r = 0.1 + 0.22 * h3(i, j, l, s + 4) ** 2;
    const dx = px - (i + 0.32 + 0.36 * h3(i, j, l, s + 1)), dy = py - (j + 0.32 + 0.36 * h3(i, j, l, s + 2)), dz = pz - (l + 0.32 + 0.36 * h3(i, j, l, s + 3)), d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > r * r * 1.69) continue;
    const dd = Math.sqrt(d2), t = dd / r;
    if (t < 1) m *= 0.86 + 0.3 * ((dx * ex + dz * ez) / (dd + 1e-9)) * t;
    m *= 1 + 0.16 * Math.exp(-(((t - 1.02) / 0.12) ** 2));
  }
  return 1 + (m - 1) * k;
}
/** Craters' spots for the ground from a [{ la, lo, r }] list (degrees): [{ c (the texture's frame), rad }]. */
const spotsOf = (list) => list.map(({ la, lo, r }) => ({ c: dirAt(la, lo), rad: r * R }));
/** The big craters of a generic cratered world: nine, from its seed, as a generated world's are drawn. */
function nineCraters(s) {
  const out = [];
  for (let k = 0; k < 9; k++) {
    const cx = hash(k, 1, s) * 2 - 1, cy = hash(k, 2, s) * 2 - 1, cz = hash(k, 3, s) * 2 - 1, cl = Math.hypot(cx, cy, cz) || 1;
    out.push({ la: Math.asin(cy / cl) * D, lo: lonOf(cx / cl, cz / cl), r: (0.06 + hash(k, 4, s) * 0.12) * D });
  }
  return out;
}

// ───────────────────────── Mavis 1102 ─────────────────────────
/**
 * Mavis 1102's colors, from the painting it's made from (seen from about 16° south of its equator): a muddy dark north
 * with white streaks and a white storm spot, a red middle, and in the south two broad dark bands, each with pale
 * streaks along its southern edge (white under the upper, a lavender-silver sheen under the lower), a thread of gold
 * between them, red below, and near the south pole a band lit from within (`glow`, the color picked off the painting).
 * Its limb burns orange-red (`limb`); a violet haze rings it (`halo`); `c` is the haze's blue-green.
 */
const MAVIS_PAL = {
  a: [150, 64, 58], mud: [84, 50, 50], mudDark: [62, 38, 42], brown: [104, 70, 54], c: [61, 88, 97],
  trough: [46, 38, 48], black: [26, 22, 28], edge: [222, 218, 232], sheen: [168, 166, 198], lavender: [142, 120, 160],
  gold: [188, 132, 78], south: [128, 50, 46], bright: [214, 74, 64], pole: [108, 42, 40], glow: [189, 99, 102],
  limb: [212, 88, 62], halo: [125, 96, 168],
};
/** Mavis 1102's face, as painted (y: north, up the texture's axis). Its color, and how much of its glow (0..1). */
function mavisFace(P, s, x, y, z) {
  const lon = Math.atan2(z, x), turb = fbm3(x * 2.2, y * 3, z * 2.2, s, 3) - 0.5;
  const D = 180 / Math.PI, lat = Math.asin(Math.max(-1, Math.min(1, y))) * D + turb * 3 + 1.2 * Math.sin(lon * 2 + 0.6);
  const g = (l0, w) => Math.exp(-(((lat - l0) / w) ** 2)); // (a band round a latitude, degrees)
  // strokes: broken along their length, as a brush leaves them
  const stroke = (k, cut, sx = 9) => clamp01((fbm3(x * sx, y * 40, z * sx, s + k, 2) - cut) * 4);
  // the bands swell and taper round the world
  const swell = (k) => 0.6 + 0.8 * fbm3(x * 1.6, y * 0.5, z * 1.6, s + k, 2);
  const mott = fbm3(x * 5, y * 14, z * 5, s + 3, 3) - 0.5;
  // the north: a muddy dark, mottled with brown; redder toward the middle, red again south of the bands
  let c = mix(P.mud, P.mudDark, clamp01(0.5 + mott * 1.6));
  c = mix(c, P.brown, clamp01((fbm3(x * 3, y * 8, z * 3, s + 5, 2) - 0.55) * 3) * 0.6);
  c = mix(c, P.a, clamp01((8 - lat) / 14) * 0.85);
  c = mix(c, P.south, clamp01((-48 - lat) / 6));
  c = mix(c, P.bright, g(-60, 4) * 0.2);
  c = mix(c, P.pole, clamp01((-77 - lat) / 6));
  // white streaks in the north, and its white storm spot (with a speck beside it)
  c = mix(c, P.edge, g(10, 1.6) * stroke(31, 0.6, 3) * 0.85);
  c = mix(c, P.edge, g(5, 1.1) * stroke(33, 0.64, 3) * 0.6);
  const spot = (la, lo, r) => { const dl = (lat - la) / r, dn = Math.atan2(Math.sin(lon - lo), Math.cos(lon - lo)) * D * Math.cos(la / D) / (r * 1.6); return Math.exp(-(dl * dl + dn * dn) * 2.5); };
  c = mix(c, [236, 234, 240], Math.max(spot(15.6, 0.8, 1.3), spot(13.2, 0.86, 0.45) * 0.8));
  // the upper dark band (−13°), white streaks along its southern edge in a lavender haze
  const w1 = swell(41);
  c = mix(c, P.trough, g(-13, 3.4 * w1) * 0.9);
  c = mix(c, P.black, g(-11.5, 1.3 * w1) * 0.6);
  c = mix(c, P.lavender, g(-20, 2.6) * 0.45);
  c = mix(c, P.edge, g(-20.5, 1.1) * stroke(43, 0.45) * 0.95);
  // a thread of gold between the bands
  c = mix(c, P.gold, g(-28, 1.4) * stroke(45, 0.5, 6) * 0.8);
  // the lower dark band (−36°), black along its northern edge, a lavender-silver sheen under it with white in it
  const w2 = swell(47);
  c = mix(c, P.trough, g(-35.5, 2.8 * w2) * 0.92);
  c = mix(c, P.black, g(-33.8, 1.2 * w2) * 0.75);
  c = mix(c, P.sheen, g(-42.5, 3.2 * w2) * 0.75);
  c = mix(c, P.edge, g(-42, 1) * stroke(49, 0.5) * 0.7);
  // the band lit from within near the south pole (−66°): bright red, glowing, thin, thinning and swelling along its length
  const gw = 0.6 + 1.8 * clamp01((fbm3(x * 1.4, y * 0.3, z * 1.4, s + 53, 3) - 0.36) / 0.28);
  const glow = g(-66, gw) * (0.6 + 0.4 * stroke(51, 0.4, 2.5));
  c = mix(c, P.bright, glow * 0.9);
  return { c, glow };
}
/**
 * Mavis 1102's weather, as painted (its colors from its palette): a jet under the white streaks of the north, one
 * along each of the two dark bands in the south (−13° and −36°), and its storm the white spot in the north (15.6°).
 */
const MAVIS_WEATHER = {
  id: 'mavis', referenceTempK: 165,
  jets: [{ latitude: 0.17, width: 0.1, eastMS: 150 }, { latitude: -0.23, width: 0.09, eastMS: 105 }, { latitude: -0.63, width: 0.1, eastMS: -85 }],
  // (a northern anticyclone, turning clockwise seen from above: its windMS negative)
  storm: { latitude: 0.272, longitude: 0.8, width: 0.07, driftRadS: -0.000002, windMS: -85 },
  // (and its great storm, a cyclone made from the world's seed between its two dark southern belts: flight/greatstorm.js)
  great: 'seed', greatLat: [-0.5, -0.38],
  // (its storms' lives, flight/storm-life.js: sparse, so most of the time it looks as painted, storms coming and going over it; 2027-01-02)
  life: { rate: 0.35 },
  haze: [61, 88, 97], deck: [150, 64, 58], trough: [46, 38, 48], edge: [222, 218, 232],
};

// ───────────────────────── Damian 1020 ─────────────────────────
/** Damian 1020's colors: its ocean by depth (the abyss, the open sea, drowned plateaus, reefs), its ice, its storms. */
const DAMIAN_PAL = {
  abyss: [14, 30, 78], deep: [22, 58, 118], open: [30, 92, 146], shelf: [38, 140, 162], reef: [86, 196, 186], ice: [222, 236, 246],
  ocean: [22, 58, 118], shallow: [38, 140, 162], land: [38, 140, 162], desert: [38, 140, 162],
};
/**
 * How deep Damian 1020's sea floor lies at a point of its face (y: north), 0 (shallow) to 1 (the abyss): broad basins
 * and ridges, drowned plateaus standing up toward the surface here and there. The face's colors are painted from it,
 * and the sea (src/flight/sea.js) reads it for the depth in meters, so the shallows seen from orbit are the shallows
 * the waves feel. s: the texture's seed (textureSeed in celestial.js).
 */
export function damianDepth(s, x, y, z) {
  const floor = fbm3(x * 1.6 + 3, y * 1.6, z * 1.6, s + 61, 5), plateau = clamp01((fbm3(x * 3.2, y * 3.2, z * 3.2 + 7, s + 63, 4) - 0.56) * 5);
  return clamp01(1 - floor * 1.15 - plateau * 0.75);
}
/**
 * Damian 1020's face (y: north): one ocean, its color by the depth of the water, the abyss's indigo to the turquoise
 * over drowned plateaus, reefs ringing their crests; a little ice at the poles. Its clouds (0..1): storm tracks along
 * the middle latitudes and white spirals turning round their eyes, anticlockwise in the north, clockwise in the south.
 */
function damianFace(P, s, x, y, z) {
  const lat = Math.asin(Math.max(-1, Math.min(1, y))), lon = Math.atan2(z, x);
  const depth = damianDepth(s, x, y, z); // (0 shallow .. 1 the abyss)
  let c = depth > 0.6 ? mix(P.deep, P.abyss, (depth - 0.6) / 0.4) : depth > 0.3 ? mix(P.open, P.deep, (depth - 0.3) / 0.3) : mix(P.shelf, P.open, depth / 0.3);
  // reefs: bright rings round the plateaus' crests, broken
  const crest = Math.exp(-(((depth - 0.08) / 0.05) ** 2)) * clamp01((fbm3(x * 14, y * 14, z * 14, s + 65, 2) - 0.42) * 4);
  c = mix(c, P.reef, crest * 0.8);
  // currents: faint streaks of lighter and darker water drawn out along the latitudes
  c = mul(c, 0.94 + 0.12 * fbm3(x * 4, y * 22, z * 4, s + 67, 3));
  // ice at the poles, ragged
  const ice = clamp01((Math.abs(y) - 0.9 + (fbm3(x * 6, y * 6, z * 6, s + 69, 3) - 0.5) * 0.12) * 30);
  c = mix(c, P.ice, ice);
  // the clouds: storm tracks, broken cloud, and the spirals
  const track = Math.exp(-(((Math.abs(lat) - 0.62) / 0.16) ** 2)) * 0.5 + Math.exp(-((lat / 0.12) ** 2)) * 0.35;
  let cloud = clamp01((fbm3(x * 3 + 11, y * 5, z * 3, s + 71, 4) - 0.55 + track * 0.3) * 2.6) * 0.85;
  for (let k = 0; k < 7; k++) {
    const sl = (hash(s + 73, k) - 0.5) * 1.5, slo = hash(s + 74, k) * Math.PI * 2, sr = 0.07 + hash(s + 75, k) * 0.1;
    const dl = lat - sl, dn = Math.atan2(Math.sin(lon - slo), Math.cos(lon - slo)) * Math.cos(sl), r = Math.hypot(dl, dn) / sr;
    if (r > 2.2) continue;
    const turn = sl >= 0 ? 1 : -1, th = Math.atan2(dl, dn) * turn;
    // arms winding in to the eye (log spirals), a clear eye in the middle
    const arms = 0.5 + 0.5 * Math.cos(2 * th - Math.log(r + 0.05) * 4.2);
    const body = Math.exp(-r * r * 0.7) * (0.45 + 0.75 * arms) * clamp01((r - 0.08) * 9);
    cloud = Math.max(cloud, clamp01(body * 1.15));
  }
  return { c, cloud };
}

// ───────────────────────── the Sun's worlds: the giants ─────────────────────────
/**
 * Jupiter: cream zones and red-brown belts by latitude (the Equatorial Zone, the North and South Equatorial Belts
 * darkest, the tropical and temperate zones and belts paler, gray-blue poles), the bands' edges churned; the Great Red
 * Spot at 22°S in its pale hollow in the South Tropical Zone; white ovals along 40°S and Oval BA at 33°S; dark blue
 * festoons trailing from the North Equatorial Belt's southern edge with white plumes between; dark barges in it; white
 * rifts in the South Equatorial Belt west of the spot.
 */
const JUPITER_PAL = { a: [212, 186, 150], c: [236, 226, 204], dark: [120, 90, 70] };
const JUPITER_BANDS = [
  [-90, [118, 118, 124]], [-60, [150, 140, 128]], [-50, [164, 144, 120]], [-44, [212, 202, 182]], [-37, [182, 148, 112]],
  [-29, [226, 214, 190]], [-19, [172, 114, 76]], [-7, [228, 206, 164]], [7, [160, 102, 68]], [17, [224, 210, 182]],
  [24, [186, 148, 112]], [31, [214, 202, 180]], [36, [180, 154, 124]], [43, [200, 188, 168]], [50, [156, 146, 132]], [60, [120, 118, 124]],
];
const GRS_LON = 290; // (where the Great Red Spot is painted: it drifts in System III, so any longitude is as true)
const jupiterBits = perSeed((s) => ({
  festoons: Array.from({ length: 11 }, (_, k) => { const l0 = (k / 11) * 360 + hash(k, 1, s) * 22, sl = 0.5 + hash(k, 2, s) * 0.7, len = 7 + hash(k, 3, s) * 9; return { path: [[6.6, l0], [6.6 - 2.4 * sl, l0 - len * 0.45], [6.6 - 5 * sl, l0 - len]], k: 0.45 + 0.4 * hash(k, 4, s), plume: l0 + 12 + hash(k, 5, s) * 10 }; }),
  barges: Array.from({ length: 5 }, (_, k) => k * 72 + 20 + hash(k, 6, s) * 30),
  ovals: Array.from({ length: 7 }, (_, k) => GRS_LON + 30 + k * 47 + hash(k, 7, s) * 12),
}));
function jupiterFace(P, s, x, y, z) {
  const la0 = latOf(y), lo = lonOf(x, z), A = Math.abs(la0), J = jupiterBits(s);
  // the bands' edges churned and waved, more so in the belts and toward the poles
  const t1 = vfbm(x * 3, y * 9, z * 3, s, 4) - 0.5, t2 = vfbm(x * 9, y * 26, z * 9, s + 3, 3) - 0.5, t3 = vfbm(x * 1.5, y * 4, z * 1.5, s + 13, 2) - 0.5;
  const la = la0 + t1 * (4 + A * 0.06) + Math.sin(lo * R * 7 + la0 * 0.3 + t3 * 6) * 0.8 + t2 * 1.6;
  let c = bands(JUPITER_BANDS, la, 1.6);
  // the belts' darker edges and mottling, their color changing along them; the zones' streaks drawn out east and west
  const belt = band(la, 12, 5) + band(la, -13, 6);
  c = mul(c, 1 + t2 * (0.16 + 0.34 * belt) + t3 * 0.18);
  if (A > 22) c = mix(c, [196, 184, 166], smooth(22, 48, A) * 0.35); // (the temperate bands fainter toward the poles)
  c = mul(c, 1 - 0.1 * (band(la, 8, 1.2) + band(la, 16, 1.4) + band(la, -8.5, 1.3) + band(la, -18, 1.2)));
  // the poles: mottled, small storms in gray-blue
  if (A > 50) c = mix(c, mul([120, 122, 134], 0.85 + 0.4 * vfbm(x * 14, y * 14, z * 14, s + 5, 2)), smooth(52, 66, A) * 0.7);
  if (la0 > -3 && la0 < 10) {
    // the Equatorial Zone's ochre haze; the festoons, dark blue, trailing southwest from the belt's edge; white plumes
    c = mix(c, [210, 170, 116], band(la0, 1, 3.5) * 0.4 * clamp01(t1 * 3 + 0.5));
    for (const f of J.festoons) {
      const d = fromPath(la0, lo, f.path);
      if (d < 3) c = mix(c, [100, 104, 122], Math.exp(-((d / (0.8 + 0.4 * (6.6 - la0) / 5)) ** 2)) * f.k * 0.75 * clamp01((la0 + 0.5) / 4) * (0.6 + t2 * 1.5));
      c = mix(c, [244, 238, 226], oval(la0, lo, 3, f.plume, 2.2, 6) * 0.45);
    }
  }
  if (la0 > 12 && la0 < 19) for (const o of J.barges) c = mix(c, [112, 62, 46], oval(la0, lo, 15.5, o, 1, 2.4) * 0.7);
  // white rifts in the South Equatorial Belt west of the spot
  if (la0 > -20 && la0 < -6) {
    const w = clamp01(-dLon(lo, GRS_LON) / 25) * clamp01(1 + dLon(lo, GRS_LON) / 110) * band(la0, -13, 4);
    if (w > 0) c = mix(c, [232, 220, 200], w * clamp01((vfbm(x * 9, y * 22, z * 9, s + 9, 3) - 0.5) * 4));
  }
  if (la0 > -36 && la0 < -9) {
    // the Great Red Spot: its red core swirling, a paler ring round it, and the bright hollow it sits in
    const g = oval(la0, lo, -22.2, GRS_LON, 5.2, 8.6), hollow = oval(la0, lo, -22.2, GRS_LON, 8.5, 13.5);
    c = mix(c, [238, 226, 206], clamp01(hollow * 1.3 - g * 1.6) * 0.75);
    if (g > 0.05) {
      const sw = Math.atan2(la0 + 22.2, dLon(lo, GRS_LON) * 0.6);
      const swirl = 0.5 + 0.5 * Math.sin(sw * 2 + Math.log(1.05 - g) * 5 + t2 * 6);
      c = mix(c, mix([200, 112, 78], [224, 150, 108], swirl), smooth(0.12, 0.45, g));
      c = mix(c, [186, 92, 62], smooth(0.7, 0.95, g) * 0.6);
    }
  }
  if (la0 > -44 && la0 < -29) {
    // white ovals along 40°S, and Oval BA at 33°S (white, its middle reddish)
    for (const o of J.ovals) c = mix(c, [244, 240, 232], oval(la0, lo, -40.5, o, 1.4, 2.2) * 0.9);
    const ba = oval(la0, lo, -33, GRS_LON + 62, 2.3, 3.4);
    c = mix(mix(c, [238, 226, 216], ba), [208, 150, 124], smooth(0.6, 0.95, ba) * 0.5);
  }
  return c;
}
/** Jupiter's winds: its jets (the strongest at 24°N), the Great Red Spot turning anticlockwise (south: an anticyclone). */
const JUPITER_WEATHER = {
  id: 'jupiter', referenceTempK: 165,
  jets: [
    { latitude: 7 * R, width: 3.5 * R, eastMS: 110 }, { latitude: -7 * R, width: 3.5 * R, eastMS: 120 },
    { latitude: 17.5 * R, width: 2.5 * R, eastMS: -30 }, { latitude: 23.7 * R, width: 2 * R, eastMS: 160 },
    { latitude: -17 * R, width: 2.8 * R, eastMS: -55 }, { latitude: -26.5 * R, width: 2.3 * R, eastMS: 45 },
    { latitude: 35.5 * R, width: 2 * R, eastMS: 35 }, { latitude: -39.5 * R, width: 2 * R, eastMS: 40 },
  ],
  storm: { latitude: -22.2 * R, longitude: GRS_LON * R, width: 5.2 * R, driftRadS: 0, windMS: 120 },
  haze: [168, 176, 190], deck: [214, 196, 160], trough: [122, 82, 58], edge: [240, 234, 220],
};

/**
 * Saturn: muted butterscotch bands, low in contrast, a bright cream equator; the north polar hexagon at 78°N (a jet
 * six-sided round the pole, its edge a dark line), blue-gray inside it round a dark vortex at the pole; a dark vortex at
 * the south pole.
 */
const SATURN_PAL = { a: [214, 190, 140], c: [232, 214, 170], dark: [150, 130, 100] };
const SATURN_BANDS = [
  [-90, [170, 150, 118]], [-76, [196, 174, 134]], [-58, [206, 184, 142]], [-48, [192, 168, 126]], [-40, [206, 182, 136]],
  [-30, [198, 170, 122]], [-20, [226, 206, 158]], [20, [208, 180, 128]], [32, [202, 176, 126]], [42, [210, 188, 144]],
  [50, [196, 176, 138]], [60, [186, 178, 152]], [70, [176, 176, 160]],
];
function saturnFace(P, s, x, y, z) {
  const la0 = latOf(y), lo = lonOf(x, z);
  const n = vfbm(x * 3, y * 8, z * 3, s, 3) - 0.5, st = vfbm(x * 4, y * 40, z * 4, s + 3, 3) - 0.5;
  let c = bands(SATURN_BANDS, la0 + n * 2.2, 2);
  c = mul(c, 1 + st * 0.12 - 0.04 * band(la0, 0, 1.2) + 0.03 * band(la0, 12, 2) + 0.03 * band(la0, -12, 2));
  if (la0 > 60) {
    // the hexagon: its edge a darker jet, a pale line outside it, the blue-gray inside, the dark eye at the pole
    const colat = 90 - la0, th = ((((lo + 30) % 60) + 60) % 60) - 30, edge = colat - 11.8 / Math.cos(th * R);
    c = mix(c, mul([150, 166, 170], 1 + st * 0.2), smooth(0.6, -0.9, edge) * 0.8);
    c = mix(c, [124, 122, 108], Math.exp(-((edge / 0.75) ** 2)) * 0.85);
    c = mix(c, [226, 214, 182], Math.exp(-(((edge - 1.7) / 0.6) ** 2)) * 0.35);
    c = mix(c, [82, 88, 92], smooth(3.5, 0.8, colat) * 0.85);
  }
  if (la0 < -82) c = mix(c, [110, 96, 80], smooth(4, 1, 90 + la0) * 0.7);
  return c;
}
const SATURN_WEATHER = {
  id: 'saturn', referenceTempK: 134,
  jets: [
    { latitude: 0, width: 20 * R, eastMS: 400 }, { latitude: 47 * R, width: 3 * R, eastMS: 90 }, { latitude: -47 * R, width: 3 * R, eastMS: 90 },
    { latitude: 41 * R, width: 2.5 * R, eastMS: -25 }, { latitude: -41 * R, width: 2.5 * R, eastMS: -25 }, { latitude: 78 * R, width: 1.8 * R, eastMS: 100 },
  ],
  // (the north polar vortex in the hexagon: a cyclone, anticlockwise seen from above)
  storm: { latitude: 89 * R, longitude: 0, width: 2.5 * R, driftRadS: 0, windMS: 150 },
  // (its storms' lives, flight/storm-life.js: fewer than Jupiter's, and a great white storm once a cycle: Saturn's ~30 years scaled to a game year; 2027-01-02)
  life: { rate: 0.35, gws: { period: 365 * 86400 } },
  haze: [190, 178, 150], deck: [222, 200, 152], trough: [150, 128, 96], edge: [240, 230, 204], flowK: 0.35, detailK: 0.6,
};

/** Uranus: a pale cyan almost without features, faint bands, its north pole hooded brighter, a bright cloud or two. */
const URANUS_PAL = { a: [172, 218, 226], c: [196, 232, 236], dark: [120, 160, 170] };
function uranusFace(P, s, x, y, z) {
  const la0 = latOf(y), lo = lonOf(x, z), la = la0 + (vfbm(x * 2, y * 6, z * 2, s, 3) - 0.5) * 3;
  let c = mix([162, 208, 218], [180, 224, 230], smooth(-40, 10, la));
  c = mul(c, 1 + 0.035 * Math.sin(la * R * 9) + (vfbm(x * 3, y * 30, z * 3, s + 3, 2) - 0.5) * 0.05);
  c = mix(c, [206, 238, 240], smooth(50, 72, la) * 0.8);
  return mix(c, [236, 248, 250], Math.max(oval(la0, lo, 31, 150, 1.2, 4), oval(la0, lo, 27, 60, 0.9, 3)) * 0.45);
}
const URANUS_WEATHER = {
  id: 'uranus', referenceTempK: 76,
  jets: [{ latitude: 0, width: 22 * R, eastMS: -100 }, { latitude: 60 * R, width: 14 * R, eastMS: 250 }, { latitude: -60 * R, width: 14 * R, eastMS: 240 }],
  storm: { latitude: 28 * R, longitude: 110 * R, width: 3 * R, driftRadS: 0, windMS: -60 },
  haze: [150, 200, 214], deck: [176, 222, 228], trough: [120, 170, 186], edge: [226, 246, 248], flowK: 0.3, detailK: 0.2,
};

/**
 * Neptune: a deep blue, banded a little darker toward the south; the Great Dark Spot at 22°S with bright white clouds
 * along its southern edge, the small white Scooter further south, the second dark spot at 55°S with a bright core,
 * and bright cirrus streaks in the middle latitudes.
 */
const NEPTUNE_PAL = { a: [64, 100, 190], c: [120, 160, 230], dark: [40, 60, 130] };
const GDS_LON = 70;
function neptuneFace(P, s, x, y, z) {
  const la0 = latOf(y), lo = lonOf(x, z), la = la0 + (vfbm(x * 2.5, y * 7, z * 2.5, s, 3) - 0.5) * 3;
  let c = bands([[-90, [52, 82, 168]], [-70, [42, 70, 154]], [-55, [62, 98, 190]], [-30, [70, 108, 200]], [-8, [78, 118, 206]], [20, [66, 104, 196]], [55, [58, 92, 182]]], la, 4);
  const st = vfbm(x * 4, y * 30, z * 4, s + 3, 3);
  c = mul(c, 0.95 + st * 0.1);
  // bright cirrus: white streaks drawn out along the jets, in bands either side of the equator
  const cir = clamp01((st - 0.6) * 5) * (band(la, 27, 6) + band(la, -24, 5) + 0.7 * band(la, -68, 3) + 0.4 * band(la, 45, 5));
  c = mix(c, [236, 242, 250], cir * 0.85);
  if (la0 > -62 && la0 < -12) {
    // the Great Dark Spot and its companion clouds; the Scooter; the second dark spot with its bright middle
    const g = oval(la0, lo, -22, GDS_LON, 6.5, 15);
    c = mix(c, [32, 48, 118], smooth(0.25, 0.7, g) * 0.9);
    c = mix(c, [44, 66, 150], smooth(0.08, 0.3, g) * 0.4);
    c = mix(c, [240, 244, 252], Math.max(oval(la0, lo, -29.5, GDS_LON + 4, 1.4, 8), oval(la0, lo, -27, GDS_LON - 10, 1, 5) * 0.8) * 0.9);
    c = mix(c, [232, 238, 248], oval(la0, lo, -42, GDS_LON + 75, 1.8, 3.2) * 0.85);
    const d2 = oval(la0, lo, -55, GDS_LON + 150, 2.8, 5);
    c = mix(mix(c, [34, 52, 120], smooth(0.2, 0.6, d2) * 0.8), [220, 230, 248], smooth(0.75, 0.95, d2) * 0.8);
  }
  return c;
}
const NEPTUNE_WEATHER = {
  id: 'neptune', referenceTempK: 72,
  jets: [{ latitude: 0, width: 25 * R, eastMS: -400 }, { latitude: 70 * R, width: 12 * R, eastMS: 250 }, { latitude: -70 * R, width: 12 * R, eastMS: 250 }],
  // (the Great Dark Spot: a southern anticyclone, turning anticlockwise seen from above)
  storm: { latitude: -22 * R, longitude: GDS_LON * R, width: 6.5 * R, driftRadS: 0, windMS: 100, life: 'cycle' }, // (the Great Dark Spot comes and goes, as Voyager's did by 1994: flight/storm-life.js mainNow)
  haze: [70, 110, 190], deck: [72, 110, 200], trough: [36, 56, 130], edge: [232, 240, 252], flowK: 0.2, detailK: 0.5,
};

// ───────────────────────── the ice giant beside Mavis 1102 ─────────────────────────
/**
 * The ice giant beside Mavis 1102 (authored.js ICE_GIANT; the owner's find, Wren 4061 g: pale blue with white streaks and
 * bands): light blue and turquoise, softly banded, the methane's blue deepest in the middle latitudes and paler toward the
 * poles, its north hooded brighter; white bands and streaks drawn out along the jets; touches of other colors here and
 * there (a lavender sheen, a pale sea green, a faint gold); a faint dark storm spot at 24°S with white clouds along its
 * southern edge, a smaller one at 41°N with a bright core, and a few white ovals. The same in every galaxy.
 */
const ICE_PAL = { a: [128, 196, 214], c: [190, 230, 236], dark: [70, 128, 170] };
const ICE_BANDS = [
  [-90, [160, 206, 226]], [-66, [138, 192, 228]], [-52, [112, 172, 218]], [-40, [128, 190, 226]], [-30, [100, 168, 214]], [-17, [122, 194, 220]],
  [-6, [150, 210, 230]], [6, [138, 204, 226]], [17, [108, 178, 216]], [30, [104, 170, 214]], [44, [120, 186, 224]], [54, [94, 156, 208]], [68, [136, 194, 226]], [80, [176, 220, 234]],
];
const ICE_STORM_LON = 140;
function iceFace(P, s, x, y, z) {
  const la0 = latOf(y), lo = lonOf(x, z), la = la0 + (vfbm(x * 2.4, y * 6, z * 2.4, s, 3) - 0.5) * 3.2 + 0.8 * Math.sin((lo * R) * 2 + 1.1);
  let c = bands(ICE_BANDS, la, 3);
  // turquoise in the bands either side of the equator and in the south's middle latitudes, waxing and waning round the world
  const tq = (0.5 + 1.1 * vfbm(x * 1.5, y * 0.6, z * 1.5, s + 11, 2)) * (band(la, 12, 9) + band(la, -24, 8) + 0.8 * band(la, 37, 6) + 0.6 * band(la, -58, 7));
  c = mix(c, [64, 198, 180], clamp01(tq) * 0.85);
  // soft banding: a slight ripple of light and dark between the bands, and the streaks along them
  const st = vfbm(x * 4, y * 34, z * 4, s + 3, 3), fine = vfbm(x * 9, y * 70, z * 9, s + 5, 2);
  c = mul(c, 1 + 0.04 * Math.sin(la * R * 11) + (st - 0.5) * 0.1 + (fine - 0.5) * 0.05);
  // white bands, broken along their length as the jets draw them out
  const brk = (k, cut) => clamp01((vfbm(x * 6, y * 44, z * 6, s + k, 2) - cut) * 3.5);
  c = mix(c, [234, 246, 250], band(la, -36.5, 2.3) * (0.4 + 0.6 * brk(21, 0.35)) * 0.9);
  c = mix(c, [232, 244, 250], band(la, 24, 1.9) * (0.35 + 0.65 * brk(23, 0.4)) * 0.85);
  c = mix(c, [236, 246, 250], band(la, 59, 1.4) * brk(25, 0.45) * 0.75);
  c = mix(c, [226, 240, 246], band(la, -8, 1.1) * brk(27, 0.55) * 0.5);
  // bright streaks in the middle latitudes
  const cir = clamp01((st - 0.62) * 5) * (band(la, 31, 7) + band(la, -44, 6) + 0.5 * band(la, 3, 5));
  c = mix(c, [238, 246, 250], cir * 0.7);
  // touches of other colors here and there: a lavender sheen, a pale sea green, a faint gold
  const tint = (k, sx) => smooth(0.58, 0.7, vfbm(x * sx, y * sx * 2.5, z * sx, s + k, 3));
  c = mix(c, [156, 150, 214], tint(41, 2.2) * band(la, -50, 6) * 0.7);
  c = mix(c, [146, 214, 160], tint(43, 2.6) * band(la, 10, 6) * 0.6);
  c = mix(c, [218, 204, 150], tint(45, 3) * (band(la, 46, 4) + band(la, -20, 3)) * 0.55);
  c = mix(c, [178, 150, 200], tint(47, 4) * 0.3);
  // the north hooded brighter
  c = mix(c, [206, 236, 240], smooth(66, 84, la) * 0.55);
  if (la0 > -50 && la0 < 50) {
    // the faint dark storm at 24°S, white clouds along its southern edge; the smaller one at 41°N with its bright core; white ovals
    const g = oval(la0, lo, -24, ICE_STORM_LON, 4.2, 9);
    c = mix(c, [58, 112, 168], smooth(0.3, 0.75, g) * 0.55);
    c = mix(c, [80, 140, 186], smooth(0.08, 0.3, g) * 0.3);
    c = mix(c, [240, 246, 252], Math.max(oval(la0, lo, -29.2, ICE_STORM_LON + 3, 1.1, 5.5), oval(la0, lo, -27.6, ICE_STORM_LON - 7, 0.8, 3.2) * 0.8) * 0.8);
    const d2 = oval(la0, lo, 41, ICE_STORM_LON + 160, 2.2, 4);
    c = mix(mix(c, [64, 120, 172], smooth(0.25, 0.6, d2) * 0.5), [224, 240, 248], smooth(0.75, 0.95, d2) * 0.6);
    for (const [ola, olo, r] of [[-33, 260, 1.2], [18, 40, 1], [-12, 300, 0.9]]) c = mix(c, [236, 246, 250], oval(la0, lo, ola, olo, r, r * 2) * 0.75);
  }
  return c;
}
/** Its winds: a broad retrograde equatorial jet and strong prograde jets near ±60° (as the Sun's ice giants have), its dark storm turning anticlockwise (south: an anticyclone). */
const ICE_WEATHER = {
  id: 'mavis_ice', referenceTempK: 80,
  jets: [{ latitude: 0, width: 24 * R, eastMS: -220 }, { latitude: 58 * R, width: 13 * R, eastMS: 200 }, { latitude: -60 * R, width: 13 * R, eastMS: 210 }, { latitude: -36 * R, width: 3 * R, eastMS: 60 }],
  storm: { latitude: -24 * R, longitude: ICE_STORM_LON * R, width: 4.2 * R, driftRadS: 0, windMS: 90 },
  // (the air's colors: a cold methane haze, a pale blue deck, a deep turquoise-blue under it, the white of its bands; hazier than a gas giant's and its deck thinner)
  haze: [128, 196, 220], deck: [150, 210, 224], trough: [66, 130, 176], edge: [234, 246, 250], hazeK: 2.2, deckK: 0.85, flowK: 0.25, detailK: 0.6,
  methane: 1, // (the deep light bluer, not redder: methane takes the red out of the starlight as it goes down: haze.js, gpu-air-glsl.js)
};

// ───────────────────────── the inner worlds ─────────────────────────
/**
 * Mercury: gray, cratered all over, darker bluish low-reflectance patches and brighter smooth plains (the northern
 * plains, the floor of the Caloris Basin inside its ring of mountains); bright rayed craters (Hokusai, Kuiper,
 * Debussy, Degas); the big basins Rembrandt and Beethoven.
 */
const MERCURY_PAL = { a: [140, 134, 126], base: [140, 134, 126], dark: [96, 92, 88] };
const MERCURY_CRATERS = [
  { la: 30.5, lo: 170.2, r: 18.2, floor: [160, 150, 132], floorA: 0.3, floorK: 1.02, wall: 0, rimK: 0.09 },
  { la: -32.9, lo: 87.9, r: 8.4, floor: [150, 142, 130], floorA: 0.5, wall: 0.08 }, { la: -20.8, lo: 236.1, r: 7.4, floorA: 0.5, wall: 0.08 },
  { la: 57.8, lo: 16.8, r: 1.4, fresh: 1, rays: 1, rayLen: 30, rayN: 20 }, { la: -11.3, lo: 328.6, r: 0.9, fresh: 1, rays: 0.9, rayLen: 18 },
  { la: -33.9, lo: 347.5, r: 1.0, fresh: 1, rays: 0.9, rayLen: 22 }, { la: 37.1, lo: 232.9, r: 1.3, fresh: 0.8, rays: 0.6, rayLen: 10 },
  { la: -56, lo: 105, r: 3.5 }, { la: 8, lo: 290, r: 4 }, { la: -2, lo: 60, r: 3 },
];
const mercuryC = perSeed((s) => MERCURY_CRATERS.map((o, k) => craterAt(o.la, o.lo, o.r, o, s + k)));
function mercuryFace(P, s, x, y, z) {
  const la = latOf(y), n1 = vfbm(x * 3, y * 3, z * 3, s, 4), n2 = vfbm(x * 5 + 3, y * 5, z * 5, s + 3, 3);
  let c = mix(P.base, [114, 112, 114], clamp01((n1 - 0.5) * 2.4 + 0.3));
  c = mix(c, [96, 96, 100], clamp01((n2 - 0.6) * 3) * 0.8); // (low-reflectance material)
  c = mix(c, [156, 148, 134], smooth(50, 62, la) * 0.5 * clamp01(n1 * 2 - 0.4)); // (the northern plains)
  c = mul(c, pockmarks(x, y, z, s + 7, 14, 0.6, 1.1) * pockmarks(x, y, z, s + 9, 34, 0.5, 0.9));
  for (const q of mercuryC(s)) c = paintCrater(c, x, y, z, q);
  return c;
}

/**
 * Venus: its ground under the clouds (dark basalt plains, the highlands Ishtar Terra and Aphrodite Terra paler), and
 * over it the whole sky clouded: yellow-white, thin enough in the darker arms of its sideways Y (dark from the equator,
 * fanning west to the middle latitudes) and along its streaks to let a shade through, brighter at the polar collars.
 */
const VENUS_PAL = { a: [232, 214, 168], base: [92, 82, 70], dark: [70, 62, 54] };
function venusFace(P, s, x, y, z) {
  const la = latOf(y), lo = lonOf(x, z), n = vfbm(x * 4, y * 4, z * 4, s, 3);
  let c = mix(P.base, [76, 68, 60], clamp01((n - 0.45) * 2));
  const high = Math.max(oval(la, lo, 70, 0, 8, 35), oval(la, lo, -5, 105, 9, 50), oval(la, lo, 25, 285, 10, 18) * 0.7);
  c = mix(c, [128, 116, 100], smooth(0.3, 0.7, high + (n - 0.5) * 0.4));
  // the cloud deck: the Y's dark arms run west from the equator and fan out to about 40° north and south
  const f = (((lo - 200) % 360) + 360) % 360 / 360, armLat = 42 * smooth(0.1, 0.9, f);
  const y1 = Math.max(band(la, 0, 7) * (1 - f) * 0.9, band(la, armLat, 7), band(la, -armLat, 7)) * (0.4 + 0.6 * Math.sin(f * Math.PI));
  const streak = vfbm(x * 3, y * 16, z * 3, s + 7, 3) - 0.5;
  const cloud = clamp01(0.95 - y1 * 0.16 - Math.max(0, streak) * 0.14 + band(Math.abs(la), 66, 6) * 0.04 - band(Math.abs(la), 78, 4) * 0.05);
  return { c, cloud };
}

/**
 * Earth: its continents from the map (tools/earth-map.mjs: Natural Earth's land, ice, lakes and sea depths), each kind
 * of ground its own color, frayed into its neighbors' and varied; the seas by depth; the ice sheets and the pack ice;
 * snow on the high ranges. And its clouds, a layer of their own: the tropics' towers along the equator, clear skies over
 * the subtropics, the storm tracks of the middle latitudes with their cyclones winding (anticlockwise in the north,
 * clockwise in the south), the polar cloud.
 */
const EARTH_PAL = {
  a: [72, 112, 176], ocean: [22, 48, 104], shallow: [40, 96, 150], land: [74, 110, 56], desert: [206, 176, 124], ice: [236, 240, 246], dark: [92, 84, 72],
};
const EARTH_COLORS = {
  deep: [14, 34, 86], ocean: [20, 50, 110], shelf: [36, 92, 146], lake: [40, 80, 124], seaice: [216, 226, 234], ice: [236, 240, 246],
  tundra: [124, 118, 98], taiga: [44, 70, 46], forest: [60, 94, 50], grass: [146, 142, 92], desert: [212, 180, 128], arid: [172, 140, 100],
  savanna: [146, 132, 76], jungle: [32, 78, 38], mountain: [116, 102, 86], peaks: [178, 174, 172],
};
const EARTH_RGB = EARTH_CLASSES.map((k) => EARTH_COLORS[k]);
const EARTH_WET = new Uint8Array(EARTH_CLASSES.length);
for (const k of EARTH_WATER) EARTH_WET[k] = 1;
const SEAICE = EARTH_CLASSES.indexOf('seaice'), PEAKS = EARTH_CLASSES.indexOf('peaks'), MOUNTAIN = EARTH_CLASSES.indexOf('mountain'), OCEAN = EARTH_CLASSES.indexOf('ocean');
const earthStorms = perSeed((s) => Array.from({ length: 10 }, (_, k) => ({
  la: (k % 2 ? 1 : -1) * (32 + hash(k, 1, s) * 30) * R, lo: hash(k, 2, s) * Math.PI * 2, r: (4 + hash(k, 3, s) * 6) * R,
  tight: 2.6 + hash(k, 4, s) * 2.2, stretch: 1 + hash(k, 5, s) * 0.8, k: 0.75 + 0.35 * hash(k, 6, s),
})));
function earthFace(P, s, x, y, z) {
  const g = earthMap(), la = latOf(y), lo = lonOf(x, z);
  const fi = (lo / 360) * EARTH_W, fj = (la / 180 + 0.5) * (EARTH_H - 1);
  const i = ((Math.round(fi) % EARTH_W) + EARTH_W) % EARTH_W, j = Math.max(0, Math.min(EARTH_H - 1, Math.round(fj)));
  const cls = g[j * EARTH_W + i], wet = EARTH_WET[cls] === 1;
  // its color blended with a neighbor's of the same kind (land with land, water with water), the neighbor picked a
  // little off by noise, so the kinds of ground fray into one another but the shore stays where the map has it
  const n1 = vfbm(x * 9, y * 9, z * 9, s, 3), n2 = vfbm(x * 9 + 5, y * 9, z * 9, s + 1, 3);
  const i2 = ((Math.round(fi + (n1 - 0.5) * 3) % EARTH_W) + EARTH_W) % EARTH_W, j2 = Math.max(0, Math.min(EARTH_H - 1, Math.round(fj + (n2 - 0.5) * 3)));
  const c2 = g[j2 * EARTH_W + i2];
  let c = EARTH_RGB[cls];
  if (EARTH_WET[c2] === EARTH_WET[cls]) c = mix(c, EARTH_RGB[c2], 0.5);
  const fine = vfbm(x * 24, y * 24, z * 24, s + 3, 2);
  if (wet) {
    c = mul(c, 0.95 + 0.1 * n1);
    if (cls === SEAICE) c = mix(EARTH_RGB[OCEAN], c, clamp01(0.6 + (fine - 0.5) * 3)); // (the pack ice, broken at its edge)
  } else {
    c = mul(c, 0.82 + 0.36 * fine);
    if (cls === PEAKS || (cls === MOUNTAIN && Math.abs(la) > 40)) c = mix(c, [236, 238, 242], clamp01((fine - 0.4) * 3) * (cls === PEAKS ? 0.75 : 0.4));
  }
  // the clouds
  const A = Math.abs(la);
  const belt = 0.6 * band(la, 6, 7) + 0.65 * band(A, 55, 12) + 0.35 * band(A, 74, 10) - 0.5 * band(A, 24, 8);
  const cn = vfbm(x * 3.2 + 11, y * 6, z * 3.2, s + 71, 4);
  let cloud = clamp01((cn - 0.54 + belt * 0.32) * 2.8) * (0.7 + 0.55 * fine) * 0.95;
  const lat = la * R, lon = lo * R;
  for (const q of earthStorms(s)) {
    const dl = lat - q.la;
    if (Math.abs(dl) > q.r * 2.8) continue;
    const dn = (Math.atan2(Math.sin(lon - q.lo), Math.cos(lon - q.lo)) * Math.cos(q.la)) / q.stretch, r = Math.hypot(dl, dn) / q.r;
    if (r > 2.6) continue;
    const th = Math.atan2(dl, dn) * (q.la >= 0 ? 1 : -1);
    const arms = 0.5 + 0.5 * Math.cos(th - Math.log(r + 0.05) * q.tight + (cn - 0.5) * 3);
    cloud = Math.max(cloud, clamp01(Math.exp(-r * r * 0.45) * (0.25 + 0.9 * arms) * clamp01((r - 0.06) * 8) * q.k));
  }
  return { c, cloud, sea: wet };
}

/**
 * The Moon: bright highlands, cratered all over, and the dark maria of the near side (Imbrium, Serenitatis,
 * Tranquillitatis, Crisium, Fecunditatis, Nectaris, Nubium, Humorum, Frigoris and the broad Oceanus Procellarum), few on
 * the far side (Moscoviense, Ingenii, Orientale at the western edge, its rings round it); the South Pole-Aitken basin
 * a shade darker; young craters bright with rays, Tycho's reaching across the near side, Copernicus, Kepler,
 * Aristarchus (the brightest), Proclus, Giordano Bruno; dark-floored Plato and Grimaldi; Clavius. Longitude 0 is the
 * middle of the near side, the face toward Earth.
 */
const MOON_PAL = { a: [158, 156, 150], base: [168, 166, 160], dark: [96, 96, 98] };
export const MARIA = [
  [33, -16, 17, 19], [42, -28, 9, 12], [28, 17.5, 10, 11], [8.5, 30, 10, 12], [14, 38, 7, 8], [17, 59.1, 6.5, 8.5], [-5, 51.3, 10, 6], [-15.2, 35.5, 5.5, 5.5],
  [-19, -15, 9, 11], [-24.4, -38.6, 6, 6.5], [-10, -21, 7, 8], [7.5, -30, 7, 10], [13.3, 3.6, 5, 6], [56, 0, 3.6, 26], [52, -32, 4.5, 13],
  [22, -56, 20, 13], [4, -56, 13, 11], [-6, -45, 10, 9], [36, -48, 11, 10], [-1.3, 87.1, 4.5, 4.5], [13.3, 86.1, 4.5, 4.5], [-38.9, 93, 5, 8],
  [27.3, 147.9, 3.5, 4], [-33.7, 163.5, 2.5, 3.5], [-19.4, -92.8, 2.8, 3.2], [-2, 8, 4, 7], [20, 25, 5, 5], [0, 15, 4, 6],
];
const MOON_CRATERS = [
  { la: -43.3, lo: -11.2, r: 1.5, fresh: 0.7, rays: 1, rayLen: 38, rayN: 34, peak: true, rimK: 0.15 },
  { la: 9.6, lo: -20.1, r: 1.6, fresh: 1, rays: 0.8, rayLen: 14, rayN: 20, peak: true },
  { la: 8.1, lo: -38, r: 0.7, fresh: 1, rays: 0.7, rayLen: 16 }, { la: 23.7, lo: -47.4, r: 0.8, fresh: 1, rays: 0.6, rayLen: 10, floorK: 1.35 },
  { la: 35.9, lo: 102.8, r: 0.6, fresh: 1, rays: 0.8, rayLen: 26 }, { la: 16.1, lo: 46.8, r: 0.6, fresh: 1, rays: 0.5, rayLen: 12 },
  { la: 51.6, lo: -9.4, r: 1.7, floor: [86, 86, 90] }, { la: -5.2, lo: -68.6, r: 2.9, floor: [80, 80, 84] }, { la: -58.4, lo: -14.4, r: 3.7, wall: 0.2 },
  { la: -11.4, lo: 26.4, r: 1.6, peak: true, fresh: 0.3 }, { la: -8.9, lo: 61.1, r: 2.2, peak: true }, { la: -25.3, lo: 60.4, r: 2.9, peak: true },
  { la: -9.3, lo: -1.9, r: 2.5, floor: [132, 130, 126], floorA: 0.6 }, { la: -19.4, lo: -92.8, r: 15.3, rimK: 0.25, floorK: 0.96, wall: 0.06 },
];
const moonC = perSeed((s) => MOON_CRATERS.map((o, k) => craterAt(o.la, o.lo, o.r, o, s + k)));
function moonFace(P, s, x, y, z) {
  const la = latOf(y), lo0 = lonOf(x, z), lo = lo0 > 180 ? lo0 - 360 : lo0;
  const n1 = vfbm(x * 4, y * 4, z * 4, s, 4), n2 = vfbm(x * 7, y * 7, z * 7, s + 3, 3);
  let c = mix(P.base, [148, 146, 142], clamp01((n1 - 0.4) * 2));
  // the South Pole-Aitken basin, a shade darker and browner
  c = mix(c, [130, 124, 118], oval(la, lo, -53, -169, 30, 38) * 0.55);
  // the maria, their edges frayed (each sampled where noise moves it), each its own shade
  const wla = la + (n2 - 0.5) * 7, wlo = lo + (n1 - 0.5) * 9;
  // (summed, not the greatest of them: neighboring maria run together where their edges meet, as the real ones do)
  let m = 0;
  for (const [a, o, ra, ro] of MARIA) m += oval(wla, wlo, a, o, ra, ro);
  const mare = smooth(0.3, 0.55, m + (n2 - 0.5) * 0.3);
  let mc = mix([112, 110, 112], [96, 98, 106], oval(la, lo, 8.5, 31.4, 10, 12));
  mc = mix(mc, [116, 110, 104], oval(la, lo, 28, 17.5, 9, 10) * 0.7);
  mc = mul(mc, 0.88 + 0.24 * n2 * (0.7 + 0.6 * n1));
  c = mix(c, mc, mare);
  // the highlands cratered thick, the maria thin
  c = mul(c, pockmarks(x, y, z, s + 7, 17, 0.6, 1.1 - mare * 0.8) * pockmarks(x, y, z, s + 9, 42, 0.5, 0.9 - mare * 0.6));
  for (const q of moonC(s)) c = paintCrater(c, x, y, z, q);
  return c;
}

/**
 * Mars: rust, dustier and brighter over Tharsis, Arabia, Amazonis and Elysium; its dark albedo markings (Syrtis
 * Major, Sinus Meridiani and Sabaeus, Mare Acidalium, Erythraeum, Tyrrhenum, Cimmerium, Sirenum, Solis Lacus); the
 * bright basins Hellas and Argyre; Olympus Mons and the three Tharsis volcanoes; Valles Marineris cut east from the
 * tangle of Noctis Labyrinthus; the polar caps (the north's wider, its troughs spiraling, the south's small and off
 * the pole toward 315°E).
 */
const MARS_PAL = { a: [190, 104, 62], base: [186, 100, 60], dark: [104, 66, 50] };
const MARS_DARK = [
  [8, 69, 11, 7, 1], [-4, 75, 6, 9, 0.7], [-2, 2, 5, 9, 0.9], [-8, 20, 5, 20, 0.85], [-8, 345, 5, 14, 0.8], [47, 330, 10, 20, 0.85], [32, 335, 6, 8, 0.6],
  [-25, 320, 9, 18, 0.75], [-12, 335, 6, 8, 0.7], [-15, 100, 7, 16, 0.8], [-25, 145, 8, 22, 0.85], [-30, 200, 8, 22, 0.8],
  [-26, 270, 5, 9, 0.7], [-38, 250, 5, 12, 0.5], [40, 100, 6, 10, 0.55], [25, 75, 6, 10, 0.5], [-55, 20, 6, 30, 0.4], [-50, 160, 6, 30, 0.4], [-60, 280, 5, 30, 0.4],
];
const MARS_CRATERS = [
  { la: -42.4, lo: 70.5, r: 20, floor: [212, 146, 104], floorA: 0.3, floorK: 1.02, wall: 0, rimK: 0.03 },
  { la: -49.7, lo: 316, r: 8, floor: [208, 142, 100], floorA: 0.3, floorK: 1.02, wall: 0.04, rimK: 0.06 },
  { la: 18.65, lo: 226.2, r: 5, floor: [178, 106, 72], floorA: 0.5, rimK: 0.45, peak: true, floorK: 1.02, wall: 0.12 },
  { la: -8.3, lo: 239.9, r: 2.4, rimK: 0.35, floorK: 0.86, wall: 0.2 }, { la: 1.48, lo: 247, r: 2, rimK: 0.35, floorK: 0.86, wall: 0.2 },
  { la: 11.9, lo: 255.9, r: 2.2, rimK: 0.35, floorK: 0.86, wall: 0.2 }, { la: 24.8, lo: 147, r: 2.5, rimK: 0.3, wall: 0.15 },
  { la: -14, lo: 336, r: 2.5 }, { la: 21, lo: 10, r: 2 }, { la: -36, lo: 130, r: 3 },
];
const marsC = perSeed((s) => MARS_CRATERS.map((o, k) => craterAt(o.la, o.lo, o.r, o, s + k)));
const VALLES = [[-6, 255], [-7, 262], [-9, 271], [-10, 283], [-11.5, 293], [-13, 303], [-13.5, 312], [-11, 320], [-8, 326]];
const MARS_SOUTH_CAP = dirAt(-87, 315);
function marsFace(P, s, x, y, z) {
  const la = latOf(y), lo = lonOf(x, z), n1 = vfbm(x * 4, y * 4, z * 4, s, 4), n2 = vfbm(x * 9, y * 9, z * 9, s + 3, 3);
  let c = mix(P.base, [164, 86, 52], clamp01((n1 - 0.45) * 2));
  // the bright dusty uplands
  const dust = Math.max(oval(la, lo, 5, 245, 25, 30), oval(la, lo, 22, 10, 18, 25), oval(la, lo, 15, 200, 15, 25), oval(la, lo, 20, 145, 12, 18) * 0.7);
  c = mix(c, [214, 134, 84], dust * 0.5);
  // the dark markings, each sampled where noise moves it, so their edges fray
  const wla = la + (n2 - 0.5) * 8, wlo = lo + (n1 - 0.5) * 14;
  let dk = 0;
  for (const [a, o, ra, ro, k] of MARS_DARK) { const v = oval(wla, wlo, a, o, ra, ro) * k; if (v > dk) dk = v; }
  dk = smooth(0.3, 0.6, dk + (n2 - 0.5) * 0.35);
  c = mix(c, mul(P.dark, 0.88 + 0.3 * n2), dk * 0.85);
  // the dark collar round the north cap
  c = mix(c, [92, 62, 50], band(la, 74, 3.5) * 0.55 * (0.6 + 0.8 * n2));
  c = mul(c, pockmarks(x, y, z, s + 9, 20, 0.45, 0.6 - 0.45 * smooth(0, 30, la)));
  for (const q of marsC(s)) c = paintCrater(c, x, y, z, q);
  if (la > -22 && la < 2 && lo > 245 && lo < 335) {
    // Valles Marineris: the canyon dark, its walls lit a little paler; Noctis Labyrinthus a tangle at its head
    const dv = fromPath(la, lo, VALLES), wv = 0.7 + 0.9 * band(lo, 295, 15);
    c = mix(c, [214, 138, 96], Math.exp(-(((dv - wv * 1.3) / 0.5) ** 2)) * 0.35);
    c = mix(c, [90, 50, 38], smooth(wv * 1.1, wv * 0.4, dv) * 0.85);
    c = mix(c, [110, 64, 48], oval(la, lo, -7, 252, 3, 5) * clamp01((vnoise(x * 60, y * 60, z * 60, s + 11) - 0.45) * 4) * 0.7);
  }
  if (la > 70) {
    // the north cap, to about 80°N, dark troughs spiraling in it
    const nr = 90 - la + (n2 - 0.5) * 4, th = Math.atan2(z, x), spiral = Math.sin(th * 3 + nr * 0.9) > 0.82 && nr > 2.5;
    c = mix(c, spiral ? [196, 170, 150] : [242, 238, 232], smooth(11.5, 9.5, nr));
  }
  if (la < -75) c = mix(c, [240, 238, 234], smooth(6.5, 4.5, angTo(x, y, z, MARS_SOUTH_CAP) + (n2 - 0.5) * 3));
  return c;
}

// ───────────────────────── Jupiter's moons ─────────────────────────
/**
 * Io: yellow sulfur, patched white with frost and orange-red, its poles darker red-brown; dark volcanoes all over,
 * Loki's the biggest; Pele's broad ring of red fallout, Prometheus's pale one; Tvashtar in the north.
 */
const IO_PAL = { a: [214, 196, 104], base: [218, 198, 96], dark: [110, 84, 52] };
const IO_VOLCANOES = [[13, 51, 2.6, 1, 0], [-19, 105, 1.2, 1, 19], [-1.5, 207, 1.2, 0.9, 8], [63, 236, 1.1, 0.8, 0], [-9, 35, 1.1, 0.9, 6], [-28, 210, 1.4, 0.8, 0], [22, 115, 1, 0.8, 0], [-48, 340, 1.4, 0.6, 0], [10, 300, 1.3, 0.8, 5], [-55, 60, 1.6, 0.6, 0]];
const ioBits = perSeed((s) => ({
  small: Array.from({ length: 70 }, (_, k) => ({ d: dirAt((hash(k, 1, s) - 0.5) * 150, hash(k, 2, s) * 360), r: 0.5 + hash(k, 3, s) * 1.1 })),
  named: IO_VOLCANOES.map(([a, o, r, k, ring]) => ({ d: dirAt(a, o), r, k, ring })),
}));
function ioFace(P, s, x, y, z) {
  const la = latOf(y), A = Math.abs(la), I = ioBits(s);
  const n1 = vfbm(x * 4, y * 4, z * 4, s, 3), n2 = vfbm(x * 6 + 3, y * 6, z * 6, s + 3, 3);
  let c = mix(P.base, [232, 222, 150], clamp01((n1 - 0.45) * 2.5));
  c = mix(c, [240, 238, 222], clamp01((n2 - 0.55) * 4) * smooth(45, 20, A) * 0.75); // (sulfur dioxide frost)
  c = mix(c, [198, 116, 56], clamp01((n1 + n2 - 1.2) * 4) * 0.6);
  c = mix(c, [128, 86, 62], smooth(38, 70, A + (n2 - 0.5) * 20) * 0.75);
  // the small volcanoes, scattered: black, each a little orange fallout round it
  for (const v of I.small) {
    const d = 1 - (x * v.d[0] + y * v.d[1] + z * v.d[2]);
    if (d > 0.002 * v.r * v.r * 6.25) continue;
    c = mix(c, [176, 92, 44], patch(x, y, z, v.d, v.r * 2.5) * 0.35);
    c = mix(c, [40, 32, 26], smooth(0.3, 0.8, patch(x, y, z, v.d, v.r)));
  }
  for (const v of I.named) {
    if (v.ring) { const a = angTo(x, y, z, v.d); if (a < v.ring * 1.8) c = mix(c, v.ring > 15 ? [196, 92, 50] : [236, 226, 200], Math.exp(-(((a - v.ring) / (v.ring * 0.3)) ** 2)) * 0.5); }
    c = mix(c, [26, 22, 20], smooth(0.25, 0.75, patch(x, y, z, v.d, v.r)) * v.k);
  }
  return c;
}
/**
 * Europa: cream ice, the trailing hemisphere (about 90°E) stained red-brown; crossed by long red-brown lineae (double
 * ridges, pale down their middles); the chaos of Conamara and the dark Thera and Thrace maculae; Pwyll's bright rays.
 */
const EUROPA_PAL = { a: [214, 204, 186], base: [222, 214, 198], dark: [150, 120, 96] };
const europaBits = perSeed((s) => ({
  lines: Array.from({ length: 130 }, (_, k) => {
    const p = dirAt(Math.asin(hash(k, 1, s) * 2 - 1) * D, hash(k, 2, s) * 360);
    const ul = Math.hypot(p[1], p[0]) || 1, e = [p[1] / ul, -p[0] / ul, 0], f = [p[1] * e[2] - p[2] * e[1], p[2] * e[0] - p[0] * e[2], p[0] * e[1] - p[1] * e[0]];
    return { p, e, f, a0: hash(k, 3, s) * Math.PI * 2, len: 0.4 + hash(k, 4, s) * 1.6, w: 0.004 + 0.009 * hash(k, 5, s) ** 2, k: 0.35 + 0.65 * hash(k, 6, s) };
  }),
  pwyll: craterAt(-25.2, 88.6, 0.9, { fresh: 1, rays: 0.9, rayLen: 30, rayN: 14 }, s),
}));
function europaFace(P, s, x, y, z) {
  const la = latOf(y), lo = lonOf(x, z), B = europaBits(s), n1 = vfbm(x * 4, y * 4, z * 4, s, 3), n2 = vfbm(x * 9, y * 9, z * 9, s + 3, 3);
  let c = mix(P.base, [236, 232, 222], clamp01((n1 - 0.5) * 2 + 0.3));
  c = mix(c, mix([176, 136, 100], [198, 162, 126], n2), oval(la, lo, 0, 90, 55, 75) * 0.7 * clamp01(0.3 + n1));
  // the lineae: great circles, each over an arc of its own; the bands either side dark, the ridge pale
  for (const q of B.lines) {
    const d = Math.abs(x * q.p[0] + y * q.p[1] + z * q.p[2]);
    if (d > q.w * 3) continue;
    const ang = (Math.atan2(x * q.f[0] + y * q.f[1] + z * q.f[2], x * q.e[0] + y * q.e[1] + z * q.e[2]) - q.a0 + Math.PI * 4) % (Math.PI * 2);
    if (ang > q.len) continue;
    c = mix(c, [146, 92, 64], Math.exp(-((d / q.w) ** 2)) * q.k * 0.8);
    c = mix(c, [230, 222, 208], Math.exp(-((d / (q.w * 0.3)) ** 2)) * q.k * 0.45);
  }
  // the chaos regions and maculae
  c = mix(c, [150, 104, 78], smooth(0.4, 0.8, oval(la, lo, 9.7, 86.3, 4, 5) + (n2 - 0.5) * 0.6) * 0.7);
  c = mix(c, [120, 76, 58], Math.max(oval(la, lo, -47, 179, 4, 5), oval(la, lo, -45, 188, 3, 4)) * 0.8);
  return paintCrater(c, x, y, z, B.pwyll);
}
/**
 * Ganymede: dark old terrain (Galileo Regio in the north, Marius, Nicholson, Perrine and Barnard Regiones), furrowed,
 * between the paler grooved terrain; polar caps of frost; Osiris and Tros bright and rayed.
 */
const GANYMEDE_PAL = { a: [156, 146, 132], base: [170, 164, 152], dark: [96, 88, 78] };
const GANYMEDE_DARK = [[38, 222, 24, 40], [-5, 160, 20, 34], [-20, 0, 15, 22], [35, 330, 13, 18], [10, 12, 10, 14], [-35, 245, 11, 20], [5, 60, 11, 15], [50, 100, 10, 18]];
const ganymedeC = perSeed((s) => [craterAt(-38.6, 193.6, 1.2, { fresh: 1, rays: 0.9, rayLen: 22 }, s), craterAt(11, 333, 1, { fresh: 1, rays: 0.7, rayLen: 16 }, s + 1)]);
function ganymedeFace(P, s, x, y, z) {
  const la = latOf(y), lo = lonOf(x, z), n1 = vfbm(x * 5, y * 5, z * 5, s, 4), n2 = vfbm(x * 11, y * 11, z * 11, s + 3, 3);
  const wla = la + (n2 - 0.5) * 10, wlo = lo + (n1 - 0.5) * 16;
  let dk = 0;
  for (const [a, o, ra, ro] of GANYMEDE_DARK) { const v = oval(wla, wlo, a, o, ra, ro); if (v > dk) dk = v; }
  dk = smooth(0.3, 0.5, dk + (n1 - 0.5) * 0.4);
  // the grooved terrain: paler, in lanes of faint parallel grooves running different ways
  const dir = n1 * 9, groove = 0.5 + 0.5 * Math.sin((x * Math.cos(dir) + z * Math.sin(dir) + y * 0.6) * 150);
  let c = mul(mix([164, 158, 148], [184, 178, 170], n2), 0.97 + 0.05 * groove);
  const old = mul(mix([100, 90, 78], [124, 112, 96], n2), 0.98 + 0.03 * Math.sin((x + z * 0.4) * 60 + y * 20)); // (the furrows)
  c = mix(c, old, dk * 0.9);
  c = mul(c, pockmarks(x, y, z, s + 9, 20, 0.5, 0.8));
  c = mix(c, [210, 212, 216], smooth(45, 70, Math.abs(la) + (n2 - 0.5) * 14) * 0.45);
  for (const q of ganymedeC(s)) c = paintCrater(c, x, y, z, q);
  return c;
}
/** Callisto: dark and cratered as thickly as anything can be, bright specks of fresh ice; Valhalla's and Asgard's bright middles and rings. */
const CALLISTO_PAL = { a: [102, 92, 80], base: [94, 84, 72], dark: [70, 62, 54] };
const CALLISTO_BASINS = [[dirAt(18, 303), 6, 45], [dirAt(32, 220), 3, 20]];
function callistoFace(P, s, x, y, z) {
  let c = mix(P.base, [80, 72, 64], clamp01((vfbm(x * 4, y * 4, z * 4, s, 4) - 0.45) * 2));
  c = mul(c, pockmarks(x, y, z, s + 3, 16, 0.7, 1.1) * pockmarks(x, y, z, s + 5, 40, 0.6, 1));
  const sp = vnoise(x * 90, y * 90, z * 90, s + 7);
  if (sp > 0.8) c = mix(c, [214, 210, 204], (sp - 0.8) * 3.5);
  for (const [v, r0, rr] of CALLISTO_BASINS) {
    const d = angTo(x, y, z, v);
    if (d > rr) continue;
    c = mix(c, [176, 168, 156], smooth(r0 * 1.2, r0 * 0.4, d) * 0.85);
    c = mul(c, 1 + 0.12 * Math.max(0, Math.sin(d * 1.3)) * (1 - d / rr));
  }
  return c;
}
/** Amalthea: the reddest thing in the system, dark red, brighter greenish-yellow patches on its slopes. */
const AMALTHEA_PAL = { a: [150, 84, 62], base: [146, 80, 58], dark: [96, 54, 40] };
function amaltheaFace(P, s, x, y, z) {
  let c = mix(P.base, [118, 62, 46], clamp01((vfbm(x * 4, y * 4, z * 4, s, 4) - 0.45) * 2));
  c = mix(c, [190, 178, 120], clamp01((vfbm(x * 6, y * 6, z * 6, s + 3, 3) - 0.66) * 5) * 0.7);
  return mul(c, pockmarks(x, y, z, s + 5, 7, 0.55, 1));
}

// ───────────────────────── Saturn's moons ─────────────────────────
/** Mimas: gray-white, cratered all over, and Herschel, a third of its width across, its walls shadowed, its central peak standing up. */
const MIMAS_PAL = { a: [188, 186, 182], base: [190, 188, 184], dark: [120, 118, 116] };
const MIMAS_CRATERS = [{ la: -1.4, lo: 248.2, r: 20.1, peak: true, floorK: 0.9, rimK: 0.1, wall: 0.55 }];
const mimasC = perSeed((s) => craterAt(-1.4, 248.2, 20.1, MIMAS_CRATERS[0], s));
function mimasFace(P, s, x, y, z) {
  let c = mix(P.base, [168, 166, 164], clamp01((vfbm(x * 4, y * 4, z * 4, s, 3) - 0.45) * 2));
  c = mul(c, pockmarks(x, y, z, s + 3, 6, 0.7, 1.2) * pockmarks(x, y, z, s + 5, 15, 0.6, 1));
  return paintCrater(c, x, y, z, mimasC(s));
}
/**
 * Enceladus: the brightest white there is, smooth plains crossed by cracks, the north cratered; and at the south pole
 * the four tiger stripes, long parallel fractures, blue-gray, in the south polar terrain's fold-ringed plain.
 */
const ENCELADUS_PAL = { a: [236, 240, 244], base: [240, 242, 246], dark: [170, 184, 196] };
function enceladusFace(P, s, x, y, z) {
  const la = latOf(y);
  let c = mix(P.base, [226, 232, 238], clamp01((vfbm(x * 5, y * 5, z * 5, s, 3) - 0.5) * 2 + 0.3));
  c = mul(c, pockmarks(x, y, z, s + 3, 10, 0.6, smooth(-10, 40, la) * 0.9));
  const crack = Math.abs(vnoise(x * 7, y * 7, z * 7, s + 5) - 0.5);
  if (crack < 0.018 && la > -50) c = mix(c, [176, 196, 210], (1 - crack / 0.018) * 0.6);
  // the south polar terrain: bounded near 55°S by folded ridges; its four stripes, 35 km apart, 130 km long
  c = mix(c, [210, 220, 228], band(la, -56, 1.6) * 0.5);
  if (la < -60) {
    const px = x / 0.5, pz = z / 0.5, ca = Math.cos(0.6), sa = Math.sin(0.6), u = px * ca + pz * sa, v = -px * sa + pz * ca;
    for (let k = 0; k < 4; k++) {
      const off = (k - 1.5) * 0.28, d = Math.abs(v - off);
      if (Math.abs(u - off * 0.15) < 0.63 * (1 - Math.abs(off) * 0.4)) c = mix(c, [128, 160, 176], Math.exp(-((d / 0.05) ** 2)) * 0.85);
    }
  }
  return c;
}
/**
 * Titan: its ground (dark dune seas round the equator, bright Xanadu, the methane seas Kraken, Ligeia and Punga near
 * the north pole) under the orange haze that hides it all, a layer of its own nearly opaque, darker over the north.
 */
const TITAN_PAL = { a: [212, 152, 80], base: [96, 78, 56], dark: [70, 56, 42] };
function titanFace(P, s, x, y, z) {
  const la = latOf(y), lo = lonOf(x, z), n1 = vfbm(x * 5, y * 5, z * 5, s, 4);
  let c = mix(P.base, [112, 94, 70], clamp01((n1 - 0.45) * 2));
  c = mix(c, [58, 46, 36], band(la, 0, 18) * clamp01((vfbm(x * 6, y * 6, z * 6, s + 3, 3) - 0.4) * 3) * 0.8); // (the dune seas)
  c = mix(c, [176, 162, 140], smooth(0.35, 0.6, oval(la, lo, -10, 260, 22, 40) + (n1 - 0.5) * 0.4)); // (Xanadu)
  if (Math.max(oval(la, lo, 68, 50, 6, 18), oval(la, lo, 79, 112, 3, 9), oval(la, lo, 85, 21, 2, 8)) > 0.4) c = [24, 24, 30];
  const cloud = clamp01(0.95 - 0.07 * vfbm(x * 3, y * 14, z * 3, s + 7, 3) - 0.07 * smooth(40, 75, la) + 0.03 * band(la, -20, 15));
  return { c, cloud };
}
/** Hyperion: a sponge, tan, crowded with deep pits, their floors dark, their rims sharp and bright. */
const HYPERION_PAL = { a: [156, 138, 112], base: [164, 146, 118], dark: [70, 54, 42] };
function hyperionFace(P, s, x, y, z) {
  let c = mix(P.base, [140, 124, 100], clamp01((vfbm(x * 4, y * 4, z * 4, s, 3) - 0.45) * 2));
  const F = 11, px = x * F, py = y * F, pz = z * F, ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
  let best = 9, next = 9;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let q = -1; q <= 1; q++) {
    const i = ix + a, j = iy + b, l = iz + q;
    const dd = Math.hypot(px - i - h3(i, j, l, s), py - j - h3(i, j, l, s + 1), pz - l - h3(i, j, l, s + 2)) / (0.5 + 0.35 * h3(i, j, l, s + 3));
    if (dd < best) { next = best; best = dd; } else if (dd < next) next = dd;
  }
  c = mix(c, [58, 44, 34], smooth(0.62, 0.15, best) * 0.9);
  return mix(c, [206, 192, 168], Math.exp(-(((next - best) / 0.07) ** 2)) * 0.4);
}
/**
 * Iapetus: two-faced, its trailing side bright ice and its leading side (Cassini Regio, round 270°E) dark red-brown, the
 * line between them ragged and spotted; the equatorial ridge along the dark side.
 */
const IAPETUS_PAL = { a: [150, 132, 116], base: [206, 200, 192], dark: [62, 44, 34] };
function iapetusFace(P, s, x, y, z) {
  const la = latOf(y), lo = lonOf(x, z), n1 = vfbm(x * 9, y * 9, z * 9, s + 5, 4);
  let c = mix(P.base, [186, 180, 170], clamp01((vfbm(x * 5, y * 5, z * 5, s, 3) - 0.5) * 2 + 0.3));
  c = mul(c, pockmarks(x, y, z, s + 3, 10, 0.6, 0.8));
  const ap = Math.cos(la * R) * Math.cos(dLon(lo, 270) * R);
  const edge = ap - 0.12 - Math.abs(la) * 0.008 + (n1 - 0.5) * 0.45 + (vnoise(x * 40, y * 40, z * 40, s + 9) - 0.5) * 0.12;
  c = mix(c, mul(P.dark, 0.85 + 0.3 * n1), smooth(0, 0.1, edge));
  return mix(c, [120, 96, 78], band(la, 0, 0.9) * smooth(-0.2, 0.1, ap) * 0.6);
}

// ───────────────────────── the outer moons and the dwarfs ─────────────────────────
/**
 * Miranda: gray, patched: its three coronae (Arden, Elsinore, and Inverness near the south pole with its bright
 * chevron) banded light and dark like racetracks; Verona Rupes a bright cliff; the old cratered ground between.
 */
const MIRANDA_PAL = { a: [170, 172, 172], base: [172, 174, 174], dark: [110, 112, 114] };
function mirandaFace(P, s, x, y, z) {
  const la = latOf(y), lo = lonOf(x, z), n1 = vfbm(x * 6, y * 6, z * 6, s, 3);
  let c = mix(P.base, [156, 158, 160], clamp01((vfbm(x * 4, y * 4, z * 4, s + 1, 3) - 0.45) * 2));
  c = mul(c, pockmarks(x, y, z, s + 3, 8, 0.6, 0.8));
  for (const [a, o, ra, ro] of [[-29, 74, 26, 34], [-24, 257, 24, 32], [-62, 325, 16, 24]]) {
    // a corona: racetrack bands round a paler middle, its outline a rounded rectangle
    const u = Math.abs((dLon(lo, o) * Math.cos(a * R)) / ro), v = Math.abs((la - a) / ra);
    if (u > 1.2 || v > 1.2) continue;
    const d = Math.pow(u ** 4 + v ** 4, 0.25) + (n1 - 0.5) * 0.12;
    const ring = 0.5 + 0.5 * Math.cos(d * 22);
    c = mix(c, mix([116, 116, 120], [204, 206, 206], ring), smooth(1.02, 0.9, d) * smooth(0.35, 0.5, d) * 0.85);
    c = mix(c, [190, 192, 192], smooth(0.45, 0.3, d) * 0.5);
  }
  c = mix(c, [232, 232, 230], Math.max(oval(la, lo, -66, 325, 2, 10), oval(la, lo, -60, 318, 6, 2)) * 0.7);
  return mix(c, [226, 228, 228], Math.exp(-((fromPath(la, lo, [[-10, 345], [-25, 352], [-38, 350]]) / 0.8) ** 2)) * 0.7);
}
/**
 * Triton: its south polar cap, pinkish, reaching up toward the equator and streaked with dark plumes' fallout, all laid
 * the same way by the wind; north of it the gray-blue cantaloupe terrain, dimpled.
 */
const TRITON_PAL = { a: [214, 196, 186], base: [214, 210, 200], dark: [140, 122, 116] };
function tritonFace(P, s, x, y, z) {
  const la = latOf(y), n1 = vfbm(x * 6, y * 6, z * 6, s + 3, 3);
  // the cantaloupe terrain: dimples, cell by cell
  const F = 16, px = x * F, py = y * F, pz = z * F, ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
  let near1 = 9, near2 = 9;
  if (la > -30) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let q = -1; q <= 1; q++) {
    const i = ix + a, j = iy + b, l = iz + q;
    const dd = Math.hypot(px - i - h3(i, j, l, s), py - j - h3(i, j, l, s + 1), pz - l - h3(i, j, l, s + 2));
    if (dd < near1) { near2 = near1; near1 = dd; } else if (dd < near2) near2 = dd;
  }
  let c = mul(mix([176, 176, 170], [196, 192, 182], n1), 0.88 + 0.2 * clamp01((near2 - near1) * 2));
  // the cap, its edge ragged near −15°
  const cap = smooth(-8, -22, la + (n1 - 0.5) * 16);
  let pc = mix([234, 212, 202], [222, 196, 186], vfbm(x * 7, y * 7, z * 7, s + 7, 3));
  const streak = clamp01((vfbm(x * 10 + z * 18, y * 10, z * 10 - x * 18, s + 9, 2) - 0.64) * 6);
  pc = mix(pc, [120, 100, 96], streak * smooth(-25, -45, la) * 0.8);
  c = mix(c, pc, cap);
  return mix(c, [236, 236, 236], band(la, 5, 6) * 0.25);
}
/**
 * Pluto: reddish tan; its bright heart, Tombaugh Regio, its western lobe the smooth white plain of Sputnik Planitia at
 * 180°E and its eastern lobe paler and mottled; the dark red belt along the equator (Cthulhu Macula west of the heart,
 * the darker maculae east of it); the north grayer, a pale polar cap. Longitude 0 is the face toward Charon.
 */
const PLUTO_PAL = { a: [196, 162, 132], base: [198, 164, 130], dark: [92, 52, 42] };
function plutoFace(P, s, x, y, z) {
  const la = latOf(y), lo = lonOf(x, z), n1 = vfbm(x * 6, y * 6, z * 6, s, 4), n2 = vfbm(x * 4, y * 4, z * 4, s + 3, 3), fr = (n1 - 0.5) * 0.5;
  let c = mix(P.base, [214, 186, 150], clamp01((n2 - 0.45) * 2));
  // the dark equatorial belt: Cthulhu (the whale), and the maculae east of the heart, broken
  const belt = Math.max(oval(la, lo, -10, 95, 14, 55), oval(la, lo, -4, 140, 9, 12), oval(la, lo, -12, 275, 11, 42) * 0.85, oval(la, lo, -14, 330, 9, 20) * 0.8);
  c = mix(c, mul(P.dark, 0.85 + 0.3 * vfbm(x * 10, y * 10, z * 10, s + 5, 2)), smooth(0.35, 0.6, belt + fr) * 0.95);
  // the heart (a heart's own curve, (u² + v² − 1)³ < u² v³, about 75° across, Tombaugh Regio's 1,600 km): Sputnik Planitia its western lobe,
  // smooth and white; the eastern lobe paler and mottled
  const hu = (dLon(lo, 190) * Math.cos(12 * R)) / 35 + (n2 - 0.5) * 0.25, hv = (la - 12) / 35 + (n1 - 0.5) * 0.25, q = hu * hu + hv * hv - 1;
  const heart = smooth(0.06, -0.12, q * q * q - hu * hu * hv * hv * hv);
  c = mix(c, hu < -0.05 ? [244, 240, 234] : mul([226, 220, 210], 0.93 + 0.14 * n1), heart * (hu < -0.05 ? 1 : 0.85));
  c = mix(c, [188, 182, 166], smooth(45, 65, la) * 0.7);
  return mix(c, [214, 212, 204], smooth(72, 84, la) * 0.6);
}
/** Charon: gray, its north polar cap red-brown (Mordor Macula), a belt of canyons across its middle, the south smoother. */
const CHARON_PAL = { a: [150, 146, 142], base: [152, 148, 144], dark: [100, 96, 92] };
function charonFace(P, s, x, y, z) {
  const la = latOf(y), n1 = vfbm(x * 6, y * 6, z * 6, s + 5, 3);
  let c = mix(P.base, [134, 130, 126], clamp01((vfbm(x * 5, y * 5, z * 5, s, 3) - 0.45) * 2));
  c = mul(c, pockmarks(x, y, z, s + 3, 10, 0.55, 0.8 - 0.4 * smooth(0, -30, la)));
  c = mix(c, [122, 74, 58], smooth(58, 72, la + (n1 - 0.5) * 12) * 0.85);
  const canyon = Math.abs(vnoise(x * 4 + 1, y * 18, z * 4, s + 7) - 0.5);
  if (canyon < 0.03) c = mix(c, [86, 84, 82], band(la, 5, 9) * (1 - canyon / 0.03) * 0.7);
  return mix(c, [168, 166, 162], smooth(-10, -35, la) * 0.4);
}
/** Ceres: dark gray, cratered; the bright salts of Occator's Cerealia and Vinalia Faculae, Ahuna Mons's streaks, Haulani's blue rays. */
const CERES_PAL = { a: [96, 94, 92], base: [94, 92, 90], dark: [66, 64, 62] };
const CERES_CRATERS = [
  { la: 19.8, lo: 239.3, r: 5.6, floorK: 0.9, wall: 0.4 }, { la: -10.8, lo: 123.9, r: 17, rimK: 0.08, floorK: 0.97, wall: 0.05 },
  { la: 5.8, lo: 10.8, r: 1.8, fresh: 1, rays: 0.7, rayLen: 10, rayC: [190, 200, 214] }, { la: 42.2, lo: 359.6, r: 0.6, fresh: 1 }, { la: -36, lo: 172, r: 4 }, { la: 66, lo: 180, r: 3 },
];
const ceresC = perSeed((s) => CERES_CRATERS.map((o, k) => craterAt(o.la, o.lo, o.r, o, s + k)));
const OCCATOR = dirAt(19.8, 239.3), VINALIA = dirAt(20.5, 242.5), AHUNA = dirAt(-10.5, 316.2);
function ceresFace(P, s, x, y, z) {
  let c = mix(P.base, [80, 78, 76], clamp01((vfbm(x * 4, y * 4, z * 4, s, 4) - 0.45) * 2));
  c = mul(c, pockmarks(x, y, z, s + 3, 12, 0.6, 1) * pockmarks(x, y, z, s + 5, 28, 0.5, 0.8));
  for (const q of ceresC(s)) c = paintCrater(c, x, y, z, q);
  // the faculae: the brightest spots in the system, haloed a little so they show from far
  c = mix(c, [176, 176, 172], patch(x, y, z, OCCATOR, 3) * 0.35);
  c = mix(c, [255, 255, 252], smooth(0.3, 0.75, patch(x, y, z, OCCATOR, 1.6)));
  c = mix(c, [240, 240, 236], smooth(0.35, 0.8, patch(x, y, z, VINALIA, 1.0)) * 0.9);
  return mix(c, [200, 198, 192], patch(x, y, z, AHUNA, 1.8) * 0.6);
}
/**
 * Vesta: gray-tan, its south pole gone in the Rheasilvia basin (half its width across, a peak in the middle, its
 * scarp round it), Veneneia under it; the troughs of Divalia Fossa round its equator; dark and bright patches; the
 * snowman craters in a row.
 */
const VESTA_PAL = { a: [150, 138, 122], base: [154, 142, 124], dark: [88, 80, 70] };
const VESTA_CRATERS = [
  { la: -75, lo: 301, r: 54, peak: true, floorK: 1.03, rimK: 0.14, wall: 0.08 }, { la: -52, lo: 170, r: 38, floorK: 0.98, rimK: 0.1, wall: 0.06 },
  { la: 9.5, lo: 190, r: 7, floor: [98, 90, 80], floorA: 0.7 }, { la: 23, lo: 196, r: 5 }, { la: 34, lo: 198, r: 3.5 },
];
const vestaC = perSeed((s) => VESTA_CRATERS.map((o, k) => craterAt(o.la, o.lo, o.r, o, s + k)));
function vestaFace(P, s, x, y, z) {
  const la = latOf(y), n1 = vfbm(x * 6, y * 6, z * 6, s + 3, 3);
  let c = mix(P.base, [134, 122, 106], clamp01((vfbm(x * 4, y * 4, z * 4, s, 4) - 0.45) * 2));
  c = mix(c, [96, 86, 74], clamp01((n1 - 0.62) * 4) * 0.7);
  c = mix(c, [196, 186, 168], clamp01((0.38 - n1) * 4) * 0.5);
  c = mul(c, pockmarks(x, y, z, s + 7, 11, 0.55, 0.8));
  if (la < -2 && la > -32) for (let k = 0; k < 5; k++) c = mul(c, 1 - 0.18 * band(la, -8 - k * 4.5, 0.7));
  for (const q of vestaC(s)) c = paintCrater(c, x, y, z, q);
  return c;
}
/** Haumea: bright crystalline ice, faintly blue, a darker red spot on it. */
const HAUMEA_PAL = { a: [232, 234, 238], base: [234, 236, 240], dark: [150, 154, 160] };
function haumeaFace(P, s, x, y, z) {
  const la = latOf(y), lo = lonOf(x, z), n = vfbm(x * 4, y * 4, z * 4, s, 3);
  const c = mix(P.base, [214, 222, 234], clamp01((n - 0.45) * 2));
  return mix(c, [180, 132, 126], smooth(0.4, 0.8, oval(la, lo, 5, 180, 16, 22) + (n - 0.5) * 0.4) * 0.35);
}
/** A bright, smooth, icy dwarf far out, by its color and how mottled: Makemake a little reddish, Eris nearly white, Gonggong and Sedna red. */
const dwarf = (base, mot, tint) => ({
  palette: { a: base, base, dark: mul(base, 0.6) },
  face: (P, s, x, y, z) => mix(mix(P.base, tint, clamp01((vfbm(x * 4, y * 4, z * 4, s, 4) - 0.5) * 2.4 + 0.2) * mot), mul(P.base, 1.05), clamp01((vfbm(x * 7, y * 7, z * 7, s + 3, 3) - 0.6) * 4) * 0.4),
});

/**
 * A small body (the generic look of the asteroids and the small moons, each its own): stony tan-gray, dark and
 * carbonaceous, metallic, or icy, by its type and its own hash; lumpy-shaded; its nine big craters and a field of
 * small ones.
 */
const asteroidBits = perSeed((s, b) => {
  const h = hash(s, 1, 7), t = b && b.type;
  const tone = t === 'metal_rich' ? mix([132, 132, 136], [150, 146, 140], h) : t === 'icy' ? mix([176, 174, 170], [208, 206, 202], h)
    : h < 0.45 ? mix([74, 70, 66], [96, 90, 84], h / 0.45) : mix([128, 116, 100], [156, 140, 118], (h - 0.45) / 0.55);
  return { tone, craters: nineCraters(s).map((o, k) => craterAt(o.la, o.lo, o.r, { floorK: 0.85 }, s + k)) };
});
function asteroidFace(P, s, x, y, z, b) {
  const A = asteroidBits(s, b);
  let c = mul(A.tone, 0.8 + 0.4 * vfbm(x * 3, y * 3, z * 3, s, 4));
  c = mul(c, pockmarks(x, y, z, s + 3, 6, 0.6, 1) * pockmarks(x, y, z, s + 5, 14, 0.55, 0.8));
  for (const q of A.craters) c = paintCrater(c, x, y, z, q);
  return c;
}
/**
 * An icy moon (the generic look of the middling icy worlds, each its own): gray-white ice by its own shade, and a few
 * known ones by name (dark Umbriel, Oberon's dark-floored craters, Dione's wisps on its trailing side, Tethys's great
 * chasm, Ariel's canyons, Quaoar and Chariklo reddish), cratered, cracked.
 */
const ICY_TONES = {
  tethys: [222, 220, 216], dione: [204, 202, 198], rhea: [206, 204, 200], ariel: [196, 196, 194], umbriel: [98, 98, 100], titania: [160, 154, 148],
  oberon: [140, 128, 118], orcus: [130, 128, 126], quaoar: [150, 112, 92], chariklo: [92, 76, 66], chiron: [96, 94, 92], salacia: [90, 88, 86], dysnomia: [86, 84, 82],
};
const icyBits = perSeed((s, b) => {
  const id = b && b.id;
  return { id, tone: ICY_TONES[id] || mix([150, 150, 152], [214, 212, 208], hash(s, 1, 9)), craters: nineCraters(s).map((o, k) => craterAt(o.la, o.lo, o.r, id === 'oberon' ? { floor: [56, 52, 50] } : { fresh: 0.4 }, s + k)) };
});
function icyFace(P, s, x, y, z, b) {
  const I = icyBits(s, b), la = latOf(y), lo = lonOf(x, z);
  let c = mul(I.tone, 0.86 + 0.24 * vfbm(x * 4, y * 4, z * 4, s, 4));
  c = mul(c, pockmarks(x, y, z, s + 3, 8, 0.6, 1) * pockmarks(x, y, z, s + 5, 20, 0.5, 0.7));
  if (I.id === 'dione') c = mix(c, [238, 238, 236], clamp01((vfbm(x * 3, y * 12, z * 3, s + 7, 3) - 0.55) * 4) * oval(la, lo, 0, 270, 40, 60) * 0.8);
  if (I.id === 'tethys') c = mix(c, [150, 148, 146], Math.exp(-((fromPath(la, lo, [[60, 0], [20, 350], [-20, 0], [-60, 20]]) / 1.2) ** 2)) * 0.6);
  if (I.id === 'ariel') { const cr = Math.abs(vnoise(x * 5, y * 5, z * 5, s + 9) - 0.5); if (cr < 0.02) c = mix(c, [120, 120, 122], (1 - cr / 0.02) * 0.6); }
  for (const q of I.craters) c = paintCrater(c, x, y, z, q);
  return Math.abs(vnoise(x * 9, y * 9, z * 9, s + 11) - 0.5) < 0.012 ? mul(c, 0.85) : c;
}
/** A comet's nucleus: as dark as soot, a little brown, pitted, smooth dusty plains between, a few bright patches of ice. */
const COMET_PAL = { a: [60, 56, 52], base: [46, 42, 40], dark: [30, 28, 26] };
function cometFace(P, s, x, y, z) {
  let c = mul(P.base, 0.8 + 0.4 * vfbm(x * 4, y * 4, z * 4, s, 4));
  c = mul(c, pockmarks(x, y, z, s + 3, 5, 0.6, 1));
  return mix(c, [200, 204, 210], clamp01((vnoise(x * 30, y * 30, z * 30, s + 5) - 0.9) * 10) * 0.5);
}

// ───────────────────────── the registry ─────────────────────────
const nineSpots = (s) => nineCraters(s);
// ───────── Kelvaris and Nyxar (authored.js: the two worlds of Gauss 2724 made by hand; docs/worlds/kelvaris-nyxar-plan.md) ─────────
// Neither stamps craters: their ground is as it was. Where their liquid lies is the flight's own (flight/lakes.js regionsOf: Nyxar's lakes, Kelvaris's sea-ice fields and leads), painted here from above, so
// what is seen from orbit (the lakes themselves are drawn only below 300 km: gpu-lakes.js) lies where it is found.
const liquidBits = perSeed((s, b) => {
  // (the body as the flight has it, in the texture's own axes: its e1, e2 and pole, so a texture direction (x, y, z) is (x, z, y) there)
  const body = { id: b.id, seed: b.faceSeed || 0, R: b.radiusKm, g: (b.gravity || 0.1) * 9.81, basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], b, terrainVersion: 1 };
  return { body, regions: regionsOf(body) };
});
/**
 * How much of a map texel round a texture direction is liquid or sea ice: { lake, ice, open } (each 0..1; Nyxar's lakes; Kelvaris's fields and the open water in them), from a grid of points across the texel.
 */
export function liquidCover(s, b, x, y, z) {
  const { body, regions } = liquidBits(s, b), out = { lake: 0, ice: 0, open: 0 };
  const texel = Math.PI / 192, R = b.radiusKm * 1000, n0 = [x, z, y];
  for (const G of regions) {
    if (n0[0] * G.c[0] + n0[1] * G.c[1] + n0[2] * G.c[2] < Math.cos(G.reach / R + texel)) continue;
    const e = unit(n0[1] === 0 && n0[0] === 0 ? [1, 0, 0] : [-n0[1], n0[0], 0]), nn = [n0[1] * e[2] - n0[2] * e[1], n0[2] * e[0] - n0[0] * e[2], n0[0] * e[1] - n0[1] * e[0]], N = 5;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = ((i + 0.5) / N - 0.5) * texel * Math.max(0.05, Math.hypot(n0[0], n0[1])), v = ((j + 0.5) / N - 0.5) * texel;
      const [px, py] = planeOf(body, G, unit([n0[0] + e[0] * u + nn[0] * v, n0[1] + e[1] * u + nn[1] * v, n0[2] + e[2] * u + nn[2] * v]));
      if (edgeM(G, px, py) >= 0) continue;
      if (G.kind === 'lake') out.lake += 1 / (N * N);
      else { out.ice += 1 / (N * N); if (cracksAt(G, px, py).crack < 600) out.open += 1 / (N * N); } // (leads are meters wide: a crack within half a kilometer darkens its sample, so the field's pattern reads)
    }
  }
  return out;
}
const KELVARIS_PAL = { a: [196, 212, 230], base: [204, 216, 230], dark: [104, 116, 134] };
/** Kelvaris: an ice world. Blue-white ice sheets cracked into polygons, pressure ridges, slate-blue frozen seas with dark leads, gray rock showing through on the ranges. */
function kelvarisFace(P, s, x, y, z, b) {
  const la = latOf(y), n1 = vfbm(x * 4, y * 4, z * 4, s, 4), n2 = vfbm(x * 11, y * 11, z * 11, s + 3, 3);
  let c = mix(P.base, [180, 198, 220], clamp01((n1 - 0.45) * 2.4));
  c = mix(c, [232, 238, 244], clamp01((n2 - 0.52) * 3) * 0.8); // (fresh snow)
  const range = smooth(0.56, 0.68, vfbm(x * 2.6 - 3, y * 2.6 + 1, z * 2.6, s + 7, 4));
  c = mix(c, mix(P.dark, [150, 148, 150], n2), range * smooth(0.45, 0.62, vfbm(x * 14, y * 14, z * 14, s + 9, 3)) * 0.85);
  const sea = smooth(0.53, 0.6, vfbm(x * 1.7 + 5, y * 1.7, z * 1.7 - 2, s + 21, 4)); // (old frozen seas: broad smooth ice)
  c = mix(c, mix([128, 160, 192], [150, 180, 208], n2), sea * 0.9);
  // the cracks: pressure ridges (bright) and polygons' edges (blue)
  c = mix(c, [236, 242, 250], smooth(0.014, 0.002, Math.abs(vnoise(x * 7, y * 7, z * 7, s + 11) - 0.5)) * 0.55 * (1 - sea));
  c = mix(c, [108, 142, 180], smooth(0.016, 0.003, Math.abs(vnoise(x * 13 + 4, y * 13, z * 13, s + 13) - 0.5)) * 0.6);
  c = mix(c, [236, 240, 246], smooth(62, 78, la + (n1 - 0.5) * 16) * 0.55 + smooth(62, 78, -la + (n1 - 0.5) * 16) * 0.55); // (the caps)
  // the sea-ice fields the flight finds (lakes.js), smooth and blue, their cracks and leads dark
  const q = liquidCover(s, b, x, y, z);
  c = mix(c, [112, 156, 196], Math.min(1, q.ice * 1.3));
  c = mix(c, [34, 56, 80], Math.min(0.85, q.open * 1.5));
  // thin streaks of cloud, drawn out along the winds
  const cloud = clamp01((vfbm(x * 2.2 + 8, y * 6, z * 2.2, s + 31, 5) - 0.5) * 2.6) * (0.55 + 0.45 * band(Math.abs(la), 50, 22));
  return { c, cloud };
}
const NYXAR_PAL = { a: [196, 142, 82], base: [158, 114, 72], dark: [84, 62, 46] };
/**
 * Nyxar: a methane world seen through its own haze. Tan and amber water-ice bedrock, dark hydrocarbon dunes drawn out round the equator, blue-gray wet lowland round the near-black lakes of the north, a few
 * pale methane clouds. (The colors are as the orange haze leaves them: the map is read from orbit and by the near ground alike.)
 */
function nyxarFace(P, s, x, y, z, b) {
  const la = latOf(y), n1 = vfbm(x * 4, y * 4, z * 4, s, 4), n2 = vfbm(x * 10, y * 10, z * 10, s + 3, 3);
  let c = mix(P.base, [186, 138, 86], clamp01((n1 - 0.48) * 2.6));
  c = mix(c, [128, 92, 62], clamp01((0.48 - n1) * 3));
  // the dune seas: long dark streaks along the equator
  const dunes = band(la, 0, 24) * smooth(0.4, 0.56, vfbm(x * 3, y * 3, z * 3, s + 5, 4));
  c = mix(c, mix([92, 62, 42], [116, 80, 52], smooth(0.4, 0.6, vnoise(x * 6, y * 40, z * 6, s + 7))), dunes);
  c = mix(c, [200, 160, 112], smooth(0.6, 0.72, n2) * (1 - dunes) * 0.6); // (bright ice bedrock)
  c = mix(c, [108, 98, 88], smooth(48, 66, la + (n2 - 0.5) * 20) * 0.75); // (the wet north, blue-gray under its mist)
  const lake = Math.min(1, liquidCover(s, b, x, y, z).lake * 1.15); // (the flight's own lakes and small sea: lakes.js)
  c = mix(c, [34, 27, 30], lake);
  const cloud = clamp01((vfbm(x * 2.6 - 5, y * 7, z * 2.6, s + 31, 5) - 0.52) * 3) * (0.35 + 0.65 * smooth(35, 70, la) + 0.3 * band(la, -55, 12));
  return { c, cloud };
}
export const LOOKS = {
  // (veil, grade: what the card does to the sky and the ground seen from inside the air: src/flight/gpu-alien-air.js)
  kelvaris: {
    palette: KELVARIS_PAL, face: kelvarisFace, seed: 'body', clouds: 'face', cloudK: 190, cloudC: [232, 238, 246], air: 0.42, rim: [176, 200, 226], sky: [128, 158, 192], skyK: 0.55,
    veil: { tau: 0.09, floor: 0.6, horizon: [224, 232, 240], horizonK: 0.75, horizonW: 0.06, zenith: [34, 54, 94], zenithK: 0.5 },
    grade: { lit: [1.0, 1.01, 1.05], shade: [0.8, 0.93, 1.18], gain: 1.08 },
  },
  nyxar: {
    palette: NYXAR_PAL, face: nyxarFace, seed: 'body', clouds: 'face', cloudK: 170, cloudC: [212, 174, 128], air: 0.95, dust: 1, rim: [214, 152, 90], sky: [172, 112, 54], skyK: 0.92,
    veil: { tau: 0.6, floor: 0.2, horizon: [128, 116, 104], horizonK: 0.6, horizonW: 0.09, zenith: [72, 40, 18], zenithK: 0.75, ghost: 0.13 },
    grade: { lit: [1.1, 0.95, 0.72], shade: [0.95, 0.86, 0.84], gain: 1.3 },
  },
  mavis: { palette: MAVIS_PAL, face: mavisFace, seed: 'body', glow: true, weather: MAVIS_WEATHER, field: { exposure: 1.1, rim: [170, 180, 240], stormPaint: 'field', eyeK: 1 } }, // (field: its clouds' flow, giantflow.js)
  damian: { palette: DAMIAN_PAL, face: damianFace, seed: 'body', clouds: 'face', cloudK: 235, seaK: 1.25, cumulus: 0.22 },
  // the Sun's worlds
  mercury: { palette: MERCURY_PAL, face: mercuryFace, craters: MERCURY_CRATERS },
  venus: { palette: VENUS_PAL, face: venusFace, clouds: 'face', cloudK: 255, cloudC: [238, 220, 172], air: 1, dust: 1, rim: [250, 226, 170], sky: [196, 150, 84] },
  earth: { palette: EARTH_PAL, face: earthFace, clouds: 'face', cloudK: 230, sea: true, rim: [120, 170, 255], sky: [130, 178, 236] },
  moon: { palette: MOON_PAL, face: moonFace, craters: MOON_CRATERS },
  mars: { palette: MARS_PAL, face: marsFace, craters: MARS_CRATERS, air: 0.3, skyK: 0.7, dust: 2, rim: [222, 172, 136], sky: [200, 150, 108] },
  jupiter: { palette: JUPITER_PAL, face: jupiterFace, weather: JUPITER_WEATHER, rim: [200, 196, 190], field: { exposure: 0.75, rim: [150, 190, 255], stormPaint: 'bake', eyeK: 0.15 } },
  saturn: { palette: SATURN_PAL, face: saturnFace, weather: SATURN_WEATHER, rim: [222, 206, 166], field: { streakK: 0.6, billK: 0.6, rim: [170, 200, 255], stormPaint: 'bake', ovals: 2 } },
  uranus: { palette: URANUS_PAL, face: uranusFace, weather: URANUS_WEATHER, rim: [180, 230, 238], field: { streakK: 0.2, billK: 0.2, rim: [190, 235, 255], stormPaint: 'bake', ovals: 1 } },
  mavis_ice: { palette: ICE_PAL, face: iceFace, weather: ICE_WEATHER, rim: [170, 222, 240], field: { streakK: 0.75, billK: 0.7, rim: [176, 226, 255], stormPaint: 'bake', ovals: 3, eyeK: 0.12 } },
  neptune: { palette: NEPTUNE_PAL, face: neptuneFace, weather: NEPTUNE_WEATHER, rim: [110, 150, 240], field: { streakK: 0.5, billK: 0.5, rim: [140, 170, 255], stormPaint: 'bake', ovals: 2 } },
  io: { palette: IO_PAL, face: ioFace },
  europa: { palette: EUROPA_PAL, face: europaFace, craters: [{ la: -25.2, lo: 88.6, r: 0.9 }] },
  ganymede: { palette: GANYMEDE_PAL, face: ganymedeFace, craters: [{ la: -38.6, lo: 193.6, r: 1.2 }, { la: 11, lo: 333, r: 1 }] },
  callisto: { palette: CALLISTO_PAL, face: callistoFace, craters: [{ la: 18, lo: 303, r: 6 }, { la: 32, lo: 220, r: 3 }] },
  amalthea: { palette: AMALTHEA_PAL, face: amaltheaFace },
  mimas: { palette: MIMAS_PAL, face: mimasFace, craters: MIMAS_CRATERS },
  enceladus: { palette: ENCELADUS_PAL, face: enceladusFace },
  titan: { palette: TITAN_PAL, face: titanFace, clouds: 'face', cloudK: 255, cloudC: [214, 150, 74], air: 0.9, dust: 1, rim: [222, 160, 96], sky: [176, 118, 56] },
  hyperion: { palette: HYPERION_PAL, face: hyperionFace },
  iapetus: { palette: IAPETUS_PAL, face: iapetusFace },
  miranda: { palette: MIRANDA_PAL, face: mirandaFace },
  triton: { palette: TRITON_PAL, face: tritonFace, air: 0.12, rim: [196, 204, 226] },
  // (painted as New Horizons mapped them, north the right-hand-rule pole; turned over here, as every Sol texture's north
  // is the pole on the ecliptic's north side: their south, so latitude and longitude both run the other way)
  pluto: { palette: PLUTO_PAL, face: (P, s, x, y, z, b) => plutoFace(P, s, x, -y, -z, b), air: 0.14, rim: [150, 180, 236], sky: [40, 50, 80] },
  charon: { palette: CHARON_PAL, face: (P, s, x, y, z, b) => charonFace(P, s, x, -y, -z, b) },
  ceres: { palette: CERES_PAL, face: ceresFace, craters: CERES_CRATERS },
  vesta: { palette: VESTA_PAL, face: vestaFace, craters: VESTA_CRATERS },
  haumea: { palette: HAUMEA_PAL, face: haumeaFace },
  makemake: dwarf([222, 196, 174], 0.5, [200, 160, 130]),
  eris: dwarf([236, 234, 232], 0.3, [214, 212, 210]),
  gonggong: dwarf([160, 86, 64], 0.6, [130, 70, 54]),
  sedna: dwarf([170, 86, 60], 0.5, [146, 70, 50]),
  comet: { palette: COMET_PAL, face: cometFace, seed: 'each' },
  asteroid: { palette: { a: [128, 118, 106], base: [128, 118, 106], dark: [80, 74, 68] }, face: asteroidFace, seed: 'each', craters: nineSpots },
  icy: { palette: { a: [196, 196, 196], base: [196, 196, 196], dark: [130, 132, 136] }, face: icyFace, seed: 'each', craters: nineSpots },
};

const own = (k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(LOOKS, k);
/** A body's look, or null (a body drawn from its type). */
export const lookOf = (b) => (b && own(b.look) ? LOOKS[b.look] : null);
/** A body's look, or the look of what it was made as by hand (its `authored`: Mavis 1102's weather, Damian 1020's seas). */
export const lookOfAny = (b) => lookOf(b) || (b && own(b.authored) ? LOOKS[b.authored] : null);
/** The texture's key for a body with a look (its cache key, and its seed's source): see `seed` above. */
export function lookKey(b, L, sysSeed) {
  if (L.seed === 'body') return `${sysSeed}:${b.id}`;
  if (L.seed === 'each') return `look:${b.look}:${b.id}`;
  return `look:${b.look}`;
}
/** The craters a look stamps in the ground, for a texture seed s: [{ c (the texture's frame), rad }]. */
export function lookCraters(L, s, b) {
  const list = typeof L.craters === 'function' ? L.craters(s, b) : L.craters;
  return list ? spotsOf(list) : [];
}
/** How thick a world with a look has its air drawn (0..1), or null to draw it as its atmosphere says. A crushing air glows. */
export function lookAir(b) {
  const L = lookOf(b);
  if (!L) return null;
  if (L.air != null) return L.air;
  return b.atmosphere === 'crushing' ? 1 : null;
}
