// The loading screen (src/ui/loading.js), its list (src/render/warm-list.js) and the source capture (src/render/gpu/shader-capture.js): the progress accounting, that it
// ends only when everything listed is ready, the processor's (SOFTWARE) path, the skip, the item stepper, and that every pass that builds a program is warmed somewhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LoadingPlan, LoadingScreen, drawLoading, loadingWanted, wasWarmed, recordKeyOf, RECORD_KEY, MIN_MS, HOLD_MS } from '../src/ui/loading.js';
import { WARM_LIST, warmItem } from '../src/render/warm-list.js';
import { captureSources, stubGl } from '../src/render/gpu/shader-capture.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
const GPU = { path: 'gpu', reason: 'chosen', softwareGpu: false, gpu: 'TEST CARD' }, PREP = { path: 'software', reason: 'preparing', softwareGpu: false, gpu: 'TEST CARD' }, SOFT = { path: 'software', reason: 'setting', softwareGpu: false, gpu: '' };
/** Items that finish after `steps` yields each. */
const items = (n, steps = 1) => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, name: `ITEM ${i}`, kind: 'shaders', wanted: (e) => e.renderer.path === 'gpu', steps }));
const stepper = (it) => (function* () { for (let k = 0; k < it.steps; k++) yield; return 'done'; })();

test('the plan: the fraction is the units finished, and it is finished only when the warm-up has ended and every item has a result', () => {
  const P = new LoadingPlan();
  P.setWarm({ state: 'running', done: 3, total: 10 }); P.expect(5);
  assert.equal(P.units, 15); assert.equal(P.unitsDone, 3); assert.ok(Math.abs(P.fraction - 0.2) < 1e-9); assert.equal(P.finished, false);
  P.setWarm({ state: 'ready', done: 9, total: 10 }); // (a warm-up that ended counts every warmer: whichever way it ended)
  assert.equal(P.unitsDone, 10); assert.equal(P.finished, false, 'the items are not known yet');
  P.setItems(['a', 'b']);
  assert.equal(P.units, 12); assert.equal(P.finished, false); assert.ok(P.fraction < 1);
  P.finish('a', 'done'); assert.equal(P.finished, false); assert.equal(P.unitsDone, 11);
  P.finish('b', 'failed'); assert.equal(P.finished, true); assert.equal(P.fraction, 1);
  P.finish('nope', 'done'); assert.equal(P.units, 12, 'an unknown id changes nothing');
});
test('the plan never says 100% before the end, even with every unit but the last done', () => {
  const P = new LoadingPlan();
  P.setWarm({ state: 'ready', done: 1000, total: 1000 }); P.setItems(['x']);
  assert.ok(P.fraction < 1);
});

test('the screen ends only when the warm-up and every item are ready, after its shortest time and the hold', () => {
  let warm = { state: 'running', done: 0, total: 4, label: 'sky' }, now = 0;
  const L = new LoadingScreen({ warmState: () => warm, list: items(3, 2), warmItem: stepper, store: memStore(), cardKey: (r) => recordKeyOf(r.gpu, 'b1') });
  L.tick(now, null); // (the first frame: the screen alone)
  assert.ok(L.shown);
  for (let i = 0; i < 4; i++) { now += 16; warm = { ...warm, done: i }; L.tick(now, PREP); assert.ok(L.shown); assert.equal(L.finished, false); }
  assert.ok(L.view().label.includes('SKY'));
  warm = { state: 'ready', done: 4, total: 4, label: '' };
  let frames = 0;
  while (!L.finished && frames < 100) { now += 16; L.tick(now, GPU); frames++; assert.ok(L.shown, 'up while items remain'); }
  assert.ok(L.finished); assert.equal(frames, 9, 'three items of two yields each: three frames apiece (no clock: an item a frame)');
  assert.equal(L.report().items.length, 3); assert.ok(L.report().items.every((x) => x.result === 'done'));
  // done, but up for its shortest time and the hold at 100%
  while (L.shown && now < 5000) { now += 16; L.tick(now, GPU); }
  assert.ok(now >= MIN_MS.card && now - L.doneAt >= HOLD_MS, `went at ${now} ms`);
  assert.equal(L.plan.fraction, 1);
});

test('items the game won\'t use here are not counted; a warm-up that fails leaves no items (the processor draws)', () => {
  const list = [...items(2), { id: 'never', name: 'NEVER', kind: 'shaders', wanted: () => false }];
  const L = new LoadingScreen({ warmState: () => ({ state: 'ready', done: 2, total: 2 }), list, warmItem: stepper, store: memStore(), cardKey: () => 'k' });
  L.tick(0, null); L.tick(16, GPU);
  assert.equal(L.plan.items.size, 2);
  const F = new LoadingScreen({ warmState: () => ({ state: 'failed', done: 1, total: 2 }), list, warmItem: stepper, store: memStore(), cardKey: () => 'k' });
  F.tick(0, null); F.tick(16, { path: 'software', reason: 'shader', softwareGpu: false, gpu: 'TEST CARD' });
  assert.equal(F.plan.items.size, 0); assert.ok(F.finished);
});

