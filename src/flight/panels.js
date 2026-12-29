// The panels you open while flying: the navigation list (every world, the
// station, the settlement, ships nearby and mission goals, by distance), the
// galaxy map and its route settings, the comms and role panels, and a port's
// services (the missions board, your missions, refueling and repairs, your
// record, and launching). The system map has its own module (sysmap.js).
// Drawn into the 320×180 frame in the pixel font; the controller keeps the
// selection.
import { renderBubbles, renderScene, buildScene, nextStep, BUBBLE_MS, BUBBLE_HARD_MS, BUBBLE_MAX, bubbleSmooth } from '../render/bubbles3d.js';
import { FillCache, bubbleClose } from '../render/bubblefill.js';
import { renderBubblesGpu, gpuStepState, bubbleBinning, bubblesPending } from '../render/gpu/bubbles-gl.js';
import { territoryOf, drawHaze } from './territory.js';
import { mapGlGeneration } from '../render/gpu/mapgl.js';
import { smoothingNow } from './tolerances.js';
import { craftId, craftLabel, DEFAULT_CRAFT } from '../vehicles/model.js';
import { drawCraftBars } from './craftbars.js';
import { fieldLabel } from './race.js';
import { beginGeoFrame, starDeckNow } from '../render/gpu/mapgeo-gl.js';
import { live as gfxLive } from '../render/graphics.js';
import { FACTION_COLORS, drawEmblem, emblemSizeFor, EMBLEMS } from '../render/emblems.js';
import { W, H, rect, text, textWidth, px, line, hex, css, mix, clamp01, sep, heading, wrapPx, cutPx } from '../render/gfx.js';
/** A name that may end in an asterisk (Sagittarius A*): the font has none (a ' *' marks a faction elsewhere), so it's drawn here, small and raised. */
function textStar(ctx, s, x, y, c, a = 1) {
  if (!s.endsWith('*')) return text(ctx, s, x, y, c, a);
  const t = s.slice(0, -1), ax = x + textWidth(t) + 1;
  text(ctx, t, x, y, c, a);
  for (const [dx, dy] of [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]]) px(ctx, c, ax + dx, y + dy, a);
}
// the faction bubbles as real 3D volumes (render/bubbles3d.js): each settled system a sphere in space, a faction's
// merging into one shell, two factions' meeting at a wall only where the spheres really intersect, every pixel a ray
// through the glass shells (a farther bubble shows through a nearer), the clouds sampled by place in space so they stick
// to the bubbles as the camera turns. Worked out per pixel inside the bubbles only, quantized; the picture is reused
// while the camera, the bubbles and the clouds' drift (stepped BUBBLE_FPS times a second) stand still, and where a
// crowded map costs more than BUBBLE_MS the rays are cast per 2x2 or 3x3 block instead (and at most BUBBLE_MAX bubbles).
/** Camera-still frames before the processor's AUTO draws the exact smooth unions, and what such a picture may cost (ms) when it is worked out at the finest step that fits. */
const REFINE_FRAMES = 6, REFINE_MS = 60, STILL_GPU_MS = 120, SETTLE_MS = 10, STILL_MAX = 1500; // (the nearest this many bubbles when the finest picture is worked out over frames: the moving budget's 500 cap is for a frame that must be quick)
/** A still map's finest picture, worked out a few rows at a time (SETTLE_MS a frame) where it costs more than REFINE_MS in one go: { sig, sc (the scene), t, y (the next row), rows (rows a frame), ms (spent so far) }. The picture on show is the coarse one until the last row is in. */
let settleJob = null, settleTs = null;
let stillFrames = 0, lastCamKey = '', shadeMs = 0, shadeAt = 1;
/** The finest ray step (1 or 2, else 3) whose estimated cost fits `budget` (ms): what a picture took at step `at` (ms), scaled by the steps' area (x `dearer`, 3, for the exact march over the shade the processor measured). */
const finestStep = (ms, at, budget, dearer = 1) => { for (let st = 1; st < 3; st++) if (!ms || ms * dearer * (at / st) ** 2 <= budget) return st; return 3; };
const refineStep = () => finestStep(shadeMs, shadeAt, REFINE_MS, 3); // (the processor's exact picture of a still map)
let bubImg = null, bubCtx = null, bubData = null, bubSig = '', bubStep = 1, bubGl = null;
/** What the last bubble picture cost (for whoever is measuring): { ms, step, n (bubbles drawn), walls, gpu (drawn on the card) }; force: a ray step to hold (1, 2 or 3), or 0; smoothUsed (out: the mode the last picture was drawn in); smoothMode: 'march' to have the smooth unions marched exactly (on either path), or null / 'shade' for the default, the blended normals on the hard spheres (bubbles3d.js shadeCos2; the card's shader does the same); forceGpu: true or false to hold the card's or the processor's, null to follow the RENDERER row; cap: the most bubbles to draw whatever the path (the harness's), 0 for each path's own; noWalls: no walls on the card (the probe page's, dev/map-gpu-probe.html). The ray step is each path's own, moved by what its pictures cost (the processor's by its own time, bubStep; the card's by the card's, a timer query's or an occasional 1-pixel sync's: render/gpu/bubbles-gl.js gpuStepState), both by the same rule (bubbles3d.js nextStep), and drawn the same way: 1/step the resolution, scaled up whole in blocks. */
export const bubbleStats = { ms: 0, step: 1, settle: 1, n: 0, walls: 0, force: 0, gpu: false, forceGpu: null, cap: 0, fillRegions: 0, fillMs: 0, fillBusy: false, fillSync: false, smoothMode: null, smoothUsed: '', noWalls: false };
/** The filled territory of the bubbles (render/bubblefill.js): worked out FILL_MS a frame for as long as it takes (fillSync: all at once, for the still shots and the tests), cached by the sphere set and the closing size. */
const fillCache = new FillCache(4, 8); // (8 requests of the same sphere set before work starts: was 12)
export const FILL_MS = 5; // (a frame's share of the fill's work, ms: was 3, which took 4 to 6 s on a slow processor after the map stopped)
/**
 * Whether the map may use the card (setMapGpu; ?mapgpu=0 in the address turns it off). It was opt-in (?mapgpu=1) while the map's card
 * path still drew half the map on the processor and laid a 2D layer over the card's frame (2026-12-21: docs/galmap-perf/). Since stage 3
 * the whole map is one card frame (no readback, no processor picture: docs/galaxy-map/gpu-stage3.md), and the owner's rule is that the
 * card leads (docs/DECISIONS.md, 2026-12-22), so it is on wherever the RENDERER row is on a real card (bubblePath: never a software card,
 * where the processor's map is the quicker). In Node (no address, no card) it starts off.
 */
export let MAP_GPU = typeof location !== 'undefined' && !/[?&]mapgpu=0\b/.test(location.search || '');
/** Switch the map's card on or off (the tests; the page's ?mapgpu=0 sets the first value). */
export function setMapGpu(on) { MAP_GPU = !!on; }
const SOFTWARE_MAP = { path: 'software', reason: 'map-gpu-off', softwareGpu: false, gpu: '' };
const liveRenderer = () => (MAP_GPU ? gfxLive.renderer : SOFTWARE_MAP);
/** The last picture's inputs { bubbles, cam, W, H, t, view } (for the harness: the parity page draws the same scene both ways from it). */
export const bubbleLast = {};
const canvasOf = (w, h) => { const c = typeof document !== 'undefined' ? document.createElement('canvas') : null; if (c) { c.width = w; c.height = h; } return c; };
const BUBBLE_FPS = 6; // the clouds' drift is stepped this often (and the picture is reused while nothing else changed: an idle map costs one drawImage)
/**
 * What draws the bubbles: 'gpu' (WebGL2 on the map's own canvas, render/gpu/bubbles-gl.js: every pixel, no cap to speak of)
 * when the RENDERER row says GPU and the card can run (renderer: graphics.js live.renderer, the app's gpuDecide), else 'cpu'
 * (the rays on the processor as ever). opts.gpu (true or false) overrides it, for the tests and the parity page.
 */
export function bubblePath(renderer, opts = {}) {
  if (opts.gpu === true || opts.gpu === false) return opts.gpu ? 'gpu' : 'cpu';
  // (a software card, the processor standing in for one, is slower than the processor's own blocks: left to them)
  return renderer && renderer.path === 'gpu' && !renderer.softwareGpu ? 'gpu' : 'cpu';
}
/**
 * What draws the map's geometry (stage 2: the grid, the stems and footings, the stars, the lanes, the route, the constellations, the arrows):
 * 'gpu' (WebGL2, render/gpu/mapgeo-gl.js, in a few passes through the frame) or 'cpu' (the 2D canvas, as ever). The same rule as the
 * bubbles' (bubblePath); opts.geo (true or false) overrides it, for the tests and the parity page.
 */
export const geoPath = (renderer, opts = {}) => bubblePath(renderer, { gpu: opts.geo });
/**
 * The most stars the map is given (galview.js BUDGET, which the pilot hands the star field): the processor's 3,000 where it draws the
 * geometry, STAR_BUDGET_GPU where the card does (a star on the card costs a few floats, not a dozen canvas calls).
 */
export const STAR_BUDGET_GPU = 12000;
/** What the last frame's geometry cost, for whoever is measuring: gpu (drawn on the card), full (stage 3: the whole map was the card's frame), ms (the card's passes: recording is in drawGalaxy's own time), passes, instances, replayed (passes the processor drew from the recording), composites (drawImages of the card's canvas into the map's context: one a frame), uploads (instance buffer uploads), draws (draw calls), skipped (frames the card's canvas held unchanged), pictures (processor pictures sent up: a fallback's only); forceGpu: true or false to hold the card's or the processor's, null to follow the RENDERER row; finish: wait for the card after each pass (timing). */
export const geoStats = { gpu: false, full: false, ms: 0, passes: 0, instances: 0, replayed: 0, composites: 0, uploads: 0, draws: 0, skipped: 0, pictures: 0, stars: 0, forceGpu: null, finish: false };
/**
 * bubbles: galview.js bubbleSpheres' result { spheres: [{ pos, r, fi }], facs }; cam: { C, f, r, u, cx, cy, foc } (the
 * map's camera: eye, forward, right, up, the screen's middle, the focal length); view: { x0, y0, x1, y1 } the window.
 * opts.step forces the ray step (1, 2 or 3) for a still shot (the processor's); opts.max the most bubbles (the processor's
 * BUBBLE_MAX, the card's GPU_MAX); opts.gpu true or false forces the card or the processor (see bubblePath). The card's
 * picture is the same rules over every pixel, at full resolution every time; it falls back to the processor's where
 * there's no card, it was lost or it failed.
 */
export function drawBubbles(ctx, bubbles, cam, W, H, t = 0, view = { x0: 0, y0: 0, x1: W, y1: H }, opts = {}) {
  if ((opts.gpu === undefined && bubbleStats.forceGpu != null) || (!opts.max && bubbleStats.cap)) opts = { ...opts, gpu: opts.gpu === undefined && bubbleStats.forceGpu != null ? bubbleStats.forceGpu : opts.gpu, max: opts.max || bubbleStats.cap || undefined };
  if (!bubImg || bubImg.width !== W || bubImg.height !== H) { bubImg = canvasOf(W, H); bubCtx = bubImg && bubImg.getContext('2d'); bubData = bubCtx && bubCtx.createImageData(W, H); bubSig = ''; bubGl = null; }
  if (!bubbles.spheres.length) return;
  const path = bubblePath(liveRenderer(), opts), ts = Math.floor(t * BUBBLE_FPS);
  let fill = null; // (the filled territory, if there is anything to draw it on: no canvas, no work)
  if (path === 'gpu' || bubCtx) {
    fillCache.budget = bubbleStats.fillSync ? 1e12 : FILL_MS;
    fill = fillCache.request(bubbles.spheres, bubbleClose());
  }
  const fillOn = fill && fill.regions.length ? fill : null;
  bubbleStats.fillBusy = fillCache.active; bubbleStats.fillRegions = fill ? fill.regions.length : 0; bubbleStats.fillMs = fill ? fill.stats.ms : 0;
  Object.assign(bubbleLast, { bubbles, cam, W, H, t, view, fill: fillOn });
  // the smooth unions' mode (src/flight/tolerances.js, the BUBBLE SMOOTHING row): forced by the harness (bubbleStats.smoothMode), else the setting's. AUTO marches
  // on the card (its ray step absorbs it), and on the processor once the camera has stood still REFINE_FRAMES frames (shade while it moves, then one exact picture)
  let camKey = '';
  for (const v of [...cam.C, ...cam.f, cam.cx, cam.cy, cam.foc]) camKey += `,${Math.round(v * 1e4)}`;
  stillFrames = camKey === lastCamKey ? stillFrames + 1 : 0; lastCamKey = camKey;
  const setting = smoothingNow(), forcedMode = bubbleStats.smoothMode;
  // a still map on the card: the finest ray step its measured cost allows (STILL_GPU_MS: the picture is reused between the clouds' drifts, BUBBLE_FPS a second), not the moving budget's
  const g0 = path === 'gpu' && !opts.step && !bubbleStats.force && stillFrames >= REFINE_FRAMES ? gpuStepState() : null, stillStep = g0 && g0.ms > 0 ? finestStep(g0.ms, g0.step, STILL_GPU_MS) : 0;
  const smoothMode = forcedMode || (setting === 'fast' ? 'shade' : setting === 'exact' || path === 'gpu' || stillFrames >= REFINE_FRAMES ? 'march' : 'shade');
  // a still map on the processor is drawn at step 1 whatever that costs, a few rows a frame (settleJob), with the clouds' drift held until it is in
  const settling = path === 'cpu' && !!bubCtx && !opts.step && !bubbleStats.force && !forcedMode && stillFrames >= REFINE_FRAMES && refineStep() > 1;
  if (!settling) { settleJob = null; settleTs = null; } else if (settleTs === null) settleTs = ts;
  const tsUse = settling ? settleTs : ts;
  let sig = `${path === 'gpu' ? `g${mapGlGeneration()}${bubbleBinning()}` : 'c'}${settling ? 's' : ''},${W},${H},${tsUse},${view.x0},${view.y0},${view.x1},${view.y1},${opts.step || bubbleStats.force},${opts.max || 0},${bubbleSmooth()},${smoothMode},${stillStep},${bubbleStats.noWalls ? 'nw' : ''}`, hs = 0;
  for (const v of [...cam.C, ...cam.f, cam.cx, cam.cy, cam.foc]) sig += `,${Math.round(v * 1e4)}`;
  hs = setHash(bubbles); // (stage 5: kept on a set that stands from frame to frame, galview.js bubbleSet)
  sig += `,${bubbles.facs.join()},${hs},${fillOn ? fillOn.sig : '-'}`;
  if (path === 'gpu' && bubblesPending()) bubSig = ''; // (the card's world has newcomers still to place, ADD_MAX a frame: drawn again till they are in, the map still or not)
  if (settling && sig !== bubSig) {
    const cols = bubbles.facs.map((f) => FACTION_C[f] || [200, 200, 200]), t1 = performance.now();
    if (!settleJob || settleJob.sig !== sig) settleJob = { sig, sc: buildScene(bubbles.spheres, cols, cam, { w: W, h: H }, view, { max: opts.max || STILL_MAX, fill: fillOn, smoothMode }), t: tsUse / BUBBLE_FPS, y: view.y0, rows: 6, ms: 0 };
    const j = settleJob;
    for (;;) {
      const t2 = performance.now(), y1 = Math.min(view.y1, j.y + j.rows);
      renderScene(j.sc, j.t, bubData.data, 1, { from: j.y, to: y1 });
      j.y = y1;
      const dt = performance.now() - t2;
      j.rows = Math.max(1, Math.min(60, Math.round(j.rows * Math.min(4, SETTLE_MS / Math.max(dt, 0.2)))));
      if (j.y >= view.y1 || performance.now() - t1 >= SETTLE_MS) break;
    }
    j.ms += performance.now() - t1;
    bubbleStats.settle = Math.min(1, (j.y - view.y0) / Math.max(1, view.y1 - view.y0));
    if (j.y >= view.y1) {
      bubbleStats.ms = j.ms; bubbleStats.step = 1; bubbleStats.n = j.sc.n; bubbleStats.walls = j.sc.nw; bubbleStats.gpu = false; bubbleStats.smoothUsed = smoothMode;
      bubCtx.putImageData(bubData, 0, 0);
      bubGl = null; bubSig = sig; settleJob = null;
    }
  } else if (sig !== bubSig) {
    bubbleStats.settle = 1;
    const cols = bubbles.facs.map((f) => FACTION_C[f] || [200, 200, 200]), t0 = performance.now();
    let drawn = null;
    if (path === 'gpu') {
      drawn = renderBubblesGpu(bubbles.spheres, cols, cam, { w: W, h: H }, view, ts / BUBBLE_FPS, { facs: bubbles.facs, setSig: `${bubbles.spheres.length}:${bubbles.facs.join()}:${hs}`, max: opts.max, fill: fillOn, layer: !!(frameNow && frameNow.deferred), smoothMode, step: opts.step || bubbleStats.force || stillStep, noWalls: bubbleStats.noWalls });
      if (drawn) { bubGl = drawn; bubbleStats.ms = performance.now() - t0; bubbleStats.step = drawn.step || 1; bubbleStats.n = drawn.n; bubbleStats.walls = drawn.walls; bubbleStats.gpu = true; }
    }
    bubbleStats.smoothUsed = smoothMode;
    if (!drawn) { // (the processor's: asked for, or the card could not draw it this time)
      if (!bubCtx) return;
      const t1 = performance.now(), forced = opts.step || bubbleStats.force, refine = smoothMode === 'march' && !forcedMode && setting === 'auto', step = forced || (refine ? refineStep() : bubStep); // (the exact picture of a still map: the finest step its cost allows)
      const got = renderBubbles(bubbles.spheres, cols, cam, { w: W, h: H }, view, ts / BUBBLE_FPS, bubData.data, { step, max: opts.max || BUBBLE_MAX, fill: fillOn, smoothMode }); // (the smooth unions on the processor: 'shade', the cheap way (blended normals), while the camera moves; 'march', exact and about three times as dear, once it is still)
      bubbleStats.ms = performance.now() - t1; bubbleStats.step = step; if (!refine) { shadeMs = bubbleStats.ms; shadeAt = step; } bubbleStats.n = got.n; bubbleStats.walls = got.walls; bubbleStats.gpu = false;
      if (!forced && !refine) bubStep = nextStep(bubStep, bubbleStats.ms, BUBBLE_MS, BUBBLE_HARD_MS);
      bubCtx.putImageData(bubData, 0, 0);
      bubGl = null;
    }
    bubSig = sig; // (a card that couldn't draw leaves the processor's picture: asked again when something changes, the card's generation included)
  }
  // (the card's picture goes into the map's one frame, at this place among its passes, when there is one; else it is drawn into the context here)
  if (bubGl && bubGl.layer && frameNow && frameNow.deferred) frameNow.bubbles(bubGl.layer);
  else if (frameNow && frameNow.full) { if (!bubGl && bubImg) frameNow.picture(bubImg, { slot: 'bubbles', stamp: bubSig, w: W, h: H }); } // (the processor's picture in the whole map's frame: sent up when it changed)
  else { const src = bubGl ? bubGl.canvas : bubImg; if (src) ctx.drawImage(src, 0, 0); }
}
/** The stars radiusAt asks for (the route's stops, where you are), by id, in one pass over the stars (not a map of every one of them each frame). */
function starsById(gal) {
  const want = new Set([gal.here && gal.here.id, ...(gal.route ? gal.route.stops.map((st) => st.id) : [])]), m = new Map();
  // (stage 5: kept while the card's deck holds the same stars, the stars not found as well: where you are is not among the map's stars, and
  // every frame looked through all 12,000 for it)
  const D = starDeckNow(), wk = [...want].join('|');
  if (D && D.frame === BYID.frame + 1 && D.epoch === BYID.epoch && BYID.want === wk && BYID.stars === gal.stars.length) { BYID.frame = D.frame; return BYID.m; }
  for (const s of gal.mwAt || []) if (want.has(s.id) && !m.has(s.id)) m.set(s.id, s); // (the drawn ones first: most stops are among them)
  if (m.size < want.size) for (const s of gal.stars) if (!s.isHere && want.has(s.id) && !m.has(s.id)) m.set(s.id, s); // (your own system's pickable record (isHere) is not a drawn star: where you are is drawn and sized as before)
  if (D && [...m.values()].every((s) => D.has(s))) Object.assign(BYID, { frame: D.frame, epoch: D.epoch, want: wk, stars: gal.stars.length, m }); else BYID.frame = -2;
  return m;
}
/** Stage 5: the stars named last frame (drawGalaxy), and how far nearer the middle (UI units) that counts them for keeping their names. */
let NAMED = new WeakSet();
export const NAME_HOLD = 12;
const BYID = { frame: -2, epoch: -1, want: '', stars: -1, m: null };
/** The geometry's frame that drawGalaxy has open while it calls drawBubbles (the bubbles' picture is laid in it), else null. */
let frameNow = null;
/**
 * Draws the emblem of each system's faction at its star: `stars` (each with .faction), `at(s)` -> [x, y, q] (its screen
 * place and projection, q.z its depth), foc the map's focal length; the emblem's size follows the zoom (about 0.9 ly
 * across: 7, 9 or 15 px, none when smaller), placed up and left of the star, those near `mid` first, none over another's
 * box, at most 40, inside view { w, top, h }. Returns how many were drawn.
 */
