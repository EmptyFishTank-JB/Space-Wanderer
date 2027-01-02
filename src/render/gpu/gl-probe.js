// The GL probe (dev only, ?glprobe=1): finds the call that put an error on the card's context and says why. The game asks the card about errors only at a pass's first draws
// (gl-check.js), and an error stays on the context until somebody asks, so the pass that reports one is often not the pass that made it (the 1282 the near ground reported in the
// exposure strip, docs/engine/gl-probe.md). With the probe on, every call on the context is followed by gl.getError(); the first one that fails is kept with
//   - the call, its place in the game's source, and the pass it was in;
//   - the state it ran in (describeGl): the current program, whether it is linked and what validateProgram says, every active sampler uniform with its type and unit, what is bound on
//     that unit for every texture target (and the texture's format where the probe saw it made), two samplers of different types on one unit, an integer sampler on a float texture
//     or the other way round, a texture that is both read and attached to the draw framebuffer (a feedback loop), the uniform blocks' buffers, the vertex array's attributes, the
//     draw framebuffer's attachments, status and draw buffers;
// and the error is handed back to whoever asks next (getError), so the game behaves as it would have.
//
// Off (the default): nothing is wrapped and nothing is asked: zero cost. On: slow (a getError, a wait for the GPU process, after every call): for finding a fault, never for timing.
// The probe sits outside the state cache (state-cache.js) and reads the state through the context's prototype, so the cache's shadow is untouched; what it changes to look (the active
// unit) it puts back. Importable in Node: nothing runs on load but reading nothing.

/** The probe's reports (the first PROBE_MAX errors, then only counted). Also on window.__glProbe in a page. */
export const glProbe = { on: false, reports: [], errors: 0, calls: 0, pass: null };
const PROBE_MAX = 8;

/** Whether the page asked for the probe (?glprobe=1). */
export const probeAsked = (search = typeof location !== 'undefined' ? location.search || '' : '') => /[?&]glprobe=1\b/.test(search);

const SAMPLER_TARGET = {
  0x8b5e: ['TEXTURE_2D', 'f'], 0x8b62: ['TEXTURE_2D', 'shadow'], 0x8b5f: ['TEXTURE_3D', 'f'], 0x8b60: ['TEXTURE_CUBE_MAP', 'f'], 0x8dc5: ['TEXTURE_CUBE_MAP', 'shadow'],
  0x8dc1: ['TEXTURE_2D_ARRAY', 'f'], 0x8dc4: ['TEXTURE_2D_ARRAY', 'shadow'],
  0x8dca: ['TEXTURE_2D', 'i'], 0x8dcb: ['TEXTURE_3D', 'i'], 0x8dcc: ['TEXTURE_CUBE_MAP', 'i'], 0x8dcf: ['TEXTURE_2D_ARRAY', 'i'],
  0x8dd2: ['TEXTURE_2D', 'u'], 0x8dd3: ['TEXTURE_3D', 'u'], 0x8dd4: ['TEXTURE_CUBE_MAP', 'u'], 0x8dd7: ['TEXTURE_2D_ARRAY', 'u'],
};
const SAMPLER_NAME = { 0x8b5e: 'sampler2D', 0x8b62: 'sampler2DShadow', 0x8b5f: 'sampler3D', 0x8b60: 'samplerCube', 0x8dc5: 'samplerCubeShadow', 0x8dc1: 'sampler2DArray', 0x8dc4: 'sampler2DArrayShadow', 0x8dca: 'isampler2D', 0x8dcb: 'isampler3D', 0x8dcc: 'isamplerCube', 0x8dcf: 'isampler2DArray', 0x8dd2: 'usampler2D', 0x8dd3: 'usampler3D', 0x8dd4: 'usamplerCube', 0x8dd7: 'usampler2DArray' };
const TARGETS = { TEXTURE_2D: 0x8069, TEXTURE_3D: 0x806a, TEXTURE_CUBE_MAP: 0x8514, TEXTURE_2D_ARRAY: 0x8c1d }; // (the *_BINDING parameters)
/** Internal formats by kind: 'i' signed integer, 'u' unsigned integer, 'd' depth (or depth and stencil); anything else is read as a float. */
const FORMAT = {
  0x8229: 'R8', 0x822b: 'RG8', 0x8051: 'RGB8', 0x8058: 'RGBA8', 0x822d: 'R16F', 0x822f: 'RG16F', 0x881a: 'RGBA16F', 0x822e: 'R32F', 0x8230: 'RG32F', 0x8814: 'RGBA32F', 0x881b: 'RGB16F', 0x8815: 'RGB32F',
  0x8c43: 'SRGB8_ALPHA8', 0x8c3a: 'R11F_G11F_B10F', 0x8059: 'RGB10_A2',
  0x8232: 'R8UI', 0x8238: 'RG8UI', 0x8d7c: 'RGBA8UI', 0x8234: 'R16UI', 0x8d76: 'RGBA16UI', 0x8236: 'R32UI', 0x823c: 'RG32UI', 0x8d70: 'RGBA32UI', 0x8d71: 'RGB32UI',
  0x8231: 'R8I', 0x8237: 'RG8I', 0x8d8e: 'RGBA8I', 0x8233: 'R16I', 0x8235: 'R32I', 0x823b: 'RG32I', 0x8d82: 'RGBA32I',
  0x81a5: 'DEPTH_COMPONENT16', 0x81a6: 'DEPTH_COMPONENT24', 0x8cac: 'DEPTH_COMPONENT32F', 0x88f0: 'DEPTH24_STENCIL8', 0x8cad: 'DEPTH32F_STENCIL8',
  0x1908: 'RGBA', 0x1907: 'RGB', 0x1903: 'RED', 0x1909: 'LUMINANCE', 0x190a: 'LUMINANCE_ALPHA', 0x1906: 'ALPHA', 0x1902: 'DEPTH_COMPONENT', 0x84f9: 'DEPTH_STENCIL',
};
/** The kind of sampler a format needs: 'i', 'u', 'd' (depth: a float sampler, a shadow sampler where compare is on), or 'f'. */
export const formatKind = (name) => (!name ? null : /UI$/.test(name) ? 'u' : /\dI$/.test(name) ? 'i' : /^DEPTH/.test(name) ? 'd' : 'f');

