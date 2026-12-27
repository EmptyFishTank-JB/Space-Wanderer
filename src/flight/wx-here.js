// The weather on the ground (unified terrain stage 4, docs/TODO.md): what falls where the eye is, what lies on the ground after it, all read from the ONE weather field that moves the clouds
// (weather.js, the card's gpu-cloud-wx-glsl.js wxBroad / wxFine) and the wind in the trees (flora.js windHere). Pure: Node tests it; the card gets the result as a few uniforms (gpu-precip.js,
// gpu-wx-ground-glsl.js), never anything read back.
//
// THE COLUMN OVER THE EYE (wxColumn): the card's broad fields of the column, line for line in float64 (the system's intensity from the drifting 3D noise and the map's cover, the humidity, the
// instability, the lift and the lee from the world's coarse ground), so the nimbostratus and cumulonimbus covers are the very ones the clouds overhead are drawn from; then the cumulonimbus cells at
// the eye (wxFine's cbCellsId). It rains where the volume draws its rain (rainOfMix: nimbostratus and the cumulonimbus's shafts), patchy as the shafts are (the same noise).
//   (Kept as the card has it: on terrain versions 1 to 3 the column's sea share is the aux texture's blue channel unscaled, the mask over 255, as the clouds have always had it; version 4 reads it as
//   the share (weather.js seaShareScale). tests/ground-weather.test.mjs holds the twin to the card's arithmetic, tools/wx-ground-shots.mjs --check compares it with the card's own debug read.)
// WHAT FALLS: the world's own weather kind (weatherKindOf): water on a world with air and a water cycle (a thick air, or a thin one that names its liquid or its weather: Kelvaris), methane on a cold
// thick air (Titan, Nyxar: their liquid), none elsewhere (no air, no clouds, a hot or crushing air whose rain never reaches the ground). Rain or snow by the temperature at the eye (the climate's on a
// version 4 world, else the star's warmth by latitude, 6.5 deg C a km colder, a little warmer by day): snow below about 0 deg C, sleet between; methane freezes at 90.7 K.
// WHAT LIES: a wet film, puddles and fresh snow from the history of the same column (a fixed lattice of past moments, LATTICE s apart, so the same moment is the same ground whatever path reached
// it): the film wets in minutes of rain and dries in under an hour of sun (slower at night, in the cold, under cloud), puddles fill in a heavy shower and last hours, snow builds a few cm an hour
// and melts above freezing (faster in rain). Deterministic: a function of the world, the place and the mission's clock.
import { WX, windOf, cloudTurns, weatherClock, ownWeatherOf, weatherKnobsOf, seaShareScale } from './weather.js';
import { coarseGround, WXG } from './wx-ground.js';
import { DETAIL, DETAIL_N, DETAIL_K, cloudCover, cloudsOf } from './sea-draw.js';
import { seaMaskOf } from './sea.js';
import { liquidOf } from './liquid.js';
import { meanTempC, tempAtLat, LAPSE } from './planet-climate.js';
import { planetFlags } from './terrain3.js';

const TEX_W = 384, TEX_H = 192, TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);

/** The model's numbers (the GLSL and the tests read the same). */
export const PRECIP = {
  LATTICE: 600,        // s between the history's moments
  WET_H: 6 * 3600,     // s of history for the film and the puddles
  SNOW_H: 12 * 3600,   // and for the snow
  wetIn: 1 / 420,      // the film's growth a second at full rain (wet through in about 7 minutes)
  dryOut: 1 / 2400,    // its drying a second under a high sun at 20 deg C (40 minutes), slower by night, cold and cloud
  pudIn: 1 / 1500,     // puddles fill a second at full rain past the film's soak (25 minutes)
  pudOut: 1 / 9000,    // and go a second (2.5 h), as the film's drying scales
  snowIn: 3 / 3600,    // cm of fresh snow an hour at full snowfall: 3 cm
  melt: 0.6 / 3600,    // cm melted an hour a degree over freezing
  rainMelt: 1.2 / 3600, // and more in rain
  snowFull: 2.5,       // cm that hide the ground
  CH4_FREEZE: 90.7,    // K
};
export const KIND = { none: 0, water: 1, methane: 2 };

