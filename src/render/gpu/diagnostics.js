// GPU diagnostics: what this machine's card can do and what building the game's shaders cost on it, kept for the benchmark's report and for a text file on demand (DEVELOPER, GPU DIAGNOSTICS:
// space-wanderer-gpu-diagnostics-<date>-<time>.txt, saved through src/platform.js like the benchmark's). A player whose game freezes on GPU can send it: it says which program took how long
// to compile and link on THEIR driver (on Windows: ANGLE's Direct3D 11 and Microsoft's FXC, which a developer without that machine cannot reproduce), how long each warm-up step took, the limits
// and extensions, and what the watchdog and the context-loss handler did. Importable in Node: nothing runs as it loads; instrumentGl() is what context.js puts on a context it makes.

import { angleBackendOf } from './backend-ui.js';
import { residencyReport } from './residency.js';

/** The numbers kept (a day of play never grows them past these). */
const MAX_PROGRAMS = 200, MAX_EVENTS = 80;
export const diag = { t0: 0, programs: [], slices: [], events: [], warmMs: 0, atlas: null, skipped: [], blind: 0, blindWhat: [] }; // (blind: LINK_STATUS asked of a program the browser had not said was built, on a card that says so: the page waited there)
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
let labelNow = ''; // the warm-up step (or 'late') a program is being built in

/** Who is building now, for the programs' names. */
export const setBuildLabel = (l) => { labelNow = l || ''; };
/** A line in the diagnostics' event log: "what happened, when" (the context lost, the watchdog, the atlas's size...). */
export function diagEvent(text) {
  if (!diag.t0) diag.t0 = now();
  if (diag.events.length < MAX_EVENTS) diag.events.push({ at: Math.round(now() - diag.t0), text: String(text).slice(0, 300) });
  else if (diag.events.length === MAX_EVENTS) diag.events.push({ at: Math.round(now() - diag.t0), text: '(more events not kept)' });
}
/** The passes left on the processor (context.js gpuSkippedList): { feature, name, why, ms, kept } each, for the diagnostics file and the benchmark's report. */
export function diagSkips(list) { diag.skipped = (list || []).map((x) => ({ ...x })); }
/** One warm-up step finished (context.js): its name, its time in ms, how many times it was stepped. */
export function diagSlice(label, ms, steps) {
  const s = diag.slices.find((x) => x.label === label);
  if (s) { s.ms += ms; s.steps += steps; } else diag.slices.push({ label, ms, steps });
}

