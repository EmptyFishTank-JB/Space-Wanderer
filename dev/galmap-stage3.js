// The galaxy map's stage 3 harness (docs/galaxy-map/gpu-stage3.md): the game's own drawGalaxy through galmap-shot.js, at the 1X picture
// (320 x 180 UI units, one canvas pixel each), with every call that moves pictures between the processor and the card counted per frame.
// tools/galmap-stage3.mjs drives it (dev/galmap-stage3.html); it can be opened by hand too (window.stage3 in the console).
//
//   stage3.cases                      the views: the whole galaxy, a sector close, a plotted route, a bubble, the REALISTIC view, the disk edge-on
//   stage3.shot(name, { gpu })        one frame of a case drawn on the page's canvas (gpu: true the card's path, false the processor's)
//   stage3.measure(name, { gpu, frames, turn }) frames drawn with the camera turning `turn` radians a frame (so nothing is reused), each timed with a
//                                     wait for the canvas (a 1x1 read of a copy, the harness's own and not counted): ms the whole draw; on the card,
//                                     recMs the processor's share (drawGalaxy's recording, ms less the card's frame: geoStats.ms, which waits for the
//                                     card), cardMs the card's frame (its uploads, draws and the wait for it); and each frame's counts:
//     readPixels    WebGL readPixels (a readback)          getImageData  2D readbacks (the harness's 1x1 wait canvas not counted)
//     pictures      processor pictures sent up: texImage/texSubImage from a canvas, an image or ImageData, and 2D putImageData
//     tables        typed-array texture uploads (records: sphere tables, glyph rows; not pictures) and their bytes
//     buffers       bufferData / bufferSubData calls and bytes (instances, records)
//     composites    a WebGL canvas drawn into a 2D canvas (drawImage)      copies   a 2D canvas drawn into another
//     draws         WebGL draw calls                       ops2d   2D fills and strokes (fillRect, fill, stroke): processor drawing
import { galmapShooter } from './galmap-shot.js';
import { STAGE3_CASES } from './galmap-cases.js';
import { STAR_BUDGET_GPU } from '../src/flight/panels.js';
import { gridContext } from '../src/flight/hudfont.js';
import { bubbleUploads } from '../src/render/gpu/bubbles-gl.js';

/** The stage 3 views (budget: the card's, as the game gives it; the processor's own 3,000 is used when gpu is false): galmap-cases.js (tools/galmap-rec.mjs takes them too). */
export const CASES = STAGE3_CASES;

