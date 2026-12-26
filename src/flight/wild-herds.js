// The animals of a generated life world on the card (src/fauna/wild.js has the roster), as the list gpu-herds.js herdInstances takes (herds.js Herds.frame's
// shape: { sp, herd: { east, north }, m: { scale, row, at }, state, n, G, dist, share }), card only:
// - the herds the ground's detail pass placed (render.js detail, noted in the sink: rel, east, north, nn, h1..h3), each beast where it has always walked: the
//   same count (3 + h1 * 5), the same circles round the herd's ground (6 + 3b m out, 0.04 rad/s), the same heading. What is new: which species the herd
//   is (by its hashes), its looks, its gait, its feet on the ground under it (the ground's height at its own place and the slope there, not the herd's
//   plane), heads down grazing at the slow pace now and then;
// - flocks of the world's flier, wheeling over the ground at their own height above it (from the seed and the clock: nothing saved);
// - the shore animal where land meets the sea: some swimming in the shallows, some hauled out on the beach.
// The processor draws none of these (it keeps the plain beasts it has always drawn: render.js detail). Pure apart from the world's queries.
import { v3, relief, wetAt, latLon, atLatLon, rockFrame } from './world3d.js';
import { wildRoster, herdSpecies, wildHash } from '../fauna/wild.js';
import { rigPlan } from '../fauna/wild-rig.js';
import { faunaModel } from '../fauna/herd-warm.js';
import { typePalette } from '../render/celestial.js';

/** A world's ground color (its palette's land), which its animals' coats are drawn toward. */
export const landOf = (body) => { const p = typePalette(body.b); return p.land || p.base || [120, 104, 80]; };

const TAU = Math.PI * 2;
const smooth = (t) => { const x = t < 0 ? 0 : t > 1 ? 1 : t; return x * x * (3 - 2 * x); };
/** The herds' reach (render.js detail's herd layer: 520 m), the fliers' (seen farther), the shore animals'. */
export const WILD_REACH = { herd: 520, flier: 1400, shore: 700 };
/** The flocks: a cell of the world's grid (m), the share of cells with one, birds in one, height over the ground, the circle, speed. */
export const FLOCK = { cellM: 700, density: 0.22, count: [3, 8], alt: [28, 95], radius: [35, 85], speed: [8, 12.5] };
/** The shore groups: a cell (m), the share of shore cells with one, animals in one, how many rest on the beach, how far from the sea. */
export const SHORE = { cellM: 420, density: 0.4, count: [2, 6], rest: 0.4, swimSpeed: [1.1, 1.9] };

/** ?wildfauna=0: the plain beasts as they were, on the card too (to compare; the shots' "before"). Tests flip WILD.on. */
export const WILD = { on: !/[?&]wildfauna=0\b/.test((globalThis.location && globalThis.location.search) || ''), force: null }; // (force: a herd role every herd is, for the shots: 'large', 'browser', 'runner')

const members = new Map(); // a beast's own record (its row of poses, its place's ground), kept between pictures
function member(key, scale) {
  let m = members.get(key);
  if (!m) { m = { key, scale, row: null, at: null }; members.set(key, m); if (members.size > 3000) members.delete(members.keys().next().value); }
  return m;
}
/** The ground's height (km over the sphere) and its rise east and north at a direction, found again only once a beast has moved `step` m. */
function groundAt(body, m, n, east, north, x, y, step = 0.15) {
  if (m.at && Math.hypot(m.at.x - x, m.at.y - y) <= step) return m.at;
  const h = relief(body, n), k = 1.5 / (body.R * 1000);
  const hE = relief(body, v3.norm(v3.add(n, v3.mul(east, k)))), hN = relief(body, v3.norm(v3.add(n, v3.mul(north, k))));
  m.at = { x, y, h, gE: ((hE - h) * 1000) / 1.5, gN: ((hN - h) * 1000) / 1.5 };
  return m.at;
}
const offset = (body, n, east, north, x, y) => v3.norm(v3.add(n, v3.add(v3.mul(east, x / (body.R * 1000)), v3.mul(north, y / (body.R * 1000)))));
const strideOf = (sp, run = false) => { const M = faunaModel(sp); return M && M.bones.plan ? (run ? M.bones.plan.runStride : M.bones.plan.stride) : 1; };

