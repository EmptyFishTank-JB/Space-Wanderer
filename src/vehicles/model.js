// The Blender-made vehicles (assets/models/<id>/, brought in by tools/model-import.mjs as src/vehicles/data/<id>.js) as the game
// uses them: unpacked into polygon records, triangulated, given normals and colors, grouped by part so the swiveling thrusters
// can move, and the numbers the race wants from them (the seat, the chase camera's hint, the hover clearance, the footprint
// for knocks, the nozzles the plumes burn from). Everything is in the model's own frame, as authored: meters, +X fore, +Y
// starboard, +Z up, the origin on the ground under the skids; the flight's frame is the same (x along f, y along r, z along u,
// with r = f x u: starboard to the right), so a model is drawn as it is, unmirrored. Pure: no DOM.
import { MODEL as RACER } from './data/hover-racer.js';
import { MODEL as SAUCER } from './data/hover-saucer.js';
import { MODEL as SPHERE } from './data/hover-sphere.js';
import { MODEL as TALON } from './data/hover-talon.js';
import { MODEL as OUTRIGGER } from './data/hover-outrigger.js';
import { MODEL as ELEVEN } from './data/hover-eleven.js';
import { MODEL as PILL } from './data/hover-pill.js';
import { midOf } from './lod-plan.js';

/** The craft the player can choose, in the order the choice goes round. 'placeholder' is the game's own slab (speedermesh.js). */
export const CRAFT = [
  { id: 'placeholder', label: 'PLACEHOLDER' },
  { id: 'hover-racer', label: 'RACER' },
  { id: 'hover-saucer', label: 'SAUCER' },
  { id: 'hover-sphere', label: 'SPHERE' },
  { id: 'hover-talon', label: 'TALON' },
  { id: 'hover-outrigger', label: 'OUTRIGGER' },
  { id: 'hover-eleven', label: 'ELEVEN' },
  { id: 'hover-pill', label: 'PILL' },
];
/** The craft a race gives you when you haven't chosen. */
export const DEFAULT_CRAFT = 'hover-racer';
const MODELS = { 'hover-racer': RACER, 'hover-saucer': SAUCER, 'hover-sphere': SPHERE, 'hover-talon': TALON, 'hover-outrigger': OUTRIGGER, 'hover-eleven': ELEVEN, 'hover-pill': PILL };
/** A craft's id from what a person or an address may say ('racer', 'SAUCER', 'hover-saucer', 'placeholder'); the default for anything else. */
export function craftId(s) {
  const k = String(s ?? '').trim().toLowerCase().replace(/^hover[-_ ]?/, '');
  if (k === 'placeholder' || k === 'slab' || k === 'old') return 'placeholder';
  return MODELS[`hover-${k}`] ? `hover-${k}` : DEFAULT_CRAFT;
}
/** The next craft round the choice (dir 1) or the one before (-1). */
export const cycleCraft = (id, dir = 1) => CRAFT[(CRAFT.findIndex((c) => c.id === id) + dir + CRAFT.length) % CRAFT.length].id;
export const craftLabel = (id) => (CRAFT.find((c) => c.id === id) || CRAFT[1]).label;
/** The imported model of a craft (null for the placeholder, which has none). */
export const modelOf = (id) => MODELS[id] || null;
export const isVehicle = (id) => !!MODELS[id];

// ───────── unpacking ─────────
/** One LOD's polygon records, as the export had them: [{ id, part, material, vertices: [[x, y, z]...] }]. */
export function unpack(model, lod = 0) {
  const L = model.lods[lod] || model.lods[model.lods.length - 1], V = L.vertices, S = L.scale, out = [];
  for (const part of L.parts) {
    part.faces.forEach((f, k) => {
      const vertices = [];
      for (let i = 1; i < f.length; i++) vertices.push([V[f[i] * 3] / S, V[f[i] * 3 + 1] / S, V[f[i] * 3 + 2] / S]);
      // (a cockpit's or a pilot's levels also carry a face's texture coordinates, and a pilot's part its bone: src/vehicles/cockpit.js)
      out.push({ id: part.ids ? part.ids[k] : `${part.name}_${k}`, part: part.name, material: model.matNames[f[0]], vertices, ...(part.uv && part.uv[k] ? { uv: part.uv[k] } : {}), ...(part.bone ? { bone: part.bone } : {}) });
    });
  }
  return out;
}