// ── the card's helpers, twinned ──
/** The library's table noise at (x, y) cells (gpu-ocean-glsl.js detailN): smooth between the table's values, tiled every DETAIL_N. */
export function detailN(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  let a = x - i, b = y - j;
  a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
  const M = DETAIL_N - 1, i0 = i & M, i1 = (i + 1) & M, r0 = (j & M) * DETAIL_N, r1 = ((j + 1) & M) * DETAIL_N, D = DETAIL;
  const p = D[r0 + i0] + (D[r0 + i1] - D[r0 + i0]) * a, q = D[r1 + i0] + (D[r1 + i1] - D[r1 + i0]) * a;
  return p + (q - p) * b;
}
/** The pseudo-3D value noise (gpu-cloud3d-lib-glsl.js c3n3). */
export function c3n3(x, y, z) {
  const zf = Math.floor(z);
  let a = z - zf; a = a * a * (3 - 2 * a);
  const p = detailN(x + zf * 37.7, y + zf * 17.3), q = detailN(x + (zf + 1) * 37.7, y + (zf + 1) * 17.3);
  return p + (q - p) * a;
}
/** The card's integer hash (gpu-ocean-glsl.js hash3), 0..1. */
export function hash3(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** The genera's lattice hash and noise (gpu-cloud-wx-glsl.js wxH, wxN). */
function wxH(x, y, z) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) & 65535) * 1.52587890625e-5;
}
export function wxN(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let tx = x - ix, ty = y - iy, tz = z - iz;
  tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty); tz = tz * tz * (3 - 2 * tz);
  const L = (a, b, t) => a + (b - a) * t;
  const a = L(L(wxH(ix, iy, iz), wxH(ix + 1, iy, iz), tx), L(wxH(ix, iy + 1, iz), wxH(ix + 1, iy + 1, iz), tx), ty);
  const b = L(L(wxH(ix, iy, iz + 1), wxH(ix + 1, iy, iz + 1), tx), L(wxH(ix, iy + 1, iz + 1), wxH(ix + 1, iy + 1, iz + 1), tx), ty);
  return L(a, b, tz);
}
const seq = (r, s) => { const up = smooth(r[0], r[1], s); return r[3] > 1 ? up : up * (1 - (1 - r[4]) * smooth(r[2], r[3], s)); };
const cosLat = (j) => Math.max(0.05, Math.cos((Math.min(j, TEX_H - 1) / (TEX_H - 1) - 0.5) * Math.PI));
function windL(sl) { // (wxWind at the low level)
  const a = Math.abs(sl), w = smooth(0.35, 0.55, a), sg = sl < 0 ? -1 : 1;
  let u = 0.9 * w - 0.7 * (1 - w);
  u *= 1 - smooth(0.88, 0.98, a) * 1.6;
  return [u, 0.22 * Math.sin(a * 6.2832) * sg];
}

