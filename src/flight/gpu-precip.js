// What falls round the eye, on the graphics card (unified terrain stage 4): rain as streaks, snow as flakes, and far sheets of rain driven by the wind, from the weather at the eye (wx-here.js: the
// same field the clouds overhead are drawn from). One pass of the one GPU frame (src/render/gpu/frame.js), after the world and before the cab: instanced quads with no buffer at all (each drop is
// its instance's hash), laid in by the frame's depth (a hull, the ground, the cab's own body are in front of the rain), the color blended on, the depth left as it was. No readback.
//
// Each drop has a place in a box round the eye that is a lattice of the WORLD (its body-fixed meters, wrapped by the box's side), carried down and along by its speed class and the wind: so drops do
// not travel with the eye, and the same moment is the same rain. The streak is the drop's path over the exposure as the eye sees it (its velocity less the eye's own: driving into rain slants it),
// a pixel wide with its edges smooth (a slanted streak is a thin line, not a stair of blocks), and never shorter than a few pixels: a drop whose streak would be shorter is drawn that long and that
// much fainter, since at 320 x 180 a one- or two-pixel speck reads as noise, not rain. Its light is added with only a third of its share of what is behind taken away, so a streak never darkens a
// bright sky into gray specks. How heavy the rain is shows in how many streaks there are (in proportion), each about as plain in a drizzle as in a downpour. A snowflake is a soft round spot 1.8 cm
// across, one smaller than a pixel as faint as its share of it. Snow flutters on whole-number turns of the 600 s clock. The far layer is a box four times the size, fewer and fainter streaks whose
// density runs in bands down the wind (the sheets).
// Methane rain (Titan, Nyxar): big slow drops (about 1.6 m/s in the thick cold air and low gravity) stained by the tholins.
import { gpuDevice, gpuMade, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { frameOf } from '../render/gpu/frame.js';
import { build } from '../render/gpu/compose-gl.js';
import { glError } from '../render/gpu/gl-check.js';

/** The layers: the box's side (m), the most drops, the streak's exposure (s), the fade near the eye (m). */
export const PRECIP_LAYERS = {
  rainNear: { side: 6, max: 1400, exposure: 0.05, near: 0.3 },
  rain: { side: 24, max: 2600, exposure: 0.035, near: 1.5 },
  far: { side: 120, max: 1400, exposure: 0.05, near: 8 },
  snowNear: { side: 6, max: 1500, exposure: 0.006, near: 0.25 },
  snow: { side: 22, max: 3200, exposure: 0.006, near: 1.2 },
};
/** How far ahead of the eye a layer's box is centered, in sides: the window over the world's drops that the view sees most of. */
export const AHEAD = 0.4;
/** The speed classes' shares of the layer's fall speed. */
export const CLASS_K = [0.82, 0.94, 1.06, 1.18];

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
`;
export const PRECIP_VS = `${HEAD}
uniform vec4 uView;     // W, H, focal, the render scale
uniform vec3 uF, uR, uU; // the camera's axes (body frame)
uniform vec3 uUp;       // the world's up at the eye (body frame)
uniform vec4 uBox;      // the box's side (m), the streak's exposure (s), the fade near the eye (m), the layer (0 rain, 1 snow, 2 the far sheets)
uniform vec4 uShift[4]; // per speed class: the lattice's offset (m, in [0, side)), its fall speed (m/s)
uniform vec3 uWind;     // the wind (m/s, body frame)
uniform vec3 uCamV;     // the eye's own velocity (m/s, body frame)
uniform vec4 uCol;      // the drops' light (0..1) and their opacity
uniform vec4 uSheet;    // the wind's way along the ground (unit), the bands' phase (rad)
uniform vec4 uMisc;     // the clock (s, 0..600), the eye's place in the box (m, xyz below)
uniform vec3 uEyeBox;   // the eye's body-fixed meters wrapped by the side (the sheets' anchor)
uniform vec3 uAhead;    // the box's middle from the eye (m, body frame): ahead of it, so most of the box is in view (the drops stay the world's: only the window moves)
out float vIz;
out float vA;
out vec2 vQ;  // the pixel's place on the drop: along the streak from its head, across it (render pixels)
out vec2 vLR; // the streak's length, its half width (a flake's radius), render pixels
uint ph(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float hf(uint x) { return float(ph(x) & 0xffffffu) / 16777216.0; }
void main() {
  uint id = uint(gl_InstanceID);
  int cls = gl_InstanceID & 3;
  float side = uBox.x;
  bool snow = uBox.w > 0.5 && uBox.w < 1.5;
  vec3 p0 = vec3(hf(id * 4u + 1u), hf(id * 4u + 2u), hf(id * 4u + 3u)) * side;
  vec3 rel = mod(p0 + uShift[cls].xyz - uAhead, side) - 0.5 * side + uAhead;
  float spd = uShift[cls].w, h4 = hf(id * 4u + 7u);
  vec3 vD = -uUp * spd + uWind;
  if (snow) {
    // a flake's flutter: two whole-number turns of the clock a flake, its own phase
    vec3 e = normalize(cross(uUp, abs(uUp.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0))), n = cross(uUp, e);
    float k1 = floor(60.0 + 90.0 * h4), k2 = floor(45.0 + 70.0 * hf(id * 4u + 9u)), t = uMisc.x / 600.0 * 6.2831853;
    rel += (e * sin(k1 * t + h4 * 6.28) + n * cos(k2 * t + h4 * 3.1)) * 0.22;
    vD += (e * cos(k1 * t + h4 * 6.28) * k1 + n * -sin(k2 * t + h4 * 3.1) * k2) * 0.22 * 6.2831853 / 600.0;
  }
  vec3 vRel = vD - uCamV;
  vec3 tail = rel - vRel * uBox.y;
  float zH = dot(rel, uF), zT = dot(tail, uF);
  vec3 rw = abs(rel - uAhead);
  float a = uCol.w * (1.0 - smoothstep(0.36 * side, 0.5 * side, max(rw.x, max(rw.y, rw.z)))) * smoothstep(uBox.z, uBox.z * 3.0 + 0.3, zH);
  if (uBox.w > 1.5) a *= smoothstep(-0.2, 1.0, sin(dot(mod(rel + uEyeBox, side), uSheet.xyz) * 6.2831853 / (side * 0.25) - uSheet.w)); // (the sheets: bands a quarter of the box apart running down the wind)
  int c = gl_VertexID;
  if (zH < 0.25 || zT < 0.25 || a < 0.004) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); vIz = 0.0; vA = 0.0; vQ = vec2(0.0); vLR = vec2(0.0); return; }
  vec2 sH = vec2(uView.x * 0.5 + uView.z * dot(rel, uR) / zH, uView.y * 0.5 - uView.z * dot(rel, uU) / zH);
  vec2 sT = vec2(uView.x * 0.5 + uView.z * dot(tail, uR) / zT, uView.y * 0.5 - uView.z * dot(tail, uU) / zT);
  vec2 d = sT - sH;
  float L0 = length(d), k = uView.w, L, R, aK;
  vec2 dir = L0 > 1e-3 ? d / L0 : vec2(0.0, 1.0), pp = vec2(-dir.y, dir.x);
  if (snow) {
    // a flake 1.8 cm across (the clumps a snowfall is made of), a round soft spot; one smaller than a pixel is as faint as its share of the pixel (never a hard square)
    // (the oceans rework: a flake near the eye is out of focus and moving, not a disc a dozen pixels across: its radius held to 1.3 pixels, a bigger one fainter by its size, its dash to 5: spriteOf)
    float D = uView.z * 0.018 / zH;
    R = clamp(0.5 * D, 0.55 * k, 1.3 * k); aK = clamp(D * D / (4.0 * R * R), 0.25, 1.0) * clamp(2.6 * k / max(D, 1e-3), 0.3, 1.0); L = min(L0, 5.0 * k);
  } else {
    // a streak a pixel wide (at 320 x 180), never shorter than a few pixels (a short one is a speck, not rain: it is drawn that long and that much fainter), a long one a little fainter
    float Lmin = (uBox.w > 1.5 ? 6.0 : 3.5) * k;
    R = 0.5 * k; L = max(L0, Lmin);
    aK = clamp(sqrt(L0 / Lmin), 0.3, 1.0) * clamp(sqrt(16.0 * k / L), 0.5, 1.0) * smoothstep(0.1 * k, 0.8 * k, L0);
  }
  float pad = R + 1.0, al = (c & 1) == 0 ? -pad : L + pad, ac = ((c & 2) == 0 ? -1.0 : 1.0) * pad;
  vec2 q = sH + dir * al + pp * ac;
  gl_Position = vec4(q / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  vIz = 1.0 / zH; vA = a * aK; vQ = vec2(al, ac); vLR = vec2(L, R);
}`;
export const PRECIP_FS = `${HEAD}
uniform sampler2D uBaseZ;
uniform vec4 uCol;
uniform vec4 uBox;
in float vIz;
in float vA;
in vec2 vQ;
in vec2 vLR;
layout(location = 0) out vec4 oColor;
void main() {
  if (zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0)) > vIz) discard; // (behind what the frame holds there: a hull, the ground, the cab)
  float L = vLR.x, R = vLR.y, t = clamp(vQ.x, 0.0, L), s = length(vec2(vQ.x - t, vQ.y)); // (the pixel's distance from the streak's line: a capsule)
  if (uBox.w > 0.5 && uBox.w < 1.5) {
    // a flake: a soft round spot, laid over what is behind it
    float a = vA * smoothstep(R + 0.8, R - 0.6, s);
    if (a < 0.002) discard;
    oColor = vec4(uCol.rgb * a, a);
  } else {
    // a streak: the line's share of the pixel (smooth across it, so a slanted streak is a thin line and not a stair of blocks), brightest at the head; the light ADDED with only a little of what is behind
    // taken away (a third of the share), so rain never darkens the sky into specks
    float a = vA * clamp(R + 0.5 - s, 0.0, 1.0) * (1.0 - 0.55 * t / max(L, 1e-3));
    if (a < 0.002) discard;
    oColor = vec4(uCol.rgb * a, a * 0.33);
  }
}`;

/**
 * The water on a cockpit's glass that is not a model's pane (a shipyard ship's canopy, the struts' flat cockpit, the helm's windows under the walk's cover): one full-screen pass over the frame, the
 * drops on the screen (the glass moves with the eye), each a little lens 3 to 8 pixels across that shows the frame behind it turned over and drawn small round its middle (the frame read where it
 * stands, four taps averaged: no readback), a darker rim and a glint (a one-pixel drop showing one far pixel was noise, and the color fringes split it into colors);
 * beads that land and stay a while and runners sliding down the screen's down (the world's up through the camera), faster where the craft moves. Not on the cockpit's own pixels (its depth is the
 * eye's own range, gpu-models-glsl.js), nor under the walk's cover, laid over after.
 */
export const GLASS_VS = `${HEAD}
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
export const GLASS_FS = `${HEAD}
uniform sampler2D uBaseZ;
uniform sampler2D uBaseC;
uniform vec4 uView;    // W, H, focal, the render scale
uniform vec4 uGlass;   // the rain on the glass, its wet, the clock (s, 0..600), the air's push (0..1)
uniform vec2 uDown;    // the screen's down for the water (unit; y down the picture, as the frame's rows run)
layout(location = 0) out vec4 oColor;
float gh(vec2 c) { return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }
// the frame behind the glass at picture pixel p (as the frame's rows run), held inside the picture
vec3 behind(vec2 p) { return texelFetch(uBaseC, ivec2(clamp(p, vec2(0.5), uView.xy - 0.5)), 0).rgb; }
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  if (zDecode(texelFetch(uBaseZ, P, 0)) >= 999.0) discard; // (the cockpit's own: its depth is past the world's, in the eye's range)
  float k = uView.w, rain = uGlass.x, wet = uGlass.y, t = uGlass.z;
  vec2 px = gl_FragCoord.xy / k; // (picture pixels at 320 x 180; the frame's rows run down the picture)
  vec2 dn = uDown, ac = vec2(-dn.y, dn.x);
  vec2 g = vec2(dot(px, ac), dot(px, dn));
  // A drop is a little lens a few pixels across (never one pixel: a lone bright pixel is noise, and the color fringes split it into colors): the view behind it turned over and drawn small round its
  // middle (the sky in its lower half, the ground in its upper), a darker rim where the glass bends the light away, a glint up toward the light. e: the pixel from the drop's middle (picture pixels,
  // across and down), r its radius; cov the drop's share of the pixel.
  float cov = 0.0, r = 1.0; vec2 e = vec2(0.0);
  // beads: 12-pixel cells, each its own moment, a drop 3 to 8 pixels across
  vec2 q = g / 12.0, c = floor(q), f = q - c;
  float h1 = gh(c), h2 = gh(c + 17.3), h3 = gh(c + 41.9);
  float per = 600.0 / floor(40.0 + 160.0 * h2), ep = floor(t / per + h1);
  if (gh(c + ep * 7.31) < 0.34 * rain + 0.22 * wet) {
    float rb = 1.5 + 2.5 * h3 * h3;
    vec2 ctr = vec2(rb + (12.0 - 2.0 * rb) * h2, rb + (12.0 - 2.0 * rb) * gh(c + 5.7));
    vec2 eb = f * 12.0 - ctr;
    float cb = clamp(rb + 0.5 - length(eb), 0.0, 1.0);
    if (cb > cov) { cov = cb; r = rb; e = eb; }
  }
  // runners: lanes 14 pixels apart down the screen's down, at whole turns of the clock (faster with the air's push): a head a little longer than wide, a thin wet trail behind it
  float lane = floor(g.x / 14.0), lh = gh(vec2(lane, 3.7)), trail = 0.0, tx = 0.0;
  if (lh < 0.4 * rain) {
    float kk = floor(4.0 + 10.0 * gh(vec2(lane, 9.1))) * (1.0 + floor(3.0 * uGlass.w)), run = 220.0;
    float s = fract(t * kk / 600.0 + gh(vec2(lane, 5.3))) * run, y = mod(g.y, run), dy = y - s;
    tx = g.x - (lane + 0.5) * 14.0;
    float rh = 1.8 + 0.8 * gh(vec2(lane, 7.7));
    vec2 eh = vec2(tx, dy * 0.7);
    float ch = clamp(rh + 0.5 - length(eh), 0.0, 1.0);
    if (ch > cov) { cov = ch; r = rh; e = eh; }
    if (dy < 0.0 && dy > -30.0) trail = clamp(1.0 - abs(tx), 0.0, 1.0) * (1.0 + dy / 30.0);
  }
  if (cov <= 0.0 && trail < 0.15) discard;
  vec3 bg = texelFetch(uBaseC, P, 0).rgb, col = bg;
  if (trail > 0.0) col = mix(bg, behind(gl_FragCoord.xy + ac * k * sign(tx) * -1.0) * 1.06, min(trail, 0.7)); // (the trail: the view a pixel aside, a film of water)
  if (cov > 0.0) {
    vec2 n = e / r; // (0 in the middle, 1 at the rim; y down)
    // the view turned over and drawn small: the drop's pixel maps to the far side of its middle, a few times out (four taps a pixel apart, so it is the view's colors and not one pixel's)
    vec2 m = gl_FragCoord.xy - (e.x * ac + e.y * dn) * k * 2.2;
    vec3 lens = (behind(m + vec2(-0.5, -0.5) * k) + behind(m + vec2(0.5, -0.5) * k) + behind(m + vec2(-0.5, 0.5) * k) + behind(m + vec2(0.5, 0.5) * k)) * 0.25;
    float rim = smoothstep(0.45, 1.0, length(n));
    vec3 d = lens * (0.95 - 0.3 * rim) + vec3(0.9, 0.93, 1.0) * (0.42 * smoothstep(0.5, 0.0, length(n - vec2(-0.35, -0.45))) + 0.1 * smoothstep(0.35, 0.0, abs(length(n) - 0.75)) * step(0.3, n.y));
    col = mix(col, d, cov);
  }
  oColor = vec4(col, 1.0);
}`;

