// The card-only rule for a flight frame: the golden run's verdict (tools/golden-steps.mjs), the worlds' runs in the one GPU frame (gpu-worlds.js planRun: specks, a star's among them, and
// no run too small), the sky's records (gpu-sky.js) and the frame's count of processor pictures sent up (render/gpu/frame.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardVerdict, cardSummary } from '../tools/golden-steps.mjs';
import { planRun, packRun, KIND, ENTRY, STAR_SPECK_GLOW } from '../src/flight/gpu-worlds.js';
import { staticSky, skyPoint, SKY_FLOATS } from '../src/flight/gpu-sky.js';
import { GpuFrame } from '../src/render/gpu/frame.js';

test('cardVerdict: one frame read back or one picture sent fails the step; frames the card did not draw are not counted', () => {
  const clean = [[0, 0, '', ''], null, [0, 0, '', '']];
  assert.equal(cardVerdict(clean).ok, true);
  assert.equal(cardVerdict(clean).frames, 2);
  const read = cardVerdict([[0, 0, '', ''], [2, 0, '', 'sea']]);
  assert.equal(read.ok, false); assert.equal(read.readbackFrames, 1); assert.match(read.line, /sea/);
  const sent = cardVerdict([[0, 1, 'raster', '']]);
  assert.equal(sent.ok, false); assert.equal(sent.pictureFrames, 1); assert.match(sent.line, /raster/);
  assert.equal(cardVerdict([]).ok, false, 'no card frame at all is no pass');
  assert.match(cardSummary([{ id: 'a', frames: { card: cardVerdict(clean) } }]), /CARD ONLY: PASS/);
  assert.match(cardSummary([{ id: 'a', frames: { card: cardVerdict(clean) } }, { id: 'b', frames: { card: read } }]), /CARD ONLY: FAIL.*failing steps: b/);
});

const speck = (star, x = 10, y = 20) => ({ kind: 'speck', star, x, y, sx: x + 0.4, sy: y + 0.6, pr: 0.5, iz: 1e-9, a: 0.7, c: [255, 240, 200] });
const view = { W: 320, H: 180, FOCAL: 200, frame: true };

test('planRun in the one GPU frame: specks alone are a run, a star\'s is its point and its glow, none is too small', () => {
  const steps = [{ b: 1, S: null }, { b: 2, S: speck(false) }, { b: 3, S: speck(true, 100, 50) }, { b: 4, cpu: true }];
  const run = planRun(steps, view);
  assert.ok(run && run.i0 === 1 && run.i1 === 3);
  assert.deepEqual(run.entries.map((e) => e.kind), [KIND.SPECK, KIND.SPECK, KIND.GLOW]);
  assert.equal(run.entries[2].rad, STAR_SPECK_GLOW);
  assert.equal(run.stars.length, 1);
  const out = packRun(run, { ...view, cam: { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] } });
  assert.equal(out[4 + ENTRY * 4 + 3 * 4 + 3], 1, 'the second speck is a star\'s');
  assert.equal(out[4 + 3 * 4 + 3], 0, 'the first is a world\'s');
  // (outside the frame the old rules hold: a star's speck ends a run, and specks alone are none)
  assert.equal(planRun(steps, { ...view, frame: false }), null);
});

test('planRun goes on from where the last run ended (a long list of worlds is several runs)', () => {
  const steps = Array.from({ length: 40 }, (_, i) => ({ b: i, S: speck(false, i + 1, 5) }));
  const seen = [];
  for (let at = 0; at < steps.length;) { const r = planRun(steps, view, at); assert.ok(r && r.i1 > at); seen.push(r.entries.length); at = r.i1; }
  assert.deepEqual(seen, [16, 16, 8]);
});

test('the sky\'s records: the band, the stars, a bright one\'s arms and halo, a screen point', () => {
  const sk = { band: [{ d: [1, 0, 0], c: [200, 200, 220], a: 0.2 }], stars: [{ d: [0, 1, 0], c: [255, 255, 255], a: 1, big: true, m: 0.3 }] };
  const F = staticSky(sk);
  assert.equal(F.length % SKY_FLOATS, 0);
  assert.equal(F.length / SKY_FLOATS, 1 + 1 + 4 + 4 + 4);
  const out = [];
  skyPoint(out, [12, 34], [1, 2, 3], 0.5, 0, 0, true);
  assert.deepEqual(out, [12, 34, 0, 0.5, 1, 2, 3, 1, 0, 0, 0, 0]);
});

test('the frame counts a processor picture sent up apart from the records', () => {
  const F = new GpuFrame(null, 'float');
  F.picture('raster'); F.picture('canvas'); F.picture('raster');
  assert.equal(F.pictures, 3);
  assert.deepEqual([...F.pictureNames], ['raster', 'canvas']);
  F.resetCounts();
  assert.equal(F.pictures, 0); assert.equal(F.pictureNames, null);
});
