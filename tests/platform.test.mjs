// The platform adapter (src/platform.js): storage that asks for persistent storage after the first save, install,
// fullscreen and update, against fake browser globals; and the developer pages' way back (dev/backbar.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWebPlatform, isLoopbackHost } from '../src/platform.js';
import { gameUrl } from '../dev/backbar.js';

const fakeStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i], get length() { return m.size; } }; };
function fakeEnv({ granted = true, display = null, install = false } = {}) {
  const calls = { persist: 0 }, handlers = {};
  const env = {
    localStorage: fakeStore(),
    navigator: { storage: { persist: async () => { calls.persist++; return granted; }, persisted: async () => granted } },
    document: { documentElement: {}, addEventListener() {} },
    window: { addEventListener: (t, fn) => { handlers[t] = fn; }, matchMedia: (q) => ({ matches: display && q.includes(display) }), location: { search: '', hostname: 'example.github.io' }, close() { calls.closed = true; } },
  };
  env.window.document = env.document;
  return { env, calls, handlers };
}

test('the first save asks the browser for persistent storage, once, and the status is there to read', async () => {
  const { env, calls } = fakeEnv();
  const p = createWebPlatform(env);
  assert.equal(calls.persist, 0, 'nothing asked before a save');
  assert.equal(p.storage.getItem('a'), null);
  p.storage.setItem('a', '1'); p.storage.setItem('b', '2'); p.storage.setItem('c', '3');
  assert.equal(p.storage.getItem('b'), '2');
  assert.equal(calls.persist, 1, 'once');
  assert.equal(await p.persisted(), true);
  assert.equal(p.canPersist(), true);
  const none = createWebPlatform({ ...env, navigator: {} });
  assert.equal(none.canPersist(), false); assert.equal(await none.persisted(), null);
  assert.equal(await createWebPlatform(fakeEnv({ granted: false }).env).persisted(), false);
});

test('storage falls back to memory where localStorage is blocked', () => {
  const { env } = fakeEnv();
  env.localStorage = { setItem() { throw new Error('blocked'); }, removeItem() {}, getItem() { return null; } };
  const s = createWebPlatform(env).storage;
  s.setItem('k', 'v'); assert.equal(s.getItem('k'), 'v');
});

test('install: offered only when the browser fires beforeinstallprompt and the app is not already installed; EXIT only where quitting is real', async () => {
  const { env, handlers } = fakeEnv();
  const p = createWebPlatform(env), seen = [];
  p.onChange(() => seen.push(p.canInstall()));
  assert.equal(p.canInstall(), false);
  let prevented = false, prompted = false;
  handlers.beforeinstallprompt({ preventDefault() { prevented = true; }, prompt: async () => { prompted = true; }, userChoice: Promise.resolve({ outcome: 'accepted' }) });
  assert.ok(prevented); assert.equal(p.canInstall(), true); assert.deepEqual(seen, [true]);
  assert.equal(await p.promptInstall(), 'accepted'); assert.ok(prompted);
  assert.equal(p.canInstall(), false, 'the prompt is used once');
  assert.equal(await p.promptInstall(), 'unavailable');
  for (const mode of ['standalone', 'fullscreen']) {
    const e = fakeEnv({ display: mode }), q = createWebPlatform(e.env);
    e.handlers.beforeinstallprompt({ preventDefault() {}, prompt: async () => {}, userChoice: Promise.resolve({}) });
    assert.equal(q.isInstalled(), true, mode); assert.equal(q.canInstall(), false, `hidden when installed (${mode})`);
  }
  assert.equal(p.canQuit(), false);
  p.quit();
});

test('fullscreen goes in, comes out, and reports a refusal or a missing API', async () => {
  const { env } = fakeEnv();
  const p = createWebPlatform(env), de = env.document.documentElement;
  de.requestFullscreen = async () => { env.document.fullscreenElement = de; };
  env.document.exitFullscreen = async () => { env.document.fullscreenElement = null; };
  assert.equal(await p.toggleFullscreen(), 'on'); assert.equal(p.isFullscreen(), true);
  assert.equal(await p.toggleFullscreen(), 'off'); assert.equal(p.isFullscreen(), false);
  de.requestFullscreen = async () => { throw new Error('needs a gesture'); };
  assert.equal(await p.toggleFullscreen(), 'denied');
  delete de.requestFullscreen;
  assert.equal(await p.toggleFullscreen(), 'unsupported');
});

test('the service worker stays off on a developer\'s own machine unless asked', () => {
  for (const h of ['localhost', '127.0.0.1', '[::1]', 'dev.localhost']) assert.equal(isLoopbackHost(h), true, h);
  for (const h of ['emptyfishtank-jb.github.io', 'example.com', '']) assert.equal(isLoopbackHost(h), false, h);
});

test('BACK TO GAME goes to the game\'s folder, on the DEVELOPER list, naming the page it left', () => {
  // (the script sits in dev/, so the game is the folder above it, wherever the site is served from)
  const root = new URL('../', new URL('../dev/backbar.js', import.meta.url)).pathname;
  const u = new URL(gameUrl(`${root}dev/benchmark.html`));
  assert.equal(u.pathname, root); assert.equal(u.searchParams.get('menu'), 'developer'); assert.equal(u.searchParams.get('from'), 'dev/benchmark.html');
  assert.equal(new URL(gameUrl(`${root}dev/ocean-preview/index.html`)).searchParams.get('from'), 'dev/ocean-preview/');
  assert.equal(new URL(gameUrl(`${root}editor/index.html`)).searchParams.get('from'), 'editor/');
});