/**
 * PRECIP_VS's sprite for a drop (its JS twin, for the tests): mode 0 rain (or 2 the far sheets), 1 snow; zH its distance along the view (m), L0 its streak's length on the screen (render pixels: its
 * velocity against the eye's over the exposure, projected), focal (render pixels), k the render scale. Returns { L (the streak's length), R (its half width), aK (its opacity's factor) }.
 */
export function spriteOf(mode, zH, L0, focal, k = 1) {
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, cl = (x, a, b) => Math.max(a, Math.min(b, x));
  if (mode === 1) {
    const D = (focal * 0.018) / zH, R = cl(0.5 * D, 0.55 * k, 1.3 * k);
    return { L: Math.min(L0, 5 * k), R, aK: cl((D * D) / (4 * R * R), 0.25, 1) * cl((2.6 * k) / Math.max(D, 1e-3), 0.3, 1) };
  }
  const Lmin = (mode === 2 ? 6 : 3.5) * k, L = Math.max(L0, Lmin);
  return { L, R: 0.5 * k, aK: cl(Math.sqrt(L0 / Lmin), 0.3, 1) * cl(Math.sqrt((16 * k) / L), 0.5, 1) * sm(0.1 * k, 0.8 * k, L0) };
}
const fr = (x, m) => ((x % m) + m) % m;
/**
 * The pass's numbers for a frame (pure: tests read it): from the weather (wx-here.js groundWeather's { kind, rain, snow, overcast }), the wind ({ dir (body frame unit), ms }), the eye (eyeM: its
 * body-fixed meters, float64; up: the world's up there; camV: its velocity m/s, body frame), the mission's clock mt (s), the star's height sunUp (-1..1) and the gravity g (m/s2).
 * Returns { layers: [{ name, n, side, exposure, near, mode, shift (16 floats), col [r, g, b, a] }], sheet [x, y, z, phase], eyeBox [x, y, z] } or null (nothing falls).
 */
