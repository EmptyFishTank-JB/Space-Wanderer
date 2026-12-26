// The galaxy map bubble shots' cases (dev/galmap-bubbles.html's options for each; the parity page and the shot tools share them):
// layouts of made-up settled systems (faction, radius in ly), and the real map's own stars at Sol and Thal 9258.
export const AMBER = 'lantern', BLUE = 'meridian', PURPLE = 'cobalt';
/** The shots: name, the page's options. The user's spot: Thal 9258 (a Meridian frontier outpost, the Mbeki Liberation Front's blue bubble) among the Lantern Worlds. */
export const THAL = [-75.1, 297, 60.9];
export const SHOTS = [
  ...[['a', -1.9, 0.5, 22], ['b', -2.6, 0.3, 22], ['c', -0.9, 0.75, 26], ['d', 0.2, 0.2, 30]].map(([k, yaw, pitch, dist]) => ({ name: `real-thal-${k}`, o: { real: true, focus: THAL, yaw, pitch, dist, pick: THAL } })),
  // a blue bubble in front of separate amber and purple ones: the nearer shows the farther through it, and no wall between them
  ...[['a', 0.0, 0.18], ['b', 0.5, 0.3], ['c', 1.0, 0.45], ['d', -0.5, 0.12]].map(([k, yaw, pitch]) => ({ name: `behind-${k}`, o: { focus: [0, 8, 0], yaw, pitch, dist: 38, synthetic: [
    { pos: [0, 0, 0], faction: BLUE, r: 4.5 }, { pos: [3, 15, 1], faction: AMBER, r: 4 }, { pos: [-2.5, 22, -1], faction: PURPLE, r: 3.6 }, { pos: [8, 9, 0], faction: AMBER, r: 2.6 }] } })),
  // a real contact in 3D: a wall on the radical plane, clipped to the lens (and a third bubble meeting both)
  ...[['a', 0.3, 0.35], ['b', 1.2, 0.5], ['c', -0.6, 0.25]].map(([k, yaw, pitch]) => ({ name: `wall-${k}`, o: { focus: [3, 1, 0], yaw, pitch, dist: 28, synthetic: [
    { pos: [0, 0, 0], faction: BLUE, r: 4.5 }, { pos: [6, 0, 0.5], faction: AMBER, r: 4 }, { pos: [3, 5, -0.5], faction: PURPLE, r: 3.2 }] } })),
  // one faction's bubbles overlapping: one union, no seam inside
  ...[['a', 0.4, 0.35], ['b', 1.4, 0.2]].map(([k, yaw, pitch]) => ({ name: `merge-${k}`, o: { focus: [1, 1, 0], yaw, pitch, dist: 26, synthetic: [
    { pos: [0, 0, 0], faction: BLUE, r: 4 }, { pos: [5, 0.5, 0], faction: BLUE, r: 3.4 }, { pos: [2.5, 4, 1], faction: BLUE, r: 3 }, { pos: [-4, -3, 0], faction: BLUE, r: 2.4 }, { pos: [12, -2, 1], faction: AMBER, r: 3 }] } })),
  // two factions in contact, nothing else: one wall on the radical plane
  ...[['a', 0.3, 0.35], ['b', 1.2, 0.5]].map(([k, yaw, pitch]) => ({ name: `wall2-${k}`, o: { focus: [3, 0, 0], yaw, pitch, dist: 24, synthetic: [{ pos: [0, 0, 0], faction: BLUE, r: 4.5 }, { pos: [6, 0, 0.5], faction: AMBER, r: 4 }] } })),
  { name: 'real-sol', o: { real: true, focus: [0, 0, 0], yaw: -1.2, pitch: 0.45, dist: 60 } },
];


