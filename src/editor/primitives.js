// The parts to start from, each a closed mesh centered on its origin, faces outward, every face flat: a box, a wedge
// (a ramp falling toward +X), a cylinder and a cone (n sides, along Z; a cone with a top radius is a frustum), a
// low-poly sphere (bands of flat quads, a fan of triangles at each pole), a plate (a slab in the XY plane, its
// corners cut if asked) and a prism from an outline (a hull section). Sizes in meters. Pure: no DOM.
import { tidyMesh } from './mesh.js';

export const DEFAULT_FINISH = 'steel';

/** Each primitive's parameters and their defaults, for a form to show. */
export const PRIMITIVES = {
  box: { size: [1, 1, 1] },
  wedge: { size: [1, 1, 1] },
  cylinder: { radius: 0.5, height: 1, sides: 16 },
  cone: { radius: 0.5, topRadius: 0, height: 1, sides: 16 },
  sphere: { radius: 0.5, segments: 12, rings: 6 },
  plate: { size: [1, 1], thickness: 0.05, corner: 0 },
  prism: { outline: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], height: 1 },
};

const f = (loop, finish) => ({ loop, finish });
const positive = (v, what) => { if (!(v > 0) || !Number.isFinite(v)) throw new Error(`${what} must be a positive number`); return v; };
const whole = (v, min, what) => { if (!Number.isInteger(v) || v < min) throw new Error(`${what} must be a whole number of at least ${min}`); return v; };

/** A primitive by its name and parameters (missing ones from PRIMITIVES). */
export function primitive(kind, params = {}) {
  const make = MAKERS[kind];
  if (!make) throw new Error(`no primitive called ${kind}`);
  return tidyMesh(make({ ...PRIMITIVES[kind], ...params }));
}

export function box({ size = [1, 1, 1], finish = DEFAULT_FINISH } = {}) {
  const [x, y, z] = size.map((v, k) => positive(v, 'size ' + 'xyz'[k]) / 2);
  const vertices = [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]];
  const faces = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]].map((l) => f(l, finish));
  return { vertices, faces };
}

/** A ramp: the full base, the back (−X) full height, the slope falling to the front (+X) bottom edge. */
export function wedge({ size = [1, 1, 1], finish = DEFAULT_FINISH } = {}) {
  const [x, y, z] = size.map((v, k) => positive(v, 'size ' + 'xyz'[k]) / 2);
  const vertices = [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [-x, y, z]];
  const faces = [[0, 3, 2, 1], [0, 4, 5, 3], [1, 2, 5, 4], [0, 1, 4], [3, 5, 2]].map((l) => f(l, finish));
  return { vertices, faces };
}

/** A ring of n corners round Z at height z (the first on +X). */
const ring = (n, r, z) => Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n; return [r * Math.cos(a), r * Math.sin(a), z]; });

export function cylinder({ radius = 0.5, height = 1, sides = 16, finish = DEFAULT_FINISH } = {}) {
  positive(radius, 'radius'); positive(height, 'height'); whole(sides, 3, 'sides');
  return cone({ radius, topRadius: radius, height, sides, finish });
}

/** A cone along Z, its base at −height/2; with a top radius, a frustum. */
export function cone({ radius = 0.5, topRadius = 0, height = 1, sides = 16, finish = DEFAULT_FINISH } = {}) {
  positive(radius, 'radius'); positive(height, 'height'); whole(sides, 3, 'sides');
  if (!(topRadius >= 0)) throw new Error('topRadius must be zero or more');
  const h = height / 2, n = sides, bottom = ring(n, radius, -h);
  const faces = [f(Array.from({ length: n }, (_, i) => n - 1 - i), finish)];
  if (topRadius > 0) {
    const vertices = [...bottom, ...ring(n, topRadius, h)];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push(f([i, j, n + j, n + i], finish)); }
    faces.push(f(Array.from({ length: n }, (_, i) => n + i), finish));
    return { vertices, faces };
  }
  const vertices = [...bottom, [0, 0, h]];
  for (let i = 0; i < n; i++) faces.push(f([i, (i + 1) % n, n], finish));
  return { vertices, faces };
}

/** A low-poly sphere: `rings` bands from pole to pole, `segments` round; the bands' quads flat, the poles' triangles. */
export function sphere({ radius = 0.5, segments = 12, rings = 6, finish = DEFAULT_FINISH } = {}) {
  positive(radius, 'radius'); whole(segments, 3, 'segments'); whole(rings, 2, 'rings');
  const vertices = [[0, 0, -radius]];
  for (let r = 1; r < rings; r++) {
    const lat = -Math.PI / 2 + (Math.PI * r) / rings;
    vertices.push(...ring(segments, radius * Math.cos(lat), radius * Math.sin(lat)));
  }
  const top = vertices.length;
  vertices.push([0, 0, radius]);
  const at = (r, s) => 1 + (r - 1) * segments + (s % segments); // r = 1..rings-1
  const faces = [];
  for (let s = 0; s < segments; s++) faces.push(f([0, at(1, s + 1), at(1, s)], finish));
  for (let r = 1; r < rings - 1; r++) for (let s = 0; s < segments; s++) faces.push(f([at(r, s), at(r, s + 1), at(r + 1, s + 1), at(r + 1, s)], finish));
  for (let s = 0; s < segments; s++) faces.push(f([at(rings - 1, s), at(rings - 1, s + 1), top], finish));
  return { vertices, faces };
}

/** A slab in the XY plane, `thickness` deep along Z; `corner` cuts each corner off at 45° that far along each side. */
export function plate({ size = [1, 1], thickness = 0.05, corner = 0, finish = DEFAULT_FINISH } = {}) {
  const [w, d] = size.map((v, k) => positive(v, 'size ' + 'xy'[k]) / 2);
  positive(thickness, 'thickness');
  if (!(corner >= 0) || corner >= Math.min(w, d)) throw new Error('corner must be zero or more and under half the shorter side');
  const outline = corner > 0
    ? [[-w + corner, -d], [w - corner, -d], [w, -d + corner], [w, d - corner], [w - corner, d], [-w + corner, d], [-w, d - corner], [-w, -d + corner]]
    : [[-w, -d], [w, -d], [w, d], [-w, d]];
  return prism({ outline, height: thickness, finish });
}

/** An outline in the XY plane (counterclockwise or not, not crossing itself) stood `height` tall along Z, centered. */
export function prism({ outline, height = 1, finish = DEFAULT_FINISH } = {}) {
  positive(height, 'height');
  if (!Array.isArray(outline) || outline.length < 3) throw new Error('an outline needs three or more points');
  let a = 0;
  for (let i = 0; i < outline.length; i++) { const p = outline[i], q = outline[(i + 1) % outline.length]; a += p[0] * q[1] - q[0] * p[1]; }
  if (Math.abs(a) < 1e-12) throw new Error('the outline has no area');
  const pts = a > 0 ? outline : [...outline].reverse(), n = pts.length, h = height / 2;
  const vertices = [...pts.map(([x, y]) => [x, y, -h]), ...pts.map(([x, y]) => [x, y, h])];
  const faces = [f(Array.from({ length: n }, (_, i) => n - 1 - i), finish), f(Array.from({ length: n }, (_, i) => n + i), finish)];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push(f([i, j, n + j, n + i], finish)); }
  return { vertices, faces };
}

const MAKERS = { box, wedge, cylinder, cone, sphere, plate, prism };
