// The programs a pass would build, found without building them: its maker (a constructor, a warmer) is run once against a stand-in context that records every
// shaderSource, attachShader and linkProgram and answers every query as a card that built everything would (true, a location, the real card's limits), so the
// sources come out exactly as the pass makes them (its depth snippet, its defines, this card's zMode put in). Those sources can then be kicked on the real card
// all at once (shader-build.js kickProgram, KHR_parallel_shader_compile: the browser builds them on its own threads) and polled, never waited for; when they are
// ready the pass is made for real and its builds are the browser's program cache's (the same sources: nothing compiles twice), so the page never stops for them.
// The loading screen's warm-up (src/render/warm-list.js) and context.js's warm-up of the synchronous warmers use it. Nothing is drawn, uploaded or read back:
// the stand-in drops every call that would. A maker that throws part way (a check the stand-in can't pass) gives what it recorded before the throw.
// Importable in Node: nothing runs as it loads.

const STUB_GEN = -0x5157;
/** WebGL's own values of the constants the stand-in tells apart, for a capture with no real context (the tests). */
const CONST = { VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, ATTACHED_SHADERS: 0x8b85, FRAMEBUFFER_COMPLETE: 0x8cd5, CONDITION_SATISFIED: 0x911c, SIGNALED: 0x9119, COMPILE_STATUS: 0x8b81, LINK_STATUS: 0x8b82 }; // (the stand-in device's generation: no pass's cache keeps an object made on it, as no real card has this generation)

/** A stand-in WebGL2 context over `real` (or none): records the programs; returns { gl, programs: [[vs, fs], ...] }. */
export function stubGl(real) {
  const programs = [], srcOf = new Map(), kindOf = new Map(), attached = new Map(), bound = new Map();
  let next = 1;
  const obj = (kind) => ({ __stub: kind, id: next++ });
  const realGet = (k) => { try { const v = real ? real[k] : undefined; return v === undefined ? CONST[k] : v; } catch { return CONST[k]; } };
  const extStub = (name) => {
    const e = real && typeof real.getExtension === 'function' ? (() => { try { return real.getExtension(name); } catch { return null; } })() : null;
    if (!e) return null;
    return new Proxy({}, { get: (_, k) => { const v = e[k]; return typeof v === 'number' ? v : typeof v === 'function' ? () => (/^create/.test(String(k)) ? obj('ext') : undefined) : v; } });
  };
  const fns = {
    createShader: (type) => { const s = obj('shader'); kindOf.set(s, type); return s; },
    shaderSource: (s, src) => { srcOf.set(s, String(src)); },
    attachShader: (p, s) => { const l = attached.get(p) || []; l.push(s); attached.set(p, l); },
    bindAttribLocation: (p, i, name) => { const l = bound.get(p) || []; l[i] = String(name); bound.set(p, l); }, // (the haze's: a program linked with other bindings is another program, shader-build.js keys them so)
    linkProgram: (p) => {
      const l = attached.get(p) || [], VS = realGet('VERTEX_SHADER') ?? 0x8b31;
      const vs = l.find((s) => kindOf.get(s) === VS), fs = l.find((s) => kindOf.get(s) !== VS);
      if (vs && fs && srcOf.has(vs) && srcOf.has(fs)) { const b = bound.get(p); programs.push(b && b.length ? [srcOf.get(vs), srcOf.get(fs), Array.from(b, (x) => x || '')] : [srcOf.get(vs), srcOf.get(fs)]); }
    },
    getShaderParameter: () => true,
    getProgramParameter: (p, what) => (what === (realGet('ATTACHED_SHADERS') ?? 0x8b85) ? (attached.get(p) || []).length : true),
    getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    getAttachedShaders: (p) => attached.get(p) || [],
    getUniformLocation: () => obj('uniform'),
    getAttribLocation: () => 0,
    getUniformBlockIndex: () => 0,
    getActiveUniformBlockParameter: () => 0,
    getFragDataLocation: () => 0,
    getError: () => 0,
    isContextLost: () => false,
    checkFramebufferStatus: () => realGet('FRAMEBUFFER_COMPLETE') ?? 0x8cd5,
    getExtension: (name) => extStub(name),
    getSupportedExtensions: () => { try { return real ? real.getSupportedExtensions() : []; } catch { return []; } },
    getParameter: (k) => { try { return real ? real.getParameter(k) : 0; } catch { return 0; } },
    getShaderPrecisionFormat: (a, b) => { try { return real ? real.getShaderPrecisionFormat(a, b) : { precision: 23, rangeMin: 127, rangeMax: 127 }; } catch { return { precision: 23, rangeMin: 127, rangeMax: 127 }; } },
    getContextAttributes: () => { try { return real ? real.getContextAttributes() : {}; } catch { return {}; } },
    getInternalformatParameter: (a, b, c) => { try { return real ? real.getInternalformatParameter(a, b, c) : null; } catch { return null; } },
    fenceSync: () => obj('sync'), clientWaitSync: () => realGet('CONDITION_SATISFIED') ?? 0x911c, getSyncParameter: () => realGet('SIGNALED') ?? 0x9119,
    readPixels: () => { /* (never: a stand-in reads nothing back) */ },
  };
  const gl = new Proxy({ __stub: 'gl' }, {
    get(t, k) {
      if (k in fns) return fns[k];
      if (k === '__stub') return 'gl';
      if (k === 'canvas') return { width: 1, height: 1, addEventListener() {}, removeEventListener() {} };
      if (k === 'drawingBufferWidth' || k === 'drawingBufferHeight') return 1;
      if (typeof k === 'string' && /^create/.test(k)) return () => obj(k.slice(6).toLowerCase());
      if (typeof k === 'string' && /^is[A-Z]/.test(k)) return () => true;
      const v = realGet(k);
      if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v; // (the constants: gl.VERTEX_SHADER, gl.RGBA16F...)
      if (typeof k === 'string' && /^[A-Z0-9_]+$/.test(k)) return 0; // (a constant a stand-in-less run asks for)
      return () => undefined; // (every other call: drawn, bound, uploaded... nothing)
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return { gl, programs };
}

/**
 * The [vs, fs] sources (with a third element, the attribute names bound to locations 0, 1, ..., where it binds any) of the programs make(stubDev) builds, where stubDev is dev with the stand-in context in place of its own (and a generation no real card has,
 * so nothing made on it is kept by a pass as current). make's throw is caught: what it built before is kept. Duplicates (the same pair twice) are given once.
 */
export function captureSources(dev, make) {
  const { gl, programs } = stubGl(dev && dev.gl);
  const stubDev = { ...(dev || {}), gl, generation: STUB_GEN, lost: false, stub: true };
  // (quiet while it runs: a warmer's own check of its test draw fails on the stand-in, which draws nothing, and it would say "would not build here" of a pass that builds)
  const c = typeof console !== 'undefined' ? console : null, was = c && [c.warn, c.error, c.log, c.info];
  if (c) c.warn = c.error = c.log = c.info = () => {};
  try { make(stubDev); } catch { /* (a check the stand-in can't pass: the programs recorded so far are the ones it builds first) */ } finally { if (c) [c.warn, c.error, c.log, c.info] = was; }
  const seen = new Set(), out = [];
  for (const pr of programs) { const [vs, fs, at] = pr, k = `${at ? at.join(',') : ''}\u0001${vs.length}:${fs.length}:${vs}\u0000${fs}`; if (!seen.has(k)) { seen.add(k); out.push(pr); } }
  return out;
}
/** Whether a device is the stand-in captureSources made (a warmer that keeps what it made should not keep it). */
export const isStubDev = (dev) => !!(dev && dev.stub);
