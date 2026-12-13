// A black hole on the graphics card (the RENDERER row's GPU: src/render/gpu/): what its shader reads. Pure, so it's tested
// in Node: the shader is gpu-hole-glsl.js's, the WebGL2 calls gpu-hole-draw.js's, and render-post.js's holeOnCard hands the
// hole over (render.js exotic) and draws it as ever where the card can't.
//
// The card draws the whole hole in one pass over its box: the lens (the picture drawn so far, bent), the shadow and its
// depth, the photon ring, the gas traced through the bent light for every pixel (the processor's grid of cells, a few rows
// a frame, is why its disk smears while the view turns), the flares and the hot spot, and the two jets (the far one before
// the lens, the near one after). A frame's numbers are made here in float64 from what the processor's makeView already
// worked out (the flares and the hot spot on their fixed schedules: accretion.js flaresAt, hotSpotAt), and handed over as one block.
import { jetAt, jetCurve, reachOf } from './accretion.js';
import { HOLE_FLOATS, MAX_FLARES, JET_POINTS, JET_CHUNK, JET_CHUNKS, HEAD } from './gpu-hole-glsl.js';
import { COMP_VEC4 } from './accretion.js';

export { HOLE_FLOATS, MAX_FLARES, JET_POINTS, JET_CHUNK, JET_CHUNKS, HEAD };
/** The floats of one flare in makeView's V.FA (FL), and the vec4s of the block each takes. */
export const FLARE_FLOATS = 12;
/** Where each part starts in the block (vec4s): the flares, the curves' headers and boxes, their chunks and their points. */
export const AT = { flares: HEAD, hdr: HEAD + MAX_FLARES * 3, box: HEAD + MAX_FLARES * 3 + 4, chunks: HEAD + MAX_FLARES * 3 + 8, points: HEAD + MAX_FLARES * 3 + 8 + 4 * JET_CHUNKS, comp: HEAD + MAX_FLARES * 3 + 8 + 4 * JET_CHUNKS + 4 * JET_POINTS };

const TAU = Math.PI * 2;
/** How far a jet's splats reach round the curve: the processor's d² > 6.8 cut, in widths. */
const SPLAT_REACH = Math.sqrt(6.8);

/**
 * What the card needs to know of a hole this frame, apart from the gas's view V (makeView's, or null for a lone hole): its
 * place (cx, cy, the lens L, in pixels), its depth iz and the nearest depth that's bent (izNear), the time t, whether it has
 * jets, and the picture's size. Returns { box: the hole's lens box [x0, y0, x1, y1] (the lens's source held to it), draw:
 * the box the pass covers (the lens's and the jets'), curves: the jets' curves (accretion.js jetCurve), shadow, rsPx,
 * reach }, or null where nothing of it is on the picture.
 */
export function planHole({ W, H, cx, cy, L, iz, izNear, t, V, jets }) {
  // (the lens reaches 3.2 L; the box and the pass reach as far as the gas does, past it where the hole has a companion star)
  const shadow = L * 0.42, rsPx = shadow / 2.598076211353316, reach = L * 3.2, greach = V && V.cp ? Math.max(reach, reachOf(V) * rsPx) : reach;
  const x0 = Math.max(0, Math.floor(cx - reach)), x1 = Math.min(W - 1, Math.ceil(cx + reach)), y0 = Math.max(0, Math.floor(cy - reach)), y1 = Math.min(H - 1, Math.ceil(cy + reach));
  const curves = [];
  if (V && jets) for (const sg of [1, -1]) curves.push(jetCurve(V, cx, cy, rsPx, sg));
  const polys = curves.map((c) => jetPolylines(c, rsPx, t));
  let [bx0, by0, bx1, by1] = [x0, y0, x1, y1];
  const lensOn = x0 <= x1 && y0 <= y1;
  if (!lensOn) [bx0, by0, bx1, by1] = [W, H, -1, -1];
  if (greach > reach) { // (a companion star out past the lens: the gas's own box)
    bx0 = Math.min(bx0, Math.max(0, Math.floor(cx - greach))); by0 = Math.min(by0, Math.max(0, Math.floor(cy - greach)));
    bx1 = Math.max(bx1, Math.min(W - 1, Math.ceil(cx + greach))); by1 = Math.max(by1, Math.min(H - 1, Math.ceil(cy + greach)));
  }
  for (const P of polys.flat()) {
    if (!P.box) continue;
    bx0 = Math.min(bx0, Math.max(0, Math.floor(P.box[0]))); by0 = Math.min(by0, Math.max(0, Math.floor(P.box[1])));
    bx1 = Math.max(bx1, Math.min(W - 1, Math.ceil(P.box[2]))); by1 = Math.max(by1, Math.min(H - 1, Math.ceil(P.box[3])));
  }
  if (bx0 > bx1 || by0 > by1) return null;
  return { W, H, cx, cy, L, iz, izNear, t, V, box: lensOn ? [x0, y0, x1, y1] : [W, H, -1, -1], draw: [bx0, by0, bx1, by1], curves, polys, shadow, rsPx, reach, greach, reachB: V ? reachOf(V) : 0 };
}

