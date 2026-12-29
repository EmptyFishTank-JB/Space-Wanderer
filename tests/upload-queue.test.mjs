// The card's upload queue (src/render/gpu/upload-queue.js, docs/engine/arrival-hitch.md): big uploads cut into chunks and sent a few megabytes a frame,
// the most urgent first, on a stand-in for WebGL2 that records every call. What it must hold: a frame never sends more than its budget (but always one
// chunk while anything waits), jobs go by priority then first come, a texture's chunks are whole rows (a 3D texture's never span two layers) that add up
// to every byte exactly once in order, nothing is ready until its last chunk is in, finish() sends the rest at once, a replaced or cancelled job sends no more.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UploadQueue, queueOf, uploadFrame, uploadStats } from '../src/render/gpu/upload-queue.js';

/** A stand-in for the WebGL2 calls the queue makes: every upload recorded with its region and source offset, and the bindings. */
function fakeGl() {
  const calls = [], g = { calls, bound: {}, align: 4 };
  g.bindTexture = (t, x) => { g.bound[t] = x; };
  g.bindBuffer = (t, x) => { g.bound[t] = x; };
  g.pixelStorei = (k, v) => { if (k === 0x0cf5) g.align = v; };
  g.texSubImage2D = (target, level, x, y, w, h, format, type, data, off) => calls.push({ api: 'tex2d', tex: g.bound[target], y, h, w, off, n: h * (data.length / data.__rows), bytes: (h * data.byteLength) / data.__rows, align: g.align });
  g.texSubImage3D = (target, level, x, y, z, w, h, d, format, type, data, off) => calls.push({ api: 'tex3d', tex: g.bound[target], y, z, h, d, off, bytes: (h * data.byteLength) / data.__rows });
  g.bufferSubData = (target, dst, data, off, len) => calls.push({ api: 'buf', buf: g.bound[target], dst, off, len, bytes: len * data.BYTES_PER_ELEMENT });
  return g;
}
const rowsOf = (data, rows) => { data.__rows = rows; return data; };
const MB = 1 << 20;

test('upload queue: a frame sends no more than its budget, a big texture goes over several frames in whole rows, every row once and in order', () => {
  const gl = fakeGl(), q = new UploadQueue({ budgetBytes: 2 * MB, chunkBytes: MB, budgetMs: 1e9 });
  const rows = 1000, w = 1024, data = rowsOf(new Float32Array(rows * w * 4), rows); // (16 KB a row: 16 MB in all)
  q.texture2D(gl, { key: 't', tex: 'T', w, h: rows, format: 1, type: 2, data });
  let frames = 0;
  while (q.waiting('t')) {
    const before = gl.calls.length, r = q.pump({ frame: frames++ });
    const sent = gl.calls.slice(before).reduce((a, c) => a + c.bytes, 0);
    assert.ok(sent <= 2 * MB, `frame ${frames}: ${sent} bytes over the 2 MB budget`);
    assert.equal(sent, r.bytes);
    assert.ok(frames < 100);
  }
  assert.equal(frames, 8, '16 MB at 2 MB a frame');
  let y = 0;
  for (const c of gl.calls) {
    assert.equal(c.api, 'tex2d'); assert.equal(c.tex, 'T'); assert.equal(c.w, w);
    assert.equal(c.y, y, 'the next rows after the last'); assert.equal(c.off, y * w * 4, 'the source offset of its first row');
    assert.equal(c.align, 1, 'tight rows'); y += c.h;
  }
  assert.equal(y, rows, 'every row sent once');
  assert.equal(gl.align, 4, 'the unpack alignment put back');
  assert.equal(gl.bound[0x0de1], null, 'the texture unbound after');
});

