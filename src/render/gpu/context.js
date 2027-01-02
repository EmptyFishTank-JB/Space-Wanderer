// The graphics card, for the GPU renderer: one WebGL2 context, made the first time the GPU is asked for and never
// before (with RENDERER on SOFTWARE there is none at all), what the card can do (its probe), whether it's been lost,
// a count of the failures in a row (at three it's off until a reload), and the decision each frame (gpuDecide, the
// choice itself choose.js's). The worlds layer draws on it, and warms its shader through onWarm. Importable in Node:
// nothing runs as it loads, and with no WebGL2 there the GPU is never chosen.
import { chooseRenderer, urlRenderer, SOFTWARE_GPU } from './choose.js';
import { zModeFor, colorModeFor, setLoopRule } from './frame.js';
import { packOn, kickUnpacker, setPackRule } from './frame-pack.js';
import { drainGl } from './gl-check.js';
import { report as reportBackend } from './backend-ui.js';
import { watchGl } from './readback-watch.js';
import { cacheGl } from './state-cache.js';
import { probeGl } from './gl-probe.js';
import { residency } from './residency.js';
import { instrumentGl, setBuildLabel, diagEvent, diagSlice, diag, diagSkips } from './diagnostics.js';
import { skipFor, storeSkip, clearSkips, hashText, featureName, skippedNote } from './skips.js';
import { parallelBuild, kickAll, programsReady, dropPrograms, sweepRetired } from './shader-build.js';
import { captureSources } from './shader-capture.js';

/** The context's attributes: no alpha, depth or stencil of its own, nothing kept between frames. */
const ATTRS = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };

let dev = null, made = false, generation = 0, failures = 0, broken = false;
const warmers = []; // { fn, label, feature, core, heavy, budgetMs, sources }: what is built and tried when the GPU is first chosen on a card (onWarm)
let shaderGen = -1, slowGen = -1, decided = null, decidedKey = [], lastSearch = null, lastUrl = null;
/**
 * The warm-up of a card's generation: state 'idle' (not asked yet), 'running' (one step a frame: the processor draws meanwhile), 'ready', 'failed' (a step threw) or 'slow' (the watchdog gave up).
 * A step is one warmer, or one yield of a warmer that is a generator (a shader build polled each frame, not waited for).
 */
const warm = { gen: -1, state: 'idle', i: 0, it: null, label: '', startedAt: 0, ms: 0, steps: 0, longest: 0, sync: false, w: null, itStart: 0, late: false, only: null, persist: true, pre: new Map(), preQ: [] };
const tnow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/**
 * The watchdog's limits (ms): the whole warm-up (past it the slow passes still to prepare are left on the processor), one step that blocked the page this long (the pass it was is left on the processor; a core step
 * gives the GPU up), and the time a generator warmer (a parallel shader build, polled a frame at a time) is given for itself (past it its programs are deleted and the pass is left on the processor).
 */
export let WARM_LIMIT_MS = 150000, STEP_LIMIT_MS = 45000, BUDGET_MS = 60000;
/** How long a warm-up step may spend finding and kicking later passes' programs (ms; at least one pass a step). Long on purpose: the loading screen is up, and a pass kicked frames late builds that much later
 * (the browser's threads take the programs in the order kicked); 6 ms kicked one pass a frame and the last some 20 frames in. */
export const PREFETCH_MS = 40;
/** For the tests: the watchdog's limits. */
export function setWarmLimitsForTest(warmMs, stepMs, budgetMs = 60000) { WARM_LIMIT_MS = warmMs; STEP_LIMIT_MS = stepMs; BUDGET_MS = budgetMs; }
const testHooks = {}; // label -> { budgetMs, stepMs, throws, slow }: a warmer made to go over its time, or to throw (the tests)
/**
 * ?gpuwarm=sea:budget=1,ground:throw,models:slow=60000 (a dev flag, the pages' and the probe's way to make a warmer behave badly, as setWarmerForTest does): label:key[=value] entries, comma apart
 * (budget: its time in ms, step: its step limit, throw, slow: the ms its step reports). A label with a space is written with %20 (sea%20clouds).
 */
export function parseWarmHooks(search) {
  const out = {};
  const m = /[?&]gpuwarm=([^&]*)/.exec(search || '');
  if (!m) return out;
  let text = m[1];
  try { text = decodeURIComponent(text); } catch { /* as written */ }
  for (const e of text.split(',')) {
    const [label, spec = ''] = e.split(':');
    if (!label) continue;
    const h = (out[label.trim()] = out[label.trim()] || {});
    const [k, v] = spec.split('=');
    if (k === 'budget') h.budgetMs = Number(v) || 1; else if (k === 'step') h.stepMs = Number(v) || 1; else if (k === 'throw') h.throws = true; else if (k === 'slow') h.slow = Number(v) || 1e9;
  }
  return out;
}
/** For the tests: make one warmer behave badly. { budgetMs } its own time budget, { stepMs } its step limit, { throws: true } it throws before it runs, { slow: ms } it reports that many ms as its step's time. null clears. */
export function setWarmerForTest(label, hook) { if (hook) testHooks[label] = hook; else delete testHooks[label]; }
let notice = '';
/** A line for the player the game is to show once (the watchdog fell back, the card was lost for good): src/main.js polls it. */
export const takeGpuNotice = () => { const n = notice; notice = ''; return n; };
const say = (t) => { notice = t; diagEvent(t); };
const loses = []; // the times (ms) the context was lost

/**
 * ?gpureal=1 (a dev flag): a software card (SwiftShader here) is treated as a real one for EVERY pass at once (the one frame, the track, the sea, the ground, the effects, the clouds'
 * volume...): its name is hidden from the choice, so softwareGpu is false everywhere (choose.js SOFTWARE_GPU is tested on this name). It is how the game's first minutes on a real
 * card are rehearsed with no card (tools/gpu-boot-probe.mjs): the pictures are as slow as the processor, the shaders and passes are the real card's.
 */
