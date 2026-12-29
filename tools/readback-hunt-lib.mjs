// The readback hunt's probe (tools/readback-hunt.mjs; docs/gpu-everything/readback-hunt.md): wider than tools/gpu-audit-lib.mjs's auditProbe, it wraps every API on the
// page that can bring something back from the card or make the page wait for it, and records each call's site (the first /src/ or /tools/ frame of its stack, with the
// two frames under it) with counts, split into calls made inside the game's frame (a requestAnimationFrame callback) and calls made outside one (a timer, a load, a tool).
//   readback  WebGL readPixels (and readBuffer beside it), getBufferSubData; 2D getImageData (every canvas: willReadFrequently ones are marked cpu, the processor reading
//             its own memory); drawImage of a WebGL canvas (or a canvas a card picture was drawn into) into a 2D canvas; toDataURL, toBlob, convertToBlob of any canvas;
//             createImageBitmap of a canvas; tex(Sub)Image2D/3D from a WebGL canvas (a copy across contexts)
//   stall     getError, finish, fenceSync, clientWaitSync, getSyncParameter, getQueryParameter, checkFramebufferStatus, getProgramParameter, getShaderParameter,
//             getProgramInfoLog, getShaderInfoLog, getActiveUniform, getUniformLocation, getAttribLocation, getUniformBlockIndex, getBufferParameter, getParameter (each a
//             round trip to the GPU process in Chrome, or answered from a cache: counted, the in-frame ones are what matter)
// Pure apart from the probe (a function whose source runs in the page, before the game's first module); importable in Node.