// what the probe has seen made: a texture's format and size, a short id for each object (for the report)
const made = new WeakMap();
let nextId = 1;
const idOf = (o) => { if (!o) return null; let m = made.get(o); if (!m) made.set(o, (m = { id: nextId++ })); return m; };
const texName = (t) => { if (!t) return null; const m = idOf(t); return `tex#${m.id}${m.fmt ? ` ${m.fmt}` : ''}${m.size ? ` ${m.size}` : ''}${m.label ? ` (${m.label})` : ''}`; };
/** A name for a texture in the probe's reports (a pass can say what its textures are: 'the ground's shadow field'). Kept whether or not the probe is on; costs a WeakMap entry. */
export function labelTexture(t, label) { if (t && typeof t === 'object') idOf(t).label = label; return t; }
/** The pass the calls that follow belong to (a name in the reports; null when it ends). Free when the probe is off. */
export function probePass(name) { glProbe.pass = name; }

/** The calls asked about: everything but the queries (their errors are their own and they change nothing) and getError itself. */
const QUERY = /^(get|is|check|getError$|validateProgram$|fenceSync$|clientWaitSync$|makeXRCompatible$)/;

/**
 * The state a call ran in, for a report: see the head of the file. gl the context (its prototype's calls are used, never the wrappers). Returns a plain object; `problems` lists what
 * looks wrong, in words. Safe on a stand-in context that has only some of the calls (what it lacks is left out).
 */
