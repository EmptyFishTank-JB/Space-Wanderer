// The flora on the graphics card (GLSL ES 3.00): the plants' meshes, their impostors, the near grass, and the impostors' bake. Drawn inside the near ground's pass (gpu-ground-draw.js),
// reading its block (the camera, the star, the haze: gpu-ground-glsl.js HEAD and PROJECT) and its depth, the same depth encoding as every pass of the frame. gpu-flora.js says what and why.
//
// Light (docs/flora/README.md, "Light"): the star through the ground's own feathered terminator at the plant's foot and the terrain's long shadows (version 3: INSTANCE_SHADOW), wrapped
// diffuse on foliage, light through the leaves from behind, the crown's baked occlusion, the leaves' normals bent out from the crown's middle, the sky's light from above, the ground's haze.
// Wind (docs/flora/README.md, "Wind"): the trunk sways with the height share squared, the branches bend, the leaves flutter on their branch's own phase, gusts travel down the wind. Every
// clock is a whole number of turns of FLORA_WRAP (gpu-flora.js), so its wrap shows nothing.
import { HEAD, PROJECT, INSTANCE_SHADOW } from './gpu-ground-glsl.js';
import { CLEAR_TALL, CLEAR_CROWN } from './flora-const.js';

/** Impostor views a side (hemi-octahedral), and texels a view. */
export const IMP_N = 8, IMP_PX = 32, IMP_SIZE = IMP_N * IMP_PX;
/** The drawn ground's rings handed to the grass (the finest reaches 27 m at its nearest rim, the next twice that: past the grass's 42 m), their cells a side (ground.js CELLS) and vertices. */
export const GRASS_RINGS = 2, CELLS = 16, RING_N = CELLS + 1;
/** The wind's loop (s): every sway, bend, flutter and gust is a whole number of turns of it. */
export const FLORA_WRAP = 600;
/** The gust field (version 4's worlds, uVary.x): a value noise of GUST_CELL m cells repeating every GUST_N cells (GUST_P m), carried down the wind; the processor wraps its offset to GUST_P in float64. */
export const GUST_CELL = 36, GUST_N = 32, GUST_P = GUST_CELL * GUST_N;

const F = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);

