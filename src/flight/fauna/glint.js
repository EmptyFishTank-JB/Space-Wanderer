// The Aero-glint's shapes (fauna.js has its life), from its sheet (docs/concepts/fauna/aero-glint-sheet.webp): the
// spawn, 15-30 cm long, and the adult, a great jellyfish of the upper air. Pure: no DOM.
import { v3, FLAP_FRAMES, wrapFrame, faceOut, meshCache } from './shape.js';

// (its sheet's colors: a golden-amber glassy cap, the paler inner bell showing through it, gold ribs and arms; sails
// pale blue, violet and gold; lavender tentacles, golden at their ends)
const GLASS_HI = [242, 226, 188], GLASS = [232, 206, 150], GLASS_LO = [228, 198, 140], PALE = [246, 236, 212];
const GOLD = [234, 188, 104], AMBER = [224, 158, 70], DEEP = [176, 132, 70], RIB = [255, 246, 214], BEAD = [255, 222, 140];
const SKY = [176, 202, 238], VIOLET = [190, 168, 228], WHEAT = [236, 212, 160], TENT = [150, 158, 204];
const mix = (a, b, f) => a.map((x, i) => Math.round(x + (b[i] - x) * f));
const dim = (c, k) => c.map((x) => Math.round(x * k));
/** A point at angle a round the z axis, radius r, height z. */
const at = (a, r, z) => [Math.cos(a) * r, Math.sin(a) * r, z];

/**
 * An Aero-glint's spawn, for its hologram (it's drawn in flight as a speck): the adult in small, a quarter meter from
 * crown to trailing tips: a golden dome, two pale sails and four tentacles under it.
 */
export function glintMesh() {
  if (meshCache.has('glint')) return meshCache.get('glint');
  const out = [], K = 6, prof = [[0, 0.045], [0.03, 0.036], [0.046, 0.012], [0.04, -0.01]];
  const R = prof.map(([r, z]) => Array.from({ length: K }, (_, k) => at((k / K) * Math.PI * 2, r, z)));
  for (let i = 0; i + 1 < R.length; i++) for (let k = 0; k < K; k++) {
    const a = R[i][k], b = R[i][(k + 1) % K], c = R[i + 1][(k + 1) % K], d = R[i + 1][k];
    faceOut(out, i === 0 ? [a, c, d] : [a, b, c, d], [0, 0, 0.015], [GLASS, PALE, GOLD][i]);
  }
  // (its underside: the rim closed over, two flat halves facing down)
  const rim = R[R.length - 1];
  for (const h of [0, 3]) out.push({ pts: [rim[h], rim[h + 1], rim[h + 2], rim[(h + 3) % K]], n: [0, 0, -1], c: DEEP, kind: 'ext' });
  // the sails: two feathered leaves hanging under it
  for (const [a, c] of [[0.6, SKY], [3.7, VIOLET]]) {
    const t = [-Math.sin(a) * 0.012, Math.cos(a) * 0.012, 0];
    out.push({ pts: [at(a, 0.02, -0.005), v3.add(at(a, 0.03, -0.07), t), at(a, 0.026, -0.17), v3.sub(at(a, 0.03, -0.07), t)], n: null, c, kind: 'ext' });
  }
  // the tentacles: four thin ones, longer
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 2.1, t = [-Math.sin(a) * 0.003, Math.cos(a) * 0.003, 0];
    out.push({ pts: [v3.sub(at(a, 0.032, -0.01), t), v3.add(at(a, 0.032, -0.01), t), at(a, 0.018, -0.21)], n: null, c: mix(TENT, GOLD, 0.3), kind: 'ext' });
  }
  meshCache.set('glint', out);
  return out;
}

const K = 20, LEAN = 5;
/**
 * The adult's cap (radius, height) at a pulse s (1 drawn in, -1 swollen): the crown, down the dome to its widest,
 * 56 m across at rest, then in to the margin.
 */
const capProfile = (s) => [[0, 21 + 1.2 * s], [10 - 0.3 * s, 19.8 + 1.1 * s], [18 - 0.6 * s, 16 + 0.9 * s], [23.5 - 0.9 * s, 10.5 + 0.6 * s], [27 - 1.2 * s, 4 + 0.3 * s], [28 - 1.6 * s, -1.5], [26.2 - 4 * s, -7]];

