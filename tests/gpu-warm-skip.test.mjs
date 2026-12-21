// The GPU's warm-up degrades a pass at a time (src/render/gpu/context.js): a warmer that is too slow (its own time budget), that holds the page past the step limit, or that throws is "skipped": its feature gate says
// false (that pass stays on the processor), the warm-up goes on with the next, the skip is kept per card and shader build so the next start does not build it, the options' note says so, and RETRY SKIPPED GPU PASSES
// forgets it. The GPU as a whole is given up only when the core frame (the warmers marked core) cannot be prepared; the guard and the frame watchdog are not tripped by a clean skip. A stand-in card: Node has no WebGL2.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rendererNote } from '../src/render/gpu/choose.js';
import { SKIPS_KEY, readSkips } from '../src/render/gpu/skips.js';

const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
const made = [];
class FakeCanvas {
  constructor() { this.on = {}; made.push(this); this.lost = false; }
  addEventListener(k, fn) { this.on[k] = fn; }
  getContext(kind) {
    if (kind !== 'webgl2') return null;
    const cv = this;
    return {
      getExtension: () => null, getShaderPrecisionFormat: () => ({ precision: 23 }), getParameter: (p) => (p === 3 ? 'NVIDIA GeForce RTX 3060' : 4096),
      isContextLost: () => cv.lost, HIGH_FLOAT: 1, FRAGMENT_SHADER: 2, RENDERER: 3, MAX_ARRAY_TEXTURE_LAYERS: 4, MAX_UNIFORM_BLOCK_SIZE: 5,
    };
  }
}
globalThis.OffscreenCanvas = FakeCanvas;
const C = await import('../src/render/gpu/context.js');
const { gpuDecide, onWarm, gpuWarmState, takeGpuNotice, gpuFrameTook, resetGpuForTest, setWarmLimitsForTest, setWarmerForTest, gpuFeatureOn, gpuSkippedList, retrySkippedGpuPasses, gpuWarmLabels, parseWarmHooks, gpuSkipFeature } = C;
const log = [], closed = [];
// the warmers of this test: a core one, a slow generator (heavy), a plain one, a late heavy one, and a last plain one
let spin = 0; // (ms the core warmer takes: a test's way to use up the whole warm-up's time)
onWarm(() => { log.push('frame'); const t = performance.now(); while (performance.now() - t < spin); }, 'frame', { core: true });
onWarm(function* big() { log.push('big:start'); try { for (let i = 0; i < 6; i++) { log.push('big:poll'); yield; } log.push('big:built'); } finally { closed.push('big'); } }, 'big', { heavy: true, sources: () => ['void main(){}'] });
onWarm(() => { log.push('plain'); }, 'plain');
onWarm(() => { log.push('late'); }, 'late', { heavy: true });
onWarm(() => { log.push('last'); }, 'last');
const reset = () => { resetGpuForTest(); made.length = 0; takeGpuNotice(); setWarmLimitsForTest(150000, 45000); log.length = 0; closed.length = 0; ls.clear(); };
/** Frames until the GPU is chosen or given up: the last decision. */
function run(search = '') { let d = gpuDecide('gpu', search, true), n = 0; while (d.reason === 'preparing' && n++ < 200) d = gpuDecide('gpu', search, true); return d; }

test('the warmers are in order', () => { assert.deepEqual(gpuWarmLabels(), ['frame', 'big', 'plain', 'late', 'last']); });

