// Transferable, deterministic ocean and rainfall field for the Space Wanderer
// software renderer. Units: radians, mission seconds, meters, and m/s.
// Keep the same body seed and mission clock for orbit, flight, and surface views.

export const clamp01 = (x) => Math.max(0, Math.min(1, x));
const TAU = Math.PI * 2;
const wrapPi = (x) => Math.atan2(Math.sin(x), Math.cos(x));

/**
 * LV-DAMIAN 1020 is the visual target from the Blackwater Squall water-world
 * preview. It has broad, slowly moving swells, simultaneous calm and storm
 * regions, and one distant storm suitable for a clear-weather approach shot.
 * Values are authored parameters, not measurements of a real planet.
 */
export const LV_DAMIAN_1020 = Object.freeze({
  id: 'lv-damian-1020',
  seed: 1020,
  seaLevelM: 0,
  palette: {
    deep: [12, 43, 66],
    mid: [24, 91, 116],
    crest: [138, 177, 180],
    foam: [205, 218, 211],
    storm: [49, 66, 77],
  },
  // Integer longitude frequencies make each field wrap exactly at the seam.
  swells: [
    { lon: 13, lat: 5, speed: 0.00042, phase: 0.4, heightM: 1.4 },
    { lon: 31, lat: -11, speed: 0.00066, phase: 2.1, heightM: 0.8 },
    { lon: 67, lat: 19, speed: 0.00105, phase: 4.3, heightM: 0.32 },
  ],
  weather: {
    baseWindMS: 8,
    baseRain: 0.025,
    storms: [
      // A severe, slowly traveling storm system.
      { lat: -0.16, lon: 1.18, radiusRad: 0.12, driftRadS: 0.0000012, windMS: 34, rain: 0.94, swellM: 58, phase: 0.7 },
      // A smaller active cell keeps storm intensity varied across the planet.
      { lat: 0.37, lon: -2.22, radiusRad: 0.075, driftRadS: -0.0000008, windMS: 21, rain: 0.62, swellM: 36, phase: 3.4 },
      // A storm on the horizon in the calm approach scene.
      { lat: -0.31, lon: -0.48, radiusRad: 0.10, driftRadS: 0.0000005, windMS: 26, rain: 0.82, swellM: 48, phase: 1.8 },
    ],
  },
});

/** Angular distance on a sphere, stable across the longitude seam. */
function angularDistance(latA, lonA, latB, lonB) {
  const dLat = latB - latA, dLon = wrapPi(lonB - lonA);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(latA) * Math.cos(latB) * Math.sin(dLon / 2) ** 2;
  return 2 * Math.asin(Math.sqrt(clamp01(a)));
}

/**
 * Sample the same ocean field from orbit and near the surface.
 * Returns heightM, storm/rain/foam in [0,1], and tangent wind in east/north m/s.
 */
export function sampleOcean(profile, latitude, longitude, missionSeconds) {
  const lat = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, latitude));
  const lon = wrapPi(longitude), t = missionSeconds || 0;
  const weather = profile.weather || {};
  let storm = 0, rain = weather.baseRain || 0;
  let windEast = (weather.baseWindMS || 0) * 0.72;
  let windNorth = (weather.baseWindMS || 0) * 0.34;
  let stormSwell = 0;

  for (const cell of weather.storms || []) {
    const cellLon = wrapPi(cell.lon + (cell.driftRadS || 0) * t);
    const d = angularDistance(lat, lon, cell.lat, cellLon);
    const edge = Math.exp(-((d / Math.max(1e-5, cell.radiusRad)) ** 2) * 1.55);
    const core = edge * edge;
    storm = Math.max(storm, edge);
    rain = Math.max(rain, (cell.rain || 0) * edge);
    // Add the storm's tangent flow, fading smoothly into background wind.
    const eastBearing = Math.sin(wrapPi(cellLon - lon)) * Math.cos(cell.lat);
    const northBearing = cell.lat - lat;
    const bl = Math.hypot(eastBearing, northBearing) || 1;
    windEast += (eastBearing / bl) * (cell.windMS || 0) * core;
    windNorth += (northBearing / bl) * (cell.windMS || 0) * core;
    stormSwell += (cell.swellM || 0) * edge;
  }

  // Broad spherical harmonics: large swells remain readable at orbital scale,
  // and the integer longitude harmonics meet without a seam at +/- pi.
  const polarFade = Math.max(0.18, Math.cos(lat) ** 0.45);
  let heightM = profile.seaLevelM || 0;
  for (const wave of profile.swells || []) {
    const phase = wave.lon * lon + wave.lat * Math.sin(lat) - wave.speed * t + wave.phase;
    heightM += wave.heightM * polarFade * Math.sin(phase);
  }
  const swellPulse = 0.62 + 0.38 * Math.sin(9 * lon + 5 * Math.sin(lat) - t * 0.00017);
  heightM += stormSwell * swellPulse;

  return {
    heightM,
    storm: clamp01(storm),
    rain: clamp01(rain),
    foam: clamp01(storm * 0.68 + Math.min(0.32, Math.abs(heightM) / 90)),
    windEastMS: windEast,
    windNorthMS: windNorth,
  };
}

/** Height above the body's reference radius, in km, for the game ground mesh. */
export function oceanSurfaceKm(profile, latitude, longitude, missionSeconds) {
  return sampleOcean(profile, latitude, longitude, missionSeconds).heightM / 1000;
}

/** Use the same sea classification for visible water and flight contact. */
export function isOpenOcean(body, bodyFixedDirection, wetAt) {
  return body?.type === 'water_world'
    || (body?.type === 'earth_like' && typeof wetAt === 'function' && wetAt(body, bodyFixedDirection));
}

