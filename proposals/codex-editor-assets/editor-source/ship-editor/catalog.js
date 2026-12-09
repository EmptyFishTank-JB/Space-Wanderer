/** Dimensions and relative offsets are meters in the ship’s local X, Y, Z axes. */
import { beetleCanopy } from '../src/flight/models.js';
import { beetleWheels } from '../src/flight/beetle-suspension.js';

const accent = (name, offset, size, material) => ({ name, offset, size, material, solid: false });
const roverScale = .47;
const roverOriginZ = 1.3 * roverScale + .19 - .68;
const tireDiameter = 1.28 * roverScale;
const beetleOffset = ([x, y, z]) => [x * roverScale, y * roverScale, z * roverScale + roverOriginZ];

export const catalog = [
  {
    id: 'task-light', name: 'Task light', category: 'Lighting',
    description: 'Short diffuser and a metal body for a berth, bench or hatch.',
    kind: 'interior', size: [0.58, 0.16, 0.07], material: 'graphite', wireType: 'light',
    parts: [accent('Diffuser', [0, 0, -0.041], [0.49, 0.11, 0.014], 'light')],
  },
  {
    id: 'ceiling-light', name: 'Ceiling light rail', category: 'Lighting',
    description: 'A long shielded cabin fixture with two warm-white segments.',
    kind: 'interior', size: [1.2, 0.23, 0.1], material: 'graphite', wireType: 'light',
    parts: [
      accent('Forward diffuser', [0.28, 0, -0.055], [0.51, 0.15, 0.016], 'light'),
      accent('Aft diffuser', [-0.28, 0, -0.055], [0.51, 0.15, 0.016], 'light'),
    ],
  },
  {
    id: 'status-light', name: 'Status beacon', category: 'Lighting',
    description: 'An amber indicator for pressure, interlocks or attention.',
    kind: 'interior', size: [0.22, 0.22, 0.10], material: 'amber', wireType: 'light',
  },
  {
    id: 'exit-sign', name: 'Exit marker', category: 'Lighting',
    description: 'Place above a hatch or gangway to mark the path out of the ship.',
    kind: 'interior', size: [0.04, 0.54, 0.18], material: 'exit_marker', wireType: 'light',
  },
  {
    id: 'switch', name: 'Guarded toggle', category: 'Controls',
    description: 'A maintained on or off switch with a carrier, lever and status dot.',
    kind: 'interior', size: [0.075, 0.21, 0.27], material: 'graphite', wireType: 'switch',
    parts: [
      accent('Toggle lever', [0.056, 0, 0.02], [0.07, 0.055, 0.12], 'steel'),
      accent('State indicator', [0.047, 0, 0.087], [0.016, 0.11, 0.022], 'amber'),
    ],
  },
  {
    id: 'push-button', name: 'Momentary button', category: 'Controls',
    description: 'Amber push plate with a dark mounting bezel.',
    kind: 'interior', size: [0.09, 0.21, 0.21], material: 'graphite', wireType: 'button',
    parts: [accent('Push plate', [0.057, 0, 0], [0.026, 0.135, 0.135], 'orange')],
  },
  {
    id: 'operator-console', name: 'Operator console', category: 'Controls',
    description: 'Standing terminal with controls below two inset instrument faces.',
    kind: 'interior', size: [0.48, 0.85, 0.92], material: 'graphite', wireType: 'equipment',
    parts: [
      accent('Control desk', [0.07, 0, 0.43], [0.55, 0.87, 0.12], 'steel'),
      accent('Readout', [0.25, 0, 0.52], [0.05, 0.72, 0.12], 'cyan'),
      accent('Caution strip', [0.23, 0, 0.285], [0.034, 0.65, 0.065], 'amber'),
    ],
  },
  {
    id: 'bay-controls', name: 'Rover bay console', category: 'Controls',
    description: 'A bay station for lift, outer hatch and rover release controls.',
    kind: 'interior', size: [0.30, 0.57, 0.57], material: 'graphite', wireType: 'equipment',
    parts: [
      accent('Bay status', [0.156, 0, 0.12], [0.02, 0.43, 0.15], 'cyan'),
      accent('Release button', [0.164, -0.13, -0.096], [0.031, 0.11, 0.105], 'orange'),
      accent('Lift button', [0.164, 0.12, -0.096], [0.031, 0.11, 0.105], 'amber'),
    ],
  },
  {
    id: 'power-box', name: 'Power distribution box', category: 'Electrical',
    description: 'A breaker enclosure with an ammeter and cable entries at the bottom.',
    kind: 'interior', size: [0.31, 0.58, 0.64], material: 'steel', wireType: 'power',
    parts: [
      accent('Ammeter', [0.164, 0.1, 0.11], [0.025, 0.29, 0.21], 'amber'),
      accent('Loom outs', [0.07, 0, -0.35], [0.19, 0.44, 0.12], 'cable'),
      accent('Warning stripe', [0.169, 0, -0.20], [0.024, 0.50, 0.08], 'stencil'),
    ],
  },
  {
    id: 'relay', name: 'Relay enclosure', category: 'Electrical',
    description: 'Three terminal blocks and a diagnostic emitter.',
    kind: 'interior', size: [0.12, 0.33, 0.24], material: 'graphite', wireType: 'relay',
    parts: [
      accent('Terminal row', [0.064, 0, -0.07], [0.014, 0.26, 0.06], 'steel'),
      accent('Relay indicator', [0.07, 0, 0.045], [0.025, 0.135, 0.045], 'cyan'),
    ],
  },
  {
    id: 'signal-loom', name: 'Signal cable loom', category: 'Electrical',
    description: 'Color-coded conduit with mounting clips. Rotate to route on a wall.',
    kind: 'interior', size: [0.62, 0.085, 0.12], material: 'cable',
  },
  {
    id: 'door-actuator', name: 'Door actuator', category: 'Hardware',
    description: 'Slender drive to place along the edge of a sliding door opening.',
    kind: 'interior', size: [0.24, 0.15, 0.94], material: 'steel', wireType: 'door',
    parts: [accent('Travel slot', [0.125, 0, 0], [0.018, 0.06, 0.71], 'rubber')],
  },
  {
    id: 'pressure-hatch', name: 'Pressure hatch assembly', category: 'Hardware',
    description: 'A compact hatch face, seal and raised edge for an interior bulkhead.',
    kind: 'interior', size: [0.14, 0.89, 1.90], material: 'graphite', wireType: 'door',
    parts: [
      accent('Compression seam', [0.071, 0, 0], [0.032, 0.74, 1.68], 'steel'),
      accent('Release handle', [0.095, 0.23, 0.03], [0.075, 0.11, 0.084], 'orange'),
    ],
  },
  {
    id: 'canopy-shutter', name: 'Canopy shutter cassette', category: 'Hardware',
    description: 'A rolled slat housing with a full slatted leaf and stiffened edge.',
    kind: 'interior', size: [0.17, 1.30, 0.18], material: 'graphite', wireType: 'shutters',
    parts: [
      accent('Slat curtain', [0.03, 0, -0.30], [0.095, 1.20, 0.48], 'shutter_rib'),
      accent('Bottom bar', [0.03, 0, -0.52], [0.11, 1.27, 0.08], 'steel'),
    ],
  },
  {
    id: 'cargo-gantry', name: 'Cargo gantry', category: 'Equipment',
    description: 'Twin support legs, a track and a moving equipment mount.',
    kind: 'interior', size: [0.34, 1.95, 0.22], material: 'steel', wireType: 'servo',
    parts: [
      accent('Left support', [0, -0.85, -0.69], [0.26, 0.19, 1.29], 'graphite'),
      accent('Right support', [0, 0.85, -0.69], [0.26, 0.19, 1.29], 'graphite'),
      accent('Hoist carriage', [0, 0, -0.21], [0.46, 0.39, 0.27], 'orange'),
    ],
  },
  {
    id: 'srv-rover', name: 'SRV rover', category: 'Equipment',
    description: 'Raised Trailglass bay rover with a beetle-shaped pod, exposed suspension, and six segmented tires.',
    kind: 'interior', size: [3.35, 1.86, 0.85], material: 'teal', wireType: 'equipment',
    roverBody: { form: 'beetle', scale: roverScale, z: roverOriginZ, separateCanopy: true, separateArms: true },
    parts: [
      { ...accent('Jet canopy', beetleCanopy.hinge.map((value, axis) =>
        value * roverScale + (axis === 2 ? roverOriginZ : 0)), [.25, .25, .15], 'glass'),
        roverCanopy: { scale: roverScale } },
      { ...accent('Exterior boarding handle', beetleOffset([.14, -1.16, 1.22]), [.19, .10, .07], 'orange'),
        roverHandle: true },
      ...beetleWheels.flatMap(({ name, center, side }, index) => [
        { ...accent(`${name} rover tire`, beetleOffset([center[0], center[1] + side * .04, center[2]]),
          [tireDiameter, .62 * roverScale, tireDiameter], 'rubber'), roverTire: side, roverWheelIndex: index },
        { ...accent(`${name} suspension arm`, beetleOffset(center), [.16, .16, .16], 'steel'),
          roverArm: { index, scale: roverScale } },
      ]),
    ],
  },
  {
    id: 'srv-lift', name: 'SRV lift', category: 'Equipment',
    description: 'Low lift cradle sized for the rover, with edge guides and yellow toes.',
    kind: 'interior', size: [3.50, 2.02, 0.19], material: 'deck', wireType: 'servo',
    parts: [
      accent('Left wheel guide', [0, -.97, .13], [3.36, .08, .10], 'steel'),
      accent('Right wheel guide', [0, .97, .13], [3.36, .08, .10], 'steel'),
      accent('Approach lip', [1.75, 0, 0.04], [0.14, 1.97, 0.10], 'stencil'),
    ],
  },
  {
    id: 'ladder-well-frame', name: 'Ladder well collar', category: 'Hardware',
    description: 'A low open collar around a square deck cutout.',
    kind: 'interior', size: [1.18, 0.09, 0.095], material: 'steel',
    parts: [
      accent('Opposite lip', [0, 1.09, 0], [1.18, 0.09, 0.095], 'steel'),
      accent('Forward lip', [0.545, 0.545, 0], [0.09, 1.0, 0.095], 'stencil'),
      accent('Aft lip', [-0.545, 0.545, 0], [0.09, 1.0, 0.095], 'stencil'),
    ],
  },
  {
    id: 'ladder-rungs', name: 'Deck ladder', category: 'Hardware',
    description: 'Upright square tube rails with recessed anti-slip rungs.',
    kind: 'interior', size: [0.09, 0.055, 2.44], material: 'steel',
    parts: [
      accent('Opposite rail', [0, 0.46, 0], [0.09, 0.055, 2.44], 'steel'),
      ...[-0.98, -0.65, -0.32, 0.01, 0.34, 0.67, 1.00].map((z) =>
        accent('Ladder rung', [0, 0.23, z], [0.085, 0.445, 0.048], 'deck')),
    ],
  },
  {
    id: 'life-support', name: 'Life-support rack', category: 'Equipment',
    description: 'A removable rack with air return, liquid connections and a warning lamp.',
    kind: 'interior', size: [0.53, 0.84, 1.47], material: 'teal', wireType: 'equipment',
    parts: [
      accent('Air grille', [0.278, 0, 0.19], [0.032, 0.73, 0.45], 'vent'),
      accent('Cooling bank', [0.263, 0.23, -0.47], [0.065, 0.18, 0.30], 'copper'),
      accent('Warning lamp', [0.28, -0.21, 0.53], [0.032, 0.18, 0.085], 'amber'),
    ],
  },
  {
    id: 'workbench', name: 'Service workbench', category: 'Equipment',
    description: 'A waist-height service bench with an insulated top, vise and low drawer.',
    kind: 'interior', size: [0.63, 1.43, 0.82], material: 'graphite',
    parts: [
      accent('Recessed top', [0, 0, 0.43], [0.67, 1.47, 0.08], 'rubber'),
      accent('Bench vise', [0.17, 0.49, 0.52], [0.25, 0.29, 0.17], 'steel'),
      accent('Drawer pull', [0.33, -0.24, 0.21], [0.062, 0.42, 0.042], 'orange'),
    ],
  },
  {
    id: 'service-panel', name: 'Service access panel', category: 'Structure',
    description: 'A thin hull or cabin cover with riveted pressure-metal edging.',
    kind: 'interior', size: [0.075, 1.16, 0.65], material: 'steel',
  },
  {
    id: 'hull-plate', name: 'Hull armor plate', category: 'Structure',
    description: 'A stackable enamel panel for a replacement plate or exterior stripe.',
    kind: 'exterior', size: [1.65, 0.80, 0.10], material: 'enamel',
  },
  {
    id: 'gimbaled-thruster', name: 'Gimbaled thruster', category: 'Propulsion',
    description: 'Fixed shielded mount with a steerable four-petal nozzle pointed aft.',
    kind: 'exterior', size: [0.56, 0.69, 0.66], material: 'graphite', wireType: 'servo',
    pivot: [-0.30, 0, 0], axis: [0, 1, 0], travelDegrees: 18,
    parts: [
      accent('Fixed port support', [-0.08, 0.35, 0], [0.48, 0.12, 0.42], 'steel'),
      accent('Fixed starboard support', [-0.08, -0.35, 0], [0.48, 0.12, 0.42], 'steel'),
      { ...accent('Swivel core', [-0.42, 0, 0], [0.28, 0.48, 0.41], 'steel'), moving: true },
      { ...accent('Nozzle petals', [-0.64, 0, 0.24], [0.33, 0.53, 0.12], 'graphite'), moving: true },
      { ...accent('Lower nozzle petals', [-0.64, 0, -0.24], [0.33, 0.53, 0.12], 'graphite'), moving: true },
      { ...accent('Port nozzle petals', [-0.64, 0.265, 0], [0.33, 0.12, 0.40], 'graphite'), moving: true },
      { ...accent('Starboard nozzle petals', [-0.64, -0.265, 0], [0.33, 0.12, 0.40], 'graphite'), moving: true },
      { ...accent('Recessed throat', [-0.66, 0, 0], [0.027, 0.34, 0.29], 'rubber'), moving: true },
    ],
  },
  {
    id: 'radiator', name: 'Radiator grille', category: 'Structure',
    description: 'Graphite-framed thermal grille with a ribbed vent surface.',
    kind: 'exterior', size: [1.48, 0.66, 0.11], material: 'vent', wireType: 'equipment',
  },
  {
    id: 'external-service-hatch', name: 'External service hatch panel', category: 'Structure',
    description: 'A shallow outer hull cover with handhold for maintenance access.',
    kind: 'exterior', size: [0.12, 0.84, 0.90], material: 'steel', wireType: 'door',
    parts: [accent('Painted handhold', [0.078, 0, -0.29], [0.042, 0.46, 0.085], 'orange')],
  },
  {
    id: 'external-airlock-hatch', name: 'External airlock hatch panel', category: 'Structure',
    description: 'A full outer pressure door face with a perimeter seal and latch.',
    kind: 'exterior', size: [0.26, 1.26, 1.94], material: 'graphite', wireType: 'door',
    parts: [
      accent('Outer panel', [0.14, 0, 0], [0.065, 1.05, 1.75], 'enamel'),
      accent('Release wheel', [0.193, 0.27, 0.06], [0.091, 0.21, 0.21], 'orange'),
    ],
  },
  {
    id: 'external-cargo-hatch', name: 'External cargo hatch panel', category: 'Structure',
    description: 'Wide outer bulkhead closure for a cargo or rover bay.',
    kind: 'exterior', size: [0.32, 2.9, 2.5], material: 'teal', wireType: 'door',
    parts: [
      accent('Seam', [0.17, 0, 0], [0.044, 0.10, 2.34], 'rubber'),
      accent('Lower warning stripe', [0.18, 0, -1.08], [0.05, 2.77, 0.17], 'stencil'),
    ],
  },
];

