// The graphics settings: how the picture is drawn (its scale, anti-aliasing, the effects after it), how often, and on
// what (the processor, or the graphics card for the worlds), each one a row of the pause menu's GRAPHICS screen, with
// presets (LOW, MEDIUM, HIGH, ULTRA) that set the costly ones together. Kept in the browser under one key; the render
// scale and the film's three parts keep keys of their own (src/render/ui.js, src/render/film.js), so a setting made
// before this screen existed still holds. Pure apart from that storage: the renderers read each setting where they use
// it, every frame (gfx(id)).
import { renderScale, setRenderScale, RENDER_SCALES } from './ui.js';
import { upScaleOf, UP_RATIO } from './taa.js';
import { filmPart, setFilmPart, FILM_PARTS, FILM_LOOKS, FILM_NAMES } from './film.js';

const KEY = 'space-wanderer.graphics';

/** A render scale's name on screen. */
const scaleName = (s) => (s === 4 ? '4X 720P' : s === 6 ? '6X 1080P' : `${s}X`);
/**
 * The render scale's upscale choices (temporal upscaling, docs/taa/README.md): the output scale drawn at upScaleOf(it) (half of it, to a half step) and
 * rebuilt at the output's size from the jittered frames before ('up2': 640x360 from 320x180). One for each offered scale over 1X.
 */
export const UP_VALUES = RENDER_SCALES.filter((s) => s > 1).map((s) => `up${s}`);
/** The output scale of an upscale value ('up2': 2), or 0. */
export const upOut = (v) => (typeof v === 'string' && v.startsWith('up') ? +v.slice(2) : 0);

/**
 * The settings: id, label, the values it takes and their names on screen, and a line on what it does. First the ones
 * the presets set, then the matters of taste, then the renderer. The render scale's AUTO picks the scale itself as the
 * frames take more or less time (dynamic resolution). The renderer is SOFTWARE until you pick GPU: the GPU is never
 * used by itself, and where it can't run the processor draws (src/render/gpu/choose.js).
 */
