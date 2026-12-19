// The things flown past and into, as polygons in their own frames (meters):
// the station, an eight-sided drum with its slot, the tunnel and the lit
// hangar inside with its numbered pads and the ships parked on them; the
// skiff; the rover; a generic visiting ship. Each polygon: { pts, n (outward,
// for culling; null to draw both sides), c (color), kind: 'ext' (lit by the
// star), 'int' (lit by the hangar), 'lamp' (lights itself), plus a tag the
// renderer animates by: 'slotL', 'slotR', 'chase', 'pad' }. Pure: no DOM.
import { STATION, PADS, PARKED } from './world3d.js';
import { GLYPHS } from '../render/gfx.js';
import { TEX_M, TEX_BASE } from './stationtex.js';
import { PYLON } from './stationtypes.js';
import { hash } from '../render/gfx.js';
import { hullOf } from '../ships/index.js';
import { beetleStance, beetleWheels, beetleWheelCenter } from './beetle-suspension.js';
import { inWorld, pointInWorld } from './beetle-scale.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const centroid = (pts) => pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length], [0, 0, 0]);

/** A polygon's normal, turned to face away from `inside` (or toward it, for the inside of a room). */
function face(pts, inside, inward = false) {
  let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
  const away = dot(n, sub(centroid(pts), inside)) > 0;
  if (away === inward) n = n.map((v) => -v);
  return n;
}

/** Clip a convex polygon (y, z pairs) to the half plane a·y + b·z ≥ c. */
function clip2(poly, a, b, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i], Q = poly[(i + 1) % poly.length];
    const dp = a * P[0] + b * P[1] - c, dq = a * Q[0] + b * Q[1] - c;
    if (dp >= 0) out.push(P);
    if ((dp >= 0) !== (dq >= 0)) { const s = dp / (dp - dq); out.push([P[0] + (Q[0] - P[0]) * s, P[1] + (Q[1] - P[1]) * s]); }
  }
  return out;
}

/** A box's six faces. */
function box(out, x, y, z, c, kind, inward = false, tag) {
  const C = [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2];
  const P = (i, j, k) => [x[i], y[j], z[k]];
  for (const q of [[P(0, 0, 0), P(0, 1, 0), P(0, 1, 1), P(0, 0, 1)], [P(1, 0, 0), P(1, 0, 1), P(1, 1, 1), P(1, 1, 0)], [P(0, 0, 0), P(0, 0, 1), P(1, 0, 1), P(1, 0, 0)],
    [P(0, 1, 0), P(1, 1, 0), P(1, 1, 1), P(0, 1, 1)], [P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0)], [P(0, 0, 1), P(0, 1, 1), P(1, 1, 1), P(1, 0, 1)]]) {
    out.push({ pts: q, n: face(q, C, inward), c, kind, tag });
  }
}

/** Quads between rings of points (a loft), with end caps: a hull from its cross-sections. */
function loft(out, rings, c, kind, { caps = true, glass = null } = {}) {
  const C = centroid(rings.flat());
  for (let k = 0; k < rings.length - 1; k++) {
    const A = rings[k], B = rings[k + 1], n = A.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, q = [A[i], A[j], B[j], B[i]];
      const g = glass && glass(k, i);
      out.push({ pts: q, n: face(q, C), c: g ? [70, 120, 150] : c, kind: g ? 'glass' : kind });
    }
  }
  if (caps) for (const R of [rings[0], rings[rings.length - 1]]) out.push({ pts: R.slice(), n: face(R, C), c, kind });
}

