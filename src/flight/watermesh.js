// The models of a water course (src/flight/watertrack.js), as polygons in a model's own frame (m: x along the way it faces, y to its right, z up from the water it floats
// on): the floating ring gate and the arch gate on two pontoons (their lamps by the gate's state, as builtmesh.js's gates: next cyan and glowing, done green, far amber, the start's
// white with its lights), the buoys (a red can, a green cone, a white spar), the floating light post, the pontoon raft the grid stands on, and a rogue swell's crest. All of it
// floats: racesession.js puts each at the sea's height under it. Pure: no DOM.
import { box, loft, face } from './models.js';
import { rogueHeight } from './watersurface.js';

const COL = { next: [90, 235, 255], done: [70, 170, 110], far: [255, 185, 80], start: [255, 255, 255] };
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

/** The ring gate: a ring 15 m in radius standing in the water (its lower part under it), held between two floats, lit by its state. */
export function ringGateMesh(state = 'far', lit = 0) {
  return keep(`ring:${state}:${lit | 0}`, () => {
    const out = [], col = COL[state] || COL.far, R = 15, Z = 9, N = 24, glow = state === 'next' ? 'glow' : undefined;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2, am = (a0 + a1) / 2, nr = [Math.cos(am), Math.sin(am)];
      const pt = (a, r) => [Math.cos(a) * r, Math.sin(a) * r + Z], c = (v, x) => [x, v[0], Math.max(v[1], -2)];
      const o0 = pt(a0, R + 1.0), o1 = pt(a1, R + 1.0), i0 = pt(a0, R - 1.0), i1 = pt(a1, R - 1.0);
      if (o0[1] < -2 && o1[1] < -2) continue;
      out.push({ pts: [c(o0, -0.9), c(o1, -0.9), c(o1, 0.9), c(o0, 0.9)], n: [0, nr[0], nr[1]], c: i % 2 ? HULL : [214, 108, 44], kind: 'ext' });
      out.push({ pts: [c(i0, -0.9), c(i0, 0.9), c(i1, 0.9), c(i1, -0.9)], n: [0, -nr[0], -nr[1]], c: [150, 154, 158], kind: 'ext' });
      lamp(out, [c(o0, 0.92), c(o1, 0.92), c(i1, 0.92), c(i0, 0.92)], [1, 0, 0], col, glow);
      lamp(out, [c(o1, -0.92), c(o0, -0.92), c(i0, -0.92), c(i1, -0.92)], [-1, 0, 0], col, glow);
    }
    float(out, -2.6, 2.6, -19.5, -11.5); float(out, -2.6, 2.6, 11.5, 19.5);
    box(out, [-0.9, 0.9], [-12, -9], [-1, 4], DARK, 'ext'); box(out, [-0.9, 0.9], [9, 12], [-1, 4], DARK, 'ext');
    if (state === 'start') for (let k = 0; k < 4; k++) lamp(out, [[1.0, -4.5 + k * 3, Z + R + 1], [1.0, -2.7 + k * 3, Z + R + 1], [1.0, -2.7 + k * 3, Z + R + 2.8], [1.0, -4.5 + k * 3, Z + R + 2.8]], [1, 0, 0], k < lit ? (lit >= 4 ? [90, 255, 120] : [255, 70, 50]) : [60, 30, 30]);
    return out;
  });
}
/** The arch gate: two posts on pontoons, 32 m apart, a header across them with lit panels. */
export function archGateMesh(state = 'far', lit = 0) {
  return keep(`arch:${state}:${lit | 0}`, () => {
    const out = [], col = COL[state] || COL.far, glow = state === 'next' ? 'glow' : undefined;
    for (const s of [-1, 1]) {
      float(out, -3.5, 3.5, s * 16 - 3, s * 16 + 3);
      box(out, [-0.9, 0.9], [s * 16 - 1.1, s * 16 + 1.1], [1, 14], HULL, 'ext');
      box(out, [-1.0, 1.0], [s * 16 - 1.2, s * 16 + 1.2], [2.2, 3.4], ORANGE, 'ext');
      lamp(out, [[1.0, s * 16 - 0.5, 3.6], [1.0, s * 16 + 0.5, 3.6], [1.0, s * 16 + 0.5, 12.5], [1.0, s * 16 - 0.5, 12.5]], [1, 0, 0], col, glow);
      lamp(out, [[-1.0, s * 16 + 0.5, 3.6], [-1.0, s * 16 - 0.5, 3.6], [-1.0, s * 16 - 0.5, 12.5], [-1.0, s * 16 + 0.5, 12.5]], [-1, 0, 0], col, glow);
      lamp(out, [[-0.3, s * 16 - 0.3, 14.1], [0.3, s * 16 - 0.3, 14.1], [0.3, s * 16 + 0.3, 14.1], [-0.3, s * 16 + 0.3, 14.1]], [0, 0, 1], RED, 'beacon');
    }
    box(out, [-1.1, 1.1], [-17.4, 17.4], [12, 15.4], [150, 156, 162], 'ext');
    lamp(out, [[1.12, -15.5, 12.4], [1.12, 15.5, 12.4], [1.12, 15.5, 14.9], [1.12, -15.5, 14.9]], [1, 0, 0], col, glow);
    lamp(out, [[-1.12, 15.5, 12.4], [-1.12, -15.5, 12.4], [-1.12, -15.5, 14.9], [-1.12, 15.5, 14.9]], [-1, 0, 0], col, glow);
    if (state === 'start') for (let k = 0; k < 4; k++) lamp(out, [[1.15, -6 + k * 3.2, 15.5], [1.15, -3.6 + k * 3.2, 15.5], [1.15, -3.6 + k * 3.2, 17.6], [1.15, -6 + k * 3.2, 17.6]], [1, 0, 0], k < lit ? (lit >= 4 ? [90, 255, 120] : [255, 70, 50]) : [60, 30, 30]);
    return out;
  });
}

