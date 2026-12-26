// The galaxy map's faction bubbles as real 3D volumes, ray cast per pixel on the CPU (no GPU, no canvas: pure functions
// over typed arrays, so the tests and the map's drawing share them).
//
// Each settled system is a sphere (its star's place in ly, its radius from its population). The factions' space is a
// 3D power (Laguerre) diagram restricted to the union of the spheres: a point of space belongs to the sphere with the
// smallest power distance |p - c|^2 - r^2, and is in a bubble where that is negative. So
//   - spheres of one faction merge into one union (the visible shell is the union's outer boundary, no seam inside);
//   - two factions whose spheres really intersect in 3D split their lens by the radical plane, a wall drawn there
//     (a translucent disc on the plane, clipped to the lens and to the two cells); three or more meeting at one place
//     split by every radical plane between them;
//   - spheres that do not intersect in 3D never touch each other's geometry, whatever the camera sees.
// For each pixel the camera's ray is cast against the spheres whose screen bounds cover it (a coarse screen grid keeps
// the lists short); the hits that lie on the boundary are kept: a sphere's surface where it is inside no other sphere
// (inside another same-faction sphere it is the union's interior; inside another faction's it is that side of the
// wall), and a radical plane where it lies inside both spheres and both cells. The kept hits, sorted by depth, are
// composited front to back as translucent glass layers: both faces of a shell count, brighter at grazing angles (the
// fresnel rim), and a bubble farther away shows through a nearer one. The cloud on each layer is sampled by the hit's
// place in space (render/bubbletex.js cloudVolume, two scales drifting slowly), so it sticks to the bubble as the camera
// turns. The alpha is quantized in twentieths, no dither: the game's pixel look.
//
// Filled territory (render/bubblefill.js, opts.fill): where a faction's union closes round a pocket of empty space (or
// round a gap narrower than the closing size) the filled region K is a signed distance field in a small box, read at
// ray time. A sphere's surface is hidden where K lies just outside it (the inner surface of a pocket, the facing sides of
// a bridged gap); the ray is also marched through each box to find K's own surface, a hit that counts where it lies in
// no sphere's skin; each point of K belongs to the sphere of smallest power distance among the region's candidates (the
// faction's own spheres and the foreign spheres inside or touching K), and the radical planes between candidates of
// different factions are walls inside K. Without opts.fill (or where it has no region in view) nothing here runs.
import { cloudVolume, VOL, BUBBLE_STEPS } from './bubbletex.js';
import { SDF_RANGE, HIDE_CELLS, REJECT_CELLS, WALL_DEPTH } from './bubblefill.js';

export const CELL = 12; // the screen grid's cell (px; a multiple of 2 and 3, so the half- and third-resolution blocks fill it)
const NEAR = 0.3; // nearer than this (ly) a hit is behind the camera's plane, as the map's projection has it
const MAXH = 64; // hits kept per pixel
export const SCALE0 = 4, SCALE1 = 2.2; // the cloud layers' voxels per ly (the volume repeats every 8 ly, and every 14.5)
export const CLOUD_OFF1 = [17, 5, 9]; // the second layer's offset (voxels)
export const WHITE_MIX = [0, 0.12, 0.24, 0.36]; // how far toward white the brightest levels go
export const WALL_WHITE = 0.18; // a wall is lit this much paler than a shell
export const DRIFT = [[1.0, 0.45, 0.25], [-0.55, 0.3, -0.7]]; // the layers' drift, voxels per second
export const ENCLOSED_MIX = 0.8; // a wall that cuts an enclosed faction out of a pocket is this much its color, the rest the enclosing faction's
export const ENCLOSED_WALL_WHITE = 0.1; // and lit this much paler than a shell (a wall between equals: WALL_WHITE)

// ───────── smooth unions ─────────
export const BUBBLE_SMOOTH = 2; // the blend (ly) of one faction's overlapping bubbles: two touching bubbles bulge BUBBLE_SMOOTH / 4 (0.5 ly) into the crease, two a gap of up to half of it (1 ly, inside the closing size of 1.2) apart join, and a cluster goes lumpy like clay (the bubbles' radii run 1.2 to 4 ly); 0 keeps the hard seams. The default of the dev setting ?bubblesmooth=
export const SMOOTH_REACH = 1.3; // a sphere shapes the blended surface only within this many blends of its own: the radius a ray must enter to count
export const SMOOTH_MAXG = 32; // the spheres of one group marched at once for a ray (the first this many of the tile's list whose reach it enters; the card's shader has the same)
export const SMOOTH_GROUPS = 4; // and the groups marched for one ray
export const SMOOTH_ITER = 64; // the most steps of the sphere tracing through one group
export const SMOOTH_MIN_STEP = 0.08; // the least step (ly) of that tracing
export const SMOOTH_STEP = 0.9; // and the fraction of the field's value it strides (the field's slope may pass 1 where three bubbles blend)
export const SMOOTH_BISECT = 6; // halvings that place a crossing

let smoothLy = BUBBLE_SMOOTH;
/** The blend now in force (ly): same-faction bubbles within it of each other merge smoothly. */
export const bubbleSmooth = () => smoothLy;
/** Sets the blend (ly; 0 or less keeps the hard union). */
export function setBubbleSmooth(v) { smoothLy = Number.isFinite(+v) ? Math.max(0, +v) : BUBBLE_SMOOTH; }
/** The blend an address's query asks for (?bubblesmooth=0.8), or null. */
export function bubbleSmoothFrom(search) {
  let v = null;
  try { v = new URLSearchParams(search || '').get('bubblesmooth'); } catch { /* not a query */ }
  return v != null && v !== '' && Number.isFinite(+v) ? Math.max(0, Math.min(4, +v)) : null;
}


// ───────── which spheres show any surface at all ─────────
// A sphere whose whole surface lies inside other spheres (the heart of a big union) can never give a visible hit, so its
// rays are not cast. The surface is covered by its neighbors' caps iff every vertex of the caps' arrangement (a point
// on this sphere and two neighbors' spheres) lies inside a third cap, and every circle with no vertex is inside one:
// an exact test over the neighbors. Cached by the sphere and its neighbors (the view moves, the spheres mostly don't).
const exposure = new Map();
const mix32 = (x, y, z, r) => { let h = 0x9e3779b9; for (const v of [x, y, z, r]) { h = Math.imul(h ^ Math.round(v * 1000), 0x85ebca6b); h ^= h >>> 15; } return h >>> 0; };
export function exposed(sc, i, nbs) {
  const { mx, my, mz, rr, rr2 } = sc, caps = [];
  for (const j of nbs) {
    const dx = mx[j] - mx[i], dy = my[j] - my[i], dz = mz[j] - mz[i], d = Math.hypot(dx, dy, dz);
    if (d + rr[i] <= rr[j]) return false; // swallowed whole
    if (d + rr[j] > rr[i]) caps.push({ j, d, dx: dx / d, dy: dy / d, dz: dz / d }); // (one wholly inside this sphere leaves its surface alone)
  }
  if (!caps.length) return true;
  const inside = (px, py, pz, skipA, skipB) => {
    for (const c of caps) { if (c.j === skipA || c.j === skipB) continue; const ex = px - mx[c.j], ey = py - my[c.j], ez = pz - mz[c.j]; if (ex * ex + ey * ey + ez * ez < rr2[c.j] * (1 - 1e-9)) return true; }
    return false;
  };
  const vert = new Uint8Array(caps.length), ri2 = rr2[i];
  for (let a = 0; a < caps.length; a++) for (let b = a + 1; b < caps.length; b++) {
    const A = caps[a], B = caps[b], bx = mx[B.j] - mx[i], by = my[B.j] - my[i], bz = mz[B.j] - mz[i], i1 = A.dx * bx + A.dy * by + A.dz * bz;
    let tx = bx - i1 * A.dx, ty = by - i1 * A.dy, tz = bz - i1 * A.dz;
    const tl = Math.hypot(tx, ty, tz);
    if (tl < 1e-9) continue;
    tx /= tl; ty /= tl; tz /= tl;
    const j1 = tx * bx + ty * by + tz * bz, X = (ri2 - rr2[A.j] + A.d * A.d) / (2 * A.d), Y = (ri2 - rr2[B.j] + i1 * i1 + j1 * j1) / (2 * j1) - (i1 / j1) * X, Z2 = ri2 - X * X - Y * Y;
    if (Z2 < 0) continue;
    vert[a] = vert[b] = 1;
    const Z = Math.sqrt(Z2), zx = A.dy * tz - A.dz * ty, zy = A.dz * tx - A.dx * tz, zz = A.dx * ty - A.dy * tx;
    for (const sg of [1, -1]) {
      const px = mx[i] + X * A.dx + Y * tx + sg * Z * zx, py = my[i] + X * A.dy + Y * ty + sg * Z * zy, pz = mz[i] + X * A.dz + Y * tz + sg * Z * zz;
      if (!inside(px, py, pz, A.j, B.j)) return true;
    }
  }
  for (let a = 0; a < caps.length; a++) {
    if (vert[a]) continue;
    const A = caps[a], X = (ri2 - rr2[A.j] + A.d * A.d) / (2 * A.d), rho = Math.sqrt(Math.max(0, ri2 - X * X));
    let wx = -A.dy, wy = A.dx, wz = 0; // (a direction square to the axis)
    if (Math.abs(A.dx) + Math.abs(A.dy) < 1e-6) { wx = 1; wy = 0; }
    const wl = Math.hypot(wx, wy, wz);
    if (!inside(mx[i] + X * A.dx + (rho * wx) / wl, my[i] + X * A.dy + (rho * wy) / wl, mz[i] + X * A.dz + (rho * wz) / wl, A.j, -1)) return true;
  }
  return false;
}

