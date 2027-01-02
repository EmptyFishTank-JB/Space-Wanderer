// A gas giant's air on the graphics card (GPU stage 5d), the shaders. A port of haze.js (the processor's volume march), line by line where the numbers matter:
//   MARCH   one draw a step layer, over a grid of rays (one a block of pixels, as the processor has them): every ray at its n-th step, reading where it got to (its state
//           from the layer before) and the step the layer before it recorded (for the processor's "take it again a third as long when a step went from thin air into a
//           cloud"), taking one point of the air (sampleAt), choosing the step as haze.js ray() does, advancing. Writes the next state (three RGBA32F targets) and the
//           step it took (three more), which are copied into layer n of the records' array textures: the steps of a ray, kept, so a pixel's own depth can be asked of them.
//   OVER    one pass over the whole picture: for each pixel its four nearest rays, each asked for the light and what gets through up to the pixel's own depth, within the
//           step that depth is in (the air the same along a step, as the processor's along()); the sky and what is beyond through all of it where nothing is drawn.
//   BOLTS   the lightning: segments drawn as quads over the frame, each dimmed by the cloud between it and you (the records again).
// The depth is the frame's own (1/m, frame.js zGlsl); the picture's size is read from the frame; the focal length and the center are uniforms. No screen-space trick
// beyond the rays' grid: every ray is from the camera's axes (in the giant's own axes) and the focal length, so a second eye is another set of axes.
import { UI, AIRLIGHT, AL_VEC4, MAX_FLASH, BOLT_GLOW, FOG, FOG_LR } from './gpu-air.js';
import { AURORA_GLSL } from './aurora.js';
import { RING } from '../render/scatter.js';
import { AP, UNDER, RING_FILL, EDGE, LAMBDA } from './giant-scale.js';

const flt = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
/**
 * The rings' shadow on the air (card only, giant-scale.js ringShadowAt): the star's way from a point (body-fixed km: the spin axis z, so the rings' plane z = 0) crosses the plane at a
 * radius, and the table's fourth row (gpu-air.js packTablesRing: the optical depth the star's light sees there, the dust out) says how much gets through; none of it where U_RNG.w is 0.
 * Reads uTab, declared before it.
 */
const RINGSH = `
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
  return 1.0 - ${flt(RING.SHADOW_K)} * (1.0 - exp(-ringTauAt(rr) / max(abs(L.z), ${flt(RING.MU_MIN)})));
}
// (the re-tune, giant-scale.js ringLightAt: the shadow taken over a spread of radii, the wider of the star's disc with the cloud's sideways reach (dA) and the sky's reach (dS), and
// filled by the ring's own diffuse light; U_AP4: the cloud's reach and the sky's, km, the star's angular radius) -> (the star's beam, the diffuse light)
float ringShR(float rr, float mu) { return rr <= U_RNG.x || rr >= U_RNG.y ? 1.0 : 1.0 - ${flt(RING.SHADOW_K)} * (1.0 - exp(-ringTauAt(rr) / max(mu, ${flt(RING.MU_MIN)}))); }
vec2 ringLight(vec3 p) {
  vec3 L = U_LB.xyz;
  if (U_RNG.w < 0.5 || abs(L.z) < 1e-6) return vec2(1.0);
  float s = -p.z / L.z;
  if (s <= 0.0) return vec2(1.0);
  vec2 c = p.xy + L.xy * s;
  float rr = length(c), mu = abs(L.z);
  vec2 u = c / rr;
  vec3 v = vec3(u, -dot(u, L.xy) / L.z), up = normalize(p);
  float grad = length(v - up * dot(v, up)), dA = length(vec2(s * U_AP4.z / max(mu, ${flt(RING.MU_MIN)}), U_AP4.x * grad)), dS = U_AP4.y * grad;
  if (rr + max(dA, dS) <= U_RNG.x || rr - max(dA, dS) >= U_RNG.y) return vec2(1.0);
  float tau0 = rr > U_RNG.x && rr < U_RNG.y ? ringTauAt(rr) : 0.0, f0 = 1.0 - ${flt(RING.SHADOW_K)} * (1.0 - exp(-tau0 / max(mu, ${flt(RING.MU_MIN)})));
  float D = max(dA, dS), fm = ringShR(rr - D, mu), fp = ringShR(rr + D, mu), near = 0.25 * (fm + 2.0 * f0 + fp), lit = 0.5 * near + (fm + f0 + fp) / 6.0; // (three looks, the wider spread)
  float fill = ${flt(RING_FILL.ringFwd)} * (1.0 - exp(-tau0 / max(mu, ${flt(RING.MU_MIN)}))) / (1.0 + 0.75 * tau0);
  return vec2(near, lit + (1.0 - lit) * fill);
}
`;
/**
 * The aerial perspective along a way (card only, giant-scale.js: apCoeffs, columnAlong): the clear gas and the haze, thinning e-fold every H (U_AP0.w) over the 1-bar level, their
 * extinction by color (U_AP0.xyz, per km at 1 bar) and their scattering (U_AP1.xyz), lit by the star through the clear air over each point (and the rings' shadow), dimmed under the
 * main deck's tops where the deck takes the star's light, and by the sky's light. apRay(d, s): what gets through from s km along d (unit, body-fixed) and the light scattered toward the
 * eye on the way (0..255). AP_N steps, closer near the eye (t = s u^1.6, as columnAlong). Needs RINGSH.
 */
