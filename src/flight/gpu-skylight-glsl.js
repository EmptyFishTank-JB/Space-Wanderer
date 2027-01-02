// The sky light's shaders (gpu-skylight.js draws them; skylight.js has the why and the units): the stars' points into a face, the surroundings into a face (skylight.js radianceAt's numbers),
// the nine coefficients, the blurred levels. Their loops are built through noUnroll (frame.js withZ) and held to the Direct3D budget (tests/d3d-shader-budget.test.mjs, docs/engine/d3d-shaders.md).
import { SKY, BODY_V4, RING_V4 } from './skylight.js';

const NB = SKY.bodies;
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp samplerCube;
uniform vec3 uFf, uFr, uFu;  // the face's axes (skylight.js FACES)
uniform float uN;            // its size (px)
`;
/** A face's texel's direction (the cube's own convention: s along uFr, t along uFu). */
const DIR = `vec3 faceDir() { vec2 st = gl_FragCoord.xy / uN * 2.0 - 1.0; return normalize(uFf + uFr * st.x + uFu * st.y); }`;

/** The stars' and band's points into a face: the sky's records (gpu-sky.js skyPoint), each the light it carries over its texel's solid angle. */
export const STAR_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aPos;   // direction, amplitude
layout(location = 1) in vec4 aColor; // color, screen
uniform vec3 uFf, uFr, uFu;
uniform float uN, uPix;              // the face's size; a 1X screen pixel's solid angle
out vec3 vC;
void main() {
  gl_PointSize = 1.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec3(0.0);
  if (aColor.w > 0.5) return;
  float z = dot(aPos.xyz, uFf);
  if (z <= 1e-4) return;
  float s = dot(aPos.xyz, uFr) / z, t = dot(aPos.xyz, uFu) / z;
  if (abs(s) >= 1.0 || abs(t) >= 1.0) return;
  float om = 4.0 / (uN * uN) / pow(1.0 + s * s + t * t, 1.5);
  vC = pow(max(floor(aColor.rgb * aPos.w), 0.0) / 255.0, vec3(2.2)) * (uPix / om);
  gl_Position = vec4(s, t, 0.0, 1.0);
}`;
export const STAR_FS = `#version 300 es
precision highp float;
in vec3 vC;
out vec4 o;
void main() { o = vec4(vC, 0.0); }`;

/** The surroundings into a face: skylight.js radianceAt, the same numbers. */
export const CUBE_FS = `${HEAD}
uniform vec4 uB[${NB * BODY_V4}];  // the disks (skylight.js skyUniforms): dir, s; Ls, ps; alb, nadK; nad, rimW; rim, d
uniform int uNB;
uniform vec4 uRing[${RING_V4}];    // ax, its disk; inner, outer, mu0, 1 + ps (0: none); tint x albedo, through; the profile
uniform vec4 uAir[3];              // up, k; L, on; c (bytes), the stars' share
uniform samplerCube uStars;
uniform float uStarsOn;
out vec4 o;
${DIR}
vec3 lin3(vec3 v) { return pow(max(v, 0.0) / 255.0, vec3(2.2)); }
void main() {
  vec3 w = faceDir();
  vec3 col;
  if (uAir[1].w > 0.5) {
    float k = uAir[0].w, zu = dot(w, uAir[0].xyz), sc = dot(w, uAir[1].xyz), h = 1.0 - max(zu, 0.0), s = max(sc, 0.0), s4 = s * s * s * s;
    float kk = k * (0.4 + 0.6 * h * h) + k * 0.8 * s4 * s4 * s4;
    col = lin3(vec3(3.0, 4.0, 9.0) + uAir[2].rgb * kk);
  } else col = lin3(vec3(2.0, 3.0, 8.0));
  if (uStarsOn > 0.5) col += textureLod(uStars, w, 0.0).rgb * uAir[2].w;
  // the nearest disk the ray meets (its t in the nearest world's distance)
  int hit = -1; float tB = 1e30; vec3 nrm = vec3(0.0, 0.0, 1.0);
  for (int i = 0; i < ${NB}; i++) {
    if (i >= uNB) break;
    vec4 b0 = uB[i * 5], b4 = uB[i * 5 + 4];
    float c = dot(w, b0.xyz), disc = c * c - (1.0 - b0.w * b0.w);
    if (c > 0.0 && disc > 0.0) {
      float tt = c - sqrt(disc), t = tt * b4.w;
      if (t < tB) { tB = t; hit = i; nrm = (w * tt - b0.xyz) / b0.w; }
    }
  }
  // the air's rims round the limbs, against what is behind them
  for (int i = 0; i < ${NB}; i++) {
    if (i >= uNB) break;
    vec4 b0 = uB[i * 5], b1 = uB[i * 5 + 1], b3 = uB[i * 5 + 3], b4 = uB[i * 5 + 4];
    if (b3.w <= 0.0 || i == hit) continue;
    float c = dot(w, b0.xyz);
    if (c <= 0.0 || (hit >= 0 && c * b4.w > tB)) continue;
    float dm = sqrt(max(0.0, 1.0 - c * c)), h = (dm - b0.w) / b0.w;
    if (h < 0.0 || h > b3.w) continue;
    vec3 ln = normalize(w * c - b0.xyz);
    float lit = max(0.0, dot(ln, b1.xyz) + 0.25) / 1.25, f = (1.0 - h / b3.w) * (1.0 - h / b3.w);
    col += b4.rgb * f * lit * 0.35;
  }
  float ps = 0.0;
  if (hit >= 0) {
    vec4 b0 = uB[hit * 5], b1 = uB[hit * 5 + 1], b2 = uB[hit * 5 + 2], b3 = uB[hit * 5 + 3], b4 = uB[hit * 5 + 4];
    float mu0 = max(0.0, dot(nrm, b1.xyz)), k = b2.w * smoothstep(0.6, 0.97, -dot(nrm, b0.xyz));
    col = mix(b2.rgb, b3.rgb, k) * mu0;
    if (b3.w > 0.0) { float e = pow(1.0 - max(0.0, -dot(nrm, w)), 3.0), lit = max(0.0, dot(nrm, b1.xyz) + 0.2) / 1.2; col += b4.rgb * e * lit * 0.5; }
    ps = b1.w;
  }
  if (uRing[1].w > 0.5) {
    int rb = int(uRing[0].w + 0.5);
    vec4 b0 = uB[rb * 5], b1 = uB[rb * 5 + 1], b4 = uB[rb * 5 + 4];
    vec3 ax = uRing[0].xyz;
    float wa = dot(w, ax);
    if (abs(wa) > 1e-6) {
      float tt = dot(b0.xyz, ax) / wa;
      vec3 p = w * tt - b0.xyz;
      float r = length(p) / b0.w;
      if (tt > 0.0 && r >= uRing[1].x && r <= uRing[1].y && (hit < 0 || tt * b4.w < tB)) {
        int j = min(7, int((r - uRing[1].x) / (uRing[1].y - uRing[1].x) * 8.0));
        float kr = j < 4 ? uRing[3][j] : uRing[4][j - 4];
        float mu0 = uRing[1].z, pl = dot(p, b1.xyz);
        bool lit = -dot(b0.xyz, ax) * mu0 > 0.0;
        float sh = (pl < 0.0 && dot(p, p) - pl * pl < b0.w * b0.w) ? 0.0 : 1.0;
        float L0 = kr * abs(mu0) * (lit ? 1.0 : uRing[2].w * (1.0 - kr)) * sh;
        col = col * (1.0 - kr) + uRing[2].rgb * L0;
        ps = ps * (1.0 - kr) + kr * (uRing[1].w - 1.0); // (on: 1 + the share planetshine gives of the ring's light)
      }
    }
  }
  o = vec4(col, ps);
}`;

