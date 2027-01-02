// A race's particles on the graphics card (GLSL ES 3.00, WebGL2): gpu-fx.js's FxList drawn into the one GPU frame. The vertex shaders project each particle from its eye-relative meters with the camera's
// axes (uniforms: nothing is 320 x 180, a second eye is another set of uniforms), the fragment shaders add its light where the frame's depth is no nearer than the particle's (the blend layer's own
// arithmetic: a disc's radial falloff 1 - q, a line's whole levels floor(c w)).
import { HALO, HALO_OCC, FX } from './gpu-fx.js';
import { TRAIL } from './engine-trail.js';
import { GLSL_LIGHT, SEA_LAMP } from './lighting.js';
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
/**
 * In a giant's air (docs/air-occlusion/README.md): what the air between the eye and a point s km along this pixel's way lets through (T, rgb) and scatters in (L, 0..255), read from the air's fog map
 * (gpu-air-draw.js fogMap: each ray of the march at FOG.n log-spaced distances, side by side) between the four nearest rays (filtered) and the two nearest distances; nearer than the first, toward
 * none. False (T 1, L 0) where there is no map this frame (out of a giant's air, the processor's air, SpaceRenderer.oldAirFx). airLn: the pixel's way per meter of depth along the view.
 */
export const AIR_FOG = `
uniform sampler2D uAirL;
uniform sampler2D uAirT;
uniform vec4 uAirG; // the rays across and down, the rays' step (frame pixels), on (1) or off (0)
uniform vec4 uAirS; // the first distance (km), the log step between them, how many, the map's rays' offset (frame pixels)
vec3 airAt(sampler2D t, float k, vec2 g) { return texture(t, vec2((k * uAirG.x + g.x) / (uAirG.x * uAirS.z), g.y / uAirG.y)).rgb; }
bool airFog(float s, out vec3 T, out vec3 L) {
  T = vec3(1.0); L = vec3(0.0);
  if (uAirG.w < 0.5 || !(s > 0.0)) return false;
  vec2 g = clamp((gl_FragCoord.xy + uAirS.w) / uAirG.z, vec2(0.5), uAirG.xy - 0.5); // (the map's ray i at frame pixel (i + 0.5) uAirG.z - uAirS.w)
  float q = log(s / uAirS.x) / uAirS.y, n1 = uAirS.z - 1.0;
  if (q < 0.0) { float w = s / uAirS.x; T = mix(vec3(1.0), airAt(uAirT, 0.0, g), w); L = airAt(uAirL, 0.0, g) * w; return true; }
  float k0 = min(floor(q), n1), k1 = min(k0 + 1.0, n1), f = clamp(q - k0, 0.0, 1.0);
  T = mix(airAt(uAirT, k0, g), airAt(uAirT, k1, g), f);
  L = mix(airAt(uAirL, k0, g), airAt(uAirL, k1, g), f);
  return true;
}
float airLn() { vec2 d = (gl_FragCoord.xy - uView.xy * 0.5) / uView.z; return sqrt(1.0 + dot(d, d)); }
`;
/** A disc: an instanced quad over its pixels. */
export const DISC_VS = `${FX_HEAD}
layout(location = 0) in vec4 aA; // dx, dy, dz (m from the eye), radius (m)
layout(location = 1) in vec4 aB; // r, g, b, amplitude
layout(location = 2) in vec4 aC; // zMin, cap, thr, mulK   (a halo: cap < 0, its ceiling in render-scale pixels; thr its floor; mulK 1: the occlusion test)
flat out vec4 vA;
flat out vec4 vB;
flat out float vH;
// how much of a lamp is seen, from the frame's depth at its point (gpu-fx.js haloSeen, the same arithmetic): a 3 x 3 tent of taps a game pixel apart
float haloSeen(vec2 s, float z, float size) {
  float st = max(1.0, floor(uView.w + 0.5)), m = ${f(HALO_OCC.m0)} + size * ${f(HALO_OCC.mSize)} + ${f(HALO_OCC.px)} * z * uView.w / uView.z;
  vec2 b = floor(s / st) * st;
  ivec2 hiP = ivec2(uView.xy) - 1;
  float sum = 0.0, seen = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 t = b + vec2(float(i), float(j)) * st + st * 0.5;
    float w = max(0.0, 1.5 - abs(t.x - s.x) / st) * max(0.0, 1.5 - abs(t.y - s.y) / st);
    if (w <= 0.0) continue;
    float iz = zDecode(texelFetch(uBaseZ, clamp(ivec2(floor(t)), ivec2(0), hiP), 0)), zs = iz > 0.0 ? 1.0 / iz : 1e9;
    sum += w; seen += w * clamp((zs - (z - 2.0 * m)) / m, 0.0, 1.0);
  }
  return sum > 0.0 ? seen / sum : 1.0;
}
void main() {
  vec3 d = aA.xyz;
  float z = dot(d, uF);
  if (z < aC.x) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); vA = vec4(0.0); vB = vec4(0.0); vH = 0.0; return; }
  vec2 s = vec2(uView.x * 0.5 + uView.z * dot(d, uR) / z, uView.y * 0.5 - uView.z * dot(d, uU) / z);
  bool halo = aC.y < 0.0;
  float pr = halo ? clamp(uView.z * ${f(HALO.reach)} * aA.w / z, aC.z * uView.w, -aC.y * uView.w) : min(aC.y, uView.z * aA.w / z);
  float rr = halo ? pr : max(aC.z, pr), amp = !halo && pr < aC.z ? aB.w * pr * aC.w : aB.w;
  if (halo && aC.w > 0.5) { amp *= haloSeen(s, z, aA.w); if (amp < ${f(HALO.min)}) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); vA = vec4(0.0); vB = vec4(0.0); vH = 0.0; return; } } // (a lamp behind a hull, a station, the cockpit's frame: no halo)
  vec2 lo = max(floor(s - rr), 0.0), hi = min(ceil(s + rr) + 1.0, uView.xy);
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)), p = mix(lo, hi, c);
  gl_Position = vec4(p / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  vA = vec4(s, rr, halo ? 1.0 / (z - ${f(HALO.back)}) * ${f(HALO.iz)} : 1.0 / z); vB = vec4(amp, aB.rgb); vH = halo ? 1.0 : 0.0;
}`;
export const DISC_FS = `${FX_HEAD}${AIR_FOG}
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
  oColor = vec4(min(floor(vB.yzw * w) / 255.0, vec3(1.0)), 0.0); // (at most white: the byte frame clamps there anyway, and the float frame's screen blend (GLOW_HDR) wants a disc's light in 0..1)
  vec3 aT, aL;
  if (airFog(airLn() / (vA.w * 1000.0), aT, aL)) oColor.rgb *= aT; // (in a giant's air: its light dimmed by the air before it; what the air scatters in is in the frame behind it already)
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
export const LINE_FS = `${FX_HEAD}${AIR_FOG}
flat in vec4 vC;
flat in vec2 vW;
in float vT;
in float vIz;
layout(location = 0) out vec4 oColor;
void main() {
  if (zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0)) > vIz) discard;
  vec3 aT, aL;
  bool fog = airFog(airLn() / (vIz * 1000.0), aT, aL); // (in a giant's air: the air before it, by its own distance)
  if (vW.y > 1.5) { vec3 c = fog ? min(vC.rgb * aT + aL, vec3(255.0)) : vC.rgb; oColor = vec4(c * vW.x / 255.0, vW.x); return; } // (mixed in: toward the color by the share, premultiplied for the frame's blender; in the air what it hides behind it is given back as the air before it)
  float w = vW.x * (vW.y > 0.5 ? 1.0 - vT * 0.75 : 1.0);
  oColor = vec4(floor(vC.rgb * w) / 255.0 * aT, 0.0);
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