export const GFX = [
  { id: 'renderScale', label: 'RENDER SCALE', values: [...RENDER_SCALES, ...UP_VALUES, 'auto'], names: [...RENDER_SCALES.map(scaleName), ...UP_VALUES.map((v) => `${scaleName(upOut(v))} FROM ${upScaleOf(upOut(v))}X`), 'AUTO'], note: 'MORE PIXELS ACROSS THE SAME VIEW: SHARPER, SLOWER. FROM: DRAWN SMALLER, REBUILT' },
  { id: 'aa', label: 'ANTI-ALIASING', values: ['off', 'fxaa', 'ssaa', 'taa'], names: ['OFF', 'FXAA', 'SSAA 2X', 'TAA'], note: 'FXAA: EDGES SMOOTHED. SSAA: DRAWN 2X FINER, SLOW. TAA: FROM THE LAST FRAMES' },
  { id: 'bloom', label: 'BLOOM', values: [0, 1, 2], names: ['OFF', 'LOW', 'HIGH'], note: 'BRIGHT LIGHTS GLOW INTO WHAT IS AROUND THEM' },
  { id: 'fog', label: 'FOG AND HAZE', values: ['faces', 'pixels'], names: ['GROUND', 'ALL'], note: 'ALL: SHIPS AND PORTS IN A WORLD\'S AIR, AND BIG HALLS, FADE WITH DISTANCE TOO' },
  { id: 'shafts', label: 'LIGHT SHAFTS', values: [false, true], names: ['OFF', 'ON'], note: 'RAYS OF THE STAR\'S LIGHT PAST WHATEVER STANDS IN FRONT OF IT' },
  { id: 'ao', label: 'AMBIENT OCCLUSION', values: [false, true], names: ['OFF', 'ON'], note: 'ON FOOT, CORNERS AND CREASES DARKER: THE STAND-IN FOR GLOBAL ILLUMINATION' },
  { id: 'shadows', label: 'SHADOWS', values: [false, true], names: ['OFF', 'ON'], note: 'SHIPS CAST THEIR SHADOWS ON THE GROUND' },
  { id: 'detail', label: 'GROUND DETAIL', values: ['low', 'high'], names: ['LOW', 'HIGH'], note: 'HIGH: ROCKS, PLANTS AND HERDS ON THE GROUND CLOSE UP' },
  { id: 'clouds3d', label: 'CLOUDS', values: ['sheet', 'low', 'high'], names: ['FLAT SHEET', 'VOLUME LOW', 'VOLUME HIGH'], note: 'GPU: CLOUDS A DECK TO FLY THROUGH, LIT, WITH SHADOWS. THE SHEET IS CHEAPER' },
  { id: 'waterReflect', label: 'WATER REFLECTIONS', values: ['off', 'low', 'high'], names: ['OFF', 'LOW', 'HIGH'], note: 'GPU: SEA AND LAKES MIRROR SHIPS, STATIONS, SHORES. HIGH: SHARPER, FAR WATER TOO' }, // (src/flight/water-reflect.js)
  { id: 'dof', label: 'DEPTH OF FIELD', values: [false, true], names: ['OFF', 'ON'], note: 'THE CHASE CAMERA ONLY: IN FOCUS AT YOUR CRAFT, WHAT IS FAR BEHIND IT BLURRED' },
  { id: 'upscale', label: 'UPSCALING', values: ['pixel', 'sharp', 'smooth'], names: ['PIXEL', 'SHARP', 'SMOOTH'], note: 'PIXEL: HARD SQUARES. SHARP: SQUARES ALL ONE SIZE, SOFT JOINS. SMOOTH: BLENDED' },
  { id: 'sharpen', label: 'SHARPENING', values: [false, true], names: ['OFF', 'ON'], note: 'EDGES AND DETAIL CRISPER, AFTER THE ANTI-ALIASING' },
  { id: 'motionBlur', label: 'MOTION BLUR', values: [0, 1, 2], names: ['OFF', 'LOW', 'HIGH'], note: 'A TRAIL BEHIND WHAT MOVES ACROSS THE SCREEN' },
  { id: 'camLag', label: 'CAMERA LAG', values: [0, 1, 2], names: ['OFF', 'LOW', 'MEDIUM'], note: 'THE VIEW TURNS A LITTLE BEHIND THE SHIP: MOST IN CHASE, A HAIR FROM THE SEAT' },
  { id: 'speedFx', label: 'SPEED EFFECTS', values: [0, 1, 2], names: ['LOW', 'MEDIUM', 'HIGH'], note: 'THE SPEEDER: SHAKE, ROLL, EDGE BLUR, WIDER VIEW. LOW IF MOTION BOTHERS YOU' },
  { id: 'grain', label: 'FILM GRAIN', values: FILM_LOOKS, names: FILM_NAMES, note: 'A FINE GRAIN FLICKERING OVER THE PICTURE' },
  { id: 'fringes', label: 'COLOR FRINGES', values: FILM_LOOKS, names: FILM_NAMES, note: 'COLORS SPLIT A LITTLE TOWARD THE EDGES, AS THROUGH A CHEAP LENS' },
  { id: 'corners', label: 'DARK CORNERS', values: FILM_LOOKS, names: FILM_NAMES, note: 'THE CORNERS OF THE PICTURE A SHADE DARKER' },
  { id: 'tone', label: 'TONE MAPPING', values: ['off', 'filmic'], names: ['OFF', 'FILMIC'], note: 'GPU: BRIGHT LIGHTS ROLL OFF TOWARD WHITE INSTEAD OF CLIPPING' },
  { id: 'grade', label: 'COLOR GRADING', values: [0, 1, 2], names: ['OFF', 'SUBTLE', 'FULL'], note: 'GPU: COLORS BY PLACE AND MOOD: COLD IN THE ICE GIANT, AMBER IN MAVIS, WARM AT SUNSET' },
  { id: 'autoExposure', label: 'AUTO EXPOSURE', values: [false, true], names: ['OFF', 'ON'], note: 'GPU: THE EYE ADAPTS: OPENS IN THE DARK, DAZZLED BY SUNLIGHT, THEN SETTLES' },
  { id: 'bakedLight', label: 'BAKED LIGHTING', values: [false, true], names: ['OFF', 'ON'], note: 'GPU: THE ROVER\'S OCCLUSION AND BOUNCE LIGHT, BAKED IN BLENDER' },
  { id: 'planetshine', label: 'PLANETSHINE', values: [false, true], names: ['OFF', 'ON'], note: 'GPU: A WORLD LIGHTS SHIPS NEAR IT IN ITS OWN COLOR, AND ITS SHADOW HIDES THE STAR' },
  { id: 'skyLight', label: 'SKY LIGHT', values: [0, 1, 2], names: ['OFF', 'LOW', 'HIGH'], note: 'GPU: THE SKY AROUND A SHIP LIGHTS IT. HIGH: HULLS AND GLASS REFLECT IT TOO' }, // (src/flight/skylight.js)
  { id: 'palette', label: 'PALETTE', values: ['off', 'c256', 'c64', 'c16', 'gray', 'amber', 'green'], names: ['OFF', '256 COLORS', '64 COLORS', '16 COLORS', '4 GRAYS', 'AMBER', 'GREEN'], note: 'THE 3D IN FEWER COLORS: A 256 OR 64 CUBE, 16 OF ITS OWN, 4 GRAYS, AMBER, GREEN' },
  { id: 'dither', label: 'DITHER', values: [0, 2, 4], names: ['OFF', 'ORDERED 2X2', 'ORDERED 4X4'], note: 'THE SHADES BETWEEN TWO COLORS MADE OF A FIXED PATTERN OF BOTH. FINER: 4X4' },
  { id: 'fpsCap', label: 'FRAME RATE', values: [30, 60, 0], names: ['30', '60', 'DISPLAY'], note: 'AT MOST 30 OR 60 FRAMES A SECOND, OR AS MANY AS THE SCREEN SHOWS' },
  { id: 'navGrid', label: 'NAV GRID', values: [false, true], names: ['OFF', 'ON'], note: 'A WORLD\'S LATITUDE AND LONGITUDE: ON ITS GROUND FROM HIGH UP, IN THE SKY LOW DOWN' }, // (src/flight/planet-grid.js)
  { id: 'renderer', label: 'RENDERER', values: ['software', 'gpu'], names: ['SOFTWARE', 'GPU'], note: 'GPU: THE WORLDS ON THE GRAPHICS CARD, SAME PIXELS. SOFTWARE: ALL ON THE PROCESSOR' },
];
const BY_ID = Object.fromEntries(GFX.map((r) => [r.id, r]));

