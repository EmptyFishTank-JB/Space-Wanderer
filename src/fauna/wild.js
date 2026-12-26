// The animals of a generated life world (docs/fauna/README.md): its roster, from its seed alone. A world whose life is its own (a herd species of
// herds.js, Mavis 1102's air fauna) has none of these. Each species is a family's model (tools/blender/wildfauna.py: grazer, strider, skitter, glider,
// wader) with a genome: which options it carries (horns of a kind, crests, tusks, a mane, antennae, streamers), its proportions (legs, body, neck, girth,
// horns, wings) and its colors, drawn toward the world's own ground so it reads as of the place. A world has three herd species (a large grazer, a long-legged
// browser and a small six-legged runner: the herds the ground's detail pass has always placed, render.js detail, keep their places, counts and walk; only
// which species a herd is and how it looks are new), a flier and, where it has seas, a shore animal. The same seed gives the same roster. Pure.
import { variantModelJob } from './wild-model.js';
import { wildPoseRow, rigPlan } from './wild-rig.js';

/** A number in [0, 1) from whole numbers, the same on every machine (herds.js herdHash's mix). */
export function wildHash(...k) {
  let h = 2166136261;
  for (const x of k) { h = Math.imul(h ^ (x | 0), 16777619); h ^= h >>> 13; h = Math.imul(h, 1274126177); }
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const lerp = (a, b, t) => a + (b - a) * t;

/** The families' modules (loaded when a world that has them comes near: herd-warm.js). */
export const FAMILY_LOAD = {
  grazer: () => import('./data/wild-grazer.js'),
  strider: () => import('./data/wild-strider.js'),
  skitter: () => import('./data/wild-skitter.js'),
  glider: () => import('./data/wild-glider.js'),
  wader: () => import('./data/wild-wader.js'),
};

/**
 * The roles a world fills, each a family with the ranges its genome is drawn from: size (the model's scale), lodPx (the full model from so many pixels
 * long, the light one from the next), the options and how likely each is, the proportions' ranges. `weight`: a herd's chance of being of this species.
 */
export const ROLES = {
  large: { family: 'grazer', weight: 0.4, size: [0.85, 1.15], lodPx: [70, 22], options: { mane: 0.6, horn_a: 0.45, horn_b: 0.35, crest: 0.25, tusk: 0.2 }, exclusive: [['horn_a', 'horn_b']], shape: { legK: [0.85, 1.15], bodyK: [0.9, 1.15], neckK: [0.8, 1.25], girthK: [0.9, 1.15], hornK: [0.7, 1.35] } },
  browser: { family: 'strider', weight: 0.35, size: [0.85, 1.12], lodPx: [64, 20], options: { mane: 0.5, horn_a: 0.45, horn_b: 0.35, crest: 0.3 }, exclusive: [['horn_a', 'horn_b']], shape: { legK: [0.9, 1.2], bodyK: [0.9, 1.1], neckK: [0.85, 1.3], girthK: [0.85, 1.1], hornK: [0.7, 1.3] } },
  runner: { family: 'skitter', weight: 0.25, size: [1.0, 1.7], lodPx: [52, 16], options: { horn_a: 0.7, crest: 0.5 }, exclusive: [], shape: { legK: [0.85, 1.25], bodyK: [0.85, 1.2], neckK: [1, 1], girthK: [0.85, 1.2], hornK: [0.7, 1.5] } },
  flier: { family: 'glider', size: [0.8, 1.4], lodPx: [56, 18], options: { crest: 0.5, streamers: 0.4 }, exclusive: [], shape: { bodyK: [0.9, 1.1], girthK: [0.9, 1.1], wingK: [0.85, 1.3], hornK: [0.8, 1.4] } },
  shore: { family: 'wader', size: [0.85, 1.2], lodPx: [64, 20], options: { crest: 0.5, tusk: 0.35, horn_a: 0.3 }, exclusive: [], shape: { bodyK: [0.9, 1.15], neckK: [0.8, 1.3], girthK: [0.9, 1.15], hornK: [0.7, 1.3] } },
};
/** The herd roles, in the order a herd's hash picks among them. */
export const HERD_ROLES = ['large', 'browser', 'runner'];

/**
 * Whether a world has these animals: render.js detail's own test for its herds (earth-like, or signs of life under an atmosphere), where the herds are
 * the detail pass's (a world with a herds.js species has its own instead: the caller leaves those out). Nyxar is such a world until it has native forms.
 */
export function hasWildLife(body) {
  const b = body && body.b;
  if (!b) return false;
  return b.type === 'earth_like' || !!(b.signals && b.signals.bio > 0 && body.atmosphere);
}

const mixC = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const hsv = (h, s, v) => { const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5) * 255, f(3) * 255, f(1) * 255]; };

