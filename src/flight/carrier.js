// The aerostat carrier (assets/concepts/stations/aerostat/carrier-twin-envelope/*.jpg): a catamaran in a giant's air. A
// long steel-truss flight deck slung between two armored lifting-gas envelopes, each a ribbed cigar banded in orange
// with a fin at its tail and a spike at its nose; four outrigger ducted-fan pods holding it head to wind; five pads
// down the deck with their blast deflectors and elevator plates; a glassed control bridge under the deck's bow; and
// slung under the middle of the deck the Keel Gallery's windows, and the winch lines dropping a sampler pod down into
// the storm deck.
//
// Huygens Carrier, over Mavis 1102: for Christiaan Huygens, who found Titan and saw the bands of Jupiter. It rides the
// upper cloud deck at the storm's northern edge, fixed (its fans holding it) to the world's turning frame.
//
// Its model is in meters: x along the deck (the bow +x), y to port, z up from the deck's top. Pure.
import { v3 } from './world3d.js';
import { hash } from '../render/gfx.js';

/** The carrier's shape (m). */
export const CARRIER = {
  deck: { x0: -470, x1: 470, hw: 100, depth: 34 },
  env: { y: 250, r: 105, z: -15, x0: -560, x1: 470, nose: 230, tail: 200 }, // each envelope: its cylinder from x0 to x1, an ellipsoid nose and tail
  pod: { x: [-330, 330], y: 440, z: -15, r: 46, len: 64 }, // the four ducted-fan pods, outboard of the envelopes
  bridge: { x0: 395, x1: 470, hw: 62, z0: -78, z1: -34 }, // the control bridge under the bow
  keel: { x0: -110, x1: 110, hw: 42, z0: -66, z1: -34 }, // the Keel Gallery under the middle
  pad: { half: 70, top: 0, r: 70 },
};
/** Its pads: five down the deck's middle, each a square 140 m across. */
export const CARRIER_PADS = [-360, -180, 0, 180, 360].map((x, i) => ({ n: i + 1, x, y: 0 }));
/** The boarding tube: its radius and height over the deck, and where it starts, beside its pad (m). */
export const CARRIER_TUBE = { r: 3.2, z: 4.5, y0: -(CARRIER.pad.half + 8), run: 62 };

const WHITE = [204, 198, 186], WHITE2 = [184, 178, 166], ORANGE = [208, 128, 52], STEEL = [96, 98, 104], DARK = [56, 58, 64];
const DECK = [70, 72, 78], DECK2 = [86, 88, 94], RIB = [130, 126, 118], RUST = [128, 92, 70], CABLE = [50, 52, 56];
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const jit = (i, j, s, k = 0.08) => 1 + (hash(i, j, s) - 0.5) * k;