// ───────── the station ─────────
const stationCache = new Map();
/** A station of a kind (stationtypes.js): the drum with its slot, tunnel and hangar, and what that kind builds round it. */
export function stationMesh(type = 'drum') {
  if (stationCache.has(type)) return stationCache.get(type);
  const { R, L, slotW, slotH, hangar: hg, tunnel } = STATION;
  const out = [];
  const xf = L / 2, xb = -L / 2;
  const oct = [];
  for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + (k * Math.PI) / 4; oct.push([R * Math.cos(a), R * Math.sin(a)]); }
  const O = [0, 0, 0];
  const HULL = [150, 154, 162], DARK = [108, 112, 122], TRIM = [178, 168, 120];
  // the drum's eight sides, in panels: lengthwise strips a shade apart, so the turning reads
  for (let k = 0; k < 8; k++) {
    const [ay, az] = oct[k], [by, bz] = oct[(k + 1) % 8];
    const nx = 11, ns = 3;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ns; j++) {
      const x0 = xb + (L * i) / nx, x1 = xb + (L * (i + 1)) / nx, s0 = j / ns, s1 = (j + 1) / ns;
      const P = (x, s) => [x, ay + (by - ay) * s, az + (bz - az) * s];
      const q = [P(x0, s0), P(x1, s0), P(x1, s1), P(x0, s1)];
      const shade = (i + j + k) % 3 === 0 ? DARK : (i * 7 + j * 3 + k) % 5 === 0 ? [128, 132, 142] : HULL;
      out.push({ pts: q, n: face(q, [x0, 0, 0]), c: shade, kind: 'ext', tex: 'hull' });
    }
    // rows of lit windows down each side, standing a meter proud of the plating
    const mid = [(ay + by) / 2, (az + bz) / 2], nrm = norm([0, mid[0], mid[1]]), along = norm([0, by - ay, bz - az]);
    for (const s of [-0.28, 0.28]) for (let i = 0; i < 16; i++) {
      const x = xb + 60 + i * 62;
      const cy = mid[0] + along[1] * s * R * 0.76 + nrm[1] * 1.2, cz = mid[1] + along[2] * s * R * 0.76 + nrm[2] * 1.2;
      const w = 20, h = 7;
      const q = [[x, cy - along[1] * h, cz - along[2] * h], [x + w, cy - along[1] * h, cz - along[2] * h], [x + w, cy + along[1] * h, cz + along[2] * h], [x, cy + along[1] * h, cz + along[2] * h]];
      out.push({ pts: q, n: nrm, c: (i * 5 + k) % 7 === 0 ? [60, 64, 70] : [255, 214, 150], kind: (i * 5 + k) % 7 === 0 ? 'ext' : 'lamp' });
    }
  }
  // on each side, between its rows of windows: equipment housings, a radiator's fins, a mast with a beacon, so the drum
  // isn't a plain octagon against the stars
  for (let k = 0; k < 8; k++) {
    const [ay, az] = oct[k], [by, bz] = oct[(k + 1) % 8], mid = [(ay + by) / 2, (az + bz) / 2];
    const nrm = norm([0, mid[0], mid[1]]), along = norm([0, by - ay, bz - az]);
    const on = (x, s, h) => [x, mid[0] + along[1] * s + nrm[1] * h, mid[1] + along[2] * s + nrm[2] * h];
    const obox = (x, s, h0, lx, ls, lh, c) => {
      const P = (i, j, l) => on(x + (i ? lx : -lx), s + (j ? ls : -ls), h0 + (l ? lh : 0));
      const from = out.length;
      for (const q of [[P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)], [P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)], [P(0, 1, 0), P(0, 1, 1), P(1, 1, 1), P(1, 1, 0)], [P(0, 0, 0), P(0, 0, 1), P(0, 1, 1), P(0, 1, 0)], [P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1)]]) out.push({ pts: q, n: face(q, on(x, s, h0 + lh / 2)), c, kind: 'ext', tex: 'hull' });
      return from;
    };
    for (let i = 0; i < 3; i++) {
      const h = hash(k * 7 + i, 3), x = xb + 140 + ((L - 280) * (i + 0.5 * h)) / 3;
      obox(x, (h - 0.5) * 60, 0, 34 + h * 30, 22 + h * 14, 10 + h * 16, (k + i) % 3 ? [124, 128, 138] : [104, 108, 118]);
    }
    // the radiator: thin fins standing off the side, along it
    for (let f = 0; f < 5; f++) obox(xb + 120 + f * 14, -R * 0.08, 0, 2, 60, 36, [170, 176, 188]);
    // a mast with a red beacon at its tip
    const mx = xb + 260 + hash(k, 9) * (L - 520);
    obox(mx, R * 0.05, 0, 2.5, 2.5, 70, [160, 162, 168]);
    const tip = on(mx, R * 0.05, 72);
    out.push({ pts: [[tip[0] - 4, tip[1] - 4 * along[1], tip[2] - 4 * along[2]], [tip[0] + 4, tip[1] - 4 * along[1], tip[2] - 4 * along[2]], [tip[0] + 4, tip[1] + 4 * along[1], tip[2] + 4 * along[2]], [tip[0] - 4, tip[1] + 4 * along[1], tip[2] + 4 * along[2]]], n: nrm, c: [255, 80, 70], kind: 'lamp', tag: 'beacon' });
  }
  // the back: a plate, the hub, a mast
  out.push({ pts: oct.map(([y, z]) => [xb, y, z]).reverse(), n: [-1, 0, 0], c: DARK, kind: 'ext', tex: 'hull' });
  const hub = [];
  for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + (k * Math.PI) / 4; hub.push([260 * Math.cos(a), 260 * Math.sin(a)]); }
  const hubFrom = out.length;
  loft(out, [hub.map(([y, z]) => [xb, y, z]), hub.map(([y, z]) => [xb - 160, y * 0.8, z * 0.8])], [120, 124, 132], 'ext');
  for (let i = hubFrom; i < out.length; i++) out[i].tex = 'hull';
  box(out, [xb - 520, xb - 160], [-12, 12], [-12, 12], [170, 172, 178], 'ext');
  box(out, [xb - 470, xb - 450], [-160, 160], [-6, 6], [140, 142, 150], 'ext');
  out.push({ pts: [[xb - 524, -6, -6], [xb - 524, 6, -6], [xb - 524, 6, 6], [xb - 524, -6, 6]], n: [-1, 0, 0], c: [255, 80, 70], kind: 'lamp', tag: 'beacon' });
  // the front face, round the slot: the octagon cut four ways about the slot's rectangle
  const yz = oct.map((p) => p.slice());
  const pieces = [clip2(yz, 0, 1, slotH / 2), clip2(yz, 0, -1, slotH / 2), clip2(clip2(clip2(yz, 1, 0, slotW / 2), 0, 1, -slotH / 2), 0, -1, -slotH / 2), clip2(clip2(clip2(yz, -1, 0, slotW / 2), 0, 1, -slotH / 2), 0, -1, -slotH / 2)];
  for (const p of pieces) if (p.length >= 3) out.push({ pts: p.map(([y, z]) => [xf, y, z]), n: [1, 0, 0], c: [140, 144, 152], kind: 'ext', tex: 'face' });
  // a trim frame round the slot, and the slot's lights: green to port of the way in, red to starboard
  const fw = 14, hw = slotW / 2, hh = slotH / 2, xo = xf + 0.6;
  for (const [y0, y1, z0, z1] of [[-hw - fw, hw + fw, hh, hh + fw], [-hw - fw, hw + fw, -hh - fw, -hh], [-hw - fw, -hw, -hh, hh], [hw, hw + fw, -hh, hh]]) {
    out.push({ pts: [[xo, y0, z0], [xo, y1, z0], [xo, y1, z1], [xo, y0, z1]], n: [1, 0, 0], c: TRIM, kind: 'ext', tex: 'trim' });
  }
  for (let i = 0; i < 5; i++) {
    const z = -hh + 6 + i * ((slotH - 12) / 4);
    for (const [y, tag] of [[hw + fw / 2, 'slotL'], [-hw - fw / 2, 'slotR']]) out.push({ pts: [[xo + 0.4, y - 3, z - 2.5], [xo + 0.4, y + 3, z - 2.5], [xo + 0.4, y + 3, z + 2.5], [xo + 0.4, y - 3, z + 2.5]], n: [1, 0, 0], c: tag === 'slotL' ? [90, 255, 140] : [255, 80, 70], kind: 'lamp', tag });
  }
  // the approach corridor: rings of beacons out along the axis, a light every 250 m to 3 km, turning with the slot
  for (let k = 1; k <= 12; k++) {
    const x = xf + 250 * k, s = 6 + k * 0.4;
    for (const [y, z] of [[hw + 10, 0], [-hw - 10, 0], [0, hh + 14], [0, -hh - 14]]) out.push({ pts: [[x, y - s, z - s], [x, y + s, z - s], [x, y + s, z + s], [x, y - s, z + s]], n: [1, 0, 0], c: y > 0 ? [90, 255, 140] : y < 0 ? [255, 90, 80] : [200, 230, 255], kind: 'lamp', tag: 'approach', i: k });
  }
  // the station's name strip lights over the slot
  for (let i = -6; i <= 6; i++) out.push({ pts: [[xo + 0.4, i * 30 - 8, hh + fw + 40], [xo + 0.4, i * 30 + 8, hh + fw + 40], [xo + 0.4, i * 30 + 8, hh + fw + 46], [xo + 0.4, i * 30 - 8, hh + fw + 46]], n: [1, 0, 0], c: [200, 230, 255], kind: 'lamp' });

  // ── inside: the tunnel down to the hangar ──
  const xt = xf - tunnel; // the hangar's front wall
  const T = [70, 74, 82];
  const C0 = [(xf + xt) / 2, 0, 0];
  for (const q of [[[xt, -hw, hh], [xf, -hw, hh], [xf, hw, hh], [xt, hw, hh]], [[xt, -hw, -hh], [xt, hw, -hh], [xf, hw, -hh], [xf, -hw, -hh]], [[xt, -hw, -hh], [xf, -hw, -hh], [xf, -hw, hh], [xt, -hw, hh]], [[xt, hw, -hh], [xt, hw, hh], [xf, hw, hh], [xf, hw, -hh]]]) {
    out.push({ pts: q, n: face(q, C0, true), c: T, kind: 'int', tex: 'tunnel', both: true }); // seen from in the tunnel and through the slot
  }
  // chaser lights down the tunnel walls, running inward
  for (let i = 0; i < 10; i++) {
    const x = xf - 8 - i * ((tunnel - 16) / 9);
    for (const y of [-hw + 0.5, hw - 0.5]) out.push({ pts: [[x - 3, y, -2], [x + 3, y, -2], [x + 3, y, 2], [x - 3, y, 2]], n: [0, -Math.sign(y), 0], c: [120, 220, 255], kind: 'lamp', tag: 'chase', i });
    for (const z of [-hh + 0.5, hh - 0.5]) out.push({ pts: [[x - 3, -4, z], [x + 3, -4, z], [x + 3, 4, z], [x - 3, 4, z]], n: [0, 0, -Math.sign(z)], c: [120, 220, 255], kind: 'lamp', tag: 'chase', i });
  }

  // ── the hangar: an octagonal prism round the axis, the drum's own shape, pads on every face ──
  const [hx0, hx1] = hg.x, A = hg.A, Rc = A / Math.cos(Math.PI / 8);
  const AXIS = (x) => [x, 0, 0];
  const corner = (k, x, inset = 0) => { const a = ((k + 0.5) * Math.PI) / 4, r = Rc - inset; return [x, r * Math.cos(a), r * Math.sin(a)]; }; // between faces k and k+1
  const tile = (q, c, tex, ctr) => out.push({ pts: q, n: face(q, ctr, true), c, kind: 'int', tex });
  const nx = 11, ny = 4;
  const FACE_C = [92, 96, 104], FACE_D = [80, 84, 92];
  for (let k = 0; k < 8; k++) {
    // the face: tiles a shade apart, laid between the corners either side of it
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const x0 = hx0 + ((hx1 - hx0) * i) / nx, x1 = hx0 + ((hx1 - hx0) * (i + 1)) / nx;
      const at = (x, s) => { const a = corner(k - 1, x), b = corner(k, x); return [x, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s]; };
      const q = [at(x0, j / ny), at(x1, j / ny), at(x1, (j + 1) / ny), at(x0, (j + 1) / ny)];
      tile(q, (i + j + k) % 2 ? FACE_C : FACE_D, 'floor', AXIS((x0 + x1) / 2));
    }
    // a girder down the seam to the next face, floodlights along it, and frames across the face
    const g0 = corner(k, hx0, 6), g1 = corner(k, hx1, 6), gn = norm([0, -g0[1], -g0[2]]), gs = norm(cross([1, 0, 0], gn));
    const G = (p, s, h) => [p[0], p[1] + gs[1] * s + gn[1] * h, p[2] + gs[2] * s + gn[2] * h];
    for (const [a, b, c] of [[[-5, 0], [5, 0], [58, 60, 66]], [[-5, 0], [-5, -7], [48, 50, 56]], [[5, 0], [5, -7], [48, 50, 56]]]) out.push({ pts: [G(g0, a[0], a[1]), G(g1, a[0], a[1]), G(g1, b[0], b[1]), G(g0, b[0], b[1])], n: null, c, kind: 'int' });
    for (let i = 0; i < 10; i++) { const x = hx0 + ((hx1 - hx0) * (i + 0.5)) / 10, p = G(corner(k, x, 6), 0, 0.6); out.push({ pts: [[x - 12, p[1] - gs[1] * 3, p[2] - gs[2] * 3], [x + 12, p[1] - gs[1] * 3, p[2] - gs[2] * 3], [x + 12, p[1] + gs[1] * 3, p[2] + gs[2] * 3], [x - 12, p[1] + gs[1] * 3, p[2] + gs[2] * 3]], n: gn, c: [255, 246, 222], kind: 'lamp' }); }
    for (let i = 1; i < nx; i++) {
      const x = hx0 + ((hx1 - hx0) * i) / nx, a = corner(k - 1, x, 3), b = corner(k, x, 3), fn = norm([0, -(a[1] + b[1]) / 2, -(a[2] + b[2]) / 2]);
      out.push({ pts: [[x - 4, a[1], a[2]], [x + 4, a[1], a[2]], [x + 4, b[1], b[2]], [x - 4, b[1], b[2]]], n: fn, c: [62, 64, 72], kind: 'int' });
    }
  }
  // the back wall, and the front one round the tunnel's mouth: octagons
  const oct2 = Array.from({ length: 8 }, (_, k) => { const c = corner(k, 0); return [c[1], c[2]]; });
  for (let k = 0; k < 8; k++) { const a = corner(k - 1, hx0), b = corner(k, hx0); tile([[hx0, 0, 0], a, b], [86, 90, 100], 'wall', [hx0 + 10, 0, 0]); }
  for (const p of [clip2(oct2, 0, 1, hh), clip2(oct2, 0, -1, hh), clip2(clip2(clip2(oct2, 1, 0, hw), 0, 1, -hh), 0, -1, -hh), clip2(clip2(clip2(oct2, -1, 0, hw), 0, 1, -hh), 0, -1, -hh)]) if (p.length >= 3) tile(p.map(([y, z]) => [hx1, y, z]), [92, 96, 106], 'wall', [hx1 - 10, 0, 0]);
  // a ring of lights round each end wall, and the station's colors in a band over the tunnel's mouth
  for (const [x, nxv] of [[hx0 + 0.5, 1], [hx1 - 0.5, -1]]) for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, r = A * 0.82, y = r * Math.cos(a), z = r * Math.sin(a);
    out.push({ pts: [[x, y - 6, z - 6], [x, y + 6, z - 6], [x, y + 6, z + 6], [x, y - 6, z + 6]], n: [nxv, 0, 0], c: k % 4 ? [255, 236, 200] : [120, 220, 255], kind: 'lamp' });
  }
  // the pads: each on its own face, in that face's own frame: a rectangle the size of its class (a hazard-yellow
  // border, the deck, lights round the edge), its size letter and number, a chevron toward the slot
  for (const pad of PADS) {
    const U = pad.up, T = [0, U[2], -U[1]], c0 = pad.c; // (x̂, T, U: the floor's x, y, z for a pad on any face)
    const P = (xo, yo, h) => [c0[0] + xo, c0[1] + T[1] * yo + U[1] * h, c0[2] + T[2] * yo + U[2] * h];
    const hl = pad.len / 2, hw = pad.wid / 2, b = pad.size === 'S' ? 2.5 : pad.size === 'M' ? 4 : 6;
    const rectQ = (x0, x1, y0, y1, h) => [P(x0, y0, h), P(x1, y0, h), P(x1, y1, h), P(x0, y1, h)];
    // the border, in four strips, and the deck inside it
    for (const [x0, x1, y0, y1] of [[-hl, hl, -hw, -hw + b], [-hl, hl, hw - b, hw], [-hl, -hl + b, -hw + b, hw - b], [hl - b, hl, -hw + b, hw - b]]) out.push({ pts: rectQ(x0, x1, y0, y1, 0.25), n: U, c: [200, 160, 60], kind: 'int', tag: 'padring', pad: pad.n });
    out.push({ pts: rectQ(-hl + b, hl - b, -hw + b, hw - b, 0.2), n: U, c: [58, 62, 70], kind: 'int', tex: 'floor' });
    // lights round the edge, a few to a side
    const nl = pad.size === 'S' ? 3 : pad.size === 'M' ? 5 : 8, lamp = (x, y, k) => out.push({ pts: rectQ(x - 1.5, x + 1.5, y - 1.5, y + 1.5, 0.3), n: U, c: [255, 170, 60], kind: 'lamp', tag: 'padlight', pad: pad.n, i: k });
    for (let k = 0; k < nl; k++) { const x = -hl + b / 2 + ((pad.len - b) * k) / (nl - 1); lamp(x, -hw + b / 2, k * 2); lamp(x, hw - b / 2, k * 2 + 1); }
    // a chevron pointing out toward the slot, and the size letter beside the number, painted to read flying in
    const cw = Math.min(hw * 0.5, 14), cx = hl - b - cw - 2;
    for (const s2 of [-1, 1]) out.push({ pts: [P(cx, 0, 0.22), P(cx + cw * 0.7, 0, 0.22), P(cx, s2 * cw, 0.22), P(cx - cw * 0.5, s2 * cw, 0.22)].slice(0, 4), n: U, c: [230, 230, 220], kind: 'int' });
    const label = `${pad.size}${pad.n}`, cell = pad.size === 'S' ? 2.2 : pad.size === 'M' ? 3.5 : 7; // (a three-character label inside the border)
    label.split('').forEach((d, di) => {
      const gph = GLYPHS[d], w = (label.length * 4 - 1) * cell;
      if (!gph) return;
      for (let i = 0; i < 15; i++) if (gph[i] === '1') {
        const col = i % 3, row = Math.floor(i / 3);
        const y0 = -w / 2 + (di * 4 + col + 1) * cell, x0 = -hl * 0.35 + row * cell; // (glyph up is -x, away from the slot; its right is +y, as the right-handed view from above has it)
        out.push({ pts: [P(x0 - cell, y0, 0.22), P(x0, y0, 0.22), P(x0, y0 - cell, 0.22), P(x0 - cell, y0 - cell, 0.22)], n: U, c: di === 0 ? [255, 200, 90] : [230, 230, 220], kind: 'int' });
      }
    });
    // someone else's ship on it, sitting on its face
    if (PARKED.includes(pad.n)) {
      const vis = [], V = { len: pad.len * 0.62, wid: pad.wid * 0.55 };
      visitor(vis, [0, 0, 4 + V.len * 0.09], pad.n, V);
      const to = (q) => P(q[0], q[1], q[2]), dir = (v) => [v[0], T[1] * v[1] + U[1] * v[2], T[2] * v[1] + U[2] * v[2]];
      for (const q of vis) out.push({ ...q, pts: q.pts.map(to), n: q.n ? dir(q.n) : q.n });
    }
  }
  // what's inside the drum shows only from inside it, or through the slot
  const inner = (pt) => pt[0] < xf - 0.5 && pt[0] > hg.x[0] - 1 && Math.max(Math.abs(pt[1]), Math.abs(pt[2]), (Math.abs(pt[1]) + Math.abs(pt[2])) * Math.SQRT1_2) <= hg.A / Math.cos(Math.PI / 8) + 1;
  for (const p of out) p.inner = p.pts.every(inner);
  // what the station's kind builds round the drum: outside only, and none of it inside the drum (it'd show through the slot)
  if (EXTRAS[type]) {
    const ex = [];
    EXTRAS[type](ex);
    const inOct = (q) => Math.abs(q[0]) < L / 2 - 2 && Math.max(Math.abs(q[1]), Math.abs(q[2]), (Math.abs(q[1]) + Math.abs(q[2])) * Math.SQRT1_2) < R * Math.cos(Math.PI / 8) - 2;
    for (const p of ex) if (!p.pts.every(inOct)) { p.inner = false; p.extra = true; out.push(p); }
  }
  // the textured faces: texels laid on in meters, along the drum for faces round it and square across the faces at its ends
  const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  for (const p of out) {
    if (!p.tex) continue;
    const n = p.n || [1, 0, 0], s = TEX_M[p.tex];
    const end = Math.abs(n[0]) > 0.7, upright = !end && Math.abs(n[2]) < 0.3 && Math.abs(n[1]) > 0.7;
    const A = end ? [0, 1, 0] : [1, 0, 0], B = end || upright ? [0, 0, -1] : norm(cross(n, A));
    p.uvs = p.pts.map((q) => [dot(q, A) / s, dot(q, B) / s]);
    p.tone = lum(p.c) / lum(TEX_BASE[p.tex]);
    p.cen = centroid(p.pts);
    p.rad = Math.max(...p.pts.map((q) => Math.hypot(q[0] - p.cen[0], q[1] - p.cen[1], q[2] - p.cen[2])));
  }
  stationCache.set(type, out);
  return out;
}

