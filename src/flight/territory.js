// How the galaxy map shows faction territory: HAZE (a volume glow, render/haze.js, on the card gpu/haze-gl.js) or BUBBLES (the
// glass spheres of render/bubbles3d.js, panels.js drawBubbles, exactly as they were). The setting is kept with the record
// (profile.galTerritory, a row of the map's VIEW group like the settled mark's), HAZE is the default, and the address's
// ?territory=bubbles|haze overrides it for testing. drawHaze is drawBubbles' counterpart: the same spheres, colors, filters,
// visibility and zoom (the caller hands it bubbleSpheres' result), the same filled pockets (render/bubblefill.js), the same
// path choice (the card when the RENDERER row says GPU and the map's card is on, else the processor) and the same one-frame layer.
import { renderHaze, hazeDims, hazeBlobs } from '../render/haze.js';
import { FillCache, bubbleClose } from '../render/bubblefill.js';
import { renderHazeGpu, hazeWorldMode } from '../render/gpu/haze-gl.js';
import { mapGlGeneration } from '../render/gpu/mapgl.js';
import { FACTION_COLORS } from '../render/emblems.js';

export const TERRITORIES = [
  { id: 'haze', label: 'Haze', note: 'a soft glow in each faction\'s color, one cloud for each faction, no surface at all (the default)' },
  { id: 'bubbles', label: 'Bubbles', note: 'glass spheres with a rim, walls where two factions meet, the map\'s first look' },
];
export const TERRITORY_DEFAULT = 'haze';
/** The map's VIEW row for it: a picker like the settled mark's. */
export const TERRITORY_ROW = { id: 'galTerritory', label: 'Territory', kind: 'cycle', group: 'VIEW' };
/** A kept or typed value as a territory ('haze' | 'bubbles'); anything else, or none, is the default. */
export const territoryIs = (v) => (TERRITORIES.some((t) => t.id === v) ? v : null);
/** The address's ?territory= (a query string), or null. */
export function territoryFrom(search) {
  let v = null;
  try { v = new URLSearchParams(search || '').get('territory'); } catch { /* not a query */ }
  return territoryIs(v && v.toLowerCase());
}
let override = typeof location !== 'undefined' ? territoryFrom(location.search) : null;
/** Sets the testing override (the tests, the harness; null clears it). */
export function setTerritoryOverride(v) { override = territoryIs(v); }
/** The territory in force: the address's override, else the kept setting, else the default. */
export const territoryOf = (v) => override || territoryIs(v) || TERRITORY_DEFAULT;
/** The other one (dir steps through the list). */
export const nextTerritory = (v, dir = 1) => TERRITORIES[(TERRITORIES.findIndex((t) => t.id === (territoryIs(v) || TERRITORY_DEFAULT)) + (dir || 1) + TERRITORIES.length * 4) % TERRITORIES.length].id; // (the kept setting's next one: the address's override does not move it)
export const territoryLabel = (v) => TERRITORIES.find((t) => t.id === territoryOf(v)).label.toUpperCase();

const fillCache = new FillCache(4, 8); // (8 requests of the same sphere set before work starts: was 12)
const canvasOf = (w, h) => { const c = typeof document !== 'undefined' ? document.createElement('canvas') : null; if (c) { c.width = w; c.height = h; } return c; };
let img = null, imgCtx = null, imgData = null, picSig = '', hazeGl = null;
/** What the last haze cost (for whoever is measuring): { ms, n (spheres drawn, pockets' balls included), blobs, gpu, bw, bh }. */
export const hazeStats = { ms: 0, n: 0, blobs: 0, gpu: false, bw: 0, bh: 0, forceGpu: null };
/** The last picture's inputs { bubbles, cam, W, H, view, fill } (the parity page draws the same scene both ways from it). */
export const hazeLast = {};

/**
 * The map's territory as haze. Arguments as panels.js drawBubbles (ctx, bubbles { spheres, facs }, cam, W, H, t, view, opts: { gpu, max }),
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
  for (const s of bubbles.spheres) hs = (Math.imul(hs, 31) + Math.round(s.pos[0] * 100)) ^ (Math.imul(Math.round(s.pos[1] * 100), 7919) + Math.imul(Math.round(s.pos[2] * 100), 104729) + Math.round(s.r * 100) + s.fi);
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
