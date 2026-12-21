// The RENDERER choice (src/render/gpu/choose.js, pure) and the card behind it (src/render/gpu/context.js): SOFTWARE
// unless GPU is asked for, the page address's ?renderer= winning either way; where the GPU can't run (no WebGL2, the
// card lost, three failures, its shader, floats too short, a card too small) the processor draws and the note says
// why, each note two lines of the GRAPHICS screen in the pixel font's letters; and no card is made unless the GPU is
// wanted. The card here is a stand-in (Node has no WebGL2), counted as it's made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { urlRenderer, chooseRenderer, rendererNote, softwareGpuNote, RENDERER_NOTES, SOFTWARE_GPU, NEEDS } from '../src/render/gpu/choose.js';
import { wrap } from '../src/flight/panels.js';
import { GLYPHS, WIDE_GLYPHS, textWidth } from '../src/render/gfx.js';

const CARD = { webgl2: true, renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)', highpBits: 23, maxLayers: 2048, maxUbo: 65536 };
const GPU = { setting: 'gpu', url: null }, SOFT = { setting: 'software', url: null };

test('the address: ?renderer=gpu or ?renderer=software, anything else nothing', () => {
  assert.equal(urlRenderer('?renderer=gpu'), 'gpu');
  assert.equal(urlRenderer('?seed=4&renderer=software'), 'software');
  assert.equal(urlRenderer('?renderer=GPU'), 'gpu');
  for (const s of ['', '?renderer=auto', '?renderers=gpu', '?xrenderer=gpu', null, undefined, '?renderer=']) assert.equal(urlRenderer(s), null, String(s));
});

test('SOFTWARE unless the GPU is asked for, and the address wins either way', () => {
  assert.deepEqual(chooseRenderer(SOFT, CARD), { path: 'software', reason: 'setting', softwareGpu: false });
  assert.deepEqual(chooseRenderer({ setting: 'gpu', url: 'software' }, CARD), { path: 'software', reason: 'url', softwareGpu: false });
  assert.deepEqual(chooseRenderer({ setting: 'software', url: 'gpu' }, CARD), { path: 'gpu', reason: 'url', softwareGpu: false });
  assert.deepEqual(chooseRenderer(GPU, CARD), { path: 'gpu', reason: 'setting', softwareGpu: false });
  // asked for SOFTWARE, the card isn't even looked at
  assert.equal(chooseRenderer(SOFT, null).path, 'software');
  assert.equal(chooseRenderer(SOFT, null).reason, 'setting');
});

test('the GPU asked for but on the processor: every reason, in order', () => {
  const why = (probe, health = {}) => { const c = chooseRenderer(GPU, probe, health); assert.equal(c.path, 'software'); return c.reason; };
  assert.equal(why(null), 'no-webgl2');
  assert.equal(why({ webgl2: false }), 'no-webgl2');
  assert.equal(why(CARD, { lost: true }), 'lost');
  assert.equal(why(CARD, { broken: true }), 'errors');
  assert.equal(why(CARD, { shader: true }), 'shader');
  assert.equal(why({ ...CARD, highpBits: 16 }), 'precision');
  assert.equal(why({ ...CARD, highpBits: undefined }), 'precision');
  assert.equal(why({ ...CARD, maxLayers: NEEDS.maxLayers - 1 }), 'limits');
  assert.equal(why({ ...CARD, maxUbo: NEEDS.maxUbo - 1 }), 'limits');
  // the first that applies
  assert.equal(why(CARD, { lost: true, broken: true, shader: true }), 'lost');
  assert.equal(why({ ...CARD, highpBits: 10, maxLayers: 1 }, { shader: true }), 'shader');
  // just enough
  assert.equal(chooseRenderer(GPU, { ...CARD, ...NEEDS }).path, 'gpu');
});