// ───────── what each kind of station builds round its drum (stationtypes.js) ─────────
const ringAt = (x, r, a) => [x, r * Math.cos(a), r * Math.sin(a)];
/** A light: a square `s` m across, facing n. */
function lamp(out, p, n, s, c, tag) {
  const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], u = norm(cross(n, a)), v = cross(n, u), h = s / 2, o = (i, j) => [p[0] + (u[0] * i + v[0] * j) * h + n[0] * 0.8, p[1] + (u[1] * i + v[1] * j) * h + n[1] * 0.8, p[2] + (u[2] * i + v[2] * j) * h + n[2] * 0.8];
  out.push({ pts: [o(-1, -1), o(1, -1), o(1, 1), o(-1, 1)], n, c, kind: 'lamp', tag });
}
/** A torus round the axis at x: its tube r, its ring R; lights round its rim every `every`th segment. */
function torus(out, x, R, r, nU, nV, c, lights = 0, lc = [255, 220, 160]) {
  const P = (i, j) => { const a = (i / nU) * Math.PI * 2, b = (j / nV) * Math.PI * 2; return ringAt(x + r * Math.sin(b), R + r * Math.cos(b), a); };
  for (let i = 0; i < nU; i++) {
    const C = ringAt(x, R, ((i + 0.5) / nU) * Math.PI * 2);
    for (let j = 0; j < nV; j++) { const q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)]; out.push({ pts: q, n: face(q, C), c: (i + j) % 3 ? c : c.map((v) => v * 0.85), kind: 'ext', tex: 'hull' }); }
    if (lights && i % lights === 0) { const a = ((i + 0.5) / nU) * Math.PI * 2; for (const dx of [-r * 0.45, r * 0.45]) lamp(out, ringAt(x + dx, R + r * 0.92, a), [0, Math.cos(a), Math.sin(a)], 22, (i / lights) % 5 ? lc : [90, 110, 130]); }
  }
}
/** A tube from a to b, n sided, r thick, capped. */
function tube(out, a, b, r, n, c, caps = true) {
  const d = sub(b, a), z = norm(d), x = norm(Math.abs(z[0]) < 0.9 ? cross(z, [1, 0, 0]) : cross(z, [0, 1, 0])), y = cross(z, x);
  const ring = (p) => Array.from({ length: n }, (_, k) => { const t = (k / n) * Math.PI * 2; return [p[0] + (x[0] * Math.cos(t) + y[0] * Math.sin(t)) * r, p[1] + (x[1] * Math.cos(t) + y[1] * Math.sin(t)) * r, p[2] + (x[2] * Math.cos(t) + y[2] * Math.sin(t)) * r]; });
  const from = out.length;
  loft(out, [ring(a), ring(b)], c, 'ext', { caps });
  for (let i = from; i < out.length; i++) out[i].tex = 'hull';
}
/** A sphere, its faces outward; a band round its middle (the trench) darker, lit. */
function sphere(out, C, r, nLat, nLon, c, trench = 0) {
  const P = (i, j) => { const th = (i / nLat) * Math.PI, ph = (j / nLon) * Math.PI * 2; return [C[0] + r * Math.cos(th), C[1] + r * Math.sin(th) * Math.cos(ph), C[2] + r * Math.sin(th) * Math.sin(ph)]; };
  for (let i = 0; i < nLat; i++) for (let j = 0; j < nLon; j++) {
    const q = i === 0 ? [P(0, 0), P(1, j + 1), P(1, j)] : i === nLat - 1 ? [P(i, j), P(i, j + 1), P(nLat, 0)] : [P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j)];
    const band = trench && Math.abs(i + 0.5 - nLat / 2) < 0.6;
    out.push({ pts: q, n: face(q, C), c: band ? [52, 54, 60] : (i * 3 + j) % 4 ? c : c.map((v) => v * 0.86), kind: 'ext', tex: band ? undefined : 'hull' });
    if (band && j % 2 === 0) { const m = P(i + 0.5, j + 0.5), n = norm(sub(m, C)); lamp(out, m, n, 34, j % 6 ? [255, 210, 140] : [120, 220, 255]); }
  }
}
/** A cylinder along the axis, x0 to x1, its end caps, and lit window strips down it. */
function drumAlong(out, x0, x1, r, n, c, strips = []) {
  const ring = (x) => Array.from({ length: n }, (_, k) => ringAt(x, r, (k / n) * Math.PI * 2 + Math.PI / n));
  const segs = 12, from = out.length;
  const rings = Array.from({ length: segs + 1 }, (_, i) => ring(x0 + ((x1 - x0) * i) / segs));
  loft(out, rings, c, 'ext');
  for (let i = from; i < out.length; i++) out[i].tex = 'hull';
  for (const a of strips) for (let i = 0; i < segs; i++) {
    const xa = x0 + ((x1 - x0) * (i + 0.1)) / segs, xb = x0 + ((x1 - x0) * (i + 0.9)) / segs, w = 0.09, n0 = [0, Math.cos(a), Math.sin(a)];
    const q = [ringAt(xa, r + 1, a - w), ringAt(xb, r + 1, a - w), ringAt(xb, r + 1, a + w), ringAt(xa, r + 1, a + w)];
    out.push({ pts: q, n: n0, c: i % 4 === 3 ? [120, 150, 110] : [236, 222, 170], kind: 'lamp' });
  }
}
/** A rough rock: a sphere pushed in and out, kept back from the drum's face along the axis. */
function rock(out, C, r, seed) {
  // an icosahedron, its faces split twice
  const t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < 2; s++) {
    const mid = new Map(), m = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (!mid.has(k)) { V.push(norm(V[a].map((v, i) => (v + V[b][i]) / 2))); mid.set(k, V.length - 1); } return mid.get(k); };
    F = F.flatMap(([a, b, c]) => { const ab = m(a, b), bc = m(b, c), ca = m(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
  }
  const P = V.map((d, i) => {
    const k = 0.82 + 0.3 * hash(seed, i) * (0.6 + 0.4 * hash(seed, i + 999));
    let p = [C[0] + d[0] * r[0] * k, C[1] + d[1] * r[1] * k, C[2] + d[2] * r[2] * k];
    if (Math.hypot(p[1], p[2]) < 1100 && p[0] > STATION.L / 2 - 40) p = [STATION.L / 2 - 40, p[1], p[2]]; // the drum's face stays clear
    return p;
  });
  const tones = [[112, 104, 94], [96, 90, 84], [128, 118, 104], [84, 80, 78]];
  F.forEach(([a, b, c], i) => { const q = [P[a], P[b], P[c]]; out.push({ pts: q, n: face(q, C), c: tones[Math.floor(hash(seed, 5000 + i) * 4)], kind: 'ext' }); });
}

const HULL2 = [150, 154, 162], DARK2 = [110, 114, 124];
const EXTRAS = {
  wheel(out) {
    for (const x of [40, -1200]) {
      torus(out, x, 2600, 170, 48, 8, HULL2, 2);
      for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k * Math.PI) / 2; tube(out, ringAt(x, x > 0 ? 850 : 280, a), ringAt(x, 2440, a), 70, 6, DARK2); }
    }
    drumAlong(out, -1400, -550, 300, 10, DARK2);
    for (let k = 0; k < 8; k++) lamp(out, ringAt(-1400, 0, 0), [-1, 0, 0], 30, [255, 80, 70], 'beacon');
  },
  pylons(out) {
    torus(out, -250, 2200, 150, 48, 6, HULL2, 3, [200, 230, 255]);
    for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; tube(out, ringAt(-250, 850, a), ringAt(-250, 2060, a), 50, 6, DARK2); }
    for (const a of [Math.PI / 2, (Math.PI * 7) / 6, (Math.PI * 11) / 6]) {
      for (let i = 0; i < PYLON.length - 1; i++) tube(out, ringAt(PYLON[i][1], PYLON[i][0], a), ringAt(PYLON[i + 1][1], PYLON[i + 1][0], a), 80 - i * 10, 8, i % 2 ? HULL2 : DARK2);
      const tip = PYLON[PYLON.length - 1], n = [0, -Math.cos(a), -Math.sin(a)];
      lamp(out, ringAt(tip[1] + 40, tip[0], a), [1, 0, 0], 40, [255, 90, 80], 'beacon');
      for (let i = 1; i < 6; i++) lamp(out, ringAt(PYLON[1][1] + i * 110, PYLON[1][0] - 75, a), n, 18, [255, 214, 150]);
    }
  },
  spire(out) {
    drumAlong(out, -4300, -550, 260, 10, DARK2, [0, Math.PI]);
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
      tube(out, ringAt(-2400, 250, a), ringAt(-2400, 1500, a), 300, 8, HULL2);
      const n = [0, Math.cos(a + Math.PI / 2), Math.sin(a + Math.PI / 2)];
      for (let f = 0; f < 9; f++) for (const s of [-1, 1]) lamp(out, [-2400 + s * 120, (400 + f * 120) * Math.cos(a) + n[1] * 300, (400 + f * 120) * Math.sin(a) + n[2] * 300], n, 26, f % 4 === 1 ? [90, 96, 104] : [255, 214, 150]);
    }
    torus(out, -4300, 700, 60, 24, 5, DARK2, 2, [255, 90, 80]);
    for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; tube(out, ringAt(-4300, 250, a), ringAt(-4300, 650, a), 25, 4, DARK2); tube(out, ringAt(-4300, 700, a), ringAt(-4900, 700, a), 14, 4, [170, 172, 178]); }
  },
  orb(out) {
    sphere(out, [-1300, 0, 0], 1700, 12, 24, [138, 142, 150], 1);
    // a few round tanks on its back, and floodlights on the drum's collar
    for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k * Math.PI) / 2; sphere(out, ringAt(-2350, 900, a), 320, 6, 10, [170, 160, 130]); }
  },
  cylinder(out) {
    drumAlong(out, -5600, -550, 1300, 16, HULL2, [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]);
    // the mirrors at the back, and a ring of radiators
    for (let k = 0; k < 3; k++) { const a = Math.PI / 3 + (k * Math.PI * 2) / 3; tube(out, ringAt(-5600, 1200, a), ringAt(-6600, 2100, a), 30, 4, DARK2); out.push({ pts: [ringAt(-6500, 1700, a - 0.25), ringAt(-6700, 2500, a - 0.18), ringAt(-6700, 2500, a + 0.18), ringAt(-6500, 1700, a + 0.25)], n: null, c: [170, 190, 210], kind: 'glass' }); }
    torus(out, -650, 1500, 60, 32, 4, DARK2, 4, [200, 230, 255]);
  },
  rock(out) {
    rock(out, [-1600, 0, 0], [1750, 1850, 1700], 77);
    // landing lights set into the rock round the drum's face
    for (let k = 0; k < 12; k++) lamp(out, ringAt(STATION.L / 2 - 36, 1020, (k * Math.PI) / 6), [1, 0, 0], 24, k % 3 ? [255, 200, 120] : [90, 255, 140]);
  },
  patchwork(out) {
    const RUST = [150, 92, 60], TEAL = [74, 120, 118], WOOD = [132, 100, 70], CREAM = [196, 186, 160];
    const mod = (x, y, z, c) => { const from = out.length; box(out, x, y, z, c, 'ext'); for (let i = from; i < out.length; i++) out[i].tex = 'hull'; };
    mod([-560, 140], [860, 1260], [-260, 200], RUST);
    mod([-300, 300], [-1180, -860], [-160, 240], TEAL);
    mod([-500, 60], [-220, 260], [860, 1200], WOOD);
    tube(out, [-200, -150, -880], [-200, -150, -1300], 170, 10, CREAM);
    // a mast out the back with its dish, and a string of warm lights across the modules
    tube(out, [-700, 0, 0], [-1500, 0, 0], 40, 6, DARK2);
    const D = [-1500, 0, 0];
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, b = ((k + 1) / 12) * Math.PI * 2; out.push({ pts: [D, ringAt(-1640, 420, a), ringAt(-1640, 420, b)], n: null, c: [200, 200, 196], kind: 'ext' }); }
    for (let i = 0; i < 10; i++) { lamp(out, [-520 + i * 60, 1262, 120], [0, 1, 0], 18, [255, 180, 90]); lamp(out, [-260 + i * 50, -1182, 160], [0, -1, 0], 18, i % 3 ? [255, 180, 90] : [140, 220, 255]); lamp(out, [-480 + i * 50, 240, 1202], [0, 0, 1], 18, [255, 190, 110]); }
  },
};

