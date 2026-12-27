// The weather that drives the clouds' ten genera (the card's layered volume: gpu-cloud-wx-glsl.js, gpu-cloud-layers-glsl.js). ONE model, here the numbers and the pure rules, in GLSL the same rules
// on the card (the shader is built from these constants, tests/cloud-layers.test.mjs keeps the two in step).
//
// THE FIELD (per world, seeded, evolving): a synoptic "system intensity" s (0..1) from a slow 3D noise that the winds carry (each level drifts at its own rate: the high winds shear the cirrus off the low
// deck), lifted by the world's own cloud map (where the baked map is cloudy the system is deeper: orbit and ground agree), by the storm tracks (about 50 degrees) and lowered in the subtropical highs
// (about 27 degrees). A system laid out this way is a front seen from orbit: s grows toward its center, and the genera follow s like a warm front's sequence passes overhead:
//   cirrus (s .14-.4) -> cirrostratus (.34-.52) -> altostratus (.5-.68) -> nimbostratus (.74+), with a cold front's cumulonimbus line along a ridge of a second noise inside the system, altocumulus patches
//   ahead of it, cumulus where the day heats the ground and the air is unstable, stratus where it is stable and humid (valley fog, fog on a cool sea), stratocumulus in between.
// HUMIDITY from the climate bands (the equator's wet belt, the storm tracks, the subtropical dry belts), sea against land, the world's own cloud map, the ground's biome (a dry ground's color) and the
// terrain: the windward side of a range is wetter and lifted, the lee side dry (a rain shadow), a lenticular altocumulus stands downwind of a ridge, a cap cloud on a peak. INSTABILITY from the day's
// heating (the sun's height at the column), the sea (cool, stable), the wet tropics and the lift. The LIFTING CONDENSATION LEVEL (the base of cumulus and stratocumulus) is lower in humid air and higher
// over dry or heated ground and over plateaus; it is above the local ground (src/flight/wx-ground.js: the real ground, smoothed to several km, on every world, map or not).
// Heights: cumulus, stratocumulus, cumulonimbus and nimbostratus are over the local ground (AGL); stratus and marine layers have a FLAT TOP over sea level (hills poke through, valleys fill); mid and high
// genera sit at heights over the mean sea level (ice does not follow the ground), scaled by the tropopause (higher in the tropics).
// Big cumulus (congestus) stand on a coarser grid of cells where the air is unstable and humid, in clusters. Valley and canyon fog (fogPool) is its own analytic layer, not a genus: a flat top a fixed
// depth over the ground's local floor, on clear nights and at dawn. The winds carry everything at real speeds (WX.wind), in float64 from the mission's clock.

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

/** The genera, in order: low (stratus, stratocumulus, cumulus, cumulonimbus), mid (altocumulus, altostratus, nimbostratus), high (cirrus, cirrocumulus, cirrostratus). */
export const GENERA = ['stratus', 'stratocumulus', 'cumulus', 'cumulonimbus', 'altocumulus', 'altostratus', 'nimbostratus', 'cirrus', 'cirrocumulus', 'cirrostratus'];
export const LAYER_OF = { stratus: 'low', stratocumulus: 'low', cumulus: 'low', cumulonimbus: 'low', altocumulus: 'mid', altostratus: 'mid', nimbostratus: 'mid', cirrus: 'high', cirrocumulus: 'high', cirrostratus: 'high' };

