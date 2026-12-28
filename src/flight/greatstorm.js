// A gas giant's great storm: one giant cyclone a world, made from the world's seed (Mavis 1102 and every generated giant; the
// real giants keep their own storms only). Not an oval like Jupiter's red spot: a round, low-pressure vortex turning the
// way its hemisphere's cyclones turn, with a clear eye you can see down into, a towering eyewall round it where the winds
// are fastest, and two or three spiral rain bands (the cloud decks wound in toward the eye) feeding it from far out.
//
// Pure and deterministic: everything is a function of the weather (atmosphere.js weatherOf, which carries `great`) and of
// mission time mt (only its drift moves it; the bands are a standing pattern, as a real cyclone's are, with the air
// streaming through them). Shared by the air (atmosphere.js: its winds, its storm, its turbulence), the face (giantflow.js
// and its shader: vortexAt's great branch) and the air's settings (haze.js propsAt, through windShear).
//
// Distances in the storm's own widths: dx east (scaled by its aspect), dy north; r = hypot(dx, dy), 1 at its width.
import { hash, strHash } from '../render/gfx.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** How much wider the storm is east to west than north to south (a round cyclone, a little drawn out by the jets). */
export const GREAT_ASPECT = 1.12;
/** Past this many of its widths, nothing of it. */
export const GREAT_REACH = 2.6;

/**
 * A great storm made from a hash h (strHash of the world's seed): avoid { latitude, width } is the weather's own storm, kept
 * clear of; lat0, lat1 (optional) the band of latitude it may sit in (Mavis 1102's: between its two dark southern belts).
 * { latitude, longitude, width (rad), driftRadS, windMS (its eyewall's wind, + anticlockwise seen from above: its sign is
 * its hemisphere's, a cyclone), eye, wall (radii, in its widths), arms (2 or 3), pitch (how tightly the bands wind), seed }.
 */
export function makeGreat(h, avoid = null, lat0 = null, lat1 = null) {
  let lat;
  if (lat0 != null) lat = lat0 + (lat1 - lat0) * hash(h, 51);
  else {
    lat = (0.3 + 0.28 * hash(h, 51)) * (hash(h, 52) < 0.5 ? -1 : 1);
    // (kept clear of the weather's own storm: the other hemisphere if they'd touch)
    if (avoid && Math.abs(lat - avoid.latitude) < 2.2 * (avoid.width + 0.14)) lat = -lat;
  }
  const width = 0.1 + 0.05 * hash(h, 53), eye = 0.1 + 0.04 * hash(h, 54);
  return {
    latitude: lat, longitude: hash(h, 55) * Math.PI * 2, width,
    driftRadS: (hash(h, 56) - 0.5) * 4e-6,
    windMS: Math.sign(lat || 1) * (190 + 70 * hash(h, 57)),
    eye, wall: eye * 1.75, arms: hash(h, 58) < 0.55 ? 2 : 3, pitch: 4.2 + 1.6 * hash(h, 59), seed: h % 9973,
  };
}
/** A great storm from a string (the world's seed and id), for a weather whose look asks for one (`great: 'seed'`). */
export const greatFromKey = (key, avoid, lat0, lat1) => makeGreat(strHash(`${key}:great`), avoid, lat0, lat1);

/** Where the storm's middle is at mission time mt: { lat, lon }. */
export const greatCenter = (G, mt) => ({ lat: G.latitude, lon: wrap(G.longitude + G.driftRadS * mt) });

/**
 * How far into its spiral bands a point is (0..1, 1 on a band's crest), from (dx, dy) in its widths: the bands are
 * cos(arms·θ + sgn·pitch·ln(r)) = 1, trailing outward against the turn as a cyclone's feeder bands do.
 */
export function bandsAt(G, dx, dy, r) {
  if (r < 1e-6) return 0;
  const ph = G.arms * Math.atan2(dy, dx) + Math.sign(G.windMS) * G.pitch * Math.log(r + 0.05);
  return 0.5 + 0.5 * Math.cos(ph);
}

const NONE = Object.freeze({ k: 0, dx: 0, dy: 0, r: 99, core: 0, eye: 0, wall: 0, band: 0, arm: 0, vt: 0, east: 0, north: 0, up: 0, turb: 0 });
/**
 * The great storm at a place (rad) at mission time mt: { core (0..1: how far into it), eye (0..1: in the clear eye), wall
 * (0..1: in the eyewall), band (0..1: on a spiral band's crest, where the bands are), arm (the bands' share, windowed by
 * radius, 0..1), vt (the turning wind, m/s), east, north, up (its wind, m/s, before the cloud deck's envelope), turb (its
 * own turbulence, 0..1), dx, dy, r }. NONE (all 0) with no storm or out of its reach.
 */
export function greatAt(G, lat, lon, mt) {
  if (!G) return NONE;
  const dx = (wrap(lon - G.longitude - G.driftRadS * mt) * Math.cos(lat)) / (G.width * GREAT_ASPECT), dy = (lat - G.latitude) / G.width, r2 = dx * dx + dy * dy;
  if (r2 > GREAT_REACH * GREAT_REACH) return NONE;
  const r = Math.sqrt(r2), rw = G.wall, sgn = Math.sign(G.windMS) || 1;
  const core = Math.exp(-r2 * 0.9);
  const eye = smooth(G.eye * 1.15, G.eye * 0.6, r);
  const x = (r - rw) / (0.38 * rw), wall = Math.exp(-x * x);
  const band = bandsAt(G, dx, dy, r), win = smooth(rw * 0.9, rw * 1.9, r) * smooth(2.3, 1.0, r), arm = band * band * win;
  // (the turning wind: solid-body in the eye, its most at the wall, falling off as r^-0.55 past it and gone by its reach)
  const V = Math.abs(G.windMS), vt = V * (r < rw ? r / rw : Math.pow(rw / r, 0.55)) * smooth(GREAT_REACH, 1.2, r);
  // (and a fifth of it inward past the wall, low down where the bands feed it: the spiral in)
  const inK = 0.2 * smooth(rw, rw * 1.6, r), ir = r > 1e-6 ? 1 / r : 0;
  const east = (-sgn * dy * vt - inK * dx * vt) * ir, north = (sgn * dx * vt - inK * dy * vt) * ir;
  // (rising fast in the wall and the bands, sinking in the eye: what clears it)
  const up = 22 * wall + 6 * arm - 8 * eye;
  const turb = clamp01(0.95 * wall + 0.5 * arm + 0.18 * core * (1 - eye));
  return { k: 1, dx, dy, r, core, eye, wall, band, arm, vt, east, north, up, turb };
}
