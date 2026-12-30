// The hulls built from their own authored parts (./build.js): each a module
// with its hull for the flight renderer and the shipyard (hullMesh(fit)), its
// cabin to walk (cabin()), its seat's view (cockpitMesh()), and where its guns
// and utility mounts are. By ship type id. Pure: no DOM.
import * as latchwing from './latchwing.js';

export const HULLS = { latchwing };
/** A built hull by its ship type id, or null (a ship drawn the older way, in src/flight/models.js). */
export const hullOf = (id) => HULLS[id] || null;

/**
 * The built hulls' default meshes (what the traffic flies: no fit) made ahead, a slice at a time until `end` (performance.now ms), so the first sight of one draws
 * a hull already made (its build was ~20 ms on the owner's machine, in the frame it first showed: docs/engine/hitches.md). Called each frame by world-prep.js
 * prepTick; true while any is still to make.
 */
const ahead = new Map();
export function hullsAhead(end, now = () => performance.now()) {
  let left = false;
  for (const [id, H] of Object.entries(HULLS)) {
    if (!H.hullMeshJob || (H.hullMeshReady && H.hullMeshReady())) continue;
    let g = ahead.get(id);
    if (!g) { g = H.hullMeshJob(); ahead.set(id, g); }
    while (now() < end) { if (g.next().done) { ahead.delete(id); break; } }
    if (ahead.has(id)) { left = true; break; }
  }
  return left;
}
