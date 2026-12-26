// The worlds on the graphics card (the RENDERER row's GPU: src/render/gpu/), what of them it can draw and what its
// shader reads. Pure, so it's tested in Node: the shader is gpu-worlds-glsl.js's, the WebGL2 calls gpu-worlds-draw.js's,
// and render-post.js's worlds() hands a run over and draws the rest as ever (render.js drawSteps).
//
// A run is a stretch of the worlds' list, far to near, that the card draws in one pass over the box they cover: stars'
// discs and their coronas, solid worlds without rings (their texture, detail, clouds, light, limb, glow, the air's rim
// and its halo round the limb), and the worlds too small for a disc that fall among them (specks). The raster stays the
// frame's record: the box goes up with its colors and depths, the card draws over it by the same rules pixel by pixel,
// and it comes back before anything else is drawn. A giant, a ringed world, the ground's own world, a giant you're
// down in, or a star too small for a disc (its glow reads another pixel's depth) ends the run: those stay the
// processor's, as does a run too small to be worth the trip.
import { TEX_W, TEX_H } from '../render/celestial.js';
import { coronaOf } from './render.js';
import { planRing, RING_K } from './gpu-rings.js';
import { giantPack, cardStarColors, giantCorona } from './giantstar.js';

/** The most entries in a run (a disc, a corona or a speck each), and how many vec4s each takes in the shader's block. */
export const MAX_E = 16, ENTRY = 12;
/** The least box worth sending (px): a smaller run is drawn on the processor. */
export const MIN_PX = 4096;
/** How far a star's speck glows (speckDraw's cloud()), in pixels. */
export const STAR_SPECK_GLOW = 7;
/** The floats the shader's block holds: a header (W, H, FOCAL, n), then the entries. */
export const RUN_FLOATS = (1 + MAX_E * ENTRY) * 4;
/** What an entry is: a star's disc, a world's, a corona (cloud()'s glow) or a speck. */
export const KIND = { DISC_STAR: 1, DISC_PLANET: 2, GLOW: 3, SPECK: 4 };
/** What a world's disc has: clouds, a glow of its own (city lights, lava), detail, air (its rim), a halo round it, a limb color. */
export const FLAG = { CLOUDS: 1, GLOWTEX: 2, DETAIL: 4, ATMO: 8, HALO: 16, LIMB: 32, HI: 64 };
/** The finest detail octave the card draws (its cells a 6144th of the world's radius): finer ones lose too much in float32. */
export const DETAIL_MAX = 6144;
/**
 * What a run costs the card, against what the same run costs the processor (planRun's cpu), both counted in pixels of
 * a world with no detail as the processor draws them (about 0.2 µs each in a browser's JS): fixed, the trip itself (the
 * box up, the draw, the box back, the waits between); perPx, each pixel of the box on the card; perWork, each pixel of
 * its worlds (planRun's work: their pixels, dearer with detail or a star's granules). A run is sent only where all that
 * comes to margin × the processor's or less (worthSending). A real card's numbers are an estimate (none tried yet); a
 * software one's (SwiftShader, llvmpipe) are measured on SwiftShader with tools/gpu-parity.mjs (about 1.7 ms a trip,
 * 30 ns a pixel of the box and 50 more of a world's), sent only when a fifth quicker than the processor, so a world
 * small on the screen at 1x stays the processor's. always: every run sent (the parity checks, a stand-in drawer).
 */
export const COST = {
  card: { fixed: 2000, perPx: 0.02, perWork: 0, margin: 1 },
  software: { fixed: 8500, perPx: 0.16, perWork: 0.25, margin: 0.8 },
  always: { fixed: 0, perPx: 0, perWork: 0, margin: Infinity },
};
/** Whether a run (planRun's) is worth the trip to a card of that cost (COST's). */
export const worthSending = (run, cost = COST.always) => cost.fixed + cost.perPx * run.px + cost.perWork * run.work <= cost.margin * run.cpu;