/** The probe: installed with addInitScript before the game. window.__hunt: { on, sites: { key: { kind, api, site, inFrame, outFrame, frames } }, frames, start(), stop(), report() }. */
export function huntProbe() {
  if (window.__hunt) return;
  const H = (window.__hunt = { t0: 0, on: false, sites: {}, frames: 0, inFrame: false, frameNo: 0, perFrame: [], cur: null, console: [] });
  const where = () => {
    const s = (new Error().stack || '').split('\n').slice(2), got = [];
    for (const l of s) {
      if (/readback-hunt|__hunt|huntProbe/.test(l)) continue;
      const m = l.match(/\/((?:src|tools|dev)\/[^?#)\s]+?)(?:\?[^:]*)?:(\d+):\d+/);
      if (m) got.push(`${m[1]}:${m[2]}`);
      if (got.length >= 3) break;
    }
    return got.length ? got.join(' < ') : (s.find((l) => !/readback-hunt/.test(l)) || '?').trim().slice(0, 120);
  };
  const note = (kind, api, extra = '') => {
    if (!H.on) return;
    const site = where(), key = `${kind} ${api}${extra ? ` [${extra}]` : ''} @ ${site}`;
    const r = H.sites[key] || (H.sites[key] = { kind, api, extra, site, inFrame: 0, outFrame: 0, frames: 0, lastFrame: -1, firstAt: Math.round(performance.now() - H.t0), lastAt: 0 });
    r.lastAt = Math.round(performance.now() - H.t0);
    if (H.inFrame) { r.inFrame++; if (r.lastFrame !== H.frameNo) { r.frames++; r.lastFrame = H.frameNo; } if (H.cur) H.cur[kind] = (H.cur[kind] || 0) + 1; } else r.outFrame++;
  };
  const isCard = (c) => !!(c && (c.__hGl || c.__hCard));
  const wrap = (P, name, fn) => { if (!P || typeof P[name] !== 'function') return; const o = P[name]; P[name] = function (...a) { fn.call(this, a); return o.apply(this, a); }; };
  for (const P of [typeof WebGL2RenderingContext !== 'undefined' && WebGL2RenderingContext.prototype, typeof WebGLRenderingContext !== 'undefined' && WebGLRenderingContext.prototype]) {
    if (!P) continue;
    wrap(P, 'readPixels', function (a) { note('readback', 'readPixels', `${a[2]}x${a[3]}${typeof a[6] === 'number' ? ' into a buffer' : ''}`); });
    wrap(P, 'getBufferSubData', function () { note('readback', 'getBufferSubData'); });
    for (const n of ['getError', 'finish', 'fenceSync', 'clientWaitSync', 'getSyncParameter', 'getQueryParameter', 'checkFramebufferStatus', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getActiveUniform', 'getUniformLocation', 'getAttribLocation', 'getUniformBlockIndex', 'getBufferParameter', 'getParameter']) {
      wrap(P, n, function (a) { note('stall', n, n === 'getParameter' ? `0x${Number(a[0]).toString(16)}` : ''); });
    }
    for (const n of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D']) {
      wrap(P, n, function (a) { const src = a[a.length - 1]; if (src && typeof src === 'object' && isCard(src)) note('readback', n, 'from a card canvas'); });
    }
  }
  for (const C2 of [typeof CanvasRenderingContext2D !== 'undefined' && CanvasRenderingContext2D.prototype, typeof OffscreenCanvasRenderingContext2D !== 'undefined' && OffscreenCanvasRenderingContext2D.prototype]) {
    if (!C2) continue;
    wrap(C2, 'getImageData', function (a) { const c = this.canvas; note('readback', 'getImageData', `${c && c.__hCpu ? 'cpu' : 'maybe card'}${isCard(c) ? ', holds a card picture' : ''} ${c ? `${c.width}x${c.height}` : ''} read ${Math.abs(a[2] * a[3])}`); });
    wrap(C2, 'drawImage', function (a) { const src = a[0], to = this.canvas; if (isCard(src) && to) { note('readback', 'drawImage', `card ${src.width}x${src.height} into ${to.__hCpu ? 'cpu' : 'maybe card'} ${to.width}x${to.height}`); to.__hCard = true; } });
  }
  for (const K of [typeof HTMLCanvasElement !== 'undefined' && HTMLCanvasElement, typeof OffscreenCanvas !== 'undefined' && OffscreenCanvas]) {
    if (!K) continue;
    const gc = K.prototype.getContext;
    K.prototype.getContext = function (kind, opts, ...r) {
      const c = gc.call(this, kind, opts, ...r);
      if (c && /webgl/.test(kind)) this.__hGl = true;
      if (c && kind === '2d' && opts && opts.willReadFrequently) this.__hCpu = true;
      return c;
    };
    for (const n of ['toDataURL', 'toBlob', 'convertToBlob', 'transferToImageBitmap']) wrap(K.prototype, n, function () { note('readback', n, `${this.__hGl ? 'a WebGL canvas' : isCard(this) ? 'holds a card picture' : '2d'} ${this.width}x${this.height}`); });
  }
  if (typeof window.createImageBitmap === 'function') {
    const cib = window.createImageBitmap;
    window.createImageBitmap = function (src, ...r) { if (src && typeof src === 'object' && 'width' in src && (src.getContext || isCard(src))) note('readback', 'createImageBitmap', isCard(src) ? 'of a card canvas' : 'of a canvas'); return cib.call(this, src, ...r); };
  }
  // (a frame: one requestAnimationFrame callback, start to end; counted per tick)
  const raf = window.requestAnimationFrame.bind(window);
  let lastTs = null;
  window.requestAnimationFrame = (cb) => raf((ts) => {
    if (ts !== lastTs) { lastTs = ts; H.frameNo++; if (H.on) { H.frames++; if (H.cur) H.perFrame.push(H.cur); if (H.perFrame.length > 20000) H.perFrame.shift(); H.cur = {}; } }
    const was = H.inFrame; H.inFrame = true;
    try { cb(ts); } finally { H.inFrame = was; }
  });
  H.start = () => { H.t0 = performance.now(); H.sites = {}; H.frames = 0; H.perFrame = []; H.cur = {}; H.on = true; };
  H.stop = () => { H.on = false; if (H.cur) H.perFrame.push(H.cur); H.cur = null; return H.report(); };
  H.report = () => {
    const rows = Object.values(H.sites).map(({ lastFrame, ...r }) => r).sort((a, b) => b.inFrame - a.inFrame || b.outFrame - a.outFrame);
    const framesWith = (k) => H.perFrame.filter((f) => f[k] > 0).length;
    return { frames: H.frames, framesWithReadback: framesWith('readback'), framesWithStall: framesWith('stall'), rows };
  };
}

/** Rows of a report as text lines: in-frame count (in how many frames) / out-of-frame count, the kind, the API, the site. */
export function huntLines(rep, max = 40) {
  return rep.rows.slice(0, max).map((r) => `${String(r.inFrame).padStart(6)} in ${String(r.frames).padStart(5)} fr ${String(r.outFrame).padStart(6)} out  ${r.kind.padEnd(8)} ${r.api}${r.extra ? ` [${r.extra}]` : ''}  ${r.site}`);
}

/** The in-frame rows that break the zero-readback rule: every readback, and the stalls that are a wait for the card (getError, finish, clientWaitSync, getSyncParameter, readback-like queries). */
export const HARD_STALLS = new Set(['getError', 'finish', 'clientWaitSync', 'getSyncParameter', 'getQueryParameter', 'checkFramebufferStatus', 'getBufferSubData']);
export function huntOffenders(rep, { minFrames = 1, frac = 0 } = {}) {
  return rep.rows.filter((r) => r.inFrame > 0 && r.frames >= minFrames && r.frames >= frac * rep.frames && (r.kind === 'readback' ? !/^cpu /.test(r.extra) : HARD_STALLS.has(r.api)));
}
