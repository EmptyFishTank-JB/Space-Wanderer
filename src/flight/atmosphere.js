// A gas giant's air, for flying in it: pressure, temperature, density, wind, cloud, from Codex's reference model
// (claude_review/Space-Wanderer_Codex_Milky_Way_and_Gas_Giant_2026-12-02.md), reviewed and fitted to the game:
// - the world's own gravity (body.g) sets the scale height, not a fixed 24 m/s², so the model and the flight agree;
// - below the 1-bar level the adiabatic branch runs on down, the pressure climbing past anything a hull can take (no
//   floor: the hull's the limit), clamped only far below (DEEP_KM, thousands of bar) to keep the numbers finite;
// - the wind comes back as a vector in the world's own turning frame (east, north and up at the point made into
//   body-fixed directions), the frame the flight is in near a giant;
// - every giant has a profile: one with a look has its look's (Mavis 1102 its painted one: bands, jets, its storm;
//   Jupiter, Saturn, Uranus and Neptune their real jets and storms: render/looks.js), any other one made from its seed.
// Heights are km above the 1-bar radius (body.R), pressure in Pa, wind in m/s, time in mission seconds. Pure.
import { latLon, v3 } from './world3d.js';
import { hash, strHash } from '../render/gfx.js';
import { LOOKS, lookOfAny } from '../render/looks.js';
import { makeGreat, greatFromKey, greatAt } from './greatstorm.js';
import { mainNow, lifeAt } from './storm-life.js';

export const PA_PER_BAR = 100_000;
const GAS_R = 3615; // J/(kg K): a hydrogen-helium mix
const GAS_CP = 13_000; // J/(kg K)
/** How deep the model goes (km below the 1-bar level): past it, the air's as it is there (some 5,000 bar on Mavis 1102). */
export const DEEP_KM = 1500;
/** How deep the light goes (km below the 1-bar level): below it, the dark. */
export const DARK_KM = 220;

/**
 * Mavis 1102's weather, as painted (its look's, in render/looks.js): a jet under the white streaks of the north, one
 * along each of the two dark bands in the south (−13° and −36°), and its storm the white spot in the north (15.6°).
 */
export const MAVIS_WEATHER = LOOKS.mavis.weather;

/**
 * A giant's weather: its look's own (Mavis 1102's, Jupiter's...), or one made from the world's seed (its jets and its
 * storm where they fall). A weather may carry flowK: how fast its clouds are seen to drift, against its winds' speed.
 */
export function weatherOf(body) {
  const sim = body.b || body, L = lookOfAny(sim);
  if (L && L.weather) { if (L.weather.great === 'seed') seededGreat(L.weather); return L.weather; }
  // (one made from the seed is kept, so the same weather comes back each call: what's worked out from it once, its
  // strongest shear, is kept with it rather than worked out again on every physics step)
  const key = `${body.seed || 0}:${body.id}:${body.type}`;
  let M = madeWeather.get(key);
  if (!M) {
    M = makeWeather(body);
    if (madeWeather.size > 32) madeWeather.delete(madeWeather.keys().next().value);
    madeWeather.set(key, M);
  }
  return M;
}
const madeWeather = new Map();
/**
 * A look's weather whose great storm comes from its own seed (Mavis 1102's: `great: 'seed'`, in the band of latitude its look
 * gives, greatLat): made once and put in the look's weather (the authored world is the same in every galaxy, so is its storm).
 */
