// The Vesper Ray's shape (fauna.js has its life). Pure: no DOM.
import { v3, FLAP_FRAMES, wrapFrame, faceOut, meshCache } from './shape.js';

const SPAN = 9;
// (its sheet's colors: pale bladders, purple combs, a dark body, orange sails and lamps)
const CREAM = [235, 220, 200], LAVENDER = [200, 180, 210], PURPLE = [150, 120, 180], PLUM = [110, 80, 140];
const DARK = [70, 60, 80], SLATE = [100, 90, 110], AMBER = [240, 170, 90], ORANGE = [220, 140, 70], RUST = [190, 100, 60], EMBER = [160, 70, 50];
const mix = (a, b, f) => a.map((x, i) => Math.round(x + (b[i] - x) * f));
// (the bladder's pearl, by face round its ring from the outer upper one: cream on top, lilac down the sides, lavender beneath)
const PEARL = mix(CREAM, LAVENDER, 0.6), LILAC = mix(LAVENDER, CREAM, 0.25);
const SKIN = [PEARL, mix(CREAM, LAVENDER, 0.25), PEARL, LILAC, LAVENDER, LILAC];

/** A point along a smooth curve through the points P (Catmull-Rom), t from 0 at the first to 1 at the last. */
function along(P, t) {
  const f = Math.min(Math.max(t, 0), 1) * (P.length - 1), i = Math.min(Math.floor(f), P.length - 2), u = f - i;
  const a = P[Math.max(i - 1, 0)], b = P[i], c = P[i + 1], d = P[Math.min(i + 2, P.length - 1)];
  return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u * u));
}

// the starboard lift bladder's middle line: from its thin front tip ahead of the body, out wide and round, back in
// to its root at the body's rear quarter (a horseshoe, open toward the body)
const BLADDER = [[2.6, 1.1, 0.9], [2.1, 2.2, 0.52], [1.35, 3.15, 0.32], [0.5, 3.88, 0.27], [-0.35, 4.06, 0.25], [-1.05, 3.72, 0.23], [-1.5, 2.9, 0.2], [-1.7, 1.9, 0.16], [-1.74, 1.0, 0.1], [-1.68, 0.42, 0.04]];
const N = 16, K = 6;
/** The bladder's radius t along it: a point at the front tip, fattest round the outside and nearly as fat at the root. */
const radius = (t) => (t < 0.45 ? 0.6 * Math.sin(((t / 0.45) * Math.PI) / 2) ** 0.65 : 0.6 - 0.14 * ((t - 0.45) / 0.55) ** 2);
/** The bladder t along it, at rest: its middle P, radius r, way along T, outward from the loop o and up u. */
function station(t) {
  const P = along(BLADDER, t), T = v3.norm(v3.sub(along(BLADDER, t + 0.01), along(BLADDER, t - 0.01)));
  let o = v3.norm(v3.cross(T, [0, 0, 1]));
  if ((P[0] - 0.3) * o[0] + (P[1] - 2.4) * o[1] < 0) o = v3.mul(o, -1);
  let u = v3.norm(v3.cross(o, T));
  if (u[2] < 0) u = v3.mul(u, -1);
  return { P, r: radius(t), T, o, u };
}
// its rings at rest, pinched every other one (a grub's segments)
const STATIONS = Array.from({ length: N + 1 }, (_, i) => {
  const s = station(i / N), rr = s.r * (i % 2 ? 0.8 : 1);
  return { ...s, ring: Array.from({ length: K }, (_, k) => { const a = (k / K) * Math.PI * 2; return v3.add(s.P, v3.add(v3.mul(s.o, Math.cos(a) * rr), v3.mul(s.u, Math.sin(a) * rr))); }) };
});
// its three lamps, on the outer flank about the widest, facing out and up
const SPOTS = [0.42, 0.475, 0.53].map((t) => {
  const s = station(t), a = 0.75, n = v3.add(v3.mul(s.o, Math.cos(a)), v3.mul(s.u, Math.sin(a))), w = v3.add(v3.mul(s.o, -Math.sin(a)), v3.mul(s.u, Math.cos(a)));
  const c = v3.add(s.P, v3.mul(n, s.r * 0.97 + 0.04)), P = (dt, dw) => v3.add(c, v3.add(v3.mul(s.T, dt), v3.mul(w, dw)));
  return [P(0.24, 0), P(0, 0.19), P(-0.24, 0), P(0, -0.19)];
});
// (widened or narrowed a hair so the tips stand exactly at half the span: the beat lifts them, never draws them in)
const YK = SPAN / 2 / Math.max(...STATIONS.flatMap((s) => s.ring.map((p) => p[1])), ...SPOTS.flat().map((p) => p[1]));

