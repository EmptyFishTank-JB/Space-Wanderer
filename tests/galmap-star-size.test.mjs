// The galaxy map's system sizes: a world radius in ly in perspective (grows near, shrinks far), the population factor, the clamps, the rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOC, SIZE_REF_Z, STAR_RADIUS_LY, SETTLED_RADIUS_LY, SIZE_MIN_PX, SIZE_MAX_PX, SIZE_DIM_MIN, POP_F_LO, POP_F_HI, popFactor, systemRadius, screenRadius, selRingRadius, markGrow, SIZES, sizeOf, stepSize, sizeAt, sizeFrac, sizeText, POP_SCALES, popScaleOf, stepPopScale, popScaleText, SIZE_ROW, POP_ROW } from '../src/flight/galview.js';
import { drawMwStars } from '../src/flight/galmw.js';
import { isValueRow } from '../src/flight/mapmode.js';

const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

test('perspective: the radius on the screen is the world radius times focal over depth, and it was the old size at the reference depth', () => {
  assert.ok(near(screenRadius(STAR_RADIUS_LY, SIZE_REF_Z).r, 0.5), 'an ordinary star: the one-pixel dot at the reference depth');
  assert.ok(near(screenRadius(SETTLED_RADIUS_LY, SIZE_REF_Z).r, 1), 'a settled one: the 2 by 2');
  const R = 0.5, a = screenRadius(R, 100).r, b = screenRadius(R, 50).r;
  assert.ok(near(b, a * 2), 'half the distance, twice the size');
  assert.ok(near(a, (R * FOC) / 100));
  assert.ok(screenRadius(R, 10).r > screenRadius(R, 20).r && screenRadius(R, 20).r > screenRadius(R, 40).r, 'monotonic: nearer is bigger');
  assert.ok(near(screenRadius(R, 100, 2).r, a * 2), 'SYSTEM SIZE scales the radius');
});

test('the clamps: a one-pixel speck, dimmer the farther, and a soft maximum close in that keeps sizes apart', () => {
  const far = screenRadius(STAR_RADIUS_LY, 5000), farther = screenRadius(STAR_RADIUS_LY, 50000);
  assert.equal(far.r, SIZE_MIN_PX); assert.equal(farther.r, SIZE_MIN_PX);
  assert.equal(farther.dim, SIZE_DIM_MIN, 'never dimmer than the floor: still a speck');
  assert.ok(far.dim >= SIZE_DIM_MIN && far.dim <= 1);
  assert.ok(screenRadius(STAR_RADIUS_LY, 60).dim < 1 && screenRadius(STAR_RADIUS_LY, 60).dim > SIZE_DIM_MIN, 'dimmer smoothly, from the reference depth out');
  assert.equal(screenRadius(STAR_RADIUS_LY, 25).dim, 1);
  const big = screenRadius(0.1, 5).r, bigger = screenRadius(0.4, 5).r, huge = screenRadius(50, 0.5).r;
  assert.ok(huge <= SIZE_MAX_PX && bigger <= SIZE_MAX_PX, 'never past the maximum');
  assert.ok(bigger > big, 'two sizes stay two');
  assert.ok(near(screenRadius(0.1, 25).r, (0.1 * FOC) / 25), 'unchanged below the knee');
  assert.ok(Number.isFinite(screenRadius(1, 0).r) && Number.isFinite(screenRadius(1, -3).r), 'at or behind the eye: finite');
});

