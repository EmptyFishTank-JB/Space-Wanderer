// The galaxy map's modes: each recolors every star by its category with its own palette and legend; categories switch
// on and off; a mode's filter can go to the route planner, which goes round the hidden systems; the DISPLAY switches
// and the mode are kept with the record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MAP_MODES, MODE_IDS, modeCategories, cleanMapMode, categoryOf, categoryColor, modeColor, modeHides, modeFiltering, modeAppliesToRoute, setCategory, toggleAll, stepMode, mapModeRows, mapModeRowState, chooseModeRow, modeSummary, SHOW_KEYS, showOn, setShowKey } from '../src/flight/mapmode.js';
import { GOVERNMENT_LIST, ECONOMY_LIST, SECURITY_LIST, systemProfile } from '../src/space/atlas.js';
import { neighbors, starById } from '../src/space/galaxy.js';
import { inhabited } from '../src/space/ports.js';
import { plotRoute } from '../src/space/route.js';
import { MW1_SEED } from '../src/space/world.js';
import { newProfile, saveProfile, loadProfile } from '../src/flight/career.js';

const seed = MW1_SEED;
const sol = starById(seed, 'real:sol', data.space);
const stars = neighbors(seed, [0, 0, 0], 40, data.space);
const rec = (s) => { const w = inhabited(seed, s); return { id: s.id, cls: s.cls, raw: s, inhabited: !!w, faction: w && w.faction, frontier: !!(w && w.frontier) }; };
const profs = new Map();
const ctx = { profileOf: (r) => { if (!profs.has(r.id)) profs.set(r.id, systemProfile(seed, r.id, data.space)); return profs.get(r.id); }, visited: (id) => id === 'real:sol' || id === 'real:proxima' };

test('the modes: default, allegiance, economy, government, security, star class, visited', () => {
  assert.deepEqual(MODE_IDS, ['default', 'allegiance', 'economy', 'government', 'security', 'state', 'class', 'visited']); // (State, the faction states' mode, sits after Security)
  assert.equal(MAP_MODES.length, 8); // (8 with State)
  assert.deepEqual(modeCategories('default'), [], 'the default look has no legend of its own');
});

test('each mode has its own categories and palette: the full lists, distinct ids, a color each', () => {
  const sizes = { allegiance: 6, economy: ECONOMY_LIST.length, government: GOVERNMENT_LIST.length, security: SECURITY_LIST.length, class: 14, visited: 2 };
  for (const [mode, n] of Object.entries(sizes)) {
    const cats = modeCategories(mode);
    assert.equal(cats.length, n, mode);
    assert.equal(new Set(cats.map((c) => c.id)).size, n, `${mode}: distinct ids`);
    for (const c of cats) assert.ok(c.label && c.color.length === 3 && c.color.every((v) => v >= 0 && v <= 255), `${mode} ${c.id}`);
  }
  assert.deepEqual(modeCategories('economy').map((c) => c.id), ECONOMY_LIST);
  assert.deepEqual(modeCategories('government').map((c) => c.id), GOVERNMENT_LIST);
  assert.deepEqual(modeCategories('security').map((c) => c.id), SECURITY_LIST);
  assert.deepEqual(modeCategories('allegiance').map((c) => c.label.slice(0, 4)), ['None', 'Inde', 'Meri', 'Free', 'Hale', 'Cobal'].map((x) => x.slice(0, 4)));
  assert.deepEqual(modeCategories('class').map((c) => c.id), ['O', 'B', 'A', 'F', 'G', 'K', 'M', 'giant', 'super', 'L', 'T', 'D', 'N', 'BH']);
  assert.deepEqual(modeCategories('visited').map((c) => c.label), ['Not visited', 'Visited']);
});

test('a star falls in one category of each mode, and its color is that category\'s', () => {
  for (const s of stars.slice(0, 400)) {
    const r = rec(s);
    for (const mode of MODE_IDS.filter((m) => m !== 'default')) {
      const cat = categoryOf(mode, r, ctx);
      assert.ok(modeCategories(mode).some((c) => c.id === cat), `${mode}: ${cat}`);
      assert.deepEqual(modeColor({ mode }, r, ctx), categoryColor(mode, cat));
    }
  }
  assert.equal(modeColor({ mode: 'default' }, rec(sol), ctx), null, 'the default look keeps the class colors');
});

