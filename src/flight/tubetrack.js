// A tube track: a closed circuit of tubes, half-pipes and open troughs on a smooth 3D line, for the TUBE discipline (README "Tube racing").
// Pure and seeded (the same seed gives the same track): no DOM, no world but the ground function a site hands it.
//
// How it is made:
//  1. PIECES, laid end to end like a turtle's walk: straights, long SWEEPERS (a bell of curvature, optionally rising and falling), an S-BEND (two sweepers the other way),
//     a LOOP (a vertical loop, a trochoid whose two legs are held apart sideways so it does not cross itself), a CORKSCREW (the frame twisting about the axis),
//     a PINCH (the radius narrowing) and HILLS and DIVES. Every piece ends level, on the heading it was given, so the course closes: the headings add to one full turn
//     and two straights are lengthened (a 2x2 linear solve) to bring the end back to the start. A seed that cannot close, or runs into itself, is dropped for the next.
//  2. The line is resampled every 4 m; its frame (tangent T, "up" U from the floor toward the axis, right R = T x U) is the turtle's own up made
//     square to the tangent (it passes through every attitude of a loop without a flip), banked toward the inside of a bend (so the floor is the outside wall)
//     and twisted where the corkscrew is. No frame is carried round by parallel transport, so nothing can drift and it closes by itself.
//  3. SECTIONS say how much of the circle is a wall: closed (360 degrees, rideable all round), a half-pipe (the lower 180: open above) or an open banked trough (about 110),
//     opening and closing smoothly over a transition; the radius varies (a pinch narrows it) within 8 to 16 m; each piece has a LOOK (clear glass, framed glass, opaque).
//  4. place() sets the track over a site: turned and lifted so that it clears the ground, on pylons or in the open air.
// tubeAt(s) and surfaceAt(s, theta) are what the physics (tubephys.js), the mesh (tubemesh.js) and the camera use.
import { rngOf, makeFrame, devSite, siteOfBase } from './racetrack.js';
import { lavaWorld } from './builttrack.js';

const TAU = Math.PI * 2;
export const TUBE = {
  ds: 4, // m between samples
  rStd: 24, rMin: 16, rMax: 26, // the standard radius (48 m across: the craft are 6 to 10 m wide), the narrowest (the pinch) and the widest of the round sections, m
  start: { hw: 44, hh: 24, n: 2.45, hold: 170, blend: 60 }, // the wide section of the start (88 m wide, as high as round: an oval only widens): half width, half height (the round height at least), the superellipse's exponent; it blends to round over this far (m)
  sweepR: 260, // the tightest a sweeper's bend is, m (its peak curvature)
  bank: { v: 140, g: 60, max: 1.0, smooth: 45 }, // the bank toward the inside of a bend: atan(v^2 k / g), at this speed (m/s) and pull (m/s^2), at most this (rad), smoothed over this far (m)
  loop: { b: [130, 165], aOver: 0.2, jog: 95 }, // a loop's radius range, the pitch of the trochoid (a / b), and how far its legs are held apart sideways (m)
  open: { half: Math.PI / 2, trough: (Math.PI * 54) / 180, transition: 150 }, // half-pipe half span (the lower 180), trough half span (108 degrees), the opening's length (m)
  clearGround: 16, // the least between the tube's underside and the ground, m
  keepOut: 760, // the least from the settlement's middle, m
  gates: 800, // about this far between ring gates, m
};
const sm = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const LOOKS = ['clear', 'framed', 'opaque'];
/** The kinds of section: how much of the circle is wall. */
export const SECTIONS = ['tube', 'half', 'trough'];

// ───────── pieces ─────────
/** One piece's points in its own frame (u ahead, v left, w up; heading 0), each with its reference up, the heading it turns and where it ends. */
function pieceGeom(pc, step) {
  const pts = [[0, 0, 0]], zr = [[0, 0, 1]];
  if (pc.type === 'loop') {
    const b = pc.b, a = pc.a, J = pc.jog, n = 360;
    let g0 = 0;
    for (let i = 1; i <= n; i++) {
      const f = (i / n) * TAU, t = i / n;
      pts.push([a * f + b * Math.sin(f), J * t * t * (3 - 2 * t), b * (1 - Math.cos(f))]);
      let g = Math.atan2(b * Math.sin(f), a + b * Math.cos(f)); // (the pitch of the tangent in the plane: it winds once round)
      while (g - g0 < -Math.PI) g += TAU; while (g - g0 > Math.PI) g -= TAU;
      g0 = g;
      zr.push([-Math.sin(g), 0, Math.cos(g)]);
    }
    return { pts, zr, dpsi: 0 };
  }
  const n = Math.max(2, Math.ceil(pc.len / step)), dl = pc.len / n, dpsi = pc.dpsi || 0, amp = pc.amp || 0;
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < n; i++) {
    const tm = (i + 0.5) / n, ps = dpsi * (tm - Math.sin(TAU * tm) / TAU), g = amp * Math.sin(TAU * tm); // (heading: a bell of curvature; pitch up, then down: no net rise)
    x += Math.cos(g) * Math.cos(ps) * dl; y += Math.cos(g) * Math.sin(ps) * dl; z += Math.sin(g) * dl;
    const te = (i + 1) / n, pe = dpsi * (te - Math.sin(TAU * te) / TAU), ge = amp * Math.sin(TAU * te);
    pts.push([x, y, z]); zr.push([-Math.sin(ge) * Math.cos(pe), -Math.sin(ge) * Math.sin(pe), Math.cos(ge)]);
  }
  return { pts, zr, dpsi };
}
const rotz = (p, a) => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a), p[2]];

/** The pieces of a course from a seed (before it is closed): [{ type, len, dpsi, amp, ... }]. Returns null if the seed's draw is no use. */
function plan(rnd) {
  const dir = rnd() < 0.5 ? -1 : 1, nSw = 4 + Math.floor(rnd() * 2);
  // (the big bends: weights, each between 55 and 150 degrees, adding to one turn)
  let w = Array.from({ length: nSw }, () => 0.6 + rnd());
  const sum = w.reduce((x, y) => x + y, 0);
  w = w.map((x) => (x / sum) * TAU);
  if (w.some((x) => x < 0.96 || x > 2.62)) return null;
  const sweep = (ang, hill) => ({ type: 'sweeper', dpsi: ang * dir, len: Math.max(TUBE.sweepR * 2 * Math.abs(ang) * 1.04, 460 + rnd() * 140), amp: hill ? (rnd() < 0.5 ? -1 : 1) * (0.1 + rnd() * 0.16) : 0 });
  const loopB = TUBE.loop.b[0] + rnd() * (TUBE.loop.b[1] - TUBE.loop.b[0]);
  const feats = [
    { type: 'loop', b: loopB, a: loopB * TUBE.loop.aOver, jog: TUBE.loop.jog * (rnd() < 0.5 ? -1 : 1), len: 0, r: TUBE.rStd },
    { type: 'corkscrew', len: 560 + rnd() * 120, twist: (rnd() < 0.5 ? -1 : 1) * TAU, r: TUBE.rStd },
    { type: 'sbend', a1: 0.6 + rnd() * 0.3, len: 0 },
    { type: 'pinch', len: 300 + rnd() * 80, r: TUBE.rMin + 0.3 + rnd() * 0.7 },
    { type: 'hill', len: 480 + rnd() * 140, amp: (rnd() < 0.5 ? -1 : 1) * (0.3 + rnd() * 0.18) },
  ];
  // (their order, seeded)
  for (let i = feats.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [feats[i], feats[j]] = [feats[j], feats[i]]; }
  const P = [{ type: 'straight', len: 300, role: 'start' }];
  const links = () => ({ type: 'straight', len: 50 + rnd() * 80 });
  let fi = 0;
  for (let i = 0; i < nSw; i++) {
    P.push(sweep(w[i], i % 2 === 1));
    if (fi < feats.length && (i < nSw - 1 || fi < feats.length)) {
      const f = feats[fi++];
      P.push(links());
      if (f.type === 'sbend') { const s1 = sweep(f.a1, false), s2 = sweep(f.a1, false); s1.dpsi = -dir * f.a1; s2.dpsi = dir * f.a1; s1.sb = s2.sb = true; P.push(s1, s2); } else P.push(f);
      P.push(links());
    }
  }
  while (fi < feats.length) { const f = feats[fi++]; P.push(links()); if (f.type === 'sbend') { const s1 = sweep(f.a1, false), s2 = sweep(f.a1, false); s1.dpsi = -dir * f.a1; s2.dpsi = dir * f.a1; s1.sb = s2.sb = true; P.push(s1, s2); } else P.push(f); }
  P.push({ type: 'straight', len: 140 + rnd() * 120, role: 'end' });
  return P;
}

