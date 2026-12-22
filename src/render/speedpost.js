// The speeder's lens effects (src/flight/speedfx.js decides how strong each is from the speed): a radial (zoom) blur at
// the picture's edges, the film look's color fringes and dark corners turned up. The state is one small object the
// flight sets each frame (and sets back to nothing when it isn't speeding); the app's picture path reads it:
//  - the radial blur is done on the finished picture's canvas with a few scaled copies of it laid over it, so it is the
//    same on the processor's picture and on the card's (the card's frame comes down into the same canvas first);
//  - the fringes and the corners go through film.js's own parameters (filmParams), so they follow the COLOR FRINGES and
//    DARK CORNERS settings (off stays off) and run on the card's film pass as on the processor's.
// No DOM at load: the canvases are made when first asked for.

/** What the flight asks of the picture now. blur: 0..1 the radial blur's strength; caK: the film's fringes times this; vig: dark corners added to the film's (0..1); flash: a boost's white-blue wash at the edges (0..1). */
export const speedPost = { blur: 0, caK: 1, vig: 0, flash: 0 };
/** No effects: the picture as it was. */
export function clearSpeedPost() { speedPost.blur = 0; speedPost.caK = 1; speedPost.vig = 0; speedPost.flash = 0; }
/** Whether anything is asked for. */
export const speedPostOn = () => speedPost.blur > 0.01 || speedPost.caK > 1.01 || speedPost.vig > 0.005 || speedPost.flash > 0.01;

/**
 * The copies a blur of strength k (0..1) lays over the picture: [{ scale, alpha }], each a copy of the picture scaled up about its
 * middle, so what is near the edge smears outward the most and the middle stays sharp. More taps and a wider spread as k grows.
 */
export function blurTaps(k) {
  if (!(k > 0.01)) return [];
  const n = k < 0.35 ? 2 : k < 0.7 ? 3 : 4, spread = 0.012 + 0.05 * Math.min(1, k);
  const out = [];
  for (let i = 1; i <= n; i++) out.push({ scale: 1 + (spread * i) / n, alpha: Math.min(0.5, (0.18 + 0.32 * k) / (i + 0.6)) });
  return out;
}

const canvas = (w, h) => { if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
let tmp = null;
/**
 * The radial blur on a canvas (the finished picture, in place): a copy of it taken, then laid back scaled up about the middle,
 * a few times and fading. Edge-weighted by the geometry of it: a scale about the middle moves the edge by the most.
 * Returns whether it drew anything.
 */
export function radialBlur(pic, k = speedPost.blur) {
  const taps = blurTaps(k);
  if (!taps.length || !pic) return false;
  const w = pic.width, h = pic.height;
  if (!tmp || tmp.width !== w || tmp.height !== h) tmp = canvas(w, h);
  const t = tmp.getContext('2d'), x = pic.getContext('2d');
  t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'copy'; t.drawImage(pic, 0, 0); t.globalCompositeOperation = 'source-over';
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.imageSmoothingEnabled = true;
  for (const { scale, alpha } of taps) {
    x.globalAlpha = alpha;
    x.drawImage(tmp, (-w * (scale - 1)) / 2, (-h * (scale - 1)) / 2, w * scale, h * scale);
  }
  // a boost's flash: the edges washed a pale blue for a moment (the radial gradient is cheap: made once per size)
  if (speedPost.flash > 0.01 && typeof x.createRadialGradient === 'function') {
    const r = Math.hypot(w, h) / 2, gr = x.createRadialGradient(w / 2, h / 2, r * 0.45, w / 2, h / 2, r);
    gr.addColorStop(0, 'rgba(120,180,255,0)'); gr.addColorStop(1, `rgba(150,200,255,${(0.28 * speedPost.flash).toFixed(3)})`);
    x.globalAlpha = 1; x.globalCompositeOperation = 'lighter'; x.fillStyle = gr; x.fillRect(0, 0, w, h);
  }
  x.restore();
  return true;
}
