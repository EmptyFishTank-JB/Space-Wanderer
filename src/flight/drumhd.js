// The built drum on the card (drum2): the Blender hull in its three LODs, the hangar and the lamps the game drives, as polygons for the models pass in its
// station mode, and which of them to draw at a distance. The hull's LOD plan is the models' (src/models/hdm.js lodPlan: switches by the drum's size in the
// actual picture's pixels, a dithered crossfade over a band, hysteresis); the hangar is drawn only near the slot; each LOD, with what the station's kind builds
// round it and the lamps, is one mesh made once. Until the models have loaded (or where ?models=classic) it answers null and the hand-coded drum is drawn (models.js).
import { hdModel, planFor, loadHdModel } from '../models/index.js';
import { stationExtras } from './models.js';
import { drumLamps } from './drumlamps.js';

const cache = new Map();
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** One LOD of a built station model as station-mode polygons: a triangle each, the atlas on the textured ones (with its mips), the interior's turned to hangar lighting. */
export function stationPolysOf(model, lod) {
  const L = model.lods[lod], out = [], M = model.materials, P = model.parts;
  for (let t = 0; t < L.tris; t++) {
    const m = M[L.mat[t]], part = P[L.part[t]], a = L.idx[t * 3], b = L.idx[t * 3 + 1], c = L.idx[t * 3 + 2];
    const pts = [a, b, c].map((i) => [L.pos[i * 3], L.pos[i * 3 + 1], L.pos[i * 3 + 2]]);
    const nn = cross3([pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]], [pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]]), l = Math.hypot(nn[0], nn[1], nn[2]);
    if (l < 1e-9) continue;
    const inner = !!part.inner, kind = inner && m.kind === 'ext' ? 'int' : m.kind;
    const f = { pts, n: [nn[0] / l, nn[1] / l, nn[2] / l], c: m.tex ? [L.color[t * 3], L.color[t * 3 + 1], L.color[t * 3 + 2]] : m.color.slice(), kind };
    if (m.tag) f.tag = m.tag;
    if (inner) f.inner = true;
    if (m.tex && (kind === 'ext' || kind === 'int')) {
      f.tex = L.atlas; f.uv = [a, b, c].map((i) => [L.uv[i * 2] / 16, L.uv[i * 2 + 1] / 16]); f.tone = 1;
      f.cen = [(pts[0][0] + pts[1][0] + pts[2][0]) / 3, (pts[0][1] + pts[1][1] + pts[2][1]) / 3, (pts[0][2] + pts[1][2] + pts[2][2]) / 3];
      f.rad = Math.max(...pts.map((q) => Math.hypot(q[0] - f.cen[0], q[1] - f.cen[1], q[2] - f.cen[2])));
    }
    out.push(f);
  }
  return out;
}

/** The mast tips of the built hull (its `beacons` attach points), for the beacon lamps. */
export const beaconsOf = (hull) => ((hull && hull.attach && hull.attach.beacons) || []).map((b) => b.p);

/** The outside of a station's type at a hull LOD: the hull, the lamps outside, what its kind builds round it. One array a (type, LOD), made once. */
function outside(type, lod, hull) {
  const k = `out:${type}:${lod}`;
  let a = cache.get(k);
  if (!a) {
    a = stationPolysOf(hull, lod).concat(drumLamps(beaconsOf(hull), 'outside'), stationExtras(type));
    cache.set(k, a);
  }
  return a;
}
/** The hangar, the tunnel and their lamps (the pads are lifts: bays.js). */
function inside(hang) {
  let a = cache.get('in');
  if (!a || a.model !== hang) { a = stationPolysOf(hang, 0).concat(drumLamps(null, 'inside')); a.model = hang; cache.set('in', a); }
  return a;
}

/** Past this distance (m) of the station the hangar is not drawn at all (it is seen only through the slot, 3 pixels wide here; drum3: was 7 km, where the lit inside dropped out of a 6 pixel slot and made the biggest step of the fly-away). */
export const HANGAR_DRAW_M = 16000;