/** A world's tables the column reads, made once a world and texture: the coarse ground, the sea mask, the face map, the clouds' context, the knobs. */
const ctxOf = new WeakMap();
export function columnCtx(body, tex) {
  let C = ctxOf.get(body);
  if (C && C.tex === tex && C.ver === (body.terrainVersion || 1)) return C;
  const K = cloudsOf(body, tex), lookB = body.b || body;
  C = { tex, ver: body.terrainVersion || 1, K, coarse: coarseGround(body), sea: tex ? seaMaskOf(body) : null, seaK: seaShareScale(body), face: tex ? tex.data : null, knobs: weatherKnobsOf(body),
    thick: thickDeck(tex), ice: lookB && lookB.type === 'icy' ? 1 : 0, Rm: body.R * 1000 };
  ctxOf.set(body, C);
  return C;
}
// (gpu-cloud3d.js totalDeck, without the import cycle: most of the map is cloud)
const meanOf = new WeakMap();
function thickDeck(tex) {
  if (!tex || !tex.clouds) return 0;
  let m = meanOf.get(tex);
  if (m == null) { let s = 0; for (let k = 0; k < tex.clouds.length; k++) s += tex.clouds[k]; m = s / tex.clouds.length / 255; meanOf.set(tex, m); }
  return m > 0.5 ? 1 : 0;
}
// the coarse ground at texels (fu, fv), bilinear between the cells' middles (wxCoarse)
function coarseAt(C, fu, fv) {
  const { GW, GH } = WXG, D = C.coarse;
  const gu = fract(fu / TEX_W) * GW - 0.5, gv = clamp((fv / (TEX_H - 1)) * GH - 0.5, 0, GH - 1.001);
  const i0 = (Math.floor(gu) + GW) % GW, j0 = Math.floor(gv), i1 = (i0 + 1) % GW, wu = fract(gu), wv = gv - j0;
  const at = (i, j) => D[(j * GW + i) * 4];
  return (at(i0, j0) * (1 - wu) + at(i1, j0) * wu) * (1 - wv) + (at(i0, j0 + 1) * (1 - wu) + at(i1, j0 + 1) * wu) * wv;
}
// the map's sea share at a texel, as the card reads the aux texture's blue (the mask's 0 or 1 over 255: see the header; version 4 scales it in wxColumn)
const seaTexel = (C, i, j) => (C.sea ? C.sea[j * TEX_W + i] : 0) / 255;

/**
 * The column over a point (n: body-fixed unit direction) at mission time mt (s), as the card's wxBroad works it out: { sys, hum, ins, lift, cNs, cCb, cb (the cumulonimbus cell at the point), mp (the
 * map's cover), shaft (the rain shafts' noise there, 0..1), rain (0..1: rainOfMix's rule over the point: nimbostratus's rain and the cell's shafts) }. lamG: the star's height there (the sine of its
 * elevation: the day's heating). zM: the point's height over the sea (m, for the shafts' noise).
 */
