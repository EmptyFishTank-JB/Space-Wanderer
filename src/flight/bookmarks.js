// Bookmarks: systems, and the stars, worlds, stations, aerostats and
// settlements in them, marked to find again. Made from the galaxy map (a system), a system
// map (anything on it, in this system or another) or the navigation list;
// listed on the galaxy map, nearest first, to fly the map to or open the
// system's map at. Kept with the pilot's record (career.js), so they outlast a
// flight. Pure: no DOM.

export const MAX_BOOKMARKS = 60;
/** What each kind is called on the list. */
export const BOOKMARK_KIND = { system: 'system', star: 'star', world: 'world', moon: 'moon', station: 'station', aerostat: 'aerostat', settlement: 'settlement' };

const same = (b, sys, id) => b.sys === sys && (b.id || null) === (id || null);

/** Whether a system (id null) or something in it is bookmarked. */
export function isBookmarked(p, sys, id = null) {
  return (p.bookmarks || []).some((b) => same(b, sys, id));
}

/**
 * Bookmark something, or take its bookmark off again.
 * b: { sys, sysName, pos (the system's, ly), id (null: the system itself), name, kind }.
 * Returns 'added', 'removed' or 'full'.
 */
export function toggleBookmark(p, b) {
  p.bookmarks = p.bookmarks || [];
  const i = p.bookmarks.findIndex((x) => same(x, b.sys, b.id));
  if (i >= 0) { p.bookmarks.splice(i, 1); return 'removed'; }
  if (p.bookmarks.length >= MAX_BOOKMARKS) return 'full';
  p.bookmarks.push({ sys: b.sys, sysName: b.sysName, pos: b.pos.slice(), id: b.id || null, name: b.name, kind: b.kind || (b.id ? 'world' : 'system') });
  return 'added';
}

export function removeBookmark(p, b) {
  p.bookmarks = (p.bookmarks || []).filter((x) => !same(x, b.sys, b.id));
}

/** The bookmarks in one system (the system's own too, with id null). */
export function bookmarksIn(p, sys) {
  return (p.bookmarks || []).filter((b) => b.sys === sys);
}

/** Every bookmark, nearest system first (the system before what's in it), each with its distance from `here` in ly. */
export function bookmarkList(p, here) {
  const d = (pos) => Math.hypot(pos[0] - here[0], pos[1] - here[1], pos[2] - here[2]);
  return (p.bookmarks || []).map((b) => ({ ...b, ly: d(b.pos) }))
    .sort((a, b) => a.ly - b.ly || (a.sys === b.sys ? (a.id ? 1 : 0) - (b.id ? 1 : 0) || a.name.localeCompare(b.name) : String(a.sys).localeCompare(String(b.sys))));
}

/** The systems with any bookmark, once each: [{ sys, name, pos, own (the system itself is bookmarked), n }]. */
export function bookmarkedSystems(p) {
  const out = new Map();
  for (const b of p.bookmarks || []) {
    const s = out.get(b.sys) || { sys: b.sys, name: b.sysName, pos: b.pos, own: false, n: 0 };
    s.n++; if (!b.id) s.own = true;
    out.set(b.sys, s);
  }
  return [...out.values()];
}