/**
 * What to draw of a station at a distance, as meshes of the models pass: [{ label, src, kind }] with a dither share where two LODs cross (t: the finer
 * LOD's share, its `fine` entry the finer one) and the hangar's. Null while the built models have not loaded (the hand-coded station is drawn). key: remembers the LOD plan.
 */
export function stationParts(type, dm, focal, key, front, inside_) {
  const hull = hdModel('drum'), hang = hdModel('drum-hangar');
  if (!hull || !hang) return null; // (both: it is one station; the hand-coded one is drawn until they have loaded)
  const px = (hull.size.diameter * focal) / Math.max(1, dm), plan = planFor(hull, px, `station:${key}`), out = [];
  const lodMesh = (lod) => ({ label: `station:${type}:hd${lod}`, src: outside(type, lod, hull), kind: 'poly' });
  const a = lodMesh(plan.lod);
  if (plan.other !== undefined) out.push({ ...a, fine: true, t: plan.t }, { ...lodMesh(plan.other), fine: false, t: plan.t });
  else out.push(a);
  if (dm < HANGAR_DRAW_M && (inside_ || front)) out.push({ label: 'station:hd:hangar', src: inside(hang), kind: 'poly', interior: true });
  return out;
}
export const resetDrumCache = () => cache.clear();
/**
 * Every mesh a station of `type` may draw, coarsest first (its hull's LODs, then the hangar), once preloadStation has made their polygons: the card bakes and
 * sends them ahead of their first draw (gpu-models-draw.js prefetchStation), so an approach never waits a frame on a LOD or the hangar. Null until then.
 */
export function stationPrefetchParts(type) {
  const w = warm.get(type || 'drum'), hull = hdModel('drum'), hang = hdModel('drum-hangar');
  if (!w || w.state !== 'ready' || !hull || !hang) return null;
  const out = [];
  for (let lod = hull.lods.length - 1; lod >= 0; lod--) out.push({ label: `station:${type}:hd${lod}`, src: outside(type, lod, hull), kind: 'poly' }); // (the labels and arrays stationParts draws)
  out.push({ label: 'station:hd:hangar', src: inside(hang), kind: 'poly', interior: true });
  return out;
}

/** A station nearer than this (km) has its built model loaded and its polygons made, before it can be drawn at all (it is a speck beyond 90 km, drawn as ever). */
export const PRELOAD_KM = 600;
const warm = new Map(); // type -> { state: 'loading' | 'ready' }
/**
 * Bring a station's built model in ahead of its first draw (the load of the hull's and hangar's modules, the polygons of its LODs made one a task so no frame holds a long one): a
 * game that starts docked, or a flight that comes within PRELOAD_KM of a drum, never shows the hand-coded drum swapped for the built one. st: a station of the scene (type, c);
 * cam: the eye ({ p } km), or null for "now": the save's own location. Safe to call every frame (it does its work once a type).
 */
export function preloadStation(st, cam = null) {
  if (!st || (st.type && st.type !== 'drum' && !STATION_KINDS.has(st.type))) return null;
  if (cam && st.c && Math.hypot(st.c[0] - cam.p[0], st.c[1] - cam.p[1], st.c[2] - cam.p[2]) > PRELOAD_KM) return null;
  const type = st.type || 'drum';
  let w = warm.get(type);
  if (w) return w.promise;
  w = { state: 'loading' };
  warm.set(type, w);
  const later = () => new Promise((ok) => setTimeout(ok, 0));
  w.promise = Promise.all([loadHdModel('drum'), loadHdModel('drum-hangar')]).then(async ([hull, hang]) => {
    if (!hull || !hang) { w.state = 'failed'; return null; }
    for (const lod of [1, 2, 0]) { outside(type, lod, hull); await later(); }
    inside(hang); await later();
    w.state = 'ready';
    return true;
  }).catch(() => { w.state = 'failed'; return null; });
  return w.promise;
}
/** Every station kind builds on the drum (stationtypes.js): they all draw the same built hull. */
const STATION_KINDS = new Set(['drum', 'wheel', 'pylons', 'spire', 'orb', 'cylinder', 'rock', 'patchwork']);