export const GPU_REAL_NAME = 'SIMULATED REAL CARD (?gpureal=1)';
export const gpuRealWanted = (search = (typeof location !== 'undefined' && location.search) || '') => /[?&]gpureal=1\b/.test(search || '');
const realCardName = (name) => (gpuRealWanted() ? GPU_REAL_NAME : name);

/** The card's own name, whatever ?gpureal=1 shows the choice (for the diagnostics). */
function rawRendererName(gl) {
  try { const dbg = gl.getExtension('WEBGL_debug_renderer_info'); return String((dbg && gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || ''); } catch { return ''; }
}
/** What a card can do, as the choice needs it. */
function probeOf(gl) {
  const dbg = gl.getExtension('WEBGL_debug_renderer_info'), hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  const name = String((dbg && gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
  return {
    webgl2: true,
    renderer: realCardName(name),
    highpBits: hp ? hp.precision : 0,
    maxLayers: gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) | 0,
    maxUbo: gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) | 0,
  };
}

/**
 * The card: { gl, canvas, probe, zMode, lost, generation }, made once (on an OffscreenCanvas, else a canvas that's never put
 * on the page), or null where there's no WebGL2. Lost, it's marked so and its generation moves on; restored, the
 * same, and whatever was built on it is built again by its owner (each keeps the generation it built for).
 */
export function gpuDevice() {
  if (made) return dev;
  made = true;
  const canvases = [() => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : null), () => (typeof document !== 'undefined' ? document.createElement('canvas') : null)];
  for (const make of canvases) {
    let canvas = null, gl = null;
    try { canvas = make(); if (canvas && canvas.addEventListener) canvas.addEventListener('webglcontextcreationerror', (e) => { reportBackend('context-error', String((e && e.statusMessage) || '').slice(0, 160)); }); gl = canvas && canvas.getContext('webgl2', ATTRS); } catch { gl = null; } // (a context that would not be made is told to the desktop shell: it moves the ANGLE backend on)
    if (!gl) continue;
    // (zMode: how the shared frame holds depth, 'float' where the card renders to float textures, else 'bytes': frame.js)
    try { instrumentGl(gl); } catch { /* (the builds timed: diagnostics.js; not worth a card) */ }
    watchGl(gl); // (its readbacks and waits counted into the frame's own counts: readback-watch.js)
    cacheGl(gl); // (the calls that would change nothing left out: state-cache.js)
    probeGl(gl); // (?glprobe=1 only, dev: every call followed by getError, the first failing one reported with the state it ran in: gl-probe.js; off, nothing is wrapped)
    const d = { gl, canvas, probe: probeOf(gl), rendererTrue: rawRendererName(gl), lost: false, generation, zMode: zModeFor(gl, typeof location !== 'undefined' ? location.search : '') };
    residency.setCard(d.rendererTrue || (d.probe && d.probe.renderer) || ''); // (the budgets follow the card's memory, estimated from its name: residency.js)
    setLoopRule(d.rendererTrue); // (which loops are hidden from the compiler: Direct3D's FXC writes out every loop it can count, the other backends' unroll well: frame.js noUnroll)
    d.colorMode = colorModeFor(gl, d.zMode, typeof location !== 'undefined' ? location.search : ''); // ('hdr': the shared frame's color is RGBA16F; else 'ldr', RGBA8: frame.js)
    setPackRule(); // (the passes packed where the loop rule in force is Direct3D's: frame-pack.js)
    if (packOn()) kickUnpacker(gl, d.zMode); // (Direct3D: the packed passes' unpack, built beside everything else: frame-pack.js)
    // Lost (the driver reset it: on Windows a TDR after a shader ran too long, or the card was unplugged): marked so and the generation moves on, so whatever was built on it is built again by its owner
    // once it is back, through the same step-by-step warm-up (never all at once in one frame). A card lost three times in five minutes is not trusted again until a reload: a driver that resets on every
    // build would otherwise be asked to build everything again forever.
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); d.lost = true; d.generation = ++generation; residency.clear(); // (what was registered is gone with the card: the owners register again as they build again)
      const t = Date.now(); loses.push(t); while (loses.length && t - loses[0] > 300000) loses.shift();
      diagEvent(`the graphics context was lost (${loses.length} in 5 minutes)${warm.state === 'running' ? `, while preparing ${warm.label}` : ''}`);
      if (loses.length >= 3 && !broken) { broken = true; say('THE GRAPHICS CARD WAS LOST THREE TIMES: BACK ON THE PROCESSOR UNTIL A RELOAD'); }
    });
    // (a restored context has none of its extensions on: the float targets are asked for again, and the depth mode settled afresh)
    canvas.addEventListener('webglcontextrestored', () => { d.lost = false; d.zMode = zModeFor(gl, typeof location !== 'undefined' ? location.search : ''); d.colorMode = colorModeFor(gl, d.zMode, typeof location !== 'undefined' ? location.search : ''); d.generation = ++generation; diagEvent('the graphics context was restored'); });
    dev = d;
    fetchBuildId();
    try { globalThis.__swGpuContext = { gl, rendererTrue: rawRendererName(gl), warm: () => ({ ...warm, it: undefined }), choice: () => decided }; } catch { /* no global */ }
    break;
  }
  if (!dev) reportBackend('no-webgl2', null); // (no card could be made by any canvas: the desktop shell tries the next ANGLE backend at the next start)
  return dev;
}
/**
 * What the flight's GPU frame did this frame that the app's own passes must know (src/render/app.js reads and clears it): quantDone, the
 * palette and dither were put on the picture by the card, so the processor's pass is skipped.
 */
