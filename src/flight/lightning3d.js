// Lightning in the storm's own space (docs/lightning/RESEARCH.md): each flash a channel placed in the giant's air, in its turning frame (body-fixed km, the giant's
// T0/T1/T2 axes), so it stays where it struck while you fly and the world turns, the cloud in front of it hiding it, its light coming from where it is.
//
// The shape is still grown by the dielectric breakdown model (lightning.js: the field's pull, branches that compete and stall, one that strikes), on its 2D grid; here the
// grown tree is laid in the air: in a plane through the storm (upright for a bolt, level for a crawler), each cell pushed out of the plane by a smooth seeded wander, then
// each step of it split by midpoint displacement into finer kinks. Each stretch carries the current of what drains through it (its subtree), so the struck path is the
// brightest, branches dimmer by how much they reach, the tips fine twigs.
//
// The kinds, for Mavis 1102's decks (atmosphere.js LAYOUTS[2]):
//   crawl  long level channels along the main deck's base, creeping out at ~10^5 m/s (spider lightning)
//   intra  short channels inside the main deck: mostly seen as the deck lighting from inside (intra-cloud; Juno's shallow lightning)
//   down   bolts from the main deck down into the NH4SH deck, now and then on to the water deck
//   deep   rare, big flashes in the water deck (what Galileo saw), glowing up through the decks
//   super  rarer still: a superbolt in the water deck (Voyager's and Galileo's 10^12-10^13 J flashes), several strokes and a long continuing current, the whole deck lit
//          from below; the big ones set off sprites and elves high over the cloud tops (tle3d.js)
//
// The timing is the physics' (RESEARCH.md section 1): a glow inside the cloud first (preliminary breakdown), the leader stepping out at its speed, the return stroke lighting
// the whole channel at once, then 2-4 re-strikes down the struck path at ~35-120 ms gaps (a few branches dropping in and out), sometimes a continuing glow, dim between.
//
// Pure and seeded: the same flash from the same seed and the same place, at any frame rate.
import { boltStart, boltGrow, boltReplay, thunderFrom, SOUND_KMS } from './lightning.js';
import { tlePlan } from './tle3d.js';
import { extOf, capOf, linkRows } from './ribbon-rows.js';

/** A small seeded generator (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const h01 = (a, b, c = 0) => {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth value noise on a 2D lattice, -1..1. */
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = h01(xi, yi, s), b = h01(xi + 1, yi, s), c = h01(xi, yi + 1, s), d = h01(xi + 1, yi + 1, s);
  return 2 * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) - 1;
}

/**
 * The kinds' numbers. share: how many of the flashes; grid: the breakdown model's (w, h, mode, eta range, maxSteps); span: km (its length: top to bottom, or across);
 * speed: the leader's (km/s); estSteps: about how many steps the grid's leader takes to strike (the leader's pace in steps: estSteps over span / speed); strokes: the re-strikes
 * after the first [min, max]; gap: s between strokes [geometric mean, spread]; light: km the cloud's glow round it reaches; bright: its strength against a bolt's.
 */
export const KINDS = {
  crawl: { share: 0.3, grid: { w: 56, h: 24, mode: 'crawl', eta: [1.0, 1.7], maxSteps: 300 }, span: [22, 55], speed: 100, estSteps: 150, strokes: [2, 4], gap: [0.07, 0.5], light: 4, bright: 0.85 },
  intra: { share: 0.3, grid: { w: 24, h: 26, mode: 'down', eta: [0.9, 1.5], maxSteps: 220 }, span: [4, 9], speed: 100, estSteps: 90, strokes: [3, 5], gap: [0.045, 0.5], light: 3, bright: 0.6 },
  down: { share: 0.32, grid: { w: 32, h: 48, mode: 'down', eta: [1.1, 2.4], maxSteps: 420 }, span: [22, 28], speed: 200, estSteps: 160, strokes: [2, 4], gap: [0.06, 0.45], light: 3.5, bright: 1 },
  deep: { share: 0.08, grid: { w: 28, h: 30, mode: 'down', eta: [1.0, 1.8], maxSteps: 260 }, span: [8, 13], speed: 200, estSteps: 110, strokes: [2, 4], gap: [0.06, 0.45], light: 16, bright: 1.6 },
  // (never rolled by kindOf (share 0): a roll of its own, superChance)
  super: { share: 0, grid: { w: 30, h: 34, mode: 'down', eta: [1.0, 1.6], maxSteps: 300 }, span: [14, 22], speed: 200, estSteps: 120, strokes: [3, 6], gap: [0.08, 0.45], light: 30, bright: 3.2 },
  // (the kinds below are never rolled by kindOf either: each its own roll, render.js storm)
  // gap: a channel between the NH4SH deck and the water deck under it, seen when a deep flash is near enough (the ice giants' far-below lightning, RESEARCH.md section 7)
  gap: { share: 0, grid: { w: 30, h: 44, mode: 'down', eta: [1.1, 2.0], maxSteps: 400 }, span: [20, 60], speed: 200, estSteps: 150, strokes: [2, 4], gap: [0.06, 0.45], light: 10, bright: 1.4 },
  // spider: walking lightning, a long level channel creeping along a deck's base or from tower to tower, its positive end at ~1.8x10^4 m/s, so it walks across the sky over
  // 0.5-3 s, branches lighting in turn, the path behind it re-lit by recoil leaders (K-changes) as it goes (RESEARCH.md section 8). grow: the breakdown model's steps a frame.
  spider: { share: 0, grid: { w: 64, h: 26, mode: 'crawl', eta: [1.0, 1.6], maxSteps: 480 }, span: [10, 60], speed: 18, estSteps: 205, strokes: [1, 3], gap: [0.08, 0.5], light: 5, bright: 0.9, walk: true, grow: 14 },
  // mega: a megaflash, the same walk 100-700 km long over 2.5-17 s (the 2020 records: 768 km, 17.1 s)
  mega: { share: 0, grid: { w: 96, h: 30, mode: 'crawl', eta: [1.0, 1.5], maxSteps: 800 }, span: [100, 700], speed: 40, estSteps: 410, strokes: [2, 5], gap: [0.1, 0.5], light: 9, bright: 1.1, walk: true, grow: 6 },
};
export const KIND_NAMES = Object.keys(KINDS);
/** s: how fast a stroke's light falls (the channel's own ~100 µs, smeared by the eye and the frame: a stroke is bright for a frame, gone in four). */
export const STROKE_TAU = 0.022;
/** The farthest a flash's thunder is heard (km): past it the low rumble is lost (refraction, absorption, the storm's own noise). */
export const HEAR_KM = 27;
/** The most of the breakdown model's steps grown a frame, unless the leader's pace needs more. */
export const GROW_STEPS = 24;

/** The kind for a roll u (0..1). near: the kinds near you only (no deep flash: those are the storm's far glow, rolled on their own: render.js storm). A superbolt is never rolled here. */
export function kindOf(u, near = false) {
  const names = KIND_NAMES.filter((k) => KINDS[k].share > 0 && !(near && k === 'deep')), total = names.reduce((a, k) => a + KINDS[k].share, 0);
  let s = 0;
  for (const k of names) { s += KINDS[k].share / total; if (u < s) return k; }
  return names[names.length - 1];
}

/**
 * The plan of a flash's light over time (deterministic in its seed): { pre (s: the glow before the leader), strokes: [{ t (s after the leader strikes), peak, frac (the share
 * of the branches it lights again), cc (s of continuing glow after it), ccK }], end (s after the strike when it's over) }.
 */
