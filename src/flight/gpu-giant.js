// A gas giant's face on the graphics card (the RENDERER row's GPU: src/render/gpu/), what of it the card can draw and what
// its shader reads. Pure, so it's tested in Node: the shader is gpu-giant-glsl.js's, the WebGL2 calls gpu-giant-draw.js's,
// and render-post.js's worlds() hands a giant over and draws the rest as ever (render.js drawSteps).
//
// A giant is a pass of its own, over the box its ball covers, composited into the raster by depth as the worlds' run is
// (gpu-worlds.js): its field (giantflow.js: the jets, the vortices, the cat's eyes, the two phases of carried noise, the
// colors by streamline, the relief's light) worked out at every pixel, no grid of four. What the shader is handed is
// giantflow's own data, packed here once a frame: the frame's numbers (the phases' ages and offsets, each vortex's place
// and turn, each chain's slide, the time's phases) in a uniform block, the field's tables (the streamlines' label and
// the jets' turn by latitude, the colors by streamline) in two float textures, the painting in the worlds' RGBA8 layer.
//
// Rings: a ringed giant's ball goes to the card and its rings stay the processor's, laid over it in a pass of their own
// (render.js sphereFill with ringsOnly, the same pixels the rings have always got: the ball's depth is in the raster by
// then, and a ring's pixel in front of it is drawn the way it was drawn over the ball in the one pass). The worlds' own
// program still draws neither giants nor rings (gpu-worlds.js canDraw).
import { NL, NI, TAPS } from './giantflow.js';
import { auroraOf, auroraVec4s } from './aurora.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { packTextures } from './gpu-worlds.js';
import { planRing, RING_K } from './gpu-rings.js';
import { vecsOf } from './giant-storm.js';

/** The most vortices (the storm and its ovals) and cat's-eye chains the block holds, and lightning cells (render.js stormFlashes). */
export const MAX_V = 16, MAX_C = 64, MAX_F = 10;
/** The block's vec4s: its header, then the vortices (4 each), the chains (2), the flashes (2) and the storms' looks (1 a vortex: giant-storm.js stormVec4). */
export const HEAD = {
  VIEW: 0, BOX: 1, OC: 2, T0: 3, T1: 4, T2: 5, LD: 6, GEO: 7, FLD: 8, LOOK: 9, RIM: 10, LIMB: 11, EDGE: 12, TROUGH: 13, PAL: 14, POL: 15,
  FLAGS: 16, GLOWC: 17, AIR: 18, AIR2: 19, PH0: 20, PH1: 21, PHZ: 22,
  // (the great storm's radii, arms and pitch, greatstorm.js; the auroras' four, aurora.js auroraVec4s)
  GREAT: 23, AUR0: 24, AUR1: 25, AUR2: 26, AUR3: 27, N: 28,
};
export const VORT_AT = 28, CHAIN_AT = VORT_AT + MAX_V * 4, FLASH_AT = CHAIN_AT + MAX_C * 2, STORM_AT = FLASH_AT + MAX_F * 2, GIANT_VEC4 = STORM_AT + MAX_V;
export const GIANT_FLOATS = GIANT_VEC4 * 4;
/** What the card's flags say: the air's halo round the limb, what glows of its own, the storm's paint baked, the look's limb. */
export const GFLAG = { HALO: 1, GLOW: 2, BAKE: 4, LIMB: 8 };
/**
 * What a giant costs the card, against the processor (COST's unit in gpu-worlds.js: a pixel of a world with no detail on
 * the processor, about 0.2 us): fixed, the trip; perPx, each pixel of the box; perWork, each pixel of the ball (the field at
 * every pixel, its relief's nine heights: dear). The processor's own: GIANT_K a pixel of the ball (17 ms for a screenful at
 * 1x is about 1.5 of them each). A real card's numbers are an estimate (none tried yet: a 3060 Ti is guessed at 0.03 a
 * pixel); a software one's (SwiftShader) are measured with tools/gpu-parity.mjs (a screenful at 1x
 * takes it about 30 ms, the processor 21; at 2x 119 against 39): never quicker than the processor's own JS, so left to
 * it unless the page forces the pass.
 */
export const GIANT_K = 1.5;
export const COST_GIANT = {
  card: { fixed: 2500, perPx: 0.02, perWork: 0.05, margin: 1 },
  software: { fixed: 8500, perPx: 0.16, perWork: 2.5, margin: 0.8 },
  always: { fixed: 0, perPx: 0, perWork: 0, margin: Infinity },
};

