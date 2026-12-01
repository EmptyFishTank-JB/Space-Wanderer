// The film look over the whole game: the picture's colors split a little toward the screen's edges (a cheap lens's
// chromatic aberration), a grain moving over everything, and the corners a shade darker. A retro picture through an
// old camera, as a ship's monitors might show it. Canvas compositing only (no pixel loops), so it costs little.
// Its strength is a setting (FILM_LOOKS: off, subtle, strong), kept in the browser.

export const FILM_LOOKS = [0, 1, 2];
export const FILM_NAMES = ['OFF', 'SUBTLE', 'STRONG'];
const KEY = 'space-wanderer.filmLook';
let look = 1;
try { const v = parseInt(globalThis.localStorage && globalThis.localStorage.getItem(KEY), 10); if (FILM_LOOKS.includes(v)) look = v; } catch { /* the default */ }
export const filmLook = () => look;
/** Set the film look (0 off, 1 subtle, 2 strong), and keep it. */
export function setFilmLook(v) {
  if (!FILM_LOOKS.includes(v)) return look;
  look = v;
  try { if (globalThis.localStorage) globalThis.localStorage.setItem(KEY, String(v)); } catch { /* fine */ }
  return look;
}
/** How strong each part is at a setting: ca (the fringe at the edge, a share of the width), grain (its opacity), vignette. */
export const filmParams = (v = look) => (v <= 0 ? null : v === 1 ? { ca: 0.0028, grain: 0.07, vignette: 0.28 } : { ca: 0.0055, grain: 0.13, vignette: 0.42 });

const canvas = (w, h) => { if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
let chan = null; // { w, h, r, g, b } : the picture's three channels, each alone
let grains = null; // a few frames of grain, cycled
let vig = null; // the darkened corners, for the size of `mid` (made again when it changes)

function channels(src) {
  const w = src.width, h = src.height;
  if (!chan || chan.w !== w || chan.h !== h) chan = { w, h, r: canvas(w, h), g: canvas(w, h), b: canvas(w, h) };
  for (const [k, col] of [['r', '#ff0000'], ['g', '#00ff00'], ['b', '#0000ff']]) {
    const x = chan[k].getContext('2d');
    x.globalCompositeOperation = 'source-over'; x.imageSmoothingEnabled = false;
    x.drawImage(src, 0, 0);
    x.globalCompositeOperation = 'multiply'; x.fillStyle = col; x.fillRect(0, 0, w, h);
  }
  return chan;
}
function grainFrames() {
  if (grains) return grains;
  grains = [];
  for (let n = 0; n < 6; n++) {
    const c = canvas(192, 192), x = c.getContext('2d'), img = x.createImageData(192, 192), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    x.putImageData(img, 0, 0);
    grains.push(c);
  }
  return grains;
}

let mid = null; // the picture at half the screen's size, where the look is put together before it's scaled up

/**
 * Draw the picture (src) onto the screen's canvas (ctx, w × h) with the look: its colors split toward the edges (red
 * a hair larger than green, green a hair larger than blue), the grain, the dark corners. Put together at half the
 * screen's size and scaled up once, so it costs little; the UI is drawn over it afterward, crisp. t: seconds, for the
 * grain's flicker. Off: the picture as it is.
 */
export function drawPicture(ctx, src, w, h, t = 0, v = look) {
  const P = filmParams(v);
  ctx.imageSmoothingEnabled = false;
  if (!P) { ctx.drawImage(src, 0, 0, w, h); return; }
  const mw = Math.max(1, Math.ceil(w / 2)), mh = Math.max(1, Math.ceil(h / 2));
  if (!mid || mid.width !== mw || mid.height !== mh) { mid = canvas(mw, mh); vig = null; }
  const m = mid.getContext('2d'), C = channels(src), s = P.ca;
  m.save();
  m.imageSmoothingEnabled = false;
  m.globalCompositeOperation = 'source-over'; m.fillStyle = '#000'; m.fillRect(0, 0, mw, mh);
  // (blue as it is, green a hair larger, red twice that: each still covers the screen, so no edge goes without one)
  m.globalCompositeOperation = 'lighter';
  m.drawImage(C.b, 0, 0, mw, mh);
  m.drawImage(C.g, (-mw * s) / 2, (-mh * s) / 2, mw * (1 + s), mh * (1 + s));
  m.drawImage(C.r, -mw * s, -mh * s, mw * (1 + 2 * s), mh * (1 + 2 * s));
  // the grain: a frame of noise at a jumping offset, laid over softly
  const G = grainFrames(), g = G[Math.floor(t * 24) % G.length];
  m.globalCompositeOperation = 'overlay'; m.globalAlpha = P.grain;
  const ox = Math.floor(Math.random() * 192), oy = Math.floor(Math.random() * 192);
  m.translate(-ox, -oy); m.fillStyle = m.createPattern(g, 'repeat'); m.fillRect(0, 0, mw + 192, mh + 192);
  m.restore();
  // the corners
  if (!vig || vig.k !== P.vignette) {
    const c = canvas(mw, mh), x = c.getContext('2d'), r = Math.hypot(mw, mh) / 2;
    const gr = x.createRadialGradient(mw / 2, mh / 2, r * 0.45, mw / 2, mh / 2, r);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${P.vignette})`);
    x.fillStyle = gr; x.fillRect(0, 0, mw, mh);
    vig = { k: P.vignette, c };
  }
  m.drawImage(vig.c, 0, 0);
  ctx.drawImage(mid, 0, 0, w, h);
}