/**
 * Builds what the rays need from the spheres: [{ pos: [x, y, z] (ly), r (ly), fi (index into cols) }], the camera
 * { C (eye), f, r, u (forward, right and up), cx, cy (the screen's middle), foc (focal length, px) }, the picture's
 * size { w, h } and the window to draw in { x0, y0, x1, y1 }. opts.max: at most this many spheres, the nearest. opts.fill: the filled
 * territory of these spheres (bubblefill.js).
 * cols: each faction's [r, g, b].
 */
export function buildScene(spheres, cols, cam, size, view, opts = {}) {
  const { C, f, r: R, u, cx, cy, foc } = cam, list = [], fill = opts.fill && opts.fill.regions && opts.fill.regions.length ? opts.fill : null;
  const kS = opts.smooth != null ? Math.max(0, +opts.smooth || 0) : smoothLy, reach = SMOOTH_REACH * kS; // (the blend, ly; 0: the hard union)
  /** The screen box of a sphere (eye-relative center, radius), or null when it can't show in the view. */
  const silh = (mx, my, mz, rad) => {
    const D2 = mx * mx + my * my + mz * mz, zc = mx * f[0] + my * f[1] + mz * f[2];
    let x0 = -1e9, x1 = 1e9, y0 = -1e9, y1 = 1e9; // the silhouette's box on the screen: the tangent planes through the eye (and the up or right axis) give it exactly
    if (D2 <= rad * rad * 1.0001 || zc < rad * 1.0001) { /* the eye inside, or the sphere crossing the plane through the eye: the whole window */ } else {
      const mr = mx * R[0] + my * R[1] + mz * R[2], mu = mx * u[0] + my * u[1] + mz * u[2], kk = zc * zc - rad * rad;
      const ex = rad * Math.sqrt(Math.max(0, mr * mr + kk)), ey = rad * Math.sqrt(Math.max(0, mu * mu + kk));
      x0 = cx + (foc * (mr * zc - ex)) / kk - 1; x1 = cx + (foc * (mr * zc + ex)) / kk + 1;
      y0 = cy - (foc * (mu * zc + ey)) / kk - 1; y1 = cy - (foc * (mu * zc - ey)) / kk + 1;
    }
    const shows = !(zc < -rad) && !(x1 < view.x0 || x0 >= view.x1 || y1 < view.y0 || y0 >= view.y1);
    return { x0, x1, y0, y1, D2, shows };
  };
  const entry = (k) => {
    const s = spheres[k], mx = s.pos[0] - C[0], my = s.pos[1] - C[1], mz = s.pos[2] - C[2], rad = s.r, b = silh(mx, my, mz, rad);
    const e = { k, mx, my, mz, rad, fi: s.fi, x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, D2: b.D2, shows: b.shows };
    if (kS > 0) { const g = silh(mx, my, mz, rad + reach); e.gx0 = g.x0; e.gx1 = g.x1; e.gy0 = g.y0; e.gy1 = g.y1; e.shows = b.shows || g.shows; } // (a blended sphere's reach: the bounds its group's rays are binned by)
    return e;
  };
  // opts.world (the card's world scene, gpu/bubbles-world.js): every sphere, whatever the view (the card bins them to the screen itself each frame), every region, no
  // screen grid; the eye C is then the world scene's origin, so the numbers are relative to it and do not change as the camera moves
  const world = !!opts.world;
  for (let k = 0; k < spheres.length; k++) { const e = entry(k); if (world || e.shows) list.push(e); }
  if (opts.max && list.length > opts.max) { list.sort((p, q) => p.D2 - q.D2); list.length = opts.max; }
  // (the filled regions in view, and the spheres they need whether or not those are in view: the owners of their cells)
  const regs = [], kmap = new Map();
  if (fill) {
    list.forEach((e, i) => kmap.set(e.k, i));
    fill.regions.forEach((rg, q) => {
      if (world) { regs.push({ q, b: null }); return; } // (the world scene: every region; the card bins them)
      let b = silh(rg.c[0] - C[0], rg.c[1] - C[1], rg.c[2] - C[2], rg.rad);
      if (!b.shows) return;
      { // (the box's own eight corners, projected, bound it more tightly than its bounding sphere does, unless one is behind the eye's near plane)
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, ok = true;
        for (let k = 0; k < 8 && ok; k++) {
          const mx = rg.o[0] + (k & 1 ? (rg.n[0] - 1) * rg.h : 0) - C[0], my = rg.o[1] + (k & 2 ? (rg.n[1] - 1) * rg.h : 0) - C[1], mz = rg.o[2] + (k & 4 ? (rg.n[2] - 1) * rg.h : 0) - C[2];
          const zc = mx * f[0] + my * f[1] + mz * f[2];
          if (zc < NEAR) { ok = false; break; }
          const sx = cx + (foc * (mx * R[0] + my * R[1] + mz * R[2])) / zc, sy = cy - (foc * (mx * u[0] + my * u[1] + mz * u[2])) / zc;
          x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
        }
        if (ok) { b = { ...b, x0: x0 - 1, x1: x1 + 1, y0: y0 - 1, y1: y1 + 1 }; if (b.x1 < view.x0 || b.x0 >= view.x1 || b.y1 < view.y0 || b.y0 >= view.y1) return; }
      }
      regs.push({ q, b });
    });
    for (const { q } of regs) { const rg = fill.regions[q]; for (const k of [rg.rep, ...rg.list]) if (!kmap.has(k)) { const e = entry(k); e.support = true; kmap.set(k, list.length); list.push(e); } }
  }
  const n = list.length;
  const sc = { n, cols, cam, size, view, orig: new Int32Array(n), fi: new Int32Array(n), mx: new Float64Array(n), my: new Float64Array(n), mz: new Float64Array(n), rr: new Float64Array(n), rr2: new Float64Array(n), cc: new Float64Array(n), mf: new Float64Array(n), mr: new Float64Array(n), mu: new Float64Array(n) };
  list.forEach((s, i) => {
    sc.orig[i] = s.k; sc.fi[i] = s.fi; sc.mx[i] = s.mx; sc.my[i] = s.my; sc.mz[i] = s.mz; sc.rr[i] = s.rad; sc.rr2[i] = s.rad * s.rad; sc.cc[i] = s.D2 - s.rad * s.rad;
    sc.mf[i] = s.mx * f[0] + s.my * f[1] + s.mz * f[2]; sc.mr[i] = s.mx * R[0] + s.my * R[1] + s.mz * R[2]; sc.mu[i] = s.mx * u[0] + s.my * u[1] + s.mz * u[2];
  });
  // which spheres intersect which in 3D (only they can hide or claim each other's points): a sweep along x
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => sc.mx[a] - sc.mx[b]), nbs = Array.from({ length: n }, () => []), pairs = [];
  let rmax = 0; for (let i = 0; i < n; i++) rmax = Math.max(rmax, sc.rr[i]);
  const shade = kS > 0 && opts.smoothMode === 'shade', sn = shade ? Array.from({ length: n }, () => []) : null; // (shade: the processor's cheap way, the blended normals of the unmoved spheres; each one's same-faction spheres within the blend)
  const grp = new Int32Array(n).fill(-1), blend = new Uint8Array(n), uf = kS > 0 ? Int32Array.from({ length: n }, (_, i) => i) : null; // (the smooth groups: spheres of one faction within the blend of each other)
  const ufFind = (x) => { while (uf[x] !== x) { uf[x] = uf[uf[x]]; x = uf[x]; } return x; };
  const ufJoin = (i, j) => { blend[i] = blend[j] = 1; if (sn) { sn[i].push(j); sn[j].push(i); } const p = ufFind(i), q = ufFind(j); if (p !== q) uf[Math.max(p, q)] = Math.min(p, q); };
  // (the sweep's pairs, each i against the j after it in x order, found through a grid of cells 2 rmax + kS wide (two spheres that touch, or
  // blend, are in the same cell or neighboring ones) instead of along the whole slab of x: a dense cluster's slab holds thousands. The pairs
  // are put back in the sweep's order after, and each one's neighbors sorted with ties in it, so every list, pair and wall comes out as the
  // sweep made them; the smooth groups do not depend on the order.)
  const rank = new Int32Array(n);
  for (let a = 0; a < n; a++) rank[order[a]] = a;
  if (n) {
    const cs = 2 * rmax + kS + 1e-9;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) { x0 = Math.min(x0, sc.mx[i]); x1 = Math.max(x1, sc.mx[i]); y0 = Math.min(y0, sc.my[i]); y1 = Math.max(y1, sc.my[i]); z0 = Math.min(z0, sc.mz[i]); z1 = Math.max(z1, sc.mz[i]); }
    // (the cells' grid, bounded: a scene spread wide over a few spheres gets coarser cells, never more cells than a few per sphere)
    let c = cs, gx = 0, gy = 0, gz = 0;
    for (;;) { gx = Math.floor((x1 - x0) / c) + 1; gy = Math.floor((y1 - y0) / c) + 1; gz = Math.floor((z1 - z0) / c) + 1; if (gx * gy * gz <= Math.max(64, 8 * n)) break; c *= 2; }
    const cellOf = new Int32Array(n), cx = new Int32Array(n), cy = new Int32Array(n), cz = new Int32Array(n), start = new Int32Array(gx * gy * gz + 1);
    for (let i = 0; i < n; i++) { cx[i] = Math.min(gx - 1, Math.floor((sc.mx[i] - x0) / c)); cy[i] = Math.min(gy - 1, Math.floor((sc.my[i] - y0) / c)); cz[i] = Math.min(gz - 1, Math.floor((sc.mz[i] - z0) / c)); cellOf[i] = (cx[i] * gy + cy[i]) * gz + cz[i]; start[cellOf[i] + 1]++; }
    for (let k = 0; k < gx * gy * gz; k++) start[k + 1] += start[k];
    const items = new Int32Array(n), fillAt = start.slice(0, gx * gy * gz);
    for (let i = 0; i < n; i++) items[fillAt[cellOf[i]]++] = i;
    for (let i = 0; i < n; i++) {
      const a = rank[i];
      for (let ex = Math.max(0, cx[i] - 1); ex <= Math.min(gx - 1, cx[i] + 1); ex++) for (let ey = Math.max(0, cy[i] - 1); ey <= Math.min(gy - 1, cy[i] + 1); ey++) for (let ez = Math.max(0, cz[i] - 1); ez <= Math.min(gz - 1, cz[i] + 1); ez++) {
        const k = (ex * gy + ey) * gz + ez;
        for (let e = start[k], e1 = start[k + 1]; e < e1; e++) {
          const j = items[e];
          if (rank[j] <= a) continue;
          const dx = sc.mx[j] - sc.mx[i], dy = sc.my[j] - sc.my[i], dz = sc.mz[j] - sc.mz[i], rs = sc.rr[i] + sc.rr[j], d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= rs * rs) { if (kS > 0 && sc.fi[i] === sc.fi[j] && d2 < (rs + kS) * (rs + kS)) ufJoin(i, j); continue; }
          nbs[i].push(j); nbs[j].push(i);
          if (sc.fi[i] !== sc.fi[j]) pairs.push(i < j ? [i, j] : [j, i]); else if (kS > 0) ufJoin(i, j);
        }
      }
    }
    // (the sweep's order: by the first of the two in x order, then the second)
    const lo = (p) => Math.min(rank[p[0]], rank[p[1]]), hi = (p) => Math.max(rank[p[0]], rank[p[1]]);
    pairs.sort((p, q) => lo(p) - lo(q) || hi(p) - hi(q));
  }
  if (kS > 0) for (let i = 0; i < n; i++) if (blend[i]) grp[i] = ufFind(i);
  sc.kS = kS; sc.reach = reach; sc.grp = grp; sc.shade = shade;
  if (shade) { sc.snbS = new Int32Array(n + 1); sc.snb = new Int32Array(sn.reduce((q, l) => q + l.length, 0)); for (let i = 0, q = 0; i < n; i++) { sc.snbS[i] = q; for (const j of sn[i].sort((a, b) => a - b)) sc.snb[q++] = j; sc.snbS[i + 1] = q; } }
  sc.nbS = new Int32Array(n + 1); sc.nb = new Int32Array(nbs.reduce((s, l) => s + l.length, 0));
  for (let i = 0, q = 0; i < n; i++) { // (each one's neighbors, the deepest overlap first: the likeliest to hold a hit, so a rejected hit is rejected early)
    sc.nbS[i] = q;
    const l = nbs[i], dep = l.map((j) => sc.rr[j] - Math.hypot(sc.mx[j] - sc.mx[i], sc.my[j] - sc.my[i], sc.mz[j] - sc.mz[i])), at = l.map((_, t) => t); // (each depth worked out once, not at every comparison)
    at.sort((a, b) => dep[b] - dep[a] || rank[l[a]] - rank[l[b]]); // (a tie in the sweep's order, the order the sweep listed them in)
    for (const t of at) sc.nb[q++] = l[t];
    sc.nbS[i + 1] = q;
  }
  // the radical planes of the factions' contacts: p . n = k (eye-relative), a wall where it passes through the lens
  const wl = [];
  /** The radical plane of spheres i and j (scene numbers, i < j): p . n = k; pm is the power distance's least on it, where the lens is deepest (negative: a lens). */
  const wallOf = (i, j) => {
    if (i > j) { const t = i; i = j; j = t; }
    const nx = sc.mx[j] - sc.mx[i], ny = sc.my[j] - sc.my[i], nz = sc.mz[j] - sc.mz[i], nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-9) return null;
    const k = (sc.mx[j] ** 2 + sc.my[j] ** 2 + sc.mz[j] ** 2 - sc.mx[i] ** 2 - sc.my[i] ** 2 - sc.mz[i] ** 2 - sc.rr2[j] + sc.rr2[i]) / 2;
    const s = (k - (nx * sc.mx[i] + ny * sc.my[i] + nz * sc.mz[i])) / nl, pm = s * s - sc.rr2[i];
    return { i, j, nx, ny, nz, k, pm, reg: 0 };
  };
  for (const [i, j] of pairs) {
    const w = wallOf(i, j);
    if (!w || w.pm >= 0) continue; // the spheres' contact is no lens
    wl.push(w);
  }
  // the regions' (scene numbers: the cells' owners as scene spheres) and the walls inside them: pairs of different factions whose cells meet in K
  const nr = regs.length;
  sc.nr = nr; sc.fill = fill; sc.regs = regs.map((e) => e.q);
  sc.rox = new Float64Array(nr); sc.roy = new Float64Array(nr); sc.roz = new Float64Array(nr); sc.rh = new Float64Array(nr); sc.rnx = new Int32Array(nr); sc.rny = new Int32Array(nr); sc.rnz = new Int32Array(nr); sc.rzoff = new Int32Array(nr);
  sc.rrep = new Int32Array(nr); sc.rcS = new Int32Array(nr + 1); sc.rcL = new Int32Array(regs.reduce((a, e) => a + fill.regions[e.q].list.length, 0));
  regs.forEach((e, r) => {
    const rg = fill.regions[e.q];
    sc.rox[r] = rg.o[0] - C[0]; sc.roy[r] = rg.o[1] - C[1]; sc.roz[r] = rg.o[2] - C[2]; sc.rh[r] = rg.h; sc.rnx[r] = rg.n[0]; sc.rny[r] = rg.n[1]; sc.rnz[r] = rg.n[2]; sc.rzoff[r] = rg.zoff;
    sc.rrep[r] = kmap.get(rg.rep); sc.rcS[r + 1] = sc.rcS[r] + rg.list.length;
    rg.list.forEach((k, a) => { sc.rcL[sc.rcS[r] + a] = kmap.get(k); });
    for (const [a, b] of rg.pairs) {
      const i = kmap.get(a), j = kmap.get(b); if (i === undefined || j === undefined) continue;
      const w = wallOf(i, j);
      if (w) { w.reg = r + 1; w.pm = 0; wl.push(w); }
    }
  });
  sc.atlas = fill ? fill.atlas : null;
  // the enclosed factions: a foreign sphere among a filled region's candidates is enclosed by that region's faction; each wall between it and a sphere of that faction (a lens or inside the region) cuts it out: enc 1 when the first sphere is the enclosed one, 2 the second, 0 neither
  const encBy = new Int32Array(n).fill(-1);
  regs.forEach((e) => { const rg = fill.regions[e.q]; for (const k of rg.list) { const i = kmap.get(k); if (i !== undefined && sc.fi[i] !== rg.fi) encBy[i] = rg.fi; } });
  for (const w of wl) w.enc = encBy[w.i] >= 0 && sc.fi[w.j] === encBy[w.i] ? 1 : encBy[w.j] >= 0 && sc.fi[w.i] === encBy[w.j] ? 2 : 0;
  const nw = wl.length;
  sc.wenc = new Int8Array(nw);
  sc.nw = nw; sc.wreg = new Int32Array(nw); sc.wi = new Int32Array(nw); sc.wj = new Int32Array(nw); sc.wk = new Float64Array(nw); sc.wpm = new Float64Array(nw);
  sc.wnx = new Float64Array(nw); sc.wny = new Float64Array(nw); sc.wnz = new Float64Array(nw); sc.wnf = new Float64Array(nw); sc.wnr = new Float64Array(nw); sc.wnu = new Float64Array(nw); sc.wcol = new Float32Array(nw * 12);
  wl.forEach((w, q) => {
    sc.wenc[q] = w.enc || 0; sc.wreg[q] = w.reg; sc.wnx[q] = w.nx; sc.wny[q] = w.ny; sc.wnz[q] = w.nz; sc.wi[q] = w.i; sc.wj[q] = w.j; sc.wk[q] = w.k; sc.wpm[q] = w.pm;
    sc.wnf[q] = w.nx * f[0] + w.ny * f[1] + w.nz * f[2]; sc.wnr[q] = w.nx * R[0] + w.ny * R[1] + w.nz * R[2]; sc.wnu[q] = w.nx * u[0] + w.ny * u[1] + w.nz * u[2];
    const a = cols[sc.fi[w.i]], b = cols[sc.fi[w.j]], enc = w.enc || 0, ea = enc === 1 ? a : b, eo = enc === 1 ? b : a; // (ea: the enclosed faction's color, if any)
    for (let l = 0; l < 4; l++) for (let c = 0; c < 3; c++) {
      if (enc) { const m = ENCLOSED_MIX * ea[c] + (1 - ENCLOSED_MIX) * eo[c], wm = WHITE_MIX[l] + ENCLOSED_WALL_WHITE; sc.wcol[q * 12 + l * 3 + c] = m + (255 - m) * wm; continue; } // (a wall that cuts an enclosed faction out: mostly its color)
      const m = (a[c] + b[c]) / 2, wm = WHITE_MIX[l] + WALL_WHITE; sc.wcol[q * 12 + l * 3 + c] = m + (255 - m) * wm; // (the wall: both colors, lit paler)
    }
  });
  sc.rgb = new Float32Array(cols.length * 12);
  cols.forEach((c, fi) => { for (let l = 0; l < 4; l++) for (let k = 0; k < 3; k++) sc.rgb[fi * 12 + l * 3 + k] = c[k] + (255 - c[k]) * WHITE_MIX[l]; });
  // (which spheres show surface at all: not those buried in the union)
  const live = new Uint8Array(n), hs = new Uint32Array(n);
  for (let i = 0; i < n; i++) hs[i] = mix32(sc.mx[i] + C[0], sc.my[i] + C[1], sc.mz[i] + C[2], sc.rr[i]);
  for (let i = 0; i < n; i++) {
    if (list[i].support) { live[i] = 0; continue; } // (a sphere only here for its place in a region's cells)
    if (opts.noCull) { live[i] = 1; continue; }
    let sig = hs[i]; for (let q = sc.nbS[i]; q < sc.nbS[i + 1]; q++) sig = (sig + Math.imul(hs[sc.nb[q]], 2654435761)) >>> 0;
    const key = hs[i], hit = exposure.get(key);
    if (hit && hit.sig === sig) { live[i] = hit.on; continue; }
    live[i] = exposed(sc, i, Array.from(sc.nb.subarray(sc.nbS[i], sc.nbS[i + 1]))) ? 1 : 0;
    if (exposure.size > 20000) exposure.clear();
    exposure.set(key, { sig, on: live[i] });
  }
  sc.live = live;
  if (world) { sc.world = true; sc.hrg = new Int32Array(MAXH); sc.ht = new Float64Array(MAXH); sc.hk = new Int8Array(MAXH); sc.hi = new Int32Array(MAXH); sc.hv = new Float64Array(MAXH); return sc; } // (no screen grid: the card's own binning, each frame)
  // the screen grid: each cell's spheres and walls (a wall by its smaller sphere's bounds: the lens lies in both)
  const cell = opts.cell || CELL, gw = Math.max(1, Math.ceil((view.x1 - view.x0) / cell)), gh = Math.max(1, Math.ceil((view.y1 - view.y0) / cell)); // (opts.cell: the GPU path bins finer)
  sc.gw = gw; sc.gh = gh; sc.cell = cell;
  const range = (b) => [Math.max(0, Math.floor((b.x0 - view.x0) / cell)), Math.min(gw - 1, Math.floor((b.x1 - view.x0) / cell)), Math.max(0, Math.floor((b.y0 - view.y0) / cell)), Math.min(gh - 1, Math.floor((b.y1 - view.y0) / cell))];
  const area = (b) => (Math.min(b.x1, view.x1) - Math.max(b.x0, view.x0)) * (Math.min(b.y1, view.y1) - Math.max(b.y0, view.y0));
  const bin = (items, boundOf, keep = () => 1) => {
    const cnt = new Int32Array(gw * gh + 1);
    for (let e = 0; e < items; e++) { if (!keep(e)) continue; const [x0, x1, y0, y1] = range(boundOf(e)); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cnt[y * gw + x + 1]++; }
    for (let c = 0; c < gw * gh; c++) cnt[c + 1] += cnt[c];
    const lst = new Int32Array(cnt[gw * gh]), at = cnt.slice(0, gw * gh);
    for (let e = 0; e < items; e++) { if (!keep(e)) continue; const [x0, x1, y0, y1] = range(boundOf(e)); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) lst[at[y * gw + x]++] = e; }
    return [cnt, lst];
  };
  [sc.sStart, sc.sList] = bin(n, (i) => list[i], (i) => live[i] && (shade || !blend[i])); // (a blended sphere has no analytic hit: its group is marched, unless shade keeps its hit and only blends its normal)
  if (kS > 0 && !shade) [sc.gStart, sc.gList] = bin(n, (i) => ({ x0: list[i].gx0, x1: list[i].gx1, y0: list[i].gy0, y1: list[i].gy1 }), (i) => blend[i] && !list[i].support);
  else { sc.gStart = null; sc.gList = null; }
  [sc.wStart, sc.wList] = bin(nw, (q) => (sc.wreg[q] ? regs[sc.wreg[q] - 1].b : area(list[sc.wi[q]]) <= area(list[sc.wj[q]]) ? list[sc.wi[q]] : list[sc.wj[q]]));
  [sc.rStart, sc.rList] = bin(nr, (r) => regs[r].b);
  sc.hrg = new Int32Array(MAXH); sc.ht = new Float64Array(MAXH); sc.hk = new Int8Array(MAXH); sc.hi = new Int32Array(MAXH); sc.hv = new Float64Array(MAXH);
  return sc;
}

