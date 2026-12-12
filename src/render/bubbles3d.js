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
import { cloudVolume, VOL, BUBBLE_STEPS } from './bubbletex.js';

export const CELL = 12; // the screen grid's cell (px; a multiple of 2 and 3, so the half- and third-resolution blocks fill it)
const NEAR = 0.3; // nearer than this (ly) a hit is behind the camera's plane, as the map's projection has it
const MAXH = 64; // hits kept per pixel
export const SCALE0 = 4, SCALE1 = 2.2; // the cloud layers' voxels per ly (the volume repeats every 8 ly, and every 14.5)
export const CLOUD_OFF1 = [17, 5, 9]; // the second layer's offset (voxels)
export const WHITE_MIX = [0, 0.12, 0.24, 0.36]; // how far toward white the brightest levels go
export const WALL_WHITE = 0.18; // a wall is lit this much paler than a shell
export const DRIFT = [[1.0, 0.45, 0.25], [-0.55, 0.3, -0.7]]; // the layers' drift, voxels per second


// ───────── which spheres show any surface at all ─────────
// A sphere whose whole surface lies inside other spheres (the heart of a big union) can never give a visible hit, so its
// rays are not cast. The surface is covered by its neighbors' caps iff every vertex of the caps' arrangement (a point
// on this sphere and two neighbors' spheres) lies inside a third cap, and every circle with no vertex is inside one:
// an exact test over the neighbors. Cached by the sphere and its neighbors (the view moves, the spheres mostly don't).
const exposure = new Map();
const mix32 = (x, y, z, r) => { let h = 0x9e3779b9; for (const v of [x, y, z, r]) { h = Math.imul(h ^ Math.round(v * 1000), 0x85ebca6b); h ^= h >>> 15; } return h >>> 0; };
function exposed(sc, i, nbs) {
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
 * size { w, h } and the window to draw in { x0, y0, x1, y1 }. opts.max: at most this many spheres, the nearest.
 * cols: each faction's [r, g, b].
 */
export function buildScene(spheres, cols, cam, size, view, opts = {}) {
  const { C, f, r: R, u, cx, cy, foc } = cam, list = [];
  for (let k = 0; k < spheres.length; k++) {
    const s = spheres[k], mx = s.pos[0] - C[0], my = s.pos[1] - C[1], mz = s.pos[2] - C[2], rad = s.r, D2 = mx * mx + my * my + mz * mz;
    const zc = mx * f[0] + my * f[1] + mz * f[2];
    let x0 = -1e9, x1 = 1e9, y0 = -1e9, y1 = 1e9; // the silhouette's box on the screen: the tangent planes through the eye (and the up or right axis) give it exactly
    if (D2 <= rad * rad * 1.0001 || zc < rad * 1.0001) { /* the eye inside, or the sphere crossing the plane through the eye: the whole window */ } else {
      const mr = mx * R[0] + my * R[1] + mz * R[2], mu = mx * u[0] + my * u[1] + mz * u[2], kk = zc * zc - rad * rad;
      const ex = rad * Math.sqrt(Math.max(0, mr * mr + kk)), ey = rad * Math.sqrt(Math.max(0, mu * mu + kk));
      x0 = cx + (foc * (mr * zc - ex)) / kk - 1; x1 = cx + (foc * (mr * zc + ex)) / kk + 1;
      y0 = cy - (foc * (mu * zc + ey)) / kk - 1; y1 = cy - (foc * (mu * zc - ey)) / kk + 1;
    }
    if (zc < -rad) continue; // wholly behind the eye
    if (x1 < view.x0 || x0 >= view.x1 || y1 < view.y0 || y0 >= view.y1) continue;
    list.push({ k, mx, my, mz, rad, fi: s.fi, x0, x1, y0, y1, D2 });
  }
  if (opts.max && list.length > opts.max) { list.sort((p, q) => p.D2 - q.D2); list.length = opts.max; }
  const n = list.length;
  const sc = { n, cols, cam, size, view, orig: new Int32Array(n), fi: new Int32Array(n), mx: new Float64Array(n), my: new Float64Array(n), mz: new Float64Array(n), rr: new Float64Array(n), rr2: new Float64Array(n), cc: new Float64Array(n), mf: new Float64Array(n), mr: new Float64Array(n), mu: new Float64Array(n) };
  list.forEach((s, i) => {
    sc.orig[i] = s.k; sc.fi[i] = s.fi; sc.mx[i] = s.mx; sc.my[i] = s.my; sc.mz[i] = s.mz; sc.rr[i] = s.rad; sc.rr2[i] = s.rad * s.rad; sc.cc[i] = s.D2 - s.rad * s.rad;
    sc.mf[i] = s.mx * f[0] + s.my * f[1] + s.mz * f[2]; sc.mr[i] = s.mx * R[0] + s.my * R[1] + s.mz * R[2]; sc.mu[i] = s.mx * u[0] + s.my * u[1] + s.mz * u[2];
  });
  // which spheres intersect which in 3D (only they can hide or claim each other's points): a sweep along x
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => sc.mx[a] - sc.mx[b]), nbs = Array.from({ length: n }, () => []), pairs = [];
  let rmax = 0; for (let i = 0; i < n; i++) rmax = Math.max(rmax, sc.rr[i]);
  for (let a = 0; a < n; a++) {
    const i = order[a];
    for (let b = a + 1; b < n; b++) {
      const j = order[b], dx = sc.mx[j] - sc.mx[i];
      if (dx > sc.rr[i] + rmax) break;
      const dy = sc.my[j] - sc.my[i], dz = sc.mz[j] - sc.mz[i], rs = sc.rr[i] + sc.rr[j];
      if (dx * dx + dy * dy + dz * dz >= rs * rs) continue;
      nbs[i].push(j); nbs[j].push(i);
      if (sc.fi[i] !== sc.fi[j]) pairs.push(i < j ? [i, j] : [j, i]);
    }
  }
  sc.nbS = new Int32Array(n + 1); sc.nb = new Int32Array(nbs.reduce((s, l) => s + l.length, 0));
  for (let i = 0, q = 0; i < n; i++) { // (each one's neighbors, the deepest overlap first: the likeliest to hold a hit, so a rejected hit is rejected early)
    sc.nbS[i] = q;
    const depth = (j) => sc.rr[j] - Math.hypot(sc.mx[j] - sc.mx[i], sc.my[j] - sc.my[i], sc.mz[j] - sc.mz[i]);
    for (const j of nbs[i].sort((a, b) => depth(b) - depth(a))) sc.nb[q++] = j;
    sc.nbS[i + 1] = q;
  }
  // the radical planes of the factions' contacts: p . n = k (eye-relative), a wall where it passes through the lens
  const wl = [];
  for (const [i, j] of pairs) {
    const nx = sc.mx[j] - sc.mx[i], ny = sc.my[j] - sc.my[i], nz = sc.mz[j] - sc.mz[i], nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-9) continue;
    const k = (sc.mx[j] ** 2 + sc.my[j] ** 2 + sc.mz[j] ** 2 - sc.mx[i] ** 2 - sc.my[i] ** 2 - sc.mz[i] ** 2 - sc.rr2[j] + sc.rr2[i]) / 2;
    const s = (k - (nx * sc.mx[i] + ny * sc.my[i] + nz * sc.mz[i])) / nl, pm = s * s - sc.rr2[i]; // (the power distance's least on the plane: where the lens is deepest)
    if (pm >= 0) continue; // the spheres' contact is no lens
    wl.push({ i, j, nx, ny, nz, k, pm });
  }
  const nw = wl.length;
  sc.nw = nw; sc.wi = new Int32Array(nw); sc.wj = new Int32Array(nw); sc.wk = new Float64Array(nw); sc.wpm = new Float64Array(nw);
  sc.wnx = new Float64Array(nw); sc.wny = new Float64Array(nw); sc.wnz = new Float64Array(nw); sc.wnf = new Float64Array(nw); sc.wnr = new Float64Array(nw); sc.wnu = new Float64Array(nw); sc.wcol = new Float32Array(nw * 12);
  wl.forEach((w, q) => {
    sc.wnx[q] = w.nx; sc.wny[q] = w.ny; sc.wnz[q] = w.nz; sc.wi[q] = w.i; sc.wj[q] = w.j; sc.wk[q] = w.k; sc.wpm[q] = w.pm;
    sc.wnf[q] = w.nx * f[0] + w.ny * f[1] + w.nz * f[2]; sc.wnr[q] = w.nx * R[0] + w.ny * R[1] + w.nz * R[2]; sc.wnu[q] = w.nx * u[0] + w.ny * u[1] + w.nz * u[2];
    const a = cols[sc.fi[w.i]], b = cols[sc.fi[w.j]];
    for (let l = 0; l < 4; l++) for (let c = 0; c < 3; c++) { const m = (a[c] + b[c]) / 2, wm = WHITE_MIX[l] + WALL_WHITE; sc.wcol[q * 12 + l * 3 + c] = m + (255 - m) * wm; } // (the wall: both colors, lit paler)
  });
  sc.rgb = new Float32Array(cols.length * 12);
  cols.forEach((c, fi) => { for (let l = 0; l < 4; l++) for (let k = 0; k < 3; k++) sc.rgb[fi * 12 + l * 3 + k] = c[k] + (255 - c[k]) * WHITE_MIX[l]; });
  // (which spheres show surface at all: not those buried in the union)
  const live = new Uint8Array(n), hs = new Uint32Array(n);
  for (let i = 0; i < n; i++) hs[i] = mix32(sc.mx[i] + C[0], sc.my[i] + C[1], sc.mz[i] + C[2], sc.rr[i]);
  for (let i = 0; i < n; i++) {
    if (opts.noCull) { live[i] = 1; continue; }
    let sig = hs[i]; for (let q = sc.nbS[i]; q < sc.nbS[i + 1]; q++) sig = (sig + Math.imul(hs[sc.nb[q]], 2654435761)) >>> 0;
    const key = hs[i], hit = exposure.get(key);
    if (hit && hit.sig === sig) { live[i] = hit.on; continue; }
    live[i] = exposed(sc, i, Array.from(sc.nb.subarray(sc.nbS[i], sc.nbS[i + 1]))) ? 1 : 0;
    if (exposure.size > 20000) exposure.clear();
    exposure.set(key, { sig, on: live[i] });
  }
  sc.live = live;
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
  [sc.sStart, sc.sList] = bin(n, (i) => list[i], (i) => live[i]);
  [sc.wStart, sc.wList] = bin(nw, (q) => (area(list[sc.wi[q]]) <= area(list[sc.wj[q]]) ? list[sc.wi[q]] : list[sc.wj[q]]));
  sc.ht = new Float64Array(MAXH); sc.hk = new Int8Array(MAXH); sc.hi = new Int32Array(MAXH); sc.hv = new Float64Array(MAXH);
  return sc;
}