/** Lay the pieces end to end: the dense points with their reference ups and each piece's range, the end's displacement. */
function lay(P, step = 2) {
  const pts = [], zr = [], ranges = [];
  let px = 0, py = 0, pz = 0, psi = 0;
  for (let k = 0; k < P.length; k++) {
    const pc = P[k], G = pieceGeom(pc.type === 'straight' || pc.type === 'corkscrew' || pc.type === 'pinch' ? { ...pc, dpsi: 0, amp: 0 } : pc, step), i0 = pts.length;
    for (let i = k === 0 ? 0 : 1; i < G.pts.length; i++) {
      const q = rotz(G.pts[i], psi), z = rotz(G.zr[i], psi);
      pts.push([px + q[0], py + q[1], pz + q[2]]); zr.push(z);
    }
    const e = rotz(G.pts[G.pts.length - 1], psi);
    px += e[0]; py += e[1]; pz += e[2]; psi += G.dpsi;
    ranges.push([i0, pts.length - 1]);
  }
  return { pts, zr, ranges, end: [px, py, pz], psi };
}

/**
 * The course closed: two straights lengthened to bring the end to the start (their directions must not be near parallel), and the line, its pieces and what they say
 * (radius, twist, section, look). Returns the raw tube (about the start, heading +x) or null.
 */
function closed(rnd) {
  const P = plan(rnd);
  if (!P) return null;
  // the headings of the straights
  let psi = 0;
  const hd = P.map((pc) => { const h = psi; psi += pc.dpsi || 0; return h; });
  const st = P.map((pc, i) => (pc.type === 'straight' && !pc.role ? i : -1)).filter((i) => i >= 0);
  if (st.length < 2) return null;
  let best = null;
  for (const i of st) for (const j of st) { if (j <= i) continue; const c = Math.abs(Math.sin(hd[i] - hd[j])); if (!best || c > best.c) best = { i, j, c }; }
  if (!best || best.c < 0.4) return null;
  P[best.i].len = 0; P[best.j].len = 0;
  const L0 = lay(P);
  const e1 = [Math.cos(hd[best.i]), Math.sin(hd[best.i])], e2 = [Math.cos(hd[best.j]), Math.sin(hd[best.j])], det = e1[0] * e2[1] - e1[1] * e2[0];
  const rx = -L0.end[0], ry = -L0.end[1], l1 = (rx * e2[1] - ry * e2[0]) / det, l2 = (e1[0] * ry - e1[1] * rx) / det;
  if (l1 < 90 || l2 < 90 || l1 > 1700 || l2 > 1700) return null;
  P[best.i].len = l1; P[best.j].len = l2; P[best.i].closer = P[best.j].closer = true;
  const L1 = lay(P);
  if (Math.abs(L1.psi - TAU) > 1e-6 && Math.abs(L1.psi + TAU) > 1e-6) return null;
  if (Math.hypot(L1.end[0], L1.end[1], L1.end[2]) > 0.05) return null;
  return { P, L: L1 };
}

// ───────── the sampled line ─────────
const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** v turned about the unit axis k by angle a (Rodrigues). */
const turn = (v, k, a) => { const c = Math.cos(a), s = Math.sin(a), d = dot(k, v) * (1 - c), x = crs(k, v); return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d]; };

/** The raw tube from a seed, or null: of the first six draws that close and keep clear of themselves, the shortest. */
export function generateTube(seed) {
  const rnd = rngOf(`${seed}:tube`);
  let best = null, found = 0;
  for (let attempt = 0; attempt < 220 && found < 6; attempt++) {
    const C = closed(rnd);
    if (!C) continue;
    const T = sample(C.P, C.L, rnd);
    if (T && selfClear(T)) { T.attempt = attempt; T.seed = String(seed); found++; if (!best || T.L < best.L) best = T; } // (of the first few that close, the shortest)
  }
  return best;
}

