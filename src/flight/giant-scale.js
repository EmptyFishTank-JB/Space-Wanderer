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
 *   farSteps     the steps from where a ray is half hidden to its end (the light behind a broken veil or a thin deck, hidden by the march's own cloud)
 *   knee         levels of 255 over which the haze's light rolls off toward white, its hue kept (softKnee: the forward glare toward a low star)
 */
export const AP = {
  rayleighTau: 0.09, hazeTau: 0.35, ang: 1.0,
  albedo: [0.96, 0.9, 0.74], albedoIce: [0.93, 0.96, 0.98], paletteK: 0.5,
  methane: [0.0045, 0.0012, 0.0002],
  bright: 0.62,
  farKm: [70, 240],
  steps: 12,
  farSteps: 4,
  knee: 200,
};
/** The three colors' wavelengths (um): red, green, blue. */
export const LAMBDA = [0.68, 0.55, 0.44];
/** km: Mavis 1102's scale height (atmosphere.js MAVIS_H), the yardstick of every giant's layers (cloudBands' k). */
export const MAVIS_H = (3615 * 165) / 20.98 / 1000;

/**
 * A giant's aerial perspective: { H (km), ext (per km at the 1-bar level, by color), sca (the share scattered, per km at 1 bar), ray (the gas's own, Rayleigh), haze (the haze's own
 * extinction, which the card keeps over the main deck alone: hazeShare), rayShare (its share of
 * the scattering in green: how much of the phase is the gas's), hazeTop (km: the main deck's top) }. Both the gas
 * and the haze thin e-fold every H, so along a way the optical depth is ext times the column (columnAlong). B: cloudBands; W: the weather; g: m/s².
 */
export function apCoeffs(B, W, g, o = AP) {
  const H = B.k * MAVIS_H, hazeTop = B.deck.mid + B.deck.up, hz = Math.sqrt(W.hazeK ?? 1), meth = Math.max(0, Math.min(1, W.methane || 0));
  // (the palette's haze color, its brightest channel 1: the hue the art direction wants scattered)
  const pal = W.haze || [200, 190, 170], pm = Math.max(1, ...pal), alb = o.albedo.map((a, i) => (a + (o.albedoIce[i] - a) * meth) * (1 - o.paletteK) + (pal[i] / pm) * o.paletteK * 0.95);
  const ext = [0, 0, 0], sca = [0, 0, 0], ray = [0, 0, 0], haze = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const x = 0.55 / LAMBDA[i];
    const sR = (o.rayleighTau * (24.8 / Math.max(1, g)) * x ** 4) / H; // (straight up from 1 bar: sR H)
    const sA = ((o.hazeTau * hz * x ** o.ang) / H) * Math.exp(hazeTop / H); // (straight up from the deck's top: sA H e^(-hazeTop / H) = hazeTau)
    const sM = o.methane[i] * meth;
    ext[i] = sR + sA + sM;
    sca[i] = sR + sA * alb[i];
    ray[i] = sR;
    haze[i] = sA;
  }
  return { H, ext, sca, ray, haze, hazeTop, rayShare: ray[1] / sca[1] };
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

// ───────── the re-tune (docs/giant-scale/retune/): light under the decks, the rings' shadow filled, the rays' edges ─────────
/**
 * The light under a cloud deck (card only: gpu-air-glsl.js APCODE). A deck of optical depth tau (at 550 nm) lets the star's beam through as e^(-tau/mu) and the rest of what gets
 * through as diffuse light: for a thick, nearly conservative cloud of strongly forward-scattering particles the two-stream total is ~1 / (1 + 0.75 (1 - g) tau) (Kokhanovsky's asymptote),
 * dimmed by what the particles absorb, e^(-k tau) with the diffusion's k = sqrt(3 (1 - w) (1 - g w)). Tune these:
 *   tauK    the clouds' optical depth a unit of the march's column (haze.js col: its beam goes as e^(-0.12 col / mu), so 0.12)
 *   g       the cloud particles' asymmetry (ammonia ice and NH4SH: ~0.85 in the visible)
 *   albedo  their single-scattering albedo (0.995: Jupiter's deep clouds take a little, the chromophores)
 *   deckCov the main deck's cover its column is taken at (haze.js colD's row, in tenths: 10 = cover 1)
 */
export const UNDER = { tauK: 0.12, g: 0.85, albedo: 0.995, deckCov: 10 };
/** What gets through a cloud of optical depth tau to a point under it, the star at mu (cosine of its height): { direct, diffuse, total } as shares of the star's light on the top. */
export function cloudTransmit(tau, mu, o = UNDER) {
  const m = Math.max(mu, 0.06), t = Math.max(0, tau), direct = Math.exp(-t / m);
  const kAbs = Math.sqrt(3 * (1 - o.albedo) * (1 - o.g * o.albedo)), total = Math.max(direct, Math.exp(-kAbs * t) / (1 + 0.75 * (1 - o.g) * t));
  return { direct, diffuse: total - direct, total };
}
/**
 * The optical depth over a height h (km) from the decks: the main deck's full column (haze.js colD at UNDER.deckCov, its foot, colFull) times how much of it is over h (none over its top,
 * all under its base, smoothly between), plus the column of the rest (the lower and water decks, the murk: haze.js T.col at h, colRest), times UNDER.tauK.
 * B: cloudBands. The shader's apDeckTau.
 */
export function deckTauAbove(h, B, colFull, colRest, o = UNDER) {
  const top = bandTop(B.deck, B.k), base = bandBase(B.deck, B.k), x = Math.max(0, Math.min(1, (h - base) / (top - base))), over = 1 - x * x * (3 - 2 * x);
  return o.tauK * (colFull * over + colRest);
}
/** The photochemical haze's share at a height (it forms over the cloud tops and is taken out in the main deck: none under the deck's base, all over its middle). B: cloudBands. */
export function hazeShare(h, B) {
  const base = bandBase(B.deck, B.k), x = Math.max(0, Math.min(1, (h - base) / (B.deck.mid - base)));
  return x * x * (3 - 2 * x);
}

/**
 * The rings' shadow filled (card only: gpu-air-glsl.js ringLight). The shadow at a point is a function of the radius its way to the star crosses the ring plane at (ringShadowAt);
 * the light the point gets is that share taken over a spread of radii:
 *   - the star's disc (starRad, its angular radius: Jupiter's sun is 0.00093 rad) smears the edge by s starRad / |Lz| in radius (s: how far the plane is along the star's way);
 *   - inside a cloud deck the light wanders sideways before it comes out (diffKm: the diffusion's reach, km), and the sky's light comes from the haze a few scale heights round (skyKm),
 *     each mapped to radii by how fast the crossing radius moves as the point moves sideways (|grad r| along the ground: ~1 / |Lz|, 7 on Mavis);
 *   - and the ring itself sends some of what it stops on through as diffuse light: its particles' albedo times the share scattered forward, for a sheet of optical depth tau
 *     ringFwd (1 - e^(-tau/mu)) / (1 + 0.75 tau) (multiple scattering in a dense ring keeps it from growing with tau).
 * The shadow is read at three radii, the middle and the wider of the two spreads either side: the beam weighted to the middle, the diffuse light half that and half the even mean
 * (the cloud's own and the sky's), plus that fill where both are shadowed. Tune these.
 */
export const RING_FILL = { starRad: 0.00093, diffKm: 25, skyKm: 120, ringFwd: 0.5 * 0.35 };
/** The ring's own diffuse light through a sheet of optical depth tau (the dust out) for the star at |Lz| = mu: a share of the star's light. */
export const ringFill = (tau, mu, o = RING_FILL) => (tau > 0 ? (o.ringFwd * (1 - Math.exp(-tau / Math.max(mu, RING.MU_MIN)))) / (1 + 0.75 * tau) : 0);
/**
 * The light a point under the rings gets (ringShadowAt's, spread as RING_FILL says): { direct (the star's beam, over the disc and the cloud's sideways reach), diffuse (the cloud's and
 * the sky's light, filled by the ring's own), rr, grad (km of radius a km sideways) }. p: body-fixed km; Lb: toward the star; ring: { inner, outer, tau(rr) }; k: the layers' scale.
 */
export function ringLightAt(p, Lb, ring, k = 1, o = RING_FILL) {
  const Lz = Lb[2];
  if (Math.abs(Lz) < 1e-9) return { direct: 1, diffuse: 1, rr: null, grad: 0 };
  const s = -p[2] / Lz;
  if (s <= 0) return { direct: 1, diffuse: 1, rr: null, grad: 0 };
  const cx = p[0] + Lb[0] * s, cy = p[1] + Lb[1] * s, rr = Math.hypot(cx, cy);
  // (how the crossing radius moves with the point: d rr / d p = (cx, cy, 0) / rr - e_z (c . Lxy) / (rr Lz), its part along the ground)
  const ux = cx / rr, uy = cy / rr, v = [ux, uy, -(ux * Lb[0] + uy * Lb[1]) / Lz], pl = Math.hypot(...p), up = p.map((x) => x / pl), vu = v[0] * up[0] + v[1] * up[1] + v[2] * up[2];
  const grad = Math.hypot(v[0] - up[0] * vu, v[1] - up[1] * vu, v[2] - up[2] * vu);
  const mu = Math.abs(Lz), f = (r) => (r > ring.inner && r < ring.outer ? 1 - shadowK(ring.tau(r), mu) : 1);
  const dPen = (s * o.starRad) / Math.max(mu, RING.MU_MIN), dA = Math.hypot(dPen, o.diffKm * k * grad), dS = o.skyKm * k * grad;
  // (three looks at the wider spread: the beam weighted to the middle, the sky's light even; on Mavis the star's disc alone spreads ~900 km of radius, the sky's reach ~840)
  const D = Math.max(dA, dS), f0 = f(rr), fm = f(rr - D), fp = f(rr + D), near = (fm + 2 * f0 + fp) / 4, sky = (fm + f0 + fp) / 3, lit = 0.5 * near + 0.5 * sky;
  const fill = rr > ring.inner && rr < ring.outer ? ringFill(ring.tau(rr), mu, o) : 0;
  return { direct: near, diffuse: lit + (1 - lit) * fill, rr, grad };
}

/**
 * The over pass's upsample between the rays (card only: gpu-air-glsl.js OVER_FS). The march's rays are 3 px apart at 1X; read bilinearly between them, an edge that is sharp at the
 * rays' scale (a deck's silhouette on the rings' arch, a lit cloud on a dark one) comes out as stairs a ray wide. Where the four rays round a pixel differ by more than e0 levels, the
 * sixteen round it are read and the edge's direction is taken from their structure tensor (the gradients' outer product, by central differences at the four inner rays, weighted as
 * the bilinear weights): the weights then follow the edge, a Gaussian along it (sigma `along` rays) and narrow across it (`across`), mixed in by how sure the edge is (the tensor's
 * coherence, times how strong it is between e0 and e1 levels). Flat or textured air keeps the bilinear weights: near clouds stay as crisp as the rays drew them. The card reads the
 * sixteen only where the four differ by more than `trigger` levels (under it the edge's share is small anyway), the outer twelve by a cheaper guide. Tune these.
 */
export const EDGE = { along: 1.0, across: 0.45, e0: 4, e1: 16, trigger: 10 };
/**
 * The sixteen weights (row by row, the rays at -1..2 round the cell) for a pixel at (fx, fy) in the cell between the inner four, from the rays' guide values G (16, the same order:
 * a ray's look against a middling sky, gpu-air-glsl.js edgeGuide). { w (sums to 1), A (how much of it follows the edge: 0 bilinear), n (across the edge, unit) }.
 */
export function edgeWeights(G, fx, fy, o = EDGE) {
  const bil = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy], inner = [[1, 1], [2, 1], [1, 2], [2, 2]];
  let a = 0, b = 0, c = 0;
  inner.forEach(([i, j], q) => {
    const gx = (G[j * 4 + i + 1] - G[j * 4 + i - 1]) / 2, gy = (G[(j + 1) * 4 + i] - G[(j - 1) * 4 + i]) / 2;
    a += bil[q] * gx * gx; b += bil[q] * gx * gy; c += bil[q] * gy * gy;
  });
  const tr = 0.5 * (a + c), dd = Math.sqrt(0.25 * (a - c) * (a - c) + b * b), l1 = tr + dd, l2 = tr - dd;
  let nx = Math.abs(b) > 1e-6 ? b : a >= c ? 1 : 0, ny = Math.abs(b) > 1e-6 ? l1 - a : a >= c ? 0 : 1;
  const nl = Math.hypot(nx, ny) || 1;
  nx /= nl; ny /= nl;
  const sm = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  const A = ((l1 - l2) / (l1 + l2 + 1e-6)) * sm(o.e0, o.e1, Math.sqrt(Math.max(0, l1)));
  const w = new Array(16).fill(0), ws = new Array(16);
  let sum = 0;
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const ox = i - 1 - fx, oy = j - 1 - fy, al = -ny * ox + nx * oy, ac = nx * ox + ny * oy;
    sum += ws[j * 4 + i] = Math.exp(-(al * al) / (2 * o.along * o.along) - (ac * ac) / (2 * o.across * o.across));
  }
  for (let q = 0; q < 16; q++) w[q] = (A * ws[q]) / sum;
  inner.forEach(([i, j], q) => { w[j * 4 + i] += (1 - A) * bil[q]; });
  return { w, A, n: [nx, ny] };
}
/** The haze's light rolled off over `knee` levels toward 255, its hue kept (a forward glare far brighter than white reads as a soft glow, not a flat clipped band). */
export function softKnee(c, knee = AP.knee) {
  const m = Math.max(...c);
  if (m <= knee) return c.slice();
  const r = 255 - knee, to = knee + r * (1 - Math.exp(-(m - knee) / r));
  return c.map((x) => (x * to) / m);
}
