// Where liquid lies on the hand-made cold worlds (docs/worlds/kelvaris-nyxar-plan.md W4), and what the flight stands on there. Pure: no DOM.
//   NYXAR: methane and ethane lakes and a small sea round its north pole. Each is a disc with a wandering coast (a sum of sines), flat liquid at the world's radius, its waves a few long, slow trains
//   (0.2 to 0.4 m significant height; some lakes are mirror calm).
//   KELVARIS: fields of sea ice (flat, a meter over the water), each crossed by leads: tidal cracks of open water, some stretches frozen over again, a few wider openings. Within THIN_M of any of them the
//   ice is thin: the Beetle and a ship's gear are refused (breaking through is not built: docs/TODO.md).
// The card draws the same shapes and the same trains (gpu-lakes.js), so what you see is what you touch. Not the sea machinery (body.seas stays false: no other world's picture or physics changes).
// Ground: flat liquid needs ground at or over its level round it, so within a few tens of kilometers of a lake or field the ground is eased to that (lakeGround); farther off it is as it was.
// On terrain version 3 (?terrain=unified&terrainv=3) the card works its own ground out and knows none of this: no liquid there.
import { hash } from '../render/gfx.js';
import { windSea, makeTrains } from './sea.js';
import { liquidOf } from './liquid.js';
import { versionOf } from './terrain-version.js';

const TAU = Math.PI * 2;
/** The sea ice's top over the water (m), the thin margin round a lead (m), a lead field's ocean depth (m). */
export const FREEBOARD_M = 1.2, THIN_M = 25, LEAD_DEEP_M = 200;
/** Nyxar's lake winds (m/s): a lake is calm (no waves at all) or has a wind in this band. Weather may later set them. */
export const LAKE_WIND = [1.4, 1.7];
const CALM_SHARE = 0.2;

export const isLakeWorld = (body) => !!(body && body.b && body.b.liquid && typeof body.b.liquid === 'object' && (body.b.authored === 'kelvaris' || body.b.authored === 'nyxar') && versionOf(body) < 3);

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const deanM = (d) => 0.1 * Math.cbrt(d * d);

