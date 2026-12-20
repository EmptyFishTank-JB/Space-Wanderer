// The graphics card, for the GPU renderer: one WebGL2 context, made the first time the GPU is asked for and never
// before (with RENDERER on SOFTWARE there is none at all), what the card can do (its probe), whether it's been lost,
// a count of the failures in a row (at three it's off until a reload), and the decision each frame (gpuDecide, the
// choice itself choose.js's). The worlds layer draws on it, and warms its shader through onWarm. Importable in Node:
// nothing runs as it loads, and with no WebGL2 there the GPU is never chosen.
import { chooseRenderer, urlRenderer, SOFTWARE_GPU } from './choose.js';
import { zModeFor } from './frame.js';
import { instrumentGl, setBuildLabel, diagEvent, diagSlice, diag } from './diagnostics.js';

/** The context's attributes: no alpha, depth or stencil of its own, nothing kept between frames. */
const ATTRS = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };

let dev = null, made = false, generation = 0, failures = 0, broken = false;
const warmers = []; // { fn, label }: what is built and tried when the GPU is first chosen on a card (onWarm)
let shaderGen = -1, slowGen = -1, decided = null, decidedKey = [], lastSearch = null, lastUrl = null;
/**
 * The warm-up of a card's generation: state 'idle' (not asked yet), 'running' (one step a frame: the processor draws meanwhile), 'ready', 'failed' (a step threw) or 'slow' (the watchdog gave up).
 * A step is one warmer, or one yield of a warmer that is a generator (a shader build polled each frame, not waited for).
 */
const warm = { gen: -1, state: 'idle', i: 0, it: null, label: '', startedAt: 0, ms: 0, steps: 0, longest: 0, sync: false };
const tnow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/** The watchdog's limits (ms): the whole warm-up, and one step that blocked the page this long (the page cannot be interrupted, but the card is not trusted after it: the next start is on SOFTWARE). */
export let WARM_LIMIT_MS = 150000, STEP_LIMIT_MS = 45000;
/** For the tests: the watchdog's limits. */
export function setWarmLimitsForTest(warmMs, stepMs) { WARM_LIMIT_MS = warmMs; STEP_LIMIT_MS = stepMs; }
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
    try { canvas = make(); gl = canvas && canvas.getContext('webgl2', ATTRS); } catch { gl = null; }
    if (!gl) continue;
    // (zMode: how the shared frame holds depth, 'float' where the card renders to float textures, else 'bytes': frame.js)
    try { instrumentGl(gl); } catch { /* (the builds timed: diagnostics.js; not worth a card) */ }
    const d = { gl, canvas, probe: probeOf(gl), lost: false, generation, zMode: zModeFor(gl, typeof location !== 'undefined' ? location.search : '') };
    // Lost (the driver reset it: on Windows a TDR after a shader ran too long, or the card was unplugged): marked so and the generation moves on, so whatever was built on it is built again by its owner
    // once it is back, through the same step-by-step warm-up (never all at once in one frame). A card lost three times in five minutes is not trusted again until a reload: a driver that resets on every
    // build would otherwise be asked to build everything again forever.
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); d.lost = true; d.generation = ++generation;
      const t = Date.now(); loses.push(t); while (loses.length && t - loses[0] > 300000) loses.shift();
      diagEvent(`the graphics context was lost (${loses.length} in 5 minutes)${warm.state === 'running' ? `, while preparing ${warm.label}` : ''}`);
      if (loses.length >= 3 && !broken) { broken = true; say('THE GRAPHICS CARD WAS LOST THREE TIMES: BACK ON THE PROCESSOR UNTIL A RELOAD'); }
    });
    // (a restored context has none of its extensions on: the float targets are asked for again, and the depth mode settled afresh)
    canvas.addEventListener('webglcontextrestored', () => { d.lost = false; d.zMode = zModeFor(gl, typeof location !== 'undefined' ? location.search : ''); d.generation = ++generation; diagEvent('the graphics context was restored'); });
    dev = d;
    try { globalThis.__swGpuContext = { gl, rendererTrue: rawRendererName(gl), warm: () => ({ ...warm, it: undefined }), choice: () => decided }; } catch { /* no global */ }
    break;
  }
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
  return !!r && r.path === 'gpu' && (!r.softwareGpu || /[?&]gpusea=1\b/.test(search || ''));
}
/**
 * Whether the near ground is drawn by the card (src/flight/gpu-ground.js): RENDERER on GPU and a real card; a software one (the processor standing in for it) keeps the ground on the
 * processor, and ?gpuground=1 asks for the card's anyway (the tests, and the pictures taken on a software card).
 */
export function gpuGroundWanted(r, search = (typeof location !== 'undefined' && location.search) || '') {
  return !!r && r.path === 'gpu' && (!r.softwareGpu || /[?&]gpuground=1\b/.test(search || ''));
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
  const m = /[?&]cloud3d=(\w+)/.exec(search || ''), q = m ? m[1] : setting || 'high';
  return q === '0' || q === 'sheet' || q === 'off' ? 0 : q === 'low' ? 22 : 40;
}
/**
 * Whether the clouds are the ten genera in three layers (src/flight/weather.js, gpu-cloud-layers-glsl.js: the weather model drives low, mid and high layers, marched at half the picture's size) or only the old
 * low deck (?cloudlayers=low: the comparison, the deck of "The clouds as a volume" exactly). Default: the layers.
 */