export function flashPlan(kind, seed) {
  const K = KINDS[kind], R = rng(seed ^ 0x51ed27);
  const n = K.strokes[0] + Math.floor(R() * (K.strokes[1] - K.strokes[0] + 1)), strokes = [{ t: 0, peak: 1, frac: 1, cc: 0, ccK: 0 }];
  let t = 0;
  for (let i = 0; i < n; i++) {
    // (a lognormal gap round its geometric mean, kept within reason: 35 ms to 3 times the mean)
    const g = Math.min(3 * K.gap[0], Math.max(0.035, K.gap[0] * Math.exp(K.gap[1] * Math.sqrt(-2 * Math.log(1 - 0.999 * R())) * Math.cos(6.2832 * R()))));
    t += g;
    strokes.push({ t, peak: 0.35 + 0.45 * R() * (1 - 0.12 * i), frac: R() < 0.55 ? 0.1 + 0.3 * R() : 0, cc: 0, ccK: 0 });
  }
  // (a third of flashes hold one stroke's channel glowing a while: the continuing current)
  if (R() < 0.35) { const s = strokes[Math.floor(R() * strokes.length)]; s.cc = 0.06 + 0.16 * R(); s.ccK = 0.12 + 0.1 * R(); }
  if (kind === 'super') {
    // (a superbolt: its later strokes nearly as strong as the first, the first holding a long continuing current (the channel glowing a quarter to half a second, as a big
    // positive stroke's does on Earth), and another stroke a shorter one: RESEARCH.md section 5)
    for (let i = 1; i < strokes.length; i++) strokes[i].peak = 0.55 + 0.4 * R();
    strokes[0].cc = 0.22 + 0.28 * R(); strokes[0].ccK = 0.35 + 0.2 * R();
    const s = strokes[1 + Math.floor(R() * (strokes.length - 1))]; s.cc = Math.max(s.cc, 0.08 + 0.12 * R()); s.ccK = Math.max(s.ccK, 0.2 + 0.15 * R());
  }
  const last = strokes[strokes.length - 1], ccEnd = kind === 'super' ? Math.max(...strokes.map((s) => s.t + s.cc)) : 0; // (a superbolt's long glow outlasting its last stroke)
  return { pre: 0.04 + 0.11 * R(), strokes, end: Math.max(last.t + Math.max(last.cc, 0), ccEnd) + 6 * STROKE_TAU };
}

/**
 * A new flash near the eye. o: { seed, kind (or null: rolled), OB (the eye, body-fixed km from the giant's middle), R (km, the 1 bar level's radius), B (atmosphere.js
 * cloudBands), dist (km from the eye, measured level; null: rolled 3..25), toward (a body-fixed way for its bearing; null: rolled), Ld (the way to the star, body-fixed: how dark
 * its sky is, for the sprites and elves over it; null: night), tle ('sprite', 'elf', 'both' or 'none': its sprites and elves chosen, for a picture; null: rolled) }. Returns its record: { kind, seed, C (the point under it on the 1 bar sphere, body-fixed km,
 * float64), n, e, s (its local axes: up, and two level), st (the breakdown model growing), place (how its grid is laid in the air), plan, ... }. Grow it with flashStep.
 */
export function newFlash({ seed, kind = null, OB, R, B, dist = null, toward = null, Ld = null, tle = null }) {
  const Rn = rng(seed);
  kind = kind || kindOf(Rn());
  const K = KINDS[kind], G = K.grid;
  // the eye's local axes: up, east, north (a pole's: any level pair)
  const r = Math.hypot(OB[0], OB[1], OB[2]) || 1, up = [OB[0] / r, OB[1] / r, OB[2] / r];
  let ex = [-up[1], up[0], 0];
  if (Math.hypot(ex[0], ex[1]) < 1e-6) ex = [1, 0, 0];
  const el = Math.hypot(...ex); ex = ex.map((x) => x / el);
  const ny = [up[1] * ex[2] - up[2] * ex[1], up[2] * ex[0] - up[0] * ex[2], up[0] * ex[1] - up[1] * ex[0]];
  // where: a level distance off and a bearing; then its own axes there (the up of that place, and the level way its plane runs)
  // (toward: a body-fixed way to put it, for a picture: its bearing from the eye taken from it)
  let az = 6.2832 * Rn();
  if (toward) az = Math.atan2(toward[0] * ny[0] + toward[1] * ny[1] + toward[2] * ny[2], toward[0] * ex[0] + toward[1] * ex[1] + toward[2] * ex[2]);
  const d = dist ?? 3 + 19 * Rn() ** 1.3, cx = Math.cos(az) * d, cy = Math.sin(az) * d;
  const P0 = [0, 1, 2].map((i) => up[i] * R + ex[i] * cx + ny[i] * cy), pr = Math.hypot(...P0), n = P0.map((x) => x / pr);
  const C = n.map((x) => x * R);
  const pa = 6.2832 * Rn(), ca = Math.cos(pa), sa = Math.sin(pa);
  let e = [0, 1, 2].map((i) => ex[i] * ca + ny[i] * sa);
  const ed = e[0] * n[0] + e[1] * n[1] + e[2] * n[2];
  e = e.map((x, i) => x - ed * n[i]); const eL = Math.hypot(...e); e = e.map((x) => x / eL);
  const s = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  // its heights from the decks (km over the 1 bar level)
  const deck = B.deck, base = deck.mid - 0.8 * deck.down, low = B.low, water = B.water;
  let span = K.span[0] + (K.span[1] - K.span[0]) * Rn();
  if (kind === 'mega') span = K.span[0] + (K.span[1] - K.span[0]) * ((span - K.span[0]) / (K.span[1] - K.span[0])) ** 2.5; // (most megaflashes 100-200 km, a few far longer)
  let top, len = span, tilt = (Rn() - 0.5) * 0.5;
  if (kind === 'crawl') top = base - 0.9 + 1.5 * Rn(); // (the level it runs at: along the deck's base, now under it, now in it)
  else if (kind === 'spider' || kind === 'mega') {
    // (along the deck's base, or (a spider, two in five) through the deck's towers from one to the next, near its upper body)
    const towers = kind === 'spider' && Rn() < 0.4;
    top = (towers ? deck.mid + 0.3 * deck.up : base) - 0.6 + 1.2 * Rn();
  } else if (kind === 'gap') {
    // (from the NH4SH deck's underside down to the water deck's top: the clear gap between them crossed)
    top = low.mid - 0.6 * low.down;
    len = Math.max(6, top - (water ? water.mid + 0.6 * water.up : low.mid - 25 * (B.k || 1)));
  }
  else if (kind === 'intra') { top = deck.mid + deck.up * 0.2 + deck.down * 0.2 * Rn(); tilt = (Rn() - 0.5) * 1.4; }
  else if (kind === 'down') {
    top = base + 2.5 + 1.5 * Rn();
    const toWater = water && Rn() < 0.22, foot = toWater ? water.mid + water.up * 0.4 : low.mid + low.up * (0.2 + 0.4 * Rn());
    len = top - foot;
  } else top = (water ? water.mid + water.up * 0.5 : low.mid) + 0.2 * span * Rn(); // (within the water cloud)
  const eta = G.eta[0] + (G.eta[1] - G.eta[0]) * Rn();
  const go = { w: G.w, h: G.h, eta, mode: G.mode, seed: (seed * 131 + 7) >>> 0, maxSteps: G.maxSteps }, st = boltStart(go);
  const plan = flashPlan(kind, seed);
  const lead = len / K.speed; // (s: the leader's crossing, at its speed)
  const F = { b3: true, kind, seed, C, n, e, s, top, len, tilt, tops: deck.mid + 0.45 * deck.up, lowTop: low.mid + 0.5 * low.up, st, plan, rate: K.estSteps / lead, grown: 0, segs: null, cells: null, strikeAt: null, wander: 0.12 * len, born: null };
  // (the sprites and elves a big one sets off high over it, tle3d.js: planned now from its own seed, the flash kept alive until the last has faded)
  F.hk = B.k || 1;
  F.night = Ld ? Math.max(0, Math.min(1, (0.08 - (n[0] * Ld[0] + n[1] * Ld[1] + n[2] * Ld[2])) / 0.16)) : 1;
  F.tle = tlePlan(F, tle);
  for (const ev of F.tle) plan.end = Math.max(plan.end, ev.at + ev.end);
  if (K.walk) F.kc = recoilPlan(seed, lead);
  F.go = go; // (boltStart's settings: the worker grows the same tree from them)
  growAhead(F, go);
  return F;
}

/**
 * A walking flash's recoils (K-changes: recoil leaders running back along the channel already made, re-lighting it), over its walk of lead seconds: [{ at (s into the walk),
 * peak, w (how much of the lit path behind the tip it re-lights, a share of the whole), tau (s) }]. Seeded; a gap of 60-450 ms between them (Earth's K-changes: tens of ms
 * apart, in bursts).
 */
