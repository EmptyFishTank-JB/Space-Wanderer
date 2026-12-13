// The accretion disk's named styles (src/flight/accretion.js STYLES): 'soft' (the first, hazy and thick) and 'sharp'
// (thin, banded with dark gaps, crisp rims, vivid colors), and menu scene 17 which is scene 16's shot in the sharp style.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { makeView, traceRay, holeGas, halfHeight, gasParams, photonRing, DISK_STYLE, STYLES, B_CRIT } from '../src/flight/accretion.js';
import { MENU_SCENES, stageOf } from '../src/flight/menustages.js';
import { stageSgrA } from '../src/flight/menustages2.js'; // (scene 6 is the pulsar now: the old painted stage is called by name)

const viewAt = (el, style, activity = 0.95, t = 5) => {
  const e = (el * Math.PI) / 180, c = [Math.cos(e), 0, Math.sin(e)];
  return makeView({ activity, n: [0, 0, 1], spin: 1, seed: 5, style }, c, [0, 1, 0], [-Math.sin(e), 0, Math.cos(e)], t);
};
const ray = (V, b, ux, uy) => { const o = [0, 0, 0, 1]; traceRay(V, b, ux, uy, o); return o; };
const lum = (o) => o[0] + o[1] + o[2];

test('styles: soft is today\'s and the in-flight default, sharp is named; a stage may set its own', () => {
  assert.deepEqual(STYLES, ['soft', 'gap', 'observed', 'feeding']); // (was ['soft', 'sharp']: that style was dropped; then ['soft', 'gap']: 'observed' and 'feeding' added)
  assert.equal(DISK_STYLE, 'soft');
  const st = { b: { cls: 'BH' }, activity: 0.9 };
  assert.equal(holeGas(st, null).style, DISK_STYLE);
  assert.equal(holeGas({ ...st, diskStyle: 'gap' }, null).style, 'gap'); // (was sharp)
  assert.equal(holeGas({ ...st, diskStyle: 'nonsense' }, null).style, DISK_STYLE);
  assert.deepEqual(gasParams(0.9), gasParams(0.9, 'soft'));
});

test.skip('sharp is thinner and has a crisper ring', () => { // (skipped: the sharp style is gone)
  for (const R of [3, 6, 12]) assert.ok(halfHeight(0.95, R, 'sharp') < halfHeight(0.95, R, 'soft') * 0.5, `thinner at ${R}`);
  const ringAt = (s, k) => photonRing(gasParams(0.95, s), B_CRIT * (1.03 + k * 0.03), 0, 0);
  assert.ok(ringAt('sharp', 0) >= ringAt('soft', 0), 'at least as bright on the ring');
  assert.ok(ringAt('sharp', 1) < ringAt('soft', 1) * 0.5, 'and gone a little way off it');
});

test.skip('sharp has higher contrast: bright lanes and dark gaps along the disk, where soft stays hazy', () => {
  // the light along a ray from the shadow out across the near side of a tilted disk: its spread (max against min, over many rays)
  const spread = (style) => {
    const V = viewAt(20, style); let lo = Infinity, hi = 0, n = 0, sumsq = 0, sum = 0;
    for (let b = 4; b < 11; b += 0.05) { const l = lum(ray(V, b, 1, 0)); lo = Math.min(lo, l); hi = Math.max(hi, l); sum += l; sumsq += l * l; n++; }
    const mean = sum / n; return { cv: Math.sqrt(Math.max(0, sumsq / n - mean * mean)) / mean, ratio: hi / (lo + 1e-3) };
  };
  const a = spread('soft'), b = spread('sharp');
  assert.ok(b.cv > a.cv * 1.4, `contrast: soft ${a.cv.toFixed(2)}, sharp ${b.cv.toFixed(2)}`);
  assert.ok(b.ratio > a.ratio, `bright to dark: soft ${a.ratio.toFixed(1)}, sharp ${b.ratio.toFixed(1)}`);
});

test.skip('the colors stay vivid in the sharp style (more saturated than soft)', () => {
  const sat = (style) => { const V = viewAt(20, style); let s = 0, n = 0; for (let b = 4; b < 10; b += 0.1) { const o = ray(V, b, 1, 0), m = Math.max(o[0], o[1], o[2]); if (m > 0.05) { s += 1 - Math.min(o[0], o[1], o[2]) / m; n++; } } return s / n; };
  assert.ok(sat('sharp') > sat('soft') + 0.1, `${sat('soft')} against ${sat('sharp')}`);
});

test('both styles still show the disk edge-on: the band, and the far side arched over and under the shadow', () => {
  for (const style of ['soft']) { // (was STYLES: the gap style's disk starts further out, see tests/accretion-gap.test.mjs)
    const V = viewAt(0.5, style);
    const band = lum(ray(V, 7, 1, 0)), over = lum(ray(V, 4.2, 0, 1)), under = lum(ray(V, 4.2, 0, -1));
    assert.ok(band > 0.1, `${style}: band ${band}`);
    assert.ok(over > 0.05 && under > 0.05, `${style}: over ${over} under ${under}`);
    assert.ok(Math.abs(over - under) / (over + under) < 0.3, `${style}: both alike`);
    assert.equal(ray(V, 1, 0, 1)[3], 0, `${style}: the shadow's middle is black`);
  }
});

test('menu scene 17: scene 16\'s shot in the sharp style; 6 and 16 keep theirs', () => {
  const ids = MENU_SCENES.map((s) => s.id);
  assert.equal(ids.indexOf('sgratruegap'), 16); // (was sgratruesharp)
  const [a, b, c] = [null, 15, 16].map((i) => (i === null ? stageSgrA(data.space) : stageOf(i, data.space))); // (was 5: scene 6's old painted look)
  assert.ok(a.scene.star.disk && !a.scene.star.diskStyle, 'scene 6: painted');
  assert.ok(!b.scene.star.disk && !b.scene.star.diskStyle && holeGas(b.scene.star, b.scene).style === 'soft', 'scene 16: soft');
  assert.ok(!c.scene.star.disk && holeGas(c.scene.star, c.scene).style === 'observed', 'scene 17: observed'); // (was sharp, then gap)
  // (scene 17 is no longer scene 16's shot: it is the observed look, its own shot, quiet, without the ship)
  // assert.deepEqual(c.scene.star.diskN, b.scene.star.diskN); assert.equal(c.scene.star.activity, b.scene.star.activity);
  // assert.deepEqual(c.camAt(0), b.camAt(0), 'the same shot');
  assert.ok(c.scene.star.activity < 0.1 && c.models(0, c.camAt(0)).length === 0, 'quiet, no ship');
});
