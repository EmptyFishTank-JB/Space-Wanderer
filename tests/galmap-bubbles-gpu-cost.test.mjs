// What the map's bubbles cost the card each frame (the benchmark's user found the card's map several times slower than the
// processor's): the textures' storage is made once and written into, not made afresh every picture; and the shader's smooth-union
// march works over the group's live members and keeps the crossings' dear work for after the steps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuBubbles, SAMPLERS } from '../src/render/gpu/bubbles-gl.js';
import { BUBBLES_FS } from '../src/render/gpu/bubbles-glsl.js';

function fakeGl() {
  const calls = [];
  const gl = new Proxy({ TEXTURE0: 100, TEXTURE_2D: 1, R32F: 2, RGBA32F: 3, RED: 4, RGBA: 5, FLOAT: 6, UNPACK_ALIGNMENT: 7, TEXTURE_MIN_FILTER: 8, TEXTURE_MAG_FILTER: 9, TEXTURE_WRAP_S: 10, TEXTURE_WRAP_T: 11, NEAREST: 12, CLAMP_TO_EDGE: 13 }, {
    get(t, k) { if (k in t) return t[k]; return (...a) => { calls.push([k, ...a]); return k === 'createTexture' ? { id: calls.length } : undefined; }; },
  });
  return { gl, calls, count: (n) => calls.filter((c) => c[0] === n).length };
}
const tex = (rows, ch = 4) => ({ w: 1024, h: rows, ch, data: new Float32Array(1024 * rows * ch) });

test('the packed textures are made once and written into: no texture made afresh each picture', () => {
  const g = fakeGl(), b = Object.create(GpuBubbles.prototype);
  b.gl = g.gl; b.tex = {}; b.store = {};
  b.upload('uSph', tex(3)); b.upload('uSph', tex(3)); b.upload('uSph', tex(2));
  assert.equal(g.count('texStorage2D'), 1, 'one storage for the first picture');
  assert.equal(g.count('texImage2D'), 0, 'the storage is never remade by texImage2D');
  assert.equal(g.count('texSubImage2D'), 3, 'each picture written into it');
  assert.equal(g.count('texParameteri'), 4, 'the sampling set once, with the storage');
  assert.equal(g.count('deleteTexture'), 0);
  b.upload('uSph', tex(5));
  assert.equal(g.count('texStorage2D'), 2, 'a picture with more rows than any before makes a larger storage');
  assert.equal(g.count('deleteTexture'), 1, 'and the smaller one is let go');
  b.upload('uSph', tex(4));
  assert.equal(g.count('texStorage2D'), 2, 'rows within the larger storage fit it (the shader reads texels by place)');
  b.upload('uIdx', tex(2, 1));
  const st = g.calls.filter((c) => c[0] === 'texStorage2D');
  assert.equal(st[st.length - 1][3], 2, 'a single channel texture is R32F');
  assert.ok(SAMPLERS.uSph !== undefined);
});

test('the shader marches a group over its live members, and works the crossings together', () => {
  for (const s of ['void groupLive(', 'void groupSort(', 'void crossings(', 'int gOrd[MAXG], gAct[MAXG], gLv[MAXG]', 'if (np == NB) {', 'float groupField(', 'void marchGroup(']) assert.ok(BUBBLES_FS.includes(s), s);
  const field = BUBBLES_FS.slice(BUBBLES_FS.indexOf('float groupField('), BUBBLES_FS.indexOf('const int FEW'));
  assert.doesNotMatch(field, /q >= nm/, 'the field loops over the live members, not the whole group');
  const march = BUBBLES_FS.slice(BUBBLES_FS.indexOf('void marchGroup('), BUBBLES_FS.indexOf('void main() {\n  outColor'));
  assert.doesNotMatch(march, /addHit\(/, 'the march only notes its crossings: the layers are made in crossings()');
});