const kAbs = Math.sqrt(3 * (1 - UNDER.albedo) * (1 - UNDER.g * UNDER.albedo)), rayC = LAMBDA.map((l) => (0.55 / l) ** 4);
const APCODE = `
#define AP_N ${AP.steps}
#define AP_F ${AP.farSteps}
float apSm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
// (the re-tune, giant-scale.js deckTauAbove, cloudTransmit, hazeShare) the column of everything but the main deck over h (haze.js T.col: the table's second row, w)
float apColRest(float h) { float fi = clamp((h - U_TAB.x) / 0.2, 0.0, U_TAB.y - 1.001); int i = int(fi); return mix(texelFetch(uTab, ivec2(i, 1), 0).w, texelFetch(uTab, ivec2(i + 1, 1), 0).w, fi - float(i)); }
// the clouds' optical depth over h: the main deck's full column (U_AP3.w) as much of it as is over h, and the rest's
float apDeckTau(float h) {
  float k = U_HZT.z, top = U_DECK.x + 2.7 * k + 1.22 * U_DECK.y, base = U_DECK.x - 2.7 * k - 1.22 * U_DECK.z;
  return h > top + 6.0 * k ? 0.0 : ${flt(UNDER.tauK)} * (U_AP3.w * (1.0 - apSm(base, top, h)) + apColRest(h)); // (well over the tops the column left is the clear air's, ~0.02: none)
}
// what a cloud of optical depth tau lets through, the star at mu: (its beam, the diffuse rest) (two-stream: nearly conservative, forward-scattering, a little absorbing)
vec2 apCloud(float tau, float mu) { float m = max(mu, 0.06), d = exp(-tau / m), t = max(d, exp(-${flt(+kAbs.toFixed(5))} * tau) / (1.0 + ${flt(+(0.75 * (1 - UNDER.g)).toFixed(5))} * tau)); return vec2(d, t - d); }
/**
 * The way's integral: from the eye (or where the way comes into the air) to s km along d, AP_N steps up to sH (where the ray is half hidden: as finely as before the re-tune) and
 * AP_F more from there to s. Tr what gets through; Li the light scattered in. With occl (the rays' pass) the march's own cloud along ray r hides the light scattered behind where
 * it is half hidden (its T along the way: a far deck's haze seen through a broken veil; in front of that the march's thin air is not counted, as before), and tl is what the clear air lets through of the march's light, weighted by where along the way that light comes from; without (a pixel's own way, to a ship),
 * tl is the light as from half way.
 */
void apWay(vec3 d, float s, float sH, ivec2 r, bool occl, out vec3 Tr, out vec3 Li, out vec3 tl) {
  Tr = vec3(1.0); Li = vec3(0.0); tl = vec3(1.0);
  float H = U_AP0.w;
  if (H <= 0.0 || !(s > 0.0)) return;
  vec3 O = U_EYE.xyz;
  float R = U_HZM.z, Rt = U_RT.x, k = U_HZT.z, bq = dot(O, d), c = dot(O, O) - Rt * Rt, D = bq * bq - c, s0 = 0.0;
  // (only inside the air: from where the way comes in, if the eye is over it, to where it leaves)
  if (D <= 0.0) { if (c > 0.0) return; } else { float sq = sqrt(D); if (c > 0.0) s0 = max(0.0, -bq - sq); s = min(s, -bq + sq); }
  if (s <= s0) return;
  sH = sH > s0 && sH < s ? sH : s;
  float cosT = dot(d, U_LB.xyz), g = 0.6;
  float pA = min(4.0, (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * cosT, 1.5)) * 0.65 + 0.35, // (the haze's forward lobe (Henyey-Greenstein, g 0.6) over the light it scatters on and on)
        ph = mix(pA, 0.75 * (1.0 + cosT * cosT), U_AP2.w);
  // (the gas (and its methane) by its own extinction, the haze's apart (U_AP3) and only over the main deck; the gas scatters as Rayleigh, the haze the rest of U_AP1)
  vec3 eG = U_AP0.xyz - U_AP3.xyz, sR = vec3(${rayC.map((x) => flt(+x.toFixed(5))).join(', ')}) * (U_AP2.w * U_AP1.y), sHz = U_AP1.xyz - sR;
  float base = U_DECK.x - 2.7 * k - 1.22 * U_DECK.z;
  vec3 tau = vec3(0.0), tlN = vec3(0.0), tlD = vec3(0.0), Lp = vec3(0.0);
  float tp = s0, Tp = 1.0;
  for (int i = 1; i <= AP_N + AP_F; i++) {
    if (i > AP_N && sH >= s) break;
    float t = i <= AP_N ? s0 + (sH - s0) * pow(float(i) / float(AP_N), 1.6) : sH + (s - sH) * pow(float(i - AP_N) / float(AP_F), 1.6), tm = 0.5 * (tp + t), dt = t - tp;
    tp = t;
    vec3 p = O + d * tm;
    float pl = length(p), h = pl - R, rho = exp(-max(h, U_LOW.x) / H), hs = apSm(base, U_DECK.x, h); // (no thicker than at the lower deck: under it the march's own murk is the air)
    vec3 ext = eG + U_AP3.xyz * hs, sca = sR + sHz * hs, dTau = ext * (rho * dt), T0 = exp(-tau);
    float mu = dot(p, U_LB.xyz) / pl, sunLv = clamp(2.2 * mu + 0.25, 0.0, 1.0) * apSm(-0.12, 0.06, mu); // (haze.js propsAt's light by the star's height; none past the terminator)
    // (the star's light through the clear air over the point: half its column, the gas's over h and the haze's over the deck's middle, what the haze scatters forward still coming on)
    vec3 Ts = exp(-(eG * rho + U_AP3.xyz * exp(-max(h, U_DECK.x) / H)) * (0.5 * H / max(mu, 0.06)));
    // (under the decks what the clouds over the point let through, the beam and the diffuse light (giant-scale.js cloudTransmit); the rings' shadow softened and filled; the
    // dark toward the floor as the march has it, haze.js T.ramp)
    vec2 cl = apCloud(apDeckTau(h), mu), rl = ringLight(p);
    float dark = h < 0.0 ? max(0.0, 1.0 + h / U_RT.z) : 1.0;
    vec3 J = (U_AP1.w * sunLv * (ph * cl.x * rl.x + cl.y * rl.y) * dark) * Ts + U_CA.xyz * ((0.06 + 0.94 * sunLv) * 0.8 * (cl.x + cl.y) * dark);
    float occ = 1.0;
    if (occl && i > AP_N) {
      // (behind where it is half hidden: the light hidden by the march's own cloud, and the march's light from there dimmed from where it comes; in front, as before the re-tune:
      // the march's light up to there as from there)
      if (i == AP_N + 1) { Air a0 = alongRay(r, sH); Lp = a0.L; Tp = a0.T; tlN = a0.L * T0; tlD = a0.L; }
      Air a = alongRay(r, t);
      occ = 0.5 * (Tp + a.T); Tp = a.T;
      vec3 dL = max(a.L - Lp, vec3(0.0));
      tlN += dL * (T0 * exp(-0.5 * dTau)); tlD += dL; Lp = a.L;
    }
    Li += (sca / max(ext, vec3(1e-9))) * J * T0 * (1.0 - exp(-dTau)) * occ; // (the step's own light, exactly for air the same along it: thick steps far off saturate, not vanish)
    tau += dTau;
  }
  Tr = exp(-tau);
  tl = occl && sH < s ? mix(exp(-tau * 0.5), tlN / max(tlD, vec3(1e-6)), step(vec3(1e-3), tlD)) : sqrt(Tr); // (no cloud on the way: as from half way, as before)
}
void apRay(vec3 d, float s, out vec3 Tr, out vec3 Li) { vec3 tl; apWay(d, s, s, ivec2(0), false, Tr, Li, tl); }
`;

const defs = () => Object.entries(UI).filter(([k]) => k !== 'N').map(([k, i]) => `#define U_${k} uU[${i}]`).join('\n');

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
/*Z_GLSL*/
${defs()}
uniform vec4 uU[${UI.N}];
`;

// (the steps' records are kept in two sets of arrays, the even layers' and the odd layers' (layer m at m >> 1 of its set), so the march writes a layer straight into one set while it
// reads the layer before from the other: no copies, and no texture both drawn into and read. In the march uRecA..C are the set it reads, the layer before's)
const RECS_REC = `
// ───────── the records ─────────
uniform sampler2DArray uRecA; // t, T, sig, where it's half hidden (the even layers)
uniform sampler2DArray uRecB; // L: the light so far
uniform sampler2DArray uRecC; // S: what the point scatters toward the eye
`;
const RECS = `${RECS_REC}uniform sampler2D uEndA;      // the final state: t (where the ray ends), T, L r, L g
uniform sampler2D uEndB;      // L b, half, the last step, how it ended and whether the floor is behind it: ended + 4 floor (ended: 0 running, 1 gone dark, 2 reached its end, 3 never came into the air)
uniform sampler2D uEndC;      // hold, hold, the ray's end, the layer it ended at (-1 running): its last record
`;

/** What the march and the pass share: the point's air (haze.js sampleAt, finer, setRay, propsAt's interpolation) and the records' lookups. */
const SAMPLE = `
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
${RINGSH}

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
uniform vec4 uFl[${MAX_FLASH * 2}]; // the lights in the cloud: [center (body-fixed km), reach (km)], [strength]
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
  // (three looks in one loop with one call: Direct3D's compiler puts a copy of cheapDeck in at every call it sees; the same sum in the same order)
  float tau = 0.0;
  for (int i = 0; i < 3; i++) tau += cheapDeck(p + U_LB.xyz * ((i == 0 ? 1.6 : i == 1 ? 7.0 : 24.0) * k)) * ((i == 0 ? 2.2 : i == 1 ? 5.0 : 9.0) * k);
  return exp(-min(tau * 0.16, 2.2));
}
// the light of lightning inside the cloud at a point: (the storm cells' and the flickers', a Gaussian their reach wide; the bolts', diffused through the deck as 1 / r out of a core
// their reach wide, fading over BOLT_GLOW.lengthKm: the lampshade)
vec2 glowAt(vec3 p) {
  vec2 g = vec2(0.0);
  float L = ${flt(BOLT_GLOW.lengthKm)} * U_HZT.z;
  for (int q = 0; q < ${MAX_FLASH}; q++) {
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
    float gb = g2.y * ${flt(BOLT_GLOW.k)};
    if (gb > 0.002) s += gb / (1.0 + gb / ${flt(BOLT_GLOW.cap)}) * min(sig - gas, 2.0) * vec3(${BOLT_GLOW.color.map(flt).join(', ')});
  }
#endif
  // (card: the flash round the eye caps at a middling cloud's thickness, so a near bolt lights the cloud and does not white out the picture)
  if (gFlashK > 0.0 && U_FT.w > 0.0 && dist < 25.0) s += gFlashK * U_FT.w * (RICH ? 0.14 * min(sig - gas, 1.4) : sig - gas) * exp(-dist / 5.0) * 0.9 * vec3(225.0, 215.0, 255.0);
  gSig = sig; gS = s;
}

