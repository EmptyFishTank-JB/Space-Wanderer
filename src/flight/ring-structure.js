// The structure of a generated world's rings, made like the real ones (docs/ring-rocks/README.md): a band and gap table in the very form Sol's real rings have
// (sol.js: { inner, outer (radii), k (opacity), tau, rock, tint, dustFrac, name }), so everything that reads Sol's rings (the card's sheet, its shadows on the
// ball, the rocks' density) reads a generated ring the same way. Two families, from the ring's own seed:
//   - Saturn-like (most): a faint dusty inner ring (Saturn's C), a broad dense one broken into irregular sub-bands (the B ring), a division (the Cassini
//     Division: a resonance with a moon clears it, a gap at its inner edge and a ringlet or two in it), a middle-density outer ring with a narrow gap held
//     open by a small moon (Encke) and another near its edge (Keeler), and often a narrow dusty ringlet a little outside it (the F ring).
//   - Uranus-like: narrow dense ringlets (a few km to a hundred across, kept narrow by shepherd moons) over a faint dusty sheet.
// Each band's color varies across the radius (the dense parts brighter and cleaner; the thin ones grayer and dustier), its dust fraction is what makes it
// forward-scatter the sun's light (scatter.js bandDust). The processor keeps the noise bands it always drew (celestial.js ringProfile); the card draws this.
// A ring's thickness (km): the rocks' layer, from tens of meters to a kilometer. Pure: no DOM.
import { phash } from './rock-pool.js';
import { strHash } from '../render/gfx.js';

/** Most bands and gaps a made table holds (the card's profile holds 32 and 16: gpu-rings.js MAX_B, MAX_G). */
export const GEN_MAX_B = 30, GEN_MAX_G = 14;

const cache = new Map();
/** A ring geometry's own seed, from its numbers (celestial.js ringGeom draws them from the world's seed). */
export const ringSeedOf = (G) => strHash(`ring:${G.inner}:${G.outer}:${G.flat}:${G.tilt}:${G.ringlets || 0}:${(G.tint || []).join(',')}`);

/**
 * The band and gap table for a generated ring (celestial.js ringGeom's record with no bands), made once a geometry: { bands, gaps, family }. A ring with real
 * bands (Sol's) is returned as it is.
 */
