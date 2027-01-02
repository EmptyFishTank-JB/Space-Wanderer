// A gas giant's clouds as one field that flows (render.js draws its face from it, and its air takes its colors from
// it). Each giant has one velocity field: the zonal jets of its weather (atmosphere.js), its storm and a few smaller
// ovals as vortices, and Kelvin-Helmholtz cat's eyes rolling along the band edges where the jets shear hardest. The
// clouds are a pure function of the place, the weather clock wt (how far the clouds have flowed: it runs up to 1200
// times faster than life far out and at life's pace close in, weatherRate) and mission time mt (where the weather is:
// the storm's place, the jets' meander), so a saved game, a jump or a tool's picture needs nothing worked out ahead.
// - The streaks are a 1D noise across the streamlines: a streamline's label (chi, km of flow-weighted latitude) bent
//   round the vortices and the cat's eyes. Zonal streamlines never move, so the streaks never smear. A streak is drawn
//   only while it's at least 2 pixels across, so they never shimmer.
// - The streaks' length along the flow, the billows and a slow warp of the streamlines are noise carried by the flow
//   for a while and then let go: two phases, each living two weather days, fresh noise each life, weighted sin² and
//   blended to keep the contrast of one, so the clouds flow on with no reset and no ghost of the last life.
// - The colors are where the air came from: each band's own colors (its mean, its lightest fifth and its darkest, from
//   the look's painting) read at the latitude whose streamline passes here, so the bands bend round the storms and roll
//   up with the edge curls. In a storm painted on the look (Jupiter's red spot), its paint turns with the storm. Over
//   the poles, the painting itself, turned as one (Saturn's hexagon).
// - The face is worked out on a grid of screen points every 4 pixels of the 320x180 picture (everything that needs 3D
//   noise, the vortices, the relief's light and its shadows), and per pixel only the streaks, the storms' sharp
//   edges (the eye's rim, the wall, the arms) and the light.
// A look's `field` (render/looks.js) tunes it: streakK and billK (how strongly the streaks and the billows show),
// exposure, rim (the thin haze at the limb), ovals (how many small vortices), eyeK (how dark its storm's eye),
// stormPaint ('bake': the storm's paint from the look's painting, turning with it; 'field': the storm drawn from the
// field alone, a pale wall round a dark eye) and zonalK (1: the colors by streamline only, 0: the painting as it is).
import { weatherOf, cloudBands, greatOf } from './atmosphere.js';
import { GREAT_ASPECT, bandsAt } from './greatstorm.js';
import { lifeStorms, mainNow } from './storm-life.js';
import { lookOfAny } from '../render/looks.js';

const TAU = Math.PI * 2;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrap = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);

// ───────── the weather clock ─────────
/** How much faster than life a giant's clouds run, far from any giant (and at 24,000 km up or more over one). */
export const FLOW_RATE_MAX = 1200;
/** km over a giant's 1-bar level for each step of the rate: 20 km over it the clouds run at life's pace. */
export const FLOW_RATE_KM = 20;
/** The weather clock's rate at h km over the nearest giant's 1-bar level: about as many pixels a second at any height. */
export const rateAt = (h) => Math.max(1, Math.min(FLOW_RATE_MAX, h / FLOW_RATE_KM));
/** The height (km) of a world point over the 1-bar level of the nearest giant in a scene (Infinity with none). */
export function giantHeight(scene, p) {
  let h = Infinity;
  for (const b of scene.bodies) {
    if (b.kind === 'star' || !b.b || (b.b.type !== 'gas_giant' && b.b.type !== 'ice_giant')) continue;
    const d = Math.hypot(p[0] - b.c[0], p[1] - b.c[1], p[2] - b.c[2]) - b.R;
    if (d < h) h = d;
  }
  return h;
}
/** The weather clock's lead over mission time after dt s more at height h: it gains dt·(rate − 1). */
export const leadAfter = (wlead, dt, h) => (wlead || 0) + dt * (rateAt(h) - 1);

