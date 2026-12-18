// The galaxy map's State mode: the fuller set of minor-faction states, seeded per system and period, and the mode's legend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { neighbors } from '../src/space/galaxy.js';
import { systemProfile, STATE_LIST, STATE_WEIGHTS, stateOf } from '../src/space/atlas.js';
import { MAP_MODES, modeCategories, categoryOf, modeColor, cleanMapMode, mapModeRows, stepMode } from '../src/flight/mapmode.js';
import { resalePlace, STATE_EFFECTS } from '../src/flight/resale.js';

const sp = data.space;
const WANT = ['None', 'Retreat', 'War', 'Lockdown', 'Civil Unrest', 'Civil War', 'Boom', 'Expansion', 'Bust', 'Outbreak', 'Famine', 'Election', 'Investment', 'Civil Liberty', 'Incursion', 'Blight', 'Natural Disaster', 'Infrastructure Failure', 'Drought', 'Terrorist Attack', 'Public Holiday', 'Counterstrike'];
const sample = () => neighbors(MW1_SEED, [0, 0, 0], 140, sp).slice(0, 1500);

test('every state the TODO lists exists, each with a weight', () => {
  assert.deepEqual([...STATE_LIST].sort(), [...WANT].sort());
  assert.ok(STATE_LIST.every((s) => STATE_WEIGHTS[s] > 0));
  assert.equal(STATE_LIST[0], 'None');
});

test('the profiles carry the fuller set, None the most common, and a state is the same for a system and period', () => {
  const seen = {}, first = {};
  let n = 0;
  for (const c of sample()) {
    const P = systemProfile(MW1_SEED, c.id, sp);
    if (!P.inhabited) continue;
    for (const m of P.minor) { assert.ok(STATE_LIST.includes(m.state), m.state); seen[m.state] = (seen[m.state] || 0) + 1; n++; }
    first[c.id] = P.minor.map((m) => m.state);
  }
  assert.ok(n > 300, `${n} factions sampled`);
  const absent = STATE_LIST.filter((s) => !seen[s]);
  assert.ok(absent.length <= 3, `states never seen: ${absent}`);
  const top = Object.entries(seen).sort((a, b) => b[1] - a[1])[0];
  assert.equal(top[0], 'None');
  assert.ok(top[1] / n > 0.15 && top[1] / n < 0.4, `None is ${(top[1] / n).toFixed(2)}`);
  for (const id of Object.keys(first).slice(0, 40)) assert.deepEqual(systemProfile(MW1_SEED, id, sp).minor.map((m) => m.state), first[id], id);
  // a later period moves some of them, and the rest of the profile (names, influence) stays put
  let moved = 0, ids = Object.keys(first).slice(0, 80);
  for (const id of ids) {
    const a = systemProfile(MW1_SEED, id, sp), b = systemProfile(MW1_SEED, id, sp, 7);
    assert.deepEqual(a.minor.map((m) => [m.name, m.influence]), b.minor.map((m) => [m.name, m.influence]), id);
    assert.equal(a.economy, b.economy);
    if (a.minor.some((m, i) => m.state !== b.minor[i].state)) moved++;
  }
  assert.ok(moved > 10, `${moved} of ${ids.length} changed state a period later`);
  assert.equal(stateOf(MW1_SEED, 'x', 0, 3), stateOf(MW1_SEED, 'x', 0, 3));
});

test('State is a map mode after Security, its legend the states in order, colors all different', () => {
  const ids = MAP_MODES.map((m) => m.id);
  assert.equal(ids[ids.indexOf('security') + 1], 'state');
  const cats = modeCategories('state');
  assert.deepEqual(cats.map((c) => c.id), STATE_LIST);
  assert.equal(new Set(cats.map((c) => c.color.join())).size, cats.length);
  const mm = cleanMapMode({ mode: 'state', hidden: { state: ['War', 'Nonsense'] } });
  assert.equal(mm.mode, 'state'); assert.deepEqual(mm.hidden.state, ['War']);
  const rows = mapModeRows(mm).filter((r) => r.cat);
  assert.deepEqual(rows.map((r) => r.cat), STATE_LIST);
  const step = { mode: 'security', hidden: {}, route: {} };
  assert.equal(stepMode(step, 1).mode, 'state');
});

test('a star is colored by its ruling faction\'s state; an empty system is None', () => {
  const ctx = { profileOf: (r) => systemProfile(MW1_SEED, r.id, sp), visited: () => false };
  let settled = 0, empty = 0;
  for (const c of sample().slice(0, 300)) {
    const P = systemProfile(MW1_SEED, c.id, sp), rec = { id: c.id, cls: c.cls, inhabited: P.inhabited, faction: null };
    const cat = categoryOf('state', rec, ctx);
    if (P.inhabited) { settled++; assert.equal(cat, P.minor[0].state); } else { empty++; assert.equal(cat, 'None'); }
    assert.ok(modeColor({ mode: 'state', hidden: {} }, rec, ctx));
  }
  assert.ok(settled > 0 && empty > 0);
});

test('the sale price reads the new states: small, signed, and none for None', () => {
  const NEUTRAL = ['None', 'Election', 'Civil Liberty', 'Public Holiday']; // (no price effect yet)
  for (const s of STATE_LIST.filter((x) => !NEUTRAL.includes(x))) assert.ok(STATE_EFFECTS[s], `${s} has an effect`);
  for (const s of NEUTRAL) assert.equal(STATE_EFFECTS[s], undefined, s);
  for (const [s, [w, o]] of Object.entries(STATE_EFFECTS)) assert.ok(Math.abs(w) <= 0.08 && Math.abs(o) <= 0.04, s);
  assert.ok(resalePlace({ profile: { minor: [{ controlling: true, state: 'Civil War' }], economy: 'None', security: 'Low' } }).state === 'Civil War');
});
