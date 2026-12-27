// The crater decals (unified terrain stage 3, docs/terrain/rocks/README.md "Craters"): the craters a frame can show, picked from the world's own list (impacts.js: its features and its cell
// craters, version 3 and up) by how big they look, and laid over the ground's color by the terrain's fragment shader (gpu-terrain-decal-glsl.js): the rim brightened when fresh and darkened when
// old, the wall's fresh rock, impact melt pooled on a big young floor, the ejecta blanket and its rays (each crater's own: its seed turns them), a dark halo of dust round middle-aged ones, and
// the bowl's and rim's slope on the pixel's normal where the mesh is too coarse to carry the crater. Color and normal only: no height changes (so no new terrain version; ?craterdecals=0 is the
// old picture). Worlds with air get them faded (a Mars's weathered and dusted, none on a world with thick air). Pure: no DOM.
import { impactList, IMP } from './impacts.js';

/** Decals a frame holds at most, the texels one takes, and the smallest a crater may look (px, its ejecta's reach across) to be one. */
export const MAX_DECALS = 64, DECAL_TEXELS = 5, DECAL_MIN_PX = 3;
/** How strongly a world's air fades them (0: as on the Moon; a Mars about half; none past 0.62). */
export const decalStrength = (atmo) => Math.max(0, Math.min(1, 1 - (atmo || 0) * 1.6));
/** Whether the page turned them off (?craterdecals=0). */
export const decalsOff = (search = (typeof location !== 'undefined' && location.search) || '') => /[?&]craterdecals=0\b/.test(search || '');

const RINGS = [[2500, 0.6], [25000, 6], [250000, 60], [2.5e6, 600]];
/**
 * The frame's decals: the craters whose marks reach toward the eye's view, each at least DECAL_MIN_PX across at the picture's focal length, the biggest-looking first, at most MAX_DECALS.
 * imp: the world's (terrain3.js impactsOf); eye (m, body-fixed); altM (m over the ground); focal (px). Returns [{ F, px, dist }].
 */
export function pickDecals(imp, eye, altM, focal, max = MAX_DECALS) {
  if (!imp) return [];
  const Rm = imp.Rm, el = Math.hypot(eye[0], eye[1], eye[2]), g = [(eye[0] / el) * Rm, (eye[1] / el) * Rm, (eye[2] / el) * Rm];
  const horizon = Math.sqrt(2 * Rm * Math.max(2, altM) + altM * altM) * 1.3, seen = new Set(), out = [], list = [];
  for (const [rho, sM] of RINGS) {
    if (rho > horizon * 4 && out.length) break;
    impactList(imp, g, Math.min(rho, horizon + 2000), Math.max(sM, altM / 600), list);
    for (const F of list) {
      if (seen.has(F) || F.kind !== IMP.crater) continue;
      seen.add(F);
      const dx = F.c[0] - eye[0], dy = F.c[1] - eye[1], dz = F.c[2] - eye[2], reach = F.R * Math.max(1.6, F.p[8]), dist = Math.max(1, Math.hypot(dx, dy, dz) - reach);
      const px = (2 * reach * focal) / dist;
      if (px >= DECAL_MIN_PX && dist < horizon + reach) out.push({ F, px, dist });
    }
  }
  out.sort((a, b) => b.px - a.px);
  if (out.length > max) out.length = max;
  return out;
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