export const frameState = {
  quantDone: false,
  // the picture's own effects the card is to do at the frame's end (GPU stage 5b): app.js sets fx { bloom, fxaa, sharpen, quant, scale, ssaa: { w, h, ctx } | null }
  // before a frame; the flight's frame end (render-post.js gpuTail) takes it from the options it was given, does what it can on the card and notes what it did in
  // fxDone { bloom, fxaa, sharpen, quant, ssaa }, which app.js reads (and clears) to leave those passes out
  fx: null,
  fxDone: null,
};
/** Whether the one GPU frame is wanted: RENDERER on GPU and a real card (a software one, the processor standing in for it, keeps the frame on the processor; ?gpuframe=1 asks for it anyway, for tests). */
export function gpuFrameWanted(r, search = (typeof location !== 'undefined' && location.search) || '') {
  return !!r && r.path === 'gpu' && (!r.softwareGpu || /[?&]gpuframe=1\b/.test(search || ''));
}
/**
 * Whether a race's track is handed to the card (src/flight/gpu-track.js): RENDERER on GPU and a real card, as the one GPU frame; a software one (the processor standing in for it) keeps
 * the track on the processor, with the processor's budgets, and ?gputrack=1 asks for the card's anyway (the tests, and the pictures taken on a software card).
 */
export function gpuTrackWanted(r, search = (typeof location !== 'undefined' && location.search) || '') {
  return !!r && r.path === 'gpu' && (!r.softwareGpu || /[?&]gputrack=1\b/.test(search || ''));
}
/**
 * Whether the near sea is drawn by the card (src/flight/gpu-sea.js): RENDERER on GPU and a real card; a software one (the processor standing in for it) keeps the sea on the processor,
 * and ?gpusea=1 asks for the card's anyway (the tests, and the pictures taken on a software card).
 */
export function gpuSeaWanted(r, search = (typeof location !== 'undefined' && location.search) || '') {
  return !!r && r.path === 'gpu' && gpuFeatureOn('sea') && (!r.softwareGpu || /[?&]gpusea=1\b/.test(search || ''));
}
/**
 * Whether the near ground is drawn by the card (src/flight/gpu-ground.js): RENDERER on GPU and a real card; a software one (the processor standing in for it) keeps the ground on the
 * processor, and ?gpuground=1 asks for the card's anyway (the tests, and the pictures taken on a software card).
 */
export function gpuGroundWanted(r, search = (typeof location !== 'undefined' && location.search) || '') {
  return !!r && r.path === 'gpu' && gpuFeatureOn('ground') && (!r.softwareGpu || /[?&]gpuground=1\b/.test(search || ''));
}
/** Whether the near ground takes the crisp look (per-pixel color from the world's maps, light and detail: gpu-ground-glsl.js): where the card draws the ground, unless ?nearlook=0 asks for the old per-triangle one (the pictures' "before"). */
export function gpuCrispWanted(r, search = (typeof location !== 'undefined' && location.search) || '') {
  return gpuGroundWanted(r, search) && !/[?&]nearlook=0\b/.test(search || '');
}
/** Whether the crisp near ground is seamless (gpu-ground-glsl.js: its meshes' rings morph into one another by distance and height, the grain is laid with no repeat, the maps' texels are broken up, rocks grow in): unless ?seamless=0 asks for the old look (the pictures' "before"). */
export function gpuSeamlessWanted(r, search = (typeof location !== 'undefined' && location.search) || '') {
  return gpuCrispWanted(r, search) && !/[?&]seamless=0\b/.test(search || '');
}
/** Whether the near ground continues under the sea as a real seabed (gpu-ground.js crispVerts, the underwater pass gpu-under.js, world3d.js bedDepthM): unless ?seabed=0 asks for the old shore-only sink (the pictures' "before"). */
export function gpuSeabedWanted(r, search = (typeof location !== 'undefined' && location.search) || '') {
  return gpuCrispWanted(r, search) && !/[?&]seabed=0\b/.test(search || '');
}
/** Whether faces the star does not reach get the sky's fill and the bare rock its strata (gpu-ground-glsl.js crispTint): unless ?nearfill=0 asks for the old look (a face turned from the star was the starlight floor, black). */
export function gpuFillWanted(r, search = (typeof location !== 'undefined' && location.search) || '') {
  return gpuCrispWanted(r, search) && !/[?&]nearfill=0\b/.test(search || '');
}
/** Whether the crisp near ground takes the ball's aerial perspective and light (aerial-glsl.js: the handoff from the ball at 300 km shows no step): unless ?nearair=0 asks for the mesh's own haze (the handoff pictures' "before"). */
export function gpuAerialWanted(search = (typeof location !== 'undefined' && location.search) || '') {
  return !/[?&]nearair=0\b/.test(search || '');
}
/** Whether the clouds' sheet is one layer from orbit down to the ground (gpu-sea-glsl.js SEA_FS_TOP: the sheet over the land and the sea below the handoff, and the ball's land under the clouds' shadows): unless ?nearcloud=0 asks for the old split (the ball's sheet alone, the mesh with none). */
export function gpuNearCloudWanted(search = (typeof location !== 'undefined' && location.search) || '') {
  return !/[?&]nearcloud=0\b/.test(search || '');
}
/**
 * The clouds' volume below the handoff (src/flight/gpu-cloud3d.js: a deck with a thickness grown from the same coverage, raymarched on the card, its shadows from the same volume) instead of the sheet: the step
 * budget of its quality, 0 for the sheet alone. ?cloud3d=0 (or sheet) gives the sheet, ?cloud3d=low or high picks the quality, else the graphics setting's (setting: 'sheet', 'low', 'high'; unset: high).
 */
