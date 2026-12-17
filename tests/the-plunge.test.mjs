// The Plunge tube tracks (assets/models/the-plunge, the-plunge-short): both load and sit over a site, the long one runs one lap and the short the usual, the tall pylons are
// wider at the foot than at the tube and stand clear of every other stretch of it, and the player's lap choice (left and right on the racing board, 1 to 10) is kept to its range,
// starts from the track's own count and ends the race after the laps chosen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { registerTubeFile, PYLON, footOf } from '../src/flight/tubetrack.js';
import { trackJsonOf } from '../src/tracks/model.js';
import { TRACK as LONG } from '../src/tracks/data/the-plunge.js';
import { TRACK as SHORT } from '../src/tracks/data/the-plunge-short.js';
import { newTubeRace } from '../src/flight/tuberace.js';
import { clampLaps, MAX_LAPS } from '../src/flight/race.js';
import { newHub, hubKey, lapsFor, EVENTS } from '../src/flight/racinghub.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0];
registerTubeFile('the-plunge', trackJsonOf(LONG), { laps: 1 }); // (as main.js does)
registerTubeFile('the-plunge-short', trackJsonOf(SHORT));
const spec = (file) => ({ kind: 'tube', seed: `x:${file}`, baseId: base.id, file });
const long = trackFromSpec(scene, spec('the-plunge')), short = trackFromSpec(scene, spec('the-plunge-short'));

test('both tracks load and are the lengths the notes give', () => {
  assert.ok(long && short);
  assert.ok(Math.abs(long.length - 27353) < 400, `long ${long.length}`);
  assert.ok(Math.abs(short.length - 13820) < 300, `short ${short.length}`);
  assert.ok(long.pylons.length > 100 && short.pylons.length > 50);
});

test('the long track runs one lap, the short one the usual two', () => {
  assert.equal(long.laps, 1);
  assert.equal(short.laps, 2);
});

test('tall pylons are wider at the foot than at the top; short ones are as before', () => {
  assert.equal(footOf(50), PYLON.w); assert.equal(footOf(400), 10);
  const legs = [...long.pylons, ...short.pylons].flatMap((p) => p.legs);
  const tall = legs.filter((g) => g.top - g.gz > 400), small = legs.filter((g) => g.top - g.gz < 100);
  assert.ok(tall.length > 0, 'tall columns exist');
  for (const g of tall) assert.ok(g.wf > PYLON.w * 2 && Math.abs(g.wf - (g.top - g.gz) / 40) < 1e-9);
  for (const g of small) assert.equal(g.wf, PYLON.w);
  assert.ok(Math.max(...long.pylons.flatMap((p) => p.legs).map((g) => g.top - g.gz)) > 1500);
});

test('no pylon column runs into the tube (the foot included)', () => {
  for (const tr of [long, short]) {
    const tube = tr.tube, ds = tube.L / (tube.N - 1 || 1);
    let checked = 0;
    for (const p of tr.pylons.filter((_, i) => i % 4 === 0)) for (const g of p.legs) {
      for (let z = g.gz; z < g.top - 4; z += 30) {
        const half = (g.wf || PYLON.w) / 2 + (g.top - z) * 0; // (the column's half width at the height, at most the foot's)
        for (let i = 0; i < tube.N; i += 3) {
          const s = i * (tube.L / tube.N);
          if (Math.abs(s - p.s) < 80) continue;
          const dx = tube.pos[i * 3] - g.x, dy = tube.pos[i * 3 + 1] - g.y, dz = tube.pos[i * 3 + 2] - z;
          if (dz > 40 || dz < -40) continue;
          assert.ok(Math.hypot(dx, dy, dz) > tube.rad[i] + half * 0.7, `a column at s=${p.s.toFixed(0)} meets the tube at s=${s.toFixed(0)}`);
        }
        checked++;
      }
    }
    assert.ok(checked > 100);
  }
});

test('the lap choice is kept to 1..10, starts from the track and moves with left and right', () => {
  assert.equal(MAX_LAPS, 10);
  assert.deepEqual([-3, 0, 1, 4.6, 10, 11, 99, NaN, 'x'].map(clampLaps), [1, 1, 1, 5, 10, 10, 10, 1, 1]);
  const ev = { id: 'e1', track: long, laps: long.laps }, ev2 = { id: 'e2', track: short, laps: short.laps };
  const ui = newHub(), m = { events: [ev, ev2], tracks: [], crafts: [], disciplines: [] };
  assert.equal(lapsFor(ui, ev), 1); assert.equal(lapsFor(ui, ev2), 2);
  hubKey(ui, 'ArrowRight', m); hubKey(ui, 'ArrowRight', m);
  assert.equal(ui.page, EVENTS); assert.equal(lapsFor(ui, ev), 3);
  for (let i = 0; i < 20; i++) hubKey(ui, 'ArrowRight', m);
  assert.equal(lapsFor(ui, ev), 10);
  for (let i = 0; i < 20; i++) hubKey(ui, 'ArrowLeft', m);
  assert.equal(lapsFor(ui, ev), 1);
  assert.equal(lapsFor(ui, ev2), 2, 'the other event keeps its own');
  hubKey(ui, 'e', m); assert.notEqual(ui.page, EVENTS, 'the shoulder keys still turn the page');
});

test('the race runs the laps chosen and ends after them', () => {
  const dflt = newTubeRace(long, { rivals: 2 }), five = newTubeRace(long, { rivals: 2, laps: 5 }), three = newTubeRace(short, { laps: 3 });
  assert.equal(dflt.laps, 1); assert.equal(five.laps, 5); assert.equal(three.laps, 3);
  assert.equal(five.total, long.gates.length * 5 + 1);
  assert.equal(three.total, short.gates.length * 3 + 1);
  assert.equal(five.racers.length, dflt.racers.length);
});
