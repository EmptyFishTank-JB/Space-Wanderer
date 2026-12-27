// The speeder and what stands along its track, in the game's model format (flat panels, meters; x ahead, y to starboard,
// z up; the origin the middle of the hull, its pads a half meter under). All of it low-poly on purpose: it has to read
// at 320x180, where the speeder is a few dozen pixels long.
//  - speederMesh(tint): a tile-like hover slab, a flat hull tapering to a point at the nose, with a small glass canopy over a
//    seat, two thrusters astern with glowing bells (tag 'thrust': the renderer draws the plumes from them), little tail fins,
//    side winglets, four pads with a glow strip under them, a stripe in the racer's own color.
//  - gateMesh(state, lit): a ring across the track (an octagon of beams with lamps on its inside), by state: 'next' bright,
//    'done' green, 'far' amber, 'start' white with the start lights (lit: 0..3 red lamps, 4 green).
//  - pylonMesh(side): a slim pole with a blinking lamp, close to the line so the ground goes by between them.
//  - chevronMesh(): a flat arrow on the ground pointing along the line.
import { box, loft } from './models.js';
import { vehicleMesh, isVehicle } from '../vehicles/model.js';
import { cockpitMesh, pilotMesh } from '../vehicles/cockpit.js';

const cache = new Map();
const SLAB = [214, 218, 228], DARK = [64, 68, 78], UNDER = [46, 50, 58];
/** The racers' colors (the player's first): each a [main, light] pair for the stripe, the fins and the winglets. */
export const TINTS = [[255, 140, 40], [60, 170, 255], [235, 70, 90], [120, 220, 110], [220, 200, 70], [180, 120, 255], [80, 230, 220], [240, 240, 240]];

const ring = (x, w, zt, zb) => [[x, -w, 0], [x, -w * 0.78, zt], [x, w * 0.78, zt], [x, w, 0], [x, w * 0.78, zb], [x, -w * 0.78, zb]];
const quad = (out, pts, n, c, tag) => out.push({ pts, n, c, kind: 'lamp', tag });

/** The speeder, in one of the TINTS (an index). */
export function speederMesh(tint = 0) {
  const key = `speeder:${tint | 0}`;
  if (cache.has(key)) return cache.get(key);
  const T = TINTS[(tint | 0) % TINTS.length], out = [];
  // the hull: a flat slab, pointed at the nose
  loft(out, [ring(3.5, 0.3, 0.02, -0.12), ring(2.3, 1.0, 0.22, -0.3), ring(0.5, 1.9, 0.3, -0.34), ring(-1.8, 2.05, 0.32, -0.34), ring(-3.1, 1.45, 0.3, -0.3)], SLAB, 'ext');
  // the stripe down the back, in the racer's color
  box(out, [-3.0, 2.4], [-0.3, 0.3], [0.31, 0.37], T, 'ext');
  box(out, [2.4, 3.1], [-0.12, 0.12], [0.2, 0.26], T, 'ext');
  // lamp strips down each flank, in the racer's color (always lit: it reads from the side and in shadow)
  for (const s of [-1, 1]) {
    const y = s * 2.07, ys = s * 0.995;
    quad(out, s > 0 ? [[-2.6, y, 0.04], [1.6, y, 0.04], [1.6, y, 0.16], [-2.6, y, 0.16]] : [[-2.6, y, 0.04], [-2.6, y, 0.16], [1.6, y, 0.16], [1.6, y, 0.04]], [0, s, 0], T, 'glow');
    void ys;
  }
  // a seat and the canopy over it
  box(out, [-1.0, -0.3], [-0.42, 0.42], [0.3, 0.78], DARK, 'ext');
  loft(out, [[[ -0.15, -0.55, 0.3], [-0.15, -0.4, 0.78], [-0.15, 0.4, 0.78], [-0.15, 0.55, 0.3]], [[1.5, -0.4, 0.28], [1.5, -0.25, 0.55], [1.5, 0.25, 0.55], [1.5, 0.4, 0.28]]], [80, 135, 170], 'glass');
  // two thrusters astern, their bells glowing
  for (const y of [-1.25, 1.25]) {
    box(out, [-4.3, -2.3], [y - 0.55, y + 0.55], [-0.28, 0.5], DARK, 'ext');
    box(out, [-4.45, -4.3], [y - 0.42, y + 0.42], [-0.18, 0.4], UNDER, 'ext');
    quad(out, [[-4.47, y - 0.34, -0.1], [-4.47, y - 0.34, 0.32], [-4.47, y + 0.34, 0.32], [-4.47, y + 0.34, -0.1]], [-1, 0, 0], [150, 200, 255], 'thrust');
    // the fin above each
    box(out, [-3.9, -2.5], [y - 0.07, y + 0.07], [0.5, 1.35], T, 'ext');
  }
  // winglets
  for (const s of [-1, 1]) box(out, [-1.6, 0.4], s > 0 ? [2.05, 2.65] : [-2.65, -2.05], [-0.08, 0.02], DARK, 'ext');
  // the pads, with a glow strip under each
  for (const x of [1.7, -2.4]) for (const s of [-1, 1]) {
    box(out, [x - 0.6, x + 0.6], [s * 1.35 - 0.25, s * 1.35 + 0.25], [-0.62, -0.34], UNDER, 'ext');
    quad(out, [[x - 0.5, s * 1.35 - 0.2, -0.635], [x + 0.5, s * 1.35 - 0.2, -0.635], [x + 0.5, s * 1.35 + 0.2, -0.635], [x - 0.5, s * 1.35 + 0.2, -0.635]], [0, 0, -1], [90, 220, 255], 'glow');
  }
  // lights: the nose, and the wing tips (red to port, green to starboard)
  quad(out, [[3.52, -0.1, 0.0], [3.52, 0.1, 0.0], [3.52, 0.1, 0.1], [3.52, -0.1, 0.1]], [1, 0, 0], [255, 250, 230], 'nav');
  quad(out, [[-0.5, -2.66, -0.06], [0.2, -2.66, -0.06], [0.2, -2.66, 0.0], [-0.5, -2.66, 0.0]], [0, -1, 0], [255, 70, 60], 'nav');
  quad(out, [[-0.5, 2.66, -0.06], [-0.5, 2.66, 0.0], [0.2, 2.66, 0.0], [0.2, 2.66, -0.06]], [0, 1, 0], [80, 255, 130], 'nav');
  cache.set(key, out);
  return out;
}