export function gpuCloud3dSteps(setting, search = (typeof location !== 'undefined' && location.search) || '') {
  if (!gpuFeatureOn('sea clouds')) return 0; // (the volume's programs were left on the processor: the sheet)
  const m = /[?&]cloud3d=(\w+)/.exec(search || ''), q = m ? m[1] : setting || 'high';
  return q === '0' || q === 'sheet' || q === 'off' ? 0 : q === 'low' ? 22 : 40;
}
/**
 * Whether the clouds are the ten genera in three layers (src/flight/weather.js, gpu-cloud-layers-glsl.js: the weather model drives low, mid and high layers, marched at half the picture's size) or only the old
 * low deck (?cloudlayers=low: the comparison, the deck of "The clouds as a volume" exactly). Default: the layers.
 */
export function gpuCloudLayers(search = (typeof location !== 'undefined' && location.search) || '') {
  if (!gpuFeatureOn('sea clouds')) return false;
  const m = /[?&]cloudlayers=(\w+)/.exec(search || '');
  return !(m && (m[1] === 'low' || m[1] === '0' || m[1] === 'off'));
}
/**
 * Whether the ground's shade under the clouds is the card's (the sun's optical depth through all ten genera of the layered weather, gpu-sea-draw.js shadowField): unless ?cloudshadow=0 asks for the coarse
 * 48 x 27 field of the old low deck (gpu-clouds.js: the pictures' "before"), which is also what the ground has where the layered weather is off.
 */
export function gpuCloudShadow(search = (typeof location !== 'undefined' && location.search) || '') {
  return !/[?&]cloudshadow=0\b/.test(search || '');
}
/** Whether the near sea reads the fine map's shelf (gpu-sea-glsl.js: the ball's own shallows at the handoff, and the shelf's shore below it) and takes the ball's haze from high up: unless ?nearshelf=0 asks for the 384 map's depth and the sea's own haze (the pictures' "before"). */
export function gpuShelfWanted(search = (typeof location !== 'undefined' && location.search) || '') {
  return !/[?&]nearshelf=0\b/.test(search || '');
}
/**
 * Whether a race's effects are drawn by the card (src/flight/gpu-fx.js: the lamps' light pools and the clouds' shadows on the ground, the dust, sprays and streaks and the drives' burn as particles in the world,
 * the racers' shadows, the belt haze): RENDERER on GPU and a real card; a software one (the processor standing in for it) keeps them on the processor, and ?gpufx=1 asks for the card's anyway (the tests,
 * and the pictures taken on a software card).
 */
export function gpuFxWanted(r, search = (typeof location !== 'undefined' && location.search) || '') {
  return !!r && r.path === 'gpu' && gpuFeatureOn('fx') && (!r.softwareGpu || /[?&]gpufx=1\b/.test(search || ''));
}
/** Whether a card has been made (with RENDERER on SOFTWARE, never). */
export const gpuMade = () => made && !!dev;

/** The file a warmer was registered from, for its name in the diagnostics ('gpu-sea-draw.js' -> 'sea'). */
function labelFromStack() {
  try { const m = /([\w-]+)\.js:\d+:\d+\)?\s*$/m.exec(new Error().stack.split('\n').slice(3).join('\n')); return m ? m[1].replace(/^gpu-/, '').replace(/-(draw|gl)$/, '') : ''; } catch { return ''; }
}
/**
 * fn(dev), run once a generation when the GPU is first chosen on it (a shader built and tried): a throw, and that pass is not on the card (opts.core: the GPU is not at all). fn may be a generator: each `yield` gives the
 * frame back (a program's build is polled with KHR_parallel_shader_compile, never waited for), and it carries on at the next; it should clean up in a `finally` (the programs it kicked) as it may be stopped between two
 * yields. Warmers run one step a frame, in the order they were registered, while the processor draws the worlds (gpuDecide says 'preparing'); the GPU is chosen when the last has finished. label: its name in the
 * notes and the diagnostics (by default, its file's), and the pass's feature id (gpuFeatureOn(label) is the gate its drawer and the passes' wanted-functions ask).
 * opts: { core: true } the one frame itself (a failure or a stall gives the GPU up); { heavy: true } a slow one, left on the processor when the whole warm-up's time is out; { budgetMs } its own time (BUDGET_MS);
 * { sources: () => [GLSL...] } the shaders it builds, hashed for the record of a skip (else the game's build id, else the code's own text);
 * { pairs: (dev) => [[vs, fs], ...] } a generator warmer's final programs (a synchronous one's are found by running it on a stand-in), kicked early with every other pass's (prefetchStep).
 */
export function onWarm(fn, label, opts = {}) {
  const name = label || labelFromStack() || `warm${warmers.length}`;
  warmers.push({ fn, label: name, feature: name, core: !!opts.core, heavy: !!opts.heavy, budgetMs: opts.budgetMs || 0, sources: opts.sources || null, pairs: opts.pairs || null, hash: '' });
}
/** The labels of the warmers, in the order they run. */
export const gpuWarmLabels = () => warmers.map((w) => w.label);
/** How far the warm-up has got: { state, done, total, label, ms } (the options' note, the status line on screen, the diagnostics). */
export const gpuWarmState = () => ({ state: warm.state, done: warm.i, total: warmers.length, label: warm.label, ms: warm.state === 'running' ? Math.round(tnow() - warm.startedAt) : Math.round(warm.ms), skipped: skipped.size });


