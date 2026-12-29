// The readback watch: every way the game's own frame can bring something back from the card, or wait for it, counted where it happens, so the frame's
// own counts (stats.gpuFrame: readbacks, readPixels; what the shot and cost tools print) see it whoever made it, not only the frame's own trips (frame.js toCpu).
// The owner's rule is zero readbacks on the card path (docs/DECISIONS.md); the readback hunt (tools/readback-hunt.mjs) found what the frame's counts missed.
//
// What is counted, only inside the game's frame (app.js frame(): frameBegin/frameEnd; a tool's own reads between frames are not the game's):
//   readPixels   a readPixels on a card's context (the flight's, the map's) not made inside quiet() (frame.js counts its own toCpu and its captures itself)
//   bufferReads  getBufferSubData on such a context
//   waits        clientWaitSync, getSyncParameter, finish: the page waiting for the card
//   glErrors     getError (a wait for the GPU process too; gl-check.js keeps a pass to its first draws: counted, not a readback)
//   cardToCpu    the card's picture copied into a canvas kept in memory (willReadFrequently): the browser reads it back to do it (noteReadback)
//   cardReads    getImageData of a canvas the browser may keep on the card (noteReadback)
// with the place in the game's source of each of the first ones (sites), so a frame that reads back says what to fix. Importable in Node; on load it only puts quiet() on a global.

const ZERO = () => ({ readPixels: 0, bufferReads: 0, waits: 0, glErrors: 0, cardToCpu: 0, cardReads: 0 });
/** The counts since the last takeStrays(), and their sites ('readPixels src/...:123' -> n; at most SITES_MAX of them). */
export const readbackWatch = { ...ZERO(), sites: new Map(), inFrame: false, quiet: 0, total: ZERO() };
const SITES_MAX = 24;

const site = () => {
  const s = (new Error().stack || '').split('\n');
  for (const l of s) { if (l.includes('readback-watch')) continue; const m = l.match(/\/(src\/[^?#)\s]+?)(?:\?[^:]*)?:(\d+):\d+/); if (m) return `${m[1]}:${m[2]}`; }
  return '?';
};
/** One of the things counted (kind: a key of the counts), where it happened; nothing outside the frame or inside quiet(). */
export function noteReadback(kind, where = null) {
  const W = readbackWatch;
  if (!W.inFrame || W.quiet > 0) return;
  W[kind]++; W.total[kind]++;
  if (kind === 'glErrors') return; // (asked for by gl-check.js on purpose: counted, no site kept)
  const k = `${kind} ${where || site()}`;
  if (W.sites.has(k) || W.sites.size < SITES_MAX) W.sites.set(k, (W.sites.get(k) || 0) + 1);
}
/** fn run with its readbacks left uncounted: the frame's own trips that it counts itself (frame.js toCpu, capture), a tool's own measuring read. */
export function quiet(fn) { readbackWatch.quiet++; try { return fn(); } finally { readbackWatch.quiet--; } }
/** The game's frame starts (app.js): what happens until frameEnd is the game's. */
export function frameBegin() { readbackWatch.inFrame = true; }
export function frameEnd() { readbackWatch.inFrame = false; }
/** The counts since the last call, with their sites ([site, n], most first), and the counting started again. */
export function takeStrays() {
  const W = readbackWatch, out = { ...ZERO(), sites: [] };
  for (const k of Object.keys(ZERO())) { out[k] = W[k]; W[k] = 0; }
  out.sites = [...W.sites].sort((a, b) => b[1] - a[1]);
  W.sites.clear();
  return out;
}
/** The readbacks among them (each a trip back from the card, as frame.js counts its own). */
export const strayReadbacks = (s) => (s ? s.readPixels + s.bufferReads + s.cardToCpu + s.cardReads : 0);

/** Watch a card's context (an own property on it, nothing on the prototype; a stand-in context may have only some of the calls). Returns gl. */
export function watchGl(gl) {
  if (!gl || gl.__swReadbackWatch) return gl;
  gl.__swReadbackWatch = true;
  const wrap = (name, kind) => { if (typeof gl[name] !== 'function') return; const o = gl[name].bind(gl); gl[name] = (...a) => { noteReadback(kind); return o(...a); }; };
  wrap('readPixels', 'readPixels');
  wrap('getBufferSubData', 'bufferReads');
  wrap('clientWaitSync', 'waits');
  wrap('getSyncParameter', 'waits');
  wrap('finish', 'waits');
  wrap('getError', 'glErrors');
  return gl;
}

/** Whether a 2D context is kept in memory (made willReadFrequently): reading it is the processor reading its own memory; copying the card's picture into it is a readback. */
export function cpuContext(ctx) {
  try { const a = ctx && typeof ctx.getContextAttributes === 'function' ? ctx.getContextAttributes() : null; return !!(a && a.willReadFrequently); } catch { return false; }
}

// (a tool's own measuring reads, made from the page: window.__swReadbackQuiet(() => gl.readPixels(...)) is not the game's)
try { if (typeof globalThis !== 'undefined') globalThis.__swReadbackQuiet = quiet; } catch { /* no global */ }
