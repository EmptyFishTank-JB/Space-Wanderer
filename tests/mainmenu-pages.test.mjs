// The main menu's reorganized pages (src/ui/mainmenu.js): CONTINUE, NEW CAREER, OPTIONS and DEVELOPER on top; OPTIONS
// (AUDIO, VIDEO, GAME, CONTROLS, SAVE DATA, FULLSCREEN, BACK), the same in the pause menu; SAVE DATA (the progress
// export and import); DEVELOPER (the developer pages, each with a line, BACK). And where the old general options' rows
// went (src/flight/panels.js: OPTION_ROWS for GAME, VIDEO_ROWS for VIDEO).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import {
  MAIN, OPTIONS, SAVEDATA, DEVELOPER, DEV_PAGES, PAGE_TITLES, LAYOUT, pageLayout, devPage, devMissing,
  pageThere, pickedDevPage, newMenu, menuItems, menuKey, menuClick, menuBoxes, menuAt,
} from '../src/ui/mainmenu.js';
import { OPTION_ROWS, VIDEO_ROWS, GRAPHICS_ROWS, drawOptions, drawGraphics } from '../src/flight/panels.js';
import { GLYPHS, WIDE_GLYPHS, textWidth } from '../src/render/gfx.js';

const ids = (m) => menuItems(m).map((it) => it.id);
const go = (m, ...path) => { for (const k of path) { const r = menuKey(m, k); if (r) return r; } return null; };
/** The menu on a page by picking items by id from the main page (Enter on each). */
function open(m, ...pick) {
  let r = null;
  for (const id of pick) { m.sel = ids(m).indexOf(id); assert.ok(m.sel >= 0, `${id} on ${m.page}`); r = menuKey(m, 'Enter'); }
  return r;
}

test('the top level: CONTINUE, NEW CAREER, OPTIONS, DEVELOPER; nothing else', () => {
  assert.deepEqual(MAIN.map((x) => x.label), ['CONTINUE', 'NEW CAREER', 'OPTIONS', 'DEVELOPER']);
  for (const gone of ['editor', 'export', 'import']) assert.ok(!ids(newMenu()).includes(gone), `${gone} is not on the main page`);
});

test('OPTIONS: AUDIO, VIDEO, GAME, CONTROLS, SAVE DATA, FULLSCREEN, BACK; each screen is an action, SAVE DATA a page', () => {
  assert.deepEqual(OPTIONS.map((x) => x.label), ['AUDIO', 'VIDEO', 'GAME', 'CONTROLS', 'SAVE DATA', 'FULLSCREEN', 'BACK']);
  const m = newMenu();
  assert.equal(open(m, 'options'), null);
  assert.equal(m.page, 'options');
  for (const [id, act] of [['audio', 'audio'], ['video', 'video'], ['game', 'game'], ['controls', 'controls'], ['fullscreen', 'fullscreen']]) {
    assert.equal(open(m, id), act); assert.equal(m.page, 'options', `${id} comes back to the options`);
  }
  assert.equal(open(m, 'savedata'), null); assert.equal(m.page, 'savedata');
  assert.deepEqual(ids(m), ['export', 'import', 'back']);
  assert.equal(open(m, 'export'), 'export'); assert.equal(open(m, 'import'), 'import');
  assert.equal(m.page, 'savedata', 'an export leaves the page as it is');
  // BACK (or Escape) from SAVE DATA to OPTIONS on SAVE DATA, from there to the main page on OPTIONS
  assert.equal(open(m, 'back'), null);
  assert.equal(m.page, 'options'); assert.equal(menuItems(m)[m.sel].id, 'savedata');
  go(m, 'Escape');
  assert.equal(m.page, 'main'); assert.equal(menuItems(m)[m.sel].id, 'options');
  // from the main menu, Escape on the main page does nothing
  assert.equal(go(m, 'Escape'), null); assert.equal(m.page, 'main');
});

test('the pause menu\'s options are the same pages, rooted at OPTIONS: BACK there leaves', () => {
  const m = newMenu({ root: 'options' });
  assert.equal(m.page, 'options');
  assert.deepEqual(ids(m), OPTIONS.map((x) => x.id));
  assert.equal(open(m, 'audio'), 'audio');
  assert.equal(open(m, 'savedata'), null); assert.equal(m.page, 'savedata');
  assert.equal(go(m, 'Escape'), null); assert.equal(m.page, 'options');
  assert.equal(go(m, 'Backspace'), 'leave');
  assert.equal(open(m, 'back'), 'leave');
  // (and the main menu's own root never says leave)
  assert.equal(go(newMenu(), 'Escape'), null);
});

