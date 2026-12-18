// A city's streets, stage S: the street grid made into streets. Every cell of the grid (an intersection and the two street segments and the block that start at it) is generated on demand and
// cached: the road surface (asphalt, curbs, sidewalks, zebra crossings, stop lines, lane markings, medians with planting on arterials, tactile curb ramps), the green (grass verges, hedges, park
// lawns with paths and plazas, street trees by district and climate, planters), the furniture (streetlights with warm or cool lamp pools, benches, bins, trash and litter, bus stops with shelters, vending
// machines, food stalls and carts, bollards, signposts and street name signs in mixed scripts, hydrants, manholes, utility boxes), and parked cars and scooters in the bays the buildings leave.
// Pure and deterministic: a cell depends on the plan and its seed alone, so the same cell comes out the same in Node (the tests) and in the game. The card draws them (gpu-street-draw.js): each
// cell's records are uploaded once and drawn instanced, in three layers (big, small within SMALL_R of the eye, and the lamp pools), the night's lights switched by a uniform. Nothing is read back.
//
// A street's cross-section, from its middle line (m): the lanes' middles at 4.5, the carriageway out to ROAD (6.0), the curb, the sidewalk from 6.2 to EDGE (9.0, the block's edge), where the
// furniture stands (8.3) and the people walk (7.2, life.js). A cell's `slots` are the things people use (a bench's seats, a stall's counter and queue, a stop's shelter, a bin, a door's smoking
// place, the lawn): people.js sends each person to one by the hour and the clock. Records are the life pass's: 12 floats (x, y, z, yaw, sx, sy, sz, kind, r, g, b, glow).
import { strHash } from '../render/gfx.js';
import { BLOCK, DISTRICT } from './gen.js';
import { placesOf, streetGraph } from './life.js';
import { signFor } from './signs.js';

export const ST = { ROAD: 6.0, WALK0: 6.2, EDGE: 9.0, LANE: 4.5, FURN: 8.3, WALKER: 7.2, Z: 0.3, SIDEWALK_H: 0.17, SEG0: 9, SEG1: 87, PITCH: 96, ARTERIAL: 4 };
export const REC = 12;
/** The reaches (m) of the layers, from the eye, and the caps. */
export const STREET = { BIG_R: 300, SMALL_R: 170, LITTER_R: 120, CELL_R: 70, MAX_CELLS: 60, CACHE: 200 };
/** The kinds of record the street shader knows (the life shader's: 0 a lit box, 2 a light) and its own. */
export const KIND = { solid: 0, light: 2, pool: 3, dash: 4, zebra: 5, puddle: 6, sign: 1000 };
export const lat = (c) => 96 * c + 48;
const idxOf = (v) => Math.round((v - 48) / 96);
const mod = (a, n) => ((a % n) + n) % n;
const H = (a, b = 0, c = 0, d = 0) => { let h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519) ^ Math.imul(d | 0, 3266489917)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0; return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
const smooth = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
const rgb = (r, g, b) => [r / 255, g / 255, b / 255];
const C = {
  asphalt: rgb(34, 36, 42), walk: rgb(150, 148, 142), curb: rgb(196, 192, 182), mark: rgb(228, 228, 218), yellow: rgb(232, 190, 50), tactile: rgb(222, 178, 40), stone: rgb(120, 116, 110), soil: rgb(66, 48, 38),
  grass: rgb(66, 112, 54), hedge: rgb(40, 92, 52), trunk: rgb(84, 60, 42), steel: rgb(70, 74, 82), dark: rgb(26, 28, 34), bin: rgb(52, 90, 70), hyd: rgb(200, 40, 34), util: rgb(96, 110, 100), path: rgb(172, 160, 138),
  glass: rgb(150, 205, 225), bus: rgb(40, 90, 150), stallRoof: [rgb(220, 70, 60), rgb(60, 150, 190), rgb(230, 190, 60), rgb(90, 180, 110), rgb(200, 90, 150)], water: rgb(70, 150, 190),
};
const LAMP = { cool: rgb(170, 215, 255), warm: rgb(255, 176, 92), white: rgb(255, 236, 200), sodium: rgb(255, 150, 50) };
const LITTER = [rgb(210, 210, 200), rgb(200, 60, 50), rgb(60, 130, 190), rgb(220, 190, 80), rgb(90, 140, 80), rgb(150, 110, 70)];
const CAR_COL = [rgb(205, 205, 210), rgb(36, 38, 46), rgb(168, 40, 38), rgb(40, 90, 150), rgb(210, 170, 60), rgb(90, 96, 104), rgb(20, 120, 110), rgb(120, 70, 140)];
const D = DISTRICT;
/** What each district's streets have (spacing in m along a side, chances per side of a segment, items per side of litter). Core: the corporate towers (clean, lit, no litter), mid: the markets, housing: the stacks. */
export const PROFILE = {
  [D.core]: { tree: 17, canopy: 'slim', lamp: 20, lampH: 8.5, bench: 0.35, bin: 26, stall: 0.2, vend: 0.45, hyd: 0.15, util: 0.1, bay: 0, scooter: 0.25, litter: 1.2, verge: 0, hedge: 0, planter: 38, lamps: 'cool', club: 0.28 },
  [D.mid]: { tree: 13, canopy: 'broad', lamp: 22, lampH: 7.5, bench: 0.5, bin: 24, stall: 0.62, vend: 0.6, hyd: 0.2, util: 0.3, bay: 0.6, scooter: 0.5, litter: 7, verge: 2.2, hedge: 0.35, planter: 60, lamps: 'white', club: 0.1 },
  [D.industrial]: { tree: 40, canopy: 'broad', lamp: 28, lampH: 9, bench: 0.08, bin: 40, stall: 0.1, vend: 0.15, hyd: 0.4, util: 0.6, bay: 0.9, scooter: 0.1, litter: 6, verge: 0, hedge: 0, planter: 0, lamps: 'sodium', club: 0 },
  [D.housing]: { tree: 10, canopy: 'broad', lamp: 24, lampH: 7, bench: 0.35, bin: 32, stall: 0.22, vend: 0.3, hyd: 0.25, util: 0.35, bay: 0.8, scooter: 0.4, litter: 5, verge: 1.8, hedge: 0.5, planter: 70, lamps: 'warm', club: 0.04 },
};
PROFILE[D.park] = { ...PROFILE[D.housing], tree: 8, verge: 0, bench: 0.1, stall: 0.05, litter: 2, bay: 0, scooter: 0.1 };

