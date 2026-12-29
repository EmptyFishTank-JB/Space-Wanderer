// The galaxy map's names in both views (a NAMES toggle), the mark of where you are (a ship icon on a rule under your
// system's name), the colored footprint as the default settled mark, and the faction bubbles (size, groups, toggle).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { namesOf, nameAlpha, hereGlyph, hereGlyphAt, HERE_ICON, bubblesOf, BUBBLES_DEFAULT, bubbleRadius, bubbleDiscs, BUBBLE_MIN, markerOf, MARKERS, MARKER_DEFAULT, drawMarker } from '../src/flight/galview.js';
import { newProfile, saveProfile, loadProfile } from '../src/flight/career.js';

test('names: on by default, in both views; off keeps the pick, the jump, marks and the route named', () => {
  assert.equal(namesOf(undefined), true);
  assert.equal(namesOf(false), false);
  const plain = {}, on = { names: true, mw: false, realistic: true }, off = { ...on, names: false };
  assert.equal(nameAlpha(plain, on), 1, 'the realistic view names an ordinary system as the standard one does');
  assert.equal(nameAlpha(plain, { ...on, realistic: false }), 1);
  assert.equal(nameAlpha(plain, off), 0);
  for (const k of ['sel', 'jump', 'mark', 'onRoute']) assert.equal(nameAlpha({ [k]: true }, off), 1, k);
  // the Milky Way's: by where the spec writes them
  assert.equal(nameAlpha({ labelA: 0.4 }, { names: true, mw: true, lmA: 0, realistic: true }), 0.4);
  assert.equal(nameAlpha({ labelA: 0.4 }, { names: false, mw: true, lmA: 0 }), 0);
});

test('names and bubbles are kept with the record', () => {
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const p = newProfile();
  assert.equal(namesOf(p.galNames), true); assert.equal(bubblesOf(p.galBubbles), BUBBLES_DEFAULT);
  p.galNames = false; p.galBubbles = !BUBBLES_DEFAULT;
  saveProfile(p, storage);
  const q = loadProfile(storage);
  assert.equal(namesOf(q.galNames), false); assert.equal(bubblesOf(q.galBubbles), !BUBBLES_DEFAULT);
});

test("the mark of where you are: the ship icon on the left end of a rule under the system's name", () => {
  const g = hereGlyph(40);
  assert.deepEqual(g.text, [8, 0]);
  assert.equal(g.icon.length, HERE_ICON.join('').split('#').length - 1);
  assert.ok(g.icon.every(([x, y]) => x >= 0 && x < 6 && y >= 2 && y < 7), 'the icon sits on the rule, left of the name');
  const xs = g.rule.filter(([, y]) => y === 8).map(([x]) => x);
  assert.equal(Math.min(...xs), 0, 'the rule starts at the icon');
  assert.equal(Math.max(...xs), 8 + 40, 'and runs to the name\'s end');
  assert.ok([...g.icon, ...g.rule, ...g.shadow].every(([x, y]) => x >= 0 && x < g.w && y >= 0 && y < g.h), 'all inside its box');
  // placed off the stem and kept in the window
  const view = { w: 200, h: 150, top: 14 };
  const [ax, ay] = hereGlyphAt(50, 80, g, true, view), [bx, by] = hereGlyphAt(50, 80, g, false, view);
  assert.ok(ay + g.h < 80 && by > 80, 'above when the stem runs down, below when it runs up');
  assert.ok(ax > 50 && bx > 50, 'beside the dot, not on its stem');
  const [ex, ey] = hereGlyphAt(195, 2, g, true, view);
  assert.ok(ex + g.w <= view.w && ey >= view.top, 'kept inside');
});

