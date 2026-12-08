// The main menu's NEW CAREER and SHIP EDITOR (src/ui/mainmenu.js): a new career starts in the galaxy it was asked in,
// the old galaxy's too when its career is from before there was a choice (no world key); and SHIP EDITOR opens the
// editor's page only when the build has one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startNewCareer, editorThere, EDITOR_MISSING } from '../src/ui/mainmenu.js';
import { chosenWorld, WORLD_KEY, MW1 } from '../src/space/world.js';
import { textWidth } from '../src/render/gfx.js';

const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('an old-galaxy career with no world key, cleared, still resolves to the old galaxy', () => {
  const s = store({ 'terrarium.pilot': '{"v":1}', 'terrarium.flight': '{"seed":2564289125}', 'terrarium.controls': '{"x":1}' });
  const w = chosenWorld(s);
  assert.equal(w, 'legacy', 'played in the old galaxy because its saves are there');
  startNewCareer(s, w);
  assert.equal(s.getItem('terrarium.pilot'), null);
  assert.equal(s.getItem('terrarium.flight'), null);
  assert.equal(chosenWorld(s), 'legacy', 'the next load starts the new career in the old galaxy, not the Milky Way');
  assert.equal(s.getItem(WORLD_KEY), 'legacy');
  assert.equal(s.getItem('terrarium.controls'), '{"x":1}', 'the settings kept');
  assert.ok(![...s.m.keys()].some((k) => k.startsWith('terrarium.mw1.')), 'nothing made in the Milky Way');
});

test('a Milky Way career, cleared: the Milky Way still, the old galaxy\'s career kept for coming back to', () => {
  const s = store({ 'terrarium.pilot': '{"v":1}', 'terrarium.flight': '{}', [WORLD_KEY]: MW1, 'terrarium.mw1.pilot': '{"v":1}', 'terrarium.mw1.flight': '{}' });
  startNewCareer(s, chosenWorld(s));
  assert.equal(s.getItem('terrarium.mw1.pilot'), null);
  assert.equal(s.getItem('terrarium.mw1.flight'), null);
  assert.equal(chosenWorld(s), MW1);
  assert.equal(s.getItem('terrarium.pilot'), '{"v":1}');
  assert.equal(s.getItem('terrarium.flight'), '{}');
  // a first career in the Milky Way (nothing saved, no world key): pinned there too
  const f = store({ 'terrarium.mw1.pilot': '{"v":1}' });
  startNewCareer(f, chosenWorld(f));
  assert.equal(chosenWorld(f), MW1);
  assert.equal(f.getItem(WORLD_KEY), MW1);
});

test('SHIP EDITOR: the page opened only when it is there; a note fitting the picture otherwise', () => {
  for (const st of [200, 204, 301, 304, 405, 501]) assert.equal(editorThere(st), true, `${st}`);
  for (const st of [0, 404, 403, 410, 500, 503]) assert.equal(editorThere(st), false, `${st}`);
  // the note is shown at the menu's foot, from x 18 on the 320-pixel picture
  assert.ok(textWidth(EDITOR_MISSING) <= 320 - 18 * 2, `${textWidth(EDITOR_MISSING)} px`);
  assert.equal(EDITOR_MISSING, EDITOR_MISSING.toUpperCase());
});
