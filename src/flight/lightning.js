// Lightning grown the way physics grows it: the dielectric breakdown model (Niemeyer, Pietronero and Wiesmann, 1984).
//
// The air round a forming channel is a grid of cells, each with an electric potential φ. The channel is a conductor
// (φ = 0); the charge it's reaching for (the cloud's other end, below it, or the cloud either side for a crawler) is
// held at φ = 1. Between them φ obeys Laplace's equation (each cell the average of its neighbors), found by relaxing
// the grid. Then the channel takes a step: one of the cells touching it joins it, picked at random with a chance in
// proportion to φ^η there (the field's pull). Then φ is relaxed again, and again a step, until the channel reaches
// what it reached for.
//
// η is the shape: near 1, the channel forks and wanders like real lightning; lower, a bushy tree of branches; higher,
// one long straight stroke. The path from where it struck back to where it began is the channel the return stroke
// lights; the rest are the branches the leader left, dimmer.
//
// Pure, seeded: the same bolt from the same seed.

/** A small seeded generator (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Start a bolt growing. o: { w, h (cells), eta (the shape), mode ('down': from the top toward the bottom; 'crawl': from the
 * middle out toward the sides), seed, maxSteps }. Grow it with boltGrow (a few steps at a time, so its leader can be seen
 * stepping out); it's done when it strikes (or runs out of steps). The state: { w, h, cells: [{ x, y (cell, with a little
 * seeded offset so the grid doesn't show), parent (index, -1 at the start), step }], hit, done, main (the struck path, a
 * Set of cell indices, once done) }.
 */