/** What can't be done in a browser's software renderer, for the screen's note row and the README. */
export const NOT_HERE = 'DLSS, XESS, FSR 2+, RAY TRACING, LIVE GLOBAL ILLUMINATION, VSYNC OFF OR A SET HZ';

/**
 * The presets: the costly settings, set together. They leave the matters of taste alone (the upscaling, the frame
 * rate, sharpening, motion blur, the camera's lag, the film grain, color fringes and dark corners, the palette and the dither: off to start, under any preset), and the
 * renderer (yours to pick).
 */
export const PRESETS = {
  LOW: { tone: 'filmic', grade: 2, autoExposure: true, bakedLight: true, planetshine: true, skyLight: 1, renderScale: 1, aa: 'off', bloom: 0, fog: 'faces', shafts: false, ao: false, shadows: false, detail: 'low', clouds3d: 'low', dof: false, waterReflect: 'off' },
  MEDIUM: { tone: 'filmic', grade: 2, autoExposure: true, bakedLight: true, planetshine: true, skyLight: 1, renderScale: 1.5, aa: 'off', bloom: 1, fog: 'faces', shafts: false, ao: false, shadows: true, detail: 'high', clouds3d: 'low', dof: false, waterReflect: 'low' },
  HIGH: { tone: 'filmic', grade: 2, autoExposure: true, bakedLight: true, planetshine: true, skyLight: 2, renderScale: 2, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true, waterReflect: 'high' },
  ULTRA: { tone: 'filmic', grade: 2, autoExposure: true, bakedLight: true, planetshine: true, skyLight: 2, renderScale: 2, aa: 'ssaa', bloom: 2, fog: 'pixels', shafts: true, ao: true, shadows: true, detail: 'high', clouds3d: 'high', dof: true, waterReflect: 'high' },
};
export const PRESET_NAMES = Object.keys(PRESETS);

