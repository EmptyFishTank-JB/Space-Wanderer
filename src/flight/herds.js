// HERDS BY SPECIES (Kelvaris and Nyxar plan, W5: docs/worlds/kelvaris-nyxar-plan.md): the grazing animals of the worlds that have their own, on the card only.
// A species is one record in SPECIES_HERD (size, spacing, speed, behavior, model and rig); a later animal (W6) is another record. Where a herd stands and how it
// wanders and grazes come from the world's seed and the clock alone (nothing saved; the same seed and time give the same herd); only fleeing from the Beetle, a
// ship or a walker has a memory, kept while the herd is near and dropped when it is left. No herd stands on or walks onto liquid or thin ice (within a margin
// of it), or a slope it can't climb. The renderer (render.js detail) calls Herds.frame once a picture; gpu-herds.js turns what it returns into instances.
import { v3, relief, wetAt, rockFrame, latLon, atLatLon, rotate } from './world3d.js';
import { poseRow as frosthornPose, GAIT } from '../fauna/frosthorn-rig.js';
import { NYXAR_HERDS, NYXAR_FLIERS } from '../fauna/nyxar.js';

const TAU = Math.PI * 2;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (t) => { const x = clamp01(t); return x * x * (3 - 2 * x); };
const lerp = (a, b, t) => a + (b - a) * t;
/** The angle from a to b the short way. */
const turnTo = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU; return d; };

export const SPECIES_HERD = {
  frosthorn: {
    id: 'frosthorn', name: 'Frosthorn', worlds: ['kelvaris'],
    cellM: 260, density: 0.3, count: [4, 10], // (a herd to about one cell in three; so many animals in it)
    scale: [0.86, 1.1], young: [0.52, 0.68], // (grown ones, and the young, as shares of the model's size)
    spacing: 6.5, roam: 8, // (m between places in the herd; how far each wanders round its place)
    walk: 0.95, run: 6.5, period: [24, 38], // (m/s; the seconds of one walk-then-graze round)
    behavior: { graze: 0.8, flee: { rover: 45, ship: 90, npc: 70, walker: 18 } }, // (the share of rounds spent head down; how near a threat comes before they run, m)
    slopeMax: 28, margin: 25, // (degrees it climbs; how far it keeps from liquid and thin ice, m)
    reachM: 900, lengthM: 5.2, // (seen to; the size the levels of detail go by)
    lodPx: [70, 22], // (the full model from 70 px long, the light one from 22, the far one under)
    pose: frosthornPose, // (the pose's row for the card: (bones, state, into))
    load: () => import('../fauna/data/frosthorn.js'),
  },
  ...NYXAR_HERDS, // (Nyxar's own: src/fauna/nyxar.js)
};

/** For shots and tests: calm (nothing flees); isLiquid(body, n) in place of the world's own water (W4's liquids come in through wetAt and body.thinIce). */
export const HERD_OPTS = { calm: false, isLiquid: null };

/** The species whose herds a world has (by its authored id), or none. */
export function herdSpeciesOf(body) {
  const id = body && body.b && (body.b.authored || body.b.id);
  return Object.values(SPECIES_HERD).filter((s) => s.worlds.includes(id));
}

/** The species of a world that fly (nyxar.js). */
export function fliersOf(body) {
  const id = body && body.b && (body.b.authored || body.b.id);
  return Object.values(NYXAR_FLIERS).filter((s) => s.worlds.includes(id));
}