// ───────── vectors ─────────
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
/** A polygon's normal by Newell's sum (not unit: its length is twice the area). It points out of a polygon wound as the exports are. */
export function newell(v) {
  const n = [0, 0, 0];
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return n;
}
const unit = (n) => { const l = len(n) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };

/** Whether a polygon is flat (within tol m) and convex, so that a fan from its first corner is its triangulation. */
export function isFlatConvex(v, tol = 0.01) {
  if (v.length === 3) return true;
  const n = unit(newell(v)), c = v.reduce((s, p) => [s[0] + p[0] / v.length, s[1] + p[1] / v.length, s[2] + p[2] / v.length], [0, 0, 0]);
  for (const p of v) if (Math.abs(dot(sub(p, c), n)) > tol) return false;
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length], d = v[(i + 2) % v.length];
    if (dot(cross(sub(b, a), sub(d, b)), n) < -1e-9) return false;
  }
  return true;
}

/**
 * A polygon's triangles as indices into its corners, wound as it is. A flat convex one (nearly all of them) is a fan; any other is
 * cut by ear clipping on its plane (a bent quad into two, a dished or concave one into as many as it takes).
 */
export function triangulate(v) {
  const n = v.length;
  if (n < 3) return [];
  if (n === 3 || isFlatConvex(v)) { const t = []; for (let i = 1; i + 1 < n; i++) t.push([0, i, i + 1]); return t; }
  if (n === 4) {
    // (bent: along the shorter diagonal)
    return len(sub(v[0], v[2])) <= len(sub(v[1], v[3])) ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]];
  }
  const nn = unit(newell(v)), idx = v.map((_, i) => i), out = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 1000) {
    let cut = -1;
    for (let k = 0; k < idx.length && cut < 0; k++) {
      const a = v[idx[(k + idx.length - 1) % idx.length]], b = v[idx[k]], c = v[idx[(k + 1) % idx.length]];
      if (dot(cross(sub(b, a), sub(c, b)), nn) <= 1e-12) continue; // (a reflex corner)
      let inside = false;
      for (const j of idx) {
        const p = v[j];
        if (p === a || p === b || p === c) continue;
        if (dot(cross(sub(b, a), sub(p, a)), nn) >= 0 && dot(cross(sub(c, b), sub(p, b)), nn) >= 0 && dot(cross(sub(a, c), sub(p, c)), nn) >= 0) { inside = true; break; }
      }
      if (!inside) cut = k;
    }
    if (cut < 0) cut = 0; // (a polygon that won't give: cut anyway, never loop)
    out.push([idx[(cut + idx.length - 1) % idx.length], idx[cut], idx[(cut + 1) % idx.length]]);
    idx.splice(cut, 1);
  }
  out.push([idx[0], idx[1], idx[2]]);
  return out;
}
/** How many triangles a polygon of n corners is (any triangulation of it). */
export const trianglesIn = (n) => Math.max(0, n - 2);

