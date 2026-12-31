// A ring's version (docs/ring-rocks/README.md): which solid rocks stand in it, the ones a hull knocks into and a mining laser cuts.
//   1: the rocks as they were (rings.js rocksNear's own cells: 30 to 670 m across, a 0.9 km layer, a generated ring's noise bands for their density).
//   2: the rocks the card draws are the rocks that are there (ring-field.js): every body 20 m across and up from the same power-law field, its layer the
//      ring's own thickness, its density the ring's structure (a generated ring's made table: its divisions and gaps are empty of them too).
// The look (the rocks' shapes and materials, the sheet) is the card's on either version: only where the solid rocks stand is versioned. A ring a craft of yours
// is in when the flight is saved keeps the version it had (written in the save; a save from before has version 1) until no craft of yours is in it, as the
// terrain's pins do (terrain-version.js): nothing changes round you. ?ringv=1 holds every ring on version 1. Pure but for the page's address.

export const RING_V1 = 1, RING_V2 = 2;
let forced = null;
/** The version a ring is on unless it is pinned: ?ringv=1|2, else 2. */
export function defaultRingVersion(search) {
  if (forced != null) return forced;
  const s = search !== undefined ? search : (typeof location !== 'undefined' && location.search) || '';
  const q = /[?&]ringv=([12])\b/.exec(s);
  return q ? +q[1] : RING_V2;
}
/** For tests and tools: hold the default at v (null: back to the address's). */
export const setDefaultRingVersion = (v) => { forced = v; };
/** A ring's version: its world's pin, else the default. ring: rings.js ringOf's record (or a belt cluster's). */
export const ringVersionOf = (ring) => (ring && ring.body && ring.body.ringVersion) || defaultRingVersion();

const MINE = ['ship', 'skiff'];
/** The ids of the rings (their worlds', or a belt cluster's) a craft of yours is in now. at(craft): rings.js ringAt for its place, or null. */
export function ringsHeld(session, at) {
  const out = new Map();
  for (const k of MINE) { const c = session && session[k]; if (!c) continue; const a = at(c); if (a && a.ring) out.set(a.ring.body.id, a.ring); }
  return out;
}
/** What the save keeps: { "system:body": version } for the rings a craft of yours is in, or null where there is none. */
export function packRingPins(session, at) {
  const out = {};
  for (const [id, ring] of ringsHeld(session, at)) out[`${session.systemId}:${id}`] = ringVersionOf(ring);
  return Object.keys(out).length ? { pins: out } : null;
}
/**
 * A flight just loaded: a ring a craft of yours is in keeps the version it was saved on (a save from before ring versions: 1); the rest are the default. The
 * pins are kept on the session (session.ringPins: { id: version }), read by ringVersionOf through the world's body (a belt cluster's too: its record's body).
 */
export function applyRingPins(session, saved, at) {
  session.ringPins = {};
  const pins = (saved && saved.pins) || null;
  for (const [id, ring] of ringsHeld(session, at)) {
    const v = pins ? pins[`${session.systemId}:${id}`] : RING_V1;
    if (v === RING_V1 || v === RING_V2) { session.ringPins[id] = v; ring.body.ringVersion = v; }
  }
}
/** In flight, once a frame: a pinned ring no craft of yours is in any more goes to the default. Returns the ids let go. */
export function reconcileRingPins(session, at, bodyOf) {
  const P = session && session.ringPins;
  if (!P) return [];
  const held = ringsHeld(session, at), out = [];
  for (const id of Object.keys(P)) {
    if (held.has(id)) continue;
    delete P[id];
    const b = bodyOf(id);
    if (b) b.ringVersion = undefined;
    out.push(id);
  }
  return out;
}