const COMMON = `
#define IMP_N ${F(IMP_N)}
#define FLORA_WRAP ${F(FLORA_WRAP)}
const float F_TAU = 6.28318530718;
uniform vec4 uWind;   // the wind's way at the eye (body frame, horizontal unit) and its strength (0 calm .. 1 a gale)
uniform vec4 uClock;  // x: the clock in [0, FLORA_WRAP); y: the gusts' phase at the eye (rad); z: the frame's dither turn; w: 1 on a world with alien hues
// a plant's own frame: east from the body's axis (the same for its mesh and its impostor), turned by its yaw
void plantFrame(vec3 up, float yaw, out vec3 e, out vec3 n) {
  vec3 a = abs(up.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 e0 = normalize(cross(a, up)), n0 = cross(up, e0);
  float c = cos(yaw), s = sin(yaw);
  e = e0 * c + n0 * s; n = cross(up, e);
}
// a whole number k of turns in the loop, phase ph (turns)
float wv(float k, float ph) { return sin(F_TAU * (k * uClock.x / FLORA_WRAP + ph)); }
uniform vec4 uVary;   // x: 1 on version 4's worlds (each plant's own lean, bend, crown and leaf color, and the gust field); yzw: the gust field's offset (m: the eye's place less the wind's carry, wrapped to GUST_P)
// a lattice value of the gust field, repeating every n cells
float gHash(ivec3 c, int n) { c = c - (c / n) * n; uint h = (uint(c.x) * 73856093u) ^ (uint(c.y) * 19349663u) ^ (uint(c.z) * 83492791u); h ^= h >> 13; h *= 0x5bd1e995u; h ^= h >> 15; return float(h & 65535u) / 65535.0; }
float gNoise(vec3 p, int n) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  ivec3 c = ivec3(i);
  float a = mix(gHash(c, n), gHash(c + ivec3(1, 0, 0), n), f.x), b = mix(gHash(c + ivec3(0, 1, 0), n), gHash(c + ivec3(1, 1, 0), n), f.x);
  float d = mix(gHash(c + ivec3(0, 0, 1), n), gHash(c + ivec3(1, 0, 1), n), f.x), e = mix(gHash(c + ivec3(0, 1, 1), n), gHash(c + ivec3(1, 1, 1), n), f.x);
  return mix(mix(a, b, f.y), mix(d, e, f.y), f.z);
}
// the gust at an eye-relative place: a wave running down the wind, 70 m long, a turn every 12 s (50 in the loop); on version 4's worlds, with patches of stronger wind (the gust field, two
// octaves of ${GUST_CELL} and ${GUST_CELL / 2} m) carried down the wind across the land, so a gust visibly sweeps through a stand of trees and rolls over a field (the grass reads the same field)
float gustAt(vec3 rel) {
  float wave = 0.55 + 0.45 * sin(dot(rel, uWind.xyz) * (F_TAU / 70.0) - F_TAU * 50.0 * uClock.x / FLORA_WRAP + uClock.y);
  if (uVary.x < 0.5) return wave;
  vec3 q = (rel + uVary.yzw) / ${F(GUST_CELL)} + ${F(GUST_N * 8)};   // (kept positive: whole periods added)
  float n = 0.65 * gNoise(q, ${GUST_N}) + 0.35 * gNoise(q * 2.0, ${GUST_N * 2});
  return clamp(0.35 * wave + 0.95 * smoothstep(0.3, 0.72, n), 0.0, 1.0);
}
// a plant's own shape (version 4's worlds): its crown squashed or stretched (sq), its lean (radians) and the way it leans (ld, in its own frame), and the bend that carries its crown further
struct Vary { float sq, lean, bend; vec2 ld; vec3 jit; };
Vary varyOf(float ph, float yaw) {
  Vary v;
  float a = fract(ph * 13.17 + yaw * 0.31), b = fract(ph * 5.73 + 0.37), c = fract(ph * 29.3 + yaw * 0.71), d = fract(ph * 41.9 + 0.13);
  bool on = uVary.x > 0.5;
  v.sq = on ? 1.0 + (a - 0.5) * 0.26 : 1.0;
  v.lean = on ? 0.075 * c * c : 0.0;
  v.bend = on ? 0.06 * a : 0.0;
  v.ld = vec2(cos(b * F_TAU), sin(b * F_TAU));
  // (the leaves' color: a little lighter or darker, a little yellower or bluer, plant by plant)
  v.jit = on ? vec3(1.0 + 0.1 * (d - 0.5) + 0.06 * (a - 0.5), 1.0 + 0.07 * (d - 0.5), 1.0 - 0.06 * (d - 0.5) - 0.08 * (a - 0.5)) : vec3(1.0);
  return v;
}
// the light a plant's pixel gets (0..255 color in, out): the star by the terminator at its foot (sunK) and the terrain's shadow (lit), wrap and translucency on foliage, the sky's light, occlusion
vec3 plantLight(vec3 alb, vec3 N, vec3 V, vec3 up, float ao, float fol, float sunK, float lit) {
  vec3 L = uG[SH_LB].xyz;
  float lam = dot(N, L), w = fol > 0.5 ? 0.55 : 0.12;
  float dif = max(0.0, (lam + w) / (1.0 + w));
  float el = dot(up, L), day = clamp(el * 3.0 + 0.25, 0.0, 1.0);
  float amb = (0.16 + 0.14 * clamp(dot(N, up) * 0.5 + 0.5, 0.0, 1.0)) * (0.3 + 0.7 * day) * (0.35 + 0.65 * ao) + 0.03;
  vec3 c = alb * (amb + 1.05 * dif * sunK * lit * (0.7 + 0.3 * ao));
  if (fol > 0.5) {
    // light through the leaves: looking toward the star through the crown, warmer and yellower
    float tr = pow(max(0.0, dot(-V, L)), 3.0) * (0.35 + 0.65 * (1.0 - max(lam, 0.0)));
    c += alb * vec3(0.95, 1.05, 0.55) * tr * 0.6 * sunK * lit * ao;
  }
  return c;
}
// the ground's haze laid over a plant's pixel (gpu-ground-glsl.js's: the ball's aerial haze where the frame has it, else the near haze toward the star)
vec3 plantHaze(vec3 c, vec3 rel, vec3 up) {
  if (uG[SH_HZ].w < 0.5) return c;
  int fl = int(uG[SH_VIEW].w + 0.5);
  vec3 Lb = uG[SH_LB].xyz;
  float dA = max(length(rel), 1e-6);
  if ((fl & 8) != 0 && uG[SH_AER0].x > 0.0) {
    float mu = clamp(-dot(rel / dA, up), 0.0, 1.0), zP = hazeFloor(max(uG[SH_AER0].w, 0.0), uG[SH_AER0].z);
    float k = 1.0 - exp(-hazeTo(uG[SH_AER0].x, dA, mu, zP, uG[SH_AER0].z));
    return mix(c, hazeSky(uG[SH_AER1].xyz, uG[SH_AER0].y, up, rel, Lb), k);
  }
  float hz = pow(clamp(dA / 1000.0 / (uG[SH_HZ].x * 1.2), 0.0, 1.0), 1.6) * uG[SH_HZ].y;
  float hk = 1.0 + FS_HAZE * uG[SH_HZ].z * fsFwd(FS_G, dot(rel, Lb) / dA);
  return mix(c, uG[SH_HZC].xyz * hk, hz);
}
float lum3(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
`;