const loopsOf = (src) => (String(src || '').match(/\b(?:for|while)\s*\(/g) || []).length;

/**
 * Time the calls that block on a shader build, on this context only (an own property on the object, nothing on the prototype): compileShader, linkProgram, and the status queries that wait for them
 * (getShaderParameter COMPILE_STATUS, getProgramParameter LINK_STATUS). Each program's record: its label (the warm-up step it was built in), its sources' sizes and loops, and the ms of each call.
 * With KHR_parallel_shader_compile the compile and link calls return at once and the wait shows up in waitMs, where the first query asks for the result.
 */
export function instrumentGl(gl) {
  if (!gl || gl.__swDiag) return gl;
  gl.__swDiag = true;
  if (!diag.t0) diag.t0 = now();
  const src = new WeakMap(), kind = new WeakMap(), prog = new WeakMap(), rec = new WeakMap();
  const recOf = (p) => {
    let r = rec.get(p);
    if (!r) {
      r = { label: labelNow || 'late', vsChars: 0, fsChars: 0, vsLoops: 0, fsLoops: 0, compileMs: 0, linkMs: 0, waitMs: 0, ok: null, at: Math.round(now() - diag.t0) };
      rec.set(p, r);
      if (diag.programs.length < MAX_PROGRAMS) diag.programs.push(r);
    }
    return r;
  };
  const wrap = (name, f) => { if (typeof gl[name] !== 'function') return; const o = gl[name].bind(gl); gl[name] = (...a) => f(o, a); }; // (a stand-in context in a test may have only some)
  wrap('shaderSource', (o, a) => { src.set(a[0], String(a[1])); return o(...a); });
  wrap('createShader', (o, a) => { const s = o(...a); if (s) kind.set(s, a[0]); return s; });
  wrap('attachShader', (o, a) => { const l = prog.get(a[0]) || []; l.push(a[1]); prog.set(a[0], l); return o(...a); });
  wrap('compileShader', (o, a) => { const t = now(), r = o(...a); a[0].__ms = now() - t; return r; });
  wrap('linkProgram', (o, a) => {
    const t = now(), r = recOf(a[0]);
    for (const s of prog.get(a[0]) || []) {
      const text = src.get(s) || '', frag = kind.get(s) === gl.FRAGMENT_SHADER;
      if (frag) { r.fsChars = text.length; r.fsLoops = loopsOf(text) } else { r.vsChars = text.length; r.vsLoops = loopsOf(text); }
      r.compileMs += s.__ms || 0;
    }
    const out = o(...a);
    r.linkMs += now() - t;
    return out;
  });
  const built = new WeakSet();
  let par = null;
  wrap('getProgramParameter', (o, a) => {
    if (a[1] === 0x91b1) { const out = o(...a); if (out) built.add(a[0]); return out; } // (COMPLETION_STATUS_KHR: the browser says it is built)
    if (a[1] !== gl.LINK_STATUS) return o(...a);
    if (par === null) { try { par = !!gl.getExtension('KHR_parallel_shader_compile'); } catch { par = false; } }
    if (par && !built.has(a[0])) { diag.blind++; const r0 = rec.get(a[0]); if (diag.blindWhat.length < 40) diag.blindWhat.push(`${(r0 && r0.label) || labelNow || 'late'} (${r0 ? r0.fsChars : 0} chars)`); }
    const t = now(), out = o(...a), r = rec.get(a[0]);
    if (r) { r.waitMs += now() - t; r.ok = !!out; }
    built.add(a[0]);
    return out;
  });
  return gl;
}

/** The card's limits and extensions, as plain data (never throws). */
export function describeGl(gl) {
  const out = { renderer: '', vendor: '', glVersion: '', shadingLanguage: '', angleBackend: '', limits: {}, extensions: [], highpBits: 0 };
  if (!gl) return out;
  const get = (p) => { try { const v = gl.getParameter(p); return v && v.length !== undefined && typeof v !== 'string' ? Array.from(v) : v; } catch { return null; } };
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    out.renderer = String((dbg && get(dbg.UNMASKED_RENDERER_WEBGL)) || get(gl.RENDERER) || '');
    out.vendor = String((dbg && get(dbg.UNMASKED_VENDOR_WEBGL)) || get(gl.VENDOR) || '');
    out.glVersion = String(get(gl.VERSION) || '');
    out.shadingLanguage = String(get(gl.SHADING_LANGUAGE_VERSION) || '');
    // ("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)": the last word is the backend)
    const m = /^ANGLE \((.*)\)\s*$/.exec(out.renderer);
    // (named from the string's own words: D3D11, OpenGL, Vulkan, Metal, SwiftShader; the last word as before for a backend not known)
    out.angleBackend = angleBackendOf(out.renderer) || (m ? (m[1].split(',').pop() || '').trim() : '');
  } catch { /* the card would not say */ }
  for (const k of ['MAX_TEXTURE_SIZE', 'MAX_3D_TEXTURE_SIZE', 'MAX_ARRAY_TEXTURE_LAYERS', 'MAX_RENDERBUFFER_SIZE', 'MAX_TEXTURE_IMAGE_UNITS', 'MAX_COMBINED_TEXTURE_IMAGE_UNITS', 'MAX_VERTEX_TEXTURE_IMAGE_UNITS',
    'MAX_UNIFORM_BLOCK_SIZE', 'MAX_UNIFORM_BUFFER_BINDINGS', 'MAX_FRAGMENT_UNIFORM_VECTORS', 'MAX_FRAGMENT_UNIFORM_COMPONENTS', 'MAX_VERTEX_UNIFORM_VECTORS', 'MAX_VARYING_VECTORS', 'MAX_VERTEX_ATTRIBS',
    'MAX_DRAW_BUFFERS', 'MAX_COLOR_ATTACHMENTS', 'MAX_SAMPLES', 'MAX_ELEMENT_INDEX', 'MAX_VIEWPORT_DIMS']) {
    if (gl[k] !== undefined) out.limits[k] = get(gl[k]);
  }
  try { const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT); out.highpBits = hp ? hp.precision : 0; } catch { /* no */ }
  try { out.extensions = (gl.getSupportedExtensions() || []).slice().sort(); } catch { /* no */ }
  return out;
}