/** A number in [0, 1) from whole numbers, the same on every machine. */
export function herdHash(...k) {
  let h = 2166136261;
  for (const x of k) { h = Math.imul(h ^ (x | 0), 16777619); h ^= h >>> 13; h = Math.imul(h, 1274126177); }
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The direction (body-fixed) x meters east and y north of a herd's ground. */
export const placeOf = (body, h, x, y) => v3.norm(v3.add(h.n, v3.add(v3.mul(h.east, x / (body.R * 1000)), v3.mul(h.north, y / (body.R * 1000)))));

function liquid(body, n) {
  if (HERD_OPTS.isLiquid) return HERD_OPTS.isLiquid(body, n);
  return wetAt(body, n) || !!(body.thinIce && body.thinIce(n)); // (thinIce: W4's hook for ice too thin to stand on)
}
/** Whether there is liquid or thin ice within marginM of a direction: it, and two rings round it. */
export function nearLiquid(body, n, marginM) {
  if (!HERD_OPTS.isLiquid && !body.seas && !body.thinIce && !(body.b && body.b.authored === 'nyxar')) return false; // (Nyxar has no sea, but its lakes are wet: lakes.js)
  if (liquid(body, n)) return true;
  const { east, north } = rockFrame(body, n), k = marginM / (body.R * 1000);
  for (const r of [1, 0.5]) for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8; if (liquid(body, v3.norm(v3.add(n, v3.add(v3.mul(east, Math.cos(a) * k * r), v3.mul(north, Math.sin(a) * k * r)))))) return true; }
  return false;
}
/** The ground's slope (rad) at a direction, over a few meters. */
export function slopeAt(body, n, spanM = 3) {
  const { east, north } = rockFrame(body, n), k = spanM / (body.R * 1000);
  const h = (e, m) => relief(body, v3.norm(v3.add(n, v3.add(v3.mul(east, e * k), v3.mul(north, m * k))))) * 1000;
  return Math.atan(Math.hypot(h(1, 0) - h(-1, 0), h(0, 1) - h(0, -1)) / (2 * spanM));
}
/** Whether an animal of a species can stand at a direction. */
export function canStand(body, sp, n, marginM = sp.margin) {
  return !nearLiquid(body, n, marginM) && slopeAt(body, n) <= (sp.slopeMax * Math.PI) / 180;
}

/** The herd of a cell of the world's grid, or null (the same for the same world and cell). */
export function herdAt(body, sp, i, j, seed = body.seed || 1) {
  const salt = sp.id.length * 7919 + sp.id.charCodeAt(0);
  const u = herdHash(i, j, seed, salt); // (sp.density: the most of any place; a species with a habitat asks it for its share there)
  if (u >= sp.density) return null;
  const dth = sp.cellM / 1000 / body.R, lat = (i + herdHash(i, j, seed, salt + 1)) * dth, lon = (j + herdHash(i, j, seed, salt + 2)) * (dth / Math.max(0.15, Math.cos((i + 0.5) * dth)));
  if (Math.abs(lat) > 1.55) return null;
  const n = atLatLon(body, lat, lon);
  if ((body.flats || []).some((fl) => fl.city && Math.acos(Math.min(1, v3.dot(n, fl.n))) * body.R < fl.r)) return null;
  const count = sp.count[0] + Math.floor(herdHash(i, j, seed, salt + 3) * (sp.count[1] - sp.count[0] + 1));
  if (sp.habitat && u >= sp.habitat(body, n)) return null;
  // (the whole of its ground, every place a member may wander to, clear of liquid)
  const radius = sp.spacing * Math.sqrt(count) + sp.roam;
  if (!canStand(body, sp, n, radius + sp.margin)) return null;
  const { east, north } = rockFrame(body, n), id = `${sp.id}:${i}:${j}`, members = [];
  for (let k = 0; k < count; k++) {
    const h = (q) => herdHash(i, j, seed, salt + 10 + k * 16 + q);
    const r = sp.spacing * Math.sqrt(k + 0.3) * (0.85 + 0.3 * h(0)), a = k * 2.39996 + h(1) * 0.9;
    const young = k >= count - 2 && h(2) < 0.6;
    const range = young ? sp.young : sp.scale;
    members.push({ k, seed: [i, j, seed, salt + 10 + k * 16], x: Math.cos(a) * r, y: Math.sin(a) * r, scale: lerp(range[0], range[1], h(3)), young, period: lerp(sp.period[0], sp.period[1], h(4)), off: h(5) * 100, face: h(6) * TAU, way: new Map() });
  }
  return { id, sp, i, j, n, east, north, count, members, G: v3.mul(n, body.R + relief(body, n)) };
}

