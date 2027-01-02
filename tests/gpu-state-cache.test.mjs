// The context's state cache (src/render/gpu/state-cache.js; docs/engine/gpu-frame-map.md): a call that changes nothing is left out, every other call goes through in its order, deleting a bound
// object forgets it, a lost context forgets everything, and the cache can be turned off. Also: the card's and the map's contexts both get it (context.js, mapgl.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cacheGl, ENGINE, setEngine, cacheCounts, dropShadow } from '../src/render/gpu/state-cache.js';

const NAMES = ['useProgram', 'activeTexture', 'bindTexture', 'bindFramebuffer', 'bindVertexArray', 'bindBuffer', 'deleteTexture', 'deleteFramebuffer', 'deleteVertexArray', 'deleteBuffer', 'deleteProgram',
  'enable', 'disable', 'viewport', 'scissor', 'blendFunc', 'blendFuncSeparate', 'blendEquation', 'blendEquationSeparate', 'blendColor', 'depthFunc', 'depthMask', 'colorMask', 'cullFace', 'frontFace',
  'clearColor', 'clearDepth', 'polygonOffset', 'drawBuffers', 'readBuffer', 'pixelStorei', 'drawArrays', 'texParameteri', 'getParameter'];
function fakeGl() {
  const log = [], listeners = {};
  const gl = { log, canvas: { addEventListener: (k, f) => { (listeners[k] ||= []).push(f); } }, fire: (k) => (listeners[k] || []).forEach((f) => f()) };
  for (const n of NAMES) gl[n] = (...a) => { log.push([n, ...a]); };
  return gl;
}
const T0 = 0x84C0, TEX2D = 0x0DE1, FB = 0x8D40, DRAW = 0x8CA9, READ = 0x8CA8, ABUF = 0x8892, EBUF = 0x8893, BLEND = 0x0BE2;

test('a call that changes nothing is left out; one that changes something goes through', () => {
  const gl = cacheGl(fakeGl()), p = {}, q = {};
  gl.useProgram(p); gl.useProgram(p); gl.useProgram(q); gl.useProgram(p);
  assert.deepEqual(gl.log.map((x) => x[1] === p ? 'p' : 'q'), ['p', 'q', 'p']);
  assert.equal(cacheCounts(gl).skipped, 1);
});

test('textures are kept per unit and target, and an unknown unit is never skipped', () => {
  const gl = cacheGl(fakeGl()), a = {}, b = {};
  gl.bindTexture(TEX2D, a); gl.bindTexture(TEX2D, a); // (no activeTexture yet: unit unknown, both go)
  gl.activeTexture(T0); gl.bindTexture(TEX2D, a); gl.bindTexture(TEX2D, a);
  gl.activeTexture(T0 + 1); gl.bindTexture(TEX2D, a);
  gl.activeTexture(T0); gl.bindTexture(TEX2D, a); gl.bindTexture(TEX2D, b);
  assert.deepEqual(gl.log.map((x) => x[0] + (x[2] === a ? 'A' : x[2] === b ? 'B' : x[1] - T0)), ['bindTextureA', 'bindTextureA', 'activeTexture0', 'bindTextureA', 'activeTexture1', 'bindTextureA', 'activeTexture0', 'bindTextureB']);
});

test('framebuffers: FRAMEBUFFER sets both, draw and read apart, deleting a bound one unbinds it', () => {
  const gl = cacheGl(fakeGl()), f = {}, g = {};
  gl.bindFramebuffer(FB, f); gl.bindFramebuffer(DRAW, f); gl.bindFramebuffer(READ, f); // (2 and 3 skipped)
  gl.bindFramebuffer(READ, g); gl.bindFramebuffer(FB, f); // (FB: the read side changes, so it goes)
  gl.deleteFramebuffer(f); gl.bindFramebuffer(FB, null); // (deleted while bound: GL bound null, the shadow too: skipped)
  assert.deepEqual(gl.log.filter((x) => x[0] === 'bindFramebuffer').length, 3);
  assert.equal(gl.log.filter((x) => x[0] === 'deleteFramebuffer').length, 1);
});

test('the element buffer is the vertex array\'s state: never skipped; the array buffer is', () => {
  const gl = cacheGl(fakeGl()), b = {};
  gl.bindBuffer(EBUF, b); gl.bindBuffer(EBUF, b); gl.bindBuffer(ABUF, b); gl.bindBuffer(ABUF, b);
  assert.equal(gl.log.length, 3);
  gl.deleteBuffer(b); gl.bindBuffer(ABUF, b); // (deleted: forgotten)
  assert.equal(gl.log.filter((x) => x[0] === 'bindBuffer').length, 4);
});

test('blendFunc and blendFuncSeparate share their state, as do the blend equations', () => {
  const gl = cacheGl(fakeGl());
  gl.blendFunc(1, 0); gl.blendFuncSeparate(1, 0, 1, 0); gl.blendFuncSeparate(1, 0, 0, 1); gl.blendFunc(1, 0);
  gl.blendEquation(0x8006); gl.blendEquationSeparate(0x8006, 0x8006);
  assert.deepEqual(gl.log.map((x) => x[0]), ['blendFunc', 'blendFuncSeparate', 'blendFunc', 'blendEquation']);
});

