// Blackwater's storm on the graphics card (the GPU roadmap's stage 3b, job 3): the numbers the card's storm pass takes, pure, so Node can test them. The shader is gpu-sea-glsl.js's
// (SEA_FS_STORM), the draw calls gpu-sea-draw.js's, the block's layout gpu-sea.js's (SH.STORM, STORM2, STORM3).
//
// WHAT THE PROCESSOR DRAWS. Blackwater is a squall that sits 42 km north of Damian 1020's coast (coast.js BLACKWATER): a sea its 28 m/s wind raises on top of its own swell's three trains (sea.js
// anchorOf, the coast's anchor; sea-field.js weighs them per texel by stormWeight), a cloud over it (sea-draw.js stormAt: the sheet's own cover where the eye looks across it, and from under it
// the towers: stormPixel, a ray's march through a column of billows 700 m to 10.5 km high, dark in the body and bright at the sunward tops). It draws no rain and no lightning.
//
// WHAT THE CARD ADDS (the card only: the processor's frame is the legacy fallback and gets no new effects):
//   - the storm's own sea in the near water: gpu-sea.js seaAnchors gives Blackwater's trains and its spectrum a patch of the coast's anchor's plane, weighted by its reach at each point;
//   - the towers as a full-screen march in the one GPU frame, over the sky and over the sea, in front of what the frame already holds;
//   - rain curtains: shafts of rain hanging under the cloud's base, by the same march, drifting with the wind, a gray veil over the water and the sky;
//   - lightning: a schedule of strokes (below) that lights the towers from inside, flashes the sea and draws the bolt, a jagged column from the base down to the water.
// None of it has a picture size in it: the pass reads the eye's rays, so a headset's two views are two calls.
import { BLACKWATER } from './coast.js';
import { boltStroke } from './card-time.js';

/** The storm's look in numbers: how often it strikes, how long a stroke lasts, how far a bolt is from the eye, the rain's curtains. */
export const STORM_LOOK = {
  slot: 3.4,        // s: one possible stroke a slot
  chance: 0.7,      // the share of slots with a stroke
  near: 0.45,       // the share of strokes that fall near the eye (where the eye is in the storm)
  nearMin: 900, nearMax: 6500, // m from the eye
  base: 700,        // m: the cloud's base, where a bolt starts (sea-draw.js STORM.base)
  rainCell: 360,    // m: the width of a curtain
  rainTop: 0.8,     // of the base: where the rain stands up to (the towers' own base, sea-draw.js: 0.8 of it)
  drift: 0.34,      // the rain's slant (m over per m down) and its curtains' drift with the wind (m/s)
  windDrift: 9,
};