// a ship's clearing (flora-collide.js clearedBy, the same sums): how far a plant standing h m tall and reaching r m at the eye-relative foot is gone under the hull
const CLEAR = `
uniform vec4 uPadC;   // the hull box's middle (eye-relative m), w how far cleared (0 none)
uniform vec4 uPadF;   // its ahead, w its half length (m)
uniform vec4 uPadR;   // its starboard, w its half width
float underShip(vec3 foot, float h, float r) {
  if (!(uPadC.w > 0.0) || !(h > ${F(CLEAR_TALL)})) return 0.0;
  vec3 d = foot - uPadC.xyz;
  float m = ${F(CLEAR_CROWN)} * r;
  return abs(dot(d, uPadF.xyz)) < uPadF.w + m && abs(dot(d, uPadR.xyz)) < uPadR.w + m ? uPadC.w : 0.0;
}
`;

const OUT = `
float bayer4(vec2 p) {
  ivec2 q = ivec2(mod(p, 4.0));
  int i = q.x + q.y * 4;
  int b[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(b[i]) + 0.5) / 16.0;
}
// keep a pixel of a crossfade: f in (0, 1] keeps the share f of the pattern (coming in), 1 + f the rest of it (going out)
bool faded(float f, float salt) {
  if (f >= 1.0 && f < 1.0001) return false;
  float d = fract(bayer4(gl_FragCoord.xy) + salt);
  return f < 1.0 ? d >= f : d < f - 1.0;
}
uniform highp sampler2D uBaseZ;
${'/*Z_GLSL*/'}
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
// (the frame's depth: behind what is drawn, nothing; written as every pass writes it)
bool behind() { return gl_FragCoord.w <= zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0)); }
void put(vec3 c) {
  oColor = vec4(floor(clamp(c, 0.0, 255.0)) / 255.0, 1.0);
  oDepth = zEncode(gl_FragCoord.w);
  gl_FragDepth = gl_FragCoord.w / (1.0 + gl_FragCoord.w);
}`;

