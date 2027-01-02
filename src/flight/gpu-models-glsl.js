// The models' shader (GLSL ES 3.00, WebGL2), the card's version of render.js model(), station() and rocks(): the vertex
// shader takes a polygon's record (gpu-models.js: its normal, kind, tag, color, flags...) and its instance's (where the eye
// is in the model's frame, the star's light, the thrust, the pad cleared) and lights the polygon exactly as the processor
// does, flat, to one color a triangle; the fragment shader reads a texture's texel by the texel (nearest, as the
// raster does: a switch makes it bilinear), tests the pixel against the picture drawn before it (the GPU frame's depth)
// and writes the color and the depth the processor's raster keeps (1/z, its four bytes), plus the hardware depth that sorts
// the models among themselves. Every number that is also the processor's is made from gpu-models.js's own (LIGHT, KIND, TAG,
// FLAG), so none can drift. The picture's size and focal length are uniforms: nothing is 320 x 180.
import { LIGHT, KIND, TAG, MODE, FLAG, PT, IT, ROW, SKIN_BLOCK } from './gpu-models.js';
import { NEAR } from '../walk/raster.js';
import { STATION } from './world3d.js';
import { GLSL_LIGHT, GLSL_GLASS } from './lighting.js';
import { AIR_DEFS, AIR_SAMPLE, AIR_LIGHT } from './gpu-air-glsl.js';
import { BK } from '../vehicles/beetle-bake.js';
import { FEED_GLSL } from './feed-tiles.js';
import { GLSL_PS } from './planetshine.js';
import { SKY } from './skylight.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const v3 = (c) => `vec3(${c.map(f).join(', ')})`;
/** The #defines both shaders share, from the processor's own constants. */
export const HEAD = [
  ...Object.entries(KIND).map(([k, v]) => `#define KIND_${k.toUpperCase()} ${v}`),
  ...Object.entries(TAG).map(([k, v]) => `#define TAG_${k.toUpperCase()} ${v}`),
  ...Object.entries(MODE).map(([k, v]) => `#define MODE_${k.toUpperCase()} ${v}`),
  ...Object.entries(FLAG).map(([k, v]) => `#define F_${k} ${v}`),
  `#define PT ${PT}`, `#define IT ${IT}`, `#define ROW ${ROW}`,
  `#define SKT ${SKIN_BLOCK.texels}`, `#define SK_CHAN ${SKIN_BLOCK.chanAt}`, `#define SK_GLOW ${SKIN_BLOCK.glowAt}`,
  `#define NEAR ${f(NEAR)}`,
  `#define L_SUN_DARK ${f(LIGHT.sunDark)}`,
  `#define L_DARK_HULL ${f(LIGHT.darkHull)}`,
  `#define L_CLOSE ${f(LIGHT.closeM)}`,
  `#define L_GLASS_BASE ${f(LIGHT.glassBase)}`, `#define L_GLASS_SUN ${f(LIGHT.glassSun)}`,
  `#define L_ST_FRONT ${f(LIGHT.stationFront)}`, `#define L_ST_SIDE ${f(LIGHT.stationSide)}`, `#define L_ST_FLOOD ${f(LIGHT.stationFlood)}`, `#define L_ST_GLASS ${f(LIGHT.stationGlass)}`,
  `#define L_HG_WALL ${f(LIGHT.hangarWall)}`, `#define L_HG_FLOOR ${f(LIGHT.hangarFloor)}`, `#define L_HG_NX ${f(LIGHT.hangarWallNx)}`,
  `#define L_ROCK_AMB ${f(LIGHT.rockAmb)}`, `#define L_ROCK_LIT ${f(LIGHT.rockLit)}`,
  `#define L_TEX_MAX ${f(LIGHT.texMax)}`,
  `#define L_NOZZLE_COLD ${f(LIGHT.nozzleCold)}`, `#define L_NOZZLE_ON ${f(LIGHT.nozzleOn)}`,
  `#define ST_HALF_L ${f(STATION.L / 2)}`,
  `#define BK_AO ${f(BK.ao)}`, `#define BK_BOUNCE ${f(BK.bounce)}`, `#define BK_SKY ${f(BK.sky)}`, `#define BK_NIGHT ${f(BK.night)}`, `#define BK_CAB ${f(BK.cabBit)}`, `#define BK_AMBER ${f(BK.amberBit)}`,
  `#define C_WINDOW ${v3(LIGHT.windowC)}`, `#define C_NOZZLE_HOT ${v3(LIGHT.nozzleHot)}`,
  `#define C_GLASS_DARK ${v3(LIGHT.glassDark)}`, `#define C_GLASS_LIT ${v3(LIGHT.glassLit)}`,
  `#define C_PAD_ON ${v3(LIGHT.padOn)}`, `#define C_PAD_OFF ${v3(LIGHT.padOff)}`, `#define C_PAD_LIGHT ${v3(LIGHT.padLight)}`, `#define C_PAD_DIM ${v3(LIGHT.padDim)}`,
  `#define C_DERELICT_BEACON ${v3(LIGHT.derelictBeacon)}`, `#define C_DERELICT_DEAD ${v3(LIGHT.derelictDead)}`,
  `#define SKY_ROUGH_HULL ${f(SKY.rough.hull)}`, `#define SKY_ROUGH_GLASS ${f(SKY.rough.glass)}`, `#define SKY_ROUGH_STATION ${f(SKY.rough.station)}`, `#define SKY_ROUGH_BUILT ${f(SKY.rough.built)}`, `#define SKY_ROCK_AMB ${f(SKY.rockAmb)}`,
].join('\n');

export const MODELS_VS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp samplerCube;
${HEAD}
${GLSL_LIGHT}
${GLSL_GLASS}
${GLSL_PS}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
layout(location = 2) in float aPoly;
layout(location = 3) in float aInst;

uniform sampler2D uPoly;   // poly records: PT texels each, ROW wide
uniform sampler2D uInst;   // instance records: IT texels each
uniform vec4 uView;        // the picture's width, height, the focal length, 0
uniform vec4 uPhA;         // the clock's sine angles: 1.1, 1.6, 1.7, 2.2 (rad, worked out in float64)
uniform vec4 uPhB;         // 2.3, 3, 4, spare
uniform vec4 uMod;         // the chase lights' moduli: t*6 mod 10, t*6 mod 12, t*8 mod 16, spare
uniform float uT;          // t mod 4096 (the spinning parts only)
uniform int uBase;         // the first instance of this draw
uniform int uDyn;          // 1: the instance is the vertex's own (aInst), the posed polygons' stream
uniform sampler2D uCorner; // a skinned mesh's corners (gpu-skin.js): 4 texels each: the rest point and its bone; three morph deltas, each with its channel + 1 (0: none)
uniform sampler2D uSkin;   // the skinned creatures' blocks: SKT texels each (the bones' matrices, the morph weights, the glow's brightness)
uniform int uSkin0;        // the instance the first block is of
uniform sampler2D uXf;     // the Beetle's moving parts' poses: a row an instance (i10.w: its row + 1), three texels a part (the rows of its affine map: m00 m01 m02 tx, m10 m11 m12 ty, m20 m21 m22 tz)