/** A visiting ship, sitting on a pad: a long wedge with a lit cockpit. */
function visitor(out, at, seed, size = null) {
  const [x, y, z] = at;
  const len = size ? size.len : 90 + (seed % 3) * 15, wid = size ? size.wid : 34 + (seed % 2) * 8, k = len / 100; // (sized to its pad)
  const ring = (dx, w, h, dz) => [[x + dx, y - w, z + dz], [x + dx, y - w * 0.4, z + dz + h], [x + dx, y + w * 0.4, z + dz + h], [x + dx, y + w, z + dz], [x + dx, y + w * 0.5, z + dz - h * 0.5], [x + dx, y - w * 0.5, z + dz - h * 0.5]];
  const tint = [[150, 120, 96], [96, 120, 150], [140, 140, 110]][seed % 3];
  loft(out, [ring(-len / 2, wid / 2, 12 * k, 0), ring(-len / 6, wid / 2, 16 * k, 2 * k), ring(len / 4, wid / 3, 12 * k, 0), ring(len / 2, 3 * k, 2 * k, -2 * k)], tint, 'int', { glass: (kk, i) => kk === 2 && (i === 1 || i === 2) });
  box(out, [x - len / 2 - 2 * k, x - len / 2], [y - 8 * k, y + 8 * k], [z - 3 * k, z + 5 * k], [120, 200, 255], 'lamp');
  for (const s of [-1, 1]) box(out, [x - 10 * k, x + 10 * k], [y + s * wid * 0.3 - 2 * k, y + s * wid * 0.3 + 2 * k], [z - 12 * k, z - 6 * k], [60, 62, 68], 'int');
}

// ───────── the skiff: a flat wedge, a bubble canopy, two thrusters ─────────
let skiffCache = null;
export function skiffMesh() {
  if (skiffCache) return skiffCache;
  const out = [];
  const ring = (x, w, h, dz = 0) => [[x, -w, dz - h * 0.4], [x, -w * 0.7, dz + h * 0.5], [x, w * 0.7, dz + h * 0.5], [x, w, dz - h * 0.4], [x, w * 0.6, dz - h], [x, -w * 0.6, dz - h]];
  loft(out, [ring(-4, 3.0, 1.0), ring(-1.5, 3.2, 1.15), ring(1.8, 2.4, 1.0), ring(4, 0.5, 0.25, -0.3)], [196, 188, 160], 'ext', { glass: (k, i) => k === 2 && (i === 1) });
  // the canopy bubble over the front
  loft(out, [[[0.2, -0.9, 0.55], [0.2, -0.6, 1.15], [0.2, 0.6, 1.15], [0.2, 0.9, 0.55]], [[2.0, -0.6, 0.45], [2.0, -0.3, 0.8], [2.0, 0.3, 0.8], [2.0, 0.6, 0.45]]], [80, 130, 160], 'glass');
  // thrusters, their bells glowing
  for (const y of [-1.6, 1.6]) {
    box(out, [-4.6, -3.9], [y - 0.55, y + 0.55], [-0.75, 0.25], [70, 72, 78], 'ext');
    out.push({ pts: [[-4.62, y - 0.4, -0.6], [-4.62, y - 0.4, 0.1], [-4.62, y + 0.4, 0.1], [-4.62, y + 0.4, -0.6]], n: [-1, 0, 0], c: [140, 190, 255], kind: 'lamp', tag: 'thrust' });
  }
  // skids
  for (const y of [-2.0, 2.0]) box(out, [-2.8, 2.2], [y - 0.12, y + 0.12], [-1.55, -1.42], [60, 62, 66], 'ext');
  out.push({ pts: [[-0.6, -3.21, -0.1], [0.4, -3.21, -0.1], [0.4, -3.21, 0.2], [-0.6, -3.21, 0.2]], n: [0, -1, 0], c: [255, 70, 60], kind: 'lamp', tag: 'nav' });
  out.push({ pts: [[-0.6, 3.21, -0.1], [-0.6, 3.21, 0.2], [0.4, 3.21, 0.2], [0.4, 3.21, -0.1]], n: [0, 1, 0], c: [80, 255, 130], kind: 'lamp', tag: 'nav' });
  skiffCache = out;
  return out;
}

/** One Trailglass tire in meters. Side points toward the exposed hub. */
export function roverWheelMesh(center = [0, 0, 0], side = 1) {
  const out = [];
  const alloy = [144, 155, 157], enamel = [183, 136, 70];
  const tirePoint = (angle, offset, radius) => [
    center[0] + Math.cos(angle) * radius,
    center[1] + side * offset,
    center[2] + Math.sin(angle) * radius,
  ];
  const band = (offset, radius, sides = 32) => Array.from({ length: sides }, (_, i) =>
    tirePoint(i * 2 * Math.PI / sides, offset, radius));
  // A continuous round carcass shows through the gaps between rigid tread shoes.
  loft(out, [band(-.27, .51), band(-.18, .578), band(.19, .578), band(.29, .51)], [40, 45, 50], 'ext');
  const shoeStart = out.length;
  const step = 2 * Math.PI / 24;
  const shoeEdge = (angle) => [
    tirePoint(angle, -.265, .50),
    tirePoint(angle, -.185, .64),
    tirePoint(angle, .20, .64),
    tirePoint(angle, .285, .50),
  ];
  for (let i = 0; i < 24; i++) {
    const angle = i * step;
    loft(out, [shoeEdge(angle - .41 * step), shoeEdge(angle + .41 * step)], [87, 97, 101], 'ext');
  }
  for (let i = shoeStart; i < out.length; i++) out[i].tag = 'roverTread';
  const hubStart = out.length;
  loft(out, [band(.292, .405, 24), band(.317, .368, 24)], [78, 89, 94], 'ext');
  loft(out, [band(.317, .25, 16), band(.338, .214, 16)], alloy, 'ext');
  loft(out, [band(.338, .117, 12), band(.35, .098, 12)], enamel, 'ext');

  for (let i = hubStart; i < out.length; i++) out[i].tag = 'roverHub';
  return out;
}