`;

/** The march's own: the slow settings between the grid's points, the ray's way and its settings (not the models', which have the eye's place alone). */
const PROPS = `
uniform sampler2D uProps;   // the slow settings on their grid ((gx*6) x gy RGBA32F)
// ───────── the settings between the grid's points (haze.js march) ─────────
vec4 propAt(int gi, int gj, int m) { return texelFetch(uProps, ivec2(gi * 6 + m, gj), 0); }
void loadProps(int i, int j) {
  int G = int(U_GRID3.z + 0.5), nbx = int(U_GRID.x + 0.5), nby = int(U_GRID.y + 0.5), gx = int(U_GRID2.z + 0.5), gy = int(U_GRID2.w + 0.5);
  int gj = max(0, min(j / G, gy - 2)), gi = max(0, min(i / G, gx - 2));
  int j0 = min(gj * G, nby - 1), j1 = min((gj + 1) * G, nby - 1), i0 = min(gi * G, nbx - 1), i1 = min((gi + 1) * G, nbx - 1);
  float fy = j1 > j0 ? float(j - j0) / float(j1 - j0) : 0.0, fx = i1 > i0 ? float(i - i0) / float(i1 - i0) : 0.0;
  int gj1 = min(gj + 1, gy - 1), gi1 = min(gi + 1, gx - 1);
  float wa = (1.0 - fx) * (1.0 - fy), wb = fx * (1.0 - fy), wc = (1.0 - fx) * fy, we = fx * fy;
  for (int m = 0; m < 6; m++) Q[m] = propAt(gi, gj, m) * wa + propAt(gi1, gj, m) * wb + propAt(gi, gj1, m) * wc + propAt(gi1, gj1, m) * we;
}
// how far along a way (d, body-fixed, unit) it crosses the deck's middle, or 60 km on from where it comes into the air (haze.js crossAt)
float crossAt(vec3 d, float bq, float perp) {
  float R = U_HZM.z, dist = U_HZM.w, Rm = R + U_DECK.x, Rt = U_RT.x, t0 = 0.0;
  if (dist > Rt) { float dT = (Rt - perp) * (Rt + perp); t0 = dT > 0.0 ? max(0.0, -bq - sqrt(dT)) : 0.0; }
  float tr = t0 + 60.0, dM = (Rm - perp) * (Rm + perp);
  if (dM > 0.0) { float s = sqrt(dM), a = -bq - s, b = -bq + s, tm = a > 0.0 ? a : b > 0.0 ? b : -1.0; if (tm > 0.0 && tm < tr) tr = tm; }
  return tr;
}
// the ray's own way: how much it takes the look from above (haze.js downAt), and its direction (from the pixel's offsets dx, dy off the axis)
vec3 rayDir(float dx, float dy) { return normalize(U_CAMF.xyz + U_CAMR.xyz * dx + U_CAMU.xyz * dy); }
void settleQ(vec3 d, float bq, float perp) {
  float hk = U_DR2.y;
  if (hk > 0.0) {
    float tr = crossAt(d, bq, perp);
    vec3 p = U_EYE.xyz + d * tr;
    Q[5].y = sm3(-0.02, 0.04, -dot(p, d) / length(p)) * hk;
  }
}
// the ray (i, j)'s way from the camera: its direction, and the eye's along it and off it
void rayOf(int i, int j, out vec3 d, out float bq, out float perp) {
  float step_ = U_GRID.z, focal = U_GRID.w;
  float dx = ((float(i) + 0.5) * step_ - U_GRID3.x) / focal, dy = -((float(j) + 0.5) * step_ - U_GRID3.y) / focal;
  d = rayDir(dx, dy);
  bq = dot(U_EYE.xyz, d); perp = length(U_EYE.xyz - bq * d);
}

