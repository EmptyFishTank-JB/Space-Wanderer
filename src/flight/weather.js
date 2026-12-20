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
// over dry or heated ground; it is above the local terrain.
// Heights: low genera are over the local terrain (AGL), mid and high genera sit at heights over the mean sea level (ice does not follow the ground), scaled by the tropopause (higher in the tropics).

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
  st: { base: 80, baseVar: 380, th: 260, thVar: 420, tau: 5.5 }, sc: { base: 500, th: 420, thVar: 520, tau: 6.5 },
  cu: { tau: 9 }, cb: { tau: 40, cell: 4.2, p: 0.42, anvil: 1700, tauAnvil: 3.2 },
  ac: { base: 3700, th: 480, tau: 2.6 }, as_: { base: 3300, th: 1500, tau: 3.4 }, ns_: { th: 4200, tau: 16 },
  ci_: { base: 8600, th: 1300, tau: 0.7 }, cc: { base: 6900, th: 420, tau: 1.3 }, cs_: { base: 7500, th: 1100, tau: 0.8 },
  // the winds: the level's drift (a multiple of the map's own drift) and its turn from the surface wind (rad)
  drift: { low: 1, mid: 1.5, high: 2.2 }, turn: { low: 0, mid: 0.25, high: 0.55 },
  tropo: { equator: 12500, pole: 8500 },
  // lifting condensation level (m over the ground): dry 2800 + 250, wet 250; heating lifts it
  lcl: { wet: 250, dryAdd: 2600, heat: 700, min: 120, max: 3800 },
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

/** The lifting condensation level over the ground (m): hum 0..1 humidity, heat 0..1 the day's heating, lift -1..1 the terrain's lift (windward positive: it lowers the level). */
export function lclOf(hum, heat = 0, lift = 0) {
  return clamp(WX.lcl.wet + WX.lcl.dryAdd * (1 - hum) ** 1.3 + WX.lcl.heat * heat * (1 - hum * 0.5) - 420 * Math.max(0, lift), WX.lcl.min, WX.lcl.max);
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
