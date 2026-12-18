// What a listener in a city hears, as pure logic (no Web Audio here: city-sound.js applies it to a graph, the tests drive it in Node).
// It reads the city's own simulation (src/city/: the traffic's cars with their speeds and queues, the buses' timetables, the monorail,
// the sky lanes, the blimps, the street's people, clubs, stalls, lamps and the signals) and turns it into
//   beds      continuous layers by district, hour and height (the distant roar, the traffic wash, the crowd, the yard, a club's bleed ...),
//   events    one-shots drawn from the clock by hash (a siren, a dog, a stall's clatter, a press in the yard), the same every replay,
//   sources   the individual things near enough to be heard, the loudest few per kind, each with its place and what it is doing,
//   canyon    the street's shape for the reverb (how enclosed, how wide), and the music's duck.
// A frame (the caller's): { t (the scene clock, s), hour (0..24), e (the ear, port frame: x north, y east, z up, m), f, r, u (the ear's axes in that frame),
//   plan, life (src/city/life.js CityLife, kept by lifeOf), air (0..1, how thick the world's air is), rain (0..1), cabin (in a closed cockpit) }.
import { DISTRICT, STREET as STREET_W } from '../city/gen.js';
import { blockOf, cellOf, cellsNear, lat } from '../city/streets.js';
import { folkAt } from '../city/people.js';
import { density, flyerAt, railAt, trainAt, trainsRunning, blimpAt, streetGraph } from '../city/life.js';

/** The caps and rates. VOICES: the most point sources sounding at once (the pools add up to it). */
export const EAR = {
  VOICES: 24, POOL: { car: 7, ped: 3, air: 3, rail: 1, bus: 2, club: 3, fixed: 2, amb: 3 },
  HZ: 20, FOLK_HZ: 5, FOLK_R: 70, MAX_ONESHOTS: 14, C: 343,
  REF: { car: 4, ped: 1.6, air: 22, blimp: 60, rail: 10, bus: 6, club: 3.5, lamp: 1.2, signal: 2, amb: 30 },
};

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (u) => { u = clamp(u); return u * u * (3 - 2 * u); };
const mod = (a, n) => ((a % n) + n) % n;
const lerp = (a, b, k) => a + (b - a) * k;
export const H = (a, b = 0, c = 0, d = 0) => { let h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519) ^ Math.imul(d | 0, 3266489917)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0; return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
const circ = (h, c) => Math.abs(mod(h - c + 12, 24) - 12), bump = (h, c, s) => Math.exp(-0.5 * (circ(h, c) / s) ** 2);
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const seedOf = (plan) => (plan._ssnd ??= hashStr(`${plan.seed}:sound`));

// ───────── the day ─────────
/** How loud the crowd is at an hour (0..1): lunch, supper and the evening out, thin at night. */
export const crowdAt = (h) => clamp(0.1 + 0.9 * Math.max(bump(h, 12.8, 1.3), bump(h, 19.4, 2.0)) + 0.35 * bump(h, 9.5, 1.8) + 0.2 * bump(h, 22.5, 1.4));
/** How much of the night life is awake (clubs, bars): 0 by day, full from about 22 to 2. */
export const nightlife = (h) => clamp(0.02 + 1.1 * bump(h, 23.6, 2.3));
/** Are the stalls open (their hours: about 7 to 21)? 0..1. */
export const stallsOpen = (h) => smooth((h - 6.5) / 1.2) * (1 - smooth((h - 20.5) / 1.2));
/** The yard at work (shifts: busy by day, a night crew). */
export const yardWork = (h) => 0.3 + 0.7 * smooth((h - 5.5) / 1.5) * (1 - smooth((h - 21.5) / 1.5));
/** TV and radio through the walls: the evening, into the small hours. */
export const behindWalls = (h) => clamp(0.12 + 0.9 * bump(h, 20.8, 2.2) + 0.3 * bump(h, 7.2, 0.9));
/** The street lamps are lit (dusk to dawn). */
export const lampsOn = (h) => h < 6.3 || h > 17.7;

