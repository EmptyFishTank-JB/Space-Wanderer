// The GL ledger: a page's live WebGL objects and an estimate of the bytes they hold, kept by wrapping the context's create*, delete*, bind*,
// texImage*, texStorage*, bufferData and renderbufferStorage* calls (docs/crash-memory/README.md). For the measuring tools only
// (tools/world-soak.mjs, tools/flora-v4-shots.mjs --ledger): the game never loads it.
//   installLedger   passed to Playwright's addInitScript: wraps WebGL2RenderingContext (and WebGLRenderingContext) before the game runs
//   ledgerReport    passed to page.evaluate: { live: { texture: n, ... }, bytes: { texture, buffer, renderbuffer, total }, sites: [...the 12 biggest], lost }
// An object is counted from its create until its delete, or until the garbage collector takes its JS wrapper (FinalizationRegistry: the browser frees
// an unreachable object's GL storage then, so it is "collected", not leaked). Bytes are estimates: the level-0 size of each image (all mip levels for
// texStorage, a third more for generateMipmap), the buffer's bufferData size, a renderbuffer's size times its samples. Compressed formats are not
// used by the game. A creation's site is the first stack frame outside this file (the game's file and line).
export function installLedger() {
  if (window.__glLedger) return;
  const L = (window.__glLedger = { live: {}, made: {}, deleted: {}, collected: {}, bytes: { texture: 0, buffer: 0, renderbuffer: 0 }, sites: new Map(), lost: 0, restored: 0, contexts: 0 });
  const recs = new WeakMap(); // GL object -> { kind, bytes, site, parts: Map }
  const gone = new FinalizationRegistry((r) => { if (!r.dead) { r.dead = true; drop(r); L.collected[r.kind] = (L.collected[r.kind] || 0) + 1; } });
  const BYTES_KIND = { texture: 1, buffer: 1, renderbuffer: 1 };
  const siteOf = () => {
    const s = (new Error().stack || '').split('\n').slice(2).find((l) => !/gl-ledger|__glLedger|at Object\.<anonymous>|<anonymous>/.test(l)) || '';
    const m = /\(?((?:https?:\/\/[^/]+)?\/?[^():]*):(\d+):\d+\)?\s*$/.exec(s.trim());
    return m ? `${m[1].replace(/^https?:\/\/[^/]+/, '')}:${m[2]}` : s.trim().slice(0, 120);
  };
  const site = (r) => { const k = `${r.kind}@${r.site}`; let s = L.sites.get(k); if (!s) L.sites.set(k, (s = { site: r.site, kind: r.kind, n: 0, bytes: 0 })); return s; }; // (keyed by kind and line: a buffer made on a vertex array's line is a buffer)
  function drop(r) {
    L.live[r.kind]--;
    const s = site(r); s.n--;
    if (BYTES_KIND[r.kind]) { L.bytes[r.kind] -= r.bytes; s.bytes -= r.bytes; }
    r.bytes = 0;
  }
  const setBytes = (r, key, b) => {
    if (!r || r.dead) return;
    const old = r.parts.get(key) || 0; r.parts.set(key, b);
    r.bytes += b - old; L.bytes[r.kind] += b - old; site(r).bytes += b - old;
  };
  // bytes a texel / pixel: sized formats by their enum, unsized by format x type
  const SIZED = { 0x8229: 1, 0x822b: 2, 0x8051: 3, 0x8058: 4, 0x8c41: 3, 0x8c43: 4, 0x822d: 2, 0x822f: 4, 0x881b: 6, 0x881a: 8, 0x822e: 4, 0x8230: 8, 0x8815: 12, 0x8814: 16,
    0x8c3a: 4, 0x8c3d: 4, 0x8059: 4, 0x906f: 4, 0x81a5: 2, 0x81a6: 4, 0x88f0: 4, 0x8cac: 4, 0x8cad: 8, 0x8232: 1, 0x8231: 1, 0x8234: 2, 0x8233: 2, 0x8236: 4, 0x8235: 4,
    0x8238: 2, 0x8237: 2, 0x823a: 4, 0x8239: 4, 0x823c: 8, 0x823b: 8, 0x8d7c: 4, 0x8d8e: 4, 0x8d76: 8, 0x8d88: 8, 0x8d70: 16, 0x8d82: 16, 0x8d7d: 3, 0x8d71: 12, 0x8d83: 12, 0x8d77: 6, 0x8d89: 6, 0x8f97: 4, 0x8f94: 1, 0x8f95: 2, 0x8f96: 3, 0x8d62: 2, 0x8056: 2, 0x8057: 2 };
  const CH = { 0x1906: 1, 0x1909: 1, 0x190a: 2, 0x1907: 3, 0x1908: 4, 0x1902: 1, 0x84f9: 1, 0x1903: 1, 0x8227: 2, 0x8d94: 1, 0x8228: 2, 0x8d98: 3, 0x8d99: 4 };
  const TY = { 0x1401: 1, 0x1400: 1, 0x1403: 2, 0x1402: 2, 0x1405: 4, 0x1404: 4, 0x1406: 4, 0x140b: 2, 0x8d61: 2, 0x8033: 2, 0x8034: 2, 0x8363: 2, 0x84fa: 4, 0x8368: 4, 0x8c3b: 4, 0x8c3e: 4, 0x8dad: 8 };
  const PACKED = { 0x8033: 2, 0x8034: 2, 0x8363: 2, 0x84fa: 4, 0x8368: 4, 0x8c3b: 4, 0x8c3e: 4, 0x8dad: 8 }; // (a pixel's bytes, whatever its channels)
  const texel = (ifmt, fmt, type) => SIZED[ifmt] || PACKED[type] || (CH[fmt] || CH[ifmt] || 4) * (TY[type] || 1);
  const srcWH = (s) => s ? [s.videoWidth || s.naturalWidth || s.displayWidth || s.width || 0, s.videoHeight || s.naturalHeight || s.displayHeight || s.height || 0] : [0, 0];
  const CUBE = 0x8513;
  function wrap(Proto) {
    if (!Proto || Proto.prototype.__ledgered) return;
    const P = Proto.prototype; P.__ledgered = true;
    const st = new WeakMap(); // context -> { unit, tex: Map(unit|target -> tex), buf: Map(target -> buf), rb, vao, elem: WeakMap(vao -> buf) }
    const S = (gl) => { let s = st.get(gl); if (!s) st.set(gl, (s = { unit: 0, tex: new Map(), buf: new Map(), rb: null, vao: null, elem: new WeakMap(), elem0: null })); return s; };
    const make = (kind, fn) => function (...a) {
      const o = fn.apply(this, a);
      if (o) { const r = { kind, bytes: 0, site: siteOf(), parts: new Map(), dead: false }; recs.set(o, r); gone.register(o, r, r); L.live[kind] = (L.live[kind] || 0) + 1; L.made[kind] = (L.made[kind] || 0) + 1; site(r).n++; }
      return o;
    };
    const kill = (kind, fn) => function (o) {
      const r = o && recs.get(o);
      if (r && !r.dead) { r.dead = true; gone.unregister(r); drop(r); L.deleted[kind] = (L.deleted[kind] || 0) + 1; }
      return fn.call(this, o);
    };
    for (const [k, kind] of [['Texture', 'texture'], ['Buffer', 'buffer'], ['Framebuffer', 'framebuffer'], ['Renderbuffer', 'renderbuffer'], ['Program', 'program'], ['Shader', 'shader'], ['VertexArray', 'vao'], ['Query', 'query'], ['Sampler', 'sampler'], ['TransformFeedback', 'xfb']]) {
      if (P[`create${k}`]) P[`create${k}`] = make(kind, P[`create${k}`]);
      if (P[`delete${k}`]) P[`delete${k}`] = kill(kind, P[`delete${k}`]);
    }
    const orig = (n) => P[n];
    const aT = orig('activeTexture'); P.activeTexture = function (u) { S(this).unit = u; return aT.call(this, u); };
    const bT = orig('bindTexture'); P.bindTexture = function (t, o) { S(this).tex.set(`${S(this).unit}|${t}`, o); return bT.call(this, t, o); };
    const texOf = (gl, target) => { const t = target >= 0x8515 && target <= 0x851a ? CUBE : target; return recs.get(S(gl).tex.get(`${S(gl).unit}|${t}`)); };
    const bB = orig('bindBuffer'); P.bindBuffer = function (t, o) { const s = S(this); s.buf.set(t, o); if (t === 0x8893) { if (s.vao) s.elem.set(s.vao, o); else s.elem0 = o; } return bB.call(this, t, o); };
    for (const n of ['bindBufferBase', 'bindBufferRange']) { const f = orig(n); if (f) P[n] = function (t, i, o, ...r) { S(this).buf.set(t, o); return f.call(this, t, i, o, ...r); }; }
    const bV = orig('bindVertexArray'); if (bV) P.bindVertexArray = function (v) { const s = S(this); s.vao = v; s.buf.set(0x8893, v ? s.elem.get(v) || null : s.elem0); return bV.call(this, v); };
    const bR = orig('bindRenderbuffer'); P.bindRenderbuffer = function (t, o) { S(this).rb = o; return bR.call(this, t, o); };
    const tI2 = orig('texImage2D'); P.texImage2D = function (target, level, ifmt, ...a) {
      let w, h, fmt, type;
      if (a.length >= 6) [w, h, , fmt, type] = a; else { [fmt, type] = a; [w, h] = srcWH(a[2]); }
      setBytes(texOf(this, target), `${target}|${level}`, w * h * texel(ifmt, fmt, type));
      return tI2.call(this, target, level, ifmt, ...a);
    };
    const tI3 = orig('texImage3D'); if (tI3) P.texImage3D = function (target, level, ifmt, w, h, d, b, fmt, type, ...a) { setBytes(texOf(this, target), `${target}|${level}`, w * h * d * texel(ifmt, fmt, type)); return tI3.call(this, target, level, ifmt, w, h, d, b, fmt, type, ...a); };
    const tS2 = orig('texStorage2D'); if (tS2) P.texStorage2D = function (target, levels, ifmt, w, h) {
      let b = 0; for (let l = 0; l < levels; l++) b += Math.max(1, w >> l) * Math.max(1, h >> l) * texel(ifmt);
      setBytes(texOf(this, target), 'storage', b * (target === CUBE ? 6 : 1)); return tS2.call(this, target, levels, ifmt, w, h);
    };
    const tS3 = orig('texStorage3D'); if (tS3) P.texStorage3D = function (target, levels, ifmt, w, h, d) {
      let b = 0; for (let l = 0; l < levels; l++) b += Math.max(1, w >> l) * Math.max(1, h >> l) * (target === 0x8c1a ? d : Math.max(1, d >> l)) * texel(ifmt);
      setBytes(texOf(this, target), 'storage', b); return tS3.call(this, target, levels, ifmt, w, h, d);
    };
    const gM = orig('generateMipmap'); P.generateMipmap = function (target) { const r = texOf(this, target); if (r && !r.parts.has('storage')) { let b0 = 0; for (const [k, v] of r.parts) if (k.endsWith('|0')) b0 += v; setBytes(r, 'mips', Math.round(b0 / 3)); } return gM.call(this, target); };
    const bD = orig('bufferData'); P.bufferData = function (target, d, usage, off, len) {
      const n = typeof d === 'number' ? d : d ? (len ? len * (d.BYTES_PER_ELEMENT || 1) : d.byteLength - (off || 0) * (d.BYTES_PER_ELEMENT || 1)) : 0;
      setBytes(recs.get(S(this).buf.get(target)), 'data', n); return bD.apply(this, arguments);
    };
    const rS = orig('renderbufferStorage'); P.renderbufferStorage = function (t, ifmt, w, h) { setBytes(recs.get(S(this).rb), 'data', w * h * texel(ifmt)); return rS.call(this, t, ifmt, w, h); };
    // (a texture attached to a framebuffer that is drawn into (not READ_FRAMEBUFFER: a copy's source) is a render target: the memory run's "targets" (tools/memory-run.mjs), with every renderbuffer)
    for (const n of ['framebufferTexture2D', 'framebufferTextureLayer']) { const f = orig(n); if (f) P[n] = function (t, att, a2, o, ...rest) { const tex = n === 'framebufferTexture2D' ? o : a2; const r = t !== 0x8ca8 && tex && recs.get(tex); if (r && !r.target) { r.target = true; site(r).target = true; } return f.call(this, t, att, a2, o, ...rest); }; }
    const rSM = orig('renderbufferStorageMultisample'); if (rSM) P.renderbufferStorageMultisample = function (t, s, ifmt, w, h) { setBytes(recs.get(S(this).rb), 'data', w * h * texel(ifmt) * Math.max(1, s)); return rSM.call(this, t, s, ifmt, w, h); };
  }
  wrap(window.WebGL2RenderingContext); wrap(window.WebGLRenderingContext);
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (k, ...a) {
    const had = this.__ledgerCtx, c = gc.call(this, k, ...a);
    if (c && !had && /webgl/.test(k)) { this.__ledgerCtx = true; L.contexts++; this.addEventListener('webglcontextlost', () => { L.lost++; }); this.addEventListener('webglcontextrestored', () => { L.restored++; }); }
    return c;
  };
}