export function wxColumn(body, tex, n, mt, lamG = 0, zM = 0) {
  const C = columnCtx(body, tex), K = C.K, [e1, e2, ax] = body.basis, Rm = C.Rm;
  const tx = n[0] * e1[0] + n[1] * e1[1] + n[2] * e1[2], ty = n[0] * e2[0] + n[1] * e2[1] + n[2] * e2[2], tz = n[0] * ax[0] + n[1] * ax[1] + n[2] * ax[2];
  const sl = clamp(tz, -1, 1), al = Math.abs(sl);
  // texUVG
  const lat = Math.asin(sl), lon = Math.atan2(ty, tx);
  const fu = (((lon / TAU) * TEX_W) % TEX_W + TEX_W) % TEX_W, fv = clamp((lat / Math.PI + 0.5) * (TEX_H - 1), 0, TEX_H - 1.001);
  // wxTerrain: the coarse height, its slope along the wind, the sea's share
  const i0 = Math.min(fu | 0, TEX_W - 1), j0 = fv | 0, i1 = i0 + 1 < TEX_W ? i0 + 1 : 0, wu = fu - i0, wv = fv - j0;
  const zt = coarseAt(C, fu, fv);
  const cu = TEX_W / WXG.GW, cv = (TEX_H - 1) / WXG.GH;
  const dx = (TAU * Rm * cosLat(j0)) / WXG.GW, dy = (Math.PI * Rm) / WXG.GH;
  const gr = [(coarseAt(C, fu + 0.5 * cu, fv) - coarseAt(C, fu - 0.5 * cu, fv)) / dx, (coarseAt(C, fu, fv + 0.5 * cv) - coarseAt(C, fu, fv - 0.5 * cv)) / dy];
  let sea = (seaTexel(C, i0, j0) * (1 - wu) + seaTexel(C, i1, j0) * wu) * (1 - wv) + (seaTexel(C, i0, Math.min(j0 + 1, TEX_H - 1)) * (1 - wu) + seaTexel(C, i1, Math.min(j0 + 1, TEX_H - 1)) * wu) * wv;
  const seaAt = (u, v) => { const uu = u - TEX_W * Math.floor(u / TEX_W), vv = clamp(v, 0, TEX_H - 1.001); return seaTexel(C, Math.min(uu | 0, TEX_W - 1), vv | 0); };
  const wl = windL(sl), cl = Math.max(Math.sqrt(Math.max(1 - sl * sl, 0)), 0.2);
  const zUp = coarseAt(C, fu - (wl[0] / cl) * 1.3, fv - wl[1] * 1.3);
  let seaW = 0.4 * sea + 0.15 * (seaAt(fu + 2.5, fv) + seaAt(fu - 2.5, fv) + seaAt(fu, fv + 2.5) + seaAt(fu, fv - 2.5));
  if (C.seaK > 1.5) { sea = Math.min(sea * C.seaK, 1); seaW = Math.min(seaW * C.seaK, 1); } // (version 4: the mask as the share, weather.js seaShareScale)
  let dry = 0, iceG = 0;
  if (C.face) {
    const k = ((fv | 0) * TEX_W + Math.min(fu | 0, TEX_W - 1)) * 3, r = C.face[k] / 255, g = C.face[k + 1] / 255, b = C.face[k + 2] / 255;
    dry = clamp((r - g) * 4 + (r - b) * 0.9 - 0.12) * (1 - sea);
    iceG = smooth(0.78, 0.9, Math.min(r, g, b)) * (1 - sea);
  }
  // the drift and the clock (CLV4, CLV7.w), the map's broad cover
  const T = cloudTurns(body, mt), turn = (k) => fract(T * k), OFF = fract(T) * 384;
  const mpB = K.C ? cloudCover(K.C, fu + OFF, fv, 1e9, K.rKm, K.seed, 1) : 0;
  const tw = weatherClock(body, mt), kn = C.knobs;
  const a125 = turn(1.25) * TAU, c125 = Math.cos(a125), s125 = Math.sin(a125);
  const px = (c125 * tx - s125 * ty) * Rm, py = (s125 * tx + c125 * ty) * Rm, pz = tz * Rm;
  const n1 = 0.62 * c3n3(px / 1.9e6, py / 1.9e6, pz / 1.9e6 + tw) + 0.38 * c3n3(px / 0.75e6 + 5.1, py / 0.75e6 + 5.1, pz / 0.75e6 + tw * 2);
  const nH = c3n3(px / 1.2e6 + 9.3, py / 1.2e6 + 9.3, pz / 1.2e6 + 4 + tw * 0.7), nI = c3n3(px / 0.4e6 + 2.7, py / 0.4e6 + 2.7, pz / 0.4e6 + 8.1 + tw * 1.4);
  const itcz = Math.exp((-sl * sl) / 0.045), trk = Math.exp(-(((al - 0.75) / 0.2) ** 2)), sub = Math.exp(-(((al - 0.45) / 0.14) ** 2));
  const lift = clamp((gr[0] * wl[0] + gr[1] * wl[1]) * 70, -1, 1), lee = clamp((zUp - zt) / 1800) * (1 - sea);
  let hum = 0.32 + 0.3 * itcz + 0.25 * trk - 0.28 * sub + 0.32 * seaW + 0.55 * (mpB - 0.3) - 0.42 * dry + 0.45 * (nH - 0.5) + 0.28 * Math.max(lift, 0) - 0.4 * lee;
  hum += kn[10] + kn[12] * (1 - smooth(0.2, 0.55, al)) + kn[13] * smooth(0.6, 0.9, al);
  hum = clamp(hum, 0.02, 1);
  const heat = clamp((lamG - 0.04) * 1.8);
  let ins = clamp(0.1 + 0.55 * heat * (1 - 0.55 * seaW) * (1 - 0.25 * dry) + 0.3 * itcz * hum + 0.3 * Math.max(lift, 0) + 0.25 * (nI - 0.5) - 0.25 * iceG - 0.2 * C.ice) * (0.35 + 0.65 * Math.sqrt(hum));
  const sR = n1 + 0.38 * (mpB - 0.3) + 0.2 * trk - 0.16 * sub + 0.1 * itcz * hum - 0.1 * dry;
  let sys = smooth(0.36, 0.76, sR);
  const thick = C.thick > 0;
  if (thick) { sys = 1; hum = 1; ins = 0.05; }
  const kg = (i) => 1 + kn[i]; // (KNOB_ORDER: stratus, stratocumulus, cumulus, cumulonimbus, altocumulus, altostratus, nimbostratus, ...)
  let cNs = clamp(seq(WX.ns, sys) * smooth(0.3, 0.6, hum) + 0.7 * Math.max(lift, 0) * smooth(0.55, 0.8, hum));
  cNs = clamp(cNs * kg(6));
  const rd = 1 - Math.abs(2 * c3n3(px / 0.55e6 + 21, py / 0.55e6 + 21, pz / 0.55e6 + tw * 1.6) - 1);
  let cCb = clamp(Math.max(smooth(0.82, 0.95, rd) * smooth(0.45, 0.7, sys) * (1 - smooth(0.95, 1, sys)) * (0.35 + 0.65 * ins), itcz * hum * ins * 0.9) * smooth(0.25, 0.5, ins + 0.3 * hum));
  if (thick) cCb = 0;
  cCb = clamp(cCb * kg(3) * (kn[15] > 0.5 ? smooth(0.6, 0.85, al) : 1));
  // wxFine: the cumulonimbus cell at the point (the drifted texel kept in one turn)
  let cb = 0;
  if (cCb > 0.02) {
    const j = fv < 0 ? 0 : fv > TEX_H - 1 ? TEX_H - 1 : fv | 0, X = ((((fu + OFF) % TEX_W) + TEX_W) % TEX_W) * K.kmT * cosLat(j), Y = fv * K.kmT;
    const bil = detailN(X / 0.9 + 3.3, Y / 0.9 + 1.7) - 0.5, cell = 2.4 * WX.cb.cell;
    cb = cbCells(X / cell, Y / cell, 811, WX.cb.p * cCb, bil, 1.15);
  }
  // the rain shafts' noise under nimbostratus (wxDens: 200 m across, 3 km tall, drifting with the low wind) at the point's height
  const a1 = turn(1) * TAU, c1 = Math.cos(a1), s1 = Math.sin(a1), sc = Rm / 200 + zM / 3000;
  const shaft = smooth(0.3, 0.7, wxN((c1 * tx - s1 * ty) * sc + 1.3, (s1 * tx + c1 * ty) * sc + 1.3, tz * sc + 1.3));
  // (a total deck (Titan, Nyxar, a Venus) is all nimbostratus to the card: its rain at the ground comes in the systems the drifting noise still makes under it, a drizzle between them)
  const thickK = thick ? 0.12 + 0.88 * smooth(0.62, 0.86, sR) : 1;
  const rainNs = cNs > 0.02 ? 0.85 * cNs * (0.55 + 0.45 * shaft) * thickK : 0, rainCb = cCb > 0.02 ? 1.1 * smooth(0.35, 0.8, cb) : 0;
  return { sys, hum, ins, lift, heat, cNs, cCb, cb, mp: mpB, shaft, thick, rain: clamp(Math.max(rainNs, rainCb)), zt, parts: { n1, nH, nI, rd, dry, iceG, seaW, lee, itcz, trk, sub, tw, sR } };
}
// cbCellsId (the most cloud of the nine cells round it)
function cbCells(gx, gy, s, pr, bil, soft) {
  const i0 = Math.floor(gx), j0 = Math.floor(gy);
  let best = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const i = i0 + di, j = j0 + dj;
    if (hash3(i, j, s) > pr) continue;
    const cx = i + 0.15 + 0.7 * hash3(i, j, s + 2), cy = j + 0.15 + 0.7 * hash3(i, j, s + 4), R = 0.2 + 0.25 * hash3(i, j, s + 6);
    const ex = gx - cx, ey = gy - cy, d = Math.sqrt(ex * ex + ey * ey) / R, v = (1 - d + 0.35 * bil) / soft;
    if (v > 0) { const c = v >= 1 ? 1 : v * v * (3 - 2 * v); if (c > best) best = c; }
  }
  return best;
}

