// A giant's air close up (render.js giantClouds), drawn as a medium you see into, not as surfaces: its layers
// (atmosphere.js cloudBands: the high haze, the main deck, the trough's haze under it, the lower deck, the murk) each
// a density that swells and thins with height, ragged at its top and its base (higher here, lower there, its base
// trailing down in veils and the next one's tops rising in wisps, so the bands run into each other with no line
// between), coming and going across the ground by noise and by the painting's own colors (its bright zones thick and
// high, its dark belts thin and low), towering in the storm with anvils spread at the towers' tops. Each block of
// pixels marches its ray through it (Beer-Lambert: how much light gets through, how much the air along the way
// scatters toward you, lit by the star above, dimmer and redder the deeper), keeping each step it took, so what's
// drawn in the air (a ship, the aerostat, the fauna, your own hull) is fogged by just the air between, worked out
// within the step it's in: more of it the farther in, never cut off at a line. The gas drifts with the wind
// (atmosphere.js sampleAir's winds carry the noise, with the eddies between the jets), forming and thinning as it goes,
// churning where the winds shear (turbulenceAt), whether you move or not; near the eye, specks of it are carried past
// (render.js airSpecks). Its buffers are kept between frames; no DOM.
import { cloudBands, bandShape, deepSigma, layersAt, turbMix, horizTurb, windShear, DARK_KM, DECKS_V } from './atmosphere.js';
import { hash } from '../render/gfx.js';
import { sunSoft } from './lighting.js';
import { faceShade } from './giantflow.js';

const LOOK = new Float64Array(3);

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ───────── noise ─────────
/** A table of random values (bytes), 32 a side (small enough to stay in the cache): the noise tiles every 32 cells. */
const NT = Uint8Array.from({ length: 32 * 32 * 32 }, (_, i) => Math.floor(hash(i, 91, 3301) * 256));
/** e^-x for x ≥ 0, from a table (Math.exp is called a few times for every point of the air: this is quicker). */
const EXT = Float32Array.from({ length: 1026 }, (_, i) => Math.exp(-i / 32));
const nexp = (x) => { if (x >= 32) return 0; const f = x * 32, i = f | 0; return EXT[i] + (EXT[i + 1] - EXT[i]) * (f - i); };
/**
 * 3D value noise (0..1, smooth between the table's cells) at (S.nx, S.ny, S.nz), into S.nv: its arguments and its
 * answer on the ray's settings, so nothing's boxed on the way (it's called a few times for every point of the air on
 * every ray).
 */
function nzS(S) {
  const x = S.nx, y = S.ny, z = S.nz, xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const x0 = xi & 31, x1 = (xi + 1) & 31, y0 = (yi & 31) << 5, y1 = ((yi + 1) & 31) << 5, z0 = (zi & 31) << 10, z1 = ((zi + 1) & 31) << 10;
  const a = NT[x0 + y0 + z0], b = NT[x1 + y0 + z0], c = NT[x0 + y1 + z0], d = NT[x1 + y1 + z0];
  const e = NT[x0 + y0 + z1], f = NT[x1 + y0 + z1], g = NT[x0 + y1 + z1], h = NT[x1 + y1 + z1];
  const ab = a + (b - a) * u, cd = c + (d - c) * u, ef = e + (f - e) * u, gh = g + (h - g) * u, p = ab + (cd - ab) * v;
  S.nv = (p + (ef + (gh - ef) * v - p) * w) * 0.00390625;
}

/**
 * The finer noise at a carried point (S.qx, S.qy, S.qz, km), with the turbulence there (S.turb, S.lay: how much of it
 * is the shear between layers) and how far from the eye (S.pd): the middling (S.mv), the fine near the eye (S.fv), the
 * billows' roll (S.rv, km); where it's turbulent, the middling pushed about by a field that grows with it and turns
 * over fast (so it billows and curls), and along a shear between layers rolled into billows across the wind.
 */
function finer(S) {
  const x = S.qx, y = S.qy, z = S.qz, im = S.iMid, turb = S.turb;
  let mx = (0.36 * x + 0.48 * y - 0.8 * z) * im, my = (-0.8 * x + 0.6 * y) * im, mz = (0.48 * x + 0.64 * y + 0.6 * z) * im, r = 0;
  if (turb > 0.04) {
    S.nx = mx * 0.45 + S.tw; S.ny = my * 0.45 - S.tw * 0.6; S.nz = mz * 0.45 + 31.7;
    nzS(S);
    const w1 = S.nv - 0.5, amp = turb * 3.2;
    mx += amp * w1; my -= amp * w1 * 0.7; mz += amp * w1 * w1 * 1.4;
    // (the billows come and go along the shear, where the churn is strongest, never a row of them all alike)
    if (S.lay > 0.05) r = S.rollA * S.lay * turb * (w1 < 0 ? -2 * w1 : 2 * w1) * Math.sin((x * S.wd0 + y * S.wd1 + z * S.wd2) * S.rollK + 7 * w1);
  }
  // (the cloud forming and thinning as it goes, the finer the quicker: S.boil, through the noise's third way)
  S.nx = mx; S.ny = my; S.nz = mz + S.boil;
  nzS(S);
  S.mv = S.nv; S.rv = r; S.fv = 0.5;
  if (S.wf > 0.01) { S.nx = mx * 3.7 + 11.1; S.ny = my * 3.7; S.nz = mz * 3.7 - 5.3 + S.boil * 2.2; nzS(S); S.fv = S.nv; }
}

// ───────── a world's layers, by height ─────────
const DH = 0.2; // km a row
const tableCache = new Map();
/**
 * A giant's layers as tables by height, a row every 200 m from the dark up to the top of the air: each band's shape
 * (deck, low, haze, trough: how much of it at a height, its raggedness put on by the caller), the murk's thickness
 * (deep), the mean thickness (sig) and the column of it overhead (col: how much the starlight's crossed to get there),
 * the most there could be at a height however ragged the layers (cap), how far it is to where there could be anything
 * thick (far), how much light the depth leaves (ramp), and the turbulence's parts by height (layer, envW, inCl).
 */
function tablesFor(W, g, layout = DECKS_V) {
  const key = `${W.id}:${W.referenceTempK}:${g}:${layout}`;
  let T = tableCache.get(key);
  if (T) return T;
  const B = cloudBands(W, g, layout), k = B.k, h0 = -DARK_KM - 40, n = Math.ceil((B.top + 40 - h0) / DH) + 1;
  const F = (len) => new Float32Array(len);
  T = { B, h0, n, deck: F(n), low: F(n), haze: F(n), trough: F(n), deep: F(n), gas: F(n), sig: F(n), col: F(n), cap: F(n), far: F(n), ramp: F(n), layer: F(n), envW: F(n), inCl: F(n) };
  const fill = (s, cov) => smooth(0, 1, (s * cov - 0.22) / 0.38), raw = F(n);
  for (let i = 0; i < n; i++) {
    const h = h0 + i * DH, L = layersAt(B, h), deep = deepSigma(B.deep, h) + (B.water ? B.water.sigma * L.water : 0); // (the water deck (layout 2: atmosphere.js LAYOUTS) with the murk: drawn as it is, a soft floor far under the decks)
    T.deck[i] = L.deck; T.low[i] = L.low; T.haze[i] = L.haze; T.trough[i] = L.trough; T.deep[i] = deep;
    T.gas[i] = Math.min(0.006, 0.0015 * Math.exp(-h / (28 * k))); // (the clear gas itself: a faint blue-gray, by its pressure)
    // (all but the main deck: its column's worked out for where its own top is, below)
    T.sig[i] = B.low.sigma * fill(L.low, 0.55) + B.haze.sigma * L.haze + B.trough.sigma * L.trough + deep + T.gas[i];
    // (a deck there at all needs its shape past 0.11 however much the noise piles on)
    raw[i] = B.deck.sigma * 1.6 * smooth(0.08, 0.16, L.deck) + B.low.sigma * 1.3 * smooth(0.08, 0.16, L.low) + B.haze.sigma * 1.6 * L.haze + B.trough.sigma * 1.5 * L.trough + deep * 1.3 + 0.004;
    T.ramp[i] = h >= 0 ? 1 : Math.max(0, 1 + h / DARK_KM);
    T.layer[i] = L.layer; T.envW[i] = L.envelope; T.inCl[i] = L.inCloud;
  }
  for (let i = n - 2; i >= 0; i--) T.col[i] = T.col[i + 1] + T.sig[i] * DH;
  // the main deck's column over a point, by how far the point is from the deck's (shifted) middle and by how much cover
  // there is (0..2 in tenths): the deck's own top lit, wherever the noise has put it, however thin it is there
  T.dx0 = -B.deck.down * 3; T.dn = Math.ceil((B.deck.up * 3 - T.dx0) / DH) + 1;
  T.colD = new Float32Array(21 * T.dn);
  for (let c = 0; c <= 20; c++) {
    const cov = c / 10, dk = 0.7 + 0.8 * Math.min(1, cov);
    let acc = 0;
    for (let j = T.dn - 1; j >= 0; j--) {
      const x = T.dx0 + j * DH;
      T.colD[c * T.dn + j] = acc;
      acc += B.deck.sigma * dk * fill(bandShape(B.deck, B.deck.mid + x), cov) * DH;
    }
  }
  // (the most within reach of the layers' raggedness either way; how far to the nearest air that could be thick)
  const reach = Math.ceil((7 * k) / DH);
  for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.max(0, i - reach); j <= Math.min(n - 1, i + reach); j++) m = Math.max(m, raw[j]); T.cap[i] = m; }
  let last = -1e9;
  for (let i = 0; i < n; i++) { if (T.cap[i] > 0.5) last = i; T.far[i] = (i - last) * DH; }
  last = 1e9;
  for (let i = n - 1; i >= 0; i--) { if (T.cap[i] > 0.5) last = i; T.far[i] = Math.min(T.far[i], (last - i) * DH); }
  if (tableCache.size > 16) tableCache.delete(tableCache.keys().next().value);
  tableCache.set(key, T);
  return T;
}