const kept = new Map();
/** A world's liquid regions: [{ kind: 'lake' | 'field', c (unit, body-fixed), e, n, r (m), reach (m), warp: [[kx, ky, phase, amp]], wind: { U, dir, Hs, Tp }, trains, leads, holes }]. The same every time. */
export function regionsOf(body) {
  const key = `${body.id}:${body.seed}:${body.R}:${body.basis[2].map((v) => v.toFixed(6))}`;
  let out = kept.get(key);
  if (!out) { if (kept.size > 8) kept.clear(); kept.set(key, (out = body.b.authored === 'kelvaris' ? fields(body) : lakes(body))); }
  return out;
}
function frameAt(body, lat, lon) {
  const [e1, e2, ax] = body.basis, cl = Math.cos(lat), sl = Math.sin(lat);
  const c = unit([0, 1, 2].map((k) => e1[k] * cl * Math.cos(lon) + e2[k] * cl * Math.sin(lon) + ax[k] * sl));
  let e = cross(ax, c);
  if (Math.hypot(...e) < 1e-6) e = cross(e1, c);
  e = unit(e);
  return { c, e, n: cross(c, e) };
}
/** Places with no two closer than their radii and `gap` (m): count of them, latitude and radius drawn by `draw(i, rnd)`. */
function places(body, count, gap, draw) {
  const seed = (body.seed || 1) + 5003, out = [];
  for (let i = 0, t = 0; out.length < count && t < 400; t++) {
    const rnd = (k) => hash(seed, t * 16 + k, i + 71), d = draw(out.length, rnd), f = frameAt(body, d.lat, d.lon);
    if (out.some((o) => Math.acos(clamp(dot(o.c, f.c), -1, 1)) * body.R * 1000 < o.r + d.r + gap)) continue;
    out.push({ ...f, r: d.r, i: out.length }); i++;
  }
  return out;
}
function warpOf(seed, i, r, waves) {
  return waves.map(([lam, share], k) => {
    const a = hash(seed, i * 16 + k, 911) * TAU, q = TAU / lam;
    return [q * Math.cos(a), q * Math.sin(a), hash(seed, i * 16 + k, 977) * TAU, lam * share];
  });
}
function seaOf(body, U, dir, Hs, Tp, seed) {
  const wind = { U, dir, Hs, Tp };
  return { wind, trains: Hs > 0 ? makeTrains({ swell: { Hs: 0, Tp: 1 }, wind, dir, whitecap: 0 }, body.g || 9.81, seed, ['wind']) : [] };
}
function lakes(body) {
  const seed = (body.seed || 1) + 5101, liq = liquidOf(body), D = Math.PI / 180;
  // a small sea and eight lakes, all north of 58 degrees
  return places(body, 9, 40_000, (i, rnd) => ({ lat: (i === 0 ? 77 : 60 + 24 * rnd(1)) * D, lon: rnd(2) * TAU, r: i === 0 ? 120_000 : 8_000 + 36_000 * rnd(3) ** 2 })).map((p) => {
    const calm = p.i > 0 && hash(seed, p.i, 13) < CALM_SHARE, U = calm ? 0.3 : LAKE_WIND[0] + (LAKE_WIND[1] - LAKE_WIND[0]) * hash(seed, p.i, 17), dir = hash(seed, p.i, 19) * TAU;
    const ws = calm || U < liq.windMin ? { Hs: 0, Tp: 1 } : windSea(Math.min(U, liq.windMax), (2 * p.r) / 1000, body.g || 1.77);
    const warp = warpOf(seed, p.i, p.r, [[p.r * 1.7, 0.09], [p.r * 0.75, 0.07], [9000, 0.04], [3100, 0.035], [1100, 0.03], [410, 0.025]]);
    return { kind: 'lake', ...p, warp, reach: p.r + warp.reduce((s, w) => s + w[3], 0), leads: [], holes: [], ...seaOf(body, U, dir, ws.Hs, ws.Tp, seed + p.i) };
  });
}
function fields(body) {
  const seed = (body.seed || 1) + 5201, D = Math.PI / 180;
  return places(body, 10, 120_000, (i, rnd) => ({ lat: (i === 0 ? 24 : -62 + 124 * rnd(1)) * D, lon: rnd(2) * TAU, r: 14_000 + 14_000 * rnd(3) })).map((p) => {
    const rnd = (k) => hash(seed, p.i * 211 + k, 401), tide = rnd(0) * Math.PI;
    const warp = warpOf(seed, p.i, p.r, [[p.r * 1.3, 0.08], [6000, 0.05], [1900, 0.03]]);
    // twelve leads: most along the tide's way, some across it; the first two cross near the middle
    const leads = [];
    for (let k = 0; k < 12; k++) {
      const q = (j) => rnd(20 + k * 16 + j), th = tide + (k % 4 === 1 ? Math.PI / 2 : 0) + (q(0) - 0.5) * 0.7;
      const at = k < 2 ? 0.04 : 0.75, a = q(1) * TAU, rr = Math.sqrt(q(2)) * at * p.r;
      leads.push({ px: rr * Math.cos(a), py: rr * Math.sin(a), ux: Math.cos(th), uy: Math.sin(th), half: (0.2 + 0.5 * q(3)) * p.r, hw: k < 2 ? 22 + 14 * q(4) : 4 + 30 * q(4) ** 2,
        w1: [TAU / (1600 + 2600 * q(5)), 60 + 190 * q(6), q(7) * TAU], w2: [TAU / (220 + 400 * q(8)), 8 + 26 * q(9), q(10) * TAU],
        wk: TAU / (700 + 2200 * q(11)), wp: q(12) * TAU, fk: TAU / (1800 + 4000 * q(13)), fp: k < 2 ? -Math.PI / 2 : q(14) * TAU }); // (fp: the first two are open water at their middles)
    }
    // two wider openings (polynyas), on the first two leads: room for a hull to float
    const holes = [0, 1].map((k) => { const L = leads[k], s = (k ? -1 : 1) * (900 + 900 * rnd(5 + k)), w = wiggle(L, s); return { x: L.px + L.ux * s - L.uy * w, y: L.py + L.uy * s + L.ux * w, r: k ? 150 + 60 * rnd(8) : 240 + 80 * rnd(9) }; });
    return { kind: 'field', ...p, warp, reach: p.r + warp.reduce((s, w) => s + w[3], 0), leads, holes, ...seaOf(body, 3, tide, 0.06, 1.6, seed + p.i) };
  });
}
/** A lead's wander off its line (m) at `s` along it. */
export const wiggle = (L, s) => L.w1[1] * Math.sin(L.w1[0] * s + L.w1[2]) + L.w2[1] * Math.sin(L.w2[0] * s + L.w2[2]);
const warpAt = (G, x, y) => G.warp.reduce((s, w) => s + w[3] * Math.sin(w[0] * x + w[1] * y + w[2]), 0);
/** A region's plane coordinates (m east and north of its middle) of a body-fixed direction. */
export const planeOf = (body, G, n) => [body.R * 1000 * dot(n, G.e), body.R * 1000 * dot(n, G.n)];
/** The body-fixed direction at a region's plane point (planeOf's inverse). */
export function dirOf(body, G, x, y) {
  const a = x / (body.R * 1000), b = y / (body.R * 1000), c = Math.sqrt(Math.max(0, 1 - a * a - b * b));
  return [0, 1, 2].map((k) => G.c[k] * c + G.e[k] * a + G.n[k] * b);
}
/** Signed distance (m) to a region's edge at its plane point: under zero inside the lake or field. */
export const edgeM = (G, x, y) => Math.hypot(x, y) - G.r + warpAt(G, x, y);
/** A field's cracks at a plane point: { open (m to open water, under zero in it), crack (m to any crack, frozen over or not) }. */
export function cracksAt(G, x, y) {
  let open = Infinity, crack = Infinity;
  for (const L of G.leads) {
    const qx = x - L.px, qy = y - L.py, s = qx * L.ux + qy * L.uy, t = -qx * L.uy + qy * L.ux - wiggle(L, s), over = Math.abs(s) - L.half;
    if (over > 400 || Math.abs(t) > 400) continue;
    const hw = L.hw * (0.65 + 0.35 * Math.sin(L.wk * s + L.wp)) * clamp(-over / (0.25 * L.half), 0, 1);
    // (ragged lips: the two sides broken differently)
    const side = t < 0 ? -5 : 5, d = Math.hypot(Math.max(0, over), t) - hw + 2.6 * Math.sin(0.19 * s + side) * Math.sin(0.057 * s + L.wp) + 1.3 * Math.sin(0.53 * s + 2 * side);
    crack = Math.min(crack, d);
    if (Math.sin(L.fk * s + L.fp) <= 0.72) open = Math.min(open, d); // (else frozen over again: thin ice)
  }
  for (const H of G.holes) {
    const d = Math.hypot(x - H.x, y - H.y) - H.r + 14 * Math.sin(x * 0.05 + 1) * Math.sin(y * 0.043);
    open = Math.min(open, d); crack = Math.min(crack, d);
  }
  return { open, crack };
}
/** The nearest region to a direction and its signed edge distance: { G, s, x, y }, or null where none is within `past` m of its reach. */
export function regionAt(body, n, past = 70_000) {
  let best = null;
  for (const G of regionsOf(body)) {
    const c = dot(n, G.c);
    if (c < Math.cos(Math.min(3, (G.reach + past) / (body.R * 1000)))) continue;
    const [x, y] = planeOf(body, G, n), s = edgeM(G, x, y);
    if (!best || s < best.s) best = { G, s, x, y };
  }
  return best;
}
/** Whether a direction is open liquid (a lake, or a lead's water). */
export function lakeWet(body, n) {
  if (!isLakeWorld(body)) return false;
  const at = regionAt(body, n, 0);
  if (!at || at.s >= 0) return false;
  return at.G.kind === 'lake' || cracksAt(at.G, at.x, at.y).open < 0;
}
/** How far (m) a direction is from thin ice (under zero: on it, or in the water); Infinity where no sea ice is. */
export function iceMarginM(body, n) {
  if (!isLakeWorld(body) || body.b.authored !== 'kelvaris') return Infinity;
  const at = regionAt(body, n, 0);
  return !at || at.s >= 0 ? Infinity : cracksAt(at.G, at.x, at.y).crack - THIN_M;
}
/** Thin ice underfoot (solid, but it will not take a vehicle). */
export const thinIce = (body, n) => iceMarginM(body, n) < 0 && !lakeWet(body, n);
/** The liquid's depth (m) under a direction: 0 on land or ice; a lake's beach profile; a lead's ocean. */
export function lakeDepthM(body, n) {
  if (!lakeWet(body, n)) return 0;
  const at = regionAt(body, n, 0);
  return at.G.kind === 'field' ? LEAD_DEEP_M : Math.min(liquidOf(body).maxDepth, deanM(-at.s) + 0.02);
}
/**
 * The ground's height (km over the radius) on a lake world, given the world's own there (raw): the liquid's level in a lake, the ice's top on a field, and round them eased from a low shore back to
 * raw (never under the level near them, no wall at the water's edge).
 */
