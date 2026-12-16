// A tube track from Blender (assets/models/<track-id>/: track.json, geometry.json, materials.json, textures/*.png; the format is in
// assets/models/README.md, "Tracks") checked and packed as a module the game can import anywhere, in the browser or in node:
// src/tracks/data/<id>.js. Called by tools/model-import.mjs for a folder whose geometry.json says assetType "track". Nothing here is wired
// into the racing: the generated module is what the tube racing reads (README, "Importing a track").
//
// Errors are thrown (the first one found, said in the file's words); things that are only worth a look come back as `warnings`.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { decodePng } from './png.mjs';
import { pack } from '../src/walk/raster.js';
import { wallAt, sectionOf } from '../src/flight/tubetrack.js';

export const SCALE = 10000;      // vertices: meters x 10000, as the vehicles' modules have them
export const UV_SCALE = 1000;    // texel coordinates: x 1000
export const FILES = ['track.json', 'geometry.json', 'materials.json'];
/** What the checks hold a track to. */
export const LIMITS = {
  spacing: [1.9, 5.25],   // m between neighboring ride-line points ("every 2 to 5 m", a rounding's worth over)
  minRadius: 16,          // m: the tightest bend of the line (the circle through three neighbors)
  minHalfHeight: 24,      // m: hh, the round tube's radius
  maxTurn: 20,            // degrees of turn from one segment to the next (the seam included: the loop closes in tangent)
  maxTwist: 12,           // degrees the up vector turns from one point to the next (the seam included: the loop closes in up)
  upUnit: 2e-3,           // |up| - 1
  upSquare: 0.05,         // |up . tangent|
  onLine: 0.25,           // m a start or checkpoint marker may be off the line (a grid slot or a pickup may be anywhere inside the cross-section instead)
  startAt: 0.05,          // m the start marker may be off the origin
  nearTris: 3000, lod1Tris: 800, // warn over these in a chunk
  maxTexture: 64,         // px, a side
};
export const SECTIONS = ['tube', 'half', 'trough'];
/** The materials the game knows by role (the geometry's faces name one of these; others are drawn as `wall` and warned about). */
export const ROLES = ['wall', 'floor_guide', 'frame', 'glass', 'rail', 'light_strip'];
/** The markers that may lie anywhere inside the ride space (the rest are on the line): the grid slots and the power-ups. */
export const FREE_MARKER = /^(grid_[1-8]|pickup_(boost|overcharge)_.+)$/;
const MARKER = /^(start|check_\d+|pickup_boost_[A-Za-z0-9_]+|pickup_overcharge_[A-Za-z0-9_]+|grid_[1-8])$/;
const CHUNK = /^seg_(\d{3,})(_lod1)?(_out)?$/;

const D2R = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) / D2R;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const vec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(num);
const r4 = (v) => Math.round(v * SCALE) / SCALE;

/** The point on the closed line nearest to p: { d (m away), i (the segment it is on, from point i to i + 1), s (m along the line from point 0) }. */
export function nearestOnLine(pts, p) {
  let best = { d: Infinity, i: 0, s: 0 }, acc = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], ab = sub(b, a), L2 = dot(ab, ab), k = L2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / L2)) : 0;
    const q = [a[0] + ab[0] * k, a[1] + ab[1] * k, a[2] + ab[2] * k], d = len(sub(p, q));
    if (d < best.d) best = { d, i, s: acc + k * Math.sqrt(L2) };
    acc += Math.sqrt(L2);
  }
  return best;
}

/**
 * Where a point is in the ride space of the closed line `pts` (points with x, y, z, up, hw, hh, n, s): the station along the line (the point on it nearest to the point), the
 * cross-section there (interpolated), and the point in it: { i (the segment, point i to i + 1), s (m along the line), theta (the angle-like parameter on the wall: 0 the floor,
 * + to starboard, pi the ceiling: the ray from the middle through the point), h (m off the wall along its inward normal), k (1 at the wall, 0 on the line: over 1 is outside the tube),
 * hw, hh, n }. The section is the format's: |X/hw|^n + |Y/hh|^n = 1 with X to starboard (up x forward), Y along up.
 */
