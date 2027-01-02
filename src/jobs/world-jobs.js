// The worlds' preparation as jobs for the workers (src/jobs/pool.js; driven by src/flight/world-prep.js): a plate world's plates, cube faces, drainage and base
// map (worldBase), its 1024 x 512 fine map (worldHi), and a plain world's or a looked world's map (plainTex). Each runs the very generators world-prep.js steps on
// the main thread (terrain.js terrainJob / facesGen / startRivers, celestial.js textureJob / hiTextureJob / plainTextureJob) on the same body record, system seed
// and terrain version, so the results are the same bytes; the main thread takes them in (terrain.js adoptTerrain, celestial.js adoptTexture / adoptHiTexture).
// The worker keeps the plates and base map of the last few worlds it made (a world's fine map goes to the worker that made its base: the pool's affinity), and
// what it sends is a copy of what it keeps (a transferred buffer is gone from the sender).
import { terrainFor, terrainJob, facesGen, startRivers, capTerrainCache } from '../flight/terrain.js';
import { textureJob, hiTextureJob, plainTextureJob, bodyTexture, capTextureCache, forgetTexture, setLazyTextures } from '../render/celestial.js';
import { setDefaultVersion } from '../flight/terrain-version.js';

let capped = false;
function setup(tv) {
  if (!capped) { capTerrainCache(4); capTextureCache(6); setLazyTextures(false); capped = true; }
  setDefaultVersion(tv ?? null);
}
/** The plates without what can't cross to another thread or is this thread's own (a job's generator). */
const portable = (P) => { const { rivJob, ...rest } = P; return rest; };

/** A plate world's plates and cube faces (the quick part, ~50 + ~120 ms: what the main thread's first look at the world reads, its coarse map and its heights, which
 * would build them here, the faces one at a time as they are sampled), a copy; the drainage and the maps follow in worldBase on the same worker. args: { b, sysSeed, tv }. */
export function* worldPlates({ b, sysSeed, tv }) {
  setup(tv);
  const tj = terrainJob(b, sysSeed); if (tj) yield* tj;
  const P = terrainFor(b, sysSeed);
  if (!P) return null;
  yield* facesGen(P);
  return structuredClone(portable(P));
}
/** Plates, faces, drainage and base map of a plate world: { P, t } (copies; null where it has no plates). args: { b, sysSeed, tv }. */
export function* worldBase({ b, sysSeed, tv }) {
  setup(tv);
  const tj = terrainJob(b, sysSeed); if (tj) yield* tj;
  const P = terrainFor(b, sysSeed);
  if (!P) return null;
  yield* facesGen(P);
  if (P.living) { startRivers(P); if (P.rivJob) yield* P.rivJob; }
  const tg = textureJob(b, sysSeed); if (tg) yield* tg;
  const t = bodyTexture(b, sysSeed);
  const { hi, ...base } = t;
  return structuredClone({ P: portable(P), t: base });
}
/** The fine map of a plate world (its base made first where this worker doesn't hold it): the hi object { rgba, ... }, or null. args: { b, sysSeed, tv }. */
export function* worldHi(args) {
  setup(args.tv);
  yield* worldBase(args); // (held already: a few steps; else made again, the same)
  const g = hiTextureJob(args.b, args.sysSeed);
  const t = bodyTexture(args.b, args.sysSeed);
  if (g) yield* g;
  const hi = t && t.hi;
  if (t) t.hi = null; // (sent, not kept: its buffers go with it)
  return hi || null;
}
/** A plain world's map, or a looked world's: the texture, or null where it's a plate world's. args: { b, sysSeed, tv }. */
export function* plainTex({ b, sysSeed, tv }) {
  setup(tv);
  const g = plainTextureJob(b, sysSeed);
  if (!g) return null;
  const t = yield* g;
  forgetTexture(b, sysSeed); // (sent, not kept)
  return t;
}
