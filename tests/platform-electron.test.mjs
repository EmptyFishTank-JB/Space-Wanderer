// The Electron backend of src/platform.js: chosen only when window.electronAPI exists, saves through its store,
// the Steam hooks safe without Steam, and the browser path unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElectronPlatform, createWebPlatform, detectPlatform } from '../src/platform.js';

const fakeStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
function fakeApi({ steam = false } = {}) {
  const disk = fakeStore(), calls = { quit: 0, fs: [], ach: [], cloud: {} };
  let full = false;
  return {
    calls, disk,
    api: {
      storage: { getItem: (k) => disk.getItem(k), setItem: (k, v) => disk.setItem(k, v), removeItem: (k) => disk.removeItem(k), key: (i) => disk.key(i), length: () => disk.length },
      fullscreen: { get: async () => full, set: async (on) => { full = on; calls.fs.push(on); return on; } },
      quit: () => { calls.quit++; },
      steam: {
        status: async () => ({ available: steam }),
        unlockAchievement: async (id) => { calls.ach.push(id); return true; },
        cloudWrite: async (n, t) => { calls.cloud[n] = t; return true; },
        cloudRead: async (n) => (n in calls.cloud ? calls.cloud[n] : null),
      },
    },
  };
}
const webEnv = () => ({ localStorage: fakeStore(), navigator: {}, document: { documentElement: {}, addEventListener() {} }, window: { addEventListener() {}, matchMedia: () => ({ matches: false }), location: { search: '', hostname: 'x.github.io' }, close() {} } });

test('detectPlatform picks Electron only when electronAPI exists', () => {
  const env = webEnv();
  assert.equal(detectPlatform(env).name, 'web');
  assert.equal(detectPlatform({ ...env, window: { ...env.window, electronAPI: {} } }).name, 'web', 'an API without a store is not ours');
  const { api } = fakeApi();
  assert.equal(detectPlatform({ ...env, window: { ...env.window, electronAPI: api } }).name, 'electron');
});

test('saves round-trip through the electronAPI store', () => {
  const { api, disk } = fakeApi();
  const p = createElectronPlatform(api, webEnv());
  assert.equal(p.storage.getItem('save'), null);
  p.storage.setItem('save', '{"a":1}'); p.storage.setItem('b', 2);
  assert.equal(p.storage.getItem('save'), '{"a":1}');
  assert.equal(disk.getItem('b'), '2');
  assert.equal(p.storage.length, 2); assert.equal(p.storage.key(0), 'save');
  p.storage.removeItem('save');
  assert.equal(p.storage.getItem('save'), null);
});

test('fullscreen and quit go to the shell; quit is offered only there', async () => {
  const { api, calls } = fakeApi();
  const p = createElectronPlatform(api, webEnv());
  assert.equal(p.canQuit(), true); assert.equal(createWebPlatform(webEnv()).canQuit(), false);
  assert.equal(await p.toggleFullscreen(), 'on'); assert.equal(p.isFullscreen(), true);
  assert.equal(await p.toggleFullscreen(), 'off'); assert.deepEqual(calls.fs, [true, false]);
  p.quit(); assert.equal(calls.quit, 1);
});

test('the Steam hooks are safe no-ops without Steam, and work once it is up', async () => {
  const off = fakeApi({ steam: false });
  const p = createElectronPlatform(off.api, webEnv());
  await p.steam.refresh();
  assert.equal(p.steam.available(), false);
  assert.equal(await p.steam.unlockAchievement('FIRST_LANDING'), false);
  assert.equal(await p.steam.cloudSave('s', 'x'), false);
  assert.equal(await p.steam.cloudLoad('s'), null);
  assert.deepEqual(off.calls.ach, []);
  const bare = createElectronPlatform({ storage: fakeStore() }, webEnv()); // (a shell with no steam door at all)
  assert.equal(await bare.steam.unlockAchievement('x'), false);
  const web = detectPlatform(webEnv());
  assert.equal(await web.steam.unlockAchievement('x'), false); assert.equal(await web.steam.cloudLoad('x'), null); assert.equal(web.steam.available(), false);
  const on = fakeApi({ steam: true });
  const q = createElectronPlatform(on.api, webEnv());
  assert.equal(await q.steam.refresh(), true);
  assert.equal(await q.steam.unlockAchievement('FIRST_LANDING'), true); assert.deepEqual(on.calls.ach, ['FIRST_LANDING']);
  await q.steam.cloudSave('slot1', 'data'); assert.equal(await q.steam.cloudLoad('slot1'), 'data');
});

test('the browser path is unchanged: localStorage, no quit, the service worker start', async () => {
  const env = webEnv();
  const p = detectPlatform(env);
  assert.equal(p.name, 'web');
  p.storage.setItem('k', 'v'); assert.equal(env.localStorage.getItem('k'), 'v');
  assert.equal(p.canQuit(), false); assert.equal(p.canInstall(), false);
  assert.equal(await p.start(), null); // (no serviceWorker in this env)
});

// F11 (or the OS) changes the window's full screen without the page asking: the shell's onChange keeps isFullscreen() right and notifies onChange.
test('the shell reports full screen changes it made itself (F11)', async () => {
  const { api } = fakeApi();
  let push = null;
  api.fullscreen.onChange = (fn) => { push = fn; return () => { push = null; }; };
  const p = createElectronPlatform(api, webEnv());
  let n = 0; p.onChange(() => { n++; });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(p.isFullscreen(), false);
  push(true); assert.equal(p.isFullscreen(), true); assert.equal(n, 1);
  push(false); assert.equal(p.isFullscreen(), false); assert.equal(n, 2);
  assert.equal(await p.toggleFullscreen(), 'on'); // (the toggle still works from the reported state)
});
