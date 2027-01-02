// The registry of Blender-built models and the gate (?models=hd, the default; ?models=classic gives the hand-coded meshes of models.js back).
// A ship type, a settlement's tower... has an entry here when a model was built for it (tools/model-build.mjs); until its module has loaded (the
// first ask starts the load; Node tests await loadHdModel), and wherever the gate is off, nothing here answers and the caller draws the hand-coded mesh
// as ever (that is also what the processor renderer draws: a model of thousands of polygons is the card's).
import { decodeModel, bytesOfBase64, lodFor, lodPlan, polysOf } from './hdm.js';

/** id -> the module that holds the model (dynamic: a model's bytes are only fetched where it is drawn). */
export const HD_MODULES = {
  courser: () => import('./hd/courser.js'),
  'control-tower': () => import('./hd/control-tower.js'),
  // the drum station (drum2, tools/blender/models/drum*.py): the hull (3 LODs), the hangar, and a bay for each pad class
  drum: () => import('./hd/drum.js'),
  'drum-hangar': () => import('./hd/drum-hangar.js'),
  'drum-bay-s': () => import('./hd/drum-bay-s.js'),
  'drum-bay-m': () => import('./hd/drum-bay-m.js'),
  'drum-bay-l': () => import('./hd/drum-bay-l.js'),
};
/** The ship types (shiptypes.js ids, models.js mesh names) that have a built model. */
export const HD_SHIPS = ['courser'];

/** A model's size in the actual picture's pixels (its length, or its height, at the focal length and the distance; v.dm in m, v.focal in px of the picture drawn): the LOD sizes (lodPx) are these, so a hull keeps its fine LOD until it is a few pixels across at any render scale. */
const pxOf = (len, v) => (len * v.focal) / Math.max(1, v.dm);
const lodMem = new Map(); // key -> { px, at }: the size each model's last plan worked from (hysteresis); forgotten when not asked for a while
let lodTick = 0;
/** The plan for a model (a key to remember its size by: its id, else none) at a size, with the memory kept. */
export function planFor(model, px, key) {
  lodTick++;
  const mem = key != null ? lodMem.get(key) : null, p = lodPlan(model, px, mem ? mem.px : null);
  if (key != null) {
    lodMem.set(key, { px: p.px, at: lodTick });
    if (lodMem.size > 512) for (const [k, v] of lodMem) if (lodTick - v.at > 2048) lodMem.delete(k);
  }
  return p;
}
/** Forget the hysteresis memory (tests). */
export const resetLodMemory = () => { lodMem.clear(); lodTick = 0; };

let mode = null;
/** 'hd' (the default) or 'classic', from the page's ?models= unless set by setModelsMode (tests, a settings screen). */
export function modelsMode() {
  if (mode) return mode;
  let q = '';
  try { q = (globalThis.location && globalThis.location.search) || ''; } catch (e) { q = ''; }
  const m = /[?&]models=([a-z]+)/.exec(q);
  return m && m[1] === 'classic' ? 'classic' : 'hd';
}
export function setModelsMode(m) { mode = m === 'classic' || m === 'hd' ? m : null; }
export const hdOn = () => modelsMode() === 'hd';

