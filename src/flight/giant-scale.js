// A gas giant's air at its true scale (docs/giant-scale/): the numbers and the physics the card's air (gpu-air-glsl.js) draws with, in one pure place that the tests read.
//   HAZE    aerial perspective: the clear H2/He gas (Rayleigh, by lambda^-4: bluish) and the photochemical haze over the cloud tops (nearly gray, by lambda^-ANG, yellow-brown in what
//           it scatters on Jupiter), both thinning e-fold every scale height H (the giant's own: ~28 km on Mavis 1102 and Jupiter, ~2x on the ice giant), as an extinction and an
//           in-scattered sky light along every way through the air. From the cloud tops a grazing way crosses the air of a few thousand km (Chapman's sqrt(2 pi R H)): the
//           horizon washes into the haze's own light, dead flat and far.
//   RINGS   the rings lie in the equator's plane, far over the air: seen from inside, an arch from horizon to horizon set by your latitude and height, dimmed and reddened by the
//           air's optical depth along the way, and their shadow across the decks and the air where the star's way to a point crosses the plane (the opacity there, by rings.js's
//           profile: celestial.js ringProfile, ringletK and the dust, as the ring pass draws them).
//   DECKS   the layers by pressure (atmosphere.js cloudBands, layout 2): the ammonia deck's tops near 0.7 bar, the NH4SH deck near 2-3 bar, the water deck at 5-7 bar, tens of km apart
//           with thin haze between.
// The owner's numbers to tune are in AP (and atmosphere.js LAYOUTS for the decks). Pure: no DOM, no card.
import { ringProfile, ringletK } from '../render/celestial.js';
import { ringDustAt } from '../render/ringlight.js';
import { ringTau, RING } from '../render/scatter.js';
import { thermoAt, PA_PER_BAR } from './atmosphere.js';

/**
 * The aerial perspective's numbers (card only). Tune these:
 *   rayleighTau  the clear gas's optical depth straight up from the 1-bar level at 550 nm, on a giant pulling 24.8 m/s² (Jupiter's H2/He: ~0.09; scaled by 24.8 / g, the column's mass)
 *   hazeTau      the photochemical haze's optical depth straight up from the main deck's top at 550 nm (Jupiter's upper tropospheric haze is ~1 straight up, but thinned here so that from the cloud tops you see a few hundred km: ~110 km to an optical depth of 1 at 15 km up), times sqrt(the weather's hazeK)
 *   ang          the haze's Angstrom exponent (its extinction by lambda^-ang: small particles, a little bluer than gray)
 *   albedo       the haze's single-scattering albedo by color (Jupiter's photochemical haze takes the blue: yellow-brown), before the palette's say
 *   albedoIce    the same for an ice giant's (its weather's methane 1): a pale methane-ice haze, nearly white, a little blue
 *   paletteK     how much the giant's own haze color (its look, the art direction) sets the scattered light's hue over the physics (0: physics alone, 1: the palette's alone)
 *   methane      the methane's absorption a km at 1 bar by color (an ice giant's red taken first), times the weather's methane
 *   bright       the sky light's strength (levels of 255 the haze comes to, lit straight on by the star, where it is thick)
 *   farKm        where the decks' fine detail fades into soft bands, km (times the layers' scale k): [begins, gone]
 *   steps        the steps of the integral along a way (gpu-air-glsl.js apRay)
 */
export const AP = {
  rayleighTau: 0.09, hazeTau: 0.35, ang: 1.0,
  albedo: [0.96, 0.9, 0.74], albedoIce: [0.93, 0.96, 0.98], paletteK: 0.5,
  methane: [0.0045, 0.0012, 0.0002],
  bright: 0.62,
  farKm: [70, 240],
  steps: 12,
};
/** The three colors' wavelengths (um): red, green, blue. */
export const LAMBDA = [0.68, 0.55, 0.44];
/** km: Mavis 1102's scale height (atmosphere.js MAVIS_H), the yardstick of every giant's layers (cloudBands' k). */
export const MAVIS_H = (3615 * 165) / 20.98 / 1000;

