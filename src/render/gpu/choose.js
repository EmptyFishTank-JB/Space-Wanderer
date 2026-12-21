// Which renderer draws the worlds, as the GRAPHICS screen's RENDERER row has it: SOFTWARE (the processor, a pixel at a
// time: the game as it always was, and the default) or GPU (WebGL2: the worlds on the graphics card, the same pixels).
// The GPU only when it's asked for, the row or the page address's ?renderer= (for tests), never by itself; and only
// where it can run: with no WebGL2, a card lost, three failures in a row, a shader that won't build, floats too short
// or a card too small, the frame is drawn on the processor and the row's note says why. Pure: context.js probes the
// browser and keeps the card's health, and hands them here.

import { skippedNote } from './skips.js';

/** A GPU that is really the processor (SwiftShader, llvmpipe and the like): still allowed, faster than the JS here. */
export const SOFTWARE_GPU = /swiftshader|llvmpipe|lavapipe|softpipe|software|basic render/i;

/** The least the worlds layer needs of a card: 23 bits of float in a fragment shader, texture layers, a uniform block's bytes. */
export const NEEDS = { highpBits: 23, maxLayers: 16, maxUbo: 3104 };

/** The page address's ?renderer=gpu or ?renderer=software (for tests: it wins over the row), or null. */
export function urlRenderer(search) {
  let v = null;
  try { v = new URLSearchParams(search || '').get('renderer'); } catch { /* not an address's query */ }
  v = v && v.toLowerCase();
  return v === 'gpu' || v === 'software' ? v : null;
}

/**
 * The choice. want: { setting: the row's ('software' | 'gpu'), url: urlRenderer's (it wins), or null }. probe: what the
 * card can do (context.js: { webgl2, renderer, highpBits, maxLayers, maxUbo }), null when none was made. health:
 * { lost (the card lost and not back yet), broken (three failures in a row: off until a reload), shader (its warm-up
 * build failed) }. Returns { path: 'gpu' | 'software', reason, softwareGpu }: the reason who asked ('setting' or
 * 'url'), or why the GPU asked for can't be used ('no-webgl2', 'lost', 'errors', 'shader', 'slow' (the watchdog gave up), 'precision', 'limits'); 'preparing' (context.js: the warm-up
 * is still under way) is made there, not here.
 */
export function chooseRenderer(want, probe, health = {}) {
  const by = want.url ? 'url' : 'setting';
  if ((want.url || want.setting) !== 'gpu') return { path: 'software', reason: by, softwareGpu: false };
  const off = (reason) => ({ path: 'software', reason, softwareGpu: false });
  if (!probe || !probe.webgl2) return off('no-webgl2');
  if (health.lost) return off('lost');
  if (health.broken) return off('errors');
  if (health.shader) return off('shader');
  if (health.slow) return off('slow');
  if (!(probe.highpBits >= NEEDS.highpBits)) return off('precision');
  if (!(probe.maxLayers >= NEEDS.maxLayers) || !(probe.maxUbo >= NEEDS.maxUbo)) return off('limits');
  return { path: 'gpu', reason: by, softwareGpu: SOFTWARE_GPU.test(probe.renderer || '') };
}

const ASKED = 'GPU ASKED FOR, BUT ON THE PROCESSOR: ';
/** The RENDERER row's notes, by what was chosen and why (each two lines of the GRAPHICS screen, in the pixel font's letters). */
export const RENDERER_NOTES = {
  software: 'ALL OF IT ON THE PROCESSOR, A PIXEL AT A TIME: THE GAME AS IT ALWAYS WAS',
  url: 'ON THE PROCESSOR: THE PAGE ADDRESS ASKS FOR SOFTWARE (A TEST)',
  gpu: 'GPU NOW (WEBGL2): THE WORLDS ON THE GRAPHICS CARD, THE SAME PIXELS AS SOFTWARE',
  gpuUrl: 'GPU NOW, AS THE PAGE ADDRESS ASKS (A TEST): THE WORLDS ON THE GRAPHICS CARD',
  'no-webgl2': `${ASKED}NO WEBGL2 IN THIS BROWSER`,
  lost: `${ASKED}THE GRAPHICS CARD WAS LOST. BACK WHEN IT IS`,
  errors: `${ASKED}IT FAILED THREE TIMES. OFF UNTIL A RELOAD`,
  shader: `${ASKED}ITS SHADER WOULD NOT BUILD HERE`,
  slow: `${ASKED}TOO SLOW TO PREPARE. A RELOAD TRIES AGAIN`,
  precision: `${ASKED}THIS CARD'S FLOATS ARE TOO SHORT`,
  limits: `${ASKED}THIS CARD IS TOO SMALL FOR IT`,
};
/** The software GPUs by name, for the note (one only called 'software' goes unnamed). */
const SOFT_NAMES = [['swiftshader', 'SWIFTSHADER'], ['llvmpipe', 'LLVMPIPE'], ['lavapipe', 'LAVAPIPE'], ['softpipe', 'SOFTPIPE'], ['basic render', 'BASIC RENDER']];
/** The note for a GPU that is really the processor, named when it's one of those. */
export function softwareGpuNote(renderer) {
  const s = String(renderer || '').toLowerCase(), n = SOFT_NAMES.find(([k]) => s.includes(k));
  return `GPU NOW, ON A SOFTWARE ONE${n ? ` (${n[1]})` : ''}: SLOWER THAN A REAL CARD, FASTER THAN JS`;
}

/**
 * The RENDERER row's note: what's drawing the worlds now and why. setting: the row's value; state: the choice as the
 * app last made it (context.js gpuDecide: chooseRenderer's, with gpu, the card's name).
 */
export function rendererNote(setting, state) {
  const s = state || { path: 'software', reason: 'setting' };
  if (s.path === 'gpu') {
    // (some passes left on the processor, for being too slow to prepare on this card or not building: the rest is on the card; skips.js)
    if (s.skipped && s.skipped.length) return `GPU · ${skippedNote(s.skipped)}`;
    // (the address overriding the row says so first, whatever the card: it's how a test on a software card asks)
    if (s.reason === 'url' && setting !== 'gpu') return RENDERER_NOTES.gpuUrl;
    return s.softwareGpu ? softwareGpuNote(s.gpu) : RENDERER_NOTES.gpu;
  }
  if (s.reason === 'setting') return RENDERER_NOTES.software;
  // (the card's shaders are being built, a step a frame, while the processor draws: how far it is)
  if (s.reason === 'preparing') { const w = s.warming || { done: 0, total: 0 }; return `PREPARING THE GPU SHADERS, ${w.done} OF ${w.total}${w.label ? ' (' + String(w.label).toUpperCase().slice(0, 12) + ')' : ''}: THE PROCESSOR DRAWS MEANWHILE`; }
  return RENDERER_NOTES[s.reason] || RENDERER_NOTES.software;
}