export function recoilPlan(seed, lead) {
  const R = rng(seed ^ 0x7c3b11), out = [];
  for (let at = 0.04 + 0.12 * R(); at < lead; at += 0.06 + 0.39 * R() ** 1.5) out.push({ at, peak: 0.35 + 0.65 * R(), w: 0.08 + 0.3 * R(), tau: 0.025 + 0.04 * R() });
  return out;
}
/** The recoils' light at a time a (s into the walk): { k, w } (the brightest one now, and the share of the path it lights). */
export function recoilAt(kc, a) {
  let k = 0, w = 0;
  for (const r of kc) {
    if (r.at > a) break;
    const v = r.peak * Math.exp(-(a - r.at) / r.tau);
    if (v > k) { k = v; w = r.w; }
  }
  return { k, w };
}

/**
 * The storm's rolls (render.js storm: each eighth of a second). stormy: the storm's strength over you (0..1). A deep flash a tenth as often as a strike near you; a superbolt
 * far rarer still, only under a strong storm, more toward the poles (Juno heard most lightning north of 40 degrees: RESEARCH.md): at most SUPER.roll / 0.005 (8 %) of the deep
 * flashes at the poles, a quarter of that at the equator.
 */
export const SUPER = { roll: 0.0004, minStorm: 0.35, deep: 0.005 };
export const deepChance = (stormy) => (stormy > 0.15 ? SUPER.deep * stormy : 0);
export function superChance(stormy, lat) {
  if (!(stormy >= SUPER.minStorm)) return 0;
  const sl = Math.abs(Math.sin(lat)), x = Math.max(0, Math.min(1, (sl - 0.42) / (0.87 - 0.42))); // (from 25 to 60 degrees, smoothly)
  return SUPER.roll * stormy * (0.25 + 0.75 * x * x * (3 - 2 * x));
}
/**
 * How far off (km, level) a deep flash or superbolt is put, for a roll u: near you (4-44 km) when you're in or near the decks, as before; seen from high over them, out
 * toward the horizon you look over (so the sprites over it, 250-350 km up, show in the same view as it, not straight over your head), at most 900 km.
 */
export const deepDist = (alt, u) => (alt < 30 ? 4 + 40 * u : Math.min(900, 40 + alt * (3 + 8 * u)));

// ───────── each giant's own lightning (RESEARCH.md sections 7-8) ─────────
/**
 * A giant's lightning beyond its storms' own rolls: bg (deep flashes a second far below and far off, under any sky: the background of a giant whose lightning is deep), gapK
 * (of those within GAP_KM, the share seen as a channel crossing the gap between the lower decks), superK (the share of them that is a superbolt), spider (walking flashes
 * a second along the decks under any sky), and stormSpider / megaK (the walking flashes a roll in a storm, and the share of those a megaflash, at a storm's full strength).
 * Mavis 1102 and the gas giants keep the storm's rolls alone (bg 0); the ice giants, whose air is calmer and whose lightning sits deep (Voyager 2's radio), get the far-below
 * background, Uranus's (and the ice giant beside Mavis 1102's) about three times Neptune's (Uranus's sferics more common and stronger than Neptune's).
 */
export const GIANT_LIGHTNING = {
  gas: { bg: 0, gapK: 0, superK: 0, spider: 0, stormSpider: 0.01, megaK: 0.04 },
  uranus: { bg: 0.12, gapK: 0.6, superK: 0.02, spider: 0.004, stormSpider: 0.006, megaK: 0.05 },
  neptune: { bg: 0.04, gapK: 0.6, superK: 0.01, spider: 0.0015, stormSpider: 0.004, megaK: 0.05 },
  ice: { bg: 0.08, gapK: 0.6, superK: 0.015, spider: 0.003, stormSpider: 0.005, megaK: 0.05 },
};
/** km: a background deep flash nearer than this (level) may show its channel crossing the gap (kind 'gap'). */
export const GAP_KM = 90;
/** A giant's lightning (GIANT_LIGHTNING) from its weather: the ice giant beside Mavis 1102 as Uranus; a generated ice giant (its weather made cold, 70 K) its own. */
export function lightningOf(W) {
  const id = (W && W.id) || '';
  if (id === 'mavis_ice' || id === 'uranus') return GIANT_LIGHTNING.uranus;
  if (id === 'neptune') return GIANT_LIGHTNING.neptune;
  if (W && (W.methane || (id.startsWith('gen:') && W.referenceTempK <= 80))) return GIANT_LIGHTNING.ice;
  return GIANT_LIGHTNING.gas;
}
/** The latitude weighting every giant's deep lightning has (superChance's): 0.25 at the equator to 1 past 60 degrees (Juno: most north of 40 degrees). */
export function polarK(lat) {
  const sl = Math.abs(Math.sin(lat)), x = Math.max(0, Math.min(1, (sl - 0.42) / (0.87 - 0.42)));
  return 0.25 + 0.75 * x * x * (3 - 2 * x);
}
/** The chance a roll (8 a second) of a background deep flash: the giant's rate, by latitude, up to three times in a storm over you. */
export const bgChance = (L, lat, storm = 0) => (L.bg > 0 ? (L.bg / 8) * polarK(lat) * (1 + 2 * Math.max(0, Math.min(1, storm))) : 0);
/** How far off (km, level) a background deep flash is put for a roll u: mostly far (30-400 km, the middle ~230 km): the far glows under you, now and then a nearer one. */
export const bgDist = (u) => 30 + 370 * u ** 0.75;
/** The chance a roll of a walking flash: under a storm (stormy 0..1, from 0.15 up), and the giant's background, by latitude. */
export const spiderChance = (L, stormy, lat) => (stormy > 0.15 ? L.stormSpider * stormy : 0) + (L.spider / 8) * polarK(lat);
/** How far off (km, level) a walking flash is put: a spider 5-40 km, a megaflash 20-200 km (so long that it runs over you either way). */
export const spiderDist = (kind, u) => (kind === 'mega' ? 20 + 180 * u : 5 + 35 * u);

// ───────── the deck's own hidden flashes (the old flickers, made real) ─────────
/**
 * Intra-cloud flashes buried in the main deck round you, too many to grow one by one: each a real flash's timing (flashPlan 'intra': the glow before the leader, the leader's
 * crossing, the stroke and its re-strikes, the dim between) and place, its light spread through the deck by the march's bolt glow (the lampshade). Stateless, so the same at any
 * frame rate and in any order: the ground under you cut in cells CELL_KM across, each a chance (rate) each second of a flash starting at a seeded moment in it. Most are far
 * and only glow; those within HEAR_KM are heard (render.js storm, glowThunder).
 */
export const GLOW = { cellKm: 45, reach: 22, rate: [0.16, 0.4], stormK: 0.6, kmax: 2.5, body: 0.4, k: 2 };
const glowPlans = new Map();
const planOf = (seed) => {
  let P = glowPlans.get(seed);
  if (!P) { P = flashPlan('intra', seed); P.lead = (KINDS.intra.span[0] + (KINDS.intra.span[1] - KINDS.intra.span[0]) * h01(seed, 3, 9)) / KINDS.intra.speed; if (glowPlans.size > 512) glowPlans.delete(glowPlans.keys().next().value); glowPlans.set(seed, P); }
  return P;
};
/** A flash's light at age a (s from its start), on its plan P (with P.lead): the glow before its leader, the leader's, the strokes'. -1 once it's over. */
export function glowLight(P, a) {
  if (a < 0) return 0;
  if (a < P.pre) return 0.12 * (a / P.pre);
  const b = a - P.pre;
  if (b < P.lead) return 0.12 + 0.1 * (b / P.lead);
  const dt = b - P.lead;
  if (dt > P.end) return -1;
  let k = 0, lastT = 0;
  for (const s of P.strokes) { if (dt < s.t) break; const x = dt - s.t; k += s.peak * Math.exp(-x / STROKE_TAU) + (x < s.cc ? s.ccK * (1 - x / s.cc) : 0); lastT = s.t; }
  // (and the in-cloud body of an intra-cloud flash: its channels' continuous glow through the cloud between the pulses, hundreds of ms long, fading out)
  return k + 0.05 * Math.exp(-(dt - lastT) / 0.12) + GLOW.body * (1 - dt / P.end);
}
/**
 * The hidden flashes round the eye now: [{ p (body-fixed km), range (km), k, d (km from the eye), strikeAt (s), seed }]. o: { OB, R, B, t, storm (0..1 over you), stormAt
 * (lat, lon → 0..1: the storm there; optional), within (km: only cells this near, for the thunder), cells (the grid's half-width in cells, 6) }.
 */
