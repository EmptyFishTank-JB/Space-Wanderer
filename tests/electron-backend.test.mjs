// The desktop build's ANGLE backend choice (electron/backend.js): OpenGL by default on Windows, the fallback chain gl -> d3d11 -> software, failures recorded,
// the vendor rule, the precedence of env, launch option and settings file, and the settings file itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const B = createRequire(import.meta.url)('../electron/backend.js');
const win = (o = {}) => B.chooseBackend({ platform: 'win32', env: {}, argv: [], state: null, ...o });

test('the default on Windows is OpenGL', () => {
  assert.deepEqual(win(), { backend: 'gl', source: 'default', auto: true });
  assert.deepEqual(win({ state: B.emptyState() }), { backend: 'gl', source: 'default', auto: true });
});

test('Linux and macOS are unchanged: no backend of our own, the file is ignored', () => {
  for (const platform of ['linux', 'darwin']) {
    assert.deepEqual(B.chooseBackend({ platform, env: {}, argv: [], state: { backend: 'd3d11', pinned: 'vulkan' } }), { backend: null, source: 'platform', auto: false });
  }
  assert.deepEqual(B.switchesFor(null), []);
});

test('the fallback order is gl, d3d11, then software; each failure is recorded and the next start uses the next one', () => {
  assert.deepEqual(B.CHAIN, ['gl', 'd3d11', 'swiftshader']);
  let r = B.recordFailure(B.emptyState(), 'gl', 'gpu-crash', '2026-12-21T10:00:00Z');
  assert.equal(r.next, 'd3d11'); assert.equal(r.state.backend, 'd3d11'); assert.equal(r.state.failures.gl, 1);
  assert.equal(r.state.lastFailure.reason, 'gpu-crash');
  assert.equal(win({ state: r.state }).backend, 'd3d11'); assert.equal(win({ state: r.state }).source, 'file');
  r = B.recordFailure(r.state, 'd3d11', 'no-webgl2', 't');
  assert.equal(r.next, 'swiftshader'); assert.equal(win({ state: r.state }).backend, 'swiftshader');
  r = B.recordFailure(r.state, 'swiftshader', 'no-webgl2', 't');
  assert.equal(r.next, null, 'nothing left to try'); assert.equal(r.state.backend, 'swiftshader');
});

test('a failure of a backend the chain has already left moves nothing; a failure under an override or pick is counted but does not move the chain', () => {
  const s = B.recordFailure(B.emptyState(), 'gl', 'x', 't').state; // standing at d3d11
  const late = B.recordFailure(s, 'gl', 'late report', 't');
  assert.equal(late.state.backend, 'd3d11'); assert.equal(late.next, null);
  const pinned = B.recordFailure(B.emptyState(), 'vulkan', 'crash', 't', false);
  assert.equal(pinned.state.failures.vulkan, 1); assert.equal(pinned.state.backend, null);
});

test('a backend that ran well is forgiven and stamped; a proven one is remembered', () => {
  let s = B.recordStart(B.emptyState(), 'gl', '2026-12-21T09:00:00Z');
  assert.equal(s.triedAt.gl, '2026-12-21T09:00:00Z');
  s = B.recordFailure(s, 'gl', 'x', 't').state;
  s = B.recordSuccess(s, 'd3d11', '2026-12-21T09:05:00Z', true);
  assert.equal(s.proven.d3d11, true); assert.equal(s.failures.d3d11, undefined);
  assert.equal(B.recordFailure(s, 'd3d11', 'crash', 't').state.proven.d3d11, undefined, 'a failure takes the proof away');
});

test('the vendor rule: NVIDIA keeps OpenGL; another card is on trial until OpenGL measures well, and a bad warm-up counts as a failure', () => {
  const info = (id) => ({ gpuDevice: [{ vendorId: 0x8086, active: false }, { vendorId: id, active: true }] });
  assert.equal(B.vendorOf(info(0x10de)), 'nvidia'); assert.equal(B.vendorOf(info(0x1002)), 'amd'); assert.equal(B.vendorOf(info(0x8086)), 'intel'); assert.equal(B.vendorOf(info(0x1234)), 'other');
  assert.equal(B.vendorOf({ gpuDevice: [{ vendorId: 0, vendorString: 'NVIDIA Corporation' }] }), 'nvidia');
  assert.equal(B.vendorOf({}), null);
  assert.equal(B.glOnTrial(B.emptyState(), 'nvidia'), false);
  assert.equal(B.glOnTrial(B.emptyState(), 'amd'), true);
  assert.equal(B.glOnTrial({ proven: { gl: true } }, 'amd'), false, 'proven once');
  assert.equal(B.glOnTrial(B.emptyState(), null), false, 'vendor unknown: no trial');
  const good = { ms: 20700, skipped: 0 };
  assert.equal(B.judgeWarm(good, 'amd').bad, false);
  assert.equal(B.judgeWarm({ ms: 90000, skipped: 0 }, 'amd').bad, true);
  assert.equal(B.judgeWarm({ ms: 20000, skipped: 2 }, 'intel').bad, true);
  assert.equal(B.judgeWarm({ ms: 90000, skipped: 3 }, 'nvidia').bad, false, 'NVIDIA keeps gl whatever it measures');
  assert.equal(B.judgeWarm({ ms: 1, software: true }, 'nvidia').bad, true, 'a software card standing in is a failure for anyone');
  const r = B.recordFailure(B.emptyState(), 'gl', 'the warm-up took 90 s', 't');
  assert.equal(r.next, 'd3d11');
});