/** Casts the ray (sx, sy: the screen's offsets over the focal length) through one cell's candidates; the kept hits, sorted by depth, are in sc.ht/hk/hi/hv; returns how many. */
function trace(sc, cell, sx, sy, dx, dy, dz) {
  const { sStart, sList, wStart, wList, mf, mr, mu, cc, rr2, mx, my, mz, nbS, nb, ht, hk, hi, hv } = sc, a = 1 + sx * sx + sy * sy;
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
      if (ok && nh < MAXH) { ht[nh] = t; hk[nh] = 0; hi[nh] = i; hv[nh] = disc / (rr2[i] * a); nh++; }
    }
  }
  for (let e = wStart[cell], e1 = wStart[cell + 1]; e < e1; e++) {
    const w = wList[e], dn = sc.wnf[w] + sx * sc.wnr[w] - sy * sc.wnu[w];
    if (dn > -1e-12 && dn < 1e-12) continue;
    const t = sc.wk[w] / dn;
    if (t < NEAR) continue;
    const i = sc.wi[w], j = sc.wj[w], px = t * dx, py = t * dy, pz = t * dz;
    let ex = px - mx[i], ey = py - my[i], ez = pz - mz[i];
    const pw = ex * ex + ey * ey + ez * ez - rr2[i];
    if (pw >= 0) continue; // outside the lens
    let ok = true;
    for (let o = i, pass = 0; pass < 2 && ok; o = j, pass++) for (let q = nbS[o], q1 = nbS[o + 1]; q < q1; q++) {
      const m = nb[q];
      if (m === i || m === j) continue;
      ex = px - mx[m]; ey = py - my[m]; ez = pz - mz[m];
      if (ex * ex + ey * ey + ez * ez - rr2[m] < pw) { ok = false; break; } // (a third bubble's cell holds it)
    }
    if (ok && nh < MAXH) { ht[nh] = t; hk[nh] = 1; hi[nh] = w; hv[nh] = Math.max(0, Math.min(1, pw / sc.wpm[w])); nh++; }
  }
  for (let p = 1; p < nh; p++) { // (insertion sort, front to back)
    const t = ht[p], k = hk[p], i = hi[p], v = hv[p];
    let q = p - 1;
    while (q >= 0 && ht[q] > t) { ht[q + 1] = ht[q]; hk[q + 1] = hk[q]; hi[q + 1] = hi[q]; hv[q + 1] = hv[q]; q--; }
    ht[q + 1] = t; hk[q + 1] = k; hi[q + 1] = i; hv[q + 1] = v;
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

/**
 * Draws the scene into out (RGBA bytes, size.w x size.h; the pixels of the view window, transparent where no bubble).
 * t: seconds (the clouds drift). step 2 (or 3) casts one ray per 2x2 (3x3) block and repeats it: nearest-neighbor, a
 * quarter (a ninth) of the work.
 */
export function renderScene(sc, t, out, step = 1) {
  const { cam, size, view } = sc, W = size.w, vol = cloudVolume(), { f, r: R, u, cx, cy, foc } = cam, off = step / 2;
  for (let y = view.y0; y < view.y1; y++) for (let x = view.x0; x < view.x1; x++) out[(y * W + x) * 4 + 3] = 0;
  if (!sc.n) return out;
  for (let gy = 0; gy < sc.gh; gy++) for (let gx = 0; gx < sc.gw; gx++) {
    const cell = gy * sc.gw + gx;
    if (sc.sStart[cell] === sc.sStart[cell + 1]) continue;
    const x0 = view.x0 + gx * sc.cell, x1 = Math.min(view.x1, x0 + sc.cell), y0 = view.y0 + gy * sc.cell, y1 = Math.min(view.y1, y0 + sc.cell);
    for (let y = y0; y < y1; y += step) {
      const sy = (y + off - cy) / foc;
      for (let x = x0; x < x1; x += step) {
        const sx = (x + off - cx) / foc, dx = f[0] + sx * R[0] - sy * u[0], dy = f[1] + sx * R[1] - sy * u[1], dz = f[2] + sx * R[2] - sy * u[2];
        const j = (y * W + x) * 4;
        shade(sc, trace(sc, cell, sx, sy, dx, dy, dz), dx, dy, dz, t, vol, out, j);
        if (step > 1) for (let yy = y; yy < Math.min(y1, y + step); yy++) for (let xx = x; xx < Math.min(x1, x + step); xx++) { if (xx === x && yy === y) continue; const jj = (yy * W + xx) * 4; out[jj] = out[j]; out[jj + 1] = out[j + 1]; out[jj + 2] = out[j + 2]; out[jj + 3] = out[j + 3]; }
      }
    }
  }
  return out;
}

/**
 * The ray step for the next picture, from how long the last one took (ms) at this step: coarser (up to 3) when over the
 * budget, finer again when the finer step would still fit well inside it (it costs about step^2 as much).
 */
export function nextStep(step, ms, budget = BUBBLE_MS) {
  if (ms > budget && step < 3) return step + 1;
  if (step > 1 && ms * (step / (step - 1)) ** 2 < 0.85 * budget) return step - 1;
  return step;
}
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
 * `time`), alpha (the layer's, quantized) }].
 */
export function hitsAt(sc, x, y, time = 0) {
  const { cam, view } = sc, { f, r: R, u, cx, cy, foc, C } = cam;
  if (!sc.n || x < view.x0 || x >= view.x1 || y < view.y0 || y >= view.y1) return [];
  const cell = Math.floor((y - view.y0) / sc.cell) * sc.gw + Math.floor((x - view.x0) / sc.cell), sx = (x + 0.5 - cx) / foc, sy = (y + 0.5 - cy) / foc;
  const dx = f[0] + sx * R[0] - sy * u[0], dy = f[1] + sx * R[1] - sy * u[1], dz = f[2] + sx * R[2] - sy * u[2], nh = trace(sc, cell, sx, sy, dx, dy, dz), out = [];
  for (let q = 0; q < nh; q++) {
    const t = sc.ht[q], p = [C[0] + t * dx, C[1] + t * dy, C[2] + t * dz], cloud = bubbleCloud(p, time), wall = sc.hk[q] === 1;
    const alpha = Math.max(1, Math.round((wall ? wallAlpha(sc.hv[q], cloud) : shellAlpha(sc.hv[q], cloud)) * BUBBLE_STEPS)) / BUBBLE_STEPS;
    out.push(wall ? { t, kind: 'wall', sphere: [sc.orig[sc.wi[sc.hi[q]]], sc.orig[sc.wj[sc.hi[q]]]], p, cloud, alpha } : { t, kind: 'shell', sphere: sc.orig[sc.hi[q]], p, cloud, alpha });
  }
  return out;
}
