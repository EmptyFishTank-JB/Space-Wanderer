// A parsed .glb (gltf.js) made into what the game draws, walks and collides with, in the game's axes (axes.js). Pure; it runs in the loader's worker.
//
// Every node is one of:
//   - a MARKER: a node with no mesh (a Blender empty: land_N, spawn_<zone>, link_<A>_<B>, door_*, npc_*, seat_*, light_*, cam_*), or a light or a camera;
//   - COLLISION: a node named col_* (col_floor_*, col_ramp_*, col_door_*, or any other solid): a box (its mesh's bounds, turned and sized by the node)
//     and its triangles, never drawn;
//   - a MOVING PART: a mesh node named like a door or a lift (door_*, *_door_*, *_lift, *_hatch*) or with the custom property `moving`: its mesh kept
//     in its own frame, its origin where Blender put it (on the hinge), so the game can turn or slide it;
//   - an INSTANCE: a mesh used by two or more nodes (Blender's linked duplicates and collection instances) or a node with EXT_mesh_gpu_instancing:
//     the mesh stored once (a kit piece), a transform per copy;
//   - STATIC: everything else, merged into one soup and cut into chunks of at most `chunkTris` triangles by a median split (so each chunk has a tight
//     sphere for culling and the card takes it in one upload of a megabyte or two).
// A chunk is the models pass's mesh (gpu-models.js): VERT floats a vertex (x, y, z about the chunk's middle; the face's normal, octahedral; the
// record; the face's plane offset), three a triangle, flat; and a table of records, one per material (or per material and vertex color) used.
import { M4, baseName, toSrgb8 } from './gltf.js';
import { axisMatrix, upOf, toGame, localUp } from './axes.js';
import { VERT, PER_ROW, recordAt, tableFloats, writeGlbRecord, octEncode } from './record.js';

export const BAKE = {
  chunkTris: 16384, // (1.3 MB of vertices: one upload a frame within the budget, a sphere tight enough to cull)
  moving: /(^door_|_door(_|$)|_lift$|_lift_|_hatch(_|$)|^moving_)/i,
  marker: ['land', 'spawn', 'link', 'door', 'npc', 'seat', 'light', 'cam'],
  uniformTol: 2e-3,
};

/** A material as the game lights it: { name, color [r, g, b] (sRGB bytes), kind ('ext', 'lamp' glowing, 'glass'), two (both sides), metallic, roughness, emissive }. */
export function gameMaterial(m) {
  if (!m) return { name: 'default', color: [200, 200, 200], kind: 'ext', two: false, metallic: 0, roughness: 1, emissive: [0, 0, 0] };
  const e = m.emissive || [0, 0, 0], emax = Math.max(e[0], e[1], e[2]), ex = m.extras || {};
  let kind = 'ext', color = [toSrgb8(m.base[0]), toSrgb8(m.base[1]), toSrgb8(m.base[2])];
  if (emax > 0.02) { const k = 1 / Math.max(1, emax); kind = 'lamp'; color = [toSrgb8(e[0] * k), toSrgb8(e[1] * k), toSrgb8(e[2] * k)]; } // (a glow: its own light, whatever the star does; past 1 the float frame brightens it, emissive.js)
  else if (m.unlit) kind = 'lamp';
  else if ((m.alphaMode === 'BLEND' && m.base[3] < 0.95) || /glass|canopy|visor/i.test(m.name)) kind = 'glass';
  if (ex.kind === 'ext' || ex.kind === 'lamp' || ex.kind === 'glass') kind = ex.kind;
  return { name: m.name, color, kind, two: !!m.doubleSided, metallic: m.metallic, roughness: m.roughness, emissive: e.slice(0, 3) };
}

