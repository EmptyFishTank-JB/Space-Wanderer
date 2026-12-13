// The territory haze's harness (dev/galmap-haze.html, tools/galmap-haze.mjs): the last map shot's inputs (src/flight/territory.js hazeLast) drawn by the
// processor and by the card, compared, and timed. Both draw into a canvas of their own, over black, at the picture's size times `scale` (the camera's
// numbers scaled with it: the same view at any size is how resolution independence is looked at).
import { drawHaze, hazeLast } from '../src/flight/territory.js';
import { renderHaze, buildHaze, rasterHaze, hazeBlobs, hazeDims } from '../src/render/haze.js';
import { renderHazeGpu } from '../src/render/gpu/haze-gl.js';
import { renderBubbles, buildScene, BUBBLE_MAX } from '../src/render/bubbles3d.js';
import { renderBubblesGpu } from '../src/render/gpu/bubbles-gl.js';
import { mapGl } from '../src/render/gpu/mapgl.js';
import { FACTION_COLORS } from '../src/render/emblems.js';

const scaled = (L, k) => ({ W: Math.round(L.W * k), H: Math.round(L.H * k), cam: { ...L.cam, cx: L.cam.cx * k, cy: L.cam.cy * k, foc: L.cam.foc * k }, view: { x0: L.view.x0 * k, y0: L.view.y0 * k, x1: L.view.x1 * k, y1: L.view.y1 * k } });
const black = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, w, h); return [c, x]; };
const pathOf = (r, o) => (o.gpu ? 'gpu' : 'cpu');

/** The last shot's haze drawn by one path into a canvas (over black): { canvas, stats }. */
export function hazeDrawn(gpu, k = 1, L = { ...hazeLast }) {
  const S = scaled(L, k), [c, x] = black(S.W, S.H), st = { fillSync: true };
  drawHaze(x, L.bubbles, S.cam, S.W, S.H, L.t, S.view, { gpu }, { frame: null, renderer: null, pathOf, stats: st }); // (draws overwrite hazeLast: the caller's copy L is what they read)
  Object.assign(hazeLast, L);
  return { canvas: c, ms: st.ms, n: st.n, gpu: st.gpu, ctx: x };
}
function compare(a, b, S) {
  const A = a.ctx.getImageData(0, 0, S.W, S.H).data, B = b.ctx.getImageData(0, 0, S.W, S.H).data, v = S.view;
  let n = 0, eq = 0, o2 = 0, o8 = 0, max = 0, cov = 0, c8 = 0, covOnly = 0;
  for (let y = Math.ceil(v.y0); y < Math.floor(v.y1); y++) for (let x = Math.ceil(v.x0); x < Math.floor(v.x1); x++) {
    const i = (y * S.W + x) * 4, d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
    n++; if (d === 0) eq++; if (d <= 2) o2++; if (d <= 8) o8++; if (d > max) max = d;
    if (A[i] + A[i + 1] + A[i + 2] > 3 || B[i] + B[i + 1] + B[i + 2] > 3) { cov++; if (d <= 8) c8++; }
  }
  const pct = (q, t = n) => (t ? (100 * q) / t : 100);
  return { same: pct(eq), within2: pct(o2), within8: pct(o8), max, coveredPct: pct(cov), coveredWithin8: pct(c8, cov), pixels: n };
}
/** The last shot's haze by the processor and by the card at scale k, compared. */
export function hazeBoth(k = 1) {
  const L = { ...hazeLast }, S = scaled(L, k), a = hazeDrawn(false, k, L), g = hazeDrawn(true, k, L);
  return { cpu: { n: a.n, gpu: a.gpu }, gpu: { n: g.n, gpu: g.gpu }, cmp: compare(a, g, S), W: S.W, H: S.H, dims: hazeDims(S.W, S.H) };
}
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
/**
 * Timing (ms, median of reps) of the last shot's haze: the processor's whole picture (binning, the rasterizer, the resolve), its rasterizer alone, and the
 * card's (binning, upload, the three passes, waited for by a 1-pixel readback). Different cameras each time (the yaw nudged), so nothing is reused.
 * k: the picture's size as a multiple of the map's 320 x 180 (the view scaled with it).
 */
