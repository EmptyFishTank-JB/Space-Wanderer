// The giants' storms as lives (2027-01-02, the owner: "let's give the storms lifecycles like real gas giants. Mavis though, I want it to generally look like the painting ...
// Can we have the planet basically return to its custom look with storms coming and going over time? Is there a way to have the gas giants naturally form the storms or
// would it be a sort of rng that one appears?"; docs/storm-life/README.md).
//
// Where and how often storms form follows the atmosphere's physics, and chance only picks among what the physics allows:
// - The band shear. The jets' velocity gradient with latitude gives the shear vorticity -du/dy; where it turns the anticyclonic way (against the planet's spin: du/dy > 0
//   in the north, < 0 in the south) anticyclones form and live (Jupiter's white ovals in its zones' flanks); where it turns the cyclonic way, cyclones (the brown barges
//   and folded regions of its belts). Near the equator (no Coriolis turn) no vortex forms.
// - The moist convection of the water deck (the same convection that makes the lightning, atmosphere.js, lightning3d.js): strongest in the cyclonic belts and toward the
//   poles (Juno: most lightning north of 40 degrees); its outbreaks are the storms' births (a bright white plume, a lightning hotspot), and many never become more.
// - The giant's internal heat: it drives the convection (Jupiter, Saturn, Neptune much; Uranus almost none), so it scales every birth rate.
//
// Each storm's life is a closed form of its birth: born as a convective outbreak (bright puffs, lightning), growing to its size, drifting with its latitude's band
// speed, decaying (shrinking, its color fading into the band), gone. Two vortices of one sign at one latitude that drift together merge into one bigger storm (as
// Jupiter's three white ovals did into Oval BA, 1998-2000). Everything is a pure function of mission time mt, worked out without stepping from any start:
// - Time is cut into epochs per tier (small storms 1 game day, medium 6, the ice giants' dark spots 20); each (tier, latitude cell, epoch) has a seed whose Poisson
//   draw, at the rate the physics gives that cell, decides its births; each birth's place, size, life and drift follow from its seed.
// - Mergers are settled locally: a pair merges when each is the other's earliest meeting (a closed-form time: the gap in longitude closing at their drift difference,
//   at latitudes within reach of each other), so whether a storm merged depends only on storms born within a few lifetimes of it: the same moment gives the same
//   storms in every save, after any jump of the clock, on the map, in flight, in the lightning and in the storm finder.
// - The weather's own storm (atmosphere.js W.storm) is permanent where a look paints it (Mavis 1102's white spot, Jupiter's Great Red Spot, Saturn's polar storm,
//   the ice giant's dark spot); where it is `life: 'cycle'` (Neptune's Great Dark Spot, a generated giant's storm) it lives, dies and forms again elsewhere at its
//   latitude, one cycle after another (mainNow). A great storm (greatstorm.js) is permanent (centuries).
// - A giant with `gws` (Saturn) erupts a great white storm once a cycle (Saturn's ~30 years, one Saturn year, scaled to a game year): a head and a tail of white
//   clouds that spread round the planet at its latitude and fade.
//
// Time scale (real -> game, LIFE_K): lifetimes are a twelfth of the real ones, so a player visiting over weeks sees storms come and go: a small oval (real weeks to
// months) 3-10 game days, a medium one (real months to years) 20-80, an ice giant's dark spot (real 2-6 years) 60-200, an outbreak (real days to weeks) 1.5-4; the
// great white storm's cycle (real ~30 years) a game year of 365 days, its life (real ~6-8 months) about 24 days. Drift: the band's speed there, twice life (DRIFT_K),
// as a planet of R_REF would turn it (the same angle for any radius, so the model is a function of the weather alone).
//
// Pure; cached by weather (and by a chunk of mission time for the births and mergers worked out).
import { hash, strHash } from '../render/gfx.js';
import { polarK } from './lightning3d.js';