// ── the passes left on the processor (skips.js) ──
const skipped = new Map(); // feature -> { why, ms, kept (stored for the next start), early (it came from an earlier start's record, not found out now), at }: this session's passes left on the processor
let skipGen = 0, buildId = '', idPending = false;
/** Whether a pass of the GPU is on the card (false: it was too slow to prepare, or would not build here, and its drawer is off; the processor draws it). Every pass is on until the warm-up skips it. */
export const gpuFeatureOn = (feature) => !skipped.has(feature);
/** The game's build (a version or a hash of its files): a skip is kept for it, so a new game, whose shaders may be different, tries the pass again. */
export function setGpuBuildId(id) { buildId = String(id || ''); for (const w of warmers) w.hash = ''; }
/** The game's build as the warm-up knows it ('' until precache-manifest.js's version has come in): the loading screen keys its record of a finished warm-up by it and the card. */
export const gpuBuildId = () => buildId;
/** The game's build, read from the app's own file list (precache-manifest.js's version: a hash of every file): the key a kept skip is good for where its pass has no shaders of its own to hash. Where there is no page, none. */
function fetchBuildId() {
  try {
    if (buildId || idPending || typeof fetch !== 'function' || typeof location === 'undefined') return;
    idPending = true; // (the warm-up waits a moment for it: a kept skip is looked up by it)
    fetch(new URL('../../../precache-manifest.js', import.meta.url), { cache: 'no-store' }) /* (the app's root, from this module: a page under dev/ found it too, not a 404) */.then((r) => (r.ok ? r.text() : '')).then((t) => { const m = /"version":\s*"([0-9a-f]+)"/.exec(t); if (m) setGpuBuildId(m[1]); }).catch(() => { /* no list: the code's own text keys it */ }).finally(() => { idPending = false; });
  } catch { /* no fetch */ }
}
/** The passes left on the processor, as { feature, name, why, ms, kept }, for the note, the diagnostics and the benchmark. */
export const gpuSkippedList = () => [...skipped].map(([feature, v]) => ({ feature, name: featureName(feature), why: v.why, ms: v.ms, kept: !!v.kept, early: !!v.early }));
const hashOf = (w) => w.hash || (w.hash = w.sources ? hashText([].concat(w.sources()).join('\n')) : buildId || hashText(w.fn.toString()));
const cardName = () => (dev && (dev.rendererTrue || (dev.probe && dev.probe.renderer))) || '';
const persistWanted = () => warm.persist && !(typeof location !== 'undefined' && /[?&]gpuskips=off\b/.test(location.search || ''));
/**
 * A pass is left on the processor (this session, and kept for this card and shader build unless why is 'budget' or the page asks ?gpuskips=off): its gate says false from now, nothing is built for it at the
 * next start, and the options say so. why: 'slow', 'blocked', 'error' or 'budget' (skips.js). hash: the shader build's, where the caller has it (a pass built later than the warm-up: the storm).
 */
export function gpuSkipFeature(feature, why, ms = 0, hash = '') {
  const w = warmers.find((x) => x.feature === feature);
  let kept = false;
  if (why !== 'budget' && persistWanted() && (hash || w)) kept = storeSkip(cardName(), feature, hash || hashOf(w), { why, ms });
  skipped.set(feature, { why, ms: Math.round(ms), kept, early: false, at: Date.now() });
  skipGen++;
  diagEvent(`${feature}: left on the processor (${why}, ${Math.round(ms)} ms${kept ? ', kept for this card and build' : ''})`);
  diagSkips(gpuSkippedList());
}
/** Whether a pass built later than the warm-up (the storm's program) was skipped for this card and shader build in an earlier start (and so is not to be built). hash: its shaders'. */
export function gpuSkipKept(feature, hash) {
  if (skipped.has(feature)) return true;
  if (!persistWanted()) return false;
  const k = skipFor(cardName(), feature, hash);
  if (!k) return false;
  skipped.set(feature, { why: k.why, ms: k.ms, kept: true, early: true, at: k.at }); skipGen++; diagSkips(gpuSkippedList());
  return true;
}
/**
 * DEVELOPER, RETRY SKIPPED GPU PASSES: forget what was kept about passes left on the processor (every card's) and what this session skipped, and prepare those passes again now (the processor draws meanwhile:
 * the same steps, only the skipped warmers). Returns { cleared (entries removed from storage), retried (the features prepared again) }.
 */
export function retrySkippedGpuPasses() {
  const cleared = clearSkips();
  // (prepared again only where the warm-up can be run now: with a card, not in the middle of a warm-up; else the kept skips are forgotten for the next start and this session's stay)
  if (!(dev && skipped.size && warm.state !== 'running' && warm.gen === generation)) {
    diagEvent(`retry: ${cleared} kept skips forgotten; nothing to prepare again now`);
    return { cleared, retried: [] };
  }
  const features = [...skipped.keys()];
  skipped.clear(); skipGen++; diagSkips([]);
  diagEvent(`retry: ${features.length} skipped passes will be prepared again (${cleared} kept skips forgotten)`);
  const sync = warm.sync;
  beginWarm(dev, new Set(features)); warm.sync = sync;
  if (sync) while (warm.state === 'running') stepWarm();
  return { cleared, retried: features };
}

/** A GPU run failed (the frame drawn on the processor instead): at three in a row, off until a reload. */
export function gpuFailed(err) {
  failures++;
  if (failures >= 3 && !broken) { broken = true; console.warn('The GPU renderer failed three times in a row: the processor draws until a reload.', err); }
}
/** A GPU run went through: the failures in a row start again. */
export function gpuOk() { failures = 0; }

/**
 * What draws the worlds this frame: setting, the RENDERER row's; search, the page address's query (?renderer= wins).
 * Returns chooseRenderer's { path, reason, softwareGpu } with gpu, the card's name ('' with none). No card is made
 * unless the GPU is wanted. Kept until the setting, the address, the card or its health change.
 */