/** The plants' meshes: an instance a plant, its mesh's vertices from the flora's buffer. */
export const MESH_VS = `${HEAD}${PROJECT}${INSTANCE_SHADOW}${COMMON}${CLEAR}
uniform highp sampler2D uSV;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aNrm;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aAoMat;
layout(location = 4) in vec4 aWind;
layout(location = 5) in vec4 iP;   // eye-relative foot (m), the species-variant's row
layout(location = 6) in vec4 iU;   // up, scale
layout(location = 7) in vec4 iA;   // yaw, crossfade, phase, flags (1 alien hue)
layout(location = 8) in vec4 iT;   // tint, stiffness
out vec2 vUV;
out vec3 vN;
out vec3 vRel;
flat out vec4 vI;   // ao is per vertex: x the crossfade, y the material, z the dither salt, w the alien flag
out float vAo;
flat out vec3 vTint;
flat out vec3 vUp;
flat out float vSun;
out float vBr;   // the branch's phase (its leaves' color: each branch a little apart)
void main() {
  vec3 up = iU.xyz, e, n;
  plantFrame(up, iA.x, e, n);
  float s = iU.w;
  vec3 p = aPos * s, nr = aNrm.xyz;
  vec4 sv = texelFetch(uSV, ivec2(int(iP.w + 0.5), 0), 0);
  float gone = underShip(iP.xyz, sv.x * s, sv.y * s);
  if (gone >= 1.0) { gl_Position = GONE; return; }
  // the plant's own shape (version 4's worlds): the crown squashed or stretched over the height share, a lean and a bend down its way (the impostor takes the same)
  Vary vy = varyOf(iA.z, iA.x);
  float hs = clamp(p.z / max(sv.x * s, 0.1), 0.0, 1.0);
  p.z *= mix(1.0, vy.sq, hs); p.xy *= mix(1.0, inversesqrt(vy.sq), hs);
  p.xy += vy.ld * (vy.lean * p.z + vy.bend * p.z * hs);
  // the wind: the trunk's sway down the wind (with the gust), the branches' bend, the leaves' flutter on their branch's phase
  float stiff = iT.w, str = uWind.w * (1.0 - 0.75 * stiff);
  vec3 wl = vec3(dot(uWind.xyz, e), dot(uWind.xyz, n), 0.0);
  float g = gustAt(iP.xyz), ph = iA.z + aWind.w;
  float sway = str * g * (0.6 + 0.4 * wv(9.0, iA.z)) * 0.025 * max(p.z, 0.0);
  vec3 off = wl * sway * aWind.x;
  off += (wl * 0.6 + vec3(-wl.y, wl.x, 0.0) * 0.4 * wv(37.0, ph)) * aWind.y * str * g * 0.18 * (0.5 + 0.5 * wv(23.0, ph));
  off += nr * aWind.z * str * (0.25 + 0.75 * g) * 0.035 * wv(131.0, ph * 3.0 + dot(aPos, vec3(1.7, 2.3, 0.9)));
  off.z -= length(off.xy) * 0.25 * aWind.x;
  p += off;
  vec3 w = iP.xyz + e * p.x + n * p.y + up * p.z;
  vRel = w;
  vN = normalize(e * nr.x + n * nr.y + up * nr.z);
  vUV = aUV;
  vAo = aAoMat.x;
  vI = vec4(iA.y <= 1.0 ? iA.y * (1.0 - gone) : iA.y, floor(aAoMat.y * 255.0 + 0.5), fract(iA.z * 7.31), iA.w);
  vTint = iT.xyz * vy.jit;
  vBr = aWind.w;
  vUp = up;
  float el = dot(up, uG[SH_LB].xyz);
  float sunK = lsSunSoft((el * 1.2 - 0.09) / 1.05);
  if (uShK.x > 0.5) sunK *= instanceSun(iP.xyz + up * min(p.z, 6.0));
  vSun = sunK;
  gl_Position = project(w);
}`;

export const MESH_FS = `${HEAD}${COMMON}
uniform highp sampler2D uAtlas;
in vec2 vUV;
in vec3 vN;
in vec3 vRel;
flat in vec4 vI;
in float vAo;
flat in vec3 vTint;
flat in vec3 vUp;
flat in float vSun;
in float vBr;
${OUT}
void main() {
  if (behind() || faded(vI.x, vI.z)) discard;
  int mat = int(vI.y + 0.5);
  vec4 t = texture(uAtlas, vUV);
  if ((mat & 1) != 0) {
    // the alpha test, eased by the mip level so a far crown keeps its body instead of thinning to nothing
    vec2 q = vUV * float(textureSize(uAtlas, 0).x);
    float lod = max(0.0, 0.5 * log2(max(dot(dFdx(q), dFdx(q)), dot(dFdy(q), dFdy(q)))));
    if (t.a * (1.0 + 0.32 * lod) < 0.5) discard;
  }
  vec3 alb = t.rgb * 255.0 * vTint;
  if ((mat & 4) != 0 || vI.w > 0.5) alb = vec3(lum3(t.rgb) * 255.0 * 1.25) * vTint;
  if ((mat & 2) != 0 && uVary.x > 0.5) alb *= 0.94 + 0.12 * fract(vBr * 7.31 + 0.5); // (each branch's leaves a shade apart)
  vec3 V = normalize(-vRel), N = normalize(vN);
  float fol = (mat & 2) != 0 ? 1.0 : 0.0;
  if (fol < 0.5 && dot(N, V) < 0.0 && !gl_FrontFacing) N = -N;
  vec3 c = plantLight(alb, N, V, vUp, vAo, fol, vSun, 1.0);
  if ((mat & 8) != 0) c += alb * 0.9 * (1.0 - clamp(dot(vUp, uG[SH_LB].xyz) * 4.0 + 0.4, 0.0, 1.0)); // (the lantern's pods glow by night)
  put(plantHaze(c, vRel, vUp));
}`;

