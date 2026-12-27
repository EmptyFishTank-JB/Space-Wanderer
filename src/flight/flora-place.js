// What grows where (docs/flora/README.md, "Biomes"): which species a plant of the scatter is, its variant, size and tint. Pure: no card, no assets (species by name), so Node tests it.
//
// The plants themselves are where they always were: the same cells and seeds (render.js detail() on terrain version 1's latitude grid, scatter.js's cube lattice on 2 and 3), so a save, a
// mark's clearing and the plant list are untouched; only what each one LOOKS like is chosen here, from its own three draws (h1 size, h2 which species, h3 variant and tint) and the climate
// where it stands:
//   - Earth: its map's classes (earthmap.js: tundra, taiga, forest, grass, desert, arid, savanna, jungle, mountain, peaks), a tree line by the temperature at the plant's height, warm
//     coasts with palms and mangroves;
//   - a generated Earth-like world: a climate from the latitude, the world's own temperature (its tempK) and the height (the lapse rate: a tree line on its mountains), and a wetness from
//     its seed's broad noise and the latitude's rain belts; terrain version 3 leaves its deserts bare (scatter.js dryBare) before this is asked;
//   - any other living world: the alien families (lantern, fan tree, spiral, cap) and low ground cover, all in the world's own hue (from its seed);
//   - terrain version 4 (the planet generator's worlds, docs/flora/generated.md): the climate's Whittaker biome (planet-climate.js) chooses the kinds AND the densities: the generated trees
//     (flora-gen.js) and the Blender species, each biome's share of its cells kept, the woody plants in clumps (a noise of ~90 m and ~35 m), so a rainforest is closed, a savanna open
//     with stands of umbrella trees, a tundra low scrub, a desert bare with a succulent here and there. ?floragen=0: version 4 as before (version 3's picks).
import { v3, reliefNoRivers } from './world3d.js';
import { noise3 } from '../render/gfx.js';
import { earthAt, EARTH_CLASSES } from '../render/earthmap.js';
import { isSol } from './geology.js';
import { planetFlags, climateFor } from './terrain3.js';
import { planetOn } from './planet-gen.js';
import { TERRAIN_V4 } from './terrain-version.js';
import { GEN_SPECIES } from './flora-gen.js';

/** The species the tables name (assets/flora/flora.json has them; the card resolves names to its meshes). */
export const SPECIES_IDS = ['spruce', 'pine', 'krummholz', 'oak', 'maple', 'birch', 'kapok', 'acacia', 'mangrove', 'snag', 'coconut', 'fan_palm', 'bush', 'scrub', 'tumbleweed', 'heather', 'fern', 'cushion',
  'saguaro', 'prickly_pear', 'barrel', 'agave', 'yucca', 'grass', 'tussock', 'wildflowers', 'reeds', 'lantern', 'fan_tree', 'spiral', 'cap'];
/** The variants each species has (the generator's: tools/blender/flora/species.py). */
export const VARIANTS = { spruce: 3, pine: 3, krummholz: 2, oak: 3, maple: 3, birch: 3, kapok: 2, acacia: 3, mangrove: 2, snag: 2, coconut: 3, fan_palm: 2, bush: 3, scrub: 3, tumbleweed: 2, heather: 2,
  fern: 3, cushion: 2, saguaro: 3, prickly_pear: 3, barrel: 2, agave: 2, yucca: 3, grass: 3, tussock: 2, wildflowers: 3, reeds: 2, lantern: 2, fan_tree: 2, spiral: 2, cap: 2 };
/** Species that stand to 3.2 km as impostors (the far list), the rest only near (the generated trees: flora-gen.js's kind 'tree', and an alien world's ga_*). */
export const TREES = new Set(['spruce', 'pine', 'oak', 'maple', 'birch', 'kapok', 'acacia', 'mangrove', 'snag', 'coconut', 'fan_palm', 'saguaro', 'lantern', 'fan_tree', 'spiral', 'cap',
  ...Object.keys(GEN_SPECIES).filter((id) => GEN_SPECIES[id].kind === 'tree'), 'ga_0', 'ga_1', 'ga_2']);