// Trailglass SRV, in meters from the chassis origin. The tire bottoms match
// the 1.3 m ground clearance offset in craft.js.
const roverCache = new Map();
export const beetleRoverStance = beetleStance; // (the design's, in the design's meters; the world's are BEETLE_SCALE of them: beetle-scale.js. The same for the payload socket, the canopy, the lamp groups and the driving position below)
export const beetlePayloadSocket = [-2.34, 0, 1.39];
export const beetlePayloadKits = { empty: 'Bare deck', cargo: 'Cargo pallet', passenger: 'Passenger pod', lab: 'Xeno-biology lab' };
export const beetleCanopy = { hinge: [-1.22, 0, 2.56], openDegrees: 67, travelSeconds: .78 };
const beetleStep = { centerX: 1.10, centerY: 1.3664, halfLength: .26, top: -.88 };
export const beetleLampGroups = {
  headlights: {
    lenses: [-.72, -.43, .43, .72].map((y) => [3.15, y, .79]),
    direction: [1, 0, -.23], range: 18, spread: .24,
  },
  floods: {
    lenses: [-.44, .44].map((y) => [.76, y, 3.025]),
    direction: [1, 0, -.52], range: 11, spread: .47,
  },
};
export const beetleDrivingPosition = {
  seat: [-.61, 0, 1.00],
  eye: [-.64, 0, 2.61],
  steering: [.39, 0, 1.57],
  pedals: [1.29, 0, .72],
  stepPort: [beetleStep.centerX, -beetleStep.centerY, beetleStep.top + .85],
  stepStarboard: [beetleStep.centerX, beetleStep.centerY, beetleStep.top + .85],
};

/** A face of the Beetle's design in the world: its points and its wheel's place scaled (the normals, colors and steering ratios are as they were). */
function beetleFaceInWorld(f) {
  const w = f.wheel;
  return { ...f, pts: f.pts.map(pointInWorld), ...(w ? { wheel: { ...w, center: pointInWorld(w.center), dx: w.dx != null ? inWorld(w.dx) : w.dx, halfTrack: w.halfTrack != null ? inWorld(w.halfTrack) : w.halfTrack, L: w.L != null ? inWorld(w.L) : w.L } } : {}) };
}
/** The Beetle as the game drives it: its body with its roof kit, and its rear kit set on the deck socket. Cached. */
const beetleCache = new Map();
export function beetleMesh(utility = 'survey', kit = 'empty') {
  const key = `${utility}:${kit}`;
  if (beetleCache.has(key)) return beetleCache.get(key);
  const design = [...roverMesh(utility, 'beetle')];
  if (kit && kit !== 'empty' && beetlePayloadKits[kit]) {
    const [ox, oy, oz] = beetlePayloadSocket;
    for (const f of beetlePayloadMesh(kit)) design.push({ ...f, pts: f.pts.map(([x, y, z]) => [x + ox, y + oy, z + oz]), tag: f.tag || 'beetleKit' });
  }
  const out = design.map(beetleFaceInWorld); // (drawn at the design's size, set in the world at BEETLE_SCALE of it: beetle-scale.js)
  beetleCache.set(key, out);
  return out;
}

/** Independent kits. Their origin is the contact plane at the rear deck socket. */
export function beetlePayloadMesh(kit) {
  const out = [];
  const alloy = [144, 155, 157], dark = [56, 65, 70], enamel = [183, 136, 70];
  if (kit === 'cargo' || kit === 'passenger' || kit === 'lab') {
    box(out, [-1.08, 1.08], [-1.13, 1.13], [0, .10], alloy, 'ext');
  }
  if (kit === 'cargo') {
    for (const y of [-.52, .52]) {
      box(out, [-.94, .83], [y - .45, y + .45], [.10, .76], enamel, 'ext');
      for (const x of [-.56, .47]) {
        box(out, [x - .035, x + .035], [y - .46, y + .46], [.16, .78], dark, 'ext');
      }
    }
  } else if (kit === 'passenger') {
    const shell = (x, width, shoulder, crown) => [
      [x, -width, .12], [x, -width, shoulder], [x, -.72 * width, crown],
      [x, .72 * width, crown], [x, width, shoulder], [x, width, .12],
    ];
    const aft = shell(-1.05, 1.04, 1.29, 1.65), fore = shell(.93, 1.08, 1.44, 1.82);
    loft(out, [aft, fore], alloy, 'ext', { caps: false, glass: (_, side) => side !== 2 && side !== 5 });
    out.push({ pts: aft, n: [-1, 0, 0], c: [77, 130, 151], kind: 'glass' });
    box(out, [.92, .94], [-1.06, 1.06], [.12, 1.44], dark, 'ext');
    for (const y of [-.49, .49]) {
      box(out, [-.72, .07], [y - .43, y + .43], [.33, .48], dark, 'ext');
      box(out, [-.76, -.66], [y - .43, y + .43], [.48, 1.12], dark, 'ext');
      box(out, [-.65, -.64], [y - .04, y + .04], [.52, 1.09], enamel, 'ext');
    }
    box(out, [-1.16, -1.05], [-.35, .35], [.05, .11], alloy, 'ext');
  } else if (kit === 'lab') {
    // Outside operator's sample drawer and a glazed instrument enclosure.
    box(out, [-1.02, .99], [-1.04, 1.04], [.10, .41], alloy, 'ext');
    box(out, [-1.06, -1.015], [-.84, .84], [.18, .36], dark, 'ext');
    box(out, [-1.13, -1.05], [-.38, .38], [.25, .29], alloy, 'ext');
    box(out, [-.83, .82], [-.88, .88], [.41, .51], dark, 'ext');
    box(out, [.78, .98], [-.96, .96], [.41, 1.34], alloy, 'ext');
    box(out, [-.79, .72], [-.95, -.90], [.50, 1.16], [65, 129, 153], 'glass');
    box(out, [-.79, .72], [.90, .95], [.50, 1.16], [65, 129, 153], 'glass');
    box(out, [-.84, -.79], [-.95, .95], [.50, 1.16], [65, 129, 153], 'glass');
    box(out, [-.84, .82], [-.95, .95], [1.16, 1.21], [65, 129, 153], 'glass');
    for (const x of [-.86, .76]) for (const y of [-.95, .95]) {
      box(out, [x - .045, x + .045], [y - .045, y + .045], [.43, 1.26], alloy, 'ext');
    }
    box(out, [-.69, -.30], [-.68, .67], [.51, .61], alloy, 'ext');
    for (const y of [-.46, -.15, .15, .46]) {
      box(out, [-.60, -.41], [y - .08, y + .08], [.59, .91], [75, 155, 149], 'glass');
      box(out, [-.60, -.41], [y - .08, y + .08], [.91, .97], enamel, 'ext');
    }
    box(out, [-.14, .63], [-.73, -.12], [.50, .82], alloy, 'ext');
    box(out, [-.06, .37], [-.64, -.22], [.82, .85], [103, 213, 198], 'lamp', false, 'roverScreen');
    box(out, [.34, .57], [.11, .63], [.50, .92], dark, 'ext');
    box(out, [.36, .69], [.14, .60], [.91, 1.01], alloy, 'ext');
    box(out, [-1.065, -1.04], [.51, .86], [.24, .34], [103, 213, 198], 'lamp', false, 'roverScreen');
  }
  return out;
}

function roverRail(out, a, b, radius, color) {
  const axis = norm(sub(b, a));
  const across = norm(cross(axis, Math.abs(axis[2]) < .85 ? [0, 0, 1] : [0, 1, 0]));
  const up = cross(axis, across);
  const ring = (p) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([u, v]) =>
    p.map((n, i) => n + radius * (u * across[i] + v * up[i])));
  loft(out, [ring(a), ring(b)], color, 'ext');
}

function beetleLamp(out, [x, y, z], group, radius) {
  const ring = (x, r) => Array.from({ length: 8 }, (_, i) => {
    const angle = i * Math.PI / 4 + Math.PI / 8;
    return [x, y + r * Math.cos(angle), z + r * Math.sin(angle)];
  });
  loft(out, [ring(x - .30, radius * .72), ring(x - .22, radius),
    ring(x + .025, radius), ring(x + .075, radius * .87)], [61, 69, 76], 'ext', { caps: false });
  out.push({ pts: ring(x - .30, radius * .72), n: [-1, 0, 0], c: [61, 69, 76], kind: 'ext' });
  const lens = ring(x, radius * .73);
  const rim = ring(x + .064, radius * .87);
  loft(out, [lens, rim], [144, 155, 157], 'ext', { caps: false });
  out.push({ pts: lens, n: [1, 0, 0], c: [238, 236, 218], kind: 'lamp', roverLamp: group });
}

export function beetleArmMesh(index, travel = 0) {
  const out = [];
  const { pivot, shockMount, side, center } = beetleWheels[index];
  const hub = beetleWheelCenter(index, travel);
  const knuckle = [hub[0], side * 1.46, hub[2]];
  const knee = [hub[0] - .19, side * 1.24, hub[2] + .17];
  const alloy = [144, 155, 157], dark = [56, 65, 70], enamel = [183, 136, 70];
  roverRail(out, pivot, knee, .102, alloy);
  roverRail(out, [pivot[0] + Math.sign(center[0] - pivot[0]) * .35, side * .75, .40], knee, .067, dark);
  roverRail(out, knee, hub, .087, alloy);
  const top = shockMount;
  const collar = top.map((value, axis) => value + (knuckle[axis] - value) * .58);
  roverRail(out, top, collar, .091, enamel);
  roverRail(out, collar, knuckle, .045, alloy);
  return out;
}

