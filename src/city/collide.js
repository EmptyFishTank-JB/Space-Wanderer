// A city's solid shapes for flight: the same boxes the card draws (gen.js plan.recs: a tower is a podium and a shaft, a stack a chimney, a shed a low box) and the
// monorail's beams, pylons and platforms (life.js buildRail), dropped into a uniform grid of CELL m so a query touches only the cells its sweep crosses. Pure, in the
// port's frame (m: x north, y east, z up from the port's level ground), with no allocation per query (module scratch and the caller's out object).
// The ground itself is the flight's own (craft.js groundContact: the city stands on the leveled field); signs, lamps and trees are thin or low and left to it.
// Collision uses the near boxes (plan.recs), which is what is drawn inside NEAR_LOD (view.js, 1400 m): nobody is farther from a building they touch than that, so the
// merged far blocks never stand in for it. Not modeled: moving trains, cranes at the port, blimps and the sky traffic (their own lanes keep them off the player).
import { buildRail, railAt } from './life.js';

export const CELL = 64, SKIN = 0.05;
const KEY = (i, j) => (i + 4096) * 8192 + (j + 4096);

/** The solid boxes of a plan as [x0, y0, z0, x1, y1, z1] flat in a Float64Array, and a grid of box indices a cell. Cached by the caller (colliderOf). */
export function buildCollider(plan) {
  const list = [];
  const box = (x0, y0, z0, x1, y1, z1) => list.push(x0, y0, z0, x1, y1, z1);
  for (const b of plan.recs) {
    // (a yawed building is its bounding box: the generator has none yet)
    const c = Math.abs(Math.cos(b.yaw || 0)), s = Math.abs(Math.sin(b.yaw || 0)), hw = (b.w * c + b.d * s) / 2, hd = (b.w * s + b.d * c) / 2;
    box(b.x - hw, b.y - hd, b.z0 ? b.base + b.z0 : b.base - 2, b.x + hw, b.y + hd, b.base + (b.z0 || 0) + b.h);
  }
  // the monorail (life.js drawRail): the beam along each side, a pylon every 48 m, each station's platform and canopy
  const rail = plan.rail || buildRail(plan), H = rail.height;
  for (const S of rail.sides) box(Math.min(S.p0[0], S.p1[0]) - 1.6, Math.min(S.p0[1], S.p1[1]) - 1.6, H - 1.35, Math.max(S.p0[0], S.p1[0]) + 1.6, Math.max(S.p0[1], S.p1[1]) + 1.6, H);
  for (let s = 0; s < rail.len; s += 48) { const p = railAt(rail, s + 12); box(p.x - 0.8, p.y - 0.8, 0.3, p.x + 0.8, p.y + 0.8, H - 1.4); }
  for (const st of rail.stations) {
    const p = railAt(rail, st.s - 32), ew = Math.abs(Math.sin(p.yaw)) < 0.5; // (along x, else along y)
    const slab = (len, wid, z0, z1) => { const hx = (ew ? len : wid) / 2, hy = (ew ? wid : len) / 2; box(p.x - hx, p.y - hy, z0, p.x + hx, p.y + hy, z1); };
    slab(44, 7.5, H, H + 0.5); slab(46, 8.4, H + 3.9, H + 4.35);
  }
  const n = list.length / 6, boxes = Float64Array.from(list), cells = new Map(), tmp = new Map();
  let top = 0;
  for (let k = 0; k < n; k++) {
    const o = k * 6; top = Math.max(top, boxes[o + 5]);
    for (let i = Math.floor(boxes[o] / CELL); i <= Math.floor(boxes[o + 3] / CELL); i++) for (let j = Math.floor(boxes[o + 1] / CELL); j <= Math.floor(boxes[o + 4] / CELL); j++) {
      const key = KEY(i, j); let a = tmp.get(key); if (!a) { a = []; tmp.set(key, a); } a.push(k);
    }
  }
  for (const [k, a] of tmp) cells.set(k, Int32Array.from(a));
  return { boxes, n, cells, top, stamp: new Int32Array(n), q: 0, stats: { cells: 0, tests: 0 } };
}
const colliders = new WeakMap();
/** A plan's collider (made once). */
export function colliderOf(plan) { let c = colliders.get(plan); if (!c) { c = buildCollider(plan); colliders.set(plan, c); } return c; }

/** A fresh result for moveSphere: reused call to call. */
export const makeHit = () => ({ hit: false, hits: 0, nx: 0, ny: 0, nz: 0, impact: 0, scrape: 0, roof: false, cells: 0, tests: 0 });

