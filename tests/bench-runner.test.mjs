// The benchmark's run as a state machine (src/bench/runner.js), driven with a fake clock: the order of the scenes, the warm-up kept out of the
// numbers, the gap between frames recorded, scenes that cannot be built skipped, cancelling at any frame, the card's late timings credited to the right frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunner } from '../src/bench/runner.js';

const SC = [
  { id: 'a', name: 'A', kind: 'flight', seconds: 2, clock: 0 },
  { id: 'b', name: 'B', kind: 'flight', seconds: 2, clock: 0 },
];
/** Drive a runner at `ms` a frame until it is finished (or `limit` frames); build: how long a scene takes to build (frames); returns the runner and the ticks seen. */
function drive(runner, { ms = 20, build = 1, failB = false, limit = 5000, onFrame = null } = {}) {
  let t = 1000, waiting = 0; const ticks = [];
  runner.begin(t);
  for (let i = 0; i < limit && !runner.finished; i++, t += ms) {
    const tk = runner.tick(t); ticks.push(tk);
    if (tk.action === 'wait' && runner.phase === 'building') { if (++waiting >= build) { waiting = 0; if (failB && tk.spec.id === 'b') runner.failed(t, 'no model'); else runner.built(t); } }
    else if (tk.action === 'draw') runner.record({ frame: tk.frame, now: t, cpuMs: 3, readbacks: 0, passes: { gpuModels: 1 }, on: { gpuPath: true, frame: true } });
    if (onFrame) onFrame(tk, t);
  }
  return { ticks, end: t };
}

test('the tour runs its scenes in order: build, warm up (not counted), measure, then the next', () => {
  const r = createRunner({ scenes: SC, warmup: 0.5, drainFrames: 2 });
  const { ticks } = drive(r);
  assert.equal(r.phase, 'done');
  const draws = ticks.filter((t) => t.action === 'draw');
  assert.deepEqual([...new Set(draws.map((t) => t.spec.id))], ['a', 'b']);
  assert.ok(draws.some((t) => t.warm) && draws.some((t) => !t.warm));
  const res = r.results();
  assert.deepEqual(res.map((x) => x.id), ['a', 'b']);
  for (const x of res) {
    assert.equal(x.status, 'ok');
    assert.ok(Math.abs(x.frames.length - 100) <= 2, `2 s at 20 ms is 100 frames, got ${x.frames.length}`);
    assert.ok(x.frames.every((g) => g === 20), 'each gap is the frame time');
    assert.equal(x.cpu.length, x.frames.length); assert.equal(x.firstFrameMs, 3);
    assert.equal(x.passes.gpuModels.length, x.frames.length);
  }
});

test('the path\'s u runs 0 to 1 over the measured seconds only; warm-up frames sit at 0', () => {
  const r = createRunner({ scenes: [SC[0]], warmup: 0.5, drainFrames: 1 });
  const { ticks } = drive(r);
  const warm = ticks.filter((t) => t.action === 'draw' && t.warm), meas = ticks.filter((t) => t.action === 'draw' && !t.warm);
  assert.ok(warm.every((t) => t.u === 0 && t.elapsed === 0));
  assert.equal(meas[0].u, 0); assert.ok(meas.at(-1).u > 0.95 && meas.at(-1).u <= 1);
  for (let i = 1; i < meas.length; i++) assert.ok(meas[i].u >= meas[i - 1].u);
  assert.equal(new Set(ticks.filter((t) => t.frame > 0).map((t) => t.frame)).size, ticks.filter((t) => t.frame > 0).length, 'every frame has its own number');
});

test('the same tour on the same clock gives the same numbers twice', () => {
  const a = createRunner({ scenes: SC, warmup: 0.3 }), b = createRunner({ scenes: SC, warmup: 0.3 });
  drive(a, { ms: 17 }); drive(b, { ms: 17 });
  assert.deepEqual(a.results(), b.results());
});