/**
 * The world's weather kind: KIND.water, KIND.methane or KIND.none (see the header). A world's own record may say so: body.b.weather.precip = 'none' | 'water' | 'methane'.
 */
export function weatherKindOf(body) {
  const b = (body && (body.b || body)) || {}, own = ownWeatherOf(body);
  if (own && own.precip) return KIND[own.precip] ?? KIND.none;
  const air = b.atmosphere;
  if (!air || air === 'none' || air === 'giant' || air === 'crushing') return KIND.none;
  if (b.type === 'gas_giant' || b.type === 'ice_giant') return KIND.none;
  const T = b.tempK || 288, liq = liquidOf(body);
  if (liq.id === 'methane' || (air === 'thick' && T < 125)) return T < 130 ? KIND.methane : KIND.none;
  if (T > 345 || T < 150) return KIND.none; // (too hot: the rain is a virga that never reaches the ground; too cold for water to move as weather)
  if (air === 'thick') return KIND.water;
  return b.liquid || own ? KIND.water : KIND.none; // (a thin air with a water cycle of its own: Kelvaris's snow; Mars's has none)
}

/** The temperature at a point: deg C on a water world (n body-fixed unit, hKm its height over the sea, sunUp the star's height there -1..1), K on a methane one. */
export function tempHere(body, n, hKm, sunUp = 0, kind = weatherKindOf(body)) {
  const b = body.b || body, sl = body.basis ? n[0] * body.basis[2][0] + n[1] * body.basis[2][1] + n[2] * body.basis[2][2] : 0, lat = Math.asin(clamp(sl, -1, 1));
  if (kind === KIND.methane) return (b.tempK || 94) + 2 - 4 * Math.sin(lat) ** 4 - 1.0 * Math.max(0, hKm) + 1.2 * clamp(sunUp, -1, 1);
  const q = (body.terrainVersion || 1) >= 4 ? planetFlags(body, n, Math.max(0, hKm)) : null; // (a version 4 world's own climate: planet-climate.js, already made for its ground)
  const t = q ? q.T : tempAtLat(meanTempC(b), lat) - LAPSE * Math.max(0, hKm);
  return t + 3 * clamp(sunUp, -1, 1);
}

