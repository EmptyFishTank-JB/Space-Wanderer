// Worlds made ready between frames. A generated world's ground and map are real work: its plates (~50 ms), the six faces of
// its cube map (~120 ms), a living world's drainage (~340-440 ms: priority flood, flow accumulation, the river raster), its
// 384 x 192 map (~290 ms), and the 1024 x 512 fine map the card reads from orbit (~3 s). Done whole on the first height or
// the first look at the world, that is a stall of up to a second just as the player arrives. Here each is a job that
// yields every fraction of a millisecond (terrain.js terrainJob / facesGen / startRivers, celestial.js textureJob /
// hiTextureJob), and tick() runs the nearest world's job (the jump or gravity drive target first) for a small budget a
// frame, so it's all done while the world is still far off. Until a map is ready celestial.js hands the renderer a cheap
// coarse one; the drainage's carving fades in over 2.5 s when it lands (relief without rivers must not pop), and a
// player who is low over a world gets it finished at once (settle), so the ground never changes under a landed ship.
// Pure apart from the clock: tick() works from a scene, a camera point and a time step.
import { hasPlates, terrainFor, peekTerrain, terrainJob, startRivers, fadeRivers, settleRivers, riversState, facesGen, facesBuilt, adoptTerrain } from './terrain.js';
import { submit, jobsAvailable } from '../jobs/pool.js';
import { defaultVersion } from './terrain-version.js';
import { warmSea } from './sea.js';
import { warmGround } from './ground.js';
import { v3, rotate, relief, solid } from './world3d.js';
import { giantFieldJob, hasGiantField } from './giantflow.js';
import { onSystemLeft } from '../render/resource-life.js';
import { hullsAhead } from '../ships/index.js';
import { bodyTexture, textureJob, plainTextureJob, hiTextureJob, dropHiTexture, dropHiTexturesExcept, wantedTextures, textureNow, textureReady, setLazyTextures, textureBytes, textureHasHi as hiReady, adoptTexture, adoptHiTexture, HI_W, HI_H } from '../render/celestial.js';

/** The knobs: budgetMs a frame (more for a world the player is near: nearK), how far (in the world's radii) worlds are made ready from, how near the fine map is wanted, and when the player counts as low (settled whole). */
export const PREP = { shipMs: 1, giantR: 1e5, giantMs: 1.5, plainK: 1e-7, plainMs: 2, seaR: 4, seaMs: 2, groundK: 4, groundMs: 2, budgetMs: 1.5, nearK: 2, farR: 2500, hiR: 14, hiTargetR: 200, hiMs: 3, hiDropR: 100, lowR: 1.6, maxHi: 3, fadeLowR: 3 };

const jobs = new Map(); // key → { gen, kind }
const plainKept = new Set(); // (the plain worlds whose maps are made: not asked about again each frame)
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/** What the last frames cost: the longest tick, the ticks' total, and the ticks run; and the worker jobs' results taken in (their count, and the main thread's time for it: its total and longest). */
export const prepStats = { worst: 0, total: 0, ticks: 0, settled: 0, adopted: 0, adoptMs: 0, adoptWorst: 0 };
export const resetPrepStats = () => { Object.assign(prepStats, { worst: 0, total: 0, ticks: 0, settled: 0, adopted: 0, adoptMs: 0, adoptWorst: 0 }); };

// ---- the job workers' way (src/jobs/pool.js, src/jobs/world-jobs.js; docs/engine/workers.md) ----
// Where there are module workers, a plate world's base (plates, faces, drainage, base map), its fine map and a plain world's map are made there, every world in reach
// at once (nearest first: the job's priority), and taken in when they come back (terrain.js adoptTerrain, celestial.js adoptTexture / adoptHiTexture: the same bytes
// as the slices here make). The slices stay: where there are no workers, for a world whose job failed, and for settling (a low world made whole now).
let prepWorkers = true;
/** Worker jobs on or off (off: everything sliced here, as before). */
export function setPrepWorkers(on) { prepWorkers = !!on; }
const useWorkers = () => prepWorkers && jobsAvailable();
const mainOnly = new Set(); // (worlds whose worker job failed: theirs is made here)
/**
 * The plates and faces of a system's plate worlds sent for at once, from their records (a jump's destination, as soon as its system is known: continuum.js
 * destinationJob, before systemScene, which reads the heights of some of them and would build their plates here). records: the system's bodies (space/system.js);
 * texSeed: the scene's (world3d.js systemScene: strHash of the system's id). Returns ready() (all in, or not coming: a failed job), or null where there are no workers.
 */
