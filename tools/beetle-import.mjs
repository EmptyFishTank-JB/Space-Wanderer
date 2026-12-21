#!/usr/bin/env node
// The Trailglass Beetle (assets/vehicles/trailglass-beetle/, the user's own Blender model; assets/vehicles/TRAILGLASS_BEETLE_HANDOVER.md is the
// spec) brought into the game as a module the game can import anywhere, in the browser or in node: src/vehicles/data/trailglass-beetle.js.
// The exports are never touched (this reads them): run it again when they change.
//
//     node tools/beetle-import.mjs            (writes the module)
//     node tools/beetle-import.mjs --check    (says whether the module is the one the exports make; exit 1 if not)
//
// What is in the module (a manifest and one base64 binary: the same two-part shape as src/models/hd/*.js):
//   - three levels of the outside: `near` (the full model's faces that are big enough to be seen at the game's own 320 x 180 from close by: a face under a few
//     square centimeters is a sub-pixel greeble from inside the cab, so it was dropped (now every face is kept, KEEP_ALL: see keepFace): the exports' own geometry is not edited),
//     `lod1` and `lod2` (the exports' own light versions, whole);
//   - the `inside` of the cabin, in its own level (the near one only: it is drawn from inside or close by);
//   - the parts' table (name, group, origin, parent, where its faces are), the materials as the game draws them (a flat color; a lamp wired to its switches; glass),
//     the layout (moves, switches, lights, points, suspension, readouts) and the cabin's walkable floor, worked out of the inside's geometry (a grid of cells: free or not).
// Corners are whole numbers (meters x 10000 as in the exports), faces keep their corners (a polygon stays a polygon: the card's record is per polygon).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SWITCHES } from '../src/vehicles/beetle-switches.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'assets/vehicles/trailglass-beetle');
const OUT = path.join(root, 'src/vehicles/data/trailglass-beetle.js');

/** The smallest face (m2) each group keeps in the near level: what is under it is a bolt, a thread or a vent slot, a pixel or less from the cab's own eye. */
export const KEEP_AREA = { outside: 3e-4, inside: 1.5e-4, wheels: 1e-3, springs: 3e-4, hooks: 3e-4, frit: 3e-4 };
/**
 * A face is also kept when its longest edge is at least this long (m), whatever its area: a long thin strip (a dash's top trim, a bevel, a window frame's lip) is under the area
 * threshold yet is seen as a line; dropping it left gaps in the trim (docs/vehicles/beetle/trim-fix/). Glass tiles are not counted by this rule (a mesh of 22000 small tiles, no trim).
 */
export const KEEP_EDGE = 0.015;
/**
 * Owner decision (2026-12-21): the card draws the Beetle whole, every face of the export (the owner's graphics card handles it). The area and edge rules above stay as the thinning a
 * slower path (the processor renderer) may ask for: keepFace(..., thin = true).
 */
export const KEEP_ALL = true;
/** The switches that drive their lamps to full (the others glow low): the brakes' and the signals' paints are low with the markers and the headlights. */
const BRIGHT = new Set(['brake_lights', 'turn_port', 'turn_stbd', 'cabin_green', 'cabin_red']);
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const sha = (p) => crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');

function readAll() {
  const J = (f) => JSON.parse(fs.readFileSync(path.join(SRC, f), 'utf8'));
  return { geo: [J('geometry.json'), J('geometry-lod1.json'), J('geometry-lod2.json')], materials: J('materials.json').materials, layout: J('layout.json') };
}

