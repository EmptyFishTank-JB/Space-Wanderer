// The film look over the whole game: the picture's colors split a little toward the screen's edges (a cheap lens's
// chromatic aberration), a grain moving over everything, and the corners a shade darker. A retro picture through an
// old camera, as a ship's monitors might show it. Canvas compositing only (no pixel loops), so it costs little.
// Each of the three is its own setting (FILM_PARTS: grain, fringes, corners), off, subtle or strong (FILM_LOOKS), kept
// in the browser. They were one setting, FILM LOOK: a player who had set it starts with all three as they had it.

import { speedPost } from './speedpost.js';

export const FILM_LOOKS = [0, 1, 2];
export const FILM_NAMES = ['OFF', 'SUBTLE', 'STRONG'];
export const FILM_PARTS = ['grain', 'fringes', 'corners'];
const KEYS = { grain: 'space-wanderer.filmGrain', fringes: 'space-wanderer.colorFringes', corners: 'space-wanderer.darkCorners' };
const OLD_KEY = 'space-wanderer.filmLook'; // (the one setting they were: read where a part has none of its own yet)
const kept = (key) => {
  try { const v = parseInt(globalThis.localStorage && globalThis.localStorage.getItem(key), 10); return FILM_LOOKS.includes(v) ? v : null; } catch { return null; }
};
const now = Object.fromEntries(FILM_PARTS.map((p) => [p, kept(KEYS[p]) ?? kept(OLD_KEY) ?? 1]));
/** One part's setting (0 off, 1 subtle, 2 strong). */
export const filmPart = (part) => now[part];
/** All three, as { grain, fringes, corners }. */
export const filmSettings = () => ({ ...now });
/** Set one part, and keep it. A part or a level there isn't is refused. Returns the level held. */
export function setFilmPart(part, v) {
  if (!FILM_PARTS.includes(part) || !FILM_LOOKS.includes(v)) return now[part];
  now[part] = v;
  try { if (globalThis.localStorage) globalThis.localStorage.setItem(KEYS[part], String(v)); } catch { /* fine */ }
  return v;
}
/** The film look as one level (the strongest of the three: 0 only with all of them off), for code that asks of them together. */
export const filmLook = () => Math.max(...FILM_PARTS.map((p) => now[p]));
/** Set all three together. */
export function setFilmLook(v) {
  if (FILM_LOOKS.includes(v)) for (const p of FILM_PARTS) setFilmPart(p, v);
  return filmLook();
}
/** A level for all three, or { grain, fringes, corners }, as the latter. */
const parts = (v) => (typeof v === 'number' ? { grain: v, fringes: v, corners: v } : v);
const LEVELS = [{ ca: 0, grain: 0, vignette: 0 }, { ca: 0.0028, grain: 0.07, vignette: 0.28 }, { ca: 0.0055, grain: 0.13, vignette: 0.42 }];
/**
 * How strong each part is at the settings (v: { grain, fringes, corners }, or one level for all three): ca (the fringe at
 * the edge, a share of the width), grain (its opacity), vignette; 0 for a part that's off. Null with all three off.
 */
export const filmParams = (v = now) => {
  const { grain, fringes, corners } = parts(v);
  if (!(grain > 0 || fringes > 0 || corners > 0)) return null;
  const b = { ca: LEVELS[Math.max(0, fringes)].ca, grain: LEVELS[Math.max(0, grain)].grain, vignette: LEVELS[Math.max(0, corners)].vignette };
  if (speedPost.caK === 1 && !speedPost.vig) return b;
  // (the speeder: the fringes wider and the corners darker, the corners in steps so the shade's gradient isn't made again
  // every frame. What's off stays off: the speeder turns up what's there, it doesn't bring anything back)
  return { ca: b.ca * speedPost.caK, grain: b.grain, vignette: b.vignette > 0 ? Math.round(Math.min(0.85, b.vignette + speedPost.vig) * 25) / 25 : 0 };
};
/** The parameters for a picture, under the main menu (fx: MENU_FX) or not: the menu has all three at least subtle, and its own corners when darker. */
function paramsFor(v, fx) {
  if (!fx) return filmParams(v);
  const s = parts(v), P = filmParams({ grain: Math.max(1, s.grain), fringes: Math.max(1, s.fringes), corners: Math.max(1, s.corners) });
  return { ...P, vignette: Math.max(P.vignette, fx.vignette) };
}
/**
 * The main menu's look, over the film's (src/flight/menuscene.js): scan lines, one dark line a picture row (rows: the
 * picture's rows; scan: how dark), a slight flicker (its depth, a share of the light: a film frame at a time, and a
 * faint bar rolling down now and then), and the corners darker (vignette, in place of the film's own when stronger).
 */
