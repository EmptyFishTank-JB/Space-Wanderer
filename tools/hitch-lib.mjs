// The hitch run's helpers (tools/hitch-run.mjs): what a frame over budget spent its time on. In the page (hitchProbe, installed after tools/arrival-lib.mjs's
// arrivalProbe): each frame's waits on the card (the calls that flush or wait: drawImage of the card's canvas, getError, finish, client waits), its saves
// (Storage.setItem and the JSON.stringify calls inside the frame), the long tasks the browser reports (PerformanceObserver 'longtask': a task of 50 ms or more,
// rAF or not), the time from the previous frame (the pacing the player sees), and the frame's named sections (src/bench/section-timer.js round the game's parts,
// tools/drive-profile-parts.mjs, with the card's time per section where the card has timer queries). In Node: the stats a window of frames gets (median, p90,
// p99, worst, frames over 16.7 and 25 ms, for the callback and for the frame-to-frame gap) and each slow frame's named cause.
// Pure apart from the probe (a function whose source runs in the page); importable in Node.

export const BUDGET_MS = 16.7;

/** The page's side, after arrivalProbe: window.__hitch, and extra fields on each window.__arr frame (wait, saveMs, saves, gap, sec, card, n). */
export function hitchProbe() {
  if (window.__hitch) return;
  const H = (window.__hitch = { longtasks: [], timer: null, n: 0, wait: 0, cardByTag: new Map() });
  const A = () => window.__arr;
  // (the calls that wait on the card: on SwiftShader they draw; their time is shown apart so the processor's share stands alone)
  const waitWrap = (proto, name) => {
    const f = proto && proto[name]; if (!f) return;
    proto[name] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { const d = performance.now() - t; H.wait += d; const F = A() && A().cur; if (F) F.wait = (F.wait || 0) + d; } };
  };
  waitWrap(CanvasRenderingContext2D.prototype, 'drawImage');
  if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') waitWrap(OffscreenCanvasRenderingContext2D.prototype, 'drawImage');
  for (const n of ['finish', 'getError', 'clientWaitSync', 'getSyncParameter']) waitWrap(WebGL2RenderingContext.prototype, n);
  // (the saves: localStorage writes and JSON.stringify inside a frame, timed and counted; a stringify inside setItem's argument is counted once by its own wrap)
  const S = Storage.prototype, setItem = S.setItem;
  S.setItem = function (k, v) {
    const t = performance.now();
    try { return setItem.call(this, k, v); } finally { const F = A() && A().cur; if (F) { F.saveMs = (F.saveMs || 0) + performance.now() - t; (F.saves ||= []).push(`${k}:${String(v).length}`); } }
  };
  const str = JSON.stringify;
  let depth = 0;
  JSON.stringify = function (...a) {
    if (depth) return str.apply(this, a);
    depth++; const t = performance.now();
    try { return str.apply(this, a); } finally { depth--; const F = A() && A().cur; const d = performance.now() - t; if (F && d > 0.2) F.jsonMs = (F.jsonMs || 0) + d; }
  };
  try {
    const po = new PerformanceObserver((list) => { for (const e of list.getEntries()) H.longtasks.push({ at: e.startTime, ms: e.duration, label: A() ? A().label : '', name: e.name }); });
    po.observe({ type: 'longtask', buffered: true });
  } catch { H.noLongtask = true; }
  // (the outer rAF wrap: arrivalProbe's frame is open (A.cur) while this runs; the section timer frames the callback, its card times come back by tag)
  const raf = window.requestAnimationFrame.bind(window);
  let lastTs = null;
  window.requestAnimationFrame = (cb) => raf((ts) => {
    const F = A() && A().cur, T = H.timer;
    if (F && F.n === undefined) { F.n = H.n++; F.gap = lastTs === null ? 0 : ts - lastTs; lastTs = ts; }
    if (!T || !F) return cb(ts);
    T.beginFrame(F.n);
    try { cb(ts); } finally {
      const r = T.endFrame();
      if (r && Object.keys(r.calls).length) { const sec = {}; for (const [k, v] of Object.entries(r.cpu)) if (v >= 0.3) sec[k] = +v.toFixed(2); F.sec = sec; }
      for (const c of T.poll()) H.cardByTag.set(c.tag, c);
      if (H.cardByTag.size > 8000) H.cardByTag.clear();
    }
  });
  /** The card's section times of the frames given (their n), copied onto them: called from Node before the frames are read. */
  H.attachCard = (frames) => { for (const f of frames) { const c = H.cardByTag.get(f.n); if (c) { const card = {}; for (const [k, v] of Object.entries(c.card)) if (v >= 0.2) card[k] = +v.toFixed(2); f.card = card; f.cardMs = +c.total.toFixed(2); } } };
}

