// The galaxy map's system data: the governments, economies and security tiers a settled system gets (listed in full,
// seeded, the same every time), security following government and population, the independent frontier.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data } from './helpers.mjs';
import { systemProfile, securityFor, GOVERNMENT_LIST, ECONOMY_LIST, SECURITY_LIST } from '../src/space/atlas.js';
import { neighbors } from '../src/space/galaxy.js';
import { inhabited, MW1_REGIONS } from '../src/space/ports.js';
import { MW1_SEED } from '../src/space/world.js';
import { hrng } from '../src/space/galaxy.js';

const seed = MW1_SEED;
// the settled systems round each region's heart, and out beyond the regions' edges (where the frontier outposts are)
const settled = [];
for (const r of MW1_REGIONS.slice(0, 4)) for (const s of neighbors(seed, r.pos, 70, data.space)) if (inhabited(seed, s)) settled.push(s);
const profiles = settled.map((s) => systemProfile(seed, s.id, data.space));

test('the lists are the ones the player gave (Criminal is its own government, beside Anarchy)', () => {
  assert.deepEqual(GOVERNMENT_LIST, ['None', 'Anarchy', 'Criminal', 'Colony', 'Democracy', 'Imperial'  /* Criminal added: its own government, no longer folded into Anarchy */, 'Corporate', 'Communist', 'Feudal', 'Dictatorship', 'Theocracy', 'Cooperative', 'Patronage', 'Confederacy', 'Prison Colony', 'Workshop', 'Detention Center', 'Private Ownership', 'Megaconstruction']);
  assert.deepEqual(ECONOMY_LIST, ['None', 'Extraction', 'Refinery', 'Industrial', 'Agriculture', 'Terraforming', 'High Tech', 'Service', 'Tourism', 'Military', 'Colony']);
  assert.deepEqual(SECURITY_LIST, ['High', 'Medium', 'Low', 'Unpoliced', 'Low Criminal', 'Medium Criminal', 'High Criminal']);
});

test('every settled system has a listed government, one or two listed economies and a listed security tier', () => {
  assert.ok(profiles.length > 300, `${profiles.length} settled systems sampled`);
  for (const p of profiles) {
    assert.ok(GOVERNMENT_LIST.includes(p.government) && p.government !== 'None', p.government);
    const eco = p.economy.split(' / ');
    assert.ok(eco.length >= 1 && eco.length <= 2 && eco.every((e) => ECONOMY_LIST.includes(e) && e !== 'None'), p.economy);
    assert.ok(SECURITY_LIST.includes(p.security), p.security);
  }
});

test('the whole of each list turns up across the settled systems (except None, which is the empty ones)', () => {
  const gov = new Set(profiles.map((p) => p.government)), eco = new Set(profiles.flatMap((p) => p.economy.split(' / '))), sec = new Set(profiles.map((p) => p.security));
  for (const g of GOVERNMENT_LIST.filter((x) => x !== 'None')) assert.ok(gov.has(g), `government ${g}`);
  for (const e of ECONOMY_LIST.filter((x) => x !== 'None')) assert.ok(eco.has(e), `economy ${e}`);
  for (const t of SECURITY_LIST) assert.ok(sec.has(t), `security ${t}`);
});

test('the same every time, from the seed and the id alone', () => {
  for (const s of settled.slice(0, 40)) assert.deepEqual(systemProfile(seed, s.id, data.space), systemProfile(seed, s.id, data.space));
});

test('security follows government and people: anarchy is criminal by its size, the rest are not criminal', () => {
  for (const p of profiles) {
    if (p.government === 'Anarchy' || p.government === 'Criminal') assert.equal(p.security, p.population < 1e5 ? 'Low Criminal' : p.population < 1e8 ? 'Medium Criminal' : 'High Criminal');
    else assert.ok(!p.security.endsWith('Criminal'), `${p.government}: ${p.security}`);
    if (p.government === 'Prison Colony' || p.government === 'Detention Center') assert.equal(p.security, 'High');
  }
  const st = hrng(seed, 'sec-test');
  assert.equal(securityFor(st, 'Democracy', 0, false), 'Unpoliced', 'no one there, no police');
  assert.equal(securityFor(st, 'Anarchy', 5e4, true), 'Low Criminal');
  assert.equal(securityFor(st, 'Anarchy', 5e9, false), 'High Criminal');
});

test('economies follow the system: terraforming where the worlds are not yet fit, military near the heart, colonies where governed so', () => {
  const by = (e) => profiles.filter((p) => p.economy.split(' / ')[0] === e);
  for (const p of by('Terraforming')) assert.ok(p.bodies.planets >= 1 || p.government === 'Megaconstruction');
  for (const p of profiles.filter((x) => x.government === 'Colony')) assert.equal(p.economy.split(' / ')[0], 'Colony');
  assert.ok(by('Military').length > 0 && by('Terraforming').length > 0 && by('Tourism').length > 0);
  // a system with no one in it lives by nothing
  const empty = neighbors(seed, [0, 0, 0], 20, data.space).find((s) => !inhabited(seed, s));
  const p = systemProfile(seed, empty.id, data.space);
  assert.deepEqual([p.government, p.economy, p.security, p.allegiance], ['None', 'None', 'Unpoliced', null]);
});

test('frontier outposts out in the dark are independent; the rest hold a major faction\'s allegiance', () => {
  const frontier = [];
  for (const r of MW1_REGIONS) for (const s of neighbors(seed, r.pos, r.radius + 300, data.space)) { const w = inhabited(seed, s); if (w && w.frontier) frontier.push(s); }
  assert.ok(frontier.length > 0, 'some frontier outposts exist');
  for (const s of frontier.slice(0, 20)) assert.equal(systemProfile(seed, s.id, data.space).allegiance, 'Independent');
  for (const p of profiles.filter((x) => x.allegiance !== 'Independent')) assert.ok(/Compact|Worlds|Directorate|Cooperative/.test(p.allegiance), p.allegiance);
});

test('what reads these fields still works: the market takes the economies, the police the tier', () => {
  // (markets are not changed yet: an economy the commodity table does not know simply makes and wants nothing)
  const known = ['Extraction', 'Refinery', 'Industrial', 'Agriculture', 'High Tech', 'Service', 'Tourism'];
  assert.ok(profiles.some((p) => p.economy.split(' / ').some((e) => known.includes(e))));
  // police come only for High, Medium and Low (pilot.js's POLICE_DELAY has those three); the criminal tiers and the unpoliced have none
  const src = ['pilot.js', 'pilot/combat.js'].map((f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'); // (the pilot.js split: the code this reads is in src/ui/pilot/combat.js too)
  assert.match(src, /POLICE_DELAY = \{ High: \[22, 36\], Medium: \[45, 75\], Low: \[95, 150\] \}/);
});
