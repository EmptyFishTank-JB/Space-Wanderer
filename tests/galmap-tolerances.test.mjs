// The galaxy map's bubble tolerances as DISPLAY rows (src/flight/tolerances.js): POCKET FILL (the closing size), BUBBLE JOIN (the smooth-union blend) and
// BUBBLE SMOOTHING (exact, fast or auto), kept with the record, overridden by the address, shown by territory; the fill cache holding a near-enough fill
// while a new one is worked out; and what the smooth mode of a picture follows (the card marches, the processor's auto refines once still).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FILL_STOPS, JOIN_STOPS, FILL_ROW, JOIN_ROW, SMOOTH_ROW, fillOf, joinOf, stepFill, stepJoin, fillAt, joinAt, fillFrac, joinFrac, fillText, joinText, applyTolerances, lockFromAddress, toleranceRows, SMOOTHINGS, SMOOTHING_DEFAULT, smoothingOf, nextSmoothing, smoothingLabel, smoothingNow } from '../src/flight/tolerances.js';
import { isValueRow } from '../src/flight/mapmode.js';
import { BUBBLE_CLOSE, bubbleClose, setBubbleClose, FillCache } from '../src/render/bubblefill.js';
import { BUBBLE_SMOOTH, bubbleSmooth, setBubbleSmooth } from '../src/render/bubbles3d.js';
import { setGpuBubblesForTest } from '../src/render/gpu/bubbles-gl.js';
import { drawBubbles, bubbleStats } from '../src/flight/panels.js';
import { newProfile, saveProfile, loadProfile } from '../src/flight/career.js';

test('the stops: OFF, then 0.4 to 3 ly in 0.2 for the fill and 0.5 to 5 ly in 0.5 for the join; the defaults are stops', () => {
  assert.deepEqual(FILL_STOPS.slice(0, 4), [0, 0.4, 0.6, 0.8]);
  assert.equal(FILL_STOPS.at(-1), 3); assert.equal(FILL_STOPS.length, 1 + 14);
  assert.deepEqual(JOIN_STOPS, [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]);
  assert.ok(FILL_STOPS.includes(BUBBLE_CLOSE) && JOIN_STOPS.includes(BUBBLE_SMOOTH));
  assert.equal(fillOf(undefined), BUBBLE_CLOSE); assert.equal(joinOf(undefined), BUBBLE_SMOOTH); assert.equal(fillOf('x'), BUBBLE_CLOSE);
  assert.equal(fillOf(0), 0, 'off stays off'); assert.equal(joinOf(0), 0);
  assert.equal(fillOf(1.25), 1.2); assert.equal(joinOf(2.3), 2.5, 'a kept value is made a stop');
});

test('stepping: left and right move one stop and stop at the ends; a click on the track picks the stop; the words are in ly', () => {
  assert.equal(stepFill(1.2, 1), 1.4); assert.equal(stepFill(1.2, -1), 1); assert.equal(stepFill(0.4, -1), 0); assert.equal(stepFill(0, -1), 0); assert.equal(stepFill(3, 1), 3);
  assert.equal(stepJoin(2, 1), 2.5); assert.equal(stepJoin(0.5, -1), 0); assert.equal(stepJoin(5, 1), 5);
  for (const v of FILL_STOPS) assert.equal(fillAt(fillFrac(v)), v);
  for (const v of JOIN_STOPS) assert.equal(joinAt(joinFrac(v)), v);
  lockFromAddress('');
  assert.equal(fillText(1.2), '1.2 ly'); assert.equal(fillText(0), 'off'); assert.equal(joinText(2), '2 ly'); assert.equal(joinText(0), 'off');
});