/** The whole record, as plain data: the card, the browser, the programs' build times, the warm-up's steps, the event log. */
export function gpuDiagnostics(env = globalThis) {
  let gl = null, warm = null, choice = null, real = '';
  try { const c = env.__swGpuContext || globalThis.__swGpuContext; if (c) { gl = c.gl; warm = c.warm ? c.warm() : null; choice = c.choice ? c.choice() : null; real = c.rendererTrue || ''; } } catch { /* none */ }
  const nav = env.navigator || {}, scr = env.screen || {};
  const progs = diag.programs.map((p) => ({ ...p, compileMs: Math.round(p.compileMs), linkMs: Math.round(p.linkMs), waitMs: Math.round(p.waitMs), totalMs: Math.round(p.compileMs + p.linkMs + p.waitMs) }));
  return {
    format: 1,
    when: new Date().toISOString(),
    browser: { userAgent: nav.userAgent || '', platform: (nav.userAgentData && nav.userAgentData.platform) || nav.platform || '', cores: nav.hardwareConcurrency || 0, deviceMemoryGB: nav.deviceMemory || 0, dpr: env.devicePixelRatio || 1, screen: { w: scr.width || 0, h: scr.height || 0 } },
    gpu: { ...describeGl(gl), rendererSimulated: real && real !== describeGl(gl).renderer ? real : '' },
    choice,
    warm,
    atlas: diag.atlas,
    skipped: diag.skipped.map((x) => ({ ...x })),
    totals: { programs: progs.length, buildMs: progs.reduce((n, p) => n + p.totalMs, 0), slowestMs: progs.reduce((n, p) => Math.max(n, p.totalMs), 0), warmMs: Math.round(diag.warmMs), blindQueries: diag.blind }, blindWhat: diag.blindWhat.slice(),
    slices: diag.slices.map((s) => ({ ...s, ms: Math.round(s.ms) })).sort((a, b) => b.ms - a.ms),
    programs: progs.sort((a, b) => b.totalMs - a.totalMs),
    events: diag.events.slice(),
  };
}

/** The diagnostics in short, for the benchmark's report (env.gpuDiag): null where no card was made. */
export function gpuDiagnosticsShort(env = globalThis) {
  const d = gpuDiagnostics(env);
  if (!d.gpu.renderer) return null;
  return {
    angleBackend: d.gpu.angleBackend, maxTextureSize: d.gpu.limits.MAX_TEXTURE_SIZE || 0, extensions: d.gpu.extensions.length, atlas: d.atlas,
    programs: d.totals.programs, buildMs: d.totals.buildMs, warmMs: d.totals.warmMs, skipped: d.skipped.map((x) => ({ feature: x.feature, why: x.why, ms: x.ms, kept: x.kept, early: x.early })),
    slowest: d.programs.slice(0, 5).map((p) => ({ label: p.label, fsChars: p.fsChars, totalMs: p.totalMs })), warm: d.slices.slice(0, 8).map((s) => ({ label: s.label, ms: s.ms })),
  };
}