/**
 * A giant's aerial perspective: { H (km), ext (per km at the 1-bar level, by color), sca (the share scattered, per km at 1 bar), ray (the gas's own, Rayleigh), rayShare (its share of
 * the scattering in green: how much of the phase is the gas's), hazeTop (km: the main deck's top) }. Both the gas
 * and the haze thin e-fold every H, so along a way the optical depth is ext times the column (columnAlong). B: cloudBands; W: the weather; g: m/s².
 */
export function apCoeffs(B, W, g, o = AP) {
  const H = B.k * MAVIS_H, hazeTop = B.deck.mid + B.deck.up, hz = Math.sqrt(W.hazeK ?? 1), meth = Math.max(0, Math.min(1, W.methane || 0));
  // (the palette's haze color, its brightest channel 1: the hue the art direction wants scattered)
  const pal = W.haze || [200, 190, 170], pm = Math.max(1, ...pal), alb = o.albedo.map((a, i) => (a + (o.albedoIce[i] - a) * meth) * (1 - o.paletteK) + (pal[i] / pm) * o.paletteK * 0.95);
  const ext = [0, 0, 0], sca = [0, 0, 0], ray = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const x = 0.55 / LAMBDA[i];
    const sR = (o.rayleighTau * (24.8 / Math.max(1, g)) * x ** 4) / H; // (straight up from 1 bar: sR H)
    const sA = ((o.hazeTau * hz * x ** o.ang) / H) * Math.exp(hazeTop / H); // (straight up from the deck's top: sA H e^(-hazeTop / H) = hazeTau)
    const sM = o.methane[i] * meth;
    ext[i] = sR + sA + sM;
    sca[i] = sR + sA * alb[i];
    ray[i] = sR;
  }
  return { H, ext, sca, ray, hazeTop, rayShare: ray[1] / sca[1] };
}
/** The optical depth straight up from a height h (km), by color: ext H e^(-h/H). */
export const tauUp = (C, h) => C.ext.map((e) => e * C.H * Math.exp(-h / C.H));

/**
 * The column (km at 1 bar's density) along a straight way from O (body-fixed km from the middle) along d (unit) from s0 to s1 km, through air thinning e-fold every H over the 1-bar
 * radius R: the integral of e^(-h/H), h no lower than floor (the shader's: the lower deck's middle, under which the march's own murk is the air). n steps, closer near s0
 * (t = s0 + (s1 - s0) u^1.6), as the shader's apRay takes it.
 */
export function columnAlong(O, d, s0, s1, R, H, n = AP.steps, floor = -400) {
  let sum = 0, tPrev = s0;
  for (let i = 1; i <= n; i++) {
    const t = s0 + (s1 - s0) * (i / n) ** 1.6, tm = 0.5 * (tPrev + t);
    const x = O[0] + d[0] * tm, y = O[1] + d[1] * tm, z = O[2] + d[2] * tm, h = Math.hypot(x, y, z) - R;
    sum += Math.exp(-Math.max(h, floor) / H) * (t - tPrev);
    tPrev = t;
  }
  return sum;
}
/** What gets through the clear air along a way of `column` (km at 1 bar), by color. */
export const apTransmit = (C, column) => C.ext.map((e) => Math.exp(-e * column));
/** The distance to the horizon from a height h over a sphere of radius R (km), and the column a grazing way along it crosses, both ways (Chapman: sqrt(2 pi (R + h) H) e^(-h/H)). */
export const horizonKm = (R, h) => Math.sqrt(Math.max(0, 2 * R * h + h * h));
export const grazingColumn = (R, h, H) => Math.sqrt(2 * Math.PI * (R + h) * H) * Math.exp(-h / H);