/**
 * Structural openings cut a wall. The first size component is frame depth.
 * Door and window dimensions are frame depth, clear width and clear height.
 * A ladder uses its clear X and Y dimensions between consecutive room floors.
 */
const door = (id, name, description, size, seal = false) => ({
  id, name, category: 'Doors & hatches', description, kind: 'portals', size,
  material: seal ? 'graphite' : 'steel', wireType: 'door',
  attributes: { height: size[2], pressure: seal },
});
const view = (id, name, description, size, bottom, shutter = false) => ({
  id, name, category: 'Windows', description, kind: 'windows', size,
  material: 'glass', attributes: { bottom, top: bottom + size[2], shutter },
});

export const openingPresets = [
  door('door-narrow', 'Narrow cabin door', 'A shallow sliding door for small private rooms.', [0.16, 0.72, 1.90]),
  door('door-standard', 'Standard passage door', 'One-person traffic through a pressure wall.', [0.20, 1.02, 2.08]),
  door('door-wide', 'Wide passage door', 'Space for two people or a hand truck.', [0.23, 1.68, 2.20]),
  door('door-cargo', 'Cargo bulkhead door', 'A full cargo opening for a bay or workshop.', [0.30, 2.68, 2.45]),
  door('hatch-service', 'Service hatch', 'A short maintenance opening with a compression seal.', [0.20, 0.66, 1.15], true),
  door('hatch-airlock', 'Airlock hatch', 'A person-sized sealed opening for a docking collar or pressure chamber.', [0.28, 1.18, 1.95], true),
  door('hatch-cargo', 'Cargo access hatch', 'A reinforced sealed opening sized for a rover or pallet.', [0.34, 2.78, 2.40], true),
  view('window-porthole', 'Porthole', 'Small observation pane near a berth or ladder.', [0.14, 0.51, 0.51], 1.24),
  view('window-standard', 'Cabin window', 'One rectangular pressure pane for a passage or cabin.', [0.17, 0.96, 0.69], 1.16),
  view('window-wide', 'Wide observation window', 'Wide outward view at standing eye level.', [0.21, 1.64, 0.81], 1.09, true),
  view('window-canopy', 'Canopy pane', 'Broad glazed opening with provision for a shutter.', [0.24, 2.55, 1.42], 0.53, true),
  {
    id: 'ladder-well', name: 'Ladder well', category: 'Deck openings',
    description: 'A clear opening for a ladder between overlapping rooms on adjacent decks.',
    kind: 'ladders', size: [1.02, 1.02], material: 'steel', attributes: {},
  },
];
