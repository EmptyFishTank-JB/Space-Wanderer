// The planet generator's climate and biomes (terrain version 4, planet-gen.js; docs/terrain/planet/README.md). A living plate world's yearly mean climate on a 192 x 96 map in the terrain's frame
// (x toward longitude 0, y up the pole, z toward 90 degrees east; row 0 the south pole), worked out ONCE a world, on first ask or in slices ahead of arrival (climateGen), and read bilinearly after:
//   - the TEMPERATURE at the sea's level: the star's warmth and the latitude (celestial.js tempAtLat, the card's snow line's own curve), milder where the sea's air comes in on the wind and harsher in
//     the middle of a continent (hot in the tropics, bitter toward the poles), a slow wobble; at the ground, 6.5 deg C a kilometer colder;
//   - the PREVAILING WINDS: weather.js windOf's bands (the trades, the westerlies, the polar easterlies), with the ground's own turning across them (the trades toward the equator, the westerlies
//     toward the pole: the surface's flow into the equator's low and out of the subtropical highs; windOf's own turning is the clouds' level's);
//   - the RAIN: the sea's moisture (warm seas give more) carried on the wind over the land, raining out as it goes (more under the rising air of the equator and the storm tracks, little under the
//     subtropical highs), heavily where the wind climbs a range and hardly at all in the lee (a rain shadow), some of it given back by the land; in millimeters a year;
//   - the DISTANCE FROM THE SEA (km), and how much of the sea's air reaches a place (the maritime share).
// Then the BIOMES from the temperature at the ground and the rain against what the warmth would evaporate (the aridity index): ice, tundra, boreal forest, cold desert and steppe, grassland,
// temperate forest and rainforest, shrubland, desert, savanna, tropical seasonal forest and rainforest. Pure: a function of the world's plates and record.
import { fbm3 } from '../render/gfx.js';
import { broadDry, reliefKmOf } from './terrain.js';
import { windOf } from './weather.js';

