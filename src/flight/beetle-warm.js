// The Trailglass Beetle made ready ahead of its deploy. The first frame the rover is out used to do all of it at once: fetch and decode the model (8.8 MB), unpack its levels into polygons (57,000 for the
// full one, 39,000 for the cabin), bake each into the card's records and vertices (13 MB the full level), and send them up: 475 ms on the owner's RTX 3060 Ti (docs/golden/README.md). Here it is done a
// millisecond or two a frame while the ship comes down and sits landed (pilot.js asks each frame: warmBeetle), in the order the first view wants it: the full level, its glass, the cabin, the hooks, then the two
// light levels. Every piece is the same object the deploy frame would have made (the polygons are kept by beetlePolys, the baked meshes by label and source in the card's ModelStore), so the first
// frame finds them there and does nothing new. Pure apart from the clock and the card's drawer it is handed: no DOM.
import { loadBeetle, beetleStatus, beetlePolysGen } from '../vehicles/trailglass.js';

/** What is made ready, in order: the label trailglass-draw.js beetleMeshOf draws it by, and the polygons' options (beetlePolys's). */
export const WARM_PIECES = [
  { label: 'bt:near', opts: { level: 'near' } },
  { label: 'bt:near:glass', opts: { level: 'near', glass: true } },
  { label: 'bt:cab', opts: { level: 'inside', groups: ['inside', 'frit'] } },
  { label: 'bt:hooks', opts: { level: 'near', groups: ['hooks'] } },
  { label: 'bt:lod1', opts: { level: 'lod1' } },
  { label: 'bt:lod1:glass', opts: { level: 'lod1', glass: true } },
  { label: 'bt:lod2', opts: { level: 'lod2' } },
  { label: 'bt:lod2:glass', opts: { level: 'lod2', glass: true } },
];

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
let job = null, state = { done: false, piece: null, ms: 0, frames: 0, worst: 0 };

/** The warm-up's own numbers (tests, the golden run's notes): { done, piece (the label in hand), ms (spent in all), frames, worst (the longest slice, ms) }. */
export const warmState = () => ({ ...state });
/** Start over (a new game, tests). */
export function resetBeetleWarm() { job = null; state = { done: false, piece: null, ms: 0, frames: 0, worst: 0 }; }

/** The job: the model's load (the module's fetch and decode), then each piece's polygons, its baked mesh, and its card copy. `drawer` is the models' drawer (gpu-models-draw.js gpuModels(): null where the card does not draw the models: the polygons only). */
function* warmJob(getDrawer) {
  loadBeetle();
  while (beetleStatus() === 'loading' || beetleStatus() === 'idle') yield;
  if (beetleStatus() !== 'ready') return;
  for (const piece of WARM_PIECES) {
    state.piece = piece.label;
    const polys = yield* beetlePolysGen(piece.opts);
    if (!polys || !polys.length) continue;
    polys.beetle = true; // (beetleMeshOf's tag(): the mesh is the Beetle's, posed by its rig)
    let G = getDrawer();
    if (!G) continue; // (the processor draws the models: nothing to bake or send)
    const label = `${piece.label}#${G.store.uid(polys)}`; // (the label planScene bakes it under: its mesh's label and the polygons' own number)
    const entry = yield* G.store.meshJob(label, polys, 'poly');
    yield; // (the card's copy goes up in a frame of its own: one call of the card's, 10 to 30 ms for the full level)
    G = getDrawer();
    if (G && G.store.meshes.get(label) === entry) G.meshOf(entry);
    yield;
  }
  state.piece = null;
}

/**
 * Called each frame while the Beetle is wanted soon (the ship landing or landed, with a Beetle aboard): works the job for up to `ms` milliseconds (a slice is a millisecond or two of work; a call
 * that has had the budget leaves the rest for the next frame). getDrawer: () => the models' drawer or null. Returns true once everything is ready.
 */
export function warmBeetle(getDrawer, ms = 2) {
  if (state.done) return true;
  if (!job) job = warmJob(getDrawer);
  const t0 = now();
  let slice = 0;
  try {
    for (;;) {
      const s0 = now(), r = job.next();
      slice = Math.max(slice, now() - s0);
      if (r.done) { state.done = true; break; }
      if (now() - t0 >= ms) break;
    }
  } catch (e) { state.done = true; state.error = String((e && e.message) || e); } // (anything wrong: the deploy frame does it as it always did)
  const spent = now() - t0;
  state.ms += spent; state.frames++; state.worst = Math.max(state.worst, spent);
  return state.done;
}