export function stationOf(pts, p) {
  const N = pts.length;
  let best = null;
  for (let i = 0; i < N; i++) {
    const a = pts[i], b = pts[(i + 1) % N], A = [a.x, a.y, a.z], ab = sub([b.x, b.y, b.z], A), L = len(ab), rel = sub(p, A), t = Math.max(0, Math.min(1, dot(rel, ab) / (L * L)));
    const d2 = dot(rel, rel) - 2 * t * dot(rel, ab) + t * t * L * L; // (its distance to the segment, squared: the station is the one nearest the line, whichever side of a vertex it is)
    if (!best || d2 < best.d2) best = { i, t, L, d2 };
  }
  if (!best) return null;
  const a = pts[best.i], b = pts[(best.i + 1) % N], t = best.t, mix = (x, y) => x + (y - x) * t, T = unit(sub([b.x, b.y, b.z], [a.x, a.y, a.z]));
  const c = [mix(a.x, b.x), mix(a.y, b.y), mix(a.z, b.z)], u0 = unit([0, 1, 2].map((k) => mix(a.up[k], b.up[k]))), d = dot(u0, T), up = unit(u0.map((v, k) => v - d * T[k]));
  const q = { center: c, tangent: T, normal: up, binormal: cross(up, T), hw: mix(a.hw, b.hw), hh: mix(a.hh, b.hh), n: mix(a.n, b.n) };
  const so = sectionOf(q, p), w = wallAt(q, so.theta), off = sub(sub(p, c), w.off);
  return { i: best.i, s: a.s + best.t * best.L, theta: so.theta, h: dot(off, w.n), k: so.k, hw: q.hw, hh: q.hh, n: q.n };
}

/**
 * track.json checked: { points (rounded to 0.1 mm, each with its s, m along the line), length, markers [{ name, kind, n?, p, i, s }] }.
 * The points are a closed loop (the last joins the first; a last point repeating the first is dropped).
 */