// The geometry's parity cases (stage 2: the grid, stems, footings, stars, route, lanes, constellations and arrows on the
// card, tools/galmap-gpu-geometry.mjs and dev/gpu-parity.html's geometry section): the same views for both paths, with the
// bubbles off (their own parity is above) and the same budget of stars, so the two draw the very same stars.
const SOL = { real: true, focus: [0, 0, 0], yaw: -1.2, pitch: 0.45 };
export const GEO_SHOTS = [
  { name: 'sol-dense', o: { ...SOL, dist: 60, budget: 3000 } }, // (the dense Sol view the bubbles' own parity uses, now with the whole picture)
  { name: 'sol-far', o: { ...SOL, dist: 260, budget: 3000 } }, // (zoomed out: thousands of dots, the constellations' figures, few stems)
  { name: 'sol-near', o: { ...SOL, dist: 14, budget: 3000 } }, // (close in: stems and footings on every star)
  { name: 'thal-9258', o: { real: true, focus: THAL, yaw: -1.9, pitch: 0.5, dist: 22, pick: THAL, budget: 3000 } },
  { name: 'realistic-sol', o: { ...SOL, dist: 40, realistic: true, budget: 3000 } },
  { name: 'realistic-thal', o: { real: true, focus: THAL, yaw: -1.9, pitch: 0.5, dist: 22, realistic: true, budget: 3000 } },
  { name: 'route-lanes', o: { ...SOL, dist: 30, pitch: 0.6, route: { done: 1, fueled: 3, unfueled: 2 }, lanes: 45, hereShown: true, budget: 3000 } },
  { name: 'vertical-arrows', o: { ...SOL, dist: 20, vert: true, pick: THAL.map(() => 0), budget: 3000 } },
  { name: 'constellations', o: { ...SOL, dist: 420, pitch: 0.9, budget: 3000 } },
  { name: 'markers-station', o: { ...SOL, dist: 16, budget: 3000, marker: 'ring' } },
  { name: 'sizes-tilted', o: { ...SOL, dist: 22, pitch: 0.12, yaw: -0.8, pick: [0, 0, 0], budget: 3000, size: 2 } }, // (system sizes in perspective: near stars big, far ones specks; SYSTEM SIZE x2)
  { name: 'topdown-151', o: { ...SOL, dist: 151, pitch: 1.5, budget: 3000 } }, // (the camera's own set: looking straight down from 151 ly, the stars in front of it)
  { name: 'sizes-realistic-close', o: { ...SOL, dist: 6, realistic: true, budget: 3000 } },
];


