// The other peoples: species, individuals drawn from a number, how they talk, and their flat pictures in eight views.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alienOf, modelOf, describe, linesFor, lookOf, speciesMix, SPECIES, SPECIES_IDS, DIALECTS } from '../src/aliens/alien.js';
import { say } from '../src/aliens/speech.js';
import { renderSprite, viewFor, spriteSize, PPM, VIEWS, POSES } from '../src/aliens/sprite.js';
import { concourseLayout } from '../src/walk/concourse.js';
import { crewBoard, hire, CREW_DAY } from '../src/flight/crew.js';
import { newProfile } from '../src/flight/career.js';

const opaque = (s) => s.data.reduce((n, v) => n + (v >>> 24 ? 1 : 0), 0);
const rows = (s) => { let top = s.h, bot = -1; for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.data[y * s.w + x] >>> 24) { top = Math.min(top, y); bot = Math.max(bot, y); } return { top, bot }; };

test('a handful of species, each with factions, dialects, things to wear and carry', () => {
  assert.ok(SPECIES_IDS.length >= 5);
  for (const id of SPECIES_IDS) {
    const S = SPECIES[id];
    assert.ok(S.factions.length >= 3, `${id} factions`);
    for (const f of S.factions) { assert.ok(DIALECTS[f.dialect], `${f.name}'s dialect`); assert.equal(f.colors.length, 2); assert.ok(f.line); }
    assert.ok(S.dialects.length >= 2 && S.dialects.every((d) => DIALECTS[d] && DIALECTS[d].species === id), `${id} dialects`);
    assert.ok(S.clothing.length >= 2 && S.gear.length >= 3 && S.roles.length >= 3 && S.lore.length >= 3);
    assert.ok(S.height[0] < S.height[1]);
  }
});

test('an alien drawn from a number: the same every time, and every kind of variety across many', () => {
  assert.deepEqual(alienOf(4242), alienOf(4242));
  const seen = { species: new Set(), faction: new Set(), dialect: new Set(), build: new Set(), clothing: new Set(), gear: new Set() };
  for (let i = 0; i < 300; i++) {
    const a = alienOf(i * 7919 + 3), S = SPECIES[a.species];
    assert.ok(a.height >= S.height[0] - 1e-9 && a.height <= S.height[1] + 1e-9, `${a.name} ${a.height}`);
    assert.ok(S.factions.some((f) => f.id === a.faction) && S.dialects.includes(a.dialect) && S.clothing.includes(a.clothing));
    assert.ok(a.gear.length >= 1 && a.gear.every((g) => S.gear.includes(g)) && new Set(a.gear).size === a.gear.length);
    assert.ok(a.name && a.lines.length === 3);
    for (const k of Object.keys(seen)) (Array.isArray(a[k]) ? a[k] : [a[k]]).forEach((v) => seen[k].add(`${a.species}:${v}`));
  }
  assert.equal(new Set([...seen.species]).size, SPECIES_IDS.length, 'every species');
  assert.ok(seen.faction.size >= SPECIES_IDS.length * 3 - 1, 'nearly every faction');
  assert.ok(seen.build.size > SPECIES_IDS.length, 'builds vary');
  const d = describe(alienOf(9, { species: 'kethri', faction: 'lattice' }));
  assert.match(d.sub, /^Kethri · Lattice Guild$/);
  assert.match(d.info, / m · .* · speaks /);
  assert.ok(alienOf(9, { species: 'oru', role: 'crew' }).role === 'crew');
  assert.ok(lookOf(alienOf(9)).skin.length === 3);
});

test('each dialect says a plain line its own way, and the same way every time', () => {
  const line = 'I am buying cheap and selling dear. My ship is on the pads, if you want work.';
  const outs = Object.keys(DIALECTS).map((d) => say(d, line, 77));
  assert.equal(new Set(outs).size, outs.length, 'all different');
  for (const o of outs) assert.notEqual(o, line);
  assert.match(say('hollow', line, 77), /this one is buying/i);
  assert.match(say('hive', line, 77), /\bwe are buying\b/i);
  assert.doesNotMatch(say('hive', line, 77), /\bI\b/);
  assert.equal(say('drift', line, 77), say('drift', line, 77).toLowerCase(), 'the Drift murmurs in lowercase');
  assert.match(say('company', 'I want work and credits.', 3), /contract/);
  assert.equal(say('market', line, 5), say('market', line, 5));
  const a = alienOf(31337);
  assert.deepEqual(linesFor(a), a.lines);
});