export function cloudGlows({ OB, R, B, t, storm = 0, stormAt = null, within = Infinity, cells = 6 }, out = []) {
  out.length = 0;
  const len = Math.hypot(OB[0], OB[1], OB[2]) || 1, lat = Math.asin(Math.max(-1, Math.min(1, OB[2] / len))), lon = Math.atan2(OB[1], OB[0]);
  const deck = R + B.deck.mid, cell = GLOW.cellKm / R, ci = Math.floor(lat / cell), base = GLOW.rate[0] + GLOW.rate[1] * Math.max(0, Math.min(1, storm)), top = base + GLOW.stormK;
  const w0 = Math.floor(t), k = B.k || 1;
  for (let di = -cells; di <= cells; di++) {
    const i = ci + di, la = (i + 0.5) * cell, cl = Math.max(0.05, Math.cos(la)), step = cell / cl, cj = Math.floor(lon / step);
    if (within < Infinity && Math.abs(la - lat) * R > within + GLOW.cellKm) continue;
    for (let dj = -cells; dj <= cells; dj++) {
      const j = cj + dj;
      for (let w = w0 - 1; w <= w0; w++) {
        const u = h01(i * 7919 + j, w, 61);
        if (u > top) continue;
        const a = (i + h01(i, j, w * 3 + 1)) * cell, o = (j + h01(i, j, w * 3 + 2)) * step;
        if (u > base && !(stormAt && u < base + GLOW.stormK * stormAt(a, o))) continue; // (more where a storm is)
        const seed = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(w, 83492791)) >>> 0, P = planOf(seed), start = w + 0.9 * h01(i, j, w * 3 + 3);
        const L = glowLight(P, t - start);
        if (!(L > 0.004)) continue;
        const hgt = deck - (2 + 6 * h01(i, j, w * 3 + 4)) * k; // (buried in the deck: 2-8 km under its middle, times the layers' scale)
        const p = [hgt * Math.cos(a) * Math.cos(o), hgt * Math.cos(a) * Math.sin(o), hgt * Math.sin(a)], d = Math.hypot(p[0] - OB[0], p[1] - OB[1], p[2] - OB[2]);
        if (d > within) continue;
        out.push({ p, range: GLOW.reach * (0.7 + 0.6 * h01(i, j, w * 3 + 5)) * Math.sqrt(k), k: Math.min(GLOW.kmax, L * KINDS.intra.bright * GLOW.k), d, strikeAt: start + P.pre + P.lead, seed });
      }
    }
  }
  return out;
}
/** A hidden flash's thunder (glows within HEAR_KM): from a short level channel at its place, as thunderFrom hears it, softer (the cloud round it), or null past hearing. */
export function glowThunder(G, OB, c = SOUND_KMS) {
  if (!(G.d <= HEAR_KM)) return null;
  const R = rng(G.seed ^ 0x3e1), L = 4 + 5 * R(), n = 8, segs = [];
  const ax = [R() - 0.5, R() - 0.5, R() - 0.5], al = Math.hypot(...ax) || 1;
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) / n - 0.5, m = [0, 1, 2].map((q) => G.p[q] + (ax[q] / al) * s * L - OB[q]);
    segs.push({ d: Math.hypot(...m), L: L / n, w: 1 });
  }
  const th = thunderFrom(segs, c);
  return { ...th, loud: th.loud * 0.55, crack: th.crack * 0.3, lp: Math.min(th.lp, 900), hidden: true };
}

/** A cell of the grid as a point in the flash's local km (along e, along s, up n), before the fine kinks. */
function cellLocal(F, c) {
  const st = F.st;
  if (st.mode === 'crawl') {
    const cell = F.len / st.w, x = (c.ox - st.w / 2) * cell, y = (c.oy - st.h / 2) * cell;
    const z = F.top + 0.55 * vnoise(c.ox / 7, c.oy / 7, F.seed) + 0.25 * vnoise(c.ox / 2.5, c.oy / 2.5, F.seed + 3);
    return [x, y, z];
  }
  const cell = F.len / st.h, x = (c.ox - st.w / 2) * cell, dn = c.oy * cell;
  // (upright: down from its top, leaning by its tilt, wandering out of its plane smoothly: a real channel is no flat thing)
  return [x + dn * F.tilt, F.wander * vnoise(c.ox / 6, c.oy / 6, F.seed + 11) + 0.3 * cell * vnoise(c.ox / 1.7, c.oy / 1.7, F.seed + 5), F.top - dn];
}

/**
 * The grown tree laid in the air, once: each cell's local point; its subtree (the current through it); the branch it is on (its first cell off the struck path); then each step
 * split by midpoint displacement (the struck path into 4, a branch into 2, a twig left whole). F.segs: a Float32Array, SEG floats a stretch: a (3), b (3), t (when the leader
 * reaches its far end, 0..1 of the strike's steps), cur (0..1: the current it carries), main (1 on the struck path), branch (its branch's number).
 */
export const SEG = 10;
function layOut(F) {
  const st = F.st, cells = st.cells, N = cells.length, main = st.main, R = rng((F.seed * 7919) ^ 0xa5a5);
  const P = cells.map((c) => cellLocal(F, c)), sub = new Float32Array(N).fill(1), branch = new Int32Array(N).fill(-1);
  for (let i = N - 1; i > 0; i--) sub[cells[i].parent] += sub[i];
  for (let i = 1; i < N; i++) { const p = cells[i].parent; branch[i] = main.has(i) ? -1 : (main.has(p) ? i : branch[p]); }
  const hitStep = Math.max(1, F.st.hit >= 0 ? cells[F.st.hit].step : cells[N - 1].step), out = [], pieceStart = new Int32Array(N + 1);
  for (let i = 1; i < N; i++) {
    pieceStart[i] = out.length / SEG;
    const c = cells[i], p = c.parent, onMain = main.has(i), cur = onMain ? 1 : Math.min(0.62, Math.max(0.07, Math.sqrt(sub[i] / 45)));
    const pieces = onMain ? 4 : sub[i] > 3 ? 2 : 1, t0 = cells[p].step / hitStep, t1 = c.step / hitStep;
    // (midpoint displacement: the stretch split, each middle pushed off sideways by a share of its length, the pushes halving each level)
    let pts = [P[p], P[i]];
    for (let lv = 1; lv < pieces; lv *= 2) {
      const nx = [pts[0]];
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k], b = pts[k + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), j = 0.42 * L / lv;
        nx.push([(a[0] + b[0]) / 2 + (R() - 0.5) * j, (a[1] + b[1]) / 2 + (R() - 0.5) * j, (a[2] + b[2]) / 2 + (R() - 0.5) * j], b);
      }
      pts = nx;
    }
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k], b = pts[k + 1], tt = t0 + ((t1 - t0) * (k + 1)) / (pts.length - 1);
      out.push(a[0], a[1], a[2], b[0], b[1], b[2], tt, cur, onMain ? 1 : 0, branch[i]);
    }
  }
  F.segs = new Float32Array(out);
  F.hitStep = hitStep;
  F.chain = chainOf(cells, main, sub, F.segs, pieceStart);
  // (the struck path from where it began to where it struck, in order: for the lights along it and the models' line)
  const path = [];
  for (let i = st.hit >= 0 ? st.hit : N - 1; i >= 0; i = cells[i].parent) path.push(P[i]);
  F.path = path.reverse();
  F.cellsP = P;
}
/**
 * The tree's stretches as chains, for the card's ribbon (packFlashes): each chain a run of stretches end to end (a cell's pieces, then its main child's, or its child draining the
 * most), the struck path first, each branch a chain of its own from where it leaves its parent. { order (the stretches' numbers, chain by chain), start (1 where a chain starts,
 * 2 where that chain is a branch leaving another channel partway: its light fades in from nothing there, so a fork is no bright dot), arc (km along the channel from where it
 * began to each stretch's start, a branch carrying on from its fork: the light's slow unevenness along it is continuous through every joint) }.
 */