export function drawSystemEmblems(ctx, stars, at, foc, mid, view) {
  const list = stars.map((s) => { const [x, y, q] = at(s); return q && EMBLEMS[s.faction] ? { s, x, y, sz: emblemSizeFor((foc * 0.9) / q.z), d: Math.hypot(x - mid[0], y - mid[1]) } : null; }).filter((e) => e && e.sz).sort((a, b) => a.d - b.d);
  const boxes = []; let n = 0;
  for (const e of list) {
    const bx = Math.round(e.x - 3 - e.sz), by = Math.round(e.y - 1 - e.sz);
    if (bx < 1 || bx + e.sz > view.w - 1 || by < view.top || by + e.sz > view.h) continue;
    if (boxes.some((o) => bx < o[0] + o[2] + 1 && bx + e.sz + 1 > o[0] && by < o[1] + o[2] + 1 && by + e.sz + 1 > o[1])) continue;
    boxes.push([bx, by, e.sz]);
    drawEmblem(ctx, e.s.faction, bx, by, e.sz, 0.95);
    if (++n >= 40) break;
  }
  return n;
}
const W0 = W, H0 = H; // the panels' own size (320 × 180); the maps may be given the whole layer's
import { PARLEY } from '../aliens/tongue.js';
import { drawBody } from '../render/celestial.js';
import { hash } from '../render/gfx.js';
import { backdrop, PX, PY, UH, UW } from '../render/ui.js';
import { ptrReset, ptrOffer, drawPointer, textBox } from '../ui/ptrcursor.js';
import { shipSize } from './shiptypes.js';
import { v3, PAD_SIZES } from './world3d.js';
import { fmtDist } from './hud.js';
import { rankOf, standingWord, factionName, fuelCost, repairCost, MAX_MISSIONS, OUTFIT, SLOT_NAMES, CARGO_MAX } from './career.js';
import { footRows, newKit } from '../walk/fight.js';
import { crumbs } from './outfitmenu.js';
import { drawMwGrid, drawMwSectors, drawMwSectorNames, drawMwLayer, drawMwRegions, drawMwMarks, gridLabel, landmarkAlpha, LANDMARK_C, commas, starRpx } from './galmw.js';
import { constellations } from './constellations.js';
import { arrowStep, arrowShapes, arrowShaft, arrowHits, arrowColor } from './maparrows.js';
import { starLook, lookPixels, systemRadius, screenRadius, selRingRadius, SIZE_DEFAULT, POP_SCALE_DEFAULT, pickAt, strokeStem, drawFooting, stemReach, nameAlpha, hereGlyph, hereGlyphAt, bubbleSpheres, bubbleItems, bubbleStars, bubbleSet, setHash, bubbleOwners, STEM_RADIUS_DEFAULT, STAR_LEGEND, starSize, STAR_RADIUS, GLINT, setStarBudget, STAR_BUDGET_CPU, gridFocusFade } from './galview.js';