export function checkLine(tj, label = 'track.json') {
  const err = (m) => { throw new Error(`${label}: ${m}`); };
  if (!tj || !Array.isArray(tj.points)) err('points is missing');
  let raw = tj.points.slice();
  if (raw.length > 1) { const f = raw[0], l = raw[raw.length - 1]; if (num(f.x) && len(sub([f.x, f.y, f.z], [l.x, l.y, l.z])) < 1e-3) raw.pop(); }
  const N = raw.length;
  if (N < 12) err(`a loop of ${N} points is too few (a point every 2 to 5 m)`);
  const pts = raw.map((p, i) => {
    const at = `point ${i}`;
    if (!p || ![p.x, p.y, p.z].every(num)) err(`${at}: x, y, z must be numbers`);
    if (!vec3(p.up)) err(`${at}: up must be [x, y, z]`);
    if (!num(p.tilt)) err(`${at}: tilt must be a number (degrees)`);
    if (!SECTIONS.includes(p.section)) err(`${at}: section ${JSON.stringify(p.section)} is not ${SECTIONS.map((s) => `'${s}'`).join(', ')}`);
    for (const k of ['hw', 'hh', 'n']) if (!num(p[k]) || !(p[k] > 0)) err(`${at}: ${k} must be a positive number`);
    if (p.n < 1) err(`${at}: n ${p.n} is under 1 (a superellipse |X/hw|^n + |Y/hh|^n = 1 is convex from n = 1)`);
    if (p.cage !== undefined && typeof p.cage !== 'boolean') err(`${at}: cage must be true or false`);
    return { x: r4(p.x), y: r4(p.y), z: r4(p.z), up: p.up.map((v) => Math.round(v * 1e5) / 1e5), tilt: p.tilt, section: p.section, hw: p.hw, hh: p.hh, n: p.n, ...(p.cage !== undefined ? { cage: p.cage } : {}) };
  });
  const P = pts.map((p) => [p.x, p.y, p.z]), at = (i) => P[((i % N) + N) % N];
  // the spacing, round the seam too (so the loop's end meets its start: no gap, no overlap)
  let length = 0;
  const seg = P.map((p, i) => at(i + 1).map((v, k) => v - p[k]));
  pts.forEach((p, i) => {
    const d = len(seg[i]);
    if (d < LIMITS.spacing[0] || d > LIMITS.spacing[1]) err(`${i === N - 1 ? `the closing segment (point ${i} back to point 0)` : `segment ${i} to ${i + 1}`} is ${d.toFixed(2)} m long, not 2 to 5 m${i === N - 1 ? ': the loop does not close in position' : ''}`);
    p.s = r4(length); length += d;
  });
  for (let i = 0; i < N; i++) {
    const a = seg[(i + N - 1) % N], b = seg[i], turn = angle(a, b), where = i === 0 || i === N - 1 ? ' (the seam: the loop does not close in tangent)' : '';
    if (turn > LIMITS.maxTurn) err(`point ${i}: the line turns ${turn.toFixed(1)} degrees there, over ${LIMITS.maxTurn}${where}`);
    // the tightest bend: the circle through three neighbors
    const x = len(a), y = len(b), z = len(sub(at(i + 1), at(i - 1))), area2 = len(cross(a, b));
    const R = area2 < 1e-9 ? Infinity : (x * y * z) / (2 * area2);
    if (R < LIMITS.minRadius - 1e-6) err(`point ${i}: the line bends on a ${R.toFixed(1)} m radius there, under ${LIMITS.minRadius} m`);
    const p = pts[i], q = pts[(i + N - 1) % N];
    if (Math.abs(len(p.up) - 1) > LIMITS.upUnit) err(`point ${i}: up is not a unit vector (length ${len(p.up).toFixed(4)})`);
    const tang = unit(sub(at(i + 1), at(i - 1)));
    if (Math.abs(dot(p.up, tang)) > LIMITS.upSquare) err(`point ${i}: up is not perpendicular to the line (up . tangent = ${dot(p.up, tang).toFixed(3)})`);
    const tw = angle(q.up, p.up);
    if (tw > LIMITS.maxTwist) err(`${i === 0 ? `the seam (point ${N - 1} to point 0)` : `point ${i - 1} to ${i}`}: up turns ${tw.toFixed(1)} degrees${i === 0 ? ': the loop does not close in up' : ''}, over ${LIMITS.maxTwist}`);
    if (p.hh < LIMITS.minHalfHeight) err(`point ${i}: hh ${p.hh} is under ${LIMITS.minHalfHeight} m (the round tube)`);
    if (p.hw < p.hh) err(`point ${i}: hw ${p.hw} is under hh ${p.hh} (an oval is never lower than the round tube)`);
  }
  // the markers
  const mk = tj.markers;
  if (!mk || typeof mk !== 'object' || Array.isArray(mk)) err('markers must be an object { name: [x, y, z] }');
  if (!mk.start) err('the marker "start" is missing');
  const markers = [];
  for (const [name, p] of Object.entries(mk)) {
    if (!MARKER.test(name)) err(`marker ${name}: not start, check_N, pickup_boost_*, pickup_overcharge_* or grid_1 to grid_8`);
    if (!vec3(p)) err(`marker ${name}: must be [x, y, z]`);
    const m = /^(start|check|pickup_boost|pickup_overcharge|grid)(?:_(.+))?$/.exec(name), kind = m[1] === 'pickup_boost' ? 'boost' : m[1] === 'pickup_overcharge' ? 'overcharge' : m[1], numbered = m[1] === 'check' || m[1] === 'grid' ? { n: +m[2] } : {};
    if (FREE_MARKER.test(name)) {
      // a grid slot or a power-up: anywhere inside the cross-section at its station (not only on the line); kept as tube coordinates { s, theta, h } as well as x, y, z
      const st = stationOf(pts, p);
      if (st.k > 1 + 1e-6) err(`marker ${name} is outside the ride space: at ${st.s.toFixed(0)} m along the line it is ${(st.k).toFixed(2)} times the cross-section's width (hw ${st.hw.toFixed(1)}, hh ${st.hh.toFixed(1)}, n ${st.n.toFixed(2)}; at most 1)`);
      markers.push({ name, kind, ...numbered, p: p.map(r4), i: st.i, s: r4(st.s), theta: Math.round(st.theta * 1e5) / 1e5, h: Math.round(st.h * 1e4) / 1e4 });
      continue;
    }
    const on = nearestOnLine(P, p);
    if (on.d > LIMITS.onLine) err(`marker ${name} is ${on.d.toFixed(2)} m off the ride line (at most ${LIMITS.onLine} m)`);
    markers.push({ name, kind, ...numbered, p: p.map(r4), i: on.i, s: r4(on.s) });
  }
  if (len(mk.start) > LIMITS.startAt) err(`the marker "start" is ${len(mk.start).toFixed(2)} m from the origin (the origin is on the ride line at the start gate)`);
  for (const kind of ['check', 'grid']) {
    const ns = markers.filter((m) => m.kind === kind).map((m) => m.n).sort((a, b) => a - b);
    ns.forEach((n, k) => { if (n !== k + 1) err(`the ${kind} markers must be numbered from 1 without gaps (${kind}_${k + 1} is missing)`); });
  }
  markers.sort((a, b) => (a.kind === 'start' ? -1 : b.kind === 'start' ? 1 : a.s - b.s));
  return { points: pts, length: r4(length), markers };
}