function chainOf(cells, main, sub, S, pieceStart) {
  const nSeg = S.length / SEG;
  const N = cells.length, kids = Array.from({ length: N }, () => []);
  for (let i = 1; i < N; i++) kids[cells[i].parent].push(i);
  const next = (c) => { const k = kids[c]; if (!k.length) return -1; let b = k[0]; for (const x of k) if (main.has(x) || (!main.has(b) && sub[x] > sub[b])) b = x; return b; };
  const order = new Int32Array(nSeg), start = new Uint8Array(nSeg), arc = new Float32Array(nSeg), segLen = (q) => { const o = q * SEG; return Math.hypot(S[o + 3] - S[o], S[o + 4] - S[o + 1], S[o + 5] - S[o + 2]); };
  pieceStart[N] = nSeg;
  let w = 0;
  const stack = [];
  const root = next(0);
  for (const k of kids[0]) if (k !== root) stack.push([k, 2, 0]);
  if (root > 0) stack.push([root, 1, 0]);
  while (stack.length) {
    let [c, st, a] = stack.pop();
    while (c > 0) {
      for (let q = pieceStart[c]; q < pieceStart[c + 1]; q++) { order[w] = q; start[w] = st; arc[w] = a; st = 0; a += segLen(q); w++; }
      const nx = next(c);
      for (const k of kids[c]) if (k !== nx) stack.push([k, 2, a]);
      c = nx;
    }
  }
  return { order: order.subarray(0, w), start: start.subarray(0, w), arc: arc.subarray(0, w) };
}
/** A local point (along e, s, and height over the 1 bar level) as body-fixed km. */
export function toBody(F, q, out = [0, 0, 0]) {
  for (let i = 0; i < 3; i++) out[i] = F.C[i] + F.e[i] * q[0] + F.s[i] * q[1] + F.n[i] * q[2];
  return out;
}

// ── the breakdown model grown off the main thread (docs/engine/giant-perf.md) ──
// Growing it is the flash's one big cost on the processor (the field relaxed over the whole grid every step: 2 to 4 ms in a frame on a slow machine as a leader steps out). A
// worker (lightning-worker.js) grows the same tree whole as the flash is made; flashStep takes its steps from it on the flash's own schedule (lightning.js boltReplay), so what
// shows and when is the same to the bit. Until it answers the steps are grown here as before; during the glow before the leader, when nothing of the tree shows, they are owed
// instead (F.owe) and paid from the worker's tree when it comes, or grown here as the leader starts. Where there is no worker (Node, the tests, a page that serves none) all is as before.
let growOn = true, growInst, growSeq = 0;
const growWait = new Map();
/** setGrowWorker(false): every flash grown on the main thread (as the tests in Node always are). */
export function setGrowWorker(on) { growOn = !!on; }
/** The worker started ahead of the first flash (its module loaded while nothing waits on it): render.js storm, each frame in a giant's air (nothing after the first). */
export function warmGrowWorker() { growWorker(); }
function growWorker() {
  if (!growOn) return null;
  if (growInst !== undefined) return growInst;
  growInst = null;
  try {
    if (typeof Worker !== 'undefined' && typeof window !== 'undefined') {
      growInst = new Worker(new URL('./lightning-worker.js', import.meta.url), { type: 'module' });
      growInst.onmessage = (e) => { const d = e.data || {}, G = growWait.get(d.id); growWait.delete(d.id); if (G) { G.wait = false; if (!d.error) G.tree = d; } };
      growInst.onerror = () => { growInst = null; growOn = false; for (const G of growWait.values()) G.wait = false; growWait.clear(); }; // (no worker after all: grown here)
    }
  } catch { growInst = null; }
  return growInst;
}
function growAhead(F, o) {
  const w = growWorker();
  if (!w) return;
  // (its answer kept in a box of its own, held by reference: the game keeps a copy of the flash ({ ...newFlash(), doneAt }), which shares the box)
  const id = ++growSeq, G = (F.grow = { wait: true, tree: null });
  F.owe = 0;
  growWait.set(id, G);
  try { w.postMessage({ id, o }); } catch { growWait.delete(id); G.wait = false; }
}
/** n more of the model's steps: from the worker's tree where it has answered, else grown here. */
function growSome(F, n) {
  const T = F.grow && F.grow.tree;
  if (T && T.cells) boltReplay(F.st, T, n); else boltGrow(F.st, n);
}

/**
 * The flash at time t (s, the game's clock): its leader grown as far as its pace has reached (the breakdown model grown on, as many steps as that takes: so it is the same at any
 * frame rate), its strokes. Returns F.ph: { phase ('pre', 'leader', 'stroke'), front (0..1 of the strike's steps the leader has reached), k (the struck path's light now), flash
 * (how much it lights the cloud round it now, 0..1+), struck (true the frame the first stroke lands) }, or null once it's over (F.over).
 */
export function flashStep(F, t, budget = 4000) {
  if (F.born == null) F.born = t;
  const age = t - F.born, P = F.plan;
  let struck = false;
  if (F.strikeAt == null || t < F.strikeAt) {
    // the leader's pace in steps; grow the model at least that far (and a little ahead, so a slow frame later costs less)
    // (the model grown a share a frame: during the glow before it up to half its steps, then on to the end at most GROW_STEPS a frame (more only to keep up with the leader's
    // pace), so its cost is spread over the frames and the leader can be drawn from early on)
    const want = Math.max(0, (age - P.pre) * F.rate), st = F.st;
    // (with the worker still out during the glow, the steps are owed, the count kept as if taken: nothing of the tree shows before the leader; paid once its tree is in, or as
    // the leader starts. F.grow.tree is the tree boltGrow would grow, so each frame's tree is as before)
    // (owed only for the flash's first two frames, the costliest of its growth (its first 30 steps relax the field four times over); a worker slower than that (a machine whose
    // cores are all busy) is caught up 20 steps a frame on top of the frame's own, so a late answer never piles the glow's whole growth into one frame)
    F.calls = (F.calls || 0) + 1;
    const Gw = F.grow, tree = !!(Gw && Gw.tree), waiting = !!(Gw && Gw.wait);
    if (F.owe && (tree || age >= P.pre || !waiting)) { const o = F.owe; F.owe = 0; growSome(F, o); }
    else if (F.owe && F.calls > 2) { const o = Math.min(F.owe, 20); F.owe -= o; growSome(F, o); }
    const owing = waiting && !tree && age < P.pre && F.calls <= 2, at = () => st.step + (F.owe || 0);
    const ahead = age < P.pre ? Math.max(30, (age / P.pre) * 0.5 * KINDS[F.kind].estSteps) : Infinity, cap = Math.max(KINDS[F.kind].grow ?? GROW_STEPS, want - at() + 30);
    let n = 0;
    while (!st.done && at() < ahead && n < Math.min(cap, budget)) { if (owing) F.owe += 10; else growSome(F, 10); n += 10; }
    if (st.done && !F.segs) layOut(F);
    if (F.segs && want >= F.hitStep) { if (F.strikeAt == null) { F.strikeAt = F.born + P.pre + F.hitStep / F.rate; struck = true; } }
    else {
      const front = F.segs ? want / F.hitStep : Math.min(0.98, want / Math.max(1, st.step + 40));
      // (a walking flash: the recoils re-lighting the path behind its tip as it goes)
      const kc = F.kc && age >= P.pre ? recoilAt(F.kc, age - P.pre) : null;
      F.ph = { phase: age < P.pre ? 'pre' : 'leader', front, k: 0, flash: age < P.pre ? 0.12 * (age / P.pre) : 0.12 + 0.1 * front + (kc ? 0.8 * kc.k : 0), struck: false, ks: null, residual: 0, dt: null, kc: kc ? kc.k : 0, kw: kc ? kc.w : 0 };
      return F.ph;
    }
  }
  const dt = t - F.strikeAt;
  if (dt > P.end) { F.over = true; F.ph = null; return null; }
  F.over = false;
  // each stroke's light now, and the continuing glow
  const ks = new Float32Array(P.strokes.length);
  let k = 0, lastT = 0;
  P.strokes.forEach((s, i) => {
    if (dt < s.t) return;
    const a = dt - s.t;
    ks[i] = s.peak * Math.exp(-a / STROKE_TAU) + (a < s.cc ? s.ccK * (1 - a / s.cc) : 0);
    k += ks[i]; lastT = s.t;
  });
  const residual = 0.05 * Math.exp(-(dt - lastT) / 0.12); // (the channel still warm between strokes: dim, not gone)
  F.ph = { phase: 'stroke', front: 1, k, flash: Math.min(F.kind === 'super' ? 2 : 1.2, k), struck, ks, residual, dt };
  return F.ph;
}