export const MENU_FX = { rows: 180, scan: 0.3, flicker: 0.05, vignette: 0.58 };
/** The flicker's dimming at t (s): a share of the light, changing with each film frame (24 a second), 0 to about k. */
export function flickerAt(t, k) {
  const f = Math.floor(t * 24), n = (x) => { const v = Math.sin(x * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v); };
  // (mostly a little, now and then a deeper dip for a frame)
  const dip = n(f * 7 + 3) > 0.94 ? 1 : 0.35 * n(f);
  return k * dip;
}
/** The rolling bar's place (0 at the top to 1 at the bottom, by its middle) at t: one down the picture every 9 s. */
export const barAt = (t) => ((t / 9) % 1) * 1.4 - 0.2;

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

let mid = null; // the picture at half the screen's size (or its own, if bigger), where the look is put together before it's scaled up
let pre = null; // the picture scaled up a whole number of times, for the SHARP filter

/**
 * SHARP's first step: the picture scaled up by the largest whole number that fits w × h, every pixel kept square (the
 * rest of the way is smooth, so no column of pixels comes out wider than the next). The picture itself if that's 1.
 */
function wholeScaled(src, w, h) {
  const n = Math.max(1, Math.floor(Math.min(w / src.width, h / src.height)));
  if (n === 1) return src;
  const pw = src.width * n, ph = src.height * n;
  if (!pre || pre.width !== pw || pre.height !== ph) pre = canvas(pw, ph);
  const x = pre.getContext('2d');
  x.imageSmoothingEnabled = false;
  x.drawImage(src, 0, 0, pw, ph);
  return pre;
}

/**
 * Draw the picture (src) onto the screen's canvas (ctx, w × h) with the look: its colors split toward the edges (red
 * a hair larger than green, green a hair larger than blue), the grain, the dark corners. Put together at half the
 * screen's size (or the picture's own size, when that's bigger: a high render scale isn't thrown away) and scaled up
 * once, so it costs little; the UI is drawn over it afterward, crisp. t: seconds, for the grain's flicker. All three
 * off: the picture as it is; a part that's off costs nothing. v: the settings (or one level for all three). filter: how it's scaled up (the graphics settings' UPSCALING): 'pixel' hard-edged squares, 'sharp' squares all the same
 * size with soft joins, 'smooth' blended.
 */