function sample(P, L, rnd) {
  const dense = L.pts, m = dense.length, cum = [0];
  for (let i = 1; i < m; i++) cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1], dense[i][2] - dense[i - 1][2]));
  const total = cum[m - 1], N = Math.round(total / TUBE.ds), ds = total / N;
  const pos = new Float64Array(N * 3), zref = new Float64Array(N * 3), at = (arr, i) => [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]];
  let j = 0;
  for (let i = 0; i < N; i++) {
    const s = i * ds;
    while (j < m - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]), a = dense[j], b = dense[j + 1], za = L.zr[j], zb = L.zr[j + 1];
    const z = nrm([za[0] + (zb[0] - za[0]) * t, za[1] + (zb[1] - za[1]) * t, za[2] + (zb[2] - za[2]) * t]);
    for (let k = 0; k < 3; k++) { pos[i * 3 + k] = a[k] + (b[k] - a[k]) * t; zref[i * 3 + k] = z[k]; }
  }
  // (the closing gap, if any, spread out along it)
  const gap = [L.end[0], L.end[1], L.end[2]];
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] -= (gap[k] * i) / N;
  // the pieces' arc ranges (dense index to the arc length), and what each says
  const pcs = P.map((pc, k) => ({ ...pc, s0: cum[L.ranges[k][0]], s1: cum[L.ranges[k][1]], k }));
  // the frame: the tangent from the neighbors, the reference up made square to it
  const T = new Float64Array(N * 3), U0 = new Float64Array(N * 3), Rr = new Float64Array(N * 3), kap = new Float64Array(N * 3);
  for (let i = 0; i < N; i++) {
    const a = at(pos, (i + N - 1) % N), b = at(pos, (i + 1) % N), t = nrm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), zr = at(zref, i), d = dot(zr, t), u = nrm([zr[0] - d * t[0], zr[1] - d * t[1], zr[2] - d * t[2]]), r = crs(t, u);
    for (let k = 0; k < 3; k++) { T[i * 3 + k] = t[k]; U0[i * 3 + k] = u[k]; Rr[i * 3 + k] = r[k]; }
  }
  for (let i = 0; i < N; i++) { const a = at(T, (i + N - 1) % N), b = at(T, (i + 1) % N); for (let k = 0; k < 3; k++) kap[i * 3 + k] = (b[k] - a[k]) / (2 * ds); }
  // the radius, the section and the twist at each sample, from the pieces
  const rad = new Float64Array(N), hwA = new Float64Array(N), hhA = new Float64Array(N), nA = new Float64Array(N), hs = new Float64Array(N), tw = new Float64Array(N), look = new Uint8Array(N), sec = new Uint8Array(N), pcAt = new Int16Array(N);
  const base = TUBE.rStd - 0.8 + rnd() * 1.6, ph = rnd() * TAU, looks = LOOKS.slice();
  for (let i = looks.length - 1; i > 0; i--) { const q = Math.floor(rnd() * (i + 1)); [looks[i], looks[q]] = [looks[q], looks[i]]; }
  pcs.forEach((pc, k) => { pc.look = looks[k % 3]; });
  // (open zones: a half-pipe in one long piece, a trough in another; never over a loop, a corkscrew or a pinch)
  const can = pcs.filter((pc) => (pc.type === 'sweeper' || pc.type === 'straight' || pc.type === 'hill') && pc.s1 - pc.s0 >= 560 && !pc.role);
  const zones = [];
  if (can.length) {
    const a = can[Math.floor(rnd() * can.length)], rest = can.filter((pc) => Math.abs(pc.k - a.k) > 1);
    a.open = 'half'; zones.push(a);
    if (rest.length) { const b = rest[Math.floor(rnd() * rest.length)]; b.open = 'trough'; zones.push(b); }
  }
  let ck = 0;
  for (let i = 0; i < N; i++) {
    const s = i * ds;
    while (ck < pcs.length - 1 && s >= pcs[ck].s1) ck++;
    const pc = pcs[ck], u = (s - pc.s0) / Math.max(1, pc.s1 - pc.s0);
    pcAt[i] = ck; look[i] = LOOKS.indexOf(pc.look);
    let r = base + 1.2 * Math.sin((s / total) * TAU * 3 + ph);
    if (pc.type === 'pinch') { const w = sm(Math.min(u, 1 - u) / 0.28); r = r + (pc.r - r) * w; }
    if (pc.type === 'loop') r = TUBE.rStd;
    if (pc.type === 'corkscrew') r = r + (pc.r - r) * sm(Math.min(u, 1 - u) / 0.15);
    let h = Math.PI, kind = 0;
    if (pc.open) {
      const tr = Math.min(TUBE.open.transition, (pc.s1 - pc.s0) * 0.22), w = sm((s - pc.s0) / tr) * sm((pc.s1 - s) / tr), half = pc.open === 'half' ? TUBE.open.half : TUBE.open.trough;
      h = Math.PI + (half - Math.PI) * w; kind = w > 0.5 ? (pc.open === 'half' ? 1 : 2) : 0;
      if (pc.open === 'half') r = r + 1.5 * w; // (the half-pipe a little wider)
    }
    if (pc.type === 'corkscrew') tw[i] = pc.twist * sm(u);
    r = clamp(r, TUBE.rMin, TUBE.rMax);
    let hw = r, hh = r, nn = 2;
    if (pc.role === 'start') { const w2 = sm(s / TUBE.start.blend) * sm((TUBE.start.hold + TUBE.start.blend - s) / TUBE.start.blend); hw = r + (TUBE.start.hw - r) * w2; hh = Math.max(r, r + (TUBE.start.hh - r) * w2); nn = 2 + (TUBE.start.n - 2) * w2; } // (the start: wide, as high as round, blending to round)
    hwA[i] = hw; hhA[i] = hh; nA[i] = nn; rad[i] = Math.sqrt(hw * hh); hs[i] = h; sec[i] = kind;
  }
  // the bank: toward the inside of a bend, so the outside wall is the floor; smoothed
  const bank = new Float64Array(N), raw = new Float64Array(N);
  for (let i = 0; i < N; i++) { const kl = kap[i * 3] * Rr[i * 3] + kap[i * 3 + 1] * Rr[i * 3 + 1] + kap[i * 3 + 2] * Rr[i * 3 + 2]; raw[i] = clamp(Math.atan((TUBE.bank.v * TUBE.bank.v * kl) / TUBE.bank.g), -TUBE.bank.max, TUBE.bank.max); }
  const win = Math.round(TUBE.bank.smooth / ds);
  for (let i = 0; i < N; i++) { let a = 0; for (let k = -win; k <= win; k++) a += raw[(i + k + N) % N]; bank[i] = a / (2 * win + 1); }
  // the frame: U is U0 turned about T by the bank and the twist; R = T x U
  const U = new Float64Array(N * 3), R = new Float64Array(N * 3);
  for (let i = 0; i < N; i++) {
    const t = at(T, i), u = turn(at(U0, i), t, bank[i] + tw[i]), r = crs(t, u);
    for (let k = 0; k < 3; k++) { U[i * 3 + k] = u[k]; R[i * 3 + k] = r[k]; }
  }
  // the curvature vector, from the final tangents (the same)
  const tube = { N, ds, L: total, pos, T, U, R, kap, rad, hw: hwA, hh: hhA, nn: nA, hs, sec, look, tw, bank, pcAt, pieces: pcs, zones, looks: LOOKS };
  return finish(tube);
}

/** The functions on a sampled tube. */
function finish(tube) {
  const { N, ds, L } = tube, g3 = (A, i) => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]];
  const wrap = (s) => ((s % L) + L) % L;
  /** The tube at arc length s (wraps): { s, center, tangent, normal (up from the floor toward the axis), binormal (to the right), radius, span, curvature, frame, bank, twist }. */
  tube.tubeAt = (s) => {
    s = wrap(s);
    const f = s / ds, i = Math.floor(f) % N, j = (i + 1) % N, t = f - Math.floor(f), mix = (A, k) => A[i * 3 + k] + (A[j * 3 + k] - A[i * 3 + k]) * t;
    const c = [mix(tube.pos, 0), mix(tube.pos, 1), mix(tube.pos, 2)], tan = nrm([mix(tube.T, 0), mix(tube.T, 1), mix(tube.T, 2)]), u0 = [mix(tube.U, 0), mix(tube.U, 1), mix(tube.U, 2)], d = dot(u0, tan), up = nrm([u0[0] - d * tan[0], u0[1] - d * tan[1], u0[2] - d * tan[2]]), rt = crs(tan, up);
    const half = tube.hs[i] + (tube.hs[j] - tube.hs[i]) * t, kind = SECTIONS[tube.sec[(t < 0.5 ? i : j)]], lp = (A) => A[i] + (A[j] - A[i]) * t, radius = lp(tube.rad), hw = lp(tube.hw), hh = lp(tube.hh), nn = lp(tube.nn);
    return { s, i, center: c, tangent: tan, normal: up, binormal: rt, frame: { tangent: tan, normal: up, binormal: rt }, radius, hw, hh, n: nn, span: { kind, half, open: half < Math.PI - 1e-3, look: LOOKS[tube.look[i]] }, curvature: [mix(tube.kap, 0), mix(tube.kap, 1), mix(tube.kap, 2)], bank: tube.bank[i] + (tube.bank[j] - tube.bank[i]) * t, twist: tube.tw[i] + (tube.tw[j] - tube.tw[i]) * t };
  };
  /** The wall at (s, theta): { p, n (the true inward normal, from the section's gradient), t (along the wall, toward increasing theta), s, theta, inside (theta is on a wall, not in the opening), hw, hh, n_exp }. theta 0 is the floor, positive to the right, pi the ceiling. */
  tube.surfaceAt = (s, theta) => {
    const q = tube.tubeAt(s), w = wallAt(q, theta);
    return { p: [q.center[0] + w.off[0], q.center[1] + w.off[1], q.center[2] + w.off[2]], n: w.n, t: w.t, s: q.s, theta, radius: q.radius, hw: q.hw, hh: q.hh, nExp: q.n, inside: Math.abs(wrapPi(theta)) <= q.span.half + 1e-9 };
  };
  tube.sectionAt = (s) => tube.tubeAt(s).span;
  return tube;
}
/**
 * The wall of a tubeAt result at the angle-like parameter theta (0: the floor, + to the right, pi: the ceiling). The section is a superellipse |X/hw|^n + |Y/hh|^n = 1 (X to the
 * right, Y up the section's own up): the point is where the ray at theta from the middle meets it, the normal is the curve's gradient (not the way to the middle).
 * Returns { off (the middle to the wall point, 3D), n (the unit inward normal, 3D), t (unit, along the wall toward + theta), dl (m of wall per radian), X, Y }.
 */