/** Whether stroke i lights branch b again (the first lights them all; later ones a share, each its own, some new each time). */
const relit = (F, i, b) => i === 0 || h01(F.seed, b, i * 31 + 5) < F.plan.strokes[i].frac;

/**
 * A stretch's light now (o: its offset into F.segs), before the processor's beading: the leader's faint channel and bright tip, a stroke's struck path, a branch by the strokes
 * that light it. ph: F.ph; lead: s the leader takes. -1 where the leader has not reached it yet.
 */
function litOf(F, o, ph, lead) {
  const S = F.segs, t = S[o + 6], cur = S[o + 7], onMain = S[o + 8] > 0.5, br = S[o + 9];
  let L;
  if (ph.phase !== 'stroke') {
    if (t > ph.front) return -1;
    // (the leader: a faint channel, its tips bright for the step just taken)
    L = (0.07 + 0.5 * Math.exp(-((ph.front - t) * lead) / 0.03)) * (0.45 + 0.55 * Math.sqrt(cur));
    if (ph.kc > 0.01 && t > ph.front - ph.kw) L += ph.kc * (0.35 + 0.65 * Math.sqrt(cur)); // (a recoil re-lighting the path just walked)
  } else if (onMain) L = ph.k + ph.residual;
  else {
    L = 0;
    for (let i = 0; i < ph.ks.length; i++) if (ph.ks[i] > 0.004 && relit(F, i, br)) L += ph.ks[i] * (i === 0 ? 1 : 0.8);
    L = L * (0.25 + 0.75 * cur) + ph.residual * 0.3 * cur;
  }
  return L;
}
/** A stretch's half-width (m): the struck path's 5, a branch's by its current. */
const hwOf = (S, o) => (S[o + 8] > 0.5 ? 5 : 1.5 + 3 * S[o + 7]);

/**
 * Each stretch of the flash as it shows now: fn(seg offset into F.segs, light (0..~1.6, HDR-ish), half-width (m)). The leader: the stretches it has reached faint, the newest
 * (its tip) brighter; a stroke: the struck path by the strokes' light, a branch by the strokes that light it, thinner by its current. Returns how many it called. (The
 * processor's picture: each stretch its own line, beaded. The card draws the channel as one ribbon instead: packFlashes.)
 */
export function eachLit(F, fn) {
  const ph = F.ph, S = F.segs;
  if (!ph || !S) return 0;
  let n = 0;
  const lead = F.hitStep / F.rate; // (s the leader takes)
  for (let o = 0; o < S.length; o += SEG) {
    let L = litOf(F, o, ph, lead);
    if (L < 0) continue;
    // (brightness beaded along the channel: the kinks and the current's unevenness)
    L *= 0.7 + 0.6 * h01(F.seed, o, 17);
    if (L < 0.006) continue;
    fn(o, L, hwOf(S, o));
    n++;
  }
  return n;
}

/** The point on the struck path a share u (0..1) of the way from where it began, local km. */
export function alongPath(F, u) {
  const p = F.path;
  if (!p || p.length < 2) return p ? p[0] : [0, 0, F.top];
  const x = Math.max(0, Math.min(1, u)) * (p.length - 1), i = Math.min(p.length - 2, Math.floor(x)), f = x - i;
  return [0, 1, 2].map((c) => p[i][c] + (p[i + 1][c] - p[i][c]) * f);
}
/** Where the leader's tip is (local km): the newest cell it has reached on its way (before it is laid out, the newest grown). */
function tipOf(F) {
  const st = F.st, cells = st.cells;
  if (F.segs && F.ph) return alongPath(F, F.ph.front);
  const c = cells[cells.length - 1];
  return cellLocal(F, c);
}

/**
 * The lights the flash puts in the cloud now (body-fixed km), for the march: [{ p, range (km), k }]. Before the strike its glow where it began, then the leader's tip; in a
 * stroke up to four along the struck path, as wide as its kind's light reaches (the cloud's scattering spreads it: a deep flash a wide glow).
 */
export function lightsOf(F) {
  const ph = F.ph, K = KINDS[F.kind], out = [];
  if (!ph) return out;
  if (ph.phase !== 'stroke') {
    const at = ph.phase === 'pre' || !F.st.cells.length ? cellLocal(F, F.st.cells[0]) : tipOf(F);
    out.push({ p: toBody(F, at), range: K.light * 0.8, k: ph.flash * K.bright });
    // (a walking flash: the cloud lit in a band moving with it, brighter where a recoil runs back along the path)
    if (K.walk && F.segs && ph.phase === 'leader') for (const back of [0.5, 1]) {
      const u = Math.max(0, ph.front - back * Math.max(0.06, ph.kw));
      out.push({ p: toBody(F, alongPath(F, u)), range: K.light * 1.4 + 0.03 * Math.min(F.len, 80), k: (0.1 + ph.kc) * K.bright * 0.9 });
    }
    return out;
  }
  const k = (ph.k + ph.residual) * K.bright;
  if (k < 0.004) return out;
  for (const u of [0.12, 0.38, 0.62, 0.88]) out.push({ p: toBody(F, alongPath(F, u)), range: 1.4 * K.light + 0.08 * F.len, k: k * 0.9 });
  // the lampshade: the march scatters the light once, but light deep in a deck random-walks out through it, coming out of its top as a soft spot about as wide as it came
  // from deep (RESEARCH.md: Galileo's 45-80 km spots from ~75 km down). So a flash under the main deck's top puts a spot there, and a deep one another on the lower deck's top.
  // (a superbolt's spot is wider still: its light, a thousand times a deep flash's, still shows far out where the scattered light has thinned: the whole deck lit from below)
  const big = F.kind === 'super', mid = alongPath(F, 0.5), spot = (h, kk) => {
    const depth = h - mid[2];
    if (depth > 0.5) out.push({ p: toBody(F, [mid[0], mid[1], h]), range: big ? Math.min(90, Math.max(20, 1.3 * depth)) : Math.min(60, Math.max(8, 0.75 * depth)), k: kk * Math.min(1, 8 / depth) ** 0.35 });
  };
  spot(F.tops, k * 0.55);
  if (F.kind === 'deep' || F.kind === 'gap' || big) spot(F.lowTop, k * 0.7);
  return out;
}

/** The struck path's ends (body-fixed km): the line the models' pass lights a hull by. */
export function lineOf(F) {
  const a = F.path ? F.path[0] : cellLocal(F, F.st.cells[0]), b = F.path ? F.path[F.path.length - 1] : tipOf(F);
  return [toBody(F, a), toBody(F, b)];
}

/**
 * Its thunder, from the channel as it lies (its cells, the struck path at full weight, the branches less) at its true distances from the eye OB (body-fixed km): lightning.js
 * thunderFrom; null if all of it is past hearing (HEAR_KM).
 */
export function thunderOf3d(F, OB, c = SOUND_KMS) {
  if (!F.cellsP) return null;
  const cells = F.st.cells, P = F.cellsP.map((q) => toBody(F, q)), segs = [];
  for (let i = 1; i < cells.length; i++) {
    const a = P[i], b = P[cells[i].parent], m = [(a[0] + b[0]) / 2 - OB[0], (a[1] + b[1]) / 2 - OB[1], (a[2] + b[2]) / 2 - OB[2]];
    segs.push({ d: Math.hypot(m[0], m[1], m[2]), L: Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), w: F.st.main.has(i) ? 1 : 0.22 });
  }
  if (!segs.length || Math.min(...segs.map((s) => s.d)) > HEAR_KM) return null;
  const th = thunderFrom(segs, c);
  if (F.kind === 'super') {
    // (a superbolt's: a long, deep roll. Louder for its energy; no crack (the high notes lost over km of cloud); lower; and a long tail after the channel's last arrival, the
    // roll echoing between the decks; heard no farther than any other (HEAR_KM, under 30 s), so the sound's own limit is kept)
    const n = th.bins.length, tail = Math.max(200, Math.round(n * 0.6)), bins = new Float32Array(n + tail);
    bins.set(th.bins);
    for (let i = 0; i < tail; i++) bins[n + i] = Math.max(0.12, bins[n - 1] || 0) * Math.exp(-i / (tail * 0.35)) * (0.8 + 0.2 * Math.sin(i * 0.37 + F.seed));
    return { ...th, bins, dur: bins.length * (th.dur / n), crack: th.crack * 0.15, loud: Math.min(1, th.loud * 2.5 + 0.15), lp: Math.min(th.lp, 110), super: true };
  }
  // (a walking flash's: a long rolling rumble, its arrivals spread over the channel's length; the crack softened, the high notes lost along it)
  if (KINDS[F.kind].walk) return { ...th, crack: th.crack * 0.35, lp: Math.min(th.lp, 700), walk: true };
  return th;
}

