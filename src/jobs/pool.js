// The job system: a small pool of module workers (src/jobs/worker.js) that run the game's heavy, deterministic generation off the main thread (docs/engine/workers.md).
// A job is a kind (src/jobs/kinds.js: a module and an export, the same function the main thread runs) and its arguments. The workers run the same code on the same
// inputs, so a job's result is the same bytes the main thread would have made; the main thread's way stays as it was, the fallback (no module workers, the tests,
// Node) and what a caller uses when it needs a thing at once.
//
//   submit(kind, args, { priority, affinity, transfer }) -> a handle { id, promise, cancel(), setPriority(p) }, or null where there are no workers (the caller
//     takes its main-thread way). Lower priority numbers run first; the same priority, first come. A job with an affinity key always runs on the same worker
//     (a world's fine map on the worker that made its plates, which it still holds). cancel() drops a queued job; one already running is told to stop (with
//     SharedArrayBuffer, a flag its generator reads at each step; else its result is let go when it comes) and its promise rejects with { cancelled: true }.
//   Results come back with their ArrayBuffers transferred (no copy); arguments may name buffers to transfer. Nothing is read back from the card.
//
// The pool is navigator.hardwareConcurrency - 2 workers (the main thread and the browser's own keep theirs), at most MAX_WORKERS, at least 1, each started only
// when a job needs it. setJobWorkers(false) keeps everything on the main thread (submit returns null); the tests set a worker factory of their own
// (tests/fixtures/node-worker.mjs: Node's worker_threads behind the Web Worker shape).

export const MAX_WORKERS = 8;
const FLAG_SLOTS = 1024;

let on = !(typeof location !== 'undefined' && /[?&]jobs=0\b/.test(location.search || '')), factory = null, pool = null; // (?jobs=0: everything on the main thread, to measure the difference)
/** Turns the pool on or off (off: submit returns null, every caller takes its main-thread way). Shuts down any workers running. */
export function setJobWorkers(v) { on = !!v; shutdownJobs(); }
/** Where workers come from: (url) => a Worker-shaped object ({ postMessage, onmessage, onerror, terminate }); null for the browser's own Worker. */
export function setJobWorkerFactory(f) { factory = f; shutdownJobs(); }
/** The size the pool would have here. */
export function poolSize(cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency) {
  return Math.max(1, Math.min(MAX_WORKERS, (cores || 4) - 2));
}
/** Whether a SharedArrayBuffer can be made and handed to workers (the page is cross-origin isolated, or Node). */
export function sharedOk() {
  if (typeof SharedArrayBuffer === 'undefined') return false;
  if (typeof globalThis.crossOriginIsolated === 'boolean' && !globalThis.crossOriginIsolated) return false;
  try { return new SharedArrayBuffer(8).byteLength === 8; } catch { return false; }
}

/** What the pool has done (for the tools and the memory report). */
export const jobStats = { submitted: 0, done: 0, cancelled: 0, failed: 0, workerMs: 0, recvMs: 0, recvWorst: 0, byKind: {} };
export const resetJobStats = () => { Object.assign(jobStats, { submitted: 0, done: 0, cancelled: 0, failed: 0, workerMs: 0, recvMs: 0, recvWorst: 0, byKind: {} }); };
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Every ArrayBuffer under a value (typed arrays' and plain ones'; shared ones left out: they are not transferred), each once. */
export function buffersOf(v, out = new Set(), depth = 0) {
  if (!v || typeof v !== 'object' || depth > 8) return out;
  if (ArrayBuffer.isView(v)) { if (v.buffer instanceof ArrayBuffer && v.buffer.byteLength) out.add(v.buffer); return out; }
  if (v instanceof ArrayBuffer) { if (v.byteLength) out.add(v); return out; }
  if (Array.isArray(v)) { for (const x of v) if (x && typeof x === 'object') buffersOf(x, out, depth + 1); return out; }
  if (v instanceof Map) { for (const x of v.values()) buffersOf(x, out, depth + 1); return out; }
  for (const k in v) { const x = v[k]; if (x && typeof x === 'object') buffersOf(x, out, depth + 1); }
  return out;
}