let meshCache = null;
/** The carrier's polygons ({ pts, n, c, kind, tag, fine, spin }, m). */
export function carrierMesh() {
  if (meshCache) return meshCache;
  const out = [];
  let fine = false;
  const small = (f) => { fine = true; f(); fine = false; };
  const push = (pts, c, kind = 'ext', tag, n, extra) => { if (n === undefined) { const a = pts[0], b = pts[1], cc = pts[2], nn = v3.cross(v3.sub(b, a), v3.sub(cc, a)), l = v3.len(nn); n = l > 1e-9 ? v3.mul(nn, 1 / l) : null; } out.push({ pts, n, c, kind, ...(tag ? { tag } : {}), ...(fine ? { fine: true } : {}), ...(extra || {}) }); };
  const face = (pts, c, from, kind, tag, extra) => {
    let nn = [0, 0, 0];
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; nn = [nn[0] + (p[1] - q[1]) * (p[2] + q[2]), nn[1] + (p[2] - q[2]) * (p[0] + q[0]), nn[2] + (p[0] - q[0]) * (p[1] + q[1])]; }
    if (v3.len(nn) < 1e-9) return;
    nn = v3.norm(nn);
    const mid = pts.reduce((s, p) => v3.add(s, v3.mul(p, 1 / pts.length)), [0, 0, 0]);
    if (v3.dot(nn, v3.sub(mid, from)) < 0) push(pts.slice().reverse(), c, kind, tag, v3.mul(nn, -1), extra); else push(pts, c, kind, tag, nn, extra);
  };
  const box = (x0, x1, y0, y1, z0, z1, c, opts = {}) => {
    const C = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], P = (x, y, z) => [x, y, z], col = (k) => (typeof c === 'function' ? c(k) : c);
    face([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], col('top'), C, opts.kind);
    if (!opts.noBottom) face([P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0)], col('bottom'), C, opts.kind);
    face([P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], col('side'), C, opts.kind);
    face([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], col('side'), C, opts.kind);
    face([P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, z1), P(x0, y0, z1)], col('end'), C, opts.kind);
    face([P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], col('end'), C, opts.kind);
  };
  const beam = (A, B, w, c) => {
    const d = v3.norm(v3.sub(B, A)), s1 = v3.norm(v3.cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), s2 = v3.cross(d, s1);
    for (const s of [s1, s2]) { const o = v3.mul(s, w / 2); push([v3.sub(A, o), v3.add(A, o), v3.add(B, o), v3.sub(B, o)], c, 'ext', null, null); }
  };
  const lamp = (p, c, s = 1.6, tag, extra) => push([[p[0] - s, p[1], p[2]], [p[0], p[1] - s, p[2] + s * 0.4], [p[0] + s, p[1], p[2]], [p[0], p[1] + s, p[2] - s * 0.4]], c, 'lamp', tag, null, extra);
  // a surface of revolution about a line along x (at y, z): rings [x, r], N sides, colored by (ring, side)
  const revolve = (yc, zc, rings, N, col, kind) => {
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < N; k++) {
      const p = (j, kk) => { const a = (kk / N) * Math.PI * 2, [x, r] = rings[j]; return [x, yc + Math.cos(a) * r, zc + Math.sin(a) * r]; };
      const c = col(i, k);
      if (c) face([p(i, k), p(i + 1, k), p(i + 1, k + 1), p(i, k + 1)], c, [(rings[i][0] + rings[i + 1][0]) / 2, yc, zc], typeof kind === 'function' ? kind(i, k) : kind);
    }
  };

  // ── the two envelopes: a nose, a long ribbed body banded orange, a tail; a fin and a spike ──
  const E = CARRIER.env, N = 20;
  for (const side of [-1, 1]) {
    const yc = side * E.y, rings = [];
    for (let j = 0; j <= 6; j++) { const t = j / 6, a = (1 - t) * Math.PI / 2; rings.push([E.x0 - E.tail * Math.cos(a), Math.max(2, E.r * Math.sin(a) ** 0.8)]); } // (the tail, tapered)
    for (let x = E.x0 + 60; x < E.x1; x += 60) rings.push([x, E.r]);
    for (let j = 0; j <= 8; j++) { const a = (j / 8) * Math.PI / 2; rings.push([E.x1 + E.nose * Math.sin(a), Math.max(2, E.r * Math.cos(a))]); }
    revolve(yc, E.z, rings, N, (i, k) => {
      // orange bands on a few sections, on the sides; weathering; the odd hazard stripe
      if (i > 7 && i < rings.length - 10 && (i % 5 === 1) && (k % 10 === 3 || k % 10 === 4 || k % 10 === 8)) return shade(ORANGE, jit(i, k, 5));
      let c = shade((i + k) % 2 ? WHITE : WHITE2, jit(i, k, 3));
      if (k > N * 0.55 && k < N * 0.95 && hash(i, k, 7) < 0.25) c = v3.add(v3.mul(c, 0.6), v3.mul(RUST, 0.4)); // (streaks down its underside)
      return c;
    }, 'ext');
    // rib rings, raised, every other section
    small(() => { for (let i = 8; i < rings.length - 8; i += 2) { const x = rings[i][0]; revolve(yc, E.z, [[x - 2, E.r + 2.5], [x + 2, E.r + 2.5]], N, () => RIB, 'ext'); } });
    // the fin, at the tail, standing up
    const fx = E.x0 - E.tail * 0.55;
    face([[fx - 40, yc, E.z + E.r * 0.6], [fx + 70, yc, E.z + E.r * 0.85], [fx - 10, yc, E.z + E.r + 110], [fx - 60, yc, E.z + E.r + 100]], WHITE2, [fx, yc + side * 5, E.z + E.r + 40]);
    face([[fx - 40, yc, E.z + E.r * 0.6], [fx + 70, yc, E.z + E.r * 0.85], [fx - 10, yc, E.z + E.r + 110], [fx - 60, yc, E.z + E.r + 100]], WHITE2, [fx, yc - side * 5, E.z + E.r + 40]);
    push([[fx - 10, yc, E.z + E.r + 112], [fx - 14, yc - 3, E.z + E.r + 112], [fx - 14, yc + 3, E.z + E.r + 112]], [255, 50, 40], 'lamp', 'beacon', null);
    // a lateral fin either side at the tail
    for (const s2 of [-1, 1]) face([[fx - 30, yc + s2 * E.r * 0.5, E.z], [fx + 60, yc + s2 * E.r * 0.85, E.z], [fx - 20, yc + s2 * (E.r + 80), E.z], [fx - 55, yc + s2 * (E.r + 70), E.z]], WHITE2, [fx, yc, E.z + 6]);
    // the nose: a dark cap and its spike
    revolve(yc, E.z, [[E.x1 + E.nose - 8, 30], [E.x1 + E.nose + 2, 10]], 10, () => DARK, 'ext');
    beam([E.x1 + E.nose, yc, E.z], [E.x1 + E.nose + 70, yc, E.z], 3, STEEL);
    lamp([E.x1 + E.nose + 72, yc, E.z], [255, 60, 40], 2.4, 'beacon');
    // running lights along its waist
    small(() => { for (let x = E.x0; x <= E.x1; x += 120) lamp([x, yc + side * (E.r + 1), E.z], [255, 190, 90], 1.8); });
  }

  // ── the flight deck: a plated top, its edges hazard-banded, a deep truss under it ──
  const D = CARRIER.deck, P = CARRIER.pad;
  // the top, cut round the pads (so a pad's own plate isn't fighting the deck's)
  const xs = [D.x0, ...CARRIER_PADS.flatMap((p) => [p.x - P.half, p.x + P.half]), D.x1];
  for (let i = 0; i + 1 < xs.length; i++) {
    const x0 = xs[i], x1 = xs[i + 1], padHere = i % 2 === 1;
    if (padHere) { for (const [y0, y1] of [[-D.hw, -P.half], [P.half, D.hw]]) face([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], DECK, [0, 0, -5]); }
    else face([[x0, -D.hw, 0], [x1, -D.hw, 0], [x1, D.hw, 0], [x0, D.hw, 0]], DECK, [0, 0, -5]);
  }
  // its sides and ends, banded; the underside plated
  for (let x = D.x0; x < D.x1; x += 47) for (const s of [-1, 1]) face([[x, s * D.hw, 0], [Math.min(D.x1, x + 47), s * D.hw, 0], [Math.min(D.x1, x + 47), s * D.hw, -8], [x, s * D.hw, -8]], Math.round(x / 47) % 2 ? ORANGE : DARK, [x, 0, -4]);
  for (const s of [-1, 1]) face([[D.x0, s * D.hw, -8], [D.x1, s * D.hw, -8], [D.x1, s * D.hw * 0.86, -D.depth], [D.x0, s * D.hw * 0.86, -D.depth]], STEEL, [0, 0, -D.depth / 2]);
  for (const x of [D.x0, D.x1]) face([[x, -D.hw, 0], [x, D.hw, 0], [x, D.hw * 0.86, -D.depth], [x, -D.hw * 0.86, -D.depth]], STEEL, [0, 0, -D.depth / 2]);
  face([[D.x0, -D.hw * 0.86, -D.depth], [D.x1, -D.hw * 0.86, -D.depth], [D.x1, D.hw * 0.86, -D.depth], [D.x0, D.hw * 0.86, -D.depth]], DARK, [0, 0, 0]);
  // the truss showing along its sides
  small(() => { for (const s of [-1, 1]) for (let x = D.x0; x < D.x1; x += 47) { const y = s * D.hw * 0.93; beam([x, y, -8], [x + 47, y, -D.depth + 2], 2, DARK); beam([x + 47, y, -8], [x, y, -D.depth + 2], 2, DARK); } });
  // edge lights, blue and amber, all round
  small(() => { for (let x = D.x0; x <= D.x1; x += 40) for (const s of [-1, 1]) lamp([x, s * (D.hw - 2), 0.6], Math.round(x / 40) % 3 ? [255, 190, 90] : [110, 170, 255], 1.4); });
  // the pads: a lighter plate, its square marked orange, a cross, its corner lights (lit for the pad you're given)
  for (const pd of CARRIER_PADS) {
    const h = P.half, Q = (x, y, z = 0) => [pd.x + x, pd.y + y, z];
    face([Q(-h, -h), Q(h, -h), Q(h, h), Q(-h, h)], DECK2, Q(0, 0, -5));
    const m = h * 0.72, w = 3;
    for (const [a, b] of [[[-m, -m], [m, -m]], [[m, -m], [m, m]], [[m, m], [-m, m]], [[-m, m], [-m, -m]]]) {
      const d = v3.norm([b[0] - a[0], b[1] - a[1], 0]), o = [-d[1] * w, d[0] * w, 0];
      push([Q(a[0], a[1], 0.12), Q(b[0], b[1], 0.12), Q(b[0] + o[0], b[1] + o[1], 0.12), Q(a[0] + o[0], a[1] + o[1], 0.12)], ORANGE, 'ext', null, [0, 0, 1]);
    }
    for (const t of [0, 1]) { const L2 = h * 0.35, ww = 2.6; push(t ? [Q(-ww, -L2, 0.15), Q(ww, -L2, 0.15), Q(ww, L2, 0.15), Q(-ww, L2, 0.15)] : [Q(-L2, -ww, 0.15), Q(L2, -ww, 0.15), Q(L2, ww, 0.15), Q(-L2, ww, 0.15)], [220, 220, 210], 'ext', null, [0, 0, 1]); }
    // its outline, lit for the pad you're given
    const r2 = h * 0.94, rw = 2;
    for (const [a, b] of [[[-r2, -r2], [r2, -r2]], [[r2, -r2], [r2, r2]], [[r2, r2], [-r2, r2]], [[-r2, r2], [-r2, -r2]]]) {
      const d = v3.norm([b[0] - a[0], b[1] - a[1], 0]), o = [-d[1] * rw, d[0] * rw, 0];
      out.push({ pts: [Q(a[0], a[1], 0.1), Q(b[0], b[1], 0.1), Q(b[0] + o[0], b[1] + o[1], 0.1), Q(a[0] + o[0], a[1] + o[1], 0.1)], n: [0, 0, 1], c: [200, 200, 200], kind: 'ext', tag: 'padring', pad: pd.n });
    }
    let i = 0;
    for (const [cx, cy] of [[-h, -h], [h, -h], [h, h], [-h, h], [0, -h], [0, h], [-h, 0], [h, 0]]) out.push({ pts: [Q(cx - 1.5, cy, 0.6), Q(cx, cy - 1.5, 1.4), Q(cx + 1.5, cy, 0.6), Q(cx, cy + 1.5, 1.4)], n: null, c: i % 2 ? [255, 185, 80] : [110, 170, 255], kind: 'lamp', tag: 'padlight', pad: pd.n, i: i++ * 2 });
    // a blast deflector raised behind it (toward the stern), angled
    face([Q(-h - 6, -h * 0.6, 0), Q(-h - 6, h * 0.6, 0), Q(-h - 16, h * 0.6, 14), Q(-h - 16, -h * 0.6, 14)], STEEL, Q(-h + 10, 0, 0));
    face([Q(-h - 6, -h * 0.6, 0), Q(-h - 6, h * 0.6, 0), Q(-h - 16, h * 0.6, 14), Q(-h - 16, -h * 0.6, 14)], DARK, Q(-h - 30, 0, 0));
    // the boarding tube's head: a squat block on the deck beside the pad, a dark port toward it
    const T = CARRIER_TUBE, y0 = T.y0, hx = 9, hy = 7, hz = 10;
    box(pd.x - hx, pd.x + hx, y0 - hy * 2, y0, 0, hz, (k) => (k === 'top' ? STEEL : k === 'side' ? WHITE2 : WHITE), { noBottom: true });
    const pc = [pd.x, y0 + 0.06, T.z], pr = T.r + 0.5;
    for (let j = 0; j < 8; j++) { const t0 = (j / 8) * Math.PI * 2, t1 = ((j + 1) / 8) * Math.PI * 2, o = (t, rr) => [pc[0] + Math.cos(t) * rr, pc[1], pc[2] + Math.sin(t) * rr]; push([pc, o(t0, pr), o(t1, pr)], [30, 32, 36], 'ext', null, null); push([o(t0, pr), o(t0, pr + 0.4), o(t1, pr + 0.4), o(t1, pr)], [255, 190, 90], 'lamp', null, null); }
    face([[pd.x - hx - 0.1, y0 - hy * 2, hz - 2], [pd.x + hx + 0.1, y0 - hy * 2, hz - 2], [pd.x + hx + 0.1, y0 - hy * 2, hz - 0.8], [pd.x - hx - 0.1, y0 - hy * 2, hz - 0.8]], ORANGE, [pd.x, y0, hz / 2]);
  }
  // the elevator plates between the pads, and a crane at the bow
  // (an elevator plate beside each pad, to starboard, down to the hangar deck in the truss)
  for (const pd of CARRIER_PADS) { const x = pd.x, y0 = CARRIER.pad.half + 4, y1 = D.hw - 4; face([[x - 16, y0, 0.1], [x + 16, y0, 0.1], [x + 16, y1, 0.1], [x - 16, y1, 0.1]], [104, 100, 92], [x, 0, -5]); small(() => { for (const yy of [y0, y1 - 2]) face([[x - 16, yy, 0.2], [x + 16, yy, 0.2], [x + 16, yy + 2, 0.2], [x - 16, yy + 2, 0.2]], ORANGE, [x, 0, -5]); }); }
  beam([440, 70, 0], [440, 70, 46], 3, ORANGE); beam([440, 70, 46], [400, 50, 52], 2.4, ORANGE); beam([400, 50, 52], [400, 50, 28], 0.6, CABLE);

  // ── the trusses out to the envelopes, and the pods' pylons beyond them ──
  for (const x of CARRIER.pod.x) for (const s of [-1, 1]) {
    const yIn = s * D.hw, yOut = s * (E.y - E.r * 0.8), w = 30;
    box(x - w, x + w, Math.min(yIn, yOut), Math.max(yIn, yOut), -26, -4, STEEL);
    small(() => { for (let k = 0; k < 4; k++) { const y0 = yIn + ((yOut - yIn) * k) / 4, y1 = yIn + ((yOut - yIn) * (k + 1)) / 4; beam([x - w, y0, -4], [x + w, y1, -26], 2, DARK); beam([x + w, y0, -4], [x - w, y1, -26], 2, DARK); } });
    const Pd = CARRIER.pod, py = s * Pd.y;
    box(x - 14, x + 14, Math.min(s * (E.y + E.r * 0.8), py - s * Pd.r), Math.max(s * (E.y + E.r * 0.8), py - s * Pd.r), Pd.z - 8, Pd.z + 8, STEEL);
    // the duct: a short drum round the x axis, open both ends, lit round its lip; the fan inside, turning
    const rings = [[x - Pd.len / 2, Pd.r], [x - Pd.len / 2 + 6, Pd.r + 4], [x + Pd.len / 2 - 6, Pd.r + 4], [x + Pd.len / 2, Pd.r]];
    revolve(py, Pd.z, rings, 18, (i, k) => (i === 1 ? (k % 3 ? WHITE : ORANGE) : WHITE2), 'ext');
    revolve(py, Pd.z, [[x + Pd.len / 2, Pd.r - 0.5], [x - Pd.len / 2, Pd.r - 0.5]], 18, () => DARK, 'ext'); // (its inner wall)
    revolve(py, Pd.z, [[x - 4, 6], [x + 6, 9], [x + 12, 2]], 10, () => STEEL, 'ext'); // (the hub)
    const spin = { c: [x, py, Pd.z], ax: [1, 0, 0], w: 5 + hash(x, s, 3) * 2 };
    for (let b = 0; b < 7; b++) {
      const a = (b / 7) * Math.PI * 2, d = [0, Math.cos(a), Math.sin(a)], t = [0, -Math.sin(a), Math.cos(a)];
      const at = (r, off, dx) => [x + dx, py + d[1] * r + t[1] * off, Pd.z + d[2] * r + t[2] * off];
      push([at(7, -4, -2), at(Pd.r - 2, -6, -3), at(Pd.r - 2, 6, 3), at(7, 4, 2)], b % 2 ? [150, 150, 156] : [120, 120, 126], 'ext', null, null, { spin });
    }
    // and the glow of its exhaust, faint, aft
    small(() => lamp([x - Pd.len / 2 - 2, py, Pd.z - Pd.r + 6], [255, 150, 110], 2));
  }

  // ── the control bridge under the bow: a glassed box, lit; the Keel Gallery under the middle, its panes angled down ──
  const B = CARRIER.bridge;
  box(B.x0, B.x1, -B.hw, B.hw, B.z0, B.z1, (k) => (k === 'bottom' ? DARK : STEEL));
  for (const s of [-1, 1]) face([[B.x0 + 4, s * B.hw * 1.002, B.z0 + 10], [B.x1 - 2, s * B.hw * 1.002, B.z0 + 10], [B.x1 - 2, s * B.hw * 1.002, B.z1 - 8], [B.x0 + 4, s * B.hw * 1.002, B.z1 - 8]], [232, 214, 170], [B.x0, 0, B.z0], 'lamp', 'far');
  face([[B.x1 + 0.2, -B.hw + 4, B.z0 + 10], [B.x1 + 0.2, B.hw - 4, B.z0 + 10], [B.x1 + 0.2, B.hw - 4, B.z1 - 8], [B.x1 + 0.2, -B.hw + 4, B.z1 - 8]], [232, 214, 170], [B.x0, 0, -50], 'lamp');
  small(() => { for (let x = B.x0 + 8; x < B.x1; x += 8) for (const s of [-1, 1]) face([[x, s * B.hw * 1.004, B.z0 + 10], [x + 0.8, s * B.hw * 1.004, B.z0 + 10], [x + 0.8, s * B.hw * 1.004, B.z1 - 8], [x, s * B.hw * 1.004, B.z1 - 8]], DARK, [x, 0, -50]); });
  const K = CARRIER.keel;
  // the gallery: a long box under the deck, its sides leaning in toward the bottom, glazed down their length
  const lean = 14, Kp = (x, s, z) => [x, s * (z > (K.z0 + K.z1) / 2 ? K.hw : K.hw - lean), z];
  for (const s of [-1, 1]) {
    face([Kp(K.x0, s, K.z1), Kp(K.x1, s, K.z1), Kp(K.x1, s, K.z1 - 8), Kp(K.x0, s, K.z1 - 8)], STEEL, [0, 0, -50]);
    face([[K.x0, s * K.hw, K.z1 - 8], [K.x1, s * K.hw, K.z1 - 8], [K.x1, s * (K.hw - lean), K.z0], [K.x0, s * (K.hw - lean), K.z0]], [214, 196, 150], [0, 0, -40], 'lamp', 'far');
    small(() => { for (let x = K.x0; x <= K.x1; x += 10) face([[x, s * K.hw * 1.003, K.z1 - 8], [x + 1, s * K.hw * 1.003, K.z1 - 8], [x + 1, s * (K.hw - lean) * 1.003, K.z0], [x, s * (K.hw - lean) * 1.003, K.z0]], DARK, [x, 0, -40]); });
  }
  face([[K.x0, -(K.hw - lean), K.z0], [K.x1, -(K.hw - lean), K.z0], [K.x1, K.hw - lean, K.z0], [K.x0, K.hw - lean, K.z0]], DARK, [0, 0, 0]);
  for (const x of [K.x0, K.x1]) face([[x, -K.hw, K.z1], [x, K.hw, K.z1], [x, K.hw - lean, K.z0], [x, -(K.hw - lean), K.z0]], STEEL, [0, 0, -50]);
  // ── the winch: two drums under the deck abaft the gallery, their lines down into the storm, the sampler pod on them ──
  const wx = -150, drop = 620;
  for (const s of [-1, 1]) revolve(s * 18, -46, [[wx - 10, 10], [wx + 10, 10]], 10, () => DARK, 'ext');
  for (const dy of [-22, -14, 14, 22]) beam([wx, dy, -40], [wx + (dy % 3) * 0.5, dy * 0.3, -drop], 0.9, CABLE);
  revolve(0, -drop - 20, [[wx - 6, 3], [wx - 2, 9], [wx + 2, 9], [wx + 6, 3]], 8, () => null, 'ext');
  // (the pod: a capsule hanging upright)
  for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2, b = ((k + 1) / 10) * Math.PI * 2, P2 = (t, z, r) => [wx + Math.cos(t) * r, Math.sin(t) * r, z]; face([P2(a, -drop, 8), P2(b, -drop, 8), P2(b, -drop - 38, 8), P2(a, -drop - 38, 8)], k % 2 ? WHITE : ORANGE, [wx, 0, -drop - 19]); face([P2(a, -drop - 38, 8), P2(b, -drop - 38, 8), [wx, 0, -drop - 46]], DARK, [wx, 0, -drop - 30]); }
  lamp([wx, 0, -drop - 47], [255, 80, 50], 1.6, 'beacon');
  return (meshCache = out);
}