// ───────── where in the city ─────────
const KEYS = ['core', 'markets', 'housing', 'yard', 'park', 'open'];
const OF = { [DISTRICT.core]: 'core', [DISTRICT.mid]: 'markets', [DISTRICT.housing]: 'housing', [DISTRICT.industrial]: 'yard', [DISTRICT.park]: 'park' };
/**
 * The mix of districts round a point (weights summing to 1: core, markets (the mid blocks), housing (the stacks), yard, park, open (no block: the port's field, past the edge)).
 * It samples the block map in a ring, wider the higher the ear is, so crossing a district's edge is a crossfade and a ship over the city hears the city.
 */
export function districtMix(plan, x, y, z = 0) {
  const w = Object.fromEntries(KEYS.map((k) => [k, 0])), R = 46 + Math.min(700, 0.7 * Math.max(0, z));
  let n = 0;
  const tap = (px, py, k) => { const b = blockOf(plan, Math.round(px / 96), Math.round(py / 96)); w[b ? OF[b.dist] || 'open' : 'open'] += k; n += k; };
  tap(x, y, 2);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; tap(x + Math.cos(a) * R, y + Math.sin(a) * R, 1); }
  if (R > 120) for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2; tap(x + Math.cos(a) * R * 2, y + Math.sin(a) * R * 2, 0.6); }
  for (const k of KEYS) w[k] /= n;
  return w;
}

/**
 * The beds (each 0..1 unless said): what plays continuously, from the ear's height, place, the hour, the traffic and the weather. Zero from orbit; a low roar from a few km up;
 * the streets' detail only near the ground.
 */
export function bedsOf(fr) {
  const { plan, hour, e } = fr, z = Math.max(0, e[2]), air = clamp(fr.air ?? 1), rain = clamp(fr.rain || 0);
  const [cx, cy] = plan.center, R = plan.radius, dh = Math.hypot(e[0] - cx, e[1] - cy);
  const reach = 1 - smooth((dh - R * 0.8) / (R * 0.9 + 2500)); // (over the city, then thinning past its edge)
  const scene = air * reach;
  const top = Math.pow(1 - smooth((z - 300) / 10500), 1.5); // the roar fades in with height: nothing past ~11 km up
  const street = 1 - smooth((z - 10) / 260), mid = 1 - smooth((z - 60) / 900); // the detail of the streets, the wash of the traffic
  const dm = districtMix(plan, e[0], e[1], z), dens = density(hour), crowd = crowdAt(hour), night = nightlife(hour);
  const busy = dm.core * 1 + dm.markets * 0.8 + dm.yard * 0.45 + dm.housing * 0.3 + dm.park * 0.12;
  const roarHz = lerp(105, 330, 1 - smooth(z / 2600));
  const b = {
    dm, scene, street, mid, dens, crowd, night, z,
    roar: scene * top * (0.45 + 0.55 * clamp(reach)) * (0.55 + 0.45 * dens) * (1 - 0.55 * street),
    roarHz,
    traffic: scene * mid * busy * (0.12 + 0.88 * dens) * (0.35 + 0.65 * (1 - smooth(z / 500))),
    crowd_: scene * (0.5 * mid + 0.5 * street) * (dm.markets * 1 + dm.core * 0.5 + dm.housing * 0.12 + dm.park * 0.28 + dm.yard * 0.04) * crowd,
    hum: scene * street * (dm.core * 1 + dm.markets * 0.45 + dm.housing * 0.1) * (0.45 + 0.55 * (lampsOn(hour) ? 1 : 0.5)),
    yard: scene * (0.55 * mid + 0.45 * street) * (dm.yard + 0.12 * dm.markets) * yardWork(hour),
    stalls: scene * street * dm.markets * stallsOpen(hour) * (0.25 + 0.75 * crowd),
    room: scene * street * (dm.housing * 0.8 + dm.park * 0.3) * (1 - 0.6 * dens), // (the quiet streets' own air: far fans, a vent)
    tv: scene * street * (dm.housing * 1 + dm.markets * 0.1) * behindWalls(hour),
    bleed: scene * (0.6 * street + 0.4 * mid) * (dm.core * 0.7 + dm.markets * 0.7 + dm.housing * 0.12) * night, // (clubs' bass through walls, from many doors)
    rain: scene * rain * (0.35 + 0.65 * mid),
    wind: scene * clamp(fr.wind || 0) * (0.3 + 0.7 * mid) * (0.55 + 0.45 * clamp(fr.gust ?? 0.5)), // (weather: the wind's own bed, swelling with the gusts)
    storm: scene * clamp(fr.storm || 0),
    open: dm.open,
  };
  b.crowd = b.crowd_; delete b.crowd_;
  return b;
}

