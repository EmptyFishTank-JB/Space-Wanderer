// A race's effects on the graphics card, stage 4 of the races on the GPU (src/flight/gpu-fx-glsl.js, gpu-fx-draw.js; the ground's own pools and shadows in gpu-ground*.js; the racers' shadows and the belt haze
// in src/render/gpu/post-gl.js). What is here is the plan, pure data, importable in Node and tested there (tests/gpu-fx.test.mjs):
//
//   FxList    the frame's particles as they are in the WORLD: a disc (a puff of dust or spray, a burn's glow) at a point with a radius in meters, a segment (a streak of the air, a fleck of the ground, a wake's
//             line) between two points, each as eye-relative meters (float64 here, float32 on the card). The processor projected and rasterized each of them pixel by pixel (render.js plumes(), speedcues.js), and
//             recorded the pixels for the card to replay (BlendList): the picture's size and the camera were in every record. Now the card projects them itself, from the camera's axes in a uniform, so
//             nothing here is 320 x 180 and a second eye (a headset's) is another uniform; the card lays them in by the frame's depth. `toBlend` is the processor's own projection, kept for the frame that must come
//             back before the card has laid them in (a trip to the processor, a card lost under a frame): the same pixels as before, by the same arithmetic.
//   beltGain  one belt-haze pixel's added light (render.js beltHaze's loop; the card's shader is this).
//   FX        the limits the card's drawer keeps.
//
// Gate: `gpuFxWanted` (src/render/gpu/context.js): RENDERER on GPU and a real card; `?gpufx=1` asks for it on a software one. Off, every drawer is the processor's, byte for byte as before.

import { SMOKE } from './race-smoke.js';
import { TRAIL } from './engine-trail.js';
/** The card's limits: particles a frame (more are dropped, nearest first kept by the order they were recorded in). */
export const FX = { discs: 12000, lines: 8000, rings: 600, floats: 12, ringFloats: 16, smoke: SMOKE.max * 2, lamps: 8 };
/**
 * The lamps' occlusion test (docs/lamp-occlusion/README.md): a halo is laid only as much as its lamp's own point is seen, tested against the frame's depth at the lamp's pixel (a 3 x 3 tent of
 * taps a game pixel apart, weighted by where the point falls between them, so a lamp sliding behind an edge fades instead of popping). A tap sees the lamp where nothing stands nearer than the lamp
 * by more than the margin m0 + size * mSize + px game pixels' footprint at the lamp's distance (the lamp's own polygon, the hull round it seen at a slant), and none where something stands nearer by
 * twice that. on: false is the game as it was, the survey ship's halos from the marker's mesh included (render.js modelMeshOf; a switch for before and after pictures).
 */
export const HALO_OCC = { on: true, m0: 0.4, mSize: 1, px: 1.5 };
/**
 * How much of a lamp is seen (0..1): izAt(x, y) the frame's depth (1 / z, m; 0 or less: nothing there) at a pixel (clamped to the picture by the caller), (cx, cy) the lamp's point on the picture,
 * z its distance along the view (m), size its half width (m), focal the lens' focal length in render pixels, scale the render scale. The card's disc shader is this (gpu-fx-glsl.js DISC_VS).
 */
export function haloSeen(izAt, cx, cy, z, size, focal, scale) {
  const st = Math.max(1, Math.round(scale)), m = HALO_OCC.m0 + size * HALO_OCC.mSize + (HALO_OCC.px * z * scale) / focal;
  const bx = Math.floor(cx / st) * st, by = Math.floor(cy / st) * st;
  let sum = 0, seen = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const tx = bx + i * st + st * 0.5, ty = by + j * st + st * 0.5, w = Math.max(0, 1.5 - Math.abs(tx - cx) / st) * Math.max(0, 1.5 - Math.abs(ty - cy) / st);
    if (w <= 0) continue;
    const iz = izAt(Math.floor(tx), Math.floor(ty)), zs = iz > 0 ? 1 / iz : 1e9;
    sum += w; seen += w * Math.min(1, Math.max(0, (zs - (z - 2 * m)) / m));
  }
  return sum > 0 ? seen / sum : 1;
}
/**
 * The particles' discs (a plume's stream, a lamp's halo, a puff) on the float frame (frame.js colorMode 'hdr'; docs/lamp-occlusion/README.md): screen: true lays them as light that saturates,
 * dst + src (1 - dst) (a stack of them nears white and stops there, as on the byte frame, where the sum is clamped at white), not added past it: thirty overlapping discs of a thruster's stream
 * summed to several times white in the frame's gamma values and the glare (hdr-look.js) made a blob the size of the ship and a long cross of them, and a lamp's halo over its own polygon made
 * every nav light and canister beacon a starburst. The light above white is then only what is: the star, a near beacon's own face. false: as before (a switch for before and after pictures).
 */