export function gpuCloudLayers(search = (typeof location !== 'undefined' && location.search) || '') {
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
  return !!r && r.path === 'gpu' && (!r.softwareGpu || /[?&]gpufx=1\b/.test(search || ''));
}
/** Whether a card has been made (with RENDERER on SOFTWARE, never). */
export const gpuMade = () => made && !!dev;

/** The file a warmer was registered from, for its name in the diagnostics ('gpu-sea-draw.js' -> 'sea'). */
function labelFromStack() {
  try { const m = /([\w-]+)\.js:\d+:\d+\)?\s*$/m.exec(new Error().stack.split('\n').slice(3).join('\n')); return m ? m[1].replace(/^gpu-/, '').replace(/-(draw|gl)$/, '') : ''; } catch { return ''; }
}
/**
 * fn(dev), run once a generation when the GPU is first chosen on it (a shader built and tried): a throw, and it isn't. fn may be a generator: each `yield` gives the frame back (a program's
 * build is polled with KHR_parallel_shader_compile, never waited for), and it carries on at the next. Warmers run one step a frame, in the order they were registered, while the processor draws
 * the worlds (gpuDecide says 'preparing'); the GPU is chosen when the last has finished. label: its name in the notes and the diagnostics (by default, its file's).
 */
export function onWarm(fn, label) { warmers.push({ fn, label: label || labelFromStack() || `warm${warmers.length}` }); }
/** How far the warm-up has got: { state, done, total, label, ms } (the options' note, the status line on screen, the diagnostics). */
export const gpuWarmState = () => ({ state: warm.state, done: warm.i, total: warmers.length, label: warm.label, ms: warm.state === 'running' ? Math.round(tnow() - warm.startedAt) : Math.round(warm.ms) });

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
  if (decided && decidedKey[0] === set && decidedKey[1] === url && decidedKey[2] === generation && decidedKey[3] === broken && decidedKey[4] === warm.state && decidedKey[5] === slowGen && decidedKey[6] === shaderGen) {
    if (warm.state !== 'running') return decided;
    // (preparing: the same answer, its progress kept up to date)
    decided.warming = { done: warm.i, total: warmers.length, label: warm.label };
    return decided;
  }
  const want = { setting: set, url }, key = [set, url, generation, broken, warm.state, slowGen, shaderGen];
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
  decidedKey = [set, url, generation, broken, warm.state, slowGen, shaderGen];
  return decided;
}

function beginWarm(d) {
  warm.gen = generation; warm.state = 'running'; warm.i = 0; warm.it = null; warm.label = ''; warm.startedAt = tnow(); warm.ms = 0; warm.steps = 0; warm.longest = 0;
  diagEvent(`warm-up begins: ${warmers.length} steps on ${d.probe.renderer}`);
}
/** One step of the warm-up: the next of the warmer in hand (a generator's yield), or the next warmer. Then the watchdog. */
function stepWarm() {
  const d = dev;
  if (!d || d.generation !== warm.gen) { warm.state = 'idle'; return; } // (the card changed under it: gpuDecide begins again)
  const t0 = tnow();
  if (!warm.sync && t0 - warm.startedAt > WARM_LIMIT_MS) return giveUp(`the GPU took more than ${Math.round(WARM_LIMIT_MS / 1000)} s to prepare`);
  try {
    if (!warm.it) {
      if (warm.i >= warmers.length) { warm.state = 'ready'; warm.ms = tnow() - warm.startedAt; diag.warmMs = warm.ms; diagEvent(`warm-up done in ${Math.round(warm.ms)} ms`); setBuildLabel(''); return; }
      const w = warmers[warm.i];
      warm.label = w.label; setBuildLabel(w.label);
      const r = w.fn(d);
      if (r && typeof r.next === 'function') { warm.it = r; warm.itLabel = w.label; warm.itSteps = 1; if (r.next().done) { warm.it = null; warm.i++; } }
      else warm.i++;
    } else {
      setBuildLabel(warm.itLabel);
      warm.itSteps++;
      if (warm.it.next().done) { warm.it = null; warm.i++; }
    }
  } catch (e) {
    shaderGen = generation; warm.state = 'failed'; warm.ms = tnow() - warm.startedAt; warm.it = null; setBuildLabel('');
    console.warn('The GPU renderer\'s shader would not build here: the processor draws.', e);
    diagEvent(`a warm-up step threw (${warm.label}): ${String(e && e.message || e).split('\n')[0].slice(0, 200)}`);
    return;
  }
  const ms = tnow() - t0;
  diagSlice(warm.label, ms, 1); warm.steps++; if (ms > warm.longest) warm.longest = ms;
  if (!warm.sync && ms > STEP_LIMIT_MS) giveUp(`one step (${warm.label}) blocked the game for ${Math.round(ms / 1000)} s`);
}
/** The watchdog: this card is too slow to build the shaders (or one build froze the page for long): the processor draws, with a note, until the card is asked for again after a reload. */
function giveUp(why) {
  slowGen = generation; warm.state = 'slow'; warm.ms = tnow() - warm.startedAt; warm.it = null; setBuildLabel('');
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
export function resetGpuForTest() { dev = null; made = false; generation = 0; failures = 0; broken = false; shaderGen = -1; slowGen = -1; decided = null; decidedKey = []; lastSearch = null; lastUrl = null; stalls = 0; loses.length = 0; notice = ''; Object.assign(warm, { gen: -1, state: 'idle', i: 0, it: null, label: '', startedAt: 0, ms: 0, steps: 0, longest: 0, sync: false }); }
