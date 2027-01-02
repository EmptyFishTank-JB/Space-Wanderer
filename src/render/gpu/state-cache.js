// The context's state cache (docs/engine/gpu-frame-map.md "The state cache"): every pass of the card's frame sets the state it needs (its program, its textures on their units, its framebuffer,
// blending, depth, the viewport, the scissor) without knowing what the pass before it left, and about one call in six of a frame changes nothing (tools/gpu-frame-audit.mjs counts them). Each such
// call still crosses into the browser's GPU process and is validated there. This keeps a shadow of that state per context and lets a call through only when it would change something: the same
// calls, the same order, minus the ones that do nothing, so the pixels are the same bit for bit.
//
// How: own properties on the one context object (as diagnostics.js and readback-watch.js wrap theirs: nothing on the prototype, a stand-in context in a test may have only some calls). What is shadowed:
//   useProgram; activeTexture and bindTexture per unit and target; bindFramebuffer (draw and read apart: FRAMEBUFFER sets both); bindVertexArray; bindBuffer for ARRAY_BUFFER only (the element buffer is
//   the vertex array's own state, the uniform buffer's generic point moves with bindBufferBase: both always let through); enable / disable per capability; viewport, scissor; blendFunc(Separate) and
//   blendEquation(Separate) as their four- and two-value forms; blendColor, depthFunc, depthMask, colorMask, cullFace, frontFace, clearColor, clearDepth, polygonOffset; drawBuffers and readBuffer per
//   framebuffer (they are the framebuffer's own state); pixelStorei per parameter.
// What forgets it: deleteTexture / deleteFramebuffer / deleteVertexArray / deleteBuffer (an object deleted while bound is unbound by GL: the shadow says null), a lost and restored context (everything
// back to unknown), and ENGINE.cache off (every call let through; the shadow still kept, so turning it on again is exact). Unknown state is never skipped: the first call after a reset always goes.
// A call that would fail (a bad argument) leaves GL's state as it was while the shadow takes the new value: the frame's getError budget (gl-check.js) is zero, so none is expected; dropShadow() resets.
// Importable in Node: nothing runs on load.

/**
 * The engine's frame-architecture switches (tools/gpu-frame-audit.mjs --ab turns them all off and on to compare pictures byte for byte): cache, this state cache (?statecache=0 starts with it off);
 * unbind, a texture unit let go (bindTexture null) held back until a draw, a read, a copy or a texture call could see it, and dropped when the unit is bound again first (the passes let their
 * inputs go after each draw so a later pass never samples what it draws into; the next pass mostly binds the same texture again); streams, the per-frame vertex streams sent into storage kept from frame to frame instead of a new array and a new buffer each frame (gpu-sky.js stream).
 */
export const ENGINE = { cache: !(typeof location !== 'undefined' && /[?&]statecache=0\b/.test(location.search || '')), streams: true, unbind: true, boxes: true };
/** Every switch on (true) or off (false), or one by name. */
export function setEngine(on, which = null) {
  for (const f of flushers) f(); // (held unbinds made real before the rules change)
  for (const k of Object.keys(ENGINE)) if (!which || which === k) ENGINE[k] = !!on;
  return ENGINE;
}
const flushers = new Set();
/** The calls let through and skipped since the last take (per context: gl.__swCache.counts). */
export const cacheCounts = (gl) => (gl && gl.__swCache && gl.__swCache.counts) || null;

const NULLFB = {}; // (the default framebuffer, as a key)