const GREEN = [150, 240, 190], AMBER = [240, 200, 120], DIM = [110, 150, 130], WHITE = [225, 235, 230], BLUE = [140, 190, 255], RED = [255, 110, 90];
export const panel = (ctx, x, y, w, h, a = 0.82) => { rect(ctx, [4, 8, 10], x, y, w, h, a); rect(ctx, DIM, x, y, w, 1, 0.6); rect(ctx, DIM, x, y + h - 1, w, 1, 0.6); rect(ctx, DIM, x, y, 1, h, 0.6); rect(ctx, DIM, x + w - 1, y, 1, h, 0.6); };
const cut = (s, n) => { s = String(s); return s.length > n ? `${s.slice(0, n - 1)}.` : s; };
/** A bookmark's color, and its mark: a little ribbon 3 wide and 4 tall, notched at the foot. */
export const BOOKMARK_C = [240, 130, 190];
export function ribbon(ctx, x, y, c = BOOKMARK_C, a = 1) {
  x = Math.round(x); y = Math.round(y);
  rect(ctx, c, x, y, 3, 3, a); px(ctx, c, x, y + 3, a); px(ctx, c, x + 2, y + 3, a);
}
/** Words into lines of at most n characters. */
export function wrap(s, n) {
  const out = [];
  let cur = '';
  for (const w of String(s).split(/\s+/)) { if ((cur ? cur.length + 1 : 0) + w.length > n) { if (cur) out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
  if (cur) out.push(cur);
  return out;
}

// ───────── what a pointer can point at ─────────
// each panel records its tabs and rows as it draws them (in its own coordinates), so the mouse can hover and click them
let HITS = null;
/** Where the next panel drawn records what can be pointed at (an array), or null to stop. */
export function recordHits(list) { HITS = list; }
const hit = (kind, i, x, y, w, h) => { if (HITS) HITS.push({ kind, i, x, y, w, h }); };
/** The hit under (x, y), in the panel's coordinates, or null. */
export const hitAt = (hits, x, y) => (hits || []).find((h) => x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h) || null;
/**
 * The first row a list n tall shows: where it was, moved only as far as keeps the selection in view, so the rows stay
 * put under a pointer (kept in ui[key]).
 */
function keepTop(ui, n, len, key = 'top') {
  let top = ui[key] ?? 0;
  if (ui.sel < top) top = ui.sel;
  else if (ui.sel >= top + n) top = ui.sel - n + 1;
  top = Math.max(0, Math.min(Math.max(0, len - n), top));
  ui[key] = top;
  return top;
}

// ───────── the cockpit's panels: the left (navigation and the rest), the right (the ship's systems) ─────────
export const LEFT_TABS = ['NAVIGATION', 'TRANSACTIONS', 'CONTACTS', 'TARGET'];
export const RIGHT_TABS = ['STATUS', 'MODULES', 'INVENTORY', 'FUNCTIONS'];
const PH = 16 + 15 * 7 + 12; // the panels' height
/** A panel's tabs along its top, the current one lit. */
function tabStrip(ctx, x, y, tabs, cur) {
  let xx = x;
  tabs.forEach((t, i) => { const tw = textWidth(t); if (i === cur) rect(ctx, [40, 70, 60], xx - 2, y - 1, tw + 3, 7, 0.95); text(ctx, t, xx, y, i === cur ? GREEN : DIM); if (tabs.length > 1) hit('tab', i, xx - 2, y - 1, tw + 3, 7); xx += tw + 8; });
}
/** A scrolling list in a panel: rows drawn by `draw(row, yy, on)`, n at a time from y0, the selection kept in ui.sel. */
function listIn(ctx, x, y0, w, rows, ui, n, draw) {
  ui.sel = Math.max(0, Math.min(rows.length - 1, ui.sel || 0));
  const top = keepTop(ui, n, rows.length);
  for (let i = 0; i < n && top + i < rows.length; i++) {
    const yy = y0 + i * 7, on = top + i === ui.sel;
    if (on) rect(ctx, [40, 70, 60], x + 2, yy - 1, w - 4, 7, 0.9);
    hit('row', top + i, x + 2, yy - 1, w - 4, 7);
    draw(rows[top + i], yy, on);
  }
  if (rows.length > n) { const t = `${ui.sel + 1}/${rows.length}`; text(ctx, t, x + w - textWidth(t) - 4, y0 - 9, DIM); }
  return rows[ui.sel];
}
const pct = (v) => `${Math.round(Math.max(0, v) * 100)}%`;
const bar = (ctx, x, y, w, v, c) => { rect(ctx, c, x, y, w, 3, 0.18); rect(ctx, c, x, y, Math.round(w * Math.max(0, Math.min(1, v))), 3, 0.9); };

/**
 * The left panel. L: { nav (entries), target, credits, missions: [{ title, status, col, reward, left, text, id }],
 * contacts: [{ id, name, what, d, col }], tgt: { lines: [[text, color]], ship?: { shield, hull } } | null, hint };
 * ui: { tab, sel }.
 */
export function drawLeft(ctx, L, ui) {
  const t = ui.tab || 0;
  if (t === 0) return drawNav(ctx, L.nav, ui, L.target, L.credits, LEFT_TABS);
  const x = 4, y = 20, w = 214, h = PH;
  panel(ctx, x, y, w, h, 0.92);
  tabStrip(ctx, x + 4, y + 4, LEFT_TABS, t);
  if (t === 1) {
    text(ctx, `CR ${Math.round(L.credits).toLocaleString('en-US')}`, x + 4, y + 14, AMBER);
    const it = listIn(ctx, x, y + 24, w, L.missions, ui, 10, (m, yy, on) => {
      text(ctx, cut(m.title.toUpperCase(), 30), x + 4, yy, m.col || WHITE);
      text(ctx, cut(m.status.toUpperCase(), 13), x + w - 4 - 52, yy, on ? WHITE : DIM);
    });
    if (!L.missions.length) text(ctx, 'NO MISSIONS IN HAND, NOTHING OWED', x + 4, y + 24, DIM);
    if (it) {
      const info = [it.reward != null ? `${it.reward.toLocaleString('en-US')} CR` : '', it.left || '', it.from || ''].filter(Boolean).join(' · ');
      text(ctx, cut(info.toUpperCase(), 52), x + 4, y + h - 32, AMBER);
      if (it.text) wrap(it.text.toUpperCase(), 52).slice(0, 2).forEach((l, i) => text(ctx, l, x + 4, y + h - 25 + i * 7, DIM));
    }
  } else if (t === 2) {
    text(ctx, `${L.contacts.length} CONTACT${L.contacts.length === 1 ? '' : 'S'} WITHIN ${L.contactKm || 30} KM`, x + 4, y + 14, DIM);
    const it = listIn(ctx, x, y + 24, w, L.contacts, ui, 12, (e, yy, on) => {
      text(ctx, `${e.id === L.target ? '>' : ' '}${cut(e.name.toUpperCase(), 22)}`, x + 3, yy, e.id === L.target ? AMBER : e.col || [170, 200, 230]);
      text(ctx, cut(e.what.toUpperCase(), 13), x + 100, yy, DIM);
      const d = fmtDist(e.d);
      text(ctx, d, x + w - textWidth(d) - 4, yy, on ? WHITE : DIM);
    });
    if (!L.contacts.length) text(ctx, 'NOTHING NEAR ON THE SENSORS', x + 4, y + 24, DIM);
    if (L.act && it && it.id === L.act.id) {
      // a port's menu, over the foot of the list
      const mw = 110, mx = x + w - mw - 6, my = y + h - 14 - L.act.items.length * 9;
      panel(ctx, mx, my - 11, mw, L.act.items.length * 9 + 14, 0.97);
      text(ctx, cut(it.name.toUpperCase(), 26), mx + 4, my - 8, [150, 220, 255]);
      L.act.items.forEach((a, i) => {
        const yy = my + 3 + i * 9, on = i === L.act.sel;
        if (on) rect(ctx, [40, 70, 60], mx + 2, yy - 2, mw - 4, 9, 0.95);
        hit('act', i, mx + 2, yy - 2, mw - 4, 9);
        text(ctx, a.toUpperCase(), mx + 6, yy, on ? WHITE : GREEN);
      });
    } else if (it && it.port) text(ctx, sep('ENTER: REQUEST DOCKING OR TARGET'), x + 4, y + h - 18, AMBER);
  } else {
    const T = L.tgt;
    if (!T) text(ctx, 'NO TARGET', x + 4, y + 16, DIM);
    else {
      let yy = y + 15;
      T.lines.forEach(([l, c], i) => { for (const s2 of wrap(l, 51)) { if (yy > y + h - 18) return; text(ctx, s2.toUpperCase(), x + 4, yy, c || (i === 0 ? AMBER : DIM)); yy += 7; } });
      if (T.ship) {
        yy += 2;
        text(ctx, 'SHIELDS', x + 4, yy, BLUE); bar(ctx, x + 40, yy + 1, 80, T.ship.shield, BLUE); text(ctx, pct(T.ship.shield), x + 126, yy, DIM); yy += 8;
        text(ctx, 'HULL', x + 4, yy, GREEN); bar(ctx, x + 40, yy + 1, 80, T.ship.hull, GREEN); text(ctx, pct(T.ship.hull), x + 126, yy, DIM);
        // its subsystems (subsys.js), the one picked marked: A+RB, A+LB cycle them
        if (T.ship.subs) {
          yy += 10;
          text(ctx, L.subHint || 'SUBSYSTEMS: A+RB, A+LB', x + 4, yy, DIM); yy += 8;
          T.ship.subs.forEach((q) => {
            if (yy > y + h - 16) return;
            const col = q.integ <= 0 ? RED : q.integ < 0.5 ? AMBER : GREEN;
            if (q.sel) rect(ctx, [40, 70, 60], x + 2, yy - 1, 138, 8, 0.9);
            text(ctx, `${q.sel ? '>' : ' '} ${q.short}`, x + 4, yy, q.sel ? WHITE : DIM); bar(ctx, x + 56, yy + 1, 60, q.integ, col); text(ctx, q.integ <= 0 ? 'GONE' : pct(q.integ), x + 122, yy, col);
            yy += 8;
          });
        }
      }
    }
  }
  text(ctx, sep(L.hint || 'Q/E TABS  ENTER TARGET  1 CLOSE'), x + 4, y + h - 9, DIM);
}

/**
 * The right panel, the ship's systems. R: { status: [[label, value, color?]...] (two columns), mods: [rows from shipModules],
 * power: { used, cap }, cargo: [{ name, value, mission? }], cargoMax, funcs: [{ label, value, on }], confirm, hint }; ui: { tab, sel }.
 */
export function drawRight(ctx, R, ui) {
  const t = ui.tab || 0, x = W - 4 - 214, y = 20, w = 214, h = PH;
  panel(ctx, x, y, w, h, 0.92);
  tabStrip(ctx, x + 4, y + 4, RIGHT_TABS, t);
  if (t === 0) {
    R.status.forEach((col, ci) => col.forEach(([l, v, c], i) => {
      const xx = x + 4 + ci * 106, yy = y + 15 + i * 7;
      if (v == null) { text(ctx, l, xx, yy, GREEN); return; }
      text(ctx, l, xx, yy, DIM); text(ctx, cut(String(v).toUpperCase(), 14), xx + 102 - textWidth(cut(String(v).toUpperCase(), 14)) - 4, yy, c || WHITE);
    }));
  } else if (t === 1) {
    const P = R.power, over = P.used > P.cap;
    text(ctx, `POWER ${P.used.toFixed(2)} / ${P.cap.toFixed(1)} MW`, x + 4, y + 14, over ? RED : AMBER);
    bar(ctx, x + 112, y + 15, 66, P.used / P.cap, over ? RED : AMBER);
    listIn(ctx, x, y + 24, w, R.mods, ui, 13, (m, yy) => {
      const c = !m.on ? DIM : m.health < 0.5 ? RED : m.health < 0.8 ? AMBER : WHITE;
      text(ctx, m.cls, x + 4, yy, DIM);
      text(ctx, cut(m.name.toUpperCase(), 24), x + 16, yy, c);
      text(ctx, m.power ? `${m.power.toFixed(2)}` : '-', x + 118, yy, DIM);
      text(ctx, pct(m.health), x + 146, yy, m.health < 0.8 ? AMBER : DIM);
      text(ctx, m.on ? 'ON' : 'OFF', x + 178, yy, m.on ? GREEN : RED);
      if (m.canSwitch) px(ctx, m.on ? GREEN : RED, x + 175, yy + 2);
    });
  } else if (t === 2) {
    const n = R.cargo.filter((c) => !c.mission).length;
    text(ctx, `CARGO ${n} / ${R.cargoMax} T`, x + 4, y + 14, AMBER);
    listIn(ctx, x, y + 24, w, R.cargo, ui, 12, (c, yy) => {
      text(ctx, cut(c.name.toUpperCase(), 32), x + 4, yy, c.mission ? [240, 170, 110] : WHITE);
      const v = c.mission ? 'MISSION' : `${c.value.toLocaleString('en-US')} CR`;
      text(ctx, v, x + w - textWidth(v) - 4, yy, DIM);
    });
    if (!R.cargo.length) text(ctx, 'THE HOLD IS EMPTY', x + 4, y + 24, DIM);
    if (R.confirm) text(ctx, R.confirm.toUpperCase(), x + 4, y + h - 17, RED);
  } else {
    listIn(ctx, x, y + 16, w, R.funcs, ui, 15, (f, yy, on) => {
      text(ctx, f.label.toUpperCase(), x + 4, yy, on ? WHITE : [190, 205, 200]);
      const v = String(f.value).toUpperCase();
      text(ctx, v, x + w - textWidth(v) - 4, yy, f.on === true ? GREEN : f.on === false ? DIM : AMBER);
    });
  }
  text(ctx, sep(R.hint || 'Q/E TABS  ENTER CHOOSE  4 CLOSE'), x + 4, y + h - 9, DIM);
}

/**
 * The fire groups menu, a page of the right panel (opened from its FUNCTIONS tab): the group selected, `< A >` (the bumpers,
 * or a click on the arrows, step through them), and below it a row for each hardpoint: its number, size, where it is, the
 * weapon on it and the trigger it's on, `-` (neither), `1` (the right trigger) or `2` (the left); a hardpoint with nothing
 * on it reads EMPTY and has no setting. Then the utilities fitted, and how many groups there are.
 * F: { letter, index, count, rows: [{ kind: 'hp', n, size, where, weapon | null, set }, { kind: 'kit', name, set },
 * { kind: 'count', count, max }], hint }; ui: { sel }.
 */
export function drawFireGroups(ctx, F, ui) {
  const x = W - 4 - 214, y = 20, w = 214, h = PH;
  panel(ctx, x, y, w, h, 0.92);
  tabStrip(ctx, x + 4, y + 4, ['FUNCTIONS'], 0);
  text(ctx, '> FIRE GROUPS', x + 4 + textWidth('FUNCTIONS') + 8, y + 4, AMBER);
  hit('fgback', 0, x + 4, y + 3, textWidth('FUNCTIONS') + 4, 8);
  // the group: < A >, and where it stands
  const cx = x + 70, lw = textWidth('GROUP A');
  text(ctx, '<', cx - 12, y + 15, GREEN); hit('fgprev', 0, cx - 15, y + 13, 12, 9);
  text(ctx, `GROUP ${F.letter}`, cx, y + 15, WHITE);
  text(ctx, '>', cx + lw + 7, y + 15, GREEN); hit('fgnext', 0, cx + lw + 4, y + 13, 12, 9);
  const pos = `${F.index + 1} OF ${F.count}`;
  text(ctx, pos, x + w - textWidth(pos) - 4, y + 15, DIM);
  text(ctx, 'NO', x + 4, y + 25, DIM); text(ctx, 'SIZE', x + 16, y + 25, DIM); text(ctx, 'WHERE', x + 45, y + 25, DIM); text(ctx, 'WEAPON', x + 116, y + 25, DIM); text(ctx, 'TRIG', x + w - 4 - textWidth('TRIG'), y + 25, DIM);
  const SET = { P: ['1', GREEN], S: ['2', AMBER], '-': ['-', DIM] };
  listIn(ctx, x, y + 33, w, F.rows, ui, 12, (r, yy, on) => {
    if (r.kind === 'hp') {
      text(ctx, String(r.n), x + 4, yy, on ? WHITE : GREEN);
      text(ctx, r.size.toUpperCase(), x + 16, yy, on ? WHITE : [190, 205, 200]);
      text(ctx, cut(String(r.where).toUpperCase(), 17), x + 45, yy, on ? WHITE : [190, 205, 200]);
      text(ctx, r.weapon ? cut(r.weapon.toUpperCase(), 20) : 'EMPTY', x + 116, yy, r.weapon ? (on ? WHITE : [190, 205, 200]) : DIM);
    } else if (r.kind === 'kit') {
      text(ctx, '+', x + 4, yy, DIM);
      text(ctx, cut(r.name.toUpperCase(), 26), x + 16, yy, on ? WHITE : [190, 205, 200]);
    } else text(ctx, `FIRE GROUPS  ${r.count} OF ${r.max}  (LEFT, RIGHT: ADD, REMOVE)`, x + 4, yy, on ? WHITE : AMBER);
    if (r.set) { const [t, c] = SET[r.set] || SET['-']; text(ctx, `[${t}]`, x + w - 4 - textWidth('[1]'), yy, on ? WHITE : c); }
  });
  text(ctx, sep(F.hint), x + 4, y + h - 9, DIM);
}

// ───────── the comms panel (X+D-UP) and the role panel (X+D-DOWN), between the two side panels ─────────
export const ROLE_TABS = ['HELM', 'CREW', 'VEHICLES'];
/** The comms panel's tabs: the comms heard, and the message log (every line the HUD's message panel showed: src/flight/msglog.js). */
export const COMMS_TABS = ['COMMS', 'LOG'];
/**
 * The comms panel: the messages heard, oldest at the top, the newest at the foot (scrolled with the selection); its LOG tab, the message log the same way.
 * C: { log: [{ who, text, when (a clock string), col }], msgs: [{ text, when, col, n (times said) }], hint }; ui: { sel, tab }.
 */
export function drawComms(ctx, C, ui) {
  const w = 214, x = Math.round((W - w) / 2), y = 20, h = PH, tab = ui.tab === 1 ? 1 : 0;
  panel(ctx, x, y, w, h, 0.92);
  tabStrip(ctx, x + 4, y + 4, COMMS_TABS, tab);
  const list = tab === 1 ? C.msgs || [] : C.log;
  const t = `${list.length} ${tab === 1 ? 'LINE' : 'MESSAGE'}${list.length === 1 ? '' : 'S'}`;
  text(ctx, t, x + w - textWidth(t) - 4, y + 4, DIM);
  // each message wrapped, laid out as lines; the selection is a message, kept in view
  const lines = [];
  list.forEach((m, i) => {
    const head = tab === 1 ? `${m.when}` : `${m.when} ${m.who.toUpperCase()}:`, body = `${m.text.toUpperCase()}${m.n > 1 ? ` X${m.n}` : ''}`; // (the log: a line said again and again is one line, its count after it)
    wrap(`${head} ${body}`, 51).forEach((l, k) => lines.push({ i, l, head: k === 0 ? head : null, col: m.col, body: tab === 1 ? m.col : WHITE }));
  });
  const n = 15, sel = Math.max(0, Math.min(list.length - 1, ui.sel ?? list.length - 1));
  ui.sel = sel;
  const last = lines.reduce((a, l, j) => (l.i === sel ? j : a), 0);
  const top = Math.max(0, Math.min(lines.length - n, last - n + 2));
  lines.slice(top, top + n).forEach((l, k) => {
    const yy = y + 15 + k * 7;
    if (l.i === sel) rect(ctx, [40, 70, 60], x + 2, yy - 1, w - 4, 7, 0.6);
    if (l.head) { text(ctx, l.head, x + 4, yy, tab === 1 ? DIM : l.col); text(ctx, l.l.slice(l.head.length), x + 4 + textWidth(l.head), yy, l.body); }
    else text(ctx, l.l, x + 4, yy, l.body);
  });
  if (!list.length) text(ctx, tab === 1 ? 'NOTHING SAID YET' : 'NOTHING HEARD YET', x + 4, y + 16, DIM);
  text(ctx, sep(C.hint || 'UP/DOWN SCROLL  M CLOSE'), x + 4, y + h - 9, DIM);
}
/**
 * The role panel: the helm's duties (launch, a pad, the docking computer, the gear, the scoop), the crew and what
 * each does, the ship's vehicles and where they are. R: { helm: [{ id, label, value, on }], crew: [{ name, role, text,
 * where, share }], vehicles: [{ name, where, text }], hint }; ui: { tab, sel }.
 */
export function drawRole(ctx, R, ui) {
  const t = ui.tab || 0, w = 214, x = Math.round((W - w) / 2), y = 20, h = PH;
  panel(ctx, x, y, w, h, 0.92);
  tabStrip(ctx, x + 4, y + 4, ROLE_TABS, t);
  if (t === 0) {
    listIn(ctx, x, y + 16, w, R.helm, ui, 14, (f, yy, on) => {
      text(ctx, f.label.toUpperCase(), x + 4, yy, f.off ? DIM : on ? WHITE : [190, 205, 200]);
      const v = String(f.value).toUpperCase();
      text(ctx, v, x + w - textWidth(v) - 4, yy, f.on === true ? GREEN : f.on === false ? DIM : AMBER);
    });
  } else if (t === 1) {
    const it = listIn(ctx, x, y + 24, w, R.crew, ui, 9, (c, yy, on) => {
      text(ctx, cut(c.name.toUpperCase(), 22), x + 4, yy, on ? WHITE : GREEN);
      text(ctx, c.role.toUpperCase(), x + 100, yy, DIM);
      text(ctx, c.where.toUpperCase(), x + w - textWidth(c.where.toUpperCase()) - 4, yy, c.where === 'aboard' ? GREEN : AMBER);
    });
    text(ctx, `${R.crew.length} SIGNED ON · ${R.berths} BERTH${R.berths === 1 ? '' : 'S'} IN THIS SHIP`, x + 4, y + 14, AMBER);
    if (!R.crew.length) text(ctx, 'NO CREW: A STATION\'S LOUNGE HAS PEOPLE LOOKING FOR A BERTH', x + 4, y + 24, DIM);
    if (it) wrap(`${it.text} Share: ${it.share}% of what you earn.`.toUpperCase(), 52).slice(0, 3).forEach((l, i) => text(ctx, l, x + 4, y + h - 32 + i * 7, DIM));
  } else {
    const it = listIn(ctx, x, y + 16, w, R.vehicles, ui, 6, (v, yy, on) => {
      text(ctx, v.name.toUpperCase(), x + 4, yy, on ? WHITE : GREEN);
      text(ctx, v.where.toUpperCase(), x + w - textWidth(v.where.toUpperCase()) - 4, yy, v.out ? AMBER : DIM);
    });
    if (!R.vehicles.length) text(ctx, 'NO VEHICLE BAY IN THIS SHIP', x + 4, y + 16, DIM);
    if (it) wrap(it.text.toUpperCase(), 52).slice(0, 4).forEach((l, i) => text(ctx, l, x + 4, y + h - 39 + i * 7, DIM));
  }
  text(ctx, sep(R.hint || 'Q/E TABS  ENTER CHOOSE  SHIFT+C CLOSE'), x + 4, y + h - 9, DIM);
}

// ───────── the navigation list ─────────
/** entries: [{ id, name, kind, d (km) }], sorted; ui: { sel }; target: the targeted id; tabs: the left panel's, when it's in it. */
export function drawNav(ctx, entries, ui, target, credits, tabs = null) {
  const x = 4, y = 20, w = 214, rows = 15, h = 16 + rows * 7 + 12;
  panel(ctx, x, y, w, h, tabs ? 0.92 : 0.82);
  if (tabs) tabStrip(ctx, x + 4, y + 4, tabs, ui.tab || 0);
  else {
    text(ctx, 'NAVIGATION', x + 4, y + 4, GREEN);
    const cr = `CR ${Math.round(credits).toLocaleString('en-US')}`;
    text(ctx, cr, x + w - textWidth(cr) - 4, y + 4, AMBER);
  }
  ui.sel = Math.max(0, Math.min(entries.length - 1, ui.sel || 0));
  const top = keepTop(ui, rows, entries.length);
  for (let i = 0; i < rows && top + i < entries.length; i++) {
    const e = entries[top + i], yy = y + 14 + i * 7, on = top + i === ui.sel;
    if (on) rect(ctx, [40, 70, 60], x + 2, yy - 1, w - 4, 7, 0.9);
    hit('row', top + i, x + 2, yy - 1, w - 4, 7);
    const col = e.id === target ? AMBER : e.mission ? [240, 170, 110] : e.kind === 'ship' ? [170, 200, 230] : WHITE;
    text(ctx, `${e.id === target ? '>' : ' '}${cut(e.name.toUpperCase(), 21)}`, x + 3, yy, col);
    if (e.bm) ribbon(ctx, x + 90, yy);
    text(ctx, cut(e.kind.toUpperCase(), 10), x + 96, yy, DIM);
    const d = fmtDist(e.d);
    text(ctx, d, x + w - textWidth(d) - 4, yy, on ? WHITE : DIM);
  }
  if (!entries.length) text(ctx, 'NOTHING IN RANGE', x + 6, y + 16, DIM);
  text(ctx, sep(ui.hint || 'UP/DOWN SELECT  ENTER TARGET  SHIFT+B MARK  1 CLOSE'), x + 4, y + h - 9, DIM);
}

// ───────── the system map ─────────
// ───────── the galaxy map: the stars round you, for a hyperspace jump ─────────
/**
 * gal: { here: { name, pos }, stars: [{ id, name, pos, color, d (ly), fuel (of a tank), reach, lines: [...] }], range (ly), fuel (of a tank) }
 * ui: { sel }. Seen from above the galactic plane; each star's height above or below it a stalk.
 */
/**
 * The galaxy map, in 3D over a plane: a grid through the point the camera
 * turns round (`ui.cam`: focus, yaw, pitch, dist in ly), every star on a stem
 * down to it (green above, red below), your drive's reach and your fuel's as
 * rings round you, the jump target, the picked star. Stars' screen points are
 * left on them (`s.at`) for picking.
 */
/** The major factions' colors, for their stars' auras and their regions on the map. */
export const FACTION_C = FACTION_COLORS;
/** How near the sight (UI units) a star's stem foot is to be the one the sight snaps to and A picks (a click: the star itself too). */
export const MAP_PICK_R = 12;
/** The depth (ly) where the card's map cuts a line that runs behind its camera (proj takes points from 0.3 ly in front of it). */
export const NEAR_CUT = 0.35;
/**
 * The galaxy map's sight, lying flat in the grid (parallel to it, square to its lines): a ring on the grid under what
 * the camera turns round, and over a star's stem foot (the one A picks) it splits as the system map's cursor does
 * (sysmap.js drawMapCursor), its four arcs sliding out and bending into four corner brackets round the point where the
 * star's stem meets the grid, foreshortened with it. P: its middle (ly; the plane it lies in is P's height, the
 * grid's); R: the ring's radius, S: the brackets' half-size (ly); k: 0 the ring, 1 the brackets.
 */
export function flatSight(ctx, proj, P, R, S, k, col, a = 1) {
  const L = S * 0.42, N = 12, e = k * k * (3 - 2 * k);
  for (const [dx, dy] of [[1, -1], [-1, -1], [-1, 1], [1, 1]]) {
    const a0 = Math.atan2(dy * 0.22, dx), a1 = Math.atan2(dy, dx * 0.22);
    let last = null;
    for (let i = 0; i <= N; i++) {
      const u = i / N, ang = a0 + (a1 - a0) * u, ring = [Math.cos(ang) * R, Math.sin(ang) * R];
      const br = u < 0.5 ? [dx * (S - L + (u / 0.5) * L), dy * S] : [dx * S, dy * (S - ((u - 0.5) / 0.5) * L)];
      const q = proj([P[0] + ring[0] + (br[0] - ring[0]) * e, P[1] + ring[1] + (br[1] - ring[1]) * e, P[2]]);
      if (q && last) line(ctx, col, last.x, last.y, q.x, q.y, a);
      last = q;
    }
  }
}
/**
 * The sight's state from frame to frame (kept on the map's camera): what it's over, its middle eased there and its
 * split (k) eased in and out. over: the star whose stem foot it's on, or null (then the sight's on the grid at P0).
 * It never leaves the grid (z0, the grid's height this frame): over a star it closes on the star's stem foot, not on
 * the star, and from one place to the next it slides along the grid. Returns { P, k }.
 */
export function sightStep(cam, over, P0, z0, now) {
  const dt = cam.sightT == null ? 1 : Math.min(0.1, Math.max(0, (now - cam.sightT) / 1000));
  cam.sightT = now;
  const want = over ? [over.pos[0], over.pos[1]] : [P0[0], P0[1]], kk = Math.min(1, dt * 10);
  if (!cam.sightP || Math.hypot(cam.sightP[0] - want[0], cam.sightP[1] - want[1]) > Math.max(30, cam.dist)) cam.sightP = want.slice(); // (far off, or the first frame: there at once)
  cam.sightP = [cam.sightP[0] + (want[0] - cam.sightP[0]) * kk, cam.sightP[1] + (want[1] - cam.sightP[1]) * kk, z0];
  cam.sightK = (cam.sightK || 0) + ((over ? 1 : 0) - (cam.sightK || 0)) * Math.min(1, dt * 8);
  return { P: cam.sightP, k: cam.sightK };
}
export function drawGalaxy(ctx, gal, ui, jumpTo, hints = null, size = null) {
  // (size: the whole UI layer's, in its units: a smaller UI shows more of the galaxy, the zoom the same, the window the screen)
  const W = size ? size.w : W0, H = size ? size.h : H0, SX = W - 320;
  // the geometry on the card (stage 2): gx the frame's passes, or null for the processor; G is what the geometry is drawn into (the card's
  // recorder, which takes the same calls as the context, or the context), flush() puts a pass on the picture where the 2D drawing resumes
  const gx = geoPath(liveRenderer(), { geo: geoStats.forceGpu == null ? undefined : geoStats.forceGpu }) === 'gpu' ? beginGeoFrame(Math.round(W), Math.round(H), (ctx.getTransform && ctx.getTransform().a) || 1, { finish: geoStats.finish }) : null;
  const G = gx ? gx.rec : ctx, flush = () => { if (gx) gx.flush(ctx, gx.rec); };
  // stage 3 (docs/galaxy-map/gpu-stage3.md): on the real card the frame is the whole map (full). Its backdrop is the frame's clear, the
  // galaxy's own picture and the regions are drawn by the card, and T, what goes over everything (the grid's labels, the emblems, the names,
  // the sight, the panels and their text), is recorded too (gx.top) and laid last; the one drawImage at the end puts the whole map on the
  // UI layer. Else (the processor, or a stand-in card that draws each pass on the spot) T is ctx and the drawing is in the picture's own order.
  const full = !!(gx && gx.full), T = full ? gx.top : ctx, WIN = [0, 18, W - 108, H - 36];
  if (!full) { if (size) rect(ctx, [2, 3, 7], 0, 0, W, H, 0.95); else backdrop(ctx, [2, 3, 7], 0.95); }
  else { gx.clipTo(WIN); gx.win = WIN; gx.bare = !size; }
  setStarBudget(gx ? STAR_BUDGET_GPU : STAR_BUDGET_CPU);
  geoStats.gpu = !!gx; geoStats.full = full; if (!gx) Object.assign(geoStats, { composites: 0, uploads: 0, draws: 0, skipped: 0, pictures: 0 });
  const MW = W - 108, cx = Math.round(MW / 2), cy = Math.round(H / 2) + 6, FOC = 184;
  // (gal.mw: the camera round its target, the picked star (view.target), the grid 1 ly under it relaxing to the galactic
  // plane zoomed out)
  const cam = ui.cam, M = gal.mw, z0 = M.planeZ;
  const o = [Math.cos(cam.pitch) * Math.sin(cam.yaw), -Math.cos(cam.pitch) * Math.cos(cam.yaw), Math.sin(cam.pitch)];
  const C = M.view.target.map((v, i) => v + o[i] * cam.dist), f = o.map((v) => -v);
  const r = (() => { const x = [f[1], -f[0], 0], l = Math.hypot(x[0], x[1]) || 1; return [x[0] / l, x[1] / l, 0]; })();
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  // (stage 4: the same numbers, worked out without a scratch array for every point: the map projects its 12,000 stars and their feet each frame)
  const C0 = C[0], C1 = C[1], C2 = C[2], f0 = f[0], f1 = f[1], f2 = f[2], r0 = r[0], r1 = r[1], r2 = r[2], u0 = u[0], u1 = u[1], u2 = u[2];
  const projXYZ = (x, y, zz) => { const d0 = x - C0, d1 = y - C1, d2 = zz - C2, z = d0 * f0 + d1 * f1 + d2 * f2; if (z < 0.3) return null; return { x: cx + (FOC * (d0 * r0 + d1 * r1 + d2 * r2)) / z, y: cy - (FOC * (d0 * u0 + d1 * u1 + d2 * u2)) / z, z }; };
  const proj = (p) => projXYZ(p[0], p[1], p[2]);
  proj.xyz = projXYZ; // (galmw.js drawMwStars: a star's foot on the plane without an array made for it)
  proj.cam = { C0, C1, C2, f0, f1, f2, r0, r1, r2, u0, u1, u2, cx, cy, FOC }; // (stage 5: the same numbers for galmw.js drawMwStars' inline projection and the card's star deck)
  const seg = (a, b, c, al = 1) => {
    let p = proj(a), q = proj(b);
    if (full && !p !== !q) { // (on the card, stage 3: a line running behind the camera is cut where it leaves the view instead of dropped, so a route or a figure close in stays drawn)
      const depth = (v) => (v[0] - C[0]) * f[0] + (v[1] - C[1]) * f[1] + (v[2] - C[2]) * f[2], za = depth(a), zb = depth(b), t = (NEAR_CUT - za) / (zb - za);
      const m = proj(a.map((v, i) => v + (b[i] - v) * t));
      if (!p) p = m; else q = m;
    }
    if (p && q) line(G, c, p.x, p.y, q.x, q.y, al);
  };
  const path = (pts, c, al) => { for (let i = 0; i + 1 < pts.length; i++) seg(pts[i], pts[i + 1], c, al); };
  ctx.save(); ctx.beginPath(); ctx.rect(0, 18, MW, H - 36); ctx.clip();
  // the plane's grid: powers of ten, cross-faded with the zoom; its major lines' coordinates along the edges below
  const gridLines = [];
  const show = gal.show || {}, showGrid = show.grid !== false; // (the DISPLAY panel's switches: the grid, region names, constellations, the route, the marks)
  let gridLabelA = 1;
  if (showGrid) { const gl = drawMwGrid(G, M.view, z0, proj, 0.3, !!gx); gridLines.push(...gl); gridLabelA = gl.labelA ?? 1; } // (!!gx: the card's grid, galview.js gridTiersCard)
  if (show.sectors !== false) drawMwSectors(G, M.view, z0, proj, 0.3, !!gx); // (the sector boundaries, faint on the grid plane: both paths, G being the card's recorder under GPU)
  flush(); // (the grid on the picture, before its labels)
  // each line's coordinate on the plane, where it runs out of the view: lines running up the screen at its foot, lines
  // running across it at its left edge, like a chart's axes (none over another)
  {
    const X0 = 2, X1 = MW - 3, Y0 = 21, Y1 = H - 21, gBoxes = [];
    // where a screen segment leaves the box through an edge (Liang-Barsky): its point there, or null
    const exitAt = (p, q, edge) => {
      let t0 = 0, t1 = 1;
      const dx = q.x - p.x, dy = q.y - p.y;
      for (const [pp, qq] of [[-dx, p.x - X0], [dx, X1 - p.x], [-dy, p.y - Y0], [dy, Y1 - p.y]]) {
        if (pp === 0) { if (qq < 0) return null; continue; }
        const r = qq / pp;
        if (pp < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
      }
      for (const t of [t0, t1]) {
        const x = p.x + dx * t, y = p.y + dy * t;
        if (edge === 'foot' ? Math.abs(y - Y1) < 0.01 : Math.abs(x - X0) < 0.01) return { x, y };
      }
      return null;
    };
    for (const L of gridLines) {
      const qs = L.pts.map(proj);
      let at = null, upward = null;
      let atI = -1;
      for (let i = 0; i + 1 < qs.length && !at; i++) {
        const p = qs[i], q = qs[i + 1];
        if (!p || !q) continue;
        if (upward === null) upward = Math.abs(q.y - p.y) > Math.abs(q.x - p.x);
        at = exitAt(p, q, upward ? 'foot' : 'left'); atI = i;
      }
      if (!at) continue;
      // (on the card, the label fades with its set (one set at a time at the middle zooms) and with its line, by the distance from the focus where it leaves the view)
      let la = gridLabelA;
      if (gx) {
        const p = qs[atI], q = qs[atI + 1], d2 = (q.x - p.x) ** 2 + (q.y - p.y) ** 2, t = d2 > 0 ? ((at.x - p.x) * (q.x - p.x) + (at.y - p.y) * (q.y - p.y)) / d2 : 0;
        const A = L.pts[atI], B = L.pts[atI + 1], ex = A[0] + (B[0] - A[0]) * t - M.view.center[0], ey = A[1] + (B[1] - A[1]) * t - M.view.center[1];
        la *= gridFocusFade(cam.dist, Math.hypot(ex, ey));
      }
      if (la < 0.08) continue;
      const tw = textWidth(L.label), bx = upward ? Math.round(at.x - tw / 2) : X0 + 1, by = upward ? Y1 - 7 : Math.round(at.y - 7);
      const box = [bx - 1, by - 1, tw + 2, 7];
      if (bx < 1 || bx + tw > MW - 2 || gBoxes.some((o) => box[0] < o[0] + o[2] + 2 && box[0] + box[2] + 2 > o[0] && box[1] < o[1] + o[3] && box[1] + box[3] > o[1])) continue;
      gBoxes.push(box);
      rect(T, [2, 3, 7], box[0], box[1], box[2], box[3], 0.6 * la);
      text(T, L.label, bx, by, [80, 140, 120], 0.9 * la);
    }
  }
  // the jump lanes: the hops between neighboring stars, faint; brighter where they meet the picked star
  const selStar = gal.stars[ui.sel];
  // the whole galaxy's picture with the tier's stars in it, their stems, rings and the lanes
  drawMwLayer(ctx, gal, ui, jumpTo, proj, z0, gx);
  // the constellations: lines between the real stars of each figure, in 3D, faint (more so from afar, where they are the map's shapes)
  const figures = show.constellations !== false ? constellations() : [];
  for (const c of figures) for (const [a, b] of c.segs) seg(a, b, [110, 150, 230], 0.4);
  // the route to the picked star as the route settings would plot it, thin, until it's plotted
  if (gal.preview && gal.preview.stops.length && show.navRoute !== false) {
    let prev = gal.here.pos;
    for (const st of gal.preview.stops) {
      seg(prev, st.pos, [120, 220, 230], 0.6);
      const q = proj(st.pos);
      if (q) rect(G, [120, 220, 230], Math.round(q.x), Math.round(q.y), 1, 1, 0.9);
      prev = st.pos;
    }
  }
  flush(); // (the constellations and the preview, before the regions)
  drawMwRegions(full ? G : ctx, gal, ui, proj); // (on the card, the regions' discs are instances: galmw.js)
  // your reach and your fuel's, as rings round where you are, level with you
  const here = gal.here.pos;
  for (const [rad, c] of [[gal.range, [50, 110, 80]], [gal.fuelRange, [150, 120, 60]]]) if (rad > 0) path(Array.from({ length: 65 }, (_, i) => [here[0] + rad * Math.cos((i / 64) * Math.PI * 2), here[1] + rad * Math.sin((i / 64) * Math.PI * 2), here[2]]), c, 0.6);
  flush(); // (the rings, before the bubbles)
  // the stars, each on its stem down (or up) to the plane
  const sel = gal.stars[ui.sel];
  const realV = !!gal.realistic; // (the realistic view: no faction rings, each star a glint in its own light's color)
  const stemR = gal.stemR == null ? STEM_RADIUS_DEFAULT : gal.stemR;
  // a system's size on the screen (px), for the marks round it: the star's own as drawMwStars left it, else worked out the same way for a place that isn't among the drawn stars
  const sizeK = gal.sysSize == null ? SIZE_DEFAULT : gal.sysSize, popK = gal.popScale == null ? POP_SCALE_DEFAULT : gal.popScale, byIdMap = { m: null }, byId = { get: (id) => (byIdMap.m || (byIdMap.m = starsById(gal))).get(id) }; // (the route's stops and where you are only: made when first asked)
  const radiusAt = (id, q, inhabited = false) => { const s = byId.get(id); const rp = starRpx(s); if (rp) return rp; return q ? screenRadius(systemRadius({ inhabited, cls: s ? s.cls : undefined, raw: s ? s.raw : undefined, pop: s ? s.pop : 0 }, realV, null, popK), q.z, sizeK).r : 0.5; };
  // the faction bubbles, behind everything else (settled systems, you among them)
  const bStars = gal.bubbles !== false ? gal.mwBub || bubbleStars(gal, M) : null; // (once a frame: the bubbles' spheres and the emblems both take them; stage 5: gathered in galmw.js drawMwStars' pass)
  if (gal.bubbles !== false) {
    const set = bubbleSet(gal, M, bStars, gal.here && gal.here.id != null ? byId.get(gal.here.id) != null : null); // (stage 5: the last frame's set while it stands)
    const drawTerritory = territoryOf(gal.territory) === 'haze' ? (...a) => drawHaze(...a, {}, { frame: frameNow, renderer: liveRenderer(), pathOf: bubblePath, stats: bubbleStats }) : drawBubbles; // (the setting: haze, or the bubbles as they were)
    frameNow = gx; try { drawTerritory(ctx, set, { C, f, r, u, cx, cy, foc: FOC }, Math.round(W), Math.round(H), gal.t != null ? gal.t : (typeof performance !== 'undefined' ? performance.now() / 1000 : 0), { x0: 0, y0: 18, x1: Math.floor(MW), y1: Math.floor(H - 18) }); } finally { frameNow = null; }
  }
  // a stem from a star's place down (or up) to the grid: thin and faint, close to the grid's color, fading out before the star
  const stemLine = (a, b, c, al) => { const p = proj(a), q = proj(b); if (p && q) strokeStem(G, p, q, c, al); };
  // each settled system's emblem, with the bubbles (sized with the zoom, up and left of its star: clear of the name at its right and the stem)
  if (gal.bubbles !== false) drawSystemEmblems(T, bStars.filter((s) => s.at), (s) => [s.at[0], s.at[1], proj(s.pos)], FOC, [cx, cy], { w: MW, top: 18, h: H - 18 });
  // bookmarked systems: a ribbon over each (loaded or not, near or far)
  const marked = new Map(show.bookmarks === false ? [] : (gal.marks || []).map((m) => [m.sys, m]));
  const atStars = gal.mwAt || gal.stars; // (the stars drawn this frame, in the stars' order: drawMwStars' list; the names and marks below look only at drawn ones)
  for (const s of atStars) s.mark = marked.has(s.id);
  for (const m of marked.values()) {
    const q = proj(m.pos);
    m.at = q && q.x > -4 && q.x < MW + 4 && q.y > 14 && q.y < H ? [q.x, q.y] : null;
    if (!m.at) continue;
    ribbon(T, q.x - 1, q.y - 8, BOOKMARK_C, m.own ? 1 : 0.6);
  }
  // the active missions' destinations (a diamond of amber round the system) and where your ships are kept, docked or stored (a little ship of cyan under it)
  const flagged = new Set(), onMap = (q) => q && q.x > -4 && q.x < MW + 4 && q.y > 14 && q.y < H;
  if (show.missions !== false) for (const m of gal.missionMarks || []) {
    const q = proj(m.pos);
    if (!onMap(q)) continue;
    flagged.add(m.sys);
    for (let i = -4; i <= 4; i++) { const j = 4 - Math.abs(i); px(T, [255, 175, 60], q.x + i, q.y + j, 0.9); if (j) px(T, [255, 175, 60], q.x + i, q.y - j, 0.9); }
  }
  if (show.ships !== false) for (const m of gal.shipMarks || []) {
    const q = proj(m.pos);
    if (!onMap(q)) continue;
    flagged.add(m.sys);
    for (const [dx, dy] of [[0, 0], [-1, 1], [0, 1], [1, 1], [-2, 2], [-1, 2], [0, 2], [1, 2], [2, 2]]) px(T, [110, 220, 255], Math.round(q.x) + dx, Math.round(q.y) + 6 + dy, 0.95);
  }
  for (const s of atStars) s.flag = flagged.has(s.id);
  // the plotted route, from where it was plotted: the jumps made gray and dashed behind you; the rest solid where the
  // tank (as it is now) covers it, dashed past where the fuel runs out; the stops, the scoopable ones marked
  if (gal.route) {
    let prev = gal.route.from ? gal.route.from.pos : here;
    const dash = (a, b, c, al) => { for (let k = 0; k < 8; k += 2) seg(a.map((v, i) => v + (b[i] - v) * (k / 8)), a.map((v, i) => v + (b[i] - v) * ((k + 1) / 8)), c, al); };
    gal.route.stops.forEach((st) => {
      if (st.done ? show.prevRoute === false : show.navRoute === false) { prev = st.pos; return; } // (the DISPLAY panel's: the path behind you, the way ahead)
      if (st.done) dash(prev, st.pos, [150, 150, 150], 0.6);
      else if (st.fueled) seg(prev, st.pos, [240, 190, 90], 0.9);
      else dash(prev, st.pos, [230, 120, 80], 0.85);
      const q = proj(st.pos);
      if (q) { const c = st.done ? [150, 150, 150] : st.fueled ? [240, 190, 90] : [230, 120, 80], rp = radiusAt(st.id, q); if (rp > 2) { for (let i = 0; i < 16; i++) { const an = (i / 16) * Math.PI * 2; px(G, c, q.x + Math.cos(an) * (rp + 1.5), q.y + Math.sin(an) * (rp + 1.5), st.done ? 0.6 : 0.9); } } else rect(G, c, Math.round(q.x) - 1, Math.round(q.y) - 1, 3, 3, st.done ? 0.6 : 0.9); if (st.scoop && !st.done) px(G, [120, 220, 255], q.x, q.y + 3); }
      prev = st.pos;
    });
  }
  // where you are, the jump, the pick
  // (the system you're in is hidden like any other when the filter or the mode hides it: no stem, dot, name or bubble; the route's line still starts there)
  const hereOn = gal.hereShown !== false, HC = gal.here.mcolor || GREEN; // (HC: its dot in the map mode's color: cyan in Visited, where you are)
  const hq = hereOn ? proj(here) : null;
  // where you are, on its stem to the plane like every star, its foot ringed on the grid
  if (hereOn) {
    const above = here[2] >= z0, c = above ? [110, 230, 160] : [230, 130, 100];
    stemLine(here, [here[0], here[1], z0], c, 0.75);
    const foot = proj([here[0], here[1], z0]);
    if (foot) { drawFooting(G, { x: foot.x, y: foot.y, ex: [2.5, 0], ey: [0, 1.4] }, [1], c, 0.9); px(G, c, foot.x, foot.y, 0.9); } // (yours, fine like the rest: a ring of dots with a transparent fill)
  }
  if (hq) { const ho = Math.max(3, Math.ceil(radiusAt(gal.here.id, hq, true) + 2)); rect(G, HC, hq.x - 1, hq.y - 1, 3, 3); for (const [dx, dy] of [[-ho, 0], [ho, 0], [0, -ho], [0, ho]]) px(G, HC, hq.x + dx, hq.y + dy); } // (the cross grows with the star)
  const J = jumpTo && gal.stars.find((s) => s.id === jumpTo.id);
  if (J && J.at) { const jo = Math.max(3, Math.ceil((starRpx(J) || 0.5) + 2)); seg(here, J.pos, [140, 120, 70], 0.7); for (const [dx, dy] of [[-jo, 0], [jo, 0], [0, -jo], [0, jo]]) px(G, AMBER, J.at[0] + dx, J.at[1] + dy); }
  flush(); // (the route, where you are and the jump, before the sight's own place and the names)
  // the sight's own place: on the grid right under what the camera turns round (so, once the camera's on the picked
  // star, on that star's stem foot); it snaps to the star whose stem foot is within MAP_PICK_R of it on the screen, the
  // one A picks, never to a star by its dot up (or down) off the grid
  const T0 = M.view.target, sightC = [T0[0], T0[1], z0], scq = proj(sightC);
  gal.center = scq ? [scq.x, scq.y] : [cx, cy]; // (where A picks)
  const over = gal.mwOverAt && gal.mwOverAt[0] === gal.center[0] && gal.mwOverAt[1] === gal.center[1] ? gal.mwOver : pickAt(gal.mwFoot || gal.stars, gal.center[0], gal.center[1], MAP_PICK_R); // (stage 5: found in galmw.js drawMwStars' pass, the same rule and order; else the stars with a foot this frame, in order: the same pick as over all of them)
  gal.over = over;
  // (the sight's brackets round the pick's foot, close under the star: its name clear of them)
  const selSighted = !!sel && over === sel && (cam.sightK || 0) > 0.5 && !!sel.at && !!sel.foot && Math.abs(sel.foot[1] - sel.at[1]) < 12;
  // names: the pick and the jump first, then inhabited stars in reach nearest the middle, none over another
  // (yours first: your own system's name under the ship's rule, beside its dot, and the others' clear of it)
  const boxes = [], keepClear = []; let hereBox = null;
  if (hq) {
    const label = gal.here.name.toUpperCase(), g = hereGlyph(textWidth(label)), [gx, gy] = hereGlyphAt(hq.x, hq.y, g, here[2] >= z0, { w: MW, h: H, top: 14 });
    rect(T, [2, 3, 7], gx + g.text[0] - 1, gy - 1, g.w - g.text[0], 8, 0.55); // (a dark plate behind the name, so the stars and the grid don't cut it)
    text(T, label, gx + g.text[0], gy + g.text[1], GREEN);
    for (const [dx, dy] of g.shadow) px(T, [25, 70, 52], gx + dx, gy + dy, 0.9);
    for (const [dx, dy] of g.rule) px(T, GREEN, gx + dx, gy + dy, 0.9);
    for (const [dx, dy] of g.icon) px(T, GREEN, gx + dx, gy + dy);
    hereBox = [gx - 1, gy - 1, g.w + 1, g.h + 1]; boxes.push(hereBox); keepClear.push(hereBox);
  }
  const free = (b) => !boxes.some((o) => b[0] < o[0] + o[2] && b[0] + b[2] > o[0] && b[1] < o[1] + o[3] && b[1] + b[3] > o[1]);
  // (nearest the middle of the view first, where the camera's looking; an inhabited one a little ahead of the rest)
  // (stage 5: a name shown last frame a little ahead of the rest, NAME_HOLD units, so the names don't trade places at every step of a turn or a pan;
  // a still map shows the same names either way)
  const mid = (s) => Math.hypot(s.at[0] - cx, s.at[1] - cy) - (s.inhabited ? 20 : 0) - (NAMED.has(s) ? NAME_HOLD : 0);
  // (a star's name where the spec writes them, by how far in that it is; the landmarks' zoomed out)
  const lmA = landmarkAlpha(cam.dist), landmark = (s) => s.id === 'real:sol' || s.id === 'real:sagittarius-a';
  // (the realistic view names the stars as the standard one does; NAMES off keeps only the pick's, the jump's, the route's stops' and the bookmarks')
  const onRoute = new Set(realV && gal.route ? gal.route.stops.map((x) => x.id) : []);
  const realStar = (s) => !!(s.raw && s.raw.real);
  const nameA = (s) => nameAlpha({ sel: s === sel, jump: s === J, mark: s.mark || s.flag, onRoute: onRoute.has(s.id), landmark: landmark(s), real: realStar(s), labelA: s.labelA, vis: s.vis }, { names: gal.names !== false, mw: true, lmA, realistic: realV });
  // (zoomed out on the Milky Way, the landmarks first: Sol, Sagittarius A*, the settled regions and the arms, and the
  // pick's name (in the side panel too) only where it's clear of them)
  const lmFirst = lmA > 0.5;
  const named = atStars.filter((s) => s.at && s.name && s.id !== gal.here.id && !s.hidden && nameA(s) > 0.03 && (s.at[1] > 24 || s === sel || s === J))
    .sort((a, b) => (lmFirst ? landmark(b) - landmark(a) : 0) || (b === sel) - (a === sel) || (b === J) - (a === J) || (b.mark - a.mark) || mid(a) - mid(b));
  if (lmFirst) drawMwMarks(T, gal, ui, proj, boxes);
  let shown = 0;
  // how far right of its dot a star's own marks reach (px): its glint or dot, the settled mark's ring; the pick's ring, and the sight's brackets
  // when they close round it. The name starts a constant gap (a couple of pixels) past that, at every zoom.
  const NAME_GAP = 3;
  const markExt = (s) => {
    let e = 1;
    const rp = starRpx(s) || 0.5; // (its drawn radius: the glint's disc, the dot's, grown with the star)
    if (realV) { const q = proj(s.pos), g = starLook(s, q ? q.z : 0); e = Math.max(rp, Math.floor(rp) + g.n) + 1; }
    else if (s.inhabited) e = ({ dots: 4, slow: 4, ring: 4, halo: 5, station: 7 }[gal.marker || 'foot'] || 2) + Math.max(0, rp - 1);
    else e = Math.max(1, rp + 0.5);
    if (s === sel) {
      e = Math.max(e, selRingRadius(rp) + 0.5); // (the pick's ring, 3.5 out, or past a bigger star's edge)
      if (selSighted) {
        const fq = proj([s.pos[0], s.pos[1], z0]), sS = fq ? (8 * fq.z) / FOC : 0; // (the sight's brackets: 8 units half-width on the grid, round its foot)
        for (const [a, c] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const q = proj([s.pos[0] + a * sS, s.pos[1] + c * sS, z0]); if (q) e = Math.max(e, q.x - s.at[0] + 1); }
      }
    }
    return Math.ceil(e);
  };
  const namedNow = new WeakSet();
  for (const s of named) {
    const isSel = s === sel, isJump = s === J, label = s.name.toUpperCase(), b = [s.at[0] + markExt(s) + NAME_GAP, s.at[1] - 3, textWidth(label.replace(/\*$/, '')) + (label.endsWith('*') ? 5 : 1), 7];
    // (the pick's and the jump's names go on whatever else is there, but not over yours: clear of the mark of where you are)
    if ((isSel || isJump) && hereBox && b[0] < hereBox[0] + hereBox[2] && b[0] + b[2] > hereBox[0] && b[1] < hereBox[1] + hereBox[3] && b[1] + b[3] > hereBox[1]) b[1] = hereBox[1] + hereBox[3] + 1;
    if (s === over || isSel) keepClear.push(b); // (the sight's own star's name, and the pick's: the movement arrows keep off them)
    if ((lmFirst || (!isSel && !isJump)) && (shown >= 18 || !free(b))) continue;
    boxes.push(b); shown++; namedNow.add(s);
    textStar(T, label, b[0], b[1] + 1, isSel ? WHITE : isJump ? AMBER : s.mark ? BOOKMARK_C : landmark(s) && !(s.labelA > 0.5) ? LANDMARK_C : s.inhabited ? [110, 140, 125] : [80, 95, 90], nameA(s));
  }
  NAMED = namedNow;
  if (!lmFirst) drawMwMarks(T, gal, ui, proj, boxes);
  if (show.sectorNames !== false) drawMwSectorNames(T, ui, M.view, z0, proj, boxes, 14, !!gx); // (the sectors' names at their centers, clear of the names above)
  // the constellations' names, at the middle of each figure, where there's room (zoomed out enough to see a figure whole)
  if (figures.length && cam.dist > 60) for (const c of figures) {
    const mid3 = [0, 1, 2].map((i) => c.stars.reduce((a, st) => a + st.pos[i], 0) / c.stars.length), q = proj(mid3), label = c.name.toUpperCase();
    if (!q || !(q.x > 8 && q.x < MW - 8 && q.y > 24 && q.y < H - 22)) continue;
    const ends = [proj(c.stars[0].pos), proj(c.stars[c.stars.length - 1].pos)];
    if (!ends[0] || !ends[1] || Math.hypot(ends[0].x - ends[1].x, ends[0].y - ends[1].y) < 18) continue; // (a figure too small to read has no name)
    const b = [Math.round(q.x - textWidth(label) / 2), Math.round(q.y) + 3, textWidth(label) + 1, 7];
    if (!free(b)) continue;
    boxes.push(b);
    text(T, label, b[0], b[1] + 1, [110, 150, 230], 0.65);
  }
  // bookmarked systems with no star drawn for them (out of the loaded stars, or the map zoomed far out): their names by the ribbon
  const drawnIds = marked.size ? new Set(atStars.filter((s) => s.at).map((s) => s.id)) : null;
  for (const m of marked.values()) {
    if (!m.at || drawnIds.has(m.sys)) continue;
    const label = String(m.name).toUpperCase(), b = [m.at[0] + 4, m.at[1] - 3, textWidth(label) + 1, 7];
    if (!free(b)) continue;
    boxes.push(b);
    text(T, label, b[0], b[1] + 1, BOOKMARK_C, 0.85);
  }
  // the sight, flat in the grid: a ring under what the camera turns round, splitting over a star's stem foot into
  // brackets round the foot, on the grid, foreshortened with it (never up or down at the star's height); while it's
  // round the picked star's foot, its brackets are the selector, the star above (or below) it lit on its stem
  // (the pick gets its one stem to the grid wherever it is, at any zoom, and so does the system you're in above; the star under the sight only brightens one that has a stem, within the radius at this zoom)
  for (const s of new Set([sel, over])) if (s && s.foot && (s === sel || stemReach(s.pos, M.view.center, z0, stemR, cam.dist) > 0.05)) stemLine(s.pos, [s.pos[0], s.pos[1], z0], s.pos[2] >= z0 ? [110, 230, 160] : [230, 130, 100], s === sel ? 0.55 : 0.35);
  flush(); // (the pick's and the sight's stems, under the sight)
  const { P: sP, k: sK } = sightStep(cam, over, sightC, z0, typeof performance !== 'undefined' ? performance.now() : Date.now());
  const sq = proj(sP), sd = sq ? sq.z : cam.dist, sR = (5 * sd) / FOC, sS = (8 * sd) / FOC; // (about 5 and 8 units across at its own depth)
  flatSight(T, proj, sP, sR, sS, sK, mix([120, 140, 130], WHITE, sK), 0.55 + 0.4 * sK);
  if (sK < 0.6 && sq) px(T, [120, 140, 130], Math.round(sq.x), Math.round(sq.y), 0.8 * (1 - sK / 0.6)); // (its middle, where A picks, while it's a ring)
  // the movement-mode arrows round it (four on the grid, or two up and down), above the stems and below the panels, clear of the sight's own star's name
  const aA = arrowStep(ui.arrows || (ui.arrows = {}), ui.vert, typeof performance !== 'undefined' ? performance.now() : Date.now());
  if (aA > 0.01 && sq) {
    const aCol = mix([120, 140, 130], WHITE, sK);
    G.save(); G.lineWidth = 0.5; G.lineCap = 'butt';
    for (const ar of arrowShapes(proj, sP, !!ui.vert, sS, FOC / sd)) {
      if (keepClear.some((b) => arrowHits(ar, b))) continue;
      const ac = arrowColor(ar.name, aCol), rg = `rgba(${Math.round(ac[0])},${Math.round(ac[1])},${Math.round(ac[2])},`; // (+X light red, +Y light green, the rest the sight's)
      // (fine strokes as the stems': the shaft fades out toward the sight, the small head stays bright)
      for (const [x0, y0, x1, y1, k] of arrowShaft(ar)) { G.strokeStyle = `${rg}${(aA * 0.9 * k).toFixed(3)})`; G.beginPath(); G.moveTo(x0, y0); G.lineTo(x1, y1); G.stroke(); }
      G.strokeStyle = `${rg}${(aA * 0.9).toFixed(3)})`; G.beginPath();
      for (const w of ar.wings) { G.moveTo(w.x, w.y); G.lineTo(ar.tip.x, ar.tip.y); }
      G.stroke();
    }
    G.restore();
    flush();
  }
  const geoDone = () => { const st = gx.stats; Object.assign(geoStats, { ms: st.ms, passes: st.passes, instances: st.instances, replayed: st.replayed, composites: st.composites || 0, uploads: st.uploads || 0, draws: st.draws || 0, skipped: st.skipped || 0, pictures: st.pictures || 0 }); gx.end(); };
  if (gx && !full) geoDone(); // (a stand-in's passes were drawn on the spot; the whole map's frame is laid at the end)
  const onSel = !!sel && over === sel && sK > 0.5;
  // (the pick up (or down) at its own height: a small ring round its dot, not brackets, which are the sight's on the grid)
  if (sel && sel.at && !(onSel && sel.foot && Math.hypot(sel.foot[0] - sel.at[0], sel.foot[1] - sel.at[1]) < 4)) { const sr = selRingRadius(starRpx(sel) || 0.5), n = Math.max(12, Math.round(sr * 3.4)); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; px(T, WHITE, sel.at[0] + Math.cos(a) * sr, sel.at[1] + Math.sin(a) * sr, 0.85); } }
  // holding to plot (or clear) the route: a ring filling as it's held, round the sight just past its brackets when
  // it's on the pick (its word under it, as the system map's cursor has them), else round the picked star
  if (gal.hold && sel && sel.at && gal.hold.id === sel.id) {
    const c = gal.hold.action === 'clear' ? RED : AMBER, n = 28, lit = Math.floor(gal.hold.k * n), sc = onSel ? sq : null;
    const ext = sc ? Math.max(...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => { const q = proj([sP[0] + a * sS, sP[1] + b * sS, sP[2]]); return q ? Math.hypot(q.x - sc.x, q.y - sc.y) : 0; })) : 0;
    const hx = sc ? sc.x : sel.at[0], hy = sc ? sc.y : sel.at[1], Rr = sc ? Math.max(7, Math.round(ext) + 3) : Math.max(7, Math.round(selRingRadius(starRpx(sel) || 0.5)) + 4);
    for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; px(T, c, hx + Math.cos(a) * Rr, hy + Math.sin(a) * Rr, i < lit ? 1 : 0.22); }
    const l = gal.hold.action === 'clear' ? 'CLEARING' : 'PLOTTING';
    text(T, l, Math.round(hx - textWidth(l) / 2), Math.round(hy + Rr + 3), c);
  }
  ctx.restore();
  if (full) { gx.flush(ctx, gx.top, WIN); gx.clipTo(null); } // (what went over the map in its window, scissored to it; the rest over the whole UI)
  text(T, `GALAXY MAP · ${realV ? 'REALISTIC · ' : ''}${gal.modeLabel ? `${gal.modeLabel.toUpperCase()} · ` : ''}${gal.here.name.toUpperCase()}`, 4, 3, GREEN);
  text(T, `${commas(cam.dist)} LY OUT · GRID ${gridLabel(cam.dist, !!gx)} LY · ${cam.focus.map((v) => Math.round(v)).join(', ')}${ui.vert ? ' · STICK: UP, DOWN' : ''}`, 4, 11, DIM);
  if (gal.route) {
    const R = gal.route, left = R.left ?? R.jumps, l = `${R.mode === 'fastest' ? 'FASTEST' : R.mode === 'economical' ? 'ECONOMICAL' : 'ROUTE'} TO ${R.name.toUpperCase()}: ${left < R.jumps ? `${left}/${R.jumps} JUMPS LEFT` : `${R.jumps} JUMP${R.jumps === 1 ? '' : 'S'}`}, ${Math.round(R.ly)} LY, ${R.runsOutAt < 0 ? 'FUELED' : `FUEL FOR ${R.runsOutAt}`}`;
    text(T, cut(l, 52), 4, 19, AMBER);
    text(T, `${gal.clearKey || 'X'} CLEARS IT`, 4, 26, DIM);
  }
  panel(T, 214 + SX, 14, 102, H - 30, 0.85);
  if (gal.search) drawSearch(T, gal.search, SX, H);
  else if (gal.fp) drawFilters(T, gal.fp, gal.shown, SX, H);
  else if (gal.bm) drawBookmarks(T, gal.bm, SX, H);
  else if (gal.rs) drawRouteSettings(T, gal.rs, SX, H);
  else if (sel && sel.lines) {
    let yy = 18;
    const last = gal.filter ? H - 45 : H - 24; // room at the foot for what the filter leaves out
    sel.lines.forEach((l, i) => { for (const w of wrap(l, 24)) { if (yy > last - (gal.selHint ? 8 : 0)) return; text(T, w.toUpperCase(), 218 + SX, yy, i === 0 ? AMBER : i === 1 ? WHITE : !sel.reach && i === 3 ? RED : l.startsWith(' *') ? GREEN : DIM); yy += 7; } if (i === 1 || i === 3) yy += 2; });
    if (gal.selHint) text(T, gal.selHint, 218 + SX, (gal.filter ? H - 45 : H - 24) + 1, gal.selHint.includes('CLEAR') ? RED : AMBER);
  } else text(T, 'PICK A STAR', 218 + SX, 18, DIM);
  if (gal.filter && !gal.fp && !gal.bm && !gal.rs && !gal.search) wrap(`FILTER: ${gal.filter}`.toUpperCase(), 24).slice(0, 3).forEach((l, i, a) => text(T, l, 218 + SX, H - 18 - (a.length - i) * 7, AMBER));
  if (!gal.stars.some((s) => !s.isHere)) text(T, 'NO STARS HERE', 8, 24, DIM);
  if (realV) drawStarLegend(T, 4, H - 17);
  const lines = hints || ['WASD MOVE  R/F UP, DOWN  Q/E T/G OR DRAG TURN  WHEEL ZOOM  TAB PANELS  O MODE  I DISPLAY  N ROUTE  V VIEW', 'CLICK PICK (AGAIN: UNPICK, HOLD: ROUTE)  X CLEAR  2 ITS SYSTEM  H YOU  M MARKS  / SEARCH  3 CLOSE'];
  lines.forEach((l, i) => text(T, sep(l), 4, H - 15 + i * 7, DIM));
  if (full) { gx.flush(ctx, gx.top, null); gx.present(ctx); geoDone(); } // (the whole map on the card, put on the UI layer with one drawImage)
}