/**
 * Region r's signed distance (ch 0: to the filled territory K grown a cell into the spheres, negative inside; ch 1: to the spheres' union) at the eye-relative
 * point (x, y, z), ly: trilinear over the 8-bit field, the same lerp the card's sampler does; a long way off (positive) beyond the box.
 */
function sdfAt(sc, r, x, y, z, ch) {
  const h = sc.rh[r], nx = sc.rnx[r], ny = sc.rny[r], nz = sc.rnz[r], qx = (x - sc.rox[r]) / h, qy = (y - sc.roy[r]) / h, qz = (z - sc.roz[r]) / h;
  if (!(qx >= 0 && qy >= 0 && qz >= 0 && qx < nx - 1 && qy < ny - 1 && qz < nz - 1)) return SDF_RANGE * h;
  const ix = qx | 0, iy = qy | 0, iz = qz | 0, fx = qx - ix, fy = qy - iy, fz = qz - iz, A = sc.atlas, dt = A.data, AX = A.nx, sy = 2 * AX, sz = 2 * AX * A.ny;
  const i0 = 2 * (((sc.rzoff[r] + iz) * A.ny + iy) * AX + ix) + ch;
  const a = dt[i0], b = dt[i0 + 2], c = dt[i0 + sy], d = dt[i0 + sy + 2], e = dt[i0 + sz], f = dt[i0 + sz + 2], g = dt[i0 + sz + sy], hh = dt[i0 + sz + sy + 2];
  const l0 = a + (b - a) * fx, l1 = c + (d - c) * fx, l2 = e + (f - e) * fx, l3 = g + (hh - g) * fx, m0 = l0 + (l1 - l0) * fy, m1 = l2 + (l3 - l2) * fy, v = m0 + (m1 - m0) * fz;
  return ((v / 255) * 2 - 1) * SDF_RANGE * h;
}

