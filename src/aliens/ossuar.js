// The Ossuar: not a people you can talk to. A brood creature, eyeless and
// glossy, that nests in the dark of derelict ships and stations and builds
// its galleries out of a resin it makes itself. Found first in the holds of
// the ore hauler Long Reckoning, adrift with none of its crew aboard. Some
// companies pay very well for one brought back alive, and the survey ship
// carries one, in stasis, in its xeno containment. They don't speak; they
// hear the heat of you. Their blood eats through deck plate. A nod to the
// films' creature, drawn as its own: a long backswept crest with a ridge and
// two flanges, a ribbed and hunched body, tubes along the back, digitigrade
// legs, long hands, and a segmented tail with a blade at its end. Pure: no DOM.
import { ell, box, limb } from './body.js';

const pair = (s) => (s > 0 ? 'L' : 'R');
const jitter = (c, k) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));

export const OSSUAR = {
  id: 'ossuar', name: 'Ossuar', plural: 'Ossuar', height: [2.05, 2.45], builds: { slight: 0.45, average: 0.45, heavy: 0.1 },
  mute: true, // no speech anyone has heard
  text: 'Eyeless, glossy and hunched, with a long crest swept back over the shoulders and a bladed tail. A brood creature of derelict ships and stations: it hears the heat of you, and its blood eats through deck plate.',
  // the carapace (glossy: the "shell" material), the joints and ribs between its plates, teeth, the dark of its mouth
  skin: [[34, 38, 44], [44, 40, 36], [30, 44, 46], [196, 192, 180]],
  skin2: [[58, 64, 72], [70, 58, 48], [52, 70, 72], [150, 150, 146]],
  eye: [[20, 22, 26]], glow: [[120, 200, 90]], horn: [[214, 206, 186], [190, 180, 160]],
  patterns: ['ribs'],
  factions: [
    { id: 'reckoning', name: 'the Reckoning Brood', short: 'Reckoning Brood', colors: [[30, 44, 46], [90, 150, 140]], dialect: null, line: '' },
    { id: 'cinder', name: 'the Cinder Brood', short: 'Cinder Brood', colors: [[44, 40, 36], [150, 70, 40]], dialect: null, line: '' },
    { id: 'pale', name: 'the Pale Brood', short: 'Pale Brood', colors: [[196, 192, 180], [110, 130, 150]], dialect: null, line: '' },
  ],
  dialects: [null],
  clothing: ['none'], gear: ['none'],
  // castes: drones keep the nest, stalkers hunt, a warden (bigger, its crest longer) guards the brood's heart
  roles: ['drone', 'drone', 'stalker', 'stalker', 'warden'],
  naming: (r) => `Specimen ${['OS', 'RB', 'LR', 'DX'][Math.floor(r(1) * 4)]}-${1 + Math.floor(r(2) * 40)}`,
  lore: [],
  /** Which skin goes with the brood: the Pale are pale, the Cinder rust-dark, the Reckoning blue-black. */
  extra: (r) => ({ brood: Math.floor(r(30) * 3) }),
  materials: (ind, r) => {
    const k = { reckoning: 2, cinder: 1, pale: 3 }[ind.faction] ?? 0, t = 0.92 + r(80) * 0.16;
    return { skin: jitter(OSSUAR.skin[k], t), shell: jitter(OSSUAR.skin[k], t), skin2: jitter(OSSUAR.skin2[k], t), dark: [14, 12, 14] };
  },
  body(ind) {
    const W = ind.W, big = ind.role === 'warden' ? 1.12 : ind.role === 'stalker' ? 0.97 : 1, H = ind.height * big;
    const P = [], bones = [], hip = 0.46 * H;
    // digitigrade legs: a heavy thigh forward to the knee, the shin back to a raised heel, a long foot forward to the claws
    for (const s of [1, -1]) {
      const y = s * 0.12 * W, leg = `leg${pair(s)}`;
      bones.push({ id: leg, p: [-0.05, y, hip], axis: 'pitch', amp: 0.36, ph: s > 0 ? 0 : Math.PI });
      const kn = [0.14, s * 0.14 * W, 0.3 * H], hk = [-0.12, s * 0.13 * W, 0.13 * H], ft = [0.07, s * 0.13 * W, 0.03];
      P.push(limb([-0.05, y, hip], kn, [0.085 * W, 0.08 * W], 'shell', { bone: leg, pat: 'ribs' }), limb(kn, hk, 0.052 * W, 'shell', { bone: leg }), limb(hk, ft, 0.036 * W, 'skin2', { bone: leg }));
      P.push(ell(kn, [0.05, 0.045 * W, 0.05], 'skin2', { bone: leg })); // the knee's joint
      for (const c of [-1, 0, 1]) P.push(limb(ft, [ft[0] + 0.1, ft[1] + c * 0.03, 0.012], 0.012, 'horn', { bone: leg })); // the toe claws
    }
    P.push(ell([-0.05, 0, hip + 0.02], [0.12, 0.15 * W, 0.09], 'skin2', { pat: 'ribs' })); // the pelvis
    // the body, hunched forward: a ribbed waist up into a deep chest, the ribs showing through, plates on the shoulders
    P.push(limb([-0.04, 0, 0.5 * H], [0.15, 0, 0.71 * H], [0.13 * W, 0.15 * W], 'shell', { pat: 'ribs' }));
    P.push(ell([0.11, 0, 0.66 * H], [0.13 * W, 0.17 * W, 0.11], 'skin2', { pat: 'ribs' }));
    P.push(ell([0.04, 0, 0.68 * H], [0.13 * W, 0.16 * W, 0.1], 'shell')); // the back's plate
    for (const s of [1, -1]) P.push(ell([0.09, s * 0.15 * W, 0.69 * H], [0.08, 0.06 * W, 0.055], 'shell'));
    // the tubes along the back, two by two, laid back along the spine
    for (const s of [1, -1]) for (const [i, z0] of [[0, 0.71], [1, 0.66]]) {
      const a = [0.0 - i * 0.08, s * 0.07 * W, z0 * H], b = [-0.24 - i * 0.06, s * (0.11 + i * 0.03) * W, (z0 + 0.035) * H];
      P.push(limb(a, b, 0.032, 'shell'), ell(b, [0.034, 0.034, 0.034], 'dark'));
    }
    // the neck, ribbed, out to the head
    P.push(limb([0.14, 0, 0.71 * H], [0.24, 0, 0.77 * H], 0.055, 'skin2', { pat: 'ribs' }));
    bones.push({ id: 'head', p: [0.23, 0, 0.77 * H], axis: 'yaw', amp: 0.1 });
    // the head, one long shape: the jaw forward with its teeth, a dome over it running back into the crest,
    // narrowing as it sweeps up past the shoulders, a ridge along it and two flanges where it ends
    const jaw0 = [0.24, 0, 0.77 * H], jaw1 = [0.41, 0, 0.738 * H];
    P.push(limb(jaw0, jaw1, [0.052, 0.054], 'shell', { bone: 'head' }));
    P.push(limb([0.29, 0, 0.744 * H], [0.405, 0, 0.73 * H], [0.03, 0.044], 'dark', { bone: 'head', over: 0.1 })); // the mouth
    for (const s of [1, -1]) P.push(limb([0.29, s * 0.032, 0.742 * H], [0.405, s * 0.026, 0.731 * H], 0.01, 'horn', { bone: 'head' })); // the teeth
    const L = (ind.role === 'warden' ? 0.66 : 0.52) * H / 2.2, up = 0.42; // the crest's length, and how steeply it rises
    const d0 = [0.31, 0, 0.795 * H], d1 = [d0[0] - L * 0.45, 0, d0[2] + L * 0.45 * up], d2 = [d0[0] - L, 0, d0[2] + L * up];
    P.push(ell(d0, [0.1, 0.07, 0.07], 'shell', { bone: 'head' }));
    P.push(limb(d0, d1, [0.075, 0.066], 'shell', { bone: 'head' }));
    P.push(limb(d1, d2, [0.055, 0.048], 'shell', { bone: 'head' }));
    P.push(limb([d0[0] - 0.02, 0, d0[2] + 0.06], [d2[0] + 0.03, 0, d2[2] + 0.045], [0.02, 0.016], 'skin2', { bone: 'head' })); // the ridge along the top
    for (const s of [1, -1]) P.push(limb([d1[0], s * 0.04, d1[2] - 0.01], [d2[0] - 0.05, s * 0.075, d2[2] - 0.025], [0.034, 0.018], 'shell', { bone: 'head' })); // the two flanges
    // long arms, hanging forward, three long fingers each, clawed
    const hands = {}, arms = [];
    for (const s of [1, -1]) {
      const arm = `arm${pair(s)}`, sh = [0.11, s * 0.16 * W, 0.68 * H], el = [0.03, s * 0.22 * W, 0.51 * H], wr = [0.19, s * 0.2 * W, 0.42 * H];
      bones.push({ id: arm, p: sh, axis: 'pitch', amp: 0.22, ph: s > 0 ? Math.PI : 0 });
      P.push(limb(sh, el, 0.048 * W, 'shell', { bone: arm }), limb(el, wr, 0.038 * W, 'shell', { bone: arm }), ell(el, [0.04, 0.036, 0.04], 'skin2', { bone: arm }), ell(wr, [0.036, 0.028, 0.034], 'skin2', { bone: arm }));
      for (const f of [-1, 0, 1]) P.push(limb(wr, [wr[0] + 0.1, wr[1] + f * 0.026, wr[2] - 0.09], 0.011, 'skin2', { bone: arm }), limb([wr[0] + 0.1, wr[1] + f * 0.026, wr[2] - 0.09], [wr[0] + 0.13, wr[1] + f * 0.028, wr[2] - 0.14], 0.007, 'horn', { bone: arm }));
      hands[pair(s)] = { p: wr, bone: arm }; arms.push({ a: sh, b: el, r: 0.048 * W, bone: arm });
    }
    // the tail: segment by segment, thinner as it goes, swinging as it walks, a blade at its end
    bones.push({ id: 'tail', p: [-0.12, 0, hip], axis: 'yaw', amp: 0.14 });
    const pts = [[-0.12, 0, hip], [-0.4, 0, 0.4 * H], [-0.68, 0, 0.29 * H], [-0.94, 0, 0.2 * H], [-1.14, 0, 0.17 * H]];
    for (let i = 0; i < pts.length - 1; i++) P.push(limb(pts[i], pts[i + 1], 0.075 - i * 0.015, 'shell', { bone: 'tail', pat: 'ribs' }));
    const tip = pts[pts.length - 1];
    P.push(limb(tip, [tip[0] - 0.22, 0, tip[2] + 0.06], [0.04, 0.008], 'horn', { bone: 'tail' }));
    P.push(box([tip[0] - 0.04, 0, tip[2]], [0.035, 0.014, 0.014], 'skin2', { bone: 'tail' }));
    const T = { c: [0.06, 0, 0.62 * H], r: [0.11 * W, 0.13 * W, 0.13 * H] };
    const A = { torso: T, waist: 0.52 * H, waistR: [0.1 * W, 0.12 * W], shoulder: 0.68 * H, shoulderY: 0.14 * W, knee: 0.3 * H, hem: 0.1 * H, back: [-0.08 * W, 0, 0.66 * H], face: [0.39, 0, 0.75 * H], headC: [0.3, 0, 0.78 * H], headR: [0.12, 0.06, 0.06], headTop: d2[2] + 0.06, hands, arms, thigh: { p: [0.05, -0.12 * W, 0.38 * H], bone: 'legR' }, jewel: [] };
    return { parts: P, bones, anchors: A, bob: 0.02 };
  },
};

/** The creatures that aren't peoples: they don't come to the stations, crew ships or talk. */
export const CREATURES = { ossuar: OSSUAR };