// The filled territory's cases (render/bubblefill.js): a shell of one faction's spheres round an empty middle, as made-up systems
// (faction, radius in ly). The shell's spheres sit on a Fibonacci sphere of radius R; `open` (radians) leaves out those within that angle of
// the pole: with the 60-sphere shell (R 5, r 2.2) the opening at 0.5 is shut by a closing size of 1.39 ly and no less (at 0.45: 0.78, at 0.6: 1.75). Each pocket
// shot is drawn twice for the screenshots: the options as they are (the fill), and with close: 0 (what it was before).
export function shellSystems({ R = 6, r = 3.6, n = 24, open = 0, faction = BLUE } = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const z = 1 - (2 * (i + 0.5)) / n, rho = Math.sqrt(1 - z * z), ph = i * Math.PI * (3 - Math.sqrt(5));
    if (Math.acos(z) < open) continue;
    out.push({ pos: [rho * Math.cos(ph) * R, rho * Math.sin(ph) * R, z * R], faction, r });
  }
  return out;
}
const GRIDLESS = { grid: false }; // (the grid and its labels would sit behind the bubble and muddy a before-and-after)
const inside = (r, o = {}) => ({ pos: [o.x ?? 0.3, o.y ?? 0, o.z ?? 0.2], faction: AMBER, r });
export const POCKET_SHOTS = [
  { name: 'pocket-sealed-a', o: { show: GRIDLESS, focus: [0, 0, 0], yaw: 0.3, pitch: 0.5, dist: 34, synthetic: shellSystems() } },
  { name: 'pocket-sealed-b', o: { show: GRIDLESS, focus: [0, 0, 0], yaw: 1.5, pitch: 0.2, dist: 34, synthetic: shellSystems() } },
  // a foreign faction enclosed: a strong one (a big radius) pushes its cell out, a weak one is squeezed
  { name: 'pocket-foreign-strong', o: { show: GRIDLESS, focus: [0, 0, 0], yaw: 0.3, pitch: 0.5, dist: 34, synthetic: [...shellSystems(), inside(2.4)] } },
  { name: 'pocket-foreign-weak', o: { show: GRIDLESS, focus: [0, 0, 0], yaw: 0.3, pitch: 0.5, dist: 34, synthetic: [...shellSystems(), inside(1.0)] } },
  // a tunnel through the shell (60 spheres, an opening about 1.39 ly across: the least closing size that shuts it): with the closing size just above it (1.5) the
  // tunnel is shut, just below it (1.3) it stays open
  { name: 'pocket-tunnel-below', o: { show: GRIDLESS, focus: [0, 0, 0], yaw: 0.3, pitch: 1.2, dist: 22, synthetic: shellSystems({ R: 5, r: 2.2, n: 60, open: 0.5 }), close: 1.5 } },
  { name: 'pocket-tunnel-above', o: { show: GRIDLESS, focus: [0, 0, 0], yaw: 0.3, pitch: 1.2, dist: 22, synthetic: shellSystems({ R: 5, r: 2.2, n: 60, open: 0.5 }), close: 1.3 } },
  // two bubbles of one faction with a gap narrower than the tolerance: bridged
  { name: 'pocket-bridge', o: { show: GRIDLESS, focus: [0, 0, 0], yaw: 0.3, pitch: 0.4, dist: 24, synthetic: [{ pos: [-3.1, 0, 0], faction: PURPLE, r: 3 }, { pos: [3.1, 0, 0], faction: PURPLE, r: 3 }] } },
];
// Smooth unions (render/bubbles3d.js BUBBLE_SMOOTH): the creases between one faction's overlapping bubbles rounded. Each is drawn twice for the
// screenshots, with the default blend and with smooth: 0 (the hard seams it was). The peanut: two equal bubbles overlapping; the cluster: lumpy clay,
// bubbles of different sizes; the contact: a peanut with another faction's bubble meeting one lobe (the wall stays on its radical plane); the enclosed:
// an amber bubble inside a purple pocket, in its own color (its faces tinted amber, the shared wall lit).
const lobe = (x, r, faction = BLUE, y = 0, z = 0) => ({ pos: [x, y, z], faction, r });
export const SMOOTH_SHOTS = [
  { name: 'smooth-peanut-a', o: { show: GRIDLESS, focus: [0, 0, 0], yaw: 0.4, pitch: 0.35, dist: 22, synthetic: [lobe(-2.2, 3), lobe(2.2, 3)] } },
  { name: 'smooth-peanut-b', o: { show: GRIDLESS, focus: [0, 0, 0], yaw: 1.3, pitch: 0.15, dist: 22, synthetic: [lobe(-2.2, 3), lobe(2.2, 3)] } },
  ...[['a', 0.5, 0.4], ['b', -0.7, 0.25]].map(([k, yaw, pitch]) => ({ name: `smooth-cluster-${k}`, o: { show: GRIDLESS, focus: [0, 0, 0], yaw, pitch, dist: 30, synthetic: [
    lobe(0, 3.2), lobe(4, 2.6, BLUE, 1, 0.5), lobe(1.5, 2.4, BLUE, 4.5, -1), lobe(-3.5, 2, BLUE, 2.5, 1), lobe(-2, 2.8, BLUE, -3.5, 0.5), lobe(3, 2.2, BLUE, -3.2, -0.6), lobe(6.2, 1.6, BLUE, -2.5, 1), lobe(-6, 1.8, BLUE, -0.5, -0.5)] } })),
  { name: 'smooth-contact', o: { show: GRIDLESS, focus: [2, 0, 0], yaw: 0.6, pitch: 0.3, dist: 28, synthetic: [lobe(-2.2, 3), lobe(2.2, 3), lobe(7.4, 3, AMBER, 0.5, 0)] } },
  { name: 'smooth-enclosed', o: { show: GRIDLESS, focus: [0, 0, 0], yaw: 0.7, pitch: 0.4, dist: 34, synthetic: [...shellSystems({ faction: PURPLE }), inside(2.4)] } },
];
// A real pocket near Sol: the Meridian bubbles round Sol are a sponge of overlapping spheres, and about 21 ly out toward -y a void is wholly
// enclosed with a Lantern system's bubble inside it (render/bubblefill.js finds 75 pockets in the dense Sol view's 1,582 systems).
export const POCKET_REAL = [
  { name: 'pocket-real-a', o: { real: true, focus: [-4, -19, -10], yaw: -1.2, pitch: 0.45, dist: 24, show: { grid: false } } },
  { name: 'pocket-real-b', o: { real: true, focus: [-2, 17, -3], yaw: 0.6, pitch: 0.5, dist: 24, show: { grid: false } } },
];

const by = (n) => GEO_SHOTS.find((s) => s.name === n).o;
/** The stage 3 views (dev/galmap-stage3.js, tools/galmap-rec.mjs): the whole galaxy, its disk edge-on and tilted, a sector close, a plotted route, a bubble, the REALISTIC view. */
export const STAGE3_CASES = {
  'galaxy-whole': { real: true, focus: [26000, 0, 0], yaw: -1.2, pitch: 1.0, dist: 120000, here: [0, 0, 0] },
  'galaxy-edge': { real: true, focus: [26000, 0, 0], yaw: -0.4, pitch: 0.08, dist: 90000, here: [0, 0, 0] },
  'galaxy-tilt': { real: true, focus: [26000, 0, 0], yaw: -0.9, pitch: 0.3, dist: 75000, here: [0, 0, 0] },
  'sector-close': { real: true, focus: [2600, 1300, 0], yaw: -0.9, pitch: 0.55, dist: 900, here: [0, 0, 0] },
  route: { ...by('route-lanes'), bubbles: true },
  bubble: { real: true, focus: [-75.1, 297, 60.9], yaw: -1.9, pitch: 0.5, dist: 22, pick: [-75.1, 297, 60.9], bubbles: true },
  realistic: { ...SOL, dist: 40, realistic: true, bubbles: true },
};