/**
 * A craft near the carrier (its frame: ap.P and axes; c.p body-fixed km): kept out of its envelopes, its deck's sides
 * and underside, its pods, bridge and gallery; its deck's top ground, its pads landed on (gear down, slow and level).
 * Returns { landed, pad } or null.
 */
export function carrierContact(ap, c, input) {
  const d = v3.sub(c.p, ap.P), x = v3.dot(d, ap.f) * 1000, y = v3.dot(d, ap.r) * 1000, z = v3.dot(d, ap.u) * 1000;
  const E = CARRIER.env, D = CARRIER.deck, Pd = CARRIER.pod;
  if (Math.abs(x) > E.x1 + E.nose + 120 + 600 || Math.abs(y) > Pd.y + Pd.r + 80 || z > E.z + E.r + 200 || z < -800) return null;
  const toW = (lx, ly, lz) => v3.add(ap.P, v3.add(v3.add(v3.mul(ap.f, lx / 1000), v3.mul(ap.r, ly / 1000)), v3.mul(ap.u, lz / 1000)));
  const knock = (nrm) => {
    const nw = v3.norm(v3.add(v3.add(v3.mul(ap.f, nrm[0]), v3.mul(ap.r, nrm[1])), v3.mul(ap.u, nrm[2])));
    const vin = v3.dot(c.v, nw);
    if (vin < 0) { c.v = v3.sub(c.v, v3.mul(nw, vin * 1.3)); c.impact = Math.max(c.impact || 0, -vin * 1000 * 0.8); c.shake = 0.4; }
  };
  const clear = (c.spec.clear || 0.003) * 1000, hull = Math.max(4, clear);
  // the deck: its top ground, its pads landed on; its sides and underside solid
  if (x > D.x0 - hull && x < D.x1 + hull && Math.abs(y) < D.hw + hull && z < clear && z > -D.depth - hull) {
    if (z > -D.depth * 0.5) {
      c.p = toW(x, y, clear);
      const pad = CARRIER_PADS.find((p) => Math.abs(x - p.x) < CARRIER.pad.half && Math.abs(y - p.y) < CARRIER.pad.half);
      const vr = v3.dot(c.v, ap.u);
      if (pad && c.gear && -vr < 0.007 && v3.dot(c.u, ap.u) > 0.82 && !(input && input.up > 0)) return { landed: true, pad: pad.n };
      if (vr < 0) knock([0, 0, 1]);
    } else { c.p = toW(x, y, -D.depth - hull); knock([0, 0, -1]); }
    return null;
  }
  // a box below the deck (the bridge, the gallery): pushed out the nearest way
  for (const B of [CARRIER.bridge, { x0: CARRIER.keel.x0, x1: CARRIER.keel.x1, hw: CARRIER.keel.hw, z0: CARRIER.keel.z0, z1: CARRIER.keel.z1 }]) {
    if (x > B.x0 - hull && x < B.x1 + hull && Math.abs(y) < B.hw + hull && z > B.z0 - hull && z < B.z1) {
      const outs = [[B.x0 - hull - x, [-1, 0, 0]], [B.x1 + hull - x, [1, 0, 0]], [B.hw + hull - Math.abs(y), [0, Math.sign(y) || 1, 0]], [z - (B.z0 - hull), [0, 0, -1]]].map(([dd, n]) => [Math.abs(dd), n]).sort((a, b) => a[0] - b[0]);
      const [dd, n] = outs[0];
      c.p = toW(x + n[0] * dd, y + n[1] * dd, z + n[2] * dd); knock(n);
      return null;
    }
  }
  // the envelopes: capsules along x
  for (const s of [-1, 1]) {
    const xc = Math.max(E.x0 - E.tail * 0.6, Math.min(E.x1 + E.nose * 0.6, x)), dy = y - s * E.y, dz = z - E.z, rr = Math.hypot(x - xc, dy, dz), R = E.r + hull;
    if (rr < R && rr > 1e-6) { const k = R / rr; c.p = toW(xc + (x - xc) * k, s * E.y + dy * k, E.z + dz * k); knock([(x - xc) / rr, dy / rr, dz / rr]); return null; }
  }
  // the pods: balls
  for (const px of Pd.x) for (const s of [-1, 1]) {
    const dx = x - px, dy = y - s * Pd.y, dz = z - Pd.z, rr = Math.hypot(dx, dy, dz), R = Pd.r + 10 + hull;
    if (rr < R && rr > 1e-6) { const k = R / rr; c.p = toW(px + dx * k, s * Pd.y + dy * k, Pd.z + dz * k); knock([dx / rr, dy / rr, dz / rr]); return null; }
  }
  return null;
}

