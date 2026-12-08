// A part's mesh: { vertices: [[x, y, z]], faces: [{ loop: [vertex indices], finish }] }. Each face is a planar
// polygon, its loop counterclockwise seen from outside (its normal by the right-hand rule points out), so a closed
// part has a positive volume. Here: a face's normal, center, area and flatness; the edges and whether the mesh is
// closed; its volume and bounds; welding and tidying; triangles and convex pieces (the game draws convex
// polygons); checking a mesh is sound. Pure: no DOM.
import { sub, add, scale, dot, cross, len, norm, dist, m4Point, m4Det } from './vec.js';

export const EPS = 1e-9;

/** A face's normal by Newell's method (sound for concave loops), unit length; [0, 0, 0] for a face with no area. */
export function faceNormal(vs, loop) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = vs[loop[i]], b = vs[loop[(i + 1) % loop.length]];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return norm([x, y, z]);
}
export function faceArea(vs, loop) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = vs[loop[i]], b = vs[loop[(i + 1) % loop.length]];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return Math.hypot(x, y, z) / 2;
}
export function faceCenter(vs, loop) {
  const c = [0, 0, 0];
  for (const i of loop) { c[0] += vs[i][0]; c[1] += vs[i][1]; c[2] += vs[i][2]; }
  return scale(c, 1 / loop.length);
}
/** How far the face's farthest corner stands off its plane (0 for a flat face). */
export function facePlanarity(vs, loop) {
  const n = faceNormal(vs, loop), c = faceCenter(vs, loop);
  return Math.max(...loop.map((i) => Math.abs(dot(sub(vs[i], c), n))));
}
/** Every edge once: { a, b (a < b), faces: [face indices], uses: [{ face, from, to }] }. */
export function meshEdges(mesh) {
  const map = new Map();
  mesh.faces.forEach((f, fi) => f.loop.forEach((from, k) => {
    const to = f.loop[(k + 1) % f.loop.length], a = Math.min(from, to), b = Math.max(from, to), key = a + ',' + b;
    let e = map.get(key);
    if (!e) map.set(key, (e = { a, b, faces: [], uses: [] }));
    e.faces.push(fi);
    e.uses.push({ face: fi, from, to });
  }));
  return [...map.values()];
}
export const edgeKey = (a, b) => (a < b ? a + ',' + b : b + ',' + a);
/** Closed: every edge between exactly two faces, run once each way (a sound, consistently wound shell). */
export function isClosed(mesh) {
  return meshEdges(mesh).every((e) => e.uses.length === 2 && e.uses[0].from === e.uses[1].to);
}
/** The volume a closed mesh holds (negative when it's wound inside out). */
export function meshVolume(mesh) {
  const vs = mesh.vertices;
  let v = 0;
  for (const f of mesh.faces) {
    const o = vs[f.loop[0]];
    for (let i = 1; i + 1 < f.loop.length; i++) v += dot(o, cross(vs[f.loop[i]], vs[f.loop[i + 1]]));
  }
  return v / 6;
}
export function meshArea(mesh) { return mesh.faces.reduce((s, f) => s + faceArea(mesh.vertices, f.loop), 0); }
export function meshBounds(mesh) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of mesh.vertices) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  return { min: lo, max: hi };
}
export function meshSize(mesh) {
  const b = meshBounds(mesh);
  return Math.max(1e-9, ...sub(b.max, b.min));
}
/** The corners kept clean of float noise below a nanometer (6.1e-17 → 0), the faces as they are. */
export const tidyMesh = (mesh) => ({ vertices: mesh.vertices.map((p) => p.map((v) => { const r = Math.round(v * 1e9) / 1e9; return r === 0 ? 0 : r; })), faces: mesh.faces });
export const cloneMesh = (mesh) => ({ vertices: mesh.vertices.map((p) => [...p]), faces: mesh.faces.map((f) => ({ ...f, loop: [...f.loop] })) });
/** Every face turned the other way. */
export const flipMesh = (mesh) => ({ vertices: mesh.vertices.map((p) => [...p]), faces: mesh.faces.map((f) => ({ ...f, loop: [...f.loop].reverse() })) });
/** The mesh through a matrix (faces turned back when the matrix mirrors, so they still face out). */
export function transformMesh(mesh, m) {
  const flip = m4Det(m) < 0;
  return { vertices: mesh.vertices.map((p) => m4Point(m, p)), faces: mesh.faces.map((f) => ({ ...f, loop: flip ? [...f.loop].reverse() : [...f.loop] })) };
}

