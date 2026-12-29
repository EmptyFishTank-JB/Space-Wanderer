// What you can't walk or fly through in a .glb set: its col_* stand-ins (assets/stations/SPIRE_HANDOVER.md 5), never the drawn mesh. Pure.
//   - floors: col_floor_* and col_ramp_* (and col_stair_*), as their triangles: the walker stands on the highest one under its feet that is no more
//     than a step above them;
//   - solids: every other col_*, as a box (its mesh's bounds, turned and sized by its node: bake.js collisionOf); col_door_* are solids that the
//     game lets you through while their door is open;
//   - a walker is a vertical body (a radius, from a step over its feet to its head), pushed out of the solids sideways; a ship is a sphere, pushed
//     out along the shortest way.
// Everything is in the asset's frame (meters: +X fore, +Y starboard, +Z up), offset by each zone's own place where the zones are not at the origin.

/** A collision world from assets' collision lists: { floors: [{ name, kind, tris, lo, hi }], solids: [{ name, base, kind, c, ax, h, r }] }. */
export function collisionWorld(lists) {
  const floors = [], solids = [];
  for (const list of lists) for (const s of list || []) {
    if (s.kind === 'floor' || s.kind === 'ramp') {
      const T = s.tris, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < T.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], T[i + k]); hi[k] = Math.max(hi[k], T[i + k]); }
      floors.push({ name: s.name, kind: s.kind, tris: T, lo, hi });
    } else solids.push({ name: s.name, base: s.base || s.name, kind: s.kind, c: s.c, ax: s.ax, h: s.h, r: Math.hypot(s.h[0], s.h[1], s.h[2]) });
  }
  return { floors, solids };
}

/** The highest floor under (x, y) between zLo and zHi: { z, name } or null. */
export function floorAt(W, x, y, zHi, zLo = -Infinity) {
  let best = null;
  for (const f of W.floors) {
    if (x < f.lo[0] - 1e-6 || x > f.hi[0] + 1e-6 || y < f.lo[1] - 1e-6 || y > f.hi[1] + 1e-6 || f.lo[2] > zHi) continue;
    const T = f.tris;
    for (let i = 0; i < T.length; i += 9) {
      const ax = T[i], ay = T[i + 1], bx = T[i + 3], by = T[i + 4], cx = T[i + 6], cy = T[i + 7];
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue; // (a wall's face, seen edge on from above)
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, w = 1 - u - v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      const z = u * T[i + 2] + v * T[i + 5] + w * T[i + 8];
      if (z <= zHi + 1e-6 && z >= zLo && (!best || z > best.z)) best = { z, name: f.name };
    }
  }
  return best;
}

/** The point of a box nearest to p, and whether p is inside: { q, inside, local (p in the box's axes) }. */
function nearestOnBox(s, p) {
  const d = [p[0] - s.c[0], p[1] - s.c[1], p[2] - s.c[2]], q = s.c.slice(), local = [0, 0, 0];
  let inside = true;
  for (let k = 0; k < 3; k++) {
    const a = s.ax[k], t = d[0] * a[0] + d[1] * a[1] + d[2] * a[2], c = Math.max(-s.h[k], Math.min(s.h[k], t));
    if (c !== t) inside = false;
    local[k] = t;
    q[0] += a[0] * c; q[1] += a[1] * c; q[2] += a[2] * c;
  }
  return { q, inside, local };
}

/** How far a sphere (center p, radius r) must move to be clear of a box: a vector (zero when clear); `flat` keeps it horizontal (a walker). */
export function pushFromBox(s, p, r, flat = false) {
  if (Math.hypot(p[0] - s.c[0], p[1] - s.c[1], p[2] - s.c[2]) > s.r + r) return null;
  const { q, inside, local } = nearestOnBox(s, p);
  if (!inside) {
    let v = [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
    if (flat) v[2] = 0;
    const l = Math.hypot(v[0], v[1], v[2]);
    if (l >= r) return null;
    if (l < 1e-9) return null;
    return v.map((x) => (x / l) * (r - l));
  }
  // inside: out through the nearest face (sideways only for a walker)
  let best = null;
  for (let k = 0; k < 3; k++) for (const sg of [-1, 1]) {
    const a = s.ax[k], dir = [a[0] * sg, a[1] * sg, a[2] * sg];
    if (flat) { const l = Math.hypot(dir[0], dir[1]); if (l < 0.5) continue; }
    const depth = s.h[k] - sg * local[k] + r;
    if (!best || depth < best.depth) best = { depth, dir };
  }
  if (!best) return null;
  let v = best.dir.map((x) => x * best.depth);
  if (flat) { v[2] = 0; }
  return v;
}

/** The solids that stand in the way: all but open doors (doorOpen(name) true lets a col_door_* through). */
const blocking = (W, doorOpen) => W.solids.filter((s) => !(s.kind === 'door' && doorOpen && doorOpen(s.base)));

/**
 * A walker's body at (x, y) standing on zFeet pushed sideways out of the solids: [dx, dy], and whether it is still inside one after a few rounds
 * ({ dx, dy, stuck }). body: { r (m), step (what is stepped over, m), height (m) }.
 */
export function pushWalker(W, x, y, zFeet, body, doorOpen = null) {
  const S = blocking(W, doorOpen), r = body.r, z0 = zFeet + body.step + r, z1 = zFeet + body.height - r;
  let px = x, py = y, stuck = false;
  for (let round = 0; round < 4; round++) {
    let moved = false;
    for (const s of S) for (const z of [z0, (z0 + z1) / 2, z1]) {
      const v = pushFromBox(s, [px, py, z], r, true);
      if (v && Math.hypot(v[0], v[1]) > 1e-5) { px += v[0]; py += v[1]; moved = true; }
    }
    if (!moved) { stuck = false; break; }
    stuck = true;
  }
  return { dx: px - x, dy: py - y, stuck };
}

/** A sphere (a ship: center p, radius r, in the asset's frame) pushed out of the solids and floors' boxes: the push [x, y, z] (zero when clear) and the shapes hit. */
export function pushSphere(W, p, r, doorOpen = null) {
  const q = p.slice(), hit = [];
  for (let round = 0; round < 4; round++) {
    let moved = false;
    for (const s of blocking(W, doorOpen)) { const v = pushFromBox(s, q, r); if (v) { q[0] += v[0]; q[1] += v[1]; q[2] += v[2]; moved = true; if (!hit.includes(s.name)) hit.push(s.name); } }
    if (!moved) break;
  }
  return { push: [q[0] - p[0], q[1] - p[1], q[2] - p[2]], hit };
}
