// Building programs without waiting for them (src/render/gpu/shader-build.js): every program kicked (compiled and linked, not asked about) before any is waited for, polled with
// KHR_parallel_shader_compile's COMPLETION_STATUS_KHR, then finished (the result asked for, which is there by then). A stand-in context: Node has no WebGL2.
import test from 'node:test';
import assert from 'node:assert/strict';
import { kickProgram, programsReady, finishProgram, parallelBuild, COMPLETION_STATUS_KHR } from '../src/render/gpu/shader-build.js';

function fakeGl({ ext = true, doneAfter = 2, link = true } = {}) {
  const calls = [];
  const gl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, LINK_STATUS: 3, calls, polls: 0,
    getExtension: (n) => (ext && n === 'KHR_parallel_shader_compile' ? {} : null),
    createProgram: () => ({ id: calls.filter((c) => c === 'createProgram').length }), createShader: (t) => ({ t }),
    shaderSource: () => calls.push('source'), compileShader: () => calls.push('compile'), attachShader: () => calls.push('attach'), linkProgram: () => calls.push('link'),
    getProgramParameter: (p, k) => { if (k === COMPLETION_STATUS_KHR) { gl.polls++; return gl.polls > doneAfter; } calls.push('status'); return link; },
    getAttachedShaders: () => [{}, {}], getShaderInfoLog: () => 'ERROR: 0:1: bad', getProgramInfoLog: () => 'link failed', isContextLost: () => false,
  };
  const create = gl.createProgram; gl.createProgram = () => { calls.push('createProgram'); return create(); };
  return gl;
}

test('kicking compiles and links and asks nothing: no status query, however many programs', () => {
  const gl = fakeGl();
  const ps = [kickProgram(gl, 'vs', 'fs'), kickProgram(gl, 'vs', 'fs2'), kickProgram(gl, 'vs', 'fs3')];
  assert.equal(ps.length, 3);
  assert.equal(gl.calls.filter((c) => c === 'compile').length, 6); assert.equal(gl.calls.filter((c) => c === 'link').length, 3);
  assert.equal(gl.calls.includes('status'), false, 'nothing waited for');
});

test('polled across frames until every program is done; with no extension it is "ready" at once (the first query then waits, as it always did)', () => {
  const gl = fakeGl({ doneAfter: 3 });
  const ps = [kickProgram(gl, 'a', 'b'), kickProgram(gl, 'a', 'c')];
  const frames = [];
  while (!programsReady(gl, ps)) frames.push(1);
  assert.ok(frames.length >= 2, 'it took frames');
  assert.equal(parallelBuild(gl), true);
  const none = fakeGl({ ext: false });
  assert.equal(programsReady(none, [kickProgram(none, 'a', 'b')]), true);
  assert.equal(parallelBuild(none), false);
});

test('finishing gives the program, or an error that names it and carries the compiler\'s words', () => {
  const gl = fakeGl();
  const p = kickProgram(gl, 'a', 'b');
  assert.equal(finishProgram(gl, p, 'the sea\'s mesh program'), p);
  const bad = fakeGl({ link: false });
  assert.throws(() => finishProgram(bad, kickProgram(bad, 'a', 'b'), 'the sea\'s far program'), /the sea's far program: link failed ERROR: 0:1: bad/);
});