/** The model's numbers (GLSL reads the same). Heights in m; tau the vertical optical depth of a full-cover layer. */
export const WX = {
  // the front sequence over the system intensity s: [rise from, rise to, fall from, fall to, strength kept at the fall's end]
  ci: [0.2, 0.46, 0.62, 0.92, 0.5], cs: [0.3, 0.46, 0.62, 0.8, 0], as: [0.52, 0.7, 0.9, 1.0, 0.6], ns: [0.76, 0.93, 2, 3, 1],
  // genera: base (m; low ones over the terrain, the rest over sea level), thickness, tau
  // stratus: its FLAT TOP over the sea level (m: topDry down to topWet with humidity, fogTop for a fog), over high ground that much over the coarse (hundreds of km) ground level; clear: inland (no fog) the deck's base stays that far over the ground; th, thVar: thickness
  st: { topDry: 900, topWet: 500, fogTop: 250, clear: 250, th: 260, thVar: 420, tau: 5.5 }, sc: { base: 500, th: 420, thVar: 520, tau: 6.5 },
  cu: { tau: 9 }, cb: { tau: 40, cell: 4.2, p: 0.42, anvil: 1700, tauAnvil: 3.2 },
  ac: { base: 3700, th: 480, tau: 2.6 }, as_: { base: 3300, th: 1500, tau: 3.4 }, ns_: { th: 4200, tau: 16 },
  ci_: { base: 8600, th: 1300, tau: 0.7 }, cc: { base: 6900, th: 420, tau: 1.3 }, cs_: { base: 7500, th: 1100, tau: 0.8 },
  // the winds: the level's drift (a multiple of the map's own drift) and its turn from the surface wind (rad)
  drift: { low: 1, mid: 1.5, high: 2.2 }, turn: { low: 0, mid: 0.25, high: 0.55 },
  tropo: { equator: 12500, pole: 8500 },
  // lifting condensation level (m over the ground): wet 250, dryAdd more in dry air; heating lifts it. The cumulus base is it, over a floor (m: fair-weather cumulus stands 0.6 to 1.5 km up; coast: the floor
  // on a truly humid coast), and higher over a plateau (plateau: m more a meter of ground over plateauFrom, at most plateauMax)
  lcl: { wet: 250, dryAdd: 2200, heat: 400, min: 120, max: 3800, floor: 600, coast: 350, plateau: 0.18, plateauFrom: 800, plateauMax: 500 },
  // congestus: the big cumulus's cells (km), the share of cells holding one at most (p), its depth (m: base + more by its cell), its optical depth; the clusters' size (km)
  cg: { cell: 7.5, p: 0.5, base: 1500, more: 2200, tau: 22, clusterKm: 34 },
  // the winds that carry the clouds: the map's drift at the surface level (m/s along the equator; the mid and high levels drift faster by WX.drift), how fast the weather's systems grow and fade
  // (noise cells a turn of the world) and the period (cells) their clock wraps at (every multiple of it in the shader is a whole number of the noise table's repeats)
  wind: { low: 18, evolve: 2.7, evolveWrap: 25600 },
  // near the eye only (m): the extinction inside a cloud (visibility 3.9 / it: cumulus 130 m, a cumulonimbus 80 m), full under from, gone past to; the wisps' reach
  near: { vis: 130, visCb: 80, from: 150, to: 900, wisp: 500 },
  // the sun's halo: 22 degrees, its width (rad)
  halo: { ang: 0.3840, width: 0.022 },
};

/** The tropopause over a latitude's sine (m): high in the tropics, low at the poles. */
export const tropopauseOf = (sl) => mix(WX.tropo.equator, WX.tropo.pole, smooth(0, 1, Math.abs(sl)) ** 1.4);

/** The surface wind at a latitude's sine as { u (east), v (north) } in units of the drift: trades under about 30 degrees, westerlies to 60, polar easterlies; high winds stronger, turned (shear). */
export function windOf(sl, level = 'low') {
  const a = Math.abs(sl), w = smooth(0.35, 0.55, a);
  let u = 0.9 * w - 0.7 * (1 - w);
  u *= 1 - smooth(0.88, 0.98, a) * 1.6;
  let v = 0.22 * Math.sin(a * 6.2832) * Math.sign(sl || 1);
  const k = level === 'high' ? 1.9 : level === 'mid' ? 1.3 : 1, turn = WX.turn[level] || 0;
  u *= k; v *= k;
  const c = Math.cos(turn * Math.sign(sl || 1)), s = Math.sin(turn * Math.sign(sl || 1));
  return { u: u * c - v * s, v: u * s + v * c };
}

const fr = (x) => x - Math.floor(x);
/**
 * How far the clouds have drifted at mission time mt (s): in turns of the world's map, unwrapped (float64), at WX.wind.low m/s along the equator (a world turning backward drifts the other way).
 * A real wind, not a share of the world's spin: so no jump where the spin wraps once a day.
 */
