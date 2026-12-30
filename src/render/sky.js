// The sky as seen from the current system: the galaxy's real neighboring
// stars (so constellations hold their shape and slowly shift as the ship
// travels), the nebulae near enough to see, and the direction of the
// galactic core for the band. Computed once per system and cached.
//
// Directions are in the galaxy frame: azimuth in the x-y plane, elevation
// toward +z (the galactic plane is z = 0). The in-system frame shares those
// axes, so a body's bearing and a star's azimuth line up on screen. A system
// with a frame of its own (sys.frame: a 3x3 matrix taking the galaxy's
// directions into the system's, as Sol's ecliptic) has every direction in its
// sky turned by it.
//
// In the Milky Way (src/space/milkyway.js) the sky is the galaxy's own: the
// band from the galaxy's light as seen from here (render/skyband.js), the core
// in its true direction, and the catalog's real stars by their real brightness
// from wherever you are, at any distance, so from Sol the bright stars are
// where they are in Earth's sky.
import { nebulaeNear, starVariant } from '../space/galaxy.js';
import { MW, CATALOG, densityAt, starsInCube, galaxyModel } from '../space/milkyway.js';
import { bandMap, bandMapJob, bandPointsJob, bandLight, applyFrame } from './skyband.js';
import { hex, hash, strHash } from './gfx.js';

const STAR_RANGE_LY = 90;
/** A sky job's slice (ms): it yields once it has worked this long (skyJob). */
export const SKY_SLICE_MS = 0.4;
const clockMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const NEBULA_RANGE_LY = 1600;
const MAG_LIMIT = 6.2;
const cache = new Map();

const dirTo = (from, to, F = null) => {
  let d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const r = Math.hypot(d[0], d[1], d[2]) || 1;
  if (F) d = applyFrame(F, d);
  return { az: Math.atan2(d[1], d[0]), el: Math.asin(Math.max(-1, Math.min(1, d[2] / r))), r };
};

/** Typical luminosity (L_sun) for a class or variant: the middle of its range on a log scale. */
function typicalLum(def) {
  if (!def || !def.lum) return 0;
  const [a, b] = def.lum;
  return a > 0 ? Math.sqrt(a * b) : b / 2;
}

export function skyFor(seed, sys, space) {
  const g = skyJob(seed, sys, space);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}
/**
 * skyFor as a job: a generator that yields every fraction of a millisecond and returns the sky (cached, as skyFor's), the
 * same sky skyFor gives. Continuum's jump builds the destination's sky with it a slice a frame (src/flight/continuum.js):
 * made whole, a new system's sky is a 50-90 ms stall.
 */
export function* skyJob(seed, sys, space) {
  const key = `${galaxyModel()}|${seed}|${sys.id}`; // (the map's version: the band and the far stars are its)
  const hit = cache.get(key);
  if (hit) return hit;
  const sky = yield* milkyWaySky(seed, sys, space);
  return cache.get(key) || keep(key, sky); // (one made whole by a skyFor call while this job waited between slices is kept)
}
/**
 * A system's sky with nothing in it: no stars, nebulae, figures, band points or faint field, but the band there (so the sky is drawn as the
 * Milky Way's, unmirrored) and the core's direction. What menustages.js blackSky(skyFor(...)) gives, field for field, without making the sky
 * first (the band's map is left out: only the sky's own job reads it): the loading screen's station on black, at no cost (it was ~0.3 s of the launch).
 */
export function blankSky(sys) {
  const core = dirTo(sys.pos, MW.core, sys.frame || null);
  return { stars: [], nebulae: [], coreAz: core.az, coreEl: core.el, asterisms: [], band: { map: null, points: [], field: 0 } };
}
/**
 * skyFor, made while the game is idle: the sky at once if it is made (cached), else a stand-in that is the sky to anything that reads it (a Proxy: every read,
 * write and key goes to the sky) and makes it (skyJob, the same sky) a few ms at a time in the browser's idle time; read before it is done, the rest is made
 * there and then, so nothing ever sees a part-made sky. The flight's session takes its sky so (pilot.js start and restore): nothing draws the flight while the
 * loading screen and the main menu are up, so the 0.1 to 0.5 s the sky costs is no longer on the launch's way to the first picture. Where there is no idle
 * callback (Node: the tests and tools), skyFor.
 */
