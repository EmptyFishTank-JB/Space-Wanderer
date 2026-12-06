// The octagon bastion: a fortified ground port for worlds whose fauna would tear an open settlement apart (methane
// worlds, first). An octagonal industrial barrier wall, buttressed at its corners, a turret on each corner scanning for
// anything coming at it. From the top of each side an energy shield rises in facets, curving inward to an upper
// octagon frame; in that frame a mechanical iris, eight armored petals that draw back into it to let a ship down
// through. From four of the frame's corners, evenly round it, pillars climb inward to a watch tower, its windows lit
// and a beacon on its mast. Two sizes:
// - the military base: the wall 2 km across, the shield a broad dome over all of it, the iris 520 m up; inside, a
//   base: the main pad under the iris, a ring of pads, hangars, barracks, a command block, tank farms, a comms mast,
//   the roads between;
// - the outpost: a single bulb 300 m across, the iris 150 m up, one pad and the tanks of its works.
//
// The model only, in its own frame (m: x and y across the ground, z up, the middle of the pad at the origin);
// placing it on a world, the landing through the iris and the turrets' fire are to come (docs/TODO.md). Pure: no DOM.
import { v3 } from './world3d.js';
import { pack } from '../walk/raster.js';
import { hash } from '../render/gfx.js';

/**
 * The two sizes (m): the barrier wall (its corners' radius, height, thickness; its panels, stripes and ribs along a
 * side); the corner towers (radius, how far over the wall) and their turrets' scale; the shield's facets (rings: radius
 * and height, from the wall's top in to the frame); the upper frame (its corners' radius, height, beams); the watch
 * tower (its cabin's floor, its radius); the pad under the iris; the shield texel (m).
 */