/** The music's duck (0..~0.35: how much to take the score down) in dense streets: crowds and traffic at ground level. */
export const duckOf = (b) => clamp(0.4 * clamp(b.street * (b.crowd * 0.7 + b.traffic * 0.55 + b.bleed * 0.3)), 0, 0.34);

// ───────── the street's shape ─────────
const idxOf = (v) => Math.round((v - 48) / 96);
/**
 * The canyon the ear is in: { width (m between the walls), enclosure (0..1: how tall the walls are against the width, 0 in the open or above the roofs), plaza (0..1: an intersection or an open block),
 * wet (the reverb's level, 0..1), air: the roofs' height m }. Narrow tall streets are the wettest.
 */
export function canyonOf(plan, x, y, z = 0) {
  const k = idxOf(y), p = Math.round(x / 96), hA = blockOf(plan, p, k), hB = blockOf(plan, p, k + 1);
  const cross = Math.abs(y - lat(k)), kx = idxOf(x), q = Math.round(y / 96), vA = blockOf(plan, kx, q), vB = blockOf(plan, kx + 1, q), crossX = Math.abs(x - lat(kx));
  const alongX = cross <= crossX; // (which street's line the ear is on)
  const A = alongX ? hA : vA, B = alongX ? hB : vB, h1 = A ? A.hmax : 0, h2 = B ? B.hmax : 0, hm = (h1 + h2) / 2;
  const atNode = Math.min(cross, crossX) < 10 && Math.max(cross, crossX) < 30 ? 1 - smooth((Math.max(cross, crossX) - 8) / 22) : Math.min(cross, crossX) < 9 && Math.abs(Math.min(cross, crossX) - Math.max(cross, crossX)) < 12 ? 1 : 0;
  const parkSide = (A && A.park ? 0.5 : 0) + (B && B.park ? 0.5 : 0), plaza = clamp(Math.max(atNode * 0.8, parkSide * 0.9, (A ? 0 : 0.4) + (B ? 0 : 0.4)));
  const width = STREET_W * (1 + 1.6 * plaza);
  const walls = clamp(hm / (width * 2.2)) * (A && B ? 1 : 0.55);
  const aboveRoof = 1 - smooth((z - hm * 0.85 - 4) / (hm * 0.6 + 40));
  const enclosure = clamp(walls * aboveRoof * (1 - 0.35 * plaza));
  return { width, enclosure, plaza, wet: clamp(0.08 + 0.62 * enclosure), roofs: hm };
}

/**
 * A street canyon's impulse response (generated): the sound's bounces between the two facades (flutter echoes at 2w/c, each losing a share, alternating on the two ears), a few off the ground and the
 * roofs' edges, and a darkening diffuse tail that leaks over the roofs. Returns { L, R } Float32Arrays of `seconds`. rnd: a [0,1) function.
 */