// ───── a growing triangle soup: points (game axes), normals, record keys ─────
class Soup {
  constructor(n = 1024) { this.p = new Float32Array(n * 9); this.n = new Float32Array(n * 3); this.k = new Int32Array(n); this.count = 0; }
  grow() { const c = this.k.length * 2, p = new Float32Array(c * 9), n = new Float32Array(c * 3), k = new Int32Array(c); p.set(this.p); n.set(this.n); k.set(this.k); this.p = p; this.n = n; this.k = k; }
  push(ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, key) {
    if (this.count === this.k.length) this.grow();
    const i = this.count++, o = i * 9;
    this.p[o] = ax; this.p[o + 1] = ay; this.p[o + 2] = az; this.p[o + 3] = bx; this.p[o + 4] = by; this.p[o + 5] = bz; this.p[o + 6] = cx; this.p[o + 7] = cy; this.p[o + 8] = cz;
    this.n[i * 3] = nx; this.n[i * 3 + 1] = ny; this.n[i * 3 + 2] = nz; this.k[i] = key;
  }
}

/**
 * The record keys: one per (material, vertex color) in the asset, each { mat, color, kind, two }. A vertex color (COLOR_0, Blender's color attribute: wear and
 * dirt painted as color areas) multiplies the material's base color, averaged over the face and kept to 5 bits a channel, so a chunk has a few records, not one a face.
 */
class Keys {
  constructor(mats) { this.mats = mats; this.list = []; this.map = new Map(); }
  of(mi, rgb) {
    const M = this.mats[mi] || this.mats.default;
    let id = mi + 1, color = M.color;
    if (rgb && M.kind !== 'lamp') {
      const q = (v) => Math.max(0, Math.min(31, Math.round(v * 31)));
      const r = q(rgb[0]), g = q(rgb[1]), b = q(rgb[2]);
      id = (mi + 1) * 32768 + r * 1024 + g * 32 + b + 1e9;
      if (!this.map.has(id)) color = M.color.map((c, j) => Math.round(c * toSrgbK([r, g, b][j] / 31)));
    }
    let k = this.map.get(id);
    if (k === undefined) { k = this.list.length; this.list.push({ mat: mi, color, kind: M.kind, two: M.two, rough: M.roughness, metal: M.metallic }); this.map.set(id, k); }
    return k;
  }
}
const toSrgbK = (lin) => toSrgb8(lin) / 255;

/**
 * Add a mesh's triangles to a soup. M: the node's world matrix (file axes; null for a mesh kept in its own frame), A: the axes matrix. A face's
 * outward normal is A times the file's counterclockwise cross product, turned over where the node's matrix mirrors (glTF: winding reverses then).
 */
function addMesh(soup, mesh, M, A, keys, matIdx) {
  const flip = M && M4.det3(M) < 0 ? -1 : 1;
  let tris = 0;
  for (const pr of mesh.prims) {
    const P = pr.pos, I = pr.idx, C = pr.col, mi = matIdx(pr.mat);
    const nv = P.length / 3, W = new Float64Array(nv * 3), G = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) {
      let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      if (M) { const wx = M[0] * x + M[4] * y + M[8] * z + M[12], wy = M[1] * x + M[5] * y + M[9] * z + M[13], wz = M[2] * x + M[6] * y + M[10] * z + M[14]; x = wx; y = wy; z = wz; }
      W[v * 3] = x; W[v * 3 + 1] = y; W[v * 3 + 2] = z;
      G[v * 3] = A[0][0] * x + A[0][1] * y + A[0][2] * z; G[v * 3 + 1] = A[1][0] * x + A[1][1] * y + A[1][2] * z; G[v * 3 + 2] = A[2][0] * x + A[2][1] * y + A[2][2] * z;
    }
    for (let t = 0; t + 2 < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      const ux = W[b * 3] - W[a * 3], uy = W[b * 3 + 1] - W[a * 3 + 1], uz = W[b * 3 + 2] - W[a * 3 + 2], vx = W[c * 3] - W[a * 3], vy = W[c * 3 + 1] - W[a * 3 + 1], vz = W[c * 3 + 2] - W[a * 3 + 2];
      let nx = (uy * vz - uz * vy) * flip, ny = (uz * vx - ux * vz) * flip, nz = (ux * vy - uy * vx) * flip;
      const l = Math.hypot(nx, ny, nz);
      if (!(l > 1e-12)) continue; // (a sliver: no face to draw)
      nx /= l; ny /= l; nz /= l;
      const gx = A[0][0] * nx + A[0][1] * ny + A[0][2] * nz, gy = A[1][0] * nx + A[1][1] * ny + A[1][2] * nz, gz = A[2][0] * nx + A[2][1] * ny + A[2][2] * nz;
      const rgb = C ? [(C[a * 3] + C[b * 3] + C[c * 3]) / 3, (C[a * 3 + 1] + C[b * 3 + 1] + C[c * 3 + 1]) / 3, (C[a * 3 + 2] + C[b * 3 + 2] + C[c * 3 + 2]) / 3] : null;
      soup.push(G[a * 3], G[a * 3 + 1], G[a * 3 + 2], G[b * 3], G[b * 3 + 1], G[b * 3 + 2], G[c * 3], G[c * 3 + 1], G[c * 3 + 2], gx, gy, gz, keys.of(mi, rgb));
      tris++;
    }
  }
  return tris;
}