export const CLIM_W = 192, CLIM_H = 96;
/** The fall of the temperature a kilometer up (deg C), and the yearly mean under which snow lies all year (as gpu-terrain-light.js SNOW_T and LAPSE_KM). */
export const LAPSE = 6.5, SNOW_T = -5;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (v) => clamp(v, 0, 1);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** A living world's mean temperature (deg C) from its star's warmth (celestial.js meanTempC: Earth's 288 K is 15 deg C). */
export const meanTempC = (b) => Math.max(-20, Math.min(36, 15 + 0.5 * ((b.tempK || 288) - 288)));
/** The sea-level temperature (deg C) at a latitude (rad) on a world of mean temperature M (celestial.js tempAtLat, the card's snow line's curve). */
export const tempAtLat = (M, lat) => (M + 14) - 58 * Math.sin(lat) ** 4;
/** How much water vapor warm air carries against air at 15 deg C (Clausius and Clapeyron's growth, eased). */
const capOf = (T) => clamp(Math.exp(0.05 * (T - 15)), 0.06, 2.4);
/** Where the air rises (the equator's convergence, the storm tracks near 50 degrees) and sinks (the subtropical highs near 25 and the poles): a factor on how readily the air rains out. a: |latitude| deg. */
export const liftOf = (a) => Math.max(0.12, 0.45 + 1.5 * Math.exp(-((a / 12) ** 2)) + 1.0 * Math.exp(-(((a - 50) / 14) ** 2)) - 0.3 * Math.exp(-(((a - 25) / 9) ** 2)));
/** How much a year the warmth could evaporate (mm): about 200 at 0 deg C, 1,600 at 25 (a simple potential evapotranspiration). */
export const petOf = (T) => (T > 0 ? 200 + 56 * T : 200 * Math.exp(T / 8));
/** The rain against what the warmth would evaporate (the aridity index: under 0.2 desert, 0.2 to 0.5 dry, over 0.65 humid). */
export const aiOf = (T, rain) => rain / petOf(T);
/** How dry (0..1) by the aridity index: what stage 3's dry regions and stage 5's rivers read. */
export const aridOf = (T, rain) => 1 - smooth(0.12, 0.5, aiOf(T, rain));
/** What a year's rain leaves to run off against a temperate world's mean (about 450 mm): what stage 5's rivers carry, 0.02 to 4. */
export const runoffOf = (T, rain) => clamp((rain - 0.75 * Math.min(rain, petOf(T))) / 450, 0.02, 4);

/** The map's cell (i, j) as a unit direction in the terrain's frame. */
const dirOf = (i, j) => { const lat = ((j + 0.5) / CLIM_H - 0.5) * Math.PI, lon = ((i + 0.5) / CLIM_W) * Math.PI * 2, c = Math.cos(lat); return [c * Math.cos(lon), Math.sin(lat), c * Math.sin(lon)]; };

/** One step of the moisture and the sea's air along the wind (into S.q2, S.m2), then stirred every way back into S.q (the seasons' shifting winds, the monsoons and the eddies carry the sea's air onto lee coasts too). */
// (a sweep is in two parts, so it can be cut into bands of rows for the job's slices: carry (rows j0 to j1: each row reads only S.q and S.m, writes only its own S.q2 and S.m2), then stir (the whole
// map); the same numbers whether cut or not)
function carry(S, last, j0, j1) {
  const { W, i0, wq, sea, oro, rowRate, rowCap, L, rain, kE, kM, mDecay, recycle } = S, q = S.q, q2 = S.q2, m = S.m, m2 = S.m2, keep = 1 - recycle;
  for (let j = j0, k = j0 * W; j < j1; j++) {
    const rate = rowRate[j], cap = rowCap[j], seaRain = Math.min(0.85, rate);
    for (let i = 0; i < W; i++, k++) {
      const o = k * 4, a = i0[o], b = i0[o + 1], c = i0[o + 2], d = i0[o + 3], w0 = wq[o], w1 = wq[o + 1], w2 = wq[o + 2], w3 = wq[o + 3];
      const qu = w0 * q[a] + w1 * q[b] + w2 * q[c] + w3 * q[d], mu = w0 * m[a] + w1 * m[b] + w2 * m[c] + w3 * m[d];
      if (sea[k]) {
        const qq = qu + (cap - qu) * kE;
        q2[k] = qq; m2[k] = mu + (1 - mu) * kM;
        if (last) rain[k] = (qq * seaRain) / L;
      } else {
        const g = oro[k];
        let pr = g >= 0 ? rate + g : rate / (1 - g);
        if (pr > 0.85) pr = 0.85;
        const P = qu * pr;
        q2[k] = qu - P * keep; m2[k] = mu * mDecay;
        if (last) rain[k] = P / L; // (the rain on a cell is the water the air passing over it sheds: a slow wind brings less)
      }
    }
  }
}
function stir(S) {
  const { W, H } = S, q = S.q, q2 = S.q2;
  for (let j = 0; j < H; j++) {
    const r = j * W, rn = (j > 0 ? j - 1 : j) * W, rs = (j < H - 1 ? j + 1 : j) * W;
    for (let i = 0; i < W; i++) { const e = i + 1 === W ? 0 : i + 1, w = i === 0 ? W - 1 : i - 1; q[r + i] = 0.7 * q2[r + i] + 0.075 * (q2[r + e] + q2[r + w] + q2[rn + i] + q2[rs + i]); }
  }
  const t = S.m; S.m = S.m2; S.m2 = t;
}
/** A living plate world's climate, made once and kept on its plates (null for a world without seas, or not the planet generator's). b: the world's record (tempK, radiusKm). */
export function climateOf(P, b) {
  if (!P || !P.pg || !P.living) return null;
  if (P.clim) return P.clim;
  const g = climateGen(P, b);
  let r;
  while (!(r = g.next()).done);
  return P.clim;
}
/** climateOf as a job in slices (a generator; yields every row or so, well under a millisecond each); keeps the result on P.clim. */
export function* climateGen(P, b) {
  if (!P || !P.pg || !P.living || P.clim) return P ? P.clim : null;
  b = P.rec || b; // (the plates' own copy of the record's numbers: the same climate whoever asks first)
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const W = CLIM_W, H = CLIM_H, N = W * H, R = b.radiusKm || 6371, relKm = reliefKmOf(b), M = meanTempC(b), s = P.seed;
  const h = new Float32Array(N), hk = new Float32Array(N), sea = new Uint8Array(N), lat = new Float32Array(H), dx = new Float32Array(H), dy = (Math.PI * R) / H;
  for (let j = 0; j < H; j++) {
    lat[j] = ((j + 0.5) / H - 0.5) * Math.PI; dx[j] = Math.max(1, (2 * Math.PI * R * Math.cos(lat[j])) / W);
    for (let i = 0; i < W; i++) { const k = j * W + i; h[k] = broadDry(P, dirOf(i, j)).h; sea[k] = h[k] < 0 ? 1 : 0; hk[k] = sea[k] ? 0 : h[k] * relKm; if ((i & 31) === 31 && i < W - 1) yield; } // (a slice a sixth of a row: the plates' first reads are slow)
    yield;
  }
  // the distance from the sea (km): a chamfer over the map, round the date line, a few sweeps each way
  const ocean = new Float32Array(N);
  for (let k = 0; k < N; k++) ocean[k] = sea[k] ? 0 : 1e9;
  for (let pass = 0; pass < 6; pass++) {
    const fw = (pass & 1) === 0;
    for (let jj = 0; jj < H; jj++) {
      const j = fw ? jj : H - 1 - jj, jo = fw ? j - 1 : j + 1, dxj = dx[j];
      for (let ii = 0; ii < 2 * W; ii++) { // (twice round: what comes in over the date line carries on)
        const i = (fw ? ii : 2 * W - 1 - ii) % W, k = j * W + i, io = (i + (fw ? W - 1 : 1)) % W;
        let d = ocean[k];
        const e = ocean[j * W + io] + dxj; if (e < d) d = e;
        if (jo >= 0 && jo < H) {
          const dg = Math.hypot(0.5 * (dxj + dx[jo]), dy), r = jo * W;
          let v = ocean[r + i] + dy; if (v < d) d = v;
          v = ocean[r + (i + W - 1) % W] + dg; if (v < d) d = v;
          v = ocean[r + (i + 1) % W] + dg; if (v < d) d = v;
        }
        ocean[k] = d;
      }
      if ((jj & 7) === 7) yield;
    }
  }
  // the winds by latitude (weather.js windOf: u east, v north), and where each cell's air was a step back (the step: a cell's height, dy km), as four cells and weights
  const L = dy, wu = new Float32Array(H), wv = new Float32Array(H), lift = new Float32Array(H), tLat = new Float32Array(H), stp = new Float32Array(H);
  const i0 = new Int32Array(N * 4), wq = new Float32Array(N * 4), hu = new Float32Array(N);
  for (let j = 0; j < H; j++) {
    const w0 = windOf(Math.sin(lat[j])), w = { u: w0.u, v: -w0.v }, sp = Math.hypot(w.u, w.v), ux = sp > 1e-4 ? w.u / sp : 0, vy = sp > 1e-4 ? w.v / sp : 0, step = Math.max(0.35, Math.min(1, sp));
    wu[j] = w.u; wv[j] = w.v; stp[j] = step; lift[j] = liftOf(Math.abs(lat[j]) * 180 / Math.PI); tLat[j] = tempAtLat(M, lat[j]);
    const di = (-ux * step * L) / dx[j], djv = (-vy * step * L) / dy;
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      let x = i + di, y = clamp(j + djv, 0, H - 1);
      x = ((x % W) + W) % W;
      const xa = Math.floor(x), ya = Math.min(H - 2, Math.floor(y)), fx = x - xa, fy = y - ya, xb = (xa + 1) % W;
      i0[k * 4] = ya * W + xa; i0[k * 4 + 1] = ya * W + xb; i0[k * 4 + 2] = (ya + 1) * W + xa; i0[k * 4 + 3] = (ya + 1) * W + xb;
      wq[k * 4] = (1 - fx) * (1 - fy); wq[k * 4 + 1] = fx * (1 - fy); wq[k * 4 + 2] = (1 - fx) * fy; wq[k * 4 + 3] = fx * fy;
      let v = 0; for (let c = 0; c < 4; c++) v += wq[k * 4 + c] * hk[i0[k * 4 + c]];
      hu[k] = v;
    }
    if ((j & 15) === 15) yield;
  }
  // the moisture and the sea's air carried on the wind until they settle (a step a sweep: as many sweeps as a wind needs to cross the widest continent)
  let q = new Float32Array(N), m = new Float32Array(N), q2 = new Float32Array(N), m2 = new Float32Array(N);
  const rain = new Float32Array(N), kE = 1 - Math.exp(-L / 600), kM = 1 - Math.exp(-L / 300), mDecay = Math.exp(-L / 1400), base = L / 4000, recycle = 0.55;
  for (let k = 0; k < N; k++) { const T = tLat[(k / W) | 0]; q[k] = sea[k] ? capOf(T) : 0.2; m[k] = sea[k] ? 1 : 0; }
  yield;
  const sweeps = Math.ceil(Math.min(3 * W, (0.75 * W * Math.max(...dx)) / L) / 2) + 24;
  // (per row: how much the air rains out over a step of flat land, and the sea's moisture there; the land's own share from its climb: orographic rain, worked once)
  const rowRate = new Float32Array(H), rowCap = new Float32Array(H), oro = new Float32Array(N);
  for (let j = 0; j < H; j++) { rowRate[j] = base * stp[j] * lift[j]; rowCap[j] = capOf(tLat[j]); }
  for (let k = 0; k < N; k++) {
    if (sea[k]) { oro[k] = 0; continue; }
    const up = hk[k] - hu[k];
    // (air lifted a kilometer cools about 6 deg C and sheds a tenth of its water, once it is past the first few hundred meters' dryness; the air sinking down a lee slope warms and holds its water)
    // (and under the subtropical highs the sinking air's lid keeps even a range's rain small)
    oro[k] = up > 0 ? (1 - Math.exp(-0.15 * Math.max(0, up - 0.3))) * (0.3 + 0.7 * Math.min(1, lift[(k / W) | 0])) : 3 * up; // (oro under 0: three times the fall, km)
  }
  yield;
  const S = { W, H, N, q, m, q2, m2, i0, wq, sea, oro, rowRate, rowCap, L, rain, kE, kM, mDecay, recycle };
  for (let it = 0; it < sweeps; it++) {
    // (the first sweeps and the last (which writes the rain: a new path) in bands of rows, a slice each: run whole, before the engine had compiled them, they took 7 to 17 ms; the same numbers either way)
    const band = it < 3 || it === sweeps - 1 ? 16 : H;
    for (let j = 0; j < H; j += band) { carry(S, it === sweeps - 1, j, Math.min(H, j + band)); if (band < H) yield; }
    stir(S);
    yield;
  }
  q = S.q; m = S.m;
  // into millimeters a year, smoothed over the land (the wind's steps shouldn't show); the temperatures
  const RAIN_K = 3.0e6, rr = new Float32Array(N), tSea = new Float32Array(N);
  for (let k = 0; k < N; k++) rr[k] = rain[k] * RAIN_K;
  const tmp = new Float32Array(N);
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (i === 0 && (j & 3) === 3) yield; // (every four rows: the first pass runs before it is compiled)
      const k = j * W + i;
      let sw = 0, sr = 0;
      for (let dj = -1; dj <= 1; dj++) { const jj = j + dj; if (jj < 0 || jj >= H) continue; for (let di = -1; di <= 1; di++) { const qk = jj * W + ((i + di + W) % W); if (sea[qk] !== sea[k]) continue; const w = (di ? 1 : 2) * (dj ? 1 : 2); sw += w; sr += w * rr[qk]; } }
      tmp[k] = sr / sw;
    }
    rr.set(tmp);
    yield;
  }
  for (let j = 0; j < H; j++) {
    const sl2 = Math.sin(lat[j]) ** 2;
    for (let i = 0; i < W; i++) {
      const k = j * W + i, d = dirOf(i, j), wob = (fbm3(d[0] * 2.4 + 3, d[1] * 2.4, d[2] * 2.4 - 1, s + 71, 3) - 0.5) * 5;
      tSea[k] = tLat[j] + wob + (sea[k] ? 1.5 * sl2 : (3 - 14 * sl2) * (1 - m[k])); // (the sea's air mild; a continent's middle hot in the tropics, bitter toward the poles)
    }
    if ((j & 7) === 7) yield;
  }
  const ms = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
  P.clim = { W, H, R, relKm, M, h, sea, tSea, rain: rr, ocean, mar: m, wu, wv, sweeps, ms };
  return P.clim;
}