test('DEVELOPER: speeder racing, the audio tests and the pages that remain, then BACK; each with a line', () => {
  assert.deepEqual(DEV_PAGES.map((p) => p.url), [
    'dev/speeder.html', // (SPEEDER RACING, added at the top)
    'dev/audio.html', 'dev/fauna-calls.html', 'dev/aliens.html', 'dev/gpu-parity.html', // (the feed gallery, ship tester, ocean preview and ship layout pages are retired)
    'dev/benchmark.html', // (the benchmark page, appended to the developer list)
    'dev/score-generator.html', // (the score generator's page, appended: the developer pages are listed in the menu)
  ]);
  assert.deepEqual(DEV_PAGES.slice(0, 2).map((p) => p.label), ['SPEEDER RACING', 'AUDIO TESTS']); // (was AUDIO TESTS, FEED GALLERY)
  assert.equal(DEVELOPER.length, DEV_PAGES.length + 6); // (GRAPHICS BACKEND added: the ANGLE backend pick, electron/backend.js)
  // was + 5: // (+ RETRY SKIPPED GPU (the GPU passes left on the processor as too slow: prepared again), then: + RUN BENCHMARK (the in-game benchmark, src/bench/), GPU DIAGNOSTICS (src/render/gpu/diagnostics.js: the file a player sends when the GPU freezes), MENU SCENES, then BACK: was + 3)
  assert.equal(DEVELOPER[DEVELOPER.length - 1].id, 'back');
  assert.equal(new Set(DEVELOPER.map((x) => x.id)).size, DEVELOPER.length);
  for (const p of DEV_PAGES) {
    assert.ok(p.desc && p.desc.length <= 38, `${p.label}: a line of 38 columns at most`);
    for (const ch of `${p.label}${p.desc}${devMissing(p)}`) assert.ok(GLYPHS[ch] || WIDE_GLYPHS[ch], `"${ch}" in ${p.label}'s words`);
    assert.equal(devPage(p.id), p);
    // the pages the repository has are where the menu says (the editor's and the audio tests' come from other branches)
    if (!['audioTests'].includes(p.id)) assert.ok(existsSync(new URL(`../${p.url}${p.url.endsWith('/') ? 'index.html' : ''}`, import.meta.url)), p.url);
  }
  // (the devMissing check for the retired editor page was removed)
  assert.equal(devMissing(devPage('audioTests')), 'AUDIO TESTS ISN\'T IN THIS BUILD YET');
  const m = newMenu();
  assert.equal(open(m, 'developer'), null); assert.equal(m.page, 'developer');
  assert.equal(PAGE_TITLES.developer, 'DEVELOPER');
  // choosing a page returns its id; the page stays
  for (const p of DEV_PAGES) { assert.equal(open(m, p.id), p.id, p.id); assert.equal(m.page, 'developer'); assert.equal(pickedDevPage(m), p); }
  m.sel = ids(m).indexOf('back'); assert.equal(pickedDevPage(m), null, 'BACK is no page');
  assert.equal(open(m, 'back'), null);
  assert.equal(m.page, 'main'); assert.equal(menuItems(m)[m.sel].id, 'developer');
  assert.equal(pickedDevPage(m), null, 'not on the page');
  // Escape goes back too
  open(m, 'developer'); go(m, 'Escape'); assert.equal(m.page, 'main');
});

test('is the page there: 2xx and 3xx are, a refused HEAD gets the benefit of the doubt, 404 and no answer are not', () => {
  for (const ok of [200, 204, 301, 304, 405, 501]) assert.equal(pageThere(ok), true, String(ok));
  for (const no of [0, 404, 403, 500, 503]) assert.equal(pageThere(no), false, String(no));
  // (the editorThere alias was removed with the editor)
});

test('every page\'s boxes fit the picture, the words and the foot; the developer page is set tighter', () => {
  assert.deepEqual(pageLayout({ page: 'main' }), { y0: LAYOUT.y0, row: LAYOUT.row });
  assert.ok(pageLayout({ page: 'developer' }).row < LAYOUT.row);
  for (const page of ['main', 'options', 'savedata', 'developer', 'confirm']) {
    const m = { ...newMenu(), page }, boxes = menuBoxes(m), items = menuItems(m), L = pageLayout(m);
    assert.equal(boxes.length, items.length);
    boxes.forEach((b, i) => {
      assert.ok(b[0] >= 0 && b[1] >= 0 && b[0] + b[2] <= 320 && b[1] + b[3] <= 180, `${page} ${i} on the picture`);
      assert.ok(b[3] >= 6, 'tall enough for the letters'); // (6: the developer page's twelve rows are 8 apart, as the scenes list's are 6 tall)
      assert.ok(textWidth(items[i].label) + 8 <= b[2], `${items[i].label} fits its box`);
      assert.equal(menuAt(m, b[0] + b[2] / 2, b[1] + b[3] / 2), i);
      if (i) assert.ok(b[1] >= boxes[i - 1][1] + boxes[i - 1][3], 'no two overlap');
    });
    const last = boxes[boxes.length - 1];
    assert.ok(boxes.every((b) => b[0] + b[2] < 140 && b[1] > LAYOUT.titleY + 40), 'under the name, left of the station');
    // the foot: a description (the developer page's) or a note, from descY down two lines
    assert.ok(last[1] + last[3] <= (page === 'developer' ? LAYOUT.descY : 166), `${page}: clear of the foot`);
    assert.ok(L.y0 - 12 > LAYOUT.titleY + 36, `${page}: its heading is under the name's rule`);
  }
  assert.ok(LAYOUT.descY + 8 + 5 <= 180, 'a note under the description is on the picture');
  // a click on a developer page's item chooses it
  const m = { ...newMenu(), page: 'developer' };
  assert.equal(menuClick(m, 2), 'faunaCalls'); // (item 2: was the ship tester's, retired; SPEEDER RACING and AUDIO TESTS come before it)
});

