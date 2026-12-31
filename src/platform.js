// The platform adapter: everything the game asks of the machine it runs on, behind a few small functions. Today it
// maps to the browser (and the installed web app, which is the same page in its own window); an Electron build for
// Steam can swap in its own (file saves, a real quit, the window's fullscreen) with usePlatform(), and nothing else
// has to change. detectPlatform() does it by itself: window.electronAPI (electron/preload.js) means the Electron backend.
//
//   storage            getItem / setItem / removeItem (the save code's store; the first save asks for persistent storage)
//   persist()          ask the browser not to evict the saved game; resolves true or false
//   persisted()        whether it was granted (true / false), or null where the platform can't say
//   canPersist()       whether the platform has that notion at all (the SAVE DATA page's STORAGE line is shown only then)
//   toggleFullscreen() 'on' | 'off' | 'denied' (needs a click or key) | 'unsupported';  enterFullscreen() only goes in
//   isFullscreen()     the window is fullscreen now
//   isInstalled()      running as an installed app (display-mode standalone, fullscreen, minimal-ui)
//   canInstall()       the browser offered its install prompt and the app isn't installed yet
//   promptInstall()    'accepted' | 'dismissed' | 'denied' (needs a click or key) | 'unavailable'
//   canQuit(), quit()  an EXIT item is shown only where the platform can really quit (not in a browser tab)
//   hasDevPages()      whether the developer pages (dev/) are there: false in a packaged desktop build without them, and the DEVELOPER menu hides
//   start()            register the offline cache (the service worker) and listen for install and update
//   updateReady()      a newer version has been downloaded and waits for a restart;  applyUpdate() restarts into it
//   onChange(fn)       called when canInstall, updateReady or the storage status change
//   steam              hooks for the Steam build, safe no-ops elsewhere (a promise each): available(), refresh(), unlockAchievement(id),
//                      cloudSave(name, text) -> bool, cloudLoad(name) -> text | null
//   saveFile(name, text)  save a text file the player can find: { ok, where: 'file' | 'download', path } (Electron: into the user data folder's
//                      reports/ folder through the shell; a browser: a download). showFolder() opens that folder where the platform can ({ ok })
//                      (the in-game benchmark's report: src/bench/save.js)
//   rumble             the controller's motors (src/ui/haptics.js is the one caller): caps() says what the pad can do
//                      ({ available, mode: 'trigger' | 'dual' | 'pulse' | 'none', dual, trigger, pulse, id }); play({ strong, weak,
//                      lt, rt, duration }) sends one short slice (0..1 each, ms; lt and rt only where caps().trigger) and answers
//                      'ok', 'busy' (too soon after the last: try next frame) or 'none'; stop() ends whatever is playing at once.
//                      An Electron or Steam Input build swaps its own with usePlatform() and nothing else changes.
import { MemoryStorage } from './persist/snapshot.js';

/** Where the game's files are served from (the folder holding index.html, sw.js and manifest.webmanifest). */
const ROOT = new URL('../', import.meta.url);

/** Hosts that are the developer's own machine: the service worker stays off there unless the address has ?sw. */
export const isLoopbackHost = (h) => /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1|0\.0\.0\.0)$/.test(String(h || '')) || String(h || '').endsWith('.localhost');

/**
 * The browser's rumble: the Gamepad API's vibration, whichever of its three forms the browser has. The first connected pad
 * with an actuator is the one that plays. `'trigger-rumble'` (Chromium, Xbox pads on Windows: the four motors in one effect),
 * else `'dual-rumble'` (Chromium: Xbox, PlayStation, Switch pads), else the older `hapticActuators[0].pulse` (Firefox: one
 * strength). Nothing here throws; with no pad, no actuator or no API (Safari) every call answers 'none'.
 * navOf: the navigator, or a function that gives it (a test passes a fake); minGapMs: the least time between two slices sent.
 */