/** The soup's triangles cut into groups of at most maxTris by a median split along the longest side of their middles' box: [Uint32Array of triangle ids]. */
export function splitSoup(soup, maxTris = BAKE.chunkTris) {
  const n = soup.count, cen = new Float32Array(n * 3), P = soup.p;
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) cen[i * 3 + c] = (P[i * 9 + c] + P[i * 9 + 3 + c] + P[i * 9 + 6 + c]) / 3;
  const ids = new Uint32Array(n);
  for (let i = 0; i < n; i++) ids[i] = i;
  // (in place: each range split at its median by a quickselect along its longest side, not sorted; a million and a half triangles in well under a second)
  const out = [], stack = n ? [[0, n]] : [];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a <= maxTris) { out.push(ids.slice(a, b)); continue; }
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = a; k < b; k++) { const i = ids[k] * 3; for (let c = 0; c < 3; c++) { const v = cen[i + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; } }
    const ax = hi[0] - lo[0] >= hi[1] - lo[1] && hi[0] - lo[0] >= hi[2] - lo[2] ? 0 : hi[1] - lo[1] >= hi[2] - lo[2] ? 1 : 2, mid = (a + b) >> 1;
    select(ids, a, b - 1, mid, cen, ax);
    stack.push([a, mid], [mid, b]);
  }
  return out;
}
/** Hoare's quickselect: ids[lo..hi] reordered so ids[k] is the k-th by its middle's coordinate on axis ax, smaller ones before it, larger after. */
function select(ids, lo, hi, k, cen, ax) {
  while (hi > lo) {
    const m = (lo + hi) >> 1, a = cen[ids[lo] * 3 + ax], b = cen[ids[m] * 3 + ax], c = cen[ids[hi] * 3 + ax];
    const pv = a < b ? (b < c ? b : a < c ? c : a) : a < c ? a : b < c ? c : b; // (the median of three)
    let i = lo, j = hi;
    while (i <= j) {
      while (cen[ids[i] * 3 + ax] < pv) i++;
      while (cen[ids[j] * 3 + ax] > pv) j--;
      if (i <= j) { const t = ids[i]; ids[i] = ids[j]; ids[j] = t; i++; j--; }
    }
    if (k <= j) hi = j; else if (k >= i) lo = i; else return;
  }
}

/**
 * A chunk made of some of a soup's triangles: { verts (Float32Array, VERT floats a vertex), table (Float32Array of records), nVerts, tris, nRecs, center
 * [x, y, z], radius, lo, hi, bytes }. Its points are about its middle (so float32 holds them to a fraction of a millimeter, and a culling sphere is tight).
 */
