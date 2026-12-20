// The GPU diagnostics (src/render/gpu/diagnostics.js): what a player sends when the game freezes on GPU. A stand-in WebGL2 context: the card's limits and extensions, the ANGLE backend read from the
// renderer string, each program's compile / link / wait times and loops, the text file, its name, saving through the platform, the short form in the benchmark's report, and the atlas's size
// for a card (src/flight/gpu-models.js atlasSizeFor).
import test from 'node:test';
import assert from 'node:assert/strict';
import { instrumentGl, describeGl, gpuDiagnostics, gpuDiagnosticsText, gpuDiagnosticsShort, diagnosticsFileName, saveDiagnostics, diagEvent, diagSlice, setBuildLabel, diag } from '../src/render/gpu/diagnostics.js';
import { atlasSizeFor, ATLAS_SIZE } from '../src/flight/gpu-models.js';
import { buildReport, REPORT_KEYS, keyValue } from '../src/bench/report.js';

const RENDERER = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)';
function fakeGl() {
  const gl = {
    VERTEX_SHADER: 35633, FRAGMENT_SHADER: 35632, LINK_STATUS: 35714, RENDERER: 7937, VENDOR: 7936, VERSION: 7938, SHADING_LANGUAGE_VERSION: 35724, HIGH_FLOAT: 36338,
    MAX_TEXTURE_SIZE: 3379, MAX_3D_TEXTURE_SIZE: 32883, MAX_ARRAY_TEXTURE_LAYERS: 35071,
    getExtension: (n) => (n === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 1, UNMASKED_VENDOR_WEBGL: 2 } : null),
    getParameter: (p) => ({ 1: RENDERER, 2: 'Google Inc. (NVIDIA)', 7938: 'WebGL 2.0', 35724: 'WebGL GLSL ES 3.00', 3379: 16384, 32883: 2048, 35071: 2048 }[p] ?? 0),
    getShaderPrecisionFormat: () => ({ precision: 23 }),
    getSupportedExtensions: () => ['OES_texture_float_linear', 'EXT_color_buffer_float', 'KHR_parallel_shader_compile'],
    createShader: (t) => ({ t }), shaderSource() {}, compileShader() {}, attachShader() {}, createProgram: () => ({}), linkProgram() {},
    getProgramParameter: () => true,
  };
  return gl;
}

test('the card: limits, extensions, the renderer and the ANGLE backend it names', () => {
  const d = describeGl(fakeGl());
  assert.equal(d.renderer, RENDERER); assert.equal(d.angleBackend, 'D3D11'); assert.equal(d.limits.MAX_TEXTURE_SIZE, 16384); assert.equal(d.highpBits, 23);
  assert.deepEqual(d.extensions, ['EXT_color_buffer_float', 'KHR_parallel_shader_compile', 'OES_texture_float_linear']);
  assert.equal(describeGl(null).renderer, '', 'no card: empty, no throw');
});

test('each program is timed: its label, source sizes, loops, and the milliseconds of compile, link and wait', () => {
  const gl = instrumentGl(fakeGl());
  assert.equal(instrumentGl(gl), gl, 'twice is once');
  const before = diag.programs.length;
  setBuildLabel('sea');
  const vs = gl.createShader(gl.VERTEX_SHADER), fs = gl.createShader(gl.FRAGMENT_SHADER), p = gl.createProgram();
  gl.shaderSource(vs, 'void main() { gl_Position = vec4(0.0); }'); gl.shaderSource(fs, 'void main() { for (int i = 0; i < 4; i++) {} for (int j = 0; j < 2; j++) {} }');
  gl.compileShader(vs); gl.compileShader(fs); gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
  assert.equal(gl.getProgramParameter(p, gl.LINK_STATUS), true);
  setBuildLabel('');
  const rec = diag.programs[before];
  assert.equal(rec.label, 'sea'); assert.equal(rec.fsLoops, 2); assert.equal(rec.vsLoops, 0); assert.ok(rec.fsChars > 30 && rec.vsChars > 10); assert.equal(rec.ok, true);
  for (const k of ['compileMs', 'linkMs', 'waitMs']) assert.ok(rec[k] >= 0, k);
  // a stand-in context with only some of the calls is left alone, not broken
  assert.doesNotThrow(() => instrumentGl({ getParameter() {} }));
});