/** In the page: the ledger's totals and its biggest creation sites. */
export function ledgerReport(nSites = 12) {
  const L = window.__glLedger;
  if (!L) return null;
  const sites = [...L.sites.values()].filter((s) => s.n > 0).sort((a, b) => b.bytes - a.bytes || b.n - a.n).slice(0, nSites).map((s) => ({ ...s, mb: +(s.bytes / 1048576).toFixed(2) }));
  const total = L.bytes.texture + L.bytes.buffer + L.bytes.renderbuffer;
  // (by category, for tools/memory-run.mjs: textures drawn into are targets, with the renderbuffers; the rest are sampled textures; buffers are meshes and tables)
  let targetTex = 0; for (const s of L.sites.values()) if (s.kind === 'texture' && s.target) targetTex += s.bytes;
  const cat = { textures: +((L.bytes.texture - targetTex) / 1048576).toFixed(1), targets: +((targetTex + L.bytes.renderbuffer) / 1048576).toFixed(1), buffers: +(L.bytes.buffer / 1048576).toFixed(1) };
  return { cat, live: { ...L.live }, made: { ...L.made }, deleted: { ...L.deleted }, collected: { ...L.collected }, mb: { texture: +(L.bytes.texture / 1048576).toFixed(1), buffer: +(L.bytes.buffer / 1048576).toFixed(1), renderbuffer: +(L.bytes.renderbuffer / 1048576).toFixed(1), total: +(total / 1048576).toFixed(1) }, sites, lost: L.lost, restored: L.restored, contexts: L.contexts };
}

