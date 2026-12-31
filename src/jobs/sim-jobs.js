// The ship's life caught up on a job worker (src/sim/catchup.js, docs/engine/workers.md): a chunk of the fixed-step loop (sim/engine.js step, n times, then the
// events drained) on a copy of the state, the very loop catchup.js runs on the main thread, so the same state and the same events come back. The sim's data comes
// with the first chunk and is kept (a later chunk names it by its id), and so does the galaxy's density map (milkyway.js: the same bytes, not baked again); the galaxy's
// model in use comes with every chunk.
//   simChunk (worker side) and workerChunks(data) (main side: a runChunk for catchUp, or null where there are no workers).
import { step } from '../sim/engine.js';
import { drain } from '../sim/events.js';
import { setGalaxyModel, galaxyModel, galaxyMap, adoptGalaxyMap } from '../space/milkyway.js';
import { submit, jobsAvailable } from './pool.js';
import { localChunk } from '../sim/catchup.js';

let D = null, DID = null;
/** Worker side: { state, n, advanceWall, data?, dataId, model } -> { state, events }. */
export function simChunk({ state, n, advanceWall, data, dataId, model, map }) {
  if (data) { D = data; DID = dataId; }
  if (map) adoptGalaxyMap(model, map); // (the density map the main thread has, the same bytes: not baked again here, 0.15 to 0.6 s)
  if (!D || DID !== dataId) throw new Error('no sim data');
  if (model) setGalaxyModel(model);
  for (let i = 0; i < n; i++) step(state, D);
  if (advanceWall && state.wallMs != null) state.wallMs += n * 1000;
  return { state, events: drain(state) };
}

/** The state's own object made the one that came back (its keys replaced in place: whoever holds the state holds the new one). */
export function replaceState(state, next) {
  for (const k of Object.keys(state)) if (!(k in next)) delete state[k];
  Object.assign(state, next);
  return state;
}

let nextDataId = 1;
/**
 * Main side: a runChunk for catchup.js catchUp ((state, n, advanceWall) => events, the state changed in place) that sends each chunk to one worker, or null where
 * there are no workers. The galaxy's model is the one in use now, kept for every chunk (as the main thread's loop would have it for the whole catch-up). A chunk
 * the workers can't do is done here (the state is as it was before it: the same chunk, the same result).
 */
export function workerChunks(data, local = (state, n, advanceWall) => localChunk(state, data, n, advanceWall)) {
  if (!jobsAvailable()) return null;
  const dataId = nextDataId++, model = galaxyModel();
  let sent = false;
  return async (state, n, advanceWall) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const h = submit('sim-chunk', { state, n, advanceWall, data: sent ? null : data, dataId, model, map: sent ? null : galaxyMap(model).data }, { affinity: 'sim', priority: -10 });
      if (!h) break;
      sent = true;
      try { const r = await h.promise; replaceState(state, r.state); return r.events; }
      catch (e) { if (e && /no sim data/.test(e.message || '')) { sent = false; continue; } break; } // (a worker replaced since: the data sent again)
    }
    return local(state, n, advanceWall);
  };
}
