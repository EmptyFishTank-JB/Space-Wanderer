// The editor's keeping in the browser: designs as drafts (several, by name, each saved as the design's own file
// text), which one was open last, the texture library, and the page's settings. Over any storage with getItem,
// setItem and removeItem (the page passes localStorage); every call is guarded, and without a storage (a private
// window, storage switched off or full) it keeps them in memory for the session and says so (`persistent`).
// Pure apart from the storage it's given.

const PREFIX = 'space-wanderer.editor.';
const INDEX = PREFIX + 'drafts', CURRENT = PREFIX + 'current', LIBRARY = PREFIX + 'library', PREFS = PREFIX + 'prefs';
const draftKey = (id) => `${PREFIX}draft.${id}`;

/** A store of drafts over a storage (or none). */
export function createStore(storage = null) {
  const mem = new Map();
  let persistent = !!storage, lastError = null;
  const get = (k) => {
    if (storage) { try { const v = storage.getItem(k); return v === null || v === undefined ? (mem.has(k) ? mem.get(k) : null) : v; } catch (e) { persistent = false; lastError = e.message; } }
    return mem.has(k) ? mem.get(k) : null;
  };
  const set = (k, v) => {
    mem.set(k, v);
    if (storage) { try { storage.setItem(k, v); return true; } catch (e) { persistent = false; lastError = e.message; } }
    return false;
  };
  const del = (k) => { mem.delete(k); if (storage) { try { storage.removeItem(k); } catch (e) { lastError = e.message; } } };
  const readIndex = () => { try { const v = JSON.parse(get(INDEX) || '[]'); return Array.isArray(v) ? v.filter((d) => d && d.id) : []; } catch { return []; } };
  const writeIndex = (list) => set(INDEX, JSON.stringify(list));
  return {
    /** Whether what's kept survives a reload (false without storage, or once it has refused). */
    get persistent() { return persistent; },
    get lastError() { return lastError; },
    /** The drafts, newest first: [{ id, name, updated (ms), parts }]. */
    list() { return readIndex().sort((a, b) => (b.updated || 0) - (a.updated || 0)); },
    /** A draft's file text, or null. */
    read(id) { return get(draftKey(id)); },
    /** A draft written (made if new): its text, the name shown and how many objects. Whether it reached storage. */
    write(id, text, { name = 'Untitled design', parts = 0, now = Date.now() } = {}) {
      const ok = set(draftKey(id), text);
      const list = readIndex().filter((d) => d.id !== id);
      list.push({ id, name: String(name), updated: now, parts });
      writeIndex(list);
      return ok;
    },
    remove(id) { del(draftKey(id)); writeIndex(readIndex().filter((d) => d.id !== id)); if (get(CURRENT) === id) del(CURRENT); },
    /** The draft open last. */
    current() { return get(CURRENT); },
    setCurrent(id) { set(CURRENT, id); },
    /** A fresh draft id. */
    newId(now = Date.now()) { let id = 'd' + now.toString(36), n = 1; const have = new Set(readIndex().map((d) => d.id)); while (have.has(id)) id = 'd' + now.toString(36) + '_' + n++; return id; },
    /** The texture library's file text, or null. */
    readLibrary() { return get(LIBRARY); },
    writeLibrary(text) { return set(LIBRARY, text); },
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
