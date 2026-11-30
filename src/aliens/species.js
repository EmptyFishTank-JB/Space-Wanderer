// The peoples who aren't human, met on the stations and signed on as crew.
// Each species: its body plan (in parts, by body.js, in meters, for its height
// and build), its colors, the patterns on its skin, its factions (each with its
// livery and the dialect most of its people speak), its dialects, what it wears
// and carries, the work it does, how it names itself, and a few things it says
// about itself. Pure: no DOM.
//   the Oru: squat, stone-shelled diggers from warm hollows under the rock
//   the Selleth: tall, long-necked, crested walkers of roads and songs
//   the Kethri: four-armed hive builders, chitin and compound eyes
//   the Mhuun: big, shaggy, horned herders and hired muscle
//   the Ithiri: drifting bells of the gas giants, carried in a rig
//   the Kra'thul: tall, scaled and horned warriors from a dusk world of mesas (krathul.js)
import { ell, box, cyl, limb } from './body.js';
import { KRATHUL } from './krathul.js';

const pair = (s) => (s > 0 ? 'L' : 'R');

export const SPECIES = {
  oru: {
    id: 'oru', name: 'Oru', plural: 'Oru', height: [1.15, 1.5], builds: { average: 0.5, heavy: 0.4, slight: 0.1 },
    text: 'Squat and slow, shelled like stone, from warm hollows under the rock. Miners and engineers; patient, stubborn, honest to a fault.',
    skin: [[118, 112, 104], [150, 120, 82], [96, 110, 84], [140, 96, 70], [90, 96, 104]],
    skin2: [[84, 80, 76], [120, 92, 60], [70, 84, 62], [106, 70, 52], [64, 70, 80]],
    eye: [[230, 190, 90], [120, 210, 230], [220, 120, 60]], glow: [[255, 200, 120]], horn: [[200, 190, 170]],
    patterns: ['none', 'spots'],
    factions: [
      { id: 'basalt', name: 'the Basalt Compact', short: 'Basalt Compact', colors: [[66, 62, 58], [200, 150, 60]], dialect: 'compact', line: 'We dig, we sell, we dig again. The Compact pays fair.' },
      { id: 'hollow', name: 'the Deep Hollow Clans', short: 'Deep Hollow', colors: [[92, 112, 72], [220, 210, 180]], dialect: 'hollow', line: 'The Clans keep the old seams and the old ways. We are in no hurry.' },
      { id: 'shellwright', name: 'the Free Shellwrights', short: 'Shellwrights', colors: [[60, 90, 140], [220, 130, 50]], dialect: 'compact', line: 'The Shellwrights build what the Compact digs. Better than the humans do, mostly.' },
    ],
    dialects: ['hollow', 'compact'],
    clothing: ['harness', 'apron', 'mantle', 'none'], gear: ['lamp', 'pack', 'belt', 'tool', 'goggles', 'tanks'],
    roles: ['miner', 'engineer', 'trader', 'elder'],
    naming: (r) => `${['Brom', 'Gor', 'Hur', 'Mog', 'Dru', 'Kel', 'Oth', 'Ruk', 'Tam', 'Ung'][Math.floor(r(1) * 10)]}-${['Udak', 'Arrum', 'Ek', 'Ollo', 'Umbar', 'Ast', 'Okk', 'Embe'][Math.floor(r(2) * 8)]}`,
    lore: ['I was hatched in the third hollow under the Basalt Shelf, where the rock is warm.', 'My shell carries the marks of every tunnel I have dug.', 'I do not like stations. The walls are too thin and they ring when you knock.', 'We count our years in seams of ore, not in turns of a star.'],
    body(ind) {
      const H = ind.height, W = ind.W, P = [], bones = [], hip = 0.36 * H;
      for (const s of [1, -1]) {
        const y = s * 0.19 * W, leg = `leg${pair(s)}`;
        bones.push({ id: leg, p: [0, y, hip], axis: 'pitch', amp: 0.34, ph: s > 0 ? 0 : Math.PI });
        P.push(limb([0, y, hip], [0.02, y, 0.08], 0.105 * W, 'skin', { bone: leg }));
        P.push(ell([0.07, y, 0.045], [0.13, 0.095 * W, 0.05], 'skin2', { bone: leg }));
      }
      // the shell over its back, the softer plate of its belly before it
      const T = { c: [-0.03, 0, 0.6 * H], r: [0.3 * W, 0.37 * W, 0.28 * H] };
      P.push(ell(T.c, T.r, 'skin2', { pat: 'plates' }));
      P.push(ell([0.1 * W, 0, 0.55 * H], [0.22 * W, 0.29 * W, 0.24 * H], 'skin', { pat: ind.pattern }));
      // the head, sunk in the shell's front: a heavy brow, three eyes in a row, a wide mouth
      const headC = [0.2 * W, 0, 0.83 * H], headR = [0.15 * W, 0.17 * W, 0.12 * H];
      bones.push({ id: 'head', p: [0.1, 0, 0.78 * H], axis: 'yaw', amp: 0.06 });
      P.push(ell(headC, headR, 'skin', { bone: 'head' }));
      P.push(ell([0.28 * W, 0, 0.875 * H], [0.07 * W, 0.15 * W, 0.035 * H], 'skin2', { bone: 'head' }));
      for (const y of [-0.068, 0, 0.068]) P.push(ell([0.33 * W, y * W, 0.835 * H], [0.02, 0.022, 0.022], 'eye', { bone: 'head' }));
      P.push(ell([0.33 * W, 0, 0.775 * H], [0.025, 0.08 * W, 0.012], 'dark', { bone: 'head' }));
      const sh = 0.7 * H, arms = [], hands = {};
      for (const s of [1, -1]) {
        const y = s * 0.37 * W, arm = `arm${pair(s)}`;
        bones.push({ id: arm, p: [0.02, y, sh], axis: 'pitch', amp: 0.3, ph: s > 0 ? Math.PI : 0 });
        const a = [0.04, y, sh], el = [0.08, s * 0.42 * W, 0.5 * H], hd = [0.13, s * 0.41 * W, 0.33 * H];
        P.push(limb(a, el, 0.085 * W, 'skin', { bone: arm }), limb(el, hd, 0.08 * W, 'skin', { bone: arm }), ell(hd, [0.075 * W, 0.07 * W, 0.065 * W], 'skin2', { bone: arm }));
        arms.push({ a, b: el, r: 0.085 * W, bone: arm }); hands[pair(s)] = { p: hd, bone: arm };
      }
      const A = { torso: T, waist: 0.38 * H, waistR: [0.27 * W, 0.33 * W], shoulder: sh + 0.04, shoulderY: 0.33 * W, knee: 0.18 * H, hem: 0.06, back: [T.c[0] - T.r[0], 0, T.c[2]], face: [0.34 * W, 0, 0.82 * H], headC, headR, headTop: 0.95 * H, hands, arms, thigh: { p: [0.1, -0.19 * W, 0.24 * H], bone: 'legR' }, jewel: [[0.22 * W, 0.165 * W, 0.86 * H], [0.22 * W, -0.165 * W, 0.86 * H]] };
      return { parts: P, bones, anchors: A, bob: 0.03 };
    },
  },

  selleth: {
    id: 'selleth', name: 'Selleth', plural: 'Selleth', height: [2.1, 2.7], builds: { slight: 0.55, average: 0.4, heavy: 0.05 },
    text: 'Tall and slender, long-necked and crested, walking on the balls of their feet. Pilgrims, merchants and navigators who think every road a song.',
    skin: [[150, 196, 190], [184, 160, 206], [214, 196, 160], [226, 220, 206], [130, 170, 206]],
    skin2: [[236, 120, 100], [230, 190, 80], [150, 90, 190], [90, 170, 140], [220, 110, 150]],
    eye: [[30, 30, 60], [200, 150, 40], [20, 90, 80]], glow: [[170, 240, 255], [255, 220, 140]], horn: [[220, 210, 190]],
    patterns: ['none', 'spots', 'stripes'],
    factions: [
      { id: 'choir', name: 'the Choir of Lanes', short: 'Choir of Lanes', colors: [[220, 214, 200], [90, 120, 200]], dialect: 'highlane', line: 'The Choir walks every lane once, and sings it for those who come after.' },
      { id: 'ivaresh', name: 'House Ivaresh', short: 'House Ivaresh', colors: [[120, 40, 60], [220, 180, 90]], dialect: 'market', line: 'House Ivaresh has an office on every station worth the name. And some that are not.' },
      { id: 'wayfinders', name: 'the Wayfinders\' Circle', short: 'Wayfinders', colors: [[70, 110, 90], [200, 190, 140]], dialect: 'highlane', line: 'The Wayfinders go first, so that others may go safely. Mostly we go first.' },
    ],
    dialects: ['highlane', 'market'],
    clothing: ['robe', 'coat', 'wrap'], gear: ['staff', 'satchel', 'pad', 'jewelry', 'belt'],
    roles: ['pilgrim', 'trader', 'navigator', 'envoy'],
    naming: (r) => { const S = ['Il', 'va', 'reth', 'sae', 'ty', 'lin', 'esh', 'or', 've', 'thal', 'mi', 'ne', 'ari', 'sel']; const w = (k, n) => Array.from({ length: n }, (_, i) => S[Math.floor(r(k + i) * S.length)]).join(''); const a = w(1, 3), b = w(5, 2); return `${a[0].toUpperCase()}${a.slice(1)} ${b[0].toUpperCase()}${b.slice(1)}`; },
    lore: ['I have walked the long lanes since before my crest came in.', 'Every road is a song, and every song is a road. You should listen more.', 'I am told my kind are tall. I am told your kind are hurried.', 'The light here is wrong for my eyes, but the company is pleasant.'],
    body(ind) {
      const H = ind.height, W = ind.W, P = [], bones = [], hip = 0.45 * H;
      // legs that bend back at the ankle: thigh, shin, a long foot
      for (const s of [1, -1]) {
        const y = s * 0.1 * W, leg = `leg${pair(s)}`;
        bones.push({ id: leg, p: [0, y, hip], axis: 'pitch', amp: 0.38, ph: s > 0 ? 0 : Math.PI });
        const k = [0.14, y, 0.28 * H], an = [-0.04, y, 0.09 * H], toe = [0.13, y, 0.02];
        P.push(limb([0, y, hip], k, 0.062 * W, 'skin', { bone: leg }), limb(k, an, 0.044 * W, 'skin', { bone: leg }), limb(an, toe, [0.032, 0.03], 'skin2', { bone: leg }));
      }
      const T = { c: [0, 0, 0.57 * H], r: [0.11 * W, 0.15 * W, 0.13 * H] };
      P.push(ell(T.c, T.r, 'skin', { pat: ind.pattern }));
      P.push(ell([0.02, 0, 0.63 * H], [0.12 * W, 0.16 * W, 0.07 * H], 'skin', { pat: ind.pattern }));
      // the long neck, the narrow head with its snout and crest, eyes to the sides
      bones.push({ id: 'head', p: [0.03, 0, 0.68 * H], axis: 'pitch', amp: 0.05, ph: Math.PI / 2 });
      const headC = [0.16, 0, H - 0.2], headR = [0.12, 0.085, 0.07], hz = headC[2];
      P.push(limb([0.03, 0, 0.68 * H], [0.13, 0, hz - 0.03], 0.052, 'skin', { bone: 'head' }));
      P.push(ell(headC, headR, 'skin', { bone: 'head' }), ell([0.27, 0, hz - 0.02], [0.08, 0.05, 0.04], 'skin', { bone: 'head' }));
      // the crest, rising from the crown and swept back
      P.push(limb([0.14, 0, hz + 0.05], [-0.14, 0, hz + 0.17], [0.065, 0.014], 'skin2', { bone: 'head' }));
      for (const s of [1, -1]) P.push(ell([0.2, s * 0.07, hz + 0.012], [0.028, 0.014, 0.022], 'eye', { bone: 'head' }));
      const arms = [], forearms = [], hands = {};
      for (const s of [1, -1]) {
        const arm = `arm${pair(s)}`, a = [0.01, s * 0.17 * W, 0.68 * H], el = [0.01, s * 0.24 * W, 0.5 * H], hd = [0.09, s * 0.23 * W, 0.37 * H];
        bones.push({ id: arm, p: a, axis: 'pitch', amp: 0.22, ph: s > 0 ? Math.PI : 0 });
        P.push(limb(a, el, 0.034 * W, 'skin', { bone: arm }), limb(el, hd, 0.03 * W, 'skin', { bone: arm }), ell(hd, [0.04, 0.025, 0.05], 'skin2', { bone: arm }));
        arms.push({ a, b: el, r: 0.034 * W, bone: arm }); forearms.push({ a: el, b: hd, r: 0.03 * W, bone: arm }); hands[pair(s)] = { p: hd, bone: arm };
      }
      const A = { torso: T, waist: 0.47 * H, waistR: [0.1 * W, 0.14 * W], shoulder: 0.69 * H, shoulderY: 0.15 * W, knee: 0.27 * H, hem: 0.05 * H, back: [-0.11 * W, 0, 0.6 * H], face: [0.34, 0, hz - 0.02], headC, headR, headTop: H, hands, arms, forearms, thigh: { p: [0.09, -0.1 * W, 0.38 * H], bone: 'legR' }, jewel: [[0.14, 0.088, hz - 0.01], [0.14, -0.088, hz - 0.01]] };
      return { parts: P, bones, anchors: A, bob: 0.035 };
    },
  },

  kethri: {
    id: 'kethri', name: 'Kethri', plural: 'Kethri', height: [1.5, 1.95], builds: { average: 0.6, slight: 0.25, heavy: 0.15 },
    text: 'Four-armed and chitin-plated, with compound eyes and a hive behind them. Builders and brokers, precise, tireless, and never quite alone.',
    skin: [[40, 70, 50], [150, 100, 30], [40, 50, 90], [120, 40, 30], [60, 60, 64]],
    skin2: [[70, 110, 70], [200, 150, 60], [70, 90, 150], [170, 70, 50], [100, 100, 108]],
    eye: [[20, 24, 30], [50, 12, 12], [10, 40, 30]], glow: [[140, 255, 170], [255, 190, 80]], horn: [[60, 60, 60]],
    patterns: ['bands', 'none'],
    factions: [
      { id: 'tessar', name: 'Hive Tessar', short: 'Hive Tessar', colors: [[100, 66, 30], [200, 170, 60]], dialect: 'hive', line: 'Tessar is many. Tessar is patient. Tessar remembers who paid.' },
      { id: 'lattice', name: 'the Lattice Guild', short: 'Lattice Guild', colors: [[50, 60, 80], [120, 220, 200]], dialect: 'lattice', line: 'The Guild builds to contract, to tolerance, and on time.' },
      { id: 'unbound', name: 'the Unbound Swarm', short: 'Unbound', colors: [[96, 34, 30], [40, 40, 44]], dialect: 'hive', line: 'We left the hive. The hive did not leave us. It is complicated.' },
    ],
    dialects: ['hive', 'lattice'],
    clothing: ['harness', 'plates', 'wrap', 'none'], gear: ['drone', 'pack', 'belt', 'pad', 'goggles', 'tool'],
    roles: ['engineer', 'courier', 'trader', 'broker'],
    naming: (r) => `${['Tk', 'Kr', 'Ts', 'Ch', 'Ix', 'Zk'][Math.floor(r(1) * 6)]}'${['essa', 'ikk', 'arr', 'ezz', 'ith', 'aqq', 'orr'][Math.floor(r(2) * 7)]}${r(3) > 0.5 ? `-${2 + Math.floor(r(4) * 7)}` : ''}`,
    lore: ['I came from the hive of Tessar, and I carry its scent still.', 'My upper hands are for building. My lower hands are for holding what I build.', 'I do not sleep. I wait, and I count.', 'The hive-mind is far away now. It is very quiet in my head.'],
    body(ind) {
      const H = ind.height, W = ind.W, P = [], bones = [], hip = 0.42 * H, pat = ind.pattern;
      for (const s of [1, -1]) {
        const y = s * 0.12 * W, leg = `leg${pair(s)}`;
        bones.push({ id: leg, p: [-0.02, y, hip], axis: 'pitch', amp: 0.34, ph: s > 0 ? 0 : Math.PI });
        const k = [0.12, s * 0.15 * W, 0.25 * H], an = [-0.03, s * 0.14 * W, 0.08 * H], toe = [0.09, s * 0.14 * W, 0.02];
        P.push(limb([-0.02, y, hip], k, 0.05 * W, 'skin', { bone: leg, pat }), limb(k, an, 0.038 * W, 'skin', { bone: leg }), limb(an, toe, [0.03, 0.025], 'skin2', { bone: leg }));
      }
      P.push(limb([-0.06, 0, 0.47 * H], [-0.36 * W, 0, 0.36 * H], 0.15 * W, 'skin2', { pat: 'bands' })); // the abdomen behind
      const T = { c: [0.02, 0, 0.6 * H], r: [0.13 * W, 0.15 * W, 0.14 * H] };
      P.push(ell(T.c, T.r, 'skin', { pat }));
      bones.push({ id: 'head', p: [0.06, 0, 0.74 * H], axis: 'yaw', amp: 0.08 });
      P.push(ell([0.08, 0, 0.745 * H], [0.05, 0.06, 0.05], 'skin2', { bone: 'head' }));
      const headC = [0.13, 0, 0.82 * H], headR = [0.09, 0.1, 0.09];
      P.push(ell(headC, headR, 'skin', { bone: 'head' }));
      for (const s of [1, -1]) {
        P.push(ell([0.17, s * 0.066, 0.85 * H], [0.045, 0.04, 0.055], 'eye', { bone: 'head' }));
        P.push(limb([0.19, s * 0.04, 0.77 * H], [0.255, s * 0.012, 0.73 * H], 0.014, 'skin2', { bone: 'head' })); // mandibles
        P.push(limb([0.15, s * 0.035, 0.9 * H], [0.22, s * 0.12, H - 0.02], 0.008, 'skin2', { bone: 'head' })); // antennae
      }
      // four arms: the upper pair for work, the lower for holding
      const arms = [], hands = {};
      for (const s of [1, -1]) {
        for (const [lvl, z0, z1, z2, amp] of [['', 0.7, 0.58, 0.55, 0.25], ['2', 0.58, 0.47, 0.43, 0.18]]) {
          const arm = `arm${lvl}${pair(s)}`, a = [0.04, s * (lvl ? 0.13 : 0.15) * W, z0 * H], el = [0.1, s * (lvl ? 0.2 : 0.23) * W, z1 * H], hd = [lvl ? 0.15 : 0.2, s * (lvl ? 0.16 : 0.19) * W, z2 * H];
          bones.push({ id: arm, p: a, axis: 'pitch', amp, ph: (s > 0) === !lvl ? Math.PI : 0 });
          P.push(limb(a, el, 0.03 * W, 'skin', { bone: arm }), limb(el, hd, 0.025 * W, 'skin', { bone: arm }), ell(hd, [0.035, 0.02, 0.022], 'skin2', { bone: arm }));
          if (!lvl) { arms.push({ a, b: el, r: 0.03 * W, bone: arm }); hands[pair(s)] = { p: hd, bone: arm }; }
        }
      }
      const A = { torso: T, waist: 0.5 * H, waistR: [0.11 * W, 0.13 * W], shoulder: 0.71 * H, shoulderY: 0.15 * W, knee: 0.25 * H, hem: 0.08 * H, back: [-0.12 * W, 0, 0.64 * H], face: [0.22, 0, 0.82 * H], headC, headR, headTop: H, hands, arms, thigh: { p: [0.07, -0.13 * W, 0.34 * H], bone: 'legR' }, jewel: [[0.22, 0.12, H - 0.02], [0.22, -0.12, H - 0.02]] };
      return { parts: P, bones, anchors: A, bob: 0.025 };
    },
  },

  mhuun: {
    id: 'mhuun', name: 'Mhuun', plural: 'Mhuun', height: [2.2, 2.6], builds: { heavy: 0.6, average: 0.35, slight: 0.05 },
    text: 'Big, shaggy and horned, hunched forward on thick legs. Herders on their own moons, hired muscle and haulers everywhere else; loud, loyal, hard to embarrass.',
    skin: [[110, 80, 56], [130, 126, 120], [200, 186, 160], [150, 90, 56], [70, 60, 52]],
    skin2: [[150, 120, 90], [170, 166, 160], [230, 220, 200], [190, 130, 90], [110, 96, 84]],
    eye: [[200, 140, 40], [60, 30, 20]], glow: [[255, 180, 90]], horn: [[230, 220, 196], [60, 54, 50], [180, 150, 110]],
    patterns: ['shag'],
    factions: [
      { id: 'freeholds', name: 'the Freeholds', short: 'Freeholds', colors: [[110, 80, 40], [70, 110, 60]], dialect: 'hold', line: 'A Freeholder owes no one but the herd. And the bank. Mostly the bank.' },
      { id: 'ironhorn', name: 'the Iron Horn Company', short: 'Iron Horn', colors: [[60, 60, 66], [170, 40, 30]], dialect: 'company', line: 'The Iron Horn takes any contract that pays, and keeps every one it takes.' },
      { id: 'moot', name: 'the Herders\' Moot', short: 'Herders\' Moot', colors: [[150, 120, 70], [60, 90, 140]], dialect: 'hold', line: 'The Moot sits once a year and argues for a season. It is the best season.' },
    ],
    dialects: ['hold', 'company'],
    clothing: ['kilt', 'harness', 'mantle', 'plates'], gear: ['pack', 'belt', 'tool', 'jewelry', 'holster'],
    roles: ['mercenary', 'herder', 'trader', 'hauler'],
    naming: (r) => `${['Grath', 'Bor', 'Ulm', 'Hask', 'Murr', 'Dorn', 'Varg', 'Ost', 'Bruna', 'Hild'][Math.floor(r(1) * 10)]} ${['Ashfell', 'Stonehorn', 'Longwalk', 'Deepvale', 'Redmane', 'Hollowhill', 'Greycrag'][Math.floor(r(2) * 7)]}`,
    lore: ['I have herded skyfloats across four moons and lost only one. It was a bad one.', 'My horns were filed down once, in a contract I would rather forget.', 'Your chairs are too small. Your doors are too small. Your drinks are much too small.', 'Back home we settle debts with a song and a shove.'],
    body(ind) {
      const H = ind.height, W = ind.W, P = [], bones = [], hip = 0.42 * H;
      for (const s of [1, -1]) {
        const y = s * 0.21 * W, leg = `leg${pair(s)}`;
        bones.push({ id: leg, p: [0, y, hip], axis: 'pitch', amp: 0.3, ph: s > 0 ? 0 : Math.PI });
        const k = [0.07, s * 0.23 * W, 0.23 * H], an = [-0.02, s * 0.23 * W, 0.06 * H];
        P.push(limb([0, y, hip], k, 0.12 * W, 'skin', { bone: leg, pat: 'shag' }), limb(k, an, 0.095 * W, 'skin', { bone: leg, pat: 'shag' }), ell([0.07, s * 0.23 * W, 0.04], [0.15, 0.1 * W, 0.05], 'horn', { bone: leg }));
      }
      const T = { c: [0.03, 0, 0.6 * H], r: [0.27 * W, 0.33 * W, 0.2 * H] };
      P.push(ell(T.c, T.r, 'skin', { pat: 'shag' }), ell([0.13, 0, 0.7 * H], [0.2 * W, 0.3 * W, 0.13 * H], 'skin2', { pat: 'shag' }));
      // the head, carried low and forward: a broad muzzle, small deep eyes, two sweeping horns
      bones.push({ id: 'head', p: [0.2, 0, 0.78 * H], axis: 'pitch', amp: 0.06, ph: Math.PI / 2 });
      const headC = [0.3, 0, 0.83 * H], headR = [0.16, 0.15, 0.14];
      P.push(ell(headC, headR, 'skin', { bone: 'head', pat: 'shag' }), ell([0.45, 0, 0.79 * H], [0.1, 0.09, 0.075], 'skin2', { bone: 'head' }), ell([0.54, 0, 0.8 * H], [0.02, 0.05, 0.025], 'dark', { bone: 'head' }));
      for (const s of [1, -1]) {
        P.push(ell([0.43, s * 0.075, 0.87 * H], [0.015, 0.02, 0.018], 'eye', { bone: 'head' }));
        P.push(limb([0.3, s * 0.12, 0.92 * H], [0.22, s * 0.3, 0.97 * H], 0.04, 'horn', { bone: 'head' }), limb([0.22, s * 0.3, 0.97 * H], [0.33, s * 0.38, H], 0.028, 'horn', { bone: 'head' }));
      }
      const arms = [], hands = {};
      for (const s of [1, -1]) {
        const arm = `arm${pair(s)}`, a = [0.07, s * 0.35 * W, 0.73 * H], el = [0.13, s * 0.42 * W, 0.52 * H], hd = [0.2, s * 0.4 * W, 0.32 * H];
        bones.push({ id: arm, p: a, axis: 'pitch', amp: 0.28, ph: s > 0 ? Math.PI : 0 });
        P.push(limb(a, el, 0.085 * W, 'skin', { bone: arm, pat: 'shag' }), limb(el, hd, 0.075 * W, 'skin', { bone: arm, pat: 'shag' }), ell(hd, [0.08 * W, 0.07 * W, 0.07 * W], 'skin2', { bone: arm }));
        arms.push({ a, b: el, r: 0.085 * W, bone: arm }); hands[pair(s)] = { p: hd, bone: arm };
      }
      bones.push({ id: 'tail', p: [-0.22 * W, 0, 0.45 * H], axis: 'yaw', amp: 0.3 });
      P.push(limb([-0.22 * W, 0, 0.45 * H], [-0.42 * W, 0, 0.28 * H], 0.045, 'skin', { bone: 'tail', pat: 'shag' }), ell([-0.44 * W, 0, 0.25 * H], [0.05, 0.05, 0.08], 'skin2', { bone: 'tail', pat: 'shag' }));
      const A = { torso: T, waist: 0.44 * H, waistR: [0.25 * W, 0.3 * W], shoulder: 0.77 * H, shoulderY: 0.33 * W, knee: 0.23 * H, hem: 0.08 * H, back: [-0.24 * W, 0, 0.64 * H], face: [0.55, 0, 0.8 * H], headC, headR, headTop: H, hands, arms, thigh: { p: [0.12 * W, -0.21 * W, 0.33 * H], bone: 'legR' }, jewel: [[0.3, 0.355, 0.995 * H], [0.3, -0.355, 0.995 * H]] };
      return { parts: P, bones, anchors: A, bob: 0.04 };
    },
  },

  ithiri: {
    id: 'ithiri', name: 'Ithiri', plural: 'Ithiri', height: [1.7, 2.1], builds: { average: 0.6, slight: 0.25, heavy: 0.15 },
    text: 'Drifting bells from the gas giants\' upper air, glowing, trailing tendrils, carried through thin air by a rig. Envoys and scholars; slow to speak, and they hear voices as colors.',
    skin: [[196, 170, 230], [150, 220, 200], [236, 170, 200], [170, 210, 240]],
    skin2: [[150, 120, 200], [100, 180, 160], [200, 120, 160], [120, 160, 210]],
    eye: [[120, 255, 240]], glow: [[120, 255, 240], [255, 220, 120], [255, 120, 220], [170, 200, 255]], horn: [[200, 200, 210]],
    patterns: ['glowspots', 'none'],
    factions: [
      { id: 'drift', name: 'the Drift', short: 'the Drift', colors: [[160, 190, 220], [230, 230, 240]], dialect: 'drift', line: 'the drift goes where the warm currents go. sometimes the warm currents go to stations.' },
      { id: 'assembly', name: 'the Quiet Assembly', short: 'Quiet Assembly', colors: [[80, 70, 120], [220, 200, 150]], dialect: 'assembly', line: 'The Quiet Assembly speaks for the Ithiri among the other peoples. Softly.' },
      { id: 'brightwater', name: 'the Brightwater Consortium', short: 'Brightwater', colors: [[40, 120, 140], [230, 200, 100]], dialect: 'assembly', line: 'Brightwater trades in gases, light and patience. We have a great deal of patience.' },
    ],
    dialects: ['drift', 'assembly'],
    clothing: ['veil', 'ribbons', 'none'], gear: ['lantern', 'canisters', 'pad', 'jewelry'],
    roles: ['envoy', 'scholar', 'trader', 'wanderer'],
    naming: (r) => `${['First', 'Third', 'Fifth', 'Seventh', 'Ninth', 'Eleventh'][Math.floor(r(1) * 6)]} ${['Pale', 'Slow', 'Quiet', 'Bright', 'Deep', 'Soft', 'Far'][Math.floor(r(2) * 7)]} ${['Lantern', 'Tide', 'Ember', 'Current', 'Veil', 'Bloom', 'Echo'][Math.floor(r(3) * 7)]}`,
    lore: ['I drifted between the gas giants for a hundred of your years before I came here.', 'My rig carries me where the air is thin. I am grateful to it.', 'Your voices are a warm orange. Mostly.', 'I taste your station\'s light. It is a little sour.'],
    body(ind) {
      const H = ind.height, W = ind.W, P = [], bones = [];
      // the bell, its frill, the tendrils hanging from under it (no legs: it floats)
      const T = { c: [0, 0, 0.78 * H], r: [0.3 * W, 0.3 * W, 0.17 * H] };
      P.push(ell(T.c, T.r, 'skin', { pat: ind.pattern === 'none' ? null : 'glowspots' }));
      P.push(cyl([0, 0, 0.6 * H], [0.33 * W, 0.33 * W, 0.03 * H], 0.85, 'skin2'), ell([0, 0, 0.6 * H], [0.2 * W, 0.2 * W, 0.06 * H], 'skin2'));
      for (const [id, ph] of [['tendA', 0], ['tendB', Math.PI / 2]]) bones.push({ id, p: [0, 0, 0.6 * H], axis: 'pitch', amp: 0.13, ph, rest: -0.06 });
      const tips = [];
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4 + Math.PI / 8, rho = 0.2 * W, top = [rho * Math.cos(a), rho * Math.sin(a), 0.6 * H], bot = [rho * 1.15 * Math.cos(a), rho * 1.15 * Math.sin(a), (0.17 + 0.06 * (k % 3)) * H];
        P.push(limb(top, bot, 0.022, 'skin2', { bone: k % 2 ? 'tendA' : 'tendB' }));
        if (k % 2) tips.push(bot);
      }
      for (const y of [-0.07, 0, 0.07]) P.push(ell([0.29 * W, y * W, 0.8 * H], [0.015, 0.025, 0.03], 'glow')); // its sense-organs, at the front
      // the rig: a ring of fittings round its middle, a lift pod each side, the voder before it
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4, ax = [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
        P.push(box([0.31 * W * Math.cos(a), 0.31 * W * Math.sin(a), 0.72 * H], [0.03, 0.04, 0.018], 'metal', { ax }));
      }
      for (const s of [1, -1]) P.push(cyl([0, s * 0.37 * W, 0.7 * H], [0.05, 0.05, 0.07], 0.7, 'metal'), ell([0, s * 0.37 * W, 0.62 * H], [0.035, 0.035, 0.015], 'glow'));
      P.push(box([0.32 * W, 0, 0.7 * H], [0.03, 0.06, 0.03], 'metal'), box([0.352 * W, 0, 0.7 * H], [0.004, 0.04, 0.006], 'glow'));
      // two longer feeding arms, for what it carries
      const hands = {};
      for (const s of [1, -1]) {
        const arm = `arm${pair(s)}`, a = [0.14 * W, s * 0.1 * W, 0.62 * H], hd = [0.27 * W, s * 0.17 * W, 0.42 * H];
        bones.push({ id: arm, p: a, axis: 'pitch', amp: 0.15, ph: s > 0 ? Math.PI : 0 });
        P.push(limb(a, hd, 0.028, 'skin', { bone: arm }), ell(hd, [0.035, 0.035, 0.035], 'skin2', { bone: arm }));
        hands[pair(s)] = { p: hd, bone: arm };
      }
      const A = { torso: T, waist: 0.62 * H, waistR: [0.3 * W, 0.3 * W], shoulder: 0.75 * H, shoulderY: 0.3 * W, knee: 0.3 * H, hem: 0.3 * H, back: [-0.31 * W, 0, 0.78 * H], face: [0.3 * W, 0, 0.8 * H], headC: T.c, headR: T.r, headTop: 0.95 * H, hands, arms: [], thigh: { p: [0.22 * W, -0.1 * W, 0.42 * H], bone: 'tendA' }, jewel: tips };
      return { parts: P, bones, anchors: A, bob: 0.05 };
    },
  },
};
// the peoples drawn from the player's own concepts, each in a file of its own
Object.assign(SPECIES, { krathul: KRATHUL });
export const SPECIES_IDS = Object.keys(SPECIES);
