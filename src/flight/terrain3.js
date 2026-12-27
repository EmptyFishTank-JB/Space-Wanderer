// Terrain version 3's ground (docs/terrain/landforms-plan.md, contract.md): the world's broad shape (plates, or the dry worlds' own), the landforms (landforms.js), the dry land, the craters and volcanoes (impacts.js), the sea, and the
// settlements' flats. heightSmooth3() is the function; felt3() is what is stood on: THE FINEST DRAWN TRIANGLES (the unified terrain's own lattice and diagonal), so the wheels, the gear and the boots
// meet the picture even on a cliff. relief() (world3d.js) is felt3() on version 3. Versions 1 and 2 never come here.
import { fbm3 } from '../render/gfx.js';
import { terrainBase3, broadDry } from './terrain.js';
import { wetAt, wetShare, terrainOf, tdir, SEA_H } from './world3d.js';
import { faceDir, dirToFace, maxLevel, edgeM, PATCH_CELLS } from './cubesphere.js';
import { geologyOf, isSol } from './geology.js';
import { landforms } from './landforms.js';
import { dryLand, dryDamp, packRegions, MAX_DRY } from './drylands.js';
import { dryRegions, SOL_DRY } from './dry-regions.js';
import { impactsAt, impactMask, applyImpacts, youngMask, YOUNG, IMP } from './impacts.js';
import { impactSites } from './impact-sites.js';
import { addBound } from './geology.js';
import { makeRivers, riversAt, applyRivers } from './rivers.js';
import { riverKnobs, canyonSites } from './river-sites.js';
import { planetOn } from './planet-gen.js';
import { climateOf, climateHere } from './planet-climate.js';

