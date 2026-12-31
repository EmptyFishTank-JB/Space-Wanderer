// A world's rings on the graphics card (the RENDERER row's GPU: src/render/gpu/), what of them the card can draw and what its
// shader reads. Pure, so it's tested in Node: the shader is gpu-rings-glsl.js's, the WebGL2 calls gpu-rings-draw.js's, and
// render-post.js hands a ringed world to the card (a gas giant's own pass, gpu-giant.js, or the worlds' run, gpu-worlds.js)
// with its rings as the last step of the same trip: the ball is drawn, the rings laid over what it left (the color and the
// depth, still on the card), and the box read back once.
//
// What the processor draws, and so the card (render.js sphereFill, the rings' part): for every pixel of the world's box the
// ray meets the equator's plane tr km out; where that is in front (nearer than the ball's pixel or anything nearer drawn
// there) and between the edges, the sheet's opacity is celestial.js ringProfile (a world with real rings, Sol's: each band's
// own, its gaps empty, averaged over the radii a pixel spans there, with a fine grain as you come near; any other: the noise
// bands every generated ring has) times 0.9, faded in over the first 6 to 96 km of distance (the rocks stand for it close
// up), times ringletK (Mavis 1102's ringlets). It is the band's tint (or the ring's) at 0.5 + 0.5 |cos| of the light on the
// plane, or at 0.12 in the world's shadow (a cylinder of the world's radius along the light, its edge as soft as the star's disc seen from
// there and a pixel make it: on the unlit face only the floor, ringlight.js planetShadow), laid over what's there by that
// opacity; a pixel whose opacity is over a half takes the ring's depth. The light on the sheet is scatter.js ringLight's, step by
// step: the lit face (with the ice's opposition surge) or the unlit one (only what comes through, tau exp(-tau / mu): dense
// bands dark), each band's dust fraction (its tint texel's fourth number) forward-scattering the sun's light when the eye looks
// toward it, added over the blend. The rings' shadow on the ball is found per pixel of the ball from the depth it left (render.js
// sphereFill's ringsOnly step, ringlight.js ringShadowSoft): the sun's ray from the ball's point to the sheet, its opacity there, over the pixel and the
// star's disc (eight taps), eased out toward the night side with the ball's own light.
//
// The profile goes to the card as a one-row float texture: a band a texel (its radii in and out, its opacity), its tint a
// texel the same distance on (and its dust fraction, in the tint's fourth number), a gap a texel after those (its radii, and the
// opacity of the band it cuts), the shader summing them as ringProfile does; the numbers it can't tabulate (the ringlets, the
// lighting) are in the block.
import { ringBandAt } from '../render/celestial.js';
import { bandDust } from '../render/scatter.js';

/** The most bands and gaps a profile holds (Uranus's eleven bands, Saturn's six gaps); a ring with more stays the processor's. */
export const MAX_B = 32, MAX_G = 16;
/** The profile texture's width: the bands, their tints, then the gaps. Its row is one texel high. */
export const PROF_W = 2 * MAX_B + MAX_G;
/** The block's vec4s and what each holds (see packRing). */
export const RING_VEC4 = 9, RING_FLOATS = RING_VEC4 * 4;
export const HEAD = { VIEW: 0, BOX: 1, EYE: 2, AXIS: 3, LIGHT: 4, EDGES: 5, KIND: 6, TINT: 7, EXTRA: 8 };
/**
 * What the processor spends on a ring's pixels (a plane met and a profile read at every pixel of the box), per pixel of the
 * box, in worthSending's unit (a pixel of a world with no detail: about 0.2 us). The card's own cost for them (a second light
 * pass over the same box) is the pass's perPx already.
 */
export const RING_K = 0.5;

/**
 * Whether the card can draw a world's rings from its setup (render.js sphereSetup's record): it has some, they're drawn with the
 * ball (not alone: a giant you're down in has the processor's air over them), and the profile fits the table. view: { W, H, rings }
 * (rings: the drawer for them exists: render-post.js says so for the frame).
 */