export function gpuDecide(setting, search = '', staged = false) {
  // (called each frame: the address read again only when it changes, nothing made while the choice stands)
  if (search !== lastSearch) { lastSearch = search; lastUrl = urlRenderer(search); }
  const url = lastUrl, set = setting === 'gpu' ? 'gpu' : 'software';
  if (warm.state === 'running') stepWarm();
  try { sweepRetired(); } catch { /* a stand-in card */ } // (programs given up while still building, deleted once the browser has built them: shader-build.js retireProgram)
  if (decided && decidedKey[0] === set && decidedKey[1] === url && decidedKey[2] === generation && decidedKey[3] === broken && decidedKey[4] === warm.state && decidedKey[5] === slowGen && decidedKey[6] === shaderGen && decidedKey[7] === skipGen) {
    if (warm.state !== 'running') return decided;
    // (preparing: the same answer, its progress kept up to date)
    decided.warming = { done: warm.i, total: warmers.length, label: warm.label };
    return decided;
  }
  const want = { setting: set, url };
  let probe = null;
  const health = { lost: false, broken, shader: false, slow: slowGen === generation };
  if ((url || want.setting) === 'gpu') {
    const d = gpuDevice();
    if (d) {
      probe = d.probe;
      health.lost = d.lost || d.gl.isContextLost();
      // the first time it'd be chosen on this card: the warm-up begins (a step a frame from now: the processor draws until it is done)
      if (chooseRenderer(want, probe, health).path === 'gpu' && warm.gen !== generation) {
        beginWarm(d);
        warm.persist = !/[?&]gpuskips=off\b/.test(search || '');
        Object.assign(testHooks, parseWarmHooks(search));
        // the game (staged: app.js) on a real card builds a step a frame while the processor draws; a software card standing in (the tests, the dev pages, the pictures) and ?warm=sync build it all now, as it always did
        warm.sync = !(staged && (!SOFTWARE_GPU.test(probe.renderer || '') || /[?&]warm=staged\b/.test(search || '')) && !/[?&]warm=sync\b/.test(search || ''));
        if (warm.sync) while (warm.state === 'running') stepWarm();
      }
      health.shader = shaderGen === generation;
      health.slow = slowGen === generation;
    }
  }
  let r = chooseRenderer(want, probe, health);
  if (r.path === 'gpu' && warm.state === 'running') r = { path: 'software', reason: 'preparing', softwareGpu: false, warming: { done: warm.i, total: warmers.length, label: warm.label } };
  decided = { ...r, gpu: (probe && probe.renderer) || '' };
  if (r.path === 'gpu' && skipped.size) decided.skipped = gpuSkippedList(); // (the passes left on the processor: the options' note says which, and why)
  decidedKey = [set, url, generation, broken, warm.state, slowGen, shaderGen, skipGen];
  return decided;
}

function beginWarm(d, only = null) {
  warm.gen = generation; warm.state = 'running'; warm.i = 0; warm.it = null; warm.label = ''; warm.startedAt = tnow(); warm.ms = 0; warm.steps = 0; warm.longest = 0; warm.w = null; warm.late = false; warm.only = only;
  releasePre(d);
  warm.preQ = []; // (filled at the first step, once the warm-up knows whether it is staged: prefetchStep)
  warm.preWanted = true;
  diagEvent(only ? `warm-up again for ${[...only].join(', ')}` : `warm-up begins: ${warmers.length} steps on ${d.probe.renderer}`);
}
/** The next warmer to run, passing by the ones not wanted (a retry's others) and the passes already known to be too slow here (kept from an earlier start) or with no time left for them. Null at the end. */
function nextWarmer() {
  while (warm.i < warmers.length) {
    const w = warmers[warm.i];
    if (warm.only && !warm.only.has(w.feature)) { warm.i++; continue; }
    if (!warm.only && !w.core && skipped.has(w.feature)) { warm.i++; continue; } // (left on the processor earlier in this session, before a lost card came back: not built again)
    if (!w.core && !warm.only && persistWanted()) {
      const k = skipFor(cardName(), w.feature, hashOf(w));
      if (k) { skipped.set(w.feature, { why: k.why, ms: k.ms, kept: true, early: true, at: k.at }); skipGen++; diagSkips(gpuSkippedList()); diagEvent(`${w.label}: left on the processor, as kept for this card and build (${k.why}, ${k.ms} ms)`); warm.i++; continue; }
    }
    if (warm.late && !w.core && w.heavy) { gpuSkipFeature(w.feature, 'budget', 0); warm.i++; continue; }
    return w;
  }
  return null;
}
/** The pass in hand is left on the processor and the warm-up goes on with the next (its generator is closed: its `finally` deletes the programs it kicked). */
function leavePass(w, why, ms) {
  try { if (warm.it && typeof warm.it.return === 'function') warm.it.return(); } catch { /* its clean-up failed: the programs are the context's to lose */ }
  warm.it = null; warm.i++; setBuildLabel('');
  gpuSkipFeature(w.feature, why, ms);
}
/**
 * Every pass's programs kicked early, not each at its own turn (docs/engine/d3d-shaders.md). The browser builds kicked programs on its own threads (KHR_parallel_shader_compile; on Windows, ANGLE's
 * Direct3D 11 compiles on a pool of them), but a pass kicked only when the one before it is done keeps one or two of them busy at a time: the warm-up took the sum of every pass's slowest program
 * (241 s on the owner's RTX 3060 Ti on Direct3D 11). So, a pass a step from the start of the warm-up, while the first passes are being built: its programs found (its `pairs`, or the stand-in
 * capture of a synchronous warmer) and kicked. When its turn comes it waits for them (they have been building meanwhile), then is made for real: the same sources, the browser's program cache's
 * builds. Its own time budget still counts from its turn. A pass never reached (left on the processor, out of time) has its kicked programs deleted at the end (releasePre).
 */