/** A buoy of a style: 'can' (a red drum, a red light: to port), 'cone' (a green cone, a green light: to starboard), 'spar' (a tall white pole, a strobe: the outside of a bend). */
export function buoyMesh(style = 'can') {
  return keep(`buoy:${style}`, () => {
    const out = [];
    if (style === 'can') {
      post(out, 0, 0, 1.25, 1.25, -1.2, 1.6, RED, 10); post(out, 0, 0, 1.27, 1.27, 0.2, 0.7, WHITE, 10);
      box(out, [-0.12, 0.12], [-0.12, 0.12], [1.6, 4.0], DARK, 'ext');
      lamp(out, [[-1.1, -1.1, 4.0], [1.1, -1.1, 4.0], [1.1, 1.1, 4.0], [-1.1, 1.1, 4.0]], [0, 0, 1], [255, 70, 56], 'beacon');
      for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) lamp(out, [[nx * 0.2 - ny * 0.45, ny * 0.2 + nx * 0.45, 3.5], [nx * 0.2 + ny * 0.45, ny * 0.2 - nx * 0.45, 3.5], [nx * 0.2 + ny * 0.45, ny * 0.2 - nx * 0.45, 4.1], [nx * 0.2 - ny * 0.45, ny * 0.2 + nx * 0.45, 4.1]], [nx, ny, 0], [255, 70, 56], 'beacon');
    } else if (style === 'cone') {
      post(out, 0, 0, 1.3, 0.2, -1.2, 3.0, GREEN, 8); post(out, 0, 0, 1.3, 1.3, -1.2, 0.1, DARK, 8);
      lamp(out, [[-1.0, -1.0, 3.1], [1.0, -1.0, 3.1], [1.0, 1.0, 3.1], [-1.0, 1.0, 3.1]], [0, 0, 1], [120, 255, 150], 'beacon');
    } else {
      post(out, 0, 0, 0.9, 0.9, -1.2, 0.8, WHITE, 8); box(out, [-0.14, 0.14], [-0.14, 0.14], [0.8, 8.0], WHITE, 'ext');
      box(out, [-0.7, 0.7], [-0.1, 0.1], [7.6, 8.1], YELLOW, 'ext'); box(out, [-0.1, 0.1], [-0.7, 0.7], [7.6, 8.1], YELLOW, 'ext');
      lamp(out, [[-1.0, -1.0, 8.2], [1.0, -1.0, 8.2], [1.0, 1.0, 8.2], [-1.0, 1.0, 8.2]], [0, 0, 1], [240, 248, 255], 'beacon');
    }
    return out;
  });
}

