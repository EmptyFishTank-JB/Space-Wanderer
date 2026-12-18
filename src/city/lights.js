// City lights: where a settled world is lit at night, as a short list the card turns into light in its shader (gpu-lights-draw.js). Pure and deterministic, importable in Node.
//
// A world's lights are SITES, each a point on the ball (a body-fixed unit direction) with a reach, a power and perhaps a road to the next bigger site:
//   - its ports: a generated city (Port Merrow) is a site with `geom` set (its own windows take over near it); any other settlement is a smaller one, scaled by its people and its economy;
//   - a seeded scatter of metros and towns over the world's inhabited LAND (never sea, ice or, but for the odd oasis, desert; the temperate belts the most), their sizes in a Zipf's order from the
//     world's own population, each linked by a highway to the nearest bigger one over dry ground. A town is only a point and a size until the world wants it as a place: `townPlan` gives the seed to
//     generate it on demand with the city generator, the same way (planCity takes { pop, economy, seed }).
// The same rule lights the windows near and the lights far: `windowShare` is the share of a city's windows that are on for the star's height over the horizon, used by the card's window impostor
// (gpu-city-draw.js) and by the lights here, so a city fades on across the terminator by the local sun as its windows do, and a far city is as lit as it was close.
import { strHash } from '../render/gfx.js';
import { cityRadiusKm } from './gen.js';
import { OCCUPANCY } from './palette.js';

/** The most sites a world's list holds (the card's block is 3 vec4 a site). */
export const MAX_SITES = 160;
/** The haze domes a frame carries. */
export const MAX_HAZE = 4;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const v3 = {
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
};

/** How many of the windows are on for the star's sine of elevation (-1..1) and a district's occupancy at deep night: city/view.js sunLit's rule averaged over its draw (a quarter of the windows are "late" ones). */
export function windowShare(sinEl, occ = 0.55) {
  const dusk = clamp((0.10 - sinEl) / 0.22, 0, 1), late = clamp((0.20 - sinEl) / 0.22, 0, 1);
  return clamp(occ, 0, 1) * (0.75 * dusk + 0.25 * late);
}
/** A city's light at night against its deep-night best, 0..1: the same terminator (the window share over the occupancy). */
export const nightK = (sinEl) => windowShare(sinEl, 1);

/** How strong a place's lights are, 0.1..1: from its people (a log scale) and how rich it is. */
export function powerOf(pop, economy = 0.5) {
  const p = 0.12 + 0.88 * clamp((Math.log10(Math.max(pop, 1000)) - 3) / 4, 0, 1) ** 1.3;
  return clamp(p * (0.7 + 0.3 * clamp(economy, 0, 1)), 0.08, 1);
}
/** How far its lit ground reaches (km): a city's own plan radius, widened to take in its suburbs; a town's by its people. */
export const reachKm = (pop, economy = 0.5) => Math.max(0.35, cityRadiusKm({ pop, economy }) * 1.5);
/** How thick a place's smog dome is, 0..1 (none under a couple of hundred thousand people). */
export const hazeOf = (pop) => clamp((Math.log10(Math.max(pop, 1)) - 5.3) / 1.6, 0, 1);