/** A new player's settings: the picture as it always was (the render scale and the film's parts from their own keys), on the processor. */
const DEFAULTS = { aa: 'off', upscale: 'pixel', fpsCap: 0, bloom: 0, fog: 'faces', shafts: false, ao: false, shadows: true, detail: 'high', clouds3d: 'high', sharpen: false, dof: false, motionBlur: 0, camLag: 1, speedFx: 1, palette: 'off', dither: 0, tone: 'filmic', grade: 2, autoExposure: true, bakedLight: true, planetshine: true, skyLight: 2, navGrid: false, waterReflect: 'high', renderer: 'software' };
let held = { ...DEFAULTS }, auto = false, upTo = 0; // (upTo: the upscale choice's output scale, 0 for none: its render scale is kept under the render scale's own key)
try {
  const s = JSON.parse((globalThis.localStorage && globalThis.localStorage.getItem(KEY)) || 'null');
  if (s && typeof s === 'object') {
    for (const id of Object.keys(DEFAULTS)) if (BY_ID[id].values.includes(s[id])) held[id] = s[id];
    auto = s.autoScale === true;
    if (!auto && UP_VALUES.includes(`up${s.upTo}`) && renderScale() === s.upTo) upTo = s.upTo; // (only with the render scale it was made at: a scale changed since leaves no upscale)
  }
} catch { /* a private window, or a value that won't parse: the defaults */ }
function keep() {
  try { if (globalThis.localStorage) globalThis.localStorage.setItem(KEY, JSON.stringify({ ...held, autoScale: auto, ...(upTo ? { upTo } : {}) })); } catch { /* fine */ }
}

// ── the GPU guard ──
// Choosing GPU (or starting on it) arms a flag in storage; drawing GPU_OK_FRAMES frames clears it. A game that froze on
// the card (and was killed) finds the flag still there at its next start, and starts on SOFTWARE instead, saying so
// (gpuRecovered), rather than freezing again on every start.
const GUARD = 'space-wanderer.gpuGuard';
export const GPU_OK_FRAMES = 180;
let guardFrames = -1;
/** True when this start found the guard armed (the last GPU start or switch never drew its frames) and fell back to SOFTWARE. */
export let gpuRecovered = false;
try {
  const ls = globalThis.localStorage;
  if (ls && ls.getItem(GUARD)) {
    ls.removeItem(GUARD);
    if (held.renderer === 'gpu') { held.renderer = 'software'; keep(); gpuRecovered = true; }
  }
} catch { /* no storage: no guard */ }
/** Arm the guard (only while the renderer is GPU): cleared once GPU_OK_FRAMES frames have been drawn (gpuFrameOk). */
export function armGpuGuard() {
  if (held.renderer !== 'gpu') return;
  try { if (globalThis.localStorage) globalThis.localStorage.setItem(GUARD, String(Date.now())); } catch { return; }
  guardFrames = 0;
}
/** A frame was drawn: after GPU_OK_FRAMES of them the armed guard is cleared. Cheap when nothing is armed. */
export function gpuFrameOk() {
  if (guardFrames < 0) return;
  if (++guardFrames >= GPU_OK_FRAMES) {
    guardFrames = -1;
    try { if (globalThis.localStorage) globalThis.localStorage.removeItem(GUARD); } catch { /* fine */ }
  }
}
armGpuGuard(); // (a start on GPU is guarded until it has drawn its frames)