const TAU = Math.PI * 2, DAY = 86400, DEG = Math.PI / 180;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrap = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);
const wrap0 = (a) => ((a % TAU) + TAU) % TAU;

/** Real lifetimes to game ones. */
export const LIFE_K = 1 / 12;
/** The drift: a storm's band speed, this many times life. */
export const DRIFT_K = 2;
/** m: the radius the drift's angle is worked out for. */
export const R_REF = 6e7;
/** The most lifecycle storms a giant shows at once (the card's block holds 16 vortices: these, the weather's storm and the great storm). */
export const LIFE_MAX = 12;
/** The latitude cells: 4 degrees each from 72 S to 72 N, each cut in 8 for where in it a storm forms. */
export const CELLS = 36, CELL_LAT = 4 * DEG, LAT0 = -72 * DEG, SUB = 8;
/** s a chunk of mission time the births and mergers are worked out for at once. */
export const CHUNK_S = DAY / 2;
/** s a merger takes: the smaller storm drawn into the bigger, which grows. */
export const MERGE_S = 0.6 * DAY;
/** The card's kinds (giant-storm.js KIND), by number. */
const K_WHITE = 0, K_RED = 1, K_DARK = 2, K_CYC = 3;

/**
 * The tiers: epoch (s), lifetimes (s, log-uniform between), each kind's births a game day over the whole giant (before its look's rate and its heat) and size
 * (the width, rad: giantflow.js's vortex width), and which storms they are on a gas giant and on an ice giant.
 */
export const TIERS = [
  { id: 'small', E: DAY, life: [3 * DAY, 10 * DAY], gas: { anti: 0.5, cyc: 0.25, out: 0.35 }, ice: { anti: 0.3, cyc: 0, out: 0.2 }, w: [0.026, 0.042] },
  { id: 'medium', E: 6 * DAY, life: [20 * DAY, 80 * DAY], gas: { anti: 0.045, cyc: 0.03, out: 0 }, ice: { anti: 0.02, cyc: 0, out: 0 }, w: [0.045, 0.075] },
  { id: 'long', E: 20 * DAY, life: [60 * DAY, 200 * DAY], gas: { anti: 0, cyc: 0, out: 0 }, ice: { anti: 0.008, cyc: 0, out: 0 }, w: [0.06, 0.1] },
];
/** An outbreak's life (s): a convective plume that never becomes a vortex. */
export const OUTBREAK_LIFE = [1.5 * DAY, 4 * DAY];
/** The great white storm: its cycle on Saturn (s), its head's and its tail's lives, how many tail clouds. */
export const GWS = { period: 365 * DAY, head: 24 * DAY, tail: [14 * DAY, 20 * DAY], n: 5 };

/** The internal heat (0..1.2) of the Sun's giants and the authored ones (Jupiter radiates 1.7x what it gets, Saturn 1.8x, Neptune 2.6x, Uranus ~1.1x). */
const HEAT = { jupiter: 1, saturn: 0.9, uranus: 0.15, neptune: 0.8, mavis: 1, mavis_ice: 0.45 };

const bit = (a, b, c, f) => hash(Math.floor(hash(a, b, c) * 2147483647), f, c ^ 0x5bd1);

/** A weather's settings for its storms' lives: { seed, heat, rate (its look's births against a giant's), ice, gws (null or { period }), mainCycle }. */
const configs = new WeakMap();
export function lifeConfig(W) {
  let C = configs.get(W);
  if (!C) { C = makeConfig(W); configs.set(W, C); }
  return C;
}
function makeConfig(W) {
  const L = W.life || {}, id = W.id || '', gen = id.startsWith('gen:'), ice = !!(W.methane || W.ice || W.referenceTempK <= 90);
  const seed = W.lifeSeed ?? strHash(`${id}:life`);
  const heat = L.heat ?? HEAT[id] ?? (gen ? (ice ? 0.5 : 0.6 + 0.5 * hash(seed, 3, 7)) : 0.8);
  const gws = L.gws === false ? null : L.gws ? { period: L.gws.period || GWS.period } : gen && !ice && hash(seed, 4, 7) < 0.25 ? { period: (200 + 300 * hash(seed, 5, 7)) * DAY } : null;
  return { seed, heat, rate: L.rate ?? 1, ice, gws, mainCycle: !!(W.storm && W.storm.life === 'cycle') };
}