export const cloudTurns = (body, mt) => (mt * WX.wind.low * ((ownWeatherOf(body) || {}).windScale ?? 1) * (body && body.period < 0 ? -1 : 1)) / (2 * Math.PI * ((body && body.R) || 6371) * 1000);
/** The map's drift in texels, wrapped to [0, 384): what the cloud fields read (sea-draw.js cloudAt, the shaders' OFF). */
export const cloudOffOf = (body, mt) => fr(cloudTurns(body, mt)) * 384;
/** The weather's own clock (noise cells): the systems grow and fade at WX.wind.evolve cells a turn of the world, wrapped at a whole number of the noise's repeats. */
export const weatherClock = (body, mt) => { const v = (mt / Math.abs((body && body.period) || 86400)) * WX.wind.evolve, m = WX.wind.evolveWrap; return ((v % m) + m) % m; };

/** The lifting condensation level over the ground (m): hum 0..1 humidity, heat 0..1 the day's heating, lift -1..1 the terrain's lift (windward positive: it lowers the level). */
export function lclOf(hum, heat = 0, lift = 0) {
  return clamp(WX.lcl.wet + WX.lcl.dryAdd * (1 - hum) ** 1.3 + WX.lcl.heat * heat * (1 - hum * 0.5) - 420 * Math.max(0, lift), WX.lcl.min, WX.lcl.max);
}

/**
 * The base of cumulus and stratocumulus over the ground (m): the lifting level, never under the fair-weather floor (lower only on a truly humid coast: hum high and the sea about, seaW 0..1), and higher
 * over a plateau (zt: the ground's height over the sea).
 */
export function cuBaseOf(hum, heat = 0, lift = 0, zt = 0, seaW = 0) {
  const L = WX.lcl, coast = smooth(0.75, 0.9, hum) * smooth(0.08, 0.3, seaW), floor = mix(L.floor, L.coast, coast);
  return Math.min(L.max, Math.max(floor, lclOf(hum, heat, lift) + Math.min(L.plateauMax, L.plateau * Math.max(0, zt - L.plateauFrom))));
}
/** The stratus deck's flat top over the sea level (m): by humidity, over high ground that much over the coarse ground level zc; fogF 0..1 a fog's share (low). */
export const stratusTopOf = (hum, zc = 0, fogF = 0) => Math.max(0, zc) + mix(mix(WX.st.topDry, WX.st.topWet, clamp(hum)), WX.st.fogTop, fogF);
/** The share of the congestus grid's cells that hold a big cumulus: unstable, humid air, more in a cluster (cluster 0..1, a slow noise). */
export const congestusShare = (ins, hum, cluster = 0.5) => WX.cg.p * smooth(0.38, 0.62, ins) * smooth(0.35, 0.65, hum) * smooth(0.3, 0.75, cluster) * 2;

/**
 * THE POOLED FOG (a world's knob: body.weather.fogPool, or body.b.weather.fogPool; false: none): a flat-topped layer depth m over the local floor of the ground (the lowest ground about, smoothed), its top
 * soft over fall m, of extinction density (1/m: visibility 3.9 / density), in the share cover (0..1) of what the weather would give (clear calm nights and dawns, humid air); color [r, g, b] 0..255, null
 * the clouds' own. Default: a world with seas and a thick air has it. Returns { depth, fall, density, cover, color } or null.
 */
export function fogPoolOf(body) {
  const b = (body && (body.b || body)) || {}, own = (body && body.weather && body.weather.fogPool) ?? (b.weather && b.weather.fogPool);
  if (own === false) return null;
  const def = body && body.seas && b.atmosphere === 'thick' && b.type === 'earth_like' ? { depth: 160, fall: 60, density: 0.012, cover: 1, color: null } : null;
  return own ? { depth: 160, fall: 60, density: 0.012, cover: 1, color: null, ...own } : def;
}
/**
 * A WORLD'S WEATHER KNOBS (body.weather or body.b.weather; a world with none is as the model has it): genus { name: share of the model's cover (1 as it is) }, humidity (added), humidityEquator and
 * humidityPole (added more there), towersAtPoles (cumulonimbus only poleward of about 50 degrees), baseScale (the lifting level), windScale (how fast the clouds drift), fogPool (above; its persist is the
 * share of fog that stays whatever the sun and the weather do). The card gets them as KNOB_SLOTS vec4s (CLW0..3), each a difference from "as it is", so zeros change nothing:
 * CLW0..2.xy the genera in KNOB_ORDER (share - 1), CLW2.z humidity, CLW2.w baseScale - 1, CLW3 (humidityEquator, humidityPole, the fog's persist, towersAtPoles).
 */
