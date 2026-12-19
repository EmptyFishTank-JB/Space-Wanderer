// Worlds made ready between frames. A generated world's ground and map are real work: its plates (~50 ms), the six faces of
// its cube map (~120 ms), a living world's drainage (~340-440 ms: priority flood, flow accumulation, the river raster), its
// 384 x 192 map (~290 ms), and the 1024 x 512 fine map the card reads from orbit (~3 s). Done whole on the first height or
// the first look at the world, that is a stall of up to a second just as the player arrives. Here each is a job that
// yields every fraction of a millisecond (terrain.js terrainJob / facesGen / startRivers, celestial.js textureJob /
// hiTextureJob), and tick() runs the nearest world's job (the jump or supercruise target first) for a small budget a
// frame, so it's all done while the world is still far off. Until a map is ready celestial.js hands the renderer a cheap
// coarse one; the drainage's carving fades in over 2.5 s when it lands (relief without rivers must not pop), and a
// player who is low over a world gets it finished at once (settle), so the ground never changes under a landed ship.
// Pure apart from the clock: tick() works from a scene, a camera point and a time step.
import { hasPlates, terrainFor, peekTerrain, terrainJob, startRivers, fadeRivers, settleRivers, riversState, facesGen, facesBuilt } from './terrain.js';
import { textureJob, hiTextureJob, dropHiTexture, wantedTextures, textureNow, textureReady, setLazyTextures, textureBytes, textureHasHi as hiReady, HI_W, HI_H } from '../render/celestial.js';

/** The knobs: budgetMs a frame (more for a world the player is near: nearK), how far (in the world's radii) worlds are made ready from, how near the fine map is wanted, and when the player counts as low (settled whole). */
export const PREP = { budgetMs: 1.5, nearK: 2, farR: 2500, hiR: 14, hiTargetR: 200, hiMs: 3, hiDropR: 100, lowR: 1.6, maxHi: 3, fadeLowR: 3 };

const jobs = new Map(); // key → { gen, kind }
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/** What the last frames cost: the longest tick, the ticks' total, and the ticks run. */
export const prepStats = { worst: 0, total: 0, ticks: 0, settled: 0 };
export const resetPrepStats = () => { prepStats.worst = 0; prepStats.total = 0; prepStats.ticks = 0; prepStats.settled = 0; };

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
 * frame's budget. opts: { targetId, budgetMs }. Returns what was done: { ms, ran, settled }.
 */
export function prepTick(scene, camP, dt, opts = {}) {
  const t0 = now(), budget = opts.budgetMs ?? PREP.budgetMs;
  const out = { ms: 0, ran: 0, settled: 0 };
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
  for (const c of cand) {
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
  // far worlds let go of their fine maps
  for (const body of scene.bodies) {
    if (!ok(body)) continue;
    const dR = Math.hypot(camP[0] - body.c[0], camP[1] - body.c[1], camP[2] - body.c[2]) / body.R;
    if (dR > PREP.hiDropR) { if (dropHiTexture(body.b, body.texSeed)) jobs.delete(`${keyOf(body)}:hi`); }
  }
  out.ms = now() - t0;
  prepStats.total += out.ms; prepStats.ticks++; prepStats.worst = Math.max(prepStats.worst, out.ms);
  return out;
}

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
  jobs.delete(keyOf(body));
  if (did) prepStats.settled++;
  return did;
}

/** What a world's preparation has done: for the tests and the memory report. */
export function prepState(body) {
  const P = peekTerrain(body.b, body.texSeed);
  return { rivers: riversState(P), faces: !!P && facesBuilt(P), texture: textureReady(body.b, body.texSeed), bytes: textureBytes(body.b, body.texSeed), job: jobs.has(keyOf(body)), hi: hiReady(body.b, body.texSeed) };
}
export { HI_W, HI_H };