/** The jets' east wind (m/s) and its gradient with latitude (m/s a radian) at a latitude. */
export function jetAt(W, lat) {
  let u = 0, du = 0;
  for (const j of W.jets) { const x = (lat - j.latitude) / j.width, e = Math.exp(-x * x); u += j.eastMS * e; du += (j.eastMS * -2 * x * e) / j.width; }
  return { u, du };
}

const profiles = new WeakMap();
/**
 * The physics by latitude (kept with the weather): for each of CELLS cells and its SUB parts, a (the shear's sign and strength, -1 cyclonic .. 1 anticyclonic, against
 * the strongest), fK (the Coriolis turn: none at the equator), conv (the water deck's moist convection, 0..1: the belts and the high latitudes), and the births'
 * weights by kind (anti, cyc, out), summing to 1 over the giant, with each cell's share (cell[c].anti ...) and its parts' (sub[c * SUB + s].anti ...).
 */
export function lifeProfile(W) {
  let P = profiles.get(W);
  if (P) return P;
  const n = CELLS * SUB, sub = [];
  let amax = 1e-9;
  for (let i = 0; i < n; i++) {
    const lat = LAT0 + ((i + 0.5) / SUB) * CELL_LAT, { u, du } = jetAt(W, lat);
    sub.push({ lat, u, s: Math.sign(lat) * du });
    amax = Math.max(amax, Math.abs(du));
  }
  const tot = { anti: 0, cyc: 0, out: 0 };
  for (const p of sub) {
    const a = p.s / amax, fK = smooth(0.06, 0.26, Math.abs(Math.sin(p.lat)));
    const conv = (0.25 + 0.75 * Math.max(0, -a)) * (0.6 + 0.4 * polarK(p.lat));
    p.a = a; p.fK = fK; p.conv = conv;
    p.anti = fK * Math.max(0, a) * (0.6 + 0.4 * conv);
    p.cyc = fK * Math.max(0, -a) * (0.4 + 0.6 * conv);
    p.out = conv * (0.35 + 0.65 * fK);
    tot.anti += p.anti; tot.cyc += p.cyc; tot.out += p.out;
  }
  const cell = [];
  for (let c = 0; c < CELLS; c++) {
    const C = { lat: LAT0 + (c + 0.5) * CELL_LAT, anti: 0, cyc: 0, out: 0 };
    for (let s = 0; s < SUB; s++) { const p = sub[c * SUB + s]; for (const k of ['anti', 'cyc', 'out']) { p[k] /= tot[k] || 1; C[k] += p[k]; } }
    cell.push(C);
  }
  P = { cell, sub, amax };
  profiles.set(W, P);
  return P;
}

/** How a storm lives at age a (s) of a life L (s): { k (how strong its look, 0..1), ob (its outbreak's brightness, 0..1), wK (its size against its most, 0..1) }. */
export function lifeCurve(a, L, outbreak = false) {
  if (a < 0 || a > L) return { k: 0, ob: 0, wK: 0 };
  if (outbreak) return { k: smooth(0, 0.15 * L, a) * (1 - smooth(0.6 * L, L, a)), ob: 1 - 0.6 * smooth(0.5 * L, L, a), wK: 0.4 + 0.6 * smooth(0, 0.5 * L, a) };
  const To = Math.min(0.12 * L, 2 * DAY), Td = 0.25 * L;
  const dec = smooth(L - Td, L, a);
  return { k: smooth(0, 0.6 * To, a) * (1 - dec), ob: 1 - smooth(0.3 * To, To, a), wK: (0.35 + 0.65 * smooth(0, 0.2 * L, a)) * (1 - 0.45 * dec) };
}

