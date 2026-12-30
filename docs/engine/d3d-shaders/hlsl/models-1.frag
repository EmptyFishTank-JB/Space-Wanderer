#version 300 es
uniform highp int uNoUnroll;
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
uniform float uPsOn;        // 1: planetshine this frame (the VS's uPs has a light)
in vec2 vUV;
in vec3 vGl;
uniform vec4 uGlass;        // (the VS's: the rain on the glass, its wet, the clock, the air's push)
layout(location = 0) out vec4 oC;
layout(location = 1) out vec4 oZ;
uniform sampler2D uBaseZ;   // the picture's depth as it is before this pass (the shared frame's: frame.js)
float zDecode(vec4 t) { return t.r; }
vec4 zEncode(float z) { return vec4(z, 0.0, 0.0, 1.0); }
uniform sampler2D uAtlas;   // every texture's texels, side by side
uniform sampler2D uRects;   // each texture's rectangle in it: x, y, w, h; then wrap
uniform sampler2D uFeed;    // the feed's picture (card-feed.js: the Beetle's aft camera), where its tile's texel is the key (feed-tiles.js)
uniform ivec2 uFeedP;       // its size; 0 0: no feed this frame
vec4 feedTexel(vec4 c, vec4 x, ivec2 t, ivec2 size) {
  if (x.y < 0.5 || uFeedP.x <= 0 || abs(c.a * 255.0 - 1.0) >= 0.5) return c;
  ivec2 s = min(uFeedP - 1, (t * uFeedP) / size);
  return vec4(texelFetch(uFeed, s, 0).rgb, 1.0);
}
uniform float uFilter;      // 0: nearest (the look); 1: bilinear
uniform vec4 uEm;           // the float frame's light sources as factors on the gamma value: a lit lamp, a beacon, a screen, a station's lamp (emissive.js; all 1 on a byte frame)
// the air's light on a hull, per pixel (GPU stage 5f: the same point of the air as the march takes, gpu-air-glsl.js)
#define U_TAB uU[0]
#define U_DECK uU[1]
#define U_LOW uU[2]
#define U_HZT uU[3]
#define U_HZM uU[4]
#define U_NZ uU[5]
#define U_FT uU[6]
#define U_DR uU[7]
#define U_DR2 uU[8]
#define U_OA uU[9]
#define U_OB uU[10]
#define U_EYE uU[11]
#define U_LB uU[12]
#define U_CH uU[13]
#define U_CT uU[14]
#define U_CE uU[15]
#define U_CG uU[16]
#define U_CA uU[17]
#define U_CS uU[18]
#define U_GRID uU[19]
#define U_GRID2 uU[20]
#define U_GRID3 uU[21]
#define U_CAMF uU[22]
#define U_CAMR uU[23]
#define U_CAMU uU[24]
#define U_RT uU[25]
#define U_SPH uU[26]
#define U_FADE uU[27]
#define U_AUR0 uU[28]
#define U_AUR1 uU[29]
#define U_AUR2 uU[30]
#define U_AUR3 uU[31]
#define U_AP0 uU[32]
#define U_AP1 uU[33]
#define U_AP2 uU[34]
#define U_RNG uU[35]
#define U_AP3 uU[36]
#define U_AP4 uU[37]
uniform vec4 uU[38];


#ifndef AIR_NT8
uniform highp sampler3D uNT; // the noise's table (R8, 32 x 32 x 32, filtered linearly, repeating)
#else
uniform sampler2D uNT2;      // (AIR_NT8: the table as stage 5 read it, R8 1024 x 32, eight fetches a point: for before and after on a card)
#endif
uniform sampler2D uTab;     // the layers by height (n x 3 RGBA32F)
uniform sampler2D uColD;    // the main deck's column table (dn x 21 R32F)
#define DH 0.2
float clamp01(float x) { return clamp(x, 0.0, 1.0); }
float sm3(float a, float b, float x) { float t = clamp01((x - a) / (b - a)); return t * t * (3.0 - 2.0 * t); }

// ───────── the noise ─────────
// 3D value noise, smooth between the table's cells, tiling every 32 (haze.js nzS): the eight corners' trilinear blend at the smoothed fraction is the card's own linear filter, one
// fetch where the processor's way is eight (the cell's index wrapped here, so the coordinate stays small and exact far from the middle; the filter's repeat wraps cell 31 into 0)
#ifndef AIR_NT8
float nz(vec3 p) {
  vec3 fl = floor(p), f = p - fl;
  f = f * f * (3.0 - 2.0 * f);
  vec3 i = vec3(ivec3(fl) & 31);
  return textureLod(uNT, (i + f + 0.5) * (1.0 / 32.0), 0.0).r * (255.0 / 256.0);
}
#else
float nt(int x, int y, int z) { return texelFetch(uNT2, ivec2(x + (y << 5), z), 0).r; }
float nz(vec3 p) {
  vec3 fl = floor(p), f = p - fl;
  f = f * f * (3.0 - 2.0 * f);
  ivec3 i = ivec3(fl);
  int x0 = i.x & 31, x1 = (i.x + 1) & 31, y0 = i.y & 31, y1 = (i.y + 1) & 31, z0 = i.z & 31, z1 = (i.z + 1) & 31;
  float a = nt(x0, y0, z0), b = nt(x1, y0, z0), c = nt(x0, y1, z0), d = nt(x1, y1, z0);
  float e = nt(x0, y0, z1), g = nt(x1, y0, z1), h = nt(x0, y1, z1), k = nt(x1, y1, z1);
  float ab = mix(a, b, f.x), cd = mix(c, d, f.x), ef = mix(e, g, f.x), gh = mix(h, k, f.x);
  return mix(mix(ab, cd, f.y), mix(ef, gh, f.y), f.z) * (255.0 / 256.0);
}
#endif

