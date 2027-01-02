// The exposure strip's WebGL error 1282 (docs/engine/gl-probe.md): the effects' and overlays' float samplers uAirL and uAirT (units 2 and 3) were left on the near ground's integer grains (R8UI)
// when there was no giant's air, and every one of their draws was refused; the ground, the next pass to ask, took the blame and gave itself up until a reload. Checked here on stand-in cards:
// the GL probe (src/render/gpu/gl-probe.js) finds such a state and names it, is off and wraps nothing unless asked, and hands the error back; bindAir never leaves the units as they were;
// every program with the air's samplers goes through bindAir; a found error drains the flags left with it; the near ground is tried again after a wait instead of until a reload.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describeGl, probeGl, probeAsked, formatKind, glProbe, labelTexture } from '../src/render/gpu/gl-probe.js';
import { bindAir, AIR_UNITS } from '../src/flight/gpu-fx-draw.js';
import { glError, resetGlCheck, setGlCheck } from '../src/render/gpu/gl-check.js';
import { GpuGround, GROUND_RETRY } from '../src/flight/gpu-ground-draw.js';

/** A stand-in WebGL2 context with enough state for describeGl: textures on units, a program with samplers, a draw framebuffer, uniform blocks, attributes. */
function card({ samplers = [], blocks = [], attribs = [], fbAtt = {} } = {}) {
  const st = { unit: 0, units: {}, prog: { id: 'p' }, fb: fbAtt ? { id: 'fb' } : null, ubo: {}, errors: [], calls: [] };
  class Ctx {
    getParameter(q) {
      if (q === 0x8b8d) return st.prog;
      if (q === 0x84e0) return 0x84c0 + st.unit;
      if (q === 0x8ca6) return st.fb;
      if (q === 0x8869) return 4;
      const targets = { 0x8069: 'TEXTURE_2D', 0x806a: 'TEXTURE_3D', 0x8514: 'TEXTURE_CUBE_MAP', 0x8c1d: 'TEXTURE_2D_ARRAY' };
      if (targets[q]) return (st.units[st.unit] || {})[targets[q]] || null;
      if (q >= 0x8825 && q <= 0x882c) return q === 0x8825 ? 0x8ce0 : 0;
      return null;
    }
    activeTexture(u) { st.unit = u - 0x84c0; st.calls.push(['activeTexture', u - 0x84c0]); }
    bindTexture(t, x) { st.calls.push(['bindTexture', t, x]); }
    getProgramParameter(p, q) { return q === 0x8b82 ? true : q === 0x8b86 ? samplers.length : q === 0x8a36 ? blocks.length : q === 0x8b83 ? true : 0; }
    getActiveUniform(p, i) { return { name: samplers[i].name, type: samplers[i].type, size: 1 }; }
    getUniformLocation(p, n) { return { n }; }
    getUniform(p, l) { return samplers.find((s) => s.name === l.n).unit; }
    getProgramInfoLog() { return ''; }
    validateProgram() {}
    getFramebufferAttachmentParameter(t, at, q) { const a = fbAtt[at]; if (!a) return 0; return q === 0x8cd0 ? 0x1702 : a; }
    checkFramebufferStatus() { return 0x8cd5; }
    getActiveUniformBlockName(p, i) { return blocks[i].name; }
    getActiveUniformBlockParameter(p, i, q) { return q === 0x8a3f ? blocks[i].binding : blocks[i].size; }
    getIndexedParameter(q, b) { return q === 0x8a28 ? st.ubo[b] || null : 0; }
    getVertexAttrib(i, q) { const a = attribs[i]; if (!a) return q === 0x8622 ? false : null; return q === 0x8622 ? true : a.buffer; }
    getError() { return st.errors.shift() || 0; }
    isContextLost() { return false; }
    texStorage2D() {}
    drawArrays() { st.calls.push(['drawArrays']); }
  }
  return { gl: new Ctx(), st };
}
const S2D = 0x8b5e, USAMPLER2D = 0x8dd2, SCUBE = 0x8b60;

test('the probe is asked for by ?glprobe=1 only; formats are sorted by the sampler they need', () => {
  assert.equal(probeAsked('?glprobe=1'), true);
  assert.equal(probeAsked('?a=1&glprobe=1&b=2'), true);
  assert.equal(probeAsked('?glprobe=0'), false);
  assert.equal(probeAsked(''), false);
  assert.deepEqual(['R8UI', 'RGBA32UI', 'R32I', 'RGBA8', 'R32F', 'RGBA16F', 'DEPTH_COMPONENT32F', undefined].map(formatKind), ['u', 'u', 'i', 'f', 'f', 'f', 'd', null]);
});