/** The materials as the game draws them: [{ name, color, kind: ext | lamp | glass, sw?: [bright, low] (indices into SWITCHES), alpha? }]. */
export function gameMaterials(names, materials, layout) {
  const lampOf = {};
  for (const [sw, paints] of Object.entries(layout.switches)) {
    if (sw === 'cabin_air') { lampOf.PressureGreen = [...(lampOf.PressureGreen || []), 'cabin_green']; lampOf.PressureRed = [...(lampOf.PressureRed || []), 'cabin_red']; continue; }
    for (const p of paints) (lampOf[p] = lampOf[p] || []).push(sw);
  }
  return names.map((name) => {
    const m = materials[name] || { color: '#808080' };
    const color = hex(m.color);
    if (lampOf[name]) {
      const l = lampOf[name], bright = l.find((s) => BRIGHT.has(s)) || l[0], low = l.find((s) => s !== bright);
      return { name, color, kind: 'lamp', sw: [SWITCHES.indexOf(bright), low ? SWITCHES.indexOf(low) : -1] };
    }
    if (m.emissive) return { name, color, kind: 'lamp' };
    if (m.alpha != null && m.alpha < 1) return { name, color, kind: 'glass', alpha: m.alpha };
    return { name, color, kind: 'ext' };
  });
}

/** The longest edge (m) of a face. */
export function longestEdge(V, S, f) {
  let m = 0;
  for (let i = 1; i < f.length; i++) {
    const a = i, b = i === f.length - 1 ? 1 : i + 1;
    m = Math.max(m, Math.hypot((V[f[a] * 3] - V[f[b] * 3]) / S, (V[f[a] * 3 + 1] - V[f[b] * 3 + 1]) / S, (V[f[a] * 3 + 2] - V[f[b] * 3 + 2]) / S));
  }
  return m;
}

/** Whether the near and inside levels keep a face: its area is over the group's threshold, or (but a glass tile) its longest edge is at least KEEP_EDGE. */
export function keepFace(group, area, longest, glass, thin = !KEEP_ALL) {
  if (!thin) return true;
  return area >= (KEEP_AREA[group] ?? 3e-4) || (!glass && longest >= KEEP_EDGE);
}

function areaOf(V, S, f) {
  let ax = 0, ay = 0, az = 0;
  const P = (i) => [V[f[i] * 3] / S, V[f[i] * 3 + 1] / S, V[f[i] * 3 + 2] / S], o = P(1);
  for (let i = 2; i < f.length - 1; i++) {
    const a = P(i), b = P(i + 1), u = [a[0] - o[0], a[1] - o[1], a[2] - o[2]], w = [b[0] - o[0], b[1] - o[1], b[2] - o[2]];
    ax += u[1] * w[2] - u[2] * w[1]; ay += u[2] * w[0] - u[0] * w[2]; az += u[0] * w[1] - u[1] * w[0];
  }
  return Math.hypot(ax, ay, az) / 2;
}

/**
 * One level, packed: { verts: Int32 (xyz), stream: Uint32 ([material, corners, ...indices] a face), parts: [{ name, group, origin, parent, start (uint32s into the stream), nf, ns }] }.
 * keep(part, area, face): whether a face is kept (an area test); the corners are welded to one list.
 */
function packLevel(geo, matIdx, pick, keep) {
  const V = geo.vertices, S = geo.scale, map = new Map(), verts = [], stream = [], parts = [];
  const corner = (i) => { let k = map.get(i); if (k === undefined) { k = verts.length / 3; map.set(i, k); verts.push(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]); } return k; };
  for (const p of geo.parts) {
    if (!pick(p)) continue;
    const start = stream.length, row = { name: p.name, group: p.group };
    if (p.origin) row.origin = p.origin;
    if (p.parent) row.parent = p.parent;
    let nf = 0, ns = 0;
    for (const list of [p.faces, p.sheets || []]) {
      for (const f of list) {
        if (keep && !keep(p, areaOf(V, S, f), f)) continue;
        stream.push(matIdx.get(geo.materials[f[0]]), f.length - 1);
        for (let i = 1; i < f.length; i++) stream.push(corner(f[i]));
        if (list === p.faces) nf++; else ns++;
      }
      if (list === p.faces) row.nf = nf;
    }
    row.nf = nf; row.ns = ns; row.start = start;
    if (nf + ns) parts.push(row);
  }
  return { verts: Int32Array.from(verts), stream: Uint32Array.from(stream), parts };
}