const OUT = { tSea: 0, rain: 0, ocean: 0, mar: 0, sea: 0, wu: 0, wv: 0, lat: 0 };
/**
 * The climate at a unit direction in the terrain's frame (bilinear): { tSea (deg C at the sea's level), rain (mm a year), ocean (km to the sea), mar (the sea air's share), sea (the share of sea
 * cells round it), wu, wv (the wind east and north), lat (rad) }. One object, overwritten by the next call.
 */
export function climAt(C, n) {
  const lat = Math.asin(clamp(n[1], -1, 1)), lon = Math.atan2(n[2], n[0]);
  let fu = (lon / (Math.PI * 2)) * C.W - 0.5; fu = ((fu % C.W) + C.W) % C.W;
  const fv = clamp((lat / Math.PI + 0.5) * C.H - 0.5, 0, C.H - 1), ia = Math.floor(fu), ja = Math.min(C.H - 2, Math.floor(fv)), a = fu - ia, bb = fv - ja, ib = (ia + 1) % C.W;
  const k00 = ja * C.W + ia, k10 = ja * C.W + ib, k01 = (ja + 1) * C.W + ia, k11 = (ja + 1) * C.W + ib, w00 = (1 - a) * (1 - bb), w10 = a * (1 - bb), w01 = (1 - a) * bb, w11 = a * bb;
  const f = (A) => A[k00] * w00 + A[k10] * w10 + A[k01] * w01 + A[k11] * w11;
  OUT.tSea = f(C.tSea); OUT.rain = f(C.rain); OUT.ocean = f(C.ocean); OUT.mar = f(C.mar); OUT.sea = f(C.sea); OUT.lat = lat;
  const jj = clamp(Math.round(fv), 0, C.H - 1); OUT.wu = C.wu[jj]; OUT.wv = C.wv[jj];
  return OUT;
}
/** The temperature (deg C) at the ground hKm over the sea at a unit direction in the terrain's frame. */
export const tempAt = (C, n, hKm) => climAt(C, n).tSea - LAPSE * Math.max(0, hKm);

