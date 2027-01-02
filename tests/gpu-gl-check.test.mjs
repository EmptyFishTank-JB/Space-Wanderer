// gl.getError() waits for the GPU process: asked after every pass of every frame it was about a ninth of the frame at the
// survey helm (src/render/gpu/gl-check.js). What is checked here, on a stand-in card: a pass is asked for its first draws and
// no more; a new pass, a new key (a size, a part first drawn) and a found error ask again; a lost card is still told at once;
// and no pass of the flight asks on its own any more.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { glError, setGlCheck, resetGlCheck, drainGl, glCheckStats, GL_CHECK_DRAWS } from '../src/render/gpu/gl-check.js';
import { GpuFrame } from '../src/render/gpu/frame.js';

const card = () => {
  const s = { asked: 0, errors: [], lost: false };
  s.gl = { NO_ERROR: 0, getError: () => { s.asked++; return s.errors.shift() || 0; }, isContextLost: () => s.lost };
  return s;
};

test('a pass is asked for its first draws, then not at all', () => {
  resetGlCheck(); setGlCheck(false);
  const c = card(), pass = {};
  for (let i = 0; i < 200; i++) assert.equal(glError(pass, c.gl, '320x180'), 0);
  assert.equal(c.asked, GL_CHECK_DRAWS);
  assert.deepEqual(glCheckStats, { asked: GL_CHECK_DRAWS, skipped: 200 - GL_CHECK_DRAWS });
  setGlCheck(null);
});

test('a new pass, a new size or part, and ?glcheck=1 (setGlCheck) ask again', () => {
  resetGlCheck(); setGlCheck(false);
  const c = card(), pass = {};
  const draw = (p, k, n) => { for (let i = 0; i < n; i++) glError(p, c.gl, k); };
  draw(pass, '320x180', 50); draw(pass, '640x360', 50); draw(pass, '320x180', 50); draw({}, '320x180', 50);
  assert.equal(c.asked, 3 * GL_CHECK_DRAWS);
  setGlCheck(true); draw(pass, '320x180', 20);
  assert.equal(c.asked, 3 * GL_CHECK_DRAWS + 20);
  setGlCheck(null);
});

test('an error found is handed back and the pass stays checked; an error in a later draw is left for the next check', () => {
  resetGlCheck(); setGlCheck(false);
  const c = card(), pass = {};
  c.errors.push(1282);
  assert.equal(glError(pass, c.gl), 1282);
  for (let i = 0; i < 100; i++) glError(pass, c.gl);
  assert.equal(c.asked, 2 + GL_CHECK_DRAWS, 'the count starts again after an error'); // (2, not 1: a found error now drains the flags left with it, one more ask: gl-check.js, docs/engine/gl-probe.md)
  c.errors.push(1281);
  drainGl(c.gl);
  assert.equal(c.errors.length, 0, 'drained before a one-time check');
  setGlCheck(null);
});

test('a lost card is told without asking, however long the pass has run', () => {
  resetGlCheck(); setGlCheck(false);
  const c = card(), pass = {};
  for (let i = 0; i < 40; i++) glError(pass, c.gl);
  c.lost = true;
  const n = c.asked;
  assert.equal(glError(pass, c.gl), 0x9242);
  assert.equal(c.asked, n);
  setGlCheck(null);
});

/** A stand-in card for the frame: enough of WebGL2 for a readback. */
function frameCard() {
  const s = { asked: 0, lost: false, err: 0 };
  s.gl = new Proxy({ NO_ERROR: 0, FRAMEBUFFER_COMPLETE: 5 }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'getError') return () => { s.asked++; return s.err; };
      if (k === 'isContextLost') return () => s.lost;
      if (k === 'checkFramebufferStatus') return () => 5;
      return () => ({});
    },
  });
  return s;
}

test('the frame\'s readback stops asking after its first ones, and a lost card still poisons the frame', () => {
  resetGlCheck(); setGlCheck(false);
  const c = frameCard(), F = new GpuFrame(c.gl, 'float'), R = { w: 4, h: 4, buf: new ArrayBuffer(64), depth: new Float32Array(16) };
  F.size(4, 4);
  for (let i = 0; i < 30; i++) { F.where = 'gpu'; assert.equal(F.toCpu(R), true); }
  assert.equal(c.asked, GL_CHECK_DRAWS);
  c.lost = true; F.where = 'gpu';
  assert.equal(F.toCpu(R), false);
  assert.equal(F.poisoned, true);
  setGlCheck(null);
});

test('no flight pass or the frame asks the card after a draw on its own: they go through glError', () => {
  // (the ones left are one-time: a shader tried or an atlas allocated)
  const once = { 'gpu-air-draw.js': 1, 'gpu-under-draw.js': 1, 'gpu-rings-draw.js': 1, 'gpu-models-draw.js': 2 };
  for (const f of fs.readdirSync(new URL('../src/flight/', import.meta.url))) {
    if (!/^gpu-.*-draw\.js$/.test(f)) continue;
    const src = fs.readFileSync(new URL(`../src/flight/${f}`, import.meta.url), 'utf8');
    assert.equal((src.match(/getError\(\)/g) || []).length, once[f] || 0, f);
  }
  assert.ok(!fs.readFileSync(new URL('../src/render/gpu/frame.js', import.meta.url), 'utf8').includes('getError()'));
});
