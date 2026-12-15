// The ocean station's model (layout and numbers: oceanstation.js), as polygons in the settlement's frame (models.js baseMesh:
// x north, y west, z up, meters; the origin the middle of the ring at deck level, the sea DECK_M under it). Two levels of detail
// of one model: 0 the whole station (its small deck gear flagged `fine`, so the renderer draws it only near), 1 the silhouette
// for the distance (the hull and its bands, the skirt, the pads with their paint and lights, the tower, the rig's legs and deck), the same outline, colors and lamps: what level 1 leaves out is only
// what is a pixel or two at its distance (the deck gear, the lattices' braces, the small craft, the skirt's inner wall and buttresses, the piers). oceanLod (oceanstation.js) says where it takes over.
// Pure: no DOM.
import { box, loft, face } from './models.js';
import { GLYPHS } from '../render/gfx.js';
import { hash } from '../render/gfx.js';
import { DECK_M, RING, PAD, TOWER, RIG, padAt, rigLegs } from './oceanstation.js';

const HULL = [108, 128, 138], STRIPE = [214, 140, 58], CONC = [164, 168, 168], DECK = [106, 114, 118], PADC = [72, 80, 88], RUST = [148, 100, 70], DARK = [80, 88, 94], GLASSC = [90, 140, 170];
const LAMP = [255, 226, 160], RED = [255, 80, 70], GREEN = [90, 255, 140], WHITE = [232, 232, 224], FOAM = [226, 238, 244];
const SEA = -DECK_M;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** A flat face looking up (or down), both given its points: for decks, foam, pad paint. */
const flat = (out, pts, c, kind = 'ext', extra = {}, up = true) => out.push({ pts, n: [0, 0, up ? 1 : -1], c, kind, ...extra });
/** A regular polygon's corners: n of them, circumradius r, a0 the first corner's angle (rad), at height z, about (cx, cy). */
const polyRing = (n, r, z, a0 = 0, cx = 0, cy = 0) => Array.from({ length: n }, (_, k) => { const a = a0 + (k / n) * Math.PI * 2; return [cx + r * Math.cos(a), cy + r * Math.sin(a), z]; });
/** An octagon with a given apothem (its sides face the axes). */
const octAt = (apothem, z, cx = 0, cy = 0) => polyRing(8, apothem / Math.cos(Math.PI / 8), z, Math.PI / 8, cx, cy);
/** A lamp: a small square looking along n. */
function lamp(out, p, n0, s, c, tag, extra = {}) {
  const n = unit(n0);
  const a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], u = unit(crs(n, a)), v = crs(n, u), h = s / 2;
  const o = (i, j) => [p[0] + (u[0] * i + v[0] * j) * h + n[0] * 0.15, p[1] + (u[1] * i + v[1] * j) * h + n[1] * 0.15, p[2] + (u[2] * i + v[2] * j) * h + n[2] * 0.15];
  out.push({ pts: [o(-1, -1), o(1, -1), o(1, 1), o(-1, 1)], n, c, kind: 'lamp', tag, ...extra });
}
/** A four-sided beam from a to b, w across. */
function beam(out, a, b, w, c, extra = {}) {
  const d = unit(sub(b, a)), t = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], u = unit(crs(d, t)), v = crs(d, u), h = w / 2;
  const ring = (p) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [p[0] + (u[0] * i + v[0] * j) * h, p[1] + (u[1] * i + v[1] * j) * h, p[2] + (u[2] * i + v[2] * j) * h]);
  const from = out.length;
  loft(out, [ring(a), ring(b)], c, 'ext', { caps: true });
  for (let i = from; i < out.length; i++) Object.assign(out[i], extra);
}
/** A column: an n-sided prism, r across, from z0 to z1 at (x, y). */
function column(out, x, y, r, z0, z1, c, n = 8, extra = {}) {
  const from = out.length;
  loft(out, [polyRing(n, r, z0, Math.PI / n, x, y), polyRing(n, r, z1, Math.PI / n, x, y)], c, 'ext', { caps: true });
  for (let i = from; i < out.length; i++) Object.assign(out[i], extra);
}
/** A band of an octagonal (or round) wall, outward or inward. */
function wallBand(out, ring0, ring1, c, inward = false, extra = {}, cxy = [0, 0]) {
  const C = [cxy[0], cxy[1], (ring0[0][2] + ring1[0][2]) / 2];
  for (let i = 0; i < ring0.length; i++) {
    const j = (i + 1) % ring0.length, q = [ring0[i], ring0[j], ring1[j], ring1[i]];
    out.push({ pts: q, n: face(q, C, inward), c, kind: 'ext', ...extra });
  }
}