// ───────── the blocks: which district, and where the buildings are ─────────
/** The block (p, q) (centered at 96p, 96q): { dist, park, rects (the buildings' footprints, m) } or undefined past the city's edge or in an empty lot. */
export function blockOf(plan, p, q) {
  let m = plan._blocks;
  if (!m) {
    m = plan._blocks = new Map();
    const at = (x, y) => `${Math.round(x / BLOCK)},${Math.round(y / BLOCK)}`;
    for (const r of plan.recs) {
      const k = at(r.x, r.y); let b = m.get(k); if (!b) m.set(k, (b = { dist: r.dist, park: false, rects: [], hmax: 0 }));
      b.dist = Math.min(b.dist, r.dist); b.rects.push({ x0: r.x - r.w / 2, x1: r.x + r.w / 2, y0: r.y - r.d / 2, y1: r.y + r.d / 2 }); b.hmax = Math.max(b.hmax, r.h + (r.z0 || 0));
    }
    for (const pk of plan.parks) m.set(at(pk.x, pk.y), { dist: D.park, park: true, rects: [], hmax: 0, base: (pk.base || 0) + 0.6 });
  }
  return m.get(`${p},${q}`);
}
const seedOf = (plan) => (plan._sseed ??= strHash(`${plan.seed}:streets`) >>> 0);
/** The climate (what grows): from the seed, unless the plan says. */
export const climateOf = (plan) => plan.climate || ['temperate', 'warm', 'temperate', 'cool'][seedOf(plan) % 4];
const FOLIAGE = { temperate: [rgb(46, 112, 58), rgb(72, 128, 50), rgb(34, 98, 70)], warm: [rgb(56, 140, 70), rgb(90, 150, 60), rgb(40, 120, 80)], cool: [rgb(40, 86, 66), rgb(70, 100, 60), rgb(150, 100, 50)], arid: [rgb(110, 120, 62), rgb(130, 112, 60), rgb(90, 100, 70)] };
/** A tree's kind, size and colors for a district: { form, h, w, col }. */
export function treeFor(plan, dist, r) {
  const cl = climateOf(plan), pal = FOLIAGE[cl] || FOLIAGE.temperate, col = pal[(r() * pal.length) | 0];
  if (dist === D.core) return { form: 'slim', h: 5.2 + 1.6 * r(), w: 1.7, col };
  if (cl === 'warm' && r() < 0.45) return { form: 'palm', h: 6.5 + 2.5 * r(), w: 3.4, col };
  if (cl === 'cool' && r() < 0.5) return { form: 'conifer', h: 6 + 3 * r(), w: 2.8, col: rgb(30, 78, 60) };
  return { form: 'broad', h: 4.8 + 2.4 * r(), w: 2.8 + 1.4 * r(), col };
}

// ───────── writing records ─────────
class Pack {
  constructor() { this.a = []; this.n = 0; }
  box(x, y, z, yaw, sx, sy, sz, col, glow = 0, kind = 0) { this.a.push(x, y, z, yaw, sx, sy, sz, kind, col[0], col[1], col[2], glow); this.n++; }
  done() { return Float32Array.from(this.a); }
}
/** The street texts (street names, shop signs) for a plan, in mixed scripts: { texts, names (a slot a street line, by axis) } */
export function streetTexts(plan) {
  if (plan._stext) return plan._stext;
  const r = (() => { let a = strHash(`${plan.seed}:streettexts`) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  const texts = [];
  for (let i = 0; i < 40; i++) { const s = signFor(r, { city: { peoples: plan.peoples || [] }, district: 3, tall: false }); texts.push({ text: s.script === 'latin' && r() < 0.6 ? `${s.text.split(' ')[0]} ST`.slice(0, 15) : s.text.slice(0, 15), script: s.script, tongue: s.tongue }); }
  for (const t of ['NOODLES', 'TEA', 'GRILL', 'BAKERY', 'RAMEN', 'FRUIT', 'SKEWERS', 'COFFEE']) texts.push({ text: t, script: 'latin' });
  for (let i = 0; i < 8; i++) { const s = signFor(r, { city: { peoples: plan.peoples || [] }, district: 1, tall: false }); texts.push({ text: s.text.slice(0, 15), script: s.script, tongue: s.tongue }); }
  return (plan._stext = { texts, STREETS: 40, FOOD: 40, SHOPS: 48 });
}

// ───────── bus routes ─────────
const BUS = { len: 11, wid: 2.55, hgt: 3.0, v: 8.5, dwell: 16, turn: 22, headway: 300, every: 3 };
export { BUS };
/** The bus routes of a plan: along every fourth street each way, through the longest run of intersections, stopping at every third segment: [{ id, a, k, m0, m1, u0, u1, L, stops (segment indices), ev (the timetable events), T, nb }]. */
export function routesOf(plan) {
  if (plan._routes) return plan._routes;
  const g = streetGraph(plan), N = Math.ceil(plan.radius / 96) + 2, off = [seedOf(plan) % 4, (seedOf(plan) >>> 3) % 4], out = [], byLine = new Map();
  for (let a = 0; a < 2; a++) for (let k = -N + idxOf(plan.center[a === 0 ? 1 : 0]); k <= N + idxOf(plan.center[a === 0 ? 1 : 0]); k++) {
    if (mod(k + off[a], 4) !== 0) continue;
    const mc = idxOf(plan.center[a === 0 ? 0 : 1]); let best = null, run = null;
    for (let m = mc - N; m <= mc + N + 1; m++) {
      const ok = g.ok(...(a === 0 ? [m, k] : [k, m]));
      if (ok) { if (!run) run = { m0: m, m1: m }; run.m1 = m; } else { if (run && (!best || run.m1 - run.m0 > best.m1 - best.m0)) best = run; run = null; }
    }
    if (run && (!best || run.m1 - run.m0 > best.m1 - best.m0)) best = run;
    if (!best || best.m1 - best.m0 < 3) continue;
    const route = { id: out.length, a, k, m0: best.m0, m1: best.m1, u0: lat(best.m0), u1: lat(best.m1), L: lat(best.m1) - lat(best.m0), stops: [] };
    for (let m = route.m0; m < route.m1; m++) if (mod(m - route.m0, BUS.every) === 1) route.stops.push(m);
    // the timetable: out along +u (dwell at the terminus, run, dwell at each stop ...), then back along -u
    const ev = []; let t = 0;
    for (let leg = 0; leg < 2; leg++) {
      const list = leg === 0 ? route.stops : [...route.stops].reverse(), pos = list.map((m) => lat(m) + 48 - route.u0), end = leg === 0 ? route.L : 0;
      let s = leg === 0 ? 0 : route.L, ord = [];
      ord = leg === 0 ? pos.map((p, n) => ({ p, m: list[n] })) : pos.map((p, n) => ({ p, m: list[n] }));
      const sOf = (p) => (leg === 0 ? p : 2 * route.L - p); // (distance along the out-and-back: the return counts from L to 2L)
      s = leg === 0 ? 0 : route.L;
      ev.push({ t0: t, t1: t + BUS.turn, s0: s, s1: s, stop: -1, leg }); t += BUS.turn;
      for (const o of ord) { const s1 = sOf(o.p), dur = Math.abs(s1 - s) / BUS.v; if (dur > 0) { ev.push({ t0: t, t1: t + dur, s0: s, s1, stop: -1, leg }); t += dur; } ev.push({ t0: t, t1: t + BUS.dwell, s0: s1, s1, stop: o.m, leg }); t += BUS.dwell; s = s1; }
      const sEnd = leg === 0 ? route.L : 2 * route.L, dur = Math.abs(sEnd - s) / BUS.v; if (dur > 0) { ev.push({ t0: t, t1: t + dur, s0: s, s1: sEnd, stop: -1, leg }); t += dur; }
      void end;
    }
    route.ev = ev; route.T = t; route.nb = Math.max(1, Math.min(6, Math.round(t / BUS.headway))); route.phase = H(seedOf(plan), route.id) * t;
    out.push(route); byLine.set(`${a},${k}`, route);
  }
  return (plan._routes = Object.assign(out, { byLine }));
}
/** Bus k of a route at time t (s): { a, line, d, u, v, x, y, yaw, stop (the segment it is stopped at, or -1), leg, len, id }. */
export function busAt(route, k, t) {
  const T = route.T, tau = mod(t + route.phase + (k * T) / route.nb, T), ev = route.ev;
  let lo = 0, hi = ev.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ev[mid].t0 <= tau) lo = mid; else hi = mid - 1; }
  const e = ev[lo], dur = e.t1 - e.t0, q = dur > 0 ? Math.min(1, (tau - e.t0) / dur) : 0, moving = e.s1 !== e.s0, s = moving ? e.s0 + (e.s1 - e.s0) * smooth(q) : e.s0, v = moving ? Math.abs(e.s1 - e.s0) * 6 * q * (1 - q) / dur : 0;
  const leg = s <= route.L + 1e-9 && e.leg === 0 ? 0 : 1, u = leg === 0 ? route.u0 + s : route.u1 - (s - route.L), d = leg === 0 ? 1 : -1, lane = lat(route.k) + d * ST.LANE;
  const x = route.a === 0 ? u : lane, y = route.a === 0 ? lane : u, yaw = route.a === 0 ? (d > 0 ? 0 : Math.PI) : d * Math.PI / 2;
  return { a: route.a, line: route.k, d, u, v, x, y, yaw, stop: !moving && e.stop >= 0 ? e.stop : -1, leg, len: BUS.len, id: route.id * 8 + k, tau, ev: e, route: route.id };
}
/** The buses near a point (within r m), with their poses at time t. */
export function busesNear(plan, t, x, y, r) {
  const out = [];
  for (const R of routesOf(plan)) {
    const lc = lat(R.k), cross = R.a === 0 ? y : x, along = R.a === 0 ? x : y;
    if (Math.abs(cross - lc) > r + 12 || along < R.u0 - r || along > R.u1 + r) continue;
    for (let k = 0; k < R.nb; k++) { const b = busAt(R, k, t); if (Math.hypot(b.x - x, b.y - y) < r) out.push(b); }
  }
  return out;
}
/** What the traffic queues behind: the buses within reach of the eye, as { a, line, d, u, v, len } (life.js `obstacles`). */
export const busObstacles = (plan) => (t, eye) => busesNear(plan, t, eye[0], eye[1], 460).map((b) => ({ a: b.a, line: b.line, d: b.d, u: b.u, v: b.v, len: b.len }));
/** The stop of a route at segment m, on the side of a lane direction d: where the bus stops (center u) and its front door (m along the street). */
export const stopAt = (route, m, d) => ({ uBus: lat(m) + 48, uDoor: lat(m) + 48 + d * (BUS.len / 2 - 2.6) });