/** The boarding tube out to a ship on pad n, extended k (0..1): from its head beside the pad, across toward the pad's middle. */
const tubeCache = new Map();
export function carrierTubeMesh(n, k) {
  const q = Math.round(Math.max(0, Math.min(1, k)) * 24), key = `${n}:${q}`;
  if (tubeCache.has(key)) return tubeCache.get(key);
  const pad = CARRIER_PADS[n - 1], T = CARRIER_TUBE, out = [];
  const z = T.z, r = T.r, s0 = T.y0, s1 = s0 + T.run * (q / 24);
  const at = (s, a, rr = r) => [pad.x + Math.cos(a) * rr, s, z + Math.sin(a) * rr];
  const segs = Math.max(1, Math.ceil(((s1 - s0) / T.run) * 8));
  for (let i = 0; i < segs; i++) {
    const a0 = s0 + ((s1 - s0) * i) / segs, a1 = s0 + ((s1 - s0) * (i + 1)) / segs;
    for (let j = 0; j < 8; j++) {
      const t0 = (j / 8) * Math.PI * 2, t1 = ((j + 1) / 8) * Math.PI * 2, pts = [at(a0, t0), at(a1, t0), at(a1, t1), at(a0, t1)];
      const mid = [pad.x, (a0 + a1) / 2, z], cx = v3.mul(v3.add(v3.add(pts[0], pts[1]), v3.add(pts[2], pts[3])), 0.25);
      out.push({ pts, n: v3.norm(v3.sub(cx, mid)), c: j === 2 ? [208, 128, 52] : i % 2 ? [184, 178, 166] : [204, 198, 186], kind: 'ext' });
    }
    for (let j = 0; j < 8; j++) { const t0 = (j / 8) * Math.PI * 2, t1 = ((j + 1) / 8) * Math.PI * 2; out.push({ pts: [at(a1, t0, r + 0.5), at(a1 - 0.8, t0, r + 0.5), at(a1 - 0.8, t1, r + 0.5), at(a1, t1, r + 0.5)], n: null, c: [96, 98, 104], kind: 'ext' }); }
    const L = at((a0 + a1) / 2, Math.PI / 2, r + 0.6);
    out.push({ pts: [[L[0] - 0.6, L[1], L[2]], [L[0], L[1] - 0.6, L[2]], [L[0] + 0.6, L[1], L[2]], [L[0], L[1] + 0.6, L[2]]], n: null, c: [255, 196, 110], kind: 'lamp' });
    const g = (a0 + a1) / 2;
    out.push({ pts: [[pad.x - 0.8, g, 0], [pad.x + 0.8, g, 0], [pad.x + 0.8, g, z - r], [pad.x - 0.8, g, z - r]], n: null, c: [58, 60, 66], kind: 'ext' });
  }
  for (let j = 0; j < 8; j++) { const t0 = (j / 8) * Math.PI * 2, t1 = ((j + 1) / 8) * Math.PI * 2; out.push({ pts: [at(s1, t0, r + 1), at(s1 + 0.6, t0, r + 1), at(s1 + 0.6, t1, r + 1), at(s1, t1, r + 1)], n: null, c: q >= 24 ? [90, 230, 140] : [255, 150, 60], kind: 'lamp' }); }
  tubeCache.set(key, out);
  return out;
}