flat out vec4 vCol;        // the polygon's flat color (0..255)
flat out vec4 vTex;        // the atlas entry (-1: none), the shade, the level's number
flat out vec2 vOrg;        // the texel origin (the polygon's first corner's, at its level)
flat out float vFade;      // a creature coming out of the haze: the share of it that shows (0: opaque)
flat out float vNear;      // 1: a cockpit's: in its own depth range, in front of the world (GPU stage 5g)
flat out vec4 vAir;        // lit by the air per pixel (GPU stage 5f): 0, or the bits (1 lit by the air, 2 it gives the ambient, 4 a plate lit from either side), the factor, the ambient and the sun before the air's
flat out vec3 vAirN;       // its face's normal, in the eye's axes (x right, y up, z ahead)
flat out vec3 vAirL;       // the star's direction there
uniform vec4 uPs[4];       // planetshine (planetshine.js psUniforms): two lights, each its direction in the eye's axes and its angular radius's sine squared, then its color (linear, relative to the star's) and 1 on
flat out vec3 vPsF;        // the light a face takes from them, as a factor on its lit color (1: none): the face's
out vec3 vPsS;             // and a smooth-shaded face's, per corner
out vec2 vUV;
flat out float vDith;     // a LOD crossfade's screen-door share (instance record: i9.w): 0 none; +t keeps the pixels whose Bayer threshold is under t, -t the others (the other LOD's)
out vec4 vBk;             // the Beetle's baked light, per corner (rgb: light added, 0..255; a: what is left of the base light by occlusion); 0, 0, 0, 1 where there is none
out vec2 vSm;              // a smooth-shaded face (F_SMOOTH): its light at this corner (interpolated) and 1; 0, 0 otherwise
out vec3 vGc;              // the gravity drive's light on the hull (gc-fx.js, the instance's texel 12): its field shell, the collapse's ripple, the nozzles' leftover heat, added (0..255)
out vec3 vGl;              // glass (the weather's drops on it, unified terrain stage 4): its point in meters across and down the way the water runs on it, and 1; 0 on every other face
uniform vec4 uGlass;       // the rain on the glass (0..1), the glass's wet (0..1), the clock (s, 0..600), the air's push up the glass (0..1: the speed's share)
// the sky light (skylight.js, gpu-skylight.js): the surroundings' diffuse light by a face's normal (nine SH numbers a color) and their reflection by its roughness (a blurred cube)
uniform int uSkyOn;        // 0 none, 1 the diffuse light, 2 and the reflections
uniform vec3 uSkyR, uSkyU, uSkyF; // the eye's axes in the scene's frame (the cube's): a vector in the eye's axes into it
uniform sampler2D uSkySH;  // the nine coefficients (RGBA32F, 9 x 1), of the display radiance
uniform samplerCube uSkyCube; // the reflections' cube, its levels blurred (SKY.cone)
uniform float uSkyLod;     // its last level
flat out vec3 vSky;        // the reflection a face adds (linear light, relative to the star's): a flat face's
out vec3 vSkyS;            // and a smooth face's, per corner
uniform vec4 uClipM;       // the water reflection's clip (src/render/gpu/clip-plane.js): the water's up in the eye's axes and offset; all 0 (nothing clipped) but in the reflected view
out float vClipD;          // the point's height over the water's plane (m; clipped under 0)

