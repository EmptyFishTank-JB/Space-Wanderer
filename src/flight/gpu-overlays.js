// The flight frame's 2D overlays on the graphics card, GPU stage 5e (src/flight/gpu-overlays-glsl.js, gpu-overlays-draw.js). What is here is the plan, pure data, importable in Node and tested there
// (tests/gpu-overlays.test.mjs).
//
// The processor drew these on canvases the size of the picture (a streak a canvas of its own, the star's glare, the flashes, the tints) and the card took each canvas up once a frame as a texture and added it
// (compose-gl.js overlay): 320 x 180 pixels of RGBA each, every frame, and a second eye would be another set. Here each is a handful of numbers in the WORLD (eye-relative meters, as the particles are: gpu-fx.js)
// and the card projects them itself from the camera's axes in a uniform:
//
//   streaks   a ship in gravitational cruise: its head and a point behind it, how fast, how near. One instanced quad on the card draws the bright head, the tail of dust fading from white to blue and its flecks.
//   glows     a soft round light (the star's glare, a hit's or a jump's flash, a drive charging): a place in the world (or a direction), a radius in render-scale pixels, a color, a level. Linear falloff 1 - d / r,
//             as the canvas' radial gradient had it. The glare is shown only where nothing nearer stands at the star's pixel: the card tests that from the frame's depth.
//   tint      what is blended over the whole picture: a star's light flooding in while skimming, gravity drive's blue, a jump's flash. A full-frame pass reading only the numbers here (per eye, whatever size).
//
// Nothing in a record is the picture's size; the radii are in render-scale pixels (the shader multiplies by the view's own scale), the positions are the world's. Where the card can't draw them the processor's own
// canvases do (render.js overlays, streak), the same as before.

/** The card's limits: more are dropped (the nearest recorded first). */
export const OV = { streaks: 64, glows: 512, floats: 12, sparks: 4096, segs: 1024 };

/** A streak's numbers, shared by the processor's and the card's: render.js streak(). */
export const STREAK = { len0: 12, lenFast: 20, lenNear: 10, headR0: 2.4, headRNear: 1.6, headA: 0.95, tailA: 0.95, dim: [255, 255, 255], blue: [130, 170, 255], twoWide: 0.45, flecks: 3, fleckRate: 8, fleckP: 0.5 };
/** The tints' numbers (render.js overlays): the skim's fill and its edge bands, gravity drive's, the charging and jump flashes. */
export const TINT = {
  skim: { base: 0.06, perK: 0.16, perHot: 0.12, g: 150, gHot: 60, b: 60, band: 0.02, bandRows: 10, bandC: [255, 140, 60] },
  super: { c: [40, 80, 170], a: 0.10, band: 0.012, bandRows: 14, bandC: [60, 110, 220] },
  flash: { c: [220, 235, 255], k: 1.5, max: 0.85 },
  charge: { c: [120, 170, 255], r0: 40, r1: 120, a0: 0.06, a1: 0.18 }, // (the charging glow: radius r0 + r1 q, level a0 + a1 q, q = charge / 4)
};

/** One streak's length in reference pixels (the processor's: render.js streak()). */
export const streakLen = (fast, near, hasBack = true) => (hasBack ? Math.round(STREAK.len0 + STREAK.lenFast * fast + STREAK.lenNear * near) : 0);

/**
 * The tints of a frame as the card takes them, from the craft (render.js overlays' own rules): { skim: { k, hot } | null, sup: bool, flash: alpha } and the charging glow's level when the drive is charging, or null where
 * nothing is blended. `airSkim`: the craft is skimming a giant's air (its fuel is taken in the dark: no star-light flood).
 */
export function tintOf(c, airSkim = false) {
  if (!c) return null;
  const t = { skim: null, sup: false, flash: 0, charge: null };
  if (c.scoop > 0.03 && !airSkim) t.skim = { k: Math.min(1, c.scoop), hot: Math.min(1, c.heat || 0) };
  if (c.mode === 'gravity') t.sup = true;
  if (c.mode === 'charging') t.charge = c.charge / 4;
  if (c.flash > 0) t.flash = Math.min(TINT.flash.max, c.flash * TINT.flash.k);
  return t.skim || t.sup || t.flash > 0 || t.charge != null ? t : null;
}
/**
 * The tint layers a pixel gets, in the order the processor lays them: [[color, alpha], ...] (each over what is under it). rowsFromEdge: how many reference rows the pixel is from the nearest picture edge (0 at the
 * edge); the bands there are one layer a row of band that reaches it. The shader's arithmetic, kept here to be tried in Node.
 */
