// A gas giant's air and its lightning on the graphics card (GPU stage 5d): what the card is handed, packed. Pure, so it is tested in Node; the shaders are
// gpu-air-glsl.js's, the WebGL2 calls gpu-air-draw.js's, and render-post.js decides when a frame's air is the card's.
//
// The air is a volume (haze.js: the layers' densities by height, ragged by noise carried on the winds, lit by the star through the column overhead). The processor
// marches one ray to each block of pixels and keeps every step it took, so a ship in the cloud is fogged by just the air before it; the card does the same with
// the rays' steps kept in textures (one draw a step, every ray at once: gpu-air-draw.js), then one pass over the whole picture reads the frame's depth and lays the
// air over what is drawn there, pixel by pixel, smoothly between the rays. Everything the march reads is handed over here:
//   the frame's numbers (a few dozen vec4s: the layers' shapes, the noise's scales, the drift of the noise, the colors, the camera in the world's own axes);
//   the tables by height (haze.js tablesFor: each band's shape, the murk, the gas, the column overhead, the turbulence's parts) and the main deck's column table;
//   the slow settings on their coarse grid (haze.js propsAt: the painting's colors where the ray meets the deck, the cover, the winds, the storm: worked out on the
//     processor from the painting's own field, a few hundred points, no readback), interpolated between by the shader as the processor does;
//   the noise table (haze.js NT: 32 x 32 x 32 bytes).
// Nothing here knows the picture's size or a fixed focal length: rays are laid out from the camera's axes and the focal length in pixels, so a second eye is another call.
import { airPhase } from './card-time.js';
import { airTables, AIR_NOISE, AIR_NP, airLitK, AIR_DH } from './haze.js';
import { DARK_KM, windShear } from './atmosphere.js';
import { cloudGlows, glowLight, flashPlan } from './lightning3d.js';
import { auroraVec4s, auroraSeen } from './aurora.js';
import { apCoeffs, AP, ringShadowTable, UNDER, RING_FILL } from './giant-scale.js';

/** Steps a ray takes at most: the processor's 40 (48 in a storm, whose towers want shorter steps) and the tail that takes the rest of the way: layers 0..48. */
export const CAP_NORMAL = 40, CAP_STORM = 48, NLAYER = CAP_STORM + 1;
/**
 * The layers a frame's march draws: a ray takes at most CAP_NORMAL steps and the tail unless its settings have the storm's towers (haze.js propsAt's third number over 0.05 where the
 * shader takes it, between the grid's points: rTowerH), when it takes CAP_STORM. Where no point of the grid comes near that, the last eight layers would be drawn for no ray at all.
 * A: the GiantAir prepared for the frame. (Odd either way: the last layer draws the odd state, which the passes after read as the rays' end.)
 */
export function layersFor(A) {
  const P = A.props, n = A.grid ? A.grid.gx * A.grid.gy : 0;
  if (!P) return NLAYER;
  for (let g = 0; g < n; g++) if (P[g * AIR_NP + 2] > 0.04) return NLAYER; // (a margin under the shader's 0.05: its blend of four corners rounds)
  return CAP_NORMAL + 1;
}
/** The layers each set of the records holds: the even layers' set and the odd ones' (gpu-air-draw.js draws a layer into one set while the march reads the layer before from the other). */
export const REC_SETS = (NLAYER + 1) >> 1;
/** The noise table's bytes: 1024 x 32 (x + 32 y along a row, z down), which the card holds as a 3D texture NOISE_SIDE on a side (gpu-air-draw.js noise3). */
export const NOISE_W = 1024, NOISE_H = 32, NOISE_SIDE = 32;
/** A grid point's slow settings in the card's texture: 6 texels of 4 floats (haze.js NP = 22 numbers, then the light's share by the star's height, then a spare). */
export const PROP_TEXELS = 6;
/** The frame block's vec4s, by name (the shader's #defines are made from these). */
export const UI = { TAB: 0, DECK: 1, LOW: 2, HZT: 3, HZM: 4, NZ: 5, FT: 6, DR: 7, DR2: 8, OA: 9, OB: 10, EYE: 11, LB: 12, CH: 13, CT: 14, CE: 15, CG: 16, CA: 17, CS: 18, GRID: 19, GRID2: 20, GRID3: 21, CAMF: 22, CAMR: 23, CAMU: 24, RT: 25, SPH: 26, FADE: 27, AUR0: 28, AUR1: 29, AUR2: 30, AUR3: 31, AP0: 32, AP1: 33, AP2: 34, RNG: 35, AP3: 36, AP4: 37, N: 38 }; // (AUR0-3: the auroras, aurora.js auroraVec4s; AP0-4 the aerial perspective, the light under the decks, the rings' shadow's spread and the rays' upsample, RNG the rings' shadow: giant-scale.js)
export const FRAME_FLOATS = UI.N * 4;
/**
 * The air's fog map (card only, docs/air-occlusion/README.md): each ray of the march asked, once a frame after the air's pass, for what the air before a point n distances along it lets through (rgb)
 * and scatters toward the eye (0..255), the march's own cloud and the clear air's aerial perspective together, as the air's pass lays them on a hull at that distance. The distances are log spaced,
 * s0 km to s1 km (past the air's top a ray's end is its whole way). The effects' pass (gpu-fx-glsl.js AIR_FOG) reads it between the four nearest rays and the two nearest distances, so a beam, a
 * plume, a lamp's halo or a trail in the air fades into the haze by its own distance instead of being fogged by what is behind it. Two RGBA16F textures (nbx / 2 n) x (nby / 2): about 300 KB at 1X, drawn on the card.
 */