/**
 * Tidied: corners closer than `eps` welded, a corner repeated in a row dropped, faces left with under three corners or
 * no area dropped, corners no face uses dropped; with `dissolve`, a corner only two faces share, in line with its
 * neighbors in both, taken out of both.
 */
export function cleanMesh(mesh, { eps = 1e-7, dissolve = false } = {}) {
  const map = new Map(), verts = [], remap = [];
  const q = (v) => Math.round(v / eps);
  mesh.vertices.forEach((p, i) => {
    // weld by a grid, looking in the neighboring cells so two points either side of a cell wall still meet
    const k = [q(p[0]), q(p[1]), q(p[2])];
    let hit = -1;
    for (let dx = -1; dx <= 1 && hit < 0; dx++) for (let dy = -1; dy <= 1 && hit < 0; dy++) for (let dz = -1; dz <= 1 && hit < 0; dz++) {
      const c = map.get((k[0] + dx) + ',' + (k[1] + dy) + ',' + (k[2] + dz));
      if (c !== undefined && dist(verts[c], p) <= eps) hit = c;
    }
    if (hit < 0) { hit = verts.length; verts.push([...p]); map.set(k.join(','), hit); }
    remap[i] = hit;
  });
  let faces = [];
  for (const f of mesh.faces) {
    let loop = f.loop.map((i) => remap[i]).filter((v, k, a) => v !== a[(k + 1) % a.length]);
    if (loop.length < 3 || new Set(loop).size !== loop.length) {
      // a loop that touches itself: keep it only if dropping the repeats leaves a sound polygon
      loop = loop.filter((v, k) => loop.indexOf(v) === k);
      if (loop.length < 3) continue;
    }
    if (faceArea(verts, loop) <= eps * eps) continue;
    faces.push({ ...f, loop });
  }
  if (dissolve) faces = dissolveInline(verts, faces, eps);
  return compact({ vertices: verts, faces });
}
/** Corners no face uses taken out, the rest renumbered in order. */
export function compact(mesh) {
  const used = new Map(), vertices = [];
  const faces = mesh.faces.map((f) => ({ ...f, loop: f.loop.map((i) => { if (!used.has(i)) { used.set(i, vertices.length); vertices.push(mesh.vertices[i]); } return used.get(i); }) }));
  return { vertices, faces };
}
function dissolveInline(vs, faces, eps) {
  for (let pass = 0; pass < 4; pass++) {
    const uses = new Map();
    faces.forEach((f, fi) => f.loop.forEach((v) => { if (!uses.has(v)) uses.set(v, []); uses.get(v).push(fi); }));
    let changed = false;
    for (const [v, fs] of uses) {
      if (fs.length !== 2) continue;
      const inline = fs.every((fi) => {
        const l = faces[fi].loop, k = l.indexOf(v), a = vs[l[(k + l.length - 1) % l.length]], b = vs[l[(k + 1) % l.length]];
        return l.length > 3 && len(cross(sub(vs[v], a), sub(b, vs[v]))) <= eps * Math.max(1, dist(a, b));
      });
      if (!inline) continue;
      for (const fi of fs) faces[fi] = { ...faces[fi], loop: faces[fi].loop.filter((x) => x !== v) };
      changed = true;
    }
    if (!changed) break;
  }
  return faces;
}