export function roverMesh(utility = 'survey', form = 'standard') {
  const fit = utility === 'worklight' ? 'worklight' : 'survey';
  const beetle = form === 'beetle';
  const key = beetle ? fit + '-beetle' : fit;
  if (roverCache.has(key)) return roverCache.get(key);
  const out = [];
  const enamel = [183, 136, 70], alloy = [144, 155, 157], dark = [56, 65, 70];
  const section = (x, width, lo, hi) => [
    [x, -width * .74, lo], [x, -width, lo + .23], [x, -width * .92, hi - .14], [x, -width * .73, hi],
    [x, width * .73, hi], [x, width * .92, hi - .14], [x, width, lo + .23], [x, width * .74, lo],
  ];
  const armor = beetle
    ? [section(-3.48, .89, -.32, .32), section(-2.60, 1.16, -.53, .43),
        section(-1.22, 1.40, -.57, .40), section(.61, 1.32, -.54, .28),
        section(2.47, .96, -.45, .11), section(3.03, .58, -.28, .07)]
    : [section(-3.18, .9, -.49, .4), section(-2.53, 1.22, -.6, .49),
        section(1.53, 1.15, -.63, .18), section(2.93, .79, -.55, .09), section(3.18, .64, -.38, -.03)];
  loft(out, armor, enamel, 'ext');
  if (beetle) {
    // Cut the belt's top plate away over the footwell and seat.
    for (const panel of [2 * 8 + 3, 3 * 8 + 3]) out[panel] = null;
    out.splice(0, out.length, ...out.filter(Boolean));
  }

  // The wide belt tapers upward to the roof. The faceted windscreen leans
  // over the nose, with side and shoulder glass wrapping back to the hatch.
  const canopy = (x, width, crown, belt) => [
    [x, -width, belt], [x, -.9 * width, crown - .25], [x, -.56 * width, crown],
    [x, .56 * width, crown], [x, .9 * width, crown - .25], [x, width, belt],
  ];
  const back = canopy(beetle ? -1.22 : -1.52, beetle ? 1.04 : 1, beetle ? 1.71 : 1.31, .36);
  const shoulder = canopy(.55, beetle ? 1.07 : 1.14, beetle ? 2.02 : 1.47, .26);
  const nose = canopy(2.47, .77, .62, .08);
  const rings = beetle ? [back, canopy(-.48, 1.13, 2.18, .35), shoulder, nose] : [back, shoulder, nose];
  const canopyStart = out.length;
  loft(out, rings, dark, 'ext', { caps: false, glass: (bay, side) => side < 5 && (bay === rings.length - 2 || side !== 2) });
  out.push({ pts: nose, n: [1, 0, 0], c: [77, 130, 151], kind: 'glass' });
  if (beetle) {
    // Ring lofts normally close the bottom between the two sill edges.
    // This canopy needs an open underside for boarding.
    for (let i = rings.length - 2; i >= 0; i--) out.splice(canopyStart + i * 6 + 5, 1);
    for (let i = canopyStart; i < out.length; i++) out[i].tag = 'beetleCanopy';
    out.push({ pts: back, n: [-1, 0, 0], c: dark, kind: 'ext' });
    box(out, [-1.24, -.99], [-.91, .91], [.22, .36], alloy, 'ext');
    box(out, [-3.45, -1.22], [-1.16, 1.16], [.41, .50], dark, 'ext');
    for (const side of [-1, 1]) {
      const y = side * .82;
      box(out, [-3.40, -1.26], [y - .035, y + .035], [.50, .54], alloy, 'ext');
      for (const x of [-3.22, -1.47]) box(out, [x - .06, x + .06], [y - .065, y + .065], [.51, .54], enamel, 'ext');
    }
  } else loft(out, [section(-2.62, .85, .37, .88), section(-1.52, 1, .36, 1.31)], dark, 'ext');
  const rail = (a, b, radius, color) => roverRail(out, a, b, radius, color);
  const frameStart = out.length;
  for (const band of rings) for (let i = 0; i < band.length - 1; i++) rail(band[i], band[i + 1], .035, alloy);
  for (const i of [0, 2, 3, 5]) for (let j = 0; j < rings.length - 1; j++) {
    rail(rings[j][i], rings[j + 1][i], j === rings.length - 2 ? .027 : .035, dark);
  }
  if (beetle) {
    for (const [x,y,z] of beetleLampGroups.floods.lenses) {
      rail([.55,y,2.00], [x-.19,y,z-.91], .058, alloy);
      beetleLamp(out,[x,y,z-.85],'floods',.125);
    }
    for (let i = frameStart; i < out.length; i++) out[i].tag = 'beetleCanopy';
    // Structural core under the floor and behind the bulkhead.
    box(out, [-3.26, -1.22], [-.78, .78], [-.35, .37], dark, 'ext');
    box(out, [-1.20, 1.85], [-.77, .77], [-.48, -.30], alloy, 'ext');
    box(out, [1.85, 2.24], [-.65, .65], [-.36, -.30], alloy, 'ext');
    for (const side of [-1,1]) {
      const y = (lo,hi) => side < 0 ? [-hi,-lo] : [lo,hi];
      box(out, [-1.21,.61], y(.76,.96), [-.32,.26], dark, 'ext');
      box(out, [.61,1.85], y(.75,.87), [-.32,.17], dark, 'ext');
    }
    // Jack plates enclose the inner pivots; the outer lips stop short of the tires.
    for (const { center, pivot, shockMount, side } of beetleWheels) {
      const [x] = center;
      const y = (lo,hi) => side < 0 ? [-hi,-lo] : [lo,hi];
      box(out, [pivot[0]-.18,pivot[0]+.18], y(.52,1.03), [pivot[2]-.96,pivot[2]-.74], alloy, 'ext');
      box(out, [shockMount[0]-.23,shockMount[0]+.23], y(.67,1.17), [-.27,-.05], dark, 'ext');
      loft(out, [
        [[x-.38,side*.85,-.26],[x-.38,side*.85,-.04],[x-.38,side*1.30,-.04],[x-.38,side*1.25,-.16]],
        [[x+.38,side*.85,-.26],[x+.38,side*.85,-.04],[x+.38,side*1.30,-.04],[x+.38,side*1.25,-.16]],
      ], enamel, 'ext');
    }
    // Driver bucket, rails, cushions, harness and headrest.
    for (const y of [-.43, .43]) box(out, [-1.04, -.23], [y - .045, y + .045], [-.30, -.05], alloy, 'ext');
    loft(out, [
      [[-1.02, -.54, .02], [-1.02, -.55, .14], [-1.02, .55, .14], [-1.02, .54, .02]],
      [[-.12, -.48, .02], [-.12, -.46, .15], [-.12, .46, .15], [-.12, .48, .02]],
    ], [65, 78, 89], 'ext');
    for (const y of [-.47, .47]) {
      rail([-.96, y, .20], [-.17, y * .93, .21], .075, dark);
      rail([-.91, y, .17], [-1.08, y * .9, 1.18], .084, dark);
      rail([-.85, y * .66, .32], [-.99, y * .52, 1.16], .036, enamel);
    }
    box(out, [-1.12, -.93], [-.43, .43], [.17, 1.17], dark, 'ext', false, 'roverUpholstery');
    box(out, [-1.16, -.91], [-.30, .30], [1.17, 1.43], dark, 'ext', false, 'roverUpholstery');
    // A low brow and compact instruments leave the footwell clear.
    box(out, [.94, 1.62], [-.79, .79], [.47, .64], dark, 'ext');
    for (const y of [-.73, .73]) {
      rail([1.51, y, -.31], [1.36, y, .50], .082, alloy);
      box(out, [1.35, 1.62], [y - .10, y + .10], [-.305, -.24], dark, 'ext');
    }
    box(out, [.96, 1.34], [-.35, .35], [.64, .77], alloy, 'ext');
    box(out, [.99, 1.30], [-.30, .30], [.77, .79], [103, 213, 198], 'lamp', false, 'roverScreen');
    for (const y of [-.55, .55]) {
      box(out, [.99, 1.29], [y - .14, y + .14], [.64, .66], [103, 213, 198], 'lamp', false, 'roverScreen');
      box(out, [1.23, 1.36], [y * .54 - .10, y * .54 + .10], [-.24, -.08], alloy, 'ext');
      box(out, [1.27, 1.35], [y * .54 - .039, y * .54 + .039], [-.30, -.19], dark, 'ext');
    }
    const wheel = Array.from({ length: 12 }, (_, i) => {
      const a = i * Math.PI / 6;
      return [.39, .34 * Math.cos(a), .72 + .34 * Math.sin(a)];
    });
    for (let i = 0; i < wheel.length; i++) rail(wheel[i], wheel[(i + 1) % wheel.length], .039, alloy);
    for (const i of [1, 5, 9]) rail([.39, 0, .72], wheel[i], .025, dark);
    rail([.39, 0, .72], [.99, 0, .56], .073, dark);
    const { centerX, centerY, halfLength, top } = beetleStep;
    for (const side of [-1, 1]) {
      const y = side * centerY;
      box(out, [centerX - halfLength, centerX + halfLength], [y - .10, y + .10], [top - .09, top], alloy, 'ext');
      for (const x of [centerX - .20, centerX + .20]) {
        rail([x, side * .84, -.32], [x, y, top - .03], .055, dark);
        rail([x, side * 1.05, -.43], [x, y, top - .03], .039, alloy);
      }
    }
  }

  // Three independent wheel stations per side, with trailing arms and
  // shorter links above. Tread segments belong to the animated wheel group.
  const gearStart = out.length;
  const stance = beetle ? beetleRoverStance : { axles: [-2.4, -.35, 2.35], halfTrack: 1.54, axleHeight: -.66 };
  for (const x of stance.axles) for (const side of [-1, 1]) {
    const center = [x, side * stance.halfTrack, stance.axleHeight];
    if (beetle) {
      const index = beetleWheels.findIndex((wheel) => wheel.center[0] === x && wheel.side === side);
      out.push(...beetleArmMesh(index).map((face) => ({ ...face, tag: 'beetleArm' })));
    } else {
      rail([x - .37, side * .89, -.22], center, .09, alloy);
      rail([x + .28, side * .94, -.27], center, .065, dark);
      rail([x - .09, side * 1.08, .02], [x, side * 1.39, -.55], .06, enamel);
    }
    const mid = stance.axles[1], wheel = { center, steer: x > 0, dx: x - mid, side, halfTrack: stance.halfTrack, L: stance.axles[2] - mid }; // (its place for six-wheel steering: beetle-suspension.js wheelAngle)
    for (const face of roverWheelMesh(center, side)) out.push({ ...face, wheel });
  }
  const gearEnd = out.length;

  for (const side of [-1, 1]) {
    const y = side * (beetle ? .46 : .64);
    if (!beetle) box(out, [2.88, 3.04], [y - .13, y + .13], [-.15, -.03], [242, 235, 202], 'lamp', false, 'roverHeadlight');
    box(out, beetle ? [-3.53, -3.47] : [-3.22, -3.17], [y - .14, y + .14], [.13, .25], [235, 73, 40], 'lamp');
  }
  if (beetle) for (const [x,y,z] of beetleLampGroups.headlights.lenses) {
    rail([x-.54,y*.84,-.19],[x-.18,y,z-.94],.065,alloy);
    beetleLamp(out,[x,y,z-.85],'headlights',.119);
  }
  box(out, beetle ? [-3.56, -3.47] : [-3.24, -3.14], [-.12, .12], beetle ? [-.21, -.09] : [.24, .35], dark, 'ext'); // rear camera housing (the Beetle's 1.1-1.2 m over the ground: its origin rides 1.3 m up)
  if (beetle) {
    // Fixed utility hardpoint beside the aft canopy hinge, clear of the opening arc.
    rail([-1.09, 1.03, .30], [-1.09, 1.26, .81], .085, alloy);
    box(out, [-1.27, -.91], [1.14, 1.39], [.81, .90], alloy, 'ext');
    if (fit === 'worklight') {
      box(out, [-1.19, -.87], [1.14, 1.39], [.90, 1.14], dark, 'ext');
      box(out, [-.87, -.84], [1.17, 1.36], [.93, 1.10], [244, 221, 160], 'lamp', false, 'roverHeadlight');
    } else {
      rail([-1.10, 1.28, .90], [-1.16, 1.33, 1.71], .06, dark);
      rail([-1.16, 1.33, 1.71], [-1.49, 1.38, 1.96], .035, alloy);
      box(out, [-1.21, -1.11], [1.28, 1.38], [1.69, 1.77], [100, 225, 198], 'lamp');
    }
  } else if (fit === 'worklight') {
    box(out, [-1.43, -.74], [-.42, .42], [1.34, 1.48], alloy, 'ext');
    rail([-1.06, 0, 1.45], [-1.06, 0, 1.76], .10, dark);
    box(out, [-1.28, -.87], [-.39, .39], [1.73, 1.94], dark, 'ext');
    box(out, [-.87, -.84], [-.33, .33], [1.76, 1.90], [244, 221, 160], 'lamp', false, 'roverHeadlight');
  } else {
    box(out, [-1.43, -.74], [-.42, .42], [1.34, 1.48], alloy, 'ext');
    rail([-1.09, 0, 1.45], [-1.22, 0, 1.78], .055, dark);
    box(out, [-1.44, -.99], [-.4, .4], [1.76, 1.84], alloy, 'ext');
    rail([-1.32, -.26, 1.80], [-1.74, -.26, 2.14], .018, alloy);
    rail([-1.32, .26, 1.80], [-1.74, .26, 2.14], .018, alloy);
    box(out, [-1.25, -1.12], [-.08, .08], [1.84, 1.89], [100, 225, 198], 'lamp');
  }
  if (beetle) for (let i = 0; i < out.length; i++) {
    if (i >= gearStart && i < gearEnd) continue;
    out[i] = { ...out[i], pts: out[i].pts.map(([x, y, z]) => [x, y, z + .85]) };
  }
  roverCache.set(key, out);
  return out;
}