// ───────── the swivel ─────────
/** How the thrusters swivel: degrees of yaw for a full steer before a pivot's own limits clamp it (so the last third of the stick is at the limit), and how fast it follows (1/s). */
export const SWIVEL = { gain: 24, rate: 9 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const D2R = Math.PI / 180;
/**
 * A pivot's angle (rad) for a steer (-1 left .. 1 right): steerRight times the steer times the gain, clamped to the pivot's min..max
 * degrees. The angle's sign is the export's (Blender's): positive turns the part counterclockwise seen from above, the axis +Z up.
 */
export const pivotTarget = (pv, steer) => clamp(pv.steerRight * clamp(steer, -1, 1) * SWIVEL.gain, pv.min, pv.max) * D2R;
/** Each pivot's angle a step on (rad, by pivot id, into `angles`), following the target at SWIVEL.rate. Returns angles. */
export function stepSwivel(id, angles, steer, dt) {
  const M = MODELS[id];
  if (!M) return angles;
  const k = 1 - Math.exp(-SWIVEL.rate * Math.max(0, dt));
  for (const pv of M.pivots) { const a = angles[pv.id] || 0; angles[pv.id] = a + (pivotTarget(pv, steer) - a) * k; }
  return angles;
}
/**
 * The matrix (row-major, 9) turning a vector by ang (rad) about an axis, as the export means it: Blender's frame is right-handed
 * with +Y to port, ours has +Y to starboard, so a turn is the mirror image of the one the usual formula gives (about +Z, positive
 * swings the nose toward port: x' = x cos + y sin, y' = -x sin + y cos).
 */
export function turnMatrix(axis, ang) {
  const k = unit([axis[0], -axis[1], axis[2]]), c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
  const R = [
    t * k[0] * k[0] + c, t * k[0] * k[1] - s * k[2], t * k[0] * k[2] + s * k[1],
    t * k[0] * k[1] + s * k[2], t * k[1] * k[1] + c, t * k[1] * k[2] - s * k[0],
    t * k[0] * k[2] - s * k[1], t * k[1] * k[2] + s * k[0], t * k[2] * k[2] + c,
  ];
  // (conjugated by the mirror of Y: the entries that mix Y with X or Z change sign)
  return [R[0], -R[1], R[2], -R[3], R[4], -R[5], R[6], -R[7], R[8]];
}
/** A vector turned by turnMatrix's M. */
export const turned = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
/** A point turned about a pivot's point and axis by ang rad. */
export const turnAbout = (p, pv, ang, M = turnMatrix(pv.axis, ang)) => { const r = turned(M, sub(p, pv.point)); return [pv.point[0] + r[0], pv.point[1] + r[1], pv.point[2] + r[2]]; };

/** The pivot that turns a nozzle (or null). */
export const pivotOfNozzle = (M, nozzleId) => M.pivots.find((p) => p.nozzles.includes(nozzleId)) || null;
/**
 * A craft's nozzles where its pivots have them (angles: by pivot id, rad): [{ p, d, r }] in the model's frame, for the renderer's
 * plumes; each plume's mouth and the way it streams turn with the thruster.
 */
export function exhausts(id, angles = null) {
  const M = MODELS[id];
  if (!M) return [];
  return M.nozzles.map((z) => {
    const pv = pivotOfNozzle(M, z.id), a = pv && angles ? angles[pv.id] || 0 : 0;
    if (!pv || Math.abs(a) < 1e-6) return { p: z.p.slice(), d: z.d.slice(), r: z.r, id: z.id };
    const R = turnMatrix(pv.axis, a);
    return { p: turnAbout(z.p, pv, a, R), d: turned(R, z.d), r: z.r, id: z.id };
  });
}

// ───────── the retracting skids ─────────
/** A craft's gear ({ seconds, ease, parts: [{ parts, point, axis, keys }] }, as the export has it) or null. */
export const gearOf = (id) => (MODELS[id] && MODELS[id].gear) || null;
/** The gear's state from the time into its motion: s (0..1, elapsed / seconds) eased as the export says (smoothstep: s*s*(3 - 2*s)). t = 0 skids down, 1 stowed. */
export function gearEase(gear, s) {
  const k = clamp(s, 0, 1);
  return !gear || gear.ease === 'linear' ? k : k * k * (3 - 2 * k);
}
/**
 * One gear group's motion at t (0 down .. 1 stowed): the two nearest keys interpolated linearly, as the handover has it. Returns
 * { pv: { point, axis }, ang (rad), R (the turn's matrix), d: [dx, dy, dz] }; a point is turned about pv by ang, THEN moved by d (gearPoint).
 */
export function gearPose(part, t) {
  const K = part.keys, x = clamp(t, 0, 1);
  let i = 0;
  while (i < K.length - 2 && x > K[i + 1][0]) i++;
  const a = K[i], b = K[i + 1], f = b[0] > a[0] ? (x - a[0]) / (b[0] - a[0]) : 0, at = (j) => a[j] + (b[j] - a[j]) * f, ang = at(4) * D2R;
  return { pv: { point: part.point, axis: part.axis }, ang, R: turnMatrix(part.axis, ang), d: [at(1), at(2), at(3)] };
}
/** A point posed by a gearPose. */
export function gearPoint(T, p) { const q = turnAbout(p, T.pv, T.ang, T.R); return [q[0] + T.d[0], q[1] + T.d[1], q[2] + T.d[2]]; }
/** A direction (a normal) posed by a gearPose: turned, not moved. */
export const gearDir = (T, n) => turned(T.R, n);
/** A craft's collision boxes with the skids' left out once they are stowed (the sphere's gear_port and gear_stbd): [x0, y0, z0, x1, y1, z1] each. */
export function craftBoxes(id, stowed = false) {
  const M = MODELS[id];
  if (!M) return [];
  return M.landmarks.collision.boxes.filter((b) => !(stowed && /^gear_/.test(b.name || ''))).map((b) => b.box);
}

// ───────── materials ─────────
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
/**
 * How a material is drawn: its color; and for the emissive ones (marked in materials.json) a lamp: thrust_glow is the thrusters'
 * (tag 'thrust': it brightens with the throttle and the boost), the lamp material steady, the screens' glow breathing; anything
 * with an alpha is glass (drawn as the game draws a canopy); any other emissive material is a steady lamp.
 */
export function materialLook(name, m) {
  const c = hex(m.color);
  if (name === 'thrust_glow') return { c, kind: 'lamp', tag: 'thrust' };
  // (the orb's side thrusters' throats: dark until the jet fires, then its `lit` color: src/vehicles/boarding.js poses them)
  if (m.lit && !m.emissive) return { c: c.map((v) => Math.round(v * 0.28)), kind: 'ext', lit: hex(m.lit) };
  if (m.alpha != null && m.alpha < 1) return { c: c.map((v) => Math.round(v * 0.62)), kind: 'glass' };
  if (name === 'screen') return { c, kind: 'lamp', tag: 'glow' };
  if (m.emissive) return { c, kind: 'lamp' };
  return { c, kind: 'ext' };
}

// ───────── the mesh ─────────
const meshCache = new Map();
/**
 * A craft's mesh for the renderer, in the game's polygon records ({ pts, n (the outward unit normal), c, kind, tag, grp, pv }): each
 * export polygon one record if it is flat and convex (the raster fans it), else one per triangle. lod 0 the full model, 2 the middle one (lod-plan.js), 1 the light
 * one. tint (an index into speedermesh.js's TINTS; 0 the model's own) repaints the orange marking in a racer's color. A pivoted part's
 * polygons carry its pivot (pv, and grp, its id): the renderer turns them with the model's swivel. { tris } counts the triangles.
 */
export function vehicleMesh(id, lod = 0, tint = null, stowed = false, skip = null) {
  const M = MODELS[id];
  if (!M) return null;
  // (skip: parts left out, as a Blender-made cockpit replaces the racer's own `cockpit` part and its pilot shows through the canopy glass: src/vehicles/cockpit.js)
  const key = `${id}:${lod}:${tint == null ? '' : tint.join(',')}${stowed && M.gear ? ':stowed' : ''}${skip && skip.length ? `:-${skip.join('+')}` : ''}`;
  let out = meshCache.get(key);
  if (out) return out;
  out = [];
  const looks = {}, pivotOf = new Map();
  for (const [k, m] of Object.entries(M.materials)) looks[k] = materialLook(k, m);
  if (tint && looks.orange) looks.orange = { ...looks.orange, c: tint };
  for (const pv of M.pivots) for (const part of pv.parts) pivotOf.set(part, pv);
  // the skids' parts: down (t = 0) they are where the export has them, each polygon in the group of its gear entry (grp 'gear_k', sk: the entry) for the
  // renderer to pose at a state in between; stowed (t = 1) they are baked posed, so a craft whose skids are settled has nothing that moves
  const gearOfPart = new Map(), stow = [];
  if (M.gear) M.gear.parts.forEach((g, k) => { stow.push(gearPose(g, 1)); for (const part of g.parts) gearOfPart.set(part, k); });
  // the boarding moves' hull parts (src/vehicles/boarding.js: the orb's doors, wing tips and locks) and the side thrusters' parts: each in the one group of its kind (a group a kind keeps the groups the card has to bake to 23 of its 24)
  const boardOf = new Map(), jetOfPart = new Map();
  if (M.boarding) {
    const by = new Map(M.boarding.moves.map((mv) => [mv.name, mv]));
    for (const mv of M.boarding.moves) { const chain = []; for (let q = mv; q; q = q.parent ? by.get(q.parent) : null) chain.push(q.name); for (const part of mv.hull) boardOf.set(part, chain); }
  }
  if (M.sideJets) for (const j of M.sideJets) jetOfPart.set(j.part, j.id);
  let tris = 0, i = 0;
  for (const r of lod === 2 ? midOf(id) : unpack(M, lod)) { // (lod 2: the middle level made from the full one, lod-plan.js; the card's only)
    if (skip && skip.includes(r.part)) continue;
    const look = looks[r.material], pv = pivotOf.get(r.part);
    const gk = gearOfPart.get(r.part), xs = boardOf.get(r.part), jet = jetOfPart.get(r.part);
    const rec = (verts) => {
      let n = newell(verts);
      if (len(n) < 1e-10) return; // (a sliver with no area: nothing to draw)
      if (gk !== undefined && stowed) { verts = verts.map((v) => gearPoint(stow[gk], v)); n = gearDir(stow[gk], n); }
      out.push({ pts: verts, n: unit(n), c: look.c, kind: look.kind, part: r.part, ...(look.tag ? { tag: look.tag } : {}), ...(pv ? { grp: pv.id, pv } : {}), ...(gk !== undefined && !stowed ? { grp: `gear_${gk}`, sk: M.gear.parts[gk] } : {}), ...(xs ? { grp: 'hx:board', xs } : jet ? { grp: 'hx:jets', jet, ...(look.lit ? { lit: look.lit } : {}) } : {}), i: i++ });
      tris += verts.length - 2;
    };
    if (isFlatConvex(r.vertices)) rec(r.vertices);
    else for (const t of triangulate(r.vertices)) rec(t.map((k) => r.vertices[k]));
  }
  out.tris = tris;
  meshCache.set(key, out);
  return out;
}
/** A triangle count of a craft's LOD as it is drawn (the sum over its polygons of corners - 2). */
export const triangleCount = (id, lod = 0) => vehicleMesh(id, lod).tris;

const shadowCache = new Map();
/**
 * The triangles that cast a craft's shadow: its collision boxes' (12 each, 60 to 84 in all), a footprint that fits it well and costs a tenth of
 * what casting its thousands of triangles would (the raster casts each one, a pixel at a time over its whole box).
 */
export function shadowTriangles(id, stowed = false) {
  const ck = stowed ? `${id}:stowed` : id;
  if (shadowCache.has(ck)) return shadowCache.get(ck);
  const out = [];
  for (const [x0, y0, z0, x1, y1, z1] of craftBoxes(id, stowed)) {
    const c = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    for (const f of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7]]) out.push([c[f[0]], c[f[1]], c[f[2]]], [c[f[0]], c[f[2]], c[f[3]]]);
  }
  shadowCache.set(ck, out);
  return out;
}

