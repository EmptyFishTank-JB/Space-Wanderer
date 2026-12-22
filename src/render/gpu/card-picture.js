// Whether a 2D canvas still holds exactly the picture the card's frame put on it, so that a later pass on the card (the film
// look) can read the card's own texture and send nothing up. The flight's frame notes it after its one drawImage; any draw
// on that canvas afterwards (the walked interior, a HUD, a fade, the processor's effects) marks it as no longer the card's,
// and the canvas is then uploaded as before. A canvas can only be changed through its context's drawing calls or by being
// resized, so those are the two things watched.

const DRAWS = ['drawImage', 'fillRect', 'strokeRect', 'clearRect', 'fill', 'stroke', 'fillText', 'strokeText', 'putImageData', 'reset'];
const watched = new WeakMap(); // canvas -> { ctx, note }

function watch(ctx) {
  const w = { ctx, note: null };
  for (const name of DRAWS) {
    const draw = ctx[name];
    if (typeof draw !== 'function') continue;
    ctx[name] = function (...a) { w.note = null; return draw.apply(this, a); };
  }
  watched.set(ctx.canvas, w);
  return w;
}

/** ctx's canvas now holds the newest pixels of the frame F (the card's), all of it. Call it after the drawImage that put them there. */
export function noteCardPicture(ctx, F, generation) {
  const c = ctx && ctx.canvas;
  if (!c || c.width !== F.w || c.height !== F.h) return;
  let w = watched.get(c);
  if (!w || w.ctx !== ctx) w = watch(ctx);
  w.note = { F, tex: F.read().color, w: F.w, h: F.h, generation };
  latest = w;
}
let latest = null;
/** The card's frame is about to be drawn on again: what was noted no longer stands. */
export function forgetCardPicture() { if (latest) latest.note = null; latest = null; }
/** { tex, w, h } where `canvas` is still the card's picture on this card's generation, else null. */
export function cardPictureOf(canvas, generation) {
  const w = watched.get(canvas), n = w && w.note;
  if (!n || n.generation !== generation || n.w !== canvas.width || n.h !== canvas.height || n.F.w !== n.w || n.F.h !== n.h || n.F.read().color !== n.tex) return null;
  return n;
}