test('the rows: sliders of the VIEW group stepped by the D-pad, the smoothing a picker; BUBBLES shows all three, HAZE the fill alone', () => {
  for (const r of [FILL_ROW, JOIN_ROW, SMOOTH_ROW]) { assert.equal(r.group, 'VIEW'); assert.ok(isValueRow(r)); }
  assert.equal(FILL_ROW.kind, 'slider'); assert.equal(JOIN_ROW.kind, 'slider'); assert.equal(SMOOTH_ROW.kind, 'cycle');
  assert.deepEqual(toleranceRows('bubbles'), [FILL_ROW, JOIN_ROW, SMOOTH_ROW]);
  assert.deepEqual(toleranceRows('haze'), [FILL_ROW]);
  const src = ['pilot.js', 'pilot/galaxy-map.js'].map((f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'); // (the pilot.js split: the code this reads is in src/ui/pilot/galaxy-map.js too)
  assert.ok(src.includes('MARK_R_ROW, FILL_ROW, JOIN_ROW, SMOOTH_ROW, ...SHOW_ROWS]'), 'on the DISPLAY page');
  assert.ok(src.includes('toleranceRows(territoryOf(profile.galTerritory))'), 'by the territory in force');
  assert.ok(src.includes('applyTolerances(profile)'), 'put in force every frame the map is up and on every change');
});

test('the record keeps them; applyTolerances puts them in force; the address (?bubbleclose=, ?bubblesmooth=) wins over the rows', () => {
  const store = new Map(), st = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const p = newProfile(); p.galFill = 0; p.galJoin = 3.5; p.galSmoothing = 'fast'; saveProfile(p, st);
  const q = loadProfile(st); assert.equal(q.galFill, 0); assert.equal(q.galJoin, 3.5); assert.equal(q.galSmoothing, 'fast');
  lockFromAddress('');
  applyTolerances(q);
  assert.equal(bubbleClose(), 0); assert.equal(bubbleSmooth(), 3.5); assert.equal(smoothingNow(), 'fast');
  applyTolerances({}); assert.equal(bubbleClose(), BUBBLE_CLOSE, 'never set: the defaults'); assert.equal(bubbleSmooth(), BUBBLE_SMOOTH); assert.equal(smoothingNow(), SMOOTHING_DEFAULT);
  setBubbleClose(1.8); setBubbleSmooth(0.8); lockFromAddress('?bubbleclose=1.8&bubblesmooth=0.8');
  applyTolerances({ galFill: 0.4, galJoin: 5 });
  assert.equal(bubbleClose(), 1.8); assert.equal(bubbleSmooth(), 0.8); assert.equal(fillText(0.4), '1.8 ly'); assert.equal(joinText(5), '0.8 ly');
  lockFromAddress('?bubbleclose=abc'); applyTolerances({ galFill: 0.4 }); assert.equal(bubbleClose(), 0.4, 'a bad address value locks nothing');
  lockFromAddress(''); applyTolerances({});
});

test('the smoothing picker: auto, exact, fast', () => {
  assert.deepEqual(SMOOTHINGS.map((m) => m.id), ['auto', 'exact', 'fast']); assert.equal(SMOOTHING_DEFAULT, 'auto');
  assert.equal(smoothingOf('nope'), 'auto'); assert.equal(nextSmoothing('auto'), 'exact'); assert.equal(nextSmoothing('auto', -1), 'fast'); assert.equal(smoothingLabel('fast'), 'FAST');
});

/** n spheres in a row, 1.5 ly apart. */
const row = (n) => Array.from({ length: n }, (_, i) => ({ pos: [i * 1.5, 0, (i % 3) * 0.2], r: 1.3, fi: 0 }));

test('the fill cache holds the last fill while a near-enough set is waited for or worked out; a new closing size starts at once and shows nothing stale', () => {
  const S = row(40), cache = new FillCache(1e9, 4);
  const first = cache.request(S, 1.2); assert.ok(first && !cache.stale);
  const near = [...S.slice(1), { pos: [99, 0, 0], r: 1.3, fi: 0 }, { pos: [9, 9, 9], r: 1.3, fi: 0 }]; // (a few at the view's edge in and out)
  const c2 = new FillCache(0.001, 4); c2.done = cache.done; c2.last = cache.last;
  assert.strictEqual(c2.request(near, 1.2), first, 'the last one while the new set settles'); assert.ok(c2.stale);
  for (let i = 0; i < 6; i++) c2.request(near, 1.2);
  assert.ok(c2.job || c2.done.size > 1, 'and then it works');
  const c3 = new FillCache(0.001, 4); c3.done = cache.done; c3.last = cache.last;
  assert.equal(c3.request(near.slice(0, 20), 1.2), null, 'a quite different set: nothing');
  const c4 = new FillCache(0.001, 4); c4.done = cache.done; c4.last = cache.last; for (let i = 0; i < 6; i++) c4.request(S, 1.2);
  assert.equal(c4.request(S, 0.8), null, 'another closing size: the stale fill of the old one is not shown');
  assert.ok(c4.job, 'and the work starts at once (the set has stood still): no settling again'); assert.ok(!c4.stale);
});

test('the smooth mode of a picture: the card marches by default (auto and exact), fast shades; the harness can force either', () => {
  const S = row(6), bubbles = { spheres: S, facs: ['lantern'] }, canvas = { drawImage() {} };
  const cam = { C: [0, -30, 8], f: [0, 0.96, -0.27], r: [1, 0, 0], u: [0, 0.27, 0.96], cx: 160, cy: 90, foc: 184 }, view = { x0: 0, y0: 0, x1: 320, y1: 180 };
  const modes = [];
  setGpuBubblesForTest({ render: (spheres, cols, c, sz, v, t, opts) => { modes.push(opts.smoothMode); return { canvas: {}, n: spheres.length, walls: 0 }; } });
  Object.assign(bubbleStats, { fillSync: true, smoothMode: null });
  const mode = (setting, forced = null) => { applyTolerances({ galSmoothing: setting }); bubbleStats.smoothMode = forced; drawBubbles(canvas, bubbles, cam, 320, 180, 2, view, { gpu: true }); return modes.at(-1); };
  try {
    assert.equal(mode('auto'), 'march', 'the card in auto: exact'); assert.equal(bubbleStats.smoothUsed, 'march');
    assert.equal(mode('exact'), 'march'); assert.equal(mode('fast'), 'shade'); assert.equal(bubbleStats.smoothUsed, 'shade');
    assert.equal(mode('fast', 'march'), 'march', 'the harness wins'); assert.equal(mode('exact', 'shade'), 'shade');
  } finally { Object.assign(bubbleStats, { fillSync: false, smoothMode: null }); applyTolerances({}); setGpuBubblesForTest(undefined); }
  const src = readFileSync(new URL('../src/flight/panels.js', import.meta.url), 'utf8');
  assert.ok(/stillFrames >= REFINE_FRAMES \? 'march' : 'shade'/.test(src), 'the processor in auto: shade while the camera moves, march once it has stood still');
});