/**
 * A jet's two images as the card's four curves' worth of points: for each, JET_POINTS points (x, y, s, b: x < -1e8 where the
 * shadow hides the point), a circle round each chunk of JET_CHUNK stretches that holds every splat of it (padded by what a
 * splat reaches at its widest there), and the box of them all (null when none is on the picture).
 */
export function jetPolylines(curve, rsPx, t) {
  const out = [];
  for (let w = 0; w < 2; w++) {
    const X = w ? curve.X2 : curve.X, Y = w ? curve.Y2 : curve.Y, pts = [];
    for (let i = 0; i < JET_POINTS; i++) {
      const ok = Number.isFinite(X[i]) && Number.isFinite(Y[i]);
      pts.push(ok ? [X[i], Y[i], curve.S[i], Number.isFinite(curve.B1[i]) ? curve.B1[i] : 0] : [-1e9, 0, curve.S[i], 0]);
    }
    const chunks = [];
    let box = null;
    for (let c = 0; c < JET_CHUNKS; c++) {
      const a = c * JET_CHUNK, b = Math.min(JET_POINTS - 1, a + JET_CHUNK);
      let xa = Infinity, ya = Infinity, xb = -Infinity, yb = -Infinity, wmax = 0.8;
      for (let i = a; i <= b; i++) {
        if (pts[i][0] < -1e8) continue;
        xa = Math.min(xa, pts[i][0]); xb = Math.max(xb, pts[i][0]); ya = Math.min(ya, pts[i][1]); yb = Math.max(yb, pts[i][1]);
        // (the widest the splats are here: the width at this s, times the direct image's stretch (at most 2.6) )
        wmax = Math.max(wmax, jetAt(curve.S[i], t, curve.near).width * rsPx * (w ? 1 : 2.6));
      }
      if (xa > xb) { chunks.push([-1e9, 0, 0]); continue; }
      const pad = SPLAT_REACH * wmax + 1, mx = (xa + xb) / 2, my = (ya + yb) / 2, r = Math.hypot(xb - xa, yb - ya) / 2 + pad;
      chunks.push([mx, my, r]);
      box = box ? [Math.min(box[0], xa - pad), Math.min(box[1], ya - pad), Math.max(box[2], xb + pad), Math.max(box[3], yb + pad)] : [xa - pad, ya - pad, xb + pad, yb + pad];
    }
    out.push({ w, near: curve.near, sinp: curve.sinp, sinPsi: Math.sin(curve.psi), pts, chunks, box });
  }
  return out;
}