/**
 * Whether the card can draw a world's setup (render.js sphereSetup's record) as the processor would: a disc (not a
 * speck), not the ground's world, not rings alone, no rings, no giant's flow, a star or a solid world; and not so near
 * that its detail would want an octave finer than DETAIL_MAX anywhere on the screen (a ray along a corner of the view
 * meets it nearest: t as little as its height over the ground over the corner's length). view: { W, H, FOCAL, rings }. With
 * view.rings (the card has a pass for rings: gpu-rings.js) a ringed world is drawn too, the ball in the run and the rings
 * laid over the run's pixels as the last step of the same trip (planRun).
 */
export function canDraw(S, view) {
  // (rings: drawn by the card's own ring pass over the run, gpu-rings.js, where view.rings says it's there; else the processor's)
  // (the ground's own world, S.meshed: its ball sits at the lowest the ground goes, behind the mesh everywhere; the card draws it where view.meshed says the run is the one GPU frame's, gpu-ball.js)
  if (!S || S.kind !== 'disc' || (S.meshed && (!view.meshed || S.ring)) || S.ringsOnly || (S.ring && !planRing(S, view)) || S.flow) return false;
  if (S.seaS) return false; // (a world with seas: its water, its clouds' sheet and their light are the processor's own, sea-draw.js seaFar)
  if (!S.star && !S.detail) return false;
  const corner = Math.sqrt(1 + (view.W / 2 / view.FOCAL) ** 2 + (view.H / 2 / view.FOCAL) ** 2);
  // (the ground's world: the shader keeps its four octaves; the finer ones the processor adds show only where a pixel is smaller than 92 m on the ball, and that is under the mesh)
  return !(S.detail && !S.meshed && (S.rad * view.FOCAL * corner) / (1.5 * S.hgt) > DETAIL_MAX * 4);
}

/** cloud()'s box for a glow at (x, y), rad pixels across, on a W×H picture: [x0, y0, x1, y1] (empty when x0 > x1). */
const glowBox = (x, y, rad, W, H) => [Math.max(0, Math.floor(x - rad)), Math.max(0, Math.floor(y - rad)), Math.min(W - 1, Math.ceil(x + rad)), Math.min(H - 1, Math.ceil(y + rad))];
const boxPx = (b) => (b[0] > b[2] || b[1] > b[3] ? 0 : (b[2] - b[0] + 1) * (b[3] - b[1] + 1));

/**
 * A disc's work, in pixels of a world with no detail (COST's unit): the pixels its ball covers (its box tried on a
 * grid of at most 12 × 12 rays, each the fill's own test), each dearer for a star's granules and for each octave of
 * detail the world shows at its typical distance (between its nearest ground and its horizon). The processor spends
 * that and a little for every pixel of its box (the test itself, its halo: planRun's cpu). view: { W, H, FOCAL }.
 */
export function discWork(S, view) {
  const { W, H, FOCAL } = view, [x0, y0, x1, y1] = [S.x0, S.y0, S.x1, S.y1], w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (w <= 0 || h <= 0) return 0;
  const nx = Math.min(12, w), ny = Math.min(12, h);
  let hits = 0;
  for (let j = 0; j < ny; j++) {
    const y = y0 + Math.floor(((j + 0.5) * h) / ny), dy = -(y + 0.5 - H / 2) / FOCAL;
    for (let i = 0; i < nx; i++) {
      const x = x0 + Math.floor(((i + 0.5) * w) / nx), dx = (x + 0.5 - W / 2) / FOCAL;
      const a = 1 + dx * dx + dy * dy, bq = S.ocf + S.ocr * dx + S.ocu * dy, disc = bq * bq - a * S.c2;
      if (disc >= 0 && -bq - Math.sqrt(disc) > 0) hits++;
    }
  }
  let k = 1.7; // (a star: its granules, two or three noises a pixel)
  if (!S.star) {
    const t = Math.sqrt(S.hgt * Math.sqrt(Math.max(0, S.dist * S.dist - S.rad * S.rad))), foot = (1.5 * t) / FOCAL;
    let oct = 0;
    for (let F = 96; oct < 6 && S.detail && S.rad / F > foot; F *= 4) oct++;
    k = 1 + 0.35 * oct;
  }
  return (hits / (nx * ny)) * w * h * k;
}

