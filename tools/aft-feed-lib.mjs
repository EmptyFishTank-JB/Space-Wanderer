// tools/aft-feed-check.mjs's breakdown of where a frame's time goes with the aft feed drawn by the card or by the processor: the probe put in the page before the game loads, and the
// summary made from what it recorded. Pure apart from the probe (a function whose source runs in the page); importable in Node (tests/aft-feed.test.mjs).
//
// The probe records, for each requestAnimationFrame callback of the game's while it is on: the processor's time in it (js, ms), the card's time for its GL work where the browser has
// EXT_disjoint_timer_query_webgl2 (gpu, ms; null without it, as on SwiftShader), whether the aft feed was drawn in it (feed), and counts of the GL calls that cost most outside the
// draws themselves: render-target switches (bindFramebuffer), attachments (framebufferTexture2D, and those of the models' atlas: atlasTarget), textures and framebuffers made
// (made), the GPU process asked and waited for (syncs: getError, checkFramebufferStatus, readPixels, finish), the draws, and the bytes sent (texSubImage*, bufferData/SubData).

/** The probe: installed with page.addInitScript(feedProbe). window.__feedProbe: { on, frames, atlas (the models' atlas texture, set by the tool), feedDraws() }. */
export function feedProbe() {
  const P = (window.__feedProbe = { on: false, frames: [], atlas: null, feedDraws: () => null, cur: null, pending: [] });
  const fresh = () => ({ js: 0, gpu: null, feed: false, gl: { binds: 0, attach: 0, atlasTarget: 0, made: 0, syncs: 0, draws: 0, bytes: 0 } });
  const G = typeof WebGL2RenderingContext !== 'undefined' && WebGL2RenderingContext.prototype;
  if (G) {
    const wrap = (k, f) => { const o = G[k]; if (typeof o === 'function') G[k] = function (...a) { if (P.on && P.cur) f(P.cur.gl, a); return o.apply(this, a); }; };
    wrap('bindFramebuffer', (c) => { c.binds++; });
    wrap('framebufferTexture2D', (c, a) => { c.attach++; if (P.atlas && a[3] === P.atlas) c.atlasTarget++; });
    for (const k of ['createTexture', 'createFramebuffer', 'createRenderbuffer']) wrap(k, (c) => { c.made++; });
    for (const k of ['getError', 'checkFramebufferStatus', 'readPixels', 'finish', 'getBufferSubData']) wrap(k, (c) => { c.syncs++; });
    for (const k of ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced']) wrap(k, (c) => { c.draws++; });
    for (const k of ['texSubImage2D', 'texSubImage3D', 'bufferData', 'bufferSubData']) wrap(k, (c, a) => { const v = a.find((x) => x && typeof x === 'object' && x.byteLength != null); c.bytes += v ? v.byteLength : 0; });
  }
  const now = () => (window.__realNow ? window.__realNow() : performance.now());
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => {
    if (!P.on || P.cur) return cb(ts); // (one record a callback: a nested or a tool's own callback is not the game's frame)
    const gl = P.gl || null, ext = P.ext || null, rec = (P.cur = fresh()), d0 = P.feedDraws();
    let q = null;
    if (gl && ext) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
    const t0 = now();
    try { return cb(ts); } finally {
      rec.js = now() - t0;
      if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); P.pending.push({ q, rec }); }
      const d1 = P.feedDraws();
      rec.feed = d0 !== null && d1 !== null && d1 !== d0;
      P.cur = null;
      if (rec.gl.draws > 0) P.frames.push(rec); // (a callback that drew: the game's frame)
      // (the card's times as they come in: a query is read only once it says it has its answer, never waited for)
      if (gl && ext) {
        const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
        P.pending = P.pending.filter(({ q, rec }) => {
          if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return true;
          if (!disjoint) rec.gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
          gl.deleteQuery(q);
          return false;
        });
      }
    }
  });
}

const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.floor(s.length / 2)].toFixed(2); };
const mean = (a) => (a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : null);

/**
 * The probe's frames summed up: for the frames without a feed draw and those with one, how many, the medians of the processor's (js) and the card's (gpu) times, and the GL counts' means;
 * and the feed's share of the time (each, over all frames). frames: the probe's records.
 */
export function feedBreakdown(frames) {
  const part = (F) => {
    const gl = {};
    for (const k of ['binds', 'attach', 'atlasTarget', 'made', 'syncs', 'draws', 'bytes']) gl[k] = mean(F.map((f) => f.gl[k]));
    const gpu = F.map((f) => f.gpu).filter((v) => v != null);
    return { frames: F.length, js: med(F.map((f) => f.js)), gpu: gpu.length ? med(gpu) : null, gl };
  };
  const plain = frames.filter((f) => !f.feed), fed = frames.filter((f) => f.feed), P = part(plain), D = part(fed);
  const extra = (k) => (P[k] != null && D[k] != null ? +(D[k] - P[k]).toFixed(2) : null);
  return { plain: P, feed: D, feedExtra: { js: extra('js'), gpu: extra('gpu') }, feedEvery: frames.length && fed.length ? +(frames.length / fed.length).toFixed(1) : null };
}

/**
 * The structural verdict of the card's feed (the cost the 2026-12-27 work took out): no frame makes the models' atlas a render target, and no frame (with a feed draw or without)
 * makes a texture or a framebuffer in a steady run. Returns { ok, why: [...] }.
 */
export function feedStructure(card) {
  const why = [];
  for (const [name, p] of [['without a feed draw', card.plain], ['with a feed draw', card.feed]]) {
    if (!p.frames) continue;
    if (p.gl.atlasTarget > 0) why.push(`the models' atlas drawn into in frames ${name} (${p.gl.atlasTarget} a frame)`);
    if (p.gl.made > 0) why.push(`textures or framebuffers made in frames ${name} (${p.gl.made} a frame)`);
  }
  if (!card.feed.frames) why.push('no frame with a feed draw was recorded');
  return { ok: why.length === 0, why };
}
