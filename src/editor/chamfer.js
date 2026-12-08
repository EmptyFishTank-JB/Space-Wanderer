// A chamfer: chosen edges of a part (or all its edges) beveled by a distance, each by a cutting plane through the
// points that far from the edge across each of its two faces (so a square edge loses a right triangle d by d, and the
// new face leans evenly between the old two). The planes are all taken from the part as it was, then cut one by one.
//
// On a convex part each plane cuts away everything beyond it: the result is exactly the part with every plane's far
// side cut off, whatever order they're cut in. On any other part (its faces lying flat with each other merged first,
// so a bent sweep's corners are corners of three faces) each cut stays round its own edge. Where both ends of the edge
// are corners of three faces, each end is moved to where the plane meets the two other edges at that corner: along
// them on a convex corner, along their continuation at a corner turning inward (an L-shaped section's inner corner),
// where the third face then grows to close the cut. Elsewhere the cut takes away what lies beyond its plane round the
// edge's own two ends and closes the opening with one new face.
//
// What can't be done cleanly is refused with the reason, and nothing changes: an edge that is concave or flat, a cut
// that would run past its ends into the rest of the part, split a face in two, make a face cross itself, or take a
// whole face away. Pure: no DOM.
import { sub, add, scale, dot, cross, len, norm, dist } from './vec.js';
import { meshEdges, edgeKey, isClosed, isConvexMesh, mergeCoplanar, faceNormal, faceArea, meshSize, cleanMesh, validateMesh, faceTo2D, selfIntersects, tidyMesh } from './mesh.js';

const refuse = (reason) => ({ ok: false, reason });
const PAST = 'the cut would run past its ends (into a corner turning inward, or across a face narrower than the distance)';

/**
 * chamfer(mesh, { edges: 'all' | [[a, b]], distance, finish }) → { ok: true, mesh, chamfered, skipped: [{ edge, reason }] }
 * or { ok: false, reason }. With 'all', every edge that can be cut is cut and the rest are listed in `skipped` (concave
 * edges among them); with chosen edges, one that can't be cut refuses the whole chamfer. The new faces take the finish
 * of the first face of their edge, or `finish`.
 */
export function chamfer(mesh, { edges = 'all', distance, finish = null } = {}) {
  if (!(distance > 0) || !Number.isFinite(distance)) return refuse('the distance must be a number more than zero');
  if (!mesh || !mesh.faces || !mesh.faces.length) return refuse('the part has no faces');
  if (!isClosed(mesh)) return refuse("the part isn't closed (an open edge, or one shared by more than two faces): a chamfer needs a closed part");
  const eps = 1e-9 * Math.max(1, meshSize(mesh));
  const list = meshEdges(mesh), byKey = new Map(list.map((e) => [edgeKey(e.a, e.b), e]));
  const all = edges === 'all';
  if (!all && (!Array.isArray(edges) || !edges.length)) return refuse('no edges chosen');
  const wanted = all ? list : edges.map(([a, b]) => byKey.get(edgeKey(a, b)) || { a, b, missing: true });
  const cuts = [], skipped = [];
  for (const e of wanted) {
    const r = cutOf(mesh, e, distance, eps);
    if (r.reason) {
      if (all) skipped.push({ edge: [e.a, e.b], reason: r.reason });
      else return refuse(`edge ${e.a}-${e.b}: ${r.reason}`);
    } else cuts.push({ ...r, finish: finish ?? r.finish });
  }
  if (!cuts.length) return refuse(all ? 'no convex edge to chamfer' : 'nothing to chamfer');
  const convex = isConvexMesh(mesh, eps * 10);
  // each face of the work knows which faces of the part it is (several, where flat ones were merged)
  const start = convex ? { vertices: mesh.vertices, faces: mesh.faces.map((f, i) => ({ ...f, srcs: [i] })) } : mergeCoplanar(mesh, { eps });
  let work = { vertices: start.vertices.map((p) => [...p]), orig: start.vertices.map((_, i) => i), faces: start.faces.map((f) => ({ ...f, loop: [...f.loop] })) };
  let done = 0;
  for (const cut of cuts) {
    let r;
    if (convex) r = clip(work, cut, eps, { whole: true });
    else { r = corners(work, cut, eps); if (r.fallback) r = clip(work, cut, eps); }
    if (r.reason) {
      if (all) { skipped.push({ edge: cut.edge, reason: r.reason }); continue; }
      return refuse(`edge ${cut.edge.join('-')}: ${r.reason}`);
    }
    if (r.work !== work) done++;
    work = weld(r.work, eps);
  }
  const kept = new Set(work.faces.flatMap((f) => f.srcs));
  const gone = mesh.faces.findIndex((_, i) => !kept.has(i));
  if (gone >= 0) return refuse(`the distance is too large: face ${gone} would be cut away entirely`);
  const out = tidyMesh(cleanMesh({ vertices: work.vertices, faces: work.faces.map(({ srcs, ...f }) => f) }, { eps, dissolve: true }));
  const check = validateMesh(out, { closed: true });
  if (!check.ok) return refuse(`the result would not be sound (${check.problems[0]})`);
  return { ok: true, mesh: out, chamfered: done, skipped };
}