/**
 * The impostors: a quad an instance, facing the eye, the four baked views nearest the way it is seen blended (no step as you circle a tree). Near ones from the frame's list (eye-relative),
 * far ones from the far list (relative to its anchor: the eye's place from the anchor is uFar.xyz), their fade worked out here from the distance: the far list's thinning by each tree's rank
 * ((360 / d)^1.5), and every impostor's fade as it shrinks from 1.2 to 0.5 px.
 */
export const IMP_VS = `${HEAD}${PROJECT}${INSTANCE_SHADOW}${COMMON}${CLEAR}
uniform highp sampler2D uSV;   // a row a species-variant: (height, radius, foot, the bound's radius)
uniform vec4 uFar;   // xyz the eye from the far list's anchor (m), w: 1 for the far list
uniform vec4 uRange; // x the near list's reach (m: the far list starts past it), y its fade band, z the focal length (px) over the 1X scale, w the far list's reach
layout(location = 5) in vec4 iP;
layout(location = 6) in vec4 iU;
layout(location = 7) in vec4 iA;
layout(location = 8) in vec4 iT;
out vec2 vQ;
flat out vec4 vCell;   // the four views' cells (two per component, i*8 + j)
flat out vec4 vW;      // their weights
flat out vec4 vI;      // x the fade, y the layer, z the dither salt, w the alien flag
flat out vec3 vTint, vUp, vE, vNn;
flat out float vSun;
out vec3 vRel;
void main() {
  int corner = gl_VertexID;
  vec3 up = normalize(iU.xyz), e, n;
  plantFrame(up, iA.x, e, n);
  vec4 sv = texelFetch(uSV, ivec2(int(iP.w + 0.5), 0), 0);
  Vary vy = varyOf(iA.z, iA.x);
  float s = iU.w, h = sv.x * s * vy.sq, cz = 0.5 * (sv.x + sv.z) * s * vy.sq, Rb = sv.w * s;
  vec3 foot = uFar.w > 0.5 ? iP.xyz - uFar.xyz : iP.xyz;
  // (the mesh's own lean and bend at the bound's middle: the impostor stands where the crown is)
  vec3 c = foot + up * cz + (e * vy.ld.x + n * vy.ld.y) * (vy.lean * cz + vy.bend * cz * 0.5);
  float d = length(c);
  float fade = iA.y;
  if (uFar.w > 0.5) {
    // the far list: past the near list's reach (fading in over its band), thinned by rank with distance, gone past its reach
    float keep = min(1.0, pow(360.0 / max(d, 1.0), 1.5));
    float k = clamp((keep - iA.y) / max(keep * 0.2, 1e-4), 0.0, 1.0) * clamp((d - uRange.x + uRange.y) / uRange.y, 0.0, 1.0) * clamp((uRange.w - d) / 200.0, 0.0, 1.0);
    fade = k <= 0.0 ? 0.0 : min(k, 1.0);
  }
  // shrinking to nothing: from 1.2 px tall to 0.5
  float px = uRange.z * h / max(d, 0.1);
  fade *= clamp((px - 0.5) / 0.7, 0.0, 1.0);
  float gone = underShip(foot, h, sv.y * s);
  fade = gone >= 1.0 ? 0.0 : (fade <= 1.0 ? fade * (1.0 - gone) : fade);
  if (fade <= 0.002) { gl_Position = GONE; return; }
  vec3 V = -c / max(d, 1e-6);
  vec3 r = cross(V, up);
  r = dot(r, r) > 1e-8 ? normalize(r) : e;
  vec3 bu = cross(r, V);
  vec2 q = vec2(corner == 1 || corner == 2 || corner == 4 ? 1.0 : -1.0, corner >= 2 && corner != 3 ? 1.0 : -1.0);
  vec3 w = c + (r * q.x * inversesqrt(vy.sq) + bu * q.y * vy.sq) * Rb;   // (the crown's squash as the mesh has it: taller and narrower, or lower and wider)
  vQ = q * 0.5 + 0.5;
  // the view's way in the plant's frame, onto the hemi-octahedron's grid of IMP_N views; the four nearest and their weights
  vec3 vl = vec3(dot(V, e), dot(V, n), max(dot(V, up), 0.0));
  vl /= abs(vl.x) + abs(vl.y) + vl.z;
  vec2 o = vec2(vl.x + vl.y, vl.x - vl.y) * 0.5 + 0.5;
  vec2 gq = clamp(o * IMP_N - 0.5, 0.0, IMP_N - 1.0), g0 = min(floor(gq), vec2(IMP_N - 2.0)), f = gq - g0;
  vCell = vec4(g0.x + g0.y * IMP_N, g0.x + 1.0 + g0.y * IMP_N, g0.x + (g0.y + 1.0) * IMP_N, g0.x + 1.0 + (g0.y + 1.0) * IMP_N);
  vW = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  vI = vec4(fade, iP.w, fract(iA.z * 7.31), iA.w);
  vTint = iT.xyz * vy.jit; vUp = up; vE = e; vNn = n;
  float el = dot(up, uG[SH_LB].xyz);
  float sunK = lsSunSoft((el * 1.2 - 0.09) / 1.05);
  if (uShK.x > 0.5) sunK *= instanceSun(foot + up * min(cz, 6.0));
  vSun = sunK;
  vRel = w;
  gl_Position = project(w);
}`;