// ───────── one point of the air ─────────
/** How long each drift of the noise runs (s) before it's handed over to the next, and how long the handover takes. */
const CYC = 570, FADE = 30;
/** The noise's scales (km a cell, Mavis 1102's: the others' by their layers' scale); each turned its own way (sampleAt), so the table's grid never lines up. */
const CELL_LOW = 11, CELL_MID = 2.6;

/** A ray's settings, and what its last point of the air came to (its fields all made here, so they're quick to reach). */
class Ray {
  constructor() {
    // the frame's
    this.tab = null; this.B = null; this.k = 1; this.iLow = 0; this.iMid = 0; this.rollA = 0; this.rollK = 0; this.tw = 0; this.flash = 0; this.boil = 0;
    this.age = 0; this.ageB = 0; this.wNow = 1; this.oA0 = 0; this.oA1 = 0; this.oA2 = 0; this.oB0 = 0; this.oB1 = 0; this.oB2 = 0;
    this.hR = 0; this.hG = 0; this.hB = 0; this.trR = 0; this.trG = 0; this.trB = 0; this.eR = 0; this.eG = 0; this.eB = 0;
    this.gcR = 0; this.gcG = 0; this.gcB = 0; this.ambR = 0; this.ambG = 0; this.ambB = 0; this.gasR = 0; this.gasG = 0; this.gasB = 0;
    this.uR = 0; this.uG = 0; this.uB = 0;
    this.sigD = 0; this.sigL = 0; this.sigH = 0; this.sigT = 0;
    // the ray's
    this.cover = 0; this.coverL = 0; this.lift = 0; this.towerH = 0; this.stormC = 0; this.deckK = 1; this.hAnvil = 0;
    this.sunK = 1; this.invMu = 1; this.hturb = 0; this.ambK = 1; this.phase = 1; this.glow = 0;
    this.w0 = 0; this.w1 = 0; this.w2 = 0; this.wd0 = 1; this.wd1 = 0; this.wd2 = 0;
    this.dR = 0; this.dG = 0; this.dB = 0; this.lR = 0; this.lG = 0; this.lB = 0; this.pR = 0; this.pG = 0; this.pB = 0; this.tR = 1; this.tG = 1; this.tB = 1;
    // the noise at the last point, and the air there
    this.px = 0; this.py = 0; this.pz = 0; this.ph = 0; this.pd = 0; this.clear = 0; this.poss = false; this.turb = 0; this.nx = 0; this.ny = 0; this.nz = 0; this.nv = 0; this.qx = 0; this.qy = 0; this.qz = 0; this.mv = 0; this.fv = 0; this.rv = 0; this.lay = 0; this.wf = 0; this.foot = 0.01; this.cLow = 11; this.cMid = 2.6;
    this.sig = 0; this.Sr = 0; this.Sg = 0; this.Sb = 0; this.rh = 0; this.rd = 0; this.rt = 0; this.rl = 0; this.rp = 0; this.sunA = 1;
  }
}

/** A band's shape from its table at height h (km), between rows. */
const shapeAt = (tab, arr, h) => {
  let f = (h - tab.h0) / DH;
  f = f < 0 ? 0 : f > tab.n - 1.001 ? tab.n - 1.001 : f;
  const i = f | 0;
  return arr[i] + (arr[i + 1] - arr[i]) * (f - i);
};

/**
 * The air at a point (S.px, S.py, S.pz: body-fixed km from the middle; S.ph its height, S.pd how far from the eye)
 * for a ray's settings S: its thickness S.sig (per km), what it scatters toward the eye S.Sr, S.Sg, S.Sb (light per
 * km, before the air between), how much of each layer there is (S.rh, S.rd, S.rt, S.rl, S.rp), the turbulence
 * (S.turb), and how far in height it is from where either deck could be, however ragged (S.clear: 0 within reach).
 * Its noise is carried by the wind (S.w, km/s, by how hard it blows at this height) for the time since its drift
 * began, two drifts crossfaded at the handover.
 */