/** For the target hologram: the big faces, and each pad and the deck as single faces it always keeps. */
export function carrierHoloMesh() {
  const out = carrierMesh().filter((q) => !q.fine && q.tag !== 'far' && !q.spin), D = CARRIER.deck, h = CARRIER.pad.half;
  out.push({ pts: [[D.x0, -D.hw, 0], [D.x1, -D.hw, 0], [D.x1, D.hw, 0], [D.x0, D.hw, 0]], n: [0, 0, 1], c: [150, 150, 150], kind: 'ext', keep: true });
  for (const p of CARRIER_PADS) out.push({ pts: [[p.x - h, -h, 0.2], [p.x + h, -h, 0.2], [p.x + h, h, 0.2], [p.x - h, h, 0.2]], n: [0, 0, 1], c: [200, 200, 200], kind: 'ext', keep: true });
  return out;
}

/**
 * The legs a visiting ship flies to and from pad n (m, the carrier's frame): in high along the deck from the end
 * nearer its pad, down over the pad; out, up and away over the bow or the stern. { drop, inLegs, outLegs, sit, face }.
 */
export function carrierLanes(pad, hgt, az, az2) {
  const end = pad.x >= 0 ? 1 : -1, sit = [pad.x, pad.y, hgt / 2 + 2], hover = [pad.x, pad.y, 150];
  const drop = [end * 15000, Math.sin(az) * 5000, 4000], away = [end * 16000, Math.sin(az2) * 6000, 6000];
  return {
    drop, sit, face: [-end, 0, 0],
    inLegs: [[0, drop], [0.55, [end * 2600, 0, 700]], [0.78, [pad.x + end * 500, pad.y, 320]], [0.9, hover], [1, sit]],
    outLegs: [[0, sit], [0.12, hover], [0.3, [pad.x + end * 400, pad.y, 400]], [0.55, [end * 2800, 0, 1500]], [1, away]],
    turnAt: 0.78, out: [end, 0],
  };
}
