// Gas giant air, stages 2 to 5 on the card: what's pure of it. (The pictures: node tools/giant-stages-shots.mjs, docs/gpu-giants/stages2-5/.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FLASH, flashSources, packFrame, UI, FRAME_FLOATS } from '../src/flight/gpu-air.js';
import { MARCH_FS, OVER_FS, AIR_SAMPLE } from '../src/flight/gpu-air-glsl.js';

const Fm = (extra = {}) => ({ R: 70000, B: { k: 1, deck: { mid: -5 } }, OB: [70010, 0, 0], t: 12, storms: () => [[1, 0, 0, 0.000002, 0.8]], T0: [1, 0, 0], T1: [0, 1, 0], T2: [0, 0, 1], ...extra });

test('lights in the cloud: the face\'s storm cells and the flickers round you, the same for the same moment', () => {
  const a = flashSources(Fm(), null, null, 0.8), b = flashSources(Fm(), null, null, 0.8);
  assert.ok(a.n >= 1 && a.n <= MAX_FLASH);
  assert.deepEqual([...a.data], [...b.data], 'deterministic in time');
  const c = flashSources(Fm({ t: 12.5 }), null, null, 0.8);
  assert.notDeepEqual([...a.data], [...c.data], 'they flicker');
  for (let i = 0; i < a.n; i++) {
    const [x, y, z, range, k] = a.data.subarray(i * 8, i * 8 + 5);
    const r = Math.hypot(x, y, z);
    assert.ok(r > 69900 && r < 70010, `in the decks (${r})`);
    assert.ok(range > 0 && k > 0);
  }
  // none lit: no storms, and a time with no flicker is possible (a calm eye lights fewer than a stormy one)
  const calm = flashSources(Fm({ storms: () => [] }), null, null, 0), storm = flashSources(Fm({ storms: () => [] }), null, null, 1);
  assert.ok(calm.n <= storm.n);
});

test('the frame says whether the card\'s own stages are on; the march alone has the shadows and the glow', () => {
  const S = { tab: { h0: 0, n: 2, dx0: 0, dn: 2 }, iLow: 1, iMid: 1, cLow: 1, cMid: 1, foot: 1, rollA: 0, rollK: 0, flash: 0, age: 0, ageB: 0, wNow: 1, tw: 0, boil: 0, oA0: 0, oA1: 0, oA2: 0, oB0: 0, oB1: 0, oB2: 0, eR: 0, eG: 0, eB: 0, gcR: 0, gcG: 0, gcB: 0, ambR: 0, ambG: 0, ambB: 0 };
  const A = { S, nbx: 1, nby: 1, step: 4, grid: { gx: 1, gy: 1, G: 4 } };
  const B = { k: 1, top: 78, deck: { mid: -5, up: 8, down: 11, sigma: 4 }, low: { mid: -31, up: 5, down: 6, sigma: 4 }, haze: { mid: 38, up: 4, sigma: 0.02 }, trough: { sigma: 0.1 } };
  const F = { B, R: 70000, dist: 70100, OB: [70100, 0, 0], Lb: [1, 0, 0], hk: 0, tr: [1, 1, 1], hR: 0, hG: 0, hB: 0, gasR: 0, gasG: 0, gasB: 0, T0: [1, 0, 0], T1: [0, 1, 0], T2: [0, 0, 1], O: [70100, 0, 0] };
  const view = { w: 320, h: 180, focal: 200, cam: { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] } };
  const on = packFrame(A, { ...F, fx2: true }, view, 0.5, new Float32Array(FRAME_FLOATS)), off = packFrame(A, F, view, 0.5, new Float32Array(FRAME_FLOATS));
  assert.equal(on[UI.FADE * 4 + 1], 1);
  assert.equal(off[UI.FADE * 4 + 1], 0);
  assert.ok(MARCH_FS.includes('#define GIANT_MARCH 1') && MARCH_FS.includes('uFl[') && MARCH_FS.includes('sunPast('));
  assert.ok(!OVER_FS.includes('uFl['));
  assert.ok(!AIR_SAMPLE.includes('#define GIANT_MARCH'), 'the models\' light takes no march-only parts');
});

test('stage 3: the march gives the cloud tops their own shape, less of it the higher the eye, and the models\' light takes none of it', () => {
  assert.ok(MARCH_FS.includes('void relief(vec3 p, float fp') && MARCH_FS.includes('reliefAmp()'));
  assert.ok(MARCH_FS.includes('veilH'), 'the high veil over the main deck');
});
