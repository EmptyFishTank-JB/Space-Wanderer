// The near sea's two programs built when first wanted (src/flight/gpu-sea-draw.js GpuSea.lazy: the cloud shadows' field, Blackwater's storm), and the sea's groups (the water, the clouds): with a stand-in card whose
// builds finish when the test says. A program kicked on its first use and polled in the frames after; one not there within the pass's time is deleted and the pass skipped and kept; one that will not build is skipped
// as an error; a pass already kept as too slow on this card is not kicked at all. Node has no WebGL2, so the context is a recording stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';

const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
const C = await import('../src/render/gpu/context.js');
const S = await import('../src/flight/gpu-sea-draw.js');
const { readSkips } = await import('../src/render/gpu/skips.js');
const { GpuSea, SEA_GROUPS } = S;

function fakeGl(state) {
  const progs = [];
  return {
    INVALID_INDEX: 0xffffffff, VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, LINK_STATUS: 3,
    getExtension: () => ({}), isContextLost: () => false,
    createProgram: () => { const p = { id: progs.length, deleted: false }; progs.push(p); return p; }, createShader: () => ({}), shaderSource() {}, compileShader() {}, attachShader() {}, linkProgram() {},
    deleteProgram: (p) => { p.deleted = true; },
    getProgramParameter: (p, what) => (what === 0x91b1 ? state.ready : what === 3 ? state.link : true),
    getProgramInfoLog: () => 'a compile error', getAttachedShaders: () => [], getShaderInfoLog: () => '',
    useProgram() {}, uniform1i() {}, getUniformLocation: () => ({}), getUniformBlockIndex: () => 0xffffffff, uniformBlockBinding() {},
    progs,
  };
}
function drawer(state) {
  const gl = fakeGl(state), g = Object.create(GpuSea.prototype);
  g.gl = gl; g.dev = { zMode: 'float', lost: false, generation: 0 }; g.gen = 0; g.hiKs = []; g.storm = null; g.shade = null; g.lz = { shade: { st: 'idle' }, storm: { st: 'idle' } };
  return { g, gl };
}
const reset = () => { C.resetGpuForTest(); ls.clear(); C.setWarmLimitsForTest(150000, 45000, 60000); };

test('the sea has three groups: the water and the sheet, the clouds, and two programs built when wanted', () => {
  assert.deepEqual(SEA_GROUPS.core, ['mesh', 'far', 'nodes', 'shade px', 'sky', 'top', 'wave spectrum', 'wave fft', 'wave foam', 'wave assemble']); // (the wind's FFT moved to the card: four programs more, gpu-sea-fft-glsl.js) (changed by the D3D work: the shade pass, docs/engine/d3d-shaders.md)
  assert.deepEqual(SEA_GROUPS.clouds, ['cloud3d', 'cloud layers', 'cloud fog', 'cloud upsample', 'cockpit veil']); // (the fogs' own pass, built with the march: docs/engine/d3d-shaders.md)
  assert.deepEqual(SEA_GROUPS.lazy, ['cloud shadow', 'storm']);
  assert.equal(SEA_GROUPS.core.length + SEA_GROUPS.clouds.length + SEA_GROUPS.lazy.length, 17, 'all seventeen programs, once'); // (with the FFT's four) (changed by the D3D work: the shade pass, the fogs' pass)
  const all = S.seaSources(SEA_GROUPS.core.concat(SEA_GROUPS.clouds, SEA_GROUPS.lazy));
  const boot = S.seaSources(SEA_GROUPS.core.concat(SEA_GROUPS.clouds)).join('').length;
  assert.ok(boot < all.join('').length * 0.9, 'what the start builds is less than the whole');
});

test('a lazy program is kicked on first use, polled while it builds, and there when it is done', () => {
  reset();
  const state = { ready: false, link: true }, { g, gl } = drawer(state);
  assert.equal(g.lazy('storm'), null, 'the frame it is first wanted: kicked, not there');
  assert.equal(gl.progs.length, 1);
  assert.equal(g.lazy('storm'), null, 'building');
  assert.equal(gl.progs.length, 1, 'not kicked again');
  state.ready = true;
  const p = g.lazy('storm');
  assert.ok(p && p === g.storm, 'built');
  assert.equal(g.lazy('storm'), p, 'and kept');
  assert.equal(gl.progs.length, 1);
});

test('a lazy program not there within the pass\'s time is deleted, its pass skipped and kept', async () => { // (async: round 3's sweep is imported in it)
  reset(); C.setWarmLimitsForTest(150000, 45000, -1);
  const state = { ready: false, link: true }, { g, gl } = drawer(state);
  assert.equal(g.lazy('storm'), null); // (kicked)
  assert.equal(g.lazy('storm'), null); // (polled: past its time)
  assert.notEqual(gl.progs[0].deleted, true, 'let go, but not deleted while it builds'); // (round 3: deleting a program mid-build makes ANGLE wait for it on the GPU thread: shader-build.js retireProgram)
  assert.equal(C.gpuFeatureOn('sea storm'), false);
  const s = C.gpuSkippedList().find((x) => x.feature === 'sea storm');
  assert.equal(s.why, 'slow'); assert.equal(s.kept, true);
  assert.equal(Object.values(readSkips().cards)[0]['sea storm'].why, 'slow');
  state.ready = true;
  (await import('../src/render/gpu/shader-build.js')).sweepRetired(); assert.equal(gl.progs[0].deleted, true, 'deleted once built'); // (round 3: the retired program swept once the card says it is built)
  assert.equal(g.lazy('storm'), null, 'and it stays off');
  assert.equal(gl.progs.length, 1);
});

test('a lazy program that will not build is skipped as an error and the other one is not touched', () => {
  reset();
  const state = { ready: true, link: false }, { g } = drawer(state);
  const warn = console.warn; console.warn = () => {};
  try { g.lazy('shade'); assert.equal(g.lazy('shade'), null); } finally { console.warn = warn; }
  const list = C.gpuSkippedList();
  assert.deepEqual(list.map((x) => [x.feature, x.why]), [['sea shade', 'error']]);
  assert.equal(C.gpuFeatureOn('sea storm'), true);
});

test('a pass kept as too slow on this card in an earlier start is not kicked at all', () => {
  reset(); C.setWarmLimitsForTest(150000, 45000, -1);
  const a = drawer({ ready: false, link: true });
  a.g.lazy('storm'); a.g.lazy('storm'); // (skipped and kept)
  C.resetGpuForTest(); // (a new page: the storage stays)
  const b = drawer({ ready: true, link: true });
  assert.equal(b.g.lazy('storm'), null);
  assert.equal(b.gl.progs.length, 0, 'nothing was built');
  assert.equal(C.gpuSkippedList()[0].early, true);
});

test('retry forgets the kept skip of a lazy pass', () => {
  reset(); C.setWarmLimitsForTest(150000, 45000, -1);
  const a = drawer({ ready: false, link: true });
  a.g.lazy('storm'); a.g.lazy('storm');
  assert.equal(C.retrySkippedGpuPasses().cleared, 1);
  assert.deepEqual(readSkips().cards, {});
});