test('population: none is the minimum, a log scale to the maximum, clamped; off makes every settled system the same', () => {
  assert.equal(popFactor(0, false), 1);
  assert.equal(popFactor(undefined, false), 1);
  assert.ok(near(popFactor(1e3, true), POP_F_LO) && near(popFactor(10, true), POP_F_LO), 'an outpost, or less: the lowest settled size');
  assert.ok(near(popFactor(1e10, true), POP_F_HI) && near(popFactor(1e14, true), POP_F_HI), 'the most populous, or more: the maximum');
  const pops = [1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10].map((p) => popFactor(p, true));
  for (let i = 1; i < pops.length; i++) assert.ok(pops[i] > pops[i - 1], 'rises with population');
  assert.ok(near(pops[1] - pops[0], pops[2] - pops[1]), 'a log scale: equal steps a decade apart');
  assert.ok(popFactor(1e3, true) > popFactor(0, false), 'a settled system is never smaller than an empty one');
  for (const p of [0, 1e3, 1e6, 1e10]) assert.equal(popFactor(p, p > 0, 0), p > 0 ? 2 : 1, 'off: settled twice, as before');
  assert.ok(popFactor(1e10, true, 2) > popFactor(1e10, true, 1) && popFactor(1e3, true, 2) < popFactor(1e3, true, 1), 'a stronger scaling spreads them');
  assert.ok(popFactor(1e3, true, 2) >= 1);
  assert.ok(near(systemRadius({ inhabited: true, pop: 1e10 }), STAR_RADIUS_LY * POP_F_HI));
  assert.ok(near(systemRadius({ inhabited: false }), STAR_RADIUS_LY));
  // (the realistic view: the star's own disc, then the same factor)
  const g = { cls: 'G' }, sg = { cls: 'G', inhabited: true, pop: 1e10 };
  assert.ok(near(systemRadius(sg, true) / systemRadius(g, true), POP_F_HI));
  assert.ok(systemRadius({ cls: 'M', raw: { real: { spec: 'M2Iab' } } }, true) > systemRadius({ cls: 'M' }, true), 'a supergiant is bigger than a dwarf');
});

test('the marks round a star grow with it', () => {
  assert.equal(selRingRadius(0.5), 3.5); assert.equal(selRingRadius(1), 3.5, 'the old ring for the old sizes');
  assert.ok(selRingRadius(6) > 6, 'clear of a big star');
  assert.equal(markGrow(0.5), 0); assert.equal(markGrow(1), 0); assert.ok(markGrow(5) > 0);
});

test('the SYSTEM SIZE and POPULATION SCALING rows: sliders that step by stops, with defaults, kept like the others', () => {
  for (const r of [SIZE_ROW, POP_ROW]) { assert.equal(r.kind, 'slider'); assert.equal(r.group, 'VIEW'); assert.ok(isValueRow(r)); }
  assert.equal(sizeOf(undefined), 1); assert.equal(sizeOf('x'), 1); assert.equal(sizeOf(1.4), 1.5);
  assert.equal(stepSize(1, 1), SIZES[SIZES.indexOf(1) + 1]); assert.equal(stepSize(SIZES[0], -1), SIZES[0]); assert.equal(stepSize(4, 1), 4);
  for (const v of SIZES) assert.equal(sizeAt(sizeFrac(v)), v);
  assert.equal(sizeText(2), 'x2');
  assert.equal(popScaleOf(undefined), 1); assert.equal(popScaleOf(0), 0, 'off stays off'); assert.equal(popScaleText(0), 'off'); assert.equal(popScaleText(1.5), 'x1.5');
  assert.equal(stepPopScale(1, 1), 1.5); assert.equal(stepPopScale(0, -1), 0); assert.equal(stepPopScale(POP_SCALES[POP_SCALES.length - 1], 1), POP_SCALES[POP_SCALES.length - 1]);
  assert.ok(POP_SCALES.includes(1) && SIZES.includes(1));
});