export function prefetchPlates(records, texSeed) {
  if (!useWorkers()) return null;
  const want = [];
  for (const b of records || []) {
    if (!b || !hasPlates(b) || peekTerrain(b, texSeed)) continue;
    const key = `${texSeed}:${b.id}`, pk = `${key}:plates`;
    if (mainOnly.has(key)) continue;
    want.push(b);
    if (!jobs.has(pk) && !jobs.has(key)) postJob(pk, 'world-plates', b, texSeed, { priority: -2e5, affinity: key }, (P) => { adoptTerrain(b, texSeed, P); jobs.delete(pk); });
  }
  return () => want.every((b) => peekTerrain(b, texSeed) || !jobs.has(`${texSeed}:${b.id}:plates`));
}
/** Whether a world's base is all made on this thread: its plates, faces, drainage (landed) and base map. */
function builtHere(b, ts) { const P = peekTerrain(b, ts); if (!P || !facesBuilt(P) || !textureReady(b, ts)) return false; const st = riversState(P); return st === 'none' || st === 'ready' || st === 'fading'; }
/** A job let go: a worker's is cancelled. */
function dropJob(key) { const j = jobs.get(key); if (j && j.h) j.h.cancel(); return jobs.delete(key); }
/** A job posted to the workers: its entry, or null (no workers: the caller slices it here). take(result) runs when it comes back, if the entry is still the one kept. */
function postJob(key, kind, b, sysSeed, opts, take) {
  const h = submit(kind, { b, sysSeed, tv: defaultVersion() }, opts);
  if (!h) return null;
  const job = { kind: kind === 'world-base' ? 'base' : kind, h, worker: true };
  jobs.set(key, job);
  h.promise.then((r) => {
    if (jobs.get(key) !== job) return;
    job.h = null;
    const t0 = now();
    take(r, job);
    const ms = now() - t0;
    prepStats.adopted++; prepStats.adoptMs += ms; prepStats.adoptWorst = Math.max(prepStats.adoptWorst, ms);
  }, (e) => {
    if (jobs.get(key) !== job) return;
    jobs.delete(key);
    if (!(e && e.cancelled)) mainOnly.add(key.replace(/:(hi|plain|plates)$/, '')); // (it failed there: made here from now on)
  });
  return job;
}

/** The game turns the lazy maps on (a plate world's texture asked for before it's ready is a coarse stand-in, the real one built here). */
export function enableWorldPrep(on = true) { setLazyTextures(on); }

/** One world's whole base preparation: plates, faces, drainage, then its texture; a generator. */
function* baseJob(b, seed) {
  const tj = terrainJob(b, seed); if (tj) yield* tj;
  const P = terrainFor(b, seed);
  if (!P) return;
  yield* facesGen(P);
  if (P.living) { startRivers(P); if (P.rivJob) yield* P.rivJob; }
  const t = textureJob(b, seed); if (t) yield* t;
}

const bodyOf = (scene) => (b) => b.b && b.texSeed !== undefined && b.b.radiusKm && hasPlates(b.b);
const keyOf = (body) => `${body.texSeed}:${body.b.id}`;

/**
 * Called each frame with the scene, the camera's world point (km) and the step (s): picks the worlds in reach (the
 * target and anything within PREP.farR radii, or asked for by the renderer), nearest first, and runs their jobs for the
 * frame's budget. opts: { targetId, budgetMs }. Returns what was done: { ms, ran, settled, pending (the unfinished jobs and seas of the worlds in reach: 0 when all is ready) }.
 * A world with seas also has its sea's spectra made ready (sea.js warmSea: the patch under the eye and the ones it is about to need), PREP.seaMs a frame, from PREP.seaR radii out.
 */
