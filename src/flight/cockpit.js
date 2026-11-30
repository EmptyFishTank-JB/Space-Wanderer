// The cockpits of the shipyard's ships, in 3D round the pilot's eye (m: x
// fore, y starboard, z up, from the eye): a canopy of several panes held by
// struts, and a console under it with its screens, side walls and sills. Not a
// picture over the view but part of the ship, so it turns with it and stays
// put when you look round. Each member is a square tube between two points;
// the console's surfaces are quads. Lit by the star in the renderer; the
// screens glow on their own. Pure: no DOM.

/** A square tube from a to b, t thick: its four long faces (the ends are never seen). */
function tube(out, a, b, t, c, kind = 'frame') {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, u = d.map((v) => v / L);
  const s1 = Math.abs(u[0]) < 0.9 ? [0, -u[2], u[1]] : [-u[1], u[0], 0], l1 = Math.hypot(...s1);
  const v1 = s1.map((v) => (v / l1) * (t / 2)), v2 = [u[1] * v1[2] - u[2] * v1[1], u[2] * v1[0] - u[0] * v1[2], u[0] * v1[1] - u[1] * v1[0]];
  const P = (p, s, q) => [p[0] + s * v1[0] + q * v2[0], p[1] + s * v1[1] + q * v2[1], p[2] + s * v1[2] + q * v2[2]];
  const sq = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (let i = 0; i < 4; i++) {
    const [s, q] = sq[i], [s2, q2] = sq[(i + 1) % 4];
    const n = [s * v1[0] + q * v2[0] + s2 * v1[0] + q2 * v2[0], s * v1[1] + q * v2[1] + s2 * v1[1] + q2 * v2[1], s * v1[2] + q * v2[2] + s2 * v1[2] + q2 * v2[2]];
    const nl = Math.hypot(...n) || 1;
    out.push({ pts: [P(a, s, q), P(a, s2, q2), P(b, s2, q2), P(b, s, q)], n: n.map((v) => v / nl), c, kind });
  }
}
const quad = (out, pts, c, kind = 'panel', n = null) => out.push({ pts, c, kind, n });
/** A point at view angles (y/x, z/x) and distance x ahead. */
const at = (sy, sz, x) => [x, sy * x, sz * x];

/** A screen on the console: a glowing rectangle in a quad's plane, with lines of readout on it. */
function screen(out, corners, glow, rows = 4, seed = 1) {
  const [a, b, c, d] = corners; // a top-left, b top-right, c bottom-right, d bottom-left (as you look at it)
  quad(out, corners, [12, 18, 24], 'screen');
  const lerp = (p, q, k) => p.map((v, i) => v + (q[i] - v) * k);
  for (let r = 0; r < rows; r++) {
    const k0 = 0.18 + (r / rows) * 0.7, k1 = k0 + 0.07, len = 0.35 + (((seed * 7 + r * 13) % 10) / 10) * 0.5;
    const L0 = lerp(a, d, k0), L1 = lerp(a, d, k1), R0 = lerp(b, c, k0), R1 = lerp(b, c, k1);
    quad(out, [lerp(L0, R0, 0.1), lerp(L0, R0, 0.1 + 0.8 * len), lerp(L1, R1, 0.1 + 0.8 * len), lerp(L1, R1, 0.1)], glow, 'glow');
  }
}

/** The Kestrel's cockpit: a wraparound canopy with a center rib and a high transom, a deep console with three screens. */
function kestrel() {
  const out = [], frame = [96, 100, 110], dash = [60, 63, 72], wall = [74, 77, 86], trim = [150, 56, 50];
  const X = 1.0;
  // the console: its top edge curving up at the sides, its face falling away below
  const edge = [[-0.66, -0.1], [-0.42, -0.17], [-0.15, -0.205], [0.15, -0.205], [0.42, -0.17], [0.66, -0.1]];
  for (let i = 0; i + 1 < edge.length; i++) {
    const [y0, z0] = edge[i], [y1, z1] = edge[i + 1];
    quad(out, [at(y0, z0, X * 0.9), at(y1, z1, X * 0.9), at(y1, z1 - 0.14, X * 0.62), at(y0, z0 - 0.14, X * 0.62)], dash, 'panel'); // its top, sloping toward you
    quad(out, [at(y0, z0 - 0.14, X * 0.62), at(y1, z1 - 0.14, X * 0.62), at(y1, -0.9, X * 0.5), at(y0, -0.9, X * 0.5)], [36, 38, 44], 'panel'); // its face, down to your knees
    tube(out, at(y0, z0, X * 0.9), at(y1, z1, X * 0.9), 0.03, trim); // the sill under the glass
  }
  // screens on the console top: target and ship on the left, the scanner plate in the middle, comms and power on the right
  const sTop = (y0, y1, zT, zB, x0, x1) => [at(y0, zT, x0), at(y1, zT, x0), at(y1, zB, x1), at(y0, zB, x1)];
  screen(out, sTop(-0.56, -0.24, -0.19, -0.29, 0.84, 0.68), [255, 170, 90], 4, 2);
  screen(out, sTop(0.24, 0.56, -0.19, -0.29, 0.84, 0.68), [120, 200, 255], 4, 5);
  quad(out, sTop(-0.17, 0.17, -0.215, -0.31, 0.86, 0.7), [16, 30, 26], 'screen');
  // the canopy: side pillars up from the console's ends, a center rib down from the top, a transom across
  const pillar = (s) => [at(0.66 * s, -0.1, 0.9), at(0.4 * s, 0.6, 0.62)];
  for (const s of [-1, 1]) { const [a, b] = pillar(s); tube(out, a, b, 0.05, frame); }
  tube(out, at(0, 0.6, 0.62), at(0, 0.26, 1.15), 0.04, frame); // the center rib
  tube(out, at(-0.52, 0.24, 0.8), at(0, 0.26, 1.15), 0.035, frame); // the transom, in two halves meeting the rib
  tube(out, at(0, 0.26, 1.15), at(0.52, 0.24, 0.8), 0.035, frame);
  // the side walls and sills, seen when you look round
  for (const s of [-1, 1]) {
    quad(out, [at(0.66 * s, -0.1, 0.9), [0.2, 0.82 * s, -0.1], [0.2, 0.82 * s, -0.7], at(0.66 * s, -0.9, 0.6)], wall, 'panel');
    tube(out, [0.2, 0.8 * s, -0.08], at(0.66 * s, -0.1, 0.9), 0.06, frame);
    tube(out, [0.1, 0.78 * s, 0.55], [0.2, 0.8 * s, -0.08], 0.06, frame);
  }
  return out;
}