// ───────── the level of detail ─────────
/**
 * The craft's length on a 320-pixel-wide picture at which the full model is drawn: from `up` pixels, back to the light one under `down` (between, whichever it
 * was: no flicker); a rival is full only close (a fifth of the picture or more), the player's own craft nearly always (its own pair: it is the one looked at).
 */
export const LOD = { up: 120, down: 100, ownUp: 48, ownDown: 36 };
/** The length of a craft on the screen (pixels of a 320 wide picture) at a distance (m) and field of view (rad). */
export const screenLength = (lengthM, distM, fov) => (160 / Math.tan(fov / 2)) * lengthM / Math.max(0.5, distM);
/** The level of detail for a craft that is px pixels long, the one it had (0 full, 1 light); own: the player's. */
export function pickLod(px, was = 1, own = false) {
  const up = own ? LOD.ownUp : LOD.up, down = own ? LOD.ownDown : LOD.down;
  return was === 0 ? (px < down ? 1 : 0) : px >= up ? 0 : 1;
}

// ───────── what the race wants of a craft ─────────
/** The area (m^2) of the union of a craft's collision boxes seen from above (sampled at 0.1 m). */
export function footprintArea(boxes) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const b of boxes) { x0 = Math.min(x0, b[0]); x1 = Math.max(x1, b[3]); y0 = Math.min(y0, b[1]); y1 = Math.max(y1, b[4]); }
  const h = 0.1;
  let n = 0;
  for (let x = x0 + h / 2; x < x1; x += h) for (let y = y0 + h / 2; y < y1; y += h) if (boxes.some((b) => x >= b[0] && x <= b[3] && y >= b[1] && y <= b[4])) n++;
  return n * h * h;
}
const specCache = new Map();
/**
 * What the handling takes from a craft: { hover (m: the clearance, the height the speeder floats at), radius (m, for knocks: the circle of
 * the footprint's area, a bit under, since a long craft's corners are not its middle), length, beam, boxes (the collision boxes, [x0, y0, z0,
 * x1, y1, z1]), radiusStowed (the radius without the skids' boxes: the same for the tile and the saucer), seat, cog, chase, scale (its size against the placeholder's, for the camera's hint) }; null for the placeholder.
 */
