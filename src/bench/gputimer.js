// The card's own time for a frame, from EXT_disjoint_timer_query_webgl2 (src/bench/): one query round the draw call of each
// measured frame, read back a few frames later when the card has finished it (a query result is a number, not a pixel
// readback, and it is asked for only once it says it is available, so nothing waits). Made only for a benchmark run: normal
// play never creates one. Pure of the page: it takes the context it is given (a test passes a stand-in).

/** The most queries kept in flight; a frame beyond that goes untimed rather than make the card wait. */
export const MAX_IN_FLIGHT = 6;

export function createGpuTimer(gl) {
  let ext = null;
  try { ext = gl && typeof gl.getExtension === 'function' ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null; } catch { ext = null; }
  const st = { ext, pending: [], open: null, done: [], skipped: 0, disjoint: 0, readbacks: 0 };
  return {
    /** Whether the card can time frames at all. */
    get available() { return !!st.ext; },
    /** Start timing a frame (call before the frame's draw). */
    begin() {
      if (!st.ext || st.open) return false;
      if (st.pending.length >= MAX_IN_FLIGHT) { st.skipped++; return false; }
      try { const q = gl.createQuery(); gl.beginQuery(st.ext.TIME_ELAPSED_EXT, q); st.open = q; return true; } catch { st.open = null; return false; }
    },
    /** End the frame's query (call after the draw); the frame number tags the result. */
    end(tag) {
      if (!st.open) return;
      try { gl.endQuery(st.ext.TIME_ELAPSED_EXT); st.pending.push({ q: st.open, tag }); } catch { /* a query already open elsewhere: this frame is not timed */ }
      st.open = null;
    },
    /** Collect the queries that have finished: [{ tag, ms }] (oldest first). A disjoint event (the card's clock was interrupted) throws the frames pending away. */
    poll() {
      const out = [];
      if (!st.ext) return out;
      let bad = false;
      try { bad = !!gl.getParameter(st.ext.GPU_DISJOINT_EXT); } catch { bad = false; }
      if (bad) { st.disjoint++; for (const p of st.pending) { try { gl.deleteQuery(p.q); } catch { /* gone */ } } st.pending = []; return out; }
      while (st.pending.length) {
        const p = st.pending[0];
        let ready = false;
        try { ready = !!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE); } catch { ready = false; }
        if (!ready) break;
        try { out.push({ tag: p.tag, ms: Number(gl.getQueryParameter(p.q, gl.QUERY_RESULT)) / 1e6 }); gl.deleteQuery(p.q); } catch { /* lost */ }
        st.pending.shift();
      }
      return out;
    },
    /** What went wrong, for the report: frames not timed, disjoint events. */
    get notes() { return { skipped: st.skipped, disjoint: st.disjoint }; },
    /** Let go of whatever is still pending. */
    dispose() { for (const p of st.pending) { try { gl.deleteQuery(p.q); } catch { /* gone */ } } st.pending = []; if (st.open) { try { gl.endQuery(st.ext.TIME_ELAPSED_EXT); gl.deleteQuery(st.open); } catch { /* gone */ } st.open = null; } },
  };
}
