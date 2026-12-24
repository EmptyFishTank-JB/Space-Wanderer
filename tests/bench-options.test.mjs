// The benchmark's way in (src/ui/pilot.js, src/ui/mainmenu.js, src/flight/panels.js): a RUN BENCHMARK row on the VIDEO screen and an item on the DEVELOPER page,
// the game held still while it runs, the pad's buttons (A, B, Start) handled, and the screen drawn in the game's UI style for every state of a run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { VIDEO_ROWS, GRAPHICS_ROWS, videoRows, drawGraphics } = await import('../src/flight/panels.js');
const { DEVELOPER, BENCH_ITEM, menuKey, newMenu, menuItems } = await import('../src/ui/mainmenu.js');
const { PAUSED_STATES, isSuspended } = await import('../src/flight/suspend.js');
const { drawBench, drawResults, drawRunning, drawLoading } = await import('../src/bench/screen.js');
const { buildReport } = await import('../src/bench/report.js');
const { createRunner } = await import('../src/bench/runner.js');

/** A drawing context that takes any call: what is drawn is the test's business only as far as it not throwing and staying on the picture. */
function ctx() {
  const calls = [], target = { calls, canvas: {}, fillStyle: '', globalAlpha: 1, createLinearGradient: () => ({ addColorStop() {} }) };
  return new Proxy(target, { get: (t, k) => (k in t ? t[k] : (...a) => { calls.push([k, ...a]); return t; }), set: (t, k, v) => { t[k] = v; return true; } });
}
const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

test('the VIDEO screen has a RUN BENCHMARK row, between the renderer\'s rows and the note row, and BACK stays last', () => {
  const i = VIDEO_ROWS.indexOf('bench');
  assert.ok(i > 0);
  assert.equal(VIDEO_ROWS[i - 1], 'renderer'); assert.equal(VIDEO_ROWS[i + 1], 'browser'); assert.equal(VIDEO_ROWS[VIDEO_ROWS.length - 1], 'back');
  assert.equal(VIDEO_ROWS.filter((x) => x === 'bench').length, 1);
  assert.ok(!GRAPHICS_ROWS.includes('bench'), 'the graphics settings\' own list is untouched');
  assert.ok(videoRows('visor').includes('bench'));
});

test('the row is drawn with its label in the list and a note of what it does; the list still fits the screen', () => {
  const rows = Object.fromEntries(VIDEO_ROWS.map((id) => [id, { label: id.toUpperCase(), value: 'X', note: 'N' }]));
  rows.bench = { label: 'RUN BENCHMARK', value: null, note: 'A FIXED 2 MINUTE TOUR' };
  const c = ctx(), boxes = drawGraphics(c, { sel: VIDEO_ROWS.indexOf('bench'), rows, ids: VIDEO_ROWS, title: 'VIDEO' });
  const b = boxes.find((x) => x.id === 'bench');
  assert.ok(b && b[3] > 0, 'in view when picked');
  assert.ok(b[1] >= 0 && b[1] + b[3] <= 180);
});

test('the DEVELOPER page has RUN BENCHMARK (the in-game one) beside the old BENCHMARK page, and choosing it returns its action', () => {
  assert.ok(DEVELOPER.some((x) => x.id === 'benchRun' && x.label === 'RUN BENCHMARK'));
  assert.ok(DEVELOPER.some((x) => x.id === 'benchmark'), 'the dev benchmark page is still there');
  assert.equal(DEVELOPER.at(-1).id, 'back'); assert.equal(new Set(DEVELOPER.map((x) => x.id)).size, DEVELOPER.length);
  const m = newMenu(); m.page = 'developer'; m.sel = menuItems(m).findIndex((x) => x.id === 'benchRun');
  assert.equal(menuKey(m, 'Enter'), 'benchRun');
  assert.ok(BENCH_ITEM.desc.length <= 48, 'its line fits the menu\'s shade');
});

test('the game is held still while the benchmark runs', () => {
  assert.ok(PAUSED_STATES.includes('bench')); assert.ok(isSuspended('bench'));
});

