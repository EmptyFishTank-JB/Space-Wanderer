// The herds by species (herds.js) as instances of the models' pass (gpu-models.js), card only: each animal its species' mesh at the level of detail its
// size in the picture asks for (a dithered crossfade between two inside a band round each size, so none pops in), posed by its own row of the xf table
// (the species' rig), mixed in by the share that shows as it comes into reach, with a dithered dark disc under the near ones to stand it on the ground.
import { v3 } from './world3d.js';
import { MODE } from './gpu-models.js';
import { faunaModel, wantFauna, loadFaunaNow, levelLabel } from '../fauna/herd-warm.js';

/** The animals posed in one picture at most (the draw layer's rows of the xf table, less the Beetle's). */
export const HERD_MAX = 200;
/** The crossfade's band round each level's size (a share of it each way). */
export const HERD_BAND = 0.15;
/** Under this many pixels long an animal is not drawn. */
const MIN_PX = 1.5;
/** The near animals' ground disc: to this far (m). */
const SHADE_M = 140;

const smooth = (t) => { const x = t < 0 ? 0 : t > 1 ? 1 : t; return x * x * (3 - 2 * x); };

/**
 * A species' model, or null while it is on its way (herd-warm.js makes it a slice a frame, from when its world is near; asked for here it is wanted
 * now, and the animals that waited for it fade in once it comes rather than pop).
 */
export function speciesModel(sp) {
  const m = faunaModel(sp);
  if (m) return m;
  wantFauna(sp, null, true);
  sp.waited = true;
  return null;
}
/** Every species' model loaded (tools and tests wait for it). */
export async function loadHerdModels(species) { await loadFaunaNow(species); }
const nowS = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;

/** The levels to draw at a size of `px` pixels long (lodPx: the least size of the full and of the light level): [[level, dither]] (dither 0: all of it). */
export function herdLevels(px, lodPx, band = HERD_BAND) {
  for (let i = 0; i < lodPx.length; i++) {
    const lo = lodPx[i] * (1 - band), hi = lodPx[i] * (1 + band);
    if (px >= hi) return [[i, 0]];
    if (px > lo) { const t = smooth((px - lo) / (hi - lo)); return t <= 0.001 ? [[i + 1, 0]] : t >= 0.999 ? [[i, 0]] : [[i, t], [i + 1, -t]]; }
  }
  return [[lodPx.length, 0]];
}

const discs = new Map();
/** The disc under an animal: a flat dark sixteen-sided shape, drawn through a screen door; rx, ry its half length and width (the Frosthorn's by default). */
export function shadePolys(rx = 2.2, ry = 1.05) {
  const key = `${rx.toFixed(2)}:${ry.toFixed(2)}`;
  let disc = discs.get(key);
  if (disc) return disc;
  const P = (i) => { const a = (i * Math.PI * 2) / 16; return [Math.cos(a) * rx - 0.05, Math.sin(a) * ry, 0.07]; };
  disc = [];
  for (let i = 0; i < 16; i++) disc.push({ pts: [[-0.05, 0, 0.07], P(i), P(i + 1)], n: [0, 0, 1], c: [30, 40, 66], kind: 'int', noCull: true });
  discs.set(key, disc);
  if (discs.size > 64) discs.delete(discs.keys().next().value); // (a wild species' own size each: kept to the last 64, docs/crash-memory/README.md)
  return disc;
}

/** The ground's slope under an animal in its own axes ([rise a meter ahead, rise a meter to its +y]), from the east and north rise its place keeps (herds.js, wild-herds.js). */
export function slopeIn(at, hd) {
  if (!at || at.gE == null) return null;
  const c = Math.cos(hd), s = Math.sin(hd);
  return [at.gE * c + at.gN * s, -at.gE * s + at.gN * c];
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
    const { sp, m } = a, model = speciesModel(sp); // (a.flat: no ground under it to stand on, a flier or a swimmer)
    if (!model) continue;
    // (a species that kept animals waiting fades in as it comes; one made ready ahead, as it should be, is there at once)
    if (sp.waited && model.readyS == null) model.readyS = nowS();
    const share = a.share * (model.readyS == null ? 1 : smooth((nowS() - model.readyS) / 1.2));
    if (share <= 0.01) continue;
    const slope = a.flat ? null : slopeIn(m.at, a.state.hd), state = slope ? { ...a.state, slope } : a.state;
    const px = (focal * (sp.lengthM || model.dimensions.length) * m.scale) / Math.max(1, a.dist);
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
      pad: -1, lights: 1, excl: 0, inside: 0, front: 0, tint: [0, 0, 0], fade: share < 0.999 ? share : 0,
    };
    I.row = m.row = sp.pose(model.bones, state, m.row);
    for (const [level, dither] of herdLevels(px, sp.lodPx)) out.push({ I: { ...I, dither }, label: levelLabel(sp, level), src: model.levels[level] });
    // (the dark disc on the ground under it: the Frosthorn's own, a wild species' by its size; none under a flier, nor under a swimmer in the water)
    const sh = model.shade === undefined ? [2.2, 1.05] : model.shade, k = a.shade == null ? 1 : a.shade;
    if (sh && k > 0 && a.dist < SHADE_M) out.push({ I: { ...I, row: null, fade: 0, dither: 0.5 * k * share * smooth((SHADE_M - a.dist) / 30), sun: 0, top: 0, amb: 0.45 }, label: sh[0] === 2.2 && sh[1] === 1.05 ? 'herd:shade' : `herd:shade:${sp.id}`, src: shadePolys(sh[0], sh[1]) });
    n++;
  }
  return out;
}
