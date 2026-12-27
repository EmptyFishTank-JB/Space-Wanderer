// The frame cut into named sections, each with its processor time and its card time (src/bench/; the drive-out profile, tools/drive-profile.mjs).
// A section is entered and left round a piece of the frame's work (wrap() puts that round a method); sections nest, and a moment of the frame
// belongs to the innermost one open (its self time), the rest of the frame to 'other'. The card's time is measured the same way, by timer queries
// (EXT_disjoint_timer_query_webgl2) laid end to end through the frame: one query ends and the next begins at every entry and exit, so the card's
// work is split by what was open when it was asked for, and the queries of a frame add up to the frame. A query result is a number, read only
// once the card says it is ready (nothing waits on the card, nothing is read back); a card without the extension gives processor times only.
// Made only by the profile tool: the game never creates one. Pure of the page: it takes the context and the clock it is given (a test passes stand-ins).

/** The most queries kept waiting for their results; a frame past that goes without card times rather than make the card wait. */
export const MAX_PENDING = 1024;

export function createSectionTimer({ gl = null, now = () => performance.now() } = {}) {
  let ext = null;
  try { ext = gl && typeof gl.getExtension === 'function' ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null; } catch { ext = null; }
  const st = { stack: [], absorb: 0, frame: null, t: 0, q: null, qName: null, pending: [], frames: [], skipped: 0, disjoint: 0, nextTag: 0 };
  const open = () => (st.stack.length ? st.stack[st.stack.length - 1] : 'other');
  // the processor's clock: the time since the last mark goes to the innermost open section
  const mark = () => { const t = now(); if (st.frame) { const k = open(); st.frame.cpu[k] = (st.frame.cpu[k] || 0) + (t - st.t); } st.t = t; };
  // the card's: the open query ends, the next begins (under the section now innermost)
  const cut = () => {
    if (!ext || !st.frame || !st.frame.timed) return;
    try {
      if (st.q) { gl.endQuery(ext.TIME_ELAPSED_EXT); st.frame.qs.push({ q: st.q, name: st.qName }); st.q = null; }
      if (st.pending.length + st.frame.qs.length >= MAX_PENDING) { st.frame.timed = false; st.skipped++; return; }
      const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); st.q = q; st.qName = open();
    } catch { st.q = null; st.frame.timed = false; } // (a query already open elsewhere: this frame is not timed on the card)
  };
  const api = {
    /** Whether the card can time the sections. */
    get available() { return !!ext; },
    /** A frame begins (tag: anything the caller wants back with its numbers). */
    beginFrame(tag = st.nextTag++) {
      if (st.frame) api.endFrame();
      st.stack.length = 0; st.absorb = 0;
      st.frame = { tag, cpu: {}, calls: {}, qs: [], timed: !!ext, t0: now() };
      st.t = st.frame.t0;
      cut();
    },
    /** Into a section (its time is its own until it is left or another is entered inside it). */
    enter(name, absorb = false) {
      if (!st.frame) return;
      mark();
      // (inside a section that takes in all it calls (wrap's absorb: the aft camera's whole second view), what is entered stays that section's)
      if (st.absorb) { st.stack.push(open()); st.absorb++; return; }
      st.stack.push(name); st.frame.calls[name] = (st.frame.calls[name] || 0) + 1;
      if (absorb) st.absorb = 1;
      cut();
    },
    /** Out of the innermost section. */
    leave() {
      if (!st.frame || !st.stack.length) return;
      mark(); st.stack.pop();
      if (st.absorb) { st.absorb--; if (st.absorb) return; }
      cut();
    },
    /** The frame ends: its processor times are kept; its card times come later, from poll(). Returns { tag, cpu: { name: ms }, calls, total }. */
    endFrame() {
      const F = st.frame;
      if (!F) return null;
      mark();
      if (st.q) { try { gl.endQuery(ext.TIME_ELAPSED_EXT); F.qs.push({ q: st.q, name: st.qName }); } catch { F.timed = false; } st.q = null; }
      st.frame = null; st.stack.length = 0; st.absorb = 0;
      const out = { tag: F.tag, cpu: F.cpu, calls: F.calls, total: now() - F.t0 };
      if (F.timed && F.qs.length) st.pending.push({ tag: F.tag, qs: F.qs });
      else for (const x of F.qs) { try { gl.deleteQuery(x.q); } catch { /* gone */ } }
      return out;
    },
    /** The frames whose card times are all in: [{ tag, card: { name: ms }, total }], oldest first. A disjoint event (the card's clock interrupted) drops those waiting. */
    poll() {
      const out = [];
      if (!ext) return out;
      let bad = false;
      try { bad = !!gl.getParameter(ext.GPU_DISJOINT_EXT); } catch { bad = false; }
      if (bad) { st.disjoint++; for (const P of st.pending) for (const x of P.qs) { try { gl.deleteQuery(x.q); } catch { /* gone */ } } st.pending = []; return out; }
      while (st.pending.length) {
        const P = st.pending[0], last = P.qs[P.qs.length - 1];
        let ready = false;
        try { ready = !!gl.getQueryParameter(last.q, gl.QUERY_RESULT_AVAILABLE); } catch { ready = false; }
        if (!ready) break; // (queries finish in order: the last one ready means all of the frame's are)
        const card = {};
        let total = 0;
        for (const x of P.qs) {
          let ms = 0;
          try { ms = Number(gl.getQueryParameter(x.q, gl.QUERY_RESULT)) / 1e6; gl.deleteQuery(x.q); } catch { ms = 0; }
          card[x.name] = (card[x.name] || 0) + ms; total += ms;
        }
        out.push({ tag: P.tag, card, total });
        st.pending.shift();
      }
      return out;
    },
    /** obj's own method wrapped so each call is the section `name` (the method's own `this` and arguments; its result returned, a throw passed on); absorb: all it calls is
     *  this section's too. Returns an undo, or null where obj has no such method of its own (or it is wrapped already). */
    wrap(obj, method, name, absorb = false) {
      const f = obj && Object.prototype.hasOwnProperty.call(obj, method) ? obj[method] : null;
      if (typeof f !== 'function' || f.__sectionOf) return null;
      const w = function (...a) { api.enter(name, absorb); try { return f.apply(this, a); } finally { api.leave(); } };
      w.__sectionOf = f;
      obj[method] = w;
      return () => { if (obj[method] === w) obj[method] = f; };
    },
    /** Frames not timed on the card, and disjoint events. */
    get notes() { return { skipped: st.skipped, disjoint: st.disjoint, pending: st.pending.length }; },
    /** Let go of every query still waiting. */
    dispose() {
      if (st.q) { try { gl.endQuery(ext.TIME_ELAPSED_EXT); gl.deleteQuery(st.q); } catch { /* gone */ } st.q = null; }
      for (const P of st.pending) for (const x of P.qs) { try { gl.deleteQuery(x.q); } catch { /* gone */ } }
      st.pending = []; st.frame = null;
    },
  };
  return api;
}

/** Per-section summaries over frames ({ name: ms } each): { name: { mean, median, p95, share } }, shares of the mean frame's sum, largest first. */
export function summarize(frames) {
  const names = new Set();
  for (const f of frames) for (const k of Object.keys(f)) names.add(k);
  const q = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const out = {};
  let sum = 0;
  for (const k of names) {
    const a = frames.map((f) => f[k] || 0), mean = a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
    out[k] = { mean, median: q(a, 0.5), p95: q(a, 0.95) };
    sum += mean;
  }
  for (const k of names) out[k].share = sum > 0 ? out[k].mean / sum : 0;
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1].mean - a[1].mean));
}