test('enable, disable, viewport, scissor, masks', () => {
  const gl = cacheGl(fakeGl());
  gl.enable(BLEND); gl.enable(BLEND); gl.disable(BLEND); gl.disable(BLEND);
  gl.viewport(0, 0, 320, 180); gl.viewport(0, 0, 320, 180); gl.viewport(0, 0, 160, 90);
  gl.colorMask(true, true, true, true); gl.colorMask(true, true, true, true); gl.depthMask(false); gl.depthMask(false);
  assert.deepEqual(gl.log.map((x) => x[0]), ['enable', 'disable', 'viewport', 'viewport', 'colorMask', 'depthMask']);
});

test('drawBuffers and readBuffer are kept per framebuffer', () => {
  const gl = cacheGl(fakeGl()), f = {}, g = {};
  gl.bindFramebuffer(FB, f); gl.drawBuffers([1, 2]); gl.drawBuffers([1, 2]);
  gl.bindFramebuffer(FB, g); gl.drawBuffers([1, 2]); // (another framebuffer: its own state, goes)
  gl.bindFramebuffer(FB, f); gl.drawBuffers([1, 2]); // (f still has them: skipped)
  gl.readBuffer(5); gl.readBuffer(5);
  assert.equal(gl.log.filter((x) => x[0] === 'drawBuffers').length, 2);
  assert.equal(gl.log.filter((x) => x[0] === 'readBuffer').length, 1);
});

test('a lost context, dropShadow and the switch off: every call goes through', () => {
  const gl = cacheGl(fakeGl()), p = {};
  gl.useProgram(p); gl.fire('webglcontextrestored'); gl.useProgram(p);
  gl.enable(BLEND); dropShadow(gl); gl.enable(BLEND);
  setEngine(false, 'cache');
  try { gl.useProgram(p); gl.useProgram(p); } finally { setEngine(true, 'cache'); }
  gl.useProgram(p); // (the shadow was kept while off: still p, skipped)
  assert.equal(ENGINE.cache, true);
  assert.deepEqual(gl.log.map((x) => x[0]), ['useProgram', 'useProgram', 'enable', 'enable', 'useProgram', 'useProgram']);
});

test('the card\'s and the map\'s contexts are cached', () => {
  for (const f of ['src/render/gpu/context.js', 'src/render/gpu/mapgl.js']) assert.match(fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /cacheGl\(gl\)/, f);
});

test('a unit let go is held until a draw needs it, and dropped when the unit is bound again first', () => {
  const gl = cacheGl(fakeGl()), c = {}, z = {}, a = {}, b = {};
  const pass = (inA) => { gl.activeTexture(T0); gl.bindTexture(TEX2D, c); gl.activeTexture(T0 + 1); gl.bindTexture(TEX2D, z); gl.activeTexture(T0 + 2); gl.bindTexture(TEX2D, inA); gl.drawArrays(4, 0, 3); for (const u of [0, 1, 2]) { gl.activeTexture(T0 + u); gl.bindTexture(TEX2D, null); } };
  pass(a); const first = gl.log.length;
  pass(b); // (c and z stay: the held unbinds dropped, nothing sent for them; the third unit takes b)
  const second = gl.log.slice(first);
  assert.deepEqual(second.filter((x) => x[0] === 'bindTexture').map((x) => x[2] === b ? 'b' : x[2]), ['b']);
  // (at every draw, the units hold what was asked: replay the log)
  const units = new Map(); let unit = null; const seen = [];
  for (const [n, x, y] of gl.log) { if (n === 'activeTexture') unit = x; else if (n === 'bindTexture') units.set(unit, y); else if (n === 'drawArrays') seen.push([units.get(T0), units.get(T0 + 1), units.get(T0 + 2)]); }
  assert.deepEqual(seen, [[c, z, a], [c, z, b]]);
  // (a draw with nothing bound again: the held unbinds made real first; the active unit is the code's again before anything that depends on it)
  gl.activeTexture(T0 + 5); gl.drawArrays(4, 0, 3);
  for (const [n, x, y] of gl.log.slice(-8)) { if (n === 'activeTexture') unit = x; else if (n === 'bindTexture') units.set(unit, y); }
  assert.deepEqual([units.get(T0), units.get(T0 + 1), units.get(T0 + 2)], [null, null, null]);
  gl.texParameteri(TEX2D, 0x2801, 0x2600);
  assert.deepEqual(gl.log.filter((x) => x[0] === 'activeTexture').pop(), ['activeTexture', T0 + 5], 'synced before a call on the active unit');
});

test('the unbind switch off: every unbind goes at once', () => {
  const gl = cacheGl(fakeGl()), c = {};
  setEngine(false, 'unbind');
  try { gl.activeTexture(T0); gl.bindTexture(TEX2D, c); gl.bindTexture(TEX2D, null); gl.bindTexture(TEX2D, c); } finally { setEngine(true, 'unbind'); }
  assert.equal(gl.log.filter((x) => x[0] === 'bindTexture').length, 3);
});

test('the active unit is sent only when something depends on it', () => {
  const gl = cacheGl(fakeGl()), c = {};
  gl.activeTexture(T0); gl.bindTexture(TEX2D, c);
  gl.activeTexture(T0 + 3); gl.activeTexture(T0 + 4); gl.activeTexture(T0); gl.bindTexture(TEX2D, c); // (nothing changes: nothing sent)
  gl.activeTexture(T0 + 2); gl.drawArrays(4, 0, 3); // (a draw does not depend on the active unit)
  assert.deepEqual(gl.log.map((x) => x[0]), ['activeTexture', 'bindTexture', 'drawArrays']);
  gl.getParameter(0x84E0); // (asked: GL's unit is the code's first)
  assert.deepEqual(gl.log.slice(-2), [['activeTexture', T0 + 2], ['getParameter', 0x84E0]]);
});
