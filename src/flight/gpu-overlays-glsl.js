// The flight frame's 2D overlays on the card (GLSL ES 3.00, WebGL2): gpu-overlays.js's streaks, glows and tint drawn into the one GPU frame. Each vertex shader projects its records from eye-relative meters with the
// camera's axes in uniforms and the view's size, focal length and render scale (no picture size in the text: a second eye is another set of uniforms); the fragment shaders add the light or blend the tint by the
// numbers in gpu-overlays.js (STREAK, TINT: one set, the processor's own).
import { STREAK, TINT } from './gpu-overlays.js';
import { AIR_FOG } from './gpu-fx-glsl.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const v3 = (c) => `vec3(${c.map(f).join(', ')})`;
export const OV_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBaseZ;
uniform vec4 uView;   // W, H, focal, the render scale (a radius in the records is in pixels of the scale's own)
uniform vec3 uF, uR, uU;
uniform float uTime;  // floor(t * ${STREAK.fleckRate}): the flecks' flicker
vec2 project(vec3 d, float z) { return vec2(uView.x * 0.5 + uView.z * dot(d, uR) / z, uView.y * 0.5 - uView.z * dot(d, uU) / z); }
float hash3(int x, int y, int s) {
  uint h = uint(x) * 374761393u + uint(y) * 668265263u + uint(s) * 2147483647u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return float(h ^ (h >> 16)) / 4294967296.0;
}
`;

/**
 * A streak: an instanced quad over the head's glow and the tail behind it. aA = head (eye-relative m), fast; aB = the point behind it, near; aC.x: 1 where that point is in front of the eye. The tail runs from the head toward
 * where the point behind lands on the screen, STREAK's length (in render-scale pixels) long.
 */
export const STREAK_SETUP = `
  float z = dot(aA.xyz, uF), zb = dot(aB.xyz, uF);
  vH = vec4(0.0); vP = vec4(0.0);
  vec2 q = vec2(0.0), t = vec2(0.0); float len = 0.0, R = 0.0, S = uView.w; bool ok = z >= 0.05;
  if (ok) {
    q = project(aA.xyz, z);
    bool back = aC.x > 0.5 && zb > 0.0;
    if (back) { t = project(aB.xyz, zb) - q; t = length(t) > 0.0 ? normalize(t) : vec2(0.0); }
    float fast = aA.w, near = aB.w;
    len = back ? floor(${f(STREAK.len0)} + ${f(STREAK.lenFast)} * fast + ${f(STREAK.lenNear)} * near + 0.5) * S : 0.0;
    R = (${f(STREAK.headR0)} + ${f(STREAK.headRNear)} * near) * S + 1.0;
    vH = vec4(q, t); vP = vec4(len, near, fast, 1.0 / z);
  }`;
export const STREAK_VS = `${OV_HEAD}
layout(location = 0) in vec4 aA;
layout(location = 1) in vec4 aB;
layout(location = 2) in vec4 aC;
flat out vec4 vH;   // the head's pixel, the tail's direction
flat out vec4 vP;   // length, near, fast, depth (1 / z)
flat out float vK;  // how much of it a giant's air lets through (aC.z: how much it hides)
flat out float vS;  // its distance (km) for the air's fog map (aC.w), 0 for none
void main() {
  ${STREAK_SETUP}
  vK = 1.0 - aC.z; vS = aC.w;
  if (!ok) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  vec2 n = vec2(-t.y, t.x);
  if (t == vec2(0.0)) { t = vec2(1.0, 0.0); n = vec2(0.0, 1.0); }
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  float along = mix(-R, len + R, c.x), across = mix(-R - 1.5 * S, R + 1.5 * S, c.y);
  vec2 p = q + t * along + n * across;
  gl_Position = vec4(p / uView.xy * 2.0 - 1.0, 0.0, 1.0);
}`;
/** The streak's light at the pixel centre pc: the head at `head`, the tail along t, b the brightness of the image (1: seen straight; the lens's images are 1 and 0.45). */
export const STREAK_LIGHT = `
vec3 streakLight(vec2 pc, vec2 head, vec2 t, float len, float near, float b) {
  float S = uView.w;
  vec2 n = vec2(-t.y, t.x);
  if (t == vec2(0.0)) { t = vec2(1.0, 0.0); n = vec2(0.0, 1.0); }
  vec2 d = pc - head;
  float along = dot(d, t), across = dot(d, n);
  vec3 add = vec3(0.0);
  // the tail: from the head back, white fading to blue and out, two pixels wide near the head, with flecks of dust off to one side
  if (len > 0.0) {
    float u = along / S;
    if (u >= 0.5 && u <= len / S + 0.5) {
      float k = clamp(u / (len / S), 0.0, 1.0), a = (1.0 - k) * ${f(STREAK.tailA)} * b;
      vec3 c = mix(${v3(STREAK.dim)}, ${v3(STREAK.blue)}, k);
      float hw = (k < ${f(STREAK.twoWide)} ? 1.0 : 0.5) * S;
      float cov = clamp(hw - abs(across) + 0.5, 0.0, 1.0);
      add += c * a * cov;
      int stp = int(floor(u + 0.5));
      if (stp % ${STREAK.flecks} == 0 && stp >= 1 && hash3(stp, int(uTime), 3) < ${f(STREAK.fleckP)}) {
        float ks = clamp(float(stp) / (len / S), 0.0, 1.0), af = (1.0 - ks) * ${f(STREAK.tailA)} * b;
        float fc = clamp(0.5 * S - abs(across + S) + 0.5, 0.0, 1.0) * clamp(0.5 * S - abs(along - float(stp) * S) + 0.5, 0.0, 1.0);
        add += mix(${v3(STREAK.dim)}, ${v3(STREAK.blue)}, ks) * af * fc;
      }
    }
  }
  // the head: a white glow, falling off linearly to its radius (a lens's second image is smaller as well as dimmer)
  float r = (${f(STREAK.headR0)} + ${f(STREAK.headRNear)} * near) * S * (0.6 + 0.4 * b);
  add += vec3(255.0) * ${f(STREAK.headA)} * b * max(0.0, 1.0 - length(d) / r);
  return add;
}`;
export const STREAK_FS = `${OV_HEAD}${AIR_FOG}
${STREAK_LIGHT}
flat in vec4 vH;
flat in vec4 vP;
flat in float vK;
flat in float vS;
layout(location = 0) out vec4 oColor;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  if (zDecode(texelFetch(uBaseZ, P, 0)) > vP.w) discard; // (nothing nearer than the ship in the way)
  vec3 add = streakLight(vec2(float(P.x) + 0.5, float(P.y) + 0.5), vH.xy, vH.zw, vP.x, vP.y, 1.0) * vK;
  // (in a giant's air on the card: dimmed by what the air between lets through to the ship's distance, read from the air's own fog map at this pixel, as the plumes and beams are: the card's march, not the processor's one ray)
  vec3 aT, aL;
  if (airFog(vS, aT, aL)) add *= aT;
  if (add.r + add.g + add.b <= 0.0) discard;
  oColor = vec4(add / 255.0, 0.0);
}`;
/**
 * A streak seen through a black hole's lens (GPU stage 5g: render.js lensed(), which maps each source pixel of the tail to its images, the bright one outside the shadow and a faint one mirrored on the far side): one pass over
 * the whole frame, the lens turned round. A pixel at p from the lens's middle (distance sd) shows the source at (sd - L^2 / sd) along its own direction, the bright image where sd >= L and the faint one (0.45) in between the shadow and
 * L; a source out beyond the reach is not bent and shows where it is. Drawn with no depth test, as the processor's was (what is out in the hole's field is behind what is in front of the lens).
 */
export const STREAK_BENT_VS = `${OV_HEAD}
layout(location = 0) in vec4 aA;
layout(location = 1) in vec4 aB;
layout(location = 2) in vec4 aC;
flat out vec4 vH;
flat out vec4 vP;
void main() {
  ${STREAK_SETUP}
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = ok ? vec4(p, 0.0, 1.0) : vec4(2.0, 2.0, 0.0, 1.0);
}`;
export const STREAK_BENT_FS = `${OV_HEAD}
${STREAK_LIGHT}
uniform vec4 uLens;   // the lens's middle (render pixels), L, the reach
uniform vec2 uLens2;  // the shadow's radius
flat in vec4 vH;
flat in vec4 vP;
layout(location = 0) out vec4 oColor;
void main() {
  vec2 pc = gl_FragCoord.xy, p = pc - uLens.xy;
  float sd = length(p), L = uLens.z;
  vec3 add = vec3(0.0);
  if (sd > uLens.w) add += streakLight(pc, vH.xy, vH.zw, vP.x, vP.y, 1.0); // (beyond the reach: not bent)
  if (sd > uLens2.x * ${f(1)} && sd > 1e-4) {
    float b = sd >= L ? 1.0 : 0.45, s = sd - L * L / sd;
    bool shown = sd >= L || sd > uLens2.x * 1.05;
    if (shown && abs(s) <= uLens.w) add += streakLight(uLens.xy + p / sd * s, vH.xy, vH.zw, vP.x, vP.y, b);
  }
  if (add.r + add.g + add.b <= 0.0) discard;
  oColor = vec4(add / 255.0, 0.0);
}`;

/** A glow: an instanced quad. aA = place (eye-relative m), radius (render-scale pixels); aB = color, level; aC.x = the depth the glare's star has (>= 0: shown only where the frame's depth at its pixel is no nearer), added by 1 - d / r. */
export const GLOW_VS = `${OV_HEAD}
layout(location = 0) in vec4 aA;
layout(location = 1) in vec4 aB;
layout(location = 2) in vec4 aC;
flat out vec4 vA;   // the center's pixel, the radius in pixels, the level
flat out vec4 vB;   // color, the depth to test (-1: none)
flat out float vO;  // 1: laid over what is there (the smoke), not added
flat out float vS;  // its distance (km) for the air's fog map (aC.z), 0 for none
void main() {
  float z = dot(aA.xyz, uF);
  vA = vec4(0.0); vB = vec4(0.0); vO = aC.y; vS = aC.z;
  if (z <= 0.0) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  vec2 q = project(aA.xyz, z);
  float r = aA.w * uView.w;
  vec2 lo = max(floor(q - r), 0.0), hi = min(ceil(q + r) + 1.0, uView.xy);
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)), p = mix(lo, hi, c);
  gl_Position = vec4(p / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  vA = vec4(q, r, aB.w); vB = vec4(aB.rgb, aC.x);
}`;
export const GLOW_FS = `${OV_HEAD}${AIR_FOG}
flat in vec4 vA;
flat in vec4 vB;
flat in float vO;
flat in float vS;
uniform float uGlare; // (the glare's core on a float frame: emissive.js glare, as a factor on the gamma value; 1 on a byte frame)
layout(location = 0) out vec4 oColor;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), N = textureSize(uBaseZ, 0);
  if (vB.w >= 0.0) {
    ivec2 S = ivec2(floor(vA.xy));
    if (S.x >= 0 && S.y >= 0 && S.x < N.x && S.y < N.y && zDecode(texelFetch(uBaseZ, S, 0)) > vB.w * 1.0001) discard; // (the glare: only where nothing nearer stands at the star's pixel)
  }
  float g = 1.0 - length(vec2(float(P.x) + 0.5, float(P.y) + 0.5) - vA.xy) / vA.z;
  if (g <= 0.0) discard;
  float core = vB.w >= 0.0 ? mix(1.0, uGlare, smoothstep(0.55, 1.0, g)) : 1.0; // (only the star's glare has a depth to test)
  vec3 aT = vec3(1.0), aL;
  if (vO < 0.5 && airFog(vS, aT, aL)) { if (aT.r + aT.g + aT.b <= 0.0) discard; } // (a flash or the star's glare in a giant's air on the card: dimmed by the air's fog map at this pixel, by its distance, as a streak is)
  oColor = vO > 0.5 ? vec4(vB.rgb * vA.w * g / 255.0, vA.w * g) : vec4(vB.rgb * aT * vA.w * g * core / 255.0, 0.0);
}`;

/**
 * A spark (GPU stage 5g, an explosion's embers and shockwave) and a segment (a fragment's trail): one pixel wide, c a added. A spark is a point at the pixel the projected place rounds to (the processor's rect(x, y, 1, 1)), a
 * segment a line between two such pixels' centers. aA = place (eye-relative m), alpha; aB = color; aC = the segment's other end. No depth test: the processor drew them on a canvas over the picture.
 */
export const SPARK_VS = `${OV_HEAD}
uniform int uSeg;
layout(location = 0) in vec4 aA;
layout(location = 1) in vec4 aB;
layout(location = 2) in vec4 aC;
flat out vec4 vC;
void main() {
  vec3 P = (uSeg == 1 && gl_VertexID == 1) ? aC.xyz : aA.xyz;
  float z = dot(P, uF), zA = dot(aA.xyz, uF), zB = dot(aC.xyz, uF);
  vC = vec4(aB.rgb, aA.w);
  bool dead = z < 0.05 || (uSeg == 1 && (zA < 0.05 || zB < 0.05));
  if (dead) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 1.0; return; }
  vec2 s = floor(project(P, z) + 0.5) + 0.5;
  gl_Position = vec4(s / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}`;
export const SPARK_FS = `${OV_HEAD}
flat in vec4 vC;
layout(location = 0) out vec4 oColor;
void main() { oColor = vec4(vC.rgb * vC.a / 255.0, 0.0); }`;

/**
 * The tint: one pass over the frame, the layers of gpu-overlays.js tintLayers worked out per pixel in the order the processor lays them (source-over each) and blended once. uSkim: k, hot, on; uSup: on; uFlash: alpha;
 * the edge bands are rows of the reference picture (a row is the render scale's own number of pixels).
 */
export const TINT_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
export const TINT_FS = `#version 300 es
precision highp float;
uniform vec4 uView;   // W, H, focal, the render scale
uniform vec4 uSkim;   // k, hot, on, 0
uniform vec4 uSup;    // on, 0, 0, 0
uniform vec4 uFlash;  // alpha, 0, 0, 0
layout(location = 0) out vec4 oColor;
vec4 acc = vec4(0.0); // (premultiplied: what the layers laid so far are over what is under them)
void over(vec3 c, float a) { acc = vec4(c * a + acc.rgb * (1.0 - a), a + acc.a * (1.0 - a)); }
void main() {
  float d = min(gl_FragCoord.y, uView.y - gl_FragCoord.y) / uView.w; // (rows from the nearest of the top and bottom edges, in the reference picture's rows)
  d = floor(d);
  if (uSkim.z > 0.5) {
    float k = uSkim.x, hot = uSkim.y;
    over(vec3(255.0, ${f(TINT.skim.g)} - ${f(TINT.skim.gHot)} * hot, ${f(TINT.skim.b)}) / 255.0, ${f(TINT.skim.base)} + ${f(TINT.skim.perK)} * k + ${f(TINT.skim.perHot)} * hot);
    int m = int(max(0.0, ${f(TINT.skim.bandRows - 1)} - d));
    for (int i = 0; i < ${TINT.skim.bandRows}; i++) if (i < m) over(${v3(TINT.skim.bandC.map((x) => x / 255))}, ${f(TINT.skim.band)} * k);
  }
  if (uSup.x > 0.5) {
    over(${v3(TINT.super.c.map((x) => x / 255))}, ${f(TINT.super.a)});
    int m = int(max(0.0, ${f(TINT.super.bandRows - 1)} - d));
    for (int i = 0; i < ${TINT.super.bandRows}; i++) if (i < m) over(${v3(TINT.super.bandC.map((x) => x / 255))}, ${f(TINT.super.band)});
  }
  if (uFlash.x > 0.0) over(${v3(TINT.flash.c.map((x) => x / 255))}, uFlash.x);
  oColor = acc;
}`;