/**
 * Smoke as a volume of haze (race-smoke.js): the puffs are density samples. Pass one (SMOKE_*) adds each puff's density into a low-resolution target the size of the picture in retro (320 x 180) pixels
 * times 1 / the render scale: the same angular size at any resolution, per eye. It is additive (order does not matter), noise-shaped, soft against the frame's depth, lit by the star: two textures,
 * (lit color x density, density) and (heat x density, depth x density). Pass two (HAZE_*) lays the volume over the frame: blocky at the retro pixel, its opacity 1 - exp(-K density), the
 * picture behind it only slightly obscured (a mild block snap and a light shimmer, scaled by the opacity, stronger where it is hot), and not over what stands nearer than the haze.
 */
/** How strongly a lamp's pool lights the haze (the pool's strength, 1 at the lamp's core: the ground's own is SEA_LAMP.k = 0.42 of the picture). */
const LAMP_SMOKE_K = 1.1;
export const SMOKE_HEAD = `${FX_HEAD}
uniform vec4 uSunC;   // the star's color (rgb) at the puff, and the share the star lights it (a)
uniform vec3 uSunV;   // toward the star, in the eye's axes (x right, y up, z ahead)
#define SMK_LAMPS ${FX.lamps}
uniform vec4 uLamp[${2 * FX.lamps}];  // each lamp: (its place in the eye's axes (m), range)(its direction, k)
uniform float uNLamp;
${GLSL_LIGHT}
`;
export const SMOKE_VS = `${SMOKE_HEAD}
layout(location = 0) in vec4 aA;
layout(location = 1) in vec4 aB;
layout(location = 2) in vec4 aC;
flat out vec4 vA; // screen x, y of the middle, radius in pixels, z (m)
flat out vec4 vB; // rgb (0..1), density
flat out vec4 vC; // seed, k, hot, wet
flat out vec4 vD; // the puff's middle in the eye's axes (m), radius (m)
void main() {
  vec3 d = aA.xyz;
  float z = dot(d, uF);
  if (z < 0.6 || aB.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); vA = vec4(0.0); vB = vec4(0.0); vC = vec4(0.0); vD = vec4(0.0); return; }
  vec3 v = vec3(dot(d, uR), dot(d, uU), z);
  vec2 s = vec2(uView.x * 0.5 + uView.z * v.x / z, uView.y * 0.5 - uView.z * v.y / z);
  float rr = min(uView.y * 1.2, uView.z * aA.w * 1.3 / z);
  vec2 lo = max(floor(s - rr), 0.0), hi = min(ceil(s + rr) + 1.0, uView.xy);
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)), p = mix(lo, hi, c);
  gl_Position = vec4(p / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  vA = vec4(s, rr, z); vB = vec4(aB.rgb / 255.0, aB.w); vC = aC; vD = vec4(v, aA.w);
}`;
export const SMOKE_FS = `${SMOKE_HEAD}
uniform float uGain;
flat in vec4 vA;
flat in vec4 vB;
flat in vec4 vC;
flat in vec4 vD;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  vec2 Pf = gl_FragCoord.xy * uView.w;       // the density pixel's middle, in the picture's pixels
  ivec2 P = clamp(ivec2(Pf), ivec2(0), textureSize(uBaseZ, 0) - 1);
  vec2 p = (Pf - vA.xy) / vA.z;
  float q = length(p) * 1.3;                 // 1 at the puff's edge (the quad is 1.3 radii wide)
  if (q > 1.3) discard;
  vec2 np = p * 2.4 + vC.x * 31.7 + vec2(vC.y * 0.9, -vC.y * 0.6);
  float n = vn(np) * 0.55 + vn(np * 2.1 + 7.3) * 0.3 + vn(np * 4.3 + 3.1) * 0.15;
  float qe = q * (1.25 - 0.6 * n);
  float core = 1.0 - smoothstep(0.1, 1.0, qe);
  float a = vB.w * uGain * pow(core, 1.1) * (0.55 + 0.9 * n);
  float iz = zDecode(texelFetch(uBaseZ, P, 0));
  float sceneZ = iz > 0.0 ? 1.0 / iz : 1.0e9;
  float front = vA.w - vD.w * sqrt(max(0.0, 1.0 - min(q, 1.0) * min(q, 1.0)));
  a *= clamp((sceneZ - front) / (vD.w * 0.7 + 0.5), 0.0, 1.0);
  if (a < 0.001) discard;
  vec3 nrm = normalize(vec3(p.x * 1.3, -p.y * 1.3, -sqrt(max(0.04, 1.0 - min(q, 1.0) * min(q, 1.0)))));
  float lit = clamp(dot(nrm, uSunV) * 0.5 + 0.5, 0.0, 1.0);
  vec3 vd = normalize(vD.xyz);
  float scat = pow(max(dot(vd, uSunV), 0.0), 6.0) * 0.5;
  vec3 smk = vB.rgb * (0.3 + 0.2 * (1.0 - uSunC.a) + 0.8 * uSunC.a * lit) * mix(vec3(1.0), uSunC.rgb, uSunC.a) + uSunC.rgb * uSunC.a * scat * vB.rgb;
  // the racers' lamps (headlamp, underglow): the same cone and range as the ground's pools, lighting the haze all through the puff (no surface to face: the haze takes it from every side)
  vec3 lampL = vec3(0.0);
  for (int i = 0; i < SMK_LAMPS; i++) {
    if (float(i) >= uNLamp) break;
    vec4 LA = uLamp[2 * i], LB = uLamp[2 * i + 1];
    vec3 la = vD.xyz - LA.xyz;
    float dl = length(la);
    if (dl > LA.w + vD.w || dl < 0.01) continue;
    float cone = lsCone(dot(la, LB.xyz) / dl, 0.3125, 0.9375);
    lampL += LB.w * lsRange(max(dl - vD.w * 0.5, 0.0), LA.w, 0.3) * cone;
  }
  smk += vec3(${SEA_LAMP.tint.map((x) => (x / 255).toFixed(3)).join(', ')}) * (lampL * ${LAMP_SMOKE_K}) * (0.35 + 0.65 * vB.rgb);
  smk += vec3(1.0, 0.5, 0.18) * vC.z * 0.45; // (the nozzle's heat)
  o0 = vec4(smk * a, a);
  o1 = vec4(vC.z * a, a / vA.w, 0.0, 0.0);
}`;
export const HAZE_VS = `#version 300 es
void main() { vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)); gl_Position = vec4(c * 2.0 - 1.0, 0.0, 1.0); }`;
export const HAZE_FS = `${FX_HEAD}
uniform sampler2D uBg, uD0, uD1;
uniform vec4 uHeat;   // time (s), block (retro pixels at full opacity: added to 1), wobble (retro pixels), the opacity per unit density
layout(location = 0) out vec4 oColor;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), sz = textureSize(uBg, 0);
  float sc = uView.w;
  vec4 d0 = texelFetch(uD0, ivec2(floor(gl_FragCoord.xy / sc)), 0);
  vec3 bg0 = texelFetch(uBg, P, 0).rgb;
  if (d0.a < 0.002) { oColor = vec4(bg0, 1.0); return; }
  vec4 d1 = texelFetch(uD1, ivec2(floor(gl_FragCoord.xy / sc)), 0);
  float op = 1.0 - exp(-uHeat.w * d0.a);
  // (not over what stands nearer than the haze's own depth: the haze is blocky, the hulls' edges are not)
  float izH = d1.g / d0.a, iz = zDecode(texelFetch(uBaseZ, P, 0));
  op *= 1.0 - smoothstep(0.96, 1.04, iz / max(izH, 1.0e-9));
  if (op < 0.002) { oColor = vec4(bg0, 1.0); return; }
  float hot = d1.r / d0.a, t = uHeat.x;
  float blk = max(1.0, floor((1.0 + uHeat.y * op * (1.0 + 0.5 * hot)) * sc + 0.5));
  vec2 cell = floor(vec2(P) / blk);
  float amp = uHeat.z * op * (0.25 + 2.0 * hot) * sc;
  vec2 wob = (vec2(vn(cell * 0.31 + vec2(t * 5.0, 1.7)), vn(cell * 0.29 + vec2(4.1, t * 6.0))) - 0.5) * 2.0 * amp;
  vec3 bg = texelFetch(uBg, clamp(ivec2((cell + 0.5) * blk + wob), ivec2(0), sz - 1), 0).rgb;
  vec3 haze = d0.rgb / d0.a * (1.0 - 0.3 * op); // (darker where it is thick)
  oColor = vec4(mix(bg, haze, op), 1.0);
}`;