export function skyLater(seed, sys, space) {
  const hit = cache.get(`${galaxyModel()}|${seed}|${sys.id}`);
  if (hit || typeof requestIdleCallback !== 'function') return hit || skyFor(seed, sys, space);
  const job = skyJob(seed, sys, space);
  let sky = null;
  const now = () => { while (!sky) { const r = job.next(); if (r.done) sky = r.value; } return sky; };
  const slice = (dl) => {
    if (sky) return;
    const t0 = performance.now();
    const ms = dl.didTimeout ? 6 : Math.max(2, Math.min(10, dl.timeRemaining())); // (a main thread with no idle time still gets a slice every ~0.1 s)
    while (performance.now() - t0 < ms) { const r = job.next(); if (r.done) { sky = r.value; return; } }
    requestIdleCallback(slice, { timeout: 100 });
  };
  requestIdleCallback(slice, { timeout: 100 });
  return new Proxy({}, {
    get: (_, k) => now()[k], set: (_, k, v) => { now()[k] = v; return true; }, has: (_, k) => k in now(), deleteProperty: (_, k) => delete now()[k],
    ownKeys: () => Reflect.ownKeys(now()), getOwnPropertyDescriptor: (_, k) => { const d = Reflect.getOwnPropertyDescriptor(now(), k); if (d) d.configurable = true; return d; },
    defineProperty: (_, k, d) => Reflect.defineProperty(now(), k, d),
  });
}
/** Whether a system's sky is made (cached): skyFor costs nothing then. */
export const skyReady = (seed, sys) => cache.has(`${seed}|${sys.id}`);
function keep(key, sky) {
  if (cache.size > 24) cache.delete(cache.keys().next().value);
  cache.set(key, sky);
  return sky;
}

const PC10 = 32.6156; // ly in 10 parsecs, where a star's absolute magnitude is its brightness
const MAXLUM = new WeakMap();
const SOL_LIGHT = new Map(); // the band's light seen from Sol (a map's version each), what every Milky Way sky's faint field is measured against
/** The most luminous a star of each class can be (its own or any of its variants', at the 1.5 the hash can give). */
function classMaxLum(space) {
  let m = MAXLUM.get(space);
  if (m) return m;
  m = {};
  for (const [cls, def] of Object.entries(space.starClasses)) m[cls] = typicalLum(def) * 1.5;
  for (const [key, v] of Object.entries(space.variants || {})) if (key[0] !== '_' && v.from && v.lum) m[v.from] = Math.max(m[v.from] || 0, typicalLum(v) * 1.5);
  MAXLUM.set(space, m);
  return m;
}
const solLight = () => { const m = galaxyModel(); if (!SOL_LIGHT.has(m)) SOL_LIGHT.set(m, bandLight(bandMap([0, 0, 0]))); return SOL_LIGHT.get(m); };
const SOL_BRIGHT = 2; // Earth's sky has only a few dozen stars brighter than this, the brightest of them the catalog's

/**
 * The sky from a Milky Way system: the generated stars near enough to matter, the catalog's real stars at any distance
 * by their real brightness, the nebulae, the core's true direction and the band of the galaxy's light, all turned into
 * the system's frame if it has one.
 */
/**
 * A generated star's light as every sky shows it (L_sun): its class's or variant's typical, a hash's share either way,
 * capped near Sol (solCap); and its color and variant. The same numbers the sky and Continuum's jump field use.
 */
export function starLight(seed, c, space) {
  const def = space.starClasses[c.cls];
  const v = starVariant(seed, c.id, c.cls, space);
  const vd = v && space.variants[v];
  const lum = Math.min(typicalLum(vd && vd.lum ? vd : def) * (0.5 + hash(strHash(c.id), 7)), solCap(c));
  return { lum, M: lum > 0 ? 4.83 - 2.5 * Math.log10(lum) : Infinity, c: hex((vd && vd.color) || def.color), v };
}
/** The absolute magnitude a system's own star has in every other sky: a catalog star's real one, a generated star's from starLight. */
export function absMagOf(seed, sys, space) {
  const real = sys.id.startsWith('real:') && CATALOG.find((s) => `real:${s.key}` === sys.id);
  if (real) return { M: real.absMag ?? Infinity, c: hex(space.starClasses[real.cls].color) };
  const L = starLight(seed, { id: sys.id, cls: sys.star.cls, pos: sys.pos }, space);
  return { M: L.M, c: L.c };
}