/** The nearest the struck path comes to the eye (km), for how much the flash lights the air round you. */
export function nearestKm(F, OB) {
  let best = Infinity;
  const q = [0, 0, 0];
  for (let i = 0; i <= 8; i++) {
    toBody(F, alongPath(F, i / 8), q);
    best = Math.min(best, Math.hypot(q[0] - OB[0], q[1] - OB[1], q[2] - OB[2]));
  }
  return best;
}

/**
 * The ribbon the card draws each channel as (packFlashes; docs/lightning/README.md "The channel as a ribbon"). px: the finest kink on the picture (px: each stretch halved
 * until its pieces are about this long, so no straight piece shows at any distance); m: the finest kink in meters (high-speed photographs: a channel turns every ~10 m, tens of
 * meters for a leader's steps); jag: a halving's sideways push, a share of the piece's length (a mean turn of ~16 degrees at each kink, as measured); glowPx: the glow's pieces
 * about this long (the scattered light does not follow the finest kinks); budget: the most core pieces a frame (past it every stretch halved once less); levels: the most
 * halvings; bright: the light's unevenness along a channel (its slow and quick parts, km) and how much; cool: s for the channel's afterglow to turn from white-blue to red.
 */
/**
 * Which look the card's lightning has. real true (the default since the owner's "the lightning, whatever makes it more real", 2027-01-02; ?bolt=real): the research's
 * look (RIBBON: kinks at every scale, smooth light along the channel, core and glow, diffuse in cloud, the afterglow; gpu-lightning-draw.js FLASH_REAL). real false
 * (?bolt=classic, for comparison): the earlier look (one piece a stretch, each stretch's own brightness, the old core and glow), joined as one ribbon, so no dot at a kink.
 */
export const BOLT = { real: true };
try { const b = new URLSearchParams((globalThis.location && globalThis.location.search) || '').get('bolt'); if (b === 'classic') BOLT.real = false; else if (b === 'real') BOLT.real = true; } catch { /* no address */ }

export const RIBBON = { px: 4, m: 8, jag: 0.2, glowPx: 14, budget: 1800, levels: 7, bright: { slowKm: 0.45, fastKm: 0.08, slow: 0.28, fast: 0.12 }, cool: 0.03 };

const RB = { ord: new Int32Array(8192), lv: new Uint8Array(8192), L: new Float32Array(8192), fl: new Int32Array(8192), pts: new Float64Array(3 * 257), cam: new Float64Array(3 * 257), lp: new Float64Array(257), hp: new Float64Array(257), glow: null };
/** A 32-bit hash of two integers. */
const h32 = (a, b) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; };
/** Smooth value noise along a line, -1..1. */
function noise1(x, s) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f), a = h32(i, s) / 4294967296; return 2 * (a + (h32(i + 1, s) / 4294967296 - a) * u) - 1; }
/** A flash's warmth now (ribbon-rows.js plane 1): how much of its light is the cooling channel's (the residual glow and half the continuing current) rather than a fresh stroke's. */
function warmOf(F) {
  const ph = F.ph;
  if (!ph || ph.phase !== 'stroke' || !ph.ks) return 0;
  let fresh = 0, lastT = 0;
  F.plan.strokes.forEach((s, i) => { if (ph.dt >= s.t) { fresh += s.peak * Math.exp(-(ph.dt - s.t) / STROKE_TAU); lastT = s.t; } });
  const tot = ph.k + ph.residual;
  if (!(tot > 1e-4)) return 0;
  const cool = Math.max(0, Math.min(1, (tot - fresh) / tot - 0.5 * Math.max(0, ph.k - fresh) / tot));
  return cool * (1 - Math.exp(-(ph.dt - lastT) / RIBBON.cool));
}

/**
 * The flashes' channels for the card (gpu-lightning-draw.js), in the camera's own axes and meters: view { OB (the eye, body-fixed km), f, r, u (the camera's axes, body-fixed),
 * focal (px; none given, the pieces are halved by their length alone: the same from any view), tx, ty (the picture's half-width and half-height over the focal length: pieces wholly off the picture to one side are left out; none given, none left out) }.
 * 8 floats a row: a (x right, y up, z ahead, m), half-width at a (m); b, light at b; and the side rows (ribbon-rows.js extOf: the pieces before and after, the light at a, the
 * warmth, the half-width at b). Each channel laid as chains end to end (layOut's chainOf), each stretch halved with seeded sideways pushes (fixed on the channel, so it does not
 * crawl as you move) until its pieces are RIBBON.px on the picture or RIBBON.m long; the light smooth along it (each joint's the mean of its two stretches', times a slow
 * unevenness along the channel that each stroke redraws), a branch's fading in from its fork. Rows [0, nC) the cores (the finest pieces), [nC, n) the glows (coarser).
 * That is BOLT.real's; the classic look (the default) keeps one piece a stretch, each stretch's own brightness (blended through its joints), no warmth and no glow rows (the
 * card draws the glow on the cores' pieces, as before), joined and faded in at the forks the same way.
 * Returns { data, n, nC }.
 */
