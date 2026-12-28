// The Trailglass Beetle on the card (src/flight/gpu-models.js asks here for the meshes a rover model draws, and for its moving parts posed): which levels at what size
// (the exports' own three, with the LOD rule's dithered crossfade between them: src/models/hdm.js lodPlan), its glass drawn apart and dithered (the card's glass is solid:
// a screen door shows the cabin through it, and none at all with the eye inside), its cabin only from inside or close by, its rear kit and roof kit, and the rig's posed
// polygons for what is away from rest. Pure: no DOM.
import { glassWxNow } from '../flight/gpu-wx-ground-glsl.js';
import { beetleModel, beetlePolys, rigOf, posePoly, restState, readoutTiles, hudGrid, holoTiles, holoGrid, BEETLE } from './trailglass.js';
import { lodPlan } from '../models/hdm.js';
import { SCREEN_TILES, SCREEN_MONITOR } from './beetle-hud-layout.js';

/** Whether the Beetle model replaces the hand-coded rover: on unless the page asks ?beetle=classic (or the module has not loaded: the hand-coded one is drawn till it has). */
let classic = null;
export function beetleClassic() {
  if (classic !== null) return classic;
  let q = '';
  try { q = (globalThis.location && globalThis.location.search) || ''; } catch (e) { q = ''; }
  return /[?&]beetle=classic\b/.test(q);
}
export function setBeetleClassic(v) { classic = v == null ? null : !!v; }
export const beetleOn = () => !beetleClassic() && !!beetleModel();

/** The LODs by the model's length in the picture (px): the full level from here down to lodPx[0], the exports' light one to lodPx[1], then the lightest. Sized for the game's pixel look: a tire is a few pixels at these. */
export const LOD_PX = [64, 24, 0];
const planModel = { lodPx: LOD_PX, lods: [0, 1, 2] };
const mem = new Map();
/** The plan for a size, with the size each rover was last planned at kept (hysteresis: a size that barely moved keeps its plan). */
export function lodOf(px, id) {
  const last = mem.get(id), p = lodPlan(planModel, px, last == null ? null : last);
  mem.set(id, p.px);
  return p;
}
export const resetBeetleLods = () => { mem.clear(); tilesAt = null; gridAt = null; holoAt = null; holoGridAt = null; };

/** Is the eye in the cabin or close enough to look into it through a door (q: the eye in the model's frame, m). */
export function eyeNearCab(q) {
  if (!q) return false;
  const c = [1.4, 0, 2.5], d = Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]);
  return d < 6;
}
export function eyeInCab(q) { return !!q && q[0] > -0.8 && q[0] < 3.7 && Math.abs(q[1]) < 1.3 && q[2] > 1.4 && q[2] < 3.7; }

const box = (x, y, z, c, kind = 'ext') => {
  const [x0, x1] = x, [y0, y1] = y, [z0, z1] = z, P = (a, b, d) => [a, b, d];
  const F = (pts, n) => ({ pts, n, c, kind });
  return [
    F([P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], [1, 0, 0]), F([P(x0, y1, z0), P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1)], [-1, 0, 0]),
    F([P(x1, y1, z0), P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1)], [0, 1, 0]), F([P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], [0, -1, 0]),
    F([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], [0, 0, 1]), F([P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0), P(x0, y0, z0)], [0, 0, -1]),
  ];
};
const caches = { roof: new Map(), kit: new Map() };
/** The roof kit on the utility mount (the layout's: x -0.368, z 3.613): the lift's survey antenna, or a work light. */
export function roofPolys(kind) {
  if (caches.roof.has(kind)) return caches.roof.get(kind);
  const [mx, , mz] = beetleModel().layout.points.utility_mount.at, alloy = [150, 156, 162], dark = [48, 52, 58], out = box([mx - 0.2, mx + 0.2], [-0.2, 0.2], [mz, mz + 0.09], alloy);
  if (kind === 'worklight') out.push(...box([mx - 0.3, mx + 0.3], [-0.3, 0.3], [mz + 0.09, mz + 0.4], dark), ...box([mx + 0.3, mx + 0.33], [-0.26, 0.26], [mz + 0.14, mz + 0.34], [244, 221, 160], 'lamp'));
  else out.push(...box([mx - 0.04, mx + 0.04], [-0.04, 0.04], [mz + 0.09, mz + 0.95], dark), ...box([mx - 0.35, mx + 0.05], [-0.4, 0.4], [mz + 0.95, mz + 1.02], alloy), ...box([mx - 0.06, mx + 0.02], [-0.06, 0.06], [mz + 1.02, mz + 1.1], [100, 225, 198], 'lamp'));
  out.beetle = true; caches.roof.set(kind, out);
  return out;
}
/** A rear kit (models.js beetlePayloadMesh: the pallet, the passenger pod, the lab) set on the flatbed (x -4.42 .. -0.70, top 2.014), a fifth bigger than it was drawn for the old rover. */
export function kitPolys(kit, M) {
  if (!kit || kit === 'empty' || !M || !M.beetlePayloadMesh) return null;
  if (caches.kit.has(kit)) return caches.kit.get(kit);
  const s = 1.2, o = M.beetlePayloadSocket, at = [-2.56, 0, 2.014];
  const out = M.beetlePayloadMesh(kit).map((f) => ({ ...f, pts: f.pts.map(([x, y, z]) => [at[0] + x * s, at[1] + y * s, at[2] + z * s]) }));
  out.beetle = true; caches.kit.set(kit, out);
  return out;
}