/** The cabin's floor as a grid of cells (0.05 m): 1 where a person of the walking radius can stand, 0 where fittings or walls are (or no floor): worked from the inside's near faces. */
export function cabinGrid(geo, floor) {
  const V = geo.vertices, S = geo.scale, cell = 0.05, x0 = -0.8, y0 = -1.3, nx = Math.round((3.7 - x0) / cell), ny = Math.round(2.6 / cell);
  const blocked = new Uint8Array(nx * ny);
  const lo = floor + 0.2, hi = floor + 1.45; // (what a standing body meets: above the knees, under the head)
  const P = (i) => [V[i * 3] / S, V[i * 3 + 1] / S, V[i * 3 + 2] / S];
  for (const p of geo.parts) {
    if (!['inside', 'outside'].includes(p.group) || (p.group === 'outside' && !/^(frame|shell|window_frames|flatbed|tail)$/.test(p.name))) continue;
    if (p.name === 'overhead_storage' || p.name === 'overhead_lid') continue;
    for (const list of [p.faces, p.sheets || []]) for (const f of list) {
      const pts = [];
      for (let i = 1; i < f.length; i++) pts.push(P(f[i]));
      let zmin = 1e9, zmax = -1e9;
      for (const q of pts) { zmin = Math.min(zmin, q[2]); zmax = Math.max(zmax, q[2]); }
      if (zmax < lo || zmin > hi) continue;
      if (areaOf(V, S, f) < 6e-4) continue; // (a greeble: not a thing to walk round)
      // the polygon's footprint, by its corners and a few samples along its edges and across (the cells it touches)
      const mark = (x, y) => { const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell); if (i >= 0 && j >= 0 && i < nx && j < ny) blocked[j * nx + i] = 1; };
      const o = pts[0];
      for (let a = 1; a + 1 < pts.length; a++) {
        const A = pts[a], B = pts[a + 1], n = Math.ceil(Math.max(Math.hypot(A[0] - o[0], A[1] - o[1]), Math.hypot(B[0] - o[0], B[1] - o[1])) / 0.02) + 1;
        for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) { const s = u / n, t = v / n; mark(o[0] + (A[0] - o[0]) * s + (B[0] - o[0]) * t, o[1] + (A[1] - o[1]) * s + (B[1] - o[1]) * t); }
      }
    }
  }
  return { cell, x0, y0, nx, ny, blocked, floor };
}

/** The walkable region: the cells of the cabin reachable from where a person stands (the aisle between the seats), set 1; everything else 0. Dilated by the body's radius first. */
export function reachable(grid, startXY, radius = 0.13) {
  const { cell, x0, y0, nx, ny, blocked } = grid, r = Math.ceil(radius / cell), solid = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let hit = blocked[j * nx + i];
    for (let dj = -r; dj <= r && !hit; dj++) for (let di = -r; di <= r; di++) {
      if (di * di + dj * dj > r * r) continue;
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= ny || blocked[b * nx + a]) { hit = 1; break; }
    }
    solid[j * nx + i] = hit;
  }
  const free = new Uint8Array(nx * ny), q = [];
  const si = Math.floor((startXY[0] - x0) / cell), sj = Math.floor((startXY[1] - y0) / cell);
  if (!solid[sj * nx + si]) { q.push([si, sj]); free[sj * nx + si] = 1; }
  while (q.length) {
    const [i, j] = q.pop();
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (a >= 0 && b >= 0 && a < nx && b < ny && !solid[b * nx + a] && !free[b * nx + a]) { free[b * nx + a] = 1; q.push([a, b]); }
  }
  return free;
}