/**
 * The realistic view's legend, its bottom edge at y (above the hints): the types and the colors they are drawn in (a
 * disc of the size of a main-sequence star of that type, or of the dead star), and under them three sizes for the
 * scale, a red dwarf, a red giant, a red supergiant, drawn as the map draws them.
 */
export function drawStarLegend(ctx, x, y) {
  const rows = STAR_LEGEND.length, cols = 2, per = Math.ceil(rows / cols), h = per * 7 + 12, w = 150, top = y - h;
  rect(ctx, [2, 3, 7], x - 2, top - 2, w + 2, h + 3, 0.8);
  STAR_LEGEND.forEach(([k, name], i) => {
    const col = (i / per) | 0, row = i % per, lx = x + col * 74, ly = top + row * 7;
    const look = { rad: Math.min(2.5, starSize(STAR_RADIUS[k] || 1)), n: 0, letter: k };
    const cx = lx + 3, cy = ly + 3;
    for (const [dx, dy, f] of lookPixels(look)) px(ctx, GLINT[k].c, cx + dx, cy + dy, f * (k === 'BH' ? 0.9 : 1));
    text(ctx, k === 'BH' || k === 'D' || k === 'N' ? name : `${k} ${name}`, lx + 9, ly + 1, [170, 190, 185]);
  });
  const sy = top + per * 7 + 2;
  text(ctx, 'SIZE', x, sy + 1, [120, 140, 135]);
  [['DWARF', 0.29], ['GIANT', 60], ['SUPER', 700]].forEach(([name, r], i) => {
    const lx = x + 22 + i * 36, rad = starSize(r), cx = lx + 4, cy = sy + 3;
    for (const [dx, dy, f] of lookPixels({ rad, n: 0, letter: 'M' })) px(ctx, GLINT.M.c, cx + dx, cy + dy, f);
    text(ctx, name, lx + 10, sy + 1, [120, 140, 135]);
  });
}