function rng(seed) {
  let a = strHash(String(seed)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** What kind of ground a body-fixed direction is on, from the world's own map: 'sea', 'ice', 'desert' or 'land'. `ground` is the caller's lookup (world3d.js wetAt and the texture), so this file needs neither. */
export function landKind(ground, n) { return ground(n); }

/** A body's population and wealth, for lighting its night: Tamsin's own (`settled`), Earth's (home), else the sum of its ports'. */
export function worldPeople(body, bases = []) {
  const b = body.b || body, set = b.settled;
  if (set && set.pop) return { pop: set.pop, economy: set.economy ?? 0.5, scatter: true, scatterPop: set.pop * 1.5 }; // (scatterPop: the people the towns hold between them: the port's city is one of several)
  if (b.authored === 'sol' && b.id === 'earth') return { pop: 8.2e9, economy: 0.8, scatter: true, scatterPop: 2.7e8 }; // (home: it's a real world, lit as one; no real cities' data, a seeded scatter)
  let pop = 0;
  for (const s of bases) pop += portPeople(s).pop;
  return { pop, economy: 0.5, scatter: false };
}
/** A port's people: its city's numbers, or a settlement's (a few hundred to a few tens of thousands, seeded, by what kind of place it is). */
export function portPeople(site) {
  if (site.city) return { pop: site.city.pop, economy: site.city.economy ?? 0.5 };
  const r = rng(`${site.id || site.name}:people`), kind = /Camp/.test(site.name || '') ? 0.3 : /Field|Landing/.test(site.name || '') ? 0.6 : 1;
  return { pop: Math.round((700 + 22000 * r() ** 1.6) * kind), economy: 0.3 + 0.4 * r() };
}

/**
 * A world's lights. body: the scene's body (world3d.js: id, R km, basis, ...); bases: the scene's bases on it (each with nb, the body-fixed direction, name/id, city?, ocean?); ground(n) -> 'sea' | 'ice' | 'desert' | 'land'
 * for a body-fixed unit vector; opts.seed. Returns { sites, haze, people, towns } where each site is
 * { dir, reachKm, power, pop, economy, geom (the generated city's own geometry draws near: 1), haze, link (a body-fixed direction of the bigger site it is joined to, or null), linkPower, kind: 'city'|'port'|'metro'|'town'|'rig', name, seed }.
 */
export function lightsOf(body, bases, ground, opts = {}) {
  const sites = [], people = worldPeople(body, bases), R = body.R || 6371, rs = R / 6371, atmo = !!(body.atmosphere ?? (body.b && body.b.atmosphere));
  const seed = opts.seed || `${body.id}:lights`;
  for (const s of bases || []) {
    const P = portPeople(s), air = s.ocean ? 0 : 1;
    sites.push({ dir: v3.norm(s.nb), reachKm: s.city ? reachKm(P.pop, P.economy) : Math.max(0.35, 0.25 + Math.sqrt(P.pop / 1e5)), power: powerOf(P.pop, P.economy) * (s.ocean ? 0.6 : 1), pop: P.pop, economy: P.economy, geom: s.city ? 1 : 0, haze: air && atmo ? hazeOf(P.pop) : 0, elev: (s.h || 0) * 1000, link: null, linkPower: 0, kind: s.city ? 'city' : s.ocean ? 'rig' : 'port', name: s.name, seed: strHash(`${seed}:${s.id || s.name}`) >>> 0 });
  }
  const towns = [];
  if (people.scatter) {
    const rnd = rng(`${seed}:scatter`), N = Math.min(MAX_SITES - sites.length, Math.round(clamp(10 + 20 * Math.log10(Math.max(people.pop, 1e4) / 1e4), 10, 150))), metros = Math.max(2, Math.round(N / 7));
    const place = (center, spread) => { // (a land point: round a centre within spread (rad), else anywhere; temperate belts the most)
      for (let k = 0; k < 80; k++) {
        let n;
        if (center) { const a = rnd() * Math.PI * 2, d = -Math.log(1 - rnd() * 0.98) * spread, t = v3.norm(v3.cross(center, Math.abs(center[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), u = v3.cross(center, t); n = v3.norm(v3.add(center, v3.add(v3.mul(t, Math.sin(d) * Math.cos(a)), v3.mul(u, Math.sin(d) * Math.sin(a))))); }
        else { const z = rnd() * 2 - 1, ph = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z); n = [r * Math.cos(ph), r * Math.sin(ph), z]; }
        const lat = Math.asin(clamp(v3.dot(n, body.basis ? body.basis[2] : [0, 0, 1]), -1, 1)), g = ground(n);
        const w = g === 'land' ? 1 : g === 'desert' ? 0.12 : 0;
        const belt = Math.exp(-(((Math.abs(lat) - 0.75) / 0.5) ** 2)) * 0.85 + 0.15; // (the temperate belts: more people there than at the equator, none at the poles)
        if (w > 0 && Math.abs(lat) < 1.25 && rnd() < w * belt) return n;
      }
      return null;
    };
    const ranks = [];
    for (let m = 0; m < metros; m++) { const n = place(null, 0); if (n) ranks.push({ dir: n, metro: true }); }
    for (let i = ranks.length; i < N; i++) { const par = ranks[Math.floor(rnd() ** 1.5 * Math.min(ranks.length, metros))] || null; if (!par) break; const n = place(par.dir, (300 + 500 * rnd()) * rs / R); if (n) ranks.push({ dir: n, metro: false }); }
    // (sizes in a Zipf's order: the first metro is the biggest; a share of the world's people each, so the world's own population and wealth set the lights)
    let tot = 0; ranks.forEach((r, i) => { r.z = 1 / (i + 1) ** 0.85; tot += r.z; });
    ranks.forEach((r, i) => {
      const pop = Math.max(2500, Math.round((people.scatterPop * r.z) / tot)), econ = clamp(people.economy + (rnd() - 0.5) * 0.2, 0.1, 1), P = powerOf(pop, econ);
      const t = { dir: r.dir, reachKm: reachKm(pop, econ) * (r.metro ? 1 : 0.8), power: P, pop, economy: econ, geom: 0, haze: atmo ? hazeOf(pop) * 0.9 : 0, elev: opts.relief ? opts.relief(r.dir) * 1000 : 0, link: null, linkPower: 0, kind: r.metro ? 'metro' : 'town', name: `town ${i + 1}`, seed: strHash(`${seed}:town:${i}`) >>> 0 };
      towns.push(t); sites.push(t);
    });
  }
  // the highways: each site (the biggest first) joined to the nearest bigger one within reach over dry ground the whole way (six samples along the chord)
  const order = sites.map((s, i) => i).sort((a, b) => sites[b].pop - sites[a].pop), maxKm = 900 * rs;
  for (let k = 1; k < order.length; k++) {
    const s = sites[order[k]];
    if (s.kind === 'rig') continue;
    let best = null;
    for (let j = 0; j < k; j++) {
      const o = sites[order[j]];
      if (o.kind === 'rig') continue;
      const ang = Math.acos(clamp(v3.dot(s.dir, o.dir), -1, 1)), km = ang * R;
      if (km > maxKm || (best && km >= best.km)) continue;
      let dry = true;
      for (let q = 1; q < 7 && dry; q++) { const t = q / 7, m = v3.norm(v3.add(v3.mul(s.dir, 1 - t), v3.mul(o.dir, t))), g = ground(m); if (g === 'sea' || g === 'ice') dry = false; }
      if (dry) best = { o, km };
    }
    if (best) { s.link = best.o.dir; s.linkPower = Math.min(s.power, best.o.power); }
  }
  sites.sort((a, b) => b.power - a.power || a.seed - b.seed);
  if (sites.length > MAX_SITES) sites.length = MAX_SITES;
  return { sites, people, towns: towns.length, haze: sites.filter((s) => s.haze > 0.05).sort((a, b) => b.haze * b.power - a.haze * a.power) };
}

/** A town as a place the city generator could build on demand: the numbers planCity takes, from the site's own seed (the same town every time). */
export const townPlan = (site) => ({ pop: site.pop, economy: site.economy, seed: `town:${site.seed}`, peoples: [] });

/** The lights' block for the card (4 vec4 a site: [dir, reach rad][power, geom, haze, linkPower][link dir, link width rad][the cull cap: the middle of the site and its highway, the cap's half angle (rad)]), into out (a Float32Array of 16 * MAX_SITES). Returns the count. */
export function packSites(L, R, out) {
  out.fill(0);
  const n = Math.min(L.sites.length, MAX_SITES);
  for (let i = 0; i < n; i++) {
    const s = L.sites[i], k = i * 16;
    out[k] = s.dir[0]; out[k + 1] = s.dir[1]; out[k + 2] = s.dir[2]; out[k + 3] = s.reachKm / R;
    out[k + 4] = s.power; out[k + 5] = s.geom; out[k + 6] = s.haze; out[k + 7] = s.linkPower;
    let m = s.dir, cap = 0;
    if (s.link) {
      out[k + 8] = s.link[0]; out[k + 9] = s.link[1]; out[k + 10] = s.link[2]; out[k + 11] = (0.25 + 0.55 * s.linkPower) / R; // (a highway's lit width: a quarter to eight tenths of a km)
      m = v3.norm(v3.add(s.dir, s.link)); cap = Math.acos(clamp(v3.dot(s.dir, s.link), -1, 1)) / 2 + 1e-4;
    }
    out[k + 12] = m[0]; out[k + 13] = m[1]; out[k + 14] = m[2]; out[k + 15] = cap;
  }
  return n;
}
/** The occupancy a district's windows have at deep night (the impostor's share): the mean over a city's districts, weighted as Port Merrow's are. */
export const cityOccupancy = () => 0.45 * OCCUPANCY[3] + 0.25 * OCCUPANCY[1] + 0.2 * OCCUPANCY[0] + 0.1 * OCCUPANCY[2];
export { smooth };
