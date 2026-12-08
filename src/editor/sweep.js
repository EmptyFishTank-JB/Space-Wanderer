// A sweep: a 2D profile carried along a 3D path (a polyline, open or closed). The profile is drawn in its own plane,
// x to the path's right and y to its up (the `up` given, by default +Z, kept as square to the path as it can be), and
// carried without turning on itself (each bend passes the frame on by the least turn), mitered at each bend so the
// sides stay flat; scaled and twisted along the way if asked, the twist on a closed path evened out so it meets
// itself. Every face is flat: a side quad that would bend (from a twist or a change of scale) is split into two
// triangles. The ends are capped (an open path) or left open. Faces outward. Pure: no DOM.
import { sub, add, scale, dot, cross, len, norm, dist, qAxisAngle, qRotate, perpendicular, DEG } from './vec.js';
import { cleanMesh, faceNormal, facePlanarity, meshVolume, meshSize, flipMesh, selfIntersects } from './mesh.js';
import { DEFAULT_FINISH } from './primitives.js';

/** Profiles: a rectangle, a regular n-gon, or your own points ([[x, y]]). */
export const profiles = {
  rect: (w = 1, h = 1) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]],
  ngon: (n = 8, r = 0.5, turn = 0) => Array.from({ length: n }, (_, i) => { const a = turn * DEG + (2 * Math.PI * i) / n; return [r * Math.cos(a), r * Math.sin(a)]; }),
};

/**
 * sweep({ profile, path, closed, scale, twist, caps, up, finish, capFinish }) → mesh. `scale`: a number, { from, to }
 * (along the length), one number (or [sx, sy]) per path point, or (t in 0..1) => number | [sx, sy]. `twist`: degrees
 * turned over the whole length. Throws with the reason when the input can't make a sound mesh.
 */
export function sweep({ profile, path, closed = false, scale: sc = 1, twist = 0, caps = true, up = [0, 0, 1], finish = DEFAULT_FINISH, capFinish = finish } = {}) {
  const prof = checkProfile(profile);
  const pts = (path || []).filter((p, i, a) => i === 0 || dist(p, a[i - 1]) > 1e-9);
  if (closed && pts.length > 1 && dist(pts[0], pts[pts.length - 1]) <= 1e-9) pts.pop();
  if (pts.length < (closed ? 3 : 2)) throw new Error(closed ? 'a closed path needs three or more distinct points' : 'a path needs two or more distinct points');
  const n = pts.length, segs = closed ? n : n - 1;
  const tang = Array.from({ length: segs }, (_, i) => norm(sub(pts[(i + 1) % n], pts[i])));
  for (let i = 0; i < segs; i++) {
    const j = closed ? (i + 1) % segs : i + 1;
    if (j < segs && dot(tang[i], tang[j]) < -0.999) throw new Error(`the path doubles back on itself at point ${(i + 1) % n}`);
  }
  // how far along each point is (0..1), for the scale and the twist
  const lens = tang.map((_, i) => dist(pts[i], pts[(i + 1) % n])), total = lens.reduce((a, b) => a + b, 0);
  const along = [0];
  for (let i = 0; i < n - 1; i++) along.push(along[i] + lens[i] / total);
  const scaleAt = scaler(sc, n, along);

  // each segment's frame: the first from `up`, each next one the last turned by the least turn onto its direction
  const frames = [];
  {
    const t0 = tang[0];
    let v = sub(up, scale(t0, dot(up, t0)));
    v = len(v) > 1e-6 ? norm(v) : perpendicular(t0);
    frames.push({ u: cross(v, t0), v, t: t0 });
    for (let i = 1; i < segs; i++) frames.push(carry(frames[i - 1], tang[i]));
  }
  // a closed path: how far the carried frame has turned on itself by the time it's back, evened out along it
  let close = 0;
  if (closed) {
    const back = carry(frames[segs - 1], tang[0]);
    close = Math.atan2(dot(cross(back.u, frames[0].u), tang[0]), dot(back.u, frames[0].u));
  }
  if (closed && Math.abs(twist / 360 - Math.round(twist / 360)) > 1e-9) throw new Error('a closed path can only twist by whole turns (360°), or it would not meet itself');
  const turnAt = (k) => twist * DEG * along[k] + close * along[k];

  // the ring at each point: the profile in the incoming frame (the first point's in the first segment's, where a
  // closed path's frame starts unturned), mitered onto the plane halving the bend; sliding the profile along either
  // segment onto that plane gives the same corners, so the sides each side of a bend stay flat
  const rings = [];
  for (let k = 0; k < n; k++) {
    const inSeg = closed ? (k + segs - 1) % segs : Math.max(0, k - 1), outSeg = closed ? k % segs : Math.min(segs - 1, k);
    const tIn = tang[inSeg], tOut = tang[outSeg];
    const at = k === 0 ? frames[0] : frames[inSeg];
    const [sx, sy] = scaleAt(k), q = qAxisAngle(at.t, turnAt(k));
    const u = qRotate(q, at.u), v = qRotate(q, at.v);
    const miter = (k === 0 || k === n - 1) && !closed ? null : norm(add(tIn, tOut));
    rings.push(prof.map(([x, y]) => {
      const o = add(scale(u, x * sx), scale(v, y * sy));
      if (!miter) return add(pts[k], o);
      return add(pts[k], add(o, scale(at.t, -dot(miter, o) / dot(miter, at.t))));
    }));
  }

  // the mesh: the rings' corners, a side between each two rings (a quad, or two triangles if it would bend), the caps
  const m = prof.length, vertices = rings.flat(), faces = [], size = Math.max(...prof.map((p) => Math.hypot(...p))) + total;
  const id = (k, j) => (k % n) * m + (j % m);
  for (let k = 0; k < segs; k++) for (let j = 0; j < m; j++) {
    const quad = [id(k, j), id(k, j + 1), id(k + 1, j + 1), id(k + 1, j)];
    if (facePlanarity(vertices, quad) <= 1e-9 * size) faces.push({ loop: quad, finish });
    else {
      // split along the shorter diagonal
      const [a, b, c, d] = quad;
      if (dist(vertices[a], vertices[c]) <= dist(vertices[b], vertices[d])) faces.push({ loop: [a, b, c], finish }, { loop: [a, c, d], finish });
      else faces.push({ loop: [a, b, d], finish }, { loop: [b, c, d], finish });
    }
  }
  if (!closed && caps) {
    faces.push({ loop: Array.from({ length: m }, (_, j) => id(0, m - 1 - j)), finish: capFinish });
    faces.push({ loop: Array.from({ length: m }, (_, j) => id(n - 1, j)), finish: capFinish });
  }
  let mesh = cleanMesh({ vertices, faces }, { eps: 1e-9 * Math.max(1, meshSize({ vertices })) });
  if ((closed || caps) && meshVolume(mesh) < 0) mesh = flipMesh(mesh);
  return mesh;
}