export function build() {
  const { geo, materials, layout } = readAll();
  const names = geo[0].materials, matIdx = new Map(names.map((n, i) => [n, i]));
  const mats = gameMaterials(names, materials, layout);
  const isAlpha = (f, g) => mats[matIdx.get(g.materials[f[0]])].kind === 'glass';
  const levels = [], bins = [];
  const add = (name, L, extra = {}) => { levels.push({ name, ...extra, nverts: L.verts.length / 3, nface: L.parts.reduce((n, p) => n + p.nf + p.ns, 0), parts: L.parts, _L: L }); };
  const g0 = geo[0], outsideGroups = new Set(['outside', 'wheels', 'springs', 'hooks']);
  const keepArea = (p, a, f) => keepFace(p.group, a, longestEdge(g0.vertices, g0.scale, f), isAlpha(f, g0));
  add('near', packLevel(g0, matIdx, (p) => outsideGroups.has(p.group), keepArea), { what: 'outside, wheels, springs, hooks: every face' });
  add('inside', packLevel(g0, matIdx, (p) => p.group === 'inside' || p.group === 'frit', keepArea), { what: 'the cabin' });
  add('lod1', packLevel(geo[1], matIdx, (p) => outsideGroups.has(p.group), null), { what: 'the exports\' own lod1' });
  add('lod2', packLevel(geo[2], matIdx, (p) => outsideGroups.has(p.group), null), { what: 'the exports\' own lod2' });
  // the cabin's floor
  const floor = 1.56, grid = cabinGrid(g0, floor), free = reachable(grid, [1.3, 0.0]);
  // the two side doors' ways in from the aisle (the step wells between the benches: x 0.42 to 0.82, out to the doors' sills at 1.25) and the aisle between the seats (to the dash) are free too
  for (let j = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++) { const x = grid.x0 + (i + 0.5) * grid.cell, y = grid.y0 + (j + 0.5) * grid.cell; if ((x > 0.42 && x < 0.82 && Math.abs(y) < 1.25) || (x > 1.4 && x < 2.9 && Math.abs(y) < 0.18)) free[j * grid.nx + i] = 1; }
  // sections
  let off = 0; const chunks = [];
  const put = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); const at = off; chunks.push(b); off += b.length; return [at, b.length]; };
  for (const L of levels) { L.sections = { pos: put(L._L.verts), faces: put(L._L.stream) }; delete L._L; }
  const floorBits = Uint8Array.from(free); const floorSec = put(floorBits);
  const manifest = {
    assetType: 'beetle', schema: 1, id: 'trailglass-beetle', scale: g0.scale, bounds: g0.bounds,
    switches: SWITCHES, materials: mats, levels,
    layout: { moves: layout.moves, switches: layout.switches, points: layout.points, suspension: layout.suspension, readouts: layout.readouts, lights: layout.lights },
    cabin: { floor, cell: grid.cell, x0: grid.x0, y0: grid.y0, nx: grid.nx, ny: grid.ny, free: floorSec },
    source: Object.fromEntries(['geometry.json', 'geometry-lod1.json', 'geometry-lod2.json', 'materials.json', 'layout.json'].map((f) => [f, sha(path.join(SRC, f))])),
  };
  const text = `// The Trailglass Beetle (assets/vehicles/trailglass-beetle/), packed by tools/beetle-import.mjs: do not edit; run it again when the exports move.\nexport const MANIFEST = ${JSON.stringify(manifest)};\nexport const BIN = '${Buffer.concat(chunks).toString('base64')}';\n`;
  return { text, manifest };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { text, manifest } = build();
  if (process.argv.includes('--check')) {
    const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    console.log(now === text ? 'trailglass-beetle.js is current' : 'trailglass-beetle.js is OUT OF DATE: run node tools/beetle-import.mjs');
    process.exit(now === text ? 0 : 1);
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  for (const L of manifest.levels) console.log(`${L.name}: ${L.nface} faces, ${L.nverts} corners, ${L.parts.length} parts`);
  const free = manifest.cabin; console.log(`cabin grid ${free.nx} x ${free.ny}; module ${(text.length / 1e6).toFixed(1)} MB`);
}
