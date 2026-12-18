// The city generator: the districts, blocks and buildings of a settled world's city, from the city's own numbers (its population,
// how rich it is, a seed) and the ground it stands on. Pure and deterministic: the same city every time, in Node as in the game.
// It lays out in the port's frame (meters: x along the port's north, y along its east, z up from the port's level ground), so the
// city sits where the port's `site` (world3d.js siteOf) puts it, and the card (gpu-city-draw.js) turns that frame onto the world.
//
// The city: a street grid (blocks of BLOCK m, streets STREET m wide) over a disc round CITY_AT, a little out from the port, whose
// middle is a core of towers (on podiums), then mid-rise blocks, with an industrial yard (low sheds and stacks) in a wedge of the
// ring, and housing out to the edge, thinning toward it. The port's field (the pads and the room round them) is kept clear.
// Buildings are boxes (a tower is a podium and a shaft), each a record of 12 floats (STRIDE): the card draws every one instanced
// and lights its windows from its seed and face coordinates in the shader (no texture a building). Signs and beacons are
// records of their own. Everything is sorted into square tiles (TILE m) with two levels of detail each, for the card to cull.
import { strHash } from '../render/gfx.js';
import { signFor, SLOT_H as SIGN_H } from './signs.js';

export const BLOCK = 96, STREET = 18, TILE = BLOCK * 4, STRIDE = 12;
/** The city's middle in the port's frame (m): out from the port, so the port sits in the city's west side. */
export const CITY_AT = [500, 100];
/** The kinds of record (C.x), and the districts (C.y of a building). */
export const KIND = { building: 0, sign: 1, beacon: 2, slab: 3, park: 4 };
export const DISTRICT = { core: 0, mid: 1, industrial: 2, housing: 3, park: 4 };
/** The flags of a building (C.w). */
export const FLAG = { trim: 1, corners: 2, stack: 4, crown: 8, shed: 16, merged: 32 };

/** The city's reach (km) from its middle: from how many live there and how rich it is. */
export function cityRadiusKm(city) {
  const pop = Math.max(1000, city.pop || 20000), econ = Math.min(1, Math.max(0, city.economy ?? 0.5));
  return Math.min(6, Math.max(0.6, 0.9 + 2.4 * Math.sqrt(pop / 4e6) * (0.55 + 0.45 * econ)));
}