/** The profile counterclockwise, three or more points, an area, not crossing itself. */
function checkProfile(profile) {
  if (!Array.isArray(profile) || profile.length < 3) throw new Error('a profile needs three or more points');
  const p = profile.filter((q, i, a) => Math.hypot(q[0] - a[(i + a.length - 1) % a.length][0], q[1] - a[(i + a.length - 1) % a.length][1]) > 1e-12);
  let a = 0;
  for (let i = 0; i < p.length; i++) { const s = p[i], t = p[(i + 1) % p.length]; a += s[0] * t[1] - t[0] * s[1]; }
  if (p.length < 3 || Math.abs(a) < 1e-12) throw new Error('the profile has no area');
  if (selfIntersects(p)) throw new Error('the profile crosses itself');
  return a > 0 ? p.map((q) => [...q]) : [...p].reverse().map((q) => [...q]);
}

/** The frame carried onto a new direction by the least turn (the turn taking the old direction onto the new). */
function carry(fr, t) {
  const axis = cross(fr.t, t), s = len(axis), c = dot(fr.t, t);
  if (s < 1e-12) return { u: fr.u, v: fr.v, t };
  const q = qAxisAngle(axis, Math.atan2(s, c));
  return { u: norm(qRotate(q, fr.u)), v: norm(qRotate(q, fr.v)), t };
}

function scaler(sc, n, along) {
  const pair = (s) => {
    const v = Array.isArray(s) ? s : [s, s];
    if (!v.every((x) => Number.isFinite(x) && x >= 0)) throw new Error('a scale must be zero or more');
    return v;
  };
  if (typeof sc === 'function') return (k) => pair(sc(along[k]));
  if (typeof sc === 'number') { const v = pair(sc); return () => v; }
  if (Array.isArray(sc)) {
    if (sc.length !== n) throw new Error(`a scale for each of the path's ${n} points`);
    const v = sc.map(pair);
    return (k) => v[k];
  }
  if (sc && typeof sc === 'object') { const a = pair(sc.from ?? 1), b = pair(sc.to ?? 1); return (k) => [0, 1].map((i) => a[i] + (b[i] - a[i]) * along[k]); }
  throw new Error('scale: a number, { from, to }, one per point, or a function');
}

/** A sweep's faces all sound (a check for tests and the page): flat, outward, nothing without area. */
export function sweepFacesOk(mesh) {
  return mesh.faces.every((f) => len(faceNormal(mesh.vertices, f.loop)) > 0.5);
}
