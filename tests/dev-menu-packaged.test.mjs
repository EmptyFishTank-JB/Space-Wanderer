// A packaged desktop build ships no developer pages, so its main menu has no DEVELOPER item (the user's call).
import test from 'node:test';
import assert from 'node:assert/strict';
import { newMenu, menuItems } from '../src/ui/mainmenu.js';
import { createWebPlatform, createElectronPlatform } from '../src/platform.js';

const ids = (has) => menuItems(newMenu({ has })).map((it) => it.id);

test('the DEVELOPER item shows unless the build says it has no dev pages', () => {
  assert.ok(ids({}).includes('developer'), 'by default');
  assert.ok(ids({ dev: true }).includes('developer'));
  assert.ok(!ids({ dev: false }).includes('developer'), 'hidden in a packaged build');
});

test('the browser has the dev pages; Electron asks the shell', () => {
  assert.equal(createWebPlatform({ location: { search: '' } }).hasDevPages(), true);
  const store = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: () => 0 };
  const api = (dev) => ({ storage: store, fullscreen: { get: async () => false, set: async () => false }, quit() {}, devPages: () => dev });
  assert.equal(createElectronPlatform(api(false), {}).hasDevPages(), false);
  assert.equal(createElectronPlatform(api(true), {}).hasDevPages(), true);
});
