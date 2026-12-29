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
import { boltStart, boltGrow, thunderFrom, SOUND_KMS } from './lightning.js';
import { tlePlan } from './tle3d.js';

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
  const span = K.span[0] + (K.span[1] - K.span[0]) * Rn();
  let top, len = span, tilt = (Rn() - 0.5) * 0.5;
  if (kind === 'crawl') top = base - 0.9 + 1.5 * Rn(); // (the level it runs at: along the deck's base, now under it, now in it)
  else if (kind === 'intra') { top = deck.mid + deck.up * 0.2 + deck.down * 0.2 * Rn(); tilt = (Rn() - 0.5) * 1.4; }
  else if (kind === 'down') {
    top = base + 2.5 + 1.5 * Rn();
    const toWater = water && Rn() < 0.22, foot = toWater ? water.mid + water.up * 0.4 : low.mid + low.up * (0.2 + 0.4 * Rn());
    len = top - foot;
  } else top = (water ? water.mid + water.up * 0.5 : low.mid) + 0.2 * span * Rn(); // (within the water cloud)
  const eta = G.eta[0] + (G.eta[1] - G.eta[0]) * Rn();
  const st = boltStart({ w: G.w, h: G.h, eta, mode: G.mode, seed: (seed * 131 + 7) >>> 0, maxSteps: G.maxSteps });
  const plan = flashPlan(kind, seed);
  const lead = len / K.speed; // (s: the leader's crossing, at its speed)
  const F = { b3: true, kind, seed, C, n, e, s, top, len, tilt, tops: deck.mid + 0.45 * deck.up, lowTop: low.mid + 0.5 * low.up, st, plan, rate: K.estSteps / lead, grown: 0, segs: null, cells: null, strikeAt: null, wander: 0.12 * len, born: null };
  // (the sprites and elves a big one sets off high over it, tle3d.js: planned now from its own seed, the flash kept alive until the last has faded)
  F.hk = B.k || 1;
  F.night = Ld ? Math.max(0, Math.min(1, (0.08 - (n[0] * Ld[0] + n[1] * Ld[1] + n[2] * Ld[2])) / 0.16)) : 1;
  F.tle = tlePlan(F, tle);
  for (const ev of F.tle) plan.end = Math.max(plan.end, ev.at + ev.end);
  return F;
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
  const hitStep = Math.max(1, F.st.hit >= 0 ? cells[F.st.hit].step : cells[N - 1].step), out = [];
  for (let i = 1; i < N; i++) {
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
  // (the struck path from where it began to where it struck, in order: for the lights along it and the models' line)
  const path = [];
  for (let i = st.hit >= 0 ? st.hit : N - 1; i >= 0; i = cells[i].parent) path.push(P[i]);
  F.path = path.reverse();
  F.cellsP = P;
}
/** A local point (along e, s, and height over the 1 bar level) as body-fixed km. */
export function toBody(F, q, out = [0, 0, 0]) {
  for (let i = 0; i < 3; i++) out[i] = F.C[i] + F.e[i] * q[0] + F.s[i] * q[1] + F.n[i] * q[2];
  return out;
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
    const ahead = age < P.pre ? Math.max(30, (age / P.pre) * 0.5 * KINDS[F.kind].estSteps) : Infinity, cap = Math.max(GROW_STEPS, want - st.step + 30);
    let n = 0;
    while (!st.done && st.step < ahead && n < Math.min(cap, budget)) { boltGrow(st, 10); n += 10; }
    if (st.done && !F.segs) layOut(F);
    if (F.segs && want >= F.hitStep) { if (F.strikeAt == null) { F.strikeAt = F.born + P.pre + F.hitStep / F.rate; struck = true; } }
    else {
      const front = F.segs ? want / F.hitStep : Math.min(0.98, want / Math.max(1, st.step + 40));
      F.ph = { phase: age < P.pre ? 'pre' : 'leader', front, k: 0, flash: age < P.pre ? 0.12 * (age / P.pre) : 0.12 + 0.1 * front, struck: false, ks: null, residual: 0, dt: null };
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
 * Each stretch of the flash as it shows now: fn(seg offset into F.segs, light (0..~1.6, HDR-ish), half-width (m)). The leader: the stretches it has reached faint, the newest
 * (its tip) brighter; a stroke: the struck path by the strokes' light, a branch by the strokes that light it, thinner by its current. Returns how many it called.
 */
export function eachLit(F, fn) {
  const ph = F.ph, S = F.segs;
  if (!ph || !S) return 0;
  let n = 0;
  const lead = F.hitStep / F.rate; // (s the leader takes)
  for (let o = 0; o < S.length; o += SEG) {
    const t = S[o + 6], cur = S[o + 7], onMain = S[o + 8] > 0.5, br = S[o + 9];
    let L;
    if (ph.phase !== 'stroke') {
      if (t > ph.front) continue;
      // (the leader: a faint channel, its tips bright for the step just taken)
      L = (0.07 + 0.5 * Math.exp(-((ph.front - t) * lead) / 0.03)) * (0.45 + 0.55 * Math.sqrt(cur));
    } else if (onMain) L = ph.k + ph.residual;
    else {
      L = 0;
      for (let i = 0; i < ph.ks.length; i++) if (ph.ks[i] > 0.004 && relit(F, i, br)) L += ph.ks[i] * (i === 0 ? 1 : 0.8);
      L = L * (0.25 + 0.75 * cur) + ph.residual * 0.3 * cur;
    }
    // (brightness beaded along the channel: the kinks and the current's unevenness)
    L *= 0.7 + 0.6 * h01(F.seed, o, 17);
    if (L < 0.006) continue;
    fn(o, L, (onMain ? 5 : 1.5 + 3 * cur));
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
  if (F.kind === 'deep' || big) spot(F.lowTop, k * 0.7);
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
 * The flashes' stretches for the card (gpu-lightning-draw.js), in the camera's own axes and meters: view { OB (the eye, body-fixed km), f, r, u (the camera's axes, body-fixed) }.
 * 8 floats a stretch: a (x right, y up, z ahead, m), half-width (m); b, light. Returns { data, n }.
 */
export function packFlashes(flashes, view, out = new Float32Array(4096 * 8), cap = 4096) {
  let n = 0;
  const { OB, f, r, u } = view, A = [0, 0, 0], Bv = [0, 0, 0];
  for (const F of flashes) {
    if (!F || !F.b3 || !F.segs || !F.ph) continue;
    // (the flash's place off the eye in float64, then each stretch's local km: no precision lost at the giant's size)
    const d0 = [F.C[0] - OB[0], F.C[1] - OB[1], F.C[2] - OB[2]];
    const cam = (ax) => [ax[0] * r[0] + ax[1] * r[1] + ax[2] * r[2], ax[0] * u[0] + ax[1] * u[1] + ax[2] * u[2], ax[0] * f[0] + ax[1] * f[1] + ax[2] * f[2]];
    const c0 = cam(d0), ce = cam(F.e), cs = cam(F.s), cn = cam(F.n), S = F.segs;
    const place = (o, q) => { for (let i = 0; i < 3; i++) q[i] = (c0[i] + ce[i] * S[o] + cs[i] * S[o + 1] + cn[i] * S[o + 2]) * 1000; return q; };
    eachLit(F, (o, L, hw) => {
      if (n >= cap) return;
      place(o, A); place(o + 3, Bv);
      const w = n * 8;
      out[w] = A[0]; out[w + 1] = A[1]; out[w + 2] = A[2]; out[w + 3] = hw;
      out[w + 4] = Bv[0]; out[w + 5] = Bv[1]; out[w + 6] = Bv[2]; out[w + 7] = L;
      n++;
    });
  }
  return { data: out, n };
}