/**
 * A hanging strand's middle line, u from 0 at its root to 1 at its tip: from the root (angle a round the cap, radius
 * r0, height z0) out to radius r1, then down L, drawing in to radius r2; a wave running down it (amplitude A, round
 * the cap and a little in and out), its lower part trailing aft as the creature drifts.
 */
const strand = ({ a, r0, z0, r1, r2, L, A, ph, phase }) => (u) => {
  const v = Math.min(Math.max(u, 0), 1), r = v < 0.12 ? r0 + (r1 - r0) * Math.sin(((v / 0.12) * Math.PI) / 2) : r1 + (r2 - r1) * ((v - 0.12) / 0.88) ** 1.3;
  const z = z0 - L * v ** 1.1, w = A * v ** 1.4 * Math.sin(ph - 2.4 * v + phase), q = 0.35 * A * v ** 1.4 * Math.sin(ph - 2.4 * v + phase + 1.3);
  const c = Math.cos(a), s = Math.sin(a);
  return [c * (r + q) - s * w - LEAN * ((z0 - z) / 170) ** 1.5, s * (r + q) + c * w, z];
};
/** Across a strand f at u: its way down T, a width direction W square to it (round the cap, turned th about T), and
 * N square to both. */
function across(f, u, a, th) {
  const T = v3.norm(v3.sub(f(u + 0.01), f(u - 0.01))), t = [-Math.sin(a), Math.cos(a), 0], W0 = v3.norm(v3.sub(t, v3.mul(T, v3.dot(t, T))));
  const W = v3.add(v3.mul(W0, Math.cos(th)), v3.mul(v3.cross(T, W0), Math.sin(th)));
  return { T, W, N: v3.cross(T, W) };
}

/**
 * An adult Aero-glint (m: z up through its crown, the origin in the cap), at a frame of its slow pulse: a gas-filled
 * cap 56 m across, golden-amber glass with the paler inner bell showing through, its ribs glinting (render.js's
 * 'sparkle'), a scalloped, ruffled rim; under it six golden ribbed oral arms, eight long iridescent feathered sails, a
 * dozen stiff pale cilia, and sixteen thin tentacles trailing 110-170 m below, beaded with spores, frilled at their
 * ends. The cap swells and draws in, the rim drawing in with it; the sails and tentacles sway, a wave running down.
 */
