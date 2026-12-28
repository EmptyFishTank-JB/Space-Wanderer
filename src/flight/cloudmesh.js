// GAS GIANT CLOUD RACING: the course's models (docs/cloud-racing/), polygons as models.js's ({ pts, n, c, kind: 'ext' | 'lamp', tag }), in m, in the pixel style:
// flat-shaded facets with painted bands and a few lamps that glow. Each model's frame: x through the gate (its way), z up, y = z × x (the game's u = f × r).
// - a gate: a ring of twenty box-section segments, banded hazard amber and charcoal (the start gate checkered), a lamp on every other segment's face and a
//   strip of lamp round its inside, colored by its state (the next gate cyan, the later ones amber, the ones taken a dim green); hung on cables to the pad
//   platforms, the funnel, or its own drogue: a small banded gasbag with two fan pods and a red light;
// - a strike cell's charge: thin filaments of lamp up its column that brighten as the cell charges (three steps);
// - a stream marker: a lit chevron pointing downwind, set along each ribbon of fast air.
// Pure: no DOM. Meshes are kept (one array per shape), so the card bakes each once.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mean = (pts) => pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length], [0, 0, 0]);

/** The paint and the lamps. */
export const PAINT = { amber: [222, 164, 48], char: [52, 54, 60], white: [214, 212, 204], red: [196, 60, 48], cable: [44, 46, 50], bag: [206, 200, 188], band: [214, 120, 44], pod: [92, 96, 104] };
/** A gate's lamp color by its state. */
export const LAMP = { next: [110, 225, 255], later: [255, 186, 72], done: [96, 200, 130], start: [255, 240, 220] };
/** A strike cell's charge colors, dim to bright. */
export const CHARGE = [[96, 110, 210], [150, 170, 255], [225, 232, 255]];

function poly(out, pts, c, kind = 'ext', from = null, tag) {
  let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
  if (from && dot(n, sub(mean(pts), from)) < 0) n = n.map((v) => -v);
  out.push(tag ? { pts, n, c, kind, tag } : { pts, n, c, kind });
}
/** A strip from a to b, w wide, facing `face` (both sides drawn: n null). */
function strip(out, a, b, w, face, c, kind = 'ext', tag) {
  const d = norm(sub(b, a)), s = norm(cross(d, face)), h = [s[0] * w / 2, s[1] * w / 2, s[2] * w / 2];
  const q = { pts: [sub(a, h), [a[0] + h[0], a[1] + h[1], a[2] + h[2]], [b[0] + h[0], b[1] + h[1], b[2] + h[2]], sub(b, h)], n: null, c, kind };
  if (tag) q.tag = tag;
  out.push(q);
}

const SEG = 20;
/**
 * A gate's polygons: the ring (inner radius R, m) in its y-z plane, its lamps in the state's color, its cables to `anchors` (points in the gate's own frame, m) and, for a drogue,
 * the gasbag over it. o: { R, state ('next' | 'later' | 'done'), start (the start gate's checker), hang ('arms' | 'funnel' | 'drogue'), anchors }.
 */