export function describeGl(gl) {
  const P = Object.getPrototypeOf(gl) || gl, call = (n, ...a) => (typeof P[n] === 'function' ? P[n].apply(gl, a) : typeof gl[n] === 'function' ? gl[n](...a) : undefined);
  const out = { program: null, linked: null, validate: null, samplers: [], units: {}, blocks: [], attribs: [], framebuffer: null, problems: [] };
  const prog = call('getParameter', 0x8b8d); // CURRENT_PROGRAM
  if (!prog) { out.problems.push('no program is in use'); return out; }
  out.program = `prog#${idOf(prog).id}${idOf(prog).label ? ` (${idOf(prog).label})` : ''}`;
  out.linked = !!call('getProgramParameter', prog, 0x8b82); // LINK_STATUS
  if (!out.linked) out.problems.push(`the program is not linked: ${String(call('getProgramInfoLog', prog) || '').slice(0, 300)}`);
  // samplers: type, unit
  const n = call('getProgramParameter', prog, 0x8b86) || 0; // ACTIVE_UNIFORMS
  for (let i = 0; i < n; i++) {
    const u = call('getActiveUniform', prog, i);
    if (!u || !SAMPLER_TARGET[u.type]) continue;
    const name = u.name.replace(/\[0\]$/, ''), loc = call('getUniformLocation', prog, u.name);
    for (let k = 0; k < Math.max(1, u.size); k++) {
      const l = k === 0 ? loc : call('getUniformLocation', prog, `${name}[${k}]`), unit = l == null ? null : call('getUniform', prog, l);
      out.samplers.push({ name: u.size > 1 ? `${name}[${k}]` : name, type: SAMPLER_NAME[u.type], target: SAMPLER_TARGET[u.type][0], kind: SAMPLER_TARGET[u.type][1], unit });
    }
  }
  // what is bound on each unit the samplers use, every target (the active unit put back after)
  const was = call('getParameter', 0x84e0); // ACTIVE_TEXTURE
  const units = [...new Set(out.samplers.map((s) => s.unit).filter((u) => u != null))].sort((a, b) => a - b);
  const bound = {};
  for (const u of units) {
    call('activeTexture', 0x84c0 + u);
    const b = {};
    for (const [t, q] of Object.entries(TARGETS)) { const x = call('getParameter', q); if (x) b[t] = x; }
    const smp = call('getParameter', 0x8919); // SAMPLER_BINDING
    bound[u] = b;
    out.units[u] = Object.fromEntries([...Object.entries(b).map(([t, x]) => [t, texName(x)]), ...(smp ? [['sampler object', `smp#${idOf(smp).id}`]] : [])]);
  }
  if (was != null) call('activeTexture', was);
  // the draw framebuffer: its attachments, status, draw buffers
  const fb = call('getParameter', 0x8ca6); // DRAW_FRAMEBUFFER_BINDING
  const attached = new Map();
  if (fb) {
    const atts = [...Array(8).keys()].map((k) => [`COLOR${k}`, 0x8ce0 + k]).concat([['DEPTH', 0x8d00], ['STENCIL', 0x8d20]]);
    const a = {};
    for (const [nm, at] of atts) {
      const type = call('getFramebufferAttachmentParameter', 0x8ca9, at, 0x8cd0); // DRAW_FRAMEBUFFER, OBJECT_TYPE
      if (!type) continue;
      const obj = call('getFramebufferAttachmentParameter', 0x8ca9, at, 0x8cd1); // OBJECT_NAME
      if (type === 0x1702) { a[nm] = texName(obj); attached.set(obj, nm); } else a[nm] = `renderbuffer#${idOf(obj).id}`; // (0x1702: TEXTURE)
    }
    const status = call('checkFramebufferStatus', 0x8ca9);
    const bufs = [...Array(8).keys()].map((k) => call('getParameter', 0x8825 + k)).map((v) => (v === 0 ? 'NONE' : v >= 0x8ce0 && v <= 0x8cef ? `COLOR${v - 0x8ce0}` : v === 0x0405 ? 'BACK' : v));
    while (bufs.length && bufs[bufs.length - 1] === 'NONE') bufs.pop();
    out.framebuffer = { fb: `fb#${idOf(fb).id}`, attachments: a, status: status === 0x8cd5 ? 'complete' : `incomplete 0x${Number(status).toString(16)}`, drawBuffers: bufs };
    if (status !== 0x8cd5) out.problems.push(`the draw framebuffer is incomplete (0x${Number(status).toString(16)})`);
  } else out.framebuffer = { fb: 'default' };
  // the problems a draw is refused for (INVALID_OPERATION), as ANGLE and Chrome check them
  const byUnit = new Map();
  for (const s of out.samplers) if (s.unit != null) (byUnit.get(s.unit) || byUnit.set(s.unit, []).get(s.unit)).push(s);
  for (const [u, list] of byUnit) {
    const targets = [...new Set(list.map((s) => s.target))];
    if (targets.length > 1) out.problems.push(`unit ${u} has samplers of different types: ${list.map((s) => `${s.name} (${s.type})`).join(', ')}`);
    for (const s of list) {
      const t = bound[u] && bound[u][s.target];
      if (!t) continue;
      const m = idOf(t), kind = formatKind(m.fmt);
      if (kind && (s.kind === 'i' || s.kind === 'u') !== (kind === 'i' || kind === 'u')) out.problems.push(`${s.name} (${s.type}) on unit ${u} reads ${texName(t)}: ${s.kind === 'i' || s.kind === 'u' ? 'an integer sampler on a non-integer' : 'a float sampler on an integer'} texture`);
      else if (kind && (s.kind === 'i' || s.kind === 'u') && s.kind !== kind) out.problems.push(`${s.name} (${s.type}) on unit ${u} reads ${texName(t)}: signed and unsigned integer mixed`);
      if (attached.has(t)) out.problems.push(`${s.name} on unit ${u} reads ${texName(t)}, which is attached to the draw framebuffer as ${attached.get(t)}: a feedback loop`);
    }
  }
  // uniform blocks: a binding with no buffer, or one smaller than the block, is refused at a draw
  const nb = call('getProgramParameter', prog, 0x8a36) || 0; // ACTIVE_UNIFORM_BLOCKS
  for (let i = 0; i < nb; i++) {
    const name = call('getActiveUniformBlockName', prog, i), binding = call('getActiveUniformBlockParameter', prog, i, 0x8a3f), size = call('getActiveUniformBlockParameter', prog, i, 0x8a40); // BINDING, DATA_SIZE
    const buf = call('getIndexedParameter', 0x8a28, binding), bsize = call('getIndexedParameter', 0x8a2a, binding); // UNIFORM_BUFFER_BINDING, _SIZE (0: the whole buffer)
    out.blocks.push({ name, binding, size, buffer: buf ? `buf#${idOf(buf).id}` : null, range: bsize || 'whole' });
    if (!buf) out.problems.push(`uniform block ${name} (binding ${binding}) has no buffer bound`);
    else if (bsize && bsize < size) out.problems.push(`uniform block ${name} (binding ${binding}) is bound to a range of ${bsize} bytes, less than its ${size}`);
  }
  // the vertex array: an enabled attribute with no buffer is refused
  const na = call('getParameter', 0x8869) || 0; // MAX_VERTEX_ATTRIBS
  for (let i = 0; i < na; i++) {
    if (!call('getVertexAttrib', i, 0x8622)) continue; // ENABLED
    const b = call('getVertexAttrib', i, 0x889f); // BUFFER_BINDING
    out.attribs.push({ index: i, buffer: b ? `buf#${idOf(b).id}` : null });
    if (!b) out.problems.push(`vertex attribute ${i} is enabled with no buffer`);
  }
  if (call('getParameter', 0x8e24)) out.problems.push('transform feedback is active'); // TRANSFORM_FEEDBACK_ACTIVE
  if (call('getParameter', 0x88ef)) out.problems.push('a pixel pack buffer is bound (a readPixels into an array is refused)'); // PIXEL_PACK_BUFFER_BINDING
  if (call('getParameter', 0x88ed)) out.problems.push('a pixel unpack buffer is bound (an upload from an array is refused)'); // PIXEL_UNPACK_BUFFER_BINDING
  // what validateProgram says (the driver's own reason, where it gives one)
  try { call('validateProgram', prog); out.validate = call('getProgramParameter', prog, 0x8b83) ? 'ok' : String(call('getProgramInfoLog', prog) || 'invalid').slice(0, 400); } catch { /* no such call */ }
  if (out.validate && out.validate !== 'ok') out.problems.push(`validateProgram: ${out.validate}`);
  return out;
}