/** Whether a closed mesh is convex: every corner on or behind every face's plane. */
export function isConvexMesh(mesh, eps = 1e-9) {
  const vs = mesh.vertices;
  return mesh.faces.every((f) => {
    const n = faceNormal(vs, f.loop), c = dot(n, faceCenter(vs, f.loop));
    return vs.every((p) => dot(n, p) - c <= eps);
  });
}
/**
 * Faces lying flat with each other (the same plane, the same finish, side by side) merged into one, while the
 * merged face stays a simple polygon. Corners keep their numbers; each face lists the faces it was made of (`srcs`).
 */
export function mergeCoplanar(mesh, { eps = 1e-9 } = {}) {
  const vs = mesh.vertices;
  const faces = mesh.faces.map((f, i) => ({ ...f, loop: [...f.loop], srcs: f.srcs ? [...f.srcs] : [i] }));
  const plane = (f) => { const n = faceNormal(vs, f.loop); return { n, c: dot(n, faceCenter(vs, f.loop)) }; };
  let planes = faces.map(plane), merged = true;
  while (merged) {
    merged = false;
    const owner = new Map();
    faces.forEach((f, i) => f.loop.forEach((a, k) => owner.set(a + '>' + f.loop[(k + 1) % f.loop.length], i)));
    search: for (let i = 0; i < faces.length; i++) {
      const L = faces[i].loop;
      for (let k = 0; k < L.length; k++) {
        const j = owner.get(L[(k + 1) % L.length] + '>' + L[k]);
        if (j === undefined || j === i || faces[j].finish !== faces[i].finish) continue;
        if (dot(planes[i].n, planes[j].n) < 1 - 1e-12 || Math.abs(planes[i].c - planes[j].c) > eps) continue;
        const loop = unspike(mergeAlong(L, faces[j].loop));
        if (!loop || new Set(loop).size !== loop.length || loop.length < 3 || selfIntersects(faceTo2D(vs, loop).pts)) continue;
        faces[i] = { ...faces[i], loop, srcs: [...faces[i].srcs, ...faces[j].srcs] };
        faces.splice(j, 1);
        planes = faces.map(plane);
        merged = true;
        break search;
      }
    }
  }
  return { vertices: vs, faces };
}
/** A loop with its there-and-back runs (... a, b, a ..., left where two merged faces shared several sides) taken out. */
function unspike(loop) {
  if (!loop) return null;
  const l = [...loop];
  let changed = true;
  while (changed && l.length >= 3) {
    changed = false;
    for (let k = 0; k < l.length; k++) {
      const a = l[(k + l.length - 1) % l.length], c = l[(k + 1) % l.length];
      if (a === c) { l.splice(k, 1); l.splice(k % l.length, 1); changed = true; break; }
    }
  }
  return l;
}
/** A face laid flat in its own plane: [[u, v]] per corner, and the frame it was laid in. */
export function faceTo2D(vs, loop, n = faceNormal(vs, loop)) {
  const o = vs[loop[0]];
  const ax = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = norm(cross(ax, n)), v = cross(n, u);
  return { pts: loop.map((i) => { const d = sub(vs[i], o); return [dot(d, u), dot(d, v)]; }), o, u, v, n };
}
const area2 = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Whether a face is convex (every turn the same way, collinear corners allowed). */
export function isConvexFace(vs, loop) {
  const { pts } = faceTo2D(vs, loop);
  const s = Math.sign(area2(pts)), tol = 1e-12 * Math.max(1, ...pts.map((p) => Math.abs(p[0]) + Math.abs(p[1]))) ** 2;
  for (let i = 0; i < pts.length; i++) if (orient(pts[i], pts[(i + 1) % pts.length], pts[(i + 2) % pts.length]) * s < -tol) return false;
  return true;
}
/** A polygon's triangles by ear clipping: [[i, j, k]] of the loop's own vertex indices, wound as the loop. */
export function triangulateFace(vs, loop) {
  if (loop.length === 3) return [[...loop]];
  const { pts } = faceTo2D(vs, loop);
  const s = Math.sign(area2(pts)) || 1;
  const idx = loop.map((_, k) => k), out = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
      const a = pts[i0], b = pts[i1], c = pts[i2];
      if (orient(a, b, c) * s <= 1e-14) continue; // a reflex (or flat) corner is no ear
      const inside = idx.some((j) => j !== i0 && j !== i1 && j !== i2 && inTri(pts[j], a, b, c, s));
      if (inside) continue;
      out.push([loop[i0], loop[i1], loop[i2]]);
      idx.splice(k, 1);
      cut = true;
      break;
    }
    if (!cut) {
      // nothing left that's a clean ear (collinear runs): drop the flattest corner and go on
      let best = 0, bv = Infinity;
      for (let k = 0; k < idx.length; k++) {
        const a = pts[idx[(k + idx.length - 1) % idx.length]], b = pts[idx[k]], c = pts[idx[(k + 1) % idx.length]];
        const v = Math.abs(orient(a, b, c));
        if (v < bv) { bv = v; best = k; }
      }
      const i0 = idx[(best + idx.length - 1) % idx.length], i1 = idx[best], i2 = idx[(best + 1) % idx.length];
      if (bv > 1e-14) out.push([loop[i0], loop[i1], loop[i2]]);
      idx.splice(best, 1);
    }
  }
  if (idx.length === 3) out.push(idx.map((k) => loop[k]));
  return out;
}
function inTri(p, a, b, c, s) {
  const d1 = orient(a, b, p) * s, d2 = orient(b, c, p) * s, d3 = orient(c, a, p) * s;
  return d1 >= -1e-14 && d2 >= -1e-14 && d3 >= -1e-14;
}
/** A face as convex polygons (itself when it's convex): its triangles merged back two by two while they stay convex. */
export function convexPieces(vs, loop) {
  if (isConvexFace(vs, loop)) return [[...loop]];
  let polys = triangulateFace(vs, loop);
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < polys.length; i++) for (let j = i + 1; j < polys.length; j++) {
      const m = mergeAlong(polys[i], polys[j]);
      if (m && isConvexFace(vs, m)) { polys[i] = m; polys.splice(j, 1); merged = true; break outer; }
    }
  }
  return polys;
}
function mergeAlong(p, q) {
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], j = q.indexOf(b);
    if (j >= 0 && q[(j + 1) % q.length] === a) {
      // p runs a→b, q runs b→a: splice q's other corners in between
      const rest = [];
      for (let k = 2; k < q.length; k++) rest.push(q[(j + k) % q.length]);
      return [...p.slice(0, i + 1), ...rest, ...p.slice(i + 1)];
    }
  }
  return null;
}
/** Whether a polygon in a plane crosses itself (its sides meeting anywhere but at their shared corners). */
export function selfIntersects(pts2) {
  const n = pts2.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j === i + 1 || (i === 0 && j === n - 1)) continue;
    if (segCross(pts2[i], pts2[(i + 1) % n], pts2[j], pts2[(j + 1) % n])) return true;
  }
  return false;
}
function segCross(a, b, c, d) {
  const d1 = orient(c, d, a), d2 = orient(c, d, b), d3 = orient(a, b, c), d4 = orient(a, b, d), t = 1e-15;
  if (((d1 > t && d2 < -t) || (d1 < -t && d2 > t)) && ((d3 > t && d4 < -t) || (d3 < -t && d4 > t))) return true;
  const on = (p, q, r) => Math.min(p[0], q[0]) - t <= r[0] && r[0] <= Math.max(p[0], q[0]) + t && Math.min(p[1], q[1]) - t <= r[1] && r[1] <= Math.max(p[1], q[1]) + t;
  if (Math.abs(d1) <= t && on(c, d, a)) return true;
  if (Math.abs(d2) <= t && on(c, d, b)) return true;
  if (Math.abs(d3) <= t && on(a, b, c)) return true;
  if (Math.abs(d4) <= t && on(a, b, d)) return true;
  return false;
}

