// The models of a water course (src/flight/watertrack.js), as polygons in a model's own frame (m: x along the way it faces, y to its right, z up from the water it floats
// on): the floating ring gate and the arch gate on two pontoons (their lamps by the gate's state, as builtmesh.js's gates: next cyan and glowing, done green, far amber, the start's
// white with its lights), the buoys (a red can, a green cone, a white spar), the floating light post, the pontoon raft the grid stands on, and a rogue swell's crest. All of it
// floats: racesession.js puts each at the sea's height under it. Pure: no DOM.
import { box, loft, face } from './models.js';
import { rogueHeight } from './watersurface.js';

const COL = { next: [90, 235, 255], done: [70, 170, 110], far: [255, 185, 80], start: [255, 255, 255] };
const NUMBER = [250, 250, 244]; // (the slots' numbers: painted white, a shade off the outlines' WHITE so they can be told apart in tests)
const HULL = [198, 202, 204], DARK = [58, 64, 72], ORANGE = [230, 120, 40], RED = [220, 52, 46], GREEN = [48, 180, 96], YELLOW = [232, 196, 60], WHITE = [236, 238, 232], FOAM = [226, 238, 244];
const cache = new Map();
const keep = (key, f) => { let m = cache.get(key); if (!m) { m = f(); cache.set(key, m); } return m; };
const lamp = (out, pts, n, c, tag) => out.push({ pts, n, c, kind: 'lamp', ...(tag ? { tag } : {}) });
/** A column: n sides, radius r0 at z0 to r1 at z1 (a cone when r1 is small), at (x, y), its faces out. */
function post(out, x, y, r0, r1, z0, z1, c, n = 8) {
  const ring = (r, z) => Array.from({ length: n }, (_, k) => { const a = (k / n) * Math.PI * 2; return [x + r * Math.cos(a), y + r * Math.sin(a), z]; });
  loft(out, [ring(r0, z0), ring(r1, z1)], c, 'ext', { caps: true });
}
/** A float: a low box at the waterline, with a hazard band. */
function float(out, x0, x1, y0, y1, z0 = -1.2, z1 = 1.1, c = HULL) { box(out, [x0, x1], [y0, y1], [z0, z1], c, 'ext'); box(out, [x0 - 0.05, x1 + 0.05], [y0 - 0.05, y1 + 0.05], [z1 - 0.5, z1 - 0.1], ORANGE, 'ext'); }