export function canDrawRing(S, view) {
  if (!S || !S.ring || S.kind !== 'disc' || S.ringsOnly || S.star || S.meshed || !view || !view.rings) return false;
  const G = S.ring;
  return !(G.bands && (G.bands.length > MAX_B || (G.gaps || []).length > MAX_G)) && view.W > 0 && view.H > 0;
}
/** The ring pass a setup takes ({ S, box }: its own box, the rings' in it), or null where the card can't draw them. */
export function planRing(S, view) {
  return canDrawRing(S, view) ? { S, box: [S.x0, S.y0, S.x1, S.y1] } : null;
}

const profiles = new WeakMap();
/**
 * A ring's profile as the card's texture (PROF_W x 1 RGBA32F, made once a geometry's bands): texel i the band i: [in, out
 * (radii), opacity, 0]; texel MAX_B + i its tint [r, g, b, dust fraction]; texel 2 MAX_B + j the gap j: [in, out, the opacity of the band it
 * cuts, 0]. A ring without bands (a generated one) has an empty profile: its noise is the shader's own.
 */
export function packProfile(G) {
  const key = G.bands || G;
  let P = profiles.get(key);
  if (P && P.gaps === G.gaps) return P.data;
  const data = new Float32Array(PROF_W * 4);
  (G.bands || []).forEach((b, i) => { data.set([b.inner, b.outer, b.k, 0], i * 4); data.set([...b.tint, bandDust(b)], (MAX_B + i) * 4); });
  (G.gaps || []).forEach((g, j) => { const b = ringBandAt(G, (g.inner + g.outer) / 2); data.set([g.inner, g.outer, b ? b.k : 0, 0], (2 * MAX_B + j) * 4); });
  profiles.set(key, { gaps: G.gaps, data });
  return data;
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/**
 * A ring pass as the shader's block reads it (vec4s), into out (a Float32Array of RING_FLOATS; the tests pass a Float64Array).
 * Every number is worked out here in float64 and small: the eye's place and the plane's axis in the world's radii along the
 * view's axes (forward, right, up: a pixel's ray is (1, dx, dy)), the light the same, the light's strength on the plane.
 *   [0] W, H, FOCAL, 0         [1] the box x0, y0, x1, y1      [2] the eye from the world's middle (radii), the radius (km)
 *   [3] the axis, the eye's height over the plane (radii)      [4] the light, 0.5 + 0.5 |light . axis|
 *   [5] inner, outer (radii), bands, gaps      [6] ringlets, 1 where it has bands, the light . the axis (signed: which side of the sheet the sun is on), 1 seen from inside the air      [7] the tint, the star's angular radius (tan)
 *   [8] the card's own (plan.extra, docs/ring-rocks/README.md; zeros without): the layer's thickness (km), its ice share (the sparkle), the eye's height over the plane (km), 1 on
 * view: { W, H, FOCAL, cam: { f, r, u } }.
 */
export function packRing(plan, view, out = new Float32Array(RING_FLOATS)) {
  out.fill(0);
  const S = plan.S, G = S.ring, R = S.rad, cam = view.cam, ax = (v) => [dot(v, cam.f), dot(v, cam.r), dot(v, cam.u)];
  const put = (j, a = 0, b = 0, c = 0, d = 0) => { const k = j * 4; out[k] = a; out[k + 1] = b; out[k + 2] = c; out[k + 3] = d; };
  put(HEAD.VIEW, view.W, view.H, view.FOCAL, 0);
  put(HEAD.BOX, ...plan.box);
  put(HEAD.EYE, S.ocf / R, S.ocr / R, S.ocu / R, R);
  put(HEAD.AXIS, S.fA, S.rA, S.uA, S.ocA / R);
  put(HEAD.LIGHT, ...ax(S.Ld), 0.5 + 0.5 * Math.abs(dot(S.Ld, S.ringA)));
  put(HEAD.EDGES, G.inner, G.outer, G.bands ? G.bands.length : 0, G.bands ? (G.gaps || []).length : 0);
  put(HEAD.KIND, G.ringlets || 0, G.bands ? 1 : 0, dot(S.Ld, S.ringA));
  out[HEAD.KIND * 4 + 3] = plan.inAir ? 1 : 0; // (seen from inside a giant's air, the card's own: the sheet as opaque as the way's slant through it makes it)
  put(HEAD.TINT, ...G.tint, S.sunTan || 0);
  if (plan.extra) put(HEAD.EXTRA, ...plan.extra);
  return out;
}
