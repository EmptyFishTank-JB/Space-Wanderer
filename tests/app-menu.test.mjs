// The main menu's items that appear only where they apply (src/ui/mainmenu.js): RESTART TO UPDATE, INSTALL APP, EXIT, and
// SAVE DATA's STORAGE line. With nothing to offer the pages are exactly what they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newMenu, menuItems, menuKey, menuBoxes, LAYOUT, devMissing, DEV_PAGES, UPDATE_NOTICE } from '../src/ui/mainmenu.js';
import { textWidth } from '../src/render/gfx.js';

const ids = (m) => menuItems(m).map((x) => x.id);

test('nothing to offer: the pages are as they were', () => {
  assert.deepEqual(ids(newMenu()), ['continue', 'newCareer', 'options', 'developer']);
  const m = newMenu(); m.page = 'savedata';
  assert.deepEqual(ids(m), ['export', 'import', 'back']);
});

test('RESTART TO UPDATE follows CONTINUE; INSTALL APP and EXIT close the list; each is read live', () => {
  const has = { update: false, install: false, exit: false };
  const m = newMenu({ has });
  has.update = true; has.install = true; has.exit = true;
  assert.deepEqual(ids(m), ['continue', 'update', 'newCareer', 'options', 'developer', 'install', 'exit']);
  has.install = false; assert.ok(!ids(m).includes('install'));
  const last = menuBoxes(m).at(-1);
  assert.ok(last[1] + last[3] <= 166, 'the longest main page clears the foot');
  m.sel = 1; assert.equal(menuKey(m, 'Enter'), 'update');
  m.sel = ids(m).indexOf('exit'); assert.equal(menuKey(m, 'Enter'), 'exit');
  for (const it of menuItems(m)) assert.ok(textWidth(it.label) <= LAYOUT.w - 4, `${it.label} fits its box`);
  assert.ok(textWidth(UPDATE_NOTICE) <= 320 - 2 * LAYOUT.x, 'the notice fits the foot');
});

test('SAVE DATA gets a STORAGE line before BACK where the platform has the notion; choosing it is an action', () => {
  const m = newMenu({ has: { storage: true } }); m.page = 'savedata';
  assert.deepEqual(ids(m), ['export', 'import', 'storage', 'back']);
  m.sel = 2; assert.equal(menuKey(m, 'Enter'), 'storage');
  m.sel = 3; menuKey(m, 'Enter'); assert.equal(m.page, 'options', 'BACK still goes back');
});

test('a developer page offline says it needs a connection', () => {
  const pg = DEV_PAGES[0];
  assert.equal(devMissing(pg, true), `${pg.label} NEEDS A CONNECTION`);
  assert.match(devMissing(pg), /ISN'T IN THIS BUILD YET/);
});