class Pool {
  constructor(size) {
    this.size = size; this.workers = []; this.queue = []; this.running = new Map(); this.nextId = 1; this.dead = false;
    this.flags = sharedOk() ? new Int32Array(new SharedArrayBuffer(FLAG_SLOTS * 4)) : null;
  }
  spawn(i) {
    let w;
    try { w = factory ? factory(new URL('./worker.js', import.meta.url)) : new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); } catch { return null; }
    const slot = { w, i, busy: null, ready: false };
    w.onmessage = (e) => { const t0 = clock(), d = e.data; this.reply(slot, d); const ms = clock() - t0; jobStats.recvMs += ms; jobStats.recvWorst = Math.max(jobStats.recvWorst, ms); }; // (the data's reading is the copy's cost on this thread: timed with the reply)
    w.onerror = (e) => this.fail(slot, e);
    if (this.flags) w.postMessage({ init: true, flags: this.flags });
    this.workers[i] = slot;
    return slot;
  }
  /** A worker that loaded nothing (a page or a shell that serves no module workers): the pool is shut and every job's promise rejects (their callers take the main-thread way). */
  fail(slot, e) {
    if (slot.ready) { // (one job threw outside its own try: that job fails, the worker is replaced)
      const job = slot.busy; slot.busy = null;
      try { slot.w.terminate(); } catch { /* gone */ }
      this.workers[slot.i] = undefined;
      if (job) { this.running.delete(job.id); jobStats.failed++; job.reject(new Error(String((e && e.message) || 'worker error'))); }
      this.pump(); return;
    }
    this.dead = true; on = false;
    const all = [...this.running.values(), ...this.queue];
    this.queue = []; this.running.clear();
    for (const s of this.workers) if (s) try { s.w.terminate(); } catch { /* gone */ }
    for (const j of all) { jobStats.failed++; j.reject(Object.assign(new Error('no job workers'), { noWorkers: true })); }
  }
  reply(slot, d) {
    if (!d || d.id === undefined) return;
    slot.ready = true;
    const job = this.running.get(d.id);
    if (slot.busy && slot.busy.id === d.id) slot.busy = null;
    if (job) {
      this.running.delete(d.id);
      if (this.flags) Atomics.store(this.flags, d.id % FLAG_SLOTS, 0);
      const k = jobStats.byKind[job.kind] || (jobStats.byKind[job.kind] = { n: 0, ms: 0, worst: 0 });
      job.state = 'done';
      if (job.cancelled) jobStats.cancelled++;
      else if (d.cancelled) { jobStats.cancelled++; job.reject({ cancelled: true }); }
      else if (d.error) { jobStats.failed++; job.reject(new Error(`${job.kind}: ${d.error}`)); }
      else { jobStats.done++; jobStats.workerMs += d.ms || 0; k.n++; k.ms += d.ms || 0; k.worst = Math.max(k.worst, d.ms || 0); job.resolve(d.result); }
    }
    this.pump();
  }
  submit(kind, args, opts) {
    const id = this.nextId++;
    let resolve, reject;
    const promise = new Promise((a, b) => { resolve = a; reject = b; });
    promise.catch(() => {}); // (a dropped job is not an unhandled rejection; callers that await it still see it)
    const job = { id, kind, args, priority: opts.priority ?? 0, affinity: opts.affinity ?? null, transfer: opts.transfer || null, resolve, reject, promise, cancelled: false };
    jobStats.submitted++;
    this.queue.push(job);
    const handle = {
      id, promise, kind,
      cancel: () => this.cancel(job),
      setPriority: (p) => { job.priority = p; },
      get state() { return job.cancelled ? 'cancelled' : job.state || 'queued'; },
    };
    this.pump();
    return handle;
  }
  cancel(job) {
    if (job.cancelled || job.state === 'done') return false;
    job.cancelled = true;
    const qi = this.queue.indexOf(job);
    if (qi >= 0) { this.queue.splice(qi, 1); jobStats.cancelled++; job.reject({ cancelled: true }); return true; }
    if (this.flags && this.running.has(job.id)) Atomics.store(this.flags, job.id % FLAG_SLOTS, job.id);
    job.reject({ cancelled: true }); // (at once: the caller moves on; the worker's reply, when it comes, is counted and let go)
    return true;
  }
  affinityOf(job) {
    if (job.affinity == null) return -1;
    let h = 2166136261; const s = String(job.affinity);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0) % this.size;
  }
  pump() {
    if (this.dead || !this.queue.length) return;
    // the queue by priority, then by age
    this.queue.sort((a, b) => a.priority - b.priority || a.id - b.id);
    for (let qi = 0; qi < this.queue.length; qi++) {
      const job = this.queue[qi], want = this.affinityOf(job);
      let slot = null;
      if (want >= 0) { slot = this.workers[want] || this.spawn(want); if (!slot || slot.busy) continue; }
      else {
        for (let i = 0; i < this.size; i++) { const s = this.workers[i]; if (s && !s.busy) { slot = s; break; } }
        if (!slot) for (let i = 0; i < this.size; i++) if (!this.workers[i]) { slot = this.spawn(i); break; }
        if (!slot) break; // (every worker busy)
      }
      if (!slot) continue;
      this.queue.splice(qi--, 1);
      slot.busy = job; job.state = 'running'; this.running.set(job.id, job);
      try { slot.w.postMessage({ id: job.id, kind: job.kind, args: job.args, slot: job.id % FLAG_SLOTS }, job.transfer || []); }
      catch (err) { slot.busy = null; this.running.delete(job.id); jobStats.failed++; job.reject(err); }
    }
  }
  shutdown() {
    this.dead = true;
    for (const s of this.workers) if (s) try { s.w.terminate(); } catch { /* gone */ }
    for (const j of [...this.running.values(), ...this.queue]) j.reject({ cancelled: true });
    this.queue = []; this.running.clear(); this.workers = [];
  }
}

