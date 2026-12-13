// The benchmark's way of looking at a card (dev/benchmark.html): the GPU time of the frame from timer queries, and what the frame
// does to the card, counted: draw calls, readbacks, uploads, and the drawImage calls that put a card's canvas into a 2D context.
// Pure of the page (it takes the contexts it is given), so Node can test the accounting with a stand-in context.
//
// The GPU time ('tq') is the sum of one timer query round each GPU command (every draw call and clear), not one query from a
// frame's first draw to its end. A query that spans a stretch measures the card's clock over all of it, the processor's work in
// between, the waits (a readback, a finish) and, on two contexts (the map used to have two), the same stretch twice: the sum came out
// larger than the frame. Bracketing each command leaves only the card's own execution in the number.

const DRAWS = ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced', 'drawRangeElements'];
const CLEARS = ['clear'];
const UPLOADS = ['bufferData', 'bufferSubData', 'texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'compressedTexImage2D'];
const LINKS = ['linkProgram'];
const SYNCS = ['finish', 'getError', 'getParameter', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getSyncParameter', 'clientWaitSync', 'getQueryParameter'];
const fresh = () => ({ draws: 0, clears: 0, readPixels: 0, uploads: 0, finish: 0 });
const freshMore = () => ({ bytes: 0, links: 0, syncs: 0, glMs: 0 }); // (what else the frame does to the card: kept apart from the counts above, whose shape the tests hold)
const bytesOf = (a) => { for (const x of a) if (x && typeof x.byteLength === 'number') return x.byteLength; return typeof a[1] === 'number' ? a[1] : 0; }; // (a texture's or buffer's data; bufferData's size where it is made with a size alone)
const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
const taps = new Map();

/** The tap on a GL context (made once): it counts the calls, and where the timer extension is there and the tap is on, brackets each draw and clear in a query. */
export function tap(gl) {
  if (taps.has(gl)) return taps.get(gl);
  let ext = null;
  try { ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); } catch { ext = null; }
  const st = { gl, ext, on: false, queries: [], counts: fresh(), sync: false, disjoint: false, buf: new Uint8Array(4), more: freshMore() };
  const timed = (name, key) => {
    const f = gl[name];
    if (typeof f !== 'function') return;
    gl[name] = function (...a) {
      st.counts[key]++;
      if (!(st.on && ext)) return f.apply(gl, a);
      let q = null;
      try { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); } catch { q = null; }
      try { return f.apply(gl, a); } finally { if (q) { try { gl.endQuery(ext.TIME_ELAPSED_EXT); st.queries.push(q); } catch { /* a query already open elsewhere: this command is not timed */ } } }
    };
  };
  for (const n of DRAWS) timed(n, 'draws');
  for (const n of CLEARS) timed(n, 'clears');
  // (what the frame does to the card besides draw: the uploads and the bytes in them, the program links, the calls that make the processor wait for the card, and the time the processor spends inside them)
  for (const n of UPLOADS) { const f = gl[n]; if (typeof f === 'function') gl[n] = function (...a) { st.counts.uploads++; st.more.bytes += bytesOf(a); const t = now(); try { return f.apply(gl, a); } finally { st.more.glMs += now() - t; } }; }
  for (const n of LINKS) { const f = gl[n]; if (typeof f === 'function') gl[n] = function (...a) { st.more.links++; const t = now(); try { return f.apply(gl, a); } finally { st.more.glMs += now() - t; } }; }
  for (const n of SYNCS) { const f = gl[n]; if (typeof f === 'function') gl[n] = function (...a) { if (n === 'finish') st.counts.finish++; if (!(n === 'getQueryParameter' || n === 'getParameter' && a[0] === (ext && ext.GPU_DISJOINT_EXT))) st.more.syncs++; const t = now(); try { return f.apply(gl, a); } finally { st.more.glMs += now() - t; } }; } // (the harness's own timer-query reads come after the run, not counted)
  { const f = gl.readPixels; if (typeof f === 'function') gl.readPixels = function (...a) { if (st.sync) return f.apply(gl, a); st.counts.readPixels++; const t = now(); try { return f.apply(gl, a); } finally { st.more.glMs += now() - t; } }; }
  taps.set(gl, st);
  return st;
}
/** Wait for each card's work with a 1-pixel readback (the harness's own, not counted as the frame's). */
export function syncCards(cards) {
  for (const c of cards) { c.sync = true; try { c.gl.readPixels(0, 0, 1, 1, c.gl.RGBA, c.gl.UNSIGNED_BYTE, c.buf); } catch { /* lost: the frame says so itself */ } c.sync = false; }
}
/** The frame's end: each card's queries taken [{ c, qs }] and its counts, summed, returned and started again. */
export function takeFrame(cards) {
  const queries = [], counts = fresh(), more = freshMore();
  for (const c of cards) {
    if (c.queries.length) queries.push({ c, qs: c.queries });
    c.queries = [];
    for (const k of Object.keys(counts)) { counts[k] += c.counts[k]; c.counts[k] = 0; }
    for (const k of Object.keys(more)) { more[k] += c.more[k]; c.more[k] = 0; }
  }
  return { queries, counts, more };
}
/** Counts the drawImage calls a 2D context gets of the cards' canvases (the composites): { take() the number since the last take, restore() }. */
export function compositeCounter(ctx, canvases) {
  const f = ctx.drawImage, set = new Set(canvases.filter(Boolean));
  let n = 0;
  ctx.drawImage = function (src, ...a) { if (set.has(src)) n++; return f.call(this, src, ...a); };
  return { take() { const k = n; n = 0; return k; }, restore() { ctx.drawImage = f; } };
}
/** The GPU-side ms of each frame (null where its queries did not all come back), the commands' times added, waiting up to maxWait ms for them. */
export async function resolveQueries(frames, now, yieldNow, maxWait = 2000) {
  const out = frames.map(() => null), until = now() + maxWait;
  for (let i = 0; i < frames.length; i++) {
    let sum = 0, ok = frames[i].length > 0;
    for (const { c, qs } of frames[i]) {
      for (const q of qs) {
        try {
          while (!c.gl.getQueryParameter(q, c.gl.QUERY_RESULT_AVAILABLE) && now() < until) await yieldNow();
          if (!c.gl.getQueryParameter(q, c.gl.QUERY_RESULT_AVAILABLE)) { ok = false; continue; }
          sum += Number(c.gl.getQueryParameter(q, c.gl.QUERY_RESULT)) / 1e6;
          c.gl.deleteQuery(q);
        } catch { ok = false; }
      }
    }
    if (ok) out[i] = sum;
  }
  for (const c of taps.values()) { try { if (c.ext && c.gl.getParameter(c.ext.GPU_DISJOINT_EXT)) c.disjoint = true; } catch { /* ignore */ } }
  return out;
}
/** Forget the taps (the tests'). */
export function resetTaps() { taps.clear(); }
