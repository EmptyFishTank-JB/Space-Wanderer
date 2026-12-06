// The Knockbell's shape (fauna.js has its life), from its sheet (docs/concepts/fauna/knockbell-sheet.webp). Pure: no DOM.
import { v3, FLAP_FRAMES, faceOut, ringAt, meshCache } from './shape.js';

const VANE = [90, 72, 160], VANE_RIB = [122, 100, 190], GILL = [62, 46, 104], GILL_RIB = [100, 76, 146], CILIA = [232, 140, 70];
const STEM = [212, 122, 66], STEM_DARK = [160, 86, 46], CROWN = [196, 116, 66], TINE = [238, 222, 188];
const WEIGHT = [192, 90, 50], PIT = [118, 50, 30], RUST = [226, 138, 80], GLOW = [110, 255, 150];
// the tiers, crown down: the node's height on the stem, the vanes' reach open, their middle's and rim's radius shut (m),
// and how many vanes
const TIERS = [[1.14, 1.06, 0.34, 0.4, 7], [0.61, 1.12, 0.37, 0.42, 7], [0.08, 1.04, 0.38, 0.37, 7], [-0.4, 0.93, 0.33, 0.26, 7], [-0.82, 0.72, 0.23, 0.1, 6], [-1.08, 0.26, 0.1, 0.05, 5]];
const STEM_R = 0.06, HUB = 0.29, STEM_TOP = 1.46, STEM_FOOT = -1.38;
/**
 * A Knockbell (m: z up through its crown), at a frame of its opening, not cyclic: 0 shut (diving), FLAP_FRAMES - 1
 * open (feeding). Six tiers of resonant vanes on a segmented stem, each tier a ring of petals hinged at its hub: shut,
 * they hang folded down along the stem, each tier over the next like the scales of a green pinecone, the node's glow
 * showing in the seams; open, they lift and spread into a wavy dish drooping at the rim, like stacked mushroom caps,
 * a copper fringe of cilia round each rim, the glow under it. A crown of three forked tines on top; under it all, a
 * ring and a rust-red balance weight hanging.
 */