export const IMP_FS = `${HEAD}${COMMON}
uniform highp sampler2DArray uImpC;
uniform highp sampler2DArray uImpN;
in vec2 vQ;
flat in vec4 vCell;
flat in vec4 vW;
flat in vec4 vI;
flat in vec3 vTint, vUp, vE, vNn;
flat in float vSun;
in vec3 vRel;
${OUT}
vec2 cellUV(float cell, vec2 q) { float j = floor(cell / IMP_N), i = cell - j * IMP_N; return (vec2(i, j) + clamp(q, 0.01, 0.99)) / IMP_N; }
void main() {
  if (behind() || faded(vI.x, vI.z)) discard;
  float layer = vI.y;
  // the four views, written out (a texture read inside a loop would force the compiler to unroll it: tests/ keeps the game's shaders free of that).
  // (the bake leaves the empty texels zero, so the mips are premultiplied by coverage already: summed as they are, divided by the coverage once)
  vec3 u0 = vec3(cellUV(vCell.x, vQ), layer), u1 = vec3(cellUV(vCell.y, vQ), layer), u2 = vec3(cellUV(vCell.z, vQ), layer), u3 = vec3(cellUV(vCell.w, vQ), layer);
  vec4 c = texture(uImpC, u0) * vW.x + texture(uImpC, u1) * vW.y + texture(uImpC, u2) * vW.z + texture(uImpC, u3) * vW.w;
  vec4 nm = texture(uImpN, u0) * vW.x + texture(uImpN, u1) * vW.y + texture(uImpN, u2) * vW.z + texture(uImpN, u3) * vW.w;
  if (c.a < 0.5) discard;
  vec3 alb = c.rgb / c.a * 255.0 * vTint;
  if (vI.w > 0.5) alb = vec3(lum3(c.rgb / c.a) * 255.0 * 1.25) * vTint;
  nm /= c.a;
  vec3 nl = nm.xyz * 2.0 - 1.0;
  vec3 N = normalize(vE * nl.x + vNn * nl.y + vUp * nl.z);
  float a7 = floor(nm.w * 255.0 + 0.5), fol = a7 >= 128.0 ? 1.0 : 0.0, ao = mod(a7, 128.0) / 127.0;
  vec3 V = normalize(-vRel);
  put(plantHaze(plantLight(alb, N, V, vUp, ao, fol, vSun, 1.0), vRel, vUp));
}`;

