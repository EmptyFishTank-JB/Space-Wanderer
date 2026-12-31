// A city's life (job 2 of "cities that feel alive"): ground traffic, air traffic, the monorail, pedestrians, workers, ships at the port and ad blimps, as a list of
// boxes the card draws in ONE instanced draw (gpu-city-life-draw.js). Everything is a pure function of the plan, the seed, the clock and the player's place, except
// the ground cars near the player, which are a small lane-following simulation (fixed step; a replay from the same start is the same cars). The port's frame, as the
// plan's: meters, x north, y east, z up.
//
//   ground traffic: cars, vans and trucks on the street grid's lanes (right-hand), signals at each intersection, car-following that queues behind a stop; fully
//                   simulated only within SIM_R of the player (CAR_CAP agents), and beyond that, statistical: light specks sliding along the far lanes (FAR_CAP).
//   air traffic:    flying cars and shuttles on stacked sky lanes over the streets (a layer for each heading), cycles precomputed per flyer; separation from the player's ship.
//   rail:           an elevated loop through the districts, lit trains on a timetable (dwell, run, ease), stations.
//   pedestrians:    each door's people with a day's routine (work, lunch, shops and parks, home, nightlife near the core), walking the sidewalks; drawn only near the player.
//   workers, cranes, ships landing and leaving at the pads, pad lights, ad blimps with side screens (their ads in the signs' mixed scripts).
import { strHash } from '../render/gfx.js';
import { BLOCK, STREET, DISTRICT } from './gen.js';
import { signFor } from './signs.js';
import { CLASSES } from '../flight/traffic.js';
import { emitFigure } from './figure.js';
import { trafficOf, skyTrafficOf, outdoorShare, umbrellaIn, personRoll } from './conditions.js';

/** The caps and reaches (m), by distance from the player. Nothing beyond them is simulated or drawn. */
export const LIFE = {
  SIM_R: 330, CAR_CAP: 520, POOL_R: 170,      // ground cars fully simulated (and their headlight pools drawn)
  FAR_R: 3200, FAR_CAP: 560,                  // statistical traffic: light specks along the far lanes
  PED_R: 170, PED_CAP: 240, WALK_MAX: 380,    // pedestrians drawn; the longest walk's straight line
  AIR_R: 6500, AIR_NEAR: 1600, AIR_CAP: 90,   // flying traffic drawn, built whole within AIR_NEAR
  RAIL_R: 2600, WORK_R: 700, PORT_R: 1800, BLIMP_R: 9000, SEP_R: 70, SEP_ROVER: 4.5,
  DT: 0.25, WARM: 28,
};
const SKY_DRY = { drop: 0, speed: 1, reach: 6500 };
const NFLY = 70, NSHUTTLE = 10, NBLIMP = 3, NTRAIN = 3, TRAIN_CARS = 4, CAR_L = 15;
export const SIGNAL = { cycle: 44, green0: 18, green1Start: 22, green1End: 40 };

const H = (a, b = 0, c = 0, d = 0) => { let h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519) ^ Math.imul(d | 0, 3266489917)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0; return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
const smooth = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
const mod = (a, n) => ((a % n) + n) % n;
const lat = (c) => 96 * c + 48; // a street's center coordinate from its index
const idxOf = (v) => Math.round((v - 48) / 96);
function mulberry(a) { return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const circ = (h, c) => { const d = Math.abs(mod(h - c + 12, 24) - 12); return d; };
const bump = (h, c, s) => Math.exp(-0.5 * (circ(h, c) / s) ** 2);

/** How busy the streets are at an hour of the day (0..1): two rush hours, a lunchtime, a quiet night. */
export function density(hour) { return Math.min(1, 0.08 + 0.9 * Math.max(bump(hour, 8.1, 1.4), bump(hour, 17.6, 1.7)) + 0.3 * bump(hour, 12.8, 2.6) + 0.18 * bump(hour, 21, 2)); }
/** The local solar hour (0..24, 12 at noon) at a place on a world: the star's direction and the place's normal, both body-fixed, and the spin axis. */
export function hourOf(sunB, nb, ax) {
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], nrm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  const e = nrm([ax[1] * nb[2] - ax[2] * nb[1], ax[2] * nb[0] - ax[0] * nb[2], ax[0] * nb[1] - ax[1] * nb[0]]), kp = dot(nb, ax), np = nrm([nb[0] - ax[0] * kp, nb[1] - ax[1] * kp, nb[2] - ax[2] * kp]);
  return mod(12 - (Math.atan2(dot(sunB, e), dot(sunB, np)) * 12) / Math.PI, 24);
}
/** The signal at the intersection (i, j) for a lane along axis a (0: along x, 1: along y) at time t: true for green. */
export function signalGreen(seedN, i, j, a, t) {
  const p = mod(t + SIGNAL.cycle * H(seedN, i, j), SIGNAL.cycle);
  return a === 0 ? p < SIGNAL.green0 : p >= SIGNAL.green1Start && p < SIGNAL.green1End;
}

// ───────── the boxes ─────────
const NREC = 12;
class Boxes {
  // (the count by tag is taken when the tag changes, not a keyed write a box: the city's life puts thousands of boxes a frame; `by` is current once read through counts())
  constructor(cap) { this.a = new Float32Array(cap * NREC); this.cap = cap; this.n = 0; this.by = {}; this._tag = 'x'; this._n0 = 0; }
  reset() { this.n = 0; this.by = {}; this._n0 = 0; }
  get tag() { return this._tag; }
  set tag(t) { this.flushTag(); this._tag = t; }
  flushTag() { const k = this.n - this._n0; if (k > 0) this.by[this._tag] = (this.by[this._tag] || 0) + k; this._n0 = this.n; }
  /** The boxes made by tag so far. */
  counts() { this.flushTag(); return this.by; }
  /** A box: its x, y, bottom z, yaw (forward is (cos yaw, sin yaw)); length (along forward), width, height; color; emissive; kind (0 solid, 1 screen (slot), 2 light: grown to stay a few pixels). */
  box(x, y, z, yaw, sx, sy, sz, c, em = 0, kind = 0) {
    if (this.n >= this.cap) return;
    const o = this.n++ * NREC, a = this.a;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = yaw; a[o + 4] = sx; a[o + 5] = sy; a[o + 6] = sz; a[o + 7] = kind; a[o + 8] = c[0]; a[o + 9] = c[1]; a[o + 10] = c[2]; a[o + 11] = em;
  }
  /** A box placed in a body's frame: (ox forward, oy left... right, oz up) from the body's origin and yaw. */
  part(x, y, z, yaw, ox, oy, oz, sx, sy, sz, c, em = 0, kind = 0) {
    const cy = Math.cos(yaw), sy_ = Math.sin(yaw);
    this.box(x + ox * cy - oy * sy_, y + ox * sy_ + oy * cy, z + oz, yaw, sx, sy, sz, c, em, kind);
  }
}
const rgb = (r, g, b) => [r / 255, g / 255, b / 255];
const WHITE = rgb(255, 244, 214), RED = rgb(255, 30, 24), GREEN = rgb(40, 255, 110), AMBER = rgb(255, 170, 60), BLACK = rgb(14, 15, 20), DARK = rgb(34, 36, 44);
const CAR_COLORS = [rgb(205, 205, 210), rgb(36, 38, 46), rgb(168, 40, 38), rgb(40, 90, 150), rgb(210, 170, 60), rgb(90, 96, 104), rgb(20, 120, 110), rgb(236, 236, 236), rgb(120, 70, 140)];
const SKIN = [rgb(255, 214, 178), rgb(224, 172, 128), rgb(168, 112, 76), rgb(112, 74, 50), rgb(206, 224, 236)];
const CLOTHES = [rgb(70, 80, 100), rgb(160, 60, 70), rgb(70, 130, 110), rgb(210, 190, 90), rgb(220, 220, 224), rgb(52, 52, 60), rgb(150, 100, 170), rgb(220, 120, 60)];
const HIVIS = rgb(255, 150, 20);

// ───────── the street graph ─────────
/** The streets of a plan: line coordinates, which intersections exist (inside the city, outside the port's field). */
export function streetGraph(plan) {
  const [cx, cy] = plan.center, R = plan.radius, F = plan.field, seedN = strHash(`${plan.seed}:life`) >>> 0;
  const ok = (i, j) => { const x = lat(i), y = lat(j); if (Math.hypot(x - cx, y - cy) > R * 0.96) return false; if (x > F.x0 && x < F.x1 && y > F.y0 && y < F.y1) return false; return true; };
  return { ok, seedN, cx, cy, R, F };
}
const districtAt = (g, x, y) => { const rho = Math.hypot(x - g.cx, y - g.cy) / g.R; return rho < 0.26 ? DISTRICT.core : rho < 0.52 ? DISTRICT.mid : DISTRICT.housing; };