export function canyonIR(sr, { width = 18, height = 60, seconds = 1.6, wall = 0.74 } = {}, rnd = Math.random) {
  const n = Math.floor(sr * seconds), L = new Float32Array(n), R = new Float32Array(n), c = EAR.C;
  const T = clamp(0.35 + height / 220, 0.4, 1.5); // (the decay: tall walls hold the sound, low ones let it out)
  const put = (a, t, v) => { const i = Math.floor(t * sr); if (i >= 0 && i < n - 3) { const fr = t * sr - i; a[i] += v * (1 - fr); a[i + 1] += v * fr; } };
  // the facades: image sources at orders 1..N, with an uneven lateral offset for each ear
  for (let o = 1; o <= 14; o++) for (const [arr, off] of [[L, -0.19], [R, 0.23]]) {
    const path = (o * width + off * width * (o % 2 ? 1 : -1)) * (1 + 0.04 * (rnd() - 0.5)), t = path / c, amp = 0.55 * Math.pow(wall, o) / Math.sqrt(o) * Math.exp(-t / (T * 1.4));
    put(arr, t, (o % 2 ? 1 : -1) * amp * (0.8 + 0.4 * rnd()));
    put(arr, t + 0.0031 + 0.002 * rnd(), amp * 0.35 * (rnd() < 0.5 ? -1 : 1)); // (a second, from the ground and a window's ledge)
  }
  // the diffuse tail: noise, darker as it ages, fading in over the first 25 ms
  let lpL = 0, lpR = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, e = Math.exp(-t / (T * 0.42)) * smooth(t / 0.025) * 0.18, k = 0.55 - 0.45 * Math.min(1, t / (T * 1.2)); // (a one-pole lowpass closing)
    lpL += (rnd() * 2 - 1 - lpL) * k; lpR += (rnd() * 2 - 1 - lpR) * k;
    L[i] += lpL * e; R[i] += lpR * e;
  }
  // a short ramp to nothing at the end
  const fade = Math.floor(sr * 0.08); for (let i = 0; i < fade; i++) { const g = 1 - i / fade; L[n - 1 - i] *= g; R[n - 1 - i] *= g; }
  return { L, R };
}

// ───────── hearing a place ─────────
/** The streets' lines a point is on (within 11 m of a street's middle): [{ a: 0 (a street along x: constant y) or 1, k }]. */
const linesOf = (x, y) => { const out = [], k0 = idxOf(y), k1 = idxOf(x); if (Math.abs(y - lat(k0)) < 11) out.push({ a: 0, k: k0 }); if (Math.abs(x - lat(k1)) < 11) out.push({ a: 1, k: k1 }); return out; };
/**
 * 0 where the sound has a clear way from a to b (on the same street, or both above the roofs), 0.65 round one corner, 1 where buildings are in the way (across a block, further round).
 * Above the roofs it is clear; one end above and the other low, partly.
 */
export function occlusion(ax, ay, az, bx, by, bz, roofs = 30) {
  const lo = Math.min(az, bz), hi = Math.max(az, bz);
  if (lo > roofs) return 0;
  if (hi > roofs * 1.5) return 0.45 * (1 - smooth((lo - roofs * 0.2) / roofs)) + 0.0;
  const A = linesOf(ax, ay), B = linesOf(bx, by);
  if (A.some((p) => B.some((q) => p.a === q.a && p.k === q.k))) return 0;
  if (A.some((p) => B.some((q) => p.a !== q.a))) return 0.65;
  return 1;
}
/** The doppler factor of a source with velocity v moving relative to a listener with velocity w: >1 closing. */
export function doppler(src, vel, ear, evel) {
  const dx = src[0] - ear[0], dy = src[1] - ear[1], dz = src[2] - ear[2], d = Math.hypot(dx, dy, dz) || 1;
  const vr = ((vel[0] - evel[0]) * dx + (vel[1] - evel[1]) * dy + (vel[2] - evel[2]) * dz) / d; // (m/s, away positive)
  return clamp(EAR.C / (EAR.C + clamp(vr, -120, 120)), 0.85, 1.18);
}
/** A source's level by distance: inverse distance from its reference, held at the reference inside it. */
export const distGain = (d, ref) => ref / Math.max(ref, d);
/** The air's lowpass (Hz) at a distance: the highs go first. */
export const absorbHz = (d) => clamp(19000 / (1 + d / 55), 260, 19000);