/** A member's k-th waypoint: round its place, or its place where that can't be stood on. */
function waypoint(body, herd, m, k) {
  let w = m.way.get(k);
  if (w) return w;
  const sp = herd.sp, h = (q) => herdHash(m.seed[0], m.seed[1], m.seed[2], m.seed[3] + 7, k, q);
  const r = sp.roam * Math.sqrt(h(0)), a = h(1) * TAU;
  let x = m.x + Math.cos(a) * r, y = m.y + Math.sin(a) * r;
  if (!canStand(body, sp, placeOf(body, herd, x, y), 2)) { x = m.x; y = m.y; }
  w = { x, y };
  m.way.set(k, w);
  if (m.way.size > 6) m.way.delete(m.way.keys().next().value);
  return w;
}
const heading = (a, b, or) => (Math.hypot(b.x - a.x, b.y - a.y) > 0.3 ? Math.atan2(b.y - a.y, b.x - a.x) : or);

/**
 * A member at time t, from the seed and the clock alone (no memory): { x, y (m from the herd's point), hd (rad from east toward north), speed, walk (0..1),
 * graze (0..1), phase (cycles of its stride), chew, breathe, look }.
 */
export function wander(body, herd, m, t, stride = herd.sp.stride || GAIT.walk.stride) { // (the Frosthorn's gait unless the species says)
  const sp = herd.sp, u = (t + m.off) / m.period, k = Math.floor(u), tau = (u - k) * m.period;
  const a = waypoint(body, herd, m, k - 1), b = waypoint(body, herd, m, k), c = waypoint(body, herd, m, k - 2);
  const dist = Math.hypot(b.x - a.x, b.y - a.y), dur = Math.min(m.period * 0.7, dist / (sp.walk * (m.young ? 1.15 : 1)));
  const f = dur > 0 ? clamp01(tau / dur) : 1, ramp = dur > 0 ? clamp01(1.2 / dur) : 0;
  // (the way along: eased at both ends, the feet's stride by the way really gone)
  const s = f <= 0 ? 0 : f >= 1 ? 1 : lerp(f, f * f * (3 - 2 * f), ramp);
  const hdA = heading(c, a, m.face), hdB = heading(a, b, hdA), hd = hdA + turnTo(hdA, hdB) * smooth(tau / 1.8);
  const walk = dist > 0.3 ? smooth(Math.min(tau, dur - tau) / 0.9) : 0;
  const grazes = herdHash(m.seed[0], m.seed[1], m.seed[2], m.seed[3] + 9, k) < sp.behavior.graze;
  const rest0 = dist > 0.3 ? dur : 0, graze = grazes ? smooth((tau - rest0) / 1.6) * smooth((m.period - tau) / 1.6) : 0;
  const look = grazes ? 0 : 0.16 * Math.sin(t * 0.45 + m.off) * smooth((tau - rest0) / 2) * smooth((m.period - tau) / 2);
  return { x: lerp(a.x, b.x, s), y: lerp(a.y, b.y, s), hd, speed: walk * sp.walk, walk, run: 0, graze, phase: (s * dist) / (stride * m.scale), chew: t * 5.2 + m.off, breathe: t * 1.5 + m.off, look };
}

/** How long a frightened animal waits before it walks back (s). */
const CALM_S = 7;
/**
 * A member's flight: fx, fy (how far from where it would be), velocity, the stride gone. threats: [{ x, y, z (m from the herd's ground, in its frame), r }].
 * Runs straight away from a threat inside its radius, the herd with it; turns aside from liquid and steep ground; stops if there is nowhere to go; walks back
 * when all has been quiet for a while.
 */