// the earliest hit of the segment from (ox, oy, oz) along (dx, dy, dz) (t 0..1) on any box grown by r: into the scratch H = [t, nx, ny, nz, depth]
const H = new Float64Array(5), DS = new Float64Array(6);
function firstHit(col, ox, oy, oz, dx, dy, dz, r) {
  const { boxes, cells, stamp } = col; col.q = (col.q + 1) | 0; if (col.q === 0x7fffffff) { stamp.fill(0); col.q = 1; }
  H[0] = 2; let cs = 0, ts = 0;
  const m = r + 0.1, i0 = Math.floor((Math.min(ox, ox + dx) - m) / CELL), i1 = Math.floor((Math.max(ox, ox + dx) + m) / CELL), j0 = Math.floor((Math.min(oy, oy + dy) - m) / CELL), j1 = Math.floor((Math.max(oy, oy + dy) + m) / CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const list = cells.get(KEY(i, j)); cs++; if (!list) continue;
    for (let q = 0; q < list.length; q++) {
      const k = list[q]; if (stamp[k] === col.q) continue; stamp[k] = col.q; ts++;
      const b = k * 6, x0 = boxes[b] - r, y0 = boxes[b + 1] - r, z0 = boxes[b + 2] - r, x1 = boxes[b + 3] + r, y1 = boxes[b + 4] + r, z1 = boxes[b + 5] + r;
      // (already inside: pushed out along the shortest way)
      if (ox > x0 && ox < x1 && oy > y0 && oy < y1 && oz > z0 && oz < z1) {
        const ds = DS; ds[0] = ox - x0; ds[1] = x1 - ox; ds[2] = oy - y0; ds[3] = y1 - oy; ds[4] = oz - z0; ds[5] = z1 - oz; let a = 0; for (let e = 1; e < 6; e++) if (ds[e] < ds[a]) a = e;
        if (H[0] > 0 || ds[a] > H[4]) { H[0] = 0; H[4] = ds[a]; H[1] = H[2] = H[3] = 0; H[1 + (a >> 1)] = a & 1 ? 1 : -1; }
        continue;
      }
      let tn = 0, tf = 1, ax = -1, sg = 0;
      for (let e = 0; e < 3; e++) {
        const o = e === 0 ? ox : e === 1 ? oy : oz, d = e === 0 ? dx : e === 1 ? dy : dz, lo = e === 0 ? x0 : e === 1 ? y0 : z0, hi = e === 0 ? x1 : e === 1 ? y1 : z1;
        if (Math.abs(d) < 1e-12) { if (o <= lo || o >= hi) { tn = 2; break; } continue; }
        let a = (lo - o) / d, c = (hi - o) / d, s = -1; if (a > c) { const t = a; a = c; c = t; s = 1; }
        if (a > tn) { tn = a; ax = e; sg = s; }
        if (c < tf) tf = c;
        if (tn > tf) { tn = 2; break; }
      }
      if (tn <= 1 && ax >= 0 && tn < H[0]) { H[0] = tn; H[4] = 0; H[1] = H[2] = H[3] = 0; H[1 + ax] = sg; }
    }
  }
  col.stats.cells = cs; col.stats.tests = ts;
  return H[0] <= 1;
}

/**
 * Move a sphere (radius r, m) from `from` toward `to` through the city's boxes: swept, so a fast one cannot tunnel, then slid along what it meets.
 * `to` and `vel` (m/s, Float64Array(3) each) are changed in place to where it ends and the velocity it keeps: the part into a face is removed (bounced a little: bounce),
 * the rest kept, losing `fric` a second to the rubbing (dt: the step). out: makeHit(): hit, hits, the last normal (nx, ny, nz), impact (m/s into the hardest face), scrape (m/s along a face
 * touched), roof (the last face was a roof: its normal up), and what was touched (cells, tests: the cost). Cheap when nothing is near: one lookup in the cell the segment is in.
 */
export function moveSphere(col, from, to, vel, r, out, dt = 1 / 60, bounce = 0.2, fric = 1.5) {
  out.hit = false; out.hits = 0; out.impact = 0; out.scrape = 0; out.roof = false; out.cells = 0; out.tests = 0;
  let x = from[0], y = from[1], z = from[2], dx = to[0] - x, dy = to[1] - y, dz = to[2] - z;
  // (nothing tall enough near: the common case, one comparison)
  if (Math.min(z, to[2]) - r > col.top + 1) return out;
  for (let it = 0; it < 4; it++) {
    if (!firstHit(col, x, y, z, dx, dy, dz, r)) { x += dx; y += dy; z += dz; break; }
    out.cells += col.stats.cells; out.tests += col.stats.tests;
    const t = H[0], nx = H[1], ny = H[2], nz = H[3];
    if (t === 0) { const push = H[4] + SKIN; x += nx * push; y += ny * push; z += nz * push; } // (inside: out by the nearest face)
    else { x += dx * t + nx * SKIN; y += dy * t + ny * SKIN; z += dz * t + nz * SKIN; }
    const rest = 1 - t; dx *= rest; dy *= rest; dz *= rest;
    const dn = dx * nx + dy * ny + dz * nz; if (dn < 0) { dx -= nx * dn; dy -= ny * dn; dz -= nz * dn; } // (what is left of the step slides)
    const vn = vel[0] * nx + vel[1] * ny + vel[2] * nz, v2 = vel[0] * vel[0] + vel[1] * vel[1] + vel[2] * vel[2];
    out.scrape = Math.max(out.scrape, Math.sqrt(Math.max(0, v2 - vn * vn)));
    if (vn < 0) {
      out.impact = Math.max(out.impact, -vn);
      vel[0] -= nx * vn * (1 + bounce); vel[1] -= ny * vn * (1 + bounce); vel[2] -= nz * vn * (1 + bounce);
    }
    const k = Math.exp(-fric * dt); // (the rubbing: the along-face speed eases by it, the normal's is the bounce's)
    const vn2 = vel[0] * nx + vel[1] * ny + vel[2] * nz;
    vel[0] = nx * vn2 + (vel[0] - nx * vn2) * k; vel[1] = ny * vn2 + (vel[1] - ny * vn2) * k; vel[2] = nz * vn2 + (vel[2] - nz * vn2) * k;
    out.hit = true; out.hits++; out.nx = nx; out.ny = ny; out.nz = nz; out.roof = nz > 0.7;
  }
  to[0] = x; to[1] = y; to[2] = z;
  if (!out.hit) { out.cells = col.stats.cells; out.tests = col.stats.tests; }
  return out;
}

/** The boxes of a collider whose footprint cell holds (x, y): for the tests and for a quick "is anything here". */
export const boxesAt = (col, x, y) => col.cells.get(KEY(Math.floor(x / CELL), Math.floor(y / CELL))) || null;
