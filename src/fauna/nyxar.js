// Nyxar's own animals (the owner's concept sheets, assets/concepts/nyxar/: adapted, not copied), modeled by tools/blender/nyxar_fauna.py, imported by
// tools/fauna-import.mjs, moved by wild-rig.js and colored from their masks textures by wild-model.js. Three walk in herds (herds.js SPECIES_HERD: card
// only, Nyxar's alone) and one flies in flocks (wild-herds.js wildFliers, as a generated world's). Where they live: the Tar Strider and the Tarback
// Beetle keep mostly to the low ground by the lakes, the Mist Hound to the fog canyons (on version 3's ground, where the canyons are). Pure.
import { variantModelJob } from './wild-model.js';
import { wildPoseRow, rigPlan, GAITS } from './wild-rig.js';
import { regionAt, isLakeWorld } from '../flight/lakes.js';
import { canyonsOf } from '../flight/canyon-fog.js';
import { v3 } from '../flight/world3d.js';

const LOAD = {
  'nyxar-tarstrider': () => import('./data/nyxar-tarstrider.js'),
  'nyxar-tarback': () => import('./data/nyxar-tarback.js'),
  'nyxar-misthound': () => import('./data/nyxar-misthound.js'),
  'nyxar-skimmer': () => import('./data/nyxar-skimmer.js'),
};

/** Their colors, off the sheets (in wild.js genomeColors' shape: coat, belly, pattern, horn, bare skin, eye) and how much stripe and spot. */
export const NYXAR_COLORS = {
  'nyxar-tarstrider': { colors: { coat: [92, 68, 56], belly: [150, 122, 98], pattern: [196, 104, 52], keratin: [66, 52, 46], skin: [40, 30, 28], eye: [255, 170, 60] }, stripes: 0.25, spots: 0.85 },
  'nyxar-tarback': { colors: { coat: [132, 92, 50], belly: [96, 74, 56], pattern: [58, 38, 24], keratin: [176, 134, 78], skin: [60, 44, 34], eye: [240, 180, 80] }, stripes: 0, spots: 0.55 },
  'nyxar-misthound': { colors: { coat: [142, 140, 128], belly: [196, 190, 172], pattern: [58, 62, 58], keratin: [210, 204, 186], skin: [148, 118, 106], eye: [236, 196, 90] }, stripes: 0.85, spots: 0.25 },
  'nyxar-skimmer': { colors: { coat: [120, 84, 60], belly: [180, 150, 116], pattern: [66, 44, 34], keratin: [208, 188, 150], skin: [134, 82, 58], eye: [255, 190, 70] }, stripes: 0.3, spots: 0.4 },
};

/** A species' model job (herd-warm.js runs it): its module, its colors over its masks, and the rig's plan. */
function jobOf(id, sp) {
  return function* job(slice) {
    let M = null, err = null;
    LOAD[id]().then((m) => { M = m.MODEL; }, (e) => { err = e; });
    while (!M && !err) yield 'wait';
    if (err) throw err;
    const model = yield* variantModelJob(M, { id: sp.id, options: [], shape: {}, ...NYXAR_COLORS[id] }, slice);
    rigPlan(model);
    return model;
  };
}
/** The pose row by the wild rig; grazeK: how far of the way down the head goes (a tall animal's one-piece neck). */
const poseBy = (grazeK = 1) => (bones, state, into) => wildPoseRow({ bones, kind: bones.plan && bones.plan.kind }, grazeK === 1 ? state : { ...state, graze: state.graze * grazeK }, into);

/** Whether a direction lies within a fog canyon's floor. */
export function inCanyon(body, n) {
  const R = body.R * 1000;
  return canyonsOf(body).some((g) => v3.dot(n, g.c) > 0.99 && Math.abs(v3.dot(n, g.d) * R) < g.floorHalf && Math.abs(v3.dot(n, g.t) * R) < g.len);
}
// (version 3's ground has no lakes yet: there, a share between the two everywhere)
const byLake = (near, far) => (body, n) => { if (!isLakeWorld(body)) return (near + far) / 2; const a = regionAt(body, n, 2500); return a && a.s < 2500 ? near : far; };

const species = (id, o) => {
  const sp = { id, worlds: ['nyxar'], shade: o.shade, ...o };
  sp.job = jobOf(id, sp);
  return sp;
};
// stride, runStride: the gait's stride (m: wild-rig.js GAITS by the hip's height), for the feet to keep step with the ground
const strides = (hipZ, legs = 4) => ({ stride: GAITS[legs].walk.stride * hipZ, runStride: GAITS[legs].run.stride * hipZ });

export const NYXAR_HERDS = {
  tarstrider: species('nyxar-tarstrider', {
    name: 'Tar Strider', cellM: 520, density: 0.34, habitat: byLake(0.34, 0.12), count: [2, 5], scale: [0.88, 1.0], young: [0.42, 0.55],
    spacing: 13, roam: 16, walk: 1.5, run: 4.5, period: [40, 70], ...strides(4.0),
    behavior: { graze: 0.55, flee: { rover: 35, ship: 120, npc: 60, walker: 14 } }, slopeMax: 18, margin: 8,
    reachM: 1500, lengthM: 11, lodPx: [110, 34], pose: poseBy(0.8), shade: [3.2, 1.6],
  }),
  tarback: species('nyxar-tarback', {
    name: 'Tarback Beetle', cellM: 240, density: 0.34, habitat: byLake(0.34, 0.1), count: [3, 8], scale: [0.85, 1.12], young: [0.45, 0.6],
    spacing: 4.5, roam: 6, walk: 0.45, run: 2.4, period: [20, 36], ...strides(0.62, 6),
    behavior: { graze: 0.75, flee: { rover: 18, ship: 60, npc: 30, walker: 6 } }, slopeMax: 30, margin: 4,
    reachM: 600, lengthM: 3.0, lodPx: [62, 20], pose: poseBy(), shade: [1.2, 0.85],
  }),
  misthound: species('nyxar-misthound', {
    name: 'Mist Hound', cellM: 300, density: 0.45, habitat: (body, n) => (inCanyon(body, n) ? 0.45 : 0.05), count: [3, 6], scale: [0.92, 1.1], young: [0.5, 0.65],
    spacing: 4, roam: 16, walk: 1.3, run: 8, period: [14, 26], ...strides(0.99),
    // (a shadow, not an attacker: it keeps its distance and backs off, the plan's question 3)
    behavior: { graze: 0.25, flee: { rover: 30, ship: 90, npc: 40, walker: 12 } }, slopeMax: 34, margin: 6,
    reachM: 600, lengthM: 3.2, lodPx: [66, 22], pose: poseBy(), shade: [0.95, 0.35],
  }),
};

export const NYXAR_FLIERS = {
  skimmer: species('nyxar-skimmer', {
    name: 'Methane Skimmer', flier: true, lengthM: 7, lodPx: [60, 20], reachM: 1400, pose: poseBy(), shade: null, genome: { size: 1 },
    // (wild-herds.js FLOCK's shape: fewer, bigger, lower and slower than a generated world's birds)
    flock: { cellM: 900, density: 0.3, count: [1, 4], alt: [14, 48], radius: [60, 130], speed: [7, 11] },
  }),
};
