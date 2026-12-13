// The black holes' looks (src/flight/accretion.js, menurender.js): the style each kind of hole gets, the flares' and the hot
// spot's fixed schedules, a disk that is a volume (never gone edge-on), jets that can be switched off, and the feeding scene's
// planet and flares staying in the picture. Menu scene 17 (Sgr A* as observed) and 18 (the feeding hole).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { v3 } from '../src/flight/world3d.js';
import {
  makeView, traceRay, holeGas, styleFor, gasParams, flaresAt, hotSpotAt, jetAt, jetImages, JETS, STYLES, B_CRIT, FL, FLARE_LIFE, SPOT_CYCLE, SPOT_LIFE, JET_LEN, QUIET,
} from '../src/flight/accretion.js';
import { MENU_SCENES, stageOf } from '../src/flight/menustages.js';
import { planetAt } from '../src/flight/menurender.js';
import { FEEDING_SHOT, stageSgrA } from '../src/flight/menustages2.js';

const BH = (extra = {}) => ({ b: { cls: 'BH' }, ...extra });
const viewAt = (el, style, activity = 0.9, t = 5, n = [0, 0, 1]) => {
  const e = (el * Math.PI) / 180, c = [Math.cos(e), 0, Math.sin(e)];
  return makeView({ activity, n, spin: 1, seed: 5, style }, c, [0, 1, 0], [-Math.sin(e), 0, Math.cos(e)], t);
};
const lum = (V, b, ux, uy) => { const o = [0, 0, 0, 1]; traceRay(V, b, ux, uy, o); return o[0] + o[1] + o[2]; };
/** The light summed over a grid of rays (b from the shadow out to 20 rs, round the picture). */
const total = (V, bMax = 20) => { let s = 0; for (let b = B_CRIT * 1.02; b < bMax; b += 0.4) for (let k = 0; k < 24; k++) s += lum(V, b, Math.cos(k * 0.2618), Math.sin(k * 0.2618)); return s; };

test('the style each kind of hole gets: lone none, companion-fed feeding (with jets), Sgr A* and catalog holes observed (none), stage overrides win', () => {
  assert.deepEqual(STYLES.slice(2), ['observed', 'feeding']);
  assert.equal(holeGas(BH(), { sys: { id: 'mw1:0.0.2.29' } }), null, 'a lone hole: no disk');
  const fed = holeGas({ b: { cls: 'BH', companion: { cls: 'K' } } }, { sys: { id: 'mw1:-1.-1.-1.32' }, seed: 3 });
  assert.equal(fed.style, 'feeding'); assert.equal(fed.jets, JETS); assert.ok(fed.activity >= 0.6);
  for (const id of ['real:sagittarius-a', 'real:some-catalog-hole']) {
    const q = holeGas(BH(), { sys: { id } });
    assert.equal(q.style, 'observed', id); assert.equal(q.activity, QUIET); assert.equal(q.jets, false, 'no jet');
  }
  assert.equal(styleFor(BH({ activity: 0.9 }), null), 'soft', 'a stage with its own activity keeps the old default');
  assert.equal(styleFor(BH({ activity: 0.9, diskStyle: 'gap' }), null), 'gap');
  assert.equal(styleFor(BH({ diskStyle: 'feeding', activity: 0.8 }), null), 'feeding');
  assert.equal(styleFor(BH({ diskStyle: 'nonsense', activity: 0.8 }), null), 'soft');
  // the jets are a flag: one hole's off, and the feeding hole's only
  assert.equal(holeGas({ ...BH({ companion: null }), b: { cls: 'BH', companion: {} }, jets: false }, { sys: { id: 'x' } }).jets, false);
  assert.equal(holeGas(BH({ activity: 0.9, diskStyle: 'soft' }), null).jets, false);
});

