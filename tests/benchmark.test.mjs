// The benchmark page's pure parts (dev/benchmark.html): its case list and the report's formatter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { CASES, SCALES, rowsFor, caseById } from '../dev/benchmark-cases.js';
import { summarize, median, percentile, breakdown, speedup, buildReport, compactReport, rowLine, MAX_CHARS } from '../dev/benchmark-report.js';
import { DEV_PAGES } from '../src/ui/mainmenu.js';

test('the case list: flight, map and menu cases, each at 1x and 2x, the processor-only baselines marked', () => {
  assert.deepEqual(SCALES, [1, 2]);
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  for (const c of CASES) { assert.ok(c.name && c.short.length <= 18, c.id); assert.ok(['flight', 'map', 'menu'].includes(c.kind), c.id); }
  assert.deepEqual(CASES.filter((c) => c.cpuOnly).map((c) => c.id), []); // (the gas giant and the ringed world are on the card too now: gpu-giant.js, gpu-rings.js)
  assert.deepEqual(CASES.filter((c) => c.kind === 'menu').map((c) => c.scene), [17, 18, 2]);
  assert.equal(CASES.filter((c) => c.kind === 'map').length, 3); // (the three map views; their map-*-haze copies went with the bubble view, 2026-12-29: every map draws the haze)
  for (const id of ['rocky-third', 'feed-close', 'feed-medium', 'sgra']) assert.ok(caseById(id), id);
  const rows = rowsFor();
  assert.equal(rows.length, CASES.length * SCALES.length);
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
  assert.deepEqual(rowsFor(['sgra']).map((r) => r.key), ['sgra@1x', 'sgra@2x']);
  assert.deepEqual(rowsFor(['sgra'], [2]).map((r) => r.key), ['sgra@2x']);
});

test('the page is on the developer menu as BENCHMARK', () => {
  const p = DEV_PAGES.find((d) => d.id === 'benchmark');
  assert.ok(p && p.label === 'BENCHMARK' && p.desc === 'TIME THE CPU AND GPU ON THIS MACHINE');
  assert.ok(p.url.startsWith('dev/') && !p.url.startsWith('/'), 'a relative path (the game is hosted in a subfolder)');
  assert.ok(existsSync(new URL(`../${p.url}`, import.meta.url)));
});

test('statistics: median, p95, max, the breakdown, the speedup', () => {
  assert.equal(median([3, 1, 2]), 2); assert.equal(median([4, 1, 3, 2]), 2.5); assert.equal(median([]), null); assert.equal(median([null, 5, NaN]), 5);
  const ms = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.deepEqual(summarize(ms), { frames: 100, median: 50.5, p95: 96, max: 100 });
  assert.deepEqual(summarize([]), { frames: 0, median: null, p95: null, max: null });
  assert.equal(percentile([5], 0.95), 5);
  assert.deepEqual(breakdown({ gas: [1, 3, null], gpuHole: [null, null], bubbles: [2] }), { gas: 2, bubbles: 2 });
  assert.equal(speedup({ median: 12 }, { median: 3 }), 4); assert.equal(speedup({ median: 12 }, null), null); assert.equal(speedup({ median: 0 }, { median: 3 }), null);
});