/** A generated species' variants (an alien world's three have two each). */
export const variantsOf = (id) => VARIANTS[id] || (GEN_SPECIES[id] ? GEN_SPECIES[id].variants : /^ga_\d$/.test(id) ? 2 : 1);

// a biome's plants: [species, weight]; 'none' leaves the cell bare (a desert's open ground, the ice)
const T = (o) => Object.entries(o);
export const BIOMES = {
  jungle: T({ kapok: 16, coconut: 3, fan_palm: 4, bush: 28, fern: 30, grass: 8, reeds: 2, wildflowers: 3 }),
  forest: T({ oak: 18, maple: 18, birch: 9, spruce: 4, snag: 1, bush: 18, fern: 14, grass: 10, wildflowers: 5 }),
  taiga: T({ spruce: 40, pine: 15, birch: 9, snag: 2, bush: 7, fern: 8, heather: 7, grass: 8, cushion: 2 }),
  tundra: T({ krummholz: 4, heather: 24, cushion: 18, grass: 24, tussock: 16, wildflowers: 7, spruce: 1, none: 6 }),
  grass: T({ grass: 44, tussock: 10, wildflowers: 18, bush: 6, oak: 3, birch: 1, scrub: 3, reeds: 1 }),
  savanna: T({ acacia: 9, grass: 24, tussock: 32, scrub: 10, bush: 5, wildflowers: 4, fan_palm: 1 }),
  arid: T({ scrub: 28, tussock: 18, saguaro: 5, prickly_pear: 8, barrel: 6, agave: 8, yucca: 8, tumbleweed: 6, grass: 4, none: 10 }),
  desert: T({ scrub: 14, saguaro: 3, barrel: 6, agave: 5, tumbleweed: 8, yucca: 3, tussock: 6, none: 55 }),
  alpine: T({ krummholz: 6, heather: 18, cushion: 22, grass: 22, tussock: 14, wildflowers: 6, none: 12 }),
  barren: T({ cushion: 8, grass: 4, tussock: 3, none: 85 }),
  coast: T({ coconut: 20, mangrove: 14, fan_palm: 4, bush: 14, grass: 22, reeds: 6, fern: 8, wildflowers: 3 }),
  alien: T({ lantern: 8, fan_tree: 8, spiral: 6, cap: 10, fern: 22, grass: 22, cushion: 14, heather: 6, none: 4 }),
};
/** A biome's own leaf tint (multiplied into the plants' colors: a savanna's dry, a tundra's olive). */
const BIOME_TINT = { jungle: [0.92, 1.04, 0.92], forest: [1, 1, 1], taiga: [0.92, 0.98, 0.96], tundra: [1.06, 1.0, 0.86], grass: [1.02, 1.03, 0.94], savanna: [1.18, 1.06, 0.8], arid: [1.12, 1.04, 0.86],
  desert: [1.15, 1.03, 0.82], alpine: [1.02, 1.0, 0.9], barren: [1.05, 1.0, 0.9], coast: [0.98, 1.04, 0.96], alien: [1, 1, 1] };

/** What a world grows: null (nothing: not a living world), or { family: 'earth' | 'alien', hue: [r, g, b] (the alien families' color, 0..1), earth (Sol's Earth: its map) }. */
export function floraOf(body) {
  if (!body || !body.b) return null;
  if (body._flora !== undefined && body._flora.seed === body.seed) return body._flora.v;
  const type = body.b.type, life = type === 'earth_like' || !!(body.b.signals && body.b.signals.bio > 0 && body.atmosphere);
  let v = null;
  if (life) {
    if (type === 'earth_like') v = { family: 'earth', earth: isSol(body) && body.b.id === 'earth', hue: [1, 1, 1] };
    else {
      // (a hue from the seed, kept off gray and off Earth's greens (0.2 to 0.45 of the wheel): an alien wood is never Earth's green)
      const h = (0.45 + (((((body.seed || 1) * 0.6180339887) % 1) + 1) % 1) * 0.75) % 1, s = 0.55, l = 0.62, c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h * 6) % 2) - 1)), m = l - c / 2;
      const [r, g, b] = h < 1 / 6 ? [c, x, 0] : h < 2 / 6 ? [x, c, 0] : h < 3 / 6 ? [0, c, x] : h < 4 / 6 ? [0, x, c] : h < 5 / 6 ? [x, 0, c] : [c, 0, x];
      v = { family: 'alien', earth: false, hue: [r + m, g + m, b + m] };
    }
  }
  body._flora = { seed: body.seed, v };
  return v;
}