/** Whether jobs can go to workers here (module workers exist and the pool hasn't been turned off or found broken). */
export function jobsAvailable() {
  if (!on) return false;
  if (pool && pool.dead) return false;
  return !!factory || typeof Worker !== 'undefined';
}
/** The pool, made on first use. */
function thePool() {
  if (!jobsAvailable()) return null;
  if (!pool || pool.dead) pool = new Pool(poolSize());
  return pool;
}
/** Sends a job to the workers; null where there are none (the caller takes its main-thread way). */
export function submit(kind, args, opts = {}) {
  const p = thePool();
  return p ? p.submit(kind, args, opts) : null;
}
/** A job's result as a promise, or the main-thread way's when there are no workers or the workers failed: mainFn() (sync or async) gives the same result. */
export async function runJob(kind, args, mainFn, opts = {}) {
  const h = submit(kind, args, opts);
  if (!h) return mainFn();
  try { return await h.promise; } catch (e) { if (e && e.cancelled) throw e; return mainFn(); }
}
/** Starts the pool's workers now (each loads its module graph off this thread), so the first jobs don't wait for them; n: how many (all by default). Returns how many run. */
export function warmJobs(n = Infinity) {
  const p = thePool();
  if (!p) return 0;
  for (let i = 0; i < Math.min(n, p.size); i++) if (!p.workers[i]) p.spawn(i);
  return p.workers.filter(Boolean).length;
}
/** What's queued and running now. */
export function jobLoad() { return pool && !pool.dead ? { queued: pool.queue.length, running: pool.running.size, workers: pool.workers.filter(Boolean).length, size: pool.size, shared: !!pool.flags } : { queued: 0, running: 0, workers: 0, size: 0, shared: false }; }
/** Stops every worker (their jobs reject as cancelled); the next submit starts afresh. */
export function shutdownJobs() { if (pool) pool.shutdown(); pool = null; }