export function prepTick(scene, camP, dt, opts = {}) {
  const t0 = now(), budget = opts.budgetMs ?? PREP.budgetMs;
  const out = { ms: 0, ran: 0, settled: 0, pending: 0 };
  if (!scene || !camP) return out;
  const ok = bodyOf(scene), asked = new Set(wantedTextures().map((w) => `${w.sysSeed}:${w.b.id}`));
  const cand = [];
  for (const body of scene.bodies) {
    if (!ok(body)) continue;
    const dR = Math.hypot(camP[0] - body.c[0], camP[1] - body.c[1], camP[2] - body.c[2]) / body.R, key = keyOf(body);
    if (body.id === opts.targetId || dR < PREP.farR || asked.has(key)) cand.push({ body, key, dR, pri: body.id === opts.targetId ? Math.min(dR, 1e3) * 0.01 : dR });
  }
  cand.sort((p, q) => p.pri - q.pri);
  // the worlds' own state first: settle the low ones, fade the landed drainage in the high ones
  for (const c of cand) {
    const P = peekTerrain(c.body.b, c.body.texSeed);
    if (c.dR < PREP.lowR) { if (settleWorld(c.body, P || terrainFor(c.body.b, c.body.texSeed))) out.settled++; }
    else if (P && riversState(P) === 'fading' && c.dR > PREP.fadeLowR) fadeRivers(P, dt);
    else if (P && riversState(P) === 'fading') settleRivers(P); // (come near before the fade was done: finish it, the ground stays as it is from here on)
  }
  // then the jobs, the nearest world's first, until the frame's budget is spent
  let hiHeld = 0;
  const end = t0 + budget * (cand.length && cand[0].dR < 6 ? PREP.nearK : 1);
  const wk = useWorkers();
  for (const c of cand) {
    if (wk && !mainOnly.has(c.key) && !(jobs.get(c.key) && jobs.get(c.key).gen)) { // (the workers' way: every world in reach posted at once; nothing here spends the frame)
      const b = c.body.b, ts = c.body.texSeed;
      let job = jobs.get(c.key);
      if (!job && builtHere(b, ts)) { job = { kind: 'base', done: true }; jobs.set(c.key, job); } // (made here already, as by a settle: nothing to post)
      if (!job && !peekTerrain(b, ts)) { const pk = `${c.key}:plates`; if (!jobs.has(pk)) postJob(pk, 'world-plates', b, ts, { priority: c.pri - 1e5, affinity: c.key }, (P) => { adoptTerrain(b, ts, P); jobs.delete(pk); }); } // (the plates and faces first, quick: the renderer's first look at the world (its coarse map, its heights) reads them, and would build them here)
      if (!job) job = postJob(c.key, 'world-base', b, ts, { priority: c.pri, affinity: c.key }, (r, jb) => { if (r) { adoptTerrain(b, ts, r.P); adoptTexture(b, ts, r.t); } jb.done = true; });
      else if (job.h) job.h.setPriority(c.pri);
      if (job && job.done && textureReady(b, ts) && !hiReady(b, ts) && (c.dR < PREP.hiR || (c.body.id === opts.targetId && c.dR < PREP.hiTargetR)) && hiHeld < PREP.maxHi) {
        hiHeld++;
        const hk = `${c.key}:hi`;
        if (!jobs.has(hk)) postJob(hk, 'world-hi', b, ts, { priority: c.pri, affinity: c.key }, (hi) => { adoptHiTexture(b, ts, hi); jobs.delete(hk); });
      }
      if (job) continue;
    }
    if (now() >= end) break;
    let job = jobs.get(c.key);
    if (!job) { job = { gen: baseJob(c.body.b, c.body.texSeed), kind: 'base' }; jobs.set(c.key, job); }
    if (!runJob(c.key, job, end)) { out.ran++; break; } // (the nearest unfinished job takes the frame)
    out.ran++;
    // the fine map once the base map is built and the world is near (or the target at not too long a way)
    const t = textureReady(c.body.b, c.body.texSeed);
    const wantHi = t && (c.dR < PREP.hiR || (c.body.id === opts.targetId && c.dR < PREP.hiTargetR)) && hiHeld < PREP.maxHi;
    if (wantHi) {
      hiHeld++;
      const hk = `${c.key}:hi`;
      let hj = jobs.get(hk);
      if (!hj) { const g = hiTextureJob(c.body.b, c.body.texSeed); if (g) { hj = { gen: g, kind: 'hi' }; jobs.set(hk, hj); } }
      if (hj && !runJob(hk, hj, Math.max(end, t0 + PREP.hiMs))) break; // (the fine map is the long job, ~1.7 s of work: it gets a little more of a frame)
    }
  }
  // the seas of the worlds that have them, made ready for the eye's patch and the ones next to it (the handoff to the near sea wants them in one frame)
  for (const body of scene.bodies) {
    if (!body.seas || !body.basis || !body.axis || body.kind === 'star') continue;
    const d = v3.sub(camP, body.c);
    if (Math.hypot(d[0], d[1], d[2]) / body.R > PREP.seaR) continue;
    if (!warmSea(body, v3.norm(rotate(d, body.axis, -body.spin)), now() + PREP.seaMs)) out.pending++;
  }
  // the plain worlds of the system (apparent radius over PREP.plainK, the biggest first: the Moon from the ground, then the planets, then the far moons: all but the farthest specks), their maps made in slices before the first frame that draws them. Each is 50 ms whole;
  // the flight renderer asks for the map of every world it sets up, down to a speck, so the first sight of each was a frame of its own.
  const plain = [];
  for (const body of scene.bodies) {
    if (!body.b || body.kind === 'star' || body.texSeed === undefined || ok(body) || plainKept.has(keyOf(body))) continue;
    const d = v3.sub(camP, body.c), dist = Math.hypot(d[0], d[1], d[2]), ang = body.R / Math.max(dist, 1e-9);
    if (ang > PREP.plainK && dist >= body.R) plain.push([ang, body]);
  }
  if (plain.length) {
    plain.sort((p, q) => q[0] - p[0]);
    if (wk) { // (the workers' way: all of them posted, the biggest first)
      plain.forEach(([, body], i) => {
        const key = `${keyOf(body)}:plain`;
        if (mainOnly.has(keyOf(body))) return;
        out.pending++;
        if (jobs.has(key)) return;
        const b = body.b, ts = body.texSeed;
        postJob(key, 'plain-tex', b, ts, { priority: 0.5 + i * 0.01 }, (t) => { if (t) adoptTexture(b, ts, t); plainKept.add(keyOf(body)); jobs.delete(key); });
      });
    }
    if (!wk || plain.some(([, body]) => mainOnly.has(keyOf(body)))) for (const [, body] of plain) {
      const key = `${keyOf(body)}:plain`;
      if (wk && !mainOnly.has(keyOf(body))) continue;
      let job = jobs.get(key);
      if (!job) { const g = plainTextureJob(body.b, body.texSeed); if (!g) { plainKept.add(keyOf(body)); continue; } job = { gen: g, kind: 'plain' }; jobs.set(key, job); }
      out.pending++;
      runJob(key, job, now() + PREP.plainMs);
      break; // (one a frame)
    }
  }
  // a giant's clouds' field (giantflow.js), made a slice a frame once its map is in and it is within PREP.giantR radii, before the first frame that draws its disc (render.js
  // flowFor built it whole there: ~30 ms once a giant). Keyed as the renderer keys it (the scene's texture seed); only the real map, never the coarse stand-in, which the field would keep.
  for (const body of scene.bodies) {
    if (!body.b || body.kind === 'star' || solid(body)) continue;
    const ts = scene.texSeed ?? body.texSeed;
    if (ts === undefined || hasGiantField(body, ts) || !textureReady(body.b, ts)) continue;
    if (Math.hypot(camP[0] - body.c[0], camP[1] - body.c[1], camP[2] - body.c[2]) / body.R > PREP.giantR) continue;
    const key = `${keyOf(body)}:field`;
    let job = jobs.get(key);
    if (!job) { job = { gen: giantFieldJob(body, bodyTexture(body.b, ts), ts), kind: 'field' }; jobs.set(key, job); }
    out.pending++;
    runJob(key, job, now() + PREP.giantMs);
    break; // (one a frame)
  }
  // the ground of a world with a relief, its rings made ready while the eye is still above where the ground takes over (render.js groundBody: min(300 km, 8% of the radius)) and for as long as it is under it,
  // so the grids it wants next are there. Only the first world in reach that still has some to make takes the frame's slice.
  for (const body of scene.bodies) {
    if (!body.relief || !body.basis || !body.axis || body.kind === 'star') continue;
    const d = v3.sub(camP, body.c), alt = Math.hypot(d[0], d[1], d[2]) - body.R;
    if (alt <= 0 || alt > PREP.groundK * Math.min(300, body.R * 0.08)) continue;
    const nb = v3.norm(rotate(d, body.axis, -body.spin));
    if (!warmGround(body, nb, Math.max(0.0005, alt - relief(body, nb)), now() + PREP.groundMs)) { out.pending++; break; }
  }
  // the built hulls the traffic flies (ships/index.js), made a slice a frame before the first one shows (its build was a frame's stall: docs/engine/hitches.md)
  if (hullsAhead(now() + PREP.shipMs)) out.pending++;
  // far worlds let go of their fine maps
  for (const body of scene.bodies) {
    if (!ok(body)) continue;
    const dR = Math.hypot(camP[0] - body.c[0], camP[1] - body.c[1], camP[2] - body.c[2]) / body.R;
    if (dR > PREP.hiDropR) { if (dropHiTexture(body.b, body.texSeed)) dropJob(`${keyOf(body)}:hi`); else if (jobs.get(`${keyOf(body)}:hi`)?.h) dropJob(`${keyOf(body)}:hi`); }
  }
  for (const c of cand) { const j = jobs.get(c.key); if (!j || !j.done) out.pending++; if (jobs.has(`${c.key}:hi`)) out.pending++; }
  out.ms = now() - t0;
  prepStats.total += out.ms; prepStats.ticks++; prepStats.worst = Math.max(prepStats.worst, out.ms);
  return out;
}