/** Snow's share of what falls (0 rain .. 1 snow) at a temperature (tempHere's units for the kind). */
export const snowShare = (t, kind) => (kind === KIND.methane ? smooth(PRECIP.CH4_FREEZE + 0.6, PRECIP.CH4_FREEZE - 0.6, t) : smooth(1.6, -0.6, t));

/** The lattice the history is kept on: corners SNAP_KM apart (latitude and longitude rows), their state blended to the eye. */
export const SNAP_KM = 4;
function stepState(st, s, dt, kind, wetOn, snowOn) {
  const P = PRECIP, rainL = s.fall * (1 - s.sn), snowF = s.fall * s.sn, over = s.temp - (kind === KIND.methane ? P.CH4_FREEZE : 0);
  if (wetOn) {
    const warm = kind === KIND.methane ? clamp((s.temp - 85) / 10) : clamp((s.temp + 5) / 25);
    const evap = (0.25 + 0.75 * smooth(-0.05, 0.5, s.up)) * (0.3 + 0.7 * warm) * (1 - 0.6 * clamp(s.col.cNs + s.col.mp * 0.5));
    if (rainL > 0.02) { st.W = clamp(st.W + rainL * P.wetIn * dt * 2); st.P = clamp(st.P + Math.max(0, rainL - 0.25) * P.pudIn * dt * (0.4 + 0.6 * st.W)); }
    else { st.W = clamp(st.W - P.dryOut * evap * dt); st.P = clamp(st.P - P.pudOut * evap * dt); }
    if (st.S > 0.05 && over > 0) st.W = clamp(st.W + 0.5 * P.wetIn * dt * Math.min(1, over / 3)); // (melting snow wets the ground)
  }
  if (snowOn) {
    if (snowF > 0.02 && over < 0.8) st.S += snowF * P.snowIn * dt;
    if (over > 0) st.S = Math.max(0, st.S - (over * P.melt + rainL * P.rainMelt) * dt);
  }
  return st;
}