/** A storm's drift (rad/s) at latitude lat with its own difference from the band (m/s). */
export const driftAt = (W, lat, dev = 0) => ((jetAt(W, lat).u + dev) * (W.flowK ?? 1) * DRIFT_K) / (R_REF * Math.max(0.15, Math.cos(lat)));

/** Poisson: how many events a roll u gives at a mean of lam (0..3). */
function poisson(lam, u) {
  let p = Math.exp(-lam), c = p, n = 0;
  while (u > c && n < 3) { n++; p *= lam / n; c += p; }
  return n;
}

/** The kind of a storm: { kind (the card's), name, sign (+1 anticyclone, -1 cyclone, 0 a plume), merge (whether it merges) }. */
function kindOf(cfg, tier, sort, u) {
  if (sort === 'out') return { kind: K_WHITE, name: cfg.ice ? 'BRIGHT CLOUDS' : 'OUTBREAK', sign: 0, merge: false, outbreak: true };
  if (cfg.ice) return sort === 'anti' && tier.id !== 'small' ? { kind: K_DARK, name: 'DARK SPOT', sign: 1, merge: true } : { kind: K_WHITE, name: 'BRIGHT OVAL', sign: 1, merge: true };
  if (sort === 'anti') return tier.id === 'medium' && u < 0.25 ? { kind: K_RED, name: 'RED OVAL', sign: 1, merge: true } : { kind: K_WHITE, name: 'WHITE OVAL', sign: 1, merge: true };
  return tier.id === 'medium' ? { kind: K_RED, name: 'BROWN BARGE', sign: -1, merge: true } : { kind: K_CYC, name: 'CYCLONE', sign: -1, merge: true };
}

/** The permanent storms' latitudes a birth keeps clear of (the weather's storm where permanent, the great storm): [{ lat, w }]. */
function keepClear(W, cfg) {
  const out = [];
  if (W.storm && !cfg.mainCycle) out.push({ lat: W.storm.latitude, w: W.storm.width });
  if (W.great && typeof W.great === 'object') out.push({ lat: W.great.latitude, w: W.great.width });
  return out;
}

/**
 * The births of tier ti in epochs e0..e1 (inclusive): [{ id, tier, b (s), L (life, s), d (its end), lat, lon0, om (drift rad/s), wMax, kind, name, sign, merge,
 * outbreak, hash }]. Each (tier, cell, epoch, sort) its own seed: a Poisson draw at the cell's rate, then each birth's part of the cell, place, size, life and drift.
 */
