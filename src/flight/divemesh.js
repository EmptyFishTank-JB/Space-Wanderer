// The dive site's things on the seabed (src/flight/divesession.js), as polygons in a model's own frame (m: x along the way it faces, y to its right, z up from the floor it stands on):
// a sunken freighter's hull lying over on its side with its deckhouse and mast, a hydrothermal vent's chimneys with the glow of their mouths, a seabed beacon (a lit mast on a tripod: the
// marks a racer steers to under the water) and the down-line from a surface buoy to the floor. Pure: no DOM.
import { box, loft } from './models.js';

const RUST = [122, 74, 52], RUST2 = [96, 60, 46], HULLC = [70, 78, 84], DECK = [104, 96, 84], DARK = [40, 44, 48], ROCK = [74, 70, 66], SULF = [196, 182, 120], ORANGE = [230, 120, 40], YELLOW = [232, 196, 60];
const cache = new Map();
const keep = (key, f) => { let m = cache.get(key); if (!m) { m = f(); cache.set(key, m); } return m; };
const lamp = (out, pts, n, c, tag) => out.push({ pts, n, c, kind: 'lamp', ...(tag ? { tag } : {}) });
/** A column of n sides from radius r0 at z0 to r1 at z1, at (x, y). */
function post(out, x, y, r0, r1, z0, z1, c, n = 8) {
  const ring = (r, z) => Array.from({ length: n }, (_, k) => { const a = (k / n) * Math.PI * 2; return [x + r * Math.cos(a), y + r * Math.sin(a), z]; });
  loft(out, [ring(r0, z0), ring(r1, z1)], c, 'ext', { caps: true });
}
function lampBox(out, x, y, z, s, h, col, tag) {
  for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) lamp(out, [[x + nx * s - ny * s, y + ny * s + nx * s, z], [x + nx * s + ny * s, y + ny * s - nx * s, z], [x + nx * s + ny * s, y + ny * s - nx * s, z + h], [x + nx * s - ny * s, y + ny * s + nx * s, z + h]], [nx, ny, 0], col, tag);
  lamp(out, [[x - s, y - s, z + h], [x + s, y - s, z + h], [x + s, y + s, z + h], [x - s, y + s, z + h]], [0, 0, 1], col, tag);
}
/** Points turned about the x axis (the hull's list: a positive angle rolls it onto its starboard side) and set down so its lowest point is at z = -sink. */
function listed(out, from, ang, sink) {
  const c = Math.cos(ang), s = Math.sin(ang);
  let low = Infinity;
  const turned = from.map((q) => ({ ...q, pts: q.pts.map(([x, y, z]) => [x, y * c - z * s, y * s + z * c]), n: q.n ? [q.n[0], q.n[1] * c - q.n[2] * s, q.n[1] * s + q.n[2] * c] : q.n }));
  for (const q of turned) for (const p of q.pts) low = Math.min(low, p[2]);
  for (const q of turned) { q.pts = q.pts.map(([x, y, z]) => [x, y, z - low - sink]); out.push(q); }
}

/**
 * A sunken freighter (44 m), on the floor with a list of about 25 degrees and its keel a meter into the sand: the hull (a box with a raked bow and a squared stern), its deck and hatch
 * coamings, the deckhouse aft with its windows dark, a broken mast forward. lod 1 (far): the hull, the deckhouse.
 */
