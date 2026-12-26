// Which rivers and canyons a world has (terrain version 3 stage 5; the network and the profiles are rivers.js). A world's knobs from its record (body.b.landforms: rivers, canyons, fans, deltas;
// docs/terrain/contract.md 3a), and its own canyons: Mars's Valles Marineris at its true place (Noctis Labyrinthus, Tithonium, Ius, Melas, Candor, Ophir, Coprates, Eos and Capri Chasmata) with the
// outflow channels into Chryse (Kasei, Simud), and a generated world's rifts by its geology (out from its volcanic rises, as Valles is from Tharsis). Pure.
import { hash } from '../render/gfx.js';
import { lookOf } from '../render/looks.js';
import { isSol } from './geology.js';
import { dirAtBody } from './dry-regions.js';
import { makeSeg } from './rivers.js';
import { IMP } from './impacts.js';

const D = Math.PI / 180, G0 = 9.81;

/**
 * A world's river knobs over its defaults: { kind ('wet' | 'dry' | null), rivers (the network's density, 0 none), canyons (its own canyons and how deep the generated ones cut, 0 none), fans, deltas }.
 * A living world or one with a liquid (Titan's methane) has wet rivers; a dry world with air dry channels; an airless one none; a world drawn from a look of its own (Kelvaris, Nyxar) none until its
 * record asks.
 */
export function riverKnobs(body, G) {
  const b = body.b || {}, own = b.landforms || body.landforms || {}, type = b.type || body.type, air = b.atmosphere || body.atmosphere, sol = isSol(body);
  let kind = null, rivers = 1, canyons = 1;
  if (G.airless || type === 'water_world') kind = null;
  else if (G.liquid === 'water' || G.liquid === 'methane' || (sol && b.id === 'titan')) kind = 'wet';
  else { kind = 'dry'; if (air === 'crushing') rivers = 0.4; else if (type === 'icy') rivers = 0.4; }
  if (!sol && lookOf(b)) { rivers = 0; canyons = 0; } // (a hand-made world: its landforms are its own job)
  const k = { kind, rivers, canyons, fans: 1, deltas: 1, ...own };
  if (own.riverKind) k.kind = own.riverKind;
  if (own.rivers > 0 && !k.kind) k.kind = G.airless ? null : 'dry';
  return k;
}

// ───────── Mars's own: chains of [latitude, east longitude, depth under the rim (km), half width rim to rim (km)] ─────────
const VALLES = [
  // Noctis Labyrinthus: a maze of short troughs at Tharsis's edge
  { name: 'Noctis Labyrinthus a', ter: 0.25, ws: 0.7, pts: [[-6, 251.5, 3.5, 11], [-7.5, 257, 4, 13]] },
  { name: 'Noctis Labyrinthus b', ter: 0.25, ws: 0.7, pts: [[-3.8, 253.5, 3, 10], [-6.5, 261, 4, 14]] },
  { name: 'Noctis Labyrinthus c', ter: 0.25, ws: 0.7, pts: [[-9.5, 253.5, 3.5, 11], [-6, 259, 4, 12], [-5, 264, 4.5, 16]] },
  { name: 'Noctis Labyrinthus d', ter: 0.25, ws: 0.7, pts: [[-11.5, 256, 3, 10], [-8.5, 262.5, 4, 14], [-7.4, 268, 4.5, 18]] },
  { name: 'Tithonium Chasma', ter: 0.3, ws: 0.6, pts: [[-4, 268.5, 4.5, 18], [-4.4, 274, 5, 25], [-5.0, 281, 5.5, 30]] },
  { name: 'Ius Chasma', ter: 0.3, ws: 0.6, pts: [[-7.4, 268.5, 4.5, 20], [-7.6, 273.5, 6, 32], [-8, 278.5, 7, 45], [-9, 283, 8, 60]] },
  { name: 'Melas Chasma', ter: 0.3, ws: 0.55, pts: [[-9, 283, 8, 60], [-10.4, 287.5, 8.5, 92], [-12.5, 292, 8, 70]] },
  { name: 'Candor Chasma', ter: 0.3, ws: 0.55, pts: [[-6, 284.5, 7, 60], [-6.4, 290, 7, 70]] },
  { name: 'Ophir Chasma', ter: 0.3, ws: 0.55, pts: [[-3.8, 285.8, 6, 42], [-4.2, 290.2, 6, 45]] },
  { name: 'Coprates Chasma', ter: 0.3, ws: 0.6, pts: [[-12.5, 292, 8, 70], [-13.4, 297, 8, 55], [-13.5, 302, 7, 50], [-12.6, 306, 6, 55]] },
  { name: 'Eos Chasma', ter: 0.25, ws: 0.5, pts: [[-12.6, 306, 6, 55], [-11.6, 312, 5, 72], [-11, 318, 4, 90], [-10, 322, 3, 90]] },
  { name: 'Capri Chasma', ter: 0.25, ws: 0.5, pts: [[-8.5, 308.5, 4, 48], [-7, 315, 4, 62], [-6, 320, 3, 70]] },
  // the outflow channels: broad, shallow, scoured beds running north into Chryse Planitia
  { name: 'Simud Valles', ter: 0, ws: 0.2, flood: true, pts: [[-6, 321, 2, 60], [2, 321, 1.5, 70], [10, 320, 1.2, 80], [17, 318, 0.8, 80]] },
  { name: 'Kasei Valles', ter: 0, ws: 0.3, flood: true, pts: [[0, 280.5, 3, 40], [8, 282, 2.6, 60], [17, 285, 2.4, 90], [23, 292, 2, 110], [25, 300, 1.5, 120], [25, 306, 1, 120]] },
];