export function boltStart({ w = 40, h = 56, eta = 1.6, mode = 'down', seed = 1, maxSteps = 600 } = {}) {
  const R = rng(seed), N = w * h, phi = new Float32Array(N), fixed = new Uint8Array(N), inCh = new Int32Array(N).fill(-1);
  const at = (x, y) => y * w + x;
  // the marks: φ = 1, held
  const target = (x, y) => (mode === 'down' ? y === h - 1 : x === 0 || x === w - 1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (target(x, y)) { phi[at(x, y)] = 1; fixed[at(x, y)] = 1; }
  // a start: high in the cloud (a bolt), or in the cloud's middle (a crawler)
  const sx = mode === 'down' ? Math.floor(w * (0.3 + 0.4 * R())) : Math.floor(w / 2), sy = mode === 'down' ? 0 : Math.floor(h * (0.35 + 0.3 * R()));
  const jx = () => (R() - 0.5) * 0.7;
  const cells = [{ x: sx, y: sy, ox: sx + jx(), oy: sy + jx(), parent: -1, step: 0 }];
  inCh[at(sx, sy)] = 0; fixed[at(sx, sy)] = 1; phi[at(sx, sy)] = 0;
  // a first guess at φ: straight from the start to the marks, then relaxed
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = at(x, y);
    if (!fixed[k]) phi[k] = mode === 'down' ? y / (h - 1) : Math.abs(x - sx) / (w / 2);
  }
  const st = { w, h, eta, mode, R, phi, fixed, inCh, at, target, jx, cells, hit: -1, done: false, step: 0, maxSteps, main: null };
  relax(st, 30);
  return st;
}
function relax(st, iters) {
  // over-relaxed Gauss-Seidel; the sides with no mark reflect (no charge leaves through them)
  // (row by row in the same order as ever, so φ is the same to the bit: a row's two end cells and the top and bottom rows take the reflecting sides; the cells between, whose four
  // neighbors are all in the grid, skip those tests: docs/engine/giant-perf.md)
  const { w, h, phi, fixed } = st;
  const one = (k, x, y) => {
    const l = x > 0 ? phi[k - 1] : phi[k + 1], r = x < w - 1 ? phi[k + 1] : phi[k - 1];
    const u = y > 0 ? phi[k - w] : phi[k + w], d = y < h - 1 ? phi[k + w] : phi[k - w];
    phi[k] += 1.85 * ((l + r + u + d) / 4 - phi[k]);
  };
  for (let it = 0; it < iters; it++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      if (y === 0 || y === h - 1 || w < 3) { for (let x = 0; x < w; x++) if (!fixed[row + x]) one(row + x, x, y); continue; }
      if (!fixed[row]) one(row, 0, y);
      for (let k = row + 1, e = row + w - 1; k < e; k++) {
        if (fixed[k]) continue;
        phi[k] += 1.85 * ((phi[k - 1] + phi[k + 1] + phi[k - w] + phi[k + w]) / 4 - phi[k]);
      }
      if (!fixed[row + w - 1]) one(row + w - 1, w - 1, y);
    }
  }
}
/** Grow a bolt by up to n steps; returns it. Once it strikes (or can't go on) it's done, its struck path found. */
export function boltGrow(st, n = 20) {
  const { w, h, eta, R, phi, fixed, inCh, target, cells } = st, N = w * h;
  // (kept on the state between calls: φ^η by cell and the step it was worked out at, the candidates' arrays, and which channel cells are shut in (every neighbor in the grid already
  // channel: inCh only grows, so they never offer a step again). The same candidates in the same order and the same sums as one fresh array a step, so the same pick to the bit,
  // at a fraction of the cost: docs/engine/giant-perf.md)
  const stamp = st.pwAt || (st.pwAt = new Int32Array(N)), pw = st.pw || (st.pw = new Float64Array(N));
  for (let s = 0; s < n && !st.done; s++) {
    st.step++;
    // the cells touching the channel (all eight ways), each pulled by φ^η
    const cap = cells.length * 8;
    if (!st.cK || st.cK.length < cap) { const m = Math.max(cap, 256) * 2; st.cK = new Int32Array(m); st.cI = new Int32Array(m); st.cW = new Float64Array(m); }
    if (!st.shut || st.shut.length < cells.length) { const o = st.shut, m = new Uint8Array(Math.max(cells.length, 64) * 2); if (o) m.set(o); st.shut = m; }
    const cK = st.cK, cI = st.cI, cW = st.cW, shut = st.shut, tag = st.step;
    let sum = 0, m = 0;
    for (let i = 0; i < cells.length; i++) {
      if (shut[i]) continue;
      const c = cells[i], cx = c.x, cy = c.y;
      let open = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const y = cy + dy;
        if (y < 0 || y >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const x = cx + dx;
          if (x < 0 || x >= w) continue;
          const k = y * w + x;
          if (inCh[k] >= 0) continue;
          open++;
          let v;
          if (stamp[k] === tag) v = pw[k]; else { v = Math.max(0, phi[k]) ** eta; pw[k] = v; stamp[k] = tag; }
          const p = v * (dx && dy ? 0.7 : 1); // (a diagonal step reaches a little less)
          if (p <= 0) continue;
          cK[m] = k; cI[m] = i; cW[m] = p; sum += p; m++; // (the cell, and the channel cell it grows from)
        }
      }
      if (!open) shut[i] = 1;
    }
    if (!m || st.step > st.maxSteps) { st.done = true; break; }
    let pick = R() * sum, j = 0;
    while (j < m - 1 && (pick -= cW[j]) > 0) j++;
    const k = cK[j], parent = cI[j], x = k % w, y = (k - x) / w;
    inCh[k] = cells.length; cells.push({ x, y, ox: x + st.jx(), oy: y + st.jx(), parent, step: st.step });
    if (target(x, y)) { st.hit = cells.length - 1; st.done = true; }
    fixed[k] = 1; phi[k] = 0;
    relax(st, st.step < 30 ? 4 : 2); // (φ settles round the new step; a few sweeps suffice, the field changes little a step)
  }
  if (st.done && !st.main) {
    // the struck path: back from where it hit to where it began
    st.main = new Set();
    for (let i = st.hit >= 0 ? st.hit : farthest(cells, st.mode, w, h); i >= 0; i = cells[i].parent) st.main.add(i);
  }
  return st;
}
/**
 * A bolt grown whole, flattened for a worker's message (lightning-worker.js): { cells (Float64Array, 6 a cell: x, y, ox, oy, parent, step), final (st.step when it was done), hit,
 * main (Int32Array: the struck path's cells) }. The same tree as boltStart(o) grown by boltGrow in steps of any size (each step is the same whatever the call it falls in).
 */
