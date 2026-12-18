// ARCHIVE: the procedural Knockbell (the one made in code from its concept sheet, assets/concepts/fauna/knockbell/knockbell-sheet.webp), kept as it was
// when the user's Blender-made Knockbell (assets/fauna/knockbell/, src/fauna/) took its place. Pure: no DOM.
//
// What is here: knockbellMesh (its shape, 24 frames of opening), knockbellOpen (how open it was q seconds into its knock cycle: two snaps 0.26 s apart,
// then three seconds opening), the motion constants of its old behavior (KNOCKBELL_OLD) and proceduralMembers, the Knockbell branch of fauna.js's membersOf
// as it was (bobbing, sinking a little while shut, `calling` with a double knock every 8 to 9 s).
//
// To bring it back: open the game with ?knockbell=procedural in the address (a developer's switch: fauna.js KNOCKBELL.procedural; the tests flip it the same
// way). fauna.js then draws knockbellMesh(frame) through the ordinary mesh path (the GPU's models pass and the processor's raster both) and moves the
// creatures with proceduralMembers; the pilot hears the old double knock (flightsound.js 'knock' plays its pair of knocks 0.26 s apart when
// it is not told which snap: pilot.js tells it only for the new creature's `knock`). Nothing else in the game refers to this file.
import { v3, FLAP_FRAMES, faceOut, ringAt, meshCache } from '../shape.js';
import { hash } from '../../../render/gfx.js';