// ───────── the tables by height ─────────
vec4 tabAt(int row, int i) { return texelFetch(uTab, ivec2(i, row), 0); }
vec4 shape(float h) { // row 0 (deck, low, haze, trough) at a height, between its two nearest rows
  float f = clamp((h - U_TAB.x) / DH, 0.0, U_TAB.y - 1.001);
  int i = int(f);
  return mix(tabAt(0, i), tabAt(0, i + 1), f - float(i));
}
float colD(int c, int x) { return texelFetch(uColD, ivec2(x, c), 0).r; }

float ringTauAt(float rr) {
  float n = U_TAB.y, f = (rr - U_RNG.x) / (U_RNG.y - U_RNG.x) * n - 0.5;
  if (f <= -0.5 || f >= n - 0.5) return 0.0;
  int i = clamp(int(floor(f)), 0, int(n) - 2);
  float w = clamp(f - float(i), 0.0, 1.0);
  return mix(texelFetch(uTab, ivec2(i, 3), 0).x, texelFetch(uTab, ivec2(i + 1, 3), 0).x, w);
}
float ringSun(vec3 p) {
  vec3 L = U_LB.xyz;
  if (U_RNG.w < 0.5 || abs(L.z) < 1e-6) return 1.0;
  float s = -p.z / L.z;
  if (s <= 0.0) return 1.0;
  float rr = length(p.xy + L.xy * s);
  if (rr <= U_RNG.x || rr >= U_RNG.y) return 1.0;
  return 1.0 - 0.85 * (1.0 - exp(-ringTauAt(rr) / max(abs(L.z), 0.04)));
}
// (the re-tune, giant-scale.js ringLightAt: the shadow taken over a spread of radii, the wider of the star's disc with the cloud's sideways reach (dA) and the sky's reach (dS), and
// filled by the ring's own diffuse light; U_AP4: the cloud's reach and the sky's, km, the star's angular radius) -> (the star's beam, the diffuse light)
float ringShR(float rr, float mu) { return rr <= U_RNG.x || rr >= U_RNG.y ? 1.0 : 1.0 - 0.85 * (1.0 - exp(-ringTauAt(rr) / max(mu, 0.04))); }
vec2 ringLight(vec3 p) {
  vec3 L = U_LB.xyz;
  if (U_RNG.w < 0.5 || abs(L.z) < 1e-6) return vec2(1.0);
  float s = -p.z / L.z;
  if (s <= 0.0) return vec2(1.0);
  vec2 c = p.xy + L.xy * s;
  float rr = length(c), mu = abs(L.z);
  vec2 u = c / rr;
  vec3 v = vec3(u, -dot(u, L.xy) / L.z), up = normalize(p);
  float grad = length(v - up * dot(v, up)), dA = length(vec2(s * U_AP4.z / max(mu, 0.04), U_AP4.x * grad)), dS = U_AP4.y * grad;
  if (rr + max(dA, dS) <= U_RNG.x || rr - max(dA, dS) >= U_RNG.y) return vec2(1.0);
  float tau0 = rr > U_RNG.x && rr < U_RNG.y ? ringTauAt(rr) : 0.0, f0 = 1.0 - 0.85 * (1.0 - exp(-tau0 / max(mu, 0.04)));
  float D = max(dA, dS), fm = ringShR(rr - D, mu), fp = ringShR(rr + D, mu), near = 0.25 * (fm + 2.0 * f0 + fp), lit = 0.5 * near + (fm + f0 + fp) / 6.0; // (three looks, the wider spread)
  float fill = 0.175 * (1.0 - exp(-tau0 / max(mu, 0.04))) / (1.0 + 0.75 * tau0);
  return vec2(near, lit + (1.0 - lit) * fill);
}


// ───────── a ray's settings (haze.js setRay) ─────────
vec4 Q[6];
float qv(int n) { return Q[n >> 2][n & 3]; }
float rCover, rCoverL, rLift, rTowerH, rStormC, rDeckK, rAnvil, rSunK, rInvMu, rHturb, rAmbK, rPhase, rGlow;
vec3 rW, rWd, rD, rL, rP, rTint, rU, rH, rGas;
// the decks' colors (0..1) from the face's color there (0..255): the deck's the painting's, the lower deck's darker and nearer the trough's, the murk's dim, the light under it
void colorsOf(vec3 p) {
  vec3 tr = U_CT.xyz;
  rD = p / 255.0;
  rL = ((p * 0.65 + tr * 0.35) * vec3(0.85, 0.8, 0.8)) / 255.0;
  rP = ((tr * 0.6 + p * 0.4) * 0.8) / 255.0;
  rTint = p / max(max(p.r, max(p.g, p.b)), 1.0);
}
void setRay(float cosT) {
  float up = qv(21), own = 1.0 - up;
  rCover = qv(0); rCoverL = 0.5 + 0.15 * qv(14) + 0.2 * qv(3); rLift = qv(1); rTowerH = qv(2) > 0.05 ? qv(2) : 0.0; rStormC = qv(3);
  rDeckK = 0.7 + 0.8 * qv(0);
  rAnvil = U_DECK.x + U_DECK.y * 0.9 + qv(1) + qv(2) * 0.85;
  rSunK = qv(4); rInvMu = qv(5); rHturb = qv(6);
  rAmbK = 0.06 + 0.94 * (qv(4) + (qv(22) - qv(4)) * up);
  rW = vec3(qv(7), qv(8), qv(9));
  float wl = length(rW); if (wl == 0.0) wl = 1.0;
  rWd = rW / wl;
  colorsOf(vec3(qv(10), qv(11), qv(12)));
  rGlow = qv(13);
  rU = vec3(qv(18), qv(19), qv(20)) * up;
  rH = U_CH.xyz * own; rGas = U_CS.xyz * own;
  float c = max(cosT, 0.0), c2 = c * c, c4 = c2 * c2, c8 = c4 * c4, c16 = c8 * c8;
  rPhase = 0.78 + 0.35 * cosT * cosT + 1.4 * c8 + 4.0 * c16 * c16 * c16 * c16 * c16;
}