/** An oriented box: center c, unit axes u, v, w and half sizes (hu, hv, hw), six faces out (a collar on the ring, a strut). */
function obox(out, c, u, v, w, hu, hv, hw, col, kind = 'ext', tag) {
  const P = (a, b, d) => [c[0] + u[0] * a * hu + v[0] * b * hv + w[0] * d * hw, c[1] + u[1] * a * hu + v[1] * b * hv + w[1] * d * hw, c[2] + u[2] * a * hu + v[2] * b * hv + w[2] * d * hw];
  for (const q of [[P(-1, -1, -1), P(-1, 1, -1), P(-1, 1, 1), P(-1, -1, 1)], [P(1, -1, -1), P(1, -1, 1), P(1, 1, 1), P(1, 1, -1)], [P(-1, -1, -1), P(-1, -1, 1), P(1, -1, 1), P(1, -1, -1)],
    [P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1)], [P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1)], [P(-1, -1, 1), P(-1, 1, 1), P(1, 1, 1), P(1, -1, 1)]]) out.push({ pts: q, n: face(q, c, false), c: col, kind, ...(tag ? { tag } : {}) });
}
/** A thin square strut from a to b (four long faces, no ends: the lattices' members), half thickness r. */
function strut(out, a, b, r, col) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, u = [d[0] / L, d[1] / L, d[2] / L];
  const t = Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], v0 = [u[1] * t[2] - u[2] * t[1], u[2] * t[0] - u[0] * t[2], u[0] * t[1] - u[1] * t[0]], vl = Math.hypot(...v0), v = v0.map((q) => (q / vl) * r), w0 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], wl = Math.hypot(...w0), w = w0.map((q) => (q / wl) * r);
  const C = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], A = (s, p, q) => [a[0] + s * v[0] + p * w[0], a[1] + s * v[1] + p * w[1], a[2] + s * v[2] + p * w[2]].map((x, k) => x + q * d[k]);
  for (const [s0, p0, s1, p1] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) { const q = [A(s0, p0, 0), A(s1, p1, 0), A(s1, p1, 1), A(s0, p0, 1)]; out.push({ pts: q, n: face(q, C, false), c: col, kind: 'ext' }); }
}
/** A lamp visible from every side: a small box of four lamp faces and a top (tag: 'glow' pulses softly, 'beacon' flashes). */
function lampBox(out, x, y, z, s, h, col, tag) {
  for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) lamp(out, [[x + nx * s - ny * s, y + ny * s + nx * s, z], [x + nx * s + ny * s, y + ny * s - nx * s, z], [x + nx * s + ny * s, y + ny * s - nx * s, z + h], [x + nx * s - ny * s, y + ny * s + nx * s, z + h]], [nx, ny, 0], col, tag);
  lamp(out, [[x - s, y - s, z + h], [x + s, y - s, z + h], [x + s, y + s, z + h], [x - s, y + s, z + h]], [0, 0, 1], col, tag);
}
/** A seven-segment digit lying flat on a deck (x forward, y right; height h along x, width 0.6h along y), at (cx, cy, z). */
const SEG = { 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg' };
function digit(out, n, cx, cy, z, h, col) {
  const w = h * 0.6, t = h * 0.12, set = SEG[n] || '', bar = (x0, x1, y0, y1) => out.push({ pts: [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], n: [0, 0, 1], c: col, kind: 'ext' });
  const X = (f) => cx - h / 2 + f * h, Y = (f) => cy - w / 2 + f * w;
  const seg = { a: [X(0.88), X(1), Y(0.1), Y(0.9)], d: [X(0), X(0.12), Y(0.1), Y(0.9)], g: [X(0.44), X(0.56), Y(0.1), Y(0.9)], b: [X(0.5), X(1), Y(0.82), Y(1)], c: [X(0), X(0.5), Y(0.82), Y(1)], f: [X(0.5), X(1), Y(0), Y(0.18)], e: [X(0), X(0.5), Y(0), Y(0.18)] };
  void t;
  for (const k of set) bar(...seg[k]);
}
const TINT = { '-1': [255, 70, 56], 1: [120, 255, 150], 0: [90, 235, 255] }; // (a lamp's color by the side of the line a mark is on: port red, starboard green, neutral cyan)

/**
 * The ring gate (after the kit sheet's ring with ladders): a ring 15 m in radius standing in the water (its lower part under it), a banded rim with collar blocks round it, an
 * orange ladder up each side, held between two floats, lit by its state. lod 1 (far): half the segments, no collars or ladders.
 */
export function ringGateMesh(state = 'far', lit = 0, lod = 0) {
  return keep(`ring:${state}:${lit | 0}:${lod}`, () => {
    const out = [], col = COL[state] || COL.far, R = 15, Z = 9, N = lod ? 12 : 24, glow = state === 'next' ? 'glow' : undefined;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2, am = (a0 + a1) / 2, nr = [Math.cos(am), Math.sin(am)];
      const pt = (a, r) => [Math.cos(a) * r, Math.sin(a) * r + Z], c = (v, x) => [x, v[0], Math.max(v[1], -2)];
      const o0 = pt(a0, R + 1.0), o1 = pt(a1, R + 1.0), i0 = pt(a0, R - 1.0), i1 = pt(a1, R - 1.0);
      if (o0[1] < -2 && o1[1] < -2) continue;
      out.push({ pts: [c(o0, -0.9), c(o1, -0.9), c(o1, 0.9), c(o0, 0.9)], n: [0, nr[0], nr[1]], c: i % 2 ? HULL : [214, 108, 44], kind: 'ext' });
      out.push({ pts: [c(i0, -0.9), c(i0, 0.9), c(i1, 0.9), c(i1, -0.9)], n: [0, -nr[0], -nr[1]], c: [150, 154, 158], kind: 'ext' });
      lamp(out, [c(o0, 0.92), c(o1, 0.92), c(i1, 0.92), c(i0, 0.92)], [1, 0, 0], col, glow);
      if (!lod) lamp(out, [c(o1, -0.92), c(o0, -0.92), c(i0, -0.92), c(i1, -0.92)], [-1, 0, 0], col, glow);
    }
    if (!lod) {
      // eight collar blocks round the rim (the sheet's clamps), the two on the water's line left out
      for (let k = 0; k < 8; k++) {
        const a = ((k + 0.5) / 8) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), zc = sa * R + Z;
        if (zc < 0.5) continue;
        obox(out, [0, ca * R, zc], [1, 0, 0], [0, -sa, ca], [0, ca, sa], 1.25, 2.0, 1.55, k % 2 ? [170, 176, 180] : HULL);
        obox(out, [1.28, ca * R, zc], [1, 0, 0], [0, -sa, ca], [0, ca, sa], 0.06, 0.9, 0.5, [60, 220, 240], 'lamp', 'glow');
      }
      // an orange ladder up each side of the ring: two rails and rungs, on its outer face
      for (const s of [-1, 1]) {
        const y = s * (R + 2.2);
        box(out, [-0.35, -0.2], [y - 0.1, y + 0.1], [-1, Z + 7], ORANGE, 'ext'); box(out, [0.2, 0.35], [y - 0.1, y + 0.1], [-1, Z + 7], ORANGE, 'ext');
        for (let z = 0.5; z < Z + 6.5; z += 1.6) out.push({ pts: [[-0.3, y - 0.1, z], [0.3, y - 0.1, z], [0.3, y + 0.1, z], [-0.3, y + 0.1, z]], n: [0, 0, 1], c: ORANGE, kind: 'ext' });
      }
    }
    float(out, -2.6, 2.6, -19.5, -11.5); float(out, -2.6, 2.6, 11.5, 19.5);
    box(out, [-0.9, 0.9], [-12, -9], [-1, 4], DARK, 'ext'); box(out, [-0.9, 0.9], [9, 12], [-1, 4], DARK, 'ext');
    if (state === 'start') for (let k = 0; k < 4; k++) lamp(out, [[1.0, -4.5 + k * 3, Z + R + 1], [1.0, -2.7 + k * 3, Z + R + 1], [1.0, -2.7 + k * 3, Z + R + 2.8], [1.0, -4.5 + k * 3, Z + R + 2.8]], [1, 0, 0], k < lit ? (lit >= 4 ? [90, 255, 120] : [255, 70, 50]) : [60, 30, 30]);
    return out;
  });
}