`;

const COMMON = `${SAMPLE}${PROPS}`;

const MARCH_BODY = `#define GIANT_MARCH 1
${COMMON}${RECS_REC}
uniform int uLayer;
uniform sampler2DArray uRaySet; // each ray's settings (RAYSET_FS: six layers, the props between the grid's points as the ray takes them)
uniform sampler2D uStA;
uniform sampler2D uStB;
uniform sampler2D uStC;
layout(location = 0) out vec4 oSA;
layout(location = 1) out vec4 oSB;
layout(location = 2) out vec4 oSC;
layout(location = 3) out vec4 oRA;
layout(location = 4) out vec4 oRB;
layout(location = 5) out vec4 oRC;
float hash3(int i, int j, int k) { uint h = uint(i) * 374761393u + uint(j) * 668265263u + uint(k) * 2147483647u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; return float(h & 65535u) / 65536.0; }
void main() {
  ivec2 ij = ivec2(gl_FragCoord.xy);
  int i = ij.x, j = ij.y, n = uLayer;
  float step_ = U_GRID.z, focal = U_GRID.w;
  float dx = ((float(i) + 0.5) * step_ - U_GRID3.x) / focal, dy = -((float(j) + 0.5) * step_ - U_GRID3.y) / focal;
  vec3 d = rayDir(dx, dy), OB = U_EYE.xyz;
  float bq = dot(OB, d), perp = length(OB - bq * d), R = U_HZM.z, dist = U_HZM.w, Rt = U_RT.x, Rf = U_RT.y;
  float kk = U_HZT.z;
  float t, T, hlf, pdt, holdT, holdDt, t1, bgv, endN = -1.0;
  vec3 L;
  int done;
  if (n == 0) {
    // the ray's way through the air: where it comes in, where it ends (the top, or the dark floor under it)
    t = 0.0; T = 1.0; L = vec3(0.0); hlf = 0.0; pdt = 0.0; holdT = 0.0; holdDt = 0.0; bgv = 1.0; done = 0;
    float dT = (Rt - perp) * (Rt + perp);
    t1 = dT > 0.0 ? -bq + sqrt(dT) : 0.0;
    if (dist > Rt) {
      float t0 = dT > 0.0 ? -bq - sqrt(dT) : -1.0;
      if (t0 < 0.0) { done = 3; t = 1e9; t1 = 1e9; }
      else t = t0;
    }
    if (done == 0) {
      float dF = (Rf - perp) * (Rf + perp);
      if (dist <= Rf) { t1 = 0.0; bgv = 0.0; }
      else if (dF > 0.0) { float tf = -bq - sqrt(dF); if (tf > 0.0 && tf < t1) { t1 = tf; bgv = 0.0; } }
      if (!(t < t1)) { done = 2; t = t1; }
    }
  } else {
    vec4 a = texelFetch(uStA, ij, 0), b = texelFetch(uStB, ij, 0), c = texelFetch(uStC, ij, 0);
    int dd = int(b.w + 0.5);
    t = a.x; T = a.y; L = vec3(a.z, a.w, b.x); hlf = b.y; pdt = b.z; done = dd & 3; bgv = float(dd >> 2); holdT = c.x; holdDt = c.y; t1 = c.z; endN = c.w;
  }
  // the record this layer keeps (what a step that begins here is: t, T, the thickness, the light so far, what it scatters) and the state it leaves
  float rt = 1e30, rT = 0.0, rsig = 0.0, rhalf = 0.0;
  vec3 rL3 = vec3(0.0), rS3 = vec3(0.0);
  if (done != 0) {
    // (a ray that has ended: nothing looked up. Most rays end well before the last layer, into a deck's dark or out of the air. The layer after the one it ended at copies its
    // state into the other state, so both hold its end; after that it draws nothing at all: both states keep its end, and the records past its end layer are never read (the
    // passes after search a ray's records up to its end layer, kept in the state))
    if (n == 0) endN = 0.0;
    else if (float(n) - endN >= 2.0) discard;
    oSA = vec4(t, T, L.r, L.g); oSB = vec4(L.b, hlf, pdt, float(done) + 4.0 * bgv); oSC = vec4(holdT, holdDt, t1, endN);
    oRA = vec4(rt, rT, rsig, rhalf); oRB = vec4(0.0); oRC = vec4(0.0);
    return;
  }
  // (the ray's settings, a running ray's alone: worked out once a frame for every ray, RAYSET below, and read here)
  for (int m = 0; m < 6; m++) Q[m] = texelFetch(uRaySet, ivec3(ij, m), 0);
  setRay(dot(d, U_LB.xyz));
  int capN = rTowerH > 0.0 ? 48 : 40;
  if (done == 0) {
    // (the air at the step's start, looked up once for both ways on: Direct3D's compiler puts a copy of sampleAt (55,000 characters) in at every call it sees: docs/engine/d3d-shaders.md)
    vec3 p = OB + d * t;
    float rr = length(p), h = rr - R;
    sampleAt(p, h, t);
    if (n >= capN) {
      // (out of steps with air still to see: the rest of the way taken as the air at this last point, not as empty, so a ray stopped a little into a deck's top isn't drawn as the dark floor behind it)
      float sig = max(gSig, 1e-6), ts = T / sig, dt = t1 - t, e = exp(-sig * dt), u = 1.0 - e;
      rt = t; rT = T; rsig = sig; rhalf = hlf; rL3 = L; rS3 = gS;
      L += ts * gS * u;
      if (hlf == 0.0 && T * e < 0.5) hlf = t + log(T / 0.5) / sig;
      if (T * e <= 0.01) t = t + min(dt, log(T / 0.01) / sig); else t = t1;
      T *= e;
      done = T <= 0.01 ? 1 : 2;
    } else {
      float sig = max(gSig, 1e-6), dt;
      vec3 S = gS;
      bool retake = false;
      vec4 pA = vec4(0.0), pB = vec4(0.0), pC = vec4(0.0);
      if (n > 0) {
        ivec3 at = ivec3(ij, (n - 1) >> 1); // (the layer before, in the other set: the set this layer's program reads)
        pA = texelFetch(uRecA, at, 0);
        pB = texelFetch(uRecB, at, 0);
        pC = texelFetch(uRecC, at, 0);
        retake = pdt > 0.06 && sig * pdt > 1.2 && pA.z * pdt < 0.6;
      }
      float dh = abs(dot(p, d) / rr), idh = 1.0 / max(dh, 1e-3);
      float far = 0.33 * 11.0 * kk;
      if (retake) {
        // (the last step came from thin air into thick: it's taken again, a third as long, to find where the cloud begins; and no longer steps till past where the long one ended)
        t = pA.x; T = pA.y; L = pB.xyz; hlf = pA.w; sig = max(pA.z, 1e-6); S = pC.xyz;
        dt = pdt * 0.33; holdT = t + pdt; holdDt = dt;
      } else if (gClear > 0.15) {
        // (clear of where either deck could be: long, till the height has changed that much, or the coarse noise has)
        dt = 0.8 / sig;
        float mx = far + t * 0.25, lim = (gClear + 0.2) * idh, dHz = abs(rr - R - U_HZM.x) - 2.6 * U_HZM.y, lh = (dHz > 0.0 ? dHz + 0.3 : 3.0 * kk) * idh;
        lim = min(lim, lh); dt = min(min(dt, lim), mx);
      } else if (!gPoss) {
        dt = 0.8 / sig;
        float mx = 0.12 * far + t * 0.16, lim = (2.5 * kk) * idh;
        dt = min(min(dt, mx), lim);
      } else {
        dt = 0.8 / max(sig, 0.05);
        float f0 = (sig < 0.4 ? 0.3 : 0.1) * kk, gr = sig < 0.4 ? 0.22 : 0.14, fs = max(f0, t * gr), lim = (0.8 * kk) * idh;
        dt = min(min(dt, fs), lim);
      }
      if (rTowerH > 0.0) { float xa = h - rAnvil; if (xa * xa < 52.0 * kk * kk) dt = min(dt, max(0.2 * 11.0 * kk, t * 0.04)); } // (the anvils' patches: never strode over)
      if (RICH && h < U_DECK.x + 30.0 * kk && h > U_DECK.x - 9.0 * kk) dt = min(dt, max(13.0 * kk, t * 0.13)); // (towers over a step's reach: never strode over)
      if (T < 0.3) dt *= 1.0 + (0.3 - T) * 4.0;
      if (RICH && abs(gVeil) < 4.0 * kk) dt = min(dt, max(0.6 * kk * idh, 0.05 * t)); // (the thin high veil: never strode through)
      if (RICH && n > 18) dt *= 1.0 + float(n - 18) * 0.075; // (the steps grow as they run low, so no ray stops short and stripes the picture)
      if (RICH && t < 14.0 && gPoss) dt = min(dt, max(0.45 * kk, 0.11 * t)); // (near the eye, where a deck is: short enough for the middling noise, or it stripes)
      if (t < holdT && dt > holdDt) dt = holdDt;
      if (dt < 0.015) dt = 0.015;
      if (n == 0) dt *= RICH ? 0.85 + hash3(i, j, 913) * 0.15 : 0.5 + hash3(i, j, 913) * 0.5;
      if (t + dt > t1) dt = t1 - t;
      rt = t; rT = T; rsig = sig; rhalf = hlf; rL3 = L; rS3 = S;
      float ts = T / sig, e = exp(-sig * dt), u = 1.0 - e;
      L += ts * S * u;
      if (hlf == 0.0 && T * e < 0.5) hlf = t + log(T / 0.5) / sig;
      T *= e; t += dt; pdt = dt;
      if (T <= 0.01) done = 1; else if (t >= t1 - 1e-4) { done = 2; t = t1; }
    }
  }
  oSA = vec4(t, T, L.r, L.g);
  if (done != 0) endN = float(n); // (this layer's record is the ray's last)
  oSB = vec4(L.b, hlf, pdt, float(done) + 4.0 * bgv);
  oSC = vec4(holdT, holdDt, t1, endN);
  oRA = vec4(rt, rT, rsig, rhalf);
  oRB = vec4(rL3, 0.0);
  oRC = vec4(rS3, 0.0);
}`;

/**
 * Each ray's own settings, once a frame before the march (the slow settings between the grid's points, haze.js march, and the way's own look from above, settleQ): the same for
 * every step of the ray, so worked out here once and read by each layer (six texels) instead of blended from the grid's four points at every step.
 */
export const RAYSET_FS = `${HEAD}${COMMON}
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
layout(location = 3) out vec4 o3;
layout(location = 4) out vec4 o4;
layout(location = 5) out vec4 o5;
void main() {
  ivec2 ij = ivec2(gl_FragCoord.xy);
  vec3 d; float bq, perp;
  rayOf(ij.x, ij.y, d, bq, perp);
  loadProps(ij.x, ij.y);
  settleQ(d, bq, perp);
  o0 = Q[0]; o1 = Q[1]; o2 = Q[2]; o3 = Q[3]; o4 = Q[4]; o5 = Q[5];
}`;

/** The march's shader with defines over it (gpu-air-draw.js builds one a set: AIR_NT8 the noise read as stage 5 did, for before and after on a card). */
export const marchFs = (defs = []) => `${HEAD}${defs.map((d) => `#define ${d} 1\n`).join('')}${MARCH_BODY}`;
const MARCH_FS = marchFs();

/** The pass over the picture, and the bolts: the records' lookups first. */
const LOOKUP = `
uniform sampler2DArray uRecA1; // the odd layers' records (uRecA..C the even ones')
uniform sampler2DArray uRecB1;
uniform sampler2DArray uRecC1;
vec4 recA(ivec2 r, int m) { ivec3 at = ivec3(r, m >> 1); return (m & 1) == 0 ? texelFetch(uRecA, at, 0) : texelFetch(uRecA1, at, 0); }
vec4 recB(ivec2 r, int m) { ivec3 at = ivec3(r, m >> 1); return (m & 1) == 0 ? texelFetch(uRecB, at, 0) : texelFetch(uRecB1, at, 0); }
vec4 recC(ivec2 r, int m) { ivec3 at = ivec3(r, m >> 1); return (m & 1) == 0 ? texelFetch(uRecC, at, 0) : texelFetch(uRecC1, at, 0); }
// the steps' records for a ray: the air along it up to s km into out (light) and T; ok false if the ray is the final state's alone
struct Air { vec3 L; float T; float bg; };
Air endOf(ivec2 r) {
  vec4 a = texelFetch(uEndA, r, 0), b = texelFetch(uEndB, r, 0), c = texelFetch(uEndC, r, 0);
  int dd = int(b.w + 0.5), done = dd & 3;
  Air e;
  e.L = vec3(a.z, a.w, b.x); e.T = done == 1 ? 0.0 : a.y; e.bg = done == 1 || done == 3 ? 1.0 : float(dd >> 2);
  if (done == 3) { e.L = vec3(0.0); e.T = 1.0; }
  return e;
}
float tEndOf(ivec2 r) { vec4 a = texelFetch(uEndA, r, 0), b = texelFetch(uEndB, r, 0); return (int(b.w + 0.5) & 3) == 3 ? 1e9 : a.x; }
float halfOf(ivec2 r) { return texelFetch(uEndB, r, 0).y; }
// along(): within the step s is in, as the march took it
Air alongRay(ivec2 r, float s) {
  Air e = endOf(r);
  if (s >= tEndOf(r)) return e;
  Air o; o.bg = 1.0; o.L = vec3(0.0); o.T = 1.0;
  float t0 = texelFetch(uRecA, ivec3(r, 0), 0).x; // (layer 0: the even set's first)
  if (t0 > 1e29 || s <= t0) return o;
  float endN = texelFetch(uEndC, r, 0).w;
  int lo = 0, hi = endN >= 0.0 ? int(endN + 0.5) : int(U_GRID3.w + 0.5) - 1; // (up to the ray's last record: the layer it ended at, else the last this frame's march drew)
  for (int q = 0; q < 6; q++) {
    if (lo >= hi) break;
    int m = (lo + hi + 1) >> 1;
    if (recA(r, m).x <= s) lo = m; else hi = m - 1;
  }
  vec4 a = recA(r, lo), b = recB(r, lo), c = recC(r, lo);
  float e1 = exp(-a.z * (s - a.x)), k = 1.0 - e1;
  o.T = a.y * e1;
  o.L = b.xyz + (a.y / a.z) * c.xyz * k;
  return o;
}
// the four rays a pixel (x, y: pixel center) is between, and its weights
void raysAt(vec2 px, out ivec2 r00, out ivec2 r10, out ivec2 r01, out ivec2 r11, out vec2 f) {
  ivec2 nb = ivec2(int(U_GRID.x + 0.5), int(U_GRID.y + 0.5));
  vec2 g = max(px / U_GRID.z - 0.5, vec2(0.0));
  ivec2 i0 = min(ivec2(floor(g)), nb - 1), i1 = min(i0 + 1, nb - 1);
  f = min(vec2(1.0), g - vec2(i0));
  r00 = i0; r10 = ivec2(i1.x, i0.y); r01 = ivec2(i0.x, i1.y); r11 = i1;
}
`;

/**
 * The aerial perspective a ray at a time (card only, after the march): along each ray's whole way to its end (out of the air's top, or the dark floor), what the clear air lets through
 * (rgb) and what it scatters in, the light behind the march's own cloud hidden by it (giant-scale.js, APCODE apWay); and what it lets through of the march's light, weighted by where
 * along the way that light comes from (a far deck seen through a broken veil is hazed as far, the veil as near). Three targets at the grid's size: [T r, g, b, 1],
 * [light r, g, b, the km it is taken over], [the march light's T r, g, b, 0]. The over pass reads them between the rays as it does the march's light.
 */
export const APRAY_FS = `${HEAD}${COMMON}${RECS}${LOOKUP}${APCODE}
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
layout(location = 2) out vec4 oC;
void main() {
  ivec2 ij = ivec2(gl_FragCoord.xy);
  vec3 d; float bq, perp;
  rayOf(ij.x, ij.y, d, bq, perp);
  vec4 a = texelFetch(uEndA, ij, 0), b = texelFetch(uEndB, ij, 0);
  int done = int(b.w + 0.5) & 3;
  float s = done == 3 ? 0.0 : a.x;
  vec3 Tr, Li, tl;
  apWay(d, s, b.y, ij, true, Tr, Li, tl); // (b.y: where it is half hidden)
  oA = vec4(Tr, 1.0);
  oB = vec4(Li, s);
  // (and the ray's guide for the over pass's upsample, worked out here once a ray: EDGEUP guideAt read it, three texels a ray at every pixel of an edge, twelve rays a pixel)
  int dd = int(b.w + 0.5);
  float gT = done == 1 ? 0.0 : done == 3 ? 1.0 : a.y, gBg = done == 1 || done == 3 ? 1.0 : float(dd >> 2);
  vec3 gL = done == 3 ? vec3(0.0) : vec3(a.z, a.w, b.x);
  oC = vec4(tl, dot(gL * 0.85 + Li + vec3(128.0 * gT * gBg * 0.6), vec3(0.3, 0.5, 0.2)));
}`;

/**
 * The over pass's upsample between the rays (the re-tune, giant-scale.js edgeWeights): a ray's values as the pass reads them, its look against a middling sky (the guide), and the
 * sixteen weights that follow an edge where the four rays round a pixel differ (U_AP4.w on), else the bilinear four.
 */
const EDGEUP = `
struct RayV { vec3 L; float T; float bg; vec3 apT; vec3 apL; vec3 tl; };
RayV rayV(ivec2 r, bool ap) {
  Air e = endOf(r);
  RayV v; v.L = e.L; v.T = e.T; v.bg = e.bg; v.apT = vec3(1.0); v.apL = vec3(0.0); v.tl = vec3(1.0);
  if (ap) { v.apT = texelFetch(uApA, r, 0).rgb; v.apL = texelFetch(uApB, r, 0).rgb; v.tl = texelFetch(uApC, r, 0).rgb; }
  return v;
}
// (a ray's share of the pixel: the march's light, T and background, and the aerial perspective's three, laid on with its weight)
void addRay(RayV v, float w, inout float T, inout vec3 L, inout float bgK, inout vec3 apT, inout vec3 apL, inout vec3 apTl) {
  T += v.T * w; L += v.L * w; bgK += v.bg * w; apT += (v.apT - 1.0) * w; apL += v.apL * w; apTl += (v.tl - 1.0) * w;
}
// (a ray's guide from three texels: its light, T and whether it ends on something, and the clear air's light; what the air lets through taken as its square root. With the aerial
// perspective on, the rays' pass has worked it out already, the same sum: its third target's fourth number, one texel)
float guideAt(ivec2 r, bool ap) {
  if (ap) return texelFetch(uApC, r, 0).w;
  vec4 a = texelFetch(uEndA, r, 0), b = texelFetch(uEndB, r, 0);
  int dd = int(b.w + 0.5), done = dd & 3;
  float T = done == 1 ? 0.0 : done == 3 ? 1.0 : a.y, bg = done == 1 || done == 3 ? 1.0 : float(dd >> 2);
  vec3 L = done == 3 ? vec3(0.0) : vec3(a.z, a.w, b.x), aL = ap ? texelFetch(uApB, r, 0).rgb : vec3(0.0);
  return dot(L * (ap ? 0.85 : 1.0) + aL + vec3(128.0 * T * bg * (ap ? 0.6 : 1.0)), vec3(0.3, 0.5, 0.2));
}
float edgeGuide(RayV v) { return dot(v.L * v.tl + v.apL + (128.0 * v.T * v.bg) * v.apT, vec3(0.3, 0.5, 0.2)); }
float apKnee(float x) { float r = 255.0 - ${flt(AP.knee)}; return x <= ${flt(AP.knee)} ? x : ${flt(AP.knee)} + r * (1.0 - exp(-(x - ${flt(AP.knee)}) / r)); }
vec3 apKnee(vec3 c) { float m = max(c.r, max(c.g, c.b)); return m <= ${flt(AP.knee)} ? c : c * (apKnee(m) / m); }
// the sixteen weights (row by row, the rays at -1..2 round the cell) for a pixel at f in the cell, from the guides G
void edgeW(float G[16], vec2 f, out float w[16]) {
  float bil[4] = float[4]((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  ivec2 inn[4] = ivec2[4](ivec2(1, 1), ivec2(2, 1), ivec2(1, 2), ivec2(2, 2));
  float a = 0.0, b = 0.0, c = 0.0;
  for (int q = 0; q < 4; q++) {
    int i = inn[q].x, j = inn[q].y;
    float gx = 0.5 * (G[j * 4 + i + 1] - G[j * 4 + i - 1]), gy = 0.5 * (G[(j + 1) * 4 + i] - G[(j - 1) * 4 + i]);
    a += bil[q] * gx * gx; b += bil[q] * gx * gy; c += bil[q] * gy * gy;
  }
  float tr = 0.5 * (a + c), dd = sqrt(0.25 * (a - c) * (a - c) + b * b), l1 = tr + dd, l2 = tr - dd;
  vec2 n = abs(b) > 1e-6 ? vec2(b, l1 - a) : (a >= c ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  n /= max(length(n), 1e-9);
  float A = (l1 - l2) / (l1 + l2 + 1e-6) * apSm(${flt(EDGE.e0)}, ${flt(EDGE.e1)}, sqrt(max(l1, 0.0))), sum = 0.0;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i) - 1.0 - f.x, float(j) - 1.0 - f.y);
    float al = -n.y * o.x + n.x * o.y, ac = n.x * o.x + n.y * o.y;
    w[j * 4 + i] = exp(-al * al * ${flt(+(0.5 / EDGE.along ** 2).toFixed(5))} - ac * ac * ${flt(+(0.5 / EDGE.across ** 2).toFixed(5))});
    sum += w[j * 4 + i];
  }
  for (int q = 0; q < 16; q++) w[q] *= A / sum;
  for (int q = 0; q < 4; q++) w[inn[q].y * 4 + inn[q].x] += (1.0 - A) * bil[q];
}
`;

const OVER_FS = `${HEAD}${RECS}
uniform sampler2D uTab;
uniform sampler2D uApA; // (the aerial perspective by ray: APRAY_FS)
uniform sampler2D uApB;
uniform sampler2D uApC;
${LOOKUP}${RINGSH}${APCODE}
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
${'uniform sampler2D uSnap;'}
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
${EDGEUP}
${AURORA_GLSL}
float aurSm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
// the auroras in the sky seen from inside the air (aurora.js): the way through their shell (h0 +- 2 hw over the 1-bar level, the
// ball's own surface stopping it) in twelve steps, each its curtains' glow by height (the foot pink, the top violet) on the night
// side; light in 0..255, laid behind the air like anything else in the sky
vec3 auroraSky(float dx, float dy, ivec2 P) {
  if (U_AUR0.w <= 0.0) return vec3(0.0);
  vec3 dv = normalize(U_CAMF.xyz + dx * U_CAMR.xyz + dy * U_CAMU.xyz), O = U_EYE.xyz;
  float R = U_HZM.z, h0 = U_AUR2.w, hw = U_AUR3.w, r1 = R + h0 + 4.0 * hw;
  float b = dot(O, dv), oo = dot(O, O), D1 = b * b - (oo - r1 * r1);
  if (D1 <= 0.0) return vec3(0.0);
  float t1 = -b + sqrt(D1), t0 = max(0.0, -b - sqrt(D1)), D0 = b * b - (oo - R * R);
  if (D0 > 0.0 && -b - sqrt(D0) > 0.0) t1 = min(t1, -b - sqrt(D0));
  if (t1 <= t0) return vec3(0.0);
  float ds = (t1 - t0) / 12.0, j = fract(52.9829189 * fract(0.06711056 * float(P.x) + 0.00583715 * float(P.y)));
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    vec3 p = O + dv * (t0 + (float(i) + j) * ds);
    float pl = length(p), z = (pl - R - h0) / hw;
    if (z < -1.2 || z > 4.0) continue;
    vec3 pn = p / pl;
    float e = auroraAt(pn, U_AUR0, U_AUR1, 1.0);
    if (e <= 0.002) continue;
    float night = 0.08 + 0.92 * aurSm(0.15, -0.15, dot(pn, U_LB.xyz));
    acc += mix(U_AUR2.xyz, U_AUR3.xyz, clamp(0.25 + 0.3 * z, 0.0, 1.0)) * (e * night * (z < 0.0 ? exp(-4.84 * z * z) : exp(-0.9 * z))); // (aurora.js curtainProfile)
  }
  vec3 c = acc * (1.4 * ds / hw);
  return c / (1.0 + max(c.r, max(c.g, c.b)) / 175.0); // (bright curtains held under white, their hue kept)
}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  float dep = zDecode(texelFetch(uBaseZ, P, 0)), dep0 = dep;
  vec2 px = vec2(P) + 0.5;
  float dx = (px.x - U_GRID3.x) / U_GRID.w, dy = -(px.y - U_GRID3.y) / U_GRID.w, ln = sqrt(1.0 + dx * dx + dy * dy);
  float fade = U_FADE.x;
  // (the auroras: only where nothing is drawn, the sky; as much as the painted sphere has gone, which draws its own)
  if (dep0 <= 0.0 && U_AUR0.w > 0.0 && fade < 1.0) base.rgb = min(vec3(1.0), base.rgb + floor(auroraSky(dx, dy, P) * (1.0 - fade)) / 255.0);
  // (the painted sphere is the decks seen from afar, not something in front of them or behind: where it's drawn the air is laid on as where nothing is; crossfaded below)
  if (fade > 0.0 && dep > 0.0) {
    vec3 dv = vec3(1.0, dx, dy);
    float a = dot(dv, dv), bq = U_SPH.x * dv.x + U_SPH.y * dv.y + U_SPH.z * dv.z, disc = bq * bq - a * U_SPH.w;
    if (disc >= 0.0) { float tt = (-bq - sqrt(disc)) / a; if (tt > 0.0 && dep * tt * 1000.0 < 1.0 + 1e-4) dep = 0.0; }
  }
  ivec2 r00, r10, r01, r11; vec2 f;
  raysAt(px, r00, r10, r01, r11, f);
  float w00 = (1.0 - f.x) * (1.0 - f.y), w10 = f.x * (1.0 - f.y), w01 = (1.0 - f.x) * f.y, w11 = f.x * f.y;
  float T = 0.0, bgK = 0.0, outDep = dep;
  vec3 L = vec3(0.0);
  // (card: the aerial perspective by ray, as the march's light is: what gets through, what the clear air scatters in, and what it lets through of the march's light)
  bool apOn = U_AP0.w > 0.0;
  vec3 apT = vec3(1.0), apL = vec3(0.0), apTl = vec3(1.0);
  float s = dep > 0.0 ? ln / (dep * 1000.0) : 1e30;
  // (beyond every ray's end, nothing drawn or the rings and the stars past the air: the rays' ends between them, by weights that follow an edge where the rays round it differ)
  bool beyond = dep <= 0.0 || s >= max(max(tEndOf(r00), tEndOf(r10)), max(tEndOf(r01), tEndOf(r11)));
  if (beyond) {
    RayV v0 = rayV(r00, apOn), v1 = rayV(r10, apOn), v2 = rayV(r01, apOn), v3 = rayV(r11, apOn);
    float g0 = edgeGuide(v0), g1 = edgeGuide(v1), g2 = edgeGuide(v2), g3 = edgeGuide(v3);
    float wb[16];
    bool steer = false;
    if (U_AP4.w > 0.5 && max(max(g0, g1), max(g2, g3)) - min(min(g0, g1), min(g2, g3)) > ${flt(EDGE.trigger)}) {
      // (an edge between the four: the twelve round them by their guides alone, the weights along the edge)
      ivec2 nb = ivec2(int(U_GRID.x + 0.5), int(U_GRID.y + 0.5));
      float G[16];
      for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
        int q = j * 4 + i;
        G[q] = q == 5 ? g0 : q == 6 ? g1 : q == 9 ? g2 : q == 10 ? g3 : guideAt(clamp(r00 + ivec2(i - 1, j - 1), ivec2(0), nb - 1), apOn);
      }
      edgeW(G, f, wb);
      steer = true;
      for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
        int q = j * 4 + i;
        if (q == 5 || q == 6 || q == 9 || q == 10 || wb[q] < 0.004) continue; // (the outer rays read again only where they count)
        addRay(rayV(clamp(r00 + ivec2(i - 1, j - 1), ivec2(0), nb - 1), apOn), wb[q], T, L, bgK, apT, apL, apTl);
      }
    }
    addRay(v0, steer ? wb[5] : w00, T, L, bgK, apT, apL, apTl); addRay(v1, steer ? wb[6] : w10, T, L, bgK, apT, apL, apTl);
    addRay(v2, steer ? wb[9] : w01, T, L, bgK, apT, apL, apTl); addRay(v3, steer ? wb[10] : w11, T, L, bgK, apT, apL, apTl);
    if (steer) { float ws = 0.0; for (int q = 0; q < 16; q++) ws += q == 5 || q == 6 || q == 9 || q == 10 || wb[q] >= 0.004 ? wb[q] : 0.0; float k = 1.0 / ws; T *= k; L *= k; bgK *= k; apT = 1.0 + (apT - 1.0) * k; apL *= k; apTl = 1.0 + (apTl - 1.0) * k; } // (the weights left out given back)
    if (dep <= 0.0) {
      if (T > 0.999 && bgK > 0.999 && L.r + L.g + L.b < 0.05 && (!apOn || (apL.r + apL.g + apL.b < 0.05 && apT.g > 0.995))) {
        // (no air on the way)
        vec3 c0 = floor(base.rgb * 255.0 + 0.5);
        if (fade > 0.0 && dep0 > 0.0) outDep = 0.0;
        oColor = vec4(c0 / 255.0, base.a); oDepth = zEncode(outDep); return;
      }
      if (T < 0.12) {
        // (where it's half hidden, as the depth holds it: 1/z, z along the view, the ray's own way slanting out)
        ivec2 rn = f.y <= 0.5 ? (f.x <= 0.5 ? r00 : r10) : (f.x <= 0.5 ? r01 : r11);
        float hf = halfOf(rn);
        if (hf > 0.0) outDep = ln / (hf * 1000.0);
      }
    }
  } else {
    // something drawn inside the air: the air up to it, along this pixel's own way
    for (int q = 0; q < 4; q++) {
      ivec2 r = q == 0 ? r00 : q == 1 ? r10 : q == 2 ? r01 : r11;
      float w = q == 0 ? w00 : q == 1 ? w10 : q == 2 ? w01 : w11;
      if (w <= 0.0) continue;
      Air a = alongRay(r, s);
      bool past = s >= tEndOf(r);
      T += a.T * w; L += a.L * w; bgK += (past ? a.bg : 1.0) * w;
    }
    // (the clear air up to it along its own way; the march's light before it as from half way)
    if (apOn) apWay(normalize(U_CAMF.xyz + U_CAMR.xyz * dx + U_CAMU.xyz * dy), s, s, ivec2(0), false, apT, apL, apTl);
  }
  float Tb = T * bgK;
  vec3 c = L;
  if (apOn) {
    // (the march's light dimmed by what the clear air lets through from where along the way it comes (the rays' pass), or as from half way to a ship; what is beyond, the rings
    // and the stars, dimmed and reddened by the whole way's optical depth; the clear air's own light added, rolled off toward white (giant-scale.js softKnee))
    c = L * apTl + apKnee(apL);
    if (Tb > 0.001) c += Tb * apT * floor(base.rgb * 255.0 + 0.5);
  } else if (Tb > 0.001) c += Tb * floor(base.rgb * 255.0 + 0.5);
  c = floor(clamp(c, 0.0, 255.0));
  if (fade > 0.0) c = floor(c * (1.0 - fade) + floor(base.rgb * 255.0 + 0.5) * fade);
  oColor = vec4(c / 255.0, base.a);
  oDepth = zEncode(outDep);
}`;

/**
 * The air's fog map (card only, docs/air-occlusion/README.md; gpu-air.js FOG): one fragment a ray and a distance, every FOG.stride-th ray each way, the distances side by side (texel x = k nf + i). What the air before the point s km
 * along ray (i, j) lets through and scatters in: the march's steps up to it (alongRay, the same records the over pass reads) and the clear air's aerial perspective up to it (apWay), combined as the over
 * pass combines them for something drawn in the air; crossfaded away as the painted sphere takes over high up (U_FADE), as the over pass does.
 */
export const FOGMAP_FS = `${HEAD}${RECS}
uniform sampler2D uTab;
${LOOKUP}${RINGSH}${APCODE.replace(`#define AP_N ${AP.steps}`, `#define AP_N ${FOG.apSteps}`)}
layout(location = 0) out vec4 oL;
layout(location = 1) out vec4 oT;
float fmKnee(float x) { float r = 255.0 - ${flt(AP.knee)}; return x <= ${flt(AP.knee)} ? x : ${flt(AP.knee)} + r * (1.0 - exp(-(x - ${flt(AP.knee)}) / r)); }
vec3 fmKnee(vec3 c) { float m = max(c.r, max(c.g, c.b)); return m <= ${flt(AP.knee)} ? c : c * (fmKnee(m) / m); }
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), nb = ivec2(int(U_GRID.x + 0.5), int(U_GRID.y + 0.5));
  int nf = (nb.x + ${FOG.stride - 1}) / ${FOG.stride}, k = P.x / nf;
  ivec2 r = min(ivec2(P.x - k * nf, P.y) * ${FOG.stride}, nb - 1); // (every ${FOG.stride}nd ray each way, the last one kept)
  float s = ${flt(FOG.s0)} * exp(float(k) * ${flt(+FOG_LR.toFixed(7))});
  // (the ray's own way: its pixel's middle, as raysAt has the rays)
  vec2 px = (vec2(r) + 0.5) * U_GRID.z;
  float dx = (px.x - U_GRID3.x) / U_GRID.w, dy = -(px.y - U_GRID3.y) / U_GRID.w;
  Air a = alongRay(r, s);
  float bg = s >= tEndOf(r) ? a.bg : 1.0;
  vec3 apT = vec3(1.0), apL = vec3(0.0), apTl = vec3(1.0);
  if (U_AP0.w > 0.0) apWay(normalize(U_CAMF.xyz + U_CAMR.xyz * dx + U_CAMU.xyz * dy), s, s, ivec2(0), false, apT, apL, apTl);
  vec3 T = a.T * bg * apT, L = U_AP0.w > 0.0 ? a.L * apTl + fmKnee(apL) : a.L;
  float fade = U_FADE.x;
  oL = vec4(clamp(L * (1.0 - fade), 0.0, 255.0), 1.0);
  oT = vec4(clamp(mix(T, vec3(1.0), fade), 0.0, 1.0), 1.0);
}`;

/** The bolts: each segment of a bolt's channels a quad over the frame (instanced), its coverage a soft line, blended over the frame's color only. */
export const BOLT_VS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSeg;     // 4096 x 2 RGBA32F: x0 y0 x1 y1 / a wide far 0
uniform vec4 uV;            // the frame's width, height, the pixel scale (the picture's width over 320), the pad in pixels
flat out vec4 vA;           // x0 y0 x1 y1
flat out vec4 vB;           // a wide far scale
out vec2 vP;
void main() {
  vec4 a = texelFetch(uSeg, ivec2(gl_InstanceID, 0), 0), b = texelFetch(uSeg, ivec2(gl_InstanceID, 1), 0);
  vec2 p0 = a.xy, p1 = a.zw, dv = p1 - p0;
  float len = length(dv);
  vec2 dir = len > 1e-4 ? dv / len : vec2(1.0, 0.0), nrm = vec2(-dir.y, dir.x);
  float pad = uV.w;
  int id = gl_VertexID % 6;
  // two triangles over the segment's box, widened by the pad every way
  vec2 uv = vec2((id == 1 || id == 4 || id == 5) ? 1.0 : 0.0, (id == 2 || id == 3 || id == 5) ? 1.0 : 0.0);
  vec2 q = p0 - dir * pad + dir * (len + 2.0 * pad) * uv.x + nrm * pad * (uv.y * 2.0 - 1.0);
  vA = a; vB = vec4(b.xy, b.z, uV.z); vP = q;
  gl_Position = vec4(q.x / uV.x * 2.0 - 1.0, q.y / uV.y * 2.0 - 1.0, 0.0, 1.0);
}`;