/**
 * The run the card draws, from the worlds' steps (render.js drawSteps's: { b, cpu: true } for one drawn as ever, { b, S }
 * set up ahead, S null for nothing to draw), or null for none. It starts at the first disc the card can draw (i0) and
 * goes on while: a world set up to draw nothing rides along; a planet's speck is drawn in it; a star's speck, a disc
 * it can't draw or a world drawn as ever ends it; and it would hold no more than MAX_E entries (a star's disc and its
 * corona are two). Its box is all its entries' together, on the screen; under MIN_PX, null. Returns { i0, i1 (the
 * step after it), box: [x0, y0, x1, y1], px (the box's pixels), work (its discs', discWork's), cpu (what the processor
 * would spend on it, in COST's unit: the work, and a little for each pixel of each disc's box and corona's, and a ring's pass), entries
 * ([{ kind, S, box, and a corona's x, y, rad, c, a, solidK }]), stars (the stars' discs in it, in order: each sets the
 * glare's place, as sphereAfter does), ring (the pass for the run's ringed world, gpu-rings.js planRing's, or null), steps }. Whether it's worth sending is worthSending's to say.
 */
export function planRun(steps, view, from = 0) {
  const { W, H } = view;
  // view.frame (the one GPU frame): nothing is read back for a run, so it is never too small to send, it may be only specks, and a star's speck is drawn in it
  const inFrame = !!view.frame;
  let i0 = from;
  for (; i0 < steps.length; i0++) { const s = steps[i0]; if (!s.cpu && s.S && ((inFrame && s.S.kind === 'speck') || canDraw(s.S, view))) break; }
  if (i0 >= steps.length) return null;
  const entries = [], stars = [];
  let i1 = i0, ring = null;
  for (; i1 < steps.length; i1++) {
    const { cpu, S } = steps[i1];
    if (cpu) break;
    if (!S) continue;
    const add = [];
    if (S.kind === 'speck') {
      if (S.star && !inFrame) break;
      add.push({ kind: KIND.SPECK, S, box: [S.x, S.y, S.x, S.y] });
      // (a star's speck is its white point and the glow round it, speckDraw's cloud())
      if (S.star) add.push({ kind: KIND.GLOW, S, x: S.sx, y: S.sy, rad: STAR_SPECK_GLOW, c: S.c, a: S.a, solidK: 0, box: glowBox(S.sx, S.sy, STAR_SPECK_GLOW, W, H) });
    } else {
      if (!canDraw(S, view)) break;
      add.push({ kind: S.star ? KIND.DISC_STAR : KIND.DISC_PLANET, S, box: [S.x0, S.y0, S.x1, S.y1] });
      const C = S.star ? giantCorona(coronaOf(S, W), S.b) : null; // (a red supergiant's corona its envelope: giantstar.js, card-only)
      if (C) add.push({ kind: KIND.GLOW, S, ...C, solidK: 0, box: glowBox(C.x, C.y, C.rad, W, H) });
    }
    if (entries.length + add.length > MAX_E) break;
    entries.push(...add);
    if (add.length > 1) stars.push(S);
    // (a ringed world ends its run: whatever is drawn nearer after it goes over its rings, as the processor's order has it)
    if (S.ring) { ring = planRing(S, view); i1++; break; }
  }
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (const { box: b } of entries) {
    if (b[0] > b[2] || b[1] > b[3]) continue;
    x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W - 1, x1); y1 = Math.min(H - 1, y1);
  const px = boxPx([x0, y0, x1, y1]);
  if (px < MIN_PX && !inFrame) return null;
  let work = 0, cpu = 0;
  for (const e of entries) {
    if (e.kind === KIND.SPECK) continue;
    if (e.kind !== KIND.GLOW) { const k = discWork(e.S, view); work += k; cpu += k; }
    cpu += 0.05 * boxPx(e.box) + (ring && e.S === ring.S ? RING_K * boxPx(e.box) : 0);
  }
  return { i0, i1, box: [x0, y0, x1, y1], px, work, cpu, entries, stars, ring, steps };
}