// Small deterministic integer mixer, so camera rain doesn't flicker with FPS.
function seedInt(value) {
  if (Number.isFinite(value)) return value | 0;
  const s = String(value ?? '0');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h | 0;
}
function hash32(a, b, c) {
  let x = (seedInt(a) ^ Math.imul(b + 1, 0x9e3779b1) ^ Math.imul(c + 1, 0x85ebca6b)) | 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b); x ^= x >>> 16;
  return x >>> 0;
}
const unit = (h) => h / 0x100000000;

/** Stable variation for generated worlds; use LV_DAMIAN_1020 unchanged for the authored test planet. */
export function makeOceanProfile(seed, base = LV_DAMIAN_1020) {
  const waves = base.swells.map((wave, i) => ({
    ...wave,
    phase: wave.phase + (unit(hash32(seed, i, 9)) - 0.5) * 0.8,
    heightM: wave.heightM * (0.86 + unit(hash32(seed, i, 17)) * 0.28),
  }));
  const storms = (base.weather.storms || []).map((storm, i) => ({
    ...storm,
    lat: Math.max(-1.35, Math.min(1.35, storm.lat + (unit(hash32(seed, i, 23)) - 0.5) * 0.3)),
    lon: wrapPi(storm.lon + (unit(hash32(seed, i, 31)) - 0.5) * 0.65),
    phase: storm.phase + unit(hash32(seed, i, 41)) * TAU,
  }));
  return {
    ...base,
    id: `${base.id}-${seed}`,
    seed,
    swells: waves,
    weather: { ...base.weather, storms },
  };
}

/**
 * Screen-space rain segments for the current render frame. Rain amount controls
 * visibility; ship speed only changes streak direction/length, so rain does not
 * vanish when the ship starts moving. `velocityPxS` is projected camera motion.
 */
export function rainStreaks({ seed = 1020, timeS = 0, intensity = 0, windPxS = [0, 0], velocityPxS = [0, 0], width = 320, height = 180, maxDrops = 150 } = {}) {
  const amount = clamp01(intensity);
  const count = Math.round(maxDrops * amount);
  if (!count) return [];
  const out = [];
  const relativeX = windPxS[0] - velocityPxS[0];
  const relativeY = Math.max(3, 12 + windPxS[1] - velocityPxS[1]);
  const driftLen = Math.hypot(relativeX, relativeY);
  const dx = driftLen ? relativeX / driftLen : 0;
  const dy = driftLen ? relativeY / driftLen : 1;
  // Stable per-particle anchors plus continuous motion: count depends on rain,
  // not vehicle speed, so the rain never disappears while traveling.
  for (let i = 0; i < count; i++) {
    const x = unit(hash32(seed, 0, i)) * width + relativeX * timeS;
    const y = unit(hash32(seed, 1, i)) * height + relativeY * timeS;
    const length = 2 + Math.min(8, driftLen * 0.12);
    const x0 = ((x % width) + width) % width, y0 = ((y % height) + height) % height;
    // Keep the endpoint next to the start; the rasterizer can clip at the edge.
    out.push({
      x0,
      y0,
      x1: Math.max(0, Math.min(width - 1, x0 + dx * length)),
      y1: Math.max(0, Math.min(height - 1, y0 + dy * length)),
      alpha: 0.18 + 0.5 * amount * unit(hash32(seed, i, 113)),
    });
  }
  return out;
}

/**
 * Low-contrast water-hit marks. Draw as brief expanding rings/dimples, not
 * long white lines; `surfaceY` is the projected horizon/water boundary.
 */
export function rainImpacts({ seed = 1020, timeS = 0, intensity = 0, surfaceY = 120, width = 320, maxImpacts = 72 } = {}) {
  const amount = clamp01(intensity), count = Math.round(maxImpacts * amount);
  if (!count) return [];
  const epoch = Math.floor(timeS * 7), phase = timeS * 7 - epoch;
  const out = [];
  for (let i = 0; i < count; i++) {
    const h = hash32(seed, epoch, i), age = (phase + unit(h)) % 1;
    if (age > 0.72) continue;
    out.push({
      x: unit(hash32(seed, epoch, i + 331)) * width,
      y: surfaceY + unit(hash32(seed, epoch, i + 733)) * 5,
      radius: 0.5 + (age / 0.72) * 2.1,
      alpha: 0.08 + amount * 0.2 * (1 - age / 0.72),
    });
  }
  return out;
}

/** Stable lens drops/streaks. Call at camera resolution; reduce alpha with wipersOn. */
export function cameraDroplets({ seed = 1020, timeS = 0, intensity = 0, width = 320, height = 180, wipersOn = false, maxDrops = 22 } = {}) {
  const amount = clamp01(intensity);
  const count = Math.round(maxDrops * amount);
  if (!count) return [];
  const epoch = Math.floor(timeS * 0.35);
  const phase = timeS * 0.35 - epoch;
  const out = [];
  for (let i = 0; i < count; i++) {
    const h = hash32(seed ^ 0x51ed270b, epoch, i);
    const life = 0.5 + unit(hash32(seed, i, epoch + 29)) * 0.5;
    const age = (phase + unit(h)) % 1;
    if (age > life) continue;
    const x = unit(hash32(seed, epoch, i + 501)) * width;
    const y0 = unit(hash32(seed, epoch, i + 907)) * height * 0.72;
    const y1 = Math.min(height - 1, y0 + age * (4 + unit(h) * 18));
    out.push({ x, y0, y1, r: 1 + unit(hash32(seed, i, epoch + 63)) * 2, alpha: (wipersOn ? 0.06 : 0.12 + 0.56 * amount) * (1 - age / life) });
  }
  return out;
}
