// The editor's keeping in the browser: designs as drafts (several, by name, each saved as the design's own file
// text), which one was open last, the texture library, and the page's settings. Over any storage with getItem,
// setItem and removeItem (the page passes localStorage); every call is guarded, and without a storage (a private
// window, storage switched off or full) it keeps them in memory for the session and says so (`persistent`). The
// browser's storage has a quota (about five million characters for the whole page): a draft too big for what's left
// isn't kept there, and says so (`tooBig`), while the storage goes on keeping everything else (the other drafts are
// never touched to make room); an older copy of it already kept stays, marked as older. Pure apart from the storage
// it's given.

const PREFIX = 'space-wanderer.editor.';
const INDEX = PREFIX + 'drafts', CURRENT = PREFIX + 'current', LIBRARY = PREFIX + 'library', PREFS = PREFIX + 'prefs', PROBE = PREFIX + 'probe';
const draftKey = (id) => `${PREFIX}draft.${id}`;

/** A store of drafts over a storage (or none). */
export function createStore(storage = null) {
  // `mem` holds what this page wrote when there is no storage, or the storage refused it (`ahead`: newer than any copy
  // there); anything else is read from the storage every time, so what another tab of the page wrote or removed is seen
  const mem = new Map(), big = new Set(), ahead = new Set();
  let persistent = !!storage, lastError = null;
  /** Whether the storage still takes a little (so a refusal was the size of what was asked). */
  const takes = () => { try { storage.setItem(PROBE, '1'); storage.removeItem(PROBE); return true; } catch { return false; } };
  // (what this page wrote comes first only where the storage refused it: a draft too big for the storage is kept here,
  // newer than an older copy there)
  const get = (k) => {
    if (!storage || ahead.has(k)) return mem.has(k) ? mem.get(k) : null;
    try { const v = storage.getItem(k); return v === null || v === undefined ? null : v; } catch (e) { persistent = false; lastError = e.message; }
    return mem.has(k) ? mem.get(k) : null;
  };
  const set = (k, v) => {
    if (storage) {
      try { storage.setItem(k, v); ahead.delete(k); mem.delete(k); return true; } catch (e) { lastError = e.message; ahead.add(k); if (!takes()) persistent = false; }
    }
    mem.set(k, v);
    return false;
  };
  const del = (k) => { mem.delete(k); ahead.delete(k); if (storage) { try { storage.removeItem(k); } catch (e) { lastError = e.message; } } };
  const readIndex = () => { try { const v = JSON.parse(get(INDEX) || '[]'); return Array.isArray(v) ? v.filter((d) => d && d.id) : []; } catch { return []; } };
  const writeIndex = (list) => set(INDEX, JSON.stringify(list));
  return {
    /** Whether what's kept survives a reload (false without storage, or once it has refused). */
    get persistent() { return persistent; },
    get lastError() { return lastError; },
    /**
     * The drafts, newest first: [{ id, name, updated (ms), parts, older (only an older copy is kept: the latest was too
     * big) }]; one too big to keep at all is listed while this page has it, and gone after a reload.
     */
    list() { return readIndex().filter((d) => get(draftKey(d.id)) !== null).sort((a, b) => (b.updated || 0) - (a.updated || 0)); },
    /** A draft's file text, or null. */
    read(id) { return get(draftKey(id)); },
    /**
     * A draft written (made if new): its text, the name shown and how many objects. Whether it reached storage; when
     * the storage took the rest but not this (too big for what's left), tooBig(id) says so.
     */
    write(id, text, { name = 'Untitled design', parts = 0, now = Date.now() } = {}) {
      const had = storage ? (() => { try { return storage.getItem(draftKey(id)) !== null; } catch { return false; } })() : false;
      const ok = set(draftKey(id), text);
      if (ok) big.delete(id); else if (storage && persistent) big.add(id);
      const list = readIndex(), was = list.find((d) => d.id === id);
      // (too big: an older copy kept is listed as it was, marked older)
      const entry = !ok && big.has(id) && had && was ? { ...was, older: true } : { id, name: String(name), updated: now, parts };
      writeIndex([...list.filter((d) => d.id !== id), entry]);
      return ok;
    },
    /** Whether the last write of a draft was refused for its size, the storage taking everything else. */
    tooBig(id) { return big.has(id); },
    /** About how many characters the editor keeps in the storage (its drafts, library and settings). */
    used() {
      if (!storage) return 0;
      let n = 0;
      try { for (let i = 0; i < (storage.length || 0); i++) { const k = storage.key(i); if (k && k.startsWith(PREFIX)) n += k.length + (storage.getItem(k) || '').length; } } catch { /* not countable */ }
      return n;
    },
    remove(id) { del(draftKey(id)); big.delete(id); writeIndex(readIndex().filter((d) => d.id !== id)); if (get(CURRENT) === id) del(CURRENT); },
    /** The draft open last. */
    current() { return get(CURRENT); },
    setCurrent(id) { set(CURRENT, id); },
    /** A fresh draft id. */
    newId(now = Date.now()) { let id = 'd' + now.toString(36), n = 1; const have = new Set(readIndex().map((d) => d.id)); while (have.has(id)) id = 'd' + now.toString(36) + '_' + n++; return id; },
    /** The texture library's file text, or null. */
    readLibrary() { return get(LIBRARY); },
    writeLibrary(text) { return set(LIBRARY, text); },
    /** Whether the texture library is not being kept in the browser: the storage refused it (too big for what's left) or there is none. */
    get libraryLost() { return !storage || ahead.has(LIBRARY); },
    /** The page's settings (an object), or {}. */
    readPrefs() { try { const v = JSON.parse(get(PREFS) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } },
    writePrefs(p) { return set(PREFS, JSON.stringify(p)); },
  };
}

/** The storage the page can use: localStorage when it works, else null. */
export function browserStorage() {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    const k = PREFIX + 'probe';
    s.setItem(k, '1'); s.removeItem(k);
    return s;
  } catch { return null; }
}

/** A file name from a name: letters, digits, dashes. */
export const fileName = (name, ext) => `${String(name || 'design').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'design'}${ext}`;