// ───────── noise ─────────
/** A hash of four integers, 0..1. */
function h3(x, y, z, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** 3D value noise, 0..1. */
function vn3(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = h3(xi, yi, zi, s), b = h3(xi + 1, yi, zi, s), c = h3(xi, yi + 1, zi, s), d = h3(xi + 1, yi + 1, zi, s);
  const e = h3(xi, yi, zi + 1, s), f = h3(xi + 1, yi, zi + 1, s), g = h3(xi, yi + 1, zi + 1, s), hh = h3(xi + 1, yi + 1, zi + 1, s);
  const ab = a + (b - a) * u, cd = c + (d - c) * u, ef = e + (f - e) * u, gh = g + (hh - g) * u, p = ab + (cd - ab) * v;
  return p + (ef + (gh - ef) * v - p) * w;
}
/** A table of random values for the 1D noise (the streaks: called a few times a pixel), tiling every 4096 cells. */
const NT = Float32Array.from({ length: 4097 }, (_, i) => h3(i & 4095, 7, 3, 9157));
/** e^-x for x >= 0 from a table (the light's falloffs, a few a pixel: quicker than Math.exp), 0 past 16. */
const EXT = Float32Array.from({ length: 16 * 64 + 2 }, (_, i) => Math.exp(-i / 64));
const nexp = (x) => { if (x >= 16) return 0; const f = x * 64, i = f | 0; return EXT[i] + (EXT[i + 1] - EXT[i]) * (f - i); };
/** 1D value noise from the table, 0..1, seed s its own stretch of it (the same every 4096 cells). */
function vn1(x, s) {
  const xi = Math.floor(x), i = (xi + Math.imul(s, 1031)) & 4095;
  let u = x - xi; u = u * u * (3 - 2 * u);
  return NT[i] + (NT[i + 1] - NT[i]) * u;
}

// ───────── a giant's field ─────────
export const NL = 2048; // latitude rows of the zonal tables
export const NI = 2048; // rows of the colors by streamline
/** The face's grid: a point every G pixels of the 320x180 picture (the same grid at any render scale). */
export const G = 4;
/** What a look's field is unless it says: a gas giant's, and an ice giant's calmer. */
const FIELD = { streakK: 1, billK: 1, exposure: 1, rim: [150, 190, 255], ovals: 5, eyeK: 0.4, stormPaint: 'field', zonalK: 1, vortexK: 2 };
const ICE = { streakK: 0.6, billK: 0.6 };
const fields = new Map();
/** A giant's field (built once and kept, the 8 last used): its tables, its vortices and cat's eyes, its colors. */
export function giantField(b, tex, texSeed = 0) {
  const key = fieldKey(b, texSeed);
  let GF = fields.get(key);
  if (GF) { fields.delete(key); fields.set(key, GF); return GF; }
  const job = makeField(b, tex);
  for (;;) { const r = job.next(); if (r.done) { GF = r.value; break; } }
  keepField(key, GF);
  return GF;
}
const fieldKey = (b, texSeed) => `${b.id}:${b.R}:${b.seed}:${texSeed}`;
function keepField(key, GF) {
  if (fields.size >= 8) fields.delete(fields.keys().next().value);
  fields.set(key, GF);
}
/** Whether a giant's field is made (kept). */
export const hasGiantField = (b, texSeed = 0) => fields.has(fieldKey(b, texSeed));
/**
 * giantField as a job, handing the frame back every few rows of its painting (world-prep.js makes a giant's field ahead of the first frame that draws it as a disc: ~30 ms
 * whole). The same field; kept where giantField finds it once done. Null if it is made already.
 */
export function* giantFieldJob(b, tex, texSeed = 0) {
  const key = fieldKey(b, texSeed);
  if (fields.has(key)) return fields.get(key);
  const GF = yield* makeField(b, tex);
  if (!fields.has(key)) keepField(key, GF); // (a frame that wanted it may have made it meanwhile)
  return fields.get(key);
}
/** A giant's look for its field: its look's own `field`, over the defaults for its type. */
export function fieldLook(b) {
  const L = lookOfAny(b.b || b), type = (b.b || b).type;
  return { ...FIELD, ...(type === 'ice_giant' ? ICE : null), ...(L && L.field) };
}

function* makeField(b, tex) {
  const W = weatherOf(b), B = cloudBands(W, b.g || 24), R = b.R, k = B.k, seed = (b.seed || 1) % 9973, flowK = W.flowK ?? 1, look = fieldLook(b);
  const U = new Float32Array(NL), om = new Float32Array(NL), chi = new Float64Array(NL), sh = new Float32Array(NL), cr = new Float32Array(NL);
  // the jets: how fast each latitude runs east, and how fast that turns it round the axis
  const cbg = 40; // (m/s: the streaks' spacing never wider than a calm band's)
  let sum = 0;
  for (let i = 0; i < NL; i++) {
    const lat = (i / (NL - 1) - 0.5) * Math.PI;
    let u = 0, du = 0;
    for (const j of W.jets) { const x = (lat - j.latitude) / j.width, e = Math.exp(-x * x); u += j.eastMS * e; du += (j.eastMS * -2 * x * e) / j.width; }
    U[i] = u; sh[i] = du; om[i] = (u * flowK) / (R * 1000 * Math.max(0.15, Math.cos(lat)));
    sum += Math.abs(u) + cbg;
  }
  const Uref = sum / NL, dl = Math.PI / (NL - 1);
  // the streamlines' label: km of latitude, stretched where the jets run fast, so the streaks crowd there like brushed hair
  for (let i = 0; i < NL; i++) { cr[i] = (Math.abs(U[i]) + cbg) / Uref; if (i) chi[i] = chi[i - 1] + ((cr[i] + cr[i - 1]) / 2) * R * dl; }
  let shMax = 1e-6;
  for (let i = 0; i < NL; i++) shMax = Math.max(shMax, Math.abs(sh[i]));
  // each row of the painting: its mean color, its lightest fifth's and its darkest fifth's, and its glow
  const TW = tex.w || 384, TH = tex.h || 192, D = tex.data, rows = new Float32Array(TH * 10), lum = new Float32Array(TW), idx = Array.from({ length: TW }, (_, i) => i), n5 = Math.max(1, Math.round(TW / 5));
  yield;
  for (let j = 0; j < TH; j++) {
    if (j && j % 24 === 0) yield; // (a slice of the painting's rows)
    const o = j * 10;
    for (let i = 0; i < TW; i++) { const p = (j * TW + i) * 3; lum[i] = D[p] * 0.3 + D[p + 1] * 0.5 + D[p + 2] * 0.2; for (let c = 0; c < 3; c++) rows[o + c] += D[p + c] / TW; if (tex.glow) rows[o + 9] += tex.glow[j * TW + i] / 255 / TW; }
    idx.sort((p, q) => lum[q] - lum[p]);
    for (let q = 0; q < n5; q++) {
      const pl = (j * TW + idx[q]) * 3, pd = (j * TW + idx[TW - 1 - q]) * 3;
      for (let c = 0; c < 3; c++) { rows[o + 3 + c] += D[pl + c] / n5; rows[o + 6 + c] += D[pd + c] / n5; }
    }
  }
  // the colors by streamline: a row every NI-th of the way from the south pole's label to the north's
  const chi0 = chi[0], chiN = chi[NL - 1], pal = new Float32Array(NI * 10);
  for (let u = 0, i = 0; u < NI; u++) {
    const c = chi0 + ((chiN - chi0) * u) / (NI - 1);
    while (i < NL - 2 && chi[i + 1] < c) i++;
    const f = clamp01((c - chi[i]) / (chi[i + 1] - chi[i] || 1)), lat = ((i + f) / (NL - 1) - 0.5) * Math.PI;
    const fv = Math.max(0, Math.min(TH - 1.001, (lat / Math.PI + 0.5) * (TH - 1))), j0 = fv | 0, w = fv - j0;
    for (let q = 0; q < 10; q++) pal[u * 10 + q] = rows[j0 * 10 + q] * (1 - w) + rows[(j0 + 1) * 10 + q] * w;
  }
  yield;
  // the vortices: the weather's storm, and seeded ovals where the shear lets them live, turning the shear's way
  const S = W.storm, vort = [];
  const vortex = (lat, lon0, drift, w, V, eyeK, wallK, armK, main) => ({ lat, lon0, drift, w, V, eyeK, wallK, armK, main, om0: V / (w * R * 1000), sgn: V < 0 ? -1 : 1, chiK: look.vortexK * (main ? 1 : 0.5) * (Math.abs(V) / Uref) * w * R * 0.5 * (V < 0 ? -1 : 1) }); // (an oval bends the streamlines round it less: the air it holds is its own band's)
  vort.push(vortex(S.latitude, S.longitude, S.driftRadS, S.width, S.windMS, look.eyeK, 1, 1, true));
  // the great storm (greatstorm.js), where the weather has one: a deep clear eye, its eyewall and spiral bands drawn by
  // vortexAt's great branch; it bends the bands round it no harder than half again the mean jet would (its winds are fast)
  const Gt = greatOf(W);
  if (Gt) {
    const v = vortex(Gt.latitude, Gt.longitude, Gt.driftRadS, Gt.width, Gt.windMS, 0.9, 1, 1, false);
    v.great = Gt; v.chiK = look.vortexK * Math.min(1.5, Math.abs(Gt.windMS) / Uref) * Gt.width * R * 0.5 * v.sgn;
    vort.push(v);
  }
  for (let q = 0, tries = 0; q < look.ovals && tries < 80; tries++) {
    const la = (h3(tries, 1, 0, seed) - 0.5) * 1.5, li = Math.round((la / Math.PI + 0.5) * (NL - 1));
    if (Math.abs(la - S.latitude) < S.width * 4 || (Gt && Math.abs(la - Gt.latitude) < Gt.width * 2.6) || vort.some((v) => Math.abs(v.lat - la) < 0.06)) continue;
    if (Math.abs(sh[li]) / shMax > 0.5) continue; // (not in the fastest shear: torn apart there)
    vort.push(vortex(la, h3(tries, 3, 0, seed) * TAU, 0, S.width * (0.2 + 0.25 * h3(tries, 2, 0, seed)), -Math.sign(sh[li] || 1) * (50 + 50 * h3(tries, 4, 0, seed)), 0, 0.5, 0.7, false));
    q++;
  }
  // Kelvin-Helmholtz chains along the strongest band edges (where the shear peaks), a cat's eye every 12 edge widths
  const chains = [];
  for (let i = 2; i < NL - 2; i++) {
    const a = Math.abs(sh[i]);
    if (a < 0.35 * shMax || a < Math.abs(sh[i - 1]) || a < Math.abs(sh[i + 1])) continue;
    const lat = (i / (NL - 1) - 0.5) * Math.PI;
    let jw = 0.08, best = 9;
    for (const j of W.jets) { const x = Math.abs(lat - j.latitude) / j.width; if (x < best) { best = x; jw = j.width; } }
    const del = jw / 6;
    chains.push({ lat, del, lam: del * 12, om: om[i], s: chains.length + 1, chiK: 2.4 * (a / shMax) * del * R });
  }
  // the poles' turn (the painting there turned as one, by the jets' rate at 75 degrees)
  const at = (lat) => om[Math.round((lat / Math.PI + 0.5) * (NL - 1))];
  return {
    ice: (b.b || b).type === 'ice_giant', // (giant-storm.js: an ice giant's storms dark spots)
    R, k, kh: Math.min(k, (1.7 * R) / 144628), seed, st: stretches(seed), W, B, look, tex, TW, TH, U, om, chi, sh, cr, Uref, shMax, rows, pal, chi0, iSpan: (NI - 1) / (chiN - chi0),
    vort, chains, T: 2 * 86400, omN: at(1.31), omS: at(-1.31), edge: W.edge, trough: W.trough, sPol0: Math.sin((72 * Math.PI) / 180), sPol1: Math.sin((78 * Math.PI) / 180),
  };
}

/**
 * The frame's settings at weather time wt and mission time mt, everything turned and aged reduced to small numbers
 * once (so nothing per point multiplies a rate by wt, which runs to 1e9): the two phases' ages, weights and noise, each
 * vortex's place (by mt: where the weather has it) and turn (by wt), each cat's-eye chain's slide and life, the jets'
 * meander, the poles' turn, and how much taller than life the relief is drawn from altKm up (relX). Into FR.
 */
export function flowFrame(GF, wt, mt, altKm, FR = null) {
  FR = FR || { ph: [{}, {}], vs: GF.vort.map(() => ({})), kh: new Float64Array(GF.chains.length) };
  const T = GF.T;
  let w2 = 0;
  for (let k = 0; k < 2; k++) {
    const x = wt / T + k / 2, c = Math.floor(x), a = (x - c) * T, w = Math.sin((Math.PI * a) / T) ** 2, P = FR.ph[k];
    P.a = a; P.w = w; P.ox = h3(c, k, 11, GF.seed) * 997; P.oy = h3(c, k, 12, GF.seed) * 997; P.oz = h3(c, k, 13, GF.seed) * 997;
    w2 += w * w;
  }
  FR.nrm = 1 / Math.sqrt(w2);
  for (let q = 0; q < GF.vort.length; q++) {
    const v = GF.vort[q], o = FR.vs[q];
    o.v = v; o.lonC = wrap(v.lon0 + v.drift * mt); o.spin = (v.om0 * wt) % TAU; o.cs = Math.cos(-o.spin); o.sn = Math.sin(-o.spin);
    o.c2 = Math.cos(2 * o.spin); o.s2 = Math.sin(2 * o.spin); // (the arms' turn, as a double angle)
  }
  for (let q = 0; q < GF.chains.length; q++) FR.kh[q] = (GF.chains[q].om * wt) % TAU;
  FR.khT = ((wt / (1.5 * T)) * 1.7) % 4096; // (the cat's eyes' lives: the noise tiles at 4096, so the wrap's seamless)
  FR.mer = (mt * 3e-5) % TAU;
  FR.polN = (GF.omN * wt) % TAU; FR.polS = (GF.omS * wt) % TAU;
  FR.relX = Math.max(1, Math.min(60, altKm / 600));
  FR.wt = wt; FR.mt = mt;
  cardFrame(GF, FR, wt, mt);
  return FR;
}

/**
 * The card's frame (FR.card, card only: the processor's vortices, FR.vs, stay as ever): the same numbers, its vortices the storms as their lives have them at mt
 * (storm-life.js, 2027-01-02): the great storm (permanent), the weather's storm where it is alive (a painted one always), and the lifecycle storms in place of the
 * seeded ovals, each with k (how strong its look: it fades into the band as it dies) and ob (its outbreak's brightness). Read by the card's block (gpu-giant.js),
 * the cloud map's and the system map's face (unlitAt with the card's storms). Its vortices' objects are kept from frame to frame.
 */
const LIFE_V = { main: false, drift: 0, eyeK: 0, wallK: 0.5, armK: 0.7 }; // (a lifecycle storm's processor-side settings: a seeded oval's)
function cardFrame(GF, FR, wt, mt) {
  const C = FR.card || (FR.card = { vs: [], pool: [], cardFrame: true, csp: null });
  C.ph = FR.ph; C.nrm = FR.nrm; C.kh = FR.kh; C.khT = FR.khT; C.mer = FR.mer; C.polN = FR.polN; C.polS = FR.polS; C.relX = FR.relX; C.wt = wt; C.mt = mt; C.csp = null;
  const vs = C.vs, W = GF.W, R = GF.R, L = GF.look;
  vs.length = 0;
  const put = (src, lat, w, lonC, V, k, ob, life) => {
    const F = C.pool[vs.length] || (C.pool[vs.length] = { v: {} }), v = F.v;
    v.lat = lat; v.w = w; v.V = V; v.om0 = V / (w * R * 1000); v.sgn = V < 0 ? -1 : 1; v.k = k; v.ob = ob;
    v.drift = src.drift || 0; v.eyeK = src.eyeK; v.wallK = src.wallK; v.armK = src.armK; v.main = !!src.main; v.great = src.great || null;
    v.lon0 = life ? life.hash * TAU : src.lon0; v.kind = life ? life.kind : null; v.hash = life ? life.hash : null; v.life = life || null;
    v.chiK = src.great ? src.chiK : L.vortexK * (src.main ? 1 : 0.5) * (Math.abs(V) / GF.Uref) * w * R * 0.5 * v.sgn;
    F.lonC = wrap(lonC); F.spin = (v.om0 * wt) % TAU; F.cs = Math.cos(-F.spin); F.sn = Math.sin(-F.spin); F.c2 = Math.cos(2 * F.spin); F.s2 = Math.sin(2 * F.spin);
    vs.push(F);
  };
  for (let q = 0; q < GF.vort.length; q++) {
    const v = GF.vort[q];
    if (v.great) put(v, v.lat, v.w, v.lon0 + v.drift * mt, v.V, 1, 0, null);
    else if (v.main) { const M = mainNow(W, mt); if (M.k > 0.01 || M.ob > 0.01) put(v, M.lat, M.w, M.lon, v.V, M.k, M.ob, null); }
  }
  for (const s of lifeStorms(W, mt)) {
    put(LIFE_V, s.lat, s.w, s.lon, s.windMS, s.k, s.ob, s);
  }
  return C;
}

/** How many values a grid point keeps. */
export const NG = 22;
/** And past them, in a pixel's working values: its streaks' fw (km of chi a pixel), its pixels' km, its direction. */
const VF = 22, VP = 23, VB = 24, VN = 27;
// 0 chi, 1 a0 (the coarse streaks' length), 2 a1 (the fine ones'), 3 billows, 4 visual height (km), 5 glow, 6 kh,
// 7 vm (how far into a vortex), 8 the nearest vortex (its index + 1, 0 none), 9 dx, 10 dy (from its middle, in its
// widths), 11 eye, 12 wall, 13 arm, 14 dome, 15 core, 16 km a pixel, 17 the chi rate, 18 lat, 19-21 the painting's color

/**
 * The field at a body-fixed direction (unit, z along the axis), pixels kmPx km across there: into A[o..o+NG). The
 * streamline's label with the jets' meander, the vortices and the cat's eyes; what the two phases carry: the
 * streaks' length along the flow, the warp, the billows (down to 16 pixels: finer ones would show the grid); the
 * vortices' eye, wall, arms and dome; the relief's height as seen (taller than life from afar).
 */
export function cornerAt(GF, FR, bx, by, bz, kmPx, A, o, gp = G) {
  const R = GF.R, k = GF.k, kx = GF.kh, seed = GF.seed;
  const lat = Math.asin(bz > 1 ? 1 : bz < -1 ? -1 : bz), lon = Math.atan2(by, bx), cl = Math.cos(lat);
  const fi = (lat / Math.PI + 0.5) * (NL - 1), i0 = Math.min(NL - 2, fi | 0), fl = fi - i0;
  const om = GF.om[i0] + (GF.om[i0 + 1] - GF.om[i0]) * fl;
  let chi = GF.chi[i0] + (GF.chi[i0 + 1] - GF.chi[i0]) * fl;
  chi += 0.018 * Math.sin(2 * lon - FR.mer) * R * 0.6; // (the jets' meander, as atmosphere.js has it)
  // the vortices: their stream function bends the streamlines round them; their eye, wall, arms and dome
  let vm = 0, vb = null, vdx = 0, vdy = 0, vr = 0, near = -1, nr2 = 16, ndx = 0, ndy = 0, eye = 0, wall = 0, arm = 0, dome = 0, core = 0;
  const vs = FR.vs;
  for (let q = 0; q < vs.length; q++) {
    const F = vs[q], v = F.v, dx = (wrap(lon - F.lonC) * cl) / ((v.great ? GREAT_ASPECT : 1.5) * v.w), dy = (lat - v.lat) / v.w, r2 = dx * dx + dy * dy;
    if (r2 < nr2) { nr2 = r2; near = q; ndx = dx; ndy = dy; }
    if (r2 > 9) continue;
    const r = Math.sqrt(r2);
    chi += v.chiK * Math.exp(-r2);
    const m = smooth(2.6, 1.4, r) * (v.k ?? 1); // (a lifecycle storm's turn as strong as it is: the card's frame; the processor's vortices have no k)
    if (m > vm) { vm = m; vb = F; vdx = dx; vdy = dy; vr = r; }
  }
  if (near >= 0) {
    ND[0] = ndx; ND[1] = ndy;
    vortexAt(FR.vs[near], ND, 0, VX);
    eye = VX[0]; wall = VX[1]; arm = VX[2]; dome = VX[3]; core = VX[4];
  }
  // Kelvin-Helmholtz cat's eyes along the band edges, sliding at the edge's own speed, each rolling up and dying alone
  let kh = 0;
  const C = GF.chains;
  for (let q = 0; q < C.length; q++) {
    const c = C[q], eta = (lat - c.lat) / c.del;
    if (eta * eta > 25) continue;
    const xi = (wrap(lon - FR.kh[q]) * cl * TAU) / c.lam;
    const life = FR.khT + 1.02 * vn1((xi / TAU) * 0.3 + 3.1 * c.s, seed + 41);
    const eps = 0.93 * clamp01(vn1((xi / TAU) * 0.7 + 57.3 * c.s + life, seed + 40 + c.s) * 1.7 - 0.4);
    if (eps > 0) chi += c.chiK * Math.log(1 - (eps * Math.cos(xi)) / Math.cosh(eta));
    const kk = eps * Math.exp(-eta * eta * 0.3);
    if (kk > kh) kh = kk;
  }
  // the two phases: carried by the zonal flow outside the vortices and turned with them inside
  const lb0 = 2400 * kx, la0 = 9000 * kx, la1 = Math.max(250 * kx, kmPx * 30), minL = kmPx * 4 * gp, cap = FR.relX * 4 * k;
  let nb = 0;
  for (let l = lb0; nb < 6 && l > minL; l *= 0.5) nb++;
  let amp0 = 0, amp1 = 0, warp = 0, bill = 0, hv = 0;
  const g0 = 1 - vm, g1 = vm, gn = 1 / Math.sqrt(g0 * g0 + g1 * g1);
  for (let q = 0; q < 2; q++) {
    const P = FR.ph[q];
    if (P.w < 1e-3) continue;
    let A0 = 0, A1 = 0, Wp = 0, Bl = 0, Hv = 0;
    if (g0 > 0.001) {
      // (carried east by its own latitude's jet for this phase's age: the exact zonal map, no fold however it shears)
      const lk = lon - om * P.a, cx = cl * Math.cos(lk) * R, cy = cl * Math.sin(lk) * R, cz = bz * R;
      // (drawn out along the flow: five times finer across latitude than along it)
      A0 = vn3(cx / la0 + P.ox, cy / la0, (cz / la0) * 5 + P.oz, seed + 1) - 0.5;
      A1 = vn3(cx / la1 + P.oy, cy / la1, (cz / la1) * 5 - P.ox, seed + 2) - 0.5;
      Wp = vn3(cx / (la0 * 0.5) + P.oz, cy / (la0 * 0.5), (cz / la0) * 3 + P.oy, seed + 3) - 0.5;
      for (let o2 = 0, l = lb0, a = 0.4; o2 < nb; o2++, l *= 0.5, a = o2 === 1 ? 0.62 : a * 0.62) {
        const wq = clamp01(l / minL - 1), n0 = vn3(cx / (l * 2.5) + P.ox + o2 * 31, cy / (l * 2.5), cz / l + P.oz, seed + 10 + o2);
        const n = o2 < 1 ? n0 - 0.5 : Math.abs(2 * n0 - 1) - 0.3; // (round domes with creases between: the tops' cauliflower; 0.3 its mean)
        Bl += wq * a * n; Hv += wq * n * Math.min(0.22 * l, cap);
      }
      A0 *= g0; A1 *= g0; Wp *= g0; Bl *= g0; Hv *= g0;
    }
    if (g1 > 0.001) {
      // (turned back about the vortex's middle by how far its rings at that radius have turned in this phase's age)
      const v = vb.v, th = -v.om0 * Math.exp(-vr * vr) * P.a, c = Math.cos(th), s = Math.sin(th);
      const qx = (vdx * c - vdy * s) * v.w * R * 1.5, qy = (vdx * s + vdy * c) * v.w * R, rr = Math.hypot(qx, qy);
      let b1 = 0, h1 = 0;
      for (let o2 = 0, l = lb0, a = 0.4; o2 < nb; o2++, l *= 0.5, a = o2 === 1 ? 0.62 : a * 0.62) {
        const wq = clamp01(l / minL - 1), n0 = vn3(rr / l + P.oy + o2 * 31, qx / (l * 2.5), qy / (l * 2.5) + P.ox, seed + 20 + o2);
        const n = o2 < 1 ? n0 - 0.5 : Math.abs(2 * n0 - 1) - 0.3;
        b1 += wq * a * n; h1 += wq * n * Math.min(0.22 * l, cap);
      }
      Bl += g1 * b1; Hv += g1 * h1;
      A0 += g1 * (vn3(rr / la0 + P.ox, qx / (la0 * 2), qy / (la0 * 2) + P.oz, seed + 5) - 0.5);
      A1 += g1 * (vn3(rr / la1 + P.oy, qx / (la1 * 2), qy / (la1 * 2) - P.ox, seed + 6) - 0.5);
      Wp += g1 * (vn3(rr / (la0 * 0.5) + P.oz, qx / la0, qy / la0 + P.oy, seed + 7) - 0.5);
    }
    amp0 += P.w * A0 * gn; amp1 += P.w * A1 * gn; warp += P.w * Wp * gn; bill += P.w * Bl * gn; hv += P.w * Hv * gn;
  }
  const nr = FR.nrm, wk = 1 + 1.5 * wall, L = GF.look; // (the storm's wall churned most: towering, cauliflower tops)
  chi += warp * nr * 3000 * kx;
  A[o] = chi; A[o + 1] = clamp01(0.5 + amp0 * nr * 2.4); A[o + 2] = clamp01(0.5 + amp1 * nr * 2.6);
  A[o + 3] = bill * nr * 1.6 * L.billK * wk;
  // (the storm's relief for its light: a raised wall round a sunken eye, drawn taller than life from afar (relX) but
  // never deeper than a few hundredths of its width (a small storm a shallow bowl, not a pit), its profiles broader than
  // its paint's and let go while the storm spans few grid cells, so its shading never shows them)
  let hvV = 0;
  if (near >= 0) {
    const v = FR.vs[near].v, r = Math.sqrt(nr2), res = smooth(1.5, 4, (0.55 * v.w * R) / (kmPx * gp));
    // (a great storm's wall stands round its own eye, nearer its middle: greatstorm.js's radii)
    const rw = v.great ? v.great.wall : 0.6, x = (r - rw) / (rw * 0.5), ek = v.great ? 1 / (v.great.eye * v.great.eye) : 8;
    if (res > 0) hvV = Math.min(FR.relX * k, 0.006 * v.w * R) * res * (12 * v.wallK * Math.exp(-x * x) - 15 * v.eyeK * Math.exp(-r * r * ek) + 5 * (1 - v.eyeK) * Math.exp(-r * r * 2.2));
  }
  A[o + 4] = hv * nr * L.billK * wk + hvV;
  A[o + 5] = palAt(GF, chi, 9);
  A[o + 6] = kh; A[o + 7] = vm; A[o + 8] = near + 1; A[o + 9] = ndx; A[o + 10] = ndy;
  A[o + 11] = eye; A[o + 12] = wall; A[o + 13] = arm; A[o + 14] = dome; A[o + 15] = core; A[o + 16] = kmPx;
  A[o + 17] = GF.cr[i0] + (GF.cr[i0 + 1] - GF.cr[i0]) * fl; A[o + 18] = lat;
  if (L.zonalK < 1) { LL[0] = lat; LL[1] = lon; bakeAt(GF, LL, A, o + 19); } else A[o + 19] = A[o + 20] = A[o + 21] = 0;
}
const VX = new Float64Array(5), ND = new Float64Array(2), LL = new Float64Array(2);
/**
 * A vortex's eye, wall, arms, dome and core at (dx, dy) = (D[i], D[i + 1]) from its middle (its widths), into out[0..4]:
 * sharp edges, worked out per pixel.
 */
function vortexAt(F, D, i0, out) {
  const v = F.v, dx = D[i0], dy = D[i0 + 1], r2 = dx * dx + dy * dy;
  if (r2 > 5.29) { out[0] = out[1] = out[2] = out[3] = out[4] = 0; return; } // (past 2.3 of its widths: none of them)
  if (v.great) { greatFace(v, dx, dy, Math.sqrt(r2), out); return; }
  const r = Math.sqrt(r2), x = (r - 0.55) / 0.22;
  out[0] = v.eyeK * smooth(0.42, 0.06, r);
  out[1] = v.wallK * nexp(x * x);
  // (log-spiral arms turning with the core as one: a rotation, exact at any time, never wound tighter: cos(2(θ − spin)
  // + 3.4 ln(r + 0.08)), the double angle from dx and dy, the spiral's turn by radius from a table)
  if (r > 0.2) {
    const c2 = (dx * dx - dy * dy) / r2, s2 = (2 * dx * dy) / r2, ca = c2 * F.c2 + s2 * F.s2, sa = s2 * F.c2 - c2 * F.s2;
    const fr = (r - 0.2) * SPI, i = fr | 0, w = fr - i, cp = SPC[i] + (SPC[i + 1] - SPC[i]) * w, sp = (SPS[i] + (SPS[i + 1] - SPS[i]) * w) * v.sgn;
    out[2] = v.armK * (0.5 + 0.5 * (ca * cp - sa * sp)) * smooth(0.2, 0.5, r) * smooth(2.3, 1.1, r);
  } else out[2] = 0;
  out[3] = (1 - v.eyeK) * nexp(r2 * 2.2);
  out[4] = smooth(1.3, 0.8, r);
}
/**
 * A great storm's face (greatstorm.js) at (dx, dy) of its widths, r from its middle, into out[0..4]: the eye (dark: you see
 * down into it), the wall (pale: its eyewall, and the crests of its spiral bands, sharp), the arms (the bands' broad swell),
 * no dome, its core. A standing pattern: the bands don't turn, the clouds stream through them (the two phases turn).
 */
function greatFace(v, dx, dy, r, out) {
  const G = v.great, rw = G.wall, x = (r - rw) / (0.3 * rw), band = bandsAt(G, dx, dy, r), b2 = band * band;
  const win = smooth(rw * 0.9, rw * 1.9, r) * smooth(2.3, 1.0, r);
  out[0] = v.eyeK * smooth(G.eye * 1.15, G.eye * 0.6, r);
  out[1] = Math.max(Math.exp(-x * x), 0.75 * b2 * b2 * win);
  out[2] = band * win;
  out[3] = 0;
  out[4] = smooth(1.3, 0.8, r);
}
/** The spiral arms' turn by radius, cos and sin of 3.4 ln(r + 0.08), from r 0.2 to 2.3 of a vortex's widths. */
const SPN = 512, SPI = SPN / 2.1, SPC = Float64Array.from({ length: SPN + 2 }, (_, i) => Math.cos(3.4 * Math.log(0.2 + i / SPI + 0.08))), SPS = Float64Array.from({ length: SPN + 2 }, (_, i) => Math.sin(3.4 * Math.log(0.2 + i / SPI + 0.08)));
/** The colors by streamline at chi: slot q of the row (0-2 mean, 3-5 lightest fifth, 6-8 darkest, 9 glow). */
function palAt(GF, chi, q) {
  let u = (chi - GF.chi0) * GF.iSpan;
  u = u < 0 ? 0 : u > NI - 1.001 ? NI - 1.001 : u;
  const i = u | 0, P = GF.pal, o = i * 10 + q;
  return P[o] + (P[o + 10] - P[o]) * (u - i);
}
/** The look's painting at (lat, lon) = (Q[0], Q[1]), smoothly between its texels, into out[o..o+2]. */
function bakeAt(GF, Q, out, o) {
  const TW = GF.TW, TH = GF.TH, D = GF.tex.data, lat = Q[0], lon = Q[1];
  let fu = (lon / TAU) * TW; fu %= TW; if (fu < 0) fu += TW;
  const fv = Math.max(0, Math.min(TH - 1.001, (lat / Math.PI + 0.5) * (TH - 1)));
  const ia = fu | 0, ja = fv | 0, ib = (ia + 1) % TW, jb = ja + 1, wu = fu - ia, wv = fv - ja;
  const p00 = (ja * TW + ia) * 3, p10 = (ja * TW + ib) * 3, p01 = (jb * TW + ia) * 3, p11 = (jb * TW + ib) * 3;
  for (let c = 0; c < 3; c++) out[o + c] = (D[p00 + c] * (1 - wu) + D[p10 + c] * wu) * (1 - wv) + (D[p01 + c] * (1 - wu) + D[p11 + c] * wu) * wv;
}

/**
 * How strongly a streak of size l (km of chi) shows where chi changes fw a pixel: none under 2 pixels across (it would
 * shimmer as the view turns), all of it from 4 to 16, gone by 32 (the coarser are the bands' own colors): four sizes
 * of the ladder at most.
 */
export const streakWeight = (l, fw) => clamp01(l / (fw * 2) - 1) * clamp01(2 - l / (fw * 16));
/** Each size of the streaks' ladder its own stretch of the noise's table, for a giant's seed. */
const STO = new Map(), HALF = Float64Array.from({ length: 24 }, (_, q) => 2 ** -q);
const stretches = (seed) => { let o = STO.get(seed); if (!o) { o = Int32Array.from({ length: 24 }, (_, q) => Math.imul(seed + 20 + q, 1031)); STO.set(seed, o); } return o; };
/**
 * The streaks at a point: a 1D noise across the streamlines (chi), its sizes from a fixed ladder (6,000 km halving)
 * drawn while a stripe is at least 2 pixels across and up to about 32 (fw: how much chi changes a pixel there), each
 * as long along the flow as a0 (the coarse) and a1 (the fine) let it be. Into S: [the streak (about -1..1), its
 * height as seen (km), how fast that changes with chi (for its little ridges' light)].
 */
export function streakAt(GF, chi, fw, a0, a1, S) {
  SI[0] = chi; SI[1] = a0; SI[2] = a1; SI[VF] = fw;
  return streaksIn(GF, SI, S);
}
const SI = new Float64Array(VN);
/** streakAt from a pixel's working values: chi, a0, a1 in V[0..2], fw in V[VF]. */
function streaksIn(GF, V, S) {
  const chi = V[0], a0 = V[1], a1 = V[2], fw = V[VF];
  const k = GF.kh, sk = GF.look.streakK, base = 6000 * k, ST = GF.st, i2 = 1 / (fw * 2), i16 = 1 / (fw * 16);
  let st = 0, w2 = 0, sh = 0, dh = 0;
  const ratio = base / (fw * 32), q0 = ratio < 1 ? 0 : ratio >= 2147483647 ? 30 : 31 - Math.clz32(ratio | 0); // (the whole part of its log2)
  for (let q = q0, l = base * HALF[q0 < 24 ? q0 : 23]; q < q0 + 5 && q < 24; q++, l *= 0.5) {
    const a = l * i2 - 1, b = 2 - l * i16, wq = (a < 0 ? 0 : a > 1 ? 1 : a) * (b < 0 ? 0 : b > 1 ? 1 : b);
    if (wq <= 0) { if (a < 0) break; continue; }
    // (the 1D value noise and its slope)
    const x = chi / l, xi = Math.floor(x), fu = x - xi, i = (xi + ST[q]) & 4095;
    // (the finer streaks ridged, 0.15 their mean: thin bright hairs with darker lanes between, the coarser rounded)
    const ha = NT[i], hb = NT[i + 1], n0 = ha + (hb - ha) * fu * fu * (3 - 2 * fu) - 0.5, d0 = (hb - ha) * 6 * fu * (1 - fu), rg = l < 900 * k, n = rg ? 0.15 - (n0 < 0 ? -n0 : n0) : n0, dn = rg ? (n0 < 0 ? d0 : -d0) : d0;
    const v = wq * (rg ? a0 * 0.35 + a1 * 0.65 : a0 * 0.5); // (coarse streaks run the length of a band, softly: the bands' own; fine ones shorter)
    st += v * n; sh += v * n * l; dh += v * dn; w2 += wq * wq;
  }
  if (w2 > 0) { const iw = 1 / Math.sqrt(w2); S[0] = st * iw * 3.2 * sk; S[1] = sh * iw * 0.12 * sk; S[2] = dh * iw * 0.12 * sk; } else { S[0] = 0; S[1] = 0; S[2] = 0; }
  return S;
}

const SX = new Float64Array(3);
/**
 * The color at a point before it's lit, from the field's values there (V, as a grid point keeps them, its vortex's
 * eye, wall, arms, dome and core already sharp; past them its streaks' fw, km of chi a pixel, its pixels' km and its
 * direction): into out [r, g, b, glow, the streak's ridge (how fast its height changes along chi), sK].
 * The band's own colors where its air came from, lighter or darker as its streaks and billows are; the storm's paint
 * turning with it; the wall pale, the eye dark; the poles as painted, turned as one.
 */
export function compose(GF, FR, V, out) {
  const L = GF.look, chi = V[0], bill = V[3], kh = V[6], vm = V[7], eye = V[11], wall = V[12], arm = V[13], core = V[15];
  const FP = V[VP], bx = V[VB], by = V[VB + 1], bz = V[VB + 2];
  streaksIn(GF, V, SX);
  const sK = (0.35 + 0.65 * smooth(4, 60, FP)) * (1 - 0.5 * wall), st = SX[0] * sK; // (close in the billows take over from the streaks)
  // the band's colors where its air came from: lighter on its streaks' crests and its billows' tops, darker between
  let u = (chi - GF.chi0) * GF.iSpan;
  u = u < 0 ? 0 : u > NI - 1.001 ? NI - 1.001 : u;
  const i = u | 0, f = u - i, P = GF.pal, o = i * 10;
  const near = 1 - smooth(5, 80, FP), s = 0.6 * st + (0.18 + 0.3 * near) * bill + 0.14 * (arm - 0.5) * vm;
  // (the way from the darkest fifth to the lightest, half of it either side of the mean: lighter and darker alike, so
  // however strongly the streaks and billows show, the band's mean color stays its own)
  const m = s * 2.2 > 1 ? 0.5 : s * 2.2 < -1 ? -0.5 : s * 1.1, gk = 1 + 0.45 * s, a = o, f1 = 1 - f;
  let r = P[a] * f1 + P[a + 10] * f, g = P[a + 1] * f1 + P[a + 11] * f, b = P[a + 2] * f1 + P[a + 12] * f;
  r += m * (P[a + 3] * f1 + P[a + 13] * f - P[a + 6] * f1 - P[a + 16] * f);
  g += m * (P[a + 4] * f1 + P[a + 14] * f - P[a + 7] * f1 - P[a + 17] * f);
  b += m * (P[a + 5] * f1 + P[a + 15] * f - P[a + 8] * f1 - P[a + 18] * f);
  if (L.zonalK < 1) { const z = 1 - L.zonalK; r += (V[19] - r) * z; g += (V[20] - g) * z; b += (V[21] - b) * z; }
  // in a storm painted on the look, its paint where it was painted, turned with the storm
  if (core > 0 && L.stormPaint === 'bake' && V[8] > 0) {
    const F = FR.vs[V[8] - 1], v = F.v;
    if (v.main) {
      const dx = V[9] * F.cs - V[10] * F.sn, dy = V[9] * F.sn + V[10] * F.cs, la = v.lat + dy * v.w;
      LL[0] = la; LL[1] = v.lon0 + (dx * 1.5 * v.w) / Math.max(0.1, Math.cos(la));
      bakeAt(GF, LL, BK, 0);
      r += (BK[0] - r) * core; g += (BK[1] - g) * core; b += (BK[2] - b) * core;
    }
  }
  // over the poles, the look's painting, turned as one by the polar jets
  const az = bz < 0 ? -bz : bz;
  if (az > GF.sPol0) {
    const pk = smooth(GF.sPol0, GF.sPol1, az);
    LL[0] = Math.asin(bz > 1 ? 1 : bz < -1 ? -1 : bz); LL[1] = Math.atan2(by, bx) - (bz > 0 ? FR.polN : FR.polS);
    bakeAt(GF, LL, BK, 0);
    r += (BK[0] - r) * pk; g += (BK[1] - g) * pk; b += (BK[2] - b) * pk;
  }
  r *= gk; g *= gk; b *= gk;
  // the storm's wall and the edge curls pale, the eye and the deepest lanes dark
  const E = GF.edge, Tr = GF.trough;
  // (a great storm's eyewall and band crests paler still, the lanes between its bands and the moat round its wall darker: greatstorm.js)
  const gg = V[8] > 0 && FR.vs[V[8] - 1].v.great ? 1 : 0;
  const pale = clamp01((bill - 0.35) * 1.2) * 0.15 + wall * 0.22 * (0.6 + 0.4 * clamp01(0.5 + st)) + kh * 0.2 * clamp01(st * 2) + 0.3 * gg * wall;
  r += (E[0] - r) * pale; g += (E[1] - g) * pale; b += (E[2] - b) * pale;
  const dark = eye * 0.55 + clamp01(-st - 0.5) * 0.15 + gg * 0.22 * clamp01(core - arm * 1.6 - wall) * (1 - eye);
  r += (Tr[0] * 0.6 - r) * dark; g += (Tr[1] * 0.6 - g) * dark; b += (Tr[2] * 0.6 - b) * dark;
  out[0] = r; out[1] = g; out[2] = b; out[3] = V[5]; out[4] = SX[2] * sK; out[5] = sK;
  return out;
}
const BK = new Float64Array(3);

// ───────── the light ─────────
/** How lit the face is by the star at a height (lam, its sine) before the limb: a soft shoulder at the terminator. */
export const faceLit = (lam) => smooth(-0.08, 0.55, lam) * (0.25 + 0.75 * (lam > 0 ? lam : 0)) * 1.15;
/**
 * A color on the face, lit: c [r, g, b] unlit, the star's height there (lam), how square on it's seen (mu), the
 * relief's own light (rel, 1 for flat), the look's knobs (L: exposure, rim) and its limb's own burn (limb: [r, g, b]
 * or null, Mavis 1102's). The terminator with a soft shoulder, the limb darkened, a little warmth where the light
 * grazes, a tone shoulder over 170 (so nothing clips), the thin haze at the limb. Into out[0..2].
 */
export function faceShade(c0, c1, c2, lam, mu, rel, L, limb, out) {
  SH[0] = c0; SH[1] = c1; SH[2] = c2; SH[3] = lam; SH[4] = mu; SH[5] = rel;
  shadeIn(SH, L, limb, SO);
  out[0] = SO[0]; out[1] = SO[1]; out[2] = SO[2];
  return SO[4];
}
const SH = new Float64Array(6), SO = new Float64Array(5);
/** faceShade from an array, I [r, g, b, lam, mu, rel]: the lit color into out[0..2], the light into out[4]. */
function shadeIn(I, L, limb, out) {
  const c0 = I[0], c1 = I[1], c2 = I[2], lam = I[3], mu = I[4], rel = I[5];
  const base = faceLit(lam), lim = 0.45 + 0.55 * Math.sqrt(mu > 0 ? mu : 0);
  const k = (0.02 + base * rel) * lim * L.exposure, wz = (lam - 0.06) / 0.12, warm = wz * wz < 9 ? nexp(wz * wz) * 0.35 : 0;
  let r = c0 * k * (1 + warm * 0.25), g = c1 * k * (1 - warm * 0.05), b = c2 * k * (1 - warm * 0.25);
  if (r > 170) r = 170 + 85 * (1 - nexp((r - 170) / 85));
  if (g > 170) g = 170 + 85 * (1 - nexp((g - 170) / 85));
  if (b > 170) b = 170 + 85 * (1 - nexp((b - 170) / 85));
  if (limb) {
    const x = mu < 1 ? 1 - mu : 0, lw = x * Math.sqrt(Math.sqrt(x)) * 0.85 * clamp01(lam * 1.3 + 0.45);
    r += (limb[0] - r) * lw; g += (limb[1] - g) * lw; b += (limb[2] - b) * lw;
  }
  // (the haze over the tops seen edge on: thin, at the limb)
  const rw = (1 - nexp(0.035 / (mu > 0.01 ? mu : 0.01))) * smooth(-0.15, 0.3, lam) * 0.9, rm = L.rim;
  r += (rm[0] - r) * rw; g += (rm[1] - g) * rw; b += (rm[2] - b) * rw;
  out[0] = r; out[1] = g; out[2] = b; out[4] = k;
}

const CA = new Float64Array(VN), CO = new Float64Array(6);
/**
 * The color before it's lit at a body-fixed direction, pixels kmPx km across there, its streaks fw km of chi a pixel
 * (as the face works it out on a grid point there): for the air's paint, its decks the face's own clouds. Into out
 * [r, g, b, glow]. card: giant-storm.js stormCard for the card's storms (the system map's face), null for the processor's.
 */
export function unlitAt(GF, FR, bx, by, bz, kmPx, fw, out, card = null) {
  if (card && FR.card) FR = FR.card; // (the card's storms: their lives, storm-life.js)
  cornerAt(GF, FR, bx, by, bz, kmPx, CA, 0);
  if (CA[8] > 0) { vortexAt(FR.vs[CA[8] - 1], CA, 9, VX); CA[11] = VX[0]; CA[12] = VX[1]; CA[13] = VX[2]; CA[14] = VX[3]; CA[15] = VX[4]; }
  if (card) card.corner(GF, FR, CA, bx, by, bz, kmPx); // (the card's storms, giant-storm.js stormCard: the system map's face)
  CA[VF] = fw; CA[VP] = kmPx; CA[VB] = bx; CA[VB + 1] = by; CA[VB + 2] = bz;
  compose(GF, FR, CA, CO);
  if (card) card.color(GF, FR, CA, CO, kmPx);
  out[0] = CO[0]; out[1] = CO[1]; out[2] = CO[2]; out[3] = CO[3];
  return out;
}

// ───────── the face ─────────
export const TAPS = [1, 2, 3, 5, 8, 12];
/**
 * A giant's face for a frame: its grid (begin: the field at each grid point over the disc, then the relief's light
 * and its shadows on the grid), then each pixel (pixel: its values from the four grid points round it, its streaks,
 * its storms' sharp edges and its light). Its buffers are kept from frame to frame; no allocation a pixel.
 */
export class GiantFace {
  /** The last pixel's streaks: how much chi changed a pixel there (km). */
  get fw() { return this.C[6]; }
  constructor() { this.cap = 0; this.V = new Float64Array(VN); this.C = new Float64Array(8); this.I = new Float64Array(6); this.S = new Float64Array(3); this.bc = new Float32Array(0); this.bs = new Int32Array(0); }
  /**
   * The grid for the frame. P: { GF, FR, w, h, focal, scale, f, r, u (the camera's axes), ox, oy, oz (the eye from the
   * world's middle), ocf, ocr, ocu, c2, R, T0, T1, T2 (the world's axes, turned), Ld (toward the star), x0, y0, x1, y1
   * (the disc's box), limb (its limb's burn or null), storms (lightning cells), glowC }.
   */
  begin(P) {
    this.P = P;
    const { GF, FR, w, h, focal, scale, f, r, u, ox, oy, oz, ocf, ocr, ocu, c2, R, T0, T1, T2, Ld } = P;
    // (a ball under 200 pixels across has its grid every 8: its detail no finer than that shows anyway)
    // (P.ref: the grid a point every pixel of the picture instead, as the card draws it, for the parity checks: gp still the
    // octaves' and the relief's reach, so the same face comes out, only worked out at every pixel; no 2x2 blocks either)
    const dist2 = ox * ox + oy * oy + oz * oz, gp = dist2 > R * R && (2 * focal * R) / scale / Math.sqrt(dist2 - R * R) < 200 ? 2 * G : G, gg = P.ref ? 1 : gp;
    const cell = gg * scale, f1 = focal / scale, gi0 = Math.max(0, Math.floor(P.x0 / cell)), gj0 = Math.max(0, Math.floor(P.y0 / cell));
    const gi1 = Math.ceil((P.x1 + 1) / cell), gj1 = Math.ceil((P.y1 + 1) / cell), gx = gi1 - gi0 + 1, gy = gj1 - gj0 + 1, n = gx * gy;
    Object.assign(this, { cell, gp, rs: gp / gg, iC: 1 / cell, gi0, gj0, gx, gy });
    if (this.cap < n) { this.cap = n; this.A = new Float64Array(n * NG); this.CHI = new Float64Array(n); this.REL = new Float32Array(n); this.HV = new Float32Array(n); this.LAM = new Float32Array(n); this.KM = new Float32Array(n); this.OK = new Uint8Array(n); }
    const A = this.A, OK = this.OK;
    let hits = 0;
    for (let j = 0; j < gy; j++) {
      const dy = -((gj0 + j) * cell + 0.5 - h / 2) / focal;
      for (let i = 0; i < gx; i++) {
        const k = j * gx + i, dx = ((gi0 + i) * cell + 0.5 - w / 2) / focal, a = 1 + dx * dx + dy * dy, bq = ocf + ocr * dx + ocu * dy, disc = bq * bq - a * c2;
        // (a point off the ball takes the nearest point of its limb, so the grid runs on smoothly over the edge)
        const t = disc >= 0 ? (-bq - Math.sqrt(disc)) / a : -bq / a;
        OK[k] = 0;
        if (t <= 0) continue;
        if (disc >= 0) hits++;
        const d0 = f[0] + r[0] * dx + u[0] * dy, d1 = f[1] + r[1] * dx + u[1] * dy, d2 = f[2] + r[2] * dx + u[2] * dy;
        const px = ox + d0 * t, py = oy + d1 * t, pz = oz + d2 * t, pl = Math.sqrt(px * px + py * py + pz * pz), nx = px / pl, ny = py / pl, nz = pz / pl;
        if (disc < 0 && pl > R + (2 * cell * t * Math.sqrt(a)) / focal) continue; // (off the ball by more than two cells: its rings' or its halo's, no face)
        const mu = Math.max(0.05, -(nx * d0 + ny * d1 + nz * d2) / Math.sqrt(a)), kmPx = (t * Math.sqrt(a)) / f1 / Math.sqrt(mu);
        const bx = nx * T0[0] + ny * T0[1] + nz * T0[2], by = nx * T1[0] + ny * T1[1] + nz * T1[2], bz = nx * T2[0] + ny * T2[1] + nz * T2[2];
        cornerAt(GF, FR, bx, by, bz, kmPx, A, k * NG, gp);
        OK[k] = 1; this.HV[k] = A[k * NG + 4]; this.CHI[k] = A[k * NG]; this.LAM[k] = nx * Ld[0] + ny * Ld[1] + nz * Ld[2]; this.KM[k] = kmPx * gp;
      }
    }
    // spread: at a render scale over 1 with the disc over half the screen, the detail worked out once a 2x2 block
    this.spread = !P.ref && scale > 1.25 && hits * cell * cell > 0.5 * w * h;
    this.relief(P);
    if (this.spread) {
      const nb = Math.ceil(w / 2) + 1;
      if (this.bs.length < nb) { this.bc = new Float32Array(nb * 6); this.bs = new Int32Array(nb); }
      this.bs.fill(-1);
    }
    // (the star's way across the screen, for the streaks' little ridges)
    const s0 = Ld[0] * r[0] + Ld[1] * r[1] + Ld[2] * r[2], s1 = -(Ld[0] * u[0] + Ld[1] * u[1] + Ld[2] * u[2]), sl = Math.hypot(s0, s1) || 1;
    this.sx = s0 / sl; this.sy = s1 / sl;
  }
  /** The relief's light on the grid: its slope toward the star, and the shadows of what stands between it and the star. */
  relief(P) {
    const { gx, gy, HV, LAM, KM, OK, REL, rs } = this, { r, u, Ld } = P;
    const s0 = Ld[0] * r[0] + Ld[1] * r[1] + Ld[2] * r[2], s1 = -(Ld[0] * u[0] + Ld[1] * u[1] + Ld[2] * u[2]), sl = Math.hypot(s0, s1) || 1, sx = s0 / sl, sy = s1 / sl;
    const hvAt = (fi, fj) => {
      if (fi < 0 || fj < 0 || fi > gx - 1.001 || fj > gy - 1.001) return NaN;
      const i0 = fi | 0, j0 = fj | 0, a = fi - i0, c = fj - j0, k = j0 * gx + i0;
      if (!(OK[k] & OK[k + 1] & OK[k + gx] & OK[k + gx + 1])) return NaN;
      return (HV[k] * (1 - a) + HV[k + 1] * a) * (1 - c) + (HV[k + gx] * (1 - a) + HV[k + gx + 1] * a) * c;
    };
    const Em = 2.5, shK = 0.7;
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
      const k = j * gx + i;
      if (!OK[k]) { REL[k] = 1; continue; }
      const lam = LAM[k], h0 = HV[k], kmC = KM[k];
      const ha = hvAt(i + sx * rs, j + sy * rs), hb = hvAt(i - sx * rs, j - sy * rs);
      const slope = ha === ha && hb === hb ? (ha - hb) / (2 * kmC) : ha === ha ? (ha - h0) / kmC : hb === hb ? (h0 - hb) / kmC : 0;
      const tilt = Math.max(-1.2, Math.min(1.2, Em * slope)), s1l = Math.sqrt(Math.max(0, 1 - lam * lam));
      const lamR = lam * Math.cos(tilt) + s1l * Math.sin(tilt);
      let rel = Math.max(0.38, Math.min(1.5, (Math.max(0, lamR) + 0.04) / (Math.max(0, lam) + 0.04)));
      if (lam > 0.01) {
        // (the lee of what stands taller toward the star, the eye's floor under its wall: in shadow)
        const tanE = lam / Math.max(0.05, s1l);
        let occ = 0;
        for (let q = 0; q < 6; q++) {
          const st = TAPS[q], hh = hvAt(i + sx * st * rs, j + sy * st * rs);
          if (hh !== hh) break;
          const over = (hh - h0) * Em * 0.5 - st * kmC * tanE;
          if (over > 0) { const oc = over / (st * kmC * tanE * 0.6 + 1e-6); if (oc > occ) occ = oc > 1 ? 1 : oc; }
        }
        rel *= 1 - shK * occ;
      }
      REL[k] = rel;
    }
  }
  /**
   * A pixel of the face: (x, y), and IN [its body-fixed direction (bx, by, bz), how square on it's seen (mu), the star's
   * height there (lam), pixels FP km across]. Its color lit, into out[0..2]; its glow (0..1) into out[3]; the light it
   * got into out[4]. Before it's lit, its color is kept in this.C (r, g, b, glow); the streaks' fw in this.C[6] (this.fw).
   */
  pixel(x, y, IN, out) {
    const P = this.P, GF = P.GF, C = this.C, bx = IN[0], by = IN[1], bz = IN[2], mu = IN[3], lam = IN[4], FP = IN[5];
    let relG, relS = 1;
    const spread = this.spread, bk = x >> 1, by2 = y >> 1;
    if (spread && this.bs[bk] === by2) {
      const o = bk * 6; C[0] = this.bc[o]; C[1] = this.bc[o + 1]; C[2] = this.bc[o + 2]; C[3] = this.bc[o + 3]; relG = this.bc[o + 4];
    } else {
      const cell = this.cell, iC = this.iC, gx = this.gx, gy = this.gy, A = this.A, OK = this.OK, V = this.V;
      const fi = (x - this.gi0 * cell) * iC, fj = (y - this.gj0 * cell) * iC;
      let i0 = fi | 0, j0 = fj | 0;
      if (i0 > gx - 2) i0 = gx - 2; if (j0 > gy - 2) j0 = gy - 2;
      const aa = fi - i0, cc = fj - j0, k = j0 * gx + i0;
      let w00 = OK[k] ? (1 - aa) * (1 - cc) : 0, w10 = OK[k + 1] ? aa * (1 - cc) : 0, w01 = OK[k + gx] ? (1 - aa) * cc : 0, w11 = OK[k + gx + 1] ? aa * cc : 0;
      const ws = w00 + w10 + w01 + w11;
      let gxs = 0, gys = 0, fw = FP;
      if (ws <= 1e-9) {
        cornerAt(GF, P.FR, bx, by, bz, FP * P.scale, V, 0, this.gp); relG = 1;
        fw = FP * V[17];
      } else {
        const iw = 1 / ws, all = OK[k] && OK[k + 1] && OK[k + gx] && OK[k + gx + 1]; w00 *= iw; w10 *= iw; w01 *= iw; w11 *= iw;
        const o00 = k * NG, o10 = o00 + NG, o01 = o00 + gx * NG, o11 = o01 + NG;
        for (let q = 0; q < 8; q++) if (q !== 4) V[q] = A[o00 + q] * w00 + A[o10 + q] * w10 + A[o01 + q] * w01 + A[o11 + q] * w11; // (not the height: its light is the grid's)
        V[17] = A[o00 + 17] * w00 + A[o10 + 17] * w10 + A[o01 + 17] * w01 + A[o11 + 17] * w11;
        const vid = A[o00 + 8];
        if (vid > 0 && all && A[o10 + 8] === vid && A[o01 + 8] === vid && A[o11 + 8] === vid) {
          // (one vortex round all four: its place carried, its sharp edges worked out here)
          V[8] = vid; V[9] = A[o00 + 9] * w00 + A[o10 + 9] * w10 + A[o01 + 9] * w01 + A[o11 + 9] * w11; V[10] = A[o00 + 10] * w00 + A[o10 + 10] * w10 + A[o01 + 10] * w01 + A[o11 + 10] * w11;
          vortexAt(P.FR.vs[vid - 1], V, 9, VX);
          V[11] = VX[0]; V[12] = VX[1]; V[13] = VX[2]; V[14] = VX[3]; V[15] = VX[4];
        } else {
          V[8] = 0;
          for (let q = 11; q < 16; q++) V[q] = A[o00 + q] * w00 + A[o10 + q] * w10 + A[o01 + q] * w01 + A[o11 + q] * w11;
        }
        if (GF.look.zonalK < 1) for (let q = 19; q < 22; q++) V[q] = A[o00 + q] * w00 + A[o10 + q] * w10 + A[o01 + q] * w01 + A[o11 + q] * w11;
        const REL = this.REL;
        relG = REL[k] * w00 + REL[k + 1] * w10 + REL[k + gx] * w01 + REL[k + gx + 1] * w11;
        // the streamlines' label through the sixteen grid points round it (a cubic, so a streak runs on smoothly from
        // cell to cell, no kink where it crosses a grid line), and how fast it changes across the screen: how fine a
        // streak it can hold
        CU[3] = aa; CU[4] = cc;
        if (all && this.cubic(i0, j0)) {
          V[0] = CU[0]; gxs = CU[1] * iC; gys = CU[2] * iC;
          fw = Math.max(gxs < 0 ? -gxs : gxs, gys < 0 ? -gys : gys);
        } else if (all) {
          const ca = A[o00], cb = A[o10], cc2 = A[o01], cd = A[o11];
          gxs = (cb - ca + (cd - cc2)) * 0.5 * iC; gys = (cc2 - ca + (cd - cb)) * 0.5 * iC;
          fw = Math.max(gxs < 0 ? -gxs : gxs, gys < 0 ? -gys : gys);
        } else fw = FP * V[17];
      }
      const sp = spread ? 2 : 1;
      fw *= sp;
      if (fw < FP * sp * 0.25) fw = FP * sp * 0.25;
      C[6] = fw;
      V[VF] = fw; V[VP] = FP * sp; V[VB] = bx; V[VB + 1] = by; V[VB + 2] = bz;
      compose(GF, P.FR, V, C);
      // (the streaks' little ridges, lit from their own slope toward the star)
      const slope = (C[4] * (gxs * this.sx + gys * this.sy)) / FP, ti = slope * 2.5, tilt = ti > 1 ? 1 : ti < -1 ? -1 : ti;
      const s1 = lam < 1 && lam > -1 ? Math.sqrt(1 - lam * lam) : 0, t2 = tilt * tilt, lamR = lam * (1 - t2 * (0.5 - t2 / 24)) + s1 * tilt * (1 - t2 / 6);
      relS = ((lamR > 0 ? lamR : 0) + 0.04) / ((lam > 0 ? lam : 0) + 0.04); relS = relS < 0.5 ? 0.5 : relS > 1.6 ? 1.6 : relS;
      relG *= relS;
      if (spread) { const o = bk * 6; this.bs[bk] = by2; this.bc[o] = C[0]; this.bc[o + 1] = C[1]; this.bc[o + 2] = C[2]; this.bc[o + 3] = C[3]; this.bc[o + 4] = relG; }
    }
    const I = this.I;
    I[0] = C[0]; I[1] = C[1]; I[2] = C[2]; I[3] = lam; I[4] = mu; I[5] = relG;
    shadeIn(I, GF.look, P.limb, out);
    out[3] = C[3];
    return out;
  }
  /**
   * chi between grid points i0..i0+1, j0..j0+1 at (aa, cc) = (CU[3], CU[4]), by a Catmull-Rom cubic through the
   * sixteen round it, and its slopes along x and y (a grid cell's worth): into CU[0..2]. False where one of the sixteen
   * isn't on the ball's grid.
   */
  cubic(i0, j0) {
    const aa = CU[3], cc = CU[4];
    const gx = this.gx, gy = this.gy, X = this.CHI, OK = this.OK;
    const ia = i0 > 0 ? i0 - 1 : 0, id = i0 + 2 < gx ? i0 + 2 : gx - 1, ja = j0 > 0 ? j0 - 1 : 0, jd = j0 + 2 < gy ? j0 + 2 : gy - 1;
    const I = CI, J = CJ;
    I[0] = ia; I[1] = i0; I[2] = i0 + 1; I[3] = id; J[0] = ja; J[1] = j0; J[2] = j0 + 1; J[3] = jd;
    for (let q = 0; q < 4; q++) if (!OK[J[q] * gx + I[0]] || !OK[J[q] * gx + I[3]] || !OK[J[0] * gx + I[q]] || !OK[J[3] * gx + I[q]]) return false;
    const t = aa, t2 = t * t, t3 = t2 * t, s = cc, s2 = s * s, s3 = s2 * s;
    const wx0 = (-t3 + 2 * t2 - t) / 2, wx1 = (3 * t3 - 5 * t2 + 2) / 2, wx2 = (-3 * t3 + 4 * t2 + t) / 2, wx3 = (t3 - t2) / 2;
    const dx0 = (-3 * t2 + 4 * t - 1) / 2, dx1 = (9 * t2 - 10 * t) / 2, dx2 = (-9 * t2 + 8 * t + 1) / 2, dx3 = (3 * t2 - 2 * t) / 2;
    const wy0 = (-s3 + 2 * s2 - s) / 2, wy1 = (3 * s3 - 5 * s2 + 2) / 2, wy2 = (-3 * s3 + 4 * s2 + s) / 2, wy3 = (s3 - s2) / 2;
    const dy0 = (-3 * s2 + 4 * s - 1) / 2, dy1 = (9 * s2 - 10 * s) / 2, dy2 = (-9 * s2 + 8 * s + 1) / 2, dy3 = (3 * s2 - 2 * s) / 2;
    let v = 0, vx = 0, vy = 0;
    for (let q = 0; q < 4; q++) {
      const row = J[q] * gx, c0 = X[row + I[0]], c1 = X[row + I[1]], c2 = X[row + I[2]], c3 = X[row + I[3]];
      const h = c0 * wx0 + c1 * wx1 + c2 * wx2 + c3 * wx3, hd = c0 * dx0 + c1 * dx1 + c2 * dx2 + c3 * dx3;
      const wy = q === 0 ? wy0 : q === 1 ? wy1 : q === 2 ? wy2 : wy3, dy = q === 0 ? dy0 : q === 1 ? dy1 : q === 2 ? dy2 : dy3;
      v += h * wy; vx += hd * wy; vy += h * dy;
    }
    CU[0] = v; CU[1] = vx; CU[2] = vy;
    return true;
  }
}
const CU = new Float64Array(5), CI = new Int32Array(4), CJ = new Int32Array(4);