/** The herds' beasts (the sink's herds: render.js detail). */
export function wildHerdBeasts(roster, body, eyeB, herds, t, out = []) {
  for (const it of herds) {
    const sp = WILD.force ? roster.herds[['large', 'browser', 'runner'].indexOf(WILD.force)] || herdSpecies(roster, it) : herdSpecies(roster, it), n0 = it.nn, G0 = v3.add(eyeB, v3.mul(it.rel, 0.001)), hk = `${Math.floor(it.h1 * 1e9)}:${Math.floor(it.h2 * 1e9)}:${Math.floor(it.h3 * 1e9)}`;
    const n = 3 + Math.floor(it.h1 * 5), base = sp.genome.size;
    for (let b = 0; b < n; b++) {
      // (render.js detail's walk, the same numbers: where each is, which way it faces)
      const ph = t * 0.04 + b * 1.7 + it.h3 * 6, r0 = 6 + b * 3, cx = Math.cos(ph) * r0, cy = Math.sin(ph) * r0, hd = ph + Math.PI / 2;
      const q = (k) => wildHash(Math.floor(it.h3 * 1e9), b, k);
      const young = n >= 5 && b === n - 1 && q(1) < 0.6, m = member(`h:${hk}:${b}`, base * (young ? 0.62 : 0.9 + 0.18 * q(2)));
      const nn = offset(body, n0, it.east, it.north, cx, cy), at = groundAt(body, m, nn, it.east, it.north, cx, cy), G = v3.mul(nn, body.R + at.h);
      const dist = v3.len(v3.sub(G, eyeB)) * 1000;
      if (dist > WILD_REACH.herd) continue;
      const speed = 0.04 * r0, cyc = Math.sin((TAU * t) / (16 + 10 * q(3)) + q(4) * TAU), graze = speed < 0.5 ? smooth((cyc - 0.1) / 0.5) : 0;
      const state = { x: cx, y: cy, hd, speed, walk: 1 - 0.55 * graze, run: 0, graze, phase: (t * speed) / (strideOf(sp) * m.scale) + q(5), chew: t * 5.2 + b, breathe: t * 1.5 + b * 1.3, look: 0.15 * Math.sin(t * 0.45 + b * 2.1) };
      const share = smooth((1 - dist / WILD_REACH.herd) / 0.25);
      if (share > 0.01) out.push({ sp, herd: { east: it.east, north: it.north }, m, state, n: nn, G, dist, share });
    }
  }
  return out;
}