function sampleAt(S) {
  const T = S.tab, h = S.ph, dist = S.pd, k = S.k;
  let fi = (h - T.h0) / DH;
  fi = fi < 0 ? 0 : fi > T.n - 1.001 ? T.n - 1.001 : fi;
  // (every row read between its two nearest, as shapeAt does: no step in the air every 200 m)
  const i = fi | 0, fr = fi - i, carry = T.envW[i] + (T.envW[i + 1] - T.envW[i]) * fr, layer = T.layer[i] + (T.layer[i + 1] - T.layer[i]) * fr, inCl = T.inCl[i] + (T.inCl[i + 1] - T.inCl[i]) * fr;
  let turb = 0.8 * layer + S.hturb * carry * (0.3 + 0.7 * inCl); // (atmosphere.js turbMix)
  turb = turb > 1 ? 1 : turb;
  // the noise, carried on the wind: the coarse first (nl), which says where the decks could reach here
  const two = S.wNow < 1, il = S.iLow, a0 = S.age * carry, a1 = S.ageB * carry;
  // (each scale of the noise only as near as it's a few blocks across: farther, it'd only sparkle; there, its mean)
  const fp = S.foot * dist + 1e-3, wl = clamp01((S.cLow / fp - 2) / 3), wm = clamp01((S.cMid / fp - 2) / 3), wf = dist < 9 ? clamp01((S.cMid / 3.7 / fp - 2) / 3) * (dist < 5 ? 1 : (9 - dist) / 4) : 0;
  const x = S.px - S.w0 * a0 + S.oA0, y = S.py - S.w1 * a0 + S.oA1, z = S.pz - S.w2 * a0 + S.oA2;
  S.nx = (0.8 * x + 0.36 * y - 0.48 * z) * il; S.ny = (-0.6 * x + 0.48 * y - 0.64 * z) * il; S.nz = (0.8 * y + 0.6 * z) * il + 17.3;
  nzS(S);
  let nl = S.nv, xb = 0, yb = 0, zb = 0;
  if (two) {
    xb = S.px - S.w0 * a1 + S.oB0; yb = S.py - S.w1 * a1 + S.oB1; zb = S.pz - S.w2 * a1 + S.oB2;
    S.nx = (0.8 * xb + 0.36 * yb - 0.48 * zb) * il; S.ny = (-0.6 * xb + 0.48 * yb - 0.64 * zb) * il; S.nz = (0.8 * yb + 0.6 * zb) * il + 17.3;
    nzS(S);
    nl = nl * S.wNow + S.nv * (1 - S.wNow);
  }
  nl = 0.5 + (nl - 0.5) * wl;
  // each deck's top and base, ragged: higher here and lower there (the coarse noise), lifted in the bright zones, the
  // storm's towers stretching the deck's top up; how far, in height, from where either could reach here, however the
  // finer noise and the billows piled on (none past 1.22 of its reach, where its shape's 0.11)
  let tw = (nl - 0.55) / 0.3;
  tw = tw <= 0 ? 0 : tw >= 1 ? 1 : tw * tw * (3 - 2 * tw);
  const tower = S.towerH * tw, B = S.B, up = B.deck.up + tower;
  const sh0 = S.lift + (nl - 0.5) * 7 * k, shL = (nl - 0.5) * 4 * k;
  const dTop = B.deck.mid + sh0 + 2.7 * k + 1.22 * up, dLo = B.deck.mid + sh0 - 2.7 * k - 1.22 * B.deck.down;
  const lTop = B.low.mid + shL + 1.8 * k + 1.22 * B.low.up, lLo = B.low.mid + shL - 1.8 * k - 1.22 * B.low.down;
  const clear = h > dTop ? h - dTop : h < dLo && h > lTop ? Math.min(dLo - h, h - lTop) : h < lLo ? lLo - h : 0;
  S.clear = clear;
  // (and whether either deck could be here at all, by the coarse noise: its shape where the finer could push it nearest
  // its middle, against what the most the finer noise could add to its cover would need)
  let poss = false;
  if (clear <= 0) {
    const xd0 = h - B.deck.mid - sh0, xb = xd0 > 2.7 * k ? xd0 - 2.7 * k : xd0 < -2.7 * k ? xd0 + 2.7 * k : 0, ub = xb / (xb > 0 ? up : B.deck.down);
    const xl0 = h - B.low.mid - shL, xc = xl0 > 1.8 * k ? xl0 - 1.8 * k : xl0 < -1.8 * k ? xl0 + 1.8 * k : 0, uc = xc / (xc > 0 ? B.low.up : B.low.down);
    poss = nexp(ub * ub * ub * ub) * (S.cover + 0.975 + (nl - 0.5) * 0.6) > 0.22 || nexp(uc * uc * uc * uc) * (S.coverL + 0.9 + (nl - 0.5) * 0.5) > 0.22;
  }
  S.poss = poss;
  // where a deck could be, the finer noise: middling (nm), fine near the eye (nf), where it's turbulent pushed about by
  // a field that grows with it and turns over fast, so it billows and curls, and along a shear rolled into billows
  let nm = 0.5, nf = 0.5, roll = 0;
  if (poss && wm > 0.01) {
    S.turb = turb; S.lay = layer; S.wf = wf;
    S.qx = x; S.qy = y; S.qz = z; finer(S);
    nm = S.mv; nf = S.fv; roll = S.rv;
    if (two) {
      S.qx = xb; S.qy = yb; S.qz = zb; finer(S);
      const a = S.wNow, b = 1 - a;
      nm = nm * a + S.mv * b; nf = nf * a + S.fv * b; roll = roll * a + S.rv * b;
    }
    nm = 0.5 + (nm - 0.5) * wm; roll *= wm;
  }
  const shD = sh0 + (nm - 0.5) * 2.2 * k + roll;
  const xd = h - B.deck.mid - shD, ud = xd / (xd > 0 ? up : B.deck.down), ud2 = ud * ud, sd = poss ? nexp(ud2 * ud2) : 0;
  const sl = poss ? shapeAt(T, T.low, h - shL - (0.5 - nm) * 2 * k - roll * 0.5) : 0;
  const sh = shapeAt(T, T.haze, h - (nl - 0.5) * 6 * k), st = shapeAt(T, T.trough, h - (nl - 0.5) * 3 * k);
  // how much cloud: the deck by its cover (the painting's, the weather's) and the noise, the gaps opening where they're
  // low; the trough and the high haze thinner and smoother; the murk thickening downward
  const fw = wf;
  let fd = (sd * (S.cover + (nm - 0.5) * 1.0 + (nl - 0.5) * 0.6 + (nf - 0.5) * 0.35 * fw) - 0.22) / 0.38;
  fd = fd <= 0 ? 0 : fd >= 1 ? 1 : fd * fd * (3 - 2 * fd);
  let fl = (sl * (S.coverL + (0.5 - nm) * 1.0 + (nl - 0.5) * 0.5 + (nf - 0.5) * 0.3 * fw) - 0.22) / 0.38;
  fl = fl <= 0 ? 0 : fl >= 1 ? 1 : fl * fl * (3 - 2 * fl);
  const rd = S.sigD * S.deckK * fd, rl = S.sigL * fl;
  const rh = S.sigH * sh * (0.6 + 0.8 * nl), rt = S.sigT * st * (0.5 + nl);
  const rp = (T.deep[i] + (T.deep[i + 1] - T.deep[i]) * fr) * (0.75 + 0.5 * nl);
  // the storm's anvils, spread at the towers' tops wider than the towers
  let ra = 0;
  if (S.towerH > 0) { const x = (h - S.hAnvil) / (2.4 * k); if (x * x < 9) ra = S.sigD * 0.45 * S.stormC * smooth(0.36, 0.7, nl) * nexp(x * x); }
  const gas = T.gas[i] + (T.gas[i + 1] - T.gas[i]) * fr, sig = rd + rl + rh + rt + rp + ra + gas;
  S.sig = sig; S.rh = rh; S.rd = rd; S.rt = rt; S.rl = rl; S.rp = rp + ra; S.turb = turb;
  // the light there: the star's, through the column overhead (each color its own share of it: redder lower down; a
  // tower's column as its own top's), and the sky's, filtered down through the cloud (tinted by it) and fading with depth
  let cx = ((xd > 0 ? (xd * B.deck.up) / up : xd) - T.dx0) / DH, cc = (S.cover + (nl - 0.5) * 0.6 + (nm - 0.5) * 0.5) * 10;
  cx = cx < 0 ? 0 : cx > T.dn - 1.001 ? T.dn - 1.001 : cx; cc = cc < 0 ? 0 : cc > 19.999 ? 19.999 : cc;
  const cx0 = cx | 0, cc0 = cc | 0, fcx = cx - cx0, fcc = cc - cc0, o0 = cc0 * T.dn + cx0, o1 = o0 + T.dn, cD = T.colD;
  const colDeck = (cD[o0] + (cD[o0 + 1] - cD[o0]) * fcx) * (1 - fcc) + (cD[o1] + (cD[o1 + 1] - cD[o1]) * fcx) * fcc;
  const col = colDeck + shapeAt(T, T.col, h);
  // (the star's straight down through it, gone a kilometer or so into a deck; what it scattered on and on, which lights
  // the cloud from within and from under, falling off far slower, taking on the cloud's color as it goes; the sky's)
  // (the star's straight light as on the painted sphere from afar, by its height: the tops match it as you come down)
  const a = nexp(0.12 * col * S.invMu), a2 = a * a, a3 = a2 * a, sunD = 1.05 / S.invMu + 0.08, sun = (sunD < S.sunK ? sunD : S.sunK) * S.phase * 255;
  S.sunA = a;
  // (the light trapped in a cloud, scattered round and round in it, brighter there than what comes down to its top)
  const ramp = (T.ramp[i] + (T.ramp[i + 1] - T.ramp[i]) * fr) * S.ambK, dif = (170 * ramp * (0.6 + 1.7 * (1 - nexp(col / 12)))) / (1 + 0.012 * col), sky = ramp / (1 + 0.05 * col), tq = col < 40 ? col * 0.015 : 0.6;
  const lr = sun * a3 + dif * (1 - tq * (1 - S.tR)) + sky * S.ambR, lg = sun * a3 * Math.sqrt(a) + dif * (1 - tq * (1 - S.tG)) + sky * S.ambG, lb = sun * a2 * a2 + dif * (1 - tq * (1 - S.tB)) + sky * S.ambB;
  // what each layer scatters, by its own color: the haze's and the trough's the weather's, the decks' the painting's,
  // the tallest tops pale as its storm edges
  const top = 0.4 * smooth(0.62, 0.88, nl) + (tower > 1 ? 0.3 : 0);
  const dr = S.dR + (S.eR - S.dR) * top, dg = S.dG + (S.eG - S.dG) * top, db = S.dB + (S.eB - S.dB) * top;
  // (the decks' thicker knots in their own shade, their thinner wisps brighter: what shows their shape from inside)
  const shd = 1 + 0.9 * (0.5 - nm) + 0.7 * (0.5 - nf) * fw, rdS = rd * shd, rlS = rl * shd;
  // (the high haze and the clear gas, seen from over them, as the painted sphere has them: lookDown's u)
  const hg = rh + gas;
  let sr = (rh * S.hR + rdS * dr + rt * S.trR + rlS * S.lR + rp * S.pR + ra * S.eR) * lr + gas * S.gasR * ramp + hg * S.uR;
  let sg = (rh * S.hG + rdS * dg + rt * S.trG + rlS * S.lG + rp * S.pG + ra * S.eG) * lg + gas * S.gasG * ramp + hg * S.uG;
  let sb = (rh * S.hB + rdS * db + rt * S.trB + rlS * S.lB + rp * S.pB + ra * S.eB) * lb + gas * S.gasB * ramp + hg * S.uB;
  // its own light: a band lit from within (Mavis 1102's, near its south pole), and the lightning's, near the eye
  if (S.glow > 0) { const q = rd * S.glow * 0.6; sr += q * S.gcR; sg += q * S.gcG; sb += q * S.gcB; }
  if (S.flash > 0 && dist < 25) { const q = S.flash * (sig - gas) * nexp(dist / 5) * 0.9; sr += q * 225; sg += q * 215; sb += q * 255; }
  S.Sr = sr; S.Sg = sg; S.Sb = sb;
}

// ───────── a ray's settings ─────────
const NP = 22;
/**
 * The settings that change from ray to ray but slowly (the air where it meets the deck, or a way along it: its cover,
 * its winds, its storm, the painting's color there, the star's height, the look of the haze and the gas from over
 * them) into out[o..o+NP), from the frame's F; at the eye's own place with F.rep0.
 */
