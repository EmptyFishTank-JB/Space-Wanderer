// Module storage. Every weapon and utility the player owns is an item: fitted to a ship's hardpoint or utility mount, or
// stored at the station where it was taken off (like a stored ship). A weapon swapped out, taken off, or put aside by an
// old save's migration lands here instead of being sold or lost, and stays owned until the player sells it.
// Kept in the career as profile.storage: [{ uid, id, at: { system, port, name, arrives? }, rounds? }]. id is a weapon's id
// ('burst:medium') or a utility's ('chaff'); rounds is what a kinetic weapon had left, where it wasn't full. A weapon's
// mount type (fixed, gimballed, turreted) is the ship's, not the weapon's (outfit.mount), so it isn't kept on the item.
// A module whose place isn't known (an old save, before one was kept) has no port: it turns up at the first station the
// pilot opens the outfitter at (adoptUnplaced). This file knows nothing of prices; modules.js does. Pure: no DOM.

/** Where a module is stored: a port ({ system, port, name }), the same shape as a stored ship's. */
export const portKey = (at) => (at && at.port != null ? `${at.system}|${at.port}` : '');
const place = (at) => (at && at.port != null ? { system: at.system, port: at.port, name: at.name || String(at.port) } : { system: null, port: null, name: '' });
const same = (a, b) => portKey(a) === portKey(b);

/** The career's stored modules (made, if it has none yet). */
export function storeOf(profile) {
  if (!Array.isArray(profile.storage)) profile.storage = [];
  return profile.storage;
}
/** Put a module into storage at a port (none: unplaced). rounds: what a kinetic weapon has left, if not full. Returns the item. */
export function stow(profile, id, at, rounds = null) {
  const s = storeOf(profile), n = (profile.storeSeq = (profile.storeSeq || 0) + 1);
  const it = { uid: `m${n}`, id, at: place(at) };
  if (rounds != null) it.rounds = Math.max(0, Math.round(rounds));
  s.push(it);
  return it;
}
/** A stored module by its uid, or undefined. */
export const findStored = (profile, uid) => storeOf(profile).find((m) => m.uid === uid);
/** Take a module out of storage (fitted, sold or lost). Returns it, or null. */
export function takeStored(profile, uid) {
  const s = storeOf(profile), i = s.findIndex((m) => m.uid === uid);
  return i < 0 ? null : s.splice(i, 1)[0];
}
/** The modules stored at a port, here and ready (not on their way): in the order they were put away. */
export const heldAt = (profile, at) => storeOf(profile).filter((m) => !m.at.arrives && same(m.at, at));
/** Modules on their way to a port: [{ item, left (s) }]. */
export const comingTo = (profile, at, now = 0) => storeOf(profile).filter((m) => m.at.arrives && same(m.at, at)).map((m) => ({ item: m, left: Math.max(0, m.at.arrives - now) }));
/** The modules stored at other ports: [{ system, port, name, count }], most first, then by name (a module on its way counts at the port it's coming to only when it's there). */
export function awayCounts(profile, at) {
  const by = new Map();
  for (const m of storeOf(profile)) {
    if (m.at.arrives || same(m.at, at) || m.at.port == null) continue;
    const k = portKey(m.at), e = by.get(k) || { system: m.at.system, port: m.at.port, name: m.at.name, count: 0 };
    e.count++; by.set(k, e);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name)));
}
/** The modules stored at other ports, each by itself. */
export const heldAway = (profile, at) => storeOf(profile).filter((m) => !m.at.arrives && m.at.port != null && !same(m.at, at));
/** Modules with no known port go here (the pilot is at this port). Returns how many. */
export function adoptUnplaced(profile, at) {
  if (!at || at.port == null) return 0;
  let n = 0;
  for (const m of storeOf(profile)) if (m.at.port == null) { m.at = place(at); n++; }
  return n;
}
/** Modules sent for that have come in by `now`: stored where they were sent. Returns how many. */
export function settleModules(profile, now) {
  let n = 0;
  for (const m of storeOf(profile)) if (m.at.arrives && m.at.arrives <= now) { delete m.at.arrives; n++; }
  return n;
}
/**
 * Every module fitted on a ship's record (outfit: its hardpoints' weapons and its utility mounts) put into storage at a port,
 * and taken off the record: for a ship that's sold, so nothing bought goes with it for nothing. Returns how many.
 */
export function stowOutfit(profile, outfit, at) {
  if (!outfit) return 0;
  let n = 0;
  for (const [slot, id] of Object.entries(outfit.hp || {})) { if (id) { stow(profile, id, at, outfit.mags ? outfit.mags[slot] ?? null : null); n++; } }
  for (const k of Object.keys(outfit)) if (/^util\d+$/.test(k) && outfit[k] && outfit[k] !== 'none') { stow(profile, outfit[k], at); n++; }
  return n;
}