/** The Courser's cockpit: a broad three-pane windscreen (two mullions), a low transom, a wide flat console. */
function courser() {
  const out = [], frame = [170, 164, 146], dash = [74, 77, 86], wall = [118, 114, 104], trim = [74, 116, 170];
  const X = 1.0;
  const edge = [[-0.7, -0.05], [-0.4, -0.15], [0, -0.17], [0.4, -0.15], [0.7, -0.05]];
  for (let i = 0; i + 1 < edge.length; i++) {
    const [y0, z0] = edge[i], [y1, z1] = edge[i + 1];
    quad(out, [at(y0, z0, X * 0.95), at(y1, z1, X * 0.95), at(y1, z1 - 0.1, X * 0.66), at(y0, z0 - 0.1, X * 0.66)], dash, 'panel');
    quad(out, [at(y0, z0 - 0.1, X * 0.66), at(y1, z1 - 0.1, X * 0.66), at(y1, -0.9, X * 0.5), at(y0, -0.9, X * 0.5)], [44, 46, 52], 'panel');
    tube(out, at(y0, z0, X * 0.95), at(y1, z1, X * 0.95), 0.028, trim);
  }
  const sTop = (y0, y1, zT, zB, x0, x1) => [at(y0, zT, x0), at(y1, zT, x0), at(y1, zB, x1), at(y0, zB, x1)];
  screen(out, sTop(-0.62, -0.3, -0.14, -0.23, 0.9, 0.72), [255, 200, 120], 3, 3);
  screen(out, sTop(0.3, 0.62, -0.14, -0.23, 0.9, 0.72), [140, 230, 180], 3, 7);
  quad(out, sTop(-0.2, 0.2, -0.18, -0.26, 0.92, 0.74), [16, 30, 26], 'screen');
  // the windscreen: outer pillars, two mullions making three panes, the transom over them
  for (const s of [-1, 1]) {
    tube(out, at(0.7 * s, -0.05, 0.95), at(0.6 * s, 0.42, 0.85), 0.05, frame); // the pillars
    tube(out, at(0.24 * s, -0.16, 0.97), at(0.22 * s, 0.4, 0.9), 0.02, frame); // the mullions
  }
  tube(out, at(-0.6, 0.42, 0.85), at(0.6, 0.42, 0.85), 0.045, frame); // the transom, and the roof back from it
  quad(out, [at(-0.6, 0.42, 0.85), at(0.6, 0.42, 0.85), [0.1, 0.62, 0.62], [0.1, -0.62, 0.62]], wall, 'panel');
  for (const s of [-1, 1]) {
    quad(out, [at(0.7 * s, -0.05, 0.95), [0.15, 0.86 * s, -0.02], [0.15, 0.86 * s, -0.7], at(0.7 * s, -0.9, 0.62)], wall, 'panel');
    tube(out, [0.15, 0.84 * s, 0], at(0.7 * s, -0.05, 0.95), 0.06, frame);
    tube(out, [0.1, 0.8 * s, 0.6], [0.15, 0.84 * s, 0], 0.06, frame);
  }
  return out;
}

const cache = new Map();
/** A cockpit by its ship type's cockpit id: [{ pts (m, from the eye), c, kind ('frame' | 'panel' | 'screen' | 'glow'), n? }]. */
export function cockpitMesh(id) {
  if (!cache.has(id)) cache.set(id, id === 'kestrel' || id === 'linnet' ? kestrel() : id === 'courser' ? courser() : []); // (the Linnet's is the Kestrel's canopy: Halvard Yards builds both)
  return cache.get(id);
}