function propsAt(F, d0, d1, d2, out, o) {
  const { OB, B } = F, bq = OB[0] * d0 + OB[1] * d1 + OB[2] * d2;
  // where the ray crosses the deck's middle (or 60 km on from where it comes into the air)
  const tr = F.rep0 ? 0 : crossAt(F, d0, d1, d2);
  const px = OB[0] + d0 * tr, py = OB[1] + d1 * tr, pz = OB[2] + d2 * tr, pl = Math.hypot(px, py, pz);
  const nx = px / pl, ny = py / pl, nz = pz / pl, lat = Math.asin(Math.max(-1, Math.min(1, nz))), lon = Math.atan2(ny, nx);
  const ws = windShear(F.W, lat, lon, F.mt, B.deck.mid), air = ws; // (its windENU sampleAir's at the deck's middle, the jets and storms worked out once)
  const p = F.paint(nx, ny, nz, (tr + 1) / F.focal), lum = (p[0] * 0.3 + p[1] * 0.5 + p[2] * 0.2) / 255;
  const bright = clamp01((lum - F.lumDeck * 0.55) / Math.max(0.05, F.lumEdge - F.lumDeck * 0.55));
  // the storm's clouds: thickest and tallest round its eye, the eye clearer than its wall
  const stormC = clamp01(ws.wall + 0.3 * ws.stormK * Math.min(1, ws.wall * 3)), eye = ws.stormK * (1 - Math.min(1, ws.wall * 1.6));
  // (a great storm's eye, ws.geye, clearer still: open down to the lower deck, its floor sunk; greatstorm.js)
  out[o] = clamp01(0.42 + 0.3 * bright + 0.18 * ws.band + 0.45 * stormC - 0.3 * eye - 0.4 * (ws.geye || 0)); // cover (the eye clearer)
  out[o + 1] = (2.5 * (bright - 0.5) + 4 * stormC - 3 * eye - 5 * (ws.geye || 0)) * B.k; // lift
  out[o + 2] = stormC * 22 * B.k; // towers
  out[o + 3] = stormC;
  // the star's height there: its light, and the way it comes through the column overhead
  const mu = nx * F.Lb[0] + ny * F.Lb[1] + nz * F.Lb[2];
  out[o + 4] = clamp01(mu * 2.2 + 0.25);
  out[o + 5] = 1 / Math.max(0.14, mu);
  out[o + 6] = horizTurb(ws.shear, ws.storm);
  // the wind (body-fixed, km/s) from its east, north and up, as it blows at the deck
  const el = Math.hypot(nx, ny) || 1, ex = -ny / el, ey = nx / el, Nx = -nz * ey, Ny = nz * ex, Nz = nx * ey - ny * ex;
  // (and the eddies between the jets the mean winds leave out: a breeze of some tens of m/s that turns from place to
  // place and over hours, so the air's on the move even where the jets are still)
  const env = Math.max(0.2, Math.exp(-(((B.deck.mid - 5) / 40) ** 2))), ph = F.mt * 2e-5;
  const we = air.windENU[0] + (18 * Math.sin(9 * lat + 5 * lon + ph) + 9 * Math.sin(23 * lat - 11 * lon + 1.7 + 1.3 * ph)) * env;
  const wn = air.windENU[1] + (13 * Math.cos(7 * lat - 6 * lon + 0.6 - ph) + 7 * Math.sin(19 * lat + 13 * lon + 2.9)) * env, wu = air.windENU[2];
  out[o + 7] = ((ex * we + Nx * wn + nx * wu) / env) * 0.001; out[o + 8] = ((ey * we + Ny * wn + ny * wu) / env) * 0.001; out[o + 9] = ((Nz * wn + nz * wu) / env) * 0.001;
  out[o + 10] = p[0]; out[o + 11] = p[1]; out[o + 12] = p[2]; out[o + 13] = p[3] || 0;
  out[o + 14] = ws.band; out[o + 15] = tr;
  // (the star's height there as it is, and how slant the way looks down on it: for the air seen from above; the eye's
  // own place no way at all, its air lit as it is)
  out[o + 16] = mu; out[o + 17] = F.rep0 ? -1 : -(nx * d0 + ny * d1 + nz * d2);
  lookDown(F, out, o, F.dist * F.dist - bq * bq);
}
/** How far along a way from the eye (d, body-fixed, unit) it crosses the deck's middle, or 60 km on from where it comes into the air (km). */
function crossAt(F, d0, d1, d2) {
  const { OB, R, B } = F, bq = OB[0] * d0 + OB[1] * d1 + OB[2] * d2, dist2 = F.dist * F.dist, Rm = R + B.deck.mid, Rt = R + B.top;
  let t0 = 0;
  if (F.dist > Rt) { const dT = bq * bq - (dist2 - Rt * Rt); t0 = dT > 0 ? Math.max(0, -bq - Math.sqrt(dT)) : 0; }
  let tr = t0 + 60;
  const dM = bq * bq - (dist2 - Rm * Rm);
  if (dM > 0) { const s = Math.sqrt(dM), a = -bq - s, b = -bq + s, tm = a > 0 ? a : b > 0 ? b : -1; if (tm > 0 && tm < tr) tr = tm; }
  return tr;
}
/** How steeply a way from the eye (d, body-fixed, unit) looks down on the deck where it crosses it (as propsAt's q[17]). */
function downAt(F, d0, d1, d2) {
  const OB = F.OB, tr = crossAt(F, d0, d1, d2), px = OB[0] + d0 * tr, py = OB[1] + d1 * tr, pz = OB[2] + d2 * tr;
  return -(px * d0 + py * d1 + pz * d2) / Math.sqrt(px * px + py * py + pz * pz);
}

/** How lit a world's face is by the star at a height (mu, its sine) as render.js sphere() paints it (sh), from far off. */
const litOf = (mu) => 0.03 + sunSoft(mu);
/** The same, against the star at 0.75. */
const litK = (mu) => litOf(mu) / litOf(0.75);
/**
 * How much a way down takes the painted sphere's look (lookDown), by the eye's height and the star's (mu, over the eye):
 * all of it from half again the air's height up. Coming down to the haze's top, the air's own let in as the star
 * sinks, up to half of it: by day the haze's own look from over it is far darker than the sphere's and than the air's
 * own under it, so none of it, and the haze is crossed with no step; at a low star the air's own look is far darker
 * than the sphere's all the way down, so it's let go over the longest way. Then the rest let go from the haze's top
 * down to the deck's top, more of it the nearer the haze, none left at the deck's top. (Fitted to Mavis: looking 20
 * degrees down from the cockpit no 5 km of the way changes the frame by more than about 10 levels, at any star's
 * height, about 18 from the chase camera low over the Spire; measured. Other giants' own crossing of their haze
 * still shows, as before.)
 */
const lookFrom = (B, alt, mu) => {
  const hb = B.haze.mid + B.haze.up, own = 0.5 * (1 - clamp01(mu / 0.75));
  return (1 - (1 - smooth(B.deck.mid + B.deck.up, hb, alt)) ** 0.6) * (1 - own * (1 - smooth(hb, 1.5 * B.top, alt)));
};
/**
 * Looking down on them from high over the air, the haze and the gas between the eye and the deck take on what the
 * face shows there (giantflow.js faceShade, as render.js draws it from afar: its clouds lit by the star's height, the
 * limb darkened, edged with its limb's own color and the thin haze at the rim the slanter you look): the color that,
 * laid over the deck as seen through as much of them as the way crosses, comes to that, so the world coming in from
 * orbit keeps its colors, however far into the haze you've come.
 * How much a way takes that look rather than their own (lookFrom, and none on a way looking up) is the ray's own
 * (march, setRay). Into q[o+18..20]: what they scatter for each of their thickness, for all of that look.
 */
function lookDown(F, q, o, p2) {
  q[o + 21] = 0;
  if (!(F.hk > 0) || F.rep0) { q[o + 18] = q[o + 19] = q[o + 20] = 0; return; }
  const B = F.B, T = F.tab, alt = F.dist - F.R, mu = q[o + 16], mv = q[o + 17] > 0.05 ? q[o + 17] : 0.05, sh = litOf(mu), x = 1 - mv;
  const lw = F.limb ? x ** 1.25 * 0.85 * clamp01(mu * 1.3 + 0.45) : 0, rw = F.atmo ? x * x * x * F.atmo * clamp01(mu + 0.35) : 0;
  // (the face's look there, its clouds' color lit as it's drawn from afar)
  if (F.face) faceShade(q[o + 10], q[o + 11], q[o + 12], mu, mv, 1, F.face, F.limb, LOOK);
  // (the haze and the gas the way crosses between the eye and the deck's top: a kilometer of height at a time, as
  // slant as the way is there on the round world, flatter the higher)
  const hD = B.deck.mid + B.deck.up + q[o + 1], hE = Math.min(alt, T.h0 + (T.n - 1) * DH), n = hE > hD ? Math.ceil(hE - hD) : 0, dh = n ? (hE - hD) / n : 0;
  let col = 0;
  for (let i = 0; i < n; i++) {
    const h = hD + (i + 0.5) * dh, r = F.R + h, c = 1 - p2 / (r * r);
    col += (shapeAt(T, T.sig, h) * dh) / Math.sqrt(c > 0.0025 ? c : 0.0025);
  }
  const Th = Math.exp(-col), al = 1 - Th > 0.02 ? 1 - Th : 0.02;
  const kD = 0.95 + 0.45 * clamp01(mu); // (how bright the deck's top comes out against the sphere's face: measured)
  const L = F.limb || F.rim, rc = F.rim || L;
  for (let c = 0; c < 3; c++) {
    const P = q[o + 10 + c] * sh, want = F.face ? LOOK[c] : (P * (1 - lw) + (L ? L[c] * lw : 0)) * (1 - rw) + (rc ? rc[c] * rw : 0), u = (want - Th * kD * P) / al;
    q[o + 18 + c] = u > 0 ? u : 0;
  }
}
/** A ray's settings S from its (interpolated) props q, the frame's F, and how near it looks to the star (cosT). */
function setRay(S, F, q, cosT) {
  const B = F.B;
  S.cover = q[0]; S.coverL = 0.5 + 0.15 * q[14] + 0.2 * q[3]; S.lift = q[1]; S.towerH = q[2] > 0.05 ? q[2] : 0; S.stormC = q[3];
  S.deckK = 0.7 + 0.8 * q[0];
  S.hAnvil = B.deck.mid + B.deck.up * 0.9 + q[1] + q[2] * 0.85;
  // (the light scattered round in the cloud as the star's straight light falls on its top: looking down from high up,
  // as on the painted sphere, by the star's height, all of it at 0.75; as much as the way takes the look from above)
  const up = q[21], own = 1 - up;
  S.sunK = q[4]; S.invMu = q[5]; S.hturb = q[6]; S.ambK = 0.06 + 0.94 * (q[4] + (litK(q[16]) - q[4]) * up);
  S.w0 = q[7]; S.w1 = q[8]; S.w2 = q[9];
  const wl = Math.hypot(q[7], q[8], q[9]) || 1; S.wd0 = q[7] / wl; S.wd1 = q[8] / wl; S.wd2 = q[9] / wl;
  // the colors (0..1): the deck's the painting's, the lower deck's darker and nearer the trough's, the murk's dim
  const pr = q[10], pg = q[11], pb = q[12], tr = F.tr;
  S.dR = pr / 255; S.dG = pg / 255; S.dB = pb / 255;
  S.lR = ((pr * 0.65 + tr[0] * 0.35) * 0.85) / 255; S.lG = ((pg * 0.65 + tr[1] * 0.35) * 0.8) / 255; S.lB = ((pb * 0.65 + tr[2] * 0.35) * 0.8) / 255;
  S.pR = ((tr[0] * 0.6 + pr * 0.4) * 0.8) / 255; S.pG = ((tr[1] * 0.6 + pg * 0.4) * 0.8) / 255; S.pB = ((tr[2] * 0.6 + pb * 0.4) * 0.8) / 255;
  const mx = Math.max(pr, pg, pb, 1); S.tR = pr / mx; S.tG = pg / mx; S.tB = pb / mx; // (the light under the deck: its color)
  S.glow = q[13];
  // the high haze and the gas: looking down on them, as the painted sphere has them (lookDown), the less their own
  S.uR = q[18] * up; S.uG = q[19] * up; S.uB = q[20] * up;
  S.hR = F.hR * own; S.hG = F.hG * own; S.hB = F.hB * own; S.gasR = F.gasR * own; S.gasG = F.gasG * own; S.gasB = F.gasB * own;
  // the phase: a little more light scattered forward, a bright aureole round the star seen through the haze
  const c = cosT > 0 ? cosT : 0, c2 = c * c, c4 = c2 * c2, c8 = c4 * c4, c16 = c8 * c8, c64 = c16 * c16 * c16 * c16;
  S.phase = 0.78 + 0.35 * cosT * cosT + 1.4 * c8 + 4 * c64 * c16;
}