const SORTS = ['anti', 'cyc', 'out'];
const drawsOf = new WeakMap();
/** The (cell, sort) pairs of tier ti that form storms at all on weather W: { c, sort, key, lam, p0 (the chance of none) }, kept with the weather. */
function draws(W, ti) {
  let D = drawsOf.get(W);
  if (!D) { D = []; drawsOf.set(W, D); }
  if (D[ti]) return D[ti];
  const cfg = lifeConfig(W), P = lifeProfile(W), T = TIERS[ti], rates = cfg.ice ? T.ice : T.gas, k = cfg.rate * cfg.heat * (T.E / DAY), out = [];
  for (let c = 0; c < CELLS; c++) for (let si = 0; si < 3; si++) {
    const sort = SORTS[si], lam = k * rates[sort] * P.cell[c][sort];
    if (lam >= 1e-6) out.push({ c, sort, key: c * 16 + ti * 4 + si, lam, p0: Math.exp(-lam) });
  }
  return (D[ti] = out);
}
export function birthsIn(W, ti, e0, e1) {
  const cfg = lifeConfig(W), P = lifeProfile(W), T = TIERS[ti], clear = keepClear(W, cfg), out = [], DR = draws(W, ti);
  for (let e = e0; e <= e1; e++) {
    for (let q = 0; q < DR.length; q++) {
      const { c, sort, key, lam, p0 } = DR[q], u = bit(e, key, cfg.seed, 1);
      if (u <= p0) continue; // (none: most draws)
      const C = P.cell[c];
      {
        const n = poisson(lam, u);
        for (let j = 0; j < n; j++) {
          const f = (q) => bit(e, key * 8 + j, cfg.seed, q);
          // (where in the cell: its parts weighted by this sort's own physics)
          let pick = f(2) * C[sort], s = 0;
          for (; s < SUB - 1; s++) { pick -= P.sub[c * SUB + s][sort]; if (pick <= 0) break; }
          const lat = P.sub[c * SUB + s].lat + (f(3) - 0.5) * (CELL_LAT / SUB);
          const K = kindOf(cfg, T, sort, f(4));
          const [l0, l1] = K.outbreak ? OUTBREAK_LIFE : T.life, L = l0 * Math.pow(l1 / l0, f(5));
          const wMax = K.outbreak ? 0.022 + 0.018 * f(6) : T.w[0] + (T.w[1] - T.w[0]) * f(6);
          if (clear.some((q) => Math.abs(q.lat - lat) < 1.6 * (q.w + wMax))) continue; // (none forms in a permanent storm's lane: it would be swallowed)
          const b = (e + f(7)) * T.E, dev = (f(8) - 0.5) * 20;
          out.push({ id: `${T.id[0]}${e.toString(36)}${key.toString(36)}${j}`, tier: ti, b, L, d: b + L, lat, lon0: f(9) * TAU, om: driftAt(W, lat, dev), wMax, ...K, hash: f(10) });
        }
      }
    }
  }
  return out;
}

/** A Saturn-style great white storm's clouds for eruption c: [births as birthsIn's], its head first, then its tail. */
export function eruption(W, c) {
  const cfg = lifeConfig(W);
  if (!cfg.gws) return [];
  const f = (q) => bit(c, 977, cfg.seed, q), P = cfg.gws.period, t0 = (c + 0.2 + 0.6 * f(1)) * P;
  // (1876, 1933 and 1990 near the equator; 1903, 1960 and 2010 in the north's middle latitudes)
  const eq = f(2) < 0.45, lat = eq ? (f(3) < 0.5 ? 1 : -1) * (3 + 5 * f(4)) * DEG : (f(3) < 0.8 ? 1 : -1) * (30 + 15 * f(4)) * DEG;
  const lon = f(5) * TAU, om = driftAt(W, lat, (f(6) - 0.5) * 10), out = [];
  out.push({ id: `g${c.toString(36)}h`, tier: 3, b: t0, L: GWS.head, d: t0 + GWS.head, lat, lon0: lon, om, wMax: 0.09, kind: K_WHITE, name: 'GREAT WHITE STORM', sign: 0, merge: false, gws: true, hash: f(7) });
  for (let i = 1; i <= GWS.n; i++) {
    const g = (q) => bit(c, 977 + i, cfg.seed, q), b = t0 + i * 1.2 * DAY, L = GWS.tail[0] + (GWS.tail[1] - GWS.tail[0]) * g(1);
    const la = lat + (g(2) - 0.5) * 4 * DEG, omi = driftAt(W, la, (g(3) - 0.5) * 80);
    // (each cloud of the tail breaks off the head where it is then, a little behind, and drifts at its own latitude's speed: the tail spreads round the planet)
    out.push({ id: `g${c.toString(36)}t${i}`, tier: 3, b, L, d: b + L, lat: la, lon0: wrap0(lon + om * (b - t0) - 0.08 * i), om: omi, wMax: 0.045 + 0.025 * g(4), kind: K_WHITE, name: 'WHITE STORM TAIL', sign: 0, merge: false, gws: true, tail: true, hash: g(5) });
  }
  return out;
}

