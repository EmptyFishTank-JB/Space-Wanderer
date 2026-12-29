// The galaxy map's bubble tolerances as DISPLAY rows (src/flight/tolerances.js): POCKET FILL (the closing size), BUBBLE JOIN (the smooth-union blend) and
// BUBBLE SMOOTHING (exact, fast or auto), kept with the record, overridden by the address, shown by territory; the fill cache holding a near-enough fill
// while a new one is worked out; and what the smooth mode of a picture follows (the card marches, the processor's auto refines once still).
// (2026-12-29: the bubble view was removed with BUBBLE JOIN and BUBBLE SMOOTHING; the lines and tests of those are cut or retired, each marked; POCKET FILL stays.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FILL_STOPS, FILL_ROW, fillOf, stepFill, fillAt, fillFrac, fillText, applyTolerances, lockFromAddress } from '../src/flight/tolerances.js'; // (2026-12-29: BUBBLE JOIN and BUBBLE SMOOTHING went with the bubble view)
import { isValueRow } from '../src/flight/mapmode.js';
import { BUBBLE_CLOSE, bubbleClose, setBubbleClose, FillCache } from '../src/render/bubblefill.js';
import { newProfile, saveProfile, loadProfile } from '../src/flight/career.js';

test('the stops: OFF, then 0.4 to 3 ly in 0.2 for the fill and 0.5 to 5 ly in 0.5 for the join; the defaults are stops', () => {
  assert.deepEqual(FILL_STOPS.slice(0, 4), [0, 0.4, 0.6, 0.8]);
  assert.equal(FILL_STOPS.at(-1), 3); assert.equal(FILL_STOPS.length, 1 + 14);
  assert.ok(FILL_STOPS.includes(BUBBLE_CLOSE)); // (2026-12-29: BUBBLE JOIN and BUBBLE SMOOTHING went with the bubble view)
  assert.equal(fillOf(undefined), BUBBLE_CLOSE); assert.equal(fillOf('x'), BUBBLE_CLOSE); // (2026-12-29: BUBBLE JOIN and BUBBLE SMOOTHING went with the bubble view)
  assert.equal(fillOf(0), 0, 'off stays off'); // (2026-12-29: BUBBLE JOIN and BUBBLE SMOOTHING went with the bubble view)
  assert.equal(fillOf(1.25), 1.2, 'a kept value is made a stop'); // (2026-12-29: BUBBLE JOIN and BUBBLE SMOOTHING went with the bubble view)
});

test('stepping: left and right move one stop and stop at the ends; a click on the track picks the stop; the words are in ly', () => {
  assert.equal(stepFill(1.2, 1), 1.4); assert.equal(stepFill(1.2, -1), 1); assert.equal(stepFill(0.4, -1), 0); assert.equal(stepFill(0, -1), 0); assert.equal(stepFill(3, 1), 3);
  for (const v of FILL_STOPS) assert.equal(fillAt(fillFrac(v)), v);
  lockFromAddress('');
  assert.equal(fillText(1.2), '1.2 ly'); assert.equal(fillText(0), 'off'); // (2026-12-29: BUBBLE JOIN and BUBBLE SMOOTHING went with the bubble view)
});

// (2026-12-29: was 'the rows: sliders of the VIEW group stepped by the D-pad, the smoothing a picker; BUBBLES shows all three, HAZE the fill alone'; the fill alone now)
test('the row: POCKET FILL, a slider of the VIEW group stepped by the D-pad, on the DISPLAY page', () => {
  assert.equal(FILL_ROW.group, 'VIEW'); assert.ok(isValueRow(FILL_ROW)); assert.equal(FILL_ROW.kind, 'slider');
  const src = ['pilot.js', 'pilot/galaxy-map.js'].map((f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n');
  assert.ok(src.includes('MARK_R_ROW, FILL_ROW, ...SHOW_ROWS]'), 'on the DISPLAY page');
  assert.ok(!src.includes('JOIN_ROW') && !src.includes('SMOOTH_ROW'), 'no BUBBLE JOIN or BUBBLE SMOOTHING row');
  assert.ok(src.includes('applyTolerances(profile)'), 'put in force every frame the map is up and on every change');
});

// (2026-12-29: was 'the record keeps them; ... the address (?bubbleclose=, ?bubblesmooth=) wins over the rows'; the join's and the smoothing's lines cut)
test('the record keeps it; applyTolerances puts it in force; the address (?bubbleclose=) wins over the row', () => {
  const store = new Map(), st = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const p = newProfile(); p.galFill = 0; saveProfile(p, st);
  const q = loadProfile(st); assert.equal(q.galFill, 0);
  lockFromAddress('');
  applyTolerances(q);
  assert.equal(bubbleClose(), 0);
  applyTolerances({}); assert.equal(bubbleClose(), BUBBLE_CLOSE, 'never set: the default');
  setBubbleClose(1.8); lockFromAddress('?bubbleclose=1.8');
  applyTolerances({ galFill: 0.4 });
  assert.equal(bubbleClose(), 1.8); assert.equal(fillText(0.4), '1.8 ly');
  lockFromAddress('?bubbleclose=abc'); applyTolerances({ galFill: 0.4 }); assert.equal(bubbleClose(), 0.4, 'a bad address value locks nothing');
  lockFromAddress(''); applyTolerances({});
});

// (retired 2026-12-29 with the bubble view: 'the smoothing picker: auto, exact, fast')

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

// (retired 2026-12-29 with the bubble view: 'the smooth mode of a picture: the card marches by default ...', the glass drawing's own)