/** The p-th quantile (0..1) of a list of numbers. */
export function quantile(xs, p) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

const r1 = (x) => (x == null ? null : +x.toFixed(1));

/** Stats of a list of ms values: median, p90, p99, worst, frames over 16.7 and 25 ms. */
export function paceStats(ms) {
  return { n: ms.length, median: r1(quantile(ms, 0.5)), p90: r1(quantile(ms, 0.9)), p99: r1(quantile(ms, 0.99)), worst: r1(ms.length ? Math.max(...ms) : null), over16: ms.filter((x) => x > BUDGET_MS).length, over25: ms.filter((x) => x > 25).length };
}

/**
 * A window's numbers: `cb` the rAF callback's whole time (what the arrival tool calls a frame), `cpu` the same less the waits on the card (the processor's own share:
 * what carries over from SwiftShader to a real card), `gap` the time from the previous frame (the pacing). The first frame's gap is the time from the frame before
 * the window, kept: an event's own first frame is often the hitch.
 */
export function eventStats(frames) {
  const cb = frames.map((f) => f.ms), cpu = frames.map((f) => Math.max(0, f.ms - (f.wait || 0))), gap = frames.map((f) => f.gap || 0).filter((x) => x > 0);
  const card = frames.filter((f) => f.cardMs != null).map((f) => f.cardMs);
  return { frames: frames.length, cb: paceStats(cb), cpu: paceStats(cpu), gap: paceStats(gap), ...(card.length ? { card: paceStats(card) } : {}), mb: +(frames.reduce((a, f) => a + (f.upBytes || 0), 0) / 1048576).toFixed(1), readbacks: frames.reduce((a, f) => a + (f.readbacks || 0), 0), links: frames.reduce((a, f) => a + (f.links || 0), 0) };
}