/** A lamp row of a traffic light bar on a gate's header: four lamps, lit red one by one and all green on go. */
function startLamps(out, y0, z0, x, lit) {
  for (let k = 0; k < 4; k++) lamp(out, [[x, y0 + k * 3.2, z0], [x, y0 + 2.4 + k * 3.2, z0], [x, y0 + 2.4 + k * 3.2, z0 + 2.1], [x, y0 + k * 3.2, z0 + 2.1]], [1, 0, 0], k < lit ? (lit >= 4 ? [90, 255, 120] : [255, 70, 50]) : [60, 30, 30]);
}
/** A chequered banner on a header's face (x = the face), y from -w to w, z0..z1: cells of the checkered flag. */
function chequer(out, x, w, z0, z1, nx, nz, sgn) {
  const cy = (2 * w) / nx, cz = (z1 - z0) / nz;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const y = -w + i * cy, z = z0 + j * cz, q = [[x, y, z], [x, y + cy, z], [x, y + cy, z + cz], [x, y, z + cz]]; out.push({ pts: sgn > 0 ? q : q.slice().reverse(), n: [sgn, 0, 0], c: (i + j) % 2 ? [236, 238, 232] : [28, 30, 34], kind: 'ext' }); }
}
/**
 * The arch gate (after the kit sheet's arch with a display): two lattice pylons on hazard-striped plinths over floats, 32 m apart, a truss header with a display and, by role, a chequered
 * banner and the start lights ('start' and 'finish' roles) or a signal box ('check'). Lit by its state. lod 1 (far): solid posts and a plain header.
 */
