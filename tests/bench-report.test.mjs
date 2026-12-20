// The in-game benchmark's report (src/bench/report.js): every documented key is in a built report, the file name carries the date and time,
// the summary text reads, the card's name is made short, and tools/bench-read.mjs prints and compares reports.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, summaryText, reportFileName, REPORT_KEYS, REPORT_FORMAT, REPORT_VERSION, isReport, keyValue, sceneRow, summaryOf } from '../src/bench/report.js';
import { BENCH_VERSION, BENCH_SEED } from '../src/bench/scenes.js';
import { cardName } from '../src/bench/screen.js';
import { passesOf } from '../src/bench/live.js';
import { readReport, formatReport, compareReports, compact, differences } from '../tools/bench-read.mjs';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const run = (id, base, extra = {}) => ({ id, name: id.toUpperCase(), seconds: 12, status: 'ok', frames: [base, base, base + 1, base + 20, base], cpu: [3, 3, 4, 4, 3], gpu: [base - 4, base - 3], firstFrameMs: 120.456, readbacks: 0, passes: { gpuModels: [1, 2], gpuOcean: [3] }, on: { gpuPath: true, frame: true }, ...extra });
const ENV = { runtime: 'electron', os: 'Windows', userAgent: 'UA', renderer: 'NVIDIA GeForce RTX 3070', vendor: 'NVIDIA', glVersion: 'WebGL 2.0', screen: { w: 2560, h: 1440, dpr: 1 }, canvas: { w: 1280, h: 720 }, renderScale: 2, fullscreen: true, hz: 144, gpuPath: 'gpu', gpuTimer: true };
const SET = { preset: 'HIGH', all: { renderScale: 2, clouds3d: 'high', renderer: 'gpu' } };
const make = (over = {}) => buildReport({ startedAt: new Date('2026-12-21T14:30:05Z'), durationS: 131.04, completed: true, scenes: [run('earth-orbit', 8), run('deep-space', 6)], env: ENV, settings: SET, build: { sha: 'abcdef1234567', manifest: 'e066143b517d', version: 'electron 33' }, ...over });

test('a built report has every key the format documents, and says what it is', () => {
  const rep = make();
  for (const k of Object.keys(REPORT_KEYS)) assert.notEqual(keyValue(rep, k), undefined, `key ${k}`);
  assert.equal(rep.format, REPORT_FORMAT); assert.equal(rep.version, REPORT_VERSION); assert.equal(rep.tour, BENCH_VERSION); assert.equal(rep.seed, BENCH_SEED);
  assert.ok(isReport(rep)); assert.ok(!isReport({})); assert.ok(!isReport(null));
  assert.equal(rep.startedAt, '2026-12-21T14:30:05.000Z'); assert.equal(rep.durationS, 131); assert.equal(rep.completed, true);
  assert.equal(rep.settings.preset, 'HIGH'); assert.equal(rep.settings.all.clouds3d, 'high');
  assert.equal(rep.env.hz, 144); assert.equal(rep.env.gpuTimer, true);
  assert.deepEqual(JSON.parse(JSON.stringify(rep)), rep, 'plain JSON: it round-trips');
});

test('a report from a machine that could say little still has every key (null or empty where unknown)', () => {
  const rep = buildReport({ scenes: [{ id: 'deep-space', name: 'X', seconds: 10, status: 'skipped', reason: 'no model', frames: [], cpu: [] }] });
  for (const k of Object.keys(REPORT_KEYS)) assert.notEqual(keyValue(rep, k), undefined, `key ${k}`);
  assert.equal(rep.scenes[0].gpu, null); assert.equal(rep.scenes[0].frame.n, 0); assert.equal(rep.build.sha, null); assert.equal(rep.summary.scenes, 0);
});

test('a scene\'s row: statistics of the gaps, the draw call and the card; the passes as means; the first frame kept out of them', () => {
  const r = sceneRow(run('earth-orbit', 8));
  assert.equal(r.frame.n, 5); assert.equal(r.frame.worst, 28); assert.equal(r.frame.over16, 1);
  assert.equal(r.cpu.mean, 3.4); assert.equal(r.gpu.n, 2); assert.equal(r.gpu.mean, 4.5);
  assert.deepEqual(r.passesMs, { gpuModels: 1.5, gpuOcean: 3 });
  assert.equal(r.firstFrameMs, 120.46);
  assert.equal(sceneRow(run('a', 8, { gpu: [] })).gpu, null, 'no timer: null, not zeros');
});

