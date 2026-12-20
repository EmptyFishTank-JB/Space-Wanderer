// The in-game benchmark's tour (src/bench/scenes.js): the scenes the task names, in order, each 10 to 15 seconds, one fixed seed, paths that
// are functions of the clock alone (the same twice), and the things a slow card must not change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BENCH_SCENES, BENCH_SEED, BENCH_VERSION, WARMUP_S, sceneById, tourSeconds, pathU, ease, logLerp, lerp, orbitPhase, altitudeKm, pitchDeg, cityEye, cityTarget, courserAngle, mapCamera, deepYaw, sceneClock } from '../src/bench/scenes.js';
import { MW1_SEED } from '../src/space/world.js';
import { MENU_SCENES } from '../src/flight/menustages.js';

test('the tour: the heavy scenes, in the order asked for, each with its own id', () => {
  assert.deepEqual(BENCH_SCENES.map((s) => s.id), ['earth-orbit', 'handoff-300km', 'cloud-descent', 'city-night', 'drum-approach', 'drum-hangar', 'courser-close', 'galaxy-map', 'deep-space']);
  assert.equal(new Set(BENCH_SCENES.map((s) => s.id)).size, BENCH_SCENES.length);
  for (const s of BENCH_SCENES) { assert.ok(s.name && s.why && s.kind, s.id); assert.equal(sceneById(s.id), s); }
  assert.equal(sceneById('nope'), null);
  assert.equal(BENCH_SCENES.filter((s) => s.kind === 'map').length, 1);
});

test('each scene is measured for 10 to 15 seconds; the whole tour is a couple of minutes with its warm-ups', () => {
  for (const s of BENCH_SCENES) assert.ok(s.seconds >= 10 && s.seconds <= 15, `${s.id}: ${s.seconds} s`);
  assert.equal(tourSeconds(), BENCH_SCENES.reduce((a, s) => a + s.seconds, 0));
  assert.ok(tourSeconds() + BENCH_SCENES.length * WARMUP_S < 150, 'under two and a half minutes of drawing');
});

test('one fixed seed: the Milky Way\'s, the same as the game\'s; a version to compare reports by', () => {
  assert.equal(BENCH_SEED, MW1_SEED);
  assert.equal(typeof BENCH_VERSION, 'number');
  for (const s of BENCH_SCENES) { assert.ok(Number.isFinite(s.clock), `${s.id} has a fixed clock`); assert.equal('seed' in s, false, 'no per-scene random seeds: the world seed is one'); }
});

test('the menu scenes the drum scenes stage exist (a renamed scene would skip them silently)', () => {
  for (const s of BENCH_SCENES.filter((x) => x.menu)) assert.ok(MENU_SCENES.some((m) => m.id === s.menu), s.menu);
});

test('paths are pure functions of the time since measuring began: the same twice, and a slow frame rate never changes the path', () => {
  for (const s of BENCH_SCENES) {
    assert.equal(pathU(s, 0), 0); assert.equal(pathU(s, s.seconds), 1); assert.equal(pathU(s, s.seconds * 3), 1); assert.equal(pathU(s, -2), 0);
    assert.equal(sceneClock(s, 2.5), s.clock + 2.5);
  }
  const orbit = sceneById('earth-orbit'), a = [0, 0.3, 1].map((u) => orbitPhase(orbit, u)), b = [0, 0.3, 1].map((u) => orbitPhase(orbit, u));
  assert.deepEqual(a, b); assert.equal(a[0], 20); assert.equal(a[2], 110);
});

test('the descents fall: the handoff crosses 300 km, the cloud descent goes from 30 km to the ground, in equal ratios, never rising', () => {
  const h = sceneById('handoff-300km'), d = sceneById('cloud-descent');
  assert.ok(altitudeKm(h, 0) > 300 && altitudeKm(h, 1) < 300, 'it starts above the handoff and ends below it');
  assert.ok(Math.abs(altitudeKm(h, 0.5) - 300) < 1e-9, 'half way is the handoff itself');
  let last = Infinity;
  for (let i = 0; i <= 100; i++) { const a = altitudeKm(d, i / 100); assert.ok(a <= last + 1e-12, `falls at ${i}`); last = a; }
  assert.ok(Math.abs(altitudeKm(d, 0) - 30) < 1e-9 && Math.abs(altitudeKm(d, 1) - 0.06) < 1e-9);
  assert.ok(altitudeKm(d, 0.5) < 2 && altitudeKm(d, 0.5) > 0.5, 'half way through the clock it is in the cloud deck, a few km down');
  assert.equal(pitchDeg(d, 0), -30); assert.equal(pitchDeg(d, 1), -6);
});

test('the other paths: the city street, the Courser\'s circle, the map\'s zoom and turn, the deep-space turn', () => {
  const c = sceneById('city-night');
  assert.deepEqual(cityEye(c, 0), c.path.from); assert.deepEqual(cityEye(c, 1), c.path.to);
  assert.deepEqual(cityTarget(c, 0), c.path.from.map((x, i) => x + c.path.look[i]));
  const k = sceneById('courser-close');
  assert.equal(courserAngle(k, 0), 0); assert.ok(Math.abs(courserAngle(k, 1) - 2 * Math.PI) < 1e-9, 'a full circle');
  const m = sceneById('galaxy-map');
  assert.deepEqual(mapCamera(m, 0), { dist: 60, yaw: -1.2 }); assert.ok(Math.abs(mapCamera(m, 1).dist - 90) < 1e-9);
  const d = sceneById('deep-space');
  assert.equal(deepYaw(d, 0), 0); assert.ok(deepYaw(d, 1) > 0.6);
});

test('the easing and interpolation helpers', () => {
  assert.equal(ease(0), 0); assert.equal(ease(1), 1); assert.equal(ease(0.5), 0.5); assert.equal(ease(-3), 0); assert.equal(ease(9), 1);
  assert.equal(lerp(2, 4, 0.5), 3);
  assert.ok(Math.abs(logLerp(1, 100, 0.5) - 10) < 1e-9);
});

test('src/bench/ imports nothing from dev/ (a packaged build has no dev pages)', () => {
  for (const f of ['scenes', 'stats', 'report', 'runner', 'save', 'live', 'screen', 'gputimer']) assert.ok(!/from '\.\.\/dev\//.test(readFileSync(new URL(`../src/bench/${f}.js`, import.meta.url), 'utf8')), f);
});