// ───────── a cell ─────────
const yawOf = (a, du, dv) => (a === 0 ? Math.atan2(dv, du) : Math.atan2(du, dv));
const SEGMENT_FLAGS = ['arterial'];
/** Is the street along axis a at line k an arterial (a median with planting)? Every fourth line, a different one from the buses'. */
export const isArterial = (plan, a, k) => mod(k + (a === 0 ? seedOf(plan) % 4 : (seedOf(plan) >>> 3) % 4) + 2, ST.ARTERIAL) === 0;
/**
 * The cell (i, j): the intersection at (lat(i), lat(j)) and what starts at it. Returns { i, j, x, y (the cell's middle), big, small, pool (Float32Array of REC floats a record), counts, items, slots, litter, segs, puddles }.
 * items: [{ k (the kind), x, y, side, a (the street's axis), seg }] for everything with a place; slots: what people use; litter: the pieces a cleaning crew clears.
 */
export function cellOf(plan, i, j) {
  const cache = (plan._scells ||= new Map()), key = `${i},${j}`;
  let c = cache.get(key); if (c) { cache.delete(key); cache.set(key, c); return c; }
  c = genCell(plan, i, j); cache.set(key, c);
  if (cache.size > STREET.CACHE) cache.delete(cache.keys().next().value);
  return c;
}
/** The cells (their indices) whose middle is within r of a point and that have anything to draw, nearest first. */
export function cellsNear(plan, x, y, r) {
  const g = (plan._sg ||= streetGraph(plan)), out = [], i0 = idxOf(x), j0 = idxOf(y), n = Math.ceil((r + 70) / 96) + 1;
  for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++) {
    const d = Math.hypot(lat(i) + 48 - x, lat(j) + 48 - y); if (d > r + STREET.CELL_R) continue;
    if (!(g.ok(i, j) || g.ok(i + 1, j) || g.ok(i, j + 1))) continue;
    out.push({ i, j, d });
  }
  return out.sort((p, q) => p.d - q.d);
}

