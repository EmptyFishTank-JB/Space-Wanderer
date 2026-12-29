// How the galaxy map shows faction territory: as HAZE (a volume glow, render/haze.js, on the card gpu/haze-gl.js), the one way since the
// BUBBLES view (the glass spheres) was removed (docs/DECISIONS.md, 2026-12-29). The VIEW group's FACTION TERRITORY row turns it on and off
// (profile.galBubbles, the key it always had). A record kept with galTerritory 'bubbles', and the address's old ?territory=bubbles, draw the haze.
// drawHaze takes galview.js bubbleSpheres' result (the spheres, colors, filters, visibility and zoom), the filled pockets (render/bubblefill.js),
// the path choice (the card when the RENDERER row says GPU and the map's card is on, else the processor) and the one-frame layer.
import { renderHaze, hazeDims, hazeBlobs } from '../render/haze.js';
import { FillCache, bubbleClose } from '../render/bubblefill.js';
import { renderHazeGpu, hazeWorldMode } from '../render/gpu/haze-gl.js';
import { mapGlGeneration } from '../render/gpu/mapgl.js';
import { FACTION_COLORS } from '../render/emblems.js';
import { setHash } from './galview.js';

export const TERRITORIES = [
  { id: 'haze', label: 'Haze', note: 'a soft glow in each faction\'s color, one cloud for each faction, no surface at all' },
];
export const TERRITORY_DEFAULT = 'haze';
/** A kept or typed value as a territory: 'haze' (the only one; 'bubbles', the removed view, and anything else are null, so the default). */
export const territoryIs = (v) => (TERRITORIES.some((t) => t.id === v) ? v : null);
/** The territory in force: always the haze (a kept 'bubbles' included). */
export const territoryOf = (v) => territoryIs(v) || TERRITORY_DEFAULT;

const fillCache = new FillCache(4, 8); // (8 requests of the same sphere set before work starts: was 12)
const canvasOf = (w, h) => { const c = typeof document !== 'undefined' ? document.createElement('canvas') : null; if (c) { c.width = w; c.height = h; } return c; };
let img = null, imgCtx = null, imgData = null, picSig = '', hazeGl = null;
/** What the last haze cost (for whoever is measuring): { ms, n (spheres drawn, pockets' balls included), blobs, gpu, bw, bh }. */
export const hazeStats = { ms: 0, n: 0, blobs: 0, gpu: false, bw: 0, bh: 0, forceGpu: null };
/** The last picture's inputs { bubbles, cam, W, H, view, fill } (the parity page draws the same scene both ways from it). */
export const hazeLast = {};

/**
 * The map's territory as haze. Arguments: ctx, bubbles (galview.js bubbleSpheres' { spheres, facs }), cam, W, H, t, view, opts: { gpu, max },
 * and env: { frame (the geometry's open frame, or null), renderer (what the RENDERER row has made live), pathOf(renderer, opts) ('gpu' or
 * 'cpu', panels.js bubblePath), stats (panels.js bubbleStats: the harness's forced path, the fill's budget and what it reads back) }.
 * The picture is made again only when the camera, the spheres, the closing size or the path change, and reused (one drawImage) otherwise.
 */
export function drawHaze(ctx, bubbles, cam, W, H, t = 0, view = { x0: 0, y0: 0, x1: W, y1: H }, opts = {}, env = {}) {
  const st = env.stats || {}, frame = env.frame || null;
  if (opts.gpu === undefined && st.forceGpu != null) opts = { ...opts, gpu: st.forceGpu };
  if (!bubbles.spheres.length) return;
  const path = env.pathOf ? env.pathOf(env.renderer, opts) : opts.gpu ? 'gpu' : 'cpu', deferred = !!(frame && frame.deferred);
  if (!img || img.width !== hazeDims(W, H).bw || img.height !== hazeDims(W, H).bh) { const d = hazeDims(W, H); img = canvasOf(d.bw, d.bh); imgCtx = img && img.getContext('2d'); imgData = imgCtx && imgCtx.createImageData(d.bw, d.bh); picSig = ''; hazeGl = null; }
  let fill = null;
  if (path === 'gpu' || imgCtx) { fillCache.budget = st.fillSync ? 1e12 : 5; fill = fillCache.request(bubbles.spheres, bubbleClose()); }
  const fillOn = fill && fill.regions.length ? fill : null;
  st.fillBusy = fillCache.active; st.fillRegions = fill ? fill.regions.length : 0; st.fillMs = fill ? fill.stats.ms : 0;
  Object.assign(hazeLast, { bubbles, cam, W, H, t, view, fill: fillOn });
  let sig = `${path === 'gpu' ? `g${mapGlGeneration()}${hazeWorldMode()}` : 'c'},${W},${H},${view.x0},${view.y0},${view.x1},${view.y1},${opts.max || 0}`, hs = 0;
  for (const v of [...cam.C, ...cam.f, cam.cx, cam.cy, cam.foc]) sig += `,${Math.round(v * 1e4)}`;
  hs = setHash(bubbles); // (stage 5: kept on a set that stands from frame to frame)
  sig += `,${bubbles.facs.join()},${hs},${fillOn ? fillOn.sig : '-'}`;
  if (sig !== picSig) {
    const cols = bubbles.facs.map((f) => FACTION_COLORS[f] || [200, 200, 200]), t0 = performance.now();
    let drawn = null;
    if (path === 'gpu') {
      drawn = renderHazeGpu(bubbles.spheres, cols, cam, { w: W, h: H }, view, { max: opts.max, fill: fillOn, layer: deferred, setSig: `${bubbles.spheres.length}:${bubbles.facs.join()}:${hs}` });
      if (drawn) { hazeGl = drawn; st.ms = hazeStats.ms = performance.now() - t0; st.n = hazeStats.n = drawn.n; st.walls = 0; st.step = 1; st.gpu = hazeStats.gpu = true; }
    }
    if (!drawn) { // (the processor's: asked for, or the card could not draw it this time)
      if (!imgCtx) return;
      const t1 = performance.now(), got = renderHaze(bubbles.spheres, cols, cam, { w: W, h: H }, view, imgData.data, { fill: fillOn, max: opts.max || 3000 });
      st.ms = hazeStats.ms = performance.now() - t1; st.n = hazeStats.n = got.n; st.walls = 0; st.step = 1; st.gpu = hazeStats.gpu = false; hazeStats.bw = got.bw; hazeStats.bh = got.bh;
      imgCtx.putImageData(imgData, 0, 0);
      hazeGl = null;
    }
    hazeStats.blobs = fillOn ? hazeBlobs(fillOn, bubbles.spheres).length : 0;
    picSig = sig;
  }
  if (hazeGl && hazeGl.layer && deferred) frame.bubbles(hazeGl.layer);
  else if (frame && frame.full) { if (!hazeGl && img) { const { S, bh } = hazeDims(W, H); frame.picture(img, { slot: 'haze', stamp: picSig, w: W, h: bh * S, smooth: true, clip: [view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0] }); } } // (the processor's picture in the whole map's frame, sent up when it changed)
  else if (hazeGl) { const src = hazeGl.canvas; if (src) ctx.drawImage(src, 0, 0); }
  else if (img) { // (the small picture scaled up, bilinear, in the window only)
    const { S, bh } = hazeDims(W, H);
    ctx.save();
    ctx.beginPath(); ctx.rect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0); ctx.clip();
    ctx.imageSmoothingEnabled = true; try { ctx.imageSmoothingQuality = 'low'; } catch { /* no such setting */ }
    ctx.drawImage(img, 0, 0, W, bh * S);
    ctx.restore();
  }
}