/**
 * The weather at a place now and the ground's state from its history (see the header): { kind, rain (liquid falling 0..1), snow (snow falling 0..1), fall (both), wet (the film 0..1), puddle (0..1),
 * snowCm, snowCover (0..1), temp, overcast (0..1: the low and mid cloud over it), col (the column now) }. o: { tex (the world's map), Lb (the star now, body frame), hKm (the ground's height at n, km),
 * height (n => km: the ground's height at a lattice corner; default hKm), cache (a Map kept between frames: the lattice's samples) }.
 * The history is a function of the lattice alone (its corners SNAP_KM apart, its moments LATTICE s apart), stepped to the newest lattice moment at each of the four corners round the eye and blended
 * to the eye, then the part step to now with the eye's own column: the same moment is the same ground, whatever path reached it, and nothing jumps as the eye moves.
 */
export function groundWeather(body, n, mt, o = {}) {
  const kind = weatherKindOf(body), tex = o.tex || null;
  const out = { kind, rain: 0, snow: 0, fall: 0, wet: 0, puddle: 0, snowCm: 0, snowCover: 0, temp: 0, overcast: 0, col: null };
  if (kind === KIND.none || !tex || !body.basis) return out;
  const K = cloudsOf(body, tex);
  if (!(K.C || K.cu > 0 || K.storm)) return out;
  const hKm = o.hKm ?? 0, Lb = o.Lb || null;
  const up = Lb ? Lb[0] * n[0] + Lb[1] * n[1] + Lb[2] * n[2] : 0, col = wxColumn(body, tex, n, mt, up, hKm * 1000), temp = tempHere(body, n, hKm, up, kind);
  const now = { col, up, temp, sn: snowShare(temp, kind), fall: col.rain };
  out.col = col; out.temp = temp;
  out.fall = now.fall; out.snow = now.fall * now.sn; out.rain = now.fall * (1 - now.sn);
  out.overcast = clamp(Math.max(col.cNs * 1.1, col.cCb * 0.8 + col.cb * 0.4, col.mp * 0.7));
  // the star at the lattice's moment 0 (the moments' own stars are this turned by the spin: a function of the lattice alone)
  const L0 = Lb ? rotAxis(Lb, body.basis[2], (TAU * mt) / (body.period || 86400)) : null;
  const P = PRECIP, D = P.LATTICE, k0 = Math.floor(mt / D), nW = Math.round(P.WET_H / D), nS = Math.round(P.SNOW_H / D), N = Math.max(nW, nS);
  // the corners round the eye
  const [e1, e2, ax] = body.basis, sl = clamp(n[0] * ax[0] + n[1] * ax[1] + n[2] * ax[2], -1, 1), lat = Math.asin(sl), lon = Math.atan2(n[0] * e2[0] + n[1] * e2[1] + n[2] * e2[2], n[0] * e1[0] + n[1] * e1[1] + n[2] * e1[2]);
  const d = SNAP_KM / body.R, fi = lat / d, fj = lon / d, i0 = Math.floor(fi), j0 = Math.floor(fj), wi = fi - i0, wj = fj - j0;
  const cache = o.cache || new Map(), height = o.height || (() => hKm);
  const corner = (i, j) => {
    const key = `${i}:${j}:${k0}`;
    let st = cache.get(key);
    if (st) return st;
    const la = clamp(i * d, -Math.PI / 2, Math.PI / 2), lo = j * d, c = Math.cos(la);
    const m = [e1[0] * c * Math.cos(lo) + e2[0] * c * Math.sin(lo) + ax[0] * Math.sin(la), e1[1] * c * Math.cos(lo) + e2[1] * c * Math.sin(lo) + ax[1] * Math.sin(la), e1[2] * c * Math.cos(lo) + e2[2] * c * Math.sin(lo) + ax[2] * Math.sin(la)];
    const hk = height(m);
    st = { W: 0, P: 0, S: 0 };
    for (let q = N; q >= 1; q--) {
      const k = k0 - q, sk = `${i}:${j}:s${k}`;
      let s = cache.get(sk);
      if (!s) { s = sampleK(body, tex, kind, m, hk, L0, k); cache.set(sk, s); }
      stepState(st, s, D, kind, q <= nW, q <= nS);
    }
    cache.set(key, st);
    return st;
  };
  if (cache.size > 6000) cache.clear();
  const a = corner(i0, j0), b = corner(i0, j0 + 1), c = corner(i0 + 1, j0), e = corner(i0 + 1, j0 + 1);
  const bl = (f) => (f(a) * (1 - wj) + f(b) * wj) * (1 - wi) + (f(c) * (1 - wj) + f(e) * wj) * wi;
  const st = { W: bl((x) => x.W), P: bl((x) => x.P), S: bl((x) => x.S) };
  stepState(st, now, mt - k0 * D, kind, true, true);
  out.wet = st.W; out.puddle = st.P; out.snowCm = st.S; out.snowCover = smooth(0, P.snowFull, st.S);
  return out;
}
// a vector turned about a unit axis by angle a
function rotAxis(v, ax, a) {
  const c = Math.cos(a), s = Math.sin(a), d = v[0] * ax[0] + v[1] * ax[1] + v[2] * ax[2], x = [ax[1] * v[2] - ax[2] * v[1], ax[2] * v[0] - ax[0] * v[2], ax[0] * v[1] - ax[1] * v[0]];
  return [v[0] * c + x[0] * s + ax[0] * d * (1 - c), v[1] * c + x[1] * s + ax[1] * d * (1 - c), v[2] * c + x[2] * s + ax[2] * d * (1 - c)];
}
// a lattice moment k at a corner m: its column, its star's height, its temperature (L0: the star at moment 0 in the body frame)
function sampleK(body, tex, kind, m, hKm, L0, k) {
  const t = k * PRECIP.LATTICE, L = L0 ? rotAxis(L0, body.basis[2], (-TAU * t) / (body.period || 86400)) : null, up = L ? L[0] * m[0] + L[1] * m[1] + L[2] * m[2] : 0;
  const col = wxColumn(body, tex, m, t, up, hKm * 1000), temp = tempHere(body, m, hKm, up, kind);
  return { col, up, temp, sn: snowShare(temp, kind), fall: col.rain };
}