// ───────── the frame ─────────
/**
 * What's kept of each step a ray took (stV, SV to a step; where it began in stT): how much got through to it, how
 * thick it was, the light so far, and the most it could add (were it thick enough: what it scatters toward the eye,
 * through the air before it, over how thick it is).
 */
const SV = 8;
/** A giant's air marched for a frame: each ray's steps (where each began, the air along it), and its end. */
export class GiantAir {
  constructor() { this.n = 0; this.S = new Ray(); this.q = new Float32Array(NP); this.qa = new Float32Array(NP); this.t4 = [0, 0, 0, 0]; this.samples = 0; this.nSamples = 0; this.nst = 0; this.stCap = 0; }
  /**
   * March the frame's rays (one a block of `step` pixels), from F: { w, h, focal, step, f, r, u (the camera's axes),
   * O (the eye from the world's middle, world km), T0, T1, T2 (the world's axes turned with it), R, W (its weather), g, mt
   * (mission time, its weather's), t (time, its drift's), Ld (toward the star), paint (n → [r, g, b, glow]: the
   * painting where its clouds are, its detail as fine as a pixel a km off shows), flash (the lightning's light now),
   * glowC (the color of what glows), limb, rim, atmo (how the painted sphere's edged: its limb's own color, its air's
   * at the rim, and how thick that is) }.
   */
  march(F) {
    const { w, h, step } = F, nbx = Math.ceil(w / step), nby = Math.ceil(h / step), nr = nbx * nby;
    this.nbx = nbx; this.nby = nby; this.step = step; this.w = w; this.h = h; this.focal = F.focal;
    if (this.cap !== nr) {
      this.cap = nr;
      this.st0 = new Int32Array(nr); this.stN = new Uint8Array(nr); this.stLast = new Uint8Array(nr);
      this.endTau = new Float32Array(nr); this.endT = new Float32Array(nr); this.endL = new Float32Array(nr * 3); this.tEnd = new Float32Array(nr);
      this.bg = new Float32Array(nr); this.half = new Float32Array(nr);
    }
    // (the steps, all the rays' one after another: room for a frame's worth, grown if a frame wants more; looking down
    // from over the haze, about 28 to 31 a ray)
    if (this.stCap < nr * 32) this.growSteps(nr * 32);
    this.nst = 0;
    const { gx, gy, G, P, dirOf, dv, bx, by, OB, R, dist, dist2, Rt, Rf } = this.prepare(F), S = this.S, qa = this.qa, hk = F.hk;
    // each ray: its settings from the grid, then marched
    for (let j = 0; j < nby; j++) {
      const gj = Math.max(0, Math.min(Math.floor(j / G), gy - 2)), j0 = by(gj), j1 = by(gj + 1), fy = j1 > j0 ? (j - j0) / (j1 - j0) : 0, gj1 = Math.min(gj + 1, gy - 1);
      for (let i = 0; i < nbx; i++) {
        const gi = Math.max(0, Math.min(Math.floor(i / G), gx - 2)), i0 = bx(gi), i1 = bx(gi + 1), fx = i1 > i0 ? (i - i0) / (i1 - i0) : 0, gi1 = Math.min(gi + 1, gx - 1);
        const a = (gj * gx + gi) * NP, b = (gj * gx + gi1) * NP, c = (gj1 * gx + gi) * NP, e = (gj1 * gx + gi1) * NP;
        const wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, we = fx * fy;
        for (let p = 0; p < NP; p++) qa[p] = P[a + p] * wa + P[b + p] * wb + P[c + p] * wc + P[e + p] * we;
        dirOf(i, j);
        // (how much it takes the look from above, by how its own way looks down on the deck: the horizon's edge as
        // sharp as the rays are close, not as the grid's)
        if (hk > 0) qa[21] = smooth(-0.02, 0.04, downAt(F, dv[0], dv[1], dv[2])) * hk;
        setRay(S, F, qa, dv[3]);
        this.ray(S, j * nbx + i, dv[0], dv[1], dv[2], hash(i, j, 913), OB, R, dist, dist2, Rt, Rf);
      }
    }
    for (let k = 0; k < nr; k++) this.endT[k] = Math.exp(-this.endTau[k]);
    this.samples = this.nSamples; this.nSamples = 0; // (how many points of the air were taken this frame)
  }

