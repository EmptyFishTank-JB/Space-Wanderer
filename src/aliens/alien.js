// One alien, from a number: their species, faction and dialect, height and
// build, colors and the pattern on their skin, what they wear and carry, the
// work they do, their name, and what they say. The record is small, plain and
// saved as it is (a hired crew member keeps theirs); the body it makes (parts,
// bones, materials) is built from it when it's drawn, and kept. Pure: no DOM.
import { hash } from '../render/gfx.js';
import { SPECIES, SPECIES_IDS } from './species.js';
import { HUMAN } from './human.js';
import { CREATURES } from './ossuar.js';

/** Every people, humans among them, and the creatures (SPECIES is the other peoples: the station mixes and the crews' aliens draw from those). */
export const PEOPLE = { human: HUMAN, ...SPECIES, ...CREATURES };
import { DIALECTS, say, ROLE_LINES } from './speech.js';
import { dress, equip } from './body.js';
import { spriteSize } from './sprite.js';

const BUILDS = { slight: 0.86, average: 1, heavy: 1.16 };
const weighted = (obj, u) => { let a = u; for (const [k, w] of Object.entries(obj)) { if (a < w) return k; a -= w; } return Object.keys(obj)[0]; };
const jitter = (c, k) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));

/**
 * An alien: { id, seed, species, name, faction, dialect, role, height (m), build, skin, eye, glow (palette
 * indexes), tone (a little lighter or darker), pattern, clothing, gear: [...], side (the hand gear goes in: 1 left,
 * -1 right), lines }. opts: species, role, faction (to choose them rather than draw them).
 */
export function alienOf(seed, opts = {}) {
  const h = seed >>> 0, r = (k) => hash(h, k);
  const S = PEOPLE[opts.species] || SPECIES[SPECIES_IDS[Math.floor(r(1) * SPECIES_IDS.length)]];
  const F = S.factions.find((f) => f.id === opts.faction) || S.factions[Math.floor(r(2) * S.factions.length)];
  // most speak their faction's dialect; a few were raised to the other
  const dialect = r(3) < 0.78 ? F.dialect : S.dialects[Math.floor(r(4) * S.dialects.length)];
  const height = Math.round((S.height[0] + (S.height[1] - S.height[0]) * (0.5 + (r(5) + r(6) - 1) * 0.5)) * 100) / 100;
  const build = weighted(S.builds, r(7));
  const nGear = 1 + Math.floor(r(13) * 2.4), gear = [];
  for (let i = 0; gear.length < nGear && i < 12; i++) { const g = S.gear[Math.floor(r(20 + i) * S.gear.length)]; if (!gear.includes(g)) gear.push(g); }
  const ind = {
    id: `al-${S.id}-${h.toString(36)}`, seed: h, species: S.id, name: S.naming((k) => r(40 + k)), faction: F.id, dialect,
    role: opts.role || S.roles[Math.floor(r(8) * S.roles.length)], height, build,
    skin: Math.floor(r(9) * S.skin.length), eye: Math.floor(r(10) * S.eye.length), glow: Math.floor(r(11) * S.glow.length), tone: 0.9 + r(12) * 0.2,
    pattern: S.patterns[Math.floor(r(14) * S.patterns.length)], clothing: S.clothing[Math.floor(r(15) * S.clothing.length)], gear, side: r(16) > 0.25 ? -1 : 1,
    // a few in their own colors rather than their faction's
    ownColors: r(17) > 0.75 ? Math.floor(r(18) * 1000) : null,
    ...(S.extra ? S.extra(r) : {}), // what's that people's alone (a person's hair, beard and frame)
  };
  ind.lines = linesFor(ind);
  return ind;
}

/** What they say: about their work, about their people, about their faction, each in their own dialect. */
export function linesFor(ind, extra = []) {
  const S = PEOPLE[ind.species], F = S.factions.find((f) => f.id === ind.faction), r = (k) => hash(ind.seed, k);
  if (S.mute) return []; // (a creature says nothing)
  const role = ROLE_LINES[ind.role] || ROLE_LINES.trader;
  const plain = [...extra, role[Math.floor(r(60) * role.length)], S.lore[Math.floor(r(61) * S.lore.length)], F.line];
  return plain.map((l, k) => say(ind.dialect, l, ind.seed, k));
}

/** How they're labeled: { name, sub ('Kethri · Lattice Guild'), info ('engineer · 1.8 m · speaks Lattice trade-speech') }. */
export function describe(ind) {
  const S = PEOPLE[ind.species], F = S.factions.find((f) => f.id === ind.faction);
  const speech = S.mute ? 'no speech anyone has heard' : `speaks ${DIALECTS[ind.dialect].name}`;
  return { name: ind.name, sub: `${S.name} · ${F.short}`, info: `${ind.role[0].toUpperCase()}${ind.role.slice(1)}${S.mute ? ' caste' : ''} · ${ind.height.toFixed(2)} m · ${ind.build} · ${speech}` };
}