/** The uniforms the card's passes read (gpu-wx-ground-glsl.js WXG_DECL), from groundWeather's state, the wind (flora.js windHere: { dir, k }) and the clock: four vec4s, all 0 in clear dry weather. */
export function wxUniforms(G, wind, mt, kind = G.kind) {
  const U = new Float32Array(16);
  if (!G || G.kind === KIND.none) return U;
  const fallK = G.rain > 0.004 || G.snow > 0.004;
  U[0] = G.rain > 0.004 ? G.rain : 0; U[1] = G.snow > 0.004 ? G.snow : 0; U[2] = G.wet > 0.004 ? G.wet : 0; U[3] = G.snowCover > 0.004 ? G.snowCover : 0;
  U[4] = G.puddle > 0.004 ? G.puddle : 0; U[5] = G.overcast; U[6] = ((mt % 600) + 600) % 600; U[7] = kind === KIND.methane ? 1 : 0;
  const ms = wind ? Math.max(1.5, wind.k * 16) * (1 + 0.5 * G.fall) : 0;
  if (wind) { U[8] = wind.dir[0]; U[9] = wind.dir[1]; U[10] = wind.dir[2]; }
  U[11] = ms;
  const liq = kind === KIND.methane ? [214, 150, 70] : [200, 214, 230];
  U[12] = liq[0]; U[13] = liq[1]; U[14] = liq[2]; U[15] = 0;
  if (!fallK && !U[2] && !U[3] && !U[4]) return new Float32Array(16); // (clear and dry: every pass exactly as before)
  return U;
}
/** Whether the uniforms ask for anything at all (clear and dry: no pass, no change). */
export const wxActive = (U) => !!U && (U[0] > 0 || U[1] > 0 || U[2] > 0 || U[3] > 0 || U[4] > 0);
