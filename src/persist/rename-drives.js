// The drives were renamed (supercruise → gravity drive, frame shift drive → warp drive). A save from before keeps the old
// words in it: this reads them and writes the new ones. Each function changes the object in place, returns it, and does
// nothing to one already in the new words, so it can run on every load.
//
// The old words appear only here and in the saved-game fixture of the test: they are what an old save holds.

/** A flight's mode of travel: the old mode string for gravitational cruise, and the new. */
const MODE = { super: 'gravity' };
/** The controls' action ids: the old and the new. */
export const ACTION_IDS = { 'ship.sc': 'ship.drive', 'ship.sconly': 'ship.gravity' };
/** A ship module's id (what a ship has switched off, a wear table): the old and the new. */
export const MODULE_IDS = { fsd: 'warp' };

const rekey = (obj, map) => {
  if (!obj || typeof obj !== 'object') return obj;
  for (const [from, to] of Object.entries(map)) {
    if (!Object.hasOwn(obj, from)) continue;
    if (!Object.hasOwn(obj, to)) obj[to] = obj[from];
    delete obj[from];
  }
  return obj;
};

/** One saved craft (a ship, a skiff, a fighter...): its mode and the warp drive's cooldown and switched-off modules. */
export function migrateCraft(c) {
  if (!c || typeof c !== 'object') return c;
  if (typeof c.mode === 'string' && Object.hasOwn(MODE, c.mode)) c.mode = MODE[c.mode];
  if (Object.hasOwn(c, 'fsdCool')) { if (!Object.hasOwn(c, 'warpCool')) c.warpCool = c.fsdCool; delete c.fsdCool; }
  for (const k of ['off', 'wear', 'health', 'modules']) rekey(c[k], MODULE_IDS);
  return c;
}

/** A saved flight (savegame.js packSession): every craft in it. */
export function migrateFlightSave(o) {
  if (!o || typeof o !== 'object') return o;
  for (const k of ['ship', 'skiff', 'rover', 'suit']) migrateCraft(o[k]);
  if (Array.isArray(o.fighters)) o.fighters.forEach(migrateCraft);
  return o;
}

/** The saved controls (controls.js): the bindings, second bindings, keys and inverts under the old action ids move to the new. */
export function migrateControls(o) {
  if (!o || typeof o !== 'object') return o;
  for (const k of ['bind', 'bind2', 'keys', 'inv', 'axes']) rekey(o[k], ACTION_IDS);
  return o;
}

/** A saved profile (career.js): the outfitting choices and module wear, under the old module ids. */
export function migrateProfile(p) {
  if (!p || typeof p !== 'object') return p;
  rekey(p.outfit, MODULE_IDS);
  rekey(p.wear, MODULE_IDS);
  return p;
}