export function wallAt(q, th) {
  const { hw, hh, n } = q, s = Math.sin(th), c = Math.cos(th), as = Math.abs(s), ac = Math.abs(c);
  const G = Math.pow(as / hw, n) + Math.pow(ac / hh, n), r = Math.pow(G, -1 / n), X = r * s, Y = -r * c;
  const gx = Math.pow(Math.abs(X) / hw, n - 1) * Math.sign(X) / hw, gy = Math.pow(Math.abs(Y) / hh, n - 1) * Math.sign(Y) / hh, gl = Math.hypot(gx, gy) || 1, nx = gx / gl, ny = gy / gl;
  const dG = n * (Math.pow(as / hw, n - 1) * Math.sign(s) * c / hw - Math.pow(ac / hh, n - 1) * Math.sign(c) * s / hh), dr = -(1 / n) * Math.pow(G, -1 / n - 1) * dG;
  const dX = dr * s + r * c, dY = -dr * c + r * s, dl = Math.hypot(dX, dY) || 1, R = q.binormal, U = q.normal;
  return { off: [X * R[0] + Y * U[0], X * R[1] + Y * U[1], X * R[2] + Y * U[2]], n: [-(nx * R[0] + ny * U[0]), -(nx * R[1] + ny * U[1]), -(nx * R[2] + ny * U[2])], t: [(dX * R[0] + dY * U[0]) / dl, (dX * R[1] + dY * U[1]) / dl, (dX * R[2] + dY * U[2]) / dl], dl, X, Y };
}
/** The section coordinates (X right, Y up) of a world point p about a tubeAt result, the angle-like parameter of the wall point on its ray, and how far in it is (F^(1/n): 1 at the wall, 0 at the middle). */
export function sectionOf(q, p) {
  const rel = [p[0] - q.center[0], p[1] - q.center[1], p[2] - q.center[2]], X = rel[0] * q.binormal[0] + rel[1] * q.binormal[1] + rel[2] * q.binormal[2], Y = rel[0] * q.normal[0] + rel[1] * q.normal[1] + rel[2] * q.normal[2];
  const F = Math.pow(Math.abs(X) / q.hw, q.n) + Math.pow(Math.abs(Y) / q.hh, q.n);
  return { X, Y, theta: Math.atan2(X, -Y), k: Math.pow(F, 1 / q.n), axial: rel[0] * q.tangent[0] + rel[1] * q.tangent[1] + rel[2] * q.tangent[2] };
}
export const wrapPi = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };

/** The line clear of itself: no two samples more than 120 m apart along it nearer than the tube's width and a gap. */
function selfClear(tube) {
  const { N, ds, pos } = tube, cell = 90, map = new Map(), need = 2 * TUBE.rMax + 24, step = Math.max(1, Math.round(9 / ds));
  for (let i = 0; i < N; i += step) { const k = `${Math.floor(pos[i * 3] / cell)},${Math.floor(pos[i * 3 + 1] / cell)},${Math.floor(pos[i * 3 + 2] / cell)}`; (map.get(k) || map.set(k, []).get(k)).push(i); }
  const far = Math.round(130 / ds);
  for (let i = 0; i < N; i += step) {
    const cx = Math.floor(pos[i * 3] / cell), cy = Math.floor(pos[i * 3 + 1] / cell), cz = Math.floor(pos[i * 3 + 2] / cell);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const j of map.get(`${cx + a},${cy + b},${cz + c}`) || []) {
      const gap = Math.min(Math.abs(j - i), N - Math.abs(j - i));
      if (gap < far) continue;
      if (Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]) < need) return false;
    }
  }
  return true;
}

// ───────── over a site ─────────
/** The raw tube turned by rot about z and moved by (ox, oy, oz): a new tube with the same functions. */
export function place(raw, rot, ox, oy, oz) {
  const N = raw.N, c = Math.cos(rot), s = Math.sin(rot), T = { ...raw };
  const mv = (A, move) => { const B = new Float64Array(A.length); for (let i = 0; i < N; i++) { const x = A[i * 3], y = A[i * 3 + 1]; B[i * 3] = x * c - y * s + (move ? ox : 0); B[i * 3 + 1] = x * s + y * c + (move ? oy : 0); B[i * 3 + 2] = A[i * 3 + 2] + (move ? oz : 0); } return B; };
  T.pos = mv(raw.pos, true); T.T = mv(raw.T, false); T.U = mv(raw.U, false); T.R = mv(raw.R, false); T.kap = mv(raw.kap, false);
  return finish(T);
}