export function archGateMesh(state = 'far', lit = 0, lod = 0, role = 'check') {
  return keep(`arch:${state}:${lit | 0}:${lod}:${role}`, () => {
    const out = [], col = COL[state] || COL.far, glow = state === 'next' ? 'glow' : undefined, banner = role === 'start' || role === 'finish';
    for (const s of [-1, 1]) {
      const y = s * 16;
      float(out, -3.5, 3.5, y - 3, y + 3);
      box(out, [-1.5, 1.5], [y - 1.5, y + 1.5], [1.0, 2.4], DARK, 'ext'); box(out, [-1.55, 1.55], [y - 1.55, y + 1.55], [1.4, 1.9], ORANGE, 'ext');
      if (lod) {
        box(out, [-0.9, 0.9], [y - 1.1, y + 1.1], [2.4, 14], HULL, 'ext');
      } else {
        // the lattice: four uprights, a zigzag brace on the front and back faces
        for (const [a, b] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]) strut(out, [a, y + b, 2.4], [a, y + b, 14], 0.16, HULL);
        for (let k = 0, z = 2.4; z < 13; z += 3.2, k++) for (const x of [-0.8, 0.8]) strut(out, [x, y + (k % 2 ? 0.8 : -0.8), z], [x, y + (k % 2 ? -0.8 : 0.8), z + 3.2], 0.07, [110, 116, 124]);
      }
      lamp(out, [[1.0, y - 0.5, 3.6], [1.0, y + 0.5, 3.6], [1.0, y + 0.5, 12.5], [1.0, y - 0.5, 12.5]], [1, 0, 0], col, glow);
      lamp(out, [[-1.0, y + 0.5, 3.6], [-1.0, y - 0.5, 3.6], [-1.0, y - 0.5, 12.5], [-1.0, y + 0.5, 12.5]], [-1, 0, 0], col, glow);
      lamp(out, [[-0.3, y - 0.3, 14.1], [0.3, y - 0.3, 14.1], [0.3, y + 0.3, 14.1], [-0.3, y + 0.3, 14.1]], [0, 0, 1], RED, 'beacon');
      if (!lod) box(out, [-1.2, 1.2], [y - 1.3, y + 1.3], [13.6, 14.2], HULL, 'ext'); // (the capital)
    }
    // the header: a truss (two chords and diagonals) or a plain beam far off
    if (lod) box(out, [-1.1, 1.1], [-17.4, 17.4], [12, 15.4], [150, 156, 162], 'ext');
    else {
      box(out, [-0.9, 0.9], [-17.2, 17.2], [12, 12.5], [150, 156, 162], 'ext'); box(out, [-0.9, 0.9], [-17.2, 17.2], [14.9, 15.4], [150, 156, 162], 'ext');
      for (let k = 0, y = -16; y < 15.9; y += 3.2, k++) strut(out, [0, y, k % 2 ? 15 : 12.4], [0, y + 3.2, k % 2 ? 12.4 : 15], 0.1, [110, 116, 124]);
    }
    lamp(out, [[1.12, -15.5, 12.4], [1.12, 15.5, 12.4], [1.12, 15.5, 12.9], [1.12, -15.5, 12.9]], [1, 0, 0], col, glow);
    lamp(out, [[-1.12, 15.5, 12.4], [-1.12, -15.5, 12.4], [-1.12, -15.5, 12.9], [-1.12, 15.5, 12.9]], [-1, 0, 0], col, glow);
    if (!lod) {
      // the display, in the middle of the header, facing both ways (dark glass, a lamp bar in the state's color), a cable run
      box(out, [-0.5, 0.5], [-5, 5], [13.2, 14.8], [24, 28, 34], 'ext');
      lamp(out, [[0.52, -4.4, 13.5], [0.52, 4.4, 13.5], [0.52, 4.4, 13.9], [0.52, -4.4, 13.9]], [1, 0, 0], col, glow); lamp(out, [[-0.52, 4.4, 13.5], [-0.52, -4.4, 13.5], [-0.52, -4.4, 13.9], [-0.52, 4.4, 13.9]], [-1, 0, 0], col, glow);
      if (!banner) { box(out, [-0.7, 0.7], [-2.2, 2.2], [10.3, 12], DARK, 'ext'); for (let k = 0; k < 3; k++) lamp(out, [[0.72, -1.6 + k * 1.2, 10.6], [0.72, -0.8 + k * 1.2, 10.6], [0.72, -0.8 + k * 1.2, 11.4], [0.72, -1.6 + k * 1.2, 11.4]], [1, 0, 0], k === 0 ? [255, 70, 50] : k === 1 ? [255, 190, 80] : col); }
    }
    if (banner) {
      if (!lod) { chequer(out, 1.15, 15.4, 10.3, 12.3, 16, 2, 1); chequer(out, -1.15, 15.4, 10.3, 12.3, 16, 2, -1); }
      else { out.push({ pts: [[1.15, -15.4, 10.3], [1.15, 15.4, 10.3], [1.15, 15.4, 12.3], [1.15, -15.4, 12.3]], n: [1, 0, 0], c: WHITE, kind: 'ext' }); }
    }
    if (state === 'start' || role === 'start' && state !== 'done') startLamps(out, -6.4, 15.6, 1.15, state === 'start' ? lit : 0);
    return out;
  });
}