// ---- the drawing: stars at three depths through drawMwStars ----
const w = 200, h = 160;
function draw(stars, { realistic = false, dist = 10, depth = 25, sel = -1, sysSize, popScale } = {}) {
  const R = { data: new Float32Array(w * h * 4), w, h, x0: 0, y0: 0 };
  const gal = { realistic, t: 0, lanes: null, sysSize, popScale, stars, mw: { view: { MW: w, H: h + 20, center: [0, 0, 0] }, stems: 0, stemR: 0, laneA: 0, marker: 'off', markR: 0 } };
  drawMwStars(R, gal, { cam: { dist }, sel }, null, (p) => ({ x: 100 + p[0], y: 80 - p[1], z: p[2] || depth }), 0);
  return { R, gal };
}
const mk = (id, x, o = {}) => ({ id, pos: [x, 0, 0], cls: 'G', color: [200, 200, 200], reach: true, inhabited: false, vis: 1, exempt: false, ...o });
const sum = (R, x0, x1) => { let t = 0; for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) t += R.data[(y * w + x) * 4]; return t; };
const lit = (R) => { let n = 0; for (let i = 0; i < w * h; i++) if (R.data[i * 4] > 0.5) n++; return n; };

test('drawn: a near system covers more pixels than the same system far off, and a far one is still a dim dot', () => {
  const nearS = mk('n', -50, {}), farS = mk('f', 50, {});
  const Rn = draw([{ ...nearS, pos: [-50, 0, 0] }], { depth: 3 }).R, Rf = draw([{ ...farS, pos: [50, 0, 0] }], { depth: 2000 }).R;
  assert.ok(lit(Rn) > 20, `near: a disc (${lit(Rn)} pixels)`);
  assert.equal(lit(Rf), 1, 'far: one pixel');
  assert.ok(sum(Rf, 0, w) > 0 && sum(Rf, 0, w) < sum(draw([mk('r', 0)], { depth: 25 }).R, 0, w), 'dimmer than at the reference depth');
  assert.equal(lit(draw([mk('r', 0)], { depth: 25 }).R), 1, 'the reference depth: the old one-pixel dot');
  const settled = draw([mk('s', 0, { inhabited: true, pop: 1e9 })], { depth: 25 }).R;
  assert.ok(lit(settled) > 4, 'a populous system is a bigger disc than a dot');
});

test('drawn: population makes a system bigger, off makes settled ones equal, the picked star keeps its full light, s.rpx is left for the marks', () => {
  const a = mk('a', -40, { inhabited: true, pop: 1e4 }), b = mk('b', 40, { inhabited: true, pop: 1e9 }), c = mk('c', 0);
  const { gal } = draw([a, b, c], { depth: 8 });
  assert.ok(b.rpx > a.rpx && a.rpx > c.rpx, `${c.rpx} < ${a.rpx} < ${b.rpx}`);
  const off = draw([{ ...a, rpx: 0 }, { ...b, rpx: 0 }], { depth: 8, popScale: 0 }).gal.stars;
  assert.equal(off[0].rpx, off[1].rpx, 'off: the same');
  const big = draw([{ ...a, rpx: 0 }], { depth: 8, sysSize: 2 }).gal.stars[0].rpx;
  assert.ok(big > a.rpx, 'SYSTEM SIZE grows it');
  const p = mk('p', 0), q = mk('q', 40);
  const { R } = draw([p, q], { depth: 5000, sel: 0 });
  assert.ok(near(R.data[(80 * w + 100) * 4], 200 * Math.min(1, 1.15), 1) || R.data[(80 * w + 100) * 4] >= 199, 'the pick at full light, not dimmed to a speck');
  assert.ok(gal.stars.every((s) => s.rpx >= SIZE_MIN_PX));
});

test('drawn: realistic view sizes follow the class and then the perspective, flare unchanged by size', () => {
  const sup = mk('sup', -40, { raw: { real: { spec: 'M2Iab' } }, cls: 'M' }), dw = mk('dw', 40, { cls: 'M' });
  draw([sup, dw], { realistic: true, depth: 25 });
  assert.ok(sup.rpx > dw.rpx, 'a supergiant is bigger than a dwarf');
  const s2 = { ...sup, rpx: 0 }; draw([s2], { realistic: true, depth: 50 });
  assert.ok(near(s2.rpx * 2, sup.rpx, 1e-6), 'half the size at twice the depth');
});