// ───────── the sources ─────────
const CAR_W = { car: 1, van: 1.5, truck: 3 };
/**
 * The one reader of the sim: made once per plan (it keeps small memories: who was braking for how long, the last timetable instants, the people of the last scan). `read(fr)` gives
 * { beds, canyon, duck, cand: { car, ped, air, rail, bus, club, fixed: [{ id, kind, x, y, z, w, ref, ... }] } }, each list sorted loudest-first for this ear.
 */
export class CityEar {
  constructor(plan) {
    this.plan = plan; this.seedN = seedOf(plan); this.stopped = new Map(); this.folk = null; this.folkAt = -1e9; this.lamps = null; this.lampsAt = -1e9; this.lastT = null;
  }
  read(fr) {
    const { plan, life } = fr, e = fr.e, t = fr.t, hour = fr.hour;
    const beds = bedsOf(fr), cn = canyonOf(plan, e[0], e[1], e[2]);
    const cand = { car: [], ped: [], air: [], rail: [], bus: [], club: [], fixed: [] };
    const score = (c) => { const dx = c.x - e[0], dy = c.y - e[1], dz = c.z - e[2]; c.d = Math.hypot(dx, dy, dz); c.s = c.w / (c.d * c.d + 16); return c; };
    const push = (k, c) => cand[k].push(score(c));
    const dt = this.lastT == null ? 0 : clamp(t - this.lastT, 0, 5); this.lastT = t;
    if (beds.scene > 0.01 && life && e[2] < 3000) {
      const low = e[2] < 1500; // (the street's own things are heard from low; the sky's from higher)
      // ── cars: the simulated ones within reach, braking and queues from the sim's own state ──
      const alive = new Set(); let jammed = 0;
      for (const c of low ? life.traffic.cars : []) {
        const [x, y, yaw] = life.traffic.pose(c), dx = x - e[0], dy = y - e[1];
        if (dx * dx + dy * dy > 240 * 240) continue;
        alive.add(c.id); if (c.v < 0.5) this.stopped.set(c.id, (this.stopped.get(c.id) || 0) + dt); else if (this.stopped.has(c.id)) this.stopped.delete(c.id);
        const wait = this.stopped.get(c.id) || 0; if (wait > 6) jammed++;
        push('car', { id: `c${c.id}`, kind: 'car', x, y, z: 0.9, vx: Math.cos(yaw) * c.v, vy: Math.sin(yaw) * c.v, v: c.v, type: c.tp.id, brake: c.brake, wait, w: (CAR_W[c.tp.id] || 1) * (0.25 + Math.min(1.5, c.v / 8)), ref: EAR.REF.car });
      }
      for (const id of [...this.stopped.keys()]) if (!alive.has(id)) this.stopped.delete(id);
      beds.jammed = jammed;
      // ── the buses on their timetables ──
      const folk = low ? this.folkNow(fr) : { buses: [], figs: [], dogs: [], steam: [] };
      for (const b of folk.buses) push('bus', { id: `b${b.id}`, kind: 'bus', x: b.x, y: b.y, z: 1.6, vx: Math.cos(b.yaw) * b.v, vy: Math.sin(b.yaw) * b.v, v: b.v, stop: b.stop, tau: b.tau, ev: b.ev, w: 7 * (0.3 + Math.min(1, b.v / 6) * 0.7 + (b.stop >= 0 ? 0.4 : 0)), ref: EAR.REF.bus });
      // ── the people: those who talk or walk near enough to hear ──
      for (const f of folk.figs) {
        const talk = f.pose === 'talk' || f.role === 'chat' || f.role === 'club' || (f.role === 'eat' && f.k % 2 === 0) || f.role === 'queue' || f.role === 'wait';
        push('ped', { id: `p${f.id}`, kind: 'ped', x: f.x, y: f.y, z: (f.z || 0) + 1.5, vx: f.moving ? Math.cos(f.yaw) * 1.3 : 0, vy: f.moving ? Math.sin(f.yaw) * 1.3 : 0, moving: f.moving, phase: f.phase, role: f.role, pose: f.pose, talk, w: (talk ? 0.8 : 0.28) * (f.role === 'jog' ? 1.6 : 1), ref: EAR.REF.ped, key: f.id });
      }
      // ── the clubs' doors at night, open stalls, dogs ──
      if (low) this.doors(fr, cand, push);
      for (const d of folk.dogs) push('fixed', { id: `d${d.id}`, kind: 'dog', x: d.x, y: d.y, z: 0.5, w: 0.5, ref: 2 });
      // ── the monorail ──
      if (low) this.rail(fr, cand, push, dt);
      // ── sky traffic and blimps ──
      this.sky(fr, cand, push);
      // ── signals and lamps ──
      if (low) this.fixtures(fr, cand, push);
    }
    for (const k of Object.keys(cand)) cand[k].sort((a, b) => b.s - a.s);
    return { beds, canyon: cn, duck: duckOf(beds), cand };
  }
  folkNow(fr) {
    if (this.folk && fr.t - this.folkAt < 1 / EAR.FOLK_HZ && fr.t >= this.folkAt) return this.folk;
    this.folk = folkAt(fr.plan, fr.hour, fr.t, fr.e, { r: EAR.FOLK_R }); this.folkAt = fr.t; return this.folk;
  }
  doors(fr, cand, push) {
    const { plan, e } = fr, night = nightlife(fr.hour);
    if (night < 0.12) return;
    for (const { i, j } of cellsNear(plan, e[0], e[1], 120)) {
      const cell = cellOf(plan, i, j);
      for (const s of cell.slots) if (s.k === 'door' && s.club) push('club', { id: `k${s.id}`, kind: 'club', x: s.x, y: s.y, z: 1.6, w: 30 * night, ref: EAR.REF.club, slot: s.id, door: s.door, level: night });
    }
  }
  rail(fr, cand, push, dt) {
    const { life, t, e } = fr, r = life.rail, run = Math.min(trainsRunning(fr.hour), r.nTrains);
    for (let k = 0; k < run; k++) {
      const head = trainAt(r, k, t);
      let best = null;
      for (let n = 0; n < 4; n++) { const p = railAt(r, head.s - n * 16 - 7.5), d = Math.hypot(p.x - e[0], p.y - e[1], r.height - e[2]); if (!best || d < best.d) best = { p, d }; }
      if (!best || best.d > 900) continue;
      // (its speed: from the timetable's own ease, not by differencing across a seek)
      const ahead = trainAt(r, k, t + 0.5), v = ahead.state === 'dwell' && head.state === 'dwell' ? 0 : Math.abs(mod(ahead.s - head.s + r.len / 2, r.len) - r.len / 2) / 0.5;
      push('rail', { id: `r${k}`, kind: 'rail', x: best.p.x, y: best.p.y, z: r.height + 1.5, vx: Math.cos(best.p.yaw) * v, vy: Math.sin(best.p.yaw) * v, v, state: head.state, s: head.s, station: head.station, w: 40 * (0.2 + Math.min(1, v / 14) * 0.8), ref: EAR.REF.rail });
    }
    void dt;
  }
  sky(fr, cand, push) {
    const { life, t, e } = fr;
    for (let k = 0; k < life.flyers.length; k++) {
      const f = life.flyers[k], p = flyerAt(f, life.airT ? life.airT(t) : t), dx = p.x - e[0], dy = p.y - e[1], dz = p.z - e[2], d2 = dx * dx + dy * dy + dz * dz; if (d2 > 1500 * 1500) continue;
      const sp = f.shuttle ? 40 : 28;
      push('air', { id: `a${k}`, kind: f.shuttle ? 'shuttle' : 'flyer', x: p.x, y: p.y, z: p.z, vx: p.hx * sp, vy: p.hy * sp, v: sp, w: f.shuttle ? 12 : 1.6, ref: EAR.REF.air, k });
    }
    for (let k = 0; k < 3; k++) { // the blimps (slow, huge, low)
      const b = blimpAt(fr.plan, k, t), dx = b.x - e[0], dy = b.y - e[1], dz = b.z - e[2]; if (dx * dx + dy * dy + dz * dz > 6000 * 6000) continue;
      push('air', { id: `m${k}`, kind: 'blimp', x: b.x, y: b.y, z: b.z, vx: Math.cos(b.yaw) * 8, vy: Math.sin(b.yaw) * 8, v: 8, w: 90, ref: EAR.REF.blimp, k });
    }
  }
  fixtures(fr, cand, push) {
    const { plan, e, t, hour } = fr, tr = fr.life.traffic;
    if (fr.t - this.lampsAt > 0.6 || !this.lamps) {
      this.lampsAt = fr.t; this.lamps = [];
      if (e[2] < 40) for (const { i, j } of cellsNear(plan, e[0], e[1], 22)) {
        const cell = cellOf(plan, i, j);
        for (const it of cell.items) if (it.k === 'lamp' && Math.hypot(it.x - e[0], it.y - e[1]) < 16) this.lamps.push({ id: `l${i},${j},${it.x | 0},${it.y | 0}`, x: it.x, y: it.y, d: it.dist });
        if ((plan._sg ||= streetGraph(plan)).ok(i, j)) this.lamps.push({ id: `n${i},${j}`, node: [i, j], x: cell.X, y: cell.Y });
      }
    }
    for (const l of this.lamps) {
      if (l.node) { // a signal's crossing tick: the walk phase of an axis (the cars' red), faster before it ends
        const [i, j] = l.node, dd = Math.hypot(l.x - e[0], l.y - e[1]); if (dd > 55) continue;
        for (let a = 0; a < 2; a++) {
          if (tr.green(i, j, a, t)) continue;
          const urgent = tr.green(i, j, a, t + 4.5);
          push('fixed', { id: `${l.id}:${a}`, kind: 'signal', x: l.x + (a ? 7 : 0), y: l.y + (a ? 0 : 7), z: 2.2, w: 1.1, ref: EAR.REF.signal, rate: urgent ? 6 : 2.1, seed: H(this.seedN, i, j, a) });
        }
      } else if (lampsOn(hour)) push('fixed', { id: l.id, kind: 'lamp', x: l.x, y: l.y, z: 6.5, w: 0.35, ref: EAR.REF.lamp, dist: l.d });
    }
  }
}
/**
 * Which candidates take the voices: the loudest per kind up to the pool's size, a voice kept by the one it already has unless a newcomer is clearly louder (a 40% margin: no flicker between two
 * close ones). prev: Map voiceKey (`kind:n`) -> candidate id of the last pick. Returns { picks: [{ kind, slot, cand }], total }; never more than EAR.VOICES.
 */
