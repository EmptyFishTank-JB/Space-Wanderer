// Where a world's dry land lies (terrain version 3 stage 3; the profiles are drylands.js). Sol's deserts stand in their TRUE PLACES (the authored lists below: the great ergs, the yardang fields,
// mesa lands, playas and badlands of Earth, Mars and Titan), with real proportions on Earth and the world's drama only in the heights of Mars's and Titan's generated detail. A generated world's
// regions are picked by CLIMATE: the dry belts (about 25 degrees), rain shadows (higher ground up the wind) and the middle of the continents, on its own wind (weather.js windOf).
// A world's record may weight it (body.b.landforms; docs/terrain/contract.md): { dry: false } turns it all off; { dunes, mesas, escarpments, yardangs, badlands, playas, pavement } are the share of
// each against the default 1 (0: none), sand scales the dunes' height, windAz (degrees east of north, where the wind blows to) gives every region one wind. Pure.
import { hash } from '../render/gfx.js';
import { windOf } from './weather.js';
import { DRY_KIND, DUNE, MAX_DRY } from './drylands.js';
import { fieldRegions } from './world-fields.js';

const D = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** A world's knobs over the defaults. */
export function dryKnobs(body) {
  const own = (body.b && body.b.landforms) || body.landforms || {};
  return { dry: own.dry, dunes: 1, mesas: 1, escarpments: 1, yardangs: 1, badlands: 1, playas: 1, pavement: 1, sand: 1, windAz: null, ...own };
}
/** The direction at a latitude and east longitude (radians) in the body's frame (the map's: world3d.js wetAt). */
export function dirAtBody(body, lat, lon) {
  const [e1, e2, ax] = body.basis, cl = Math.cos(lat);
  return [0, 1, 2].map((k) => e1[k] * cl * Math.cos(lon) + e2[k] * cl * Math.sin(lon) + ax[k] * Math.sin(lat));
}
export const latOfBody = (body, n) => Math.asin(Math.max(-1, Math.min(1, dot(n, body.basis[2]))));
/** East and north along the ground at n (at a pole, any way along it). */
export function eastNorth(body, n) {
  const ax = body.basis[2];
  let e = [ax[1] * n[2] - ax[2] * n[1], ax[2] * n[0] - ax[0] * n[2], ax[0] * n[1] - ax[1] * n[0]];
  if (Math.hypot(e[0], e[1], e[2]) < 1e-4) { const b = body.basis[0]; e = [b[1] * n[2] - b[2] * n[1], b[2] * n[0] - b[0] * n[2], b[0] * n[1] - b[1] * n[0]]; }
  e = norm(e);
  return [e, [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]]];
}
/** The unit tangent at n toward azimuth az (radians east of north). */
export function windDir(body, n, az) {
  const [e, nn] = eastNorth(body, n);
  return norm([0, 1, 2].map((k) => e[k] * Math.sin(az) + nn[k] * Math.cos(az)));
}
/** Where the world's weather blows at n (radians east of north): weather.js's bands (trades, westerlies, polar easterlies). null where the air is still there. */
export function windAzAt(body, n) {
  const w = windOf(Math.sin(latOfBody(body, n)));
  return Math.hypot(w.u, w.v) < 0.18 ? null : Math.atan2(w.u, w.v);
}