export function tintLayers(t, rowsFromEdge) {
  const L = [];
  if (!t) return L;
  const band = (S, n) => { const m = Math.max(0, Math.min(S.bandRows - 1, Math.floor(S.bandRows - 1 - rowsFromEdge))); for (let i = 0; i < m; i++) L.push([S.bandC, n]); };
  if (t.skim) {
    const S = TINT.skim, k = t.skim.k, hot = t.skim.hot;
    L.push([[255, S.g - S.gHot * hot, S.b], S.base + S.perK * k + S.perHot * hot]);
    band(S, S.band * k);
  }
  if (t.sup) { L.push([TINT.super.c, TINT.super.a]); band(TINT.super, TINT.super.band); }
  if (t.flash > 0) L.push([TINT.flash.c, t.flash]);
  return L;
}
/** The layers laid over a color: the processor's source-over, one after another. */
export function overLayers(base, layers) {
  let c = base.slice();
  for (const [col, a] of layers) c = c.map((v, i) => v + (col[i] - v) * a);
  return c;
}

/** The frame's overlays: streaks and glows as records in the world, the tint's numbers. begin() at the frame's start with the camera. */
export class OverlayList {
  constructor() {
    this.S = new Float64Array(OV.floats * 16); this.ns = 0; // streaks: [hx, hy, hz, fast][bx, by, bz, near][back?, bent?, hidden, fog km]
    this.G = new Float64Array(OV.floats * 64); this.ng = 0; // glows: [dx, dy, dz, r][R, G, B, alpha][test iz (-1: none), over (1: laid over what is there, not added), fog km (0: none), 0]
    this.Sp = new Float64Array(OV.floats * 64); this.nsp = 0; // sparks (GPU stage 5g: an explosion's one-pixel points): [dx, dy, dz, alpha][R, G, B, 0][0, 0, 0, 0]
    this.Sg = new Float64Array(OV.floats * 64); this.nsg = 0; // segments (an explosion's fragments' trails): [ax, ay, az, alpha][R, G, B, 0][bx, by, bz, 0]
    this.tint = null; this.view = null; this.dropped = 0;
    this.lens = null; // a black hole's lens this frame (render.js lensFor: { cx, cy, L, reach, shadow } in the picture's own pixels), for the streaks it bends
  }
  get empty() { return this.ns === 0 && this.ng === 0 && this.nsp === 0 && this.nsg === 0 && !this.tint; }
  clear() { this.ns = 0; this.ng = 0; this.nsp = 0; this.nsg = 0; this.tint = null; this.dropped = 0; this.lens = null; this.air = null; } // (air: this frame's fog map of a giant's air on the card (gpu-air-draw.js fogMap), read by the records with a fog km; null: none)
  /** The frame's camera (world km axes), the picture's size, the lens' focal length and the clock (s: the streaks' flecks flicker eight times a second). */
  begin(cam, W, H, FOCAL, t = 0, scale = W / 320) { this.view = { p: cam.p, f: cam.f, r: cam.r, u: cam.u, W, H, FOCAL, t, scale }; }
  /** The eye-relative meters of a world point (km). */
  rel(P) { const p = this.view.p; return [(P[0] - p[0]) * 1000, (P[1] - p[1]) * 1000, (P[2] - p[2]) * 1000]; }
  /** A direction as a far point on it (a star at the screen place (x, y) of the processor's view: the star has no parallax). */
  dirAt(x, y) {
    const { f, r, u, W, H, FOCAL } = this.view, a = (x - W / 2) / FOCAL, b = -(y - H / 2) / FOCAL, n = Math.hypot(1, a, b) / 1e6;
    return [(f[0] + r[0] * a + u[0] * b) / n, (f[1] + r[1] * a + u[1] * b) / n, (f[2] + r[2] * a + u[2] * b) / n];
  }
  /** A ship in gravitational cruise: its head and the point behind it (eye-relative m; back null where it is behind the eye), how fast (0..1) and how near (0..1). */
  /** fogKm > 0: in a giant's air on the card, how far the ship is (km), for the shader to dim it by the air's fog map at each of its pixels (gpu-overlays-glsl.js AIR_FOG; docs/air-occlusion/README.md, "The far ships in gravitational cruise"). */
  streak(head, back, fast, near, bent = false, seen = 1, fogKm = 0) {
    if (this.ns >= OV.streaks) { this.dropped++; return; }
    if ((this.ns + 1) * OV.floats > this.S.length) { const g = new Float64Array(this.S.length * 2); g.set(this.S); this.S = g; }
    const o = this.ns++ * OV.floats, S = this.S;
    S[o] = head[0]; S[o + 1] = head[1]; S[o + 2] = head[2]; S[o + 3] = fast;
    S[o + 4] = back ? back[0] : 0; S[o + 5] = back ? back[1] : 0; S[o + 6] = back ? back[2] : 0; S[o + 7] = near;
    S[o + 8] = back ? 1 : 0; S[o + 9] = bent ? 1 : 0; S[o + 10] = 1 - Math.min(1, Math.max(0, seen)); S[o + 11] = fogKm > 0 ? fogKm : 0; // (bent: seen through the lens, drawn by its own pass: gpu-overlays-glsl.js STREAK_BENT_FS; [10]: how much of it a giant's air hides, 0 none; [11]: its distance for the air's fog map, 0 none)
  }
  /** A soft light at eye-relative meters P: radius r (render-scale pixels), color c (0..255), level a, added; testIz >= 0: shown only where the frame's depth at its pixel is no nearer than that (the star's glare). */
  /** fogKm > 0: as streak()'s, the glow dimmed by the air's fog map at that distance. */
  glow(P, r, c, a, testIz = -1, over = false, fogKm = 0) {
    if (this.ng >= OV.glows) { this.dropped++; return; }
    if ((this.ng + 1) * OV.floats > this.G.length) { const g = new Float64Array(this.G.length * 2); g.set(this.G); this.G = g; }
    const o = this.ng++ * OV.floats, G = this.G;
    G[o] = P[0]; G[o + 1] = P[1]; G[o + 2] = P[2]; G[o + 3] = r;
    G[o + 4] = c[0]; G[o + 5] = c[1]; G[o + 6] = c[2]; G[o + 7] = a;
    G[o + 8] = testIz; G[o + 9] = over ? 1 : 0; G[o + 10] = fogKm > 0 ? fogKm : 0; G[o + 11] = 0;
  }
  /** One pixel of light at eye-relative meters P (GPU stage 5g, an explosion's): c a added, where the projected point lands (the pixel the processor's rect took). */
  spark(P, c, a) {
    if (this.nsp >= OV.sparks) { this.dropped++; return; }
    if ((this.nsp + 1) * OV.floats > this.Sp.length) { const g = new Float64Array(this.Sp.length * 2); g.set(this.Sp); this.Sp = g; }
    const o = this.nsp++ * OV.floats, S = this.Sp;
    S[o] = P[0]; S[o + 1] = P[1]; S[o + 2] = P[2]; S[o + 3] = a; S[o + 4] = c[0]; S[o + 5] = c[1]; S[o + 6] = c[2]; S[o + 7] = 0; S[o + 8] = 0; S[o + 9] = 0; S[o + 10] = 0; S[o + 11] = 0;
  }
  /** A line of light from eye-relative meters A to B: c a added along it, a pixel wide. */
  seg(A, B, c, a) {
    if (this.nsg >= OV.segs) { this.dropped++; return; }
    if ((this.nsg + 1) * OV.floats > this.Sg.length) { const g = new Float64Array(this.Sg.length * 2); g.set(this.Sg); this.Sg = g; }
    const o = this.nsg++ * OV.floats, S = this.Sg;
    S[o] = A[0]; S[o + 1] = A[1]; S[o + 2] = A[2]; S[o + 3] = a; S[o + 4] = c[0]; S[o + 5] = c[1]; S[o + 6] = c[2]; S[o + 7] = 0; S[o + 8] = B[0]; S[o + 9] = B[1]; S[o + 10] = B[2]; S[o + 11] = 0;
  }
  /** The numbers of a frame's streak as the shader works them, for the tests: the head's pixel, the tail's unit direction and its length, in render-scale pixels (the view's own scale). */
  streakAt(i) {
    const v = this.view, S = this.S, o = i * OV.floats, { f, r, u, W, H, FOCAL, scale } = v;
    const proj = (x, y, z) => { const zz = x * f[0] + y * f[1] + z * f[2]; return zz > 0 ? { x: W / 2 + (FOCAL * (x * r[0] + y * r[1] + z * r[2])) / zz, y: H / 2 - (FOCAL * (x * u[0] + y * u[1] + z * u[2])) / zz, z: zz } : null; };
    const h = proj(S[o], S[o + 1], S[o + 2]), b = S[o + 8] > 0.5 ? proj(S[o + 4], S[o + 5], S[o + 6]) : null;
    let tx = 0, ty = 0;
    if (h && b) { tx = b.x - h.x; ty = b.y - h.y; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l; }
    return { head: h, t: [tx, ty], len: h && b ? streakLen(S[o + 3], S[o + 7]) * scale : 0, fast: S[o + 3], near: S[o + 7] };
  }
}