/** Whether the surface point (px, py, pz) of a sphere is hidden: filled territory lies just outside it along the ray (ox, oy, oz: the unit step toward the outside), in one of the cell's regions. */
function hiddenByFill(sc, cell, px, py, pz, ox, oy, oz) {
  for (let e = sc.rStart[cell], e1 = sc.rStart[cell + 1]; e < e1; e++) {
    const r = sc.rList[e], h = sc.rh[r], dd = HIDE_CELLS * h, x = px + dd * ox, y = py + dd * oy, z = pz + dd * oz;
    if (x < sc.rox[r] || y < sc.roy[r] || z < sc.roz[r] || x > sc.rox[r] + (sc.rnx[r] - 1) * h || y > sc.roy[r] + (sc.rny[r] - 1) * h || z > sc.roz[r] + (sc.rnz[r] - 1) * h) continue; // (outside the box: the field is far positive there)
    if (sdfAt(sc, r, x, y, z, 0) < 0) return true;
  }
  return false;
}

/** Marches the ray (direction dx, dy, dz, squared length a) through region r's box; the kept surface crossings of K are appended to the hit arrays (nh of them so far); returns the new count. */
function marchRegion(sc, r, dx, dy, dz, a, nh) {
  const h = sc.rh[r], dl = Math.sqrt(a), { ht, hk, hi, hv, hrg } = sc;
  const lx = sc.rox[r], ly = sc.roy[r], lz = sc.roz[r], ux = lx + (sc.rnx[r] - 1) * h, uy = ly + (sc.rny[r] - 1) * h, uz = lz + (sc.rnz[r] - 1) * h;
  let t0 = NEAR, t1 = 1e30;
  for (let k = 0; k < 3; k++) {
    const d = k === 0 ? dx : k === 1 ? dy : dz, lo = k === 0 ? lx : k === 1 ? ly : lz, up = k === 0 ? ux : k === 1 ? uy : uz;
    if (Math.abs(d) < 1e-12) { if (lo > 0 || up < 0) return nh; continue; }
    let ta = lo / d, tb = up / d; if (ta > tb) { const q = ta; ta = tb; tb = q; }
    if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
  }
  if (t0 >= t1) return nh;
  const minStep = (0.35 * h) / dl, rej = REJECT_CELLS * h;
  let t = t0, d0 = sdfAt(sc, r, t * dx, t * dy, t * dz, 0);
  for (let it = 0; it < 400 && t < t1; it++) {
    const tn = Math.min(t1, t + Math.max(minStep, (0.9 * Math.abs(d0)) / dl)), d1 = sdfAt(sc, r, tn * dx, tn * dy, tn * dz, 0);
    if ((d0 < 0) === (d1 < 0)) { t = tn; d0 = d1; continue; }
    let ta = t, tb = tn, db = d1; const neg = d0 < 0;
    for (let q = 0; q < 5; q++) { const tm = (ta + tb) / 2, dm = sdfAt(sc, r, tm * dx, tm * dy, tm * dz, 0); if ((dm < 0) === neg) ta = tm; else { tb = tm; db = dm; } }
    const th = (ta + tb) / 2, px = th * dx, py = th * dy, pz = th * dz;
    if (nh < MAXH && sdfAt(sc, r, px, py, pz, 1) >= rej) { // (not on a sphere's own skin: that is the sphere's)
      const e = 0.6 * h, gx = sdfAt(sc, r, px + e, py, pz, 0) - sdfAt(sc, r, px - e, py, pz, 0), gy = sdfAt(sc, r, px, py + e, pz, 0) - sdfAt(sc, r, px, py - e, pz, 0), gz = sdfAt(sc, r, px, py, pz + e, 0) - sdfAt(sc, r, px, py, pz - e, 0);
      const g2 = gx * gx + gy * gy + gz * gz, dn = gx * dx + gy * dy + gz * dz;
      let owner = sc.rrep[r];
      const c0 = sc.rcS[r], c1 = sc.rcS[r + 1];
      if (c1 > c0) { let best = 1e300; for (let q = c0; q < c1; q++) { const m = sc.rcL[q], ex = px - sc.mx[m], ey = py - sc.my[m], ez = pz - sc.mz[m], pw = ex * ex + ey * ey + ez * ez - sc.rr2[m]; if (pw < best) { best = pw; owner = m; } } }
      ht[nh] = th; hk[nh] = 0; hi[nh] = owner; hv[nh] = g2 > 0 ? Math.min(1, (dn * dn) / (g2 * a)) : 1; hrg[nh] = r + 1; nh++;
    }
    t = tb; d0 = db;
  }
  return nh;
}


