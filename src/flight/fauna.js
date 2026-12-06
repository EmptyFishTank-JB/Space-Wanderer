// Mavis 1102's fauna, in its air. The first of them: the Vesper Ray, a 9 m flyer of the main cloud deck (0.6–1.4
// bar), a broad flat wing of a body, dark violet above and pale beneath, its cephalic lobes curled forward and a
// whip of a tail behind, rows of soft lights along its wings that pulse as it goes. They keep in pods of three to
// seven, wheeling slow circles together, a wingbeat every five seconds or so and a long glide between; now and then
// one gives its contact call, a low two-note moan the others answer.
//
// Where they are is a pure function of the world and the time (nothing to step, nothing to save): a pod a few km
// under each aerostat (where the air's thick enough for them), and pods scattered over the world in cells, some
// cells with one and most without, each at its own pressure in the band. Only on a world with this life (Mavis
// 1102, for now). Pure: no DOM.
import { v3, rotate, latLon, atLatLon } from './world3d.js';
import { sampleAir, weatherOf, PA_PER_BAR } from './atmosphere.js';
import { aerostatsOf } from './aerostat.js';
import { hash, strHash } from '../render/gfx.js';

export const VESPER = { name: 'Vesper Ray', span: 9, bar: [0.6, 1.4] };
const CELL_KM = 30, POD_CHANCE = 0.35, SEEN_KM = 12;
export const FLAP_FRAMES = 24;

/** Whether a world has this life: Mavis 1102. */
export const hasVesperRays = (body) => !!body && (body.b || body).authored === 'mavis';

/** The height (km over the 1-bar level) where the air's at a pressure (bar), at a place on a world. */
export function altForBar(body, bar, lat = 0, lon = 0) {
  const W = weatherOf(body), g = body.g || 24;
  let lo = -60, hi = 120; // (the pressure falls as the height climbs)
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (sampleAir(W, g, lat, lon, mid, 0).pressurePa / PA_PER_BAR > bar) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

const enu = (n, ax) => {
  const e0 = v3.cross(ax, n), east = v3.len(e0) > 1e-9 ? v3.norm(e0) : v3.norm(v3.cross([1, 0, 0], n));
  return { east, north: v3.cross(n, east), up: n };
};
/**
 * A pod: { id, n (the unit up at its middle, body-fixed), altKm, size, seed }. Under an aerostat, a little off to
 * one side and down in the band's top; in a cell, anywhere in it, anywhere in the band.
 */
const podCache = new Map();
const cached = (key, make) => { if (!podCache.has(key)) { if (podCache.size > 400) podCache.clear(); podCache.set(key, make()); } return podCache.get(key); };
function podUnder(sp) {
  return cached(`${sp.body.id}:${sp.id}:${sp.P.join(',')}`, () => podUnder0(sp));
}
function podUnder0(sp) {
  const body = sp.body, h = strHash(`vesper:${sp.id}`), ax = body.axis || [0, 0, 1];
  const n0 = v3.norm(sp.P), B = enu(n0, ax), a = hash(h, 1) * Math.PI * 2, off = (2.5 + hash(h, 2) * 2) / body.R;
  const n = v3.norm(v3.add(n0, v3.add(v3.mul(B.east, Math.cos(a) * off), v3.mul(B.north, Math.sin(a) * off))));
  // (as high as they come: just inside the band's top, so from the aerostat you look down on them)
  const bar = VESPER.bar[0] + 0.03 + hash(h, 3) * 0.08;
  return { id: `vesper:${sp.id}`, n, altKm: altForBar(body, bar, ...Object.values(latLon(body, n))), size: 5 + Math.floor(hash(h, 4) * 3), seed: h };
}

function podsInCell(body, i, j, seed) {
  return cached(`${seed}:${body.id}:${body.R}:${i}:${j}`, () => podsInCell0(body, i, j, seed));
}
function podsInCell0(body, i, j, seed) {
  const h = strHash(`${seed}:${body.id}:vesper:${i}:${j}`);
  if (hash(h, 1) > POD_CHANCE) return [];
  const step = CELL_KM / body.R, lat = (i + hash(h, 2)) * step;
  if (Math.abs(lat) > 1.4) return [];
  const lon = ((j + hash(h, 3)) * step) / Math.max(0.15, Math.cos(lat));
  const bar = VESPER.bar[0] + 0.05 + hash(h, 4) * (VESPER.bar[1] - VESPER.bar[0] - 0.1);
  return [{ id: `vesper:${i}:${j}`, n: atLatLon(body, lat, lon), altKm: altForBar(body, bar, lat, lon), size: 3 + Math.floor(hash(h, 5) * 5), seed: h }];
}

/** The pods near a body-fixed point (km from the world's middle): under each aerostat, and in the cells round it. */
export function vesperPodsNear(scene, body, pFixed, seed = 0) {
  if (!hasVesperRays(body)) return [];
  const out = [];
  for (const sp of aerostatsOf(scene)) if (sp.body === body || sp.body.id === body.id) out.push(podUnder(sp));
  const { lat, lon } = latLon(body, v3.norm(pFixed));
  const step = CELL_KM / body.R, i0 = Math.floor(lat / step), j0 = Math.floor((lon * Math.max(0.15, Math.cos(lat))) / step);
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) out.push(...podsInCell(body, i, j, seed));
  return out;
}