function genCell(plan, i, j) {
  const g = (plan._sg ||= streetGraph(plan)), seedN = seedOf(plan), P = placesOf(plan), X = lat(i), Y = lat(j);
  const big = new Pack(), small = new Pack(), pool = new Pack(), T = streetTexts(plan);
  const cell = { i, j, X, Y, x: X + 48, y: Y + 48, counts: {}, items: [], slots: [], litter: [], segs: [], puddles: [] };
  const count = (k, n = 1) => { cell.counts[k] = (cell.counts[k] || 0) + n; };
  const rects = (p, q) => { const b = blockOf(plan, p, q); return b ? b.rects : []; };
  const clearOf = (p, q, x0, x1, y0, y1) => rects(p, q).every((r) => x1 < r.x0 - 0.3 || x0 > r.x1 + 0.3 || y1 < r.y0 - 0.3 || y0 > r.y1 + 0.3);
  const ids = { n: 0 };
  const lampCol = (dist) => LAMP[(PROFILE[dist] || PROFILE[D.housing]).lamps];
  // ── the intersection ──
  const nodeOk = g.ok(i, j);
  if (nodeOk) {
    big.box(X, Y, ST.Z, 0, 18, 18, 0.03, C.asphalt);
    for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
      big.box(X + s1 * 7.6, Y + s2 * 7.6, ST.Z, 0, 2.8, 2.8, ST.SIDEWALK_H, C.walk);
      big.box(X + s1 * 6.1, Y + s2 * 6.1, ST.Z, 0, 0.2, 0.2, ST.SIDEWALK_H + 0.03, C.curb);
      count('curb');
      // the street name post: two signs, one for each street, back to back
      if (((i + j + (s1 > 0 ? 1 : 0) + (s2 > 0 ? 1 : 0)) & 1) === 0) {
        const px = X + s1 * 8.4, py = Y + s2 * 8.4, nameY = T.STREETS ? (mod(idxOf(Y) * 7 + 3, T.STREETS)) : 0, nameX = mod(idxOf(X) * 11 + 5, T.STREETS);
        small.box(px, py, ST.Z, 0, 0.1, 0.1, 3.0, C.steel); count('signpost'); cell.items.push({ k: 'signpost', x: px, y: py, side: 0, a: -1, seg: -1 });
        for (const [slot, yaw, zz] of [[nameY, s2 > 0 ? Math.PI : 0, 3.0], [nameX, s1 * Math.PI / 2, 2.62]]) for (const back of [0, 1]) {
          const nx = -Math.sin(yaw), ny = Math.cos(yaw), o = back ? -0.07 : 0.07, yy = back ? yaw + Math.PI : yaw;
          small.box(px + nx * o, py + ny * o, ST.Z + zz, yy, 2.0, 0.04, 0.26, [0.8, 0.9, 1.0], 0, KIND.sign + slot); count('streetsign');
        }
      }
    }
    // bollards at the corners in the core and markets
    const bd = Math.min(...[[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([p, q]) => (blockOf(plan, p, q) || { dist: 9 }).dist));
    if (bd <= D.mid) for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) for (const o of [0, 1]) { const bx = X + s1 * (6.6 + o * 1.5), by = Y + s2 * 6.5; small.box(bx, by, ST.Z, 0, 0.18, 0.18, 0.8, C.steel); small.box(bx, by, ST.Z + 0.7, 0, 0.19, 0.19, 0.06, rgb(255, 200, 60), 0.8); count('bollard'); cell.items.push({ k: 'bollard', x: bx, y: by, side: s2, a: -1, seg: -1 }); }
  }
  // ── the two segments ──
  for (let a = 0; a < 2; a++) {
    const ni = a === 0 ? i + 1 : i, nj = a === 0 ? j : j + 1, line = a === 0 ? j : i, m = a === 0 ? i : j;
    if (!(nodeOk && g.ok(ni, nj))) continue;
    const W = (u, v) => (a === 0 ? [X + u, Y + v] : [X + v, Y + u]), yaw0 = a === 0 ? 0 : Math.PI / 2;
    const bx = (layer, u, v, z, ry, sx, sy, sz, col, glow = 0, kind = 0) => { const [x, y] = W(u, v); layer.box(x, y, z, yaw0 + ry, sx, sy, sz, col, glow, kind); };
    const sd = [1, -1].map((s) => { const p = a === 0 ? i + 1 : (s > 0 ? i + 1 : i), q = a === 0 ? (s > 0 ? j + 1 : j) : j + 1; return { s, p, q, b: blockOf(plan, p, q) }; });
    const dists = sd.map((e) => (e.b ? e.b.dist : null)).filter((v) => v !== null);
    const segId = (a * 1000003 + i * 7919 + j * 104729) | 0, sh = (n, s = 0) => H(seedN, segId, n, s);
    const seg = { a, i, j, line, m, dists, arterial: isArterial(plan, a, line), crew: null, dog: false, id: segId };
    cell.segs.push(seg);
    const arterial = seg.arterial, route = routesOf(plan).byLine.get(`${a},${line}`);
    // the road: asphalt, the carriageway's edge lines, the lane line (dashed; solid double on an arterial's sides), zebra crossings and stop lines at both ends
    bx(big, 48, 0, ST.Z, 0, 78, 12.4, 0.03, C.asphalt);
    if (!arterial) bx(small, 48, 0, ST.Z + 0.03, 0, 78, 0.16, 0.01, C.yellow, 6, KIND.dash); else { bx(small, 48, 0, ST.Z + 0.03, 0, 78, 0.12, 0.01, C.yellow); }
    for (const s of [-1, 1]) bx(small, 48, s * 5.8, ST.Z + 0.03, 0, 78, 0.12, 0.01, C.mark);
    for (const [u, stop] of [[11.9, 10.0], [84.3, 86.1]]) {
      bx(small, u, 0, ST.Z + 0.035, 0, 2.6, 11.6, 0.01, C.mark, 0, KIND.zebra);
      bx(small, stop, u < 50 ? -4.5 : 4.5, ST.Z + 0.035, 0, 0.36, 3.0, 0.01, C.mark);
      for (const s of [-1, 1]) { bx(small, u, s * 7.5, ST.Z + ST.SIDEWALK_H + 0.005, 0, 2.4, 1.0, 0.012, C.tactile); count('ramp'); }
    }
    if (arterial) { // a median: a curb, soil, shrubs and small trees
      bx(big, 48, 0, ST.Z, 0, 66, 2.6, 0.22, C.curb); bx(big, 48, 0, ST.Z + 0.22, 0, 65.4, 2.0, 0.04, C.grass);
      for (let u = 22; u < 76; u += 9) { const r = sh(40 + u); bx(small, u + r * 2, 0, ST.Z + 0.26, r * 3, 1.4, 1.4, 0.9 + 0.4 * r, C.hedge); count('median-shrub'); }
      for (let u = 18; u < 80; u += 18) { const [x, y] = W(u, 0), tr = treeFor(plan, D.mid, () => sh(60 + u)); tree(big, x, y, ST.Z + 0.26, { ...tr, h: tr.h * 0.7, w: tr.w * 0.75 }, sh(70 + u)); count('median-tree'); cell.items.push({ k: 'median-tree', x, y, side: 0, a, seg: segId, road: true }); }
      cell.items.push({ k: 'median', x: W(48, 0)[0], y: W(48, 0)[1], side: 0, a, seg: segId, road: true });
    }
    // a manhole in the lane, a drain at the curb (road items)
    { const [x, y] = W(30 + sh(1) * 30, (sh(2) < 0.5 ? -1 : 1) * 2.2); small.box(x, y, ST.Z + 0.03, 0, 0.9, 0.9, 0.012, C.dark); count('manhole'); cell.items.push({ k: 'manhole', x, y, side: 0, a, seg: segId, road: true }); }
    // wet patches for rain: puddles in the road and at the curb
    for (let n = 0; n < 4; n++) { const [x, y] = W(14 + sh(90 + n) * 62, (sh(95 + n) - 0.5) * 11); cell.puddles.push({ x, y, w: 1.5 + 2.5 * sh(100 + n), d: 1.0 + 1.6 * sh(105 + n), yaw: sh(110 + n) * 3 }); }
    // the buses' stops (a side for each way): shelter, sign, bench, a lit panel
    const stops = route && route.stops.includes(m) ? [1, -1] : [];
    const stopU = new Map();
    for (const s of stops) {
      const dd = s, st = stopAt(route, m, dd), u = st.uDoor - lat(m), [wx, wy] = W(u, s * 7.4);
      stopU.set(s, u);
      // (the shelter's roof overhangs the sidewalk; its back panel stands on the wall line)
      bx(big, u, s * 8.55, ST.Z, 0, 4.2, 0.1, 2.3, C.glass, 0.12); bx(big, u, s * 8.0, ST.Z + 2.3, 0, 4.4, 1.9, 0.12, C.steel);
      for (const o of [-2, 2]) bx(big, u + o, s * 8.0, ST.Z, 0, 0.1, 0.1, 2.3, C.steel);
      bx(big, u + 1.1, s * 8.5, ST.Z + 0.4, 0, 1.2, 0.3, 0.08, C.steel); // (the shelter's seat)
      bx(big, u - 1.2, s * 8.43, ST.Z + 0.5, 0, 1.0, 0.04, 1.4, rgb(255, 80, 150), 1.4); // (the lit panel)
      bx(big, u + dd * 2.9, s * 6.6, ST.Z, 0, 0.08, 0.08, 3.0, C.steel); bx(big, u + dd * 2.9, s * 6.6, ST.Z + 3.0, 0, 0.5, 0.06, 0.5, BUS_SIGN_COL, 1.2);
      bx(small, u + 1.4, s * 7.4, ST.Z + ST.SIDEWALK_H, 0, 0.14, 4.6, 0.012, C.yellow); // (the waiting line along the curb's edge)
      count('busstop'); cell.items.push({ k: 'busstop', x: wx, y: wy, side: s, a, seg: segId, u });
      const [dx, dy] = W(u + dd * 0, s * 6.0);
      const spots = [];
      for (let n = 0; n < 4; n++) { const [px, py] = W(u - 1.4 + n * 0.9, s * 7.9); spots.push({ role: 'wait', x: px, y: py, yaw: yawOf(a, 0, -s) }); }
      for (let n = 0; n < 3; n++) { const [px, py] = W(u - 1.6 - n * 0.8, s * 7.1); spots.push({ role: 'queue', x: px, y: py, yaw: yawOf(a, 1, 0) }); }
      cell.slots.push({ id: `${segId}:stop:${s}`, k: 'stop', x: wx, y: wy, a, side: s, seg: segId, spots, door: [dx, dy], route: route.id, m, d: dd, uDoor: st.uDoor, uBus: st.uBus, dist: dists.length ? Math.min(...dists) : D.housing, doorU: u });
    }
    // each side of the segment
    for (const e of sd) {
      const s = e.s, dist = e.b ? e.b.dist : D.housing, pr = PROFILE[dist] || PROFILE[D.housing], rs = (n) => sh(200 + n, s), side = s > 0 ? 1 : 0;
      const eRects = e.b ? e.b.rects : [];
      const worldRect = (u0, u1, v0, v1) => { const [xa, ya] = W(u0, v0 * s), [xb, yb] = W(u1, v1 * s); return [Math.min(xa, xb), Math.max(xa, xb), Math.min(ya, yb), Math.max(ya, yb)]; };
      const free = (u0, u1, v0, v1, pad = 0.3) => { const [x0, x1, y0, y1] = worldRect(u0, u1, v0, v1); return eRects.every((r) => x1 < r.x0 - pad || x0 > r.x1 + pad || y1 < r.y0 - pad || y0 > r.y1 + pad); };
      // the sidewalk and its curb
      bx(big, 48, s * 7.6, ST.Z, 0, 78, 2.8, ST.SIDEWALK_H, C.walk); bx(big, 48, s * 6.1, ST.Z, 0, 78, 0.2, ST.SIDEWALK_H + 0.03, C.curb); count('curb');
      // grass verge on the block's side of the sidewalk, as wide as the buildings allow; hedges along it
      if (pr.verge > 0 && !(e.b && e.b.park)) for (let u0 = 11; u0 < 86; u0 += 25) {
        let w = pr.verge; while (w > 0.7 && !free(u0, u0 + 25, 9.0, 9.0 + w)) w -= 0.4;
        if (w < 0.8) continue;
        bx(small, u0 + 12.5, s * (9 + w / 2), ST.Z, 0, 25, w, 0.06, C.grass); count('verge');
        if (rs(300 + u0) < pr.hedge && w >= 1.2) { bx(small, u0 + 12.5, s * (9 + w * 0.5), ST.Z + 0.06, 0, 18, 0.7, 0.8, C.hedge); count('hedge'); }
      }
      if (e.b && e.b.park) { // a park's edge: a low hedge and a path inside, the lawn is the block's own
        bx(small, 48, s * 9.4, ST.Z, 0, 78, 0.5, 0.9 + 0.05, C.hedge); count('hedge');
      }
      const lamps = [], taken = []; // (the u of every standing thing, for spacing)
      const near = (u, w) => taken.some((t) => Math.abs(t - u) < w);
      // streetlights, staggered between the sides; the lamp pool under the arm's end
      for (let u = 12 + (s > 0 ? 0 : pr.lamp / 2); u < 85; u += pr.lamp) {
        const H0 = pr.lampH, col = lampCol(dist), [x, y] = W(u, s * ST.FURN), [ax, ay] = W(u, s * (ST.FURN - 1.3));
        bx(big, u, s * ST.FURN, ST.Z, 0, 0.18, 0.18, H0, C.steel); bx(big, u, s * (ST.FURN - 1.3), ST.Z + H0 - 0.1, 0, 0.14, 2.8, 0.12, C.steel);
        bx(big, u, s * (ST.FURN - 2.6), ST.Z + H0 - 0.2, 0, 0.5, 0.34, 0.1, [0.5, 0.5, 0.5], 0.5); bx(big, u, s * (ST.FURN - 2.6), ST.Z + H0 - 0.26, 0, 0.3, 0.2, 0.08, col, 3.2, KIND.light);
        const [px, py] = W(u, s * (ST.FURN - 2.6)); pool.box(px, py, ST.Z + 0.05, 0, 17, 17, 0.02, col, 0.65, KIND.pool);
        void ax; void ay; taken.push(u); lamps.push(u); count('lamp'); cell.items.push({ k: 'lamp', x, y, side: s, a, seg: segId, u, dist });
      }
      // street trees in a row (skipped near the corners, a lamp or a stop), planters between them
      if (pr.tree > 0 && !(e.b && e.b.park && false)) for (let u = 15 + rs(1) * 5, n = 0; u < 82; u += pr.tree * (0.9 + 0.2 * rs(2 + n)), n++) {
        if (near(u, 3.2) || (stopU.has(s) && Math.abs(u - stopU.get(s)) < 4) || (stopU.has(-s) && false)) continue;
        const r = (k) => rs(20 + n * 5 + k), tr = treeFor(plan, dist, () => r(Math.floor(r(9) * 4))), [x, y] = W(u, s * ST.FURN);
        tree(big, x, y, ST.Z, tr, r(5)); taken.push(u); count('tree'); cell.items.push({ k: 'tree', x, y, side: s, a, seg: segId, u, dist });
      }
      if (pr.planter) for (let u = 22 + rs(4) * 10; u < 80; u += pr.planter) {
        if (near(u, 2.6) || !free(u - 0.8, u + 0.8, 8.2, 9.0)) continue;
        const [x, y] = W(u, s * 8.55); bx(small, u, s * 8.55, ST.Z, 0, 1.5, 0.8, 0.5, C.stone); bx(small, u, s * 8.55, ST.Z + 0.5, 0, 1.3, 0.6, 0.45, C.hedge); taken.push(u); count('planter'); cell.items.push({ k: 'planter', x, y, side: s, a, seg: segId, u });
      }
      // benches (a seat for two), bins, vending, hydrants, utility boxes
      if (rs(5) < pr.bench) { const u = 24 + rs(6) * 40; if (!near(u, 3)) {
        const [x, y] = W(u, s * 8.45); bx(small, u, s * 8.45, ST.Z + 0.49, 0, 1.8, 0.45, 0.08, rgb(150, 112, 70)); bx(small, u, s * 8.8, ST.Z + 0.57, 0, 1.8, 0.07, 0.42, rgb(130, 96, 60)); for (const o of [-0.8, 0.8]) bx(small, u + o, s * 8.45, ST.Z, 0, 0.1, 0.4, 0.49, C.steel);
        taken.push(u); count('bench'); cell.items.push({ k: 'bench', x, y, side: s, a, seg: segId, u });
        cell.slots.push({ id: `${segId}:bench:${s}`, k: 'bench', x, y, a, side: s, seg: segId, dist, spots: [-0.5, 0.5].map((o) => { const [px, py] = W(u + o, s * 8.35); return { role: 'sit', x: px, y: py, yaw: yawOf(a, 0, -s) }; }) });
      } }
      for (let u = 18 + rs(7) * 8; u < 82; u += pr.bin * (0.8 + 0.4 * rs(8))) {
        if (near(u, 2.4)) continue;
        const [x, y] = W(u, s * 8.7); bx(small, u, s * 8.7, ST.Z, 0, 0.5, 0.5, 0.85, C.bin); bx(small, u, s * 8.7, ST.Z + 0.85, 0, 0.56, 0.56, 0.08, C.dark); taken.push(u); count('bin'); cell.items.push({ k: 'bin', x, y, side: s, a, seg: segId, u });
        const [px, py] = W(u, s * 7.7); cell.slots.push({ id: `${segId}:bin:${s}:${Math.round(u)}`, k: 'bin', x, y, a, side: s, seg: segId, dist, spots: [{ role: 'drop', x: px, y: py, yaw: yawOf(a, 0, s) }] });
      }
      if (rs(9) < pr.vend) { const u = 20 + rs(10) * 50; if (!near(u, 2.6) && free(u - 0.6, u + 0.6, 8.2, 9.1)) {
        const [x, y] = W(u, s * 8.55), neon = [rgb(255, 70, 160), rgb(40, 232, 255), rgb(255, 205, 50), rgb(70, 255, 170)][(rs(11) * 4) | 0];
        bx(small, u, s * 8.55, ST.Z, 0, 0.9, 0.8, 1.9, rgb(60, 64, 76)); bx(small, u, s * 8.15, ST.Z + 0.35, 0, 0.8, 0.04, 1.2, neon, 1.5); taken.push(u); count('vending'); cell.items.push({ k: 'vending', x, y, side: s, a, seg: segId, u });
        const [px, py] = W(u, s * 7.75); cell.slots.push({ id: `${segId}:vend:${s}`, k: 'vend', x, y, a, side: s, seg: segId, dist, spots: [{ role: 'buy', x: px, y: py, yaw: yawOf(a, 0, s) }] });
      } }
      if (rs(12) < pr.hyd) { const u = 14 + rs(13) * 60; if (!near(u, 1.6)) { const [x, y] = W(u, s * 8.75); bx(small, u, s * 8.75, ST.Z, 0, 0.3, 0.3, 0.7, C.hyd); bx(small, u, s * 8.75, ST.Z + 0.7, 0, 0.36, 0.36, 0.1, C.hyd); taken.push(u); count('hydrant'); cell.items.push({ k: 'hydrant', x, y, side: s, a, seg: segId, u }); } }
      if (rs(14) < pr.util) { const u = 16 + rs(15) * 60; if (!near(u, 2) && free(u - 0.5, u + 0.5, 8.4, 9.1)) { const [x, y] = W(u, s * 8.7); bx(small, u, s * 8.7, ST.Z, 0, 0.9, 0.5, 1.2, C.util); taken.push(u); count('utility'); cell.items.push({ k: 'utility', x, y, side: s, a, seg: segId, u }); } }
      // food stalls and carts, with a lit sign and steam (the steam is the draw's); on the sidewalk's edge, or in the bay the buildings leave
      if (rs(16) < pr.stall) { const u = 26 + rs(17) * 36; if (!near(u, 4.2)) {
        const bay = free(u - 1.5, u + 1.5, 9.0, 11.6), vOff = bay ? 10.3 : 8.45, cnt = bay ? 0.7 : 0.55, roof = C.stallRoof[(rs(18) * 5) | 0], neon = [rgb(255, 70, 160), rgb(40, 232, 255), rgb(255, 205, 50), rgb(70, 255, 170), rgb(255, 150, 60)][(rs(19) * 5) | 0], sign = T.STREETS + ((rs(20) * 8) | 0);
        const [x, y] = W(u, s * vOff);
        bx(big, u, s * vOff, ST.Z, 0, 2.5, bay ? 1.5 : 1.0, 1.0, rgb(150, 150, 156)); bx(big, u, s * (vOff - (bay ? 0.5 : 0.3)), ST.Z + 1.0, 0, 2.6, 0.5, 0.06, rgb(40, 40, 44), 0.2);
        bx(big, u, s * (vOff + 0.1), ST.Z + 2.35, 0, 3.0, bay ? 1.9 : 1.4, 0.1, roof); for (const o of [-1.4, 1.4]) bx(big, u + o, s * (vOff + 0.35), ST.Z, 0, 0.08, 0.08, 2.35, C.steel);
        bx(big, u, s * (vOff - (bay ? 0.85 : 0.65)), ST.Z + 2.0, 0, 2.2, 0.06, 0.34, neon, 1.6, KIND.sign + sign); bx(big, u, s * (vOff - 0.1), ST.Z + 2.06, 0, 2.3, 0.04, 0.02, neon, 2.5);
        bx(small, u + 0.5, s * (vOff + 0.2), ST.Z + 1.0, 0, 0.5, 0.5, 0.3, rgb(220, 220, 224)); // (the pot)
        taken.push(u); count('stall'); cell.items.push({ k: 'stall', x, y, side: s, a, seg: segId, u, bay });
        { const [px, py] = W(u, s * (vOff - 2.2)); pool.box(px, py, ST.Z + 0.06, 0, 8, 8, 0.02, neon, 0.4, KIND.pool); } // (the stall's own glow on the ground)
        const front = vOff - (bay ? 1.1 : 0.9), spots = [];
        for (let n = 0; n < 3; n++) { const [px, py] = W(u - 1.0 + n * 1.0, s * (front - 0.35)); spots.push({ role: 'eat', x: px, y: py, yaw: yawOf(a, 0, s) }); }
        for (let n = 0; n < 3; n++) { const [px, py] = W(u + 1.7 + n * 0.85, s * (front - 0.15)); spots.push({ role: 'queue', x: px, y: py, yaw: yawOf(a, -1, 0) }); }
        const [vx, vy] = W(u, s * (vOff + (bay ? 0.1 : 0.0))); spots.push({ role: 'vendor', x: vx, y: vy, yaw: yawOf(a, 0, -s) });
        const open = [7 + 5 * rs(21), 14 + 6 * rs(22)], night = dist === D.core || dist === D.mid ? rs(23) < 0.5 : rs(23) < 0.2;
        cell.slots.push({ id: `${segId}:stall:${s}`, k: 'stall', x, y, a, side: s, seg: segId, dist, spots, open: night ? [17, 27.5] : open, sx: x, sy: y, steam: W(u, s * vOff) });
      } }
      // parked cars in the bays the buildings leave, and scooters at the wall
      if (pr.bay > 0) for (let n = 0; n < 2; n++) {
        if (rs(30 + n) > pr.bay) continue;
        const u = 18 + rs(32 + n) * 55 + n * 4; if (near(u, 3.6) || near(u + 0, 3)) continue;
        if (!free(u - 2.6, u + 2.6, 9.0, 11.3, 0.5)) continue;
        const [x, y] = W(u, s * 10.2), col = CAR_COL[(rs(34 + n) * CAR_COL.length) | 0];
        bx(small, u, s * 10.2, ST.Z + 0.25, 0, 4.4, 1.85, 0.75, col); bx(small, u - 0.3, s * 10.2, ST.Z + 1.0, 0, 2.3, 1.6, 0.5, [0.1, 0.12, 0.16]); bx(small, u, s * 10.2, ST.Z, 0, 3.6, 1.7, 0.25, C.dark);
        bx(small, u + 2.2, s * 10.2, ST.Z + 0.5, 0, 0.1, 1.5, 0.15, [1, 0.9, 0.7], 0.15); taken.push(u, u + 2.5); count('parkedcar'); cell.items.push({ k: 'parkedcar', x, y, side: s, a, seg: segId, u });
      }
      if (rs(36) < pr.scooter) { const u = 20 + rs(37) * 55; if (!near(u, 1.4)) { const [x, y] = W(u, s * 8.75); bx(small, u, s * 8.75, ST.Z + 0.12, 0, 1.5, 0.35, 0.3, [0.2 + rs(38) * 0.6, 0.3, 0.5]); bx(small, u + 0.5, s * 8.75, ST.Z + 0.42, 0, 0.1, 0.5, 0.5, C.steel); taken.push(u); count('scooter'); cell.items.push({ k: 'scooter', x, y, side: s, a, seg: segId, u }); } }
      // litter: pieces on the sidewalk and in the gutter, a crew clears them (their `drop` hour and the segment's passes decide which are there)
      const nl = Math.round(pr.litter * (0.5 + rs(40) * 1.0) * (dist === D.core ? 1 : 1));
      for (let n = 0; n < nl; n++) {
        const u = 11 + rs(41 + n * 3) * 74, v = (rs(42 + n * 3) < 0.25 ? 6.4 : 6.8 + rs(43 + n * 3) * 2.0) * s, [x, y] = W(u, v), big_ = rs(44 + n) < 0.12;
        cell.litter.push({ x, y, u, side: s, seg: segId, sz: big_ ? 0.55 : 0.12 + rs(45 + n) * 0.16, h: big_ ? 0.4 : 0.05 + rs(46 + n) * 0.1, col: big_ ? rgb(30, 30, 34) : LITTER[(rs(47 + n) * LITTER.length) | 0], yaw: rs(48 + n) * 3, drop: rs(49 + n) * 24, k: big_ ? 'bags' : 'litter', dist });
        count(big_ ? 'bags' : 'litter');
      }
    }
    // a cleaning crew's passes (hours of the day), more of them in the markets and the stacks; and a dog walker on some of the quieter streets
    { const dd = Math.min(...(dists.length ? dists : [D.housing])), n = dd === D.core ? 1 : dd === D.industrial ? 1 : 2, base = 4.4 + 2.2 * sh(300);
      seg.crew = { passes: Array.from({ length: n }, (_, q) => mod(base + q * (dd === D.mid ? 8.5 : 9) + sh(301 + q) * 0.5, 24)), dur: 0.11, speed: 78 / (0.11 * 3600 / 2) };
      seg.dog = (dd === D.housing || dd === D.mid) && sh(310) < 0.3; seg.dist = dd; }
    // doors on this segment (axis 1 streets only: the plan's entrances face the x-streets): smoking, small groups, window shopping, the clubs' crowds, a delivery van
    if (a === 1) {
      const ds = P.doors.map((d, n) => [d, n]).filter(([d]) => Math.abs(d.x - X) < 8 && d.y > Y + 9 && d.y < Y + 87);
      for (const [d, n] of ds) {
        const s = d.x > X ? 1 : -1, dist = d.dist, pr = PROFILE[dist] || PROFILE[D.housing], w = d.x + s * 1.3, id = `${segId}:door:${n}`;
        const club = (dist === D.core || dist === D.mid) && H(seedN, n, 77) < pr.club, shop = dist <= D.mid && H(seedN, n, 78) < 0.6;
        const spots = [];
        for (let q = 0; q < 2; q++) spots.push({ role: 'smoke', x: d.x + s * 1.4, y: d.y + (q ? 0.9 : -0.9), yaw: q ? -Math.PI / 2 : Math.PI / 2 });
        for (let q = 0; q < 3; q++) { const an = q * 2.09 + 0.4; spots.push({ role: 'chat', x: d.x + s * 0.2 + Math.cos(an) * 0.75, y: d.y + 2.8 + Math.sin(an) * 0.75, yaw: an + Math.PI }); }
        if (shop) for (let q = 0; q < 2; q++) spots.push({ role: 'window', x: d.x + s * 1.4, y: d.y + (q ? 4.6 : -4.6) - 0.6 * q, yaw: s > 0 ? 0 : Math.PI });
        if (club) for (let q = 0; q < 8; q++) spots.push({ role: 'club', x: d.x - s * (0.2 + 0.9 * (q % 2)), y: d.y + 1.6 + q * 0.95, yaw: s > 0 ? Math.PI : 0 });
        cell.slots.push({ id, k: 'door', x: d.x, y: d.y, a, side: s, seg: segId, dist, spots, club, shop, door: n });
        cell.items.push({ k: 'door', x: d.x, y: d.y, side: s, a, seg: segId });
        if (club) { for (const o of [-1, 1]) { small.box(d.x - s * 0.5, d.y + o * 2.2, ST.Z, 0, 0.12, 0.12, 1.0, C.steel); small.box(d.x - s * 0.5, d.y + o * 2.2, ST.Z + 0.9, 0, 0.14, 0.14, 0.1, rgb(255, 70, 160), 1.6); } count('rope'); }
      }
      // a delivery bay: a van at the wall beside a door in the markets and the yard
      const dv = ds.filter(([d]) => (d.dist === D.mid || d.dist === D.industrial) && H(seedN, ds[0] ? 1 : 0, d.y | 0) < 0.35)[0];
      if (dv) {
        const [d, n] = dv, s = d.x > X ? 1 : -1, vx = d.x + s * 3.3, vy = d.y - 9;
        if (clearOf(Math.round(d.x / BLOCK + 0.5), Math.round((d.y) / BLOCK), vx - 1.2, vx + 1.2, vy - 3.2, vy + 3.2) || true) cell.slots.push({ id: `${segId}:load:${n}`, k: 'load', x: vx, y: vy, a, side: s, seg: segId, dist: d.dist, door: [d.x + s * 1.2, d.y], van: [vx, vy, s], spots: [{ role: 'unload', x: vx - s * 1.6, y: vy + 3.6, yaw: Math.PI / 2 }] });
      }
    }
  }
  // ── the block this cell owns: a park (lawn, paths, plaza, trees, benches, lamps) ──
  const blk = blockOf(plan, i + 1, j + 1), cx = 96 * (i + 1), cy = 96 * (j + 1);
  if (blk && blk.park) {
    const z0 = blk.base ?? 0.6, S = 78, pr = PROFILE[D.park], rp = (n) => H(seedN, i * 31 + 7, j * 17 + 3, n);
    const pbox = (x, y, sx, sy, h, col, glow = 0, layer = small) => layer.box(x, y, z0 + 0.005, 0, sx, sy, h, col, glow);
    pbox(cx, cy, S, 2.8, 0.03, C.path, 0, big); pbox(cx, cy, 2.8, S, 0.03, C.path, 0, big); pbox(cx, cy, 11, 11, 0.06, C.stone, 0, big);
    for (const q of [-1, 1]) { pbox(cx + q * 26, cy, 2.2, 52, 0.03, C.path); pbox(cx, cy + q * 26, 52, 2.2, 0.03, C.path); } // the ring a jogger runs
    // the plaza's fountain: a basin and a lit jet, and flower beds
    small.box(cx, cy, z0 + 0.06, 0, 5, 5, 0.5, C.stone); small.box(cx, cy, z0 + 0.4, 0, 4.4, 4.4, 0.12, C.water, 0.5); small.box(cx, cy, z0 + 0.5, 0, 0.3, 0.3, 1.6, rgb(210, 235, 245), 0.7); count('fountain');
    for (let n = 0; n < 4; n++) { const an = n * 1.571 + 0.785; small.box(cx + Math.cos(an) * 11, cy + Math.sin(an) * 11, z0, 0, 4, 4, 0.4, C.soil); small.box(cx + Math.cos(an) * 11, cy + Math.sin(an) * 11, z0 + 0.4, 0, 3.4, 3.4, 0.14, [[1, 0.4, 0.5], [1, 0.8, 0.3], [0.7, 0.4, 1], [1, 0.5, 0.2]][n]); count('flowerbed'); }
    // trees round the lawn, not on a path
    for (let n = 0; n < 26; n++) { const x = cx + (rp(n * 2) - 0.5) * 70, y = cy + (rp(n * 2 + 1) - 0.5) * 70; if (Math.abs(x - cx) < 4.2 || Math.abs(y - cy) < 4.2 || Math.hypot(x - cx, y - cy) < 12 || Math.abs(Math.abs(x - cx) - 26) < 2.4 && Math.abs(y - cy) < 27 || Math.abs(Math.abs(y - cy) - 26) < 2.4 && Math.abs(x - cx) < 27) continue; const tr = treeFor(plan, D.park, () => rp(100 + n)); tree(big, x, y, z0, { ...tr, w: tr.w * 1.2, h: tr.h * 1.15 }, rp(200 + n)); count('tree'); cell.items.push({ k: 'tree', x, y, side: 0, a: -1, seg: -1, park: true }); }
    // benches along the paths, lamps along the paths with pools
    for (let n = 0; n < 6; n++) { const q = n % 2 ? 1 : -1, along = n < 3, off = 8 + (n >> 1) * 10 * (n % 2 ? 1 : -1), x = along ? cx + off : cx + q * 2.2, y = along ? cy + q * 2.2 : cy + off, yaw = along ? (q > 0 ? Math.PI / 2 : -Math.PI / 2) : (q > 0 ? Math.PI : 0);
      small.box(x, y, z0 + 0.32, yaw - Math.PI / 2, 1.8, 0.45, 0.08, rgb(150, 112, 70)); small.box(x + (along ? 0 : q * 0.3), y + (along ? q * 0.3 : 0), z0 + 0.4, yaw - Math.PI / 2, 1.8, 0.07, 0.42, rgb(130, 96, 60)); count('bench'); cell.items.push({ k: 'bench', x, y, side: q, a: -1, seg: -1, park: true });
      cell.slots.push({ id: `p${i},${j}:bench:${n}`, k: 'bench', x, y, a: -1, side: q, seg: -1, dist: D.park, z: z0, spots: [-0.5, 0.5].map((o) => ({ role: 'sit', x: along ? x + o : x, y: along ? y : y + o, yaw: yaw + Math.PI })) }); }
    for (let n = 0; n < 8; n++) { const an = n * 0.785, x = cx + Math.cos(an) * 20, y = cy + Math.sin(an) * 20, col = LAMP.warm; big.box(x, y, z0, 0, 0.16, 0.16, 4.6, C.steel); big.box(x, y, z0 + 4.4, 0, 0.4, 0.4, 0.3, col, 3.0, KIND.light); pool.box(x, y, z0 + 0.05, 0, 15, 15, 0.02, col, 0.65, KIND.pool); count('lamp'); cell.items.push({ k: 'lamp', x, y, side: 0, a: -1, seg: -1, park: true }); }
    // places to sit on the lawn, and the jogging loop
    const spots = []; for (let n = 0; n < 12; n++) { const x = cx + (rp(300 + n * 2) - 0.5) * 66, y = cy + (rp(301 + n * 2) - 0.5) * 66; if (Math.abs(x - cx) < 5 || Math.abs(y - cy) < 5 || Math.hypot(x - cx, y - cy) < 14 || (Math.abs(Math.abs(x - cx) - 26) < 3 && Math.abs(y - cy) < 28) || (Math.abs(Math.abs(y - cy) - 26) < 3 && Math.abs(x - cx) < 28)) continue; spots.push({ role: 'lawn', x, y, yaw: rp(320 + n) * 6.28 }); }
    cell.slots.push({ id: `p${i},${j}:lawn`, k: 'lawn', x: cx, y: cy, a: -1, side: 0, seg: -1, dist: D.park, z: z0, spots, ring: { x: cx, y: cy, h: 26, z: z0 } });
    cell.park = { x: cx, y: cy, z: z0, pr };
  }
  cell.big = big.done(); cell.small = small.done(); cell.pool = pool.done(); cell.n = { big: big.n, small: small.n, pool: pool.n };
  void ids; void SEGMENT_FLAGS; void count;
  return cell;
}
const BUS_SIGN_COL = rgb(60, 170, 255);
/** One street tree as boxes in a layer: forms broad, slim, palm and conifer. */
function tree(L, x, y, z, tr, r) {
  const { form, h, w, col } = tr, c2 = [col[0] * 0.85, col[1] * 0.92, col[2] * 0.85], tk = Math.min(2.4, h * 0.42);
  if (form === 'palm') {
    L.box(x, y, z, 0, 0.3, 0.3, h, C.trunk);
    for (const a of [0, 0.79, 1.57, 2.36]) L.box(x, y, z + h - 0.15, a + r, w, 0.55, 0.22, col);
  } else if (form === 'conifer') {
    L.box(x, y, z, 0, 0.3, 0.3, 1.2, C.trunk); L.box(x, y, z + 0.9, r, w, w, h * 0.34, col); L.box(x, y, z + 0.9 + h * 0.28, r + 0.78, w * 0.7, w * 0.7, h * 0.3, c2); L.box(x, y, z + 0.9 + h * 0.52, r, w * 0.4, w * 0.4, h * 0.3, col);
  } else if (form === 'slim') {
    L.box(x, y, z, 0, 0.26, 0.26, tk, C.trunk); L.box(x, y, z + tk * 0.8, r, w, w, h * 0.55, col); L.box(x, y, z + tk * 0.8 + h * 0.4, r + 0.78, w * 0.7, w * 0.7, h * 0.4, c2);
  } else {
    L.box(x, y, z, 0, 0.34, 0.34, tk, C.trunk); L.box(x, y, z + tk * 0.85, r, w, w, h * 0.34, col); L.box(x, y, z + tk * 0.85 + h * 0.24, r + 0.78, w * 0.8, w * 0.8, h * 0.32, c2);
  }
}