const VANE = [74, 62, 136], VANE_RIB = [108, 94, 168], GILL = [42, 32, 76], GILL_RIB = [70, 54, 110], CILIA = [232, 140, 70];
const STEM = [212, 122, 66], STEM_DARK = [160, 86, 46], CROWN = [196, 116, 66], TINE = [238, 222, 188];
const WEIGHT = [224, 108, 60], PIT = [128, 54, 32], RUST = [244, 162, 106], GLOW = [110, 255, 150];
// the tiers, crown down: the node's height on the stem, the vanes' reach open, their middle's and rim's radius shut (m),
// how many vanes, and how high over the node their hinge stands (the small tiers' caps shallower)
const TIERS = [[1.14, 1.06, 0.34, 0.4, 7, 0.29], [0.61, 1.12, 0.37, 0.36, 7, 0.29], [0.08, 1.04, 0.38, 0.26, 7, 0.29], [-0.37, 0.93, 0.33, 0.12, 7, 0.27], [-0.72, 0.72, 0.23, 0.02, 6, 0.22], [-1.0, 0.26, 0.1, 0.05, 5, 0.12]];
const STEM_R = 0.06, STEM_TOP = 1.46, STEM_FOOT = -1.38;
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
  // (a profile point (out from the stem, up from the node) swung between shut and open, about the hinge at the hub, hb up)
  const swing = (a, b, u, hb) => {
    const h = [STEM_R, hb], A = [a[0] - h[0], a[1] - h[1]], B = [b[0] - h[0], b[1] - h[1]];
    const ra = Math.hypot(...A), rb = Math.hypot(...B), ta = Math.atan2(A[1], A[0]), tb = Math.atan2(B[1], B[0]);
    const r = ra + (rb - ra) * u, t = ta + (tb - ta) * u;
    return [h[0] + r * Math.cos(t), h[1] + r * Math.sin(t)];
  };
  TIERS.forEach(([z0, R, rm, rc, P, hub], ti) => {
    // (each tier a little behind the one above it, opening; eased at both ends)
    const s = Math.max(0, Math.min(1, open * 1.25 - ti * 0.05)), u = s * s * (3 - 2 * s);
    const Lc = 0.97 * Math.sqrt(R * R - rc * rc);
    const root = [STEM_R, hub];
    // shut, a pointed scale: its sides end halfway down, its tip standing a little off the tier below (a pinecone's
    // ragged outline); open, a cap: nearly level in, then its rim curling down, each vane's tip lowest
    const midS = [rm, hub - 0.32 * Lc], tipS = [rc + 0.03, hub - Lc], edgeS = [(midS[0] + tipS[0]) / 2, (midS[1] + tipS[1]) / 2];
    const mid = swing(midS, [0.55 * R, hub + 0.06], u, hub), tip = swing(tipS, [R, hub - 0.1], u, hub), edge = swing(edgeS, [0.85 * R, hub], u, hub);
    const h = Math.PI / P, a0 = ti * h, tilt = 0.05 * u, ta = ti * 2.4;
    // (open, the cap is wavy, three slow waves round its rim and a ripple on them, and tipped a little off level)
    const wave = (a) => u * Math.min(1, R) * (0.06 * Math.sin(3 * a + ti * 1.3) + 0.025 * Math.sin(5 * a + ti * 2.1));
    const at = (q, a, k = 0) => [q[0] * Math.cos(a), q[0] * Math.sin(a), z0 + q[1] + k * wave(a) + tilt * q[0] * Math.cos(a - ta)];
    for (let p = 0; p < P; p++) {
      const a = a0 + p * 2 * h, al = a - h, ar = a + h;
      const rL = at(edge, al, 1), rR = at(edge, ar, 1), tC = at(tip, a, 1), tN = at(tip, a + 2 * h, 1);
      const mL = at(mid, al, 0.35), mR = at(mid, ar, 0.35), mC = at([mid[0] * Math.cos(h), mid[1]], a, 0.35), oL = at(root, al), oR = at(root, ar);
      // its upper side, facing out from the line hinge to tip (lit: the crease between its halves reads as a rib)
      const d = [tip[0] - STEM_R, tip[1] - hub], up = v3.norm([-d[1] * Math.cos(a), -d[1] * Math.sin(a), d[0]]);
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
        const w = 0.5 - 0.43 * u, m = v3.lerp(A, B, 0.5), o = v3.norm([m[0], m[1], 0]), dl = (0.07 + 0.15 * u) * Math.min(1, R), ds = 0.03 + 0.03 * u;
        out.push({ pts: [v3.lerp(A, B, 0.5 - w), v3.lerp(A, B, 0.5 + w), [m[0] + o[0] * ds, m[1] + o[1] * ds, m[2] - dl]], n: null, c: CILIA, kind: 'ext', fine: true });
      }
      // shut, the top tier's long scales are marked off into two more rows of scales above their tips, a copper edge
      // to each (from the hinge down to the middle, from the middle down to the sides' end), so the cone reads scaled
      // to its point under the crown
      if (ti === 0 && u < 0.25) {
        const mP = at([mid[0] * Math.cos(h), mid[1]], a - 2 * h, 0.35), lift = (q) => { const o = v3.norm([q[0], q[1], 0]); return [q[0] + o[0] * 0.012, q[1] + o[1] * 0.012, q[2]]; };
        for (const [A, B] of [[oL, mC], [mC, oR], [mP, rL], [rL, mC]]) {
          const m = v3.lerp(A, B, 0.5), o = v3.norm([m[0], m[1], 0]);
          out.push({ pts: [lift(A), lift(B), [m[0] + o[0] * 0.03, m[1] + o[1] * 0.03, m[2] - 0.06]], n: null, c: CILIA, kind: 'ext', fine: true });
        }
      }
      // shut, the node's glow showing in the notch between this scale's tip and the next (every other seam)
      if (u < 0.5 && ti < TIERS.length - 1 && (p + ti) % 2 === 0) {
        const f = 0.4 * (1 - u / 0.5);
        out.push({ pts: [rR, v3.lerp(rR, tC, f), v3.lerp(rR, tN, f)], n: null, c: GLOW, kind: 'lamp', tag: 'glow', i: ti * 0.9 });
      }
    }
    // and at the node itself, a small lantern of light round the stem under the tier
    if (u > 0.3) {
      const g = 3;
      for (let k = 0; k < g; k++) {
        const a = (k / g) * Math.PI * 2 + ti, b = ((k + 1) / g) * Math.PI * 2 + ti, r0 = 0.06, r1 = 0.13;
        out.push({ pts: [[r1 * Math.cos(a), r1 * Math.sin(a), z0], [r1 * Math.cos(b), r1 * Math.sin(b), z0], [r0 * Math.cos(b), r0 * Math.sin(b), z0 - 0.09], [r0 * Math.cos(a), r0 * Math.sin(a), z0 - 0.09]], n: null, c: GLOW, kind: 'lamp', tag: 'glow', i: ti * 0.9 });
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
  // (the trident stands in the plane across x and y, so it reads from ahead and abeam alike: TE along it, TN across it)
  const TE = [Math.SQRT1_2, Math.SQRT1_2, 0], TN = [-Math.SQRT1_2, Math.SQRT1_2, 0], T = (e, z) => [e * TE[0], e * TE[1], z];
  // (a rod from A to B, w wide: two crossed strips, one in the trident's plane and one across it, so it reads from any side)
  const rod = (A, B, w, c) => {
    const d = v3.norm(v3.sub(B, A)), s1 = v3.mul(v3.norm(v3.cross(d, TN)), w / 2), s2 = v3.mul(TN, w / 2);
    for (const s of [s1, s2]) out.push({ pts: [v3.sub(A, s), v3.add(A, s), v3.add(B, s), v3.sub(B, s)], n: null, c, kind: 'ext' });
  };
  // (a trident: the middle tine straight up, the outer two leaning far out, and each ending in a tuning fork's U, its
  // prongs standing up, the outer ones splayed a little)
  for (const sg of [0, -1, 1]) {
    const base = T(sg * 0.05, 1.6), J = sg ? T(sg * 0.27, 1.76) : T(0, 1.86), ax = v3.norm(T(sg * 0.25, 1));
    const side = v3.norm(v3.cross(ax, TN)), fw = sg ? 0.055 : 0.065, pl = sg ? 0.15 : 0.16;
    rod(base, J, 0.04, TINE);
    const A = v3.add(J, v3.mul(side, -fw)), B = v3.add(J, v3.mul(side, fw));
    rod(v3.add(A, v3.mul(side, -0.017)), v3.add(B, v3.mul(side, 0.017)), 0.034, TINE);
    rod(A, v3.add(A, v3.mul(ax, pl)), 0.034, TINE);
    rod(B, v3.add(B, v3.mul(ax, pl)), 0.034, TINE);
  }
  // the ring at the stem's foot, a loop the weight hangs from
  const RC = [0, 0, STEM_FOOT - 0.06], M = 6;
  for (let k = 0; k < M; k++) {
    const a = (k / M) * Math.PI * 2, b = ((k + 1) / M) * Math.PI * 2, P = (t, r, y = 0) => [RC[0] + Math.cos(t) * r, y, RC[2] + Math.sin(t) * r];
    out.push({ pts: [P(a, 0.035), P(b, 0.035), P(b, 0.07), P(a, 0.07)], n: null, c: STEM_DARK, kind: 'ext' });
    out.push({ pts: [P(a, 0.07, -0.02), P(b, 0.07, -0.02), P(b, 0.07, 0.02), P(a, 0.07, 0.02)], n: null, c: STEM, kind: 'ext' });
  }
  // the balance weight: a rust-red egg, narrow at the ring and fullest low down, pitted, hanging from the ring
  const wz = STEM_FOOT - 0.12, prof = [[0.03, 0], [0.1, -0.07], [0.165, -0.22], [0.165, -0.39], [0.085, -0.52], [0.0, -0.58]], W = 7;
  const wring = (r, z) => Array.from({ length: W }, (_, k) => { const a = (k / W) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r, wz + z]; });
  const WR = prof.map(([r, z]) => wring(r, z)), WC = [0, 0, wz - 0.3];
  for (let i = 0; i + 1 < WR.length; i++) for (let k = 0; k < W; k++) {
    const A = WR[i][k], B = WR[i][(k + 1) % W], C = WR[i + 1][(k + 1) % W], D = WR[i + 1][k];
    const pit = (k * 5 + i * 3) % 7, c = pit === 0 ? PIT : pit === 3 || pit === 5 ? RUST : WEIGHT;
    faceOut(out, i === WR.length - 2 ? [A, B, D] : [A, B, C, D], WC, c);
  }
  meshCache.set(key, out);
  return out;
}

/** The procedural Knockbell's motion as it was (fauna.js ROAM and membersOf): a cycle of 8 to 9 s, the first 1 s of it its call; sinks 3 m shut. */
export const KNOCKBELL_OLD = { cycleS: 8, cycleSpread: 1, callS: 1, sinkM: 3, ringM: [30, 120], spreadZ: 60, tilt: 0.35 };

/**
 * How open a Knockbell is (0 shut, 1 open) q seconds into its knock cycle: snapped shut (the first knock, at 0.12 s),
 * opened a crack, snapped shut again (the second, at 0.38 s), then opening slowly over three seconds to feed, and
 * open the rest of the while, breathing a little.
 */
export function knockbellOpen(q, t = 0) {
  const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  if (q < 0.12) return 1 - q / 0.12;
  if (q < 0.26) return 0.35 * ease((q - 0.12) / 0.14);
  if (q < 0.38) return 0.35 * (1 - (q - 0.26) / 0.12);
  if (q < 3.4) return ease((q - 0.38) / 3.02);
  return 0.93 + 0.07 * Math.sin(t * 0.7);
}

/**
 * The old Knockbell branch of membersOf: its vanes snap shut twice (the double knock: its call), then slowly open again to feed; it sinks a little on
 * its weight while it's shut and floats back up as it opens. Drifting tilted, as it hangs in the slow air. `at(x, y, z)` puts a point in the world
 * (the group's frame), `turned(B, a, b)` is fauna.js's turn of the frame B, B its frame.
 */
export function proceduralMembers(g, t, B, at, turned) {
  const out = [];
  for (let k = 0; k < g.size; k++) {
    const h = g.seed + k * 733, a = hash(h, 1) * 6.28 + t * 0.008, rad = 30 + hash(h, 2) * 120;
    const kn = 8 + hash(h, 7), q = ((t + hash(h, 8) * kn) % kn + kn) % kn, open = knockbellOpen(q, t + k);
    const p = at(Math.cos(a) * rad, Math.sin(a) * rad, (hash(h, 5) - 0.5) * 60 - (1 - open) * 3 + Math.sin(t * 0.15 + k) * 2);
    const fr = turned(B, hash(h, 6) * 6.28 + t * 0.02, 0), tilt = 0.35 + Math.sin(t * 0.05 + k) * 0.15;
    const u = v3.norm(v3.add(v3.mul(fr.u, Math.cos(tilt)), v3.mul(fr.f, Math.sin(tilt)))), f = v3.norm(v3.cross(u, fr.r));
    out.push({ id: `${g.id}:${k}`, sp: 'knockbell', p, f, r: v3.cross(f, u), u, frame: Math.round(open * (FLAP_FRAMES - 1)), open, calling: q < 1, callAt: Math.floor((t + hash(h, 8) * kn) / kn) });
  }
  return out;
}