/**
 * A mark of a style, on a float. Lane and course marks: 'can' (a red drum, a red light: to port), 'cone' (a green cone and light: to starboard), 'spar' (a tall white pole, a strobe:
 * the outside of a bend), 'lane' (a small orange float in a cage with a light, between the cans), 'tower' (a lattice mast on a wide float, beacon and antenna: every few marks),
 * 'turn' (a big banded drum and a tall chevron board: the turn marker at a tight bend), 'check' (a tower with a gate panel: ahead of a gate, lit when it is the next), 'finish'
 * (a tall chequered pole at the finish). side -1 port / +1 starboard / 0 neutral tints the lamps; lit: the night's glowing lamps (or, for 'check', the next gate's); lod 1: a few polygons far off.
 */
export function buoyMesh(style = 'can', lod = 0, lit = false, side = 0) {
  return keep(`buoy:${style}:${lod}:${lit ? 1 : 0}:${side}`, () => {
    const out = [], tint = TINT[side] || TINT[0], tag = lit ? 'glow' : 'beacon', n = lod ? 6 : 10;
    // the lit lamps: a lamp box all round on top of the mark
    const light = (z, s = 0.45, h = 0.7) => (lit ? lampBox(out, 0, 0, z, s, h, tint, 'glow') : lamp(out, [[-s, -s, z + h], [s, -s, z + h], [s, s, z + h], [-s, s, z + h]], [0, 0, 1], tint, 'beacon'));
    if (style === 'can') {
      post(out, 0, 0, 1.25, 1.25, -1.2, 1.6, RED, n); if (!lod) post(out, 0, 0, 1.27, 1.27, 0.2, 0.7, WHITE, n);
      box(out, [-0.12, 0.12], [-0.12, 0.12], [1.6, 4.0], DARK, 'ext');
      lamp(out, [[-1.1, -1.1, 4.0], [1.1, -1.1, 4.0], [1.1, 1.1, 4.0], [-1.1, 1.1, 4.0]], [0, 0, 1], [255, 70, 56], tag);
      if (!lod) for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) lamp(out, [[nx * 0.2 - ny * 0.45, ny * 0.2 + nx * 0.45, 3.5], [nx * 0.2 + ny * 0.45, ny * 0.2 - nx * 0.45, 3.5], [nx * 0.2 + ny * 0.45, ny * 0.2 - nx * 0.45, 4.1], [nx * 0.2 - ny * 0.45, ny * 0.2 + nx * 0.45, 4.1]], [nx, ny, 0], lit ? [255, 120, 100] : [255, 70, 56], lit ? 'glow' : undefined);
      if (lit) lampBox(out, 0, 0, 4.05, 0.6, 0.5, [255, 90, 70], 'glow');
    } else if (style === 'cone') {
      post(out, 0, 0, 1.3, 0.2, -1.2, 3.0, GREEN, lod ? 6 : 8); if (!lod) post(out, 0, 0, 1.3, 1.3, -1.2, 0.1, DARK, 8);
      lamp(out, [[-1.0, -1.0, 3.1], [1.0, -1.0, 3.1], [1.0, 1.0, 3.1], [-1.0, 1.0, 3.1]], [0, 0, 1], [120, 255, 150], tag);
      if (lit) lampBox(out, 0, 0, 3.1, 0.55, 0.55, [140, 255, 170], 'glow');
    } else if (style === 'spar') {
      post(out, 0, 0, 0.9, 0.9, -1.2, 0.8, WHITE, lod ? 6 : 8); box(out, [-0.14, 0.14], [-0.14, 0.14], [0.8, 8.0], WHITE, 'ext');
      if (!lod) { box(out, [-0.7, 0.7], [-0.1, 0.1], [7.6, 8.1], YELLOW, 'ext'); box(out, [-0.1, 0.1], [-0.7, 0.7], [7.6, 8.1], YELLOW, 'ext'); }
      lamp(out, [[-1.0, -1.0, 8.2], [1.0, -1.0, 8.2], [1.0, 1.0, 8.2], [-1.0, 1.0, 8.2]], [0, 0, 1], [240, 248, 255], tag);
      if (lit) lampBox(out, 0, 0, 8.0, 0.5, 0.7, [240, 248, 255], 'glow');
    } else if (style === 'lane') {
      post(out, 0, 0, 0.95, 0.85, -0.8, 0.5, ORANGE, 6); post(out, 0, 0, 0.97, 0.97, 0, 0.22, DARK, 6);
      if (!lod) for (const [a, b] of [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) strut(out, [a, b, 0.5], [a * 0.15, b * 0.15, 2.3], 0.04, [120, 126, 134]);
      light(lod ? 0.6 : 2.3, 0.35, 0.5);
    } else if (style === 'tower' || style === 'check') {
      post(out, 0, 0, 2.2, 1.8, -1.4, 1.1, [150, 154, 158], lod ? 6 : 8); if (!lod) post(out, 0, 0, 2.22, 1.82, 0.1, 0.7, ORANGE, 8);
      if (lod) box(out, [-0.3, 0.3], [-0.3, 0.3], [1.1, 7.2], DARK, 'ext');
      else {
        const base = [[0.9, 0.9], [-0.9, 0.9], [-0.9, -0.9], [0.9, -0.9]], top = base.map(([a, b]) => [a * 0.5, b * 0.5]);
        for (let k = 0; k < 4; k++) strut(out, [base[k][0], base[k][1], 1.1], [top[k][0], top[k][1], 7], 0.07, DARK);
        for (const z of [3, 5]) { const f = 0.9 - ((z - 1.1) / 5.9) * 0.4; for (let k = 0; k < 4; k++) strut(out, [base[k][0] / 0.9 * f, base[k][1] / 0.9 * f, z], [base[(k + 1) % 4][0] / 0.9 * f, base[(k + 1) % 4][1] / 0.9 * f, z], 0.05, DARK); }
        strut(out, [0, 0, 8.6], [0, 0, 11], 0.05, [150, 154, 158]);
      }
      box(out, [-0.65, 0.65], [-0.65, 0.65], [7, 7.25], DARK, 'ext'); box(out, [-0.5, 0.5], [-0.5, 0.5], [7.25, 8.0], ORANGE, 'ext');
      if (style === 'check') { lampBox(out, 0, 0, 7.3, 0.55, 0.6, lit ? COL.next : [70, 110, 120], lit ? 'glow' : undefined); lamp(out, [[-0.5, -0.5, 8.01], [0.5, -0.5, 8.01], [0.5, 0.5, 8.01], [-0.5, 0.5, 8.01]], [0, 0, 1], lit ? COL.next : [70, 110, 120], lit ? 'beacon' : undefined); }
      else { lampBox(out, 0, 0, 7.3, 0.55, 0.6, tint, lit ? 'glow' : undefined); lamp(out, [[-0.5, -0.5, 8.01], [0.5, -0.5, 8.01], [0.5, 0.5, 8.01], [-0.5, 0.5, 8.01]], [0, 0, 1], tint, 'beacon'); }
    } else if (style === 'turn') {
      post(out, 0, 0, 1.9, 1.9, -1.4, 1.8, ORANGE, n); if (!lod) post(out, 0, 0, 1.92, 1.92, 0.3, 1.0, WHITE, n);
      box(out, [-0.22, 0.22], [-0.22, 0.22], [1.8, 8.4], [150, 154, 158], 'ext');
      // the chevron board, across the line: a white board with a lamp chevron in the side's color, facing along the line both ways
      box(out, [-0.12, 0.12], [-1.9, 1.9], [5.4, 8.2], WHITE, 'ext');
      for (const sg of [1, -1]) lamp(out, [[sg * 0.14, -1.5, 5.8], [sg * 0.14, 1.5, 5.8], [sg * 0.14, 1.5, 7.8], [sg * 0.14, -1.5, 7.8]].map((p, i) => (sg > 0 ? p : [p[0], p[1], p[2]])), [sg, 0, 0], lit ? tint : tint.map((v) => Math.round(v * 0.75)), lit ? 'glow' : undefined);
      lamp(out, [[-0.5, -0.5, 8.45], [0.5, -0.5, 8.45], [0.5, 0.5, 8.45], [-0.5, 0.5, 8.45]], [0, 0, 1], tint, 'beacon');
    } else if (style === 'finish') {
      post(out, 0, 0, 2.0, 1.7, -1.4, 1.0, [150, 154, 158], lod ? 6 : 8);
      for (let k = 0; k < (lod ? 2 : 5); k++) box(out, [-0.35, 0.35], [-0.35, 0.35], [1 + k * (lod ? 5 : 2), 1 + (k + 1) * (lod ? 5 : 2)], k % 2 ? [236, 238, 232] : [28, 30, 34], 'ext');
      lampBox(out, 0, 0, 11, 0.5, 0.7, [255, 255, 255], lit ? 'glow' : 'beacon');
    }
    return out;
  });
}