// ── the cab HUD's placement ──
/**
 * Where the Beetle's HUD is in its cab: 'screen' (a flat display round the screen's edges and corners, src/flight/roverhud.js: the default since the owner's 2026-12-28 call, docs/rover-hud/README.md),
 * 'glass' (on the windshield) or 'hologram' (flat panels floating in front of it, src/vehicles/trailglass.js holoTiles; parked, kept to come back to). Its own key, outside the rows above:
 * the GRAPHICS screen has no room for another (its layout tests pin the rows), so for now it is set by ?cabhud=screen|glass|hologram, setCabHud, or the key (docs/vehicles/beetle/holo-hud/README.md).
 */
export const CAB_HUDS = ['screen', 'glass', 'hologram'];
const CAB_KEY = 'space-wanderer.cabHud';
let cabHudNow = 'screen';
try {
  const q = (globalThis.location && globalThis.location.search) || '', m = /[?&]cabhud=(screen|glass|hologram)\b/.exec(q), v = m ? m[1] : globalThis.localStorage && globalThis.localStorage.getItem(CAB_KEY);
  if (CAB_HUDS.includes(v)) cabHudNow = v;
} catch { /* the default */ }
export const cabHud = () => cabHudNow;
export function setCabHud(v) { if (!CAB_HUDS.includes(v)) return cabHudNow; cabHudNow = v; try { if (globalThis.localStorage) globalThis.localStorage.setItem(CAB_KEY, v); } catch { /* fine */ } return v; }

/** A setting's value now (the render scale's is 'auto' while the game picks it). */
export function gfx(id) {
  if (id === 'renderScale') return auto ? 'auto' : upTo ? `up${upTo}` : renderScale();
  if (FILM_PARTS.includes(id)) return filmPart(id);
  return held[id];
}
/** Every setting's value now, as { id: value }. */
export const gfxAll = () => Object.fromEntries(GFX.map((r) => [r.id, gfx(r.id)]));
/** Set one (and keep it). A value the row doesn't take is refused: the setting stays as it was. Returns the value held. */
export function setGfx(id, v) {
  const row = BY_ID[id];
  if (!row || !row.values.includes(v)) return row ? gfx(id) : undefined;
  if (id === 'renderScale') { auto = v === 'auto'; upTo = upOut(v); if (!auto) setRenderScale(upTo || v); keep(); }
  else if (FILM_PARTS.includes(id)) setFilmPart(id, v);
  else { held[id] = v; keep(); if (id === 'renderer' && v === 'gpu') armGpuGuard(); }
  return gfx(id);
}
/** The render scale's output scale as a number (an upscale's output, the scale set), or 'auto': what the HUD's grid and the notes go by. */
export function scaleOut(v = gfx('renderScale')) { return v === 'auto' ? 'auto' : upOut(v) || v; }
/**
 * The upscale under way: { out (the output scale), ratio } or null. The setting's (its output the render scale, ratio UP_RATIO), or the page's
 * ?taau=R (R the drawn share, 0.3 to 1: with ?rscale=N the scales past 2X can be measured, never kept).
 */
