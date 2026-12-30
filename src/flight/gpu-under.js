// The underwater view on the graphics card (card only; gpu-under-glsl.js shades it, gpu-under-draw.js draws it): the picture as an eye UNDER a world's sea sees it, one full-screen pass laid over the frame by its depth.
// The near ground's mesh continues under the water as a real seabed (gpu-ground.js crispVerts, world3d.js bedDepthM); this is the water between that floor and the eye.
//   - UNDER THE WAVES, NOT THE MEAN LEVEL: the eye is under the water when it is under the sea's surface where it is NOW (sea.js seaSample at the mission's time: the trains and the wind sea's biggest waves, what the
//     flight floats on), so a trough is air and a crest over the eye is water. The camera is a lens in a small dome (DOME m): where the surface cuts the dome the frame is split along the line the waves draw across
//     it (each pixel's own start on the dome above or below the surface there), with a thin meniscus, so a camera crossing the surface never flickers between the two views; an eye clear of the dome's reach
//     either way is wholly above (nothing drawn: planUnder returns null, the frame untouched to the byte) or wholly under.
//   - THE SURFACE FROM BELOW: a ray from under the water meets the WAVES (the sixteen biggest of the sea there, the same trains and wind waves, laid out round the eye; a capillary ripple on top): a waving mirror,
//     total internal reflection outside Snell's window (the water under it, darker looking down), the sky and the star refracted in through the window (48.6 degrees round each facet's normal, Fresnel's share),
//     the star's disc and glow broken up by the facets, a caustic shimmer where the light focuses.
//   - THE WATER: each ray's light by the single scatter of the light at its depths (the star's and the sky's by exp(-Kd z), the beam's by exp(-c t): red first, then a blue-green fade, toward the water's own color),
//     the water's color the world's (its liquid, its type, its palette's shallows; murkier and greener over a shallow floor), and no light at all below the depth the blue's share is gone (the deep is pitch black).
//   - THE SEABED AND WHAT STANDS IN THE WATER: the frame's own pixels fogged by the path to them, and lit by caustics where the star's light came down through the waves above them: a sharp moving net near the
//     surface, softer and fainter deeper, gone by about thirty meters, on faces turned to the light (the face's normal from the frame's depth).
//   - LIGHT SHAFTS: a few samples a ray, the star's light through a moving caustic net at the surface above each sample, scattered toward the eye, fading with the depth.
// Deterministic (the mission's time alone), nothing read back. Pure: tested in Node (tests/seabed.test.mjs, tests/underwater-view.test.mjs).
import { v3, SEA_H } from './world3d.js';
import { liquidOf } from './liquid.js';
import { seaSample, seaMaxM, anchorsAt, planeXY, oceanOf, openFactor, phaseNow } from './sea.js';
import { phasorsOf } from './sea-fft.js';
import { PHYS_K } from './sea-fft.js';
import { isLakeWorld } from './lakes.js';

/** How many of the sea's waves the shader sums for the surface seen from below. */
export const NWAVE = 16;
/**
 * The block's layout (vec4 indexes), the card's `uU`: the view, the eye (its height over the mean level and over the waves, the dome), the world's up and a horizontal pair in the camera's axes, the star in that frame,
 * the sky, the water's color (and the eight tallest waves' sum at the eye) and optics, the sea at the eye (its slope, the sixteen waves' sum there, their reach), the star's light bent into the water, and the waves.
 */
export const UH = { VIEW: 0, EYE: 1, UP: 2, EA: 3, NO: 4, SUN: 5, SKY: 6, WAT: 7, KD: 8, KC: 9, SEA: 10, LW: 11, WV: 12 };
/** (the oceans rework) the particles' lattice: the eye's body-fixed meters wrapped by PART_WRAP and their amount, the camera's axes in the body's frame; the lamps (UNDER_LAMPS): each its place and range, its way
 * and the cosine of its cone's edge, its color and strength, in the camera's axes (forward, right, up) and meters from the eye. */
Object.assign(UH, { PEYE: UH.WV + NWAVE, PF: UH.WV + NWAVE + 1, PR: UH.WV + NWAVE + 2, PU: UH.WV + NWAVE + 3, LAMP: UH.WV + NWAVE + 4 });
export const UNDER_LAMPS = 2;
UH.N = UH.LAMP + 3 * UNDER_LAMPS;
/** The particles' cell (m) and the wrap of the eye's place (a whole number of cells, so the lattice never jumps). */
export const PART_CELL = 1.25, PART_WRAP = 1000;
export const UNDER_FLOATS = UH.N * 4;
/** The lens's dome (m): the frame splits where the surface crosses it. */
export const DOME = 0.18;
/** Water's index (the window's half-angle: asin(1 / 1.333), 48.6 degrees). */
const N_W = 1.333;