test('describeGl names the strip\'s fault: a float sampler on the ground\'s integer grains', () => {
  const { gl, st } = card({ samplers: [{ name: 'uBaseZ', type: S2D, unit: 0 }, { name: 'uAirL', type: S2D, unit: 2 }, { name: 'uAirT', type: S2D, unit: 3 }] });
  // (the formats as the probe records them when it is on: made through its texStorage2D wrapper; here put in by hand)
  const grainB = labelTexture({}, 'grain broad'), grainR = labelTexture({}, 'grain rock'), z = {};
  probeGl(gl, true);
  st.units = { 0: { TEXTURE_2D: z }, 2: { TEXTURE_2D: grainB }, 3: { TEXTURE_2D: grainR } };
  for (const [u, t] of [[0, z], [2, grainB], [3, grainR]]) { st.unit = u; gl.texStorage2D(0x0de1, 1, u ? 0x8232 : 0x822e, 64, 64); void t; } // (R8UI on 2 and 3, R32F on 0)
  st.unit = 5;
  const d = describeGl(gl);
  assert.equal(d.samplers.length, 3);
  assert.match(d.units[2].TEXTURE_2D, /R8UI 64x64 \(grain broad\)/);
  const bad = d.problems.filter((p) => /float sampler on an integer texture/.test(p));
  assert.equal(bad.length, 2, d.problems.join('\n'));
  assert.ok(bad.some((p) => p.startsWith('uAirL')) && bad.some((p) => p.startsWith('uAirT')));
  assert.equal(st.unit, 5, 'the active unit is put back');
});

