// The golden run's step list and pure helpers (tools/golden-steps.mjs). The browser run itself is tools/golden-run.mjs (minutes on SwiftShader).
// renamed: supercruise → gravity drive (step id 'gravity-cruise')
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STEPS, STEP_IDS, GOLDEN_WORLD, stepById, planFor, frameStats, distanceM, offsetLatLon, turnError, steerKeys, landingKeys, reportTable, numbersOf } from '../tools/golden-steps.mjs';

test('the steps are the five parts of the slice, in order, with the survey slot skipped with a note', () => {
  assert.deepEqual(STEP_IDS, ['gravity-cruise', 'drop', 'descend', 'land', 'module', 'deploy', 'survey', 'mark', 'drive-out', 'drive-back', 'stow', 'liftoff']);
  assert.equal(new Set(STEP_IDS).size, STEP_IDS.length);
  const survey = stepById('survey');
  assert.ok(survey.skip && /survey module/i.test(survey.skip), 'the survey slot says why it is skipped');
  for (const s of STEPS) { assert.ok(s.title && s.title.length > 5); if (!s.skip) assert.ok(s.asserts.length >= 1, `${s.id} states what it asserts`); }
  assert.equal(stepById('nope'), null);
});

test('every step is after one earlier in the list (a chain), and the world exists in the game\'s real data', () => {
  STEPS.forEach((s, i) => { if (i === 0) assert.equal(s.after, null); else assert.ok(STEP_IDS.indexOf(s.after) >= 0 && STEP_IDS.indexOf(s.after) < i, `${s.id} after ${s.after}`); });
  assert.equal(GOLDEN_WORLD.system, 'real:sol');
  assert.equal(GOLDEN_WORLD.body, 'earth');
  const real = fs.readFileSync(new URL('../src/bench/scenes.js', import.meta.url), 'utf8');
  assert.ok(real.includes("system: 'real:sol', body: 'earth'"), 'the benchmark uses the same world');
});

test('planFor: the whole run, or the steps before one and itself, skipping the slot', () => {
  assert.deepEqual(planFor(null), STEP_IDS.filter((x) => x !== 'survey'));
  assert.deepEqual(planFor('land'), ['gravity-cruise', 'drop', 'descend', 'land']);
  assert.deepEqual(planFor('mark'), ['gravity-cruise', 'drop', 'descend', 'land', 'module', 'deploy', 'mark']);
  assert.deepEqual(planFor('nope'), []);
  assert.deepEqual(planFor('survey'), ['gravity-cruise', 'drop', 'descend', 'land', 'module', 'deploy']);
});

test('frameStats: median, p95, worst and the slow-frame counts', () => {
  const ms = Array.from({ length: 100 }, (_, i) => (i < 90 ? 16 : i < 98 ? 20 : 40));
  const s = frameStats(ms);
  assert.equal(s.n, 100); assert.equal(s.median, 16); assert.equal(s.worst, 40); assert.equal(s.over16, 10); assert.equal(s.over33, 2); assert.equal(s.p95, 20);
  assert.deepEqual(frameStats([]), { n: 0, mean: 0, median: 0, p95: 0, worst: 0, over16: 0, over33: 0, fps: 0 });
  assert.equal(frameStats([10, 30]).median, 20);
  assert.equal(frameStats([NaN, 16, -1]).n, 1);
});

test('geometry: great-circle distance and the offset along a bearing agree', () => {
  const R = 6371, a = { lat: 22.9, lon: 88.5 };
  assert.ok(Math.abs(distanceM(R, a, a)) < 1e-6);
  for (const br of [0, 45, 90, 180, 270]) { const b = offsetLatLon(R, a, br, 500); assert.ok(Math.abs(distanceM(R, a, b) - 500) < 0.5, `bearing ${br}`); }
  const e = offsetLatLon(R, a, 90, 1000); assert.ok(e.lon > a.lon && Math.abs(e.lat - a.lat) < 0.001);
  const n = offsetLatLon(R, a, 0, 1000); assert.ok(n.lat > a.lat);
  assert.ok(Math.abs(distanceM(R, { lat: 0, lon: 0 }, { lat: 0, lon: 90 }) - (Math.PI / 2) * R * 1000) < 1);
});

test('the scripted pilot: steering is a dead band either side, the landing keys hold down but ease off a fast touchdown', () => {
  assert.deepEqual(steerKeys(0.01), []); assert.deepEqual(steerKeys(0.5), ['d']); assert.deepEqual(steerKeys(-0.5), ['a']);
  assert.ok(Math.abs(turnError([1, 0], [1, 0])) < 1e-9);
  assert.ok(turnError([0, 1], [1, 0]) > 0, 'a mark to the right wants a turn to the right');
  assert.ok(turnError([0, -1], [1, 0]) < 0);
  assert.deepEqual(landingKeys(500, -30), ['c'], 'high up it just descends');
  assert.deepEqual(landingKeys(30, -9), [], 'too fast near the ground: off the thruster');
  assert.deepEqual(landingKeys(30, -3), ['c']);
});

test('the report: a row per step with its status and numbers; numbers.json carries the same', () => {
  const results = [
    { id: 'drop', title: 'Drop', status: 'pass', wallS: 12.34, frames: frameStats([16, 17, 40]), checks: [{ name: 'x', ok: true }], shot: 'gpu/02-drop.png' },
    { id: 'survey', title: 'Survey', status: 'skipped', note: 'later', wallS: 0, frames: null, checks: [] },
  ];
  const t = reportTable(results);
  assert.match(t, /\| drop \| PASS \| 3 \| 17 \|/);
  assert.match(t, /\| survey \| SKIPPED \| 0 \| - \|/);
  const doc = numbersOf({ renderer: 'gpu' }, results);
  assert.equal(doc.renderer, 'gpu'); assert.equal(doc.steps.length, 2); assert.equal(doc.steps[1].note, 'later'); assert.equal(doc.steps[0].shot, 'gpu/02-drop.png');
});

test('the runner script parses and its step bodies cover every step but the slot', () => {
  const src = fs.readFileSync(new URL('../tools/golden-run.mjs', import.meta.url), 'utf8');
  for (const id of STEP_IDS.filter((x) => x !== 'survey')) assert.ok(src.includes(id.includes('-') ? `async '${id}'(` : `async ${id}(`), `a body for ${id}`);
  assert.ok(/STEP_BODIES\.survey/.test(src), 'the survey slot is named where the body will go');
});

test('reportMarkdown: a section per renderer, with the failing checks listed', async () => {
  const { reportMarkdown } = await import('../tools/golden-steps.mjs');
  const doc = { renderer: 'gpu', world: 'Earth', viewport: '640x360', when: '2026-12-21', machine: 'x', steps: [{ id: 'land', title: 'Land', status: 'fail', wallS: 3, frames: frameStats([20, 30]), checks: [{ name: 'mode is landed', ok: false, value: 'normal', expect: 'landed' }] }] };
  const md = reportMarkdown([doc, { ...doc, renderer: 'software' }]);
  assert.match(md, /The card path/); assert.match(md, /The software path/); assert.match(md, /\*\*land\*\*: mode is landed: normal \(wanted landed\)/);
});

test('detourSide alternates, starting to the right', async () => {
  const { detourSide } = await import('../tools/golden-steps.mjs');
  assert.deepEqual([1, 2, 3, 4].map(detourSide), ['right', 'left', 'right', 'left']);
});
