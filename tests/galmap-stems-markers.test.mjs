// The galaxy map's far cutoff is the star's distance from the camera's eye; only systems within the stem radius of the
// grid's center have stems and footprints (fading toward its edge; a slider, kept with the record, 10 ly to start); the
// settled systems' marks, one setting with the orbiting dots as its default; the main menu hides the browser's arrow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapView, microTier, starAlpha, eyeDistance, stemAlpha, stemRadiusFade, STEM_RADIUS_DEFAULT, STEM_RADII, stemRadiusOf, stepStemRadius, stemRadiusAt, stemRadiusFrac, stemRadiusText, MARKERS, markerOf, nextMarker, drawMarker, DEFAULT_YAW } from '../src/flight/galview.js';
import { newProfile, saveProfile, loadProfile } from '../src/flight/career.js';

const size = { w: 426, h: 240 };

test('the far cutoff is the distance from the eye, not the depth along the view axis', () => {
  const v = mapView({ focus: [0, 0, 0], yaw: DEFAULT_YAW, pitch: 0.2, dist: 300 }, size), t = microTier(300);
  const along = (d, side = 0) => { const p = v.C.map((c, i) => c + v.f[i] * d + v.r[i] * side); return [p[0], p[1], v.planeZ]; };
  const inFront = along(100);
  assert.ok(Math.abs(eyeDistance(v, inFront) - Math.hypot(...inFront.map((x, i) => x - v.C[i]))) < 1e-9);
  assert.ok(starAlpha(v, t, inFront) > 0.5, 'near the eye: in');
  // the same depth along the view, but off to the side so it's farther from the eye than the cutoff: out
  const wide = along(t.depth * 0.95, 0);
  const sidePt = wide.slice(); // (find a sideways offset at the same axial depth whose eye distance passes the cutoff)
  const depthOf = (p) => p.reduce((a, x, i) => a + (x - v.C[i]) * v.f[i], 0);
  let side = 0;
  for (; side < 400; side += 5) { const q = along(0, side); const k = (depthOf(wide) - depthOf(q)); q[0] += v.f[0] * k; q[1] += v.f[1] * k; if (eyeDistance(v, q) > t.depth + 40) { sidePt[0] = q[0]; sidePt[1] = q[1]; break; } }
  assert.ok(eyeDistance(v, sidePt) > t.depth + 12, 'sanity: past the cutoff from the eye');
  assert.equal(starAlpha(v, t, sidePt), 0, 'past the cutoff from the eye (though no deeper along the view): out');
});

test('stem radius: 10 ly to start, a stop of the slider, fading out toward its edge', () => {
  assert.equal(STEM_RADIUS_DEFAULT, 50); // (was 10, before the distance fade)
  assert.ok(STEM_RADII.includes(STEM_RADIUS_DEFAULT));
  assert.equal(stemRadiusOf(undefined), 50, 'a new record: the default');
  assert.equal(stemRadiusOf('x'), 50);
  assert.equal(stemRadiusOf(22), 20, 'the nearest stop');
  assert.equal(stepStemRadius(10, 1), 15);
  assert.equal(stepStemRadius(10, -1), 5);
  assert.equal(stepStemRadius(0, -1), 0);
  assert.equal(stepStemRadius(100, 1), 100);
  assert.equal(stemRadiusAt(0), 0);
  assert.equal(stemRadiusAt(1), 100);
  for (const r of STEM_RADII) assert.equal(stemRadiusAt(stemRadiusFrac(r)), r);
  assert.equal(stemRadiusText(0), 'off');
  assert.equal(stemRadiusText(10), '10 ly');
  assert.equal(stemRadiusFade(0, 10), 1);
  assert.equal(stemRadiusFade(4, 10), 1, 'all of it to 40% of the way out (was 60%)');
  assert.equal(stemRadiusFade(10, 10), 0, 'none at the edge');
  assert.equal(stemRadiusFade(40, 10), 0);
  const mid = stemRadiusFade(8, 10);
  assert.ok(mid > 0 && mid < 1, 'between: fading, not stopping dead');
  assert.ok(stemRadiusFade(7, 10) > stemRadiusFade(9, 10));
  assert.equal(stemRadiusFade(0, 0), 0, 'off: none at all');
  assert.ok(stemAlpha(26) > 0.9, 'the map as it opens (26 ly out) shows them');
  assert.equal(stemAlpha(200), 0);
  assert.ok(stemAlpha(70, 50) > 0.9, 'a wide radius keeps them to farther out');
});

test('the stem radius and the mark are kept with the record', () => {
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const p = newProfile();
  assert.equal(stemRadiusOf(p.galStemR), 50); // (the default is 50 now)
  assert.equal(markerOf(p.galMarker), 'foot'); // (the default is the colored footprint now)
  p.galStemR = 30; p.galMarker = 'halo';
  saveProfile(p, storage);
  const q = loadProfile(storage);
  assert.equal(stemRadiusOf(q.galStemR), 30);
  assert.equal(markerOf(q.galMarker), 'halo');
});

