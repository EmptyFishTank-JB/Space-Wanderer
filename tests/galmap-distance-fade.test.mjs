// The galaxy map's distance fade: stems (and their footings) and the settled marks fade out with the 3D distance from the
// grid's center, each by its own radius, the radius scaling with the zoom (full to 10 ly out, none from 30 ly out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drawMwStars } from '../src/flight/galmw.js';
import { mapView, microTier, DEFAULT_YAW, FADE_FULL, FADE_ZOOM_FULL, FADE_ZOOM_NONE, effectiveRadius, stemRadiusFade, stemReach, STEM_RADIUS_DEFAULT, MARK_RADIUS_DEFAULT, STEM_RADII, stemRadiusOf, markRadiusOf, stepMarkRadius, markRadiusAt, markRadiusFrac, markRadiusText, MARKERS, markerOf, nextMarker, drawMarker } from '../src/flight/galview.js';
import { newProfile, saveProfile, loadProfile } from '../src/flight/career.js';
import { isValueRow, VIEW_RADIUS_ROWS } from '../src/flight/mapmode.js';

const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

test('the fade curve: full to 0.4 of the radius, none at it, smooth and monotone between', () => {
  assert.equal(FADE_FULL, 0.4);
  const Re = 50;
  assert.equal(stemRadiusFade(0, Re), 1);
  assert.equal(stemRadiusFade(0.4 * Re, Re), 1);
  assert.equal(stemRadiusFade(Re, Re), 0);
  assert.equal(stemRadiusFade(Re + 30, Re), 0);
  assert.equal(stemRadiusFade(10, 0), 0, 'no radius: none');
  let prev = 1;
  for (let d = 20; d <= 50; d += 0.5) { const f = stemRadiusFade(d, Re); assert.ok(f <= prev + 1e-12, `monotone at ${d}`); prev = f; }
  assert.ok(near(stemRadiusFade(35, Re), 0.5), 'smoothstep: half way through is half');
});

test('the zoom rule: R to 10 ly out, a straight line down to 30, none from there', () => {
  assert.equal(FADE_ZOOM_FULL, 10);
  assert.equal(FADE_ZOOM_NONE, 30);
  assert.equal(effectiveRadius(50, 5), 50);
  assert.equal(effectiveRadius(50, 10), 50);
  assert.equal(effectiveRadius(50, 20), 25);
  assert.equal(effectiveRadius(50, 30), 0);
  assert.equal(effectiveRadius(50, 40), 0);
  assert.equal(effectiveRadius(0, 5), 0);
  // the example: at 10 ly with R = 50 they start fading at 20 ly and are gone at 50 ly
  assert.equal(stemReach([20, 0, 0], [0, 0], 0, 50, 10), 1);
  assert.ok(stemReach([21, 0, 0], [0, 0], 0, 50, 10) < 1);
  assert.equal(stemReach([50, 0, 0], [0, 0], 0, 50, 10), 0);
  // at 20 ly the same shape, scaled (full to 10, gone at 25)
  assert.equal(stemReach([10, 0, 0], [0, 0], 0, 50, 20), 1);
  assert.equal(stemReach([25, 0, 0], [0, 0], 0, 50, 20), 0);
  // 3D: the height counts
  assert.equal(stemReach([0, 0, 50], [0, 0], 0, 50, 10), 0);
  assert.equal(stemReach([0, 0, 0.5], [0, 0], 0, 50, 30), 0, 'at 30 ly: none even at the center');
});

test('defaults: 50 ly for both, stops include 50; a record on the old default moves, a customized one stays', () => {
  assert.equal(STEM_RADIUS_DEFAULT, 50);
  assert.equal(MARK_RADIUS_DEFAULT, 50);
  assert.ok(STEM_RADII.includes(50));
  const p = newProfile();
  assert.equal(stemRadiusOf(p.galStemR), 50);
  assert.equal(markRadiusOf(p.galMarkR), 50);
  const mk = (rec) => { const store = new Map(); const st = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }; const r = { ...newProfile(), ...rec }; delete r.galStemFade; saveProfile(r, st); return st; }; // (a saved record from before the fade: it has no flag)
  assert.equal(newProfile().galStemFade, 1, 'a new record is current');
  assert.equal(loadProfile(mk({ galStemR: 10 })).galStemR, 50, 'the old default: moved');
  assert.equal(loadProfile(mk({ galStemR: 30 })).galStemR, 30, 'customized: stays');
  assert.equal(loadProfile(mk({ galStemR: 0 })).galStemR, 0, 'off: stays');
  assert.equal(loadProfile(mk({})).galStemR, undefined, 'never set: the default applies');
  // once moved, a 10 picked afterward stays
  const st = mk({ galStemR: 10 }), q = loadProfile(st); q.galStemR = 10; saveProfile(q, st);
  assert.equal(loadProfile(st).galStemR, 10);
  // the mark's radius is kept with the record
  const q2 = newProfile(); q2.galMarkR = 20; const s2 = mk(q2);
  assert.equal(markRadiusOf(loadProfile(s2).galMarkR), 20);
});