/** A floating light post for the night: a float, a mast, a lamp head that lights the water round it. */
export function postMesh() {
  return keep('post', () => {
    const out = [];
    float(out, -1.6, 1.6, -1.6, 1.6, -1.0, 0.9);
    box(out, [-0.18, 0.18], [-0.18, 0.18], [0.9, 7.4], [120, 126, 134], 'ext'); box(out, [-0.7, 0.7], [-0.7, 0.7], [7.4, 8.1], DARK, 'ext');
    for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) lamp(out, [[nx * 0.72 - ny * 1.3, ny * 0.72 + nx * 1.3, 7.2], [nx * 0.72 + ny * 1.3, ny * 0.72 - nx * 1.3, 7.2], [nx * 0.72 + ny * 1.3, ny * 0.72 - nx * 1.3, 8.4], [nx * 0.72 - ny * 1.3, ny * 0.72 + nx * 1.3, 8.4]], [nx, ny, 0], [255, 236, 190], 'glow');
    lamp(out, [[-1.5, -1.5, 8.12], [1.5, -1.5, 8.12], [1.5, 1.5, 8.12], [-1.5, 1.5, 8.12]], [0, 0, 1], [255, 236, 190], 'glow');
    return out;
  });
}

/** The pontoon raft the grid stands on (86 x 34 m): a deck a meter over the water, its slots lined, a lit edge. */
export function gridMesh(len = 86, wid = 34) {
  return keep(`grid:${len}`, () => {
    const out = [], hl = len / 2, hw = wid / 2;
    box(out, [-hl, hl], [-hw, hw], [-1.2, 0.7], [84, 90, 98], 'ext'); box(out, [-hl - 0.4, hl + 0.4], [-hw - 0.4, hw + 0.4], [0.2, 0.75], ORANGE, 'ext');
    out.push({ pts: [[-hl + 1, -hw + 1, 0.8], [hl - 1, -hw + 1, 0.8], [hl - 1, hw - 1, 0.8], [-hl + 1, hw - 1, 0.8]], n: [0, 0, 1], c: [66, 72, 80], kind: 'ext' });
    // the slots: two columns four rows (each a pale outline), the front and the back
    for (let row = 0; row < 4; row++) for (const side of [-1, 1]) {
      const x0 = hl - 14 - row * 17 - (side > 0 ? 6 : 0), cy = side * 8, z = 0.85;
      for (const [a, b, c2, d] of [[x0 - 7, cy - 4, x0 + 7, cy - 3.7], [x0 - 7, cy + 3.7, x0 + 7, cy + 4], [x0 - 7, cy - 4, x0 - 6.7, cy + 4]]) out.push({ pts: [[a, b, z], [c2, b, z], [c2, d, z], [a, d, z]], n: [0, 0, 1], c: WHITE, kind: 'ext' });
    }
    for (let k = 0; k <= 8; k++) { const x = -hl + 2 + (k * (len - 4)) / 8; for (const s of [-1, 1]) lamp(out, [[x - 0.4, s * (hw - 0.6) - 0.4, 0.95], [x + 0.4, s * (hw - 0.6) - 0.4, 0.95], [x + 0.4, s * (hw - 0.6) + 0.4, 0.95], [x - 0.4, s * (hw - 0.6) + 0.4, 0.95]], [0, 0, 1], k % 2 ? [255, 190, 80] : [120, 220, 255]); }
    // the mooring lines out to the rig's anchors: a cleat at each corner
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) box(out, [sx * hl - 0.5, sx * hl + 0.5], [sy * hw - 0.5, sy * hw + 0.5], [0.7, 1.3], DARK, 'ext');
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
