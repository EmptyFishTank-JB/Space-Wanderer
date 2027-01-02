// Uploads to the card spread over frames (docs/engine/arrival-hitch.md). A big texture or buffer sent whole in one frame (the station's models: a
// 24 MB poly table, 85 MB of atlas textures, an 11 MB vertex buffer, all in the first frame the station is drawn) is a long frame: the driver copies
// every byte before the call returns. Here such an upload is a job, cut into chunks (whole rows of a texture, a run of a buffer's bytes) and sent a few
// megabytes a frame, the most urgent job first (a lower `priority`, then the order they came in). Its owner draws from it only once it is done
// (ready(key)): until then it draws what it had (a lower level of detail, a stand-in) or nothing that is half sent. When it is wanted at once (the
// resource must be drawn this frame and there is nothing else to draw), finish(key) sends the rest now: the old behavior, never worse than before.
//
// One queue per WebGL2 context (queueOf(gl)); every frame's budget starts afresh at uploadFrame() (src/render/app.js, once a frame), and each owner's
// pump() (or the next owner's) spends what is left of it. The queue allocates nothing on the card: the owner makes the storage (texStorage2D,
// bufferData with a size) and hands the queue the bytes that go in it. Bindings: the queue binds a texture on the active unit and unbinds it after (TEXTURE_2D
// or TEXTURE_2D_ARRAY / TEXTURE_3D: null), and sends buffers through COPY_WRITE_BUFFER (no vertex array's state touched); UNPACK_ALIGNMENT is set to 1 for a
// chunk and put back to 4.
// Pure apart from the gl it is given (any object with the WebGL2 calls it makes): tests run it on a stand-in.

/** The knobs: bytes a frame across every queue (6 MB: ~1-2 ms of driver copying on a desktop card), the most a chunk holds, and the ms a frame may spend in the calls (a second limit, with a clock). */
export const UPLOAD = { budgetBytes: 6 << 20, chunkBytes: 1 << 20, budgetMs: 3 };

const queues = new Set();
let frameNo = 0;
/** A new frame: every queue's budget starts afresh (src/render/app.js calls it once a frame). */
export function uploadFrame() { frameNo++; }
/** The frame count uploadFrame has reached (tests). */
export const uploadFrameNo = () => frameNo;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const GL = { TEXTURE_2D: 0x0de1, TEXTURE_3D: 0x806f, TEXTURE_2D_ARRAY: 0x8c1a, COPY_WRITE_BUFFER: 0x8f37, UNPACK_ALIGNMENT: 0x0cf5 };

/**
 * A queue of uploads for one context. o: { budgetBytes, chunkBytes, budgetMs, clock () => ms }. Jobs: texture2D, texture3D, buffer. Each has a key (any
 * value; a second job with the same key replaces the first, which is dropped unsent), a priority (lower first) and an onDone called once its last chunk is in.
 */
export class UploadQueue {
  constructor(o = {}) {
    this.budgetBytes = o.budgetBytes ?? UPLOAD.budgetBytes;
    this.chunkBytes = o.chunkBytes ?? UPLOAD.chunkBytes;
    this.budgetMs = o.budgetMs ?? UPLOAD.budgetMs;
    this.clock = o.clock || now;
    this.jobs = []; this.byKey = new Map(); this.seq = 0;
    this.frame = -1; this.spent = 0; this.spentMs = 0;
    /** Totals: bytes sent, chunks, jobs done, finished early (finish), frames that pumped, the most bytes one frame sent. */
    this.stats = { bytes: 0, chunks: 0, done: 0, finished: 0, frames: 0, maxFrameBytes: 0 };
    this.late = [];
  }
  /**
   * A region of a 2D texture: rows y..y+h of columns x..x+w, from `data` (a typed array, rows tight from the region's first row, bottom up as GL reads
   * them). job: { key, tex, target (TEXTURE_2D), level (0), x (0), y (0), w, h, format, type, data, priority (0), onDone }.
   */
  texture2D(gl, j) { return this.add(gl, { kind: 'tex2d', target: GL.TEXTURE_2D, level: 0, x: 0, y: 0, priority: 0, ...j, d: 1, z: 0, rows: j.h, done: 0 }); }
  /** A region of a 3D texture or a texture array: d layers from z, each w x h, sent a few rows (or layers) at a time. job: as texture2D's with z (0), d, target (TEXTURE_2D_ARRAY). */
  texture3D(gl, j) { return this.add(gl, { kind: 'tex3d', target: GL.TEXTURE_2D_ARRAY, level: 0, x: 0, y: 0, z: 0, priority: 0, ...j, rows: j.h * j.d, done: 0 }); }
  /**
   * A level of a compressed 2D texture (BC7, S3TC, ETC2, ASTC: src/render/gpu/ktx2.js), sent a row of blocks at a time. job: { key, tex, level (0), x (0), y (0), w, h,
   * format (the compressed internal format), block (texels a side, 4), blockBytes, data (the level's blocks, rows of blocks top down as GL reads them), priority, onDone }.
   */
  compressed2D(gl, j) { const block = j.block || 4; return this.add(gl, { kind: 'ctex', target: GL.TEXTURE_2D, level: 0, x: 0, y: 0, priority: 0, ...j, block, d: 1, z: 0, rows: Math.ceil(j.h / block), done: 0 }); }
  /** Bytes into a buffer from `offset` (bytes). job: { key, buf, offset (0), data (a typed array), priority (0), onDone }. */
  buffer(gl, j) { return this.add(gl, { kind: 'buf', offset: 0, priority: 0, ...j, rows: j.data.length, done: 0 }); }