/**
 * What's wrong with a mesh, if anything: { ok, problems: [text] }. Always: indices in range, three or more distinct
 * corners a face, an area, flat (within `tolerance`, by default a millionth of its size), not crossing itself. With
 * `closed`: every edge between two faces run once each way, and a positive volume (faces outward).
 */
export function validateMesh(mesh, { closed = false, tolerance = null } = {}) {
  const problems = [];
  if (!mesh || !Array.isArray(mesh.vertices) || !Array.isArray(mesh.faces)) return { ok: false, problems: ['not a mesh'] };
  const vs = mesh.vertices;
  if (vs.some((p) => !Array.isArray(p) || p.length !== 3 || p.some((v) => !Number.isFinite(v)))) problems.push('a vertex that is not three numbers');
  const tol = tolerance ?? Math.max(1e-9, 1e-6 * meshSize(mesh));
  mesh.faces.forEach((f, fi) => {
    if (!f || !Array.isArray(f.loop)) { problems.push(`face ${fi}: no loop`); return; }
    if (f.loop.some((i) => !Number.isInteger(i) || i < 0 || i >= vs.length)) { problems.push(`face ${fi}: a corner out of range`); return; }
    if (f.loop.length < 3) { problems.push(`face ${fi}: under three corners`); return; }
    if (new Set(f.loop).size !== f.loop.length) problems.push(`face ${fi}: a corner used twice`);
    if (faceArea(vs, f.loop) <= tol * tol) { problems.push(`face ${fi}: no area`); return; }
    const off = facePlanarity(vs, f.loop);
    if (off > tol) problems.push(`face ${fi}: not flat (${off.toExponential(2)} m off its plane)`);
    else if (f.loop.length > 3 && selfIntersects(faceTo2D(vs, f.loop).pts)) problems.push(`face ${fi}: crosses itself`);
  });
  if (closed && !problems.length) {
    const bad = meshEdges(mesh).filter((e) => e.uses.length !== 2 || e.uses[0].from !== e.uses[1].to);
    if (bad.length) problems.push(`not closed: ${bad.length} edge(s) open, shared by more than two faces, or wound the same way twice`);
    else if (meshVolume(mesh) <= 0) problems.push('wound inside out (a negative volume)');
  }
  return { ok: !problems.length, problems };
}