// The buffer ledger: the page's big typed arrays (MIN bytes and over) by where they were made, while they live (FinalizationRegistry on their buffer).
// The typed array constructors are wrapped (subclasses, so instanceof and the species still work); a view over an existing buffer is not counted.
export function installBufferLedger(MIN = 262144) {
  if (window.__bufLedger) return;
  const B = (window.__bufLedger = { sites: new Map(), bytes: 0, n: 0 });
  const gone = new FinalizationRegistry((r) => { B.bytes -= r.b; B.n--; const s = B.sites.get(r.site); s.n--; s.bytes -= r.b; });
  const siteOf = () => {
    const ls = (new Error().stack || '').split('\n').slice(3).filter((l) => !/gl-ledger|<anonymous>/.test(l));
    return ls.slice(0, 2).map((l) => { const m = /\(?((?:https?:\/\/[^/]+)?\/?[^():]*):(\d+):\d+\)?\s*$/.exec(l.trim()); return m ? `${m[1].replace(/^https?:\/\/[^/]+/, '')}:${m[2]}` : l.trim().slice(0, 60); }).join(' < ');
  };
  for (const name of ['Float32Array', 'Float64Array', 'Uint8Array', 'Uint8ClampedArray', 'Int8Array', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array']) {
    const C = window[name];
    if (!C) continue;
    const W = class extends C {
      constructor(...a) {
        super(...a);
        const x = a[0];
        if (this.byteLength >= MIN && !(x instanceof ArrayBuffer) && !(typeof SharedArrayBuffer !== 'undefined' && x instanceof SharedArrayBuffer)) {
          const site = siteOf(); let s = B.sites.get(site); if (!s) B.sites.set(site, (s = { site, n: 0, bytes: 0 }));
          s.n++; s.bytes += this.byteLength; B.bytes += this.byteLength; B.n++;
          gone.register(this.buffer, { b: this.byteLength, site });
        }
      }
    };
    Object.defineProperty(W, 'name', { value: name });
    Object.defineProperty(window, name, { value: W, writable: true, configurable: true });
  }
}
/** In the page: the buffer ledger's total and its biggest sites. */
export function bufferReport(nSites = 12) {
  const B = window.__bufLedger;
  if (!B) return null;
  return { mb: +(B.bytes / 1048576).toFixed(1), n: B.n, sites: [...B.sites.values()].filter((s) => s.n > 0).sort((a, b) => b.bytes - a.bytes).slice(0, nSites).map((s) => ({ ...s, mb: +(s.bytes / 1048576).toFixed(2) })) };
}