export function makeChunk(soup, ids, keys) {
  const P = soup.p, N = soup.n, K = soup.k, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const i of ids) for (let k = 0; k < 9; k++) { const v = P[i * 9 + k], c = k % 3; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const local = new Map(), recs = [];
  const verts = new Float32Array(ids.length * 3 * VERT);
  let o = 0, r2 = 0;
  for (const i of ids) {
    let rec = local.get(K[i]);
    if (rec === undefined) { rec = recs.length; recs.push(K[i]); local.set(K[i], rec); }
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2], [ou, ov] = octEncode(nx, ny, nz);
    const ax = Math.fround(P[i * 9] - c[0]), ay = Math.fround(P[i * 9 + 1] - c[1]), az = Math.fround(P[i * 9 + 2] - c[2]);
    const d = ax * nx + ay * ny + az * nz; // (the plane's offset, the same at all three corners: the cull is the same for the whole face)
    for (let k = 0; k < 3; k++) {
      const x = P[i * 9 + k * 3] - c[0], y = P[i * 9 + k * 3 + 1] - c[1], z = P[i * 9 + k * 3 + 2] - c[2];
      verts[o] = x; verts[o + 1] = y; verts[o + 2] = z; verts[o + 3] = ou; verts[o + 4] = ov; verts[o + 5] = rec; verts[o + 6] = d;
      o += VERT;
      const q = x * x + y * y + z * z; if (q > r2) r2 = q;
    }
  }
  const table = new Float32Array(tableFloats(recs.length));
  recs.forEach((k, j) => { const R = keys.list[k]; writeGlbRecord(table, recordAt(j), R.color, R.kind, R.two, R.rough, R.metal); }); // (its roughness and metalness: the sky light's reflection, gpu-models-glsl.js)
  return { verts, table, nVerts: ids.length * 3, tris: ids.length, nRecs: recs.length, center: c, radius: Math.sqrt(r2) || 0.01, lo, hi, bytes: verts.byteLength + table.byteLength, keys: recs };
}

const chunksOf = (soup, keys, maxTris) => splitSoup(soup, maxTris).map((ids) => makeChunk(soup, ids, keys));

/** A 4 x 4 (file axes) as the game's: { R (9, rows), s, t [3], uniform } where R is orthogonal (maybe a mirror) when uniform. */
export function gameXf(M, A) {
  const B = [[M[0], M[4], M[8]], [M[1], M[5], M[9]], [M[2], M[6], M[10]]];
  // G = A B A^T
  const AB = A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const G = AB.map((r) => [0, 1, 2].map((j) => r[0] * A[j][0] + r[1] * A[j][1] + r[2] * A[j][2]));
  const det = G[0][0] * (G[1][1] * G[2][2] - G[1][2] * G[2][1]) - G[0][1] * (G[1][0] * G[2][2] - G[1][2] * G[2][0]) + G[0][2] * (G[1][0] * G[2][1] - G[1][1] * G[2][0]);
  const s = Math.cbrt(Math.abs(det)) || 0, R = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R.push(s ? G[i][j] / s : 0);
  let err = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let d = 0; for (let k = 0; k < 3; k++) d += R[i * 3 + k] * R[j * 3 + k]; err = Math.max(err, Math.abs(d - (i === j ? 1 : 0))); }
  return { R, s, t: toGame(A, [M[12], M[13], M[14]]), uniform: s > 1e-9 && err < BAKE.uniformTol };
}