const preWanted = (w) => {
  if (warm.only && !warm.only.has(w.feature)) return false;
  if (!w.core && !warm.only && skipped.has(w.feature)) return false;
  if (!w.core && !warm.only && persistWanted() && skipFor(cardName(), w.feature, hashOf(w))) return false; // (kept as too slow here: not built at all)
  return !!w.pairs || !isGeneratorFn(w.fn);
};
// (a pass's programs, the biggest first: the browser's threads take them in the order kicked, so the longest builds start first and the warm-up waits on the slowest the least)
const bySize = (pairs) => pairs.slice().sort((a, b) => b[0].length + b[1].length - a[0].length - a[1].length);
const biggest = (pairs) => pairs.reduce((m, [vs, fs]) => Math.max(m, vs.length + fs.length), 0);
function prefetchStep(d) {
  if (warm.preWanted) {
    warm.preWanted = false;
    if (!warm.sync && parallelBuild(d.gl)) {
      warm.preQ = warmers.filter(preWanted);
      // (the passes whose programs are known without running anything (their `pairs`: the near sea's two, the slowest builds on Direct3D) are all kicked at this first step, the pass with the biggest
      // program first: on the owner's RTX 3060 Ti on Direct3D 11 they used to start tens of seconds in, at their place in the order, and the whole warm-up waited for them after the rest was done)
      const known = [];
      for (const w of warm.preQ) {
        if (!w.pairs || warm.pre.has(w) || warmers.indexOf(w) <= warm.i) continue;
        let pairs = [];
        try { pairs = w.pairs(d); } catch { pairs = []; }
        if (pairs.length) known.push([w, bySize(pairs)]);
      }
      known.sort((a, b) => biggest(b[1]) - biggest(a[1]));
      for (const [w, pairs] of known) { warm.pre.set(w, kickAll(d.gl, pairs)); diagEvent(`${w.label}: ${pairs.length} programs kicked at the start`); }
    }
  }
  // (the passes after the one in hand, the next first; as many captures a step as fit in PREFETCH_MS (at least one), so every pass is kicked within the warm-up's first frames and no frame holds
  // them all: one a step, the last were kicked some twenty frames in, and the loading screen's frames are slow while the processor draws: round 3, docs/engine/d3d-shaders.md)
  const t0 = tnow();
  while (warm.preQ.length) {
    const w = warm.preQ.shift();
    if (warm.pre.has(w) || warmers.indexOf(w) <= warm.i) continue; // (its turn has come: it kicks its own, as before)
    let pairs = [];
    try { pairs = w.pairs ? w.pairs(d) : captureSources(d, w.fn); } catch { pairs = []; }
    if (pairs.length) { warm.pre.set(w, kickAll(d.gl, pairs)); diagEvent(`${w.label}: ${pairs.length} programs kicked early`); }
    if (tnow() - t0 >= PREFETCH_MS) return;
  }
}
/** A pass's early-kicked programs taken from the map (the pass's own generator deletes them), or null. */
function takePre(w) { const k = warm.pre.get(w) || null; if (k) warm.pre.delete(w); return k; }
/** Every early-kicked program not taken deleted (the warm-up's end, a new one, a card given up). */
function releasePre(d) {
  for (const k of warm.pre.values()) { try { dropPrograms(d.gl, k); } catch { /* the card is gone */ } }
  warm.pre.clear(); warm.preQ = [];
}
/** A warmer whose programs were kicked early: wait for them, then the warmer itself (a synchronous one run once; a generator's steps); the programs deleted at its end or when it is stopped. */
function* preThen(w, d, kicked) {
  try {
    while (kicked.programs.length && !programsReady(d.gl, kicked.programs)) yield;
    if (isGeneratorFn(w.fn)) yield* w.fn(d); else w.fn(d);
  } finally { dropPrograms(d.gl, kicked); }
}
/** One step of the warm-up: the next of the warmer in hand (a generator's yield), or the next warmer. Then the watchdogs: each pass has its own time and is left on the processor past it; the whole GPU is given up only for the core frame. */
function stepWarm() {
  const d = dev;
  if (!d || d.generation !== warm.gen) { warm.state = 'idle'; return; } // (the card changed under it: gpuDecide begins again)
  if (idPending && !warm.sync && tnow() - warm.startedAt < 1000) return; // (the game's build id is still coming: a second at most)
  try { prefetchStep(d); } catch { /* the early kick is a help, never a failure: the pass kicks its own at its turn */ }
  const t0 = tnow(); // (after the early kick: its capture is not the pass in hand's time)
  if (!warm.sync && !warm.late && t0 - warm.startedAt > WARM_LIMIT_MS) { warm.late = true; diagEvent(`the warm-up's ${Math.round(WARM_LIMIT_MS / 1000)} s are used: the slow passes still to come are left on the processor`); }
  const inHand = warm.it ? warm.w : null;
  // (a generator warmer in hand has had its time, or the warm-up has: its builds are given up and the pass left on the processor, the rest goes on)
  if (inHand && !warm.sync) {
    const hook = testHooks[inHand.label] || {}, budget = hook.budgetMs || inHand.budgetMs || BUDGET_MS, spent = t0 - warm.itStart;
    if (!inHand.core && (spent > budget || (warm.late && inHand.heavy))) { leavePass(inHand, spent > budget ? 'slow' : 'budget', spent); return; }
    if (inHand.core && warm.late) return giveUp(`the GPU took more than ${Math.round(WARM_LIMIT_MS / 1000)} s to prepare`);
  }
  let w = inHand;
  try {
    if (!warm.it) {
      w = nextWarmer();
      if (!w) { releasePre(d); warm.state = 'ready'; warm.ms = tnow() - warm.startedAt; diag.warmMs = warm.ms; diagEvent(`warm-up done in ${Math.round(warm.ms)} ms${skipped.size ? `, ${skipped.size} passes left on the processor` : ''}`); setBuildLabel('');
        const fresh = gpuSkippedList().filter((x) => !x.early);
        if (fresh.length) say(`THE GPU IS ON, BUT ${skippedNote(fresh)}`); // (said once: the game's toast; the options' note keeps saying it)
        return; }
      if (w.core && !warm.sync && warm.late) return giveUp(`the GPU took more than ${Math.round(WARM_LIMIT_MS / 1000)} s to prepare`);
      warm.w = w; warm.label = w.label; warm.itStart = t0; setBuildLabel(w.label);
      const hook = testHooks[w.label] || {};
      if (hook.throws) throw new Error(`${w.label}: made to throw (a test)`);
      try { drainGl(d.gl); } catch { /* a stand-in with no errors to ask for */ } // (errors left by draws nobody asked about are not this warmer's: gl-check.js)
      const pre = takePre(w);
      const r = pre ? preThen(w, d, pre) : !warm.sync && !isGeneratorFn(w.fn) && parallelBuild(d.gl) ? kickedThen(w.fn, d) : w.fn(d);
      if (r && typeof r.next === 'function') { warm.it = r; warm.itLabel = w.label; warm.itSteps = 1; if (r.next().done) { warm.it = null; warm.i++; } }
      else warm.i++;
    } else {
      setBuildLabel(warm.itLabel);
      warm.itSteps++;
      if (warm.it.next().done) { warm.it = null; warm.i++; }
    }
  } catch (e) {
    const why = String((e && e.message) || e).split('\n')[0].slice(0, 200);
    // (a pass that throws is left on the processor; the core frame's throw, or any throw while the card is lost, is the GPU's: as before)
    if (w && !w.core && !d.lost && !d.gl.isContextLost()) {
      diagEvent(`a warm-up step threw (${w.label}): ${why}`);
      warm.it = null; warm.i++; setBuildLabel('');
      gpuSkipFeature(w.feature, 'error', tnow() - t0);
      return;
    }
    shaderGen = generation; warm.state = 'failed'; warm.ms = tnow() - warm.startedAt; warm.it = null; setBuildLabel(''); releasePre(d);
    console.warn('The GPU renderer\'s shader would not build here: the processor draws.', e);
    diagEvent(`a warm-up step threw (${warm.label}): ${why}`);
    return;
  }
  let ms = tnow() - t0;
  const hook = (w && testHooks[w.label]) || {};
  if (hook.slow) ms = hook.slow;
  diagSlice(warm.label, ms, 1); warm.steps++; if (ms > warm.longest) warm.longest = ms;
  // (one step held the page too long: a core one is the GPU's end; another is that pass's, left on the processor, whether or not it got built in the end)
  if (!warm.sync && w && ms > (hook.stepMs || STEP_LIMIT_MS)) {
    if (w.core) giveUp(`one step (${warm.label}) blocked the game for ${Math.round(ms / 1000)} s`);
    else if (warm.it) leavePass(w, 'blocked', ms); // (a generator's step: it is closed and its programs deleted)
    else gpuSkipFeature(w.feature, 'blocked', ms); // (a warmer that ran to its end: it is built, but it held the page this long, and would at every start)
  }
}
const isGeneratorFn = (f) => !!f && Object.prototype.toString.call(f) === '[object GeneratorFunction]';
/**
 * A synchronous warmer on a card that builds programs on its own threads (KHR_parallel_shader_compile), made a generator: its programs found without building them
 * (shader-capture.js: the warmer run once on a stand-in context), kicked all at once, polled a frame at a time, and once they are built the warmer run for real (its
 * builds of the same sources are the browser's program cache's: it no longer stops the page for them). Its kicked programs are deleted at the end, or when it is
 * stopped (its time out: the `finally`). Nothing is read back: COMPLETION_STATUS_KHR is the browser's own note.
 */