const readoutCache = new WeakMap();
let tilesAt = null, gridAt = null, holoAt = null, holoGridAt = null, screenAt = null;
/** The windshield readouts as quads, each with its live texture (src/flight/roverscreens.js newRoverScreens): where the layout puts them on the bent glass, turned to the driver's eye. */
export function readoutPolys(screens) {
  let out = readoutCache.get(screens);
  if (out) return out;
  const model = beetleModel();
  const holo = !!(screens.glass && screens.glass.holo); // (the hologram placement: flat panels floating in the cab, trailglass.js holoTiles; else the glass's)
  const flat = !!(screens.screen || (screens.glass && screens.glass.screen)); // (the screen display, src/flight/roverhud.js: only the aft camera's monitor is in the cab, no marker sheet)
  if (flat) { if (!screenAt) screenAt = holoTiles(model, { ...SCREEN_MONITOR, tiles: SCREEN_TILES }); } else if (holo) { if (!holoAt) holoAt = holoTiles(model); } else if (!tilesAt) tilesAt = readoutTiles(model, beetlePolys({ level: 'near', glass: true }).filter((p) => p.part === 'cab_glass'));
  out = [];
  for (const [name, t] of Object.entries(flat ? screenAt : holo ? holoAt : tilesAt)) {
    const tex = screens.tex[name];
    if (!tex) continue;
    const [a, b, c] = t.corners, n0 = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])], l = Math.hypot(...n0) || 1;
    out.push({ pts: t.corners, n: [n0[0] / l, n0[1] / l, n0[2] / l], c: [255, 255, 255], kind: 'ext', tag: 'screen', tex, uv: [[0, 0], [tex.w, 0], [tex.w, tex.h], [0, tex.h]], two: true, noCull: true, part: `readout_${name}` });
  }
  // the glass HUD's marker sheet: a grid of quads on the glass over the HUD area, its texels running in degrees from the eye (trailglass.js hudGrid; src/flight/glasshud.js draws the markers in it)
  const mk = screens.tex.hud_markers, area = screens.glass && screens.glass.area;
  if (mk && area && !flat) {
    let grid;
    if (holo) { if (!holoGridAt) holoGridAt = holoGrid(model, area); grid = holoGridAt; } else { if (!gridAt) gridAt = hudGrid(model, beetlePolys({ level: 'near', glass: true }).filter((p) => p.part === 'cab_glass'), area); grid = gridAt; }
    for (const q of grid.quads) {
      const [a, b, c] = q.corners, n0 = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])], l = Math.hypot(...n0) || 1;
      out.push({ pts: q.corners, n: [n0[0] / l, n0[1] / l, n0[2] / l], c: [255, 255, 255], kind: 'ext', tag: 'screen', tex: mk, uv: q.uv.map(([u, v]) => [u * mk.w, v * mk.h]), two: true, noCull: true, part: 'readout_hud_markers' });
    }
  }
  out.beetle = true; readoutCache.set(screens, out);
  return out;
}

/**
 * The meshes a rover model draws, as gpu-models.js meshOf wants them: { label, src, kind, unique, blend?, also: [{ label, src, dither? }] } or null (not loaded, or classic).
 * m.bt: { eye: 'cab' | null (set by the pilot: the camera is in the cab), ... }; v: { dm, focal, q }.
 */