// ───────── smooth unions: the blended field, marched ─────────
const GDONE = new Int32Array(SMOOTH_GROUPS), GMEM = new Int32Array(SMOOTH_MAXG), GA = new Float64Array(SMOOTH_MAXG), MT0 = new Float64Array(SMOOTH_MAXG), MT1 = new Float64Array(SMOOTH_MAXG);

/**
 * The smooth minimum of the signed distances a[0..n) with blend k (ly): the polynomial blend, all the spheres at once so the
 * order of the list does not matter. With m the least, w_j = max(0, k - (a_j - m)) (w = k for the least itself):
 * F = m - (sum w_j^2 - k^2) / (4 k). One sphere is its own distance exactly; two equal ones at their crease are k / 4 lower; a sphere
 * farther than k beyond the least adds nothing. Its gradient (the surface normal) is a weighted mean of the spheres' own:
 * the least one weighs 1 - sum of the others' w / (2 k), each other w_j / (2 k) (the weights sum to 1).
 */
export function smoothMin(a, n, k) {
  let m = 1e300; for (let q = 0; q < n; q++) if (a[q] < m) m = a[q];
  let S = 0; for (let q = 0; q < n; q++) { const w = k - (a[q] - m); if (w > 0) S += w * w; }
  return m - (S - k * k) / (4 * k);
}

/**
 * The reference for what the marcher computes (the tests', and anything that wants to look): the blended field of spheres [{ pos, r }]
 * (one faction's group) with blend k at p: { f (the smooth minimum of the signed distances; < 0 inside the smooth union), grad (its
 * gradient, the unit normal of the surface where f = 0), owner (the index of the nearest sphere) }. k <= 0: the hard union.
 */
export function blendedField(spheres, k, p) {
  const n = spheres.length, a = new Array(n), e = new Array(n);
  let m = 1e300, own = 0;
  for (let q = 0; q < n; q++) {
    const s = spheres[q], ex = p[0] - s.pos[0], ey = p[1] - s.pos[1], ez = p[2] - s.pos[2], l = Math.hypot(ex, ey, ez) || 1;
    a[q] = l - s.r; e[q] = [ex / l, ey / l, ez / l];
    if (a[q] < m) { m = a[q]; own = q; }
  }
  if (!(k > 0)) return { f: m, grad: e[own], owner: own };
  let S = 0, wo = 0; for (let q = 0; q < n; q++) { const w = k - (a[q] - m); if (w > 0) { S += w * w; if (q !== own) wo += w; } }
  const g = [0, 0, 0];
  for (let q = 0; q < n; q++) { const w = q === own ? 1 - wo / (2 * k) : Math.max(0, k - (a[q] - m)) / (2 * k); for (let c = 0; c < 3; c++) g[c] += w * e[q][c]; }
  const gl = Math.hypot(...g) || 1;
  return { f: m - (S - k * k) / (4 * k), grad: g.map((v) => v / gl), owner: own };
}

/**
 * The blended field of the group's nm spheres (scene numbers in GMEM) at the point t along the ray (the eye-relative point x, y, z): the
 * smooth minimum of their signed distances, over the spheres whose reach the ray is in at t (MT0..MT1: where it is inside the sphere grown by
 * the reach; any other is farther than the reach and shapes nothing near the surface). Where none is, the reach itself (nothing is nearer).
 * Leaves each sphere's distance in GA (1e9 for those out of reach).
 */
function groupField(sc, nm, x, y, z, t) {
  const { mx, my, mz, rr } = sc, k = sc.kS;
  let m = 1e300;
  for (let q = 0; q < nm; q++) {
    if (t < MT0[q] || t > MT1[q]) { GA[q] = 1e9; continue; }
    const j = GMEM[q], ex = x - mx[j], ey = y - my[j], ez = z - mz[j], d = Math.sqrt(ex * ex + ey * ey + ez * ez) - rr[j];
    GA[q] = d; if (d < m) m = d;
  }
  if (m === 1e300) return sc.reach;
  let S = 0; for (let q = 0; q < nm; q++) { const w = k - (GA[q] - m); if (w > 0) S += w * w; }
  return m - (S - k * k) / (4 * k);
}

/**
 * Marches the ray (direction dx, dy, dz, squared length a) through the blended surface of the group of GMEM[0..nm): sphere
 * tracing on the group's field, the crossings bisected, the kept ones (in no foreign sphere, no filled territory just outside)
 * appended to the hit arrays with the owner (the nearest sphere there), the fresnel's cos^2 from the field's gradient. Returns the new count.
 */