/**
 * The drives' trails (engine-trail.js): one instance a span between two samples, drawn as a strip of TRAIL.sub pieces along a Catmull-Rom spline through the span's two points with its neighbors for the
 * tangents (so the spans join with one tangent and one width: the ribbon is one smooth piece at any speed), turned about the spline to face the eye, never narrower than TRAIL.minPx retro pixels (a
 * thinner one drawn wider and fainter, its light kept). Real clip coordinates (w = z): a span that passes the eye is cut at the near plane by the card, not bent. Kind 0, the glow: added, white at its
 * core while fresh, its color across the rest. Kind 1, the smoke: laid over (premultiplied), lit as a soft cylinder by the star (wrapped, translucent, brighter seen toward the star) and the
 * worlds' light, its billows fixed along the length it was laid, its edges ragged.
 */
export const RIBBON_VS = `${FX_HEAD}
layout(location = 0) in vec4 a0; // P0 (the neighbor before), the alpha at P1
layout(location = 1) in vec4 a1; // P1, its width (m)
layout(location = 2) in vec4 a2; // P2, its width (m)
layout(location = 3) in vec4 a3; // P3 (the neighbor after), the alpha at P2
layout(location = 4) in vec4 a4; // r, g, b, kind
layout(location = 5) in vec4 a5; // u at P1, u at P2 (m along the run), zMin, seed
out float vS;     // across: -1 .. 1
out float vA;     // the alpha here
out float vU;     // m along the run
out float vW;     // the width here (m)
out float vZ;     // depth (m)
out vec3 vPos;    // eye axes (m)
out vec3 vSide;   // eye axes, unit
out float vFogT;  // how much of it shows through the fog (1: none)
flat out vec4 vC; // rgb (0..255), kind
flat out float vSeed;
uniform vec4 uFog; // in a giant's air: the fog's color (0..1) and reach (m); reach 0: none
vec3 cr(float t) {
  float t2 = t * t, t3 = t2 * t;
  return 0.5 * (2.0 * a1.xyz + (a2.xyz - a0.xyz) * t + (2.0 * a0.xyz - 5.0 * a1.xyz + 4.0 * a2.xyz - a3.xyz) * t2 + (3.0 * a1.xyz - a0.xyz - 3.0 * a2.xyz + a3.xyz) * t3);
}
vec3 crd(float t) {
  return 0.5 * ((a2.xyz - a0.xyz) + 2.0 * (2.0 * a0.xyz - 5.0 * a1.xyz + 4.0 * a2.xyz - a3.xyz) * t + 3.0 * (3.0 * a1.xyz - a0.xyz - 3.0 * a2.xyz + a3.xyz) * t * t);
}
void main() {
  int j = gl_VertexID >> 1;
  float side = (gl_VertexID & 1) == 0 ? -1.0 : 1.0, t = float(j) / ${f(TRAIL.sub)};
  vec3 X = cr(t), T = crd(t);
  vec3 S = cross(T, X);
  float sl = length(S);
  S = sl > 1.0e-9 ? S / sl : normalize(cross(abs(X.y) < 0.9 * length(X) ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), X));
  float w = mix(a1.w, a2.w, t), al = mix(a0.w, a3.w, t);
  float z = max(dot(X, uF), 0.05);
  float minW = ${f(TRAIL.minPx)} * 0.5 * uView.w * z / uView.z; // (half the narrowest width: w is the half-width)
  if (w < minW) { al *= w / minW; w = minW; }
  vec3 Q = X + S * w * side;
  vec3 v = vec3(dot(Q, uR), dot(Q, uU), dot(Q, uF));
  gl_Position = vec4(2.0 * uView.z * v.x / uView.x, -2.0 * uView.z * v.y / uView.y, 2.0 * a5.z - v.z, v.z);
  vS = side; vA = al; vU = mix(a5.x, a5.y, t); vW = w; vZ = v.z; vPos = v;
  vSide = vec3(dot(S, uR), dot(S, uU), dot(S, uF));
  vC = a4; vSeed = a5.w; vFogT = uFog.w > 0.0 ? exp(-length(Q) / uFog.w) : 1.0;
}`;
export const RIBBON_FS = `${FX_HEAD}${AIR_FOG}
uniform vec4 uSunC;   // the star's color, and the share it lights the trail here (eclipsed: less)
uniform vec3 uSunV;   // toward the star, eye axes
uniform vec3 uAmb;    // the light from all round (a world's sky inside its air, faint starlight out of it)
uniform vec4 uPs[4];  // the worlds' light: (direction toward the world, eye axes; on) (rgb relative to the star's; 0), two
in float vS;
in float vA;
in float vU;
in float vW;
in float vZ;
in vec3 vPos;
in vec3 vSide;
in float vFogT;
flat in vec4 vC;
flat in float vSeed;
uniform vec4 uFog;
layout(location = 0) out vec4 oColor;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  if (vZ <= 0.0 || zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0)) > 1.0 / vZ) discard;
  float s = clamp(vS, -1.0, 1.0), s2 = s * s;
  // (in a giant's air: the air before it from the air's fog map, by its own distance; else the one reach and color worked out on the processor, vFogT and uFog)
  vec3 aT, aL;
  bool fog = airFog(length(vPos) / 1000.0, aT, aL);
  if (!fog) aT = vec3(vFogT);
  if (vC.w < 0.5) {
    // the glow: a soft band of its color, a white core while it is fresh
    float band = 1.0 - s2, core = pow(band, 6.0) * vA * vA * 2.2;
    vec3 c = vC.rgb * band * vA + vec3(225.0, 238.0, 255.0) * core * vA;
    oColor = vec4(c / 255.0 * aT, 0.0); // (the fog before it dims its light; the air behind is already there)
    return;
  }
  // the smoke: billows fixed along the run (u, in widths), ragged at its edges
  vec2 np = vec2(vU / max(vW * 2.4, 0.5), s * 1.3) + vSeed * 37.0;
  float n = vn(np) * 0.55 + vn(np * 2.2 + 5.1) * 0.3 + vn(np * 4.6 + 2.7) * 0.15;
  float edge = 1.0 - smoothstep(0.25, 1.0, abs(s) * (1.2 - 0.55 * n));
  float a = clamp(vA * edge * (0.5 + 1.0 * n), 0.0, 0.92);
  if (a < 0.002) discard;
  vec3 vd = normalize(vPos), nrm = normalize(vSide * s - vd * sqrt(max(0.0, 1.0 - s2)));
  float lit = clamp(dot(nrm, uSunV) * 0.5 + 0.5, 0.0, 1.0), scat = pow(max(dot(vd, uSunV), 0.0), 8.0) * 1.2;
  vec3 L = uAmb + uSunC.rgb * uSunC.a * (0.85 * lit + scat);
  for (int i = 0; i < 2; i++) { vec4 D = uPs[2 * i], C = uPs[2 * i + 1]; if (D.w > 0.5) L += C.rgb * clamp(dot(nrm, D.xyz) * 0.5 + 0.5, 0.0, 1.0); }
  vec3 c = fog ? min(vC.rgb / 255.0 * L * aT + aL / 255.0, vec3(1.0)) : mix(uFog.rgb, vC.rgb / 255.0 * L, vFogT);
  oColor = vec4(c * a, a);
}`;
