// Nyxar's lakes and Kelvaris's leads on the graphics card (card only; gpu-lakes-glsl.js shades them, gpu-lakes-draw.js draws them): one full-screen pass over the frame by its depth, laid where the
// liquid or the sea ice of lakes.js lies (the same shapes and the same wave trains the flight stands on). This works out the frame's numbers. Pure: tested in Node (tests/kn-liquids.test.mjs).
import { isLakeWorld, regionsOf, THIN_M, FREEBOARD_M } from './lakes.js';
import { liquidOf } from './liquid.js';

const TAU = Math.PI * 2;
/** How many lakes and ice fields a frame takes (the nearest ones). */
export const MAX_LAKES = 9, MAX_FIELDS = 2;
export const WARPS = 6, LEADS = 12, HOLES = 2, TRAINS = 6;
/** vec4s a region takes: head (4), coast's waves, trains; a field also its leads (3 each) and openings. */
export const LAKE_STRIDE = 4 + WARPS + TRAINS, FIELD_STRIDE = LAKE_STRIDE + LEADS * 4 + HOLES;
/** The block's layout (vec4 indexes): the view, the eye, the camera's axes (body frame), the star, the colors, the liquid; then the regions. */
export const LH = { VIEW: 0, EYE: 1, FWD: 2, RGT: 3, UPC: 4, UP: 5, SUN: 6, SKY: 7, HAZE: 8, DEEP: 9, KD: 10, FR: 11, REG: 12 };
export const LAKES_N = LH.REG + Math.max(MAX_LAKES * LAKE_STRIDE, MAX_FIELDS * FIELD_STRIDE);
export const LAKES_FLOATS = LAKES_N * 4;

/**
 * The plan for a frame, or null where there is nothing to draw: c: { body, eyeB (body-fixed km), fB, rB, uB (the camera's axes), Lb (toward the star), mt (s), sky, hazeC (0..255), hor (km), atmo },
 * view { W, H, focal }. Returns { regions, kind } and fills out.
 */
export function planLakes(c, view, out = new Float32Array(LAKES_FLOATS)) {
  const body = c.body;
  if (!isLakeWorld(body)) return null;
  const el = Math.hypot(...c.eyeB) || 1, up = c.eyeB.map((v) => v / el), Rm = body.R * 1000;
  const field = body.b.authored === 'kelvaris', level = field ? FREEBOARD_M : 0, h = (el - body.R) * 1000 - level;
  if (!(h > 0.02)) return null; // (under the surface: nothing seen from there yet)
  const horizon = Math.sqrt(2 * Rm * h + h * h);
  const near = regionsOf(body).map((G) => ({ G, d: Math.acos(Math.max(-1, Math.min(1, up[0] * G.c[0] + up[1] * G.c[1] + up[2] * G.c[2]))) * Rm - G.reach }))
    .filter((r) => r.d < horizon + 5000).sort((a, b) => a.d - b.d).slice(0, field ? MAX_FIELDS : MAX_LAKES);
  if (!near.length) return null;
  const put = (j, a = 0, b = 0, d = 0, e = 0) => { const k = j * 4; out[k] = a; out[k + 1] = b; out[k + 2] = d; out[k + 3] = e; };
  const L = liquidOf(body), dt = (v) => v[0] * up[0] + v[1] * up[1] + v[2] * up[2];
  out.fill(0);
  put(LH.VIEW, view.W, view.H, view.focal, (c.mt || 0) % 10000);
  put(LH.EYE, h, Rm + level, c.hor || 10, c.atmo || 0);
  put(LH.FWD, ...c.fB, near.length); put(LH.RGT, ...c.rB, field ? 1 : 0); put(LH.UPC, ...c.uB, THIN_M);
  put(LH.UP, ...up, FREEBOARD_M); put(LH.SUN, ...c.Lb, Math.max(0, Math.min(1, (dt(c.Lb) + 0.08) / 0.4)));
  const sk = c.sky || [8, 10, 14], hz = c.hazeC || sk;
  put(LH.SKY, sk[0], sk[1], sk[2], c.atmo ? 1 : 0); put(LH.HAZE, hz[0], hz[1], hz[2], 0);
  put(LH.DEEP, ...L.deep, 0); put(LH.KD, ...L.Kd, 0); put(LH.FR, L.F0, L.rough ? L.rough.F90 : 0.9, 0, 0);
  const stride = field ? FIELD_STRIDE : LAKE_STRIDE;
  near.forEach(({ G }, i) => {
    const b = LH.REG + i * stride;
    // the eye's own place on the region's plane (lakes.js planeOf), and its middle's: the card works from the eye in meters
    const x0 = Rm * dt(G.e), y0 = Rm * dt(G.n);
    put(b, ...G.e, x0); put(b + 1, ...G.n, y0); put(b + 2, G.r, G.reach, G.trains.length, G.wind.Hs);
    put(b + 3, G.wind.U, G.wind.dir, G.leads.length, G.holes.length);
    for (let k = 0; k < WARPS; k++) { const w = G.warp[k]; if (w) put(b + 4 + k, ...w); }
    G.trains.slice(0, TRAINS).forEach((t, k) => {
      // (the phase at the eye now, in float64: the card adds only its offset from the eye)
      let p = (t.kx * x0 + t.ky * y0 + t.phi - ((t.omega * (c.mt || 0)) % TAU)) % TAU;
      if (p < 0) p += TAU;
      put(b + 4 + WARPS + k, t.kx, t.ky, p, t.a);
    });
    G.leads.forEach((l, k) => {
      const q = b + LAKE_STRIDE + k * 4;
      put(q, l.px, l.py, l.ux, l.uy); put(q + 1, l.half, l.hw, l.wk, l.wp); put(q + 2, l.fk, l.fp, l.w1[0], l.w1[1]); put(q + 3, l.w1[2], l.w2[0], l.w2[1], l.w2[2]);
    });
    G.holes.forEach((H, k) => put(b + LAKE_STRIDE + LEADS * 4 + k, H.x, H.y, H.r, 0));
  });
  return { regions: near.length, field };
}