/** The nine coefficients (a texel each): the cube's level of uCount / 6 texels a face, each its solid angle times the share planetshine leaves (1 - alpha). */
export const SH_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp samplerCube;
uniform samplerCube uSrc;
uniform vec3 uF[6], uR[6], uU[6];
uniform int uM;                   // texels across a face at that level
uniform float uLod;
out vec4 o;
float Y(int c, vec3 d) {
  if (c == 0) return 0.282095;
  if (c == 1) return 0.488603 * d.y;
  if (c == 2) return 0.488603 * d.z;
  if (c == 3) return 0.488603 * d.x;
  if (c == 4) return 1.092548 * d.x * d.y;
  if (c == 5) return 1.092548 * d.y * d.z;
  if (c == 6) return 0.315392 * (3.0 * d.z * d.z - 1.0);
  if (c == 7) return 1.092548 * d.x * d.z;
  return 0.546274 * (d.x * d.x - d.y * d.y);
}
void main() {
  int c = int(gl_FragCoord.x);
  float m = float(uM);
  vec3 acc = vec3(0.0);
  int per = uM * uM, n = per * 6;
  for (int k = 0; k < 4096; k++) {
    if (k >= n) break;
    int f = k / per, q = k - f * per, j = q / uM, i = q - j * uM;
    float s = (float(i) + 0.5) / m * 2.0 - 1.0, t = (float(j) + 0.5) / m * 2.0 - 1.0;
    vec3 d = normalize(uF[f] + uR[f] * s + uU[f] * t);
    vec4 L = textureLod(uSrc, d, uLod);
    float w = 4.0 / (m * m) / pow(1.0 + s * s + t * t, 1.5) * (1.0 - L.a);
    acc += L.rgb * (w * Y(c, d));
  }
  o = vec4(acc, 1.0);
}`;

/** A level of the reflections' cube: the cube blurred over a cone of uCone (rad), its taps weighted toward the middle (a lobe), read from the cube's level uLod. */
export const PRE_FS = `${HEAD}
uniform samplerCube uSrc;
uniform float uCone, uLod;
out vec4 o;
${DIR}
void main() {
  vec3 w = faceDir();
  if (uCone <= 0.0) { o = vec4(textureLod(uSrc, w, 0.0).rgb, 1.0); return; }
  vec3 t1 = normalize(cross(abs(w.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), w)), t2 = cross(w, t1);
  vec3 acc = vec3(0.0); float ws = 0.0;
  for (int k = 0; k < 24; k++) {
    float u = (float(k) + 0.5) / 24.0, th = uCone * sqrt(u), ph = float(k) * 2.399963;
    vec3 d = normalize(w * cos(th) + (t1 * cos(ph) + t2 * sin(ph)) * sin(th));
    float wt = cos(1.5 * th / uCone * 0.999) * 0.5 + 0.5;
    acc += textureLod(uSrc, d, uLod).rgb * wt; ws += wt;
  }
  o = vec4(acc / ws, 1.0);
}`;