// ───────── ground traffic ─────────
const TYPES = [{ id: 'car', len: 4.4, wid: 1.85, hgt: 1.45, v0: 13 }, { id: 'van', len: 5.6, wid: 2.0, hgt: 2.0, v0: 12 }, { id: 'truck', len: 9.5, wid: 2.5, hgt: 3.1, v0: 10 }];
const B_DEC = 4.5, TAU = 0.9, MIN_GAP = 1.4;
/** Krauss's safe speed: the fastest a car can go and still stop behind a leader going vl at a gap. */
/** The speed a car may keep with `gap` m to a leader doing `vl` m/s (the longest headway wins). k: the weather's longer headway (1 in the dry; conditions.js trafficOf().gap): both the time gap and the standing gap grow by it. */
export const safeSpeed = (gap, vl, k = 1) => { const b = B_DEC * TAU * k; return -b + Math.sqrt(b * b + vl * vl + 2 * B_DEC * Math.max(0, gap - MIN_GAP * k)); };

const DRY = { speed: 1, gap: 1, density: 1 };
export class Traffic {
  constructor(plan, seed) {
    this.plan = plan; this.g = streetGraph(plan); this.seedN = this.g.seedN ^ (strHash(String(seed ?? '')) >>> 0);
    this.cars = []; this.slow = { speed: 1, gap: 1, density: 1 }; this.t = 0; this.nextId = 1; this.rnd = mulberry(this.seedN); this.started = false; this.player = null; this.hour = 12;
  }
  green(i, j, a, t) { return signalGreen(this.seedN, i, j, a, t); }
  target(eye) {
    const d = Math.hypot(eye[0] - this.g.cx, eye[1] - this.g.cy), inCity = Math.min(1, Math.max(0.12, (this.g.R - d) / LIFE.SIM_R * 0.5 + 0.5));
    return Math.round(LIFE.CAR_CAP * density(this.hour) * inCity * this.slow.density);
  }
  /** A lane's world position: x, y of a car on axis a, line k, direction d, at u along it. */
  static place(a, k, d, u) { return a === 0 ? [u, lat(k) + d * 4.5] : [lat(k) - d * 4.5, u]; }
  addCar(a, k, d, u, v = 0, type = null) {
    const r = this.rnd, hr = r();
    const tp = type || TYPES[hr < 0.64 ? 0 : hr < 0.82 ? 1 : 2];
    const [x, y] = Traffic.place(a, k, d, u), dist = districtAt(this.g, x, y);
    const c = { id: this.nextId++, a, line: k, d, u, v, tp, len: tp.len, v0: tp.v0 * (dist === DISTRICT.core ? 0.7 : 1) * (0.85 + 0.3 * r()), col: CAR_COLORS[(r() * CAR_COLORS.length) | 0], brake: false, ox: 0, oy: 0, turns: 0, yaw: a === 0 ? (d > 0 ? 0 : Math.PI) : d * Math.PI / 2, dead: false };
    this.cars.push(c); return c;
  }
  /** The next intersection along a car's lane: its index, center coordinate. */
  static nextNode(c) { const m = c.d > 0 ? Math.floor((c.u - 48) / 96) + 1 : Math.ceil((c.u - 48) / 96) - 1; return m; }
  nodeOf(c, m) { return c.a === 0 ? [m, c.line] : [c.line, m]; }
  free(a, k, d, u, gap) { for (const c of this.cars) if (c.a === a && c.line === k && c.d === d && Math.abs(c.u - u) < gap) return false; return true; }
  /** One spawn attempt in a disc round the eye (annulus [r0, r1]); true if a car was put on. */
  spawn(eye, r0, r1) {
    const r = this.rnd, th = r() * Math.PI * 2, rr = Math.sqrt(r0 * r0 + (r1 * r1 - r0 * r0) * r()), px = eye[0] + Math.cos(th) * rr, py = eye[1] + Math.sin(th) * rr, a = r() < 0.5 ? 0 : 1, d = r() < 0.5 ? 1 : -1;
    const k = idxOf(a === 0 ? py : px), u = a === 0 ? px : py, [x, y] = Traffic.place(a, k, d, u), g = this.g;
    if (Math.hypot(x - g.cx, y - g.cy) > g.R * 0.94 || (x > g.F.x0 - 20 && x < g.F.x1 + 20 && y > g.F.y0 - 20 && y < g.F.y1 + 20)) return false;
    const w = districtAt(g, x, y) === DISTRICT.core ? 1 : districtAt(g, x, y) === DISTRICT.mid ? 0.7 : 0.4;
    if (r() > w) return false;
    // (only between intersections: not inside one)
    const m = Traffic.nextNode({ u, d }), um = lat(m); if (Math.abs(u - um) < 14 || Math.abs(u - (um - d * 96)) < 14) return false;
    const [i, j] = a === 0 ? [m, k] : [k, m]; if (!g.ok(i, j)) return false;
    if (!this.free(a, k, d, u, 16)) return false;
    if (this.obstacles && this.obstacles(this.t, eye).some((ob) => ob.a === a && ob.line === k && ob.d === d && Math.abs(ob.u - u) < 16 + ob.len / 2)) return false;
    this.addCar(a, k, d, u, 6 + r() * 4); return true;
  }
  /** Start (or restart) round an eye: fill the disc, then settle for WARM seconds. */
  reset(t, eye, hour) {
    this.cars.length = 0; this.nextId = 1; this.hour = hour; this.rnd = mulberry(this.seedN ^ (Math.floor(t / 60) * 7919) ^ ((eye[0] / 50) | 0) * 31 ^ ((eye[1] / 50) | 0) * 131);
    const want = this.target(eye);
    for (let tries = 0; this.cars.length < want && tries < want * 40; tries++) this.spawn(eye, 0, LIFE.SIM_R);
    this.t = t - LIFE.WARM; this.started = true; this.eye = eye;
    while (this.t + LIFE.DT <= t + 1e-6) this.step(LIFE.DT);
  }
  /** Advance to time t with the eye at `eye` (port frame) and the clock's hour; the player: { x, y, z } or null (a rover on the street). */
  update(t, eye, hour, player = null, slow = null) {
    this.slow = slow || DRY; this.player = player; this.hour = hour; this.eye = eye;
    if (!this.started || t < this.t - 1 || t - this.t > 40) { this.reset(t, eye, hour); return; }
    let n = 0; while (this.t + LIFE.DT <= t + 1e-6 && n++ < 200) this.step(LIFE.DT);
  }
  step(dt) {
    const t = (this.t += dt), g = this.g, cars = this.cars, lanes = new Map(), eye = this.eye, P = this.player;
    const OB = this.obstacles ? this.obstacles(t, eye) : null; // (the street pass's buses: vehicles on a timetable that the cars queue behind: src/city/streets.js busObstacles)
    for (const c of cars) { const key = ((c.line + 1024) * 2 + (c.d > 0 ? 1 : 0)) * 2 + c.a; let l = lanes.get(key); if (!l) lanes.set(key, (l = [])); l.push(c); }
    for (const arr of lanes.values()) {
      const d = arr[0].d; arr.sort((p, q) => (q.u - p.u) * d);
      for (let i = 0; i < arr.length; i++) {
        const c = arr[i], lead = i ? arr[i - 1] : null;
        let gap = 1e9, vl = 0;
        if (lead) { gap = (lead.u - c.u) * d - (lead.len + c.len) / 2; vl = lead.v; }
        // the signal ahead: a stop line before the intersection, unless the car cannot stop for it
        const m = Traffic.nextNode(c), [ni, nj] = this.nodeOf(c, m), um = lat(m), stopU = um - d * (STREET / 2 + 0.8), ds = (stopU - (c.u + d * c.len / 2)) * d;
        if (ds > -0.6 && ds < 90 && g.ok(ni, nj) && !this.green(ni, nj, c.a, t) && ds > (c.v * c.v) / (2 * 7)) { if (ds < gap) { gap = ds; vl = 0; } }
        if (OB) for (const ob of OB) if (ob.a === c.a && ob.line === c.line && ob.d === d) { const gp = (ob.u - c.u) * d - (ob.len + c.len) / 2; if (gp > -3 && gp < gap) { gap = gp; vl = ob.v; } }
        // a vehicle of the player's on the street (a rover): a wall
        if (P && P.z < LIFE.SEP_ROVER) {
          const lanePos = Traffic.place(c.a, c.line, c.d, c.u), across = c.a === 0 ? Math.abs(P.y - lanePos[1]) : Math.abs(P.x - lanePos[0]), ahead = ((c.a === 0 ? P.x : P.y) - c.u) * d;
          if (across < 3.4 && ahead > 0 && ahead - 2.4 - c.len / 2 < gap) { gap = ahead - 2.4 - c.len / 2; vl = 0; }
        }
        const SL = this.slow, vs = safeSpeed(gap, vl, SL.gap), nv = Math.max(0, Math.min(c.v0 * SL.speed, vs, c.v + 2.6 * (0.6 + 0.4 * SL.speed) * dt));
        c.brake = nv < c.v - 0.02 * dt || nv < 0.4; c.v = nv;
        const before = (c.u - um) * d;
        c.u += d * c.v * dt;
        if (before < 0 && (c.u - um) * d >= 0) this.cross(c, m);
      }
    }
    // (the old offset of a turn fades; cars leave past the disc or the city)
    const k = Math.exp(-dt * 2.4), out = LIFE.SIM_R * 1.12, want = this.target(eye);
    for (const c of cars) {
      c.ox *= k; c.oy *= k;
      const [x, y] = Traffic.place(c.a, c.line, c.d, c.u);
      if (Math.hypot(x - eye[0], y - eye[1]) > out || Math.hypot(x - g.cx, y - g.cy) > g.R * 0.97) c.dead = true;
      const hd = c.a === 0 ? (c.d > 0 ? 0 : Math.PI) : c.d * Math.PI / 2; let dy = mod(hd - c.yaw + Math.PI, Math.PI * 2) - Math.PI; c.yaw += dy * Math.min(1, dt * 5);
    }
    if (cars.length > want * 1.1) { let extra = cars.length - want; for (let i = cars.length - 1; i >= 0 && extra > 0; i--) { const c = cars[i], [x, y] = Traffic.place(c.a, c.line, c.d, c.u); if (Math.hypot(x - eye[0], y - eye[1]) > LIFE.SIM_R * 0.55) { c.dead = true; extra--; } } }
    this.cars = cars.filter((c) => !c.dead);
    for (let n = 0; this.cars.length < want && n < 8; n++) this.spawn(eye, LIFE.SIM_R * 0.8, LIFE.SIM_R);
  }
  /** A car passes the center of intersection m: straight on or a turn (toward the middle in the morning, out in the evening). */
  cross(c, m) {
    const g = this.g, hx = c.a === 0 ? c.d : 0, hy = c.a === 1 ? c.d : 0, [i0, j0] = this.nodeOf(c, m);
    const x = lat(i0), y = lat(j0), inward = this.hour >= 4.5 && this.hour < 12 ? 1 : this.hour >= 15 && this.hour < 21 ? -1 : 0;
    const opts = [[hx, hy, 0.62], [-hy, hx, 0.19], [hy, -hx, 0.19]]; // (straight, right, left)
    const w = [];
    for (const [dx, dy, base] of opts) {
      const ni = i0 + (dx ? Math.sign(dx) : 0), nj = j0 + (dy ? Math.sign(dy) : 0);
      if (!g.ok(ni, nj)) { w.push(0); continue; }
      const toward = ((g.cx - x) * dx + (g.cy - y) * dy) / (Math.hypot(g.cx - x, g.cy - y) || 1);
      w.push(base * (1 + 0.9 * inward * toward));
    }
    const sum = w[0] + w[1] + w[2];
    if (sum <= 0) { c.dead = true; return; }
    let u = H(c.id, c.turns++, this.seedN) * sum, pick = 0; while (pick < 2 && u >= w[pick]) { u -= w[pick]; pick++; }
    if (pick === 0) return;
    const [dx, dy] = opts[pick], before = Traffic.place(c.a, c.line, c.d, c.u);
    const a2 = dx ? 0 : 1, d2 = dx ? Math.sign(dx) : Math.sign(dy);
    // (the new lane: the line is the intersection's other index; the position starts at the intersection's center)
    const ln = a2 === 0 ? j0 : i0, u2 = a2 === 0 ? x : y;
    c.a = a2; c.d = d2; c.line = ln; c.u = u2;
    const after = Traffic.place(c.a, c.line, c.d, c.u); c.ox += before[0] - after[0]; c.oy += before[1] - after[1];
  }
  /** The car's place now (lane + the turn's fading offset), and its yaw. */
  pose(c, ahead = 0) { const [x, y] = Traffic.place(c.a, c.line, c.d, c.u + c.d * c.v * ahead); return [x + c.ox, y + c.oy, c.yaw]; }
}