test('a GPU that is really the processor is still used, and said to be', () => {
  for (const r of ['Google SwiftShader', 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'lavapipe', 'Microsoft Basic Render Driver']) {
    assert.ok(SOFTWARE_GPU.test(r), r);
    assert.deepEqual(chooseRenderer(GPU, { ...CARD, renderer: r }), { path: 'gpu', reason: 'setting', softwareGpu: true });
  }
  assert.equal(chooseRenderer(GPU, CARD).softwareGpu, false);
  assert.match(softwareGpuNote('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'), /\(SWIFTSHADER\)/);
  assert.match(softwareGpuNote('llvmpipe (LLVM 15.0.7)'), /\(LLVMPIPE\)/);
  assert.doesNotMatch(softwareGpuNote('Some Software Adapter'), /\(/);
});

test("the row's note: what draws and why", () => {
  const st = (path, reason, extra = {}) => ({ path, reason, softwareGpu: false, gpu: '', ...extra });
  assert.equal(rendererNote('software', st('software', 'setting')), RENDERER_NOTES.software);
  assert.equal(rendererNote('gpu', st('software', 'url')), RENDERER_NOTES.url);
  assert.equal(rendererNote('gpu', st('gpu', 'setting')), RENDERER_NOTES.gpu);
  assert.equal(rendererNote('software', st('gpu', 'url')), RENDERER_NOTES.gpuUrl);
  assert.equal(rendererNote('gpu', st('gpu', 'url')), RENDERER_NOTES.gpu, 'asked for both ways: just GPU');
  assert.equal(rendererNote('gpu', st('gpu', 'setting', { softwareGpu: true, gpu: 'Google SwiftShader' })), softwareGpuNote('Google SwiftShader'));
  for (const r of ['no-webgl2', 'lost', 'errors', 'shader', 'precision', 'limits']) {
    const n = rendererNote('gpu', st('software', r));
    assert.equal(n, RENDERER_NOTES[r]);
    assert.ok(n.startsWith('GPU ASKED FOR, BUT ON THE PROCESSOR: '), r);
  }
  assert.equal(rendererNote('software', null), RENDERER_NOTES.software, 'before the app has decided');
});

test("every note fits the GRAPHICS screen's two lines, in the pixel font's own letters", () => {
  const notes = [...Object.values(RENDERER_NOTES), ...['Google SwiftShader', 'llvmpipe', 'lavapipe', 'softpipe', 'Microsoft Basic Render Driver', 'Software Adapter'].map(softwareGpuNote)];
  for (const s of notes) {
    const lines = wrap(s, 42); // (the screen's: drawGraphics wraps its notes at (184 - 14) / 4 columns)
    assert.ok(lines.length <= 2, `two lines: ${s}`);
    for (const l of lines) assert.ok(textWidth(l) <= 170, `${textWidth(l)} px: ${l}`);
    for (const ch of s) assert.ok(GLYPHS[ch] || WIDE_GLYPHS[ch], `"${ch}" in "${s}"`);
  }
});

// ── the card: a stand-in WebGL2 context, on a stand-in OffscreenCanvas that counts how many are made ──
function standIn({ renderer = 'Google SwiftShader', highp = 23, webgl2 = true } = {}) {
  const made = [];
  class FakeCanvas {
    constructor() { this.on = {}; made.push(this); }
    addEventListener(k, fn) { this.on[k] = fn; }
    getContext(kind) {
      if (kind !== 'webgl2' || !webgl2) return null;
      const lost = { v: false };
      this.lost = lost;
      return {
        FRAGMENT_SHADER: 1, HIGH_FLOAT: 2, RENDERER: 3, MAX_ARRAY_TEXTURE_LAYERS: 4, MAX_UNIFORM_BLOCK_SIZE: 5,
        getExtension: (n) => (n === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 6 } : null),
        getShaderPrecisionFormat: () => ({ precision: highp }),
        getParameter: (p) => ({ 3: 'WebKit WebGL', 4: 2048, 5: 65536, 6: renderer })[p],
        isContextLost: () => lost.v,
      };
    }
    lose() { this.lost.v = true; this.on.webglcontextlost({ preventDefault() {} }); }
    restore() { this.lost.v = false; this.on.webglcontextrestored({}); }
  }
  globalThis.OffscreenCanvas = FakeCanvas;
  return made;
}
let visit = 0;
const freshContext = () => import(`../src/render/gpu/context.js?visit=${++visit}`);

test('with SOFTWARE (or the address asking for it) no card is made at all', async () => {
  const made = standIn(), C = await freshContext();
  try {
    for (const [setting, search] of [['software', ''], ['software', '?renderer=software'], ['gpu', '?renderer=software'], ['software', '?renderer=auto']]) {
      const d = C.gpuDecide(setting, search);
      assert.equal(d.path, 'software', `${setting} ${search}`);
      assert.equal(d.gpu, '');
    }
    assert.equal(made.length, 0, 'no canvas made');
    assert.equal(C.gpuMade(), false);
    assert.equal(C.gpuDecide('software', '').reason, 'setting');
    assert.equal(C.gpuDecide('gpu', '?renderer=software').reason, 'url');
  } finally { delete globalThis.OffscreenCanvas; }
});