const D = 180 / Math.PI;
/** The latitude and east longitude (radians) of a body-fixed direction, by the body's map frame. */
function latLonOf(body, d) {
  const [e1, e2, ax] = body.basis || [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  return [Math.asin(Math.max(-1, Math.min(1, v3.dot(d, ax)))), Math.atan2(v3.dot(d, e2), v3.dot(d, e1))];
}
/**
 * The world's land heights (km): the median and the 85th percentile of its relief over land, sampled once. A world's relief is its own (Earth's too: the game's, not the real one), so the
 * tree line is reckoned from where its land usually lies: the lapse rate counts from the median, and the top of its ranges is above the trees.
 */
export function landHeights(body) {
  if (body._floraLand && body._floraLand.seed === body.seed) return body._floraLand;
  warmLand(body, Infinity);
  return body._floraLand;
}
/** landHeights' sampling a slice at a time (ms: this call's budget): true once they are in. Its 600 reads of the relief are some tens of milliseconds, too long for one frame. */
export function warmLand(body, ms) {
  if (body._floraLand && body._floraLand.seed === body.seed) return true;
  let J = body._floraLandJob;
  if (!J || J.seed !== body.seed) J = body._floraLandJob = { seed: body.seed, k: 0, hs: [] };
  const n = 600, t0 = performance.now(), from = J.k;
  for (; J.k < n; J.k++) {
    if (J.k > from && performance.now() - t0 >= ms) return false; // (at least one a call, however small the budget)
    const z = 1 - (2 * (J.k + 0.5)) / n, r = Math.sqrt(1 - z * z), a = J.k * 2.399963229728653, d = [r * Math.cos(a), r * Math.sin(a), z];
    const h = reliefNoRivers(body, d); // (the rivers left out: a read of fresh ground with them makes the river network round it, tens of ms each, 600 places over the whole world, a frame each)
    if (h > 0) J.hs.push(h);
  }
  const hs = J.hs.sort((x, y) => x - y);
  const q = (f) => (hs.length ? hs[Math.min(hs.length - 1, Math.floor(f * hs.length))] : 0);
  body._floraLand = { seed: body.seed, p50: q(0.5), p85: q(0.85) };
  body._floraLandJob = null;
  return true;
}
/**
 * The growing season's temperature (C: what sets the tree line) at a latitude and a height (km over the sea): the world's own temperature (its tempK), 12 C warmer under the equator, 30 C
 * colder at a pole, 4.5 C a km colder above where its land usually lies (a gentler lapse than the air's 6.5: the game's relief stands taller than a real world's).
 */
export function temperatureAt(body, lat, hKm) {
  const Tm = body.b && body.b.tempK ? body.b.tempK - 273.15 : 15;
  const s = Math.sin(lat);
  return Tm + 12 - 30 * s * s - 4.5 * Math.max(0, hKm - landHeights(body).p50);
}
/** How wet a place is, 0..1 (a generated world): its seed's broad noise, the rain under the equator and in the westerlies, the dry belts at about 25 degrees. */
export function wetnessAt(body, d, lat) {
  const n = noise3(d[0] * 2.3 + 11, d[1] * 2.3, d[2] * 2.3, (body.seed || 1) + 4441) * 0.65 + noise3(d[0] * 7, d[1] * 7, d[2] * 7, (body.seed || 1) + 4447) * 0.35;
  const a = Math.abs(lat), belt = Math.exp(-(((a - 0.44) / 0.16) ** 2)), rain = Math.exp(-((a / 0.18) ** 2)) + 0.6 * Math.exp(-(((a - 0.9) / 0.2) ** 2));
  return Math.max(0, Math.min(1, n * 1.1 - 0.05 + 0.3 * rain - 0.35 * belt));
}

/** The biome at a body-fixed unit direction d, hKm over the sea: { name, T } (version 4 with the generated flora: also { v4: the climate's biome (planet-climate.js BIOMES index), table, keepW, clump, keepG }). */
export function biomeAt(body, d, hKm, fl = floraOf(body)) {
  if (!fl) return null;
  const gen = floraGenOn(body), b4 = gen ? biomeV4(body, d, hKm, fl) : null;
  if (b4) return b4;
  if (fl.family === 'alien') return gen ? { name: 'alien', T: 15, table: ALIEN_GEN } : { name: 'alien', T: 15 };
  const [lat, lon] = latLonOf(body, d), Tt = temperatureAt(body, lat, hKm);
  let name;
  if (fl.earth) {
    // (Earth: its map's class says what grows; its mountains and peaks by the latitude and how high the plant stands among them)
    name = EARTH_CLASSES[earthAt(lat * D, lon * D)];
    const L = landHeights(body), high = hKm > L.p85;
    if (name === 'peaks') name = Tt < -4 ? 'barren' : 'alpine';
    else if (name === 'mountain') name = high || Tt < 2 ? 'alpine' : Math.abs(lat) > 0.8 || Tt < 9 ? 'taiga' : 'forest';
    if (name === 'ice' || name === 'seaice') name = 'barren';
    if (/^(deep|ocean|shelf|lake)$/.test(name)) name = 'coast'; // (a plant the map's coarse coastline puts in the sea stands on the shore)
  } else {
    const w = wetnessAt(body, d, lat);
    if (Tt < -14 || Tt > 56) name = 'barren'; // (too cold for anything but cushions and lichen; too hot for anything at all)
    else if (Tt > 42) name = w > 0.75 ? 'savanna' : 'desert';
    else if (Tt < -2) name = 'tundra';
    else if (Tt < 3) name = w > 0.3 ? 'taiga' : 'tundra';
    else if (Tt < 9) name = w > 0.35 ? 'taiga' : w > 0.2 ? 'grass' : 'arid';
    else if (Tt < 19) name = w > 0.5 ? 'forest' : w > 0.3 ? 'grass' : w > 0.15 ? 'arid' : 'desert';
    else name = w > 0.62 ? 'jungle' : w > 0.4 ? 'savanna' : w > 0.25 ? 'arid' : 'desert';
  }
  // warm coasts: palms and mangroves on the low ground by the sea
  if (Tt > 19 && hKm < 0.012 && hKm > -0.05 && name !== 'desert' && name !== 'barren' && body.seas !== false) name = 'coast';
  return { name, T: Tt };
}

// ───────── terrain version 4: the climate's biomes choose the kinds and densities ─────────
/** ?floragen=0 (or a tool's globalThis.__floraGen = false): version 4's plants as before. On by default. */
const GEN_Q = (() => !/[?&]floragen=0\b/.test((typeof location !== 'undefined' && location.search) || ''))();
/**
 * Whether a world grows the generated flora: version 4 with the planet generator's climate (a living plate world: its biomes choose the kinds and densities), or an alien living world under
 * the planet generator (no seas, so no climate: its own three generated species take the alien families' place in its table). Not Sol's worlds nor the authored ones.
 */
export function floraGenOn(body) {
  const g = globalThis.__floraGen;
  if (g === false || (g === undefined && !GEN_Q)) return false;
  if (!body || !(body.terrainVersion >= TERRAIN_V4) || !planetOn(body)) return false;
  return !!climateFor(body) || (floraOf(body) || {}).family === 'alien';
}
/** An alien world's table where it has no climate (the generated flora on): its own three species in the alien families' place. */
const ALIEN_GEN = T({ ga_0: 10, ga_1: 8, ga_2: 6, fern: 22, grass: 22, cushion: 14, heather: 6, none: 4 });
/**
 * Each climate biome's plants (planet-climate.js BIOMES order): its table ([species, weight]; 'none' leaves a cell bare), the share of the cells its woody plants (trees and shrubs) keep
 * (keepW), how strongly they clump (clump: 0 evenly, 1 in stands with open ground between), and the share its ground cover keeps (keepG).
 */
const V4 = [
  { name: 'ice', t: { none: 1 }, keepW: 0, clump: 0, keepG: 0 },
  { name: 'tundra', t: { g_tundra: 34, heather: 16, cushion: 14, tussock: 16, grass: 12, wildflowers: 5, krummholz: 3 }, keepW: 0.75, clump: 0.8, keepG: 0.7 },
  { name: 'boreal forest', t: { g_fir: 40, g_pine: 18, birch: 10, snag: 2, g_tundra: 4, bush: 6, fern: 8, heather: 6, grass: 6 }, keepW: 0.95, clump: 0.35, keepG: 0.8 },
  { name: 'cold desert', t: { cushion: 10, tussock: 14, g_shrub: 8, grass: 4, none: 64 }, keepW: 0.5, clump: 0.6, keepG: 0.5 },
  { name: 'cold steppe', t: { tussock: 30, grass: 30, g_shrub: 10, wildflowers: 6, g_tundra: 6, cushion: 4, none: 14 }, keepW: 0.6, clump: 0.8, keepG: 0.95 },
  { name: 'grassland', t: { grass: 42, wildflowers: 18, tussock: 12, g_oakish: 4, g_mapleish: 2, bush: 6, g_shrub: 3 }, keepW: 0.5, clump: 1, keepG: 1 },
  { name: 'temperate forest', t: { g_oakish: 22, g_mapleish: 22, birch: 8, g_fir: 5, snag: 1, bush: 14, fern: 14, grass: 8, wildflowers: 4 }, keepW: 1, clump: 0.3, keepG: 0.85 },
  { name: 'temperate rainforest', t: { g_fir: 30, g_mapleish: 14, g_oakish: 6, snag: 2, fern: 30, bush: 12, grass: 4 }, keepW: 1, clump: 0.15, keepG: 1 },
  { name: 'shrubland', t: { g_shrub: 30, scrub: 14, bush: 10, tussock: 18, grass: 10, g_umbrella: 4, agave: 3, yucca: 3, wildflowers: 4 }, keepW: 0.8, clump: 0.6, keepG: 0.8 },
  { name: 'desert', t: { g_candelabra: 6, g_ocotillo: 6, saguaro: 5, barrel: 6, agave: 5, g_shrub: 10, scrub: 6, tussock: 6, tumbleweed: 4, none: 46 }, keepW: 0.35, clump: 0.5, keepG: 0.35 },
  { name: 'savanna', t: { g_umbrella: 24, tussock: 34, grass: 26, g_shrub: 8, scrub: 5, wildflowers: 3, fan_palm: 1 }, keepW: 0.55, clump: 1, keepG: 1 },
  { name: 'tropical seasonal forest', t: { g_tropical: 26, g_emergent: 6, g_umbrella: 4, fan_palm: 4, bush: 22, fern: 16, grass: 12, wildflowers: 4 }, keepW: 0.95, clump: 0.4, keepG: 0.9 },
  { name: 'tropical rainforest', t: { g_emergent: 14, g_tropical: 34, fan_palm: 5, coconut: 1, bush: 18, fern: 26, reeds: 2 }, keepW: 1, clump: 0.1, keepG: 1 },
].map((b) => ({ ...b, table: T(b.t) }));
export const V4_BIOMES = V4;
/** The woody species (they clump and take keepW): the trees and shrubs. */
const WOODY = new Set([...TREES, 'krummholz', 'bush', 'scrub', 'yucca', 'prickly_pear', 'g_shrub', 'g_tundra', 'g_ocotillo']);
export const isWoody = (id) => WOODY.has(id);
/** An alien world's version of a biome's table: its own three generated species (flora-gen.js alienSpecies) for the woody share, the alien ground cover for the rest. */
const alienV4 = new Map();
function alienTable(k) {
  let t = alienV4.get(k);
  if (t) return t;
  const b = V4[k], tot = b.table.reduce((s, [, w]) => s + w, 0), ws = b.table.reduce((s, [id, w]) => s + (WOODY.has(id) ? w : 0), 0) / tot, bare = (b.t.none || 0) / tot;
  t = T({ ga_0: 12 * ws, ga_1: 9 * ws, ga_2: 7 * ws, fern: 22 * (1 - ws), grass: 22 * (1 - ws), cushion: 14 * (1 - ws), heather: 6 * (1 - ws), none: 4 + 96 * bare }).filter(([, w]) => w > 0);
  alienV4.set(k, t);
  return t;
}
/** The version 4 biome at d (hKm over the sea), or null where the world has no climate (the old rules then). */
export function biomeV4(body, d, hKm, fl = floraOf(body)) {
  const pf = planetFlags(body, d, Math.max(0, hKm));
  if (!pf) return null;
  const k = pf.biome, b = V4[k];
  // warm coasts: palms and mangroves on the low ground by the sea (the old rule with the climate's temperature, kept to the shore: a wide low plain far from the sea is its biome's)
  if (fl.family !== 'alien' && pf.T > 19 && hKm < 0.006 && hKm > -0.05 && pf.ocean < 40 && k !== 9 && k !== 0) return { name: 'coast', T: pf.T, v4: k, table: BIOMES.coast, keepW: 0.9, clump: 0.3, keepG: 0.9, tint: 'coast' };
  return { name: fl.family === 'alien' ? 'alien' : b.name, T: pf.T, v4: k, table: fl.family === 'alien' ? alienTable(k) : b.table, keepW: b.keepW, clump: b.clump, keepG: b.keepG, tint: V4_TINT[k] };
}
/** A biome's leaf tint by the version 4 biome (BIOME_TINT's names). */
const V4_TINT = ['barren', 'tundra', 'taiga', 'arid', 'grass', 'grass', 'forest', 'forest', 'arid', 'desert', 'savanna', 'jungle', 'jungle'];
/** The clumping noise at d, 0..1 (stands of ~90 m with ~35 m texture), from the world's seed. */
export function clumpAt(body, d) {
  const Rm = body.R * 1000, s = (body.seed || 1) + 6007, a = Rm / 90, b = Rm / 35;
  return 0.65 * noise3(d[0] * a, d[1] * a, d[2] * a, s) + 0.35 * noise3(d[0] * b + 17, d[1] * b, d[2] * b, s + 1);
}
/**
 * Whether a version 4 plant picked as id stands: the woody ones by the biome's keepW, thinned to nothing between stands and kept whole inside them as clump nears 1; the ground cover by keepG,
 * a little thinner inside the stands (their shade). The draw is the plant's own (its h1 and h3 mixed: deterministic per cell).
 */
export function keptV4(body, d, it, bi, id) {
  const u = (((it.h1 * 7919.123 + it.h3 * 104.729 + it.h2 * 13.37) % 1) + 1) % 1, c = clumpAt(body, d), stand = Math.max(0, Math.min(1, (c - 0.34) / 0.3));
  const st = stand * stand * (3 - 2 * stand);
  if (WOODY.has(id)) return u < bi.keepW * (1 - bi.clump + bi.clump * 2 * st);
  return u < bi.keepG * (1 - 0.35 * bi.clump * st);
}

const cum = new Map();
function pickFrom(table, u) {
  let c = cum.get(table);
  if (!c) { let s = 0; c = table.map(([id, w]) => [id, (s += w)]); cum.set(table, c); }
  const x = u * c[c.length - 1][1];
  for (const [id, s] of c) if (x < s) return id;
  return c[c.length - 1][0];
}

/**
 * What a scatter plant is: null (nothing grows in the cell), or { id (species), v (variant), s (its scale), tint ([r, g, b] times its colors), biome, tree (a far impostor) }. it: the
 * plant's instance (render.js detail()'s, scatter.js instanceAt's): h1..h3 its draws, G its foot (km, body-fixed), dir or nn its direction. Kept on the instance (it._fl).
 */
/** ?floraonly=<species> (or a tool's globalThis.__floraOnly): a few plants that one, the rest bare (the closeups' tool: tools/flora-shots.mjs). */
const known = (id) => !!(VARIANTS[id] || GEN_SPECIES[id] || /^ga_\d$/.test(id));
const ONLY = (() => { const q = /[?&]floraonly=([a-z0-9_]+)/.exec((typeof location !== 'undefined' && location.search) || ''); return q && known(q[1]) ? q[1] : null; })();
const onlyNow = () => { const o = globalThis.__floraOnly; return o && known(o) ? o : ONLY; };
export function pickPlant(body, it, fl = floraOf(body)) {
  const only = onlyNow(), ok = only || '';
  if (it._fl !== undefined && (it._flk || '') === ok) return it._fl;
  if (ok) it._flk = ok; else if (it._flk) it._flk = '';
  let out = null;
  if (fl && only) {
    // (a specimen here and there, the rest of the ground bare: one plant to look at)
    if (it.h2 > (globalThis.__floraOnlyShare || 0.015)) return (it._fl = null); // (__floraOnlyShare: a tool's denser stand)
    const nv = variantsOf(only), v = Math.min(nv - 1, Math.floor(it.h3 * nv));
    const alienSp = only === 'lantern' || only === 'fan_tree' || only === 'spiral' || only === 'cap' || /^ga_/.test(only);
    out = { id: only, v, s: 0.78 + 0.44 * it.h1, tint: fl.family === 'alien' ? fl.hue : alienSp ? [0.78, 0.56, 0.96] : [1, 1, 1], biome: 'only', tree: TREES.has(only) };
  } else if (fl) {
    const d = it.dir || it.nn, hKm = Math.hypot(it.G[0], it.G[1], it.G[2]) - body.R, bi = biomeAt(body, d, hKm, fl);
    let id = bi && pickFrom(bi.table || BIOMES[bi.name], it.h2);
    if (bi && bi.v4 && id && id !== 'none' && !keptV4(body, d, it, bi, id)) id = null; // (version 4: the biome's density and the clumps)
    if (id && id !== 'none') {
      const nv = variantsOf(id), v = Math.min(nv - 1, Math.floor(it.h3 * nv)), k = (it.h3 * nv) % 1;
      const bt = BIOME_TINT[bi.tint || bi.name] || [1, 1, 1], j = 0.9 + 0.2 * k, jg = 0.94 + 0.12 * ((k * 7.31) % 1);
      const tint = fl.family === 'alien' ? fl.hue.map((c, i) => c * (0.85 + 0.3 * ((k * (3 + i)) % 1))) : [bt[0] * j, bt[1] * jg, bt[2] * j];
      out = { id, v, s: 0.78 + 0.44 * it.h1, tint, biome: bi.name, tree: TREES.has(id) };
    }
  }
  it._fl = out;
  return out;
}

/** Whether the near grass grows at d (its blades' share 0..1 and color): the biome's. */
export const GRASS = { jungle: [0.5, [70, 110, 44]], forest: [0.55, [76, 112, 46]], taiga: [0.35, [82, 106, 52]], tundra: [0.6, [112, 116, 66]], grass: [1, [92, 128, 52]], savanna: [0.9, [168, 150, 90]],
  arid: [0.25, [160, 146, 98]], desert: [0, [0, 0, 0]], alpine: [0.6, [96, 118, 60]], barren: [0.05, [120, 120, 90]], coast: [0.5, [92, 126, 56]], alien: [0.5, [150, 150, 150]] };
/** The near grass's share and color by the version 4 biome (planet-climate.js BIOMES order). */
export const GRASS_V4 = [[0, [0, 0, 0]], [0.55, [112, 116, 66]], [0.35, [82, 106, 52]], [0.08, [150, 140, 100]], [0.8, [140, 136, 84]], [1, [92, 128, 52]], [0.5, [76, 112, 46]], [0.45, [70, 108, 46]],
  [0.4, [150, 140, 90]], [0.02, [170, 150, 100]], [0.95, [176, 156, 90]], [0.55, [80, 116, 46]], [0.45, [70, 110, 44]]];
export function grassAt(body, d, hKm, fl = floraOf(body)) {
  const bi = biomeAt(body, d, hKm, fl);
  if (!bi) return null;
  const [k, c] = bi.v4 !== undefined && bi.name !== 'coast' ? GRASS_V4[bi.v4] : GRASS[bi.name];
  if (!(k > 0)) return null;
  const col = fl.family === 'alien' ? fl.hue.map((x) => x * 160) : c;
  return { k, c: col, biome: bi.name };
}