/**
 * Whether the card can draw a giant's setup (render.js sphereSetup's record): a disc with a flow, a ball (not the ground's
 * world, not its rings alone), its field within what the block holds and its painting the worlds' size. Rings are no
 * reason to refuse: they stay the processor's (see above). view: { W, H, FOCAL }.
 */
export function canDrawGiant(S, view) {
  if (!S || S.kind !== 'disc' || S.star || S.meshed || S.ringsOnly || !S.flow || !S.flow.GF || !S.flow.FR) return false;
  const GF = S.flow.GF, nv = S.flow.FR.card ? S.flow.FR.card.vs.length : GF.vort.length;
  if (nv > MAX_V || GF.chains.length > MAX_C || S.storms.length > MAX_F) return false;
  if (GF.TW !== TEX_W || GF.TH !== TEX_H || !S.tex) return false;
  return !!(view.W > 0 && view.H > 0);
}

const boxPx = (b) => (b[0] > b[2] || b[1] > b[3] ? 0 : (b[2] - b[0] + 1) * (b[3] - b[1] + 1));
/**
 * The box a giant's ball takes (its air included, its rings not): the setup's own where it has none; a ringed one's
 * worked out as sphereSetup does it for the ball alone. view: { W, H, FOCAL }.
 */
export function ballBox(S, view) {
  if (!S.ring) return [S.x0, S.y0, S.x1, S.y1];
  const { W, H, FOCAL } = view, ext = S.rad + S.aD, { cz, ocr, ocu } = S;
  if (!S.centered || !(cz > ext * 1.02)) return [S.x0, S.y0, S.x1, S.y1];
  const sx = W / 2 + (FOCAL * -ocr) / cz, sy = H / 2 - (FOCAL * -ocu) / cz, prad = (FOCAL * ext) / Math.sqrt(cz * cz - ext * ext), pr = prad * (1 + (ocr * ocr + ocu * ocu) / (cz * cz)) + 2;
  const e2 = cz * cz - ext * ext, reach = (c) => { const q = ext * Math.sqrt(c * c + e2); return [(c * cz - q) / e2, (c * cz + q) / e2]; };
  const [xa, xb] = reach(-ocr), [ya, yb] = reach(-ocu);
  const x0 = Math.max(0, Math.min(Math.floor(sx - pr), Math.floor(W / 2 + FOCAL * xa - 0.5) - 1)), x1 = Math.min(W - 1, Math.max(Math.ceil(sx + pr), Math.ceil(W / 2 + FOCAL * xb - 0.5) + 1));
  const y0 = Math.max(0, Math.min(Math.floor(sy - pr), Math.floor(H / 2 - FOCAL * yb - 0.5) - 1)), y1 = Math.min(H - 1, Math.max(Math.ceil(sy + pr), Math.ceil(H / 2 - FOCAL * ya - 0.5) + 1));
  // (never past the setup's own: the rings' box takes in the ball's)
  return [Math.max(x0, S.x0), Math.max(y0, S.y0), Math.min(x1, S.x1), Math.min(y1, S.y1)];
}
/** The pixels of a ball's disc (a grid of at most 12 x 12 rays in its box, the fill's own test): the card's and the processor's work. */
export function ballPx(S, box, view) {
  const { W, H, FOCAL } = view, [x0, y0, x1, y1] = box, w = x1 - x0 + 1, h = y1 - y0 + 1;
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
  return (hits / (nx * ny)) * w * h;
}

/**
 * The pass a giant's step takes, or null where it's too small to be worth a trip (under MIN_GIANT_PX of box) or the
 * card can't draw it. step: { b, S }; i the step's place in the worlds' list; view: { W, H, FOCAL, rings }. Returns { giant: true, i,
 * S, box, px, work (the ball's pixels), cpu (what the processor spends on them: the same unit as worthSending's), ring (its
 * rings' pass on the card, over its ball in the same trip, gpu-rings.js: null where view.rings is off or they won't go),
 * ringPass (its rings are the processor's, drawn over it) }. With rings on the card the box is the rings' (the setup's own).
 */
