// A gas giant's air, for flying in it: pressure, temperature, density, wind, cloud, from Codex's reference model
// (claude_review/Space-Wanderer_Codex_Milky_Way_and_Gas_Giant_2026-12-02.md), reviewed and fitted to the game:
// - the world's own gravity (body.g) sets the scale height, not a fixed 24 m/s², so the model and the flight agree;
// - below the 1-bar level the adiabatic branch runs on down, the pressure climbing past anything a hull can take (no
//   floor: the hull's the limit), clamped only far below (DEEP_KM, thousands of bar) to keep the numbers finite;
// - the wind comes back as a vector in the world's own turning frame (east, north and up at the point made into
//   body-fixed directions), the frame the flight is in near a giant;
// - every giant has a profile: Mavis 1102 its painted one (bands, jets, its storm), any other one made from its seed.
// Heights are km above the 1-bar radius (body.R), pressure in Pa, wind in m/s, time in mission seconds. Pure.
import { latLon, v3 } from './world3d.js';
import { hash, strHash } from '../render/gfx.js';

export const PA_PER_BAR = 100_000;
const GAS_R = 3615; // J/(kg K): a hydrogen-helium mix
const GAS_CP = 13_000; // J/(kg K)
/** How deep the model goes (km below the 1-bar level): past it, the air's as it is there (some 5,000 bar on Mavis 1102). */
export const DEEP_KM = 1500;
/** How deep the light goes (km below the 1-bar level): below it, the dark. */
export const DARK_KM = 220;

/**
 * Mavis 1102's weather, as painted (its colors from celestial.js's palette): a jet under the white streaks of the north,
 * one along each of the two dark bands in the south (−13° and −36°), and its storm the white spot in the north (15.6°).
 */
export const MAVIS_WEATHER = {
  id: 'mavis', referenceTempK: 165,
  jets: [{ latitude: 0.17, width: 0.1, eastMS: 150 }, { latitude: -0.23, width: 0.09, eastMS: 105 }, { latitude: -0.63, width: 0.1, eastMS: -85 }],
  // (a northern anticyclone, turning clockwise seen from above: its windMS negative)
  storm: { latitude: 0.272, longitude: 0.8, width: 0.07, driftRadS: -0.000002, windMS: -85 },
  haze: [61, 88, 97], deck: [150, 64, 58], trough: [46, 38, 48], edge: [222, 218, 232],
};

/** A giant's weather: Mavis 1102's own, or one made from the world's seed (its jets and its storm where they fall). */
export function weatherOf(body) {
  const sim = body.b || body;
  if (sim.authored === 'mavis') return MAVIS_WEATHER;
  const h = strHash(`${body.seed || 0}:${body.id}:weather`), ice = body.type === 'ice_giant';
  const jets = [0, 1, 2].map((k) => ({ latitude: (hash(h, 1 + k) - 0.5) * 1.2, width: 0.06 + hash(h, 5 + k) * 0.08, eastMS: (hash(h, 9 + k) - 0.4) * (ice ? 160 : 220) }));
  return {
    id: `gen:${body.id}`, referenceTempK: ice ? 70 : 130 + hash(h, 20) * 60, jets,
    storm: { latitude: (hash(h, 21) - 0.5) * 1.0, longitude: hash(h, 22) * Math.PI * 2, width: 0.08 + hash(h, 23) * 0.1, driftRadS: (hash(h, 24) - 0.5) * 5e-6, windMS: 40 + hash(h, 25) * 60 },
    haze: ice ? [90, 140, 170] : [120, 110, 90], deck: ice ? [120, 170, 200] : [200, 160, 110], trough: ice ? [60, 90, 120] : [120, 80, 60], edge: [220, 220, 220],
  };
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The air at a latitude and longitude (rad, the world's own) and a height (km over the 1-bar level), at mission time
 * mt (s), on a world pulling g (m/s²): { pressurePa, temperatureK, density (kg/m³), band, storm, clouds (0..1),
 * windENU ([east, north, up] m/s, the turning frame's) }.
 */
export function sampleAir(W, g, lat, lon, altKm, mt) {
  altKm = Math.max(-DEEP_KM, altKm);
  const h = altKm * 1000, T0 = W.referenceTempK;
  const temperatureK = T0 + Math.max(0, -h) * g / GAS_CP;
  const pressurePa = h >= 0 ? PA_PER_BAR * Math.exp((-g * h) / (GAS_R * T0)) : PA_PER_BAR * (temperatureK / T0) ** (GAS_CP / GAS_R);
  const density = pressurePa / (GAS_R * temperatureK);
  const envelope = Math.exp(-(((altKm - 5) / 40) ** 2)); // (the weather lives round the cloud deck)
  let band = 0, east = 0;
  for (const j of W.jets) {
    const off = 0.018 * Math.sin(2 * lon - mt * 0.00003), core = Math.exp(-(((lat - j.latitude - off) / j.width) ** 2));
    band = Math.max(band, core);
    east += j.eastMS * core;
  }
  const S = W.storm, slon = S.longitude + S.driftRadS * mt;
  const dx = (wrap(lon - slon) * Math.cos(lat)) / (S.width * 1.5), dy = (lat - S.latitude) / S.width, storm = Math.exp(-(dx * dx + dy * dy));
  // (round the storm's eye: anticlockwise seen from above for a positive windMS, clockwise for a negative)
  const windENU = [(east - S.windMS * dy * storm) * envelope, S.windMS * dx * storm * envelope, 12 * storm * Math.sin(3 * dx) * envelope];
  const clouds = clamp((0.12 + 0.44 * band + 0.8 * storm) * envelope, 0, 1);
  return { pressurePa, temperatureK, density, band, storm, clouds, windENU };
}

/**
 * The air where a craft is, flying near a giant in its turning frame (p: body-fixed km from its middle): the sample,
 * its height, and the wind as a body-fixed vector in km/s.
 */
export function airAt(body, p, mt) {
  const n = v3.norm(p), altKm = v3.len(p) - body.R, { lat, lon } = latLon(body, n);
  const s = sampleAir(weatherOf(body), body.g || 24, lat, lon, altKm, mt);
  const ax = body.axis || [0, 0, 1], east0 = v3.cross(ax, n), el = v3.len(east0);
  const east = el > 1e-9 ? v3.mul(east0, 1 / el) : v3.norm(v3.cross([1, 0, 0], n)), north = v3.cross(n, east);
  // (p is body-fixed and the spin is about the axis, so east and north made from the axis are body-fixed already)
  const wind = v3.mul(v3.add(v3.add(v3.mul(east, s.windENU[0]), v3.mul(north, s.windENU[1])), v3.mul(n, s.windENU[2])), 0.001);
  return { ...s, altKm, wind };
}

/**
 * Drag over a step, in the air's own frame: velocity and air (km/s, the same frame), density (kg/m³), the craft's
 * ballistic coefficient (kg/m²), dt (s). Implicit, so it never overshoots. { qPa (dynamic pressure), velocity }.
 */
export function airDrag(velocity, air, density, ballistic, dt) {
  const rel = velocity.map((v, i) => (v - air[i]) * 1000), speed = Math.hypot(...rel);
  const qPa = 0.5 * density * speed * speed, decay = 1 / (1 + (density * speed * dt) / (2 * ballistic));
  return { qPa, velocity: rel.map((v, i) => air[i] + (v * decay) / 1000) };
}

/** How hard the air presses on a hull rated for `ratedBar`: 0 within it, then the share past it (1: twice its rating). */
export const overPressure = (pressurePa, ratedBar) => Math.max(0, pressurePa / (ratedBar * PA_PER_BAR) - 1);
