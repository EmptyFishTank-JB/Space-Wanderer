// The hulls built from their own authored parts (./build.js): each a module
// with its hull for the flight renderer and the shipyard (hullMesh(fit)), its
// cabin to walk (cabin()), its seat's view (cockpitMesh()), and where its guns
// and utility mounts are. By ship type id. Pure: no DOM.
import * as latchwing from './latchwing.js';

export const HULLS = { latchwing };
/** A built hull by its ship type id, or null (a ship drawn the older way, in src/flight/models.js). */
export const hullOf = (id) => HULLS[id] || null;