const lonAt = (s, t) => wrap0(s.lon0 + s.om * (t - s.b));
/**
 * When storms p and q first touch, both alive and formed (past their outbreak), or Infinity: the same sign, latitudes within reach, the gap in longitude closing at
 * their drift difference to the sum of their east half-widths.
 */
export function meetTime(p, q) {
  if (!p.merge || !q.merge || p.sign !== q.sign || p.sign === 0) return Infinity;
  if (Math.abs(p.lat - q.lat) > 0.75 * (p.wMax + q.wMax)) return Infinity;
  const t0 = Math.max(p.b + Math.min(0.12 * p.L, 2 * DAY), q.b + Math.min(0.12 * q.L, 2 * DAY)), t1 = Math.min(p.d, q.d) - 0.5 * MERGE_S;
  if (t0 >= t1) return Infinity;
  const cl = Math.max(0.15, Math.cos(0.5 * (p.lat + q.lat))), Dl = (1.25 * (p.wMax + q.wMax)) / cl;
  const y0 = wrap(lonAt(p, t0) - lonAt(q, t0)), dw = p.om - q.om;
  if (Math.abs(y0) <= Dl) return t0;
  if (Math.abs(dw) < 1e-12) return Infinity;
  const target = dw > 0 ? TAU * Math.ceil((y0 + Dl) / TAU) - Dl : TAU * Math.floor((y0 - Dl) / TAU) + Dl;
  const t = t0 + (target - y0) / dw;
  return t <= t1 ? t : Infinity;
}

/** The longest a storm of each tier can live (merged, a fifth longer still), s. */
const LMAX = TIERS.map((T) => T.life[1] * 1.25);

const chunks = new WeakMap();
/**
 * The storms whose lives touch chunk ch of mission time (CHUNK_S each), their mergers settled: [{ ...birth, d (its end, a merger's), mergedAt, into (the storm it
 * went into), grewAt, w2 (its width after a merger), L2 }]. Kept per weather, a few chunks.
 */
export function chunkStorms(W, ch) {
  let M = chunks.get(W);
  if (!M) { M = new Map(); chunks.set(W, M); }
  let out = M.get(ch);
  if (out) return out;
  const tA = ch * CHUNK_S, tB = tA + CHUNK_S;
  out = [];
  for (let ti = 0; ti < TIERS.length; ti++) {
    const T = TIERS[ti], Lm = LMAX[ti];
    // (the births that may bear on a storm alive in the chunk: its own, its partners' (born within a life of it) and their partners' (a life further))
    const all = birthsIn(W, ti, Math.floor((tA - 3 * Lm) / T.E), Math.floor(tB / T.E)).filter((s) => s.b <= tB);
    settle(all);
    for (const s of all) if (s.b <= tB && s.d >= tA) out.push(s);
  }
  const cfg = lifeConfig(W);
  if (cfg.gws) { const c = Math.floor(tA / cfg.gws.period); for (const e of [c - 1, c]) for (const s of eruption(W, e)) if (s.b <= tB && s.d >= tA) out.push(s); }
  out.sort((p, q) => (p.b - q.b) || (p.id < q.id ? -1 : 1));
  M.set(ch, out);
  if (M.size > 6) M.delete(M.keys().next().value);
  return out;
}
/** Each storm's earliest meeting; the pairs that are each other's earliest merge (the smaller into the bigger), in place. */
function settle(all) {
  const byCell = new Map();
  for (const s of all) { s.d0 = s.d; const c = Math.floor((s.lat - LAT0) / CELL_LAT); if (!byCell.has(c)) byCell.set(c, []); byCell.get(c).push(s); }
  for (const s of all) {
    s.best = Infinity; s.bestP = null;
    const c = Math.floor((s.lat - LAT0) / CELL_LAT);
    for (const cc of [c - 1, c, c + 1]) for (const q of byCell.get(cc) || []) {
      if (q === s) continue;
      const t = meetTime(s, q);
      if (t < s.best || (t === s.best && t < Infinity && q.id < s.bestP.id)) { s.best = t; s.bestP = q; }
    }
  }
  for (const s of all) {
    const q = s.bestP;
    if (!q || q.bestP !== s || s.best === Infinity || s.id > q.id) continue;
    const [big, small] = s.wMax > q.wMax || (s.wMax === q.wMax && s.id < q.id) ? [s, q] : [q, s], t = s.best;
    small.mergedAt = t; small.into = big; small.d = t + MERGE_S;
    big.grewAt = t; big.w2 = Math.hypot(big.wMax, small.wMax); big.d = Math.max(big.d0, small.d0) + 0.2 * small.L; big.L2 = big.d - big.b;
  }
}