/** The cutting plane of an edge: { edge, f1, f2, n (out of the part), c (n·x = c on it), line, finish } or { reason }. */
function cutOf(mesh, e, d, eps) {
  if (e.missing) return { reason: 'there is no such edge' };
  if (e.uses.length !== 2) return { reason: 'it is not between two faces' };
  const vs = mesh.vertices, [u1, u2] = e.uses, f1 = mesh.faces[u1.face], f2 = mesh.faces[u2.face];
  const n1 = faceNormal(vs, f1.loop), n2 = faceNormal(vs, f2.loop);
  if (dot(n1, n2) > 1 - 1e-7) return { reason: 'the faces either side of it are flat with each other (there is no edge to cut)' };
  const sum = add(n1, n2);
  if (len(sum) < 1e-6) return { reason: 'its two faces fold back onto each other' };
  // convex: the second face's far corners lie under the first face's plane
  const va = vs[e.a];
  let far = 0;
  for (const i of f2.loop) { const s = dot(n1, sub(vs[i], va)); if (Math.abs(s) > Math.abs(far)) far = s; }
  if (far > eps) return { reason: 'it is a concave (inward) edge' };
  // into the first face, square to the edge (a face's inside is on the left of its edges, seen from outside)
  const w1 = norm(cross(n1, sub(vs[u1.to], vs[u1.from])));
  const n = norm(sum), c = dot(n, add(va, scale(w1, d)));
  return { edge: [e.a, e.b], f1: u1.face, f2: u2.face, n, c, line: [vs[e.a], vs[e.b]], finish: f1.finish };
}

const offLine = (p, [a, b]) => len(cross(sub(p, a), norm(sub(b, a))));

/**
 * The cut by moving the edge's two ends, each a corner of three faces. { work } (unchanged when the edge is gone
 * already), { reason }, or { fallback } when it isn't that kind of edge.
 */
