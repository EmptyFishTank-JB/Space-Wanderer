// The fence posts inside a giant's air (src/flight/air-ticks.js, hud.js airTicks): the spacing picked by the speed (and crossfaded, nothing popping), the distance
// run through the air in the giant's turning frame less the wind, the posts ahead and their labels, the height ladder's ticks and the decks' named lines, the setting,
// and that the drawing keeps to a few dozen fills and stays out of the way outside a giant's air.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AIR_STEPS, AIR_PACE, AIR_TICKS, airSpacing, paceFade, fmtRun, fmtStep, giantAir, airVelocity, airRun, RUN_RESET_S, postsAhead, deckLines, ladderAt, LADDER,
  airTicksMode, setAirTicks, stepAirTicks, lastAirTicks,
} from '../src/flight/air-ticks.js';
import { cloudBands, weatherOf, DECKS_V } from '../src/flight/atmosphere.js';
import { deckPressures } from '../src/flight/giant-scale.js';
import { airTicks } from '../src/flight/hud.js';

const GIANT = { id: 'g1', kind: 'planet', type: 'gas_giant', R: 70000, g: 24, seed: 7 };
const ICE = { id: 'g2', kind: 'planet', type: 'ice_giant', R: 25000, g: 11, seed: 7 };
const ROCK = { id: 'r1', kind: 'planet', type: 'rocky', R: 6000, g: 9.8, seed: 7 };
const scene = { byId: { g1: GIANT, g2: ICE, r1: ROCK } };
const ship = (o = {}) => ({ kind: 'ship', mode: 'normal', fr: { kind: 'spin', id: 'g1' }, p: [GIANT.R + 10, 0, 0], v: [0, 0.25, 0], f: [0, 1, 0], r: [0, 0, -1], u: [1, 0, 0], air: { wind: [0, 0, 0] }, ...o });

test('the spacing: 100 m, 1 km, 10 km by the speed, one alone at its pace, weights summing to 1, crossfaded with no jump', () => {
  const dom = (v) => airSpacing(v).reduce((a, b) => (b.w > a.w ? b : a));
  for (let i = 0; i < AIR_STEPS.length; i++) {
    const S = airSpacing(AIR_PACE * AIR_STEPS[i]);
    assert.equal(S.length, 1, `at ${AIR_PACE * AIR_STEPS[i]} km/s one spacing alone`);
    assert.equal(S[0].km, AIR_STEPS[i]);
  }
  assert.equal(dom(0.05).km, 0.1, 'a slow ship: every 100 m');
  assert.equal(dom(0.26).km, 0.1, "the ship's top speed in the air: every 100 m");
  assert.equal(dom(3).km, 1, 'a glide: every kilometer');
  assert.equal(dom(30).km, 10, 'faster: every 10 km');
  assert.equal(dom(1e5).km, 100, 'past the last, the widest');
  let prev = null, worst = 0;
  for (let e = -3; e <= 4; e += 0.002) {
    const v = 10 ** e, S = airSpacing(v), sum = S.reduce((a, s) => a + s.w, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `weights sum to 1 at ${v}`);
    const m = Object.fromEntries(AIR_STEPS.map((k) => [k, (S.find((s) => s.km === k) || { w: 0 }).w]));
    if (prev) for (const k of AIR_STEPS) worst = Math.max(worst, Math.abs(m[k] - prev[k]));
    prev = m;
    // the shown sets' posts pass at a pace you can follow (between the stills and the blur), across the ladder's speeds
    if (v >= AIR_PACE * AIR_STEPS[0] && v <= AIR_PACE * AIR_STEPS.at(-1)) for (const s of S) if (s.w > 0.05) { const pass = v / s.km; assert.ok(pass > 0.4 && pass < 12, `${s.km} km posts at ${v} km/s: ${pass}/s`); }
  }
  assert.ok(worst < 0.02, `no popping: the most a weight moves in a 0.2% step of speed is ${worst.toFixed(4)}`);
  assert.deepEqual(airSpacing(-2), airSpacing(2), 'backing up: the same spacing');
});

test('the pace fade, the labels', () => {
  assert.equal(paceFade(0), 0, 'sitting still: no posts');
  assert.equal(paceFade(1), 1);
  assert.equal(paceFade(12), 0, 'too fast to follow');
  assert.ok(paceFade(9) > 0 && paceFade(9) < 1);
  assert.equal(fmtRun(0.5), '500 M');
  assert.equal(fmtRun(5), '5 KM');
  assert.equal(fmtRun(10), '10 KM');
  assert.equal(fmtRun(1.5), '1.5 KM');
  assert.equal(fmtRun(1250), '1,250 KM');
  assert.equal(fmtRun(-0.5), '-500 M');
  assert.equal(fmtStep(0.1), '100 M');
  assert.equal(fmtStep(10), '10 KM');
});