  add(gl, job) {
    const bpe = job.data.BYTES_PER_ELEMENT || 1;
    job.gl = gl;
    if (job.kind === 'buf') { job.rowElems = 1; job.rowBytes = bpe; }
    else { job.rowElems = job.data.length / job.rows; job.rowBytes = job.rowElems * bpe; if (!Number.isInteger(job.rowElems)) throw new Error(`upload ${String(job.key)}: ${job.data.length} values do not make ${job.rows} whole rows`); }
    job.seq = this.seq++;
    if (this.byKey.has(job.key)) this.cancel(job.key);
    this.byKey.set(job.key, job);
    // (kept sorted: priority, then first come)
    let i = this.jobs.length;
    while (i > 0 && (this.jobs[i - 1].priority > job.priority)) i--;
    this.jobs.splice(i, 0, job);
    queues.add(this);
    return job;
  }
  /** Whether nothing is waiting under `key` (done, never queued, or cancelled): the owner may draw from it. */
  ready(key) { return !this.byKey.has(key); }
  /** Whether `key` is still waiting. */
  waiting(key) { return this.byKey.has(key); }
  /** The share of `key` sent (1 once done or not queued). */
  progress(key) { const j = this.byKey.get(key); return j ? j.done / j.rows : 1; }
  /** Jobs waiting, and their bytes not yet sent. */
  get pending() { return this.jobs.length; }
  get pendingBytes() { return this.jobs.reduce((a, j) => a + (j.rows - j.done) * j.rowBytes, 0); }
  /** A job let go unsent (its resource dropped). */
  cancel(key) { const j = this.byKey.get(key); if (!j) return false; this.byKey.delete(key); const i = this.jobs.indexOf(j); if (i >= 0) this.jobs.splice(i, 1); return true; }
  /** Everything waiting let go (the context lost). */
  clear() { this.jobs.length = 0; this.byKey.clear(); }