export const BASTION_KINDS = {
  outpost: {
    id: 'outpost', wallR: 150, wallH: 30, wallT: 6, panels: 6, stripes: 14, lamps: 3, cornerR: 13, cornerUp: 10, turret: 1.5,
    rings: (Ri, H, F) => [[Ri + 1, H + 1], [Ri - 6, H + 52], [F.frameR + 26, H + 98], [F.frameR + 1, F.frameZ]],
    frameR: 92, frameZ: 150, frameW: 9, frameH: 7, towerZ: 236, towerR: 15, beam: 2.4, padR: 58, texM: 1.4, gap: 70, capT: 6, decks: 3, deckH: 9,
  },
  base: {
    id: 'base', wallR: 1000, wallH: 45, wallT: 12, panels: 16, stripes: 40, lamps: 8, cornerR: 34, cornerUp: 18, turret: 3.8,
    rings: (Ri, H, F) => [[Ri + 1, H + 1], [Ri * 0.955, H + 170], [Ri * 0.76, H + 330], [Ri * 0.48, H + 440], [F.frameR + 1, F.frameZ]],
    frameR: 220, frameZ: 520, frameW: 18, frameH: 12, towerZ: 760, towerR: 32, beam: 7, padR: 150, texM: 5, gap: 180, capT: 14, decks: 4, deckH: 20,
  },
};
/** The outpost's dimensions (the size bastionMesh draws unless told otherwise). */
export const BASTION = BASTION_KINDS.outpost;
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
 * The bastion (faces as models.js's: { pts, n, c, kind, tag, fine, spin }), its iris open by doorK (0 shut, 1 open),
 * of a size ('base' or 'outpost') and a style: 'spire', its four pillars climbing in to the watch tower over the
 * frame; or 'canopy', the pillars going straight up and the tower a cover over the opening on them, a ship coming in
 * under it between the pillars and down through the iris.
 * The shield's faces are kind 'shield' (render.js draws them through their lattice, glowing, from either side).
 */
export function bastionMesh(doorK = 0, size = 'outpost', style = 'spire') {
  const B = BASTION_KINDS[size] || BASTION, dk = Math.round(Math.max(0, Math.min(1, doorK)) * 8) / 8, key = `${B.id}:${style}:${dk}`;
  if (cache.has(key)) return cache.get(key);
  const out = [], Ro = B.wallR, Ri = B.wallR - B.wallT, H = B.wallH, sc = B.towerR / 15; // (sc: the tower's and the lights' scale)
  // ── the barrier wall: each side its outer face (rust panels between steel), inner face, top; a band of hazard
  // stripes under its top outside; ribs down its outer face; amber lamps along its top ──
  for (let k = 0; k < 8; k++) {
    const k1 = k + 1, mid = ang(k + 0.5), outDir = [Math.cos(mid), Math.sin(mid), 0];
    const o0 = at(Ro, k, 0), o1 = at(Ro, k1, 0), i0 = at(Ri, k, 0), i1 = at(Ri, k1, 0), up = (p, z) => [p[0], p[1], z];
    // (the outer face in three bands: a plinth, the panels, the stripe band and a coping)
    const P = B.panels, S = B.stripes, b0 = H * 0.2, s0 = H - H / 6, s1 = H - H / 15;
    face(out, [o0, o1, up(o1, b0), up(o0, b0)], outDir, WALL_DARK);
    for (let j = 0; j < P; j++) { const a = lerp(o0, o1, j / P), b = lerp(o0, o1, (j + 1) / P); face(out, [up(a, b0), up(b, b0), up(b, s0), up(a, s0)], outDir, j % 2 ? RUST : WALL); }
    for (let j = 0; j < S; j++) { const a = lerp(o0, o1, j / S), b = lerp(o0, o1, (j + 1) / S); face(out, [up(a, s0), up(b, s0), up(b, s1), up(a, s1)], outDir, j % 2 ? STRIPE_K : STRIPE_Y); }
    face(out, [up(o0, s1), up(o1, s1), up(o1, H), up(o0, H)], outDir, WALL_DARK);
    face(out, [i1, i0, up(i0, H), up(i1, H)], v3.mul(outDir, -1), WALL);
    face(out, [up(o0, H), up(o1, H), up(i1, H), up(i0, H)], [0, 0, 1], WALL_DARK);
    // ribs: buttress plates standing out from the panels
    const rib = B.wallT / 5;
    for (let j = 1; j < P; j++) { const p = lerp(o0, o1, j / P); box(out, p[0] + outDir[0] * rib, p[1] + outDir[1] * rib, mid, rib * 1.2, rib * 1.5, 0, s0 + 1, STEEL_DARK, { fine: true }); }
    // lamps along its top, inside and out
    for (let j = 1; j <= B.lamps; j++) { const p = lerp(at(Ro + 0.2, k, (s0 + s1) / 2), at(Ro + 0.2, k1, (s0 + s1) / 2), j / (B.lamps + 1)); const s = 0.9 * sc, t = [-Math.sin(mid), Math.cos(mid), 0]; out.push({ pts: [v3.add(p, v3.mul(t, -s)), v3.add(p, [0, 0, s]), v3.add(p, v3.mul(t, s)), v3.add(p, [0, 0, -s])], n: null, c: [255, 190, 90], kind: 'lamp', fine: true }); }
  }
  // ── the corners: a buttress tower each, and a turret on it, scanning ──
  for (let k = 0; k < 8; k++) {
    const c = at(Ro - 1, k, 0), a = ang(k), tz = H + B.cornerUp, T = B.turret, cr = B.cornerR; // (T: the turret's scale)
    prism(out, c[0], c[1], cr, 8, 0, tz, WALL_DARK);
    // a stripe round its crown
    prism(out, c[0], c[1], cr * 1.015, 8, tz - cr * 0.3, tz - cr * 0.12, STRIPE_Y, {}, false);
    // the turret: a ring, a head, twin barrels out over the ground; all of it turning on its ring
    const spin = { c: [c[0], c[1], 0], ax: [0, 0, 1], w: (k % 2 ? 0.22 : -0.17) * (1 + (k % 3) * 0.15) };
    prism(out, c[0], c[1], 5 * T, 8, tz, tz + 2.5 * T, STEEL_DARK, { spin });
    box(out, c[0], c[1], a, 4.5 * T, 3.5 * T, tz + 2.5 * T, tz + 6.5 * T, STEEL, { spin });
    for (const s of [-1.3 * T, 1.3 * T]) {
      const side = [-Math.sin(a) * s, Math.cos(a) * s, 0], from = v3.add([c[0], c[1], tz + 4.5 * T], v3.add(side, [Math.cos(a) * 4 * T, Math.sin(a) * 4 * T, 0])), to = v3.add(from, [Math.cos(a) * 11 * T, Math.sin(a) * 11 * T, 0.8 * T]);
      beam(out, from, to, 0.55 * T, STEEL_DARK, { spin });
    }
    const eye = [c[0] + Math.cos(a) * 4.6 * T, c[1] + Math.sin(a) * 4.6 * T, tz + 5.4 * T];
    out.push({ pts: [eye, [eye[0] - Math.sin(a) * 0.8 * T, eye[1] + Math.cos(a) * 0.8 * T, eye[2]], [eye[0], eye[1], eye[2] + 0.7 * T]], n: null, c: [255, 60, 40], kind: 'lamp', tag: 'beacon', spin });
  }
  // ── the shield: from the top of each side, facets curving in to the frame; glowing seams at its corners ──
  const tex = shieldTexture(), rings = B.rings(Ri, H, B);
  for (let k = 0; k < 8; k++) for (let i = 0; i + 1 < rings.length; i++) {
    const [r0, z0] = rings[i], [r1, z1] = rings[i + 1], a0 = at(r0, k, z0), b0 = at(r0, k + 1, z0), a1 = at(r1, k, z1), b1 = at(r1, k + 1, z1);
    const TX = B.texM, L0 = v3.len(v3.sub(b0, a0)) / TX, L1 = v3.len(v3.sub(b1, a1)) / TX, sl = v3.len(v3.sub(a1, a0)) / TX, v0 = i * 26;
    // (texels a meter and a half each, the hexagons some twenty meters across; at the base's size, twice that)
    out.push({ pts: [a0, b0, b1, a1], uv: [[0, v0], [L0, v0], [(L0 + L1) / 2, v0 + sl], [(L0 - L1) / 2, v0 + sl]], n: null, c: SHIELD_EDGE, kind: 'shield', tex });
    // the seam up its corner, glowing
    const s0 = at(r0, k, z0), s1 = at(r1, k, z1), tg = [-Math.sin(ang(k)) * 0.7 * sc, Math.cos(ang(k)) * 0.7 * sc, 0];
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
    const g = 1.2 * sc;
    out.push({ pts: [v3.add(lp, [0, 0, g]), v3.add(lp, [Math.sin(mid) * g, -Math.cos(mid) * g, 0]), v3.add(lp, [0, 0, -g]), v3.add(lp, [-Math.sin(mid) * g, Math.cos(mid) * g, 0])], n: null, c: [120, 230, 255], kind: 'lamp', tag: 'nav' });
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
  let Tz = B.towerZ;
  const Tr = B.towerR;
  if (style === 'canopy') {
    // ── four pillars straight up from the frame's corners, evenly round it; on them a cover over the opening: an
    // armored octagonal canopy, its underside lit to bring a ship in, room under it for the ship to come in between
    // the pillars and down through the iris; on it the tower, a small station of its own over the whole of it ──
    const cz = Fz + Fh + B.gap, ct = B.capT, cr = Rf + B.frameW * 0.6, bw = B.beam * 1.6;
    for (const k of [0, 2, 4, 6]) {
      const p = at(Rf - B.frameW / 2, k, 0);
      box(out, p[0], p[1], ang(k), bw, bw, Fz + Fh, cz, STEEL_DARK);
      for (const z0 of [Fz + Fh, cz - 6 * sc]) box(out, p[0], p[1], ang(k), bw * 1.05, bw * 1.05, z0, z0 + 6 * sc, STRIPE_Y, { fine: true }); // (hazard bands at its foot and its head)
    }
    face(out, Array.from({ length: 8 }, (_, k) => at(cr, k, cz)), [0, 0, -1], STEEL_DARK);
    for (let k = 0; k < 8; k++) {
      const mid = ang(k + 0.5), outDir = [Math.cos(mid), Math.sin(mid), 0];
      const r0 = at(cr, k, cz), r1 = at(cr, k + 1, cz), u0 = at(cr, k, cz + ct), u1 = at(cr, k + 1, cz + ct);
      face(out, [r0, r1, u1, u0], outDir, k % 2 ? STEEL : WALL);
      // the underside's lights: a ring round the opening's edge and one in close, leading a ship in and down
      for (const rr of [cr * 0.8, cr * 0.42]) {
        const L = lerp(at(rr, k, cz - 0.4), at(rr, k + 1, cz - 0.4), 0.5), g = 1.4 * sc;
        out.push({ pts: [[L[0] - g, L[1], L[2]], [L[0], L[1] + g, L[2]], [L[0] + g, L[1], L[2]], [L[0], L[1] - g, L[2]]], n: null, c: rr > cr * 0.6 ? [120, 230, 255] : [255, 236, 190], kind: 'lamp', tag: rr > cr * 0.6 ? 'nav' : undefined });
      }
    }
    // a hazard ring round the canopy's rim, for a pilot looking up at it from the way in
    for (let k = 0; k < 16; k++) { const a0 = at(cr + 0.3, k / 2, cz + ct * 0.35), a1 = at(cr + 0.3, (k + 1) / 2, cz + ct * 0.35); face(out, [a0, a1, [a1[0], a1[1], cz + ct * 0.65], [a0[0], a0[1], cz + ct * 0.65]], [Math.cos(ang(k / 2 + 0.25)), Math.sin(ang(k / 2 + 0.25)), 0], k % 2 ? STRIPE_K : STRIPE_Y, { fine: true }); }
    // the station on it: its decks the canopy's whole width, each a little in from the one under it; lit windows
    // round every deck, a stripe at each deck's edge; on its roof a pad for small craft, a comms mast and its dish,
    // and the beacon
    const D = B.decks, dh = B.deckH;
    let zb = cz + ct, rTop = cr;
    for (let d = 0; d < D; d++) {
      const r = cr * (1 - 0.07 * d), rn = d + 1 < D ? cr * (1 - 0.07 * (d + 1)) : 0, z1 = zb + dh;
      for (let k = 0; k < 8; k++) {
        const mid = ang(k + 0.5), outDir = [Math.cos(mid), Math.sin(mid), 0];
        const a0 = at(r, k, zb), a1 = at(r, k + 1, zb);
        face(out, [a0, a1, [a1[0], a1[1], z1], [a0[0], a0[1], z1]], outDir, (k + d) % 2 ? WALL : STEEL);
        // its windows: a lit band along each side, in three panes
        for (let j = 0; j < 3; j++) {
          const w0 = lerp(at(r + 0.3 * sc, k, 0), at(r + 0.3 * sc, k + 1, 0), 0.06 + j * 0.31), w1 = lerp(at(r + 0.3 * sc, k, 0), at(r + 0.3 * sc, k + 1, 0), 0.31 + j * 0.31);
          face(out, [[w0[0], w0[1], zb + dh * 0.35], [w1[0], w1[1], zb + dh * 0.35], [w1[0], w1[1], zb + dh * 0.68], [w0[0], w0[1], zb + dh * 0.68]], outDir, WINDOW, { kind: 'lamp', fine: d > 0 });
        }
        // its roof: the ring between it and the deck over it (the top deck's, all of it)
        const b0 = at(r, k, z1), b1 = at(r, k + 1, z1), c0 = rn ? at(rn, k, z1) : [0, 0, z1], c1 = rn ? at(rn, k + 1, z1) : [0, 0, z1];
        face(out, rn ? [b0, b1, c1, c0] : [b0, b1, c0], [0, 0, 1], d % 2 ? WALL_DARK : RUST);
        face(out, [b0, b1, [b1[0], b1[1], z1 - 0.8 * sc], [b0[0], b0[1], z1 - 0.8 * sc]].map((q) => [q[0] * 1.004, q[1] * 1.004, q[2]]), outDir, STRIPE_Y, { fine: true });
      }
      zb = z1; rTop = r;
    }
    // the roof: a pad for small craft, a comms mast with its dish, the beacon
    const roof = zb + 0.3, pr = rTop * 0.32;
    face(out, Array.from({ length: 8 }, (_, k) => at(pr, k, roof)), [0, 0, 1], PAD);
    for (let k = 0; k < 8; k++) face(out, [at(pr * 0.9, k, roof + 0.1), at(pr * 0.9, k + 1, roof + 0.1), at(pr * 0.8, k + 1, roof + 0.1), at(pr * 0.8, k, roof + 0.1)], [0, 0, 1], PAD_MARK, { fine: true });
    const mx = rTop * 0.62, my = 0;
    box(out, mx, my, 0, 0.8 * sc, 0.8 * sc, zb, zb + 30 * sc, STEEL);
    for (let k = 0; k < 8; k++) { const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2, dr = 6 * sc; out.push({ pts: [[mx, my, zb + 22 * sc], [mx + Math.cos(a0) * dr * 0.4 - dr * 0.6, my + Math.sin(a0) * dr, zb + 22 * sc + Math.cos(a0) * dr], [mx + Math.cos(a1) * dr * 0.4 - dr * 0.6, my + Math.sin(a1) * dr, zb + 22 * sc + Math.cos(a1) * dr]], n: null, c: [196, 200, 206], kind: 'ext' }); }
    out.push({ pts: [[mx - 1.2 * sc, my, zb + 31 * sc], [mx, my + 1.2 * sc, zb + 30 * sc], [mx + 1.2 * sc, my, zb + 31 * sc], [mx, my - 1.2 * sc, zb + 32 * sc]], n: null, c: [255, 50, 40], kind: 'lamp', tag: 'beacon' });
    box(out, -rTop * 0.6, rTop * 0.25, 0.4, 3 * sc, 5 * sc, zb, zb + 6 * sc, STEEL_DARK, { fine: true }); // (a plant house on the roof)
    Tz = zb;
  } else {
    // ── four pillars from the frame's corners, evenly round it, climbing in to the watch tower; a ring of braces ──
    const tops = [];
    for (const k of [0, 2, 4, 6]) {
      const foot = at(Rf - B.frameW / 2, k, Fz + Fh), top = at(Tr - 1, k, Tz);
      beam(out, foot, top, B.beam, STEEL_DARK);
      tops.push(lerp(foot, top, 0.5));
    }
    for (let i = 0; i < 4; i++) beam(out, tops[i], tops[(i + 1) % 4], B.beam / 2, STEEL, { fine: true });
  }
  if (style !== 'canopy') {
    // ── the watch tower: a deck, a band of lit windows, a roof, a mast and its beacon ──
    prism(out, 0, 0, Tr, 8, Tz - 4 * sc, Tz + 4 * sc, WALL_DARK);
    for (let k = 0; k < 8; k++) {
      // windows: each side a lit pane between posts
      const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2, R = Tr - 0.6 * sc, P = (a, z) => [Math.cos(a) * R, Math.sin(a) * R, z];
      const mid = (a0 + a1) / 2, d = [Math.cos(mid), Math.sin(mid), 0];
      face(out, [P(a0 + 0.06, Tz + 4 * sc), P(a1 - 0.06, Tz + 4 * sc), P(a1 - 0.06, Tz + 10 * sc), P(a0 + 0.06, Tz + 10 * sc)], d, WINDOW, { kind: 'lamp' });
      face(out, [P(a1 - 0.06, Tz + 4 * sc), P(a1 + 0.06, Tz + 4 * sc), P(a1 + 0.06, Tz + 10 * sc), P(a1 - 0.06, Tz + 10 * sc)], d, STEEL_DARK);
    }
    prism(out, 0, 0, Tr + 1.5 * sc, 8, Tz + 10 * sc, Tz + 12 * sc, STEEL);
    for (let k = 0; k < 8; k++) { const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2, R = Tr + 1.5 * sc; face(out, [[Math.cos(a0) * R, Math.sin(a0) * R, Tz + 12 * sc], [Math.cos(a1) * R, Math.sin(a1) * R, Tz + 12 * sc], [0, 0, Tz + 20 * sc]], [Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2), 0.6], WALL_DARK); }
    box(out, 0, 0, 0, 0.6 * sc, 0.6 * sc, Tz + 20 * sc, Tz + 40 * sc, STEEL);
    out.push({ pts: [[-1.2 * sc, 0, Tz + 41 * sc], [0, 1.2 * sc, Tz + 40 * sc], [1.2 * sc, 0, Tz + 41 * sc], [0, -1.2 * sc, Tz + 42 * sc]], n: null, c: [255, 50, 40], kind: 'lamp', tag: 'beacon' });
    // its floor, from under it
    face(out, Array.from({ length: 8 }, (_, i) => [Math.cos((i / 8) * Math.PI * 2) * Tr, Math.sin((i / 8) * Math.PI * 2) * Tr, Tz - 4 * sc]), [0, 0, -1], STEEL_DARK);
  }
  // ── inside, on the ground: the pad under the iris, its ring and its lights; the works' tanks round the wall ──
  face(out, Array.from({ length: 8 }, (_, i) => at(B.padR, i, 0.3)), [0, 0, 1], PAD);
  for (let k = 0; k < 8; k++) {
    const a0 = at(B.padR * 0.9, k, 0.4), a1 = at(B.padR * 0.9, k + 1, 0.4), b0 = at(B.padR * 0.85, k, 0.4), b1 = at(B.padR * 0.85, k + 1, 0.4);
    face(out, [a0, a1, b1, b0], [0, 0, 1], PAD_MARK);
    const L = at(B.padR - 1, k, 0.6), g = 0.9 * sc;
    out.push({ pts: [[L[0] - g, L[1], 0.6], [L[0], L[1] + g, 0.6], [L[0] + g, L[1], 0.6], [L[0], L[1] - g, 0.6]], n: null, c: [120, 230, 255], kind: 'lamp', tag: 'nav', fine: true });
  }
  if (B.id === 'base') baseWorks(out, B, Ri);
  else {
  for (let k = 0; k < 8; k++) {
    // round each side's inner face: two tanks and a pump house
    const a = ang(k + 0.5), r = Ri - 22, x = Math.cos(a) * r, y = Math.sin(a) * r, t = [-Math.sin(a), Math.cos(a)];
    for (const s of [-1, 1]) prism(out, x + t[0] * s * 20, y + t[1] * s * 20, 8, 8, 0, 18 + (k % 3) * 4, k % 2 ? [150, 132, 96] : [124, 128, 134], { fine: true });
    box(out, x, y, a, 6, 9, 0, 9, WALL, { fine: true });
  }
  }
  cache.set(key, out);
  return out;
}

const ROAD = [46, 48, 53], APRON = [92, 88, 82], HANGAR = [96, 100, 108], HANGAR_DOOR = [132, 136, 142];
/** An octagonal pad on the ground: its plate, a ring of hazard yellow, lights round it. */
function pad(out, x, y, r) {
  const P = (rr, k, z) => [x + Math.cos(ang(k)) * rr, y + Math.sin(ang(k)) * rr, z];
  face(out, Array.from({ length: 8 }, (_, k) => P(r, k, 0.35)), [0, 0, 1], PAD);
  for (let k = 0; k < 8; k++) {
    face(out, [P(r * 0.9, k, 0.45), P(r * 0.9, k + 1, 0.45), P(r * 0.84, k + 1, 0.45), P(r * 0.84, k, 0.45)], [0, 0, 1], PAD_MARK, { fine: true });
    const L = P(r + 1, k, 0.7), g = 1.4;
    out.push({ pts: [[L[0] - g, L[1], 0.7], [L[0], L[1] + g, 0.7], [L[0] + g, L[1], 0.7], [L[0], L[1] - g, 0.7]], n: null, c: [120, 230, 255], kind: 'lamp', tag: 'nav', fine: true });
  }
}
/** A strip of road on the ground from a to b (x, y), w wide. */
function road(out, a, b, w) {
  const d = v3.norm([b[0] - a[0], b[1] - a[1], 0]), s = [-d[1] * w / 2, d[0] * w / 2, 0], A = [a[0], a[1], 0.2], Bp = [b[0], b[1], 0.2];
  face(out, [v3.sub(A, s), v3.add(A, s), v3.add(Bp, s), v3.sub(Bp, s)], [0, 0, 1], ROAD);
}
/**
 * The military base inside the wall: the main pad under the iris, roads out from it to a ring road, a ring of pads
 * beyond, hangars facing in to the main pad, a command block with its lit windows and mast, barracks in rows along
 * the wall, tank farms in the corners, a comms mast and its dish.
 */
function baseWorks(out, B, Ri) {
  const sec = (k, r) => [Math.cos(ang(k + 0.5)) * r, Math.sin(ang(k + 0.5)) * r], cor = (k, r) => [Math.cos(ang(k)) * r, Math.sin(ang(k)) * r];
  // the apron: the whole floor inside the wall paved
  face(out, Array.from({ length: 8 }, (_, k) => [...cor(k, Ri - 1), 0.1]), [0, 0, 1], APRON);
  // the roads: a ring road, spokes from the main pad out to it and on to the ring of pads
  for (let k = 0; k < 8; k++) {
    road(out, cor(k, 440), cor(k + 1, 440), 22);
    road(out, sec(k, B.padR + 4), sec(k, 430), 16);
    road(out, cor(k, 450), cor(k, 560), 14);
  }
  // the pads: the main one under the iris, eight more on a ring
  pad(out, 0, 0, B.padR);
  for (let k = 0; k < 8; k++) { const [x, y] = cor(k, 620); pad(out, x, y, 44); }
  // hangars, between the spokes, their doors toward the middle
  for (let k = 0; k < 8; k++) {
    if (k === 0 || k === 4) continue; // (the command block and the comms mast have those)
    const a = ang(k + 0.5), [x, y] = sec(k, 300), ca = Math.cos(a), sa = Math.sin(a);
    box(out, x, y, a + Math.PI / 2, 45, 32, 0, 26, HANGAR);
    // its roof: a low ridge along it
    const P = (u, v, z) => [x + u * -sa + v * ca, y + u * ca + v * sa, z];
    face(out, [P(-45, -32, 26), P(45, -32, 26), P(45, 0, 36), P(-45, 0, 36)], [-ca, -sa, 1], STEEL_DARK);
    face(out, [P(45, 32, 26), P(-45, 32, 26), P(-45, 0, 36), P(45, 0, 36)], [ca, sa, 1], STEEL);
    // its great door, toward the main pad, and a hazard stripe over it
    face(out, [P(-36, -32.4, 0), P(36, -32.4, 0), P(36, -32.4, 22), P(-36, -32.4, 22)], [-ca, -sa, 0], HANGAR_DOOR, { fine: true });
    face(out, [P(-36, -32.6, 22), P(36, -32.6, 22), P(36, -32.6, 24), P(-36, -32.6, 24)], [-ca, -sa, 0], STRIPE_Y, { fine: true });
  }
  // warehouses either side of each outer pad, and the base's vehicles parked by each hangar
  for (let k = 0; k < 8; k++) {
    const a = ang(k), ca = Math.cos(a), sa = Math.sin(a);
    for (const s of [-1, 1]) { const r = 620, t = s * 95; box(out, ca * r - sa * t, sa * r + ca * t, a, 22, 34, 0, 18, k % 2 ? WALL : WALL_DARK, { fine: true }); }
    if (k === 0 || k === 4) continue;
    const b = ang(k + 0.5);
    for (let j = 0; j < 6; j++) { const r = 245 - (j % 2) * 9, t = -25 + Math.floor(j / 2) * 25, x = Math.cos(b) * r - Math.sin(b) * t, y = Math.sin(b) * r + Math.cos(b) * t; box(out, x, y, b, 3, 7, 0, 3.5, j % 3 ? [120, 116, 84] : [84, 92, 78], { fine: true }); }
  }
  // radar domes, on two of the corners' sides
  for (const k of [2, 6]) { const [x, y] = sec(k, 760); prism(out, x, y, 22, 12, 0, 12, WALL_DARK); prism(out, x, y, 16, 12, 12, 22, [214, 216, 218]); prism(out, x, y, 9, 12, 22, 28, [214, 216, 218]); }
  // the command block: a tall slab, bands of lit windows, a mast on its roof
  { const a = ang(0.5), [x, y] = sec(0, 290);
    box(out, x, y, a, 30, 30, 0, 64, WALL);
    for (const z of [18, 34, 50]) box(out, x, y, a, 30.4, 30.4, z, z + 4, WINDOW, { kind: 'lamp', fine: true });
    box(out, x, y, 0, 1.5, 1.5, 64, 110, STEEL);
    out.push({ pts: [[x - 2.5, y, 111], [x, y + 2.5, 110], [x + 2.5, y, 111], [x, y - 2.5, 112]], n: null, c: [255, 50, 40], kind: 'lamp', tag: 'beacon' }); }
  // the comms mast and its dish
  { const [x, y] = sec(4, 290);
    beam(out, [x, y, 0], [x, y, 150], 3, STEEL_DARK);
    for (let k = 0; k < 8; k++) { const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2; out.push({ pts: [[x, y + 6, 140], [x + Math.cos(a0) * 22, y + 14, 140 + Math.sin(a0) * 22], [x + Math.cos(a1) * 22, y + 14, 140 + Math.sin(a1) * 22]], n: null, c: [190, 194, 200], kind: 'ext' }); }
    out.push({ pts: [[x - 2, y, 152], [x, y + 2, 151], [x + 2, y, 152], [x, y - 2, 153]], n: null, c: [255, 50, 40], kind: 'lamp', tag: 'beacon' }); }
  // barracks: rows of long blocks inside each side of the wall, their windows lit
  for (let k = 0; k < 8; k++) {
    const a = ang(k + 0.5);
    for (let row = 0; row < 2; row++) for (let j = -2; j <= 2; j++) {
      const r = Ri - 110 - row * 46, t = j * 120, x = Math.cos(a) * r - Math.sin(a) * t, y = Math.sin(a) * r + Math.cos(a) * t;
      box(out, x, y, a + Math.PI / 2, 46, 13, 0, 13, row ? WALL_DARK : WALL, { fine: true });
      box(out, x, y, a + Math.PI / 2, 46.3, 13.3, 7, 9, WINDOW, { kind: 'lamp', fine: true });
    }
  }
  // tank farms in the corners: methane and fuel, a cluster of six each
  for (let k = 0; k < 8; k++) {
    const [x0, y0] = cor(k, Ri - 120);
    for (let j = 0; j < 6; j++) {
      const a = (j / 6) * Math.PI * 2, x = x0 + Math.cos(a) * 34, y = y0 + Math.sin(a) * 34;
      prism(out, x, y, 13, 8, 0, 26 + (j % 2) * 8, j % 3 === 0 ? [160, 140, 100] : [140, 144, 150], { fine: true });
    }
  }
}
