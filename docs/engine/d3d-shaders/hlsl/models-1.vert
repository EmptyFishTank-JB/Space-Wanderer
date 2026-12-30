#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
#define KIND_EXT 0
#define KIND_INT 1
#define KIND_LAMP 2
#define KIND_GLASS 3
#define KIND_SHIELD 4
#define KIND_WINDOW 5
#define KIND_NOZZLE 6
#define KIND_OTHER 7
#define TAG_NAV 1
#define TAG_BEACON 2
#define TAG_THRUST 3
#define TAG_GLOW 4
#define TAG_SPARKLE 5
#define TAG_PADRING 6
#define TAG_PADLIGHT 7
#define TAG_ROVERHEADLIGHT 8
#define TAG_SLOTL 9
#define TAG_SLOTR 10
#define TAG_CHASE 11
#define TAG_APPROACH 12
#define TAG_SCREEN 13
#define TAG_BTSW 14
#define MODE_MODEL 0
#define MODE_SHIP 1
#define MODE_STATION 2
#define MODE_ROCK 3
#define MODE_HERD 4
#define F_CULL 1
#define F_HASN 2
#define F_GEAR 4
#define F_FINE 8
#define F_FAR 16
#define F_INNER 32
#define F_BOTH 64
#define F_EXTRA 128
#define F_SPIN 256
#define F_EXTTEX 512
#define F_WHEEL 1024
#define F_TWO 2048
#define F_SKIN 4096
#define F_SMOOTH 8192
#define F_XF 16384
#define F_GLB 32768
#define PT 11
#define IT 12
#define ROW 1024
#define SKT 64
#define SK_CHAN 48
#define SK_GLOW 63
#define NEAR 0.05
#define L_SUN_DARK 0.15
#define L_DARK_HULL 0.4
#define L_CLOSE 450.0
#define L_GLASS_BASE 0.5
#define L_GLASS_SUN 0.5
#define L_ST_FRONT 0.34
#define L_ST_SIDE 0.14
#define L_ST_FLOOD 0.8
#define L_ST_GLASS 0.6
#define L_HG_WALL 0.82
#define L_HG_FLOOR 1.05
#define L_HG_NX 0.7
#define L_ROCK_AMB 0.07
#define L_ROCK_LIT 0.95
#define L_TEX_MAX 2.0
#define L_NOZZLE_COLD 0.4
#define L_NOZZLE_ON 0.05
#define ST_HALF_L 900.0
#define BK_AO 0.9
#define BK_BOUNCE 1.1
#define BK_SKY 0.34
#define BK_NIGHT 0.8
#define BK_CAB 32.0
#define BK_AMBER 1.0
#define C_WINDOW vec3(255.0, 210.0, 150.0)
#define C_NOZZLE_HOT vec3(170.0, 200.0, 255.0)
#define C_GLASS_DARK vec3(40.0, 70.0, 90.0)
#define C_GLASS_LIT vec3(160.0, 200.0, 230.0)
#define C_PAD_ON vec3(90.0, 210.0, 255.0)
#define C_PAD_OFF vec3(50.0, 130.0, 170.0)
#define C_PAD_LIGHT vec3(120.0, 230.0, 255.0)
#define C_PAD_DIM vec3(30.0, 70.0, 90.0)
#define C_DERELICT_BEACON vec3(150.0, 30.0, 20.0)
#define C_DERELICT_DEAD vec3(14.0, 14.0, 16.0)

