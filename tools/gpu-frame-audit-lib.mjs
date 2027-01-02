// The card frame's audit, its parts (tools/gpu-frame-audit.mjs; docs/engine/gpu-frame-map.md): the probe put in the page before the game loads, which wraps every WebGL2 call on the prototype and
// counts it per pass and per frame, and the summaries made from what it counted. Pure apart from the probe (a function whose source runs in the page); importable in Node.
//
// What a pass is: the span between a GpuFrame begin() and its commit() (src/render/gpu/frame.js), named after the function and file that called begin (the tool patches the prototype once the game has
// loaded: window.__fa.passBegin / passEnd). Outside such a span, every useProgram and bindFramebuffer names the span after its own caller (the post passes, the composer, the map's canvas).
// What is counted, per pass a frame (a frame: one requestAnimationFrame tick):
//   draw (calls), inst (instanced calls), verts (vertices x instances), fs (non-instanced draws of at most 6 vertices: a full-screen or full-box pass) and fsPx (their pixels: the viewport, or the
//   scissor box where the scissor is on), prog (useProgram) and progRed (to the program already in use), tex / texRed (bindTexture, and those to what the unit already held), act / actRed
//   (activeTexture), fb / fbRed (bindFramebuffer), vao / vaoRed, buf / bufRed (bindBuffer, ARRAY/UNIFORM/PIXEL buffers: the element buffer is the vertex array's), state / stateRed (enable, disable,
//   blend, depth, mask, viewport, scissor, clear values...), uni / uniB (uniform* calls and their bytes), ubo (bindBufferBase/Range), bufUp / bufB / realloc (bufferData and bufferSubData, their bytes,
//   and bufferData on a buffer that already had storage: a reallocation), texUp / texB (texImage, texSubImage, copyTex), blit / blitPx, clear, query (getParameter, get*Location, get*Parameter: calls that
//   may wait on the card's process), err (getError), other (any other call).
// Render targets: every texture and renderbuffer's storage (format, size, bytes), and per frame the framebuffers drawn into with their attachments.
// The card's own time per pass (EXT_disjoint_timer_query_webgl2, where the card has it and --gputime asks): one TIME_ELAPSED query per span, read back frames later when available (never waited for).