export const MIN_GIANT_PX = 4096;
export function planGiant(step, i, view) {
  const S = step && !step.cpu ? step.S : null;
  if (!canDrawGiant(S, view)) return null;
  const ring = planRing(S, view), box = ring ? ring.box : ballBox(S, view), px = boxPx(box);
  if (px === 0 || (px < MIN_GIANT_PX && !view.frame)) return null; // (in the one GPU frame a pass costs no trip: any size)
  const work = ballPx(S, ballBox(S, view), view);
  return { giant: true, i, S, box, px, work, cpu: work * GIANT_K + 0.05 * px + (ring ? RING_K * px : 0), ring, ringPass: !!S.ring && !ring };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ZERO = [0, 0, 0];
/** The noise table's seed term: gfx-style hash of (i, 7, 3, 9157)'s constant part, as giantflow.js's NT is made, for the shader's own hash. */
export const NT_KEY = ((Math.imul(7, 668265263) ^ Math.imul(3, 2147483647) ^ Math.imul(9157, 1274126177)) >>> 0);

/**
 * A giant as the shader's block reads it (vec4s), into out (a Float32Array of GIANT_FLOATS; the tests pass a Float64Array).
 * Every number is the field's own (giantflow.js) as flowFrame left it for the frame, the geometry as the worlds' block has
 * it (the eye from the middle in its own radius, along the view's axes). view: { W, H, FOCAL, scale, cam: { f, r, u } }.
 */
export function packGiant(run, view, out = new Float32Array(GIANT_FLOATS)) {
  out.fill(0);
  // (the vortices the card's frame's: the storms as their lives have them at mt, giantflow.js cardFrame, storm-life.js; the rest of the frame the same numbers)
  const S = run.S, GF = S.flow.GF, FR = S.flow.FR.card || S.flow.FR, L = GF.look, cam = view.cam, R = S.rad, scale = view.scale || view.W / 320;
  const put = (j, a = 0, b = 0, c = 0, d = 0) => { const k = j * 4; out[k] = a; out[k + 1] = b; out[k + 2] = c; out[k + 3] = d; };
  const ax = (v) => [dot(v, cam.f), dot(v, cam.r), dot(v, cam.u)];
  put(HEAD.VIEW, view.W, view.H, view.FOCAL, scale);
  put(HEAD.BOX, ...run.box);
  put(HEAD.OC, S.ocf / R, S.ocr / R, S.ocu / R, S.c2 / (R * R));
  put(HEAD.T0, ...ax(S.T0)); put(HEAD.T1, ...ax(S.T1)); put(HEAD.T2, ...ax(S.T2));
  put(HEAD.LD, ...ax(S.Ld));
  put(HEAD.GEO, R, FR.relX, FR.nrm, FR.mer);
  // (the octaves' reach in cells, as GiantFace.begin has it: a ball under 200 pixels across 8, else 4)
  const g = S.oo > R * R && (2 * view.FOCAL * R) / scale / Math.sqrt(S.oo - R * R) < 200 ? 8 : 4;
  put(HEAD.FLD, GF.kh, GF.k, GF.seed, g);
  put(HEAD.LOOK, L.streakK, L.billK, L.exposure, L.zonalK);
  const flags = (S.halo ? GFLAG.HALO : 0) | (S.tex && S.tex.glowC ? GFLAG.GLOW : 0) | (L.stormPaint === 'bake' ? GFLAG.BAKE : 0) | (S.limbW ? GFLAG.LIMB : 0);
  put(HEAD.RIM, ...L.rim, 0);
  put(HEAD.LIMB, ...(S.limbW || ZERO), 0);
  // (the vortices the eye can see anything of: one past the limb by more than its reach (its wake, its collar: 12 of its widths) left out, so the pixels' loop over them
  // is as short as the storms in view; the cloud map, with no eye, keeps them all; storm-life.js, 2027-01-02)
  const keep = seenVortices(FR, ax(S.T0), ax(S.T1), ax(S.T2), [S.ocf / R, S.ocr / R, S.ocu / R]);
  if (FR.cardFrame) FR.packed = keep;
  put(HEAD.EDGE, ...GF.edge, keep.length);
  put(HEAD.TROUGH, ...GF.trough, GF.chains.length);
  put(HEAD.PAL, GF.chi0, GF.iSpan, GF.sPol0, GF.sPol1);
  put(HEAD.POL, FR.polN, FR.polS, FR.khT, S.storms.length);
  put(HEAD.FLAGS, flags, S.halo ? 1 : 0, 0, 0);
  put(HEAD.GLOWC, ...((S.tex && S.tex.glowC) || ZERO), 0);
  put(HEAD.AIR, ...(S.rimC || ZERO), S.aD / R);
  put(HEAD.AIR2, S.atmo || 0, 0, 0, 0);
  const [P0, P1] = FR.ph;
  put(HEAD.PH0, P0.a, P0.w, P0.ox, P0.oy); put(HEAD.PH1, P1.a, P1.w, P1.ox, P1.oy); put(HEAD.PHZ, P0.oz, P1.oz, 0, 0);
  const SV = vecsOf(GF, FR);
  keep.forEach((k, q) => {
    const F = FR.vs[k], v = F.v, at = VORT_AT + q * 4;
    put(at, v.lat, F.lonC, v.w, v.chiK); put(at + 1, v.om0, v.sgn, v.k ?? 1, v.ob ?? 0); // (its life and its outbreak: storm-life.js)
    put(at + 2, v.armK, v.main ? 1 : 0, F.cs, F.sn); put(at + 3, F.c2, F.s2, v.lon0, v.great ? 1 : 0);
    if (v.great) put(HEAD.GREAT, v.great.eye, v.great.wall, v.great.arms, v.great.pitch);
  });
  // (each storm's look on the card: its kind, its wake's speed and side, a hash; giant-storm.js)
  keep.forEach((k, q) => put(STORM_AT + q, ...SV[k]));
  // the auroras (card only: the processor draws none; the cloud map, packMapBlock, has no world and so none)
  auroraVec4s(S.b ? auroraOf(S.b) : null, FR.mt || 0).forEach((a, i) => put(HEAD.AUR0 + i, ...a));
  GF.chains.forEach((c, q) => { const at = CHAIN_AT + q * 2; put(at, c.lat, c.del, c.lam, c.chiK); put(at + 1, FR.kh[q], c.s, 0, 0); });
  S.storms.forEach((s, q) => { const at = FLASH_AT + q * 2; put(at, s[0], s[1], s[2], s[3]); put(at + 1, s[4], 0, 0, 0); });
  return out;
}

/**
 * The indices of a frame's vortices the eye sees anything of: the eye's place from the ball's middle (oc, in its radius, the view's axes) and the ball's axes (T0..T2, the
 * view's); a vortex whose middle is past the limb by more than 12 of its widths of arc is left out. Inside the ball or with no eye (the cloud map): all.
 */
export function seenVortices(FR, T0, T1, T2, oc) {
  const e = [dot(oc, T0), dot(oc, T1), dot(oc, T2)], d = Math.hypot(e[0], e[1], e[2]), all = FR.vs.map((_, q) => q);
  if (!(d > 1.0001)) return all;
  const th = Math.acos(1 / d);
  return all.filter((q) => {
    const F = FR.vs[q], v = F.v, cl = Math.cos(v.lat), c = (cl * Math.cos(F.lonC) * e[0] + cl * Math.sin(F.lonC) * e[1] + Math.sin(v.lat) * e[2]) / d;
    return Math.acos(Math.max(-1, Math.min(1, c))) <= th + 12 * v.w + 0.05;
  });
}

const tabs = new WeakMap();
/**
 * A field's tables as the card's two float textures (made once a field): tab, NL x 1 RGBA32F: [the streamlines' label,
 * the jets' turn, the label's rate, 0] by latitude; pal, NI x 3 RGBA32F: row r's texel i the colors of streamline i's
 * floats 4r..4r+3 (0-2 mean, 3-5 lightest fifth, 6-8 darkest, 9 glow).
 */
export function packField(GF) {
  let P = tabs.get(GF);
  if (P) return P;
  const tab = new Float32Array(NL * 4), pal = new Float32Array(NI * 3 * 4);
  for (let i = 0; i < NL; i++) { tab[i * 4] = GF.chi[i]; tab[i * 4 + 1] = GF.om[i]; tab[i * 4 + 2] = GF.cr[i]; }
  for (let i = 0; i < NI; i++) for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { const q = r * 4 + c; pal[(r * NI + i) * 4 + c] = q < 10 ? GF.pal[i * 10 + q] : 0; }
  P = { tab, pal, nl: NL, ni: NI };
  tabs.set(GF, P);
  return P;
}
/** The painting as the card's RGBA8 layer (the worlds' own packing: its face). */
export const packPaint = (tex) => packTextures(tex).face;
export { TAPS };