/** A brush that keeps what's drawn. */
function brush() { const px = [], lines = []; return { px: (x, y, c, a) => px.push({ x, y, c, a }), line: (...a) => lines.push(a), px_: px, lines }; }
const star = (o = {}) => ({ inhabited: true, reach: true, station: false, ...o });
const FC = [120, 200, 255], Q = { x: 100, y: 80 }, FOOT = { x: 104, y: 120, ex: [4, 0], ey: [0, 2] };

test('the settled marks: the dots are the default, and each other option draws its own mark', () => {
  assert.equal(MARKERS[0].id, 'dots');
  assert.equal(markerOf(undefined), 'foot'); // (the colored footprint is the default now)
  assert.equal(markerOf('nonsense'), 'foot');
  assert.equal(new Set(MARKERS.map((m) => m.id)).size, MARKERS.length);
  assert.ok(MARKERS.length >= 5);
  assert.equal(nextMarker('dots'), MARKERS[1].id);
  assert.equal(nextMarker('dots', -1), MARKERS[MARKERS.length - 1].id);
  assert.equal(nextMarker(MARKERS[MARKERS.length - 1].id), 'dots');
  const counts = {};
  for (const m of MARKERS) {
    const b = brush();
    drawMarker(b, m.id, star(), Q, FOOT, FC, 1.3, 2, 1);
    counts[m.id] = b.px_.length;
    assert.ok(b.px_.length > 0 || m.id === 'off', `${m.id} draws something`); // (Off: nothing)
    assert.ok(b.px_.every((p) => p.c === FC && p.a > 0 && p.a <= 1), `${m.id}: the faction's color, a sane alpha`);
  }
  assert.equal(counts.dots, 6, "today's six dots");
  assert.equal(counts.slow, 4);
  // today's dots: where and how bright they have been (radius 3, flattened to 0.8, 0.75 in reach, 0.35 out of it)
  const d = brush(); drawMarker(d, 'dots', star(), Q, null, FC, 0, 0, 1);
  assert.ok(Math.abs(d.px_[0].x - 103) < 1e-9 && Math.abs(d.px_[0].y - 80) < 1e-9 && d.px_[0].a === 0.75);
  const out = brush(); drawMarker(out, 'dots', star({ reach: false }), Q, null, FC, 0, 0, 1);
  assert.ok(Math.abs(out.px_[0].a - 0.35) < 1e-3);
  // they turn; the steady ones don't
  const at = (m, t) => { const b = brush(); drawMarker(b, m, star(), Q, FOOT, FC, t, 0, 1); return JSON.stringify(b.px_); };
  assert.notEqual(at('dots', 0), at('dots', 1));
  assert.notEqual(at('slow', 0), at('slow', 1));
  for (const m of ['ring', 'halo', 'station', 'tick', 'foot']) assert.equal(at(m, 0), at(m, 5), `${m} is steady`);
  // slower and fainter than the dots
  const f = brush(), s = brush(); drawMarker(f, 'dots', star(), Q, null, FC, 1, 0, 1); drawMarker(s, 'slow', star(), Q, null, FC, 1, 0, 1);
  assert.ok(s.px_[0].a < f.px_[0].a);
  // the footprint's mark lies on the grid, round the foot; with no stem it falls back to a pale mark by the star
  const ft = brush(); drawMarker(ft, 'foot', star(), Q, FOOT, FC, 0, 0, 1);
  assert.ok(ft.px_.every((p) => Math.abs(p.x - FOOT.x) <= 4 * 1.7 + 1e-9 && Math.abs(p.y - FOOT.y) <= 2 * 1.7 + 1e-9));
  const nf = brush(); drawMarker(nf, 'foot', star(), Q, null, FC, 0, 0, 1);
  assert.equal(nf.px_.length, 0); // (no stem: nothing beside the star now)
  // the tick is on the stem, between the star and its foot; the station glyph is bigger for a port
  const tk = brush(); drawMarker(tk, 'tick', star(), Q, FOOT, FC, 0, 0, 1);
  assert.ok(tk.px_.every((p) => p.y > Q.y && p.y < FOOT.y));
  const a = brush(), c = brush(); drawMarker(a, 'station', star(), Q, null, FC, 0, 0, 1); drawMarker(c, 'station', star({ station: true }), Q, null, FC, 0, 0, 1);
  assert.ok(c.px_.length > a.px_.length);
  // nothing drawn at zero strength is visible
  for (const m of MARKERS) { const z = brush(); drawMarker(z, m.id, star(), Q, FOOT, FC, 0, 0, 0); assert.ok(z.px_.every((p) => p.a === 0), `${m.id} at no strength`); }
});

test("the main menu's pointer: the arrow is hidden there whatever else the body is (walking, passive)", () => {
  const css = readFileSync(new URL('../src/ui/cursor.js', import.meta.url), 'utf8');
  assert.match(css, /html body\.menuptr\.menu\.walking #feed/);
  assert.match(css, /html body\.menuptr\.menu\.passive #feed/);
  assert.match(css, /cursor: none !important/);
});