export function glintAdultMesh(frame = 0) {
  frame = wrapFrame(frame);
  const key = `gadult:${frame}`;
  if (meshCache.has(key)) return meshCache.get(key);
  const out = [], ph = (frame / FLAP_FRAMES) * Math.PI * 2, s = Math.sin(ph), da = (Math.PI * 2) / K;
  const prof = capProfile(s), R = prof.map(([r, z]) => Array.from({ length: K }, (_, k) => at(k * da, r, z))), [rm, zm] = prof[prof.length - 1];

  // the cap: golden-amber glass, light on the crown; the paler inner bell showing through, ribbed gold, down to its
  // ruffled rim; then the glass margin curling in
  const BAND = [[GLASS_HI, GLASS_HI], [GLASS, dim(GLASS, 0.94)], [PALE, mix(PALE, GOLD, 0.35)], [PALE, mix(PALE, GOLD, 0.5)], [mix(PALE, GOLD, 0.3), GOLD], [GLASS_LO, dim(GLASS_LO, 0.92)]];
  for (let i = 0; i + 1 < R.length; i++) for (let k = 0; k < K; k++) {
    const a = R[i][k], b = R[i][(k + 1) % K], c = R[i + 1][(k + 1) % K], d = R[i + 1][k];
    faceOut(out, i === 0 ? [a, c, d] : [a, b, c, d], [0, 0, 5], BAND[i][k % 2]);
  }
  // its rim: a skirt of scalloped lobes, ruffled in and out by turns and fluttering, curling under
  for (let k = 0; k < K; k++) {
    const a = k * da, ru = k % 2 ? 1.3 : -0.7, fl = 0.5 * Math.sin(2 * ph + k * 1.7), z = zm - 4.4 - (k % 2) * 0.8;
    out.push({ pts: [R[6][k], R[6][(k + 1) % K], at(a + 0.73 * da, rm - 1.4 + ru - fl, z), at(a + 0.27 * da, rm - 1.4 + ru + fl, z)], n: null, c: k % 2 ? AMBER : dim(AMBER, 0.88), kind: 'ext' });
  }
  // under it, seen from below: the inner bell's underside, a darker gold, ribbed, rising to its mouth
  const mouth = [0, 0, 5 + s];
  for (let k = 0; k < K; k++) {
    const a = at(k * da, rm - 0.5, zm + 0.4), b = at((k + 1) * da, rm - 0.5, zm + 0.4), n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(mouth, a)));
    out.push({ pts: [a, b, mouth], n: n[2] < 0 ? n : v3.mul(n, -1), c: k % 2 ? DEEP : dim(DEEP, 0.85), kind: 'ext' });
  }
  // its ribs, glinting (render.js's 'sparkle'): a line of small facets down every other one, crown to near the widest
  let gi = 0;
  for (let k = 0; k < K; k += 2) for (let i = 1; i <= 4; i++) {
    const M = v3.norm(v3.sub(R[i + 1][k], R[i - 1][k])), t = [-Math.sin(k * da), Math.cos(k * da), 0], n = v3.norm(v3.cross(M, t)), c = v3.add(R[i][k], v3.mul(n, 0.35)), d = 1;
    out.push({ pts: [v3.add(c, v3.mul(M, d)), v3.add(c, v3.mul(t, d * 0.8)), v3.sub(c, v3.mul(M, d)), v3.sub(c, v3.mul(t, d * 0.8))], n, c: RIB, kind: 'lamp', tag: 'sparkle', i: gi++ * 1.37 });
  }

  // the oral arms: six, golden and ribbed, hanging from its mouth in folds (each a fold of two frilled flanges, open
  // outward)
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3, f = strand({ a, r0: 5, z0: 2 + s, r1: 10, r2: 8, L: 60 + 7 * (k % 3), A: 3, ph, phase: k * 1.1 }), N = 5;
    const o = [Math.cos(a), Math.sin(a), 0], t = [-Math.sin(a), Math.cos(a), 0], sp = Array.from({ length: N + 1 }, (_, j) => f(j / N));
    const wd = (j) => (j === N ? 0.8 : (5.6 - (3.6 * j) / N) * (j % 2 ? 0.7 : 1.1));
    [v3.norm(v3.add(o, t)), v3.norm(v3.sub(o, t))].forEach((D, side) => {
      for (let j = 0; j < N; j++) out.push({ pts: [sp[j], sp[j + 1], v3.add(sp[j + 1], v3.mul(D, wd(j + 1))), v3.add(sp[j], v3.mul(D, wd(j)))], n: null, c: dim(j % 2 ? GOLD : mix(GOLD, DEEP, 0.6), side ? 0.88 : 1), kind: 'ext' });
    });
  }

  // the atmospheric sails: eight long feathered blades from under the cap, a golden shaft, barbs either side shading pale
  // blue to violet to gold down it, raked toward the tip and notched between; they sway, twisting
  const FN = 8, SH = 0.4;
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2 + 0.12 * Math.sin(k * 2.3);
    const f = strand({ a, r0: 14 - 1.5 * s, z0: -2, r1: 19.5, r2: 11 + 3 * (k % 2), L: 86 + 14 * (k % 3), A: 3, ph, phase: k * 1.9 });
    // (turned by turns flat round the cap and half across it, so some show broad from any side)
    const th = (u) => (k % 2 ? 0.9 : 0) + 0.3 * Math.sin(k * 2.1) + 0.7 * u + 0.3 * Math.sin(ph - 2 * u + k);
    const hw = (u) => (u < 0.08 ? 0 : 5 * Math.sin((Math.PI * (u - 0.08)) / 0.92) ** 0.6);
    const side = (u, w) => v3.add(f(u), v3.mul(across(f, u, a, th(u)).W, w));
    for (let i = 0; i < FN; i++) {
      const u0 = i / FN, u1 = (i + 1) / FN, ua = Math.min(1, u0 + 0.09), ub = Math.min(1, u1 + 0.06), stripe = i % 2 ? 1 : 0.88;
      for (const sg of [-1, 1]) {
        const g = (u0 + 0.17 * k + (sg > 0 ? 0.1 : 0)) % 1, c = g < 0.5 ? mix(SKY, VIOLET, g * 2) : mix(VIOLET, WHEAT, (g - 0.5) * 2);
        out.push({ pts: [side(u0, sg * SH), side(u1, sg * SH), side(ub, sg * (SH + hw(ub))), side(ua, sg * (SH + hw(ua)))], n: null, c: dim(c, stripe), kind: 'ext' });
      }
      out.push({ pts: [side(u0, -SH), side(u0, SH), side(u1, SH), side(u1, -SH)], n: null, c: mix(WHEAT, GOLD, 0.4), kind: 'ext' });
    }
  }

  // the stabilizing cilia: a dozen long fine hairs from the rim, stiff, splayed a little, pale
  for (let k = 0; k < 12; k++) {
    const a = ((k + 0.6) / 12) * Math.PI * 2, f = strand({ a, r0: rm - 1.2, z0: zm - 3, r1: rm - 1, r2: rm - 4, L: 52 + 9 * (k % 4), A: 2, ph, phase: k * 1.3 + 0.5 });
    const t = [-Math.sin(a) * 0.45, Math.cos(a) * 0.45, 0], r = f(0);
    out.push({ pts: [v3.sub(r, t), v3.add(r, t), f(1)], n: null, c: mix(PALE, VIOLET, 0.3), kind: 'ext' });
  }

  // the tentacles: sixteen, thin, from under the rim, lavender going gold at their ends, twisting as they hang; spore
  // beads along their lower lengths (small lamps, glinting) and a frilled feeding fringe at each end
  const TN = 5;
  for (let k = 0; k < 16; k++) {
    const a = ((k + 0.3) / 16) * Math.PI * 2, L = 104 + 52 * ((k * 0.618) % 1);
    const f = strand({ a, r0: rm - 3.5, z0: zm - 1.5, r1: rm - 3, r2: 7 + 3 * (k % 3), L, A: 5, ph, phase: k * 0.9 });
    const th = (u) => k * 0.7 + 3.2 * u, hw = (u) => 0.7 - 0.35 * u;
    const P = Array.from({ length: TN + 1 }, (_, j) => ({ p: f(j / TN), ...across(f, j / TN, a, th(j / TN)), h: hw(j / TN) }));
    for (let j = 0; j < TN; j++) {
      const A = P[j], B = P[j + 1];
      out.push({ pts: [v3.sub(A.p, v3.mul(A.W, A.h)), v3.add(A.p, v3.mul(A.W, A.h)), v3.add(B.p, v3.mul(B.W, B.h)), v3.sub(B.p, v3.mul(B.W, B.h))], n: null, c: j === TN - 1 ? GOLD : mix(TENT, VIOLET, (0.6 * j) / TN), kind: 'ext' });
    }
    // (a bead: a small diamond across the strand, by turns flat to it and square to it)
    [0.66, 0.79, 0.9].forEach((u, j) => {
      const F = across(f, u, a, th(u)), X = j % 2 ? F.N : F.W, c = v3.add(f(u), v3.mul(j % 2 ? F.W : F.N, 0.15)), d = 0.85;
      out.push({ pts: [v3.add(c, v3.mul(F.T, d)), v3.add(c, v3.mul(X, d)), v3.sub(c, v3.mul(F.T, d)), v3.sub(c, v3.mul(X, d))], n: null, c: BEAD, kind: 'lamp', tag: 'sparkle', fine: true, i: gi++ * 1.37 });
    });
    // (the fringe: two small tassels crossed at the tip, flaring, ragged at the end)
    const tip = f(1), F = across(f, 1, a, th(1)), fan = (t, x, X) => v3.add(tip, v3.add(v3.mul(F.T, t), v3.mul(X, x)));
    [F.W, F.N].forEach((X, j) => out.push({ pts: [fan(-0.6, -0.4, X), fan(-0.6, 0.4, X), fan(j ? 3.4 : 2.7, 1.9, X), fan(j ? 2.6 : 3.3, -1.9, X)], n: null, c: j ? AMBER : GOLD, kind: 'ext', fine: true }));
  }
  meshCache.set(key, out);
  return out;
}