/** The pickups along a tube's line: every `every` m (PICKUP_EVERY), off any loop: [{ id, kind ('boost' | 'over'), s, th, p, up, back }], an overcharge every third. */
export const PICKUP_MIN = 600; // m: the least spacing of a file's pickups (closer ones are thinned)
export const PICKUP_EVERY = 800; // m of line between two power-ups (was 460: the boosts are sparse, so a pickup is worth planning for)
export function pickupsOf(tube, every = PICKUP_EVERY, fill = false) {
  const out = [], at = (s, n) => {
    const q = tube.tubeAt(s), th = (n % 2 ? 1 : -1) * 0.18 * (n % 4 < 2 ? 1 : 2) * (q.span.open ? 0.5 : 1), w = wallAt(q, th);
    return { id: `pw${n}`, kind: n % 3 === 2 ? 'over' : 'boost', s, th, p: [q.center[0] + w.off[0] + w.n[0] * 2.6, q.center[1] + w.off[1] + w.n[1] * 2.6, q.center[2] + w.off[2] + w.n[2] * 2.6], up: w.n.slice(), back: 0 };
  };
  let n = 0;
  for (let s = 330; s < tube.L - 120; s += every) {
    const q = tube.tubeAt(s), pc = tube.pieces[tube.pcAt[q.i]];
    if (pc.type === 'loop') continue;
    out.push(at(s, n++));
  }
  // (a track from a file, whose steep stretches all read as loops: where that leaves a gap of over 1.6 spacings, power-ups go in it too, so they spread along the lap)
  if (fill && out.length > 1) {
    const gaps = [];
    for (let i = 0; i + 1 < out.length; i++) { const a = out[i].s, b = out[i + 1].s; if (b - a > every * 1.6) gaps.push([a, b]); } // (not the one over the start line)
    // (a fill point is not put on a steep stretch or a loop: it moves along the lap to the nearest place that is not, up to 240 m either way)
    const flatAt = (s) => { const q = tube.tubeAt(s); return tube.pieces[tube.pcAt[q.i]].type !== 'loop' && Math.abs(q.tangent[2]) < 0.45; };
    const nudge = (s) => { for (let d = 0; d <= 240; d += 30) for (const sg of d ? [1, -1] : [1]) if (flatAt(s + sg * d)) return s + sg * d; return s; };
    for (const [a, b] of gaps) { const k = Math.round((b - a) / every); for (let j = 1; j < k; j++) out.push(at(nudge(a + ((b - a) * j) / k), n++)); }
    out.sort((p, q) => p.s - q.s);
    out.forEach((p, i) => { p.id = `pw${i}`; p.kind = i % 3 === 2 ? 'over' : 'boost'; });
  }
  return out;
}
/** The eight grid slots: two staggered rows of four, 11 m apart across, on the floor before the start gate (rows 22 and 40 m back): [{ s, th, lat }]. */
export function gridOf(tube, s0) {
  const out = [];
  for (let k = 0; k < 8; k++) {
    const row = k >> 2, col = k & 3, lat = (col - 1.5) * 11 + (row ? 5.5 : 0), s = s0 - 22 - row * 18, q = tube.tubeAt(s), th = Math.atan2(lat, q.hh); // (the floor under it: the ray from the middle through (lat, -hh) is close enough: the craft's theta sits it on the wall there)
    out.push({ s, th: clampFloor(q, lat), lat, k: k + 1 });
  }
  return out;
}
/** The angle-like parameter of the floor point at sideways distance lat (X): the wall point's own X = lat, found by bisection. */
function clampFloor(q, lat) {
  let lo = -Math.PI / 2, hi = Math.PI / 2;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (wallAt(q, m).X < lat) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

// ───────── the pylons ─────────
export const PYLON = { every: 80, w: 3.6, cap: { along: 5.4, across: 11.5, h: 1.3, under: 0.6 }, beam: 3.2, pad: 7.5, slide: 32, reach: 72 }; // (m: how far apart; a column's width; its cap's half lengths, height, and how far out from the riding surface it starts (past the 0.55 m wall); a straddling beam's height; the room a column leaves to any other stretch of the tube, its foot being wider than it is; how far it may slide along the line for that, and how far out a leg may stand)
/** Whether a point is clear of the tube: none of its stretches within pad (m) of it, the one within 30 m of s along the line left out (s null: none left out). The samples are gathered once, in cells of the ground plan. */
function roomAround(tube) {
  const cell = 64, step = 3, cells = new Map(), key = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  for (let s = 0; s < tube.L; s += step) { const q = tube.tubeAt(s), k = key(q.center[0], q.center[1]); (cells.get(k) || cells.set(k, []).get(k)).push(q); }
  const near = (x, y) => { const out = [], a = Math.floor(x / cell), b = Math.floor(y / cell); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(cells.get(`${a + i},${b + j}`) || [])); return out; };
  const hits = (q, p, pad, s) => {
    if (s != null) { const d = Math.abs(q.s - s); if (Math.min(d, tube.L - d) < 30) return false; }
    const o = sectionOf(q, p);
    return Math.abs(o.axial) <= step / 2 + pad && (o.k - 1) * Math.min(q.hw, q.hh) < pad;
  };
  return {
    point: (p, pad, s = null) => !near(p[0], p[1]).some((q) => hits(q, p, pad, s)),
    /** A column at x, y from z0 up to z1. */
    column(x, y, z0, z1, pad, s = null) {
      for (const q of near(x, y)) {
        const R = Math.max(q.hw, q.hh) + pad + 4, d = Math.hypot(q.center[0] - x, q.center[1] - y);
        if (d > R) continue;
        for (let z = Math.max(z0, q.center[2] - R); z <= Math.min(z1, q.center[2] + R); z += 2) if (hits(q, [x, y, z], pad, s)) return false;
      }
      return true;
    },
  };
}
/**
 * The pylons under a tube, about every 80 m where the ground is there to be had: { s, x, y, gz, top, hd, w, cap: { p, t, r, n }, legs: [{ x, y, gz, top }], beam: [p0, p1] | null }. The cap lies along the line
 * (t ahead, r level across, n up) just under the wall, so on a slope it does not come up through the floor. The column goes straight down from it, if no other stretch of the tube is in its way; if one is,
 * the pylon slides along the line to where none is, or else it is a frame: two legs out to either side of what is below and a beam across under the cap. Where neither fits there is no pylon.
 */
export const footOf = (h) => Math.max(PYLON.w, h / 40);
export function pylonsOf(tube, G) {
  const room = roomAround(tube), out = [], C = PYLON.cap, L = tube.L;
  const seat = (s) => { // the cap under the tube at s, or null where no pylon stands
    const q = tube.tubeAt(s), pc = tube.pieces[tube.pcAt[q.i]];
    if (pc.type === 'loop' && pc.s1 - s > 60 && s - pc.s0 > 60) return null;
    if (Math.abs(q.tangent[2]) > 0.55) return null;
    const lowest = (q) => { let low = null; for (let a = -q.span.half; a <= q.span.half + 1e-6; a += 0.06) { const w = wallAt(q, a).off; if (!low || w[2] < low[2]) low = w; } return [0, 1, 2].map((k) => q.center[k] + low[k]); };
    const t = q.tangent, r = nrm([t[1], -t[0], 0]), n = crs(r, t), w0 = lowest(q), under = C.under + Math.max(0, ...[-1, 1].map((u) => { const w = lowest(tube.tubeAt(s + u * C.along)); return dot([w0[0] - w[0], w0[1] - w[1], w0[2] - w[2]], n); })); // (over a crest the wall falls away from the cap's ends: lower by that much)
    const p = [0, 1, 2].map((k) => w0[k] - n[k] * under), b = [0, 1, 2].map((k) => p[k] - n[k] * C.h);
    if (G(b[0], b[1]) > b[2] - 3) return null;
    for (const u of [-1, 0, 1]) for (const v of [-1, -0.5, 0.5, 1]) if (!room.point([0, 1, 2].map((k) => p[k] + t[k] * C.along * u + r[k] * C.across * v), C.h + 1, s)) return null; // (another stretch right beside this one)
    return { s, p, t, r, n, b };
  };
  // (a tall column is sturdier: its foot is as wide as the height over 40 m and it tapers to the pylon's width at the tube; room is kept round that wider foot)
  const column = (c, x, y, top) => { const gz = G(x, y), wf = footOf(top - gz); return top - gz > 2 && room.column(x, y, gz, top - 2, PYLON.pad + (wf - PYLON.w) / 2, c.s) ? { x, y, gz, top, wf } : null; };
  const slides = [0]; for (let d = 8; d <= PYLON.slide; d += 8) slides.push(d, -d);
  for (let at = 40; at < L - 20; at += PYLON.every) {
    let got = null;
    for (const d of slides) { const c = seat(at + d); if (!c) continue; const g = column(c, c.b[0], c.b[1], c.b[2] + 0.4); if (g) { got = { c, legs: [g], beam: null }; break; } }
    if (!got) for (const d of slides) {
      const c = seat(at + d); if (!c) continue;
      const z = c.b[2] - PYLON.beam / 2 + 0.3, leg = (sg) => {
        for (let o = 10; o <= PYLON.reach; o += 3) {
          const x = c.b[0] + c.r[0] * o * sg, y = c.b[1] + c.r[1] * o * sg;
          if (!room.point([x, y, z], PYLON.beam / 2 + 1, c.s)) return null; // (the beam itself would run into a tube)
          const g = column(c, x, y, z); if (g) return g;
        }
        return null;
      };
      const a = leg(-1), b = leg(1);
      if (a && b) { got = { c, legs: [a, b], beam: [[a.x, a.y, z], [b.x, b.y, z]] }; break; }
    }
    if (!got) continue;
    const { c, legs, beam } = got;
    out.push({ s: c.s, x: c.b[0], y: c.b[1], gz: Math.min(...legs.map((g) => g.gz)), top: c.p[2], hd: Math.atan2(c.t[1], c.t[0]), w: PYLON.w, cap: { p: c.p, t: c.t, r: c.r, n: c.n }, legs, beam });
  }
  return out;
}