const GATE_COLORS = { next: [90, 235, 255], done: [70, 170, 110], far: [255, 185, 80], start: [255, 255, 255] };
/** A gate: a ring across the track (radius 20 m, its middle 9 m up, so its foot is under the ground and it stands as an arch). */
export function gateMesh(state = 'far', lit = 0) {
  const key = `gate:${state}:${lit | 0}`;
  if (cache.has(key)) return cache.get(key);
  const c = GATE_COLORS[state] || GATE_COLORS.far, out = [], R = 20, Z = 9, N = 12;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2, am = (a0 + a1) / 2;
    const p = (a, r) => [Math.cos(a) * r, Math.sin(a) * r + Z];
    const o0 = p(a0, R + 0.9), o1 = p(a1, R + 0.9), i0 = p(a0, R - 0.9), i1 = p(a1, R - 0.9), nrm = [Math.cos(am), Math.sin(am)];
    // (the ring is in the model's y-z plane: x is along the track)
    const Y = (q) => q[0], Zz = (q) => q[1];
    const face = (pa, pb, pc, pd, n, col, kind = 'ext') => out.push({ pts: [pa, pb, pc, pd], n, c: col, kind });
    const v = (q, x) => [x, Y(q), Zz(q)];
    // outer, inner, front and back faces of one beam
    face(v(o0, -0.9), v(o1, -0.9), v(o1, 0.9), v(o0, 0.9), [0, nrm[0], nrm[1]], [150, 156, 166]);
    face(v(i0, -0.9), v(i0, 0.9), v(i1, 0.9), v(i1, -0.9), [0, -nrm[0], -nrm[1]], [120, 126, 136]);
    // (the two faces across the track glow in the gate's state color: the ring reads as a lit ring from either way, a long way off)
    face(v(o0, 0.9), v(o1, 0.9), v(i1, 0.9), v(i0, 0.9), [1, 0, 0], c, 'lamp');
    face(v(o1, -0.9), v(o0, -0.9), v(i0, -0.9), v(i1, -0.9), [-1, 0, 0], c, 'lamp');
    // the lamp strip on the inside, lit by the gate's state (a flat emissive quad on each side)
    const l0 = p(a0 + 0.02, R - 0.95), l1 = p(a1 - 0.02, R - 0.95);
    for (const x of [-0.45, 0.45]) out.push({ pts: [v(l0, x - 0.12), v(l0, x + 0.12), v(l1, x + 0.12), v(l1, x - 0.12)], n: [0, -nrm[0], -nrm[1]], c, kind: 'lamp', tag: state === 'next' ? 'glow' : undefined });
  }
  // the start gate carries a bar of lights over it: three red, then green
  if (state === 'start') {
    box(out, [-0.5, 0.5], [-8, 8], [R + Z + 1.4, R + Z + 3.2], [60, 64, 72], 'ext');
    for (let k = 0; k < 3; k++) {
      const col = lit >= 4 ? [80, 255, 120] : k < lit ? [255, 60, 50] : [70, 30, 30], y = -5 + k * 5;
      out.push({ pts: [[-0.55, y - 1.3, R + Z + 1.6], [-0.55, y + 1.3, R + Z + 1.6], [-0.55, y + 1.3, R + Z + 3.0], [-0.55, y - 1.3, R + Z + 3.0]], n: [-1, 0, 0], c: col, kind: 'lamp' });
      out.push({ pts: [[0.55, y - 1.3, R + Z + 1.6], [0.55, y - 1.3, R + Z + 3.0], [0.55, y + 1.3, R + Z + 3.0], [0.55, y + 1.3, R + Z + 1.6]], n: [1, 0, 0], c: col, kind: 'lamp' });
    }
  }
  // two feet, so the ring stands on the ground rather than floating when the ground's lower on one side
  for (const s of [-1, 1]) box(out, [-1.0, 1.0], [s * 20 - 1.4, s * 20 + 1.4], [-6, 3], [80, 84, 92], 'ext');
  cache.set(key, out);
  return out;
}