test('the default settled mark is the colored footprint, with nothing beside a star that has no stem', () => {
  assert.equal(MARKER_DEFAULT, 'foot');
  assert.equal(markerOf(undefined), 'foot');
  for (const m of MARKERS) assert.equal(markerOf(m.id), m.id, 'every other option stays');
  assert.deepEqual(MARKERS.map((m) => m.id).sort(), ['dots', 'foot', 'halo', 'off', 'ring', 'slow', 'station', 'tick']); // (Off is the settled mark's switch)
  const px = []; drawMarker({ px: (...a) => px.push(a), line() {} }, 'foot', { inhabited: true, reach: true }, { x: 10, y: 10 }, null, [1, 2, 3], 0, 0, 1);
  assert.equal(px.length, 0);
});

test('bubbles: radius by population on a compressed scale, one group per faction, culled off the window', () => {
  assert.equal(bubbleRadius(0), BUBBLE_MIN); assert.equal(bubbleRadius(500), BUBBLE_MIN);
  assert.ok(bubbleRadius(1e6) > bubbleRadius(1e4) && bubbleRadius(1e10) > bubbleRadius(1e6));
  assert.ok(bubbleRadius(1e10) < 3 * bubbleRadius(1e3) * 3, 'compressed: seven decades of people, a few light-years of radius');
  assert.ok(bubbleRadius(1e10) / bubbleRadius(1e3) < 8);
  const proj = (p) => ({ x: p[0], y: p[1], z: 10 }), view = { w: 200, h: 150, top: 14 };
  const items = [{ pos: [50, 50, 0], faction: 'meridian', pop: 1e6 }, { pos: [60, 55, 0], faction: 'meridian', pop: 1e9 }, { pos: [100, 80, 0], faction: 'hale', pop: 0 }, { pos: [900, 80, 0], faction: 'hale', pop: 1e9 }, { pos: [100, 80, 0], faction: null, pop: 1e9 }];
  const g = bubbleDiscs(items, proj, 184, view);
  assert.equal(g.meridian.length, 2); assert.equal(g.hale.length, 1, 'off the window, left out; no faction, none');
  assert.ok(g.meridian[1].r > g.meridian[0].r, 'the more people, the bigger');
  assert.ok(Math.abs(g.hale[0].r - (184 * BUBBLE_MIN) / 10) < 1e-9, 'scaled by distance: focal length over depth');
  assert.deepEqual(bubbleDiscs(items, () => null, 184, view), {});
});

test('the filter panel has the NAMES and the FACTION BUBBLES rows in its VIEW group, and the pad\'s Y combos come before the side panels', () => {
  const src = ['pilot.js', 'pilot/galaxy-map.js', 'pilot/panel-keys.js'].map((f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'); // (the pilot.js split: the code this reads is in src/ui/pilot/galaxy-map.js, src/ui/pilot/panel-keys.js too)
  // (the rows moved to the DISPLAY page of the filter panels: the view rows, the bubbles among them, and the names with the switches)
  assert.match(src, /DISPLAY_ROWS = \[VIEW_ROW, BUBBLES_ROW,/);
  assert.match(src, /label: 'System names', kind: 'check', group: 'DISPLAY'/);
  assert.match(src, /label: 'Faction territory', kind: 'check', group: 'VIEW'/); // (renamed 2026-12-29 with the bubble view removed: the row turns the territory haze on and off)
  const pad = src.slice(src.indexOf("if (pl.panel && pl.panel.kind === 'galaxy') {\n      if (pl.panel.search) return pl.searchPad();")); // (the pilot.js split: padButtons, in src/ui/pilot/panel-keys.js, reaches the panel through pl)
  const at = (s) => pad.indexOf(s);
  for (const id of ["ctap('map.search')", "ctap('map.sysmap')", "ctap('map.clearRoute')", "ctap('map.bookmarks')", "ctap('map.view')"]) assert.ok(at(id) > 0 && at(id) < at('if (pl.panel.rs) {'), `${id} before the route settings' and the filters' own steps`); // (the pilot.js split: pl.panel, as above)
});
