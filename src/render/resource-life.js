// What the page holds, and letting go of a world's (docs/crash-memory/README.md). Two small registries with no imports of their own, so any module can use them:
//   trackCache(name, fn)  a cache says how big it is: fn() -> { n (entries), bytes (an estimate), cap (its limit, if it has one) }; memoryReport() asks them all
//                         (tools/world-soak.mjs reads it after each visit, and DEVELOPER > GPU DIAGNOSTICS could)
//   onSystemLeft(fn)      a holder of a system's things is told when the ship has left that system for another: fn(fromSystemId, toSystemId, scene (the new system's), left (the scene left)).
//                         The pilot's switch (src/flight/continuum.js commitArrival) calls systemLeft once the new system is the live one.
// Pure but for the registries.

const caches = new Map(); // name -> fn
const leavers = new Set();
/** Registers (or replaces) a cache's size report. */
export function trackCache(name, fn) { caches.set(name, fn); }
/** Every registered cache's { n, bytes, cap } (an error where a report threw), and the totals. */
export function memoryReport() {
  const out = { caches: {}, bytes: 0 };
  for (const [name, fn] of caches) {
    try { const r = fn() || {}; out.caches[name] = r; out.bytes += r.bytes || 0; } catch (e) { out.caches[name] = { error: String((e && e.message) || e) }; }
  }
  out.mb = +(out.bytes / 1048576).toFixed(1);
  return out;
}
/** fn(fromSystemId, toSystemId, scene, left) on each switch to another system; returns a function that unregisters it. */
export function onSystemLeft(fn) { leavers.add(fn); return () => leavers.delete(fn); }
/** The switch to another system is done: every holder lets go of what it keeps for `from` (a throw in one does not stop the others). Returns how many were told. */
export function systemLeft(from, to, scene = null, left = null) {
  if (from == null || from === to) return 0;
  let n = 0;
  for (const fn of [...leavers]) { try { fn(from, to, scene, left); n++; } catch (e) { if (typeof console !== 'undefined') console.warn('resource-life: a holder failed to let go', e); } }
  return n;
}
/** The bytes of a typed array or ArrayBuffer (0 for anything else), and of a list of them. */
export const bytesOf = (...xs) => { let b = 0; for (const x of xs) if (x && typeof x.byteLength === 'number') b += x.byteLength; return b; };
/** The bytes of the typed arrays in an object, its arrays and its objects, `depth` levels down (an estimate for the reports; each array counted once). */
export function bytesDeep(o, depth = 3, seen = new Set()) {
  if (!o || typeof o !== 'object' || seen.has(o)) return 0;
  seen.add(o);
  if (ArrayBuffer.isView(o) || o instanceof ArrayBuffer) return o.byteLength;
  if (depth <= 0) return 0;
  let b = 0;
  if (o instanceof Map) { for (const v of o.values()) b += bytesDeep(v, depth - 1, seen); return b; }
  for (const k in o) { const v = o[k]; if (v && typeof v === 'object') b += bytesDeep(v, depth - 1, seen); }
  return b;
}
/** For the tests. */
export function resetResourceLifeForTest() { caches.clear(); leavers.clear(); }