/** One storm at mission time t (it must be alive: b <= t <= d): { lat, lon, w, k, ob, age }. */
export function stormState(s, t) {
  const age = t - s.b;
  let c = lifeCurve(age, s.L, !!s.outbreak), w = s.wMax, lat = s.lat, lon = lonAt(s, t);
  if (s.gws && !s.tail) c = { k: c.k, ob: Math.max(c.ob, 0.8 * (1 - smooth(0.45 * s.L, 0.8 * s.L, age))), wK: c.wK }; // (the head boils for weeks)
  if (s.grewAt != null && t > s.grewAt) {
    const g = smooth(s.grewAt, s.grewAt + MERGE_S, t), c2 = lifeCurve(age, s.L2, false);
    c = { k: c.k + (c2.k - c.k) * g, ob: c.ob, wK: c.wK + (c2.wK - c.wK) * g };
    w = s.wMax + (s.w2 - s.wMax) * g;
  }
  if (s.mergedAt != null && t > s.mergedAt) {
    // (drawn into the bigger storm as it goes: its middle slides onto the other's, it shrinks and fades)
    const g = smooth(s.mergedAt, s.mergedAt + MERGE_S, t), B = s.into, bl = lonAt(B, t);
    lat += (B.lat - lat) * g; lon = wrap0(lon + wrap(bl - lon) * g); c = { k: c.k * (1 - g), ob: c.ob * (1 - g), wK: c.wK * (1 - 0.6 * g) };
  }
  return { lat, lon, w: w * c.wK, k: c.k, ob: c.ob, age };
}

/** How stormy a storm's air is at its middle (0..1, the atmosphere's storm value): an outbreak in full, a grown oval's tops calmer, a dying one fading (storm-finder.js reads the same). */
export const stormy = (s) => clamp01(Math.max(s.ob, s.act, (0.2 + 0.2 * s.k) * Math.min(1, 4 * Math.max(s.k, s.ob))));
/** What a storm's lightning is against a full storm's (0..1.2): a newborn outbreak a hotspot, a cyclone some, a grown anticyclone little (their tops calm). */
export const stormActivity = (s, st) => clamp01(st.ob * 1.1 + st.k * (s.sign < 0 ? 0.45 : s.gws ? 0.6 : 0.1));

const lastAt = new WeakMap();
/**
 * The lifecycle storms of weather W at mission time mt, the LIFE_MAX most visible: [{ id, name, kind (the card's), sign, lat, lon, w (rad: its width), k, ob, act
 * (its lightning, 0..1), age (s), life (s), windMS (signed: + anticlockwise seen from above), phase ('outbreak' | 'growing' | 'mature' | 'decaying' | 'merging'),
 * hash, src (the birth) }]. [] for a weather with no jets.
 */
