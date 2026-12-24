// The filmic tone curve of the GPU path (graphics setting TONE MAPPING: off / filmic): applied by one pass of the frame (src/render/gpu/compose-gl.js
// FS.tone, run by src/flight/render-post.js just before the palette and dither), so a bright light rolls off toward white instead of clipping and a dark
// scene keeps its shadows. This file holds the numbers once, for the shader and for its plain-JS twin (toneRgb: the tests, and a reference to read).
//
// What the picture holds at this point is an 8-bit frame (the card's frame is RGBA8, so nothing in it is brighter than white): the curve is applied to its light taken as
// linear (gamma 2.2) and is a filmic one in the sense that matters for it: the middle and the shadows are left as the game drew them (identity under the knee, so a dark scene
// keeps every shade it had and nothing is crushed), and above the knee a rational shoulder takes the light to `white` (under 1) as it nears clipping, so a bright face rolls
// off and never reaches pure white by itself; the brightest channel's color is also drawn toward its luma, so a saturated lamp or glint goes white in its middle, as film does.
// Exposure multiplies the light first (1 is the look the game had; the light slots of the next steps will drive it). Where the frame is a float one (frame.js colorMode 'hdr'),
// light brighter than 1 reaches this curve: shoulderHdr keeps the shoulder up to 1 (so a picture with nothing over white is the same to the byte) and adds a short tail above it,
// slope-continuous at 1, that nears pure white and never passes it (post-gl.js boundary). Card-only: the processor's path is left as it was.
export const TONE = {
  exposure: 1,        // the multiplier on the picture's light before the curve
  knee: 0.45,         // the linear light under which the picture is untouched
  white: 0.93,        // what the light at the top of the range (1 times exposure) comes to: pure white is never reached by the curve alone
  desat: 0.08,        // how far the brightest light is drawn toward white
  gamma: 2.2,
  shoulder: [0.8, 1.0],    // the brightest channel the desaturation fades in over
  luma: [0.2126, 0.7152, 0.0722],
};
export const TONE_MODES = ['off', 'filmic'];

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The shoulder's constant: the slope at the knee is 1 (no kink): s = (1 - knee) / (white - knee) - 1. */
export const shoulderS = (T = TONE) => (1 - T.knee) / (T.white - T.knee) - 1;
/** The curve on one linear channel (light in, light out, for light up to 1: above about 1.09 it passes 1 and must be clipped, or shoulderHdr used). */
export function shoulder(x, T = TONE) {
  if (x <= T.knee) return Math.max(0, x);
  const s = shoulderS(T), t = (x - T.knee) / (1 - T.knee);
  return T.knee + (T.white - T.knee) * ((1 + s) * t) / (1 + s * t);
}
/** The shoulder's slope at x = 1. */
export const shoulderSlope1 = (T = TONE) => ((T.white - T.knee) / (1 - T.knee)) ** 2;
/** shoulder for x <= 1, and above 1 a tail from `white` toward 1 with the shoulder's own slope at 1 (C1, monotonic, always under 1). */
export function shoulderHdr(x, T = TONE) {
  if (x <= 1) return shoulder(x, T);
  return 1 - (1 - T.white) * Math.exp((-shoulderSlope1(T) * (x - 1)) / (1 - T.white));
}
/** The float frame's curve on one pixel of linear light (any range), to linear light in 0..1: the shader's twin (post-gl.js boundary). */
export function toneLinear(rgb, o = {}) {
  const T = { ...TONE, ...o }, L = T.luma;
  let y = rgb.map((v) => shoulderHdr(Math.min(64, Math.max(0, v)) * T.exposure, T));
  const hi = smooth(T.shoulder[0], T.shoulder[1], Math.max(...y)) * T.desat, ly = L[0] * y[0] + L[1] * y[1] + L[2] * y[2];
  return y.map((v) => Math.min(1, Math.max(0, v + (ly - v) * hi)));
}
/** The curve on one pixel (bytes in, bytes out): the shader's arithmetic in float64. o: { exposure, desat } over TONE's. */
export function toneRgb(r, g, b, o = {}) {
  const T = { ...TONE, ...o }, L = T.luma;
  let y = [r, g, b].map((v) => shoulder(Math.pow(v / 255, T.gamma) * T.exposure, T));
  const hi = smooth(T.shoulder[0], T.shoulder[1], Math.max(...y)) * T.desat, ly = L[0] * y[0] + L[1] * y[1] + L[2] * y[2];
  y = y.map((v) => v + (ly - v) * hi);
  return y.map((v) => Math.round(Math.pow(Math.min(1, Math.max(0, v)), 1 / T.gamma) * 255));
}
/** The shader's uniform for a setting's value and the exposure: [exposure, desat, 0, 0], or null for off. */
export const toneUniform = (mode, exposure = TONE.exposure) => (mode === 'filmic' ? [exposure, TONE.desat, 0, 0] : null);