export function createGamepadRumble(navOf = () => globalThis.navigator, { minGapMs = 12, clock = () => Date.now() } = {}) {
  const st = { last: -1e9, sent: 0 }, nav = () => (typeof navOf === 'function' ? navOf() : navOf);
  const has = (list, name) => !!list && (typeof list.includes === 'function' ? list.includes(name) : Array.prototype.indexOf.call(list, name) >= 0);
  const pads = () => { try { const n = nav(); return Array.from((n && n.getGamepads && n.getGamepads()) || []).filter((g) => g && g.connected !== false); } catch { return []; } };
  const probe = (g) => {
    const a = g.vibrationActuator, can = !!a && typeof a.playEffect === 'function', fx = a && a.effects;
    const dual = can && (!fx || has(fx, 'dual-rumble')), trigger = can && !!fx && has(fx, 'trigger-rumble');
    const h = g.hapticActuators && g.hapticActuators[0], pulse = !dual && !trigger && !!h && typeof h.pulse === 'function';
    return { dual: dual || trigger, trigger, pulse };
  };
  const pick = () => { for (const g of pads()) { const c = probe(g); if (c.dual || c.pulse) return { g, ...c }; } return null; };
  const quiet = (p) => { if (p && typeof p.catch === 'function') p.catch(() => {}); };
  return {
    name: 'gamepad',
    caps() {
      const p = pick(), any = pads()[0];
      if (!p) return { available: false, mode: 'none', dual: false, trigger: false, pulse: false, id: any ? String(any.id || '') : '' };
      return { available: true, mode: p.trigger ? 'trigger' : p.dual ? 'dual' : 'pulse', dual: p.dual, trigger: p.trigger, pulse: p.pulse, id: String(p.g.id || '') };
    },
    play({ strong = 0, weak = 0, lt, rt, duration = 80 } = {}) {
      const p = pick();
      if (!p) return 'none';
      const t = clock();
      if (t - st.last < minGapMs) return 'busy';
      st.last = t; st.sent++;
      const c = (v) => Math.max(0, Math.min(1, Number(v) || 0)), ms = Math.max(1, Math.round(duration));
      try {
        if (p.dual) {
          const a = p.g.vibrationActuator, fx = { startDelay: 0, duration: ms, weakMagnitude: c(weak), strongMagnitude: c(strong) };
          if (p.trigger && (lt != null || rt != null)) quiet(a.playEffect('trigger-rumble', { ...fx, leftTrigger: c(lt), rightTrigger: c(rt) }));
          else quiet(a.playEffect('dual-rumble', fx));
        } else quiet(p.g.hapticActuators[0].pulse(Math.max(c(strong), c(weak) * 0.9), ms));
      } catch { return 'none'; }
      return 'ok';
    },
    stop() {
      st.last = -1e9;
      for (const g of pads()) {
        try {
          const a = g.vibrationActuator;
          if (a && typeof a.reset === 'function') quiet(a.reset());
          else if (a && typeof a.playEffect === 'function') quiet(a.playEffect('dual-rumble', { startDelay: 0, duration: 1, weakMagnitude: 0, strongMagnitude: 0 }));
          const h = g.hapticActuators && g.hapticActuators[0];
          if (h && typeof h.pulse === 'function') quiet(h.pulse(0, 1));
        } catch { /* a pad that went away */ }
      }
    },
  };
}

/**
 * The browser's platform. env: the globals it reads (a test passes fakes): window, document, navigator, and the
 * localStorage to use.
 */
/** Whether the page is a developer's sandbox (the dev racer page's launches, ?speeder=..., or ?sandbox=1): the save is kept in memory and thrown away, the player's own untouched. */
export function isSandbox(env = globalThis) {
  try {
    const loc = env.location || (env.window && env.window.location);
    const q = new URLSearchParams((loc && loc.search) || '');
    return q.has('speeder') || q.get('sandbox') === '1';
  } catch { return false; }
}

/** A text file handed to the browser's downloads (an anchor with a blob address): { ok, where: 'download', path: the name }. env: the globals it reads (a test passes fakes). */
export async function downloadText(env, name, text, type = 'application/json') {
  try {
    const doc = env.document || (env.window && env.window.document), URLo = env.URL || (env.window && env.window.URL), BlobC = env.Blob || (env.window && env.window.Blob);
    if (!doc || !URLo || !BlobC || !URLo.createObjectURL) return { ok: false, where: 'download', path: null };
    const a = Object.assign(doc.createElement('a'), { href: URLo.createObjectURL(new BlobC([text], { type })), download: name });
    if (doc.body && doc.body.appendChild) doc.body.appendChild(a);
    a.click();
    if (a.remove) a.remove();
    setTimeout(() => { try { URLo.revokeObjectURL(a.href); } catch { /* gone */ } }, 4000);
    return { ok: true, where: 'download', path: name };
  } catch { return { ok: false, where: 'download', path: null }; }
}

