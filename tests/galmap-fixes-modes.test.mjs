// The map modes' fixes: settled systems get their category color (not gray); the visited record is filled in from an older
// save; a hidden category hides Sol too (no exemption in the mode itself); the A press on a legend row toggles both ways.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { categoryOf, modeColor, modeHides, setCategory, chooseModeRow, mapModeRows, cleanMapMode, backfillVisited, isValueRow, toggleAll } from '../src/flight/mapmode.js';
import { filterRows } from '../src/space/mapfilter.js';
import { systemProfile } from '../src/space/atlas.js';
import { neighbors, starById } from '../src/space/galaxy.js';
import { inhabited } from '../src/space/ports.js';
import { MW1_SEED } from '../src/space/world.js';
import { newProfile } from '../src/flight/career.js';

const seed = MW1_SEED;
// a record as the map builds it (pilot.js mwRec and starRec: id, cls, inhabited, faction, frontier)
const recOf = (s) => { const w = inhabited(seed, s); return { id: s.id, pos: s.pos, cls: s.cls, raw: s, inhabited: !!w, faction: w && w.faction, frontier: !!(w && w.frontier) }; };
const profs = new Map();
const ctx = { profileOf: (r) => { if (!profs.has(r.id)) profs.set(r.id, systemProfile(seed, r.id, data.space)); return profs.get(r.id); }, visited: () => false };
const stars = neighbors(seed, [0, 0, 0], 40, data.space).map(recOf);
const GRAY = '120,120,130';

test('settled systems get a real category and color in Allegiance, Economy, Government and Security (only the empty ones are gray)', () => {
  const settled = stars.filter((r) => r.inhabited), empty = stars.filter((r) => !r.inhabited);
  assert.ok(settled.length > 40 && empty.length > 40);
  for (const mode of ['allegiance', 'economy', 'government', 'security']) {
    const colors = new Set();
    for (const r of settled) {
      const cat = categoryOf(mode, r, ctx), c = modeColor({ mode }, r, ctx);
      assert.ok(c, `${mode}: ${cat} has a color`);
      assert.notEqual(c.join(','), GRAY, `${mode}: a settled system is not gray (${cat})`);
      colors.add(c.join(','));
    }
    assert.ok(colors.size >= (mode === 'allegiance' ? 2 : 4), `${mode}: ${colors.size} colors among the settled`);
    for (const r of empty.slice(0, 20)) assert.equal(modeColor({ mode }, r, ctx).join(','), GRAY, `${mode}: the empty are gray`);
  }
});

test('visited is filled in from an older save: the charted systems, this one, the one the career began in, the route so far, a jump log', () => {
  const p = newProfile();
  p.carto = { 'mw1:1.1.1.1': { bodies: {} }, 'mw1:2.2.2.2': { bodies: {} } };
  p.jumpLog = ['mw1:9.9.9.9', { id: 'mw1:8.8.8.8' }, null];
  const route = { from: { id: 'mw1:0.0.0.5' }, stops: [{ id: 'mw1:3.3.3.3' }, { id: 'mw1:4.4.4.4' }, { id: 'mw1:5.5.5.5' }] };
  backfillVisited(p, { current: 'mw1:4.4.4.4', start: 'mw1:0.-1.0.21', route });
  const have = Object.keys(p.visited).sort();
  assert.deepEqual(have, ['mw1:0.-1.0.21', 'mw1:0.0.0.5', 'mw1:1.1.1.1', 'mw1:2.2.2.2', 'mw1:3.3.3.3', 'mw1:4.4.4.4', 'mw1:8.8.8.8', 'mw1:9.9.9.9'], 'the stop ahead (5.5.5.5) is not visited');
  // a record that already has some keeps them
  const q = { visited: { a: 1 } };
  backfillVisited(q, { current: 'b' });
  assert.deepEqual(Object.keys(q.visited).sort(), ['a', 'b']);
  // and with nothing known, an empty record, not a crash
  assert.deepEqual(backfillVisited({}, {}).visited, {});
});

test('Sol is hidden when its category is hidden: the mode has no exemption for it, the current system or the pick', () => {
  const sol = recOf(starById(seed, 'real:sol', data.space));
  assert.equal(sol.inhabited, true);
  const mm = cleanMapMode({ mode: 'allegiance' });
  assert.equal(modeHides(mm, sol, ctx), false);
  setCategory(mm, 'meridian', false);
  assert.equal(modeHides(mm, sol, ctx), true, 'Meridian off: Sol goes');
  const cls = cleanMapMode({ mode: 'class' });
  setCategory(cls, 'G', false);
  assert.equal(modeHides(cls, sol, ctx), true, 'G stars off: Sol (a G dwarf) goes');
  const here = { ...sol, id: 'here' }, seen = { ...ctx, visited: (id) => id === 'here' };
  const vis = cleanMapMode({ mode: 'visited' });
  setCategory(vis, 'yes', false);
  assert.equal(modeHides(vis, here, seen), true, 'visited hidden: the system you are in goes with the rest');
  assert.equal(modeHides(vis, sol, seen), false);
});

test('A toggles a legend check both ways (and Toggle all, Apply filter to route); left and right are not A', () => {
  const mm = cleanMapMode({ mode: 'government' });
  const row = mapModeRows(mm).find((r) => r.id === 'mmCat:Colony'), all = mapModeRows(mm).find((r) => r.id === 'mmAll'), route = mapModeRows(mm).find((r) => r.id === 'mmRoute');
  chooseModeRow(mm, row, 0);
  assert.deepEqual(mm.hidden.government, ['Colony'], 'A: off');
  chooseModeRow(mm, row, 0);
  assert.equal(mm.hidden.government, undefined, 'A again: back on');
  chooseModeRow(mm, row, 0); chooseModeRow(mm, row, 0); chooseModeRow(mm, row, 0);
  assert.deepEqual(mm.hidden.government, ['Colony'], 'and so on, either way');
  setCategory(mm, 'Colony'); assert.equal(mm.hidden.government, undefined);
  setCategory(mm, 'Colony', true); assert.equal(mm.hidden.government, undefined, 'set on: on');
  setCategory(mm, 'Colony', false); setCategory(mm, 'Colony', false); assert.deepEqual(mm.hidden.government, ['Colony'], 'set off twice: off');
  chooseModeRow(mm, all, 0); assert.equal(mm.hidden.government, undefined, 'toggle all: some off, so all on');
  chooseModeRow(mm, all, 0); assert.equal(mm.hidden.government.length, 19 - 0, 'all off');
  chooseModeRow(mm, all, 0); assert.equal(mm.hidden.government, undefined, 'and all on again');
  chooseModeRow(mm, route, 0); assert.equal(mm.route.government, true);
  chooseModeRow(mm, route, 0); assert.equal(mm.route.government, undefined, 'apply to route: A both ways');
  toggleAll(mm); toggleAll(mm); assert.equal(mm.hidden.government, undefined);
});

test('the mode picker, sliders and cyclers are value rows (the D-pad steps them); checks and buttons are not', () => {
  const mm = cleanMapMode({ mode: 'economy' });
  const rows = mapModeRows(mm);
  assert.equal(isValueRow(rows.find((r) => r.id === 'mmMode')), true);
  for (const r of rows.filter((r) => r.id !== 'mmMode')) assert.equal(isValueRow(r), false, r.id);
  const fr = filterRows({});
  for (const r of fr) assert.equal(isValueRow(r), r.kind === 'slider', r.id);
  assert.equal(isValueRow({ kind: 'cycle' }), true);
  assert.equal(isValueRow({ kind: 'check' }), false);
  assert.equal(isValueRow(null), false);
});