/**
 * The near grass: a patch an instance (a cell of the cube lattice about 4 m across, its corners' heights), BLADES blades a patch, each one triangle bending in the wind; the farther the
 * patch the fewer of its blades, so the grass thins out to nothing by its reach instead of ending at a line.
 */
export const GRASS_BLADES = 224;
export const GRASS_VS = `${HEAD}${PROJECT}${INSTANCE_SHADOW}${COMMON}
#define BLADES ${GRASS_BLADES}
uniform vec4 uGrass;   // x the reach (m), y the blades' height (m), z the focal over the 1X scale
layout(location = 5) in vec4 iP;   // the patch's corner (eye-relative m), the density share
layout(location = 6) in vec4 iU;   // its u edge (m), the height at the (1, 0) corner
layout(location = 7) in vec4 iA;   // its v edge (m), the height at (0, 1)
layout(location = 8) in vec4 iT;   // color (packed 0..255 as r * 65536 + g * 256 + b), the height at (1, 1), the patch's seed, the middle's height over the corners' mean
uniform vec4 uRing[${GRASS_RINGS * 4}];   // the drawn ground's finest rings (flora-ground.js): middle and in use, the two dual edges, up
uniform highp sampler2D uRingH;   // their vertices' heights over their middles (m), ${RING_N} rows a ring
// the point moved onto the triangle of the drawn ground under it (flora-ground.js groundAt), or left where no ring holds it
vec3 onGround(vec3 p) {
  for (int k = 0; k < ${GRASS_RINGS}; k++) {
    vec4 o = uRing[k * 4];
    if (o.w < 0.5) continue;
    vec3 q = p - o.xyz, up = uRing[k * 4 + 3].xyz;
    vec2 x = vec2(dot(q, uRing[k * 4 + 1].xyz), dot(q, uRing[k * 4 + 2].xyz)) + ${F(CELLS / 2)};
    if (any(lessThan(x, vec2(0.0))) || any(greaterThan(x, vec2(${F(CELLS)})))) continue;
    ivec2 c = ivec2(min(floor(x), vec2(${F(CELLS - 1)})));
    vec2 f = x - vec2(c);
    int row = k * ${RING_N} + c.y;
    float a = texelFetch(uRingH, ivec2(c.x, row), 0).x, d = texelFetch(uRingH, ivec2(c.x + 1, row + 1), 0).x;
    float h;
    if (f.x >= f.y) { float b = texelFetch(uRingH, ivec2(c.x + 1, row), 0).x; h = a + (b - a) * f.x + (d - b) * f.y; }
    else { float e = texelFetch(uRingH, ivec2(c.x, row + 1), 0).x; h = a + (d - e) * f.x + (e - a) * f.y; }
    return p + up * (h - dot(q, up));
  }
  return p;
}
flat out vec3 vC;
out float vK;
out vec3 vRel;
flat out vec3 vUp;
flat out float vSun;
uint hsh(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float h01(uint x) { return float(hsh(x) & 65535u) / 65535.0; }
void main() {
  int b = gl_VertexID / 3, k = gl_VertexID - b * 3;
  uint sd = uint(iT.z) * 977u + uint(b) * 2654435761u;
  float u = h01(sd), v = h01(sd + 1u), yaw = h01(sd + 2u) * F_TAU, hk = h01(sd + 3u);
  vec3 eu = iU.xyz, ev = iA.xyz, up = normalize(cross(eu, ev));
  float hg = mix(mix(0.0, iU.w, u), mix(iA.w, iT.y, u), v) + iT.w * (1.0 - abs(2.0 * u - 1.0)) * (1.0 - abs(2.0 * v - 1.0));
  vec3 root = onGround(iP.xyz + eu * u + ev * v + up * hg) - up * 0.04;
  float d = length(root);
  // the share of the patch's blades drawn at this distance (all near, none at the reach), and the blade's own cut-off
  float share = iP.w * clamp(1.0 - pow(d / uGrass.x, 1.5), 0.0, 1.0);
  if (float(b) >= share * float(BLADES)) { gl_Position = GONE; vC = vec3(0.0); return; }
  float H = uGrass.y * (0.55 + 0.7 * hk) * (0.6 + 0.4 * clamp(share * 2.0, 0.0, 1.0));
  vec3 side = normalize(eu * cos(yaw) + ev * sin(yaw)) * 0.06 * (0.7 + 0.6 * hk);
  // at a pixel or less across, a blade is widened to stay a pixel (thin grass would shimmer): the height kept
  float px = uGrass.z * 0.07 / max(d, 0.1);
  side *= max(1.0, 0.9 / max(px, 0.01));
  vec3 wv3 = uWind.xyz;
  float g = gustAt(root), str = uWind.w;
  vec3 bend = (wv3 * (0.25 + 0.75 * g) * str * 0.5 + (eu * cos(yaw + 1.3) + ev * sin(yaw + 1.3)) / 4.0 * 0.12 * (1.0 + 0.6 * wv(97.0, hk))) * H;
  vec3 tip = root + up * H * (1.0 - 0.3 * str * g) + bend;
  vec3 w = k == 0 ? root - side : k == 1 ? root + side : tip;
  float cp = iT.x;
  vec3 col = vec3(floor(cp / 65536.0), mod(floor(cp / 256.0), 256.0), mod(cp, 256.0));
  vC = col * (0.85 + 0.3 * hk);
  vK = k == 2 ? 1.0 : 0.0;
  vRel = w; vUp = up;
  float el = dot(up, uG[SH_LB].xyz);
  float sunK = lsSunSoft((el * 1.2 - 0.09) / 1.05);
  if (uShK.x > 0.5) sunK *= instanceSun(root);
  vSun = sunK;
  gl_Position = project(w);
}`;