export const FOG = { n: 14, s0: 0.03, s1: 40000, apSteps: 6, stride: 2 }; // (apSteps: the clear air's steps to each distance, half the over pass's AP.steps; stride: every other ray each way. The map only dims the effects, and is drawn at 14 distances a ray)
// (s1: past the end of every ray's way through the air. A ray grazing a giant's air runs through it for up to 2 sqrt(2 R CLOUD_KM): 26,000 km in Mavis 1102 (R about 143,000 km), so the map reaches 40,000 km
// (it reached 3,000 km: a far ship past that on a grazing ray took what the air let through to 3,000 km, too bright). 14 distances keep the step between them what 12 to 3,000 km had (x2.96, was x2.85))
/** The fog map's size in rays for a march of nbx x nby rays (every FOG.stride-th ray each way, the last one kept). */
export const fogRays = (nbx, nby) => [Math.ceil(nbx / FOG.stride), Math.ceil(nby / FOG.stride)];
/** The log step between the fog map's distances, and a distance's place among them (fractional; below 0: nearer than the first). */
export const FOG_LR = Math.log(FOG.s1 / FOG.s0) / (FOG.n - 1);
export const fogSlice = (s) => Math.log(s / FOG.s0) / FOG_LR;
/** The k-th distance of the fog map (km). */
export const fogDist = (k) => FOG.s0 * Math.exp(k * FOG_LR);

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * The frame's block (a Float32Array of FRAME_FLOATS), once the air was prepared on the processor (haze.js GiantAir.prepare: A, with Fm the settings it was given and left
 * its numbers in). view: { w, h, focal, cx, cy, cam: { f, r, u } (the world's axes) }; b: the giant; fade: how much of the painted sphere is left (render.js giantAir).
 */
export function packFrame(A, Fm, view, fade, out = new Float32Array(FRAME_FLOATS)) {
  out.fill(0);
  const S = A.S, B = Fm.B, T = S.tab, put = (k, a = 0, b = 0, c = 0, d = 0) => { const o = UI[k] * 4; out[o] = a; out[o + 1] = b; out[o + 2] = c; out[o + 3] = d; };
  const { f, r, u } = view.cam, T0 = Fm.T0, T1 = Fm.T1, T2 = Fm.T2, body = (v) => [dot(v, T0), dot(v, T1), dot(v, T2)];
  put('TAB', T.h0, T.n, T.dx0, T.dn);
  put('DECK', B.deck.mid, B.deck.up, B.deck.down, B.deck.sigma);
  put('LOW', B.low.mid, B.low.up, B.low.down, B.low.sigma);
  put('HZT', B.haze.sigma, B.trough.sigma, B.k, B.top);
  put('HZM', B.haze.mid, B.haze.up, Fm.R, Fm.dist);
  put('NZ', S.iLow, S.iMid, S.cLow, S.cMid);
  put('FT', S.foot, S.rollA, S.rollK, S.flash);
  put('DR', S.age, S.ageB, S.wNow, airPhase(S.tw));
  put('DR2', airPhase(S.boil), Fm.hk, Math.min(1, Math.max(0, (Fm.W && Fm.W.methane) || 0)), 0); // (z: how much methane colors the deep light: an ice giant's weather, looks.js)
  put('OA', S.oA0, S.oA1, S.oA2); put('OB', S.oB0, S.oB1, S.oB2);
  put('EYE', ...Fm.OB); put('LB', ...Fm.Lb);
  put('CH', Fm.hR, Fm.hG, Fm.hB); put('CT', ...Fm.tr); put('CE', S.eR, S.eG, S.eB); put('CG', S.gcR, S.gcG, S.gcB);
  put('CA', S.ambR, S.ambG, S.ambB); put('CS', Fm.gasR, Fm.gasG, Fm.gasB);
  const gd = A.grid;
  put('GRID', A.nbx, A.nby, A.step, view.focal);
  put('GRID2', view.w, view.h, gd.gx, gd.gy);
  put('GRID3', view.cx ?? view.w / 2, view.cy ?? view.h / 2, gd.G, layersFor(A)); // (w: the layers the march draws, which the passes after search)
  put('CAMF', ...body(f)); put('CAMR', ...body(r)); put('CAMU', ...body(u));
  put('RT', Fm.R + B.top, Fm.R - DARK_KM - 3, DARK_KM, 0);
  // (the painted sphere seen from the eye, in the camera's axes: ocf, ocr, ocu of the eye from its middle, and c2 = |o|^2 - R^2)
  const O = Fm.O;
  put('SPH', dot(O, f), dot(O, r), dot(O, u), dot(O, O) - Fm.R * Fm.R);
  auroraVec4s(Fm.aurora && Fm.OB && auroraSeen(Fm.aurora, Fm.OB, Fm.R) ? Fm.aurora : null, Fm.mt || 0).forEach((a, i) => put(`AUR${i}`, ...a)); // (the auroras seen from inside the air: the over pass's sky)
  // (card only, its stages 2 to 5: the air at its true scale, giant-scale.js. The aerial perspective: the clear gas's and the haze's extinction and what they scatter, per km at
  // 1 bar, their scale height; its light; where the decks' fine detail fades out. The rings' shadow: their edges (km) and whether the table's fourth row holds them)
  if (Fm.fx2 && Fm.W && !Fm.scaleOff) {
    const C = apCoeffs(B, Fm.W, Fm.g || 24);
    put('AP0', ...C.ext, C.H); put('AP1', ...C.sca, AP.bright * 255); put('AP2', AP.farKm[0] * B.k, AP.farKm[1] * B.k, C.hazeTop, C.rayShare);
    // (the re-tune, docs/giant-scale/retune/: the haze's own extinction (kept over the main deck) and the main deck's full column (haze.js colD at UNDER.deckCov, its foot: the light
    // under it); the rings' shadow's spread, the cloud's sideways reach and the sky's (km, by the layers' scale) and the star's angular radius; the edge-aware upsample on)
    put('AP3', ...C.haze, T.colD ? T.colD[Math.min(20, UNDER.deckCov) * T.dn] : 0);
    put('AP4', RING_FILL.diffKm * B.k, RING_FILL.skyKm * B.k, RING_FILL.starRad, Fm.edgeOff ? 0 : 1);
  }
  const RG = Fm.fx2 && !Fm.scaleOff && Fm.ringG;
  if (RG) put('RNG', RG.inner * Fm.R, RG.outer * Fm.R, 0, 1);
  put('FADE', fade, Fm.fx2 ? 1 : 0); // (y: the card's own stages 2 to 5 on: light with depth, shadows, glow; off draws the ported march, for the parity page)
  return out;
}

/** The slow settings on their grid as the texture holds them: (gx * 6) x gy RGBA32F. Returns { data, w, h }. */
export function packProps(A, out = null) {
  const { gx, gy } = A.grid, P = A.props, np = AIR_NP, n = gx * gy, w = gx * PROP_TEXELS, data = out && out.length >= n * PROP_TEXELS * 4 ? out : new Float32Array(n * PROP_TEXELS * 4);
  data.fill(0);
  for (let g = 0; g < n; g++) {
    const o = g * PROP_TEXELS * 4;
    for (let k = 0; k < np; k++) data[o + k] = P[g * np + k];
    data[o + 22] = airLitK(P[g * np + 16]); // (how lit the face is by the star's height there, against the star at 0.75: haze.js litK, taken here for the shader)
  }
  return { data, w, h: gy };
}

const tabCache = new WeakMap();
/** The layers' tables as the card's textures: tab (n x 3 RGBA32F: deck, low, haze, trough / deep, gas, sig, col / ramp, layer, envW, inCl by height) and colD (dn x 21 R32F). Made once a table. */
export function packTables(T) {
  let P = tabCache.get(T);
  if (P) return P;
  const n = T.n, dn = T.dn, tab = new Float32Array(n * 3 * 4), colD = new Float32Array(dn * 21);
  for (let i = 0; i < n; i++) {
    const a = [T.deck[i], T.low[i], T.haze[i], T.trough[i], T.deep[i], T.gas[i], T.sig[i], T.col[i], T.ramp[i], T.layer[i], T.envW[i], T.inCl[i]];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) tab[(r * n + i) * 4 + c] = a[r * 4 + c];
  }
  for (let c = 0; c <= 20; c++) for (let j = 0; j < dn; j++) colD[c * dn + j] = T.colD[c * dn + j];
  P = { tab, colD, n, dn };
  tabCache.set(T, P);
  return P;
}
const ringTabs = new Map();
/**
 * The layers' tables with a fourth row (n x 4 RGBA32F): the rings' shadow by radius (giant-scale.js ringShadowTable, n texels over the ring's edges: the optical depth the star's
 * light sees there), read by the air wherever it is lit (gpu-air-glsl.js ringSun). G: the ring (celestial.js ringGeom), or null (the row left empty). Made once a table and ring.
 */
export function packTablesRing(T, G, key = '') {
  const P = packTables(T);
  if (!G) return { ...P, tab4: P.tab4 || (P.tab4 = (() => { const a = new Float32Array(P.n * 4 * 4); a.set(P.tab); return a; })()) };
  const k = `${key}:${P.n}:${G.inner}:${G.outer}`;
  let a = ringTabs.get(k);
  if (!a || a.src !== P.tab) {
    const row = ringShadowTable(G, P.n);
    a = new Float32Array(P.n * 4 * 4);
    a.set(P.tab);
    for (let i = 0; i < P.n; i++) a[(3 * P.n + i) * 4] = row[i];
    a.src = P.tab;
    if (ringTabs.size > 8) ringTabs.delete(ringTabs.keys().next().value);
    ringTabs.set(k, a);
  }
  return { ...P, tab4: a };
}
/** The noise table's bytes in the order the texture reads them (the same: x + 32 y + 1024 z, as 1024 wide and 32 high). */
export const noiseBytes = () => AIR_NOISE;
export { AIR_DH };

/**
 * A storm's bolts (render.js this.bolts) as the card's segments: for each cell of each bolt that shows, its two ends in picture pixels (the bolt is laid out on the
 * view, in the picture's own size), the share of its color it takes (the leader's channels faint, the struck path blinding), whether it is the wide strike, and how far
 * the bolt is (km, for how much cloud lies between). Returns { n, data (a Float32Array of 8 floats a segment: x0 y0 x1 y1 / a wide far 0) }.
 */
export function boltSegments(bolts, cap = 4096, out = null) {
  const data = out && out.length >= cap * 8 ? out : new Float32Array(cap * 8); // (out: a buffer kept from frame to frame, read only up to n: docs/deep-giant-perf/README.md, the second round)
  let n = 0;
  for (const q of bolts || []) {
    if (!q.st || !q.ph || q.b3) continue; // (a 3D flash is drawn by its own pass: gpu-lightning-draw.js)
    const far = q.snd ? q.snd.distKm : 5, { cells, main } = q.st, ph = q.ph;
    for (let i = 1; i < cells.length && n < cap; i++) {
      const c = cells[i], p = cells[c.parent], onMain = main && main.has(i);
      const a = onMain && ph.stroke > 0 ? ph.stroke : ph.leader * (main ? 0.6 : 1);
      if (a <= 0.01) continue;
      const o = n * 8;
      data[o] = q.rx + (p.ox + 0.5) * q.cw; data[o + 1] = q.ry + (p.oy + 0.5) * q.ch; data[o + 2] = q.rx + (c.ox + 0.5) * q.cw; data[o + 3] = q.ry + (c.oy + 0.5) * q.ch;
      data[o + 4] = a; data[o + 5] = onMain && ph.stroke > 0.4 ? 1 : 0; data[o + 6] = far; data[o + 7] = 0; // (the last written too: a kept buffer holds last frame's)
      n++;
    }
  }
  return { n, data };
}

/**
 * Whether the card can march this frame's air: a giant, and the card's limits big enough (draw buffers for the march's state, layers for its steps). g: the drawer's limits
 * { buffers, layers }. (A ringed giant's rings, seen alone through its air, are the card's ring pass over the frame: render-post.js airRings.)
 */
export function canMarchAir(b, g) {
  if (!b) return false;
  return !!g && g.buffers >= 6 && g.layers >= NLAYER;
}

// ───────── the air's light on a ship or a creature, per pixel (GPU stage 5f) ─────────
/**
 * What the models' pass reads of the air for the light on a hull (gpu-air-glsl.js AIR_LIGHT): the sun's way is marched in the pass a few steps at each pixel from the same layers and
 * noise as the air's march, and the tables are the ones the march already holds (nothing is sent again for a model).
 *   sunSteps    the steps taken toward the star from a pixel's point (the cost of the pass a pixel: one point of the air each, one more for the pixel's own, one more for the column beyond them)
 *   reach       how far those steps go, in the air's own scale (haze.js B.k) of km: the near stretch where the cloud's lumps are looked at one by one; the rest of the way is the tables' column
 *   maxBolts    the bolts' segments the pass is handed (render.js keeps two alive)
 *   flashRange  km a bolt's light falls off over (haze.js sampleAt's own flash: exp(-d / 5))
 */
// (difCap, ambShare: the user asked for hulls deep in cloud to show more variation than the processor's hard 0.6 cap and 0.6 ambient share give; the cloud's glow now
// is as before up to difKnee, then bends softly toward difCap instead of stopping hard at 0.6, and the ambient floor takes ambShare of it, so the sun's side, the top light
// and a flash still tell on a hull deep in bright cloud)
export const AIRLIGHT = { sunSteps: 4, reach: 6, maxBolts: 4, flashRange: 5, difKnee: 0.4, difCap: 0.9, ambShare: 0.35 };
/** The uniform array's vec4s: the first holds the sheet flash (a flash with no bolt to see), then two for each bolt (its ends, camera km, and its strength). */
export const AL_VEC4 = 1 + 2 * AIRLIGHT.maxBolts;

/**
 * The bolts as lights, in the camera's own axes (x right, y up, z ahead, km from the eye): a bolt is laid out on the view (render.js spawnBolt: a box of the picture, the distance
 * it is at), so its channel is the box's long axis through its middle, at that distance along each pixel's way; its strength is the flash the processor lights the cloud with
 * (lightning.js boltPhase). A flash with no channel to see (the cloud's own sheet lightning) is one number, the way the processor has it at the eye. Returns { al (AL_VEC4 * 4
 * floats), n }.
 */
export function boltLights(bolts, view, out = new Float32Array(AL_VEC4 * 4)) {
  out.fill(0);
  const cx = view.cx ?? view.w / 2, cy = view.cy ?? view.h / 2, fo = view.focal, lights = [];
  let sheet = 0;
  for (const q of bolts || []) {
    const ph = q.ph;
    if (!ph || !(ph.flash > 0)) continue;
    if (q.b3) { if (q.line) lights.push({ a: q.line[0], b: q.line[1], k: ph.flash }); continue; } // (a 3D flash: its struck path where it is, render.js placeFlashes)
    if (!q.st) { sheet = Math.max(sheet, ph.flash); continue; }
    const w = q.cw * q.st.w, h = q.ch * q.st.h, far = q.snd ? q.snd.distKm : 5, along = h >= w;
    const at = (x, y) => { const dx = (x - cx) / fo, dy = -(y - cy) / fo, z = far / Math.sqrt(1 + dx * dx + dy * dy); return [dx * z, dy * z, z]; };
    const a = along ? at(q.rx + w / 2, q.ry) : at(q.rx, q.ry + h / 2), b = along ? at(q.rx + w / 2, q.ry + h) : at(q.rx + w, q.ry + h / 2);
    lights.push({ a, b, k: ph.flash });
  }
  lights.sort((x, y) => y.k - x.k);
  out[0] = sheet;
  const n = Math.min(lights.length, AIRLIGHT.maxBolts);
  for (let i = 0; i < n; i++) { const L = lights[i], o = (1 + 2 * i) * 4; out.set(L.a, o); out[o + 3] = L.k; out.set(L.b, o + 4); }
  return { al: out, n };
}

/**
 * The eye's own place in the air as the shader holds it (the 24 floats of a ray's settings, haze.js propsAt's 22 and the star's light share there): what the pixels of a ship in the
 * air are lit by, the same eye-place settings GiantAir.lightAt takes a model's one sample with. A: the GiantAir the frame prepared (it left them in A.q).
 */
export function eyeSettings(A, out = new Float32Array(24)) {
  out.fill(0);
  for (let k = 0; k < AIR_NP; k++) out[k] = A.q[k];
  out[22] = airLitK(A.q[16]);
  return out;
}

/** Everything the models' pass is handed for a frame in a giant's air: the frame's block (the camera in the giant's axes, the layers' numbers), the eye's settings and the bolts. */
export function packAirLight(A, Fm, view, fade, bolts) {
  const frame = packFrame(A, Fm, view, fade), qe = eyeSettings(A), { al, n } = boltLights(bolts, view);
  return { frame, qe, al, bolts: n };
}

// ───────── lightning inside the decks (card only) ─────────
/** How many glowing places the march is handed at most: the giant's storm cells (render.js stormFlashes, the same list its face flickers with from orbit), your bolts and the flickers round you. */
export const MAX_FLASH = 12;
/**
 * The lightning's own light in the cloud (card only: gpu-air-glsl.js sampleAt; docs/giant-scale/retune/). A flash's light deep in a deck random-walks out through it (the lampshade:
 * Galileo saw 45-80 km spots from ~75 km down), so round a bolt's light the cloud's own light falls as 1 / r out of a core its reach wide (diffusion from a point, no absorption),
 * and fades over lengthKm (km, times the layers' scale: about a deck's depth, where it leaks out of the top; a lampshade spot wider than that over its own width) instead of the
 * reach's Gaussian; strength k at the channel's core,
 * rolled off toward cap (no hard clamp); in the cloud's white, a little blue; as bright by day, where it shows with less contrast against the lit cloud. The storm cells' and the
 * random flickers keep the old modest glow (0.5 at most, dimmed by day).
 */
export const BOLT_GLOW = { k: 1.5, cap: 3, lengthKm: 14, color: [235, 238, 255] };
const fh = (a, b, c) => {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/**
 * The lights inside the clouds this frame, as the march reads them: MAX_FLASH pairs of vec4s, [center (body-fixed km from the middle), its reach (km)], [strength, 1 a bolt's own light
 * (BOLT_GLOW, the lampshade), 0, 0]. Every light is a real flash's now (2026-12-30: the old random flickers made real): the 3D flashes' own (lightning3d.js lightsOf, render.js
 * placeFlashes) first; then the giant's storm cells (Fm.stormsAt(w): render.js stormFlashes for the second w, the same cells its face flickers with from orbit), each an
 * intra-cloud flash's timing at its place; then the deck's hidden flashes round you (lightning3d.js cloudGlows: cells 45 km across, more in the storm, the eye's storm and
 * each cell's own (Fm.W, Fm.mt)). All through the bolt glow; the nearest and brightest take the slots left. Deterministic in t. Returns { data, n }.
 */
export function flashSources(Fm, bolts, view, storm = 0, out = new Float32Array(MAX_FLASH * 8)) {
  out.fill(0);
  const B = Fm.B, R = Fm.R, OB = Fm.OB, list = [], deck = R + B.deck.mid, t = Fm.t || 0;
  const push = (p, range, k, bolt = 1) => { const d = Math.hypot(p[0] - OB[0], p[1] - OB[1], p[2] - OB[2]); list.push({ p, range, k, bolt, rank: k * range / (20 + d) }); };
  // (a 3D flash's own lights, where it is in the cloud)
  for (const q of bolts || []) if (q.b3 && q.lightsB) for (const L of q.lightsB) { push(L.p, L.range, L.k, 1); list[list.length - 1].rank += 100; } // (first claim on the slots: the flash you see)
  if (bolts && view) {
    const { al, n } = boltLights(bolts.filter((q) => !q.b3), view), T0 = Fm.T0, T1 = Fm.T1, T2 = Fm.T2, { f, r, u } = view.cam;
    for (let i = 0; i < n; i++) {
      const o = (1 + 2 * i) * 4, x = (al[o] + al[o + 4]) / 2, y = (al[o + 1] + al[o + 5]) / 2, z = (al[o + 2] + al[o + 6]) / 2;
      const w = [0, 1, 2].map((c) => f[c] * z + r[c] * x + u[c] * y);
      push([OB[0] + dot(w, T0), OB[1] + dot(w, T1), OB[2] + dot(w, T2)], 5, al[o + 3] * 0.45, 1);
    }
  }
  // the storm cells: each second's cells, each an intra-cloud flash starting at a seeded moment in its second, buried a few km in the deck
  const cellsAt = Fm.stormsAt || (Fm.storms ? () => Fm.storms() : null);
  if (cellsAt) for (let w = Math.floor(t) - 1; w <= Math.floor(t); w++) {
    const S = cellsAt(w);
    for (let i = 0; i < S.length; i++) {
      const s = S[i], seed = (Math.imul(w, 2654435761) ^ Math.imul(i + 1, 40503)) >>> 0, L = glowLight(stormPlan(seed), t - (w + 0.9 * fh(w, i, 77)));
      if (!(L > 0.004)) continue;
      const h = deck - (2 + 5 * fh(w, i, 79)) * (B.k || 1);
      push([s[0] * h, s[1] * h, s[2] * h], Math.min(60, Math.max(8, 0.35 * Math.sqrt(2 * s[3]) * R)), Math.min(2, L * s[4] * 1.6));
    }
  }
  // the deck's hidden flashes round you
  const Wx = Fm.W, mt = Fm.mt ?? t;
  for (const G of cloudGlows({ OB, R, B, t, storm, stormAt: Wx ? (a, lo) => windShear(Wx, a, lo, mt).storm : null }, glowList)) push(G.p, G.range, G.k);
  list.sort((a, b) => b.rank - a.rank);
  const n = Math.min(MAX_FLASH, list.length);
  for (let i = 0; i < n; i++) { const L = list[i], o = i * 8; out[o] = L.p[0]; out[o + 1] = L.p[1]; out[o + 2] = L.p[2]; out[o + 3] = L.range; out[o + 4] = L.k; out[o + 5] = L.bolt; } // (y: 1 a bolt's light, BOLT_GLOW)
  return { data: out, n };
}
const glowList = [], stormPlans = new Map();
/** A storm cell's flash plan (an intra-cloud flash's, lightning3d.js flashPlan), kept a while. */
function stormPlan(seed) {
  let P = stormPlans.get(seed);
  if (!P) { P = flashPlan('intra', seed); P.lead = 0.04 + 0.05 * fh(seed, 1, 3); if (stormPlans.size > 256) stormPlans.delete(stormPlans.keys().next().value); stormPlans.set(seed, P); }
  return P;
}

// ───────── the wisps round the eye (stage 5, card only) ─────────
/** How many at most: wisps near by (a box 240 m across) and farther, larger ones (2.4 km). */
export const WISPS_NEAR = 420, WISPS_FAR = 260, MAX_WISPS = WISPS_NEAR + WISPS_FAR;
/** s: how long a wisp's streak stands for (the shutter): how far it is drawn out by the way it passes you. */
export const WISP_SHUTTER = 0.07;
const wh = (a, b, c) => fh(a, b, c);
/**
 * The wisps of cloud near the eye: threads of the air itself carried on its wind, in a box round you that repeats (so there are always some, and each stays where the air
 * takes it), drawn out by how fast you pass them: what gives the speed and the size of the place. o: { eye (body-fixed, m), wind (body-fixed, m/s), vel (the ship's, body-fixed,
 * m/s), t (s), basis: { f, r, u } (the camera's axes in body-fixed), sig (the air's thickness at the eye), alt (km), B (the layers), storm (0..1) }. Returns { data (8 floats each:
 * head x y z (camera m), half-width (m); tail x y z, strength), n }. Deterministic.
 */
export function packWisps(o, out = new Float32Array(MAX_WISPS * 8)) {
  const k = o.B.k, deck = o.B.deck.mid + o.B.deck.up * 1.3, veil = 19 * k;
  // how much there is to see of them: in cloud, plenty; skimming a deck or the veil, some; in clear air between, a few
  const near = (h, w) => Math.exp(-(((o.alt - h) / (w * k)) ** 2));
  const dens = Math.min(1, Math.max(Math.min(1, Math.max(0, o.sig - 0.008) * 3.5), 0.55 * near(deck, 7), 0.45 * near(veil, 4), 0.3 * near(o.B.low.mid + o.B.low.up, 6)));
  let n = 0;
  if (!(dens > 0.02) || o.alt > o.B.top || o.alt < -160) return { data: out, n: 0, dens };
  const { f, r, u } = o.basis, rel = [o.wind[0] - o.vel[0], o.wind[1] - o.vel[1], o.wind[2] - o.vel[2]];
  const speed = Math.hypot(...rel), stretch = Math.min(1, 160 / Math.max(1, speed * WISP_SHUTTER)) * WISP_SHUTTER;
  const along = Math.hypot(...o.wind) > 0.5 ? norm(o.wind) : [0, 0, 1];
  const shell = (count, size, wMin, wMax, len, seed, strength) => {
    const half = size / 2, many = Math.round(count * Math.sqrt(dens) * (1 + 0.5 * o.storm));
    for (let i = 0; i < Math.min(count, many) && n < MAX_WISPS; i++) {
      const p = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const at = wh(i, c, seed) * size + o.wind[c] * o.t - o.eye[c];
        p[c] = ((at % size) + size) % size - half;
      }
      const d = Math.hypot(p[0], p[1], p[2]), edge = Math.max(0, 1 - d / half), close = Math.min(1, Math.max(0, (d - 1.5) / (size * 0.04)));
      const a = strength * edge * close * (0.45 + 0.55 * wh(i, 7, seed)) * Math.min(1, 0.35 + dens);
      if (a <= 0.004) continue;
      // (the thread lies along the wind, leaning its own way; the streak is where it was a shutter ago, seen from you)
      const L = len * (0.4 + wh(i, 9, seed)), lean = [wh(i, 11, seed) - 0.5, wh(i, 12, seed) - 0.5, (wh(i, 13, seed) - 0.5) * 0.4];
      const ax = [0, 1, 2].map((c) => (along[c] + lean[c]) * L);
      if (dot(ax, rel) < 0) for (let c = 0; c < 3; c++) ax[c] = -ax[c]; // (the leading end first, so the streak only ever lengthens it)
      const head = [0, 1, 2].map((c) => p[c] + ax[c] * 0.5), tail = [0, 1, 2].map((c) => p[c] - ax[c] * 0.5 - rel[c] * stretch);
      const o8 = n * 8, to = (q, at) => { out[at] = dot(q, r); out[at + 1] = dot(q, u); out[at + 2] = dot(q, f); };
      to(head, o8); to(tail, o8 + 4);
      out[o8 + 3] = wMin + (wMax - wMin) * wh(i, 8, seed);
      out[o8 + 7] = a;
      n++;
    }
  };
  shell(WISPS_NEAR, 240, 1.2, 6.5, 11, 601, 0.3);
  shell(WISPS_FAR, 2400, 14, 70, 150, 641, 0.2);
  return { data: out, n, dens };
}
const norm = (v) => { const m = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / m, v[1] / m, v[2] / m]; };