test('the SOFTWARE renderer: nothing to warm, up for a beat, never recorded, never offered a skip', () => {
  const store = memStore(), list = items(3);
  const L = new LoadingScreen({ warmState: () => ({ state: 'idle', done: 0, total: 22 }), list, warmItem: stepper, store, cardKey: () => 'k' });
  let now = 0; L.tick(now, null);
  while (L.shown && now < 3000) { now += 16; L.tick(now, SOFT); }
  assert.equal(L.software, true); assert.equal(L.plan.units, 0); assert.ok(L.finished);
  assert.ok(now >= MIN_MS.software && now < MIN_MS.software + HOLD_MS + 50, `up ${now} ms`);
  assert.equal(store.getItem(RECORD_KEY), null); assert.equal(L.canSkip, false);
  assert.ok(L.view().software);
});

test('the skip: only once a warm-up ran to its end before on this card and build; the rest goes on after it', () => {
  const store = memStore(), key = (r) => recordKeyOf(r.gpu, 'b1');
  const run = () => new LoadingScreen({ warmState: () => ({ state: 'ready', done: 1, total: 1 }), list: items(2, 3), warmItem: stepper, store, cardKey: key });
  const A = run(); A.tick(0, null); A.tick(16, GPU);
  assert.equal(A.canSkip, false); assert.equal(A.skip(16), false); assert.ok(A.shown);
  let now = 16; while (A.shown && now < 5000) { now += 16; A.tick(now, GPU); }
  assert.ok(wasWarmed(store, 'TEST CARD|b1'));
  assert.equal(wasWarmed(store, 'OTHER CARD|b1'), false); assert.equal(wasWarmed(store, 'TEST CARD|b2'), false);
  const B = run(); B.tick(0, null); B.tick(16, GPU);
  assert.equal(B.canSkip, true); assert.ok(B.view().canSkip);
  assert.equal(B.skip(20), true); assert.equal(B.shown, false); assert.equal(B.finished, false, 'skipped, not finished');
  // (behind the game: the app goes on ticking it until everything is ready)
  for (let i = 0; i < 20 && !B.finished; i++) B.tick(40 + i * 16, GPU, 2);
  assert.ok(B.finished); assert.equal(B.report().skipped, true);
});

test('the item stepper: not wanted, no card, a failed make, and a parallel build polled until ready', () => {
  const env = { renderer: GPU, search: '' };
  const runTo = (g) => { let s, n = 0; do { s = g.next(); n++; } while (!s.done && n < 100); return { value: s.value, n }; };
  assert.equal(runTo(warmItem({ wanted: () => false }, env)).value, 'skipped');
  assert.equal(runTo(warmItem({ wanted: () => true, run: () => true }, env, { deviceOf: () => null })).value, 'none');
  assert.equal(runTo(warmItem({ wanted: () => true, run: () => false }, env, { deviceOf: () => ({ gl: {} }), parallel: () => false })).value, 'failed');
  assert.equal(runTo(warmItem({ wanted: () => true, run: () => { throw new Error('no'); } }, env, { deviceOf: () => ({ gl: {} }), parallel: () => false })).value, 'failed');
  // a card that builds on its own threads: the captured programs kicked, polled (two frames), then the pass made; the kicked ones deleted
  let polls = 0, made = 0; const deleted = [];
  const gl = { VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, createProgram: () => ({}), createShader: () => ({}), shaderSource() {}, compileShader() {}, attachShader() {}, linkProgram() {},
    getExtension: (n) => (n === 'KHR_parallel_shader_compile' ? {} : null), getProgramParameter: () => ++polls > 2, deleteProgram: (p) => deleted.push(p), deleteShader: (s) => deleted.push(s) };
  const item = { wanted: () => true, ready: () => true, make: () => {}, run: () => { made++; return true; } };
  const r = runTo(warmItem(item, env, { deviceOf: () => ({ gl }), capture: () => [['vs', 'fs']] }));
  assert.equal(r.value, 'done'); assert.equal(made, 1); assert.ok(r.n >= 3, 'it gave frames back while the build was polled'); assert.equal(deleted.length, 3, 'the program and its two shaders');
  // one that waits for files first
  let files = 0; const w = warmItem({ wanted: () => true, ready: () => ++files > 3, run: () => true }, env, { deviceOf: () => ({ gl: {} }), parallel: () => false });
  assert.equal(runTo(w).value, 'done'); assert.equal(files, 4);
});