/** The statistical traffic beyond the simulated disc: [{ x, y, yaw, kind, id }] light-carrying specks on the lanes within FAR_R of the eye, at time t (a function of the seed, the clock and the hour only). */
export function farTraffic(plan, seedN, t, hour, eye, out = []) {
  const g = streetGraph(plan), dens = density(hour), cap = LIFE.FAR_CAP, perKm = 3.2 * dens + 0.2, R2 = LIFE.FAR_R * LIFE.FAR_R, nearR2 = (LIFE.SIM_R * 1.05) ** 2;
  const span = 2 * g.R, kLo = idxOf(g.cy - g.R), kHi = idxOf(g.cy + g.R), start = out.length;
  for (let a = 0; a < 2; a++) {
    const c0 = a === 0 ? g.cy : g.cx;
    for (let k = idxOf(c0 - g.R); k <= idxOf(c0 + g.R); k++) {
      const fixed = lat(k), off = fixed - (a === 0 ? eye[1] : eye[0]); if (Math.abs(off) > LIFE.FAR_R) continue;
      for (let d = -1; d <= 1; d += 2) {
        const n = Math.round(perKm * span / 1000 * (0.6 + 0.8 * H(seedN, a, k, d))), u0 = (a === 0 ? g.cx : g.cy) - g.R, sp = (a === 0 ? 9 : 9) + 5 * (1 - dens);
        for (let j = 0; j < n; j++) {
          const v = sp * (0.8 + 0.4 * H(seedN, a, k, d * 977 + j)), u = u0 + mod(H(seedN + 1, a, k, d * 131 + j) * span + d * v * t * (1 - 0.4 * dens * dens), span), [x, y] = Traffic.place(a, k, d, u);
          const dx = x - eye[0], dy = y - eye[1], r2 = dx * dx + dy * dy; if (r2 > R2 || r2 < nearR2) continue;
          if (Math.hypot(x - g.cx, y - g.cy) > g.R * 0.94 || (x > g.F.x0 && x < g.F.x1 && y > g.F.y0 && y < g.F.y1)) continue;
          out.push({ x, y, yaw: a === 0 ? (d > 0 ? 0 : Math.PI) : d * Math.PI / 2, id: ((a * 2048 + k + 1024) * 2 + (d > 0 ? 1 : 0)) * 256 + (j & 255) });
        }
      }
    }
  }
  void kLo; void kHi;
  if (out.length - start > cap) { // (thin by a hash, the same set every time)
    const keep = cap / (out.length - start), kept = out.slice(start).filter((s) => H(seedN + 5, s.id) < keep);
    out.length = start; for (const s of kept) { if (out.length - start >= cap) break; out.push(s); }
  }
  return out;
}