test('a generator past its own time budget is stopped, its programs let go, and the rest of the warm-up goes on to the GPU', () => {
  reset(); setWarmLimitsForTest(150000, 45000, -1); // (every generator is over its budget at its second step)
  const d = run();
  assert.equal(d.path, 'gpu', 'one slow pass does not take the GPU down: ' + JSON.stringify(d));
  assert.equal(gpuWarmState().state, 'ready');
  assert.deepEqual(closed, ['big'], 'its finally ran (the programs it kicked are deleted)');
  assert.ok(!log.includes('big:built'));
  for (const w of ['frame', 'plain', 'late', 'last']) assert.ok(log.includes(w), w);
  assert.equal(gpuFeatureOn('big'), false); assert.equal(gpuFeatureOn('plain'), true);
  assert.deepEqual(d.skipped.map((s) => [s.feature, s.why, s.kept]), [['big', 'slow', true]]);
  assert.equal(rendererNote('gpu', d), 'GPU · BIG ON PROCESSOR (TOO SLOW TO PREPARE)');
  const said = takeGpuNotice();
  assert.match(said, /^THE GPU IS ON, BUT BIG ON PROCESSOR \(TOO SLOW TO PREPARE\)$/, 'the player is told once, and that the GPU stays');
});

test('the skip is kept for this card and shader build: the next start does not build it, and says so', () => {
  const kept = readSkips().cards['NVIDIA GeForce RTX 3060'];
  assert.ok(kept && kept.big && kept.big.why === 'slow', JSON.stringify(readSkips()));
  resetGpuForTest(); made.length = 0; log.length = 0; closed.length = 0; setWarmLimitsForTest(150000, 45000); // (a new page: the storage stays, nothing else does)
  const d = run();
  assert.equal(d.path, 'gpu');
  assert.ok(!log.some((l) => l.startsWith('big')), 'the slow pass was not started: ' + log);
  assert.deepEqual(d.skipped.map((s) => [s.feature, s.kept]), [['big', true]]);
  assert.equal(gpuWarmState().done, 5, 'the progress still counts it');
});

test('another shader build (a new version of the game) tries it again', () => {
  const rec = readSkips(); rec.cards['NVIDIA GeForce RTX 3060'].big.hash = 'deadbeef'; globalThis.localStorage.setItem(SKIPS_KEY, JSON.stringify(rec));
  resetGpuForTest(); made.length = 0; log.length = 0; setWarmLimitsForTest(150000, 45000);
  const d = run();
  assert.ok(log.includes('big:built'), 'tried again');
  assert.equal(d.skipped, undefined); assert.equal(gpuFeatureOn('big'), true);
});

test('RETRY SKIPPED GPU PASSES forgets the kept skips and prepares only the skipped passes again', () => {
  reset(); setWarmerForTest('big', { budgetMs: -1 });
  let d = run();
  assert.deepEqual(gpuSkippedList().map((s) => s.feature), ['big']);
  setWarmerForTest('big', null); log.length = 0; closed.length = 0;
  const r = retrySkippedGpuPasses();
  assert.deepEqual(r.retried, ['big']); assert.equal(r.cleared, 1);
  assert.deepEqual(readSkips().cards, {}, 'nothing kept');
  assert.equal(gpuFeatureOn('big'), true);
  d = gpuDecide('gpu', '', true);
  assert.equal(d.reason, 'preparing', 'the processor draws while it is prepared');
  d = run();
  assert.equal(d.path, 'gpu'); assert.equal(d.skipped, undefined);
  assert.deepEqual(log.filter((l) => !l.startsWith('big')), [], 'only the skipped warmer ran again: ' + log);
  assert.ok(log.includes('big:built'));
  assert.deepEqual(retrySkippedGpuPasses().retried, [], 'nothing to retry');
});

test('a warmer that throws is left on the processor (kept as "would not build"), the others go on', () => {
  reset(); setWarmerForTest('plain', { throws: true });
  const d = run();
  assert.equal(d.path, 'gpu');
  assert.ok(!log.includes('plain'));
  for (const w of ['frame', 'late', 'last']) assert.ok(log.includes(w), w);
  assert.deepEqual(gpuSkippedList().map((s) => [s.feature, s.why]), [['plain', 'error']]);
  assert.equal(rendererNote('gpu', d), 'GPU · PLAIN ON PROCESSOR (WOULD NOT BUILD HERE)');
  assert.equal(readSkips().cards['NVIDIA GeForce RTX 3060'].plain.why, 'error');
});