export function packFlashes(flashes, view, out = new Float32Array(4096 * 8), cap = 4096) {
  const real = BOLT.real, { OB, f, r, u } = view, Fc = view.focal || 0, tx = view.tx || Infinity, ty = view.ty || Infinity, Rb = RIBBON;
  const E = extOf(out);
  // pass 1: each lit stretch's light and how many halvings it needs
  let m = 0, total = 0;
  const live = [];
  for (let fi = 0; fi < flashes.length; fi++) {
    const F = flashes[fi];
    if (!F || !F.b3 || !F.segs || !F.ph || !F.chain) continue;
    const d0 = [F.C[0] - OB[0], F.C[1] - OB[1], F.C[2] - OB[2]];
    const cam = (ax) => [ax[0] * r[0] + ax[1] * r[1] + ax[2] * r[2], ax[0] * u[0] + ax[1] * u[1] + ax[2] * u[2], ax[0] * f[0] + ax[1] * f[1] + ax[2] * f[2]];
    const X = { F, c0: cam(d0), ce: cam(F.e), cs: cam(F.s), cn: cam(F.n), warm: real ? warmOf(F) : 0, si: 0, from: m };
    if (F.ph.ks) for (let i = 0; i < F.ph.ks.length; i++) if (F.ph.dt >= F.plan.strokes[i].t) X.si = i;
    live.push(X);
    const S = F.segs, ord = F.chain.order, lead = F.hitStep / F.rate, c0 = X.c0, ce = X.ce, cs = X.cs, cn = X.cn;
    for (let j = 0; j < ord.length; j++) {
      if (m >= RB.ord.length) break;
      const o = ord[j] * SEG, L = real ? litOf(F, o, F.ph, lead) : litOf(F, o, F.ph, lead) * (0.7 + 0.6 * h01(F.seed, o, 17)); // (classic: each stretch's own brightness, as eachLit's; blended through its joints below)
      RB.ord[m] = j; RB.L[m] = L; RB.fl[m] = fi; RB.lv[m] = 255;
      if (L >= 0.006) {
        // (where its ends fall on the picture: m from the eye)
        const ax = (c0[0] + ce[0] * S[o] + cs[0] * S[o + 1] + cn[0] * S[o + 2]), ay = (c0[1] + ce[1] * S[o] + cs[1] * S[o + 1] + cn[1] * S[o + 2]), az = (c0[2] + ce[2] * S[o] + cs[2] * S[o + 1] + cn[2] * S[o + 2]);
        const bx = (c0[0] + ce[0] * S[o + 3] + cs[0] * S[o + 4] + cn[0] * S[o + 5]), by = (c0[1] + ce[1] * S[o + 3] + cs[1] * S[o + 4] + cn[1] * S[o + 5]), bz = (c0[2] + ce[2] * S[o + 3] + cs[2] * S[o + 4] + cn[2] * S[o + 5]);
        const lenKm = Math.hypot(bx - ax, by - ay, bz - az), nz = 0.002;
        let lv = 0, keep = true;
        if (az < nz && bz < nz) keep = false;
        else if (az > nz && bz > nz) {
          const xa = ax / az, ya = ay / az, xb = bx / bz, yb = by / bz, mx = tx * 1.25 + lenKm * 0.3 / Math.min(az, bz), my = ty * 1.25 + lenKm * 0.3 / Math.min(az, bz);
          if ((xa > mx && xb > mx) || (xa < -mx && xb < -mx) || (ya > my && yb > my) || (ya < -my && yb < -my)) keep = false;
          lv = Fc ? Math.ceil(Math.log2(Math.max(1, (Fc * Math.hypot(xa - xb, ya - yb)) / Rb.px))) : Rb.levels;
        } else lv = Rb.levels;
        if (keep) {
          lv = real ? Math.max(0, Math.min(lv, Rb.levels, Math.floor(Math.log2(Math.max(1, (lenKm * 1000) / Rb.m))))) : 0; // (classic: one piece a stretch)
          RB.lv[m] = lv; total += 1 << lv;
        }
      }
      m++;
    }
    X.to = m;
  }
  // (over the budget: every stretch halved as many times less as it takes)
  const drop = total > Rb.budget ? Math.ceil(Math.log2(total / Rb.budget)) : 0;
  // pass 2: the rows, the cores here, the glows beside (copied after the cores)
  const glowCap = Math.max(256, cap >> 1);
  if (!RB.glow || RB.glow.length < glowCap * 8) RB.glow = new Float32Array(glowCap * 8);
  const G = RB.glow, GE = extOf(G);
  let n = 0, ng = 0;
  const P = RB.pts, Q = RB.cam, Lp = RB.lp, Hp = RB.hp, EO = extOf(out), capO = capOf(out), capG = capOf(G), kj = 2 * Rb.jag, Bk = Rb.bright;
  const gsL = Math.max(0, Math.round(Math.log2(Rb.glowPx / Rb.px)));
  // (a row: a, b from the points i0 and i1 (camera m), the light and width at each end, its warmth, straight into the rows and their side planes)
  const put = (buf, Eb, cp, row, i0, i1, warm) => {
    const w = row * 8, e = row * 4, a3 = i0 * 3, b3 = i1 * 3;
    buf[w] = Q[a3]; buf[w + 1] = Q[a3 + 1]; buf[w + 2] = Q[a3 + 2]; buf[w + 3] = Hp[i0];
    buf[w + 4] = Q[b3]; buf[w + 5] = Q[b3 + 1]; buf[w + 6] = Q[b3 + 2]; buf[w + 7] = Lp[i1];
    Eb[e + 3] = Lp[i0]; Eb[cp * 4 + e + 3] = warm; Eb[cp * 8 + e] = Hp[i1];
  };
  for (const X of live) {
    const { F, c0, ce, cs, cn, warm, si } = X, S = F.segs, ch = F.chain, nSeed = (F.seed * 31 + si * 7919) | 0;
    for (let k = X.from; k < X.to; k++) {
      if (RB.lv[k] === 255) continue;
      const j = RB.ord[k], o = ch.order[j] * SEG, L = RB.L[k];
      // (its joints' light: the mean of the two stretches' where the chain goes on lit, its own where it ends; nothing at a fork, where a branch leaves its parent)
      const prevLit = ch.start[j] === 0 && k > X.from && RB.lv[k - 1] !== 255, nextLit = k + 1 < X.to && ch.start[RB.ord[k + 1]] === 0 && RB.lv[k + 1] !== 255;
      const hw = hwOf(S, o);
      const La = ch.start[j] === 2 ? 0 : prevLit ? 0.5 * (RB.L[k - 1] + L) : L, Lb = nextLit ? 0.5 * (RB.L[k + 1] + L) : L;
      const hwa = prevLit ? 0.5 * (hwOf(S, ch.order[RB.ord[k - 1]] * SEG) + hw) : hw, hwb = nextLit ? 0.5 * (hwOf(S, ch.order[RB.ord[k + 1]] * SEG) + hw) : hw;
      // (the stretch halved lv times: each middle pushed sideways, seeded by the stretch and the piece, so the same kinks at any distance, finer ones added as you near)
      const lv = Math.max(0, RB.lv[k] - drop), N = 1 << lv, key = (F.seed * 977 + ch.order[j]) | 0;
      P[0] = S[o]; P[1] = S[o + 1]; P[2] = S[o + 2]; P[N * 3] = S[o + 3]; P[N * 3 + 1] = S[o + 4]; P[N * 3 + 2] = S[o + 5];
      for (let l = 0; l < lv; l++) {
        const step = N >> l, half = step >> 1;
        for (let i = 0; i < N; i += step) {
          const i0 = i * 3, i1 = (i + step) * 3, im = (i + half) * 3;
          const dx = P[i1] - P[i0], dy = P[i1 + 1] - P[i0 + 1], dz = P[i1 + 2] - P[i0 + 2], dl2 = dx * dx + dy * dy + dz * dz || 1e-18, dl = Math.sqrt(dl2);
          const h = h32(key, (1 << l) + i / step);
          let rx = (h & 1023) / 1023 - 0.5, ry = ((h >>> 10) & 1023) / 1023 - 0.5, rz = ((h >>> 20) & 1023) / 1023 - 0.5;
          const along = (rx * dx + ry * dy + rz * dz) / dl2;
          rx -= along * dx; ry -= along * dy; rz -= along * dz;
          P[im] = (P[i0] + P[i1]) / 2 + rx * kj * dl; P[im + 1] = (P[i0 + 1] + P[i1 + 1]) / 2 + ry * kj * dl; P[im + 2] = (P[i0 + 2] + P[i1 + 2]) / 2 + rz * kj * dl;
        }
      }
      // (each point on the camera's axes, its light (smooth along the channel: the joints' light between, times the channel's slow and quick unevenness, redrawn each stroke)
      // and its width)
      const arc0 = ch.arc[j], lenKm = Math.hypot(S[o + 3] - S[o], S[o + 4] - S[o + 1], S[o + 5] - S[o + 2]);
      for (let i = 0; i <= N; i++) {
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], u01 = i / N, arc = arc0 + lenKm * u01;
        Q[i * 3] = (c0[0] + ce[0] * x + cs[0] * y + cn[0] * z) * 1000; Q[i * 3 + 1] = (c0[1] + ce[1] * x + cs[1] * y + cn[1] * z) * 1000; Q[i * 3 + 2] = (c0[2] + ce[2] * x + cs[2] * y + cn[2] * z) * 1000;
        Lp[i] = (La + (Lb - La) * u01) * (real ? Math.max(0.2, 0.86 + Bk.slow * noise1(arc / Bk.slowKm, nSeed) + Bk.fast * noise1(arc / Bk.fastKm, nSeed + 1)) : 1);
        Hp[i] = hwa + (hwb - hwa) * u01;
      }
      // the cores: every piece; the glows: every fourth joint (the pieces ~RIBBON.glowPx on the picture)
      for (let i = 0; i < N && n < cap; i++) put(out, EO, capO, n++, i, i + 1, warm);
      const gs = 1 << Math.min(lv, gsL);
      if (real) for (let i = 0; i < N && ng < glowCap; i += gs) put(G, GE, capG, ng++, i, i + gs, warm); // (classic: the glow on the cores' own pieces, as it was: gpu-lightning-draw.js)
    }
  }
  const nC = n;
  linkRows(out, 0, nC);
  linkRows(G, 0, ng);
  // (the glows after the cores, their side rows with them)
  const ng2 = Math.min(ng, cap - nC);
  out.set(G.subarray(0, ng2 * 8), nC * 8);
  for (let pl = 0; pl < 3; pl++) E.set(GE.subarray(pl * capG * 4, pl * capG * 4 + ng2 * 4), pl * capO * 4 + nC * 4);
  return { data: out, n: nC + ng2, nC };
}
