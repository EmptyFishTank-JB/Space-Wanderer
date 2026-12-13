// The map GPU probe's pure parts (dev/map-gpu-probe.html): what a translated shader is made of (ANGLE's HLSL on Direct3D 11), which of the
// card's programs a draw call belongs to, the numbers of a run boiled down, and the short text the page copies. No page, no card: Node tests
// it (tests/map-gpu-probe.test.mjs).

export const PROBE_VERSION = 1;

const count = (src, re) => (src.match(re) || []).length;

/**
 * What the translated source of a fragment shader holds that costs on Direct3D 11. src: the text WEBGL_debug_shaders gives back (on ANGLE's
 * Direct3D 11 it is HLSL; on other backends it is not, and `target` says so). Counts:
 *   arrays    local and static arrays declared (name, size, whether `static`) and how many of their uses are indexed by something other than a
 *             literal (dynIndexed): FXC makes those indexable temps (x0[n] in its disassembly), kept in memory the card has to spill to
 *   xTemps    names of the form x0[ (the compiler's own indexable temps, if the text is its disassembly)
 *   attrs     [loop] [unroll] [flatten] [branch] written out, and the macros ANGLE writes them with (LOOP UNROLL FLATTEN BRANCH): a loop FXC is told to unroll
 *             or a branch it is told to flatten (both sides run) are what to look for
 *   ddx, ddy  derivative uses (a texture() call with implicit derivatives inside a loop is what forces an unroll)
 *   fetches   .Load( (texelFetch), .SampleLevel( (textureLod), .Sample( (texture), .SampleGrad( ; loops: `for (` statements
 */