test('the tour summary weighs scenes by their frames and names the slowest by its 99th percentile', () => {
  const rep = make(), s = rep.summary;
  assert.equal(s.scenes, 2); assert.equal(s.frames, 10);
  const a = rep.scenes[0].frame, b = rep.scenes[1].frame;
  assert.equal(s.meanFrameMs, Math.round(((a.mean * a.n + b.mean * b.n) / 10) * 100) / 100);
  assert.equal(s.worstScene, 'earth-orbit'); assert.equal(s.over16, a.over16 + b.over16);
  assert.equal(summaryOf([]).worstScene, null);
});

test('the summary text: the card, the settings, a row a scene, the totals', () => {
  const t = summaryText(make());
  assert.match(t, /NVIDIA GeForce RTX 3070/); assert.match(t, /electron/); assert.match(t, /144Hz/); assert.match(t, /preset HIGH/); assert.match(t, /clouds high/); assert.match(t, /gpu timer yes/);
  assert.match(t, /build abcdef1 \(e066143b517d\)/);
  assert.match(t, /earth-orbit +\d/); assert.match(t, /deep-space +\d/); assert.match(t, /all: 10 frames/);
  assert.match(summaryText(make({ completed: false })), /CANCELLED/);
  assert.equal(make().summary.text, t, 'the same text is kept in the report');
});

test('the file name has the date and time, in local time, and sorts by when it was made', () => {
  const d = new Date(2026, 11, 21, 4, 5, 9);
  assert.equal(reportFileName(d), 'space-wanderer-benchmark-20261221-040509.json');
  assert.equal(reportFileName(d, 'txt'), 'space-wanderer-benchmark-20261221-040509.txt');
  assert.ok(reportFileName(new Date(2026, 0, 2, 3, 4, 5)) < reportFileName(new Date(2026, 0, 2, 3, 4, 6)));
  assert.match(reportFileName(), /^space-wanderer-benchmark-\d{8}-\d{6}\.json$/);
  assert.match(reportFileName(), /^[A-Za-z0-9._-]+$/, 'safe on every file system (and for the shell\'s file-name check)');
});

test('the card\'s name made short for the table', () => {
  assert.equal(cardName('ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'NVIDIA GeForce RTX 3070');
  assert.equal(cardName('ANGLE (AMD, AMD Radeon RX 6800 XT (0x000073BF) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'AMD Radeon RX 6800 XT');
  assert.equal(cardName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'), 'SOFTWARE RENDERER');
  assert.equal(cardName('Mesa Intel(R) UHD Graphics 630'), 'Mesa Intel(R) UHD Graphics 630');
  assert.equal(cardName(''), 'UNKNOWN CARD');
});

test('the renderer\'s pass times are picked from its stats: times in, counts out', () => {
  const p = passesOf({ gpuWorlds: 2.5, gpuModels: 0.9, gpuReadbacks: 0, gpuRingPasses: 4, gpuSea: { ok: true, ms: 1.2, quads: 40 }, gpuFrame: { readbacks: 0, layerMs: 0.7, passes: 12 }, other: 5, gpuHole: null });
  assert.deepEqual(p, { gpuWorlds: 2.5, gpuModels: 0.9, gpuSea: 1.2, 'frame.layerMs': 0.7 });
  assert.deepEqual(passesOf(null), {});
});

test('tools/bench-read.mjs prints a report and compares two (the faster change shows as a negative)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bench-'));
  const a = make(), b = make({ scenes: [run('earth-orbit', 16), run('deep-space', 6)], settings: { preset: 'ULTRA', all: { ...SET.all, clouds3d: 'low' } } });
  const fa = path.join(dir, 'a.json'), fb = path.join(dir, 'b.json'), bad = path.join(dir, 'bad.json');
  writeFileSync(fa, JSON.stringify(a)); writeFileSync(fb, JSON.stringify(b)); writeFileSync(bad, '{"x":1}');
  assert.equal(readReport(fa).tour, a.tour);
  assert.throws(() => readReport(bad), /not a Space Wanderer benchmark report/);
  const text = formatReport(readReport(fa));
  assert.match(text, /earth-orbit: ok/); assert.match(text, /card timer/); assert.match(text, /passes \(ms, processor side\): gpuOcean 3\.0, gpuModels 1\.5/);
  const cmp = compareReports(a, b).join('\n');
  assert.match(cmp, /setting clouds3d: "high" -> "low"/); assert.match(cmp, /earth-orbit +\d/); assert.match(cmp, /\+\d+%/); assert.match(cmp, /deep-space/);
  assert.deepEqual(differences(a, a), []);
  assert.match(differences(a, { ...a, tour: a.tour + 1 })[0], /different tours/);
  const c = compact(a);
  assert.equal(c.scenes['earth-orbit'].mean, a.scenes[0].frame.mean); assert.equal(c.scenes['deep-space'].gpuMean, a.scenes[1].gpu.mean);
});