export function craftSpec(id) {
  const M = MODELS[id];
  if (!M) return null;
  let s = specCache.get(id);
  if (s) return s;
  const L = M.landmarks, boxes = L.collision.boxes.map((b) => b.box);
  const radiusOf = (bx) => +(0.7 * Math.sqrt(footprintArea(bx) / Math.PI)).toFixed(2);
  s = { id, hover: L.hover.clearance, radius: radiusOf(boxes), radiusStowed: radiusOf(craftBoxes(id, true)), length: M.dimensions.length, beam: M.dimensions.beam, height: M.dimensions.height, boxes, seat: L.seat, cog: L.cog, chase: L.chase };
  specCache.set(id, s);
  return s;
}
/** The placeholder's camera: the chase anchor the speed-feel camera starts from (speedfx.js: FX.cam), for the hint a craft's own chase landmark gives. */
export const CHASE_REF = { back: 12.5, up: 3.6 };
/**
 * What each craft adds to the chase camera on top of its landmark's hint (back: a share of the distance to add, up: meters of height). The camera sits over the
 * craft's own height so the road ahead and the next gate show over it: the placeholder a little higher, the racer and the saucer (long, with a high canopy) more, the
 * sphere (a tall ball) the most and a little nearer, as it is small. Checked on the craft's silhouette (src/flight/camview.js: the stretch of road its body hides
 * ahead of its nose, at rest and at speed) and by the pictures in docs/speeder/.
 */
