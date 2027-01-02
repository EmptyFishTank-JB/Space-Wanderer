// The walked picture's end on the graphics card, where no flight frame ends it (docs/engine/walk-perf.md). Walking with the GPU renderer on, the picture's own effects
// (bloom, FXAA, sharpening, the motion blur's trail, the palette and dither) are done by the flight's frame end (render-post.js gpuTail) whenever the view outside is
// drawn: at the helm, by a window, on the bay gallery. Where nothing outside is in view (a concourse hall, a cabin with no glass, a fight in a site's corridors, the
// ductwork) there was no card frame: the processor filled the interior's triangles, then read the picture back from its canvas for the effects (app.js picturePasses),
// and the film look sent it up to the card again. Here instead:
//   - interior(ctx, tex, ...): the interior drawn by the card itself (src/walk/interior-gl.js: its AO, fog and tints already in it) laid on black, then the effects;
//   - picture(ctx, canvas, ...): a picture the processor drew anyway (a material the card does not draw, the ductwork, a fight's shots) sent up once, then the effects;
// each on the card, in the order the processor's passes had (bloom, FXAA, sharpening, the trail, the palette), with the processor's options (the card's passes are its
// passes: render/gpu/post-gl.js), then put on the frame's canvas by one drawImage and noted as the card's picture (card-picture.js), so the film look reads the card's
// texture and sends nothing up. frameState.fxDone says what was done, so app.js leaves those passes out. Nothing is read back (the canvas it is put on is one the browser
// keeps on the card: a processor canvas is refused). Anything wrong and false: the walk does what it did.
// Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, frameState } from '../render/gpu/context.js';
import { gpuPost } from '../render/gpu/post-gl.js';
import { gpuCompose } from '../render/gpu/compose-gl.js';
import { GpuFrame } from '../render/gpu/frame.js';
import { drawDevice } from '../render/gpu/device-canvas.js';
import { noteCardPicture } from '../render/gpu/card-picture.js';
import { cpuContext } from '../render/gpu/readback-watch.js';
import { bloomOptions, SHARPEN_OPTIONS } from '../render/picture-fx.js';
import { gradeWalkEnd } from '../flight/grade-end.js';

const MAX_FAILS = 3;
/** on: the walk's card work (the address's ?walkcard=0 or tools/walk-perf.mjs --off turns it off: the processor's picture as before). last: what the last frame did (the check tool's). */
export const WALK_CARD = { why: '', on: !(typeof location !== 'undefined' && /[?&]walkcard=0\b/.test(location.search || '')), last: null, fails: 0, frames: 0 };

let frame = null, frameGen = -1;
/** The byte frame the walk's end is drawn in, made for this card's generation and w x h. */
function frameFor(X, w, h) {
  if (!frame || frameGen !== X.gen) { frame = new GpuFrame(X.gl, X.mode, 'ldr'); frameGen = X.gen; }
  frame.size(w, h);
  frame.deferred = true;
  return frame;
}

/** Whether the walk's card end is on and has not given up (app.js keeps the card's canvas for it). */
export const walkCardCan = () => WALK_CARD.on && WALK_CARD.fails < MAX_FAILS;

/**
 * Whether the card can end a walked picture on ctx this frame: the card's frame on (app.js set frameState.fx), its passes built, the canvas the picture goes on
 * one the browser keeps on the card (a processor canvas would read the card back), and no SSAA (its finer picture is averaged by the app, a case left to it).
 */
export function walkCardReady(ctx) {
  const fx = frameState.fx, no = (why) => { WALK_CARD.why = why; return false; };
  if (!WALK_CARD.on) return no('off');
  if (WALK_CARD.fails >= MAX_FAILS) return no('failed');
  if (!fx) return no('no card frame');
  if (fx.ssaa) return no('ssaa');
  if (!gpuMade() || !ctx || !ctx.canvas) return no('no card');
  if (cpuContext(ctx)) return no('a processor canvas');
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost()) return no('card lost');
  if (!gpuPost() || !gpuCompose()) return no('no passes');
  WALK_CARD.why = '';
  return true;
}

/** The write slot cleared to opaque black (its depth to nothing) and made the newest. */
function clearBlack(F) {
  const gl = F.gl, b = F.write();
  gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
  gl.disable(gl.SCISSOR_TEST);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]);
  gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  F.cur = 1 - F.cur; F.where = 'gpu'; F.hwValid = false;
  F.counts.passes++;
}

/** The effects on F as the processor's passes ran them (app.js picturePasses, motionBlur), then the picture on ctx. Returns what was done. */
function finish(ctx, X, C, F, fx) {
  const done = { bloom: false, fxaa: false, sharpen: false, quant: false, ssaa: false, motionBlur: false };
  if (fx.bloom) { X.bloom(F, bloomOptions(fx.bloom, fx.scale || 1)); done.bloom = true; }
  if (fx.fxaa) { X.fxaa(F); done.fxaa = true; }
  if (fx.sharpen) { X.sharpen(F, SHARPEN_OPTIONS); done.sharpen = true; }
  if (fx.motionBlur) { X.motionBlur(F, { k: fx.motionBlur === 1 ? 0.3 : 0.5, dt: fx.dt, frame: fx.frame }); done.motionBlur = true; } else X.motionBlurOff();
  if (X.eye && C.grade) WALK_CARD.grade = gradeWalkEnd(X, C, F, fx.quant); // (the color grade and the eye, before the palette: docs/color-grade/README.md)
  if (fx.quant && C.quant(F, fx.quant)) { frameState.quantDone = true; done.quant = true; }
  const cv = C.present(F);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'copy'; ctx.globalAlpha = 1;
  drawDevice(ctx, cv);
  ctx.restore();
  noteCardPicture(ctx, F, X.dev.generation); // (nothing drawn over it yet: the film look reads the card's own texture)
  frameState.fxDone = done;
  return done;
}

function run(kind, ctx, w, h, lay) {
  const t0 = performance.now(), X = gpuPost(), C = gpuCompose();
  try {
    const F = frameFor(X, w, h);
    F.resetCounts();
    clearBlack(F);
    lay(F, C);
    const done = finish(ctx, X, C, F, frameState.fx);
    WALK_CARD.fails = 0; WALK_CARD.frames++;
    WALK_CARD.last = { kind, w, h, passes: F.counts.passes, uploads: F.counts.uploads, done: Object.keys(done).filter((k) => done[k]).join(','), ms: +(performance.now() - t0).toFixed(3) };
    return true;
  } catch (e) {
    WALK_CARD.fails++;
    WALK_CARD.last = { kind, failed: String(e && e.message || e) };
    if (WALK_CARD.fails >= MAX_FAILS) console.warn('The walk\'s picture end on the card failed: the processor does it.', e);
    return false;
  }
}

/** The interior the card drew (interior-gl.js's texture: premultiplied, the frame's size, its AO, fog and tints in it) laid on black, the effects, onto ctx. */
export function interior(ctx, tex, w, h) {
  return run('interior', ctx, w, h, (F, C) => C.overlayTex(F, tex, 'over'));
}

/** A picture the processor drew (a canvas of w x h) sent up once and laid on black, the effects, onto ctx (that same canvas, as a rule). */
export function picture(ctx, canvas, w, h) {
  if (canvas.width !== w || canvas.height !== h) return false;
  return run('picture', ctx, w, h, (F, C) => C.overlay(F, canvas, 'over'));
}
/** For the tests: the end's passes on stand-ins (X: post-gl's, C: compose-gl's, F: a frame) in their order. */
export { finish as endWith };