export const KNOB_ORDER = ['stratus', 'stratocumulus', 'cumulus', 'cumulonimbus', 'altocumulus', 'altostratus', 'nimbostratus', 'cirrus', 'cirrocumulus', 'cirrostratus'];
export const KNOB_SLOTS = 4;
export const ownWeatherOf = (body) => (body && (body.weather || (body.b && body.b.weather))) || null;
export function weatherKnobsOf(body) {
  const out = new Array(KNOB_SLOTS * 4).fill(0), W = ownWeatherOf(body);
  if (!W) return out;
  KNOB_ORDER.forEach((g, i) => { out[i] = ((W.genus && W.genus[g]) ?? 1) - 1; });
  out[10] = W.humidity || 0; out[11] = (W.baseScale ?? 1) - 1;
  const P = fogPoolOf(body);
  out[12] = W.humidityEquator || 0; out[13] = W.humidityPole || 0; out[14] = (P && P.persist) || 0; out[15] = W.towersAtPoles ? 1 : 0;
  return out;
}
/**
 * What the weather's column multiplies the map's sea mask by (the card's wxTerrain and wxSeaAt; wx-here.js's twin): the mask is 0 or 1 in a byte of the aux texture, so the card reads it as 0 or 1/255.
 * Terrain versions 1 to 3 keep that (1: the sea's share as the clouds have always had it, about nothing, so the sea barely moistens the air); version 4 (the planet generator's worlds, opt-in) reads it
 * as the share it is (255): the marine air, the coast's low cloud base, no dry-ground or lee term over open water. A version and not a fix for all, because it changes the clouds and the rain over
 * every world with seas (and so the wet ground under them).
 */
export const SEA_SHARE_VERSION = 4;
export const seaShareScale = (body) => (((body && body.terrainVersion) || 1) >= SEA_SHARE_VERSION ? 255 : 1);
/** The knobs' humidity at a latitude's sine, added to the model's (the GLSL's own sum: wxBroad). */
export const knobHumidity = (knobs, sl) => knobs[10] + knobs[12] * (1 - smooth(0.2, 0.55, Math.abs(sl))) + knobs[13] * smooth(0.6, 0.9, Math.abs(sl));
/** A genus mix with the knobs' shares (the covers the card multiplies the same way). */
export function knobMix(mixIn, knobs, sl = 0) {
  const out = {};
  KNOB_ORDER.forEach((g, i) => { out[g] = clamp(mixIn[g] * (1 + knobs[i])); });
  if (knobs[15] > 0.5) out.cumulonimbus *= smooth(0.6, 0.85, Math.abs(sl));
  return out;
}

/** The fog's share of the sky it takes (0..1): humid air, a low sun or night, little system overhead (a clear calm night), stable air. */
export const fogCover = (hum, sunSin, sys, ins) => smooth(0.45, 0.72, hum) * (1 - smooth(0.14, 0.42, sunSin)) * (1 - smooth(0.6, 0.8, sys)) * (1 - smooth(0.35, 0.65, ins));
/** The mean share of full fog density along a straight run from height h0 to h1 (m) through a layer whose top is zF, soft over fall (the card's wxPoolRun). */
export function poolRun(h0, h1, zF, fall) {
  const u0 = (zF - h0) / fall + 0.5, u1 = (zF - h1) / fall + 0.5, G = (u) => (u <= 0 ? 0 : u < 1 ? (u * u) / 2 : u - 0.5);
  return Math.abs(u1 - u0) < 1e-3 ? clamp(u0) : (G(u1) - G(u0)) / (u1 - u0);
}

const seq = (r, s) => { const up = smooth(r[0], r[1], s); return r[3] > 1 ? up : up * (1 - (1 - r[4]) * smooth(r[2], r[3], s)); };
/**
 * The coverage (0..1) of each genus from the system intensity s and the column's state: hum, ins (instability), sh (the stratus's share of the stratiform cover), lift (orographic, -1..1), lee (0..1: just downwind
 * of a ridge), ice (an icy world, 0..1), thick (a thick air: one total deck). The warm front's order and the fair-weather and orographic ones. Returns { genus: coverage }.
 */