const cache = new Map(); // id -> { state: 'loading' | 'ready' | 'failed', model, promise }
const polyCache = new Map();
/** Load (and decode) a model; resolves with it, or null if it is not in the registry or fails. */
export function loadHdModel(id) {
  let e = cache.get(id);
  if (e) return e.promise;
  const load = HD_MODULES[id];
  e = { state: 'loading', model: null };
  cache.set(id, e);
  e.promise = !load ? Promise.resolve(null).then((v) => { e.state = 'failed'; return v; }) : load().then((mod) => {
    e.model = decodeModel(mod.MANIFEST, bytesOfBase64(mod.BIN)); e.state = 'ready'; return e.model;
  }).catch((err) => { e.state = 'failed'; e.error = err; return null; });
  return e.promise;
}
/** The decoded model, now, or null (not loaded yet, or the gate is off); the first ask starts the load. */
export function hdModel(id) {
  if (!hdOn() || !HD_MODULES[id]) return null;
  const e = cache.get(id);
  if (!e) { loadHdModel(id); return null; }
  return e.state === 'ready' ? e.model : null;
}
/** A LOD's polygons, made once and kept (so the models pass sees the same array and keeps its baked mesh). */
export function hdPolys(id, lod, opts = {}) {
  const m = hdModel(id);
  if (!m) return null;
  const k = `${id}:${lod}:${opts.scale || 1}:${opts.tag || ''}`;
  let p = polyCache.get(k);
  if (!p) { p = polysOf(m, lod, opts); polyCache.set(k, p); }
  return p;
}

/** The old tower's box and its beacon stood in this box of the settlement's frame (models.js baseMesh): what the built tower replaces. */
const TOWER_BOX = [-8, 26, -17, 17, 0.2];
const inTower = (f) => f.pts.every((p) => p[0] >= TOWER_BOX[0] && p[0] <= TOWER_BOX[1] && p[1] >= TOWER_BOX[2] && p[1] <= TOWER_BOX[3] && p[2] >= TOWER_BOX[4]);
/** The settlement's polygons with the hand-coded tower left out and a built tower's LOD in (made once a LOD; `classic` is baseMesh()'s array). */
export function composeBase(classic, towerPolys) { return classic.filter((f) => !inTower(f)).concat(towerPolys); }
const baseCache = new Map(); // `${lod}` -> { classic, polys }

/** The mesh the card draws for a model entry of the scene: { label, src, kind, unique } or null (draw the hand-coded one). v: { dm (m), focal (px), w (the picture's width, px) }; classic: models.js's meshes, for the parts a built piece joins. */
export function hdMeshOf(m, v, classic) {
  if (!v) return null;
  const key = m.id != null ? m.id : null;
  if (m.mesh === 'base' && classic) {
    const mod = hdModel('control-tower');
    if (!mod) return null;
    const plan = planFor(mod, pxOf(mod.size.height, v), (key != null ? `base:${key}` : 'base') + (v.tag || '')), src0 = classic.baseMesh(); // (v.tag: a second view's own memory, the water's reflected view's)
    const of = (lod) => {
      let c = baseCache.get(lod);
      if (!c || c.classic !== src0) { c = { classic: src0, polys: composeBase(src0, hdPolys('control-tower', lod)) }; baseCache.set(lod, c); }
      return { label: `base:hd${lod}`, src: c.polys, kind: 'poly', unique: true, hd: lod };
    };
    const r = of(plan.lod);
    if (plan.other !== undefined) r.blend = { ...of(plan.other), t: plan.t };
    return r;
  }
  const id = m.mesh === 'npc' && m.cls ? m.cls.id : m.mesh;
  if (HD_SHIPS.includes(id)) {
    const mod = hdModel(id);
    if (!mod) return null;
    const plan = planFor(mod, pxOf(mod.size.length, v), (key != null ? `${id}:${key}` : id) + (v.tag || ''));
    const of = (lod) => ({ label: `${id}:hd${lod}`, src: hdPolys(id, lod), kind: 'poly', unique: true, hd: lod });
    const r = of(plan.lod);
    if (plan.other !== undefined) r.blend = { ...of(plan.other), t: plan.t }; // (both LODs are drawn, the finer by the share t of a screen-door dither: planScene)
    return r;
  }
  return null;
}
/** The faces of a ship type for the small processor-drawn previews (the shipyard's turning window): an HD LOD, or null. */
export function hdPreviewFaces(id) {
  if (!HD_SHIPS.includes(id)) return null;
  const mod = hdModel(id);
  return mod ? hdPolys(id, Math.min(1, mod.lods.length - 1)) : null;
}