// ───────── biomes ─────────
/** The biomes: a name, the color from orbit (the map's sRGB: the ground's materials read it, gpu-terrain-materials.js matWeights: green grass, pale warm sand, white snow). */
export const BIOMES = [
  { id: 0, name: 'ice', c: [236, 240, 244] },
  { id: 1, name: 'tundra', c: [140, 142, 118] },
  { id: 2, name: 'boreal forest', c: [50, 80, 56] },
  { id: 3, name: 'cold desert', c: [170, 160, 136] },
  { id: 4, name: 'cold steppe', c: [148, 150, 108] },
  { id: 5, name: 'grassland', c: [142, 152, 80] },
  { id: 6, name: 'temperate forest', c: [56, 100, 52] },
  { id: 7, name: 'temperate rainforest', c: [38, 84, 50] },
  { id: 8, name: 'shrubland', c: [134, 128, 80] },
  { id: 9, name: 'desert', c: [208, 180, 122] },
  { id: 10, name: 'savanna', c: [166, 156, 82] },
  { id: 11, name: 'tropical seasonal forest', c: [72, 112, 50] },
  { id: 12, name: 'tropical rainforest', c: [32, 90, 42] },
];
/** The biome (BIOMES index) at a temperature at the ground (deg C) and a year's rain (mm): Whittaker's chart, the dry side by the aridity index. */
export function biomeOf(T, rain) {
  const ai = aiOf(T, rain);
  if (T < -10) return 0;
  if (T < -2) return 1;
  if (T < 4) return ai < 0.2 ? 3 : ai < 0.4 ? 4 : 2;
  if (T < 18) {
    if (ai < 0.2) return T < 9 ? 3 : 9;
    if (ai < 0.5) return T < 9 ? 4 : T > 12 && ai < 0.38 ? 8 : 5;
    return ai < 1.4 ? 6 : 7;
  }
  if (ai < 0.2) return 9;
  if (ai < 0.75) return ai < 0.32 ? 8 : 10;
  return T < 20 ? (ai < 1.4 ? 6 : 7) : ai < 1.3 ? 11 : 12;
}
/** The land's color for a temperature and rain, blended over the chart's neighbors (2 deg C and 15% of the rain each way) so no biome's edge is a line on the map. */
export function biomeColor(T, rain) {
  const c = [0, 0, 0];
  for (const [dt, dr] of [[0, 1], [2, 1], [-2, 1], [0, 1.16], [0, 0.86]]) { const b = BIOMES[biomeOf(T + dt, rain * dr)].c; c[0] += b[0] / 5; c[1] += b[1] / 5; c[2] += b[2] / 5; }
  return c;
}
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/**
 * A living world's land color under the planet generator (the map's, celestial.js): the biome at the ground's own temperature, bare alpine ground over the trees, a beach at the shore, bare rock on
 * steep ground and snow where it lies all year (less where it is dry or steep). T at the ground (deg C), rain (mm), u the height (units of the relief), steep 0..1, beach the shore's height (u).
 */