/** Where a ray meets a face, if it does: the distance along the (unit) ray. */
export function rayFace(origin, dir, vs, loop) {
  const n = faceNormal(vs, loop), den = dot(n, dir);
  if (Math.abs(den) < 1e-12) return null;
  const t = dot(n, sub(vs[loop[0]], origin)) / den;
  if (t < 0) return null;
  const p = add(origin, scale(dir, t));
  for (const [a, b, c] of triangulateFace(vs, loop)) {
    const A = vs[a], B = vs[b], C = vs[c];
    const w0 = dot(n, cross(sub(B, A), sub(p, A))), w1 = dot(n, cross(sub(C, B), sub(p, B))), w2 = dot(n, cross(sub(A, C), sub(p, C)));
    if ((w0 >= -1e-12 && w1 >= -1e-12 && w2 >= -1e-12) || (w0 <= 1e-12 && w1 <= 1e-12 && w2 <= 1e-12)) return { t, point: p, normal: n };
  }
  return null;
}
/** The nearest a ray (unit dir) passes to a segment: { distance, t (along the ray), point (on the segment) }. */
export function raySegment(origin, dir, a, b) {
  const u = sub(b, a), w0 = sub(origin, a);
  const A = dot(dir, dir), B = dot(dir, u), C = dot(u, u), D = dot(dir, w0), E = dot(u, w0);
  const den = A * C - B * B;
  let s = den > 1e-14 ? (B * E - C * D) / den : 0, t = den > 1e-14 ? (A * E - B * D) / den : (C > 0 ? E / C : 0);
  t = Math.max(0, Math.min(1, t));
  s = Math.max(0, (dot(dir, add(a, scale(u, t))) - dot(dir, origin)) / A);
  const p = add(origin, scale(dir, s)), q = add(a, scale(u, t));
  return { distance: dist(p, q), t: s, point: q };
}