/** The first place in the game's source on the stack (the probe's own and the wrappers' left out). */
function siteOf(stack) {
  for (const l of String(stack || '').split('\n')) {
    if (/gl-probe|state-cache|readback-watch|diagnostics\.js/.test(l)) continue;
    const m = l.match(/\/(src\/[^?#)\s]+?)(?:\?[^:]*)?:(\d+):\d+/);
    if (m) return `${m[1]}:${m[2]}`;
  }
  return '?';
}
const argText = (a) => (a == null ? String(a) : typeof a === 'number' ? (a > 0x1000 ? `0x${a.toString(16)}` : String(a)) : typeof a === 'object' ? (ArrayBuffer.isView(a) ? `${a.constructor.name}(${a.length})` : Array.isArray(a) ? `[${a.map(argText).join(',')}]` : made.has(a) ? `#${made.get(a).id}` : (a.constructor && a.constructor.name) || 'object') : String(a));

/**
 * The probe put on a context (own properties over the ones there, outermost: call it after the state cache and the watches). Does nothing unless `on` (default: the page asked,
 * ?glprobe=1). Returns gl.
 */
export function probeGl(gl, on = probeAsked()) {
  if (!gl || !on || gl.__swProbe) return gl;
  gl.__swProbe = true; glProbe.on = true;
  const P = Object.getPrototypeOf(gl) || {}, rawErr = (P.getError || gl.getError).bind(gl), rawGet = (P.getParameter || gl.getParameter).bind(gl);
  const pending = [];
  const names = new Set([...Object.getOwnPropertyNames(P), ...Object.keys(gl)].filter((n) => { try { return typeof gl[n] === 'function' && n !== 'constructor'; } catch { return false; } }));
  // (what textures are made as: the report names their formats)
  const noteTex = (target, fmt, w, h, d) => {
    const q = target === 0x0de1 ? 0x8069 : target === 0x806f ? 0x806a : target === 0x8c1a ? 0x8c1d : target >= 0x8515 && target <= 0x851a || target === 0x8513 ? 0x8514 : null; // 2D, 3D, 2D_ARRAY, a cube face or the cube
    const t = q && rawGet(q);
    if (t) { const m = idOf(t); m.fmt = FORMAT[fmt] || `0x${Number(fmt).toString(16)}`; m.size = d ? `${w}x${h}x${d}` : `${w}x${h}`; }
  };
  for (const n of names) {
    if (QUERY.test(n)) continue;
    const o = gl[n];
    gl[n] = function probed(...a) {
      const r = o.apply(gl, a);
      glProbe.calls++;
      if (n === 'texStorage2D') noteTex(a[0], a[2], a[3], a[4]);
      else if (n === 'texStorage3D') noteTex(a[0], a[2], a[3], a[4], a[5]);
      else if (n === 'texImage2D' && a.length >= 8) noteTex(a[0], a[2], a[3], a[4]);
      else if (n === 'texImage3D') noteTex(a[0], a[2], a[3], a[4], a[5]);
      const e = rawErr();
      if (e) {
        if (!pending.includes(e)) pending.push(e); // (one flag a kind of error, as a context keeps them)
        glProbe.errors++;
        if (glProbe.reports.length < PROBE_MAX) {
          const rep = { error: e, call: `${n}(${a.map(argText).join(', ')})`, site: siteOf(new Error().stack), pass: glProbe.pass, state: null };
          try { rep.state = describeGl(gl); } catch (x) { rep.state = { failed: String(x && x.message) }; }
          glProbe.reports.push(rep);
          try { console.warn(`gl probe: WebGL error ${e} at ${rep.call} (${rep.site}${rep.pass ? `, pass ${rep.pass}` : ''}): ${rep.state && rep.state.problems && rep.state.problems.length ? rep.state.problems.join('; ') : 'no problem found in the state'}\n${JSON.stringify(rep.state)}`); } catch { /* no console */ }
        }
      }
      return r;
    };
  }
  // (an error the probe took is handed back to the next asker, in order: the game sees what it would have)
  const ownErr = gl.getError;
  gl.getError = () => (pending.length ? pending.shift() : ownErr.call(gl));
  try { if (typeof window !== 'undefined') window.__glProbe = glProbe; } catch { /* no window */ }
  return gl;
}