export function landColorPg(T, rain, u, steep, beach = 0.012) {
  let c = biomeColor(T, rain);
  c = mix(c, [124, 114, 102], smooth(3, -2, T) * 0.25 + smooth(0.5, 0.9, u) * (T > -4 ? 0.55 : 0.2)); // (the tree line: alpine ground and scree)
  if (u < beach && T > 0) c = mix(c, [206, 190, 146], 0.7);
  c = mix(c, [118, 108, 98], steep * 0.8 * (u > 0.2 ? 1 : 0.5));
  const snow = smooth(SNOW_T + 2, SNOW_T - 6, T) * (0.45 + 0.55 * clamp01(rain / 600 + 0.1)) * (1 - 0.7 * steep);
  return snow > 0.01 ? mix(c, [238, 241, 246], snow) : c;
}
/**
 * Everything at a unit direction in the terrain's frame for ground hKm over the sea: { T (deg C at the ground), tSea, rain (mm), ai, arid, runoff, biome (BIOMES index), ocean (km), sea }.
 */
export function climateHere(C, n, hKm) {
  const c = climAt(C, n), T = c.tSea - LAPSE * Math.max(0, hKm), rain = c.rain;
  return { T, tSea: c.tSea, rain, ai: aiOf(T, rain), arid: aridOf(T, rain), runoff: runoffOf(T, rain), biome: biomeOf(T, rain), ocean: c.ocean, sea: c.sea, wu: c.wu, wv: c.wv };
}