test('the mark radius: its own stops and words; Off is a stop of the mark picker', () => {
  assert.equal(markRadiusText(50), '50 ly');
  assert.equal(markRadiusText(0), 'off');
  assert.equal(stepMarkRadius(50, 1), 75);
  assert.equal(stepMarkRadius(50, -1), 40);
  for (const r of STEM_RADII) assert.equal(markRadiusAt(markRadiusFrac(r)), r);
  assert.ok(MARKERS.some((m) => m.id === 'off'));
  assert.equal(markerOf('off'), 'off');
  assert.equal(markerOf(undefined), 'foot', 'the footprint is still the default');
  assert.equal(nextMarker('foot'), 'off');
  assert.equal(nextMarker('off'), MARKERS[0].id, 'and round again');
  const px = []; drawMarker({ px: (...a) => px.push(a), line() {}, fine: null }, 'off', { inhabited: true, reach: true }, { x: 10, y: 10 }, { x: 10, y: 20, ex: [4, 0], ey: [0, 2] }, [1, 2, 3], 0, 0, 1);
  assert.equal(px.length, 0, 'Off draws nothing');
});

test('the DISPLAY page rows obey the D-pad rule: the two sliders and the picker are value rows', () => {
  for (const r of Object.values(VIEW_RADIUS_ROWS)) assert.equal(isValueRow(r), true, r.id);
  assert.notEqual(VIEW_RADIUS_ROWS.markR.id, VIEW_RADIUS_ROWS.stem.id);
  const src = ['pilot.js', 'pilot/galaxy-map.js'].map((f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'); // (the pilot.js split: the code this reads is in src/ui/pilot/galaxy-map.js too)
  assert.match(src, /DISPLAY_ROWS = \[VIEW_ROW, BUBBLES_ROW, TERRITORY_ROW, SIZE_ROW, POP_ROW, STEM_ROW, MARK_ROW, MARK_R_ROW,/); // (SYSTEM SIZE and POPULATION SCALING sit after the territory picker: src/flight/galview.js; the territory picker, haze or bubbles, sits after the bubbles' check row now: src/flight/territory.js)
});

// ---- the drawing: stems, footings and marks through drawMwStars, with a recording raster and recorder ----
const size = { w: 426, h: 240 };
/** Draw stars (on the grid's plane at x = their `x`, y = 0, 1 ly up) at a zoom; returns each one's stem alpha and mark (footprint) alpha, 0 when not drawn. */
function draw({ dist, stemR, markR, marker = 'foot', xs }) {
  const cam = { focus: [0, 0, 0], yaw: DEFAULT_YAW, pitch: 0.5, dist }, view = mapView(cam, size), z0 = view.planeZ;
  const stars = xs.map((x, i) => ({ id: `s${i}`, pos: [x, 0, z0 + 1], color: [200, 200, 200], reach: true, inhabited: true, faction: 'meridian', vis: 1, mcolor: null }));
  const gal = { realistic: false, t: 0, stars, lanes: null, mw: { view, tier: microTier(dist), planeZ: z0, macro: 0, stems: 1, stemR, markR, marker, laneA: 0, marks: [], loading: false } };
  const R = { x0: 0, y0: 0, w: size.w, h: size.h, data: new Float32Array(size.w * size.h * 4), gpu: null }, fine = [], stems = [], footings = [];
  const rec = { gpu: { isGeoRec: true, stem: (q, foot, c, a) => stems.push({ foot, a }), footing: (f, m, c, a) => footings.push({ f, m, a }) }, save() {}, restore() {} };
  drawMwStars(R, gal, { cam, sel: -1 }, null, (p) => project(view, p), z0, fine);
  for (const d of fine) d(rec);
  const at = (x, list, pick) => { const s = stars[xs.indexOf(x)]; const hit = list.filter((e) => Math.abs((e.foot || e.f).x - s.foot[0]) < 0.01 && Math.abs((e.foot || e.f).y - s.foot[1]) < 0.01 && pick(e)); return hit.length ? Math.max(...hit.map((e) => e.a)) : 0; };
  return { stem: (x) => at(x, stems, () => true), mark: (x) => at(x, footings, (e) => e.m.length === 2), footing: (x) => at(x, footings, (e) => e.m.length === 1), stars, R, px: () => R.data.reduce((a, v) => a + v, 0) };
}
import { project } from '../src/flight/galview.js';

test('stems and marks fade by their own radii, at the zoom: separate settings', () => {
  const xs = [1, 12, 18, 30];
  const a = draw({ dist: 10, stemR: 50, markR: 20, xs }), none = draw({ dist: 10, stemR: 0, markR: 0, xs });
  assert.ok(a.stem(1) > 0.05 && a.mark(1) > 0.05, 'near the center: both');
  // stems out to 50 (full to 20), the mark to 20 (full to 8, none at 20)
  assert.ok(a.stem(18) > 0.05 && a.stem(18) >= a.stem(30), 'the stem reaches farther');
  assert.ok(a.stem(30) > 0.05, 'a stem at 30 ly with R = 50');
  assert.equal(a.mark(30), 0, 'no mark past its own radius');
  assert.ok(a.mark(12) < a.mark(1), 'the mark is fading at 12 ly');
  assert.equal(none.stem(1), 0); assert.equal(none.mark(1), 0);
  // swapped: a wide mark radius, no stems: marks without stems
  const b = draw({ dist: 10, stemR: 0, markR: 50, xs });
  assert.equal(b.stem(1), 0); assert.ok(b.mark(1) > 0.05, 'the footprint mark does not need a stem');
});

test('footings follow their stem; the footprint follows the settled mark', () => {
  const r = draw({ dist: 10, stemR: 30, markR: 50, xs: [1, 14, 25] });
  for (const x of [1, 14, 25]) assert.ok(Math.abs(r.footing(x) - Math.min(1, r.stem(x) * 2)) < 1e-9 || r.stem(x) <= 0.05, `footing at ${x}`);
  assert.ok(r.mark(25) > r.stem(25), 'the mark (R 50, still full at 20) outlasts the stem (R 30) at 25 ly');
});

test('the zoom: stems and marks shrink with it and are gone at 30 ly out', () => {
  const xs = [0.5, 10]; // (0.5 ly out: on the screen even at 5 ly zoom)
  for (const [dist, gone] of [[5, false], [10, false], [20, false], [30, true], [40, true]]) {
    const r = draw({ dist, stemR: 50, markR: 50, xs });
    assert.equal(r.stem(0.5) > 0.05, !gone, `stem at ${dist} ly out`);
    assert.equal(r.mark(0.5) > 0.05, !gone, `mark at ${dist} ly out`);
  }
  // 20 ly out: radius 25, so one 10 ly from the center (full to 10) is still full, one at 24 is fading
  const r20 = draw({ dist: 20, stemR: 50, markR: 50, xs: [10, 24] });
  assert.ok(r20.mark(10) > r20.mark(24));
});

test('mark Off hides every settled mark (the stems stay)', () => {
  for (const marker of MARKERS.map((m) => m.id)) {
    const before = draw({ dist: 10, stemR: 50, markR: 50, marker: 'off', xs: [1, 5] });
    const r = draw({ dist: 10, stemR: 50, markR: 50, marker, xs: [1, 5] });
    if (marker === 'off') { assert.equal(r.mark(1), 0); assert.equal(r.px(), before.px(), 'nothing added'); }
  }
  const off = draw({ dist: 10, stemR: 50, markR: 50, marker: 'off', xs: [1, 5] }), foot = draw({ dist: 10, stemR: 50, markR: 50, marker: 'foot', xs: [1, 5] }), dots = draw({ dist: 10, stemR: 50, markR: 50, marker: 'dots', xs: [1, 5] });
  assert.equal(off.mark(1), 0); assert.equal(off.mark(5), 0);
  assert.ok(off.stem(1) > 0.05, 'the stems stay');
  assert.ok(foot.mark(1) > 0.05);
  assert.ok(dots.px() > off.px(), 'the dots add pixels that Off does not');
});