// ───────── the rings, from inside ─────────
/**
 * Where the ring plane is in the sky of an eye at latitude lat (rad) and height altKm over a giant of radius R (km), looking toward azimuth az (rad: 0 toward the equator, along the
 * meridian), for a ring radius rr (km): the elevation (rad) of the point of the plane at that radius seen that way, or null where the plane's circle of that radius is not seen there
 * (below the horizon, or behind the giant). The arch: every radius's circle rising out of the horizon on the equator's side, highest on the meridian.
 */
export function ringElevation(lat, altKm, R, rr, az = 0) {
  // the eye in the giant's axes (z the spin axis; x toward the eye's meridian), its local north / east / up
  const r0 = R + altKm, E = [r0 * Math.cos(lat), 0, r0 * Math.sin(lat)];
  const up = [Math.cos(lat), 0, Math.sin(lat)], north = [-Math.sin(lat), 0, Math.cos(lat)], east = [0, 1, 0];
  // (toward the equator: south in the north, north in the south)
  const s = lat >= 0 ? -1 : 1, hd = [north[0] * s * Math.cos(az) + east[0] * Math.sin(az), north[1] * s * Math.cos(az) + east[1] * Math.sin(az), north[2] * s * Math.cos(az) + east[2] * Math.sin(az)];
  // a way at elevation e: hd cos e + up sin e; it meets z = 0 at t = -E.z / d.z; find e where |E + d t| (in the plane) = rr, by bisection over e
  const at = (e) => {
    const d = [hd[0] * Math.cos(e) + up[0] * Math.sin(e), hd[1] * Math.cos(e) + up[1] * Math.sin(e), hd[2] * Math.cos(e) + up[2] * Math.sin(e)];
    if (Math.abs(d[2]) < 1e-12) return { t: -1, r: Infinity };
    const t = -E[2] / d[2];
    return { t, r: Math.hypot(E[0] + d[0] * t, E[1] + d[1] * t), d };
  };
  // (the plane is met above the horizon only on the equator's side; the radius met grows as the way drops toward the horizon)
  const eH = -Math.acos(Math.min(1, R / r0)); // (the horizon's dip)
  let lo = eH + 1e-6, hi = Math.PI / 2 - 1e-6;
  const f = (e) => { const q = at(e); return q.t > 0 && !hitsBall(E, q.d, R) ? q.r - rr : null; };
  const a = f(lo), b = f(hi);
  if (a == null || b == null || Math.sign(a) === Math.sign(b)) {
    // (scan for a bracket: the plane met at a positive distance in front)
    let prev = null, pe = lo;
    for (let i = 0; i <= 400; i++) {
      const e = lo + ((hi - lo) * i) / 400, v = f(e);
      if (v != null && prev != null && Math.sign(v) !== Math.sign(prev)) { lo = pe; hi = e; return bisect(f, lo, hi); }
      if (v != null) { prev = v; pe = e; }
    }
    return null;
  }
  return bisect(f, lo, hi);
}
function bisect(f, lo, hi) {
  let flo = f(lo);
  for (let i = 0; i < 60; i++) { const m = 0.5 * (lo + hi), fm = f(m); if (fm == null) return null; if (Math.sign(fm) === Math.sign(flo)) { lo = m; flo = fm; } else hi = m; }
  return 0.5 * (lo + hi);
}
const hitsBall = (E, d, R) => { const b = E[0] * d[0] + E[1] * d[1] + E[2] * d[2], c = E[0] * E[0] + E[1] * E[1] + E[2] * E[2] - R * R, D = b * b - c; return D > 0 && -b - Math.sqrt(D) > 0; };

/**
 * The ring's shadow at a point: where the star's way from p (body-fixed km, the spin axis z) crosses the equator's plane, and the share of the star's light the ring there lets through.
 * Lb: toward the star (unit, body-fixed); ring: { inner, outer (km), tau(rr) → the optical depth the sun's light sees there, its dust taken out (ringShadowTable's) }.
 * { through (0..1), rr (km, the radius crossed, or null) }.
 */
