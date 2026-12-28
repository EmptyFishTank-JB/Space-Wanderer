// The herd animals' models made ready ahead of their first sight. The Frosthorn's first frame used to do it all at once: unpack its levels into
// polygons (190 ms) and bake the full one for the card (230 ms), about 240 ms on the owner's card (W5). Here each species a world has is made a
// millisecond or two a frame from the moment its world is near (render-post.js asks while the ground is drawn, which is from 300 km up): the module's
// fetch, the model's polygons (and a wild species' recoloring and stretching), each level baked into the card's records under the label gpu-herds.js
// draws it by, and its card copy sent up in a frame of its own. The first frame that draws an animal finds it all there. The same pieces the draw would
// make, so nothing is made twice (beetle-warm.js does the same for the Trailglass Beetle). Pure apart from the clock and the drawer it is handed.
import { herdModelJob } from './herd-model.js';
import { trackCache, onSystemLeft, bytesDeep } from '../render/resource-life.js';

/** What a job yields while it waits on a fetch (the warm-up moves on rather than spin). */
export const WAIT = 'wait';
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const ready = new Map(); // species id -> the model (the last asked for last)
const jobs = new Map(); // species id -> { sp, job, stage, model, level }
/**
 * How many species' models are kept (docs/crash-memory/README.md): every living world has its own wild species (wild.js: three herds, a flier, a shore
 * kind), each model a few MB of polygons, and they were kept for the session, so a flight past many living worlds grew without end. The least recently
 * drawn goes past this (about the last five worlds'); it is made again, the same, if its world is visited again.
 */
export const READY_KEPT = 24;
const keep = (id, model) => { ready.delete(id); ready.set(id, model); while (ready.size > READY_KEPT) ready.delete(ready.keys().next().value); };
trackCache('animal models (herd-warm.js)', () => { let bytes = 0; for (const m of ready.values()) bytes += bytesDeep(m, 2); return { n: ready.size, cap: READY_KEPT, jobs: jobs.size, bytes }; });
// a system left: the jobs still under way for its worlds' species let go (an unfinished one holds a half-made model; asked for again, it starts afresh)
onSystemLeft(() => { for (const [id, j] of jobs) if (!j.urgent) jobs.delete(id); });
let stats = { ms: 0, frames: 0, worst: 0, done: 0, errors: 0 };

/** The warm-up's numbers (tests, the shots' notes): { ms (spent in all), frames, worst (the longest call, ms), done (species ready), errors, pending }. */
export const faunaWarmState = () => ({ ...stats, pending: jobs.size });
/** Forget everything (tests). */
export function resetFaunaWarm() { ready.clear(); jobs.clear(); stats = { ms: 0, frames: 0, worst: 0, done: 0, errors: 0 }; }

/** A species' model once ready, else null. */
export const faunaModel = (sp) => { const m = ready.get(sp.id); if (m) keep(sp.id, m); return m || null; }; // (asked for each frame it is drawn: kept longest)
/** How many species' models are kept now (for the tests). */
export const faunaKept = () => ready.size;

/** The model job of a species: a wild one's own (wild.js), or a herds.js species' module through herd-model.js. */
function* modelJob(sp, slice) {
  if (sp.job) return yield* sp.job(slice);
  let mod = null, err = null;
  sp.load().then((m) => { mod = m; }, (e) => { err = e; });
  while (!mod && !err) yield WAIT;
  if (err) throw err;
  return yield* herdModelJob(mod.MODEL, slice);
}

/** The labels gpu-herds.js bakes a species' levels under. */
export const levelLabel = (sp, level) => `herd:${sp.id}:${level}`;

/** The whole job for a species: its model, then each level baked (and sent up, a frame each) where there is a drawer. getDrawer: () => the models' drawer or null. */
function* warmJob(sp, getDrawer, slice) {
  const model = yield* modelJob(sp, slice);
  model.shade = shadeOf(sp, model);
  keep(sp.id, model);
  stats.done++;
  for (let level = 0; level < model.levels.length; level++) {
    let G = getDrawer && getDrawer();
    if (!G || !G.store) continue;
    const label = levelLabel(sp, level), entry = yield* G.store.meshJob(label, model.levels[level], 'poly', slice);
    yield; // (the card's copy goes up in a frame of its own)
    G = getDrawer();
    if (G && G.meshOf && G.store.meshes.get(label) === entry) G.meshOf(entry);
    yield;
  }
}

/** The dark disc under a wild animal (gpu-herds.js), by its size: [half length, half width]; null for a flier; undefined (the Frosthorn's own) for a herds.js species. */
function shadeOf(sp, model) {
  if (sp.shade !== undefined) return sp.shade; // (a species that says its own: nyxar.js)
  if (!sp.wild) return undefined; // (a herds.js species: the Frosthorn's own disc)
  if (sp.role === 'flier') return null;
  let w = 0;
  for (const p of model.levels[model.levels.length - 1]) for (const q of p.pts) w = Math.max(w, Math.abs(q[1]));
  return [model.dimensions.length * 0.42, Math.max(0.2, w * 0.9)];
}

/** Ask for a species (its job queued once). `urgent`: it is wanted on screen now (gpu-herds.js), so the warm-up works harder. */
export function wantFauna(sp, getDrawer = null, urgent = false) {
  if (ready.has(sp.id)) return;
  let j = jobs.get(sp.id);
  if (!j) { j = { sp, job: null, urgent, getDrawer }; jobs.set(sp.id, j); }
  if (urgent) j.urgent = true;
  if (getDrawer) j.getDrawer = getDrawer;
}

/**
 * Called each frame while animals are wanted soon: works the queued jobs for up to `ms` milliseconds (6 when one is wanted on screen now). Returns
 * true once nothing is left.
 */
export function warmFauna(getDrawer, ms = 2, slice = 120) {
  if (!jobs.size) return true;
  const t0 = now(), budget = [...jobs.values()].some((j) => j.urgent) ? Math.max(ms, 6) : ms;
  try {
    for (const [id, j] of jobs) {
      if (!j.job) j.job = warmJob(j.sp, () => (getDrawer ? getDrawer() : j.getDrawer ? j.getDrawer() : null), slice);
      let r;
      try { r = j.job.next(); } catch (e) { stats.errors++; console.warn(`fauna: ${id} did not load: ${e && e.message}`); jobs.delete(id); continue; }
      if (r.done) { jobs.delete(id); continue; }
      while (r.value !== WAIT && now() - t0 < budget) { r = j.job.next(); if (r.done) { jobs.delete(id); break; } }
      if (now() - t0 >= budget) break;
    }
  } finally {
    const spent = now() - t0;
    stats.ms += spent; stats.frames++; stats.worst = Math.max(stats.worst, spent);
  }
  return !jobs.size;
}

/** Every species given made ready now, whatever it costs (tools and tests). */
export async function loadFaunaNow(species, getDrawer = null) {
  for (const sp of species) {
    if (ready.has(sp.id)) continue;
    const job = warmJob(sp, getDrawer || (() => null), Infinity);
    for (;;) { const r = job.next(); if (r.done) break; await new Promise((ok) => setTimeout(ok, 0)); }
    jobs.delete(sp.id);
  }
}