test('the categories: allegiance, star class (giants, supergiants and the dead stars among them), visited', () => {
  const real = (k) => rec(starById(seed, `real:${k}`, data.space));
  assert.equal(categoryOf('allegiance', real('sol'), ctx), 'meridian');
  assert.equal(categoryOf('allegiance', rec(stars.find((s) => !inhabited(seed, s))), ctx), 'none');
  assert.equal(categoryOf('allegiance', { id: 'x', cls: 'M', inhabited: true, faction: 'hale', frontier: true }, ctx), 'independent');
  assert.equal(categoryOf('class', real('sol'), ctx), 'G');
  assert.equal(categoryOf('class', real('arcturus'), ctx), 'giant');
  assert.equal(categoryOf('class', real('betelgeuse'), ctx), 'super');
  assert.equal(categoryOf('class', real('van-maanen'), ctx), 'D');
  assert.equal(categoryOf('class', real('sagittarius-a'), ctx), 'BH');
  const seen = new Set(stars.map((s) => categoryOf('class', rec(s), ctx)));
  for (const c of ['M', 'K', 'G', 'D', 'L', 'T']) assert.ok(seen.has(c), c);
  assert.equal(categoryOf('visited', real('sol'), ctx), 'yes');
  assert.equal(categoryOf('visited', real('sirius'), ctx), 'no');
  // settled systems have their profile's government, economy (the first) and security; empty ones None, None, Unpoliced
  const settled = stars.find((s) => inhabited(seed, s)), p = systemProfile(seed, settled.id, data.space);
  assert.equal(categoryOf('government', rec(settled), ctx), p.government);
  assert.equal(categoryOf('economy', rec(settled), ctx), p.economy.split(' / ')[0]);
  assert.equal(categoryOf('security', rec(settled), ctx), p.security);
  const empty = rec(stars.find((s) => !inhabited(seed, s)));
  assert.deepEqual(['government', 'economy', 'security'].map((m) => categoryOf(m, empty, ctx)), ['None', 'None', 'Unpoliced']);
});

test('categories switch off and on, and Toggle all hides all, then shows all', () => {
  const mm = cleanMapMode(null);
  assert.equal(mm.mode, 'default');
  stepMode(mm, 1); stepMode(mm, 1); stepMode(mm, 1); // government
  assert.equal(mm.mode, 'government');
  assert.ok(!modeFiltering(mm));
  setCategory(mm, 'Anarchy'); // flips: off
  assert.deepEqual(mm.hidden.government, ['Anarchy']);
  const other = { id: 'y', cls: 'G', raw: { cls: 'G' }, inhabited: false };
  assert.equal(modeHides(mm, other, ctx), false);
  setCategory(mm, 'None', false);
  assert.equal(modeHides(mm, other, ctx), true, 'the empty systems (government None) hidden');
  setCategory(mm, 'None', true); setCategory(mm, 'Anarchy', true);
  assert.ok(!modeFiltering(mm));
  toggleAll(mm);
  assert.equal(mm.hidden.government.length, GOVERNMENT_LIST.length);
  assert.ok(stars.slice(0, 50).every((s) => modeHides(mm, rec(s), ctx)));
  toggleAll(mm);
  assert.ok(!modeFiltering(mm));
  // each mode keeps its own filter
  stepMode(mm, 1);
  assert.equal(mm.mode, 'security'); assert.ok(!modeFiltering(mm));
  assert.match(modeSummary(setCategory(mm, 'High')), /Security mode, 1 hidden/);
});

test('the panel rows: the picker, Toggle all, each category with its swatch, Apply filter to route', () => {
  const mm = cleanMapMode({ mode: 'economy' });
  const rows = mapModeRows(mm);
  assert.deepEqual(rows.map((r) => r.label).slice(0, 3), ['Mode', 'Toggle all', 'None']);
  assert.equal(rows.at(-1).label, 'Apply filter to route');
  assert.equal(rows.filter((r) => r.swatch).length, ECONOMY_LIST.length);
  assert.equal(mapModeRows(cleanMapMode()).length, 2, 'the default look: the picker and the route switch');
  // choosing rows: a check flips, left and right set it, the route switch is kept per mode
  const cat = rows.find((r) => r.cat === 'Tourism');
  chooseModeRow(mm, cat); assert.equal(mapModeRowState(mm, cat).on, false);
  chooseModeRow(mm, cat, 1); assert.equal(mapModeRowState(mm, cat).on, true);
  const route = rows.at(-1);
  chooseModeRow(mm, route); assert.ok(modeAppliesToRoute(mm));
  chooseModeRow(mm, rows[0], 1); assert.equal(mm.mode, 'government'); assert.ok(!modeAppliesToRoute(mm), 'each mode has its own');
  chooseModeRow(mm, rows[0], -1); assert.ok(modeAppliesToRoute(mm));
  assert.equal(mapModeRowState(mm, rows[0]).text, 'Economy');
});