/** Put the cache on a context (once). Returns gl. */
export function cacheGl(gl) {
  if (!gl || (gl.__swCache && gl.__swCache.counts)) return gl;
  const S = {
    prog: undefined, unit: undefined, real: undefined, tex: new Map(), draw: undefined, read: undefined, vao: undefined, abuf: undefined,
    on: new Map(), vp: null, sc: null, kv: new Map(), dbuf: new Map(), rbuf: new Map(), px: new Map(),
    pend: new Map(), counts: { through: 0, skipped: 0, deferred: 0 },
    scissorEpoch: 0, // (moved on by every call that touches the scissor, its box or its test, even one skipped: frame.js tells by it whether a pass stayed inside its box)
  };
  let flush = () => {}, syncUnit = () => {};
  gl.__swCache = S;
  const C = S.counts;
  flushers.add(() => { flush(); syncUnit(); });
  const reset = () => {
    S.prog = undefined; S.unit = undefined; S.real = undefined; S.tex.clear(); S.draw = undefined; S.read = undefined; S.vao = undefined; S.abuf = undefined;
    S.on.clear(); S.vp = null; S.sc = null; S.kv.clear(); S.dbuf.clear(); S.rbuf.clear(); S.px.clear(); S.pend.clear();
  };
  S.reset = reset;
  try { const cv = gl.canvas; if (cv && cv.addEventListener) { cv.addEventListener('webglcontextlost', reset); cv.addEventListener('webglcontextrestored', reset); } } catch { /* a stand-in */ }
  const has = (n) => typeof gl[n] === 'function';
  const orig = (n) => gl[n].bind(gl);
  const rawAct = has('activeTexture') ? orig('activeTexture') : null; // (the context's own, under the cache: the flush moves the unit and puts it back itself)
  const skip = () => { C.skipped++; };
  if (has('useProgram')) { const o = orig('useProgram'); gl.useProgram = (p) => { if (ENGINE.cache && S.prog === p) return skip(); S.prog = p; C.through++; o(p); }; }
  // (the active unit is sent lazily: activeTexture only says which unit the code means; GL's is moved there just before a call that depends on it, a bind that goes through or a texture
  // upload, parameter or query. A pass binding a unit to what it already holds sends nothing at all)
  if (rawAct) {
    syncUnit = () => { if (S.unit !== undefined && S.real !== S.unit) { rawAct(S.unit); S.real = S.unit; C.through++; } };
    gl.activeTexture = (u) => { if (!ENGINE.cache) { S.unit = S.real = u; C.through++; return rawAct(u); } if (S.unit === u) return skip(); S.unit = u; C.deferred++; };
  }
  if (has('bindTexture')) {
    const o = orig('bindTexture'), act = rawAct;
    gl.bindTexture = (t, x) => {
      const k = S.unit === undefined ? null : S.unit * 65536 + t; // (unit unknown: nothing kept)
      if (k === null) { flush(); syncUnit(); C.through++; return o(t, x); }
      x = x || null;
      if (ENGINE.cache && ENGINE.unbind && x === null && act) {
        // (a unit let go: held until something could see it, and dropped if the unit is bound again first)
        if (S.tex.has(k) && S.tex.get(k) === null) { S.pend.delete(k); return skip(); }
        S.pend.set(k, t); C.deferred++; return;
      }
      S.pend.delete(k);
      if (ENGINE.cache && S.tex.has(k) && S.tex.get(k) === x) return skip();
      S.tex.set(k, x);
      syncUnit(); C.through++; o(t, x);
    };
    // the held unbinds made real, each on its own unit, and the active unit put back: before anything that draws, reads, copies, changes a texture or asks the state
    flush = () => {
      if (!S.pend.size) return;
      for (const [k, t] of S.pend) {
        const u = Math.floor(k / 65536);
        if (S.real !== u) { act(u); S.real = u; C.through++; } // (GL's unit left where the last one was: synced to the code's before anything that depends on it)
        o(t, null); S.tex.set(k, null); C.through++;
      }
      S.pend.clear();
    };
    // (calls that act on the active unit's texture, or may ask for it: the code's unit made GL's first)
    const ON_UNIT = new Set(['texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'compressedTexImage3D',
      'compressedTexSubImage3D', 'copyTexImage2D', 'copyTexSubImage2D', 'copyTexSubImage3D', 'texParameteri', 'texParameterf', 'generateMipmap', 'getParameter', 'getTexParameter']);
    for (const n of ['drawArrays', 'drawElements', 'drawRangeElements', 'drawArraysInstanced', 'drawElementsInstanced', 'clear', 'clearBufferfv', 'clearBufferiv', 'clearBufferuiv', 'clearBufferfi',
      'blitFramebuffer', 'readPixels', 'copyTexImage2D', 'copyTexSubImage2D', 'copyTexSubImage3D', 'texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'texStorage2D', 'texStorage3D',
      'compressedTexImage2D', 'compressedTexSubImage2D', 'compressedTexImage3D', 'compressedTexSubImage3D', 'texParameteri', 'texParameterf', 'generateMipmap', 'getParameter', 'getTexParameter',
      'framebufferTexture2D', 'framebufferTextureLayer', 'invalidateFramebuffer', 'invalidateSubFramebuffer', 'checkFramebufferStatus', 'finish', 'flush', 'getError', 'isEnabled', 'deleteTexture']) {
      if (!has(n)) continue;
      const f = gl[n].bind(gl);
      gl[n] = ON_UNIT.has(n) ? (...a) => { if (S.pend.size) flush(); syncUnit(); return f(...a); } : (...a) => { if (S.pend.size) flush(); return f(...a); };
    }
  }
  if (has('bindFramebuffer')) {
    const o = orig('bindFramebuffer');
    gl.bindFramebuffer = (t, f) => {
      f = f || null;
      const both = t === 0x8D40, isDraw = both || t === 0x8CA9, isRead = both || t === 0x8CA8;
      if (ENGINE.cache && (!isDraw || S.draw === f) && (!isRead || S.read === f)) return skip();
      if (isDraw) S.draw = f; if (isRead) S.read = f;
      C.through++; o(t, f);
    };
  }
  if (has('bindVertexArray')) { const o = orig('bindVertexArray'); gl.bindVertexArray = (v) => { v = v || null; if (ENGINE.cache && S.vao === v) return skip(); S.vao = v; C.through++; o(v); }; }
  if (has('bindBuffer')) {
    const o = orig('bindBuffer');
    gl.bindBuffer = (t, b) => {
      if (t !== 0x8892) { C.through++; return o(t, b); } // (ARRAY_BUFFER only)
      b = b || null;
      if (ENGINE.cache && S.abuf === b) return skip();
      S.abuf = b; C.through++; o(t, b);
    };
  }
  if (has('deleteTexture')) { const o = orig('deleteTexture'); gl.deleteTexture = (x) => { if (x) for (const [k, v] of S.tex) if (v === x) S.tex.set(k, null); o(x); }; }
  if (has('deleteFramebuffer')) { const o = orig('deleteFramebuffer'); gl.deleteFramebuffer = (f) => { if (f) { if (S.draw === f) S.draw = null; if (S.read === f) S.read = null; S.dbuf.delete(f); S.rbuf.delete(f); } o(f); }; }
  if (has('deleteVertexArray')) { const o = orig('deleteVertexArray'); gl.deleteVertexArray = (v) => { if (v && S.vao === v) S.vao = null; o(v); }; }
  if (has('deleteBuffer')) { const o = orig('deleteBuffer'); gl.deleteBuffer = (b) => { if (b && S.abuf === b) S.abuf = null; o(b); }; }
  if (has('deleteProgram')) { const o = orig('deleteProgram'); gl.deleteProgram = (p) => { if (p && S.prog === p) S.prog = undefined; o(p); }; } // (still in use until another is: unknown is the safe answer)
  if (has('enable')) { const o = orig('enable'); gl.enable = (c) => { if (c === 0x0C11) S.scissorEpoch++; if (ENGINE.cache && S.on.get(c) === true) return skip(); S.on.set(c, true); C.through++; o(c); }; }
  if (has('disable')) { const o = orig('disable'); gl.disable = (c) => { if (c === 0x0C11) S.scissorEpoch++; if (ENGINE.cache && S.on.get(c) === false) return skip(); S.on.set(c, false); C.through++; o(c); }; }
  const box = (name, key) => {
    if (!has(name)) return;
    const o = orig(name);
    gl[name] = (x, y, w, h) => {
      if (key === 'sc') S.scissorEpoch++;
      const v = S[key];
      if (ENGINE.cache && v && v[0] === x && v[1] === y && v[2] === w && v[3] === h) return skip();
      S[key] = [x, y, w, h]; C.through++; o(x, y, w, h);
    };
  };
  box('viewport', 'vp'); box('scissor', 'sc');
  // (fixed-function values: kept as one string per key; blendFunc and blendFuncSeparate share theirs, as do the two blendEquations)
  const kv = (name, key, norm) => {
    if (!has(name)) return;
    const o = orig(name);
    gl[name] = (...a) => {
      const v = norm ? norm(a) : a.join(',');
      if (ENGINE.cache && S.kv.get(key) === v) return skip();
      S.kv.set(key, v); C.through++; o(...a);
    };
  };
  kv('blendFunc', 'bf', (a) => `${a[0]},${a[1]},${a[0]},${a[1]}`);
  kv('blendFuncSeparate', 'bf');
  kv('blendEquation', 'be', (a) => `${a[0]},${a[0]}`);
  kv('blendEquationSeparate', 'be');
  for (const n of ['blendColor', 'depthFunc', 'depthMask', 'colorMask', 'cullFace', 'frontFace', 'clearColor', 'clearDepth', 'polygonOffset']) kv(n, n);
  // (the framebuffer's own state: kept per framebuffer bound when it is set)
  if (has('drawBuffers')) {
    const o = orig('drawBuffers');
    gl.drawBuffers = (list) => {
      const f = S.draw === undefined ? undefined : S.draw || NULLFB, v = Array.prototype.join.call(list, ',');
      if (ENGINE.cache && f !== undefined && S.dbuf.get(f) === v) return skip();
      if (f !== undefined) S.dbuf.set(f, v);
      C.through++; o(list);
    };
  }
  if (has('readBuffer')) {
    const o = orig('readBuffer');
    gl.readBuffer = (b) => {
      const f = S.read === undefined ? undefined : S.read || NULLFB;
      if (ENGINE.cache && f !== undefined && S.rbuf.get(f) === b) return skip();
      if (f !== undefined) S.rbuf.set(f, b);
      C.through++; o(b);
    };
  }
  if (has('pixelStorei')) { const o = orig('pixelStorei'); gl.pixelStorei = (p, v) => { if (ENGINE.cache && S.px.get(p) === v) return skip(); S.px.set(p, v); C.through++; o(p, v); }; }
  return gl;
}
/** Forget everything the cache knows about a context (the next call of each kind goes through): for code that changed the state behind it. */
export function dropShadow(gl) { if (gl && gl.__swCache) gl.__swCache.reset(); }
/** The context's scissor epoch (state-cache.js counts every call touching the scissor), or null where the context has no cache: frame.js then takes every pass as drawing the whole picture. */
export const scissorEpoch = (gl) => { const c = gl && gl.__swCache; return c && typeof c.scissorEpoch === 'number' ? c.scissorEpoch : null; };
/**
 * What the shadow knows of a value the context answers only by waiting: getParameter(COLOR_WRITEMASK) and getParameter(SCISSOR_BOX) cross to the browser's GPU process and wait for everything queued
 * before them (about 0.1 ms each on an idle pipeline, more behind a frame's work: tools/d3d-pack-cost.mjs). 'colorMask': [r, g, b, a] as booleans; 'scissor': [x, y, w, h]. null where it is not
 * known (no cache on the context, or nothing set since a reset or a lost context): ask the context then. The shadow is kept with ENGINE.cache off too.
 */
export function shadowState(gl, what) {
  const S = gl && gl.__swCache;
  if (!S || !S.kv) return null;
  if (what === 'scissor') return S.sc ? [...S.sc] : null;
  if (what === 'colorMask') {
    const v = S.kv.get('colorMask');
    return typeof v === 'string' ? v.split(',').map((x) => !(x === 'false' || x === '0' || x === '' || x === 'null' || x === 'undefined' || x === 'NaN')) : null; // (as GL takes them: JavaScript's truth)
  }
  return null;
}