test('upload queue: one chunk a frame goes even past the budget, so a job always moves; a second pump in the same frame spends what is left', () => {
  const gl = fakeGl(), q = new UploadQueue({ budgetBytes: 1000, chunkBytes: MB, budgetMs: 1e9 });
  const data = rowsOf(new Uint8Array(10 * 4096), 10); // (a row of 4 KB: over the whole budget)
  q.texture2D(gl, { key: 'a', tex: 'A', w: 1024, h: 10, format: 1, type: 2, data });
  assert.equal(q.pump({ frame: 1 }).chunks, 1, 'a row goes though it is over the budget');
  assert.equal(q.pump({ frame: 1 }).chunks, 0, 'the same frame again: its budget is spent');
  assert.equal(q.pump({ frame: 2 }).chunks, 1, 'the next frame: one more');
  const q2 = new UploadQueue({ budgetBytes: 3 * 4096, chunkBytes: 4096, budgetMs: 1e9 }), gl2 = fakeGl();
  q2.texture2D(gl2, { key: 'b', tex: 'B', w: 1024, h: 10, format: 1, type: 2, data });
  assert.equal(q2.pump({ frame: 1, budgetBytes: 4096 }).chunks, 1, 'a pump with a smaller share');
  assert.equal(q2.pump({ frame: 1 }).chunks, 2, 'the frame\'s budget less what the first pump sent');
});

test('upload queue: the most urgent job first (a lower priority), then first come; a job waits whole until its last chunk is in', () => {
  const gl = fakeGl(), q = new UploadQueue({ budgetBytes: 4096, chunkBytes: 4096, budgetMs: 1e9 });
  const mk = () => rowsOf(new Uint8Array(4 * 4096), 4);
  q.texture2D(gl, { key: 'late', tex: 'L', w: 1024, h: 4, format: 1, type: 2, data: mk(), priority: 5 });
  q.texture2D(gl, { key: 'first', tex: 'F', w: 1024, h: 4, format: 1, type: 2, data: mk(), priority: 0 });
  q.buffer(gl, { key: 'second', buf: 'B', data: new Float32Array(1024), priority: 0 });
  const done = [];
  for (let f = 0; f < 20 && q.pending; f++) {
    const r = q.pump({ frame: f });
    for (const k of ['first', 'second', 'late']) if (q.ready(k) && !done.includes(k)) done.push(k);
    if (q.waiting('first')) { assert.ok(q.progress('first') < 1); assert.equal(q.ready('first'), false, 'not ready while rows remain'); }
    void r;
  }
  assert.deepEqual(done, ['first', 'second', 'late']);
  assert.deepEqual([...new Set(gl.calls.map((c) => c.tex || c.buf))], ['F', 'B', 'L']);
  const b = gl.calls.find((c) => c.api === 'buf');
  assert.equal(b.dst, 0); assert.equal(b.len, 1024);
});

test('upload queue: a buffer in runs of bytes, each at its own offset, through COPY_WRITE_BUFFER', () => {
  const gl = fakeGl(), q = new UploadQueue({ budgetBytes: 1000, chunkBytes: 1000, budgetMs: 1e9 });
  const data = new Float32Array(1000);
  q.buffer(gl, { key: 'v', buf: 'V', offset: 64, data });
  for (let f = 0; q.pending; f++) q.pump({ frame: f });
  let el = 0;
  for (const c of gl.calls) { assert.equal(c.dst, 64 + el * 4); assert.equal(c.off, el); assert.ok(c.bytes <= 1000); el += c.len; }
  assert.equal(el, 1000);
  assert.equal(gl.bound[0x8f37], null, 'the copy target let go');
});

test('upload queue: a 3D texture\'s chunks stay within a layer', () => {
  const gl = fakeGl(), q = new UploadQueue({ budgetBytes: 7 * 256, chunkBytes: 7 * 256, budgetMs: 1e9 });
  const h = 10, d = 3, data = rowsOf(new Uint8Array(h * d * 256), h * d);
  q.texture3D(gl, { key: 'a', tex: 'A', w: 64, h, d, format: 1, type: 2, data });
  for (let f = 0; q.pending; f++) q.pump({ frame: f });
  const seen = new Set();
  for (const c of gl.calls) { assert.equal(c.d, 1); assert.ok(c.y + c.h <= h, 'within one layer'); for (let r = c.y; r < c.y + c.h; r++) { const k = `${c.z}:${r}`; assert.ok(!seen.has(k)); seen.add(k); } assert.equal(c.off, (c.z * h + c.y) * 256); }
  assert.equal(seen.size, h * d);
});