/** A profile node's short name: function and file:line (src/ or tools/ relative). */
const nodeName = (n) => { const f = n.callFrame, u = (f.url || '').replace(/^.*?\/(src|tools)\//, '$1/'); return `${f.functionName || '(anon)'} ${u ? `${u}:${f.lineNumber + 1}` : ''}`.trim(); };

/** A CPU profile indexed once for many windows: { at(t0, t1) => { self: [{fn, ms}], game: [{fn, ms}], gcMs } }. offsetMs: the page time of the profile's start. */
export function profileIndex(profile, offsetMs) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n])), parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const ts = new Float64Array(profile.samples.length), dts = new Float64Array(profile.samples.length);
  let t = profile.startTime;
  for (let i = 0; i < profile.samples.length; i++) { t += profile.timeDeltas[i]; ts[i] = offsetMs + (t - profile.startTime) / 1000; }
  for (let i = 0; i < ts.length; i++) dts[i] = i + 1 < ts.length ? Math.min(5, ts[i + 1] - ts[i]) : 0;
  // (the innermost game function (a /src/ frame) on each sample's stack: a native call's time goes to the game code that made it)
  const gameOf = new Map();
  const gameFn = (id) => {
    if (gameOf.has(id)) return gameOf.get(id);
    let k = id, out = null;
    while (k != null) { const n = nodes.get(k); if (/\/src\//.test(n.callFrame.url || '')) { out = nodeName(n); break; } k = parent.get(k); }
    gameOf.set(id, out); return out;
  };
  const lo = (x) => { let a = 0, b = ts.length; while (a < b) { const m = (a + b) >> 1; if (ts[m] < x) a = m + 1; else b = m; } return a; };
  return {
    at(t0, t1, max = 6) {
      const self = new Map(), game = new Map(), js = new Map(), incl = new Map();
      let gcMs = 0, jsMs = 0;
      for (let i = lo(t0); i < ts.length && ts[i] <= t1; i++) {
        const id = profile.samples[i], n = nodes.get(id), k = nodeName(n), d = dts[i];
        if (/^\((idle|program|root)\)/.test(k)) continue;
        if (/^\(garbage collector\)/.test(k)) { gcMs += d; continue; }
        self.set(k, (self.get(k) || 0) + d);
        if (/\/src\//.test(n.callFrame.url || '')) { jsMs += d; js.set(k, (js.get(k) || 0) + d); } // (the game's own JavaScript, not a native call it made: what carries over from SwiftShader to a real card)
        const g = gameFn(id) || `(native) ${k}`; game.set(g, (game.get(g) || 0) + d);
        // (inclusive: every game function on the stack, once a sample)
        const seen = new Set();
        for (let q = id; q != null; q = parent.get(q)) { const nq = nodes.get(q); if (!/\/src\//.test(nq.callFrame.url || '')) continue; const kq = nodeName(nq); if (!seen.has(kq)) { seen.add(kq); incl.set(kq, (incl.get(kq) || 0) + d); } }
      }
      const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, max).map(([fn, ms]) => ({ fn, ms: +ms.toFixed(1) }));
      return { self: top(self), game: top(game), js: top(js), incl: [...incl].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([fn, ms]) => ({ fn, ms: +ms.toFixed(1) })), jsMs: +jsMs.toFixed(1), gcMs: +gcMs.toFixed(1) };
    },
  };
}

/**
 * A slow frame's cause, in words, from what the probe saw: its uploads (by site), its saves, its waits on the card, its named sections, its link count, and the
 * profile's game functions in its window. Returns { ms, cpu, causes: [string], ... }.
 */
export function nameCause(f, prof = null) {
  const causes = [];
  const wait = f.wait || 0;
  if (f.links) causes.push(`${f.links} shader link(s)`);
  if ((f.upMs || 0) >= 2) {
    const by = new Map();
    for (const u of f.up || []) { const o = by.get(u.site) || { ms: 0, mb: 0 }; o.ms += u.ms; o.mb += u.bytes / 1048576; by.set(u.site, o); }
    const top = [...by].sort((a, b) => b[1].ms - a[1].ms)[0];
    causes.push(`uploads ${f.upMs.toFixed(1)} ms (${(f.upBytes / 1048576).toFixed(1)} MB${top ? `, most ${top[1].ms.toFixed(1)} ms at ${top[0]}` : ''})`);
  }
  if ((f.saveMs || 0) + (f.jsonMs || 0) >= 1) causes.push(`save ${((f.saveMs || 0) + (f.jsonMs || 0)).toFixed(1)} ms (${(f.saves || []).join(', ') || 'JSON.stringify'})`);
  if (wait >= 4) causes.push(`waits on the card ${wait.toFixed(1)} ms`);
  if (f.sec) { const s = Object.entries(f.sec).sort((a, b) => b[1] - a[1]).slice(0, 3); if (s.length) causes.push(`sections ${s.map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}`); }
  let hot = null;
  if (prof) { hot = prof.at(f.at, f.at + f.ms); if (hot.game.length) causes.push(`hot ${hot.game.slice(0, 3).map((x) => `${x.fn} ${x.ms}`).join('; ')}`); if (hot.jsMs >= 2) causes.push(`game JS ${hot.jsMs} ms: ${hot.js.slice(0, 3).map((x) => `${x.fn} ${x.ms}`).join('; ')}`); if (hot.gcMs >= 2) causes.push(`GC ${hot.gcMs} ms`); }
  return { ...(hot && nameCause.tree ? { tree: hot.incl } : {}), at: +f.at.toFixed(0), ms: r1(f.ms), cpu: r1(Math.max(0, f.ms - wait)), ...(hot ? { js: hot.jsMs, gc: hot.gcMs } : {}), gap: r1(f.gap || 0), phase: f.phase || undefined, causes, ...(f.card ? { card: f.card } : {}) };
}

/** The long tasks in a window that no rAF frame covers (timers, messages, input): [{ at, ms, hot }]. */
export function looseLongTasks(tasks, frames, prof = null) {
  const inFrame = (t) => frames.some((f) => t.at >= f.at - 1 && t.at <= f.at + f.ms + 1);
  return tasks.filter((t) => !inFrame(t)).map((t) => ({ at: +t.at.toFixed(0), ms: r1(t.ms), ...(prof ? { hot: prof.at(t.at, t.at + t.ms, 4).game } : {}) }));
}

/** One line a window: the label and its stats, for the console. */
export function eventLine(name, st) {
  const c = st.cb, p = st.cpu, g = st.gap;
  return `${name.padEnd(16)} frames ${String(st.frames).padStart(4)}  cb worst ${c.worst} p99 ${c.p99} p90 ${c.p90} med ${c.median} >16.7 ${c.over16}  | cpu worst ${p.worst} p99 ${p.p99} >16.7 ${p.over16}  | gap worst ${g.worst} p99 ${g.p99}${st.card ? `  | card worst ${st.card.worst} p99 ${st.card.p99}` : ''}  ${st.mb} MB`;
}
