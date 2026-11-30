// Humans, as the other peoples are: a body in parts (body.js) drawn the same
// way in eight views and a stride, and a profile the same way: a faction
// (the four that run the settled regions, and the independents), a dialect,
// a height and build and frame, a skin tone, a hair style and color and
// sometimes a beard, what they wear and carry, their work, a name, and what
// they say. The body has more to it than the others' (a face with eyes, brows,
// nose and mouth, ears, knees and elbows that bend as they walk), because
// everyone knows what a person looks like. Pure: no DOM.
import { ell, box, cyl, limb } from './body.js';

const pair = (s) => (s > 0 ? 'L' : 'R');
const pick = (arr, u) => arr[Math.floor(u * arr.length) % arr.length];

const SKINS = [[244, 208, 178], [228, 186, 150], [204, 156, 116], [176, 124, 86], [140, 94, 62], [104, 68, 46], [78, 52, 36]];
const HAIRS = [[24, 20, 18], [56, 38, 26], [96, 64, 38], [150, 104, 56], [196, 160, 98], [226, 208, 160], [150, 150, 152], [212, 212, 214], [150, 56, 40], [70, 90, 150], [150, 60, 140]];
const EYES = [[40, 30, 24], [60, 90, 120], [70, 100, 60], [90, 70, 40]];
const SHIRTS = [[200, 196, 186], [90, 110, 140], [140, 60, 56], [70, 70, 76], [190, 170, 110], [100, 130, 100], [150, 130, 170], [60, 90, 110]];
const PANTS = [[54, 58, 66], [70, 62, 54], [40, 52, 80], [90, 92, 96], [36, 36, 40], [110, 96, 74]];
const STYLES = ['short', 'short', 'cropped', 'long', 'bun', 'ponytail', 'curly', 'shaved', 'mohawk', 'cap', 'swept'];

