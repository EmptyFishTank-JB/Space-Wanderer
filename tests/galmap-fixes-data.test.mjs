// Criminal as a government of its own (beside Anarchy): mostly out on the frontier and in low-population places, rare in the
// factions' cores; its security the criminal tiers by population, no police; its own legend row and color in Government mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemProfile, securityFor, GOVERNMENT_LIST } from '../src/space/atlas.js';
import { neighbors, hrng } from '../src/space/galaxy.js';
import { inhabited, MW1_REGIONS } from '../src/space/ports.js';
import { MW1_SEED } from '../src/space/world.js';
import { modeCategories, categoryColor, mapModeRows, cleanMapMode } from '../src/flight/mapmode.js';

const seed = MW1_SEED;
const tally = { core: [0, 0], outpost: [0, 0], frontier: [0, 0] };
const criminals = [];
for (const r of MW1_REGIONS.slice(0, 4)) for (const s of neighbors(seed, r.pos, 100, data.space)) {
  const w = inhabited(seed, s);
  if (!w) continue;
  const p = systemProfile(seed, s.id, data.space), k = w.frontier ? 'frontier' : w.outpost ? 'outpost' : 'core';
  tally[k][0]++;
  if (p.government === 'Criminal') { tally[k][1]++; criminals.push(p); }
}

test('Criminal is a government of its own, listed beside Anarchy (which stays)', () => {
  assert.ok(GOVERNMENT_LIST.includes('Criminal') && GOVERNMENT_LIST.includes('Anarchy'));
  assert.equal(GOVERNMENT_LIST.indexOf('Criminal'), GOVERNMENT_LIST.indexOf('Anarchy') + 1);
  assert.equal(new Set(GOVERNMENT_LIST).size, GOVERNMENT_LIST.length);
});

test('Criminal systems are mostly frontier and low-population places, and rare inside the factions\' cores', () => {
  assert.ok(criminals.length > 50, `${criminals.length} criminal systems sampled`);
  const rate = ([n, c]) => c / Math.max(1, n);
  assert.ok(rate(tally.frontier) > 4 * rate(tally.core), JSON.stringify(tally));
  assert.ok(rate(tally.outpost) > 4 * rate(tally.core), JSON.stringify(tally));
  assert.ok(rate(tally.core) < 0.02, `core rate ${rate(tally.core)}`);
  const outlying = tally.frontier[1] + tally.outpost[1];
  assert.ok(outlying > tally.core[1], `most of them are out on the edge: ${JSON.stringify(tally)}`);
});

test('Criminal security is a criminal tier by population (like Anarchy), with no police', () => {
  for (const p of criminals) assert.equal(p.security, p.population < 1e5 ? 'Low Criminal' : p.population < 1e8 ? 'Medium Criminal' : 'High Criminal');
  const st = hrng(seed, 'sec-fix');
  assert.equal(securityFor(st, 'Criminal', 5e4, true), 'Low Criminal');
  assert.equal(securityFor(st, 'Criminal', 5e6, false), 'Medium Criminal');
  assert.equal(securityFor(st, 'Criminal', 5e9, false), 'High Criminal');
  assert.equal(securityFor(st, 'Criminal', 0, false), 'Unpoliced', 'no one there, nothing to police');
  assert.equal(securityFor(st, 'Anarchy', 5e6, false), 'Medium Criminal', 'Anarchy as before');
});

test('Government mode: Criminal has its own legend row and a color apart from Anarchy\'s and every other\'s', () => {
  const cats = modeCategories('government');
  assert.ok(cats.some((c) => c.id === 'Criminal' && c.label === 'Criminal'));
  const key = (c) => c.join(',');
  assert.notEqual(key(categoryColor('government', 'Criminal')), key(categoryColor('government', 'Anarchy')));
  assert.deepEqual(categoryColor('government', 'Anarchy'), [170, 90, 230], 'Anarchy keeps its color');
  const gray = key(categoryColor('government', 'None'));
  for (const c of cats) if (c.id !== 'None' && c.id !== 'Workshop') assert.notEqual(key(c.color), gray, c.id);
  assert.ok(mapModeRows({ mode: 'government', hidden: {}, route: {} }).some((r) => r.id === 'mmCat:Criminal'));
  const mm = cleanMapMode({ mode: 'government', hidden: { government: ['Criminal'] } });
  assert.deepEqual(mm.hidden.government, ['Criminal'], 'it can be hidden like the rest');
});
