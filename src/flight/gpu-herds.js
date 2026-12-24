// The herds by species (herds.js) as instances of the models' pass (gpu-models.js), card only: each animal its species' mesh at the level of detail its
// size in the picture asks for (a dithered crossfade between two inside a band round each size, so none pops in), posed by its own row of the xf table
// (the species' rig), mixed in by the share that shows as it comes into reach, with a dithered dark disc under the near ones to stand it on the ground.
import { v3 } from './world3d.js';
import { MODE } from './gpu-models.js';
import { herdModel } from '../fauna/herd-model.js';

/** The animals posed in one picture at most (the draw layer's rows of the xf table, less the Beetle's). */
export const HERD_MAX = 200;
/** The crossfade's band round each level's size (a share of it each way). */
export const HERD_BAND = 0.15;
/** Under this many pixels long an animal is not drawn. */
const MIN_PX = 1.5;
/** The near animals' ground disc: to this far (m). */
const SHADE_M = 140;

const smooth = (t) => { const x = t < 0 ? 0 : t > 1 ? 1 : t; return x * x * (3 - 2 * x); };

const loaded = new Map(); // species id -> the model (herd-model.js), or a promise while it loads
/** A species' model, or null while it is on its way (asked for once). */
export function speciesModel(sp) {
  const m = loaded.get(sp.id);
  if (m) return m.levels ? m : null;
  loaded.set(sp.id, sp.load().then((mod) => { loaded.set(sp.id, herdModel(mod.MODEL)); }, (e) => { console.warn(`herds: ${sp.id}'s model did not load: ${e && e.message}`); }));
  return null;
}
/** Every species' model loaded (tools and tests wait for it). */
export async function loadHerdModels(species) {
  for (const sp of species) { speciesModel(sp); await loaded.get(sp.id); }
}

/** The levels to draw at a size of `px` pixels long (lodPx: the least size of the full and of the light level): [[level, dither]] (dither 0: all of it). */
export function herdLevels(px, lodPx, band = HERD_BAND) {
  for (let i = 0; i < lodPx.length; i++) {
    const lo = lodPx[i] * (1 - band), hi = lodPx[i] * (1 + band);
    if (px >= hi) return [[i, 0]];
    if (px > lo) { const t = smooth((px - lo) / (hi - lo)); return t <= 0.001 ? [[i + 1, 0]] : t >= 0.999 ? [[i, 0]] : [[i, t], [i + 1, -t]]; }
  }
  return [[lodPx.length, 0]];
}

let disc = null;
/** The disc under an animal: a flat dark sixteen-sided shape, drawn through a screen door. */
export function shadePolys() {
  if (disc) return disc;
  const P = (i) => { const a = (i * Math.PI * 2) / 16; return [Math.cos(a) * 2.2 - 0.05, Math.sin(a) * 1.05, 0.07]; };
  disc = [];
  for (let i = 0; i < 16; i++) disc.push({ pts: [[-0.05, 0, 0.07], P(i), P(i + 1)], n: [0, 0, 1], c: [30, 40, 66], kind: 'int', noCull: true });
  return disc;
}

/**
 * The instances of a picture's animals. `list`: Herds.frame's (nearest first). frame: { f, r, u (the camera's axes in the world's own, body-fixed, frame),
 * L (the star's direction there) }, eye (body-fixed km), focal (pixels). Returns [{ I, label, src }] for planScene; I.row is the animal's row of the xf table.
 */
export function herdInstances(list, frame, eye, focal) {
  const out = [], { f, r, u, L } = frame;
  let n = 0;
  for (const a of list) {
    if (n >= HERD_MAX) break;
    const { sp, m, state } = a, model = speciesModel(sp);
    if (!model) continue;
    const px = (focal * sp.lengthM * m.scale) / Math.max(1, a.dist);
    if (px < MIN_PX) continue;
    // the animal's axes: ahead (by its heading, along the ground), aside, up; pitched to the ground it stands on
    const c = Math.cos(state.hd), s = Math.sin(state.hd);
    let X = v3.add(v3.mul(a.herd.east, c), v3.mul(a.herd.north, s));
    const up = a.n, Z = up;
    X = v3.norm(v3.sub(X, v3.mul(Z, v3.dot(X, Z))));
    const Y = v3.norm(v3.cross(Z, X));
    const rel = v3.mul(v3.sub(a.G, eye), 1000), loc = (v) => [v3.dot(v, X), v3.dot(v, Y), v3.dot(v, Z)];
    const q = loc(v3.mul(rel, -1)), rows = [loc(r), loc(u), loc(f)], light = loc(L);
    // (the star, the snow's light back up and the sky's from above; dim at night)
    const day = smooth((light[2] + 0.08) / 0.25);
    const I = {
      mode: MODE.model, q, rows, L: light, U: [0, 0, 1], sun: day, top: 0.2 * day, amb: 0.14 + 0.2 * day, env: 1, sc: m.scale, thrust: 0, charge: 0, dm: a.dist, fineAt: 0, gear: 1, dark: 0,
      pad: -1, lights: 1, excl: 0, inside: 0, front: 0, tint: [0, 0, 0], fade: a.share < 0.999 ? a.share : 0,
    };
    I.row = m.row = sp.pose(model.bones, state, m.row);
    for (const [level, dither] of herdLevels(px, sp.lodPx)) out.push({ I: { ...I, dither }, label: `herd:${sp.id}:${level}`, src: model.levels[level] });
    if (a.dist < SHADE_M) out.push({ I: { ...I, row: null, fade: 0, dither: 0.5 * a.share * smooth((SHADE_M - a.dist) / 30), sun: 0, top: 0, amb: 0.45 }, label: 'herd:shade', src: shadePolys() });
    n++;
  }
  return out;
}