function marchGroup(sc, cell, nm, t0, t1, dx, dy, dz, a, nh, withFill) {
  const { ht, hk, hi, hv, hrg, mx, my, mz, rr, rr2, nbS, nb } = sc, k = sc.kS, dl = Math.sqrt(a), minStep = SMOOTH_MIN_STEP / dl;
  let t = t0, d0 = groupField(sc, nm, t * dx, t * dy, t * dz, t);
  for (let it = 0; it < SMOOTH_ITER && t < t1; it++) {
    const tn = Math.min(t1, t + Math.max(minStep, (SMOOTH_STEP * Math.abs(d0)) / dl)), d1 = groupField(sc, nm, tn * dx, tn * dy, tn * dz, tn);
    if ((d0 < 0) === (d1 < 0)) { t = tn; d0 = d1; continue; }
    let ta = t, tb = tn, db = d1; const neg = d0 < 0;
    for (let q = 0; q < SMOOTH_BISECT; q++) { const tm = (ta + tb) / 2, dm = groupField(sc, nm, tm * dx, tm * dy, tm * dz, tm); if ((dm < 0) === neg) ta = tm; else { tb = tm; db = dm; } }
    const th = (ta + tb) / 2, px = th * dx, py = th * dy, pz = th * dz;
    groupField(sc, nm, px, py, pz, th);
    let m = 1e300, own = 0; for (let q = 0; q < nm; q++) if (GA[q] < m) { m = GA[q]; own = q; }
    let ok = nh < MAXH;
    // (inside a foreign sphere: that side of a wall is its; the spheres that shape the surface here, and what they overlap)
    if (ok) for (let q = 0; q < nm && ok; q++) {
      if (GA[q] - m >= k) continue;
      const i = GMEM[q];
      for (let u = nbS[i], u1 = nbS[i + 1]; u < u1; u++) { const j = nb[u], ex = px - mx[j], ey = py - my[j], ez = pz - mz[j]; if (ex * ex + ey * ey + ez * ez < rr2[j] && sc.fi[j] !== sc.fi[i]) { ok = false; break; } } // (a sphere of its own faction is the group's: the surface lies on its skin, within rounding)
    }
    if (ok && withFill) { const o = 1 / dl, sg = neg ? 1 : -1; if (hiddenByFill(sc, cell, px, py, pz, sg * dx * o, sg * dy * o, sg * dz * o)) ok = false; } // (the surface leaves the union going outward when the field turns positive)
    if (ok) { // (the gradient: a weighted mean of the spheres' unit normals)
      let wo = 0; for (let q = 0; q < nm; q++) if (q !== own) { const w = k - (GA[q] - m); if (w > 0) wo += w; }
      let gx = 0, gy = 0, gz = 0;
      for (let q = 0; q < nm; q++) {
        const w = q === own ? 1 - wo / (2 * k) : Math.max(0, k - (GA[q] - m)) / (2 * k);
        if (w === 0) continue;
        const j = GMEM[q], ex = px - mx[j], ey = py - my[j], ez = pz - mz[j], l = Math.hypot(ex, ey, ez) || 1;
        gx += (w * ex) / l; gy += (w * ey) / l; gz += (w * ez) / l;
      }
      const g2 = gx * gx + gy * gy + gz * gz, dn = gx * dx + gy * dy + gz * dz;
      ht[nh] = th; hk[nh] = 0; hi[nh] = GMEM[own]; hv[nh] = g2 > 0 ? Math.min(1, (dn * dn) / (g2 * a)) : 1; hrg[nh] = 0; nh++;
    }
    t = tb; d0 = db;
  }
  return nh;
}

/**
 * The blended groups' surfaces along the ray: each group the ray comes within reach of is marched once, over its spheres (the tile's blended list, in
 * its order) whose reach the ray enters, up to SMOOTH_MAXG of them. At most SMOOTH_GROUPS groups a ray.
 */
function traceSmooth(sc, cell, sx, sy, dx, dy, dz, a, nh, withFill) {
  const { gStart, gList, mf, mr, mu, cc, rr, rr2, grp } = sc, reach = sc.reach, e0 = gStart[cell], e1 = gStart[cell + 1];
  let nd = 0;
  while (nd < SMOOTH_GROUPS) {
    let cur = -1, nm = 0, t0 = 1e30, t1 = -1e30;
    for (let e = e0; e < e1 && nm < SMOOTH_MAXG; e++) {
      const i = gList[e], g = grp[i];
      if (cur < 0) { let seen = false; for (let q = 0; q < nd; q++) if (GDONE[q] === g) { seen = true; break; } if (seen) continue; }
      else if (g !== cur) continue;
      const b = mf[i] + sx * mr[i] - sy * mu[i], R = rr[i] + reach, disc = b * b - a * (cc[i] + rr2[i] - R * R);
      if (disc <= 0) continue;
      const s = Math.sqrt(disc), ta = (b - s) / a, tb = (b + s) / a;
      if (tb < NEAR) continue;
      cur = g; MT0[nm] = ta; MT1[nm] = tb; GMEM[nm++] = i;
      if (ta < t0) t0 = ta; if (tb > t1) t1 = tb;
    }
    if (cur < 0) break;
    GDONE[nd++] = cur;
    nh = marchGroup(sc, cell, nm, Math.max(NEAR, t0), t1, dx, dy, dz, a, nh, withFill);
  }
  return nh;
}

/**
 * The processor's cheap way with the smooth unions (opts.smoothMode 'shade'): the spheres keep their hits (the silhouette and the creases of the
 * hard union), but the fresnel's cos^2 at a blended sphere's hit comes from the blended normal: the gradient of the smooth field at that point
 * (the sphere's own normal, mixed with its group neighbors' by the same weights as marchGroup's), so the shading runs round the crease as if it
 * were rounded. The point is on the sphere (m = 0): w_j = k - a_j for each neighbor within the blend.
 */
function shadeCos2(sc, i, px, py, pz, dx, dy, dz, a) {
  const { mx, my, mz, rr, snbS, snb } = sc, k = sc.kS;
  let wo = 0, gx = 0, gy = 0, gz = 0;
  for (let u = snbS[i], u1 = snbS[i + 1]; u < u1; u++) {
    const j = snb[u], ex = px - mx[j], ey = py - my[j], ez = pz - mz[j], l = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1, w = k - (l - rr[j]);
    if (w <= 0) continue;
    wo += w; const c = w / (2 * k * l); gx += c * ex; gy += c * ey; gz += c * ez;
  }
  const c = (1 - wo / (2 * k)) / rr[i]; gx += c * (px - mx[i]); gy += c * (py - my[i]); gz += c * (pz - mz[i]);
  const g2 = gx * gx + gy * gy + gz * gz, dn = gx * dx + gy * dy + gz * dz;
  return g2 > 0 ? Math.min(1, (dn * dn) / (g2 * a)) : 1;
}

