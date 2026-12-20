// A city's weather (plan stage A3): ONE conditions struct a frame, { rain, fog, wind, snow, dust, heat, storm, hour, overcast, cloud, wet }, that the shading, the people, the traffic and the sound all read.
// The game has weather on its giants (atmosphere.js weatherOf) and clouds on its worlds (sea-draw.js cloudsOf), but nothing for a city's streets, so each city has a seeded climate (from its latitude,
// its star and its seed) and weather fronts that roll in and out over game minutes. Pure functions of (climate, scene clock): a clock jump or a sleep costs nothing, a replay is the same weather.
//
//   climate = climateOf({ seed, lat (deg), star: { cls } , atmosphere })   once for a city
//   c = conditionsAt(climate, t, hour)                                     each frame; t: the scene clock (s)
//
// A front: the clock is cut into SLOT-long slots (40 min); a slot holds at most one front, a seeded kind (rain, storm, fog, dust, snow by the climate), a start, a length and a strength. Its strength
// ramps up and down with a smoothstep over a quarter of its length (never under 7 minutes), so a front is never an instant. The fronts never cross a slot's edge, so only one slot is looked at.
// Everything on top (the overcast, the clouds a city hides its lights under, the wet streets that dry after the rain) is derived from the same few numbers.
import { strHash } from '../render/gfx.js';
import { skyOfFront } from '../flight/weather.js';

export const SLOT = 2400; // s: one slot of the weather clock
const RAMP_MIN = 420;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (u) => { u = clamp(u); return u * u * (3 - 2 * u); };
const H = (a, b = 0, c = 0, d = 0) => { let h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519) ^ Math.imul(d | 0, 3266489917)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0; return (h >>> 0) / 4294967296; };
const mod = (a, n) => ((a % n) + n) % n;

/** The kinds of front and the conditions each one drives (the rest of the struct comes from the climate). */
export const FRONTS = ['rain', 'storm', 'fog', 'dust', 'snow'];

/**
 * A city's climate. info: { seed, lat (deg, the city's latitude), star: { cls: 'M' | 'K' | 'G' ... }, atmosphere: 'thick' | 'thin' | 'none' (default thick) }.
 * Returns { seed (a number), lat, temp (C, the year's mean), p: { rain, storm, fog, dust, snow } (the chance a slot holds that front), mist (the dawn fog's depth), cloudy (the base overcast), windy (0..1), heat (0..1), dry }.
 * Latitude: the tropics wet and hot (storms), the dry belts near 25 degrees dusty, the temperate bands rainy and foggy, the poles cold (snow). A cool star (a red dwarf) gives a dimmer, cloudier, windier sky.
 */
export function climateOf(info = {}) {
  const seed = typeof info.seed === 'number' ? info.seed >>> 0 : strHash(String(info.seed ?? 'city')) >>> 0, lat = Math.abs(info.lat ?? 40), sl = Math.sin((lat * Math.PI) / 180);
  const cool = { M: 1, K: 0.55, G: 0.2, F: 0.1 }[(info.star && info.star.cls) || 'G'] ?? 0.2, air = info.atmosphere === 'none' || info.atmosphere === 'trace' ? 0 : info.atmosphere === 'thin' ? 0.35 : 1;
  const jit = (k, a = 0.8, b = 1.2) => a + (b - a) * H(seed, k, 5);
  const tropic = smooth(1 - lat / 28), dryBelt = Math.exp(-(((lat - 26) / 9) ** 2)), temperate = smooth((lat - 28) / 14) * smooth((72 - lat) / 18), polar = smooth((lat - 55) / 20);
  const temp = (30 - 52 * sl * sl - 3 * (1 - cool) + 8 * (cool - 0.2)) * 0.9 + 4 * (H(seed, 9) - 0.5) - 3 * cool;
  const cold = smooth((3 - temp) / 10); // 0 warm .. 1 freezing
  const p = {
    rain: air * clamp((0.09 + 0.2 * tropic + 0.22 * temperate - 0.12 * dryBelt) * jit(1) * (1 - 0.7 * cold) + 0.04 * cool),
    storm: air * clamp((0.03 + 0.14 * tropic + 0.05 * temperate) * jit(2) * (1 - 0.6 * cold) + 0.03 * cool),
    fog: air * clamp((0.04 + 0.16 * temperate + 0.05 * tropic) * jit(3)),
    dust: air * clamp((0.01 + 0.2 * dryBelt) * jit(4)) * (1 - 0.5 * cold),
    snow: air * clamp((0.04 + 0.28 * polar + 0.3 * cold * temperate) * jit(5)) * cold,
  };
  return {
    seed, lat, temp, p, mist: air * clamp(0.1 + 0.3 * temperate + 0.15 * tropic) * jit(6), cloudy: air * clamp(0.12 + 0.12 * temperate + 0.2 * cool + 0.1 * tropic) * jit(7),
    windy: air * clamp((0.2 + 0.25 * cool + 0.15 * temperate) * jit(8)), heat: clamp((temp - 14) / 22) * (0.5 + 0.5 * (1 - tropic * 0.2)), dry: dryBelt, air,
  };
}