function* milkyWaySky(seed, sys, space) {
  const F = sys.frame || null, stars = [];
  // (fewer ly round in the crowded inner galaxy, so the count stays about what it is round Sol; out past that to the
  // full range, only the stars of a class that could be seen from here: a supergiant or a Wolf-Rayet 80 ly off stays
  // in the sky, so nothing that bright pops in a jump nearer)
  const range = Math.max(40, Math.min(STAR_RANGE_LY, STAR_RANGE_LY / Math.cbrt(Math.max(1e-6, densityAt(sys.pos, true).density))));
  const maxLum = classMaxLum(space);
  yield;
  // (galaxy.js neighbors(seed, sys.pos, STAR_RANGE_LY), a cube at a time with a pause every 16, then in its order)
  // (the stars kept by reference with their distances beside them, and sorted as indices: the same order, ties by when found, with
  // nothing copied, so the job makes little garbage)
  const near = [], dist = [];
  let t0 = clockMs();
  { const C = MW.cubeLy, rc = Math.ceil(STAR_RANGE_LY / C), c0 = sys.pos.map((v) => Math.floor(v / C)), P = sys.pos;
    for (let x = c0[0] - rc; x <= c0[0] + rc; x++) for (let y = c0[1] - rc; y <= c0[1] + rc; y++) for (let z = c0[2] - rc; z <= c0[2] + rc; z++) {
      for (const s of starsInCube(seed, x, y, z, space)) { const d = Math.hypot(s.pos[0] - P[0], s.pos[1] - P[1], s.pos[2] - P[2]); if (d <= STAR_RANGE_LY && d > 1e-6) { near.push(s); dist.push(d); } }
      if (clockMs() - t0 > SKY_SLICE_MS) { yield; t0 = clockMs(); }
    } }
  yield;
  const order = new Uint32Array(near.length).map((_, i) => i).sort((a, b) => dist[a] - dist[b] || a - b);
  yield; t0 = clockMs();
  for (const i of order) {
    if (clockMs() - t0 > SKY_SLICE_MS) { yield; t0 = clockMs(); }
    const s0 = near[i];
    if (s0.real) continue; // (the catalog's, below, by their real brightness)
    const c = { id: s0.id, cls: s0.cls, pos: s0.pos, dist: dist[i] };
    if (c.dist > range && 4.83 - 2.5 * Math.log10(Math.max(1e-30, maxLum[c.cls] || 0)) + 5 * Math.log10(c.dist / PC10) > MAG_LIMIT) continue;
    const L = starLight(seed, c, space), lum = L.lum;
    if (!(lum > 0)) continue;
    const m = 4.83 - 2.5 * Math.log10(lum) + 5 * Math.log10(Math.max(c.dist, 0.3) / PC10);
    if (m > MAG_LIMIT) continue;
    const { az, el } = dirTo(sys.pos, c.pos, F);
    stars.push({ az, el, m, c: L.c, id: c.id, pulsar: L.v === 'PSR', p: c.pos, M: L.M }); // (p, M: where it is (ly) and its absolute magnitude, for Continuum's jump field)
  }
  yield;
  for (const s of CATALOG) {
    const r = Math.hypot(s.pos[0] - sys.pos[0], s.pos[1] - sys.pos[1], s.pos[2] - sys.pos[2]);
    if (s.absMag == null || r < 1e-6) continue; // (Sagittarius A*, dark; the system's own star)
    const m = s.absMag + 5 * Math.log10(Math.max(r, 0.01) / PC10);
    if (m > MAG_LIMIT) continue;
    const { az, el } = dirTo(sys.pos, s.pos, F);
    stars.push({ az, el, m, c: hex(space.starClasses[s.cls].color), id: `real:${s.key}`, name: s.name, pulsar: false, p: s.pos, M: s.absMag });
  }
  stars.sort((a, b) => b.m - a.m); // faint first, bright on top
  yield;
  const nebulae = [];
  for (const n of nebulaeNear(seed, sys.pos, NEBULA_RANGE_LY, space)) {
    const { az, el, r } = dirTo(sys.pos, n.pos, F);
    const inside = r < n.radius;
    if (!inside && n.radius / r < (n.kind === 'planetary' ? 0.002 : 0.015)) continue;
    const ang = inside ? Math.PI : Math.asin(Math.min(1, n.radius / r));
    const bright = inside ? 1 : Math.min(1, 0.25 + (2.5 * n.radius) / Math.max(r, 1));
    nebulae.push({ id: n.id, kind: n.kind, az, el, ang, inside, depth: inside ? 1 - r / n.radius : 0, bright, color: n.color, shape: n.shape, dist: r });
  }
  nebulae.sort((a, b) => b.dist - a.dist);
  yield;
  const asterisms = findAsterisms(stars);
  yield;
  const core = dirTo(sys.pos, MW.core, F);
  const map = yield* bandMapJob(sys.pos);
  yield;
  // (the faint field of distant stars follows the galaxy's light too, against Sol's: sparse out on the rim, thick in
  // the bulge)
  const field = Math.max(0.12, Math.min(1.6, bandLight(map) / solLight())); // (Sol's light worked out once, whatever the map cache has let go)
  const points = yield* bandPointsJob(map, F);
  return { stars, nebulae, coreAz: core.az, coreEl: core.el, asterisms, band: { map, points, field } };
}

