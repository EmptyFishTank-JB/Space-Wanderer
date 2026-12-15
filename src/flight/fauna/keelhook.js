// The Keelhook's shape (fauna.js has its life), from its sheet (assets/concepts/fauna/keelhook/keelhook-sheet.webp). Pure: no DOM.
import { v3, FLAP_FRAMES, wrapFrame, faceOut, meshCache } from './shape.js';

// (its sheet's colors: golden-brown plates over a pale belly, purple claws tipped with bone, fins of translucent mauve
// rimmed and veined with gold, red gills, black hooks)
const GOLD = [226, 170, 72], BRONZE = [178, 122, 54], UMBER = [104, 70, 38], BELLY = [228, 208, 166], BELLY_DARK = [190, 168, 128];
const CLAW = [72, 54, 120], CLAW_PLATE = [100, 78, 156], BONE = [236, 224, 198], BONE_DARK = [204, 190, 160];
const FIN = [246, 174, 64], FIN_ROOT = [176, 120, 124], VEIN = [168, 102, 40], LEG = [212, 170, 98], SHIN = [232, 200, 136];
const GILL = [240, 50, 40], GILL_DARK = [184, 28, 34], EYE = [24, 18, 28], HOOK = [24, 20, 30], BEAK = [214, 184, 124];
const mix = (a, b, f) => a.map((x, i) => Math.round(x + (b[i] - x) * f));

/** A point along a smooth curve through the points P (Catmull-Rom), t from 0 at the first to 1 at the last. */
function along(P, t) {
  const f = Math.min(Math.max(t, 0), 1) * (P.length - 1), i = Math.min(Math.floor(f), P.length - 2), u = f - i;
  const a = P[Math.max(i - 1, 0)], b = P[i], c = P[i + 1], d = P[Math.min(i + 2, P.length - 1)];
  return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u * u));
}

// the body down the middle (x, half-width, half-height, middle's height): the neck, broadest a third of the way back,
// a thin tail lifting a little to its fan
const BODY = [[0.98, 0.17, 0.16, 0], [0.7, 0.21, 0.19, 0.03], [0.35, 0.23, 0.21, 0.05], [-0.05, 0.22, 0.2, 0.05], [-0.5, 0.19, 0.17, 0.04], [-0.9, 0.14, 0.13, 0.03], [-1.22, 0.09, 0.085, 0.04], [-1.5, 0.05, 0.05, 0.08]];
// (its section: a ridged back, rounded flanks, a flat belly; y and z over its half-width and half-height)
const HULL = [[0, 1.15], [0.95, 0.45], [0.92, -0.55], [0, -1], [-0.92, -0.55], [-0.95, 0.45]];
/** The body's section at x: [half-width, half-height, middle's height], between the table's rows. */
function bodyAt(x) {
  if (x >= BODY[0][0]) return BODY[0].slice(1);
  for (let i = 0; i + 1 < BODY.length; i++) if (x <= BODY[i][0] && x >= BODY[i + 1][0]) { const f = (BODY[i][0] - x) / (BODY[i][0] - BODY[i + 1][0]); return [1, 2, 3].map((k) => BODY[i][k] + (BODY[i + 1][k] - BODY[i][k]) * f); }
  return BODY[BODY.length - 1].slice(1);
}
const section = (x, s = 1) => { const [ry, rz, zc] = bodyAt(x); return HULL.map(([cy, cz]) => [x, cy * ry * s, zc + cz * rz * s]); };
// its plates' fronts, neck to tail: each plate widest at its rear, over the front of the next
const PLATES = [0.95, 0.68, 0.41, 0.14, -0.13, -0.4, -0.67, -0.94, -1.2, -1.5];
// the head's rings ahead of the neck (x, half-width, half-height, middle's height), then the beak's point
const HEAD = [[1.13, 0.215, 0.2, 0], [1.27, 0.11, 0.095, -0.03]], BEAK_TIP = [1.51, 0, -0.08];