/** materials.json checked and its textures read: { materials: { role: { label, color, avg, glow, glass?, tint?, alpha?, texture?, tex? } }, matNames }. */
export function checkMaterials(mj, dir, label = 'materials.json', warnings = []) {
  const err = (m) => { throw new Error(`${label}: ${m}`); };
  if (!mj || !mj.materials || typeof mj.materials !== 'object') err('materials is missing');
  const matNames = Object.keys(mj.materials), materials = {};
  const hex = (s, what) => { if (!/^#[0-9a-fA-F]{6}$/.test(s || '')) err(`${what} must be a color like "#aabbcc"`); return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)); };
  for (const name of matNames) {
    const m = mj.materials[name];
    if (!ROLES.includes(name)) warnings.push(`${label}: material "${name}" is not one of the roles (${ROLES.join(', ')})`);
    const color = hex(m.color, `${name}.color`);
    let avg = color, tex = null;
    if (m.texture != null) {
      if (typeof m.texture !== 'string' || /[\\/]/.test(m.texture) || !m.texture.endsWith('.png')) err(`${name}.texture must be a PNG file name in textures/`);
      const file = path.join(dir, 'textures', m.texture);
      if (!fs.existsSync(file)) err(`${name}.texture: textures/${m.texture} is not there`);
      let png;
      try { png = decodePng(fs.readFileSync(file)); } catch (e) { err(`textures/${m.texture}: ${e.message}`); }
      if (png.w > LIMITS.maxTexture || png.h > LIMITS.maxTexture) err(`textures/${m.texture} is ${png.w}x${png.h}, over ${LIMITS.maxTexture}x${LIMITS.maxTexture}`);
      // (the hulls' texel format: { w, h, data (packed RGBA words), wrap }, nearest texel; a track's repeat)
      const data = [], sum = [0, 0, 0];
      for (let i = 0; i < png.w * png.h; i++) { const c = [png.data[i * 4], png.data[i * 4 + 1], png.data[i * 4 + 2]]; sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2]; data.push(pack(c, png.data[i * 4 + 3]) >>> 0); }
      avg = sum.map((v) => Math.round(v / (png.w * png.h)));
      tex = { w: png.w, h: png.h, data, wrap: true };
    }
    const out = { label: m.label || name, color: m.color, avg, glow: m.emissive ? 1 : 0 };
    if (m.transparent) {
      if (m.tint == null) err(`${name}: a transparent material needs a tint`);
      out.glass = true; out.tint = hex(m.tint, `${name}.tint`);
      if (m.alpha != null) { if (!(m.alpha > 0 && m.alpha < 1)) err(`${name}.alpha must be between 0 and 1`); out.alpha = m.alpha; }
    } else if (m.tint != null) err(`${name}: a tint needs transparent: true`);
    if (name === 'glass' && !m.transparent) err('glass must be transparent: true (with a tint)');
    if (name === 'light_strip' && !m.emissive) err('light_strip must be emissive: true');
    if (m.texture != null) { out.texture = m.texture; out.tex = tex; }
    materials[name] = out;
  }
  for (const r of ROLES) if (!materials[r]) warnings.push(`${label}: no material for the role ${r}`);
  return { materials, matNames };
}

/**
 * geometry.json checked and packed into chunks: [{ name, seg, lod (0 | 1), out (outside parts: skipped while inside a closed tube), tris, c, r, at (the nearest ride-line point), scale,
 * vertices (flat ints, m x SCALE), uv (flat ints, texels x UV_SCALE; [] with no texture on any face), faces [[material, ...corners]] }] and bySeg: [{ seg, near, nearOut, lod1, lod1Out }] (chunk numbers, -1 where there is none).
 */
export function packChunks(geo, matNames, materials, pts, label = 'geometry.json', warnings = []) {
  const err = (m) => { throw new Error(`${label}: ${m}`); };
  if (geo.assetType !== 'track') err(`assetType is ${JSON.stringify(geo.assetType)}, not "track"`);
  if (!Array.isArray(geo.exterior) || !Array.isArray(geo.parts)) err('exterior and parts are needed');
  const byId = new Map(geo.exterior.map((r) => [r.id, r]));
  if (byId.size !== geo.exterior.length) err('duplicate face ids');
  const used = new Set(), chunks = [], seen = new Set();
  for (const part of geo.parts) {
    const m = CHUNK.exec(part.name);
    if (!m) err(`part ${part.name} is not a chunk name (seg_000, seg_000_lod1, seg_000_out, seg_000_lod1_out)`);
    if (part.list !== 'exterior') err(`part ${part.name} is in the ${part.list} list (only exterior is brought in)`);
    if (seen.has(part.name)) err(`chunk ${part.name} twice`);
    seen.add(part.name);
    const index = new Map(), vertices = [], uvs = [], faces = [];
    let tris = 0, textured = false;
    const corner = (v, uv, mat, id) => {
      const q = v.map((c) => Math.round(c * SCALE));
      if (q.some((c, i) => Math.abs(c / SCALE - v[i]) > 1e-9)) err(`a coordinate (${v}) has more than 4 decimals`);
      let u = [0, 0];
      if (materials[mat].tex) {
        if (!uv) err(`face ${id} has a textured material (${mat}) and no uv`);
        u = uv.map((c) => Math.round(c * UV_SCALE)); // (already in texels: see where the face's uv is read)
      }
      const key = `${q.join(',')}|${u.join(',')}`;
      let i = index.get(key);
      if (i === undefined) { i = vertices.length / 3; index.set(key, i); vertices.push(...q); uvs.push(...u); }
      return i;
    };
    for (const id of part.faces) {
      const r = byId.get(id);
      if (!r) err(`part ${part.name} names a face ${id} that is not there`);
      if (used.has(id)) err(`face ${id} is in two parts`);
      used.add(id);
      const mi = matNames.indexOf(r.material);
      if (mi < 0) err(`face ${id} has material ${r.material}, not in materials.json`);
      if (!Array.isArray(r.vertices) || r.vertices.length < 3 || !r.vertices.every(vec3)) err(`face ${id} needs 3 or more corners [x, y, z]`);
      let uv = null;
      if (r.uv != null) {
        if (!Array.isArray(r.uv) || r.uv.length !== r.vertices.length || !r.uv.every((q) => Array.isArray(q) && q.length === 2 && q.every(num))) err(`face ${id}: uv must be one [u, v] a corner`);
        const T = materials[r.material].tex;
        uv = T ? r.uv.map(([u, v]) => [u * T.w, v * T.h]) : null; // (uv in repeats of the texture, in the module in texels, as the hulls' faces have them)
      }
      faces.push([mi, ...r.vertices.map((v, k) => corner(v, uv && uv[k], r.material, id))]);
      tris += r.vertices.length - 2;
      textured = textured || !!materials[r.material].tex;
    }
    // (the bounding sphere, for culling)
    const n = vertices.length / 3, c = [0, 1, 2].map((k) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < n; i++) { lo = Math.min(lo, vertices[i * 3 + k]); hi = Math.max(hi, vertices[i * 3 + k]); } return (lo + hi) / 2; });
    let rr = 0; for (let i = 0; i < n; i++) rr = Math.max(rr, Math.hypot(vertices[i * 3] - c[0], vertices[i * 3 + 1] - c[1], vertices[i * 3 + 2] - c[2]));
    const cm = c.map((v) => v / SCALE), on = nearestOnLine(pts.map((p) => [p.x, p.y, p.z]), cm);
    const lod = m[2] ? 1 : 0, out = !!m[3];
    if (lod === 1 && tris > LIMITS.lod1Tris) warnings.push(`${label}: chunk ${part.name} has ${tris} triangles, over ${LIMITS.lod1Tris} for a light chunk`);
    if (lod === 0 && tris > LIMITS.nearTris) warnings.push(`${label}: chunk ${part.name} has ${tris} triangles, over ${LIMITS.nearTris} for a near chunk`);
    chunks.push({ name: part.name, seg: +m[1], lod, out, tris, c: cm.map(r4), r: r4(rr / SCALE), at: on.i, scale: SCALE, uvScale: UV_SCALE, vertices, uv: textured ? uvs : [], faces });
  }
  if (used.size !== geo.exterior.length) err(`${geo.exterior.length - used.size} faces are in no part`);
  // (every segment has its near chunk; the numbers run from 0 without gaps)
  const segs = [...new Set(chunks.map((c) => c.seg))].sort((a, b) => a - b), bySeg = [];
  segs.forEach((s, k) => { if (s !== k) err(`the segments must be numbered from 0 without gaps (seg_${String(k).padStart(3, '0')} is missing)`); });
  for (const s of segs) {
    const f = (lod, out) => chunks.findIndex((c) => c.seg === s && c.lod === lod && c.out === out);
    const e = { seg: s, near: f(0, false), nearOut: f(0, true), lod1: f(1, false), lod1Out: f(1, true) };
    if (e.near < 0) err(`seg_${String(s).padStart(3, '0')} has no near chunk (only its light or outside parts)`);
    if (e.lod1 < 0) warnings.push(`${label}: seg_${String(s).padStart(3, '0')} has no light chunk (seg_${String(s).padStart(3, '0')}_lod1)`);
    bySeg.push(e);
  }
  return { chunks, bySeg };
}