// the body down the middle (x, half-width, half-height, middle's height): a point at the nose, broad mid-way, a tail
const BODY = [[1.8, 0, 0, 0.06], [1.25, 0.14, 0.15, 0.06], [0.6, 0.26, 0.25, 0.05], [-0.1, 0.33, 0.3, 0.03], [-0.85, 0.33, 0.28, 0.02], [-1.6, 0.27, 0.22, 0], [-2.3, 0.18, 0.15, -0.02], [-2.9, 0.08, 0.08, -0.04], [-3.35, 0, 0, -0.05]];
// (its section: a ridged back, flat flanks, a keeled belly; y and z over its half-width and half-height)
const HULL = [[0, 1.45], [1, 0.35], [0.7, -0.8], [0, -1], [-0.7, -0.8], [-1, 0.35]];
/** The body's section at x: [half-width, half-height, middle's height], between the table's rows. */
function bodyAt(x) {
  for (let i = 0; i + 1 < BODY.length; i++) if (x <= BODY[i][0] && x >= BODY[i + 1][0]) { const f = (BODY[i][0] - x) / (BODY[i][0] - BODY[i + 1][0]); return [1, 2, 3].map((k) => BODY[i][k] + (BODY[i + 1][k] - BODY[i][k]) * f); }
  return [0, 0, 0];
}
// the rudder sails' middle line, starboard, from the body's rear: bowing out, the tip hooked outward, trailing down
const RUDDER = [[-1.95, 0.14, -0.04], [-2.75, 0.42, -0.3], [-3.5, 0.68, -0.64], [-4.2, 0.84, -0.98], [-4.85, 1.0, -1.26], [-5.45, 1.42, -1.42]];

// (the beat's shape skewed: the downstroke quick, the upstroke slow)
const beat = (x) => Math.sin(x + 0.35 * Math.sin(x));
/** A wing's rise y out from the middle: nothing at the body's side, the beat larger and later toward the tip. */
const lift = (y, ph) => { const s = Math.max(0, y - 0.3) / (SPAN / 2 - 0.3); return 1.3 * s ** 1.5 * beat(ph - 1.2 * s) + 0.35 * s * s; };

/**
 * A Vesper Ray (m: x forward, y to starboard, z up), at a frame of its slow wingbeat: two lift bladders 9 m across,
 * ringed tubes from a thin tip ahead of the body out and round to its rear, each holding a veined orange sail out
 * from the body's side; a fringe of filter combs under each bladder's rear half and three lamps on its outer flank; a
 * dark ridged body with a row of spines; two long leaf-shaped rudder sails trailing. The bladders rise and fall like wings, the tips lagging
 * the roots, and a ripple runs down the rudder sails.
 */