const glassWet = () => { const g = glassWxNow(); return g[0] + g[1] > 0; };
export function beetleMeshOf(m, v, M = null) {
  if (!beetleOn()) return null;
  const px = (BEETLE.length * v.focal) / Math.max(1, v.dm), plan = lodOf(px, m.id || 'rover'), inCab = m.bt.eye === 'cab' || eyeInCab(v.q), nearCab = inCab || eyeNearCab(v.q);
  const lvl = ['near', 'lod1', 'lod2'][plan.lod], out = (level) => beetlePolys({ level });
  const tag = (src) => { src.beetle = true; return src; };
  const main = (level, i) => ({ label: `bt:${level}`, src: tag(out(level)), kind: 'poly', unique: true, lod: i });
  const r = main(lvl, plan.lod);
  if (plan.other !== undefined) r.blend = { ...main(['near', 'lod1', 'lod2'][plan.other], plan.other), t: plan.t };
  const also = [];
  // the glass: a screen door over the cab, none with the eye in it (the pane would be in the way); a light level's own light glass at any distance
  if (!inCab) { const g = beetlePolys({ level: lvl, glass: true }); if (g.length) also.push({ label: `bt:${lvl}:glass`, src: tag(g), dither: 0.5 }); }
  else if (glassWet()) { const g = beetlePolys({ level: lvl, glass: true }); if (g.length) also.push({ label: `bt:${lvl}:glass`, src: tag(g), dither: 2 }); } // (the eye in the cab and the weather's water on the glass: the pane drawn only where the water is, gpu-models-glsl.js glassWater)
  if (plan.lod === 0 && nearCab) also.push({ label: 'bt:cab', src: tag(beetlePolys({ level: 'inside', groups: ['inside', 'frit'] })) });
  if (plan.lod === 0 && m.roverKit === 'empty') { const h = beetlePolys({ level: 'near', groups: ['hooks'] }); if (h.length) also.push({ label: 'bt:hooks', src: tag(h) }); }
  if (inCab && m.bt.screens) also.push({ label: 'bt:readouts', src: readoutPolys(m.bt.screens) });
  const roof = roofPolys(m.roverUtility === 'worklight' ? 'worklight' : 'survey'); also.push({ label: `bt:roof:${m.roverUtility === 'worklight' ? 'w' : 's'}`, src: roof });
  const kit = kitPolys(m.roverKit, M); if (kit) also.push({ label: `bt:kit:${m.roverKit}`, src: kit });
  r.also = also;
  return r;
}

let lastRig = null;
/** The rig for a model's state, kept while the state object is the same. */
export function rigFor(bt) {
  if (lastRig && lastRig.st === bt.st && lastRig.stamp === bt.stamp) return lastRig.rig;
  const rig = rigOf(beetleModel(), bt.st || restState());
  lastRig = { st: bt.st, stamp: bt.stamp, rig };
  return rig;
}

/**
 * The posed parts of a mesh entry for a rover model. On the card (gpuXf, the default): { excl: 0, polys: [], xf: { map (part name -> the affine that poses it), ids (part name -> its number on the polygons) } }: every
 * polygon stays in the static draw and the vertex shader poses it by its part's row of the instance's table (gpu-models.js F_XF): no polygon is made, baked or sent when a wheel's travel moves.
 * Otherwise (?btxf=0): { excl: the groups left out of its static draw (bits), polys: the posed polygons in their place, each { xf: true, p (the rest polygon), A (the map that poses it, or null) } }.
 */
export function beetlePosed(entry, m, gpuXf = true) {
  if (gpuXf) {
    const rig = rigFor(m.bt);
    return rig.groups.size || rig.map.size ? { excl: 0, polys: [], xf: { map: rig.map, ids: beetleModel().partIds } } : NONE;
  }
  // (kept while the rig's state has not moved, so the card's copy of the posed polygons is not made and sent again: gpu-models-draw.js)
  const key = `${m.bt.stamp}:${m.bt.st ? 1 : 0}`;
  if (entry.btPosed && entry.btPosed.key === key && entry.btPosed.st === m.bt.st) return entry.btPosed.val;
  const rig = rigFor(m.bt), out = [];
  let excl = 0;
  for (const name of rig.groups) {
    const id = entry.groups.get(name);
    if (!id) continue;
    excl |= 1 << (id - 1);
    // (each polygon as its rest shape and the map that poses it: gpu-models.js bakeDynamic poses the corners as it writes them, no polygon made a frame)
    for (const i of entry.byGroup.get(id) || []) { const p = entry.polys[i]; out.push({ xf: true, p, A: rig.map.get(p.part) || null }); }
  }
  const val = { excl, polys: out };
  entry.btPosed = { key, st: m.bt.st, val };
  return val;
}
const NONE = { excl: 0, polys: [] };
