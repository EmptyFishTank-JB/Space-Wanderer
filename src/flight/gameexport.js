// An export of the game's progress, to keep or carry to another browser: the career (credits, ranks, missions, the
// fleet, discoveries, charts: the pilot's record) and the flight (where you are, what's under way, and an on-foot job's
// checkpoint) in one JSON file, and its import back. Pure but for the storage it's given.
import { validSave, FLIGHT_KEY } from './savegame.js';

export const EXPORT_FORMAT = 'space-wanderer/game';
export const EXPORT_VERSION = 1;
const PROFILE_KEY = 'terrarium.pilot';

/** The game as a file's text: { format, version, exportedAtMs, profile, flight } (either may be null). */
export function buildGameExport(storage = globalThis.localStorage) {
  const read = (k) => { try { return JSON.parse(storage.getItem(k)); } catch { return null; } };
  return JSON.stringify({ format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAtMs: Date.now(), profile: read(PROFILE_KEY), flight: read(FLIGHT_KEY) });
}

/** A file's text read back: { ok, profile, flight, why } (why: what's wrong with it, if it won't do). */
export function readGameExport(textIn) {
  let o;
  try { o = JSON.parse(textIn); } catch { return { ok: false, why: 'not a saved game: it would not read' }; }
  if (!o || o.format !== EXPORT_FORMAT) return { ok: false, why: 'not a saved game from this game' };
  if (o.version > EXPORT_VERSION) return { ok: false, why: 'saved by a newer version of the game' };
  if (!o.profile || o.profile.v !== 1) return { ok: false, why: 'its career record is missing or unreadable' };
  return { ok: true, profile: o.profile, flight: o.flight && validSave(o.flight) ? o.flight : null };
}

/** Put a read export in place (the game is then started again from it). */
export function applyGameExport(r, storage = globalThis.localStorage) {
  if (!r.ok) return false;
  storage.setItem(PROFILE_KEY, JSON.stringify(r.profile));
  if (r.flight) storage.setItem(FLIGHT_KEY, JSON.stringify(r.flight)); else storage.removeItem(FLIGHT_KEY);
  return true;
}