export function assign(cand, prev, pools = EAR.POOL, cap = EAR.VOICES) {
  const picks = []; let total = 0;
  for (const kind of Object.keys(pools)) {
    const list = cand[kind] || [], n = pools[kind], keep = new Map(list.map((c) => [c.id, c])), used = new Set(), slots = new Array(n).fill(null);
    const top = list.slice(0, n); const minTop = top.length ? top[top.length - 1].s : 0;
    for (let s = 0; s < n; s++) { // (keep a voice's source while it is still in reach, within the margin of the n-th loudest)
      const id = prev && prev.get(`${kind}:${s}`), c = id && keep.get(id);
      if (c && c.s * 1.4 >= minTop && !used.has(id)) { slots[s] = c; used.add(id); }
    }
    const rest = list.filter((c) => !used.has(c.id));
    for (const c of rest) { // (a newcomer: a free voice, or the quietest kept one's if it is clearly louder)
      let free = slots.indexOf(null);
      if (free < 0) { let lo = 0; for (let s = 1; s < n; s++) if (slots[s].s < slots[lo].s) lo = s; if (c.s > slots[lo].s * 1.4) free = lo; else break; }
      slots[free] = c;
    }
    for (let s = 0; s < n; s++) if (slots[s]) { if (total < cap) { picks.push({ kind, slot: s, cand: slots[s] }); total++; } }
  }
  return { picks, total };
}

