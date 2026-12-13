// The platform adapter: everything the game asks of the machine it runs on, behind a few small functions. Today it
// maps to the browser (and the installed web app, which is the same page in its own window); an Electron build for
// Steam can swap in its own (file saves, a real quit, the window's fullscreen) with usePlatform(), and nothing else
// has to change.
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
//   start()            register the offline cache (the service worker) and listen for install and update
//   updateReady()      a newer version has been downloaded and waits for a restart;  applyUpdate() restarts into it
//   onChange(fn)       called when canInstall, updateReady or the storage status change
import { MemoryStorage } from './persist/snapshot.js';

/** Where the game's files are served from (the folder holding index.html, sw.js and manifest.webmanifest). */
const ROOT = new URL('../', import.meta.url);

/** Hosts that are the developer's own machine: the service worker stays off there unless the address has ?sw. */
export const isLoopbackHost = (h) => /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1|0\.0\.0\.0)$/.test(String(h || '')) || String(h || '').endsWith('.localhost');

/**
 * The browser's platform. env: the globals it reads (a test passes fakes): window, document, navigator, and the
 * localStorage to use.
 */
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
    canQuit: () => false, // (a browser tab can't be closed by the page it didn't open)
    quit() { try { if (win) win.close(); } catch { /* not allowed */ } },
    start,
    updateReady: () => st.updateReady, applyUpdate,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

/** The platform in use (a live binding: usePlatform replaces it). */
export let platform = createWebPlatform();
/** Swap the platform (an Electron build does this before the game starts). */
export function usePlatform(p) { platform = p; return platform; }