// ───────── the finer noise (haze.js finer) ─────────
void finer(vec3 q, float turb, float lay, float wf, out float mv, out float fv, out float rv) {
  float im = U_NZ.y;
  vec3 m = vec3(0.36 * q.x + 0.48 * q.y - 0.8 * q.z, -0.8 * q.x + 0.6 * q.y, 0.48 * q.x + 0.64 * q.y + 0.6 * q.z) * im;
  float r = 0.0;
  if (turb > 0.04) {
    float w1 = nz(vec3(m.x * 0.45 + U_DR.w, m.y * 0.45 - U_DR.w * 0.6, m.z * 0.45 + 31.7)) - 0.5, amp = turb * 3.2;
    m.x += amp * w1; m.y -= amp * w1 * 0.7; m.z += amp * w1 * w1 * 1.4;
    if (lay > 0.05) r = U_FT.y * lay * turb * (w1 < 0.0 ? -2.0 * w1 : 2.0 * w1) * sin(dot(q, rWd) * U_FT.z + 7.0 * w1);
  }
  mv = nz(vec3(m.x, m.y, m.z + U_DR2.x));
  rv = r; fv = 0.5;
  if (wf > 0.01) fv = nz(vec3(m.x * 3.7 + 11.1, m.y * 3.7, m.z * 3.7 - 5.3 + U_DR2.x * 2.2));
}

