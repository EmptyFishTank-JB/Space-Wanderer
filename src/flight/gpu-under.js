// The underwater view on the graphics card (card only; gpu-under-glsl.js shades it, gpu-under-draw.js draws it): the picture as an eye UNDER a world's sea sees it, one full-screen pass laid over the frame by its depth.
// The near ground's mesh continues under the water as a real seabed (gpu-ground.js crispVerts, world3d.js bedDepthM); this is the water between that floor and the eye.
//   - FOG BY DEPTH: what the frame holds along each pixel's ray (the seabed, a rock, a hull) goes to the water's own color by the path through it (Beer: exp(-c t), red first), the water's color being the light that
//     reaches the depth the path lies at (exp(-Kd depth): blue-green at twenty meters, black by a few hundred).
//   - THE SURFACE FROM BELOW: a ray that climbs to the sea's level before it meets anything sees the underside: a bright Snell window (the sky and the star refracted in, 48.6 degrees round the zenith, with Fresnel's share
//     and a ripple) and, outside it, total internal reflection (the water's own color). The waves are not here: the surface is the mean sea's level, rippled.
//   - LIGHT SHAFTS: a few samples a ray, the star's light through a moving ripple's caustic pattern at the surface above each sample, scattered toward the eye, fading with the depth.
// Where the eye is above the sea nothing is drawn (planUnder returns null). Pure: tested in Node (tests/seabed.test.mjs).
import { v3, SEA_H } from './world3d.js';
import { liquidOf } from './liquid.js';

/** The block's layout (vec4 indexes), the card's `uU`: the view, the eye's depth and the world's radius, the world's up and a horizontal pair in the camera's axes, the star in that frame, the sky, the water. */
export const UH = { VIEW: 0, EYE: 1, UP: 2, EA: 3, NO: 4, SUN: 5, SKY: 6, WAT: 7, KD: 8, KC: 9, N: 10 };
export const UNDER_FLOATS = UH.N * 4;

/** The water's optics by world: the beam attenuation (per m: red goes in meters, blue in tens), the diffuse attenuation the light at depth fades by, and the color of the water's own scatter (255 scale). */
export function waterOf(body) {
  const L = liquidOf(body);
  if (L.id !== 'water') return { kc: L.Kd.map((k) => k * 1.2), kd: L.Kd, scatter: L.deep.map((c) => c * 3) };
  const ww = body && body.type === 'water_world';
  return {
    kc: ww ? [0.24, 0.04, 0.02] : [0.3, 0.05, 0.028],
    kd: ww ? [0.2, 0.032, 0.01] : [0.24, 0.04, 0.014],
    scatter: ww ? [30, 150, 190] : [44, 150, 172],
  };
}

/**
 * The plan for a frame, or null where the eye is not under the sea. c: { body, eyeB (body-fixed km), fB, rB, uB (the camera's axes in the body's frame), Lb (toward the star, body frame), skyC, atmo, t (s) },
 * view { W, H, focal }. The block is packed into out.
 */
export function planUnder(c, view, out = new Float32Array(UNDER_FLOATS)) {
  const body = c.body;
  if (!body || !body.seas) return null;
  const el = Math.hypot(c.eyeB[0], c.eyeB[1], c.eyeB[2]) || 1, hE = (el - body.R - SEA_H) * 1000;
  if (!(hE < -0.05)) return null; // (a hand under the surface: the waterline is not drawn, the eye is above or below)
  const up = [c.eyeB[0] / el, c.eyeB[1] / el, c.eyeB[2] / el];
  let e = v3.cross(up, Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
  e = v3.norm(e);
  const n = v3.cross(up, e), dot = v3.dot, put = (j, a = 0, b = 0, d = 0, g = 0) => { const k = j * 4; out[k] = a; out[k + 1] = b; out[k + 2] = d; out[k + 3] = g; };
  const comp = (v) => [dot(v, c.fB), dot(v, c.rB), dot(v, c.uB)];
  out.fill(0);
  put(UH.VIEW, view.W, view.H, view.focal, c.t || 0);
  put(UH.EYE, hE, body.R * 1000, 0, 0);
  put(UH.UP, ...comp(up)); put(UH.EA, ...comp(e)); put(UH.NO, ...comp(n));
  const L = c.Lb, sunUp = dot(L, up), day = Math.max(0, Math.min(1, (sunUp + 0.08) / 0.4));
  put(UH.SUN, dot(L, e), dot(L, n), sunUp, day);
  const sk = c.skyC || [90, 130, 200];
  put(UH.SKY, sk[0], sk[1], sk[2], c.atmo ? 1 : 0);
  const W = waterOf(body);
  put(UH.WAT, ...W.scatter, 0); put(UH.KD, ...W.kd, 0); put(UH.KC, ...W.kc, 0);
  return { hE, depth: -hE, day, sunUp };
}

/** The Snell window's half-angle (rad) for water of index 1.333, the cosine of it where the sky shows through. */
export const SNELL = Math.asin(1 / 1.333);