// ───────── Sol's own, in their true places: [name, latitude, east longitude (degrees), radius km, kind, sub, size m (dune spacing, cell), height m, wind toward (degrees), share of cells] ─────────
const E = (name, la, lo, r, kind, sub, lam, h, az, a = 0.5) => ({ name, la, lo, r, kind: DRY_KIND[kind], sub: DUNE[sub] || 0, lam, h, az, a });
export const SOL_DRY = {
  earth: [
    E('Grand Erg Oriental', 30.5, 7.5, 170, 'erg', 'star', 1000, 130, 225, 0.9), E('Grand Erg Occidental', 30.3, 0.3, 110, 'erg', 'transverse', 620, 55, 200),
    E('Erg Chech', 25.6, -2.0, 160, 'erg', 'linear', 1900, 80, 235), E('Erg Murzuq', 24.6, 12.6, 130, 'erg', 'star', 1100, 140, 220, 0.8),
    E('Great Sand Sea', 26.8, 26.0, 200, 'erg', 'linear', 1800, 90, 170), E('Majabat al Koubra', 20.0, -8.0, 180, 'erg', 'linear', 2200, 70, 230),
    E('Algodones', 32.9, -115.1, 30, 'erg', 'transverse', 420, 45, 130), E('White Sands', 32.85, -106.3, 25, 'erg', 'barchan', 260, 12, 60, 0.75),
    E('Rub al Khali', 19.5, 49.5, 230, 'erg', 'linear', 2100, 130, 225), E('Rub al Khali east', 21.0, 54.5, 130, 'erg', 'star', 1150, 150, 200, 0.85),
    E('Nafud', 28.6, 41.0, 100, 'erg', 'transverse', 700, 60, 100), E('Thar', 27.0, 71.0, 110, 'erg', 'transverse', 600, 35, 50),
    E('Karakum', 40.0, 60.0, 150, 'erg', 'transverse', 700, 35, 150), E('Taklamakan', 39.0, 83.5, 200, 'erg', 'transverse', 900, 80, 240),
    E('Lut star dunes', 30.1, 59.6, 35, 'erg', 'star', 1500, 220, 160, 0.85), E('Namib', -24.6, 15.4, 90, 'erg', 'linear', 2000, 120, 350), E('Sossusvlei', -24.75, 15.35, 28, 'erg', 'star', 1150, 180, 350, 0.9),
    E('Kalahari', -26.0, 20.6, 150, 'erg', 'linear', 500, 14, 130), E('Simpson', -25.2, 137.2, 170, 'erg', 'linear', 450, 22, 340), E('Great Victoria', -28.8, 128.8, 180, 'erg', 'linear', 700, 16, 90),
    E('Borkou yardangs', 17.9, 18.5, 120, 'yardang', 0, 130, 35, 225, 0.8), E('Lut yardangs', 30.6, 58.3, 60, 'yardang', 0, 180, 70, 160, 0.85), E('Qaidam yardangs', 37.7, 93.0, 90, 'yardang', 0, 90, 22, 100, 0.8),
    E('Tassili', 25.3, 8.6, 70, 'mesa', 0, 900, 260, 225, 0.6), E('Monument Valley', 37.0, -110.1, 60, 'mesa', 0, 1700, 300, 45, 0.42), E('Canyonlands', 38.3, -109.9, 60, 'mesa', 0, 2600, 250, 60, 0.6),
    E('Echo Cliffs', 36.6, -111.6, 70, 'scarp', 0, 2000, 320, 70), E('Tademait', 28.3, 1.6, 90, 'scarp', 0, 2400, 170, 225), E('Death Valley', 36.3, -116.9, 45, 'scarp', 0, 1600, 500, 75),
    E('Badlands', 43.8, -102.3, 40, 'badlands', 0, 256, 60, 90), E('Zhangye', 39.0, 100.2, 30, 'badlands', 0, 512, 80, 90),
    E('Bonneville', 40.75, -113.7, 45, 'playa', 0, 1000, 0, 60), E('Chott el Djerid', 33.7, 8.4, 40, 'playa', 0, 1000, 0, 200), E('Qattara', 29.4, 27.0, 55, 'playa', 0, 1000, 0, 170),
    E('Kati Thanda', -28.4, 137.3, 45, 'playa', 0, 1000, 0, 340), E('Uyuni', -20.2, -67.6, 55, 'playa', 0, 1000, 0, 90), E('Racetrack', 36.68, -117.56, 6, 'playa', 0, 1000, 0, 0),
    E('Atacama', -23.6, -69.2, 90, 'pavement', 0, 1000, 0, 0), E('Gobi', 43.0, 105.0, 170, 'pavement', 0, 1000, 0, 110), E('Patagonia', -46.0, -68.5, 150, 'pavement', 0, 1000, 0, 90),
  ],
  mars: [
    E('Olympia Undae', 81.0, 180, 260, 'erg', 'transverse', 550, 30, 270), E('Bagnold', -4.75, 137.4, 18, 'erg', 'barchan', 300, 14, 225, 0.7), E('Nili Patera', 8.8, 67.3, 30, 'erg', 'barchan', 420, 25, 255, 0.75),
    E('Hellespontus', -45.0, 40.0, 70, 'erg', 'transverse', 800, 60, 100), E('Proctor', -47.6, 30.5, 55, 'erg', 'linear', 900, 45, 60), E('Kaiser', -46.7, 20.0, 60, 'erg', 'barchan', 600, 35, 250, 0.6), E('Herschel', -15.2, 130.3, 40, 'erg', 'barchan', 450, 22, 195, 0.6),
    E('Medusae Fossae', 1.0, 197, 240, 'yardang', 0, 200, 55, 260, 0.85), E('Aeolis Mensae', -4.5, 141, 80, 'yardang', 0, 140, 40, 320, 0.8), E('Amazonis', 14.0, 202, 160, 'yardang', 0, 110, 20, 250, 0.7),
    E('Deuteronilus Mensae', 43.0, 25, 170, 'mesa', 0, 3200, 420, 90, 0.55), E('Protonilus Mensae', 43.0, 48, 160, 'mesa', 0, 2800, 380, 90, 0.5), E('Nilosyrtis', 34.0, 69, 110, 'mesa', 0, 2200, 300, 70, 0.5), E('Cydonia', 40.0, 350.5, 100, 'mesa', 0, 2600, 320, 80, 0.4),
    E('Mawrth', 24.0, 341, 60, 'mesa', 0, 1100, 130, 80, 0.45), E('Arabia scarp', 33.0, 12.0, 120, 'scarp', 0, 3000, 600, 200), E('Mars badlands', 22.0, 342, 45, 'badlands', 0, 512, 45, 80),
    E('Meridiani', -2.0, 354, 120, 'pavement', 0, 1000, 0, 90), E('Utopia', 45.0, 112, 200, 'pavement', 0, 1000, 0, 100), E('Sirenum playa', -37.5, 188, 40, 'playa', 0, 1000, 0, 90),
  ],
  titan: [
    E('Belet', -5.0, 255, 260, 'erg', 'linear', 2600, 110, 90), E('Shangri-La', -6.0, 165, 280, 'erg', 'linear', 2800, 100, 90), E('Senkyo', 0.0, 340, 200, 'erg', 'linear', 2600, 90, 90), E('Fensal', 8.0, 30, 170, 'erg', 'linear', 2400, 80, 80), E('Aztlan', -10.0, 20, 150, 'erg', 'linear', 2800, 95, 100),
  ],
};
const KNOB_OF = { 1: 'dunes', 2: 'mesas', 3: 'escarpments', 4: 'yardangs', 5: 'badlands', 6: 'playas', 7: 'pavement' };