export function createWebPlatform(env = globalThis) {
  const win = env.window || (env.document ? env : null);
  const doc = env.document || (win && win.document) || null;
  const nav = env.navigator || (win && win.navigator) || null;
  const listeners = new Set();
  const emit = () => { for (const fn of [...listeners]) { try { fn(); } catch (e) { console.warn('platform: listener failed', e); } } };
  const st = { installEvent: null, updateReady: false, persisted: null, persistAsked: false, reg: null, applying: false, started: false };

  // ── storage ──
  let store = null;
  const probe = () => {
    // a developer's sandbox (the dev racer page's ?speeder=..., or ?sandbox=1): a throwaway save in memory, so a test race never reads or overwrites the player's own game
    if (isSandbox(env)) return new MemoryStorage();
    try {
      const ls = env.localStorage !== undefined ? env.localStorage : win && win.localStorage;
      if (!ls) throw new Error('no localStorage');
      const k = '__terrarium_probe__';
      ls.setItem(k, '1'); ls.removeItem(k);
      return ls;
    } catch {
      console.warn('terrarium: localStorage unavailable; running without persistence');
      return new MemoryStorage();
    }
  };
  const persist = async () => {
    try {
      const s = nav && nav.storage;
      if (!s || !s.persist) return false;
      st.persisted = !!(await s.persist());
    } catch { st.persisted = false; }
    emit();
    return st.persisted;
  };
  const persisted = async () => {
    try {
      const s = nav && nav.storage;
      if (!s || !s.persisted) return null;
      st.persisted = !!(await s.persisted());
      return st.persisted;
    } catch { return null; }
  };
  /** The store the save code uses; the first successful save asks for persistent storage, once. */
  const firstSave = () => { if (!st.persistAsked) { st.persistAsked = true; persist(); } };
  const makeStorage = () => {
    const base = probe();
    return {
      getItem: (k) => base.getItem(k),
      setItem: (k, v) => { base.setItem(k, v); firstSave(); },
      removeItem: (k) => base.removeItem(k),
      key: (i) => base.key(i),
      get length() { return base.length; },
    };
  };

  // ── fullscreen ──
  const fsEl = () => (doc ? doc.fullscreenElement || doc.webkitFullscreenElement : null);
  const isFullscreen = () => !!fsEl();
  async function enterFullscreen() {
    const el = doc && doc.documentElement, req = el && (el.requestFullscreen || el.webkitRequestFullscreen);
    if (!req) return 'unsupported';
    try { await req.call(el); return 'on'; } catch { return 'denied'; }
  }
  async function toggleFullscreen() {
    if (!doc) return 'unsupported';
    if (fsEl()) { try { await (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); } catch { /* already out */ } return 'off'; }
    return enterFullscreen();
  }

  // ── installing ──
  const isInstalled = () => {
    try {
      const mm = (q) => !!(win && win.matchMedia && win.matchMedia(q).matches);
      return mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)') || mm('(display-mode: minimal-ui)') || !!(nav && nav.standalone);
    } catch { return false; }
  };
  const canInstall = () => !!st.installEvent && !isInstalled();
  async function promptInstall() {
    const ev = st.installEvent;
    if (!ev) return 'unavailable';
    try {
      await ev.prompt();
      const choice = await ev.userChoice;
      st.installEvent = null; // (a prompt event can be used once)
      emit();
      return choice && choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
    } catch { return 'denied'; }
  }
  if (win && win.addEventListener) {
    win.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); st.installEvent = e; emit(); });
    win.addEventListener('appinstalled', () => { st.installEvent = null; emit(); });
  }

  // ── the offline cache and updates (sw.js; see tools/sw-manifest.mjs) ──
  const sw = nav && nav.serviceWorker;
  const markWaiting = (reg) => { if (reg.waiting && sw.controller && !st.updateReady) { st.updateReady = true; emit(); } };
  const watch = (reg) => {
    markWaiting(reg);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') markWaiting(reg); });
    });
  };
  /** A few seconds after the page's load, at an idle moment (at most ~20 s after the load). */
  const quietMoment = (w, d) => new Promise((ok) => {
    const idle = () => setTimeout(() => (w.requestIdleCallback ? w.requestIdleCallback(() => ok(), { timeout: 15000 }) : ok()), 4000);
    if (!d || d.readyState === 'complete' || !w.addEventListener) idle(); else w.addEventListener('load', idle, { once: true });
  });
  async function start() {
    if (st.started || !sw || !win) return null;
    st.started = true;
    const loc = win.location, search = loc ? loc.search : '';
    try {
      if (/[?&]nosw\b/.test(search)) { // (?nosw: back to plain pages, the cache dropped)
        for (const r of await sw.getRegistrations()) await r.unregister();
        if (env.caches) for (const k of await env.caches.keys()) if (k.startsWith('wanderer-')) await env.caches.delete(k);
        return null;
      }
      if (isLoopbackHost(loc && loc.hostname) && !/[?&]sw\b/.test(search)) return null; // (a developer's own server: files change under it)
      // (registered once the game is up: a first visit's install downloads the whole game, six files at a time, and on the way to the menu that competed with the
      // game's own loading; a page the worker already serves loses only an early update check. ?swnow: at once, as before. docs/engine/startup-perf.md)
      if (!/[?&]swnow\b/.test(search)) await quietMoment(win, doc);
      const reg = await sw.register(new URL('sw.js', ROOT).href, { scope: ROOT.href, updateViaCache: 'none' });
      st.reg = reg;
      watch(reg);
      sw.addEventListener('controllerchange', () => { if (st.applying) loc.reload(); });
      const check = () => { reg.update().catch(() => {}); };
      check();
      setInterval(check, 30 * 60 * 1000);
      if (doc) doc.addEventListener('visibilitychange', () => { if (!doc.hidden && Date.now() - (st.checkedAt || 0) > 5 * 60 * 1000) { st.checkedAt = Date.now(); check(); } });
      return reg;
    } catch (e) {
      console.warn('terrarium: offline cache unavailable', e);
      return null;
    }
  }
  function applyUpdate() {
    const loc = win && win.location;
    if (st.reg && st.reg.waiting) { st.applying = true; st.reg.waiting.postMessage({ type: 'SKIP_WAITING' }); setTimeout(() => loc && loc.reload(), 4000); } // (the reload after the swap; the timer if it never comes)
    else if (loc) loc.reload();
  }

  return {
    name: 'web',
    get storage() { return store || (store = makeStorage()); }, // (made on first use)
    persist, persisted,
    canPersist: () => !!(nav && nav.storage && nav.storage.persist),
    toggleFullscreen, enterFullscreen, isFullscreen,
    isInstalled, canInstall, promptInstall,
    saveFile: (name, text) => downloadText(env, name, text),
    showFolder: async () => ({ ok: false }),
    gpuBackend: { status: async () => null, set: async () => null, report() {} }, // (the desktop build's ANGLE backend: a browser has none)
    canQuit: () => false, // (a browser tab can't be closed by the page it didn't open)
    hasDevPages: () => true, // (the browser build serves dev/)
    quit() { try { if (win) win.close(); } catch { /* not allowed */ } },
    start,
    updateReady: () => st.updateReady, applyUpdate,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    rumble: createGamepadRumble(() => env.navigator || (win && win.navigator) || globalThis.navigator),
  };
}