export function analyzeHlsl(src) {
  const text = String(src || '');
  const lines = text ? text.split('\n').length : 0;
  const hlsl = /\bcbuffer\b|\bSampleLevel\b|\.Load\(|\bSV_Target|\bfloat4\s+gl_/.test(text) || /\bstatic\s+(float|int|uint)/.test(text);
  const arrays = [];
  const decl = /\b(static\s+)?(?:const\s+)?(?:float|int|uint|bool)(?:[1-4](?:x[1-4])?)?\s+(\w+)\s*\[(\d+)\]/g;
  let m;
  while ((m = decl.exec(text))) arrays.push({ name: m[2], size: Number(m[3]), static: !!m[1], dynIndexed: 0 });
  const dyn = new Map(); // (a name's uses indexed by something other than a literal: counted once for the name, however many declarations it has)
  for (const a of arrays) {
    if (dyn.has(a.name)) continue;
    const use = new RegExp(`\\b${a.name}\\s*\\[([^\\]]*)\\]`, 'g');
    let u, n = 0;
    while ((u = use.exec(text))) if (!/^\s*\d+\s*$/.test(u[1])) n++;
    dyn.set(a.name, n);
  }
  for (const a of arrays) a.dynIndexed = dyn.get(a.name);
  const code = text.replace(/^\s*#define.*$/gm, ''); // (a macro's own definition is not a use)
  const attr = (w) => count(code, new RegExp(`\\[\\s*${w}\\s*(?:\\([^)]*\\))?\\s*\\]`, 'g'));
  const macro = (w) => count(code, new RegExp(`\\b${w}\\b`, 'g'));
  return {
    target: hlsl ? 'hlsl' : 'other', lines, arrays: arrays.length, staticArrays: arrays.filter((a) => a.static).length,
    dynIndexed: [...dyn.values()].reduce((s, v) => s + v, 0),
    arrayList: arrays.slice(0, 40), xTemps: count(text, /\bx\d+\s*\[/g),
    loop: attr('loop') + macro('LOOP'), unroll: attr('unroll') + macro('UNROLL'), flatten: attr('flatten') + macro('FLATTEN'), branch: attr('branch') + macro('BRANCH'),
    ddx: count(text, /\bddx(?:_coarse|_fine)?\s*\(/g), ddy: count(text, /\bddy(?:_coarse|_fine)?\s*\(/g),
    load: count(text, /\.Load\s*\(/g), sampleLevel: count(text, /\.SampleLevel\s*\(/g), sample: count(text, /\.Sample\s*\(/g), sampleGrad: count(text, /\.SampleGrad\s*\(/g),
    forLoops: count(text, /\bfor\s*\(/g),
  };
}

/** One line of a shader's analysis, for the report. */
export function hlslLine(tag, a) {
  if (!a) return `hlsl ${tag}: not available (no WEBGL_debug_shaders)`;
  if (a.target !== 'hlsl') return `hlsl ${tag}: the translation is not HLSL (${a.lines} lines): this card is not on Direct3D 11`;
  return `hlsl ${tag}: ${a.lines} lines | arrays ${a.arrays} (static ${a.staticArrays}) indexed-by-variable ${a.dynIndexed} x0[ ${a.xTemps} | [loop] ${a.loop} [unroll] ${a.unroll} [flatten] ${a.flatten} [branch] ${a.branch} | ddx ${a.ddx} ddy ${a.ddy} | Load ${a.load} SampleLevel ${a.sampleLevel} Sample ${a.sample} SampleGrad ${a.sampleGrad} | for ${a.forLoops}`;
}

/** Which of the map's programs a fragment shader's source is: 'bubbles' (the ray caster), 'blit' (the kept picture laid on the frame) or 'geo' (the geometry). */
export function classifyProgram(fsSrc) {
  const s = String(fsSrc || '');
  if (/\buSph\b/.test(s)) return 'bubbles';
  if (/\buTex\b/.test(s)) return 'blit';
  return 'geo';
}

export const median = (a) => { const s = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };

/**
 * A run's frames boiled down. frames: [{ wall (the whole frame's ms, the card waited for), prep (the bubbles' own ms on the processor: binning, packing, upload,
 * the draw call), gpu: { bubbles, blit, geo, clear } (the card's ms by pass, from the timer queries; null where they didn't come back), step, n, walls }].
 * Returns the medians of each, and how many frames had a card time.
 */
export function summarizeFrames(frames) {
  const pick = (f) => median(frames.map(f));
  const passes = {};
  for (const k of ['bubbles', 'blit', 'geo', 'clear']) passes[k] = pick((f) => (f.gpu ? f.gpu[k] ?? 0 : null));
  const tot = pick((f) => (f.gpu ? Object.values(f.gpu).reduce((s, v) => s + (v || 0), 0) : null));
  return { frames: frames.length, timed: frames.filter((f) => f.gpu).length, wall: pick((f) => f.wall), prep: pick((f) => f.prep), gpu: passes, gpuTotal: tot, step: pick((f) => f.step), n: pick((f) => f.n), walls: pick((f) => f.walls) };
}

const ms1 = (x) => (x == null ? '-' : x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
const clip = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}~` : s; };
export const MAX_CHARS = 9000;
/** The shaders the page builds and reports on: the one the game draws with (the hits in registers), the same with the hits in an array, and the exact march's. */
export const TAGS = ['shade', 'shade-array', 'march'];

/**
 * The text COPY REPORT puts on the clipboard. data: { date, version, userAgent, renderer, vendor, timerQuery, debugShaders, disjoint, dpr, warm, meas,
 * compile: { shade, march } each { ok, compileMs, linkMs, drawMs, log }, hlsl: { shade, march } (analyzeHlsl results or null),
 * rows: [{ view, variant, label, s (summarizeFrames), extra }] (extra: a note, e.g. the game's own step and timer ms), cpu: [{ view, step, ms, wall }] }.
 */
export function formatReport(data, max = MAX_CHARS) {
  const d = data || {}, yn = (v) => (v == null ? '?' : v ? 'yes' : 'no');
  const L = [];
  L.push(`SPACE WANDERER MAP GPU PROBE v${PROBE_VERSION} ${d.date || ''} game ${clip(d.version || 'unavailable', 40)}`);
  L.push(`UA ${clip(d.userAgent, 150)}`);
  L.push(`GL ${clip(d.renderer || 'hidden', 100)} | vendor ${clip(d.vendor || 'hidden', 40)} | dpr ${d.dpr ?? '?'}`);
  L.push(`timer-query ${yn(d.timerQuery)} debug-shaders ${yn(d.debugShaders)} disjoint ${yn(d.disjoint)} warm ${d.warm ?? '?'} meas ${d.meas ?? '?'} frames`);
  for (const tag of TAGS) {
    const c = d.compile && d.compile[tag];
    if (c) L.push(`shader ${tag}: ${c.ok ? 'ok' : `FAILED ${clip(c.log, 80)}`} compile ${ms1(c.compileMs)} ms link ${ms1(c.linkMs)} ms first draw ${ms1(c.drawMs)} ms`);
  }
  for (const tag of TAGS) if (d.hlsl && (d.hlsl[tag] !== undefined)) L.push(hlslLine(tag, d.hlsl[tag]));
  L.push('ms/frame, medians: gpu = the card\'s own time by pass from timer queries (bub the ray caster, blit, geo the geometry, clr), tot their sum; wall = the whole frame waited for; prep = the processor\'s share of the bubbles (binning, packing, upload); step; n spheres; w walls');
  let view = null;
  for (const r of d.rows || []) {
    if (r.view !== view) { view = r.view; L.push(`-- ${view}`); }
    const s = r.s || {}, g = s.gpu || {};
    const gpu = s.timed ? `bub ${ms1(g.bubbles)} blit ${ms1(g.blit)} geo ${ms1(g.geo)} clr ${ms1(g.clear)} tot ${ms1(s.gpuTotal)}` : 'no card time';
    L.push(`${clip(r.label || r.variant, 22).padEnd(22)} | ${gpu} | wall ${ms1(s.wall)} prep ${ms1(s.prep)} | step ${s.step == null ? '-' : Math.round(s.step)} n${s.n == null ? '-' : Math.round(s.n)} w${s.walls == null ? '-' : Math.round(s.walls)}${r.extra ? ` | ${clip(r.extra, 80)}` : ''}`);
  }
  if (d.cpu && d.cpu.length) {
    L.push('-- the processor\'s bubbles at the step it chose (what the card is measured against)');
    for (const c of d.cpu) L.push(`${clip(c.view, 22).padEnd(22)} | bubbles ${ms1(c.ms)} ms at step ${c.step == null ? '-' : Math.round(c.step)} | whole frame ${ms1(c.wall)}`);
  }
  if (d.errors && d.errors.length) for (const e of d.errors) L.push(`ERR ${clip(e, 120)}`);
  let text = L.join('\n');
  if (text.length > max) text = `${text.slice(0, max - 12)}\n[truncated]`;
  return text;
}