function rng(seed) {
  let a = strHash(String(seed)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash2 = (seed, i, j) => { let h = (seed ^ Math.imul(i, 374761393) ^ Math.imul(j, 668265263)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** The port's clear field from its pads ([{ x, y, r }], m): the rectangle nothing is built in. */
export function portField(pads, margin = 140) {
  const ps = pads && pads.length ? pads : [{ x: -180, y: 0, r: 90 }];
  return { x0: Math.min(...ps.map((p) => p.x - p.r)) - margin * 2, x1: Math.max(...ps.map((p) => p.x + p.r)) + margin, y0: Math.min(...ps.map((p) => p.y - p.r)) - margin, y1: Math.max(...ps.map((p) => p.y + p.r)) + margin };
}
const inField = (F, x, y, pad) => x > F.x0 - pad && x < F.x1 + pad && y > F.y0 - pad && y < F.y1 + pad;

/**
 * A city's plan. city: { pop, economy, seed, peoples, palette }; opts: { pads: [{ x, y, r }] (m, the port's frame), ground(x, y) -> the ground's height over the port's level (m) }.
 * Returns { radius (m), center, field, districts (counts), buildings (n), inst (Float32Array, STRIDE floats a record), tiles, signTexts, streets, entrances, stats }.
 * Each tile: { tx, ty, cx, cy, r, o0, n0, o1, n1 } (record offsets and counts at each level of detail, the tile's pavement slab first in both).
 */
export function planCity(city, opts = {}) {
  const R = cityRadiusKm(city) * 1000, seedN = strHash(`${city.seed || city.name || 'city'}:layout`) >>> 0, rnd = rng(`${city.seed || city.name || 'city'}:city`);
  const ground = opts.ground || (() => 0), field = portField(opts.pads), [cx, cy] = CITY_AT, econ = city.economy ?? 0.5;
  const sizeK = Math.min(1, 0.3 + 0.7 * Math.sqrt((city.pop || 20000) / 3e6)); // (a small city's towers are not a big one's)
  const wedge = rnd() * Math.PI * 2; // (the industrial yard's direction from the middle)
  const recs = []; // every building, as { x, y, base, yaw, w, d, h, seed, dist, wall, flags }
  const parks = [], signTexts = [], signKey = new Map(), signs = [], beacons = [];
  const counts = { core: 0, mid: 0, industrial: 0, housing: 0, park: 0 };
  const add = (b) => { b.seed = Math.floor(rnd() * 16777216); b.base = ground(b.x, b.y); recs.push(b); };
  const n = Math.ceil(R / BLOCK) + 1;
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const bx = i * BLOCK + Math.round(cx / BLOCK) * BLOCK, by = j * BLOCK + Math.round(cy / BLOCK) * BLOCK;
    const dx = bx - cx, dy = by - cy, rho = Math.hypot(dx, dy) / R;
    if (rho > 1) continue;
    if (inField(field, bx, by, BLOCK * 0.5)) continue;
    const wob = (hash2(seedN, i, j) - 0.5) * 0.12, th = Math.atan2(dy, dx), dth = Math.abs(((th - wedge + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    // (the thinning toward the edge, a few parks, the empty lots)
    if (rho > 0.78 && hash2(seedN + 1, i, j) < (rho - 0.78) * 2.6) continue;
    let d;
    if (hash2(seedN + 2, i, j) < 0.045 && rho > 0.2) d = DISTRICT.park;
    else if (rho + wob < 0.26) d = DISTRICT.core;
    else if (dth < 0.55 && rho + wob > 0.4 && rho < 0.9) d = DISTRICT.industrial;
    else if (rho + wob < 0.52) d = DISTRICT.mid;
    else d = DISTRICT.housing;
    counts[Object.keys(DISTRICT)[d]]++;
    if (d === DISTRICT.park) { parks.push({ x: bx, y: by, base: ground(bx, by), seed: Math.floor(rnd() * 65536) }); continue; }
    const side = BLOCK - STREET, h0 = hash2(seedN + 3, i, j), h1 = hash2(seedN + 4, i, j);
    if (d === DISTRICT.core) {
      // a podium the block's own size, a shaft on it (the tallest toward the middle)
      const tall = (90 + 290 * h0 ** 1.7) * (1 - 0.5 * Math.min(1, rho / 0.3)) * (0.7 + 0.3 * econ) * sizeK, pod = 22 + 20 * h1;
      add({ x: bx, y: by, yaw: 0, w: side, d: side, h: pod, dist: d, wall: 0, flags: FLAG.trim });
      const sw = side * (0.42 + 0.3 * h1);
      add({ x: bx, y: by, yaw: 0, w: sw, d: sw * (0.8 + 0.3 * h0), h: tall, dist: d, wall: (h1 * 3) | 0, flags: FLAG.trim | (h0 > 0.4 ? FLAG.corners : 0) | (tall > 200 ? FLAG.crown : 0), z0: pod });
    } else if (d === DISTRICT.mid) {
      const two = h1 < 0.5;
      for (let k = 0; k < (two ? 2 : 1); k++) {
        const w = two ? side / 2 - 3 : side - 8, ox = two ? (k ? 1 : -1) * side * 0.25 : 0, hh = (26 + 62 * hash2(seedN + 5 + k, i, j) ** 1.3) * (0.6 + 0.4 * sizeK);
        add({ x: bx + ox, y: by, yaw: 0, w, d: side - 8, h: hh, dist: d, wall: 2 + ((hash2(seedN + 6, i, j) * 3) | 0), flags: h0 < 0.35 ? FLAG.trim : 0 });
      }
    } else if (d === DISTRICT.industrial) {
      const sheds = 1 + (h1 > 0.6 ? 1 : 0);
      for (let k = 0; k < sheds; k++) add({ x: bx + (sheds === 2 ? (k ? 1 : -1) * side * 0.26 : 0), y: by - (h0 > 0.5 ? 10 : 0), yaw: 0, w: sheds === 2 ? side * 0.42 : side * 0.8, d: side * 0.6, h: 9 + 14 * hash2(seedN + 7 + k, i, j), dist: d, wall: 5, flags: FLAG.shed });
      if (h0 > 0.78) add({ x: bx + side * 0.34, y: by + side * 0.34, yaw: 0, w: 8 + 4 * h1, d: 8 + 4 * h1, h: 45 + 55 * h0, dist: d, wall: 5, flags: FLAG.stack });
      if (h0 > 0.93) add({ x: bx - side * 0.34, y: by + side * 0.34, yaw: 0, w: 7, d: 7, h: 40 + 40 * h1, dist: d, wall: 5, flags: FLAG.stack });
    } else {
      const q = side / 2 - 3;
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
        if (hash2(seedN + 8 + a * 2 + b, i, j) < 0.12) continue;
        add({ x: bx + (a ? 1 : -1) * side * 0.25, y: by + (b ? 1 : -1) * side * 0.25, yaw: 0, w: q * (0.78 + 0.2 * hash2(seedN + 12, i + a, j + b)), d: q * (0.78 + 0.2 * hash2(seedN + 13, i + a, j + b)), h: 8 + 22 * hash2(seedN + 14 + a * 2 + b, i, j) ** 1.4 * (1.3 - rho * 0.5), dist: d, wall: 3 + ((hash2(seedN + 16, i + b, j) * 3) | 0), flags: 0 });
      }
    }
  }
  // ── signs and beacons ──
  const slot = (s) => { const k = `${s.script}|${s.text}|${s.tongue || ''}`; let v = signKey.get(k); if (v === undefined) { v = signTexts.length; signKey.set(k, v); signTexts.push(s); } return v; };
  const faces = [[0, 1, 0], [0, -1, 0], [1, 0, 1], [-1, 0, 1]]; // (a face: its outward axis in x, y, and the sign's yaw quarter)
  const tallest = recs.map((b, i) => i).filter((i) => recs[i].h > 150).sort((a, b) => recs[b].h - recs[a].h);
  const beaconAt = new Set(tallest.slice(0, Math.max(3, Math.ceil(tallest.length * 0.3))));
  recs.forEach((b, i) => {
    const r2 = rng(`${city.seed}:sign:${i}`);
    if (b.flags & FLAG.stack || b.h < 6) { if (b.flags & FLAG.stack) beacons.push({ x: b.x, y: b.y, z: b.base + b.h + 1.2, s: 2.2 }); return; }
    if (beaconAt.has(i)) beacons.push({ x: b.x, y: b.y, z: b.base + (b.z0 || 0) + b.h + 2.2, s: 3.2 });
    const wantSigns = b.dist === DISTRICT.industrial ? 0.25 : b.dist === DISTRICT.housing ? 0.3 : b.dist === DISTRICT.core ? 1.5 : 0.9;
    let k = r2() < wantSigns ? 1 : 0; if (wantSigns > 1 && r2() < wantSigns - 1) k++;
    for (let s = 0; s < k; s++) {
      const f = faces[(r2() * 4) | 0], sg = signFor(r2, { city, district: b.dist, tall: b.h > 70 }), big = sg.big && b.h > 60;
      if (b.z0 && !big) continue; // (a tower's shop signs belong on its podium's faces, not its shaft's)
      const nch = Math.max(sg.text.length, sg.translated ? sg.translated.length : 0), face = f[0] ? b.d : b.w;
      let px = big ? 0.34 + 0.22 * r2() : 0.13 + 0.09 * r2(); // (meters a glyph pixel)
      px = Math.min(px, (face * 0.9) / (nch * 6 + 2));
      const w = (nch * 6 + 2) * px, hh = SIGN_H * px, z0 = b.base + (b.z0 || 0), z = big ? z0 + Math.max(8, b.h * (0.4 + 0.4 * r2())) : z0 + 3.2 + 1.4 * r2();
      signs.push({ x: b.x + f[0] * (b.w / 2 + 0.3), y: b.y + f[1] * (b.d / 2 + 0.3), z, yaw: Math.atan2(-f[0], f[1]), w, h: hh, slot: slot(sg), alt: sg.translated ? slot({ ...sg, script: 'latin', tongue: null, text: sg.translated }) : -1, neon: (r2() * 5) | 0, alien: sg.tongue ? 1 : 0 });
    }
  });
  // ── pack into tiles: each tile's records at two levels of detail, its pavement slab first ──
  const tiles = new Map(), T = (tx, ty) => { const k = `${tx},${ty}`; let t = tiles.get(k); if (!t) { t = { tx, ty, cx: (tx + 0.5) * TILE, cy: (ty + 0.5) * TILE, r: TILE * 0.72, b: [], s: [], k: [], p: [] }; tiles.set(k, t); } return t; };
  const at = (x, y) => T(Math.floor(x / TILE), Math.floor(y / TILE));
  recs.forEach((b) => at(b.x, b.y).b.push(b));
  signs.forEach((s) => at(s.x, s.y).s.push(s));
  beacons.forEach((s) => at(s.x, s.y).k.push(s));
  parks.forEach((s) => at(s.x, s.y).p.push(s));
  // (a tile with only a slab: the pavement's edge, kept where the city's disc crosses it)
  for (let tx = Math.floor((cx - R) / TILE); tx <= Math.floor((cx + R) / TILE); tx++) for (let ty = Math.floor((cy - R) / TILE); ty <= Math.floor((cy + R) / TILE); ty++) {
    const ncx = Math.max(tx * TILE, Math.min(cx, (tx + 1) * TILE)), ncy = Math.max(ty * TILE, Math.min(cy, (ty + 1) * TILE));
    if (Math.hypot(ncx - cx, ncy - cy) < R) T(tx, ty);
  }
  const out = [], list = [...tiles.values()].sort((a, b) => a.ty - b.ty || a.tx - b.tx);
  const push = (A, B, C) => out.push(A[0], A[1], A[2], A[3], B[0], B[1], B[2], B[3], C[0], C[1], C[2], C[3]);
  const pushBuilding = (b) => push([b.x, b.y, b.base + (b.z0 || 0), b.yaw], [b.w, b.d, b.h, b.seed], [KIND.building, b.dist, b.wall, b.flags]);
  const stats = { buildings: recs.length, signs: signs.length, beacons: beacons.length, tiles: list.length, tallest: 0, floorsLit: 0 };
  for (const b of recs) stats.tallest = Math.max(stats.tallest, b.h + (b.z0 || 0));
  for (const t of list) {
    const slab = () => push([t.cx, t.cy, 0, 0], [TILE, TILE, 0.3, seedN % 65536], [KIND.slab, 0, 0, 0]);
    t.o0 = out.length / STRIDE; slab();
    for (const b of t.b) pushBuilding(b);
    for (const q of t.p) push([q.x, q.y, q.base, 0], [BLOCK - STREET, BLOCK - STREET, 0.6, q.seed], [KIND.park, 0, 0, 0]);
    for (const s of t.s) push([s.x, s.y, s.z, s.yaw], [s.w, 0.5, s.h, s.slot], [KIND.sign, s.neon, s.alt, s.alien]);
    for (const k of t.k) push([k.x, k.y, k.z, 0], [k.s, k.s, k.s, (k.x * 7.1 + k.y * 3.3) % 6.28], [KIND.beacon, 0, 0, 0]);
    t.n0 = out.length / STRIDE - t.o0;
    // the far level: the tall ones kept, the rest merged to ONE box a block (BLOCK m: the street grid's rhythm stays, a block of one building is that building), its height the area-weighted mean
    // (the card draws its windows as an impostor with the near windows' own lit share, gpu-city-draw.js, so the city reads as lit windows at any range)
    t.o1 = out.length / STRIDE; slab();
    for (const q of t.p) push([q.x, q.y, q.base, 0], [BLOCK - STREET, BLOCK - STREET, 0.6, q.seed], [KIND.park, 0, 0, 0]);
    const merged = new Map(), bx0 = Math.round(cx / BLOCK) * BLOCK, by0 = Math.round(cy / BLOCK) * BLOCK;
    for (const b of t.b) {
      if (b.h + (b.z0 || 0) > 120) { pushBuilding(b); continue; }
      if (b.z0) continue; // (a shaft's podium merges; the shaft is kept above when tall, skipped when not)
      const q = `${Math.round((b.x - bx0) / BLOCK)},${Math.round((b.y - by0) / BLOCK)}`;
      let m = merged.get(q); if (!m) { m = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, hs: 0, as: 0, dist: b.dist, wall: b.wall, base: b.base, seed: b.seed, n: 0, flags: b.flags }; merged.set(q, m); }
      m.x0 = Math.min(m.x0, b.x - b.w / 2); m.x1 = Math.max(m.x1, b.x + b.w / 2); m.y0 = Math.min(m.y0, b.y - b.d / 2); m.y1 = Math.max(m.y1, b.y + b.d / 2); m.hs += b.h * b.w * b.d; m.as += b.w * b.d; m.n++;
      if (b.dist < m.dist) m.dist = b.dist;
    }
    for (const m of merged.values()) pushBuilding({ x: (m.x0 + m.x1) / 2, y: (m.y0 + m.y1) / 2, base: m.base, yaw: 0, w: m.x1 - m.x0, d: m.y1 - m.y0, h: m.hs / m.as, seed: m.seed, dist: m.dist, wall: m.wall, flags: m.n > 1 ? (m.dist === DISTRICT.core ? FLAG.trim : 0) | FLAG.merged : (m.flags || 0) });
    for (const k of t.k) push([k.x, k.y, k.z, 0], [k.s, k.s, k.s, (k.x * 7.1 + k.y * 3.3) % 6.28], [KIND.beacon, 0, 0, 0]);
    t.n1 = out.length / STRIDE - t.o1;
    t.counts = { buildings: t.b.length, signs: t.s.length };
    delete t.b; delete t.s; delete t.k; delete t.p;
  }
  // street-level hooks for the city's life (the jobs that come after this one): the street grid, and each low building's door
  const entrances = []; // (index into recs, x, y of the door, the way it faces: onto the block's -x street)
  recs.forEach((b, i) => { if (!(b.z0) && !(b.flags & FLAG.stack) && b.h <= 90) entrances.push(i, b.x - b.w / 2, b.y, Math.PI); });
  const streets = { pitch: BLOCK, width: STREET, offset: BLOCK / 2, center: CITY_AT.slice(), radius: R, field };
  return { radius: R, center: CITY_AT.slice(), field, districts: counts, buildings: recs.length, inst: new Float32Array(out), count: out.length / STRIDE, tiles: list, signTexts, streets, entrances: new Float32Array(entrances), stats, recs, signs, beacons, parks, seed: city.seed, pads: opts.pads || [], peoples: city.peoples || [] };
}

/** The first tiles within reach of a point in the port's frame, nearest first (for the culling's tests and the street-level hooks). */
export const tilesNear = (plan, x, y, reach) => plan.tiles.filter((t) => Math.hypot(t.cx - x, t.cy - y) < reach + t.r).sort((a, b) => Math.hypot(a.cx - x, a.cy - y) - Math.hypot(b.cx - x, b.cy - y));