test('precedence: SW_SOFTWARE_GL, then SW_ANGLE, then --angle, then the player\'s pick, then the chain, then the default', () => {
  const state = { backend: 'd3d11', pinned: 'vulkan' };
  assert.equal(win({ state }).backend, 'vulkan'); assert.equal(win({ state }).source, 'pinned');
  assert.equal(win({ state: { backend: 'd3d11' } }).source, 'file');
  assert.deepEqual(win({ state, argv: ['x', '--angle=d3d11on12'] }), { backend: 'd3d11on12', source: 'arg', auto: false });
  assert.equal(win({ state, argv: ['--angle', 'gl'] }).backend, 'gl', 'two words too');
  assert.deepEqual(win({ state, argv: ['--angle=gl'], env: { SW_ANGLE: 'd3d11' } }), { backend: 'd3d11', source: 'env', auto: false });
  assert.deepEqual(win({ state, argv: ['--angle=gl'], env: { SW_ANGLE: 'd3d11', SW_SOFTWARE_GL: '1' } }), { backend: 'swiftshader', source: 'env-software', auto: false });
  // an env var or launch option works on every system (as SW_ANGLE always did); a name the game does not know is passed on, a junk one is not
  assert.equal(B.chooseBackend({ platform: 'linux', env: { SW_ANGLE: 'vulkan' }, argv: [], state: null }).backend, 'vulkan');
  assert.equal(B.chooseBackend({ platform: 'linux', env: {}, argv: ['--angle=gl'], state: null }).source, 'arg');
  assert.equal(win({ env: { SW_ANGLE: 'metal' } }).backend, 'metal');
  assert.equal(win({ env: { SW_ANGLE: 'gl;rm -rf' } }).source, 'default');
  assert.equal(B.argOf(['--angle=D3D11']), 'D3D11'); assert.equal(B.normalize('D3D11'), 'd3d11'); assert.equal(B.normalize('software'), 'swiftshader'); assert.equal(B.normalize('opengl'), 'gl');
});

test('a pick that fails twice is ignored (no crash loop), and picking again forgives it', () => {
  let s = B.pick(B.emptyState(), 'vulkan');
  assert.equal(win({ state: s }).backend, 'vulkan');
  s = B.recordFailure(s, 'vulkan', 'crash', 't', false).state; assert.equal(win({ state: s }).backend, 'vulkan');
  s = B.recordFailure(s, 'vulkan', 'crash', 't', false).state;
  assert.equal(win({ state: s }).backend, 'gl', 'back to the chain after two');
  s = B.pick(s, 'vulkan'); assert.equal(win({ state: s }).backend, 'vulkan');
  assert.equal(B.pick(s, 'auto').pinned, null); assert.equal(B.pick(s, 'bogus'), null);
});

test('the switches: ANGLE named, software as ANGLE\'s SwiftShader', () => {
  assert.deepEqual(B.switchesFor('gl'), [['use-angle', 'gl']]);
  assert.deepEqual(B.switchesFor('d3d11'), [['use-angle', 'd3d11']]);
  assert.deepEqual(B.switchesFor('swiftshader'), [['use-gl', 'angle'], ['use-angle', 'swiftshader'], ['enable-unsafe-swiftshader', null]]);
});

test('relaunch once, only for a crash at startup with something left to try', () => {
  const t0 = 1000000;
  assert.equal(B.shouldRelaunch({ now: t0 + 5000, startedAt: t0, relaunched: false, next: 'd3d11' }), true);
  assert.equal(B.shouldRelaunch({ now: t0 + 5000, startedAt: t0, relaunched: true, next: 'd3d11' }), false, 'once');
  assert.equal(B.shouldRelaunch({ now: t0 + 5000, startedAt: t0, relaunched: false, next: null }), false, 'nothing left');
  assert.equal(B.shouldRelaunch({ now: t0 + B.STARTUP_MS + 1, startedAt: t0, relaunched: false, next: 'd3d11' }), false, 'a late crash is not a failed start');
});

test('the settings file: written atomically, read back clean, a broken or hostile file is an empty state', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-backend-')), file = B.fileOf(path, dir);
  assert.equal(path.basename(file), 'gpu-backend.json');
  assert.deepEqual(B.loadState(fs, file), B.emptyState());
  const s = B.recordFailure(B.recordStart(B.emptyState(), 'gl', '2026-12-21T09:00:00Z'), 'gl', 'gpu-crash', '2026-12-21T09:01:00Z').state;
  assert.equal(B.saveState(fs, file, s), true);
  assert.deepEqual(B.loadState(fs, file), s);
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok('backend' in j && 'triedAt' in j && 'failures' in j, 'the documented keys');
  fs.writeFileSync(file, '{not json'); assert.deepEqual(B.loadState(fs, file), B.emptyState());
  fs.writeFileSync(file, JSON.stringify({ backend: 'rm -rf', pinned: 7, failures: { gl: 'many', d3d11: 2 }, triedAt: [1], vendor: 'x' }));
  const h = B.loadState(fs, file);
  assert.equal(h.backend, null); assert.equal(h.pinned, null); assert.deepEqual(h.failures, { d3d11: 2 }); assert.equal(h.vendor, null);
  assert.equal(B.saveState(fs, path.join(dir, 'no', 'such', 'dir', 'x.json'), s), false, 'a disk that will not write is not an error');
  fs.rmSync(dir, { recursive: true });
});