/** Casts the ray (sx, sy: the screen's offsets over the focal length) through one cell's candidates; the kept hits, sorted by depth, are in sc.ht/hk/hi/hv; returns how many. */
function trace(sc, cell, sx, sy, dx, dy, dz) {
  const { sStart, sList, wStart, wList, mf, mr, mu, cc, rr2, mx, my, mz, nbS, nb, ht, hk, hi, hv, hrg } = sc, a = 1 + sx * sx + sy * sy, dl0 = Math.sqrt(a), withFill = sc.nr > 0 && sc.rStart[cell] < sc.rStart[cell + 1];
  let nh = 0;
  for (let e = sStart[cell], e1 = sStart[cell + 1]; e < e1; e++) {
    const i = sList[e], b = mf[i] + sx * mr[i] - sy * mu[i], disc = b * b - a * cc[i];
    if (disc <= 0) continue;
    const s = Math.sqrt(disc);
    for (let side = 0; side < 2; side++) {
      const t = (side ? b + s : b - s) / a;
      if (t < NEAR) continue;
      const px = t * dx, py = t * dy, pz = t * dz;
      let ok = true;
      for (let q = nbS[i], q1 = nbS[i + 1]; q < q1; q++) { const j = nb[q], ex = px - mx[j], ey = py - my[j], ez = pz - mz[j]; if (ex * ex + ey * ey + ez * ez < rr2[j]) { ok = false; break; } } // (inside another bubble: not the boundary)
      if (ok && withFill && hiddenByFill(sc, cell, px, py, pz, side ? dx / dl0 : -dx / dl0, side ? dy / dl0 : -dy / dl0, side ? dz / dl0 : -dz / dl0)) ok = false; // (filled territory just outside: the inner side of a pocket, the facing sides of a bridged gap)
      if (ok && nh < MAXH) { ht[nh] = t; hk[nh] = 0; hi[nh] = i; hv[nh] = sc.shade && sc.grp[i] >= 0 ? shadeCos2(sc, i, px, py, pz, dx, dy, dz, a) : disc / (rr2[i] * a); hrg[nh] = 0; nh++; }
    }
  }
  for (let e = wStart[cell], e1 = wStart[cell + 1]; e < e1; e++) {
    const w = wList[e], dn = sc.wnf[w] + sx * sc.wnr[w] - sy * sc.wnu[w];
    if (dn > -1e-12 && dn < 1e-12) continue;
    const t = sc.wk[w] / dn;
    if (t < NEAR) continue;
    const i = sc.wi[w], j = sc.wj[w], px = t * dx, py = t * dy, pz = t * dz;
    let ex = px - mx[i], ey = py - my[i], ez = pz - mz[i];
    const pw = ex * ex + ey * ey + ez * ez - rr2[i], rg = sc.wreg[w];
    let ok = true, wd;
    if (!rg) {
      if (pw >= 0) continue; // outside the lens
      for (let o = i, pass = 0; pass < 2 && ok; o = j, pass++) for (let q = nbS[o], q1 = nbS[o + 1]; q < q1; q++) {
        const m = nb[q];
        if (m === i || m === j) continue;
        ex = px - mx[m]; ey = py - my[m]; ez = pz - mz[m];
        if (ex * ex + ey * ey + ez * ez - rr2[m] < pw) { ok = false; break; } // (a third bubble's cell holds it)
      }
      wd = Math.max(0, Math.min(1, pw / sc.wpm[w]));
    } else { // a wall inside filled territory: where the plane lies in K (the lens, where the spheres overlap, is the lens wall's) and no other candidate's cell holds it
      if (pw < 0) continue;
      const r = rg - 1, dk = sdfAt(sc, r, px, py, pz, 0);
      if (dk >= 0) continue;
      for (let q = sc.rcS[r], q1 = sc.rcS[r + 1]; q < q1; q++) {
        const m = sc.rcL[q];
        if (m === i || m === j) continue;
        ex = px - mx[m]; ey = py - my[m]; ez = pz - mz[m];
        if (ex * ex + ey * ey + ez * ez - rr2[m] < pw) { ok = false; break; }
      }
      wd = Math.max(0, Math.min(1, -dk / WALL_DEPTH));
    }
    if (ok && sc.wenc[w] && nh + 1 < MAXH) { // (a face of an enclosed faction's cell, in the territory or where it overlaps the enclosing bubbles: its own shell layer, then the lit wall over it)
      const wn2 = sc.wnx[w] * sc.wnx[w] + sc.wny[w] * sc.wny[w] + sc.wnz[w] * sc.wnz[w];
      ht[nh] = t; hk[nh] = 0; hi[nh] = sc.wenc[w] === 1 ? i : j; hv[nh] = wn2 > 0 ? Math.min(1, (dn * dn) / (wn2 * a)) : 1; hrg[nh] = 0; nh++;
    }
    if (ok && nh < MAXH) { ht[nh] = t; hk[nh] = 1; hi[nh] = w; hv[nh] = wd; hrg[nh] = 0; nh++; }
  }
  if (sc.gStart && sc.gStart[cell] < sc.gStart[cell + 1]) nh = traceSmooth(sc, cell, sx, sy, dx, dy, dz, a, nh, withFill); // (the blended groups' surfaces)
  if (withFill) for (let e = sc.rStart[cell], e1 = sc.rStart[cell + 1]; e < e1; e++) nh = marchRegion(sc, sc.rList[e], dx, dy, dz, a, nh); // (the filled territory's own surfaces)
  for (let p = 1; p < nh; p++) { // (insertion sort, front to back)
    const t = ht[p], k = hk[p], i = hi[p], v = hv[p], g = hrg[p];
    let q = p - 1;
    while (q >= 0 && ht[q] > t) { ht[q + 1] = ht[q]; hk[q + 1] = hk[q]; hi[q + 1] = hi[q]; hv[q + 1] = hv[q]; hrg[q + 1] = hrg[q]; q--; }
    ht[q + 1] = t; hk[q + 1] = k; hi[q + 1] = i; hv[q + 1] = v; hrg[q + 1] = g;
  }
  return nh;
}

/** The cloud volume trilinearly sampled at voxel coordinates (x, y, z), wrapping: 0..255. */
function cloudAt(vol, x, y, z) {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z), fx = x - x0, fy = y - y0, fz = z - z0, M = VOL - 1;
  const xa = x0 & M, xb = (x0 + 1) & M, ya = (y0 & M) * VOL, yb = ((y0 + 1) & M) * VOL, za = (z0 & M) * VOL * VOL, zb = ((z0 + 1) & M) * VOL * VOL;
  const a = vol[za + ya + xa], b = vol[za + ya + xb], c = vol[za + yb + xa], d = vol[za + yb + xb], e = vol[zb + ya + xa], f = vol[zb + ya + xb], g = vol[zb + yb + xa], h = vol[zb + yb + xb];
  const l0 = a + (b - a) * fx, l1 = c + (d - c) * fx, l2 = e + (f - e) * fx, l3 = g + (h - g) * fx, m0 = l0 + (l1 - l0) * fy, m1 = l2 + (l3 - l2) * fy;
  return m0 + (m1 - m0) * fz;
}
/** The cloud at a point of space (ly), 0..1: two scales, each drifting; t seconds. */
export function bubbleCloud(p, t, vol = cloudVolume()) {
  const n0 = cloudAt(vol, p[0] * SCALE0 + t * DRIFT[0][0], p[1] * SCALE0 + t * DRIFT[0][1], p[2] * SCALE0 + t * DRIFT[0][2]);
  const n1 = cloudAt(vol, p[0] * SCALE1 + 17 + t * DRIFT[1][0], p[1] * SCALE1 + 5 + t * DRIFT[1][1], p[2] * SCALE1 + 9 + t * DRIFT[1][2]);
  return (0.65 * n0 + 0.35 * n1) / 255;
}

/**
 * The alpha (0..1, before quantizing) of a shell layer: a faint body (the clouds), the fresnel glow rising toward the
 * silhouette (sin^8 of the angle between the view and the surface's normal: clear where the shell faces you, lit at the
 * rim) and the clouds brightening it. cos2: the squared cosine of that angle; n: the cloud, 0..1.
 */
export function shellAlpha(cos2, n) {
  const s = 1 - cos2, glow = s * s * s * s, wisp = Math.max(0, Math.min(1, (n - 0.38) / 0.34));
  return Math.max(0.02, Math.min(0.8, 0.03 + 0.03 * n + wisp * (0.1 + 0.1 * s) + 0.42 * glow));
}
/** The alpha of a wall layer: a lit translucent sheet, brighter toward the lens's rim where it meets the shells (wd: 1 at the lens's middle, 0 at its rim). */
export function wallAlpha(wd, n) {
  const g = 1 - wd, wisp = Math.max(0, Math.min(1, (n - 0.38) / 0.34));
  return Math.max(0.02, Math.min(0.7, 0.17 + 0.08 * n + wisp * 0.1 + 0.3 * g * g * g));
}

/** One pixel's color from its kept hits (nh of them, in sc), written at out[j..j+3]; transparent when none. */
function shade(sc, nh, dx, dy, dz, t, vol, out, j) {
  if (!nh) { out[j + 3] = 0; return; }
  const { ht, hk, hi, hv, rgb, wcol, cam } = sc, C = cam.C;
  let T = 1, r = 0, g = 0, b = 0;
  for (let q = 0; q < nh; q++) {
    const tt = ht[q], p0 = C[0] + tt * dx, p1 = C[1] + tt * dy, p2 = C[2] + tt * dz;
    const n = (0.65 * cloudAt(vol, p0 * SCALE0 + t * DRIFT[0][0], p1 * SCALE0 + t * DRIFT[0][1], p2 * SCALE0 + t * DRIFT[0][2]) + 0.35 * cloudAt(vol, p0 * SCALE1 + 17 + t * DRIFT[1][0], p1 * SCALE1 + 5 + t * DRIFT[1][1], p2 * SCALE1 + 9 + t * DRIFT[1][2])) / 255;
    const al = hk[q] ? wallAlpha(hv[q], n) : shellAlpha(hv[q], n), lvl = Math.max(1, Math.round(al * BUBBLE_STEPS)), li = Math.min(3, Math.max(0, (lvl - 4) >> 1)) * 3;
    const o = hk[q] ? hi[q] * 12 + li : sc.fi[hi[q]] * 12 + li, src = hk[q] ? wcol : rgb, w = (T * lvl) / BUBBLE_STEPS;
    r += w * src[o]; g += w * src[o + 1]; b += w * src[o + 2];
    T *= 1 - lvl / BUBBLE_STEPS;
    if (T < 0.03) break;
  }
  const A = 1 - T, qa = Math.max(1, Math.round(A * BUBBLE_STEPS));
  out[j] = r / A; out[j + 1] = g / A; out[j + 2] = b / A; out[j + 3] = Math.round((qa * 255) / BUBBLE_STEPS);
}

/** The coarse picture's samples (RGBA, color unpremultiplied, alpha in bytes: what shade() writes), kept between pictures; one for each step x step block of the window. */
let coarse = null;
/**
 * Draws the scene into out (RGBA bytes, size.w x size.h; the pixels of the view window, transparent where no bubble).
 * t: seconds (the clouds drift). step 2 (or 3) casts one ray per 2x2 (3x3) block, a quarter (a ninth) of the work, and
 * the blocks' samples are scaled up smoothly: bilinear over the premultiplied colors, each sample at its block's middle
 * (the card's blit does the same: render/gpu/bubbles-gl.js), the alpha quantized again after, so a
 * coarse picture is a soft version of the fine one and not a field of squares. Step 1 is every pixel's own ray, as ever.
 * rows: { from, to } (pixel rows of the window, step 1 only) draws just those rows, for a picture worked out over several frames.
 */