export function hazeTime(reps = 15, k = 1) {
  const L0 = { ...hazeLast }, L = { ...L0, ...scaled(L0, k) }, cols = L.bubbles.facs.map((c) => FACTION_COLORS[c] || [200, 200, 200]), size = { w: L.W, h: L.H }, px = new Uint8Array(4);
  const sync = () => { const m = mapGl(); if (m) { m.gl.bindFramebuffer(m.gl.FRAMEBUFFER, null); m.gl.readPixels(0, 0, 1, 1, m.gl.RGBA, m.gl.UNSIGNED_BYTE, px); } };
  const cam = (i) => { const a = 0.004 * i, c = Math.cos(a), s = Math.sin(a), f = L.cam.f, r = L.cam.r; return { ...L.cam, f: [f[0] * c + r[0] * s, f[1] * c + r[1] * s, f[2] * c + r[2] * s], r: [r[0] * c - f[0] * s, r[1] * c - f[1] * s, r[2] * c - f[2] * s] }; };
  const run = (fn, wait) => { const t = []; for (let i = 0; i < reps + 3; i++) { const t0 = performance.now(); fn(cam(i)); if (wait) sync(); if (i >= 3) t.push(performance.now() - t0); } return med(t); };
  const data = new Uint8ClampedArray(hazeDims(L.W, L.H).bw * hazeDims(L.W, L.H).bh * 4), fill = L.fill;
  const info = { spheres: L.bubbles.spheres.length, blobs: fill ? hazeBlobs(fill, L.bubbles.spheres).length : 0, dims: hazeDims(L.W, L.H) };
  info.cpu = run((c) => renderHaze(L.bubbles.spheres, cols, c, size, L.view, data, { fill, max: 3000 }), false);
  info.cpuBin = run((c) => buildHaze(L.bubbles.spheres, cols, c, size, L.view, { fill, max: 3000 }), false);
  const sc = buildHaze(L.bubbles.spheres, cols, L.cam, size, L.view, { fill, max: 3000 });
  info.cpuRaster = run(() => rasterHaze(sc), false);
  info.instances = sc.n;
  info.gpu = run((c) => renderHazeGpu(L.bubbles.spheres, cols, c, size, L.view, { fill, layer: true }), true);
  const g = renderHazeGpu(L.bubbles.spheres, cols, L.cam, size, L.view, { fill, layer: true });
  info.gpuUsed = !!g;
  return info;
}

/**
 * The bubbles' cost beside the haze's for the last shot (ms, median of reps, the same cameras): the processor's at its step 1 with the game's cap of 500
 * and at step 3 (what it falls back to), and the card's with the wait for the card; and the haze's, the processor's and the card's. k: the picture's size
 * over 320 x 180.
 */
export function territoryTime(reps = 9, k = 1) {
  const L0 = { ...hazeLast }, L = { ...L0, ...scaled(L0, k) }, cols = L.bubbles.facs.map((c) => FACTION_COLORS[c] || [200, 200, 200]), size = { w: L.W, h: L.H }, px = new Uint8Array(4), fill = L.fill;
  const sync = () => { const m = mapGl(); if (m) { m.gl.bindFramebuffer(m.gl.FRAMEBUFFER, null); m.gl.readPixels(0, 0, 1, 1, m.gl.RGBA, m.gl.UNSIGNED_BYTE, px); } };
  const cam = (i) => { const a = 0.004 * i, c = Math.cos(a), s = Math.sin(a), f = L.cam.f, r = L.cam.r; return { ...L.cam, f: [f[0] * c + r[0] * s, f[1] * c + r[1] * s, f[2] * c + r[2] * s], r: [r[0] * c - f[0] * s, r[1] * c - f[1] * s, r[2] * c - f[2] * s] }; };
  const run = (fn, wait) => { const t = []; for (let i = 0; i < reps + 3; i++) { const t0 = performance.now(); fn(cam(i), 2 + i * 0.17); if (wait) sync(); if (i >= 3) t.push(performance.now() - t0); } return med(t); };
  const d = hazeDims(L.W, L.H), data = new Uint8ClampedArray(d.bw * d.bh * 4), out = new Uint8ClampedArray(L.W * L.H * 4);
  return {
    k, picture: `${L.W}x${L.H}`, spheres: L.bubbles.spheres.length, buffer: `${d.bw}x${d.bh}`,
    bubblesCpuStep1: run((c, t) => renderBubbles(L.bubbles.spheres, cols, c, size, L.view, t, out, { step: 1, max: BUBBLE_MAX, fill, smoothMode: 'shade' }), false),
    bubblesCpuStep3: run((c, t) => renderBubbles(L.bubbles.spheres, cols, c, size, L.view, t, out, { step: 3, max: BUBBLE_MAX, fill, smoothMode: 'shade' }), false),
    bubblesGpu: run((c, t) => renderBubblesGpu(L.bubbles.spheres, cols, c, size, L.view, t, { finish: true, fill, smoothMode: 'shade' }), true),
    hazeCpu: run((c) => renderHaze(L.bubbles.spheres, cols, c, size, L.view, data, { fill, max: 3000 }), false),
    hazeGpu: run((c) => renderHazeGpu(L.bubbles.spheres, cols, c, size, L.view, { fill, layer: true }), true),
  };
}