const INFO = {
  date: '2026-12-13T10:00Z', version: 'abc1234 (latest main, 2026-12-13)', userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${'AppleWebKit/537.36 '.repeat(6)}Chrome/131.0.0.0 Safari/537.36`,
  renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti (0x00002486) Direct3D11 vs_5_0 ps_5_0, D3D11)', vendor: 'Google Inc. (NVIDIA)', maxTextureSize: 16384, floatColorBuffers: true, timerQuery: true,
  devicePixelRatio: 1.25, screen: '2560x1440', hardwareConcurrency: 16, decision: { path: 'gpu', reason: 'setting', softwareGpu: false }, softwareCard: false,
};
const side = (m, x) => ({ frames: 180, median: m, p95: m * 1.4, max: m * 2, breakdown: x || {} });
/** A full run's rows with every breakdown and a long error, the worst a report gets. */
function fullRows() {
  return rowsFor().map((r, i) => {
    const c = caseById(r.id), cpu = side(10 + i * 3.3333, { gas: 7.123, gpuWorlds: null, bubbles: 4.5, geometry: 3.3 });
    if (c.cpuOnly || c.id === 'ringed') return { ...r, cpu, gpu: null, // (none is processor-only now: the ringed case stands in for one, so the report's cpu-only line stays tried)
      gpuNote: 'cpu only today', speedup: null };
    const gpu = { ...side(2 + i * 0.7777, { gpuWorlds: 1.234, gpuHole: 3.4567, gpuTimer: 1.1 }), method: i % 2 ? 'timer' : 'readpixels', cardPct: i % 3 ? 100 : 44 };
    return { ...r, cpu, gpu, speedup: speedup(cpu, gpu), error: i === 5 ? 'x'.repeat(300) : null };
  });
}
test('the compact report: the machine header, one line a row with cpu and gpu median/p95, the speedup and the method, under 4,000 characters', () => {
  const rows = fullRows(), report = buildReport({ info: INFO, options: { force: false, warmMs: 1000, measureMs: 3000 }, rows, startedAt: 'now', seconds: 200 });
  const text = compactReport(report), lines = text.split('\n');
  assert.ok(text.length <= MAX_CHARS && MAX_CHARS <= 4000, `${text.length} characters`);
  for (const must of ['RTX 3060 Ti', 'Google Inc. (NVIDIA)', 'maxTex 16384', 'floatCB yes', 'dpr 1.25', 'screen 2560x1440', 'cores 16', 'path gpu (setting)', 'software-card no', 'abc1234', 'Chrome/131']) assert.ok(text.includes(must), must);
  const body = lines.filter((l) => / \dx \| /.test(l) || / \dx ERROR/.test(l));
  assert.equal(body.length, rows.length, 'a line a row');
  for (const l of body) assert.ok(/ \| cpu [\d.]+\/[\d.]+ \| gpu /.test(l) && l.includes(' | x'), l);
  const sgra = body.find((l) => l.startsWith('Sgr A* observed    1x'));
  assert.match(sgra, /cpu [\d.]+\/[\d.]+ \| gpu [\d.]+\/[\d.]+ [TR]( card\d+%)? \| x[\d.]+/);
  assert.ok(body.some((l) => /gpu [\d.]+\/[\d.]+ T/.test(l)) && body.some((l) => /gpu [\d.]+\/[\d.]+ R/.test(l)), 'the timing method is labeled');
  assert.ok(body.some((l) => l.includes('card44%')), 'a run the card drew only part of says so');
  assert.ok(text.includes('(cpu only today)'));
  assert.ok(text.includes('ERR xxx'), 'the error is in its row');
});
test('the compact report holds its size when the lines would not fit: breakdowns go, then the user agent is cut', () => {
  // (a long error on every third row: with the stage 4a and 3a cases both in the suite, an error on every row would not fit the 4,000 even at its tightest)
  const rows = fullRows().map((r, i) => ({ ...r, error: i % 3 ? null : 'y'.repeat(300) })), report = buildReport({ info: { ...INFO, userAgent: 'U'.repeat(2000), renderer: 'R'.repeat(900) }, options: {}, rows });
  const text = compactReport(report);
  assert.ok(text.length <= 4000, `${text.length}`);
  assert.equal(text.split('\n').filter((l) => / \dx \| /.test(l)).length, rows.length);
  assert.ok(compactReport(report, 300).length <= 300, 'and a smaller limit is kept');
});
test('rows: a software card skipped, a failed case, a case that failed on both sides', () => {
  const skip = rowLine({ id: 'sgra', scale: 1, cpu: side(9), gpu: null, gpuNote: 'software card', speedup: null });
  assert.match(skip, /gpu \(software card\) \| x-/);
  assert.match(rowLine({ id: 'sgra', scale: 2, cpu: null, gpu: null, error: 'build: boom' }), /^Sgr A\* observed +2x ERROR build: boom$/);
  const both = rowLine({ id: 'sgra', scale: 2, cpu: side(9), gpu: null, error: 'gpu: lost' });
  assert.match(both, /ERR gpu: lost/);
  assert.match(rowLine({ id: 'not-a-case', scale: 1, cpu: side(1), gpu: null }), /^not-a-case/);
});
