// The warm-up's early kick (src/render/gpu/context.js prefetchStep; docs/engine/d3d-shaders.md): on a card that builds programs on its own threads (KHR_parallel_shader_compile), every pass's programs
// are kicked a step at a time from the start of the warm-up, not each at its own turn, so the browser builds them side by side (Direct3D 11's compiler took the sum of every pass's slowest program,
// 241 s on the owner's card). Checked on a stand-in card whose programs say they are built only after a number of polls: the later passes' programs are kicked before their turns, each pass still
// runs in its order and waits for its own, its real build comes after them, and every early-kicked program is deleted (also a pass's that was never reached).
import test from 'node:test';
import assert from 'node:assert/strict';

const POLLS = 3; // (a program says it is built at the third poll of COMPLETION_STATUS_KHR)
const events = [];
let nextId = 1, live = new Set();
class FakeCanvas {
  constructor() { this.on = {}; }
  addEventListener(k, fn) { this.on[k] = fn; }
  getContext(kind) {
    if (kind !== 'webgl2') return null;
    const srcOf = new Map(), att = new Map(), polls = new Map();
    const gl = {
      VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, LINK_STATUS: 0x8b82, COMPILE_STATUS: 0x8b81, NO_ERROR: 0, HIGH_FLOAT: 1, RENDERER: 3, MAX_ARRAY_TEXTURE_LAYERS: 4, MAX_UNIFORM_BLOCK_SIZE: 5,
      getExtension: (n) => (n === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 0x91b1 } : null),
      getShaderPrecisionFormat: () => ({ precision: 23 }), getParameter: (p) => (p === 3 ? 'NVIDIA GeForce RTX 3060 Ti' : 4096), isContextLost: () => false, getError: () => 0,
      getSupportedExtensions: () => ['KHR_parallel_shader_compile'],
      createShader: () => ({ id: nextId++ }), shaderSource: (s, t) => srcOf.set(s, t), compileShader: () => {}, deleteShader: () => {},
      createProgram: () => { const p = { id: nextId++ }; live.add(p); return p; },
      attachShader: (p, s) => { const l = att.get(p) || []; l.push(s); att.set(p, l); },
      linkProgram: (p) => { events.push(`link ${(att.get(p) || []).map((s) => srcOf.get(s)).join('+')}`); polls.set(p, 0); },
      getProgramParameter: (p, k) => { if (k === 0x91b1) { const n = (polls.get(p) || 0) + 1; polls.set(p, n); return n >= POLLS; } return true; },
      deleteProgram: (p) => { live.delete(p); }, getAttachedShaders: (p) => att.get(p) || [], getShaderInfoLog: () => '', getProgramInfoLog: () => '', useProgram: () => {},
    };
    return gl;
  }
}
globalThis.OffscreenCanvas = FakeCanvas;
const C = await import('../src/render/gpu/context.js');
const { gpuDecide, onWarm, gpuWarmState, resetGpuForTest, setWarmLimitsForTest, takeGpuNotice } = C;
const { kickProgram, finishProgram } = await import('../src/render/gpu/shader-build.js');

/** A synchronous warmer that builds one program from its two sources and asks for its result (as the passes' constructors do). */
const builds = (name) => (dev) => { events.push(`${dev.stub ? 'capture' : 'run'} ${name}`); // (a capture: the warmer run on the stand-in context that records its programs)
   finishProgram(dev.gl, kickProgram(dev.gl, `${name}-vs`, `${name}-fs`), name); };
onWarm(builds('a'), 'a', { core: true });
onWarm(builds('b'), 'b');
onWarm(function* c(dev) { events.push('run c'); const p = kickProgram(dev.gl, 'c-vs', 'c-fs'); yield; finishProgram(dev.gl, p, 'c'); }, 'c', { pairs: () => [['c-vs', 'c-fs']] });
onWarm(builds('d'), 'd');
onWarm(function* e() { events.push('run e'); yield; }, 'e'); // (a generator with no pairs: not kicked early, run as before)

test('every later pass is kicked early, each still runs in its order once its own programs are built, and nothing kicked is left', () => {
  resetGpuForTest(); takeGpuNotice(); setWarmLimitsForTest(150000, 45000);
  events.length = 0; live = new Set();
  let d = gpuDecide('gpu', '', true), guard = 0;
  assert.equal(d.reason, 'preparing');
  while (d.reason === 'preparing' && guard++ < 200) d = gpuDecide('gpu', '', true);
  assert.equal(d.path, 'gpu', JSON.stringify(gpuWarmState()));
  const at = (e) => events.indexOf(e);
  // the runs in their order
  assert.deepEqual(events.filter((e) => e.startsWith('run')), ['run a', 'run b', 'run c', 'run d', 'run e']);
  // d's programs were kicked before a pass ahead of it ran (b's turn comes at the second step; d's kick is the third early one)
  assert.ok(at('link d-vs+d-fs') >= 0 && at('link d-vs+d-fs') < at('run c'), events.join(' | '));
  assert.ok(at('link c-vs+c-fs') < at('run b'), 'c (a generator with pairs) kicked early: ' + events.join(' | '));
  // b's real build after its early one, and after the warmer was let run (its kick built by then)
  const bLinks = events.map((e, i) => (e === 'link b-vs+b-fs' ? i : -1)).filter((i) => i >= 0);
  assert.equal(bLinks.length, 2, 'b: the early kick, then its own build (the program cache\'s on a real browser)');
  assert.ok(bLinks[0] < at('run b') && at('run b') < bLinks[1]);
  // a (the first) is not kicked early: its turn is the first step; e has no pairs
  assert.equal(events.filter((e) => e === 'link a-vs+a-fs').length, 2, 'a: kickedThen\'s capture-and-kick, then its own build, as before');
  assert.equal(live.size, 4, 'only the passes\' own programs are left (a\'s, b\'s and d\'s builds, and c\'s: these stand-in passes keep what they build)');
});

test('a pass left on the processor before its turn has its early-kicked programs deleted at the end', () => {
  resetGpuForTest(); takeGpuNotice(); setWarmLimitsForTest(150000, 45000);
  events.length = 0; live = new Set();
  C.setWarmerForTest('b', { throws: true });
  try {
    let d = gpuDecide('gpu', '', true), guard = 0;
    while (d.reason === 'preparing' && guard++ < 200) d = gpuDecide('gpu', '', true);
    assert.equal(d.path, 'gpu');
    assert.ok(!events.includes('run b'));
    for (let i = 0; i < 5; i++) gpuDecide('gpu', '', true); // (round 3: a program given up is deleted once the card says it is built, swept a frame at a time: deleting it while it builds stops the GPU thread)
    // b's early program was taken for its turn (it threw before it ran): no early program is left anywhere
    const owned = 3; // (a's, c's and d's own builds)
    assert.equal(live.size, owned, `left: ${live.size}`);
  } finally { C.setWarmerForTest('b', null); }
});
