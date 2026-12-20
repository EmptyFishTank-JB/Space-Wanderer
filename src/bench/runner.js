// The benchmark's run, as a state machine with no engine in it (src/bench/): the live layer (src/bench/live.js) asks it each frame
// what to draw, draws, and hands back what the frame cost. It decides when a scene is building, warming up, measured, done; keeps each
// scene's frame times; and can be cancelled at any frame. Time is the caller's (milliseconds on one clock), so a test drives it with
// a fake one and the same tour comes out the same.
import { BENCH_SCENES, WARMUP_S, BUILD_TIMEOUT_S, pathU } from './scenes.js';

/** What a phase is, for the screen: 'idle' before begin, 'building' a scene being made, 'warmup' drawn but not counted, 'measure', 'draining' (waiting a few frames for the card's last timings), 'done', 'cancelled'. */
export function createRunner({ scenes = BENCH_SCENES, warmup = WARMUP_S, buildTimeout = BUILD_TIMEOUT_S, drainFrames = 8 } = {}) {
  const st = {
    phase: 'idle', index: -1, t0: 0, sceneT0: 0, measureT0: 0, lastT: null, frameNo: 0, drain: 0, startedAt: null, endedAt: null,
    results: [], cur: null,
  };
  const fresh = (spec) => ({ id: spec.id, name: spec.name, seconds: spec.seconds, status: 'ok', reason: null, frames: [], cpu: [], gpu: [], gpuByTag: new Map(), firstFrameMs: null, readbacks: 0, passes: {}, on: null, drawn: 0 });
  function close(status, reason) {
    if (!st.cur) return;
    if (status) st.cur.status = status;
    if (reason) st.cur.reason = reason;
    st.results.push(st.cur); st.cur = null;
  }
  function startScene(i, now) {
    st.index = i; st.sceneT0 = now; st.lastT = null; st.cur = fresh(scenes[i]); st.phase = 'building';
  }
  const api = {
    get phase() { return st.phase; },
    get index() { return st.index; },
    get scene() { return scenes[st.index] || null; },
    get count() { return scenes.length; },
    get running() { return st.phase !== 'idle' && st.phase !== 'done' && st.phase !== 'cancelled'; },
    get finished() { return st.phase === 'done' || st.phase === 'cancelled'; },
    /** Start the tour at clock `now` (ms). */
    begin(now, startedAt = new Date()) {
      st.t0 = now; st.startedAt = startedAt; st.results = []; st.frameNo = 0;
      if (!scenes.length) { st.phase = 'done'; st.endedAt = now; return; }
      startScene(0, now);
    },
    /** The scene's build finished (its models loaded, its world made): the warm-up starts at `now`. */
    built(now) { if (st.phase === 'building') { st.phase = 'warmup'; st.sceneT0 = now; st.lastT = null; } },
    /** The scene could not be built: it is recorded as skipped and the tour goes on. */
    failed(now, reason) { if (st.phase !== 'building') return; close('skipped', String(reason || 'could not be built')); next(now); },
    /** Stop the tour now: the scene in progress keeps the frames it has. */
    cancel(now) {
      if (!api.running) return;
      if (st.phase === 'draining') { st.phase = 'done'; st.endedAt = now; return; } // (every scene had run: only the card's last timings were awaited)
      if (st.cur && st.cur.frames.length) close('cancelled'); else if (st.cur) { st.cur.status = 'cancelled'; close(); }
      st.phase = 'cancelled'; st.endedAt = now;
    },
    /**
     * One frame's turn at `now` (ms): what to do. Returns { action: 'wait' | 'draw' | 'idle', spec, phase, elapsed (s into the measured part; 0 in the warm-up),
     * u (the path's 0..1), warm (true in the warm-up), frame (a number for this frame, to tag its timings by) }.
     * 'wait': the scene is still building (the caller draws its loading screen; after the timeout it is skipped here). 'idle': nothing left to draw.
     */
    tick(now) {
      const spec = scenes[st.index] || null;
      if (st.phase === 'building') {
        if ((now - st.sceneT0) / 1000 > buildTimeout) { close('skipped', `not ready in ${buildTimeout} s`); next(now); return api.tick(now); }
        return { action: 'wait', spec, phase: st.phase, elapsed: 0, u: 0, warm: false, frame: -1 };
      }
      if (st.phase === 'draining') {
        if (++st.drain > drainFrames) { st.phase = 'done'; st.endedAt = now; return { action: 'idle', spec: null, phase: st.phase, elapsed: 0, u: 0, warm: false, frame: -1 }; }
        return { action: 'wait', spec: null, phase: st.phase, elapsed: 0, u: 0, warm: false, frame: -1 };
      }
      if (st.phase === 'warmup' && (now - st.sceneT0) / 1000 >= warmup) { st.phase = 'measure'; st.measureT0 = now; }
      if (st.phase === 'measure' && (now - st.measureT0) / 1000 >= spec.seconds) { close(); next(now); return api.tick(now); }
      if (st.phase === 'warmup' || st.phase === 'measure') {
        const elapsed = st.phase === 'measure' ? (now - st.measureT0) / 1000 : 0;
        return { action: 'draw', spec, phase: st.phase, elapsed, u: st.phase === 'measure' ? pathU(spec, elapsed) : 0, warm: st.phase === 'warmup', frame: ++st.frameNo };
      }
      return { action: 'idle', spec: null, phase: st.phase, elapsed: 0, u: 0, warm: false, frame: -1 };
    },
    /**
     * What the frame just drawn cost: { frame (the tick's number), now (ms), cpuMs (the draw call's time), readbacks, passes: { name: ms }, on }.
     * Warm-up frames only keep the first one's time; measured ones keep the gap since the frame before, the cost, the passes.
     */
    record(s) {
      const c = st.cur;
      if (!c || (st.phase !== 'warmup' && st.phase !== 'measure')) return;
      c.drawn++;
      if (c.firstFrameMs == null) c.firstFrameMs = s.cpuMs;
      if (s.on) c.on = s.on;
      const gap = st.lastT == null ? null : s.now - st.lastT;
      st.lastT = s.now;
      if (st.phase !== 'measure' || gap == null) return;
      c.frames.push(gap); c.cpu.push(s.cpuMs);
      c.tags = c.tags || []; c.tags.push(s.frame);
      if (s.readbacks > c.readbacks) c.readbacks = s.readbacks;
      for (const [k, v] of Object.entries(s.passes || {})) if (Number.isFinite(v)) (c.passes[k] ||= []).push(v);
    },
    /** A card timing for the frame numbered `frame`, back a few frames late: kept with its scene (even one already closed). */
    gpu(frame, ms) {
      const c = st.cur && st.cur.tags && st.cur.tags.includes(frame) ? st.cur : st.results.find((r) => r.tags && r.tags.includes(frame));
      if (c && Number.isFinite(ms)) c.gpu.push(ms);
    },
    /** The scenes' results so far (the tour's, after it has finished). */
    results() { return st.results.map(({ gpuByTag, tags, drawn, ...r }) => r); },
    /** 0..1 over the whole tour (scenes done plus the share of this one), for the progress bar. */
    progress(now) {
      if (st.phase === 'done' || st.phase === 'draining') return 1;
      if (st.index < 0) return 0;
      const spec = scenes[st.index];
      const within = st.phase === 'measure' && spec ? Math.min(1, (now - st.measureT0) / 1000 / spec.seconds) : 0;
      return Math.min(1, (st.index + within) / scenes.length);
    },
    get startedAt() { return st.startedAt; },
    seconds(now) { return ((st.endedAt ?? now) - st.t0) / 1000; },
  };
  function next(now) {
    if (st.index + 1 >= scenes.length) { st.phase = 'draining'; st.drain = 0; return; }
    startScene(st.index + 1, now);
  }
  return api;
}