/**
 * Each ray in a pod at time t (s), body-fixed: { id, p (km from the world's middle), f, r, u, frame (its wingbeat,
 * 0..FLAP_FRAMES-1), calling }. They wheel round the pod's middle on circles of their own, each at its own speed
 * and height, banked into the turn, rising and falling a little with each beat.
 */
export function vesperRaysOf(body, pod, t) {
  const B = enu(pod.n, body.axis || [0, 0, 1]), C = v3.mul(pod.n, body.R + pod.altKm), out = [];
  for (let k = 0; k < pod.size; k++) {
    const h = pod.seed + k * 977, rad = 140 + hash(h, 11) * 380, v = 6 + hash(h, 12) * 5, dir = hash(pod.seed, 13) > 0.5 ? 1 : -1;
    const a = hash(h, 14) * Math.PI * 2 + (dir * v * t) / rad, dz = (hash(h, 15) - 0.5) * 120 + Math.sin(t * 0.21 + k) * 18;
    const beat = 4 + hash(h, 16) * 2.5, ph = ((t / beat + hash(h, 17)) % 1 + 1) % 1;
    const radial = v3.add(v3.mul(B.east, Math.cos(a)), v3.mul(B.north, Math.sin(a))), fwd = v3.mul(v3.add(v3.mul(B.east, -Math.sin(a)), v3.mul(B.north, Math.cos(a))), dir);
    const p = v3.add(C, v3.mul(v3.add(v3.mul(radial, rad), v3.mul(B.up, dz)), 0.001));
    // (banked into the turn, the bank as the speed asks of the circle; nosing up a touch on the beat)
    const bank = Math.atan((v * v) / (rad * 9.8)) * 2.2, pitch = Math.sin(ph * Math.PI * 2) * 0.08;
    const f = v3.norm(v3.add(fwd, v3.mul(B.up, pitch)));
    const u0 = v3.norm(v3.add(v3.mul(B.up, Math.cos(bank)), v3.mul(radial, -Math.sin(bank)))), r = v3.norm(v3.cross(u0, f)), u = v3.cross(f, r);
    out.push({ id: `${pod.id}:${k}`, p, f, r, u, frame: Math.floor(ph * FLAP_FRAMES) % FLAP_FRAMES, calling: Math.floor(t / 11 + hash(h, 18) * 7) % 7 === 0 });
  }
  return out;
}

/** The rays to draw, from a craft's body-fixed place near a world with them, in the world (km): as vesperRaysOf's, with p, f, r, u turned with the world. */
export function vesperRaysNear(scene, body, pFixed, t, seed = 0) {
  const out = [], w = (q) => rotate(q, body.axis || [0, 0, 1], body.spin || 0);
  for (const pod of vesperPodsNear(scene, body, pFixed, seed)) {
    if (v3.len(v3.sub(v3.mul(pod.n, body.R + pod.altKm), pFixed)) > SEEN_KM + 1) continue;
    for (const ray of vesperRaysOf(body, pod, t)) {
      if (v3.len(v3.sub(ray.p, pFixed)) > SEEN_KM) continue;
      out.push({ ...ray, fixed: ray.p, p: v3.add(body.c, w(ray.p)), f: w(ray.f), r: w(ray.r), u: w(ray.u) });
    }
  }
  return out;
}

// ───────── its shape ─────────
const DORSAL = [118, 72, 132], VENTRAL = [226, 196, 204], LOBE = [138, 88, 146], TAIL = [96, 60, 108];
const GLOW = [[120, 220, 255], [190, 140, 255]];
const meshCache = new Map();
/**
 * A Vesper Ray (m: x forward, y to starboard, z up), at a frame of its wingbeat: the wing a grid each side, thick at
 * the body and thin to the tip, the beat a wave running out along the span (the tips lagging the root).
 */