test("the distance is through the air, in the giant's turning frame: the wind's drift and the spin fake nothing", () => {
  // flying at 250 m/s along the nose, still air: 10 s, 2.5 km
  let c = ship();
  airRun(c, 100, 'g1');
  for (let t = 100.1; t <= 110.0001; t += 0.1) airRun(c, t, 'g1');
  assert.ok(Math.abs(airRun(c, 110, 'g1').d - 2.5) < 1e-6, 'v t');
  // drifting with a 140 m/s wind and making no way through the air: the posts hold still
  c = ship({ v: [0, 0.14, 0.03], air: { wind: [0, 0.14, 0.03] } });
  airRun(c, 0, 'g1');
  for (let t = 0.1; t <= 20; t += 0.1) airRun(c, t, 'g1');
  assert.ok(Math.abs(airRun(c, 20, 'g1').d) < 1e-9, 'drifting with the wind: no run');
  // the same airspeed into a headwind: the run is the airspeed's, not the ground's
  c = ship({ v: [0, 0.25 - 0.1, 0], air: { wind: [0, -0.1, 0] } });
  assert.ok(Math.abs(airVelocity(c).along - 0.25) < 1e-12, 'into a headwind: the airspeed');
  // still in the turning frame (the giant's spin carries the ship round with its clouds) and still air: nothing
  c = ship({ v: [0, 0, 0] });
  airRun(c, 0, 'g1'); for (let t = 0.1; t <= 5; t += 0.1) airRun(c, t, 'g1');
  assert.equal(airRun(c, 5, 'g1').d, 0, 'held in the turning frame: no run');
  // sideways through the air: no way along the nose, so the posts don't stream
  assert.ok(Math.abs(airVelocity(ship({ v: [0, 0, 0.3] })).along) < 1e-12);
  // backing: the run goes down
  c = ship({ v: [0, -0.05, 0] });
  airRun(c, 0, 'g1'); airRun(c, 0.5, 'g1');
  assert.ok(airRun(c, 1, 'g1').d < 0);
  // the gravity drive in the air (no air step, c.air null): its speed along the nose
  assert.equal(airVelocity(ship({ mode: 'gravity', sc: 40, air: null })).along, 40);
  // a stall doesn't leap it (each step at most half a second), a long gap or another giant starts it again
  c = ship();
  airRun(c, 0, 'g1'); const a = airRun(c, 3, 'g1').d;
  assert.ok(Math.abs(a - 0.125) < 1e-9, `a 3 s stall counts half a second: ${a}`);
  assert.equal(airRun(c, 3 + RUN_RESET_S + 1, 'g1').d, 0, 'out of the air a while: from nothing');
  airRun(c, 10, 'g1'); airRun(c, 10.5, 'g1');
  assert.equal(airRun(c, 10.6, 'g2').d, 0, 'another giant: from nothing');
});

test('where: only inside a giant\'s air, in its turning frame', () => {
  const A = giantAir(scene, ship());
  assert.ok(A && A.body === GIANT && Math.abs(A.alt - 10) < 1e-9 && A.share === 1);
  assert.equal(giantAir(scene, ship({ p: [GIANT.R + 120, 0, 0] })), null, 'over the air');
  assert.ok(giantAir(scene, ship({ p: [GIANT.R + 60, 0, 0] })).share < 1, 'fading in under 80 km');
  assert.equal(giantAir(scene, ship({ fr: { kind: 'body', id: 'g1' } })), null, 'not in its turning frame');
  assert.equal(giantAir(scene, ship({ fr: { kind: 'spin', id: 'r1' }, p: [ROCK.R + 1, 0, 0] })), null, 'a rocky world');
});

test('the posts ahead: in order, every fifth a major one, its distance its number of spacings', () => {
  const P = postsAhead(12.3, 1, 8);
  assert.deepEqual(P.map((p) => p.m), [13, 14, 15, 16, 17, 18, 19, 20]);
  assert.ok(P.every((p) => p.z > 0 && p.z < 8));
  assert.deepEqual(P.filter((p) => p.major).map((p) => p.km), [15, 20]);
  assert.ok(Math.abs(P[0].z - 0.7) < 1e-9);
  const S = postsAhead(0.73, 0.1, 8);
  assert.deepEqual(S.filter((p) => p.major).map((p) => fmtRun(p.km)), ['1 KM', '1.5 KM']);
});