/** The module's text for a track folder of assets/models: { src, track, warnings }. */
export function importTrack(id, dir) {
  // (a folder with only a track.json is a ride line to drive on: no geometry.json and materials.json, so no chunks and no materials; the game draws its own tube along the line)
  const have = (f) => fs.existsSync(path.join(dir, f)), lineOnly = !have('geometry.json') && !have('materials.json');
  const text = Object.fromEntries(FILES.filter((f) => !lineOnly || f === 'track.json').map((f) => [f, fs.readFileSync(path.join(dir, f))]));
  const read = (f) => JSON.parse(text[f].toString('utf8'));
  const tj = read('track.json'), warnings = [];
  if (tj.assetType !== 'track') throw new Error(`${id}/track.json: assetType is ${JSON.stringify(tj.assetType)}, not "track"`);
  if (tj.id !== id) throw new Error(`${id}/track.json: the track says it is ${tj.id}`);
  const line = checkLine(tj, `${id}/track.json`);
  let materials = {}, matNames = [], chunks = [], bySeg = [];
  if (!lineOnly) {
    const geo = read('geometry.json'), mj = read('materials.json');
    if (!geo.track || geo.track.id !== id) throw new Error(`${id}/geometry.json: track.id must be ${id}`);
    ({ materials, matNames } = checkMaterials(mj, dir, `${id}/materials.json`, warnings));
    ({ chunks, bySeg } = packChunks(geo, matNames, materials, line.points, `${id}/geometry.json`, warnings));
  } else warnings.push(`${id}: only track.json (the ride line): no mesh, the game draws its own tube along the line`);
  const textures = {};
  for (const m of Object.values(materials)) if (m.tex) { textures[m.texture] = m.tex; }
  const track = {
    id, name: tj.name || id, units: 'meters', axes: { x: 'fore', y: 'starboard', z: 'up' }, closed: true,
    line: { length: line.length, points: line.points }, markers: line.markers,
    materials, matNames, chunks, bySeg,
    source: Object.fromEntries(Object.keys(text).map((f) => [f, crypto.createHash('sha1').update(text[f]).digest('hex')])),
  };
  const src = [
    `// The track ${track.name}, as the Blender export assets/models/${id}/ has it: its ride line and markers, its mesh in chunks (near, light, outside; none for a ride line only) and its`,
    `// materials with their textures as texels. Generated by tools/model-import.mjs (tools/track-import.mjs): change the export and run that again, not this.`,
    `// Its shape is described in the README, "Importing a track". Pure data.`,
    `export const TRACK = ${JSON.stringify(track)};`,
    '',
  ].join('\n');
  return { src, track, warnings };
}