export const CHASE_LIFT = {
  placeholder: { back: 0, up: 1.1 },
  'hover-racer': { back: 0, up: 1.1 },
  'hover-saucer': { back: 0, up: 1.3 },
  'hover-sphere': { back: -0.12, up: 2.0 },
  // (the four from the Blender session, no cockpit kits yet: low, long hulls like the racer's, a little more up for the Outrigger's long cabin and the Pill's round back)
  'hover-talon': { back: 0, up: 1.1 },
  'hover-outrigger': { back: 0.05, up: 1.3 },
  'hover-eleven': { back: 0, up: 1.1 },
  'hover-pill': { back: 0, up: 1.5 },
};
/**
 * The chase camera's hint from a craft's chase landmark (m behind and above its origin): how much to scale the speed-feel camera's distance behind
 * and how much to add to its height. Half way from the placeholder's to the landmark's, so the speed-feel system (the pull-back, the lowering) stays in charge;
 * then the craft's own lift (CHASE_LIFT) so its body doesn't block the road.
 */
export function chaseHint(id) {
  const s = craftSpec(id), l = CHASE_LIFT[id] || { back: 0, up: 0 };
  if (!s) return { back: 1 + l.back, up: l.up };
  return { back: 1 + 0.5 * (-s.chase[0] / CHASE_REF.back - 1) + l.back, up: 0.5 * (s.chase[2] - CHASE_REF.up) + l.up };
}