/**
 * The route settings, in the galaxy map's panel: rs { mode ('economical' | 'fastest'), modes ({ id: { label, maxLy,
 * about } }), lanes (shown), sel (the row), hop: { econ (the economical hop, ly), max (the fastest's longest jump, ly),
 * full (the ship's reach on a full tank, ly) }, data: [[label, value]] (the drive's numbers), preview ({ jumps, ly, fuel }
 * of the picked star's route, as set) | null, hints }. Its rows' places are left in rs.boxes ({ i, y0, y1, track? }), for
 * the mouse.
 */
export const ROUTE_ROWS = ['economical', 'fastest', 'maxJump', 'lanes'];
function drawRouteSettings(ctx, rs, SX = 0, H = H0) {
  const x = 218 + SX, xr = 312 + SX, H8 = rs.hop || { econ: 0, max: 0, full: 0 };
  text(ctx, 'ROUTE SETTINGS', x, 18, GREEN);
  rect(ctx, DIM, x, 25, xr - x, 1, 0.35);
  text(ctx, 'ROUTE', x, 29, [150, 170, 160]);
  rs.boxes = [];
  let y = 37;
  ROUTE_ROWS.forEach((id, i) => {
    if (id === 'lanes') { y += 3; text(ctx, 'ON THE MAP', x, y, [150, 170, 160]); y += 8; }
    const on = i === rs.sel, h = id === 'lanes' ? 7 : 14, box = { i, y0: y - 1, y1: y - 1 + h };
    if (on) rect(ctx, [40, 70, 60], x - 2, y - 1, xr - x + 4, h, 0.9);
    if (id === 'maxJump') {
      // the fastest route's longest jump: a slider up to the ship's reach on a full tank
      const live = rs.mode === 'fastest', v = `${H8.max.toFixed(1)} LY`;
      text(ctx, 'MAX JUMP', x + 8, y, live ? (on ? WHITE : [200, 215, 210]) : DIM);
      text(ctx, v, xr - textWidth(v), y, live ? AMBER : DIM);
      const x0 = x + 8, x1 = xr - 2, ty = y + 9, k = H8.full > 0 ? H8.max / H8.full : 1, kx = Math.round(x0 + (x1 - x0) * Math.max(0, Math.min(1, (k - 0.25) / 0.75)));
      rect(ctx, DIM, x0, ty, x1 - x0 + 1, 1, 0.5);
      rect(ctx, live ? AMBER : DIM, x0, ty, kx - x0 + 1, 1, 0.8);
      rect(ctx, on ? WHITE : live ? AMBER : DIM, kx - 1, ty - 2, 3, 5);
      box.track = { x0, x1, y: ty };
      rs.boxes.push(box);
      y += h + 1;
      return;
    }
    const lit = id === 'lanes' ? rs.lanes : rs.mode === id;
    // a radio for the two ways to plot, a box for the lanes
    if (id === 'lanes') { rect(ctx, on ? WHITE : DIM, x, y, 5, 5, 0.9); rect(ctx, [4, 8, 10], x + 1, y + 1, 3, 3); if (lit) rect(ctx, GREEN, x + 1, y + 1, 3, 3); }
    else { rect(ctx, on ? WHITE : DIM, x + 1, y, 3, 5, 0.9); rect(ctx, on ? WHITE : DIM, x, y + 1, 5, 3, 0.9); rect(ctx, [4, 8, 10], x + 1, y + 1, 3, 3); if (lit) { rect(ctx, AMBER, x + 1, y + 2, 3, 1); rect(ctx, AMBER, x + 2, y + 1, 1, 3); } }
    const M = rs.modes[id];
    // each way by its jumps: economical, short ones about half the ship's reach; fastest, as long as the slider allows
    const label = id === 'lanes' ? 'JUMP LANES' : id === 'economical' ? `ECONOMICAL (~${Math.round(H8.econ)} LY)` : `FASTEST (TO ${Math.round(H8.max)} LY)`;
    text(ctx, cut(label, 23), x + 8, y, lit ? (on ? WHITE : AMBER) : on ? WHITE : DIM);
    if (id !== 'lanes') text(ctx, cut(M.about.toUpperCase(), 22), x + 8, y + 7, DIM);
    rs.boxes.push(box);
    y += h + 1;
  });
  y += 3;
  text(ctx, 'JUMP DATA', x, y, [150, 170, 160]); rect(ctx, DIM, x + textWidth('JUMP DATA') + 2, y + 2, xr - x - textWidth('JUMP DATA') - 2, 1, 0.35);
  y += 8;
  for (const [k, v] of rs.data) { text(ctx, k, x, y, DIM); text(ctx, v, xr - textWidth(v), y, WHITE); y += 7; }
  if (rs.preview) {
    y += 3;
    text(ctx, 'TO THE PICKED STAR', x, y, [150, 170, 160]); y += 8;
    const P = rs.preview;
    if (P.error) wrap(P.error.toUpperCase(), 23).slice(0, 3).forEach((l) => { text(ctx, l, x, y, RED); y += 7; });
    else for (const [k, v] of [['JUMPS', `${P.jumps}`], ['DISTANCE', `${P.ly < 10 ? P.ly.toFixed(1) : Math.round(P.ly).toLocaleString('en-US')} LY`], ['FUEL', P.fuel < 0.01 ? 'UNDER 1% OF A TANK' : `${Math.round(P.fuel * 100)}% OF A TANK`]]) { text(ctx, k, x, y, DIM); text(ctx, v, xr - textWidth(v), y, AMBER); y += 7; }
  }
  (rs.hints || []).forEach((l, i) => text(ctx, sep(l), x, H - 32 + i * 7, DIM));
}

/**
 * The filter family of panels, in the galaxy map's (MAP MODE, DISPLAY, FILTERS, a page each, its name in a strip along
 * the top): fp { pages ([[id, name]]), page, rows (each { id, label, kind, group, cls?, swatch? }), states (each row's: { on } or
 * { text, at }), sel, colors (by class), hints }. Each row's place is left in fp.boxes ({ i, y0, y1, track? }), and the strip's
 * tabs' in fp.tabs ({ page, x0, x1, y0, y1 }), for the mouse.
 */
function drawFilters(ctx, fp, shown, SX = 0, H = H0) {
  const x = 218 + SX, top = 28, lines = Math.max(16, Math.floor((H - 71) / 7));
  // the strip of pages: the open one lit
  fp.tabs = [];
  let tx = x;
  for (const [id, name] of fp.pages || [['filters', 'FILTERS']]) {
    const w = textWidth(name);
    text(ctx, name, tx, 18, id === fp.page ? GREEN : DIM);
    if (id === fp.page) rect(ctx, GREEN, tx, 25, w, 1, 0.7);
    fp.tabs.push({ page: id, x0: tx - 2, x1: tx + w + 3, y0: 14, y1: 27 });
    tx += w + 7;
  }
  if (shown != null) { const t = `${shown} SHOWN`; text(ctx, t, 312 + SX - textWidth(t), H - 39, DIM); }
  // what's drawn: each group's name, then its rows (a slider takes two lines)
  const disp = [];
  let g = null, ln = 0;
  fp.rows.forEach((r, i) => {
    if (r.group !== g) { g = r.group; disp.push({ head: g, ln: ln++ }); }
    const h = r.kind === 'slider' || r.kind === 'cycle' ? 2 : 1;
    disp.push({ r, i, h, ln }); ln += h;
  });
  const selD = disp.find((d) => d.i === fp.sel) || disp[1];
  const first = Math.max(0, Math.min(ln - lines, selD.ln - Math.floor(lines / 2)));
  fp.boxes = [];
  for (const d of disp) {
    const l0 = d.ln - first;
    if (l0 < 0 || l0 + (d.h || 1) > lines) continue;
    const y = top + l0 * 7;
    if (d.head) { text(ctx, d.head, x, y, [150, 170, 160]); rect(ctx, DIM, x + textWidth(d.head) + 2, y + 2, 312 + SX - x - textWidth(d.head) - 2, 1, 0.35); continue; }
    const st = fp.states[d.i], on = d.i === fp.sel, r = d.r, box = { i: d.i, y0: y - 1, y1: y - 1 + d.h * 7 };
    if (on) rect(ctx, [40, 70, 60], 216 + SX, y - 1, 98, d.h * 7, 0.9);
    if (r.kind === 'check') {
      rect(ctx, on ? WHITE : DIM, x, y, 5, 5, 0.9); rect(ctx, [4, 8, 10], x + 1, y + 1, 3, 3);
      if (st.on) rect(ctx, GREEN, x + 1, y + 1, 3, 3);
      text(ctx, cut(r.label.toUpperCase(), r.cls || r.swatch ? 19 : 21), x + 8, y, st.on ? (on ? WHITE : [200, 215, 210]) : DIM);
      const sw = r.swatch || (r.cls && fp.colors[r.cls]);
      if (sw) rect(ctx, sw, 309 + SX, y + 1, 3, 3, st.on ? 1 : 0.35);
    } else if (r.kind === 'slider') {
      text(ctx, r.label.toUpperCase(), x, y, on ? WHITE : [200, 215, 210]);
      const v = st.text.toUpperCase();
      text(ctx, v, 312 + SX - textWidth(v), y, AMBER);
      // the track, a tick at each stop, the knob; lit on the side it lets through
      const x0 = x + 2, x1 = 310 + SX, ty = y + 9, kx = Math.round(x0 + (x1 - x0) * st.at);
      rect(ctx, DIM, x0, ty, x1 - x0 + 1, 1, 0.5);
      for (let k = 0; k <= 10; k++) px(ctx, DIM, Math.round(x0 + ((x1 - x0) * k) / 10), ty + 1, 0.8);
      if (r.id === 'popMin') rect(ctx, AMBER, kx, ty, x1 - kx + 1, 1, 0.8); else rect(ctx, AMBER, x0, ty, kx - x0 + 1, 1, 0.8);
      rect(ctx, on ? WHITE : AMBER, kx - 1, ty - 2, 3, 5);
      box.track = { x0, x1, y: ty };
    } else if (r.kind === 'cycle') {
      // a setting with a few values: its name, and the one it's at
      text(ctx, r.label.toUpperCase(), x, y, on ? WHITE : [200, 215, 210]);
      const v = cut(st.text.toUpperCase(), 17);
      text(ctx, v, 312 + SX - textWidth(v), y + 7, AMBER);
    } else {
      text(ctx, `> ${r.label.toUpperCase()}`, x, y, on ? WHITE : AMBER);
    }
    fp.boxes.push(box);
  }
  (fp.hints || []).forEach((l, i) => text(ctx, sep(l), x, H - 32 + i * 7, DIM));
}

