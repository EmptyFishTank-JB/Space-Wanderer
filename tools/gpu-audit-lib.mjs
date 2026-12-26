// The GPU-everything audit's own parts (tools/gpu-audit.mjs; docs/gpu-everything/README.md "The audit"): the probe put in the page before the game loads, which counts, frame by frame,
// every way the picture can leave the card, and the verdict and table made from what it counted. Pure apart from the probe (a function whose source runs in the page); importable in Node.
//
// What the probe counts, each per frame (a frame: one requestAnimationFrame callback of the game's, start to end):
//   readPixels  every WebGL readPixels call, whoever makes it (the card's frame, a pass of its own, a table read back): the picture or anything else coming back from the card
//   readbacks   every getImageData of a 2D canvas the browser may keep on the card (one not made willReadFrequently: the aft camera's picture read for its tile, ...) and every
//               drawImage of the card's picture (a WebGL canvas, or a canvas it was drawn into) into a canvas the game keeps in memory (willReadFrequently: the picture copied to the
//               processor for its effects). Reading a willReadFrequently canvas is the processor reading its own memory: counted apart (cpuReads), not a failure.
//   game        what the card's frame says it did (renderer.stats.gpuFrame: readbacks, readPixels, the processor pictures sent up), where the flight renderer drew this frame
// and for each count the place in the game's source that made it (the first /src/ frame of the call's stack), so a failing view says what to fix.
// A view passes when no frame of it, after its settling time, has a readPixels or a readback.