/**
 * The water's optics by world: the beam attenuation kc (per m: red goes in meters, blue in tens), the diffuse attenuation kd the light at depth fades by, and the color of the water's own scatter (255 scale).
 * pal: the world's palette (celestial.js typePalette: its shallows' color tints the scatter, against the palette the constants were set for), floorM: the water's depth under the eye (m; a shallow floor
 * stirs the water: murkier and greener, Jerlov's coastal types against the open ocean's). Water's constants unchanged where neither is given.
 */
export function waterOf(body, pal = null, floorM = null) {
  const L = liquidOf(body);
  if (L.id !== 'water') return { kc: L.Kd.map((k) => k * 1.2), kd: L.Kd, scatter: L.deep.map((c) => c * 3) };
  const ww = body && (body.type === 'water_world' || (body.b && body.b.type === 'water_world'));
  let kc = ww ? [0.24, 0.04, 0.02] : [0.3, 0.05, 0.028];
  let kd = ww ? [0.2, 0.032, 0.01] : [0.24, 0.04, 0.014];
  let scatter = ww ? [30, 150, 190] : [44, 150, 172];
  if (pal && pal.shallow) {
    const ref = ww ? [60, 120, 160] : [50, 110, 150]; // (the generated palettes' shallows, celestial.js typePalette: the constants above are theirs)
    scatter = scatter.map((c, i) => c * Math.min(1.6, Math.max(0.5, pal.shallow[i] / ref[i])) ** 0.7);
  }
  if (floorM != null && floorM >= 0) {
    const tb = Math.exp(-floorM / 9) * (ww ? 0.35 : 0.7); // (most at the beach, a tenth of that at 20 m, nothing past 60)
    kc = kc.map((k) => k * (1 + 1.6 * tb) + 0.05 * tb);
    kd = kd.map((k) => k * (1 + 0.8 * tb));
    scatter = scatter.map((c, i) => c * (1 + tb * [0.15, 0.1, -0.2][i]));
  }
  return { kc, kd, scatter };
}

const SS = {}, AN = [], XY = [0, 0];
/**
 * The sea's biggest waves round a body-fixed direction at mission time mt, laid out on the local horizontal pair (e, n): [{ ke, kn (rad/m), a (m), ph (rad, the phase at the direction) }], NWAVE at most,
 * the tallest first and the steepest kept: the swell's trains and the wind sea's spectrum's top waves (sea.js seaSample's), each by its anchor's weight and the depth's cut. A lake world's: none.
 */
export function wavesAt(body, nB, mt, e, n, depth = 1e4) {
  if (isLakeWorld(body)) return [];
  const all = [];
  for (const { A, w } of anchorsAt(body, nB, AN)) {
    planeXY(A, nB, XY);
    const x = XY[0], y = XY[1], lin = openFactor(body, A, depth);
    const lay = (kx, ky, a, ph) => {
      const k3 = [kx * A.e[0] + ky * A.n[0], kx * A.e[1] + ky * A.n[1], kx * A.e[2] + ky * A.n[2]];
      let p = (kx * x + ky * y + ph) % (2 * Math.PI); if (p < 0) p += 2 * Math.PI;
      all.push({ ke: v3.dot(k3, e), kn: v3.dot(k3, n), a, ph: p, k: Math.hypot(kx, ky) });
    };
    for (const t of A.trains) lay(t.kx, t.ky, t.a * w * lin, phaseNow(t, mt));
    if (lin > 0) {
      const O = oceanOf(A);
      for (let c = 0; c < O.cascades.length; c++) {
        const T = phasorsOf(O.cascades[c].topWaves(PHYS_K[c]), mt);
        for (let q = 0; q < Math.min(T.n, 24); q++) lay(T.kx[q], T.ky[q], 2 * Math.hypot(T.pr[q], T.pi[q]) * w * lin, Math.atan2(T.pi[q], T.pr[q]) + Math.PI / 2);
      }
    }
  }
  const tall = [...all].sort((p, q) => q.a - p.a || p.k - q.k).slice(0, NWAVE - 4);
  const steep = all.filter((o) => !tall.includes(o)).sort((p, q) => q.a * q.k - p.a * p.k || p.k - q.k).slice(0, 4);
  return [...tall, ...steep].filter((o) => o.a > 1e-4);
}