export function vesperMesh(frame = 0) {
  frame = wrapFrame(frame);
  const key = `vesper:${frame}`;
  if (meshCache.has(key)) return meshCache.get(key);
  const out = [], ph = (frame / FLAP_FRAMES) * Math.PI * 2, heave = -0.08 * beat(ph + 0.4);
  // (a wing's point, built to starboard: set on its side and lifted with the beat; the body's, only heaving)
  const wing = (p, side) => { const y = p[1] * YK; return [p[0], side * y, p[2] + heave + lift(y, ph)]; };
  const body = (p, side = 1) => [p[0], side * p[1], p[2] + heave];

  for (const side of [-1, 1]) {
    // the bladder: rings along it, pearl (cream above, lilac and lavender below), the pinched rings a lilac groove
    const rings = STATIONS.map((s) => s.ring.map((p) => wing(p, side))), mids = STATIONS.map((s) => wing(s.P, side));
    for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) {
      const a = rings[i][k], b = rings[i][(k + 1) % K], c = rings[i + 1][(k + 1) % K], d = rings[i + 1][k];
      const col = i % 2 ? mix(SKIN[k], PURPLE, 0.28) : SKIN[k];
      faceOut(out, i === 0 ? [a, c, d] : [a, b, c, d], v3.mul(v3.add(mids[i], mids[i + 1]), 0.5), col);
    }
    // (its root closed: a cone into the body's side)
    const end = STATIONS[N], root = wing(v3.add(end.P, v3.mul(end.T, 0.3)), side);
    for (let k = 0; k < K; k++) faceOut(out, [rings[N][k], rings[N][(k + 1) % K], root], mids[N], SKIN[k]);

    // the sail in the loop: from the body's side out to the bladder, sagging between, its veins glowing
    const M = 8, DV = 0.024;
    // (it meets the body high on its flank and the bladder high on its inner side, so it reads from above as a broad sail)
    const rootAt = (t) => { const x = 0.45 - 2.15 * t, [ry, rz, zc] = bodyAt(x); return [x, ry * 0.7, zc + rz * 0.6]; };
    const edgeAt = (t) => { const s = station(t); return v3.add(s.P, v3.add(v3.mul(s.o, -0.5 * s.r), v3.mul(s.u, 0.35 * s.r))); };
    const row = (t) => {
      const r0 = rootAt(t), e = edgeAt(t), m = v3.add(v3.add(r0, v3.mul(v3.sub(e, r0), 0.45)), [-0.65 * (1 - t) ** 5, 0, -0.05 - 0.16 * Math.sin(Math.PI * t) ** 0.5]);
      return [wing(r0, side), wing(m, side), wing(e, side)];
    };
    for (let j = 0; j < M; j++) {
      const A = row(j / M), B = row((j + 1) / M - DV), C = row((j + 1) / M), dim = j % 2 ? 0.92 : 1;
      out.push({ pts: [A[0], B[0], B[1], A[1]], n: null, c: EMBER.map((x) => x * 0.94 * dim), kind: 'ext' });
      out.push({ pts: [A[1], B[1], B[2], A[2]], n: null, c: mix(EMBER, ORANGE, 0.45).map((x) => x * dim), kind: 'ext' });
      if (j + 1 < M) {
        out.push({ pts: [B[0], C[0], C[1], B[1]], n: null, c: mix(ORANGE, AMBER, 0.5), kind: 'lamp' });
        out.push({ pts: [B[1], C[1], C[2], B[2]], n: null, c: AMBER, kind: 'lamp' });
      }
    }

    // the filter combs: a curtain of strands hanging under each bladder's rear half, from its lamps round to the root,
    // trailing back with the beat
    for (let k = 0; k < 28; k++) {
      const t = 0.46 + (0.52 * k) / 27, s = station(t), r0 = v3.add(s.P, v3.add(v3.mul(s.u, -0.85 * s.r), v3.mul(s.o, 0.12 * s.r)));
      const a = wing(v3.add(r0, v3.mul(s.T, 0.06)), side), b = wing(v3.add(r0, v3.mul(s.T, -0.06)), side), m = wing(r0, side);
      const len = 1.1 + 0.35 * Math.sin(Math.PI * (k / 27)) + 0.1 * Math.sin(k * 2.7), sway = 0.12 * Math.sin(ph - 1.2 * (Math.abs(m[1]) / 4.5) - 0.8);
      // (splayed out and back from under the rim, by turns more and less, so the fringe shows from above too)
      const sp = (k % 2 ? 0.3 : 0.55) * Math.min(1, 0.3 + (t - 0.46) / 0.12);
      out.push({ pts: [a, b, [m[0] + sp * s.o[0] - 0.25 - sway, m[1] + side * sp * s.o[1], m[2] - len]], n: null, c: [PURPLE, PLUM, mix(PURPLE, LAVENDER, 0.4)][k % 3], kind: 'ext' });
    }

    // the lamps on the bladder's outer flank, pulsing one after another (render.js's 'glow')
    SPOTS.forEach((q, k) => out.push({ pts: q.map((p) => wing(p, side)), n: null, c: k === 1 ? AMBER : mix(AMBER, ORANGE, 0.4), kind: 'lamp', tag: 'glow', i: k * 0.8 + (side > 0 ? 0 : 0.4) }));

    // the rudder sail: a broad leaf of a ribbon, a ripple running down it, twisting as it goes, a tone either side of a
    // glowing midrib
    const RS = 9, RIB = 0.06;
    const mid = (u) => { const c = along(RUDDER, u), w = ph - 5 * u; return [c[0], c[1] + 0.2 * u * Math.sin(w - 0.8), c[2] + 0.38 * Math.max(u, 0) ** 1.2 * Math.sin(w)]; };
    const rib = Array.from({ length: RS + 1 }, (_, i) => {
      const u = i / RS, c = mid(u), T = v3.norm(v3.sub(mid(u + 0.01), mid(u - 0.01))), W0 = v3.norm([-T[1], T[0], 0]);
      const th = 0.3 * u + 0.8 * u * Math.sin(ph - 5 * u + 1.2), W = v3.add(v3.mul(W0, Math.cos(th)), v3.mul(v3.cross(T, W0), Math.sin(th)));
      // (narrow at the root, broadest a third of the way, to a point at the tip)
      const hw = u < 0.38 ? 0.13 + 0.24 * Math.sin(((u / 0.38) * Math.PI) / 2) : 0.37 * (1 - ((u - 0.38) / 0.62) ** 1.6);
      return [-hw, -RIB * hw, RIB * hw, hw].map((d) => body(v3.add(c, v3.mul(W, d)), side));
    });
    for (let i = 0; i < RS; i++) {
      const tone = mix(LILAC, ORANGE, 0.12 + (0.3 * i) / RS).map((x) => x * (i % 2 ? 0.92 : 1)), a = rib[i], b = rib[i + 1];
      out.push({ pts: [a[0], a[1], b[1], b[0]], n: null, c: tone, kind: 'ext' });
      out.push({ pts: [a[1], a[2], b[2], b[1]], n: null, c: mix(ORANGE, AMBER, 0.5), kind: 'lamp' });
      out.push({ pts: [a[2], a[3], b[3], b[2]], n: null, c: mix(tone, PURPLE, 0.25), kind: 'ext' });
    }
  }

  // the body: rings down it, dark ridged plates above, paler chevrons beneath
  const rings = BODY.map(([x, ry, rz, zc]) => HULL.map(([cy, cz]) => body([x, cy * ry, zc + cz * rz])));
  for (let i = 0; i + 1 < BODY.length; i++) for (let k = 0; k < HULL.length; k++) {
    const a = rings[i][k], b = rings[i][(k + 1) % 6], c = rings[i + 1][(k + 1) % 6], d = rings[i + 1][k];
    const C = body([(BODY[i][0] + BODY[i + 1][0]) / 2, 0, (BODY[i][3] + BODY[i + 1][3]) / 2]);
    const col = k === 0 || k === 5 ? (i % 2 ? DARK : SLATE) : k === 1 || k === 4 ? PLUM.map((x) => x * 0.8) : i % 2 ? mix(LAVENDER, PURPLE, 0.6).map((x) => x * 0.8) : PURPLE.map((x) => x * 0.75);
    faceOut(out, i === 0 ? [a, c, d] : i + 2 === BODY.length ? [a, b, c] : [a, b, c, d], C, col);
  }
  // its spines: a row down the ridge, the first tall and raked forward
  for (const [x, h, lean] of [[1.15, 0.72, 0.3], [0.6, 0.46, -0.1], [0.05, 0.42, -0.12], [-0.5, 0.37, -0.12], [-1.05, 0.31, -0.12], [-1.6, 0.25, -0.1], [-2.15, 0.19, -0.08], [-2.65, 0.13, -0.06]]) {
    const [, rz, zc] = bodyAt(x), z = zc + rz * 1.45 - 0.03, f = body([x + 0.14, 0, z]), tip = body([x - 0.08 + lean, 0, z + h]);
    out.push({ pts: [f, body([x - 0.16, -0.07, z]), tip], n: null, c: SLATE, kind: 'ext' });
    out.push({ pts: [f, body([x - 0.16, 0.07, z]), tip], n: null, c: DARK, kind: 'ext' });
  }
  meshCache.set(key, out);
  return out;
}