test('the text file: the card, the slowest programs and steps, the events, and the JSON for a tool; named by the time', () => {
  diagSlice('sea', 1234.4, 3); diagSlice('sea', 100, 1); diagSlice('models', 50, 1);
  diagEvent('the models\' atlas: 8192 x 8192 (256 MB)');
  globalThis.__swGpuContext = { gl: fakeGl(), rendererTrue: RENDERER, warm: () => ({ state: 'ready' }), choice: () => ({ path: 'gpu' }) };
  try {
    const d = gpuDiagnostics({ navigator: { userAgent: 'UA', hardwareConcurrency: 8, deviceMemory: 8 }, screen: { width: 2560, height: 1440 }, devicePixelRatio: 1 });
    assert.equal(d.gpu.renderer, RENDERER); assert.equal(d.browser.cores, 8); assert.equal(d.slices[0].label, 'sea'); assert.equal(d.slices[0].ms, 1334); assert.equal(d.slices[0].steps, 4);
    const t = gpuDiagnosticsText(d);
    for (const s of ['SPACE WANDERER GPU DIAGNOSTICS', 'MAX_TEXTURE_SIZE 16384', 'ANGLE:       D3D11', 'PROGRAMS BUILT', 'WARM-UP STEPS', 'EVENTS:', 'atlas: 8192', 'EXTENSIONS (3)', 'JSON:']) assert.ok(t.includes(s), s);
    const json = t.slice(t.lastIndexOf('JSON:\n') + 6);
    assert.equal(JSON.parse(json).gpu.angleBackend, 'D3D11');
    const short = gpuDiagnosticsShort({ ...globalThis });
    assert.equal(short.angleBackend, 'D3D11'); assert.equal(short.maxTextureSize, 16384); assert.equal(short.extensions, 3); assert.ok(short.slowest.length <= 5);
  } finally { delete globalThis.__swGpuContext; }
  assert.equal(gpuDiagnosticsShort({}), null, 'no card made: nothing to say');
  assert.equal(diagnosticsFileName(new Date(2026, 11, 20, 9, 5, 7)), 'space-wanderer-gpu-diagnostics-20261220-090507.txt');
});

test('saving goes through the platform, like the benchmark\'s report, and never throws', async () => {
  let got = null;
  const ok = await saveDiagnostics({ saveFile: async (n, t) => { got = { n, t }; return { ok: true, where: 'file', path: 'C:\\x\\' + n }; } }, {}, new Date(2026, 0, 2, 3, 4, 5));
  assert.equal(ok.ok, true); assert.equal(ok.path, 'C:\\x\\space-wanderer-gpu-diagnostics-20260102-030405.txt'); assert.ok(got.t.startsWith('SPACE WANDERER GPU DIAGNOSTICS'));
  assert.equal((await saveDiagnostics(null)).ok, false);
  assert.equal((await saveDiagnostics({ saveFile: async () => { throw new Error('disk'); } })).ok, false);
});

test('the benchmark\'s report carries the short form (env.gpuDiag)', () => {
  assert.ok('env.gpuDiag' in REPORT_KEYS);
  const rep = buildReport({ startedAt: new Date(0), durationS: 1, completed: true, scenes: [], env: { gpuDiag: { angleBackend: 'D3D11', programs: 76 } }, settings: {}, build: {} });
  assert.equal(keyValue(rep, 'env.gpuDiag').programs, 76);
  assert.equal(keyValue(buildReport({ startedAt: new Date(0), durationS: 1, completed: true, scenes: [], env: {}, settings: {}, build: {} }), 'env.gpuDiag'), null);
});

test('the models\' atlas: 8192 where the card and the machine allow it, smaller where not, never below 2048', () => {
  assert.equal(ATLAS_SIZE, 8192);
  assert.equal(atlasSizeFor(16384, 8, ''), 8192);
  assert.equal(atlasSizeFor(16384, 0, ''), 8192, 'memory not told: believed');
  assert.equal(atlasSizeFor(8192, 16, ''), 8192);
  assert.equal(atlasSizeFor(4096, 16, ''), 4096, 'a card whose textures are 4096');
  assert.equal(atlasSizeFor(2048, 16, ''), 2048);
  assert.equal(atlasSizeFor(1024, 16, ''), 2048, 'floor');
  assert.equal(atlasSizeFor(16384, 2, ''), 4096, 'a machine of 2 GB or less');
  assert.equal(atlasSizeFor(16384, 4, ''), 8192);
  assert.equal(atlasSizeFor(16384, 2, '?atlas=8192'), 8192, 'the address asks');
  assert.equal(atlasSizeFor(4096, 16, '?atlas=8192'), 4096, 'but never past the card');
  assert.equal(atlasSizeFor(16384, 16, '?atlas=2048'), 2048);
});