// the starboard claw's middle line, part open: out from beside the neck, round forward and in to the tip, hooking down
const CLAW_PATH = [[0.9, 0.16, -0.07], [1.04, 0.5, -0.09], [1.27, 0.83, -0.11], [1.5, 0.92, -0.15], [1.65, 0.76, -0.25], [1.74, 0.47, -0.41], [1.76, 0.2, -0.6]];
const CN = 8, CK = 5;
// (its swing about the root and about its bend, shut and how much more open: rad)
const CLAW_ROOT = [-0.12, 0.36], CLAW_BEND = [-0.06, 0.36];

// the starboard fin's rows, front to back (root's x, edge's x, edge's reach out from the middle): a straight leading
// edge swept a little forward, a rounded corner, a broad front lobe, a shallow notch, a rear lobe nearly as wide, a
// blunt trailing edge in to the tail
const FIN_ROWS = [[0.94, 1.14, 1.98], [0.86, 1.02, 2.22], [0.74, 0.72, 2.3], [0.58, 0.47, 2.24], [0.4, 0.24, 1.94], [0.2, -0.02, 1.62], [0, -0.22, 1.76], [-0.2, -0.46, 1.9], [-0.4, -0.66, 1.8], [-0.6, -0.84, 1.41], [-0.8, -0.99, 0.97], [-0.98, -1.12, 0.53], [-1.14, -1.21, 0.19]];
// (the wave: its rise, the fins held up in a shallow V, its swing, the outer half's extra swing, how many waves along
// the fin, and where it starts: the crest over the broad front lobe at frame 6 and the trough at 18, so the fins lie
// flattest, and spread widest, as the claws open widest)
const DIHEDRAL = 0.22, SWING = 0.16, WHIP = 0.22, WAVES = 1.6, WAVE_AT = 2.1;

