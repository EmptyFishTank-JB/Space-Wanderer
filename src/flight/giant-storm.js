// A giant's storms as real storms (card only; the owner, 2026-12-31, on Mavis 1102's great storm on the system map: "shows as a spiral... It looks like a swirl that was
// just overlaid on the planet surface"; docs/giant-storms/README.md). The processor's face drew each vortex as a wall, an eye and log-spiral arms laid over the bands
// (giantflow.js vortexAt, greatFace): a hurricane's look, which on a giant only the polar cyclone clusters have. Here a storm is an oval vortex the bands flow round:
//
// - The flow. Outside its oval the streamlines are bent round it as the flow past an obstacle is, the far-field streamline through a point the one at Y (1 - 1/rho^2)
//   (rho the point's distance in the oval's own axes, Y its distance across the flow): the bands' label (chi) is read at that latitude, so they part round the storm,
//   crowd past its flanks and close again behind it (a band does not run through it). Inside, the air is the storm's own: its band's, turning.
// - Its kind (stormKind): a white oval (an anticyclone of the bright zones, Jupiter's ovals), a red oval (Jupiter's Great Red Spot: a brick-red core, a pale collar, a
//   darker rim; Mavis 1102's great storm and a gas giant's great storm), a dark spot (Neptune's Great Dark Spot: a deep dark oval with bright companion clouds on its
//   equatorward edge; an ice giant's storms), a cyclone (a folded, filamentary region, lumpy and chaotic, no clean edge: a gas giant's own storm where it turns the
//   cyclonic way). The colors come from the storm's own band (the field's colors by streamline): its mean, its lightest and darkest fifths, the weather's pale edge and
//   dark trough: a core, a darker ring inside its edge, a pale collar round it fading into the band. Inside, arcs of its turning flow (noise on
//   circles round its middle, fine across its radius, long round it, turned with its rings by each phase's age as giantflow.js turns the billows in a vortex).
// - Its wake. On the flank where the shear past it is strongest a turbulent wake streams downstream for several of its lengths: noise carried downstream at the flank's
//   speed relative to the storm (the field's two phases, so it flows with no reset), domain-warped into curls, folding the bands' label into filaments and eddies. A
//   shear collar of the same turbulence, weaker, round its edge. A cyclone is all turbulence inside.
// - Convective white puffs (thresholded noise, two sizes) round its edge and in the near wake; a dark spot's companions bunched on one side.
// - Lit as the bands are (the same shade(): the terminator, the limb, the haze), its relief a dome (an anticyclone's tops stand high) or a hollow (a dark spot is a hole).
// Every octave is faded by the pixel's footprint (under three pixels it goes, as the billows do), so nothing shimmers (the ripple fix, giant-lod.js).
//
// The storms' places and sizes are the weather's (atmosphere.js, greatstorm.js: the vortices giantflow.js makes), so the lightning and the storm finder's rings
// sit on them. The block carries one more vec4 a vortex (gpu-giant.js STORM_AT): [kind, the wake's speed (km/s, signed: + east), its side (+1 north), a hash].
// STORM_GLSL is the card's; the float64 twin (stormCard, for giantflow.js unlitAt) paints the system map's giants the same way (giant-mapface.js).
import { NL } from './giantflow.js';
import { GREAT_ASPECT } from './greatstorm.js';
import { vn3Js } from './giant-lod.js';

const TAU = Math.PI * 2;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrap = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);