// ───────── the full-spectrum scanner ─────────
/**
 * The scanner's view: F { sysName, honked, tune (0..1), prog (resolving, 0..1), signals: [{ at, c, h, level }],
 * focus: { b (the world's sim record), name, label, level } | null, resolved, total, value, hint, texSeed, t }.
 */
export function drawFss(ctx, F) {
  backdrop(ctx, [4, 8, 14], 0.96);
  text(ctx, `FULL-SPECTRUM SCAN · ${F.sysName.toUpperCase()}`, 4, 3, GREEN);
  const st = `${F.resolved}/${F.total} RESOLVED · ${F.value.toLocaleString('en-US')} CR OF DATA`;
  text(ctx, st, W - 4 - textWidth(st), 3, AMBER);
  // the viewer: what's under the tuner, static if nothing is
  const vx = 60, vy = 16, vw = 200, vh = 104;
  rect(ctx, [10, 18, 26], vx, vy, vw, vh, 1);
  for (let i = 0; i < 260; i++) { const k = hash(i, Math.floor(F.t * 12), 71); px(ctx, [60, 90, 110], vx + hash(i, 1, 72) * vw, vy + k * vh, 0.25); }
  if (!F.honked) {
    text(ctx, 'NO SIGNALS YET', vx + vw / 2 - textWidth('NO SIGNALS YET') / 2, vy + 42, DIM);
    text(ctx, 'SEND THE DISCOVERY SCAN', vx + vw / 2 - textWidth('SEND THE DISCOVERY SCAN') / 2, vy + 52, AMBER);
  } else if (F.focus) {
    const f = F.focus;
    if (f.level >= 1) drawBody(ctx, vx + vw / 2, vy + vh / 2 - 6, 30, f.b, [0.55, 0.45, 0.7], F.texSeed, F.t);
    else { for (let r = 22; r > 2; r -= 4) rect(ctx, [80, 130, 150], vx + vw / 2 - r, vy + vh / 2 - 6, r * 2, 1, 0.15 + (22 - r) / 60); text(ctx, '?', vx + vw / 2 - 1, vy + vh / 2 - 8, WHITE); }
    text(ctx, f.name.toUpperCase(), vx + 4, vy + vh - 16, f.level ? WHITE : DIM);
    if (f.label) text(ctx, `${f.label.toUpperCase()}${f.level >= 2 ? ' · MAPPED' : ''}`, vx + 4, vy + vh - 8, f.level >= 2 ? GREEN : DIM);
  } else text(ctx, 'TUNE TO A SIGNAL', vx + vw / 2 - textWidth('TUNE TO A SIGNAL') / 2, vy + 46, DIM);
  if (F.prog > 0) { rect(ctx, DIM, vx, vy + vh + 2, vw, 2, 0.3); rect(ctx, AMBER, vx, vy + vh + 2, vw * F.prog, 2, 0.9); }
  // the band: each world's signal along it, the tuner's needle; zoomed, the band narrowed round the tuner (its ticks
  // marking the whole band's twentieths, as far apart as the zoom makes them)
  const bx = 12, bw = W - 24, by = 150, z = F.zoom || 1, lo = Math.max(0, Math.min(1 - 1 / z, F.tune - 0.5 / z)), X = (a) => bx + (a - lo) * z * bw;
  rect(ctx, [20, 34, 44], bx, by - 18, bw, 22, 0.9);
  for (let k = 0; k <= 20; k++) { const x = X(k / 20); if (x >= bx - 0.5 && x <= bx + bw + 0.5) rect(ctx, DIM, Math.round(x), by + 1, 1, k % 5 ? 2 : 4, 0.5); }
  if (F.honked) for (const g of F.signals) {
    const x = Math.round(X(g.at));
    if (x < bx || x > bx + bw) continue;
    const w = Math.max(3, Math.min(9, Math.round(z)));
    rect(ctx, g.level ? g.c : mix(g.c, [80, 90, 100], 0.5), x - Math.floor(w / 2), by - g.h, w, g.h, g.level ? 1 : 0.8);
    if (g.level >= 2) px(ctx, GREEN, x, by - g.h - 2);
  }
  const nx = Math.round(X(F.tune));
  rect(ctx, WHITE, nx, by - 18, 1, 24, 0.9); rect(ctx, WHITE, nx - 2, by - 19, 5, 1);
  if (z > 1.05) { const zl = `ZOOM ${z.toFixed(1)}X`; text(ctx, zl, bx + bw - textWidth(zl), by - 26, AMBER); }
  text(ctx, sep(F.hint), 4, H - 9, DIM);
  // the help: what each control does, over the viewer
  if (F.help && F.keys) {
    const K = F.keys, ls = [
      'THE FULL-SPECTRUM SCANNER',
      `${K.resolve}: THE DISCOVERY SCAN, ONCE A SYSTEM, THEN`, 'RESOLVE THE SIGNAL TUNED (HOLD STEADY ON IT)',
      `${K.tune}: TUNE ALONG THE BAND, SLOWER NEAR A SIGNAL`, `${K.zoom}: ZOOM THE BAND OUT, IN, FOR FINER TUNING`,
      `${K.target}: TARGET THE SIGNAL TUNED, ONCE RESOLVED`, 'A RESOLVED WORLD SELLS AS DATA AT A STATION.', 'A CLOSE PASS OVER IT MAPS IT, FOR MORE.',
      `${K.help}: THIS HELP  ${K.close}: CLOSE`,
    ];
    const hw = Math.max(...ls.map(textWidth)) + 10, hx = Math.round(W / 2 - hw / 2), hy = 22;
    rect(ctx, [4, 10, 16], hx, hy, hw, ls.length * 8 + 6, 0.95);
    ls.forEach((l, i) => text(ctx, l, hx + 5, hy + 4 + i * 8, i ? WHITE : GREEN));
  }
}

/**
 * The search, in the galaxy map's panel: se { q (what's typed), results ([{ name, dist }]), sel, focus ('keys' or
 * 'list'), keys (the controller's keyboard rows, or null with no controller), kr, kc (its key picked), range (ly),
 * hints }. Sets se.boxes: each result's rows ({ i, y0, y1 }), for the pointer.
 */
function drawSearch(ctx, se, SX = 0, H = H0) {
  const x = 218 + SX, blink = Math.floor(performance.now() / 400) % 2 === 0;
  text(ctx, 'SEARCH', x, 18, GREEN);
  // what's typed, in its box, the caret blinking
  rect(ctx, [20, 30, 26], x - 1, 26, 96, 9, 0.95); rect(ctx, DIM, x - 1, 35, 96, 1, 0.6);
  const q = cut(se.q.toUpperCase(), 22);
  text(ctx, q, x + 1, 27, WHITE);
  if (blink && (!se.keys || se.focus === 'keys')) rect(ctx, AMBER, x + 2 + textWidth(q), 27, 1, 6);
  let y = 39;
  if (se.keys) {
    // the controller's keyboard: the D-pad picks a key, A types it
    se.keys.forEach((row, r) => {
      [...row].forEach((ch, c) => {
        const kx = x + c * 9, on = se.focus === 'keys' && r === se.kr && c === se.kc;
        rect(ctx, on ? [70, 90, 60] : [24, 34, 30], kx, y, 8, 8, on ? 1 : 0.8);
        const l = ch === ' ' ? '_' : ch;
        if (ch === '<') { rect(ctx, on ? WHITE : DIM, kx + 2, y + 4, 5, 1); px(ctx, on ? WHITE : DIM, kx + 3, y + 3); px(ctx, on ? WHITE : DIM, kx + 3, y + 5); }
        else text(ctx, l, kx + 2, y + 1, on ? WHITE : [190, 205, 195]);
      });
      y += 9;
    });
    y += 3;
  }
  // what it found, nearest first among the best matches
  const list = se.results, rows = Math.max(3, Math.floor((H - 34 - y) / 9));
  se.boxes = [];
  if (!se.q) ['TYPE A NAME OR A NUMBER:', `STARS WITHIN ${se.range} LY,`, ...(se.catalog ? ['THE KNOWN STARS, ANYWHERE,'] : []), 'AND YOUR BOOKMARKS.'].forEach((l, i) => text(ctx, l, x, y + i * 7, DIM));
  else if (!list.length) text(ctx, 'NO SYSTEM BY THAT NAME', x, y, DIM);
  else text(ctx, `${list.length}${list.length >= 40 ? '+' : ''} FOUND`, 312 + SX - textWidth(`${list.length}${list.length >= 40 ? '+' : ''} FOUND`), 18, DIM);
  const sel = Math.max(0, Math.min(list.length - 1, se.sel)), top = Math.max(0, Math.min(list.length - rows, sel - Math.floor(rows / 2)));
  for (let i = 0; i < rows && top + i < list.length; i++) {
    const r = list[top + i], yy = y + i * 9, on = se.focus === 'list' && top + i === sel;
    if (on) rect(ctx, [50, 70, 60], 216 + SX, yy - 1, 98, 9, 0.9);
    text(ctx, cut(r.name.toUpperCase(), 15), x, yy, on ? WHITE : r.mark ? BOOKMARK_C : [200, 215, 205]);
    const d = `${r.dist < 10 ? r.dist.toFixed(1) : Math.round(r.dist)} LY`;
    text(ctx, d, 312 + SX - textWidth(d), yy, on ? AMBER : DIM);
    se.boxes.push({ i: top + i, y0: yy - 1, y1: yy + 8 });
  }
  (se.hints || ['UP/DOWN PICK  ENTER GO', 'BKSP RUB OUT  ESC CLOSE']).forEach((l, i) => text(ctx, sep(l), x, H - 32 + i * 7, DIM));
}

/** The bookmark list, in the galaxy map's panel: bm { list (from bookmarkList), sel, hints }. */
function drawBookmarks(ctx, bm, SX = 0, H = H0) {
  const x = 218 + SX, list = bm.list, rows = Math.max(7, Math.floor((H - 68) / 16));
  text(ctx, `BOOKMARKS ${list.length}`, x, 18, BOOKMARK_C);
  if (!list.length) {
    ['NONE YET.', '', 'B ON THE GALAXY MAP', 'MARKS THE PICKED STAR;', 'B ON A SYSTEM MAP', 'MARKS A WORLD OR PORT;', 'SHIFT+B ON THE', 'NAVIGATION LIST.'].forEach((l, i) => text(ctx, l, x, 29 + i * 7, DIM));
  }
  const sel = Math.max(0, Math.min(list.length - 1, bm.sel)), top = Math.max(0, Math.min(list.length - rows, sel - Math.floor(rows / 2)));
  for (let i = 0; i < rows && top + i < list.length; i++) {
    const b = list[top + i], y = 28 + i * 16, on = top + i === sel;
    if (on) rect(ctx, [60, 40, 55], 216 + SX, y - 1, 98, 15, 0.9);
    ribbon(ctx, x, y, BOOKMARK_C, b.id ? 0.6 : 1);
    text(ctx, cut(String(b.name).toUpperCase(), 22), x + 5, y, on ? WHITE : [210, 200, 205]);
    const where = b.id ? `${b.kind} · ${b.sysName}` : `${b.ly < 0.05 ? 'here' : `${b.ly.toFixed(1)} ly`}`;
    text(ctx, cut(where.toUpperCase(), b.id ? 23 : 23), x + 5, y + 7, DIM);
  }
  if (list.length > rows) text(ctx, `${sel + 1}/${list.length}`, 312 + SX - textWidth(`${sel + 1}/${list.length}`), 18, DIM);
  (bm.hints || ['ENTER GO  DEL TAKE OFF', 'M CLOSE']).forEach((l, i) => text(ctx, sep(l), x, H - 32 + i * 7, DIM));
}