/** A limb's segment from P to Q, a three-sided prism, radius r at P and r1 at Q. */
function limb(out, P, Q, r, r1, c) {
  const T = v3.norm(v3.sub(Q, P)), s = v3.norm(v3.cross(T, Math.abs(T[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), u = v3.cross(s, T);
  const ring = (C, rr) => [0, 1, 2].map((k) => { const a = (k / 3) * Math.PI * 2 + 0.5; return v3.add(C, v3.add(v3.mul(s, Math.cos(a) * rr), v3.mul(u, Math.sin(a) * rr))); });
  const A = ring(P, r), B = ring(Q, r1), M = v3.mul(v3.add(P, Q), 0.5);
  for (let k = 0; k < 3; k++) faceOut(out, [A[k], A[(k + 1) % 3], B[(k + 1) % 3], B[k]], M, c);
}

/**
 * A Keelhook (m: x forward, y to starboard, z up), at a frame of its swim: 3.3 m from its beak to its tail fan, a
 * long body of overlapping golden-brown plates over a pale belly, a row of spines down its back; a pointed beak, dark
 * eyes and red frilled gills; two great purple claws, plated and tipped with bone, curving out and forward round the
 * head; a wide golden wave fin down each side, veined, in two lobes; seven pairs of jointed legs underneath ending in
 * black hooks; a fan at the tail. A wave runs down each fin, front to back; the legs flex a pair after another; the
 * claws open (widest at frame 18) and close (most at frame 6).
 */
export function keelhookMesh(frame = 0) {
  frame = wrapFrame(frame);
  const key = `keelhook:${frame}`;
  if (meshCache.has(key)) return meshCache.get(key);
  const out = [], ph = (frame / FLAP_FRAMES) * Math.PI * 2, open = 0.5 - 0.5 * Math.sin(ph);
  const flip = (p, side) => [p[0], side * p[1], p[2]];

  // the body: a plate from each front to the next, then a short step in under the next plate's front
  const rings = [];
  for (let k = 0; k + 1 < PLATES.length; k++) {
    const last = k + 2 === PLATES.length;
    rings.push({ pts: section(PLATES[k], 0.84), plate: k });
    rings.push({ pts: section(last ? PLATES[k + 1] : PLATES[k + 1] + 0.02, last ? 0.7 : 1), step: !last });
  }
  for (let i = 0; i + 1 < rings.length; i++) {
    const A = rings[i].pts, B = rings[i + 1].pts, step = rings[i].step, k0 = rings[i].plate ?? 0;
    const C = [(A[0][0] + B[0][0]) / 2, 0, bodyAt((A[0][0] + B[0][0]) / 2)[2]];
    const base = k0 % 2 ? GOLD : mix(GOLD, BRONZE, 0.35);
    for (let k = 0; k < 6; k++) {
      const top = k === 0 || k === 5, belly = k === 2 || k === 3;
      const col = step ? (belly ? BELLY_DARK : UMBER) : belly ? (k0 % 2 ? BELLY : mix(BELLY, BELLY_DARK, 0.4)) : top ? base : base.map((x) => x * 0.86);
      faceOut(out, [A[k], A[(k + 1) % 6], B[(k + 1) % 6], B[k]], C, col);
    }
  }
  // (the tail's end closed, under the fan)
  const end = rings[rings.length - 1].pts, endC = [PLATES[PLATES.length - 1] + 0.05, 0, bodyAt(-1.5)[2]];
  faceOut(out, [end[0], end[1], end[2], end[3]], endC, UMBER);
  faceOut(out, [end[3], end[4], end[5], end[0]], endC, UMBER);

  // the head: the neck's ring out to the domed skull, in to the beak's base, then the beak to its point
  const head = [rings[0].pts, ...HEAD.map(([x, ry, rz, zc]) => HULL.map(([cy, cz]) => [x, cy * ry, zc + cz * rz]))];
  for (let i = 0; i < head.length; i++) for (let k = 0; k < 6; k++) {
    const A = head[i], a = A[k], b = A[(k + 1) % 6], C = [A[0][0] + 0.05, 0, A[3][2] + (A[0][2] - A[3][2]) / 2];
    if (i + 1 < head.length) faceOut(out, [a, b, head[i + 1][(k + 1) % 6], head[i + 1][k]], C, i === 0 ? (k === 0 || k === 5 ? GOLD : BRONZE) : k === 2 || k === 3 ? BELLY_DARK : mix(GOLD, BRONZE, 0.5));
    else faceOut(out, [a, b, BEAK_TIP], C, k === 0 || k === 5 ? BEAK : mix(BEAK, BRONZE, 0.4));
  }
  // its eyes, dark, high on the skull's sides
  for (const side of [-1, 1]) {
    const e = [1.17, 0.19, 0.06], n = v3.norm([0.35, side, 0.2]);
    out.push({ pts: [[e[0] + 0.06, side * (e[1] - 0.02), e[2]], [e[0], side * (e[1] + 0.008), e[2] + 0.05], [e[0] - 0.06, side * e[1], e[2]], [e[0], side * (e[1] + 0.008), e[2] - 0.05]], n, c: EYE, kind: 'ext', fine: true });
  }

  for (const side of [-1, 1]) {
    // the gills: two red fans behind the head, frilled, fluttering
    for (const [root, rays] of [[[1.04, 0.13, -0.08], [[0.04, 0.22, -0.22], [-0.06, 0.3, -0.13], [-0.13, 0.33, -0.02], [-0.16, 0.27, 0.07]]], [[0.9, 0.15, -0.04], [[-0.02, 0.32, -0.24], [-0.13, 0.43, -0.1], [-0.2, 0.43, 0.05], [-0.22, 0.34, 0.19]]]]) {
      const tips = rays.map((d, k) => flip(v3.add(root, v3.add(v3.mul(d, 1.3), [0, 0.03 * Math.sin(ph * 2 + k), 0.02 * Math.sin(ph * 2 + k + 1)])), side));
      for (let k = 0; k + 1 < tips.length; k++) out.push({ pts: [flip(root, side), tips[k], tips[k + 1]], n: null, c: k % 2 ? GILL_DARK : GILL, kind: 'ext' });
    }

    // the claw: as it opens, swung out a little about its root and more about its bend, so the tips spread wide while
    // the arm stays out ahead of the fin (and lifted a little); in as it closes; plated purple, the last part bone
    const turn = (p, C, a) => { const dx = p[0] - C[0], dy = p[1] - C[1]; return [C[0] + dx * Math.cos(a) - dy * Math.sin(a), C[1] + dx * Math.sin(a) + dy * Math.cos(a), p[2]]; };
    const lift = 0.12 * open, R0 = CLAW_PATH[0], swung = CLAW_PATH.map((p) => turn(p, R0, CLAW_ROOT[0] + CLAW_ROOT[1] * open)), W = swung[2];
    const path = swung.map((p, i) => {
      const q = i > 2 ? turn(p, W, CLAW_BEND[0] + CLAW_BEND[1] * open) : p, x = q[0] - R0[0];
      return flip([R0[0] + x * Math.cos(lift), q[1], q[2] + x * Math.sin(lift)], side);
    });
    const crings = Array.from({ length: CN }, (_, i) => {
      const t = i / CN, P = along(path, t), T = v3.norm(v3.sub(along(path, t + 0.01), along(path, t - 0.01)));
      const s = v3.norm(v3.cross(T, [0, 0, 1])), u = v3.cross(s, T), r = 0.17 * (1 - t * t) ** 0.75;
      return { P, pts: Array.from({ length: CK }, (_, k) => { const a = (k / CK) * Math.PI * 2; return v3.add(P, v3.add(v3.mul(s, Math.cos(a) * r), v3.mul(u, Math.sin(a) * r * 0.85))); }) };
    });
    const ctip = along(path, 1), root = crings[0].pts;
    // (its root closed, inside the neck's side)
    faceOut(out, [root[0], root[1], root[2], root[3]], crings[1].P, CLAW);
    faceOut(out, [root[3], root[4], root[0]], crings[1].P, CLAW);
    for (let i = 0; i < CN; i++) for (let k = 0; k < CK; k++) {
      const A = crings[i].pts, bone = (i + 0.5) / CN > 0.68, under = k >= 3;
      const col = bone ? (under ? BONE_DARK : BONE) : (i % 2 ? CLAW : CLAW_PLATE).map((x) => x * (under ? 0.8 : 1));
      if (i + 1 < CN) { const B = crings[i + 1].pts; faceOut(out, [A[k], A[(k + 1) % CK], B[(k + 1) % CK], B[k]], v3.mul(v3.add(crings[i].P, crings[i + 1].P), 0.5), col); }
      else faceOut(out, [A[k], A[(k + 1) % CK], ctip], crings[i].P, col);
    }

    // the wave fin: rows from the body's upper flank out to the edge, each hinged at its root and bent half-way out,
    // a wave of rise and fall running down it front to back; the inner half a translucent mauve, the outer half gold,
    // a vein at the back of each row's strip (gold on the mauve, dark on the gold)
    const rows = FIN_ROWS.map(([xr, xe, reach], j) => {
      const u = j / (FIN_ROWS.length - 1), [ry, rz, zc] = bodyAt(xr), root = [xr, ry * 0.92, zc + rz * 0.45], L = reach - root[1];
      const w = ph - WAVES * Math.PI * 2 * u + WAVE_AT, a1 = DIHEDRAL + SWING * Math.sin(w), a2 = a1 + WHIP * Math.sin(w - 0.8);
      const mid = v3.add(root, [0.5 * (xe - xr), 0.5 * L * Math.cos(a1), 0.5 * L * Math.sin(a1)]);
      const edge = v3.add(mid, [0.5 * (xe - xr), 0.5 * L * Math.cos(a2), 0.5 * L * Math.sin(a2)]);
      return [root, mid, edge].map((p) => flip(p, side));
    });
    for (let j = 0; j + 1 < rows.length; j++) {
      const A = rows[j], C = rows[j + 1], B = A.map((p, k) => v3.add(p, v3.mul(v3.sub(C[k], p), 0.86))), dim = j % 2 ? 0.94 : 1;
      out.push({ pts: [A[0], B[0], B[1], A[1]], n: null, c: FIN_ROOT.map((x) => x * dim), kind: 'ext' });
      out.push({ pts: [A[1], B[1], B[2], A[2]], n: null, c: FIN.map((x) => x * dim), kind: 'ext' });
      out.push({ pts: [B[0], C[0], C[1], B[1]], n: null, c: mix(FIN, VEIN, 0.35), kind: 'ext' });
      out.push({ pts: [B[1], C[1], C[2], B[2]], n: null, c: VEIN, kind: 'ext' });
    }

    // the legs: seven pairs under the body, stout, splayed out and down, the rear ones smaller; a wave of flexing
    // runs back along them, and each ends in a big black hook curling forward (the grappling feet)
    for (let i = 0; i < 7; i++) {
      const x = 0.66 - 0.265 * i, s = 1 - 0.055 * i, [ry, rz, zc] = bodyAt(x), f = Math.sin(ph - 0.9 * i);
      const hip = [x, ry * 0.62, zc - rz * 0.7], knee = v3.add(hip, [s * (-0.06 + 0.03 * f), s * 0.3, s * (-0.05 + 0.05 * f)]);
      const foot = v3.add(knee, [s * (0.08 + 0.07 * f), s * 0.1, -s * 0.36]);
      limb(out, flip(hip, side), flip(knee, side), 0.064 * s, 0.05 * s, LEG);
      limb(out, flip(knee, side), flip(foot, side), 0.05 * s, 0.026 * s, SHIN);
      // (the hook: its inner curve's corner first, so the face fans out from it)
      const h = 1.9 * s, curl = 0.02 * f;
      out.push({ pts: [[0.03, 0, -0.005], [0.1 + curl, -0.03, 0.02 + curl], [0.045, 0.02, -0.075], [-0.025, 0, 0.01]].map((d) => flip(v3.add(foot, v3.mul(d, h)), side)), n: null, c: HOOK, kind: 'ext' });
    }
  }

  // the spines down the back, raked aft, shorter toward the tail
  PLATES.slice(1, 8).forEach((x, k) => {
    const [, rz, zc] = bodyAt(x), z = zc + rz * 1.15 - 0.02, h = 0.17 - 0.013 * k;
    out.push({ pts: [[x + 0.06, 0, z], [x - 0.08, 0, z], [x - 0.15, 0, z + h]], n: null, c: k % 2 ? BRONZE : UMBER, kind: 'ext' });
  });

  // the tail fan: rays spread out to both sides, the fan tipped up and cupped, webbed, swaying with the fins
  const [, , tz] = bodyAt(-1.5), troot = [-1.48, 0, tz], sway = 0.14 * Math.sin(ph - 2.6), RAYS = 7;
  const ray = (k, len) => { const a = -0.95 + (k / (RAYS - 1)) * 1.9, d = v3.norm([-Math.cos(a) * Math.cos(0.75), Math.sin(a), Math.cos(a) * Math.sin(0.75) + 0.3 * Math.abs(Math.sin(a))]); return v3.add(troot, v3.mul([d[0] * Math.cos(sway) - d[1] * Math.sin(sway), d[0] * Math.sin(sway) + d[1] * Math.cos(sway), d[2]], len)); };
  for (let k = 0; k + 1 < RAYS; k++) {
    const notch = ray(k + 0.5, 0.42);
    out.push({ pts: [troot, ray(k, 0.54), notch], n: null, c: mix(FIN, VEIN, 0.25), kind: 'ext' });
    out.push({ pts: [troot, notch, ray(k + 1, 0.54)], n: null, c: FIN, kind: 'ext' });
  }
  meshCache.set(key, out);
  return out;
}