function* kickedThen(fn, d) {
  const gl = d.gl, kicked = kickAll(gl, captureSources(d, fn));
  try {
    while (kicked.programs.length && !programsReady(gl, kicked.programs)) yield;
    fn(d);
  } finally { dropPrograms(gl, kicked); }
}
/** The watchdog: this card is too slow to build the core frame (or one build of it froze the page for long): the processor draws, with a note, until the card is asked for again after a reload. */
function giveUp(why) {
  slowGen = generation; warm.state = 'slow'; warm.ms = tnow() - warm.startedAt; try { if (warm.it && warm.it.return) warm.it.return(); } catch { /* fine */ } warm.it = null; setBuildLabel(''); if (dev) releasePre(dev);
  say(`THE GPU RENDERER WAS TOO SLOW TO PREPARE (${why.toUpperCase()}), SO THE GAME IS ON SOFTWARE`);
  console.warn(`GPU watchdog: ${why}.`);
}

/**
 * The frame watchdog (app.js calls it with each frame's time while the GPU draws the worlds): a frame past FRAME_STALL_MS, FRAME_STALLS times in a row, means the card is not keeping up at
 * all (a driver building a shader on its first draw, a hang that is about to reset the card): the GPU is dropped for the processor, with a note.
 */
export const FRAME_STALL_MS = 1500, FRAME_STALLS = 4;
let stalls = 0;
export function gpuFrameTook(ms, onGpu) {
  if (!onGpu) { stalls = 0; return; }
  if (ms < FRAME_STALL_MS) { stalls = 0; return; }
  if (++stalls >= FRAME_STALLS && slowGen !== generation) { stalls = 0; giveUp(`${FRAME_STALLS} frames in a row took over ${FRAME_STALL_MS} ms`); }
}
/** For the tests: forget the card (a new context is made at the next request), as a fresh page would have it. */
export function resetGpuForTest() { dev = null; made = false; generation = 0; failures = 0; broken = false; shaderGen = -1; slowGen = -1; decided = null; decidedKey = []; lastSearch = null; lastUrl = null; stalls = 0; loses.length = 0; notice = ''; Object.assign(warm, { gen: -1, state: 'idle', i: 0, it: null, label: '', startedAt: 0, ms: 0, steps: 0, longest: 0, sync: false, w: null, itStart: 0, late: false, only: null, persist: true, pre: new Map(), preQ: [] }); skipped.clear(); skipGen = 0; buildId = ''; idPending = false; for (const k of Object.keys(testHooks)) delete testHooks[k]; for (const w of warmers) w.hash = ''; }
