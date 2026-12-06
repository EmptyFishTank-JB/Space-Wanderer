// The octagon bastion: a fortified ground port for worlds whose fauna would tear an open settlement apart (methane
// worlds, first). An octagonal industrial barrier wall some 300 m across, buttressed at its corners, a turret on each
// corner scanning for anything coming at it. From the top of each side an energy shield rises in three facets,
// curving inward to an upper octagon frame 150 m up; in that frame a mechanical iris, eight armored petals that draw
// back into it to let a ship down through. From four of the frame's corners, evenly round it, pillars climb inward to
// a watch tower, its windows lit and a beacon on its mast. Inside, on the ground: the landing pad and the tanks of the
// works that keep it going.
//
// The model only, in its own frame (m: x and y across the ground, z up, the middle of the pad at the origin);
// placing it on a world, the landing through the iris and the turrets' fire are to come (docs/TODO.md). Pure: no DOM.
import { v3 } from './world3d.js';
import { pack } from '../walk/raster.js';
import { hash } from '../render/gfx.js';

/** Its dimensions (m). */
export const BASTION = {
  wallR: 150, wallH: 30, wallT: 6, // the barrier wall: its corners' radius, its height, its thickness
  frameR: 92, frameZ: 150, frameW: 9, frameH: 7, // the upper frame: its corners' radius, its height, its beams
  towerZ: 236, towerR: 15, // the watch tower: the floor of its cabin, its radius
  padR: 58, // the landing pad, under the iris
};
const B = BASTION;
const WALL = [80, 83, 90], WALL_DARK = [62, 65, 72], RUST = [116, 76, 50], STRIPE_Y = [226, 182, 46], STRIPE_K = [34, 34, 38];
const STEEL = [104, 108, 116], STEEL_DARK = [72, 76, 84], PAD = [52, 55, 61], PAD_MARK = [230, 190, 60];
const SHIELD_EDGE = [120, 235, 255], WINDOW = [255, 205, 130];

const ang = (k) => ((k + 0.5) * Math.PI) / 4; // the octagon's corners, its sides facing along x and y
const at = (r, k, z) => [Math.cos(ang(k)) * r, Math.sin(ang(k)) * r, z];
const lerp = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

/** A face, its normal turned toward `dir` (any vector pointing out of the solid there). */
function face(out, pts, dir, c, extra = {}) {
  const n = v3.norm(v3.cross(v3.sub(pts[1], pts[0]), v3.sub(pts[2], pts[0])));
  out.push({ pts, n: v3.dot(n, dir) >= 0 ? n : v3.mul(n, -1), c, kind: 'ext', ...extra });
}
/** An axis-aligned box's five faces (no floor), lifted to z0..z1, its middle at (x, y) turned by a about z. */
function box(out, x, y, a, hw, hd, z0, z1, c, extra = {}) {
  const ca = Math.cos(a), sa = Math.sin(a), P = (u, v, z) => [x + u * ca - v * sa, y + u * sa + v * ca, z], C = [x, y, (z0 + z1) / 2];
  const q = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  for (let i = 0; i < 4; i++) { const [u0, v0] = q[i], [u1, v1] = q[(i + 1) % 4]; const pts = [P(u0, v0, z0), P(u1, v1, z0), P(u1, v1, z1), P(u0, v0, z1)]; face(out, pts, v3.sub(v3.mul(v3.add(pts[0], pts[1]), 0.5), C), c, extra); }
  face(out, q.map(([u, v]) => P(u, v, z1)), [0, 0, 1], c, extra);
}
/** An upright prism of k sides (radius r, z0..z1, around (x, y)): its sides and its top. */
function prism(out, x, y, r, k, z0, z1, c, extra = {}, top = true) {
  const P = (i, z) => [x + Math.cos((i / k) * Math.PI * 2) * r, y + Math.sin((i / k) * Math.PI * 2) * r, z];
  for (let i = 0; i < k; i++) face(out, [P(i, z0), P(i + 1, z0), P(i + 1, z1), P(i, z1)], [Math.cos(((i + 0.5) / k) * Math.PI * 2), Math.sin(((i + 0.5) / k) * Math.PI * 2), 0], c, extra);
  if (top) face(out, Array.from({ length: k }, (_, i) => P(i, z1)), [0, 0, 1], c, extra);
}
/** A beam of square section (half-width w) from point a to point b. */
function beam(out, a, b, w, c, extra = {}) {
  const d = v3.norm(v3.sub(b, a)), s = v3.norm(v3.cross(d, Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), t = v3.cross(d, s);
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => v3.add(v3.mul(s, i * w), v3.mul(t, j * w)));
  for (let i = 0; i < 4; i++) { const p = corners[i], q = corners[(i + 1) % 4]; face(out, [v3.add(a, p), v3.add(a, q), v3.add(b, q), v3.add(b, p)], v3.add(p, q), c, extra); }
}