export const BOLT_FS = `${HEAD}${RECS}
uniform sampler2D uBaseZ;
${LOOKUP}
flat in vec4 vA;
flat in vec4 vB;
in vec2 vP;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  vec2 p0 = vA.xy, p1 = vA.zw, dv = p1 - p0;
  float l2 = dot(dv, dv), t = l2 > 1e-6 ? clamp(dot(vP - p0, dv) / l2, 0.0, 1.0) : 0.0, d = length(vP - (p0 + dv * t)), sc = vB.w;
  // a pixel wide (the processor's plot), the wide strike a soft halo each side (+-1 px at 0.6/0.4, +-2 at 0.15)
  float core = 1.0 - smoothstep(0.35 * sc, 0.8 * sc, d);
  float halo = vB.y > 0.5 ? max(0.5 * (1.0 - smoothstep(1.0 * sc, 1.7 * sc, d)), 0.15 * (1.0 - smoothstep(1.7 * sc, 2.6 * sc, d))) : 0.0;
  float a = vB.x * min(1.0, core + halo);
  if (a <= 0.004) discard;
  ivec2 P = ivec2(gl_FragCoord.xy);
  float dep = zDecode(texelFetch(uBaseZ, P, 0));
  vec2 px = vec2(P) + 0.5;
  float dx = (px.x - U_GRID3.x) / U_GRID.w, dy = -(px.y - U_GRID3.y) / U_GRID.w, ln = sqrt(1.0 + dx * dx + dy * dy);
  ivec2 r00, r10, r01, r11; vec2 f;
  raysAt(px, r00, r10, r01, r11, f);
  // (behind anything within 2 km, a ship or the station, it is hidden; not the cloud it lights: where the air is too thick to see through, the depth holds its own half-way)
  if (dep > 5e-4) {
    ivec2 rn = f.y <= 0.5 ? (f.x <= 0.5 ? r00 : r10) : (f.x <= 0.5 ? r01 : r11);
    float hf = halfOf(rn), T = (endOf(r00).T * (1.0 - f.x) + endOf(r10).T * f.x) * (1.0 - f.y) + (endOf(r01).T * (1.0 - f.x) + endOf(r11).T * f.x) * f.y;
    bool air = T < 0.12 && hf > 0.0 && abs(dep - ln / (hf * 1000.0)) < 1e-4 * dep;
    if (!air) discard;
  }
  // (and dimmed by the cloud between it and you, by the nearest ray's: 0.25 .. 1)
  ivec2 rr = ivec2(clamp(floor(px / U_GRID.z), vec2(0.0), vec2(U_GRID.x - 1.0, U_GRID.y - 1.0)));
  a *= 0.25 + 0.75 * alongRay(rr, vB.z).T;
  oColor = vec4(vec3(238.0, 230.0, 255.0) / 255.0, a);
  oDepth = vec4(0.0);
}`;