/** Sol's authored regions of a body. */
function solRegions(body, list, kn, drama) {
  const k = Math.sqrt(drama); // (Sol's other worlds: the drama only in the detail's heights)
  return list.map((g, i) => {
    const n = dirAtBody(body, g.la * D, g.lo * D), weight = kn[KNOB_OF[g.kind]];
    return { name: g.name, kind: g.kind, sub: g.sub, n, d: windDir(body, n, (kn.windAz ?? g.az) * D), rM: g.r * 1000 * (weight > 0 ? 1 : 0), lam: g.lam, h: g.h * k * (g.kind === 1 ? kn.sand : 1), a: g.a, seed: 1009 * (i + 1) + 17 };
  }).filter((g) => g.rM > 0);
}

/** What a generated world has: how likely each kind is, by the sort of dry world it is. */
function mixOf(sort) {
  if (sort === 'methane') return { dunes: 0.55, yardangs: 0.25, playas: 0.12, mesas: 0.04, pavement: 0.04 };
  if (sort === 'arid') return { dunes: 0.3, mesas: 0.18, yardangs: 0.18, escarpments: 0.14, playas: 0.07, badlands: 0.06, pavement: 0.07 };
  return { dunes: 0.3, mesas: 0.2, escarpments: 0.16, badlands: 0.12, playas: 0.08, yardangs: 0.08, pavement: 0.06 };
}
const KIND_OF_KNOB = { dunes: 1, mesas: 2, escarpments: 3, yardangs: 4, badlands: 5, playas: 6, pavement: 7 };

