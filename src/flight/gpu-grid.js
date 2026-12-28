// The world's grid on its ground, on the graphics card (card only, owner 2026-12-28; planet-grid.js says what the grid is,
// gpu-grid-glsl.js draws it, gpu-grid-draw.js runs it): one full-screen pass over the frame once the worlds are in (their
// ground, sea, clouds and ball) and before anything that stands in front of them (the ships, the stations, the city), each
// pixel's point found from the frame's depth, its latitude and longitude worked out, and the lines laid where the point is
// on the world (within its relief of its radius: a moon or a ring in front is left alone). Lines one picture pixel wide at
// the 320 x 180 base whatever the render scale, by the screen-space rate of the coordinates (no line crowds: a set whose
// lines would come closer than a few pixels fades out, so the lines thin out toward the horizon and the poles by
// themselves). This works out the frame's numbers. Pure: tested in Node (tests/planet-grid.test.mjs).
import { v3, toBody, relief, standOf } from './world3d.js';
import { gridOn, gridSpacing, groundShare, groundGridBody, GRID_COLORS, GRID_ALPHA } from './planet-grid.js';

/** The block's layout (vec4 indexes). */
export const GG = { VIEW: 0, FWD: 1, RGT: 2, UPC: 3, EYE: 4, RAD: 5, LINE: 6, PRIME: 7, ANTI: 8, POLE: 9 };
export const GRID_N = 10, GRID_FLOATS = GRID_N * 4;
/** The pole's ring, in picture pixels at the 320 x 180 base (times the render scale). */
export const POLE_RING_PX = 4;
/** How strongly the ground's lines are drawn against the HUD's (GRID_ALPHA): a little more, the ground's colors being busier than the sky's. */
export const GROUND_GAIN = 1.25;

/**
 * The plan for a frame, or null where nothing is drawn (the setting off, no rocky world near, too low over the ground): scene, cam { p, f, r, u }
 * (km, the scene's frame), view { W, H, focal, scale (the render scale: the picture's pixels a 320 x 180 pixel) }. Fills out (GRID_FLOATS) and returns
 * { body, h (km over the ground), k (the ground's share), coarse, fine, fineK }.
 */
export function planGrid(scene, cam, view, out = new Float32Array(GRID_FLOATS)) {
  if (!gridOn()) return null;
  const G = groundGridBody(scene, cam.p);
  if (!G) return null;
  const body = G.body, rel = v3.sub(cam.p, body.c), d = v3.len(rel), nb = toBody(body, v3.mul(rel, 1 / d));
  const h = G.alt - Math.max(0, relief(body, nb)), k = groundShare(h);
  if (!(k > 0.01)) return null;
  const sp = gridSpacing(body.R, h), [e1, e2, ax] = body.basis;
  // (into the frame of the world's latitude and longitude: x toward longitude 0 on the equator, y toward 90 E, z north)
  const toB = (w) => { const b = toBody(body, w); return [v3.dot(b, e1), v3.dot(b, e2), v3.dot(b, ax)]; };
  const put = (j, a = 0, b = 0, c = 0, e = 0) => { const i = j * 4; out[i] = a; out[i + 1] = b; out[i + 2] = c; out[i + 3] = e; };
  const Rm = body.R * 1000, stand = Math.max(standOf(body), body.relief || 0);
  out.fill(0);
  put(GG.VIEW, view.W, view.H, view.focal, Math.max(1, view.scale || 1));
  put(GG.FWD, ...toB(cam.f), k); put(GG.RGT, ...toB(cam.r), sp.coarse); put(GG.UPC, ...toB(cam.u), sp.fine);
  put(GG.EYE, ...toB(rel).map((x) => x * 1000), sp.k);
  // (a point counts as the world's within its relief of the radius, and up to its clouds' tops over it: the sea's cloud sheet has a depth of its own)
  put(GG.RAD, Rm - (stand * 1.5 + 1) * 1000, Rm + (stand * 1.3 + 4) * 1000, sp.s / 12, POLE_RING_PX);
  const col = (j, kind) => put(j, ...GRID_COLORS[kind].map((c) => c / 255), Math.min(1, GRID_ALPHA[kind] * GROUND_GAIN));
  col(GG.LINE, 'line'); col(GG.PRIME, 'prime'); col(GG.ANTI, 'anti'); col(GG.POLE, 'pole');
  return { body, h, k, coarse: sp.coarse, fine: sp.fine, fineK: sp.k };
}