// ───────── the light on a ship or a creature (GPU stage 5f) ─────────
const fl = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
/** The frame block's names and its uniform, for a pass that is not the air's own (the models'). */
export const AIR_DEFS = `${defs()}
uniform vec4 uU[${UI.N}];
`;
/**
 * The air's light at a hull's pixel, in the models' fragment shader: the same point of the air as the march takes (SAMPLE above, one source), asked at the surface point the pixel
 * is (the eye's place and the pixel's depth), with the three things the processor has one sample for at the hull's middle (haze.js lightAt) worked out here for the pixel:
 *   the sun's light through the cloud above the point: AL_STEPS points taken up the star's way over AL_REACH km of the air's scale (each a point of the air, its thickness along the step added),
 *     and past them the tables' own column from where they end (what the march's light has for a point's overhead, haze.js sampleAt), so a lump over this part of the hull and not that one shows;
 *   the glow of the cloud round it: the air's scattered light at the point itself and the mean of what the steps up the star's way scatter, as much as there is cloud there;
 *   the lightning: each bolt's channel a segment in the camera's axes (boltLights), its light falling off by the point's distance from it (exp(-d / flashRange), as the cloud's own does from the eye),
 *     added to the glow (the same scale as the cloud's light, so a bolt as near as the eye is as the processor's) and a little more on the faces toward it; a flash with no channel (sheet lightning) lights as the eye's is.
 * Returns the lamp's own number for a face: what render.js model() calls lam (the star's share, the ambient and the top light), for the face normal n, the star's direction L and the
 * sun0 / amb0 the model has before the air has its say (gov: the model takes its ambient from the air, as the processor's m.amb == null; two: a flat plate lit from either side).
 */