export function growAll(o) {
  const st = boltStart(o);
  while (!st.done) boltGrow(st, 50);
  const n = st.cells.length, cells = new Float64Array(n * 6);
  st.cells.forEach((c, i) => { cells.set([c.x, c.y, c.ox, c.oy, c.parent, c.step], i * 6); });
  return { cells, final: st.step, hit: st.hit, main: Int32Array.from(st.main) };
}
/**
 * n steps of a bolt taken from its tree grown whole (growAll's G), as boltGrow(st, n) would take them: a cell a step, done at G.final, the struck path set then. st must be the same
 * bolt (boltStart with the same settings), grown so far by boltGrow or by this. Returns st. (Its φ is not kept up: nothing reads it once a bolt is replayed.)
 */
export function boltReplay(st, G, n = 20) {
  const C = G.cells, nc = C.length / 6;
  for (let s = 0; s < n && !st.done; s++) {
    st.step++;
    const i = st.step;
    if (i < nc && st.cells.length === i) {
      const o = i * 6, x = C[o], y = C[o + 1];
      st.inCh[y * st.w + x] = i; st.fixed[y * st.w + x] = 1;
      st.cells.push({ x, y, ox: C[o + 2], oy: C[o + 3], parent: C[o + 4], step: C[o + 5] });
    }
    if (st.step >= G.final) { st.done = true; st.hit = G.hit; }
  }
  if (st.done && !st.main) st.main = new Set(G.main);
  return st;
}
/** Grow a whole bolt at once (as boltStart, then boltGrow until it's done). */
export function growBolt(o = {}) {
  const st = boltStart(o);
  while (!st.done) boltGrow(st, 50);
  return st;
}
/** With no strike (it ran out of steps), the cell that got farthest toward its mark. */
function farthest(cells, mode, w) {
  let best = 0, bd = -1;
  cells.forEach((c, i) => { const d = mode === 'down' ? c.y : Math.abs(c.x - w / 2); if (d > bd) { bd = d; best = i; } });
  return best;
}

/**
 * How a bolt shows at an age (s) after it began: the leader stepping out faintly (its cells up to `reach` of its steps),
 * then the return stroke down the struck path, blinding, then re-strikes flickering down the same channel, then gone.
 * { reach (0..1 of its steps shown), leader (brightness of the branches), stroke (brightness of the main channel),
 * flash (how much it lights the cloud round it) }, or null when it's over.
 */
export function boltPhase(age, life = { leader: 0.22, stroke: 0.08, after: 0.5 }) {
  const { leader, stroke, after } = life;
  if (age < 0) return null;
  if (age < leader) return { reach: age / leader, leader: 0.35, stroke: 0, flash: 0.08 * (age / leader) };
  if (age < leader + stroke) return { reach: 1, leader: 0.7, stroke: 1, flash: 0.9 };
  const a = age - leader - stroke;
  if (a > after) return null;
  // re-strikes: two or three more flickers down the same path, each weaker
  const k = 1 - a / after, fl = Math.max(0, Math.sin(a * 46)) ** 3 * k;
  return { reach: 1, leader: 0.25 * k, stroke: 0.35 * k + 0.65 * fl, flash: 0.5 * fl };
}

// ───────── thunder: the bolt's own channel, heard ─────────
//
// A bolt heats its channel in an instant, all along it, and each stretch of the channel sends out its own crack. They
// all start together, but they reach you at different times: each from its own distance, at the speed of sound. So
// thunder is the channel's shape, heard: a stretch side-on to you arrives all at once, a loud clap; a stretch running
// away from you arrives a bit at a time, the long roll; the far end last, the rumble dying away. And the air takes
// the high notes first: a near bolt cracks like a whip, a far one only rumbles.