// ───────── a port's services ─────────
const PLAN_DAYS = 14; // (as src/flight/finance.js has it)
export const TABS = ['MISSIONS', 'HAND IN', 'ACTIVE', 'MARKET', 'CARTOGRAPHICS', 'OUTFIT', 'SHIPYARD', 'YOUR SHIPS', 'CREW', 'REFUEL', 'REPAIR', 'ROVER', 'PILOT', 'CONCOURSE', 'LAUNCH'];
/** Every outfitting option, by slot, as rows. */
export function outfitRows(profile, mounts = 4) {
  // first, what's yours rather than the ship's: the translator
  const rows = [{ slot: 'personal', ...PARLEY, fitted: !!profile.translator, personal: true }];
  for (const [slot, opts] of Object.entries(OUTFIT)) {
    if (/^util(\d)$/.test(slot) && +slot.slice(4) > mounts) continue; // the ship's own number of utility mounts
    for (const o of opts) rows.push({ slot, ...o, fitted: ((profile.outfit || {})[slot] || opts[0].id) === o.id });
  }
  // and what you carry on foot, for a job inside (src/walk/fight.js)
  rows.push(...footRows(profile.kit || newKit()));
  return rows;
}
/** svc: { port, board, active, profile, note }; ui: { tab, sel, focus ('menu' | 'list') }. */
export function drawServices(ctx, svc, ui) {
  const { port, profile } = svc;
  backdrop(ctx, [3, 6, 9], 0.93);
  text(ctx, port.name.toUpperCase(), 4, 3, GREEN);
  text(ctx, `${factionName(port.faction).toUpperCase()} · ${standingWord(profile.standing[port.faction]).toUpperCase()}`, 4, 10, DIM);
  const cr = `CR ${Math.round(profile.credits).toLocaleString('en-US')}`;
  text(ctx, cr, W - textWidth(cr) - 4, 3, AMBER);
  const fh = `FUEL ${Math.round(profile.fuel * 100)}%  HULL ${Math.round(profile.hull * 100)}%`;
  text(ctx, fh, W - textWidth(fh) - 4, 10, profile.fuel < 0.25 || profile.hull < 0.5 ? RED : DIM);
  // the menu
  TABS.forEach((t, i) => {
    const y = 22 + i * 10, on = i === ui.tab;
    if (on) rect(ctx, ui.focus === 'menu' ? [50, 90, 70] : [30, 50, 42], 3, y - 2, 60, 9);
    hit('menu', i, 3, y - 2, 60, 9);
    text(ctx, t, 6, y, on ? WHITE : DIM);
  });
  panel(ctx, 66, 18, 250, 150, 0.6);
  const X = 70, Y = 22;
  const tab = TABS[ui.tab];
  const listRows = (items, fmt) => {
    ui.sel = Math.max(0, Math.min(items.length - 1, ui.sel || 0));
    // eight at a time, scrolling with the selection
    const top = keepTop(ui, 8, items.length);
    if (items.length > 8) { const t = `${ui.sel + 1}/${items.length}`; text(ctx, t, X + 240 - textWidth(t), Y + 64, DIM); }
    items.slice(top, top + 8).forEach((it, i0) => {
      const i = i0, on = ui.focus === 'list' && top + i0 === ui.sel;
      if (on) rect(ctx, [40, 70, 60], X - 2, Y + i * 8 - 1, 244, 8, 0.9);
      hit('row', top + i0, X - 2, Y + i * 8 - 1, 244, 8);
      const [l, r, col] = fmt(it);
      text(ctx, cut(l, 46), X, Y + i * 8, col || WHITE);
      if (r) text(ctx, r, X + 240 - textWidth(r), Y + i * 8, col || AMBER);
    });
    const it = items[ui.sel];
    return it;
  };
  if (tab === 'MISSIONS') {
    const taken = new Set(profile.missions.map((m) => m.id));
    // (a race's row says what it costs to enter, not what it pays: the prizes are below; a time trial is free)
    const it = listRows(svc.board, (m) => [m.title.toUpperCase(), taken.has(m.id) ? 'TAKEN' : m.kind === 'race' ? (m.fee ? `ENTRY ${m.fee.toLocaleString('en-US')} CR` : 'FREE') : `${m.reward.toLocaleString('en-US')} CR`, taken.has(m.id) ? DIM : WHITE]);
    const race = it && it.kind === 'race'; // (a race's rows are packed up to leave room for the craft's stat bars: its text four lines, the deadline above the craft)
    if (it) { wrap(it.text, 60).slice(0, race ? 4 : 5).forEach((s, i) => text(ctx, s, X, Y + 72 + i * 7, DIM)); text(ctx, race ? (it.practice ? 'FREE · ALWAYS OPEN · YOUR BEST TIME IS KEPT' : `CLOSES IN ${Math.round((it.deadline - svc.mt) / 3600)} H · +${it.stand} STANDING FOR A PODIUM`) : `${Math.round((it.deadline - svc.mt) / 3600)} H TO DO IT · +${it.stand} STANDING`, X, Y + (race ? 103 : 112), DIM); }
    if (race && !it.practice) { const f = fieldLabel(it.fee, it.venue || (it.issuer && it.issuer.id) || '', svc.raceDifficulty || 'normal', it.rivals || 4), t = `RIVALS: ${f.label}`; text(ctx, t, X + 240 - textWidth(t), Y + 103, f.tier.id === 'ace' ? RED : f.tier.id === 'pro' ? AMBER : GREEN); } // (the field: its tier, from the fee and the venue, shifted by RACE DIFFICULTY)
    if (race) {
      const craft = craftId(profile.raceCraft || DEFAULT_CRAFT);
      text(ctx, `CRAFT: ${craftLabel(craft)}${ui.focus === 'list' ? '  (RIGHT: CHANGE)' : ''}`, X, Y + 111, GREEN);
      drawCraftBars(ctx, X, Y + 119, 240, craft);
    }
    text(ctx, sep(ui.focus === 'list' ? (it && it.kind === 'race' ? 'ENTER TAKE THE GRID (FROM THE PAD AT THE VENUE)' : `ENTER ACCEPT (${profile.missions.length}/${MAX_MISSIONS} IN HAND)`) : 'ENTER OR RIGHT: THE BOARD'), X, Y + 136, AMBER);
  } else if (tab === 'HAND IN') {
    // the missions finished here, to be paid for; and what the last one came to
    const h = svc.handed;
    if (h) {
      panel(ctx, X - 2, Y + 64, 244, 44, 0.95);
      text(ctx, 'MISSION COMPLETE', X + 4, Y + 68, GREEN);
      text(ctx, cut(h.title.toUpperCase(), 58), X + 4, Y + 77, WHITE);
      text(ctx, `+${h.reward.toLocaleString('en-US')} CR`, X + 4, Y + 87, AMBER);
      text(ctx, `BALANCE ${Math.round(h.credits).toLocaleString('en-US')} CR   +${h.stand} STANDING, ${factionName(h.faction).toUpperCase()}`, X + 4, Y + 97, DIM);
    }
    const it = listRows(svc.ready, (m) => [m.title.toUpperCase(), `+${m.reward.toLocaleString('en-US')} CR`, GREEN]);
    if (!svc.ready.length) {
      text(ctx, 'NOTHING TO HAND IN HERE', X, Y, DIM);
      const away = svc.active.filter((m) => !m.ready);
      if (away.length) text(ctx, `${away.length} UNDER WAY: SEE ACTIVE`, X, Y + 9, DIM);
    } else if (it && !h) { wrap(it.text, 60).slice(0, 3).forEach((s, i) => text(ctx, s, X, Y + 72 + i * 7, DIM)); text(ctx, `+${it.stand} STANDING · FROM ${it.issuer.name.toUpperCase()}`, X, Y + 96, DIM); }
    text(ctx, sep(ui.focus === 'list' ? (svc.ready.length ? 'ENTER HAND IN AND BE PAID' : 'LEFT: BACK') : `ENTER OR RIGHT: ${svc.ready.length} TO HAND IN`), X, Y + 136, AMBER);
  } else if (tab === 'ACTIVE') {
    const away = (m) => (m.kind === 'delivery' ? m.dest.system !== svc.system : m.system !== svc.system);
    const it = listRows(svc.active, (m) => [m.title.toUpperCase(), away(m) ? (m.kind === 'delivery' ? `TO ${m.dest.sysName.toUpperCase()}` : 'ELSEWHERE') : m.ready ? 'READY: HAND IN' : m.stage === 'return' ? 'GO BACK' : m.kind === 'cz' ? `${m.kills}/${m.need} SHIPS` : 'UNDER WAY', m.ready ? GREEN : WHITE]);
    if (it) { wrap(it.text, 60).slice(0, 4).forEach((s, i) => text(ctx, s, X, Y + 72 + i * 7, DIM)); text(ctx, `${Math.max(0, Math.round((it.deadline - svc.mt) / 60))} MIN LEFT · ${it.reward.toLocaleString('en-US')} CR · FROM ${it.issuer.name.toUpperCase()}`, X, Y + 104, DIM); }
    if (!svc.active.length) text(ctx, 'NO MISSIONS IN HAND', X, Y, DIM);
    text(ctx, sep(ui.focus === 'list' ? 'ENTER TARGET IT (ELSEWHERE: PLOT THE ROUTE)  DELETE ABANDON' : 'ENTER OR RIGHT: YOUR MISSIONS'), X, Y + 136, AMBER);
  } else if (tab === 'OUTFIT') {
    // the outfitter's folders (outfitmenu.js): the top level's categories, then a category's rows, then a hardpoint's or a mount's choices
    const O = svc.outfit, rows = O.rows;
    ui.sel = Math.max(0, Math.min(rows.length - 1, ui.sel || 0));
    text(ctx, cut(crumbs(O.ctx, O.nav), 58), X, Y, GREEN);
    const N = 9, top = keepTop(ui, N, rows.length);
    if (rows.length > N) { const t = `${ui.sel + 1}/${rows.length}`; text(ctx, t, X + 240 - textWidth(t), Y + 82, DIM); }
    rows.slice(top, top + N).forEach((it, i) => {
      const on = ui.focus === 'list' && top + i === ui.sel, y = Y + 10 + i * 8;
      if (on) rect(ctx, [40, 70, 60], X - 2, y - 1, 244, 8, 0.9);
      hit('row', top + i, X - 2, y - 1, 244, 8);
      const col = it.kind === 'back' ? DIM : it.col || WHITE, r = it.kind === 'folder' ? `${it.right ? `${it.right}  ` : ''}>` : it.right;
      text(ctx, cut(it.label, Math.max(12, 58 - (r || '').length)), X, y, col);
      if (r) text(ctx, r, X + 240 - textWidth(r), y, it.kind === 'action' && it.enabled && !/FITTED|FREE/.test(r) ? AMBER : col);
    });
    if (O.note) text(ctx, cut(O.note.toUpperCase(), 50), X, Y + 82, GREEN); // (why the place pays what it does for what's sold here, resale.js)
    const it = rows[ui.sel];
    if (it && ui.focus === 'list') wrap(it.text || '', 60).slice(0, 5).forEach((s2, i) => text(ctx, s2, X, Y + 92 + i * 7, DIM));
    text(ctx, sep(ui.focus !== 'list' ? 'ENTER OR RIGHT: WHAT CAN BE FITTED HERE' : !it ? '' : it.kind === 'back' ? 'ENTER OR B: BACK UP A LEVEL' : it.kind === 'folder' ? 'ENTER OPEN  B BACK' : it.kind === 'info' ? 'B BACK' : it.enabled ? (it.stored ? 'ENTER FIT IT FREE (THE OLD ONE GOES INTO STORAGE)  B BACK' : it.act && /^(buy|ubuy)$/.test(it.act.type) ? 'ENTER BUY AND FIT IT (THE OLD ONE GOES INTO STORAGE)  B BACK' : it.act && it.act.type === 'sellStored' ? 'ENTER SELL IT  B BACK' : it.act && it.act.type === 'xfer' ? 'ENTER SEND FOR IT  B BACK' : it.act && /^move/.test(it.act.type) ? 'ENTER MOVE IT  B BACK' : 'ENTER DO IT  B BACK') : `${(it.why || '').toUpperCase()}  B BACK`), X, Y + 136, AMBER);
  } else if (tab === 'CARTOGRAPHICS') {
    if (!svc.carto) text(ctx, 'NO CARTOGRAPHERS AT A SETTLEMENT: A STATION HAS THEM', X, Y, DIM);
    else {
      const total = svc.carto.reduce((a, u) => a + u.value, 0);
      text(ctx, 'EXPLORATION DATA, SYSTEM BY SYSTEM', X, Y, DIM);
      svc.carto.slice(0, 10).forEach((u, i) => {
        text(ctx, cut(u.name.toUpperCase(), 30), X, Y + 10 + i * 8, WHITE);
        text(ctx, `${u.worlds} WORLD${u.worlds === 1 ? '' : 'S'}`, X + 130, Y + 10 + i * 8, DIM);
        const v = `${u.value.toLocaleString('en-US')} CR`; text(ctx, v, X + 240 - textWidth(v), Y + 10 + i * 8, AMBER);
      });
      if (!svc.carto.length) text(ctx, 'NOTHING UNSOLD. SCAN A SYSTEM (\') AND MAP ITS WORLDS', X, Y + 10, DIM);
      if (svc.carto.length > 10) text(ctx, `AND ${svc.carto.length - 10} MORE`, X, Y + 92, DIM);
      text(ctx, `IN ALL: ${total.toLocaleString('en-US')} CR`, X, Y + 104, GREEN);
      ['RARE WORLDS PAY MOST; A MAPPED ONE SEVERAL TIMES ITS SCAN.', 'FIRST TO CHART A SYSTEM NOBODY LIVES IN: HALF AGAIN.'].forEach((l, i) => text(ctx, l, X, Y + 116 + i * 7, DIM));
      text(ctx, sep(total > 0 ? 'ENTER SELL IT ALL' : ''), X, Y + 136, AMBER);
    }
  } else if (tab === 'MARKET') {
    const M = svc.market || [], held = svc.held || {};
    if (!M.length) text(ctx, 'NO MARKET: NOBODY HERE TO TRADE WITH', X, Y, DIM);
    else {
      const R = (s2, x, y, c) => text(ctx, s2, x - textWidth(s2), y, c);
      text(ctx, 'COMMODITY', X, Y, DIM); R('BUY', X + 150, Y, DIM); R('SELL', X + 186, Y, DIM); R('STOCK', X + 218, Y, DIM); R('HOLD', X + 242, Y, DIM);
      ui.sel = Math.max(0, Math.min(M.length - 1, ui.sel || 0));
      const n = 11, top = keepTop(ui, n, M.length);
      for (let i = 0; i < n && top + i < M.length; i++) {
        const c = M[top + i], y = Y + 9 + i * 8, on = ui.focus === 'list' && top + i === ui.sel;
        if (on) rect(ctx, [40, 70, 60], X - 2, y - 1, 244, 8, 0.9);
        hit('row', top + i, X - 2, y - 1, 244, 8);
        const col = c.made ? GREEN : c.wanted ? AMBER : WHITE;
        text(ctx, cut(c.name.toUpperCase(), 26), X, y, col);
        R(c.buy != null ? c.buy.toLocaleString('en-US') : '-', X + 150, y, c.buy != null ? WHITE : DIM);
        R(c.sell.toLocaleString('en-US'), X + 186, y, c.wanted ? AMBER : WHITE);
        R(c.buy != null ? String(c.stock) : c.wanted ? 'WANTED' : '-', X + 218, y, DIM);
        R(held[c.name] ? String(held[c.name]) : '', X + 242, y, GREEN);
      }
      const it = M[ui.sel];
      if (it) {
        const mine = (profile.cargo || []).filter((x) => x.name === it.name && x.kind === 'commodity');
        const paid = mine.length ? Math.round(mine.reduce((a, x) => a + x.value, 0) / mine.length) : null;
        text(ctx, cut(`${it.cat} · ${it.made ? 'made here: cheap' : it.wanted ? 'wanted here: dear' : 'traded here'} · galactic average ${it.base.toLocaleString('en-US')} cr${paid ? ` · you paid ${paid.toLocaleString('en-US')}` : ''}`.toUpperCase(), 60), X, Y + 100, DIM);
      }
      text(ctx, `HOLD ${(profile.cargo || []).length} / ${svc.cargoMax} T`, X, Y + 112, WHITE);
      text(ctx, 'GREEN: MADE HERE, CHEAP  AMBER: WANTED HERE, DEAR', X, Y + 122, DIM);
      text(ctx, sep(ui.focus === 'list' ? 'ENTER BUY 1 T  DEL (X) SELL 1 T' : 'ENTER OR RIGHT: THE MARKET'), X, Y + 136, AMBER);
    }
  } else if (tab === 'SHIPYARD') {
    const Y2 = svc.yard ? svc.yard : null;
    if (!Y2) { text(ctx, 'NO SHIPYARD AT A SETTLEMENT: A STATION HAS ONE', X, Y, DIM); }
    else {
      const it = listRows(Y2.rows, (r) => [r.label.toUpperCase(), r.right.toUpperCase(), r.col]);
      text(ctx, `FLYING: ${Y2.flying.toUpperCase()}`, X, Y + 66, GREEN);
      // the ship itself, turning, in a window at the right
      const PX = X + 146, PY = Y + 70, PW = 96, PH = 54;
      rect(ctx, [10, 14, 18], PX - 1, PY - 1, PW + 2, PH + 2, 0.95); rect(ctx, [30, 44, 40], PX - 1, PY + PH, PW + 2, 1);
      if (Y2.preview) ctx.drawImage(Y2.preview, PX, PY);
      const T = it && it.type, P = Y2.plan;
      if (it && it.kind === 'pay' && P) {
        // the plan: who it's with, what's owed, how long is left
        const left = P.due - Y2.mt, days = left / 86400;
        const L = [[`OWED TO ${P.issuer.name.toUpperCase()}`, WHITE], [`${Math.round(P.owed).toLocaleString('en-US')} CR, ${left > 0 ? `DUE IN ${days < 1 ? `${Math.max(1, Math.ceil(left / 3600))} H` : `${Math.ceil(days)} D`}` : 'OVERDUE'}`, left > 86400 ? AMBER : RED], [`PAID SO FAR ${Math.round(P.paid).toLocaleString('en-US')} CR`, DIM], ['INTEREST 1.5% A DAY ON WHAT IS OWED', DIM], [left > 0 ? 'UNPAID AT THE DUE DATE, THEY' : 'RECOVERY AGENTS ARE AFTER YOU:', left > 0 ? DIM : RED], [left > 0 ? 'SEND RECOVERY AGENTS AFTER YOU' : 'DOCK AND PAY, OR LOSE IT ALL', left > 0 ? DIM : RED]];
        L.forEach(([l, c], i) => text(ctx, cut(l, 36), X, Y + 76 + i * 7, c));
      } else if (T) {
        const sp = T.spec, guns = T.hardpoints ? `${T.hardpoints.length} ${[...new Set(T.hardpoints.map((h) => h.size))].join('/')}` : '4 + MINING';
        const L = it.kind === 'plan'
          ? [`${it.q.down.toLocaleString('en-US')} CR DOWN (A FIFTH)`, `${it.q.owed.toLocaleString('en-US')} CR OWED, 1.5% A DAY`, `${PLAN_DAYS} DAYS TO PAY IT ALL OFF`, `AT THE DUE DATE: ${it.q.ifLate.toLocaleString('en-US')} CR`, 'PAY AT ANY STATION\'S SHIPYARD', 'IN DEFAULT: RECOVERY AGENTS']
          : [`TOP SPEED ${Math.round(sp.vmax * 1000)}  BOOST ${Math.round(sp.boost * 1000)} M/S`, `PITCH ${Math.round((sp.rates[0] * 180) / Math.PI)}  ROLL ${Math.round((sp.rates[2] * 180) / Math.PI)} DEG/S`, `ARMOR X${T.armor.toFixed(1)}  SHIELDS X${T.shieldK.toFixed(1)}`, `GUNS ${guns.toUpperCase()}`, `HOLD ${T.cargo} T  TANK ${T.tank} T`, `JUMP ${T.jump.range} LY  UTILITY ${T.utility}  PAD ${PAD_SIZES[shipSize(T)].name.toUpperCase()}`];
        L.forEach((l, i) => text(ctx, cut(l, 36), X, Y + 76 + i * 7, it.kind === 'plan' && i === 5 ? AMBER : WHITE));
        wrap(T.text, 36).slice(0, 2).forEach((l, i) => text(ctx, l.toUpperCase(), X, Y + 119 + i * 7, DIM));
      }
      const hint = !it ? '' : it.kind === 'buy' ? 'ENTER BUY IT OUTRIGHT (AGAIN TO BE SURE)' : it.kind === 'plan' ? 'ENTER BUY IT ON THE PLAN (AGAIN TO BE SURE)' : it.kind === 'pay' ? 'ENTER PAY ALL YOU CAN (AGAIN TO BE SURE)' : '';
      text(ctx, sep(ui.focus === 'list' ? hint : 'ENTER OR RIGHT: THE SHIPYARD (YOUR OWN: YOUR SHIPS)'), X, Y + 136, AMBER);
    }
  } else if (tab === 'YOUR SHIPS') {
    // every ship of yours: flown, stored here, on its way, or stored elsewhere to send for
    const F = svc.fleet;
    if (!F) { text(ctx, 'NO SHIPYARD AT A SETTLEMENT: A STATION HAS ONE', X, Y, DIM); }
    else {
      const it = listRows(F.rows, (r) => [r.label.toUpperCase(), r.right.toUpperCase(), r.col]);
      const PX = X + 146, PY = Y + 70, PW = 96, PH = 54;
      rect(ctx, [10, 14, 18], PX - 1, PY - 1, PW + 2, PH + 2, 0.95); rect(ctx, [30, 44, 40], PX - 1, PY + PH, PW + 2, 1);
      if (F.preview) ctx.drawImage(F.preview, PX, PY);
      if (it) {
        const r = it.rec, fuel = it.kind === 'flown' ? profile.fuel : r.fuel ?? 1, hull = it.kind === 'flown' ? profile.hull : r.hull ?? 1, held = (it.kind === 'flown' ? profile.cargo : r.cargo) || [];
        const L = [[`${it.type.name.toUpperCase()} · ${it.type.role.toUpperCase()}`, WHITE],
          [it.kind === 'flown' ? 'FLYING IT' : it.kind === 'stored' ? 'STORED HERE' : it.kind === 'coming' ? `ON ITS WAY: ${it.right.toUpperCase()}` : `AT ${String(it.where).toUpperCase()}`, it.kind === 'away' ? DIM : GREEN],
          ...(it.kind === 'away' ? [[`${it.ly.toFixed(1)} LY AWAY`, DIM], [`TO BRING IT: ${it.cost.toLocaleString('en-US')} CR`, profile.credits >= it.cost ? AMBER : RED], [`IT TAKES ${Math.ceil(it.time / 60)} MIN`, DIM]] : []),
          [`FUEL ${Math.round(fuel * 100)}%  HULL ${Math.round(hull * 100)}%`, hull < 0.5 ? RED : DIM], [`HOLD ${held.length} / ${it.type.cargo} T`, DIM]];
        L.forEach(([l, c], i) => text(ctx, cut(l, 36), X, Y + 76 + i * 7, c));
      }
      const hint = !it ? '' : it.kind === 'stored' ? (it.type.id === 'survey' ? 'ENTER FLY IT INSTEAD' : 'ENTER FLY IT INSTEAD  DEL SELL IT (80%)') : it.kind === 'away' ? 'ENTER SEND FOR IT (AGAIN TO BE SURE)' : '';
      text(ctx, sep(ui.focus === 'list' ? hint : 'ENTER OR RIGHT: YOUR SHIPS'), X, Y + 136, AMBER);
    }
  } else if (tab === 'CREW') {
    // svc.crew: { rows: [{ kind: 'mine' | 'hire', rec, label, right, col }], berths, aboard }; null at a settlement
    const C = svc.crew;
    if (!C) { text(ctx, 'NO CREW LOUNGE AT A SETTLEMENT: A STATION HAS ONE', X, Y, DIM); }
    else {
      const it = listRows(C.rows, (r) => [r.label.toUpperCase(), r.right.toUpperCase(), r.col]);
      if (!C.rows.length) text(ctx, 'NOBODY LOOKING FOR A BERTH TODAY', X, Y, DIM);
      text(ctx, `CREW ${C.mine} / ${C.max}  BERTHS ON THIS SHIP: ${C.berths}${C.mine > C.berths ? `  (${C.mine - C.berths} WAITING ON THE SURVEY SHIP)` : ''}`, X, Y + 66, GREEN);
      text(ctx, `THEIR SHARE OF WHAT YOU EARN: ${C.share}%`, X, Y + 74, C.share ? AMBER : DIM);
      const R = it && it.rec;
      if (R) {
        text(ctx, `${R.name.toUpperCase()}: ${R.skillName.toUpperCase()} ${R.roleName.toUpperCase()}`, X, Y + 86, WHITE);
        wrap(it.text, 60).slice(0, 2).forEach((l, i) => text(ctx, l.toUpperCase(), X, Y + 94 + i * 7, DIM));
        text(ctx, it.kind === 'hire' ? `SIGNS ON FOR ${R.fee.toLocaleString('en-US')} CR, THEN TAKES ${R.share}%` : `TAKES ${R.share}% OF WHAT YOU EARN`, X, Y + 112, WHITE);
      }
      const hint = !it ? '' : it.kind === 'hire' ? 'ENTER SIGN THEM ON (AGAIN TO BE SURE)' : 'DEL LET THEM GO (AGAIN TO BE SURE)';
      text(ctx, sep(ui.focus === 'list' ? hint : 'ENTER OR RIGHT: THE CREW LOUNGE'), X, Y + 136, AMBER);
    }
  } else if (tab === 'REFUEL') {
    const c = fuelCost(profile, svc.fuelK);
    text(ctx, `FUEL ${Math.round(profile.fuel * 100)}%`, X, Y, WHITE);
    rect(ctx, DIM, X, Y + 10, 100, 4, 0.4); rect(ctx, profile.fuel < 0.25 ? RED : GREEN, X, Y + 10, 100 * profile.fuel, 4);
    text(ctx, c > 0 ? `FILL THE TANK: ${c.toLocaleString('en-US')} CR` : 'THE TANK IS FULL', X, Y + 22, AMBER);
    text(ctx, 'GRAVITY DRIVE BURNS FUEL; THE THRUSTERS DO NOT.', X, Y + 40, DIM);
    text(ctx, sep('ENTER REFUEL'), X, Y + 136, AMBER);
  } else if (tab === 'REPAIR') {
    const c = repairCost(profile, svc.repairK) + (svc.redlineRepair || 0); // (and a Redline Burn's damage: its parts and the seals, src/flight/redline.js)
    text(ctx, `HULL ${Math.round(profile.hull * 100)}%`, X, Y, WHITE);
    rect(ctx, DIM, X, Y + 10, 100, 4, 0.4); rect(ctx, profile.hull < 0.5 ? RED : GREEN, X, Y + 10, 100 * profile.hull, 4);
    text(ctx, c > 0 ? `REPAIR THE HULL: ${c.toLocaleString('en-US')} CR` : 'THE HULL IS SOUND', X, Y + 22, AMBER);
    text(ctx, 'KNOCKS ON THE STATION AND HARD LANDINGS DAMAGE IT.', X, Y + 40, DIM);
    text(ctx, sep('ENTER REPAIR'), X, Y + 136, AMBER);
  } else if (tab === 'ROVER') {
    // the rover bay (src/flight/rover-parked.js): a replacement Beetle, sold when the bay is empty (left behind across a jump)
    const R = svc.rover || { empty: false, price: 0 };
    text(ctx, R.empty ? 'THE ROVER BAY IS EMPTY' : R.out ? 'YOUR BEETLE IS OUT ON A WORLD' : 'YOUR BEETLE IS IN ITS BAY', X, Y, R.empty ? RED : GREEN);
    if (R.empty) {
      text(ctx, `A NEW TRAILGLASS BEETLE: ${R.price.toLocaleString('en-US')} CR`, X, Y + 12, profile.credits >= R.price ? AMBER : RED);
      text(ctx, 'SIX WHEELS, THE BARE DECK, THE SURVEY ANTENNA.', X, Y + 28, DIM);
      text(ctx, 'FIT A REAR KIT AT THE BAY, AS BEFORE.', X, Y + 36, DIM);
      text(ctx, sep('ENTER BUY IT (AGAIN TO BE SURE)'), X, Y + 136, AMBER);
    } else {
      text(ctx, 'A REPLACEMENT IS SOLD ONLY WITH THE BAY EMPTY:', X, Y + 12, DIM);
      text(ctx, 'THE BEETLE IS LOST WHEN YOU JUMP FROM THE SYSTEM', X, Y + 20, DIM);
      text(ctx, 'WITH IT STILL PARKED ON A WORLD.', X, Y + 28, DIM);
    }
  } else if (tab === 'PILOT') {
    const rk = rankOf(profile.earned);
    const lines = [[`RANK: ${rk.name.toUpperCase()}`, WHITE], [rk.next ? `${rk.toNext.toLocaleString('en-US')} CR MORE TO ${rk.next.toUpperCase()}` : 'THE TOP RANK', DIM], [`CREDITS ${Math.round(profile.credits).toLocaleString('en-US')}  EARNED ${Math.round(profile.earned).toLocaleString('en-US')}`, DIM], [`MISSIONS DONE ${profile.done}  FAILED ${profile.failed}`, DIM], [`KILLS ${profile.kills || 0}  NOTORIETY ${profile.notoriety || 0}/10  JUMPS ${profile.jumps || 0}`, (profile.notoriety || 0) > 3 ? RED : DIM], [`BOUNTIES TO CLAIM: ${(profile.vouchers || []).reduce((a, v) => a + v.amount, 0).toLocaleString('en-US')} CR`, DIM], [`CARGO ${(profile.cargo || []).length}/${svc.cargoMax ?? CARGO_MAX}: ${(profile.cargo || []).reduce((a, v) => a + v.value, 0).toLocaleString('en-US')} CR OF SALVAGE`, DIM], [`CREW ${(profile.crew || []).length}  PAID IN SHARES ${Math.round(profile.crewPaid || 0).toLocaleString('en-US')} CR`, DIM], [profile.plan ? `PAYMENT PLAN: ${Math.round(profile.plan.owed).toLocaleString('en-US')} CR OWED ON THE ${profile.plan.name.toUpperCase()}` : 'NO PAYMENT PLAN', profile.plan ? AMBER : DIM], ['', DIM], ['STANDING', GREEN]];
    for (const [f, v] of Object.entries(profile.standing)) lines.push([`${factionName(f).toUpperCase()}: ${standingWord(v).toUpperCase()} (${v > 0 ? '+' : ''}${v})`, DIM]);
    if (!Object.keys(profile.standing).length) lines.push(['NO ONE KNOWS YOU YET', DIM]);
    lines.forEach(([s, c], i) => text(ctx, s, X, Y + i * 8, c));
  } else if (tab === 'CONCOURSE') {
    if (port.kind !== 'station') text(ctx, 'NO CONCOURSE AT A SETTLEMENT: A STATION HAS ONE', X, Y, DIM);
    else {
      text(ctx, sep('ENTER: UP FROM THE HELM AND DOWN THE GANGWAY'), X, Y, AMBER);
      text(ctx, 'ONTO THE CONCOURSE: THE CONTRACTS OFFICE, THE', X, Y + 16, DIM);
      text(ctx, 'OUTFITTER, THE MARKET, THE BAR AND THE LOUNGE.', X, Y + 24, DIM);
      text(ctx, 'THE GANGWAY AT THE PAD GATE BRINGS YOU BACK.', X, Y + 40, DIM);
    }
  } else if (tab === 'LAUNCH') {
    text(ctx, sep(port.kind === 'station' ? 'ENTER LAUNCH: UP OFF THE PAD, OUT THROUGH THE SLOT' : 'ENTER LAUNCH: LIFT OFF THE PAD'), X, Y, AMBER);
  }
  if (svc.note) { const s = svc.note.toUpperCase(), w = textWidth(s); rect(ctx, [0, 0, 0], W / 2 - w / 2 - 3, H - 11, w + 6, 9, 0.8); text(ctx, s, W / 2 - w / 2, H - 9, WHITE); }
  else text(ctx, 'UP/DOWN  RIGHT/ENTER  LEFT BACK  ESC CLOSE', 4, H - 8, DIM);
}