/** The flocks round the eye. */
export function wildFliers(roster, body, eyeB, t, out = []) {
  const sp = roster.flier, FL = sp.flock || FLOCK, eyeN = v3.norm(eyeB), ll = latLon(body, eyeN), dth = FL.cellM / 1000 / body.R, reach = WILD_REACH.flier; // (sp.flock: a species' own flocks, the Methane Skimmer's)
  if (v3.len(eyeB) - body.R - relief(body, eyeN) > (reach * 1.3) / 1000) return out;
  const nI = Math.ceil(reach / FL.cellM) + 1, i0 = Math.floor(ll.lat / dth), seed = body.seed || 1;
  for (let i = i0 - nI; i <= i0 + nI; i++) {
    const dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), j0 = Math.floor(ll.lon / dph), mJ = Math.ceil((nI * dth) / dph);
    for (let j = j0 - mJ; j <= j0 + mJ; j++) {
      const h = (k) => wildHash(i, j, seed, 5501 + k);
      if (h(0) >= FL.density) continue;
      const lat = (i + h(1)) * dth, lon = (j + h(2)) * dph;
      if (Math.abs(lat) > 1.5) continue;
      const c = atLatLon(body, lat, lon);
      if (v3.len(v3.sub(v3.mul(c, body.R), eyeB)) * 1000 > reach + 150) continue;
      const { east, north } = rockFrame(body, c), count = FL.count[0] + Math.floor(h(3) * (FL.count[1] - FL.count[0] + 1));
      const alt = FL.alt[0] + h(4) * (FL.alt[1] - FL.alt[0]), rad = FL.radius[0] + h(5) * (FL.radius[1] - FL.radius[0]), v = FL.speed[0] + h(6) * (FL.speed[1] - FL.speed[0]), dir = h(7) < 0.5 ? 1 : -1;
      for (let k = 0; k < count; k++) {
        const q = (x) => wildHash(i, j, seed, 5600 + k * 16 + x);
        const rk = rad + (q(0) - 0.5) * 14 + 4 * Math.sin(t * 0.13 + q(1) * TAU), th = (dir * v * t) / rad + k * 0.42 + q(2) * 0.3;
        const x = Math.cos(th) * rk, y = Math.sin(th) * rk, hd = th + dir * (Math.PI / 2);
        const m = member(`f:${i}:${j}:${k}`, sp.genome.size * (0.9 + 0.2 * q(3)));
        const nn = offset(body, c, east, north, x, y), at = groundAt(body, m, nn, east, north, x, y, 6);
        const floor = body.seas ? Math.max(at.h, 0) : at.h, up = alt + (q(4) - 0.5) * 10 + 3 * Math.sin(t * 0.3 + q(5) * TAU);
        const G = v3.mul(nn, body.R + floor + up / 1000), dist = v3.len(v3.sub(G, eyeB)) * 1000;
        if (dist > reach) continue;
        // (beating its wings for a few seconds, then a long glide; banked into the circle; model +y is the instance's left: banked by -dir)
        const cyc = (t / (7 + 4 * q(6)) + q(7)) % 1, flap = smooth((0.35 - cyc) / 0.08) * smooth(cyc / 0.05) + smooth((cyc - 0.92) / 0.05);
        const bank = -dir * Math.atan((v * v) / (rk * 9.8)) * 0.9;
        const state = { x, y, hd, speed: v, flap, phase: t * (2.3 - 0.4 * m.scale) + q(8), bank, pitch: -0.05 * flap, look: 0.2 * Math.sin(t * 0.5 + k) };
        const share = smooth((1 - dist / reach) / 0.3);
        if (share > 0.01) out.push({ sp, herd: { east, north }, m, state, n: nn, G, dist, share, shade: 0, flat: true });
      }
    }
  }
  return out;
}