/** The speed of sound in Mavis's air (km/s): hydrogen and helium at about 165 K carry it near three times as fast as Earth's. */
export const SOUND_KMS = 0.9;
const BIN_S = 0.02;

/**
 * Thunder from a bolt's channel segments, each { d (km from you), L (km long), w (1 the struck channel, less a branch) }:
 * { delay (s, till the first of it arrives), bins (loudness, every 20 ms, from then on; its loudest 1), dur (s),
 * crack (0..1: how much of the near crack is left), loud (0..1), lp (Hz: how high the notes that reach you go) }.
 */
export function thunderFrom(segs, c = SOUND_KMS) {
  let dmin = Infinity, dmax = 0;
  for (const s of segs) { dmin = Math.min(dmin, s.d); dmax = Math.max(dmax, s.d); }
  const t0 = dmin / c, n = Math.max(1, Math.ceil((dmax - dmin) / c / BIN_S) + 1), bins = new Float32Array(n);
  for (const s of segs) bins[Math.min(n - 1, Math.floor((s.d - dmin) / c / BIN_S))] += (s.w * s.L) / Math.max(0.2, s.d);
  let mx = 0;
  for (const b of bins) mx = Math.max(mx, b);
  if (mx > 0) for (let i = 0; i < n; i++) bins[i] /= mx;
  return { delay: t0, bins, dur: n * BIN_S, crack: Math.exp(-dmin / 1.2), loud: Math.min(1, 2.5 / Math.max(0.5, dmin)), lp: 140 + 3800 * Math.exp(-dmin / 1.8) };
}

/**
 * A grown bolt's thunder, the bolt placed in the air round you: o: { distKm (to its middle), spanKm (its length, top to
 * bottom or side to side), turn (rad: how far its plane is turned from facing you), seed }. Its cells laid out in its
 * plane, each a little in front or behind (a real channel isn't flat).
 */
export function thunderOf(st, { distKm = 5, spanKm = 5, turn = 0.5, seed = 1 } = {}) {
  const cell = spanKm / (st.mode === 'down' ? st.h : st.w), ct = Math.cos(turn), sn = Math.sin(turn);
  const at = (q, i) => { const x = (q.ox - st.w / 2) * cell, y = (st.h / 2 - q.oy) * cell, dz = (hash01(seed, i) - 0.5) * cell * 3; return [x * ct, y, distKm + x * sn + dz]; };
  const P = st.cells.map(at), segs = [];
  for (let i = 1; i < st.cells.length; i++) {
    const a = P[i], b = P[st.cells[i].parent], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    segs.push({ d: Math.hypot(m[0], m[1], m[2]), L: Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), w: st.main && st.main.has(i) ? 1 : 0.22 });
  }
  return thunderFrom(segs.length ? segs : [{ d: distKm, L: 1, w: 1 }]);
}
/** Thunder from a flash whose channel stayed hidden in the cloud: a wandering channel of its own, out of sight. */
export function hiddenThunder(seed, distKm = 9, spanKm = 6) {
  const R = rng(seed), segs = [];
  let p = [(R() - 0.5) * spanKm, spanKm / 2, distKm + (R() - 0.5) * 2];
  const dir = [(R() - 0.5) * 0.8, -1, (R() - 0.5) * 1.2];
  for (let i = 0; i < 60; i++) {
    const L = spanKm / 60, q = [p[0] + (dir[0] + (R() - 0.5)) * L, p[1] + dir[1] * L, p[2] + (dir[2] + (R() - 0.5)) * L];
    segs.push({ d: Math.hypot((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2), L, w: 1 });
    p = q;
  }
  return thunderFrom(segs);
}
const hash01 = (a, b) => { let t = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35); t ^= t >>> 15; t = Math.imul(t, 0x2c1b3c6d); t ^= t >>> 12; return (t >>> 0) / 4294967296; };