/**
 * The ship has left a system for `scene`'s (resource-life.js systemLeft, from continuum.js commitArrival): the jobs of worlds not in the new scene are let go (an unfinished one holds
 * its half-built plates or maps: one or two a system left, kept for the session before), and so are those worlds' fine maps (2 MB each; the far worlds' are let go each frame, but only
 * the live scene's were looked at, so a system's left behind stayed). Their base maps and plates stay in their own caches (celestial.js, terrain.js: kept to a number of worlds), so a
 * return finds them. Returns { jobs, hi } let go.
 */
export function leaveWorlds(scene) {
  const keep = new Set(), bodies = (scene && scene.bodies) || [];
  for (const b of bodies) if (b.b && b.texSeed !== undefined) keep.add(keyOf(b));
  let n = 0;
  for (const k of [...jobs.keys()]) if (!keep.has(k.replace(/:(hi|plain|plates)$/, ''))) { dropJob(k); n++; }
  for (const k of [...plainKept]) if (!keep.has(k)) plainKept.delete(k);
  return { jobs: n, hi: dropHiTexturesExcept(bodies) };
}
onSystemLeft((from, to, scene) => { if (scene) leaveWorlds(scene); });
/** How many jobs are held (finished base jobs are kept as marks): for the tests and the memory report. */
export const prepJobCount = () => jobs.size;