/** A tube track's gates, line points, pylons, pickups and grid, on the ground g(x, y) (m). */
function furnish(tr, G, fixed = null) {
  const { tube } = tr, L = tube.L, count = fixed ? fixed.checks.length + 1 : Math.max(6, Math.round(L / TUBE.gates)), gates = [], s0 = fixed ? fixed.start : TUBE.start.hold;
  for (let k = 0; k < count; k++) {
    let s = fixed ? (k === 0 ? fixed.start : fixed.checks[k - 1]) : s0 + (k * L) / count;
    if (!fixed) for (let tries = 0; tries < 60; tries++) { const q = tube.tubeAt(s); if (!q.span.open && Math.abs(q.tangent[2]) < 0.45 && tube.pieces[tube.pcAt[q.i]].type !== 'loop') break; s += TUBE.ds * 4; }
    const q = tube.tubeAt(s), hd = Math.atan2(q.tangent[1], q.tangent[0]);
    gates.push({ k, s, i: Math.round(s / TUBE.ds) % tube.N, x: q.center[0], y: q.center[1], z: q.center[2], g: G(q.center[0], q.center[1]), hd, hw: Math.max(q.hw, q.hh) + 4, r: q.radius, sec: { hw: q.hw, hh: q.hh, n: q.n }, deck: false });
  }
  tr.gates = gates; tr.gateCount = count;
  const pts = [], step = Math.max(1, Math.round(20 / TUBE.ds));
  for (let i = 0; i < tube.N; i += step) {
    const x = tube.pos[i * 3], y = tube.pos[i * 3 + 1], z = tube.pos[i * 3 + 2], t = [tube.T[i * 3], tube.T[i * 3 + 1], tube.T[i * 3 + 2]];
    pts.push({ x, y, z, g: G(x, y), s: i * TUBE.ds, hd: Math.atan2(t[1], t[0]), r: tube.rad[i] });
  }
  tr.pts = pts;
  tr.pylons = pylonsOf(tube, G);
  // (a file's pickups: where they float is from their line position and theta, on the placed tube)
  tr.pickups = (fixed && fixed.pickups ? fixed.pickups : pickupsOf(tube, PICKUP_EVERY, !!fixed)).map((pk) => { const q = tube.tubeAt(pk.s), w = wallAt(q, pk.th), h = Number.isFinite(pk.h) ? pk.h : 2.6; return { ...pk, p: [q.center[0] + w.off[0] + w.n[0] * h, q.center[1] + w.off[1] + w.n[1] * h, q.center[2] + w.off[2] + w.n[2] * h], up: w.n.slice() }; });
  const g0 = gates[0];
  tr.grid = fixed && fixed.grid ? fixed.grid : gridOf(tube, g0.s);
  tr.slots = tr.grid.map((g) => { const q = tube.tubeAt(g.s); return { x: q.center[0], y: q.center[1], psi: Math.atan2(q.tangent[1], q.tangent[0]), s: g.s, th: g.th }; });
  tr.start = { s: tr.grid[0].s, theta: tr.grid[0].th, gate: g0.s }; // (the player's slot: grid_1)
}

/** A raw tube set over a site: turned and lifted to clear the ground, as low and as far from the settlement as it can. Returns { tube, ... } pieces of a track, or null. */
function setOver(raw, body, site, seed) {
  const F = makeFrame(body, site.nb), rnd = rngOf(`${seed}:tube:site`);
  let best = null;
  const a0 = rnd() * TAU;
  for (let cand = 0; cand < 18; cand++) {
    const rot = a0 + ((cand % 6) * TAU) / 6 + (rnd() - 0.5) * 0.4, dist = 1100 + (cand % 3) * 420 + rnd() * 300, ang = rnd() * TAU, ox = Math.cos(ang) * dist, oy = Math.sin(ang) * dist;
    const probe = place(raw, rot, ox, oy, 0);
    let oz = -Infinity, near = Infinity, tot = 0, n = 0;
    const idx = Math.round(12 / TUBE.ds), G = [];
    for (let i = 0; i < probe.N; i += idx) {
      const x = probe.pos[i * 3], y = probe.pos[i * 3 + 1], z = probe.pos[i * 3 + 2], g = F.ground(x, y), r = probe.hh[i], h = Math.hypot(x, y);
      G.push([g, z, r]); near = Math.min(near, h); oz = Math.max(oz, g + TUBE.clearGround + r - z);
    }
    if (near < TUBE.keepOut) continue;
    for (const [g, z, r] of G) { tot += oz + z - r - g; n++; }
    const cost = tot / n;
    if (!best || cost < best.cost) best = { cost, rot, ox, oy, oz };
  }
  if (!best) return null;
  return { F, tube: place(raw, best.rot, best.ox, best.oy, best.oz) };
}

/**
 * A tube track on a site (the settlement's own record: { id, name, nb }), from a seed (or from a track.json: `file`, see loadTubeJson): the raw tube turned and lifted over
 * the ground to sit as low and as clear of the settlement as it can. Returns a race track { kind: 'circuit', tube (the geometry: tubeAt, surfaceAt), pts, gates, slots, pickups,
 * pylons, ... } or null.
 */
export function tubeTrack(body, site, seed, file = registered) {
  let raw = null, fixed = null, fileId = null;
  if (typeof file === 'string') { fileId = file; file = files.get(file); if (!file) return null; } // (a named track file the game has: a spec says 'lava-noodle', the save keeps no points)
  if (file) { const L = loaded(file); if (L) { raw = L.tube; fixed = L.fixed; } }
  if (!raw) raw = generateTube(seed);
  if (!raw) return null;
  const put = setOver(raw, body, site, seed);
  if (!put) return null;
  const { F, tube } = put, id = String(site.id || site.name), rnd = rngOf(`${seed}:tube:name`);
  const tr = { kind: 'circuit', tube, tubeTrack: true, map3d: true, seed: String(seed), siteName: site.name, bodyId: body.id, nb: site.nb, frame: F, ground: F.ground, length: tube.L, laps: fileLaps.get(fileId) || (tube.L < 6600 ? 3 : 2), attempt: raw.attempt, tubeKind: 'tube', fromFile: !!fixed, ...(lavaWorld(body) ? { hazardKind: 'lava' } : {}) }; // (a volcanic or hot world: lava channels glow on the ground under the tube, tubemesh.js lavaStrips)
  furnish(tr, F.ground, fixed ? { start: fixed.start, checks: fixed.checks, pickups: null, grid: null, ...fixedPlace(fixed, tube) } : null);
  tr.id = `tube:${body.id}:${id}:${seedKey(fixed ? `file:${(file && file.id) || ''}` : seed)}`;
  tr.name = fixed && typeof file.name === 'string' && file.name ? file.name : `${site.name} ${['Tubeway', 'Pipeline', 'Conduit', 'Slipstream', 'Coil'][Math.floor(rnd() * 5)]}`; // (a named file's own name)
  tr.obstacles = [{ x: 0, y: 0, r: 330, h: 48, kind: 'dome' }];
  tr.index = null;
  return tr;
}
const seedKey = (seed) => { let h = 0; for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) | 0; return (h >>> 0).toString(36); };