/** The front of a slot (or null): { kind, a (start s inside the slot), len, k (strength 0..1) }. Cached on the climate. */
export function frontOf(cl, slot) {
  const cache = (cl._fr ||= new Map());
  let f = cache.get(slot);
  if (f !== undefined) return f;
  const s = cl.seed, p = cl.p, tot = p.rain + p.storm + p.fog + p.dust + p.snow, pAny = Math.min(0.85, tot * 1.25);
  f = null;
  if (tot > 1e-4 && H(s, slot, 1) < pAny) {
    let u = H(s, slot, 2) * tot, kind = 'rain';
    for (const k of ['rain', 'storm', 'fog', 'dust', 'snow']) { if (u < p[k]) { kind = k; break; } u -= p[k]; }
    const len = SLOT * (0.3 + 0.35 * H(s, slot, 3)), a = (SLOT - len) * H(s, slot, 4);
    f = { kind, a, len, k: 0.45 + 0.55 * H(s, slot, 5) ** 0.8 };
  }
  cache.set(slot, f);
  if (cache.size > 64) cache.delete(cache.keys().next().value);
  return f;
}
/** The strength (0..1) of the front in force at clock t (s) as { kind, k } or null: its envelope, a smoothstep up and down. */
export function frontAt(cl, t) {
  const slot = Math.floor(t / SLOT), f = frontOf(cl, slot); if (!f) return null;
  const x = t - slot * SLOT - f.a; if (x <= 0 || x >= f.len) return null;
  const r = Math.max(RAMP_MIN, f.len * 0.25), env = Math.min(smooth(x / r), smooth((f.len - x) / r));
  return env > 0 ? { kind: f.kind, k: f.k * env } : null;
}
const rainAt = (cl, t) => { const f = frontAt(cl, t); return f ? (f.kind === 'rain' ? f.k * 0.8 : f.kind === 'storm' ? clamp(1.3 * f.k) : 0) : 0; };

/**
 * The sky over the city at clock t as the clouds' ten genera (src/flight/weather.js: the same rule the world's layered volume reads, so a city's rain and the cloud over it agree): { s (the system's
 * intensity), mix (each genus's cover 0..1), rain (nimbostratus and cumulonimbus rain) }. The city's front is the system passing over: a rain front is nimbostratus, a storm cumulonimbus under its anvil,
 * a fog front a stratus deck, no front fair-weather cumulus and a little cirrus.
 */
export function skyAt(cl, t) { return skyOfFront(frontAt(cl, t), clamp(0.35 + 0.5 * cl.p.rain + 0.4 * cl.p.fog)); }

/** The conditions at clock t (s) and local hour (0..24): the struct every system reads. All 0..1 but hour. */
export function conditionsAt(cl, t, hour = 12) {
  const f = frontAt(cl, t), k = f ? f.k : 0, kind = f ? f.kind : '';
  const slow = 0.5 + 0.5 * Math.sin(t / 5400 + (cl.seed % 628) / 100), g = Math.sin(t / 37 + cl.seed) * Math.sin(t / 91 + 2 * cl.seed); // (the day's mood, and the gusts)
  const dawn = Math.exp(-0.5 * (mod(hour - 5.6 + 12, 24) - 12) ** 2 / 2.2 ** 2); // (the morning mist peaks near 5.6 h)
  const rain = kind === 'rain' ? k * 0.8 : kind === 'storm' ? clamp(1.3 * k) : 0, storm = kind === 'storm' ? k : 0;
  const snow = kind === 'snow' ? k : 0;
  let fog = clamp((kind === 'fog' ? clamp(1.1 * k) : 0) + cl.mist * dawn * (0.5 + 0.5 * slow) * (1 - Math.max(rain, 0.5 * snow)) + 0.25 * rain + 0.2 * snow);
  const dust = kind === 'dust' ? k : 0;
  const windFront = kind === 'storm' ? clamp(1.2 * k) : kind === 'dust' ? clamp(1.1 * k) : kind === 'rain' ? 0.45 * k : kind === 'snow' ? 0.35 * k : 0;
  const wind = clamp(cl.windy * (0.35 + 0.5 * slow) + windFront * 0.8 + 0.12 * g * (0.4 + windFront)) * cl.air;
  const overcast = clamp(cl.cloudy * (0.4 + 0.9 * slow) + (kind === 'fog' ? 0.35 * k : 0) + 0.85 * Math.max(rain, snow) + 0.5 * dust + 0.15 * storm);
  const heat = clamp(cl.heat * Math.exp(-0.5 * ((mod(hour - 14 + 12, 24) - 12) / 3.5) ** 2) * (1 - 0.8 * rain) * (1 - 0.4 * overcast));
  fog = clamp(fog);
  // (the streets stay wet after the rain: a shorter and a longer memory of it, then the dew of a fog)
  const wet = clamp(Math.max(rain, 0.85 * rainAt(cl, t - 420), 0.6 * rainAt(cl, t - 1200), 0.35 * rainAt(cl, t - 2400), 0.3 * fog)) * (snow > 0.2 ? 0.3 : 1);
  return { rain, fog, wind, snow, dust, heat, storm, hour, overcast, cloud: clamp(Math.max(overcast, fog * 0.85, 0.2 * cl.cloudy)), wet, gust: 0.5 + 0.5 * g };
}