test('upload queue: finish() sends the rest now and counts it; cancel and a replaced key send nothing more; onDone once', () => {
  const gl = fakeGl(), q = new UploadQueue({ budgetBytes: 4096, chunkBytes: 4096, budgetMs: 1e9 });
  let doneN = 0;
  q.texture2D(gl, { key: 'k', tex: 'K', w: 1024, h: 8, format: 1, type: 2, data: rowsOf(new Uint8Array(8 * 4096), 8), onDone: () => doneN++ });
  q.pump({ frame: 1 });
  assert.equal(q.finish('k'), true);
  assert.equal(q.ready('k'), true); assert.equal(doneN, 1); assert.equal(q.stats.finished, 1);
  assert.equal(gl.calls.reduce((a, c) => a + c.h, 0), 8, 'all eight rows, once');
  assert.equal(q.finish('k'), false, 'nothing left');
  q.texture2D(gl, { key: 'x', tex: 'X1', w: 1024, h: 8, format: 1, type: 2, data: rowsOf(new Uint8Array(8 * 4096), 8) });
  q.texture2D(gl, { key: 'x', tex: 'X2', w: 1024, h: 8, format: 1, type: 2, data: rowsOf(new Uint8Array(8 * 4096), 8) });
  q.texture2D(gl, { key: 'gone', tex: 'G', w: 1024, h: 8, format: 1, type: 2, data: rowsOf(new Uint8Array(8 * 4096), 8) });
  assert.equal(q.cancel('gone'), true);
  for (let f = 2; q.pending; f++) q.pump({ frame: f });
  const texs = new Set(gl.calls.map((c) => c.tex));
  assert.ok(!texs.has('X1'), 'the replaced job sent nothing'); assert.ok(texs.has('X2')); assert.ok(!texs.has('G'), 'the cancelled one sent nothing');
  assert.throws(() => q.texture2D(gl, { key: 'bad', tex: 'B', w: 3, h: 7, format: 1, type: 2, data: new Uint8Array(50) }), /whole rows/);
});

test('upload queue: one queue a context; uploadFrame starts a new budget for every queue; the numbers sum up', () => {
  const gl = fakeGl(), q = queueOf(gl, { budgetBytes: 4096, chunkBytes: 4096, budgetMs: 1e9 });
  assert.equal(queueOf(gl), q);
  q.texture2D(gl, { key: 'a', tex: 'A', w: 1024, h: 4, format: 1, type: 2, data: rowsOf(new Uint8Array(4 * 4096), 4) });
  uploadFrame(); assert.equal(q.pump().chunks, 1); assert.equal(q.pump().chunks, 0, 'the same frame');
  uploadFrame(); assert.equal(q.pump().chunks, 1, 'a new frame');
  const s = uploadStats();
  assert.ok(s.pending >= 1 && s.pendingBytes >= 2 * 4096 && s.bytes >= 2 * 4096);
});

test('upload queue: the ms budget stops a frame (with a clock), after at least one chunk', () => {
  let t = 0;
  const gl = fakeGl(), q = new UploadQueue({ budgetBytes: 1e9, chunkBytes: 4096, budgetMs: 2, clock: () => t });
  const slow = gl.texSubImage2D; gl.texSubImage2D = (...a) => { t += 1.5; return slow(...a); };
  q.texture2D(gl, { key: 'a', tex: 'A', w: 1024, h: 10, format: 1, type: 2, data: rowsOf(new Uint8Array(10 * 4096), 10) });
  assert.equal(q.pump({ frame: 1 }).chunks, 2, '1.5 ms, then 3 ms: over the 2 ms');
  assert.equal(q.pump({ frame: 2 }).chunks, 2);
});
