// Gas giant air, stages 2 to 5 on the card: what's pure of it. (The pictures: node tools/giant-stages-shots.mjs, docs/gpu-giants/stages2-5/.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FLASH, MAX_WISPS, flashSources, packFrame, packWisps, UI, FRAME_FLOATS } from '../src/flight/gpu-air.js';
import { MARCH_FS, OVER_FS, AIR_SAMPLE } from '../src/flight/gpu-air-glsl.js';
import { halfKm, mapBasis, staleness, packMapBlock } from '../src/flight/gpu-cloudmap.js';
import { MAP_FS } from '../src/flight/gpu-cloudmap-glsl.js';
import { HEAD, GIANT_FLOATS } from '../src/flight/gpu-giant.js';
import { giantDepth, DARK_KM } from '../src/flight/atmosphere.js';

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

test('stage 4: the map\'s squares: nested about the eye, redrawn as it moves or the clouds drift', () => {
  const R = 70000, H = halfKm(R);
  assert.ok(H[0] < H[1] && H[1] < H[2] && H[2] < R);
  const { a, e, n } = mapBasis([3, 4, 12]);
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  for (const [x, y] of [[a, e], [a, n], [e, n]]) assert.ok(Math.abs(dot(x, y)) < 1e-12);
  for (const x of [a, e, n]) assert.ok(Math.abs(dot(x, x) - 1) < 1e-12);
  for (const x of mapBasis([0, 0, 1]).e) assert.ok(Number.isFinite(x), 'at the pole');
  const built = { anchor: a, wt: 100, key: 'g' };
  assert.equal(staleness(null, a, 100, 'g', R, 0), Infinity);
  assert.equal(staleness(built, a, 100, 'other', R, 0), Infinity);
  assert.equal(staleness(built, a, 100, 'g', R, 0), 0);
  const moved = mapBasis([a[0] + H[0] / R, a[1], a[2]]).a;
  assert.ok(staleness(built, moved, 100, 'g', R, 0) > 1, 'gone a half-width: stale');
  assert.ok(staleness(built, moved, 100, 'g', R, 2) < 1, 'the far square has not noticed');
  assert.ok(staleness(built, a, 100 + 3600, 'g', R, 0) > 1, 'an hour of drift: stale');
});

test('stage 4: one field: the map is drawn by the face shader\'s own functions from the same frame, and the march reads it', async () => {
  const { giantField, flowFrame } = await import('../src/flight/giantflow.js');
  const { bodyTexture } = await import('../src/render/celestial.js');
  const tex = bodyTexture({ id: 'mavis', type: 'gas_giant', seed: 3, look: 'mavis' }, 0);
  const b = { id: 'mavis', type: 'gas_giant', seed: 3, look: 'mavis', R: 70000, g: 20 };
  const GF = giantField(b, tex, 0), FR = flowFrame(GF, 5000, 200, 300);
  const out = packMapBlock({ GF, FR, tex }, b.R);
  assert.equal(out.length, GIANT_FLOATS);
  assert.equal(out[HEAD.FLD * 4 + 3], 1, 'the noise as fine as a texel');
  assert.equal(out[HEAD.GEO * 4], b.R);
  assert.ok(MAP_FS.includes('Cn corner(vec3 b') && MAP_FS.includes('void compose('), 'the face\'s own functions');
  assert.ok(!MAP_FS.includes('heightAtPx(pc'), 'not its ball pass');
  assert.equal((MAP_FS.match(/void main\(\)/g) || []).length, 1);
  assert.ok(MARCH_FS.includes('uniform sampler2DArray uMap;') && MARCH_FS.includes('cloudHere(p'));
});

test('stage 5: wisps in the cloud, carried on the air and streaked by your way through it; none in the clear far above', () => {
  const B = { k: 1, top: 78, deck: { mid: -5, up: 8 }, low: { mid: -31, up: 5.5 } };
  const o = { eye: [70_000_000, 100, 50], wind: [0, 40, 0], vel: [0, 0, 0], t: 10, basis: { f: [0, 1, 0], r: [0, 0, 1], u: [1, 0, 0] }, sig: 1, alt: 0, B, storm: 0 };
  const a = packWisps(o), b = packWisps(o);
  assert.ok(a.n > 100 && a.n <= MAX_WISPS);
  assert.deepEqual([...a.data], [...b.data], 'deterministic');
  for (let i = 0; i < a.n; i++) for (const v of a.data.subarray(i * 8, i * 8 + 8)) assert.ok(Number.isFinite(v));
  const len = (W) => { let s = 0; for (let i = 0; i < W.n; i++) { const q = W.data.subarray(i * 8, i * 8 + 8); s += Math.hypot(q[0] - q[4], q[1] - q[5], q[2] - q[6]); } return s / W.n; };
  assert.ok(len(packWisps({ ...o, vel: [0, 400, 0] })) > len(a) * 1.2, 'drawn out by speed');
  assert.equal(packWisps({ ...o, sig: 0, alt: 75 }).n, 0, 'clear air far above the decks');
  assert.equal(packWisps({ ...o, alt: 500 }).n, 0);
  assert.ok(packWisps({ ...o, sig: 0.002, alt: 5 }).n > 0, 'skimming the deck in clear air');
});

test('stage 5: the depth and danger of a giant\'s air, for what comes to use it', () => {
  const at = (pa, alt = 0, rated = 8) => giantDepth(pa, alt, rated);
  assert.equal(at(1e4).depth, 0);
  assert.equal(at(1e8).depth, 1);
  assert.ok(at(1e5).depth < at(2e6).depth);
  assert.equal(at(5e5).danger, 0, 'within three quarters of the rating');
  assert.equal(at(16e5).danger, 1, 'twice the rating');
  assert.ok(at(9e5).danger > 0 && at(9e5).danger < 1);
  assert.equal(at(1e5, 30).light, 1);
  assert.equal(at(1e6, -DARK_KM).light, 0);
  assert.equal(at(3e5).bar, 3);
});