export function genusMix(s, hum = 0.6, ins = 0.3, lift = 0, lee = 0, ice = 0, thick = 0) {
  if (thick) s = 1;
  const ci = clamp(seq(WX.ci, s) * (1 + 0.8 * ice) + 0.12 * ins * hum);
  const cs = seq(WX.cs, s) * 0.95, as = seq(WX.as, s), ns = seq(WX.ns, s) * smooth(0.3, 0.6, hum) + 0.7 * Math.max(0, lift) * smooth(0.55, 0.8, hum);
  const ac = clamp((smooth(0.1, 0.35, s) * (1 - smooth(0.5, 0.75, s)) * 0.9 + 0.8 * lee) * smooth(0.2, 0.55, hum));
  const cc = clamp(smooth(0.2, 0.5, s) * (1 - smooth(0.55, 0.8, s)) * 0.5 * (0.5 + ice));
  const stable = 1 - ins, shS = stable ** 1.3;
  return { stratus: clamp(shS * smooth(0.25, 0.7, hum)), stratocumulus: clamp((1 - shS) * smooth(0.25, 0.7, hum) * (1 - ins * 0.4)), cumulus: clamp(ins * (1 - ns) * smooth(0.15, 0.5, hum)), cumulonimbus: clamp(smooth(0.5, 0.7, s) * (1 - smooth(0.95, 1.0, s)) * ins * 1.6),
    altocumulus: ac, altostratus: clamp(as), nimbostratus: clamp(ns), cirrus: ci, cirrocumulus: cc, cirrostratus: clamp(cs) };
}

/** What the sky mix means for rain (0..1): nimbostratus and cumulonimbus rain, the others do not. The city's rain and the volume's rain shafts both read this rule. */
export const rainOfMix = (m) => clamp(Math.max(m.nimbostratus * 0.85, m.cumulonimbus * 1.1));

/**
 * A city's sky from its own front (src/city/conditions.js frontAt: { kind, k }) as the system intensity it stands for and the genera it shows (the same rule the world's volume has): a rain front is
 * nimbostratus, a storm front cumulonimbus under an anvil, fog a stratus deck on the ground, snow a nimbostratus, dust a high altostratus veil, no front fair-weather cumulus and cirrus.
 */
export function skyOfFront(front, hum = 0.6) {
  const k = front ? front.k : 0, kind = front ? front.kind : '';
  const s = kind === 'rain' || kind === 'snow' ? 0.75 + 0.22 * k : kind === 'storm' ? 0.8 + 0.15 * k : kind === 'fog' ? 0.3 : kind === 'dust' ? 0.55 : 0.2 * (1 - k);
  const m = genusMix(s, kind === 'fog' ? 0.95 : hum, kind === 'storm' ? 0.85 : kind === 'fog' ? 0.04 : 0.3);
  if (kind === 'storm') m.cumulonimbus = clamp(1.25 * k);
  if (kind === 'fog') m.stratus = Math.max(m.stratus, 0.6 + 0.4 * k);
  return { s, mix: m, rain: rainOfMix(m) };
}

/** The dominant genus of a mix (the gallery's search, the labels). */
export function dominantOf(m) { let b = GENERA[0], v = -1; for (const g of GENERA) if (m[g] > v) { v = m[g]; b = g; } return b; }

/**
 * The lightning inside a cumulonimbus cell, the card's `wxFlash` in JS (gpu-cloud-wx-glsl.js): a cell (its id 0..1) flashes every 5 to 14 s at its own phase, a stroke and a second one 0.2 s later, lighting the
 * cloud from inside. t the scene's clock (s). Returns the brightness (0 .. about 1.1). The thunder's hook is the game's own (city/conditions.js flashAt, thunderBetween).
 */
export function flashOf(id, t) {
  const fr = (x) => x - Math.floor(x), P = 5 + 9 * fr(id * 7.31), u = (((t + P * fr(id * 13.7)) % P) + P) % P;
  return Math.exp(-u * 11) + (u >= 0.15 ? 0.7 * Math.exp(-Math.abs(u - 0.2) * 16) : 0);
}