/**
 * The brightest a generated star may be: the sky seen from Earth is known, with only a few dozen stars in it brighter
 * than 2nd magnitude, the brightest of them the catalog's real ones; so a made-up star near Sol is never brighter than
 * that from Sol (each a different few tenths fainter, so they don't all line up at one brightness). It's a luminosity,
 * so the star looks the same from everywhere else, and it holds back only stars near Sol, the more luminous kinds the
 * farther out (an O star's to a few thousand ly).
 */
function solCap(c) {
  const m = SOL_BRIGHT + 1.5 * hash(strHash(c.id), 13);
  const M = m - 5 * Math.log10(Math.max(1, Math.hypot(c.pos[0], c.pos[1], c.pos[2])) / PC10);
  return 10 ** ((4.83 - M) / 2.5);
}

const FIGURES = ['the Lantern', 'the Heron', 'the Anvil', 'the Kettle', 'the Two Sisters', 'the Plough Horse', 'the Harp', 'the Long Road', 'the Key',
  'the Lamplighter', 'the Fisher', 'the Little Gate', 'the Comb', 'the Sleeper', 'the Kite', 'the Bell', 'the Spindle', 'the Crow', 'the Wheel', 'the Sail'];
const sep = (a, b) => Math.acos(Math.max(-1, Math.min(1, Math.sin(a.el) * Math.sin(b.el) + Math.cos(a.el) * Math.cos(b.el) * Math.cos(a.az - b.az))));

/**
 * Constellations: a few bright stars are anchors (chosen by their own id, so
 * the same figure turns up from system to system and drifts slowly as the
 * ship travels); each anchor strings together its nearest bright neighbors
 * on the sky into a short figure.
 */
function findAsterisms(stars) {
  const bright = stars.filter((s) => s.m < 4.6);
  const used = new Set();
  const out = [];
  const anchors = bright.filter((s) => s.m < 3.0 && hash(strHash(s.id), 11) < 0.3).sort((a, b) => a.m - b.m).slice(0, 8);
  for (const a of anchors) {
    if (used.has(a.id)) continue;
    const path = [a];
    used.add(a.id);
    let cur = a;
    for (let k = 0; k < 5; k++) {
      let best = null, bd = 0.32;
      for (const s of bright) { if (used.has(s.id)) continue; const d = sep(cur, s); if (d < bd) { bd = d; best = s; } }
      if (!best) break;
      path.push(best); used.add(best.id); cur = best;
    }
    if (path.length < 3) continue;
    let n = strHash(a.id) % FIGURES.length;
    while (out.some((o) => o.name === FIGURES[n])) n = (n + 1) % FIGURES.length; // one name per figure in a sky
    out.push({ name: FIGURES[n], stars: path.map((s) => ({ az: s.az, el: s.el })) });
  }
  return out;
}