export const GLOW_HDR = { screen: true };
/** The halos' own numbers (render.js halos: the card reads them from here): the floor and ceiling of a halo's radius in render-scale pixels, and its radius from the lamp's size. */
export const HALO = { floor: 2.8, ceil: 8, reach: 0.9, near: 1.5, iz: 1.03, back: 0.5, min: 0.004 };
const NZ_MIX = 0.1; // (m: orbitSeg's near plane, 1e-4 km)

/** The two kinds of particle record, 12 floats each (three vec4). */
export class FxList {
  constructor() {
    this.D = new Float64Array(FX.floats * 256); this.nd = 0; // discs: [dx, dy, dz, rm][r, g, b, amp][zMin, cap, thr, mulK]
    this.L = new Float64Array(FX.floats * 256); this.nl = 0; // lines: [ax, ay, az, fade][bx, by, bz, w][r, g, b, zMin]
    this.Rg = new Float64Array(FX.ringFloats * 64); this.nr = 0; // rings: [cx, cy, cz, alpha][Ax, Ay, Az, dash][Bx, By, Bz, n][r, g, b, zMin]  (a point of it: C + A cos a + B sin a)
    this.S = new Float64Array(FX.floats * 128); this.ns = 0; // smoke: [dx, dy, dz, rm][r, g, b, dens][seed, k, hot, wet]  (race-smoke.js; drawn by the smoke pass: alpha, lit, by depth)
    this.Lp = new Float64Array(2 * 4 * FX.lamps); this.nlp = 0; // lamps that light the smoke: [x, y, z (m from the eye, world axes), range][dx, dy, dz, k] each (race-smoke.js lampGlow)
    this.sun = null; // { dir (world, toward the star), k (0..1: how much the star lights the puffs here) }
    // the drives' trails (engine-trail.js): ribbon spans, TRAIL.floats each, made once: [P0 xyz, aA][P1 xyz, wA][P2 xyz, wB][P3 xyz, aB][r, g, b, kind][uA, uB, zMin, seed] (points eye-relative m)
    this.Rgl = new Float32Array(TRAIL.floats * TRAIL.ribbons.glow); this.ngl = 0; // the glow (added)
    this.Rsm = new Float32Array(TRAIL.floats * TRAIL.ribbons.smoke); this.nsm = 0; // the smoke (lit, laid over)
    this.trailLight = { sun: [0, 0, 1], sunC: [1, 0.97, 0.92, 0], amb: [0.03, 0.035, 0.05], ps: [], fog: [0, 0, 0, 0] }; // (world axes: toward the star, its color and share; the ambient light; the worlds' light [{ D, rgb }]; the fog in a giant's air: its color (0..1) and reach (m), 0 for none)
    this.view = null;
    this.dropped = 0;
  }
  get empty() { return this.nd === 0 && this.nl === 0 && this.nr === 0 && this.ns === 0 && this.ngl === 0 && this.nsm === 0; }
  clear() { this.nd = 0; this.nl = 0; this.nr = 0; this.ns = 0; this.nlp = 0; this.dropped = 0; this.ngl = 0; this.nsm = 0; }
  /** A trail ribbon's span: the offset to write its TRAIL.floats at in Rgl (kind 0, the glow) or Rsm (1, the smoke), or -1 where the frame's are all taken. */
  ribbonSlot(kind) {
    if (kind) { if (this.nsm >= TRAIL.ribbons.smoke) { this.dropped++; return -1; } return this.nsm++ * TRAIL.floats; }
    if (this.ngl >= TRAIL.ribbons.glow) { this.dropped++; return -1; }
    return this.ngl++ * TRAIL.floats;
  }
  /** The racers' lamps for the smoke (render.js o.lamps: { p world km, d, range m, k }): at most FX.lamps kept, the headlamp (a long range) first and then the nearest to the eye. */
  setLamps(lamps) {
    const cam = this.view, a = (lamps || []).filter((l) => l && l.d && l.k > 0 && l.range > 0).map((l) => ({ l, dist: Math.hypot(l.p[0] - cam.p[0], l.p[1] - cam.p[1], l.p[2] - cam.p[2]) * 1000 }));
    a.sort((x, y) => (x.l.range > 100 ? -1e9 : x.dist) - (y.l.range > 100 ? -1e9 : y.dist));
    this.nlp = 0;
    for (const { l, dist } of a.slice(0, FX.lamps)) {
      if (dist > l.range + 400) continue; // (out of any puff's reach of the eye's neighborhood: not worth a slot)
      const o = this.nlp++ * 8, L = this.Lp;
      L[o] = (l.p[0] - cam.p[0]) * 1000; L[o + 1] = (l.p[1] - cam.p[1]) * 1000; L[o + 2] = (l.p[2] - cam.p[2]) * 1000; L[o + 3] = l.range;
      L[o + 4] = l.d[0]; L[o + 5] = l.d[1]; L[o + 6] = l.d[2]; L[o + 7] = l.k;
    }
  }
  /** A puff of smoke: world km P, radius rm (m), color c (0..255), density, noise seed, age share k, heat, wet (spray). The smoke pass draws it alpha-blended with the others sorted back to front. */
  smoke(P, rm, c, dens, seed, k, hot, wet) {
    if (this.ns >= FX.smoke) { this.dropped++; return; }
    if ((this.ns + 1) * FX.floats > this.S.length) { const g = new Float64Array(this.S.length * 2); g.set(this.S); this.S = g; }
    const cam = this.view, o = this.ns++ * FX.floats, S = this.S;
    S[o] = (P[0] - cam.p[0]) * 1000; S[o + 1] = (P[1] - cam.p[1]) * 1000; S[o + 2] = (P[2] - cam.p[2]) * 1000; S[o + 3] = rm;
    S[o + 4] = c[0]; S[o + 5] = c[1]; S[o + 6] = c[2]; S[o + 7] = dens;
    S[o + 8] = seed; S[o + 9] = k; S[o + 10] = hot; S[o + 11] = wet;
  }
  /** The frame's camera: cam { p (world km), f, r, u }, the picture's width and height and the lens' focal length (pixels); scale: the render scale (W / 320), what the halos' floor and ceiling are in. */
  begin(cam, W, H, FOCAL, scale = W / 320) { this.view = { p: cam.p, f: cam.f, r: cam.r, u: cam.u, W, H, FOCAL, scale }; }
  /**
   * A glowing disc, world km P, radius rm meters, color c (0..255), amplitude a, added in where nothing nearer stands (the radial falloff 1 - q of the processor's discs). The rest as the callers
   * keep them: zMin (the nearest it shows at, m), cap (the widest it is drawn, pixels), thr (the smallest it is drawn, pixels, under which it grows fainter instead: amplitude * pixels * mulK).
   */
  disc(P, rm, c, a, zMin = 0.4, cap = 70, thr = 0.6, mulK = 1.6) {
    if (this.nd >= FX.discs) { this.dropped++; return; }
    if ((this.nd + 1) * FX.floats > this.D.length) { const g = new Float64Array(this.D.length * 2); g.set(this.D); this.D = g; }
    const cam = this.view, o = this.nd++ * FX.floats, D = this.D;
    D[o] = (P[0] - cam.p[0]) * 1000; D[o + 1] = (P[1] - cam.p[1]) * 1000; D[o + 2] = (P[2] - cam.p[2]) * 1000; D[o + 3] = rm;
    D[o + 4] = c[0]; D[o + 5] = c[1]; D[o + 6] = c[2]; D[o + 7] = a;
    D[o + 8] = zMin; D[o + 9] = cap; D[o + 10] = thr; D[o + 11] = mulK;
  }
  /**
   * A line from A to B (world km), color c, weight w, fading toward B (by 3/4 at the end) unless fade is false; cut at the near plane zMin (m). mix: not added but mixed in, the pixel
   * going toward c by w (an orbit line's, a beam's: render.js orbitSeg), no fade.
   */
  line(A, B, c, w, fade = true, zMin = 0.5, mix = false) {
    if (this.nl >= FX.lines) { this.dropped++; return; }
    if ((this.nl + 1) * FX.floats > this.L.length) { const g = new Float64Array(this.L.length * 2); g.set(this.L); this.L = g; }
    const cam = this.view, o = this.nl++ * FX.floats, L = this.L;
    L[o] = (A[0] - cam.p[0]) * 1000; L[o + 1] = (A[1] - cam.p[1]) * 1000; L[o + 2] = (A[2] - cam.p[2]) * 1000; L[o + 3] = mix ? 2 : fade ? 1 : 0;
    L[o + 4] = (B[0] - cam.p[0]) * 1000; L[o + 5] = (B[1] - cam.p[1]) * 1000; L[o + 6] = (B[2] - cam.p[2]) * 1000; L[o + 7] = w;
    L[o + 8] = c[0]; L[o + 9] = c[1]; L[o + 10] = c[2]; L[o + 11] = zMin;
  }
  /** A line between two points given in the eye's own view space (m: x right, y up, z ahead), as dust() and the beams' tracers work them: the same record, the points turned to the eye-relative world. */
  lineView(A, B, c, w, fade = true, zMin = 0.5, mix = false) {
    const { f, r, u } = this.view, cam = this.view;
    const W = (V) => [cam.p[0] + (r[0] * V[0] + u[0] * V[1] + f[0] * V[2]) * 0.001, cam.p[1] + (r[1] * V[0] + u[1] * V[1] + f[1] * V[2]) * 0.001, cam.p[2] + (r[2] * V[0] + u[2] * V[1] + f[2] * V[2]) * 0.001];
    this.line(W(A), W(B), c, w, fade, zMin, mix);
  }
  /**
   * A ring (an orbit's line, a gravity well's shell): the points C + A cos a + B sin a for a round the circle in n steps (world km; A and B are the vectors, radius in them), mixed in toward c by alpha
   * as orbitSeg does, cut at the near plane. dash: a segment in every other pair is left out (the well's lowest line). The card makes the points itself: a ring is one record, not n lines.
   */
  ring(C, A, B, c, alpha, n = 180, dash = false, zMin = NZ_MIX) {
    if (this.nr >= FX.rings) { this.dropped++; return; }
    if ((this.nr + 1) * FX.ringFloats > this.Rg.length) { const g = new Float64Array(this.Rg.length * 2); g.set(this.Rg); this.Rg = g; }
    const cam = this.view, o = this.nr++ * FX.ringFloats, G = this.Rg;
    G[o] = (C[0] - cam.p[0]) * 1000; G[o + 1] = (C[1] - cam.p[1]) * 1000; G[o + 2] = (C[2] - cam.p[2]) * 1000; G[o + 3] = alpha;
    G[o + 4] = A[0] * 1000; G[o + 5] = A[1] * 1000; G[o + 6] = A[2] * 1000; G[o + 7] = dash ? 1 : 0;
    G[o + 8] = B[0] * 1000; G[o + 9] = B[1] * 1000; G[o + 10] = B[2] * 1000; G[o + 11] = n;
    G[o + 12] = c[0]; G[o + 13] = c[1]; G[o + 14] = c[2]; G[o + 15] = zMin;
  }
  /**
   * The halo round a lit lamp (render.js halos): world km P, the lamp's own size (m), the hue c at full strength, the level a (the distance's fade in it), added where nothing nearer stands: a disc of a radius made
   * from the size seen from here (floor and ceiling in render-scale pixels, HALO), its light falling off as a (1 - q)^2 / (1 + 3 q), q the squared share of the radius.
   */
  halo(P, size, c, a) {
    this.disc(P, size, c, a * 0.7, HALO.near, -HALO.ceil, HALO.floor, HALO_OCC.on ? 1 : 0); // (the last: the occlusion test asked of the card, HALO_OCC)
  }
  /**
   * The same particles as the processor drew them (render.js plumes(), speedcues.js): projected and rasterized on the CPU into a BlendList (BL.disc, BL.add), pixel for pixel, by the
   * same arithmetic. Returns how many discs and lines were laid. For a frame that must come back to the processor before the card has laid the particles in.
   */
  toBlend(BL) {
    const v = this.view, { f, r, u, W, H, FOCAL } = v, D = this.D, L = this.L;
    let nd = 0, nl = 0;
    for (let i = 0; i < this.nd; i++) {
      const o = i * FX.floats, dx = D[o], dy = D[o + 1], dz = D[o + 2], rm = D[o + 3];
      const z = dx * f[0] + dy * f[1] + dz * f[2];
      if (z < D[o + 8]) continue;
      if (D[o + 9] < 0) { this.haloBlend(BL, o, z); nd++; continue; } // (a lamp's halo: its own falloff, laid pixel by pixel)
      const sx = W / 2 + (FOCAL * (dx * r[0] + dy * r[1] + dz * r[2])) / z, sy = H / 2 - (FOCAL * (dx * u[0] + dy * u[1] + dz * u[2])) / z;
      const pr = Math.min(D[o + 9], (FOCAL * rm) / z), thr = D[o + 10], a = D[o + 7];
      if (sx < -pr || sy < -pr || sx > W + pr || sy > H + pr) continue;
      const amp = pr < thr ? a * pr * D[o + 11] : a, rr = Math.max(thr, pr);
      BL.disc(sx, sy, rr, 1 / z, amp, [D[o + 4], D[o + 5], D[o + 6]]);
      nd++;
    }
    for (let i = 0; i < this.ns; i++) { // (smoke, where the card cannot draw it: a plain disc as the old puffs were)
      const o = i * FX.floats, S = this.S, z = S[o] * f[0] + S[o + 1] * f[1] + S[o + 2] * f[2];
      if (z < 0.6) continue;
      const sx = W / 2 + (FOCAL * (S[o] * r[0] + S[o + 1] * r[1] + S[o + 2] * r[2])) / z, sy = H / 2 - (FOCAL * (S[o] * u[0] + S[o + 1] * u[1] + S[o + 2] * u[2])) / z, pr = Math.min(60, (FOCAL * S[o + 3]) / z);
      if (sx < -pr || sy < -pr || sx > W + pr || sy > H + pr) continue;
      BL.disc(sx, sy, Math.max(0.7, pr), 1 / z, S[o + 7] * 0.4, [S[o + 4], S[o + 5], S[o + 6]]); nd++;
    }
    for (let i = 0; i < this.nl; i++) {
      const o = i * FX.floats, c = [L[o + 8], L[o + 9], L[o + 10]], zMin = L[o + 11], wt = L[o + 7], fade = L[o + 3] > 0.5 && L[o + 3] < 1.5, mix = L[o + 3] > 1.5;
      const view = (q) => [L[o + q] * r[0] + L[o + q + 1] * r[1] + L[o + q + 2] * r[2], L[o + q] * u[0] + L[o + q + 1] * u[1] + L[o + q + 2] * u[2], L[o + q] * f[0] + L[o + q + 1] * f[1] + L[o + q + 2] * f[2]];
      let A = view(0), B = view(4);
      if (mix) { this.mixBlend(BL, A, B, c, wt, zMin); nl++; continue; }
      if (A[2] < zMin && B[2] < zMin) continue;
      if (A[2] < zMin || B[2] < zMin) { const s = (zMin - A[2]) / (B[2] - A[2]), X = [A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s, zMin]; if (A[2] < zMin) A = X; else B = X; }
      const ax = W / 2 + (FOCAL * A[0]) / A[2], ay = H / 2 - (FOCAL * A[1]) / A[2], bx = W / 2 + (FOCAL * B[0]) / B[2], by = H / 2 - (FOCAL * B[1]) / B[2];
      if ((ax < 0 && bx < 0) || (ay < 0 && by < 0) || (ax >= W && bx >= W) || (ay >= H && by >= H)) continue;
      const n = Math.min(80, Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))))), izA = 1 / A[2], izB = 1 / B[2];
      nl++;
      for (let s = 0; s <= n; s++) {
        const t = s / n, x = Math.floor(ax + (bx - ax) * t), y = Math.floor(ay + (by - ay) * t);
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        BL.add(x, y, izA + (izB - izA) * t, c, wt * (fade ? 1 - t * 0.75 : 1));
      }
    }
    const G = this.Rg;
    for (let i = 0; i < this.nr; i++) {
      const o = i * FX.ringFloats, n = G[o + 11], c = [G[o + 12], G[o + 13], G[o + 14]], dash = G[o + 7] > 0.5;
      const at = (a) => {
        const ca = Math.cos(a), sa = Math.sin(a), x = G[o] + G[o + 4] * ca + G[o + 8] * sa, y = G[o + 1] + G[o + 5] * ca + G[o + 9] * sa, z = G[o + 2] + G[o + 6] * ca + G[o + 10] * sa;
        return [x * r[0] + y * r[1] + z * r[2], x * u[0] + y * u[1] + z * u[2], x * f[0] + y * f[1] + z * f[2]];
      };
      let prev = at(0);
      for (let k = 1; k <= n; k++) {
        const P = at((k / n) * Math.PI * 2);
        if (!(dash && k % 4 >= 2)) this.mixBlend(BL, prev, P, c, G[o + 3], G[o + 15]);
        prev = P;
      }
      nl++;
    }
    for (let kind = 0; kind < 2; kind++) { // (the trails' ribbons, where the card cannot draw them: a disc at each span's start, the glow added, the smoke faint)
      const A = kind ? this.Rsm : this.Rgl, n = kind ? this.nsm : this.ngl;
      for (let i = 0; i < n; i++) {
        const o = i * TRAIL.floats, x = A[o + 4], y = A[o + 5], zz = A[o + 6], z = x * f[0] + y * f[1] + zz * f[2];
        if (z < 0.6) continue;
        const sx = W / 2 + (FOCAL * (x * r[0] + y * r[1] + zz * r[2])) / z, sy = H / 2 - (FOCAL * (x * u[0] + y * u[1] + zz * u[2])) / z, pr = Math.min(40, (FOCAL * A[o + 7]) / z);
        if (sx < -pr || sy < -pr || sx > W + pr || sy > H + pr) continue;
        BL.disc(sx, sy, Math.max(0.7, pr), 1 / z, A[o + 3] * (kind ? 0.25 : 0.6), [A[o + 16], A[o + 17], A[o + 18]]); nd++;
      }
    }
    return { discs: nd, lines: nl };
  }
  /** One halo as the processor laid it (render.js halos' loop): the disc's pixels each added by the halo's own falloff. */
  haloBlend(BL, o, z) {
    const v = this.view, D = this.D, { f, r, u, W, H, FOCAL, scale } = v, dx = D[o], dy = D[o + 1], dz = D[o + 2];
    const vx = dx * r[0] + dy * r[1] + dz * r[2], vy = dx * u[0] + dy * u[1] + dz * u[2];
    const cx = W / 2 + (FOCAL * vx) / z, cy = H / 2 - (FOCAL * vy) / z, rad = Math.min(-D[o + 9] * scale, Math.max(D[o + 10] * scale, (FOCAL * HALO.reach * D[o + 3]) / z));
    if (cx < -rad || cy < -rad || cx > W + rad || cy > H + rad) return;
    const iz = (1 / (z - HALO.back)) * HALO.iz, hc = [D[o + 4], D[o + 5], D[o + 6]], a = D[o + 7];
    const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(W - 1, Math.ceil(cx + rad)), y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const q = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) / (rad * rad);
      if (q >= 1) continue;
      const w = (a * (1 - q) * (1 - q)) / (1 + 3 * q);
      if (w < HALO.min) continue;
      BL.add(x, y, iz, hc, w);
    }
  }
  /** A piece of a mixed line (render.js orbitSeg: view-space meters, cut at the near plane zNear, then to the screen, stepped a pixel at a time, the pixel toward c by a), recorded on the blend list. */
  mixBlend(BL, A, B, c, a, zNear = NZ_MIX) {
    const { W, H, FOCAL } = this.view;
    if (A[2] < zNear && B[2] < zNear) return;
    if (A[2] < zNear || B[2] < zNear) { const s = (zNear - A[2]) / (B[2] - A[2]), X = [A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s, zNear]; if (A[2] < zNear) A = X; else B = X; }
    let ax = W / 2 + (FOCAL * A[0]) / A[2], ay = H / 2 - (FOCAL * A[1]) / A[2], bx = W / 2 + (FOCAL * B[0]) / B[2], by = H / 2 - (FOCAL * B[1]) / B[2];
    if ((ax < 0 && bx < 0) || (ay < 0 && by < 0) || (ax >= W && bx >= W) || (ay >= H && by >= H)) return;
    let iza = 1 / A[2], izb = 1 / B[2];
    {
      let t0 = 0, t1 = 1;
      const dx = bx - ax, dy = by - ay;
      for (const [p, q] of [[-dx, ax], [dx, W - 1 - ax], [-dy, ay], [dy, H - 1 - ay]]) {
        if (p === 0) { if (q < 0) return; continue; }
        const rr = q / p;
        if (p < 0) { if (rr > t1) return; if (rr > t0) t0 = rr; } else { if (rr < t0) return; if (rr < t1) t1 = rr; }
      }
      const za = iza, zb = izb;
      [ax, ay, bx, by] = [ax + dx * t0, ay + dy * t0, ax + dx * t1, ay + dy * t1];
      [iza, izb] = [za + (zb - za) * t0, za + (zb - za) * t1];
    }
    const n = Math.min(1400, Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)))));
    for (let s = 0; s <= n; s++) {
      const t2 = s / n, x = Math.floor(ax + (bx - ax) * t2), y = Math.floor(ay + (by - ay) * t2);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      BL.lerp(x, y, iza + (izb - iza) * t2, c, a);
    }
  }
}