export const GRASS_FS = `${HEAD}${COMMON}
flat in vec3 vC;
in float vK;
in vec3 vRel;
flat in vec3 vUp;
flat in float vSun;
${OUT}
void main() {
  if (behind()) discard;
  vec3 alb = vC * (0.62 + 0.55 * vK);
  vec3 V = normalize(-vRel), N = normalize(vUp + V * 0.35);
  put(plantHaze(plantLight(alb, N, V, vUp, 0.55 + 0.45 * vK, 1.0, vSun, 1.0), vRel, vUp));
}`;

/** The impostors' bake: the middle level of a species-variant drawn from one of the IMP_N x IMP_N views (orthographic, the bound's sphere) into its cell of its layer: albedo and coverage, normal and occlusion. */
export const BAKE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aNrm;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aAoMat;
uniform vec3 uC;      // the bound's middle (local m)
uniform float uR;     // its radius
uniform vec3 uV;      // the way the view looks from (toward the eye, local)
out vec2 vUV;
out vec3 vN;
out float vAo;
flat out float vMat;
void main() {
  vec3 V = normalize(uV), up = vec3(0.0, 0.0, 1.0);
  vec3 r = cross(V, up);
  r = dot(r, r) > 1e-8 ? normalize(r) : vec3(1.0, 0.0, 0.0);
  vec3 bu = cross(r, V);
  vec3 p = aPos - uC;
  vUV = aUV; vN = aNrm.xyz; vAo = aAoMat.x; vMat = floor(aAoMat.y * 255.0 + 0.5);
  gl_Position = vec4(dot(p, r) / uR, dot(p, bu) / uR, -dot(p, V) / uR * 0.5, 1.0);
}`;

export const BAKE_FS = `#version 300 es
precision highp float;
uniform highp sampler2D uAtlas;
in vec2 vUV;
in vec3 vN;
in float vAo;
flat in float vMat;
layout(location = 0) out vec4 oC;
layout(location = 1) out vec4 oN;
void main() {
  int mat = int(vMat + 0.5);
  vec4 t = texture(uAtlas, vUV);
  if ((mat & 1) != 0 && t.a < 0.5) discard;
  vec3 n = normalize(vN);
  if ((mat & 2) == 0 && !gl_FrontFacing) n = -n;
  oC = vec4(t.rgb, 1.0);
  oN = vec4(n * 0.5 + 0.5, (floor(clamp(vAo, 0.0, 1.0) * 127.0) + ((mat & 2) != 0 ? 128.0 : 0.0)) / 255.0);
}`;
