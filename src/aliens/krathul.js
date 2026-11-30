// The Kra'thul: tall, scaled and horned, a warrior people from a dusk world
// of mesas and dry scarps. "The strong endure." Strength, territory,
// survival: their clans hold what they can, hunt what they hold, and hire out
// their warriors to anyone who pays in iron. Drawn from the player's own
// concept sheet: olive-green scales with a bone-colored face plate, a crest
// of three horns (the middle one swept back, the two at the temples rising
// out and up), a heavy snout, digitigrade legs on taloned feet, three-fingered
// clawed hands, and the clans' war harness of black leather with spiked bone
// pauldrons, bracers and a red tabard. Pure: no DOM.
import { ell, limb } from './body.js';
import { SHEET } from './sheets/krathul.js';

const pair = (s) => (s > 0 ? 'L' : 'R');

export const KRATHUL = {
  id: 'krathul', name: 'Kra\'thul', plural: 'Kra\'thul', height: [2.0, 2.4], builds: { heavy: 0.45, average: 0.45, slight: 0.1 },
  // drawn from the sheet itself (src/aliens/sheet.js): as drawn, a Red Talon with the first skin; the others' colors put in from those
  sheet: SHEET, sheetClan: 'redtalon',
  text: 'Tall, scaled and horned, on taloned feet: a warrior people from a dusk world of mesas. Strength, territory, survival. "The strong endure."',
  // the scales, olive to moss; the face plate and the belly, bone to sand
  skin: [[96, 120, 62], [84, 108, 56], [110, 126, 70], [74, 98, 60], [104, 112, 58]],
  skin2: [[192, 174, 128], [176, 160, 116], [202, 186, 140], [168, 152, 108], [186, 164, 120]],
  eye: [[236, 196, 64], [220, 120, 40], [200, 60, 40]], glow: [[255, 150, 60]], horn: [[214, 196, 150], [200, 180, 134], [226, 212, 172]],
  patterns: ['scales'],
  factions: [
    { id: 'redtalon', name: 'the Red Talon Dominion', short: 'Red Talon', colors: [[40, 34, 32], [150, 48, 40]], dialect: 'warcant', line: 'The Dominion takes what it can hold, and holds what it takes.' },
    { id: 'ashcrag', name: 'the Ash Crag Holds', short: 'Ash Crag', colors: [[62, 54, 44], [196, 176, 130]], dialect: 'crag', line: 'The Holds hunt the high scarps. Our meat is earned, and so is our place.' },
    { id: 'ironmaw', name: 'the Iron Maw Covenant', short: 'Iron Maw', colors: [[52, 64, 44], [120, 40, 36]], dialect: 'warcant', line: 'The Covenant trades iron for iron. Ask us twice and you pay twice.' },
  ],
  dialects: ['warcant', 'crag'],
  clothing: ['warharness', 'warharness', 'warharness', 'tabard', 'plates'], gear: ['belt', 'blade', 'holster', 'pack', 'tool'],
  roles: ['warrior', 'hunter', 'mercenary', 'trader'],
  naming: (r) => `${['Kra', 'Thul', 'Gash', 'Drok', 'Zar', 'Vrok', 'Rakh', 'Tar', 'Gul', 'Ush'][Math.floor(r(1) * 10)]}'${['thak', 'esh', 'ugar', 'rok', 'ath', 'ulk', 'ozz', 'ken'][Math.floor(r(2) * 8)]} of ${['the Long Scarp', 'Red Hollow', 'the Ninth Mesa', 'Ash Ford', 'the Bitter Well', 'the Broken Crown'][Math.floor(r(3) * 6)]}`,
  lore: ['The strong endure. That is the first thing a hatchling is told, and the last thing an elder says.', 'My clan holds the Ninth Mesa. We have held it for eleven generations, and no one has taken it.', 'Your station is warm and soft. Warm and soft things do not last.', 'I came out here for iron. The work pays it; the work is fighting. Both suit me.', 'We do not lose. Sometimes we stop winning for a while.'],
  body(ind) {
    const H = ind.height, W = ind.W, P = [], bones = [], hip = 0.47 * H;
    // digitigrade legs: the thigh forward to the knee, the shin back to a raised heel, the foot forward to three talons
    const legs = [];
    for (const s of [1, -1]) {
      const y = s * 0.11 * W, leg = `leg${pair(s)}`;
      bones.push({ id: leg, p: [-0.02, y, hip], axis: 'pitch', amp: 0.34, ph: s > 0 ? 0 : Math.PI });
      const top = [-0.02, y, hip], kn = [0.1, s * 0.12 * W, 0.29 * H], hk = [-0.07, s * 0.12 * W, 0.12 * H], ft = [0.07, s * 0.12 * W, 0.035];
      P.push(limb(top, kn, [0.105 * W, 0.098 * W], 'skin', { bone: leg, pat: ind.pattern }));
      P.push(limb(kn, hk, 0.07 * W, 'skin', { bone: leg, pat: ind.pattern }));
      P.push(limb(hk, ft, 0.05 * W, 'skin', { bone: leg }));
      P.push(ell(kn, [0.062, 0.06 * W, 0.06], 'skin', { bone: leg }));
      for (const c of [-1, 0, 1]) P.push(limb(ft, [ft[0] + 0.1, ft[1] + c * 0.04, 0.016], 0.02, 'horn', { bone: leg })); // the talons
      P.push(limb(hk, [hk[0] - 0.06, hk[1], 0.04], 0.015, 'horn', { bone: leg })); // the dewclaw at the heel
      legs.push({ a: top, b: kn, r: 0.105 * W, bone: leg }, { a: kn, b: hk, r: 0.07 * W, bone: leg });
    }
    // the body, upright: hips, a narrow plated belly, a broad chest, heavy shoulders
    P.push(ell([0, 0, hip + 0.01], [0.12, 0.15 * W, 0.08], 'skin', { pat: ind.pattern }));
    P.push(ell([0.03, 0, 0.56 * H], [0.11 * W, 0.13 * W, 0.075 * H], 'skin2', { pat: 'bands' }));
    const T = { c: [0.02, 0, 0.68 * H], r: [0.16 * W, 0.23 * W, 0.105 * H] };
    P.push(ell(T.c, T.r, 'skin', { pat: ind.pattern }));
    P.push(ell([0.1 * W, 0, 0.67 * H], [0.07 * W, 0.14 * W, 0.075 * H], 'skin2')); // the chest's paler scales
    const shY = 0.24 * W;
    for (const s of [1, -1]) P.push(ell([0, s * shY, 0.75 * H], [0.085 * W, 0.085 * W, 0.075 * W], 'skin', { pat: ind.pattern }));
    // the neck, thick, a little forward, and the head on it
    P.push(limb([0.02, 0, 0.75 * H], [0.08, 0, 0.82 * H], 0.08 * W, 'skin', { pat: ind.pattern }));
    bones.push({ id: 'head', p: [0.07, 0, 0.81 * H], axis: 'yaw', amp: 0.06 });
    // the head, big and heavy: a broad skull, the snout and the jaw under it, the bone-colored plate over the brow and the
    // snout's ridge, small hot eyes deep under the brow
    const hz = 0.85 * H, headC = [0.1, 0, hz], headR = [0.125, 0.1, 0.095];
    P.push(ell(headC, headR, 'skin', { bone: 'head' }));
    P.push(limb([0.14, 0, hz - 0.01], [0.31, 0, hz - 0.035], [0.066, 0.064], 'skin', { bone: 'head' }));
    P.push(limb([0.11, 0, hz - 0.06], [0.28, 0, hz - 0.07], [0.05, 0.058], 'skin', { bone: 'head' }));
    P.push(limb([0.11, 0, hz + 0.06], [0.3, 0, hz + 0.008], [0.05, 0.05], 'skin2', { bone: 'head' }));
    P.push(ell([0.13, 0, hz + 0.065], [0.1, 0.095, 0.05], 'skin2', { bone: 'head' }));
    for (const s of [1, -1]) {
      P.push(ell([0.19, s * 0.064, hz + 0.045], [0.045, 0.03, 0.02], 'horn', { bone: 'head' })); // the brow ridge
      P.push(ell([0.2, s * 0.062, hz + 0.02], [0.016, 0.016, 0.013], 'eye', { bone: 'head' }));
      P.push(ell([0.32, s * 0.022, hz - 0.018], [0.01, 0.008, 0.008], 'dark', { bone: 'head' })); // a nostril
      // the temple horns: thick at the root, out and up from the back of the skull, curving in at the tips
      const h0 = [0.04, s * 0.08, hz + 0.06], h1 = [-0.01, s * 0.19, hz + 0.12], h2 = [0.02, s * 0.22, H - 0.07], h3 = [0.05, s * 0.2, H - 0.03];
      P.push(limb(h0, h1, [0.05, 0.058], 'horn', { bone: 'head' }), limb(h1, h2, [0.036, 0.04], 'horn', { bone: 'head' }), limb(h2, h3, 0.022, 'horn', { bone: 'head' }));
      P.push(limb([0.12, s * 0.09, hz - 0.035], [0.05, s * 0.14, hz - 0.075], 0.017, 'horn', { bone: 'head' })); // a cheek spike
    }
    P.push(ell([0.22, 0, hz - 0.07], [0.07, 0.045, 0.01], 'dark', { bone: 'head' })); // the mouth's line
    // the crest: the middle horn, swept up and back from the top of the skull to the tallest point
    const c0 = [0.12, 0, hz + 0.08], c1 = [0.02, 0, hz + 0.15], c2 = [-0.07, 0, H - 0.014];
    P.push(ell([0.07, 0, hz + 0.07], [0.1, 0.095, 0.045], 'horn', { bone: 'head' })); // the bone crown over the skull, the horns' root
    P.push(limb(c0, c1, [0.045, 0.055], 'horn', { bone: 'head' }), limb(c1, c2, [0.03, 0.038], 'horn', { bone: 'head' }));
    // long arms, a little forward, three clawed fingers each
    const hands = {}, arms = [], forearms = [];
    for (const s of [1, -1]) {
      const arm = `arm${pair(s)}`, sh = [0.01, s * (shY + 0.02 * W), 0.745 * H], el = [-0.01, s * 0.27 * W, 0.575 * H], wr = [0.09, s * 0.27 * W, 0.43 * H];
      bones.push({ id: arm, p: sh, axis: 'pitch', amp: 0.26, ph: s > 0 ? Math.PI : 0 });
      P.push(limb(sh, el, 0.07 * W, 'skin', { bone: arm, pat: ind.pattern }), limb(el, wr, 0.06 * W, 'skin', { bone: arm, pat: ind.pattern }));
      const palm = [wr[0] + 0.03, wr[1], wr[2] - 0.045];
      P.push(ell(palm, [0.045, 0.032, 0.05], 'skin', { bone: arm }));
      for (const f of [-1, 0, 1]) {
        const k = [palm[0] + 0.05, palm[1] + f * 0.026, palm[2] - 0.055], t = [k[0] + 0.025, k[1] + f * 0.008, k[2] - 0.05];
        P.push(limb(palm, k, 0.015, 'skin', { bone: arm }), limb(k, t, 0.01, 'horn', { bone: arm }));
      }
      hands[pair(s)] = { p: wr, bone: arm };
      arms.push({ a: sh, b: el, r: 0.07 * W, bone: arm }); forearms.push({ a: el, b: wr, r: 0.06 * W, bone: arm });
    }
    const A = { torso: T, waist: 0.53 * H, waistR: [0.12 * W, 0.15 * W], shoulder: 0.76 * H, shoulderY: shY, knee: 0.29 * H, hem: 0.14 * H, back: [T.c[0] - T.r[0], 0, T.c[2]], face: [0.31, 0, hz - 0.01], headC, headR, headTop: H, hands, arms, forearms, legs, thigh: { p: [0.04, -0.11 * W, 0.4 * H], bone: 'legR' }, jewel: [[0.04, 0.12, H - 0.08], [0.04, -0.12, H - 0.08]] };
    return { parts: P, bones, anchors: A, bob: 0.03 };
  },
};