/** A region of a kind at n for a generated world. r(k) 0..1: its own numbers. */
function make(body, n, kind, r, G, kn, sort) {
  const drama = G.drama, lat = latOfBody(body, n), bands = windAzAt(body, n);
  const az = kn.windAz != null ? kn.windAz * D : bands === null ? r(1) * Math.PI * 2 : bands + (r(1) - 0.5) * 0.6;
  const g = { kind, sub: 0, n, d: windDir(body, n, az), rM: 0, lam: 1000, h: 0, a: 0.5, seed: 1 + Math.floor(r(2) * 999999) };
  if (kind === 1) {
    // (the dune families by wind regime and sand: still or turning winds make stars; where the wind changes with the season, linear; little sand, barchans; much, transverse)
    const supply = r(3), turning = bands === null || (Math.abs(lat) > 0.42 && Math.abs(lat) < 0.6);
    g.sub = sort === 'methane' ? DUNE.linear : turning ? (supply < 0.45 ? DUNE.star : DUNE.linear) : supply < 0.34 ? DUNE.barchan : supply < 0.68 ? DUNE.transverse : DUNE.linear;
    if (g.sub === DUNE.barchan) { g.lam = 220 + 320 * r(4); g.h = g.lam * 0.045; g.a = 0.45 + 0.35 * r(5); g.rM = (12 + 25 * r(6)) * 1000; }
    else if (g.sub === DUNE.transverse) { g.lam = 350 + 550 * r(4); g.h = g.lam * 0.085; g.rM = (30 + 90 * r(6)) * 1000; }
    else if (g.sub === DUNE.linear) { g.lam = 900 + 1600 * r(4); g.h = 40 + 90 * r(5); g.rM = (40 + 120 * r(6)) * 1000; }
    else { g.h = 90 + 110 * r(5); g.lam = g.h * (6.5 + 2 * r(4)); g.a = 0.85; g.rM = (20 + 50 * r(6)) * 1000; }
    g.h *= kn.sand;
  } else if (kind === 2) { g.lam = 900 + 2400 * r(4); g.h = (90 + 230 * r(5)) * Math.sqrt(drama); g.a = 0.3 + 0.35 * r(3); g.rM = (18 + 50 * r(6)) * 1000; }
  else if (kind === 3) { g.lam = 1400 + 1400 * r(4); g.h = (120 + 320 * r(5)) * drama ** 0.7; g.rM = (20 + 40 * r(6)) * 1000; }
  else if (kind === 4) { g.lam = 80 + 140 * r(4); g.h = Math.min(g.lam * 0.35, (14 + 36 * r(5)) * Math.sqrt(drama)); g.a = 0.6 + 0.3 * r(3); g.rM = (14 + 45 * r(6)) * 1000; }
  else if (kind === 5) { g.lam = r(4) < 0.5 ? 256 : 512; g.h = (30 + 45 * r(5)) * Math.sqrt(drama) * (g.lam === 256 ? 0.7 : 1); g.rM = (10 + 25 * r(6)) * 1000; }
  else if (kind === 6) { g.rM = (4 + 16 * r(6)) * 1000; }
  else g.rM = (30 + 100 * r(6)) * 1000;
  g.rM = Math.min(g.rM, body.R * 1000 * 0.12);
  return g;
}

/**
 * How dry a place is, 0..1 (a world with water): the subtropical dry belts, higher ground up the wind (a rain shadow), far from the sea up the wind; less under the equator's rain and in the cold.
 * at(n): { u (the broad ground, units of the relief), land }.
 */
export function aridity(body, n, at) {
  const lat = latOfBody(body, n), az = windAzAt(body, n), here = at(n);
  if (!here.land || Math.abs(lat) > 1.05) return 0;
  const belt = Math.exp(-(((Math.abs(lat) - 0.43) / 0.17) ** 2)), wet = Math.exp(-((lat / 0.2) ** 2));
  let shadow = 0, inland = 0;
  const d = windDir(body, n, az ?? Math.PI / 2);
  for (const km of [200, 500, 1000]) {
    const p = at(norm([0, 1, 2].map((k) => n[k] - (d[k] * km) / body.R)));
    shadow = Math.max(shadow, p.land ? clamp01((p.u - here.u - 0.04) * 3.5) : 0);
    inland += p.land ? 1 / 3 : 0;
  }
  return clamp01(0.75 * belt + 0.55 * shadow + 0.45 * inland - 0.35 * wet - 0.12);
}