// ───────── air traffic ─────────
const LAYER_ALT = [120, 142, 164, 186]; // north, south, east, west (m over the streets)
function flyerCycle(plan, seedN, k, shuttle) {
  const g = streetGraph(plan), R = plan.radius * 0.8, nodes = [];
  const rnd = (n) => H(seedN + 11, k, n), pick = (n) => { for (let tries = 0; tries < 30; tries++) { const th = rnd(n * 3) * 6.283, r = Math.sqrt(rnd(n * 3 + 1)) * R, i = idxOf(g.cx + Math.cos(th) * r), j = idxOf(g.cy + Math.sin(th) * r + tries); if (g.ok(i, j)) return [lat(i), lat(j)]; } return [lat(idxOf(g.cx)), lat(idxOf(g.cy))]; };
  const M = 5; for (let n = 0; n < M; n++) nodes.push(pick(n));
  const sp = (shuttle ? 34 : 24) + 12 * rnd(40), legs = []; let T = 0;
  for (let n = 0; n < M; n++) {
    const A = nodes[n], B = nodes[(n + 1) % M], xFirst = rnd(50 + n) < 0.5, C = xFirst ? [B[0], A[1]] : [A[0], B[1]], d1 = Math.hypot(C[0] - A[0], C[1] - A[1]), d2 = Math.hypot(B[0] - C[0], B[1] - C[1]), tot = d1 + d2 + 1;
    legs.push({ A, C, B, d1, d2, t0: T, dur: tot / sp + 2 }); T += tot / sp + 2;
  }
  return { legs, T, shuttle, col: CAR_COLORS[(rnd(60) * CAR_COLORS.length) | 0], phase: rnd(70) * T, alt0: (shuttle ? 70 : 0) + 3 * rnd(80), blink: rnd(90) };
}
const layerOf = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 1) : (dy > 0 ? 2 : 3));
/** A flyer's place at time t: { x, y, z, yaw, vx, vy } on its cycle. */
export function flyerAt(f, t) {
  const tt = mod(t + f.phase, f.T); let L = f.legs[0]; for (const l of f.legs) if (tt >= l.t0) L = l;
  const u = Math.min(1, (tt - L.t0) / L.dur), s = u * (L.d1 + L.d2);
  let x, y, dx, dy;
  if (s < L.d1 || L.d2 < 1) { const q = L.d1 ? s / L.d1 : 0; x = L.A[0] + (L.C[0] - L.A[0]) * q; y = L.A[1] + (L.C[1] - L.A[1]) * q; dx = L.C[0] - L.A[0]; dy = L.C[1] - L.A[1]; }
  else { const q = (s - L.d1) / L.d2; x = L.C[0] + (L.B[0] - L.C[0]) * q; y = L.C[1] + (L.B[1] - L.C[1]) * q; dx = L.B[0] - L.C[0]; dy = L.B[1] - L.C[1]; }
  const l1 = layerOf(L.C[0] - L.A[0], L.C[1] - L.A[1]), l2 = layerOf(L.B[0] - L.C[0], L.B[1] - L.C[1]), cornerS = Math.abs(s - L.d1);
  let alt = LAYER_ALT[s < L.d1 ? l1 : l2];
  if (L.d1 > 1 && L.d2 > 1 && cornerS < 36) { const a1 = LAYER_ALT[l1], a2 = LAYER_ALT[l2], q = smooth((s - L.d1 + 36) / 72); alt = a1 + (a2 - a1) * q; }
  const hl = Math.hypot(dx, dy) || 1, yaw = Math.atan2(dy, dx);
  return { x, y, z: alt + f.alt0 + 2 * Math.sin(t * 0.7 + f.blink * 9), yaw, hx: dx / hl, hy: dy / hl };
}
/** A flyer pushed off by the player's ship (a simple separation): the point moved away from the eye if closer than SEP_R. */
export function separate(p, eye) {
  const dx = p.x - eye[0], dy = p.y - eye[1], dz = p.z - eye[2], d = Math.hypot(dx, dy, dz);
  if (d >= LIFE.SEP_R || d < 1e-3) { if (d < 1e-3) return { ...p, z: p.z + LIFE.SEP_R }; return p; }
  const k = LIFE.SEP_R / d; return { ...p, x: eye[0] + dx * k, y: eye[1] + dy * k, z: eye[2] + dz * k };
}

// ───────── rail ─────────
/** The monorail's loop: a rectangle on street lines beyond the port's field, six stations, a timetable. */
export function buildRail(plan) {
  const g = streetGraph(plan), F = plan.field; let nX = Math.min(18, Math.max(5, Math.round(0.55 * g.R / 96))), nY = Math.min(9, Math.max(2, Math.round(0.28 * g.R / 96)));
  const X0 = lat(Math.ceil((F.x1 + 24 - 48) / 96)), jc = idxOf(g.cy);
  const corner = () => { const x1 = X0 + 96 * nX, y0 = lat(jc - nY), y1 = lat(jc + nY); return [[X0, y0], [x1, y0], [x1, y1], [X0, y1]]; };
  while ((nX > 3 || nY > 1) && corner().some(([x, y]) => Math.hypot(x - g.cx, y - g.cy) > g.R * 0.86)) { if (nX > 3) nX--; if (nY > 1 && nX < 9) nY--; }
  const [A, B, C, D] = corner(), sides = [{ p0: A, p1: [A[0], D[1]] }, { p0: [A[0], D[1]], p1: C }, { p0: C, p1: [C[0], A[1]] }, { p0: [C[0], A[1]], p1: A }];
  // (the loop runs +y along the west side (the port's), +x... in order: (X0,y0) -> (X0,y1) -> (x1,y1) -> (x1,y0) -> back)
  void B;
  const lens = sides.map((s) => Math.hypot(s.p1[0] - s.p0[0], s.p1[1] - s.p0[1])), cum = []; let len = 0; for (const l of lens) { cum.push(len); len += l; }
  const names = ['PORT', 'NORTH MARKET', 'EASTGATE', 'THE STACKS', 'LANTERN SQ', 'SOUTH QUAY'];
  const marks = [[0, 0.5], [1, 0.25], [1, 0.75], [2, 0.5], [3, 0.25], [3, 0.75]];
  const stations = marks.map(([s, q], n) => ({ s: cum[s] + lens[s] * q, name: names[n] })).sort((a, b) => a.s - b.s);
  const DWELL = 18, V = 16, legs = []; let T = 0;
  for (let i = 0; i < stations.length; i++) { const a = stations[i].s, b = i + 1 < stations.length ? stations[i + 1].s : stations[0].s + len, run = (b - a) / V; legs.push({ i, s0: a, s1: b, dwell: DWELL, run, t0: T }); T += DWELL + run; }
  return { sides, lens, cum, len, stations, legs, cycle: T, dwell: DWELL, V, nTrains: NTRAIN, height: 14 };
}
/** A point on the loop at arc length s: { x, y, yaw }. */
export function railAt(rail, s) {
  s = mod(s, rail.len); let i = 3; for (let k = 0; k < 4; k++) if (s < rail.cum[k] + rail.lens[k]) { i = k; break; }
  const S = rail.sides[i], q = (s - rail.cum[i]) / rail.lens[i], dx = S.p1[0] - S.p0[0], dy = S.p1[1] - S.p0[1];
  return { x: S.p0[0] + dx * q, y: S.p0[1] + dy * q, yaw: Math.atan2(dy, dx) };
}
/** Where train k's head is at time t (arc length on the loop) and what it is doing: { s, state: 'dwell' | 'run', station }. */
export function trainAt(rail, k, t) {
  const tau = mod(t + (k * rail.cycle) / rail.nTrains, rail.cycle); let L = rail.legs[0]; for (const l of rail.legs) if (tau >= l.t0) L = l;
  const u = tau - L.t0;
  if (u < L.dwell) return { s: mod(L.s0, rail.len), state: 'dwell', station: L.i };
  return { s: mod(L.s0 + (L.s1 - L.s0) * smooth((u - L.dwell) / L.run), rail.len), state: 'run', station: L.i };
}
/** How many trains run at an hour: all in the rush, two by day, one at night. */
export const trainsRunning = (hour) => (hour >= 5.5 && hour < 23.5 ? ((hour >= 6.5 && hour < 9.5) || (hour >= 16 && hour < 19.5) ? 3 : 2) : 1);
/** The times of day (s into the cycle) train k stands at each station: the timetable. */
export const arrivals = (rail, k) => rail.legs.map((l) => ({ station: l.i, at: mod(l.t0 - (k * rail.cycle) / rail.nTrains, rail.cycle), dwell: l.dwell }));