const hash = (n, s) => {
  let h = (Math.imul(n | 0, 374761393) + Math.imul(s | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

/**
 * A stroke's brightness over its first second: a bright main stroke, two quicker returns, the afterglow in the cloud (0..1). dt: s after the stroke began.
 */
export function strokeShape(dt) {
  if (!(dt >= 0)) return 0;
  const main = Math.exp(-dt / 0.07), r1 = dt > 0.12 ? 0.75 * Math.exp(-(dt - 0.12) / 0.06) : 0, r2 = dt > 0.27 ? 0.45 * Math.exp(-(dt - 0.27) / 0.09) : 0, glow = 0.22 * Math.exp(-dt / 0.55);
  return Math.min(1, Math.max(main, r1, r2) + glow);
}

/**
 * The lightning at mission time mt: { k (0..1, the flash now), x, y (the bolt's foot on the coast's plane, m, where Blackwater's frame is), n (the stroke's number, for its jagged line), dt (s into the stroke), strength }.
 * The strokes are a function of the clock alone (and the eye, where it is in the storm: some strokes fall near it), so the same instant is the same everywhere and in every test; the ones before and after
 * are not looked at (a stroke is over in a second and a half). eye: [x, y] the eye's place on the coast's plane (m), or null for strokes anywhere in the storm.
 */
export function lightningAt(mt, eye = null, B = BLACKWATER, L = STORM_LOOK) {
  const slot = Math.floor(mt / L.slot);
  let best = { k: 0, x: B.x, y: B.y, n: slot, dt: -1, strength: 0 };
  // (a stroke can reach into the next slot: look at this one and the one before)
  for (let s = slot; s >= slot - 1; s--) {
    if (hash(s, 11) > L.chance) continue;
    const t0 = s * L.slot + hash(s, 12) * L.slot * 0.8, dt = mt - t0;
    if (dt < 0 || dt > 2.2) continue;
    const strength = 0.55 + 0.45 * hash(s, 13), k = strokeShape(dt) * strength;
    if (k <= best.k) continue;
    let x, y;
    const nearEye = eye && hash(s, 14) < L.near && stormW(eye[0], eye[1], B) > 0.12;
    if (nearEye) {
      const r = L.nearMin + (L.nearMax - L.nearMin) * hash(s, 15) ** 1.5, a = hash(s, 16) * Math.PI * 2;
      x = eye[0] + r * Math.cos(a); y = eye[1] + r * Math.sin(a);
    } else {
      const r = 0.7 * Math.sqrt(hash(s, 17)), a = hash(s, 18) * Math.PI * 2;
      x = B.x + r * B.ax * Math.cos(a); y = B.y + r * B.ay * Math.sin(a);
    }
    best = { k, x, y, n: s, dt, strength };
  }
  return best;
}

/** coast.js stormWeight for a given storm (its elliptical smoothstep), kept here so the shader's twin and the tests use one function. */
export function stormW(x, y, B = BLACKWATER) {
  const u = (x - B.x) / B.ax, v = (y - B.y) / B.ay, r2 = u * u + v * v;
  if (r2 >= 1) return 0;
  const k = 1 - Math.sqrt(r2);
  return k * k * (3 - 2 * k);
}

/**
 * What the storm does to the sea where it is at weight w (0..1): the wind (m/s) its patch's pixels see (the open sea's U over to Blackwater's), and the shares of the wind's streaks and its spume.
 * (sea-draw.js F.streak = smooth((U - 6.5) / 5), F.spume = smooth((U - 16) / 6): the shader's gStorm raises U toward the storm's and reads both from it.)
 */
export function stormWind(U0, w, B = BLACKWATER) {
  const U = U0 + (B.U - U0) * w, sm = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  return { U, streak: sm((U - 6.5) / 5), spume: sm((U - 16) / 6) };
}

/**
 * The block's storm numbers for a frame (F: SeaPass.setup's numbers). Null where the storm is not in sight (F.stormXY unset). Otherwise
 *   STORM   [x, y, ce.x, ce.y]   Blackwater's middle on the eye's plane (m east and north of the point under the eye), the coast's east in the eye's frame
 *   STORM2  [cn.x, cn.y, flash k, rain 0..1]  the coast's north in the eye's frame; the flash now; how much of the rain is on (the rain's own share: 1)
 *   STORM3  [bolt x, bolt y, stroke n within BOLT_WRAP, stroke strength]  where the bolt falls on the eye's plane (m from the point under the eye), which stroke
 * eyeC: the eye's place on the coast's plane (F.XY0 where the eye's anchor is the coast's).
 */
export function stormBlock(F, eyeC) {
  const S = F.stormXY;
  if (!S) return null;
  const Lg = lightningAt(F.mt, eyeC), dx = Lg.x - BLACKWATER.x, dy = Lg.y - BLACKWATER.y;
  return {
    storm: [S.x, S.y, S.ce[0], S.ce[1]],
    storm2: [S.cn[0], S.cn[1], Lg.k, 1],
    storm3: [S.x + dx * S.ce[0] + dy * S.cn[0], S.y + dx * S.ce[1] + dy * S.cn[1], boltStroke(Lg.n), Lg.strength],
    lightning: Lg,
  };
}