export function lakeGround(body, n, raw) {
  const at = regionAt(body, n);
  if (!at) return raw;
  const field = at.G.kind === 'field', top = field ? FREEBOARD_M / 1000 : 0;
  if (at.s <= 0) return top;
  const d = at.s / 1000, lo = field ? top : 0.02 * Math.min(1, d / 2), hi = lo + (field ? 0.03 : 0.04) * d;
  const near = clamp(raw, lo, hi), k = smooth(field ? (d - 10) / 25 : (d - 25) / 35);
  return near + (raw - near) * k;
}
const lakeAt = (body, n) => { const at = regionAt(body, n, 0); return at && at.s < 0 ? at : null; };
/**
 * The liquid at a direction at mission time mt, as sea.js seaSample gives it: { h (m over the level), he, hn (slopes east and north on the region's plane), depth, bed (m), brk, surf, J }.
 * Where there is no liquid, h and bed are the ground's (so a hull's samples over the shore rest there).
 */
export function lakeSample(body, n, mt, out = {}) {
  const at = lakeAt(body, n);
  let h = 0, he = 0, hn = 0;
  const depth = at ? lakeDepthM(body, n) : 0;
  if (depth > 0) for (const t of at.G.trains) {
    const p = t.kx * at.x + t.ky * at.y + t.phi - ((t.omega * mt) % TAU), a = t.a * smooth(depth / Math.max(0.05, 2 * t.a)), sn = Math.sin(p), cs = Math.cos(p);
    h += a * sn; he += a * t.kx * cs; hn += a * t.ky * cs;
  }
  const land = depth > 0 ? null : at && at.G.kind === 'field' ? FREEBOARD_M : 0;
  out.h = land ?? h; out.he = he; out.hn = hn; out.depth = depth; out.bed = land ?? -depth; out.brk = 0; out.surf = 0; out.J = 1;
  return out;
}
/** The highest the liquid can stand over its level near a direction (m). */
export function lakeMaxM(body, n) {
  const at = regionAt(body, n, 2000);
  return at ? at.G.trains.reduce((s, t) => s + t.a, at.G.kind === 'field' ? FREEBOARD_M : 0) : 0;
}
/** The significant height (m) of the waves at a direction. */
export function lakeHs(body, n) { const at = lakeAt(body, n); return at ? at.G.wind.Hs : 0; }
/** The current and wind (m/s, body-fixed) there, for a floating hull's drift. */
export function lakeDrift(body, n) {
  const at = lakeAt(body, n);
  if (!at) return { wind: [0, 0, 0], current: [0, 0, 0] };
  const { e, n: nn, wind: { U, dir } } = at.G, w = [0, 1, 2].map((k) => (e[k] * Math.cos(dir) + nn[k] * Math.sin(dir)) * U);
  return { wind: w, current: w.map((v) => v * 0.03) };
}