/** The shore groups round the eye: where a cell's point is sea with land near it. */
export function wildShore(roster, body, eyeB, t, out = []) {
  const sp = roster.shore;
  if (!sp || !body.seas) return out;
  const eyeN = v3.norm(eyeB), ll = latLon(body, eyeN), dth = SHORE.cellM / 1000 / body.R, reach = WILD_REACH.shore;
  if (v3.len(eyeB) - body.R - Math.max(0, relief(body, eyeN)) > (reach * 1.3) / 1000) return out;
  const nI = Math.ceil(reach / SHORE.cellM) + 1, i0 = Math.floor(ll.lat / dth), seed = body.seed || 1;
  for (let i = i0 - nI; i <= i0 + nI; i++) {
    const dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), j0 = Math.floor(ll.lon / dph), mJ = Math.ceil((nI * dth) / dph);
    for (let j = j0 - mJ; j <= j0 + mJ; j++) {
      const h = (k) => wildHash(i, j, seed, 7301 + k);
      if (h(0) >= SHORE.density) continue;
      const g = shoreGroup(body, i, j, dth, dph, h);
      if (!g) continue;
      if (v3.len(v3.sub(v3.mul(g.c, body.R), eyeB)) * 1000 > reach + 100) continue;
      for (let k = 0; k < g.count; k++) {
        const q = (x) => wildHash(i, j, seed, 7400 + k * 16 + x), m = member(`s:${i}:${j}:${k}`, sp.genome.size * (0.85 + 0.25 * q(0)));
        let x, y, hd, state, sea;
        if (g.beach && q(1) < SHORE.rest) {
          // hauled out: lying on the beach above the water's edge, facing the sea, now and then shifting
          const a = g.beach.a + (q(2) - 0.5) * 0.8, d = g.beach.d + 4 + q(3) * 8;
          x = Math.cos(a) * d; y = Math.sin(a) * d; hd = a + Math.PI + (q(4) - 0.5) * 0.9; sea = false;
          state = { x, y, hd, swim: 0, walk: 0.15 * smooth(Math.sin(t * 0.21 + q(5) * TAU) - 0.85) * 6, rest: 1, phase: t * 0.6, breathe: t * 1.1 + k, look: 0.3 * Math.sin(t * 0.17 + k * 1.9) };
        } else {
          // swimming round in the shallows
          const rk = g.swimR * (0.6 + 0.4 * q(6)), v = SHORE.swimSpeed[0] + q(7) * (SHORE.swimSpeed[1] - SHORE.swimSpeed[0]), dir = q(8) < 0.5 ? 1 : -1, th = (dir * v * t) / rk + q(9) * TAU;
          x = Math.cos(th) * rk; y = Math.sin(th) * rk; hd = th + dir * (Math.PI / 2); sea = true;
          state = { x, y, hd, swim: 1, walk: 0, rest: 0, phase: (t * v) / (1.6 * m.scale), breathe: t * 1.3 + k, look: 0.12 * Math.sin(t * 0.4 + k) };
        }
        const nn = offset(body, g.c, g.east, g.north, x, y), at = groundAt(body, m, nn, g.east, g.north, x, y, 0.5);
        // (in the sea: its back a hand over the surface, rising and dipping with its stroke; on the beach, on the ground)
        const z = sea ? -0.32 * m.scale + 0.06 * Math.sin(state.phase * TAU) : at.h * 1000;
        if (!sea && wetAt(body, nn)) continue;
        const G = v3.mul(nn, body.R + Math.max(sea ? -1 : at.h, z / 1000)), dist = v3.len(v3.sub(G, eyeB)) * 1000;
        if (dist > reach) continue;
        const share = smooth((1 - dist / reach) / 0.25);
        if (share > 0.01) out.push({ sp, herd: { east: g.east, north: g.north }, m, state, n: nn, G, dist, share, shade: sea ? 0 : 1, flat: sea });
      }
    }
  }
  return out;
}

const groups = new Map();
/** A shore group of a cell, or null: its point in the sea, the land within 90 m (the beach's direction and distance), the circle it swims in clear of land. */
function shoreGroup(body, i, j, dth, dph, h) {
  const key = `${body.id}:${body.seed}:${i}:${j}`;
  if (groups.has(key)) return groups.get(key);
  let g = null;
  const c = atLatLon(body, (i + h(1)) * dth, (j + h(2)) * dph);
  if (Math.abs((i + h(1)) * dth) < 1.4 && wetAt(body, c)) {
    const { east, north } = rockFrame(body, c);
    let beach = null, swimR = 30;
    for (let k = 0; k < 12 && !beach; k++) for (const d of [25, 45, 70, 90]) {
      const a = (k * TAU) / 12, p = offset(body, c, east, north, Math.cos(a) * d, Math.sin(a) * d);
      if (!wetAt(body, p)) { beach = { a, d }; swimR = Math.min(swimR, d * 0.6); break; }
    }
    if (beach) g = { c, east, north, beach, swimR: Math.max(8, swimR), count: SHORE.count[0] + Math.floor(h(3) * (SHORE.count[1] - SHORE.count[0] + 1)) };
  }
  groups.set(key, g);
  if (groups.size > 2000) groups.delete(groups.keys().next().value);
  return g;
}

/**
 * The picture's wild animals for gpu-herds.js herdInstances, nearest first: the sink's herds (when the herd layer noted any), the flocks and the shore
 * groups, for a world with generated life and no herds.js species.
 */
export function wildAnimals(body, eyeB, t, herds = []) {
  const roster = wildRoster(body, landOf(body));
  if (!roster) return [];
  const out = [];
  wildHerdBeasts(roster, body, eyeB, herds, t, out);
  wildFliers(roster, body, eyeB, t, out);
  wildShore(roster, body, eyeB, t, out);
  out.sort((a, b) => a.dist - b.dist);
  return out;
}

/** Every species of a world's roster (for the warm-up when its world comes near). */
export const wildSpeciesOf = (body) => { const r = wildRoster(body, landOf(body)); return r ? r.all : []; };
export { rigPlan };