// ───────── pedestrians ─────────
/** Doors and parks: the places people go. A door is the sidewalk in front of a building's entrance (the plan's `entrances`, moved onto the street). */
export function placesOf(plan) {
  if (plan._places) return plan._places;
  const E = plan.entrances, doors = [], grid = new Map(), cell = (v) => Math.floor(v / BLOCK);
  for (let n = 0; n < E.length; n += 4) {
    const rec = plan.recs[E[n]], wx = E[n + 1], wy = E[n + 2], street = lat(Math.round((wx - 48) / 96)); // (the street along the building's -x side)
    doors.push({ x: street + (wx > street ? 7.2 : -7.2), y: wy + (H(strHash(String(plan.seed)), n, 3) - 0.5) * 6, dist: rec.dist, h: rec.h, raw: [wx, wy], rec: E[n] });
  }
  doors.forEach((d, i) => { const k = `${cell(d.x)},${cell(d.y)}`; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); });
  const parks = plan.parks.map((p) => ({ x: lat(Math.round((p.x - 48) / 96)) + 7.2, y: p.y, park: true }));
  return (plan._places = { doors, grid, parks, cell });
}
const near = (P, x, y, r) => { const out = []; const c = P.cell; for (let i = c(x - r); i <= c(x + r); i++) for (let j = c(y - r); j <= c(y + r); j++) { const l = P.grid.get(`${i},${j}`); if (l) for (const d of l) if (Math.hypot(P.doors[d].x - x, P.doors[d].y - y) <= r) out.push(d); } return out; };
const HOME = { [DISTRICT.core]: 70, [DISTRICT.mid]: 40, [DISTRICT.housing]: 20 };
const WALK_V = 1.35;
function walkPath(a, b, seedN) {
  const row = lat(Math.floor((a.y - 48) / 96)) + (H(seedN, 4, Math.round(a.x)) < 0.5 ? 7.2 : -7.2); // (the sidewalk of the street just south of the start)
  const pts = [[a.x, a.y], [a.x, row], [b.x, row], [b.x, b.y]], out = [pts[0]];
  for (const p of pts.slice(1)) { const q = out[out.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) out.push(p); }
  let len = 0; const cum = [0]; for (let i = 1; i < out.length; i++) { len += Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]); cum.push(len); }
  return { pts: out, cum, len };
}
/** A person's day: the trips (hours into the day, a leg of the walk between two places each), cached on the plan. */
export function tripsOf(plan, home, k) {
  const P = placesOf(plan), key = home * 16 + k, cache = (plan._trips ||= new Map());
  let tr = cache.get(key); if (tr) return tr;
  const sd = strHash(String(plan.seed)) ^ 0x51ed, h = (n) => H(sd, home, k, n), me = P.doors[home]; tr = [];
  const nc = (P.nc ||= new Map()); let nh = nc.get(home); if (!nh) nc.set(home, (nh = { c: near(P, me.x, me.y, LIFE.WALK_MAX), core: near(P, me.x, me.y, 700).filter((d) => P.doors[d].dist === DISTRICT.core) }));
  const cands = nh.c, work = cands.filter((d) => P.doors[d].dist <= DISTRICT.industrial && d !== home), shops = cands.filter((d) => d !== home), core = nh.core;
  if (!work.length) { cache.set(key, tr); return tr; }
  const W = P.doors[work[(h(1) * work.length) | 0]], seedN = sd + home * 31 + k;
  const add = (t0, from, to) => { const path = walkPath(from, to, seedN + tr.length), dur = path.len / (WALK_V * (0.9 + 0.2 * h(30 + tr.length))) / 3600; tr.push({ t0, t1: t0 + dur, from, to, path, park: !!to.park, seen: !!to.park }); return t0 + dur; };
  const night = h(2) < 0.09, out = h(3) < 0.35;
  if (night) {
    const V = core.length ? P.doors[core[(h(4) * core.length) | 0]] : W;
    const e = add(20.8 + 2.7 * h(5), me, V); add(Math.max(e + 0.5, 25 + 2 * h(6)), V, me);
  } else {
    const go = 6.9 + 1.5 * h(7); add(go, me, W);
    const off = 17.8 + 2.2 * h(8);
    if (h(9) < 0.55) { // (lunch: a park or a shop, and back)
      const spot = h(10) < 0.4 && P.parks.length ? P.parks.reduce((b, p) => (Math.hypot(p.x - W.x, p.y - W.y) < Math.hypot(b.x - W.x, b.y - W.y) ? p : b), P.parks[0]) : P.doors[shops[(h(11) * shops.length) | 0]];
      if (Math.hypot(spot.x - W.x, spot.y - W.y) < 520) { const t0 = 11.5 + 1.1 * h(12), e = add(t0, W, spot); add(e + 0.35 + 0.4 * h(13), spot, W); }
    }
    if (out && core.length) { const V = P.doors[core[(h(14) * core.length) | 0]], e = add(off, W, V); add(Math.max(e + 0.4, 21.4 + 2.4 * h(15)), V, me); }
    else add(off, W, me);
  }
  cache.set(key, tr); return tr;
}
/** A person's place at an hour of the day: { x, y, yaw, moving, phase } or null (inside). */
export function pedAt(trips, hour) {
  for (let n = 0; n < trips.length; n++) {
    const T = trips[n];
    for (const hh of [hour, hour + 24]) {
      if (hh >= T.t0 && hh <= T.t1) {
        const q = (hh - T.t0) / (T.t1 - T.t0), s = q * T.path.len, c = T.path.cum; let i = 1; while (i < c.length - 1 && s > c[i]) i++;
        const a = T.path.pts[i - 1], b = T.path.pts[i], f = (s - c[i - 1]) / ((c[i] - c[i - 1]) || 1);
        return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, yaw: Math.atan2(b[1] - a[1], b[0] - a[0]), moving: true, phase: s / 0.72, to: T.to };
      }
      const nx = trips[n + 1]; // (a park visit: standing there until the walk back begins)
      if (T.seen && nx && hh > T.t1 && hh < nx.t0) return { x: T.to.x, y: T.to.y + 1.5 * Math.sin(n * 7 + 1), yaw: 0.6 * n, moving: false, phase: 0, to: T.to };
    }
  }
  return null;
}
/** The pedestrians within PED_R of the eye (nearest PED_CAP): [{ x, y, yaw, moving, phase, id }]. */
export function pedestrians(plan, hour, eye, out = [], rain = 0) {
  const P = placesOf(plan), R = LIFE.PED_R, start = out.length;
  for (const d of near(P, eye[0], eye[1], R + LIFE.WALK_MAX)) {
    const D = P.doors[d], n = HOME[D.dist]; if (!n) continue;
    for (let k = 0; k < n; k++) {
      const tr = tripsOf(plan, d, k); if (!tr.length) continue;
      const p = pedAt(tr, hour); if (!p) continue;
      const dx = p.x - eye[0], dy = p.y - eye[1], r2 = dx * dx + dy * dy; if (r2 > R * R) continue;
      const id = d * 16 + k; if (rain > 0.05 && personRoll(id, 1) >= outdoorShare('walk', rain)) continue; // (the rain keeps most indoors)
      out.push({ ...p, id, r2, umbrella: rain > 0.1 && umbrellaIn('walk', true, rain, personRoll(id, 2)) });
    }
  }
  if (out.length - start > LIFE.PED_CAP) { const part = out.splice(start).sort((a, b) => a.r2 - b.r2).slice(0, LIFE.PED_CAP); out.push(...part); }
  return out;
}