export function ringShadowAt(p, Lb, ring) {
  if (Math.abs(Lb[2]) < 1e-9) return { through: 1, rr: null };
  const s = -p[2] / Lb[2];
  if (s <= 0) return { through: 1, rr: null }; // (the star on this side of the plane: the plane is not on the way)
  const rr = Math.hypot(p[0] + Lb[0] * s, p[1] + Lb[1] * s);
  if (!(rr > ring.inner && rr < ring.outer)) return { through: 1, rr };
  return { through: 1 - shadowK(ring.tau(rr), Math.abs(Lb[2])), rr };
}
/** scatter.js ringShadowK from an optical depth (the dust already out): the share stopped. */
export const shadowK = (tauEff, mu) => RING.SHADOW_K * (1 - Math.exp(-tauEff / Math.max(mu, RING.MU_MIN)));

/**
 * A ring's shadow as a table by radius, n texels over its edges (G: celestial.js ringGeom, radii in the world's radii): each the optical depth the star's light sees there, the dust
 * taken out (ringProfile and ringletK over the texel's span, as the ring pass blurs them a pixel wide; ringDustAt). Float32Array(n).
 */
export function ringShadowTable(G, n) {
  const out = new Float32Array(n), span = G.outer - G.inner, pp = span / n;
  for (let i = 0; i < n; i++) {
    const x = G.inner + ((i + 0.5) / n) * span, k = ringProfile(G, x, pp) * ringletK(G, x, pp);
    out[i] = k > 0 ? ringTau(k) * (1 - ringDustAt(G, x, k)) : 0;
  }
  return out;
}
/** The table's lookup (as the shader's ringTauAt: between texels): x radii. */
export function ringTauFrom(table, G, x) {
  const n = table.length, f = ((x - G.inner) / (G.outer - G.inner)) * n - 0.5;
  if (f <= -0.5 || f >= n - 0.5) return 0;
  const i = Math.max(0, Math.min(n - 2, Math.floor(f))), w = Math.max(0, Math.min(1, f - i));
  return table[i] * (1 - w) + table[i + 1] * w;
}

// ───────── the decks by pressure ─────────
/** The pressure (bar) at a height (km over the 1-bar level) of a giant's air (atmosphere.js thermoAt: isothermal over 1 bar, the adiabat under it). */
export const barAt = (W, g, h) => thermoAt(W, g, h).pressurePa / PA_PER_BAR;
/** The height (km) of a pressure (bar), by bisection on barAt. */
export function heightOfBar(W, g, bar) {
  let lo = -600, hi = 300;
  for (let i = 0; i < 80; i++) { const m = 0.5 * (lo + hi); if (barAt(W, g, m) > bar) lo = m; else hi = m; }
  return 0.5 * (lo + hi);
}
/** A band's top and base (km) as the card's march has them unruffled: the middle plus the raggedness it allows (gpu-air-glsl.js sampleAt's dTop/dLo: 2.7 k + 1.22 up). */
export const bandTop = (b, k, rag = 2.7) => b.mid + rag * k + 1.22 * b.up;
export const bandBase = (b, k, rag = 2.7) => b.mid - rag * k - 1.22 * b.down;
/**
 * The decks of a layout by pressure: [{ name, mid, top, base (km), bar (at the middle), barTop, barBase }] for the main (ammonia) deck, the lower (NH4SH) deck and the water deck (where
 * the layout has one), and the clear gaps between them (km).
 */
export function deckPressures(B, W, g) {
  const k = B.k, list = [['ammonia', B.deck, 2.7], ['nh4sh', B.low, 1.8]];
  if (B.water) list.push(['water', B.water, 0]);
  const decks = list.map(([name, b, rag]) => {
    const top = bandTop(b, k, rag), base = bandBase(b, k, rag);
    return { name, mid: b.mid, top, base, bar: barAt(W, g, b.mid), barTop: barAt(W, g, top), barBase: barAt(W, g, base) };
  });
  const gaps = decks.slice(1).map((d, i) => decks[i].base - d.top);
  return { decks, gaps };
}