const kindOfMarker = (name) => { const b = baseName(name), p = b.split('_')[0].toLowerCase(); return BAKE.marker.includes(p) ? p : 'empty'; };
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * The asset: {
 *   up, materials (gameMaterial each), chunks (the static soup's), meshes ([{ name, kit (its kit name or null), chunks, radius }]: the instanced and moving
 *   meshes, each in its own frame), instances ([{ mesh, node, R, s, t }]), parts ([{ name, mesh, R, s, t, parent (a part's name or null), extras }]),
 *   markers ([{ name, kind, p, f, r, u, yaw, extras, light? }]), collision ([{ name, kind ('floor', 'ramp', 'door', 'solid'), c, ax [3 unit axes], h [3], tris (Float32Array, 9 a face) }]),
 *   lo, hi, radius (about the origin), stats
 * }. opts: { up ('auto', 'y', 'z', 'game'), yawDeg, chunkTris }.
 */
export function bakeAsset(doc, opts = {}) {
  const up = upOf(doc, opts.up || 'auto'), A = axisMatrix(up, opts.yawDeg || 0), maxTris = opts.chunkTris || BAKE.chunkTris;
  const mats = doc.materials.map(gameMaterial);
  mats.default = gameMaterial(null);
  const matIdx = (i) => (i >= 0 && i < mats.length ? i : -1);
  const keys = new Keys(mats);
  const markers = [], collision = [], parts = [], instances = [], meshes = [], meshOf = new Map(), lightOf = doc.lights || [];
  // how many drawn nodes use each mesh (a mesh used twice or more is a kit piece, stored once)
  const uses = new Map();
  const drawn = (n) => n.mesh >= 0 && !/^col_/i.test(baseName(n.name));
  for (const n of doc.nodes) if (drawn(n) && !BAKE.moving.test(baseName(n.name)) && !(n.extras && n.extras.moving)) uses.set(n.mesh, (uses.get(n.mesh) || 0) + (n.inst ? n.inst.length : 1));
  const statics = new Soup(4096);
  let staticTris = 0;
  const lMesh = (mi, B) => {
    // a mesh in its own frame (B: a linear map baked into it, for a moving part with an uneven scale), its chunks once
    const key = B ? `${mi}:${Array.from(B).join(',')}` : mi;
    if (meshOf.has(key)) return meshOf.get(key);
    const soup = new Soup(256), src = doc.meshes[mi];
    addMesh(soup, src, B || null, A, keys, matIdx);
    const ch = chunksOf(soup, keys, maxTris);
    let r = 0;
    for (const c of ch) r = Math.max(r, Math.hypot(...c.center) + c.radius);
    const firstUser = doc.nodes.find((n) => n.mesh === mi);
    const kit = /^kit_/i.test(src.name) ? baseName(src.name) : firstUser && /^kit_/i.test(baseName(firstUser.name)) ? baseName(firstUser.name) : null;
    const id = meshes.push({ name: src.name, kit, chunks: ch, radius: r, tris: soup.count }) - 1;
    meshOf.set(key, id);
    return id;
  };
  const markerOf = (n, kind, extra = {}) => {
    const W = n.world, p = toGame(A, [W[12], W[13], W[14]]), f = norm(toGame(A, M4.dir(W, [1, 0, 0]))), u = norm(toGame(A, M4.dir(W, localUp(up)))), r = norm(cross(u, f));
    return { name: n.name, base: baseName(n.name), kind, p, f, r, u, yaw: Math.atan2(f[1], f[0]), extras: n.extras || null, ...extra };
  };
  for (const n of doc.nodes) {
    const b = baseName(n.name);
    if (n.light >= 0) { const L = lightOf[n.light] || {}; markers.push(markerOf(n, 'light', { light: { type: L.type, color: L.color, intensity: L.intensity, range: L.range } })); continue; }
    if (n.mesh < 0) { if (n.camera >= 0 && !/^cam_/i.test(b)) markers.push(markerOf(n, 'cam')); else if (n.children && n.children.length && kindOfMarker(n.name) === 'empty') continue; else markers.push(markerOf(n, kindOfMarker(n.name))); continue; }
    if (/^col_/i.test(b)) { collision.push(collisionOf(doc.meshes[n.mesh], n, A)); continue; }
    const worlds = n.inst || [n.world];
    if (BAKE.moving.test(b) || (n.extras && n.extras.moving)) {
      for (const W of worlds) {
        const x = gameXf(W, A);
        if (x.uniform) parts.push({ name: n.name, base: b, mesh: lMesh(n.mesh), R: x.R, s: x.s, t: x.t, parent: null, parentNode: n.parent, extras: n.extras || null });
        else { const L = Float64Array.from(W); L[12] = L[13] = L[14] = 0; parts.push({ name: n.name, base: b, mesh: lMesh(n.mesh, L), R: [1, 0, 0, 0, 1, 0, 0, 0, 1], s: 1, t: x.t, parent: null, parentNode: n.parent, extras: n.extras || null }); }
      }
      continue;
    }
    if ((uses.get(n.mesh) || 0) >= 2 || /^kit_/i.test(b) || /^kit_/i.test(doc.meshes[n.mesh].name)) { // (used twice or more, or named a kit piece: stored once, placed by transform)
      for (const W of worlds) {
        const x = gameXf(W, A);
        if (x.uniform) instances.push({ mesh: lMesh(n.mesh), node: n.name, R: x.R, s: x.s, t: x.t });
        else staticTris += addMesh(statics, doc.meshes[n.mesh], W, A, keys, matIdx); // (an uneven scale: merged with the static soup)
      }
      continue;
    }
    for (const W of worlds) staticTris += addMesh(statics, doc.meshes[n.mesh], W, A, keys, matIdx);
  }
  // a moving part riding on another (a hatch on its lift): its parent's name
  const partByNode = new Map(doc.nodes.map((n) => [n.index, n.name]));
  for (const p of parts) { const pn = p.parentNode >= 0 ? partByNode.get(p.parentNode) : null; p.parent = pn && parts.some((q) => q.name === pn) ? pn : null; delete p.parentNode; }
  const chunks = chunksOf(statics, keys, maxTris);
  // bounds: the static chunks, the parts and the instances (by their spheres)
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], grow = (c, r) => { for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c[k] - r); hi[k] = Math.max(hi[k], c[k] + r); } };
  for (const c of chunks) { for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c.lo[k]); hi[k] = Math.max(hi[k], c.hi[k]); } }
  for (const q of [...instances, ...parts]) grow(q.t, meshes[q.mesh].radius * q.s);
  for (const c of collision) for (let k = 0; k < 3; k++) { const e = Math.abs(c.ax[0][k]) * c.h[0] + Math.abs(c.ax[1][k]) * c.h[1] + Math.abs(c.ax[2][k]) * c.h[2]; lo[k] = Math.min(lo[k], c.c[k] - e); hi[k] = Math.max(hi[k], c.c[k] + e); } // (a box's own extent along each axis)
  if (!Number.isFinite(lo[0])) { lo.fill(0); hi.fill(0); }
  let radius = 0;
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) radius = Math.max(radius, Math.hypot(x, y, z));
  const bytesOf = (list) => list.reduce((s, c) => s + c.bytes, 0);
  const meshBytes = meshes.reduce((s, m) => s + bytesOf(m.chunks), 0), instTris = instances.reduce((s, q) => s + meshes[q.mesh].tris, 0);
  const stats = {
    up, staticTris, chunks: chunks.length, meshes: meshes.length, instances: instances.length, parts: parts.length, markers: markers.length, collision: collision.length,
    uniqueTris: staticTris + meshes.reduce((s, m) => s + m.tris, 0), drawnTris: staticTris + instTris + parts.reduce((s, q) => s + meshes[q.mesh].tris, 0),
    bytes: bytesOf(chunks) + meshBytes, records: keys.list.length, fileTris: doc.stats.tris, skipped: doc.stats.skipped, meshoptViews: doc.stats.meshoptViews || 0,
  };
  return { up, materials: mats.slice(), chunks, meshes, instances, parts, markers, collision, lo, hi, radius, stats, extras: doc.extras || {} };
}