test('the pilot wires it: the row starts it, the item starts it, the frame, the keys and the pad\'s A, B and Start are the benchmark\'s while it runs', () => {
  const p = ['ui/pilot.js', 'ui/pilot/panel-keys.js'].map(src).join('\n'); // (the pilot.js split: the code this reads is in src/ui/pilot/panel-keys.js too)
  assert.match(p, /else if \(id === 'bench'\) benchStart\(\);/);
  assert.match(p, /else if \(a === 'benchRun'\) benchStart\(\);/);
  assert.match(p, /rows\.bench = \{ label: 'RUN BENCHMARK'/);
  assert.match(p, /if \(flying === 'bench'\) \{ benchFrame\(ctx, ui\); return; \}/);
  assert.match(p, /if \(flying === 'bench'\) return benchKey\(/);
  assert.match(p, /if \(pl\.flying === 'bench'\) \{[^}]*pad\.tap\(BTN\.A\)[\s\S]{0,200}pad\.tap\(BTN\.B\) \|\| pad\.tap\(BTN\.START\)/); // (the pilot.js split: padButtons, in src/ui/pilot/panel-keys.js, reaches flying through pl)
  assert.match(p, /import\('\.\.\/bench\/live\.js'\)/, 'loaded only when asked for');
  assert.ok(!/^import .*bench\//m.test(p), 'not imported at boot');
  assert.match(p, /\(side && \(id === 'back' \|\| id === 'bench'/, 'left and right do nothing on it');
});

function stateOf(phase, extra = {}) {
  return { phase, index: 2, count: 9, name: 'DESCENT THROUGH THE CLOUDS', why: '', progress: 0.4, ms: 16.7, fps: 60, report: null, saved: null, canFolder: false, error: null, ...extra };
}
const REPORT = buildReport({ completed: true, scenes: ['earth-orbit', 'handoff-300km', 'cloud-descent', 'city-night', 'drum-approach', 'drum-hangar', 'courser-close', 'galaxy-map', 'deep-space'].map((id, i) => ({ id, name: id, seconds: 12, frames: [10 + i, 12 + i, 40 + i * 10], cpu: [3, 3, 3], gpu: i % 2 ? [] : [5, 6], readbacks: 0 })), env: { renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)', screen: { w: 1920, h: 1080, dpr: 1 }, renderScale: 2 }, settings: { preset: 'HIGH', all: { clouds3d: 'high' } } });

test('every state of a run draws without throwing and stays on the 320 x 180 picture', () => {
  for (const s of [stateOf('building'), stateOf('warmup'), stateOf('measure'), stateOf('draining'), stateOf('measure', { fps: 0, ms: 0 }), stateOf('done', { report: REPORT, saved: { ok: true, where: 'file', path: 'C:\\x\\r.json', name: 'r.json' }, canFolder: true }), stateOf('done', { report: REPORT, saved: { ok: true, where: 'download', name: 'r.json' } }), stateOf('done', { report: REPORT, saved: { ok: false } }), stateOf('done', { report: REPORT }), stateOf('cancelled', { report: { ...REPORT, completed: false } })]) {
    const c = ctx();
    drawBench(c, s);
    assert.ok(c.calls.length > 0, s.phase);
    for (const [k, ...a] of c.calls) if (k === 'fillRect') assert.ok(a[0] >= -1 && a[1] >= -1 && a[0] + a[2] <= 321 && a[1] + a[3] <= 181, `${s.phase}: ${k} ${a}`);
  }
});

test('the results screen names a row for each scene and shows the card, the late frames, and where the file went', () => {
  const c = ctx(); drawResults(c, stateOf('done', { report: REPORT, saved: { ok: true, where: 'file', path: 'C:\\x\\r.json', name: 'r.json' }, canFolder: true }));
  assert.ok(c.calls.length > 100, 'a table is many glyphs');
  assert.ok(REPORT.scenes.length === 9);
  const src2 = readFileSync(new URL('../src/bench/screen.js', import.meta.url), 'utf8');
  for (const word of ['MEAN', 'P95', 'P99', 'WORST', 'LATE', 'GPU', 'OPEN THE FOLDER', 'B OR START']) assert.ok(src2.includes(word), word);
  assert.ok(typeof drawRunning === 'function' && typeof drawLoading === 'function');
});

test('the run\'s keys: B or Start cancels a run (A does not), and when it is over A opens the folder and B leaves', async () => {
  const { createLiveBench } = await import('../src/bench/live.js');
  let opened = 0;
  const platform = { name: 'electron', showFolder: async () => { opened++; return { ok: true }; }, saveFile: async () => ({ ok: true, where: 'file', path: 'p' }) };
  const b = createLiveBench({ renderer: {}, data: {}, platform, post: () => ({}) });
  b.start();
  assert.equal(b.runner.phase, 'building');
  assert.equal(b.key('Enter'), null, 'A does not end a run');
  assert.equal(b.runner.running, true);
  assert.equal(b.key('Escape'), 'leave'); assert.equal(b.runner.phase, 'cancelled');
  assert.equal(b.key('Enter'), null); assert.equal(opened, 1, 'over: A opens the folder');
  assert.equal(b.key('Escape'), 'leave');
  assert.equal(b.canShowFolder, true);
  const web = createLiveBench({ renderer: {}, data: {}, platform: { name: 'web', saveFile: async () => ({ ok: true }) }, post: () => ({}) });
  web.start(); web.cancel();
  assert.equal(web.canShowFolder, false); assert.equal(web.key('Enter'), 'leave', 'no folder to open: A leaves too');
});