/** One belt-haze pixel's added light as the processor's loop works it (the card's shader is this): a factor of the haze's color, 0 where there is none. dx, dy: the pixel's direction (x right, y up) per unit of forward; depth: its 1/z (0 for none). */
export function beltGain(B, dx, dy, depth) {
  const cT = (B.Lf + B.Lr * dx + B.Lu * dy) / Math.sqrt(1 + dx * dx + dy * dy);
  if (cT < 0.2) return 0;
  const z = depth > 0 ? Math.min(B.reach, 1 / (depth * 1000)) : B.reach;
  const gl = B.K * B.dens * (1 - Math.exp(-z / (B.reach / 3))) * (Math.pow(B.ga / (B.ga - 2 * B.g * cT), 1.5) - 1);
  return gl < 0.002 ? 0 : gl;
}

/** The sunlit share a ship's shadow takes over the water the card drew (a constant stands for the processor's per-pixel one: render-post.js seaShare), in 255ths. */
export const SEA_SHARE = 28;
/** How much of its light a ship's shadow takes (render.js shadows: 1 - 0.62 k). */
export const SHADOW_K = 0.62;
/** The widest the card's shadow pass groups casts: four to a mask (one channel each). */
export const SHADOW_GROUP = 4;
/** The soft edge of a shadow on the water, in pixels at this render scale (render.js seaShadow). */
export const seaBlur = (scale) => Math.max(1, Math.round(1.5 * scale));