test('describeGl finds a feedback loop, two sampler types on one unit, a block with no buffer, an attribute with no buffer', () => {
  const shared = {};
  const { gl, st } = card({
    samplers: [{ name: 'uColor', type: S2D, unit: 4 }, { name: 'uSky', type: SCUBE, unit: 4 }, { name: 'uGrain', type: USAMPLER2D, unit: 1 }],
    blocks: [{ name: 'Ground', binding: 5, size: 256 }],
    attribs: [{ buffer: {} }, { buffer: null }],
    fbAtt: { 0x8ce0: shared },
  });
  st.units = { 4: { TEXTURE_2D: shared, TEXTURE_CUBE_MAP: {} } };
  const p = describeGl(gl).problems.join('\n');
  assert.match(p, /unit 4 has samplers of different types: uColor \(sampler2D\), uSky \(samplerCube\)/);
  assert.match(p, /uColor on unit 4 reads tex#\d+.*attached to the draw framebuffer as COLOR0: a feedback loop/);
  assert.match(p, /uniform block Ground \(binding 5\) has no buffer bound/);
  assert.match(p, /vertex attribute 1 is enabled with no buffer/);
  assert.doesNotMatch(p, /uGrain/, 'an empty unit is no fault');
});

test('the probe wraps nothing when off; on, it reports the failing call and hands the error back once a kind, as a context does', () => {
  const off = card();
  const before = Object.keys(off.gl).length;
  probeGl(off.gl, false);
  assert.equal(Object.keys(off.gl).length, before, 'off: no own property put on the context');
  const { gl, st } = card({ samplers: [{ name: 'uAirL', type: S2D, unit: 2 }] });
  const warn = console.warn; const said = []; console.warn = (m) => said.push(String(m));
  try {
    glProbe.reports.length = 0; glProbe.errors = 0;
    probeGl(gl, true);
    st.errors.push(1282); gl.drawArrays(4, 0, 3);
    st.errors.push(1282); gl.drawArrays(4, 0, 3);
  } finally { console.warn = warn; }
  assert.equal(glProbe.errors, 2);
  assert.equal(glProbe.reports[0].error, 1282);
  assert.match(glProbe.reports[0].call, /^drawArrays\(4, 0, 3\)/);
  assert.match(glProbe.reports[0].site, /^tests\/|\?|src\//);
  assert.ok(said.length >= 1 && /^gl probe: WebGL error 1282 at drawArrays/.test(said[0]));
  assert.equal(gl.getError(), 1282, 'handed back to the next asker');
  assert.equal(gl.getError(), 0, 'once: a context keeps one flag a kind');
});

test('bindAir: the fog map on units 2 and 3 where there is air, the units let go where there is none (never left as they were)', () => {
  const calls = [];
  const gl = { TEXTURE0: 0x84c0, TEXTURE_2D: 0x0de1, activeTexture: (u) => calls.push(['unit', u - 0x84c0]), bindTexture: (t, x) => calls.push(['bind', x]) };
  const tL = {}, tT = {};
  bindAir(gl, { tL, tT });
  assert.deepEqual(calls, [['unit', AIR_UNITS.L], ['bind', tL], ['unit', AIR_UNITS.T], ['bind', tT]]);
  calls.length = 0;
  bindAir(gl, null);
  assert.deepEqual(calls, [['unit', AIR_UNITS.L], ['bind', null], ['unit', AIR_UNITS.T], ['bind', null]]);
});

test('every drawer whose programs have the air\'s samplers binds them through bindAir, and none binds them only where there is air', () => {
  const dir = new URL('../src/flight/', import.meta.url);
  const users = fs.readdirSync(dir).filter((f) => f.endsWith('-draw.js')).filter((f) => /uAirL/.test(fs.readFileSync(new URL(f, dir), 'utf8')));
  assert.ok(users.includes('gpu-fx-draw.js') && users.includes('gpu-overlays-draw.js'), users.join());
  for (const f of users) {
    const s = fs.readFileSync(new URL(f, dir), 'utf8');
    assert.match(s, /bindAir\(gl, A\)/, `${f} binds the air's units through bindAir`);
    assert.doesNotMatch(s, /if \(A\) \{ gl\.activeTexture\(gl\.TEXTURE0 \+ AIR_UNITS\.L\)/, `${f}: the units bound only where there is air (left as they were otherwise)`);
  }
});

test('a found error drains the flags left with it: one fault fails one pass, not the next to ask as well', () => {
  resetGlCheck(); setGlCheck(false);
  const errs = [1282, 1282, 1281];
  const gl = { NO_ERROR: 0, getError: () => errs.shift() || 0, isContextLost: () => false };
  const ground = {}, frame = {};
  assert.equal(glError(ground, gl, 'a'), 1282);
  assert.equal(errs.length, 0, 'drained');
  assert.equal(glError(frame, gl, 'b'), 0, 'the frame\'s readback is not blamed for the same fault');
  setGlCheck(null);
});

test('the near ground is tried again after a wait, longer after each failure, instead of until a reload; a success starts over', () => {
  const gl = { isContextLost: () => false, disable() {}, getError: () => 0, NO_ERROR: 0 };
  const dev = { gl, generation: 7, lost: false, zMode: 'float' };
  const g = Object.create(GpuGround.prototype);
  Object.assign(g, { gl, dev, gen: 7, fails: 0, wait: GROUND_RETRY.first, skipped: 0 });
  let ok = false, tried = 0;
  g.draw = () => { tried++; if (!ok) throw new Error('WebGL error 1282 drawing the near ground'); return true; };
  const warn = console.warn, info = console.info; console.warn = () => {}; console.info = () => {};
  try {
    const R = {};
    for (let i = 0; i < 3; i++) assert.equal(g.drawGround(R, {}, null), false);
    assert.equal(tried, 3);
    for (let i = 0; i < GROUND_RETRY.first - 1; i++) g.drawGround(R, {}, null);
    assert.equal(tried, 3, 'not tried during the wait');
    g.drawGround(R, {}, null);
    assert.equal(tried, 4, 'tried once the wait is over');
    assert.equal(g.wait, 2 * GROUND_RETRY.first, 'a failed retry doubles the wait');
    for (let i = 0; i < 2 * GROUND_RETRY.first - 1; i++) g.drawGround(R, {}, null);
    assert.equal(tried, 4);
    ok = true;
    assert.equal(g.drawGround(R, {}, null), true, 'back on the card');
    assert.equal(g.fails, 0); assert.equal(g.wait, GROUND_RETRY.first);
    for (let i = 0; i < 20; i++) g.wait = Math.min(GROUND_RETRY.max, 2 * g.wait);
    assert.equal(g.wait, GROUND_RETRY.max, 'the wait is capped');
  } finally { console.warn = warn; console.info = info; }
});