/** The entry of a run whose world's fine map (celestial.js plateHiGen) the pass reads: the first with one (the pass has one slot for it). */
export const hiEntryOf = (run) => run.entries.find((e) => e.kind === KIND.DISC_PLANET && e.S && e.S.tex && e.S.tex.hi && !e.S.star) || null;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ZERO = [0, 0, 0];

/**
 * A run as the shader's block reads it (std140: vec4s), into out (a Float32Array of RUN_FLOATS; the tests pass a
 * Float64Array, to see it before the cast). view: { W, H, FOCAL, cam: { f, r, u } }; layers: each entry's texture layer
 * (gpu-worlds-draw.js). Every number is worked out here in float64, so the card only ever sees small ones: a disc's
 * place from the eye and its axes in its own radius and along the view's axes (forward, right, up: a pixel's ray is
 * (1, dx, dy)), the time's phase split into whole steps of the noise's lattice and the rest, the clouds' turn within
 * the texture's width. Each entry (vec4 by vec4):
 *   [0] kind, flags, layer, seed        [1] its box x0, y0, x1, y1
 *   a disc: [2] the eye from its middle / R, c2 / R²   [3] [4] [5] its turned axes T0, T1, T2   [6] the light
 *     [7] R (km), the clouds' turn (0..384), its radius on screen (prad, 1e9 close up), the time's fraction
 *     a world's: [8] its clouds' color, its air   [9] its rim's color, its air's depth / R   [10] its limb's color
 *       [11] its glow's color, the handoff band's depth sphere / R (handoff-fade.js; 0 none); [10].w its air's dust (scatter.js: its forward scattering)
 *     a star's: [8] its middle's color, the time's whole steps   [9] its limb's color   [10] its face (giantstar.js giantPack: mode, cells, warm)   [11] its bright side
 *   a corona: [2] x, y, its reach, strength   [3] color, how near counts as solid (solidK)
 *   a speck: [2] x, y, its depth (iz), strength   [3] color, 1 for a star's
 */
