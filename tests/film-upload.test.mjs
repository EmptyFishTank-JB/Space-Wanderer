// The film look's source on the card (src/render/gpu/post-gl.js filmLook): the picture is sent up once a frame from its canvas,
// not at all where the canvas still holds just what the card's own frame put there (card-picture.js: its texture is read
// instead), and once only for a held picture. Checked on a stand-in card and stand-in canvases.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuPost } from '../src/render/gpu/post-gl.js';
import { GpuFrame } from '../src/render/gpu/frame.js';
import { noteCardPicture, forgetCardPicture, cardPictureOf } from '../src/render/gpu/card-picture.js';

function standIn() {
  const calls = [];
  const gl = new Proxy({ NO_ERROR: 0, FRAMEBUFFER_COMPLETE: 5 }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'checkFramebufferStatus') return () => 5;
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return () => true;
      return (...a) => { calls.push([String(k), a]); return { id: calls.length }; };
    },
  });
  return { gl, calls };
}
/** A canvas and its 2D context: the draws counted, nothing drawn. */
function canvas(w = 320, h = 180) {
  const c = { width: w, height: h, drawn: 0 }, ctx = { canvas: c };
  for (const n of ['drawImage', 'fillRect', 'clearRect', 'fill', 'stroke', 'fillText', 'strokeText', 'putImageData', 'strokeRect']) ctx[n] = () => { c.drawn++; };
  return { c, ctx };
}
const setup = () => {
  const s = standIn(), dev = { gl: s.gl, generation: 1, zMode: 'float', canvas: { width: 0, height: 0 } };
  const X = new GpuPost(dev), F = new GpuFrame(s.gl, 'float');
  F.size(320, 180);
  s.calls.length = 0;
  const P = { mw: 640, mh: 360, ca: 0.001, grain: 0.02, vignette: 0.3, filter: 'pixel', t: 1 };
  const uploads = () => s.calls.filter(([n]) => n === 'texSubImage2D' || n === 'texImage2D');
  const bound = () => s.calls.filter(([n, a]) => n === 'bindTexture' && a[1] !== null).map(([, a]) => a[1]);
  return { X, F, P, s, uploads, bound };
};

test('a canvas the processor drew is sent up once a frame', () => {
  const { X, P, uploads } = setup(), { c } = canvas();
  for (let i = 0; i < 3; i++) X.filmLook(c, P);
  assert.equal(uploads().length, 3);
  assert.equal(uploads()[0][1].at(-1), c);
  assert.deepEqual(X.filmFrom, { card: 0, upload: 3, kept: 0 });
});

test('where the canvas is still the card\'s picture the frame\'s own texture is read: nothing is sent up and nothing read back', () => {
  const { X, F, P, s, uploads, bound } = setup(), { c, ctx } = canvas();
  ctx.drawImage({}, 0, 0);
  noteCardPicture(ctx, F, 1);
  X.filmLook(c, P);
  assert.equal(uploads().length, 0);
  assert.ok(bound().includes(F.read().color));
  assert.ok(!s.calls.some(([n]) => n === 'readPixels'));
  assert.deepEqual(X.filmFrom, { card: 1, upload: 0, kept: 0 });
});

test('any draw on the canvas after it, a resize, a new frame or a new card: the canvas is uploaded as before', () => {
  const { X, F, P, uploads } = setup();
  for (const name of ['drawImage', 'fillRect', 'putImageData', 'fillText', 'fill', 'stroke', 'clearRect']) {
    const { c, ctx } = canvas();
    noteCardPicture(ctx, F, 1);
    assert.ok(cardPictureOf(c, 1), name);
    ctx[name]();
    assert.equal(cardPictureOf(c, 1), null, name);
    assert.equal(c.drawn, 1, `${name} still draws`);
  }
  const { c, ctx } = canvas();
  noteCardPicture(ctx, F, 1);
  assert.equal(cardPictureOf(c, 2), null, 'another generation of the card');
  c.width = 640;
  assert.equal(cardPictureOf(c, 1), null, 'resized');
  c.width = 320;
  F.cur = 1 - F.cur;
  assert.equal(cardPictureOf(c, 1), null, 'the frame has moved on');
  F.cur = 1 - F.cur;
  forgetCardPicture();
  assert.equal(cardPictureOf(c, 1), null, 'the frame is being drawn again');
  X.filmLook(c, P);
  assert.equal(uploads().length, 1);
});

test('a canvas of another size from the frame is never taken for its picture', () => {
  const { F } = setup(), { c, ctx } = canvas(640, 360);
  noteCardPicture(ctx, F, 1);
  assert.equal(cardPictureOf(c, 1), null);
});

test('a held picture is sent up once, again when it is kept anew or its size changes', () => {
  const { X, P, uploads } = setup(), { c } = canvas(), other = canvas().c;
  for (let i = 0; i < 4; i++) X.filmLook(c, { ...P, stamp: 1 });
  assert.equal(uploads().length, 1);
  X.filmLook(c, { ...P, stamp: 2 });
  assert.equal(uploads().length, 2);
  X.filmLook(other, { ...P, stamp: 2 });
  assert.equal(uploads().length, 3, 'another canvas');
  X.filmLook(other, P);
  X.filmLook(other, P);
  assert.equal(uploads().length, 5, 'with no stamp, every frame');
  other.width = 640;
  X.filmLook(other, { ...P, stamp: 2 });
  assert.equal(uploads().length, 6);
  assert.deepEqual(X.filmFrom, { card: 0, upload: 6, kept: 3 });
});