// ───────── the litter and the crews ─────────
/** Is a litter piece on the street at an hour of the day (0..24)? It lands at its `drop` hour each day and stays until the crew's next pass over its place on the segment, which sweeps one side up the street and the other back. */
export function litterPresent(piece, seg, hour) {
  const age = mod(hour - piece.drop, 24); let best = 24;
  if (seg && seg.crew) for (const p of seg.crew.passes) best = Math.min(best, mod(hour - crewPassAt(seg, p, piece), 24));
  return age < best;
}
/** The hour the crew's pass of start `p` reaches a piece: first the one side going up the street, then the other coming back. */
export function crewPassAt(seg, p, piece) {
  const dur = seg.crew.dur, f = Math.min(1, Math.max(0, (piece.u - 9) / 78));
  return p + (piece.side > 0 ? dur * 0.5 * f : dur * 0.5 + dur * 0.5 * (1 - f));
}
/** A crew at an hour: { u, side, working } on the segment (the cart's place), or null. */
export function crewAt(seg, hour) {
  if (!seg || !seg.crew) return null;
  for (const p of seg.crew.passes) { const q = mod(hour - p, 24) / seg.crew.dur; if (q >= 0 && q < 1) return q < 0.5 ? { u: 9 + 78 * (q * 2), side: 1, q } : { u: 87 - 78 * ((q - 0.5) * 2), side: -1, q }; }
  return null;
}
/** The world place of a point u along a segment at a perpendicular v. */
export const segPoint = (seg, u, v) => { const X = lat(seg.i), Y = lat(seg.j); return seg.a === 0 ? [X + u, Y + v] : [X + v, Y + u]; };
export const segYaw = (seg, du, dv) => yawOf(seg.a, du, dv);
