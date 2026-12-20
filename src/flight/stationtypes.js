// The kinds of station. Every station docks the same way: its drum, the
// slot in the drum's front face, the tunnel and the hangar with its pads
// (world3d.js STATION). What's built round the drum is the station's own,
// each an original take on a kind of station people know:
//   drum:      the eight-sided drum alone, turning on its axis (Elite's Coriolis)
//   wheel:     two great wheels on the drum's axis, on spokes (2001's Space Station V)
//   pylons:    a ring round the drum, three docking pylons curving forward from it (Deep Space Nine)
//   spire:     a long spine behind the drum with three towers on it (Alien: Isolation's Sevastopol, Spacedock)
//   orb:       the drum set in the face of a refinery sphere, a trench round its middle (a battle moon, peaceful)
//   cylinder:  a long habitat cylinder behind the drum, its window strips lit (an O'Neill cylinder, Babylon 5)
//   rock:      the drum sunk into a hollowed asteroid (Elite's asteroid bases)
//   patchwork: hulls and tanks welded on round the drum, a dish, warm lights (Outer Wilds, No Man's Sky's outposts)
// Each kind: what it's called and said to be, how far its structure reaches (km, for what can hit it), and its
// solid shapes beyond the drum (station meters; the drum's own shape is world3d.js's). Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';

const spokes = (x, r0, r1, n, w, a0 = Math.PI / 4) => Array.from({ length: n }, (_, k) => { const a = a0 + (k * Math.PI * 2) / n, c = Math.cos(a), s = Math.sin(a); return { k: 'cap', a: [x, r0 * c, r0 * s], b: [x, r1 * c, r1 * s], r: w }; });
/**
 * A pylon's curve, at an angle round the axis: [radius, x] points, in the old drum's frame (EXTRAS_DX moves them back with the rear face). drum3: the three forward points
 * keep the old drum's reach past the front plate (it stood at 550: the tips were 870 m past it; with the drum 350 m longer and the points moved back with it they stopped at 170),
 * so they are 350 m further forward here, and the tips stand 870 m out from the new front plate again.
 */
export const PYLON = [[2200, -250], [2380, 1050], [2340, 1700], [2160, 2120]];
const at = (a, r, x) => [x, r * Math.cos(a), r * Math.sin(a)];

export const STATION_TYPES = {
  drum: { name: 'Drum station', text: 'An eight-sided drum, turning on its long axis, the slot in its face. The commonest kind.', reach: 1.5, solids: [] },
  wheel: {
    name: 'Twin-wheel station', text: 'Two great wheels on the drum\'s axis, turning with it, their rims lit: gravity enough to walk in, and a view.',
    reach: 3.2, solids: [{ k: 'torus', x: 40, R: 2600, r: 170 }, { k: 'torus', x: -1200, R: 2600, r: 170 }, { k: 'cyl', x0: -1400, x1: -550, r: 300 }, ...spokes(40, 850, 2440, 4, 70), ...spokes(-1200, 280, 2440, 4, 70)],
  },
  pylons: {
    name: 'Pylon ring station', text: 'A ring round the drum on six spokes, and three docking pylons curving forward from it, ships moored at their tips.',
    reach: 3.0, solids: [{ k: 'torus', x: -250, R: 2200, r: 150 }, ...spokes(-250, 850, 2060, 6, 50, 0), ...[Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6].flatMap((a) => PYLON.slice(1).map((p, i) => ({ k: 'cap', a: at(a, PYLON[i][0], PYLON[i][1]), b: at(a, p[0], p[1]), r: 80 })))],
  },
  spire: {
    name: 'Spire station', text: 'A long spine run back from the drum, three towers of decks along it and a crown of antennas at its end. Corridors for days.',
    reach: 4.95, solids: [{ k: 'cyl', x0: -4300, x1: -550, r: 260 }, ...[0, 1, 2].map((i) => { const a = Math.PI / 2 + (i * Math.PI * 2) / 3; return { k: 'cap', a: at(a, 250, -2400), b: at(a, 1500, -2400), r: 300 }; }), { k: 'torus', x: -4300, R: 700, r: 60 }],
  },
  orb: {
    name: 'Refinery orb', text: 'The drum set in the face of a great sphere of tanks and refineries, a trench of lights round its middle.',
    reach: 3.5, solids: [{ k: 'sphere', c: [-1300, 0, 0], r: 1700 }],
  },
  cylinder: {
    name: 'Habitat cylinder', text: 'A long cylinder behind the drum, turning with it: inside, fields and towns on its curving floor, sunlight down its window strips.',
    reach: 6.3, solids: [{ k: 'cyl', x0: -5600, x1: -550, r: 1300 }],
  },
  rock: {
    name: 'Asteroid base', text: 'An asteroid hollowed out, the drum sunk into its face. Miners\' stations, mostly, out where the rock is.',
    reach: 4.0, solids: [{ k: 'ell', c: [-1600, 0, 0], r: [1750, 1850, 1700] }],
  },
  patchwork: {
    name: 'Patchwork station', text: 'Old hulls, tanks and cabins welded on round the drum by whoever needed the room, a dish on a mast, warm lights in the windows.',
    reach: 2.0, solids: [{ k: 'box', min: [-560, 860, -260], max: [140, 1260, 200] }, { k: 'box', min: [-300, -1180, -160], max: [300, -860, 240] }, { k: 'box', min: [-500, -220, 860], max: [60, 260, 1200] },
      { k: 'cap', a: [-200, -150, -880], b: [-200, -150, -1300], r: 170 }, { k: 'cap', a: [-700, 0, 0], b: [-1500, 0, 0], r: 120 }],
  },
};
/**
 * What each kind builds round the drum was laid out for the old drum (1100 m long, its back face at x = -550). The drum is now 1800 m long (drum2),
 * its back face at -900: everything built round it moves back with it, 350 m (the mesh's extras by the same amount, models.js).
 */