/** A floating light post for the night: a float, a mast, a lamp head with two flood lamps that light the water round it. */
export function postMesh(lod = 0) {
  return keep(`post:${lod}`, () => {
    const out = [];
    float(out, -1.6, 1.6, -1.6, 1.6, -1.0, 0.9);
    box(out, [-0.18, 0.18], [-0.18, 0.18], [0.9, 7.4], [120, 126, 134], 'ext'); box(out, [-0.7, 0.7], [-0.7, 0.7], [7.4, 8.1], DARK, 'ext');
    for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) lamp(out, [[nx * 0.72 - ny * 1.3, ny * 0.72 + nx * 1.3, 7.2], [nx * 0.72 + ny * 1.3, ny * 0.72 - nx * 1.3, 7.2], [nx * 0.72 + ny * 1.3, ny * 0.72 - nx * 1.3, 8.4], [nx * 0.72 - ny * 1.3, ny * 0.72 + nx * 1.3, 8.4]], [nx, ny, 0], [255, 236, 190], 'glow');
    lamp(out, [[-1.5, -1.5, 8.12], [1.5, -1.5, 8.12], [1.5, 1.5, 8.12], [-1.5, 1.5, 8.12]], [0, 0, 1], [255, 236, 190], 'glow');
    if (!lod) { box(out, [-0.5, 0.5], [-0.5, 0.5], [2, 2.6], ORANGE, 'ext'); lamp(out, [[-0.3, -0.3, 8.6], [0.3, -0.3, 8.6], [0.3, 0.3, 8.6], [-0.3, 0.3, 8.6]], [0, 0, 1], [255, 80, 60], 'beacon'); strut(out, [0, 0, 8.1], [0, 0, 8.6], 0.06, DARK); }
    return out;
  });
}