/** The kinds. */
export const KIND = { WHITE: 0, RED: 1, DARK: 2, CYCLONE: 3 };
/** A vortex's semi-axes in its widths (east, measured along the ground; north): a great storm 1.45 : 1 (the Great Red Spot's), the rest about 1.5 : 1. */
export const stormAxes = (kind, great) => (great ? [1.45, 1.0] : kind === KIND.CYCLONE ? [1.3, 0.9] : [1.25, 0.85]);
/** How far round its edge the oval wanders (in its radius): a little for an oval, a lot for a cyclone. */
export const FUZZ = [0.07, 0.07, 0.08, 0.22];
/** The wake's reach downstream (oval lengths), its offset onto the flank and its half-width (and how it widens), in the oval's axes. */
/** (a great storm's and a weather's storm's; a small oval's half) */
export const WAKE = { reach: 7, side: 0.6, half: 0.55, spread: 0.16 };
/** How far the turbulence folds the bands' label, in the oval's minor axis (the wake's filaments and eddies). */
export const STORM_FOLD = 2.4;
/** The relief: how high an anticyclone's dome stands, how deep a dark spot's hollow is, a cyclone's, as the old wall's units (giantflow.js hvV). */
const DOME = [6, 6, -6, -2];

const h01 = (x) => { let h = Math.imul((x * 1e4) | 0, 374761393) ^ 0x5bd1e995; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Whether a vortex turns the anticyclonic way (clockwise seen from above in the north: windMS < 0 there). */
const anticyclonic = (v) => v.sgn * (v.lat < 0 ? -1 : 1) < 0;
/**
 * A vortex's kind: on an ice giant every storm a dark spot (its small ovals white); on a gas giant the great storm a red oval, the weather's storm a white oval where it
 * turns the anticyclonic way and a cyclone where not, the seeded ovals white (one in five a brown one).
 */
export function stormKind(v, ice) {
  if (v.kind != null) return v.kind; // (a lifecycle storm's own: storm-life.js)
  if (v.great) return ice ? KIND.DARK : KIND.RED;
  if (v.main) return ice ? KIND.DARK : anticyclonic(v) ? KIND.WHITE : KIND.CYCLONE;
  return !ice && h01(v.lon0) < 0.2 ? KIND.RED : KIND.WHITE;
}
/** The jets' east wind (m/s) at a latitude, from the field's table. */
const uAt = (GF, lat) => { const f = Math.max(0, Math.min(NL - 1.001, (lat / Math.PI + 0.5) * (NL - 1))), i = f | 0; return GF.U[i] + (GF.U[i + 1] - GF.U[i]) * (f - i); };
/**
 * A vortex's wake: the flank where the jets shear past it hardest ({ side: +1 north, -1 south }) and the speed the air streams past it there (km/s, + east), its
 * wake streaming that way. Between 5 and 120 m/s.
 */
export function stormWake(GF, v, kind) {
  const ay = stormAxes(kind, !!v.great)[1], uc = uAt(GF, v.lat), un = uAt(GF, v.lat + 1.2 * ay * v.w) - uc, us = uAt(GF, v.lat - 1.2 * ay * v.w) - uc;
  const side = Math.abs(un) >= Math.abs(us) ? 1 : -1, rel = side > 0 ? un : us, sp = Math.max(5, Math.min(120, Math.abs(rel))) * ((GF.W && GF.W.flowK) ?? 1);
  return { side, kms: (rel < 0 ? -1 : 1) * sp * 1e-3 };
}
/** The block's vec4 for a vortex (gpu-giant.js STORM_AT): [kind, the wake's speed km/s (signed), its side, a hash 0..1]. */
export function stormVec4(GF, v) {
  const kind = stormKind(v, !!GF.ice), W = stormWake(GF, v, kind);
  return [kind, W.kms, W.side, v.hash ?? h01(v.lon0 + v.lat * 7.1)];
}
/** The vec4s of a frame's vortices: the card's frame's (giantflow.js cardFrame: the storms as their lives have them) worked out once a frame, else the field's. */
export function vecsOf(GF, FR) {
  if (!FR || !FR.cardFrame) return stormVecs(GF);
  if (!FR.csp) FR.csp = FR.vs.map((F) => stormVec4(GF, F.v));
  return FR.csp;
}
/** How much a vortex's flow bends the bands: as strong as its life (k), a plume still mostly an outbreak (ob) hardly a vortex yet. */
export const lifeDefl = (v) => (v.k ?? 1) * (1 - 0.7 * (v.ob ?? 0));

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
/**
 * GLSL ES 3.00, for gpu-giant-glsl.js (after palAt; needs vn3, the block, uTab, gR, gSeed, gNrm): stormP (a vortex's vec4), stormAxes, chiAt (the bands'
 * label at a latitude), stormDefl (a vortex's bend of the streamlines: the latitude to read the label at, as an offset), stormShape (the oval's fuzzed radius, its axes'
 * coordinates, the dome, the collar's churn), stormTurb (the wake's and the collar's turbulence, the puffs and the inner arcs, from the phases) and stormColor (the storm's own colors
 * over the band's, the puffs).
 */
export const STORM_GLSL = `
const float SK_WHITE = ${f(KIND.WHITE)}, SK_RED = ${f(KIND.RED)}, SK_DARK = ${f(KIND.DARK)}, SK_CYC = ${f(KIND.CYCLONE)};
const float STORM_FOLD = ${f(STORM_FOLD)};
const float WAKE_REACH = ${f(WAKE.reach)}, WAKE_SIDE = ${f(WAKE.side)}, WAKE_HALF = ${f(WAKE.half)}, WAKE_SPREAD = ${f(WAKE.spread)};
vec4 stormP(int q) { return uG[STORM_AT + q]; }
vec2 stormAxes(float kind, float great) { return great > 0.0 ? vec2(1.45, 1.0) : kind > 2.5 ? vec2(1.3, 0.9) : vec2(1.25, 0.85); }
float stormFuzzK(float kind) { return kind > 2.5 ? ${f(FUZZ[3])} : kind > 1.5 ? ${f(FUZZ[2])} : ${f(FUZZ[0])}; }
float stormDomeK(float kind) { return kind > 2.5 ? ${f(DOME[3])} : kind > 1.5 ? ${f(DOME[2])} : ${f(DOME[0])}; }
float chiAt(float lat) {
  float fi = clamp((lat / PI + 0.5) * float(NL - 1), 0.0, float(NL - 1) - 1.001);
  int i = int(fi);
  return mix(texelFetch(uTab, ivec2(i, 0), 0).x, texelFetch(uTab, ivec2(i + 1, 0), 0).x, fi - float(i));
}
// (the latitude offset the flow past vortex v gives a point (E, N) of its widths away: the far-field streamline's, tapered off by 6 of its radii; inside it, its own latitude)
float stormDefl(Vort v, float kind, float E, float N) {
  vec2 ab = stormAxes(kind, v.great);
  float X = E / ab.x, Y = N / ab.y, p2 = X * X + Y * Y;
  if (p2 > 36.0) return 0.0;
  return -Y * ab.y * v.w / max(p2, 1.0) * smth(6.0, 2.5, sqrt(p2)) * v.lifeK * (1.0 - 0.7 * v.obK); // (as strong as its life: storm-life.js)
}
// (the oval at (E, N) of its widths: sr its radius fuzzed (1 at its edge), X, Y in its axes, the dome (1 in the middle, 0 past its edge), the collar's churn (0..1))
void stormShape(Vort v, vec4 sp, float E, float N, out float sr, out float X, out float Y, out float dome, out float ring) {
  vec2 ab = stormAxes(sp.x, v.great);
  X = E / ab.x; Y = N / ab.y;
  float r = sqrt(X * X + Y * Y);
  // (past 2.1 of its radii nothing of its shape shows, however its edge wanders (22% at most): no noise there; the wake needs only X and Y)
  if (r > 2.1) { sr = 9.0; dome = 0.0; ring = 0.0; return; }
  sr = r * (1.0 + stormFuzzK(sp.x) * 2.0 * (vn3(vec3(X * 1.7 + sp.w * 91.0, Y * 1.7, sp.w * 37.0), gSeed + 61) - 0.5));
  dome = smth(1.05, 0.2, sr) * v.lifeK;
  ring = smth(0.88, 1.02, sr) * smth(1.6, 1.08, sr) * v.lifeK; // (fading into the band as it dies: storm-life.js)
}
// (the turbulence, the puffs and the inner flow round vortex v, kmPx km a 320-wide pixel: T the label's fold (-0.5..0.5-ish), tw the turbulence's weight, pf the puffs
// 0..1, it the arcs of its turning flow inside (-0.5..0.5, turned as one by each phase's age))
void stormTurb(Vort v, vec4 sp, float E, float N, float sr, float X, float Y, float ring, float kmPx, out float T, out float tw, out float pf, out float it) {
  vec2 ab = stormAxes(sp.x, v.great);
  float dir = sp.y < 0.0 ? -1.0 : 1.0, Xd = X * dir, cyc = sp.x > 2.5 ? 1.0 : 0.0, dark = sp.x > 1.5 && sp.x < 2.5 ? 1.0 : 0.0;
  float hw = WAKE_HALF + WAKE_SPREAD * max(Xd, 0.0), yy = (Y - sp.z * WAKE_SIDE) / hw;
  float reach = v.great > 0.0 || v.mainK > 0.5 ? WAKE_REACH : 0.5 * WAKE_REACH; // (a small oval's wake short)
  float wk = smth(-0.3, 0.8, Xd) * smth(reach, 0.35 * reach, Xd) * exp(-yy * yy) * smth(0.95, 1.2, sr) * (1.0 - 0.5 * dark);
  tw = max(wk, ring * (0.12 + 0.3 * smth(-0.6, 0.9, Xd)));
  if (cyc > 0.0) tw = max(tw, smth(1.15, 0.7, sr));
  float eq = v.lat < 0.0 ? 1.0 : -1.0; // (equatorward: a dark spot's companions)
  float pw = ring * (dark > 0.0 ? (Y * eq > 0.0 ? 1.3 : 0.15) : sp.x < 0.5 ? 0.35 : 0.6) + wk * smth(6.0, 0.8, Xd) * (dark > 0.0 ? 0.3 : 1.2) + 0.7 * cyc * smth(1.1, 0.8, sr);
  float iw = cyc > 0.0 ? 0.0 : smth(1.15, 0.9, sr);
  // (as strong as its life; a newborn outbreak's bright puffs all over it: storm-life.js)
  tw *= v.lifeK; iw *= v.lifeK; pw = pw * v.lifeK + v.obK * 1.6 * smth(1.3, 0.2, sr);
  T = 0.0; pf = 0.0; it = 0.0;
  if (tw + pw + iw < 0.003) return;
  float wR = v.w * gR, Le = 0.5 * ab.y * wR, Lp = 0.13 * ab.y * wR, La = 0.09 * ab.y * wR, cut = kmPx * 3.0;
  float wa = clamp01(La / cut - 1.0), th0 = atan(Y, X);
  vec2 Pk = vec2(E, N) * wR;
  float ws = 0.0;
  for (int q = 0; q < 2; q++) {
    vec4 P = uG[q == 0 ? H_PH0 : H_PH1];
    if (P.y < 0.02) continue; // (a phase fading in or out under 2%: not worth its noise)
    vec3 o = vec3(P.z, P.w, 0.0) * 0.37;
    if (iw * wa > 0.0) {
      float th = th0 - v.om0 * 0.7 * P.x; // (turned as one: a turn falling off with the radius would wind the arcs into a spiral over the phase's life)
      float rc = 1.6 * smth(0.0, 0.4, sr); // (the circle shrunk to a point at its middle: no pinch there)
      it += P.y * (vn3(vec3(cos(th) * rc, sin(th) * rc, sr / 0.09) + o, gSeed + 68) - 0.5);
    }
    if (tw + pw < 0.003) { ws += P.y; continue; }
    // (carried downstream at the flank's speed for the phase's age, fresh noise each phase's life; drawn out 2.2 times along the flow)
    vec2 s = vec2((Pk.x - sp.y * P.x) / 2.2, Pk.y);
    float w1 = vn3(vec3(s / Le, 0.0) + o, gSeed + 62) - 0.5, w2 = vn3(vec3(s / Le, 0.0) + o + vec3(5.2, 1.3, 7.7), gSeed + 63) - 0.5;
    vec2 sw = s + vec2(w1, w2) * Le * 1.6;
    float t = 0.0, l = Le * 0.5, a = 0.6;
    for (int o2 = 0; o2 < 2; o2++) { float wq = clamp01(l / cut - 1.0); if (wq > 0.0) t += wq * a * (vn3(vec3(sw / l, float(o2) * 17.0) + o, gSeed + 64 + o2) - 0.5); l *= 0.5; a *= 0.6; }
    float p = 0.0, lp = Lp * 2.0;
    for (int o2 = 0; o2 < 2; o2++) { float wq = clamp01(lp / cut - 1.0); if (wq > 0.0) p = max(p, wq * smth(0.6, 0.8, vn3(vec3(sw / lp, 3.0 + float(o2) * 11.0) + o, gSeed + 67 + o2))); lp *= 0.5; }
    T += P.y * t; pf += P.y * p; ws += P.y;
  }
  T *= gNrm; it *= gNrm * iw * wa; pf = ws > 0.0 ? clamp01(pf / ws * pw) : 0.0;
}
// (the storm's own colors over the band's (rgb, already lit by its streaks: gk), at the storm's fuzzed radius sr: its core, a darker ring inside its edge, a pale collar
// round it fading into the band, its inner flow's arcs (it); then its puffs)
vec3 stormColor(vec3 rgb, int q, float sr, float pf, float it, float gk, bool bake) {
  if (q < 0) return rgb;
  Vort v = vortex(q);
  vec4 sp = stormP(q);
  vec3 E = uG[H_EDGE].xyz, Tr = uG[H_TROUGH].xyz;
  float inside = smth(1.3, 0.97, sr) * v.lifeK;
  // (a painted storm keeps its paint as its core, Jupiter's red spot; but a dark spot is a hole in the deck, drawn over whatever the paint holds there)
  if (inside > 0.0 && !(bake && (sp.x < 1.5 || sp.x > 2.5)) && sp.x < 2.5) {
    vec4 p0, p1, p2;
    palAt(chiAt(v.lat), p0, p1, p2);
    vec3 m = p0.xyz, L = vec3(p0.w, p1.x, p1.y), D = vec3(p1.z, p1.w, p2.x), core, collar, rim;
    if (sp.x < 0.5) { core = mix(L, E, 0.5); collar = mix(m, D, 0.25); rim = mix(m, D, 0.55); }
    else if (sp.x < 1.5) { core = mix(m, D, 0.82) * vec3(1.1, 0.8, 0.72); collar = mix(L, E, 0.35); rim = D * vec3(0.92, 0.66, 0.6); }
    else { core = mix(D, Tr, 0.6) * 0.48; collar = mix(m, L, 0.4); rim = mix(D, Tr, 0.3) * 0.8; }
    float cw = smth(1.0, 0.25, sr), rw = exp(-((sr - 0.86) / 0.1) * ((sr - 0.86) / 0.1));
    vec3 s = mix(mix(collar, core, cw), rim, rw * 0.4) * (1.0 + 0.28 * it);
    rgb = mix(rgb, s * gk, inside);
  }
  if (sp.x > 2.5) rgb *= 1.0 - 0.1 * smth(1.1, 0.5, sr) * v.lifeK; // (a cyclone's middle a little darker: its folds deeper)
  rgb = mix(rgb, mix(E, vec3(255.0), 0.55) * gk, v.obK * 0.8 * smth(1.2, 0.3, sr)); // (an outbreak's plume: the convection's white tops boiling up, storm-life.js)
  return mix(rgb, E * 1.12, pf * 0.75);
}
`;

// ───────── the twin, in float64 (the system map's face: giant-mapface.js through giantflow.js unlitAt) ─────────
const chiAtJs = (GF, lat) => { const fi = Math.max(0, Math.min(NL - 1.001, (lat / Math.PI + 0.5) * (NL - 1))), i = fi | 0; return GF.chi[i] + (GF.chi[i + 1] - GF.chi[i]) * (fi - i); };
const crAtJs = (GF, lat) => { const fi = Math.max(0, Math.min(NL - 1.001, (lat / Math.PI + 0.5) * (NL - 1))), i = fi | 0; return GF.cr[i] + (GF.cr[i + 1] - GF.cr[i]) * (fi - i); };
const palJs = (GF, chi, q) => { let u = (chi - GF.chi0) * GF.iSpan; u = u < 0 ? 0 : u > GF.pal.length / 10 - 1.001 ? GF.pal.length / 10 - 1.001 : u; const i = u | 0, o = i * 10 + q; return GF.pal[o] + (GF.pal[o + 10] - GF.pal[o]) * (u - i); };
const SP = new Map();
/** A field's vortices' vec4s (stormVec4), kept by field. */
export function stormVecs(GF) {
  let s = SP.get(GF);
  if (!s) { s = GF.vort.map((v) => stormVec4(GF, v)); SP.set(GF, s); if (SP.size > 8) SP.delete(SP.keys().next().value); }
  return s;
}

/** stormDefl's twin: the latitude offset (rad) the flow past vortex v (of kind) gives a point (E, N) of its widths away (E along the ground). */
export function stormDeflJs(v, kind, E, N) {
  const [ax, ay] = stormAxes(kind, !!v.great), X = E / ax, Y = N / ay, p2 = X * X + Y * Y;
  return p2 > 36 ? 0 : ((-Y * ay * v.w) / Math.max(p2, 1)) * smooth(6, 2.5, Math.sqrt(p2)) * lifeDefl(v);
}
/** stormShape's twin: { sr, X, Y, dome, ring }. */
export function stormShapeJs(GF, v, sp, E, N) {
  const [ax, ay] = stormAxes(sp[0], !!v.great), X = E / ax, Y = N / ay, r = Math.hypot(X, Y), k = FUZZ[sp[0] | 0];
  if (r > 2.1) return { sr: 9, X, Y, dome: 0, ring: 0 };
  const sr = r * (1 + k * 2 * (vn3Js(X * 1.7 + sp[3] * 91, Y * 1.7, sp[3] * 37, GF.seed + 61) - 0.5));
  const lk = v.k ?? 1;
  return { sr, X, Y, dome: smooth(1.05, 0.2, sr) * lk, ring: smooth(0.88, 1.02, sr) * smooth(1.6, 1.08, sr) * lk };
}
/** stormTurb's twin: { T, tw, pf, it }. */
export function stormTurbJs(GF, FR, v, sp, E, N, S, kmPx) {
  const [, ay] = stormAxes(sp[0], !!v.great), dir = sp[1] < 0 ? -1 : 1, Xd = S.X * dir, cyc = sp[0] === KIND.CYCLONE ? 1 : 0, dark = sp[0] === KIND.DARK ? 1 : 0;
  const hw = WAKE.half + WAKE.spread * Math.max(Xd, 0), yy = (S.Y - sp[2] * WAKE.side) / hw;
  const reach = v.great || v.main ? WAKE.reach : 0.5 * WAKE.reach;
  const wk = smooth(-0.3, 0.8, Xd) * smooth(reach, 0.35 * reach, Xd) * Math.exp(-yy * yy) * smooth(0.95, 1.2, S.sr) * (1 - 0.5 * dark);
  let tw = Math.max(wk, S.ring * (0.12 + 0.3 * smooth(-0.6, 0.9, Xd)));
  if (cyc) tw = Math.max(tw, smooth(1.15, 0.7, S.sr));
  const eq = v.lat < 0 ? 1 : -1, lk = v.k ?? 1, ob = v.ob ?? 0;
  let pw = S.ring * (dark ? (S.Y * eq > 0 ? 1.3 : 0.15) : sp[0] === KIND.WHITE ? 0.35 : 0.6) + wk * smooth(6, 0.8, Xd) * (dark ? 0.3 : 1.2) + 0.7 * cyc * smooth(1.1, 0.8, S.sr);
  let iw = cyc ? 0 : smooth(1.15, 0.9, S.sr);
  tw *= lk; iw *= lk; pw = pw * lk + ob * 1.6 * smooth(1.3, 0.2, S.sr); // (as the card's: storm-life.js)
  if (tw + pw + iw < 0.003) return { T: 0, tw, pf: 0, it: 0 };
  const wR = v.w * GF.R, Le = 0.5 * ay * wR, Lp = 0.13 * ay * wR, La = 0.09 * ay * wR, cut = kmPx * 3, Px = E * wR, Py = N * wR;
  const wa = clamp01(La / cut - 1), th0 = Math.atan2(S.Y, S.X);
  let T = 0, pf = 0, ws = 0, it = 0;
  for (let q = 0; q < 2; q++) {
    const P = FR.ph[q];
    if (P.w < 0.02) continue;
    const ox = Math.fround(P.ox) * 0.37, oy = Math.fround(P.oy) * 0.37;
    if (iw * wa > 0) { const th = th0 - v.om0 * 0.7 * P.a; const rc = 1.6 * smooth(0, 0.4, S.sr); it += P.w * (vn3Js(Math.cos(th) * rc + ox, Math.sin(th) * rc + oy, S.sr / 0.09, GF.seed + 68) - 0.5); }
    if (tw + pw < 0.003) { ws += P.w; continue; }
    const sx = (Px - sp[1] * P.a) / 2.2, sy = Py;
    const w1 = vn3Js(sx / Le + ox, sy / Le + oy, 0, GF.seed + 62) - 0.5, w2 = vn3Js(sx / Le + ox + 5.2, sy / Le + oy + 1.3, 7.7, GF.seed + 63) - 0.5;
    const wx = sx + w1 * Le * 1.6, wy = sy + w2 * Le * 1.6;
    let t = 0;
    for (let o2 = 0, l = Le * 0.5, a = 0.6; o2 < 2; o2++, l *= 0.5, a *= 0.6) { const wq = clamp01(l / cut - 1); if (wq > 0) t += wq * a * (vn3Js(wx / l + ox, wy / l + oy, o2 * 17, GF.seed + 64 + o2) - 0.5); }
    let p = 0;
    for (let o2 = 0, lp = Lp * 2; o2 < 2; o2++, lp *= 0.5) { const wq = clamp01(lp / cut - 1); if (wq > 0) p = Math.max(p, wq * smooth(0.6, 0.8, vn3Js(wx / lp + ox, wy / lp + oy, 3 + o2 * 11, GF.seed + 67 + o2))); }
    T += P.w * t; pf += P.w * p; ws += P.w;
  }
  return { T: T * FR.nrm, tw, pf: ws > 0 ? clamp01((pf / ws) * pw) : 0, it: it * FR.nrm * iw * wa };
}

/**
 * The card's storms for giantflow.js unlitAt (the system map's face, giant-mapface.js): corner(...) after cornerAt and vortexAt, color(...) after compose. Holds the
 * point's storm between the two calls (one point at a time).
 */
export const stormCard = {
  q: -1, sr: 9, pf: 0, it: 0,
  /** Into the point's values A (giantflow.js cornerAt's): the label bent round the storms instead of the processor's bump, the wake's fold; the eye, wall and arms none. */
  corner(GF, FR, A, bx, by, bz, kmPx) {
    const lat = Math.asin(bz > 1 ? 1 : bz < -1 ? -1 : bz), lon = Math.atan2(by, bx), cl = Math.cos(lat), vs = FR.vs, SPs = vecsOf(GF, FR);
    let dLat = 0, old = 0, q = -1, nr2 = 100; // (the nearest within 10 of its widths, as the card's corner has it: its wake runs that far)
    for (let k = 0; k < vs.length; k++) {
      const F = vs[k], v = F.v, dE = wrap(lon - F.lonC) * cl, dx = dE / ((v.great ? GREAT_ASPECT : 1.5) * v.w), dy = (lat - v.lat) / v.w, r2 = dx * dx + dy * dy;
      if (r2 < nr2) { nr2 = r2; q = k; }
      if (r2 <= 9) old += v.chiK * Math.exp(-r2);
      dLat += stormDeflJs(v, SPs[k][0], dE / v.w, dy);
    }
    A[0] += chiAtJs(GF, lat + dLat) - chiAtJs(GF, lat) - old;
    this.q = q; this.sr = 9; this.pf = 0; this.it = 0;
    let core = 0;
    if (q >= 0) {
      const F = vs[q], v = F.v, sp = SPs[q], E = (wrap(lon - F.lonC) * cl) / v.w, N = (lat - v.lat) / v.w, S = stormShapeJs(GF, v, sp, E, N);
      const Tb = stormTurbJs(GF, FR, v, sp, E, N, S, kmPx);
      A[0] += Tb.tw * Tb.T * STORM_FOLD * stormAxes(sp[0], !!v.great)[1] * v.w * GF.R * crAtJs(GF, lat);
      this.sr = S.sr; this.pf = Tb.pf; this.it = Tb.it;
      A[14] = S.dome;
      core = v.main && GF.look.stormPaint === 'bake' && q === A[8] - 1 ? A[15] : 0;
    } else A[14] = 0;
    A[11] = 0; A[12] = 0; A[13] = 0.5; A[15] = core;
  },
  /** Over compose's color out [r, g, b]: the storm's own colors, its puffs (the point's values A, kmPx km a pixel). */
  color(GF, FR, A, out, kmPx) {
    const q = this.q;
    if (q < 0) return out;
    const v = FR.vs[q].v, sp = vecsOf(GF, FR)[q], E = GF.edge, Tr = GF.trough, sr = this.sr, bake = A[15] > 0, lk = v.k ?? 1, ob = v.ob ?? 0;
    const near = 1 - smooth(5, 80, kmPx), gk = 1 + 0.45 * ((0.18 + 0.3 * near) * A[3]); // (the billows' light, as compose has it without the streaks: none show at the map's size)
    const inside = smooth(1.3, 0.97, sr) * lk;
    if (inside > 0 && !(bake && sp[0] !== KIND.DARK) && sp[0] < 2.5) {
      const chi = chiAtJs(GF, v.lat), P = (k) => palJs(GF, chi, k);
      const m = [P(0), P(1), P(2)], L = [P(3), P(4), P(5)], D = [P(6), P(7), P(8)], mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t), mul = (a, k) => a.map((x, i) => x * (Array.isArray(k) ? k[i] : k));
      let core, collar, rim;
      if (sp[0] === KIND.WHITE) { core = mix(L, E, 0.5); collar = mix(m, D, 0.25); rim = mix(m, D, 0.55); }
      else if (sp[0] === KIND.RED) { core = mul(mix(m, D, 0.82), [1.1, 0.8, 0.72]); collar = mix(L, E, 0.35); rim = mul(D, [0.92, 0.66, 0.6]); }
      else { core = mul(mix(D, Tr, 0.6), 0.48); collar = mix(m, L, 0.4); rim = mul(mix(D, Tr, 0.3), 0.8); }
      const cw = smooth(1.0, 0.25, sr), rw = Math.exp(-(((sr - 0.86) / 0.1) ** 2));
      const s = mul(mix(mix(collar, core, cw), rim, rw * 0.4), 1 + 0.28 * this.it);
      for (let c = 0; c < 3; c++) out[c] += (s[c] * gk - out[c]) * inside;
    }
    if (sp[0] === KIND.CYCLONE) { const k = 1 - 0.1 * smooth(1.1, 0.5, sr) * lk; for (let c = 0; c < 3; c++) out[c] *= k; }
    if (ob > 0) { const t = ob * 0.8 * smooth(1.2, 0.3, sr); for (let c = 0; c < 3; c++) out[c] += ((E[c] + (255 - E[c]) * 0.55) * gk - out[c]) * t; } // (an outbreak's plume)
    for (let c = 0; c < 3; c++) out[c] += (E[c] * 1.12 - out[c]) * this.pf * 0.75;
    return out;
  },
};