vec4 P(int poly, int k) { int per = ROW / PT; return texelFetch(uPoly, ivec2((poly % per) * PT + k, poly / per), 0); }
vec4 I(int inst, int k) { int per = ROW / IT; return texelFetch(uInst, ivec2((inst % per) * IT + k, inst / per), 0); }
bool has(int fl, int bit) { return (fl & bit) != 0; }
float wheelAngle(float front, float dx, float side, float halfTrack, float L) {
  if (front == 0.0 || dx == 0.0) return 0.0;
  float k = tan(front) / L;
  return atan((dx * k) / (1.0 - side * halfTrack * k));
}
vec4 CT(int c, int k) { return texelFetch(uCorner, ivec2((c % (ROW / 4)) * 4 + k, c / (ROW / 4)), 0); }
vec4 SKB(int s, int k) { int per = ROW / SKT; return texelFetch(uSkin, ivec2((s % per) * SKT + k, s / per), 0); }
float skinChan(int s, int ch) { return SKB(s, SK_CHAN + ch / 4)[ch % 4]; }
// a corner posed as the processor does (knockbell-pose.js pose): its morphs in rest space, then its bone's matrix and offset
vec3 skinCorner(int c, int s) {
  vec4 a = CT(c, 0), m1 = CT(c, 1), m2 = CT(c, 2), m3 = CT(c, 3);
  vec3 p = a.xyz;
  if (m1.w > 0.5) p += skinChan(s, int(m1.w + 0.5) - 1) * m1.xyz;
  if (m2.w > 0.5) p += skinChan(s, int(m2.w + 0.5) - 1) * m2.xyz;
  if (m3.w > 0.5) p += skinChan(s, int(m3.w + 0.5) - 1) * m3.xyz;
  int b = int(a.w + 0.5) * 3;
  vec4 t0 = SKB(s, b), t1 = SKB(s, b + 1), t2 = SKB(s, b + 2);
  return vec3(dot(t0.xyz, p), dot(vec3(t0.w, t1.xy), p), dot(vec3(t1.zw, t2.x), p)) + t2.yzw;
}
vec3 octDecode(vec2 e) {
  vec3 v = vec3(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
  if (v.z < 0.0) v.xy = (1.0 - abs(v.yx)) * vec2(v.x >= 0.0 ? 1.0 : -1.0, v.y >= 0.0 ? 1.0 : -1.0);
  return normalize(v);
}
vec3 rot(vec3 v, vec3 ax, float a) { float c = cos(a), s = sin(a); return v * c + cross(ax, v) * s + ax * dot(ax, v) * (1.0 - c); }
// the sky light's irradiance on a face of normal n (the scene's frame): (1/pi) * integral(D max(0, cos)) from the nine (Ramamoorthi and Hanrahan; skylight.js shIrradiance)
vec3 skySH(int k) { return texelFetch(uSkySH, ivec2(k, 0), 0).rgb; }
vec3 skyIrr(vec3 n) {
  vec3 e = 3.141593 * 0.282095 * skySH(0)
    + 2.094395 * 0.488603 * (skySH(1) * n.y + skySH(2) * n.z + skySH(3) * n.x)
    + 0.785398 * (1.092548 * (skySH(4) * n.x * n.y + skySH(5) * n.y * n.z + skySH(7) * n.x * n.z) + 0.315392 * (3.0 * n.z * n.z - 1.0) * skySH(6) + 0.546274 * (n.x * n.x - n.y * n.y) * skySH(8));
  return max(e * 0.3183099, vec3(0.0));
}

// the gravity drive (gc-fx.js heatColor, the same ramp): a nozzle's light at leftover heat h, white-blue hot through orange to a dull red
vec3 gcHeat(float h) {
  vec3 c = h < 0.25 ? mix(vec3(110.0, 18.0, 6.0), vec3(190.0, 45.0, 12.0), h / 0.25) : h < 0.5 ? mix(vec3(190.0, 45.0, 12.0), vec3(255.0, 120.0, 35.0), (h - 0.25) / 0.25)
    : h < 0.72 ? mix(vec3(255.0, 120.0, 35.0), vec3(255.0, 205.0, 130.0), (h - 0.5) / 0.22) : h < 0.88 ? mix(vec3(255.0, 205.0, 130.0), vec3(250.0, 240.0, 235.0), (h - 0.72) / 0.16)
    : mix(vec3(250.0, 240.0, 235.0), vec3(200.0, 220.0, 255.0), (h - 0.88) / 0.12);
  return c * pow(clamp(h, 0.0, 1.0), 1.6);
}
void main() {
  int poly = int(aPoly + 0.5);
  int inst = uDyn == 1 ? int(aInst + 0.5) : uBase + gl_InstanceID;
  vec4 p0 = P(poly, 0), p1 = P(poly, 1), p2 = P(poly, 2), p3 = P(poly, 3), p4 = P(poly, 4), p5 = P(poly, 5), p6 = P(poly, 6), p7 = P(poly, 7), p8 = P(poly, 8);
  vec4 i0 = I(inst, 0), i1 = I(inst, 1), i2 = I(inst, 2), i3 = I(inst, 3), i4 = I(inst, 4), i5 = I(inst, 5), i6 = I(inst, 6), i7 = I(inst, 7), i8 = I(inst, 8), i9 = I(inst, 9), i10 = I(inst, 10), i11 = I(inst, 11);
  vec3 n = p0.xyz; bool hasN = p0.w > 0.5;
  vec3 cullP = p1.xyz; int kind = int(p1.w + 0.5);
  vec3 c = p2.rgb; int tag = int(p2.w + 0.5);
  vec3 ln = p3.xyz; float sh = p3.w;
  vec3 cen = p4.xyz; float rad = p4.w;
  int fl = int(p6.w + 0.5);
  float texIdx = p7.x, levels = p7.y, tone = p7.z;
  int ipad = int(p7.w + 0.5), pi = ipad % 4096, ppad = ipad / 4096 - 1;
  float i_ = float(pi);
  float texM = p8.x; int grp = int(p8.y + 0.5); vec2 org = p8.zw;
  vec4 p9 = P(poly, 9), p10 = P(poly, 10);
  if (has(fl, F_GLB)) { n = octDecode(aUV); ln = n; cullP = n * aInst; } // (a .glb's face, src/models/glb/record.js: its normal and its plane's offset ride in the vertex; one record a material)

  vec3 q = i0.xyz; float sc = i0.w;
  vec3 rowR = i1.xyz, rowU = i2.xyz, rowF = i3.xyz; int mode = int(i1.w + 0.5);
  vec3 L = i4.xyz; float sun = i4.w;
  vec3 U = i5.xyz; float top = i5.w;
  float amb = i6.x, env = i6.y, thrust = i6.z, charge = i6.w;
  float dm = i7.x, fineAt = i7.y; bool gearDown = i7.z > 0.5, dark = i7.w > 0.5;
  int ipadI = int(i8.x - (i8.x < 0.0 ? 0.5 : -0.5)); bool lightsOn = i8.y > 0.5; int excl = int(i8.z + 0.5);
  bool inside = i9.x > 0.5, front = i9.y > 0.5; float fade = i9.z;
  vec3 tint = i10.rgb;
  int airBits = int(i11.z + 0.5), airB = airBits & 7; float sun0 = i11.w, amb0 = i8.w;
  bool airLit = false, airTwo = false; float airK = 1.0; vec3 airNrm = vec3(0.0, 0.0, 1.0);
  // planetshine: the face's normal, the light it has (the scalar its color is multiplied by), and how much of a star's light it takes (its diffuse share: 0 none); sunP the star's before a world's shadow (i11.w where the instance gives it; -1 none)
  vec3 psN = vec3(0.0, 0.0, 1.0); float psLam = 1.0, psK = 0.0; bool psTwo = false; float sunP = i11.w > 0.0 ? i11.w : i11.w < -0.5 ? 0.0 : sun; // (-1: none, a ship in the hangar)
  float sin11 = sin(uPhA.x), sin22 = sin(uPhA.w), ph23 = uPhB.x, sin3 = sin(uPhB.y), sin4 = sin(uPhB.z);

  // a wheel's (the rover's): rolled about its axle, turned about its upright by its steering, about its own middle
  vec3 pos = aPos;
  if (has(fl, F_WHEEL)) {
    int wm = int(p9.w + 0.5); float roll = wm >= 4 ? 0.0 : i11.x; wm = wm % 4; // (4 and over: steered but not rolled: a knuckle)
    float steerK = wm == 2 ? wheelAngle(i11.y, p10.x, p10.y, p10.z, p10.w) : wm == 1 ? i11.y : 0.0;
    vec3 c0 = p9.xyz;
    pos = c0 + rot(rot(pos - c0, vec3(0.0, 1.0, 0.0), roll), vec3(0.0, 0.0, 1.0), steerK);
    n = rot(rot(n, vec3(0.0, 1.0, 0.0), roll), vec3(0.0, 0.0, 1.0), steerK);
    cullP = c0 + rot(rot(cullP - c0, vec3(0.0, 1.0, 0.0), roll), vec3(0.0, 0.0, 1.0), steerK);
  }
  // a part of the Beetle (a suspension arm, a damper, a door): posed by its map from the instance's row (rest where the row is not given); after the wheel's own turning above, which is about the wheel's rest middle
  int xfRow = int(i10.w + 0.5) - 1;
  if (has(fl, F_XF) && xfRow >= 0) {
    int part = int(p8.z + 0.5) - 1;
    vec4 x0 = texelFetch(uXf, ivec2(part * 3, xfRow), 0), x1 = texelFetch(uXf, ivec2(part * 3 + 1, xfRow), 0), x2 = texelFetch(uXf, ivec2(part * 3 + 2, xfRow), 0);
    pos = vec3(dot(x0.xyz, pos) + x0.w, dot(x1.xyz, pos) + x1.w, dot(x2.xyz, pos) + x2.w);
    cullP = vec3(dot(x0.xyz, cullP) + x0.w, dot(x1.xyz, cullP) + x1.w, dot(x2.xyz, cullP) + x2.w);
    n = vec3(dot(x0.xyz, n), dot(x1.xyz, n), dot(x2.xyz, n));
    ln = vec3(dot(x0.xyz, ln), dot(x1.xyz, ln), dot(x2.xyz, ln));
  }
  // the point, spun if it's a rotor's (about its own axis, by the clock)
  if (has(fl, F_SPIN)) {
    float a = mod(uT * p5.w, 6.283185307179586);
    pos = p5.xyz + rot(pos - p5.xyz, p6.xyz, a);
    cullP = p5.xyz + rot(cullP - p5.xyz, p6.xyz, a);
    n = rot(n, p6.xyz, a); // (its faces' normals turn with it: a ring's, lit and culled as it turns)
  }

  // a creature posed by the card (gpu-skin.js): the point, the face's normal from its posed corners, the cull point, the glow's brightness
  if (has(fl, F_SKIN)) {
    int s = inst - uSkin0;
    vec3 a = skinCorner(int(p9.x + 0.5), s), b = skinCorner(int(p9.y + 0.5), s), cc = skinCorner(int(p9.z + 0.5), s);
    vec3 nrm = p9.w > -0.5 ? cross(cc - a, skinCorner(int(p9.w + 0.5), s) - b) : cross(b - a, cc - a);
    float nl = length(nrm);
    if (nl > 1e-12) n = nrm / nl;
    cullP = a;
    pos = skinCorner(int(aPos.x + 0.5), s);
    if (p10.x > 0.5) c = min(vec3(255.0), c * SKB(s, SK_GLOW).x);
  }

  // whether it's drawn at all
  bool vis = true;
  if (has(fl, F_GEAR) && !gearDown) vis = false;
  if (mode != MODE_STATION) {
    if (has(fl, F_FINE) && dm > fineAt) vis = false;
    if (has(fl, F_FAR) && dm <= fineAt) vis = false;
  } else {
    if (has(fl, F_EXTRA)) { if (inside) vis = false; }
    else if (has(fl, F_BOTH)) { if (!inside && !front) vis = false; }
    else if (has(fl, F_INNER)) { if (!inside && !front) vis = false; }
    else if (inside) vis = false;
  }
  if (uDyn == 0 && grp > 0 && ((excl >> (grp - 1)) & 1) == 1) vis = false;
  if (has(fl, F_CULL) && dot(q - cullP * sc, n) <= 0.0) vis = false;
  if (has(fl, F_TWO) && dot(q - cullP * sc, n) < 0.0) { n = -n; ln = -ln; } // (a cockpit's panel: its face turned toward the eye, then lit)

  // a smooth-shaded face (a Blender-built hull: vertex normals, packed octahedral in the record's last two texels, this corner's by the vertex's place in its triangle)
  vec3 lnS = ln; bool smoothF = has(fl, F_SMOOTH);
  if (smoothF) {
    int cn = gl_VertexID % 3;
    vec2 e = cn == 0 ? p9.xy : cn == 1 ? p9.zw : p10.xy;
    lnS = octDecode(e);
    if (has(fl, F_XF) && xfRow >= 0) { // (a posed part's smooth normals turn with it)
      int part = int(p8.z + 0.5) - 1;
      lnS = vec3(dot(texelFetch(uXf, ivec2(part * 3, xfRow), 0).xyz, lnS), dot(texelFetch(uXf, ivec2(part * 3 + 1, xfRow), 0).xyz, lnS), dot(texelFetch(uXf, ivec2(part * 3 + 2, xfRow), 0).xyz, lnS));
    }
  }
  vec3 col = c;
  float shade = 1.0, tex = -1.0, lvl = 0.0, smK = 0.0, mipN = 0.0;
  vec2 uv = aUV - org; vec2 uvOrg = org;
  vec3 nn = hasN ? n : vec3(0.0, 0.0, 1.0);
  // the sky light: the share of its diffuse light a face takes (as psK is planetshine's), whether it reflects the surroundings, how rough it is, its reflectance square on (a dielectric's 0.04, a metal's its color)
  float skK = 0.0, rough = SKY_ROUGH_HULL; bool skG = false; vec3 F0 = vec3(0.04);

  if (mode == MODE_ROCK) {
    psLam = (uSkyOn > 0 ? SKY_ROCK_AMB : L_ROCK_AMB) + L_ROCK_LIT * max(0.0, dot(n, L)) * sun; psN = n; psK = L_ROCK_LIT; skK = L_ROCK_LIT; // (sun: a world's shadow, 1 out of it; with the sky light the least light is the sky's own, darker)
    col = tint * psLam;
  } else if (mode == MODE_HERD) {
    col = tint * (c / 255.0) * (0.12 + 0.95 * abs(dot(n, L))); // (a beast's face: the hide's color, its own share of it, either face lit by |n . L|)
  } else if (mode == MODE_SHIP) {
    float lam = max(0.0, dot(n, L)) * sun * (1.0 - amb) + amb + (top != 0.0 ? top * max(0.0, dot(n, U)) : 0.0);
    if (kind != KIND_WINDOW && kind != KIND_GLASS && !(kind == KIND_NOZZLE && thrust > L_NOZZLE_ON)) { psN = n; psLam = lam; psK = (1.0 - amb) * sunP; skK = 1.0 - amb; skG = true; }
    if (kind == KIND_GLASS) { skG = true; rough = SKY_ROUGH_GLASS; }
    if (kind == KIND_WINDOW) col = C_WINDOW;
    else if (kind == KIND_GLASS) col = mix(C_GLASS_DARK, C_GLASS_LIT, lam * 0.5);
    else if (kind == KIND_NOZZLE) { col = thrust > L_NOZZLE_ON ? mix(c * L_NOZZLE_COLD, C_NOZZLE_HOT, min(1.0, thrust)) : c * lam; if (thrust <= L_NOZZLE_ON) { airLit = true; airNrm = n; } }
    else { col = c * lam; airLit = true; airNrm = n; }
  } else if (mode == MODE_STATION) {
    float blink = lsSoftOn(sin4, -0.2, 0.2);
    float k = 1.0;
    if (kind == KIND_LAMP) {
      if (tag == TAG_SLOTL || tag == TAG_SLOTR) col = c * (0.3 + 0.7 * (tag == TAG_SLOTL ? blink : 1.0 - blink));
      else if (tag == TAG_CHASE) col = c * (mod(uMod.x + i_, 10.0) < 1.5 ? 1.0 : 0.25);
      else if (tag == TAG_BEACON) col = c * (0.2 + 0.8 * lsSoftOn(sin22, 0.55, 0.85));
      else if (tag == TAG_APPROACH) col = c * (mod((12.0 - i_) - uMod.y, 12.0) < 1.6 ? 1.0 : 0.28);
      else if (tag == TAG_PADLIGHT) col = (ipadI == ppad) ? (mod(uMod.z + i_, 16.0) < 4.0 ? C_PAD_LIGHT : C_PAD_DIM) : c * 0.45;
    } else if (kind == KIND_EXT) {
      k = (cullP.x > ST_HALF_L - 1.0 ? L_ST_FRONT : L_ST_SIDE) + L_ST_FLOOD * max(0.0, dot(hasN ? n : vec3(1.0, 0.0, 0.0), L)) * sun;
      if (!inside) { psN = hasN ? n : vec3(1.0, 0.0, 0.0); psLam = k; psK = L_ST_FLOOD; skK = L_ST_FLOOD; skG = true; rough = SKY_ROUGH_STATION; }
      col = c * k;
    } else if (kind == KIND_GLASS) {
      col = c * L_ST_GLASS;
      if (!inside) { skG = true; rough = SKY_ROUGH_GLASS; }
    } else {
      float nx = hasN ? abs(n.x) : 0.0;
      k = nx > L_HG_NX ? L_HG_WALL : L_HG_FLOOR;
      col = c * k;
      if (tag == TAG_PADRING && ipadI == ppad) col = mix(C_PAD_OFF, C_PAD_ON, blink);
    }
    if (texIdx >= 0.0) {
      // plating laid on in meters: the size of texture for how far off it is, so it reads near and holds still far
      float d = max(1.0, length(q - cen) - rad * 0.5);
      lvl = clamp(floor(log2(d / (uView.z * texM))), 0.0, levels - 1.0);
      tex = texIdx + lvl;
      shade = min(L_TEX_MAX, tone * k);
      uv = (aUV - org) / exp2(lvl); uvOrg = org / exp2(lvl);
      mipN = -1.0; // (a station's plating: the fragment shader's detail layer, the half-texel grain that fades by the texel's size on the screen)
    }
  } else {
    // a model of models.js (a hull, a rover, a base, the Latchwing...)
    if (kind == KIND_SHIELD) {
      // an energy shield: its lattice, glowing, a slow shimmer along it
      if (texIdx >= 0.0) { tex = texIdx; shade = 0.8 + 0.2 * sin(uPhA.z + cullP.z * 0.05); } else vis = false;
    } else if (has(fl, F_EXTTEX)) {
      // a flat plate, turned either way, is lit from whichever side the star is
      float lam = hasN ? max(0.0, dot(lnS, L)) : abs(dot(lnS, L));
      float k = (amb + (1.0 - amb) * lam * sun + (top != 0.0 ? top * (hasN ? max(0.0, dot(lnS, U)) : abs(dot(lnS, U))) : 0.0)) * sh;
      if (tag != TAG_SCREEN) { psN = lnS; psTwo = !hasN; psLam = k / max(sh, 1e-4); psK = (1.0 - amb) * sunP; skK = 1.0 - amb; skG = true; rough = SKY_ROUGH_BUILT; }
      if (tag == TAG_SCREEN) k = sh; // (a cockpit's screen glows: its own light, whatever the star does; render.js model())
      if (dark) k *= L_DARK_HULL;
      // (lit by the air per pixel: the lamp's number, not this one, times what is left of k: the plate's own shade, and a derelict's dark)
      if (tag != TAG_SCREEN) { airLit = true; airTwo = !hasN; airNrm = ln; airK = (dark ? L_DARK_HULL : 1.0) * (dm < L_CLOSE && texIdx >= 0.0 ? sh : 1.0); }
      // a hull built with mips (levels > 1) reads its texture from as far as it is drawn, the level by the pixel's footprint (the fragment shader); one with a single level only within L_CLOSE
      if ((dm < L_CLOSE || levels > 1.5) && texIdx >= 0.0) { tex = texIdx; shade = k; smK = k; } else { col = c * (k / sh); smK = k / sh; }
      if (tex >= 0.0 && levels > 1.5) mipN = levels;
      if (smoothF) { col = c; }
    } else {
      if (tag == TAG_PADRING && ipadI == ppad) col = mix(C_PAD_OFF, C_PAD_ON, lsSoftOn(sin4, -0.2, 0.2));
      else if (tag == TAG_PADLIGHT) col = (ipadI == ppad) ? (mod(uMod.z + i_, 16.0) < 4.0 ? C_PAD_LIGHT : C_PAD_DIM) : c * 0.45;
      else if (tag == TAG_ROVERHEADLIGHT && !lightsOn) col = c * 0.12;
      else if (kind == KIND_LAMP) {
        if (tag == TAG_BTSW) { float swm = i2.w; float on1 = mod(floor(swm / exp2(i_)), 2.0), on2 = ppad >= 0 ? mod(floor(swm / exp2(float(ppad))), 2.0) : 0.0; col = c * (on1 > 0.5 ? 1.0 : on2 > 0.5 ? 0.5 : 0.14); } // (the Beetle's lamp: its paint's switch, a second one that makes it glow low)
        else if (tag == TAG_THRUST) col = c * (0.25 + 0.75 * max(thrust, charge));
        else if (tag == TAG_GLOW) col = c * (0.35 + 0.65 * (0.5 + 0.5 * sin(uPhA.y - i_)));
        else if (tag == TAG_SPARKLE) col = c * (0.45 + 0.55 * pow(max(0.0, sin(ph23 + i_)), 10.0));
        else if (tag == TAG_BEACON || tag == TAG_NAV) col = c * (0.3 + 0.7 * lsSoftOn(sin3, -0.25, 0.25));
      } else if (kind == KIND_GLASS) col = c * (L_GLASS_BASE + L_GLASS_SUN * max(0.0, dot(nn, L)) * sun) * env + lsGlassGloss(nn, L, normalize(q - cullP * sc), sun, env); // (the gloss: GLASS_SPEC, lighting.js; from the face's own point, as render.js model() has it)
      else {
        psLam = amb + (1.0 - amb) * max(0.0, dot(nn, L)) * sun + (top != 0.0 ? top * max(0.0, dot(nn, U)) : 0.0); col = c * psLam; airLit = true; airNrm = nn; airK = dark ? L_DARK_HULL : 1.0; psN = nn; psK = (1.0 - amb) * sunP;
        skK = 1.0 - amb; skG = kind != KIND_INT;
        if (has(fl, F_GLB) && p10.z > 0.5) { rough = clamp(p10.z - 1.0, 0.02, 1.0); F0 = mix(vec3(0.04), pow(c / 255.0, vec3(2.2)), clamp(p10.w, 0.0, 1.0)); } // (a .glb's material: its own roughness and metalness, record.js writeGlbRecord)
      }
      if (kind == KIND_GLASS) { skG = true; rough = SKY_ROUGH_GLASS; } // (glass: the surroundings' reflection, the sky light's, below)
      // a derelict: its lights dead (a beacon now and then, red), its hull scorched dark
      if (dark) col = kind == KIND_LAMP ? (tag == TAG_BEACON && sin11 > 0.85 ? C_DERELICT_BEACON : C_DERELICT_DEAD) : col * L_DARK_HULL;
    }
  }

  // the Beetle's baked light (src/vehicles/beetle-bake.js; the words ride in the corner's instance and texel: a static mesh's, never a posed polygon's): the occlusion over the light the model has,
  // the cab lamps' bounce (its lamp switches on, less by day) and the sky's, each times the paint's own color
  vec4 bk = vec4(0.0, 0.0, 0.0, 1.0);
  if (uDyn == 0 && aInst > 1.5 && i3.w > 0.5 && kind == KIND_EXT && mode == MODE_MODEL) {
    float wa = floor((aInst - 2.0) * 4194304.0 + 0.5), wb = floor((aUV.x - 2.0) * 4194304.0 + 0.5), wc = floor((aUV.y - 2.0) * 4194304.0 + 0.5);
    float ao = mod(wa, 256.0) / 255.0, sk = floor(wa / 256.0) / 255.0;
    vec3 bn = vec3(mod(wb, 256.0), floor(wb / 256.0), wc) / 255.0;
    bn *= bn; sk *= sk;
    float swm = i2.w, cabOn = mod(floor(swm / BK_CAB), 2.0), amberOn = mod(floor(swm / BK_AMBER), 2.0);
    float day = smoothstep(-0.05, 0.35, L.z), lamps = max(cabOn, 0.85 * amberOn) * (1.0 - BK_NIGHT * day);
    bk = vec4(c * (bn * (BK_BOUNCE * lamps) + vec3(sk * BK_SKY * day)), mix(1.0, ao, BK_AO));
  }
  vBk = bk;
  // the glass's own axes for the drops: down the way the water runs on it (gravity, and the air's push back over a moving craft's glass: its forward is +x), across it
  vGl = vec3(0.0);
  if (kind == KIND_GLASS && uGlass.x + uGlass.y > 0.0) {
    vec3 gn = hasN ? normalize(n) : vec3(0.0, 0.0, 1.0), fl3 = -U - vec3(1.0, 0.0, 0.0) * 2.5 * uGlass.w;
    vec3 t1 = fl3 - gn * dot(fl3, gn);
    t1 = dot(t1, t1) > 1e-6 ? normalize(t1) : normalize(abs(gn.x) < 0.9 ? cross(gn, vec3(1.0, 0.0, 0.0)) : cross(gn, vec3(0.0, 1.0, 0.0)));
    vec3 t2 = cross(gn, t1), pm = pos * sc;
    vGl = vec3(dot(pm, t2), dot(pm, t1), 1.0);
  }
  // the gravity drive's light (gc-fx.js: i12 = the field shell's strength, the collapse's band down the hull (0 none, else 0..1 nose to tail), the nozzles' heat, the hull's length in m):
  // the field a faint blue-white on the hull, brightest on the edges seen side on (a rim: 1 - |n . eye|, cubed), shimmering slowly; the collapse a bright band running nose to tail
  vec4 i12 = I(inst, 12);
  vec3 gcA = vec3(0.0);
  if (i12.x > 0.002 || i12.y > 0.0 || i12.z > 0.02) {
    vec3 pm = pos * sc, ve = normalize(q - pm);
    bool gn = hasN || smoothF;
    float fres = gn ? 1.0 - abs(dot(normalize(smoothF ? lnS : n), ve)) : 0.5, rim = fres * fres * fres;
    if (i12.x > 0.002) gcA += vec3(110.0, 165.0, 255.0) * i12.x * (0.06 + 0.94 * rim) * (0.7 + 0.3 * sin(uT * 5.0 + pm.x * 0.3 + 2.0 * sin(pm.y * 0.45 + pm.z * 0.3 + uT * 2.1)));
    if (i12.y > 0.0) {
      float hl = max(i12.w, 6.0), xc = (0.55 - 1.1 * i12.y) * hl, w = 0.07 * hl + 1.5, band = exp(-((pm.x - xc) * (pm.x - xc)) / (w * w));
      gcA += vec3(150.0, 200.0, 255.0) * band * (0.3 + 0.7 * rim) * (1.0 - 0.6 * i12.y);
    }
    if (i12.z > 0.02 && (kind == KIND_NOZZLE || (kind == KIND_LAMP && tag == TAG_THRUST))) gcA += gcHeat(i12.z);
  }
  vGc = gcA;
  vCol = vec4(airLit && airB != 0 ? c : col, 0.0);
  vTex = vec4(tex, shade, lvl, mipN);
  vSm = smoothF && has(fl, F_EXTTEX) ? vec2(smK, 1.0) : vec2(0.0);
  vDith = i9.w;
  // (what kind of light source, for the float frame: the fragment shader's uEm. A station's own lamps (4: uEm.w, emissive.js station) are brightened less than a ship's: whole arrays of hall strips veiled the hall at the lamps' 1.4)
  vCol.w = kind == KIND_LAMP ? (tag == TAG_BEACON || tag == TAG_NAV ? 2.0 : mode == MODE_STATION ? 4.0 : 1.0) : tag == TAG_SCREEN ? 3.0 : 0.0;
  vAir = airLit && airB != 0 ? vec4(float(airB + (airTwo ? 4 : 0)), airK, amb0, sun0) : vec4(0.0);
  // planetshine (planetshine.js): each light a sphere light on the face (psWrap, by its angular radius), added to the light the face has as linear light (the face's light read as a gamma value), as a factor on its lit color
  // the sky light (skylight.js) the same way, its irradiance by the face's normal in the scene's frame: not in the hangar (no planetshine: i11.w -1), the cockpit (its own depth range, bit 8) or inside a station's drum,
  // whose own lamps light them; nor where the giant's air lights the hull pixel by pixel (its sky is its ambient already)
  bool skyHere = uSkyOn > 0 && i11.w > -0.5 && (airBits & 8) == 0 && !(mode == MODE_STATION && inside);
  vec3 psR = vec3(1.0);
  bool psOn = psK > 0.0 && !(airLit && airB != 0) && (uPs[1].w > 0.5 || uPs[3].w > 0.5), skOn = skyHere && skK > 0.0 && !(airLit && airB != 0);
  if (psOn || skOn) {
    vec3 add = vec3(0.0), skA = vec3(0.0), pn = normalize(psN);
    if (psOn) {
      for (int k = 0; k < 2; k++) {
        vec4 a = uPs[k * 2], b = uPs[k * 2 + 1];
        if (b.w < 0.5) continue;
        float x = dot(pn, a.x * rowR + a.y * rowU + a.z * rowF);
        add += b.rgb * psWrap(psTwo ? abs(x) : x, a.w);
      }
    }
    if (skOn) {
      vec3 sn = (psTwo && dot(q - cullP * sc, pn) < 0.0) ? -pn : pn; // (a plate lit from either side: the side the eye sees)
      skA = skyIrr(dot(rowR, sn) * uSkyR + dot(rowU, sn) * uSkyU + dot(rowF, sn) * uSkyF) * skK;
    }
    float l = max(psLam, 0.02);
    psR = min(vec3(max(8.0, 2.0 / l)), pow(vec3(pow(l, 2.2)) + add * psK + skA, vec3(1.0 / 2.2)) / l); // (at most twice the star's full light: with the sky light's darker ambient a face's light can be far under the 8 times planetshine had)
  }
  vPsF = psR; vPsS = psR;
  // the surroundings' reflection: the blurred cube's level by the face's roughness, along the eye's ray turned about its normal (a smooth face's, per corner), by Schlick's Fresnel with the roughness's cap
  vec3 skS = vec3(0.0);
  if (uSkyOn > 1 && skyHere && skG) {
    vec3 sn = smoothF ? normalize(lnS) : nn, V = normalize(q - (smoothF ? pos : cullP) * sc);
    if (dot(sn, V) < 0.0) sn = -sn; // (a face seen from behind: a plate's other side)
    float nv = max(dot(sn, V), 0.0), fm = pow(1.0 - nv, 5.0);
    vec3 Rm = reflect(-V, sn), Rw = dot(rowR, Rm) * uSkyR + dot(rowU, Rm) * uSkyU + dot(rowF, Rm) * uSkyF;
    vec3 Fr = F0 + (max(vec3(1.0 - rough), F0) - F0) * fm;
    skS = textureLod(uSkyCube, Rw, rough * uSkyLod).rgb * Fr * (dark ? L_DARK_HULL : 1.0);
  }
  vSky = skS; vSkyS = skS;
  vAirN = vec3(dot(rowR, airNrm), dot(rowU, airNrm), dot(rowF, airNrm));
  vAirL = vec3(dot(rowR, L), dot(rowU, L), dot(rowF, L));
  vUV = uv; vOrg = uvOrg; vFade = fade; vNear = (airBits & 8) != 0 ? 1.0 : 0.0;
  if (!vis) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  // the eye's view of the point: its frame's rows, the raster's own projection (x right, y up, z ahead)
  vec3 d = pos * sc - q;
  vec3 v = vec3(dot(rowR, d), dot(rowU, d), dot(rowF, d));
  vClipD = dot(uClipM.xyz, v) + uClipM.w;
  // clip space: w is the depth, so 1/w across the triangle is the raster's 1/z; y flips (the raster's rows run down, the card's row j is the raster's row j); z so that the near plane is at NEAR
  gl_Position = vec4(v.x * 2.0 * uView.z / uView.x, -v.y * 2.0 * uView.z / uView.y, v.z - 2.0 * NEAR, v.z);
}
`;

export const MODELS_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
${HEAD}
flat in vec4 vCol;
flat in vec4 vTex;
flat in vec2 vOrg;
flat in float vFade;
flat in float vNear;
flat in float vDith;
in vec2 vSm;
in vec4 vBk;
flat in vec4 vAir;
flat in vec3 vAirN;
flat in vec3 vAirL;
flat in vec3 vPsF;
in vec3 vPsS;
flat in vec3 vSky;          // the sky light's reflection (linear light, relative to the star's): a flat face's, a smooth one's
in vec3 vSkyS;
uniform float uPsOn;        // 1: planetshine this frame (the VS's uPs has a light)
in vec2 vUV;
in vec3 vGl;
in vec3 vGc;               // (the VS's: the gravity drive's light on the hull, added)
uniform vec4 uGlass;        // (the VS's: the rain on the glass, its wet, the clock, the air's push)
layout(location = 0) out vec4 oC;
layout(location = 1) out vec4 oZ;
uniform sampler2D uBaseZ;   // the picture's depth as it is before this pass (the shared frame's: frame.js)
/*Z_GLSL*/
uniform sampler2D uAtlas;   // every texture's texels, side by side
uniform sampler2D uRects;   // each texture's rectangle in it: x, y, w, h; then wrap, the feed's mark, an indexed texture's palette row + 1
uniform highp usampler2D uIdx; // the index atlas: a texture kept as palette indices, a byte a texel (gpu-models.js TexAtlas, docs/engine/memory.md)
uniform sampler2D uPal;     // the palettes, a row each: the index's color
${FEED_GLSL}
uniform float uFilter;      // 0: nearest (the look); 1: bilinear
uniform vec4 uEm;           // the float frame's light sources as factors on the gamma value: a lit lamp, a beacon, a screen, a station's lamp (emissive.js; all 1 on a byte frame)
// the air's light on a hull, per pixel (GPU stage 5f: the same point of the air as the march takes, gpu-air-glsl.js)
${AIR_DEFS}
${AIR_SAMPLE}
${AIR_LIGHT}

// a 4 x 4 Bayer threshold in (0, 1) for a pixel: the screen door of a LOD crossfade
float bayer4(vec2 fc) {
  ivec2 p = ivec2(fc) & 3;
  int i = p.x + p.y * 4;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
// the weather's water on glass at g (m: across, down the way it runs): beads that land and stay a while (5 cm cells, each its own moment, more in heavier rain and left behind while the glass is
// wet), a drop 2.4 to 3.6 cm across (big for a drop, but 4 to 6 pixels from the Beetle's seat, the glass a meter and more away: a lone pixel would be noise, and the color fringes would split it into
// colors), and runners sliding down their own lanes (7 cm apart,
// each at its own whole number of turns of the clock) with a thin wet trail above them. Returns the water's share of the pixel; dr: the glint, the place down the drop (-1 its top, 1 its bottom), the rim.
float glH(vec2 c) { return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }
float glassWater(vec2 g, out vec3 dr) {
  float rain = uGlass.x, wet = uGlass.y, t = uGlass.z, m = 0.0;
  dr = vec3(0.0);
  vec2 q = g / 0.05, c = floor(q), f = q - c;
  float h1 = glH(c), h2 = glH(c + 17.3), h3 = glH(c + 41.9);
  float per = 600.0 / floor(40.0 + 160.0 * h2), ep = floor(t / per + h1);
  if (glH(c + ep * 7.31) < 0.24 * rain + 0.16 * wet) {
    float r = 0.24 + 0.12 * h3;
    vec2 ctr = vec2(r + (1.0 - 2.0 * r) * h2, r + (1.0 - 2.0 * r) * glH(c + 5.7)), e = (f - ctr) / r;
    float d = length(e);
    if (d < 1.0) { m = 1.0; dr = vec3(smoothstep(0.5, 0.0, length(e - vec2(-0.35, -0.45))), e.y, smoothstep(0.5, 1.0, d)); }
  }
  float lane = floor(g.x / 0.07), lh = glH(vec2(lane, 3.7));
  if (lh < 0.45 * rain) {
    float k = floor(3.0 + 10.0 * glH(vec2(lane, 9.1))), run = 0.9;
    float s = fract(t * k / 600.0 + glH(vec2(lane, 5.3))) * run, y = mod(g.y, run), dy = y - s;
    float x = (fract(g.x / 0.07) - 0.5) * 0.07;
    vec2 e = vec2(x, dy * 0.7) / 0.011;
    float d = length(e);
    if (d < 1.0 && m < 1.0) { m = 1.0; dr = vec3(smoothstep(0.5, 0.0, length(e - vec2(-0.35, -0.45))), e.y, smoothstep(0.5, 1.0, d)); }
    else if (m < 0.5 && dy < 0.0 && dy > -0.14 && abs(x) < 0.0035) { m = 1.0; dr = vec3(0.0, -0.3, 0.45); }
  }
  return m;
}
float baseIz(ivec2 p) {
  return vNear > 0.5 ? 0.0 : zDecode(texelFetch(uBaseZ, p, 0)); // (a cockpit is in front of what is drawn: it is the eye's own, nothing to be behind)
}
vec4 encode(float z) { return zEncode(z); }
// a texel, by its whole-number place in the texture (wrapped or held at the edge as the texture says); the feed's tile shows the feed's picture where its texel is the key (feed-tiles.js)
vec4 texel(int e, ivec2 t) {
  vec4 r = texelFetch(uRects, ivec2(e * 2, 0), 0), x = texelFetch(uRects, ivec2(e * 2 + 1, 0), 0);
  ivec2 size = ivec2(r.zw);
  if (x.x > 0.5) { t = ivec2(((t.x % size.x) + size.x) % size.x, ((t.y % size.y) + size.y) % size.y); }
  else { t = clamp(t, ivec2(0), size - 1); }
  if (x.z > 0.5) return feedTexel(texelFetch(uPal, ivec2(int(texelFetch(uIdx, ivec2(r.xy) + t, 0).r), int(x.z) - 1), 0), x, t, size); // (indexed: its palette's color, the same bytes as its words would be)
  return feedTexel(texelFetch(uAtlas, ivec2(r.xy) + t, 0), x, t, size);
}

in float vClipD;
void main() {
  if (vClipD < 0.0) discard; // (under the water, in the water's reflected view: clip-plane.js)
  float iz = gl_FragCoord.w;
  if (iz <= baseIz(ivec2(gl_FragCoord.xy))) discard;
  float glW = 0.0; vec3 glD = vec3(0.0);
  if (vGl.z > 0.5) glW = glassWater(vGl.xy, glD); // (only where the glass has the weather's water: uGlass all 0 in clear dry weather, and then vGl is 0)
  if (vDith > 1.5) { if (glW < 0.5) discard; } // (a pane drawn for its water alone: the Beetle's glass with the eye in the cab)
  else if (vDith != 0.0 && glW < 0.5) { float b = bayer4(gl_FragCoord.xy); if (vDith > 0.0 ? b >= vDith : b < -vDith) discard; }
  vec3 c;
  vec3 ps = uPsOn > 0.5 ? (vSm.y > 0.5 ? vPsS : vPsF) : vec3(1.0); // (planetshine's factor: 1, exactly, with none)
  // (a hull in a giant's air: the lamp's number for this pixel, from the air at the point it is)
  bool airA = vAir.x > 0.5;
  float lamA = 1.0;
  if (airA) { int bits = int(vAir.x + 0.5); lamA = airLam(gl_FragCoord.xy, iz, normalize(vAirN), vAirL, vAir.w, vAir.z, (bits & 2) != 0, (bits & 4) != 0) * vAir.y; }
  if (vTex.x >= 0.0) {
    int e = int(vTex.x + 0.5);
    vec4 tx;
    vec2 uvT = vUV + vOrg; // (the polygon's texel origin added back: its own texels were interpolated small, so a coarse interpolator can't shift them)
    if (vTex.w > 1.5) {
      // a texture with its smaller copies (the Blender-built hulls): the level by how many texels a pixel covers, so the detail fades by texel size and does not alias
      float rho = max(length(dFdx(vUV)), length(dFdy(vUV)));
      float lv = clamp(floor(log2(max(rho, 1e-4)) + 0.35), 0.0, vTex.w - 1.0);
      e += int(lv); uvT = uvT / exp2(lv);
    }
    if (uFilter > 0.5) {
      vec2 f = uvT - 0.5; ivec2 i0 = ivec2(floor(f)); vec2 w = f - floor(f);
      tx = mix(mix(texel(e, i0), texel(e, i0 + ivec2(1, 0)), w.x), mix(texel(e, i0 + ivec2(0, 1)), texel(e, i0 + ivec2(1, 1)), w.x), w.y);
    } else tx = texel(e, ivec2(uvT)); // (the whole part toward zero, as the raster's | 0)
    if (floor(tx.a * 255.0 + 0.5) < 128.0) discard;
    float sh = floor((airA ? lamA : vSm.y > 0.5 ? vSm.x : vTex.y) * 256.0 + 0.5);
    // the detail layer (drum3): a station's plating, close enough that a texel covers a few pixels, gets a half-texel grain (a tone a cell, a darker seam on some), fading out
    // as the texel shrinks toward a pixel, by the same footprint that picks the mip: the finer than the atlas's meter is a fade and no cutoff
    float grain = 1.0;
    if (vTex.w < -0.5) {
      float rho2 = max(length(dFdx(vUV)), length(dFdy(vUV)));
      float amt = clamp((1.0 / max(rho2, 1e-4) - 1.5) * 0.5, 0.0, 1.0);
      if (amt > 0.0) {
        vec2 g0 = (vUV + vOrg) * exp2(vTex.z), g = g0 * 2.0, ig = floor(g), fg = g - ig, g4 = g0 * 4.0, ig4 = floor(g4);
        float hh = fract(sin(dot(ig, vec2(12.9898, 78.233))) * 43758.5453), h4 = fract(sin(dot(ig4, vec2(39.3468, 11.135))) * 24634.6345);
        float seam = step(min(min(fg.x, 1.0 - fg.x), min(fg.y, 1.0 - fg.y)), 0.07);
        // two grains: the half texel (a tone a cell, a darker seam on some) and, where a texel covers six pixels or more, the quarter texel's finer tone
        grain = 1.0 + amt * ((hh - 0.5) * 0.14 - seam * 0.10 * step(0.55, hh)) + clamp((1.0 / max(rho2, 1e-4) - 5.0) * 0.25, 0.0, 1.0) * (h4 - 0.5) * 0.10;
      }
    }
    c = min(vec3(255.0), floor(floor(tx.rgb * 255.0 + 0.5) * (sh * grain) / 256.0 * ps));
  } else c = floor(clamp((airA ? vCol.rgb * lamA : vSm.y > 0.5 ? vCol.rgb * vSm.x : vCol.rgb) * ps * vBk.a + vBk.rgb, 0.0, 255.0));
  { // (the sky light's reflection, added as linear light; none: the color exactly as it was)
    vec3 sk = vSm.y > 0.5 ? vSkyS : vSky;
    if (sk.r + sk.g + sk.b > 1e-6) c = floor(clamp(pow(pow(c / 255.0, vec3(2.2)) + sk, vec3(1.0 / 2.2)) * 255.0, 0.0, 255.0));
  }
  if (glW > 0.0) { // (a drop: the view behind it turned over and drawn small, the sky in its lower half and the ground in its upper, a darker rim, its glint up toward the light)
    vec3 d = mix(mix(vec3(96.0, 96.0, 94.0), vec3(150.0, 156.0, 166.0), smoothstep(-0.8, 0.6, glD.y)), c, 0.3) * (1.0 - 0.25 * glD.z) + vec3(56.0, 58.0, 62.0) * glD.x;
    c = floor(clamp(mix(c, d, min(glW, 1.0)), 0.0, 255.0));
  }
  if (vCol.w > 0.5) { // (a light source on the float frame: brighter than paint where it is lit; a lamp switched off or dim stays as it was)
    float k = vCol.w < 1.5 ? uEm.x : vCol.w < 2.5 ? uEm.y : vCol.w < 3.5 ? uEm.z : uEm.w;
    c *= mix(1.0, k, abs(vCol.w - 3.0) < 0.5 ? 1.0 : smoothstep(215.0, 250.0, max(c.r, max(c.g, c.b))));
  }
  if (vGc.r + vGc.g + vGc.b > 0.5) c += vGc * uEm.x; // (the gravity drive's light: a light source, brightened on the float frame as a lamp is)
  oC = vec4(c / 255.0, vFade > 0.0 ? vFade : 1.0); // (a faded creature is blended by the share in the alpha, with the depth left alone: its own draw)
  if (vDith > 1.5) iz *= 0.97; // (the water on the cab's pane stands just beyond it: the readouts on the glass stay in front of it)
  oZ = encode(vNear > 0.5 ? iz + 1000.0 : iz); // (the cockpit's depth is nearer than anything: the haze, the air and the depth of field leave it alone)
  gl_FragDepth = iz / (1.0 + iz);
  if (vNear > 0.5) gl_FragDepth = 0.999 + 0.001 * gl_FragDepth; // (the cockpit's own depth range: above every model of the world)
}
`;