/** A tube track from a mission's spec: { kind: 'tube', seed, baseId | dev: { bodyId } }. */
export function tubeFromSpec(scene, spec) {
  const base = spec.baseId ? scene.bases.find((b) => b.id === spec.baseId) : null;
  const body = base ? scene.byId[base.bodyId] : scene.byId[spec.dev && spec.dev.bodyId];
  if (!body) return null;
  const site = base ? siteOfBase(base) : devSite(body, spec.siteSeed || spec.seed);
  if (!site) return null;
  return tubeTrack(body, site, spec.seed, spec.file);
}

// ───────── track.json: the tube as a file, in and out ─────────
// { "points": [{ x, y, z (the middle of the cross-section), up: [x, y, z] (the section's +Y, unit, square to the tangent; it carries the whole roll, tilt is not read), section: 'tube' | 'half' | 'trough', hw, hh, n, span? }],
//   "markers": { 'start': [x, y, z], 'check_1': ..., 'pickup_boost_a': ..., 'pickup_overcharge_a': ..., 'grid_1' ... 'grid_8' } }   (one format everywhere; a list of { name, x, y, z } is read too)
// Axes in meters: +X fore, +Y starboard, +Z up, the origin on the ride line at the start gate. Points are 2 to 5 m apart round a closed loop. `span` (the half angle of the wall, rad) is ours;
// a file without it has it from the section's name, smoothed over the opening's length.
const toFile = (v) => [v[0], -v[1], v[2]];

/** A tube as a track.json object (the generator's output in the file's format). gates: the track's, pickups and grid optional. step: m between points (the sampling's own). */
export function tubeToJson(tr, step = TUBE.ds) {
  const tube = tr.tube, g0 = tr.gates[0], q0 = tube.tubeAt(g0.s), hd = Math.atan2(q0.tangent[1], q0.tangent[0]), c = Math.cos(-hd), s = Math.sin(-hd), o = q0.center;
  const F = (p) => { const x = p[0] - o[0], y = p[1] - o[1], z = p[2] - o[2]; return toFile([x * c - y * s, x * s + y * c, z]); };
  const Fv = (v) => toFile([v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]]);
  const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000, k = Math.max(1, Math.round(step / TUBE.ds)), points = [];
  // (points evenly round the loop from the start gate, so the closing segment is as long as the rest and the first point is the origin)
  const np = Math.max(20, Math.round(tube.L / (k * TUBE.ds)));
  for (let m = 0; m < np; m++) {
    const q = tube.tubeAt(g0.s + (m * tube.L) / np), p = F(q.center), up = Fv(q.normal);
    points.push({ x: r2(p[0]), y: r2(p[1]), z: r2(p[2]), up: up.map(r3), tilt: 0, section: q.span.kind, hw: r2(q.hw), hh: r2(q.hh), n: r3(q.n), span: r3(q.span.half) });
  }
  const mk = (p) => { const f = F(p); return [r2(f[0]), r2(f[1]), r2(f[2])]; };
  const markers = { start: mk(q0.center) };
  tr.gates.slice(1).forEach((g, i) => { markers[`check_${i + 1}`] = mk([g.x, g.y, g.z]); });
  let nb = 0, no = 0;
  for (const pk of tr.pickups) markers[pk.kind === 'over' ? `pickup_overcharge_${++no}` : `pickup_boost_${++nb}`] = mk(pk.p);
  for (const g of tr.grid) { const q = tube.tubeAt(g.s), w = wallAt(q, g.th), p = [q.center[0] + w.off[0] + w.n[0] * 1.6, q.center[1] + w.off[1] + w.n[1] * 1.6, q.center[2] + w.off[2] + w.n[2] * 1.6]; markers[`grid_${g.k}`] = mk(p); }
  return { format: 'tube-track-1', length: r2(tube.L), points, markers };
}

/**
 * A raw tube (and the markers) from a track.json object, or null if it is not one (fewer than 20 points, a point missing its numbers). The points are laid on a uniform line round the loop (linear between them), the frame from `up` made square to the line, the wall's span from `span` or the section's name, the looks cycled. Axes into ours: file
 * (X fore, Y starboard, Z up) to (x, y, z) with y = -Y. Returns { tube, fixed: { start, checks (s), pickups, grid } }.
 */