test('the pictures: eight views and a stride, the same size, front and back unlike, as tall as they are', () => {
  for (const id of SPECIES_IDS) {
    const a = alienOf(1001, { species: id }), m = modelOf(a), size = spriteSize(m);
    const views = Array.from({ length: VIEWS }, (_, v) => renderSprite(m, v, 0));
    for (const s of views) { assert.equal(s.w, size.w); assert.equal(s.h, size.h); assert.ok(opaque(s) > 200, `${id} drawn`); assert.equal(s.data[0] >>> 24, 0, 'a clear background'); }
    assert.notDeepEqual(views[0].data, views[4].data, `${id}: front and back differ`);
    assert.notDeepEqual(views[2].data, views[6].data, `${id}: the sides are each their own`);
    const walk = Array.from({ length: POSES - 1 }, (_, f) => renderSprite(m, 2, f + 1));
    assert.ok(walk.some((s) => s.data.some((v, i) => v !== views[2].data[i])), `${id} moves as it walks`);
    // as tall as they are; the Ithiri floating clear of the deck, the rest standing on it
    const { top, bot } = rows(views[0]), ppm = views[0].ppm || PPM, tall = (bot - top + 1) / ppm, off = (size.h - 1 - bot) / ppm;
    if (id === 'ithiri') assert.ok(off > 0.2, 'floats');
    else { assert.ok(off < 0.08, `${id} on its feet (${off})`); assert.ok(Math.abs(tall - a.height) < 0.16, `${id}: ${tall.toFixed(2)} m drawn for ${a.height} m`); }
  }
});

test('which view: by where you stand round them', () => {
  assert.equal(viewFor(0, [3, 0]), 0, 'in front');
  assert.equal(viewFor(0, [-3, 0]), 4, 'behind');
  assert.equal(viewFor(0, [0, 3]), 6, 'its right (the walk turns + toward starboard)');
  assert.equal(viewFor(0, [0, -3]), 2, 'its left');
  assert.equal(viewFor(Math.PI / 2, [0, 3]), 0, 'turned, and in front again');
  assert.equal(viewFor(0, [3, 3]), 7);
});

test('a record kept as plain data comes back the same alien, drawn the same', () => {
  const a = alienOf(555, { species: 'mhuun' }), b = JSON.parse(JSON.stringify(a));
  assert.deepEqual(renderSprite(modelOf(b), 3, 2).data, renderSprite(modelOf(a), 3, 2).data);
});

test('the concourses have the other peoples on them, as each station sees them; and so do the crew boards', () => {
  let aliens = 0, all = 0;
  const kinds = new Set();
  for (let i = 0; i < 12; i++) {
    const st = { id: `stn-${i}`, name: `Port ${i}`, faction: 'vance' }, L = concourseLayout(st, 11);
    const mix = speciesMix(i);
    for (const q of L.npcs) { all++; if (q.alien) { aliens++; kinds.add(q.alien.species); assert.ok(q.lines.length && q.look && q.name); } }
    assert.deepEqual(concourseLayout(st, 11).npcs.map((q) => q.name), L.npcs.map((q) => q.name), 'the same people');
    assert.ok(mix.length >= 2);
  }
  assert.ok(aliens > all * 0.15 && aliens < all * 0.6, `${aliens} of ${all} not human`);
  assert.ok(kinds.size >= 4, 'many peoples across the stations');
  // crew boards: some of the crew for hire are aliens, who keep their own record when signed on
  const alienCrew = Array.from({ length: 20 }, (_, d) => crewBoard(3, 'stn-a', d * CREW_DAY)).flat().filter((c) => c.alien);
  assert.ok(alienCrew.length > 5);
  const p = newProfile(); p.credits = 1e6;
  assert.match(hire(p, alienCrew[0]), /^Signed on/);
  assert.equal(p.crew[0].alien.id, alienCrew[0].alien.id);
  assert.ok(alienCrew.every((c) => c.species && c.lines.length === 3), 'their pitch, in their own words');
});