// ───────── workers, cranes, the port ─────────
/** The industrial yard's cranes: [{ x, y, h, spin, phase, workers }]: a few sheds' yards. */
export function cranesOf(plan) {
  if (plan._cranes) return plan._cranes;
  const sd = strHash(String(plan.seed)) ^ 0x3c3c, out = [];
  for (const b of plan.recs) if (b.dist === DISTRICT.industrial && b.flags & 16 && H(sd, Math.round(b.x), Math.round(b.y)) < 0.16 && out.length < 40) out.push({ x: b.x, y: b.y - b.d / 2 - 6.5, h: 22 + 8 * H(sd, 1, Math.round(b.x)), spin: (0.05 + 0.05 * H(sd, 2, Math.round(b.y))) * (H(sd, 3, Math.round(b.x)) < 0.5 ? -1 : 1), phase: H(sd, 4, Math.round(b.x)) * 6.28 });
  return (plan._cranes = out);
}
const gz0 = (c) => 3.5 + c.hgt * 0.5;
const SHIP_CLASSES = CLASSES.filter((c) => ['wren', 'linnet', 'courser', 'tern', 'kestrel', 'latchwing', 'mule'].includes(c.id));
/** The ship at a pad at time t: null, or { x, y, z, yaw, thrust (0..1), landed, cls, state } (a landing, a stay, a lift and a climb out, then the pad is empty a while). */
export function shipAt(plan, p, n, t) {
  const sd = strHash(String(plan.seed)) ^ 0x7e7e, T = 230 + 40 * H(sd, n), tt = t + H(sd, n, 1) * T, cyc = Math.floor(tt / T), tau = tt - cyc * T;
  if (H(sd, n, cyc + 9) > 0.78) return null;
  const cls = SHIP_CLASSES[(H(sd, n, cyc + 3) * SHIP_CLASSES.length) | 0], az = H(sd, n, cyc + 5) * 6.283, az2 = az + 1.2 + H(sd, n, cyc + 6), D = 1000;
  const yawL = az + Math.PI + 0.3 * H(sd, n, cyc + 7), gz = 3.5 + cls.hgt * 0.5;
  if (tau < 50) { const q = smooth(tau / 50), r = D * (1 - q) ** 1.4; return { x: p.x + Math.cos(az) * r, y: p.y + Math.sin(az) * r, z: gz + 240 * (1 - q) ** 1.1 * (r > 0 ? 1 : 0), yaw: q > 0.97 ? yawL : az + Math.PI, thrust: 0.4 + 0.5 * (1 - q), landed: false, cls, state: 'landing' }; }
  if (tau < 128) return { x: p.x, y: p.y, z: gz, yaw: yawL, thrust: 0, landed: true, cls, state: 'landed' };
  if (tau < 152) { const q = smooth((tau - 128) / 24); return { x: p.x, y: p.y, z: gz + 38 * q, yaw: yawL, thrust: 0.7, landed: false, cls, state: 'lift' }; }
  if (tau < 210) { const q = smooth((tau - 152) / 58), r = D * q ** 1.3; return { x: p.x + Math.cos(az2) * r, y: p.y + Math.sin(az2) * r, z: gz + 38 + 220 * q, yaw: az2, thrust: 0.9, landed: false, cls, state: 'climb' }; }
  return null;
}

// ───────── ad blimps ─────────
export function adTexts(plan) {
  const r = mulberry(strHash(`${plan.seed}:ads`)), tx = [{ text: 'MOVE TO LUNA', script: 'latin' }, { text: 'TYCHO CITY HOMES', script: 'latin' }, { text: 'SATURN VIEW LIVING', script: 'latin' }, { text: 'ASTERION STATION', script: 'latin' }, { text: 'NEW LIFE OFF WORLD', script: 'latin' }, { text: 'EMBER 24 - NOODLE', script: 'latin' }];
  for (let i = 0; i < 6; i++) { const s = signFor(r, { city: { peoples: plan.peoples || [] }, district: 0, tall: true }); tx.push({ text: s.text, script: s.script, tongue: s.tongue }); }
  return tx.map((t) => ({ ...t, text: t.text.slice(0, 15) }));
}
export function blimpAt(plan, k, t) {
  const sd = strHash(String(plan.seed)) ^ 0xb11b, R = plan.radius, [cx, cy] = plan.center, M = 5, pts = [];
  for (let i = 0; i < M; i++) { const th = H(sd, k, 20) * 6.283 + (i / M) * 6.283 + (H(sd, k, i) - 0.5) * 0.6, r = R * (0.36 + 0.36 * H(sd, k, i + 8)); pts.push([cx + Math.cos(th) * r, cy + Math.sin(th) * r]); }
  const lens = pts.map((p, i) => Math.hypot(pts[(i + 1) % M][0] - p[0], pts[(i + 1) % M][1] - p[1])), L = lens.reduce((a, b) => a + b, 0), v = 7 + 2 * H(sd, k, 30);
  const s = mod(t * v + H(sd, k, 31) * L, L); let i = 0, acc = 0; while (s > acc + lens[i]) { acc += lens[i]; i++; }
  const A = pts[i], B = pts[(i + 1) % M], q = (s - acc) / lens[i], C = pts[(i + 2) % M];
  const x = A[0] + (B[0] - A[0]) * q, y = A[1] + (B[1] - A[1]) * q, d0 = Math.atan2(B[1] - A[1], B[0] - A[0]), d1 = Math.atan2(C[1] - B[1], C[0] - B[0]);
  const w = smooth((s - acc - lens[i] + 120) / 120), dd = mod(d1 - d0 + Math.PI, 6.283) - Math.PI;
  return { x, y, z: 185 + 55 * H(sd, k, 40) + 6 * Math.sin(t * 0.2 + k), yaw: d0 + dd * w };
}