// ───────── one point of the air (haze.js sampleAt) ─────────
float gSig, gClear, gA, gCol, gVeil = 1e9; // (gVeil: km from the high veil's middle)
float gFarK = 0.0; // (card: how far into the haze the point is, giant-scale.js AP.farKm: its fine detail fading into soft bands)
vec3 gS;
bool gPoss;
// (card only, stages 2 to 5: U_FADE.y. Light with depth everywhere the air is sampled; the march alone adds shadows from the cloud toward the star and the glow of lightning inside it)
#define RICH (U_FADE.y > 0.5)
#ifdef GIANT_MARCH
uniform vec4 uFl[24]; // the lights in the cloud: [center (body-fixed km), reach (km)], [strength]
uniform int uFlN;
// ── the one cloud field (stage 4): the giant's own face, mapped under you (gpu-cloudmap.js), read wherever the decks are sampled ──
uniform sampler2DArray uMap;  // its color before it is lit, and the cloud tops' height (in k)
uniform vec4 uMA[3], uME[3], uMN[3]; // each square's [middle's direction, half km], [east, R], [north, km a texel]
uniform float uMapOn;
// the field at a point, fp km the footprint it is looked at with: the finest square that has it (and that the footprint can hold), blended into the coarser at its edge
vec4 mapAt(vec3 p, float fp, out float w) {
  vec3 n = normalize(p);
  vec4 v = vec4(0.0);
  w = 0.0;
  if (uMapOn < 0.5) return v;
  for (int l = 2; l >= 0; l--) {
    vec4 a = uMA[l];
    if (dot(n, a.xyz) < 0.6) continue;
    vec2 d = vec2(dot(n, uME[l].xyz), dot(n, uMN[l].xyz)) * uME[l].w;
    float m = max(abs(d.x), abs(d.y)) / a.w;
    if (m >= 1.0) continue;
    float k = 1.0 - sm3(0.8, 1.0, m);
    if (l < 2) k *= 1.0 - clamp01((fp / uMN[l].w - 2.0) / 2.0);
    if (k <= 0.0) continue;
    vec4 s = textureLod(uMap, vec3(d / a.w * 0.5 + 0.5, float(l)), 0.0);
    v = w > 0.0 ? mix(v, s, k) : s;
    w = max(w, k);
  }
  return v;
}
float mapCover(float h) { return clamp(0.6 + 0.038 * h, 0.2, 1.08); }
float mapLift(float h) { return h * 0.65 * U_HZT.z; }
// the point's own settings from the field (the grid's where the map does not reach)
void cloudHere(vec3 p, float fp) {
  float w;
  vec4 m = mapAt(p, fp, w);
  float cv = mapCover(m.a);
  rCover = mix(qv(0), cv, w); rCoverL = mix(0.5 + 0.15 * qv(14) + 0.2 * qv(3), 0.45 + 0.45 * cv, w);
  rLift = mix(qv(1), mapLift(m.a), w);
  rTowerH = qv(2) > 0.05 ? qv(2) * (1.0 - w) : 0.0;
  rDeckK = 0.7 + 0.8 * rCover;
  colorsOf(mix(vec3(qv(10), qv(11), qv(12)), m.rgb * 255.0, w));
}
// ── the cloud tops' own shape (stage 3): convective towers in cells a few hundred kilometers across, lumps on them, the bright zones piled higher and the dark belts sunk, so the
// bands read as decks at different heights; less of it the higher the eye (from high up the painted face is what is seen) ──
float reliefAmp() { return (1.0 - 0.6 * sm3(190.0, 550.0, U_HZM.w - U_HZM.z)) * (1.0 - 0.6 * gFarK); }
// p: body-fixed km; lift (km, added to the decks' height) and ext (km, how much farther the main deck's top reaches up)
void relief(vec3 p, float fp, out float lift, out float ext) {
  float k = U_HZT.z, amp = reliefAmp();
  vec3 q = p / k;
  float n1 = nz(vec3(q.x, q.y * 0.8 + q.z * 0.6, q.z * 0.8 - q.y * 0.6) / 230.0 + vec3(3.1, 7.7, 1.9));
  float n2 = nz(vec3(q.z, q.x * 0.6 - q.y * 0.8, q.x * 0.8 + q.y * 0.6) / 82.0 + vec3(11.3, 0.4, 5.5));
  // (each scale only as near as it is a few pixels across: farther, its mean, so the tops never speckle)
  float w3 = clamp01((24.0 * k / fp - 3.0) / 5.0), w2 = clamp01((82.0 * k / fp - 3.0) / 5.0);
  float n3 = w3 > 0.0 ? mix(0.5, nz(vec3(q.y, q.z, q.x) / 27.0 + vec3(2.2, 9.9, 4.4)), w3) : 0.5;
  n2 = mix(0.5, n2, w2);
  float conv = min(1.15, 0.55 + 0.55 * sm3(0.5, 0.88, rCover) + rStormC);
  float cell = sm3(0.5, 0.74, n1 * 0.55 + n2 * 0.45);
  ext = max(0.0, cell * conv * (6.0 + 11.0 * sm3(0.35, 0.75, n3)) + (n3 - 0.5) * 3.0) * k * amp;
  // (the bands' own heights are the field's where it is mapped: stage 4)
  lift = ((uMapOn > 0.5 ? (n2 - 0.5) * 4.0 + (n1 - 0.5) * 3.0 : (rCover - 0.62) * 13.0 + (n2 - 0.5) * 5.0 + (n1 - 0.5) * 4.0)) * k * amp;
}
// (the pixel's footprint at the point being sampled, km)
float gFp = 1.0;
// a cheap look at the main deck alone at a point: its shape by the coarse noise, its cover (per km)
float cheapDeck(vec3 p) {
  float k = U_HZT.z, h = length(p) - U_HZM.z, carry = exp(-((h - 5.0) * (h - 5.0)) / 1600.0);
  vec3 xa = p - rW * (U_DR.x * carry) + U_OA.xyz;
  float nl = nz(vec3(0.8 * xa.x + 0.36 * xa.y - 0.48 * xa.z, -0.6 * xa.x + 0.48 * xa.y - 0.64 * xa.z, 0.8 * xa.y + 0.6 * xa.z) * U_NZ.x + vec3(0.0, 0.0, 17.3));
  nl = 0.5 + (nl - 0.5) * clamp01((U_NZ.z / gFp - 2.0) / 3.0); // (as fine only as the point it is for)
  float lift, ext;
  relief(p, gFp, lift, ext);
  float w;
  vec4 m = mapAt(p, gFp, w);
  float sh0 = mix(rLift, mapLift(m.a), w) + lift + (nl - 0.5) * 7.0 * k, xd = h - U_DECK.x - sh0, ud = xd / (xd > 0.0 ? U_DECK.y + ext : U_DECK.z), ud2 = ud * ud;
  return U_DECK.w * clamp01((exp(-ud2 * ud2) * (mix(rCover, mapCover(m.a), w) + (nl - 0.5) * 1.4) - 0.22) / 0.38);
}
// how much of the star's light reaches a point past the cloud on the way to it (two looks: a kilometer and a half off, and six)
float sunPast(vec3 p) {
  float k = U_HZT.z;
  float tau = cheapDeck(p + U_LB.xyz * (1.6 * k)) * (2.2 * k) + cheapDeck(p + U_LB.xyz * (7.0 * k)) * (5.0 * k) + cheapDeck(p + U_LB.xyz * (24.0 * k)) * (9.0 * k);
  return exp(-min(tau * 0.16, 2.2));
}
// the light of lightning inside the cloud at a point: (the storm cells' and the flickers', a Gaussian their reach wide; the bolts', diffused through the deck as 1 / r out of a core
// their reach wide, fading over BOLT_GLOW.lengthKm: the lampshade)
vec2 glowAt(vec3 p) {
  vec2 g = vec2(0.0);
  float L = 14.0 * U_HZT.z;
  for (int q = 0; q < (12) + uNoUnroll; q++) {
    if (q >= uFlN) break;
    vec4 a = uFl[2 * q], b = uFl[2 * q + 1];
    vec3 d = p - a.xyz;
    float r2 = dot(d, d), d2 = r2 / (a.w * a.w);
    if (b.y > 0.5) { float Lq = max(L, a.w); if (r2 < 16.0 * Lq * Lq) g.y += b.x * a.w / sqrt(r2 + a.w * a.w) * exp(-sqrt(r2) / Lq); } // (a lampshade spot wider than a deck fades over its own width)
    else if (d2 < 9.0) g.x += b.x * exp(-d2);
  }
  return g;
}
#endif
float gFlashK = 1.0; // (how much of the frame's flash is added at a point, by its distance from the eye: 1 for the march; the models' pass sets 0 and lights by the bolts' own places, AIRLIGHT below)
void sampleAt(vec3 p, float h, float dist) {
  float k = U_HZT.z;
#ifdef GIANT_MARCH
  if (RICH && h < U_DECK.x + 40.0 * k && h > U_LOW.x - 20.0 * k) cloudHere(p, U_FT.x * dist + 1e-3);
#endif
  float fi = clamp((h - U_TAB.x) / DH, 0.0, U_TAB.y - 1.001);
  int i = int(fi);
  float fr = fi - float(i);
  vec4 r1 = mix(tabAt(1, i), tabAt(1, i + 1), fr); // deep, gas, sig, col
  vec4 r2 = mix(tabAt(2, i), tabAt(2, i + 1), fr); // ramp, layer, envW, inCl
  float carry = r2.z, layer = r2.y, inCl = r2.w;
  float turb = min(1.0, 0.8 * layer + rHturb * carry * (0.3 + 0.7 * inCl));
  float wNow = U_DR.z;
  bool two = wNow < 1.0;
  float il = U_NZ.x, a0 = U_DR.x * carry, a1 = U_DR.y * carry;
  // (each scale of the noise only as near as it's a few blocks across: farther, it'd only sparkle; there, its mean)
  float fp = U_FT.x * dist + 1e-3;
  float wl = clamp01((U_NZ.z / fp - 2.0) / 3.0), wm = clamp01((U_NZ.w / fp - 2.0) / 3.0);
  float wf = dist < 9.0 ? clamp01((U_NZ.w / 3.7 / fp - 2.0) / 3.0) * (dist < 5.0 ? 1.0 : (9.0 - dist) / 4.0) : 0.0;
  if (RICH) wf = 0.0; // (card: the finest noise, 700 m across, is left out: no step was short enough for it and it made moire; the wisps are the near detail)
  // (card: far off, into the haze, the decks' detail fades to soft bands at their mean, so the distance reads as distance, not as a rough floor near by)
  gFarK = RICH && U_AP0.w > 0.0 ? sm3(U_AP2.x, U_AP2.y, dist) : 0.0;
  wl *= 1.0 - 0.85 * gFarK; wm *= 1.0 - gFarK;
  vec3 xa = p - rW * a0 + U_OA.xyz, xb = vec3(0.0);
  float nl = nz(vec3(0.8 * xa.x + 0.36 * xa.y - 0.48 * xa.z, -0.6 * xa.x + 0.48 * xa.y - 0.64 * xa.z, 0.8 * xa.y + 0.6 * xa.z) * il + vec3(0.0, 0.0, 17.3));
  if (two) {
    xb = p - rW * a1 + U_OB.xyz;
    nl = nl * wNow + nz(vec3(0.8 * xb.x + 0.36 * xb.y - 0.48 * xb.z, -0.6 * xb.x + 0.48 * xb.y - 0.64 * xb.z, 0.8 * xb.y + 0.6 * xb.z) * il + vec3(0.0, 0.0, 17.3)) * (1.0 - wNow);
  }
  nl = 0.5 + (nl - 0.5) * wl;
  // each deck's top and base, ragged: higher here and lower there, lifted in the bright zones, the storm's towers stretching the deck's top up
  float tw = clamp((nl - 0.55) / 0.3, 0.0, 1.0);
  tw = tw * tw * (3.0 - 2.0 * tw);
  float tower = rTowerH * tw, lifted = 0.0, ext = 0.0;
#ifdef GIANT_MARCH
  if (RICH) { gFp = U_FT.x * dist + 1e-3; relief(p, gFp, lifted, ext); }
#endif
  float up = U_DECK.y + tower + ext;
  float sh0 = rLift + lifted + (nl - 0.5) * 7.0 * k, shL = (nl - 0.5) * 4.0 * k + 0.4 * lifted;
  float dTop = U_DECK.x + sh0 + 2.7 * k + 1.22 * up, dLo = U_DECK.x + sh0 - 2.7 * k - 1.22 * U_DECK.z;
  float lTop = U_LOW.x + shL + 1.8 * k + 1.22 * U_LOW.y, lLo = U_LOW.x + shL - 1.8 * k - 1.22 * U_LOW.z;
  float clr = h > dTop ? (RICH ? max(0.0, h - dTop - 6.0 * k) : h - dTop) : (h < dLo && h > lTop) ? min(dLo - h, h - lTop) : h < lLo ? lLo - h : 0.0;
  // (the high veil: a thin broken sheet well over the main deck, a ceiling to fly under)
  float veilH = 19.0 * k + (nl - 0.5) * 6.0 * k + 0.5 * lifted;
  if (RICH) { clr = min(clr, max(0.0, abs(h - veilH) - 4.5 * k)); gVeil = h - veilH; }
  gClear = clr;
  bool poss = false;
  if (clr <= 0.0) {
    float xd0 = h - U_DECK.x - sh0, xb2 = xd0 > 2.7 * k ? xd0 - 2.7 * k : xd0 < -2.7 * k ? xd0 + 2.7 * k : 0.0, ub = xb2 / (xb2 > 0.0 ? up : U_DECK.z);
    float xl0 = h - U_LOW.x - shL, xc = xl0 > 1.8 * k ? xl0 - 1.8 * k : xl0 < -1.8 * k ? xl0 + 1.8 * k : 0.0, uc = xc / (xc > 0.0 ? U_LOW.y : U_LOW.z);
    poss = exp(-(ub * ub * ub * ub)) * (rCover + 0.975 + (nl - 0.5) * 0.6) > 0.22 || exp(-(uc * uc * uc * uc)) * (rCoverL + 0.9 + (nl - 0.5) * 0.5) > 0.22;
  }
  gPoss = poss;
  // where a deck could be, the finer noise: middling (nm), fine near the eye (nf), pushed about where it's turbulent, rolled into billows along a shear
  float nm = 0.5, nf = 0.5, roll = 0.0;
  if (poss && wm > 0.01) {
    float mv, fv, rv;
    finer(xa, turb, layer, wf, mv, fv, rv);
    nm = mv; nf = fv; roll = rv;
    if (two) {
      float mv2, fv2, rv2;
      finer(xb, turb, layer, wf, mv2, fv2, rv2);
      float a = wNow, b = 1.0 - a;
      nm = nm * a + mv2 * b; nf = nf * a + fv2 * b; roll = roll * a + rv2 * b;
    }
    nm = 0.5 + (nm - 0.5) * wm; roll *= wm;
    if (RICH && dist < 12.0) { float q = 0.3 + 0.7 * sm3(2.0, 12.0, dist); nm = 0.5 + (nm - 0.5) * q; roll *= q; } // (softened close in, where the steps cannot follow it)
  }
  float shD = sh0 + (nm - 0.5) * 2.2 * k + roll;
  float xd = h - U_DECK.x - shD, ud = xd / (xd > 0.0 ? up : U_DECK.z), ud2 = ud * ud, sd = poss ? exp(-(ud2 * ud2)) : 0.0;
  float sl = poss ? shape(h - shL - (0.5 - nm) * 2.0 * k - roll * 0.5).y : 0.0;
  float sH = shape(h - (nl - 0.5) * 6.0 * k).z, sT = shape(h - (nl - 0.5) * 3.0 * k).w;
  float fw = wf;
  float fd = clamp((sd * (rCover + (nm - 0.5) * 1.0 + (nl - 0.5) * 0.6 + (nf - 0.5) * 0.35 * fw) - 0.22) / 0.38, 0.0, 1.0);
  fd = fd * fd * (3.0 - 2.0 * fd);
  float fl = clamp((sl * (rCoverL + (0.5 - nm) * 1.0 + (nl - 0.5) * 0.5 + (nf - 0.5) * 0.3 * fw) - 0.22) / 0.38, 0.0, 1.0);
  fl = fl * fl * (3.0 - 2.0 * fl);
  float sigD = U_DECK.w, sigL = U_LOW.w;
  float rd = sigD * rDeckK * fd, rl = sigL * fl, rh = U_HZT.x * sH * (0.6 + 0.8 * nl), rt = U_HZT.y * sT * (0.5 + nl), rp = r1.x * (0.75 + 0.5 * nl);
  float ra = 0.0, rv = 0.0;
  if (RICH) {
    rt *= 0.5; // (the haze between the decks thinner: the gap under a deck reads as a space, not more cloud)
    float x = (h - veilH) / (1.6 * k);
    // (two sizes of patch, the finer only where it is a few pixels across; thinner from high over it, where the face's field is what is seen)
    if (x * x < 7.0) {
      float vf = clamp01((21.0 * k / (U_FT.x * dist + 1e-3) - 2.0) / 3.0);
      float vn = 0.55 * nz(vec3(p.y, p.z, p.x) / (75.0 * k)) + 0.25 * mix(0.5, nz(vec3(p.z, p.x, p.y) / (21.0 * k) + 5.0), vf) + 0.2 * nl;
      rv = (0.11 - 0.07 * sm3(60.0, 300.0, U_HZM.w - U_HZM.z)) * exp(-x * x) * sm3(0.47, 0.66, vn) * (0.6 + 0.8 * nm);
    }
  }
  if (rTowerH > 0.0) { float x = (h - rAnvil) / (2.4 * k); if (x * x < 9.0) ra = sigD * 0.45 * rStormC * sm3(0.36, 0.7, nl) * exp(-x * x); }
  float gas = RICH && U_AP0.w > 0.0 ? 0.0 : r1.y, sig = rd + rl + rh + rt + rp + ra + rv + gas; // (card: the clear gas is the aerial perspective's, laid on after: apRay)
  // the light there: the star's, through the column overhead; the light scattered round in the cloud; the sky's, filtered down through it
  float cx = ((xd > 0.0 ? xd * U_DECK.y / up : xd) - U_TAB.z) / DH, cc = (rCover + (nl - 0.5) * 0.6 + (nm - 0.5) * 0.5) * 10.0;
  cx = clamp(cx, 0.0, U_TAB.w - 1.001); cc = clamp(cc, 0.0, 19.999);
  int cx0 = int(cx), cc0 = int(cc);
  float fcx = cx - float(cx0), fcc = cc - float(cc0);
  float colDeck = mix(mix(colD(cc0, cx0), colD(cc0, cx0 + 1), fcx), mix(colD(cc0 + 1, cx0), colD(cc0 + 1, cx0 + 1), fcx), fcc);
  float col = colDeck + r1.w;
  gCol = col;
  float a = exp(-0.12 * col * rInvMu), a2 = a * a, a3 = a2 * a, sunD = 1.05 / rInvMu + 0.08, sun = min(sunD, rSunK) * rPhase * 255.0;
  gA = a;
  float ramp = r2.x * rAmbK, dif = (170.0 * ramp * (0.6 + 1.7 * (1.0 - exp(-col / 12.0)))) / (1.0 + 0.012 * col), sky = ramp / (1.0 + 0.05 * col), tq = col < 40.0 ? col * 0.015 : 0.6;
  // (an ice giant's methane (U_DR2.z, its weather's methane: looks.js) takes the red out first instead: its starlight bluer the deeper it goes)
  vec3 sunL = sun * mix(vec3(a3, a3 * sqrt(a), a2 * a2), vec3(a2 * a2 * a, a3 * sqrt(a), a3), U_DR2.z), difL = dif * (1.0 - tq * (1.0 - rTint)), skyL = sky * U_CA.xyz;
  vec3 deepK = vec3(1.0);
  if (RICH) {
    // the deeper, the less of the star's light and the redder (an ice giant's bluer): the gas and the cloud overhead take the blue first, then the green; under the decks it falls away to the dark
    float dp = max(0.0, U_DECK.x + 9.0 * k - h) / k;
    deepK = exp(-mix(vec3(0.0055, 0.0125, 0.021), vec3(0.021, 0.0105, 0.0062), U_DR2.z) * dp) * exp(-max(0.0, dp - 8.0) / 130.0); // (methane: the red first, then the green; blue-green under the decks)
#ifdef GIANT_MARCH
    // lit from above and from the star's side, the far side of every lump and tower in its own shade
    float thick = sig - gas;
    if (thick > 0.03 && rSunK > 0.0 && dist < 2500.0) {
      // (taken from the deck's own top over this point, so how deep a step happened to land does not speckle it)
      float past = sunPast(p * ((U_HZM.z + max(h, dTop - 3.0 * k)) / (U_HZM.z + h)));
      past = mix(0.6, past, clamp01((60.0 * k / gFp - 2.0) / 6.0)); // (far off, shadows too small to see are their mean)
      float lit = 0.62 + 0.62 * past;
      // and the tops' own slope toward the star, from their heights a little way sunward: the sunward face of a tower bright, its lee dim
      vec3 up3 = normalize(p), flat3 = U_LB.xyz - up3 * dot(U_LB.xyz, up3);
      float l2, e2, w2;
      vec3 p2 = p + flat3 / max(length(flat3), 1e-3) * (14.0 * k);
      relief(p2, gFp, l2, e2);
      vec4 m2 = mapAt(p2, gFp, w2);
      lit *= clamp(1.0 + 0.16 * (rLift + lifted + ext - mix(rLift, mapLift(m2.a), w2) - l2 - e2) / k, 0.62, 1.38);
      lit = min(lit, 1.3);
      sunL *= mix(1.0, lit, 0.9);
      difL *= mix(1.0, lit, 0.7);
    }
#endif
  }
  if (RICH) { vec2 rl = ringLight(p); sunL *= rl.x; difL *= rl.y; } // (card: the rings' shadow across the decks and the air, its edge softened and filled: giant-scale.js ringLightAt)
  vec3 lv = (sunL + difL + skyL) * deepK;
  float top = 0.4 * sm3(0.62, 0.88, nl) + (tower > 1.0 ? 0.3 : 0.0) + 0.35 * sm3(3.0 * k, 12.0 * k, ext);
  vec3 ed = U_CE.xyz, dd = rD + (ed - rD) * top;
  float shd = 1.0 + (RICH ? 0.9 * sm3(1.0, 9.0, dist) : 0.9) * (0.5 - nm) + 0.7 * (0.5 - nf) * fw, rdS = rd * shd, rlS = rl * shd, hg = rh + r1.y;
  vec3 s = (rh * rH + rdS * dd + rt * (U_CT.xyz / 255.0) + rlS * rL + rp * rP + ra * ed + rv * mix(rD, U_CT.xyz / 255.0 + 0.2, 0.4)) * lv + gas * rGas * ramp + hg * rU;
  if (rGlow > 0.0) s += rd * rGlow * 0.6 * U_CG.xyz;
#ifdef GIANT_MARCH
  if (RICH && uFlN > 0 && sig - gas > 0.004) {
    // the lightning inside the decks: the cloud round it lit from within, the thicker the brighter
    vec2 g2 = glowAt(p);
    float gl = min(g2.x, 0.5) * (1.0 - 0.65 * clamp01(rSunK)); // (the cells and flickers: by day a glow is faint against the lit tops)
    if (gl > 0.002) s += gl * min(sig - gas, 2.0) * vec3(190.0, 175.0, 255.0) * 1.1;
    // (a bolt's own light: the cloud round it blazes, rolled off toward BOLT_GLOW.cap, by day as by night (gpu-air.js BOLT_GLOW))
    float gb = g2.y * 1.5;
    if (gb > 0.002) s += gb / (1.0 + gb / 3.0) * min(sig - gas, 2.0) * vec3(235.0, 238.0, 255.0);
  }
#endif
  // (card: the flash round the eye caps at a middling cloud's thickness, so a near bolt lights the cloud and does not white out the picture)
  if (gFlashK > 0.0 && U_FT.w > 0.0 && dist < 25.0) s += gFlashK * U_FT.w * (RICH ? 0.14 * min(sig - gas, 1.4) : sig - gas) * exp(-dist / 5.0) * 0.9 * vec3(225.0, 215.0, 255.0);
  gSig = sig; gS = s;
}