test('apply filter to route: the planner goes round the systems the mode hides, never the goal', () => {
  const range = 12, jumpFuel = (d) => d / 100;
  const to = stars.filter((s) => { const d = Math.hypot(...s.pos); return d > 30 && d < 40; })[0];
  const from = { id: sol.id, pos: sol.pos, cls: sol.cls };
  const base = plotRoute(seed, from, { id: to.id, pos: to.pos, cls: to.cls }, data.space, { range, fuel: 1, jumpFuel, mode: 'fastest' });
  assert.ok(!base.error && base.stops.length >= 2, 'a route to avoid');
  const hidden = new Set(base.stops.slice(0, -1).map((s) => s.id));
  const around = plotRoute(seed, from, { id: to.id, pos: to.pos, cls: to.cls }, data.space, { range, fuel: 1, jumpFuel, mode: 'fastest', avoid: (s) => hidden.has(s.id) });
  assert.ok(!around.error, around.error);
  assert.equal(around.stops.at(-1).id, to.id);
  assert.ok(around.stops.every((s) => !hidden.has(s.id)), 'none of the hidden systems');
  // the goal itself may be hidden: the route still goes there
  const toGoal = plotRoute(seed, from, { id: to.id, pos: to.pos, cls: to.cls }, data.space, { range, fuel: 1, jumpFuel, mode: 'fastest', avoid: (s) => s.id === to.id });
  assert.equal(toGoal.stops.at(-1).id, to.id);
  // all of a class hidden through a mode's filter, as the map would hand it
  const mm = cleanMapMode({ mode: 'class', hidden: { class: ['M'] }, route: { class: true } });
  const avoid = modeAppliesToRoute(mm) ? (s) => modeHides(mm, rec(s), ctx) : null;
  const noM = plotRoute(seed, from, { id: to.id, pos: to.pos, cls: to.cls }, data.space, { range, fuel: 1, jumpFuel, mode: 'fastest', avoid });
  if (!noM.error) for (const s of noM.stops.slice(0, -1)) assert.notEqual(s.cls, 'M');
  // an impossible filter says so
  const none = plotRoute(seed, from, { id: to.id, pos: to.pos, cls: to.cls }, data.space, { range, fuel: 1, jumpFuel, mode: 'fastest', avoid: () => true });
  assert.match(none.error, /hidden systems/);
});

test('the mode and the DISPLAY switches are kept with the record', () => {
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const p = newProfile();
  for (const k of SHOW_KEYS) assert.equal(showOn(p, k), true, `${k} on by default`);
  // (the sector boundaries and names switches joined the list: src/flight/sectors.js)
  assert.deepEqual(SHOW_KEYS, ['grid', 'regionNames', 'sectors', 'sectorNames', 'constellations', 'navRoute', 'prevRoute', 'missions', 'ships', 'bookmarks']);
  setShowKey(p, 'grid', false); setShowKey(p, 'constellations'); setShowKey(p, 'ships', false); setShowKey(p, 'ships', true);
  p.mapMode = cleanMapMode({ mode: 'security', hidden: { security: ['High', 'Low'] }, route: { security: true } });
  p.visited = { 'real:sol': 1, 'real:sirius': 1 };
  saveProfile(p, storage);
  const q = loadProfile(storage);
  assert.equal(showOn(q, 'grid'), false); assert.equal(showOn(q, 'constellations'), false); assert.equal(showOn(q, 'ships'), true); assert.equal(showOn(q, 'bookmarks'), true);
  assert.deepEqual(cleanMapMode(q.mapMode), { mode: 'security', hidden: { security: ['High', 'Low'] }, route: { security: true } });
  assert.deepEqual(q.visited, p.visited);
  // a damaged record is made whole: unknown modes and categories dropped
  assert.deepEqual(cleanMapMode({ mode: 'nope', hidden: { security: ['High', 'Bogus'], nothing: ['x'] }, route: { security: 1, class: true } }), { mode: 'default', hidden: { security: ['High'] }, route: { class: true } });
});

test('the pilot wires it: the page keys, the route avoidance and the visited records', async () => {
  const { readFileSync } = await import('node:fs');
  const src = ['pilot.js', 'pilot/galaxy-map.js', 'pilot/panel-keys.js'].map((f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'); // (the pilot.js split: the code this reads is in src/ui/pilot/galaxy-map.js, src/ui/pilot/panel-keys.js too)
  assert.match(src, /avoid: routeAvoid\(\)/);
  assert.match(src, /k === 'o' \|\| k === 'i'/);
  assert.match(readFileSync(new URL('../src/flight/continuum.js', import.meta.url), 'utf8'), /\(profile\.visited \|\| \(profile\.visited = \{\}\)\)\[plan\.systemId\] = 1/); // (Continuum: the visit is counted at the jump's switch, continuum.js commitArrival, moved from pilot.js arrive())
});