export const AIR_LIGHT = `
#define AL_STEPS ${AIRLIGHT.sunSteps}
#define AL_MAXB ${AIRLIGHT.maxBolts}
#define AL_REACH ${fl(AIRLIGHT.reach)}
#define AL_RANGE ${fl(AIRLIGHT.flashRange)}
#define AL_DIFKNEE ${fl(AIRLIGHT.difKnee)}
#define AL_DIFCAP ${fl(AIRLIGHT.difCap)}
#define AL_AMBSHARE ${fl(AIRLIGHT.ambShare)}
float alSoft(float x) { x = max(x, 0.0); float r = AL_DIFCAP - AL_DIFKNEE; return x <= AL_DIFKNEE ? x : AL_DIFKNEE + r * (1.0 - exp(-(x - AL_DIFKNEE) / r)); }
uniform vec4 uQE[6];          // the eye's place in the air (haze.js propsAt and the star's light share there)
uniform vec4 uAL[${AL_VEC4}];  // the sheet flash; each bolt's ends (camera km) and strength
float airLam(vec2 fc, float iz, vec3 n, vec3 L, float sun0, float amb0, bool gov, bool two) {
  float zk = 1.0 / (iz * 1000.0);
  float dx = (fc.x - U_GRID3.x) / U_GRID.w, dy = -(fc.y - U_GRID3.y) / U_GRID.w;
  vec3 rel = zk * vec3(dx, dy, 1.0), relB = zk * (U_CAMF.xyz + U_CAMR.xyz * dx + U_CAMU.xyz * dy);
  vec3 p = U_EYE.xyz + relB;
  float R = U_HZM.z, k = U_HZT.z, dist = length(rel), pr = length(p);
  for (int m = 0; m < 6; m++) Q[m] = uQE[m];
  setRay(0.0);
  gFlashK = 0.0;
  // the point's own air: the light the cloud scatters there, how thick it is (nothing sampled over the air's top: there it is lit as out in space)
  float w = clamp01((U_RT.x - pr) / 15.0), dif = 0.0, sunF = 1.0;
  if (w > 0.0) {
    // the point's own air (i = -1), then the star's way: the near stretch a step at a time (each point as far from the eye as it is: the finer noise only where it would show), then the column
    // the tables hold from there up. One loop with one call of sampleAt: Direct3D's compiler puts a copy of it (55,000 characters) in at every call it sees (docs/engine/d3d-shaders.md)
    vec3 Ls = U_LB.xyz;
    float reach = AL_REACH * k, total = float((1 << AL_STEPS) - 1), tau = 0.0, colEnd = 0.0;
    vec3 scat = vec3(0.0);
    for (int i = -1; i <= AL_STEPS; i++) {
      float seg = 0.0;
      vec3 q = p;
      float hq = pr - R, dq = dist;
      if (i >= 0) {
        seg = i < AL_STEPS ? reach * float(1 << i) / total : 0.0;
        float st = i < AL_STEPS ? reach * float((1 << i) - 1) / total : reach, mid = st + 0.5 * seg;
        q = p + Ls * mid; hq = length(q) - R; dq = length(relB + Ls * mid);
      }
      sampleAt(q, hq, dq);
      if (i < 0) {
        float sig0 = gSig, lt = sig0 > 0.004 ? 1.0 / sig0 : 0.0;
        vec3 lite = gS * lt;
        dif = alSoft((0.3 * lite.r + 0.5 * lite.g + 0.2 * lite.b) / 160.0) * clamp01((sig0 * w - 0.002) / 0.02);
      } else if (i < AL_STEPS) { tau += gSig * seg; scat += gS * seg; } else colEnd = gCol;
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
    for (int bi = 0; bi < AL_MAXB; bi++) {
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
`;
/** What of the air's own GLSL the models' shader takes: the frame block, the point of the air (sampleAt and what it reads), and the light on a hull's pixel. */
export const AIR_SAMPLE = SAMPLE;