/**
 * The pontoon raft the start grid stands on (86 x 34 m, after the deck kit's grid): a deck a meter over the water with orange edges and guard rails, eight numbered slots (two across, rows
 * 17 m apart), four light pylons at its corners and, on the two front ones, the start lights (lit 0..4: red one by one, 4 all green). lod 1 (far): no rails, numbers or posts.
 */
export function gridMesh(len = 86, wid = 34, lod = 0, lit = 0) {
  return keep(`grid:${len}:${lod}:${lod ? 0 : lit | 0}`, () => {
    const out = [], hl = len / 2, hw = wid / 2;
    box(out, [-hl, hl], [-hw, hw], [-1.2, 0.7], [84, 90, 98], 'ext'); box(out, [-hl - 0.4, hl + 0.4], [-hw - 0.4, hw + 0.4], [0.2, 0.75], ORANGE, 'ext');
    out.push({ pts: [[-hl + 1, -hw + 1, 0.8], [hl - 1, -hw + 1, 0.8], [hl - 1, hw - 1, 0.8], [-hl + 1, hw - 1, 0.8]], n: [0, 0, 1], c: [66, 72, 80], kind: 'ext' });
    // the slots: two columns four rows (each a pale outline), the front and the back; each slot's number on its floor
    for (let row = 0; row < 4; row++) for (const side of [-1, 1]) {
      const x0 = hl - 14 - row * 17 - (side > 0 ? 6 : 0), cy = side * 8, z = 0.85;
      for (const [a, b, c2, d] of [[x0 - 7, cy - 4, x0 + 7, cy - 3.7], [x0 - 7, cy + 3.7, x0 + 7, cy + 4], [x0 - 7, cy - 4, x0 - 6.7, cy + 4]]) out.push({ pts: [[a, b, z], [c2, b, z], [c2, d, z], [a, d, z]], n: [0, 0, 1], c: WHITE, kind: 'ext' });
      if (!lod) digit(out, row * 2 + (side > 0 ? 2 : 1), x0 + 3.2, cy, z + 0.01, 2.6, NUMBER);
    }
    for (let k = 0; k <= 8; k++) { const x = -hl + 2 + (k * (len - 4)) / 8; for (const s of [-1, 1]) lamp(out, [[x - 0.4, s * (hw - 0.6) - 0.4, 0.95], [x + 0.4, s * (hw - 0.6) - 0.4, 0.95], [x + 0.4, s * (hw - 0.6) + 0.4, 0.95], [x - 0.4, s * (hw - 0.6) + 0.4, 0.95]], [0, 0, 1], k % 2 ? [255, 190, 80] : [90, 235, 255], 'glow'); }
    // the mooring cleats: a cleat at each corner
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) box(out, [sx * hl - 0.5, sx * hl + 0.5], [sy * hw - 0.5, sy * hw + 0.5], [0.7, 1.3], DARK, 'ext');
    if (!lod) {
      // the guard rails along both long sides: two bars and a post every 12 m, orange, with a gap at the middle for the crews
      for (const s of [-1, 1]) {
        const y = s * (hw - 0.3);
        for (const z of [1.4, 1.9]) { box(out, [-hl + 1, -3], [y - 0.05, y + 0.05], [z, z + 0.08], ORANGE, 'ext'); box(out, [3, hl - 1], [y - 0.05, y + 0.05], [z, z + 0.08], ORANGE, 'ext'); }
        for (let k = 0; k <= 7; k++) { const x = k < 4 ? -hl + 1 + k * ((hl - 4) / 3) : 3 + (k - 4) * ((hl - 4) / 3); strut(out, [x, y, 0.8], [x, y, 2.0], 0.05, ORANGE); }
      }
      // the light pylons at the four corners: a column and a floodlight head (cyan), the front two (the grid's forward end, +x) with the start lights facing the slots
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const x = sx * (hl - 2.2), y = sy * (hw - 2.2);
        box(out, [x - 0.35, x + 0.35], [y - 0.35, y + 0.35], [0.7, 1.4], DARK, 'ext'); box(out, [x - 0.22, x + 0.22], [y - 0.22, y + 0.22], [1.4, 7.5], [120, 126, 134], 'ext');
        box(out, [x - 0.8, x + 0.8], [y - 0.5, y + 0.5], [7.5, 8.4], DARK, 'ext');
        for (const sg of [-1, 1]) lamp(out, [[x + sg * 0.82, y - 0.4, 7.6], [x + sg * 0.82, y + 0.4, 7.6], [x + sg * 0.82, y + 0.4, 8.3], [x + sg * 0.82, y - 0.4, 8.3]], [sg, 0, 0], [170, 240, 255], 'glow');
        if (sx > 0) {
          box(out, [x - 0.6, x - 0.22], [y - 0.4, y + 0.4], [3.0, 6.8], DARK, 'ext');
          for (let k = 0; k < 4; k++) lamp(out, [[x - 0.62, y - 0.28, 3.3 + k * 0.9], [x - 0.62, y + 0.28, 3.3 + k * 0.9], [x - 0.62, y + 0.28, 3.9 + k * 0.9], [x - 0.62, y - 0.28, 3.9 + k * 0.9]], [-1, 0, 0], k < lit ? (lit >= 4 ? [90, 255, 120] : [255, 70, 50]) : [60, 30, 30]);
        }
      }
    }
    return out;
  });
}