test('the flares: a fixed schedule from the seed, each living FLARE_LIFE s, the hot spot every SPOT_CYCLE s', () => {
  const P = gasParams(0.9, 'feeding');
  for (const seed of [1, 99, 643338062]) for (let t = 0; t < 120; t += 0.7) assert.deepEqual(flaresAt(seed, t, P), flaresAt(seed, t, P), 'the same at the same time');
  assert.notDeepEqual(flaresAt(1, 20, P), flaresAt(2, 20, P));
  let some = 0, most = 0;
  for (let t = 0; t < 200; t += 0.5) { const f = flaresAt(77, t, P); some += f.length > 0; most = Math.max(most, f.length); for (const x of f) { assert.ok(x.u >= 0 && x.u < 1 && x.env >= 0 && x.env <= 1 && x.R >= 5.5 && x.R <= P.rOut); } }
  assert.ok(some > 300 && most <= 3 + 1, `flares on for ${some} of 400 samples, at most ${most}`); // (they come in a few seconds' cycles: always one or two up)
  // each flare's age is within its life, and it turns with the gas: the same flare's angle moves on between two moments
  const a = flaresAt(77, 3.2, P), b = flaresAt(77, 3.9, P), m = a.find((x) => b.some((y) => y.ch === x.ch && y.k === x.k)), n = b.find((y) => m && y.ch === m.ch && y.k === m.k);
  if (m) { assert.ok(n.ang > m.ang && Math.abs(n.R - m.R) < 1e-12); assert.ok(n.u > m.u && n.u * FLARE_LIFE - m.u * FLARE_LIFE - 0.7 < 1e-9); }
  // the hot spot: on for SPOT_LIFE of every SPOT_CYCLE s, orbiting near the innermost stable orbit, the same each time asked
  let on = 0; const N = 2000;
  for (let i = 0; i < N; i++) { const t = (i / N) * SPOT_CYCLE * 5, h = hotSpotAt(5, t); assert.deepEqual(h, hotSpotAt(5, t)); if (h) { on++; assert.ok(h.R > 3 && h.R < 5.2 && h.env >= 0 && h.env <= 1 && h.period > 14 && h.period < 22); } }
  assert.ok(Math.abs(on / N - SPOT_LIFE / SPOT_CYCLE) < 0.03, `on ${on / N}`);
});

test('the disk is a volume: lit edge-on (inclination 90 degrees) as well as face-on, in every style, and the lensed far side arches over the shadow', () => {
  for (const style of ['soft', 'gap', 'feeding']) {
    const edge = total(viewAt(0, style)), tilted = total(viewAt(15, style)), face = total(viewAt(85, style));
    assert.ok(edge > 5, `${style} edge-on: ${edge}`);
    assert.ok(tilted > 5 && face > 5, `${style}: ${tilted} ${face}`);
    // right over the shadow's top and under it: the far side, bent up and down by the hole
    const V = viewAt(0, style);
    let up = 0, down = 0; for (let k = 1.1; k < 2.6; k += 0.05) { up += lum(V, B_CRIT * k, 0, 1); down += lum(V, B_CRIT * k, 0, -1); }
    assert.ok(up > 0.5 && down > 0.5, `${style}: arcs above ${up} and below ${down}`);
  }
  // the observed hole is held to a ring-like view (15 to 40 degrees off face-on) whatever the eye: never edge-on, never gone
  const c = [1, 0, 0];
  for (const n of [[0, 0, 1], [1, 0, 0], [-1, 0, 0], [0.6, 0, 0.8], [0, 1, 0]]) {
    const V = makeView({ activity: QUIET, n, spin: 1, seed: 5, style: 'observed' }, c, [0, 1, 0], [0, 0, 1], 5), th = (Math.acos(Math.abs(v3.dot(V.n, c))) * 180) / Math.PI;
    assert.ok(th >= 14.99 && th <= 40.01, `inclination ${th}`);
    assert.ok(total(V, 12) > 2, 'a ring of light');
  }
});

test('the feeding disk shows a strong Doppler asymmetry and the white-hot to orange gradient', () => {
  const V = viewAt(20, 'feeding', 0.9, 4);
  // the side coming toward us against the receding side, at the same radius on the picture
  let hi = 0, lo = Infinity; for (let k = 0; k < 24; k++) { const a = k * 0.2618, l = lum(V, 6, Math.cos(a), Math.sin(a)); hi = Math.max(hi, l); lo = Math.min(lo, l); }
  assert.ok(hi > 3 * lo, `${hi} against ${lo}`);
  const o = [0, 0, 0, 1]; let inner = null, outer = null;
  for (let b = 3; b < 24; b += 0.25) for (const [ux, uy] of [[1, 0], [-1, 0]]) { traceRay(V, b, ux, uy, o); const s = o[0] + o[1] + o[2]; if (s < 0.05) continue; const w = o[2] / (o[0] + 1e-9); if (b < 5 && !inner) inner = w; if (b > 12) outer = w; }
  assert.ok(inner != null && outer != null && inner > outer, `blue-to-red ratio: inner ${inner}, outer ${outer}`); // (the inner gas bluer, the outer redder)
});