const cache = [null, null];
/** The ocean station's polygons at a level of detail (0 the whole, 1 the silhouette). Cached. */
export function oceanStationMesh(lod = 0) {
  const L = lod ? 1 : 0;
  if (cache[L]) return cache[L];
  const out = [];
  const R = RING;

  // ── the hull: an octagon of side walls, banded gray-blue and orange, down into the water ──
  const zs = [0, -3.5, -5.5, -20, -22, -R.drop];
  const cols = [DARK, STRIPE, HULL, STRIPE, RUST];
  for (let b = 0; b < 5; b++) wallBand(out, octAt(R.hull, zs[b]), octAt(R.hull, zs[b + 1]), cols[b]);
  // the deck: an octagonal annulus round the moon pool, its edge a low coaming
  const hullTop = octAt(R.hull, 0), poolTop = octAt(R.pool, 0);
  for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; flat(out, [hullTop[i], hullTop[j], poolTop[j], poolTop[i]], i % 2 ? DECK : DECK.map((v) => v + 6)); }
  // a promenade strip and its rail along the deck's outer edge, rail lamps
  const edgeIn = octAt(R.hull - 7, 0.05);
  for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; flat(out, [hullTop[i], hullTop[j], edgeIn[j], edgeIn[i]], [120, 124, 120], 'ext'); }
  for (let i = 0; i < 8; i++) { const a = hullTop[i], b = hullTop[(i + 1) % 8]; for (let k = 1; k < 6; k++) { const t = k / 6; lamp(out, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 1.4], [0, 0, 1], 1.8, LAMP, undefined, { fine: true }); } }
  // the moon pool's well: eight inward walls down to the water and below; a sea-level dock ledge round it, piers out into the pool
  const poolSea = octAt(R.pool, SEA), poolBot = octAt(R.pool, -R.drop);
  { wallBand(out, poolTop, octAt(R.pool, -6), DARK, true); wallBand(out, octAt(R.pool, -6), octAt(R.pool, SEA + 1.5), HULL, true); wallBand(out, octAt(R.pool, SEA + 1.5), poolBot, RUST, true); }
  const ledgeOut = octAt(R.pool, SEA + 1.5), ledgeIn = octAt(R.pool - 8, SEA + 1.5);
  if (!L) for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; flat(out, [ledgeOut[i], ledgeOut[j], ledgeIn[j], ledgeIn[i]], CONC); }
  if (!L) wallBand(out, octAt(R.pool - 8, SEA + 1.5), octAt(R.pool - 8, SEA - 0.5), CONC, false);
  if (!L) for (let k = 0; k < 8; k++) { // the piers: every side's middle, and the corners' diagonals
    const a = (k * Math.PI) / 4 + Math.PI / 8 - Math.PI / 8, ca = Math.cos(a), sa = Math.sin(a);
    const r0 = R.pool - 8, r1 = R.pool - 8 - (k % 2 ? 14 : 22), w = 2.6, x0 = r0 * ca, y0 = r0 * sa, x1 = r1 * ca, y1 = r1 * sa;
    const px = -sa * w, py = ca * w;
    flat(out, [[x0 - px, y0 - py, SEA + 1.5], [x1 - px, y1 - py, SEA + 1.5], [x1 + px, y1 + py, SEA + 1.5], [x0 + px, y0 + py, SEA + 1.5]], [118, 122, 122]);
    if (!L) lamp(out, [x1, y1, SEA + 2.1], [0, 0, 1], 1.2, k % 2 ? LAMP : GREEN, undefined, { fine: true });
  }
  // small craft on the piers: sea-skimmers and a submersible, their lamps lit
  if (!L) {
    for (const [k, c] of [[1, [200, 170, 70]], [3, [190, 190, 196]], [6, [200, 170, 70]], [4, [120, 150, 170]]]) {
      const a = (k * Math.PI) / 4, ca = Math.cos(a), sa = Math.sin(a), r = R.pool - 26 - (k % 2) * 6, x = r * ca - sa * 5.5, y = r * sa + ca * 5.5;
      const along = [ca, sa, 0], side = [-sa, ca, 0];
      const P = (l, s, z) => [x + along[0] * l + side[0] * s, y + along[1] * l + side[1] * s, SEA + z];
      const rings = [[-5, 0.4, 0.3], [-3, 1.6, 1.4], [3, 1.6, 1.4], [5.2, 0.6, 0.5]].map(([l, w, h]) => [P(l, -w, -0.3), P(l, w, -0.3), P(l, w * 0.8, h), P(l, -w * 0.8, h)]);
      loft(out, rings, c, 'ext', { caps: true });
      lamp(out, P(0, 0, 1.55), [0, 0, 1], 0.9, RED, 'beacon', { fine: true });
    }
  }
  // sea-level doors in the hull wall at the pool: dark, with lamps (the interior's blast doors and quay lie behind them)
  // ── the wave-breaker skirt: a ring of concrete standing off the hull, awash, buttressed, lamps on its pylons ──
  const sk = 16; // (the same ring at both levels: its outline does not change)
  wallBand(out, polyRing(sk, R.skirt, -9), polyRing(sk, R.skirt, -R.drop + 2), CONC);
  if (!L) wallBand(out, polyRing(sk, R.skirtIn, -9), polyRing(sk, R.skirtIn, -R.drop + 2), CONC, true);
  { const o = polyRing(sk, R.skirt, -9), i = polyRing(sk, R.skirtIn, -9); for (let k = 0; k < sk; k++) { const j = (k + 1) % sk; flat(out, [o[k], o[j], i[j], i[k]], [128, 132, 132]); } }
  for (let k = 0; k < sk; k++) {
    const a = ((k + 0.5) / sk) * Math.PI * 2 + 0, ca = Math.cos(a), sa = Math.sin(a), r = (R.skirt + R.skirtIn) / 2;
    if (!L) box(out, [r * ca - 4, r * ca + 4], [r * sa - 4, r * sa + 4], [-9, -3], [112, 116, 118], 'ext');
    lamp(out, [r * ca, r * sa, -2.8], [0, 0, 1], 2.6, k % 2 ? RED : [255, 190, 90], k % 4 === 1 ? 'beacon' : undefined);
    if (!L) for (const s of [-1, 1]) beam(out, [(R.hull - 2) * Math.cos(a), (R.hull - 2) * Math.sin(a) + s * 0, -4], [r * ca - sa * s * 2.6, r * sa + ca * s * 2.6, -5], 1.6, [96, 100, 102], { fine: true });
  }
  // foam at the waterline: a pale collar on the hull, the skirt and the pads' legs, lit by the sea's own light
  { const a = octAt(R.hull + 1.6, SEA + 0.25), b = octAt(R.hull - 0.2, SEA + 0.25); for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; flat(out, [a[i], a[j], b[j], b[i]], FOAM, 'ext', { sh: 1 }); } }
  { const a = polyRing(sk, R.skirt + 3, SEA + 0.3), b = polyRing(sk, R.skirt - 0.3, SEA + 0.3); for (let i = 0; i < sk; i++) { const j = (i + 1) % sk; flat(out, [a[i], a[j], b[j], b[i]], FOAM, 'ext', { sh: 1 }); } }

  // ── the landing pads, cantilevered at the diagonals (their paint and lights at both levels: the lamps and the numbers carry from far) ──
  PAD.angles.forEach((deg, pi) => {
    const [px, py] = padAt(pi + 1), n = pi + 1, a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const plate = (r, z) => octAt(r * Math.cos(Math.PI / 8), z, px, py);
    // the slab: a deck's thickness, its edge banded
    wallBand(out, plate(PAD.r, 0), plate(PAD.r, -3.2), HULL, false, {}, [px, py]);
    flat(out, plate(PAD.r, 0), PADC);
    // the yellow ring and the lit border
    const ro = plate(PAD.r - 2, 0.06), ri = plate(PAD.r - 5.5, 0.06);
    for (let k = 0; k < 8; k++) { const j = (k + 1) % 8; flat(out, [ro[k], ro[j], ri[j], ri[k]], [200, 160, 60], 'ext', { tag: 'padring', pad: n }); }
    for (let k = 0; k < 8; k++) for (const t of [0.25, 0.75]) { const A = ro[k], B = ro[(k + 1) % 8]; lamp(out, [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, 0.5], [0, 0, 1], 2.6, [255, 170, 60], 'padlight', { pad: n, i: k * 2 + (t > 0.5 ? 1 : 0) }); }
    // its number, as a settlement paints it (models.js baseMesh): north up, read from the south
    const g = GLYPHS[String(n)], cell = 7;
    for (let q = 0; q < 15; q++) if (g[q] === '1') { const col = q % 3, row = Math.floor(q / 3), y0 = py + 10 - col * cell, x0 = px + 18 - row * cell; flat(out, [[x0 - cell, y0, 0.12], [x0, y0, 0.12], [x0, y0 - cell, 0.12], [x0 - cell, y0 - cell, 0.12]], WHITE); }
    // a landing H beside it
    for (const [x0, x1, y0, y1] of [[px - 36, px - 32, py - 22, py - 6], [px - 36, px - 32, py + 6, py + 22], [px - 36, px - 22, py - 6, py + 6]]) flat(out, [[x0, y0, 0.12], [x1, y0, 0.12], [x1, y1, 0.12], [x0, y1, 0.12]], [240, 200, 70]);
    // the trusses back to the hull and the legs down to the sea
    const hx = (R.hull - 8) * ca, hy = (R.hull - 8) * sa;
    for (const s of [-1, 1]) {
      const ox = -sa * s * 13, oy = ca * s * 13;
      beam(out, [hx + ox, hy + oy, -3], [px - ca * 44 + ox, py - sa * 44 + oy, -3.2], 3.4, DARK);
      if (!L) beam(out, [hx + ox, hy + oy, -22], [px - ca * 44 + ox, py - sa * 44 + oy, -3.2], 2, [90, 90, 94], { fine: true });
      column(out, px - ca * 24 + ox * 1.8, py - sa * 24 + oy * 1.8, 4.4, -R.drop - 8, -3.2, RUST, 8);
    }
  });

  // ── the flight-control tower: a tapered shaft, a glazed cab, mast, beacons ──
  {
    const { x, y, w, h } = TOWER, hw = w / 2;
    loft(out, [[[x - hw, y - hw, 0], [x + hw, y - hw, 0], [x + hw, y + hw, 0], [x - hw, y + hw, 0]], [[x - 6, y - 6, 52], [x + 6, y - 6, 52], [x + 6, y + 6, 52], [x - 6, y + 6, 52]]], [124, 134, 138], 'ext', { caps: true });
    box(out, [x - 9, x + 9], [y - 9, y + 9], [52, 53.4], [96, 104, 108], 'ext');
    box(out, [x - 8, x + 8], [y - 8, y + 8], [53.4, 62], GLASSC, 'glass');
    for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2, ca = Math.cos(a), sa = Math.sin(a); lamp(out, [x + ca * 8.3, y + sa * 8.3, 57.5], [ca, sa, 0], 5, LAMP, undefined); }
    box(out, [x - 9.4, x + 9.4], [y - 9.4, y + 9.4], [62, 64], [96, 104, 108], 'ext');
    box(out, [x - 0.8, x + 0.8], [y - 0.8, y + 0.8], [64, 88], [150, 150, 154], 'ext');
    lamp(out, [x, y, 88.6], [0, 0, 1], 2.4, RED, 'beacon');
    for (const [dx, dy, c] of [[8.4, 8.4, GREEN], [8.4, -8.4, RED]]) lamp(out, [x + dx, y + dy, 63.4], [0, 0, 1], 1.6, c, undefined);
    // the lit bands down the shaft (windows)
    for (const z of [10, 20, 30, 40]) for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2, ca = Math.cos(a), sa = Math.sin(a), hw2 = hw - (z / 52) * (hw - 6) + 0.1; lamp(out, [x + ca * hw2, y + sa * hw2, z], [ca, sa, 0], 3.2, LAMP, undefined, { fine: true }); }
    // the dishes
    if (!L) for (const s of [-1, 1]) { column(out, x - 3, y + s * 6, 3.2, 64, 66.6, [200, 200, 204], 8, { fine: true }); box(out, [x - 3.6, x - 2.4], [y + s * 6 - 0.4, y + s * 6 + 0.4], [64, 64.6], [150, 150, 154], 'ext'); }
  }

  // ── the cranes: a rail-mounted gantry at the northwest, one at the northeast, their boom and ring ──
  for (const [cx, cy, d] of [[70, 76, 1], [70, -76, -1]]) {
    box(out, [cx - 5, cx + 5], [cy - 5, cy + 5], [0, 3], [196, 170, 60], 'ext');
    column(out, cx, cy, 2.2, 3, 18, [220, 190, 60], 8);
    const tip = [cx - 8, cy + d * 26, 22];
    beam(out, [cx, cy, 18], tip, 2, [220, 190, 60]);
    beam(out, [cx, cy, 18], [cx + 10, cy - d * 6, 20], 1.4, [200, 170, 60]);
    if (!L) { beam(out, tip, [tip[0], tip[1], 12], 0.25, [60, 60, 64], { fine: true }); box(out, [tip[0] - 1, tip[0] + 1], [tip[1] - 1, tip[1] + 1], [10.6, 12], [60, 60, 64], 'ext'); }
    lamp(out, [tip[0], tip[1], 22.6], [0, 0, 1], 1.6, RED, 'beacon');
  }

  // ── the derrick: a lit lattice on the deck's west side ──
  {
    const dx = -40, dy = -72, H = 54;
    const corner = (k, z) => { const t = 1 - z / H, hw2 = 1 + 6.4 * t; return [dx + (k & 1 ? hw2 : -hw2), dy + (k & 2 ? hw2 : -hw2), z]; };
    for (let k = 0; k < 4; k++) beam(out, corner(k, 0), corner(k, H), 0.9, [200, 120, 54]);
    if (!L) for (let z = 10; z < H; z += 11) for (const [a, b] of [[0, 1], [1, 3], [3, 2], [2, 0]]) beam(out, corner(a, z), corner(b, z), 0.4, [170, 100, 48], { fine: true });
    if (!L) for (let z = 0; z < H - 8; z += 11) for (const [a, b] of [[0, 1], [1, 3], [3, 2], [2, 0]]) beam(out, corner(a, z), corner(b, z + 11), 0.35, [150, 90, 44], { fine: true });
    box(out, [dx - 2.2, dx + 2.2], [dy - 2.2, dy + 2.2], [H, H + 3.4], [90, 94, 98], 'ext');
    if (!L) for (let k = 0; k < 4; k++) lamp(out, corner(k, H * 0.6), [k & 1 ? 0.7 : -0.7, k & 2 ? 0.7 : -0.7, 0.2], 2.4, [255, 240, 190], undefined);
    for (const z of [14, 28, 42]) for (let k = 0; k < 4; k++) lamp(out, corner(k, z), [k & 1 ? 0.7 : -0.7, k & 2 ? 0.7 : -0.7, 0.2], 1.8, LAMP, undefined, { fine: true });
    lamp(out, [dx, dy, H + 3.9], [0, 0, 1], 2.6, RED, 'beacon');
    box(out, [dx - 9, dx + 9], [dy - 7, dy + 7], [0, 5], [110, 112, 116], 'ext'); // the drill floor's housing
    box(out, [dx - 9, dx + 9], [dy + 9, dy + 17], [0, 6], [142, 104, 70], 'ext');
  }

  // ── the deck's gear: containers, tanks, pipes, huts (flagged fine: drawn only near) ──
  if (!L) {
    const palette = [[176, 96, 56], [86, 118, 110], [196, 168, 70], [110, 120, 146], [150, 82, 66]];
    const spots = [];
    for (let i = 0; i < 60 && spots.length < 28; i++) {
      const a = hash(41, i) * Math.PI * 2, r = 58 + hash(42, i) * 46, x = r * Math.cos(a), y = r * Math.sin(a);
      // (keep off the pad roots, the tower, the derrick and the cranes, and the deck's edge)
      const near = (px, py, d) => Math.hypot(x - px, y - py) < d;
      if (near(TOWER.x, TOWER.y, 22) || near(-40, -72, 26) || near(70, 76, 14) || near(70, -76, 14)) continue;
      if (PAD.angles.some((_, q) => near(...padAt(q + 1).map((v) => v * (R.hull / PAD.at) * 0.84), 22))) continue;
      if (Math.max(Math.abs(x), Math.abs(y)) > R.hull - 8) continue;
      spots.push([x, y]);
    }
    spots.forEach(([x, y], i) => {
      const k = i % 4, c = palette[Math.floor(hash(43, i) * palette.length)];
      if (k === 0) { const long = hash(44, i) < 0.5; const [sx, sy] = long ? [6, 2.5] : [2.5, 6]; box(out, [x - sx, x + sx], [y - sy, y + sy], [0, 2.8], c, 'ext', false, undefined); for (const q of out.slice(-6)) q.fine = true; box(out, [x - sx, x + sx], [y - sy, y + sy], [2.8, 5.6], palette[(i + 2) % palette.length], 'ext'); for (const q of out.slice(-6)) q.fine = true; }
      else if (k === 1) { column(out, x, y, 3.6, 0, 6.5, [168, 150, 128], 10, { fine: true }); }
      else if (k === 2) { box(out, [x - 5, x + 5], [y - 3.5, y + 3.5], [0, 4], [128, 130, 130], 'ext'); for (const q of out.slice(-6)) q.fine = true; lamp(out, [x, y - 3.6, 2.2], [0, -1, 0], 2.2, LAMP, undefined, { fine: true }); }
      else { for (let s = 0; s < 3; s++) { column(out, x + s * 5, y, 2.2, 0, 5, [180, 176, 168], 8, { fine: true }); } }
    });
  }

  // ── the legged rig: a deck on four columns braced under it, a derrick, cranes, a flare ──
  {
    const { x, y, half, draft } = RIG, legs = rigLegs();
    for (const l of legs) { column(out, l.x, l.y, l.r, -draft, -5, RUST, 10); column(out, l.x, l.y, l.r + 0.3, SEA - 3, SEA + 8, [86, 88, 86], 10); }
    // the column heads, the deck, its apron
    for (const l of legs) column(out, l.x, l.y, l.r + 2.4, -8, -5, DARK, 8);
    box(out, [x - half - 8, x + half + 8], [y - half - 8, y + half + 8], [-6, 0], [112, 114, 116], 'ext');
    box(out, [x - half - 9, x + half + 9], [y - half - 9, y + half + 9], [-6, -4.2], STRIPE, 'ext');
    // braces: an X on each of the four faces, and a ring beam, under the water too
    for (const [z0, z1] of (L ? [[-18, -40]] : [[-18, -40], [-40, -56]])) for (let k = 0; k < 4; k++) {
      const A = legs[k], B = legs[(k + 1) % 4];
      beam(out, [A.x, A.y, z0], [B.x, B.y, z1], 2, [100, 78, 60]);
      beam(out, [B.x, B.y, z0], [A.x, A.y, z1], 2, [100, 78, 60]);
      if (z0 === -18) beam(out, [A.x, A.y, z0], [B.x, B.y, z0], 2.4, [104, 80, 62]);
    }
    // the topsides: living quarters with a lit bridge, the derrick, cranes, the flare boom, a helideck
    box(out, [x - 24, x - 4], [y + 4, y + 18], [0, 14], [150, 154, 150], 'ext');
    box(out, [x - 26, x - 2], [y + 2, y + 20], [14, 16], [96, 104, 108], 'ext');
    box(out, [x - 22, x - 6], [y + 18.05, y + 18.5], [4, 12], [255, 214, 150], 'lamp');
    box(out, [x - 18, x - 10], [y + 9, y + 13], [16, 21], GLASSC, 'glass');
    const dH = RIG.derrick, dcx = x + 8, dcy = y - 6, corner = (k, z) => { const t = 1 - z / dH, hw2 = 0.9 + 5.4 * t; return [dcx + (k & 1 ? hw2 : -hw2), dcy + (k & 2 ? hw2 : -hw2), z]; };
    for (let k = 0; k < 4; k++) beam(out, corner(k, 0), corner(k, dH), 0.9, [200, 120, 54]);
    if (!L) for (let z = 9; z < dH; z += 12) for (const [a, b] of [[0, 1], [1, 3], [3, 2], [2, 0]]) beam(out, corner(a, z), corner(b, z), 0.4, [170, 100, 48], { fine: true });
    if (!L) for (let k = 0; k < 4; k++) lamp(out, corner(k, dH * 0.55), [k & 1 ? 0.7 : -0.7, k & 2 ? 0.7 : -0.7, 0.2], 2.4, [255, 240, 190], undefined);
    box(out, [dcx - 2, dcx + 2], [dcy - 2, dcy + 2], [dH, dH + 3], [90, 94, 98], 'ext');
    lamp(out, [dcx, dcy, dH + 3.5], [0, 0, 1], 2.6, RED, 'beacon');
    beam(out, [x + 26, y - 20, 4], [x + 52, y - 50, 22], 2, [180, 150, 70]); // the flare boom
    lamp(out, [x + 52, y - 50, 22.8], [0, 0, 1], 5, [255, 150, 50], 'glow');
    box(out, [x + 6, x + 30], [y + 8, y + 26], [0, 1.4], [70, 78, 84], 'ext'); // the helideck
    flat(out, [[x + 14, y + 14, 1.5], [x + 22, y + 14, 1.5], [x + 22, y + 20, 1.5], [x + 14, y + 20, 1.5]], WHITE);
    for (const [cx, cy, d] of [[x - 20, y - 24, 1], [x + 24, y + 4, -1]]) { column(out, cx, cy, 1.8, 0, 14, [220, 190, 60], 8); beam(out, [cx, cy, 14], [cx + 2, cy + d * 22, 20], 1.6, [220, 190, 60]); }
    for (const l of legs) lamp(out, [l.x, l.y, SEA + 8.6], [0, 0, 1], 2.4, RED, 'beacon');
    if (!L) for (let k = 0; k < 8; k++) lamp(out, [x - half - 8.2, y - half - 6 + (k * (half * 2 + 12)) / 7, -2], [-1, 0, 0], 2, LAMP, undefined, { fine: true });
    // foam at each column's waterline
    for (const l of legs) { const a = polyRing(10, l.r + 3, SEA + 0.25, 0, l.x, l.y), b = polyRing(10, l.r - 0.2, SEA + 0.25, 0, l.x, l.y); for (let i = 0; i < 10; i++) { const j = (i + 1) % 10; flat(out, [a[i], a[j], b[j], b[i]], FOAM, 'ext', { sh: 1 }); } }
  }
  cache[L] = out;
  return out;
}