test('a stall shows as one big gap; a slow card (50 ms a frame) gets fewer frames of the same path, not another path', () => {
  const r = createRunner({ scenes: [SC[0]], warmup: 0, drainFrames: 1 });
  let t = 0; r.begin(t); r.built(t);
  const gaps = [16, 16, 16, 300, 16];
  for (const g of gaps) { t += g; const tk = r.tick(t); r.record({ frame: tk.frame, now: t, cpuMs: 2, readbacks: 0, passes: {} }); }
  const f = r.results.call(r); // (still open: closed by finishing the scene)
  while (!r.finished) { t += 100; const tk = r.tick(t); if (tk.action === 'draw') r.record({ frame: tk.frame, now: t, cpuMs: 2 }); }
  const res = r.results()[0];
  assert.ok(res.frames.includes(300) && Math.max(...res.frames) === 300);
  const slow = createRunner({ scenes: [SC[0]], warmup: 0, drainFrames: 1 }), seen = [];
  drive(slow, { ms: 50, onFrame: (tk) => { if (tk.action === 'draw') seen.push(tk.elapsed); } });
  assert.ok(Math.abs(slow.results()[0].frames.length - 40) <= 2, 'about 40 frames in 2 s at 50 ms');
  assert.ok(Math.max(...seen) < 2.0 + 1e-9 && Math.max(...seen) > 1.9, 'and still reached the end of the path');
  assert.ok(f.length >= 0);
});

test('a scene that cannot be built is skipped with its reason; the tour goes on and ends complete', () => {
  const r = createRunner({ scenes: SC, warmup: 0.2, drainFrames: 1 });
  drive(r, { failB: true });
  const res = r.results();
  assert.equal(r.phase, 'done');
  assert.deepEqual(res.map((x) => [x.id, x.status]), [['a', 'ok'], ['b', 'skipped']]);
  assert.equal(res[1].reason, 'no model'); assert.equal(res[1].frames.length, 0);
});

test('a scene that never finishes building is given up on after the timeout', () => {
  const r = createRunner({ scenes: SC, warmup: 0.2, buildTimeout: 1, drainFrames: 1 });
  let t = 0; r.begin(t);
  for (let i = 0; i < 400 && !r.finished; i++, t += 50) r.tick(t); // (built() is never called)
  assert.equal(r.phase, 'done');
  assert.deepEqual(r.results().map((x) => x.status), ['skipped', 'skipped']);
  assert.match(r.results()[0].reason, /not ready in 1 s/);
});

test('cancelling keeps the frames so far, marks the scene, and stops everything', () => {
  const r = createRunner({ scenes: SC, warmup: 0.2, drainFrames: 1 });
  let t = 0; r.begin(t); r.built(t);
  for (let i = 0; i < 40; i++, t += 20) { const tk = r.tick(t); if (tk.action === 'draw') r.record({ frame: tk.frame, now: t, cpuMs: 1 }); }
  r.cancel(t);
  assert.equal(r.phase, 'cancelled'); assert.ok(r.finished); assert.equal(r.running, false);
  const res = r.results();
  assert.deepEqual(res.map((x) => [x.id, x.status]), [['a', 'cancelled']]); assert.ok(res[0].frames.length > 0);
  assert.equal(r.tick(t + 20).action, 'idle');
  r.cancel(t + 40); // (again: nothing)
  assert.equal(r.results().length, 1);
  const early = createRunner({ scenes: SC });
  early.begin(0); early.cancel(5);
  assert.equal(early.phase, 'cancelled'); assert.equal(early.results()[0].status, 'cancelled');
});

test('the card\'s timings arrive frames late and are credited to their own frame, even after the scene is closed', () => {
  const r = createRunner({ scenes: SC, warmup: 0, drainFrames: 3 });
  const made = [];
  let t = 0; r.begin(t); r.built(t);
  while (!r.finished) {
    t += 20; const tk = r.tick(t);
    if (tk.action === 'wait' && r.phase === 'building') r.built(t);
    if (tk.action === 'draw') { r.record({ frame: tk.frame, now: t, cpuMs: 1 }); made.push(tk); if (made.length > 3) { const old = made[made.length - 4]; if (!old.warm) r.gpu(old.frame, 5); } }
  }
  for (const m of made.slice(-3)) if (!m.warm) r.gpu(m.frame, 5);
  const res = r.results();
  for (const x of res) assert.ok(x.gpu.length >= x.frames.length - 4 && x.gpu.length <= x.frames.length, `${x.id}: ${x.gpu.length} of ${x.frames.length}`);
  r.gpu(99999, 1); // (a frame nobody knows: ignored)
});

test('progress runs from 0 to 1 over the tour', () => {
  const r = createRunner({ scenes: SC, warmup: 0.2, drainFrames: 1 });
  const seen = [];
  drive(r, { onFrame: (tk, t) => seen.push(r.progress(t)) });
  assert.equal(seen[0], 0); assert.equal(r.progress(1e9), 1);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] >= seen[i - 1] - 1e-9, 'never backwards');
  assert.ok(seen.some((p) => p > 0.4 && p < 0.6), 'half way after the first scene');
});