/**
 * The Electron platform (the desktop and Steam build): `api` is window.electronAPI from electron/preload.js. Everything the
 * web platform does that still makes sense there (rumble, listeners) is kept; saves go to the user data folder through the
 * api's synchronous store, fullscreen and quit are the window's, and the Steam hooks (steam.*) are safe no-ops until the
 * shell reports Steam initialized. No service worker (the files are local), no install prompt.
 */
export function createElectronPlatform(api, env = globalThis) {
  const web = createWebPlatform(env);
  const listeners = new Set();
  const st = { fullscreen: false, steam: false, fsSet: false };
  const ask = (fn, dflt) => { try { const r = fn(); return r && typeof r.then === 'function' ? r.catch(() => dflt) : Promise.resolve(r); } catch { return Promise.resolve(dflt); } };
  const sto = api && api.storage;
  const storage = {
    getItem: (k) => { try { const v = sto.getItem(k); return v === undefined ? null : v; } catch { return null; } },
    setItem: (k, v) => { sto.setItem(k, String(v)); },
    removeItem: (k) => { try { sto.removeItem(k); } catch { /* gone */ } },
    key: (i) => { try { return sto.key(i); } catch { return null; } },
    get length() { try { const n = typeof sto.length === 'function' ? sto.length() : sto.length; return n | 0; } catch { return 0; } },
  };
  const fs = api && api.fullscreen;
  const setFs = async (on) => { if (!fs || !fs.set) return 'unsupported'; try { await fs.set(on); st.fullscreen = on; st.fsSet = true; return on ? 'on' : 'off'; } catch { return 'denied'; } };
  const refreshFs = () => { if (fs && fs.get) ask(() => fs.get(), st.fullscreen).then((v) => { if (!st.fsSet) st.fullscreen = !!v; }); };
  refreshFs();
  // the shell reports every change of the window's full screen (F11 included): keep the state and tell onChange's listeners
  if (fs && typeof fs.onChange === 'function') { try { fs.onChange((on) => { st.fullscreen = !!on; st.fsSet = true; for (const fn of [...listeners]) { try { fn(); } catch (e) { console.warn('platform: listener failed', e); } } }); } catch { /* an older shell */ } }
  const sw = (api && api.steam) || null;
  // Steam hooks: each answers false/null without Steam, never throws. Call them freely; the browser build has the same names (below).
  const steam = {
    available: () => st.steam,
    refresh: () => (sw && sw.status ? ask(() => sw.status(), null).then((r) => { st.steam = !!(r && r.available); return st.steam; }) : Promise.resolve(false)),
    unlockAchievement: (id) => (st.steam && sw && sw.unlockAchievement ? ask(() => sw.unlockAchievement(id), false).then(Boolean) : Promise.resolve(false)),
    cloudSave: (name, text) => (st.steam && sw && sw.cloudWrite ? ask(() => sw.cloudWrite(name, text), false).then(Boolean) : Promise.resolve(false)),
    cloudLoad: (name) => (st.steam && sw && sw.cloudRead ? ask(() => sw.cloudRead(name), null).then((v) => (v == null ? null : v)) : Promise.resolve(null)),
  };
  steam.refresh();
  return {
    ...web,
    name: 'electron',
    storage,
    persist: async () => true, persisted: async () => true, canPersist: () => false, // (a file in the user data folder: nothing to evict)
    toggleFullscreen: () => setFs(!st.fullscreen),
    enterFullscreen: () => setFs(true),
    isFullscreen: () => st.fullscreen,
    isInstalled: () => true, canInstall: () => false, promptInstall: async () => 'unavailable',
    saveFile: async (name, text) => { const r = await ask(() => api.files.save(String(name), String(text)), null); return r && r.ok ? { ok: true, where: 'file', path: r.path || null } : { ok: false, where: 'file', path: null }; },
    showFolder: async () => { const r = await ask(() => api.files.showFolder(), null); return { ok: !!(r && r.ok) }; },
    // the ANGLE backend (the DEVELOPER page's GRAPHICS BACKEND): a browser has none (status null)
    gpuBackend: {
      status: () => (api && api.gpu && api.gpu.status ? ask(() => api.gpu.status(), null) : Promise.resolve(null)),
      set: (name) => (api && api.gpu && api.gpu.set ? ask(() => api.gpu.set(String(name)), null) : Promise.resolve(null)),
      report: (kind, detail) => { try { if (api && api.gpu && api.gpu.report) api.gpu.report(String(kind), detail); } catch { /* a courtesy */ } },
    },
    canQuit: () => !!(api && api.quit),
    hasDevPages: () => { try { return api && typeof api.devPages === 'function' ? !!api.devPages() : true; } catch { return true; } }, // (a packaged build without dev/: false)
    quit() { try { api.quit(); } catch { /* shell gone */ } },
    start: async () => null,
    updateReady: () => false, applyUpdate() {},
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    steam,
  };
}

/** The Steam hooks of a platform with none (the browser's): every call is a safe no-op. */
const noSteam = { available: () => false, refresh: async () => false, unlockAchievement: async () => false, cloudSave: async () => false, cloudLoad: async () => null };

/** Pick the platform for an environment: Electron only when window.electronAPI (the preload's) exists, else the browser's. */
export function detectPlatform(env = globalThis) {
  const win = env.window || env;
  const api = win && win.electronAPI;
  if (api && typeof api === 'object' && api.storage) return createElectronPlatform(api, env);
  const web = createWebPlatform(env);
  web.steam = noSteam;
  return web;
}

/** The platform in use (a live binding: usePlatform replaces it). */
export let platform = detectPlatform();
/** Swap the platform (an Electron build does this before the game starts). */
export function usePlatform(p) { platform = p; return platform; }