/** Whether version 3 has a ground of its own for a body (solid, with a relief, not a water world's sea). */
export const hasV3 = (body) => !!body && body.relief > 0 && body.type !== 'water_world' && !!body.basis;
/** The finest vertex spacing (m) of a world's surface (the grid under the wheels). */
export const finestSpacingM = (body) => edgeM(body.R * 1000, maxLevel(body.R * 1000)) / PATCH_CELLS;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The ground distance (km) between two unit directions, by the chord (as the card's float32 can). */
const groundKm = (a, b, R) => 2 * Math.asin(Math.min(1, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 0.5)) * R;

/** A dry world's broad shape (no plates): [height in units of the relief, roughness]. world3d.js rawRelief's large terms. */
export function dryBase3(seed, x, y, z) {
  const spine = (1 - Math.abs(fbm3(x * 9 + 3, y * 9, z * 9 - 2, seed + 13, 3) * 2 - 1)) ** 4;
  const big = fbm3(x * 3 + 11, y * 3 + 7, z * 3, seed, 4) - 0.5, mid = fbm3(x * 40, y * 40, z * 40, seed + 5, 3) - 0.5;
  return [big * 1.4 + mid * 0.3 + spine * 0.35, clamp(0.5 + 1.6 * mid + 0.4 * spine, 0.3, 1)];
}

/** How much of a range's height there is room for on ground already u (units of the relief) high: the tallest country takes smaller ranges. */
export const roomOf = (u) => 1 - 0.55 * smooth(0.25, 0.85, u);
/**
 * How far the landforms are let at n: kc (the coast: 0 at the sea), kf (the settlements: 0 on and right round their ground), then the two numbers landforms() takes. flats: every settlement's flat
 * on the world (their places and radii only are read).
 */
export function fades(n, R, flats, kc, river) {
  let kf = 1;
  for (const fl of flats || []) { const d = groundKm(n, fl.n, R); if (d < fl.r * 2.2 + 10) kf = Math.min(kf, smooth(fl.r * 2.2 + 2, fl.r * 2.2 + 10, d)); }
  return { kDry: kc * kf, fadeK: kc * kf * (1 - smooth(0.02, 0.25, river)), detailK: kc * (0.3 + 0.7 * kf) * (1 - 0.6 * smooth(0.05, 0.4, river)) };
}
/** The settlements' leveled ground on version 3: flat within its radius, a wide apron out. heights in km. */
export function applyFlats3(h, n, R, flats) {
  for (const fl of flats || []) {
    const d = groundKm(n, fl.n, R), out = fl.r * 2.2 + 2;
    if (d < out) { const k = clamp((out - d) / (out - fl.r), 0, 1); h += (fl.h - h) * k * k * (3 - 2 * k); }
  }
  return h;
}

/**
 * What sort of dry land a world has (stage 3), or null: 'sol' (the authored places), 'water' (by climate), 'arid' (a dry world with air: everywhere), 'methane'. Airless worlds have no wind; a
 * crushing air (Venus) and the ice worlds wait for stage 4, unless the world's record asks (body.b.landforms.dry: true).
 */
export function drySort(body) {
  if (typeof location !== 'undefined' && /[?&]drylands=0\b/.test(location.search || '')) return null; // (?drylands=0: stage 2's ground, for comparing)
  const b = body.b || {}, air = b.atmosphere || body.atmosphere, type = b.type || body.type, G = geologyOf(body);
  if (G.airless || type === 'water_world' || (b.landforms && b.landforms.dry === false)) return null;
  if (isSol(body)) return SOL_DRY[b.id] ? 'sol' : null;
  if (type === 'earth_like') return 'water';
  if (G.liquid === 'methane') return 'methane';
  if (b.landforms && b.landforms.dry) return 'arid';
  if (air === 'crushing' || type === 'icy' || type === 'ammonia') return null;
  return 'arid';
}

const LAND = [0, 0];
/** The broad ground for the placing of regions: { u (units of the relief), land, mount, rough }. */
function broadAt(body, n) {
  const P = terrainOf(body), G = geologyOf(body);
  if (P) {
    const { h: u, mount } = broadDry(P, tdir(body, n));
    return { u, land: !body.seas || u > 0.01, mount, rough: 0.5 };
  }
  const [u, rough] = dryBase3(G.seed, n[0], n[1], n[2]);
  return { u, rough, mount: 0, land: !body.seas || wetShare(body, n) < 0.4 };
}
/** How high (m) the ranges and scarps stand over the broad ground at n: what a generated world's region is placed clear of (sand lies in basins and plains, and flattens what is under it). */
function reliefAt(body, n) {
  const G = geologyOf(body), B = broadAt(body, n), Rm = body.R * 1000;
  return landforms(G, n[0] * Rm, n[1] * Rm, n[2] * Rm, 500, B.mount, B.rough, 1, 0, roomOf(B.u))[0];
}
/** The ground's height (m) at n with no dry land on it and no rivers, on a 200 m grid: what a playa lies flat at. */
function levelAt(body, n) {
  const G = geologyOf(body), B = broadAt(body, n), Rm = body.R * 1000;
  const f = fades(n, body.R, null, 1, 0);
  const L = landforms(G, n[0] * Rm, n[1] * Rm, n[2] * Rm, 200, 0, B.rough, f.fadeK * 0.3, f.detailK * 0.3, roomOf(B.u));
  const hb = body.relief * B.u * 1000 + L[0], list = impactsAt(impactsOf(body), n, 200, false, []);
  return hb + (list.length ? applyImpacts(list, n[0] * Rm, n[1] * Rm, n[2] * Rm, Rm, 200, hb, hb).h0 : 0);
}
/** The planet generator's climate of a world on terrain version 4 (planet-climate.js), made once a world; null elsewhere (versions 1 to 3, an authored world, a world with no seas). */
export const climateFor = (body) => (planetOn(body) ? climateOf(terrainOf(body), body.b) : null);
/**
 * The planet generator's climate and biome at a body-fixed direction for ground hKm over the sea (default: the broad ground's): { T (deg C at the ground), tSea, rain (mm a year), ai (the aridity
 * index), arid (0..1), runoff (the rivers' share against a temperate world's), biome (planet-climate.js BIOMES), ocean (km to the sea) }; null where the world has no such climate.
 */
export function planetFlags(body, n, hKm) {
  const C = climateFor(body);
  if (!C) return null;
  return climateHere(C, tdir(body, n), hKm ?? Math.max(0, broadAt(body, n).u) * body.relief);
}
/** A world's dry regions, made once (the tables both twins read): { list, count, data (drylands.js packRegions) }. */
export function dryOf(body) {
  if (body._dry) return body._dry;
  const sort = drySort(body), C = sort === 'water' ? climateFor(body) : null; // (version 4: the deserts lie where the planet generator's climate is dry)
  const arid = C ? (n) => climateHere(C, tdir(body, n), Math.max(0, broadAt(body, n).u) * body.relief).arid : null;
  const list = sort ? dryRegions(body, geologyOf(body), sort, (n) => broadAt(body, n), (n) => levelAt(body, n), (n) => reliefAt(body, n), sort === 'sol' ? SOL_DRY[body.b.id] : null, arid) : [];
  return (body._dry = { sort, list, count: Math.min(MAX_DRY, list.length), data: packRegions(list, body.R * 1000) });
}
const DRY = { own: 0, par: 0, pw: 0, pl: 0, flags: [0, 0, 0, 0] };
/** The dry land's marks at a body-fixed direction, for the tools and for a world's own looks: { sand, playa, strata, arid } (0..1) and the height it adds (m). */
export function dryFlags(body, n, sM = finestSpacingM(body)) {
  const regs = dryOf(body), Rm = body.R * 1000;
  dryLand(regs, geologyOf(body), n[0] * Rm, n[1] * Rm, n[2] * Rm, sM, 1, DRY);
  return { sand: DRY.flags[0], playa: DRY.flags[1], strata: DRY.flags[2], arid: DRY.flags[3], addM: DRY.own };
}
/**
 * A world's craters, volcanoes and maria (stage 4: impact-sites.js places them, impacts.js shapes them), made once: { Rm, feats, cells, kn }. The maria's levels are worked out here: each floods
 * its basin to about two thirds of the way up what it covers, older features in, younger out.
 */
export function impactsOf(body) {
  if (body._imp) return body._imp;
  const G = geologyOf(body), P = terrainOf(body), [e1, e2, ax] = body.basis;
  const hot = P && P.hot ? P.hot.map((h) => [0, 1, 2].map((k) => e1[k] * h.c[0] + ax[k] * h.c[1] + e2[k] * h.c[2])) : [];
  const imp = (body._imp = impactSites(body, G, (n) => broadAt(body, n), hot, finestSpacingM(body), !!P));
  if (typeof location !== 'undefined' && /[?&]impacts=0\b/.test(location.search || '')) { imp.feats = []; imp.cells.p = 0; imp.flat = 0; return imp; } // (?impacts=0: stage 3's ground, for comparing)
  const done = [];
  for (const F of imp.feats.filter((q) => q.kind === IMP.mare).sort((a, b) => a.ord - b.ord)) {
    let L = mareLevel(body, F);
    // (a younger mare that overlaps an older one floods no higher than a little over it: lava does not stand up over a neighbor's plain)
    for (const M of done) if (Math.hypot(F.n[0] - M.n[0], F.n[1] - M.n[1], F.n[2] - M.n[2]) * imp.Rm < 0.9 * (Math.max(F.R, F.p[1]) + Math.max(M.R, M.p[1]))) L = Math.min(L, M.p[0] + 150);
    F.p[0] = Math.fround(L);
    done.push(F);
  }
  return imp;
}
addBound((body) => (hasV3(body) ? impactBoundKm(body) : 0));
/** How much higher than its ground a world's volcanoes stand, and deeper its basins (km): for the bounds. */
function impactBoundKm(body) {
  let up = 0;
  for (const F of impactsOf(body).feats) {
    if (F.kind === IMP.shield) up = Math.max(up, F.p[0] + F.p[3]);
    else if (F.kind === IMP.strato || F.kind === IMP.rise) up = Math.max(up, F.p[0]);
    else if (F.kind === IMP.crater) up = Math.max(up, F.p[0] + F.p[1]);
  }
  return up / 1000;
}
/** The level (m) a mare floods to: what lies under it (older features in, this one's damping of the ranges too), its 85th percentile and 30 m: a few highs stand out of it. */
function mareLevel(body, F) {
  const hs = [], Rm = body.R * 1000;
  for (let i = 0; i < 48; i++) {
    const a = i * 2.399963, q = 0.78 * Math.sqrt((i + 0.5) / 48), x = Math.cos(a) * q * F.R, y = Math.sin(a) * q * F.p[1], e2 = [F.n[1] * F.e1[2] - F.n[2] * F.e1[1], F.n[2] * F.e1[0] - F.n[0] * F.e1[2], F.n[0] * F.e1[1] - F.n[1] * F.e1[0]];
    const m = [0, 1, 2].map((k) => F.n[k] * Rm + F.e1[k] * x + e2[k] * y), l = Math.hypot(...m);
    hs.push(height3(body, m.map((v) => v / l), 1000, body.flats, [0, 0], { ordMax: F.ord, maskWith: F, noDry: true, noRiv: true })[0] * 1000);
  }
  hs.sort((a, b) => a - b);
  return hs[Math.floor(0.85 * (hs.length - 1))] + 30;
}
const LIST = [], MLIST = [], LAND1 = [0, 0];
/** The impacts' marks at a body-fixed direction (for the tools and a world's looks): { bright, dark } (0..1, the card's), the height they add there (m), and the features there. */
export function impactFlags(body, n, sM = finestSpacingM(body)) {
  const imp = impactsOf(body), Rm = body.R * 1000, list = impactsAt(imp, n, sM, true, []);
  const hb = heightSmooth3(body, n, sM, body.flats, [0, 0], true);
  const A = applyImpacts(list, n[0] * Rm, n[1] * Rm, n[2] * Rm, Rm, sM, HB[0], HB[1], true, {});
  return { bright: A.br, dark: A.dk, addM: A.h0, list, hb };
}
const HB = [0, 0];
let WET = false;
/** The ground with no rivers (m) at n on a grid of spacing sM, whether it is sea, how arid: what a world's river network is laid on (rivers.js). */
function groundNoRiv(body, n, sM) {
  const P = terrainOf(body), k = P ? P.rivK : undefined;
  if (P && P.riv) P.rivK = 1; // (the drainage's carving whole: the network does not depend on how far it has faded in)
  WET = false;
  const h = height3(body, n, sM, null, [0, 0], { noRiv: true })[0] * 1000, wet = WET;
  if (P) P.rivK = k;
  const C = wet ? null : climateFor(body), arid = wet ? 0 : dryFlags(body, n, sM).arid;
  if (!C) return { h, wet, arid };
  const q = climateHere(C, tdir(body, n), Math.max(0, h) / 1000); // (version 4: the flow is the rain's, less what the warmth evaporates (planet-climate.js runoffOf); a desert's streams are dry beds)
  return { h, wet, arid: Math.max(arid, q.arid), rain: q.runoff };
}
/**
 * A world's rivers and canyons (stage 5: river-sites.js chooses, rivers.js routes and shapes), made once, or null (none; or a living plate world's drainage not in yet: asked again later). ?rivers=0:
 * stage 4's ground, for comparing.
 */
export function riversOf(body) {
  if (body._riv !== undefined) return body._riv;
  if (typeof location !== 'undefined' && /[?&]rivers=0\b/.test(location.search || '')) return (body._riv = null);
  const G = geologyOf(body), kn = riverKnobs(body, G), P = terrainOf(body);
  if (!kn.kind || !(kn.rivers > 0 || kn.canyons > 0)) return (body._riv = null);
  if (P && P.living && P.riv === null) return null; // (the drainage is being made in slices: no rivers until it lands)
  if (P && P.living && P.riv === undefined) terrainBase3(P, [1, 0, 0]);
  const ground = (n, sM) => groundNoRiv(body, n, sM);
  const canyons = canyonSites(body, G, kn, ground, impactsOf(body).feats);
  const rv = makeRivers({ Rm: body.R * 1000, seed: G.s128[0] % 1000003, kind: kn.kind, dens: kn.rivers, sea: !!body.seas, ground, canyons, fanK: kn.fans, deltaK: kn.deltas, canyonK: kn.canyons, shape: planetOn(body) ? 2 : 1 }); // (terrain version 4's valley walls: rivers.js capOf)
  rv.kn = kn;
  if (!(kn.rivers > 0)) rv.levels.length = 0;
  return (body._riv = rv);
}
addBound((body) => (hasV3(body) && isSol(body) && body.b && body.b.id === 'mars' ? 4 : 0)); // (Valles Marineris: 8 km under its rims)
const RLIST = [];
/** The rivers' marks at a body-fixed direction (for the tools and a world's looks): { wet, dry } (0..1, the card's), the height they take away there (m), and the records there. */
export function riverFlags(body, n, sM = finestSpacingM(body)) {
  const rv = riversOf(body), list = riversAt(rv, n, sM, []);
  WET = false;
  const before = height3(body, n, sM, body.flats, [0, 0], { noRiv: true })[0] * 1000;
  if (WET || !list.length) return { wet: 0, dry: 0, cutM: 0, list };
  const Rm = body.R * 1000, il = impactsAt(impactsOf(body), n, sM, false, []), yg = il.length && youngMask(il, n[0] * Rm, n[1] * Rm, n[2] * Rm, Rm) ? YOUNG : null, A = applyRivers(list, n[0] * Rm, n[1] * Rm, n[2] * Rm, n[0], n[1], n[2], sM, before, before, true, {}, yg);
  return { wet: A.wet, dry: A.dry, cutM: before - A.h0, list };
}
/**
 * Version 3's height (km over the world's radius) at a body-fixed unit direction n, at vertex spacing sM (m): [own, the parent grid's (2 sM)]. flats: the settlements' flats to level (default the
 * body's). Pure in the world's own data.
 */
export function heightSmooth3(body, n, sM = finestSpacingM(body), flats = body.flats, out = [0, 0], keepBase = false) { return height3(body, n, sM, flats, out, null, keepBase); }
/** heightSmooth3 without the rivers (stage 5): the ground they are cut in (km). For what wants a world's broad heights at many fresh places at once (flora-place.js landHeights): no river network is made. */
export function heightNoRivers3(body, n, sM = finestSpacingM(body), flats = body.flats) { return height3(body, n, sM, flats, [0, 0], { noRiv: true })[0]; }
/** heightSmooth3, with (opt) only the features older than ordMax, maskWith's damping besides, no dry land: what a mare's level is worked from. */
function height3(body, n, sM, flats, out, opt, keepBase = false) {
  const G = geologyOf(body), R = body.relief, P = terrainOf(body);
  let u, rough, mount = 0, river = 0, kc = 1, wet = false, B = null;
  if (P) {
    B = terrainBase3(P, tdir(body, n));
    u = B.h; rough = B.rough; mount = B.mount; river = B.river;
    // (a plate world's sea is where the broad ground is under 0, as wetAt says: asked of it only while the rivers are still fading in)
    if (body.seas) { wet = P.rivK !== undefined && P.rivK < 1 ? wetAt(body, n, 3) : u < 0; kc = smooth(0, 0.06, P.pg ? B.hc : u); } // (version 4: the coast's fade from the ground without the ranges' fine ridges, terrain.js shape's hc)
  } else wet = body.seas && wetAt(body, n, 3);
  if (wet) { out[0] = out[1] = applyFlats3(SEA_H, n, body.R, flats); HB[0] = HB[1] = SEA_H * 1000; WET = true; return out; }
  if (!P) {
    [u, rough] = dryBase3(G.seed, n[0], n[1], n[2]);
    if (body.seas) kc = smooth(0.02, 0.45, 0.5 - wetShare(body, n));
  }
  const base = R * u, f = fades(n, body.R, body.flats, kc, river), Rm = body.R * 1000, px = n[0] * Rm, py = n[1] * Rm, pz = n[2] * Rm;
  // (stage 4: the craters, volcanoes and maria here, oldest first; their insides take the ranges away)
  let list = impactsAt(impactsOf(body), n, sM, false, LIST);
  if (opt && opt.ordMax !== undefined) list = list.filter((F) => F.ord < opt.ordMax);
  let m0 = 0, m1 = 0;
  const ml = opt && opt.maskWith ? ((MLIST.length = 0), MLIST.push(...list, opt.maskWith), MLIST) : list;
  if (ml.length) { m0 = impactMask(ml, px, py, pz, Rm, sM); m1 = impactMask(ml, px, py, pz, Rm, 2 * sM); }
  const fl = impactsOf(body).flat || 0; m0 = Math.max(m0, fl); m1 = Math.max(m1, fl);
  const regs = opt && opt.noDry ? { count: 0 } : dryOf(body), damp = regs.count ? dryDamp(regs, G, px, py, pz) * f.kDry : 0; // (stage 3: sand fills the lows and lies flat; the ranges and the rolling detail give way to it)
  landforms(G, px, py, pz, sM, mount, rough, f.fadeK * (1 - damp), f.detailK * (1 - 0.85 * damp) * (1 - 0.5 * m0), roomOf(u), LAND, m0);
  if (m1 !== m0) LAND[1] = landforms(G, px, py, pz, sM, mount, rough, f.fadeK * (1 - damp), f.detailK * (1 - 0.85 * damp) * (1 - 0.5 * m1), roomOf(u), LAND1, m1)[1]; // (the parent grid's band carries fewer features)
  if (regs.count) dryLand(regs, G, px, py, pz, sM, f.kDry, DRY); else { DRY.own = DRY.par = DRY.pw = 0; }
  const hb0 = base * 1000 + LAND[0] + DRY.own, hb1 = base * 1000 + LAND[1] + DRY.par;
  HB[0] = hb0; HB[1] = hb1;
  if (keepBase) return out;
  const A = list.length ? applyImpacts(list, px, py, pz, Rm, sM, hb0, hb1) : null;
  let q0 = hb0 + (A ? A.h0 * kc : 0), q1 = hb1 + (A ? A.h1 * kc : 0);
  q0 += (DRY.pl - q0) * DRY.pw; q1 += (DRY.pl - q1) * DRY.pw; // (a playa lies flat)
  // (stage 5: the rivers' valleys, canyons, fans and deltas, over everything before)
  const young = list.length && !(opt && opt.noRiv) && youngMask(list, px, py, pz, Rm) ? { k: YOUNG.k.slice(), r: YOUNG.r.slice(), n: YOUNG.n } : null; // (before the network is asked: making its nodes reuses the impacts' list)
  const pw = DRY.pw, rv = opt && opt.noRiv ? null : riversOf(body), rl = rv ? riversAt(rv, n, sM, RLIST) : null;
  if (rl && rl.length) { const R = applyRivers(rl, px, py, pz, n[0], n[1], n[2], sM, q0, q1, false, undefined, young); q0 += (R.h0 - q0) * (1 - pw); q1 += (R.h1 - q1) * (1 - pw); } // (a playa stays level: the rivers end at its edge)
  for (let k = 0; k < 2; k++) {
    let h = (k ? q1 : q0) / 1000;
    if (body.seas) h = Math.max(h, SEA_H + 0.004);
    out[k] = applyFlats3(h, n, body.R, flats);
  }
  return out;
}

const MAX_HEIGHTS = 300000;
const TMP = [0, 0], D = [0, 0, 0];
/** The finest grid's vertex heights, kept (cleared when the drainage fades in or the flats change). */
function vertexStore(body, flats) {
  const P = terrainOf(body), key = `${body.seed}:${body.relief}:${body.terrainVersion}:${P ? `${P.riv ? 1 : 0}:${P.rivK ?? 1}` : ''}:${(body.flats || []).length}:${flats === body.flats ? 'a' : (flats || []).length}`;
  let s = body._v3 && body._v3.get(flats || 0);
  if (!s || s.key !== key) { (body._v3 ??= new Map()).set(flats || 0, (s = { key, map: new Map() })); if (body._v3.size > 4) body._v3 = new Map([[flats || 0, s]]); }
  return s.map;
}

/**
 * The ground as it is drawn nearest (km over the radius): the triangle of the finest grid that n falls in, its three corners' heights, flat between (the mesh's own diagonal, gpu-terrain-glsl.js
 * TERRAIN_VS: from (0, 0) to (1, 1)). No morph near the eye: nothing there is coarser.
 */
export function felt3(body, n, flats = body.flats) {
  const Rm = body.R * 1000, L = maxLevel(Rm), K = PATCH_CELLS * 2 ** L, sM = edgeM(Rm, L) / PATCH_CELLS;
  const { f, u, v } = dirToFace(n), a = ((u + 1) / 2) * K, b = ((v + 1) / 2) * K, i = clamp(Math.floor(a), 0, K - 1), j = clamp(Math.floor(b), 0, K - 1), fa = a - i, fb = b - j;
  const map = vertexStore(body, flats);
  const at = (x, y) => {
    const key = (f * (K + 1) + x) * (K + 1) + y;
    let h = map.get(key);
    if (h === undefined) {
      faceDir(f, -1 + (2 * x) / K, -1 + (2 * y) / K, D);
      h = heightSmooth3(body, D, sM, flats, TMP)[0];
      if (map.size >= MAX_HEIGHTS) map.clear();
      map.set(key, h);
    }
    return h;
  };
  const h00 = at(i, j), h11 = at(i + 1, j + 1);
  return fa >= fb ? h00 + fa * (at(i + 1, j) - h00) + fb * (h11 - at(i + 1, j)) : h00 + fb * (at(i, j + 1) - h00) + fa * (h11 - at(i, j + 1));
}