// ───────── events: one-shots from the clock ─────────
/**
 * Rates (events per second) of each stream, from the beds. Streams: clatter (a stall's pots and coins), press (the yard's stamp), clank, steam, siren, dog, honk (far horns), laugh (a crowd's), drip (rain), splash (rain near), gust (wind).
 */
export function ratesOf(b) {
  const dm = b.dm;
  return {
    clatter: 1.3 * b.stalls, press: 0.3 * b.yard, clank: 0.55 * b.yard, steam: 0.14 * b.yard,
    siren: (dm.core + 0.5 * dm.markets + 0.2 * dm.housing) * b.scene * b.mid * (0.008 + 0.01 * b.night + 0.004 * b.dens),
    dog: b.scene * b.street * (dm.housing * 0.045 + dm.park * 0.03 + dm.markets * 0.01) * (0.4 + 0.6 * (1 - b.dens)),
    honk: b.scene * b.mid * (dm.core + 0.6 * dm.markets) * b.dens * 0.22 * (b.street > 0.3 ? 1 : 0.25),
    laugh: b.crowd * b.street * 0.1,
    drip: b.rain * 26,
    splash: b.rain * b.street * 6, // (drops on the surfaces round the listener: ticks and plinks with a place)
    gust: b.wind * b.street * 0.09 + b.wind * 0.03,
  };
}
const STREAMS = Object.keys(ratesOf({ dm: {}, scene: 0, mid: 0, street: 0, night: 0, dens: 0, stalls: 0, yard: 0, crowd: 0, rain: 0, wind: 0 }));
/**
 * The events of each stream falling in [t0, t1) of the scene clock, drawn by hash from `seed` (a stream's slot is 0.25 s, so a rate over 4/s is capped): the same ones every replay at any frame rate.
 * Returns [{ at, stream, r (a hash 0..1 for the caller's choices), n (the slot) }] sorted by time.
 */
