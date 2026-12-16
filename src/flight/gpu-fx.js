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

/** The card's limits: particles a frame (more are dropped, nearest first kept by the order they were recorded in). */
export const FX = { discs: 12000, lines: 8000, floats: 12 };

/** The two kinds of particle record, 12 floats each (three vec4). */
export class FxList {
  constructor() {
    this.D = new Float64Array(FX.floats * 256); this.nd = 0; // discs: [dx, dy, dz, rm][r, g, b, amp][zMin, cap, thr, mulK]
    this.L = new Float64Array(FX.floats * 256); this.nl = 0; // lines: [ax, ay, az, fade][bx, by, bz, w][r, g, b, zMin]
    this.view = null;
    this.dropped = 0;
  }
  get empty() { return this.nd === 0 && this.nl === 0; }
  clear() { this.nd = 0; this.nl = 0; this.dropped = 0; }
  /** The frame's camera: cam { p (world km), f, r, u }, the picture's width and height and the lens' focal length (pixels). */
  begin(cam, W, H, FOCAL) { this.view = { p: cam.p, f: cam.f, r: cam.r, u: cam.u, W, H, FOCAL }; }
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
  /** A line from A to B (world km), color c, weight w, fading toward B (by 3/4 at the end) unless fade is false; cut at the near plane zMin (m). */
  line(A, B, c, w, fade = true, zMin = 0.5) {
    if (this.nl >= FX.lines) { this.dropped++; return; }
    if ((this.nl + 1) * FX.floats > this.L.length) { const g = new Float64Array(this.L.length * 2); g.set(this.L); this.L = g; }
    const cam = this.view, o = this.nl++ * FX.floats, L = this.L;
    L[o] = (A[0] - cam.p[0]) * 1000; L[o + 1] = (A[1] - cam.p[1]) * 1000; L[o + 2] = (A[2] - cam.p[2]) * 1000; L[o + 3] = fade ? 1 : 0;
    L[o + 4] = (B[0] - cam.p[0]) * 1000; L[o + 5] = (B[1] - cam.p[1]) * 1000; L[o + 6] = (B[2] - cam.p[2]) * 1000; L[o + 7] = w;
    L[o + 8] = c[0]; L[o + 9] = c[1]; L[o + 10] = c[2]; L[o + 11] = zMin;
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
      const sx = W / 2 + (FOCAL * (dx * r[0] + dy * r[1] + dz * r[2])) / z, sy = H / 2 - (FOCAL * (dx * u[0] + dy * u[1] + dz * u[2])) / z;
      const pr = Math.min(D[o + 9], (FOCAL * rm) / z), thr = D[o + 10], a = D[o + 7];
      if (sx < -pr || sy < -pr || sx > W + pr || sy > H + pr) continue;
      const amp = pr < thr ? a * pr * D[o + 11] : a, rr = Math.max(thr, pr);
      BL.disc(sx, sy, rr, 1 / z, amp, [D[o + 4], D[o + 5], D[o + 6]]);
      nd++;
    }
    for (let i = 0; i < this.nl; i++) {
      const o = i * FX.floats, c = [L[o + 8], L[o + 9], L[o + 10]], zMin = L[o + 11], wt = L[o + 7], fade = L[o + 3] > 0.5;
      const view = (q) => [L[o + q] * r[0] + L[o + q + 1] * r[1] + L[o + q + 2] * r[2], L[o + q] * u[0] + L[o + q + 1] * u[1] + L[o + q + 2] * u[2], L[o + q] * f[0] + L[o + q + 1] * f[1] + L[o + q + 2] * f[2]];
      let A = view(0), B = view(4);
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
    return { discs: nd, lines: nl };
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