/**
 * A chain of canyon pieces through the points [n (unit), depth (m), half width rim to rim (m)], the floor under the rim's ground (ground(n, sM) => { h }): their records (rivers.js makeSeg).
 * o: { ws (the walls' slope), ter (the strata steps as a share of 1 km; 0: none), flood (an outflow channel's scoured bed, no strata, walls low), seed, id0 }.
 */
export function canyonChain(pts, ground, o) {
  const out = [], z = pts.map((p) => ground(p.n, Math.max(500, p.w / 6)).h - p.d);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], d = Math.max(a.d, b.d), w = Math.min(a.w, b.w), ws = o.ws;
    const fw = Math.max(0.15 * w, w - d / ws), Rm = o.Rm;
    out.push(makeSeg(a.n.map((v) => v * Rm), b.n.map((v) => v * Rm), z[i], z[i + 1], {
      cw: o.flood ? 0.15 * fw : 0.02 * fw, cd: o.flood ? 60 : 30, fw, ws, ter: o.ter * 1000, hmax: d + 300, ma: 0, mk: 1, sk: o.flood ? 120 : 40, wet: o.flood ? -0.6 : 0,
      wob: (o.flood ? 0.08 : 0.16) * w, wl: Math.max(4000, 0.9 * w), seed: (o.seed + 131 * i) >>> 0, size: 2 * w,
    }, (o.id0 || 0) + i));
    out[out.length - 1].name = o.name || 'canyon';
  }
  return out;
}

/** A world's own canyons: Mars's (Valles Marineris and its outflow channels), or a generated world's rifts out from its volcanic rises. ground(n, sM): its ground with no rivers. */
export function canyonSites(body, G, kn, ground, feats) {
  if (!(kn.canyons > 0) || !body.basis) return [];
  const Rm = body.R * 1000, out = [];
  const add = (pts, o) => { out.push(...canyonChain(pts, ground, { ...o, Rm, id0: out.length })); };
  if (isSol(body)) {
    if (body.b.id !== 'mars') return [];
    VALLES.forEach((C, i) => add(C.pts.map(([la, lo, dKm, wKm]) => ({ n: dirAtBody(body, la * D, lo * D), d: dKm * 1000 * kn.canyons, w: wKm * 1000 })), { ws: C.ws, ter: C.ter, flood: !!C.flood, seed: 9001 + 77 * i, name: C.name }));
    return out;
  }
  // (a generated world: rifts out from its volcanic rises, a dry rocky world's own besides; deeper where gravity is low)
  if (kn.kind !== 'dry' && kn.kind !== 'wet') return [];
  const seed = G.s128[1] % 1000003, r = (i, k) => hash(i, k, seed), gK = Math.min(2.5, (G0 / (body.g > 0 ? body.g : 1)) ** 0.5);
  const rises = (feats || []).filter((F) => F.kind === IMP.rise);
  const starts = rises.map((F) => ({ n: F.n, e: F.e1, R: F.R }));
  if (kn.kind === 'dry' && r(0, 1) < 0.5 * G.activity + 0.2) { const z = 1 - 2 * r(0, 2), a = 6.2831853 * r(0, 3), q = Math.sqrt(1 - z * z), n = [q * Math.cos(a), q * Math.sin(a), z]; starts.push({ n, e: [-n[1], n[0], 0], R: 0 }); }
  starts.slice(0, 3).forEach((S, si) => {
    const nR = S.R ? 1 + Math.floor(2 * r(si, 4)) : 1;
    for (let j = 0; j < nR; j++) {
      const az = 6.2831853 * r(si * 7 + j, 5), e2 = [S.n[1] * S.e[2] - S.n[2] * S.e[1], S.n[2] * S.e[0] - S.n[0] * S.e[2], S.n[0] * S.e[1] - S.n[1] * S.e[0]];
      let way = [0, 1, 2].map((k) => S.e[k] * Math.cos(az) + e2[k] * Math.sin(az));
      const len = Math.min(0.5 * Rm, (0.12 + 0.2 * r(si * 7 + j, 6)) * Rm), steps = 5, depth = Math.min(8000, (1500 + 3500 * r(si * 7 + j, 7)) * gK) * kn.canyons, wide = (12000 + 40000 * r(si * 7 + j, 8)) * gK;
      let n = S.n.slice();
      const go = (dist) => { const m = [0, 1, 2].map((k) => n[k] + way[k] * (dist / Rm)), l = Math.hypot(...m); n = m.map((v) => v / l); const w = way.map((v, k) => v - n[k] * (way[0] * n[0] + way[1] * n[1] + way[2] * n[2])), wl = Math.hypot(...w); way = w.map((v) => v / wl); };
      if (S.R) go(S.R * 0.8);
      const pts = [];
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, k = Math.sin(Math.PI * Math.min(1, 0.25 + t)) ; // (deepest and widest past its head, narrowing to its end)
        pts.push({ n: n.slice(), d: depth * (0.35 + 0.65 * k), w: wide * (0.4 + 0.6 * k) });
        // (a little wander: the way turns by up to 12 degrees a step)
        const tw = (r(si * 7 + j, 20 + s) - 0.5) * 0.4, c = Math.cos(tw), sn = Math.sin(tw), side = [n[1] * way[2] - n[2] * way[1], n[2] * way[0] - n[0] * way[2], n[0] * way[1] - n[1] * way[0]];
        way = way.map((v, q) => v * c + side[q] * sn);
        go(len / steps);
      }
      add(pts, { ws: 0.6 + 0.3 * r(si * 7 + j, 9), ter: 0.15 + 0.2 * r(si * 7 + j, 10), seed: 7001 + 97 * si + j, name: `rift ${si}.${j}` });
    }
  });
  return out;
}