function seededGreat(LW) {
  const [lo, hi] = LW.greatLat || [null, null];
  LW.great = greatFromKey(LW.id, LW.storm, lo, hi);
}
/** A weather's great storm (greatstorm.js), or null: the real giants have none, a generated one and Mavis 1102 one each. */
export const greatOf = (W) => (W && W.great && typeof W.great === 'object' ? W.great : null);
function makeWeather(body) {
  const h = strHash(`${body.seed || 0}:${body.id}:weather`), ice = body.type === 'ice_giant';
  const jets = [0, 1, 2].map((k) => ({ latitude: (hash(h, 1 + k) - 0.5) * 1.2, width: 0.06 + hash(h, 5 + k) * 0.08, eastMS: (hash(h, 9 + k) - 0.4) * (ice ? 160 : 220) }));
  // (its storm lives and dies and forms again, storm-life.js mainNow: a generated giant is all lifecycle, 2027-01-02)
  const storm = { latitude: (hash(h, 21) - 0.5) * 1.0, longitude: hash(h, 22) * Math.PI * 2, width: 0.08 + hash(h, 23) * 0.1, driftRadS: (hash(h, 24) - 0.5) * 5e-6, windMS: 40 + hash(h, 25) * 60, life: 'cycle' };
  return {
    id: `gen:${body.id}`, lifeSeed: strHash(`${body.seed || 0}:${body.id}:life`), referenceTempK: ice ? 70 : 130 + hash(h, 20) * 60, jets, storm,
    great: makeGreat(strHash(`${body.seed || 0}:${body.id}:great`), storm), // (its great storm: greatstorm.js)
    haze: ice ? [90, 140, 170] : [120, 110, 90], deck: ice ? [120, 170, 200] : [200, 160, 110], trough: ice ? [60, 90, 120] : [120, 80, 60], edge: [220, 220, 220],
  };
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ───────── the cloud layers ─────────
/** km: Mavis 1102's scale height (how far up its pressure falls by e), the yardstick the layers are drawn to. */
const MAVIS_H = (GAS_R * 165) / 20.98;
const bandsCache = new Map();
/**
 * A giant's cloud layers, each a band of cloud with a height to it (km over the 1-bar level), thickest at its middle
 * and thinning above and below, the bands overlapping where they meet: the high haze, the main deck, the trough's haze
 * under it, the lower deck, the water deck (layout 2), and the murk below them all thickening into the dark. Each { mid, up, down (how far it
 * reaches above and below its middle), p (its shape: 2 a soft swell, 4 a deck with a body to it), sigma (how thick at
 * its middle: its extinction, per km; 3.9 over it is how far you see in it) }; the deep's { top, scale, sigma } (its
 * thickness growing e-fold every `scale` km down from `top`); `top` the highest the air's drawn. Mavis 1102's as here;
 * any other giant's scaled by its own scale height against Mavis 1102's, so each layer sits at about the same pressure
 * on every giant, and by its weather's hazeK (a hazier sky: Saturn's, the ice giants'). k: the scale.
 */
export function cloudBands(W, g, layout = DECKS_V) {
  const key = `${W.id}:${W.referenceTempK}:${g}:${layout}`;
  let B = bandsCache.get(key);
  if (B) return B;
  const k = Math.max(0.5, Math.min(2.2, (GAS_R * W.referenceTempK) / Math.max(1, g) / MAVIS_H)), hz = W.hazeK ?? 1, L = LAYOUTS[layout] || LAYOUTS[DECKS_V];
  const band = (a, p, sigma) => ({ mid: a[0] * k, up: a[1] * k, down: a[2] * k, p, sigma });
  B = {
    k, layout,
    haze: band(L.haze, 2, 0.022 * hz),
    deck: band(L.deck, 4, 4 * (W.deckK ?? 1)),
    trough: band(L.trough, 2, L.troughK * 0.11 * Math.sqrt(hz)),
    low: band(L.low, 4, 4.5),
    water: L.water ? band(L.water, 4, L.water[3]) : null,
    deep: { top: L.deep[0] * k, scale: L.deep[1] * k, sigma: 0.25 },
    top: 78 * k,
  };
  if (bandsCache.size > 32) bandsCache.delete(bandsCache.keys().next().value);
  bandsCache.set(key, B);
  return B;
}
/**
 * The cloud layers' layouts (km on Mavis 1102: [middle, reach up, reach down], each giant's scaled by its k), by version. Heights are over the 1-bar level.
 *   1 (to 2026-12): the decks stacked close, as Earth's cloud layers are: the main deck's base running into the lower deck's top, the trough's haze filling the gap.
 *   2 (docs/giant-scale/): spaced by pressure, as Jupiter's are. The main (ammonia) deck stays where every height in the game hangs off it (its tops near 0.75 bar, the aerostats over
 *     them: Sagan Spire at 18 km, ~0.5 bar), thinner below (its base near 1.5 bar); the lower (NH4SH) deck near 2.7 bar, ~28 km under it with clear air and a thin haze between; the
 *     water deck at 5-6 bar, ~30 km under that; the murk thickening into the dark below the water. (giant-scale.js deckPressures says the pressures; tests/giant-scale.test.mjs holds them.)
 * Nothing saved holds a deck's height (a save holds where you are; the decks are drawn and felt from these), so a layout is the world's look and feel, not its data: every giant has
 * the newest, and a layout is kept here to compare against (cloudBands(W, g, 1)).
 */
export const LAYOUTS = {
  1: { haze: [38, 4.5, 4], deck: [-5, 8, 11], trough: [-22, 10, 9], troughK: 1, low: [-31, 5.5, 6], water: null, deep: [-37, 45] },
  2: { haze: [38, 4.5, 4], deck: [-5, 8, 5.5], trough: [-20, 8, 9], troughK: 0.4, low: [-33, 4, 5], water: [-64, 4.5, 7, 2.2], deep: [-72, 45] },
};
/** The newest layout (every giant's). */
export const DECKS_V = 2;
/** How much of a band there is at a height (km): 1 at its middle, falling away above and below. */
export function bandShape(b, h) {
  const u = (h - b.mid) / (h > b.mid ? b.up : b.down), u2 = u * u;
  return Math.exp(-(b.p === 4 ? u2 * u2 : u2));
}
/** How fast a band's thickness changes with height there, 0..1 (1 where it falls off fastest): its top and its base. */
export function bandEdge(b, h) {
  const u = Math.abs((h - b.mid) / (h > b.mid ? b.up : b.down)), u2 = u * u;
  return b.p === 4 ? (4 * u2 * u * Math.exp(-u2 * u2)) / 1.523 : (2 * u * Math.exp(-u2)) / 0.858;
}
/** The deep murk's thickness (per km) at a height: none above its top, growing e-fold every `scale` km below. */
export const deepSigma = (d, h) => (d.sigma * Math.exp((d.top - h) / d.scale)) / (1 + Math.exp((h - d.top) / 2));
/**
 * The layers at a height (km), as the weather has them: { deck, low, haze, trough } (how much of each, 0..1), inCloud
 * (how much of the height is in one), layer (the shear where layers meet, 0..1: the decks' tops and bases, a little at
 * the haze's), envelope (where the winds live: round the deck).
 */
export function layersAt(B, h) {
  const deck = bandShape(B.deck, h), low = bandShape(B.low, h), haze = bandShape(B.haze, h), trough = bandShape(B.trough, h), water = B.water ? bandShape(B.water, h) : 0;
  return {
    deck, low, haze, trough, water,
    inCloud: Math.max(deck, low, water, 0.6 * trough, 0.4 * haze),
    layer: clamp(Math.max(bandEdge(B.deck, h), 0.9 * bandEdge(B.low, h), 0.35 * bandEdge(B.haze, h)), 0, 1), // (the water deck (layout 2) has no shear of its own here yet: the depths' gusts, and the Redline Burn tuned on them, as they were: docs/giant-scale/)
    envelope: Math.exp(-(((h - 5) / 40) ** 2)),
  };
}
/** The turbulence from its parts: the shear between layers, the winds' own (jets' edges, storms) where they blow. */
export const turbMix = (layer, horiz, envelope, inCloud) => clamp(0.8 * layer + horiz * envelope * (0.3 + 0.7 * inCloud), 0, 1);

const shearCache = new WeakMap();
/** The most the east wind changes with latitude anywhere on a world (m/s a radian): its fastest band edge. */
function shearMax(W) {
  let m = shearCache.get(W);
  if (m) return m;
  m = 1e-6;
  for (let i = 0; i <= 2000; i++) m = Math.max(m, Math.abs(jets(W, (i / 2000 - 0.5) * Math.PI, 0, 0).shear));
  shearCache.set(W, m);
  return m;
}
/** The jets at a latitude: band (how far into one, 0..1), east (m/s), shear (how fast east changes with latitude). */
function jets(W, lat, lon, mt) {
  let band = 0, east = 0, shear = 0;
  for (const j of W.jets) {
    const off = 0.018 * Math.sin(2 * lon - mt * 0.00003), x = (lat - j.latitude - off) / j.width, core = Math.exp(-x * x);
    band = Math.max(band, core);
    east += j.eastMS * core;
    shear += (j.eastMS * -2 * x * core) / j.width;
  }
  return { band, east, shear };
}
/**
 * The storm at a place: storm (0..1, its middle 1), dx and dy (from its eye, in its widths), wall (0..1: round the eye, where its winds blow hardest). The weather's
 * storm where it is at mt and as strong as its life has it (storm-life.js mainNow: a painted one always full); and life: the lifecycle storms' { storm, wall } there
 * (storm-life.js lifeAt: their outbreaks towering, 2027-01-02).
 */
function stormAt(W, lat, lon, mt) {
  const M = mainNow(W, mt), k = Math.max(M.k, M.ob);
  const dx = (wrap(lon - M.lon) * Math.cos(lat)) / (M.w * 1.5), dy = (lat - M.lat) / M.w, r2 = dx * dx + dy * dy, storm = Math.exp(-r2) * k;
  return { storm, dx, dy, wall: (Math.sqrt(r2) * storm) / 0.4289, life: lifeAt(W, lat, lon, mt) }; // (the wind round it r e^-r², fastest at r = 0.71)
}
/**
 * The turbulence where the winds shear, the same field the flight's buffeting and the clouds' churning come from:
 * strongest where layers meet (the decks' tops and bases), along the jets' edges (where the east wind changes fastest
 * with latitude: the bands' edges) and in a storm (round its eye most); calm in a jet's middle, inside a deck's body and
 * in the clear air between. Pure. { turb (0..1), shear (the jets', 0..1), storm (the storm's, 0..1), layer (0..1) }.
 */
export function turbulenceAt(W, g, lat, lon, altKm, mt) {
  const J = jets(W, lat, lon, mt), S = stormAt(W, lat, lon, mt), Gs = greatAt(greatOf(W), lat, lon, mt);
  return turbulenceOf(W, g, J, S, altKm, Gs);
}
function turbulenceOf(W, g, J, S, altKm, Gs) {
  const L = layersAt(cloudBands(W, g), altKm);
  const shear = clamp(Math.abs(J.shear) / shearMax(W), 0, 1), storm = clamp(0.3 * S.storm + 0.9 * S.wall + Gs.turb + 0.3 * S.life.storm + 0.9 * S.life.wall, 0, 1);
  return { turb: turbMix(L.layer, horizTurb(shear, storm), L.envelope, L.inCloud), shear, storm, layer: L.layer };
}
/** The winds' own share of the turbulence, from the jets' shear and the storm's (each 0..1). */
export const horizTurb = (shear, storm) => 0.75 * shear + storm;
/**
 * The jets' shear and the storm's turbulence at a place (the parts of turbulenceAt that don't change with height). With a height (km, altKm),
 * also windENU: the wind there, sampleAir's own (the same jets, storm and great storm worked out once for both: haze.js propsAt wants both).
 */
export function windShear(W, lat, lon, mt, altKm = null) {
  const J = jets(W, lat, lon, mt), S = stormAt(W, lat, lon, mt), Gs = greatAt(greatOf(W), lat, lon, mt);
  // (the great storm's eyewall and its spiral bands count as a storm's wall: towering; its eye, geye, clearer still than a storm's)
  const out = {
    shear: clamp(Math.abs(J.shear) / shearMax(W), 0, 1), storm: clamp(0.3 * S.storm + 0.9 * S.wall + Gs.turb + 0.3 * S.life.storm + 0.9 * S.life.wall, 0, 1),
    wall: Math.max(S.wall, S.life.wall, clamp(Gs.wall + 0.55 * Gs.arm, 0, 1)), stormK: Math.max(S.storm, S.life.storm, Gs.core), band: J.band, geye: Gs.eye * Gs.core, garm: Gs.arm,
  };
  if (altKm != null) out.windENU = windOf(W, J, S, Gs, envelopeAt(Math.max(-DEEP_KM, altKm)));
  return out;
}
/** The weather's envelope at a height (km): where the winds live, round the cloud deck. */
const envelopeAt = (altKm) => Math.exp(-(((altKm - 5) / 40) ** 2));
/**
 * The wind (east, north, up, m/s) from the jets, the storm and the great storm at a place, by the envelope: round the storm's eye anticlockwise
 * seen from above for a positive windMS, clockwise for a negative; and the great storm's (greatstorm.js): its eyewall's winds, the spiral in
 * past it, rising in the wall and sinking in the eye.
 */
function windOf(W, J, St, Gs, envelope) {
  const S = W.storm, { dx, dy } = St;
  return [(J.east - S.windMS * dy * St.storm + Gs.east) * envelope, (S.windMS * dx * St.storm + Gs.north) * envelope, (12 * St.storm * Math.sin(3 * dx) + Gs.up) * envelope];
}

/**
 * The air at a latitude and longitude (rad, the world's own) and a height (km over the 1-bar level), at mission time
 * mt (s), on a world pulling g (m/s²): { pressurePa, temperatureK, density (kg/m³), band, storm, clouds (0..1),
 * windENU ([east, north, up] m/s, the turning frame's), turb (the turbulence, 0..1: turbulenceAt) }.
 */
export function sampleAir(W, g, lat, lon, altKm, mt) {
  altKm = Math.max(-DEEP_KM, altKm);
  const { pressurePa, temperatureK, density } = thermoAt(W, g, altKm);
  const envelope = envelopeAt(altKm); // (the weather lives round the cloud deck)
  const J = jets(W, lat, lon, mt), { band } = J;
  const St = stormAt(W, lat, lon, mt), Gs = greatAt(greatOf(W), lat, lon, mt);
  const windENU = windOf(W, J, St, Gs, envelope); // (round the storm's eye, and the great storm's: windOf)
  // (the great storm counts as a storm where its clouds are: its wall and bands, not its clear eye)
  const storm = Math.max(St.storm, St.life.storm, clamp(Gs.core * (1 - Gs.eye) * 0.7 + 0.5 * Gs.wall + 0.3 * Gs.arm, 0, 1));
  const clouds = clamp((0.12 + 0.44 * band + 0.8 * storm) * envelope, 0, 1);
  return { pressurePa, temperatureK, density, band, storm, clouds, windENU, turb: turbulenceOf(W, g, J, St, altKm, Gs).turb };
}

/**
 * The air's pressure (Pa), temperature (K) and density (kg/m³) at a height (km over the 1-bar level, sampleAir's own clamp to DEEP_KM applied)
 * on a world pulling g: the part of sampleAir that depends on nothing but the height (no place, no time), the same numbers. For a column of
 * heights at one place (redline.js escapeMargin's climb), where the winds and storms aren't wanted.
 */
export function thermoAt(W, g, altKm) {
  const h = Math.max(-DEEP_KM, altKm) * 1000, T0 = W.referenceTempK;
  const temperatureK = T0 + Math.max(0, -h) * g / GAS_CP;
  const pressurePa = h >= 0 ? PA_PER_BAR * Math.exp((-g * h) / (GAS_R * T0)) : PA_PER_BAR * (temperatureK / T0) ** (GAS_CP / GAS_R);
  return { pressurePa, temperatureK, density: pressurePa / (GAS_R * temperatureK) };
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

/**
 * How deep a craft is and how much danger the depth is, for what will use it (the Redline Burn idea, docs/TODO.md: climbing out of a giant's depths; no gameplay yet):
 * { bar (pressure), depth (0..1, on a log scale from 0.1 bar at the cloud tops' haze to 1,000 bar), light (0..1: the share of daylight's way down left, 0 by DARK_KM),
 * danger (0..1: 0 up to three quarters of the hull's rated pressure, 1 at twice it) }. Pure. craft.js puts it on c.air.depth.
 */
export function giantDepth(pressurePa, altKm, ratedBar) {
  const bar = pressurePa / PA_PER_BAR;
  return {
    bar,
    depth: clamp((Math.log10(Math.max(1e-6, bar)) + 1) / 4, 0, 1),
    light: clamp(1 + Math.min(0, altKm) / DARK_KM, 0, 1),
    danger: clamp((bar / Math.max(0.1, ratedBar) - 0.75) / 1.25, 0, 1),
  };
}