export function genBands(G) {
  if (G.bands) return { bands: G.bands, gaps: G.gaps || [], family: 'real' };
  const key = ringSeedOf(G);
  let T = cache.get(key);
  if (T) return T;
  const H = (k) => phash(key, 77, 5, k), R = (a, b, k) => a + (b - a) * H(k);
  const span = G.outer - G.inner, at = (u) => G.inner + span * u, tint = G.tint || [200, 190, 175];
  const tintK = (bright, gray, k) => tint.map((c, i) => Math.round(Math.max(0, Math.min(255, (c + ([150, 145, 138][i] - c) * gray) * bright * (1 + (H(k + i) - 0.5) * 0.06)))));
  const bands = [], gaps = [];
  const band = (u0, u1, k, bright, gray, dust, name, hk) => {
    if (u1 <= u0) return;
    k = Math.max(0.005, Math.min(0.98, k));
    bands.push({ name, inner: at(u0), outer: at(u1), k, tau: -Math.log(1 - Math.min(0.97, k)), rock: dust > 0.85 ? 0 : k * (1 - dust), tint: tintK(bright, gray, hk), dustFrac: dust });
  };
  const gap = (u0, u1, name) => { if (u1 > u0) gaps.push({ name, inner: at(u0), outer: at(u1) }); };
  // sub-bands of a region: n pieces, each its own opacity about k (spread s), brightness following the opacity
  const split = (u0, u1, n, k, s, gray, dust, name, hk) => {
    const cuts = [u0];
    for (let i = 1; i < n; i++) cuts.push(u0 + ((u1 - u0) * (i + (H(hk + i * 3) - 0.5) * 0.7)) / n);
    cuts.push(u1);
    for (let i = 0; i < n; i++) {
      const kk = Math.max(0.02, Math.min(0.98, k + (H(hk + 50 + i) - 0.5) * 2 * s));
      band(cuts[i], cuts[i + 1], kk, 0.82 + 0.3 * kk, gray, dust * (1.3 - kk * 0.6), name, hk + 90 + i * 4);
    }
  };
  const family = !G.authored && !G.ringlets && H(1) < 0.25 ? 'uranus' : 'saturn'; // (a world made by hand with its own rings (Mavis 1102's, the Nyxar giant's) has broad ones)
  if (family === 'saturn') {
    const c1 = R(0.13, 0.24, 2), b1 = R(0.5, 0.6, 3), w = R(0.035, 0.07, 4), a1 = R(0.89, 0.95, 5), hasF = H(6) < 0.65;
    split(0, c1, 3 + Math.floor(H(7) * 3), R(0.14, 0.26, 8), 0.06, 0.55, 0.28, 'inner ring', 100);
    gap(c1 * R(0.3, 0.5, 9), c1 * R(0.3, 0.5, 9) + R(0.0015, 0.003, 10), 'inner gap');
    split(c1, b1, 6 + Math.floor(H(11) * 4), R(0.72, 0.9, 12), 0.18, 0.05, 0.04, 'main ring', 200);
    const d0 = b1, d1 = b1 + w;
    band(d0, d1, R(0.06, 0.14, 13), 0.78, 0.6, 0.22, 'division', 300);
    gap(d0, d0 + w * R(0.07, 0.12, 14), 'division gap');
    if (H(15) < 0.7) gap(d0 + w * R(0.45, 0.55, 16), d0 + w * R(0.58, 0.64, 17), 'division inner gap');
    split(d1, a1, 3 + Math.floor(H(18) * 3), R(0.42, 0.62, 19), 0.08, 0.15, 0.08, 'outer ring', 400);
    const e = d1 + (a1 - d1) * R(0.8, 0.9, 20);
    gap(e, e + R(0.0018, 0.004, 21), 'outer gap');
    if (H(22) < 0.6) { const kk = a1 - R(0.002, 0.004, 23); gap(kk, kk + R(0.0004, 0.0009, 24), 'edge gap'); }
    if (hasF) { const f0 = a1 + (1 - a1) * R(0.45, 0.7, 25); band(f0, Math.min(1, f0 + R(0.003, 0.009, 26)), R(0.25, 0.45, 27), 1.0, 0.1, 0.6, 'narrow ring', 500); }
  } else {
    // a faint dusty sheet, narrow dense ringlets laid over it (a band each, the sheet broken round them)
    const n = 6 + Math.floor(H(30) * 7), rings = [];
    for (let i = 0; i < n; i++) {
      const u = (i + 0.15 + H(31 + i) * 0.7) / n, wd = R(0.0008, 0.006, 60 + i) * (i === n - 1 ? 3 : 1);
      rings.push([Math.max(0, u - wd / 2), Math.min(1, u + wd / 2), R(0.4, 0.92, 90 + i)]);
    }
    let u = 0;
    for (const [r0, r1, k] of rings) {
      band(u, r0, R(0.02, 0.05, 120 + bands.length), 0.75, 0.6, 0.7, 'dusty sheet', 600 + bands.length * 4);
      band(r0, r1, k, 0.85 + 0.2 * k, 0.25, 0.05, 'ringlet', 700 + bands.length * 4);
      u = r1;
    }
    band(u, 1, R(0.02, 0.05, 140), 0.75, 0.6, 0.7, 'dusty sheet', 800);
  }
  bands.sort((a, b) => a.inner - b.inner);
  gaps.sort((a, b) => a.inner - b.inner);
  T = { bands: bands.slice(0, GEN_MAX_B), gaps: gaps.slice(0, GEN_MAX_G), family };
  cache.set(key, T);
  return T;
}

/** The geometry as the card draws it (and, on ring version 2, the rocks' density reads): a generated ring with its made table, a real one as it is. */
export function cardGeom(G) {
  if (G.bands) return G;
  const T = genBands(G);
  return { ...G, bands: T.bands, gaps: T.gaps, family: T.family, made: true };
}

/**
 * A ring's thickness (km), the layer its rocks fill: Sol's real rings tens of meters (Saturn's main rings are 10 m to about 100 m thick locally; the rocks'
 * layer is held at 80 m so there is a layer to fly through), Mavis 1102's ringlets 400 m, a generated ring from 30 m to a kilometer by its seed, a belt's
 * cluster its own (rings.js ring.thick).
 */
export function ringThickKm(ring) {
  if (ring.thick != null && ring.cluster) return ring.thick;
  const G = ring.geom || {};
  if (G.bands && !G.made) return 0.08;
  if (G.ringlets) return 0.4;
  const h = phash(ringSeedOf(G), 3, 9, 1);
  return 0.03 * Math.pow(1.0 / 0.03, h);
}