test('in Node (no WebGL2 at all): GPU asked for, the processor draws, no-webgl2', async () => {
  const C = await freshContext();
  assert.equal(typeof globalThis.OffscreenCanvas, 'undefined');
  assert.deepEqual(C.gpuDecide('gpu', ''), { path: 'software', reason: 'no-webgl2', softwareGpu: false, gpu: '' });
  assert.deepEqual(C.gpuDecide('software', '?renderer=gpu'), { path: 'software', reason: 'no-webgl2', softwareGpu: false, gpu: '' });
  assert.equal(C.gpuMade(), false);
});

test('GPU asked for: one card, made once; lost and back; its shader built once a card, or not at all', async () => {
  const made = standIn(), C = await freshContext();
  try {
    const warmed = [];
    C.onWarm((d) => warmed.push(d.generation));
    let d = C.gpuDecide('gpu', '');
    assert.deepEqual(d, { path: 'gpu', reason: 'setting', softwareGpu: true, gpu: 'Google SwiftShader' });
    assert.equal(made.length, 1);
    assert.deepEqual(warmed, [0], 'its shader built and tried, once');
    assert.equal(C.gpuDecide('gpu', ''), d, 'kept: the same decision, nothing made or warmed again');
    assert.equal(made.length, 1); assert.deepEqual(warmed, [0]);
    // back to SOFTWARE, and GPU again: the same card
    assert.equal(C.gpuDecide('software', '').path, 'software');
    assert.equal(C.gpuDecide('gpu', '').path, 'gpu');
    assert.equal(made.length, 1);
    // the card lost: the processor draws until it's back, then the GPU again (its shader warmed again)
    made[0].lose();
    assert.equal(C.gpuDecide('gpu', '').reason, 'lost');
    made[0].restore();
    assert.equal(C.gpuDecide('gpu', '').path, 'gpu');
    assert.equal(warmed.length, 2);
    // a shader that won't build on it, after the next loss: the processor, 'shader'
    C.onWarm(() => { throw new Error('no'); }, 'bad', { core: true }); // (core: a throw in the core frame is the GPU's end; a pass's is only that pass left on the processor, tests/gpu-warm-skip.test.mjs)
    made[0].lose(); made[0].restore();
    const warn = console.warn; console.warn = () => {};
    try { d = C.gpuDecide('gpu', ''); } finally { console.warn = warn; }
    assert.deepEqual([d.path, d.reason], ['software', 'shader']);
    assert.equal(C.gpuDecide('gpu', '').reason, 'shader', 'and not tried again on the same card');
  } finally { delete globalThis.OffscreenCanvas; }
});

test('three failures in a row turn the GPU off until a reload; one that goes through starts the count again', async () => {
  standIn({ renderer: 'ANGLE (NVIDIA GeForce RTX 3060)' });
  const C = await freshContext();
  try {
    assert.deepEqual(C.gpuDecide('gpu', ''), { path: 'gpu', reason: 'setting', softwareGpu: false, gpu: 'ANGLE (NVIDIA GeForce RTX 3060)' });
    C.gpuFailed(new Error('1')); C.gpuFailed(new Error('2')); C.gpuOk();
    C.gpuFailed(new Error('1')); C.gpuFailed(new Error('2'));
    assert.equal(C.gpuDecide('gpu', '').path, 'gpu', 'two in a row: still on');
    const warn = console.warn; let warned = 0; console.warn = () => { warned++; };
    try { C.gpuFailed(new Error('3')); C.gpuFailed(new Error('4')); } finally { console.warn = warn; }
    assert.equal(warned, 1, 'said once');
    assert.deepEqual(C.gpuDecide('gpu', ''), { path: 'software', reason: 'errors', softwareGpu: false, gpu: 'ANGLE (NVIDIA GeForce RTX 3060)' });
    C.gpuOk();
    assert.equal(C.gpuDecide('gpu', '').reason, 'errors', 'off until a reload');
  } finally { delete globalThis.OffscreenCanvas; }
});

test("a card whose floats are too short is not used; the probe is the card's own", async () => {
  standIn({ highp: 16 });
  const C = await freshContext();
  try {
    assert.equal(C.gpuDecide('gpu', '').reason, 'precision');
    assert.deepEqual(C.gpuDevice().probe, { webgl2: true, renderer: 'Google SwiftShader', highpBits: 16, maxLayers: 2048, maxUbo: 65536 });
  } finally { delete globalThis.OffscreenCanvas; }
});