export function eventsBetween(seed, rates, t0, t1) {
  const out = [], SL = 0.25;
  for (let si = 0; si < STREAMS.length; si++) {
    const name = STREAMS[si], lam = rates[name] || 0; if (lam <= 1e-6) continue;
    for (let k = Math.floor(t0 / SL); k <= Math.floor(t1 / SL); k++) {
      const u = H(seed, si + 1, k, 7); if (u >= Math.min(0.97, lam * SL)) continue;
      const at = (k + H(seed, si + 1, k, 8)) * SL; if (at < t0 || at >= t1) continue;
      out.push({ at, stream: name, r: H(seed, si + 1, k, 9), n: k });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
/** The beat clock of a club or bed: { bpm, step (s of a 16th), phase }: its tempo from a hash (118..128), so no two doors lock together. */
export function clubClock(seed, id) { const h = hashStr(`${seed}:${id}`), bpm = 118 + (h % 11), step = 60 / bpm / 4; return { bpm, step, phase: ((h >>> 8) % 1000) / 1000 * step * 16, root: [43, 45, 41, 48][(h >>> 4) & 3], open: (h >>> 12) % 7 }; }
/** The steps (index of the 16th since the clock's start) of a club's clock falling in [t0, t1): [{ at, i }]. */
export function clubSteps(clk, t0, t1) { const out = []; for (let i = Math.ceil((t0 - clk.phase) / clk.step); ; i++) { const at = clk.phase + i * clk.step; if (at >= t1) break; if (at >= t0) out.push({ at, i }); } return out; }
/** A club door's muffle: open (a swell of the highs) now and then, from the clock and the door. */
export const doorOpen = (seed, id, t) => H(hashStr(`${seed}:${id}`), Math.floor(t / 9), 3) < 0.18;
