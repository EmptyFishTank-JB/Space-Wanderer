// A race's particles on the graphics card (GLSL ES 3.00, WebGL2): gpu-fx.js's FxList drawn into the one GPU frame. The vertex shaders project each particle from its eye-relative meters with the camera's
// axes (uniforms: nothing is 320 x 180, a second eye is another set of uniforms), the fragment shaders add its light where the frame's depth is no nearer than the particle's (the blend layer's own
// arithmetic: a disc's radial falloff 1 - q, a line's whole levels floor(c w)).
import { HALO } from './gpu-fx.js';
const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
export const FX_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBaseZ;
uniform vec4 uView;   // W, H, focal, the render scale (what a halo's floor and ceiling are in)
uniform vec3 uF, uR, uU;
`;
/** A disc: an instanced quad over its pixels. */
export const DISC_VS = `${FX_HEAD}
layout(location = 0) in vec4 aA; // dx, dy, dz (m from the eye), radius (m)
layout(location = 1) in vec4 aB; // r, g, b, amplitude
layout(location = 2) in vec4 aC; // zMin, cap, thr, mulK   (a halo: cap < 0, its ceiling in render-scale pixels; thr its floor)
flat out vec4 vA;
flat out vec4 vB;
flat out float vH;
void main() {
  vec3 d = aA.xyz;
  float z = dot(d, uF);
  if (z < aC.x) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); vA = vec4(0.0); vB = vec4(0.0); vH = 0.0; return; }
  vec2 s = vec2(uView.x * 0.5 + uView.z * dot(d, uR) / z, uView.y * 0.5 - uView.z * dot(d, uU) / z);
  bool halo = aC.y < 0.0;
  float pr = halo ? clamp(uView.z * ${f(HALO.reach)} * aA.w / z, aC.z * uView.w, -aC.y * uView.w) : min(aC.y, uView.z * aA.w / z);
  float rr = halo ? pr : max(aC.z, pr), amp = !halo && pr < aC.z ? aB.w * pr * aC.w : aB.w;
  vec2 lo = max(floor(s - rr), 0.0), hi = min(ceil(s + rr) + 1.0, uView.xy);
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)), p = mix(lo, hi, c);
  gl_Position = vec4(p / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  vA = vec4(s, rr, halo ? 1.0 / (z - ${f(HALO.back)}) * ${f(HALO.iz)} : 1.0 / z); vB = vec4(amp, aB.rgb); vH = halo ? 1.0 : 0.0;
}`;
export const DISC_FS = `${FX_HEAD}
flat in vec4 vA;
flat in vec4 vB;
flat in float vH;
layout(location = 0) out vec4 oColor;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec2 q2 = vec2(float(P.x) + 0.5, float(P.y) + 0.5) - vA.xy;
  float q = dot(q2, q2) / (vA.z * vA.z);
  if (q > 1.0) discard;
  if (zDecode(texelFetch(uBaseZ, P, 0)) > vA.w) discard;
  float w = vH > 0.5 ? vB.x * (1.0 - q) * (1.0 - q) / (1.0 + 3.0 * q) : vB.x * (1.0 - q);
  if (vH > 0.5 && (q >= 1.0 || w < ${f(HALO.min)})) discard; // (a halo's rim reaches 0 and its faint end is dropped, as the processor's loop does)
  oColor = vec4(floor(vB.yzw * w) / 255.0, 0.0);
}`;
/** A line: two vertices, cut at the near plane, projected, drawn one pixel wide with its depth and weight running along it (w = 1: linear on the screen, as the processor's steps are). */
export const LINE_VS = `${FX_HEAD}
layout(location = 0) in vec4 aA; // ax, ay, az (m from the eye), fade (1: toward the tail)
layout(location = 1) in vec4 aB; // bx, by, bz, weight
layout(location = 2) in vec4 aC; // r, g, b, zMin
flat out vec4 vC;
flat out vec2 vW;
out float vT;
out float vIz;
void main() {
  vec3 A = vec3(dot(aA.xyz, uR), dot(aA.xyz, uU), dot(aA.xyz, uF)), B = vec3(dot(aB.xyz, uR), dot(aB.xyz, uU), dot(aB.xyz, uF));
  float zm = aC.w;
  bool dead = A.z < zm && B.z < zm;
  if (!dead && (A.z < zm || B.z < zm)) {
    float s = (zm - A.z) / (B.z - A.z);
    vec3 X = vec3(A.xy + (B.xy - A.xy) * s, zm);
    if (A.z < zm) A = X; else B = X;
  }
  vec3 P = gl_VertexID == 0 ? A : B;
  if (dead) P = vec3(0.0, 0.0, 1.0);
  vec2 sc = vec2(uView.x * 0.5 + uView.z * P.x / P.z, uView.y * 0.5 - uView.z * P.y / P.z);
  gl_Position = dead ? vec4(2.0, 2.0, 0.0, 1.0) : vec4(sc / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  vT = float(gl_VertexID); vIz = 1.0 / P.z; vC = vec4(aC.rgb, 0.0); vW = vec2(aB.w, aA.w); // (aA.w: 0 plain, 1 fading toward the tail, 2 mixed in: an orbit line's, a beam's)
}`;
export const LINE_FS = `${FX_HEAD}
flat in vec4 vC;
flat in vec2 vW;
in float vT;
in float vIz;
layout(location = 0) out vec4 oColor;
void main() {
  if (zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0)) > vIz) discard;
  if (vW.y > 1.5) { oColor = vec4(vC.rgb * vW.x / 255.0, vW.x); return; } // (mixed in: toward the color by the share, premultiplied for the frame's blender)
  float w = vW.x * (vW.y > 0.5 ? 1.0 - vT * 0.75 : 1.0);
  oColor = vec4(floor(vC.rgb * w) / 255.0, 0.0);
}`;

/**
 * A ring (an orbit's line, a well's shell): one record, the segments made here. Instance = a ring: C (eye-relative m) and its alpha, A and B (the ellipse's vectors, m) and dash, n (segments), the color and the near plane.
 * Vertex k of the draw is the segment k / 2's start or end: the point at the angle 2 pi i / n, cut at the near plane, projected, mixed in toward the color by the alpha, tested against the frame's depth.
 */
export const RING_VS = `${FX_HEAD}
layout(location = 0) in vec4 aA; // cx, cy, cz, alpha
layout(location = 1) in vec4 aB; // Ax, Ay, Az, dash
layout(location = 2) in vec4 aC; // Bx, By, Bz, n
layout(location = 3) in vec4 aD; // r, g, b, zMin
flat out vec4 vC;
out float vIz;
vec3 at(int i) {
  float a = 6.283185307179586 * float(i) / aC.w;
  vec3 p = aA.xyz + aB.xyz * cos(a) + aC.xyz * sin(a);
  return vec3(dot(p, uR), dot(p, uU), dot(p, uF));
}
void main() {
  int seg = gl_VertexID >> 1;
  bool dead = float(seg) >= aC.w || (aB.w > 0.5 && ((seg + 1) & 3) >= 2);
  vec3 A = at(seg), B = at(seg + 1);
  float zm = aD.w;
  if (A.z < zm && B.z < zm) dead = true;
  if (!dead && (A.z < zm || B.z < zm)) {
    float s = (zm - A.z) / (B.z - A.z);
    vec3 X = vec3(A.xy + (B.xy - A.xy) * s, zm);
    if (A.z < zm) A = X; else B = X;
  }
  vec3 P = (gl_VertexID & 1) == 0 ? A : B;
  if (dead) P = vec3(0.0, 0.0, 1.0);
  vec2 sc = vec2(uView.x * 0.5 + uView.z * P.x / P.z, uView.y * 0.5 - uView.z * P.y / P.z);
  gl_Position = dead ? vec4(2.0, 2.0, 0.0, 1.0) : vec4(sc / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  vIz = 1.0 / P.z; vC = vec4(aD.rgb, aA.w);
}`;
export const RING_FS = `${FX_HEAD}
flat in vec4 vC;
in float vIz;
layout(location = 0) out vec4 oColor;
void main() {
  if (zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0)) > vIz) discard;
  oColor = vec4(vC.rgb * vC.a / 255.0, vC.a);
}`;