/** Named conditions for a debug override (shots, tests, ?weather=): any field a preset leaves out is the climate's own. */
export const PRESETS = {
  clear: { rain: 0, fog: 0, wind: 0.12, snow: 0, dust: 0, storm: 0, overcast: 0, cloud: 0, wet: 0 },
  rain: { rain: 0.8, fog: 0.3, wind: 0.35, snow: 0, dust: 0, storm: 0, overcast: 0.85, cloud: 0.9, wet: 0.9 },
  storm: { rain: 1, fog: 0.4, wind: 0.9, snow: 0, dust: 0, storm: 0.9, overcast: 1, cloud: 1, wet: 1 },
  fog: { rain: 0, fog: 0.9, wind: 0.05, snow: 0, dust: 0, storm: 0, overcast: 0.5, cloud: 0.9, wet: 0.4 },
  overcast: { rain: 0, fog: 0.1, wind: 0.2, snow: 0, dust: 0, storm: 0, overcast: 0.9, cloud: 0.8, wet: 0.1 },
  dust: { rain: 0, fog: 0, wind: 0.8, snow: 0, dust: 0.85, storm: 0, overcast: 0.5, cloud: 0.4, wet: 0 },
  snow: { rain: 0, fog: 0.4, wind: 0.3, snow: 0.8, dust: 0, storm: 0, overcast: 0.85, cloud: 0.9, wet: 0.3 },
};
let override = null;
/** The debug override: a preset's name, an object of fields, or null (the climate's own). Module-wide, for the shot tools and the tests; the game never sets it. */
export function setConditionsOverride(o) { override = o == null ? null : typeof o === 'string' ? (PRESETS[o] || null) : { ...o }; }
export const getConditionsOverride = () => override;
/** conditionsAt with the override laid over it. */
export function conditionsNow(cl, t, hour) {
  const c = conditionsAt(cl, t, hour), o = override ? { ...c, ...override, hour, gust: c.gust } : c;
  o.seed = cl.seed; o.flash = flashAt(cl.seed, t, o.storm); // (the lightning of a storm: the same bolts the sound's thunder is made from)
  return o;
}

// ───────── lightning ─────────
const BOLT = 9; // s: a slot of the bolts' clock
/** The bolts of a storm landing in [t0, t1) of the clock: [{ at, dist (m, 700..5500), k (how bright) }], a pure function of the seed, the clock and the storm's strength now. A slot holds at most one. */
export function boltsBetween(seed, t0, t1, storm) {
  const out = []; if (storm < 0.15) return out;
  for (let n = Math.floor(t0 / BOLT); n <= Math.floor(t1 / BOLT); n++) {
    if (H(seed, n, 61) >= 0.6 * storm) continue;
    const at = (n + 0.1 + 0.8 * H(seed, n, 62)) * BOLT; if (at < t0 || at >= t1) continue;
    out.push({ at, dist: 700 + 4800 * H(seed, n, 63) ** 1.3, k: 0.5 + 0.5 * H(seed, n, 64) });
  }
  return out;
}
/** The flash of lightning at clock t (0..1): a double flicker of a bolt that struck in the last half second. */
export function flashAt(seed, t, storm) {
  let f = 0;
  for (const b of boltsBetween(seed, t - 0.6, t + 0.001, storm)) { const x = t - b.at; f = Math.max(f, b.k / (1 + b.dist / 2500) * (Math.exp(-((x / 0.05) ** 2)) + 0.6 * Math.exp(-(((x - 0.18) / 0.06) ** 2)))); }
  return clamp(f);
}
/** The sound's side of the same bolts: the thunder that reaches the ear in [t0, t1): [{ at (the arrival), dist, k }], the bolt's time plus the sound's travel (343 m/s). */
export function thunderBetween(seed, t0, t1, storm) {
  return boltsBetween(seed, t0 - 18, t1, storm).map((b) => ({ ...b, at: b.at + b.dist / 343 })).filter((b) => b.at >= t0 && b.at < t1);
}

