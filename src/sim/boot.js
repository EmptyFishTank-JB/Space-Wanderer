// Boot sequence shared by the browser and Node: restore (or create) the
// traveler, catch up on the time nobody was watching, persist, and hand back
// a state ready for the live runner. Storage backends are injected.
import { createInitialState } from './state.js';
import { catchUp, planCatchup } from './catchup.js';
import { emit, drain } from './events.js';

// runChunk: catchup.js's, a chunk done elsewhere (a job worker: src/jobs/sim-jobs.js workerChunks). defer: return as soon as the traveler is restored, with the
// catch-up running on (catchingUp: a promise of the plan, null where there's nothing to catch up), the state changed in place as each chunk lands, so the
// page can mount and show its loading screen meanwhile (src/main.js); the result once it lands is the same.
export async function bootSimulation({ data, snapshots, journal, now = () => Date.now(), seed, onProgress, checkpointEvery = 4, yieldFn, runChunk = null, defer = false }) {
  let state = snapshots.load();
  if (!state) {
    state = createInitialState(data, { seed: seed ?? `traveler-${now()}` });
    state.wallMs = now();
    emit(state, 'catchup', { mode: 'genesis', seconds: 0 });
    await journal.append(drain(state));
    snapshots.save(state);
    return { state, fresh: true, plan: { simulate: 0, torpor: 0 }, catchingUp: null };
  }
  const elapsed = Math.max(0, (now() - state.wallMs) / 1000);
  // Long catch-ups save consistent checkpoints as they go, so closing the
  // tab part-way loses nothing and never double-counts the gap.
  const opts = {
    onEvents: (evs) => journal.append(evs),
    onProgress,
    advanceWall: true,
    onCheckpoint: (s, n) => { if (n % checkpointEvery === 0) snapshots.save(s); },
  };
  if (yieldFn) opts.yieldFn = yieldFn;
  if (runChunk) opts.runChunk = runChunk;
  const finish = async () => {
    const plan = await catchUp(state, data, elapsed, opts);
    if (plan.simulate > 0) {
      emit(state, 'catchup', { mode: 'simulated', seconds: plan.simulate });
      await journal.append(drain(state));
    }
    snapshots.save(state);
    return plan;
  };
  if (defer) {
    const plan = planCatchup(data, elapsed);
    if (plan.simulate > 0 || plan.torpor > 0) return { state, fresh: false, plan, catchingUp: finish() };
  }
  const plan = await finish();
  return { state, fresh: false, plan, catchingUp: null };
}