// ───────── a visiting ship, by class: a lofted wedge, a lit canopy, engines that glow ─────────
const npcCache = new Map();
export function npcMesh(cls) {
  if (cls.id === 'kestrel' || cls.id === 'courser' || cls.id === 'linnet' || hullOf(cls.id)) return shipTypeMesh(cls.id); // the shipyard's own ships, flown by others
  let out = npcCache.get(cls.id);
  if (out) return out;
  out = [];
  const L = cls.len, w = cls.wid / 2, h = cls.hgt / 2;
  const ring = (x, ww, hh, dz) => [[x, -ww, dz], [x, -ww * 0.45, dz + hh], [x, ww * 0.45, dz + hh], [x, ww, dz], [x, ww * 0.55, dz - hh * 0.6], [x, -ww * 0.55, dz - hh * 0.6]];
  loft(out, [ring(-L / 2, w * 0.9, h * 0.9, 0), ring(-L / 6, w, h, h * 0.1), ring(L / 4, w * 0.65, h * 0.8, 0), ring(L / 2, Math.max(1.5, w * 0.12), Math.max(1, h * 0.12), -h * 0.15)], cls.tint, 'ext', { glass: (k, i) => k === 2 && (i === 1 || i === 2) });
  for (const y of [-w * 0.45, w * 0.45]) out.push({ pts: [[-L / 2 - 0.5, y - w * 0.22, -h * 0.4], [-L / 2 - 0.5, y - w * 0.22, h * 0.4], [-L / 2 - 0.5, y + w * 0.22, h * 0.4], [-L / 2 - 0.5, y + w * 0.22, -h * 0.4]], n: [-1, 0, 0], c: [140, 190, 255], kind: 'lamp', tag: 'thrust' });
  out.push({ pts: [[-L / 6, -w - 0.3, 0], [-L / 6 + 4, -w - 0.3, 0], [-L / 6 + 4, -w - 0.3, 2], [-L / 6, -w - 0.3, 2]], n: [0, -1, 0], c: [255, 70, 60], kind: 'lamp', tag: 'nav' });
  out.push({ pts: [[-L / 6, w + 0.3, 0], [-L / 6, w + 0.3, 2], [-L / 6 + 4, w + 0.3, 2], [-L / 6 + 4, w + 0.3, 0]], n: [0, 1, 0], c: [80, 255, 130], kind: 'lamp', tag: 'nav' });
  npcCache.set(cls.id, out);
  return out;
}

// ───────── the ships a shipyard sells (and you see about the stations) ─────────
// In their own frame (m): x fore, y starboard, z up, from the middle of the ship.
const shipCache = new Map();
/** A hull section: six points round x, w half-wide, top and bottom heights, a little offset in z. */
const sect = (x, w, top, bot, dz = 0, sh = 0.55) => [[x, -w, dz], [x, -w * sh, top], [x, w * sh, top], [x, w, dz], [x, w * 0.6, bot], [x, -w * 0.6, bot]];
/** Thruster glow on a nozzle's back face, and a nav light each side. */
function engines(out, x, ys, hw, hh, z = 0) {
  for (const y of ys) {
    box(out, [x - 1.6, x], [y - hw, y + hw], [z - hh, z + hh], [60, 62, 70], 'ext');
    out.push({ pts: [[x - 1.65, y - hw * 0.8, z - hh * 0.8], [x - 1.65, y - hw * 0.8, z + hh * 0.8], [x - 1.65, y + hw * 0.8, z + hh * 0.8], [x - 1.65, y + hw * 0.8, z - hh * 0.8]], n: [-1, 0, 0], c: [140, 190, 255], kind: 'lamp', tag: 'thrust' });
  }
}
function navLights(out, x, w, z) {
  out.push({ pts: [[x, -w - 0.2, z], [x + 2, -w - 0.2, z], [x + 2, -w - 0.2, z + 1], [x, -w - 0.2, z + 1]], n: [0, -1, 0], c: [255, 70, 60], kind: 'lamp', tag: 'nav' });
  out.push({ pts: [[x, w + 0.2, z], [x, w + 0.2, z + 1], [x + 2, w + 0.2, z + 1], [x + 2, w + 0.2, z]], n: [0, 1, 0], c: [80, 255, 130], kind: 'lamp', tag: 'nav' });
}
/** The Kestrel: a compact armored fighter, broad shoulder pods, two big cannons riding on top, twin engines. ~38 m long. */
/**
 * Landing gear: a strut and a pad at each point ([x, y], m), from under the hull (top) down to the feet (the ground,
 * as the ship's clearance has it). Each face is marked gear, so the gear stows (isn't drawn) with it up.
 */
function gearLegs(out, legs, top, feet, w = 0.5) {
  const n = out.length;
  for (const [x, y] of legs) {
    box(out, [x - w / 2, x + w / 2], [y - w / 2, y + w / 2], [feet + 0.25, top], [150, 152, 158], 'ext');
    box(out, [x - w * 1.4, x + w * 1.4], [y - w * 1.2, y + w * 1.2], [feet, feet + 0.25], [110, 112, 120], 'ext');
  }
  for (let i = n; i < out.length; i++) out[i].gear = true;
}
export function kestrelMesh() {
  if (shipCache.has('kestrel')) return shipCache.get('kestrel');
  const out = [], hull = [92, 96, 106], dark = [62, 64, 72], red = [150, 52, 46];
  loft(out, [sect(-19, 8.5, 3.6, -3), sect(-8, 12.5, 5.2, -3.6), sect(5, 11, 5.6, -3.2, 0.3), sect(13, 6.5, 4.2, -2.4, 0.2), sect(19, 2.4, 1.6, -1, -0.2)], hull, 'ext', { glass: (k, i) => k === 2 && i === 1 });
  // the shoulders: armored pods out each side, red-striped
  for (const s of [-1, 1]) {
    box(out, [-13, 8], s < 0 ? [-17, -11.5] : [11.5, 17], [-2.2, 2.4], hull, 'ext');
    box(out, [-12, 7], s < 0 ? [-17.05, -16.2] : [16.2, 17.05], [0.8, 1.6], red, 'ext');
    // a big cannon on top of each shoulder, its muzzle at the hardpoint
    box(out, [-4, 9], s < 0 ? [-9.2, -5.8] : [5.8, 9.2], [2.4, 4.4], dark, 'ext');
    box(out, [9, 17], s < 0 ? [-8, -7] : [7, 8], [2.9, 3.9], [44, 46, 52], 'ext');
  }
  engines(out, -19, [-4.5, 4.5], 2.6, 2.2, 0.2);
  navLights(out, -2, 17, 0.6);
  gearLegs(out, [[10, 0], [-8, -5], [-8, 5]], -3.0, -4.0, 0.6);
  shipCache.set('kestrel', out);
  return out;
}
/** The Courser: a wide, low wedge, a three-pane windscreen, guns at the wing roots and the chin, three engines. ~28 m long, ~38 wide. */
export function courserMesh() {
  if (shipCache.has('courser')) return shipCache.get('courser');
  const out = [], hull = [196, 188, 164], dark = [70, 72, 80], blue = [70, 110, 170];
  loft(out, [sect(-14, 19, 2.6, -2.4, 0, 0.42), sect(-6, 16.5, 4, -3, 0, 0.45), sect(3, 10.5, 4.2, -2.6, 0, 0.5), sect(9.5, 5.2, 3, -1.8, 0, 0.55), sect(14, 1.4, 1, -0.6, -0.1)], hull, 'ext', { glass: (k, i) => k === 2 && i === 1 });
  // a blue stripe down each flank, the gun pods at the wing roots and under the chin
  for (const s of [-1, 1]) {
    box(out, [-12, 2], s < 0 ? [-17.2, -15] : [15, 17.2], [0.2, 0.9], blue, 'ext');
    box(out, [3, 9], s < 0 ? [-10, -8] : [8, 10], [-0.4, 1.2], dark, 'ext');
    box(out, [8, 13], s < 0 ? [-3.8, -2.6] : [2.6, 3.8], [-1.6, -0.6], dark, 'ext');
  }
  engines(out, -14, [-7, 0, 7], 2.2, 1.6, 0);
  navLights(out, -9, 19, 0);
  gearLegs(out, [[8, 0], [-8, -6], [-8, 6]], -2.3, -4.0, 0.6);
  shipCache.set('courser', out);
  return out;
}
/** The Linnet: a small dart, short swept wings with a gun under each, one engine, a bubble of a canopy. ~18 m long. */
export function linnetMesh() {
  if (shipCache.has('linnet')) return shipCache.get('linnet');
  const out = [], hull = [176, 156, 100], dark = [64, 66, 74], green = [60, 120, 92];
  loft(out, [sect(-9, 4.6, 2, -1.6), sect(-3, 6, 2.8, -1.8), sect(3, 4.4, 2.6, -1.4, 0.2), sect(9, 0.9, 0.8, -0.5, -0.1)], hull, 'ext', { glass: (k, i) => k === 2 && i === 1 });
  for (const s of [-1, 1]) {
    box(out, [-7, 0.5], s < 0 ? [-8.2, -5.6] : [5.6, 8.2], [-0.6, 0.3], hull, 'ext'); // the wing
    box(out, [-6.5, -0.5], s < 0 ? [-8.25, -7.6] : [7.6, 8.25], [-0.2, 0.35], green, 'ext'); // its tip stripe
    box(out, [4, 8.6], s < 0 ? [-3, -2.2] : [2.2, 3], [-0.9, -0.1], dark, 'ext'); // a small gun, under the wing root
  }
  engines(out, -9, [0], 2.4, 1.3, 0.1);
  navLights(out, -4, 8.2, 0);
  gearLegs(out, [[5, 0], [-5, -2.2], [-5, 2.2]], -1.3, -2.85, 0.35);
  shipCache.set('linnet', out);
  return out;
}
/** A shipyard ship's mesh by its type (a built hull's with what's on its utility mounts: fit, the outfit). */
export const shipTypeMesh = (id, fit) => (hullOf(id) ? hullOf(id).hullMesh(fit) : id === 'kestrel' ? kestrelMesh() : id === 'courser' ? courserMesh() : id === 'linnet' ? linnetMesh() : null);