export function packRun(run, view, layers = [], out = new Float32Array(RUN_FLOATS)) {
  out.fill(0);
  out[0] = view.W; out[1] = view.H; out[2] = view.FOCAL; out[3] = run.entries.length;
  const cam = view.cam, hiE = hiEntryOf(run);
  run.entries.forEach((e, i) => {
    const at = 4 + i * ENTRY * 4, S = e.S;
    const put = (j, a, b, c, d) => { const k = at + j * 4; out[k] = a; out[k + 1] = b; out[k + 2] = c; out[k + 3] = d; };
    put(1, e.box[0], e.box[1], e.box[2], e.box[3]);
    if (e.kind === KIND.GLOW) { put(0, e.kind, 0, 0, 0); put(2, e.x, e.y, e.rad, e.a); put(3, e.c[0], e.c[1], e.c[2], e.solidK); return; }
    if (e.kind === KIND.SPECK) { put(0, e.kind, 0, 0, 0); put(2, S.x, S.y, S.iz, S.a); put(3, S.c[0], S.c[1], S.c[2], S.star ? 1 : 0); return; }
    const R = S.rad, ax = (v) => [dot(v, cam.f), dot(v, cam.r), dot(v, cam.u)];
    const tex = S.tex || {};
    const flags = S.star ? 0 : (tex.clouds ? FLAG.CLOUDS : 0) | (tex.glow ? FLAG.GLOWTEX : 0) | (S.detail ? FLAG.DETAIL : 0) | (S.atmo ? FLAG.ATMO : 0) | (S.halo ? FLAG.HALO : 0) | (S.limbW ? FLAG.LIMB : 0) | (e === hiE ? FLAG.HI : 0);
    put(0, e.kind, flags, layers[i] || 0, S.seedD);
    put(2, S.ocf / R, S.ocr / R, S.ocu / R, S.c2 / (R * R));
    put(3, ...ax(S.T0), 0); put(4, ...ax(S.T1), 0); put(5, ...ax(S.T2), 0); put(6, ...ax(S.Ld), 0);
    const ttI = Math.floor(S.tt);
    put(7, R, ((S.cloudOff % TEX_W) + TEX_W) % TEX_W, S.prad === Infinity ? 1e9 : S.prad, S.tt - ttI);
    if (S.star) { // (the card's own colors and face where giantstar.js has them: a hot star's, a cool giant's cells; [10], [11] its face's numbers)
      const C = cardStarColors(S.b), G = giantPack(S.b);
      put(8, ...(C ? C.hot : S.hot), ttI); put(9, ...(C ? C.limb : S.limbC), 0); put(10, ...G[0]); put(11, ...G[1]);
      return;
    }
    put(8, ...S.CC, S.atmo || 0);
    put(9, ...(S.rimC || ZERO), S.aD / R);
    put(10, ...(S.limbW || ZERO), S.fs || 0);
    put(11, ...(tex.glowC || ZERO), S.zR > 0 && S.zR < 1 ? S.zR : 0); // (w: the handoff band's depth sphere over the drawn one, 0 for none: handoff-fade.js)
  });
  return out;
}

/**
 * The depth sphereFill writes at a star's middle pixel (its own ray, the fill's own sum, float64), for the glare's place
 * once the card has drawn it; 0 off the screen or where its ray misses it, as the fill leaves it. view: { W, H, FOCAL }.
 */
export function starIz(S, view) {
  const x = Math.floor(S.sx), y = Math.floor(S.sy);
  if (!(x >= 0 && y >= 0 && x < view.W && y < view.H)) return 0;
  const dx = (x + 0.5 - view.W / 2) / view.FOCAL, dy = -(y + 0.5 - view.H / 2) / view.FOCAL;
  const a = 1 + dx * dx + dy * dy, bq = S.ocf + S.ocr * dx + S.ocu * dy, disc = bq * bq - a * S.c2;
  if (disc < 0) return 0;
  const t = (-bq - Math.sqrt(disc)) / a;
  return t > 0 ? 1 / (t * 1000) : 0;
}

const packed = new WeakMap();
/**
 * A world's texture (celestial.js bodyTexture: its face's RGB, its clouds, its glow) as the card's two layers, each
 * TEX_W × TEX_H RGBA8: face (R, G, B, 255) and aux (R its clouds, G its glow). Made once a texture.
 */
export function packTextures(tex) {
  let P = packed.get(tex);
  if (P) return P;
  const N = TEX_W * TEX_H, face = new Uint8Array(N * 4), aux = new Uint8Array(N * 4);
  for (let k = 0; k < N; k++) {
    face[k * 4] = tex.data[k * 3]; face[k * 4 + 1] = tex.data[k * 3 + 1]; face[k * 4 + 2] = tex.data[k * 3 + 2]; face[k * 4 + 3] = 255;
    aux[k * 4] = tex.clouds ? tex.clouds[k] : 0; aux[k * 4 + 1] = tex.glow ? tex.glow[k] : 0; aux[k * 4 + 3] = 255;
  }
  P = { face, aux, w: TEX_W, h: TEX_H };
  packed.set(tex, P);
  return P;
}
