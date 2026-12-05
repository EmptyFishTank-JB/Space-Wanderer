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
  const { w, h, phi, fixed } = st;
  for (let it = 0; it < iters; it++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (fixed[k]) continue;
      const l = x > 0 ? phi[k - 1] : phi[k + 1], r = x < w - 1 ? phi[k + 1] : phi[k - 1];
      const u = y > 0 ? phi[k - w] : phi[k + w], d = y < h - 1 ? phi[k + w] : phi[k - w];
      phi[k] += 1.85 * ((l + r + u + d) / 4 - phi[k]);
    }
  }
}
/** Grow a bolt by up to n steps; returns it. Once it strikes (or can't go on) it's done, its struck path found. */
export function boltGrow(st, n = 20) {
  const { w, h, eta, R, phi, fixed, inCh, at, target, cells } = st, cand = [], wts = [];
  for (let s = 0; s < n && !st.done; s++) {
    st.step++;
    // the cells touching the channel (all eight ways), each pulled by φ^η
    cand.length = 0; wts.length = 0;
    let sum = 0;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = c.x + dx, y = c.y + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const k = at(x, y);
        if (inCh[k] >= 0) continue;
        const p = Math.max(0, phi[k]) ** eta * (dx && dy ? 0.7 : 1); // (a diagonal step reaches a little less)
        if (p <= 0) continue;
        cand.push(k, i); wts.push(p); sum += p; // (the cell, and the channel cell it grows from)
      }
    }
    if (!wts.length || st.step > st.maxSteps) { st.done = true; break; }
    let pick = R() * sum, j = 0;
    while (j < wts.length - 1 && (pick -= wts[j]) > 0) j++;
    const k = cand[j * 2], parent = cand[j * 2 + 1], x = k % w, y = (k - x) / w;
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