test('the old general options\' rows: UI SIZE, SCREEN and FPS COUNTER went to VIDEO, the rest stay on GAME', () => {
  const game = OPTION_ROWS.map((r) => r.id);
  for (const moved of ['uiSize', 'screen', 'fps']) { assert.ok(!game.includes(moved), `${moved} left GAME`); assert.equal(VIDEO_ROWS.filter((id) => id === moved).length, 1, `${moved} is on VIDEO`); }
  assert.deepEqual(game, ['buttons', 'padLayout', 'stickResponse', 'invertWalk', 'invertFly', 'invertFlyX', 'invertLookX', 'invertLookY', 'reticle', 'hints', 'invertChaseX', 'invertChaseY', 'raceMap', 'raceDifficulty', 'rumble', 'triggerRumble', 'testRumble', 'version', 'back']); // (hints: the HINTS row, the idle next-action line, landing feedback; raceMap: the speeder's minimap, 2D, 3D or AUTO; raceDifficulty: the rivals' skill, EASY, NORMAL or HARD; rumble, triggerRumble, testRumble: the controller's rumble settings, src/ui/haptics.js; padLayout, stickResponse: the pad's layout check and STICK RESPONSE, src/ui/controls.js)
  // VIDEO: the graphics' own rows, the display's three before the renderer rows, the preset first and back last
  assert.equal(VIDEO_ROWS.length, GRAPHICS_ROWS.length + 6); // (+6: the HUD STYLE row joined the display's rows; and RUN BENCHMARK (src/bench/) sits before the note row; and FIELD OF VIEW (src/render/fov.js) opens the display's rows)
  assert.equal(VIDEO_ROWS[0], 'preset'); assert.equal(VIDEO_ROWS[VIDEO_ROWS.length - 1], 'back');
  const i = VIDEO_ROWS.indexOf('uiSize');
  assert.deepEqual(VIDEO_ROWS.slice(i, i + 5), ['uiSize', 'screen', 'fps', 'hudStyle', 'renderer']); // (hudStyle: the HUD STYLE row, after the FPS counter)
  assert.deepEqual(VIDEO_ROWS.filter((id) => !['fov', 'uiSize', 'screen', 'fps', 'hudStyle', 'bench'].includes(id)), GRAPHICS_ROWS); // ('fov': the FIELD OF VIEW row, the display's too) // (hudStyle is the display's too; 'bench' is the in-game benchmark's row, src/bench/)
});

test('the screens draw on their own rows: GAME (default), AUDIO\'s sliders, VIDEO\'s list with its own title', () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (t, k) => (k === 'canvas' ? {} : (...a) => { calls.push([k, ...a]); }), set: () => true });
  const rows = [{ id: 'master', label: 'MASTER' }, { id: 'mute', label: 'MUTE' }, { id: 'back', label: 'BACK' }];
  const boxes = drawOptions(ctx, { title: 'AUDIO', rows, sel: 0, values: { master: { slider: 0.5, text: '50%' }, mute: false }, notes: { master: 'EVERYTHING AT ONCE' } });
  assert.deepEqual(boxes.map((b) => b.id), ['master', 'mute', 'back']);
  assert.ok(boxes[0].slider && boxes[0].slider[1] > boxes[0].slider[0], 'the slider has its track\'s ends');
  assert.ok(!boxes[1].slider && !boxes[2].slider);
  for (const b of boxes) assert.ok(b[1] >= 0 && b[1] + b[3] <= 180);
  const game = drawOptions(ctx, { sel: 0, values: {} });
  assert.deepEqual(game.map((b) => b.id), OPTION_ROWS.map((r) => r.id));
  const rowsOf = Object.fromEntries(VIDEO_ROWS.map((id) => [id, { label: id.toUpperCase(), value: 'X', note: 'N' }]));
  const video = drawGraphics(ctx, { sel: 0, rows: rowsOf, ids: VIDEO_ROWS, title: 'VIDEO' });
  assert.deepEqual(video.filter((b) => b[3] > 0).map((b) => b.id).slice(0, 3), VIDEO_ROWS.slice(0, 3));
  assert.equal(video.length, VIDEO_ROWS.length);
});