/** A col_* node: its box (the mesh's own bounds, through the node's transform, in the game's axes) and its triangles (game axes, 9 floats a face). */
function collisionOf(mesh, n, A) {
  const b = baseName(n.name).toLowerCase(), kind = /^col_floor/.test(b) ? 'floor' : /^col_ramp|^col_stair/.test(b) ? 'ramp' : /^col_door/.test(b) ? 'door' : 'solid';
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], tris = [], W = n.world;
  for (const pr of mesh.prims) {
    const P = pr.pos;
    for (let v = 0; v < P.length; v += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[v + k]); hi[k] = Math.max(hi[k], P[v + k]); }
    for (let t = 0; t + 2 < pr.idx.length; t += 3) for (let k = 0; k < 3; k++) { const i = pr.idx[t + k] * 3; tris.push(...toGame(A, M4.point(W, [P[i], P[i + 1], P[i + 2]]))); }
  }
  const cl = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], hl = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2];
  const c = toGame(A, M4.point(W, cl)), ax = [], h = [];
  for (let k = 0; k < 3; k++) { const e = [0, 0, 0]; e[k] = 1; const d = toGame(A, M4.dir(W, e)), l = Math.hypot(d[0], d[1], d[2]) || 1; ax.push([d[0] / l, d[1] / l, d[2] / l]); h.push(hl[k] * l); }
  return { name: n.name, base: baseName(n.name), kind, c, ax, h, tris: Float32Array.from(tris), extras: n.extras || null };
}

/** Every typed array in an asset (the worker's transfer list). */
export function transfersOf(asset) {
  const out = [];
  const add = (c) => { out.push(c.verts.buffer, c.table.buffer); };
  for (const c of asset.chunks) add(c);
  for (const m of asset.meshes) for (const c of m.chunks) add(c);
  for (const c of asset.collision) out.push(c.tris.buffer);
  return out;
}

export { PER_ROW };