/** The probe: installed with page.addInitScript(frameProbe) before the game's first module. window.__fa. */
export function frameProbe() {
  if (typeof WebGL2RenderingContext === 'undefined') return;
  const A = (window.__fa = { on: false, frames: [], cur: null, label: '(none)', pass: null, timing: false, gpu: {}, gpuN: {}, live: new Map(), fbs: new Map(), max: 600 });
  const P = WebGL2RenderingContext.prototype;
  const SKIP = /(render\/gpu\/frame\.js|state-cache\.js|gpu-frame-audit)/;
  const caller = () => {
    const s = (new Error().stack || '').split('\n');
    for (const l of s) {
      if (SKIP.test(l) || !l.includes('/src/')) continue;
      const m = l.match(/at (?:new )?([\w$.<>]+)? ?\(?[^()]*\/src\/([^?#)\s]+?)\.js/);
      if (m) { const fn = (m[1] || '').split('.').pop(); return `${m[2].split('/').pop()}${fn && fn !== '<anonymous>' ? ':' + fn : ''}`; }
    }
    return '(outside src)';
  };
  const fresh = () => ({ L: {}, fbs: {}, up: {} });
  const Z = () => ({ draw: 0, inst: 0, verts: 0, fs: 0, fsPx: 0, prog: 0, progRed: 0, tex: 0, texRed: 0, act: 0, actRed: 0, fb: 0, fbRed: 0, vao: 0, vaoRed: 0, buf: 0, bufRed: 0, state: 0, stateRed: 0, uni: 0, uniB: 0, ubo: 0, bufUp: 0, bufB: 0, realloc: 0, texUp: 0, texB: 0, blit: 0, blitPx: 0, clear: 0, query: 0, err: 0, other: 0, fsRes: {} });
  A.cur = fresh();
  const C = () => { const L = A.cur.L; return L[A.label] || (L[A.label] = Z()); };
  // (the shadow of the context's state, per context: what each call would change, so a call that changes nothing is seen)
  const S = new WeakMap();
  const st = (gl) => { let s = S.get(gl); if (!s) { s = { prog: null, unit: 0, tex: new Map(), draw: null, read: null, vao: null, buf: new Map(), on: new Map(), kv: new Map(), vp: [0, 0, 0, 0], sc: [0, 0, 0, 0], bufHas: new WeakSet() }; S.set(gl, s); } return s; };
  // (the time per span: a query begun when a span starts, ended when the next does)
  let ext = null, open = null;
  const pending = [];
  const timeSpan = (gl, label) => { A.self = true; try { timeSpan0(gl, label); } finally { A.self = false; } };
  const timeSpan0 = (gl, label) => {
    if (!A.timing || !A.on) return;
    if (ext === null) { try { ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') || false; } catch { ext = false; } }
    if (!ext) return;
    try {
      if (open) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(open); open = null; }
      if (label != null && pending.length < 400) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); open = { q, label, gl }; }
    } catch { open = null; }
  };
  const pollTime = () => { A.self = true; try { pollTime0(); } finally { A.self = false; } };
  const pollTime0 = () => {
    if (!ext || !pending.length) return;
    const gl = pending[0].gl;
    let bad = false;
    try { bad = !!gl.getParameter(ext.GPU_DISJOINT_EXT); } catch { /* fine */ }
    while (pending.length) {
      const p = pending[0];
      let ready = false;
      try { ready = !!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE); } catch { ready = true; }
      if (!ready) break;
      pending.shift();
      try { if (!bad) { const ms = Number(gl.getQueryParameter(p.q, gl.QUERY_RESULT)) / 1e6; A.gpu[p.label] = (A.gpu[p.label] || 0) + ms; A.gpuN[p.label] = (A.gpuN[p.label] || 0) + 1; } gl.deleteQuery(p.q); } catch { /* lost */ }
    }
  };
  const relabel = (gl, l) => { if (l !== A.label) { A.label = l; timeSpan(gl, l); } };
  A.passBegin = (gl) => { if (!A.on) return; A.pass = caller(); relabel(gl, A.pass); };
  A.passEnd = (gl) => { if (!A.on) return; A.pass = null; relabel(gl, '(between passes)'); };
  const BPP = { 0x8058: 4, 0x881A: 8, 0x8814: 16, 0x822E: 4, 0x822D: 2, 0x822F: 4, 0x8230: 8, 0x8C3A: 4, 0x8CAC: 4, 0x88F0: 4, 0x81A6: 4, 0x81A5: 2, 0x8229: 1, 0x822B: 2, 0x8051: 3, 0x8C43: 4, 0x881B: 6, 0x8815: 12, 0x8232: 1, 0x8236: 4, 0x8235: 4, 0x8D7C: 4, 0x8D76: 8, 0x8D70: 16, 0x8D88: 8, 0x8D82: 16, 0x8C41: 3, 0x8F97: 4, 0x8059: 4, 0x8D62: 2, 0x8056: 2, 0x8057: 2, 0x8231: 1, 0x8233: 2, 0x8234: 2, 0x8237: 4, 0x8238: 4, 0x8239: 8, 0x823A: 8, 0x823B: 2, 0x823C: 2, 0x823D: 4, 0x823E: 4, 0x8F95: 2, 0x8F96: 2, 0x8F94: 1, 0x8C3D: 4, 0x906F: 4 };
  const NAME = { 0x8058: 'RGBA8', 0x881A: 'RGBA16F', 0x8814: 'RGBA32F', 0x822E: 'R32F', 0x822D: 'R16F', 0x822F: 'RG16F', 0x8230: 'RG32F', 0x8C3A: 'R11F_G11F_B10F', 0x8CAC: 'DEPTH32F', 0x88F0: 'DEPTH24_STENCIL8', 0x81A6: 'DEPTH24', 0x81A5: 'DEPTH16', 0x8229: 'R8', 0x822B: 'RG8', 0x8051: 'RGB8', 0x8C43: 'SRGB8_A8', 0x881B: 'RGB16F', 0x8815: 'RGB32F', 0x8D7C: 'RGBA8UI', 0x8236: 'R32UI', 0x8C3D: 'RGB9_E5', 0x1908: 'RGBA', 0x1907: 'RGB', 0x1903: 'RED', 0x8227: 'RG', 0x1909: 'LUMINANCE', 0x1906: 'ALPHA' };
  const TYPEB = { 0x1401: 1, 0x1400: 1, 0x1403: 2, 0x1402: 2, 0x1405: 4, 0x1404: 4, 0x1406: 4, 0x140B: 2, 0x8D61: 2 }, COMPS = { 0x1908: 4, 0x1907: 3, 0x1903: 1, 0x8227: 2, 0x1909: 1, 0x190A: 2, 0x1906: 1, 0x8D99: 4, 0x8D94: 1, 0x8228: 2, 0x8D98: 3 };
  const store = (gl, target, fmt, w, h, d, levels, type, unsizedFmt) => {
    const s = st(gl), unitKey = s.unit + ':' + target, obj = target === 0x8D41 ? s.rb : s.tex.get(unitKey);
    if (!obj) return;
    let bpp = BPP[fmt];
    if (!bpp) bpp = (COMPS[unsizedFmt || fmt] || 4) * (TYPEB[type] || 1);
    let bytes = 0;
    for (let l = 0, W = w, H = h; l < Math.max(1, levels); l++, W = Math.max(1, W >> 1), H = Math.max(1, H >> 1)) bytes += W * H * Math.max(1, d) * bpp;
    A.live.set(obj, { fmt: NAME[fmt] || ('0x' + fmt.toString(16)), w, h, d, levels, bytes, rb: target === 0x8D41 });
  };
  const fbAttach = (gl, target, att, obj) => {
    const s = st(gl), fb = target === 0x8CA8 ? s.read : s.draw;
    if (!fb) return;
    let m = A.fbs.get(fb);
    if (!m) { m = new Map(); A.fbs.set(fb, m); }
    if (obj) m.set(att, obj); else m.delete(att);
  };
  const fbDesc = (fb) => {
    if (!fb) return 'canvas';
    const m = A.fbs.get(fb);
    if (!m) return '?';
    return [...m].sort((a, b) => a[0] - b[0]).map(([att, o]) => { const t = A.live.get(o); return t ? `${t.fmt}${t.d > 1 ? '[' + t.d + ']' : ''} ${t.w}x${t.h}` : '?'; }).join(' + ');
  };
  const site = () => {
    const s = (new Error().stack || '').split('\n');
    for (const l of s) { if (SKIP.test(l) || !l.includes('/src/')) continue; const m = l.match(/\/src\/([^?#)\s]+?)(?:\?[^:]*)?:(\d+):\d+/); if (m) return `${m[1]}:${m[2]}`; }
    return '(outside src)';
  };
  const upAt = (kind, bytes) => { if (bytes > 4096) { const k = `${kind} ${site()}`; A.cur.up[k] = (A.cur.up[k] || 0) + bytes; } };
  const red = (c, k, same) => { c[k]++; if (same) c[k + 'Red']++; };
  const kvSame = (s, key, a) => { const v = Array.prototype.join.call(a, ','); const same = s.kv.get(key) === v; s.kv.set(key, v); return same; };
  const wrap = (name, f) => { const o = P[name]; if (typeof o !== 'function') return; P[name] = function (...a) { if (A.on && !A.self) { try { f.call(this, a); } catch { /* counting only */ } } return o.apply(this, a); }; };
  const wrapPre = (name, f) => { const o = P[name]; if (typeof o !== 'function') return; P[name] = function (...a) { try { f.call(this, a); } catch { /* shadow only */ } return o.apply(this, a); }; }; // (shadow kept even when not counting: so the first counted frame knows the state)
  // draws
  const drawn = (gl, verts, inst) => {
    const c = C(), s = st(gl);
    c.draw++; if (inst) c.inst++; c.verts += verts * (inst || 1);
    if (!inst && verts <= 6) {
      const box = s.on.get(0x0C11) ? s.sc : s.vp, px = Math.max(0, box[2]) * Math.max(0, box[3]);
      c.fs++; c.fsPx += px;
      const k = `${box[2]}x${box[3]} -> ${fbDesc(s.draw)}`; c.fsRes[k] = (c.fsRes[k] || 0) + 1;
    }
    const fb = fbDesc(s.draw); A.cur.fbs[fb] = (A.cur.fbs[fb] || 0) + 1;
  };
  wrap('drawArrays', function (a) { drawn(this, a[2], 0); });
  wrap('drawElements', function (a) { drawn(this, a[1], 0); });
  wrap('drawRangeElements', function (a) { drawn(this, a[3], 0); });
  wrap('drawArraysInstanced', function (a) { drawn(this, a[2], a[3]); });
  wrap('drawElementsInstanced', function (a) { drawn(this, a[1], a[4]); });
  // bindings (shadow always, counted when on)
  wrapPre('useProgram', function (a) { const s = st(this); if (A.on) { if (!A.pass) relabel(this, caller()); red(C(), 'prog', s.prog === a[0]); } s.prog = a[0]; });
  wrapPre('activeTexture', function (a) { const s = st(this); if (A.on) red(C(), 'act', s.unit === a[0] - 0x84C0); s.unit = a[0] - 0x84C0; });
  wrapPre('bindTexture', function (a) { const s = st(this), k = s.unit + ':' + a[0]; if (A.on) red(C(), 'tex', s.tex.has(k) && s.tex.get(k) === a[1]); s.tex.set(k, a[1]); });
  wrapPre('bindFramebuffer', function (a) {
    const s = st(this), t = a[0], f = a[1] || null;
    if (A.on) { if (!A.pass) relabel(this, caller()); red(C(), 'fb', t === 0x8D40 ? s.draw === f && s.read === f : t === 0x8CA9 ? s.draw === f : s.read === f); }
    if (t === 0x8D40 || t === 0x8CA9) s.draw = f; if (t === 0x8D40 || t === 0x8CA8) s.read = f;
  });
  wrapPre('bindRenderbuffer', function (a) { st(this).rb = a[1]; if (A.on) C().other++; });
  wrapPre('bindVertexArray', function (a) { const s = st(this); if (A.on) red(C(), 'vao', s.vao === (a[0] || null)); s.vao = a[0] || null; });
  wrapPre('bindBuffer', function (a) { const s = st(this); if (a[0] === 0x8893) { if (A.on) C().buf++; return; } if (A.on) red(C(), 'buf', s.buf.has(a[0]) && s.buf.get(a[0]) === a[1]); s.buf.set(a[0], a[1]); });
  wrapPre('deleteTexture', function (a) { const s = st(this); for (const [k, v] of s.tex) if (v === a[0]) s.tex.set(k, null); A.live.delete(a[0]); if (A.on) C().other++; });
  wrapPre('deleteRenderbuffer', function (a) { A.live.delete(a[0]); });
  wrapPre('deleteFramebuffer', function (a) { const s = st(this); if (s.draw === a[0]) s.draw = null; if (s.read === a[0]) s.read = null; A.fbs.delete(a[0]); if (A.on) C().other++; });
  wrapPre('deleteVertexArray', function (a) { const s = st(this); if (s.vao === a[0]) s.vao = null; });
  wrapPre('deleteBuffer', function (a) { const s = st(this); for (const [k, v] of s.buf) if (v === a[0]) s.buf.set(k, null); });
  wrapPre('deleteProgram', function () { if (A.on) C().other++; });
  // state
  for (const n of ['enable', 'disable']) wrapPre(n, function (a) { const s = st(this), v = n === 'enable'; if (A.on) red(C(), 'state', s.on.has(a[0]) && s.on.get(a[0]) === v); s.on.set(a[0], v); });
  wrapPre('viewport', function (a) { const s = st(this); if (A.on) red(C(), 'state', s.vp.join() === a.join()); s.vp = a.slice(0, 4); });
  wrapPre('scissor', function (a) { const s = st(this); if (A.on) red(C(), 'state', s.sc.join() === a.join()); s.sc = a.slice(0, 4); });
  for (const n of ['blendFunc', 'blendFuncSeparate', 'blendEquation', 'blendEquationSeparate', 'blendColor', 'depthFunc', 'depthMask', 'colorMask', 'cullFace', 'frontFace', 'clearColor', 'clearDepth', 'clearStencil', 'polygonOffset', 'stencilFunc', 'stencilOp', 'stencilMask', 'stencilFuncSeparate', 'stencilOpSeparate', 'lineWidth', 'pixelStorei', 'readBuffer', 'sampleCoverage', 'depthRange', 'hint']) {
    wrapPre(n, function (a) { const s = st(this), key = n === 'pixelStorei' ? n + a[0] : n; const same = kvSame(s, key, n === 'pixelStorei' ? [a[1]] : n === 'readBuffer' ? [a[0], s.read] : a); if (A.on) red(C(), 'state', same); });
  }
  wrapPre('drawBuffers', function (a) { const s = st(this); const same = kvSame(s, 'drawBuffers', [a[0].join('|'), s.draw]); if (A.on) red(C(), 'state', same); });
  // uniforms
  for (const n of Object.getOwnPropertyNames(P)) {
    const m = /^uniform(Matrix)?([234](?:x[234])?|[1234])(f|i|ui)v?$/.exec(n);
    if (!m) continue;
    const vec = n.endsWith('v');
    wrap(n, function (a) {
      const c = C(); c.uni++;
      if (vec) { const d = m[1] ? a[2] : a[1]; c.uniB += (d && d.length ? (a[m[1] ? 4 : 3] || d.length) : 0) * 4; } else c.uniB += (a.length - 1) * 4;
    });
  }
  wrap('bindBufferBase', function () { C().ubo++; });
  wrap('bindBufferRange', function () { C().ubo++; });
  wrap('uniformBlockBinding', function () { C().ubo++; });
  // uploads
  const sizeOf = (d) => (d == null ? 0 : typeof d === 'number' ? d : d.byteLength || 0);
  wrapPre('bufferData', function (a) {
    const s = st(this), b = s.buf.get(a[0]) ?? null, key = a[0] === 0x8893 ? null : b;
    if (A.on) { const c = C(), by = a[3] != null && typeof a[1] === 'object' ? (a[4] || (sizeOf(a[1]) - (a[3] * (a[1].BYTES_PER_ELEMENT || 1)))) : sizeOf(a[1]); c.bufUp++; c.bufB += by; if (key && s.bufHas.has(key)) c.realloc++; upAt('bufferData', by); }
    if (key) s.bufHas.add(key);
  });
  wrap('bufferSubData', function (a) { const c = C(), by = a[4] != null ? a[4] * ((a[2] && a[2].BYTES_PER_ELEMENT) || 1) : sizeOf(a[2]) - (a[3] || 0) * ((a[2] && a[2].BYTES_PER_ELEMENT) || 1); c.bufUp++; c.bufB += by; upAt('bufferSubData', by); });
  const texBytes = (w, h, d, fmt, type) => w * h * (d || 1) * (COMPS[fmt] || 4) * (TYPEB[type] || 1);
  wrapPre('texImage2D', function (a) {
    let w, h, fmt, type, ifmt = a[2];
    if (a.length >= 8 && typeof a[3] === 'number' && typeof a[4] === 'number') { w = a[3]; h = a[4]; fmt = a[6]; type = a[7]; } else { const src = a[5]; w = (src && (src.width || src.videoWidth)) || 0; h = (src && (src.height || src.videoHeight)) || 0; fmt = a[3]; type = a[4]; }
    if (a[1] === 0) store(this, a[0], ifmt, w, h, 1, 1, type, fmt);
    if (A.on) { const c = C(), by = texBytes(w, h, 1, fmt, type); c.texUp++; c.texB += by; upAt('texImage2D', by); }
  });
  wrapPre('texImage3D', function (a) { if (a[1] === 0) store(this, a[0], a[2], a[3], a[4], a[5], 1, a[8], a[7]); if (A.on) { const c = C(), by = texBytes(a[3], a[4], a[5], a[7], a[8]); c.texUp++; c.texB += by; upAt('texImage3D', by); } });
  wrap('texSubImage2D', function (a) { const c = C(); c.texUp++; let by; if (typeof a[4] === 'number' && typeof a[5] === 'number' && a.length >= 9) by = texBytes(a[4], a[5], 1, a[6], a[7]); else { const src = a[6]; by = texBytes((src && src.width) || 0, (src && src.height) || 0, 1, a[4], a[5]); } c.texB += by; upAt('texSubImage2D', by); });
  wrap('texSubImage3D', function (a) { const c = C(), by = texBytes(a[5], a[6], a[7], a[8], a[9]); c.texUp++; c.texB += by; upAt('texSubImage3D', by); });
  for (const n of ['copyTexSubImage2D', 'copyTexImage2D', 'copyTexSubImage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'generateMipmap']) wrap(n, function () { C().texUp++; });
  wrapPre('texStorage2D', function (a) { store(this, a[0], a[2], a[3], a[4], 1, a[1]); if (A.on) C().other++; });
  wrapPre('texStorage3D', function (a) { store(this, a[0], a[2], a[3], a[4], a[5], a[1]); if (A.on) C().other++; });
  wrapPre('renderbufferStorage', function (a) { store(this, 0x8D41, a[1], a[2], a[3], 1, 1); });
  wrapPre('renderbufferStorageMultisample', function (a) { store(this, 0x8D41, a[2], a[3], a[4], Math.max(1, a[1]), 1); });
  wrapPre('framebufferTexture2D', function (a) { fbAttach(this, a[0], a[1], a[3]); });
  wrapPre('framebufferTextureLayer', function (a) { fbAttach(this, a[0], a[1], a[2]); });
  wrapPre('framebufferRenderbuffer', function (a) { fbAttach(this, a[0], a[1], a[3]); });
  wrap('blitFramebuffer', function (a) { const c = C(); c.blit++; c.blitPx += Math.abs((a[6] - a[4]) * (a[7] - a[5])); });
  wrap('clear', function () { C().clear++; });
  wrap('clearBufferfv', function () { C().clear++; }); wrap('clearBufferuiv', function () { C().clear++; }); wrap('clearBufferiv', function () { C().clear++; }); wrap('clearBufferfi', function () { C().clear++; });
  for (const n of ['getParameter', 'getUniformLocation', 'getAttribLocation', 'getProgramParameter', 'getShaderParameter', 'getUniformBlockIndex', 'getActiveUniform', 'getExtension', 'isEnabled', 'checkFramebufferStatus', 'getQueryParameter', 'getSyncParameter', 'isContextLost']) wrap(n, function () { C().query++; });
  wrap('getError', function () { C().err++; });
  const known = new Set(['drawArrays', 'drawElements', 'drawRangeElements', 'drawArraysInstanced', 'drawElementsInstanced', 'useProgram', 'activeTexture', 'bindTexture', 'bindFramebuffer', 'bindRenderbuffer', 'bindVertexArray', 'bindBuffer', 'deleteTexture', 'deleteRenderbuffer', 'deleteFramebuffer', 'deleteVertexArray', 'deleteBuffer', 'deleteProgram', 'enable', 'disable', 'viewport', 'scissor', 'drawBuffers', 'bindBufferBase', 'bindBufferRange', 'uniformBlockBinding', 'bufferData', 'bufferSubData', 'texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'renderbufferStorage', 'renderbufferStorageMultisample', 'framebufferTexture2D', 'framebufferTextureLayer', 'framebufferRenderbuffer', 'blitFramebuffer', 'clear', 'clearBufferfv', 'clearBufferuiv', 'clearBufferiv', 'clearBufferfi', 'getError', 'getParameter', 'getUniformLocation', 'getAttribLocation', 'getProgramParameter', 'getShaderParameter', 'getUniformBlockIndex', 'getActiveUniform', 'getExtension', 'isEnabled', 'checkFramebufferStatus', 'getQueryParameter', 'getSyncParameter', 'isContextLost', 'copyTexSubImage2D', 'copyTexImage2D', 'copyTexSubImage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'generateMipmap', 'beginQuery', 'endQuery', 'createQuery', 'deleteQuery']);
  for (const n of Object.getOwnPropertyNames(P)) {
    if (known.has(n) || /^uniform/.test(n) || n === 'constructor') continue;
    const d = Object.getOwnPropertyDescriptor(P, n);
    if (!d || typeof d.value !== 'function') continue;
    wrap(n, function () { C().other++; });
  }
  // (a frame: one tick of the screen; the record closed at the next tick's first callback)
  const raf = window.requestAnimationFrame.bind(window), rnow = performance.now.bind(performance); // (the real clock: a tool may hold performance.now after this)
  let lastTs = null;
  A.ms = []; A.timeOn = false;
  window.requestAnimationFrame = (cb) => raf((ts) => {
    if (ts !== lastTs) {
      if (A.on && A.cur.ran) { delete A.cur.ran; A.frames.push(A.cur); if (A.frames.length > A.max) A.frames.shift(); }
      A.cur = fresh(); lastTs = ts; A.label = '(frame start)'; A.pass = null;
      pollTime();
    }
    const t0 = rnow();
    try { cb(ts); } finally {
      if (A.on) A.cur.ran = true;
      if (A.timeOn) A.ms.push(rnow() - t0);
      if (A.on && A.timing && open) { const g = open.gl; timeSpan(g, null); }
    }
  });
  A.start = () => { A.frames = []; A.gpu = {}; A.gpuN = {}; A.on = true; };
  A.stop = () => { A.on = false; return A.frames; };
  A.memory = () => {
    const out = {};
    let total = 0;
    for (const t of A.live.values()) { const k = `${t.rb ? 'rb ' : ''}${t.fmt}`; out[k] = (out[k] || 0) + t.bytes; total += t.bytes; }
    const top = [...A.live.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 10).map((t) => ({ fmt: t.fmt, w: t.w, h: t.h, d: t.d, levels: t.levels, bytes: t.bytes }));
    return { total, byFormat: out, count: A.live.size, top };
  };
}

const COUNTERS = ['draw', 'inst', 'verts', 'fs', 'fsPx', 'prog', 'progRed', 'tex', 'texRed', 'act', 'actRed', 'fb', 'fbRed', 'vao', 'vaoRed', 'buf', 'bufRed', 'state', 'stateRed', 'uni', 'uniB', 'ubo', 'bufUp', 'bufB', 'realloc', 'texUp', 'texB', 'blit', 'blitPx', 'clear', 'query', 'err', 'other'];
export { COUNTERS };

/** The frames' records summed per pass and divided by the frame count (a mean frame), the passes in their order of first appearance, and the total. fsRes kept as the union of each pass's. */
export function summarize(frames) {
  const n = frames.length || 1, order = [], per = {}, fbs = {}, up = {};
  for (const f of frames) {
    for (const [label, c] of Object.entries(f.L)) {
      if (!per[label]) { per[label] = { fsRes: {} }; for (const k of COUNTERS) per[label][k] = 0; order.push(label); }
      for (const k of COUNTERS) per[label][k] += c[k] || 0;
      for (const [r, m] of Object.entries(c.fsRes || {})) per[label].fsRes[r] = (per[label].fsRes[r] || 0) + m;
    }
    for (const [fb, m] of Object.entries(f.fbs || {})) fbs[fb] = (fbs[fb] || 0) + m;
    for (const [k, m] of Object.entries(f.up || {})) up[k] = (up[k] || 0) + m;
  }
  for (const k of Object.keys(up)) up[k] = Math.round(up[k] / n);
  const total = {};
  for (const k of COUNTERS) total[k] = 0;
  for (const l of order) { for (const k of COUNTERS) { per[l][k] = +(per[l][k] / n).toFixed(2); total[k] += per[l][k]; } for (const r of Object.keys(per[l].fsRes)) per[l].fsRes[r] = +(per[l].fsRes[r] / n).toFixed(2); }
  for (const k of COUNTERS) total[k] = +total[k].toFixed(2);
  for (const k of Object.keys(fbs)) fbs[k] = +(fbs[k] / n).toFixed(2);
  const calls = (c) => c.draw + c.prog + c.tex + c.act + c.fb + c.vao + c.buf + c.state + c.uni + c.ubo + c.bufUp + c.texUp + c.blit + c.clear + c.query + c.err + c.other;
  const redundant = (c) => c.progRed + c.texRed + c.actRed + c.fbRed + c.vaoRed + c.bufRed + c.stateRed;
  return { frames: frames.length, order, per, total, calls: +calls(total).toFixed(1), redundant: +redundant(total).toFixed(1), drawnInto: fbs, uploads: Object.fromEntries(Object.entries(up).sort((a, b) => b[1] - a[1]).slice(0, 12)) };
}

/** Frame times (ms) to the pacing numbers: median, p90, p99, worst, and the count over 16.7 ms. */
export function pacing(ms) {
  const s = [...ms].sort((a, b) => a - b), q = (p) => (s.length ? s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))] : 0);
  return { n: s.length, median: +q(0.5).toFixed(2), p90: +q(0.9).toFixed(2), p99: +q(0.99).toFixed(2), worst: +(s[s.length - 1] || 0).toFixed(2), over16: s.filter((x) => x > 16.7).length };
}

/** One scene's summary as markdown: a table of passes (the counts that matter most), and the totals. */
export function sceneTable(sum) {
  const H = ['pass', 'draw', 'inst', 'fs', 'fs px', 'prog', 'prog red', 'tex', 'tex red', 'act red', 'fb', 'fb red', 'state', 'state red', 'uni', 'uni B', 'buf up B', 'tex up B', 'blit px', 'query', 'getError', 'other'];
  const row = (l, c) => [l, c.draw, c.inst, c.fs, Math.round(c.fsPx), c.prog, c.progRed, c.tex, c.texRed, c.actRed, c.fb, c.fbRed, c.state, c.stateRed, c.uni, Math.round(c.uniB), Math.round(c.bufB), Math.round(c.texB), Math.round(c.blitPx), c.query, c.err, c.other];
  const lines = ['| ' + H.join(' | ') + ' |', '|' + H.map(() => '---').join('|') + '|'];
  for (const l of sum.order) lines.push('| ' + row(l, sum.per[l]).join(' | ') + ' |');
  lines.push('| **total** | ' + row('', sum.total).slice(1).map((v) => `**${v}**`).join(' | ') + ' |');
  return lines.join('\n');
}