// ───────── the frame ─────────
/** A city's life, kept with its plan: the sims, the rail, the flyers. */
export class CityLife {
  constructor(plan, seed) {
    this.plan = plan; this.seed = seed ?? plan.seed; this.seedN = (strHash(`${this.seed}:life`) >>> 0);
    this.traffic = new Traffic(plan, this.seed); this.rail = buildRail(plan); this.pads = plan.pads || [];
    this.flyers = Array.from({ length: NFLY + NSHUTTLE }, (_, k) => flyerCycle(plan, this.seedN, k, k >= NFLY));
    this.boxes = new Boxes(16000); this.ads = adTexts(plan); this.cranes = cranesOf(plan); this.counts = {};
  }
  /**
   * One frame's boxes: the clock t (s), the hour of the day, the eye (port frame: x, y, z), opts { rover: the player's vehicle is on the street, life: false to leave it out }.
   * Returns { inst (Float32Array of NREC floats a box), n, counts (what was drawn, by kind) }.
   */
  frame(t, hour, eye, opts = {}) {
    const B = this.boxes, c = (this.counts = {}); B.reset();
    const player = opts.rover === false ? null : { x: eye[0], y: eye[1], z: eye[2] }, cond = opts.cond || null;
    this.rain = cond ? cond.rain : 0; this.sky = cond ? skyTrafficOf(cond) : SKY_DRY;
    this.airLagTo(t, this.sky.speed);
    B.tag = 'cars'; this.traffic.update(t, eye, hour, player, cond ? trafficOf(cond) : null); this.drawCars(B, t, eye);
    B.tag = 'far'; this.drawFar(B, t, hour, eye);
    B.tag = 'rail'; this.drawRail(B, t, hour, eye);
    B.tag = 'ped'; this.drawPeds(B, t, hour, eye);
    B.tag = 'air'; this.drawAir(B, t, eye);
    B.tag = 'port'; this.drawPort(B, t, eye);
    B.tag = 'work'; this.drawWork(B, t, hour, eye);
    B.tag = 'blimp'; this.drawBlimps(B, t, eye);
    Object.assign(c, { boxes: { ...B.counts() }, cars: this.traffic.cars.length });
    return { inst: B.a, n: B.n, counts: c };
  }
  /** The flyers' own clock: slower in weather (a lag that grows while the sky is slow; a clock jump adds none), so a flyer never jumps as the fog comes in. airT(t) is what the flyers' paths are read at. */
  airLagTo(t, speed) {
    const dt = t - (this.airLast ?? t); this.airLast = t;
    if (dt > 0 && dt < 3) this.airLag = (this.airLag || 0) + dt * (1 - speed);
  }
  airT(t) { return t - (this.airLag || 0); }
  drawCars(B, t, eye) {
    for (const c of this.traffic.cars) {
      const [x, y, yaw] = this.traffic.pose(c, Math.min(LIFE.DT, Math.max(0, t - this.traffic.t))), tp = c.tp, d2 = (x - eye[0]) ** 2 + (y - eye[1]) ** 2, base = 0.35;
      B.part(x, y, base, yaw, 0, 0, 0, tp.len, tp.wid, tp.hgt - base, c.col);
      if (tp.id === 'car') B.part(x, y, base, yaw, -0.2, 0, tp.hgt - base, tp.len * 0.5, tp.wid * 0.88, 0.5, DARK);
      B.part(x, y, base, yaw, tp.len / 2 - 0.05, 0, 0.35, 0.18, tp.wid * 0.78, 0.28, WHITE, 3.2, 2);
      B.part(x, y, base, yaw, -tp.len / 2 + 0.05, 0, 0.4, 0.18, tp.wid * 0.8, 0.26, RED, c.brake ? 4.5 : 1.7, 2);
      if (d2 < LIFE.POOL_R ** 2) B.part(x, y, 0.36, yaw, tp.len / 2 + 4, 0, 0, 8, tp.wid * 1.3, 0.04, AMBER, 0.12);
    }
  }
  drawFar(B, t, hour, eye) {
    for (const s of farTraffic(this.plan, this.seedN, t, hour, eye)) {
      B.part(s.x, s.y, 0.6, s.yaw, 2, 0, 0, 0.4, 1.1, 0.6, WHITE, 2.4, 2);
      B.part(s.x, s.y, 0.6, s.yaw, -2, 0, 0, 0.4, 1.1, 0.6, RED, 1.6, 2);
    }
  }
  drawRail(B, t, hour, eye) {
    const r = this.rail, H0 = r.height, R2 = LIFE.RAIL_R ** 2, NEON = rgb(40, 232, 255), seg = 24;
    for (let s = 0; s < r.len; s += seg) {
      const p = railAt(r, s + seg / 2), d2 = (p.x - eye[0]) ** 2 + (p.y - eye[1]) ** 2; if (d2 > R2) continue;
      B.box(p.x, p.y, H0 - 1.1, p.yaw, seg + 0.2, 3.2, 1.1, DARK);
      B.box(p.x, p.y, H0 - 1.35, p.yaw, seg + 0.2, 3.3, 0.18, NEON, 1.3);
      if (Math.round(s / seg) % 2 === 0) B.box(p.x, p.y, 0.3, p.yaw, 1.6, 1.6, H0 - 1.4, DARK);
    }
    for (const st of r.stations) {
      const p = railAt(r, st.s - 32); if ((p.x - eye[0]) ** 2 + (p.y - eye[1]) ** 2 > R2) continue;
      B.part(p.x, p.y, H0, p.yaw, 0, 0, 0, 44, 7.5, 0.5, rgb(60, 64, 76), 0.1);
      B.part(p.x, p.y, H0 + 3.9, p.yaw, 0, 0, 0, 46, 8.4, 0.45, rgb(255, 70, 160), 0.9);
      for (const o of [-1, 1]) B.part(p.x, p.y, H0 + 0.5, p.yaw, o * 20, 3, 0, 0.3, 0.3, 3.4, DARK);
      B.part(p.x, p.y, H0 + 0.5, p.yaw, 0, 3.5, 0, 38, 0.3, 1.2, rgb(150, 230, 255), 1.1);
    }
    const run = trainsRunning(hour);
    for (let k = 0; k < Math.min(run, r.nTrains); k++) {
      const head = trainAt(r, k, t);
      for (let n = 0; n < TRAIN_CARS; n++) {
        const p = railAt(r, head.s - n * (CAR_L + 1) - CAR_L / 2); if ((p.x - eye[0]) ** 2 + (p.y - eye[1]) ** 2 > R2 * 1.6) continue;
        B.part(p.x, p.y, H0, p.yaw, 0, 0, 0.2, CAR_L, 2.9, 3.3, rgb(196, 200, 212), 0.2);
        B.part(p.x, p.y, H0, p.yaw, 0, 0, 1.3, CAR_L - 1.2, 2.96, 1.0, rgb(255, 214, 140), 1.5);
        if (n === 0) B.part(p.x, p.y, H0, p.yaw, CAR_L / 2, 0, 1.3, 0.2, 1.8, 0.4, WHITE, 4, 2);
        if (n === TRAIN_CARS - 1) B.part(p.x, p.y, H0, p.yaw, -CAR_L / 2, 0, 1.3, 0.2, 1.8, 0.4, RED, 2.5, 2);
      }
    }
  }
  drawFigure(B, x, y, z, yaw, phase, moving, id, vest = false, umbrella = false) {
    // (a figure of ten boxes now: legs, torso, arms, head and hair, a bag; src/city/figure.js)
    emitFigure(B, { x, y, z, yaw, pose: moving ? 'walk' : 'stand', phase, id, vest, umbrella });
  }
  drawPeds(B, t, hour, eye) {
    for (const p of pedestrians(this.plan, hour, eye, [], this.rain)) {
      // (they keep to the sidewalk: not in front of a player's rover on the lane, which they never are: the sidewalks are 7 m off the street's middle)
      this.drawFigure(B, p.x, p.y, 0.3, p.yaw, p.phase + t * 0, p.moving, p.id, false, p.umbrella);
    }
    // the port's concourse walkers: back and forth along the terminal's front
    const F = this.plan.field, w = LIFE.PORT_R;
    if (Math.hypot(F.x1 - eye[0], (F.y0 + F.y1) / 2 - eye[1]) < w) for (let n = 0; n < 14; n++) {
      const sd = this.seedN + 77, len = F.y1 - F.y0 - 40, v = 1.1 + 0.4 * H(sd, n), s = mod(t * v + H(sd, n, 1) * len * 2, len * 2), yy = F.y0 + 20 + (s < len ? s : len * 2 - s), xx = F.x1 - 5 - 3 * (n % 4);
      this.drawFigure(B, xx, yy, 0.3, s < len ? Math.PI / 2 : -Math.PI / 2, s / 0.72, true, 9000 + n);
    }
  }
  drawAir(B, t, eye) {
    let drawn = 0;
    const list = [], sky = this.sky || SKY_DRY, reach = Math.min(LIFE.AIR_R, sky.reach);
    for (let k = 0; k < this.flyers.length; k++) { const f = this.flyers[k], p0 = flyerAt(f, this.airT(t)), p = separate(sky.drop ? { ...p0, z: Math.max(35, p0.z - sky.drop) } : p0, eye), d = Math.hypot(p.x - eye[0], p.y - eye[1], p.z - eye[2]); if (d < reach) list.push({ k, f, p, d }); }
    list.sort((a, b) => a.d - b.d);
    for (const { f, p, d } of list) {
      if (drawn++ >= LIFE.AIR_CAP) break;
      const S = f.shuttle ? 3.2 : 1, blink = fract(t * 0.9 + f.blink) < 0.12 ? 3 : 0.1;
      if (d > LIFE.AIR_NEAR) { B.box(p.x, p.y, p.z, p.yaw, 1.2, 1.2, 1.2, WHITE, 2.2 + blink, 2); continue; }
      B.part(p.x, p.y, p.z, p.yaw, 0, 0, 0, 4.4 * S, 1.9 * S, 0.9 * S, f.col);
      B.part(p.x, p.y, p.z, p.yaw, -0.2 * S, 0, 0.9 * S, 2.2 * S, 1.5 * S, 0.7 * S, DARK, 0.1);
      B.part(p.x, p.y, p.z, p.yaw, 0, 0, -0.12, 3.4 * S, 1.5 * S, 0.12, f.shuttle ? rgb(255, 120, 60) : rgb(90, 170, 255), 2.2);
      B.part(p.x, p.y, p.z, p.yaw, 0.2, 1.0 * S, 0.45 * S, 0.3, 0.3, 0.3, RED, 3, 2);
      B.part(p.x, p.y, p.z, p.yaw, 0.2, -1.0 * S, 0.45 * S, 0.3, 0.3, 0.3, GREEN, 3, 2);
      B.part(p.x, p.y, p.z, p.yaw, 2.2 * S, 0, 0.4 * S, 0.3, 0.7 * S, 0.25, WHITE, 3, 2);
      B.part(p.x, p.y, p.z, p.yaw, -2.2 * S, 0, 1.4 * S, 0.3, 0.3, 0.3, WHITE, blink * 1.4, 2);
    }
    this.counts.airDrawn = Math.min(drawn, list.length); this.airDrawn = this.counts.airDrawn;
  }
  drawPort(B, t, eye) {
    const pads = this.pads; if (!pads.length) return;
    const F = this.plan.field; if (Math.hypot(F.x1 - eye[0], (F.y0 + F.y1) / 2 - eye[1]) > LIFE.PORT_R + 400) return;
    pads.forEach((p, n) => {
      for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.283; B.box(p.x + Math.cos(a) * (p.r - 1), p.y + Math.sin(a) * (p.r - 1), 0.34, 0, 0.7, 0.7, 0.4, AMBER, 0.6 + 2.2 * Math.max(0, Math.sin(t * 2.2 - k * 0.52)), 2); }
      const s = shipAt(this.plan, p, n, t); if (!s) return;
      const c = s.cls, L = c.len, W = c.wid, Hh = c.hgt, z = s.z - Hh * 0.5, tint = rgb(...c.tint), yaw = s.yaw;
      B.part(s.x, s.y, z, yaw, 0, 0, Hh * 0.2, L, W * 0.38, Hh * 0.7, tint, 0.22);
      for (const o of [-1, 1]) B.part(s.x, s.y, z, yaw, 0, o * W * 0.2, Hh * 0.5, L * 0.8, 0.2, 0.35, rgb(150, 230, 255), 1.3);
      B.part(s.x, s.y, z, yaw, -L * 0.18, 0, Hh * 0.3, L * 0.34, W, Hh * 0.2, tint.map((v) => v * 0.8));
      B.part(s.x, s.y, z, yaw, L * 0.3, 0, Hh * 0.7, L * 0.22, W * 0.26, Hh * 0.4, rgb(120, 190, 230), 0.35);
      if (s.z < gz0(c) + 12) for (const [a, b] of [[-0.3, 0.35], [-0.3, -0.35], [0.3, 0.35], [0.3, -0.35]]) B.part(s.x, s.y, 0.3, yaw, a * L, b * W, 0, 0.5, 0.5, Math.max(0.1, z + Hh * 0.2 - 0.3), DARK);
      if (s.thrust > 0) B.part(s.x, s.y, z, yaw, -L * 0.5, 0, Hh * 0.3, 1.2 + L * 0.04, W * 0.22, Hh * 0.4, rgb(255, 150, 60), 3.6 * s.thrust);
      B.part(s.x, s.y, z, yaw, L * 0.5, 0, Hh * 0.35, 0.8, 0.8, 0.8, WHITE, 3.2, 2);
      B.part(s.x, s.y, z, yaw, -L * 0.2, W * 0.5, Hh * 0.35, 0.8, 0.8, 0.8, RED, 3, 2); B.part(s.x, s.y, z, yaw, -L * 0.2, -W * 0.5, Hh * 0.35, 0.8, 0.8, 0.8, GREEN, 3, 2);
      if (s.z > 5 && s.z < 160) B.box(s.x + 0, s.y, 0.36, 0, W * 1.1, W * 1.1, 0.04, WHITE, 0.3 * (1 - s.z / 160)); // (the landing light's pool)
      if (s.landed) { // (the ground crew round the ship, a loader's arm)
        for (let w = 0; w < 3; w++) { const a = H(this.seedN, n, w) * 6.283 + Math.sin(t * 0.2 + w) * 0.2, r = L * 0.5 + 5 + 3 * w; this.drawFigure(B, s.x + Math.cos(a) * r, s.y + Math.sin(a) * r * 0.9, 0.3, a + Math.PI, 0, false, 8000 + n * 10 + w, true); }
      }
    });
    // (the pad-side loaders: a crane between each pair of pads, turning)
    for (let n = 0; n + 1 < pads.length; n++) {
      const x = (pads[n].x + pads[n + 1].x) / 2 + 70, y = (pads[n].y + pads[n + 1].y) / 2, a = this.seedN % 7 + t * 0.12 * (n % 2 ? -1 : 1) + n;
      B.box(x, y, 0.3, 0, 2, 2, 20, rgb(230, 190, 40)); B.box(x + Math.cos(a) * 8, y + Math.sin(a) * 8, 20.3, a, 22, 1.2, 1.2, rgb(230, 190, 40)); B.box(x, y, 21.7, 0, 1.2, 1.2, 1.2, RED, 2.2 * (0.5 + 0.5 * Math.sin(t * 3)), 2);
      this.drawFigure(B, x + 3, y + 2, 0.3, 0.5, 0, false, 8500 + n, true);
    }
  }
  drawWork(B, t, hour, eye) {
    const R2 = LIFE.WORK_R ** 2;
    for (const [n, c] of this.cranes.entries()) {
      if ((c.x - eye[0]) ** 2 + (c.y - eye[1]) ** 2 > R2) continue;
      const a = c.phase + t * c.spin, jx = Math.cos(a), jy = Math.sin(a), Y = rgb(236, 190, 40);
      B.box(c.x, c.y, 0.3, 0, 1.8, 1.8, c.h, Y);
      B.box(c.x + jx * 7, c.y + jy * 7, c.h + 0.3, a, 22, 1.0, 1.0, Y);
      B.box(c.x - jx * 12, c.y - jy * 12, c.h - 0.3, a, 3, 1.6, 1.6, DARK);
      B.box(c.x + jx * 17.5, c.y + jy * 17.5, c.h - 6, 0, 0.3, 0.3, 6, DARK);
      B.box(c.x + jx * 17.5, c.y + jy * 17.5, c.h + 0.9, 0, 0.5, 0.5, 0.5, RED, 3.2 * (0.4 + 0.6 * (fract(t * 0.8 + n * 0.3) < 0.5)), 2);
      B.box(c.x, c.y, c.h + 0.3, 0, 0.6, 0.6, 0.6, WHITE, 2.2, 2);
      if (hour > 5 && hour < 22.5) for (let w = 0; w < 2; w++) {
        const x = c.x + 4 + w * 2.5, y = c.y + 3 - w * 2, sway = Math.sin(t * 1.3 + n + w) * 0.3;
        this.drawFigure(B, x, y + sway * 0.2, 0.3, 0.9 + w * 2, 0, false, 7000 + n * 3 + w, true);
        if (w === 0 && fract(t * 3.1 + n) < 0.55) B.box(x + 0.5, y + 0.4, 0.9, 0, 0.18, 0.18, 0.18, rgb(150, 200, 255), 4, 2); // (a welder's spark)
      }
    }
  }
  drawBlimps(B, t, eye) {
    for (let k = 0; k < NBLIMP; k++) {
      const b = blimpAt(this.plan, k, t), d = Math.hypot(b.x - eye[0], b.y - eye[1], b.z - eye[2]); if (d > LIFE.BLIMP_R) continue;
      const skin = rgb(176, 182, 196);
      if (d > 2500) { B.box(b.x, b.y, b.z, b.yaw, 38, 12, 11, skin); this.screens(B, b, k, t); continue; }
      B.part(b.x, b.y, b.z, b.yaw, 0, 0, 1.5, 36, 11, 10, skin); B.part(b.x, b.y, b.z, b.yaw, 14, 0, 2.2, 14, 9, 8.5, skin); B.part(b.x, b.y, b.z, b.yaw, -14, 0, 2.2, 14, 9, 8.5, skin);
      B.part(b.x, b.y, b.z, b.yaw, -19, 0, 5.5, 6, 0.7, 8, DARK); B.part(b.x, b.y, b.z, b.yaw, -19, 0, 5.5, 6, 8, 0.7, DARK);
      B.part(b.x, b.y, b.z, b.yaw, 2, 0, -2.2, 8, 3, 2.6, DARK); B.part(b.x, b.y, b.z, b.yaw, 2, 0, -2.4, 6, 2.4, 0.3, AMBER, 1.6);
      for (const o of [-1, 1]) B.part(b.x, b.y, b.z, b.yaw, 0, o * 5.3, 1.8, 30, 0.2, 0.3, rgb(120, 220, 255), 1.2);
      B.part(b.x, b.y, b.z, b.yaw, 18, 0, 6.5, 0.6, 0.6, 0.6, RED, 3.5 * (fract(t * 0.7 + k * 0.3) < 0.5 ? 1 : 0.1), 2);
      B.part(b.x, b.y, b.z, b.yaw, -20, 0, 9, 0.6, 0.6, 0.6, WHITE, 3, 2);
      this.screens(B, b, k, t);
    }
  }
  /** The two side screens: an ad each, changing every 9 s (the neon's color too). */
  screens(B, b, k, t) {
    const n = this.ads.length, slot = (Math.floor(t / 9) + k * 3) % n, flick = fract(t / 9) < 0.06 ? 0.2 : 1, neon = [rgb(255, 70, 160), rgb(40, 232, 255), rgb(255, 205, 50), rgb(150, 110, 255), rgb(70, 255, 170)][(slot + k) % 5];
    for (const side of [1, -1]) {
      const yaw = side > 0 ? b.yaw : b.yaw + Math.PI, cy = Math.cos(b.yaw), sy = Math.sin(b.yaw);
      // (a screen's front is its local +y: it faces out of the airship's side; the box's own yaw turns it)
      const ox = -sy * side * 5.6, oy = cy * side * 5.6, px = b.x + ox, py = b.y + oy;
      const w = 34, h = 4.8;
      B.box(px, py, b.z + 3.4, yaw, w, 0.5, h, neon, flick, 1);
      B.a[(B.n - 1) * NREC + 7] = 1000 + slot; // (the slot in the ads' atlas; kind 1)
    }
  }
}
const fract = (v) => v - Math.floor(v);

const lives = new WeakMap();
/** A plan's life (made once, kept). */
export function lifeOf(plan) { let L = lives.get(plan); if (!L) { L = new CityLife(plan, plan.seed); lives.set(plan, L); } return L; }
export const REC = NREC;
