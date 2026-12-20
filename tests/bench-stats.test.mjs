// The in-game benchmark's statistics (src/bench/stats.js): nearest-rank percentiles, the mean and median, the late-frame count against
// the budget plus its slack, and the card's timer (src/bench/gputimer.js) against a stand-in context.
import test from 'node:test';
import assert from 'node:assert/strict';
import { percentile, frameStats, meanOf, BUDGET_MS, SLACK_MS } from '../src/bench/stats.js';
import { createGpuTimer, MAX_IN_FLIGHT } from '../src/bench/gputimer.js';

test('percentile is nearest-rank on an ascending list', () => {
  const t = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(t, 50), 50);
  assert.equal(percentile(t, 95), 95);
  assert.equal(percentile(t, 99), 99);
  assert.equal(percentile(t, 100), 100);
  assert.equal(percentile(t, 0), 1);
  assert.equal(percentile([7], 99), 7);
  assert.equal(percentile([], 99), 0);
  assert.equal(percentile([1, 2, 3, 4], 50), 2);
});

test('frameStats: mean, median, percentiles, worst, fps and the late count', () => {
  const s = frameStats([10, 20, 30, 40]);
  assert.deepEqual(s, { n: 4, mean: 25, median: 25, p95: 40, p99: 40, worst: 40, over16: 3, fps: 40 });
  const odd = frameStats([5, 1, 3]);
  assert.equal(odd.median, 3); assert.equal(odd.worst, 5); assert.equal(odd.mean, 3);
  assert.deepEqual(frameStats([]), { n: 0, mean: 0, median: 0, p95: 0, p99: 0, worst: 0, over16: 0, fps: 0 });
  // junk is left out, not counted
  assert.equal(frameStats([10, NaN, Infinity, -2, undefined, 20]).n, 2);
});

test('a frame is late only past the budget plus the vsync slack', () => {
  assert.equal(BUDGET_MS, 16.7); assert.equal(SLACK_MS, 1);
  const edge = BUDGET_MS + SLACK_MS;
  assert.equal(frameStats([16.7, 16.9, 17.5, edge]).over16, 0, 'at or under the line is on time');
  assert.equal(frameStats([edge + 0.01, 33.4]).over16, 2);
  assert.equal(frameStats([20, 20], { budget: 33.3, slack: 0 }).over16, 0, 'a 30 fps budget');
});

test('percentiles of a long skewed run: 99 fast frames and one stall', () => {
  const t = [...Array(99).fill(16.7), 250], s = frameStats(t);
  assert.equal(s.median, 16.7); assert.equal(s.p95, 16.7); assert.equal(s.p99, 16.7); assert.equal(s.worst, 250); assert.equal(s.over16, 1);
  assert.equal(frameStats([...Array(98).fill(16.7), 250, 250]).p99, 250);
});

test('meanOf ignores what is not a number, and says null for nothing', () => {
  assert.equal(meanOf([1, 2, NaN, 3]), 2);
  assert.equal(meanOf([]), null);
  assert.equal(meanOf(undefined), null);
});

/** A stand-in WebGL context with the timer extension: queries finish when `ready` says so. */
function fakeGl({ ext = true, disjoint = false } = {}) {
  const gl = { QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2, made: 0, deleted: 0, active: null, results: new Map(), ready: new Set(), disjoint };
  const E = { TIME_ELAPSED_EXT: 10, GPU_DISJOINT_EXT: 11 };
  gl.getExtension = (n) => (ext && n === 'EXT_disjoint_timer_query_webgl2' ? E : null);
  gl.createQuery = () => { const q = { id: ++gl.made }; return q; };
  gl.beginQuery = (t, q) => { if (gl.active) throw new Error('a query is already open'); gl.active = q; };
  gl.endQuery = () => { gl.active = null; };
  gl.deleteQuery = () => { gl.deleted++; };
  gl.getParameter = (p) => (p === E.GPU_DISJOINT_EXT ? gl.disjoint : null);
  gl.getQueryParameter = (q, p) => (p === gl.QUERY_RESULT_AVAILABLE ? gl.ready.has(q.id) : gl.results.get(q.id));
  return gl;
}

test('the GPU timer: one query a frame, results taken only once the card has them, in order, in milliseconds', () => {
  const gl = fakeGl(), t = createGpuTimer(gl);
  assert.equal(t.available, true);
  assert.equal(t.begin(), true); t.end(1);
  assert.equal(t.begin(), true); t.end(2);
  assert.deepEqual(t.poll(), [], 'nothing is ready: nothing waited for');
  gl.results.set(1, 4.5e6); gl.ready.add(1);
  assert.deepEqual(t.poll(), [{ tag: 1, ms: 4.5 }]);
  gl.results.set(2, 9e6); gl.ready.add(2);
  assert.deepEqual(t.poll(), [{ tag: 2, ms: 9 }]);
  assert.equal(gl.deleted, 2);
});

test('the GPU timer: no extension means no timing and no errors; too many in flight skip frames; a disjoint event drops what is pending', () => {
  const none = createGpuTimer(fakeGl({ ext: false }));
  assert.equal(none.available, false); assert.equal(none.begin(), false); none.end(1); assert.deepEqual(none.poll(), []);
  const gl = fakeGl(), t = createGpuTimer(gl);
  for (let i = 0; i < MAX_IN_FLIGHT + 2; i++) { t.begin(); t.end(i); }
  assert.equal(t.notes.skipped, 2);
  gl.disjoint = true;
  assert.deepEqual(t.poll(), []); assert.equal(t.notes.disjoint, 1); assert.equal(gl.deleted, MAX_IN_FLIGHT);
  gl.disjoint = false; assert.equal(t.begin(), true, 'timing goes on after it');
});