export function wreckMesh(lod = 0) {
  return keep(`wreck:${lod}`, () => {
    const raw = [], L = 44, W = 4.2, D = 5.5;
    // the hull: a loft of sections from the stern to the bow (the bow raked and narrowing)
    const sec = (x, w, z0, z1) => [[x, -w, z0], [x, w, z0], [x, w * 1.05, z1], [x, -w * 1.05, z1]];
    loft(raw, [sec(-L / 2, W * 0.9, 0.6, D), sec(-L / 2 + 4, W, 0, D), sec(L / 2 - 8, W, 0, D), sec(L / 2 - 2, W * 0.55, 0.8, D + 0.6), sec(L / 2, 0.2, 2.2, D + 0.9)], RUST, 'ext', { caps: true });
    if (!lod) {
      loft(raw, [sec(-L / 2, W * 0.92, 0.4, 2.2), sec(L / 2 - 2, W * 0.6, 0.6, 2.4)].map((r) => r.map(([x, y, z]) => [x, y * 1.02, z])), RUST2, 'ext', { caps: false }); // (the waterline's band, its paint long gone to rust)
      for (const hx of [-6, 3, 12]) box(raw, [hx - 3, hx + 3], [-2.2, 2.2], [D, D + 0.8], DECK, 'ext'); // (the hatch coamings)
      box(raw, [-14, -13.6], [-3.6, 3.6], [D, D + 1.2], DARK, 'ext');
      post(raw, 9, 0, 0.35, 0.3, D, D + 7.5, HULLC, 6); box(raw, [8.6, 9.4], [-3, 3], [D + 6.2, D + 6.6], HULLC, 'ext'); // (the mast forward, its yard)
      post(raw, 17, 0, 0.3, 0.25, D, D + 3.2, HULLC, 6); box(raw, [16.5, 17.5], [-0.1, 0.1], [D + 3.2, D + 3.3], HULLC, 'ext'); // (the stump of the foremast, snapped)
    }
    box(raw, [-L / 2 + 1, -L / 2 + 10], [-W + 0.6, W - 0.6], [D, D + 4], HULLC, 'ext'); // (the deckhouse aft)
    box(raw, [-L / 2 + 3, -L / 2 + 8], [-W + 1.2, W - 1.2], [D + 4, D + 6], HULLC, 'ext');
    if (!lod) for (const wy of [-2.2, -0.8, 0.6, 2.0]) box(raw, [-L / 2 + 9.95, -L / 2 + 10.1], [wy, wy + 0.8], [D + 2, D + 3], DARK, 'ext'); // (the windows, black inside)
    const out = [];
    listed(out, raw, 0.43, 1.0);
    return out;
  });
}

/** A vent's chimneys: three spires of mineral (the tallest 9 m) on a mound, their mouths glowing faintly; the shimmer and the plume rise from them (divesession.js: puffs). */
export function ventMesh(lod = 0) {
  return keep(`vent:${lod}`, () => {
    const out = [], n = lod ? 5 : 8;
    post(out, 0, 0, 6, 2.5, -1, 1.6, ROCK, n);
    for (const [x, y, h, r] of [[0, 0, 9, 1.3], [2.6, 1.4, 6, 0.9], [-1.8, 2.2, 4.5, 0.8]]) {
      post(out, x, y, r * 1.4, r, 1, h * 0.6, ROCK, n); post(out, x, y, r, r * 0.55, h * 0.6, h, lod ? ROCK : SULF, n);
      lampBox(out, x, y, h, r * 0.5, 0.25, [255, 150, 70], 'glow');
    }
    return out;
  });
}

/** A seabed beacon: a tripod, a 6 m mast banded orange and yellow, and a lamp head that flashes (the marks to steer to under the water; their number is the HUD's). */
export function beaconMesh(lod = 0, col = [90, 235, 255]) {
  return keep(`beacon:${lod}:${col}`, () => {
    const out = [];
    for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; box(out, [Math.cos(a) * 1.6 - 0.15, Math.cos(a) * 1.6 + 0.15], [Math.sin(a) * 1.6 - 0.15, Math.sin(a) * 1.6 + 0.15], [-0.5, 1.2], DARK, 'ext'); }
    post(out, 0, 0, 1.8, 1.2, 0, 1.2, DARK, 6);
    for (let k = 0; k < (lod ? 1 : 4); k++) post(out, 0, 0, 0.22, 0.22, 1.2 + k * 1.2 * (lod ? 4 : 1), 1.2 + (k + 1) * 1.2 * (lod ? 4 : 1), k % 2 ? YELLOW : ORANGE, 6);
    lampBox(out, 0, 0, 6, 0.55, 0.8, col, 'beacon');
    return out;
  });
}

/** The down-line from a surface buoy to the floor (length m: from the buoy at z = 0 down), a weight on its end. */
export function lineMesh(length) {
  const L = Math.max(2, Math.round(length));
  return keep(`line:${L}`, () => {
    const out = [];
    box(out, [-0.05, 0.05], [-0.05, 0.05], [-L, -1], [220, 210, 170], 'ext');
    box(out, [-0.4, 0.4], [-0.4, 0.4], [-L, -L + 0.6], DARK, 'ext');
    return out;
  });
}
