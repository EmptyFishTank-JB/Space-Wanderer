// The built drum on the card (drum2): the Blender hull in its three LODs, the hangar and the lamps the game drives, as polygons for the models pass in its
// station mode, and which of them to draw at a distance. The hull's LOD plan is the models' (src/models/hdm.js lodPlan: switches by the drum's size in the
// actual picture's pixels, a dithered crossfade over a band, hysteresis); the hangar is drawn only near the slot; each LOD, with what the station's kind builds
// round it and the lamps, is one mesh made once. Until the models have loaded (or where ?models=classic) it answers null and the hand-coded drum is drawn (models.js).
import { hdModel, planFor } from '../models/index.js';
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

/** Past this distance (m) of the station the hangar is not drawn at all (it is seen only through the slot, a few pixels wide). */
export const HANGAR_DRAW_M = 7000;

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