export { clamp01, css };

/**
 * The GAME screen's rows (the first of the options' screens, once the options' only one: its UI size, screen fit and FPS
 * counter are on VIDEO now), in order, each by its id (the keys and the pointer act on the id: src/ui/pilot.js optionsKey).
 */
export const OPTION_ROWS = [
  { id: 'buttons', label: 'CONTROLLER' }, { id: 'padLayout', label: 'CONTROLLER LAYOUT' }, { id: 'stickResponse', label: 'STICK RESPONSE' },
  { id: 'invertWalk', label: 'INVERT Y ON FOOT' }, { id: 'invertFly', label: 'INVERT Y FLYING' }, { id: 'invertFlyX', label: 'INVERT X FLYING' },
  { id: 'invertLookX', label: 'INVERT FREE LOOK X' }, { id: 'invertLookY', label: 'INVERT FREE LOOK Y' }, { id: 'reticle', label: 'RETICLE' }, { id: 'hints', label: 'HINTS' },
  { id: 'invertChaseX', label: 'INVERT CHASE LOOK X' }, { id: 'invertChaseY', label: 'INVERT CHASE LOOK Y' }, { id: 'raceMap', label: 'RACE MAP' }, { id: 'raceDifficulty', label: 'RACE DIFFICULTY' },
  { id: 'rumble', label: 'CONTROLLER RUMBLE' }, { id: 'triggerRumble', label: 'TRIGGER RUMBLE' }, { id: 'testRumble', label: 'TEST RUMBLE' },
  { id: 'version', label: 'VERSION' }, { id: 'back', label: 'BACK' },
];
/** A row's line at the foot of the options, when it's picked. */
function optionNote(id, o) {
  if (o.notes && o.notes[id]) return o.notes[id];
  if (id === 'stickResponse') return 'THE STICKS\' TRAVEL: LINEAR, OR FINE (FINER NEAR THE MIDDLE, FULL AT THE EDGE). PITCH AND YAW REACH FULL IN A CORNER EITHER WAY';
  if (id === 'padLayout') return 'THE PAD\'S LAYOUT AS THE BROWSER REPORTS IT. NOT RECOGNIZED: ITS BUTTONS ARE NAMED BY POSITION; ENTER USES IT ALONGSIDE A STANDARD PAD (REBIND ON CONTROLS)';
  if (id === 'invertChaseX' || id === 'invertChaseY') return 'THE CHASE CAMERA IN FREE LOOK, AND THE SPEEDER\'S LOOK AROUND: ITS OWN WAY ROUND';
  if (id === 'raceMap') return 'THE SPEEDER\'S MINIMAP: FLAT, OR TILTED IN 3D. AUTO: 3D WHERE THE TRACK CLIMBS OR FORKS';
  if (id === 'raceDifficulty') return 'THE SPEEDER RACES\' RIVALS: EASY, NORMAL (A GOOD PLAYER WORKS FOR FIRST) OR HARD (THEY CAN BEAT YOU). THE BOARD SHOWS THE FIELD';
  if (id === 'rumble') return 'THE PAD\'S MOTORS: OFF, LOW, MEDIUM OR HIGH. CHROME AND EDGE: YES. FIREFOX: BASIC. SAFARI: NONE';
  if (id === 'triggerRumble') return 'THE TRIGGERS\' OWN MOTORS (THROTTLE, BOOST, BRAKE): XBOX PADS ON WINDOWS, IN CHROME OR EDGE ONLY';
  if (id === 'testRumble') return 'ENTER: THE MOTORS IN TURN, STRONG, WEAK, BOTH, THEN THE TRIGGERS WHERE THE PAD HAS THEM';
  if (id === 'version') return o.versionNote || 'THE LATEST COMMIT ON GITHUB';
  if (id === 'reticle') return 'THE GUNS\' OWN AIM DOTS SHOW EITHER WAY';
  if (id === 'hints') return 'AFTER A FEW IDLE SECONDS, A LINE SAYS WHAT TO DO NEXT. ON OR OFF; BANNERS AND THE MODE ARE ALWAYS ON';
  if (id === 'invertLookX' || id === 'invertLookY') return 'YOUR HEAD IN FREE LOOK, APART FROM THE SHIP\'S AIM';
  if (id === 'invertFlyX') return 'THE SHIP\'S YAW: THE STICK AND THE MOUSE';
  if (id === 'buttons') return `THE BUTTONS SHOWN AS: ${o.buttonSample || ''}`;
  return sep('LEFT/RIGHT ADJUST  ENTER TOGGLE  ESC BACK');
}

/**
 * An options screen: a title and rows, each a label and its value, the picked row's note at the foot. The GAME screen's
 * (the default: the controller's buttons, the inverts, the reticle, the version, back) and the AUDIO screen's (its
 * volume sliders) are this one drawn from different rows. o: { sel, title ('GAME'), rows (OPTION_ROWS), values: { id:
 * its value's text, true/false for ON/OFF, or { slider: 0..1, text } for a slider }, notes: { id: its line }, versionNote,
 * buttonSample }. Returns each row's box (a slider's with its track's ends), in the rows' order.
 */
export function drawOptions(ctx, o) {
  backdrop(ctx, [0, 0, 0], 0.55);
  const rows = o.rows || OPTION_ROWS;
  const NOTE = 2, ROW = Math.min(9, Math.floor((H - 4 - 29 - NOTE * 7) / rows.length)), w = 220, h = 29 + NOTE * 7 + rows.length * ROW, // (9 px a row, tighter when the rows would overflow the 180)
  x = Math.round((W0 - w) / 2), y = Math.round((H - h) / 2), vals = o.values || {};
  panel(ctx, x, y, w, h, 0.94);
  heading(ctx, o.title || 'GAME', x + 8, y + 7, GREEN);
  ptrReset();
  const bnd = [x + 1, y + 1, w - 2, h - 2];
  const boxes = rows.map(({ id, label }, i) => {
    const yy = y + 21 + i * ROW, box = [x + 4, yy - 2, w - 8, ROW - 1], on = i === o.sel, v = vals[id];
    box.id = id;
    if (on) { rect(ctx, [36, 70, 58], ...box, 0.9); ptrOffer(box, [textBox(label, x + 10, yy)], bnd); }
    text(ctx, label, x + 10, yy, on ? WHITE : GREEN);
    if (v && typeof v === 'object') {
      // a slider: its track, its fill, the knob, and what it's at in words
      const t0 = x + 64, t1 = x + w - 52, kx = Math.round(t0 + Math.max(0, Math.min(1, v.slider)) * (t1 - t0));
      rect(ctx, [30, 44, 40], t0, yy + 1, t1 - t0, 3); rect(ctx, on ? [120, 230, 170] : [80, 150, 120], t0, yy + 1, kx - t0, 3);
      rect(ctx, on ? WHITE : [180, 220, 200], kx - 1, yy - 1, 3, 7);
      text(ctx, v.text, x + w - 10 - textWidth(v.text), yy, on ? WHITE : AMBER);
      if (on) ptrOffer(box, [textBox(label, x + 10, yy), textBox(v.text, x + w - 10 - textWidth(v.text), yy)], bnd);
      box.slider = [t0, t1];
    } else if (v != null) {
      const s = typeof v === 'boolean' ? (v ? 'ON' : 'OFF') : String(v);
      text(ctx, s, x + w - 10 - textWidth(s), yy, on ? WHITE : AMBER);
      if (on) ptrOffer(box, [textBox(label, x + 10, yy), textBox(s, x + w - 10 - textWidth(s), yy)], bnd);
    }
    return box;
  });
  const row = rows[o.sel];
  // (the picked row's note, in the frame's width: two lines at most, the room for both always kept)
  wrapPx(sep(optionNote(row ? row.id : 'back', o)), w - 16).slice(0, NOTE).forEach((l, i) => text(ctx, l, x + 8, y + h - 8 - NOTE * 7 + i * 7, DIM));
  drawPointer(ctx, `${o.title || 'GAME'}:${x},${y},${w},${h}`, PX, PY, 1, [-PX, -PY, UW, UH]);
  return boxes;
}

/**
 * The GRAPHICS screen's rows, in order: the preset first; the settings it sets; then the ones that are a matter of
 * taste (a line between); what draws (the renderer: the processor or the graphics card) and a row on what a browser
 * can't do (a line above them); and back. The ids are graphics.js's (src/render/graphics.js).
 */
export const GRAPHICS_ROWS = ['preset', 'renderScale', 'aa', 'bloom', 'fog', 'shafts', 'ao', 'shadows', 'detail', 'clouds3d', 'dof', 'upscale', 'sharpen', 'motionBlur', 'camLag', 'speedFx', 'grain', 'fringes', 'corners', 'tone', 'bakedLight', 'planetshine', 'palette', 'dither', 'navGrid', 'fpsCap', 'renderer', 'browser', 'back'];
/**
 * The VIDEO screen's rows (the graphics' above, with the display's: the FIELD OF VIEW, the UI's size, how the picture fills the screen,
 * the FPS counter, which came from the old general options, and the HUD's style), in order. Their ids besides graphics.js's are the
 * options' own (src/ui/pilot.js graphicsRows).
 */
export const VIDEO_ROWS = [...GRAPHICS_ROWS.slice(0, GRAPHICS_ROWS.indexOf('renderer')), 'fov', 'uiSize', 'screen', 'fps', 'hudStyle', ...GRAPHICS_ROWS.slice(GRAPHICS_ROWS.indexOf('renderer'), GRAPHICS_ROWS.indexOf('browser')), 'bench', ...GRAPHICS_ROWS.slice(GRAPHICS_ROWS.indexOf('browser'))];
/** The rows as shown for a HUD style: VISOR adds its own two (the compass and the radar) after HUD STYLE; any other style is VIDEO_ROWS. */
export const videoRows = (style) => (style === 'visor' ? VIDEO_ROWS.flatMap((id) => (id === 'hudStyle' ? [id, 'visorCompass', 'visorRadar'] : [id])) : VIDEO_ROWS);

/**
 * The graphics settings, at the left (no backdrop: the game is drawn on behind, so a change shows as it's made): each
 * row and its value, the picked one's note at the foot (two lines at most), a frame's time in the corner. As tall as
 * the UI layer lets it be; when the rows don't all fit, a window on them that scrolls, the picked row always in it, a
 * bar down the right showing where it is. o: { sel, rows: { id: { label, value, note } }, ms, top (the first row
 * wanted in view) }. Returns each row's box, in GRAPHICS_ROWS' order (one out of view an empty box at the window's
 * edge), and on the list: top (the first row in view), fit (how many are), bar (the scroll bar's track, or null) and
 * thumb (its thumb's top and bottom).
 */
export function drawGraphics(ctx, o) {
  const IDS = o.ids || GRAPHICS_ROWS; // (VIDEO_ROWS, on the screen as the game shows it)
  const ROW = 8, N = IDS.length, w = 184, x = 4 - PX; // (at the screen's own left edge)
  // (the layer's height, the panel's window placed in it at PY: as many rows as fit, above the header and the notes)
  const room = Math.max(H, UH), fit = Math.max(3, Math.min(N, Math.floor((room - 38) / ROW))), h = 38 + fit * ROW;
  const y = Math.max(-PY, Math.round((room - h) / 2) - PY);
  const sel = Math.max(0, Math.min(N - 1, o.sel || 0));
  let top = Math.max(0, Math.min(N - fit, o.top || 0));
  if (sel < top) top = sel; else if (sel >= top + fit) top = sel - fit + 1;
  panel(ctx, x, y, w, h, 0.94);
  heading(ctx, o.title || 'GRAPHICS', x + 8, y + 6, GREEN);
  if (o.ms) { const s = `${o.ms.toFixed(1)} MS A FRAME`; text(ctx, s, x + w - 8 - textWidth(s), y + 6, DIM); }
  const y0 = y + 18, scroll = fit < N, rw = w - (scroll ? 12 : 8);
  ptrReset();
  const bnd = [x + 1, y + 1, w - 2, h - 2];
  const boxes = IDS.map((id, i) => {
    const r = o.rows[id] || { label: id.toUpperCase() }, k = i - top;
    if (k < 0 || k >= fit) { const b = [x + 4, k < 0 ? y0 - 2 : y0 - 2 + fit * ROW, rw, 0]; b.id = id; return b; } // (out of view)
    const yy = y0 + k * ROW, box = [x + 4, yy - 2, rw, ROW], on = i === sel;
    box.id = id;
    // a faint line under the preset, between the settings it sets and the matters of taste, and above what draws
    if (k > 0 && (id === 'renderScale' || id === 'upscale' || id === 'renderer' || id === 'fov')) rect(ctx, DIM, x + 6, yy - 2, rw - 4, 1, 0.3);
    if (on) { rect(ctx, [36, 70, 58], ...box, 0.9); ptrOffer(box, [textBox(r.label, x + 10, yy)], bnd); }
    text(ctx, r.label, x + 10, yy, on ? WHITE : id === 'browser' ? DIM : GREEN);
    if (r.value != null) { const s = String(r.value); text(ctx, s, x + 4 + rw - 6 - textWidth(s), yy, on || id === 'preset' ? WHITE : AMBER); if (on) ptrOffer(box, [textBox(r.label, x + 10, yy), textBox(s, x + 4 + rw - 6 - textWidth(s), yy)], bnd); }
    return box;
  });
  boxes.top = top; boxes.fit = fit; boxes.bar = null;
  if (scroll) {
    // the scroll bar: its track the window's height, the thumb the share of the rows in view, where they are
    const tx = x + w - 6, ty = y0 - 2, th = fit * ROW, t0 = ty + Math.round((top / N) * th), t1 = ty + Math.round(((top + fit) / N) * th);
    rect(ctx, DIM, tx, ty, 2, th, 0.35);
    rect(ctx, GREEN, tx, t0, 2, Math.max(2, t1 - t0), 0.9);
    boxes.bar = [tx - 2, ty, 6, th]; boxes.thumb = [t0, t1];
  }
  const row = o.rows[IDS[sel]];
  wrapPx(row && row.note ? row.note : sep('LEFT/RIGHT CHANGE  ESC BACK'), w - 16).slice(0, 2).forEach((l, i) => text(ctx, l, x + 8, y + h - 15 + i * 7, DIM));
  drawPointer(ctx, `${o.title || 'GRAPHICS'}:${x},${y},${w},${h}`, PX, PY, 1, [-PX, -PY, UW, UH]);
  return boxes;
}

/** The pause screen over the game: where you are, that it's saved, and what next. Returns each item's box, for a tap. */
export function drawPause(ctx, o) {
  backdrop(ctx, [0, 0, 0], 0.55);
  // (o.foot: a dim line under the menu, the galaxy's seed, so a player can note it and find a world again)
  const w = 196, h = 30 + o.lines.length * 9 + o.items.length * 12 + (o.foot ? 11 : 0), x = Math.round((W0 - w) / 2), y = Math.round((H - h) / 2);
  panel(ctx, x, y, w, h, 0.92);
  heading(ctx, o.title || 'PAUSED', x + 8, y + 7, GREEN);
  o.lines.forEach((l, i) => text(ctx, cutPx(l, w - 16), x + 8, y + 18 + i * 9, i === 0 ? WHITE : DIM));
  const y0 = y + 22 + o.lines.length * 9;
  if (o.foot) text(ctx, cutPx(o.foot, w - 16), x + 8, y0 + o.items.length * 12 + 2, DIM);
  ptrReset();
  const boxes = o.items.map((it, i) => {
    const yy = y0 + i * 12, box = [x + 4, yy - 3, w - 8, 11];
    if (i === o.sel) { rect(ctx, [36, 70, 58], ...box, 0.9); ptrOffer(box, [textBox(it, x + 10, yy)], [x + 1, y + 1, w - 2, h - 2]); }
    text(ctx, it, x + 10, yy, i === o.sel ? WHITE : GREEN);
    return box;
  });
  drawPointer(ctx, `${o.title || 'PAUSED'}:${x},${y},${w},${h}`, PX, PY, 1, [-PX, -PY, UW, UH]);
  return boxes;
}