/**
 * A planned hole as the shader's block reads it (std140: vec4s), into out (a Float32Array of HOLE_FLOATS; the tests pass
 * a Float64Array, to see it before the cast). grid: the processor's grid of one-pixel cells emulated (for the parity page),
 * not every pixel's own ray. The head (vec4 by vec4):
 *   [0] W, H, flares, grid               [1] cx, cy, L, reach            [2] shadow, rs in pixels, iz, izNear
 *   [3] the lens's box                   [4] t·2 round a turn, exposure, ring, ring width
 *   [5] rIn, rOut, kappa, beam           [6] pmix, hr, kh, edge          [7] outer, gapC, xs, xo
 *   [8] p2, flares on, reach in rs, gas  [9] cn, nx, ny, spin            [10] c1, c2, x1, x2
 *   [11] y1, y2, tA, tB                  [12] wA, sx, sy, sk             [13] the hot spot x, y, 2s², 2z²
 *   [14] its amplitude, temperature, on, the jets' knots' turn           [15] jets before the lens, after it, the gas's reach in pixels
 * then each flare (V.FA's twelve in three), each curve's header (points, near, sinp, sin psi) and box, the circles of its
 * chunks, its points, and the companion star's COMP_VEC4 vec4s (V.cp: all zero, off, for a hole without one).
 */
export function packHole(plan, grid = false, out = new Float32Array(HOLE_FLOATS)) {
  out.fill(0);
  const V = plan.V, P = V && V.P, put = (i, a = 0, b = 0, c = 0, d = 0) => { const k = i * 4; out[k] = a; out[k + 1] = b; out[k + 2] = c; out[k + 3] = d; };
  const nfl = V ? Math.min(MAX_FLARES, V.nfl) : 0;
  put(0, plan.W, plan.H, nfl, grid ? 1 : 0);
  put(1, plan.cx, plan.cy, plan.L, plan.reach);
  put(2, plan.shadow, plan.rsPx, plan.iz || 0, plan.izNear || 0);
  put(3, ...plan.box);
  put(4, (plan.t * 2) % TAU, P ? P.expo : 2.2, P ? P.ring : 0, P ? (P.ringW || 0.045) : 0.045);
  if (V) {
    put(5, P.rIn, P.rOut, P.kappa, P.beam); put(6, P.pmix, P.hr, P.kh, P.edge); put(7, P.outer, P.gapC, P.xs, P.xo);
    put(8, P.p2, P.flares ? 1 : 0, plan.reachB, 1);
    put(9, V.cn, V.nx, V.ny, V.sw); put(10, V.c1, V.c2, V.x1, V.x2); put(11, V.y1, V.y2, V.tA, V.tB); put(12, V.wA, V.sx, V.sy, V.sk);
    const s = V.spot;
    put(13, s ? s.x : 0, s ? s.y : 0, s ? s.s2 : 1, s ? s.z2 : 1);
    put(14, s ? s.amp : 0, s ? s.tl : 0, s ? 1 : 0, (plan.t / 3.2) % 1);
    for (let f = 0; f < nfl; f++) for (let k = 0; k < 3; k++) put(AT.flares + f * 3 + k, V.FA[f * FLARE_FLOATS + k * 4], V.FA[f * FLARE_FLOATS + k * 4 + 1], V.FA[f * FLARE_FLOATS + k * 4 + 2], V.FA[f * FLARE_FLOATS + k * 4 + 3]);
  } else put(14, 0, 0, 0, (plan.t / 3.2) % 1);
  let far = 0, near = 0;
  plan.polys.forEach((pair, ji) => pair.forEach((poly, w) => {
    const q = ji * 2 + w;
    put(AT.hdr + q, JET_POINTS, poly.near ? 1 : 0, poly.sinp, poly.sinPsi);
    if (poly.near) near = 1; else far = 1;
    put(AT.box + q, ...(poly.box || [1e9, 1e9, -1e9, -1e9]));
    poly.chunks.forEach((c, k) => put(AT.chunks + q * JET_CHUNKS + k, c[0], c[1], c[2]));
    poly.pts.forEach((p, i) => put(AT.points + q * JET_POINTS + i, ...p));
  }));
  put(15, far, near, plan.greach || plan.reach || 0);
  // the companion star and its stream: the view's own COMP_VEC4 vec4s (accretion.js companionView), as they are
  if (V && V.cp) for (let i = 0; i < COMP_VEC4 * 4; i++) out[AT.comp * 4 + i] = V.cp[i];
  return out;
}