#define AL_STEPS 4
#define AL_MAXB 4
#define AL_REACH 6.0
#define AL_RANGE 5.0
#define AL_DIFKNEE 0.4
#define AL_DIFCAP 0.9
#define AL_AMBSHARE 0.35
float alSoft(float x) { x = max(x, 0.0); float r = AL_DIFCAP - AL_DIFKNEE; return x <= AL_DIFKNEE ? x : AL_DIFKNEE + r * (1.0 - exp(-(x - AL_DIFKNEE) / r)); }
uniform vec4 uQE[6];          // the eye's place in the air (haze.js propsAt and the star's light share there)
uniform vec4 uAL[9];  // the sheet flash; each bolt's ends (camera km) and strength
float airLam(vec2 fc, float iz, vec3 n, vec3 L, float sun0, float amb0, bool gov, bool two) {
  float zk = 1.0 / (iz * 1000.0);
  float dx = (fc.x - U_GRID3.x) / U_GRID.w, dy = -(fc.y - U_GRID3.y) / U_GRID.w;
  vec3 rel = zk * vec3(dx, dy, 1.0), relB = zk * (U_CAMF.xyz + U_CAMR.xyz * dx + U_CAMU.xyz * dy);
  vec3 p = U_EYE.xyz + relB;
  float R = U_HZM.z, k = U_HZT.z, dist = length(rel), pr = length(p);
  for (int m = 0; m < (6) + uNoUnroll; m++) Q[m] = uQE[m];
  setRay(0.0);
  gFlashK = 0.0;
  // the point's own air: the light the cloud scatters there, how thick it is (nothing sampled over the air's top: there it is lit as out in space)
  float w = clamp01((U_RT.x - pr) / 15.0), dif = 0.0, sunF = 1.0;
  if (w > 0.0) {
    sampleAt(p, pr - R, dist);
    float sig0 = gSig, lt = sig0 > 0.004 ? 1.0 / sig0 : 0.0;
    vec3 lite = gS * lt;
    dif = alSoft((0.3 * lite.r + 0.5 * lite.g + 0.2 * lite.b) / 160.0) * clamp01((sig0 * w - 0.002) / 0.02);
    // the star's way: the near stretch a step at a time (each point as far from the eye as it is: the finer noise only where it would show), then the column the tables hold from there up
    vec3 Ls = U_LB.xyz;
    float reach = AL_REACH * k, total = float((1 << AL_STEPS) - 1), tau = 0.0, colEnd = 0.0;
    vec3 scat = vec3(0.0);
    for (int i = 0; i <= (AL_STEPS) + uNoUnroll; i++) {
      float seg = i < AL_STEPS ? reach * float(1 << i) / total : 0.0, st = i < AL_STEPS ? reach * float((1 << i) - 1) / total : reach, mid = st + 0.5 * seg;
      vec3 q = p + Ls * mid;
      sampleAt(q, length(q) - R, length(relB + Ls * mid));
      if (i < AL_STEPS) { tau += gSig * seg; scat += gS * seg; } else colEnd = gCol;
    }
    float a = exp(-0.12 * (tau + colEnd * rInvMu)), a3 = a * a * a;
    float sunT = 1.0 - (1.0 - a3 * min(rSunK, 1.0)) * w;
    sunF = min(1.0, sunT / 0.8) * (RICH ? ringLight(p).x : 1.0); // (card: in the rings' shadow too, its edge softened)
    float above = 1.0 - exp(-tau);
    vec3 rl = scat / max(tau, 1e-3);
    float difAround = alSoft((0.3 * rl.r + 0.5 * rl.g + 0.2 * rl.b) / 160.0) * above;
    dif = max(dif, 0.5 * difAround);
  }
  float sun = sun0 * sunF, amb = amb0, top = 0.0, flashK = 0.0;
  vec3 U = n, fdir = n;
  if (gov) {
    vec3 ub = normalize(p);
    U = vec3(dot(ub, U_CAMR.xyz), dot(ub, U_CAMU.xyz), dot(ub, U_CAMF.xyz));
    // the lightning, by the point's distance from each channel (as sampleAt's own flash falls off from the eye, on the cloud's glow: the same scale of light, in the units of dif)
    float fs = uAL[0].x * 0.9 * exp(-dist / AL_RANGE);
    vec3 fv = U * fs;
    for (int bi = 0; bi < (AL_MAXB) + uNoUnroll; bi++) {
      vec4 A = uAL[1 + 2 * bi], B = uAL[2 + 2 * bi];
      if (A.w <= 0.0) continue;
      vec3 ab = B.xyz - A.xyz;
      float t = clamp(dot(rel - A.xyz, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
      vec3 to = A.xyz + ab * t - rel;
      float d = length(to), c = A.w * 0.9 * exp(-d / AL_RANGE);
      fs += c; fv += to / max(d, 1e-3) * c;
    }
    float lumF = 1.4125 * fs; // (225, 215, 255 as luma over 160)
    dif = alSoft(dif + lumF);
    amb = max(amb0 * max(0.5, sunF), AL_AMBSHARE * dif); top = 0.5 * dif * (1.0 - sunF);
    flashK = 0.25 * min(0.6, lumF);
    fdir = fv / max(length(fv), 1e-6);
  }
  float nl = two ? abs(dot(n, L)) : max(0.0, dot(n, L)), nu = two ? abs(dot(n, U)) : max(0.0, dot(n, U)), nf = two ? abs(dot(n, fdir)) : max(0.0, dot(n, fdir));
  return nl * sun * (1.0 - amb) + amb + (top != 0.0 ? top * nu : 0.0) + flashK * nf;
}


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
  return feedTexel(texelFetch(uAtlas, ivec2(r.xy) + t, 0), x, t, size);
}

void main() {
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
  if (glW > 0.0) { // (a drop: the view behind it turned over and drawn small, the sky in its lower half and the ground in its upper, a darker rim, its glint up toward the light)
    vec3 d = mix(mix(vec3(96.0, 96.0, 94.0), vec3(150.0, 156.0, 166.0), smoothstep(-0.8, 0.6, glD.y)), c, 0.3) * (1.0 - 0.25 * glD.z) + vec3(56.0, 58.0, 62.0) * glD.x;
    c = floor(clamp(mix(c, d, min(glW, 1.0)), 0.0, 255.0));
  }
  if (vCol.w > 0.5) { // (a light source on the float frame: brighter than paint where it is lit; a lamp switched off or dim stays as it was)
    float k = vCol.w < 1.5 ? uEm.x : vCol.w < 2.5 ? uEm.y : vCol.w < 3.5 ? uEm.z : uEm.w;
    c *= mix(1.0, k, abs(vCol.w - 3.0) < 0.5 ? 1.0 : smoothstep(215.0, 250.0, max(c.r, max(c.g, c.b))));
  }
  oC = vec4(c / 255.0, vFade > 0.0 ? vFade : 1.0); // (a faded creature is blended by the share in the alpha, with the depth left alone: its own draw)
  if (vDith > 1.5) iz *= 0.97; // (the water on the cab's pane stands just beyond it: the readouts on the glass stay in front of it)
  oZ = encode(vNear > 0.5 ? iz + 1000.0 : iz); // (the cockpit's depth is nearer than anything: the haze, the air and the depth of field leave it alone)
  gl_FragDepth = iz / (1.0 + iz);
  if (vNear > 0.5) gl_FragDepth = 0.999 + 0.001 * gl_FragDepth; // (the cockpit's own depth range: above every model of the world)
}