export function upPlan(search = (globalThis.location && globalThis.location.search) || '') {
  const m = /[?&]taau=([\d.]+)/.exec(search || ''), r = m ? parseFloat(m[1]) : NaN;
  if (r >= 0.3 && r < 1) return { out: renderScale(), ratio: r };
  return upTo && !auto ? { out: upTo, ratio: UP_RATIO } : null;
}
/** The RENDER SCALE row's note for an upscale value: what it draws and what it costs. px: a scale's picture size as text. */
export const upNote = (v, px) => { const o = upOut(v), i = upScaleOf(o); return `${o}X FROM ${i}X: ${px(o)} REBUILT FROM ${px(i)} OVER THE LAST FRAMES`; };
/** The next or the previous value of a row (d: +1 or -1), round in a loop. */
export function stepGfx(id, d) {
  const row = BY_ID[id], i = row.values.indexOf(gfx(id));
  return setGfx(id, row.values[(Math.max(0, i) + d + row.values.length) % row.values.length]);
}
/** A value's name on screen. */
export const gfxName = (id, v = gfx(id)) => { const r = BY_ID[id], i = r.values.indexOf(v); return i >= 0 ? r.names[i] : String(v).toUpperCase(); };

/**
 * What the PALETTE and DITHER rows ask of the picture (src/render/post.js quantizePass): { palette, dither }, or null
 * for the picture as drawn. A dither with no palette is a light one: 32 levels a channel (the palette 'light').
 */
export function quantOf(s = gfxAll()) {
  if (s.palette && s.palette !== 'off') return { palette: s.palette, dither: s.dither || 0 };
  return s.dither ? { palette: 'light', dither: s.dither } : null;
}

/** Set every setting a preset has. */
export function applyPreset(name) {
  const p = PRESETS[name];
  if (!p) return presetOf();
  for (const [id, v] of Object.entries(p)) setGfx(id, v);
  return name;
}
/** The preset the settings match (s: { id: value }, the ones now by default), or 'CUSTOM' when they match none. */
export function presetOf(s = gfxAll()) {
  return PRESET_NAMES.find((n) => Object.entries(PRESETS[n]).every(([id, v]) => s[id] === v)) || 'CUSTOM';
}
/** The preset after or before the one the settings match, round in a loop (from CUSTOM: LOW forward, ULTRA back). */
export function stepPreset(d) {
  const i = PRESET_NAMES.indexOf(presetOf());
  return applyPreset(PRESET_NAMES[i < 0 ? (d > 0 ? 0 : PRESET_NAMES.length - 1) : (i + d + PRESET_NAMES.length) % PRESET_NAMES.length]);
}

// ── dynamic resolution (the render scale's AUTO) ──
/** The scales AUTO moves among (half steps, as the flight renderer reads its scale from the canvas it's given). */
export const AUTO_SCALES = [1, 1.5, 2, 2.5, 3];
/**
 * AUTO's next scale, from the frames' time (ms, averaged) against the time a frame may take (budget, ms): a step down
 * when the frames are over 90% of it, a step up when they're under 40% (a step up costs about twice the pixels), never
 * above max (the screen's own pixels to a picture pixel: more would only be averaged away).
 */
export function autoScale(cur, ms, budget, max = 3) {
  const steps = AUTO_SCALES.filter((s) => s <= Math.max(1, max));
  let i = steps.indexOf(cur);
  if (i < 0) i = Math.max(0, steps.filter((s) => s < cur).length - 1);
  if (ms > budget * 0.9 && i > 0) return steps[i - 1];
  if (ms < budget * 0.4 && i < steps.length - 1) return steps[i + 1];
  return steps[i];
}
/**
 * How the picture is being drawn right now, for the screen's notes: the scale AUTO has picked, the screen's own frame
 * rate (Hz, measured from the browser's frames), a frame's time (ms), and what draws the worlds (renderer: context.js
 * gpuDecide's { path: 'software' | 'gpu', reason, softwareGpu, gpu (the card's name) }). The app keeps it up to date.
 */
export const live = { scale: 1, hz: 0, ms: 0, renderer: { path: 'software', reason: 'setting', softwareGpu: false, gpu: '' } };