test('a step that held the page past the step limit leaves its pass on the processor, a core one gives the GPU up', () => {
  reset(); setWarmerForTest('plain', { slow: 50000 });
  let d = run();
  assert.equal(d.path, 'gpu'); assert.deepEqual(gpuSkippedList().map((s) => [s.feature, s.why, s.ms]), [['plain', 'blocked', 50000]]);
  reset(); setWarmerForTest('frame', { slow: 50000 });
  d = run();
  assert.equal(d.path, 'software'); assert.equal(d.reason, 'slow'); assert.match(takeGpuNotice(), /TOO SLOW TO PREPARE/);
});

test('a core warmer that throws is the GPU\'s end, as it was', () => {
  reset(); setWarmerForTest('frame', { throws: true });
  const d = run();
  assert.equal(d.path, 'software'); assert.equal(d.reason, 'shader');
  assert.deepEqual(gpuSkippedList(), []);
});

test('the whole warm-up\'s time running out leaves the heavy passes still to come on the processor (not kept), the light ones and the core run', () => {
  reset(); setWarmLimitsForTest(5, 45000); spin = 20; // (the core frame takes the whole time: the heavy passes behind it have none)
  const d = run();
  spin = 0;
  assert.equal(d.path, 'gpu');
  assert.ok(!log.some((l) => l.startsWith('big')) && !log.includes('late'), 'heavy ones skipped: ' + log);
  assert.ok(log.includes('frame') && log.includes('plain') && log.includes('last'));
  assert.deepEqual(gpuSkippedList().map((s) => [s.feature, s.why]), [['big', 'budget'], ['late', 'budget']]);
  assert.deepEqual(readSkips().cards, {}, 'a pass that was never tried is not kept as too slow');
  assert.equal(rendererNote('gpu', d), 'GPU · BIG, LATE ON PROCESSOR (NO TIME LEFT TO PREPARE)');
});

test('the whole warm-up out of time before the core frame is built gives the GPU up, as it did', () => {
  reset(); setWarmLimitsForTest(-1, 45000);
  const d = run();
  assert.equal(d.path, 'software'); assert.equal(d.reason, 'slow');
});

test('a clean skip trips neither the frame watchdog nor the "too slow" state', () => {
  reset(); setWarmerForTest('big', { budgetMs: -1 });
  let d = run();
  for (let i = 0; i < 20; i++) gpuFrameTook(16, true);
  d = gpuDecide('gpu', '', true);
  assert.equal(d.path, 'gpu'); assert.match(takeGpuNotice(), /^THE GPU IS ON/);
  // (and four real stalls still do: the last resort is the same)
  for (let i = 0; i < 4; i++) gpuFrameTook(2000, true);
  d = gpuDecide('gpu', '', true);
  assert.equal(d.path, 'software'); assert.equal(d.reason, 'slow');
});

test('?gpuskips=off keeps nothing; ?gpuwarm= makes a warmer misbehave from the page address', () => {
  reset();
  const d = run('?gpuskips=off&gpuwarm=big:budget=-5,plain:throw');
  assert.equal(d.path, 'gpu');
  assert.deepEqual(gpuSkippedList().map((s) => s.feature).sort(), ['big', 'plain']);
  assert.deepEqual(readSkips().cards, {}, 'nothing was stored');
  assert.deepEqual(parseWarmHooks('?x=1&gpuwarm=sea%20clouds:slow=60000,ground:step=5,models:throw'), { 'sea clouds': { slow: 60000 }, ground: { stepMs: 5 }, models: { throws: true } });
  assert.deepEqual(parseWarmHooks(''), {});
});

test('a pass skipped later than the warm-up (a lazy build) joins the same record', () => {
  reset();
  run();
  gpuSkipFeature('sea storm', 'slow', 61000, 'abc12345');
  assert.equal(gpuFeatureOn('sea storm'), false);
  assert.equal(C.gpuSkipKept('sea storm', 'abc12345'), true);
  assert.equal(readSkips().cards['NVIDIA GeForce RTX 3060']['sea storm'].hash, 'abc12345');
  assert.equal(C.gpuSkipKept('sea shade', 'zzz'), false);
});