/** A pylon: a slim pole, a lamp at its head (the sides' colors differ, so the corridor reads). */
export function pylonMesh(side = 1) {
  const key = `pylon:${side}`;
  if (cache.has(key)) return cache.get(key);
  const out = [], col = side > 0 ? [90, 225, 255] : [255, 150, 70];
  box(out, [-0.45, 0.45], [-0.45, 0.45], [-1, 4.5], [104, 108, 116], 'ext');
  box(out, [-0.28, 0.28], [-0.28, 0.28], [4.5, 8], [84, 88, 96], 'ext');
  box(out, [-0.42, 0.42], [-0.42, 0.42], [8, 8.9], col, 'lamp');
  out.forEach((q) => { if (q.kind === 'lamp') q.tag = 'beacon'; });
  cache.set(key, out);
  return out;
}

/** A chevron on the ground: two flat bars making an arrow that points ahead. */
export function chevronMesh() {
  if (cache.has('chevron')) return cache.get('chevron');
  const out = [], c = [120, 235, 255], z = 0.12;
  quad(out, [[-1.2, -3.2, z], [-0.3, -3.2, z], [1.3, 0, z], [0.4, 0, z]], [0, 0, 1], c);
  quad(out, [[0.4, 0, z], [1.3, 0, z], [-0.3, 3.2, z], [-1.2, 3.2, z]], [0, 0, 1], c);
  cache.set('chevron', out);
  return out;
}

const NAMES = new Set(['speeder', 'gate', 'pylon', 'chevron', 'built', 'cockpit', 'pilot']);
/** Whether a model is one of these. */
export const isSpeedMesh = (m) => NAMES.has(m.mesh);
/**
 * The mesh of one of these models (m: { mesh, tint, state, lit, side }). gpu: whether the graphics card draws it (a cockpit and its pilot are the full model there and the light one on the processor, in the cockpit
 * view: m.lodGpu, m.lodCpu, src/vehicles/cockpit.js).
 */
export function speedMeshOf(m, gpu = false) {
  switch (m.mesh) {
    // (the Blender-made cockpit and its seated pilot, in the racer's frame: m.screens the live textures of the four screens, m.seated the empty straps left out; the pilot m.who, 'pilot-m' or 'pilot-f')
    // (m.craft: whose cockpit and pilot; m.tint the racer's color, which the cockpit's paint and light strips take where the craft's export marks them; m.level the orb's level option)
    case 'cockpit': return cockpitMesh(gpu ? m.lodGpu ?? 2 : m.lodCpu ?? 2, { craft: m.craft, labels: m.labels !== false, seated: m.seated !== false, screens: m.screens || null, tint: m.tint ? TINTS[m.tint % TINTS.length] : null, level: m.level });
    case 'pilot': return pilotMesh(m.who, gpu ? m.lodGpu ?? 2 : m.lodCpu ?? 2, m.craft);
    // (a Blender-made craft, m.craft: its full model or its light one by m.lod, the orange of its markings in the racer's color, its skids baked stowed once m.skid is 1 and left to be posed by it in between; else the placeholder slab)
    case 'speeder': return m.craft && isVehicle(m.craft) ? vehicleMesh(m.craft, m.lod === 2 ? 2 : m.lod ? 1 : 0, m.tint ? TINTS[m.tint % TINTS.length] : null, m.skid >= 1, m.skip || null) : speederMesh(m.tint || 0);
    case 'gate': return gateMesh(m.state, m.lit);
    case 'pylon': return pylonMesh(m.side);
    case 'chevron': return chevronMesh();
    case 'built': return m.poly; // (a built track's deck chunk, hazard strip or deck gate: src/flight/builtmesh.js; the model carries its own mesh)
    default: return null;
  }
}