/**
 * The plan for a frame, or null where the eye is not under the sea nor near enough its surface for the dome to touch it. c: { body, eyeB (body-fixed km), fB, rB, uB (the camera's axes in the body's frame),
 * Lb (toward the star, body frame), skyC, atmo, t (s: the shimmer's clock), mt (the mission's time: the waves'; without it the sea is taken as flat at its mean level), pal (the world's palette), floorM
 * (the water's depth under the eye, m) }, view { W, H, focal }. The block is packed into out.
 */
export function planUnder(c, view, out = new Float32Array(UNDER_FLOATS)) {
  const body = c.body;
  if (!body || !body.seas) return null;
  const el = Math.hypot(c.eyeB[0], c.eyeB[1], c.eyeB[2]) || 1, hE = (el - body.R - SEA_H) * 1000;
  const up = [c.eyeB[0] / el, c.eyeB[1] / el, c.eyeB[2] / el];
  const wavy = c.mt != null;
  if (hE > 100) return null; // (no sea raises a wave this tall: not asked)
  if (hE > (wavy ? seaMaxM(body, up) : 0) + DOME * 3 + 0.2) return null; // (well over the tallest wave the sea there can raise: not asked)
  const s = wavy ? seaSample(body, up, c.mt, SS) : { h: 0, he: 0, hn: 0 };
  const grad = Math.hypot(s.he, s.hn), U = wavy ? windOf(body, up) : 0, ripA = 0.012 + 0.003 * Math.min(U, 20);
  const hW = hE - s.h, reach = DOME * (1 + grad) + ripA * 2 + 0.03;
  if (hW > reach) return null; // (the dome clear of the water: the frame is the air's, untouched)
  const straddle = hW > -reach;
  let e = v3.cross(up, Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
  e = v3.norm(e);
  const n = v3.cross(up, e), dot = v3.dot, put = (j, a = 0, b = 0, d = 0, g = 0) => { const k = j * 4; out[k] = a; out[k + 1] = b; out[k + 2] = d; out[k + 3] = g; };
  const comp = (v) => [dot(v, c.fB), dot(v, c.rB), dot(v, c.uB)];
  out.fill(0);
  put(UH.VIEW, view.W, view.H, view.focal, c.t || 0);
  put(UH.EYE, hE, body.R * 1000, hW, straddle ? DOME : 0);
  put(UH.UP, ...comp(up)); put(UH.EA, ...comp(e)); put(UH.NO, ...comp(n));
  const L = c.Lb, sunUp = dot(L, up), day = Math.max(0, Math.min(1, (sunUp + 0.08) / 0.4));
  put(UH.SUN, dot(L, e), dot(L, n), sunUp, day);
  const sk = c.skyC || [90, 130, 200];
  put(UH.SKY, sk[0], sk[1], sk[2], c.atmo ? 1 : 0);
  const W = waterOf(body, c.pal || null, c.floorM ?? null);
  put(UH.KD, ...W.kd, 0); put(UH.KC, ...W.kc, 0);
  // the sea at the eye: its slope on (e, n) (the dominant anchor's plane axes turned into them), the shader's waves' own sum at the eye (so its surface passes through the sea's height there), their reach
  const waves = wavy ? wavesAt(body, up, c.mt, e, n, s.depth ?? 1e4) : [];
  let sum0 = 0, sum8 = 0, amp = 0;
  waves.forEach((w, i) => { put(UH.WV + i, w.ke, w.kn, w.a, w.ph); sum0 += w.a * Math.sin(w.ph); if (i < 8) sum8 += w.a * Math.sin(w.ph); amp += w.a; });
  put(UH.WAT, ...W.scatter, sum8); // (the eight tallest's own sum at the eye: the shader's search along a ray takes those)
  let ge = 0, gn = 0;
  if (wavy && !isLakeWorld(body)) {
    const A0 = anchorsAt(body, up, AN)[0].A, g3 = v3.add(v3.mul(A0.e, s.he), v3.mul(A0.n, s.hn));
    ge = dot(g3, e); gn = dot(g3, n);
  }
  put(UH.SEA, ge, gn, sum0, amp + ripA);
  // the star's light once it is in the water: bent toward the vertical (Snell), as a direction toward where it came from
  const se = Math.sqrt(Math.max(0, 1 - sunUp * sunUp)) / N_W, ce = Math.sqrt(Math.max(0, 1 - se * se)), hl = Math.hypot(dot(L, e), dot(L, n)) || 1;
  put(UH.LW, (dot(L, e) / hl) * se, (dot(L, n) / hl) * se, ce, ripA);
  // the particles (marine snow): their lattice is the world's (the eye's body-fixed meters, wrapped by a whole number of cells), so they stand still in the water and pass as the eye moves
  if (c.eyeM) {
    const wr = (x) => ((x % PART_WRAP) + PART_WRAP) % PART_WRAP;
    put(UH.PEYE, wr(c.eyeM[0]), wr(c.eyeM[1]), wr(c.eyeM[2]), c.particles ?? 1);
    put(UH.PF, ...c.fB); put(UH.PR, ...c.rB); put(UH.PU, ...c.uB);
  }
  // the lamps (a vehicle's own: what lights the deep), eye-relative meters and ways in the body's frame, into the camera's axes
  const lamps = (c.lamps || []).slice(0, UNDER_LAMPS);
  lamps.forEach((l, i) => {
    const j = UH.LAMP + 3 * i, d = v3.norm(l.d), col = l.color || [1, 0.96, 0.88];
    put(j, ...comp(l.p), l.range || 60); put(j + 1, ...comp(d), Math.cos(l.cone ?? 0.45)); put(j + 2, col[0], col[1], col[2], l.k ?? 1);
  });
  return { hE, hW, depth: Math.max(0, -hW), straddle, day, sunUp, waves: waves.length, lamps: lamps.length };
}

/**
 * What a camera or a craft at a place in a world's sea sees and is in (the interface for the navigation and the HUD, docs/oceans/rework/README.md): body, eyeB (the body-fixed place, km), mt (the mission's
 * time). Pure and cheap (one seaSample): no card. Returns null where the world has no sea; else { under (below the waves over it now), depthM (m under the waves, negative over them), surfaceM (the waves'
 * height over the mean sea there, m), meanDepthM (under the mean sea), floorM (the water's depth under it to the seabed, m, or null), light ([r, g, b]: the share of the surface's daylight left at that
 * depth, the star's elevation aside), dark (past the depth where no daylight is left: only lamps light it), blackDepthM, visibilityM (how far a dark object can be made out, by the beam's green
 * attenuation: about 4 / c), color ([r, g, b] 0..255: the water's own color there) }.
 */
export function underwaterView(body, eyeB, mt, opts = {}) {
  if (!body || !body.seas) return null;
  const el = Math.hypot(eyeB[0], eyeB[1], eyeB[2]) || 1, hE = (el - body.R - SEA_H) * 1000, up = [eyeB[0] / el, eyeB[1] / el, eyeB[2] / el];
  const near = hE < seaMaxM(body, up) + 1;
  const s = near ? seaSample(body, up, mt, SS) : { h: 0 };
  const depthM = s.h - hE, floorM = opts.floorM ?? null;
  const W = waterOf(body, opts.pal || null, floorM), z = Math.max(0, depthM), black = blackDepthM(W.kd);
  const fade = z <= black * 0.8 ? 1 : z >= black ? 0 : 1 - ((z - black * 0.8) / (black * 0.2)) ** 2 * (3 - 2 * ((z - black * 0.8) / (black * 0.2)));
  const light = W.kd.map((k) => Math.exp(-k * z) * fade);
  return { under: depthM > 0, depthM, surfaceM: s.h, meanDepthM: -hE, floorM, light, dark: z >= black, blackDepthM: black, visibilityM: 4 / W.kc[1], color: W.scatter.map((c, i) => c * light[i]) };
}
/** The wind over the sea at a direction (m/s: the anchor's sea state's), for the ripple's strength. */
function windOf(body, nB) {
  if (isLakeWorld(body)) return 2;
  const a = anchorsAt(body, nB, AN)[0];
  return (a && a.A.st && a.A.st.U) || 6;
}

/** The Snell window's half-angle (rad) for water of index 1.333, the cosine of it where the sky shows through. */
export const SNELL = Math.asin(1 / N_W);
/** The depth (m) below which no light of the star's or the sky's is left in the water (the blue's share under 1/1024 of the surface's): the deep is pitch black past it. */
export const blackDepthM = (kd) => Math.log(1024) / Math.max(1e-4, Math.min(...kd));