export function fleeStep(body, herd, m, base, threats, alarm, dt) {
  const sp = herd.sp, st = m.flee || (m.flee = { fx: 0, fy: 0, vx: 0, vy: 0, phase: 0, hd: null, quiet: CALM_S });
  const x = base.x + st.fx, y = base.y + st.fy;
  let wx = 0, wy = 0, scared = false, worst = 0;
  for (const th of threats) {
    const dx = x - th.x, dy = y - th.y, d = Math.hypot(dx, dy, th.z || 0), r = th.r * (alarm ? 1.35 : 1);
    if (d >= r) continue;
    scared = true;
    const k = clamp01(((r - d) / r) * 2.5 + 0.3), l = Math.hypot(dx, dy) || 1;
    if (k > worst) worst = k;
    wx += (dx / l) * k; wy += (dy / l) * k;
  }
  let vx = 0, vy = 0;
  if (scared) {
    st.quiet = 0;
    const l = Math.hypot(wx, wy) || 1, v = sp.run * clamp01(worst) * (m.young ? 0.92 : 1);
    vx = (wx / l) * v; vy = (wy / l) * v;
  } else {
    st.quiet += dt;
    const d = Math.hypot(st.fx, st.fy);
    if (st.quiet > CALM_S && d > 0.05) { const v = Math.min(sp.walk * 1.4, d / Math.max(dt, 0.5)); vx = (-st.fx / d) * v; vy = (-st.fy / d) * v; }
  }
  // (no more than it can speed up or slow down in the step)
  const ax = vx - st.vx, ay = vy - st.vy, a = Math.hypot(ax, ay), max = 5 * dt;
  st.vx += a > max ? (ax / a) * max : ax; st.vy += a > max ? (ay / a) * max : ay;
  let speed = Math.hypot(st.vx, st.vy);
  if (speed > 0.02) {
    // (the way ahead: straight, or turned to one side or the other; nowhere: stand)
    const a0 = Math.atan2(st.vy, st.vx), ahead = Math.max(1.5, speed * 0.8);
    let ok = null;
    for (const off of [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2]) {
      const c = Math.cos(a0 + off), s = Math.sin(a0 + off);
      if (canStand(body, sp, placeOf(body, herd, x + c * ahead, y + s * ahead), sp.margin)) { ok = [c, s]; break; }
    }
    if (ok) {
      st.vx = ok[0] * speed; st.vy = ok[1] * speed;
      const nx = st.fx + st.vx * dt, ny = st.fy + st.vy * dt;
      if (canStand(body, sp, placeOf(body, herd, base.x + nx, base.y + ny), 2)) { st.fx = nx; st.fy = ny; } else speed = st.vx = st.vy = 0;
    } else speed = st.vx = st.vy = 0;
  }
  return st;
}

/** Where a member is and how it stands, its flight laid over its wandering. */
export function memberState(body, herd, m, t, threats, alarm, dt) {
  const sp = herd.sp;
  const w = wander(body, herd, m, t);
  if (!m.flee && !threats.length) return w;
  const st = fleeStep(body, herd, m, w, threats, alarm, dt);
  const speed = Math.hypot(st.vx, st.vy), off = Math.hypot(st.fx, st.fy), moving = smooth(speed / 0.5), run = smooth((speed - 1.8) / 2.2);
  const upset = Math.max(moving, smooth(1 - st.quiet / CALM_S));
  st.phase += (speed * dt) / (lerp(sp.stride || GAIT.walk.stride, sp.runStride || GAIT.run.stride, run) * m.scale);
  if (speed > 0.2) { const to = Math.atan2(st.vy, st.vx); st.hd = st.hd == null ? w.hd : st.hd; st.hd += Math.max(-3.5 * dt, Math.min(3.5 * dt, turnTo(st.hd, to))); }
  else if (st.hd != null) { st.hd += turnTo(st.hd, w.hd) * Math.min(1, dt * (upset < 0.05 ? 0.8 : 0)); if (off < 0.05 && Math.abs(turnTo(st.hd, w.hd)) < 0.05) st.hd = null; }
  return {
    ...w, x: w.x + st.fx, y: w.y + st.fy,
    hd: st.hd == null ? w.hd : st.hd,
    speed: Math.max(speed, w.speed * (1 - upset)),
    walk: Math.max(moving, w.walk * (1 - upset)), run,
    graze: w.graze * (1 - upset),
    phase: moving > 0.01 ? st.phase : w.phase,
    alarmed: st.quiet < 1,
  };
}

/** The threats round, as the renderer has them: the eye (on foot, in the Beetle or a ship) and every vehicle drawn. In body-fixed km. */
export function threatsOf(body, o, eyeB) {
  if (HERD_OPTS.calm) return [];
  const k = o.craft && o.craft.kind, out = [{ P: eyeB, kind: k === 'rover' ? 'rover' : k === 'ship' ? 'ship' : 'walker' }];
  for (const m of o.models || []) {
    const kind = m.mesh === 'rover' ? 'rover' : m.mesh === 'npc' ? 'npc' : m.id === 'ship' || m.mesh === 'ship' ? 'ship' : null;
    if (kind && m.p) out.push({ P: rotate(v3.sub(m.p, body.c), body.axis, -body.spin), kind });
  }
  return out;
}

