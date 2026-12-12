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
];