/** The most (m) the ranges may stand anywhere sampled in a generated world's region: sand fills plains and basins and lies over small ground, never over a mountain range. */
export const CALM_M = 450;
/** Whether a region lies clear of the ranges: its middle and two rings of eight. */
function calm(g, Rm, reliefAt) {
  if (reliefAt(g.n) > CALM_M) return false;
  const s = [g.n[1] * g.d[2] - g.n[2] * g.d[1], g.n[2] * g.d[0] - g.n[0] * g.d[2], g.n[0] * g.d[1] - g.n[1] * g.d[0]];
  for (const q of [0.45, 0.9]) for (let k = 0; k < 8; k++) {
    const a = (k + q) * 0.785398, x = (Math.cos(a) * q * g.rM) / Rm, y = (Math.sin(a) * q * g.rM) / Rm;
    if (reliefAt(norm([0, 1, 2].map((i) => g.n[i] + g.d[i] * x + s[i] * y))) > CALM_M) return false;
  }
  return true;
}

/**
 * A world's dry regions (at most MAX_DRY). G: geology.js's record; at(n): { u, land } of its broad ground (no rivers: the list must not depend on what is loaded); levelAt(n): the ground's height
 * there (m) with no dry land on it (a playa lies flat at it); reliefAt(n): how high the ranges stand there (m). sort: null (none), 'water' (by climate), 'arid' (a dry world, everywhere), 'methane', or 'sol'.
 * arid(n): how dry (0..1) a world with water is, where a climate has it (terrain version 4's planet generator: planet-climate.js); else aridity() below.
 */
export function dryRegions(body, G, sort, at, levelAt, reliefAt, sol = null, arid = null) {
  const kn = dryKnobs(body);
  if (!sort || kn.dry === false) return [];
  let out = [];
  if (kn.fields) out = fieldRegions(body, G, kn, { dirAt: dirAtBody, eastNorth, windAz: windAzAt, calm: (g) => calm(g, body.R * 1000, reliefAt) }); // (a hand-made world's record lists its own: world-fields.js)
  else if (sort === 'sol') out = sol ? solRegions(body, sol, kn, G.drama) : [];
  else {
    const seed = G.s128[1] % 1000000, rnd = (i, k) => hash(i, k, seed), mixK = mixOf(sort);
    const weights = Object.entries(mixK).map(([name, w]) => [KIND_OF_KNOB[name], w * kn[name]]), total = weights.reduce((s, [, w]) => s + w, 0);
    if (!(total > 0)) return [];
    const N = 1400, want = Math.min(MAX_DRY, Math.round((sort === 'water' ? 70 : 96) * Math.min(1, (body.R / 6371) ** 2 * 1.6 + 0.2)));
    const cand = [];
    for (let i = 0; i < N; i++) {
      const z = 1 - (2 * (i + rnd(i, 1))) / N, a = i * 2.399963229728653 + 6.2831853 * rnd(0, 2), rr = Math.sqrt(Math.max(0, 1 - z * z));
      cand.push({ i, n: [rr * Math.cos(a), rr * Math.sin(a), z], o: rnd(i, 3) });
    }
    cand.sort((p, q) => p.o - q.o);
    for (const c of cand) {
      if (out.length >= want) break;
      if (sort === 'water') { if (arid ? !at(c.n).land || arid(c.n) < 0.6 + 0.15 * rnd(c.i, 4) : aridity(body, c.n, at) < 0.6 + 0.15 * rnd(c.i, 4)) continue; } else if (!at(c.n).land) continue;
      let u = rnd(c.i, 5) * total, kind = weights[weights.length - 1][0];
      for (const [k, w] of weights) { if ((u -= w) < 0) { kind = k; break; } }
      const g = make(body, c.n, kind, (k) => rnd(c.i, 10 + k), G, kn, sort);
      if (!calm(g, body.R * 1000, reliefAt)) continue;
      if (out.some((o) => Math.hypot(o.n[0] - g.n[0], o.n[1] - g.n[1], o.n[2] - g.n[2]) * body.R * 1000 < 0.85 * (o.rM + g.rM))) continue;
      out.push(g);
    }
  }
  out = out.slice(0, MAX_DRY);
  for (const g of out) if (g.kind === 6) g.h = Math.fround(levelAt(g.n) - 1.5);
  if (arid) for (const g of out) if (g.kind === DRY_KIND.erg && g.sub === DUNE.transverse) g.vary = 1; // (terrain version 4: a transverse field's spacing wanders and its crests break, drylands.js transverse)
  return out;
}