export { MARCH_FS, OVER_FS };
// (the 3D lightning's pass, gpu-lightning-glsl.js, reads the records as the bolts' pass does: the head, the records' samplers and their lookups)
export { HEAD as AIR_HEAD, RECS as AIR_RECS, LOOKUP as AIR_LOOKUP };

// ───────── the wisps round the eye (stage 5) ─────────
/** Each a quad along its streak (instanced): soft across, fading at its ends, hidden behind what is drawn nearer. */
export const WISP_VS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uSeg;   // (n x 2 RGBA32F) head x y z (camera m), half-width; tail x y z, strength
uniform vec4 uV;          // the frame's width, height, the focal length (px), 0
uniform vec4 uC;          // the picture's middle
out vec2 vUV;
flat out float vA;
flat out float vZ;
flat out vec2 vK;         // its shade and its own noise
void main() {
  vec4 a = texelFetch(uSeg, ivec2(gl_InstanceID, 0), 0), b = texelFetch(uSeg, ivec2(gl_InstanceID, 1), 0);
  vec3 p0 = a.xyz, p1 = b.xyz;
  const float near = 1.0;
  if (p0.z < near && p1.z < near) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); vUV = vec2(0.0); vA = 0.0; vZ = 0.0; return; }
  if (p0.z < near) p0 = mix(p1, p0, (p1.z - near) / (p1.z - p0.z));
  if (p1.z < near) p1 = mix(p0, p1, (p0.z - near) / (p0.z - p1.z));
  float F = uV.z;
  vec2 s0 = vec2(uC.x + F * p0.x / p0.z, uC.y - F * p0.y / p0.z), s1 = vec2(uC.x + F * p1.x / p1.z, uC.y - F * p1.y / p1.z), dv = s1 - s0;
  float len = length(dv), z = 0.5 * (p0.z + p1.z), w = F * a.w / z;
  // (never thinner than a pixel: fainter instead, so a fine thread does not sparkle)
  float wp = clamp(w, 0.75, 0.09 * uV.x), k = min(1.0, w / 0.75);
  vec2 dir = len > 1e-3 ? dv / len : vec2(1.0, 0.0), nrm = vec2(-dir.y, dir.x);
  int id = gl_VertexID % 6;
  vec2 uv = vec2((id == 1 || id == 4 || id == 5) ? 1.0 : 0.0, (id == 2 || id == 3 || id == 5) ? 1.0 : 0.0);
  vec2 q = s0 - dir * wp + dir * (len + 2.0 * wp) * uv.x + nrm * wp * (uv.y * 2.0 - 1.0);
  vUV = vec2(uv.x, uv.y * 2.0 - 1.0);
  float id1 = float(gl_InstanceID);
  vK = vec2(0.7 + 0.55 * fract(id1 * 0.618034), fract(id1 * 0.754877) * 40.0);
  // (a streak drawn out long is spread thinner)
  vA = b.w * k * min(1.0, 0.25 + 6.0 * wp / (len + 6.0 * wp));
  vZ = z;
  gl_Position = vec4(q.x / uV.x * 2.0 - 1.0, q.y / uV.y * 2.0 - 1.0, 0.0, 1.0);
}`;
export const WISP_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBaseZ;
uniform vec3 uTint;       // the light on them
in vec2 vUV;
flat in float vA;
flat in float vZ;
flat in vec2 vK;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  float x = vUV.y, e = 1.0 - x * x, t = vUV.x * (1.0 - vUV.x) * 4.0;
  // (ragged along and across, so a thread and not a line)
  float n1 = 0.5 + 0.5 * sin(vUV.x * 11.0 + vK.y + 2.0 * sin(vUV.x * 5.0 + vK.y * 1.7)), bend = 0.35 * sin(vUV.x * 4.0 + vK.y * 2.3);
  float x2 = clamp((x - bend * (1.0 - x * x)) * 1.1, -1.0, 1.0), e2 = 1.0 - x2 * x2;
  float a = vA * e2 * e2 * sqrt(max(t, 0.0)) * (0.35 + 0.65 * n1);
  if (a <= 0.004) discard;
  float dep = zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0));
  if (dep * vZ > 1.0) discard; // (behind something drawn: a ship, the station)
  oColor = vec4(clamp(uTint * vK.x, 0.0, 1.0), a);
  oDepth = vec4(0.0);
}`;