const N = { readPixels: 0, getImageData: 0, pictures: 0, tables: 0, tableBytes: 0, buffers: 0, bufferBytes: 0, composites: 0, copies: 0, draws: 0, ops2d: 0, links: 0, texAllocs: 0, bufAllocs: 0, fillDone: 0 };
const zero = () => { for (const k of Object.keys(N)) N[k] = 0; };
const isPicture = (v) => v && typeof v === 'object' && !ArrayBuffer.isView(v) && (typeof ImageData !== 'undefined' && v instanceof ImageData || typeof v.width === 'number');
const bytesOf = (v) => (ArrayBuffer.isView(v) ? v.byteLength : 0);
const kindOf = new WeakMap();
function wrap(proto, name, fn) {
  if (!proto || typeof proto[name] !== 'function') return;
  const f = proto[name];
  proto[name] = function (...a) { fn.call(this, a); return f.apply(this, a); };
}
for (const C of [globalThis.HTMLCanvasElement, globalThis.OffscreenCanvas]) {
  if (!C) continue;
  const g = C.prototype.getContext;
  C.prototype.getContext = function (type, ...rest) { const c = g.call(this, type, ...rest); if (c && !kindOf.has(this)) kindOf.set(this, /webgl/.test(type) ? 'gl' : '2d'); return c; };
}
const GL = globalThis.WebGL2RenderingContext && WebGL2RenderingContext.prototype;
wrap(GL, 'readPixels', () => { N.readPixels++; });
wrap(GL, 'linkProgram', () => { N.links++; }); // (a program built: a shader compile, the commonest one-off hitch on a real card)
for (const n of ['texImage2D', 'texImage3D', 'texStorage2D', 'texStorage3D']) wrap(GL, n, () => { N.texAllocs++; }); // (a texture (re)allocated, not updated in place)
wrap(GL, 'bufferData', () => { N.bufAllocs++; }); // (a buffer (re)allocated, not updated in place)
for (const n of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D']) wrap(GL, n, (a) => { const src = a[a.length - 1]; if (isPicture(src)) N.pictures++; else if (ArrayBuffer.isView(src)) { N.tables++; N.tableBytes += bytesOf(src); } });
wrap(GL, 'bufferData', (a) => { N.buffers++; N.bufferBytes += typeof a[1] === 'number' ? 0 : bytesOf(a[1]); });
wrap(GL, 'bufferSubData', (a) => { N.buffers++; N.bufferBytes += bytesOf(a[2]); });
for (const n of ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced']) wrap(GL, n, () => { N.draws++; });
for (const P of [globalThis.CanvasRenderingContext2D, globalThis.OffscreenCanvasRenderingContext2D]) {
  if (!P) continue;
  const p = P.prototype;
  wrap(p, 'getImageData', function () { if (!(this.canvas && this.canvas.width === 1 && this.canvas.height === 1)) N.getImageData++; });
  wrap(p, 'putImageData', () => { N.pictures++; });
  wrap(p, 'drawImage', function (a) { const k = kindOf.get(a[0]); if (k === 'gl') N.composites++; else if (k === '2d' && !(this.canvas && this.canvas.width === 1)) N.copies++; });
  for (const n of ['fillRect', 'fill', 'stroke', 'strokeRect']) wrap(p, n, () => { N.ops2d++; });
}

// ?scale=2 (or 1.5): the UI layer finer than the picture (the game's 2X), its context a grid context k texels a unit, the text the finer stroke font
const SCALE = Number(new URLSearchParams(location.search).get('scale')) || 1;
const canvas = document.getElementById('c');
canvas.width = Math.round(320 * SCALE); canvas.height = Math.round(180 * SCALE); canvas.style.width = `${canvas.width}px`; canvas.style.height = `${canvas.height}px`;
const shoot = galmapShooter(gridContext(canvas.getContext('2d'), SCALE));
// a second canvas for the parity check (the processor's picture beside the card's)
const canvasB = document.createElement('canvas'); canvasB.width = canvas.width; canvasB.height = canvas.height;
const shootB = galmapShooter(gridContext(canvasB.getContext('2d', { willReadFrequently: true }), SCALE));
const optsFor = (name, gpu, extra = {}) => {
  const o = { ...CASES[name], ...extra, gpu: !!gpu, finish: true, fillSync: extra.fillSync ?? true }; // (fillSync false: the fill spread over frames, the game's way: tools/galmap-stage4.mjs pans so)
  if (!o.budget) o.budget = gpu ? STAR_BUDGET_GPU : 3000;
  if (!gpu) { o.step = o.step || 3; o.cap = o.cap || 500; } // (the processor's own moving map: its 3x3 ray blocks and 500 bubbles, as in the game)
  o.fieldKey = `${name}|${o.budget}`; // (one star field for the case, the camera turning over it)
  return o;
};
window.stage3 = {
  cases: Object.keys(CASES),
  shot(name, { gpu = true, frames = 4, ...extra } = {}) { const info = shoot({ ...optsFor(name, gpu, extra), frames }); return { name, gpu, drawnStars: info.drawnStars, stars: info.stars, geoOnCard: info.geo.gpu, bubblesOnCard: info.drawn.gpu, frame: info.geo.frame || null }; },
  measure(name, { gpu = true, frames = 12, turn = 0.004, motion = 'orbit', from = 0, ...extra } = {}) {
    const o0 = optsFor(name, gpu, extra), rows = [];
    shoot({ ...o0, frames: 2 }); // (the warm-up: programs built, textures up, the star field chosen)
    // motion 'orbit': the camera turning round its target; 'pan': the target sliding across the plane, 0.4% of the camera's distance a frame (tools/galmap-stage4.mjs)
    const at = (i0) => { const i = i0 + from; return (motion === 'pan' ? { routeAt: o0.focus, focus: [o0.focus[0] + o0.dist * 0.004 * (i + 1), o0.focus[1] + o0.dist * 0.002 * (i + 1), o0.focus[2]] } : { yaw: o0.yaw + turn * (i + 1) }); }; // (from: the frames start that many in, for a run measured a frame at a time)
    for (let i = 0; i < frames; i++) {
      zero();
      const info = shoot({ ...o0, ...at(i), frames: 1 });
      rows.push({ ms: info.ms, recMs: gpu ? info.ms - info.geo.ms : info.ms, cardMs: gpu ? info.geo.ms : 0, ...N, geoOnCard: info.geo.gpu, full: !!info.geo.full, bubblesOnCard: info.drawn.gpu, drawnStars: info.drawnStars, fillBusy: !!info.drawn.fillBusy, fillRegions: info.drawn.fillRegions, step: info.drawn.step, worldMs: bubbleUploads.worldMs, builds: bubbleUploads.builds, updates: bubbleUploads.updates });
    }
    const med = (k) => { const v = rows.map((r) => r[k]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const out = { name, gpu, frames, drawnStars: rows[0].drawnStars, geoOnCard: rows.every((r) => r.geoOnCard), bubblesOnCard: rows.every((r) => r.bubblesOnCard), msMedian: med('ms'), msMean: rows.reduce((a, r) => a + r.ms, 0) / rows.length, recMs: med('recMs'), recP90: rows.map((r) => r.recMs).sort((a, b) => a - b)[Math.floor(rows.length * 0.9)], cardMs: med('cardMs'), full: rows.every((r) => r.full) };
    // the worst frame (a hitch: a one-off rebuild, an upload, a program built on first use), which frame it was, and its card share and uploads
    const wi = rows.reduce((b, r, i) => (r.ms > rows[b].ms ? i : b), 0), w = rows[wi];
    Object.assign(out, { msMax: w.ms, msMaxAt: wi, recMax: w.recMs, cardMax: w.cardMs, maxBuffers: w.buffers, maxBufferBytes: w.bufferBytes, maxTables: w.tables, maxTableBytes: w.tableBytes, msP90: rows.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(rows.length * 0.9)], perFrame: rows.map((r) => +r.ms.toFixed(2)), worst: w, frameRows: rows });
    for (const k of Object.keys(N)) out[k] = med(k);
    return out;
  },
};
/**
 * The card's whole map against the processor's for a case (bubbles off, the same star budget, so the same stars): { within8 (% of pixels within
 * 8 levels on every channel), mean (the card's mean brightness over the processor's), litXor (% of pixels lit, over 40, in one picture and not
 * the other) } over the whole UI and over its text-only parts (the side panel and the hints: they must match exactly). A check for gross
 * mistakes only: the card draws its stars and lines smoothly and the galaxy through its thickness, so the two are not meant to be equal.
 */
window.stage3.parity = (name, extra = {}) => {
  const o = { ...optsFor(name, true, { budget: 3000, ...extra }), bubbles: false, frames: 3 };
  shoot({ ...o, gpu: true, geo: true }); shootB({ ...o, gpu: false, geo: false, step: undefined, cap: undefined });
  const rd = (c) => { const k = document.createElement('canvas'); k.width = c.width; k.height = c.height; const g = k.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
  const A = rd(canvasB), B = rd(canvas), w = canvas.width, h = canvas.height;
  const stat = (x0, y0, x1, y1) => {
    let n = 0, ok = 0, sa = 0, sb = 0, xor = 0;
    for (let y = Math.round(y0 * SCALE); y < Math.round(y1 * SCALE); y++) for (let x = Math.round(x0 * SCALE); x < Math.round(x1 * SCALE); x++) {
      const i = (y * w + x) * 4; n++;
      if (Math.abs(A[i] - B[i]) <= 8 && Math.abs(A[i + 1] - B[i + 1]) <= 8 && Math.abs(A[i + 2] - B[i + 2]) <= 8) ok++;
      sa += A[i] + A[i + 1] + A[i + 2]; sb += B[i] + B[i + 1] + B[i + 2];
      if ((Math.max(A[i], A[i + 1], A[i + 2]) > 40) !== (Math.max(B[i], B[i + 1], B[i + 2]) > 40)) xor++;
    }
    return { within8: (100 * ok) / n, mean: sb / Math.max(1, sa), litXor: (100 * xor) / n };
  };
  void h;
  return { name, scale: SCALE, all: stat(0, 0, 320, 180), panel: stat(214, 14, 316, 150), hints: stat(0, 165, 320, 180), window: stat(0, 18, 212, 162) };
};
window.stage3Ready = true;