/** The herds of a world round the eye, kept between pictures. */
export class Herds {
  constructor() { this.key = null; this.cells = new Map(); this.t = null; }
  /**
   * One picture's animals within reach of the eye (body-fixed, km), nearest first: [{ sp, herd, m, state, G (its place on the ground, body-fixed km), dist (m), share (0..1: fading in) }].
   * `threats`: [{ P (body-fixed km), kind }].
   */
  frame(body, eyeB, t, threats = [], key = `${body.id}:${body.seed}`) {
    if (this.key !== key) { this.key = key; this.cells.clear(); this.t = null; }
    let dt = this.t == null ? 0 : t - this.t;
    if (dt < 0 || dt > 2) { dt = 0; for (const h of this.cells.values()) if (h) for (const m of h.members) m.flee = null; } // (the clock jumped: a load, another scene)
    dt = Math.min(0.1, dt);
    this.t = t;
    const out = [], eyeN = v3.norm(eyeB), ll = latLon(body, eyeN);
    for (const sp of herdSpeciesOf(body)) {
      const dth = sp.cellM / 1000 / body.R, reach = sp.reachM, nI = Math.ceil(reach / sp.cellM) + 1, i0 = Math.floor(ll.lat / dth);
      if (v3.len(eyeB) - body.R - relief(body, eyeN) > (reach * 1.2) / 1000) continue;
      for (let i = i0 - nI; i <= i0 + nI; i++) {
        const dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), j0 = Math.floor(ll.lon / dph), m = Math.ceil((nI * dth) / dph);
        for (let j = j0 - m; j <= j0 + m; j++) {
          const id = `${sp.id}:${i}:${j}`;
          let herd = this.cells.get(id);
          if (herd === undefined) { herd = herdAt(body, sp, i, j); this.cells.set(id, herd); if (this.cells.size > 4000) this.cells.delete(this.cells.keys().next().value); }
          if (!herd || v3.len(v3.sub(herd.G, eyeB)) * 1000 > reach + 150) { if (herd) herd.born = null; continue; }
          if (herd.born == null) herd.born = dt ? t : -Infinity; // (there when you arrive: drawn whole at once)
          // (the threats in this herd's own frame)
          const local = [];
          for (const th of threats) {
            const d = v3.mul(v3.sub(th.P, herd.G), 1000), r = sp.behavior.flee[th.kind];
            if (r && v3.len(d) < r * 1.35 + sp.spacing * 6 + 60) local.push({ x: v3.dot(d, herd.east), y: v3.dot(d, herd.north), z: v3.dot(d, herd.n), r });
          }
          const alarm = herd.members.some((q) => q.flee && q.flee.quiet < 1.5);
          for (const q of herd.members) {
            const state = memberState(body, herd, q, t, local, alarm, dt), n = placeOf(body, herd, state.x, state.y);
            // (the ground under it, found again only once it has moved)
            // (and its rise a meter to the east and north, for the feet on the slope: gpu-herds.js slopeIn)
            if (!q.at || Math.hypot(q.at.x - state.x, q.at.y - state.y) > 0.15) {
              const h = relief(body, n), k = 1.5 / (body.R * 1000);
              const hE = relief(body, v3.norm(v3.add(n, v3.mul(herd.east, k)))), hN = relief(body, v3.norm(v3.add(n, v3.mul(herd.north, k))));
              q.at = { x: state.x, y: state.y, h, gE: ((hE - h) * 1000) / 1.5, gN: ((hN - h) * 1000) / 1.5 };
            }
            const G = v3.mul(n, body.R + q.at.h), dist = v3.len(v3.sub(G, eyeB)) * 1000;
            if (dist > reach) continue;
            const share = smooth((1 - dist / reach) / 0.25) * smooth((t - herd.born) / 1.5);
            if (share > 0.01) out.push({ sp, herd, m: q, state, n, G, dist, share });
          }
        }
      }
    }
    out.sort((a, b) => a.dist - b.dist);
    return out;
  }
}
