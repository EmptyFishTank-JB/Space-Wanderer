// The arrival-sequence tool's probe (tools/arrival-sequence.mjs): what happens in each frame while the player arrives somewhere new. In the page, before the game:
// every requestAnimationFrame callback timed (its start, its length, the label of the arrival it belongs to), every upload to the card inside it (texImage2D/3D,
// texSubImage2D/3D, bufferData, bufferSubData: the bytes, the ms the call took and its site, the first /src/ frames of its stack), the readbacks (readPixels,
// getBufferSubData) and links. In Node: the per-frame worst and p99 of a labeled window, the frames' upload sites, and a CPU profile's hot functions in a frame
// (the DevTools protocol's sampling profiler, its samples placed on the page's clock).
// Pure apart from the probe (a function whose source runs in the page); importable in Node.

/** The probe: installed with addInitScript before the game. window.__arr: { label, frames: [{ label, at, ms, up: [{ api, bytes, ms, site }], upMs, upBytes, readbacks, links }] }. */
export function arrivalProbe() {
  if (window.__arr) return;
  const A = (window.__arr = { label: 'boot', frames: [], cur: null, keep: 6000, draws: /[?&]arrdraws=1/.test(location.search) });
  const site = () => {
    const s = (new Error().stack || '').split('\n').slice(3), got = [];
    for (const l of s) {
      const m = l.match(/\/((?:src)\/[^?#)\s]+?)(?:\?[^:]*)?:(\d+):\d+/);
      if (m) got.push(`${m[1]}:${m[2]}`);
      if (got.length >= 3) break;
    }
    return got.join(' < ') || '?';
  };
  const P = WebGL2RenderingContext.prototype;
  // (the bytes a call sends, not its source array's: a chunk of a big array (src/render/gpu/upload-queue.js, a source offset) is only its rows)
  const CH = { 0x1908: 4, 0x1907: 3, 0x8227: 2, 0x1903: 1, 0x8d99: 4, 0x8d98: 3, 0x8228: 2, 0x8d94: 1, 0x1909: 1, 0x190a: 2 };
  const upBytes = (gl, name, a) => {
    const v = a.find((x) => x && x.byteLength !== undefined), img = !v && a.find((x) => x && typeof x === 'object' && 'width' in x && 'height' in x);
    if (name === 'bufferData') return v ? v.byteLength : typeof a[1] === 'number' ? a[1] : 0;
    if (name === 'bufferSubData') return v ? (typeof a[4] === 'number' ? a[4] : v.length - (a[3] || 0)) * (v.BYTES_PER_ELEMENT || 1) : 0;
    if (img) return img.width * img.height * 4;
    if (!v) return 0;
    const bpe = v.BYTES_PER_ELEMENT || 1;
    // (texImage2D(t, l, if, w, h, b, f, ty, src) / texSubImage2D(t, l, x, y, w, h, f, ty, src) / 3D with z and d)
    const dims = name === 'texImage2D' ? [a[3], a[4], 1, a[6]] : name === 'texSubImage2D' ? [a[4], a[5], 1, a[6]] : name === 'texImage3D' ? [a[3], a[4], a[5], a[7]] : name === 'texSubImage3D' ? [a[5], a[6], a[7], a[8]] : null;
    if (!dims || !(dims[0] > 0)) return v.byteLength;
    return Math.min(v.byteLength, dims[0] * dims[1] * dims[2] * (CH[dims[3]] || 4) * bpe); // (capped at the array: a packed type's one value a texel)
  };
  const wrapUp = (name) => {
    const o = P[name];
    P[name] = function (...a) {
      if (!A.cur) return o.apply(this, a);
      const bytes = upBytes(this, name, a);
      const t = performance.now();
      try { return o.apply(this, a); } finally { const ms = performance.now() - t; A.cur.upMs += ms; A.cur.upBytes += bytes; if (bytes >= 65536 || ms >= 0.5) A.cur.up.push({ api: name, bytes, ms: +ms.toFixed(2), site: site() }); }
    };
  };
  for (const n of ['texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'bufferData', 'bufferSubData', 'compressedTexImage2D']) if (P[n]) wrapUp(n);
  for (const n of ['readPixels', 'getBufferSubData']) { const o = P[n]; P[n] = function (...a) { if (A.cur) A.cur.readbacks++; return o.apply(this, a); }; }
  // (the card's work by site: each draw's viewport area, megapixels, and the instances; a first frame's one-time passes stand out)
  const vp = new WeakMap();
  { const o = P.viewport; P.viewport = function (...a) { vp.set(this, a[2] * a[3]); return o.apply(this, a); }; }
  for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
    const o = P[n];
    P[n] = function (...a) {
      if (A.cur && A.draws) { const k = site(), d = (A.cur.draws ||= {}), r = (d[k] ||= { n: 0, mpx: 0 }); r.n++; r.mpx += (vp.get(this) || 0) / 1e6; }
      return o.apply(this, a);
    };
  }
  { const o = P.linkProgram; P.linkProgram = function (...a) { if (A.cur) A.cur.links++; return o.apply(this, a); }; }
  const raf = window.requestAnimationFrame.bind(window);
  let lastTs = null, F = null;
  window.requestAnimationFrame = (cb) => raf((ts) => {
    if (ts !== lastTs) { lastTs = ts; F = { label: A.label, at: performance.now(), ms: 0, up: [], upMs: 0, upBytes: 0, readbacks: 0, links: 0 }; A.frames.push(F); if (A.frames.length > A.keep) A.frames.shift(); }
    const t0 = performance.now(), was = A.cur; A.cur = F;
    try { cb(ts); } finally { A.cur = was; F.ms += performance.now() - t0; if (A.phase) try { F.phase = A.phase(); } catch { /* fine */ } }
  });
}

/** The p-th quantile of a list of numbers (0..1). */
export function quantile(xs, p) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

/** A labeled window's numbers: frames, worst, p99, median, frames over 16.7 / 25 ms, readbacks, links, bytes uploaded, the worst frame's index. */
export function windowStats(frames) {
  const ms = frames.map((f) => f.ms);
  let wi = 0; for (let i = 1; i < ms.length; i++) if (ms[i] > ms[wi]) wi = i;
  const r = (x) => (x == null ? null : +x.toFixed(1));
  return {
    frames: frames.length, worst: r(ms[wi] ?? null), p99: r(quantile(ms, 0.99)), median: r(quantile(ms, 0.5)), over16: ms.filter((x) => x > 16.7).length, over25: ms.filter((x) => x > 25).length,
    readbacks: frames.reduce((a, f) => a + f.readbacks, 0), links: frames.reduce((a, f) => a + f.links, 0), mb: +(frames.reduce((a, f) => a + f.upBytes, 0) / 1048576).toFixed(1),
    worstMb: +((frames[wi] ? frames[wi].upBytes : 0) / 1048576).toFixed(1), worstUpMs: r(frames[wi] ? frames[wi].upMs : 0), worstIndex: wi,
  };
}

/** A frame's uploads by site, biggest first: [{ site, api, n, mb, ms }]. */
export function uploadSites(frame, max = 8) {
  const by = new Map();
  for (const u of frame.up) { const k = `${u.api} @ ${u.site}`; const o = by.get(k) || { site: u.site, api: u.api, n: 0, mb: 0, ms: 0 }; o.n++; o.mb += u.bytes / 1048576; o.ms += u.ms; by.set(k, o); }
  return [...by.values()].sort((a, b) => b.ms - a.ms || b.mb - a.mb).slice(0, max).map((o) => ({ ...o, mb: +o.mb.toFixed(2), ms: +o.ms.toFixed(1) }));
}

/**
 * A DevTools CPU profile's hot functions between two times on the page's clock (ms): self and total ms by function. offsetMs: the page time of the profile's
 * startTime (profile times are microseconds on another clock). Returns { self: [{ fn, ms }], total: [{ fn, ms }] }.
 */
export function profileWindow(profile, offsetMs, t0, t1, max = 14) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n])), parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const name = (n) => { const f = n.callFrame, u = (f.url || '').replace(/^.*?\/(src|tools)\//, '$1/'); return `${f.functionName || '(anon)'} ${u ? `${u}:${f.lineNumber + 1}` : ''}`.trim(); };
  const self = new Map(), total = new Map();
  let t = profile.startTime;
  for (let i = 0; i < profile.samples.length; i++) {
    t += profile.timeDeltas[i];
    const pt = offsetMs + (t - profile.startTime) / 1000, dt = (profile.timeDeltas[i + 1] ?? profile.timeDeltas[i]) / 1000;
    if (pt < t0 || pt > t1) continue;
    let id = profile.samples[i];
    const n0 = nodes.get(id), k0 = name(n0);
    if (/^\((idle|program|garbage collector)\)/.test(k0) || true) self.set(k0, (self.get(k0) || 0) + dt);
    const seen = new Set();
    while (id != null) { const k = name(nodes.get(id)); if (!seen.has(k)) { seen.add(k); total.set(k, (total.get(k) || 0) + dt); } id = parent.get(id); }
  }
  // (the processor's own work: samples whose leaf is the game's code (a /src/ file), and the garbage collector; the card's calls and waits (drawImage, the GL calls) left out)
  let jsMs = 0, gcMs = 0;
  for (const [k, v] of self) { if (/ src\//.test(k)) jsMs += v; else if (/^\(garbage collector\)/.test(k)) gcMs += v; }
  const top = (m) => [...m.entries()].filter(([k]) => !/^\(root\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, max).map(([fn, ms]) => ({ fn, ms: +ms.toFixed(1) }));
  return { self: top(self), total: top(total), jsMs: +jsMs.toFixed(1), gcMs: +gcMs.toFixed(1) };
}

/** A frame's draws by site, most megapixels first: [{ site, n, mpx }]. */
export function drawSites(frame, max = 10) {
  return Object.entries(frame.draws || {}).map(([site, r]) => ({ site, n: r.n, mpx: +r.mpx.toFixed(1) })).sort((a, b) => b.mpx - a.mpx).slice(0, max);
}