export function knockbellMesh(frame = 0) {
  frame = Math.max(0, Math.min(FLAP_FRAMES - 1, Math.round(frame)));
  const key = `knockbell:${frame}`;
  if (meshCache.has(key)) return meshCache.get(key);
  const out = [], open = frame / (FLAP_FRAMES - 1);
  const face = (pts, ref, c, kind = 'ext', extra = {}) => {
    const n = v3.norm(v3.cross(v3.sub(pts[1], pts[0]), v3.sub(pts[2], pts[0])));
    out.push({ pts, n: v3.dot(n, ref) >= 0 ? n : v3.mul(n, -1), c, kind, ...extra });
  };
  // (a profile point (out from the stem, up from the node) swung between shut and open, about the hinge at the hub)
  const swing = (a, b, u) => {
    const h = [STEM_R, HUB], A = [a[0] - h[0], a[1] - h[1]], B = [b[0] - h[0], b[1] - h[1]];
    const ra = Math.hypot(...A), rb = Math.hypot(...B), ta = Math.atan2(A[1], A[0]), tb = Math.atan2(B[1], B[0]);
    const r = ra + (rb - ra) * u, t = ta + (tb - ta) * u;
    return [h[0] + r * Math.cos(t), h[1] + r * Math.sin(t)];
  };
  TIERS.forEach(([z0, R, rm, rc, P], ti) => {
    // (each tier a little behind the one above it, opening; eased at both ends)
    const s = Math.max(0, Math.min(1, open * 1.25 - ti * 0.05)), u = s * s * (3 - 2 * s);
    const Lc = 0.97 * Math.sqrt(R * R - rc * rc);
    const root = [STEM_R, HUB];
    const mid = swing([rm, HUB - 0.32 * Lc], [0.45 * R, HUB + 0.11], u);
    const tip = swing([rc, HUB - Lc], [R, 0.2], u);
    // (the vane's sides end short of its tip: a pointed scale shut, the rim near whole open)
    const lam = 0.5 + 0.46 * u, edge = [mid[0] + (tip[0] - mid[0]) * lam, mid[1] + (tip[1] - mid[1]) * lam];
    const h = Math.PI / P, a0 = ti * h, tilt = 0.03 * u, ta = ti * 2.4;
    // (open, the dish is wavy, three or four slow waves round its rim, and tipped a little off level)
    const wave = (a) => u * R * (0.045 * Math.sin(3 * a + ti * 1.3) + 0.02 * Math.sin(5 * a + ti * 2.1));
    const at = (q, a, k = 0) => [q[0] * Math.cos(a), q[0] * Math.sin(a), z0 + q[1] + k * wave(a) + tilt * q[0] * Math.cos(a - ta)];
    for (let p = 0; p < P; p++) {
      const a = a0 + p * 2 * h, al = a - h, ar = a + h;
      const rL = at(edge, al, 1), rR = at(edge, ar, 1), tC = at(tip, a, 1), tN = at(tip, a + 2 * h, 1);
      const mL = at(mid, al, 0.35), mR = at(mid, ar, 0.35), mC = at([mid[0] * Math.cos(h), mid[1]], a, 0.35), oL = at(root, al), oR = at(root, ar);
      // its upper side, facing out from the line hinge to tip (lit: the crease between its halves reads as a rib)
      const d = [tip[0] - STEM_R, tip[1] - HUB], up = v3.norm([-d[1] * Math.cos(a), -d[1] * Math.sin(a), d[0]]);
      face([oL, oR, mR, mL], up, VANE);
      face([mL, mC, tC, rL], up, VANE_RIB);
      face([mC, mR, rR, tC], up, VANE);
      // its gills beneath: from the node out to the rim (two-sided, so they read from under it)
      const nd = at([STEM_R, 0], a);
      out.push({ pts: [nd, rL, tC], n: null, c: GILL_RIB, kind: 'ext' }, { pts: [nd, tC, rR], n: null, c: GILL, kind: 'ext' });
      // open, the node's glow spreading out along the gills a little way (every other vane), pulsing (render.js's 'glow')
      if (u > 0.3 && p % 2 === 0) {
        const k = 0.4 * u, lo = (q) => [q[0], q[1], q[2] - 0.015];
        out.push({ pts: [lo(nd), lo(v3.lerp(nd, v3.lerp(rL, tC, 0.5), k)), lo(v3.lerp(nd, v3.lerp(tC, rR, 0.5), k))], n: null, c: GLOW, kind: 'lamp', tag: 'glow', i: ti * 0.9 });
      }
      // the cilia: a copper fringe at the rim, strands hanging open, an edging along each scale's tip shut
      for (const [A, B] of [[rL, tC], [tC, rR]]) {
        const w = 0.5 - 0.35 * u, m = v3.lerp(A, B, 0.5), o = v3.norm([m[0], m[1], 0]), dl = 0.07 + 0.05 * u;
        out.push({ pts: [v3.lerp(A, B, 0.5 - w), v3.lerp(A, B, 0.5 + w), [m[0] + o[0] * 0.03, m[1] + o[1] * 0.03, m[2] - dl]], n: null, c: CILIA, kind: 'ext', fine: true });
      }
      // shut, the node's glow showing in the notch between this scale's tip and the next (every other seam)
      if (u < 0.5 && ti < TIERS.length - 1 && (p + ti) % 2 === 0) {
        const f = 0.5 * (1 - u / 0.5);
        out.push({ pts: [rR, v3.lerp(rR, tC, f), v3.lerp(rR, tN, f)], n: null, c: GLOW, kind: 'lamp', tag: 'glow', i: ti * 0.9 });
      }
    }
    // and at the node itself, a small lantern of light round the stem under the tier
    if (u > 0.3) {
      const g = 3;
      for (let k = 0; k < g; k++) {
        const a = (k / g) * Math.PI * 2 + ti, b = ((k + 1) / g) * Math.PI * 2 + ti, r0 = 0.06, r1 = 0.13;
        out.push({ pts: [[r1 * Math.cos(a), r1 * Math.sin(a), z0], [r1 * Math.cos(b), r1 * Math.sin(b), z0], [r0 * Math.cos(b), r0 * Math.sin(b), z0 - 0.14], [r0 * Math.cos(a), r0 * Math.sin(a), z0 - 0.14]], n: null, c: GLOW, kind: 'lamp', tag: 'glow', i: ti * 0.9 });
      }
    }
  });
  // the stem: segmented, crown to foot, a band to each tier, darker and lighter by turns
  const zs = [STEM_TOP, ...TIERS.map((t) => t[0]), -1.2, STEM_FOOT], K = 5;
  const ring = (z, r) => Array.from({ length: K }, (_, i) => { const a = (i / K) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r, z]; });
  for (let i = 0; i + 1 < zs.length; i++) {
    const A = ring(zs[i], STEM_R), B = ring(zs[i + 1], STEM_R);
    for (let k = 0; k < K; k++) faceOut(out, [A[k], A[(k + 1) % K], B[(k + 1) % K], B[k]], [0, 0, (zs[i] + zs[i + 1]) / 2], i % 2 ? STEM_DARK : STEM);
  }
  // the crown: a knob on the stem's top, three forked tines up from it, like tuning forks
  const kn = [[0.0, 1.44], [0.11, 1.53], [0.07, 1.63], [0.0, 1.67]];
  for (let i = 0; i + 1 < kn.length; i++) {
    const A = ring(kn[i][1], kn[i][0]), B = ring(kn[i + 1][1], kn[i + 1][0]);
    for (let k = 0; k < K; k++) faceOut(out, i === 0 ? [A[0], B[(k + 1) % K], B[k]] : i === kn.length - 2 ? [A[k], A[(k + 1) % K], B[0]] : [A[k], A[(k + 1) % K], B[(k + 1) % K], B[k]], [0, 0, 1.55], CROWN);
  }
  // (a rod from A to B, w wide: two crossed strips, so it reads from any side)
  const rod = (A, B, w, c) => {
    const d = v3.norm(v3.sub(B, A)), s1 = v3.mul(v3.norm(v3.cross(d, [0, 1, 0])), w / 2), s2 = [0, w / 2, 0];
    for (const s of [s1, s2]) out.push({ pts: [v3.sub(A, s), v3.add(A, s), v3.add(B, s), v3.sub(B, s)], n: null, c, kind: 'ext' });
  };
  for (const [dx, lean, len] of [[0, 0, 0.26], [-1, 0.86, 0.28], [1, 0.86, 0.28]]) {
    const base = [dx * 0.04, 0, 1.62], dir = v3.norm([dx * lean, 0, 1]), J = v3.add(base, v3.mul(dir, len));
    const side = v3.norm(v3.cross(dir, [0, 1, 0])), fw = 0.05, pl = 0.14;
    rod(base, J, 0.04, TINE);
    rod(v3.add(J, v3.mul(side, -fw)), v3.add(J, v3.mul(side, fw)), 0.035, TINE);
    for (const sg of [-1, 1]) { const P0 = v3.add(J, v3.mul(side, sg * fw)); rod(P0, v3.add(P0, v3.add(v3.mul(dir, pl), v3.mul(side, sg * 0.015))), 0.035, TINE); }
  }
  // the ring at the stem's foot, a loop the weight hangs from
  const RC = [0, 0, STEM_FOOT - 0.06], M = 6;
  for (let k = 0; k < M; k++) {
    const a = (k / M) * Math.PI * 2, b = ((k + 1) / M) * Math.PI * 2, P = (t, r, y = 0) => [RC[0] + Math.cos(t) * r, y, RC[2] + Math.sin(t) * r];
    out.push({ pts: [P(a, 0.035), P(b, 0.035), P(b, 0.07), P(a, 0.07)], n: null, c: STEM_DARK, kind: 'ext' });
    out.push({ pts: [P(a, 0.07, -0.02), P(b, 0.07, -0.02), P(b, 0.07, 0.02), P(a, 0.07, 0.02)], n: null, c: STEM, kind: 'ext' });
  }
  // the balance weight: a rust-red teardrop, pitted, hanging from the ring
  const wz = STEM_FOOT - 0.12, prof = [[0.03, 0], [0.12, -0.07], [0.18, -0.2], [0.19, -0.34], [0.14, -0.48], [0.0, -0.58]], W = 7;
  const wring = (r, z) => Array.from({ length: W }, (_, k) => { const a = (k / W) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r, wz + z]; });
  const WR = prof.map(([r, z]) => wring(r, z)), WC = [0, 0, wz - 0.3];
  for (let i = 0; i + 1 < WR.length; i++) for (let k = 0; k < W; k++) {
    const A = WR[i][k], B = WR[i][(k + 1) % W], C = WR[i + 1][(k + 1) % W], D = WR[i + 1][k];
    const pit = (k * 5 + i * 3) % 7, c = pit === 0 ? PIT : pit === 3 ? RUST : WEIGHT;
    faceOut(out, i === WR.length - 2 ? [A, B, D] : [A, B, C, D], WC, c);
  }
  meshCache.set(key, out);
  return out;
}