/** Their colors, by name: what the parts are made of. */
export function materialsOf(ind) {
  const S = PEOPLE[ind.species], F = S.factions.find((f) => f.id === ind.faction), r = (k) => hash(ind.seed, k);
  const own = ind.ownColors != null ? [[60 + r(70) * 170, 50 + r(71) * 170, 50 + r(72) * 170], [60 + r(73) * 170, 60 + r(74) * 170, 60 + r(75) * 170]] : null;
  const [c1, c2] = own || F.colors;
  return {
    skin: jitter(S.skin[ind.skin], ind.tone), skin2: jitter(S.skin2[ind.skin % S.skin2.length], ind.tone), eye: S.eye[ind.eye % S.eye.length], glow: S.glow[ind.glow % S.glow.length],
    cloth: jitter(c1, 0.94 + r(76) * 0.12), cloth2: jitter(c2, 0.94 + r(77) * 0.12), horn: S.horn[ind.seed % S.horn.length],
    metal: [150, 156, 166], dark: [44, 44, 52], leather: jitter([112, 78, 52], 0.85 + r(78) * 0.3), glass: [80, 150, 180],
    ...(S.materials ? S.materials(ind, r) : {}),
  };
}

/** Their colors as a human figure's look ({ skin, hair, top, bottom, shoes }): for anything that reads a person's look, and the fallback figure. */
export function lookOf(ind) {
  const m = materialsOf(ind);
  return { skin: m.skin, hair: m.skin2, top: m.cloth, bottom: m.cloth2, shoes: m.dark };
}

const models = new Map();
/** Their body, dressed and equipped: { id, seed, parts, bones, bob, mats, size } (the same object every time). */
export function modelOf(ind) {
  // (by more than the id: the same seed with another role or faction asked for is another body)
  const key = `${ind.id}:${ind.role}:${ind.faction}:${ind.build}`;
  let m = models.get(key);
  if (m) return m;
  const S = PEOPLE[ind.species];
  const body = S.body({ ...ind, W: BUILDS[ind.build] || 1 });
  const parts = [...body.parts, ...dress(ind.clothing, body.anchors)];
  for (const g of ind.gear) parts.push(...equip(g, body.anchors, ind.side));
  const bones = [...body.bones];
  if (ind.gear.includes('drone')) bones.push({ id: 'drone', p: [0, 0, 0], axis: 'roll', amp: 0.015 });
  m = { id: key, seed: ind.seed, parts, bones, bob: body.bob, mats: materialsOf(ind), anchors: body.anchors, tall: ind.height }; // (its sprites are kept by this id)
  // a people drawn from its own concept sheet: those pictures, its tabard and skin in this one's colors (against the sheet's own)
  // (the tabard always the clan's own, never a color of their own; the skin only half as far from the sheet's as the swatches go)
  if (S.sheet) {
    // (the sheet's own clan as drawn; another's tabard in its color; the skin tinted half as far as their swatch is from the first)
    const F = S.factions.find((f) => f.id === ind.faction) || S.factions[0], sk = S.skin[0];
    m.sheet = S.sheet; m.sheetK = { skin: { scale: m.mats.skin.map((v, i) => 1 + (v / sk[i] - 1) * 0.5) } };
    if (F.id !== S.sheetClan) m.sheetK.cloth2 = { to: F.colors[1] };
  }
  m.size = spriteSize(m);
  models.set(key, m);
  if (models.size > 300) models.delete(models.keys().next().value);
  return m;
}

/** Which species a station sees most of: two or three, weighted, by its seed. */
export function speciesMix(seed) {
  const ids = SPECIES_IDS.slice().sort((a, b) => hash(seed, a.length * 7 + a.charCodeAt(0)) - hash(seed, b.length * 7 + b.charCodeAt(0)));
  const n = 2 + Math.floor(hash(seed, 99) * 2);
  return ids.slice(0, n).map((id, i) => ({ id, w: 1 / (i + 1) }));
}
/** Draw a species from a mix by u in 0..1. */
export function fromMix(mix, u) {
  const tot = mix.reduce((a, m) => a + m.w, 0);
  let a = u * tot;
  for (const m of mix) { if (a < m.w) return m.id; a -= m.w; }
  return mix[mix.length - 1].id;
}
export { SPECIES, SPECIES_IDS, DIALECTS, HUMAN, CREATURES };
