// The galaxy map's own WebGL2 canvas (stage 1 of the map's GPU port: the faction bubbles; stage 2: the grid, stars, stems,
// footings, lines and arrows). The map is a 2D canvas, so what the card draws is made on a canvas of its own, the map's
// picture size, and put into the map's context with drawImage where the processor's picture would go: nothing about the
// map's drawing changes, the stars, names, emblems and panels are laid over it as before. It is its own context rather
// than context.js's (that one has no alpha: the worlds are opaque), with alpha, premultiplied, and its drawing buffer
// kept (an idle map redraws nothing and just draws it again). Made the first time it is asked for (never with RENDERER
// on SOFTWARE), lost and restored like the worlds' card (a generation that moves on, whatever was built on it built again
// by its owner). Importable in Node: nothing runs as it loads, and with no WebGL2 there it is simply null.

import { watchGl } from './readback-watch.js';
import { cacheGl } from './state-cache.js';

const ATTRS = { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' };

// One card for the whole map (WebGL2 canvas): the bubbles (drawn to a texture of its own, kept between frames: an idle map
// redraws nothing) and the geometry (the grid, stems, stars, lines and arrows) are laid on it in the picture's layer
// order in one frame, which the map's context takes with one drawImage. (It used to be two canvases and eight or more
// drawImage calls a frame, each of them a flush and a copy of the whole canvas, a readback where the 2D canvas is on the
// processor.) geoGl and the geometry's functions below are the same card, kept under their names for their callers.
let map = null, made = false, generation = 0;

/** The map's card, { gl, canvas, lost, generation }, made once; null where there's no WebGL2. */
export function mapGl() {
  if (made) return map;
  made = true;
  map = makeCard(() => generation, (g) => { generation = g; });
  return map;
}
/** The geometry's card: the map's own (one canvas for both). */
export const geoGl = mapGl;
function makeCard(getGen, setGen) {
  let card = null;
  const makers = [() => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : null), () => (typeof document !== 'undefined' ? document.createElement('canvas') : null)];
  for (const make of makers) {
    let canvas = null, gl = null;
    try { canvas = make(); gl = canvas && canvas.getContext('webgl2', ATTRS); } catch { gl = null; }
    if (!gl || typeof gl.createShader !== 'function' || typeof canvas.addEventListener !== 'function') continue; // (a stand-in canvas that is no WebGL2 is none)
    watchGl(gl); // (its readbacks and waits counted: readback-watch.js)
    cacheGl(gl); // (calls that change nothing left out: state-cache.js)
    const m = { gl, canvas, lost: false, generation: getGen() };
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); m.lost = true; setGen(getGen() + 1); m.generation = getGen(); });
    canvas.addEventListener('webglcontextrestored', () => { m.lost = false; setGen(getGen() + 1); m.generation = getGen(); });
    card = m;
    break;
  }
  return card;
}
/** Whether the map's card has been made (with RENDERER on SOFTWARE, never). */
export const mapGlMade = () => made && !!map;
/** The card sized to w x h (its drawing buffer: the map's picture size, so the pixel look holds); null when lost or absent. */
export function mapGlSized(w, h) {
  const m = mapGl();
  if (!m || m.lost || m.gl.isContextLost()) return null;
  if (m.canvas.width !== w || m.canvas.height !== h) { m.canvas.width = w; m.canvas.height = h; }
  return m;
}
/** The map's card's generation, -1 while it is lost, 0 where there is none (a cached picture on it is stale once this changes). */
export const mapGlGeneration = () => (map ? (map.lost || map.gl.isContextLost() ? -1 : map.generation) : 0); // (isContextLost: true the moment it goes, before the event)

/** The geometry's card sized to w x h: the map's. */
export const geoGlSized = mapGlSized;
/** The geometry's card's generation: the map's. */
export const geoGlGeneration = mapGlGeneration;
/** Whether the geometry's card has been made: the map's. */
export const geoGlMade = mapGlMade;