function corners(work, cut, eps) {
  const { vertices: vs, faces } = work;
  const i1 = faces.findIndex((f) => f.srcs.includes(cut.f1)), i2 = faces.findIndex((f) => f.srcs.includes(cut.f2));
  if (i1 < 0 || i2 < 0) return { work };
  const L1 = faces[i1].loop, L2 = faces[i2].loop, tol = eps * 1000;
  // the edge as it is now: run one way round the first face, the other round the second, on the original line
  let from = -1, to = -1;
  for (let k = 0; k < L1.length; k++) {
    const a = L1[k], b = L1[(k + 1) % L1.length], j = L2.indexOf(b);
    if (j >= 0 && L2[(j + 1) % L2.length] === a && offLine(vs[a], cut.line) < tol && offLine(vs[b], cut.line) < tol) { from = a; to = b; break; }
  }
  if (from < 0) return { work }; // cut away already
  const s = (p) => dot(cut.n, p) - cut.c;
  if (s(vs[from]) <= eps && s(vs[to]) <= eps) return { work };
  if (s(vs[from]) <= eps || s(vs[to]) <= eps) return { fallback: true };
  const ends = {};
  for (const v of [from, to]) {
    const around = faces.map((f, i) => (f.loop.includes(v) ? i : -1)).filter((i) => i >= 0);
    if (around.length !== 3) return { fallback: true };
    const g = around.find((i) => i !== i1 && i !== i2), G = faces[g].loop, k = G.indexOf(v);
    const prev = G[(k + G.length - 1) % G.length], next = G[(k + 1) % G.length];
    const adjacent = (L, w) => { const q = L.indexOf(v); return q >= 0 && (L[(q + 1) % L.length] === w || L[(q + L.length - 1) % L.length] === w); };
    const n1 = adjacent(L1, prev) ? prev : adjacent(L1, next) ? next : -1;
    const n2 = n1 === prev ? next : prev;
    if (n1 < 0 || !adjacent(L2, n2)) return { fallback: true };
    // where the plane meets the line of each of the corner's other two edges (t: 0 at the corner, 1 at the far end)
    const meet = (w) => {
      const sv = s(vs[v]), sw = s(vs[w]);
      if (Math.abs(sv - sw) < eps) return null;
      const t = sv / (sv - sw);
      return { t, p: Math.abs(t - 1) < 1e-9 ? [...vs[w]] : add(vs[v], scale(sub(vs[w], vs[v]), t)) };
    };
    const m1 = meet(n1), m2 = meet(n2);
    if (!m1 || !m2) return { reason: 'the cut would run along an edge' };
    if (m1.t > 1 + 1e-9 || m2.t > 1 + 1e-9) return { fallback: true }; // past the next corner: more than this corner goes
    ends[v] = { g, before: prev === n1 ? 1 : 2, p1: m1.p, p2: m2.p };
  }
  // the new corners, and every loop with the old corner put back as them
  const verts = [...vs], orig = [...work.orig];
  const put = (p, o) => { verts.push(p); orig.push(o); return verts.length - 1; };
  for (const v of [from, to]) { ends[v].i1 = put(ends[v].p1, work.orig[v]); ends[v].i2 = put(ends[v].p2, work.orig[v]); }
  const next = faces.map((f, i) => {
    let loop = f.loop;
    for (const v of [from, to]) {
      const e = ends[v], k = loop.indexOf(v);
      if (k < 0) continue;
      const put = i === i1 ? [e.i1] : i === i2 ? [e.i2] : i === e.g ? (e.before === 1 ? [e.i1, e.i2] : [e.i2, e.i1]) : null;
      if (!put) return null;
      loop = [...loop.slice(0, k), ...put, ...loop.slice(k + 1)];
    }
    return loop === f.loop ? f : { ...f, loop };
  });
  if (next.includes(null)) return { fallback: true };
  const face = { loop: [ends[to].i1, ends[from].i1, ends[from].i2, ends[to].i2], finish: cut.finish, srcs: [] };
  if (dot(faceNormal(verts, face.loop), cut.n) < 0.5) return { reason: 'the cut would turn its new face inward' };
  next.push(face);
  // the faces it changed must still be sound: an area, not crossing themselves
  const touched = new Set([i1, i2, ends[from].g, ends[to].g]);
  for (const i of touched) {
    const loop = dedupe(next[i].loop, verts, eps);
    if (loop.length < 3 || faceArea(verts, loop) <= eps * eps) return { reason: PAST };
    if (selfIntersects(faceTo2D(verts, loop).pts)) return { reason: `${PAST}: a face would cross itself` };
    if (dot(faceNormal(verts, loop), faceNormal(vs, faces[i].loop)) < 0.5) return { reason: `${PAST}: a face would turn over` };
  }
  return { work: compactWork(verts, orig, next) };
}
const dedupe = (loop, vs, eps) => loop.filter((v, k) => dist(vs[v], vs[loop[(k + 1) % loop.length]]) > eps);

/**
 * The cut by taking away what lies beyond the plane and closing the opening with one face: everything beyond it on a
 * convex part (`whole`), else only what's round the edge's two ends (any number of faces at a corner, but convex
 * there). { work } or { reason }.
 */
