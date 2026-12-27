// The crater decals (unified terrain stage 3, docs/terrain/rocks/README.md "Craters"): the craters a frame can show, picked from the world's own list (impacts.js: its features and its cell
// craters, version 3 and up) by how big they look, and laid over the ground's color by the terrain's fragment shader (gpu-terrain-decal-glsl.js): the rim brightened when fresh and darkened when
// old, the wall's fresh rock, impact melt pooled on a big young floor, the ejecta blanket and its rays (each crater's own: its seed turns them), a dark halo of dust round middle-aged ones, and
// the bowl's and rim's slope on the pixel's normal where the mesh is too coarse to carry the crater. Color and normal only: no height changes (so no new terrain version; ?craterdecals=0 is the
// old picture). Worlds with air get them faded (a Mars's weathered and dusted, none on a world with thick air). Pure: no DOM.
import { IMP, classCell, classK, cellCrater, CR_K, XE_PROC } from './impacts.js';
import { cellsNear } from './cubesphere.js';

/** Decals a frame holds at most, the texels one takes, and the smallest a crater may look (px, its ejecta's reach across) to be one. */
export const MAX_DECALS = 64, DECAL_TEXELS = 5, DECAL_MIN_PX = 20;
/** How strongly a world's air fades them (0: as on the Moon; a Mars about half; none past 0.62). */
export const decalStrength = (atmo) => Math.max(0, Math.min(1, 1 - (atmo || 0) * 1.6));
/** Whether the page turned them off (?craterdecals=0). */
export const decalsOff = (search = (typeof location !== 'undefined' && location.search) || '') => /[?&]craterdecals=0\b/.test(search || '');

/**
 * The frame's decals as a job (a generator: a class of cell craters a step, so the work is spread over frames; its return value the list): the craters each at least DECAL_MIN_PX across (their
 * ejecta's reach) at the picture's focal length, the biggest-looking first, at most MAX_DECALS. The world's own features are all looked at (a few hundred); a class of cell craters only within the
 * distance its largest could still look that big, so a fine class is searched close by and a coarse one far. A crater whose rim is past the horizon is left out (a basin the eye stands in shows
 * nothing of itself). imp: the world's (terrain3.js impactsOf); eye (m, body-fixed); altM (m over the ground); focal (px). Returns [{ F, px, dist }].
 */
export function* decalJob(imp, eye, altM, focal, max = MAX_DECALS) {
  if (!imp) return [];
  const Rm = imp.Rm, el = Math.hypot(eye[0], eye[1], eye[2]), n = [eye[0] / el, eye[1] / el, eye[2] / el];
  const horizon = Math.sqrt(2 * Rm * Math.max(2, altM) + altM * altM) * 1.3, out = [];
  const consider = (F) => {
    if (F.kind !== IMP.crater) return;
    const dx = F.c[0] - eye[0], dy = F.c[1] - eye[1], dz = F.c[2] - eye[2], dc = Math.hypot(dx, dy, dz), reach = F.R * Math.max(1.6, F.p[8]);
    const rim = Math.abs(dc - F.R);
    if (rim > horizon) return;
    const dist = Math.max(altM, 1, dc > reach ? dc - reach : rim), px = Math.min(1e5, (2 * (dc > reach ? reach : F.R) * focal) / dist);
    if (px >= DECAL_MIN_PX) out.push({ F, px, dist });
  };
  for (const F of imp.feats) consider(F);
  yield;
  const P = imp.cells;
  if (P && P.p > 0) for (let L = P.Lmin; L <= P.Lmax; L++) {
    const C = classCell(Rm, L), far = (2 * (2 * CR_K * C) * XE_PROC * focal) / DECAL_MIN_PX, rq = Math.min(far, horizon);
    if (rq < altM * 0.7) break; // (this class and every finer one look too small from here)
    if (rq > 0.4 * Rm) continue; // (a class this coarse: the world's own list holds what matters at that scale)
    cellsNear(n, Rm, classK(L), rq + 0.64 * C, (f, x, y) => { const F = cellCrater(P, L, f, x, y); if (F) consider(F); });
    yield;
  }
  out.sort((a, b) => b.px - a.px);
  if (out.length > max) out.length = max;
  return out;
}
/** The job run to its end at once (tests, tools). */
export function pickDecals(imp, eye, altM, focal, max = MAX_DECALS) {
  const g = decalJob(imp, eye, altM, focal, max);
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}

/**
 * The decals into the card's table (DECAL_TEXELS texels each): the middle (m, from the eye: small numbers, worked in float64) and R; its up and its age; its azimuth's zero and its seed; the depth,
 * the rim's height, the floor's share, the ejecta's reach (radii); the rays' share and their reach (radii) (impacts.js craterParams).
 */
export function packDecals(list, eye, out) {
  list.forEach(({ F }, i) => {
    const o = i * DECAL_TEXELS * 4, p = F.p;
    out[o] = F.c[0] - eye[0]; out[o + 1] = F.c[1] - eye[1]; out[o + 2] = F.c[2] - eye[2]; out[o + 3] = F.R;
    out[o + 4] = F.n[0]; out[o + 5] = F.n[1]; out[o + 6] = F.n[2]; out[o + 7] = F.age;
    out[o + 8] = F.e1[0]; out[o + 9] = F.e1[1]; out[o + 10] = F.e1[2]; out[o + 11] = F.seed % 4096;
    out[o + 12] = p[0]; out[o + 13] = p[1]; out[o + 14] = p[2]; out[o + 15] = p[8];
    out[o + 16] = p[9] % 2; out[o + 17] = Math.floor(p[9] / 2); out[o + 18] = 0; out[o + 19] = 0;
  });
  return list.length;
}