/** A species' colors: the coat drawn toward the world's ground (land), a hue of its own; the belly paler, the pattern darker; horn and skin. r(k) in [0, 1). */
export function genomeColors(r, land = [120, 104, 80]) {
  const hue = [0.06, 0.08, 0.1, 0.03, 0.12, 0.55, 0.0, 0.75][Math.floor(r(1) * 8)] + (r(2) - 0.5) * 0.04;
  const own = hsv((hue + 1) % 1, lerp(0.25, 0.65, r(3)), lerp(0.35, 0.75, r(4)));
  const coat = mixC(own, land, lerp(0.25, 0.6, r(5)));
  const belly = mixC(coat, [236, 226, 206], lerp(0.35, 0.7, r(6)));
  const pattern = r(7) < 0.25 ? mixC(coat, [250, 246, 236], 0.6) : mixC(coat, [24, 18, 14], lerp(0.45, 0.8, r(8)));
  const keratin = r(9) < 0.5 ? mixC([230, 220, 196], coat, 0.15) : mixC([60, 52, 46], coat, 0.25);
  const skin = mixC([62, 50, 46], coat, lerp(0.1, 0.4, r(10)));
  const eye = r(11) < 0.15 ? hsv(r(12), 0.7, 0.95) : mixC([40, 26, 14], [160, 110, 40], r(13)); // (most eyes dark; now and then a world's shine)
  return { coat, belly, pattern, keratin, skin, eye };
}

/** One species of a world: its genome and the record gpu-herds.js draws it by (the shape of a herds.js SPECIES_HERD entry: id, name, lengthM, lodPx, pose, job). */
export function wildSpecies(body, role, land) {
  const R = ROLES[role], seed = body.seed || 1, salt = role.length * 131 + role.charCodeAt(0);
  const r = (k) => wildHash(seed, salt, k);
  const options = [];
  for (const [o, p] of Object.entries(R.options)) if (r(100 + o.length * 7 + o.charCodeAt(o.length - 1)) < p) options.push(o);
  for (const group of R.exclusive) { const has = group.filter((o) => options.includes(o)); for (const o of has.slice(1)) options.splice(options.indexOf(o), 1); }
  const shape = {};
  Object.entries(R.shape).forEach(([k, [a, b]], i) => { shape[k] = lerp(a, b, r(200 + i)); });
  const pat = r(300);
  const g = {
    id: `wild:${role}:${seed}`, role, family: R.family, options, shape, colors: genomeColors((k) => r(400 + k), land),
    stripes: pat < 0.35 ? lerp(0.5, 1, r(301)) : pat < 0.5 ? lerp(0.2, 0.5, r(301)) : 0, spots: pat > 0.6 ? lerp(0.4, 1, r(302)) : 0,
    size: lerp(R.size[0], R.size[1], r(303)),
  };
  const sp = {
    id: g.id, name: `${role} (${R.family})`, role, family: R.family, genome: g, lodPx: R.lodPx, lengthM: null, reachM: 520, wild: true,
    pose: (bones, state, into) => wildPoseRow({ bones, kind: bones.plan && bones.plan.kind }, state, into),
    /** The job that makes its model: the family's module, then the variant a slice at a time (herd-warm.js runs it). */
    *job(slice) {
      let M = null, err = null;
      FAMILY_LOAD[R.family]().then((mod) => { M = mod.MODEL; }, (e) => { err = e; });
      while (!M && !err) yield 'wait'; // (herd-warm.js WAIT: on to the next job while the module comes)
      if (err) throw err;
      const model = yield* variantModelJob(M, g, slice);
      rigPlan(model);
      sp.lengthM = model.dimensions.length;
      return model;
    },
  };
  return sp;
}

const rosters = new Map();
/** A world's roster: { herds: [species x 3], flier, shore (or null where no seas) }, or null where it has no generated life. Kept by world. land: its ground's color. */
export function wildRoster(body, land) {
  if (!hasWildLife(body)) return null;
  const key = `${body.id}:${body.seed}`;
  let r = rosters.get(key);
  if (!r) {
    r = { key, herds: HERD_ROLES.map((role) => wildSpecies(body, role, land)), flier: wildSpecies(body, 'flier', land), shore: body.seas ? wildSpecies(body, 'shore', land) : null };
    r.all = [...r.herds, r.flier, ...(r.shore ? [r.shore] : [])];
    rosters.set(key, r);
    if (rosters.size > 16) rosters.delete(rosters.keys().next().value);
  }
  return r;
}

/** Which species a herd of the detail pass is (its three hashes, render.js detail's h1, h2, h3: its count and hide come from h1 and h2, untouched). */
export function herdSpecies(roster, it) {
  const u = wildHash(Math.floor(it.h3 * 1e9), Math.floor(it.h1 * 1e9), 77);
  let acc = 0;
  for (let i = 0; i < HERD_ROLES.length; i++) { acc += ROLES[HERD_ROLES[i]].weight; if (u < acc) return roster.herds[i]; }
  return roster.herds[roster.herds.length - 1];
}