export const HUMAN = {
  id: 'human', name: 'Human', plural: 'Humans', height: [1.55, 1.98], builds: { slight: 0.3, average: 0.48, heavy: 0.22 },
  text: 'Spread thin across the settled regions and thinner past them: pilots, traders, miners, spacers and clerks, as various as the stations they live on.',
  skin: SKINS, skin2: SKINS.map((c) => c.map((v) => Math.round(v * 0.78))), eye: EYES, glow: [[150, 220, 255], [255, 210, 140]], horn: [[200, 190, 170]],
  patterns: ['none'],
  factions: [
    { id: 'meridian', name: 'the Meridian Compact', short: 'Meridian Compact', colors: [[56, 82, 130], [210, 196, 150]], dialect: 'core', line: 'The Compact keeps the lanes open and the stations lit. Somebody has to.' },
    { id: 'lantern', name: 'the Free Lantern Worlds', short: 'Free Lantern', colors: [[150, 100, 44], [60, 70, 60]], dialect: 'rim', line: 'Out in the Lantern Worlds nobody tells you where to fly. Nobody comes to get you either.' },
    { id: 'hale', name: 'the Hale Survey Directorate', short: 'Hale Directorate', colors: [[200, 200, 196], [60, 120, 150]], dialect: 'corporate', line: 'The Directorate maps what nobody has mapped, and files it in triplicate.' },
    { id: 'cobalt', name: 'the Cobalt Reach Cooperative', short: 'Cobalt Reach', colors: [[40, 70, 120], [210, 140, 60]], dialect: 'spacer', line: 'In the Reach the co-op owns the ships and the crews own the co-op. Mostly it works.' },
    { id: 'independent', name: 'no one but themselves', short: 'Independent', colors: [[110, 104, 94], [150, 60, 50]], dialect: 'spacer', line: 'I answer to my ship and my creditors. Mostly my creditors.' },
  ],
  dialects: ['core', 'spacer', 'rim', 'corporate'],
  clothing: ['jumpsuit', 'jumpsuit', 'jacket', 'coat', 'vest', 'flightsuit', 'dress', 'none'],
  gear: ['pad', 'holster', 'belt', 'satchel', 'pack', 'headset', 'cup', 'goggles', 'tool'],
  roles: ['traveler', 'pilot', 'trader', 'dockhand', 'engineer', 'medic', 'clerk', 'mechanic'],
  naming: (r) => `${pick(['Ada', 'Bram', 'Cass', 'Dov', 'Esme', 'Fen', 'Gil', 'Hana', 'Ivo', 'Juno', 'Kit', 'Lior', 'Mara', 'Nils', 'Oona', 'Pell', 'Rafe', 'Sana', 'Teo', 'Vesna', 'Wim', 'Yara', 'Amara', 'Bo', 'Chidi', 'Dara', 'Emre', 'Farah', 'Hiro', 'Ines', 'Jonas', 'Kaito', 'Leila', 'Mateo', 'Nkem', 'Priya', 'Ravi', 'Soraya', 'Tomas', 'Uma', 'Zara'], r(1))} ${pick(['Okafor', 'Lindqvist', 'Haldane', 'Moreau', 'Tanaka', 'Achebe', 'Varga', 'Ibarra', 'Kowalczyk', 'Nakamura', 'Ferreira', 'Osei', 'Brandt', 'Quill', 'Serrano', 'Ashby', 'Mbeki', 'Castellan', 'Rook', 'Vance', 'Adeyemi', 'Petrov', 'Sato', 'Novak', 'Reyes', 'Kaur', 'Hughes', 'Dubois', 'Mendes', 'Larsen'], r(2))}`,
  lore: ['I was born on a station and I have never set foot on a planet. I hear the air is strange.', 'My family has hauled ore in the Reach for three generations. I am the first to do it with my own ship.', 'Home is wherever the air is free and the coffee is hot.', 'I came out here to get away from something. Then I forgot what.', 'Every station smells the same: hot metal and somebody else\'s cooking.'],
  /** Their own colors besides the others': hair, shirt, trousers, shoes, lips, eyes. */
  materials(ind, r) {
    return { hair: HAIRS[ind.hair ?? 0], shirt: pick(SHIRTS, r(80)), pants: pick(PANTS, r(81)), shoes: r(82) > 0.5 ? [36, 34, 32] : [90, 66, 46], lips: SKINS[ind.skin].map((v) => Math.round(v * 0.7)), pupil: EYES[ind.eye % EYES.length].map((v) => Math.round(v * 0.55)) };
  },
  /** What's theirs alone, drawn when they're made: a hair style and its color, a beard or not, a frame (shoulders against hips), long sleeves or short. */
  extra(r) { return { hairStyle: pick(STYLES, r(83)), hair: Math.floor(r(84) * HAIRS.length), beard: r(85) < 0.22 ? (r(86) < 0.5 ? 'beard' : 'mustache') : null, frame: 0.86 + r(87) * 0.28, sleeves: r(88) > 0.45 }; },

  body(ind) {
    // (a figure's proportions rather than an anatomy chart's: the head a little big, the limbs a little stout, so they read at this size)
    const H = ind.height, W = ind.W, P = [], bones = [], k = (H / 1.75) * 1.24, sh = ind.frame ?? 1, hp = 2 - (ind.frame ?? 1); // broad in the shoulder, or the hip
    const hip = 0.53 * H, knee = 0.285 * H, ank = 0.05 * H;
    const legs = [];
    for (const s of [1, -1]) {
      const y = s * 0.09 * W * hp, leg = `leg${pair(s)}`, shin = `shin${pair(s)}`;
      bones.push({ id: leg, p: [0, y, hip], axis: 'pitch', amp: 0.42, ph: s > 0 ? 0 : Math.PI });
      bones.push({ id: shin, parent: leg, p: [0.01, y, knee], axis: 'pitch', amp: 0.28, rest: -0.28, ph: s > 0 ? Math.PI / 2 : -Math.PI / 2 }); // the knee bends, never back
      P.push(limb([0, y, hip], [0.01, y, knee], 0.084 * W * hp, 'pants', { bone: leg }));
      P.push(limb([0.01, y, knee], [0, y, ank], 0.064 * W, 'pants', { bone: shin }));
      P.push(ell([0.045, y, 0.035], [0.12, 0.048 * W, 0.035], 'shoes', { bone: shin }));
      legs.push({ a: [0, y, hip], b: [0.01, y, knee], r: 0.084 * W * hp, bone: leg }, { a: [0.01, y, knee], b: [0, y, ank], r: 0.064 * W, bone: shin });
    }
    // the body: hips, belly, chest, shoulders
    P.push(ell([0, 0, 0.545 * H], [0.1 * W, 0.155 * W * hp, 0.07 * H], 'pants'));
    P.push(ell([0, 0, 0.625 * H], [0.098 * W, 0.142 * W, 0.075 * H], 'shirt'));
    P.push(ell([0.01, 0, 0.71 * H], [0.112 * W, 0.168 * W * sh, 0.082 * H], 'shirt'));
    const shY = 0.18 * W * sh;
    for (const s of [1, -1]) P.push(ell([0, s * shY, 0.772 * H], [0.06 * W, 0.062 * W, 0.05 * k], 'shirt'));
    // the neck and head: skull, jaw, nose, ears, eyes and brows, a mouth
    bones.push({ id: 'head', p: [0, 0, 0.8 * H], axis: 'yaw', amp: 0.04 });
    const hz = H - 0.118 * k;
    P.push(limb([0, 0, 0.79 * H], [0.01, 0, hz - 0.07 * k], 0.05 * k, 'skin', { bone: 'head' }));
    const headC = [0, 0, hz], headR = [0.1 * k, 0.086 * k, 0.116 * k];
    P.push(ell(headC, headR, 'skin', { bone: 'head' }));
    P.push(ell([0.034 * k, 0, hz - 0.045 * k], [0.07 * k, 0.07 * k, 0.055 * k], 'skin', { bone: 'head' }));
    P.push(ell([0.098 * k, 0, hz - 0.008 * k], [0.022 * k, 0.014 * k, 0.026 * k], 'skin', { bone: 'head' }));
    for (const s of [1, -1]) {
      P.push(ell([0, s * 0.086 * k, hz - 0.004 * k], [0.02 * k, 0.012 * k, 0.03 * k], 'skin', { bone: 'head' }));
      P.push(ell([0.086 * k, s * 0.036 * k, hz + 0.01 * k], [0.014 * k, 0.017 * k, 0.012 * k], 'pupil', { bone: 'head' })); // (matte: no big glossy eyes' glint)
      P.push(ell([0.09 * k, s * 0.036 * k, hz + 0.034 * k], [0.012 * k, 0.024 * k, 0.007 * k], 'hair', { bone: 'head' }));
    }
    P.push(ell([0.092 * k, 0, hz - 0.048 * k], [0.01 * k, 0.026 * k, 0.007 * k], 'lips', { bone: 'head' }));
    // the hair, by style; a beard or a mustache
    const hb = { bone: 'head' }, top = (rz = 1) => ell([-0.016 * k, 0, hz + 0.018 * k], [0.1 * k, 0.092 * k, 0.11 * k * rz], 'hair', hb);
    switch (ind.hairStyle) {
      case 'short': P.push(top()); break;
      case 'cropped': P.push(ell([-0.02 * k, 0, hz + 0.03 * k], [0.095 * k, 0.089 * k, 0.1 * k], 'hair', hb)); break;
      case 'long': P.push(top(), ell([-0.05 * k, 0, hz - 0.07 * k], [0.06 * k, 0.088 * k, 0.12 * k], 'hair', hb)); break;
      case 'bun': P.push(top(), ell([-0.09 * k, 0, hz + 0.06 * k], [0.04 * k, 0.04 * k, 0.04 * k], 'hair', hb)); break;
      case 'ponytail': P.push(top(), limb([-0.09 * k, 0, hz + 0.02 * k], [-0.13 * k, 0, hz - 0.13 * k], 0.026 * k, 'hair', hb)); break;
      case 'curly': P.push(ell([-0.015 * k, 0, hz + 0.03 * k], [0.125 * k, 0.122 * k, 0.12 * k], 'hair', { ...hb, pat: 'shag' })); break;
      case 'mohawk': P.push(ell([-0.02 * k, 0, hz + 0.1 * k], [0.1 * k, 0.016 * k, 0.045 * k], 'hair', hb)); break;
      case 'swept': P.push(top(), ell([0.04 * k, 0.03 * k, hz + 0.075 * k], [0.07 * k, 0.07 * k, 0.04 * k], 'hair', hb)); break;
      case 'cap': P.push(cyl([-0.01 * k, 0, hz + 0.065 * k], [0.104 * k, 0.094 * k, 0.04 * k], 0.85, 'cloth2', hb), box([0.11 * k, 0, hz + 0.035 * k], [0.06 * k, 0.07 * k, 0.006], 'cloth2', hb)); break;
      default: break; // shaved
    }
    if (ind.beard === 'beard') P.push(ell([0.046 * k, 0, hz - 0.06 * k], [0.065 * k, 0.072 * k, 0.05 * k], 'hair', hb));
    else if (ind.beard === 'mustache') P.push(ell([0.098 * k, 0, hz - 0.03 * k], [0.008 * k, 0.03 * k, 0.008 * k], 'hair', hb));
    // the arms, elbows bending a little as they swing; hands
    const arms = [], forearms = [], hands = {};
    for (const s of [1, -1]) {
      const arm = `arm${pair(s)}`, fore = `fore${pair(s)}`, a = [0, s * (shY + 0.02), 0.765 * H], el = [-0.012, s * (shY + 0.035), 0.625 * H], wr = [0.03, s * (shY + 0.03), 0.5 * H];
      bones.push({ id: arm, p: a, axis: 'pitch', amp: 0.34, ph: s > 0 ? Math.PI : 0 });
      bones.push({ id: fore, parent: arm, p: el, axis: 'pitch', amp: 0.14, rest: 0.16, ph: s > 0 ? Math.PI : 0 });
      P.push(limb(a, el, 0.05 * W, 'shirt', { bone: arm }), limb(el, wr, 0.042 * W, ind.sleeves ? 'shirt' : 'skin', { bone: fore }));
      const hd = [wr[0] + 0.012, wr[1], wr[2] - 0.045 * k];
      P.push(ell(hd, [0.03 * k, 0.024 * k, 0.042 * k], 'skin', { bone: fore }));
      arms.push({ a, b: el, r: 0.05 * W, bone: arm }); forearms.push({ a: el, b: wr, r: 0.042 * W, bone: fore }); hands[pair(s)] = { p: hd, bone: fore };
    }
    const T = { c: [0.006, 0, 0.665 * H], r: [0.115 * W, 0.17 * W * Math.max(sh, hp), 0.145 * H] };
    const A = { torso: T, waist: 0.575 * H, waistR: [0.1 * W, 0.15 * W * hp], shoulder: 0.79 * H, shoulderY: shY, knee, hem: 0.07 * H, back: [-0.12 * W, 0, 0.69 * H], face: [0.1 * k, 0, hz - 0.01 * k], headC, headR, headTop: H, hands, arms, forearms, legs, thigh: { p: [0.07 * W, -0.09 * W * hp, 0.43 * H], bone: 'legR' }, jewel: [[0.0, 0.092 * k, hz - 0.03 * k], [0.0, -0.092 * k, hz - 0.03 * k]] };
    return { parts: P, bones, anchors: A, bob: 0.03 };
  },
};