export function loadTubeJson(J) {
  const P = J && J.points;
  if (!Array.isArray(P) || P.length < 20 || !P.every((p) => p && [p.x, p.y, p.z].every(Number.isFinite) && Array.isArray(p.up) && p.up.length === 3 && Number.isFinite(p.hw) && Number.isFinite(p.hh))) return null;
  const m = P.length, pos = P.map((p) => [p.x, -p.y, p.z]), cum = [0];
  for (let i = 1; i <= m; i++) { const a = pos[i - 1], b = pos[i % m]; cum.push(cum[i - 1] + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); }
  const total = cum[m], N = Math.round(total / TUBE.ds), ds = total / N;
  const A = (n) => new Float64Array(n * 3), P3 = A(N), Z3 = A(N), hwA = new Float64Array(N), hhA = new Float64Array(N), nA = new Float64Array(N), hs = new Float64Array(N), sec = new Uint8Array(N), tw = new Float64Array(N), bank = new Float64Array(N);
  let j = 0;
  const spanOf = (p) => (Number.isFinite(p.span) ? p.span : p.section === 'half' ? TUBE.open.half : p.section === 'trough' ? TUBE.open.trough : Math.PI);
  for (let i = 0; i < N; i++) {
    const sA = i * ds;
    while (j < m - 1 && cum[j + 1] < sA) j++;
    const t = (sA - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]), a = P[j], b = P[(j + 1) % m], pa = pos[j], pb = pos[(j + 1) % m], mix = (x, y) => x + (y - x) * t;
    const ua = [a.up[0], -a.up[1], a.up[2]], ub = [b.up[0], -b.up[1], b.up[2]], u = nrm([mix(ua[0], ub[0]), mix(ua[1], ub[1]), mix(ua[2], ub[2])]);
    for (let k = 0; k < 3; k++) { P3[i * 3 + k] = mix(pa[k], pb[k]); Z3[i * 3 + k] = u[k]; }
    hwA[i] = mix(a.hw, b.hw); hhA[i] = mix(a.hh, b.hh); nA[i] = mix(a.n || 2, b.n || 2); hs[i] = mix(spanOf(a), spanOf(b)); sec[i] = SECTIONS.indexOf((t < 0.5 ? a : b).section) < 0 ? 0 : SECTIONS.indexOf((t < 0.5 ? a : b).section);
    bank[i] = 0; // (the file's `up` carries the whole roll: tilt is not read, up wins)
  }
  // (a file with no `span`: the opening eased over the transition's length, so it is not a step)
  if (!P.every((p) => Number.isFinite(p.span))) {
    const w = Math.round(TUBE.open.transition / 2 / ds), sm2 = new Float64Array(N);
    for (let i = 0; i < N; i++) { let a = 0; for (let k = -w; k <= w; k++) a += hs[(i + k + N) % N]; sm2[i] = a / (2 * w + 1); }
    hs.set(sm2);
  }
  const T = A(N), U = A(N), R = A(N), kap = A(N), at = (arr, i) => [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]];
  for (let i = 0; i < N; i++) {
    const a = at(P3, (i + N - 1) % N), b = at(P3, (i + 1) % N), t = nrm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), z = at(Z3, i), d = dot(z, t), u = nrm([z[0] - d * t[0], z[1] - d * t[1], z[2] - d * t[2]]), r = crs(t, u);
    for (let k = 0; k < 3; k++) { T[i * 3 + k] = t[k]; U[i * 3 + k] = u[k]; R[i * 3 + k] = r[k]; }
  }
  for (let i = 0; i < N; i++) { const a = at(T, (i + N - 1) % N), b = at(T, (i + 1) % N); for (let k = 0; k < 3; k++) kap[i * 3 + k] = (b[k] - a[k]) / (2 * ds); }
  // the pieces, made up: runs where the line stands up on end are a loop; the rest, 450 m pieces with the looks cycled
  const pcs = [], pcAt = new Int16Array(N), look = new Uint8Array(N);
  const steep = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (Math.abs(T[i * 3 + 2]) > 0.5) for (let k = -Math.round(120 / ds); k <= Math.round(120 / ds); k++) steep[(i + k + N) % N] = 1;
  let cur = null;
  for (let i = 0; i < N; i++) {
    const type = steep[i] ? 'loop' : 'straight';
    if (!cur || cur.type !== type || (type === 'straight' && (i - cur.i0) * ds > 450)) { if (cur) cur.s1 = i * ds; cur = { type, i0: i, s0: i * ds, s1: total, k: pcs.length, look: LOOKS[pcs.length % 3] }; pcs.push(cur); }
    pcAt[i] = cur.k; look[i] = LOOKS.indexOf(cur.look);
  }
  const rad = new Float64Array(N); for (let i = 0; i < N; i++) rad[i] = Math.sqrt(hwA[i] * hhA[i]);
  const tube = finish({ N, ds, L: total, pos: P3, T, U, R, kap, rad, hw: hwA, hh: hhA, nn: nA, hs, sec, look, tw, bank, pcAt, pieces: pcs, zones: [], looks: LOOKS });
  // the markers: where they are on the line (the nearest sample, then along it), and for the grid and the pickups where they are in the section (theta, height off the wall)
  const near = (x, y, z) => { let bi = 0, bd = Infinity; for (let i = 0; i < N; i++) { const d = (P3[i * 3] - x) ** 2 + (P3[i * 3 + 1] - y) ** 2 + (P3[i * 3 + 2] - z) ** 2; if (d < bd) { bd = d; bi = i; } } return bi * ds; };
  /** The station of a point in the ride space: s along the line, the angle-like theta on the wall and the height off it (along the wall's inward normal). */
  const station = (p) => {
    let s = near(...p), q = tube.tubeAt(s);
    for (let it = 0; it < 2; it++) { s = wrapSeam(total, s + sectionOf(q, p).axial); q = tube.tubeAt(s); }
    const so = sectionOf(q, p), w = wallAt(q, so.theta), rel = [p[0] - q.center[0] - w.off[0], p[1] - q.center[1] - w.off[1], p[2] - q.center[2] - w.off[2]];
    return { s, th: so.theta, h: Math.max(0.5, dot(rel, w.n)), q };
  };
  const M = markerList(J.markers).map((q) => ({ ...q, p: [q.x, -q.y, q.z] }));
  const named = (re) => M.filter((q) => re.test(q.name)).sort((a, b) => parseInt(a.name.replace(/\D+/g, ''), 10) - parseInt(b.name.replace(/\D+/g, ''), 10));
  const start = M.find((q) => q.name === 'start'), s0 = start ? near(...start.p) : 0;
  const checks = named(/^check_\d+$/).map((q) => near(...q.p)).sort((a, b) => ((a - s0 + total) % total) - ((b - s0 + total) % total));
  // (a marker that carries its own tube coordinates { s, theta, h }, as the importer's module has them, is taken at its word)
  const placed = (q) => (Number.isFinite(q.s) && Number.isFinite(q.theta) ? { s: wrapSeam(total, q.s), th: q.theta, h: Number.isFinite(q.h) ? q.h : 2.6 } : station(q.p));
  let pickups = named(/^pickup_(boost|overcharge)_[A-Za-z0-9_]+$/).map((q, i) => { const st = placed(q); return { id: `pw${i}`, kind: q.name.includes('overcharge') ? 'over' : 'boost', s: st.s, th: st.th, h: st.h, p: q.p, up: tube.tubeAt(st.s).normal.slice(), back: 0 }; });
  // (the boosts are sparse: of the file's pickups, any within PICKUP_MIN m of one kept before it (along the line, from the start of the file's list) is dropped)
  { const kept = []; for (const p of [...pickups].sort((a, b) => a.s - b.s)) if (kept.every((k) => Math.abs(k.s - p.s) >= PICKUP_MIN)) kept.push(p); pickups = pickups.filter((p) => kept.includes(p)); }
  // the grid: the file's slots where it has them, the generator's own (four across 11 m apart, two staggered rows, on the floor of the start section) for the rest
  const marked = new Map(named(/^grid_[1-8]$/).map((q) => { const st = placed(q); return [parseInt(q.name.replace(/\D+/g, ''), 10), { s: st.s, th: st.th, k: parseInt(q.name.replace(/\D+/g, ''), 10) }]; }));
  const grid = gridOf(tube, s0).map((g) => marked.get(g.k) || g);
  return { tube, fixed: { start: s0, checks, pickups: pickups.length ? pickups : null, grid, placed: { grid: marked.size, pickups: pickups.length } } };
}
const wrapSeam = (L, s) => ((s % L) + L) % L;
/** The markers of a track.json as a list [{ name, x, y, z, s?, theta?, h? }]: the file's object { name: [x, y, z] } (or { name: { x, y, z, s?, theta?, h? } }), or a list of { name, x, y, z }. */
export function markerList(mk) {
  const out = [], add = (name, v) => {
    const a = Array.isArray(v) ? v : v && typeof v === 'object' ? [v.x, v.y, v.z] : null;
    if (typeof name === 'string' && a && a.length === 3 && a.every(Number.isFinite)) out.push({ name, x: a[0], y: a[1], z: a[2], ...(v && !Array.isArray(v) ? { s: v.s, theta: v.theta, h: v.h } : {}) });
  };
  if (Array.isArray(mk)) for (const m of mk) add(m && m.name, m);
  else if (mk && typeof mk === 'object') for (const [k, v] of Object.entries(mk)) add(k, v);
  return out;
}
let registered = null;
const files = new Map(), fileLaps = new Map(), parsed = new WeakMap();
/** loadTubeJson of a file object, once (the track set over a site copies it, never changes it). */
const loaded = (J) => { let L = parsed.get(J); if (L === undefined) parsed.set(J, (L = loadTubeJson(J))); return L; };
/** Hand the game a named track file (a parsed track.json: the track modules' own are src/tracks/model.js trackJsonOf): a race spec's `file: id` picks it. Null to forget it. Returns whether it is a usable file. */
export function registerTubeFile(id, J, meta = {}) { if (J && !loadTubeJson(J)) return false; if (J) { files.set(id, J); if (meta.laps > 0) fileLaps.set(id, Math.round(meta.laps)); else fileLaps.delete(id); } else { files.delete(id); fileLaps.delete(id); } return true; }
/** The laps a named file runs by default (meta.laps of registerTubeFile; else the length's: 3 under 6.6 km, else 2). */
export const tubeFileLaps = (id) => fileLaps.get(id) || 0;
/** The named track files the game has. */
export const tubeFileIds = () => [...files.keys()];
/** Hand the game a track.json (a parsed object): the tube tracks use it from now on, over the generated ones. Null to forget it. Returns whether it is a usable file. */
export function registerTubeTrack(J) { if (J && !loadTubeJson(J)) return false; registered = J || null; return true; }
/** fixedPlace: the loader's markers into furnish's form (the checks in order round the loop from the start). */
function fixedPlace(fixed) { return { pickups: fixed.pickups, grid: fixed.grid }; }