/** Run a job until the time is up; true when it finished (and is forgotten). */
function runJob(key, job, end) {
  for (;;) {
    const r = job.gen.next();
    if (r.done) { if (job.kind === 'base') job.done = true; else jobs.delete(key); return true; }
    if (now() >= end) return false;
  }
}

/** A world made ready whole, now (the player is low over it): the faces, the drainage, the map. True if anything had to be finished. */
export function settleWorld(body, P = terrainFor(body.b, body.texSeed)) {
  if (!P) return false;
  let did = false;
  const st = riversState(P);
  if (!facesBuilt(P)) { for (const _ of facesGen(P)); did = true; }
  if (st === 'idle' || st === 'building' || st === 'fading') { settleRivers(P); did = true; }
  if (!textureReady(body.b, body.texSeed)) { textureNow(body.b, body.texSeed); did = true; }
  dropJob(keyOf(body)); // (a worker's job for it, still out, is let go: what it would bring is made here now)
  if (did) prepStats.settled++;
  return did;
}

/** What a world's preparation has done: for the tests and the memory report. */
export function prepState(body) {
  const P = peekTerrain(body.b, body.texSeed);
  return { rivers: riversState(P), faces: !!P && facesBuilt(P), texture: textureReady(body.b, body.texSeed), bytes: textureBytes(body.b, body.texSeed), job: jobs.has(keyOf(body)), hi: hiReady(body.b, body.texSeed) };
}
export { HI_W, HI_H };