export function precipFrame(W, wind, eye, mt, sunUp = 0.5, g = 9.81, sky = null) {
  if (!W || !(W.rain > 0.004 || W.snow > 0.004)) return null;
  const meth = W.kind === 2, up = eye.up, wd = wind && wind.dir ? wind.dir : [0, 0, 0], ms = wind ? wind.ms || 0 : 0;
  const day = Math.max(0, Math.min(1, (sunUp + 0.12) / 0.37)), light = 0.08 + 0.92 * (day * day * (3 - 2 * day)) * (1 - 0.3 * (W.overcast || 0));
  // (a drop shows the sky it bends to the eye, a little brighter at its rim: the sky's color, grayed by the overcast; methane's tholin stain)
  const s0 = sky || [150, 175, 210], L = (0.3 * s0[0] + 0.55 * s0[1] + 0.15 * s0[2]) / 255, ov = W.overcast || 0;
  const skyN = [0, 1, 2].map((i) => Math.min(1, (s0[i] / 255) * (1 - ov) + L * ov) * 1.2 + 0.08);
  const tint = meth ? [0.98, 0.72, 0.38].map((v, i) => v * skyN[i]) : skyN;
  const layers = [];
  const wrap = (side) => [fr(eye.eyeM[0], side), fr(eye.eyeM[1], side), fr(eye.eyeM[2], side)];
  const lay = (name, P, v0, windK, amount, alpha, mode) => {
    const n = Math.round(P.max * Math.min(1, amount));
    if (n < 4) return;
    const e = wrap(P.side), shift = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      const v = v0 * CLASS_K[c];
      // (the lattice moves with the drops: down at its speed, along with the wind; the eye's own place subtracted, all in float64 then wrapped, so the card's float32 holds small numbers)
      for (let k = 0; k < 3; k++) shift[c * 4 + k] = fr(-up[k] * v * mt + wd[k] * ms * windK * mt - e[k], P.side);
      shift[c * 4 + 3] = v;
    }
    const c = mode === 1 ? (meth ? [0.95, 0.86, 0.7] : [1, 1, 1]).map((v) => v * (0.25 + 0.75 * light)) : tint.map((v) => Math.min(1, v * light));
    layers.push({ name, n, side: P.side, exposure: P.exposure, near: P.near, mode, shift, windK, col: [c[0], c[1], c[2], alpha] });
  };
  const gk = Math.sqrt(Math.max(0.05, g) / 9.81);
  if (W.rain > 0.004) {
    const v0 = meth ? 1.6 : Math.min(9, 7 * gk), a = (meth ? 1.3 : 1) * (0.75 + 0.25 * W.rain);
    // (each streak about as plain in a drizzle as in a downpour: how much rain there is shows in how many there are, the layers' counts in proportion to the rain)
    lay('rainNear', PRECIP_LAYERS.rainNear, v0, 1, W.rain, 0.52 * a, 0);
    lay('rain', PRECIP_LAYERS.rain, v0, 1, W.rain, 0.4 * a, 0);
    lay('far', PRECIP_LAYERS.far, v0, 1, W.rain * W.rain, 0.24 * a, 2);
  }
  if (W.snow > 0.004) {
    const v0 = meth ? 0.6 : 1.0;
    lay('snowNear', PRECIP_LAYERS.snowNear, v0, 0.85, W.snow, 0.9, 1);
    lay('snow', PRECIP_LAYERS.snow, v0, 0.85, W.snow, 0.8, 1);
  }
  if (!layers.length) return null;
  // the sheets' way along the ground (the wind's, or east) and their phase: a whole number of the band's lengths in the clock's turn
  const sx = wd[0] - up[0] * (wd[0] * up[0] + wd[1] * up[1] + wd[2] * up[2]), sy = wd[1] - up[1] * (wd[0] * up[0] + wd[1] * up[1] + wd[2] * up[2]), sz = wd[2] - up[2] * (wd[0] * up[0] + wd[1] * up[1] + wd[2] * up[2]);
  const sl = Math.hypot(sx, sy, sz) || 1, bands = Math.max(1, Math.round((ms * 600) / (PRECIP_LAYERS.far.side * 0.25)));
  return { layers, sheet: [sx / sl, sy / sl, sz / sl, fr((mt / 600) * bands, 1) * 2 * Math.PI], eyeBox: wrap(PRECIP_LAYERS.far.side), wind: [wd[0] * ms, wd[1] * ms, wd[2] * ms], up, clock: fr(mt, 600) };
}

