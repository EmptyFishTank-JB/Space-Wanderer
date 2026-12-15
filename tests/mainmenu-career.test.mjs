// The main menu's NEW CAREER and SHIP EDITOR (src/ui/mainmenu.js): a new career starts in the Milky Way, the one galaxy;
// and SHIP EDITOR opens the editor's page only when the build has one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startNewCareer } from '../src/ui/mainmenu.js';
import { WORLD_KEY, MW1 } from '../src/space/world.js';

const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('a new career clears the career alone, the settings and the flight\'s world key left, and starts in the Milky Way', () => {
  const s = store({ 'terrarium.mw1.pilot': '{"v":1}', 'terrarium.mw1.flight': '{}', [WORLD_KEY]: MW1, 'terrarium.controls': '{"x":1}' });
  startNewCareer(s);
  assert.equal(s.getItem('terrarium.mw1.pilot'), null);
  assert.equal(s.getItem('terrarium.mw1.flight'), null);
  assert.equal(s.getItem(WORLD_KEY), MW1);
  assert.equal(s.getItem('terrarium.controls'), '{"x":1}', 'the settings kept');
  // a first career (nothing saved): nothing is written, and none is for the old galaxy
  const f = store();
  startNewCareer(f);
  assert.ok(![...f.m.keys()].some((k) => !k.startsWith('terrarium.mw1.')), 'nothing made outside the Milky Way\'s keys');
});

// (the SHIP EDITOR test was removed: the editor page is retired, with editorThere and EDITOR_MISSING)