/** The probe: installed with page.addInitScript(probe) before the game's first module. window.__audit: { on, frames: [...], cur, mark(name) }. */
export function auditProbe() {
  const A = (window.__audit = { on: false, frames: [], cur: null, max: 4000 });
  const site = () => {
    const s = (new Error().stack || '').split('\n');
    for (const l of s) { if (l.includes('card-picture.js')) continue; const m = l.match(/\/src\/([^?#)\s]+?)(?:\?[^:]*)?:(\d+):\d+/); if (m) return `${m[1]}:${m[2]}`; }
    return 'outside /src/';
  };
  const fresh = () => ({ rp: 0, rb: 0, rbPx: 0, why: {} });
  A.cur = fresh();
  const note = (k, px) => {
    if (!A.on) return;
    const c = A.cur;
    c[k]++; if (k === 'rb') c.rbPx += px || 0;
    const w = `${k === 'rp' ? 'readPixels' : 'readback'} ${site()}`;
    c.why[w] = (c.why[w] || 0) + 1;
  };
  for (const P of [typeof WebGL2RenderingContext !== 'undefined' && WebGL2RenderingContext.prototype, typeof WebGLRenderingContext !== 'undefined' && WebGLRenderingContext.prototype]) {
    if (!P) continue;
    const o = P.readPixels;
    P.readPixels = function (...a) { note('rp'); return o.apply(this, a); };
  }
  // (both kinds of 2D context: a page canvas's and an OffscreenCanvas's, which the game's makeCanvas makes where it can)
  for (const C2 of [typeof CanvasRenderingContext2D !== 'undefined' && CanvasRenderingContext2D.prototype, typeof OffscreenCanvasRenderingContext2D !== 'undefined' && OffscreenCanvasRenderingContext2D.prototype]) {
    if (!C2) continue;
    // (a canvas made willReadFrequently is the processor's memory: reading it is no trip from the card, but copying the card's picture into it is one. Any other canvas may live on
    // the card (the browser's choice), so reading it back is counted)
    const gid = C2.getImageData;
    C2.getImageData = function (x, y, w, h, ...r) { if (this.canvas && this.canvas.__swCpu) A.cur.cpuReads = (A.cur.cpuReads || 0) + (A.on ? 1 : 0); else note('rb', Math.abs(w * h)); return gid.call(this, x, y, w, h, ...r); };
    const di = C2.drawImage;
    C2.drawImage = function (src, ...r) {
      const card = src && (src.__swGl || src.__swCard), to = this.canvas;
      if (card && to) { if (to.__swCpu) note('rb', (src.width || 0) * (src.height || 0)); else to.__swCard = true; }
      return di.call(this, src, ...r);
    };
  }
  for (const K of [typeof HTMLCanvasElement !== 'undefined' && HTMLCanvasElement, typeof OffscreenCanvas !== 'undefined' && OffscreenCanvas]) {
    if (!K) continue;
    const gc = K.prototype.getContext;
    K.prototype.getContext = function (kind, opts, ...r) {
      const c = gc.call(this, kind, opts, ...r);
      if (c && /webgl/.test(kind)) this.__swGl = true;
      if (c && kind === '2d' && opts && opts.willReadFrequently) this.__swCpu = true;
      return c;
    };
  }
  // (a frame is one tick of the screen: every callback of one tick shares its time stamp; the record is closed at the next tick's first callback, with what the
  // card's frame said of itself, read when the game's callback ended)
  const raf = window.requestAnimationFrame.bind(window);
  let lastTs = null;
  const close = () => {
    const c = A.cur;
    if (A.on && c.ran) { delete c.ran; A.frames.push(c); if (A.frames.length > A.max) A.frames.splice(0, A.frames.length - A.max); }
    A.cur = fresh();
  };
  window.requestAnimationFrame = (cb) => raf((ts) => {
    if (ts !== lastTs) { close(); lastTs = ts; }
    try { cb(ts); } finally {
      if (A.on) {
        const c = A.cur;
        c.ran = true;
        try {
          const pl = window.__pilot, st = pl && pl.dev && pl.dev.stats && pl.dev.stats(), g = st && st.gpuFrame;
          c.game = g ? { readbacks: g.readbacks || 0, readPixels: g.readPixels || 0, pictures: g.pictures || 0, sent: (g.sentPictures || []).join('+'), syncs: (g.syncs || []).join('|').slice(0, 80), tail: !!g.tail } : null;
          c.frameOn = !!(pl && pl.dev && pl.dev.frameOn && pl.dev.frameOn());
        } catch { c.game = null; }
      }
    }
  });
  /** Counting from now on (the frames before let go), or stopped (the frame under way closed). */
  A.start = () => { A.frames = []; A.cur = fresh(); A.on = true; };
  A.stop = () => { close(); A.on = false; return A.frames; };
}

/**
 * The verdict of a view's frames (the probe's records): { ok, frames, readPixelsFrames, readbackFrames, perFrame: { readPixels: { max, mean }, readbacks: { max, mean } }, game: { readbacks, readPixels,
 * picturesFrames, sent }, why: [[site, count], ...] (most first) }. No frame at all is no pass.
 */
export function auditVerdict(frames) {
  const F = (frames || []).filter(Boolean), n = F.length;
  const stat = (k) => { let max = 0, sum = 0; for (const f of F) { max = Math.max(max, f[k] || 0); sum += f[k] || 0; } return { max, mean: n ? +(sum / n).toFixed(2) : 0 }; };
  const rpF = F.filter((f) => f.rp > 0).length, rbF = F.filter((f) => f.rb > 0).length;
  const why = {};
  for (const f of F) for (const [k, v] of Object.entries(f.why || {})) why[k] = (why[k] || 0) + v;
  const g = F.map((f) => f.game).filter(Boolean);
  const game = { frames: g.length, readbacks: g.reduce((s, x) => s + (x.readbacks || 0), 0), readPixels: g.reduce((s, x) => s + (x.readPixels || 0), 0), picturesFrames: g.filter((x) => x.pictures > 0).length, sent: [...new Set(g.map((x) => x.sent).filter(Boolean))].slice(0, 6), syncs: [...new Set(g.map((x) => x.syncs).filter(Boolean))].slice(0, 6) };
  return { ok: n > 0 && rpF === 0 && rbF === 0, frames: n, readPixelsFrames: rpF, readbackFrames: rbF, perFrame: { readPixels: stat('rp'), readbacks: stat('rb'), cpuReads: stat('cpuReads') }, game, why: Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 8) };
}

/** The run's pass or fail line: every view and the totals. views: [{ id, verdict }] (a view that could not be set up: verdict null, its `error`). */
export function auditSummary(views) {
  const ran = views.filter((v) => v.verdict), bad = views.filter((v) => !v.verdict || !v.verdict.ok);
  const sum = (k) => ran.reduce((s, v) => s + v.verdict[k], 0);
  return `GPU AUDIT: ${!ran.length ? 'NOT RUN' : bad.length ? 'FAIL' : 'PASS'} (${views.length} views, ${sum('frames')} frames, ${sum('readPixelsFrames')} with readPixels, ${sum('readbackFrames')} with a readback)${bad.length ? `; failing: ${bad.map((v) => v.id).join(', ')}` : ''}`;
}

/** One markdown table of the views: frames, readPixels and readbacks a frame (most, mean), the card frame's own counts, and the first causes. */
export function auditTable(views) {
  const rows = ['| view | result | frames | readPixels a frame (most / mean) | readbacks a frame (most / mean) | card frame: readbacks, processor pictures | causes |', '|---|---|---:|---|---|---|---|'];
  for (const v of views) {
    const a = v.verdict;
    if (!a) { rows.push(`| ${v.id} | NOT SET UP | 0 | - | - | - | ${String(v.error || '').replace(/\|/g, '/').slice(0, 120)} |`); continue; }
    const why = a.why.slice(0, 3).map(([k, n]) => `${k} (${n})`).join('; ') || '-';
    rows.push(`| ${v.id} | ${a.ok ? 'PASS' : 'FAIL'} | ${a.frames} | ${a.perFrame.readPixels.max} / ${a.perFrame.readPixels.mean} | ${a.perFrame.readbacks.max} / ${a.perFrame.readbacks.mean} | ${a.game.frames ? `${a.game.readbacks}, ${a.game.picturesFrames} frames${a.game.sent.length ? ` (${a.game.sent.join(', ')})` : ''}` : 'no card frame'} | ${why.replace(/\|/g, '/')} |`);
  }
  return rows.join('\n');
}
