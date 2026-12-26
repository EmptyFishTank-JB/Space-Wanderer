// Fog in a world's fog canyons (Nyxar: docs/worlds/kelvaris-nyxar-plan.md). The pooled fog (weather.js fogPoolOf) lies over the lowest ground of a 4 km tile round the eye, too coarse to find a
// canyon 3 to 4 km wide; this is its own layer, made from the canyons the terrain itself lists (world-fields.js: kind 'canyon', version 3's ground only): a flat-bottomed sheet of fog inside each
// canyon's footprint, its top fill (m) over the canyon's own floor (a straight line fitted along it, as some floors fall a few hundred meters from end to end), well under the rims. Full from night
// through dawn, thinning to dayShare of itself by day. A world's knob: weather.canyonFog = { fill, density (1/m), dayShare }. The card draws the two canyons nearest the eye (gpu-cloud-layers-glsl.js
// wxCanyon, whose numbers these are); canyonFogAt is its JS twin for the tests. No ground of version 1 or 2 has canyons, so nothing changes there. Card only. Pure.
import { v3, relief } from './world3d.js';
import { dryOf } from './terrain3.js';

/** How many canyons the card draws at once, how far past a canyon's end it is asked for (m), and the fit's samples along and across. */
export const CANYON_FOG = { MAX: 2, REACH: 90_000, PAD: 1100, LEN: 0.66, TAPER: 0.72, ALONG: 13, ACROSS: 11 };

export const canyonFogKnobs = (body) => (body && ((body.weather && body.weather.canyonFog) || (body.b && body.b.weather && body.b.weather.canyonFog))) || null;

const made = new WeakMap(); // body -> { key, list }
/** A world's canyons as the fog needs them: [{ name, c (unit, body-fixed middle), d (across, unit), t (along, unit), half, len (m), h (the walls), floor: null (fitted when near) }]. */
export function canyonsOf(body) {
  if (!canyonFogKnobs(body) || body.terrainVersion !== 3) return [];
  const got = made.get(body);
  if (got) return got;
  const list = dryOf(body).list, R = body.R * 1000, out = [];
  for (const e of list) {
    if (!/^canyon \d+ east$/.test(e.name)) continue;
    const w = list.find((q) => q.name === e.name.replace(' east', ' west'));
    if (!w) continue;
    const c = v3.norm(v3.add(e.n, w.n)), d = v3.norm(v3.sub(e.d, v3.mul(c, v3.dot(e.d, c)))), half = (v3.len(v3.sub(e.n, w.n)) * R) / 2;
    out.push({ name: e.name.replace(' east', ''), c, d, t: v3.cross(c, d), half: half + CANYON_FOG.PAD, floorHalf: half, len: CANYON_FOG.LEN * e.rM, h: e.h, floor: null });
  }
  made.set(body, out);
  return out;
}

/** The floor of a canyon as a line: at y m along it from its middle, a + b * y (m over the sea), a little over most of it. Found once. */
export function floorOf(body, g) {
  if (g.floor) return g.floor;
  const R = body.R * 1000, pts = [];
  for (let i = 0; i < CANYON_FOG.ALONG; i++) {
    const y = ((i / (CANYON_FOG.ALONG - 1)) * 2 - 1) * g.len * 0.85, row = [];
    for (let j = 0; j < CANYON_FOG.ACROSS; j++) {
      const x = ((j / (CANYON_FOG.ACROSS - 1)) * 2 - 1) * g.floorHalf * 0.6;
      row.push(relief(body, v3.norm([0, 1, 2].map((k) => g.c[k] * R + g.d[k] * x + g.t[k] * y))) * 1000);
    }
    row.sort((p, q) => p - q);
    pts.push([y, row[row.length >> 1]]);
  }
  const mean = (k) => pts.reduce((s, p) => s + p[k], 0) / pts.length, my = mean(0), mz = mean(1);
  const b = pts.reduce((s, [y, z]) => s + (y - my) * (z - mz), 0) / pts.reduce((s, [y]) => s + (y - my) ** 2, 0);
  const res = pts.map(([y, z]) => z - (mz + b * (y - my))).sort((p, q) => p - q);
  g.floor = { a: mz - b * my + Math.max(0, res[Math.floor(res.length * 0.75)]), b };
  return g.floor;
}

/** The fog's top (m over the sea) at y m along a canyon. */
export const topOf = (body, g, y) => { const f = floorOf(body, g), K = canyonFogKnobs(body); return f.a + f.b * y + Math.min(K.fill ?? 200, 0.4 * g.h); };

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The share of its full density the fog has with the sun's sine so high (the card's: night and dawn whole, day dayShare). */
export const canyonGain = (sunSin, dayShare = 0.15) => 1 + (dayShare - 1) * smooth(0.12, 0.42, sunSin);
/** The extinction (1/m) at a body-fixed direction n, altM over the sea, with the sun's sine there (the card's, less its wisps). */
export function canyonFogAt(body, n, altM, sunSin) {
  const K = canyonFogKnobs(body), R = body.R * 1000;
  let sig = 0;
  for (const g of canyonsOf(body)) {
    if (v3.dot(n, g.c) <= 0.9) continue;
    const x = v3.dot(n, g.d) * (R + altM), y = v3.dot(n, g.t) * (R + altM);
    if (Math.abs(x) >= g.half || Math.abs(y) >= g.len) continue;
    const mask = (1 - smooth(CANYON_FOG.TAPER * g.half, g.half, Math.abs(x))) * (1 - smooth(CANYON_FOG.TAPER * g.len, g.len, Math.abs(y)));
    const share = Math.min(1, Math.max(0, (topOf(body, g, y) - altM) / 80 + 0.5));
    sig = Math.max(sig, K.density * canyonGain(sunSin, K.dayShare) * mask * share);
  }
  return sig;
}

/**
 * The card's numbers: 7 vec4s for the two canyons nearest the point under the eye. up: that point in the map's frame (the body's basis). (density, dayShare, slope 0, slope 1), then a canyon
 * (middle, its top there), (across, half width), (along, half length); zeros where there is none. Directions in the map's frame.
 */
export function canyonFogSlots(body, up) {
  const out = new Array(28).fill(0), K = canyonFogKnobs(body);
  if (!K) return out;
  const [e1, e2, ax] = body.basis || [[1, 0, 0], [0, 1, 0], [0, 0, 1]], map = (v) => [v3.dot(v, e1), v3.dot(v, e2), v3.dot(v, ax)], R = body.R * 1000;
  const near = canyonsOf(body).map((g) => ({ g, m: v3.len(v3.sub(map(g.c), up)) * R - g.len })).filter((q) => q.m < CANYON_FOG.REACH).sort((p, q) => p.m - q.m).slice(0, CANYON_FOG.MAX);
  near.forEach(({ g }, i) => {
    const f = floorOf(body, g);
    out[2 + i] = f.b;
    out.splice(4 + i * 12, 12, ...map(g.c), topOf(body, g, 0), ...map(g.d), g.half, ...map(g.t), g.len);
  });
  if (near.length) { out[0] = K.density; out[1] = K.dayShare ?? 0.15; }
  return out;
}