test('the capture: the programs a maker builds, as it builds them, without a card; a maker that throws gives what it built first', () => {
  const make = (d) => {
    const gl = d.gl, prog = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('x'); gl.attachShader(p, sh); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('y'); return p; };
    prog(`#define Z ${d.zMode}\nVS1`, 'FS1');
    gl.uniform1f(gl.getUniformLocation({}, 'u'), 1); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(4), gl.STATIC_DRAW); gl.drawArrays(gl.TRIANGLES, 0, 3);
    prog('VS2', 'FS2'); prog('VS2', 'FS2');
    if (d.generation === 7) throw new Error('never: the stand-in has its own generation');
    throw new Error('a check the stand-in cannot pass');
  };
  const out = captureSources({ gl: null, zMode: 'float', generation: 7 }, make);
  assert.deepEqual(out, [['#define Z float\nVS1', 'FS1'], ['VS2', 'FS2']]);
  const { gl } = stubGl(null);
  assert.equal(gl.isContextLost(), false); assert.equal(typeof gl.readPixels, 'function'); assert.equal(gl.readPixels(), undefined);
});

test('every pass that builds a program is warmed before play: by the card\'s warm-up (onWarm), by the loading screen\'s list, or named here with why not', () => {
  const files = [];
  for (const dir of ['src/render/gpu', 'src/flight', 'src/walk']) for (const f of fs.readdirSync(path.join(ROOT, dir))) if (f.endsWith('.js')) files.push(`${dir}/${f}`);
  const builds = files.filter((f) => { const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); return /\bcreateProgram\(|\bkickProgram\(/.test(t) || /import \{[^}]*\bbuild\b[^}]*\} from '[./]*(render\/gpu\/)?compose-gl\.js'/.test(t); }); // (and those that build through compose-gl.js build)
  const warmed = new Set(files.filter((f) => /^onWarm\(/m.test(fs.readFileSync(path.join(ROOT, f), 'utf8'))));
  const list = fs.readFileSync(path.join(ROOT, 'src/render/warm-list.js'), 'utf8'), listed = new Set([...list.matchAll(/from '\.\/gpu\/([\w-]+\.js)'|from '\.\.\/flight\/([\w-]+\.js)'/g)].map((m) => (m[1] ? `src/render/gpu/${m[1]}` : `src/flight/${m[2]}`)));
  const BY_OTHERS = {
    'src/render/gpu/shader-build.js': 'the helper that kicks programs',
    'src/render/gpu/frame-hdr.js': 'its copier is built by the shared frame, which every card warmer makes',
    'src/flight/gpu-terrain-materials.js': 'the unified terrain\'s (its item steps the bake)',
  };
  const missing = builds.filter((f) => !warmed.has(f) && !listed.has(f) && !BY_OTHERS[f]);
  assert.deepEqual(missing, [], 'a pass that builds programs on first use: add it to src/render/warm-list.js (or onWarm)');
  assert.ok(WARM_LIST.every((it) => it.id && it.name === it.name.toUpperCase() && (it.card === 'worlds' || it.card === 'map') && typeof it.wanted === 'function' && typeof it.run === 'function'));
  assert.equal(new Set(WARM_LIST.map((it) => it.id)).size, WARM_LIST.length);
});

test('the list follows the renderer: nothing on the processor, the map only on a real card, the unified terrain only where it is on', () => {
  const env = (r, search = '') => ({ renderer: r, search });
  assert.deepEqual(WARM_LIST.filter((it) => it.wanted(env(SOFT))).map((it) => it.id), []);
  const soft = WARM_LIST.filter((it) => it.wanted(env({ ...GPU, softwareGpu: true }))).map((it) => it.id);
  assert.ok(!soft.some((id) => id.startsWith('map-')), 'a software card leaves the map to the processor');
  const ids = WARM_LIST.filter((it) => it.id !== 'flora' && it.wanted(env(GPU))).map((it) => it.id);
  assert.ok(ids.includes('map-disk') && ids.includes('city') && !ids.includes('terrain'));
  assert.ok(WARM_LIST.find((it) => it.id === 'terrain').wanted(env(GPU, '?terrain=unified')));
});

test('the screen draws in the pixel style, with or without its own graphic, and the game shows it unless the tools ask not to', () => {
  const calls = []; const ctx = { fillRect: (...a) => calls.push(a), set fillStyle(v) { calls.push(v); }, get fillStyle() { return ''; } };
  drawLoading(ctx, { fraction: 0.5, label: 'SHADERS · SKY', canSkip: true }, 320, 180, 1);
  const n = calls.length; assert.ok(n > 200);
  calls.length = 0; drawLoading(ctx, { fraction: 0.5, label: 'X' }, 320, 180, 1, null);
  assert.ok(calls.length > 50 && calls.length < n, 'no backdrop and no graphic under a station');
  assert.equal(loadingWanted({ game: true, search: '' }), true);
  assert.equal(loadingWanted({ game: true, search: '?skipmenu=1' }), false);
  assert.equal(loadingWanted({ game: true, search: '?skipmenu=1&loading=1' }), true);
  assert.equal(loadingWanted({ game: true, search: '?loading=0' }), false);
  assert.equal(loadingWanted({ game: false, search: '' }), false);
});