export function lifeStorms(W, mt) {
  if (!W || !W.jets || !W.jets.length) return [];
  const last = lastAt.get(W);
  if (last && last.mt === mt) return last.out;
  const list = chunkStorms(W, Math.floor(mt / CHUNK_S)), out = [];
  for (const s of list) {
    if (mt < s.b || mt > s.d) continue;
    const st = stormState(s, mt);
    if (st.k < 0.01 && st.ob < 0.01) continue;
    const L = s.L2 || s.L, a = st.age;
    const phase = s.mergedAt != null && mt > s.mergedAt ? 'merging' : s.outbreak || st.ob > 0.5 ? 'outbreak' : a < 0.2 * L ? 'growing' : a > 0.75 * L ? 'decaying' : 'mature';
    const hemi = s.lat < 0 ? -1 : 1, spin = s.sign === 0 ? hemi : -s.sign * hemi; // (an anticyclone turns against its hemisphere's spin: clockwise seen from above in the north)
    out.push({ id: s.id, name: s.name, kind: s.kind, sign: s.sign, lat: st.lat, lon: st.lon, w: st.w, k: st.k, ob: st.ob, act: stormActivity(s, st), age: a, life: L,
      windMS: spin * (s.sign === 0 ? 25 : 40 + 900 * s.wMax) * Math.max(st.k, 0.3), phase, hash: s.hash, src: s });
  }
  out.sort((p, q) => (q.w * Math.max(q.k, q.ob) - p.w * Math.max(p.k, p.ob)) || (p.id < q.id ? -1 : 1));
  if (out.length > LIFE_MAX) out.length = LIFE_MAX;
  lastAt.set(W, { mt, out });
  return out;
}

/**
 * The weather's own storm at mission time mt: { k (0..1), ob, lat, lon, w, age, alive }. A permanent one (a look's painted storm) as ever: full, at its longitude
 * drifting at its rate. One with `life: 'cycle'` lives and dies and forms again: each cycle (its life plus a calm after it) it is born as an outbreak at a fresh
 * longitude at its latitude, grows, drifts, decays and is gone for a while.
 */
export function mainNow(W, mt) {
  const S = W && W.storm;
  if (!S) return { k: 0, ob: 0, lat: 0, lon: 0, w: 0.05, age: 0, alive: false };
  if (S.life !== 'cycle') return { k: 1, ob: 0, lat: S.latitude, lon: S.longitude + S.driftRadS * mt, w: S.width, age: Infinity, alive: true };
  const cfg = lifeConfig(W), ice = cfg.ice, L0 = (ice ? 120 : 60) * DAY, P = L0 * 1.8, off = hash(cfg.seed, 11, 7) * P, c = Math.floor((mt + off) / P), a = mt + off - c * P;
  const f = (q) => bit(c, 733, cfg.seed, q), L = L0 * (0.75 + 0.5 * f(1));
  const lc = lifeCurve(a, L, false), lon = f(2) * TAU + S.driftRadS * mt;
  return { k: lc.k, ob: lc.ob, lat: S.latitude + (f(3) - 0.5) * 0.5 * S.width, lon, w: S.width * (lc.wK || 0.35), age: a, life: L, alive: a <= L && (lc.k > 0.01 || lc.ob > 0.01) };
}

/**
 * The storm value (0..1, the atmosphere's storm at its middle 1) and its wall (0..1) of the lifecycle storms at a place: the strongest of them there, its outbreak
 * counted in full (towering convection), a grown oval by its strength. { storm, wall, act (the lightning of the storm there, 0..1) }.
 */
export function lifeAt(W, lat, lon, mt) {
  let storm = 0, wall = 0, act = 0;
  for (const s of lifeStorms(W, mt)) {
    const dy = (lat - s.lat) / s.w;
    if (dy * dy > 9) continue;
    const dx = (wrap(lon - s.lon) * Math.cos(lat)) / (1.5 * s.w), r2 = dx * dx + dy * dy;
    if (r2 > 9) continue;
    const m = stormy(s), e = Math.exp(-r2), v = e * m; // (an outbreak towering in full, a grown oval's tops calmer: storm-finder.js reads the same)
    if (v > storm) { storm = v; wall = (Math.sqrt(r2) * e / 0.4289) * m; act = e * s.act; }
  }
  return { storm: clamp01(storm), wall: clamp01(wall), act: clamp01(act) };
}