/** The diagnostics as the plain text file a player sends: a header, the card, the slowest steps and programs, the events, then the JSON for a tool to read. */
export function gpuDiagnosticsText(d = gpuDiagnostics(), shell = null) {
  const g = d.gpu || {}, L = [];
  L.push('SPACE WANDERER GPU DIAGNOSTICS', `taken ${d.when}`, '');
  L.push(`renderer:    ${g.renderer || '(none: no card was made)'}${g.rendererSimulated ? `   [shown to the game as ${g.rendererSimulated}]` : ''}`, `vendor:      ${g.vendor}`, `ANGLE:       ${g.angleBackend || '(not shown)'}`, ...(shell ? [`backend:     chosen ${shell.current} (${shell.source}); vendor ${shell.vendor || '?'}; pick ${shell.pinned || 'auto'}; next start ${shell.next || '-'}`] : []), `GL version:  ${g.glVersion}`, `GLSL:        ${g.shadingLanguage}`);
  L.push(`MAX_TEXTURE_SIZE ${g.limits && g.limits.MAX_TEXTURE_SIZE}   MAX_3D_TEXTURE_SIZE ${g.limits && g.limits.MAX_3D_TEXTURE_SIZE}   MAX_ARRAY_TEXTURE_LAYERS ${g.limits && g.limits.MAX_ARRAY_TEXTURE_LAYERS}   MAX_UNIFORM_BLOCK_SIZE ${g.limits && g.limits.MAX_UNIFORM_BLOCK_SIZE}`);
  L.push(`browser:     ${d.browser.userAgent}`, `machine:     ${d.browser.platform}, ${d.browser.cores} cores, ${d.browser.deviceMemoryGB || '?'} GB (browser's figure), screen ${d.browser.screen.w}x${d.browser.screen.h} @${d.browser.dpr}x`);
  if (d.choice) L.push(`the game's choice: ${JSON.stringify(d.choice)}`);
  if (d.warm) L.push(`warm-up: ${JSON.stringify(d.warm)}`);
  if (d.atlas) L.push(`models atlas: ${JSON.stringify(d.atlas)}`);
  { const R = residencyReport(8); L.push(`card memory (residency.js): ${R.mb} MB registered, ${Object.entries(R.byCategory).map(([k, v]) => `${k} ${v.mb}`).join(', ')}; budgets ${JSON.stringify(R.budgetMb)} MB of a ${R.card.mb} MB card (${R.card.source}); evictions ${R.evictions}`); for (const t of R.top) L.push(`  ${String(t.mb).padStart(8)} MB  ${t.label} (${t.category}, ${t.n})`); }
  L.push('', `PROGRAMS BUILT: ${d.totals.programs}, ${d.totals.buildMs} ms in all (compile + link + the wait for the result), the slowest ${d.totals.slowestMs} ms; warm-up ${d.totals.warmMs} ms wall time`);
  L.push('  (a program: the warm-up step it was built in, fragment source characters and loops, compile / link / wait ms)');
  for (const p of d.programs.slice(0, 25)) L.push(`  ${String(p.totalMs).padStart(7)} ms  ${String(p.label).padEnd(14)} fs ${String(p.fsChars).padStart(6)} chars ${String(p.fsLoops).padStart(3)} loops  compile ${p.compileMs}  link ${p.linkMs}  wait ${p.waitMs}  ${p.ok === false ? 'FAILED' : ''}`);
  L.push('', 'WARM-UP STEPS (ms, slowest first):');
  for (const s of d.slices) L.push(`  ${String(s.ms).padStart(7)} ms  ${s.label}  (${s.steps} step${s.steps === 1 ? '' : 's'})`);
  L.push('', `PASSES LEFT ON THE PROCESSOR (${(d.skipped || []).length}): each was too slow to prepare on this card, or would not build, so the processor draws it and the rest runs on the card`);
  for (const x of d.skipped || []) L.push(`  ${String(x.ms).padStart(7)} ms  ${String(x.feature).padEnd(12)} ${x.why}${x.early ? '  (from an earlier start: DEVELOPER, RETRY SKIPPED GPU PASSES tries it again)' : x.kept ? '  (kept for this card and build)' : ''}`);
  if (!(d.skipped || []).length) L.push('  (none)');
  L.push('', 'EVENTS:');
  for (const e of d.events) L.push(`  ${String(e.at).padStart(8)} ms  ${e.text}`);
  if (!d.events.length) L.push('  (none)');
  L.push('', `EXTENSIONS (${(g.extensions || []).length}): ${(g.extensions || []).join(' ')}`, '', 'JSON:', JSON.stringify(d));
  return L.join('\n');
}

/** The file's name: space-wanderer-gpu-diagnostics-<date>-<time>.txt (like the benchmark's report). */
export function diagnosticsFileName(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `space-wanderer-gpu-diagnostics-${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}.txt`;
}

/** Save the diagnostics through the platform ({ saveFile(name, text) }): { ok, name, where, path }. Never throws. */
export async function saveDiagnostics(platform, env = globalThis, date = new Date()) {
  const name = diagnosticsFileName(date);
  try {
    if (!platform || typeof platform.saveFile !== 'function') return { ok: false, name, where: 'none', path: null };
    let shell = null;
    try { shell = platform.gpuBackend ? await platform.gpuBackend.status() : null; } catch { shell = null; } // (the desktop build's ANGLE choice: electron/backend.js)
    const r = await platform.saveFile(name, gpuDiagnosticsText(gpuDiagnostics(env), shell));
    return { ok: !!(r && r.ok), name, where: (r && r.where) || 'download', path: (r && r.path) || null };
  } catch { return { ok: false, name, where: 'none', path: null }; }
}