export function renderScene(sc, t, out, step = 1, rows = null) {
  const { cam, size, view } = sc, W = size.w, vol = cloudVolume(), { f, r: R, u, cx, cy, foc } = cam, off = step / 2;
  const yc0 = rows ? Math.max(view.y0, rows.from) : view.y0, yc1 = rows ? Math.min(view.y1, rows.to) : view.y1;
  const g0 = Math.max(0, Math.floor((yc0 - view.y0) / sc.cell)), g1 = Math.min(sc.gh, Math.ceil((yc1 - view.y0) / sc.cell));
  for (let y = yc0; y < yc1; y++) for (let x = view.x0; x < view.x1; x++) out[(y * W + x) * 4 + 3] = 0;
  if (!sc.n) return out;
  const cw = Math.ceil((view.x1 - view.x0) / step), ch = Math.ceil((view.y1 - view.y0) / step), soft = step > 1;
  let dst = out, dW = W;
  if (soft) { // (the samples go to the coarse buffer: its own width, the window's origin)
    if (!coarse || coarse.length < cw * ch * 4) coarse = new Float32Array(cw * ch * 4);
    coarse.fill(0, 0, cw * ch * 4); dst = coarse; dW = cw;
  }
  for (let gy = g0; gy < g1; gy++) for (let gx = 0; gx < sc.gw; gx++) {
    const cell = gy * sc.gw + gx;
    if (sc.sStart[cell] === sc.sStart[cell + 1] && sc.rStart[cell] === sc.rStart[cell + 1] && !(sc.gStart && sc.gStart[cell] < sc.gStart[cell + 1])) continue;
    const x0 = view.x0 + gx * sc.cell, x1 = Math.min(view.x1, x0 + sc.cell), y0 = view.y0 + gy * sc.cell, y1 = Math.min(view.y1, y0 + sc.cell);
    for (let y = Math.max(y0, yc0); y < Math.min(y1, yc1); y += step) {
      const sy = (y + off - cy) / foc;
      for (let x = x0; x < x1; x += step) {
        const sx = (x + off - cx) / foc, dx = f[0] + sx * R[0] - sy * u[0], dy = f[1] + sx * R[1] - sy * u[1], dz = f[2] + sx * R[2] - sy * u[2];
        const j = soft ? (((y - view.y0) / step) * dW + (x - view.x0) / step) * 4 : (y * W + x) * 4;
        shade(sc, trace(sc, cell, sx, sy, dx, dy, dz), dx, dy, dz, t, vol, dst, j);
      }
    }
  }
  if (soft) upsample(coarse, cw, ch, out, W, view, step);
  return out;
}

/**
 * The coarse samples (cw x ch, RGBA: color unpremultiplied, alpha 0..255) over the window, scaled up bilinear and written to out. Where a pixel is
 * is decided by the bilinear weight of the samples that have any alpha (covered where it passes a half: the silhouette is a smooth contour, not
 * a staircase of blocks, and no wider than the bubbles); what it looks like by the covered samples' own, the colors weighted by their alpha,
 * the alpha mean quantized to the bubbles' twentieths again. (The card's blit does the same: render/gpu/bubbles-gl.js.)
 */
function upsample(cs, cw, ch, out, W, view, step) {
  const inv = 1 / step, QS = BUBBLE_STEPS;
  for (let y = view.y0; y < view.y1; y++) {
    const v = (y + 0.5 - view.y0) * inv - 0.5, j0 = Math.floor(v), fy = v - j0, ya = Math.max(0, Math.min(ch - 1, j0)) * cw, yb = Math.max(0, Math.min(ch - 1, j0 + 1)) * cw;
    for (let x = view.x0; x < view.x1; x++) {
      const uu = (x + 0.5 - view.x0) * inv - 0.5, i0 = Math.floor(uu), fx = uu - i0, xa = Math.max(0, Math.min(cw - 1, i0)), xb = Math.max(0, Math.min(cw - 1, i0 + 1));
      const k00 = (ya + xa) * 4, k10 = (ya + xb) * 4, k01 = (yb + xa) * 4, k11 = (yb + xb) * 4, j = (y * W + x) * 4;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      const cov = (cs[k00 + 3] > 0 ? w00 : 0) + (cs[k10 + 3] > 0 ? w10 : 0) + (cs[k01 + 3] > 0 ? w01 : 0) + (cs[k11 + 3] > 0 ? w11 : 0);
      if (cov < 0.5) { out[j + 3] = 0; continue; }
      const a00 = cs[k00 + 3] * w00, a10 = cs[k10 + 3] * w10, a01 = cs[k01 + 3] * w01, a11 = cs[k11 + 3] * w11, A = a00 + a10 + a01 + a11;
      const qa = Math.round((A / cov / 255) * QS);
      if (qa < 1) { out[j + 3] = 0; continue; }
      out[j] = (cs[k00] * a00 + cs[k10] * a10 + cs[k01] * a01 + cs[k11] * a11) / A;
      out[j + 1] = (cs[k00 + 1] * a00 + cs[k10 + 1] * a10 + cs[k01 + 1] * a01 + cs[k11 + 1] * a11) / A;
      out[j + 2] = (cs[k00 + 2] * a00 + cs[k10 + 2] * a10 + cs[k01 + 2] * a01 + cs[k11 + 2] * a11) / A;
      out[j + 3] = Math.round((qa * 255) / QS);
    }
  }
}

/**
 * The ray step for the next picture, from how long the last one took (ms) at this step: coarser (up to 3) when over the
 * budget, finer again when the finer step would still fit well inside it (it costs about step^2 as much).
 */
export function nextStep(step, ms, budget = BUBBLE_MS, hard = 0) {
  if (ms > budget && step < 3) return step === 2 && ms <= hard ? 2 : step + 1; // (hard: a step 2 picture that costs up to this much (ms) is kept: 3x3 blocks, even smoothed, are too coarse to read)
  if (step > 1 && ms * (step / (step - 1)) ** 2 < 0.85 * budget) return step - 1;
  return step;
}
export const BUBBLE_HARD_MS = 40; // the most a moving picture at step 2 may cost before step 3 (the map's callers pass it to nextStep)
export const BUBBLE_MS = 8; // what a picture should cost (ms) before the step goes coarser
export const BUBBLE_MAX = 500; // the nearest this many spheres are drawn

/** All of it: the scene of these spheres drawn into out. Returns { n (spheres drawn), walls, step }. */
export function renderBubbles(spheres, cols, cam, size, view, t, out, opts = {}) {
  const sc = buildScene(spheres, cols, cam, size, view, opts), step = opts.step || 1;
  renderScene(sc, t, out, step);
  return { n: sc.n, walls: sc.nw, step };
}

/**
 * The kept hits of the ray through pixel (x, y)'s middle, front to back (for the tests and for looking): [{ t (depth, ly),
 * kind ('shell' | 'wall'), sphere (index in the input; a wall: the pair [i, j]), p (the point in space), cloud (0..1 at
 * `time`), alpha (the layer's, quantized), cos2 (a shell's: the squared cosine of the angle between the ray and the surface's normal, the fresnel's input) }].
 */
export function hitsAt(sc, x, y, time = 0) {
  const { cam, view } = sc, { f, r: R, u, cx, cy, foc, C } = cam;
  if (!sc.n || x < view.x0 || x >= view.x1 || y < view.y0 || y >= view.y1) return [];
  const cell = Math.floor((y - view.y0) / sc.cell) * sc.gw + Math.floor((x - view.x0) / sc.cell), sx = (x + 0.5 - cx) / foc, sy = (y + 0.5 - cy) / foc;
  const dx = f[0] + sx * R[0] - sy * u[0], dy = f[1] + sx * R[1] - sy * u[1], dz = f[2] + sx * R[2] - sy * u[2], nh = trace(sc, cell, sx, sy, dx, dy, dz), out = [];
  for (let q = 0; q < nh; q++) {
    const t = sc.ht[q], p = [C[0] + t * dx, C[1] + t * dy, C[2] + t * dz], cloud = bubbleCloud(p, time), wall = sc.hk[q] === 1;
    const alpha = Math.max(1, Math.round((wall ? wallAlpha(sc.hv[q], cloud) : shellAlpha(sc.hv[q], cloud)) * BUBBLE_STEPS)) / BUBBLE_STEPS;
    out.push(wall ? { t, kind: 'wall', sphere: [sc.orig[sc.wi[sc.hi[q]]], sc.orig[sc.wj[sc.hi[q]]]], region: sc.wreg[sc.hi[q]] ? sc.regs[sc.wreg[sc.hi[q]] - 1] : undefined, p, cloud, alpha } : { t, kind: 'shell', sphere: sc.orig[sc.hi[q]], region: sc.hrg[q] ? sc.regs[sc.hrg[q] - 1] : undefined, p, cloud, alpha, cos2: sc.hv[q] });
  }
  return out;
}