// ───────── a settlement: a row of pads, domes, habitat blocks, a control tower ─────────
let baseCache = null;
/** In the settlement's own frame (m): x along its north, y across, z up; the pads at x −180. */
export function baseMesh() {
  if (baseCache) return baseCache;
  const out = [];
  const z0 = 0.3;
  // the apron: a big plate the pads sit on
  out.push({ pts: [[-300, -470, z0 - 0.2], [-60, -470, z0 - 0.2], [-60, 470, z0 - 0.2], [-300, 470, z0 - 0.2]], n: [0, 0, 1], c: [92, 94, 100], kind: 'ext' });
  [330, 110, -110, -330].forEach((py, i) => { // (y is west: pad 1 at the west end, so seen from the south with north up the pads read 1 2 3 4, left to right)
    const n = 16, px = -180, r = 90;
    const ringAt = (rr, zz) => Array.from({ length: n }, (_, k) => { const a = (k / n) * Math.PI * 2; return [px + rr * Math.cos(a), py + rr * Math.sin(a), zz]; });
    const outer = ringAt(r, z0), inner = ringAt(r - 8, z0);
    for (let k = 0; k < n; k++) { const j = (k + 1) % n; out.push({ pts: [outer[k], outer[j], inner[j], inner[k]], n: [0, 0, 1], c: [200, 160, 60], kind: 'ext', tag: 'padring', pad: i + 1 }); }
    out.push({ pts: ringAt(r - 8, z0), n: [0, 0, 1], c: [66, 68, 76], kind: 'ext' });
    for (let k = 0; k < n; k += 2) { const q = outer[k]; out.push({ pts: [[q[0] - 2, q[1] - 2, z0 + 0.3], [q[0] + 2, q[1] - 2, z0 + 0.3], [q[0] + 2, q[1] + 2, z0 + 0.3], [q[0] - 2, q[1] + 2, z0 + 0.3]], n: [0, 0, 1], c: [255, 170, 60], kind: 'lamp', tag: 'padlight', pad: i + 1, i: k }); }
    const g = GLYPHS[String(i + 1)], cell = 8;
    for (let q = 0; q < 15; q++) if (g[q] === '1') {
      const col = q % 3, row = Math.floor(q / 3), y0 = py + 12 - col * cell, x0 = px + 20 - row * cell;
      out.push({ pts: [[x0 - cell, y0, z0 + 0.2], [x0, y0, z0 + 0.2], [x0, y0 - cell, z0 + 0.2], [x0 - cell, y0 - cell, z0 + 0.2]], n: [0, 0, 1], c: [230, 230, 220], kind: 'ext' });
    }
  });
  // domes: eight-sided, in rings to a cap, each with a lit band of windows
  for (const [cx, cy, R0, H0] of [[150, -260, 70, 45], [210, 0, 90, 60], [150, 260, 70, 45]]) {
    const rings = [0, 0.35, 0.65, 0.88, 1].map((k) => { const a = (k * Math.PI) / 2; return Array.from({ length: 10 }, (_, j) => { const b = (j / 10) * Math.PI * 2; return [cx + R0 * Math.cos(a) * Math.cos(b), cy + R0 * Math.cos(a) * Math.sin(b), z0 + H0 * Math.sin(a)]; }); });
    loft(out, rings, [176, 180, 186], 'ext', { caps: false });
    for (let j = 0; j < 10; j++) { const b = ((j + 0.5) / 10) * Math.PI * 2, rr = R0 * 1.004; out.push({ pts: [[cx + rr * Math.cos(b - 0.12), cy + rr * Math.sin(b - 0.12), z0 + 6], [cx + rr * Math.cos(b + 0.12), cy + rr * Math.sin(b + 0.12), z0 + 6], [cx + rr * Math.cos(b + 0.12), cy + rr * Math.sin(b + 0.12), z0 + 10], [cx + rr * Math.cos(b - 0.12), cy + rr * Math.sin(b - 0.12), z0 + 10]], n: [Math.cos(b), Math.sin(b), 0], c: [255, 214, 150], kind: 'lamp' }); }
  }
  // habitat blocks and tanks between them
  for (const [x0, x1, y0, y1, h] of [[60, 120, -170, -90, 16], [60, 120, 90, 170, 16], [260, 330, -120, -40, 22], [260, 330, 40, 120, 22]]) {
    box(out, [x0, x1], [y0, y1], [z0, z0 + h], [150, 146, 136], 'ext');
    out.push({ pts: [[x0 - 0.3, y0 + 6, z0 + h * 0.5], [x0 - 0.3, y1 - 6, z0 + h * 0.5], [x0 - 0.3, y1 - 6, z0 + h * 0.5 + 3], [x0 - 0.3, y0 + 6, z0 + h * 0.5 + 3]], n: [-1, 0, 0], c: [255, 214, 150], kind: 'lamp' });
  }
  for (const y of [-400, -380]) box(out, [240, 262], [y, y + 16], [z0, z0 + 30], [120, 128, 136], 'ext');
  // the tower: a shaft, a glazed cab, a beacon
  box(out, [0, 18], [-9, 9], [z0, z0 + 70], [140, 142, 150], 'ext');
  box(out, [-6, 24], [-15, 15], [z0 + 70, z0 + 82], [80, 130, 160], 'glass');
  box(out, [-7, 25], [-16, 16], [z0 + 82, z0 + 84], [120, 122, 130], 'ext');
  box(out, [7, 11], [-2, 2], [z0 + 84, z0 + 92], [255, 80, 70], 'lamp', false, 'beacon');
  // lights along the apron's edge
  for (let y = -460; y <= 460; y += 40) for (const x of [-300, -60]) out.push({ pts: [[x - 1.5, y - 1.5, z0 + 0.4], [x + 1.5, y - 1.5, z0 + 0.4], [x + 1.5, y + 1.5, z0 + 0.4], [x - 1.5, y + 1.5, z0 + 0.4]], n: [0, 0, 1], c: [120, 200, 255], kind: 'lamp' });
  baseCache = out;
  return out;
}

// ───────── a cargo canister, its beacon blinking; a ground marker for a core sample ─────────
let canCache = null, markCache = null;
export function canisterMesh() {
  if (canCache) return canCache;
  canCache = [];
  box(canCache, [-2.2, 2.2], [-1.3, 1.3], [-1.3, 1.3], [200, 150, 60], 'ext');
  for (const x of [-1.2, 0, 1.2]) box(canCache, [x - 0.15, x + 0.15], [-1.4, 1.4], [-1.4, 1.4], [70, 70, 76], 'ext');
  box(canCache, [-0.5, 0.5], [-0.5, 0.5], [1.3, 2.1], [255, 120, 70], 'lamp', false, 'beacon');
  return canCache;
}
export function markerMesh() {
  if (markCache) return markCache;
  markCache = [];
  box(markCache, [-0.4, 0.4], [-0.4, 0.4], [0, 14], [200, 200, 205], 'ext');
  box(markCache, [-1, 1], [-1, 1], [14, 16], [120, 255, 160], 'lamp', false, 'beacon');
  const n = 16;
  for (let k = 0; k < n; k += 2) { const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2; markCache.push({ pts: [[30 * Math.cos(a), 30 * Math.sin(a), 0.3], [30 * Math.cos(b), 30 * Math.sin(b), 0.3], [27 * Math.cos(b), 27 * Math.sin(b), 0.3], [27 * Math.cos(a), 27 * Math.sin(a), 0.3]], n: [0, 0, 1], c: [120, 255, 160], kind: 'lamp' }); }
  return markCache;
}

// ───────── a settler in a suit, out on a settlement's apron: four steps of a stride ─────────
const settlerCache = new Map();
/** A prism between a top and a bottom quad (each four corners, the same way round), its faces turned out. */
function prism(out, top, bot, c, kind = 'ext') {
  const mid = [0, 1, 2].map((i) => (top.reduce((a, p) => a + p[i], 0) + bot.reduce((a, p) => a + p[i], 0)) / 8);
  const quadOut = (pts) => {
    const a = pts[0], b = pts[1], d = pts[3];
    let n = [(b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])];
    const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
    const cx = pts.reduce((q, p) => q + p[0], 0) / 4 - mid[0], cy = pts.reduce((q, p) => q + p[1], 0) / 4 - mid[1], cz = pts.reduce((q, p) => q + p[2], 0) / 4 - mid[2];
    if (n[0] * cx + n[1] * cy + n[2] * cz < 0) { n = n.map((v) => -v); pts = pts.slice().reverse(); }
    out.push({ pts, n, c, kind });
  };
  quadOut(top); quadOut(bot);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quadOut([top[i], top[j], bot[j], bot[i]]); }
}
/** A suited figure (m: x fore, y to the side, z up, its feet at 0), mid-stride by frame (0..3: standing, a leg forward, together, the other). */
export function settlerMesh(suit = [220, 220, 214], frame = 0) {
  const key = `${suit.join(',')}:${frame}`;
  if (settlerCache.has(key)) return settlerCache.get(key);
  const out = [], dark = suit.map((v) => Math.round(v * 0.62)), sw = [0, 1, 0, -1][frame % 4] * 0.32;
  const sq = (x, y, z, hx, hy) => [[x - hx, y - hy, z], [x + hx, y - hy, z], [x + hx, y + hy, z], [x - hx, y + hy, z]];
  // the legs, swinging from the hip, and the arms the other way
  for (const [s, k] of [[-1, 1], [1, -1]]) {
    prism(out, sq(0, s * 0.12, 0.92, 0.08, 0.07), sq(sw * k, s * 0.12, 0, 0.09, 0.07), dark);
    prism(out, sq(0, s * 0.31, 1.46, 0.06, 0.06), sq(-sw * k * 0.6, s * 0.33, 0.95, 0.06, 0.06), suit);
  }
  box(out, [-0.14, 0.14], [-0.25, 0.25], [0.9, 1.5], suit, 'ext'); // the body
  box(out, [-0.34, -0.14], [-0.19, 0.19], [1.0, 1.46], dark, 'ext'); // the pack
  box(out, [-0.13, 0.15], [-0.14, 0.14], [1.52, 1.84], suit.map((v) => Math.min(255, v + 18)), 'ext'); // the helmet
  out.push({ pts: [[0.152, -0.1, 1.6], [0.152, 0.1, 1.6], [0.152, 0.1, 1.76], [0.152, -0.1, 1.76]], n: [1, 0, 0], c: [60, 110, 140], kind: 'glass' }); // its visor
  out.push({ pts: [[-0.12, -0.03, 1.84], [-0.12, 0.03, 1.84], [-0.12, 0.03, 2.05], [-0.12, -0.03, 2.05]], n: [-1, 0, 0], c: [255, 120, 70], kind: 'lamp', tag: 'beacon' }); // a beacon on a whip
  settlerCache.set(key, out);
  return out;
}

export { box, loft, face };