function clip(work, cut, eps, { whole = false } = {}) {
  const { vertices: vs, orig, faces } = work, s = vs.map((p) => dot(cut.n, p) - cut.c);
  const ends = new Set(cut.edge), out = (i) => s[i] > eps;
  const seeds = vs.map((_, i) => i).filter((i) => out(i) && (whole || ends.has(orig[i])));
  if (!seeds.length) return { work }; // cut away already by the chamfers before it
  const region = new Set(seeds);
  if (!whole) {
    const adj = new Map();
    for (const f of faces) f.loop.forEach((a, k) => {
      const b = f.loop[(k + 1) % f.loop.length];
      if (!adj.has(a)) adj.set(a, []);
      adj.get(a).push(b);
    });
    const stack = [...seeds];
    while (stack.length) for (const b of adj.get(stack.pop()) || []) if (out(b) && !region.has(b)) { region.add(b); stack.push(b); }
    if ([...region].some((i) => !ends.has(orig[i]))) return { reason: PAST };
  }
  const verts = [...vs], orig2 = [...orig], xing = new Map();
  const at = (i, j) => {
    const key = edgeKey(i, j);
    if (!xing.has(key)) {
      const t = s[i] / (s[i] - s[j]);
      verts.push(add(vs[i], scale(sub(vs[j], vs[i]), t)));
      orig2.push(region.has(i) ? orig[i] : orig[j]);
      xing.set(key, verts.length - 1);
    }
    return xing.get(key);
  };
  const next = [];
  for (const f of faces) {
    const l = f.loop;
    if (!l.some((i) => region.has(i))) { next.push(f); continue; }
    let runs = 0;
    const loop = [];
    l.forEach((i, k) => {
      const j = l[(k + 1) % l.length], ri = region.has(i), rj = region.has(j);
      if (!ri) loop.push(i);
      if (!ri && rj) runs++;
      if (ri !== rj) { const kept = ri ? j : i; if (s[kept] < -eps) loop.push(at(i, j)); }
    });
    if (runs > 1) return { reason: 'the cut would split a face in two' };
    if (loop.length >= 3 && faceArea(verts, loop) > eps * eps) next.push({ ...f, loop });
  }
  // the opening: every side now used one way only, all on the plane, in one loop; the new face runs it the other way
  const sides = new Set();
  for (const f of next) f.loop.forEach((a, k) => sides.add(a + '>' + f.loop[(k + 1) % f.loop.length]));
  const capNext = new Map();
  for (const f of next) for (let k = 0; k < f.loop.length; k++) {
    const a = f.loop[k], b = f.loop[(k + 1) % f.loop.length];
    if (sides.has(b + '>' + a)) continue;
    const sa = a < s.length ? s[a] : 0, sb = b < s.length ? s[b] : 0;
    if (Math.abs(sa) > eps * 100 || Math.abs(sb) > eps * 100) return { reason: 'the cut would leave an opening off its plane' };
    if (capNext.has(b)) return { reason: "the cut's outline would not be a single loop" };
    capNext.set(b, a);
  }
  if (!capNext.size) return { work };
  const start = capNext.keys().next().value, loop = [start];
  for (let v = capNext.get(start); v !== start; v = capNext.get(v)) {
    if (v === undefined || loop.length > capNext.size) return { reason: "the cut's outline would not be a single loop" };
    loop.push(v);
  }
  if (loop.length !== capNext.size) return { reason: 'the cut would leave more than one opening (it crosses the part more than once)' };
  if (loop.length < 3 || faceArea(verts, loop) <= eps * eps) return { reason: 'the cut would leave a face with no area' };
  if (dot(faceNormal(verts, loop), cut.n) < 0.5) return { reason: 'the cut would turn its new face inward' };
  const flat = faceTo2D(verts, loop);
  if (selfIntersects(flat.pts)) return { reason: "the cut's new face would cross itself" };
  // nothing else of the part may pass through the new face (a wall the cut would break into; none on a convex part)
  const toFlat = (p) => { const d = sub(p, flat.o); return [dot(d, flat.u), dot(d, flat.v)]; };
  if (!whole) for (const f of faces) for (let k = 0; k < f.loop.length; k++) {
    const i = f.loop[k], j = f.loop[(k + 1) % f.loop.length];
    if (region.has(i) || region.has(j) || !((s[i] > eps && s[j] < -eps) || (s[i] < -eps && s[j] > eps))) continue;
    const p = add(vs[i], scale(sub(vs[j], vs[i]), s[i] / (s[i] - s[j])));
    if (inPoly(toFlat(p), flat.pts)) return { reason: 'the cut would break into another part of the part' };
  }
  next.push({ loop, finish: cut.finish, srcs: [] });
  return { work: compactWork(verts, orig2, next) };
}
function inPoly([x, y], pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Renumbered, leaving out corners no face uses. */
function compactWork(verts, orig, faces) {
  const map = new Map(), vertices = [], o = [];
  const out = faces.map((f) => ({ ...f, loop: f.loop.map((i) => { if (!map.has(i)) { map.set(i, vertices.length); vertices.push(verts[i]); o.push(orig[i]); } return map.get(i); }) }));
  return { vertices, orig: o, faces: out };
}
/** Corners at the same place made one (a cut meeting a corner exactly), repeats in a loop dropped. */
function weld(work, eps) {
  const { vertices: vs } = work, rep = vs.map((_, i) => i), tol = eps * 10;
  // sorted along a slanting line: points that close are that close along it too, and few points tie on it
  const along = vs.map((p) => p[0] * 0.5773 + p[1] * 0.5871 + p[2] * 0.5675), order = vs.map((_, i) => i).sort((a, b) => along[a] - along[b]);
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    if (rep[i] !== i) continue;
    for (let m = k + 1; m < order.length && along[order[m]] - along[i] <= tol * 1.001; m++) { const j = order[m]; if (rep[j] === j && dist(vs[i], vs[j]) <= tol) rep[j] = i; }
  }
  if (rep.every((r, i) => r === i)) return work;
  const faces = work.faces.map((f) => ({ ...f, loop: f.loop.map((i) => rep[i]).filter((v, k, a) => v !== a[(k + 1) % a.length]) })).filter((f) => f.loop.length >= 3);
  return compactWork(vs, work.orig, faces);
}

/** The edges a chamfer could cut on a part: its convex edges, as [a, b] pairs. */
export function convexEdges(mesh) {
  if (!isClosed(mesh)) return [];
  const eps = 1e-9 * Math.max(1, meshSize(mesh));
  return meshEdges(mesh).filter((e) => !cutOf(mesh, e, 1, eps).reason).map((e) => [e.a, e.b]);
}