export function vesperMesh(frame = 0) {
  frame = ((frame % FLAP_FRAMES) + FLAP_FRAMES) % FLAP_FRAMES;
  if (meshCache.has(frame)) return meshCache.get(frame);
  const out = [], ph = (frame / FLAP_FRAMES) * Math.PI * 2, S = 7, V = 5, half = VESPER.span / 2;
  // (the downstroke quick, the upstroke slow: the beat's shape skewed)
  const beat = (x) => Math.sin(x + 0.35 * Math.sin(x));
  const lift = (s) => 1.35 * s ** 1.6 * beat(ph - 1.3 * s) + 0.25 * s * s;
  const at = (s, v, side, top) => {
    const xl = 2.3 - 2.9 * s, xt = -2.3 + 1.7 * s, x = xl + (xt - xl) * v;
    const th = (1 - s * s) * Math.sin(Math.PI * v) ** 0.7 * (top ? 0.55 : -0.32);
    return [x, side * s * half, lift(s) + th + 0.08 * s * Math.sin(Math.PI * v) * beat(ph - 1.3 * s - 0.6)];
  };
  const face = (pts, out0, c, kind = 'ext', extra = {}) => {
    const n = v3.norm(v3.cross(v3.sub(pts[1], pts[0]), v3.sub(pts[2], pts[0])));
    out.push({ pts, n: v3.dot(n, out0) >= 0 ? n : v3.mul(n, -1), c, kind, ...extra });
  };
  for (const side of [-1, 1]) for (const top of [true, false]) {
    for (let i = 0; i < S; i++) for (let j = 0; j < V; j++) {
      const s0 = i / S, s1 = (i + 1) / S, v0 = j / V, v1 = (j + 1) / V;
      const q = [at(s0, v0, side, top), at(s1, v0, side, top), at(s1, v1, side, top), at(s0, v1, side, top)];
      // (darker toward the tips above; a paler rim beneath)
      const c = top ? DORSAL.map((x) => x * (1.05 - 0.3 * s0)) : VENTRAL.map((x) => x * (0.9 + 0.1 * (1 - s0)));
      face(q, top ? [0, 0, 1] : [0, 0, -1], c);
    }
  }
  // its cephalic lobes: two curled fins either side of the mouth, angled down and in
  for (const side of [-1, 1]) {
    const y0 = side * 0.45, y1 = side * 0.85;
    const L = [[2.2, y0, 0.05], [2.25, y1, 0.0], [3.3, side * 0.7, -0.35], [3.1, side * 0.4, -0.25]];
    out.push({ pts: L, n: null, c: LOBE, kind: 'ext' });
  }
  // its tail: a whip behind, a little dorsal fin at its root
  const sw = Math.sin(ph - 2.2) * 0.35;
  out.push({ pts: [[-2.1, -0.12, 0.05], [-2.1, 0.12, 0.05], [-8.2, sw, 0.1 + sw * 0.4]], n: null, c: TAIL, kind: 'ext' });
  out.push({ pts: [[-1.4, 0, 0.45], [-2.3, 0, 0.12], [-1.2, 0, 0.12]], n: null, c: DORSAL, kind: 'ext' });
  // its eyes, small and pale, at the lobes' roots
  for (const side of [-1, 1]) out.push({ pts: [[2.05, side * 0.62, 0.2], [2.15, side * 0.72, 0.18], [1.95, side * 0.72, 0.2]], n: null, c: [230, 220, 160], kind: 'lamp' });
  // the lights: rows along each wing, on its upper face, a hair above it, pulsing (render.js's 'glow')
  let gi = 0;
  for (const side of [-1, 1]) for (const [v, col] of [[0.35, 0], [0.62, 1]]) for (let k = 1; k <= 5; k++) {
    const s = 0.14 + k * 0.15, c = at(s, v, side, true), d = 0.11;
    const P = (dx, dy) => [c[0] + dx, c[1] + dy * side, c[2] + 0.02];
    out.push({ pts: [P(d, 0), P(0, d), P(-d, 0), P(0, -d)], n: null, c: GLOW[col], kind: 'lamp', tag: 'glow', i: gi++ * 0.7, fine: true });
  }
  // and beneath: a pale line of them along each wing's underside, seen from below
  for (const side of [-1, 1]) for (let k = 1; k <= 4; k++) {
    const s = 0.18 + k * 0.17, c = at(s, 0.5, side, false), d = 0.1;
    const P = (dx, dy) => [c[0] + dx, c[1] + dy * side, c[2] - 0.02];
    out.push({ pts: [P(d, 0), P(0, d), P(-d, 0), P(0, -d)], n: null, c: GLOW[0], kind: 'lamp', tag: 'glow', i: gi++ * 0.7, fine: true });
  }
  meshCache.set(frame, out);
  return out;
}
