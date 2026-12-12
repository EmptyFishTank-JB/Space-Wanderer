// The galaxy map's own WebGL2 canvases (stage 1 of the map's GPU port: the faction bubbles; stage 2's grid, stars, stems,
// footings, lines and arrows on a second one, below). The map is a 2D canvas, so what the card draws is made on a canvas of its own, the map's
// picture size, and put into the map's context with drawImage where the processor's picture would go: nothing about the
// map's drawing changes, the stars, names, emblems and panels are laid over it as before. It is its own context rather
// than context.js's (that one has no alpha: the worlds are opaque), with alpha, premultiplied, and its drawing buffer
// kept (an idle map redraws nothing and just draws it again). Made the first time it is asked for (never with RENDERER
// on SOFTWARE), lost and restored like the worlds' card (a generation that moves on, whatever was built on it built again
// by its owner). Importable in Node: nothing runs as it loads, and with no WebGL2 there it is simply null.

const ATTRS = { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' };

// Two cards: the bubbles' (stage 1: its picture is kept on its canvas between frames, an idle map costs one drawImage) and the
// geometry's (stage 2: the grid, stems, stars, lines and arrows, drawn in several short passes through a frame, each put into
// the map's context before the 2D drawing that comes next). Separate canvases, so a geometry pass never wipes the bubbles'
// kept picture; both made the same way, lost and restored the same way, each with its own generation.
let map = null, made = false, generation = 0;
let geo = null, geoMade = false, geoGeneration = 0;

/** The map's card, { gl, canvas, lost, generation }, made once; null where there's no WebGL2. */
export function mapGl() {
  if (made) return map;
  made = true;
  map = makeCard(() => generation, (g) => { generation = g; });
  return map;
}
/** The geometry's card (stage 2), made the same way and once; null where there's no WebGL2. */
export function geoGl() {
  if (geoMade) return geo;
  geoMade = true;
  geo = makeCard(() => geoGeneration, (g) => { geoGeneration = g; });
  return geo;
}
function makeCard(getGen, setGen) {
  let card = null;
  const makers = [() => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : null), () => (typeof document !== 'undefined' ? document.createElement('canvas') : null)];
  for (const make of makers) {
    let canvas = null, gl = null;
    try { canvas = make(); gl = canvas && canvas.getContext('webgl2', ATTRS); } catch { gl = null; }
    if (!gl || typeof gl.createShader !== 'function' || typeof canvas.addEventListener !== 'function') continue; // (a stand-in canvas that is no WebGL2 is none)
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

/** The geometry's card sized to w x h; null when lost or absent. */
export function geoGlSized(w, h) {
  const m = geoGl();
  if (!m || m.lost || m.gl.isContextLost()) return null;
  if (m.canvas.width !== w || m.canvas.height !== h) { m.canvas.width = w; m.canvas.height = h; }
  return m;
}
/** The geometry's card's generation, -1 while it is lost, 0 where there is none. */
export const geoGlGeneration = () => (geo ? (geo.lost || geo.gl.isContextLost() ? -1 : geo.generation) : 0);
/** Whether the geometry's card has been made (with RENDERER on SOFTWARE, never). */
export const geoGlMade = () => geoMade && !!geo;
