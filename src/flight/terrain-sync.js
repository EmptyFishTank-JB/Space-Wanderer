// The terrain's state kept with the flight, once a frame (pilot.js; docs/terrain/contract.md): a world nothing of yours stands on any more moves to the current terrain version (terrain-version.js),
// and your surface marks and the probes' landings keep a little ground clear of rocks and plants (scatter.js, version 2 only).
import { v3, toBody } from './world3d.js';
import { dirOf } from './geo.js';
import { versionOf, reconcilePins, TERRAIN_V2 } from './terrain-version.js';
import { hasScatter, MARK_CLEAR } from './scatter.js';
import { syncFloraPads } from './flora-collide.js';
import { PARKED_MARK } from './rover-parked.js';

/**
 * The clearings your marks and probes make (body.marked, version 2 only), from the session. A change within 1 km of the eye's ground waits (nothing pops beside you). The parked Beetle's own mark makes
 * none (it follows the Beetle: the rocks it stands by must not go).
 */
export function syncClearings(session, eye) {
  for (const b of session.scene.bodies) {
    if (!hasScatter(b) || versionOf(b) < TERRAIN_V2) continue;
    const list = [];
    for (const m of (session.marks && session.marks.list) || []) if (m.sys === session.systemId && m.body === b.id && m.name !== PARKED_MARK) list.push({ n: dirOf(b, m.lat, m.lon), r: MARK_CLEAR });
    for (const n of (session.mapRuns && session.mapRuns[b.id] && session.mapRuns[b.id].impacts) || []) list.push({ n, r: MARK_CLEAR });
    const sig = list.map((c) => c.n.map((x) => x.toFixed(7)).join(',')).join(';');
    if (sig === (b.markedSig || '')) continue;
    const d = v3.sub(eye, b.c), here = toBody(b, v3.norm(d));
    if (v3.len(d) - b.R < 1 && [...list, ...(b.marked || [])].some((c) => Math.acos(Math.min(1, v3.dot(here, c.n))) * b.R < 1)) continue;
    b.marked = list; b.markedSig = sig; b._scatterGen = (b._scatterGen || 0) + 1;
  }
}

/** Once a frame: the version pins let go, the marks' clearings kept. */
export function syncTerrain(session, eye) {
  for (const id of reconcilePins(session, eye)) { const b = session.scene.byId[id]; if (b) b._dry = b._imp = b._riv = b._v3 = undefined; } // (a world moved to another version: its version 3 ground's tables are made again, version 4's on the planet generator's plates)
  syncClearings(session, eye);
  syncFloraPads(session.scene, [session.ship, session.skiff]); // (the plants under a ship's hull: flora-collide.js)
}