/** A rogue swell's crest as a model: the surface of the swell (its height from watersurface.js rogueHeight, a little over the sea it rides), foam along its steep front; its frame: x the way it runs, y across. */
export function crestMesh(R) {
  return keep(`crest:${R.seed}:${R.amp}:${R.sigma}:${R.half | 0}`, () => {
    const out = [], nu = 18, nv = 22, u0 = -R.sigma * 5, u1 = R.sigma * 2.0, H = R.half;
    const hAt = (u, v) => { const sg = u > 0 ? R.sigma * 0.55 : R.sigma * 2.4, a = u / sg, b = v / R.half; return R.amp * Math.exp(-a * a) * Math.exp(-b * b * b * b); };
    // (u from the back of the crest to its front: the model's +x is the way it runs, its steep front at +u)
    const us = Array.from({ length: nu + 1 }, (_, i) => u0 + ((u1 - u0) * i) / nu);
    const vs = Array.from({ length: nv + 1 }, (_, j) => -H * 1.8 + (3.6 * H * j) / nv);
    const P = (i, j) => [us[i], vs[j], hAt(us[i], vs[j]) * 1 + 0.2];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], hh = (q[0][2] + q[2][2]) / 2 - 0.2;
      if (hh < 0.12) continue;
      const nrm = [0, 0, 1], front = us[i] > -R.sigma * 0.6 && us[i] < R.sigma * 0.5;
      out.push({ pts: q, n: nrm, c: front ? FOAM.map((v, k) => Math.round(v * 0.55 + [30, 80, 120][k] * 0.45)) : [30, 88, 128].map((v, k) => Math.round(v + hh * [6, 7, 8][k])), kind: front && hh > R.amp * 0.5 ? 'lamp' : 'ext', ...(front && hh > R.amp * 0.5 ? { tag: 'glow' } : {}) });
    }
    void face;
    return out;
  });
}
void rogueHeight;