test("the height ladder: a tick every 2.5 km within reach, labeled every 5 km over the 1-bar level, the decks' tops and bases as named lines", () => {
  for (const body of [GIANT, ICE]) {
    const W = weatherOf(body), { decks } = deckPressures(cloudBands(W, body.g, DECKS_V), W, body.g), L = deckLines(body);
    assert.equal(L.length, decks.length * 2, 'a top and a base each');
    for (const d of decks) {
      assert.ok(L.some((l) => l.deck === d.name && l.edge === 'top' && l.km === d.top));
      assert.ok(L.some((l) => l.deck === d.name && l.edge === 'base' && l.km === d.base));
    }
    for (let i = 1; i < L.length; i++) assert.ok(L[i].km < L[i - 1].km, 'top down');
    assert.deepEqual(L.map((l) => l.name).slice(0, 2), ['AMMONIA TOP', 'AMMONIA BASE']);
    assert.ok(L.some((l) => l.name === 'NH4SH TOP') && L.some((l) => l.name === 'WATER BASE'));
  }
  const L = deckLines(GIANT), gapMid = (L[1].km + L[2].km) / 2; // (between the ammonia deck's base and the NH4SH deck's top: the empty layer)
  const at = ladderAt(GIANT, gapMid);
  assert.ok(at.ticks.every((k) => Math.abs(k.off) <= LADDER.reach && Math.abs(k.off - (k.km - gapMid)) < 1e-9));
  assert.equal(at.ticks.length, Math.floor((gapMid + LADDER.reach) / LADDER.tick) - Math.ceil((gapMid - LADDER.reach) / LADDER.tick) + 1);
  for (let i = 1; i < at.ticks.length; i++) assert.ok(Math.abs(at.ticks[i].km - at.ticks[i - 1].km - LADDER.tick) < 1e-9, 'evenly spaced');
  assert.ok(at.ticks.filter((k) => k.major).every((k) => Math.round(k.km) % 5 === 0 && k.label === `${Math.round(k.km)} KM`));
  assert.ok(at.ticks.filter((k) => !k.major).every((k) => k.label === null));
  assert.deepEqual(at.decks.map((d) => d.name), L.filter((l) => Math.abs(l.km - gapMid) <= LADDER.reach).map((l) => l.name));
  assert.ok(at.decks.every((d) => Math.abs(d.off - (d.km - gapMid)) < 1e-9));
  assert.ok(ladderAt(GIANT, 0).ticks.some((k) => k.label === '0 KM'), 'the 1-bar level');
  // climbing, the lines pass downward: a deck's offset falls as you rise
  const top = L[0], a = ladderAt(GIANT, top.km - 3).decks.find((d) => d.name === top.name), b = ladderAt(GIANT, top.km + 3).decks.find((d) => d.name === top.name);
  assert.ok(a.off > 0 && b.off < 0);
});

test('the setting: both, posts only, off, round', () => {
  const was = airTicksMode();
  setAirTicks('both');
  assert.deepEqual([stepAirTicks(), stepAirTicks(), stepAirTicks()], ['posts', 'off', 'both']);
  assert.equal(setAirTicks('nonsense'), 'both');
  assert.deepEqual(AIR_TICKS, ['both', 'posts', 'off']);
  setAirTicks(was);
});

test('drawn: inside the air a few dozen fills, nothing outside it or with the setting off', () => {
  const rec = () => { const g = { n: 0, fillStyle: '', fillRect() { g.n++; }, drawImage() { g.n++; } }; return g; };
  const was = airTicksMode();
  setAirTicks('both');
  const c = ship({ v: [0, 0.25, 0] }), cam = { p: [0, 0, 0], f: c.f, r: c.r, u: c.u };
  let g = rec();
  airTicks(g, scene, c, 1, cam, cam, cam.p);
  g = rec();
  assert.equal(airTicks(g, scene, c, 1.5, cam, cam, cam.p), true);
  assert.ok(g.n > 10 && g.n < 600, `fills: ${g.n}`);
  const L = lastAirTicks();
  assert.equal(L.sets[0].km, 0.1);
  assert.ok(L.decks.includes('AMMONIA TOP'), 'at 10 km over the 1-bar level the ammonia deck\'s top is in reach');
  setAirTicks('posts');
  g = rec(); airTicks(g, scene, c, 2, cam, cam, cam.p);
  assert.equal(lastAirTicks().decks, null, 'posts only: no ladder');
  setAirTicks('both');
  g = rec(); airTicks(g, scene, c, 2.2, cam, cam, cam.p, 90, false);
  assert.equal(lastAirTicks().decks, null, 'the Redline panel up: the ladder steps aside');
  setAirTicks('off');
  g = rec();
  assert.equal(airTicks(g, scene, c, 2.5, cam, cam, cam.p), false);
  assert.equal(g.n, 0);
  setAirTicks('both');
  g = rec();
  assert.equal(airTicks(g, scene, ship({ p: [GIANT.R + 300, 0, 0] }), 3, cam, cam, cam.p), false, 'over the air');
  assert.equal(airTicks(g, scene, ship({ mode: 'landed' }), 3, cam, cam, cam.p), false, 'on a pad');
  assert.equal(airTicks(g, scene, ship({ kind: 'suit' }), 3, cam, cam, cam.p), false, 'not the ship');
  assert.equal(g.n, 0);
  setAirTicks(was);
});