test('the jets: narrow, bright at the base and fading out, knots running outward; their images follow the photon paths; off by the flag', () => {
  const a = jetAt(3, 4), b = jetAt(20, 4), c = jetAt(50, 4);
  assert.ok(a.fade > b.fade && b.fade > c.fade && c.fade >= 0, 'fading with distance');
  assert.ok(a.width < 0.5 && b.width < 1.5, 'collimated');
  assert.ok(jetAt(10, 4, true).fade > jetAt(10, 4, false).fade, 'the approaching one stronger');
  // knots move outward: the pattern at s one moment later is the pattern at a larger s
  const kn = (s, t) => jetAt(s, t).knot;
  const peak = (t) => { for (let s = 12.05; s < 40; s += 0.05) if (kn(s, t) > kn(s - 0.05, t) && kn(s, t) >= kn(s + 0.05, t)) return s; return NaN; }; // (the first knot out past 12 rs)
  const bs = peak(0), bs2 = peak(0.4);
  assert.ok(bs2 > bs, `the knot moved out: ${bs} to ${bs2}`);
  // far along a jet in the sky's plane the image is where flat space puts it; near the hole it is bent outward past the shadow
  const far = jetImages(40, Math.PI / 2)[0]; assert.ok(Math.abs(far - 40) / 40 < 0.1, `b ${far}`);
  const base = jetImages(2.5, Math.PI - 0.15);
  assert.ok(base[0] > B_CRIT * 0.99 || Number.isNaN(base[0]), 'never inside the shadow');
  assert.ok(JET_LEN > 30);
  // the flag: no jets for a hole that says so
  assert.equal(holeGas({ b: { cls: 'BH', companion: {} }, jets: false }, { sys: { id: 'q' } }).jets, false);
});

test('menu scenes 17 (Sgr A* as observed) and 18 (the feeding hole): the scenes, the quiet and the fed hole, no ship, no painted disk', () => {
  const ids = MENU_SCENES.map((s) => s.id);
  assert.equal(ids[16], 'sgratruegap'); assert.equal(MENU_SCENES[16].name, 'Sagittarius A* (as observed)');
  assert.equal(ids[17], 'feeding'); assert.equal(MENU_SCENES[17].name, 'A feeding black hole');
  const o = stageOf(16, data.space), f = stageOf(17, data.space), old = stageOf(15, data.space), v1 = stageSgrA(data.space); // (was stageOf(5): scene 6 is the pulsar now, the old painted stage is called by name)
  assert.deepEqual(o.models(0, o.camAt(0)), [], 'no ship');
  assert.equal(holeGas(o.scene.star, o.scene).style, 'observed'); assert.equal(holeGas(o.scene.star, o.scene).jets, false);
  assert.equal(holeGas(f.scene.star, f.scene).style, 'feeding'); assert.equal(holeGas(f.scene.star, f.scene).jets, true);
  assert.ok(!f.scene.star.disk && f.scene.star.menuPlanet && f.scene.star.menuCompanion); // (scene 18 has its planet back, and its companion star behind the hole)
  // the other two Sgr A* scenes are as they were
  assert.equal(holeGas(old.scene.star, old.scene).style, 'soft'); assert.ok(v1.scene.star.disk && old.models(0, old.camAt(0)).length === 1 && v1.models(0, v1.camAt(0)).length === 1);
});

test('the feeding scene\'s planet and flares stay inside the 320 by 180 picture, round the whole loop', () => {
  const P = FEEDING_SHOT.planet; // (the planet is back in scene 18: its own loop)
  for (let t = 0; t < 600; t += 0.5) { const q = planetAt(P, t); assert.ok(q.x - q.r >= 0 && q.x + q.r <= 320 && q.y - q.r >= 0 && q.y + q.r <= 180, `planet at ${t}: ${JSON.stringify(q)}`); }
  // the flares: each one's middle (the disk's frame to the picture: the view's basis), a gaussian's reach round it
  const st = stageOf(17, data.space), star = st.scene.star, G = holeGas(star, st.scene), L = FEEDING_SHOT.L, [cx, cy] = FEEDING_SHOT.at, rsPx = (L * 0.42) / B_CRIT;
  let seen = 0;
  for (let t = 0; t < 240; t += 0.5) {
    const cam = st.camAt(t), c = v3.norm(v3.sub(cam.p, star.c)), ex = v3.norm(v3.sub(cam.r, v3.mul(c, v3.dot(cam.r, c)))), ey = v3.cross(c, ex), V = makeView(G, c, ex, ey, t);
    for (let i = 0; i < V.nfl; i++) {
      const o = i * FL, R = V.FA[o + 2], Pa = R * V.FA[o], Pb = R * V.FA[o + 1], z = V.FA[o + 3];
      const x = cx + rsPx * (Pa * V.x1 + Pb * V.x2 + z * V.nx), y = cy - rsPx * (Pa * V.y1 + Pb * V.y2 + z * V.ny), reach = rsPx * 2.5 * Math.max(V.FA[o + 4], V.FA[o + 5], V.FA[o + 6]);
      seen++;
      assert.ok(x - reach >= -2 && x + reach <= 322 && y - reach >= -2 && y + reach <= 182, `flare ${i} at t ${t}: ${x.toFixed(0)}, ${y.toFixed(0)}, reach ${reach.toFixed(0)}`);
    }
  }
  assert.ok(seen > 200, `flares seen ${seen}`);
});