let shieldTex = null;
/**
 * The shield's look: a lattice of hexagons, their edges bright and the cells between them empty (the alpha test lets
 * the world show through), a few motes of light in the cells. Texels wrap; a texel's two meters of shield.
 */
export function shieldTexture() {
  if (shieldTex) return shieldTex;
  // (pointy-topped hexagons of circumradius s, laid in rows 1.5 s apart, every other row shifted half a cell; s chosen
  // so two columns and two rows fill the texture, and it tiles)
  const s = 15 / Math.sqrt(3), cw = 15, rh = 1.5 * s, w = 30, h = Math.round(2 * rh), ri = 7.5, data = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let edge = -1e9;
    for (let j = -1; j <= 3; j++) for (let i = -1; i <= 3; i++) {
      const cx = (i + (j & 1 ? 0.5 : 0)) * cw, cy = j * rh * (h / (2 * rh)), dx = Math.abs(x + 0.5 - cx), dy = Math.abs(y + 0.5 - cy);
      edge = Math.max(edge, ri - Math.max(dx, dx * 0.5 + dy * 0.866)); // (how far in from the edge of the hexagon it's in)
    }
    const line = edge < 0.95, mote = hash(x * 31 + y * 7, 5) > 0.985;
    data[y * w + x] = line ? pack(SHIELD_EDGE, 255) : mote ? pack([170, 245, 255], 255) : pack([0, 0, 0], 0);
  }
  return (shieldTex = { w, h, data, wrap: true });
}

const cache = new Map();
/**
 * The bastion (faces as models.js's: { pts, n, c, kind, tag, fine, spin }), its iris open by doorK (0 shut, 1 open).
 * The shield's faces are kind 'shield' (render.js draws them through their lattice, glowing, from either side).
 */