export function gateMesh(o) {
  const R = o.R, w = R * 0.085, d = R * 0.06, out = [], lamp = o.start && o.state !== 'done' ? LAMP.start : LAMP[o.state] || LAMP.later, dim = o.state === 'done';
  const at = (a, r, x) => [x, Math.cos(a) * r, Math.sin(a) * r];
  for (let i = 0; i < SEG; i++) {
    const a0 = (i / SEG) * Math.PI * 2, a1 = ((i + 1) / SEG) * Math.PI * 2;
    const band = o.start ? (i % 2 ? PAINT.white : PAINT.char) : (i >> 1) % 2 ? PAINT.amber : PAINT.char;
    const i0 = at(a0, R, -d), i1 = at(a1, R, -d), j0 = at(a0, R, d), j1 = at(a1, R, d), o0 = at(a0, R + w, -d), o1 = at(a1, R + w, -d), p0 = at(a0, R + w, d), p1 = at(a1, R + w, d);
    const mid = at((a0 + a1) / 2, R + w / 2, 0);
    poly(out, [i0, i1, j1, j0], PAINT.char, 'ext', mid); // (inside face: dark, its lamp strip over it)
    poly(out, [o0, p0, p1, o1], band, 'ext', mid); // (outside)
    poly(out, [i0, o0, o1, i1], band, 'ext', mid); // (front: the face you fly at)
    poly(out, [j0, j1, p1, p0], band, 'ext', mid); // (back)
    // a lamp on every other segment's front and back faces, and the strip round the inside
    if (i % 2 === 0) {
      const am = (a0 + a1) / 2, s = 0.22;
      for (const x of [-d - 0.3, d + 0.3]) poly(out, [at(am - s / SEG * 6, R + w * 0.25, x), at(am + s / SEG * 6, R + w * 0.25, x), at(am + s / SEG * 6, R + w * 0.75, x), at(am - s / SEG * 6, R + w * 0.75, x)], dim ? [60, 90, 70] : lamp, 'lamp', [0, 0, 0], dim ? undefined : 'glow');
    }
    poly(out, [at(a0, R - 0.4, -d * 0.35), at(a1, R - 0.4, -d * 0.35), at(a1, R - 0.4, d * 0.35), at(a0, R - 0.4, d * 0.35)], dim ? [48, 70, 56] : lamp, 'lamp', [0, 0, 0], dim ? undefined : 'glow');
  }
  // cables: from two points on the ring's top half to the anchors (a drogue's: both to its keel)
  const top = R + w;
  const ends = o.hang === 'drogue' ? [[0, -top * 0.7, top * 0.7], [0, top * 0.7, top * 0.7]] : [[0, -top * 0.82, top * 0.57], [0, top * 0.82, top * 0.57]];
  const anchors = o.hang === 'drogue' ? [[0, 0, top + 200], [0, 0, top + 200]] : o.anchors && o.anchors.length >= 2 ? o.anchors : [[0, -top, top + 300], [0, top, top + 300]];
  const byY = anchors.length >= 2 ? anchors.slice().sort((a, b) => a[1] - b[1]) : anchors;
  ends.forEach((e, k) => { const A = byY[k] || byY[0]; strip(out, e, A, 2.2, [1, 0, 0], PAINT.cable); strip(out, e, A, 2.2, [0, 0, 1], PAINT.cable); });
  if (o.hang === 'drogue') bag(out, [0, 0, top + 200]);
  return out;
}
/** A drogue's gasbag: a banded ellipsoid (keel at `at`), its two fan pods and a red light. */
function bag(out, at) {
  const L = 96, Rb = 44, NU = 10, NV = 6, cz = at[2] + Rb;
  const P = (u, v) => { const a = (u / NU) * Math.PI * 2, b = (v / NV) * Math.PI - Math.PI / 2; return [Math.sin(b) * L, Math.cos(b) * Math.cos(a) * Rb, cz + Math.cos(b) * Math.sin(a) * Rb]; };
  for (let u = 0; u < NU; u++) for (let v = 0; v < NV; v++) {
    const q = [P(u, v), P(u, v + 1), P(u + 1, v + 1), P(u + 1, v)].filter((p, i, a) => i === 0 || Math.hypot(...sub(p, a[i - 1])) > 1e-6);
    if (q.length < 3) continue;
    poly(out, q, v === 2 || v === 3 ? (u % 2 ? PAINT.band : PAINT.bag) : PAINT.bag, 'ext', [0, 0, cz]);
  }
  for (const y of [-Rb - 10, Rb + 10]) {
    const c = [0, y, cz - 6], s = 9;
    poly(out, [[c[0] - s, c[1] - s, c[2] - s], [c[0] + s, c[1] - s, c[2] - s], [c[0] + s, c[1] + s, c[2] - s], [c[0] - s, c[1] + s, c[2] - s]], PAINT.pod, 'ext', c);
    poly(out, [[c[0] - s, c[1] - s, c[2] + s], [c[0] - s, c[1] + s, c[2] + s], [c[0] + s, c[1] + s, c[2] + s], [c[0] + s, c[1] - s, c[2] + s]], PAINT.pod, 'ext', c);
    poly(out, [[c[0] - s, c[1] - s, c[2] - s], [c[0] - s, c[1] + s, c[2] - s], [c[0] - s, c[1] + s, c[2] + s], [c[0] - s, c[1] - s, c[2] + s]], PAINT.char, 'ext', c);
    poly(out, [[c[0] + s, c[1] - s, c[2] - s], [c[0] + s, c[1] - s, c[2] + s], [c[0] + s, c[1] + s, c[2] + s], [c[0] + s, c[1] + s, c[2] - s]], PAINT.char, 'ext', c);
  }
  poly(out, [[-3, -3, cz + Rb + 1], [3, -3, cz + Rb + 1], [3, 3, cz + Rb + 1], [-3, 3, cz + Rb + 1]], [255, 80, 70], 'lamp', [0, 0, cz], 'nav');
}

const charges = new Map();
/**
 * A strike cell's charge: three thin filaments of lamp up its column (h m tall, from z 0), a little apart and leaning, like the faint discharges that run
 * through a cloud before it strikes; brighter and thicker by step (0..2). Thin on purpose: a column of glow as wide as the strike's reach would white out the view.
 */
export function chargeMesh(h, step) {
  const key = `${Math.round(h)}:${step}`;
  if (charges.has(key)) return charges.get(key);
  const out = [], c = CHARGE[step], w = 2.5 + step * 1.5;
  for (const [x0, y0, x1, y1] of [[-30, 10, 20, -15], [25, 25, -10, 30], [5, -35, 30, 10]]) {
    for (const [ax, ay] of [[1, 0], [0, 1]]) out.push({ pts: [[x0 - ax * w, y0 - ay * w, 0], [x0 + ax * w, y0 + ay * w, 0], [x1 + ax * w, y1 + ay * w, h], [x1 - ax * w, y1 - ay * w, h]], n: null, c, kind: 'lamp', tag: 'glow' });
  }
  charges.set(key, out);
  return out;
}

let chev = null;
/** A stream marker: a lit chevron 60 m across pointing along +x. */
export function chevronMesh() {
  if (chev) return chev;
  const out = [], c = [200, 236, 255];
  strip(out, [-30, -34, 0], [10, 0, 0], 7, [0, 0, 1], c, 'lamp', 'glow');
  strip(out, [-30, 34, 0], [10, 0, 0], 7, [0, 0, 1], c, 'lamp', 'glow');
  chev = out;
  return out;
}

const gates = new Map();
/** A course's gate mesh, kept per course, gate and state (the cables are each gate's own). */
export function gateMeshFor(track, g, state, anchorsLocal) {
  const key = `${track.id}:${g.k}:${state}`;
  let m = gates.get(key);
  if (!m) { m = gateMesh({ R: g.r, state, start: g.k === 0, hang: g.hang, anchors: anchorsLocal }); gates.set(key, m); if (gates.size > 400) gates.delete(gates.keys().next().value); }
  return m;
}