  /**
   * A frame's setting up, with no ray marched (march's first half; the card's air, gpu-air.js, takes the same numbers and marches on the card): the tables, the frame's
   * settings (this.S), the slow settings on their coarse grid (this.props, gx x gy of NP, every G blocks of F.step), the eye's own place (this.eye, this.SE for lightAt) and
   * what march keeps of F (OB, Lb, dist, B, hk, tr, tab). Returns what the rays' loop reads.
   */
  prepare(F) {
    const { w, h, step } = F, nbx = Math.ceil(w / step), nby = Math.ceil(h / step);
    this.nbx = nbx; this.nby = nby; this.step = step; this.w = w; this.h = h; this.focal = F.focal;
    const O = F.O, T0 = F.T0, T1 = F.T1, T2 = F.T2;
    F.OB = [O[0] * T0[0] + O[1] * T0[1] + O[2] * T0[2], O[0] * T1[0] + O[1] * T1[1] + O[2] * T1[2], O[0] * T2[0] + O[1] * T2[1] + O[2] * T2[2]];
    const L = F.Ld;
    F.Lb = [L[0] * T0[0] + L[1] * T0[1] + L[2] * T0[2], L[0] * T1[0] + L[1] * T1[1] + L[2] * T1[2], L[0] * T2[0] + L[1] * T2[1] + L[2] * T2[2]];
    F.dist = Math.hypot(O[0], O[1], O[2]);
    F.B = cloudBands(F.W, F.g, F.layout); // (F.layout: another deck layout, atmosphere.js LAYOUTS, for a picture of before (render-post.js, post.giantScale false); the world's own otherwise)
    const tab = tablesFor(F.W, F.g, F.layout), B = F.B;
    this.top = B.top; // (the air's top: over it, what's lit is lit as out in space, lightAt)
    // (how much a way down takes the painted sphere's look, by the eye's height and the star's over it: lookFrom)
    F.hk = lookFrom(B, F.dist - F.R, (F.OB[0] * F.Lb[0] + F.OB[1] * F.Lb[1] + F.OB[2] * F.Lb[2]) / F.dist);
    const lum = (c) => (c[0] * 0.3 + c[1] * 0.5 + c[2] * 0.2) / 255;
    // (the trough's color as the painting has it, seen from afar through everything over it, is darker than the haze
    // itself: its hue, as light as a haze of droplets is, for the air under the deck)
    const trK = Math.min(0.38 / Math.max(0.05, lum(F.W.trough)), 229 / Math.max(1, ...F.W.trough));
    F.lumDeck = lum(F.W.deck); F.lumEdge = lum(F.W.edge); F.tr = F.W.trough.map((x) => x * Math.max(1, trK));
    // the frame's settings, the same for every ray
    const S = this.S, hz = F.W.haze, ed = F.W.edge;
    S.tab = tab; S.B = B; S.k = B.k; S.iLow = 1 / (CELL_LOW * B.k); S.iMid = 1 / (CELL_MID * B.k); S.cLow = CELL_LOW * B.k; S.cMid = CELL_MID * B.k;
    S.foot = step / F.focal; // (km a block, a km off)
    S.sigD = B.deck.sigma; S.sigL = B.low.sigma; S.sigH = B.haze.sigma; S.sigT = B.trough.sigma;
    S.rollA = 0.5 * B.k; S.rollK = (2 * Math.PI) / (4 * B.k);
    S.hR = F.hR = (hz[0] / 255) * 0.45; S.hG = F.hG = (hz[1] / 255) * 0.45; S.hB = F.hB = (hz[2] / 255) * 0.45;
    S.trR = F.tr[0] / 255; S.trG = F.tr[1] / 255; S.trB = F.tr[2] / 255;
    S.eR = ed[0] / 255; S.eG = ed[1] / 255; S.eB = ed[2] / 255;
    S.gcR = F.glowC ? F.glowC[0] : 0; S.gcG = F.glowC ? F.glowC[1] : 0; S.gcB = F.glowC ? F.glowC[2] : 0;
    // the sky's light from above (its haze's color, lighter), by day; the clear gas's own faint scatter
    S.ambR = (hz[0] * 0.7 + 255 * 0.3) * 0.32; S.ambG = (hz[1] * 0.7 + 255 * 0.3) * 0.32; S.ambB = (hz[2] * 0.7 + 255 * 0.3) * 0.32;
    S.gasR = F.gasR = hz[0] * 1.4; S.gasG = F.gasG = hz[1] * 1.4; S.gasB = F.gasB = hz[2] * 1.4;
    F.tab = tab; // (for the look from over the haze: lookDown)
    S.flash = F.flash || 0;
    // the drift: the noise carried by the wind for the time since this drift began; at the handover, the last one too
    const t = F.t || 0, tc = t + CYC / 2, cyc = Math.floor(tc / CYC), age = tc - cyc * CYC; // (half a drift in at the start)
    S.age = age; S.ageB = age + CYC; S.wNow = age < FADE ? smooth(0, 1, age / FADE) : 1; S.tw = t * 0.16; S.boil = t * 0.02;
    S.oA0 = hash(cyc, 1, 77) * 900; S.oA1 = hash(cyc, 2, 77) * 900; S.oA2 = hash(cyc, 3, 77) * 900;
    S.oB0 = hash(cyc - 1, 1, 77) * 900; S.oB1 = hash(cyc - 1, 2, 77) * 900; S.oB2 = hash(cyc - 1, 3, 77) * 900;
    // the slow settings on a coarse grid (every G blocks), smoothly between for the rest
    const G = F.G || 4, gx = Math.ceil((nbx - 1) / G) + 1, gy = Math.ceil((nby - 1) / G) + 1;
    if (!this.props || this.props.length < gx * gy * NP) this.props = new Float32Array(gx * gy * NP);
    const P = this.props, f = F.f, r = F.r, u = F.u, fo = F.focal, bx = (i) => Math.min(i * G, nbx - 1), by = (j) => Math.min(j * G, nby - 1);
    const dv = [0, 0, 0, 0];
    const dirOf = (i, j) => {
      const dx = ((i + 0.5) * step - w / 2) / fo, dy = -((j + 0.5) * step - h / 2) / fo, il = 1 / Math.sqrt(1 + dx * dx + dy * dy);
      const d0 = (f[0] + r[0] * dx + u[0] * dy) * il, d1 = (f[1] + r[1] * dx + u[1] * dy) * il, d2 = (f[2] + r[2] * dx + u[2] * dy) * il;
      dv[0] = d0 * T0[0] + d1 * T0[1] + d2 * T0[2]; dv[1] = d0 * T1[0] + d1 * T1[1] + d2 * T1[2]; dv[2] = d0 * T2[0] + d1 * T2[1] + d2 * T2[2];
      dv[3] = d0 * L[0] + d1 * L[1] + d2 * L[2];
      return dv;
    };
    F.rep0 = false;
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) { dirOf(bx(i), by(j)); propsAt(F, dv[0], dv[1], dv[2], P, (j * gx + i) * NP); }
    // the eye's own place: the air it's in (for the specks round it)
    const OB = F.OB, R = F.R, alt = F.dist - R, q = this.q;
    F.rep0 = true; propsAt(F, 1, 0, 0, q, 0); F.rep0 = false;
    setRay(S, F, q, 0);
    // (its settings kept apart, for what's lit by the air round the eye: lightAt)
    this.R = R; this.SE = Object.assign(this.SE || new Ray(), S);
    const E = this.lightAt(OB[0], OB[1], OB[2], 0), SE = this.SE;
    this.eye = { sig: SE.sig, rh: SE.rh, rd: SE.rd, rt: SE.rt, rl: SE.rl, rp: SE.rp, turb: SE.turb, storm: q[3], wind: [q[7], q[8], q[9]], light: E.light, sunT: E.sunT, sunK: q[4], alt };
    this.grid = { gx, gy, G };
    const dist = F.dist, Rt = R + B.top, Rf = R - DARK_KM - 3, dist2 = dist * dist;
    return { nbx, nby, gx, gy, G, P, dirOf, dv, bx, by, OB, R, dist, dist2, Rt, Rf };
  }

  /**
   * The air's light at a point near the eye (body-fixed km from the middle, d km from the eye), with the eye's place's
   * settings (its cover, its storm, the star's height there): for what's lit there (render.js model: the craft in the
   * air, your own hull). How much of the star's straight light gets through the column overhead (sunT, 0..1, low as it
   * sets), what the air there scatters if it's thick (light: its color as lit, the light round it), and how thick it is.
   * Over the air's top nothing stands between a thing and the star: lit as out in space (sunT 1, sig 0), the air's
   * part fading in over the 15 km under the top.
   */
  lightAt(px, py, pz, d) {
    const S = this.SE;
    S.px = px; S.py = py; S.pz = pz; S.ph = Math.sqrt(px * px + py * py + pz * pz) - this.R; S.pd = d;
    sampleAt(S);
    const lt = S.sig > 0.004 ? 1 / S.sig : 0, a3 = S.sunA * S.sunA * S.sunA, w = clamp01((this.top - S.ph) / 15);
    return { sig: S.sig * w, light: [S.Sr * lt, S.Sg * lt, S.Sb * lt], sunT: 1 - (1 - a3 * (S.sunK < 1 ? S.sunK : 1)) * w };
  }

  /** Room for n steps in all, what's kept so far kept. */
  growSteps(n) {
    const t = new Float32Array(n), v = new Float32Array(n * SV);
    if (this.stT) { t.set(this.stT.subarray(0, this.nst)); v.set(this.stV.subarray(0, this.nst * SV)); }
    this.stT = t; this.stV = v; this.stCap = n;
  }

  /** One ray (d, body-fixed, unit) from the eye, into ray index k's steps and end. */
  ray(S, k, d0, d1, d2, jit, OB, R, dist, dist2, Rt, Rf) {
    const tab = S.tab, kk = S.k, bq = OB[0] * d0 + OB[1] * d1 + OB[2] * d2;
    let t0 = 0, t1, bg = 1;
    this.st0[k] = this.nst; this.stN[k] = 0;
    if (dist > Rt) {
      const dT = bq * bq - (dist2 - Rt * Rt);
      t0 = dT > 0 ? -bq - Math.sqrt(dT) : -1;
      if (t0 < 0) { // (it never comes into the air)
        this.endTau[k] = 0; this.endL[k * 3] = this.endL[k * 3 + 1] = this.endL[k * 3 + 2] = 0; this.tEnd[k] = 1e9; this.bg[k] = 1; this.half[k] = 0;
        return;
      }
    }
    const dT = bq * bq - (dist2 - Rt * Rt);
    t1 = dT > 0 ? -bq + Math.sqrt(dT) : 0;
    const dF = bq * bq - (dist2 - Rf * Rf);
    if (dist <= Rf) { t1 = 0; bg = 0; } // (in the dark itself)
    else if (dF > 0) { const tf = -bq - Math.sqrt(dF); if (tf > 0 && tf < t1) { t1 = tf; bg = 0; } }
    let t = t0, T = 1, tau = 0, Lr = 0, Lg = 0, Lb = 0, half = 0, steps = 0;
    const far = 0.33 * CELL_LOW * kk, hazeMid = S.B.haze.mid, hazeReach = 2.6 * S.B.haze.up;
    // (the last step's start: to take it again, shorter, when it went from clear air deep into a cloud)
    let pt = 0, pT = 1, ptau = 0, pLr = 0, pLg = 0, pLb = 0, phalf = 0, psig = 0, pSr = 0, pSg = 0, pSb = 0, pdt = 0, holdT = 0, holdDt = 0;
    // (a step cap, for the frame's time: 40, 48 in a storm, whose towers want shorter steps; enough for nearly every ray)
    const capN = S.towerH > 0 ? 48 : 40;
    // (each step kept as it's taken: where it began, and the air along it; one taken again written over)
    if (this.nst + capN + 2 > this.stCap) this.growSteps(Math.ceil((this.nst + capN + 2) * 1.5));
    const stT = this.stT, stV = this.stV, base = this.nst;
    let ns = 0;
    while (t < t1 && T > 0.01 && steps < capN) {
      steps++;
      // the air here, taken as the same along the step
      const px = OB[0] + d0 * t, py = OB[1] + d1 * t, pz = OB[2] + d2 * t, rr = Math.sqrt(px * px + py * py + pz * pz);
      S.px = px; S.py = py; S.pz = pz; S.ph = rr - R; S.pd = t;
      sampleAt(S);
      let sig = S.sig, Sr = S.Sr, Sg = S.Sg, Sb = S.Sb;
      // how far to step: clear of where either deck could be, long (till the height's changed that much, or the coarse
      // noise has); where one could be, short enough to catch its shape and how thick it is
      let dt;
      if (pdt > 0.06 && sig * pdt > 1.2 && psig * pdt < 0.6) {
        // (the last step came from thin air into thick: it's taken again, a third as long, to find where the cloud begins)
        t = pt; T = pT; tau = ptau; Lr = pLr; Lg = pLg; Lb = pLb; half = phalf; ns--;
        sig = psig; Sr = pSr; Sg = pSg; Sb = pSb; dt = pdt * 0.33;
        holdT = pt + pdt; holdDt = dt; // (and no longer steps till past where the long one ended)
      } else if (S.clear > 0.15) {
        dt = 0.8 / sig;
        const dh = Math.abs((px * d0 + py * d1 + pz * d2) / rr), idh = 1 / (dh > 1e-3 ? dh : 1e-3), mx = far + t * 0.25;
        let lim = (S.clear + 0.2) * idh;
        const dHz = Math.abs(rr - R - hazeMid) - hazeReach, lh = (dHz > 0 ? dHz + 0.3 : 3 * kk) * idh; // (into the high haze and through it, a few steps)
        if (lh < lim) lim = lh;
        if (lim < dt) dt = lim;
        if (dt > mx) dt = mx;
      } else {
        const dh = Math.abs((px * d0 + py * d1 + pz * d2) / rr);
        if (!S.poss) {
          // (no deck could be here, by the coarse noise: on as far as that noise holds the same, or the height a few km)
          dt = 0.8 / sig;
          const mx = 0.12 * far + t * 0.16, lim = (2.5 * kk) / (dh > 1e-3 ? dh : 1e-3);
          if (dt > mx) dt = mx;
          if (dt > lim) dt = lim;
        } else {
          // (a deck could be: short enough to catch its shape, and never more than 800 m up or down a step)
          dt = 0.8 / (sig > 0.05 ? sig : 0.05);
          const f0 = (sig < 0.4 ? 0.3 : 0.1) * kk, gr = sig < 0.4 ? 0.22 : 0.14, fs = f0 > t * gr ? f0 : t * gr, lim = (0.8 * kk) / (dh > 1e-3 ? dh : 1e-3);
          if (dt > fs) dt = fs;
          if (dt > lim) dt = lim;
        }
      }
      if (S.towerH > 0) { const xa = S.ph - S.hAnvil; if (xa * xa < 52 * kk * kk) { const ca = Math.max(0.2 * CELL_LOW * kk, t * 0.04); if (dt > ca) dt = ca; } } // (the anvils' patches, a few of their 2.4 km scale either side: never strode over, so a thin tower isn't there one frame and gone the next)
      if (T < 0.3) dt *= 1 + (0.3 - T) * 4; // (what's left to see little enough: longer steps)
      if (t < holdT && dt > holdDt) dt = holdDt;
      if (dt < 0.015) dt = 0.015;
      if (steps === 1) dt *= 0.5 + jit * 0.5;
      if (t + dt > t1) dt = t1 - t;
      pt = t; pT = T; ptau = tau; pLr = Lr; pLg = Lg; pLb = Lb; phalf = half; psig = sig; pSr = Sr; pSg = Sg; pSb = Sb; pdt = dt;
      // the step kept: where it begins, what gets through to there, how thick it is, the light so far, and the most it
      // could add (ar, ag, ab: what it scatters toward the eye, through the air before it, over how thick it is; along
      // the step, the share of that that gets through it comes in)
      const ts = T / sig, ar = ts * Sr, ag = ts * Sg, ab = ts * Sb, e = nexp(sig * dt), u = 1 - e;
      { const j = base + ns++, o = j * SV; stT[j] = t; stV[o] = T; stV[o + 1] = sig; stV[o + 2] = Lr; stV[o + 3] = Lg; stV[o + 4] = Lb; stV[o + 5] = ar; stV[o + 6] = ag; stV[o + 7] = ab; }
      Lr += ar * u; Lg += ag * u; Lb += ab * u;
      if (!half && T * e < 0.5) half = t + Math.log(T / 0.5) / sig;
      T *= e; tau += sig * dt; t += dt;
    }
    if (T > 0.01 && t < t1) {
      // (out of steps with air still to see: the rest of the way taken as the last point of it, not as empty, so a ray
      // stopped a little into a deck's top isn't drawn as the dark floor behind it)
      const sig = S.sig > 1e-6 ? S.sig : 1e-6, ts = T / sig, ar = ts * S.Sr, ag = ts * S.Sg, ab = ts * S.Sb, dt = t1 - t, e = nexp(sig * dt), u = 1 - e;
      { const j = base + ns++, o = j * SV; stT[j] = t; stV[o] = T; stV[o + 1] = sig; stV[o + 2] = Lr; stV[o + 3] = Lg; stV[o + 4] = Lb; stV[o + 5] = ar; stV[o + 6] = ag; stV[o + 7] = ab; }
      Lr += ar * u; Lg += ag * u; Lb += ab * u;
      if (!half && T * e < 0.5) half = t + Math.log(T / 0.5) / sig;
      if (T * e <= 0.01) t = t + Math.min(dt, Math.log(T / 0.01) / sig); else t = t1; // (where it's all but gone, if it is)
      T *= e; tau += sig * dt;
    }
    this.nSamples += steps;
    this.stN[k] = ns; this.nst = base + ns;
    const done = T <= 0.01;
    this.endTau[k] = done ? 30 : tau; this.endL[k * 3] = Lr; this.endL[k * 3 + 1] = Lg; this.endL[k * 3 + 2] = Lb;
    this.tEnd[k] = done ? t : t1; this.bg[k] = done ? 1 : bg; this.half[k] = half;
  }

  /**
   * Whether what's s km along pixel (x, y)'s way is hidden by the air whichever way over() looks there: past where each
   * ray it blends ends, and each of those too thick to see through or ending on the dark floor. Drawn or not, such a
   * thing leaves the pixel within a level of the same (render.js: the rings behind the decks aren't shaded).
   */
  hides(x, y, s) {
    const { step, nbx, nby, tEnd, bg, endT } = this;
    let gx = (x + 0.5) / step - 0.5; if (gx < 0) gx = 0; let i0 = Math.floor(gx); if (i0 > nbx - 1) i0 = nbx - 1;
    let gy = (y + 0.5) / step - 0.5; if (gy < 0) gy = 0; let j0 = Math.floor(gy); if (j0 > nby - 1) j0 = nby - 1;
    const i1 = Math.min(i0 + 1, nbx - 1), j1 = Math.min(j0 + 1, nby - 1), fx = Math.min(1, gx - i0), fy = Math.min(1, gy - j0);
    for (let q = 0; q < 4; q++) {
      const w = (q & 1 ? fx : 1 - fx) * (q & 2 ? fy : 1 - fy);
      if (w <= 0) continue;
      const r = (q & 2 ? j1 : j0) * nbx + (q & 1 ? i1 : i0);
      if (s < tEnd[r] || !(bg[r] === 0 || endT[r] < 0.004)) return false;
    }
    return true;
  }

  /**
   * The air along ray k up to s km: its light into out[0..2], its transmittance into out[3]. Worked out within the
   * step s is in, as the march took it (the air the same along a step): exact to the march, wherever a cloud begins.
   */
  along(k, s, out) {
    if (s >= this.tEnd[k]) { out[0] = this.endL[k * 3]; out[1] = this.endL[k * 3 + 1]; out[2] = this.endL[k * 3 + 2]; out[3] = this.endT[k]; return out; }
    const n = this.stN[k], b0 = this.st0[k], stT = this.stT;
    if (n === 0 || s <= stT[b0]) { out[0] = out[1] = out[2] = 0; out[3] = 1; return out; } // (before it comes into the air)
    // (the last step that begins before s: the one found last on this ray, most often, as a pixel's neighbors ask)
    let lo = this.stLast[k];
    if (!(lo < n && stT[b0 + lo] <= s && (lo === n - 1 || stT[b0 + lo + 1] > s))) {
      lo = 0; let hi = n - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (stT[b0 + m] <= s) lo = m; else hi = m - 1; }
      this.stLast[k] = lo;
    }
    const V = this.stV, o = (b0 + lo) * SV, e = nexp(V[o + 1] * (s - stT[b0 + lo])), u = 1 - e;
    out[0] = V[o + 2] + V[o + 5] * u; out[1] = V[o + 3] + V[o + 6] * u; out[2] = V[o + 4] + V[o + 7] * u; out[3] = V[o] * e;
    return out;
  }

  /**
   * Lay the air over the frame drawn (color, depth: 1/m), pixel by pixel: what's drawn fogged by the air between it and
   * the eye (its own depth read back), smoothly between the rays; where nothing's drawn, the sky and the worlds beyond
   * seen through all of it (what's under the dark, black). Where the air's too thick to see through, the depth is set
   * where it's half hidden (for what's drawn over it after: the lightning, the specks, the star's glare), and marked.
   */
  over(color, depth, mask) {
    const { w, h, step, nbx, nby, focal } = this, endT = this.endT, endL = this.endL, bgA = this.bg, half = this.half, tEnd = this.tEnd;
    if (!this.ax || this.ax.length !== w || !this.colV || this.colV.length !== nbx * 5) {
      this.ax = new Int32Array(w); this.bx = new Int32Array(w); this.fxs = new Float32Array(w); this.dx2 = new Float32Array(w);
      this.colV = new Float64Array(nbx * 5); this.colH = new Float32Array(nbx);
    }
    const ax = this.ax, bx = this.bx, fxs = this.fxs, dx2 = this.dx2, V = this.colV, H = this.colH;
    const stN = this.stN, st0 = this.st0, stT = this.stT, stV = this.stV, stLast = this.stLast;
    for (let x = 0; x < w; x++) {
      let g = (x + 0.5) / step - 0.5; if (g < 0) g = 0; let i0 = Math.floor(g); if (i0 > nbx - 1) i0 = nbx - 1;
      ax[x] = i0; bx[x] = Math.min(i0 + 1, nbx - 1); fxs[x] = Math.min(1, g - i0);
      const dx = (x + 0.5 - w / 2) / focal; dx2[x] = 1 + dx * dx;
    }
    for (let y = 0; y < h; y++) {
      let g = (y + 0.5) / step - 0.5; if (g < 0) g = 0; let j0 = Math.floor(g); if (j0 > nby - 1) j0 = nby - 1;
      const j1 = Math.min(j0 + 1, nby - 1), fy = Math.min(1, g - j0), gy = 1 - fy, dy = -(y + 0.5 - h / 2) / focal, dy2 = dy * dy;
      // the sky's way (nothing drawn), each column of rays blended down to this row once, not at every pixel: what
      // gets through, the light, the floor's (T, L0, L1, L2, bg at i*5), and the nearer ray's half-depth (as 1/m)
      for (let i = 0, a = j0 * nbx, c = j1 * nbx; i < nbx; i++, a++, c++) {
        const q = i * 5;
        V[q] = endT[a] * gy + endT[c] * fy; V[q + 4] = bgA[a] * gy + bgA[c] * fy;
        V[q + 1] = endL[a * 3] * gy + endL[c * 3] * fy; V[q + 2] = endL[a * 3 + 1] * gy + endL[c * 3 + 1] * fy; V[q + 3] = endL[a * 3 + 2] * gy + endL[c * 3 + 2] * fy;
        const hf = half[fy <= 0.5 ? a : c];
        H[i] = hf > 0 ? 1 / (hf * 1000) : 0;
      }
      // (and across, between a pixel's two columns: what's at the left one, and how it changes to the right one)
      let cur = -1, vT = 0, vL0 = 0, vL1 = 0, vL2 = 0, vB = 0, eT = 0, eL0 = 0, eL1 = 0, eL2 = 0, eB = 0;
      for (let x = 0; x < w; x++) {
        const kp = y * w + x, dep = depth[kp];
        let T, L0, L1, L2, bgK;
        if (dep > 0) {
          // something drawn: the air up to it, along this pixel's own way
          const fx = fxs[x], ra = j0 * nbx + ax[x], rb = j0 * nbx + bx[x], rc = j1 * nbx + ax[x], rd = j1 * nbx + bx[x];
          const wa = (1 - fx) * gy, wb = fx * gy, wc = (1 - fx) * fy, wd = fx * fy;
          const s = Math.sqrt(dx2[x] + dy2) / (dep * 1000);
          T = 0; L0 = 0; L1 = 0; L2 = 0; bgK = 0;
          // (along() for each of the four, written out here: the same answer, without its calls)
          for (let q = 0; q < 4; q++) {
            const r = q === 0 ? ra : q === 1 ? rb : q === 2 ? rc : rd, wq = q === 0 ? wa : q === 1 ? wb : q === 2 ? wc : wd;
            if (wq <= 0) continue;
            if (s >= tEnd[r]) { T += endT[r] * wq; L0 += endL[r * 3] * wq; L1 += endL[r * 3 + 1] * wq; L2 += endL[r * 3 + 2] * wq; bgK += bgA[r] * wq; continue; }
            bgK += wq;
            const n = stN[r], b0 = st0[r];
            if (n === 0 || s <= stT[b0]) { T += wq; continue; }
            let lo = stLast[r];
            if (!(lo < n && stT[b0 + lo] <= s && (lo === n - 1 || stT[b0 + lo + 1] > s))) {
              lo = 0; let hi = n - 1;
              while (lo < hi) { const m = (lo + hi + 1) >> 1; if (stT[b0 + m] <= s) lo = m; else hi = m - 1; }
              stLast[r] = lo;
            }
            const o = (b0 + lo) * SV, e = nexp(stV[o + 1] * (s - stT[b0 + lo])), k = (1 - e) * wq;
            T += stV[o] * e * wq; L0 += stV[o + 2] * wq + stV[o + 5] * k; L1 += stV[o + 3] * wq + stV[o + 6] * k; L2 += stV[o + 4] * wq + stV[o + 7] * k;
          }
        } else {
          const ia = ax[x], fx = fxs[x];
          if (ia !== cur) {
            const qa = ia * 5, qb = bx[x] * 5;
            vT = V[qa]; vL0 = V[qa + 1]; vL1 = V[qa + 2]; vL2 = V[qa + 3]; vB = V[qa + 4];
            eT = V[qb] - vT; eL0 = V[qb + 1] - vL0; eL1 = V[qb + 2] - vL1; eL2 = V[qb + 3] - vL2; eB = V[qb + 4] - vB; cur = ia;
          }
          T = vT + eT * fx; bgK = vB + eB * fx; L0 = vL0 + eL0 * fx; L1 = vL1 + eL1 * fx; L2 = vL2 + eL2 * fx;
          if (T > 0.999 && bgK > 0.999 && L0 + L1 + L2 < 0.05) continue; // (no air on the way)
          if (T < 0.12) {
            // (where it's half hidden, as the depth holds it: 1/z, z along the view, the ray's own way slanting out)
            const hi = H[fx <= 0.5 ? ia : bx[x]];
            if (hi > 0) { depth[kp] = Math.sqrt(dx2[x] + dy2) * hi; if (mask) mask[kp] = 1; }
          }
        }
        const Tb = T * bgK;
        let cr = L0, cg = L1, cb = L2;
        if (Tb > 0.001) { const p = color[kp]; cr += Tb * (p & 255); cg += Tb * ((p >>> 8) & 255); cb += Tb * ((p >>> 16) & 255); } // (else nothing behind shows: the air's own light)
        color[kp] = 0xff000000 | ((cb > 255 ? 255 : cb < 0 ? 0 : cb | 0) << 16) | ((cg > 255 ? 255 : cg < 0 ? 0 : cg | 0) << 8) | (cr > 255 ? 255 : cr < 0 ? 0 : cr | 0);
      }
    }
  }

  /**
   * The air before what's s km along the way through pixel (x, y), as over() lays it on a thing drawn there (smoothly
   * between the pixel's four rays): its light into out[0..2], how much of the thing shows into out[3].
   */
  fog(x, y, s, out) {
    const { step, nbx, nby, tEnd, bg } = this, t4 = this.t4;
    let gx = (x + 0.5) / step - 0.5; if (gx < 0) gx = 0; let i0 = Math.floor(gx); if (i0 > nbx - 1) i0 = nbx - 1;
    let gy = (y + 0.5) / step - 0.5; if (gy < 0) gy = 0; let j0 = Math.floor(gy); if (j0 > nby - 1) j0 = nby - 1;
    const i1 = Math.min(i0 + 1, nbx - 1), j1 = Math.min(j0 + 1, nby - 1), fx = Math.min(1, gx - i0), fy = Math.min(1, gy - j0);
    let T = 0, bgK = 0;
    out[0] = out[1] = out[2] = 0;
    for (let q = 0; q < 4; q++) {
      const w = (q & 1 ? fx : 1 - fx) * (q & 2 ? fy : 1 - fy);
      if (w <= 0) continue;
      const r = (q & 2 ? j1 : j0) * nbx + (q & 1 ? i1 : i0);
      this.along(r, s, t4);
      out[0] += t4[0] * w; out[1] += t4[1] * w; out[2] += t4[2] * w; T += t4[3] * w; bgK += (s < tEnd[r] ? 1 : bg[r]) * w;
    }
    out[3] = T * bgK;
    return out;
  }

  /** How much gets through the air to s km along the way through pixel (x, y) (the nearest ray's). */
  through(x, y, s) {
    const i = Math.max(0, Math.min(this.nbx - 1, Math.floor(x / this.step))), j = Math.max(0, Math.min(this.nby - 1, Math.floor(y / this.step)));
    return this.along(j * this.nbx + i, s, this.t4)[3];
  }
}

/** What the card's air (gpu-air.js) takes from here: the layers' tables by height, the noise's table (bytes, 32 a side), how many numbers a ray's slow settings come to, the star-height light share, the dark's depth. */
export { tablesFor as airTables, NT as AIR_NOISE, NP as AIR_NP, litK as airLitK, DH as AIR_DH, CELL_LOW as AIR_CELL_LOW };
export { DARK_KM as AIR_DARK_KM };