/**
 * What the shading needs from the conditions: the fog's density a meter (and its color from the star's height, the palette's glow), the daylight's gray-and-dim (overcast), the cloud's base (m) that swallows
 * the towers' tops, the rain's share of the streets' wet. Pure.
 */
export function lookOf(c, sunEl = 1, glow = [1, 0.7, 0.4]) {
  const day = smooth((sunEl + 0.06) / 0.28), night = 1 - day;
  const dens = 0.00004 + 0.0105 * c.fog ** 1.4 + 0.0009 * c.rain + 0.0004 * c.storm + 0.004 * c.dust + 0.0016 * c.snow + 0.00025 * c.overcast;
  const base = c.fog > 0.25 || c.storm > 0.3 || c.rain > 0.3 ? 420 - 330 * Math.max(c.fog, c.storm * 0.9, c.rain * 0.6) : 9999;
  const cloudy = clamp(Math.max(c.fog * 0.95, c.storm, c.rain * 0.55, c.snow * 0.6, c.dust * 0.5));
  const gray = 0.18 + 0.2 * c.overcast;
  const dayC = [0.58 + 0.12 * (1 - c.overcast) + 0.12 * c.dust, 0.62 + 0.06 * (1 - c.overcast), 0.68 - 0.16 * c.dust], nightC = [0.03 + glow[0] * 0.035, 0.034 + glow[1] * 0.02, 0.055 + glow[2] * 0.02];
  const col = dayC.map((d, i) => d * day * (1 - 0.3 * c.overcast) + nightC[i] * night);
  return { dens, base, cloudy, dim: 1 - 0.38 * c.overcast - 0.22 * c.storm - 0.2 * c.fog, gray, col, wet: c.wet ?? c.rain, wind: c.wind, rain: c.rain };
}

/** How many people stay out of the rain, 0..1 (the rest are under awnings, at stops and in doorways, or carry an umbrella). */
export const shelterOf = (c) => clamp(Math.max(c.rain, 0.7 * c.snow, 0.6 * c.dust) * 1.15);
/** The traffic's slowing: { speed (the free speed's share), gap (the headway's multiple), density (the share of cars on the street) }. */
export function trafficOf(c) {
  const s = clamp(0.55 * c.rain + 0.35 * c.fog + 0.3 * c.storm + 0.4 * c.snow + 0.2 * c.dust);
  return { speed: 1 - 0.38 * s, gap: 1 + 0.9 * s, density: 1 - 0.3 * clamp(c.rain * 0.6 + c.storm * 0.4 + c.snow * 0.5) };
}
/** The sky traffic in weather: its altitude drop (m), its speed share, and the farthest it shows (m). */
export function skyTrafficOf(c) {
  const s = clamp(0.5 * c.fog + 0.4 * c.rain + 0.5 * c.storm + 0.3 * c.snow);
  return { drop: 55 * clamp(c.fog * 1.1 + 0.5 * c.storm + 0.3 * c.rain), speed: 1 - 0.4 * s, reach: 6500 * (1 - 0.7 * clamp(c.fog)) };
}

// ───────── the people in the rain ─────────
/** The share of the people of a kind who stay out in this rain (0..1): the cooks and the crews stay; awnings, doorways and the stops' shelters keep the rest; benches, the lawn and the park's ring empty. */
export function outdoorShare(role, rain) {
  const r = clamp(rain);
  switch (role) {
    case 'vendor': case 'crew': case 'deliver': case 'wait': return 1 - 0.05 * r;
    case 'eat': case 'queue': return 1 - 0.4 * r;
    case 'smoke': case 'chat': case 'window': return 1 - 0.45 * r;
    case 'club': return 1 - 0.25 * r;
    case 'buy': case 'drop': case 'alight': return 1 - 0.55 * r;
    case 'sit': return 1 - 1.1 * r;
    case 'lawn': case 'jog': return 1 - 1.5 * r;
    case 'dog': return 1 - 1.2 * r;
    default: return 1 - 0.8 * r; // (the walkers on their errands)
  }
}
/** Whether a person of a kind who is out in the rain carries an umbrella (u: their own hash 0..1): the ones out in the open, the walkers most; not those under an awning or a crew at work. */
export function umbrellaIn(role, moving, rain, u) {
  if (rain < 0.12 || role === 'vendor' || role === 'crew' || role === 'deliver' || role === 'jog' || role === 'dog' || role === 'wait') return false;
  const open = moving || role === 'sit' || role === 'lawn' || role === 'buy';
  return u < clamp((open ? 0.85 : 0.3) * Math.min(1, rain * 1.8));
}
/** A deterministic 0..1 for a person (their id) and a stream, for the choices above. */
export const personRoll = (id, k = 0) => H(id | 0, k, 0x77, 3);