export function bastionMesh(doorK = 0) {
  const dk = Math.round(Math.max(0, Math.min(1, doorK)) * 8) / 8;
  if (cache.has(dk)) return cache.get(dk);
  const out = [], Ro = B.wallR, Ri = B.wallR - B.wallT, H = B.wallH;
  // ── the barrier wall: each side its outer face (rust panels between steel), inner face, top; a band of hazard
  // stripes under its top outside; ribs down its outer face; amber lamps along its top ──
  for (let k = 0; k < 8; k++) {
    const k1 = k + 1, mid = ang(k + 0.5), outDir = [Math.cos(mid), Math.sin(mid), 0];
    const o0 = at(Ro, k, 0), o1 = at(Ro, k1, 0), i0 = at(Ri, k, 0), i1 = at(Ri, k1, 0), up = (p, z) => [p[0], p[1], z];
    // (the outer face in three bands: a plinth, the panels, the stripe band and a coping)
    face(out, [o0, o1, up(o1, 6), up(o0, 6)], outDir, WALL_DARK);
    for (let j = 0; j < 6; j++) { const a = lerp(o0, o1, j / 6), b = lerp(o0, o1, (j + 1) / 6); face(out, [up(a, 6), up(b, 6), up(b, H - 5), up(a, H - 5)], outDir, j % 2 ? RUST : WALL); }
    for (let j = 0; j < 14; j++) { const a = lerp(o0, o1, j / 14), b = lerp(o0, o1, (j + 1) / 14); face(out, [up(a, H - 5), up(b, H - 5), up(b, H - 2), up(a, H - 2)], outDir, j % 2 ? STRIPE_K : STRIPE_Y); }
    face(out, [up(o0, H - 2), up(o1, H - 2), up(o1, H), up(o0, H)], outDir, WALL_DARK);
    face(out, [i1, i0, up(i0, H), up(i1, H)], v3.mul(outDir, -1), WALL);
    face(out, [up(o0, H), up(o1, H), up(i1, H), up(i0, H)], [0, 0, 1], WALL_DARK);
    // ribs: buttress plates standing out from the panels
    for (let j = 1; j < 6; j++) { const p = lerp(o0, o1, j / 6); box(out, p[0] + outDir[0] * 1, p[1] + outDir[1] * 1, mid, 1.2, 1.5, 0, H - 4, STEEL_DARK, { fine: true }); }
    // lamps along its top, inside and out
    for (let j = 1; j < 4; j++) { const p = lerp(at(Ro + 0.2, k, H - 3.5), at(Ro + 0.2, k1, H - 3.5), j / 4); const s = 0.9, t = [-Math.sin(mid), Math.cos(mid), 0]; out.push({ pts: [v3.add(p, v3.mul(t, -s)), v3.add(p, [0, 0, s]), v3.add(p, v3.mul(t, s)), v3.add(p, [0, 0, -s])], n: null, c: [255, 190, 90], kind: 'lamp', fine: true }); }
  }
  // ── the corners: a buttress tower each, and a turret on it, scanning ──
  for (let k = 0; k < 8; k++) {
    const c = at(Ro - 1, k, 0), a = ang(k), tz = H + 10, T = 1.5; // (T: the turret's scale)
    prism(out, c[0], c[1], 13, 8, 0, tz, WALL_DARK);
    // a stripe round its crown
    prism(out, c[0], c[1], 13.2, 8, tz - 4, tz - 1.5, STRIPE_Y, {}, false);
    // the turret: a ring, a head, twin barrels out over the ground; all of it turning on its ring
    const spin = { c: [c[0], c[1], 0], ax: [0, 0, 1], w: (k % 2 ? 0.22 : -0.17) * (1 + (k % 3) * 0.15) };
    prism(out, c[0], c[1], 5 * T, 8, tz, tz + 2.5 * T, STEEL_DARK, { spin });
    box(out, c[0], c[1], a, 4.5 * T, 3.5 * T, tz + 2.5 * T, tz + 6.5 * T, STEEL, { spin });
    for (const s of [-1.3 * T, 1.3 * T]) {
      const side = [-Math.sin(a) * s, Math.cos(a) * s, 0], from = v3.add([c[0], c[1], tz + 4.5 * T], v3.add(side, [Math.cos(a) * 4 * T, Math.sin(a) * 4 * T, 0])), to = v3.add(from, [Math.cos(a) * 11 * T, Math.sin(a) * 11 * T, 0.8 * T]);
      beam(out, from, to, 0.55 * T, STEEL_DARK, { spin });
    }
    const eye = [c[0] + Math.cos(a) * 4.6 * T, c[1] + Math.sin(a) * 4.6 * T, tz + 5.4 * T];
    out.push({ pts: [eye, [eye[0] - Math.sin(a) * 1.2, eye[1] + Math.cos(a) * 1.2, eye[2]], [eye[0], eye[1], eye[2] + 1]], n: null, c: [255, 60, 40], kind: 'lamp', tag: 'beacon', spin });
  }
  // ── the shield: from the top of each side, three facets curving in to the frame; glowing seams at its corners ──
  const tex = shieldTexture(), rings = [[Ri + 1, H + 1], [Ri - 6, H + 52], [B.frameR + 26, H + 98], [B.frameR + 1, B.frameZ]];
  for (let k = 0; k < 8; k++) for (let i = 0; i < 3; i++) {
    const [r0, z0] = rings[i], [r1, z1] = rings[i + 1], a0 = at(r0, k, z0), b0 = at(r0, k + 1, z0), a1 = at(r1, k, z1), b1 = at(r1, k + 1, z1);
    const TX = 1.4, L0 = v3.len(v3.sub(b0, a0)) / TX, L1 = v3.len(v3.sub(b1, a1)) / TX, sl = v3.len(v3.sub(a1, a0)) / TX, v0 = i * 26;
    // (texels: 1.4 m each, so the hexagons are some twenty meters across; each side's own tiling)
    out.push({ pts: [a0, b0, b1, a1], uv: [[0, v0], [L0, v0], [(L0 + L1) / 2, v0 + sl], [(L0 - L1) / 2, v0 + sl]], n: null, c: SHIELD_EDGE, kind: 'shield', tex });
    // the seam up its corner, glowing
    const s0 = at(r0, k, z0), s1 = at(r1, k, z1), tg = [-Math.sin(ang(k)) * 0.7, Math.cos(ang(k)) * 0.7, 0];
    out.push({ pts: [v3.sub(s0, tg), v3.add(s0, tg), v3.add(s1, tg), v3.sub(s1, tg)], n: null, c: SHIELD_EDGE, kind: 'lamp', tag: 'glow', i: k * 0.6 + i });
  }
  // ── the upper frame: eight beams round the iris ──
  const Rf = B.frameR, Fz = B.frameZ, Fi = Rf - B.frameW, Fh = B.frameH;
  for (let k = 0; k < 8; k++) {
    const mid = ang(k + 0.5), outDir = [Math.cos(mid), Math.sin(mid), 0];
    const o0 = at(Rf, k, Fz), o1 = at(Rf, k + 1, Fz), i0 = at(Fi, k, Fz), i1 = at(Fi, k + 1, Fz), up = (p) => [p[0], p[1], p[2] + Fh];
    face(out, [o0, o1, up(o1), up(o0)], outDir, STEEL);
    face(out, [i1, i0, up(i0), up(i1)], v3.mul(outDir, -1), STEEL_DARK);
    face(out, [up(o0), up(o1), up(i1), up(i0)], [0, 0, 1], k % 2 ? STEEL : WALL);
    face(out, [o1, o0, i0, i1], [0, 0, -1], STEEL_DARK);
    // landing lights round the iris, pointing the way in
    const lp = lerp(at(Fi - 0.3, k, Fz + Fh * 0.5), at(Fi - 0.3, k + 1, Fz + Fh * 0.5), 0.5);
    out.push({ pts: [v3.add(lp, [0, 0, 1.2]), v3.add(lp, [Math.sin(mid) * 1.2, -Math.cos(mid) * 1.2, 0]), v3.add(lp, [0, 0, -1.2]), v3.add(lp, [-Math.sin(mid) * 1.2, Math.cos(mid) * 1.2, 0])], n: null, c: [120, 230, 255], kind: 'lamp', tag: 'nav' });
  }
  // ── the iris: eight armored petals, each from a side of the frame to the middle; drawn back into the frame as it
  // opens, turning a little as they go ──
  const Iz = Fz + Fh * 0.45;
  for (let k = 0; k < 8; k++) {
    const p0 = at(Fi + 1, k, Iz), p1 = at(Fi + 1, k + 1, Iz), m = lerp(p0, p1, 0.5), tw = dk * 0.35, ta = ang(k + 0.5) + tw;
    const tipR = (1 - dk) * 0 + dk * (Fi - 4), tip = [Math.cos(ta) * tipR, Math.sin(ta) * tipR, Iz + 0.4];
    const near0 = lerp(p0, m, dk * 0.5), near1 = lerp(p1, m, dk * 0.5);
    out.push({ pts: [near0, near1, dk > 0.99 ? m : tip], n: null, c: k % 2 ? [92, 96, 104] : [76, 80, 88], kind: 'ext' });
    // (a chevron of hazard yellow down its middle, to see it from above)
    const c0 = lerp(m, tip, 0.15), c1 = lerp(m, tip, 0.85);
    out.push({ pts: [v3.add(lerp(near0, near1, 0.42), [0, 0, 0.2]), v3.add(lerp(near0, near1, 0.58), [0, 0, 0.2]), v3.add(c1, [0, 0, 0.2]), v3.add(c0, [0, 0, 0.2])], n: null, c: STRIPE_Y, kind: 'ext', fine: true });
  }
  // ── four pillars from the frame's corners, evenly round it, climbing in to the watch tower; a ring of braces ──
  const Tz = B.towerZ, Tr = B.towerR, tops = [];
  for (const k of [0, 2, 4, 6]) {
    const foot = at(Rf - B.frameW / 2, k, Fz + Fh), top = at(Tr - 1, k, Tz);
    beam(out, foot, top, 2.4, STEEL_DARK);
    tops.push(lerp(foot, top, 0.5));
  }
  for (let i = 0; i < 4; i++) beam(out, tops[i], tops[(i + 1) % 4], 1.2, STEEL, { fine: true });
  // ── the watch tower: a deck, a band of lit windows, a roof, a mast and its beacon ──
  prism(out, 0, 0, Tr, 8, Tz - 4, Tz + 4, WALL_DARK);
  for (let k = 0; k < 8; k++) {
    // windows: each side a lit pane between posts
    const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2, R = Tr - 0.6, P = (a, z) => [Math.cos(a) * R, Math.sin(a) * R, z];
    const mid = (a0 + a1) / 2, d = [Math.cos(mid), Math.sin(mid), 0];
    face(out, [P(a0 + 0.06, Tz + 4), P(a1 - 0.06, Tz + 4), P(a1 - 0.06, Tz + 10), P(a0 + 0.06, Tz + 10)], d, WINDOW, { kind: 'lamp' });
    face(out, [P(a1 - 0.06, Tz + 4), P(a1 + 0.06, Tz + 4), P(a1 + 0.06, Tz + 10), P(a1 - 0.06, Tz + 10)], d, STEEL_DARK);
  }
  prism(out, 0, 0, Tr + 1.5, 8, Tz + 10, Tz + 12, STEEL);
  for (let k = 0; k < 8; k++) { const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2, R = Tr + 1.5; face(out, [[Math.cos(a0) * R, Math.sin(a0) * R, Tz + 12], [Math.cos(a1) * R, Math.sin(a1) * R, Tz + 12], [0, 0, Tz + 20]], [Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2), 0.6], WALL_DARK); }
  box(out, 0, 0, 0, 0.6, 0.6, Tz + 20, Tz + 40, STEEL);
  out.push({ pts: [[-1.2, 0, Tz + 41], [0, 1.2, Tz + 40], [1.2, 0, Tz + 41], [0, -1.2, Tz + 42]], n: null, c: [255, 50, 40], kind: 'lamp', tag: 'beacon' });
  // its floor, from under it
  face(out, Array.from({ length: 8 }, (_, i) => [Math.cos((i / 8) * Math.PI * 2) * Tr, Math.sin((i / 8) * Math.PI * 2) * Tr, Tz - 4]), [0, 0, -1], STEEL_DARK);
  // ── inside, on the ground: the pad under the iris, its ring and its lights; the works' tanks round the wall ──
  face(out, Array.from({ length: 8 }, (_, i) => at(B.padR, i, 0.3)), [0, 0, 1], PAD);
  for (let k = 0; k < 8; k++) {
    const a0 = at(B.padR - 6, k, 0.4), a1 = at(B.padR - 6, k + 1, 0.4), b0 = at(B.padR - 9, k, 0.4), b1 = at(B.padR - 9, k + 1, 0.4);
    face(out, [a0, a1, b1, b0], [0, 0, 1], PAD_MARK);
    const L = at(B.padR - 1, k, 0.6);
    out.push({ pts: [[L[0] - 0.9, L[1], 0.6], [L[0], L[1] + 0.9, 0.6], [L[0] + 0.9, L[1], 0.6], [L[0], L[1] - 0.9, 0.6]], n: null, c: [120, 230, 255], kind: 'lamp', tag: 'nav', fine: true });
  }
  for (let k = 0; k < 8; k++) {
    // round each side's inner face: two tanks and a pump house
    const a = ang(k + 0.5), r = Ri - 22, x = Math.cos(a) * r, y = Math.sin(a) * r, t = [-Math.sin(a), Math.cos(a)];
    for (const s of [-1, 1]) prism(out, x + t[0] * s * 20, y + t[1] * s * 20, 8, 8, 0, 18 + (k % 3) * 4, k % 2 ? [150, 132, 96] : [124, 128, 134], { fine: true });
    box(out, x, y, a, 6, 9, 0, 9, WALL, { fine: true });
  }
  cache.set(dk, out);
  return out;
}