export function drawPicture(ctx, src, w, h, t = 0, v = now, filter = 'pixel', fx = null) {
  // (fx: the main menu's look, MENU_FX, the film's own under it even where the settings have it off)
  const P = paramsFor(v, fx), smooth = filter !== 'pixel';
  if (!P) {
    if (filter === 'sharp') src = wholeScaled(src, w, h);
    ctx.imageSmoothingEnabled = smooth;
    ctx.drawImage(src, 0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    return;
  }
  const big = src.width > w / 2;
  const mw = big ? Math.min(w, src.width) : Math.max(1, Math.ceil(w / 2)), mh = big ? Math.min(h, src.height) : Math.max(1, Math.ceil(h / 2));
  if (!mid || mid.width !== mw || mid.height !== mh) { mid = canvas(mw, mh); vig = null; }
  // (SHARP: whole steps up to the look's own size, the rest smooth; its last doubling to the screen is whole too)
  if (filter === 'sharp') src = wholeScaled(src, mw, mh);
  const m = mid.getContext('2d'), s = P.ca;
  m.save();
  m.imageSmoothingEnabled = smooth;
  m.globalCompositeOperation = 'source-over'; m.fillStyle = '#000'; m.fillRect(0, 0, mw, mh);
  if (s > 0) {
    // (blue as it is, green a hair larger, red twice that: each still covers the screen, so no edge goes without one)
    const C = channels(src);
    m.globalCompositeOperation = 'lighter';
    m.drawImage(C.b, 0, 0, mw, mh);
    m.drawImage(C.g, (-mw * s) / 2, (-mh * s) / 2, mw * (1 + s), mh * (1 + s));
    m.drawImage(C.r, -mw * s, -mh * s, mw * (1 + 2 * s), mh * (1 + 2 * s));
  } else m.drawImage(src, 0, 0, mw, mh); // (no fringes: the channels needn't be taken apart)
  if (P.grain > 0) {
    // the grain: a frame of noise at a jumping offset, laid over softly
    const G = grainFrames(), g = G[Math.floor(t * 24) % G.length];
    m.globalCompositeOperation = 'overlay'; m.globalAlpha = P.grain;
    const ox = Math.floor(Math.random() * 192), oy = Math.floor(Math.random() * 192);
    m.translate(-ox, -oy); m.fillStyle = m.createPattern(g, 'repeat'); m.fillRect(0, 0, mw + 192, mh + 192);
  }
  m.restore();
  // the corners
  if (P.vignette > 0) drawCorners(m, mw, mh, P.vignette);
  ctx.imageSmoothingEnabled = filter === 'smooth' || (filter === 'sharp' && w !== mw && w !== mw * 2);
  ctx.drawImage(mid, 0, 0, w, h);
  ctx.imageSmoothingEnabled = false;
  if (fx) menuLook(ctx, w, h, t, fx);
}
function drawCorners(m, mw, mh, k) {
  if (!vig || vig.k !== k) {
    const c = canvas(mw, mh), x = c.getContext('2d'), r = Math.hypot(mw, mh) / 2;
    const gr = x.createRadialGradient(mw / 2, mh / 2, r * 0.45, mw / 2, mh / 2, r);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${k})`);
    x.fillStyle = gr; x.fillRect(0, 0, mw, mh);
    vig = { k, c };
  }
  m.drawImage(vig.c, 0, 0);
}

/**
 * How drawPicture goes about a picture of sw x sh onto a w x h screen at the settings v and upscaling filter, for the card's version of it
 * (src/render/gpu/post-gl.js filmLook): null where all three are off (the picture is drawn as it is), else { P (ca, grain, vignette),
 * mw, mh (the look's own size), n (the SHARP filter's whole-number step), smoothOut (whether the last scaling to the screen is smooth) }.
 */
export function filmPlan(sw, sh, w, h, v = now, filter = 'pixel', fx = null) {
  const P = paramsFor(v, fx);
  if (!P) return null;
  const big = sw > w / 2, mw = big ? Math.min(w, sw) : Math.max(1, Math.ceil(w / 2)), mh = big ? Math.min(h, sh) : Math.max(1, Math.ceil(h / 2));
  const n = filter === 'sharp' ? Math.max(1, Math.floor(Math.min(mw / sw, mh / sh))) : 1;
  return { P, mw, mh, n, filter, smoothOut: filter === 'smooth' || (filter === 'sharp' && w !== mw && w !== mw * 2) };
}

let scan = null; // the scan lines: a column two pixels a picture row (one clear, one dark), stretched over the screen
/** The menu's own over the finished picture, at the screen's pixels: scan lines, the flicker, the rolling bar. */
export function menuLook(ctx, w, h, t, fx) {
  const rows = fx.rows || 180;
  if (!scan || scan.height !== rows * 2) {
    scan = canvas(1, rows * 2);
    const x = scan.getContext('2d');
    x.clearRect(0, 0, 1, rows * 2); x.fillStyle = '#000';
    for (let i = 0; i < rows; i++) x.fillRect(0, i * 2 + 1, 1, 1);
  }
  ctx.save();
  // (stretched smoothly: each picture row its own soft dark line at any size of screen)
  ctx.imageSmoothingEnabled = true; ctx.globalAlpha = fx.scan;
  ctx.drawImage(scan, 0, 0, w, h);
  ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = false;
  const f = flickerAt(t, fx.flicker);
  if (f > 0.002) { ctx.fillStyle = `rgba(0,0,0,${f.toFixed(3)})`; ctx.fillRect(0, 0, w, h); }
  // a faint bar of light rolling down, as an old monitor's hum
  const y = barAt(t) * h, bh = h * 0.12;
  if (typeof ctx.createLinearGradient === 'function') {
    const g = ctx.createLinearGradient(0, y - bh, 0, y + bh);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.025)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(0, y - bh, w, bh * 2);
  }
  ctx.restore();
}