  /** One chunk of a job: up to `maxRows` rows (or bytes) from where it got to. Returns the bytes sent. */
  chunk(job, maxRows) {
    const gl = job.gl, n = Math.max(1, Math.min(job.rows - job.done, maxRows)), r0 = job.done;
    if (job.kind === 'ctex') {
      // (whole rows of blocks: a chunk's height is a multiple of the block but at the level's last row)
      const y0 = r0 * job.block, hh = Math.min(job.h - y0, n * job.block);
      gl.bindTexture(job.target, job.tex);
      gl.compressedTexSubImage2D(job.target, job.level, job.x, job.y + y0, job.w, hh, job.format, job.data.subarray(r0 * job.rowBytes, (r0 + n) * job.rowBytes));
      gl.bindTexture(job.target, null);
      job.done += n;
      return n * job.rowBytes;
    }
    if (job.kind === 'buf') {
      gl.bindBuffer(GL.COPY_WRITE_BUFFER, job.buf);
      gl.bufferSubData(GL.COPY_WRITE_BUFFER, job.offset + r0 * job.rowBytes, job.data, r0, n);
      gl.bindBuffer(GL.COPY_WRITE_BUFFER, null);
    } else {
      gl.bindTexture(job.target, job.tex);
      gl.pixelStorei(GL.UNPACK_ALIGNMENT, 1);
      if (job.kind === 'tex2d') gl.texSubImage2D(job.target, job.level, job.x, job.y + r0, job.w, n, job.format, job.type, job.data, r0 * job.rowElems);
      else {
        // (rows within one layer at a time: a chunk never spans two layers)
        const layer = Math.floor(r0 / job.h), row = r0 % job.h, m = Math.min(n, job.h - row);
        gl.texSubImage3D(job.target, job.level, job.x, job.y + row, job.z + layer, job.w, m, 1, job.format, job.type, job.data, r0 * job.rowElems);
        job.done += m;
        gl.pixelStorei(GL.UNPACK_ALIGNMENT, 4);
        gl.bindTexture(job.target, null);
        return m * job.rowBytes;
      }
      gl.pixelStorei(GL.UNPACK_ALIGNMENT, 4);
      gl.bindTexture(job.target, null);
    }
    job.done += n;
    return n * job.rowBytes;
  }
  /** A job's last chunk in: off the queue, its onDone called. */
  retire(job) {
    const i = this.jobs.indexOf(job); if (i >= 0) this.jobs.splice(i, 1);
    if (this.byKey.get(job.key) === job) this.byKey.delete(job.key);
    this.stats.done++;
    if (job.onDone) job.onDone(job);
  }
  /**
   * This frame's share: chunks from the most urgent job on, until the frame's bytes (budgetBytes, less what an earlier pump this frame sent) or its ms are
   * spent; at least one chunk a frame while anything waits, so a job always moves. o: { budgetBytes, frame } (frame: the frame's number, default uploadFrame's).
   * Returns { bytes, chunks, done }.
   */
  pump(o = {}) {
    const fr = o.frame ?? (frameNo || this.frame + 1); // (a page that never calls uploadFrame: each pump is a frame of its own)
    if (fr !== this.frame) { this.frame = fr; this.spent = 0; this.spentMs = 0; this.stats.frames++; }
    const budget = o.budgetBytes ?? this.budgetBytes, out = { bytes: 0, chunks: 0, done: 0 };
    const t0 = this.clock(), ms0 = this.spentMs;
    while (this.jobs.length) {
      if ((this.spent >= budget || this.spentMs >= this.budgetMs) && this.spent > 0) break; // (nothing sent yet this frame: one chunk goes regardless)
      const job = this.jobs[0], rows = Math.floor(Math.min(this.chunkBytes, budget - this.spent) / job.rowBytes);
      if (rows < 1 && this.spent > 0) break; // (less than a row of the budget left: the next frame; only a frame's first chunk may go over it)
      const b = this.chunk(job, Math.max(1, rows));
      this.spent += b; out.bytes += b; out.chunks++;
      this.spentMs = ms0 + this.clock() - t0;
      if (job.done >= job.rows) { this.retire(job); out.done++; }
    }
    this.stats.bytes += out.bytes; this.stats.chunks += out.chunks;
    this.stats.maxFrameBytes = Math.max(this.stats.maxFrameBytes, this.spent);
    return out;
  }
  /** `key` sent whole now (it is wanted this frame): true if it was waiting. Counted (stats.finished): a prefetch that came too late. */
  finish(key) {
    const job = this.byKey.get(key);
    if (!job) return false;
    const left = (job.rows - job.done) * job.rowBytes;
    while (job.done < job.rows) this.chunk(job, job.rows);
    this.stats.finished++;
    this.late.push({ key: String(key), bytes: left }); if (this.late.length > 16) this.late.shift(); // (the last few finished early, for the diagnostics: a prefetch that came too late)
    this.retire(job);
    return true;
  }
  /** Everything sent now. */
  flush() { for (const j of [...this.jobs]) this.finish(j.key); }
}

const byGl = new WeakMap();
/** The context's queue (made the first time it's asked for). */
export function queueOf(gl, o) {
  let q = byGl.get(gl);
  if (!q) {
    for (const old of queues) if (old.gl && old.gl.isContextLost && old.gl.isContextLost()) { old.clear(); queues.delete(old); } // (a lost card's queue let go, with the bytes it held)
    q = new UploadQueue(o); q.gl = gl; byGl.set(gl, q);
  }
  return q;
}
/** Every queue's numbers, for the diagnostics and the tools: { pending, pendingBytes, ...stats } summed. */
export function uploadStats() {
  const s = { pending: 0, pendingBytes: 0, bytes: 0, chunks: 0, done: 0, finished: 0, maxFrameBytes: 0 };
  for (const q of queues) { s.pending += q.pending; s.pendingBytes += q.pendingBytes; s.bytes += q.stats.bytes; s.chunks += q.stats.chunks; s.done += q.stats.done; s.finished += q.stats.finished; s.maxFrameBytes = Math.max(s.maxFrameBytes, q.stats.maxFrameBytes); }
  return s;
}