export const EXTRAS_DX = -350; // (so each kind's reach below grew by it where its structure reaches back)
const shifted = (s) => {
  const d = EXTRAS_DX;
  switch (s.k) {
    case 'torus': return { ...s, x: s.x + d };
    case 'cyl': return { ...s, x0: s.x0 + d, x1: s.x1 + d };
    case 'sphere': case 'ell': return { ...s, c: [s.c[0] + d, s.c[1], s.c[2]] };
    case 'box': return { ...s, min: [s.min[0] + d, s.min[1], s.min[2]], max: [s.max[0] + d, s.max[1], s.max[2]] };
    case 'cap': return { ...s, a: [s.a[0] + d, s.a[1], s.a[2]], b: [s.b[0] + d, s.b[1], s.b[2]] };
    default: return s;
  }
};
for (const T of Object.values(STATION_TYPES)) T.solids = T.solids.map(shifted);
export const STATION_TYPE_IDS = Object.keys(STATION_TYPES);

/** A station's kind, from its id: frontier outposts mostly asteroid bases and patchwork, the rest any kind. */
export function stationTypeOf(stn) {
  const u = hash(strHash(`${stn.id}:type`), 1);
  if (stn.outpost) return u < 0.45 ? 'rock' : u < 0.8 ? 'patchwork' : 'drum';
  const w = [['drum', 0.22], ['wheel', 0.13], ['pylons', 0.13], ['spire', 0.12], ['orb', 0.11], ['cylinder', 0.11], ['rock', 0.09], ['patchwork', 0.09]];
  let a = u * w.reduce((s, x) => s + x[1], 0);
  for (const [id, k] of w) { if (a < k) return id; a -= k; }
  return 'drum';
}

/** Whether a box (center q, half extents e) touches one of the shapes (station meters). */
export function solidHit(s, q, e) {
  const m = Math.max(e[0], e[1], e[2]), [x, y, z] = q;
  switch (s.k) {
    case 'torus': return Math.hypot(Math.hypot(y, z) - s.R, x - s.x) < s.r + m;
    case 'cyl': return x > s.x0 - e[0] && x < s.x1 + e[0] && Math.hypot(y, z) < s.r + m;
    case 'sphere': return Math.hypot(x - s.c[0], y - s.c[1], z - s.c[2]) < s.r + m;
    case 'ell': return Math.hypot((x - s.c[0]) / (s.r[0] + m), (y - s.c[1]) / (s.r[1] + m), (z - s.c[2]) / (s.r[2] + m)) < 1;
    case 'box': return x > s.min[0] - e[0] && x < s.max[0] + e[0] && y > s.min[1] - e[1] && y < s.max[1] + e[1] && z > s.min[2] - e[2] && z < s.max[2] + e[2];
    case 'cap': {
      const d = [s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]], L2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
      const t = Math.max(0, Math.min(1, ((x - s.a[0]) * d[0] + (y - s.a[1]) * d[1] + (z - s.a[2]) * d[2]) / (L2 || 1)));
      return Math.hypot(x - s.a[0] - d[0] * t, y - s.a[1] - d[1] * t, z - s.a[2] - d[2] * t) < s.r + m;
    }
    default: return false;
  }
}