const MAX_FAILS = 3;
export class GpuPrecip {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    if (dev.zMode !== 'float') throw new Error('the rain wants float render targets');
    this.p = build(gl, PRECIP_VS, PRECIP_FS, dev.zMode, 'precipitation');
    gl.useProgram(this.p); gl.uniform1i(gl.getUniformLocation(this.p, 'uBaseZ'), 0);
    this.u = {};
    for (const n of ['uView', 'uF', 'uR', 'uU', 'uUp', 'uBox', 'uShift', 'uWind', 'uCamV', 'uCol', 'uSheet', 'uMisc', 'uEyeBox', 'uAhead']) this.u[n] = gl.getUniformLocation(this.p, n);
    this.vao = gl.createVertexArray();
    this.last = null;
    this.gp = build(gl, GLASS_VS, GLASS_FS, dev.zMode, 'glass water');
    gl.useProgram(this.gp); gl.uniform1i(gl.getUniformLocation(this.gp, 'uBaseZ'), 0); gl.uniform1i(gl.getUniformLocation(this.gp, 'uBaseC'), 1);
    this.gu = { view: gl.getUniformLocation(this.gp, 'uView'), glass: gl.getUniformLocation(this.gp, 'uGlass'), down: gl.getUniformLocation(this.gp, 'uDown') };
  }
  /** The water on a cockpit's glass (GLASS_FS) over the frame: g the four glass numbers (gpu-wx-ground-glsl.js glassWxNow), down the screen's down (unit, y down the picture). True once drawn. */
  glass(g, view, down) {
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try {
      const gl = this.gl, Fr = frameOf(this.dev);
      const was = Fr.deferred; Fr.deferred = true;
      Fr.begin([0, 0, Fr.w - 1, Fr.h - 1], { z: 0, c: 1 });
      Fr.deferred = was;
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
      gl.useProgram(this.gp); gl.bindVertexArray(this.vao);
      gl.uniform4f(this.gu.view, view.W, view.H, view.FOCAL, view.scale ?? view.W / 320);
      gl.uniform4f(this.gu.glass, g[0], g[1], g[2], g[3]); gl.uniform2f(this.gu.down, down[0], down[1]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.bindVertexArray(null);
      Fr.commit();
      const err = glError(this, gl, `glass water|${Fr.w}x${Fr.h}`);
      if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the glass's water`);
      this.fails = 0; gpuOk(); return true;
    } catch (e) {
      this.error = String((e && e.message) || e);
      if (++this.fails >= MAX_FAILS) console.warn('The rain shader failed three times in a row: no rain is drawn until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
  /** The frame's precipitation laid in (P: precipFrame's; view { W, H, FOCAL, scale, f, r, u } in the body frame; camV m/s body frame). True once drawn; false where the card failed. */
  draw(P, view, camV) {
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try { this.pass(P, view, camV); this.fails = 0; gpuOk(); return true; } catch (e) {
      this.error = String((e && e.message) || e);
      if (++this.fails >= MAX_FAILS) console.warn('The rain shader failed three times in a row: no rain is drawn until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
  pass(P, view, camV) {
    const gl = this.gl, Fr = frameOf(this.dev), u = this.u;
    const was = Fr.deferred; Fr.deferred = true;
    Fr.begin([0, 0, Fr.w - 1, Fr.h - 1], { z: 0 });
    Fr.deferred = was;
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); // (the depth stays what it was)
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.useProgram(this.p); gl.bindVertexArray(this.vao);
    gl.uniform4f(u.uView, view.W, view.H, view.FOCAL, view.scale ?? view.W / 320);
    gl.uniform3fv(u.uF, view.f); gl.uniform3fv(u.uR, view.r); gl.uniform3fv(u.uU, view.u);
    gl.uniform3fv(u.uUp, P.up); gl.uniform3fv(u.uCamV, camV || [0, 0, 0]);
    gl.uniform4fv(u.uSheet, P.sheet); gl.uniform4f(u.uMisc, P.clock, 0, 0, 0); gl.uniform3fv(u.uEyeBox, P.eyeBox);
    let draws = 0, drops = 0;
    for (const L of P.layers) {
      gl.uniform4f(u.uBox, L.side, L.exposure, L.near, L.mode);
      const k = L.side * AHEAD; gl.uniform3f(u.uAhead, view.f[0] * k, view.f[1] * k, view.f[2] * k);
      gl.uniform4fv(u.uShift, L.shift);
      gl.uniform3f(u.uWind, P.wind[0] * L.windK, P.wind[1] * L.windK, P.wind[2] * L.windK);
      gl.uniform4fv(u.uCol, L.col);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, L.n); draws++; drops += L.n;
    }
    gl.disable(gl.BLEND);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindVertexArray(null);
    Fr.counts.uploads++;
    Fr.commit();
    this.last = { draws, drops, layers: P.layers.map((L) => `${L.name}:${L.n}`).join(' ') };
    const err = glError(this, gl, `precip|${Fr.w}x${Fr.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the rain`);
  }
}
let current = null, stand = undefined, brokeGen = -1;
/** The precipitation's drawer on the card as it is now, or null (no card, lost, or its shader would not build). */
export function gpuPrecip() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuPrecip(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The rain shader would not build here: no rain is drawn.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (draw(P, view, camV)), null for none, undefined for the real one again. */
export function setGpuPrecipForTest(s) { stand = s; }