float lsSmooth(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float lsSoftOn(float s, float lo, float hi) { return lsSmooth(lo, hi, s); }
float lsCone(float cs, float co, float ci) { return cs <= co ? 0.0 : cs >= ci ? 1.0 : lsSmooth(co, ci, cs); }
float lsRange(float d, float range, float core) {
  float x = d / range;
  if (x >= 1.0) return 0.0;
  float w = 1.0 - x * x, q = x / core;
  return (w * w) / (1.0 + q * q);
}
float lsSunSoft(float lam) {
  float x = lam * 1.05 + 0.04, T = 0.3;
  if (x <= 0.0) return 0.0;
  if (x >= 1.0) return 1.0;
  if (x < T) { float s = x / T; return T * s * s * (2.0 - s); }
  if (x > 1.0 - T) { float s = (1.0 - x) / T; return 1.0 - T * s * s * (2.0 - s); }
  return x;
}


#define GS_K 0.42
#define GS_POWER 48.0
#define GS_TINT vec3(255.0, 248.0, 232.0)
#define GS_RIM 0.1
#define GS_RIM_POWER 3.0
#define GS_RIM_TINT vec3(150.0, 195.0, 235.0)
vec3 lsGlassGloss(vec3 n, vec3 L, vec3 V, float sun, float env) {
  vec3 h = L + V;
  float hl = length(h), g = 0.0;
  if (hl >= 1e-6) {
    float nh = dot(n, h) / hl;
    if (nh > 0.0) g = GS_K * sun * lsSunSoft(dot(n, L)) * pow(min(1.0, nh), GS_POWER);
  }
  float r = GS_RIM * env * pow(1.0 - clamp(dot(n, V), 0.0, 1.0), GS_RIM_POWER);
  return GS_TINT * g + GS_RIM_TINT * r;
}


float psWrap(float x, float s2) {
  s2 = clamp(s2, 1e-6, 0.9999);
  if (x * x > s2) return max(x, 0.0);
  float st = sqrt(max(1e-9, 1.0 - x * x)), cx = sqrt(1.0 / s2 - 1.0), y = clamp(-cx * (x / st), -1.0, 1.0);
  float sty = st * sqrt(1.0 - y * y), e = (x * acos(y) - cx * sty) * s2 + atan(sty / cx);
  return max(0.0, e / (3.141592653589793 * s2));
}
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
out vec3 vGl;              // glass (the weather's drops on it, unified terrain stage 4): its point in meters across and down the way the water runs on it, and 1; 0 on every other face
uniform vec4 uGlass;       // the rain on the glass (0..1), the glass's wet (0..1), the clock (s, 0..600), the air's push up the glass (0..1: the speed's share)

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

  if (mode == MODE_ROCK) {
    psLam = L_ROCK_AMB + L_ROCK_LIT * max(0.0, dot(n, L)) * sun; psN = n; psK = L_ROCK_LIT; // (sun: a world's shadow, 1 out of it)
    col = tint * psLam;
  } else if (mode == MODE_HERD) {
    col = tint * (c / 255.0) * (0.12 + 0.95 * abs(dot(n, L))); // (a beast's face: the hide's color, its own share of it, either face lit by |n . L|)
  } else if (mode == MODE_SHIP) {
    float lam = max(0.0, dot(n, L)) * sun * (1.0 - amb) + amb + (top != 0.0 ? top * max(0.0, dot(n, U)) : 0.0);
    if (kind != KIND_WINDOW && kind != KIND_GLASS && !(kind == KIND_NOZZLE && thrust > L_NOZZLE_ON)) { psN = n; psLam = lam; psK = (1.0 - amb) * sunP; }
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
      if (!inside) { psN = hasN ? n : vec3(1.0, 0.0, 0.0); psLam = k; psK = L_ST_FLOOD; }
      col = c * k;
    } else if (kind == KIND_GLASS) {
      col = c * L_ST_GLASS;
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
      if (tag != TAG_SCREEN) { psN = lnS; psTwo = !hasN; psLam = k / max(sh, 1e-4); psK = (1.0 - amb) * sunP; }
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
      else { psLam = amb + (1.0 - amb) * max(0.0, dot(nn, L)) * sun + (top != 0.0 ? top * max(0.0, dot(nn, U)) : 0.0); col = c * psLam; airLit = true; airNrm = nn; airK = dark ? L_DARK_HULL : 1.0; psN = nn; psK = (1.0 - amb) * sunP; }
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
  vCol = vec4(airLit && airB != 0 ? c : col, 0.0);
  vTex = vec4(tex, shade, lvl, mipN);
  vSm = smoothF && has(fl, F_EXTTEX) ? vec2(smK, 1.0) : vec2(0.0);
  vDith = i9.w;
  // (what kind of light source, for the float frame: the fragment shader's uEm. A station's own lamps (4: uEm.w, emissive.js station) are brightened less than a ship's: whole arrays of hall strips veiled the hall at the lamps' 1.4)
  vCol.w = kind == KIND_LAMP ? (tag == TAG_BEACON || tag == TAG_NAV ? 2.0 : mode == MODE_STATION ? 4.0 : 1.0) : tag == TAG_SCREEN ? 3.0 : 0.0;
  vAir = airLit && airB != 0 ? vec4(float(airB + (airTwo ? 4 : 0)), airK, amb0, sun0) : vec4(0.0);
  // planetshine (planetshine.js): each light a sphere light on the face (psWrap, by its angular radius), added to the light the face has as linear light (the face's light read as a gamma value), as a factor on its lit color
  vec3 psR = vec3(1.0);
  if (psK > 0.0 && !(airLit && airB != 0) && (uPs[1].w > 0.5 || uPs[3].w > 0.5)) {
    vec3 add = vec3(0.0), pn = normalize(psN);
    for (int k = 0; k < 2; k++) {
      vec4 a = uPs[k * 2], b = uPs[k * 2 + 1];
      if (b.w < 0.5) continue;
      float x = dot(pn, a.x * rowR + a.y * rowU + a.z * rowF);
      add += b.rgb * psWrap(psTwo ? abs(x) : x, a.w);
    }
    float l = max(psLam, 0.02);
    psR = min(vec3(8.0), pow(vec3(pow(l, 2.2)) + add * psK, vec3(1.0 / 2.2)) / l);
  }
  vPsF = psR; vPsS = psR;
  vAirN = vec3(dot(rowR, airNrm), dot(rowU, airNrm), dot(rowF, airNrm));
  vAirL = vec3(dot(rowR, L), dot(rowU, L), dot(rowF, L));
  vUV = uv; vOrg = uvOrg; vFade = fade; vNear = (airBits & 8) != 0 ? 1.0 : 0.0;
  if (!vis) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  // the eye's view of the point: its frame's rows, the raster's own projection (x right, y up, z ahead)
  vec3 d = pos * sc - q;
  vec3 v = vec3(dot(rowR, d), dot(rowU, d), dot(rowF, d));
  // clip space: w is the depth, so 1/w across the triangle is the raster's 1/z; y flips (the raster's rows run down, the card's row j is the raster's row j); z so that the near plane is at NEAR
  gl_Position = vec4(v.x * 2.0 * uView.z / uView.x, -v.y * 2.0 * uView.z / uView.y, v.z - 2.0 * NEAR, v.z);
}
